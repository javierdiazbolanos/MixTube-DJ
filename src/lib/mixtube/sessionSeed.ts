/**
 * @file sessionSeed.ts
 * @description Semilla aleatoria de arranque para MixTube DJ.
 * Genera una sesión inicial fresca en cada apertura: elige un estilo musical al azar
 * (evitando repetir el último estilo de arranque), mezcla canciones para Plato A, Plato B,
 * cola inicial, catálogo visible, páginas de descubrimiento YouTube y sugerencia de Karaoke.
 */

import type { MusicStyle, Track } from './types';

export const LAST_STARTUP_STYLE_STORAGE_KEY = 'mixtube_last_startup_style_v1';

export const KARAOKE_STARTER_QUERIES: readonly string[] = [
  'Pop Español',
  'Reggaeton',
  'Baladas 80s 90s',
  'Rock Clásico',
  'Cumbia Fiesta',
  'Rock en Español',
  'Éxitos 2000s',
  'Pop Latino',
];

export interface InitialSessionPlan {
  seed: number;
  style: MusicStyle;
  deckATrack: Track;
  deckBTrack: Track;
  initialQueue: Track[];
  catalogOrder: Track[];
  initialBpmMin: number;
  initialBpmMax: number;
  stylePageOffsets: Partial<Record<MusicStyle, number>>;
  karaokeStarterQuery: string;
}

/**
 * Genera una semilla entera sin signo (32 bits) usando entropía criptográfica + reloj.
 */
export function generateRandomSessionSeed(): number {
  let entropy = 0;
  try {
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      globalThis.crypto.getRandomValues(arr);
      entropy = arr[0];
    }
  } catch {
    // Fallback below
  }
  const timeMix = Math.imul(Date.now() & 0xffffffff, 0x9e3779b1) >>> 0;
  const randMix = Math.floor(Math.random() * 0xffffffff) >>> 0;
  return (entropy ^ timeMix ^ randMix) >>> 0 || 0x13579bdf;
}

/**
 * PRNG rápido Mulberry32 determinista para pruebas y mezclas reproducibles dada una semilla.
 */
export function createSeededPrng(seed: number): () => number {
  let state = (seed >>> 0) || 0x13579bdf;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mezcla Fisher-Yates pura sin mutar el arreglo original.
 */
export function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  const rand = createSeededPrng(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Lee el último estilo de arranque guardado (si el navegador permite storage).
 */
export function readPreviousStartupStyle(validStyles: readonly MusicStyle[]): MusicStyle | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const saved = window.localStorage.getItem(LAST_STARTUP_STYLE_STORAGE_KEY);
    if (saved && validStyles.includes(saved as MusicStyle)) {
      return saved as MusicStyle;
    }
  } catch {
    // Ignorar en entornos restringidos
  }
  return null;
}

/**
 * Guarda el estilo elegido al arrancar para no repetir el mismo en la siguiente apertura.
 */
export function rememberStartupStyle(style: MusicStyle): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LAST_STARTUP_STYLE_STORAGE_KEY, style);
  } catch {
    // Ignorar en entornos restringidos
  }
}

/**
 * Construye un plan de inicio completo a partir de una semilla aleatoria:
 * - Estilo inicial distinto al arranque anterior cuando es posible
 * - Plato A y Plato B del estilo elegido (prefiriendo artistas diferentes)
 * - Cola inicial y catálogo mezclados sin duplicados
 * - Desplazamiento de página por estilo para descubrir listas variadas en YouTube
 */
