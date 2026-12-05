import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CURATED_TRACKS, MUSIC_STYLES } from '../../data/catalog';
import { APPLAUSE_AUDIO_PATHS } from '../../utils/djAudioFx';
import { buildInitialSessionPlan, shuffleWithSeed } from './sessionSeed';
import {
  AUTO_ADVANCE_FAREWELL_MS,
  buildKaraokeSearchQuery,
  buildSingerAnnouncement,
  buildSingerFarewell,
  decideKaraokeTrackEndAction,
  DEFAULT_SINGER_ANNOUNCEMENT_MS,
  DEFAULT_SINGER_FAREWELL_MS,
  enqueueSinger,
  evaluateSingerAnnouncement,
  evaluateSyncedSingerAnnouncement,
  getCurrentlySingingEntry,
  getNextWaitingSinger,
  isLikelyKaraokeTrack,
  isSingerTurnActive,
  moveSinger,
  pickSingerCheerMessage,
  removeSinger,
  sanitizeSingerName,
  shouldDeferAutoMixForKaraoke,
  updateSingerStatus,
} from './singerQueue.ts';
import {
  addManualContestant,
  advanceToNextContestant,
  beginApplauseMeasure,
  buildTournamentStageSnapshot,
  computeApplauseScore,
  createTournamentState,
  crownTournamentWinner,
  normalizeApplauseAboveAmbient,
  rankContestants,
  sampleApplauseFrame,
  setManualApplauseScore,
  syncContestantsFromSingers,
} from './tournamentEngine.ts';
import {
  computeMicMeterPercent,
  generateReverbImpulseSamples,
  MIC_PRESETS,
} from './micEngine.ts';
import {
  buildRemoteControlUrl,
  buildSecondaryStageUrl,
  computeExtrapolatedTimeSec,
  generateRoomCode,
  isValidRemoteCommand,
  isValidStageMessage,
  normalizeRoomId,
} from './stageSync.ts';
import {
  buildCastSafeStageUrl,
  detectCastEnvironment,
  evaluateCastHandshake,
  getRecommendedCastStrategy,
  isCastLightModeFromUrl,
  parsePresentationMessage,
  serializePresentationMessage,
} from './castManager.ts';
import type { Track } from './types.ts';

const SAMPLE_TRACK_1: Track = {
  id: 't1',
  videoId: '4NRXx6U8ABQ',
  title: 'Blinding Lights (Official Video)',
  artist: 'The Weeknd',
  channel: 'TheWeekndVEVO',
  style: 'Pop & Hits',
  bpm: 171,
  durationSec: 263,
  thumbnail: '',
  fallbackArt: '',
};

const SAMPLE_TRACK_2: Track = {
  id: 't2',
  videoId: 'kar12345678',
  title: 'Bailando Karaoke Instrumental',
  artist: 'Enrique Iglesias',
  channel: 'Sing King Karaoke',
  style: 'Latino & Reggaetón',
  bpm: 91,
  durationSec: 240,
  thumbnail: '',
  fallbackArt: '',
};

test('singerQueue: sanitizes names, detects karaoke tracks, and builds clean YT karaoke queries', () => {
  assert.equal(sanitizeSingerName('   Ana   María  '), 'Ana María');
  assert.equal(sanitizeSingerName('   '), 'Invitado');
  assert.equal(isLikelyKaraokeTrack(SAMPLE_TRACK_1), false);
  assert.equal(isLikelyKaraokeTrack(SAMPLE_TRACK_2), true);
  assert.equal(
    buildKaraokeSearchQuery(SAMPLE_TRACK_1.title, SAMPLE_TRACK_1.artist),
    'The Weeknd Blinding Lights karaoke instrumental',
  );
});

