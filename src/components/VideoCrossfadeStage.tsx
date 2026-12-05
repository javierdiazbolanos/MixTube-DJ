import { useRef, useState } from 'react';
import { Cast, Eye, EyeOff, Maximize2, Mic2, Minimize2, QrCode, RotateCcw, Search, Sparkles, Type } from 'lucide-react';
import type {
  BroadcastOverlayState,
  DeckState,
  VideoTransitionMode,
} from '../types/dj';
import { computeVideoTransitionStyles } from '../utils/djEngine';
import {
  computeKaraokeCrossfadeBlend,
  type TrackLyricsPayload,
} from '../lib/mixtube/karaokeEngine';
import { STAGE_BACKDROP_IMAGE } from '../data/catalog';
import { ArtworkImage } from './ArtworkImage';
import { BroadcastLowerThird } from './BroadcastLowerThird';
import { KaraokeLyricsOverlay } from './KaraokeLyricsOverlay';
import { SingerAnnouncementBanner } from './SingerAnnouncementBanner';
import { ApplauseTournamentOverlay } from './ApplauseTournamentOverlay';
import { StageQrOverlay } from './StageQrOverlay';
import type { SingerAnnouncementState } from '../lib/mixtube/singerQueue';
import type { TournamentStageSnapshot } from '../lib/mixtube/tournamentEngine';
import type { StageSyncPayload } from '../lib/mixtube/stageSync';

import type { VideoFxVisualState } from '../utils/scratchPhysics';

export interface VideoCrossfadeStageProps {
  deckA: DeckState;
  deckB: DeckState;
  containerARef: React.RefObject<HTMLDivElement | null>;
  containerBRef: React.RefObject<HTMLDivElement | null>;
  isVideoPlayingA: boolean;
  isVideoPlayingB: boolean;
  hideEndScreenA?: boolean;
  hideEndScreenB?: boolean;
  crossfader: number;
  transitionMode: VideoTransitionMode;
  onChangeTransitionMode: (mode: VideoTransitionMode) => void;
  overlay: BroadcastOverlayState;
  onReplayOverlay: () => void;
  isAutoTransitioning: boolean;
  autoMixStageLabel?: string | null;
  autoRotateVideoMode?: boolean;
  videoFx: VideoFxVisualState;
  /**
   * Slot opcional para sobreponer tus propias visualizaciones (Canvas, SVG, espectro, etc.)
   * directamente encima del crossfade de video (z-index: 12) y debajo de los títulos.
   */
  visualizationOverlay?: React.ReactNode;
  /**
   * Slot opcional para reemplazar el rótulo profesional incorporado por tu propio componente de título.
   */
  customTitleOverlay?: React.ReactNode;
  /** Activa o apaga completamente los títulos inferiores (Lower-Third) del video. */
  titlesEnabled?: boolean;
  onToggleTitles?: () => void;
  /** Activa el modo Karaoke profesional centrado sobre el video. */
  karaokeEnabled?: boolean;
  onToggleKaraoke?: () => void;
  lyricsA?: TrackLyricsPayload | null;
  lyricsB?: TrackLyricsPayload | null;
  karaokeSyncOffset?: number;
  onChangeKaraokeSyncOffset?: (offsetSec: number) => void;
  karaokeSize?: 'normal' | 'large';
  onChangeKaraokeSize?: (size: 'normal' | 'large') => void;
  onSearchKaraokeVersion?: () => void;
  /** Banner automático proporcional "Al escenario: <Nombre>" (5s) y despedida 4s */
  singerAnnouncement?: SingerAnnouncementState;
  /** Nombre del cantante en escena para la cinta minimizada "Cantando ▸ Nombre" */
  activeSingerName?: string | null;
  /** Permite al DJ omitir el conteo de 5s de llamado al escenario y comenzar de inmediato */
  onSkipSingerCountdown?: () => void;
  /** Abre el centro de proyección Cast / TV / Control Remoto Tablet */
  onOpenCastModal?: () => void;
  /** Indica si hay una pantalla TV o control remoto conectado en vivo */
  tvConnected?: boolean;
  /** Gráfica en vivo del Torneo Karaoke / Aplausómetro */
  tournament?: TournamentStageSnapshot | null;
  /** Oculta la barra de transición DJ para el Modo Karaoke Fácil */
  hideTransitionBar?: boolean;
  /** Código QR del público proyectado bajo demanda sobre el escenario */
  audienceQrOverlay?: StageSyncPayload['audienceQrOverlay'];
  /** Abre el modal QR interactivo del público desde la barra de video */
  onOpenAudienceQrModal?: () => void;
  /** Total de solicitudes activas del público (Rockola + Karaoke) */
  audiencePendingCount?: number;
  /** Reduce controles duplicados en la barra superior del monitor (ya disponibles en Cue Pads) */
  compactChrome?: boolean;
  /** Etiqueta discreta opcional de la fuente de la onda reactiva (ej. 'Onda · Canción' o 'FFT · Video') */
  audioSourceBadge?: string | null;
}

