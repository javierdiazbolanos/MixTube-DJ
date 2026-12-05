import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OVERLAY_ENTER_MS,
  OVERLAY_EXIT_MS,
  OVERLAY_VISIBLE_MS,
  computeDeckAudioLevels,
  computeEffectiveBpm,
  computeSyncRate,
  computeVideoTransitionStyles,
  createOverlayState,
  formatTimecode,
  getDominantDeck,
  parseArtistAndTitle,
  parseYouTubeInput,
  pickNextAutoMixTrack,
  shouldTriggerAutoMix,
  tickOverlayLifecycle,
  triggerTrackOverlay,
} from './djEngine';
import { CURATED_TRACKS } from '../data/catalog';

test('equal-power crossfade maintains constant loudness at center and isolates ends', () => {
  const fullA = computeDeckAudioLevels({
    crossfader: 0,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
  });
  assert.equal(fullA.ytVolumeA, 100);
  assert.equal(fullA.ytVolumeB, 0);

  const fullB = computeDeckAudioLevels({
    crossfader: 1,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
  });
  assert.equal(fullB.ytVolumeA, 0);
  assert.equal(fullB.ytVolumeB, 100);

  const center = computeDeckAudioLevels({
    crossfader: 0.5,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
  });
  assert.equal(center.ytVolumeA, 71);
  assert.equal(center.ytVolumeB, 71);

  const mutedMaster = computeDeckAudioLevels({
    crossfader: 0.5,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
    masterMuted: true,
  });
  assert.equal(mutedMaster.ytVolumeA, 0);
  assert.equal(mutedMaster.ytVolumeB, 0);
});

test('video transition styles compute dissolve, wipe, zoom, and cut accurately', () => {
  const dissolve = computeVideoTransitionStyles(0.35, 'dissolve');
  assert.ok(Math.abs(dissolve.layerA.opacity - 0.65) < 0.001);
  assert.ok(Math.abs(dissolve.layerB.opacity - 0.35) < 0.001);

  const wipe = computeVideoTransitionStyles(0.4, 'wipe');
  assert.equal(wipe.layerB.clipPath, 'inset(0 0 0 60%)');
  assert.equal(wipe.layerB.zIndex, 2);

  const cutLeft = computeVideoTransitionStyles(0.49, 'cut');
  assert.equal(cutLeft.layerA.opacity, 1);
  assert.equal(cutLeft.layerB.opacity, 0);

  const cutRight = computeVideoTransitionStyles(0.5, 'cut');
  assert.equal(cutRight.layerA.opacity, 0);
  assert.equal(cutRight.layerB.opacity, 1);

  const zoom = computeVideoTransitionStyles(0.5, 'zoom');
  assert.equal(zoom.layerA.opacity, 0.5);
  assert.equal(zoom.layerB.opacity, 0.5);
  assert.ok(zoom.layerA.transform.startsWith('scale('));
});

test('YouTube URL parser handles watch, short, playlist, shorts, search, and rejects non-YouTube URLs', () => {
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/watch?v=FGBhQbmPwH8'), {
    kind: 'video',
    videoId: 'FGBhQbmPwH8',
  });

  assert.deepEqual(parseYouTubeInput('https://youtu.be/kJQP7kiw5Fk'), {
    kind: 'video',
    videoId: 'kJQP7kiw5Fk',
  });

  assert.deepEqual(
    parseYouTubeInput('https://www.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i'),
    {
      kind: 'playlist',
      playlistId: 'PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i',
    },
  );

  assert.deepEqual(parseYouTubeInput('https://example.com/malicious'), {
    kind: 'invalid',
  });

  assert.deepEqual(parseYouTubeInput('daft punk house mix'), {
    kind: 'search',
    query: 'daft punk house mix',
  });

  assert.deepEqual(parseYouTubeInput('   '), {
    kind: 'invalid',
  });
});

test('parseArtistAndTitle extracts clean broadcast title and artist without video clutter', () => {
  const parsed = parseArtistAndTitle('Daft Punk - One More Time (Official Video)', 'Daft Punk');
  assert.equal(parsed.artist, 'Daft Punk');
  assert.equal(parsed.title, 'One More Time');

  const fallback = parseArtistAndTitle('Midnight Groove [Official Audio]', 'Studio Records Official');
  assert.equal(fallback.artist, 'Studio Records');
  assert.equal(fallback.title, 'Midnight Groove');
});

