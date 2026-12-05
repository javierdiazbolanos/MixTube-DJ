/**
 * @module mixtube/tournamentEngine
 * @description Motor puro para el Modo Torneo Karaoke + Aplausómetro en vivo.
 *
 * Incluye calibración automática de ruido ambiente (1s) antes de medir la ovación (5s)
 * y una fórmula equilibrada (70% aplauso sostenido + 30% pico máximo) para que una
 * ovación real del público gane sobre un solo grito corto.
 */

import { sanitizeSingerName, type SingerQueueEntry } from './singerQueue';

export type TournamentPhase =
  | 'idle'
  | 'ready'
  | 'calibrating'
  | 'measuring'
  | 'result'
  | 'winner';

export interface TournamentContestant {
  id: string;
  name: string;
  songTitle: string;
  /** Puntuación final del aplausómetro (0..100) */
  score: number;
  /** Nivel pico neto registrado sobre el ruido ambiente (0..100) */
  peakPct: number;
  /** Promedio sostenido neto sobre el ruido ambiente (0..100) */
  sustainedPct: number;
  /** True si ya pasó por la medición de aplausos */
  measured: boolean;
  measuredAt: number | null;
}

export interface TournamentState {
  contestants: TournamentContestant[];
  activeContestantId: string | null;
  phase: TournamentPhase;
  /** Proyectar la gráfica del aplausómetro sobre el monitor y la Pantalla TV (?stage=1) */
  projectOnStage: boolean;
  /** Duración de la calibración inicial de ruido ambiente (ms) */
  calibrationMs: number;
  /** Duración de la ventana de medición de aplausos (ms) */
  measureDurationMs: number;
  phaseStartedAt: number;
  /** Nivel en vivo del micrófono / aplausos normalizado (0..100) */
  liveLevelPct: number;
  /** Nivel de ruido ambiente calibrado (0..100) */
  ambientFloorPct: number;
  /** Muestras recolectadas durante la calibración */
  calibrationSamples: number[];
  /** Muestras netas recolectadas durante la medición */
  measureSamples: number[];
  /** Pico neto actual durante la medición */
  currentPeakPct: number;
  /** ID del ganador coronado (si phase === 'winner') */
  winnerId: string | null;
}

export interface TournamentStageSnapshot {
  visible: boolean;
  phase: TournamentPhase;
  activeContestantId: string | null;
  activeContestantName: string;
  activeSongTitle: string;
  liveLevelPct: number;
  ambientFloorPct: number;
  remainingSec: number;
  progressPct: number;
  winnerId: string | null;
  winnerName: string | null;
  /** Participantes ya ordenados de mayor a menor puntuación para la gráfica en vivo */
  ranked: Array<{
    id: string;
    name: string;
    songTitle: string;
    score: number;
    measured: boolean;
    isActive: boolean;
    rank: number;
  }>;
}

export const DEFAULT_CALIBRATION_MS = 1_200;
export const DEFAULT_MEASURE_DURATION_MS = 5_000;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createTournamentState(
  calibrationMs = DEFAULT_CALIBRATION_MS,
  measureDurationMs = DEFAULT_MEASURE_DURATION_MS,
): TournamentState {
  return {
    contestants: [],
    activeContestantId: null,
    phase: 'idle',
    projectOnStage: true,
    calibrationMs,
    measureDurationMs,
    phaseStartedAt: 0,
    liveLevelPct: 0,
    ambientFloorPct: 0,
    calibrationSamples: [],
    measureSamples: [],
    currentPeakPct: 0,
    winnerId: null,
  };
}

/**
 * Sincroniza automáticamente cantantes de la cola de Karaoke hacia el torneo sin duplicar
 * ni perder los puntajes que ya se hayan medido.
 */
export function syncContestantsFromSingers(
  state: TournamentState,
  singerQueue: SingerQueueEntry[],
): TournamentState {
  if (singerQueue.length === 0) return state;

  const existingById = new Map(state.contestants.map((c) => [c.id, c]));
  const existingByKey = new Map(
    state.contestants.map((c) => [`${c.name.toLowerCase()}::${c.songTitle.toLowerCase()}`, c]),
  );

  let changed = false;
  const nextList = [...state.contestants];

  for (const entry of singerQueue) {
    const cleanName = sanitizeSingerName(entry.singerName);
    const key = `${cleanName.toLowerCase()}::${entry.track.title.toLowerCase()}`;
    if (existingById.has(entry.id) || existingByKey.has(key)) {
      continue;
    }
    const contestant: TournamentContestant = {
      id: entry.id,
      name: cleanName,
      songTitle: entry.track.title,
      score: 0,
      peakPct: 0,
      sustainedPct: 0,
      measured: false,
      measuredAt: null,
    };
    nextList.push(contestant);
    existingById.set(contestant.id, contestant);
    existingByKey.set(key, contestant);
    changed = true;
  }

  if (!changed) return state;

  const activeContestantId = state.activeContestantId ?? nextList[0]?.id ?? null;
  const phase: TournamentPhase =
    state.phase === 'idle' && activeContestantId ? 'ready' : state.phase;

  return {
    ...state,
    contestants: nextList,
    activeContestantId,
    phase,
  };
}

