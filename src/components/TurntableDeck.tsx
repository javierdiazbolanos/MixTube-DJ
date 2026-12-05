import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import type { CamelotKey, DeckEqState, DeckState, LoopBeats } from '../types/dj';
import {
  areCamelotKeysCompatible,
  computeEffectiveBpm,
  formatLoopBeats,
  formatTimecode,
  isBeatRollLength,
  isBpmMatched,
} from '../lib/mixtube';
import {
  computeScratchKinematics,
  type ScratchDirection,
} from '../utils/scratchPhysics';
import {
  computePlatterDragDeltaDeg,
  stepPlatterInertia,
  type PlatterInertiaState,
} from '../utils/scratchDsp';
import { djAudioFx } from '../utils/djAudioFx';
import { ArtworkImage } from './ArtworkImage';

import type { BoothViewDensity } from '../lib/mixtube/moduleContract';

interface TurntableDeckProps {
  density?: BoothViewDensity;
  deck: DeckState;
  otherEffectiveBpm: number;
  otherCamelotKey?: CamelotKey;
  isOnAir: boolean;
  externalScratchPulse?: { angleDeltaDeg: number; seq: number } | null;
  onTogglePlay: () => void;
  onCue: () => void;
  onSetCueHere: () => void;
  onSeek: (seconds: number) => void;
  onNudge: (deltaSec: number) => void;
  onSyncBpm: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onChangeEq: (eq: DeckEqState) => void;
  onTriggerHotCue: (slotIndex: 0 | 1 | 2) => void;
  onClearHotCue: (slotIndex: 0 | 1 | 2) => void;
  onToggleAutoLoop: (beats?: LoopBeats) => void;
  onStepLoopBeats: (direction: -1 | 1) => void;
  onScratchChange?: (state: {
    active: boolean;
    intensity: number;
    direction: ScratchDirection;
  }) => void;
  onFindAlternativeVersion?: () => void;
}

function generateWaveformBars(seedStr: string, count = 44): number[] {
  let seed = 17;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) % 10000;
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    seed = (seed * 16807) % 2147483647;
    const envelope = Math.sin((i / count) * Math.PI);
    const val = 24 + (seed % 64) * (0.45 + envelope * 0.55);
    bars.push(Math.round(Math.min(96, Math.max(18, val))));
  }
  return bars;
}

