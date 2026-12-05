export type DjEffectId =
  | 'brake'
  | 'riser_drop'
  | 'super_scratch'
  | 'siren'
  | 'space_filter'
  | 'strobe_echo'
  | 'trance_gate'
  | 'backspin'
  | 'echo_freeze'
  | 'bass_drop'
  | 'wash_out'
  | 'halftime';

export type XyPadMode = 'filter_echo' | 'beat_repeat' | 'trance_gate' | 'dub_pitch';

export type ScratchDirection = 'forward' | 'reverse' | 'idle';

export interface ScratchKinematics {
  angularVelocityDegPerSec: number;
  direction: ScratchDirection;
  intensity: number; // 0..1
  pitchRate: number; // 0.45..2.4
  filterFreqHz: number; // 350..5200
  seekDeltaSec: number;
}

export interface XyPadState {
  active: boolean;
  x: number; // 0..1 (frequency / rate / pitch)
  y: number; // 0..1 (resonance / depth / wet)
  mode?: XyPadMode;
}

export interface VideoFxVisualState {
  transform: string;
  filter: string;
  overlayTint: string;
  overlayOpacity: number;
  label: string | null;
}

export interface AutoScratchStep {
  delayMs: number;
  angleDeltaDeg: number;
  durationMs: number;
  direction: 'forward' | 'reverse';
}

