/**
 * @module mixtube/stageSync
 * @description Sincronización en tiempo real entre la Cabina del DJ, la Pantalla Secundaria (TV / Proyector)
 * y el Control Remoto para Tablet / Smartphone mediante:
 * 1) Canal en vivo por servidor (SSE + REST con código de sala `room=XXXX`) que funciona incluso entre
 *    iframes aislados (Storage Partitioning), ventanas separadas y dispositivos distintos (Tablet -> TV/PC).
 * 2) `BroadcastChannel` + `localStorage` como acelerador instantáneo en la misma sesión de navegador.
 */

import type { BroadcastOverlayState, DeckState, Track, VideoTransitionMode } from './types';
import type { TrackLyricsPayload } from './karaokeEngine';
import type { SingerAnnouncementState } from './singerQueue';
import type { TournamentStageSnapshot } from './tournamentEngine';
import type { DjEffectId, VideoFxVisualState } from '../../utils/scratchPhysics';
import type { ScratchWaxPreset } from '../../utils/scratchDsp';

export const STAGE_BROADCAST_CHANNEL = 'mixtube-dj-stage-v1';
export const STAGE_STORAGE_SNAPSHOT_KEY = 'mixtube-dj-stage-snapshot-v1';
export const STAGE_ROOM_STORAGE_KEY = 'mixtube-dj-room-id-v1';
export const DEFAULT_AUTO_ROOM_ID = 'AUTO';

const ROOM_ID_RE = /^[A-Z0-9]{4,12}$/;
const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export interface SyncedDeckSnapshot {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  hideEndScreen: boolean;
}

export interface StageSyncPayload {
  roomId?: string;
  deckA: SyncedDeckSnapshot;
  deckB: SyncedDeckSnapshot;
  crossfader: number;
  transitionMode: VideoTransitionMode;
  videoFx: VideoFxVisualState;
  overlay: BroadcastOverlayState;
  titlesEnabled: boolean;
  karaokeEnabled: boolean;
  lyricsA: TrackLyricsPayload | null;
  lyricsB: TrackLyricsPayload | null;
  karaokeSyncOffset: number;
  karaokeSize: 'normal' | 'large';
  singerAnnouncement: SingerAnnouncementState;
  showTvVisualizer: boolean;
  micLevelPct: number;
  /** Campos adicionales de estado en vivo para el Control Remoto (Tablet / Smartphone) */
  autoMixEnabled?: boolean;
  autoMixStyle?: string;
  waitingSingersCount?: number;
  activeFx?: DjEffectId | null;
  micActive?: boolean;
  masterVolume?: number;
  scratchWaxPreset?: ScratchWaxPreset;
  /** Nombre del cantante actualmente en escena para la cinta discreta "Cantando ▸ Nombre" en TV */
  activeSingerName?: string | null;
  /** Gráfica en vivo del Torneo Karaoke / Aplausómetro proyectada sobre la TV */
  tournament?: TournamentStageSnapshot | null;
  /** Código QR interactivo proyectado por demanda en el escenario y TV secundaria */
  audienceQrOverlay?: {
    visible: boolean;
    roomId: string;
    rockolaCount: number;
    karaokeCount: number;
  } | null;
  sentAt: number;
}

export type StageChannelMessage =
  | { type: 'STAGE_STATE'; payload: StageSyncPayload }
  | { type: 'STAGE_REQUEST_SYNC'; sentAt: number }
  | { type: 'STAGE_PONG'; sentAt: number };

export type StageRemoteCommand =
  | { type: 'toggle_play'; deck: 'A' | 'B' }
  | { type: 'set_crossfader'; value: number }
  | { type: 'auto_transition'; targetDeck?: 'A' | 'B' }
  | { type: 'toggle_automix' }
  | { type: 'mix_next_now' }
  | { type: 'trigger_fx'; fx: DjEffectId }
  | { type: 'toggle_karaoke' }
  | { type: 'toggle_titles' }
  | { type: 'toggle_visualizer' }
  | { type: 'set_transition_mode'; mode: VideoTransitionMode }
  | { type: 'launch_next_singer' }
  | { type: 'set_master_volume'; value: number }
  | { type: 'set_scratch_wax'; preset: ScratchWaxPreset };

