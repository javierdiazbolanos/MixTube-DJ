/**
 * @module mixtube/harmonicEngine
 * @description Motor ligero de mezcla armónica (rueda Camelot) y progresión de energía
 * para Auto-DJ sin consumo de GPU. Permite ordenar transiciones musicalmente coherentes.
 */

import type { CamelotKey, EnergyCurveMode } from './types';

const CAMELOT_KEYS: CamelotKey[] = [
  '1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A', '11A', '12A',
  '1B', '2B', '3B', '4B', '5B', '6B', '7B', '8B', '9B', '10B', '11B', '12B',
];

function parseCamelot(key: CamelotKey): { num: number; mode: 'A' | 'B' } {
  const mode = key.endsWith('B') ? 'B' : 'A';
  const num = Number.parseInt(key.slice(0, -1), 10);
  return { num, mode };
}

/**
 * Determina si dos tonalidades Camelot son armónicamente compatibles según las reglas
 * estándar de DJ profesional (misma clave, ±1 paso en la rueda o relativo mayor/menor).
 *
 * @param a Tonalidad Camelot del tema actual (p. ej. "8A").
 * @param b Tonalidad Camelot del tema candidato (p. ej. "9A" o "8B").
 * @returns `true` si la transición no generará disonancia armónica.
 */
export function areCamelotKeysCompatible(
  a?: CamelotKey,
  b?: CamelotKey,
): boolean {
  if (!a || !b) return true;
  const pa = parseCamelot(a);
  const pb = parseCamelot(b);

  // Misma tonalidad exacta
  if (pa.num === pb.num && pa.mode === pb.mode) return true;
  // Relativo mayor/menor (p. ej. 8A <-> 8B)
  if (pa.num === pb.num && pa.mode !== pb.mode) return true;
  // Paso adyacente en el círculo de quintas (p. ej. 12A <-> 1A)
  if (pa.mode === pb.mode) {
    const diff = Math.abs(pa.num - pb.num);
    return diff === 1 || diff === 11;
  }
  return false;
}

/**
 * Puntúa la compatibilidad armónica entre dos pistas en una escala de 0 a 100.
 * - 100: misma tonalidad o relativo mayor/menor exacto.
 * - 90: ±1 paso en la rueda Camelot (subida/bajada suave de energía).
 * - 75: +2 pasos (cambio de energía "Energy Boost" clásico de club).
 * - 35..55: tonalidades más distantes.
 */
export function computeHarmonicScore(a?: CamelotKey, b?: CamelotKey): number {
  if (!a || !b) return 70;
  const pa = parseCamelot(a);
  const pb = parseCamelot(b);

  const rawDiff = Math.abs(pa.num - pb.num);
  const wheelDist = Math.min(rawDiff, 12 - rawDiff);

  if (wheelDist === 0 && pa.mode === pb.mode) return 100;
  if (wheelDist === 0 && pa.mode !== pb.mode) return 96;
  if (wheelDist === 1 && pa.mode === pb.mode) return 90;
  if (wheelDist === 2 && pa.mode === pb.mode) return 76;
  if (wheelDist === 1 && pa.mode !== pb.mode) return 68;
  return Math.max(25, 65 - wheelDist * 8);
}

/**
 * Genera una clave Camelot determinista a partir de un identificador cuando el origen
 * externo (p. ej. YouTube) no provee metadatos de tonalidad.
 */
export function estimateCamelotKey(seed: string): CamelotKey {
  let hash = 7;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 33 + seed.charCodeAt(i)) % 997;
  }
  return CAMELOT_KEYS[hash % CAMELOT_KEYS.length];
}

/**
 * Puntúa qué tan bien encaja el BPM de una pista candidata respecto a la pista actual
 * y a la curva de energía elegida para el evento (0..100).
 *
 * @param currentBpm BPM actual del plato al aire.
 * @param candidateBpm BPM del tema candidato.
 * @param energyCurve Curva de energía configurada (`balanced`, `build_up`, `peak`, `chill`).
 */
export function computeEnergyFlowScore(
  currentBpm: number,
  candidateBpm: number,
  energyCurve: EnergyCurveMode = 'balanced',
): number {
  if (currentBpm <= 0 || candidateBpm <= 0) return 50;

  // Considerar relaciones de medio tiempo y doble tiempo (ej. 70 BPM <-> 140 BPM)
  const effectiveCandidates = [candidateBpm, candidateBpm * 2, candidateBpm * 0.5];
  let bestBpm = candidateBpm;
  let minDiff = Infinity;
  for (const c of effectiveCandidates) {
    const d = Math.abs(c - currentBpm);
    if (d < minDiff) {
      minDiff = d;
      bestBpm = c;
    }
  }

  const baseProximity = Math.max(0, 100 - minDiff * 3.8);

  if (energyCurve === 'build_up') {
    // Premia incrementos suaves de +1 a +7 BPM para levantar la pista progresivamente
    const delta = bestBpm - currentBpm;
    if (delta >= 1 && delta <= 7) return Math.min(100, baseProximity + 18);
    if (delta >= 0 && delta <= 12) return Math.min(100, baseProximity + 8);
    return Math.max(10, baseProximity - 14);
  }

  if (energyCurve === 'peak') {
    // Premia temas enérgicos entre 122 y 136 BPM
    const peakBonus = candidateBpm >= 122 && candidateBpm <= 136 ? 20 : candidateBpm >= 115 ? 8 : -16;
    return Math.max(0, Math.min(100, Math.round(baseProximity + peakBonus)));
  }

  if (energyCurve === 'chill') {
    // Premia ritmos relajados entre 85 y 112 BPM o bajadas suaves de tempo
    const chillBonus = candidateBpm <= 112 ? 22 : candidateBpm <= 120 ? 5 : -18;
    return Math.max(0, Math.min(100, Math.round(baseProximity + chillBonus)));
  }

  return Math.round(baseProximity);
}
