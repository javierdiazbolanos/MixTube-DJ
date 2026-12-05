/**
 * @module mixtube/automixEngine
 * @description Motor AutoMix DJ de nivel profesional para eventos en vivo (sin consumo de GPU).
 * Incluye:
 * - Protección anti-pantallas finales de YouTube (cierre antes de los últimos 22s).
 * - Pre-carga silenciosa (Pre-Cue) del siguiente tema para transiciones sin pausas.
 * - Selección anti-repetición para eventos completos (historial de sesión + enfriamiento de artista).
 * - Compatibilidad armónica Camelot + Curva de Energía (Equilibrada, Subida, Clímax, Chill).
 * - Auto-Sync BPM con regreso gradual al tempo natural y Auto Bass-Swap EQ.
 * - Cálculo de Auto-Loop sincronizado al beat (4, 8 o 16 beats).
 */

import type {
  AutoMixConfig,
  AutoMixPresetId,
  CamelotKey,
  DeckEqState,
  DeckLoopState,
  EnergyCurveMode,
  LoopBeats,
  MusicStyle,
  Track,
  VideoTransitionMode,
} from './types';
import { LOOP_BEAT_STEPS } from './types';
import { computeEnergyFlowScore, computeHarmonicScore } from './harmonicEngine';
import { isBpmInRange } from './autoListEngine';

/** Margen de seguridad para terminar la transición antes de las tarjetas finales de YouTube (~20s). */
export const YOUTUBE_ENDSCREEN_GUARD_SEC = 22;
/** Umbral visual para ocultar el iframe de YouTube con la portada si se llega a los últimos 20.5s. */
export const YOUTUBE_ENDSCREEN_VISUAL_CUTOFF_SEC = 20.5;
/** Segundos de antelación para pre-cargar en segundo plano el siguiente tema. */
export const AUTOMIX_PRE_CUE_LEAD_SEC = 14;

export interface AutoMixPresetDefinition {
  id: AutoMixPresetId;
  label: string;
  shortDesc: string;
  transitionSeconds: number;
  triggerBeforeEndSec: number;
  energyCurve: EnergyCurveMode;
  avoidEndScreens: boolean;
  autoBpmSync: boolean;
  smartIntroSkip: boolean;
  autoBassSwap: boolean;
  autoTransitionFx: boolean;
  /** Siempre false por defecto para respetar la transición de video elegida por el usuario. */
  autoRotateVideoMode: boolean;
  smartBpmOrder: boolean;
}

export const AUTOMIX_PRESETS: Record<AutoMixPresetId, AutoMixPresetDefinition> = {
  club_smooth: {
    id: 'club_smooth',
    label: 'Club Suave',
    shortDesc: 'Mezcla larga de 10s, Bass-Swap limpio y tempo igualado sin cortes bruscos.',
    transitionSeconds: 10,
    triggerBeforeEndSec: 34,
    energyCurve: 'balanced',
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: false,
    autoRotateVideoMode: false,
    smartBpmOrder: true,
  },
  party_dynamic: {
    id: 'party_dynamic',
    label: 'Fiesta Dinámica',
    shortDesc: 'Transición de 8s con puente FX sutil, Bass-Swap y flujo armónico sin repetir.',
    transitionSeconds: 8,
    triggerBeforeEndSec: 32,
    energyCurve: 'build_up',
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: true,
    autoRotateVideoMode: false,
    smartBpmOrder: true,
  },
  radio_express: {
    id: 'radio_express',
    label: 'Radio Express',
    shortDesc: 'Ritmo ágil: entra 45s antes del final, salta intros y mezcla rápida de 5s.',
    transitionSeconds: 5,
    triggerBeforeEndSec: 45,
    energyCurve: 'peak',
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: false,
    autoRotateVideoMode: false,
    smartBpmOrder: true,
  },
  energy_drop: {
    id: 'energy_drop',
    label: 'Drop & Energía',
    shortDesc: 'Subida de filtro FX en el cruce de 6s con energía alta y corte limpio.',
    transitionSeconds: 6,
    triggerBeforeEndSec: 30,
    energyCurve: 'peak',
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: true,
    autoRotateVideoMode: false,
    smartBpmOrder: true,
  },
};

