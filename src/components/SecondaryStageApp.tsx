import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minimize2, Radio, RefreshCw, Tv, Volume2, VolumeX } from 'lucide-react';
import {
  DEFAULT_AUTO_ROOM_ID,
  STAGE_BROADCAST_CHANNEL,
  computeExtrapolatedTimeSec,
  isValidStageMessage,
  normalizeRoomId,
  readPersistedStageSnapshot,
  readRoomIdFromUrl,
  type StageChannelMessage,
  type StageSyncPayload,
} from '../lib/mixtube/stageSync';
import {
  isCastLightModeFromUrl,
  parsePresentationMessage,
  serializePresentationMessage,
} from '../lib/mixtube/castManager';
import { computeVideoTransitionStyles } from '../utils/djEngine';
import { computeKaraokeCrossfadeBlend } from '../lib/mixtube/karaokeEngine';
import { useYouTubePlayer } from '../hooks/useYouTubePlayer';
import { STAGE_BACKDROP_IMAGE } from '../data/catalog';
import { ArtworkImage } from './ArtworkImage';
import { BroadcastLowerThird } from './BroadcastLowerThird';
import { KaraokeLyricsOverlay } from './KaraokeLyricsOverlay';
import { SingerAnnouncementBanner } from './SingerAnnouncementBanner';
import { ApplauseTournamentOverlay } from './ApplauseTournamentOverlay';
import { StageAudioVisualizer } from './StageAudioVisualizer';
import { StageQrOverlay } from './StageQrOverlay';
import { djAudioFx } from '../utils/djAudioFx';

interface PresentationReceiverConnection {
  send: (data: string) => void;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: (() => void) | null;
  onterminate: (() => void) | null;
}

interface PresentationReceiverList {
  connections: PresentationReceiverConnection[];
  onconnectionavailable: ((event: { connection: PresentationReceiverConnection }) => void) | null;
}

interface StageErrorBoundaryState {
  hasError: boolean;
}

