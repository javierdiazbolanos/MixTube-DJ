import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInnerTubeSearchPayload,
  buildYouTubeHtmlSearchUrl,
  filterCatalogFallbackTracks,
  isLatestSearchRequest,
  normalizeSearchText,
  parseYouTubeSearchTracks,
} from './youtubeSearch';
import type { Track } from './types';

const SAMPLE_CATALOG: Track[] = [
  {
    id: 'yt-FGBhQbmPwH8',
    videoId: 'FGBhQbmPwH8',
    title: 'One More Time',
    artist: 'Daft Punk',
    channel: 'Daft Punk',
    style: 'House & Dance',
    bpm: 123,
    camelotKey: '10B',
    durationSec: 321,
    thumbnail: 'https://i.ytimg.com/vi/FGBhQbmPwH8/hqdefault.jpg',
    fallbackArt: '/cover.jpg',
  },
  {
    id: 'yt-TmKh7lAwnBI',
    videoId: 'TmKh7lAwnBI',
    title: 'Dákiti',
    artist: 'Bad Bunny & Jhay Cortez',
    channel: 'Bad Bunny',
    style: 'Latino & Reggaetón',
    bpm: 109,
    camelotKey: '8A',
    durationSec: 214,
    thumbnail: 'https://i.ytimg.com/vi/TmKh7lAwnBI/hqdefault.jpg',
    fallbackArt: '/cover.jpg',
  },
];

test('buildInnerTubeSearchPayload creates valid WEB client payload with video filter', () => {
  const payload = buildInnerTubeSearchPayload('  metallica  ');
  assert.equal(payload.query, 'metallica');
  assert.equal(payload.params, 'EgIQAQ%3D%3D');
  assert.equal(payload.context.client.clientName, 'WEB');
});

test('buildYouTubeHtmlSearchUrl uses single-encoded sp parameter (never double-encoded %253D)', () => {
  const url = buildYouTubeHtmlSearchUrl('soda stereo');
  assert.ok(url.startsWith('https://www.youtube.com/results?search_query=soda%20stereo'));
  assert.ok(url.includes('&sp=EgIQAQ%3D%3D'));
  assert.ok(!url.includes('%253D'));
});

test('parseYouTubeSearchTracks extracts videos, filters long mixes, deduplicates, and reads CC badges', () => {
  const fakeInnerTubeResponse = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    // Long compilation (should be skipped for normal query)
                    {
                      videoRenderer: {
                        videoId: 'LongMix1234',
                        title: { runs: [{ text: 'Best Of Metallica 2 Hour Mix' }] },
                        ownerText: { runs: [{ text: 'Rock Mixes' }] },
                        lengthText: { simpleText: '1:46:49' },
                      },
                    },
                    // Valid official song with CC badge
                    {
                      videoRenderer: {
                        videoId: 'CD-E-LDc384',
                        title: { runs: [{ text: 'Metallica - Enter Sandman (Official Music Video)' }] },
                        ownerText: { runs: [{ text: 'Metallica' }] },
                        lengthText: { simpleText: '5:31' },
                        badges: [{ metadataBadgeRenderer: { label: 'CC' } }],
                      },
                    },
                    // Duplicate videoId (should be skipped)
                    {
                      videoRenderer: {
                        videoId: 'CD-E-LDc384',
                        title: { runs: [{ text: 'Metallica - Enter Sandman Duplicate' }] },
                        ownerText: { runs: [{ text: 'Metallica' }] },
                        lengthText: { simpleText: '5:31' },
                      },
                    },
                    // Live stream without length (should be skipped)
                    {
                      videoRenderer: {
                        videoId: 'LiveStr1234',
                        title: { runs: [{ text: 'Metallica 24/7 Live Radio' }] },
                        ownerText: { runs: [{ text: 'Radio' }] },
                        badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }],
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };

  const tracks = parseYouTubeSearchTracks(fakeInnerTubeResponse, {
    query: 'metallica',
    style: 'Rock Clásico',
    fallbackArt: '/rock.jpg',
    estimateBpm: () => 123,
    estimateCamelotKey: () => '9A',
    parseArtistAndTitle: (rawTitle, channel) => ({ artist: channel, title: rawTitle }),
  });

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].videoId, 'CD-E-LDc384');
  assert.equal(tracks[0].durationSec, 331);
  assert.equal(tracks[0].hasYoutubeCaptions, true);

  // When query explicitly asks for "mix", long compilations are allowed
  const mixTracks = parseYouTubeSearchTracks(fakeInnerTubeResponse, {
    query: 'metallica mix',
    style: 'Rock Clásico',
    fallbackArt: '/rock.jpg',
    estimateBpm: () => 123,
    estimateCamelotKey: () => '9A',
    parseArtistAndTitle: (rawTitle, channel) => ({ artist: channel, title: rawTitle }),
  });
  assert.equal(mixTracks.length, 2);
  assert.equal(mixTracks[0].videoId, 'LongMix1234');
});

test('filterCatalogFallbackTracks matches accent-insensitively and NEVER returns unrelated tracks', () => {
  assert.equal(normalizeSearchText('Dákiti — Reggaetón'), 'dakiti reggaeton');

  const dakitiMatches = filterCatalogFallbackTracks(SAMPLE_CATALOG, 'dakiti');
  assert.equal(dakitiMatches.length, 1);
  assert.equal(dakitiMatches[0].videoId, 'TmKh7lAwnBI');

  const badBunnyMatches = filterCatalogFallbackTracks(SAMPLE_CATALOG, 'bad bunny');
  assert.equal(badBunnyMatches.length, 1);

  // Unmatched query MUST return empty array (never unrelated Daft Punk tracks!)
  const metallicaMatches = filterCatalogFallbackTracks(SAMPLE_CATALOG, 'metallica');
  assert.deepEqual(metallicaMatches, []);
});

test('isLatestSearchRequest rejects out-of-order stale responses', () => {
  assert.equal(isLatestSearchRequest(1, 2), false);
  assert.equal(isLatestSearchRequest(2, 2), true);
  assert.equal(isLatestSearchRequest(0, 0), false);
});
