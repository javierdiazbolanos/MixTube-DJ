import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areCamelotKeysCompatible,
  buildBpmRangeQuery,
  buildCustomRadioQuery,
  computeAutoLoopBounds,
  computeBeatGridMarkers,
  computeDeckAudioLevels,
  computeEnergyFlowScore,
  computeHarmonicScore,
  computePhaseAlignment,
  countUnplayedTracksInStyle,
  estimateSmartBpmFromText,
  formatLoopBeats,
  generateTrackEnvelope,
  isBeatRollLength,
  isBpmInRange,
  isBpmMatched,
  orderAutoListForDisplay,
  pickNextAutoMixTrack,
  sampleBeatSyncedAmplitude,
  sanitizeCustomSeed,
  stepLoopBeats,
} from './index';
import type { Track } from './types';

function mockTrack(
  videoId: string,
  artist: string,
  bpm: number,
  camelotKey: Track['camelotKey'],
  durationSec = 220,
): Track {
  return {
    id: `yt-${videoId}`,
    videoId,
    title: `Track ${videoId}`,
    artist,
    channel: artist,
    style: 'House & Dance',
    bpm,
    camelotKey,
    durationSec,
    thumbnail: '',
    fallbackArt: '',
  };
}

test('Camelot harmonic engine checks exact, relative A/B, and adjacent 12<->1 wraparound', () => {
  assert.equal(areCamelotKeysCompatible('8A', '8A'), true);
  assert.equal(areCamelotKeysCompatible('8A', '8B'), true);
  assert.equal(areCamelotKeysCompatible('8A', '9A'), true);
  assert.equal(areCamelotKeysCompatible('12A', '1A'), true);
  assert.equal(areCamelotKeysCompatible('8A', '3A'), false);

  assert.ok(computeHarmonicScore('8A', '8B') > computeHarmonicScore('8A', '3A'));
  assert.ok(computeHarmonicScore('12A', '1A') >= 90);
});

test('Energy curve scoring favors build-up progression and chill tempos accurately', () => {
  const buildUpFaster = computeEnergyFlowScore(120, 124, 'build_up');
  const buildUpSlower = computeEnergyFlowScore(120, 114, 'build_up');
  assert.ok(buildUpFaster > buildUpSlower);

  const chillSlow = computeEnergyFlowScore(110, 104, 'chill');
  const chillFast = computeEnergyFlowScore(110, 132, 'chill');
  assert.ok(chillSlow > chillFast);
});

test('Zero-Repeat Event Engine plays every unique track once, avoids back-to-back artists, then uses FIFO oldest fallback', () => {
  const pool: Track[] = [
    mockTrack('t1', 'Daft Punk', 123, '10B'),
    mockTrack('t2', 'Daft Punk', 124, '10B'), // Same artist as t1 -> should be deprioritized right after t1
    mockTrack('t3', 'Avicii', 124, '10A'),
    mockTrack('t4', 'Calvin Harris', 126, '10B'),
    mockTrack('t5', 'David Guetta', 125, '5A'),
  ];

  // After playing t1 (Daft Punk), should pick a different artist (not t2 Daft Punk)
  const firstPick = pickNextAutoMixTrack({
    queue: [],
    stylePool: pool,
    activeVideoIds: ['t1'],
    recentVideoIds: ['t1'],
    preferredStyle: 'House & Dance',
    currentBpm: 123,
    currentCamelotKey: '10B',
    currentArtist: 'Daft Punk',
    smartBpmOrder: true,
    noRepeatSession: true,
  });
  assert.notEqual(firstPick.nextTrack?.artist, 'Daft Punk');
  assert.equal(firstPick.poolExhausted, false);

  // Full event walk: verify NO track repeats until all 5 are played
  const played: string[] = ['t1'];
  let active = 't1';
  let currentArtist = 'Daft Punk';
  for (let i = 0; i < 4; i += 1) {
    const res = pickNextAutoMixTrack({
      queue: [],
      stylePool: pool,
      activeVideoIds: [active],
      recentVideoIds: played,
      preferredStyle: 'House & Dance',
      currentBpm: 124,
      currentArtist,
      smartBpmOrder: true,
      noRepeatSession: true,
    });
    assert.ok(res.nextTrack);
    assert.equal(played.includes(res.nextTrack.videoId), false);
    played.push(res.nextTrack.videoId);
    active = res.nextTrack.videoId;
    currentArtist = res.nextTrack.artist;
  }

  assert.equal(new Set(played).size, 5);
  assert.equal(
    countUnplayedTracksInStyle({
      stylePool: pool,
      preferredStyle: 'House & Dance',
      activeVideoIds: [active],
      sessionPlayedIds: played,
    }),
    0,
  );

  // Once 100% exhausted, fallback picks the OLDEST played song ('t1'), never a recent one
  const fifoFallback = pickNextAutoMixTrack({
    queue: [],
    stylePool: pool,
    activeVideoIds: [active],
    recentVideoIds: played,
    preferredStyle: 'House & Dance',
    noRepeatSession: true,
  });
  assert.equal(fifoFallback.poolExhausted, true);
  assert.equal(fifoFallback.nextTrack?.videoId, 't1');
});

