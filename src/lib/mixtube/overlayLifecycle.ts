/**
 * @module mixtube/overlayLifecycle
 * @description Máquina de estados pura para el rótulo profesional (Lower-Third)
 * que entra con Fade-In suave, permanece visible 1 minuto exacto (60.000 ms)
 * y desaparece automáticamente con Fade-Out. Reutilizable con cualquier componente de título.
 */

import type { BroadcastOverlayState, DeckId, Track } from './types';

export const OVERLAY_ENTER_MS = 900;
export const OVERLAY_VISIBLE_MS = 60_000;
export const OVERLAY_EXIT_MS = 950;

/** Crea el estado inicial oculto del rótulo. */
export function createOverlayState(): BroadcastOverlayState {
  return {
    track: null,
    deck: 'A',
    phase: 'hidden',
    triggeredAtMs: 0,
    elapsedMs: 0,
    visibleDurationMs: OVERLAY_VISIBLE_MS,
    sourceLabel: '',
  };
}

/** Dispara la entrada animada del rótulo para una nueva pista al aire. */
export function triggerTrackOverlay(
  track: Track,
  deck: DeckId,
  nowMs: number,
  sourceLabel = '',
  visibleDurationMs = OVERLAY_VISIBLE_MS,
): BroadcastOverlayState {
  return {
    track,
    deck,
    phase: 'entering',
    triggeredAtMs: nowMs,
    elapsedMs: 0,
    visibleDurationMs,
    sourceLabel: sourceLabel || track.style,
  };
}

/**
 * Avanza la máquina de estados del rótulo según el reloj actual (`nowMs`).
 * Transiciones: `entering` -> `visible` (60s) -> `exiting` -> `hidden`.
 */
export function tickOverlayLifecycle(
  state: BroadcastOverlayState,
  nowMs: number,
): BroadcastOverlayState {
  if (!state.track || state.phase === 'hidden') {
    return state;
  }

  const elapsedMs = Math.max(0, nowMs - state.triggeredAtMs);
  const totalUntilExit = state.visibleDurationMs;
  const totalUntilHidden = state.visibleDurationMs + OVERLAY_EXIT_MS;

  if (elapsedMs < OVERLAY_ENTER_MS) {
    return { ...state, phase: 'entering', elapsedMs };
  }
  if (elapsedMs < totalUntilExit) {
    return { ...state, phase: 'visible', elapsedMs };
  }
  if (elapsedMs < totalUntilHidden) {
    return { ...state, phase: 'exiting', elapsedMs };
  }
  return { ...state, phase: 'hidden', elapsedMs };
}