test('singerQueue: enqueue, reorder, remove, status transitions, and stage announcement lifecycle', () => {
  let q = enqueueSinger([], 'Ana', SAMPLE_TRACK_1, 1000, 's1');
  q = enqueueSinger(q, 'Carlos', SAMPLE_TRACK_2, 2000, 's2');
  assert.equal(q.length, 2);
  assert.equal(getNextWaitingSinger(q)?.singerName, 'Ana');

  // Reorder Carlos above Ana
  q = moveSinger(q, 's2', 'up');
  assert.equal(q[0].id, 's2');
  assert.equal(getNextWaitingSinger(q)?.singerName, 'Carlos');

  // Mark Carlos as singing, then Ana as singing -> Carlos automatically transitions to done
  q = updateSingerStatus(q, 's2', 'singing');
  assert.equal(q.find((e) => e.id === 's2')?.status, 'singing');
  q = updateSingerStatus(q, 's1', 'singing');
  assert.equal(q.find((e) => e.id === 's2')?.status, 'done');
  assert.equal(q.find((e) => e.id === 's1')?.status, 'singing');

  // Announcement banner lifecycle
  const ann = buildSingerAnnouncement(q[1], 'B', 10_000, 8_000);
  assert.equal(ann.singerName, 'Ana');
  assert.equal(ann.trackTitle, SAMPLE_TRACK_1.title);
  assert.equal(evaluateSingerAnnouncement(ann, 12_000).visible, true);
  assert.equal(evaluateSingerAnnouncement(ann, 12_000).remainingSec, 6);
  assert.equal(evaluateSingerAnnouncement(ann, 18_500).visible, false);

  // Remove singer
  q = removeSinger(q, 's2');
  assert.equal(q.length, 1);
});

test('micEngine: generates decaying stereo reverb impulse response and accurate VU meter percentages', () => {
  const ir = generateReverbImpulseSamples(44_100, 1.5, 2.5);
  assert.equal(ir.left.length, Math.round(44_100 * 1.5));
  assert.equal(ir.right.length, ir.left.length);

  // Early energy must be stronger than late tail energy
  const earlyEnergy = ir.left
    .slice(500, 4000)
    .reduce((acc, v) => acc + Math.abs(v), 0);
  const tailEnergy = ir.left
    .slice(ir.left.length - 4000)
    .reduce((acc, v) => acc + Math.abs(v), 0);
  assert.ok(earlyEnergy > tailEnergy * 5, 'Reverb IR should decay smoothly');

  assert.equal(computeMicMeterPercent(0), 0);
  assert.equal(computeMicMeterPercent(0.001), 0);
  assert.ok(computeMicMeterPercent(0.12) > 40);
  assert.equal(computeMicMeterPercent(0.9), 100);
  assert.equal(MIC_PRESETS.dry.reverb, 0);
  assert.equal(MIC_PRESETS.dry.echo, 0);
});

test('stageSync: validates BroadcastChannel messages, extrapolates playback clock, and formats TV URL', () => {
  assert.equal(isValidStageMessage(null), false);
  assert.equal(isValidStageMessage({ type: 'STAGE_PONG', sentAt: 1234 }), true);
  assert.equal(
    isValidStageMessage({
      type: 'STAGE_STATE',
      payload: { crossfader: 0.4, sentAt: 1000, deckA: {}, deckB: {} },
    }),
    true,
  );

  // Extrapolates playing deck clock smoothly, holds paused deck clock steady
  assert.equal(
    computeExtrapolatedTimeSec(
      { currentTime: 40, duration: 200, isPlaying: true, playbackRate: 1 },
      10_000,
      11_500,
    ),
    41.5,
  );
  assert.equal(
    computeExtrapolatedTimeSec(
      { currentTime: 40, duration: 200, isPlaying: false, playbackRate: 1 },
      10_000,
      11_500,
    ),
    40,
  );

  assert.equal(
    buildSecondaryStageUrl('http://localhost:3000/?foo=1#cabina'),
    'http://localhost:3000/?foo=1&stage=1',
  );
  assert.equal(
    buildSecondaryStageUrl('http://localhost:3000/?remote=1#cabina', 'ab12'),
    'http://localhost:3000/?stage=1&room=AB12',
  );
  assert.equal(
    buildRemoteControlUrl('http://localhost:3000/?stage=1#cabina', 'k9m4'),
    'http://localhost:3000/?remote=1&room=K9M4',
  );
  assert.equal(normalizeRoomId('  k9-m4 '), 'K9M4');
  assert.equal(normalizeRoomId('ab'), null);
  assert.equal(generateRoomCode(4).length, 4);

  assert.equal(isValidRemoteCommand({ type: 'toggle_play', deck: 'A' }), true);
  assert.equal(isValidRemoteCommand({ type: 'set_crossfader', value: 0.75 }), true);
  assert.equal(isValidRemoteCommand({ type: 'set_crossfader', value: 1.5 }), false);
  assert.equal(isValidRemoteCommand({ type: 'trigger_fx', fx: 'super_scratch' }), true);
  assert.equal(isValidRemoteCommand({ type: 'trigger_fx', fx: 'unknown_fx' }), false);
  assert.equal(isValidRemoteCommand({ type: 'toggle_karaoke' }), true);
});

