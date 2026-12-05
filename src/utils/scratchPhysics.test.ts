import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAutoScratchPattern,
  computeScratchKinematics,
  computeShortestAngleDelta,
  computeVideoFxStyles,
} from './scratchPhysics';

test('computeShortestAngleDelta wraps cleanly across -180/+180 boundary', () => {
  assert.equal(computeShortestAngleDelta(175, -175), 10);
  assert.equal(computeShortestAngleDelta(-175, 175), -10);
  assert.equal(computeShortestAngleDelta(30, 45), 15);
  assert.equal(computeShortestAngleDelta(90, 60), -30);
});

test('computeScratchKinematics distinguishes idle, forward, and reverse scratch velocities', () => {
  const idle = computeScratchKinematics(0.1, 100);
  assert.equal(idle.direction, 'idle');
  assert.equal(idle.intensity, 0);
  assert.equal(idle.seekDeltaSec, 0);

  const forward = computeScratchKinematics(24, 30); // 800 deg/s
  assert.equal(forward.direction, 'forward');
  assert.equal(forward.intensity, 1);
  assert.ok(forward.pitchRate > 1.5);
  assert.ok(forward.filterFreqHz > 3000);
  assert.ok(forward.seekDeltaSec > 0);

  const reverse = computeScratchKinematics(-18, 30); // -600 deg/s
  assert.equal(reverse.direction, 'reverse');
  assert.ok(reverse.intensity > 0.7 && reverse.intensity <= 1);
  assert.ok(reverse.seekDeltaSec < 0);
});

test('computeAutoScratchPattern scales beat timing accurately from BPM', () => {
  const steps120 = computeAutoScratchPattern(120); // 500ms per beat
  assert.equal(steps120.length, 6);
  assert.equal(steps120[0].delayMs, 0);
  assert.equal(steps120[0].direction, 'forward');
  assert.equal(steps120[1].direction, 'reverse');
  assert.equal(steps120[4].delayMs, 500);
});

test('computeVideoFxStyles returns neutral styles when idle and expressive transforms when scratching or using FX', () => {
  const neutral = computeVideoFxStyles({
    activeFx: null,
    xyPad: { active: false, x: 0.5, y: 0.5 },
    scratchIntensity: 0,
    scratchDirection: 'idle',
  });
  assert.equal(neutral.transform, 'none');
  assert.equal(neutral.filter, 'none');
  assert.equal(neutral.label, null);

  const scratching = computeVideoFxStyles({
    activeFx: null,
    xyPad: { active: false, x: 0.5, y: 0.5 },
    scratchIntensity: 0.8,
    scratchDirection: 'reverse',
  });
  assert.ok(scratching.transform.includes('skewX(-'));
  assert.equal(scratching.label, '← SCRATCH');

  const xyActive = computeVideoFxStyles({
    activeFx: null,
    xyPad: { active: true, x: 0.8, y: 0.7 },
    scratchIntensity: 0,
    scratchDirection: 'idle',
  });
  assert.ok(xyActive.filter.includes('hue-rotate'));
  assert.ok(xyActive.label?.startsWith('PAD XY'));

  const brake = computeVideoFxStyles({
    activeFx: 'brake',
    xyPad: { active: false, x: 0.5, y: 0.5 },
    scratchIntensity: 0,
    scratchDirection: 'idle',
  });
  assert.equal(brake.label, 'FRENO VINILO · PAUSA');
  assert.ok(brake.filter.includes('brightness(0.68)'));
});

import {
  angularVelocityToScratchSpeed,
  computePlatterDragDeltaDeg,
  createInitialScratchDspState,
  generateWaxSampleBuffer,
  stepPlatterInertia,
  stepScratchDsp,
} from './scratchDsp';

test('generateWaxSampleBuffer produces punchy normalized PCM for all 3 vinyl wax presets', () => {
  for (const preset of ['ahh', 'fresh', 'beat'] as const) {
    const pcm = generateWaxSampleBuffer(preset, 44100);
    assert.ok(pcm.length > 44100, `${preset} buffer should be > 1s`);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 1) {
      const s = pcm[i];
      assert.ok(Number.isFinite(s), `${preset} sample must be finite`);
      sumSq += s * s;
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
    const rms = Math.sqrt(sumSq / pcm.length);
    assert.ok(peak > 0.85 && peak <= 1.0, `${preset} peak should be normalized (${peak})`);
    assert.ok(rms > 0.16, `${preset} RMS should be rich and audible (${rms})`);
  }
});

test('stepScratchDsp is silent at zero velocity and outputs loud bidirectional forward/reverse audio', () => {
  const wax = generateWaxSampleBuffer('ahh', 44100);
  const state = createInitialScratchDspState();
  const block = new Float32Array(2048);

  // Stopped record -> dead silent
  state.active = true;
  state.targetVelocity = 0;
  stepScratchDsp(state, wax, block, 44100);
  assert.equal(Math.max(...block.map(Math.abs)), 0);

  // Forward whip -> playhead advances & strong audible RMS
  state.targetVelocity = 1.6;
  stepScratchDsp(state, wax, block, 44100);
  const posAfterForward = state.playhead;
  assert.ok(posAfterForward > 1000, 'forward scratch should advance playhead');
  const fwdRms = Math.sqrt(block.reduce((acc, v) => acc + v * v, 0) / block.length);
  assert.ok(fwdRms > 0.25, `forward scratch should be loud and punchy (rms=${fwdRms})`);

  // Reverse whip -> playhead moves backward & strong audible RMS
  state.targetVelocity = -1.8;
  stepScratchDsp(state, wax, block, 44100);
  const revRms = Math.sqrt(block.reduce((acc, v) => acc + v * v, 0) / block.length);
  assert.ok(revRms > 0.25, `reverse scratch should be loud and punchy (rms=${revRms})`);
});

test('computePlatterDragDeltaDeg handles both outer groove rotation and center-label linear drags smoothly', () => {
  // Outer rim clockwise drag
  const rimDelta = computePlatterDragDeltaDeg({
    prevX: 180,
    prevY: 100,
    nextX: 180,
    nextY: 120,
    centerX: 100,
    centerY: 100,
    radiusPx: 100,
  });
  assert.ok(rimDelta > 5 && rimDelta < 30);

  // Center spindle linear drag should NOT cause a 180-degree spike
  const centerDelta = computePlatterDragDeltaDeg({
    prevX: 98,
    prevY: 100,
    nextX: 106,
    nextY: 96,
    centerX: 100,
    centerY: 100,
    radiusPx: 100,
  });
  assert.ok(Math.abs(centerDelta) < 40 && centerDelta > 0);
});

test('angularVelocityToScratchSpeed and stepPlatterInertia simulate realistic backspin decay', () => {
  assert.equal(angularVelocityToScratchSpeed(0), 0);
  assert.ok(angularVelocityToScratchSpeed(440) > 1.5);
  assert.ok(angularVelocityToScratchSpeed(-440) < -1.5);

  let inertia = { angularVelocityDegPerSec: -900, coasting: true };
  let totalAngle = 0;
  for (let i = 0; i < 60; i += 1) {
    const res = stepPlatterInertia(inertia, 1 / 60);
    inertia = res.nextState;
    totalAngle += res.angleDeltaDeg;
  }
  assert.ok(totalAngle < -120, 'fast backspin should coast substantially backward');
  assert.equal(inertia.coasting, false, 'slipmat friction should eventually bring backspin to rest');
});

