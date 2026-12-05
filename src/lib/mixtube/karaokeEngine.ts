/**
 * @module mixtube/karaokeEngine
 * Motor ligero de Karaoke profesional (estilo KaraFun / Singa / VirtualDJ) 100% JavaScript
 * y sin consumo de GPU.
 *
 * Funciones puras y reutilizables:
 * - Parseo de letras sincronizadas en formato LRC (`[mm:ss.xx]`, multi-timestamps, `[offset:ms]`)
 * - Distribución inteligente de letras planas cuando no hay timestamps
 * - Cálculo en tiempo real de línea activa, vista previa siguiente, progreso de barrido (0..1)
 *   y conteo regresivo de entrada (4, 3, 2, 1) tras intros o pausas instrumentales
 * - Mezcla de opacidad sincronizada con el crossfader A/B
 */

import type { DeckId } from './types';

/** Una línea individual de letra de karaoke con ventana temporal en segundos. */
export interface KaraokeLine {
  /** Tiempo exacto de inicio de la línea en segundos. */
  startSec: number;
  /** Tiempo estimado o exacto de finalización de la línea en segundos. */
  endSec: number;
  /** Texto limpio de la frase a cantar. */
  text: string;
}

/** Carga de letras resuelta para una canción (desde LRCLIB u otra fuente compatible). */
export interface TrackLyricsPayload {
  /** ID del video de YouTube asociado. */
  videoId: string;
  /** Estado de disponibilidad de la letra. */
  status: 'idle' | 'loading' | 'synced' | 'plain' | 'instrumental' | 'not_found' | 'error';
  /** Líneas parseadas y ordenadas cronológicamente. */
  lines: KaraokeLine[];
  /** Indica si los tiempos son reales (`synced`) o estimados a partir de letra plana. */
  isSynced: boolean;
  /** Fuente de los datos (ej. `'lrclib'`). */
  source?: string;
}

/** Fotograma calculado del estado de karaoke para un instante de reproducción dado. */
export interface ActiveKaraokeFrame {
  /** Índice de la línea actualmente cantada (`-1` si está en intro o pausa instrumental). */
  activeIndex: number;
  /** Línea anterior para contexto visual sutil. */
  previousLine: KaraokeLine | null;
  /** Línea principal activa (o la primera línea próxima si está en conteo de entrada). */
  currentLine: KaraokeLine | null;
  /** Próxima línea para que el cantante lea por adelantado. */
  nextLine: KaraokeLine | null;
  /** Segunda línea siguiente (útil en modo pantalla grande). */
  afterNextLine: KaraokeLine | null;
  /** Progreso normalizado `0..1` dentro de la línea activa para el barrido de color karaoke. */
  lineProgress: number;
  /** Conteo regresivo de entrada (`4`, `3`, `2`, `1`) justo antes de comenzar a cantar, o `null`. */
  countdownSec: 1 | 2 | 3 | 4 | null;
  /** `true` durante pausas instrumentales largas (> 6s) para dejar respirar el video. */
  isInstrumentalBreak: boolean;
  /** Segundos restantes hasta la próxima frase cantada (si no hay línea activa). */
  secondsUntilNextLine: number | null;
}

const TIMESTAMP_GLOBAL_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_RE = /^\[[a-z]{2,8}:.*\]$/i;

/**
 * Parsea un archivo o cadena de texto en formato LRC estándar a un arreglo ordenado de `KaraokeLine`.
 * Soporta múltiples marcas de tiempo por línea (estribillos repetidos) y etiqueta `[offset:ms]`.
 */
