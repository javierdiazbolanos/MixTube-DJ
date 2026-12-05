import { useEffect, useState } from 'react';
import type { Track } from '../lib/mixtube/types';
import {
  buildFallbackPlainLines,
  parseLrcLyrics,
  type TrackLyricsPayload,
} from '../lib/mixtube/karaokeEngine';

const clientLyricsCache = new Map<string, TrackLyricsPayload>();

/**
 * Hook ligero que obtiene y cachea la letra sincronizada (LRC) para una pista desde `/api/lyrics`.
 * Solo consulta la red cuando `enabled` es `true`, manteniendo 0 tráfico innecesario si Karaoke está apagado.
 */
export function useTrackLyrics(
  track: Track | null,
  enabled: boolean,
): TrackLyricsPayload | null {
  const [payload, setPayload] = useState<TrackLyricsPayload | null>(null);

  useEffect(() => {
    if (!enabled || !track) {
      return;
    }

    const cached = clientLyricsCache.get(track.videoId);
    if (cached) {
      setPayload(cached);
      return;
    }

    let cancelled = false;
    setPayload({
      videoId: track.videoId,
      status: 'loading',
      lines: [],
      isSynced: false,
    });

    const controller = new AbortController();
    const params = new URLSearchParams({
      artist: track.artist,
      title: track.title,
      duration: String(Math.round(track.durationSec || 0)),
    });

    fetch(`/api/lyrics?${params.toString()}`, { signal: controller.signal })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        return (await resp.json()) as {
          status?: 'synced' | 'plain' | 'instrumental' | 'not_found';
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
          source?: string;
        };
      })
      .then((data) => {
        if (cancelled) return;

        let next: TrackLyricsPayload;
        if (data.status === 'synced' && data.syncedLyrics) {
          const parsed = parseLrcLyrics(data.syncedLyrics);
          next =
            parsed.length > 0
              ? {
                  videoId: track.videoId,
                  status: 'synced',
                  lines: parsed,
                  isSynced: true,
                  source: data.source || 'lrclib',
                }
              : {
                  videoId: track.videoId,
                  status: 'not_found',
                  lines: [],
                  isSynced: false,
                  source: data.source || 'lrclib',
                };
        } else if (data.status === 'plain' && data.plainLyrics) {
          const estimated = buildFallbackPlainLines(data.plainLyrics, track.durationSec);
          next = {
            videoId: track.videoId,
            status: estimated.length > 0 ? 'plain' : 'not_found',
            lines: estimated,
            isSynced: false,
            source: data.source || 'lrclib',
          };
        } else if (data.status === 'instrumental') {
          next = {
            videoId: track.videoId,
            status: 'instrumental',
            lines: [],
            isSynced: false,
            source: data.source || 'lrclib',
          };
        } else {
          next = {
            videoId: track.videoId,
            status: 'not_found',
            lines: [],
            isSynced: false,
            source: data.source || 'lrclib',
          };
        }

        clientLyricsCache.set(track.videoId, next);
        setPayload(next);
      })
      .catch(() => {
        if (cancelled) return;
        setPayload({
          videoId: track.videoId,
          status: 'not_found',
          lines: [],
          isSynced: false,
        });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [track?.videoId, track?.artist, track?.title, track?.durationSec, enabled]);

  if (!track) return null;
  if (payload && payload.videoId === track.videoId) return payload;
  return clientLyricsCache.get(track.videoId) ?? null;
}
