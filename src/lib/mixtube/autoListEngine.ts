/**
 * @module mixtube/autoListEngine
 * @description Motor puro (0% GPU, sin API keys) para AutoListas Flexibles de AutoMix:
 * - AutoLista Libre por cualquier estilo, género, época o ambiente del público (Salsa, Cumbia, 80s, Jazz, etc.).
 * - Auto-Radio por Autor/Artista (solo ese artista o artista + similares, o desde la canción sonando ahora).
 * - AutoLista por Ritmo (rango de BPM min–max con presets de pista).
 * - Presets personalizados guardados en localStorage para eventos repetitivos.
 */

import type { CustomRadioMode, SavedCustomAutoList, Track } from './types';

export interface BpmRangePreset {
  id: string;
  label: string;
  min: number;
  max: number;
  queries: string[];
}

export interface CrowdQuickStyle {
  label: string;
  seed: string;
  mode: CustomRadioMode;
}

export const BPM_RANGE_PRESETS: readonly BpmRangePreset[] = [
  {
    id: 'chill',
    label: 'Chill / Lento',
    min: 72,
    max: 96,
    queries: [
      'chill lounge rnb soul official music video',
      'baladas pop acustico bolero official video',
      'lofi chillhop bossa nova smooth songs',
    ],
  },
  {
    id: 'groove',
    label: 'Latino / Groove',
    min: 92,
    max: 112,
    queries: [
      'reggaeton salsa cumbia hits official music video',
      'afrobeats latin groove dancehall official video',
      'pop latino bailable exitos official video',
    ],
  },
  {
    id: 'disco',
    label: 'Pop / Disco',
    min: 110,
    max: 124,
    queries: [
      'disco funk nu disco dance pop official video',
      '80s 90s pop dance classics official music video',
      'indie dance synth pop hits official video',
    ],
  },
  {
    id: 'club',
    label: 'House / Club',
    min: 122,
    max: 134,
    queries: [
      'house dance club hits official music video',
      'edm festival anthem electro house official video',
      'tech house vocal house official music video',
    ],
  },
  {
    id: 'high',
    label: 'Alta Energía',
    min: 134,
    max: 175,
    queries: [
      'techno trance merengue fast hits official video',
      'pop punk rock energetic classics official music video',
      'drum and bass happy hardcore club hits official video',
    ],
  },
];

export const CROWD_QUICK_STYLES: readonly CrowdQuickStyle[] = [
  { label: 'Salsa Clásica', seed: 'Salsa clásica romántica', mode: 'style' },
  { label: 'Cumbia', seed: 'Cumbia bailable éxitos', mode: 'style' },
  { label: 'Bachata', seed: 'Bachata romántica hits', mode: 'style' },
  { label: 'Merengue', seed: 'Merengue fiesta clásicos', mode: 'style' },
  { label: '80s & 90s Retro', seed: '80s 90s retro dance pop hits', mode: 'style' },
  { label: 'Rock en Español', seed: 'Rock en español clásicos', mode: 'style' },
  { label: 'Regional Mexicano', seed: 'Banda norteño corridos éxitos', mode: 'style' },
  { label: 'Disco & Funk', seed: '70s 80s disco funk classics', mode: 'style' },
  { label: 'Jazz Lounge', seed: 'Jazz lounge bossa nova cena', mode: 'style' },
  { label: 'Afrobeats', seed: 'Afrobeats dance hits', mode: 'style' },
  { label: 'Vallenato', seed: 'Vallenato clásicos románticos', mode: 'style' },
  { label: 'K-Pop Hits', seed: 'K-Pop hits', mode: 'style' },
];

export const SAVED_AUTOLISTS_STORAGE_KEY = 'mixtube_saved_autolists_v1';

