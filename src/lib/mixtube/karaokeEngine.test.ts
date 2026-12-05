import test from 'node:test';
import assert from 'node:assert/strict';
import {
  balanceKaraokeLine,
  buildFallbackPlainLines,
  cleanLyricsQueryPart,
  computeKaraokeCrossfadeBlend,
  computeKaraokeRollingLayout,
  extractLyricsLookupFromTrack,
  filterTracksWithAvailableLyrics,
  filterTracksWithSyncedLyrics,
  getActiveKaraokeState,
  parseLrcLyrics,
  shouldEnforceKaraokeLyricsFilter,
} from './karaokeEngine';

test('parseLrcLyrics parses standard LRC, millisecond timestamps, multi-tags, and [offset:]', () => {
  const sample = `
[ar:Daft Punk]
[ti:One More Time]
[offset:500]
[00:10.50][00:30.50]One more time
[00:14.250]We're gonna celebrate
[00:18.00]Oh yeah, all right
[00:22.00]
[00:35.00]Don't stop the dancing
`;

  const lines = parseLrcLyrics(sample);
  assert.equal(lines.length, 5);
  // offset:500 shifts startSec earlier by 0.5s
  assert.equal(lines[0].startSec, 10);
  assert.equal(lines[0].text, 'One more time');
  assert.equal(lines[1].startSec, 13.75);
  assert.equal(lines[1].text, "We're gonna celebrate");
  assert.equal(lines[2].startSec, 17.5);
  // Second occurrence from multi-timestamp tag sorted chronologically
  assert.equal(lines[3].startSec, 30);
  assert.equal(lines[3].text, 'One more time');
  assert.equal(lines[4].startSec, 34.5);
  assert.equal(lines[4].text, "Don't stop the dancing");
});

test('parseLrcLyrics preserves all valid lines in chronological order', () => {
  const sample = `
[00:10.00][00:30.00]One more time
[00:14.00]We're gonna celebrate
[00:35.00]Don't stop the dancing
`;
  const lines = parseLrcLyrics(sample);
  assert.equal(lines.length, 4);
  assert.deepEqual(
    lines.map((l) => l.text),
    ['One more time', "We're gonna celebrate", 'One more time', "Don't stop the dancing"],
  );
  assert.ok(lines[0].endSec <= lines[1].startSec);
});

test('getActiveKaraokeState computes countdown, active sweep progress, instrumental gaps, and sync offset', () => {
  const lines = parseLrcLyrics(`
[00:12.00]One more time
[00:16.00]We're gonna celebrate
[00:32.00]Don't stop the dancing
`);

  // Intro far away -> instrumental break, no countdown
  const introFar = getActiveKaraokeState(lines, 2);
  assert.equal(introFar.activeIndex, -1);
  assert.equal(introFar.isInstrumentalBreak, true);
  assert.equal(introFar.countdownSec, null);
  assert.equal(introFar.nextLine?.text, 'One more time');

  // 2.6 seconds before vocals -> countdown 3
  const leadIn = getActiveKaraokeState(lines, 9.4);
  assert.equal(leadIn.activeIndex, -1);
  assert.equal(leadIn.countdownSec, 3);
  assert.equal(leadIn.nextLine?.text, 'One more time');

  // Midpoint of first line (12s -> 16s at t=14s => progress ~0.5)
  const midLine = getActiveKaraokeState(lines, 14);
  assert.equal(midLine.activeIndex, 0);
  assert.equal(midLine.currentLine?.text, 'One more time');
  assert.equal(midLine.nextLine?.text, "We're gonna celebrate");
  assert.ok(midLine.lineProgress >= 0.45 && midLine.lineProgress <= 0.55);

  // Sync offset +2s shifts effectiveTime from 14s to 16s -> activates line 1
  const shifted = getActiveKaraokeState(lines, 14, 2);
  assert.equal(shifted.activeIndex, 1);
  assert.equal(shifted.currentLine?.text, "We're gonna celebrate");

  // Long instrumental gap between line 1 end (~20s) and line 2 (32s) at t=24s
  const gap = getActiveKaraokeState(lines, 24);
  assert.equal(gap.activeIndex, -1);
  assert.equal(gap.isInstrumentalBreak, true);
  assert.equal(gap.nextLine?.text, "Don't stop the dancing");
});

test('buildFallbackPlainLines distributes unsynced lyrics smoothly across track duration', () => {
  const lines = buildFallbackPlainLines('Line one\n\nLine two\nLine three\nLine four', 200);
  assert.equal(lines.length, 4);
  assert.ok(lines[0].startSec > 0);
  assert.ok(lines[3].endSec < 200);
  assert.ok(lines[1].startSec > lines[0].startSec);
});