export const AUTOMIX_PRESET_LIST: AutoMixPresetDefinition[] = [
  AUTOMIX_PRESETS.party_dynamic,
  AUTOMIX_PRESETS.club_smooth,
  AUTOMIX_PRESETS.radio_express,
  AUTOMIX_PRESETS.energy_drop,
];

/**
 * Aplica un preset de AutoMix conservando el origen, estilo, historial anti-repetición
 * y SIN sobrescribir el modo de transición de video elegido manualmente por el usuario.
 */
export function applyAutoMixPreset(
  current: AutoMixConfig,
  presetId: AutoMixPresetId,
): AutoMixConfig {
  const p = AUTOMIX_PRESETS[presetId];
  return {
    ...current,
    preset: presetId,
    transitionSeconds: p.transitionSeconds,
    triggerBeforeEndSec: p.triggerBeforeEndSec,
    energyCurve: p.energyCurve,
    avoidEndScreens: p.avoidEndScreens,
    autoBpmSync: p.autoBpmSync,
    smartIntroSkip: p.smartIntroSkip,
    autoBassSwap: p.autoBassSwap,
    autoTransitionFx: p.autoTransitionFx,
    autoRotateVideoMode: current.autoRotateVideoMode,
    smartBpmOrder: p.smartBpmOrder,
  };
}

/**
 * Calcula el segundo seguro antes del final en el cual debe comenzar la mezcla
 * para garantizar que termine ANTES de las tarjetas de videos recomendados de YouTube.
 */
export function computeSafeMixTriggerSec(params: {
  duration: number;
  triggerBeforeEndSec: number;
  transitionSeconds: number;
  avoidEndScreens: boolean;
}): number {
  const duration = Number.isFinite(params.duration) ? Math.max(0, params.duration) : 0;
  const requested = Math.max(8, params.triggerBeforeEndSec);
  const transition = Math.max(2, params.transitionSeconds);

  const minSafe = params.avoidEndScreens
    ? Math.max(requested, transition + YOUTUBE_ENDSCREEN_GUARD_SEC)
    : requested;

  if (duration <= 0) return minSafe;

  // En clips muy cortos no saltar más del 48% final
  const maxAllowedForTrack = Math.max(10, Math.floor(duration * 0.48));
  return Math.min(minSafe, maxAllowedForTrack);
}

/**
 * Evalúa si AutoMix debe iniciar la transición ahora mismo.
 */
export function shouldTriggerAutoMix(params: {
  enabled: boolean;
  isTransitioning: boolean;
  activePlaying: boolean;
  currentTime: number;
  duration: number;
  triggerBeforeEndSec: number;
  transitionSeconds?: number;
  avoidEndScreens?: boolean;
}): boolean {
  if (!params.enabled || params.isTransitioning || !params.activePlaying) {
    return false;
  }
  if (params.duration <= 20) return false;
  const effectiveTrigger = computeSafeMixTriggerSec({
    duration: params.duration,
    triggerBeforeEndSec: params.triggerBeforeEndSec,
    transitionSeconds: params.transitionSeconds ?? 8,
    avoidEndScreens: params.avoidEndScreens ?? false,
  });
  const remaining = params.duration - params.currentTime;
  return remaining <= effectiveTrigger && params.currentTime >= 10;
}

/**
 * Evalúa si conviene pre-cargar en segundo plano el siguiente tema (~14s antes de la mezcla)
 * para eliminar demoras de buffering al iniciar el crossfade.
 */
