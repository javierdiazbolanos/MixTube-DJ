/**
 * Pure Vinyl Battle-Wax Synthesizer, Bidirectional Scratch DSP & Platter Inertia Physics.
 *
 * Designed for zero-latency, zero-GPU execution in both Web Audio (AudioWorklet / ScriptProcessor)
 * and Node.js unit tests. Synthesizes rich formant-filtered vocal & drum-break vinyl grooves
 * and scrubs them sample-by-sample in forward and reverse with phono-cartridge velocity response.
 */

export type ScratchWaxPreset = 'ahh' | 'fresh' | 'beat';

export interface ScratchWaxPresetMeta {
  id: ScratchWaxPreset;
  label: string;
  description: string;
}

export const SCRATCH_WAX_PRESETS: ScratchWaxPresetMeta[] = [
  { id: 'ahh', label: 'Ahh Clásico', description: 'Voz clásica de batalla Hip-Hop / Club' },
  { id: 'fresh', label: 'Fresh / Chika', description: 'Consonante cortante + brass funk' },
  { id: 'beat', label: 'Beat Vinilo', description: 'Bombo, caja y hit vocal para backspins' },
];

export interface ScratchDspState {
  /** Current fractional sample position in the wax PCM buffer */
  playhead: number;
  /** Smoothed playback speed ratio (1.0 = normal forward, -1.0 = normal reverse, 0 = stopped) */
  smoothedVelocity: number;
  /** Target playback speed ratio updated continuously from platter angular velocity */
  targetVelocity: number;
  /** Whether the DJ's hand or motor is currently engaging the scratch voice */
  active: boolean;
  /** High-frequency groove friction filter state */
  noiseState: number;
  /** Low-pass warmth filter state */
  lpState: number;
  /** Deterministic PRNG state for subtle vinyl dust/stylus friction */
  rngState: number;
}

export interface PlatterInertiaState {
  angularVelocityDegPerSec: number;
  coasting: boolean;
}

/**
 * Simple deterministic resonant 2-pole bandpass resonator (used offline while baking wax buffers)
 * so formant vocal synthesis is rich, authentic, and 100% deterministic across browsers.
 */
class OfflineBandpass {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(sampleRate: number, freqHz: number, q: number) {
    this.setParams(sampleRate, freqHz, q);
  }

  setParams(sampleRate: number, freqHz: number, q: number): void {
    const safeFreq = Math.max(40, Math.min(sampleRate * 0.45, freqHz));
    const safeQ = Math.max(0.5, q);
    const w0 = (2 * Math.PI * safeFreq) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * safeQ);
    const a0 = 1 + alpha;