class StageErrorBoundary extends Component<{ children: ReactNode }, StageErrorBoundaryState> {
  state: StageErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): StageErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-gradient-to-br from-[#0F172A] via-[#0B1020] to-[#111827] text-slate-100 flex flex-col items-center justify-center p-8 text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
            <Tv className="w-8 h-8" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            Reconectando Pantalla TV MixTube DJ
          </h1>
          <p className="text-sm text-slate-300 max-w-md">
            Se detectó una interrupción temporal en el reproductor de video del televisor.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Recargar señal TV</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface SecondaryStageLiveViewProps {
  stageState: StageSyncPayload;
  roomId: string;
  connected: boolean;
  connectionMode: 'cast' | 'sse' | 'poll' | 'local' | 'waiting';
  castLightMode: boolean;
}

/**
 * Vista en vivo que SOLO se monta cuando `stageState` ya llegó.
 * Garantiza que `containerARef` / `containerBRef` existan en el DOM al inicializar YouTube
 * y activa `initialMuted: true` para autoplay silencioso instantáneo en cualquier Smart TV / Cast.
 */
function SecondaryStageLiveView({
  stageState,
  roomId,
  connected,
  connectionMode,
  castLightMode,
}: SecondaryStageLiveViewProps) {
  const [audioMuted, setAudioMuted] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [clockNow, setClockNow] = useState(() => Date.now());

  const containerARef = useRef<HTMLDivElement | null>(null);
  const containerBRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const loadedVideoARef = useRef<string | null>(null);
  const loadedVideoBRef = useRef<string | null>(null);

  // Reloj interno fluido (20fps) para interpolar karaoke entre paquetes
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 50);
    return () => window.clearInterval(id);
  }, []);

  // Auto-ocultar botones flotantes tras 4s de inactividad del ratón para proyección limpia
  useEffect(() => {
    const bumpControls = () => {
      setControlsVisible(true);
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
      hideControlsTimerRef.current = window.setTimeout(() => setControlsVisible(false), 4500);
    };
    bumpControls();
    window.addEventListener('mousemove', bumpControls);
    window.addEventListener('pointerdown', bumpControls);
    return () => {
      window.removeEventListener('mousemove', bumpControls);
      window.removeEventListener('pointerdown', bumpControls);
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, []);

  const dominantDeck: 'A' | 'B' = stageState.crossfader < 0.5 ? 'A' : 'B';
  // En Modo Cast Ligero (?cast=1) solo cargamos 1 reproductor YouTube activo a la vez
  // para evitar consumir 4 decodificadores simultáneos y prevenir cierres del navegador en Samsung TV / tablets.
  const mountDeckA = !castLightMode || dominantDeck === 'A';
  const mountDeckB = !castLightMode || dominantDeck === 'B';

  const initialVideoA = stageState.deckA.track?.videoId ?? 'FGBhQbmPwH8';
  const initialVideoB = stageState.deckB.track?.videoId ?? 'L93-7vRfxNs';

  const playerA = useYouTubePlayer({
    containerRef: containerARef,
    initialVideoId: initialVideoA,
    initialVolume: 0,
    initialMuted: true,
    mountReady: mountDeckA,
    onReady: () => {},
    onStateChange: () => {},
    onError: () => {},
  });

  const playerB = useYouTubePlayer({
    containerRef: containerBRef,
    initialVideoId: initialVideoB,
    initialVolume: 0,
    initialMuted: true,
    mountReady: mountDeckB,
    onReady: () => {},
    onStateChange: () => {},
    onError: () => {},
  });

  // Reset loaded video tracker if a light-mode player unmounts/remounts
  useEffect(() => {
    if (!mountDeckA) loadedVideoARef.current = null;
  }, [mountDeckA]);

  useEffect(() => {
    if (!mountDeckB) loadedVideoBRef.current = null;
  }, [mountDeckB]);

  // Desbloquear Web Audio en la pantalla TV al primer toque/clic y sincronizar volumen de aplausos
  const lastPlayedApplauseKeyRef = useRef<string | null>(null);
  useEffect(() => djAudioFx.bindGlobalAudioUnlock(), []);

  useEffect(() => {
    djAudioFx.setMasterLevel(1, audioMuted);
    if (!audioMuted) {
      djAudioFx.unlockAndPreloadApplause();
    } else {
      djAudioFx.stopCrowdApplause();
    }
  }, [audioMuted]);

  useEffect(() => {
    if (audioMuted) return;
    const ann = stageState.singerAnnouncement;
    if (!ann?.active || !ann.startedAt) return;
    const kind = ann.kind === 'farewell' ? 'farewell' : 'intro';
    const key = `${kind}:${ann.startedAt}`;
    if (lastPlayedApplauseKeyRef.current === key) return;
    const elapsedMs = Math.max(0, (stageState.sentAt || Date.now()) - ann.startedAt);
    if (elapsedMs > 3000) return;
    lastPlayedApplauseKeyRef.current = key;
    djAudioFx.playCrowdApplause(kind);
  }, [
    audioMuted,
    stageState.sentAt,
    stageState.singerAnnouncement.active,
    stageState.singerAnnouncement.kind,
    stageState.singerAnnouncement.startedAt,
  ]);

  // Sincronizar Plato A (silenciado por defecto en TV para evitar eco y garantizar autoplay)
  useEffect(() => {
    if (!mountDeckA) return;
    const trackA = stageState.deckA.track;
    if (trackA && loadedVideoARef.current !== trackA.videoId) {
      loadedVideoARef.current = trackA.videoId;
      playerA.loadTrack(
        trackA.videoId,
        stageState.deckA.isPlaying,
        Math.floor(stageState.deckA.currentTime),
      );
    } else if (trackA) {
      if (stageState.deckA.isPlaying) {
        playerA.play();
      } else {
        playerA.pause();
      }
      const ytTime = playerA.getTime();
      if (ytTime && Math.abs(ytTime.currentTime - stageState.deckA.currentTime) > 1.8) {
        playerA.seekTo(stageState.deckA.currentTime);
      }
    }
    playerA.setPlaybackRate(stageState.deckA.playbackRate || 1);
    playerA.setVolume(audioMuted ? 0 : Math.round((1 - stageState.crossfader) * 100));
  }, [stageState, audioMuted, mountDeckA, playerA]);

  // Sincronizar Plato B
  useEffect(() => {
    if (!mountDeckB) return;
    const trackB = stageState.deckB.track;
    if (trackB && loadedVideoBRef.current !== trackB.videoId) {
      loadedVideoBRef.current = trackB.videoId;
      playerB.loadTrack(
        trackB.videoId,
        stageState.deckB.isPlaying,
        Math.floor(stageState.deckB.currentTime),
      );
    } else if (trackB) {
      if (stageState.deckB.isPlaying) {
        playerB.play();
      } else {
        playerB.pause();
      }
      const ytTime = playerB.getTime();
      if (ytTime && Math.abs(ytTime.currentTime - stageState.deckB.currentTime) > 1.8) {
        playerB.seekTo(stageState.deckB.currentTime);
      }
    }
    playerB.setPlaybackRate(stageState.deckB.playbackRate || 1);
    playerB.setVolume(audioMuted ? 0 : Math.round(stageState.crossfader * 100));
  }, [stageState, audioMuted, mountDeckB, playerB]);

  const toggleFullscreen = async () => {
    if (!rootRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await rootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignorar si el navegador bloquea fullscreen
    }
  };

  const { layerA, layerB } = computeVideoTransitionStyles(
    stageState.crossfader,
    stageState.transitionMode,
  );
  const karaokeBlend = computeKaraokeCrossfadeBlend(stageState.crossfader);
  const activeDeckSnap =
    karaokeBlend.activeDeck === 'A' ? stageState.deckA : stageState.deckB;
  const activeLyrics =
    karaokeBlend.activeDeck === 'A' ? stageState.lyricsA : stageState.lyricsB;
  const liveCurrentTimeSec = computeExtrapolatedTimeSec(
    activeDeckSnap,
    stageState.sentAt,
    clockNow,
  );
  const displayedRoom = stageState.roomId || (roomId !== DEFAULT_AUTO_ROOM_ID ? roomId : 'LIVE');
  const activeTrack = activeDeckSnap.track;

  return (
    <div
      ref={rootRef}
      data-testid="secondary-stage-screen"
      data-room={displayedRoom}
      data-cast-light={castLightMode ? '1' : '0'}
      className="@container relative w-screen h-screen overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#0B1020] to-[#111827] select-none"
    >
      {/* Capa reactiva de Video Crossfade A/B (con respaldo visual vivo anti-pantalla-negra) */}
      <div
        className="absolute inset-0 transition-[transform,filter] duration-100 ease-out will-change-transform"
        style={{
          transform: stageState.videoFx.transform,
          filter: stageState.videoFx.filter,
        }}
      >
        <img
          src={STAGE_BACKDROP_IMAGE}
          alt="Fondo de escenario TV"
          className="absolute inset-0 w-full h-full object-cover opacity-70"
        />

        {/* Video Layer A */}
        <div
          className="absolute inset-0 overflow-hidden transition-[transform] duration-100 ease-out"
          style={{
            opacity: layerA.opacity,
            transform: layerA.transform,
            clipPath: layerA.clipPath,
            zIndex: layerA.zIndex,
          }}
        >
          {stageState.deckA.track && (
            <ArtworkImage
              src={stageState.deckA.track.thumbnail}
              fallbackSrc={stageState.deckA.track.fallbackArt}
              alt={stageState.deckA.track.title}
              className="w-full h-full object-cover"
            />
          )}
          <div
            ref={containerARef}
            data-testid="tv-player-a"
            className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-500 ${
              mountDeckA && playerA.isPlayingVideo && !stageState.deckA.hideEndScreen
                ? 'opacity-100'
                : 'opacity-0'
            }`}
          />
        </div>

        {/* Video Layer B */}
        <div
          className="absolute inset-0 overflow-hidden transition-[transform] duration-100 ease-out"
          style={{
            opacity: layerB.opacity,
            transform: layerB.transform,
            clipPath: layerB.clipPath,
            zIndex: layerB.zIndex,
          }}
        >
          {stageState.deckB.track && (
            <ArtworkImage
              src={stageState.deckB.track.thumbnail}
              fallbackSrc={stageState.deckB.track.fallbackArt}
              alt={stageState.deckB.track.title}
              className="w-full h-full object-cover"
            />
          )}
          <div
            ref={containerBRef}
            data-testid="tv-player-b"
            className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-500 ${
              mountDeckB && playerB.isPlayingVideo && !stageState.deckB.hideEndScreen
                ? 'opacity-100'
                : 'opacity-0'
            }`}
          />
        </div>
      </div>

      {/* Lavado de luz FX */}
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150"
        style={{
          background: stageState.videoFx.overlayTint,
          opacity: stageState.videoFx.overlayOpacity,
        }}
        aria-hidden="true"
      />

      {/* Visualizador ligero 2D Canvas (z-12) */}
      <div className="pointer-events-none absolute inset-0 z-[12]">
        <StageAudioVisualizer
          enabled={stageState.showTvVisualizer}
          isPlaying={stageState.deckA.isPlaying || stageState.deckB.isPlaying}
          bpm={activeTrack?.bpm ?? 122}
          crossfader={stageState.crossfader}
          micLevelPct={stageState.micLevelPct}
        />
      </div>

      {/* Letras Gigantes de Karaoke proporcionales a 4K */}
      <KaraokeLyricsOverlay
        enabled={stageState.karaokeEnabled}
        lyrics={activeLyrics}
        trackTitle={activeTrack?.title}
        trackArtist={activeTrack?.artist}
        currentTimeSec={liveCurrentTimeSec}
        syncOffsetSec={stageState.karaokeSyncOffset}
        blendOpacity={karaokeBlend.opacity}
        size={stageState.karaokeSize}
      />

      {/* Rótulo profesional inferior (respetando el interruptor Títulos) */}
      {stageState.titlesEnabled && !stageState.karaokeEnabled && (
        <BroadcastLowerThird overlay={stageState.overlay} />
      )}

      {/* Anuncio elegante superior (3.8s entrada / 4s despedida) + cinta minimizada "Cantando › Nombre" */}
      <SingerAnnouncementBanner
        announcement={stageState.singerAnnouncement}
        activeSingerName={stageState.activeSingerName}
        referenceSentAt={stageState.sentAt}
        topOffsetMode="tv"
      />

      {/* Gráfica en vivo del Torneo Karaoke / Aplausómetro proyectada en TV */}
      <ApplauseTournamentOverlay tournament={stageState.tournament} />

      {/* Código QR interactivo proyectado bajo demanda desde la consola */}
      {stageState.audienceQrOverlay?.visible && (
        <StageQrOverlay
          visible={stageState.audienceQrOverlay.visible}
          roomId={stageState.audienceQrOverlay.roomId}
          rockolaCount={stageState.audienceQrOverlay.rockolaCount}
          karaokeCount={stageState.audienceQrOverlay.karaokeCount}
        />
      )}

      {/* Controles discretos que se auto-ocultan para proyección limpia */}
      <div
        className={`absolute top-4 right-4 z-30 flex flex-wrap items-center justify-end gap-2 transition-opacity duration-300 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <span
          data-testid="tv-connection-badge"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/70 border border-white/15 text-xs text-slate-200 backdrop-blur-md"
        >
          <Radio
            className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400' : 'text-amber-300'}`}
            aria-hidden="true"
          />
          <span>
            {connected
              ? `En vivo · Sala ${displayedRoom}${
                  connectionMode === 'cast'
                    ? ' (Cast)'
                    : connectionMode === 'local'
                      ? ' (Local)'
                      : ''
                }`
              : 'Último estado guardado'}
          </span>
        </span>

        <button
          type="button"
          onClick={() => {
            setAudioMuted((m) => {
              const next = !m;
              if (!next) {
                djAudioFx.setMasterLevel(1, false);
                djAudioFx.unlockAndPreloadApplause();
              }
              return next;
            });
          }}
          aria-label={audioMuted ? 'Activar audio en pantalla TV' : 'Silenciar audio en pantalla TV'}
          title="Por defecto la TV está en silencio para evitar eco con los altavoces de la cabina"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/70 hover:bg-black/90 border border-white/15 text-xs text-slate-200 backdrop-blur-md transition-colors"
        >
          {audioMuted ? (
            <>
              <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>TV en silencio</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span>Audio TV activo</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa en TV'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors"
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{isFullscreen ? 'Salir' : 'Pantalla completa'}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Pantalla Secundaria dedicada para TV o Proyector (`?stage=1&room=XXXX&cast=1`).
 * Se sincroniza en vivo mediante 4 canales redundantes (sin pantalla negra nunca):
 * 1) Canal directo `PresentationReceiver` (cuando se abre por Cast directo).
 * 2) Servidor SSE (`/api/stage/stream`) + snapshot inmediato (`/api/stage/state`).
 * 3) Respaldo automático de polling REST cada 2s (vital para navegadores Smart TV Samsung Tizen).
 * 4) `BroadcastChannel` + `localStorage` como acelerador instantáneo en el mismo equipo.
 */
