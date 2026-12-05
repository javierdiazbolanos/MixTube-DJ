import { useRef } from 'react';
import {
  Activity,
  AudioWaveform,
  Clock,
  Disc3,
  Flame,
  Gauge,
  Megaphone,
  Power,
  Radio,
  RotateCcw,
  Sparkles,
  Volume2,
  Waves,
  Wind,
  Zap,
} from 'lucide-react';
import type { DjEffectId, XyPadMode, XyPadState } from '../utils/scratchPhysics';
import {
  SCRATCH_WAX_PRESETS,
  type ScratchWaxPreset,
} from '../utils/scratchDsp';

interface FxPadDeckProps {
  activeFx: DjEffectId | null;
  xyPad: XyPadState;
  xyPadMode: XyPadMode;
  liveDeckAudioActive?: boolean;
  scratchWaxPreset: ScratchWaxPreset;
  onChangeScratchWaxPreset: (preset: ScratchWaxPreset) => void;
  onEnableLiveDeckAudio?: () => void;
  onChangeXyPadMode: (mode: XyPadMode) => void;
  onTriggerFx: (fx: DjEffectId) => void;
  onHoldFxStart: (fx: DjEffectId) => void;
  onHoldFxEnd: (fx: DjEffectId) => void;
  onXyPadChange: (state: XyPadState) => void;
}

interface FxPadItem {
  id: DjEffectId;
  label: string;
  hint: string;
  mode: 'trigger' | 'hold';
  accent: 'amber' | 'sky' | 'emerald' | 'rose';
  icon: typeof Disc3;
}

const FX_PADS: FxPadItem[] = [
  {
    id: 'super_scratch',
    label: 'Super Scratch',
    hint: 'Solo vinilo',
    mode: 'trigger',
    accent: 'amber',
    icon: Disc3,
  },
  {
    id: 'brake',
    label: 'Freno Vinilo',
    hint: 'Parada + pausa',
    mode: 'trigger',
    accent: 'rose',
    icon: Power,
  },
  {
    id: 'backspin',
    label: 'Backspin ↺',
    hint: 'Rebobinado DJ',
    mode: 'trigger',
    accent: 'amber',
    icon: RotateCcw,
  },
  {
    id: 'echo_freeze',
    label: 'Echo Freeze',
    hint: 'Cola dub BPM',
    mode: 'trigger',
    accent: 'sky',
    icon: Waves,
  },
  {
    id: 'trance_gate',
    label: 'Trance Gate',
    hint: 'Mantener 1/16',
    mode: 'hold',
    accent: 'emerald',
    icon: Activity,
  },
  {
    id: 'wash_out',
    label: 'Wash Out',
    hint: 'Mantener subida',
    mode: 'hold',
    accent: 'sky',
    icon: Wind,
  },
  {
    id: 'halftime',
    label: 'Half-Time ½×',
    hint: 'Mantener lento',
    mode: 'hold',
    accent: 'amber',
    icon: Clock,
  },
  {
    id: 'bass_drop',
    label: '808 Sub Drop',
    hint: 'Golpe grave',
    mode: 'trigger',
    accent: 'rose',
    icon: Gauge,
  },
  {
    id: 'riser_drop',
    label: 'Riser + Drop',
    hint: 'Subida y drop',
    mode: 'trigger',
    accent: 'amber',
    icon: Flame,
  },
  {
    id: 'space_filter',
    label: 'Filtro Espacial',
    hint: 'Mantener eco',
    mode: 'hold',
    accent: 'sky',
    icon: Radio,
  },
  {
    id: 'strobe_echo',
    label: 'Eco Strobe',
    hint: 'Pulso visual',
    mode: 'trigger',
    accent: 'sky',
    icon: Zap,
  },
  {
    id: 'siren',
    label: 'Sirena DJ',
    hint: 'Airhorn club',
    mode: 'trigger',
    accent: 'amber',
    icon: Megaphone,
  },
];