export function shouldPreCueNextTrack(params: {
  enabled: boolean;
  isTransitioning: boolean;
  alreadyPreCuedForActive: boolean;
  activePlaying: boolean;
  currentTime: number;
  duration: number;
  triggerBeforeEndSec: number;
  transitionSeconds: number;
  avoidEndScreens: boolean;
}): boolean {
  if (
    !params.enabled ||
    params.isTransitioning ||
    params.alreadyPreCuedForActive ||
    !params.activePlaying
  ) {
    return false;
  }
  if (params.duration <= 30 || params.currentTime < 6) {
    return false;
  }

  const effectiveTrigger = computeSafeMixTriggerSec({
    duration: params.duration,
    triggerBeforeEndSec: params.triggerBeforeEndSec,
    transitionSeconds: params.transitionSeconds,
    avoidEndScreens: params.avoidEndScreens,
  });

  const remaining = params.duration - params.currentTime;
  return (
    remaining <= effectiveTrigger + AUTOMIX_PRE_CUE_LEAD_SEC &&
    remaining > effectiveTrigger - 2
  );
}

/**
 * Detecta si la pista entró en la ventana final (~20.5s) donde YouTube sobrepone
 * tarjetas de videos relacionados, permitiendo enmascarar el iframe con la portada limpia.
 */
export function isInEndScreenDangerZone(
  currentTime: number,
  duration: number,
  avoidEndScreens: boolean,
): boolean {
  if (!avoidEndScreens) return false;
  if (!Number.isFinite(duration) || !Number.isFinite(currentTime)) return false;
  if (duration < 45 || currentTime < 15) return false;
  const remaining = duration - currentTime;
  return remaining <= YOUTUBE_ENDSCREEN_VISUAL_CUTOFF_SEC;
}

/**
 * Calcula un punto de inicio musical (en segundos) para saltar silencios o logos
 * introductorios de videoclips oficiales.
 */
export function computeSmartCueInSec(durationSec: number, enabled: boolean): number {
  if (!enabled || !Number.isFinite(durationSec) || durationSec < 75) {
    return 0;
  }
  if (durationSec < 145) return 6;
  if (durationSec < 235) return 10;
  return 14;
}

/**
 * Planifica el ajuste de velocidad (`playbackRate`) natural (±10%) para igualar los BPM
 * durante el crossfade sin distorsionar voces, contemplando relaciones 2x / 0.5x.
 */
export function computeAutoMixSyncPlan(
  outgoingEffectiveBpm: number,
  incomingBaseBpm: number,
  enabled: boolean,
): { startRate: number; naturalRate: number; matchedBpmDelta: number } {
  if (!enabled || outgoingEffectiveBpm <= 0 || incomingBaseBpm <= 0) {
    return { startRate: 1, naturalRate: 1, matchedBpmDelta: 0 };
  }

  const candidates = [incomingBaseBpm, incomingBaseBpm * 2, incomingBaseBpm * 0.5];
  let bestTarget = incomingBaseBpm;
  let bestDiff = Infinity;
  for (const c of candidates) {
    const diff = Math.abs(outgoingEffectiveBpm - c);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestTarget = c;
    }
  }

  const rawRatio = outgoingEffectiveBpm / bestTarget;
  const clamped = Math.round(Math.min(1.1, Math.max(0.9, rawRatio)) * 100) / 100;
  return {
    startRate: clamped,
    naturalRate: 1,
    matchedBpmDelta: Math.round(bestDiff * 10) / 10,
  };
}

/** Puntúa la proximidad de BPM (0..100), compatible con doble/medio tiempo. */
export function computeBpmCompatibilityScore(
  currentBpm: number,
  candidateBpm: number,
): number {
  if (currentBpm <= 0 || candidateBpm <= 0) return 50;
  const diffs = [
    Math.abs(currentBpm - candidateBpm),
    Math.abs(currentBpm - candidateBpm * 2),
    Math.abs(currentBpm - candidateBpm * 0.5),
  ];
  const minDiff = Math.min(...diffs);
  return Math.max(0, Math.round(100 - minDiff * 4));
}

/**
 * Curva de intercambio automático de graves (Auto Bass-Swap EQ) a lo largo del progreso 0..1.
 * Evita choque de bombos en el centro del crossfade y restablece el EQ a 0 al finalizar.
 */
