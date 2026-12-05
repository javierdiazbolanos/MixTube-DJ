import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOMIX_PRESETS,
  YOUTUBE_ENDSCREEN_GUARD_SEC,
  applyAutoMixPreset,
  computeAutoBassSwapEq,
  computeAutoMixSyncPlan,
  computeBpmCompatibilityScore,
  computeSafeMixTriggerSec,
  computeSmartCueInSec,
  isInEndScreenDangerZone,
  pickNextVideoTransitionMode,
  shouldPreCueNextTrack,
} from './automixEngine';
import type { AutoMixConfig } from '../types/dj';

test('computeSafeMixTriggerSec guarantees transitions finish before YouTube end-screen cards', () => {
  // With 8s transition + 22s guard = 30s minimum, even if user chose 15s
  const safe = computeSafeMixTriggerSec({
    duration: 240,
    triggerBeforeEndSec: 15,
    transitionSeconds: 8,
    avoidEndScreens: true,
  });
  assert.equal(safe, 8 + YOUTUBE_ENDSCREEN_GUARD_SEC);

  // Respects user's larger choice (45s > 30s)
  const larger = computeSafeMixTriggerSec({
    duration: 240,
    triggerBeforeEndSec: 45,
    transitionSeconds: 8,
    avoidEndScreens: true,
  });
  assert.equal(larger, 45);

  // Caps gracefully on short 50s tracks so at least ~52% plays
  const shortTrack = computeSafeMixTriggerSec({
    duration: 50,
    triggerBeforeEndSec: 45,
    transitionSeconds: 8,
    avoidEndScreens: true,
  });
  assert.equal(shortTrack, 24);

  // When guard is disabled, respects requested trigger
  const unguarded = computeSafeMixTriggerSec({
    duration: 240,
    triggerBeforeEndSec: 15,
    transitionSeconds: 8,
    avoidEndScreens: false,
  });
  assert.equal(unguarded, 15);
});

test('shouldPreCueNextTrack triggers silently ahead of mix window and never duplicates', () => {
  // 240s track, trigger=32s, transition=8s => effectiveTrigger=32s, pre-cue window starts at 46s left (t=194s)
  assert.equal(
    shouldPreCueNextTrack({
      enabled: true,
      isTransitioning: false,
      alreadyPreCuedForActive: false,
      activePlaying: true,
      currentTime: 198, // 42s remaining
      duration: 240,
      triggerBeforeEndSec: 32,
      transitionSeconds: 8,
      avoidEndScreens: true,
    }),
    true,
  );

  // Too early (100s remaining)
  assert.equal(
    shouldPreCueNextTrack({
      enabled: true,
      isTransitioning: false,
      alreadyPreCuedForActive: false,
      activePlaying: true,
      currentTime: 140,
      duration: 240,
      triggerBeforeEndSec: 32,
      transitionSeconds: 8,
      avoidEndScreens: true,
    }),
    false,
  );

  // Already pre-cued => false
  assert.equal(
    shouldPreCueNextTrack({
      enabled: true,
      isTransitioning: false,
      alreadyPreCuedForActive: true,
      activePlaying: true,
      currentTime: 200,
      duration: 240,
      triggerBeforeEndSec: 32,
      transitionSeconds: 8,
      avoidEndScreens: true,
    }),
    false,
  );
});

test('isInEndScreenDangerZone detects YouTube final 20s window cleanly', () => {
  assert.equal(isInEndScreenDangerZone(222, 240, true), true); // 18s left
  assert.equal(isInEndScreenDangerZone(210, 240, true), false); // 30s left
  assert.equal(isInEndScreenDangerZone(225, 240, false), false); // disabled
  assert.equal(isInEndScreenDangerZone(25, 35, true), false); // very short clip ignored
});

test('computeSmartCueInSec skips silent/logo intros scaled by duration', () => {
  assert.equal(computeSmartCueInSec(240, false), 0);
  assert.equal(computeSmartCueInSec(60, true), 0);
  assert.equal(computeSmartCueInSec(120, true), 6);
  assert.equal(computeSmartCueInSec(200, true), 10);
  assert.equal(computeSmartCueInSec(280, true), 14);
});

test('computeAutoBassSwapEq swaps low frequencies cleanly across midpoint and resets at 1.0', () => {
  const start = computeAutoBassSwapEq(0.1);
  assert.equal(start.outgoingEq.low, 0);
  assert.equal(start.incomingEq.low, -0.85);

  const mid = computeAutoBassSwapEq(0.5);
  assert.ok(mid.outgoingEq.low < -0.3 && mid.outgoingEq.low > -0.6);
  assert.ok(mid.incomingEq.low < -0.3 && mid.incomingEq.low > -0.6);

  const late = computeAutoBassSwapEq(0.85);
  assert.equal(late.outgoingEq.low, -0.88);
  assert.equal(late.incomingEq.low, 0);

  const end = computeAutoBassSwapEq(1);
  assert.deepEqual(end.outgoingEq, { low: 0, mid: 0, high: 0 });
  assert.deepEqual(end.incomingEq, { low: 0, mid: 0, high: 0 });
});

test('computeAutoMixSyncPlan and BPM compatibility score handle natural range and half/double time', () => {
  const close = computeAutoMixSyncPlan(126, 120, true);
  assert.equal(close.startRate, 1.05);

  const wide = computeAutoMixSyncPlan(145, 100, true);
  assert.equal(wide.startRate, 1.1); // clamped to natural vocal-safe max

  const doubleTime = computeAutoMixSyncPlan(140, 70, true);
  assert.equal(doubleTime.startRate, 1);
  assert.equal(doubleTime.matchedBpmDelta, 0);

  assert.equal(computeBpmCompatibilityScore(124, 124), 100);
  assert.equal(computeBpmCompatibilityScore(140, 70), 100);
  assert.ok(computeBpmCompatibilityScore(124, 126) > computeBpmCompatibilityScore(124, 98));
});

test('applyAutoMixPreset and video mode rotation configure coherent beginner settings', () => {
  const base: AutoMixConfig = {
    enabled: true,
    source: 'style',
    style: 'House & Dance',
    customRadioSeed: '',
    customRadioMode: 'style',
    bpmMin: 118,
    bpmMax: 130,
    preset: 'party_dynamic',
    energyCurve: 'build_up',
    transitionSeconds: 8,
    triggerBeforeEndSec: 32,
    playlistTitle: null,
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: true,
    autoRotateVideoMode: true,
    smartBpmOrder: true,
    noRepeatSession: true,
  };

  const express = applyAutoMixPreset(base, 'radio_express');
  assert.equal(express.transitionSeconds, AUTOMIX_PRESETS.radio_express.transitionSeconds);
  assert.equal(express.triggerBeforeEndSec, 45);
  assert.equal(express.avoidEndScreens, true);

  assert.equal(pickNextVideoTransitionMode('dissolve', 'party_dynamic'), 'zoom');
  assert.equal(pickNextVideoTransitionMode('zoom', 'party_dynamic'), 'wipe');
  assert.equal(pickNextVideoTransitionMode('wipe', 'party_dynamic'), 'dissolve');
});