test('castManager: builds Cast-safe light URLs, detects Samsung/iframe strategy, frames messages safely, and flags black-screen timeout', () => {
  assert.equal(
    buildCastSafeStageUrl('https://mixtube.app/?remote=1#top', 'k7m2', true),
    'https://mixtube.app/?stage=1&room=K7M2&cast=1',
  );
  assert.equal(isCastLightModeFromUrl('?stage=1&room=K7M2&cast=1'), true);
  assert.equal(isCastLightModeFromUrl('?stage=1&room=K7M2'), false);

  // Iframe or auth-gated preview host must recommend tv_window_cast so Samsung TV never crashes or blacks out
  const iframeEnv = detectCastEnvironment({
    isInIframe: true,
    isMobileOrTablet: false,
    hasPresentationApi: true,
    hostname: 'mixtube.app',
  });
  assert.equal(getRecommendedCastStrategy(iframeEnv), 'tv_window_cast');

  const devEnv = detectCastEnvironment({
    isInIframe: false,
    isMobileOrTablet: false,
    hasPresentationApi: true,
    hostname: 'ais-dev-abc123.us-west1.run.app',
  });
  assert.equal(devEnv.isAuthGatedPreviewHost, true);
  assert.equal(getRecommendedCastStrategy(devEnv), 'tv_window_cast');

  const topLevelDesktop = detectCastEnvironment({
    isInIframe: false,
    isMobileOrTablet: false,
    hasPresentationApi: true,
    hostname: 'mixtube.live',
  });
  assert.equal(getRecommendedCastStrategy(topLevelDesktop), 'presentation_direct');

  // Wire framing & parsing
  const ackRaw = serializePresentationMessage({
    type: 'STAGE_RECEIVER_READY',
    roomId: 'K7M2',
    sentAt: 5000,
  });
  const parsedAck = parsePresentationMessage(ackRaw);
  assert.equal(parsedAck?.type, 'STAGE_RECEIVER_READY');
  assert.equal(parsePresentationMessage('not-json'), null);

  // Handshake timeout detects silent/black-screen TV receivers cleanly
  assert.equal(evaluateCastHandshake(1000, null, 3000, 5500), 'connecting');
  assert.equal(evaluateCastHandshake(1000, 2200, 9000, 5500), 'connected');
  assert.equal(evaluateCastHandshake(1000, null, 6800, 5500), 'black_screen_timeout');
});