export function parseLrcLyrics(lrcText: string): KaraokeLine[] {
  if (!lrcText || typeof lrcText !== 'string') return [];

  const rawLines = lrcText.split(/\r?\n/);
  let offsetSec = 0;
  const entries: Array<{ startSec: number; text: string }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      const ms = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(ms)) {
        // En especificación LRC: offset positivo adelanta la letra (resta tiempo de inicio)
        offsetSec = -ms / 1000;
      }
      continue;
    }

    TIMESTAMP_GLOBAL_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null = null;
    while ((match = TIMESTAMP_GLOBAL_RE.exec(trimmed)) !== null) {
      const mins = Number.parseInt(match[1], 10);
      const secs = Number.parseInt(match[2], 10);
      const fracStr = match[3] || '0';
      const frac =
        fracStr.length === 3
          ? Number.parseInt(fracStr, 10) / 1000
          : fracStr.length === 2
            ? Number.parseInt(fracStr, 10) / 100
            : Number.parseInt(fracStr, 10) / 10;
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        timestamps.push(Math.max(0, mins * 60 + secs + frac));
      }
    }

    if (timestamps.length === 0) {
      if (META_TAG_RE.test(trimmed)) continue;
      continue;
    }

    const cleanText = trimmed
      .replace(TIMESTAMP_GLOBAL_RE, '')
      .replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '') // elimina tags silábicos inline si los hubiera
      .replace(/\s+/g, ' ')
      .trim();

    for (const ts of timestamps) {
      entries.push({
        startSec: Math.max(0, Math.round((ts + offsetSec) * 100) / 100),
        text: cleanText,
      });
    }
  }

  entries.sort((a, b) => a.startSec - b.startSec);

  // Asignar `endSec` a cada línea (respetando marcadores vacíos como fin de frase)
  const result: KaraokeLine[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const curr = entries[i];
    if (!curr.text || curr.text === '♪' || curr.text === '...') {
      continue;
    }

    // Buscar el próximo timestamp (aunque sea marcador de silencio) para cerrar la frase limpiamente
    const nextEntry = entries[i + 1];
    const gapToNext = nextEntry ? nextEntry.startSec - curr.startSec : Infinity;
    const maxLineDuration = Math.max(3.8, Math.min(8.5, 2.2 + curr.text.length * 0.12));
    const rawEnd =
      nextEntry && gapToNext <= 6.5
        ? nextEntry.startSec
        : nextEntry
          ? Math.min(nextEntry.startSec, curr.startSec + maxLineDuration)
          : curr.startSec + maxLineDuration;
    const endSec = Math.max(curr.startSec + 0.9, Math.round(rawEnd * 100) / 100);

    result.push({
      startSec: curr.startSec,
      endSec,
      text: curr.text,
    });
  }

  return result;
}

/**
 * Construye líneas de karaoke con temporización estimada cuando solo existe letra plana sin timestamps.
 * Permite cantar incluso canciones que aún no cuentan con sincronización LRC exacta.
 */
export function buildFallbackPlainLines(plainLyrics: string, durationSec: number): KaraokeLine[] {
  if (!plainLyrics || typeof plainLyrics !== 'string') return [];

  const textLines = plainLyrics
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0 && !/^\[.*\]$/.test(line));

  if (textLines.length === 0) return [];

  const safeDur = Math.max(45, durationSec || 210);
  const startWindow = Math.min(14, safeDur * 0.08);
  const endWindow = Math.max(startWindow + 20, safeDur - Math.min(18, safeDur * 0.1));
  const step = (endWindow - startWindow) / textLines.length;

  return textLines.map((text, idx) => {
    const startSec = Math.round((startWindow + idx * step) * 100) / 100;
    const endSec = Math.round((startWindow + (idx + 1) * step) * 100) / 100;
    return { startSec, endSec, text };
  });
}

/**
 * Calcula el estado exacto de visualización del karaoke en el segundo `currentTimeSec`.
 * Incluye:
 * - Línea activa + progreso `0..1` para el barrido de color estilo KaraFun
 * - Línea siguiente de lectura anticipada
 * - Conteo regresivo `4 · 3 · 2 · 1` antes de intros o entradas tras pausas instrumentales
 * - Ajuste fino de sincronización `offsetSec` (útil para videos de YouTube con intros cinematográficas)
 */
