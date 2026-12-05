/**
 * @module mixtube/castManager
 * @description Motor puro y seguro para proyección TV / Cast (Samsung TV, Chromecast, HDMI, Smart View).
 *
 * Previene los dos fallos clásicos de `PresentationRequest` con Smart TVs (como Samsung Tizen):
 * 1) Cierre / caída de la pestaña por abrir 4 decodificadores YouTube simultáneos o usar Presentation API dentro de iframes.
 * 2) Pantalla negra en la TV cuando un televisor Samsung acepta una sesión DIAL/Cast pero no puede abrir
 *    una URL web autenticada (detectado mediante handshake `STAGE_RECEIVER_READY` con timeout automático).
 */

import { normalizeRoomId, isValidStageMessage, type StageSyncPayload } from './stageSync';

export interface CastEnvironmentInfo {
  isInIframe: boolean;
  isMobileOrTablet: boolean;
  hasPresentationApi: boolean;
  isAuthGatedPreviewHost: boolean;
  hostname: string;
}

export type CastRecommendedStrategy = 'tv_window_cast' | 'presentation_direct';

export type CastConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'black_screen_fallback'
  | 'blocked_iframe'
  | 'error';

export type CastHandshakeStatus = 'connecting' | 'connected' | 'black_screen_timeout';

export type PresentationWireMessage =
  | { type: 'STAGE_STATE'; payload: StageSyncPayload }
  | { type: 'STAGE_RECEIVER_READY'; roomId?: string; sentAt: number }
  | { type: 'STAGE_PING'; sentAt: number };

export const CAST_HANDSHAKE_TIMEOUT_MS = 5500;
export const MAX_PRESENTATION_MESSAGE_BYTES = 58_000;

/**
 * Construye la URL de Pantalla TV optimizada para Cast / Smart TV (`?stage=1&room=XXXX&cast=1`).
 * El flag `cast=1` activa el Modo Ligero TV (1 solo decodificador de video activo a la vez)
 * evitando sobrecarga de RAM/GPU que cierra navegadores en portátiles y tablets.
 */
export function buildCastSafeStageUrl(
  baseHref?: string,
  roomId?: string,
  castLightMode = true,
): string {
  try {
    const url = new URL(
      baseHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/'),
    );
    url.searchParams.delete('remote');
    url.searchParams.set('stage', '1');
    const validRoom = normalizeRoomId(roomId);
    if (validRoom) {
      url.searchParams.set('room', validRoom);
    }
    if (castLightMode) {
      url.searchParams.set('cast', '1');
    } else {
      url.searchParams.delete('cast');
    }
    url.hash = '';
    return url.toString();
  } catch {
    const validRoom = normalizeRoomId(roomId);
    const parts = ['stage=1'];
    if (validRoom) parts.push(`room=${validRoom}`);
    if (castLightMode) parts.push('cast=1');
    return `?${parts.join('&')}`;
  }
}

/**
 * Detecta si la Pantalla Secundaria TV se abrió en Modo Ligero (`?cast=1`).
 */
export function isCastLightModeFromUrl(search?: string): boolean {
  try {
    const raw = search ?? (typeof window !== 'undefined' ? window.location.search : '');
    const params = new URLSearchParams(raw);
    return params.get('cast') === '1';
  } catch {
    return false;
  }
}

/**
 * Detecta capacidades y restricciones del entorno actual sin lanzar excepciones.
 */
export function detectCastEnvironment(overrides?: Partial<CastEnvironmentInfo>): CastEnvironmentInfo {
  let isInIframe = false;
  let isMobileOrTablet = false;
  let hasPresentationApi = false;
  let hostname = '';

  if (typeof window !== 'undefined') {
    try {
      isInIframe = window.self !== window.top;
    } catch {
      isInIframe = true;
    }
    hasPresentationApi = 'PresentationRequest' in window;
    hostname = window.location.hostname || '';
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    isMobileOrTablet = /Android|iPhone|iPad|iPod|Tablet|Mobile|Silk/i.test(ua);
  }

  const resolvedHost = overrides?.hostname ?? hostname;
  const isAuthGatedPreviewHost =
    overrides?.isAuthGatedPreviewHost ??
    /(^|\.)ais-dev-.*\.run\.app$/i.test(resolvedHost);

  return {
    isInIframe: overrides?.isInIframe ?? isInIframe,
    isMobileOrTablet: overrides?.isMobileOrTablet ?? isMobileOrTablet,
    hasPresentationApi: overrides?.hasPresentationApi ?? hasPresentationApi,
    isAuthGatedPreviewHost,
    hostname: resolvedHost,
  };
}