test('singerQueue: generates 5-second stage call countdown (5..1), 4-second farewell banner, and stays immune to TV clock skew', () => {
  let q = enqueueSinger([], 'Lucía', SAMPLE_TRACK_2, 1000, 's-lucia');
  q = enqueueSinger(q, 'Mateo', SAMPLE_TRACK_1, 2000, 's-mateo');
  q = updateSingerStatus(q, 's-lucia', 'singing');
  const active = getCurrentlySingingEntry(q);
  assert.equal(active?.singerName, 'Lucía');
  assert.equal(DEFAULT_SINGER_ANNOUNCEMENT_MS, 5_000);
  assert.ok(pickSingerCheerMessage('Lucía', 'intro').length > 4);
  assert.ok(pickSingerCheerMessage('Lucía', 'farewell').length > 4);

  // Calling next singer to stage ('announcing') marks prior singer as 'done'
  const announcingQueue = updateSingerStatus(q, 's-mateo', 'announcing');
  assert.equal(announcingQueue.find((e) => e.id === 's-lucia')?.status, 'done');
  assert.equal(announcingQueue.find((e) => e.id === 's-mateo')?.status, 'announcing');

  // 5-second stage call counts down cleanly 5 -> 4 -> 3 -> 2 -> 1 -> hidden
  const stageCall = buildSingerAnnouncement(announcingQueue[1], 'B', 10_000);
  assert.equal(stageCall.durationMs, 5_000);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 10_050).remainingSec, 5);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 11_100).remainingSec, 4);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 12_200).remainingSec, 3);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 13_300).remainingSec, 2);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 14_400).remainingSec, 1);
  assert.equal(evaluateSyncedSingerAnnouncement(stageCall, undefined, 10_000, 15_050).visible, false);

  const farewell = buildSingerFarewell(active!, 'A', 50_000);
  assert.equal(farewell.kind, 'farewell');
  assert.equal(farewell.durationMs, DEFAULT_SINGER_FAREWELL_MS);
  assert.equal(farewell.durationMs, 4_000);
  assert.equal(evaluateSingerAnnouncement(farewell, 52_000).visible, true);
  assert.equal(evaluateSingerAnnouncement(farewell, 54_100).visible, false);

  // TV clock is 15 seconds AHEAD of console clock -> naive check would hide farewell immediately,
  // but evaluateSyncedSingerAnnouncement uses referenceSentAt + localReceivedAt so TV shows full 4s!
  const tvReceivedAt = 65_100;
  const tvEvalStart = evaluateSyncedSingerAnnouncement(farewell, 50_050, tvReceivedAt, tvReceivedAt + 100);
  assert.equal(tvEvalStart.visible, true);
  assert.equal(tvEvalStart.visualPhase, 'entering');

  const tvEvalMid = evaluateSyncedSingerAnnouncement(farewell, 50_050, tvReceivedAt, tvReceivedAt + 2_000);
  assert.equal(tvEvalMid.visible, true);
  assert.equal(tvEvalMid.visualPhase, 'visible');

  const tvEvalEnd = evaluateSyncedSingerAnnouncement(farewell, 50_050, tvReceivedAt, tvReceivedAt + 4_100);
  assert.equal(tvEvalEnd.visible, false);

  // Already-expired banner when sent must NOT replay on TV reload
  const staleEval = evaluateSyncedSingerAnnouncement(farewell, 55_000, tvReceivedAt, tvReceivedAt + 50);
  assert.equal(staleEval.visible, false);
});

test('tournamentEngine: calibrates ambient noise, scores sustained vs brief applause, ranks contestants, and builds TV snapshot', () => {
  let state = createTournamentState(1_000, 5_000);
  const queue = enqueueSinger(
    enqueueSinger([], 'Ana', SAMPLE_TRACK_1, 1000, 'c1'),
    'Carlos',
    SAMPLE_TRACK_2,
    2000,
    'c2',
  );

  // Sync from singer queue without duplicates
  state = syncContestantsFromSingers(state, queue);
  state = syncContestantsFromSingers(state, queue);
  assert.equal(state.contestants.length, 2);
  assert.equal(state.activeContestantId, 'c1');

  // Add manual contestant
  state = addManualContestant(state, 'Sofía', 'Despacito Karaoke', 'c3');
  assert.equal(state.contestants.length, 3);

  // Ambient floor normalization: level below floor produces 0, strong applause produces high score
  assert.equal(normalizeApplauseAboveAmbient(18, 22), 0);
  assert.ok(normalizeApplauseAboveAmbient(85, 20) >= 85);

  // Sustained ovation beats brief spike
  const sustained = computeApplauseScore([80, 82, 85, 79, 81], 85);
  const briefSpike = computeApplauseScore([15, 20, 18, 90, 12], 90);
  assert.ok(sustained.score > briefSpike.score);

  // Run full calibration -> measurement cycle for Ana (c1)
  state = beginApplauseMeasure(state, 10_000);
  assert.equal(state.phase, 'calibrating');
  state = sampleApplauseFrame(state, 20, 10_400);
  state = sampleApplauseFrame(state, 20, 11_100); // calibration finishes -> measuring
  assert.equal(state.phase, 'measuring');
  assert.ok(state.ambientFloorPct > 0 && state.ambientFloorPct <= 20);

  state = sampleApplauseFrame(state, 82, 12_000);
  state = sampleApplauseFrame(state, 88, 13_500);
  state = sampleApplauseFrame(state, 86, 16_200); // measurement finishes -> result
  assert.equal(state.phase, 'result');
  const ana = state.contestants.find((c) => c.id === 'c1');
  assert.equal(ana?.measured, true);
  assert.ok((ana?.score ?? 0) >= 75);

  // Advance to next unmeasured contestant (Carlos) and apply manual fallback score
  state = advanceToNextContestant(state);
  assert.equal(state.activeContestantId, 'c2');
  state = setManualApplauseScore(state, 'c2', 95, 20_000);

  // Ranking puts Carlos #1 ahead of Ana #2 and unmeasured Sofía #3
  const ranked = rankContestants(state.contestants);
  assert.equal(ranked[0].id, 'c2');
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[1].id, 'c1');

  // Crown winner + TV stage snapshot
  state = crownTournamentWinner(state, 25_000);
  assert.equal(state.phase, 'winner');
  assert.equal(state.winnerId, 'c2');

  const snapshot = buildTournamentStageSnapshot(state, 25_200);
  assert.ok(snapshot !== null);
  assert.equal(snapshot?.winnerName, 'Carlos');
  assert.equal(snapshot?.ranked[0].name, 'Carlos');
  assert.equal(snapshot?.ranked[0].score, 95);
});