export function getActiveKaraokeState(
  lines: KaraokeLine[],
  currentTimeSec: number,
  offsetSec = 0,
): ActiveKaraokeFrame {
  if (!lines || lines.length === 0) {
    return {
      activeIndex: -1,
      previousLine: null,
      currentLine: null,
      nextLine: null,
      afterNextLine: null,
      lineProgress: 0,
      countdownSec: null,
      isInstrumentalBreak: false,
      secondsUntilNextLine: null,
    };
  }

  const effectiveTime = Math.max(0, currentTimeSec + offsetSec);

  // 1. Antes de la primera línea (intro musical)
  if (effectiveTime < lines[0].startSec) {
    const waitSec = lines[0].startSec - effectiveTime;
    const countdownSec = computeLeadInCountdown(waitSec);
    return {
      activeIndex: -1,
      previousLine: null,
      currentLine: null,
      nextLine: lines[0],
      afterNextLine: lines[1] ?? null,
      lineProgress: 0,
      countdownSec,
      isInstrumentalBreak: waitSec > 5.5,
      secondsUntilNextLine: Math.ceil(waitSec),
    };
  }

  // 2. Encontrar la última línea cuyo `startSec <= effectiveTime`
  let idx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startSec <= effectiveTime) {
      idx = i;
    } else {
      break;
    }
  }

  const line = lines[idx];
  const nextLine = lines[idx + 1] ?? null;
  const afterNextLine = lines[idx + 2] ?? null;
  const previousLine = idx > 0 ? lines[idx - 1] : null;

  // 3. Si ya terminó esta línea y hay una pausa instrumental antes de la siguiente
  if (effectiveTime > line.endSec + 0.45) {
    if (nextLine) {
      const waitSec = nextLine.startSec - effectiveTime;
      if (waitSec > 0.25) {
        const countdownSec = computeLeadInCountdown(waitSec);
        return {
          activeIndex: -1,
          previousLine: line,
          currentLine: null,
          nextLine,
          afterNextLine,
          lineProgress: 0,
          countdownSec,
          isInstrumentalBreak: waitSec > 5.5,
          secondsUntilNextLine: Math.ceil(waitSec),
        };
      }
    } else {
      // Outro instrumental tras la última frase
      return {
        activeIndex: -1,
        previousLine: line,
        currentLine: null,
        nextLine: null,
        afterNextLine: null,
        lineProgress: 0,
        countdownSec: null,
        isInstrumentalBreak: true,
        secondsUntilNextLine: null,
      };
    }
  }

  // 4. Línea cantándose activamente: calcular barrido progresivo `0..1`
  const span = Math.max(0.6, line.endSec - line.startSec);
  const rawProgress = (effectiveTime - line.startSec) / span;
  const lineProgress = Math.max(0, Math.min(1, Math.round(rawProgress * 1000) / 1000));

  return {
    activeIndex: idx,
    previousLine,
    currentLine: line,
    nextLine,
    afterNextLine,
    lineProgress,
    countdownSec: null,
    isInstrumentalBreak: false,
    secondsUntilNextLine: null,
  };
}

function computeLeadInCountdown(waitSec: number): 1 | 2 | 3 | 4 | null {
  if (waitSec > 0 && waitSec <= 4.1) {
    const ceil = Math.ceil(waitSec);
    if (ceil >= 1 && ceil <= 4) {
      return ceil as 1 | 2 | 3 | 4;
    }
  }
  return null;
}

/**
 * Sincroniza la visibilidad y selección del plato de karaoke con el crossfader A/B.
 * Atenúa suavemente las letras en el punto medio del cruce (40%–60%) para un cambio elegante entre canciones.
 */
export function computeKaraokeCrossfadeBlend(crossfader: number): {
  activeDeck: DeckId;
  opacity: number;
} {
  const cf = Math.max(0, Math.min(1, crossfader));
  const activeDeck: DeckId = cf < 0.5 ? 'A' : 'B';
  // Distancia al centro (0 en 0.5, 1 en los extremos 0 o 1)
  const distFromMid = Math.abs(cf - 0.5) * 2;
  // Mantiene opacidad completa hasta 35% de mezcla y suaviza cerca del 50/50
  const opacity = Math.min(1, Math.max(0.18, distFromMid * 1.45));
  return {
    activeDeck,
    opacity: Math.round(opacity * 100) / 100,
  };
}

const KARAOKE_CHANNEL_RE =
  /(karaoke|sing\s*king|karafun|stingray|backing\s*track|instrumental|pista\s*musical|pistas|lyrics|letra|youtube|cover|piano\s*version|cc\s*karaoke)/i;

/**
 * Limpia un título o nombre de artista para consultar letras sincronizadas (LRC/SRT),
 * eliminando etiquetas de YouTube, karaoke e instrumentales para maximizar coincidencias reales.
 */
