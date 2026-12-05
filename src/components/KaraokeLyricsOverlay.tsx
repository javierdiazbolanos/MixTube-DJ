import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Mic2, Music2 } from 'lucide-react';
import {
  balanceKaraokeLine,
  computeKaraokeRollingLayout,
  getActiveKaraokeState,
  type TrackLyricsPayload,
} from '../lib/mixtube/karaokeEngine';

export interface KaraokeLyricsOverlayProps {
  /** Si el modo Karaoke está activado. */
  enabled: boolean;
  /** Estado y líneas de letra de la canción actualmente al aire. */
  lyrics: TrackLyricsPayload | null;
  /** Título de la canción activa (para estados de carga / intro). */
  trackTitle?: string;
  /** Artista de la canción activa. */
  trackArtist?: string;
  /** Tiempo actual de reproducción en segundos del plato dominante. */
  currentTimeSec: number;
  /** Ajuste manual de sincronización en segundos (+/-) para compensar intros de YouTube. */
  syncOffsetSec: number;
  /** Opacidad sincronizada con el crossfader A/B (`0..1`). */
  blendOpacity?: number;
  /** Tamaño tipográfico del karaoke (`normal` o `large` para TV/proyector). */
  size?: 'normal' | 'large';
}

type RollingRole = 'previous' | 'active' | 'next' | 'afterNext';

interface RollingLyricItem {
  key: string;
  lines: string[];
  role: RollingRole;
}

/** Curva más lenta y legible (0.82s) para apreciar claramente que es la misma frase subiendo desde abajo. */
const VERTICAL_CLIMB_TRANSITION = {
  duration: 0.82,
  ease: [0.22, 1, 0.36, 1] as const,
};

const INTRO_GLIDE_TRANSITION = {
  duration: 0.65,
  ease: [0.22, 1, 0.36, 1] as const,
};

function BalancedLines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((segment, idx) => (
        <span key={idx} className="block">
          {segment}
        </span>
      ))}
    </>
  );
}

/**
 * Capa de Karaoke Profesional centrada sobre el escenario 16:9 (estilo KaraFun / Singa / VirtualDJ).
 *
 * - Balanceo tipográfico inteligente (`balanceKaraokeLine` + `text-balance`) para evitar palabras huérfanas
 * - Carrusel 100% vertical puro (`x = 0` fijo, `transform-origin: center`) que escala por GPU (`scale`)
 *   sin cambiar `font-size` ni provocar desplazamientos laterales desde la derecha
 * - Escalado proporcional hasta 4K usando el ancho real del escenario (`ResizeObserver`, 0Hz en reproducción)
 * - Resaltado sólido completo en amarillo brillante de la frase actual y conteo `4 · 3 · 2 · 1`
 */
