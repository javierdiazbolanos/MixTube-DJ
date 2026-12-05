import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  CURATED_TRACKS,
  STYLE_FALLBACK_ART,
  STYLE_SEARCH_QUERY_PACKS,
} from './src/data/catalog.ts';
import {
  DEFAULT_AUTO_ROOM_ID,
  analyzeAudienceVibeProfile,
  buildBpmRangeQuery,
  buildCrowdSimilarityQueries,
  buildCustomRadioQuery,
  buildInnerTubeSearchPayload,
  buildYouTubeHtmlSearchUrl,
  createEmptyAudienceRoomSnapshot,
  enqueueAudienceKaraokeRequest,
  enqueueRockolaRequest,
  estimateCamelotKey,
  estimateSmartBpmFromText,
  extractLyricsLookupFromTrack,
  filterCatalogFallbackTracks,
  filterTracksWithAvailableLyrics,
  inferMusicStyleFromTrack,
  isBpmInRange,
  isValidRemoteCommand,
  isValidStageMessage,
  normalizeAudienceTrack,
  normalizeRoomId,
  normalizeSearchText,
  parseArtistAndTitle,
  parseYouTubeInput,
  parseYouTubeSearchTracks,
  sanitizeCustomSeed,
  validateAudienceRequestPayload,
} from './src/lib/mixtube/index.ts';
import type {
  AudienceKaraokeStatus,
  AudienceNowPlaying,
  AudienceRoomSnapshot,
} from './src/lib/mixtube/index.ts';
import type {
  CustomRadioMode,
  MusicStyle,
  Track,
} from './src/lib/mixtube/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;

const VALID_STYLES = new Set<MusicStyle>([
  'House & Dance',
  'Latino & Reggaetón',
  'Pop & Hits',
  'Synthwave & Chill',
  'Techno & Club',
  'Rock Clásico',
]);

function normalizeStyle(input: unknown): MusicStyle {
  if (typeof input === 'string' && VALID_STYLES.has(input as MusicStyle)) {
    return input as MusicStyle;
  }
  return 'House & Dance';
}

function estimateBpmForStyle(style: MusicStyle, seed: string): number {
  const ranges: Record<MusicStyle, [number, number]> = {
    'House & Dance': [120, 128],
    'Latino & Reggaetón': [90, 108],
    'Pop & Hits': [105, 126],
    'Synthwave & Chill': [92, 114],
    'Techno & Club': [126, 138],
    'Rock Clásico': [108, 134],
  };
  const [min, max] = ranges[style];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  }
  return min + (hash % (max - min + 1));
}

function parseDurationText(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 215;
}

function extractYtInitialData(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) continue;
    const jsonStart = html.indexOf('{', startIdx + marker.length);
    if (jsonStart === -1) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length; i += 1) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth += 1;
        } else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(jsonStart, i + 1)) as Record<string, unknown>;
            } catch {
              return null;
            }
          }
        }
      }
    }
  }
  return null;
}

function collectRenderers(
  node: unknown,
  targetKey: string,
  results: Array<Record<string, unknown>>,
  limit = 20,
): void {
  if (!node || typeof node !== 'object' || results.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectRenderers(item, targetKey, results, limit);
      if (results.length >= limit) return;
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  if (targetKey in obj && obj[targetKey] && typeof obj[targetKey] === 'object') {
    results.push(obj[targetKey] as Record<string, unknown>);
    if (results.length >= limit) return;
  }
  for (const val of Object.values(obj)) {
    collectRenderers(val, targetKey, results, limit);
    if (results.length >= limit) return;
  }
}

function readYtText(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const obj = field as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? (r as Record<string, unknown>).text : ''))
      .join('');
  }
  return '';
}

const YOUTUBE_SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const YOUTUBE_SEARCH_CACHE_MAX = 120;
const youtubeSearchCache = new Map<string, { expiresAt: number; tracks: Track[] }>();

const YOUTUBE_REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  Origin: 'https://www.youtube.com',
  Referer: 'https://www.youtube.com/',
};

function getCachedYouTubeSearch(cacheKey: string): Track[] | null {
  const entry = youtubeSearchCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    youtubeSearchCache.delete(cacheKey);
    return null;
  }
  return entry.tracks;
}

function setCachedYouTubeSearch(cacheKey: string, tracks: Track[]): void {
  if (youtubeSearchCache.size >= YOUTUBE_SEARCH_CACHE_MAX) {
    const oldestKey = youtubeSearchCache.keys().next().value;
    if (oldestKey) youtubeSearchCache.delete(oldestKey);
  }
  youtubeSearchCache.set(cacheKey, {
    expiresAt: Date.now() + YOUTUBE_SEARCH_CACHE_TTL_MS,
    tracks,
  });
}

