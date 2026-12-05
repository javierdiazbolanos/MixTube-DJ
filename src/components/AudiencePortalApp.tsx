import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Disc3,
  Headphones,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  Play,
  Radio,
  Search,
  Send,
  Sparkles,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import type { Track } from '../types/dj';
import {
  DEFAULT_AUTO_ROOM_ID,
  createEmptyAudienceRoomSnapshot,
  inferMusicStyleFromTrack,
  normalizeRoomId,
  parseYouTubeInput,
  readRoomIdFromUrl,
  type AudienceKaraokeRequest,
  type AudienceMode,
  type AudienceRoomSnapshot,
  type RockolaRequestEntry,
} from '../lib/mixtube';
import { ArtworkImage } from './ArtworkImage';

const ROCKOLA_QUICK_SEARCHES = [
  'Reggaetón Fiesta',
  'Pop Hits 2000s',
  'Cumbia Bailar',
  'Rock Clásico',
  'House Dance',
];

const KARAOKE_QUICK_SEARCHES = [
  'Pop Español Karaoke',
  'Baladas 80s 90s Karaoke',
  'Rock en Español Karaoke',
  'Reggaetón Karaoke',
  'Rancheras Karaoke',
];

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getKaraokeStatusLabel(
  status: AudienceKaraokeRequest['status'],
  karaokeActive: boolean,
): { text: string; toneClass: string } {
  switch (status) {
    case 'singing':
      return { text: 'Cantando ahora', toneClass: 'text-emerald-300' };
    case 'done':
      return { text: 'Completado', toneClass: 'text-slate-500' };
    case 'active':
      return { text: 'Activo en Karaoke', toneClass: 'text-sky-300' };
    case 'waiting_karaoke':
    default:
      return karaokeActive
        ? { text: 'Activo en Karaoke', toneClass: 'text-sky-300' }
        : { text: 'En espera · al pasar a Karaoke', toneClass: 'text-amber-300' };
  }
}

function generateClientRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function AudiencePortalApp() {
  const urlRoom = useMemo(() => readRoomIdFromUrl(), []);
  const [roomId, setRoomId] = useState<string>(() => urlRoom || DEFAULT_AUTO_ROOM_ID);
  const [roomInput, setRoomInput] = useState<string>(() => (urlRoom && urlRoom !== DEFAULT_AUTO_ROOM_ID ? urlRoom : ''));
  const [showRoomSwitcher, setShowRoomSwitcher] = useState(false);

  const [mode, setMode] = useState<AudienceMode>('rockola');
  const [audienceState, setAudienceState] = useState<AudienceRoomSnapshot>(() =>
    createEmptyAudienceRoomSnapshot(urlRoom || DEFAULT_AUTO_ROOM_ID),
  );
  const [connected, setConnected] = useState(false);

  // Search state
  const [query, setQuery] = useState('');
  const [appendKaraokeHint, setAppendKaraokeHint] = useState(true);
  const [results, setResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Preview & confirm state
  const [previewTrack, setPreviewTrack] = useState<Track | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string>(() => generateClientRequestId());
  const [requesterName, setRequesterName] = useState('');
  const [singerName, setSingerName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successFeedback, setSuccessFeedback] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const successTimerRef = useRef<number | null>(null);

  const showSuccess = useCallback((message: string) => {
    setSuccessFeedback(message);
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
    }
    successTimerRef.current = window.setTimeout(() => {
      setSuccessFeedback(null);
    }, 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  // Fetch initial state + subscribe via SSE + 4s fallback poll
  useEffect(() => {
    let active = true;
    const normalized = normalizeRoomId(roomId) ?? DEFAULT_AUTO_ROOM_ID;

    const fetchState = async () => {
      try {
        const res = await fetch(`/api/audience/state?room=${encodeURIComponent(normalized)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { state?: AudienceRoomSnapshot };
        if (active && data.state) {
          setAudienceState(data.state);
          setConnected(true);
        }
      } catch {
        // Retry via SSE/poll
      }
    };

    void fetchState();

    const eventSource = new EventSource(`/api/audience/stream?room=${encodeURIComponent(normalized)}`);
    const handleAudienceState = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as AudienceRoomSnapshot;
        if (active && parsed && typeof parsed.roomId === 'string') {
          setAudienceState(parsed);
          setConnected(true);
        }
      } catch {
        // Ignore malformed SSE event
      }
    };

    eventSource.addEventListener('audience_state', handleAudienceState as EventListener);
    eventSource.onopen = () => {
      if (active) setConnected(true);
    };
    eventSource.onerror = () => {
      if (active) setConnected(false);
    };

    const pollId = window.setInterval(() => {
      void fetchState();
    }, 4500);

    return () => {
      active = false;
      eventSource.removeEventListener('audience_state', handleAudienceState as EventListener);
      eventSource.close();
      window.clearInterval(pollId);
    };
  }, [roomId]);

  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);

  const executeSearch = useCallback(
    async (rawQuery: string, activeMode: AudienceMode) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) {
        setSearchError('Escribe el nombre de una canción, artista o pega un enlace de YouTube.');
        return;
      }

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const reqId = searchRequestIdRef.current + 1;
      searchRequestIdRef.current = reqId;

      setResults([]);
      setIsSearching(true);
      setSearchError(null);
      setHasSearched(true);

      try {
        const requireLyrics = activeMode === 'karaoke';

        // Support direct YouTube URL / video ID paste
        const parsedInput = parseYouTubeInput(trimmed);
        if (parsedInput.kind === 'video' && parsedInput.videoId) {
          const resolveParams = new URLSearchParams({ input: trimmed });
          if (requireLyrics) resolveParams.set('onlyLyrics', '1');
          const res = await fetch(`/api/youtube/resolve?${resolveParams.toString()}`, {
            signal: controller.signal,
            cache: 'no-store',
          });
          const data = (await res.json()) as { track?: Track; tracks?: Track[]; error?: string };
          if (reqId !== searchRequestIdRef.current) return;
          const resolvedTrack = data.track ?? (Array.isArray(data.tracks) ? data.tracks[0] : undefined);
          if (!res.ok || !resolvedTrack) {
            throw new Error(
              data.error ||
                (requireLyrics
                  ? 'Esta canción no tiene letra disponible para Karaoke. Prueba con otro tema.'
                  : 'No se pudo cargar ese enlace de YouTube.'),
            );
          }
          setResults([resolvedTrack]);
          setPreviewTrack(resolvedTrack);
          setPendingRequestId(generateClientRequestId());
          setFormError(null);
          return;
        }

        const effectiveQuery =
          activeMode === 'karaoke' &&
          appendKaraokeHint &&
          !/karaoke|instrumental|letra/i.test(trimmed)
            ? `${trimmed} karaoke`
            : trimmed;

        const searchParams = new URLSearchParams({ q: effectiveQuery });
        if (requireLyrics) {
          searchParams.set('onlyLyrics', '1');
        }

        const res = await fetch(`/api/youtube/search?${searchParams.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = (await res.json()) as { tracks?: Track[]; error?: string };
        if (reqId !== searchRequestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || 'Error buscando en YouTube.');
        }
        const list = Array.isArray(data.tracks) ? data.tracks : [];
        setResults(list);
        if (list.length === 0) {
          setSearchError(
            requireLyrics
              ? 'No encontramos canciones con letra disponible para esa búsqueda. Prueba con otro título o artista.'
              : 'No encontramos canciones con esa búsqueda. Prueba con otro título o artista.',
          );
        }
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === 'AbortError') ||
          reqId !== searchRequestIdRef.current
        ) {
          return;
        }
        setResults([]);
        setSearchError(err instanceof Error ? err.message : 'No se pudo buscar en YouTube.');
      } finally {
        if (reqId === searchRequestIdRef.current) {
          setIsSearching(false);
        }
      }
    },
    [appendKaraokeHint],
  );

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeSearch(query, mode);
  };

  const handleSelectTrackForPreview = (track: Track) => {
    setPreviewTrack(track);
    setPendingRequestId(generateClientRequestId());
    setFormError(null);
    window.setTimeout(() => {
      previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleSwitchMode = (nextMode: AudienceMode) => {
    setMode(nextMode);
    setFormError(null);
    setSearchError(null);
    setPendingRequestId(generateClientRequestId());
    if (nextMode === 'karaoke') {
      // Drop unfiltered Rockola tracks so only verified lyrics tracks remain selectable in Karaoke
      setResults((prev) =>
        prev.filter((t) => t.lyricsStatus === 'synced' || t.lyricsStatus === 'plain'),
      );
      setPreviewTrack((prev) =>
        prev && (prev.lyricsStatus === 'synced' || prev.lyricsStatus === 'plain') ? prev : null,
      );
    }
  };

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!previewTrack) return;

    if (!audienceState.acceptingRequests) {
      setFormError('El DJ pausó temporalmente las solicitudes del público.');
      return;
    }

    if (mode === 'karaoke') {
      const cleanSinger = singerName.trim();
      if (!cleanSinger) {
        setFormError('Escribe tu nombre para reservar tu turno de karaoke.');
        return;
      }
    }

    setIsSubmitting(true);
    setFormError(null);

    try {
      const response = await fetch('/api/audience/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: audienceState.roomId || roomId,
          mode,
          track: previewTrack,
          requestedBy: mode === 'rockola' ? requesterName.trim() : undefined,
          singerName: mode === 'karaoke' ? singerName.trim() : undefined,
          clientRequestId: pendingRequestId,
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        state?: AudienceRoomSnapshot;
        rockolaEntry?: RockolaRequestEntry;
        karaokeEntry?: AudienceKaraokeRequest;
      };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'No se pudo enviar tu solicitud.');
      }

      if (payload.state) {
        setAudienceState(payload.state);
      }

      if (mode === 'rockola') {
        const position = payload.state?.rockolaQueue.length ?? audienceState.rockolaQueue.length + 1;
        showSuccess(
          `¡Listo! "${previewTrack.title}" se envió a la cola Rockola (posición #${position}).`,
        );
      } else {
        const cleanSinger = singerName.trim();
        const isLive = payload.state?.karaokeActive ?? audienceState.karaokeActive;
        showSuccess(
          isLive
            ? `¡Turno enviado! ${cleanSinger} ya está en la fila de Karaoke con "${previewTrack.title}".`
            : `¡Turno guardado para ${cleanSinger}! Se activará automáticamente cuando el DJ pase a Modo Karaoke.`,
        );
      }

      setPreviewTrack(null);
      setPendingRequestId(generateClientRequestId());
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo enviar tu solicitud.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyRoomCode = (e: FormEvent) => {
    e.preventDefault();
    const nextRoom = normalizeRoomId(roomInput) ?? DEFAULT_AUTO_ROOM_ID;
    setRoomId(nextRoom);
    setShowRoomSwitcher(false);
    const url = new URL(window.location.href);
    url.searchParams.set('audience', '1');
    url.searchParams.set('room', nextRoom);
    window.history.replaceState({}, '', url.toString());
  };

  const pendingKaraokeCount = audienceState.karaokeRequests.filter(
    (item) => item.status !== 'done',
  ).length;
  const previewStyle = previewTrack ? inferMusicStyleFromTrack(previewTrack) : null;
  const quickChips = mode === 'rockola' ? ROCKOLA_QUICK_SEARCHES : KARAOKE_QUICK_SEARCHES;

  const isRockola = mode === 'rockola';

  return (
    <div
      data-testid="audience-portal-root"
      className="min-h-screen w-full bg-[#0B0D12] text-slate-100 selection:bg-amber-400/30"
    >
      {/* Top Compact Studio Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0D12]/95 backdrop-blur border-b border-slate-800/80">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/35 flex items-center justify-center shrink-0">
              <Disc3 className="w-5 h-5 text-amber-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white leading-none truncate">
                MixTube Público
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                Rockola &amp; Karaoke interactivo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowRoomSwitcher((prev) => !prev)}
              className="min-h-[40px] px-3 rounded-lg bg-[#141925] hover:bg-[#1B2233] border border-slate-800 text-xs font-mono text-slate-200 inline-flex items-center gap-2 transition-colors"
              title="Cambiar código de sala"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <span>Sala {audienceState.roomId || roomId}</span>
            </button>
          </div>
        </div>

        {/* Optional Room Code Switcher */}
        {showRoomSwitcher && (
          <div className="max-w-5xl mx-auto px-4 pb-3">
            <form
              onSubmit={handleApplyRoomCode}
              className="flex items-center gap-2 p-2.5 rounded-lg bg-[#121723] border border-slate-800"
            >
              <label htmlFor="audience-room-input" className="text-xs text-slate-400 shrink-0">
                Código de sala:
              </label>
              <input
                id="audience-room-input"
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="Ej. A7K2"
                maxLength={12}
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-md bg-[#0B0D12] border border-slate-700 text-sm font-mono text-white uppercase focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors"
              >
                Conectar
              </button>
            </form>
          </div>
        )}
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 sm:py-6 space-y-5">
        {/* Live Now Playing Strip */}
        <section
          aria-label="Canción sonando ahora"
          className="rounded-xl bg-[#121621] border border-slate-800/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            {audienceState.nowPlaying?.thumbnail ? (
              <ArtworkImage
                src={audienceState.nowPlaying.thumbnail}
                fallbackSrc={audienceState.nowPlaying.thumbnail}
                alt={audienceState.nowPlaying.title}
                className="w-11 h-11 rounded-lg object-cover border border-slate-700/80 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-lg bg-[#192030] border border-slate-800 flex items-center justify-center shrink-0">
                <Radio className="w-5 h-5 text-slate-400" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
                <Volume2 className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Sonando en cabina</span>
              </div>
              <p className="text-sm font-semibold text-white truncate mt-0.5">
                {audienceState.nowPlaying
                  ? `${audienceState.nowPlaying.title} — ${audienceState.nowPlaying.artist}`
                  : 'Cabina lista · Envía la próxima canción'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-300">
            <span className={audienceState.karaokeActive ? 'text-sky-300 font-medium' : 'text-slate-400'}>
              {audienceState.karaokeActive ? 'Modo Karaoke activo' : 'Modo DJ / Rockola'}
            </span>
          </div>
        </section>

        {/* Paused Requests Warning */}
        {!audienceState.acceptingRequests && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-sm text-amber-200">
            El DJ pausó temporalmente las nuevas solicitudes. Puedes seguir viendo la cola en vivo.
          </div>
        )}

        {/* Confirmation Banner */}
        {successFeedback && (
          <div
            role="status"
            data-testid="audience-submit-success"
            className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 flex items-start gap-2.5 text-sm text-emerald-200"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="flex-1">{successFeedback}</span>
            <button
              type="button"
              onClick={() => setSuccessFeedback(null)}
              aria-label="Cerrar aviso"
              className="text-emerald-300/80 hover:text-emerald-100 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary 2-Column Desktop / Stacked Mobile Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left / Primary Interactive Column */}
          <div className="lg:col-span-7 space-y-4">
            {/* Segmented Mode Selector: 1. Modo Rockola / 2. Modo Karaoke */}
            <div
              role="tablist"
              aria-label="Modo de participación"
              className="grid grid-cols-2 gap-2 p-1.5 rounded-xl bg-[#121621] border border-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={isRockola}
                data-testid="audience-tab-rockola"
                onClick={() => handleSwitchMode('rockola')}
                className={`min-h-[48px] px-2.5 sm:px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 text-[13px] sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  isRockola
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-[#192030] hover:text-white'
                }`}
              >
                <Disc3 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Modo Rockola</span>
                <span className="font-mono tabular-nums text-xs opacity-80">
                  ({audienceState.rockolaQueue.length})
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={!isRockola}
                data-testid="audience-tab-karaoke"
                onClick={() => handleSwitchMode('karaoke')}
                className={`min-h-[48px] px-2.5 sm:px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 text-[13px] sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                  !isRockola
                    ? 'bg-sky-400 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-[#192030] hover:text-white'
                }`}
              >
                <Mic2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Modo Karaoke</span>
                <span className="font-mono tabular-nums text-xs opacity-80">
                  ({pendingKaraokeCount})
                </span>
              </button>
            </div>

            {/* Mode Guidance Copy */}
            <p className="text-xs sm:text-sm text-slate-300 px-1 leading-relaxed">
              {isRockola
                ? 'Busca una canción de YouTube, escúchala primero y si te convence envíala a la cola. Sonará en orden con AutoMix.'
                : 'Busca tu canción de YouTube, escúchala para confirmar y envíala con tu nombre. Tu turno se activará al pasar a Modo Karaoke.'}
            </p>

            {/* Preview & Confirmation Card (Visible when user selects a song) */}
            {previewTrack && (
              <section
                ref={previewRef}
                data-testid="audience-preview-panel"
                aria-label="Escuchar y confirmar canción"
                className={`rounded-xl bg-[#141A27] border p-4 space-y-4 shadow-xl ${
                  isRockola ? 'border-amber-400/45' : 'border-sky-400/45'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                      <Headphones className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Escucha antes de enviar</span>
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-white mt-1 leading-snug">
                      {previewTrack.title}
                    </h2>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {previewTrack.artist} · {previewStyle} ·{' '}
                      <span className="font-mono tabular-nums">{previewTrack.bpm} BPM</span> ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatDuration(previewTrack.durationSec)}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTrack(null);
                      setFormError(null);
                    }}
                    aria-label="Cerrar vista previa"
                    className="min-w-[40px] min-h-[40px] rounded-lg bg-[#0D111A] hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Real YouTube IFrame Preview so participant can listen & watch */}
                <div className="relative w-full aspect-video rounded-lg overflow-hidden bg-black border border-slate-800">
                  <iframe
                    data-testid="audience-preview-iframe"
                    title={`Vista previa: ${previewTrack.title}`}
                    src={`https://www.youtube.com/embed/${encodeURIComponent(previewTrack.videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                </div>

                <form onSubmit={handleSubmitRequest} className="space-y-3" noValidate>
                  {isRockola ? (
                    <div>
                      <label
                        htmlFor="audience-requester-name"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Tu nombre o mesa (opcional)
                      </label>
                      <input
                        id="audience-requester-name"
                        data-testid="audience-requester-name-input"
                        type="text"
                        value={requesterName}
                        onChange={(e) => setRequesterName(e.target.value)}
                        placeholder="Ej. Mesa 4 o Carlos"
                        maxLength={48}
                        className="w-full min-h-[46px] px-3.5 rounded-lg bg-[#0B0D12] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="audience-singer-name"
                        className="block text-xs font-semibold text-sky-200 mb-1.5"
                      >
                        Tu nombre para cantar *
                      </label>
                      <div className="relative">
                        <UserRound
                          className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="audience-singer-name"
                          data-testid="audience-singer-name-input"
                          type="text"
                          value={singerName}
                          onChange={(e) => {
                            setSingerName(e.target.value);
                            if (formError) setFormError(null);
                          }}
                          placeholder="Escribe tu nombre (ej. Lucía)"
                          maxLength={48}
                          className="w-full min-h-[48px] pl-10 pr-3.5 rounded-lg bg-[#0B0D12] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1.5">
                        {audienceState.karaokeActive
                          ? 'El Modo Karaoke está encendido: tu turno entrará directo a la lista de cantantes.'
                          : 'Tu solicitud quedará en cola y se activará automáticamente al pasar a Modo Karaoke.'}
                      </p>
                    </div>
                  )}

                  {formError && (
                    <div
                      role="alert"
                      data-testid="audience-karaoke-error"
                      className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200"
                    >
                      {formError}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={isSubmitting || !audienceState.acceptingRequests}
                      data-testid={
                        isRockola ? 'audience-submit-rockola' : 'audience-submit-karaoke'
                      }
                      className={`flex-1 min-h-[48px] px-4 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                        isRockola
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                      }`}
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {isRockola
                          ? 'Sí, enviar a la cola Rockola'
                          : 'Enviar mi turno Karaoke'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTrack(null);
                        setFormError(null);
                      }}
                      className="min-h-[46px] px-4 rounded-lg bg-[#0D111A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 transition-colors"
                    >
                      Probar otra
                    </button>
                  </div>
                </form>
              </section>
            )}

            {/* YouTube Search Card */}
            <section className="rounded-xl bg-[#121621] border border-slate-800/90 p-4 space-y-3.5">
              <form onSubmit={handleSearchSubmit} className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      data-testid="audience-search-input"
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={
                        isRockola
                          ? 'Buscar canción o pegar link de YouTube...'
                          : 'Buscar canción para cantar en Karaoke...'
                      }
                      className="w-full min-h-[48px] pl-10 pr-3 rounded-lg bg-[#0B0D12] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearching}
                    data-testid="audience-search-btn"
                    className={`min-h-[48px] px-4 sm:px-5 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors ${
                      isRockola
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                    }`}
                  >
                    {isSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>Buscar</span>
                  </button>
                </div>

                {/* Karaoke verified-lyrics notice & karaoke hint toggle */}
                {!isRockola && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={appendKaraokeHint}
                        onChange={(e) => setAppendKaraokeHint(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-600 bg-[#0B0D12] accent-sky-400"
                      />
                      <span>Priorizar pistas instrumentales / Karaoke</span>
                    </label>
                    <span
                      data-testid="audience-karaoke-lyrics-filter-note"
                      className="text-emerald-300 font-medium"
                    >
                      Filtro activo: solo canciones con letra
                    </span>
                  </div>
                )}
              </form>

              {/* Quick Suggestions */}
              <div className="flex flex-wrap gap-1.5">
                {quickChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setQuery(chip);
                      void executeSearch(chip, mode);
                    }}
                    className="min-h-[36px] px-3 rounded-md bg-[#181E2D] hover:bg-[#222B3F] border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {searchError && (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                  {searchError}
                </p>
              )}

              {/* Results List */}
              {results.length > 0 && (
                <div className="space-y-2 pt-1" data-testid="audience-search-results">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
                    <span>Toca una canción para escucharla antes de enviarla</span>
                    <span className="font-mono tabular-nums">{results.length} resultados</span>
                  </div>
                  <ul className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-lg overflow-hidden bg-[#0D111A]">
                    {results.map((track) => {
                      const isSelected = previewTrack?.videoId === track.videoId;
                      return (
                        <li key={track.videoId}>
                          <button
                            type="button"
                            data-testid={`audience-result-${track.videoId}`}
                            onClick={() => handleSelectTrackForPreview(track)}
                            className={`w-full min-h-[64px] px-3 py-2.5 flex items-center gap-3 text-left transition-colors ${
                              isSelected
                                ? 'bg-amber-400/10'
                                : 'hover:bg-[#151C2B]'
                            }`}
                          >
                            <ArtworkImage
                              src={track.thumbnail}
                              fallbackSrc={track.fallbackArt}
                              alt={track.title}
                              className="w-12 h-12 rounded-md object-cover shrink-0 border border-slate-800"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-slate-400 truncate mt-0.5">
                                {track.artist} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {formatDuration(track.durationSec)}
                                </span>
                              </p>
                            </div>
                            <span
                              className={`min-h-[36px] px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${
                                isSelected
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-[#1A2234] text-slate-200 border border-slate-700'
                              }`}
                            >
                              <Play className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Escuchar</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {!isSearching && !hasSearched && (
                <div className="rounded-lg bg-[#0D111A] border border-slate-800/70 p-4 text-center space-y-1.5">
                  <Music className="w-5 h-5 text-slate-500 mx-auto" aria-hidden="true" />
                  <p className="text-xs text-slate-400">
                    Escribe cualquier tema o toca una sugerencia arriba para buscar en YouTube.
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Right / Live Queues Column */}
          <aside className="lg:col-span-5 space-y-4">
            {/* Rockola Queue Card */}
            <section
              data-testid="audience-rockola-queue"
              className="rounded-xl bg-[#121621] border border-slate-800/90 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListMusic className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-sm font-bold text-white">
                    Cola Rockola (en orden)
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-amber-300">
                  {audienceState.rockolaQueue.length} en fila
                </span>
              </div>

              {audienceState.rockolaQueue.length === 0 ? (
                <div className="rounded-lg bg-[#0D111A] border border-slate-800/80 px-3.5 py-3 text-xs text-slate-400 space-y-1">
                  <p className="text-slate-300 font-medium">Aún no hay canciones en espera.</p>
                  <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Cuando la cola se vacíe, AutoMix continuará automáticamente con canciones similares al estilo y BPM de lo que pidió el público.
                    </span>
                  </p>
                </div>
              ) : (
                <>
                  <ol className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-lg overflow-hidden bg-[#0D111A]">
                    {audienceState.rockolaQueue.map((entry, idx) => (
                      <li
                        key={entry.id}
                        className="px-3 py-2.5 flex items-center gap-2.5"
                      >
                        <span className="w-6 text-center font-mono tabular-nums text-xs font-bold text-amber-300 shrink-0">
                          {idx + 1}.
                        </span>
                        <ArtworkImage
                          src={entry.track.thumbnail}
                          fallbackSrc={entry.track.fallbackArt}
                          alt={entry.track.title}
                          className="w-9 h-9 rounded object-cover shrink-0 border border-slate-800"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {entry.track.title}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {entry.track.artist}
                            {entry.requestedBy ? ` · Pedida por ${entry.requestedBy}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {entry.track.bpm}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>AutoMix mezcla cada tema en orden y sigue con similares al terminar.</span>
                  </p>
                </>
              )}
            </section>

            {/* Karaoke Queue Card */}
            <section
              data-testid="audience-karaoke-queue"
              className="rounded-xl bg-[#121621] border border-slate-800/90 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-sm font-bold text-white">
                    Turnos de Karaoke
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-sky-300">
                  {pendingKaraokeCount} {pendingKaraokeCount === 1 ? 'turno' : 'turnos'}
                </span>
              </div>

              {audienceState.karaokeRequests.length === 0 ? (
                <div className="rounded-lg bg-[#0D111A] border border-slate-800/80 px-3.5 py-3 text-xs text-slate-400">
                  Todavía no hay cantantes anotados. Cambia a Modo Karaoke arriba para enviar tu canción con tu nombre.
                </div>
              ) : (
                <ol className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-lg overflow-hidden bg-[#0D111A]">
                  {audienceState.karaokeRequests.map((entry, idx) => {
                    const statusMeta = getKaraokeStatusLabel(
                      entry.status,
                      audienceState.karaokeActive,
                    );
                    return (
                      <li
                        key={entry.id}
                        className="px-3 py-2.5 flex items-start gap-2.5"
                      >
                        <span className="w-6 text-center font-mono tabular-nums text-xs font-bold text-sky-300 shrink-0 mt-0.5">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-white truncate">
                              {entry.singerName}
                            </p>
                            <span className={`text-[11px] font-medium shrink-0 ${statusMeta.toneClass}`}>
                              {statusMeta.text}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {entry.track.title} — {entry.track.artist}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span>
                  {audienceState.karaokeActive
                    ? 'Modo Karaoke activo en cabina: los turnos ya están listos para cantar.'
                    : 'Los turnos de Karaoke se activarán automáticamente cuando el DJ pase a Modo Karaoke.'}
                </span>
              </p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