const TRANSITION_MODES: Array<{ id: VideoTransitionMode; label: string }> = [
  { id: 'dissolve', label: 'Disolver' },
  { id: 'wipe', label: 'Cortinilla' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'cut', label: 'Corte' },
];

export function VideoCrossfadeStage({
  deckA,
  deckB,
  containerARef,
  containerBRef,
  isVideoPlayingA,
  isVideoPlayingB,
  hideEndScreenA = false,
  hideEndScreenB = false,
  crossfader,
  transitionMode,
  onChangeTransitionMode,
  overlay,
  onReplayOverlay,
  isAutoTransitioning,
  autoMixStageLabel,
  autoRotateVideoMode = false,
  videoFx,
  visualizationOverlay,
  customTitleOverlay,
  titlesEnabled = true,
  onToggleTitles,
  karaokeEnabled = false,
  onToggleKaraoke,
  lyricsA = null,
  lyricsB = null,
  karaokeSyncOffset = 0,
  onChangeKaraokeSyncOffset,
  karaokeSize = 'normal',
  onChangeKaraokeSize,
  onSearchKaraokeVersion,
  singerAnnouncement,
  activeSingerName = null,
  onSkipSingerCountdown,
  onOpenCastModal,
  tvConnected = false,
  tournament = null,
  hideTransitionBar = false,
  audienceQrOverlay = null,
  onOpenAudienceQrModal,
  audiencePendingCount = 0,
  compactChrome = false,
  audioSourceBadge = null,
}: VideoCrossfadeStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const { layerA, layerB } = computeVideoTransitionStyles(crossfader, transitionMode);
  const mixPctA = Math.round((1 - crossfader) * 100);
  const mixPctB = Math.round(crossfader * 100);

  // Sincronización de karaoke con el crossfader A/B
  const karaokeBlend = computeKaraokeCrossfadeBlend(crossfader);
  const karaokeDeck = karaokeBlend.activeDeck === 'A' ? deckA : deckB;
  const activeLyrics = karaokeBlend.activeDeck === 'A' ? lyricsA : lyricsB;

  const toggleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await stageRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen may be restricted inside some iframes
    }
  };

  return (
    <section
      aria-label="Monitor de mezcla de video"
      className="flex flex-col gap-2.5"
    >
      {/* 16:9 Live Video Crossfade Monitor (@container enables proportional cqw scaling up to 4K fullscreen) */}
      <div
        ref={stageRef}
        data-testid="video-crossfade-stage"
        data-crossfader={crossfader.toFixed(2)}
        data-mode={transitionMode}
        data-fx={videoFx.label || 'none'}
        className="@container relative w-full aspect-video rounded-xl overflow-hidden bg-[#07090D] border border-slate-800 shadow-2xl select-none"
      >
        {/* Video FX Reactive Wrapper (Compositor-Only Transform + Filter) */}
        <div
          className="absolute inset-0 transition-[transform,filter] duration-100 ease-out will-change-transform"
          style={{
            transform: videoFx.transform,
            filter: videoFx.filter,
          }}
        >
          {/* Base dark studio backdrop */}
          <img
            src={STAGE_BACKDROP_IMAGE}
            alt="Escenario de mezcla visual"
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />

          {/* Video Layer A */}
          <div
            data-testid="video-layer-a"
            className="absolute inset-0 overflow-hidden transition-[transform] duration-100 ease-out"
            style={{
              opacity: layerA.opacity,
              transform: layerA.transform,
              clipPath: layerA.clipPath,
              zIndex: layerA.zIndex,
            }}
          >
            {/* Fallback / paused visual cover */}
            {deckA.track && (
              <div className="absolute inset-0">
                <ArtworkImage
                  src={deckA.track.thumbnail}
                  fallbackSrc={deckA.track.fallbackArt}
                  alt={`Visual Plato A: ${deckA.track.title}`}
                  className={`w-full h-full object-cover transition-transform duration-700 ${
                    deckA.isPlaying ? 'scale-105' : 'scale-100 opacity-85'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-tr from-black/50 via-transparent to-amber-500/10" />
              </div>
            )}

            {/* Real YouTube IFrame Player A (smoothly masked before YouTube's final-20s end-screen cards) */}
            <div
              ref={containerARef}
              className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-500 ${
                isVideoPlayingA && !hideEndScreenA ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>

          {/* Video Layer B */}
          <div
            data-testid="video-layer-b"
            className="absolute inset-0 overflow-hidden transition-[transform] duration-100 ease-out"
            style={{
              opacity: layerB.opacity,
              transform: layerB.transform,
              clipPath: layerB.clipPath,
              zIndex: layerB.zIndex,
            }}
          >
            {deckB.track && (
              <div className="absolute inset-0">
                <ArtworkImage
                  src={deckB.track.thumbnail}
                  fallbackSrc={deckB.track.fallbackArt}
                  alt={`Visual Plato B: ${deckB.track.title}`}
                  className={`w-full h-full object-cover transition-transform duration-700 ${
                    deckB.isPlaying ? 'scale-105' : 'scale-100 opacity-85'
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-tl from-black/50 via-transparent to-sky-500/10" />
              </div>
            )}

            {/* Real YouTube IFrame Player B (smoothly masked before YouTube's final-20s end-screen cards) */}
            <div
              ref={containerBRef}
              className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-500 ${
                isVideoPlayingB && !hideEndScreenB ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>
        </div>

        {/* Synchronized FX Stage Light Wash */}
        <div
          className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150"
          style={{
            background: videoFx.overlayTint,
            opacity: videoFx.overlayOpacity,
          }}
          aria-hidden="true"
        />

        {/* Reusable External Visualization Layer Slot (z-12, above crossfade video, below titles) */}
        {visualizationOverlay && (
          <div className="pointer-events-none absolute inset-0 z-[12]">
            {visualizationOverlay}
          </div>
        )}

        {/* Top subtle broadcast bar inside video stage */}
        <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-3.5 py-2.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent">
          <div className="flex items-center gap-2 text-xs font-mono-tabular text-slate-200 min-w-0">
            <span className="text-amber-300 font-semibold whitespace-nowrap">A {mixPctA}%</span>
            <span aria-hidden="true" className="text-slate-500">/</span>
            <span className="text-sky-300 font-semibold whitespace-nowrap">B {mixPctB}%</span>
            {videoFx.label && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span
                  data-testid="video-fx-label"
                  className="font-display font-semibold text-amber-300 tracking-wide truncate"
                >
                  {videoFx.label}
                </span>
              </>
            )}
            {!videoFx.label && (isAutoTransitioning || autoMixStageLabel) && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span
                  data-testid="stage-automix-status"
                  className="font-sans text-amber-200 inline-flex items-center gap-1 whitespace-nowrap truncate"
                >
                  <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{autoMixStageLabel || 'Mezclando'}</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!compactChrome && onToggleKaraoke && (
              <button
                type="button"
                onClick={onToggleKaraoke}
                aria-pressed={karaokeEnabled}
                title="Activar o desactivar modo Karaoke centrado con letras sincronizadas"
                aria-label={karaokeEnabled ? 'Desactivar modo Karaoke' : 'Activar modo Karaoke'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
                  karaokeEnabled
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                    : 'bg-black/55 hover:bg-black/80 text-slate-200 border-white/12'
                }`}
              >
                <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Karaoke</span>
              </button>
            )}
            {!compactChrome && onToggleTitles && (
              <button
                type="button"
                onClick={onToggleTitles}
                aria-pressed={titlesEnabled}
                title={
                  titlesEnabled
                    ? 'Apagar los títulos inferiores de la canción'
                    : 'Activar los títulos inferiores de la canción'
                }
                aria-label={
                  titlesEnabled
                    ? 'Apagar títulos inferiores'
                    : 'Activar títulos inferiores'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                  titlesEnabled
                    ? 'bg-black/55 hover:bg-black/80 text-slate-200 border-white/15'
                    : 'bg-black/75 hover:bg-black/90 text-slate-400 border-white/10 line-through decoration-slate-500'
                }`}
              >
                {titlesEnabled ? (
                  <Eye className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {titlesEnabled ? 'Títulos' : 'Sin títulos'}
                </span>
              </button>
            )}
            {!compactChrome && titlesEnabled && !karaokeEnabled && (
              <button
                type="button"
                onClick={onReplayOverlay}
                title="Volver a mostrar el título durante 1 minuto"
                aria-label="Mostrar rótulo de canción durante un minuto"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-black/55 hover:bg-black/80 text-slate-200 text-xs font-medium border border-white/12 transition-colors whitespace-nowrap"
              >
                <Type className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">1 min</span>
              </button>
            )}
            {!compactChrome && onOpenAudienceQrModal && (
              <button
                type="button"
                onClick={onOpenAudienceQrModal}
                data-testid="stage-qr-button"
                aria-pressed={Boolean(audienceQrOverlay?.visible)}
                title="Mostrar código QR del público para Rockola y Karaoke"
                aria-label="Abrir código QR para el público"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
                  audienceQrOverlay?.visible
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                    : 'bg-black/55 hover:bg-black/80 text-slate-200 border-white/15'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">QR</span>
                {audiencePendingCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px]">
                    ({audiencePendingCount})
                  </span>
                )}
              </button>
            )}
            {audioSourceBadge && (
              <span
                data-testid="stage-audio-source-label"
                className="hidden sm:inline text-[11px] font-mono-tabular text-slate-300/90 px-2 py-1 rounded-md bg-black/45 border border-white/10 whitespace-nowrap"
              >
                {audioSourceBadge}
              </span>
            )}
            {onOpenCastModal && (
              <button
                type="button"
                onClick={onOpenCastModal}
                data-testid="stage-cast-button"
                aria-pressed={tvConnected}
                title="Enviar por Cast, abrir Pantalla TV o Control Remoto Tablet"
                aria-label="Enviar por Cast a TV, monitor o tablet"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap ${
                  tvConnected
                    ? 'bg-emerald-400 text-slate-950 border-emerald-300 shadow-sm'
                    : 'bg-black/55 hover:bg-black/80 text-slate-200 border-white/15'
                }`}
              >
                <Cast className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Cast</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Salir de pantalla completa' : 'Ver video en pantalla completa'}
              aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Ver video en pantalla completa'}
              className="p-1.5 rounded-md bg-black/55 hover:bg-black/80 text-slate-200 border border-white/12 transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Centered Pro Karaoke Lyrics Stage Layer (z-18, above crossfade + visualizations) */}
        <KaraokeLyricsOverlay
          enabled={karaokeEnabled}
          lyrics={activeLyrics}
          trackTitle={karaokeDeck.track?.title}
          trackArtist={karaokeDeck.track?.artist}
          currentTimeSec={karaokeDeck.currentTime}
          syncOffsetSec={karaokeSyncOffset}
          blendOpacity={karaokeBlend.opacity}
          size={karaokeSize}
        />

        {/* Professional Broadcast Lower-Third Overlay (can be turned off via Títulos toggle or paused in Karaoke) */}
        {titlesEnabled && !karaokeEnabled && (customTitleOverlay ?? <BroadcastLowerThird overlay={overlay} />)}

        {/* Pantalla previa "Al escenario" (5s) / despedida (4s) + cinta minimizada "Cantando › Nombre" */}
        {singerAnnouncement && (
          <SingerAnnouncementBanner
            announcement={singerAnnouncement}
            activeSingerName={activeSingerName}
            topOffsetMode="console"
            onSkipCountdown={onSkipSingerCountdown}
          />
        )}

        {/* Live Applause-O-Meter Tournament Bar Chart Overlay */}
        <ApplauseTournamentOverlay tournament={tournament} />

        {/* On-Demand Audience QR Overlay */}
        {audienceQrOverlay?.visible && (
          <StageQrOverlay
            visible={audienceQrOverlay.visible}
            roomId={audienceQrOverlay.roomId}
            rockolaCount={audienceQrOverlay.rockolaCount}
            karaokeCount={audienceQrOverlay.karaokeCount}
          />
        )}
      </div>

      {/* Video Transition Mode Bar — hidden in Simplified Karaoke Mode to reduce visual fatigue */}
      {!hideTransitionBar && (
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
            Transición de video
          </span>
          {autoRotateVideoMode && (
            <span className="text-[11px] text-sky-300/90 whitespace-nowrap">
              (Rotación auto)
            </span>
          )}
        </div>
        <div
          role="group"
          aria-label="Modo de transición de video"
          className="flex items-center gap-1 p-1 rounded-lg bg-[#141822] border border-slate-800/90"
        >
          {TRANSITION_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeTransitionMode(m.id)}
              aria-pressed={transitionMode === m.id}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                transitionMode === m.id
                  ? 'bg-slate-200 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      )}
      {/* Compact Pro Karaoke Control Strip (appears cleanly only when Karaoke Mode is enabled) */}
      {karaokeEnabled && (
        <div
          data-testid="karaoke-control-strip"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#141822] border border-amber-400/30 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Mic2 className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-amber-200 whitespace-nowrap">
              Karaoke Plato {karaokeBlend.activeDeck}
            </span>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="text-slate-300 truncate">
              {activeLyrics?.status === 'loading'
                ? 'Buscando letra...'
                : activeLyrics?.status === 'synced'
                  ? `Letra sincronizada (${activeLyrics.lines.length} frases)`
                  : activeLyrics?.status === 'plain'
                    ? 'Letra estimada (ajusta Sincro)'
                    : activeLyrics?.status === 'instrumental'
                      ? 'Pista instrumental'
                      : 'Sin letra LRC'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timing Sync Nudge (+/- 0.5s) to align YouTube video intros with studio LRC */}
            {onChangeKaraokeSyncOffset && (
              <div
                role="group"
                aria-label="Sincronización de letra Karaoke"
                className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0D12] border border-slate-800"
              >
                <span className="px-1.5 text-[11px] text-slate-400">Sincro</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeKaraokeSyncOffset(Math.round((karaokeSyncOffset - 0.5) * 10) / 10)
                  }
                  aria-label="Atrasar letra 0.5 segundos"
                  className="px-1.5 py-0.5 text-[11px] font-mono-tabular text-slate-300 hover:bg-slate-800 rounded"
                >
                  -0.5s
                </button>
                <span className="px-1.5 text-[11px] font-mono-tabular text-amber-300 min-w-[42px] text-center">
                  {karaokeSyncOffset > 0 ? `+${karaokeSyncOffset.toFixed(1)}s` : `${karaokeSyncOffset.toFixed(1)}s`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeKaraokeSyncOffset(Math.round((karaokeSyncOffset + 0.5) * 10) / 10)
                  }
                  aria-label="Adelantar letra 0.5 segundos"
                  className="px-1.5 py-0.5 text-[11px] font-mono-tabular text-slate-300 hover:bg-slate-800 rounded"
                >
                  +0.5s
                </button>
                {karaokeSyncOffset !== 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeKaraokeSyncOffset(0)}
                    title="Restablecer sincronización a 0.0s"
                    aria-label="Restablecer sincronización de letra"
                    className="p-0.5 text-slate-400 hover:text-white rounded"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {/* Font Size Toggle (Normal / Grande para TV y proyector) */}
            {onChangeKaraokeSize && (
              <div
                role="group"
                aria-label="Tamaño de letra Karaoke"
                className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0D12] border border-slate-800"
              >
                <button
                  type="button"
                  onClick={() => onChangeKaraokeSize('normal')}
                  aria-pressed={karaokeSize === 'normal'}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    karaokeSize === 'normal'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  onClick={() => onChangeKaraokeSize('large')}
                  aria-pressed={karaokeSize === 'large'}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    karaokeSize === 'large'
                      ? 'bg-amber-400 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Grande
                </button>
              </div>
            )}

            {/* 1-Click Search Karaoke / Instrumental Version on YouTube (Zero-GPU solution!) */}
            {onSearchKaraokeVersion && karaokeDeck.track && (
              <button
                type="button"
                onClick={onSearchKaraokeVersion}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202E] hover:bg-[#242C3F] text-amber-200 border border-amber-400/25 text-[11px] font-medium transition-colors whitespace-nowrap"
              >
                <Search className="w-3 h-3" aria-hidden="true" />
                <span>Buscar Karaoke YT</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
