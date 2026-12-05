import type { ReactNode } from 'react';
import { ArrowLeftRight, Volume2, VolumeX } from 'lucide-react';
import type { CrossfadeCurveType, DeckId } from '../types/dj';
import type { BoothViewDensity } from '../lib/mixtube/moduleContract';

interface CenterMixerProps {
  density?: BoothViewDensity;
  beatGuide?: ReactNode;
  crossfader: number;
  onChangeCrossfader: (val: number) => void;
  crossfadeCurve: CrossfadeCurveType;
  onChangeCrossfadeCurve: (curve: CrossfadeCurveType) => void;
  volumeA: number;
  volumeB: number;
  onChangeVolumeA: (val: number) => void;
  onChangeVolumeB: (val: number) => void;
  masterVolume: number;
  masterMuted: boolean;
  onChangeMasterVolume: (val: number) => void;
  onToggleMasterMute: () => void;
  gainA: number;
  gainB: number;
  playingA: boolean;
  playingB: boolean;
  transitionSeconds: number;
  onChangeTransitionSeconds: (sec: number) => void;
  isAutoTransitioning: boolean;
  onTriggerAutoTransition: (targetDeck: DeckId) => void;
}

function MeterBar({ level, active, color }: { level: number; active: boolean; color: 'amber' | 'sky' }) {
  const segments = 10;
  const activeCount = active ? Math.max(1, Math.round(level * segments)) : 0;
  return (
    <div className="flex items-center gap-[3px] h-2 flex-1" aria-hidden="true">
      {Array.from({ length: segments }).map((_, i) => {
        const lit = i < activeCount;
        const isPeak = i >= 8;
        const litColor = isPeak
          ? 'bg-rose-400'
          : color === 'amber'
            ? 'bg-amber-400'
            : 'bg-sky-400';
        return (
          <div
            key={i}
            className={`h-full flex-1 rounded-[2px] transition-colors duration-100 ${
              lit ? litColor : 'bg-slate-800/90'
            }`}
          />
        );
      })}
    </div>
  );
}

