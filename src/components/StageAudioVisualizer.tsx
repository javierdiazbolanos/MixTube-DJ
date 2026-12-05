import { useEffect, useRef } from 'react';
import {
  SPECTRUM_BINS,
  audioSignalBus,
  createSilentAudioFrame,
  smoothAudioFrame,
  synthesizeMusicalAudioFrame,
  type AudioInputSource,
  type AudioReactiveFrame,
  type SongSyncSynthesisInput,
  type VisualizerStyle,
} from '../lib/mixtube/audioAnalyzerEngine';
import type { DeckEqState, MusicStyle } from '../lib/mixtube/types';
import type { DjEffectId } from '../utils/scratchPhysics';

export interface StageAudioVisualizerProps {
  enabled: boolean;
  isPlaying: boolean;
  bpm: number;
  crossfader: number;
  micLevelPct?: number;
  /** Fuente de señal reactiva: canción sincronizada, micrófono FFT, audio del video/pestaña o frame externo. */
  audioInputSource?: AudioInputSource;
  /** Estilo visual de la onda inferior. */
  visualizerStyle?: VisualizerStyle;
  /** Datos detallados de ambos platos para que la onda responda a EQ, tiempo exacto, estilo, scratch y FX. */
  songState?: {
    isPlayingA: boolean;
    isPlayingB: boolean;
    timeA: number;
    timeB: number;
    durationA: number;
    durationB: number;
    bpmA: number;
    bpmB: number;
    playbackRateA: number;
    playbackRateB: number;
    gainA: number;
    gainB: number;
    eqA: DeckEqState;
    eqB: DeckEqState;
    styleA?: MusicStyle;
    styleB?: MusicStyle;
    trackSeedA: string;
    trackSeedB: string;
    masterMuted: boolean;
    scratchActive: boolean;
    scratchIntensity: number;
    activeFx: DjEffectId | null;
  };
  /** Frame externo inyectado por una app anfitriona (modo modular). */
  externalAudioFrame?: AudioReactiveFrame | null;
  /** Callback para emitir cada frame reactivo hacia visualizadores externos (WebGL / 3D / host). */
  onAudioFrame?: (frame: AudioReactiveFrame) => void;
  /** Ref opcional para leer el último frame sin re-renderizar React. */
  latestFrameRef?: React.MutableRefObject<AudioReactiveFrame>;
}

const FLAT_EQ: DeckEqState = { low: 0, mid: 0, high: 0 };

/**
 * Onda de sonido reactiva de alta fidelidad (Canvas 2D ligero ~30fps, 0% WebGL).
 * Soporta 3 fuentes reales (Canción sincronizada + EQ/BPM/Scratch, Micrófono FFT, Audio real del Video)
 * y 3 estilos visuales (`hybrid_wave`, `fluid_ribbon`, `spectrum_bars`) con picos flotantes y balística orgánica.
 */