export function SecondaryStageApp() {
  const [roomId, setRoomId] = useState<string>(() => readRoomIdFromUrl() ?? DEFAULT_AUTO_ROOM_ID);
  const [roomInput, setRoomInput] = useState<string>(() => readRoomIdFromUrl() ?? '');
  const [stageState, setStageState] = useState<StageSyncPayload | null>(() =>
    readPersistedStageSnapshot(),
  );
  const [connected, setConnected] = useState(false);
  const [connectionMode, setConnectionMode] = useState<'cast' | 'sse' | 'poll' | 'local' | 'waiting'>('waiting');
  const lastLiveUpdateAtRef = useRef<number>(0);
  const castLightMode = isCastLightModeFromUrl();

  // 1) Canal directo PresentationReceiver (responde inmediatamente con STAGE_RECEIVER_READY)
  useEffect(() => {
    const pres = (
      navigator as unknown as {
        presentation?: { receiver?: { connectionList?: Promise<PresentationReceiverList> } };
      }
    ).presentation;
    if (!pres?.receiver?.connectionList) return;

    let cancelled = false;
    const attachConnection = (conn: PresentationReceiverConnection) => {
      const sendReadyAck = () => {
        try {
          conn.send(
            serializePresentationMessage({
              type: 'STAGE_RECEIVER_READY',
              roomId,
              sentAt: Date.now(),
            }),
          );
        } catch {
          // Ignore send failure
        }
      };

      sendReadyAck();
      conn.onmessage = (event) => {
        if (cancelled) return;
        const msg = parsePresentationMessage(event.data);
        if (!msg) return;
        if (msg.type === 'STAGE_STATE') {
          lastLiveUpdateAtRef.current = Date.now();
          setStageState(msg.payload);
          setConnected(true);
          setConnectionMode('cast');
          sendReadyAck();
        } else if (msg.type === 'STAGE_PING') {
          sendReadyAck();
        }
      };
    };

    void pres.receiver.connectionList
      .then((list) => {
        if (cancelled) return;
        list.connections.forEach(attachConnection);
        list.onconnectionavailable = (ev) => {
          if (!cancelled && ev?.connection) {
            attachConnection(ev.connection);
          }
        };
      })
      .catch(() => {
        // Not running in presentation receiver mode
      });

    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // 2) Sincronización en tiempo real vía Servidor SSE + Snapshot REST + Polling respaldo Samsung Tizen
  useEffect(() => {
    let cancelled = false;
    const queryRoom = encodeURIComponent(roomId);

    const fetchStateSnapshot = (mode: 'sse' | 'poll') => {
      void fetch(`/api/stage/state?room=${queryRoom}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { state?: unknown } | null) => {
          if (cancelled || !data?.state) return;
          if (isValidStageMessage({ type: 'STAGE_STATE', payload: data.state })) {
            lastLiveUpdateAtRef.current = Date.now();
            setStageState(data.state as StageSyncPayload);
            setConnected(true);
            setConnectionMode((prev) => (prev === 'cast' ? 'cast' : mode));
          }
        })
        .catch(() => {
          // Next poll or SSE reconnect will recover
        });
    };

    // Hidratación inmediata del último snapshot en servidor
    fetchStateSnapshot('sse');

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/stage/stream?room=${queryRoom}`);
        const onStateEvent = (event: MessageEvent) => {
          try {
            const parsed = JSON.parse(event.data) as unknown;
            if (isValidStageMessage({ type: 'STAGE_STATE', payload: parsed })) {
              lastLiveUpdateAtRef.current = Date.now();
              setStageState(parsed as StageSyncPayload);
              setConnected(true);
              setConnectionMode((prev) => (prev === 'cast' ? 'cast' : 'sse'));
            }
          } catch {
            // Ignore malformed frame
          }
        };
        es.addEventListener('state', onStateEvent as EventListener);
        es.onerror = () => {
          // EventSource reconnects automatically; polling fallback covers Smart TVs
        };
      } catch {
        es = null;
      }
    }

    // Respaldo ligero cada 2s si SSE no entregó paquetes recientes (p. ej. navegador Samsung Tizen)
    const pollInterval = window.setInterval(() => {
      if (Date.now() - lastLiveUpdateAtRef.current > 2400) {
        fetchStateSnapshot('poll');
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
      es?.close();
    };
  }, [roomId]);

  // 3) Acelerador local vía BroadcastChannel + storage event (cuando comparte origen con la cabina)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'mixtube-dj-stage-snapshot-v1' || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as unknown;
        if (isValidStageMessage({ type: 'STAGE_STATE', payload: parsed })) {
          lastLiveUpdateAtRef.current = Date.now();
          setStageState(parsed as StageSyncPayload);
          setConnected(true);
          setConnectionMode((prev) => (prev === 'cast' || prev === 'sse' ? prev : 'local'));
        }
      } catch {
        // Ignore malformed snapshot
      }
    };
    window.addEventListener('storage', onStorage);

    if (typeof BroadcastChannel === 'undefined') {
      return () => window.removeEventListener('storage', onStorage);
    }

    const channel = new BroadcastChannel(STAGE_BROADCAST_CHANNEL);

    const postPong = () => {
      const msg: StageChannelMessage = { type: 'STAGE_PONG', sentAt: Date.now() };
      channel.postMessage(msg);
    };

    const requestSync = () => {
      const msg: StageChannelMessage = { type: 'STAGE_REQUEST_SYNC', sentAt: Date.now() };
      channel.postMessage(msg);
    };

    channel.onmessage = (event) => {
      if (!isValidStageMessage(event.data)) return;
      if (event.data.type === 'STAGE_STATE') {
        lastLiveUpdateAtRef.current = Date.now();
        setStageState(event.data.payload);
        setConnected(true);
        setConnectionMode((prev) => (prev === 'cast' || prev === 'sse' ? prev : 'local'));
      }
    };

    requestSync();
    postPong();
    const heartbeat = window.setInterval(postPong, 2500);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(heartbeat);
      channel.close();
    };
  }, []);

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = normalizeRoomId(roomInput);
    if (valid) {
      setRoomId(valid);
    } else {
      setRoomId(DEFAULT_AUTO_ROOM_ID);
    }
  };

  return (
    <StageErrorBoundary>
      {!stageState ? (
        <div
          data-testid="secondary-stage-waiting"
          className="min-h-screen w-full bg-gradient-to-br from-[#0F172A] via-[#0B1020] to-[#111827] text-slate-100 flex flex-col items-center justify-center p-6 sm:p-8 text-center gap-5"
        >
          <div className="w-16 h-16 rounded-2xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.2)]">
            <Tv className="w-8 h-8" aria-hidden="true" />
          </div>
          <div className="space-y-2 max-w-md">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Pantalla TV Lista — MixTube DJ
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Conectando en vivo con la cabina DJ
              {roomId !== DEFAULT_AUTO_ROOM_ID ? ` (Sala ${roomId})` : ''}. Mantén abierta la cabina principal para proyectar video, visualizaciones y karaoke.
            </p>
          </div>

          <form
            onSubmit={handleRoomSubmit}
            className="flex flex-wrap items-center justify-center gap-2 bg-[#111520]/90 border border-slate-700/80 rounded-xl p-3.5 max-w-sm w-full"
          >
            <label htmlFor="tv-room-code" className="text-xs text-slate-300 w-full text-left">
              Código de sala (opcional)
            </label>
            <input
              id="tv-room-code"
              type="text"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
              placeholder="Ej. 4K8M"
              maxLength={12}
              className="flex-1 min-w-[120px] px-3 py-2 rounded-lg bg-[#090B10] border border-slate-700 text-sm font-mono-tabular uppercase tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-4 py-2 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors"
            >
              Conectar
            </button>
          </form>
        </div>
      ) : (
        <SecondaryStageLiveView
          stageState={stageState}
          roomId={roomId}
          connected={connected}
          connectionMode={connectionMode}
          castLightMode={castLightMode}
        />
      )}
    </StageErrorBoundary>
  );
}
