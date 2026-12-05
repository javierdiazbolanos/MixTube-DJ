import test from 'node:test';
import assert from 'node:assert/strict';
import type { Track } from './types';
import {
  analyzeAudienceVibeProfile,
  buildAudiencePortalUrl,
  buildCrowdSimilarityQueries,
  enqueueAudienceKaraokeRequest,
  enqueueRockolaRequest,
  groupSimilarTracksByStyleAndBpm,
  pickNextRockolaTrack,
  shouldPreCueNextRockolaRequest,
  syncAudienceKaraokeIntoSingerQueue,
  validateAudienceRequestPayload,
} from './rockolaEngine';

function makeTrack(overrides: Partial<Track> & { videoId: string; title: string; artist: string }): Track {
  return {
    id: `yt-${overrides.videoId}`,
    videoId: overrides.videoId,
    title: overrides.title,
    artist: overrides.artist,
    channel: overrides.channel ?? overrides.artist,
    style: overrides.style ?? 'Pop & Hits',
    bpm: overrides.bpm ?? 118,
    camelotKey: overrides.camelotKey ?? '8A',
    durationSec: overrides.durationSec ?? 210,
    thumbnail: `https://i.ytimg.com/vi/${overrides.videoId}/hqdefault.jpg`,
    fallbackArt: '/assets/mixtube-art-pop.jpg',
  };
}

test('validateAudienceRequestPayload validates rockola and requires singerName for karaoke', () => {
  const validTrack = makeTrack({
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    style: 'Pop & Hits',
    bpm: 113,
  });

  const rkRes = validateAudienceRequestPayload({
    mode: 'rockola',
    track: validTrack,
    clientRequestId: 'req_1001',
  });
  assert.equal(rkRes.ok, true);
  if (rkRes.ok) {
    assert.equal(rkRes.data.mode, 'rockola');
    assert.equal(rkRes.data.singerName, null);
    assert.equal(rkRes.data.track.videoId, 'dQw4w9WgXcQ');
  }

  const badKarRes = validateAudienceRequestPayload({
    mode: 'karaoke',
    track: validTrack,
    singerName: '   ',
    clientRequestId: 'req_1002',
  });
  assert.equal(badKarRes.ok, false);

  const okKarRes = validateAudienceRequestPayload({
    mode: 'karaoke',
    track: validTrack,
    singerName: '  Lucía  M. ',
    clientRequestId: 'req_1003',
  });
  assert.equal(okKarRes.ok, true);
  if (okKarRes.ok) {
    assert.equal(okKarRes.data.singerName, 'Lucía M.');
  }

  const badVideo = validateAudienceRequestPayload({
    mode: 'rockola',
    track: { ...validTrack, videoId: 'not-valid' },
  });
  assert.equal(badVideo.ok, false);
});

test('enqueueRockolaRequest preserves strict FIFO order and idempotency', () => {
  const t1 = makeTrack({ videoId: 'AAAAAAAAAAA', title: 'Tití Me Preguntó', artist: 'Bad Bunny', style: 'Latino & Reggaetón', bpm: 100 });
  const t2 = makeTrack({ videoId: 'BBBBBBBBBBB', title: 'Provenza', artist: 'Karol G', style: 'Latino & Reggaetón', bpm: 106 });

  const r1 = enqueueRockolaRequest([], [], {
    clientRequestId: 'cli-1',
    track: t1,
    requestedAt: 1000,
  });
  assert.equal(r1.duplicated, false);
  assert.equal(r1.queue.length, 1);

  // Duplicate retry must be ignored
  const r1Dup = enqueueRockolaRequest(r1.queue, r1.history, {
    clientRequestId: 'cli-1',
    track: t1,
    requestedAt: 1005,
  });
  assert.equal(r1Dup.duplicated, true);
  assert.equal(r1Dup.queue.length, 1);

  const r2 = enqueueRockolaRequest(r1Dup.queue, r1Dup.history, {
    clientRequestId: 'cli-2',
    track: t2,
    requestedAt: 2000,
  });
  assert.equal(r2.queue.length, 2);
  assert.equal(r2.queue[0].track.videoId, 'AAAAAAAAAAA');
  assert.equal(r2.queue[1].track.videoId, 'BBBBBBBBBBB');
  assert.equal(r2.history.length, 2);
});

