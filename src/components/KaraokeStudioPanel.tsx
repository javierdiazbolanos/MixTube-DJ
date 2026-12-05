import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Cast,
  Check,
  Copy,
  ExternalLink,
  Hand,
  Megaphone,
  Mic,
  Mic2,
  MicOff,
  Play,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '../types/dj';
import {
  buildKaraokeSearchQuery,
  type SingerQueueEntry,
} from '../lib/mixtube/singerQueue';
import {
  MIC_PRESETS,
  type MicPresetId,
  type MicSettings,
} from '../lib/mixtube/micEngine';
import { buildCastSafeStageUrl } from '../lib/mixtube/castManager';
import { ArtworkImage } from './ArtworkImage';

export type KaraokeStudioTab = 'cantantes' | 'microfono' | 'pantalla_tv';

interface KaraokeStudioPanelProps {
  activeTab: KaraokeStudioTab;
  onChangeTab: (tab: KaraokeStudioTab) => void;
  // Singer Queue
  singerQueue: SingerQueueEntry[];
  availableTracks: Track[];
  selectedDraftTrack: Track | null;
  onSelectDraftTrack: (track: Track) => void;
  onAddSinger: (singerName: string, track: Track) => void;
  onRemoveSinger: (id: string) => void;
  onMoveSinger: (id: string, direction: 'up' | 'down') => void;
  onLaunchSinger: (entry: SingerQueueEntry) => void;
  onLaunchNextSinger: () => void;
  autoAnnounceSingers: boolean;
  onToggleAutoAnnounceSingers: () => void;
  applauseEnabled?: boolean;
  onToggleApplause?: () => void;
  onSearchKaraokeQuery: (query: string) => void;
  onlyLyricsFilter?: boolean;
  onToggleOnlyLyricsFilter?: (enabled: boolean) => void;
  // Live Web Audio Microphone
  micActive: boolean;
  micError: string | null;
  micSettings: MicSettings;
  micLevelPct: number;
  onToggleMic: () => void;
  onChangeMicSettings: (patch: Partial<MicSettings>) => void;
  onApplyMicPreset: (presetId: MicPresetId) => void;
  // Secondary TV / Projector Screen (SSE + BroadcastChannel)
  roomId: string;
  tvConnected: boolean;
  showTvVisualizer: boolean;
  onToggleTvVisualizer: () => void;
  karaokeEnabled: boolean;
  onToggleKaraoke: () => void;
  titlesEnabled: boolean;
  onToggleTitles: () => void;
  onOpenCastModal?: () => void;
}

const PRESET_LIST: MicPresetId[] = ['studio', 'concert', 'club_echo', 'dry'];

