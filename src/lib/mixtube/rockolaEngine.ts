/**
 * @module mixtube/rockolaEngine
 * @description Motor puro para la funcionalidad interactiva con el público por código QR:
 * 1) Modo Rockola: cola FIFO en estricto orden solicitado con AutoMix + continuación inteligente
 *    con canciones similares del conjunto enviado, separadas por estilo, BPM y armonía Camelot
 *    para una experiencia fluida y agradable para la audiencia.
 * 2) Modo Karaoke: solicitudes con nombre del participante que quedan en espera y se activan
 *    automáticamente en la cola de cantantes al pasar a Modo Karaoke.
 */

import type { EnergyCurveMode, MusicStyle, Track } from './types';
import { computeEnergyFlowScore, computeHarmonicScore } from './harmonicEngine';
import { estimateSmartBpmFromText } from './autoListEngine';
import { normalizeRoomId } from './stageSync';
import {
  isLikelyKaraokeTrack,
  sanitizeSingerName,
  type SingerQueueEntry,
} from './singerQueue';

export type AudienceMode = 'rockola' | 'karaoke';

export type RockolaRequestStatus = 'queued' | 'playing' | 'played';

export interface RockolaRequestEntry {
  id: string;
  clientRequestId: string;
  track: Track;
  requestedBy?: string;
  requestedAt: number;
  status: RockolaRequestStatus;
}

export type AudienceKaraokeStatus = 'waiting_karaoke' | 'active' | 'singing' | 'done';

export interface AudienceKaraokeRequest {
  id: string;
  clientRequestId: string;
  singerName: string;
  track: Track;
  requestedAt: number;
  status: AudienceKaraokeStatus;
}

export interface AudienceNowPlaying {
  title: string;
  artist: string;
  thumbnail?: string;
  mode: 'dj' | 'rockola' | 'karaoke';
  singerName?: string | null;
}

export interface AudienceRoomSnapshot {
  roomId: string;
  acceptingRequests: boolean;
  qrVisibleOnStage: boolean;
  karaokeActive: boolean;
  rockolaAutoMixActive: boolean;
  nowPlaying: AudienceNowPlaying | null;
  rockolaQueue: RockolaRequestEntry[];
  rockolaHistory: RockolaRequestEntry[];
  karaokeRequests: AudienceKaraokeRequest[];
  updatedAt: number;
}

export interface AudienceVibeProfile {
  dominantStyles: MusicStyle[];
  styleWeights: Partial<Record<MusicStyle, number>>;
  medianBpm: number;
  bpmRange: [number, number];
  seedArtists: string[];
  seedTitles: string[];
  summaryLabel: string;
}

export interface SimilarStyleBpmCluster {
  id: string;
  style: MusicStyle;
  bpmBandLabel: string;
  minBpm: number;
  maxBpm: number;
  tracks: Track[];
}