test('pickNextRockolaTrack plays requested songs in exact FIFO order before switching to crowd-similar tracks', () => {
  const req1 = makeTrack({ videoId: 'REQ00000001', title: 'Primera Pedida', artist: 'Bad Bunny', style: 'Latino & Reggaetón', bpm: 98, camelotKey: '8A' });
  const req2 = makeTrack({ videoId: 'REQ00000002', title: 'Segunda Pedida', artist: 'Karol G', style: 'Latino & Reggaetón', bpm: 104, camelotKey: '8A' });

  const simMatch = makeTrack({ videoId: 'SIM00000001', title: 'Similar Latino Groove', artist: 'Feid', style: 'Latino & Reggaetón', bpm: 102, camelotKey: '9A' });
  const simMismatch = makeTrack({ videoId: 'SIM00000002', title: 'Fast Hard Techno', artist: 'Rave DJ', style: 'Techno & Club', bpm: 142, camelotKey: '2B' });

  const s1 = enqueueRockolaRequest([], [], { clientRequestId: 'c1', track: req1, requestedAt: 100 });
  const s2 = enqueueRockolaRequest(s1.queue, s1.history, { clientRequestId: 'c2', track: req2, requestedAt: 200 });

  // First AutoMix pick MUST be req1
  const pick1 = pickNextRockolaTrack({
    rockolaQueue: s2.queue,
    rockolaHistory: s2.history,
    similarPool: [simMismatch, simMatch],
    activeVideoIds: ['DECK0000000'],
    sessionPlayedIds: [],
    currentBpm: 120,
  });
  assert.equal(pick1.reason, 'requested_fifo');
  assert.equal(pick1.nextTrack?.videoId, 'REQ00000001');
  assert.equal(pick1.remainingRockolaQueue.length, 1);

  // Second AutoMix pick MUST be req2
  const pick2 = pickNextRockolaTrack({
    rockolaQueue: pick1.remainingRockolaQueue,
    rockolaHistory: s2.history,
    similarPool: [simMismatch, simMatch],
    activeVideoIds: ['REQ00000001'],
    sessionPlayedIds: ['REQ00000001'],
    currentBpm: 98,
    currentStyle: 'Latino & Reggaetón',
  });
  assert.equal(pick2.reason, 'requested_fifo');
  assert.equal(pick2.nextTrack?.videoId, 'REQ00000002');
  assert.equal(pick2.remainingRockolaQueue.length, 0);

  // Third AutoMix pick (queue empty!) MUST choose crowd-similar track matching style & BPM
  const pick3 = pickNextRockolaTrack({
    rockolaQueue: pick2.remainingRockolaQueue,
    rockolaHistory: s2.history,
    similarPool: [simMismatch, simMatch],
    activeVideoIds: ['REQ00000002'],
    sessionPlayedIds: ['REQ00000001', 'REQ00000002'],
    currentBpm: 104,
    currentStyle: 'Latino & Reggaetón',
    currentCamelotKey: '8A',
    currentArtist: 'Karol G',
  });
  assert.equal(pick3.reason, 'crowd_similar');
  assert.equal(pick3.nextTrack?.videoId, 'SIM00000001');
  assert.ok(pick3.clusterLabel?.includes('Latino & Reggaetón'));
});

test('analyzeAudienceVibeProfile and groupSimilarTracksByStyleAndBpm separate similar tracks by style and BPM', () => {
  const seeds = [
    makeTrack({ videoId: 'SEED0000001', title: 'Salsa Brava', artist: 'Marc Anthony', style: 'Latino & Reggaetón', bpm: 100 }),
    makeTrack({ videoId: 'SEED0000002', title: 'Danza Kuduro', artist: 'Don Omar', style: 'Latino & Reggaetón', bpm: 104 }),
    makeTrack({ videoId: 'SEED0000003', title: 'One More Time', artist: 'Daft Punk', style: 'House & Dance', bpm: 123 }),
  ];

  const profile = analyzeAudienceVibeProfile(seeds);
  assert.equal(profile.dominantStyles[0], 'Latino & Reggaetón');
  assert.equal(profile.medianBpm, 104);
  const queries = buildCrowdSimilarityQueries(seeds, 0);
  assert.ok(queries.length >= 2);

  const candidates = [
    makeTrack({ videoId: 'CAND0000001', title: 'Latino 1', artist: 'Ozuna', style: 'Latino & Reggaetón', bpm: 102 }),
    makeTrack({ videoId: 'CAND0000002', title: 'House 1', artist: 'Calvin Harris', style: 'House & Dance', bpm: 124 }),
    makeTrack({ videoId: 'CAND0000003', title: 'Techno 1', artist: 'Carl Cox', style: 'Techno & Club', bpm: 134 }),
  ];

  const clusters = groupSimilarTracksByStyleAndBpm(candidates, profile);
  assert.equal(clusters.length, 3);
  // Dominant audience style cluster comes first
  assert.equal(clusters[0].style, 'Latino & Reggaetón');
  assert.equal(clusters[1].style, 'House & Dance');
});