    this.b0 = (alpha * safeQ) / a0;
    this.b1 = 0;
    this.b2 = (-alpha * safeQ) / a0;
    this.a1 = (-2 * cosW0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y =
      this.b0 * x +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Fast deterministic PRNG (Mulberry32 step) for repeatable vinyl texture & transients */
function nextRand(state: { s: number }): number {
  state.s = (state.s + 0x6d2b79f5) | 0;
  let t = Math.imul(state.s ^ (state.s >>> 15), 1 | state.s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Generates an asymmetric glottal vocal source pulse (Rosenberg-inspired rich harmonics)
 * that sounds unmistakably vocal when passed through F1/F2/F3 formants.
 */
function glottalPulse(phase: number): number {
  const p = phase - Math.floor(phase);
  // Steep opening and sharper closing glottal edge -> rich vocal harmonics up to 4 kHz
  if (p < 0.42) {
    const u = p / 0.42;
    return 3 * u * u - 2 * u * u * u;
  }
  if (p < 0.58) {
    const u = (p - 0.42) / 0.16;
    return Math.cos(u * Math.PI * 0.5);
  }
  return -0.25 * (1 - (p - 0.58) / 0.42);
}

/**
 * Synthesizes an authentic, studio-normalized DJ Battle Record PCM groove sample.
 * Looping or scrubbing back-and-forth across this buffer produces iconic turntable scratches.
 */
export function generateWaxSampleBuffer(
  preset: ScratchWaxPreset,
  sampleRate = 44100,
): Float32Array {
  const durationSec = preset === 'beat' ? 1.6 : 1.15;
  const length = Math.max(1024, Math.floor(sampleRate * durationSec));
  const out = new Float32Array(length);
  const rng = { s: preset === 'ahh' ? 1337 : preset === 'fresh' ? 4242 : 9001 };

  if (preset === 'ahh') {
    // Classic Fab 5 Freddy / battle-wax "CH-AAAHHH" vocal stab + brass reinforcement
    const f1 = new OfflineBandpass(sampleRate, 740, 5.2);
    const f2 = new OfflineBandpass(sampleRate, 1150, 7.0);
    const f3 = new OfflineBandpass(sampleRate, 2550, 8.5);
    const fCons = new OfflineBandpass(sampleRate, 3200, 2.2);

    let phase = 0;
    let subPhase = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / sampleRate;
      const cycleT = t % 0.575; // Two crisp vocal phrases so scrubbing anywhere hits rich transients

      // Slight expressive vocal pitch contour (172Hz -> 188Hz -> 158Hz) with subtle vibrato
      const pitchHz =
        (178 + 14 * Math.sin(cycleT * 7.5) - 18 * cycleT) *
        (1 + 0.009 * Math.sin(2 * Math.PI * 5.8 * t));
      phase += pitchHz / sampleRate;
      subPhase += (pitchHz * 0.5) / sampleRate;

      // Dynamic formant opening ("uh" -> wide "AAH!")
      if (i % 64 === 0) {
        const open = Math.min(1, cycleT / 0.14);
        f1.setParams(sampleRate, 620 + open * 165, 5.0);
        f2.setParams(sampleRate, 1020 + open * 210, 6.8);
      }

      const noise = nextRand(rng) * 2 - 1;
      const glottal = glottalPulse(phase) + 0.35 * Math.sin(2 * Math.PI * subPhase);

      // Sharp initial vinyl stab attack + sustained vocal body
      const vocalEnv =
        Math.min(1, cycleT / 0.012) * (0.45 + 0.55 * Math.exp(-cycleT * 2.2));
      const consonantEnv = Math.exp(-cycleT * 42);

      // Parallel vocal tract formants
      const v1 = f1.process(glottal) * 0.58;
      const v2 = f2.process(glottal) * 0.48;
      const v3 = f3.process(glottal + noise * 0.18) * 0.24;
      const cons = fCons.process(noise) * consonantEnv * 0.85;

      // Warm analog funk brass undertone for club punch
      const brass = Math.tanh((phase - Math.floor(phase) - 0.5) * 3.2) * 0.16;

      // Subtle vinyl crackle grain
      const dust = nextRand(rng) > 0.9965 ? (nextRand(rng) * 2 - 1) * 0.18 : 0;

      out[i] = Math.tanh(((v1 + v2 + v3 + brass) * vocalEnv + cons + dust) * 1.65);
    }
  } else if (preset === 'fresh') {
    // Classic "FRRR-EESH / CHIKA" sibilant consonant + bright vocal/horn stab
    const fSib = new OfflineBandpass(sampleRate, 4100, 1.8);
    const f1 = new OfflineBandpass(sampleRate, 540, 5.5);
    const f2 = new OfflineBandpass(sampleRate, 1860, 7.5);
    const f3 = new OfflineBandpass(sampleRate, 2680, 9.0);

    let phase = 0;
    let phase5th = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / sampleRate;
      const cycleT = t % 0.38; // Tight rhythmic phrases for super fast chirp/transform scratches

      const baseHz = 205 * (1 - 0.14 * Math.min(1, cycleT / 0.28));
      phase += baseHz / sampleRate;
      phase5th += (baseHz * 1.498) / sampleRate;

      const noise = nextRand(rng) * 2 - 1;
      // Crisp "F/Ch" opening burst + trailing "sh" sibilance
      const startSib = Math.exp(-cycleT * 52) * 1.25;
      const endSib = cycleT > 0.21 ? Math.exp(-(cycleT - 0.21) * 22) * 0.9 : 0;
      const sib = fSib.process(noise) * (startSib + endSib);

      // Punchy vocal "EH" + funk horn 5th
      const vowelEnv =
        cycleT > 0.025
          ? Math.min(1, (cycleT - 0.025) / 0.015) * Math.exp(-(cycleT - 0.025) * 6.5)
          : 0;
      const src = glottalPulse(phase) + 0.42 * ((phase5th % 1) * 2 - 1);
      const v = (f1.process(src) * 0.48 + f2.process(src) * 0.56 + f3.process(src) * 0.32) * vowelEnv;

      // Transient kick thump at phrase start
      const kickEnv = Math.exp(-cycleT * 38);
      const kick = Math.sin(2 * Math.PI * (140 * Math.exp(-cycleT * 24) + 46) * cycleT) * kickEnv * 0.55;

      out[i] = Math.tanh((v * 1.35 + sib * 0.72 + kick) * 1.55);
    }
  } else {
    // Classic "Beat Vinilo" — dusty hip-hop/funk drum break (Kick, Hat, Snare, Bass, Vocal "Hey!")
    const snareBp = new OfflineBandpass(sampleRate, 1850, 1.35);
    const hatHp = new OfflineBandpass(sampleRate, 7200, 1.4);
    const vF1 = new OfflineBandpass(sampleRate, 690, 5.2);
    const vF2 = new OfflineBandpass(sampleRate, 1750, 7.2);

    let vPhase = 0;
    const beatSec = 0.4; // 150 BPM break feel (1.6s = 4 beats)

    for (let i = 0; i < length; i += 1) {
      const t = i / sampleRate;
      const beatIdx = Math.floor(t / beatSec);
      const bt = t - beatIdx * beatSec;
      const eighthT = t % (beatSec * 0.5);
      const noise = nextRand(rng) * 2 - 1;

      let sample = 0;

      // Punchy vinyl kick on beats 0 & 2 (plus syncopated ghost kick)
      if (beatIdx === 0 || beatIdx === 2) {
        const kEnv = Math.exp(-bt * 18);
        const kFreq = 54 + 135 * Math.exp(-bt * 34);
        sample += Math.sin(2 * Math.PI * kFreq * bt) * kEnv * 0.92;
      }

      // Crisp dusty funk snare crack on beats 1 & 3
      if (beatIdx === 1 || beatIdx === 3) {
        const sBody = Math.sin(2 * Math.PI * (195 * Math.exp(-bt * 16) + 120) * bt) * Math.exp(-bt * 24);
        const sWire = snareBp.process(noise) * Math.exp(-bt * 15);
        sample += (sBody * 0.55 + sWire * 0.95);
      }

      // Tight 8th-note vinyl hi-hat ticks
      const hatEnv = Math.exp(-eighthT * 55);
      sample += hatHp.process(noise) * hatEnv * 0.45;

      // Funky vocal "HEY!" stab on beat 0 & 2.5 for signature break-scratch chirps
      if (beatIdx === 0 || beatIdx === 2) {
        vPhase += (210 - bt * 45) / sampleRate;
        const vEnv = Math.min(1, bt / 0.01) * Math.exp(-bt * 7.5);
        const g = glottalPulse(vPhase);
        sample += (vF1.process(g) * 0.45 + vF2.process(g) * 0.52) * vEnv * 0.72;
      }

      out[i] = Math.tanh(sample * 1.45);
    }
  }

  // Peak-normalize to 0.94 so every wax preset hits with bold, club-ready punch
  let peak = 0.0001;
  for (let i = 0; i < length; i += 1) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const scale = 0.94 / peak;
  for (let i = 0; i < length; i += 1) {
    out[i] *= scale;
  }

  return out;
}

export function createInitialScratchDspState(): ScratchDspState {
  return {
    playhead: 0,
    smoothedVelocity: 0,
    targetVelocity: 0,
    active: false,
    noiseState: 0,
    lpState: 0,
    rngState: 2463534242,
  };
}

/**
 * Steps the continuous bidirectional vinyl scratch DSP for `frameCount` samples.
 * Reads the wax buffer forward (velocity > 0) or truly backward (velocity < 0)
 * with smooth linear interpolation, velocity-coupled phono cartridge loudness,
 * subtle vinyl needle groove friction, and warm analog soft-clipping.
 */
export function stepScratchDsp(
  state: ScratchDspState,
  waxBuffer: Float32Array,
  output: Float32Array,
  sampleRate = 44100,
): void {
  const bufLen = waxBuffer.length;
  if (bufLen < 4) {
    output.fill(0);
    return;
  }

  // Smooth velocity at ~4ms time constant so sudden hand reversals glide organically without clicks
  const smoothAlpha = Math.min(1, 1 - Math.exp(-1 / (sampleRate * 0.0045)));
  const lpAlpha = Math.min(1, 1 - Math.exp(-2 * Math.PI * 5200 / sampleRate));

  for (let i = 0; i < output.length; i += 1) {
    const target = state.active ? state.targetVelocity : 0;
    state.smoothedVelocity += (target - state.smoothedVelocity) * smoothAlpha;

    const vel = state.smoothedVelocity;
    const absVel = Math.abs(vel);

    if (absVel < 0.012) {
      output[i] = 0;
      continue;
    }

    // Advance playhead forward OR backward with seamless groove wrap
    state.playhead += vel;
    while (state.playhead >= bufLen) state.playhead -= bufLen;
    while (state.playhead < 0) state.playhead += bufLen;

    const idx0 = Math.floor(state.playhead);
    const idx1 = (idx0 + 1) % bufLen;
    const frac = state.playhead - idx0;

    // Linear interpolation across groove samples
    const rawSample = waxBuffer[idx0] * (1 - frac) + waxBuffer[idx1] * frac;

    // Real phono cartridge output scales non-linearly with groove speed:
    // audible & punchy even at slow drags, full club impact on fast whips
    const velGain = Math.min(1.0, Math.pow(absVel / 0.85, 0.48)) * 0.96;

    // Subtle tactile stylus-in-vinyl groove hiss proportional to friction speed
    let x = state.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.rngState = x;
    const white = ((x >>> 0) / 4294967296) * 2 - 1;
    // Simple 1-pole high-pass difference for realistic needle zip
    const hpNoise = white - state.noiseState;
    state.noiseState = white * 0.72 + state.noiseState * 0.28;
    const friction = hpNoise * Math.min(0.11, absVel * 0.032);

    // Warm phono preamp low-pass smoothing + analog soft clip
    const pre = (rawSample * velGain + friction) * 1.18;
    state.lpState += (pre - state.lpState) * lpAlpha;
    // Blend bright transient presence with warm body
    const tone = state.lpState * 0.65 + pre * 0.35;
    output[i] = Math.tanh(tone * 1.25);
  }
}

/**
 * Converts a pointer move on the turntable platter into a smooth angular delta (degrees).
 * Uses true circular angular delta on the outer vinyl grooves AND smoothly blends
 * vertical/horizontal drag motion near the center spindle so beginners never get
 * erratic 180-degree angle flips when grabbing near the center artwork label.
 */
export function computePlatterDragDeltaDeg(params: {
  prevX: number;
  prevY: number;
  nextX: number;
  nextY: number;
  centerX: number;
  centerY: number;
  radiusPx: number;
}): number {
  const { prevX, prevY, nextX, nextY, centerX, centerY, radiusPx } = params;
  const safeRadius = Math.max(20, radiusPx);

  const rxPrev = prevX - centerX;
  const ryPrev = prevY - centerY;
  const rxNext = nextX - centerX;
  const ryNext = nextY - centerY;

  const distPrev = Math.hypot(rxPrev, ryPrev);
  const distNext = Math.hypot(rxNext, ryNext);
  const minDist = Math.min(distPrev, distNext);

  // Near the center label (< 28% radius): map linear push/pull (up/down or left/right) cleanly
  if (minDist < safeRadius * 0.28) {
    const dx = nextX - prevX;
    const dy = nextY - prevY;
    // Pulling down/right moves forward clockwise; pushing up/left moves reverse
    const linearDelta = dx - dy;
    return Math.max(-75, Math.min(75, (linearDelta / safeRadius) * 145));
  }

  const prevAngle = (Math.atan2(ryPrev, rxPrev) * 180) / Math.PI;
  const nextAngle = (Math.atan2(ryNext, rxNext) * 180) / Math.PI;
  let delta = nextAngle - prevAngle;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;

  return Math.max(-90, Math.min(90, delta));
}

/**
 * Converts instantaneous platter angular velocity (deg/s) into normalized vinyl playback
 * speed ratio for the continuous scratch DSP.
 * Normal 33.3 RPM playback ≈ 200 deg/s -> 1.0x.
 * Hand scratches reach ±2.8x for crisp, unmistakable DJ pitch sweeps.
 */
export function angularVelocityToScratchSpeed(angularVelocityDegPerSec: number): number {
  if (!Number.isFinite(angularVelocityDegPerSec)) return 0;
  if (Math.abs(angularVelocityDegPerSec) < 8) return 0;

  // Map 220 deg/s -> 1.0x speed, boosted gently in the sweet spot for punchy mouse/touch drags
  const sign = angularVelocityDegPerSec >= 0 ? 1 : -1;
  const mag = Math.abs(angularVelocityDegPerSec);
  const ratio = Math.min(3.1, Math.pow(mag / 195, 0.88));
  return sign * ratio;
}

/**
 * Advances free-spinning platter slipmat inertia (e.g., after a fast backspin or forward throw).
 */
export function stepPlatterInertia(
  state: PlatterInertiaState,
  dtSec: number,
): { nextState: PlatterInertiaState; angleDeltaDeg: number } {
  const safeDt = Math.max(0.001, Math.min(0.1, dtSec));
  if (!state.coasting || Math.abs(state.angularVelocityDegPerSec) < 28) {
    return {
      nextState: { angularVelocityDegPerSec: 0, coasting: false },
      angleDeltaDeg: 0,
    };
  }

  // Natural felt slipmat exponential friction decay (~0.45s tail for dramatic backspins)
  const decay = Math.exp(-safeDt * 4.4);
  const nextVel = state.angularVelocityDegPerSec * decay;
  const avgVel = (state.angularVelocityDegPerSec + nextVel) * 0.5;

  if (Math.abs(nextVel) < 28) {
    return {
      nextState: { angularVelocityDegPerSec: 0, coasting: false },
      angleDeltaDeg: avgVel * safeDt,
    };
  }

  return {
    nextState: { angularVelocityDegPerSec: nextVel, coasting: true },
    angleDeltaDeg: avgVel * safeDt,
  };
}