function clampVal(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/**
 * Computes shortest signed angular delta in degrees across the -180/+180 seam.
 */
export function computeShortestAngleDelta(prevDeg: number, nextDeg: number): number {
  let delta = nextDeg - prevDeg;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

/**
 * Converts pointer angular movement on the vinyl disc into acoustic scratch parameters
 * (pitch rate, bandpass filter cutoff, direction, intensity, and playback seek delta).
 */
export function computeScratchKinematics(
  angleDeltaDeg: number,
  dtMs: number,
): ScratchKinematics {
  const safeDtSec = Math.max(0.008, Math.min(0.25, dtMs / 1000));
  const rawVelocity = angleDeltaDeg / safeDtSec;
  const absVel = Math.abs(rawVelocity);

  if (absVel < 12) {
    return {
      angularVelocityDegPerSec: 0,
      direction: 'idle',
      intensity: 0,
      pitchRate: 1,
      filterFreqHz: 900,
      seekDeltaSec: 0,
    };
  }

  const direction: ScratchDirection = rawVelocity >= 0 ? 'forward' : 'reverse';
  const intensity = clampVal(absVel / 720, 0.08, 1);

  const pitchRate =
    direction === 'forward'
      ? clampVal(0.75 + intensity * 1.55, 0.75, 2.35)
      : clampVal(0.55 + intensity * 1.35, 0.48, 1.95);

  const filterFreqHz = Math.round(
    direction === 'forward'
      ? 950 + intensity * 3800
      : 480 + intensity * 2400,
  );

  const seekDeltaSec = (angleDeltaDeg / 360) * 2.2;

  return {
    angularVelocityDegPerSec: rawVelocity,
    direction,
    intensity,
    pitchRate: Math.round(pitchRate * 100) / 100,
    filterFreqHz,
    seekDeltaSec,
  };
}

/**
 * Builds a rhythmic 6-stroke BPM-synced DJ baby-scratch sequence ("wicka-wicka-chika")
 * for the one-tap Super Scratch performance button.
 */
export function computeAutoScratchPattern(bpm: number): AutoScratchStep[] {
  const safeBpm = clampVal(bpm || 122, 70, 180);
  const beatMs = Math.round(60_000 / safeBpm);
  const eighth = Math.round(beatMs / 2);
  const sixteenth = Math.round(beatMs / 4);

  return [
    { delayMs: 0, angleDeltaDeg: 48, durationMs: sixteenth, direction: 'forward' },
    { delayMs: sixteenth, angleDeltaDeg: -52, durationMs: sixteenth, direction: 'reverse' },
    { delayMs: eighth, angleDeltaDeg: 58, durationMs: sixteenth, direction: 'forward' },
    { delayMs: eighth + sixteenth, angleDeltaDeg: -60, durationMs: sixteenth, direction: 'reverse' },
    { delayMs: beatMs, angleDeltaDeg: 78, durationMs: eighth, direction: 'forward' },
    { delayMs: beatMs + eighth, angleDeltaDeg: -85, durationMs: eighth, direction: 'reverse' },
  ];
}

/**
 * Computes compositor-only CSS transform and tint effects (0% GPU shaders) for the 16:9 Video Stage
 * in response to live scratching, YouDJ performance FX, and the 4-mode interactive XY Pad.
 */
export function computeVideoFxStyles(params: {
  activeFx: DjEffectId | null;
  xyPad: XyPadState;
  scratchIntensity: number; // 0..1
  scratchDirection: ScratchDirection;
  fxPulsePhase?: number; // 0..1 optional animation pulse
}): VideoFxVisualState {
  const { activeFx, xyPad, scratchIntensity, scratchDirection } = params;
  const pulse = clampVal(params.fxPulsePhase ?? 0.5, 0, 1);

  const transforms: string[] = [];
  const filters: string[] = [];
  let overlayTint = 'transparent';
  let overlayOpacity = 0;
  let label: string | null = null;

  // 1. Live Vinyl Scratch kinetic warp on video
  if (scratchIntensity > 0.05 && scratchDirection !== 'idle') {
    const dirSign = scratchDirection === 'forward' ? 1 : -1;
    const shiftX = (dirSign * scratchIntensity * 14).toFixed(1);
    const skewX = (dirSign * scratchIntensity * 4.5).toFixed(2);
    const scale = (1 + scratchIntensity * 0.05).toFixed(3);
    transforms.push(`translate3d(${shiftX}px, 0, 0) skewX(${skewX}deg) scale(${scale})`);
    filters.push(`contrast(${(1 + scratchIntensity * 0.25).toFixed(2)}) saturate(${(1 + scratchIntensity * 0.35).toFixed(2)})`);
    overlayTint =
      scratchDirection === 'forward'
        ? 'radial-gradient(circle at 70% 50%, rgba(245, 158, 11, 0.28), transparent 68%)'
        : 'radial-gradient(circle at 30% 50%, rgba(56, 189, 248, 0.28), transparent 68%)';
    overlayOpacity = clampVal(0.25 + scratchIntensity * 0.55, 0, 0.8);
    label = scratchDirection === 'forward' ? 'SCRATCH →' : '← SCRATCH';
  }

  // 2. Named Performance FX visual reactions (pure CSS compositor, 0% GPU shader cost)
  if (activeFx === 'brake') {
    transforms.push('scale(0.95)');
    filters.push('brightness(0.68) contrast(1.18) saturate(0.5)');
    overlayTint = 'radial-gradient(circle at center, transparent 30%, rgba(0, 0, 0, 0.72) 100%)';
    overlayOpacity = 0.88;
    label = 'FRENO VINILO · PAUSA';
  } else if (activeFx === 'backspin') {
    const spinShift = (pulse * -16).toFixed(1);
    transforms.push(`translate3d(${spinShift}px, 0, 0) skewX(-5deg) scale(1.04)`);
    filters.push('contrast(1.22) saturate(1.25)');
    overlayTint = 'linear-gradient(270deg, rgba(56,189,248,0.32), transparent 65%)';
    overlayOpacity = 0.72;
    label = 'BACKSPIN ↺';
  } else if (activeFx === 'trance_gate') {
    const gated = pulse > 0.5;
    transforms.push(`scale(${gated ? '1.035' : '0.99'})`);
    filters.push(`brightness(${gated ? '1.16' : '0.78'}) contrast(1.14)`);
    overlayTint = 'radial-gradient(circle at center, rgba(168, 85, 247, 0.28), transparent 68%)';
    overlayOpacity = gated ? 0.65 : 0.18;
    label = 'TRANCE GATE';
  } else if (activeFx === 'echo_freeze') {
    transforms.push('scale(1.02)');
    filters.push('saturate(0.85) contrast(1.1)');
    overlayTint = 'radial-gradient(circle at center, rgba(56, 189, 248, 0.28), rgba(15, 23, 42, 0.35) 85%)';
    overlayOpacity = 0.68;
    label = 'ECHO FREEZE';
  } else if (activeFx === 'bass_drop') {
    const kick = (1 + pulse * 0.08).toFixed(3);
    transforms.push(`scale(${kick})`);
    filters.push(`contrast(${(1.12 + pulse * 0.22).toFixed(2)}) brightness(1.08)`);
    overlayTint = 'radial-gradient(circle at bottom center, rgba(245, 158, 11, 0.36), transparent 70%)';
    overlayOpacity = 0.75;
    label = '808 SUB DROP';
  } else if (activeFx === 'wash_out') {
    transforms.push(`scale(${(1.02 + pulse * 0.06).toFixed(3)})`);
    filters.push('brightness(1.14) saturate(0.75)');
    overlayTint = 'linear-gradient(180deg, rgba(248, 250, 252, 0.24), rgba(56, 189, 248, 0.16) 65%, transparent)';
    overlayOpacity = 0.68;
    label = 'WASH OUT';
  } else if (activeFx === 'halftime') {
    transforms.push('scale(0.97)');
    filters.push('saturate(1.25) contrast(1.18) brightness(0.92)');
    overlayTint = 'radial-gradient(circle at center, rgba(139, 92, 246, 0.25), rgba(2, 6, 23, 0.45) 90%)';
    overlayOpacity = 0.7;
    label = 'HALF-TIME ½×';
  } else if (activeFx === 'riser_drop') {
    const zoom = (1.02 + pulse * 0.1).toFixed(3);
    transforms.push(`scale(${zoom})`);
    filters.push(`brightness(${(1.08 + pulse * 0.24).toFixed(2)}) saturate(1.35)`);
    overlayTint =
      'radial-gradient(circle at center, rgba(245, 158, 11, 0.35), rgba(56, 189, 248, 0.18) 55%, transparent 80%)';
    overlayOpacity = 0.65;
    label = 'RISER + DROP';
  } else if (activeFx === 'super_scratch') {
    const dir = pulse >= 0.5 ? 1 : -1;
    transforms.push(`translate3d(${dir * 10}px, 0, 0) skewX(${dir * 3.5}deg) scale(1.04)`);
    filters.push('contrast(1.22) saturate(1.3)');
    overlayTint =
      'linear-gradient(90deg, rgba(245,158,11,0.22) 0%, transparent 50%, rgba(56,189,248,0.22) 100%)';
    overlayOpacity = 0.7;
    label = 'SUPER SCRATCH';
  } else if (activeFx === 'siren') {
    transforms.push('scale(1.03)');
    filters.push('brightness(1.16) contrast(1.15)');
    overlayTint =
      'radial-gradient(circle at top center, rgba(251, 146, 60, 0.38), transparent 70%)';
    overlayOpacity = 0.7;
    label = 'SIRENA DJ';
  } else if (activeFx === 'space_filter') {
    transforms.push('scale(1.05)');
    filters.push('hue-rotate(38deg) saturate(1.45) contrast(1.12)');
    overlayTint =
      'radial-gradient(circle at center, rgba(56, 189, 248, 0.28), rgba(15, 23, 42, 0.45) 85%)';
    overlayOpacity = 0.75;
    label = 'FILTRO ESPACIAL';
  } else if (activeFx === 'strobe_echo') {
    const bright = pulse > 0.5 ? 1.28 : 0.82;
    transforms.push(`scale(${pulse > 0.5 ? '1.04' : '1.00'})`);
    filters.push(`brightness(${bright}) contrast(1.2)`);
    overlayTint = 'radial-gradient(circle at center, rgba(248, 250, 252, 0.22), transparent 65%)';
    overlayOpacity = pulse > 0.5 ? 0.6 : 0.15;
    label = 'ECO STROBE';
  }

  // 3. Interactive 4-Mode XY Super-FX Pad modulation
  if (xyPad.active) {
    const x = clampVal(xyPad.x, 0, 1);
    const y = clampVal(xyPad.y, 0, 1);
    const mode: XyPadMode = xyPad.mode ?? 'filter_echo';
    const scale = (1 + y * 0.09).toFixed(3);
    transforms.push(`scale(${scale})`);

    if (mode === 'beat_repeat') {
      const rateLabel = x < 0.2 ? '1' : x < 0.4 ? '1/2' : x < 0.65 ? '1/4' : x < 0.85 ? '1/8' : '1/16';
      filters.push(`contrast(${(1.08 + y * 0.25).toFixed(2)}) saturate(${(1.1 + y * 0.35).toFixed(2)})`);
      overlayTint = `radial-gradient(circle at ${Math.round(x * 100)}% ${Math.round((1 - y) * 100)}%, rgba(245, 158, 11, 0.36), transparent 72%)`;
      overlayOpacity = clampVal(0.32 + y * 0.42, 0.28, 0.78);
      label = `REPEAT XY · ${rateLabel} BEAT`;
    } else if (mode === 'trance_gate') {
      const rateLabel = x < 0.33 ? '1/4' : x < 0.68 ? '1/8' : '1/16';
      filters.push(`brightness(${pulse > 0.5 ? '1.14' : '0.84'}) contrast(1.16)`);
      overlayTint = `radial-gradient(circle at ${Math.round(x * 100)}% ${Math.round((1 - y) * 100)}%, rgba(168, 85, 247, 0.35), transparent 72%)`;
      overlayOpacity = clampVal(0.25 + y * 0.48, 0.22, 0.78);
      label = `GATE XY · ${rateLabel}`;
    } else if (mode === 'dub_pitch') {
      filters.push(`hue-rotate(${Math.round((x - 0.5) * 60)}deg) saturate(${(1 + y * 0.45).toFixed(2)})`);
      overlayTint = `radial-gradient(circle at ${Math.round(x * 100)}% ${Math.round((1 - y) * 100)}%, rgba(56, 189, 248, 0.34), transparent 74%)`;
      overlayOpacity = clampVal(0.3 + y * 0.42, 0.26, 0.76);
      label = `DUB & PITCH XY · ${Math.round(x * 100)}%`;
    } else {
      const hueDeg = Math.round((x - 0.5) * 85);
      const sat = (1 + y * 0.55).toFixed(2);
      filters.push(`hue-rotate(${hueDeg}deg) saturate(${sat}) contrast(${(1 + y * 0.22).toFixed(2)})`);
      overlayTint = `radial-gradient(circle at ${Math.round(x * 100)}% ${Math.round((1 - y) * 100)}%, rgba(245, 158, 11, 0.34), rgba(56, 189, 248, 0.22) 48%, transparent 78%)`;
      overlayOpacity = clampVal(0.35 + y * 0.45, 0.3, 0.85);
      label = `PAD XY · ${Math.round(x * 100)}% / ${Math.round(y * 100)}%`;
    }
  }

  return {
    transform: transforms.length > 0 ? transforms.join(' ') : 'none',
    filter: filters.length > 0 ? filters.join(' ') : 'none',
    overlayTint,
    overlayOpacity,
    label,
  };
}