export function StageAudioVisualizer({
  enabled,
  isPlaying,
  bpm,
  crossfader,
  micLevelPct = 0,
  audioInputSource = 'song_sync',
  visualizerStyle = 'hybrid_wave',
  songState,
  externalAudioFrame = null,
  onAudioFrame,
  latestFrameRef,
}: StageAudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedFrameRef = useRef<AudioReactiveFrame | null>(null);
  const peakCapsRef = useRef<Float32Array>(new Float32Array(SPECTRUM_BINS));
  const syncedClockRef = useRef<{ syncedAt: number; timeA: number; timeB: number }>({
    syncedAt: performance.now(),
    timeA: songState?.timeA ?? 0,
    timeB: songState?.timeB ?? 0,
  });

  if (
    songState &&
    (songState.timeA !== syncedClockRef.current.timeA ||
      songState.timeB !== syncedClockRef.current.timeB)
  ) {
    syncedClockRef.current = {
      syncedAt: performance.now(),
      timeA: songState.timeA,
      timeB: songState.timeB,
    };
  }

  const propsRef = useRef({
    isPlaying,
    bpm,
    crossfader,
    micLevelPct,
    audioInputSource,
    visualizerStyle,
    songState,
    externalAudioFrame,
    onAudioFrame,
    latestFrameRef,
  });

  propsRef.current = {
    isPlaying,
    bpm,
    crossfader,
    micLevelPct,
    audioInputSource,
    visualizerStyle,
    songState,
    externalAudioFrame,
    onAudioFrame,
    latestFrameRef,
  };

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;

    const computeCurrentFrame = (now: number): AudioReactiveFrame => {
      const p = propsRef.current;
      const safeBpm = Math.max(65, Math.min(195, p.bpm || 122));

      // 1. Frame externo desde plataforma anfitriona
      if (p.audioInputSource === 'external' && p.externalAudioFrame) {
        return p.externalAudioFrame;
      }

      // 2. FFT real desde captura de audio de video (pestaña) o micrófono
      if (p.audioInputSource === 'tab_audio' || p.audioInputSource === 'mic') {
        const fftFrame = audioSignalBus.sampleRealFftFrame(p.audioInputSource, {
          bpm: safeBpm,
          crossfader: p.crossfader,
          timestamp: now,
        });
        if (fftFrame) {
          return fftFrame;
        }
      }

      // 3. Síntesis espectral musical sincronizada al movimiento real de la canción
      const s = p.songState;
      const elapsedSec = Math.min(0.45, Math.max(0, (now - syncedClockRef.current.syncedAt) / 1000));
      const interpTimeA = s
        ? s.isPlayingA
          ? Math.min(s.durationA, s.timeA + elapsedSec * s.playbackRateA)
          : s.timeA
        : now / 1000;
      const interpTimeB = s
        ? s.isPlayingB
          ? Math.min(s.durationB, s.timeB + elapsedSec * s.playbackRateB)
          : s.timeB
        : now / 1000;

      const synthInput: SongSyncSynthesisInput = s
        ? {
            isPlayingA: s.isPlayingA,
            isPlayingB: s.isPlayingB,
            timeA: interpTimeA,
            timeB: interpTimeB,
            durationA: s.durationA,
            durationB: s.durationB,
            bpmA: s.bpmA,
            bpmB: s.bpmB,
            playbackRateA: s.playbackRateA,
            playbackRateB: s.playbackRateB,
            gainA: s.gainA,
            gainB: s.gainB,
            eqA: s.eqA,
            eqB: s.eqB,
            styleA: s.styleA,
            styleB: s.styleB,
            trackSeedA: s.trackSeedA,
            trackSeedB: s.trackSeedB,
            crossfader: p.crossfader,
            masterMuted: s.masterMuted,
            scratchActive: s.scratchActive,
            scratchIntensity: s.scratchIntensity,
            activeFx: s.activeFx,
            micLevelPct: p.micLevelPct,
            nowMs: now,
          }
        : {
            // Compatibilidad directa para SecondaryStageApp (que pasa isPlaying/bpm/crossfader)
            isPlayingA: p.isPlaying && p.crossfader <= 0.85,
            isPlayingB: p.isPlaying && p.crossfader >= 0.15,
            timeA: now / 1000,
            timeB: now / 1000,
            durationA: 240,
            durationB: 240,
            bpmA: safeBpm,
            bpmB: safeBpm,
            playbackRateA: 1,
            playbackRateB: 1,
            gainA: 1 - p.crossfader,
            gainB: p.crossfader,
            eqA: FLAT_EQ,
            eqB: FLAT_EQ,
            trackSeedA: 'stageA',
            trackSeedB: 'stageB',
            crossfader: p.crossfader,
            masterMuted: false,
            scratchActive: false,
            scratchIntensity: 0,
            activeFx: null,
            micLevelPct: p.micLevelPct,
            nowMs: now,
          };

      return synthesizeMusicalAudioFrame(synthInput);
    };

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (now - lastDraw < 33) return; // ~30fps estable sin carga GPU
      lastDraw = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const rawFrame = computeCurrentFrame(now);
      const frame = smoothAudioFrame(smoothedFrameRef.current, rawFrame, 0.52, 0.14);
      smoothedFrameRef.current = frame;

      const p = propsRef.current;
      if (p.latestFrameRef) {
        p.latestFrameRef.current = frame;
      }
      if (p.onAudioFrame) {
        p.onAudioFrame(frame);
      }

      // Exponer energía actual para telemetría limpia de pruebas (sin UI)
      canvas.dataset.audioSource = frame.source;
      canvas.dataset.visualStyle = p.visualizerStyle;
      canvas.dataset.energy = frame.rms.toFixed(2);
      canvas.dataset.realFft = frame.isRealFft ? 'true' : 'false';

      ctx.clearRect(0, 0, targetW, targetH);

      // Paleta cálida oro 24K (Plato A) <-> hielo cian (Plato B), coherente con la cabina
      const xf = frame.crossfader;
      const rMain = Math.round(245 * (1 - xf) + 56 * xf);
      const gMain = Math.round(196 * (1 - xf) + 189 * xf);
      const bMain = Math.round(68 * (1 - xf) + 248 * xf);

      const rSub = Math.round(251 * (1 - xf) + 125 * xf);
      const gSub = Math.round(146 * (1 - xf) + 211 * xf);
      const bSub = Math.round(60 * (1 - xf) + 252 * xf);

      // Banda inferior reservada (30% inferior del monitor para lectura nítida sin invadir rostros ni letras)
      const bandHeight = targetH * 0.3;
      const baseY = targetH;
      const style = p.visualizerStyle;
      const peaks = peakCapsRef.current;

      // Velo inferior sutil para garantizar alto contraste de la onda incluso sobre videos luminosos
      const floorGrad = ctx.createLinearGradient(0, targetH - bandHeight * 1.15, 0, targetH);
      floorGrad.addColorStop(0, 'rgba(7, 9, 13, 0)');
      floorGrad.addColorStop(0.55, `rgba(7, 9, 13, ${frame.isActive ? 0.34 : 0.14})`);
      floorGrad.addColorStop(1, `rgba(7, 9, 13, ${frame.isActive ? 0.66 : 0.28})`);
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, targetH - bandHeight * 1.15, targetW, bandHeight * 1.15);

      // 1. Barras espectrales con simetría orgánica y picos flotantes (para `hybrid_wave` y `spectrum_bars`)
      if (style === 'hybrid_wave' || style === 'spectrum_bars') {
        const count = SPECTRUM_BINS;
        const slotW = targetW / count;
        const barW = Math.max(2 * dpr, slotW * (style === 'spectrum_bars' ? 0.68 : 0.54));
        const maxBarH = bandHeight * (style === 'spectrum_bars' ? 0.94 : 0.74);

        for (let i = 0; i < count; i += 1) {
          // Espejo sutil hacia los bordes para estética de consola broadcast
          const distCenter = Math.abs((i / (count - 1)) * 2 - 1);
          const mirrorIdx = Math.min(count - 1, Math.floor(distCenter * (count - 1)));
          const level =
            style === 'spectrum_bars'
              ? frame.spectrum[i]
              : frame.spectrum[mirrorIdx] * (0.74 + 0.26 * (1 - distCenter));

          // Balística de picos flotantes con gravedad suave
          if (level >= peaks[i]) {
            peaks[i] = level;
          } else {
            peaks[i] = Math.max(0, peaks[i] - 0.015);
          }

          const barH = Math.max(1.5 * dpr, level * maxBarH);
          const x = i * slotW + (slotW - barW) * 0.5;
          const y = baseY - barH;

          const barGrad = ctx.createLinearGradient(x, baseY, x, y);
          barGrad.addColorStop(0, `rgba(${rMain}, ${gMain}, ${bMain}, ${style === 'spectrum_bars' ? 0.8 : 0.52})`);
          barGrad.addColorStop(0.72, `rgba(${rSub}, ${gSub}, ${bSub}, ${style === 'spectrum_bars' ? 0.56 : 0.34})`);
          barGrad.addColorStop(1, `rgba(255, 250, 235, ${style === 'spectrum_bars' ? 0.88 : 0.62})`);

          ctx.fillStyle = barGrad;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, [2 * dpr, 2 * dpr, 0, 0]);
          ctx.fill();

          // Tapa flotante del pico (peak-hold cap)
          if (peaks[i] > 0.04) {
            const capY = baseY - Math.max(3 * dpr, peaks[i] * maxBarH) - 2.5 * dpr;
            ctx.fillStyle = `rgba(255, 250, 228, ${Math.min(0.92, peaks[i] * 1.05)})`;
            ctx.fillRect(x, capY, barW, 2 * dpr);
          }
        }
      }

      // 2. Cinta de onda de sonido fluida (Osciloscopio armónico real — para `hybrid_wave` y `fluid_ribbon`)
      if (style === 'hybrid_wave' || style === 'fluid_ribbon') {
        const samples = frame.waveform;
        const len = samples.length;
        const waveCenterY =
          style === 'fluid_ribbon'
            ? targetH - bandHeight * 0.5
            : targetH - bandHeight * 0.44;
        const ampScale =
          bandHeight * (style === 'fluid_ribbon' ? 0.56 : 0.44) * (0.85 + frame.beatPulse * 0.42);

        const traceWavePath = (phaseScale: number, verticalScale: number) => {
          ctx.beginPath();
          for (let i = 0; i < len; i += 1) {
            const u = i / (len - 1);
            const x = u * targetW;
            const sVal = samples[i] * verticalScale * phaseScale;
            const y = waveCenterY - sVal * ampScale;
            if (i === 0) {
              ctx.moveTo(x, y);
            } else {
              const prevX = ((i - 1) / (len - 1)) * targetW;
              const prevY = waveCenterY - samples[i - 1] * verticalScale * phaseScale * ampScale;
              const cx = (prevX + x) * 0.5;
              ctx.quadraticCurveTo(prevX, prevY, cx, (prevY + y) * 0.5);
            }
          }
          ctx.lineTo(targetW, waveCenterY);
        };

        // Halo relleno translúcido bajo la onda principal
        traceWavePath(1, 1);
        ctx.lineTo(targetW, targetH);
        ctx.lineTo(0, targetH);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, waveCenterY - ampScale, 0, targetH);
        fillGrad.addColorStop(0, `rgba(${rMain}, ${gMain}, ${bMain}, ${frame.isActive ? 0.38 : 0.08})`);
        fillGrad.addColorStop(1, `rgba(${rMain}, ${gMain}, ${bMain}, 0.03)`);
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Segunda onda armónica (profundidad estéreo)
        traceWavePath(-0.66, 0.78);
        ctx.strokeStyle = `rgba(${rSub}, ${gSub}, ${bSub}, ${frame.isActive ? 0.58 : 0.14})`;
        ctx.lineWidth = 1.6 * dpr;
        ctx.stroke();

        // Halo suave detrás del trazo principal
        traceWavePath(1, 1);
        ctx.strokeStyle = `rgba(${rMain}, ${gMain}, ${bMain}, ${frame.isActive ? 0.34 : 0.1})`;
        ctx.lineWidth = (style === 'fluid_ribbon' ? 6.0 : 4.5) * dpr;
        ctx.stroke();

        // Trazo luminoso principal de la onda
        traceWavePath(1, 1);
        ctx.strokeStyle = `rgba(${rMain}, ${gMain}, ${bMain}, ${frame.isActive ? 0.96 : 0.32})`;
        ctx.lineWidth = (style === 'fluid_ribbon' ? 2.6 : 2.1) * dpr;
        ctx.stroke();

        // Filamento brillante central en picos de energía
        if (frame.isActive && frame.rms > 0.12) {
          traceWavePath(1, 1);
          ctx.strokeStyle = `rgba(255, 250, 232, ${Math.min(0.7, frame.rms * 0.9)})`;
          ctx.lineWidth = 1.1 * dpr;
          ctx.stroke();
        }

        // Línea de horizonte central sutil cuando está en reposo
        if (!frame.isActive) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
          ctx.fillRect(0, waveCenterY, targetW, 1 * dpr);
        }
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      data-testid="stage-audio-visualizer"
      data-audio-source={audioInputSource}
      data-visual-style={visualizerStyle}
      aria-hidden="true"
      className="w-full h-full block"
    />
  );
}

export { createSilentAudioFrame };