export function KaraokeLyricsOverlay({
  enabled,
  lyrics,
  trackTitle,
  trackArtist,
  currentTimeSec,
  syncOffsetSec,
  blendOpacity = 1,
  size = 'normal',
}: KaraokeLyricsOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageWidthPx, setStageWidthPx] = useState(680);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidthPx(w);
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);

  if (!enabled) return null;

  const isLoading = !lyrics || lyrics.status === 'idle' || lyrics.status === 'loading';
  const hasLines = Boolean(lyrics && lyrics.lines.length > 0);
  const frame = hasLines
    ? getActiveKaraokeState(lyrics!.lines, currentTimeSec, syncOffsetSec)
    : null;

  const showLyricsStage = Boolean(
    frame && (frame.currentLine || frame.countdownSec !== null || (frame.nextLine && !frame.isInstrumentalBreak)),
  );

  // Scrim cinematográfico suave solo cuando hay texto activo o conteo
  const scrimOpacity = showLyricsStage ? 0.62 : isLoading ? 0.38 : 0.28;

  // Tamaño tipográfico exacto en píxeles proporcional al ancho real del monitor (móvil -> 1080p -> 4K)
  const activeFontPx =
    size === 'large'
      ? Math.max(20, Math.min(230, stageWidthPx * 0.058))
      : Math.max(16, Math.min(188, stageWidthPx * 0.047));

  const maxCharsPerLine = size === 'large' ? 24 : 28;

  const nextSizeClass =
    size === 'large'
      ? 'text-[clamp(13px,3.6cqw,142px)]'
      : 'text-[clamp(12px,3.0cqw,116px)]';

  // Ventana deslizante de frases con claves estables por índice + líneas pre-balanceadas
  // (así nunca cambia el salto de línea ni el ancho horizontal al subir de `next` a `active`)
  const rollingItems: RollingLyricItem[] = [];
  if (!isLoading && hasLines && frame && frame.currentLine && frame.countdownSec === null) {
    const idPrefix = lyrics!.videoId || 'track';
    const activeIdx = frame.activeIndex;
    if (frame.previousLine && activeIdx > 0) {
      rollingItems.push({
        key: `${idPrefix}-line-${activeIdx - 1}`,
        lines: balanceKaraokeLine(frame.previousLine.text, maxCharsPerLine),
        role: 'previous',
      });
    }
    rollingItems.push({
      key: `${idPrefix}-line-${activeIdx}`,
      lines: balanceKaraokeLine(frame.currentLine.text, maxCharsPerLine),
      role: 'active',
    });
    if (frame.nextLine) {
      rollingItems.push({
        key: `${idPrefix}-line-${activeIdx + 1}`,
        lines: balanceKaraokeLine(frame.nextLine.text, maxCharsPerLine),
        role: 'next',
      });
    }
    if (frame.afterNextLine) {
      rollingItems.push({
        key: `${idPrefix}-line-${activeIdx + 2}`,
        lines: balanceKaraokeLine(frame.afterNextLine.text, maxCharsPerLine),
        role: 'afterNext',
      });
    }
  }

  const prevCount = rollingItems.find((i) => i.role === 'previous')?.lines.length ?? 1;
  const activeCount = rollingItems.find((i) => i.role === 'active')?.lines.length ?? 1;
  const nextCount = rollingItems.find((i) => i.role === 'next')?.lines.length ?? 1;
  const afterNextCount = rollingItems.find((i) => i.role === 'afterNext')?.lines.length ?? 1;

  const layout = computeKaraokeRollingLayout(activeFontPx, {
    previous: prevCount,
    active: activeCount,
    next: nextCount,
    afterNext: afterNextCount,
  });

  // En el último 28% de la frase actual, anticipa sutilmente el ascenso estrictamente vertical
  const anticipationY =
    frame && frame.currentLine && frame.lineProgress > 0.72
      ? -((frame.lineProgress - 0.72) / 0.28) * Math.max(4, activeFontPx * 0.14)
      : 0;

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={containerRef}
        data-testid="karaoke-stage-overlay"
        aria-live="polite"
        className="pointer-events-none absolute inset-0 z-[18] flex flex-col items-center justify-center px-[4cqw] text-center transition-opacity duration-300 select-none overflow-hidden"
        style={{ opacity: blendOpacity }}
      >
        {/* Telón radial sutil de alto contraste para letras sobre videos brillantes */}
        <div
          aria-hidden="true"
          className="absolute inset-0 transition-opacity duration-500"
          style={{
            opacity: scrimOpacity,
            background:
              'radial-gradient(ellipse 85% 65% at 50% 50%, rgba(5,7,12,0.92) 0%, rgba(5,7,12,0.68) 55%, rgba(5,7,12,0.25) 100%)',
          }}
        />

        {/* Contenido central de Karaoke — 92% del ancho real del escenario (incluyendo 4K) */}
        <div className="relative z-10 w-full h-full max-w-[94%] flex flex-col items-center justify-center">
          {isLoading && (
            <div className="inline-flex items-center gap-[clamp(6px,1cqw,24px)] px-[clamp(12px,2.2cqw,56px)] py-[clamp(6px,1cqw,24px)] rounded-full bg-black/65 border border-amber-400/25 text-amber-200 text-[clamp(11px,1.8cqw,54px)] font-medium backdrop-blur-sm">
              <Mic2 className="w-[clamp(14px,2.1cqw,60px)] h-[clamp(14px,2.1cqw,60px)] animate-pulse text-amber-400 shrink-0" aria-hidden="true" />
              <span>Buscando letra sincronizada{trackTitle ? ` de "${trackTitle}"` : ''}…</span>
            </div>
          )}

          {!isLoading && !hasLines && (
            <div className="flex flex-col items-center gap-[clamp(4px,0.8cqw,22px)] px-[clamp(14px,2.6cqw,64px)] py-[clamp(10px,1.6cqw,40px)] rounded-[clamp(10px,1.4cqw,32px)] bg-black/65 border border-white/10 backdrop-blur-sm">
              <div className="inline-flex items-center gap-[clamp(6px,1cqw,24px)] text-slate-200 text-[clamp(12px,1.9cqw,56px)] font-semibold">
                <Music2 className="w-[clamp(14px,2.1cqw,60px)] h-[clamp(14px,2.1cqw,60px)] text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {lyrics?.status === 'instrumental'
                    ? 'Pista instrumental (sin letra vocal)'
                    : 'Esta pista no tiene letra sincronizada disponible'}
                </span>
              </div>
              <p className="text-[clamp(10px,1.4cqw,42px)] text-slate-400">
                Usa el botón «Buscar Karaoke YT» abajo para cargar una versión con letra en video.
              </p>
            </div>
          )}

          {!isLoading && hasLines && frame && (
            <>
              {/* Estado de pausa instrumental larga */}
              {frame.isInstrumentalBreak && !frame.currentLine && frame.countdownSec === null && (
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 0.92, y: 0 }}
                  transition={INTRO_GLIDE_TRANSITION}
                  className="flex flex-col items-center gap-[clamp(8px,1.5cqw,42px)] w-full"
                >
                  <div className="inline-flex items-center gap-[clamp(6px,1cqw,22px)] px-[clamp(12px,2cqw,48px)] py-[clamp(4px,0.8cqw,20px)] rounded-full bg-black/60 border border-white/12 text-[clamp(10px,1.65cqw,50px)] font-medium text-amber-200/95 tracking-wide uppercase backdrop-blur-sm">
                    <Music2 className="w-[clamp(12px,1.8cqw,52px)] h-[clamp(12px,1.8cqw,52px)] text-amber-400 shrink-0" aria-hidden="true" />
                    <span>
                      {frame.nextLine
                        ? `Instrumental · Voz en ${frame.secondsUntilNextLine ?? ''}s`
                        : trackTitle
                          ? `${trackTitle}${trackArtist ? ` — ${trackArtist}` : ''}`
                          : 'Instrumental'}
                    </span>
                  </div>
                  {frame.nextLine && (
                    <p
                      className={`${nextSizeClass} font-display font-semibold text-white/80 max-w-[92%] leading-snug text-balance`}
                      style={{ textShadow: '0 0.35cqw 1.8cqw rgba(0,0,0,0.95)' }}
                    >
                      <BalancedLines lines={balanceKaraokeLine(frame.nextLine.text, maxCharsPerLine)} />
                    </p>
                  )}
                </motion.div>
              )}

              {/* Conteo regresivo profesional de 4 tiempos antes de entrar a cantar */}
              {frame.countdownSec !== null && (
                <motion.div
                  data-testid="karaoke-countdown"
                  initial={{ opacity: 0, y: 26 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={INTRO_GLIDE_TRANSITION}
                  className="flex flex-col items-center gap-[clamp(8px,1.8cqw,48px)] w-full"
                >
                  <div className="flex items-center gap-[clamp(8px,1.4cqw,36px)] px-[clamp(14px,2.2cqw,56px)] py-[clamp(5px,0.85cqw,22px)] rounded-full bg-black/65 border border-amber-400/35">
                    {[4, 3, 2, 1].map((beat) => {
                      const active = beat <= frame.countdownSec!;
                      return (
                        <span
                          key={beat}
                          className={`w-[clamp(9px,1.45cqw,42px)] h-[clamp(9px,1.45cqw,42px)] rounded-full transition-all duration-150 ${
                            active
                              ? 'bg-amber-400 scale-110 shadow-[0_0_12px_rgba(251,191,36,0.9)]'
                              : 'bg-white/20 scale-90'
                          }`}
                        />
                      );
                    })}
                    <span className="ml-[clamp(4px,0.6cqw,16px)] text-[clamp(11px,1.9cqw,56px)] font-mono-tabular font-bold text-amber-300">
                      {frame.countdownSec}
                    </span>
                  </div>
                  {frame.nextLine && (
                    <p
                      data-testid="karaoke-active-line"
                      className="font-display font-extrabold tracking-tight leading-[1.16] text-white/95 max-w-[94%] text-balance"
                      style={{
                        fontSize: `${activeFontPx}px`,
                        textShadow:
                          '0 0.45cqw 2.4cqw rgba(0,0,0,0.98), 0 0 0.45cqw rgba(0,0,0,0.95)',
                      }}
                    >
                      <BalancedLines lines={balanceKaraokeLine(frame.nextLine.text, maxCharsPerLine)} />
                    </p>
                  )}
                  {frame.afterNextLine && (
                    <p
                      className={`${nextSizeClass} font-display font-medium text-white/55 max-w-[88%] leading-snug text-balance`}
                      style={{ textShadow: '0 0.3cqw 1.6cqw rgba(0,0,0,0.95)' }}
                    >
                      <BalancedLines lines={balanceKaraokeLine(frame.afterNextLine.text, maxCharsPerLine)} />
                    </p>
                  )}
                </motion.div>
              )}

              {/* Carrusel vertical puro: cada frase sube en línea recta exacta desde abajo al centro amarillo (x = 0 siempre) */}
              {rollingItems.length > 0 && (
                <div
                  data-testid="karaoke-rolling-stream"
                  className="relative w-full h-full flex items-center justify-center"
                >
                  <AnimatePresence initial={false}>
                    {rollingItems.map((item) => {
                      const isActive = item.role === 'active';
                      const isNext = item.role === 'next';
                      const isAfterNext = item.role === 'afterNext';

                      const targetY =
                        item.role === 'previous'
                          ? layout.previousY
                          : isActive
                            ? layout.activeY
                            : isNext
                              ? layout.nextY + anticipationY
                              : layout.afterNextY + anticipationY * 0.6;

                      const targetScale = layout.scales[item.role];

                      const targetOpacity = isActive
                        ? 1
                        : isNext
                          ? 0.88
                          : isAfterNext
                            ? 0.42
                            : 0.32;

                      const targetColor = isActive
                        ? '#fde047'
                        : isNext
                          ? '#ffffff'
                          : isAfterNext
                            ? 'rgba(255,255,255,0.88)'
                            : 'rgba(255,255,255,0.78)';

                      const textShadow = isActive
                        ? '0 0.5cqw 2.6cqw rgba(0,0,0,0.98), 0 0.15cqw 0.45cqw rgba(0,0,0,1), 0 0 2.6cqw rgba(253,224,71,0.38)'
                        : isNext
                          ? '0 0.35cqw 1.9cqw rgba(0,0,0,0.98), 0 0.12cqw 0.35cqw rgba(0,0,0,1)'
                          : '0 0.2cqw 1.2cqw rgba(0,0,0,0.95)';

                      return (
                        <motion.p
                          key={item.key}
                          data-testid={
                            isActive
                              ? 'karaoke-active-line'
                              : isNext
                                ? 'karaoke-next-line'
                                : undefined
                          }
                          data-karaoke-role={item.role}
                          initial={{
                            x: 0,
                            y: layout.enterFromY,
                            scale: 0.36,
                            opacity: 0,
                          }}
                          animate={{
                            x: 0,
                            y: targetY,
                            scale: targetScale,
                            opacity: targetOpacity,
                            color: targetColor,
                          }}
                          exit={{
                            x: 0,
                            y: layout.exitToY,
                            scale: 0.36,
                            opacity: 0,
                            transition: { duration: 0.72, ease: [0.4, 0, 0.2, 1] },
                          }}
                          transition={{
                            y: VERTICAL_CLIMB_TRANSITION,
                            scale: VERTICAL_CLIMB_TRANSITION,
                            opacity: { duration: 0.72, ease: 'easeOut' },
                            color: { duration: 0.65, ease: 'easeOut' },
                          }}
                          className={`absolute inset-x-0 font-display tracking-tight leading-[1.18] text-center text-balance px-[1cqw] ${
                            isActive ? 'font-extrabold' : isNext ? 'font-semibold' : 'font-medium'
                          }`}
                          style={{
                            fontSize: `${activeFontPx}px`,
                            transformOrigin: '50% 50%',
                            textShadow,
                            willChange: 'transform, opacity',
                          }}
                        >
                          <BalancedLines lines={item.lines} />
                        </motion.p>
                      );
                    })}
                  </AnimatePresence>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