export function cleanLyricsQueryPart(input: string): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(
      /\([^)]*(official|video|audio|lyric|lyrics|letra|hd|4k|remaster|live|karaoke|instrumental|sing\s*along|backing\s*track|pista|sin\s*voz|versi[oó]n|version|piano|acoustic|cover|en\s+estilo|in\s+the\s+style|feat|ft\.?)[^)]*\)/gi,
      '',
    )
    .replace(
      /\[[^\]]*(official|video|audio|lyric|lyrics|letra|hd|4k|remaster|live|karaoke|instrumental|sing\s*along|backing\s*track|pista|sin\s*voz|versi[oó]n|version|piano|acoustic|cover|feat|ft\.?)[^\]]*\]/gi,
      '',
    )
    .replace(/\b(in\s+the\s+style\s+of|en\s+el\s+estilo\s+de|al\s+estilo\s+de)\b/gi, ' ')
    .replace(
      /\b(karaoke\s+version|karaoke\s+instrumental|versi[oó]n\s+karaoke|pista\s+karaoke|pista\s+musical|backing\s+track|sing\s*king|karafun|sing\s*along|sin\s*voz|con\s+letra|with\s+lyrics|official\s+karaoke|official\s+video|official\s+audio|lyric\s+video|karaoke|instrumental|lyrics|letra)\b/gi,
      '',
    )
    .replace(/\b(ft\.?|feat\.?)\s+.*$/i, '')
    .replace(/[|•·/]+/g, ' ')
    .replace(/\s*[-–—]+\s*$/g, '')
    .replace(/^\s*[-–—]+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Normaliza artista y título desde un video de YouTube (incluyendo canales de Karaoke como Sing King o KaraFun)
 * para consultar letras sincronizadas LRC/SRT con alta precisión.
 */
export function extractLyricsLookupFromTrack(
  rawTitle: string,
  rawArtist: string,
): { artist: string; title: string } {
  const cleanedTitle = cleanLyricsQueryPart(rawTitle);
  const rawArtistClean = cleanLyricsQueryPart(rawArtist);
  const artistIsKaraokeChannel =
    !rawArtistClean || KARAOKE_CHANNEL_RE.test(rawArtist) || KARAOKE_CHANNEL_RE.test(rawArtistClean);

  if (artistIsKaraokeChannel && cleanedTitle.includes(' - ')) {
    const [left, ...rest] = cleanedTitle.split(' - ');
    const right = rest.join(' - ').trim();
    if (left.trim().length >= 2 && right.length >= 2) {
      return {
        artist: left.trim().slice(0, 80),
        title: right.slice(0, 120),
      };
    }
  }

  return {
    artist: artistIsKaraokeChannel ? '' : rawArtistClean,
    title: cleanedTitle || rawTitle.trim().slice(0, 120),
  };
}

/**
 * Filtra resultados de búsqueda para conservar solo pistas con letra sincronizada (SRT/LRC) verificada.
 */
export function filterTracksWithSyncedLyrics<T extends { lyricsStatus?: 'synced' | 'plain' | 'none' }>(
  tracks: readonly T[],
  onlySynced: boolean,
): T[] {
  if (!onlySynced) return [...tracks];
  return tracks.filter((t) => t.lyricsStatus === 'synced');
}

/**
 * Filtra resultados para Modo Karaoke conservando únicamente pistas con letra real disponible
 * (`synced` primero, luego `plain`), descartando instrumentales y canciones sin letra.
 */
export function filterTracksWithAvailableLyrics<
  T extends { lyricsStatus?: 'synced' | 'plain' | 'none' },
>(tracks: readonly T[]): T[] {
  const synced: T[] = [];
  const plain: T[] = [];
  for (const track of tracks) {
    if (track.lyricsStatus === 'synced') {
      synced.push(track);
    } else if (track.lyricsStatus === 'plain') {
      plain.push(track);
    }
  }
  return [...synced, ...plain];
}

/**
 * Indica si una búsqueda debe filtrar estrictamente canciones con letra verificada.
 * En Modo Karaoke siempre se exige letra disponible para evitar pistas sin letra o instrumentales.
 */
export function shouldEnforceKaraokeLyricsFilter(params: {
  isSimpleKaraoke: boolean;
  karaokeEnabled: boolean;
  onlyLyricsFilter: boolean;
}): boolean {
  return params.isSimpleKaraoke || params.karaokeEnabled || params.onlyLyricsFilter;
}

/**
 * Divide una frase larga de karaoke en 2 (o 3) líneas visualmente equilibradas,
 * evitando que quede una línea larga arriba y una sola palabra huérfana abajo.
 * Prioriza pausas naturales (coma, punto y coma, guion) cerca del centro cuando existen.
 */
export function balanceKaraokeLine(text: string, maxCharsPerLine = 28): string[] {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const limit = Math.max(16, maxCharsPerLine);
  if (normalized.length <= limit) return [normalized];

  const words = normalized.split(' ');
  if (words.length <= 2) return [normalized];

  // Elegir 2 líneas cuando quepan razonablemente en ~2.1x del límite, si no 3 líneas equilibradas
  const targetLineCount = normalized.length <= limit * 2.15 ? 2 : 3;

  if (targetLineCount === 2) {
    let bestIdx = 1;
    let bestScore = Infinity;

    for (let i = 1; i < words.length; i += 1) {
      const top = words.slice(0, i).join(' ');
      const bottom = words.slice(i).join(' ');
      const diff = Math.abs(top.length - bottom.length);
      const overflowPenalty =
        Math.max(0, top.length - limit) * 2.6 + Math.max(0, bottom.length - limit) * 2.6;
      // Penalizar fuerte dejar 1 sola palabra huérfana arriba o abajo cuando hay >= 4 palabras
      const orphanPenalty =
        words.length >= 4 && (i === 1 || i === words.length - 1) ? 18 : 0;
      // Preferir ligeramente pausas naturales (coma, punto y coma, signos) cerca del medio
      const punctuationBonus = /[,;:!?—–]$/.test(words[i - 1]) ? -6 : 0;
      // En empates, preferir línea superior igual o ligeramente más corta (pirámide elegante)
      const topHeavierBias = top.length > bottom.length + 4 ? 1.5 : 0;

      const score = diff + overflowPenalty + orphanPenalty + punctuationBonus + topHeavierBias;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
  }

  // División equilibrada en 3 líneas para versos muy extensos
  const targetLen = normalized.length / 3;
  const lines: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const remainingWords = words.length - i;
    const remainingSlots = 3 - lines.length;
    const nextLen = current.length === 0 ? word.length : currentLen + 1 + word.length;

    if (
      lines.length < 2 &&
      current.length > 0 &&
      remainingWords >= remainingSlots &&
      Math.abs(nextLen - targetLen) > Math.abs(currentLen - targetLen) &&
      currentLen >= targetLen * 0.65
    ) {
      lines.push(current.join(' '));
      current = [word];
      currentLen = word.length;
    } else {
      current.push(word);
      currentLen = nextLen;
    }
  }
  if (current.length > 0) {
    lines.push(current.join(' '));
  }
  return lines;
}

export interface KaraokeRollingLayout {
  previousY: number;
  activeY: number;
  nextY: number;
  afterNextY: number;
  enterFromY: number;
  exitToY: number;
  scales: {
    previous: number;
    active: number;
    next: number;
    afterNext: number;
  };
}

/**
 * Calcula posiciones verticales puras (`Y` en píxeles respecto al centro) para el carrusel de karaoke.
 * Garantiza 0 desplazamiento horizontal y 0 solapamiento incluso cuando varias frases tienen 2 líneas.
 */
export function computeKaraokeRollingLayout(
  fontPx: number,
  lineCounts: {
    previous?: number;
    active: number;
    next?: number;
    afterNext?: number;
  },
): KaraokeRollingLayout {
  const safeFont = Math.max(14, fontPx);
  const lineH = safeFont * 1.18;
  const scales = {
    previous: 0.46,
    active: 1,
    next: 0.64,
    afterNext: 0.44,
  };

  const halfActive = (Math.max(1, lineCounts.active) * lineH * scales.active) / 2;
  const halfPrev = (Math.max(1, lineCounts.previous ?? 1) * lineH * scales.previous) / 2;
  const halfNext = (Math.max(1, lineCounts.next ?? 1) * lineH * scales.next) / 2;
  const halfAfterNext = (Math.max(1, lineCounts.afterNext ?? 1) * lineH * scales.afterNext) / 2;

  const gapTop = safeFont * 0.48;
  const gapBottom = safeFont * 0.56;
  const gapSub = safeFont * 0.34;

  const activeY = 0;
  const previousY = -Math.round(halfActive + gapTop + halfPrev);
  const nextY = Math.round(halfActive + gapBottom + halfNext);
  const afterNextY = Math.round(nextY + halfNext + gapSub + halfAfterNext);

  return {
    previousY,
    activeY,
    nextY,
    afterNextY,
    enterFromY: Math.round(afterNextY + safeFont * 0.9),
    exitToY: Math.round(previousY - safeFont * 0.9),
    scales,
  };
}