export function buildInitialSessionPlan(
  catalog: readonly Track[],
  styles: readonly MusicStyle[],
  options?: {
    seed?: number;
    previousStyle?: MusicStyle | null;
  },
): InitialSessionPlan {
  const seed = options?.seed !== undefined ? options.seed >>> 0 : generateRandomSessionSeed();
  const rand = createSeededPrng(seed);

  // Filtrar solo estilos que tienen al menos 2 canciones en el catálogo
  const populatedStyles = styles.filter(
    (style) => catalog.filter((track) => track.style === style).length >= 2,
  );
  const candidateStyles = populatedStyles.length > 0 ? populatedStyles : styles;

  // Evitar repetir exactamente el mismo estilo que en el arranque anterior
  const nonRepeatingStyles =
    options?.previousStyle && candidateStyles.length > 1
      ? candidateStyles.filter((s) => s !== options.previousStyle)
      : candidateStyles;

  const chosenStyle =
    nonRepeatingStyles[Math.floor(rand() * nonRepeatingStyles.length)] ??
    candidateStyles[0] ??
    'House & Dance';

  // Mezclar canciones del estilo elegido y el resto del catálogo con sub-semillas independientes
  const styleTracks = shuffleWithSeed(
    catalog.filter((t) => t.style === chosenStyle),
    (seed ^ 0x5f3759df) >>> 0,
  );
  const otherTracks = shuffleWithSeed(
    catalog.filter((t) => t.style !== chosenStyle),
    (seed ^ 0xa5a5a5a5) >>> 0,
  );

  const deckATrack = styleTracks[0] ?? catalog[0];

  // Elegir Plato B del mismo estilo priorizando un artista distinto al de Plato A
  const distinctArtistIdx = styleTracks.findIndex(
    (t, idx) =>
      idx > 0 &&
      t.videoId !== deckATrack.videoId &&
      t.artist.toLowerCase() !== deckATrack.artist.toLowerCase(),
  );
  const deckBIndex =
    distinctArtistIdx > 0
      ? distinctArtistIdx
      : styleTracks.length > 1
        ? 1
        : -1;
  const deckBTrack =
    deckBIndex > 0 ? styleTracks[deckBIndex] : otherTracks[0] ?? catalog[1] ?? deckATrack;

  // Ordenar el catálogo colocando el estilo elegido (mezclado) al frente seguido del resto mezclado
  const remainingStyleTracks = styleTracks.filter(
    (t) => t.videoId !== deckATrack.videoId && t.videoId !== deckBTrack.videoId,
  );
  const remainingOtherTracks = otherTracks.filter(
    (t) => t.videoId !== deckATrack.videoId && t.videoId !== deckBTrack.videoId,
  );

  const catalogOrder: Track[] = [
    deckATrack,
    deckBTrack,
    ...remainingStyleTracks,
    ...remainingOtherTracks,
  ];

  // Cola inicial fresca: 4-5 pistas listas (priorizando el estilo elegido y completando con variedad)
  const initialQueue: Track[] = [...remainingStyleTracks, ...remainingOtherTracks].slice(0, 5);

  // Rango BPM acorde al estilo sorteado
  const styleBpms = styleTracks.map((t) => t.bpm).filter((b) => Number.isFinite(b) && b > 40);
  const avgBpm =
    styleBpms.length > 0
      ? Math.round(styleBpms.reduce((acc, b) => acc + b, 0) / styleBpms.length)
      : 124;
  const initialBpmMin = Math.max(70, avgBpm - 10);
  const initialBpmMax = Math.min(180, avgBpm + 12);

  // Desplazamiento inicial de página por estilo para variar resultados en vivo de YouTube
  const stylePageOffsets: Partial<Record<MusicStyle, number>> = {};
  for (const s of styles) {
    stylePageOffsets[s] = Math.floor(rand() * 4);
  }

  const karaokeStarterQuery =
    KARAOKE_STARTER_QUERIES[Math.floor(rand() * KARAOKE_STARTER_QUERIES.length)] ?? 'Pop Español';

  return {
    seed,
    style: chosenStyle,
    deckATrack,
    deckBTrack,
    initialQueue,
    catalogOrder,
    initialBpmMin,
    initialBpmMax,
    stylePageOffsets,
    karaokeStarterQuery,
  };
}