test('computeKaraokeCrossfadeBlend switches deck at midpoint and dips opacity cleanly', () => {
  const fullA = computeKaraokeCrossfadeBlend(0);
  assert.equal(fullA.activeDeck, 'A');
  assert.equal(fullA.opacity, 1);

  const mid = computeKaraokeCrossfadeBlend(0.5);
  assert.equal(mid.activeDeck, 'B');
  assert.ok(mid.opacity < 0.3);

  const fullB = computeKaraokeCrossfadeBlend(1);
  assert.equal(fullB.activeDeck, 'B');
  assert.equal(fullB.opacity, 1);
});

test('cleanLyricsQueryPart & extractLyricsLookupFromTrack strip karaoke/instrumental channel noise', () => {
  assert.equal(
    cleanLyricsQueryPart('Bohemian Rhapsody (Karaoke Version / Instrumental) [HD]'),
    'Bohemian Rhapsody',
  );
  assert.equal(
    cleanLyricsQueryPart('De Música Ligera - Karaoke con letra sin voz'),
    'De Música Ligera',
  );

  const singKing = extractLyricsLookupFromTrack(
    'Queen - Bohemian Rhapsody (Karaoke Version)',
    'Sing King Karaoke',
  );
  assert.equal(singKing.artist, 'Queen');
  assert.equal(singKing.title, 'Bohemian Rhapsody');

  const normalTrack = extractLyricsLookupFromTrack(
    'One More Time (Official Video)',
    'Daft Punk',
  );
  assert.equal(normalTrack.artist, 'Daft Punk');
  assert.equal(normalTrack.title, 'One More Time');
});

test('filterTracksWithSyncedLyrics returns only verified synced tracks when enabled', () => {
  const items = [
    { id: '1', lyricsStatus: 'synced' as const },
    { id: '2', lyricsStatus: 'plain' as const },
    { id: '3', lyricsStatus: 'none' as const },
    { id: '4' },
  ];
  assert.equal(filterTracksWithSyncedLyrics(items, false).length, 4);
  const syncedOnly = filterTracksWithSyncedLyrics(items, true);
  assert.deepEqual(
    syncedOnly.map((x) => x.id),
    ['1'],
  );
});

test('filterTracksWithAvailableLyrics excludes tracks without lyrics and prioritizes synced over plain', () => {
  const items = [
    { id: 'none-1', lyricsStatus: 'none' as const },
    { id: 'plain-1', lyricsStatus: 'plain' as const },
    { id: 'unverified' },
    { id: 'synced-1', lyricsStatus: 'synced' as const },
    { id: 'synced-2', lyricsStatus: 'synced' as const },
  ];
  const filtered = filterTracksWithAvailableLyrics(items);
  assert.deepEqual(
    filtered.map((x) => x.id),
    ['synced-1', 'synced-2', 'plain-1'],
  );

  assert.equal(
    shouldEnforceKaraokeLyricsFilter({
      isSimpleKaraoke: true,
      karaokeEnabled: false,
      onlyLyricsFilter: false,
    }),
    true,
  );
  assert.equal(
    shouldEnforceKaraokeLyricsFilter({
      isSimpleKaraoke: false,
      karaokeEnabled: true,
      onlyLyricsFilter: false,
    }),
    true,
  );
  assert.equal(
    shouldEnforceKaraokeLyricsFilter({
      isSimpleKaraoke: false,
      karaokeEnabled: false,
      onlyLyricsFilter: false,
    }),
    false,
  );
});

test('balanceKaraokeLine avoids orphan words and prefers balanced splits at natural punctuation', () => {
  const balanced = balanceKaraokeLine('Una estrella roja que todo se lo imagina', 28);
  assert.equal(balanced.length, 2);
  assert.equal(balanced[0], 'Una estrella roja que');
  assert.equal(balanced[1], 'todo se lo imagina');
  // Bottom line must never be a single orphan word
  assert.ok(balanced[1].split(' ').length >= 2);

  const commaSplit = balanceKaraokeLine('Si te preguntan, vos no me conocías', 28);
  assert.deepEqual(commaSplit, ['Si te preguntan,', 'vos no me conocías']);

  assert.deepEqual(balanceKaraokeLine('No, no', 28), ['No, no']);
});

test('computeKaraokeRollingLayout guarantees strictly vertical non-overlapping slots for multi-line lyrics', () => {
  const fontPx = 48;
  const layout = computeKaraokeRollingLayout(fontPx, {
    previous: 2,
    active: 2,
    next: 2,
    afterNext: 1,
  });

  assert.equal(layout.activeY, 0);
  assert.ok(layout.exitToY < layout.previousY);
  assert.ok(layout.previousY < layout.activeY);
  assert.ok(layout.activeY < layout.nextY);
  assert.ok(layout.nextY < layout.afterNextY);
  assert.ok(layout.afterNextY < layout.enterFromY);

  const lineH = fontPx * 1.18;
  const activeHalf = (2 * lineH * layout.scales.active) / 2;
  const nextHalf = (2 * lineH * layout.scales.next) / 2;
  assert.ok(layout.nextY - nextHalf > activeHalf);
});