async function fetchYouTubeSearchViaInnerTube(query: string, style: MusicStyle): Promise<Track[]> {
  // Strictly allowlisted YouTube InnerTube endpoint (prevents SSRF)
  const resp = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      ...YOUTUBE_REQUEST_HEADERS,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildInnerTubeSearchPayload(query)),
    signal: AbortSignal.timeout(7000),
  });

  if (!resp.ok) {
    throw new Error(`YouTube InnerTube search HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as Record<string, unknown>;
  return parseYouTubeSearchTracks(data, {
    query,
    style,
    fallbackArt: STYLE_FALLBACK_ART[style],
    estimateBpm: estimateBpmForStyle,
    estimateCamelotKey,
    parseArtistAndTitle,
    maxTracks: 16,
  });
}

async function fetchYouTubeSearchViaHtml(query: string, style: MusicStyle): Promise<Track[]> {
  // Strictly allowlisted YouTube HTML search URL (prevents SSRF)
  const searchUrl = buildYouTubeHtmlSearchUrl(query);
  const resp = await fetch(searchUrl, {
    headers: {
      ...YOUTUBE_REQUEST_HEADERS,
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+478',
    },
    signal: AbortSignal.timeout(6500),
  });

  if (!resp.ok) {
    throw new Error(`YouTube search HTML HTTP ${resp.status}`);
  }

  const html = await resp.text();
  const data = extractYtInitialData(html);
  if (!data) return [];

  return parseYouTubeSearchTracks(data, {
    query,
    style,
    fallbackArt: STYLE_FALLBACK_ART[style],
    estimateBpm: estimateBpmForStyle,
    estimateCamelotKey,
    parseArtistAndTitle,
    maxTracks: 16,
  });
}

async function fetchYouTubeSearch(query: string, style: MusicStyle): Promise<Track[]> {
  const normalizedKey = `${normalizeSearchText(query)}::${style}`;
  const cached = getCachedYouTubeSearch(normalizedKey);
  if (cached) {
    return cached;
  }

  let innerTubeError: unknown = null;
  try {
    const innerTubeTracks = await fetchYouTubeSearchViaInnerTube(query, style);
    if (innerTubeTracks.length > 0) {
      setCachedYouTubeSearch(normalizedKey, innerTubeTracks);
      return innerTubeTracks;
    }
  } catch (err) {
    innerTubeError = err;
  }

  try {
    const htmlTracks = await fetchYouTubeSearchViaHtml(query, style);
    if (htmlTracks.length > 0) {
      setCachedYouTubeSearch(normalizedKey, htmlTracks);
      return htmlTracks;
    }
    return [];
  } catch (htmlErr) {
    throw innerTubeError ?? htmlErr;
  }
}

async function fetchYouTubePlaylistData(playlistId: string): Promise<Record<string, unknown> | null> {
  // Try InnerTube browse API first (fast JSON, avoids HTML scraping blocks)
  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: {
        ...YOUTUBE_REQUEST_HEADERS,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        context: {
          client: {
            hl: 'es',
            gl: 'US',
            clientName: 'WEB',
            clientVersion: '2.20240726.00.00',
          },
        },
        browseId: `VL${playlistId}`,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as Record<string, unknown>;
      if (json && typeof json === 'object') {
        return json;
      }
    }
  } catch {
    // Fallback to HTML playlist scrape below
  }

  // Strictly construct URL on allowlisted YouTube host
  const url = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
  const resp = await fetch(url, {
    headers: {
      ...YOUTUBE_REQUEST_HEADERS,
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+478',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!resp.ok) {
    throw new Error(`YouTube playlist HTTP ${resp.status}`);
  }

  const html = await resp.text();
  return extractYtInitialData(html);
}

async function fetchYouTubePlaylist(playlistId: string, style: MusicStyle): Promise<{ playlistTitle: string; tracks: Track[] }> {
  if (!PLAYLIST_ID_RE.test(playlistId)) {
    throw new Error('ID de playlist inválido');
  }
  const data = await fetchYouTubePlaylistData(playlistId);
  if (!data) {
    return { playlistTitle: 'Playlist de YouTube', tracks: [] };
  }

  const headerTitle =
    readYtText(
      (data.metadata as Record<string, unknown> | undefined)?.playlistMetadataRenderer &&
        ((data.metadata as Record<string, unknown>).playlistMetadataRenderer as Record<string, unknown>).title,
    ) ||
    (typeof (
      (data.metadata as Record<string, unknown> | undefined)?.playlistMetadataRenderer as
        | Record<string, unknown>
        | undefined
    )?.title === 'string'
      ? String(
          (
            (data.metadata as Record<string, unknown>).playlistMetadataRenderer as Record<
              string,
              unknown
            >
          ).title,
        )
      : 'Playlist de YouTube');

  const renderers: Array<Record<string, unknown>> = [];
  collectRenderers(data, 'playlistVideoRenderer', renderers, 30);

  const tracks: Track[] = [];
  const seen = new Set<string>();

  for (const item of renderers) {
    const videoId = typeof item.videoId === 'string' ? item.videoId : '';
    if (!VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;
    const rawTitle = readYtText(item.title);
    if (!rawTitle || rawTitle === '[Private video]' || rawTitle === '[Deleted video]') continue;
    const channel = readYtText(item.shortBylineText) || 'YouTube';
    const lengthSecondsRaw = item.lengthSeconds;
    const durationSec =
      typeof lengthSecondsRaw === 'string' && Number.isFinite(Number(lengthSecondsRaw))
        ? Number(lengthSecondsRaw)
        : parseDurationText(readYtText(item.lengthText));

    const { artist, title } = parseArtistAndTitle(rawTitle, channel);
    seen.add(videoId);
    tracks.push({
      id: `yt-${videoId}`,
      videoId,
      title,
      artist,
      channel,
      album: headerTitle,
      style,
      bpm: estimateBpmForStyle(style, videoId),
      durationSec: durationSec > 0 ? durationSec : 210,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      fallbackArt: STYLE_FALLBACK_ART[style],
    });
  }

  return { playlistTitle: headerTitle, tracks };
}

async function fetchYouTubeVideoOembed(videoId: string, style: MusicStyle): Promise<Track> {
  if (!VIDEO_ID_RE.test(videoId)) {
    throw new Error('ID de video inválido');
  }
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
  const resp = await fetch(oembedUrl, {
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) {
    throw new Error(`No se encontró el video en YouTube (${resp.status})`);
  }
  const data = (await resp.json()) as { title?: string; author_name?: string };
  const rawTitle = typeof data.title === 'string' ? data.title : 'Video de YouTube';
  const channel = typeof data.author_name === 'string' ? data.author_name : 'YouTube';
  const { artist, title } = parseArtistAndTitle(rawTitle, channel);
  return {
    id: `yt-${videoId}`,
    videoId,
    title,
    artist,
    channel,
    style,
    bpm: estimateBpmForStyle(style, videoId),
    durationSec: 225,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    fallbackArt: STYLE_FALLBACK_ART[style],
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // In-memory LRU-like cache for synchronized lyrics (shared by /api/lyrics & /api/youtube/search?onlyLyrics=1)
  interface CachedLyricsRecord {
    status: 'synced' | 'plain' | 'instrumental' | 'not_found';
    syncedLyrics: string | null;
    plainLyrics: string | null;
    source: string;
  }

  const lyricsCache = new Map<string, CachedLyricsRecord>();

  async function resolveLyricsFromLrcLib(
    rawArtist: string,
    rawTitle: string,
    duration = 0,
    timeoutMs = 5000,
  ): Promise<CachedLyricsRecord> {
    const { artist, title } = extractLyricsLookupFromTrack(rawTitle, rawArtist);
    if (!title) {
      return { status: 'not_found', syncedLyrics: null, plainLyrics: null, source: 'lrclib' };
    }

    const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached) return cached;

    interface LrcLibRecord {
      instrumental?: boolean;
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
      duration?: number;
      artistName?: string;
      trackName?: string;
    }

    const headers = {
      'User-Agent': 'MixTubeDJ/1.0 (https://mixtubedj.local)',
      Accept: 'application/json',
    };

    let matched: LrcLibRecord | null = null;

    try {
      // 1. Exact lookup on allowlisted host lrclib.net
      if (artist && artist.toLowerCase() !== 'youtube') {
        const getParams = new URLSearchParams({
          artist_name: artist,
          track_name: title,
        });
        if (duration > 0) getParams.set('duration', String(duration));

        const exactResp = await fetch(`https://lrclib.net/api/get?${getParams.toString()}`, {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (exactResp.ok) {
          const data = (await exactResp.json()) as LrcLibRecord;
          if (data && (data.syncedLyrics || data.plainLyrics || data.instrumental)) {
            matched = data;
          }
        }
      }

      // 2. Fallback fuzzy search on lrclib.net (picks best synced match closest to duration)
      if (!matched) {
        const searchParams = new URLSearchParams({
          q: artist && artist.toLowerCase() !== 'youtube' ? `${artist} ${title}` : title,
        });
        const searchResp = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (searchResp.ok) {
          const list = (await searchResp.json()) as LrcLibRecord[];
          if (Array.isArray(list) && list.length > 0) {
            const withSynced = list.filter(
              (item) => typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0,
            );
            const pool = withSynced.length > 0 ? withSynced : list;
            if (duration > 0) {
              pool.sort(
                (a, b) =>
                  Math.abs((a.duration ?? duration) - duration) -
                  Math.abs((b.duration ?? duration) - duration),
              );
            }
            matched = pool[0] ?? null;
          }
        }
      }
    } catch {
      return {
        status: 'not_found',
        syncedLyrics: null,
        plainLyrics: null,
        source: 'lrclib',
      };
    }

    const payload: CachedLyricsRecord =
      !matched
        ? {
            status: 'not_found',
            syncedLyrics: null,
            plainLyrics: null,
            source: 'lrclib',
          }
        : matched.syncedLyrics && matched.syncedLyrics.trim().length > 0
          ? {
              status: 'synced',
              syncedLyrics: matched.syncedLyrics,
              plainLyrics: matched.plainLyrics ?? null,
              source: 'lrclib',
            }
          : matched.plainLyrics && matched.plainLyrics.trim().length > 0
            ? {
                status: 'plain',
                syncedLyrics: null,
                plainLyrics: matched.plainLyrics,
                source: 'lrclib',
              }
            : matched.instrumental
              ? {
                  status: 'instrumental',
                  syncedLyrics: null,
                  plainLyrics: null,
                  source: 'lrclib',
                }
              : {
                  status: 'not_found',
                  syncedLyrics: null,
                  plainLyrics: null,
                  source: 'lrclib',
                };

    if (lyricsCache.size >= 300) {
      const oldestKey = lyricsCache.keys().next().value;
      if (oldestKey) lyricsCache.delete(oldestKey);
    }
    lyricsCache.set(cacheKey, payload);
    return payload;
  }

  async function annotateAndFilterSyncedLyrics(candidates: Track[]): Promise<Track[]> {
    const slice = candidates.slice(0, 16);
    const enriched: Track[] = [];
    const batchSize = 8;
    for (let i = 0; i < slice.length; i += batchSize) {
      const batch = slice.slice(i, i + batchSize);
      const checked = await Promise.all(
        batch.map(async (track) => {
          const result = await resolveLyricsFromLrcLib(
            track.artist,
            track.title,
            track.durationSec,
            2800,
          );
          const lyricsStatus: 'synced' | 'plain' | 'none' =
            result.status === 'synced'
              ? 'synced'
              : result.status === 'plain'
                ? 'plain'
                : 'none';
          return { ...track, lyricsStatus };
        }),
      );
      enriched.push(...checked);
    }
    return filterTracksWithAvailableLyrics(enriched);
  }

  // Live YouTube search endpoint with optional real-time synced lyrics (SRT/LRC) verification
  app.get('/api/youtube/search', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const style = normalizeStyle(req.query.style);
    const onlyLyrics = req.query.onlyLyrics === '1' || req.query.onlyLyrics === 'true';

    if (!rawQuery || rawQuery.length > 120) {
      res.status(400).json({ error: 'Introduce un término de búsqueda válido (1-120 caracteres).' });
      return;
    }

    let candidateTracks: Track[] = [];
    let source: 'youtube' | 'catalog' = 'youtube';
    let liveSearchFailed = false;

    try {
      const liveTracks = await fetchYouTubeSearch(rawQuery, style);
      if (liveTracks.length > 0) {
        candidateTracks = liveTracks;
        source = 'youtube';
      }
    } catch {
      liveSearchFailed = true;
    }

    // Only fall back to local catalog entries that ACTUALLY match the user's query (never unrelated tracks!)
    if (candidateTracks.length === 0) {
      const matched = filterCatalogFallbackTracks(CURATED_TRACKS, rawQuery);
      if (matched.length > 0) {
        candidateTracks = matched;
        source = 'catalog';
      } else if (liveSearchFailed) {
        res.status(503).json({
          query: rawQuery,
          tracks: [],
          source: 'youtube',
          onlyLyrics,
          totalBeforeFilter: 0,
          error: 'No se pudo conectar con YouTube en este momento. Inténtalo de nuevo.',
        });
        return;
      }
    }

    if (onlyLyrics) {
      const verifiedSynced = await annotateAndFilterSyncedLyrics(candidateTracks);
      res.json({
        query: rawQuery,
        tracks: verifiedSynced,
        source,
        onlyLyrics: true,
        totalBeforeFilter: candidateTracks.length,
      });
      return;
    }

    res.json({
      query: rawQuery,
      tracks: candidateTracks,
      source,
      onlyLyrics: false,
      totalBeforeFilter: candidateTracks.length,
    });
  });

  // Resolve YouTube video or playlist URL
  app.get('/api/youtube/resolve', async (req, res) => {
    const rawInput = typeof req.query.input === 'string' ? req.query.input.trim() : '';
    const style = normalizeStyle(req.query.style);
    const onlyLyrics = req.query.onlyLyrics === '1' || req.query.onlyLyrics === 'true';

    const parsed = parseYouTubeInput(rawInput);
    if (parsed.kind === 'invalid') {
      res.status(400).json({
        error: 'Enlace de YouTube no válido. Pega una URL de video o playlist de youtube.com o youtu.be.',
      });
      return;
    }

    if (parsed.kind === 'playlist' && parsed.playlistId) {
      try {
        const result = await fetchYouTubePlaylist(parsed.playlistId, style);
        if (result.tracks.length > 0) {
          const finalTracks = onlyLyrics
            ? await annotateAndFilterSyncedLyrics(result.tracks)
            : result.tracks;
          res.json({
            kind: 'playlist',
            playlistTitle: result.playlistTitle,
            tracks: finalTracks,
            source: 'youtube',
          });
          return;
        }
      } catch {
        // If live playlist fetch fails, fall back gracefully if videoId is also present
      }

      if (parsed.videoId) {
        try {
          const single = await fetchYouTubeVideoOembed(parsed.videoId, style);
          if (onlyLyrics) {
            const verified = await annotateAndFilterSyncedLyrics([single]);
            if (verified.length === 0) {
              res.status(422).json({
                error: 'Esta canción no tiene letra disponible para Modo Karaoke. Elige otra canción con letra.',
              });
              return;
            }
            res.json({ kind: 'video', track: verified[0], tracks: verified, source: 'youtube' });
            return;
          }
          res.json({
            kind: 'video',
            track: single,
            tracks: [single],
            source: 'youtube',
          });
          return;
        } catch {
          // continue to error
        }
      }

      res.status(422).json({
        error: 'No se pudieron leer los videos de esa playlist. Asegúrate de que sea pública.',
      });
      return;
    }

    if (parsed.kind === 'video' && parsed.videoId) {
      // Check curated catalog first for rich metadata
      let resolvedTrack: Track | null =
        CURATED_TRACKS.find((t) => t.videoId === parsed.videoId) ?? null;
      let resolvedSource: 'catalog' | 'youtube' | 'direct' = resolvedTrack ? 'catalog' : 'youtube';

      if (!resolvedTrack) {
        try {
          resolvedTrack = await fetchYouTubeVideoOembed(parsed.videoId, style);
          resolvedSource = 'youtube';
        } catch {
          resolvedTrack = {
            id: `yt-${parsed.videoId}`,
            videoId: parsed.videoId,
            title: `Video YouTube (${parsed.videoId})`,
            artist: 'YouTube',
            channel: 'YouTube',
            style,
            bpm: estimateBpmForStyle(style, parsed.videoId),
            durationSec: 220,
            thumbnail: `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
            fallbackArt: STYLE_FALLBACK_ART[style],
          };
          resolvedSource = 'direct';
        }
      }

      if (onlyLyrics) {
        const verified = await annotateAndFilterSyncedLyrics([resolvedTrack]);
        if (verified.length === 0) {
          res.status(422).json({
            error: 'Esta canción no tiene letra disponible para Modo Karaoke. Elige otra canción con letra.',
          });
          return;
        }
        res.json({
          kind: 'video',
          track: verified[0],
          tracks: verified,
          source: resolvedSource,
        });
        return;
      }

      res.json({
        kind: 'video',
        track: resolvedTrack,
        tracks: [resolvedTrack],
        source: resolvedSource,
      });
      return;
    }

    // Fallback: treat text as search
    try {
      const tracks = await fetchYouTubeSearch(parsed.query || rawInput, style);
      res.json({ kind: 'search', tracks, source: 'youtube' });
    } catch {
      res.json({ kind: 'search', tracks: CURATED_TRACKS.slice(0, 6), source: 'catalog' });
    }
  });

  // AutoMix style discovery endpoint (rotates discovery queries per page for zero-repeat events)
  app.get('/api/youtube/style-tracks', async (req, res) => {
    const style = normalizeStyle(req.query.style);
    const rawPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '0', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 0 ? rawPage : 0;
    const queries = STYLE_SEARCH_QUERY_PACKS[style];
    const query = queries[page % queries.length];

    try {
      const liveTracks = await fetchYouTubeSearch(query, style);
      const singleSongs = liveTracks.filter(
        (t) =>
          t.durationSec >= 90 &&
          t.durationSec <= 540 &&
          !/\b(1\s*hour|2\s*hour|full\s*album|non\s*stop|megamix|dj\s*set|mixed\s*by)\b/i.test(
            t.title,
          ),
      );
      if (singleSongs.length >= 2) {
        const curated = CURATED_TRACKS.filter((t) => t.style === style);
        const merged = [...singleSongs, ...curated];
        const unique = new Map<string, Track>();
        for (const t of merged) {
          if (!unique.has(t.videoId)) unique.set(t.videoId, t);
        }
        res.json({ tracks: Array.from(unique.values()), source: 'youtube', style, page });
        return;
      }
    } catch {
      // Use curated style catalog fallback
    }

    const fallback = CURATED_TRACKS.filter((t) => t.style === style);
    res.json({ tracks: fallback, source: 'catalog', style, page });
  });

  // Flexible AutoList discovery endpoint: ANY custom style, artist, similar-artist radio, or BPM range
  app.get('/api/youtube/custom-radio', async (req, res) => {
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim() : 'style';
    const rawSeed = typeof req.query.seed === 'string' ? sanitizeCustomSeed(req.query.seed) : '';
    const rawPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '0', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 0 && rawPage <= 20 ? rawPage : 0;

    const isBpmMode = rawMode === 'bpm';
    const bpmMinRaw = Number.parseInt(typeof req.query.bpmMin === 'string' ? req.query.bpmMin : '110', 10);
    const bpmMaxRaw = Number.parseInt(typeof req.query.bpmMax === 'string' ? req.query.bpmMax : '128', 10);
    const bpmMin = Number.isFinite(bpmMinRaw) ? Math.max(60, Math.min(190, bpmMinRaw)) : 110;
    const bpmMax = Number.isFinite(bpmMaxRaw) ? Math.max(bpmMin, Math.min(200, bpmMaxRaw)) : Math.max(bpmMin, 128);

    const radioMode: CustomRadioMode =
      rawMode === 'artist' || rawMode === 'similar' ? rawMode : 'style';

    if (!isBpmMode && !rawSeed) {
      res.status(400).json({ error: 'Escribe un estilo, género o artista para generar la AutoLista.' });
      return;
    }

    const primaryQuery = isBpmMode
      ? buildBpmRangeQuery(bpmMin, bpmMax, page)
      : buildCustomRadioQuery(rawSeed, radioMode, page);

    const secondaryQuery = isBpmMode
      ? `${Math.round((bpmMin + bpmMax) / 2)} bpm hits music video`
      : `${rawSeed} songs`;

    const filterSingleSongs = (liveTracks: Track[]): Track[] =>
      liveTracks
        .filter(
          (t) =>
            t.durationSec >= 65 &&
            t.durationSec <= 600 &&
            !/\b(1\s*hour|2\s*hour|full\s*album|non\s*stop|megamix|dj\s*set|mixed\s*by|compilation|mix\s*20\d\d)\b/i.test(
              t.title,
            ),
        )
        .map((t) => ({
          ...t,
          bpm: isBpmMode
            ? estimateSmartBpmFromText(`${t.title} ${t.artist}`, t.videoId, [bpmMin, bpmMax])
            : estimateSmartBpmFromText(`${rawSeed} ${t.title} ${t.artist}`, t.videoId),
        }));

    for (const attemptQuery of [primaryQuery, secondaryQuery]) {
      try {
        const liveTracks = await fetchYouTubeSearch(attemptQuery, 'Pop & Hits');
        const singleSongs = filterSingleSongs(liveTracks);
        if (singleSongs.length > 0) {
          res.json({
            tracks: singleSongs,
            source: 'youtube',
            mode: isBpmMode ? 'bpm' : radioMode,
            seed: isBpmMode ? `${bpmMin}-${bpmMax} BPM` : rawSeed,
            page,
            isGenericFallback: false,
          });
          return;
        }
      } catch {
        // Try next query or fall through cleanly
      }
    }

    // Resilient catalog fallback matching seed keywords or BPM range ONLY if genuinely relevant
    const matchedCatalog = isBpmMode
      ? CURATED_TRACKS.filter((t) => isBpmInRange(t.bpm, bpmMin, bpmMax, true))
      : CURATED_TRACKS.filter((t) => {
          const q = rawSeed.toLowerCase();
          return (
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.style.toLowerCase().includes(q)
          );
        });

    if (matchedCatalog.length > 0) {
      res.json({
        tracks: matchedCatalog,
        source: 'catalog',
        mode: isBpmMode ? 'bpm' : radioMode,
        seed: isBpmMode ? `${bpmMin}-${bpmMax} BPM` : rawSeed,
        page,
        isGenericFallback: false,
      });
      return;
    }

    // Do NOT disguise unrelated House/Dance catalog tracks as K-Pop or another custom genre
    res.json({
      tracks: [],
      source: 'unavailable',
      mode: isBpmMode ? 'bpm' : radioMode,
      seed: isBpmMode ? `${bpmMin}-${bpmMax} BPM` : rawSeed,
      page,
      isGenericFallback: true,
      warning: `YouTube tardó en responder para "${rawSeed}". Pulsa "Generar AutoLista" para reintentar.`,
    });
  });

  // Synchronized LRC Lyrics endpoint (allowlisted lrclib.net public open-source database, zero API keys)
  app.get('/api/lyrics', async (req, res) => {
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const rawDuration = Number.parseInt(
      typeof req.query.duration === 'string' ? req.query.duration : '0',
      10,
    );
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 3600 ? rawDuration : 0;

    if (!rawTitle || rawTitle.length > 160 || rawArtist.length > 160) {
      res.status(400).json({
        error: 'Se requiere un título válido (1-160 caracteres) para buscar la letra.',
      });
      return;
    }

    const payload = await resolveLyricsFromLrcLib(rawArtist, rawTitle, duration, 5500);
    res.json(payload);
  });

  // =========================================================================
  // Live Stage Sync & Tablet/Smartphone Remote Control Bridge (SSE + REST)
  // Bridges cross-origin iframe storage partitioning & multi-device LAN rooms
  // =========================================================================
  interface StageRoomEntry {
    latestState: Record<string, unknown> | null;
    updatedAt: number;
    stageClients: Set<express.Response>;
    boothClients: Set<express.Response>;
    audienceClients: Set<express.Response>;
    audienceState: AudienceRoomSnapshot;
  }

  const stageRooms = new Map<string, StageRoomEntry>();
  const autoStageClients = new Set<express.Response>();
  const autoAudienceClients = new Set<express.Response>();
  let mostRecentRoomId: string | null = null;

  const getOrCreateRoom = (roomId: string): StageRoomEntry => {
    let room = stageRooms.get(roomId);
    if (!room) {
      if (stageRooms.size >= 100) {
        let oldestKey: string | null = null;
        let oldestTime = Infinity;
        for (const [k, v] of stageRooms.entries()) {
          if (
            v.stageClients.size === 0 &&
            v.boothClients.size === 0 &&
            v.audienceClients.size === 0 &&
            v.updatedAt < oldestTime
          ) {
            oldestTime = v.updatedAt;
            oldestKey = k;
          }
        }
        if (oldestKey) stageRooms.delete(oldestKey);
      }
      room = {
        latestState: null,
        updatedAt: Date.now(),
        stageClients: new Set(),
        boothClients: new Set(),
        audienceClients: new Set(),
        audienceState: createEmptyAudienceRoomSnapshot(roomId),
      };
      stageRooms.set(roomId, room);
    }
    return room;
  };

  const writeSseEvent = (client: express.Response, eventName: string, data: unknown) => {
    try {
      client.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // Disconnected client will be cleaned up on close
    }
  };

  const broadcastAudienceState = (roomId: string) => {
    const room = stageRooms.get(roomId);
    if (!room) return;
    room.audienceState = {
      ...room.audienceState,
      roomId,
      updatedAt: Date.now(),
    };
    const snapshot = room.audienceState;
    for (const client of room.audienceClients) {
      writeSseEvent(client, 'audience_state', snapshot);
    }
    for (const boothClient of room.boothClients) {
      writeSseEvent(boothClient, 'audience_state', snapshot);
    }
    if (mostRecentRoomId === roomId) {
      for (const autoClient of autoAudienceClients) {
        writeSseEvent(autoClient, 'audience_state', snapshot);
      }
    }
  };

  const notifyBoothViewerCount = (roomId: string) => {
    const room = stageRooms.get(roomId);
    if (!room) return;
    const totalViewers =
      room.stageClients.size + (mostRecentRoomId === roomId ? autoStageClients.size : 0);
    for (const boothClient of room.boothClients) {
      writeSseEvent(boothClient, 'viewers', { roomId, viewers: totalViewers });
    }
  };

  // Booth pushes latest live stage snapshot -> fans out to TV / Projector & Remote clients
  app.post('/api/stage/sync', (req, res) => {
    const body = req.body as { roomId?: unknown; payload?: unknown } | undefined;
    const roomId = normalizeRoomId(body?.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Código de sala inválido.' });
      return;
    }
    if (!isValidStageMessage({ type: 'STAGE_STATE', payload: body?.payload })) {
      res.status(400).json({ error: 'Payload de sincronización inválido.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    const enrichedPayload = {
      ...(body!.payload as Record<string, unknown>),
      roomId,
    };
    room.latestState = enrichedPayload;
    room.updatedAt = Date.now();
    mostRecentRoomId = roomId;

    for (const client of room.stageClients) {
      writeSseEvent(client, 'state', enrichedPayload);
    }
    for (const autoClient of autoStageClients) {
      writeSseEvent(autoClient, 'state', enrichedPayload);
    }

    const totalViewers = room.stageClients.size + autoStageClients.size;
    res.json({ ok: true, roomId, viewers: totalViewers });
  });

  // Fast JSON snapshot read for immediate hydration
  app.get('/api/stage/state', (req, res) => {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
    const requestedRoom = normalizeRoomId(rawRoom);
    const resolvedRoomId =
      requestedRoom && requestedRoom !== DEFAULT_AUTO_ROOM_ID
        ? requestedRoom
        : mostRecentRoomId;
    const room = resolvedRoomId ? stageRooms.get(resolvedRoomId) : undefined;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      roomId: resolvedRoomId,
      state: room?.latestState ?? null,
      viewers: room ? room.stageClients.size + autoStageClients.size : 0,
    });
  });

  // SSE stream consumed by Secondary TV / Projector (?stage=1) & Tablet/Phone Remote (?remote=1)
  app.get('/api/stage/stream', (req, res) => {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
    const normalized = normalizeRoomId(rawRoom);
    const isAuto = !normalized || normalized === DEFAULT_AUTO_ROOM_ID;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    if (isAuto) {
      autoStageClients.add(res);
      if (mostRecentRoomId) {
        const recentRoom = stageRooms.get(mostRecentRoomId);
        if (recentRoom?.latestState) {
          writeSseEvent(res, 'state', recentRoom.latestState);
        }
        notifyBoothViewerCount(mostRecentRoomId);
      }
    } else {
      const room = getOrCreateRoom(normalized);
      room.stageClients.add(res);
      if (room.latestState) {
        writeSseEvent(res, 'state', room.latestState);
      }
      notifyBoothViewerCount(normalized);
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      if (isAuto) {
        autoStageClients.delete(res);
        if (mostRecentRoomId) notifyBoothViewerCount(mostRecentRoomId);
      } else {
        const room = stageRooms.get(normalized);
        if (room) {
          room.stageClients.delete(res);
          notifyBoothViewerCount(normalized);
        }
      }
    });
  });

  // Tablet / Smartphone Remote Control sends DJ command to Booth
  app.post('/api/stage/command', (req, res) => {
    const body = req.body as { roomId?: unknown; command?: unknown } | undefined;
    const requestedRoom = normalizeRoomId(body?.roomId);
    const targetRoomId =
      requestedRoom && requestedRoom !== DEFAULT_AUTO_ROOM_ID
        ? requestedRoom
        : mostRecentRoomId;

    if (!targetRoomId) {
      res.status(404).json({ error: 'No hay ninguna cabina DJ activa conectada.' });
      return;
    }
    if (!isValidRemoteCommand(body?.command)) {
      res.status(400).json({ error: 'Comando remoto no reconocido.' });
      return;
    }

    const room = stageRooms.get(targetRoomId);
    if (!room) {
      res.status(404).json({ error: 'Sala de cabina no encontrada.' });
      return;
    }

    for (const boothClient of room.boothClients) {
      writeSseEvent(boothClient, 'command', {
        roomId: targetRoomId,
        command: body!.command,
        sentAt: Date.now(),
      });
    }

    res.json({ ok: true, roomId: targetRoomId, delivered: room.boothClients.size });
  });

  // SSE stream consumed by the DJ Booth to receive remote commands & viewer counts
  app.get('/api/stage/commands', (req, res) => {
    const roomId = normalizeRoomId(req.query.room);
    if (!roomId) {
      res.status(400).json({ error: 'Código de sala inválido.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const room = getOrCreateRoom(roomId);
    room.boothClients.add(res);
    mostRecentRoomId = mostRecentRoomId ?? roomId;
    notifyBoothViewerCount(roomId);
    writeSseEvent(res, 'audience_state', room.audienceState);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      room.boothClients.delete(res);
    });
  });

  // =========================================================================
  // Interactive Audience QR Portal (Modo Rockola + Modo Karaoke) — REST + SSE
  // =========================================================================

  // Immediate snapshot for Audience Portal (?audience=1&room=XXXX) & Console
  app.get('/api/audience/state', (req, res) => {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
    const requestedRoom = normalizeRoomId(rawRoom);
    const resolvedRoomId =
      requestedRoom && requestedRoom !== DEFAULT_AUTO_ROOM_ID
        ? requestedRoom
        : mostRecentRoomId;

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!resolvedRoomId) {
      res.json({
        roomId: null,
        state: createEmptyAudienceRoomSnapshot(DEFAULT_AUTO_ROOM_ID),
      });
      return;
    }

    const room = getOrCreateRoom(resolvedRoomId);
    res.json({
      roomId: resolvedRoomId,
      state: room.audienceState,
    });
  });

  // Real-time SSE stream consumed by participant phones (?audience=1)
  app.get('/api/audience/stream', (req, res) => {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
    const normalized = normalizeRoomId(rawRoom);
    const isAuto = !normalized || normalized === DEFAULT_AUTO_ROOM_ID;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    if (isAuto) {
      autoAudienceClients.add(res);
      if (mostRecentRoomId) {
        const recent = stageRooms.get(mostRecentRoomId);
        if (recent) {
          writeSseEvent(res, 'audience_state', recent.audienceState);
        }
      }
    } else {
      const room = getOrCreateRoom(normalized);
      room.audienceClients.add(res);
      writeSseEvent(res, 'audience_state', room.audienceState);
    }

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      if (isAuto) {
        autoAudienceClients.delete(res);
      } else {
        const room = stageRooms.get(normalized);
        room?.audienceClients.delete(res);
      }
    });
  });

  // Guest submits a YouTube song into Rockola Queue or Karaoke Queue
  app.post('/api/audience/request', (req, res) => {
    const body = req.body as { roomId?: unknown } | undefined;
    const requestedRoom = normalizeRoomId(body?.roomId);
    const targetRoomId =
      requestedRoom && requestedRoom !== DEFAULT_AUTO_ROOM_ID
        ? requestedRoom
        : mostRecentRoomId;

    if (!targetRoomId) {
      res.status(404).json({ error: 'No hay ninguna sala DJ activa. Escanea el código QR de la consola.' });
      return;
    }

    const room = getOrCreateRoom(targetRoomId);
    if (!room.audienceState.acceptingRequests) {
      res.status(403).json({ error: 'El DJ pausó temporalmente las solicitudes del público.' });
      return;
    }

    const validated = validateAudienceRequestPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { mode, track, singerName, requestedBy, clientRequestId } = validated.data;

    if (mode === 'rockola') {
      if (room.audienceState.rockolaQueue.length >= 60) {
        res.status(429).json({ error: 'La cola Rockola alcanzó el límite temporal (60 canciones).' });
        return;
      }
      const next = enqueueRockolaRequest(
        room.audienceState.rockolaQueue,
        room.audienceState.rockolaHistory,
        {
          clientRequestId,
          track,
          requestedBy,
          requestedAt: Date.now(),
        },
      );
      room.audienceState = {
        ...room.audienceState,
        rockolaQueue: next.queue,
        rockolaHistory: next.history.slice(-80),
        updatedAt: Date.now(),
      };
      room.updatedAt = Date.now();
      broadcastAudienceState(targetRoomId);
      res.json({
        ok: true,
        mode: 'rockola',
        entry: next.added,
        duplicated: next.duplicated,
        state: room.audienceState,
      });
      return;
    }

    // mode === 'karaoke'
    if (room.audienceState.karaokeRequests.length >= 60) {
      res.status(429).json({ error: 'La cola de Karaoke alcanzó el límite temporal (60 turnos).' });
      return;
    }

    const nextKar = enqueueAudienceKaraokeRequest(
      room.audienceState.karaokeRequests,
      {
        clientRequestId,
        singerName: singerName!,
        track,
        requestedAt: Date.now(),
      },
      room.audienceState.karaokeActive,
    );
    room.audienceState = {
      ...room.audienceState,
      karaokeRequests: nextKar.requests,
      updatedAt: Date.now(),
    };
    room.updatedAt = Date.now();
    broadcastAudienceState(targetRoomId);
    res.json({
      ok: true,
      mode: 'karaoke',
      entry: nextKar.added,
      duplicated: nextKar.duplicated,
      state: room.audienceState,
    });
  });

  // Console authoritative updates (consume Rockola track, activate Karaoke mode, remove/clear, nowPlaying)
  app.post('/api/audience/console-sync', (req, res) => {
    const body = req.body as
      | {
          roomId?: unknown;
          action?: unknown;
          requestId?: unknown;
          status?: unknown;
          karaokeActive?: unknown;
          rockolaAutoMixActive?: unknown;
          acceptingRequests?: unknown;
          qrVisibleOnStage?: unknown;
          nowPlaying?: unknown;
          clearHistory?: unknown;
        }
      | undefined;

    const roomId = normalizeRoomId(body?.roomId);
    if (!roomId || roomId === DEFAULT_AUTO_ROOM_ID) {
      res.status(400).json({ error: 'Código de sala inválido.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    mostRecentRoomId = roomId;
    const action = typeof body?.action === 'string' ? body.action : 'set_status';
    const cur = room.audienceState;

    if (action === 'set_status') {
      const nextKaraokeActive =
        typeof body?.karaokeActive === 'boolean' ? body.karaokeActive : cur.karaokeActive;

      // When console activates Karaoke mode, promote all waiting audience karaoke requests to active
      const nextKaraokeRequests = nextKaraokeActive
        ? cur.karaokeRequests.map((item) =>
            item.status === 'waiting_karaoke' ? { ...item, status: 'active' as const } : item,
          )
        : cur.karaokeRequests;

      let nextNowPlaying: AudienceNowPlaying | null = cur.nowPlaying;
      if (body?.nowPlaying === null) {
        nextNowPlaying = null;
      } else if (body?.nowPlaying && typeof body.nowPlaying === 'object') {
        const np = body.nowPlaying as Record<string, unknown>;
        if (typeof np.title === 'string' && typeof np.artist === 'string') {
          nextNowPlaying = {
            title: np.title.slice(0, 140),
            artist: np.artist.slice(0, 100),
            thumbnail:
              typeof np.thumbnail === 'string' && np.thumbnail.startsWith('https://i.ytimg.com/')
                ? np.thumbnail
                : undefined,
            mode: np.mode === 'rockola' || np.mode === 'karaoke' ? np.mode : 'dj',
            singerName: typeof np.singerName === 'string' ? np.singerName.slice(0, 40) : null,
          };
        }
      }

      room.audienceState = {
        ...cur,
        karaokeActive: nextKaraokeActive,
        rockolaAutoMixActive:
          typeof body?.rockolaAutoMixActive === 'boolean'
            ? body.rockolaAutoMixActive
            : cur.rockolaAutoMixActive,
        acceptingRequests:
          typeof body?.acceptingRequests === 'boolean'
            ? body.acceptingRequests
            : cur.acceptingRequests,
        qrVisibleOnStage:
          typeof body?.qrVisibleOnStage === 'boolean'
            ? body.qrVisibleOnStage
            : cur.qrVisibleOnStage,
        nowPlaying: nextNowPlaying,
        karaokeRequests: nextKaraokeRequests,
        updatedAt: Date.now(),
      };
    } else if (action === 'consume_rockola' && typeof body?.requestId === 'string') {
      const targetId = body.requestId;
      room.audienceState = {
        ...cur,
        rockolaQueue: cur.rockolaQueue.filter((item) => item.id !== targetId),
        rockolaHistory: cur.rockolaHistory.map((item) =>
          item.id === targetId ? { ...item, status: 'played' as const } : item,
        ),
        updatedAt: Date.now(),
      };
    } else if (action === 'remove_rockola' && typeof body?.requestId === 'string') {
      const targetId = body.requestId;
      room.audienceState = {
        ...cur,
        rockolaQueue: cur.rockolaQueue.filter((item) => item.id !== targetId),
        updatedAt: Date.now(),
      };
    } else if (action === 'clear_rockola_queue') {
      room.audienceState = {
        ...cur,
        rockolaQueue: [],
        rockolaHistory: body?.clearHistory === true ? [] : cur.rockolaHistory,
        updatedAt: Date.now(),
      };
    } else if (action === 'remove_karaoke' && typeof body?.requestId === 'string') {
      const targetId = body.requestId;
      room.audienceState = {
        ...cur,
        karaokeRequests: cur.karaokeRequests.filter((item) => item.id !== targetId),
        updatedAt: Date.now(),
      };
    } else if (action === 'update_karaoke_status' && typeof body?.requestId === 'string') {
      const targetId = body.requestId;
      const validStatuses = new Set<AudienceKaraokeStatus>([
        'waiting_karaoke',
        'active',
        'singing',
        'done',
      ]);
      if (typeof body?.status === 'string' && validStatuses.has(body.status as AudienceKaraokeStatus)) {
        const nextStatus = body.status as AudienceKaraokeStatus;
        room.audienceState = {
          ...cur,
          karaokeRequests: cur.karaokeRequests.map((item) =>
            item.id === targetId ? { ...item, status: nextStatus } : item,
          ),
          updatedAt: Date.now(),
        };
      }
    }

    room.updatedAt = Date.now();
    broadcastAudienceState(roomId);
    res.json({ ok: true, state: room.audienceState });
  });

  // Audience Rockola Similar Tracks Discovery (separated by style & BPM from the audience's requested set)
  app.get('/api/youtube/rockola-similar', async (req, res) => {
    const rawRoom = typeof req.query.room === 'string' ? req.query.room : '';
    const roomId = normalizeRoomId(rawRoom);
    const rawPage = Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '0', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 0 && rawPage <= 12 ? rawPage : 0;

    const room = roomId && roomId !== DEFAULT_AUTO_ROOM_ID ? stageRooms.get(roomId) : undefined;
    const historyTracks: Track[] = room
      ? room.audienceState.rockolaHistory.map((r) => r.track)
      : [];

    const profile = analyzeAudienceVibeProfile(historyTracks);
    const queries = buildCrowdSimilarityQueries(historyTracks, page);
    const requestedIds = new Set(historyTracks.map((t) => t.videoId));

    const fetchedMap = new Map<string, Track>();
    let usedYouTube = false;

    const searchResults = await Promise.allSettled(
      queries.slice(0, 2).map((q) => fetchYouTubeSearch(q, profile.dominantStyles[0] ?? 'Pop & Hits')),
    );

    for (const outcome of searchResults) {
      if (outcome.status !== 'fulfilled') continue;
      for (const rawTrack of outcome.value) {
        if (
          rawTrack.durationSec < 65 ||
          rawTrack.durationSec > 540 ||
          /\b(1\s*hour|2\s*hour|full\s*album|non\s*stop|megamix|dj\s*set|mixed\s*by|compilation)\b/i.test(
            rawTrack.title,
          )
        ) {
          continue;
        }
        if (requestedIds.has(rawTrack.videoId) || fetchedMap.has(rawTrack.videoId)) continue;
        const enriched = normalizeAudienceTrack({
          ...rawTrack,
          style: inferMusicStyleFromTrack(rawTrack),
          bpm: estimateSmartBpmFromText(`${rawTrack.title} ${rawTrack.artist}`, rawTrack.videoId),
        });
        fetchedMap.set(enriched.videoId, enriched);
        usedYouTube = true;
      }
    }

    // Merge curated style-matched tracks as resilient continuity buffer (never empty)
    const preferredStyles = new Set<MusicStyle>(profile.dominantStyles);
    const curatedMatches = CURATED_TRACKS.filter(
      (t) =>
        !requestedIds.has(t.videoId) &&
        !fetchedMap.has(t.videoId) &&
        (preferredStyles.size === 0 || preferredStyles.has(t.style)),
    );
    for (const t of curatedMatches) {
      fetchedMap.set(t.videoId, t);
    }

    if (fetchedMap.size < 8) {
      for (const t of CURATED_TRACKS) {
        if (!requestedIds.has(t.videoId) && !fetchedMap.has(t.videoId)) {
          fetchedMap.set(t.videoId, t);
        }
      }
    }

    res.json({
      tracks: Array.from(fetchedMap.values()),
      profile,
      source: usedYouTube ? 'youtube' : 'catalog',
      page,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MixTube DJ server listening on http://localhost:${port}`);
  });
}

startServer();
