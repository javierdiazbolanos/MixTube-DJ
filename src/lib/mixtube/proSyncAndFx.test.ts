import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTempoGlideSchedule,
  computeDualDeckTransitionSync,
  computeSubtlePhaseLockOffsetSec,
  computeSubtleSyncPlan,
  findClosestMusicalTempoMatch,
} from './proSyncEngine';
import { PcmRingBuffer } from './audioAnalyzerEngine';
import { formatLoopBeats, isBeatRollLength, stepLoopBeats } from './automixEngine';
import { computeVideoFxStyles, type DjEffectId, type XyPadMode } from '../../utils/scratchPhysics';

test('findClosestMusicalTempoMatch recognizes 1x, double-time (2x), and half-time (0.5x)', () => {
  const direct = findClosestMusicalTempoMatch(122, 126, true);
  assert.equal(direct.multiplier, 1);

  const doubleTime = findClosestMusicalTempoMatch(70, 140, true);
  assert.equal(doubleTime.multiplier, 2);
  assert.equal(doubleTime.bpmDiff, 0);

  const halfTime = findClosestMusicalTempoMatch(168, 84, true);
  assert.equal(halfTime.multiplier, 0.5);
  assert.equal(halfTime.bpmDiff, 0);
});

test('computeSubtleSyncPlan stays within vocal-safe clamp and matches close BPMs accurately', () => {
  const close = computeSubtleSyncPlan(120, 124.8, { maxDriftRatio: 0.08 });
  assert.equal(close.wasSoftClamped, false);
  assert.ok(Math.abs(close.targetRate - 1.04) <= 0.005);
  assert.ok(close.residualBpmDiff <= 0.8);

  // Large BPM gap should soft-clamp to protect vocals
  const wide = computeSubtleSyncPlan(96, 128, { maxDriftRatio: 0.08 });
  assert.equal(wide.wasSoftClamped, true);
  assert.ok(wide.targetRate <= 1.08 && wide.targetRate >= 0.92);
});

test('computeDualDeckTransitionSync uses Meet-in-the-Middle bridge for wider BPM gaps', () => {
  // Close BPM: outgoing stays untouched, incoming locks cleanly
  const close = computeDualDeckTransitionSync({
    outgoingBaseBpm: 124,
    outgoingCurrentRate: 1,
    incomingBaseBpm: 128,
    enabled: true,
  });
  assert.equal(close.outgoingTargetRate, 1);
  assert.ok(close.incomingStartRate < 1 && close.incomingStartRate >= 0.935);

  // Wider BPM (118 -> 132 = ~11.8% gap): outgoing nudges up gently (<= +2.5%), incoming nudges down (<= -6.5%)
  const wide = computeDualDeckTransitionSync({
    outgoingBaseBpm: 118,
    outgoingCurrentRate: 1,
    incomingBaseBpm: 132,
    enabled: true,
    maxIncomingDrift: 0.065,
    maxOutgoingDrift: 0.025,
  });
  assert.ok(wide.outgoingTargetRate > 1 && wide.outgoingTargetRate <= 1.025);
  assert.ok(wide.incomingStartRate < 1 && wide.incomingStartRate >= 0.935);
  assert.equal(wide.incomingNaturalRate, 1);
});

test('buildTempoGlideSchedule generates smooth monotonic cosine S-curve ending at target rate', () => {
  const steps = buildTempoGlideSchedule(1.06, 1.0, 1200, 6);
  assert.equal(steps.length, 6);
  assert.equal(steps[steps.length - 1].isFinal, true);
  assert.equal(steps[steps.length - 1].rate, 1);
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(steps[i].rate <= steps[i - 1].rate + 0.0001);
    assert.ok(steps[i].delayMs > steps[i - 1].delayMs);
  }
});

test('computeSubtlePhaseLockOffsetSec ignores <28ms jitter and aligns larger drift', () => {
  // At 120 BPM, 1 beat = 0.5s. 10.005s vs 20.000s is only 5ms off -> should return 0
  const tiny = computeSubtlePhaseLockOffsetSec({
    masterTimeSec: 10.005,
    masterEffectiveBpm: 120,
    slaveTimeSec: 20.0,
    slaveEffectiveBpm: 120,
  });
  assert.equal(tiny, 0);

  // 10.15s vs 20.00s -> +0.15s phase offset
  const drift = computeSubtlePhaseLockOffsetSec({
    masterTimeSec: 10.15,
    masterEffectiveBpm: 120,
    slaveTimeSec: 20.0,
    slaveEffectiveBpm: 120,
  });
  assert.ok(Math.abs(drift - 0.15) < 0.01);
});

test('PcmRingBuffer preserves chronological order across circular wrap-around and detects audio', () => {
  const sr = 8000;
  const ring = new PcmRingBuffer(0.5, sr); // 4000 samples capacity
  assert.equal(ring.hasAudio(), false);

  // Write 5500 samples so it wraps past 4000
  const chunk = new Float32Array(5500);
  for (let i = 0; i < 5500; i += 1) {
    chunk[i] = 0.5;
  }
  ring.write(chunk);
  assert.equal(ring.hasAudio(), true);

  const snap = ring.extractRecent(0.2); // 1600 samples
  assert.equal(snap.length, 1600);
  // First and last samples are ramped by 4ms de-click envelope, middle samples remain 0.5
  assert.ok(Math.abs(snap[0]) < 0.1);
  assert.ok(Math.abs(snap[800] - 0.5) < 0.001);
  assert.ok(Math.abs(snap[1599]) < 0.1);
});

test('YouDJ Beat Repeat supports 1/16 down-step and classifies 1/16 as beat roll', () => {
  assert.equal(stepLoopBeats(0.125, -1), 0.0625);
  assert.equal(stepLoopBeats(0.0625, -1), 0.0625);
  assert.equal(stepLoopBeats(0.0625, 1), 0.125);
  assert.equal(formatLoopBeats(0.0625), '1/16');
  assert.equal(isBeatRollLength(0.0625), true);
  assert.equal(isBeatRollLength(2), false);
});

test('computeVideoFxStyles handles all new zero-GPU FX and 4 XY pad modes without heavy blur filters', () => {
  const newFx: DjEffectId[] = [
    'brake',
    'backspin',
    'trance_gate',
    'echo_freeze',
    'bass_drop',
    'wash_out',
    'halftime',
  ];
  for (const fx of newFx) {
    const res = computeVideoFxStyles({
      activeFx: fx,
      xyPad: { active: false, x: 0.5, y: 0.5 },
      scratchIntensity: 0,
      scratchDirection: 'idle',
      fxPulsePhase: 0.8,
    });
    assert.ok(res.label && res.label.length > 0, `Expected label for ${fx}`);
    assert.equal(res.filter.includes('blur('), false, `Expected zero heavy CSS blur filter for ${fx}`);
  }

  const xyModes: XyPadMode[] = ['filter_echo', 'beat_repeat', 'trance_gate', 'dub_pitch'];
  for (const mode of xyModes) {
    const res = computeVideoFxStyles({
      activeFx: null,
      xyPad: { active: true, x: 0.82, y: 0.75, mode },
      scratchIntensity: 0,
      scratchDirection: 'idle',
      fxPulsePhase: 0,
    });
    assert.ok(res.label && res.label.length > 0, `Expected label for XY mode ${mode}`);
    assert.equal(res.filter.includes('blur('), false);
  }
});