test('Auto-Loop bounds compute beat-accurate loop windows and multi-curve crossfader behaves properly', () => {
  // At 120 BPM, 1 beat = 0.5s, 8 beats = 4.0s
  const loop8 = computeAutoLoopBounds(30, 120, 8, 240);
  assert.equal(loop8.active, true);
  assert.equal(loop8.startSec, 30);
  assert.equal(loop8.endSec, 34);

  assert.equal(isBpmMatched(123, 124), true);
  assert.equal(isBpmMatched(140, 70), true);
  assert.equal(isBpmMatched(123, 130), false);

  // Fast cut curve opens B rapidly near 0.12
  const fastCut = computeDeckAudioLevels({
    crossfader: 0.2,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
    curve: 'fast_cut',
  });
  assert.equal(fastCut.ytVolumeA, 100);
  assert.equal(fastCut.ytVolumeB, 100);

  // Club punch stays fuller at center than equal power (71)
  const clubCenter = computeDeckAudioLevels({
    crossfader: 0.5,
    volumeA: 1,
    volumeB: 1,
    masterVolume: 1,
    curve: 'club_punch',
  });
  assert.ok(clubCenter.ytVolumeA > 71 && clubCenter.ytVolumeB > 71);
});

test('YouDJ Loop engine steps cleanly from 1/16 to 32 beats and preserves anchor on live resize', () => {
  assert.equal(formatLoopBeats(0.0625), '1/16');
  assert.equal(formatLoopBeats(0.125), '1/8');
  assert.equal(formatLoopBeats(0.25), '1/4');
  assert.equal(formatLoopBeats(0.5), '1/2');
  assert.equal(formatLoopBeats(4), '4');
  assert.equal(formatLoopBeats(32), '32');

  // Step down from 4 -> 2 -> 1 -> 1/2 -> 1/4 -> 1/8 -> 1/16 (clamped at 1/16)
  let b = stepLoopBeats(4, -1);
  assert.equal(b, 2);
  b = stepLoopBeats(b, -1);
  assert.equal(b, 1);
  b = stepLoopBeats(b, -1);
  assert.equal(b, 0.5);
  b = stepLoopBeats(b, -1);
  assert.equal(b, 0.25);
  b = stepLoopBeats(b, -1);
  assert.equal(b, 0.125);
  b = stepLoopBeats(b, -1);
  assert.equal(b, 0.0625);
  assert.equal(stepLoopBeats(0.0625, -1), 0.0625);

  // Step up to 32 (clamped at 32)
  assert.equal(stepLoopBeats(16, 1), 32);
  assert.equal(stepLoopBeats(32, 1), 32);

  // Beat-roll detection for <= 1 beat
  assert.equal(isBeatRollLength(0.0625), true);
  assert.equal(isBeatRollLength(0.125), true);
  assert.equal(isBeatRollLength(1), true);
  assert.equal(isBeatRollLength(2), false);

  // Dynamic anchor resize at 120 BPM (1 beat = 0.5s): 4 beats = 2.0s, resized to 1/4 = 0.125s keeping startSec=40
  const loop4 = computeAutoLoopBounds(40, 120, 4, 220);
  assert.equal(loop4.startSec, 40);
  assert.equal(loop4.endSec, 42);
  const resizedQuarter = computeAutoLoopBounds(41.2, 120, 0.25, 220, loop4.startSec);
  assert.equal(resizedQuarter.startSec, 40);
  assert.equal(resizedQuarter.endSec, 40.125);

  // 32 beats at 120 BPM = 16.0s
  const loop32 = computeAutoLoopBounds(20, 120, 32, 220);
  assert.equal(loop32.endSec - loop32.startSec, 16);
});

test('Zero-GPU BeatGridEngine computes deterministic envelopes, 4-beat downbeats, and exact phase alignment', () => {
  const env1 = generateTrackEnvelope('FGBhQbmPwH8', 120);
  const env2 = generateTrackEnvelope('FGBhQbmPwH8', 120);
  assert.equal(env1.length, 120);
  assert.equal(env1[15], env2[15]);

  const amp = sampleBeatSyncedAmplitude(env1, 10, 200, 120);
  assert.ok(amp.outer >= amp.inner && amp.outer <= 1 && amp.inner > 0);

  // At 120 BPM (0.5s/beat), an 8s window contains ~16 beats with downbeats every 4 beats
  const markers = computeBeatGridMarkers(10, 120, 8);
  assert.ok(markers.length >= 15 && markers.length <= 18);
  assert.ok(markers.some((m) => m.isDownbeat && Math.abs(m.xRatio - 0.5) < 0.01));

  // Perfectly aligned at 120 BPM (both exactly on a beat boundary)
  const inPhase = computePhaseAlignment({ timeA: 10.0, bpmA: 120, timeB: 24.0, bpmB: 120 });
  assert.equal(inPhase.aligned, true);
  assert.equal(inPhase.phaseDeltaMs, 0);

  // Deck B ahead by +150ms (0.3 beats at 120 BPM) -> suggested nudge pulls B back -0.15s
  const offPhase = computePhaseAlignment({ timeA: 10.0, bpmA: 120, timeB: 10.15, bpmB: 120 });
  assert.equal(offPhase.aligned, false);
  assert.equal(offPhase.phaseDeltaMs, 150);
  assert.equal(offPhase.suggestedNudgeBSec, -0.15);
});