export function computeAutoBassSwapEq(progress: number): {
  outgoingEq: DeckEqState;
  incomingEq: DeckEqState;
} {
  const p = Math.min(1, Math.max(0, progress));

  if (p >= 0.995) {
    return {
      outgoingEq: { low: 0, mid: 0, high: 0 },
      incomingEq: { low: 0, mid: 0, high: 0 },
    };
  }

  const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };

  const swapPhase = smooth((p - 0.35) / 0.3);

  const outLow = -0.88 * swapPhase;
  const outMid = -0.22 * smooth((p - 0.5) / 0.5);
  const outHigh = -0.18 * smooth((p - 0.55) / 0.45);

  const inLow = -0.85 * (1 - swapPhase);
  const inMid = -0.15 * (1 - smooth(p / 0.45));
  const inHigh = 0.08 * Math.sin(p * Math.PI);

  const r = (v: number) => Math.round(v * 100) / 100 || 0;
  return {
    outgoingEq: { low: r(outLow), mid: r(outMid), high: r(outHigh) },
    incomingEq: { low: r(inLow), mid: r(inMid), high: r(inHigh) },
  };
}

/**
 * Rota suavemente entre transiciones de video ligeras SOLO si el usuario activó `autoRotateVideoMode`.
 */
export function pickNextVideoTransitionMode(
  current: VideoTransitionMode,
  preset: AutoMixPresetId,
): VideoTransitionMode {
  const cycle: VideoTransitionMode[] =
    preset === 'energy_drop'
      ? ['wipe', 'zoom', 'dissolve']
      : ['dissolve', 'zoom', 'wipe'];
  const idx = cycle.indexOf(current);
  return cycle[(idx + 1) % cycle.length];
}

