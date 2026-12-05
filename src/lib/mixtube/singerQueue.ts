/**
 * @module mixtube/singerQueue
 * @description Motor puro para la Cola de Cantantes (Karaoke Singer Queue) y anuncios automáticos en pantalla.
 *
 * Permite registrar el nombre de cada cantante junto a su canción (original o versión karaoke/instrumental),
 * reordenar turnos y generar automáticamente el banner de anuncio "A continuación canta: <Nombre> — <Canción>"
 * sincronizado tanto en el monitor de la cabina como en la Pantalla Secundaria de TV/Proyector.
 */

import type { DeckId, Track } from './types';

export type SingerStatus = 'waiting' | 'announcing' | 'singing' | 'done';

export interface SingerQueueEntry {
  id: string;
  singerName: string;
  track: Track;
  addedAt: number;
  status: SingerStatus;
  isKaraokeTrack: boolean;
}

export type SingerAnnouncementKind = 'intro' | 'farewell';

export interface SingerAnnouncementState {
  active: boolean;
  kind?: SingerAnnouncementKind;
  entryId: string | null;
  singerName: string;
  trackTitle: string;
  trackArtist: string;
  deck: DeckId;
  startedAt: number;
  durationMs: number;
}

export const DEFAULT_SINGER_ANNOUNCEMENT_MS = 5_000;
export const DEFAULT_SINGER_FAREWELL_MS = 4_000;
export const AUTO_ADVANCE_FAREWELL_MS = 2_500;

const INTRO_CHEERS = [
  '¡El escenario es tuyo!',
  '¡A brillar esta noche!',
  '¡Con todo el sentimiento!',
  '¡Todo tuyo el micrófono!',
];

const FAREWELL_CHEERS = [
  '¡Un gran aplauso!',
  '¡Ovación de pie!',
  '¡Qué gran presentación!',
];

/**
 * Selecciona de forma determinista una frase breve y elegante para animar o despedir al cantante.
 */
export function pickSingerCheerMessage(
  singerName: string,
  kind: SingerAnnouncementKind = 'intro',
): string {
  const pool = kind === 'farewell' ? FAREWELL_CHEERS : INTRO_CHEERS;
  let hash = 0;
  for (let i = 0; i < singerName.length; i += 1) {
    hash = (hash * 31 + singerName.charCodeAt(i)) >>> 0;
  }
  return pool[hash % pool.length];
}

/**
 * Limpia y normaliza el nombre del cantante ingresado por el DJ o presentador.
 */
export function sanitizeSingerName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Invitado';
  return cleaned.slice(0, 40);
}

/**
 * Detecta si una pista ya corresponde a una versión karaoke o instrumental.
 */
export function isLikelyKaraokeTrack(track: Pick<Track, 'title' | 'channel'>): boolean {
  const haystack = `${track.title} ${track.channel ?? ''}`.toLowerCase();
  return /(karaoke|instrumental|sing\s*along|pista\s*musical|backing\s*track|sin\s*voz)/i.test(
    haystack,
  );
}

/**
 * Construye una consulta optimizada para encontrar pistas Karaoke / Instrumentales limpias en YouTube.
 */
export function buildKaraokeSearchQuery(title: string, artist?: string): string {
  const cleanTitle = title.replace(/\(.*?(official|video|audio|lyrics).*?\)/gi, '').trim();
  const cleanArtist = (artist ?? '').trim();
  const base = cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
  return `${base} karaoke instrumental`.replace(/\s+/g, ' ').trim();
}

/**
 * Añade un nuevo cantante a la cola respetando orden de llegada.
 */
export function enqueueSinger(
  queue: SingerQueueEntry[],
  singerName: string,
  track: Track,
  now = Date.now(),
  id?: string,
): SingerQueueEntry[] {
  const entry: SingerQueueEntry = {
    id: id ?? `singer-${now}-${Math.random().toString(36).slice(2, 7)}`,
    singerName: sanitizeSingerName(singerName),
    track,
    addedAt: now,
    status: 'waiting',
    isKaraokeTrack: isLikelyKaraokeTrack(track),
  };
  return [...queue, entry];
}

/**
 * Elimina un cantante de la cola por su ID.
 */
export function removeSinger(queue: SingerQueueEntry[], id: string): SingerQueueEntry[] {
  return queue.filter((entry) => entry.id !== id);
}

/**
 * Reordena un cantante arriba o abajo dentro de la lista de turnos.
 */
export function moveSinger(
  queue: SingerQueueEntry[],
  id: string,
  direction: 'up' | 'down',
): SingerQueueEntry[] {
  const idx = queue.findIndex((entry) => entry.id === id);
  if (idx === -1) return queue;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= queue.length) return queue;

  const copy = [...queue];
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  return copy;
}