test('syncAudienceKaraokeIntoSingerQueue keeps requests deferred until Karaoke mode activates', () => {
  const t1 = makeTrack({ videoId: 'KAR00000001', title: 'Bohemian Rhapsody Karaoke', artist: 'Queen', style: 'Rock Clásico', bpm: 112 });
  const t2 = makeTrack({ videoId: 'KAR00000002', title: 'La Incondicional Karaoke', artist: 'Luis Miguel', style: 'Pop & Hits', bpm: 92 });

  const k1 = enqueueAudienceKaraokeRequest([], { clientRequestId: 'k1', singerName: 'Lucía', track: t1, requestedAt: 1000 }, false);
  const k2 = enqueueAudienceKaraokeRequest(k1.requests, { clientRequestId: 'k2', singerName: 'Mateo', track: t2, requestedAt: 2000 }, false);

  assert.equal(k2.requests[0].status, 'waiting_karaoke');
  assert.equal(k2.requests[1].status, 'waiting_karaoke');

  // While Karaoke mode is OFF, singerQueue remains untouched
  const beforeActivation = syncAudienceKaraokeIntoSingerQueue([], k2.requests, false);
  assert.equal(beforeActivation.nextSingerQueue.length, 0);
  assert.equal(beforeActivation.newlyActivatedCount, 0);

  // When DJ switches to Karaoke mode, both singers activate in exact requested order
  const afterActivation = syncAudienceKaraokeIntoSingerQueue([], k2.requests, true);
  assert.equal(afterActivation.newlyActivatedCount, 2);
  assert.equal(afterActivation.nextSingerQueue.length, 2);
  assert.equal(afterActivation.nextSingerQueue[0].singerName, 'Lucía');
  assert.equal(afterActivation.nextSingerQueue[1].singerName, 'Mateo');
  assert.equal(afterActivation.nextSingerQueue[0].isKaraokeTrack, true);

  // Calling again is idempotent (no duplicates!)
  const secondSync = syncAudienceKaraokeIntoSingerQueue(afterActivation.nextSingerQueue, k2.requests, true);
  assert.equal(secondSync.newlyActivatedCount, 0);
  assert.equal(secondSync.nextSingerQueue.length, 2);
});

test('buildAudiencePortalUrl produces clean room URL without stage/remote params', () => {
  const url = buildAudiencePortalUrl('https://mixtube.example/?stage=1&cast=1&room=ABCD', 'WXYZ');
  assert.equal(url, 'https://mixtube.example/?room=WXYZ&audience=1');
});

test('shouldPreCueNextRockolaRequest immediately cues first FIFO track not already on active deck', () => {
  const t1 = makeTrack({ videoId: 'PRE00000001', title: 'Pedido 1', artist: 'Daft Punk', bpm: 123 });
  const t2 = makeTrack({ videoId: 'PRE00000002', title: 'Pedido 2', artist: 'Dua Lipa', bpm: 103 });
  const r1 = enqueueRockolaRequest([], [], { clientRequestId: 'p1', track: t1, requestedAt: 100 });
  const r2 = enqueueRockolaRequest(r1.queue, r1.history, { clientRequestId: 'p2', track: t2, requestedAt: 200 });

  // Standby has a random demo track -> must immediately return Pedido 1
  const pick = shouldPreCueNextRockolaRequest({
    rockolaQueue: r2.queue,
    activeDeckVideoId: 'DEMO0000001',
    standbyDeckVideoId: 'DEMO0000002',
    standbyDeckPlaying: false,
    currentPreCueRequestId: null,
    isTransitioning: false,
  });
  assert.equal(pick?.track.videoId, 'PRE00000001');

  // Once standby already holds Pedido 1 with matching requestId -> returns null (no stutter reload)
  const alreadyCued = shouldPreCueNextRockolaRequest({
    rockolaQueue: r2.queue,
    activeDeckVideoId: 'DEMO0000001',
    standbyDeckVideoId: 'PRE00000001',
    standbyDeckPlaying: false,
    currentPreCueRequestId: r2.queue[0].id,
    isTransitioning: false,
  });
  assert.equal(alreadyCued, null);

  // If Pedido 1 is already playing on the active deck -> picks Pedido 2 for standby
  const secondPick = shouldPreCueNextRockolaRequest({
    rockolaQueue: r2.queue,
    activeDeckVideoId: 'PRE00000001',
    standbyDeckVideoId: 'DEMO0000002',
    standbyDeckPlaying: false,
    currentPreCueRequestId: null,
    isTransitioning: false,
  });
  assert.equal(secondPick?.track.videoId, 'PRE00000002');
});
