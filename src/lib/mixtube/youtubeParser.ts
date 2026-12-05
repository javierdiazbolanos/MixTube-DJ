/**
 * @module mixtube/youtubeParser
 * @description Analizador seguro (anti-SSRF) de URLs de YouTube (videos, shorts, playlists)
 * y limpiador de títulos para mostrar artista y canción con formato profesional de televisión/club.
 */

import type { ParsedYouTubeInput } from './types';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;

/**
 * Analiza la entrada del usuario (URL de video, URL de playlist, ID directo o texto de búsqueda)
 * validando estrictamente dominios oficiales de YouTube.
 */
export function parseYouTubeInput(rawInput: string): ParsedYouTubeInput {
  const input = rawInput.trim();
  if (!input) {
    return { kind: 'invalid' };
  }

  if (!input.includes(' ') && !input.includes('.') && VIDEO_ID_REGEX.test(input)) {
    return { kind: 'video', videoId: input };
  }

  if (
    !input.includes(' ') &&
    !input.includes('.') &&
    /^(PL|RD|OLAK|UU|FL)[A-Za-z0-9_-]{8,60}$/.test(input)
  ) {
    return { kind: 'playlist', playlistId: input };
  }

  const looksLikeUrl = /^https?:\/\//i.test(input) || /(youtube\.com|youtu\.be)\//i.test(input);
  if (looksLikeUrl) {
    const normalized = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    try {
      const url = new URL(normalized);
      const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      const allowedHosts = new Set(['youtube.com', 'music.youtube.com', 'youtu.be']);
      if (!allowedHosts.has(host)) {
        return { kind: 'invalid' };
      }

      const listParam = url.searchParams.get('list');
      const vParam = url.searchParams.get('v');

      if (url.pathname.startsWith('/playlist') && listParam && PLAYLIST_ID_REGEX.test(listParam)) {
        return { kind: 'playlist', playlistId: listParam };
      }

      if (vParam && VIDEO_ID_REGEX.test(vParam)) {
        if (listParam && PLAYLIST_ID_REGEX.test(listParam) && url.pathname === '/watch') {
          return { kind: 'playlist', playlistId: listParam, videoId: vParam };
        }
        return { kind: 'video', videoId: vParam };
      }

      if (host === 'youtu.be') {
        const seg = url.pathname.replace(/^\/+/, '').split('/')[0];
        if (seg && VIDEO_ID_REGEX.test(seg)) {
          if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
            return { kind: 'playlist', playlistId: listParam, videoId: seg };
          }
          return { kind: 'video', videoId: seg };
        }
      }

      const pathMatch = url.pathname.match(/^\/(shorts|embed|live)\/([A-Za-z0-9_-]{11})/);
      if (pathMatch && VIDEO_ID_REGEX.test(pathMatch[2])) {
        return { kind: 'video', videoId: pathMatch[2] };
      }

      return { kind: 'invalid' };
    } catch {
      return { kind: 'invalid' };
    }
  }

  return { kind: 'search', query: input.slice(0, 120) };
}

/**
 * Limpia títulos crudos de YouTube (removiendo "(Official Video)", "[4K]", etc.)
 * para obtener `artist` y `title` limpios para rótulos profesionales.
 */
export function parseArtistAndTitle(
  rawTitle: string,
  channelName: string,
): { artist: string; title: string } {
  const cleaned = rawTitle
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|hd|4k|hq|visualizer|video\s*oficial|audio\s*oficial|remastered(?:\s*\d{4})?)[\)\]]/gi,
      '',
    )
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const separators = [' - ', ' — ', ' – ', ' : '];
  for (const sep of separators) {
    const idx = cleaned.indexOf(sep);
    if (idx > 0 && idx < cleaned.length - sep.length) {
      const left = cleaned.slice(0, idx).trim();
      const right = cleaned.slice(idx + sep.length).trim();
      if (left.length >= 2 && right.length >= 2) {
        return { artist: left, title: right };
      }
    }
  }

  const cleanChannel = channelName
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/Official$/i, '')
    .trim();

  return {
    artist: cleanChannel || 'Artista en YouTube',
    title: cleaned || rawTitle.trim() || 'Sin título',
  };
}
