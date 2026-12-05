/**
 * @module mixtube/proSyncEngine
 * @description Motor profesional de sincronización sutil de BPM y alineación de fase (0% GPU).
 *
 * Inspirado en técnicas reales de cabina club:
 * - Evalúa relaciones musicales naturales (1x, doble tiempo 2x, medio tiempo 0.5x).
 * - Limita la desviación de tempo a una ventana natural sin distorsión vocal (±6% por defecto, ±8% máx).
 * - En transiciones (manuales o AutoMix), aplica puente "Meet-in-the-Middle":
 *   acerca ligeramente ambos platos hacia un tempo intermedio imperceptible y devuelve
 *   progresivamente el tema entrante a su 1.00x natural con curva coseno S-curve.
 * - Calcula micro-ajustes de fase rítmica (Beat Phase-Lock) para alinear bombos al instante.
 */

export interface SubtleSyncOptions {
  /** Desviación máxima permitida respecto a 1.00x (por defecto 0.06 = ±6% vocal-safe). */
  maxDriftRatio?: number;
  /** Permite emparejar a doble tiempo (2x) o medio tiempo (0.5x) si el salto es grande. */
  allowHalfDouble?: boolean;
}

export interface SubtleSyncPlan {
  /** Velocidad objetivo sutil para el plato que se sincroniza. */
  targetRate: number;
  /** Relación musical elegida (1 = directo, 2 = doble tiempo, 0.5 = medio tiempo). */
  musicalMultiplier: 1 | 2 | 0.5;
  /** BPM efectivo resultante tras aplicar `targetRate`. */
  resultingEffectiveBpm: number;
  /** Diferencia residual de BPM respecto al objetivo (en la relación musical elegida). */
  residualBpmDiff: number;
  /** `true` si el salto original superaba la ventana segura y se suavizó para proteger la voz. */
  wasSoftClamped: boolean;
}

export interface DualDeckTransitionSyncPlan {
  /** Tasa inicial del plato saliente durante la transición (acercamiento sutil). */
  outgoingTargetRate: number;
  /** Tasa inicial del plato entrante para entrar clavado al pulso. */
  incomingStartRate: number;
  /** Tasa natural final a la que vuelve el plato entrante (1.00). */
  incomingNaturalRate: number;
  /** BPM puente compartido durante el cruce. */
  bridgeBpm: number;
  /** Relación musical usada para el plato entrante. */
  musicalMultiplier: 1 | 2 | 0.5;
  /** Diferencia de BPM original (ya normalizada por 1x/2x/0.5x). */
  matchedBpmDelta: number;
}

export interface TempoGlideStep {
  delayMs: number;
  rate: number;
  isFinal: boolean;
}