/**
 * Devuelve el próximo cantante pendiente en estado `waiting`.
 */
export function getNextWaitingSinger(queue: SingerQueueEntry[]): SingerQueueEntry | null {
  return queue.find((entry) => entry.status === 'waiting') ?? null;
}

/**
 * Devuelve el cantante actualmente en escena (`status === 'singing'`).
 */
export function getCurrentlySingingEntry(queue: SingerQueueEntry[]): SingerQueueEntry | null {
  return queue.find((entry) => entry.status === 'singing') ?? null;
}

/**
 * Actualiza el estado del cantante seleccionado. Cuando pasa a `singing`,
 * marca cualquier cantante previo en `singing` como `done`.
 */
export function updateSingerStatus(
  queue: SingerQueueEntry[],
  id: string,
  status: SingerStatus,
): SingerQueueEntry[] {
  return queue.map((entry) => {
    if (entry.id === id) {
      return { ...entry, status };
    }
    if (
      (status === 'singing' || status === 'announcing') &&
      (entry.status === 'singing' || entry.status === 'announcing')
    ) {
      return { ...entry, status: 'done' };
    }
    return entry;
  });
}

/**
 * Crea un estado inactivo de anuncio de cantante.
 */
export function createEmptySingerAnnouncement(): SingerAnnouncementState {
  return {
    active: false,
    kind: 'intro',
    entryId: null,
    singerName: '',
    trackTitle: '',
    trackArtist: '',
    deck: 'A',
    startedAt: 0,
    durationMs: DEFAULT_SINGER_ANNOUNCEMENT_MS,
  };
}

/**
 * Genera el banner automático "A continuación canta: <Nombre> — <Canción>".
 */
export function buildSingerAnnouncement(
  entry: SingerQueueEntry,
  deck: DeckId,
  now = Date.now(),
  durationMs = DEFAULT_SINGER_ANNOUNCEMENT_MS,
): SingerAnnouncementState {
  return {
    active: true,
    kind: 'intro',
    entryId: entry.id,
    singerName: sanitizeSingerName(entry.singerName),
    trackTitle: entry.track.title,
    trackArtist: entry.track.artist,
    deck,
    startedAt: now,
    durationMs: Math.max(2_500, durationMs),
  };
}

/**
 * Genera el banner automático de despedida durante ~4 segundos al finalizar la canción:
 * "¡Gracias, <Nombre>! · ¡Un gran aplauso!"
 */
export function buildSingerFarewell(
  entry: Pick<SingerQueueEntry, 'id' | 'singerName' | 'track'>,
  deck: DeckId,
  now = Date.now(),
  durationMs = DEFAULT_SINGER_FAREWELL_MS,
): SingerAnnouncementState {
  return {
    active: true,
    kind: 'farewell',
    entryId: entry.id,
    singerName: sanitizeSingerName(entry.singerName),
    trackTitle: entry.track.title,
    trackArtist: entry.track.artist,
    deck,
    startedAt: now,
    durationMs: Math.max(2_000, durationMs),
  };
}

/**
 * Evalúa si el banner de anuncio sigue vigente y su progreso (0..1).
 */
export function evaluateSingerAnnouncement(
  announcement: SingerAnnouncementState,
  now = Date.now(),
): { visible: boolean; progress: number; remainingSec: number } {
  if (!announcement.active || announcement.durationMs <= 0) {
    return { visible: false, progress: 1, remainingSec: 0 };
  }
  const elapsed = Math.max(0, now - announcement.startedAt);
  if (elapsed >= announcement.durationMs) {
    return { visible: false, progress: 1, remainingSec: 0 };
  }
  return {
    visible: true,
    progress: elapsed / announcement.durationMs,
    remainingSec: Math.ceil((announcement.durationMs - elapsed) / 1000),
  };
}

export type AnnouncementVisualPhase = 'entering' | 'visible' | 'exiting' | 'hidden';

/**
 * Evaluador inmune a desfase de relojes entre la cabina DJ y una Pantalla TV remota (`?stage=1`).
 * Usa `referenceSentAt` (reloj de la cabina) para saber cuántos ms habían pasado al enviarse el paquete,
 * y luego cuenta el tiempo restante usando únicamente el reloj local de la TV desde `localReceivedAt`.
 */