/** Limpia un texto libre de estilo/artista/ambiente evitando caracteres de control y exceso de longitud. */
export function sanitizeCustomSeed(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/**
 * Construye búsquedas paginadas en YouTube orientadas a CANCIONES INDIVIDUALES (no sets de 1 hora)
 * según el modo elegido: estilo libre, mismo autor/artista, o artista + similares.
 */
export function buildCustomRadioQuery(
  rawSeed: string,
  mode: CustomRadioMode,
  page = 0,
): string {
  const seed = sanitizeCustomSeed(rawSeed);
  if (!seed) return 'party dance hits official music video';

  const safePage = Number.isFinite(page) && page >= 0 ? Math.floor(page) : 0;

  const templatesByMode: Record<CustomRadioMode, string[]> = {
    style: [
      `${seed} official music video`,
      `${seed} exitos canciones oficiales`,
      `${seed} best songs official audio`,
      `${seed} clasicos video oficial`,
      `${seed} top hits music video`,
    ],
    artist: [
      `${seed} official music video`,
      `${seed} canciones oficiales exitos`,
      `${seed} official audio`,
      `${seed} video oficial`,
      `${seed} greatest hits song`,
    ],
    similar: [
      `${seed} similar artists official music video`,
      `musica como ${seed} exitos video oficial`,
      `${seed} radio canciones oficiales`,
      `${seed} essentials hits official video`,
      `artistas parecidos a ${seed} canciones`,
    ],
  };

  const list = templatesByMode[mode] ?? templatesByMode.style;
  return list[safePage % list.length];
}

/**
 * Construye una consulta paginada para descubrir pistas dentro de un rango de BPM específico.
 */
export function buildBpmRangeQuery(minBpm: number, maxBpm: number, page = 0): string {
  const safeMin = Math.max(60, Math.min(190, Math.round(minBpm)));
  const safeMax = Math.max(safeMin, Math.min(200, Math.round(maxBpm)));
  const mid = Math.round((safeMin + safeMax) / 2);
  const safePage = Number.isFinite(page) && page >= 0 ? Math.floor(page) : 0;

  // Buscar el preset cuyo centro sea más cercano al rango elegido
  let closest = BPM_RANGE_PRESETS[0];
  let bestDist = Infinity;
  for (const p of BPM_RANGE_PRESETS) {
    const pMid = (p.min + p.max) / 2;
    const dist = Math.abs(pMid - mid);
    if (dist < bestDist) {
      bestDist = dist;
      closest = p;
    }
  }

  if (safePage < closest.queries.length) {
    return closest.queries[safePage];
  }
  return `${mid} bpm dance hits official music video`;
}

/**
 * Estima un BPM realista a partir de palabras clave de género/estilo (en español o inglés)
 * o de un rango explícito, usando un hash determinista por videoId.
 */
export function estimateSmartBpmFromText(
  contextText: string,
  videoIdSeed: string,
  explicitRange?: [number, number],
): number {
  let range: [number, number] = explicitRange ?? [104, 124];

  if (!explicitRange) {
    const t = contextText.toLowerCase();
    if (/\b(merengue|dnb|drum\s*and\s*bass|hardstyle|punk)\b/.test(t)) {
      range = [138, 166];
    } else if (/\b(techno|trance|psytrance|rave)\b/.test(t)) {
      range = [128, 142];
    } else if (/\b(bachata)\b/.test(t)) {
      range = [122, 134];
    } else if (/\b(house|edm|club|dance|electro|guaracha)\b/.test(t)) {
      range = [120, 130];
    } else if (/\b(disco|funk|80s|90s|retro|synthpop|k-?pop|kpop)\b/.test(t)) {
      range = [112, 124];
    } else if (/\b(rock|indie|metal|soda|enanitos)\b/.test(t)) {
      range = [108, 134];
    } else if (/\b(salsa|timba|boogaloo)\b/.test(t)) {
      range = [92, 108];
    } else if (/\b(cumbia|vallenato|chicha)\b/.test(t)) {
      range = [88, 102];
    } else if (/\b(reggaet[oó]n|perreo|dembow|urbano|bad\s*bunny|karol|feid|afrobeat)\b/.test(t)) {
      range = [90, 106];
    } else if (/\b(banda|norte[ñn]o|corrido|mariachi|regional|ranchera)\b/.test(t)) {
      range = [86, 114];
    } else if (/\b(jazz|bossa|lounge|balada|bolero|r&b|rnb|soul|chill|lofi|ac[uú]stic)\b/.test(t)) {
      range = [74, 98];
    } else if (/\b(hip\s*hop|rap|trap)\b/.test(t)) {
      range = [82, 104];
    }
  }

  const [min, max] = range;
  const safeMin = Math.max(60, Math.min(195, Math.round(min)));
  const safeMax = Math.max(safeMin, Math.min(200, Math.round(max)));

  let hash = 0;
  for (let i = 0; i < videoIdSeed.length; i += 1) {
    hash = (hash * 31 + videoIdSeed.charCodeAt(i)) % 997;
  }
  return safeMin + (hash % (safeMax - safeMin + 1));
}

/** Verifica si un BPM cae dentro de un rango (con tolerancia opcional de medio/doble tiempo). */
export function isBpmInRange(
  bpm: number,
  minBpm: number,
  maxBpm: number,
  allowHalfDouble = false,
): boolean {
  if (!Number.isFinite(bpm) || bpm <= 0) return false;
  const lo = Math.min(minBpm, maxBpm);
  const hi = Math.max(minBpm, maxBpm);
  if (bpm >= lo && bpm <= hi) return true;
  if (allowHalfDouble) {
    if (bpm * 2 >= lo && bpm * 2 <= hi) return true;
    if (bpm * 0.5 >= lo && bpm * 0.5 <= hi) return true;
  }
  return false;
}

/** Carga AutoListas personalizadas guardadas por el DJ desde localStorage. */
export function loadSavedAutoLists(): SavedCustomAutoList[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_AUTOLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedCustomAutoList =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.label === 'string' &&
          typeof item.seed === 'string' &&
          (item.mode === 'style' || item.mode === 'artist' || item.mode === 'similar'),
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

/** Guarda o actualiza una AutoLista personalizada en localStorage (máx 12). */
export function persistSavedAutoLists(lists: SavedCustomAutoList[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_AUTOLISTS_STORAGE_KEY, JSON.stringify(lists.slice(0, 12)));
  } catch {
    // Ignorar errores de cuota de almacenamiento
  }
}

export type AutoListTrackStatus = 'next' | 'ready' | 'deckA' | 'deckB' | 'played';

export interface DisplayAutoListItem {
  track: Track;
  status: AutoListTrackStatus;
}

/**
 * Ordena las canciones de la lista activa de AutoMix para mostrarlas de forma intuitiva al DJ:
 * 1) Siguiente canción que entrará (destacada arriba)
 * 2) Canciones listas por sonar
 * 3) Canciones actualmente cargadas en Plato A o Plato B
 * 4) Canciones que ya sonaron en el evento (atenuadas al final)
 */
export function orderAutoListForDisplay(params: {
  tracks: Track[];
  nextVideoId?: string | null;
  activeVideoIdA?: string | null;
  activeVideoIdB?: string | null;
  playedIds?: readonly string[];
}): DisplayAutoListItem[] {
  const { tracks, nextVideoId, activeVideoIdA, activeVideoIdB, playedIds = [] } = params;
  const playedSet = new Set(playedIds);
  const seen = new Set<string>();

  const nextBucket: DisplayAutoListItem[] = [];
  const readyBucket: DisplayAutoListItem[] = [];
  const deckBucket: DisplayAutoListItem[] = [];
  const playedBucket: DisplayAutoListItem[] = [];

  for (const track of tracks) {
    if (!track?.videoId || seen.has(track.videoId)) continue;
    seen.add(track.videoId);

    if (activeVideoIdA && track.videoId === activeVideoIdA) {
      deckBucket.push({ track, status: 'deckA' });
    } else if (activeVideoIdB && track.videoId === activeVideoIdB) {
      deckBucket.push({ track, status: 'deckB' });
    } else if (nextVideoId && track.videoId === nextVideoId) {
      nextBucket.push({ track, status: 'next' });
    } else if (playedSet.has(track.videoId)) {
      playedBucket.push({ track, status: 'played' });
    } else {
      readyBucket.push({ track, status: 'ready' });
    }
  }

  return [...nextBucket, ...readyBucket, ...deckBucket, ...playedBucket];
}