test('applause audio: points to real /public intro and outro MP3 files that exist on disk', () => {
  assert.equal(APPLAUSE_AUDIO_PATHS.intro, '/original-applause-cheer-intro.mp3');
  assert.equal(APPLAUSE_AUDIO_PATHS.farewell, '/original-applause-cheer-outro.mp3');

  const introPath = path.resolve(process.cwd(), 'public', APPLAUSE_AUDIO_PATHS.intro.slice(1));
  const outroPath = path.resolve(process.cwd(), 'public', APPLAUSE_AUDIO_PATHS.farewell.slice(1));
  assert.equal(fs.existsSync(introPath), true, `Missing ${introPath}`);
  assert.equal(fs.existsSync(outroPath), true, `Missing ${outroPath}`);
  assert.ok(fs.statSync(introPath).size > 1000);
  assert.ok(fs.statSync(outroPath).size > 1000);
});

test('sessionSeed: randomizes style, Deck A/B, queue, and catalog cleanly while avoiding immediate style repeats', () => {
  const plan1 = buildInitialSessionPlan(CURATED_TRACKS, MUSIC_STYLES, { seed: 101 });
  const plan1Repeat = buildInitialSessionPlan(CURATED_TRACKS, MUSIC_STYLES, { seed: 101 });

  // Deterministic given the same seed
  assert.equal(plan1.style, plan1Repeat.style);
  assert.equal(plan1.deckATrack.videoId, plan1Repeat.deckATrack.videoId);
  assert.equal(plan1.deckBTrack.videoId, plan1Repeat.deckBTrack.videoId);

  // Deck A & B belong to chosen style, are distinct tracks, and prefer distinct artists
  assert.equal(plan1.deckATrack.style, plan1.style);
  assert.equal(plan1.deckBTrack.style, plan1.style);
  assert.notEqual(plan1.deckATrack.videoId, plan1.deckBTrack.videoId);
  assert.notEqual(
    plan1.deckATrack.artist.toLowerCase(),
    plan1.deckBTrack.artist.toLowerCase(),
  );

  // Queue excludes Deck A & B and catalogOrder preserves every track with zero duplicates
  const deckIds = new Set([plan1.deckATrack.videoId, plan1.deckBTrack.videoId]);
  for (const q of plan1.initialQueue) {
    assert.equal(deckIds.has(q.videoId), false);
  }
  const uniqueCatalogIds = new Set(plan1.catalogOrder.map((t) => t.videoId));
  assert.equal(uniqueCatalogIds.size, CURATED_TRACKS.length);
  assert.equal(plan1.catalogOrder.length, CURATED_TRACKS.length);

  // Passing previousStyle guarantees consecutive startups never repeat the same style
  const planAfter1 = buildInitialSessionPlan(CURATED_TRACKS, MUSIC_STYLES, {
    seed: 101,
    previousStyle: plan1.style,
  });
  assert.notEqual(planAfter1.style, plan1.style);

  // Across multiple seeds, produces multiple distinct styles and opening songs
  const seenStyles = new Set<string>();
  const seenDeckA = new Set<string>();
  for (let s = 1; s <= 25; s++) {
    const p = buildInitialSessionPlan(CURATED_TRACKS, MUSIC_STYLES, { seed: s * 7919 });
    seenStyles.add(p.style);
    seenDeckA.add(p.deckATrack.videoId);
  }
  assert.ok(seenStyles.size >= 4, `Expected >=4 styles across seeds, got ${seenStyles.size}`);
  assert.ok(seenDeckA.size >= 8, `Expected >=8 distinct Deck A songs, got ${seenDeckA.size}`);

  // shuffleWithSeed does not mutate input array
  const original = [1, 2, 3, 4, 5, 6];
  const shuffled = shuffleWithSeed(original, 42);
  assert.deepEqual(original, [1, 2, 3, 4, 5, 6]);
  assert.equal(shuffled.length, original.length);
});