/**
 * Agrega manualmente un participante al torneo (útil si cantó antes o se apunta al momento).
 */
export function addManualContestant(
  state: TournamentState,
  name: string,
  songTitle = 'Participación en vivo',
  id?: string,
): TournamentState {
  const cleanName = sanitizeSingerName(name);
  const contestant: TournamentContestant = {
    id: id ?? `trn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    songTitle: songTitle.trim() || 'Participación en vivo',
    score: 0,
    peakPct: 0,
    sustainedPct: 0,
    measured: false,
    measuredAt: null,
  };

  const contestants = [...state.contestants, contestant];
  return {
    ...state,
    contestants,
    activeContestantId: state.activeContestantId ?? contestant.id,
    phase: state.phase === 'idle' ? 'ready' : state.phase,
    winnerId: null,
  };
}

export function removeContestant(state: TournamentState, id: string): TournamentState {
  const contestants = state.contestants.filter((c) => c.id !== id);
  const removedWasActive = state.activeContestantId === id;
  const nextActive = removedWasActive ? contestants[0]?.id ?? null : state.activeContestantId;
  return {
    ...state,
    contestants,
    activeContestantId: nextActive,
    phase: contestants.length === 0 ? 'idle' : removedWasActive ? 'ready' : state.phase,
    winnerId: state.winnerId === id ? null : state.winnerId,
  };
}

export function selectContestant(state: TournamentState, id: string): TournamentState {
  if (!state.contestants.some((c) => c.id === id)) return state;
  return {
    ...state,
    activeContestantId: id,
    phase: 'ready',
    liveLevelPct: 0,
    calibrationSamples: [],
    measureSamples: [],
    currentPeakPct: 0,
    winnerId: null,
  };
}

/**
 * Avanza al siguiente cantante en el torneo (prioriza quienes aún no han sido medidos,
 * y si todos ya fueron medidos cicla limpiamente al siguiente en la lista).
 */
export function advanceToNextContestant(state: TournamentState): TournamentState {
  if (state.contestants.length === 0) return state;

  const currentIdx = state.contestants.findIndex((c) => c.id === state.activeContestantId);

  // Buscar el primer cantante sin medir después del actual
  for (let offset = 1; offset <= state.contestants.length; offset += 1) {
    const candidate = state.contestants[(Math.max(-1, currentIdx) + offset) % state.contestants.length];
    if (!candidate.measured) {
      return selectContestant(state, candidate.id);
    }
  }

  // Si todos fueron medidos, avanzar cíclicamente
  const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % state.contestants.length;
  return selectContestant(state, state.contestants[nextIdx].id);
}

/**
 * Inicia la medición de aplausos para el cantante activo:
 * primero calibra el ruido ambiente (1.2s) y luego pasa automáticamente a medir aplausos (5s).
 */
export function beginApplauseMeasure(
  state: TournamentState,
  now: number,
  skipCalibration = false,
): TournamentState {
  const targetId = state.activeContestantId ?? state.contestants[0]?.id ?? null;
  if (!targetId) return state;

  return {
    ...state,
    activeContestantId: targetId,
    phase: skipCalibration ? 'measuring' : 'calibrating',
    phaseStartedAt: now,
    liveLevelPct: 0,
    ambientFloorPct: skipCalibration ? 8 : 0,
    calibrationSamples: [],
    measureSamples: [],
    currentPeakPct: 0,
    winnerId: null,
  };
}

/**
 * Calcula la puntuación final del aplausómetro (0..100) combinando:
 * - 70% energía sostenida sobre el ruido ambiente
 * - 30% pico máximo sobre el ruido ambiente
 */
export function computeApplauseScore(
  netSamples: number[],
  peakNetPct: number,
): { score: number; sustainedPct: number; peakPct: number } {
  if (netSamples.length === 0) {
    const safePeak = clamp(Math.round(peakNetPct), 0, 100);
    return {
      score: Math.round(safePeak * 0.3),
      sustainedPct: 0,
      peakPct: safePeak,
    };
  }

  // Usar el 75% superior de las muestras para ignorar silencios al inicio/final de la ventana
  const sorted = [...netSamples].sort((a, b) => b - a);
  const topCount = Math.max(1, Math.ceil(sorted.length * 0.75));
  const sustainedAvg =
    sorted.slice(0, topCount).reduce((acc, v) => acc + v, 0) / topCount;

  const sustainedPct = clamp(Math.round(sustainedAvg), 0, 100);
  const peakPct = clamp(Math.round(peakNetPct), 0, 100);
  const score = clamp(Math.round(sustainedPct * 0.7 + peakPct * 0.3), 0, 100);

  return { score, sustainedPct, peakPct };
}

/**
 * Normaliza una muestra cruda de micrófono (0..100) restando el piso de ruido ambiente
 * y escalando el rango útil a 0..100.
 */
export function normalizeApplauseAboveAmbient(
  rawLevelPct: number,
  ambientFloorPct: number,
): number {
  const safeRaw = clamp(rawLevelPct, 0, 100);
  const safeFloor = clamp(ambientFloorPct, 0, 65);
  const above = Math.max(0, safeRaw - safeFloor);
  const headroom = Math.max(25, 100 - safeFloor);
  // Curva ligeramente exponencial para que ovaciones fuertes se sientan contundentes
  const normalized = (above / headroom) * 108;
  return clamp(Math.round(normalized), 0, 100);
}

/**
 * Procesa un frame de nivel de sonido durante `'calibrating'` o `'measuring'`.
 * Al concluir la calibración pasa automáticamente a `'measuring'`;
 * al concluir la medición guarda el puntaje y pasa automáticamente a `'result'`.
 */
export function sampleApplauseFrame(
  state: TournamentState,
  rawLevelPct: number,
  now: number,
): TournamentState {
  const safeRaw = clamp(rawLevelPct, 0, 100);

  if (state.phase === 'calibrating') {
    const samples = [...state.calibrationSamples, safeRaw];
    const elapsed = now - state.phaseStartedAt;
    if (elapsed >= state.calibrationMs) {
      const avgFloor =
        samples.length > 0
          ? samples.reduce((acc, v) => acc + v, 0) / samples.length
          : 0;
      // Limitar piso ambiente al 45% para que en ambientes ruidosos siga respondiendo
      const ambientFloorPct = clamp(Math.round(avgFloor * 0.85), 0, 45);
      return {
        ...state,
        phase: 'measuring',
        phaseStartedAt: now,
        ambientFloorPct,
        calibrationSamples: samples,
        measureSamples: [],
        currentPeakPct: 0,
        liveLevelPct: 0,
      };
    }
    return {
      ...state,
      liveLevelPct: Math.round(safeRaw * 0.5),
      calibrationSamples: samples,
    };
  }

  if (state.phase === 'measuring') {
    const netPct = normalizeApplauseAboveAmbient(safeRaw, state.ambientFloorPct);
    const measureSamples = [...state.measureSamples, netPct];
    const currentPeakPct = Math.max(state.currentPeakPct, netPct);
    const elapsed = now - state.phaseStartedAt;

    // Actualizar puntuación preliminar en vivo para que la barra del cantante suba en tiempo real
    const liveCalc = computeApplauseScore(measureSamples, currentPeakPct);
    const liveContestants = state.contestants.map((c) =>
      c.id === state.activeContestantId
        ? {
            ...c,
            score: liveCalc.score,
            peakPct: liveCalc.peakPct,
            sustainedPct: liveCalc.sustainedPct,
          }
        : c,
    );

    if (elapsed >= state.measureDurationMs) {
      return finishApplauseMeasure(
        {
          ...state,
          contestants: liveContestants,
          measureSamples,
          currentPeakPct,
          liveLevelPct: netPct,
        },
        now,
      );
    }

    return {
      ...state,
      contestants: liveContestants,
      measureSamples,
      currentPeakPct,
      liveLevelPct: netPct,
    };
  }

  return state;
}

/**
 * Finaliza la medición actual y consolida el puntaje del cantante activo.
 */
export function finishApplauseMeasure(
  state: TournamentState,
  now: number,
): TournamentState {
  if (!state.activeContestantId) {
    return { ...state, phase: 'idle', liveLevelPct: 0 };
  }

  const { score, sustainedPct, peakPct } = computeApplauseScore(
    state.measureSamples,
    state.currentPeakPct,
  );

  const contestants = state.contestants.map((c) =>
    c.id === state.activeContestantId
      ? {
          ...c,
          score,
          sustainedPct,
          peakPct,
          measured: true,
          measuredAt: now,
        }
      : c,
  );

  return {
    ...state,
    contestants,
    phase: 'result',
    phaseStartedAt: now,
    liveLevelPct: score,
  };
}

/**
 * Permite fijar manualmente un puntaje de aplausos (respaldo si no hay micrófono disponible).
 */
export function setManualApplauseScore(
  state: TournamentState,
  contestantId: string,
  score: number,
  now: number,
): TournamentState {
  const safeScore = clamp(Math.round(score), 0, 100);
  const contestants = state.contestants.map((c) =>
    c.id === contestantId
      ? {
          ...c,
          score: safeScore,
          sustainedPct: safeScore,
          peakPct: safeScore,
          measured: true,
          measuredAt: now,
        }
      : c,
  );
  return {
    ...state,
    contestants,
    activeContestantId: contestantId,
    phase: 'result',
    phaseStartedAt: now,
    liveLevelPct: safeScore,
  };
}

/**
 * Devuelve los participantes ordenados por puntuación (empates resueltos por pico máximo).
 */
export function rankContestants(
  contestants: TournamentContestant[],
): Array<TournamentContestant & { rank: number }> {
  const sorted = [...contestants].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.peakPct !== a.peakPct) return b.peakPct - a.peakPct;
    if (a.measured !== b.measured) return a.measured ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return sorted.map((c, idx) => ({
    ...c,
    rank: idx + 1,
  }));
}

/**
 * Corona oficialmente al líder del Aplausómetro como ganador del torneo.
 */
export function crownTournamentWinner(
  state: TournamentState,
  now: number,
): TournamentState {
  const ranked = rankContestants(state.contestants);
  const leader = ranked[0];
  if (!leader) return state;

  return {
    ...state,
    phase: 'winner',
    phaseStartedAt: now,
    winnerId: leader.id,
    activeContestantId: leader.id,
    liveLevelPct: leader.score,
  };
}

export function resetTournamentScores(state: TournamentState): TournamentState {
  const contestants = state.contestants.map((c) => ({
    ...c,
    score: 0,
    peakPct: 0,
    sustainedPct: 0,
    measured: false,
    measuredAt: null,
  }));
  return {
    ...state,
    contestants,
    activeContestantId: contestants[0]?.id ?? null,
    phase: contestants.length > 0 ? 'ready' : 'idle',
    liveLevelPct: 0,
    ambientFloorPct: 0,
    calibrationSamples: [],
    measureSamples: [],
    currentPeakPct: 0,
    winnerId: null,
  };
}

/**
 * Construye un snapshot ligero para proyectar el Aplausómetro y la gráfica de barras
 * en tiempo real sobre el Monitor Principal y la Pantalla TV (`?stage=1`).
 */
export function buildTournamentStageSnapshot(
  state: TournamentState,
  now: number,
): TournamentStageSnapshot | null {
  if (!state.projectOnStage || state.phase === 'idle' || state.contestants.length === 0) {
    return null;
  }

  const active =
    state.contestants.find((c) => c.id === state.activeContestantId) ??
    state.contestants[0];

  const ranked = rankContestants(state.contestants).map((c) => ({
    id: c.id,
    name: c.name,
    songTitle: c.songTitle,
    score: c.score,
    measured: c.measured,
    isActive: c.id === active?.id,
    rank: c.rank,
  }));

  let remainingSec = 0;
  let progressPct = 0;

  if (state.phase === 'calibrating') {
    const elapsed = Math.max(0, now - state.phaseStartedAt);
    remainingSec = Math.max(0, Math.ceil((state.calibrationMs - elapsed) / 1000));
    progressPct = clamp(Math.round((elapsed / Math.max(1, state.calibrationMs)) * 100), 0, 100);
  } else if (state.phase === 'measuring') {
    const elapsed = Math.max(0, now - state.phaseStartedAt);
    remainingSec = Math.max(0, Math.ceil((state.measureDurationMs - elapsed) / 1000));
    progressPct = clamp(
      Math.round((elapsed / Math.max(1, state.measureDurationMs)) * 100),
      0,
      100,
    );
  } else if (state.phase === 'result' || state.phase === 'winner') {
    progressPct = 100;
  }

  const winner = state.winnerId
    ? state.contestants.find((c) => c.id === state.winnerId) ?? ranked[0] ?? null
    : null;

  return {
    visible: true,
    phase: state.phase,
    activeContestantId: active?.id ?? null,
    activeContestantName: active?.name ?? '',
    activeSongTitle: active?.songTitle ?? '',
    liveLevelPct: state.liveLevelPct,
    ambientFloorPct: state.ambientFloorPct,
    remainingSec,
    progressPct,
    winnerId: winner?.id ?? null,
    winnerName: winner?.name ?? null,
    ranked,
  };
}
