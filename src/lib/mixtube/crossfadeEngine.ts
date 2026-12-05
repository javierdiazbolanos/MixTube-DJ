/**
 * @module mixtube/crossfadeEngine
 * @description Motor puro de crossfade sincronizado de audio y video (sin dependencias de React ni DOM).
 * Diseñado para ser reutilizado directamente en aplicaciones externas con visualizaciones propias
 * y capas de títulos superpuestas.
 */

import type {
  CrossfadeCurveType,
  DeckEqState,
  DeckId,
  VideoLayerStyle,
  VideoTransitionMode,
} from './types';

/** Restringe un número al rango [min, max], devolviendo `min` si es NaN. */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Calcula las ganancias de audio normalizadas (0..1) y los volúmenes enteros (0..100)
 * para ambos platos respetando la curva de crossfader elegida (`equal_power`, `club_punch` o `fast_cut`).
 *
 * @example
 * ```ts
 * const mix = computeDeckAudioLevels({
 *   crossfader: 0.5,
 *   volumeA: 0.9,
 *   volumeB: 0.9,
 *   masterVolume: 0.88,
 *   curve: 'equal_power',
 * });
 * playerA.setVolume(mix.ytVolumeA);
 * playerB.setVolume(mix.ytVolumeB);
 * ```
 */
export function computeDeckAudioLevels(params: {
  crossfader: number; // 0 = 100% Plato A, 1 = 100% Plato B
  volumeA: number; // 0..1
  volumeB: number; // 0..1
  masterVolume: number; // 0..1
  mutedA?: boolean;
  mutedB?: boolean;
  masterMuted?: boolean;
  eqA?: DeckEqState;
  eqB?: DeckEqState;
  curve?: CrossfadeCurveType;
}): { gainA: number; gainB: number; ytVolumeA: number; ytVolumeB: number } {
  const cf = clamp(params.crossfader, 0, 1);
  const master = params.masterMuted ? 0 : clamp(params.masterVolume, 0, 1);
  const curve = params.curve ?? 'equal_power';

  let cfGainA = 1;
  let cfGainB = 0;

  if (curve === 'fast_cut') {
    // Curva de scratch / battle DJ: abre rápidamente en los extremos (~12%)
    cfGainA = cf <= 0.88 ? 1 : (1 - cf) / 0.12;
    cfGainB = cf >= 0.12 ? 1 : cf / 0.12;
  } else if (curve === 'club_punch') {
    // Curva de club: mantiene más pegada en la zona central (potencia 0.65)
    cfGainA = Math.pow(Math.cos(cf * Math.PI * 0.5), 0.65);
    cfGainB = Math.pow(Math.sin(cf * Math.PI * 0.5), 0.65);
  } else {
    // Equal-power law: cos(cf * pi/2) y sin(cf * pi/2) -> volumen constante en el centro
    cfGainA = Math.cos(cf * Math.PI * 0.5);
    cfGainB = Math.sin(cf * Math.PI * 0.5);
  }

  const eqFactor = (eq?: DeckEqState): number => {
    if (!eq) return 1;
    const avg = (clamp(eq.low, -1, 1) + clamp(eq.mid, -1, 1) + clamp(eq.high, -1, 1)) / 3;
    return clamp(1 + avg * 0.35, 0.2, 1.15);
  };

  const rawA = params.mutedA
    ? 0
    : clamp(params.volumeA, 0, 1) * cfGainA * master * eqFactor(params.eqA);
  const rawB = params.mutedB
    ? 0
    : clamp(params.volumeB, 0, 1) * cfGainB * master * eqFactor(params.eqB);

  const gainA = clamp(rawA, 0, 1);
  const gainB = clamp(rawB, 0, 1);

  return {
    gainA,
    gainB,
    ytVolumeA: Math.round(gainA * 100),
    ytVolumeB: Math.round(gainB * 100),
  };
}

/**
 * Calcula estilos CSS compositor-only (`opacity`, `transform`, `clipPath`, `zIndex`)
 * para mezclar visualmente las dos capas de video sin exigir GPU dedicada.
 *
 * Útil para superponer tus propias visualizaciones (zIndex: 10) y títulos (zIndex: 25)
 * por encima de las capas A y B (zIndex: 1 y 2).
 */