test('broadcast lower-third lifecycle enters, stays visible for 1 minute, then fades out automatically', () => {
  const track = CURATED_TRACKS[0];
  const initial = createOverlayState();
  assert.equal(initial.phase, 'hidden');

  const t0 = 10_000;
  const triggered = triggerTrackOverlay(track, 'A', t0, 'House & Dance');
  assert.equal(triggered.phase, 'entering');
  assert.equal(triggered.visibleDurationMs, 60_000);

  const entering = tickOverlayLifecycle(triggered, t0 + OVERLAY_ENTER_MS - 100);
  assert.equal(entering.phase, 'entering');

  const visibleMid = tickOverlayLifecycle(triggered, t0 + 30_000);
  assert.equal(visibleMid.phase, 'visible');

  const stillVisibleBeforeMinute = tickOverlayLifecycle(triggered, t0 + OVERLAY_VISIBLE_MS - 1);
  assert.equal(stillVisibleBeforeMinute.phase, 'visible');

  // Exactly at 1 minute (60,000ms), automatic fade-out begins
  const exitingAtOneMinute = tickOverlayLifecycle(triggered, t0 + OVERLAY_VISIBLE_MS);
  assert.equal(exitingAtOneMinute.phase, 'exiting');

  // After exit transition completes, banner is hidden
  const hiddenAfterExit = tickOverlayLifecycle(
    triggered,
    t0 + OVERLAY_VISIBLE_MS + OVERLAY_EXIT_MS + 10,
  );
  assert.equal(hiddenAfterExit.phase, 'hidden');
});

test('AutoMix triggers before end and selects next non-repeating track by queue or style', () => {
  assert.equal(
    shouldTriggerAutoMix({
      enabled: true,
      isTransitioning: false,
      activePlaying: true,
      currentTime: 225,
      duration: 240,
      triggerBeforeEndSec: 15,
    }),
    true,
  );

  assert.equal(
    shouldTriggerAutoMix({
      enabled: true,
      isTransitioning: false,
      activePlaying: true,
      currentTime: 100,
      duration: 240,
      triggerBeforeEndSec: 15,
    }),
    false,
  );

  const queuePick = pickNextAutoMixTrack({
    queue: [CURATED_TRACKS[1], CURATED_TRACKS[2]],
    stylePool: CURATED_TRACKS,
    activeVideoIds: [CURATED_TRACKS[0].videoId],
    recentVideoIds: [],
    preferredStyle: 'House & Dance',
  });
  assert.equal(queuePick.nextTrack?.videoId, CURATED_TRACKS[1].videoId);
  assert.equal(queuePick.remainingQueue.length, 1);

  const stylePick = pickNextAutoMixTrack({
    queue: [],
    stylePool: CURATED_TRACKS,
    activeVideoIds: [CURATED_TRACKS[0].videoId],
    recentVideoIds: [CURATED_TRACKS[1].videoId],
    preferredStyle: 'House & Dance',
  });
  assert.equal(stylePick.nextTrack?.style, 'House & Dance');
  assert.notEqual(stylePick.nextTrack?.videoId, CURATED_TRACKS[0].videoId);
  assert.notEqual(stylePick.nextTrack?.videoId, CURATED_TRACKS[1].videoId);
});

test('BPM sync, timecode formatting, and dominant deck helpers behave accurately', () => {
  assert.equal(formatTimecode(0), '00:00');
  assert.equal(formatTimecode(185), '03:05');
  assert.equal(computeEffectiveBpm(120, 1.05), 126);
  assert.equal(computeSyncRate(120, 126), 1.05);
  assert.equal(computeSyncRate(100, 180), 1.25); // clamped
  assert.equal(getDominantDeck(0.2, true, true), 'A');
  assert.equal(getDominantDeck(0.8, true, true), 'B');
  assert.equal(getDominantDeck(0.5, false, true), 'B');
});
