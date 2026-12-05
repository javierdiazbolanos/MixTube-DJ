/**
 * @module mixtube/beatGridEngine
 * @description Motor matemático puro (0% GPU, sin DOM) para la Guía Visual de Doble Onda
 * y Rejilla de Compases (Beat-Grid) entre el Plato A y el Plato B.
 *
 * Calcula:
 * - Envolventes musicales deterministas por pista (cached una sola vez por canción).
 * - Marcadores de beats y compases (downbeats cada 4 beats) desplazándose en ventana móvil.
 * - Desfase exacto de fase rítmica (en beats y milisegundos) para alinear ambos platos con 1 clic.
 */

export interface BeatMarker {
  /** Posición horizontal normalizada dentro de la ventana visible (0 = izq, 0.5 = cabezal, 1 = der). */
  xRatio: number;
  /** Tiempo exacto del beat en segundos. */
  timeSec: number;
  /** Índice del beat (0, 1, 2, 3, ...). */
  beatIndex: number;
  /** `true` cada 4 beats (inicio de compás / barra blanca más gruesa). */
  isDownbeat: boolean;
}

export interface PhaseAlignmentResult {
  /** Desfase de fase normalizado en beats dentro de [-0.5, +0.5]. */
  phaseOffsetBeats: number;
  /** Desfase de fase en milisegundos (positivo = Plato B adelantado respecto a A). */
  phaseDeltaMs: number;
  /** `true` si ambos platos están alineados dentro de ±55ms y con BPM cercano. */
  aligned: boolean;
  /** Ajuste sugerido en segundos para mover el Plato B y clavarlo al pulso del Plato A. */
  suggestedNudgeBSec: number;
  /** Diferencia absoluta de BPM entre ambos platos. */
  bpmDiff: number;
}

/**
 * Genera una envolvente musical determinista (picos de energía por beat + detalle armónico)
 * para renderizar una forma de onda DJ realista sin decodificar audio ni usar GPU.
 * Se ejecuta una sola vez al cargar una canción.
 */
export function generateTrackEnvelope(seedStr: string, resolution = 240): Float32Array {
  const count = Math.max(32, resolution);
  const out = new Float32Array(count);

  let seed = 1337;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed = (seed * 33 + seedStr.charCodeAt(i)) >>> 0;
  }

  for (let i = 0; i < count; i += 1) {
    // LCG rápido y determinista
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const rand = (seed & 0xffff) / 65535;
    const pos = i / count;

    // Estructura musical realista (intro ya audible y expresiva -> cuerpo energético -> outro)
    const introCurve = 0.68 + 0.32 * Math.sin(Math.min(1, pos * 10) * (Math.PI / 2));
    const outroCurve = 0.55 + 0.45 * Math.sin(Math.min(1, (1 - pos) * 10) * (Math.PI / 2));
    const macroWave = 0.78 + 0.22 * Math.sin(pos * Math.PI * 6 + (seed % 7));
    const transient = 0.65 + 0.35 * Math.pow(rand, 0.65);
    const val = Math.max(0.45, Math.min(1, introCurve * outroCurve * macroWave * transient + 0.14));
    out[i] = val;
  }

  return out;
}

/**
 * Muestrea la amplitud (0..1) en cualquier segundo `t` combinando la envolvente de la canción
 * con el pulso real del BPM (para que los bombos visuales coincidan exactamente con las barras blancas).
 */