const XY_PAD_MODES: Array<{
  id: XyPadMode;
  label: string;
  xAxis: string;
  yAxis: string;
  readout: (x: number, y: number) => string;
}> = [
  {
    id: 'filter_echo',
    label: 'Filtro + Eco',
    xAxis: 'Graves ↔ Agudos',
    yAxis: 'Resonancia / Eco',
    readout: (x, y) => `F:${Math.round(x * 100)} · E:${Math.round(y * 100)}`,
  },
  {
    id: 'beat_repeat',
    label: 'Beat Repeat',
    xAxis: '1 → 1/16 Beat',
    yAxis: 'Tensión Filtro',
    readout: (x, y) => {
      const div = x < 0.2 ? '1' : x < 0.4 ? '1/2' : x < 0.6 ? '1/4' : x < 0.8 ? '1/8' : '1/16';
      return `${div} Beat · T:${Math.round(y * 100)}`;
    },
  },
  {
    id: 'trance_gate',
    label: 'Trance Gate',
    xAxis: '1/4 → 1/16 Corte',
    yAxis: 'Profundidad Gate',
    readout: (x, y) => {
      const rate = x < 0.33 ? '1/4' : x < 0.66 ? '1/8' : '1/16';
      return `Gate ${rate} · ${Math.round(y * 100)}%`;
    },
  },
  {
    id: 'dub_pitch',
    label: 'Dub & Pitch',
    xAxis: 'Pitch -15% ↔ +15%',
    yAxis: 'Eco Dub',
    readout: (x, y) => {
      const pct = Math.round((x - 0.5) * 30);
      return `${pct >= 0 ? `+${pct}%` : `${pct}%`} · Dub:${Math.round(y * 100)}`;
    },
  },
];