test('singerQueue: auto-advances to next waiting singer in Karaoke mode and defers early AutoMix cuts', () => {
  const track1 = CURATED_TRACKS[0];
  const track2 = CURATED_TRACKS[1];

  let queue = enqueueSinger([], 'Camila', track1, 1000, 's1');
  queue = enqueueSinger(queue, 'Mateo', track2, 2000, 's2');

  // Non-singer track ends while Karaoke mode is active -> immediately advance to first waiting singer
  const openingEnd = decideKaraokeTrackEndAction({
    isKaraokeModeActive: true,
    queue,
    endedTrackVideoId: 'other-track',
    isDominantDeck: true,
  });
  assert.equal(openingEnd.type, 'advance_immediately');
  if (openingEnd.type === 'advance_immediately') {
    assert.equal(openingEnd.nextSinger.id, 's1');
  }

  // Once Camila is singing, AutoMix must NOT cut her off early
  queue = updateSingerStatus(queue, 's1', 'singing');
  assert.equal(isSingerTurnActive(queue), true);
  assert.equal(
    shouldDeferAutoMixForKaraoke({
      isKaraokeModeActive: true,
      queue,
      hasPendingCountdown: false,
      hasPendingAutoAdvance: false,
    }),
    true,
  );
  assert.equal(
    shouldDeferAutoMixForKaraoke({
      isKaraokeModeActive: false,
      queue,
      hasPendingCountdown: false,
      hasPendingAutoAdvance: false,
    }),
    false,
  );

  // When Camila's song ends with Mateo waiting -> brief farewell + auto-advance to Mateo
  const midEnd = decideKaraokeTrackEndAction({
    isKaraokeModeActive: true,
    queue,
    endedTrackVideoId: track1.videoId,
    isDominantDeck: true,
  });
  assert.equal(midEnd.type, 'farewell_and_advance');
  if (midEnd.type === 'farewell_and_advance') {
    assert.equal(midEnd.finishedSinger.id, 's1');
    assert.equal(midEnd.nextSinger.id, 's2');
    assert.equal(midEnd.farewellMs, AUTO_ADVANCE_FAREWELL_MS);
  }

  // When Mateo (last singer) finishes with nobody waiting -> full farewell only
  queue = updateSingerStatus(queue, 's2', 'singing');
  const lastEnd = decideKaraokeTrackEndAction({
    isKaraokeModeActive: true,
    queue,
    endedTrackVideoId: track2.videoId,
    isDominantDeck: true,
  });
  assert.equal(lastEnd.type, 'farewell_only');
  if (lastEnd.type === 'farewell_only') {
    assert.equal(lastEnd.finishedSinger.id, 's2');
    assert.equal(lastEnd.farewellMs, DEFAULT_SINGER_FAREWELL_MS);
  }
});





