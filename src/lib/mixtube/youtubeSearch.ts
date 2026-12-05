import type { CamelotKey, MusicStyle, Track } from './types';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Normaliza texto para comparación insensible a mayúsculas y tildes/diacríticos.
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Construye el payload JSON para la API oficial InnerTube de YouTube (`youtubei/v1/search`).
 * Filtra únicamente videos (`EgIQAQ%3D%3D`) para evitar canales/listas irrelevantes.
 */
export function buildInnerTubeSearchPayload(query: string): {
  context: {
    client: {
      hl: string;
      gl: string;
      clientName: string;
      clientVersion: string;
    };
  };
  query: string;
  params: string;
} {
  return {
    context: {
      client: {
        hl: 'es',
        gl: 'US',
        clientName: 'WEB',
        clientVersion: '2.20240726.00.00',
      },
    },
    query: query.trim(),
    params: 'EgIQAQ%3D%3D',
  };
}

/**
 * Construye la URL HTML de respaldo de búsqueda en YouTube con parámetro `sp` bien codificado
 * (evita la doble codificación `%253D%253D` que provocaba respuestas inconsistentes).
 */
export function buildYouTubeHtmlSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}&sp=EgIQAQ%3D%3D`;
}

/**
 * Lee texto enriquecido de nodos YouTube (`simpleText` o `runs[]`).
 */
export function readYouTubeTextField(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const obj = field as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? String((r as Record<string, unknown>).text)
          : '',
      )
      .join('');
  }
  return '';
}

/**
 * Convierte cadenas de duración tipo `3:45` o `1:12:05` en segundos.
 */
export function parseYouTubeDurationText(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 215;
}

/**
 * Recolecta nodos por clave (e.g. `videoRenderer` o `playlistVideoRenderer`) de respuestas
 * InnerTube JSON o `ytInitialData`.
 */
export function collectYouTubeRenderers(
  node: unknown,
  targetKey: string,
  results: Array<Record<string, unknown>>,
  limit = 36,
): void {
  if (!node || typeof node !== 'object' || results.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectYouTubeRenderers(item, targetKey, results, limit);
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
    collectYouTubeRenderers(val, targetKey, results, limit);
    if (results.length >= limit) return;
  }
}

export interface ParseYouTubeSearchOptions {
  query: string;
  style: MusicStyle;
  fallbackArt: string;
  estimateBpm: (style: MusicStyle, seed: string) => number;
  estimateCamelotKey: (seed: string) => CamelotKey;
  parseArtistAndTitle: (rawTitle: string, channel: string) => { artist: string; title: string };
  maxTracks?: number;
}

/**
 * Extrae tracks reproducibles desde una respuesta JSON de búsqueda de YouTube
 * (compatible con InnerTube API y con `ytInitialData` de HTML).
 */
export function parseYouTubeSearchTracks(
  data: unknown,
  options: ParseYouTubeSearchOptions,
): Track[] {
  const {
    query,
    style,
    fallbackArt,
    estimateBpm,
    estimateCamelotKey,
    parseArtistAndTitle,
    maxTracks = 16,
  } = options;

  const renderers: Array<Record<string, unknown>> = [];
  // Recolectamos más renderers porque los primeros resultados suelen incluir mixes largos de 1-2h
  collectYouTubeRenderers(data, 'videoRenderer', renderers, Math.max(36, maxTracks * 3));

  const queryNorm = normalizeSearchText(query);
  const allowLongSets = /\b(set|mix|session|sesion|concierto|concert|live|en vivo|megamix|album|full)\b/.test(
    queryNorm,
  );

  const tracks: Track[] = [];
  const seen = new Set<string>();

  for (const item of renderers) {
    if (tracks.length >= maxTracks) break;
    const videoId = typeof item.videoId === 'string' ? item.videoId : '';
    if (!VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;

    const rawTitle = readYouTubeTextField(item.title);
    if (!rawTitle) continue;

    const channel =
      readYouTubeTextField(item.ownerText) ||
      readYouTubeTextField(item.longBylineText) ||
      readYouTubeTextField(item.shortBylineText) ||
      'YouTube';

    const lengthText = readYouTubeTextField(item.lengthText);
    // Saltar transmisiones en vivo 24/7 sin duración fija (incompatibles con mezcla/cue)
    if (!lengthText) {
      const badges = Array.isArray(item.badges) ? item.badges : [];
      const isLiveBadge = badges.some((badge) => {
        if (!badge || typeof badge !== 'object') return false;
        const meta = (badge as Record<string, unknown>).metadataBadgeRenderer as
          | Record<string, unknown>
          | undefined;
        const styleStr = typeof meta?.style === 'string' ? meta.style : '';
        return styleStr.includes('LIVE');
      });
      if (isLiveBadge) continue;
    }

    const durationSec = lengthText ? parseYouTubeDurationText(lengthText) : 220;
    if (durationSec > 900 && !allowLongSets) {
      continue;
    }

    const { artist, title } = parseArtistAndTitle(rawTitle, channel);
    const badges = Array.isArray(item.badges) ? item.badges : [];
    const hasYoutubeCaptions = badges.some((badge) => {
      if (!badge || typeof badge !== 'object') return false;
      const meta = (badge as Record<string, unknown>).metadataBadgeRenderer as
        | Record<string, unknown>
        | undefined;
      const label = typeof meta?.label === 'string' ? meta.label.trim() : '';
      return /^(cc|subt[íi]tulos|captions)$/i.test(label);
    });

    seen.add(videoId);
    tracks.push({
      id: `yt-${videoId}`,
      videoId,
      title,
      artist,
      channel,
      style,
      bpm: estimateBpm(style, videoId),
      camelotKey: estimateCamelotKey(videoId),
      durationSec,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      fallbackArt,
      hasYoutubeCaptions,
    });
  }

  return tracks;
}

/**
 * Filtra pistas del catálogo curado como respaldo ÚNICAMENTE cuando coinciden realmente
 * con la búsqueda del usuario (insensible a tildes). Nunca devuelve pistas no relacionadas.
 */
export function filterCatalogFallbackTracks(catalog: readonly Track[], query: string): Track[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(' ').filter((tok) => tok.length >= 2);
  if (tokens.length === 0) return [];

  return catalog.filter((track) => {
    const haystack = normalizeSearchText(
      `${track.title} ${track.artist} ${track.style} ${track.album ?? ''} ${track.channel ?? ''}`,
    );
    if (haystack.includes(normalizedQuery)) return true;
    return tokens.every((tok) => haystack.includes(tok));
  });
}

/**
 * Comprueba si una respuesta de búsqueda pertenece a la solicitud más reciente
 * para evitar que respuestas tardías sobrescriban la lista con resultados anteriores.
 */
export function isLatestSearchRequest(requestId: number, activeRequestId: number): boolean {
  return requestId > 0 && requestId === activeRequestId;
}