test('Flexible AutoList Engine builds paginated style/artist/BPM queries and filters AutoMix by BPM or same artist', () => {
  // Sanitization strips control chars and excessive whitespace
  assert.equal(sanitizeCustomSeed('  Salsa\n  Clásica\t90s  '), 'Salsa Clásica 90s');

  // Paginated queries vary per page and match mode
  const styleQ0 = buildCustomRadioQuery('Cumbia', 'style', 0);
  const styleQ1 = buildCustomRadioQuery('Cumbia', 'style', 1);
  assert.notEqual(styleQ0, styleQ1);
  assert.ok(styleQ0.toLowerCase().includes('cumbia'));

  const similarQ = buildCustomRadioQuery('Luis Miguel', 'similar', 0);
  assert.ok(similarQ.toLowerCase().includes('luis miguel'));

  const bpmQ = buildBpmRangeQuery(94, 108, 0);
  assert.ok(bpmQ.length > 10);

  // Genre-aware smart BPM estimation
  const salsaBpm = estimateSmartBpmFromText('Salsa clásica romántica', 'vid1');
  assert.ok(salsaBpm >= 92 && salsaBpm <= 108);
  const merengueBpm = estimateSmartBpmFromText('Merengue fiesta', 'vid2');
  assert.ok(merengueBpm >= 138 && merengueBpm <= 166);
  const jazzBpm = estimateSmartBpmFromText('Jazz lounge cena', 'vid3');
  assert.ok(jazzBpm >= 74 && jazzBpm <= 98);

  // BPM range check (exact and half/double time)
  assert.equal(isBpmInRange(100, 92, 110, false), true);
  assert.equal(isBpmInRange(130, 92, 110, false), false);
  assert.equal(isBpmInRange(65, 124, 136, true), true);

  // pickNextAutoMixTrack respects bpmRange across mixed-style pools
  const mixedPool: Track[] = [
    { ...mockTrack('slow1', 'Sade', 88, '6A'), style: 'Synthwave & Chill' },
    { ...mockTrack('mid1', 'Marc Anthony', 98, '8A'), style: 'Latino & Reggaetón' },
    { ...mockTrack('fast1', 'Calvin Harris', 128, '10A'), style: 'House & Dance' },
  ];
  const bpmPick = pickNextAutoMixTrack({
    queue: [],
    stylePool: mixedPool,
    activeVideoIds: [],
    recentVideoIds: [],
    bpmRange: [94, 106],
    currentBpm: 100,
    smartBpmOrder: true,
  });
  assert.equal(bpmPick.nextTrack?.videoId, 'mid1');

  // pickNextAutoMixTrack allows consecutive same-artist tracks when allowSameArtist=true ("Mismo Artista")
  const artistPool: Track[] = [
    mockTrack('lm1', 'Luis Miguel', 100, '7A'),
    mockTrack('lm2', 'Luis Miguel', 102, '7A'),
    mockTrack('other1', 'Otro Artista', 145, '1A'),
  ];
  const artistPick = pickNextAutoMixTrack({
    queue: [],
    stylePool: artistPool,
    activeVideoIds: ['lm1'],
    recentVideoIds: ['lm1'],
    currentArtist: 'Luis Miguel',
    currentBpm: 100,
    smartBpmOrder: true,
    allowSameArtist: true,
  });
  assert.equal(artistPick.nextTrack?.videoId, 'lm2');
});

test('orderAutoListForDisplay places Next track first, then Ready, active Decks, and Played tracks last without duplicates', () => {
  const tracks: Track[] = [
    mockTrack('k1', 'TWICE', 122, '8A'),
    mockTrack('k2', 'aespa', 124, '9A'),
    mockTrack('k3', 'BLACKPINK', 126, '10A'),
    mockTrack('k4', 'NewJeans', 120, '7A'),
    mockTrack('k2', 'aespa', 124, '9A'), // duplicate should be ignored
    mockTrack('k5', 'BTS', 118, '6A'),
  ];

  const ordered = orderAutoListForDisplay({
    tracks,
    nextVideoId: 'k4',
    activeVideoIdA: 'k1',
    activeVideoIdB: null,
    playedIds: ['k2'],
  });

  assert.equal(ordered.length, 5);
  assert.deepEqual(
    ordered.map((i) => [i.track.videoId, i.status]),
    [
      ['k4', 'next'],
      ['k3', 'ready'],
      ['k5', 'ready'],
      ['k1', 'deckA'],
      ['k2', 'played'],
    ],
  );
});



