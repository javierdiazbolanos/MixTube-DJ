import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECTRUM_BINS,
  WAVEFORM_SAMPLES,
  computeBandsFromSpectrum,
  createSilentAudioFrame,
  synthesizeMusicalAudioFrame,
  smoothAudioFrame,
} from './audioAnalyzerEngine';
import {
  enterStreamDeckFolder,
  resolveStreamDeckPage,
  stepBackStreamDeckPath,
  type StreamDeckNode,
} from './streamDeckEngine';
import {
  MIXTUBE_VISUALIZATION_DESCRIPTOR,
  resolveMixTubeModuleDefaults,
} from './moduleContract';

test('audioAnalyzerEngine: computeBandsFromSpectrum extracts bass/mid/treble and bipolar waveform from real FFT buffers', () => {
  const freq = new Uint8Array(256);
  const time = new Uint8Array(512);

  // Simulate strong sub-bass (bins 0..20) and moderate mids (bins 40..90), quiet highs
  for (let i = 0; i < 20; i += 1) freq[i] = 220;
  for (let i = 40; i < 90; i += 1) freq[i] = 110;
  for (let i = 0; i < time.length; i += 1) {
    time[i] = Math.round(128 + 64 * Math.sin((i / time.length) * Math.PI * 8));
  }

  const frame = computeBandsFromSpectrum(freq, time, {
    source: 'tab_audio',
    bpm: 124,
    crossfader: 0.2,
    timestamp: 1000,
  });

  assert.equal(frame.isRealFft, true);
  assert.equal(frame.source, 'tab_audio');
  assert.equal(frame.dominantDeck, 'A');
  assert.equal(frame.spectrum.length, SPECTRUM_BINS);
  assert.equal(frame.waveform.length, WAVEFORM_SAMPLES);
  assert.equal(frame.isActive, true);
  assert.ok(frame.bass > frame.mid, `expected bass (${frame.bass}) > mid (${frame.mid})`);
  assert.ok(frame.mid > frame.treble, `expected mid (${frame.mid}) > treble (${frame.treble})`);
  assert.ok(frame.rms > 0.2);
});

test('audioAnalyzerEngine: synthesizeMusicalAudioFrame stays silent when paused and responds to playback, EQ, and scratch', () => {
  const paused = synthesizeMusicalAudioFrame({
    isPlayingA: false,
    isPlayingB: false,
    timeA: 12,
    timeB: 0,
    durationA: 200,
    durationB: 200,
    bpmA: 124,
    bpmB: 124,
    playbackRateA: 1,
    playbackRateB: 1,
    gainA: 0.9,
    gainB: 0,
    eqA: { low: 0, mid: 0, high: 0 },
    eqB: { low: 0, mid: 0, high: 0 },
    styleA: 'Latino & Reggaetón',
    trackSeedA: 'vidA',
    trackSeedB: 'vidB',
    crossfader: 0,
    masterMuted: false,
    scratchActive: false,
    scratchIntensity: 0,
    activeFx: null,
    nowMs: 1000,
  });

  assert.equal(paused.isActive, false);
  assert.equal(paused.rms, 0);
  assert.equal(paused.bass, 0);

  const playingNormal = synthesizeMusicalAudioFrame({
    isPlayingA: true,
    isPlayingB: false,
    timeA: 48.0, // exact beat downbeat
    timeB: 0,
    durationA: 200,
    durationB: 200,
    bpmA: 120,
    bpmB: 120,
    playbackRateA: 1,
    playbackRateB: 1,
    gainA: 0.95,
    gainB: 0,
    eqA: { low: 0, mid: 0, high: 0 },
    eqB: { low: 0, mid: 0, high: 0 },
    styleA: 'House & Dance',
    trackSeedA: 'vidA',
    trackSeedB: 'vidB',
    crossfader: 0,
    masterMuted: false,
    scratchActive: false,
    scratchIntensity: 0,
    activeFx: null,
    nowMs: 1000,
  });

  const playingBassCut = synthesizeMusicalAudioFrame({
    isPlayingA: true,
    isPlayingB: false,
    timeA: 48.0,
    timeB: 0,
    durationA: 200,
    durationB: 200,
    bpmA: 120,
    bpmB: 120,
    playbackRateA: 1,
    playbackRateB: 1,
    gainA: 0.95,
    gainB: 0,
    eqA: { low: -1, mid: 0, high: 0 },
    eqB: { low: 0, mid: 0, high: 0 },
    styleA: 'House & Dance',
    trackSeedA: 'vidA',
    trackSeedB: 'vidB',
    crossfader: 0,
    masterMuted: false,
    scratchActive: false,
    scratchIntensity: 0,
    activeFx: null,
    nowMs: 1000,
  });

  assert.equal(playingNormal.isActive, true);
  assert.ok(playingNormal.bass > playingBassCut.bass, 'cutting low EQ should visibly reduce wave bass energy');
  assert.ok(playingNormal.beatPulse > 0.3, 'downbeat should trigger a strong beat pulse');
});