const VALID_FX_IDS = new Set<string>([
  'super_scratch',
  'riser_drop',
  'brake',
  'siren',
  'strobe_echo',
  'space_filter',
]);
const VALID_TRANSITION_MODES = new Set<string>(['dissolve', 'wipe', 'zoom', 'cut']);
const VALID_WAX_PRESETS = new Set<string>(['ahh', 'fresh', 'beat']);

/**
 * Valida y normaliza un código de sala (`4-12` caracteres alfanuméricos en mayúsculas).
 */
export function normalizeRoomId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!ROOM_ID_RE.test(cleaned)) return null;
  return cleaned;
}

/**
 * Genera un código de sala corto y fácil de leer en TV/Tablet (sin caracteres ambiguos como 0/O/1/I).
 */
export function generateRoomCode(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    out += ROOM_ALPHABET[idx];
  }
  return out;
}

/**
 * Lee el parámetro `?room=` de la URL actual (si es válido).
 */
export function readRoomIdFromUrl(search?: string): string | null {
  try {
    const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
    const params = new URLSearchParams(raw);
    return normalizeRoomId(params.get('room'));
  } catch {
    return null;
  }
}

/**
 * Obtiene o crea el código de sala persistente para la sesión actual de la cabina DJ.
 */
export function getOrCreateSessionRoomId(): string {
  const fromUrl = readRoomIdFromUrl();
  if (fromUrl) return fromUrl;
  try {
    const existing = normalizeRoomId(sessionStorage.getItem(STAGE_ROOM_STORAGE_KEY));
    if (existing) return existing;
    const fresh = generateRoomCode(4);
    sessionStorage.setItem(STAGE_ROOM_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateRoomCode(4);
  }
}

/**
 * Construye un snapshot compacto listo para enviarse por servidor SSE y `BroadcastChannel`.
 */
export function buildSyncedDeckSnapshot(
  deck: DeckState,
  hideEndScreen: boolean,
): SyncedDeckSnapshot {
  return {
    track: deck.track,
    isPlaying: deck.isPlaying,
    currentTime: deck.currentTime,
    duration: deck.duration,
    playbackRate: deck.playbackRate,
    hideEndScreen,
  };
}

/**
 * Extrapola con suavidad el tiempo actual de reproducción en la Pantalla TV entre paquetes de sincronización
 * para que las letras de karaoke barran a 60fps sin saltos.
 */
export function computeExtrapolatedTimeSec(
  deck: Pick<SyncedDeckSnapshot, 'currentTime' | 'duration' | 'isPlaying' | 'playbackRate'>,
  sentAt: number,
  now: number,
): number {
  if (!deck.isPlaying) return deck.currentTime;
  const elapsedSec = Math.max(0, Math.min(4, (now - sentAt) / 1000));
  const next = deck.currentTime + elapsedSec * Math.max(0.5, Math.min(1.5, deck.playbackRate || 1));
  return deck.duration > 0 ? Math.min(deck.duration, next) : next;
}

/**
 * Valida estructuralmente un mensaje recibido desde `BroadcastChannel` o servidor SSE.
 */
export function isValidStageMessage(data: unknown): data is StageChannelMessage {
  if (!data || typeof data !== 'object') return false;
  const msg = data as Record<string, unknown>;
  if (msg.type === 'STAGE_REQUEST_SYNC' || msg.type === 'STAGE_PONG') {
    return typeof msg.sentAt === 'number';
  }
  if (msg.type === 'STAGE_STATE') {
    const p = msg.payload as Record<string, unknown> | undefined;
    return Boolean(
      p &&
        typeof p === 'object' &&
        typeof p.crossfader === 'number' &&
        typeof p.sentAt === 'number' &&
        p.deckA &&
        p.deckB,
    );
  }
  return false;
}

/**
 * Valida un comando remoto enviado desde una Tablet o Smartphone hacia la cabina DJ.
 */
export function isValidRemoteCommand(data: unknown): data is StageRemoteCommand {
  if (!data || typeof data !== 'object') return false;
  const cmd = data as Record<string, unknown>;
  switch (cmd.type) {
    case 'toggle_play':
      return cmd.deck === 'A' || cmd.deck === 'B';
    case 'set_crossfader':
      return typeof cmd.value === 'number' && Number.isFinite(cmd.value) && cmd.value >= 0 && cmd.value <= 1;
    case 'auto_transition':
      return cmd.targetDeck === undefined || cmd.targetDeck === 'A' || cmd.targetDeck === 'B';
    case 'toggle_automix':
    case 'mix_next_now':
    case 'toggle_karaoke':
    case 'toggle_titles':
    case 'toggle_visualizer':
    case 'launch_next_singer':
      return true;
    case 'trigger_fx':
      return typeof cmd.fx === 'string' && VALID_FX_IDS.has(cmd.fx);
    case 'set_transition_mode':
      return typeof cmd.mode === 'string' && VALID_TRANSITION_MODES.has(cmd.mode);
    case 'set_master_volume':
      return typeof cmd.value === 'number' && Number.isFinite(cmd.value) && cmd.value >= 0 && cmd.value <= 1;
    case 'set_scratch_wax':
      return typeof cmd.preset === 'string' && VALID_WAX_PRESETS.has(cmd.preset);
    default:
      return false;
  }
}

/**
 * Guarda el último snapshot en localStorage para que una Pantalla TV recién abierta
 * se hidrate al instante incluso antes del siguiente tick.
 */
export function persistStageSnapshot(payload: StageSyncPayload): void {
  try {
    localStorage.setItem(STAGE_STORAGE_SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignorar errores de cuota o modo privado
  }
}

/**
 * Lee el último snapshot guardado en localStorage al arrancar la Pantalla TV.
 */
export function readPersistedStageSnapshot(): StageSyncPayload | null {
  try {
    const raw = localStorage.getItem(STAGE_STORAGE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (isValidStageMessage({ type: 'STAGE_STATE', payload: parsed })) {
      return parsed as StageSyncPayload;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Construye la URL absoluta o relativa de la Pantalla Secundaria para TV / Proyector (`?stage=1`).
 * Si se indica `roomId`, añade `&room=XXXX` para sincronizar en vivo por servidor entre dispositivos e iframes.
 */
export function buildSecondaryStageUrl(baseHref?: string, roomId?: string): string {
  try {
    const url = new URL(baseHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/'));
    url.searchParams.delete('remote');
    url.searchParams.set('stage', '1');
    const validRoom = normalizeRoomId(roomId);
    if (validRoom) {
      url.searchParams.set('room', validRoom);
    }
    url.hash = '';
    return url.toString();
  } catch {
    const validRoom = normalizeRoomId(roomId);
    return validRoom ? `?stage=1&room=${validRoom}` : '?stage=1';
  }
}

/**
 * Construye la URL del Control Remoto para Tablet / Smartphone (`?remote=1&room=XXXX`).
 */
export function buildRemoteControlUrl(baseHref?: string, roomId?: string): string {
  try {
    const url = new URL(baseHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/'));
    url.searchParams.delete('stage');
    url.searchParams.set('remote', '1');
    const validRoom = normalizeRoomId(roomId);
    if (validRoom) {
      url.searchParams.set('room', validRoom);
    }
    url.hash = '';
    return url.toString();
  } catch {
    const validRoom = normalizeRoomId(roomId);
    return validRoom ? `?remote=1&room=${validRoom}` : '?remote=1';
  }
}