export function computeVideoTransitionStyles(
  crossfader: number,
  mode: VideoTransitionMode,
): { layerA: VideoLayerStyle; layerB: VideoLayerStyle } {
  const cf = clamp(crossfader, 0, 1);

  if (mode === 'cut') {
    const showB = cf >= 0.5;
    return {
      layerA: {
        opacity: showB ? 0 : 1,
        transform: 'scale(1)',
        clipPath: 'inset(0 0 0 0)',
        zIndex: showB ? 1 : 2,
      },
      layerB: {
        opacity: showB ? 1 : 0,
        transform: 'scale(1)',
        clipPath: 'inset(0 0 0 0)',
        zIndex: showB ? 2 : 1,
      },
    };
  }

  if (mode === 'wipe') {
    const wipePct = Math.round((1 - cf) * 1000) / 10;
    return {
      layerA: {
        opacity: 1,
        transform: 'scale(1)',
        clipPath: 'inset(0 0 0 0)',
        zIndex: 1,
      },
      layerB: {
        opacity: cf > 0.005 ? 1 : 0,
        transform: 'scale(1)',
        clipPath: `inset(0 0 0 ${wipePct}%)`,
        zIndex: 2,
      },
    };
  }

  if (mode === 'zoom') {
    const scaleA = 1 + cf * 0.14;
    const scaleB = 1.14 - cf * 0.14;
    return {
      layerA: {
        opacity: clamp(1 - cf, 0, 1),
        transform: `scale(${scaleA.toFixed(4)})`,
        clipPath: 'inset(0 0 0 0)',
        zIndex: cf < 0.5 ? 2 : 1,
      },
      layerB: {
        opacity: clamp(cf, 0, 1),
        transform: `scale(${scaleB.toFixed(4)})`,
        clipPath: 'inset(0 0 0 0)',
        zIndex: cf >= 0.5 ? 2 : 1,
      },
    };
  }

  // Por defecto: Disolver (broadcast dissolve suave)
  return {
    layerA: {
      opacity: clamp(1 - cf, 0, 1),
      transform: 'scale(1)',
      clipPath: 'inset(0 0 0 0)',
      zIndex: cf < 0.5 ? 2 : 1,
    },
    layerB: {
      opacity: clamp(cf, 0, 1),
      transform: 'scale(1)',
      clipPath: 'inset(0 0 0 0)',
      zIndex: cf >= 0.5 ? 2 : 1,
    },
  };
}

/** Determina qué plato domina actualmente el aire para títulos y visualizaciones. */
export function getDominantDeck(
  crossfader: number,
  playingA: boolean,
  playingB: boolean,
): DeckId {
  const cf = clamp(crossfader, 0, 1);
  if (cf <= 0.45) return 'A';
  if (cf >= 0.55) return 'B';
  if (playingB && !playingA) return 'B';
  if (playingA && !playingB) return 'A';
  return cf >= 0.5 ? 'B' : 'A';
}

/** Formatea segundos a código de tiempo MM:SS seguro. */
export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Calcula el BPM efectivo aplicando la velocidad actual (`playbackRate`). */
export function computeEffectiveBpm(baseBpm: number, playbackRate: number): number {
  return Math.round(baseBpm * clamp(playbackRate, 0.5, 1.5) * 10) / 10;
}

/** Calcula la velocidad (`playbackRate`) necesaria para igualar un plato al BPM objetivo. */
export function computeSyncRate(deckBaseBpm: number, targetEffectiveBpm: number): number {
  if (deckBaseBpm <= 0 || targetEffectiveBpm <= 0) return 1;
  const ratio = targetEffectiveBpm / deckBaseBpm;
  return Math.round(clamp(ratio, 0.75, 1.25) * 100) / 100;
}

/** Indica si dos BPM efectivos están sincronizados (diferencia <= 1.5 BPM). */
export function isBpmMatched(bpmA: number, bpmB: number): boolean {
  if (bpmA <= 0 || bpmB <= 0) return false;
  const diffs = [
    Math.abs(bpmA - bpmB),
    Math.abs(bpmA - bpmB * 2),
    Math.abs(bpmA - bpmB * 0.5),
  ];
  return Math.min(...diffs) <= 1.5;
}