test('audioAnalyzerEngine: smoothAudioFrame applies faster attack than release ballistics', () => {
  const silent = createSilentAudioFrame('song_sync', 120, 0, 0);
  const loud = createSilentAudioFrame('song_sync', 120, 0, 33);
  loud.bass = 1;
  loud.rms = 1;
  loud.spectrum.fill(1);

  const attacked = smoothAudioFrame(silent, loud, 0.5, 0.15);
  const released = smoothAudioFrame(loud, silent, 0.5, 0.15);

  assert.equal(Number(attacked.bass.toFixed(2)), 0.5);
  assert.equal(Number(released.bass.toFixed(2)), 0.85);
});

test('streamDeckEngine: supports 1-level, 2-level, and 3-level folder navigation with breadcrumbs and Back key', () => {
  const tree: StreamDeckNode[] = [
    { kind: 'action', id: 'mix', actionId: 'mix', label: 'Mezclar', icon: 'mix_now' },
    {
      kind: 'folder',
      id: 'stage',
      label: 'Escenario & TV',
      icon: 'folder_stage',
      children: [
        { kind: 'action', id: 'cast', actionId: 'cast', label: 'Cast TV', icon: 'cast_tv' },
        {
          kind: 'folder',
          id: 'karaoke_tools',
          label: 'Ajustes Karaoke',
          icon: 'folder_karaoke_tools',
          children: [
            { kind: 'action', id: 'font_lg', actionId: 'font_lg', label: 'Letra Grande', icon: 'font_large' },
          ],
        },
      ],
    },
  ];

  // Level 1 (root)
  const root = resolveStreamDeckPage(tree, []);
  assert.equal(root.level, 1);
  assert.equal(root.items.length, 2);
  assert.equal(root.items[0].kind, 'action');
  assert.equal(root.breadcrumbs.length, 1);

  // Level 2 (folder)
  const level2Path = enterStreamDeckFolder(root.path, 'stage');
  const level2 = resolveStreamDeckPage(tree, level2Path);
  assert.equal(level2.level, 2);
  assert.equal(level2.title, 'Escenario & TV');
  assert.equal(level2.items[0].kind, 'back');
  assert.equal(level2.items.length, 3);
  assert.deepEqual(
    level2.breadcrumbs.map((b) => b.label),
    ['Principal', 'Escenario & TV'],
  );

  // Level 3 (nested subfolder)
  const level3Path = enterStreamDeckFolder(level2.path, 'karaoke_tools');
  const level3 = resolveStreamDeckPage(tree, level3Path);
  assert.equal(level3.level, 3);
  assert.equal(level3.title, 'Ajustes Karaoke');
  assert.equal(level3.items[0].kind, 'back');
  assert.equal(level3.items[0].sublabel, 'Escenario & TV');
  assert.equal(level3.items[1].id, 'font_lg');

  // Step back from Level 3 -> Level 2 -> Level 1
  assert.deepEqual(stepBackStreamDeckPath(level3Path), ['stage']);
  assert.deepEqual(stepBackStreamDeckPath(['stage']), []);
  assert.deepEqual(stepBackStreamDeckPath([]), []);

  // Invalid folder ID recovers gracefully to last valid folder
  const invalid = resolveStreamDeckPage(tree, ['stage', 'non_existent']);
  assert.equal(invalid.level, 2);
  assert.equal(invalid.title, 'Escenario & TV');
});

test('moduleContract: provides MixTube visualization descriptor and safe defaults for host embedding', () => {
  assert.equal(MIXTUBE_VISUALIZATION_DESCRIPTOR.id, 'mixtube_dj');
  assert.ok(MIXTUBE_VISUALIZATION_DESCRIPTOR.supportedAudioSources.includes('tab_audio'));
  assert.ok(MIXTUBE_VISUALIZATION_DESCRIPTOR.supportedAudioSources.includes('mic'));
  assert.ok(MIXTUBE_VISUALIZATION_DESCRIPTOR.supportedAudioSources.includes('song_sync'));

  const defaults = resolveMixTubeModuleDefaults();
  assert.equal(defaults.embedded, false);
  assert.equal(defaults.initialViewDensity, 'essential');
  assert.equal(defaults.initialAudioInputSource, 'song_sync');
  assert.equal(defaults.initialVisualizerStyle, 'hybrid_wave');

  const embeddedDefaults = resolveMixTubeModuleDefaults({
    embedded: true,
    initialAudioInputSource: 'mic',
    initialViewDensity: 'pro',
  });
  assert.equal(embeddedDefaults.embedded, true);
  assert.equal(embeddedDefaults.initialAudioInputSource, 'mic');
  assert.equal(embeddedDefaults.initialViewDensity, 'pro');
});