export function sampleBeatSyncedAmplitude(
  envelope: Float32Array,
  timeSec: number,
  durationSec: number,
  effectiveBpm: number,
): { outer: number; inner: number } {
  if (timeSec < 0 || durationSec <= 0 || timeSec > durationSec) {
    return { outer: 0, inner: 0 };
  }
  const safeBpm = Math.max(60, Math.min(200, effectiveBpm || 120));
  const beatDur = 60 / safeBpm;
  const beatIndex = Math.floor(timeSec / beatDur);
  const beatPos = (timeSec / beatDur) % 1;
  const normalizedBeatPos = beatPos < 0 ? beatPos + 1 : beatPos;

  // Transiente de bombo realista: golpe grande al inicio del beat con cuerpo y caída orgánica
  const kickPulse = Math.exp(-normalizedBeatPos * 3.8);
  // Contratiempo (hi-hat / snare) con variación sutil según el compás
  const offbeatPulse = Math.exp(-Math.pow((normalizedBeatPos - 0.52) * 5.2, 2)) * (beatIndex % 2 === 0 ? 0.48 : 0.62);
  // Micro-textura armónica para silueta de onda orgánica (estilo YouDJ)
  const harmonicTexture = 0.08 * Math.sin(timeSec * 31.4 + (beatIndex % 5)) + 0.06 * Math.cos(timeSec * 53.7);
  const downbeatBoost = beatIndex % 4 === 0 ? 1.12 : 1.0;

  const idxFloat = (timeSec / durationSec) * (envelope.length - 1);
  const idx0 = Math.max(0, Math.min(envelope.length - 1, Math.floor(idxFloat)));
  const idx1 = Math.min(envelope.length - 1, idx0 + 1);
  const frac = idxFloat - idx0;
  const envVal = envelope[idx0] * (1 - frac) + envelope[idx1] * frac;

  const shaped = envVal * downbeatBoost * (0.28 + kickPulse * 0.72 + offbeatPulse * 0.38) + harmonicTexture;
  const outer = Math.min(0.98, Math.max(0.14, shaped));
  const inner = Math.min(outer * 0.78, Math.max(0.08, outer * (0.52 + kickPulse * 0.26)));

  return { outer, inner };
}

/**
 * Calcula todos los marcadores de beat y compás visibles en una ventana centrada
 * alrededor de `currentTimeSec` (`xRatio = 0.5` es el cabezal central).
 */
export function computeBeatGridMarkers(
  currentTimeSec: number,
  effectiveBpm: number,
  windowSec = 8,
): BeatMarker[] {
  const safeBpm = Math.max(60, Math.min(200, effectiveBpm || 120));
  const beatDur = 60 / safeBpm;
  const halfWin = Math.max(1, windowSec / 2);
  const startTime = currentTimeSec - halfWin;
  const endTime = currentTimeSec + halfWin;

  const firstBeatIdx = Math.max(0, Math.floor(startTime / beatDur));
  const lastBeatIdx = Math.ceil(endTime / beatDur);
  const markers: BeatMarker[] = [];

  for (let idx = firstBeatIdx; idx <= lastBeatIdx; idx += 1) {
    const t = idx * beatDur;
    const xRatio = (t - startTime) / windowSec;
    if (xRatio >= -0.02 && xRatio <= 1.02) {
      markers.push({
        xRatio,
        timeSec: t,
        beatIndex: idx,
        isDownbeat: idx % 4 === 0,
      });
    }
  }

  return markers;
}

/**
 * Evalúa la alineación de fase rítmica entre el Plato A y el Plato B.
 */
export function computePhaseAlignment(params: {
  timeA: number;
  bpmA: number;
  timeB: number;
  bpmB: number;
}): PhaseAlignmentResult {
  const safeBpmA = Math.max(60, Math.min(200, params.bpmA || 120));
  const safeBpmB = Math.max(60, Math.min(200, params.bpmB || 120));
  const beatDurA = 60 / safeBpmA;
  const beatDurB = 60 / safeBpmB;

  const phaseA = ((params.timeA / beatDurA) % 1 + 1) % 1;
  const phaseB = ((params.timeB / beatDurB) % 1 + 1) % 1;

  // Diferencia circular más corta en [-0.5, +0.5] beats
  let diffBeats = phaseB - phaseA;
  if (diffBeats > 0.5) diffBeats -= 1;
  if (diffBeats < -0.5) diffBeats += 1;

  const phaseDeltaMs = Math.round(diffBeats * beatDurB * 1000);
  const bpmDiff = Math.round(Math.abs(safeBpmA - safeBpmB) * 10) / 10;
  // Para alinear B con A, desplazamos B en dirección opuesta al desfase
  const suggestedNudgeBSec = Math.round(-diffBeats * beatDurB * 1000) / 1000;
  const aligned = Math.abs(phaseDeltaMs) <= 55 && bpmDiff <= 1.5;

  return {
    phaseOffsetBeats: Math.round(diffBeats * 1000) / 1000,
    phaseDeltaMs,
    aligned,
    suggestedNudgeBSec,
    bpmDiff,
  };
}