export function FxPadDeck({
  activeFx,
  xyPad,
  xyPadMode,
  liveDeckAudioActive = false,
  scratchWaxPreset,
  onChangeScratchWaxPreset,
  onEnableLiveDeckAudio,
  onChangeXyPadMode,
  onTriggerFx,
  onHoldFxStart,
  onHoldFxEnd,
  onXyPadChange,
}: FxPadDeckProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const currentXyMeta = XY_PAD_MODES.find((m) => m.id === xyPadMode) ?? XY_PAD_MODES[0];

  const computePadCoords = (clientX: number, clientY: number) => {
    if (!padRef.current) return { x: 0.5, y: 0.5 };
    const rect = padRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = computePadCoords(e.clientX, e.clientY);
    onXyPadChange({ active: true, x, y, mode: xyPadMode });
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!xyPad.active) return;
    const { x, y } = computePadCoords(e.clientX, e.clientY);
    onXyPadChange({ active: true, x, y, mode: xyPadMode });
  };

  const handlePadPointerUp = () => {
    if (!xyPad.active) return;
    onXyPadChange({ active: false, x: xyPad.x, y: xyPad.y, mode: xyPadMode });
  };

  return (
    <section
      aria-label="Estación de efectos DJ y Pad XY en vivo"
      className="bg-[#131722] border border-slate-800/90 rounded-xl p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-slate-100 whitespace-nowrap">
            Efectos DJ y Pad XY en Vivo
          </h2>
          <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
          <span className="text-xs text-slate-400 hidden sm:inline truncate">
            Audio DSP ligero (0% GPU) sincronizado al BPM del plato
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onEnableLiveDeckAudio && (
            <button
              type="button"
              data-testid="enable-real-deck-audio"
              onClick={onEnableLiveDeckAudio}
              title={
                liveDeckAudioActive
                  ? 'Audio real del plato capturado: Scratch, Beat Repeat, Backspin y Freno usan el sonido real de la canción'
                  : 'Activar captura del audio del video para hacer Scratch, Beat Repeat y Freno con el sonido real del plato'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                liveDeckAudioActive
                  ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-300'
                  : 'bg-[#0B0E16] hover:bg-slate-800/90 border-sky-500/40 text-sky-300'
              }`}
            >
              {liveDeckAudioActive ? (
                <AudioWaveform className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {liveDeckAudioActive ? 'Audio Real del Plato · ON' : 'Usar Audio Real del Plato'}
              </span>
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400 font-medium whitespace-nowrap">
              {liveDeckAudioActive ? 'Respaldo:' : 'Vinilo:'}
            </span>
            <div
              role="group"
              aria-label="Sonido de vinilo de respaldo para scratch"
              className="inline-flex items-center rounded-lg bg-[#0B0E16] border border-slate-800 p-0.5"
            >
              {SCRATCH_WAX_PRESETS.map((preset) => {
                const selected = scratchWaxPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`wax-preset-${preset.id}`}
                    aria-pressed={selected}
                    title={preset.description}
                    onClick={() => onChangeScratchWaxPreset(preset.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* 12 Zero-GPU Instant & Hold Performance FX Pads */}
        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
          {FX_PADS.map((pad) => {
            const Icon = pad.icon;
            const isActive = activeFx === pad.id;
            const activeClass =
              pad.accent === 'amber'
                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20'
                : pad.accent === 'emerald'
                  ? 'bg-emerald-400 text-slate-950 border-emerald-300 shadow-lg shadow-emerald-500/20'
                  : pad.accent === 'rose'
                    ? 'bg-rose-400 text-slate-950 border-rose-300 shadow-lg shadow-rose-500/20'
                    : 'bg-sky-400 text-slate-950 border-sky-300 shadow-lg shadow-sky-500/20';

            const idleIconClass =
              pad.accent === 'amber'
                ? 'text-amber-400'
                : pad.accent === 'emerald'
                  ? 'text-emerald-400'
                  : pad.accent === 'rose'
                    ? 'text-rose-400'
                    : 'text-sky-400';

            return (
              <button
                key={pad.id}
                type="button"
                data-testid={`fx-pad-${pad.id}`}
                aria-pressed={isActive}
                onClick={() => {
                  if (pad.mode === 'trigger') {
                    onTriggerFx(pad.id);
                  }
                }}
                onPointerDown={() => {
                  if (pad.mode === 'hold') {
                    onHoldFxStart(pad.id);
                  }
                }}
                onPointerUp={() => {
                  if (pad.mode === 'hold') {
                    onHoldFxEnd(pad.id);
                  }
                }}
                onPointerLeave={() => {
                  if (pad.mode === 'hold' && isActive) {
                    onHoldFxEnd(pad.id);
                  }
                }}
                onKeyDown={(e) => {
                  if (pad.mode === 'hold' && (e.key === ' ' || e.key === 'Enter')) {
                    e.preventDefault();
                    onHoldFxStart(pad.id);
                  }
                }}
                onKeyUp={(e) => {
                  if (pad.mode === 'hold' && (e.key === ' ' || e.key === 'Enter')) {
                    e.preventDefault();
                    onHoldFxEnd(pad.id);
                  }
                }}
                className={`flex flex-col items-start justify-between gap-1.5 p-2.5 min-h-[64px] rounded-lg border text-left transition-all select-none ${
                  isActive
                    ? activeClass
                    : 'bg-[#181E2C] hover:bg-[#20283A] border-slate-700/80 text-slate-100'
                }`}
              >
                <div className="flex items-center justify-between w-full gap-1.5">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-950' : idleIconClass}`}
                    aria-hidden="true"
                  />
                  <span
                    className={`text-[10px] font-medium truncate ${
                      isActive ? 'text-slate-900/80' : 'text-slate-400'
                    }`}
                  >
                    {pad.hint}
                  </span>
                </div>
                <span className="font-display text-xs font-semibold leading-tight truncate w-full">
                  {pad.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Interactive 4-Mode Zero-GPU Live XY Super-FX Pad */}
        <div className="lg:col-span-4 flex flex-col gap-2">
          <div
            role="tablist"
            aria-label="Modo del Pad XY en vivo"
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0E16] border border-slate-800/90"
          >
            {XY_PAD_MODES.map((m) => {
              const selected = xyPadMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`xy-mode-${m.id}`}
                  onClick={() => onChangeXyPadMode(m.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap truncate ${
                    selected
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div
            ref={padRef}
            data-testid="xy-fx-pad"
            data-active={xyPad.active ? 'true' : 'false'}
            data-mode={xyPadMode}
            role="application"
            tabIndex={0}
            aria-label={`Pad XY en modo ${currentXyMeta.label} — arrastra para modular en tiempo real`}
            onPointerDown={handlePadPointerDown}
            onPointerMove={handlePadPointerMove}
            onPointerUp={handlePadPointerUp}
            onPointerCancel={handlePadPointerUp}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onXyPadChange({ active: !xyPad.active, x: 0.65, y: 0.7, mode: xyPadMode });
              }
            }}
            className={`relative flex-1 min-h-[144px] rounded-lg border overflow-hidden cursor-crosshair select-none touch-none transition-colors ${
              xyPad.active
                ? 'border-amber-400/80 bg-[#0D121D]'
                : 'border-slate-700/90 bg-[#0B0E16] hover:border-slate-600'
            }`}
          >
            {/* Subtle hardware coordinate grid */}
            <div
              className="absolute inset-0 opacity-25 pointer-events-none"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #334155 1px, transparent 1px), linear-gradient(to bottom, #334155 1px, transparent 1px)',
                backgroundSize: '25% 25%',
              }}
              aria-hidden="true"
            />

            {/* Reactive radial glow under finger/cursor */}
            <div
              className="absolute inset-0 pointer-events-none transition-opacity duration-150"
              style={{
                opacity: xyPad.active ? 1 : 0,
                background:
                  xyPadMode === 'beat_repeat'
                    ? `radial-gradient(circle at ${Math.round(xyPad.x * 100)}% ${Math.round((1 - xyPad.y) * 100)}%, rgba(251, 146, 60, 0.36), rgba(245, 158, 11, 0.14) 45%, transparent 72%)`
                    : xyPadMode === 'trance_gate'
                      ? `radial-gradient(circle at ${Math.round(xyPad.x * 100)}% ${Math.round((1 - xyPad.y) * 100)}%, rgba(52, 211, 153, 0.34), rgba(56, 189, 248, 0.14) 45%, transparent 72%)`
                      : `radial-gradient(circle at ${Math.round(xyPad.x * 100)}% ${Math.round((1 - xyPad.y) * 100)}%, rgba(245, 158, 11, 0.32), rgba(56, 189, 248, 0.16) 45%, transparent 72%)`,
              }}
              aria-hidden="true"
            />

            {/* Crosshair lines */}
            {xyPad.active && (
              <>
                <div
                  className="absolute top-0 bottom-0 w-px bg-amber-400/50 pointer-events-none"
                  style={{ left: `${xyPad.x * 100}%` }}
                  aria-hidden="true"
                />
                <div
                  className="absolute left-0 right-0 h-px bg-sky-400/50 pointer-events-none"
                  style={{ top: `${(1 - xyPad.y) * 100}%` }}
                  aria-hidden="true"
                />
              </>
            )}

            {/* Interactive Puck */}
            <div
              className={`absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full border-2 pointer-events-none transition-transform duration-75 ${
                xyPad.active
                  ? 'bg-amber-400 border-white scale-110 shadow-lg shadow-amber-400/50'
                  : 'bg-slate-700/80 border-slate-400/70 scale-90'
              }`}
              style={{
                left: `${xyPad.x * 100}%`,
                top: `${(1 - xyPad.y) * 100}%`,
              }}
              aria-hidden="true"
            />

            {/* Corner labels */}
            <div className="absolute top-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] pointer-events-none gap-2">
              <span className="font-display font-semibold text-slate-200 truncate">
                {currentXyMeta.label}
              </span>
              <span className="font-mono-tabular text-slate-300 whitespace-nowrap">
                {xyPad.active
                  ? currentXyMeta.readout(xyPad.x, xyPad.y)
                  : 'Arrastra aquí'}
              </span>
            </div>

            <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px] text-slate-400 pointer-events-none gap-2">
              <span className="truncate">{currentXyMeta.xAxis}</span>
              <span className="truncate">{currentXyMeta.yAxis}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
