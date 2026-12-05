import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Eye, EyeOff, Wand2 } from 'lucide-react';
import type { DeckId, DeckLoopState } from '../lib/mixtube/types';
import {
  computeBeatGridMarkers,
  computePhaseAlignment,
  formatLoopBeats,
  generateTrackEnvelope,
  sampleBeatSyncedAmplitude,
} from '../lib/mixtube';

export interface DualBeatWaveformGuideProps {
  deckATrackId: string;
  deckBTrackId: string;
  timeA: number;
  timeB: number;
  durationA: number;
  durationB: number;
  bpmA: number;
  bpmB: number;
  playingA: boolean;
  playingB: boolean;
  playbackRateA: number;
  playbackRateB: number;
  loopA: DeckLoopState;
  loopB: DeckLoopState;
  onNudgeDeck: (deck: DeckId, deltaSec: number) => void;
  onAlignPhase: (suggestedNudgeBSec: number) => void;
}

const WINDOW_SEC = 8; // 8 segundos visibles (~16 beats a 120 BPM)

/**
 * Guía Visual de Doble Onda + Rejilla de Compases (Beat-Grid) estilo YouDJ / Rekordbox.
 * Diseñada para 0% GPU y consumo mínimo de CPU:
 * - Un solo Canvas 2D ligero (74px de alto, DPR tope 1.5, sin sombras ni shaders).
 * - Se actualiza a ~25fps SOLO mientras algún plato está reproduciendo; en pausa usa 0% CPU.
 * - Arrastrar horizontalmente en la pista superior ajusta fase del Plato A; en la inferior ajusta Plato B.
 */