export function KaraokeStudioPanel({
  activeTab,
  onChangeTab,
  singerQueue,
  availableTracks,
  selectedDraftTrack,
  onSelectDraftTrack,
  onAddSinger,
  onRemoveSinger,
  onMoveSinger,
  onLaunchSinger,
  onLaunchNextSinger,
  autoAnnounceSingers,
  onToggleAutoAnnounceSingers,
  applauseEnabled = true,
  onToggleApplause,
  onSearchKaraokeQuery,
  onlyLyricsFilter = false,
  onToggleOnlyLyricsFilter,
  micActive,
  micError,
  micSettings,
  micLevelPct,
  onToggleMic,
  onChangeMicSettings,
  onApplyMicPreset,
  roomId,
  tvConnected,
  showTvVisualizer,
  onToggleTvVisualizer,
  karaokeEnabled,
  onToggleKaraoke,
  titlesEnabled,
  onToggleTitles,
  onOpenCastModal,
}: KaraokeStudioPanelProps) {
  const [singerNameInput, setSingerNameInput] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const stageUrl = useMemo(() => buildCastSafeStageUrl(undefined, roomId, true), [roomId]);
  const waitingCount = useMemo(
    () => singerQueue.filter((e) => e.status === 'waiting').length,
    [singerQueue],
  );
  const currentDraftTrack = selectedDraftTrack ?? availableTracks[0] ?? null;

  const handleAddSingerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDraftTrack) return;
    onAddSinger(singerNameInput || 'Invitado', currentDraftTrack);
    setSingerNameInput('');
  };

  const handleCopyTvUrl = async () => {
    try {
      await navigator.clipboard.writeText(stageUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  return (
    <section
      id="karaoke-studio"
      aria-label="Estudio Karaoke, Micrófono en Vivo y Pantalla TV"
      className="bg-[#131722] border border-slate-800/90 rounded-xl overflow-hidden"
    >
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/90">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
            <Mic2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-slate-100 truncate">
                Estudio Karaoke, Micrófono y Pantalla TV
              </h2>
              {micActive && (
                <span className="text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                  · Mic en vivo
                </span>
              )}
              {tvConnected && (
                <span
                  data-testid="tv-connected-indicator"
                  className="text-[11px] font-semibold text-sky-300 whitespace-nowrap"
                >
                  · TV conectada
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 truncate">
              Cola de cantantes con anuncios en escenario, voz con reverb/eco Web Audio y pantalla limpia para proyector.
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Herramientas de Karaoke y Pantalla TV"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0D12] border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cantantes'}
            onClick={() => onChangeTab('cantantes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'cantantes'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cantantes ({waitingCount})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'microfono'}
            onClick={() => onChangeTab('microfono')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'microfono'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Micrófono {micActive ? 'ON' : ''}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pantalla_tv'}
            onClick={() => onChangeTab('pantalla_tv')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'pantalla_tv'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Tv className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pantalla TV / Proyector</span>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4">
        {/* TAB 1: COLA DE CANTANTES */}
        {activeTab === 'cantantes' && (
          <div className="flex flex-col gap-4">
            {/* Quick Add Singer Form */}
            <form
              onSubmit={handleAddSingerSubmit}
              className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end bg-[#0E121B] border border-slate-800/80 rounded-lg p-3"
            >
              <div className="md:col-span-3 flex flex-col gap-1">
                <label
                  htmlFor="singer-name-input"
                  className="text-[11px] font-medium text-slate-400"
                >
                  Nombre del cantante
                </label>
                <input
                  id="singer-name-input"
                  type="text"
                  value={singerNameInput}
                  onChange={(e) => setSingerNameInput(e.target.value)}
                  placeholder="Ej. Ana, Carlos..."
                  maxLength={40}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D12] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="md:col-span-5 flex flex-col gap-1">
                <label
                  htmlFor="singer-track-select"
                  className="text-[11px] font-medium text-slate-400"
                >
                  Canción para cantar (o elige desde Biblioteca YouTube)
                </label>
                <select
                  id="singer-track-select"
                  value={currentDraftTrack?.videoId ?? ''}
                  onChange={(e) => {
                    const found = availableTracks.find((t) => t.videoId === e.target.value);
                    if (found) onSelectDraftTrack(found);
                  }}
                  className="w-full px-3 py-2 text-xs bg-[#0B0D12] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {availableTracks.map((t) => (
                    <option key={t.videoId} value={t.videoId}>
                      {t.title} — {t.artist}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 flex flex-wrap sm:flex-nowrap items-center gap-2">
                {currentDraftTrack && (
                  <button
                    type="button"
                    onClick={() =>
                      onSearchKaraokeQuery(
                        buildKaraokeSearchQuery(
                          currentDraftTrack.title,
                          currentDraftTrack.artist,
                        ),
                      )
                    }
                    title="Buscar versión Karaoke / Instrumental limpia de esta canción en YouTube"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#1A202E] hover:bg-[#242C3F] border border-amber-400/30 text-amber-200 text-xs font-medium transition-colors whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Buscar Karaoke YT</span>
                  </button>
                )}

                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Añadir cantante</span>
                </button>
              </div>
            </form>

            {/* Controls bar for Singer Queue */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleAutoAnnounceSingers}
                  aria-pressed={autoAnnounceSingers}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    autoAnnounceSingers
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                      : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Anuncio automático en pantalla {autoAnnounceSingers ? 'activo' : 'apagado'}
                  </span>
                </button>
                {onToggleApplause && (
                  <button
                    type="button"
                    data-testid="karaoke-panel-applause-toggle"
                    onClick={onToggleApplause}
                    aria-pressed={applauseEnabled}
                    title="Activar o desactivar sonido de aplausos en la entrada y despedida del cantante"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      applauseEnabled
                        ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                        : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{applauseEnabled ? 'Aplausos ON' : 'Aplausos OFF'}</span>
                  </button>
                )}
                {onToggleOnlyLyricsFilter && (
                  <label
                    title="Al usar Buscar Karaoke YT, filtra únicamente pistas con letra sincronizada (SRT/LRC)"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
                      onlyLyricsFilter
                        ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                        : 'bg-[#0B0D12] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={onlyLyricsFilter}
                      onChange={(e) => onToggleOnlyLyricsFilter(e.target.checked)}
                      data-testid="karaoke-panel-only-lyrics-checkbox"
                      className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                    />
                    <span>Buscar YT solo con letras (SRT)</span>
                  </label>
                )}
                <span className="text-slate-400">
                  Muestra &quot;A continuación canta: Nombre — Canción&quot; en cabina y TV.
                </span>
              </div>

              <button
                type="button"
                disabled={waitingCount === 0}
                onClick={onLaunchNextSinger}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[34px] rounded-lg bg-slate-100 hover:bg-white disabled:opacity-40 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Anunciar y lanzar siguiente</span>
              </button>
            </div>

            {/* Singer Queue List */}
            {singerQueue.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#0B0D12]/60 py-7 px-4 text-center flex flex-col items-center gap-1.5">
                <Users className="w-6 h-6 text-slate-600" aria-hidden="true" />
                <p className="text-xs font-medium text-slate-300">
                  Aún no hay cantantes anotados en la cola.
                </p>
                <p className="text-xs text-slate-500 max-w-md">
                  Escribe el nombre del cantante arriba (o pulsa el icono de micrófono en cualquier canción de la Biblioteca) para armar el orden del show.
                </p>
              </div>
            ) : (
              <div
                data-testid="singer-queue-list"
                className="flex flex-col divide-y divide-slate-800/60 border border-slate-800/80 rounded-lg bg-[#0D1018] overflow-hidden"
              >
                {singerQueue.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3 py-2.5 hover:bg-[#141926] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-6 text-center font-mono-tabular text-xs font-bold text-slate-500 shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="w-10 h-10 rounded-md overflow-hidden border border-slate-800 bg-slate-900 shrink-0">
                        <ArtworkImage
                          src={entry.track.thumbnail}
                          fallbackSrc={entry.track.fallbackArt}
                          alt={entry.track.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-bold text-white truncate">
                            {entry.singerName}
                          </span>
                          {entry.status === 'announcing' && (
                            <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                              · Llamando al escenario…
                            </span>
                          )}
                          {entry.status === 'singing' && (
                            <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                              · En escenario
                            </span>
                          )}
                          {entry.status === 'done' && (
                            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                              · Finalizó
                            </span>
                          )}
                          {entry.isKaraokeTrack && (
                            <span className="text-[11px] font-medium text-emerald-300 whitespace-nowrap">
                              · Pista Karaoke
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 truncate">
                          {entry.track.title} · {entry.track.artist}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLaunchSinger(entry)}
                        aria-label={`Anunciar y cantar ${entry.singerName}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] rounded-md bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-slate-950 border border-amber-400/35 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Anunciar y Cantar</span>
                      </button>

                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveSinger(entry.id, 'up')}
                        aria-label={`Subir turno de ${entry.singerName}`}
                        className="p-1.5 rounded-md bg-slate-800/70 hover:bg-slate-700 disabled:opacity-30 text-slate-300 transition-colors"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === singerQueue.length - 1}
                        onClick={() => onMoveSinger(entry.id, 'down')}
                        aria-label={`Bajar turno de ${entry.singerName}`}
                        className="p-1.5 rounded-md bg-slate-800/70 hover:bg-slate-700 disabled:opacity-30 text-slate-300 transition-colors"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveSinger(entry.id)}
                        aria-label={`Eliminar a ${entry.singerName} de la cola`}
                        className="p-1.5 rounded-md bg-slate-800/70 hover:bg-rose-950 text-slate-400 hover:text-rose-300 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MICRÓFONO EN VIVO (WEB AUDIO API) */}
        {activeTab === 'microfono' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left column: Power, VU Meter, Anti-feedback & Presets */}
            <div className="lg:col-span-5 flex flex-col gap-3 bg-[#0E121B] border border-slate-800/80 rounded-lg p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-pressed={micActive}
                  data-testid="mic-power-button"
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                    micActive
                      ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  }`}
                >
                  {micActive ? (
                    <>
                      <MicOff className="w-4 h-4" aria-hidden="true" />
                      <span>Apagar Micrófono</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" aria-hidden="true" />
                      <span>Activar Micrófono en Vivo</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!micActive}
                  onClick={() => onChangeMicSettings({ muted: !micSettings.muted })}
                  aria-pressed={micSettings.muted}
                  aria-label={micSettings.muted ? 'Activar sonido del micrófono' : 'Silenciar micrófono'}
                  className={`inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 ${
                    micSettings.muted
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                      : 'bg-[#151B28] border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {micSettings.muted ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{micSettings.muted ? 'Silenciado' : 'Mute'}</span>
                </button>
              </div>

              {/* Live VU Level Meter */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 font-medium">Nivel de voz en vivo</span>
                  <span className="font-mono-tabular text-slate-300">
                    {micActive && !micSettings.muted ? `${micLevelPct}%` : 'Inactivo'}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Nivel de entrada del micrófono"
                  aria-valuenow={micLevelPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 w-full rounded-full bg-[#090B10] border border-slate-800 overflow-hidden"
                >
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      micLevelPct > 84
                        ? 'bg-rose-400'
                        : micLevelPct > 55
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${micActive && !micSettings.muted ? micLevelPct : 0}%` }}
                  />
                </div>
              </div>

              {/* Vocal Presets */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-slate-400">
                  Preajuste vocal (Reverb + Eco + Compresor)
                </span>
                <div
                  role="group"
                  aria-label="Preajustes de efecto de micrófono"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                >
                  {PRESET_LIST.map((presetId) => {
                    const p = MIC_PRESETS[presetId];
                    const selected = micSettings.preset === presetId;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        onClick={() => onApplyMicPreset(presetId)}
                        aria-pressed={selected}
                        title={p.description}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                          selected
                            ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                            : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Anti-Feedback Toggle */}
              <button
                type="button"
                onClick={() =>
                  onChangeMicSettings({ antiFeedback: !micSettings.antiFeedback })
                }
                aria-pressed={micSettings.antiFeedback}
                className={`inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${
                  micSettings.antiFeedback
                    ? 'bg-sky-500/10 border-sky-500/35 text-sky-200'
                    : 'bg-[#0B0D12] border-slate-800 text-slate-400'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Protección Anti-Acople (Echo Cancellation)</span>
                </span>
                <span className="font-semibold">
                  {micSettings.antiFeedback ? 'ON' : 'OFF'}
                </span>
              </button>

              {micError && (
                <div
                  role="alert"
                  className="rounded-lg bg-rose-950/50 border border-rose-800 px-3 py-2 text-xs text-rose-200"
                >
                  {micError}
                </div>
              )}
            </div>

            {/* Right column: Tactile Mixing Faders (Volume, Reverb, Echo) */}
            <div className="lg:col-span-7 flex flex-col gap-3.5 bg-[#0E121B] border border-slate-800/80 rounded-lg p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Mezclador de Voz en Tiempo Real (Web Audio API)
                </span>
                <span className="text-[11px] text-slate-400">
                  Compresor vocal activo · Latencia ultra baja
                </span>
              </div>

              {/* Slider 1: Vocal Volume */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="mic-volume-slider" className="text-slate-300 font-medium">
                    Volumen de Voz
                  </label>
                  <span className="font-mono-tabular text-amber-300 font-semibold">
                    {Math.round(micSettings.volume * 100)}%
                  </span>
                </div>
                <input
                  id="mic-volume-slider"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={micSettings.volume}
                  onChange={(e) =>
                    onChangeMicSettings({ volume: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              {/* Slider 2: Studio Reverb (ConvolverNode) */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="mic-reverb-slider" className="text-slate-300 font-medium">
                    Reverb de Escenario (ConvolverNode)
                  </label>
                  <span className="font-mono-tabular text-sky-300 font-semibold">
                    {Math.round(micSettings.reverb * 100)}%
                  </span>
                </div>
                <input
                  id="mic-reverb-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={micSettings.reverb}
                  onChange={(e) =>
                    onChangeMicSettings({ reverb: parseFloat(e.target.value) })
                  }
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>

              {/* Slider 3: Slap / Club Echo (DelayNode) */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="mic-echo-slider" className="text-slate-300 font-medium">
                    Eco Karaoke (DelayNode)
                  </label>
                  <span className="font-mono-tabular text-emerald-300 font-semibold">
                    {Math.round(micSettings.echo * 100)}%
                  </span>
                </div>
                <input
                  id="mic-echo-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={micSettings.echo}
                  onChange={(e) =>
                    onChangeMicSettings({ echo: parseFloat(e.target.value) })
                  }
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-slate-800/70">
                Consejo profesional: usa auriculares o coloca el micrófono detrás de los parlantes para disfrutar de la reverb y el eco al máximo volumen sin acople.
              </p>
            </div>
          </div>
        )}

        {/* TAB 3: PANTALLA SECUNDARIA TV / PROYECTOR (BroadcastChannel) */}
        {activeTab === 'pantalla_tv' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <Radio
                  className={`w-4 h-4 ${tvConnected ? 'text-emerald-400' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-slate-200">
                  {tvConnected
                    ? 'Pantalla Secundaria TV conectada y sincronizada en vivo'
                    : 'Abre una ventana limpia para arrastrarla a tu TV o proyector'}
                </span>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Sala en vivo <strong className="font-mono-tabular text-amber-300">{roomId}</strong>: la pantalla secundaria recibe en tiempo real el video en crossfade, visualizaciones y letras gigantes 4K mediante conexión directa por servidor y <strong className="text-slate-200">Cast</strong>, incluso en otra TV o navegador.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onOpenCastModal && (
                  <button
                    type="button"
                    onClick={onOpenCastModal}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    <Cast className="w-4 h-4" aria-hidden="true" />
                    <span>Cast / QR TV y Tablet</span>
                  </button>
                )}

                <a
                  href={stageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="open-tv-stage-link"
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Tv className="w-4 h-4" aria-hidden="true" />
                  <span>Abrir Pantalla TV</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={handleCopyTvUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-[#1A202E] hover:bg-[#242C3F] border border-slate-700 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-300">Enlace copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copiar enlace TV</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Stage Layers sent to TV / Projector */}
            <div className="lg:col-span-5 flex flex-col gap-2 bg-[#0E121B] border border-slate-800/80 rounded-lg p-3.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Capas activas en escenario y TV
              </span>

              <button
                type="button"
                onClick={onToggleTvVisualizer}
                aria-pressed={showTvVisualizer}
                className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  showTvVisualizer
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                    : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Visualizador musical 2D (sin GPU)</span>
                </span>
                <span className="font-semibold">{showTvVisualizer ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleKaraoke}
                aria-pressed={karaokeEnabled}
                className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  karaokeEnabled
                    ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                    : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Letras gigantes de Karaoke</span>
                </span>
                <span className="font-semibold">{karaokeEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleTitles}
                aria-pressed={titlesEnabled}
                className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  titlesEnabled
                    ? 'bg-slate-800 border-slate-700 text-slate-100'
                    : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>Rótulos inferiores de canción</span>
                <span className="font-semibold">{titlesEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