function roundRate(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/**
 * Encuentra la relación musical (1x, 2x o 0.5x) que acerca más `sourceBaseBpm` al `targetBpm`.
 */
export function findClosestMusicalTempoMatch(
  sourceBaseBpm: number,
  targetBpm: number,
  allowHalfDouble = true,
): { matchedSourceBpm: number; multiplier: 1 | 2 | 0.5; rawRatio: number; bpmDiff: number } {
  const safeSource = clamp(sourceBaseBpm || 120, 55, 220);
  const safeTarget = clamp(targetBpm || 120, 55, 220);

  const candidates: Array<{ mult: 1 | 2 | 0.5; effective: number }> = [
    { mult: 1, effective: safeSource },
  ];
  if (allowHalfDouble) {
    candidates.push(
      { mult: 2, effective: safeSource * 2 },
      { mult: 0.5, effective: safeSource * 0.5 },
    );
  }

  let best = candidates[0];
  let bestPctDiff = Math.abs(safeTarget - best.effective) / best.effective;

  for (let i = 1; i < candidates.length; i += 1) {
    const c = candidates[i];
    const pctDiff = Math.abs(safeTarget - c.effective) / c.effective;
    // Ligera preferencia por 1x si la diferencia porcentual es casi idéntica
    if (pctDiff + 0.015 < bestPctDiff) {
      bestPctDiff = pctDiff;
      best = c;
    }
  }

  return {
    matchedSourceBpm: best.effective,
    multiplier: best.mult,
    rawRatio: safeTarget / best.effective,
    bpmDiff: Math.round(Math.abs(safeTarget - best.effective) * 10) / 10,
  };
}

/**
 * Calcula un plan de SYNC sutil y profesional para un plato individual:
 * respeta la naturalidad vocal (±6% a ±8%) y evita cambios robóticos o bruscos.
 */
export function computeSubtleSyncPlan(
  sourceBaseBpm: number,
  targetEffectiveBpm: number,
  options: SubtleSyncOptions = {},
): SubtleSyncPlan {
  const maxDrift = clamp(options.maxDriftRatio ?? 0.08, 0.03, 0.14);
  const allowHalfDouble = options.allowHalfDouble ?? true;

  if (!sourceBaseBpm || !targetEffectiveBpm || sourceBaseBpm <= 0 || targetEffectiveBpm <= 0) {
    return {
      targetRate: 1,
      musicalMultiplier: 1,
      resultingEffectiveBpm: sourceBaseBpm || 120,
      residualBpmDiff: 0,
      wasSoftClamped: false,
    };
  }

  const match = findClosestMusicalTempoMatch(sourceBaseBpm, targetEffectiveBpm, allowHalfDouble);
  const minRate = 1 - maxDrift;
  const maxRate = 1 + maxDrift;

  let targetRate = match.rawRatio;
  let wasSoftClamped = false;

  if (targetRate > maxRate || targetRate < minRate) {
    wasSoftClamped = true;
    // Compresión suave hacia el límite vocal-safe (mantiene dirección sin deformar la voz)
    targetRate = clamp(targetRate, minRate, maxRate);
  }

  // Redondeo fino a 0.005 para sensación analógica continua sin micro-jitter
  targetRate = Math.round(targetRate * 200) / 200;
  const resultingEffectiveBpm = Math.round(match.matchedSourceBpm * targetRate * 10) / 10;
  const residualBpmDiff = Math.round(Math.abs(targetEffectiveBpm - resultingEffectiveBpm) * 10) / 10;

  return {
    targetRate,
    musicalMultiplier: match.multiplier,
    resultingEffectiveBpm,
    residualBpmDiff,
    wasSoftClamped,
  };
}

/**
 * Planifica un puente de BPM "Meet-in-the-Middle" para transiciones (manuales y AutoMix):
 * - Si los temas difieren poco (≤ 6%), el tema entrante entra exactamente al BPM del saliente.
 * - Si difieren un poco más (6%..12%), el plato saliente cede suavemente hasta ±2.5%
 *   hacia el entrante y el entrante cede hasta ±6%, encontrando un BPM puente imperceptible.
 * - Luego de la mezcla, el entrante regresa suavemente a 1.00x por curva coseno S-curve.
 */
export function computeDualDeckTransitionSync(params: {
  outgoingBaseBpm: number;
  outgoingCurrentRate: number;
  incomingBaseBpm: number;
  enabled: boolean;
  maxIncomingDrift?: number;
  maxOutgoingDrift?: number;
}): DualDeckTransitionSyncPlan {
  const outRate = clamp(params.outgoingCurrentRate || 1, 0.85, 1.15);
  const outEffBpm = (params.outgoingBaseBpm || 120) * outRate;

  if (!params.enabled || params.outgoingBaseBpm <= 0 || params.incomingBaseBpm <= 0) {
    return {
      outgoingTargetRate: roundRate(outRate),
      incomingStartRate: 1,
      incomingNaturalRate: 1,
      bridgeBpm: Math.round(outEffBpm * 10) / 10,
      musicalMultiplier: 1,
      matchedBpmDelta: 0,
    };
  }

  const maxIn = clamp(params.maxIncomingDrift ?? 0.065, 0.03, 0.1);
  const maxOut = clamp(params.maxOutgoingDrift ?? 0.025, 0.01, 0.05);

  const match = findClosestMusicalTempoMatch(params.incomingBaseBpm, outEffBpm, true);
  const rawRatio = match.rawRatio;

  // Si la relación natural cae dentro del rango sutil del plato entrante, no hace falta mover el saliente
  if (Math.abs(rawRatio - 1) <= maxIn) {
    const incomingStartRate = Math.round(rawRatio * 200) / 200;
    return {
      outgoingTargetRate: roundRate(outRate),
      incomingStartRate,
      incomingNaturalRate: 1,
      bridgeBpm: Math.round(outEffBpm * 10) / 10,
      musicalMultiplier: match.multiplier,
      matchedBpmDelta: match.bpmDiff,
    };
  }

  // Meet-in-the-middle: acercar ligeramente el plato saliente (máx ±2.5%) hacia el entrante
  const dirTowardIncoming = match.matchedSourceBpm > outEffBpm ? 1 : -1;
  const outShiftFactor = 1 + dirTowardIncoming * maxOut;
  const outgoingTargetRate = Math.round(clamp(outRate * outShiftFactor, 0.92, 1.08) * 200) / 200;
  const bridgeBpm = params.outgoingBaseBpm * outgoingTargetRate;

  const incomingRawOnBridge = bridgeBpm / match.matchedSourceBpm;
  const incomingStartRate =
    Math.round(clamp(incomingRawOnBridge, 1 - maxIn, 1 + maxIn) * 200) / 200;

  return {
    outgoingTargetRate,
    incomingStartRate,
    incomingNaturalRate: 1,
    bridgeBpm: Math.round(bridgeBpm * 10) / 10,
    musicalMultiplier: match.multiplier,
    matchedBpmDelta: match.bpmDiff,
  };
}

/**
 * Genera una trayectoria suave (S-curve coseno) de pasos de velocidad para transicionar
 * de `fromRate` a `toRate` sin saltos bruscos audibles.
 */
export function buildTempoGlideSchedule(
  fromRate: number,
  toRate: number,
  durationMs = 1400,
  steps = 8,
): TempoGlideStep[] {
  const safeSteps = Math.max(2, Math.min(20, Math.round(steps)));
  const safeDur = Math.max(200, durationMs);
  if (Math.abs(toRate - fromRate) < 0.004) {
    return [{ delayMs: 0, rate: roundRate(toRate), isFinal: true }];
  }

  const out: TempoGlideStep[] = [];
  for (let i = 1; i <= safeSteps; i += 1) {
    const t = i / safeSteps;
    // Curva coseno suave (acelera despacio, asienta despacio)
    const eased = 0.5 - 0.5 * Math.cos(t * Math.PI);
    const rate =
      i === safeSteps
        ? roundRate(toRate)
        : Math.round((fromRate + (toRate - fromRate) * eased) * 200) / 200;
    out.push({
      delayMs: Math.round((safeDur * i) / safeSteps),
      rate,
      isFinal: i === safeSteps,
    });
  }
  return out;
}

/**
 * Calcula un micro-ajuste de posición (en segundos) para alinear la fase del pulso (beat phase-lock)
 * del plato `slaveTimeSec` con el plato maestro `masterTimeSec`, limitado para nunca saltar bruscamente.
 */
export function computeSubtlePhaseLockOffsetSec(params: {
  masterTimeSec: number;
  masterEffectiveBpm: number;
  slaveTimeSec: number;
  slaveEffectiveBpm: number;
}): number {
  const safeMasterBpm = clamp(params.masterEffectiveBpm || 120, 60, 200);
  const safeSlaveBpm = clamp(params.slaveEffectiveBpm || 120, 60, 200);

  const beatDurMaster = 60 / safeMasterBpm;
  const beatDurSlave = 60 / safeSlaveBpm;

  const phaseMaster = ((params.masterTimeSec / beatDurMaster) % 1 + 1) % 1;
  const phaseSlave = ((params.slaveTimeSec / beatDurSlave) % 1 + 1) % 1;

  let diffBeats = phaseMaster - phaseSlave;
  if (diffBeats > 0.5) diffBeats -= 1;
  if (diffBeats < -0.5) diffBeats += 1;

  // Si ya está dentro de ±28ms, no tocar el seek de YouTube para evitar micro-cortes innecesarios
  const offsetSec = diffBeats * beatDurSlave;
  if (Math.abs(offsetSec) < 0.028) return 0;

  return Math.round(offsetSec * 1000) / 1000;
}