export function CenterMixer({
  density = 'essential',
  beatGuide,
  crossfader,
  onChangeCrossfader,
  crossfadeCurve,
  onChangeCrossfadeCurve,
  volumeA,
  volumeB,
  onChangeVolumeA,
  onChangeVolumeB,
  masterVolume,
  masterMuted,
  onChangeMasterVolume,
  onToggleMasterMute,
  gainA,
  gainB,
  playingA,
  playingB,
  transitionSeconds,
  onChangeTransitionSeconds,
  isAutoTransitioning,
  onTriggerAutoTransition,
}: CenterMixerProps) {
  const targetDeck: DeckId = crossfader < 0.5 ? 'B' : 'A';
  const isPro = density === 'pro';

  return (
    <section
      aria-label="Mezclador central y crossfader"
      data-testid="center-mixer"
      data-density={density}
      className="bg-[#10131B] border border-slate-800/80 rounded-xl p-4 flex flex-col gap-3.5"
    >
      {/* Channel Volume Faders (Pro) or Clean Dual VU Strip (Essential) */}
      {isPro ? (
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="vol-a" className="font-semibold text-amber-400">
                Canal A
              </label>
              <span className="font-mono-tabular text-slate-300">
                {Math.round(volumeA * 100)}%
              </span>
            </div>
            <input
              id="vol-a"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volumeA}
              onChange={(e) => onChangeVolumeA(Number(e.target.value))}
              className="studio-slider w-full"
            />
            <MeterBar level={gainA} active={playingA && gainA > 0.02} color="amber" />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="vol-b" className="font-semibold text-sky-400">
                Canal B
              </label>
              <span className="font-mono-tabular text-slate-300">
                {Math.round(volumeB * 100)}%
              </span>
            </div>
            <input
              id="vol-b"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volumeB}
              onChange={(e) => onChangeVolumeB(Number(e.target.value))}
              className="studio-slider w-full"
            />
            <MeterBar level={gainB} active={playingB && gainB > 0.02} color="sky" />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-display font-bold text-amber-400 w-4">A</span>
            <MeterBar level={gainA} active={playingA && gainA > 0.02} color="amber" />
          </div>
          <div className="flex items-center gap-2">
            <MeterBar level={gainB} active={playingB && gainB > 0.02} color="sky" />
            <span className="text-[11px] font-display font-bold text-sky-400 w-4 text-right">B</span>
          </div>
        </div>
      )}

      {/* Optional Dual Beat-Grid Waveform Guide (shown in Pro mode for precision beatmatching) */}
      {isPro && beatGuide && (
        <div className="pt-2 border-t border-slate-800/75">
          {beatGuide}
        </div>
      )}

      {/* Ergonomic Master Crossfader (Audio + Video) */}
      <div className={isPro ? 'pt-0.5' : 'pt-1'}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
          <button
            type="button"
            onClick={() => onChangeCrossfader(0)}
            className="font-display font-bold text-amber-400 hover:text-amber-300 transition-colors"
            aria-label="Mover crossfader completamente al Plato A"
          >
            Plato A
          </button>
          <div className="flex items-center gap-2">
            <label htmlFor="master-crossfader" className="text-slate-400 font-medium">
              Crossfader Audio y Video
            </label>
            {isPro && (
              <div
                role="group"
                aria-label="Curva del crossfader"
                className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-md bg-[#090B10] border border-slate-800"
              >
                {(
                  [
                    ['equal_power', 'Suave'],
                    ['club_punch', 'Club'],
                    ['fast_cut', 'Scratch'],
                  ] as const
                ).map(([curveId, label]) => (
                  <button
                    key={curveId}
                    type="button"
                    onClick={() => onChangeCrossfadeCurve(curveId)}
                    aria-pressed={crossfadeCurve === curveId}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors ${
                      crossfadeCurve === curveId
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onChangeCrossfader(1)}
            className="font-display font-bold text-sky-400 hover:text-sky-300 transition-colors"
            aria-label="Mover crossfader completamente al Plato B"
          >
            Plato B
          </button>
        </div>

        <div className="relative py-2">
          {/* Center Detent Tick */}
          <div
            className="pointer-events-none absolute left-1/2 top-0 bottom-0 w-px bg-slate-600/70 -translate-x-1/2"
            aria-hidden="true"
          />
          <input
            id="master-crossfader"
            data-testid="master-crossfader"
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={crossfader}
            onChange={(e) => onChangeCrossfader(Number(e.target.value))}
            aria-label="Crossfader de audio y video entre Plato A y Plato B"
            className="dj-fader w-full relative z-10"
          />
        </div>
      </div>

      {/* One-Click Auto-Transition + Master Volume */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/75">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onTriggerAutoTransition(targetDeck)}
            disabled={isAutoTransitioning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {isAutoTransitioning
                ? 'Mezclando...'
                : `Mezclar a ${targetDeck} (${transitionSeconds}s)`}
            </span>
          </button>

          {isPro && (
            <div
              role="group"
              aria-label="Duración de transición"
              className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#090B10] border border-slate-800"
            >
              {[5, 6, 8, 10, 12].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChangeTransitionSeconds(sec)}
                  aria-pressed={transitionSeconds === sec}
                  className={`px-2 py-1 text-[11px] font-mono-tabular rounded transition-colors ${
                    transitionSeconds === sec
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Master Volume */}
        <div className="flex items-center gap-2 min-w-[140px]">
          <button
            type="button"
            onClick={onToggleMasterMute}
            aria-label={masterMuted ? 'Activar sonido principal' : 'Silenciar sonido principal'}
            className="p-1.5 rounded-md bg-[#171C28] hover:bg-[#202738] text-slate-200 transition-colors"
          >
            {masterMuted ? (
              <VolumeX className="w-4 h-4 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            aria-label="Volumen Master"
            className="studio-slider flex-1"
          />
          <span className="text-[11px] font-mono-tabular text-slate-400 w-8 text-right">
            {masterMuted ? '0%' : `${Math.round(masterVolume * 100)}%`}
          </span>
        </div>
      </div>
    </section>
  );
}
