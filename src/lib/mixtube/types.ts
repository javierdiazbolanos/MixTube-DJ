/**
 * @module mixtube/types
 * @description Tipos TypeScript reutilizables del motor MixTube DJ (audio, crossfade de video,
 * AutoMix anti-repetición, compatibilidad armónica Camelot, Hot Cues, Auto-Loop y rótulos).
 */

export type DeckId = 'A' | 'B';

export type MusicStyle =
  | 'House & Dance'
  | 'Latino & Reggaetón'
  | 'Pop & Hits'
  | 'Synthwave & Chill'
  | 'Techno & Club'
  | 'Rock Clásico';

/** Modos de transición visual del escenario de video (100% GPU-friendly / compositor-only). */
export type VideoTransitionMode = 'dissolve' | 'wipe' | 'zoom' | 'cut';

/** Curvas profesionales de mezcla de audio en el crossfader. */
export type CrossfadeCurveType = 'equal_power' | 'club_punch' | 'fast_cut';

export type AutoMixSource = 'style' | 'custom_radio' | 'bpm_range' | 'playlist' | 'rockola';

/** Modo de generación automática para la AutoLista Libre. */
export type CustomRadioMode = 'style' | 'artist' | 'similar';

/** AutoLista personalizada guardada por el DJ para reutilizarla en futuros eventos. */
export interface SavedCustomAutoList {
  id: string;
  label: string;
  seed: string;
  mode: CustomRadioMode;
  createdAt: number;
}

export type AutoMixPresetId =
  | 'club_smooth'
  | 'party_dynamic'
  | 'radio_express'
  | 'energy_drop';

/** Curva de energía del evento para guiar el tempo del AutoMix. */
export type EnergyCurveMode = 'balanced' | 'build_up' | 'peak' | 'chill';

export type OverlayPhase = 'hidden' | 'entering' | 'visible' | 'exiting';

/** Notación armónica Camelot (1A..12A menores, 1B..12B mayores) usada por software DJ pro. */
export type CamelotKey =
  | '1A' | '2A' | '3A' | '4A' | '5A' | '6A' | '7A' | '8A' | '9A' | '10A' | '11A' | '12A'
  | '1B' | '2B' | '3B' | '4B' | '5B' | '6B' | '7B' | '8B' | '9B' | '10B' | '11B' | '12B';

/** Representa una pista musical lista para mezclarse en un plato o cola AutoMix. */
export interface Track {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  channel: string;
  album?: string;
  year?: string;
  style: MusicStyle;
  bpm: number;
  /** Tonalidad armónica Camelot opcional (p. ej. "8A"). */
  camelotKey?: CamelotKey;
  durationSec: number;
  thumbnail: string;
  fallbackArt: string;
  /** Disponibilidad verificada de letra sincronizada (LRC/SRT) para Karaoke. */
  lyricsStatus?: 'synced' | 'plain' | 'none';
  /** Indica si el video en YouTube reporta subtítulos CC integrados. */
  hasYoutubeCaptions?: boolean;
}

/** Estado del ecualizador de 3 bandas por plato (-1 corte total, 0 plano, +1 realce). */
export interface DeckEqState {
  low: number;
  mid: number;
  high: number;
}

/** Longitudes de Auto-Loop musical desde 1/16 hasta 32 beats (estilo YouDJ / CDJ). */
export type LoopBeats = 0.0625 | 0.125 | 0.25 | 0.5 | 1 | 2 | 4 | 8 | 16 | 32;

export const LOOP_BEAT_STEPS: readonly LoopBeats[] = [
  0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32,
];

/** Estado de bucle automático sincronizado al tempo (1/16 hasta 32 beats). */
export interface DeckLoopState {
  active: boolean;
  beats: LoopBeats;
  startSec: number;
  endSec: number;
}

/** Estado completo de reproducción de un plato (Deck A o Deck B). */
export interface DeckState {
  id: DeckId;
  track: Track | null;
  isPlaying: boolean;
  isReady: boolean;
  currentTime: number;
  duration: number;
  cuePoint: number;
  /** 3 puntos de salto rápido (Hot Cues) en segundos, o null si están vacíos. */
  hotCues: [number | null, number | null, number | null];
  /** Estado del bucle rítmico automático. */
  loop: DeckLoopState;
  volume: number; // 0..1
  muted: boolean;
  playbackRate: number; // 0.75..1.25
  eq: DeckEqState;
  embedError: string | null;
}

/** Configuración completa del motor AutoMix Pro. */
export interface AutoMixConfig {
  enabled: boolean;
  source: AutoMixSource;
  style: MusicStyle;
  /** Texto libre para AutoLista personalizada (ej. "Salsa clásica", "Bad Bunny", "80s Disco"). */
  customRadioSeed: string;
  /** Criterio de búsqueda de la AutoLista libre: estilo/ambiente, solo el artista, o artista + similares. */
  customRadioMode: CustomRadioMode;
  /** Rango mínimo de BPM cuando source === 'bpm_range'. */
  bpmMin: number;
  /** Rango máximo de BPM cuando source === 'bpm_range'. */
  bpmMax: number;
  preset: AutoMixPresetId;
  energyCurve: EnergyCurveMode;
  transitionSeconds: number;
  triggerBeforeEndSec: number;
  playlistTitle: string | null;
  avoidEndScreens: boolean;
  autoBpmSync: boolean;
  smartIntroSkip: boolean;
  autoBassSwap: boolean;
  autoTransitionFx: boolean;
  /** Desactivado por defecto para respetar siempre la transición elegida por el usuario. */
  autoRotateVideoMode: boolean;
  smartBpmOrder: boolean;
  /** Evita repetir canciones durante todo el evento y evita artistas consecutivos. */
  noRepeatSession: boolean;
}

/** Telemetría ligera en tiempo real del motor AutoMix para UI o integraciones externas. */
export interface AutoMixLiveStatus {
  phase: 'idle' | 'watching' | 'precued' | 'mixing' | 'tempo_glide';
  secondsUntilMix: number | null;
  effectiveTriggerSec: number;
  preCuedVideoId: string | null;
  preCuedDeck: DeckId | null;
  transitionProgress: number; // 0..1
  stepLabel: string;
}

/** Estado del rótulo profesional (Lower-Third) con ciclo Fade-In -> 1 min -> Fade-Out. */
export interface BroadcastOverlayState {
  track: Track | null;
  deck: DeckId;
  phase: OverlayPhase;
  triggeredAtMs: number;
  elapsedMs: number;
  visibleDurationMs: number;
  sourceLabel: string;
}

export interface ParsedYouTubeInput {
  kind: 'video' | 'playlist' | 'search' | 'invalid';
  videoId?: string;
  playlistId?: string;
  query?: string;
}

/** Estilos CSS calculados para cada capa de video durante el crossfade. */
export interface VideoLayerStyle {
  opacity: number;
  transform: string;
  clipPath: string;
  zIndex: number;
}