export function TurntableDeck({
  density = 'essential',
  deck,
  otherEffectiveBpm,
  otherCamelotKey,
  isOnAir,
  externalScratchPulse,
  onTogglePlay,
  onCue,
  onSetCueHere,
  onSeek,
  onNudge,
  onSyncBpm,
  onChangePlaybackRate,
  onChangeEq,
  onTriggerHotCue,
  onClearHotCue,
  onToggleAutoLoop,
  onStepLoopBeats,
  onScratchChange,
  onFindAlternativeVersion,
}: TurntableDeckProps) {
  const isA = deck.id === 'A';
  const accentText = isA ? 'text-amber-400' : 'text-sky-400';
  const accentBg = isA ? 'bg-amber-400' : 'bg-sky-400';
  const accentBorder = isA ? 'border-amber-400/40' : 'border-sky-400/40';
  const accentButton = isA
    ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
    : 'bg-sky-400 hover:bg-sky-300 text-slate-950';

  const [rotationDeg, setRotationDeg] = useState(0);
  const [isScratching, setIsScratching] = useState(false);
  const [isBackspinCoasting, setIsBackspinCoasting] = useState(false);
  const [scratchIntensity, setScratchIntensity] = useState(0);
  const [scratchDirection, setScratchDirection] = useState<ScratchDirection>('idle');
  const [showEq, setShowEq] = useState(false);

  const platterRef = useRef<HTMLDivElement | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastMoveAtRef = useRef<number>(0);
  const smoothedVelRef = useRef<number>(0);
  const accumulatedSeekRef = useRef<number>(0);
  const scratchDecayTimerRef = useRef<number | null>(null);
  const inertiaRafRef = useRef<number | null>(null);
  const inertiaStateRef = useRef<PlatterInertiaState>({
    angularVelocityDegPerSec: 0,
    coasting: false,
  });
  const onScratchChangeRef = useRef(onScratchChange);
  onScratchChangeRef.current = onScratchChange;
  const onNudgeRef = useRef(onNudge);
  onNudgeRef.current = onNudge;
  const lastFrameRef = useRef<number>(0);

  const cancelInertia = () => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    inertiaStateRef.current = { angularVelocityDegPerSec: 0, coasting: false };
    setIsBackspinCoasting(false);
  };

  // React visually when Super Scratch triggers rhythmic strokes on this deck
  useEffect(() => {
    if (!externalScratchPulse) return;
    setRotationDeg((prev) => prev + externalScratchPulse.angleDeltaDeg);
    const dir: ScratchDirection = externalScratchPulse.angleDeltaDeg >= 0 ? 'forward' : 'reverse';
    setScratchDirection(dir);
    setScratchIntensity(0.92);
    if (scratchDecayTimerRef.current) {
      window.clearTimeout(scratchDecayTimerRef.current);
    }
    scratchDecayTimerRef.current = window.setTimeout(() => {
      setScratchIntensity(0);
      setScratchDirection('idle');
    }, 180);
  }, [externalScratchPulse]);

  // Smooth vinyl platter rotation while playing (paused while hand or backspin inertia owns platter)
  useEffect(() => {
    if (!deck.isPlaying || isScratching || isBackspinCoasting) return;
    let rafId = 0;
    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;
      // 33.3 RPM scaled by playback rate
      setRotationDeg((prev) => (prev + dt * 200 * deck.playbackRate) % 360);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [deck.isPlaying, deck.playbackRate, isScratching, isBackspinCoasting]);

  useEffect(() => {
    return () => {
      if (scratchDecayTimerRef.current) {
        window.clearTimeout(scratchDecayTimerRef.current);
      }
      if (inertiaRafRef.current !== null) {
        cancelAnimationFrame(inertiaRafRef.current);
      }
      djAudioFx.stopContinuousScratch(deck.id);
    };
  }, [deck.id]);

  const effectiveBpm = deck.track
    ? computeEffectiveBpm(deck.track.bpm, deck.playbackRate)
    : 120;
  const duration = Math.max(1, deck.duration || deck.track?.durationSec || 220);
  const progress = Math.min(1, Math.max(0, deck.currentTime / duration));
  const remaining = Math.max(0, duration - deck.currentTime);
  const pitchPct = Math.round((deck.playbackRate - 1) * 100);
  const bpmMatched = isBpmMatched(effectiveBpm, otherEffectiveBpm);
  const keyCompatible = areCamelotKeysCompatible(deck.track?.camelotKey, otherCamelotKey);
  const isEndingSoon = deck.isPlaying && duration >= 45 && remaining <= 30;

  const waveformBars = useMemo(
    () => generateWaveformBars(deck.track?.videoId || deck.id, 44),
    [deck.track?.videoId, deck.id],
  );

  const handlePlatterPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    cancelInertia();
    setIsScratching(true);
    setScratchIntensity(0.22);
    setScratchDirection('idle');
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    lastMoveAtRef.current = performance.now();
    smoothedVelRef.current = 0;
    accumulatedSeekRef.current = 0;

    djAudioFx.startContinuousScratch(deck.id);
    onScratchChangeRef.current?.({ active: true, intensity: 0.22, direction: 'idle' });
  };

  const handlePlatterPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScratching || !platterRef.current || !lastPointerRef.current) return;

    const rect = platterRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const radiusPx = rect.width / 2;

    const now = performance.now();
    const dtMs = Math.max(8, now - lastMoveAtRef.current);
    const delta = computePlatterDragDeltaDeg({
      prevX: lastPointerRef.current.x,
      prevY: lastPointerRef.current.y,
      nextX: e.clientX,
      nextY: e.clientY,
      centerX,
      centerY,
      radiusPx,
    });

    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    lastMoveAtRef.current = now;

    if (Math.abs(delta) < 0.08) return;

    setRotationDeg((prev) => prev + delta);

    const kinematics = computeScratchKinematics(delta, dtMs);
    // Responsive EMA for silky pitch tracking and realistic release-throw inertia
    smoothedVelRef.current =
      smoothedVelRef.current * 0.35 + kinematics.angularVelocityDegPerSec * 0.65;

    if (kinematics.direction !== 'idle') {
      setScratchIntensity(kinematics.intensity);
      setScratchDirection(kinematics.direction);
      djAudioFx.updateContinuousScratch(smoothedVelRef.current, deck.id);
      onScratchChangeRef.current?.({
        active: true,
        intensity: kinematics.intensity,
        direction: kinematics.direction,
      });

      accumulatedSeekRef.current += kinematics.seekDeltaSec;

      if (scratchDecayTimerRef.current) {
        window.clearTimeout(scratchDecayTimerRef.current);
      }
      scratchDecayTimerRef.current = window.setTimeout(() => {
        setScratchIntensity(0.14);
        smoothedVelRef.current = 0;
      }, 95);
    }
  };

  const handlePlatterPointerUp = () => {
    if (!isScratching) return;
    setIsScratching(false);
    lastPointerRef.current = null;

    // Check if the DJ released with a fast flick/spin throw (e.g., Backspin!)
    const timeSinceMoveMs = performance.now() - lastMoveAtRef.current;
    const releaseVel = timeSinceMoveMs < 90 ? smoothedVelRef.current : 0;

    if (Math.abs(releaseVel) >= 240) {
      setIsBackspinCoasting(true);
      inertiaStateRef.current = {
        angularVelocityDegPerSec: Math.max(-1350, Math.min(1350, releaseVel * 1.1)),
        coasting: true,
      };
      let prevTs = performance.now();

      const coastStep = (now: number) => {
        const dtSec = Math.min(0.05, Math.max(0.004, (now - prevTs) / 1000));
        prevTs = now;
        const { nextState, angleDeltaDeg } = stepPlatterInertia(inertiaStateRef.current, dtSec);
        inertiaStateRef.current = nextState;

        if (nextState.coasting) {
          setRotationDeg((prev) => prev + angleDeltaDeg);
          accumulatedSeekRef.current += (angleDeltaDeg / 360) * 2.2;
          const dir: ScratchDirection = nextState.angularVelocityDegPerSec >= 0 ? 'forward' : 'reverse';
          const intensity = Math.min(1, Math.abs(nextState.angularVelocityDegPerSec) / 720);
          setScratchDirection(dir);
          setScratchIntensity(intensity);
          djAudioFx.updateContinuousScratch(nextState.angularVelocityDegPerSec, deck.id);
          onScratchChangeRef.current?.({ active: true, intensity, direction: dir });
          inertiaRafRef.current = requestAnimationFrame(coastStep);
        } else {
          // Backspin / throw finished: commit scrub offset and smoothly return to track
          inertiaRafRef.current = null;
          setIsBackspinCoasting(false);
          setScratchIntensity(0);
          setScratchDirection('idle');
          djAudioFx.stopContinuousScratch(deck.id);
          if (Math.abs(accumulatedSeekRef.current) >= 0.35) {
            onNudgeRef.current(accumulatedSeekRef.current);
            accumulatedSeekRef.current = 0;
          }
          onScratchChangeRef.current?.({ active: false, intensity: 0, direction: 'idle' });
        }
      };

      inertiaRafRef.current = requestAnimationFrame(coastStep);
      return;
    }

    // Standard release: commit net seek smoothly and hand straight back to deck audio
    djAudioFx.stopContinuousScratch(deck.id);
    if (Math.abs(accumulatedSeekRef.current) >= 0.35) {
      onNudgeRef.current(accumulatedSeekRef.current);
      accumulatedSeekRef.current = 0;
    }
    setScratchIntensity(0);
    setScratchDirection('idle');
    onScratchChangeRef.current?.({ active: false, intensity: 0, direction: 'idle' });
  };

  const isVinylEngaged = isScratching || isBackspinCoasting;
  const circumference = 2 * Math.PI * 92;
  const strokeDashoffset = circumference * (1 - progress);
  const tonearmAngle = isVinylEngaged
    ? 26 + (scratchDirection === 'forward' ? 3 : scratchDirection === 'reverse' ? -3 : 0)
    : deck.isPlaying
      ? 24 + progress * 10
      : 4;

  const isPro = density === 'pro';

  return (
    <section
      data-testid={`deck-${deck.id.toLowerCase()}`}
      data-playing={deck.isPlaying ? 'true' : 'false'}
      data-scratching={isVinylEngaged ? 'true' : 'false'}
      data-scratch-dir={scratchDirection}
      data-density={density}
      aria-label={`Plato ${deck.id}`}
      className={`h-full flex flex-col justify-between bg-[#10131B] border rounded-xl p-4 sm:p-5 transition-colors ${
        isVinylEngaged
          ? isA
            ? 'border-amber-400 shadow-lg shadow-amber-500/10'
            : 'border-sky-400 shadow-lg shadow-sky-500/10'
          : isOnAir
            ? accentBorder
            : 'border-slate-800/80'
      }`}
    >
      {/* Clean 2-Row Deck Header — Zero Wrapping */}
      <div className="flex flex-col gap-1.5 mb-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`font-display font-bold whitespace-nowrap shrink-0 ${accentText}`}>
              Plato {deck.id}
            </span>
            <span aria-hidden="true" className="text-slate-600 shrink-0">·</span>
            <span className="text-slate-300 whitespace-nowrap shrink-0">
              {isBackspinCoasting
                ? 'Backspin ↺'
                : isScratching
                  ? 'Scratch activo'
                  : isOnAir
                    ? 'Al aire'
                    : 'En espera'}
            </span>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            {deck.track?.camelotKey && (
              <span
                title={
                  keyCompatible
                    ? `Tonalidad ${deck.track.camelotKey} (armónicamente compatible con el otro plato)`
                    : `Tonalidad Camelot ${deck.track.camelotKey}`
                }
                className={`font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded border ${
                  keyCompatible
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800/80 border-slate-700 text-slate-300'
                }`}
              >
                {deck.track.camelotKey}
              </span>
            )}
            <div className={`font-mono-tabular text-sm font-semibold ${accentText}`}>
              {effectiveBpm.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-400">BPM</span>
            </div>
          </div>
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3
              data-testid={`deck-${deck.id.toLowerCase()}-title`}
              className="font-display text-base font-semibold text-slate-50 truncate leading-snug"
              title={deck.track ? `${deck.track.title} — ${deck.track.artist}` : 'Sin canción'}
            >
              {deck.track ? deck.track.title : 'Carga una canción desde YouTube'}
            </h3>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {deck.track ? `${deck.track.artist} · ${deck.track.style}` : 'Usa la biblioteca inferior'}
            </p>
          </div>
          <div
            className={`font-mono-tabular text-xs whitespace-nowrap shrink-0 pb-0.5 ${
              isEndingSoon ? 'text-rose-400 font-semibold animate-pulse' : 'text-slate-300'
            }`}
            title={isEndingSoon ? 'Quedan menos de 30s — buen momento para mezclar' : undefined}
          >
            {formatTimecode(deck.currentTime)}
            <span className={isEndingSoon ? 'text-rose-300' : 'text-slate-500'}>
              {' '}
              / -{formatTimecode(remaining)}
            </span>
          </div>
        </div>
      </div>

      {/* Embed error notice if YouTube blocks a specific track */}
      {deck.embedError && (
        <div
          role="alert"
          className="mb-3 flex flex-col gap-2 rounded-lg bg-rose-950/50 border border-rose-800/70 px-3 py-2 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" aria-hidden="true" />
            <span>{deck.embedError}</span>
          </div>
          {onFindAlternativeVersion && (
            <button
              type="button"
              onClick={onFindAlternativeVersion}
              className="self-start text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
            >
              Buscar versión alternativa en YouTube
            </button>
          )}
        </div>
      )}

      {/* Tactile Vinyl Turntable Platter + Tonearm */}
      <div className="flex flex-col items-center justify-center flex-1 my-2">
        <div className="relative flex items-center justify-center">
          <div
            ref={platterRef}
            data-testid={`vinyl-platter-${deck.id.toLowerCase()}`}
            onPointerDown={handlePlatterPointerDown}
            onPointerMove={handlePlatterPointerMove}
            onPointerUp={handlePlatterPointerUp}
            onPointerCancel={handlePlatterPointerUp}
            role="slider"
            aria-label={`Disco vinilo Plato ${deck.id} — arrastra para hacer scratch`}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(deck.currentTime)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                const k = computeScratchKinematics(38, 45);
                djAudioFx.triggerVinylScratchGrain(k, deck.id);
                setRotationDeg((prev) => prev + 38);
                onNudge(3);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                const k = computeScratchKinematics(-38, 45);
                djAudioFx.triggerVinylScratchGrain(k, deck.id);
                setRotationDeg((prev) => prev - 38);
                onNudge(-3);
              }
            }}
            className="relative w-44 h-44 sm:w-48 sm:h-48 xl:w-52 xl:h-52 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none"
          >
            {/* Reactive Scratch Velocity Glow Halo */}
            <div
              className="pointer-events-none absolute -inset-2 rounded-full transition-opacity duration-150"
              style={{
                opacity: scratchIntensity > 0.05 ? Math.min(1, 0.35 + scratchIntensity * 0.65) : 0,
                boxShadow: isA
                  ? `0 0 ${Math.round(18 + scratchIntensity * 28)}px rgba(245, 158, 11, 0.55)`
                  : `0 0 ${Math.round(18 + scratchIntensity * 28)}px rgba(56, 189, 248, 0.55)`,
              }}
              aria-hidden="true"
            />

            {/* Progress Ring SVG */}
            <svg
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              viewBox="0 0 200 200"
              aria-hidden="true"
            >
              <circle
                cx="100"
                cy="100"
                r="92"
                fill="none"
                stroke="#1E2433"
                strokeWidth="4"
              />
              <circle
                cx="100"
                cy="100"
                r="92"
                fill="none"
                stroke={isA ? '#F59E0B' : '#38BDF8'}
                strokeWidth={isVinylEngaged ? '6' : '4'}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
              />
            </svg>

            {/* Rotating Vinyl Disc */}
            <div
              className="relative w-[88%] h-[88%] rounded-full vinyl-grooves border border-slate-700/80 shadow-xl flex items-center justify-center overflow-hidden"
              style={{ transform: `rotate(${rotationDeg}deg)` }}
            >
              <div className="absolute inset-0 vinyl-sheen rounded-full pointer-events-none" />

              {/* Strobe Position Marker + Slipmat Indicator */}
              <div
                className={`absolute top-2.5 w-1.5 h-4 rounded-full ${accentBg}`}
                aria-hidden="true"
              />
              <div
                className="absolute bottom-2.5 w-1 h-2.5 rounded-full bg-slate-500/70"
                aria-hidden="true"
              />

              {/* Center Vinyl Artwork Label */}
              <div className="relative w-18 h-18 sm:w-20 sm:h-20 rounded-full overflow-hidden border-2 border-slate-900 shadow-inner bg-slate-900">
                {deck.track ? (
                  <ArtworkImage
                    src={deck.track.thumbnail}
                    fallbackSrc={deck.track.fallbackArt}
                    alt={`Etiqueta vinilo ${deck.track.title}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-800" />
                )}
                {/* Center Metal Spindle */}
                <div className="absolute inset-0 m-auto w-3 h-3 rounded-full bg-slate-300 border border-slate-950 shadow" />
              </div>
            </div>
          </div>

          {/* Realistic Pivoting Turntable Tonearm */}
          <div
            className="pointer-events-none absolute -top-1 -right-3 w-12 h-32 origin-[28px_18px] transition-transform duration-300 ease-out"
            style={{ transform: `rotate(${tonearmAngle}deg)` }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 48 128" className="w-full h-full drop-shadow-md">
              <circle cx="28" cy="18" r="10" fill="#1E2433" stroke="#475569" strokeWidth="1.5" />
              <circle cx="28" cy="18" r="4" fill="#94A3B8" />
              <path
                d="M28 24 L26 88 L17 108"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="11"
                y="104"
                width="9"
                height="15"
                rx="2"
                transform="rotate(24 15 111)"
                fill={isVinylEngaged ? (isA ? '#F59E0B' : '#38BDF8') : '#334155'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
            </svg>
          </div>
        </div>

        <span
          className={`text-[11px] mt-1.5 transition-colors font-medium ${
            isVinylEngaged || scratchIntensity > 0.1
              ? accentText
              : 'text-slate-500'
          }`}
        >
          {isBackspinCoasting
            ? scratchDirection === 'reverse'
              ? '↺ Backspin libre en vinilo'
              : '↻ Impulso libre en vinilo'
            : isScratching
              ? scratchDirection === 'forward'
                ? 'Scratch adelante →'
                : scratchDirection === 'reverse'
                  ? '← Scratch reversa'
                  : 'Disco sujeto · mueve rápido para scratch'
              : 'Arrastra o lanza el vinilo para scratch / backspin'}
        </span>
      </div>

      {/* Interactive Waveform Scrub Timeline */}
      <div className="mt-2 mb-3">
        <div
          role="slider"
          tabIndex={0}
          aria-label={`Línea de tiempo Plato ${deck.id}`}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(deck.currentTime)}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            onSeek(ratio * duration);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              onNudge(10);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              onNudge(-10);
            }
          }}
          className="relative h-10 w-full flex items-end gap-[2px] px-1.5 py-1.5 rounded-lg bg-[#0B0E15] border border-slate-800/80 cursor-pointer overflow-hidden"
        >
          {waveformBars.map((heightPct, idx) => {
            const barRatio = idx / waveformBars.length;
            const passed = barRatio <= progress;
            return (
              <div
                key={idx}
                className={`flex-1 rounded-t-[2px] transition-colors ${
                  passed
                    ? isA
                      ? 'bg-amber-400'
                      : 'bg-sky-400'
                    : 'bg-slate-700/75'
                }`}
                style={{ height: `${heightPct}%` }}
              />
            );
          })}

          {/* Active Auto-Loop Region Overlay */}
          {deck.loop.active && (
            <div
              className="absolute top-0 bottom-0 bg-emerald-400/20 border-x border-emerald-400 pointer-events-none"
              style={{
                left: `${Math.min(98, (deck.loop.startSec / duration) * 100)}%`,
                width: `${Math.max(2, ((deck.loop.endSec - deck.loop.startSec) / duration) * 100)}%`,
              }}
              aria-hidden="true"
            />
          )}

          {/* Hot Cue Markers */}
          {deck.hotCues.map((sec, i) =>
            sec !== null ? (
              <div
                key={i}
                className={`absolute top-0 bottom-0 w-0.5 pointer-events-none ${
                  i === 0 ? 'bg-amber-300' : i === 1 ? 'bg-emerald-400' : 'bg-fuchsia-400'
                }`}
                style={{ left: `${Math.min(99, (sec / duration) * 100)}%` }}
                aria-hidden="true"
              />
            ) : null,
          )}

          {/* Cue Marker Line */}
          {deck.cuePoint > 0 && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white/80 pointer-events-none"
              style={{ left: `${Math.min(99, (deck.cuePoint / duration) * 100)}%` }}
              title={`Cue: ${formatTimecode(deck.cuePoint)}`}
            />
          )}
        </div>
      </div>

      {/* Primary Transport Row: YouDJ-style [ − | 🔁 1/2 | + ] + Play/Pause */}
      <div className="grid grid-cols-12 gap-1.5 mb-2">
        <div
          role="group"
          aria-label={`Beat Repeat / Auto-Loop Plato ${deck.id} (1/16 a 32 beats)`}
          data-testid={`loop-control-${deck.id.toLowerCase()}`}
          className={`col-span-7 flex items-stretch h-[42px] rounded-lg overflow-hidden border transition-colors ${
            deck.loop.active
              ? isA
                ? 'border-amber-400 bg-amber-500/20 shadow-[0_0_16px_-4px_rgba(245,158,11,0.55)]'
                : 'border-sky-400 bg-sky-500/20 shadow-[0_0_16px_-4px_rgba(56,189,248,0.55)]'
              : 'border-slate-700/90 bg-[#181D2B]'
          }`}
        >
          <button
            type="button"
            data-testid={`loop-minus-${deck.id.toLowerCase()}`}
            onClick={() => onStepLoopBeats(-1)}
            disabled={deck.loop.beats <= 0.0625}
            aria-label={`Reducir longitud de loop a la mitad en Plato ${deck.id}`}
            title="Dividir repetición a la mitad (hasta 1/16)"
            className={`w-8 flex items-center justify-center border-r transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
              deck.loop.active
                ? isA
                  ? 'border-amber-400/40 text-amber-100 hover:bg-amber-400/25'
                  : 'border-sky-400/40 text-sky-100 hover:bg-sky-400/25'
                : 'border-slate-700/80 text-slate-200 hover:bg-slate-700/60'
            }`}
          >
            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid={`loop-toggle-${deck.id.toLowerCase()}`}
            onClick={() => onToggleAutoLoop()}
            aria-pressed={deck.loop.active}
            aria-label={
              deck.loop.active
                ? `Desactivar loop de ${formatLoopBeats(deck.loop.beats)} beats en Plato ${deck.id}`
                : `Activar loop de ${formatLoopBeats(deck.loop.beats)} beats en Plato ${deck.id}`
            }
            title={
              deck.loop.active
                ? `Repetición activa (${formatLoopBeats(deck.loop.beats)} beats) — clic para soltar`
                : `Repetir ${formatLoopBeats(deck.loop.beats)} beats (usa − / + de 1/16 a 32)`
            }
            className={`flex-1 inline-flex items-center justify-center gap-1 px-1.5 font-mono-tabular text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              deck.loop.active
                ? isA
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                : 'text-slate-100 hover:bg-slate-700/50'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span data-testid={`loop-value-${deck.id.toLowerCase()}`}>
              {formatLoopBeats(deck.loop.beats)}
            </span>
            {deck.loop.active && isBeatRollLength(deck.loop.beats) && (
              <span className="text-[9px] font-sans font-extrabold uppercase tracking-wider px-1 rounded bg-slate-950/25">
                ROLL
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid={`loop-plus-${deck.id.toLowerCase()}`}
            onClick={() => onStepLoopBeats(1)}
            disabled={deck.loop.beats >= 32}
            aria-label={`Duplicar longitud de loop en Plato ${deck.id}`}
            title="Duplicar repetición (hasta 32 beats)"
            className={`w-8 flex items-center justify-center border-l transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
              deck.loop.active
                ? isA
                  ? 'border-amber-400/40 text-amber-100 hover:bg-amber-400/25'
                  : 'border-sky-400/40 text-sky-100 hover:bg-sky-400/25'
                : 'border-slate-700/80 text-slate-200 hover:bg-slate-700/60'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          data-testid={`play-toggle-${deck.id.toLowerCase()}`}
          onClick={onTogglePlay}
          aria-label={deck.isPlaying ? `Pausar Plato ${deck.id}` : `Reproducir Plato ${deck.id}`}
          className={`col-span-5 inline-flex items-center justify-center gap-1.5 h-[42px] px-3 rounded-lg font-semibold text-sm transition-colors whitespace-nowrap ${accentButton}`}
        >
          {deck.isPlaying ? (
            <>
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>Pausa</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>Play</span>
            </>
          )}
        </button>
      </div>

      {/* Secondary Quick Deck Controls (CUE + Subtle Pro SYNC + Pro Hot Cues / EQ) */}
      <div className={`flex items-center gap-1.5 ${isPro ? 'mb-3' : 'mb-0'}`}>
        <button
          type="button"
          onClick={onCue}
          onContextMenu={(e) => {
            e.preventDefault();
            onSetCueHere();
          }}
          title="Volver al punto Cue (clic derecho para fijar Cue aquí)"
          aria-label={`Cue Plato ${deck.id}`}
          className="flex-1 h-9 px-2.5 rounded-lg bg-[#171C28] hover:bg-[#21283A] border border-slate-700/80 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          CUE
        </button>

        <button
          type="button"
          data-testid={`sync-btn-${deck.id.toLowerCase()}`}
          onClick={onSyncBpm}
          title={
            bpmMatched
              ? `BPM sincronizado con suavidad (${effectiveBpm.toFixed(1)} BPM)`
              : `Sincronización progresiva y sutil hacia ${otherEffectiveBpm.toFixed(1)} BPM`
          }
          aria-label={`Sincronizar BPM Plato ${deck.id}`}
          className={`flex-1 h-9 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
            bpmMatched
              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-[#171C28] hover:bg-[#21283A] border-slate-700/80 text-slate-100'
          }`}
        >
          {bpmMatched ? 'SYNC · OK' : 'SYNC'}
        </button>

        {isPro && (
          <>
            <div
              role="group"
              aria-label={`Hot Cues Plato ${deck.id}`}
              className="flex items-center gap-1 shrink-0"
            >
              {([0, 1, 2] as const).map((slot) => {
                const cueSec = deck.hotCues[slot];
                const isSet = cueSec !== null;
                const slotColors = [
                  'bg-amber-400/20 border-amber-400/70 text-amber-200',
                  'bg-emerald-400/20 border-emerald-400/70 text-emerald-200',
                  'bg-fuchsia-400/20 border-fuchsia-400/70 text-fuchsia-200',
                ];
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onTriggerHotCue(slot)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onClearHotCue(slot);
                    }}
                    aria-label={
                      isSet
                        ? `Saltar a Hot Cue ${slot + 1} (${formatTimecode(cueSec)}) Plato ${deck.id}`
                        : `Guardar Hot Cue ${slot + 1} aquí en Plato ${deck.id}`
                    }
                    title={
                      isSet
                        ? `Hot Cue ${slot + 1}: ${formatTimecode(cueSec)} (clic para saltar, clic derecho para borrar)`
                        : `Guardar punto rápido Hot Cue ${slot + 1}`
                    }
                    className={`h-9 min-w-[26px] px-1.5 rounded-lg border font-mono-tabular text-[11px] font-semibold transition-colors ${
                      isSet
                        ? slotColors[slot]
                        : 'bg-[#0B0E15] border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {slot + 1}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowEq((v) => !v)}
              aria-expanded={showEq}
              aria-label={`Ecualizador Plato ${deck.id}`}
              title="Abrir ajuste de tono EQ"
              className={`h-9 w-9 rounded-lg border text-xs font-semibold inline-flex items-center justify-center shrink-0 transition-colors ${
                showEq
                  ? 'bg-slate-200 text-slate-950 border-slate-200'
                  : 'bg-[#171C28] hover:bg-[#21283A] border-slate-700/80 text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Pro DJ Performance Row: Pitch + EQ */}
      {isPro && (
        <>

      {/* Pitch / Tempo Control + Quick Nudge */}
      <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
        <button
          type="button"
          onClick={() => onNudge(-10)}
          aria-label={`Retroceder 10 segundos Plato ${deck.id}`}
          title="-10s"
          className="p-1.5 rounded-md bg-[#1A202E] hover:bg-[#242C3F] text-slate-300 transition-colors"
        >
          <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <div className="flex-1 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor={`pitch-${deck.id}`} className="text-slate-400 font-medium">
              Velocidad
            </label>
            <div className="flex items-center gap-1.5 font-mono-tabular">
              <span className="text-slate-200">
                {pitchPct > 0 ? `+${pitchPct}%` : `${pitchPct}%`}
              </span>
              {pitchPct !== 0 && (
                <button
                  type="button"
                  onClick={() => onChangePlaybackRate(1)}
                  aria-label={`Restablecer velocidad Plato ${deck.id}`}
                  className="text-slate-400 hover:text-slate-100"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <input
            id={`pitch-${deck.id}`}
            type="range"
            min={0.75}
            max={1.25}
            step={0.01}
            value={deck.playbackRate}
            onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
            className="studio-slider w-full"
          />
        </div>

        <button
          type="button"
          onClick={() => onNudge(10)}
          aria-label={`Avanzar 10 segundos Plato ${deck.id}`}
          title="+10s"
          className="p-1.5 rounded-md bg-[#1A202E] hover:bg-[#242C3F] text-slate-300 transition-colors"
        >
          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

          {/* Collapsible 3-Band EQ / Balance Strip */}
          {showEq && (
            <div className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-3 gap-3">
              {([
                ['low', 'Graves'],
                ['mid', 'Medios'],
                ['high', 'Agudos'],
              ] as const).map(([band, label]) => (
                <div key={band} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor={`eq-${deck.id}-${band}`} className="text-slate-400">
                      {label}
                    </label>
                    <span className="font-mono-tabular text-slate-300">
                      {Math.round(deck.eq[band] * 100)}
                    </span>
                  </div>
                  <input
                    id={`eq-${deck.id}-${band}`}
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={deck.eq[band]}
                    onChange={(e) =>
                      onChangeEq({
                        ...deck.eq,
                        [band]: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