/**
 * Decide la estrategia de proyección recomendada para evitar pantalla negra y cierres inesperados.
 * En iframes, dispositivos móviles/tablets o entornos con autenticación previa (como `ais-dev`),
 * la ventana dedicada TV + Transmitir pestaña / Smart View / HDMI es siempre la opción segura.
 */
export function getRecommendedCastStrategy(env: CastEnvironmentInfo): CastRecommendedStrategy {
  if (env.isInIframe || env.isMobileOrTablet || env.isAuthGatedPreviewHost || !env.hasPresentationApi) {
    return 'tv_window_cast';
  }
  return 'presentation_direct';
}

/**
 * Serializa un mensaje `PresentationWireMessage` respetando el límite seguro de bytes de Cast.
 * Si un snapshot con letras largas excede el límite, recorta las letras no esenciales en lugar de fallar.
 */
export function serializePresentationMessage(
  msg: PresentationWireMessage,
  maxBytes = MAX_PRESENTATION_MESSAGE_BYTES,
): string {
  const full = JSON.stringify(msg);
  if (full.length <= maxBytes) return full;

  if (msg.type === 'STAGE_STATE') {
    const compact: PresentationWireMessage = {
      type: 'STAGE_STATE',
      payload: {
        ...msg.payload,
        lyricsA: msg.payload.lyricsA
          ? { ...msg.payload.lyricsA, lines: msg.payload.lyricsA.lines.slice(0, 80) }
          : null,
        lyricsB: msg.payload.lyricsB
          ? { ...msg.payload.lyricsB, lines: msg.payload.lyricsB.lines.slice(0, 80) }
          : null,
      },
    };
    const compactStr = JSON.stringify(compact);
    if (compactStr.length <= maxBytes) return compactStr;

    const minimal: PresentationWireMessage = {
      type: 'STAGE_STATE',
      payload: {
        ...msg.payload,
        lyricsA: null,
        lyricsB: null,
      },
    };
    return JSON.stringify(minimal);
  }

  return full;
}

/**
 * Parsea y valida mensajes recibidos por `PresentationConnection` entre Cabina y Pantalla TV.
 */
export function parsePresentationMessage(raw: unknown): PresentationWireMessage | null {
  try {
    const data = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    if (!data || typeof data !== 'object') return null;
    const obj = data as Record<string, unknown>;
    if (obj.type === 'STAGE_RECEIVER_READY' && typeof obj.sentAt === 'number') {
      return {
        type: 'STAGE_RECEIVER_READY',
        roomId: typeof obj.roomId === 'string' ? obj.roomId : undefined,
        sentAt: obj.sentAt,
      };
    }
    if (obj.type === 'STAGE_PING' && typeof obj.sentAt === 'number') {
      return { type: 'STAGE_PING', sentAt: obj.sentAt };
    }
    if (obj.type === 'STAGE_STATE' && isValidStageMessage(obj)) {
      return obj as PresentationWireMessage;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Evalúa el estado del handshake anti-pantalla-negra tras iniciar una sesión Cast directa.
 * Si pasan > `timeoutMs` sin recibir `STAGE_RECEIVER_READY` desde la Pantalla TV,
 * significa que la TV (p. ej. Samsung Tizen/DIAL) quedó en pantalla negra y debe desconectarse con seguridad.
 */
export function evaluateCastHandshake(
  startedAt: number,
  receiverAckAt: number | null,
  now: number,
  timeoutMs = CAST_HANDSHAKE_TIMEOUT_MS,
): CastHandshakeStatus {
  if (receiverAckAt !== null && receiverAckAt >= startedAt) {
    return 'connected';
  }
  if (now - startedAt >= timeoutMs) {
    return 'black_screen_timeout';
  }
  return 'connecting';
}