export interface ValidatedAudienceRequest {
  mode: AudienceMode;
  track: Track;
  singerName: string | null;
  requestedBy: string | null;
  clientRequestId: string;
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CLIENT_REQ_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

const ALL_MUSIC_STYLES: readonly MusicStyle[] = [
  'House & Dance',
  'Latino & Reggaetón',
  'Pop & Hits',
  'Synthwave & Chill',
  'Techno & Club',
  'Rock Clásico',
];

function normalizeArtistKey(artist: string): string {
  return artist
    .toLowerCase()
    .replace(/\b(ft\.?|feat\.?|&|,|x)\b.*$/i, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

/**
 * Clasifica de forma inteligente el estilo musical más cercano de cualquier canción buscada en YouTube
 * para poder agrupar y separar las similares del público por estilo y BPM con coherencia.
 */
export function inferMusicStyleFromTrack(
  track: Pick<Track, 'title' | 'artist' | 'channel' | 'style' | 'bpm'>,
): MusicStyle {
  const haystack = `${track.title} ${track.artist} ${track.channel ?? ''}`.toLowerCase();

  if (
    /\b(reggaet[oó]n|salsa|cumbia|bachata|merengue|vallenato|dembow|perreo|bad\s*bunny|karol\s*g|feid|shakira|maluma|j\s*balvin|daddy\s*yankee|rauw|ozuna|marc\s*anthony|romeo\s*santos|peso\s*pluma|luis\s*miguel|latino|urbano)\b/i.test(
      haystack,
    )
  ) {
    return 'Latino & Reggaetón';
  }
  if (
    /\b(techno|trance|rave|hardstyle|acid\s*techno|club\s*mix|charlotte\s*de\s*witte|amelie\s*lens|carl\s*cox|boiler\s*room)\b/i.test(
      haystack,
    )
  ) {
    return 'Techno & Club';
  }
  if (
    /\b(house|edm|dance|electro|daft\s*punk|calvin\s*harris|david\s*guetta|avicii|tiesto|martin\s*garrix|disclosure|fred\s*again|disco|nu\s*disco|funk)\b/i.test(
      haystack,
    )
  ) {
    return 'House & Dance';
  }
  if (
    /\b(rock|queen|nirvana|ac\/?dc|metallica|soda\s*stereo|enanitos\s*verdes|h[eé]roes\s*del\s*silencio|mana|man[aá]|bon\s*jovi|guns\s*n|coldplay|oasis|u2|pink\s*floyd|rolling\s*stones|beatles|punk|metal|grunge|guitar)\b/i.test(
      haystack,
    )
  ) {
    return 'Rock Clásico';
  }
  if (
    /\b(synthwave|chill|lofi|lo-fi|lounge|jazz|bossa|ambient|vaporwave|retrowave|the\s*midnight|kavinsky|balada|ac[uú]stic|bolero|soul|r&b)\b/i.test(
      haystack,
    )
  ) {
    return 'Synthwave & Chill';
  }
  if (
    /\b(pop|hits|taylor\s*swift|dua\s*lipa|weeknd|bruno\s*mars|adele|billie\s*eilish|michael\s*jackson|madonna|k-?pop|bts|blackpink|twice|katy\s*perry|rihanna|lady\s*gaga|ed\s*sheeran)\b/i.test(
      haystack,
    )
  ) {
    return 'Pop & Hits';
  }

  if (ALL_MUSIC_STYLES.includes(track.style)) {
    return track.style;
  }

  if (track.bpm >= 128) return 'Techno & Club';
  if (track.bpm >= 120) return 'House & Dance';
  if (track.bpm <= 98) return 'Synthwave & Chill';
  return 'Pop & Hits';
}

/**
 * Normaliza y enriquece una pista enviada por el público asegurando estilo y BPM coherentes.
 */
export function normalizeAudienceTrack(track: Track): Track {
  const inferredStyle = inferMusicStyleFromTrack(track);
  const smartBpm =
    Number.isFinite(track.bpm) && track.bpm >= 60 && track.bpm <= 200
      ? Math.round(track.bpm)
      : estimateSmartBpmFromText(`${track.title} ${track.artist}`, track.videoId);

  return {
    ...track,
    id: `yt-${track.videoId}`,
    title: track.title.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 140),
    artist: track.artist.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 100) || 'YouTube',
    channel: (track.channel || track.artist || 'YouTube').trim().slice(0, 100),
    style: inferredStyle,
    bpm: smartBpm,
    durationSec:
      Number.isFinite(track.durationSec) && track.durationSec >= 20 && track.durationSec <= 1800
        ? Math.round(track.durationSec)
        : 215,
    thumbnail: `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
    fallbackArt:
      typeof track.fallbackArt === 'string' && track.fallbackArt.startsWith('/')
        ? track.fallbackArt
        : '/assets/mixtube-art-pop.jpg',
  };
}

/**
 * Valida estrictamente una solicitud proveniente del portal móvil del público.
 * - Exige `videoId` de YouTube válido (11 caracteres).
 * - Para `karaoke`, exige obligatoriamente el nombre del cantante (no permite vacío).
 */
export function validateAudienceRequestPayload(
  raw: unknown,
): { ok: true; data: ValidatedAudienceRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Solicitud inválida.' };
  }
  const body = raw as Record<string, unknown>;
  const mode = body.mode;
  if (mode !== 'rockola' && mode !== 'karaoke') {
    return { ok: false, error: 'Modo inválido. Debe ser rockola o karaoke.' };
  }

  const rawTrack = body.track as Record<string, unknown> | undefined;
  if (!rawTrack || typeof rawTrack !== 'object') {
    return { ok: false, error: 'Selecciona una canción de YouTube antes de enviar.' };
  }

  const videoId = typeof rawTrack.videoId === 'string' ? rawTrack.videoId.trim() : '';
  if (!VIDEO_ID_RE.test(videoId)) {
    return { ok: false, error: 'ID de video de YouTube inválido.' };
  }

  const title = typeof rawTrack.title === 'string' ? rawTrack.title.trim() : '';
  if (!title) {
    return { ok: false, error: 'La canción seleccionada no tiene título válido.' };
  }

  let singerName: string | null = null;
  if (mode === 'karaoke') {
    const rawSinger = typeof body.singerName === 'string' ? body.singerName.replace(/\s+/g, ' ').trim() : '';
    if (rawSinger.length < 1) {
      return { ok: false, error: 'Escribe tu nombre para anotarte en la cola de Karaoke.' };
    }
    singerName = sanitizeSingerName(rawSinger);
  }

  const rawRequestedBy =
    typeof body.requestedBy === 'string' ? body.requestedBy.replace(/\s+/g, ' ').trim() : '';
  const requestedBy = rawRequestedBy ? rawRequestedBy.slice(0, 32) : null;

  const rawClientReqId =
    typeof body.clientRequestId === 'string' ? body.clientRequestId.trim() : '';
  const clientRequestId = CLIENT_REQ_ID_RE.test(rawClientReqId)
    ? rawClientReqId
    : `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const track = normalizeAudienceTrack({
    id: `yt-${videoId}`,
    videoId,
    title,
    artist: typeof rawTrack.artist === 'string' && rawTrack.artist.trim() ? rawTrack.artist.trim() : 'YouTube',
    channel: typeof rawTrack.channel === 'string' ? rawTrack.channel : 'YouTube',
    style:
      typeof rawTrack.style === 'string' && ALL_MUSIC_STYLES.includes(rawTrack.style as MusicStyle)
        ? (rawTrack.style as MusicStyle)
        : 'Pop & Hits',
    bpm: typeof rawTrack.bpm === 'number' ? rawTrack.bpm : 114,
    camelotKey: typeof rawTrack.camelotKey === 'string' ? (rawTrack.camelotKey as Track['camelotKey']) : undefined,
    durationSec: typeof rawTrack.durationSec === 'number' ? rawTrack.durationSec : 215,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    fallbackArt:
      typeof rawTrack.fallbackArt === 'string' ? rawTrack.fallbackArt : '/assets/mixtube-art-pop.jpg',
    lyricsStatus:
      rawTrack.lyricsStatus === 'synced' || rawTrack.lyricsStatus === 'plain' || rawTrack.lyricsStatus === 'none'
        ? rawTrack.lyricsStatus
        : undefined,
  });

  return {
    ok: true,
    data: {
      mode,
      track,
      singerName,
      requestedBy,
      clientRequestId,
    },
  };
}

/**
 * Crea un snapshot inicial vacío para una sala de interacción con el público.
 */
export function createEmptyAudienceRoomSnapshot(roomId: string): AudienceRoomSnapshot {
  return {
    roomId,
    acceptingRequests: true,
    qrVisibleOnStage: false,
    karaokeActive: false,
    rockolaAutoMixActive: false,
    nowPlaying: null,
    rockolaQueue: [],
    rockolaHistory: [],
    karaokeRequests: [],
    updatedAt: Date.now(),
  };
}

/**
 * Añade de forma idempotente una canción a la cola Rockola (estricto orden FIFO)
 * y la registra en `rockolaHistory` ("conjunto enviado") para recomendaciones similares.
 */
export function enqueueRockolaRequest(
  queue: RockolaRequestEntry[],
  history: RockolaRequestEntry[],
  input: {
    id?: string;
    clientRequestId: string;
    track: Track;
    requestedBy?: string | null;
    requestedAt?: number;
  },
): { queue: RockolaRequestEntry[]; history: RockolaRequestEntry[]; added: RockolaRequestEntry; duplicated: boolean } {
  const existing =
    queue.find((item) => item.clientRequestId === input.clientRequestId) ??
    history.find((item) => item.clientRequestId === input.clientRequestId);
  if (existing) {
    return { queue, history, added: existing, duplicated: true };
  }

  const now = input.requestedAt ?? Date.now();
  const normalizedTrack = normalizeAudienceTrack(input.track);
  const entry: RockolaRequestEntry = {
    id: input.id ?? `rk-${now}-${Math.random().toString(36).slice(2, 7)}`,
    clientRequestId: input.clientRequestId,
    track: normalizedTrack,
    requestedBy: input.requestedBy ?? undefined,
    requestedAt: now,
    status: 'queued',
  };

  return {
    queue: [...queue, entry],
    history: [...history, entry],
    added: entry,
    duplicated: false,
  };
}

/**
 * Añade de forma idempotente una solicitud Karaoke del público en orden FIFO.
 * Si la consola aún NO está en Modo Karaoke, queda en estado `waiting_karaoke` hasta que se active.
 */
export function enqueueAudienceKaraokeRequest(
  requests: AudienceKaraokeRequest[],
  input: {
    id?: string;
    clientRequestId: string;
    singerName: string;
    track: Track;
    requestedAt?: number;
  },
  karaokeActive: boolean,
): { requests: AudienceKaraokeRequest[]; added: AudienceKaraokeRequest; duplicated: boolean } {
  const existing = requests.find((item) => item.clientRequestId === input.clientRequestId);
  if (existing) {
    return { requests, added: existing, duplicated: true };
  }

  const now = input.requestedAt ?? Date.now();
  const entry: AudienceKaraokeRequest = {
    id: input.id ?? `ak-${now}-${Math.random().toString(36).slice(2, 7)}`,
    clientRequestId: input.clientRequestId,
    singerName: sanitizeSingerName(input.singerName),
    track: normalizeAudienceTrack(input.track),
    requestedAt: now,
    status: karaokeActive ? 'active' : 'waiting_karaoke',
  };

  return {
    requests: [...requests, entry],
    added: entry,
    duplicated: false,
  };
}

/**
 * Analiza el conjunto de canciones enviadas por el público en Rockola para perfilar
 * los estilos dominantes, el tempo (BPM) mediano y artistas semilla.
 */
export function analyzeAudienceVibeProfile(
  seedSource: ReadonlyArray<RockolaRequestEntry | Track>,
): AudienceVibeProfile {
  const tracks: Track[] = seedSource.map((item) => ('track' in item ? item.track : item));

  if (tracks.length === 0) {
    return {
      dominantStyles: ['Pop & Hits', 'Latino & Reggaetón'],
      styleWeights: { 'Pop & Hits': 0.5, 'Latino & Reggaetón': 0.5 },
      medianBpm: 116,
      bpmRange: [104, 126],
      seedArtists: [],
      seedTitles: [],
      summaryLabel: 'Mezcla general · ~116 BPM',
    };
  }

  const styleCounts = new Map<MusicStyle, number>();
  const bpms: number[] = [];
  const artistSet = new Set<string>();
  const seedArtists: string[] = [];
  const seedTitles: string[] = [];

  for (const t of tracks) {
    const style = inferMusicStyleFromTrack(t);
    styleCounts.set(style, (styleCounts.get(style) ?? 0) + 1);
    if (Number.isFinite(t.bpm) && t.bpm >= 60 && t.bpm <= 200) {
      bpms.push(t.bpm);
    }
    const cleanArtist = t.artist.trim();
    const artistKey = normalizeArtistKey(cleanArtist);
    if (cleanArtist && artistKey && artistKey !== 'youtube' && !artistSet.has(artistKey)) {
      artistSet.add(artistKey);
      seedArtists.push(cleanArtist);
    }
    if (t.title.trim()) {
      seedTitles.push(t.title.trim());
    }
  }

  const sortedStyles = Array.from(styleCounts.entries()).sort((a, b) => b[1] - a[1]);
  const dominantStyles = sortedStyles.map(([s]) => s);
  const styleWeights: Partial<Record<MusicStyle, number>> = {};
  for (const [style, count] of sortedStyles) {
    styleWeights[style] = Math.round((count / tracks.length) * 100) / 100;
  }

  bpms.sort((a, b) => a - b);
  const midIdx = Math.floor(bpms.length / 2);
  const medianBpm =
    bpms.length === 0
      ? 116
      : bpms.length % 2 === 1
        ? bpms[midIdx]
        : Math.round((bpms[midIdx - 1] + bpms[midIdx]) / 2);

  const minBpm = bpms.length > 0 ? Math.max(70, bpms[0] - 6) : 104;
  const maxBpm = bpms.length > 0 ? Math.min(180, bpms[bpms.length - 1] + 6) : 126;

  const topStyleLabels = dominantStyles.slice(0, 2).join(' · ');
  const summaryLabel = `${topStyleLabels} · ~${medianBpm} BPM`;

  return {
    dominantStyles,
    styleWeights,
    medianBpm,
    bpmRange: [minBpm, maxBpm],
    seedArtists: seedArtists.slice(0, 8),
    seedTitles: seedTitles.slice(0, 8),
    summaryLabel,
  };
}

/**
 * Genera consultas paginadas de YouTube para descubrir canciones similares al conjunto enviado
 * por el público, combinando artistas semilla y estilos con BPM coherente.
 */
export function buildCrowdSimilarityQueries(
  seedSource: ReadonlyArray<RockolaRequestEntry | Track>,
  page = 0,
): string[] {
  const profile = analyzeAudienceVibeProfile(seedSource);
  const queries: string[] = [];

  for (const artist of profile.seedArtists.slice(0, 3)) {
    queries.push(`${artist} top hits official music video`);
  }

  for (const style of profile.dominantStyles.slice(0, 2)) {
    const tempoCue =
      profile.medianBpm >= 126
        ? 'club party dance'
        : profile.medianBpm >= 112
          ? 'dance hits party'
          : 'chill groove hits';
    queries.push(`${style} ${tempoCue} official music video`);
  }

  if (queries.length === 0) {
    queries.push('party dance pop latino hits official music video');
  }

  const safePage = Number.isFinite(page) && page >= 0 ? Math.floor(page) : 0;
  const rotated: string[] = [];
  for (let i = 0; i < Math.min(3, queries.length); i += 1) {
    rotated.push(queries[(safePage + i) % queries.length]);
  }
  return rotated;
}

/**
 * Clasifica un BPM en una banda amigable para agrupar visualmente las similares del público.
 */
export function getBpmBandDescriptor(bpm: number): {
  key: string;
  label: string;
  min: number;
  max: number;
} {
  if (bpm < 96) return { key: 'chill', label: 'Suave (74–95 BPM)', min: 74, max: 95 };
  if (bpm < 112) return { key: 'groove', label: 'Groove (96–111 BPM)', min: 96, max: 111 };
  if (bpm < 126) return { key: 'dance', label: 'Bailable (112–125 BPM)', min: 112, max: 125 };
  return { key: 'club', label: 'Energía Alta (126+ BPM)', min: 126, max: 175 };
}

/**
 * Separa y organiza las canciones similares al conjunto enviado por el público
 * en bloques agradables por Estilo y Banda de BPM, ordenando internamente por fluidez de BPM.
 */
export function groupSimilarTracksByStyleAndBpm(
  candidates: Track[],
  vibeProfile: AudienceVibeProfile,
  excludeVideoIds: readonly string[] = [],
): SimilarStyleBpmCluster[] {
  const excluded = new Set(excludeVideoIds);
  const seen = new Set<string>();
  const buckets = new Map<string, SimilarStyleBpmCluster>();

  const NON_PARTY_TRACK_RE =
    /\b(backing track|drum beat|drum loop|metronome|click track|tutorial|lesson|karaoke version|instrumental only)\b/i;

  for (const rawTrack of candidates) {
    if (!rawTrack?.videoId || excluded.has(rawTrack.videoId) || seen.has(rawTrack.videoId)) {
      continue;
    }
    if (rawTrack.durationSec <= 0 || rawTrack.durationSec > 540) continue;
    if (NON_PARTY_TRACK_RE.test(`${rawTrack.title} ${rawTrack.artist}`)) continue;
    seen.add(rawTrack.videoId);

    const track = normalizeAudienceTrack(rawTrack);
    const band = getBpmBandDescriptor(track.bpm);
    const clusterId = `${track.style}::${band.key}`;

    let cluster = buckets.get(clusterId);
    if (!cluster) {
      cluster = {
        id: clusterId,
        style: track.style,
        bpmBandLabel: band.label,
        minBpm: band.min,
        maxBpm: band.max,
        tracks: [],
      };
      buckets.set(clusterId, cluster);
    }
    cluster.tracks.push(track);
  }

  // Ordenar tracks dentro de cada bloque por cercanía suave al BPM mediano del público
  for (const cluster of buckets.values()) {
    cluster.tracks.sort(
      (a, b) => Math.abs(a.bpm - vibeProfile.medianBpm) - Math.abs(b.bpm - vibeProfile.medianBpm),
    );
  }

  // Ordenar bloques dando prioridad a estilos presentes en el conjunto enviado y cercanía de BPM
  return Array.from(buckets.values()).sort((a, b) => {
    const weightA = vibeProfile.styleWeights[a.style] ?? 0;
    const weightB = vibeProfile.styleWeights[b.style] ?? 0;
    if (weightB !== weightA) return weightB - weightA;
    const midA = (a.minBpm + a.maxBpm) / 2;
    const midB = (b.minBpm + b.maxBpm) / 2;
    return Math.abs(midA - vibeProfile.medianBpm) - Math.abs(midB - vibeProfile.medianBpm);
  });
}

/**
 * Selector maestro del Modo Rockola para AutoMix:
 * 1) Mientras existan canciones solicitadas en `rockolaQueue`, SIEMPRE respeta el estricto orden
 *    solicitado (FIFO), ignorando únicamente canciones ya activas en Plato A/B.
 * 2) Cuando la cola solicitada se vacía, selecciona la canción más agradable para la audiencia
 *    del conjunto de similares, equilibrando:
 *    - Afinidad al estilo del conjunto enviado (con agrupación suave para evitar cambios bruscos).
 *    - Continuidad agradable de BPM respecto al tema actual y al tempo mediano del público.
 *    - Compatibilidad armónica Camelot.
 *    - Cero repeticiones en la sesión y enfriamiento de artista consecutivo.
 */
export function pickNextRockolaTrack(params: {
  rockolaQueue: RockolaRequestEntry[];
  rockolaHistory: RockolaRequestEntry[];
  similarPool: Track[];
  activeVideoIds: string[];
  sessionPlayedIds: string[];
  currentBpm?: number;
  currentStyle?: MusicStyle;
  currentCamelotKey?: Track['camelotKey'];
  currentArtist?: string;
  energyCurve?: EnergyCurveMode;
  noRepeatSession?: boolean;
}): {
  nextTrack: Track | null;
  consumedRequestId: string | null;
  remainingRockolaQueue: RockolaRequestEntry[];
  reason: 'requested_fifo' | 'crowd_similar' | 'empty';
  clusterLabel: string | null;
} {
  const activeSet = new Set(params.activeVideoIds);
  const noRepeat = params.noRepeatSession ?? true;
  const playedSet = new Set(noRepeat ? params.sessionPlayedIds : params.sessionPlayedIds.slice(-6));
  const currentArtistKey = params.currentArtist ? normalizeArtistKey(params.currentArtist) : '';

  // 1. Estricto orden FIFO de canciones solicitadas por el público
  const pendingIdx = params.rockolaQueue.findIndex(
    (entry) => entry.status === 'queued' && !activeSet.has(entry.track.videoId),
  );
  if (pendingIdx >= 0) {
    const chosen = params.rockolaQueue[pendingIdx];
    const remainingRockolaQueue = [
      ...params.rockolaQueue.slice(0, pendingIdx),
      ...params.rockolaQueue.slice(pendingIdx + 1),
    ];
    return {
      nextTrack: chosen.track,
      consumedRequestId: chosen.id,
      remainingRockolaQueue,
      reason: 'requested_fifo',
      clusterLabel: 'Pedido del público (orden solicitado)',
    };
  }

  // 2. Cola vacía -> canciones similares del conjunto enviado separadas por estilo, BPM y armonía
  const vibe = analyzeAudienceVibeProfile(params.rockolaHistory);
  const requestedVideoIds = new Set(params.rockolaHistory.map((r) => r.track.videoId));

  const validPool = params.similarPool
    .map(normalizeAudienceTrack)
    .filter((t) => t.durationSec > 0 && t.durationSec <= 540);

  let candidates = validPool.filter(
    (t) =>
      !activeSet.has(t.videoId) &&
      !playedSet.has(t.videoId) &&
      !requestedVideoIds.has(t.videoId),
  );

  // Si todo lo no solicitado ya sonó, permitir cualquier no-jugada del pool
  if (candidates.length === 0) {
    candidates = validPool.filter(
      (t) => !activeSet.has(t.videoId) && !playedSet.has(t.videoId),
    );
  }

  // Fallback extremo si se agotó el repertorio: tema más antiguo del pool no activo
  if (candidates.length === 0) {
    const nonActive = validPool.filter((t) => !activeSet.has(t.videoId));
    if (nonActive.length === 0) {
      return {
        nextTrack: null,
        consumedRequestId: null,
        remainingRockolaQueue: params.rockolaQueue,
        reason: 'empty',
        clusterLabel: null,
      };
    }
    const oldest = [...nonActive].sort(
      (a, b) =>
        params.sessionPlayedIds.lastIndexOf(a.videoId) -
        params.sessionPlayedIds.lastIndexOf(b.videoId),
    )[0];
    const band = getBpmBandDescriptor(oldest.bpm);
    return {
      nextTrack: oldest,
      consumedRequestId: null,
      remainingRockolaQueue: params.rockolaQueue,
      reason: 'crowd_similar',
      clusterLabel: `${oldest.style} · ${band.label}`,
    };
  }

  // Evitar repetir inmediatamente el mismo artista
  const diffArtist = currentArtistKey
    ? candidates.filter((t) => normalizeArtistKey(t.artist) !== currentArtistKey)
    : candidates;
  const poolToScore = diffArtist.length > 0 ? diffArtist : candidates;

  const refBpm = params.currentBpm && params.currentBpm > 0 ? params.currentBpm : vibe.medianBpm;
  const refStyle = params.currentStyle ?? vibe.dominantStyles[0];

  const scoreCandidate = (t: Track): number => {
    const styleWeight = vibe.styleWeights[t.style] ?? 0;
    const matchesCurrentStyle = refStyle && t.style === refStyle ? 1 : 0;
    // Afinidad al conjunto enviado + continuidad estilística suave (evita saltos bruscos de género)
    const styleScore = Math.min(100, styleWeight * 85 + matchesCurrentStyle * 28 + (styleWeight > 0 ? 15 : 0));

    // Continuidad agradable de BPM respecto al tema sonando y al BPM mediano del público
    const transitionBpmScore = computeEnergyFlowScore(refBpm, t.bpm, params.energyCurve ?? 'balanced');
    const crowdMedianDiff = Math.min(
      Math.abs(t.bpm - vibe.medianBpm),
      Math.abs(t.bpm * 2 - vibe.medianBpm),
      Math.abs(t.bpm * 0.5 - vibe.medianBpm),
    );
    const crowdBpmScore = Math.max(0, 100 - crowdMedianDiff * 3);
    const bpmScore = transitionBpmScore * 0.65 + crowdBpmScore * 0.35;

    // Armonía Camelot para transición musical agradable
    const harmonicScore = computeHarmonicScore(params.currentCamelotKey, t.camelotKey);

    return styleScore * 0.4 + bpmScore * 0.4 + harmonicScore * 0.2;
  };

  const best = [...poolToScore].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
  const band = getBpmBandDescriptor(best.bpm);

  return {
    nextTrack: best,
    consumedRequestId: null,
    remainingRockolaQueue: params.rockolaQueue,
    reason: 'crowd_similar',
    clusterLabel: `${best.style} · ${band.label}`,
  };
}

/**
 * Activa las solicitudes Karaoke del público en la cola de cantantes de la consola
 * ÚNICAMENTE cuando la consola pasa a Modo Karaoke (`karaokeActive === true`),
 * preservando el orden FIFO y evitando duplicados por ID determinista `aud-kar-<id>`.
 */
export function syncAudienceKaraokeIntoSingerQueue(
  currentSingerQueue: SingerQueueEntry[],
  audienceRequests: AudienceKaraokeRequest[],
  karaokeActive: boolean,
): { nextSingerQueue: SingerQueueEntry[]; newlyActivatedCount: number } {
  if (!karaokeActive || audienceRequests.length === 0) {
    return { nextSingerQueue: currentSingerQueue, newlyActivatedCount: 0 };
  }

  const existingIds = new Set(currentSingerQueue.map((entry) => entry.id));
  const additions: SingerQueueEntry[] = [];

  for (const req of audienceRequests) {
    if (req.status === 'done') continue;
    const singerEntryId = `aud-kar-${req.id}`;
    if (existingIds.has(singerEntryId)) continue;
    existingIds.add(singerEntryId);
    additions.push({
      id: singerEntryId,
      singerName: sanitizeSingerName(req.singerName),
      track: req.track,
      addedAt: req.requestedAt,
      status: 'waiting',
      isKaraokeTrack: isLikelyKaraokeTrack(req.track),
    });
  }

  if (additions.length === 0) {
    return { nextSingerQueue: currentSingerQueue, newlyActivatedCount: 0 };
  }

  return {
    nextSingerQueue: [...currentSingerQueue, ...additions],
    newlyActivatedCount: additions.length,
  };
}

/**
 * Construye la URL absoluta del Portal Interactivo del Público (`?audience=1&room=XXXX`)
 * para generar el código QR por demanda en la consola.
 */
export function buildAudiencePortalUrl(baseHref?: string, roomId?: string): string {
  try {
    const url = new URL(
      baseHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/'),
    );
    url.searchParams.delete('stage');
    url.searchParams.delete('remote');
    url.searchParams.delete('cast');
    url.searchParams.set('audience', '1');
    const validRoom = normalizeRoomId(roomId);
    if (validRoom) {
      url.searchParams.set('room', validRoom);
    }
    url.hash = '';
    return url.toString();
  } catch {
    const validRoom = normalizeRoomId(roomId);
    return validRoom ? `?audience=1&room=${validRoom}` : '?audience=1';
  }
}

/**
 * Determina si la cabina debe pre-cargar inmediatamente el siguiente pedido FIFO de la Rockola
 * en el plato en espera (standby) para que aparezca visible al instante y suene en la siguiente mezcla.
 */
export function shouldPreCueNextRockolaRequest(params: {
  rockolaQueue: RockolaRequestEntry[];
  activeDeckVideoId?: string | null;
  standbyDeckVideoId?: string | null;
  standbyDeckPlaying: boolean;
  currentPreCueRequestId?: string | null;
  isTransitioning: boolean;
}): RockolaRequestEntry | null {
  if (params.isTransitioning || params.standbyDeckPlaying || params.rockolaQueue.length === 0) {
    return null;
  }

  const nextEntry = params.rockolaQueue.find(
    (entry) => entry.track.videoId !== params.activeDeckVideoId,
  );
  if (!nextEntry) return null;

  if (
    params.standbyDeckVideoId === nextEntry.track.videoId &&
    params.currentPreCueRequestId === nextEntry.id
  ) {
    return null;
  }

  return nextEntry;
}