/** Normaliza el nombre del artista para evitar repetir el mismo artista en canciones consecutivas. */
function normalizeArtistName(artist: string): string {
  return artist
    .toLowerCase()
    .replace(/\b(ft\.?|feat\.?|&|,|x)\b.*$/i, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

/**
 * Cuenta cuántas canciones individuales SIN reproducir aún quedan en el pool activo
 * (por estilo, AutoLista libre o rango de BPM).
 */
export function countUnplayedTracksInStyle(params: {
  stylePool: Track[];
  preferredStyle?: MusicStyle;
  bpmRange?: [number, number];
  activeVideoIds: string[];
  sessionPlayedIds: string[];
}): number {
  const excluded = new Set([...params.activeVideoIds, ...params.sessionPlayedIds]);
  let pool = params.preferredStyle
    ? params.stylePool.filter((t) => t.style === params.preferredStyle)
    : params.stylePool;
  if (params.bpmRange) {
    const [minBpm, maxBpm] = params.bpmRange;
    const inBpm = pool.filter((t) => isBpmInRange(t.bpm, minBpm, maxBpm, true));
    if (inBpm.length > 0) pool = inBpm;
  }
  return pool.filter(
    (t) => !excluded.has(t.videoId) && t.durationSec > 0 && t.durationSec <= 540,
  ).length;
}

/**
 * Selector inteligente de siguiente pista para eventos en vivo (Zero-Repeat Event Engine):
 * 1. Prioriza la cola explícita del usuario / playlist, omitiendo canciones ya sonadas si `noRepeatSession` está activo.
 * 2. Soporta catálogo por estilo, AutoLista libre (estilo/autor/similares) y filtro por rango de BPM.
 * 3. Filtra estrictamente TODAS las canciones ya reproducidas durante el evento (`sessionPlayedIds`).
 * 4. Aplica enfriamiento de artista (salvo que `allowSameArtist` sea true en modo "Mismo Artista").
 * 5. Descarta compilaciones largas (> 9 min) y puntúa por Curva de Energía BPM + Armonía Camelot.
 * 6. Solo si el repertorio finito se agotó al 100%, elige la canción tocada hace MÁS tiempo (FIFO).
 */
export function pickNextAutoMixTrack(params: {
  queue: Track[];
  stylePool: Track[];
  activeVideoIds: string[];
  /** Historial completo (ordenado de más antiguo a más reciente) de IDs reproducidos en el evento. */
  recentVideoIds: string[];
  preferredStyle?: MusicStyle;
  /** Rango opcional de ritmo [minBpm, maxBpm] para mezclar únicamente canciones de ese tempo. */
  bpmRange?: [number, number];
  /** Cuando es true (modo "Mismo Artista"), permite reproducir canciones seguidas del mismo autor. */
  allowSameArtist?: boolean;
  currentBpm?: number;
  currentCamelotKey?: CamelotKey;
  currentArtist?: string;
  energyCurve?: EnergyCurveMode;
  smartBpmOrder?: boolean;
  /** Cuando es true (por defecto), respeta el historial completo de la sesión sin truncarlo. */
  noRepeatSession?: boolean;
}): { nextTrack: Track | null; remainingQueue: Track[]; poolExhausted?: boolean } {
  const activeSet = new Set(params.activeVideoIds);
  const noRepeat = params.noRepeatSession ?? true;
  const playedHistory = noRepeat ? params.recentVideoIds : params.recentVideoIds.slice(-6);
  const playedSet = new Set(playedHistory);
  const currentArtistKey = params.currentArtist ? normalizeArtistName(params.currentArtist) : '';

  // 1. Cola o Playlist del usuario
  if (params.queue.length > 0) {
    // Preferir pista no activa y no repetida en el evento
    let chosenIdx = params.queue.findIndex(
      (t) => !activeSet.has(t.videoId) && !playedSet.has(t.videoId),
    );
    if (chosenIdx < 0) {
      chosenIdx = params.queue.findIndex((t) => !activeSet.has(t.videoId));
    }
    if (chosenIdx < 0) chosenIdx = 0;

    const nextTrack = params.queue[chosenIdx];
    const remainingQueue = [
      ...params.queue.slice(0, chosenIdx),
      ...params.queue.slice(chosenIdx + 1),
    ];
    return { nextTrack, remainingQueue, poolExhausted: false };
  }

  // 2. Pool del estilo, AutoLista libre o rango de BPM
  const styleFiltered = params.preferredStyle
    ? params.stylePool.filter((t) => t.style === params.preferredStyle)
    : params.stylePool;
  let pool = styleFiltered.length > 0 ? styleFiltered : params.stylePool;

  if (params.bpmRange) {
    const [minBpm, maxBpm] = params.bpmRange;
    const exactBpm = pool.filter((t) => isBpmInRange(t.bpm, minBpm, maxBpm, false));
    if (exactBpm.length > 0) {
      pool = exactBpm;
    } else {
      const flexBpm = pool.filter((t) => isBpmInRange(t.bpm, minBpm, maxBpm, true));
      if (flexBpm.length > 0) {
        pool = flexBpm;
      }
    }
  }

  // Filtrar canciones individuales (evitar sets de 1-2 horas)
  const singleSongs = pool.filter((t) => t.durationSec > 0 && t.durationSec <= 540);
  const basePool = singleSongs.length > 0 ? singleSongs : pool;

  const unplayed = basePool.filter(
    (t) => !activeSet.has(t.videoId) && !playedSet.has(t.videoId),
  );

  let candidates: Track[];
  let poolExhausted = false;

  if (unplayed.length > 0) {
    // Aplicar enfriamiento de artista salvo cuando el DJ pide expresamente "Mismo Artista"
    const diffArtist =
      !params.allowSameArtist && currentArtistKey
        ? unplayed.filter((t) => normalizeArtistName(t.artist) !== currentArtistKey)
        : unplayed;
    candidates = diffArtist.length > 0 ? diffArtist : unplayed;
  } else {
    // Repertorio agotado: ordenar por más antigua en el historial (FIFO) para máxima separación
    poolExhausted = true;
    const nonActive = basePool.filter((t) => !activeSet.has(t.videoId));
    const fallbackList = nonActive.length > 0 ? nonActive : basePool;
    if (fallbackList.length === 0) {
      return { nextTrack: null, remainingQueue: [], poolExhausted: true };
    }
    const oldestSorted = [...fallbackList].sort((a, b) => {
      const idxA = playedHistory.lastIndexOf(a.videoId);
      const idxB = playedHistory.lastIndexOf(b.videoId);
      return idxA - idxB; // menor índice = reproducida hace más tiempo
    });
    return { nextTrack: oldestSorted[0], remainingQueue: [], poolExhausted: true };
  }

  // 3. Puntuar candidatos por Curva de Energía BPM + Armonía Camelot
  if (params.smartBpmOrder && params.currentBpm && params.currentBpm > 0) {
    const scoreTrack = (t: Track): number => {
      const bpmScore = computeEnergyFlowScore(
        params.currentBpm!,
        t.bpm,
        params.energyCurve ?? 'balanced',
      );
      const harmonicScore = computeHarmonicScore(params.currentCamelotKey, t.camelotKey);
      // 70% fluidez de BPM/energía + 30% compatibilidad armónica Camelot
      return bpmScore * 0.7 + harmonicScore * 0.3;
    };

    const sorted = [...candidates].sort((a, b) => scoreTrack(b) - scoreTrack(a));
    return { nextTrack: sorted[0], remainingQueue: [], poolExhausted };
  }

  return { nextTrack: candidates[0], remainingQueue: [], poolExhausted };
}

/**
 * Formatea una longitud de loop (`0.0625..32`) a su etiqueta DJ estándar (`1/16`, `1/8`, `1/4`, `1/2`, `1`..`32`).
 */
export function formatLoopBeats(beats: LoopBeats): string {
  if (beats === 0.0625) return '1/16';
  if (beats === 0.125) return '1/8';
  if (beats === 0.25) return '1/4';
  if (beats === 0.5) return '1/2';
  return String(beats);
}

/**
 * Divide (`-1`) o duplica (`+1`) la longitud del loop dentro del rango `1/8 .. 32`.
 */
export function stepLoopBeats(current: LoopBeats, direction: -1 | 1): LoopBeats {
  const idx = LOOP_BEAT_STEPS.indexOf(current);
  const safeIdx = idx >= 0 ? idx : LOOP_BEAT_STEPS.indexOf(4);
  const nextIdx = Math.max(0, Math.min(LOOP_BEAT_STEPS.length - 1, safeIdx + direction));
  return LOOP_BEAT_STEPS[nextIdx];
}

/**
 * Indica si el loop corresponde a un redoble rápido (`1/8`, `1/4`, `1/2` o `1` beat),
 * donde se activa el motor Web Audio Beat-Roll para evitar latencia de seek en YouTube.
 */
export function isBeatRollLength(beats: LoopBeats): boolean {
  return beats <= 1;
}

/**
 * Calcula los límites exactos de un Auto-Loop musical desde 1/8 hasta 32 beats
 * a partir del tiempo actual (o ancla previa al redimensionar en vivo) y el BPM efectivo (0% GPU).
 */
export function computeAutoLoopBounds(
  currentTimeSec: number,
  effectiveBpm: number,
  beats: LoopBeats,
  durationSec: number,
  anchorStartSec?: number,
): DeckLoopState {
  const safeBpm = Math.max(60, Math.min(200, effectiveBpm || 120));
  const beatDuration = 60 / safeBpm;
  const loopLength = Math.max(0.04, Math.round(beatDuration * beats * 1000) / 1000);
  const rawStart = anchorStartSec !== undefined ? anchorStartSec : currentTimeSec;
  const maxStart = Math.max(0, durationSec - Math.min(1, loopLength));
  const safeStart = Math.max(0, Math.min(maxStart, rawStart));
  const endSec = Math.min(Math.max(safeStart + loopLength, safeStart + 0.04), Math.max(durationSec, safeStart + loopLength));

  return {
    active: true,
    beats,
    startSec: Math.round(safeStart * 1000) / 1000,
    endSec: Math.round(endSec * 1000) / 1000,
  };
}