export function evaluateSyncedSingerAnnouncement(
  announcement: SingerAnnouncementState,
  referenceSentAt: number | undefined,
  localReceivedAt: number,
  localNow = Date.now(),
): {
  visible: boolean;
  progress: number;
  remainingSec: number;
  visualPhase: AnnouncementVisualPhase;
} {
  if (!announcement.active || announcement.durationMs <= 0) {
    return { visible: false, progress: 1, remainingSec: 0, visualPhase: 'hidden' };
  }

  let elapsedMs: number;
  if (referenceSentAt !== undefined && Number.isFinite(referenceSentAt)) {
    const ageAtSendMs = Math.max(0, referenceSentAt - announcement.startedAt);
    if (ageAtSendMs >= announcement.durationMs) {
      return { visible: false, progress: 1, remainingSec: 0, visualPhase: 'hidden' };
    }
    elapsedMs = ageAtSendMs + Math.max(0, localNow - localReceivedAt);
  } else {
    elapsedMs = Math.max(0, localNow - announcement.startedAt);
  }

  if (elapsedMs >= announcement.durationMs) {
    return { visible: false, progress: 1, remainingSec: 0, visualPhase: 'hidden' };
  }

  const progress = elapsedMs / announcement.durationMs;
  const remainingMs = announcement.durationMs - elapsedMs;
  const totalSec = Math.max(1, Math.round(announcement.durationMs / 1000));
  const visualPhase: AnnouncementVisualPhase =
    elapsedMs < 320 ? 'entering' : remainingMs < 420 ? 'exiting' : 'visible';

  return {
    visible: true,
    progress,
    remainingSec: Math.max(1, Math.min(totalSec, Math.ceil(remainingMs / 1000))),
    visualPhase,
  };
}

/**
 * Devuelve true si algún cantante está siendo llamado al escenario (`announcing`) o cantando (`singing`).
 */
export function isSingerTurnActive(queue: SingerQueueEntry[]): boolean {
  return queue.some((entry) => entry.status === 'singing' || entry.status === 'announcing');
}

export type KaraokeTrackEndDecision =
  | {
      type: 'farewell_and_advance';
      finishedSinger: SingerQueueEntry;
      nextSinger: SingerQueueEntry;
      farewellMs: number;
    }
  | {
      type: 'farewell_only';
      finishedSinger: SingerQueueEntry;
      farewellMs: number;
    }
  | {
      type: 'advance_immediately';
      nextSinger: SingerQueueEntry;
    }
  | {
      type: 'none';
    };

/**
 * Decide automáticamente qué hacer cuando termina una canción en cabina durante Modo Karaoke:
 * - Si terminó la canción del cantante actual y hay alguien esperando, muestra despedida breve
 *   y avanza automáticamente al siguiente cantante (que ya tiene su pausa de 5s "Al escenario").
 * - Si terminó una pista previa sin cantante activo en Modo Karaoke y hay turnos esperando,
 *   llama de inmediato al primer cantante en cola.
 */
export function decideKaraokeTrackEndAction(params: {
  isKaraokeModeActive: boolean;
  queue: SingerQueueEntry[];
  endedTrackVideoId?: string | null;
  isDominantDeck: boolean;
}): KaraokeTrackEndDecision {
  const { isKaraokeModeActive, queue, endedTrackVideoId, isDominantDeck } = params;
  const singing = getCurrentlySingingEntry(queue);

  if (singing) {
    const matchesTrack =
      Boolean(endedTrackVideoId) && singing.track.videoId === endedTrackVideoId;
    if (!matchesTrack && !isDominantDeck) {
      return { type: 'none' };
    }

    const nextWaiting = getNextWaitingSinger(queue);
    if (isKaraokeModeActive && nextWaiting) {
      return {
        type: 'farewell_and_advance',
        finishedSinger: singing,
        nextSinger: nextWaiting,
        farewellMs: AUTO_ADVANCE_FAREWELL_MS,
      };
    }
    return {
      type: 'farewell_only',
      finishedSinger: singing,
      farewellMs: DEFAULT_SINGER_FAREWELL_MS,
    };
  }

  if (isKaraokeModeActive && isDominantDeck && !isSingerTurnActive(queue)) {
    const nextWaiting = getNextWaitingSinger(queue);
    if (nextWaiting) {
      return {
        type: 'advance_immediately',
        nextSinger: nextWaiting,
      };
    }
  }

  return { type: 'none' };
}

/**
 * Evita que AutoMix DJ corte anticipadamente a un cantante en escena o interrumpa
 * el conteo regresivo de 5 segundos / avance automático entre turnos de Karaoke.
 */
export function shouldDeferAutoMixForKaraoke(params: {
  isKaraokeModeActive: boolean;
  queue: SingerQueueEntry[];
  hasPendingCountdown: boolean;
  hasPendingAutoAdvance: boolean;
}): boolean {
  if (!params.isKaraokeModeActive) return false;
  return (
    params.hasPendingCountdown ||
    params.hasPendingAutoAdvance ||
    isSingerTurnActive(params.queue)
  );
}