export function DualBeatWaveformGuide({
  deckATrackId,
  deckBTrackId,
  timeA,
  timeB,
  durationA,
  durationB,
  bpmA,
  bpmB,
  playingA,
  playingB,
  playbackRateA,
  playbackRateB,
  loopA,
  loopB,
  onNudgeDeck,
  onAlignPhase,
}: DualBeatWaveformGuideProps) {
  const [visible, setVisible] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ deck: DeckId; lastX: number; accumSec: number } | null>(null);

  // Envolventes deterministas cacheadas una sola vez por canción (0 CPU durante reproducción)
  const envA = useMemo(() => generateTrackEnvelope(deckATrackId || 'A', 220), [deckATrackId]);
  const envB = useMemo(() => generateTrackEnvelope(deckBTrackId || 'B', 220), [deckBTrackId]);

  // Ref de estado en vivo para dibujar suavemente entre ticks de 250ms de YouTube
  const liveRef = useRef({
    timeA,
    timeB,
    durationA,
    durationB,
    bpmA,
    bpmB,
    playingA,
    playingB,
    playbackRateA,
    playbackRateB,
    loopA,
    loopB,
    syncedAt: performance.now(),
    envA,
    envB,
  });

  liveRef.current = {
    timeA,
    timeB,
    durationA,
    durationB,
    bpmA,
    bpmB,
    playingA,
    playingB,
    playbackRateA,
    playbackRateB,
    loopA,
    loopB,
    syncedAt: performance.now(),
    envA,
    envB,
  };

  const phaseInfo = useMemo(
    () =>
      computePhaseAlignment({
        timeA,
        bpmA,
        timeB,
        bpmB,
      }),
    [timeA, bpmA, timeB, bpmB],
  );

  // Motor de dibujo Canvas 2D ultraligero (~25fps cuando reproduce, 1 frame estático en pausa)
  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const drawFrame = (now: number) => {
      const s = liveRef.current;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(220, Math.round(rect.width));
      const cssH = 84;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fondo oscuro limpio
      ctx.fillStyle = '#090C14';
      ctx.fillRect(0, 0, cssW, cssH);

      const elapsedSec = Math.min(0.4, Math.max(0, (now - s.syncedAt) / 1000));
      const curA = s.playingA
        ? Math.min(s.durationA, s.timeA + elapsedSec * s.playbackRateA)
        : s.timeA;
      const curB = s.playingB
        ? Math.min(s.durationB, s.timeB + elapsedSec * s.playbackRateB)
        : s.timeB;

      const laneH = cssH / 2;

      const drawLane = (params: {
        topY: number;
        height: number;
        currentTime: number;
        duration: number;
        bpm: number;
        envelope: Float32Array;
        loop: DeckLoopState;
        outerColor: string;
        innerColor: string;
        loopFill: string;
        loopStroke: string;
      }) => {
        const { topY, height, currentTime, duration, bpm, envelope, loop } = params;
        const midY = topY + height / 2;
        const maxHalfH = height * 0.44;
        const startTime = currentTime - WINDOW_SEC / 2;

        // 1. Región de Loop activo (si existe)
        if (loop.active) {
          const x1 = ((loop.startSec - startTime) / WINDOW_SEC) * cssW;
          const x2 = ((loop.endSec - startTime) / WINDOW_SEC) * cssW;
          const clampedX1 = Math.max(0, Math.min(cssW, x1));
          const clampedX2 = Math.max(0, Math.min(cssW, x2));
          if (clampedX2 > clampedX1) {
            ctx.fillStyle = params.loopFill;
            ctx.fillRect(clampedX1, topY + 1, Math.max(3, clampedX2 - clampedX1), height - 2);
            ctx.fillStyle = params.loopStroke;
            ctx.fillRect(clampedX1, topY + 1, 1.5, height - 2);
            ctx.fillRect(Math.max(clampedX1 + 2, clampedX2 - 1.5), topY + 1, 1.5, height - 2);
          }
        }

        // Línea base sutil en silencio (antes de 00:00 o tras el final)
        ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
        ctx.fillRect(0, midY - 0.5, cssW, 1);

        // 2. Onda musical sincronizada al BPM (muestreo cada 2px = silueta HD ultra ligera)
        const stepPx = 2;
        ctx.fillStyle = params.outerColor;
        for (let x = 0; x < cssW; x += stepPx) {
          const t = startTime + (x / cssW) * WINDOW_SEC;
          const { outer } = sampleBeatSyncedAmplitude(envelope, t, duration, bpm);
          if (outer <= 0) continue;
          const h = Math.max(2, outer * maxHalfH);
          ctx.fillRect(x, midY - h, stepPx - 0.3, h * 2);
        }

        ctx.fillStyle = params.innerColor;
        for (let x = 0; x < cssW; x += stepPx) {
          const t = startTime + (x / cssW) * WINDOW_SEC;
          const { inner } = sampleBeatSyncedAmplitude(envelope, t, duration, bpm);
          if (inner <= 0) continue;
          const h = Math.max(1.2, inner * maxHalfH);
          ctx.fillRect(x, midY - h, stepPx - 0.3, h * 2);
        }

        // 3. Rejilla de beats y compases (barras blancas gruesas cada 4 beats)
        const markers = computeBeatGridMarkers(currentTime, bpm, WINDOW_SEC);
        for (let i = 0; i < markers.length; i += 1) {
          const m = markers[i];
          const mx = Math.round(m.xRatio * cssW) + 0.5;
          ctx.fillStyle = m.isDownbeat ? 'rgba(248, 250, 252, 0.92)' : 'rgba(148, 163, 184, 0.36)';
          ctx.fillRect(mx - (m.isDownbeat ? 1 : 0.5), topY + 2, m.isDownbeat ? 2.2 : 1, height - 4);
        }
      };

      // Pista Superior: Plato A (Ámbar cálido)
      drawLane({
        topY: 0,
        height: laneH,
        currentTime: curA,
        duration: s.durationA,
        bpm: s.bpmA,
        envelope: s.envA,
        loop: s.loopA,
        outerColor: 'rgba(180, 83, 9, 0.85)',
        innerColor: 'rgba(251, 146, 60, 0.96)',
        loopFill: 'rgba(251, 191, 36, 0.22)',
        loopStroke: '#FBBF24',
      });

      // Línea divisoria central entre A y B
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fillRect(0, laneH - 0.5, cssW, 1);

      // Pista Inferior: Plato B (Azul eléctrico / Cian vibrante)
      drawLane({
        topY: laneH,
        height: laneH,
        currentTime: curB,
        duration: s.durationB,
        bpm: s.bpmB,
        envelope: s.envB,
        loop: s.loopB,
        outerColor: 'rgba(3, 105, 161, 0.88)',
        innerColor: 'rgba(56, 189, 248, 0.96)',
        loopFill: 'rgba(56, 189, 248, 0.22)',
        loopStroke: '#38BDF8',
      });

      // Cabezal central compartido (Playhead) para alinear visualmente las barras blancas A y B
      const centerX = Math.round(cssW / 2);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fillRect(centerX - 2, 0, 4, cssH);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(centerX - 0.75, 0, 1.5, cssH);
    };

    // Dibujar inmediatamente al cambiar estado
    drawFrame(performance.now());

    // Si ambos platos están en pausa, no iniciar ningún loop (0% CPU!)
    if (!playingA && !playingB) return;

    let rafId = 0;
    let lastDrawn = 0;
    const tick = (now: number) => {
      // Cap a ~25fps (40ms) para ultra fluidez sin cargar el navegador
      if (now - lastDrawn >= 40) {
        lastDrawn = now;
        drawFrame(now);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    visible,
    timeA,
    timeB,
    durationA,
    durationB,
    bpmA,
    bpmB,
    playingA,
    playingB,
    playbackRateA,
    playbackRateB,
    loopA,
    loopB,
    envA,
    envB,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const deck: DeckId = e.clientY - rect.top < rect.height / 2 ? 'A' : 'B';
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { deck, lastX: e.clientX, accumSec: 0 };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - drag.lastX;
    drag.lastX = e.clientX;
    // Arrastrar hacia la izquierda avanza la pista, hacia la derecha la retrasa (tacto de cinta/vinilo)
    const deltaSec = -(dx / Math.max(120, rect.width)) * WINDOW_SEC * 0.75;
    drag.accumSec += deltaSec;
    if (Math.abs(drag.accumSec) >= 0.08) {
      onNudgeDeck(drag.deck, drag.accumSec);
      drag.accumSec = 0;
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    if (drag && Math.abs(drag.accumSec) >= 0.025) {
      onNudgeDeck(drag.deck, drag.accumSec);
    }
    dragRef.current = null;
  };

  return (
    <div
      data-testid="dual-beat-waveform-guide"
      className="flex flex-col gap-1.5 pb-2 border-b border-slate-800/80"
    >
      {/* Compact Header Strip: Phase Status + 1-Click Align + Light Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="font-semibold text-slate-200 whitespace-nowrap">
            Guía de Ritmo A / B
          </span>
          {visible && (
            <span
              data-testid="phase-alignment-status"
              className={`font-mono-tabular whitespace-nowrap ${
                phaseInfo.aligned ? 'text-emerald-400 font-semibold' : 'text-slate-400'
              }`}
            >
              {phaseInfo.aligned
                ? '· En fase ✓'
                : Math.abs(phaseInfo.phaseDeltaMs) <= 25 && phaseInfo.bpmDiff > 1.5
                  ? `· Δ ${phaseInfo.bpmDiff.toFixed(1)} BPM`
                  : `· ${phaseInfo.phaseDeltaMs > 0 ? '+' : ''}${phaseInfo.phaseDeltaMs}ms`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {visible && (
            <button
              type="button"
              data-testid="align-phase-button"
              onClick={() => onAlignPhase(phaseInfo.suggestedNudgeBSec)}
              title="Alinea el pulso del Plato B con las barras blancas del Plato A"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1A202E] hover:bg-[#242C3F] border border-slate-700/80 text-[11px] font-semibold text-sky-300 transition-colors"
            >
              <Wand2 className="w-3 h-3" aria-hidden="true" />
              <span>Alinear</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-pressed={visible}
            aria-label={visible ? 'Ocultar guía visual de ondas' : 'Mostrar guía visual de ondas'}
            title={visible ? 'Ocultar guía visual (0% CPU)' : 'Mostrar guía visual de compases'}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0B0D12] hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
          >
            {visible ? (
              <>
                <EyeOff className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">Ocultar</span>
              </>
            ) : (
              <>
                <Eye className="w-3 h-3" aria-hidden="true" />
                <span>Mostrar</span>
              </>
            )}
          </button>
        </div>
      </div>

      {visible && (
        <div className="relative rounded-lg overflow-hidden border border-slate-800/90 bg-[#090C14]">
          {/* Subtle corner track labels + active loop tags */}
          <div className="pointer-events-none absolute top-1 left-1.5 z-10 flex items-center gap-1 text-[10px] font-mono-tabular font-bold text-amber-300 drop-shadow">
            <span>A</span>
            {loopA.active && (
              <span className="px-1 rounded bg-amber-400/25 border border-amber-400/60 text-amber-200 text-[9px]">
                ↻ {formatLoopBeats(loopA.beats)}
              </span>
            )}
          </div>
          <div className="pointer-events-none absolute bottom-1 left-1.5 z-10 flex items-center gap-1 text-[10px] font-mono-tabular font-bold text-sky-300 drop-shadow">
            <span>B</span>
            {loopB.active && (
              <span className="px-1 rounded bg-sky-400/25 border border-sky-400/60 text-sky-200 text-[9px]">
                ↻ {formatLoopBeats(loopB.beats)}
              </span>
            )}
          </div>

          <canvas
            ref={canvasRef}
            data-testid="dual-waveform-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="Arrastra en la onda superior (Plato A) o inferior (Plato B) para alinear los compases"
            className="block w-full h-[84px] cursor-ew-resize touch-none select-none"
          />
        </div>
      )}
    </div>
  );
}
