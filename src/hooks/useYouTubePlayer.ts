import { useEffect, useRef, useState } from 'react';

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  loadVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  setVolume: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  unloadModule?: (moduleName: string) => void;
  setOption?: (moduleName: string, option: string, value: unknown) => void;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        config: {
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onApiChange?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<boolean> | null = null;

/**
 * Desactiva forzosamente los subtítulos nativos (CC) de YouTube incluso si el usuario
 * los tiene activados por defecto en su cuenta de Google/YouTube.
 */
function disableYouTubeCaptions(player: YTPlayerInstance | null | undefined): void {
  if (!player) return;
  try {
    player.setOption?.('captions', 'track', {});
    player.setOption?.('cc', 'track', {});
    player.unloadModule?.('captions');
    player.unloadModule?.('cc');
  } catch {
    // Algunos videos no cargan el módulo de subtítulos
  }
}

function loadYouTubeIframeApi(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.YT && window.YT.Player) return Promise.resolve(true);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<boolean>((resolve) => {
    const timeoutId = window.setTimeout(() => resolve(false), 6000);
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      if (prevCallback) prevCallback();
      resolve(true);
    };

    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(false);
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface DeckPlayerHandle {
  isApiReady: boolean;
  isPlayingVideo: boolean;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  loadTrack: (videoId: string, autoplay: boolean, startSeconds?: number) => void;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
  getTime: () => { currentTime: number; duration: number } | null;
}

interface UseYouTubePlayerOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  initialVideoId: string;
  initialVolume: number;
  /** Garantiza autoplay silencioso inmediato en pantallas TV / Cast sin clic del usuario */
  initialMuted?: boolean;
  /** Permite diferir el montaje del iframe hasta que el contenedor DOM exista */
  mountReady?: boolean;
  onStateChange?: (playing: boolean, ended: boolean) => void;
  onError?: (message: string, code: number) => void;
  onReady?: (duration: number) => void;
}

export function useYouTubePlayer({
  containerRef,
  initialVideoId,
  initialVolume,
  initialMuted = false,
  mountReady = true,
  onStateChange,
  onError,
  onReady,
}: UseYouTubePlayerOptions): DeckPlayerHandle {
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const [isApiReady, setIsApiReady] = useState(false);
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);

  const callbacksRef = useRef({ onStateChange, onError, onReady });
  callbacksRef.current = { onStateChange, onError, onReady };

  const pendingVolumeRef = useRef(initialMuted ? 0 : initialVolume);
  const lastAppliedVolumeRef = useRef(-1);
  const currentVideoIdRef = useRef(initialVideoId);
  const pendingLoadRef = useRef<{
    videoId: string;
    autoplay: boolean;
    startSeconds: number;
  } | null>(null);

  useEffect(() => {
    if (!mountReady) return;
    let disposed = false;

    loadYouTubeIframeApi().then((loaded) => {
      if (disposed || !loaded || !window.YT || !containerRef.current) return;

      // Clear any leftover nodes inside container
      const hostEl = document.createElement('div');
      hostEl.className = 'w-full h-full';
      containerRef.current.innerHTML = '';
      containerRef.current.appendChild(hostEl);

      try {
        playerRef.current = new window.YT.Player(hostEl, {
          width: '100%',
          height: '100%',
          videoId: currentVideoIdRef.current,
          playerVars: {
            autoplay: 0,
            cc_load_policy: 0,
            controls: 0,
            disablekb: 1,
            enablejsapi: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            mute: initialMuted ? 1 : 0,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (disposed) return;
              setIsApiReady(true);
              try {
                disableYouTubeCaptions(event.target);
                if (initialMuted || pendingVolumeRef.current === 0) {
                  event.target.mute?.();
                  event.target.setVolume(0);
                } else {
                  event.target.unMute?.();
                  event.target.setVolume(pendingVolumeRef.current);
                }
                if (pendingLoadRef.current) {
                  const pending = pendingLoadRef.current;
                  pendingLoadRef.current = null;
                  if (pending.autoplay) {
                    event.target.loadVideoById({
                      videoId: pending.videoId,
                      startSeconds: pending.startSeconds,
                    });
                  } else {
                    event.target.cueVideoById({
                      videoId: pending.videoId,
                      startSeconds: pending.startSeconds,
                    });
                  }
                }
                const dur = event.target.getDuration();
                callbacksRef.current.onReady?.(Number.isFinite(dur) ? dur : 0);
              } catch {
                // ignore
              }
            },
            onApiChange: (event) => {
              if (disposed) return;
              disableYouTubeCaptions(event.target);
            },
            onStateChange: (event) => {
              if (disposed || !window.YT) return;
              const st = event.data;
              const playing = st === window.YT.PlayerState.PLAYING;
              const ended = st === window.YT.PlayerState.ENDED;
              if (playing || st === window.YT.PlayerState.CUED || st === window.YT.PlayerState.BUFFERING) {
                disableYouTubeCaptions(event.target);
              }
              setIsPlayingVideo(playing);
              if (playing || st === window.YT.PlayerState.PAUSED || ended) {
                callbacksRef.current.onStateChange?.(playing, ended);
              }
            },
            onError: (event) => {
              if (disposed) return;
              const code = event.data;
              let msg = 'Error al cargar el video de YouTube.';
              if (code === 101 || code === 150) {
                msg = 'Este video no permite reproducción embebida. Prueba otra versión en la biblioteca.';
              } else if (code === 100) {
                msg = 'Video no encontrado o privado en YouTube.';
              }
              callbacksRef.current.onError?.(msg, code);
            },
          },
        });
      } catch {
        // Fallback gracefully without throwing
      }
    });

    return () => {
      disposed = true;
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
      setIsApiReady(false);
      setIsPlayingVideo(false);
    };
  }, [containerRef, mountReady, initialMuted]);

  return {
    isApiReady,
    isPlayingVideo,
    play: () => {
      try {
        playerRef.current?.playVideo();
        disableYouTubeCaptions(playerRef.current);
      } catch {
        // ignore
      }
    },
    pause: () => {
      try {
        playerRef.current?.pauseVideo();
      } catch {
        // ignore
      }
    },
    seekTo: (seconds: number) => {
      try {
        playerRef.current?.seekTo(Math.max(0, seconds), true);
      } catch {
        // ignore
      }
    },
    loadTrack: (videoId: string, autoplay: boolean, startSeconds = 0) => {
      currentVideoIdRef.current = videoId;
      const safeStart = Math.max(0, Math.floor(startSeconds));
      try {
        if (!playerRef.current) {
          pendingLoadRef.current = { videoId, autoplay, startSeconds: safeStart };
          return;
        }
        pendingLoadRef.current = null;
        if (autoplay) {
          playerRef.current.loadVideoById({ videoId, startSeconds: safeStart });
        } else {
          playerRef.current.cueVideoById({ videoId, startSeconds: safeStart });
        }
        if (pendingVolumeRef.current === 0) {
          playerRef.current.mute?.();
          playerRef.current.setVolume(0);
        } else {
          playerRef.current.unMute?.();
          playerRef.current.setVolume(pendingVolumeRef.current);
        }
        lastAppliedVolumeRef.current = pendingVolumeRef.current;
        disableYouTubeCaptions(playerRef.current);
        window.setTimeout(() => disableYouTubeCaptions(playerRef.current), 700);
      } catch {
        // ignore
      }
    },
    setVolume: (volume: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(volume)));
      pendingVolumeRef.current = clamped;
      if (clamped === lastAppliedVolumeRef.current) return;
      lastAppliedVolumeRef.current = clamped;
      try {
        if (clamped === 0) {
          playerRef.current?.mute?.();
          playerRef.current?.setVolume(0);
        } else {
          playerRef.current?.unMute?.();
          playerRef.current?.setVolume(clamped);
        }
      } catch {
        // ignore
      }
    },
    setPlaybackRate: (rate: number) => {
      try {
        playerRef.current?.setPlaybackRate(rate);
      } catch {
        // ignore
      }
    },
    getTime: () => {
      try {
        if (!playerRef.current || typeof playerRef.current.getCurrentTime !== 'function') {
          return null;
        }
        const currentTime = playerRef.current.getCurrentTime();
        const duration = playerRef.current.getDuration();
        if (!Number.isFinite(currentTime)) return null;
        return {
          currentTime,
          duration: Number.isFinite(duration) ? duration : 0,
        };
      } catch {
        return null;
      }
    },
  };
}
