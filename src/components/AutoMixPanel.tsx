import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Disc3,
  FastForward,
  Flame,
  Gauge,
  History,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  UserRound,
  Wand2,
  Waves,
  X,
} from 'lucide-react';
import type {
  AutoMixConfig,
  AutoMixLiveStatus,
  AutoMixPresetId,
  AutoMixSource,
  CustomRadioMode,
  DeckId,
  EnergyCurveMode,
  MusicStyle,
  SavedCustomAutoList,
  Track,
} from '../types/dj';
import { MUSIC_STYLES } from '../data/catalog';
import {
  AUTOMIX_PRESET_LIST,
  AUTOMIX_PRESETS,
  BPM_RANGE_PRESETS,
  CROWD_QUICK_STYLES,
  analyzeAudienceVibeProfile,
  formatTimecode,
  groupSimilarTracksByStyleAndBpm,
  orderAutoListForDisplay,
  type RockolaRequestEntry,
} from '../lib/mixtube';
import { ArtworkImage } from './ArtworkImage';

export type AutoMixBooleanKey =
  | 'avoidEndScreens'
  | 'noRepeatSession'
  | 'autoBpmSync'
  | 'smartIntroSkip'
  | 'autoBassSwap'
  | 'autoTransitionFx'
  | 'autoRotateVideoMode'
  | 'smartBpmOrder';

interface AutoMixPanelProps {
  config: AutoMixConfig;
  liveStatus: AutoMixLiveStatus;
  activeTrackLabel: string | null;
  activeListTitle: string;
  activeTracks: Track[];
  activeVideoIdA?: string;
  activeVideoIdB?: string;
  sessionPlayedIds: string[];
  queueCount: number;
  customPoolCount: number;
  customRadioStatus: string | null;
  customRadioIsWarning?: boolean;
  savedAutoLists: SavedCustomAutoList[];
  sessionPlayedCount: number;
  unplayedInStyleCount: number;
  nextTrackPreview: Track | null;
  isTransitioning: boolean;
  isLoadingStyle: boolean;
  isLoadingCustomRadio: boolean;
  canLoadMoreTracks: boolean;
  onToggleEnabled: () => void;
  onSelectPreset: (preset: AutoMixPresetId) => void;
  onChangeEnergyCurve: (energy: EnergyCurveMode) => void;
  onToggleOption: (key: AutoMixBooleanKey) => void;
  onResetSessionHistory: () => void;
  onChangeSource: (source: AutoMixSource) => void;
  onChangeStyle: (style: MusicStyle) => void;
  onGenerateCustomRadio: (seed: string, mode: CustomRadioMode) => void;
  onRadioFromActiveTrack: () => void;
  onApplyBpmRange: (minBpm: number, maxBpm: number) => void;
  onSaveCustomAutoList: (seed: string, mode: CustomRadioMode) => void;
  onRemoveSavedAutoList: (id: string) => void;
  onSendAutoListToQueue: () => void;
  onChangeTriggerBeforeEnd: (sec: number) => void;
  onMixNextNow: () => void;
  onLoadDeck: (deck: DeckId, track: Track) => void;
  onRemoveTrackFromActiveList: (videoId: string) => void;
  onLoadMoreTracks: () => void;
  /** Cola Rockola enviada por el público en estricto orden FIFO */
  rockolaQueue?: RockolaRequestEntry[];
  /** Historial de canciones enviadas por el público en la sesión */
  rockolaHistory?: RockolaRequestEntry[];
  /** Pool de canciones similares basadas en lo enviado por el público */
  rockolaSimilarPool?: Track[];
  isLoadingRockolaSimilar?: boolean;
  onRefreshRockolaSimilar?: () => void;
  onRemoveRockolaRequest?: (requestId: string) => void;
  onOpenAudienceQrModal?: () => void;
}

const ENERGY_OPTIONS: Array<{ id: EnergyCurveMode; label: string }> = [
  { id: 'balanced', label: 'Equilibrada' },
  { id: 'build_up', label: 'Subir fiesta ↑' },
  { id: 'peak', label: 'Máxima energía' },
  { id: 'chill', label: 'Chill / Lounge' },
];

const RADIO_MODE_OPTIONS: Array<{
  id: CustomRadioMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'style',
    label: 'Estilo / Ambiente',
    desc: 'Cualquier género, época o ambiente (ej. K-Pop, Salsa, Cumbia, 80s, Jazz)',
  },
  {
    id: 'artist',
    label: 'Mismo Artista',
    desc: 'Reproduce canciones del mismo autor/banda sin bloquear repeticiones de artista',
  },
  {
    id: 'similar',
    label: 'Artista + Similares',
    desc: 'Crea una radio variada alrededor de un artista y músicos del mismo estilo',
  },
];

const DJ_AUTOMATION_CONTROLS: Array<{
  key: AutoMixBooleanKey;
  label: string;
  title: string;
  icon: typeof ShieldCheck;
}> = [
  {
    key: 'noRepeatSession',
    label: 'Sin repetir (Evento)',
    title:
      'Bloquea todas las canciones ya reproducidas durante el evento y evita repetir el mismo artista de seguido',
    icon: History,
  },
  {
    key: 'avoidEndScreens',
    label: 'Anti-videos finales',
    title:
      'Termina cada mezcla antes de los últimos 22s y oculta tarjetas sugeridas de YouTube al final del video',
    icon: ShieldCheck,
  },
  {
    key: 'autoBpmSync',
    label: 'Auto-Sync BPM',
    title:
      'Iguala el tempo del tema entrante automáticamente y luego regresa suavemente a velocidad natural (100%)',
    icon: Gauge,
  },
  {
    key: 'autoBassSwap',
    label: 'Auto Bass-Swap',
    title:
      'Intercambia los graves (EQ Low) en el centro del crossfade para evitar choque de bombos como un DJ profesional',
    icon: Sliders,
  },
  {
    key: 'smartIntroSkip',
    label: 'Saltar intros',
    title:
      'Adelanta automáticamente los primeros segundos de silencio o logos de videoclips para entrar con ritmo',
    icon: SkipForward,
  },
  {
    key: 'autoTransitionFx',
    label: 'Puente FX suave',
    title:
      'Añade un barrido de filtro aéreo ligero con Web Audio (sin consumo de GPU) para unir las canciones',
    icon: Waves,
  },
  {
    key: 'smartBpmOrder',
    label: 'Armonía y BPM',
    title:
      'Elige el siguiente tema combinando compatibilidad armónica (Camelot) y cercanía de BPM según la energía del evento',
    icon: Sparkles,
  },
  {
    key: 'autoRotateVideoMode',
    label: 'Rotar video (Auto)',
    title:
      'Opcional (apagado por defecto): alterna automáticamente entre Disolver, Zoom y Cortinilla. Apágalo para respetar siempre tu transición elegida',
    icon: Wand2,
  },
];

export function AutoMixPanel({
  config,
  liveStatus,
  activeTrackLabel,
  activeListTitle,
  activeTracks,
  activeVideoIdA,
  activeVideoIdB,
  sessionPlayedIds,
  queueCount,
  customPoolCount,
  customRadioStatus,
  customRadioIsWarning = false,
  savedAutoLists,
  sessionPlayedCount,
  unplayedInStyleCount,
  nextTrackPreview,
  isTransitioning,
  isLoadingStyle,
  isLoadingCustomRadio,
  canLoadMoreTracks,
  onToggleEnabled,
  onSelectPreset,
  onChangeEnergyCurve,
  onToggleOption,
  onResetSessionHistory,
  onChangeSource,
  onChangeStyle,
  onGenerateCustomRadio,
  onRadioFromActiveTrack,
  onApplyBpmRange,
  onSaveCustomAutoList,
  onRemoveSavedAutoList,
  onSendAutoListToQueue,
  onChangeTriggerBeforeEnd,
  onMixNextNow,
  onLoadDeck,
  onRemoveTrackFromActiveList,
  onLoadMoreTracks,
  rockolaQueue = [],
  rockolaHistory = [],
  rockolaSimilarPool = [],
  isLoadingRockolaSimilar = false,
  onRefreshRockolaSimilar,
  onRemoveRockolaRequest,
  onOpenAudienceQrModal,
}: AutoMixPanelProps) {
  const [seedInput, setSeedInput] = useState(config.customRadioSeed);
  const [draftMode, setDraftMode] = useState<CustomRadioMode>(config.customRadioMode);
  const [draftBpmMin, setDraftBpmMin] = useState(config.bpmMin);
  const [draftBpmMax, setDraftBpmMax] = useState(config.bpmMax);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setSeedInput(config.customRadioSeed);
  }, [config.customRadioSeed]);

  useEffect(() => {
    setDraftMode(config.customRadioMode);
  }, [config.customRadioMode]);

  useEffect(() => {
    setDraftBpmMin(config.bpmMin);
    setDraftBpmMax(config.bpmMax);
  }, [config.bpmMin, config.bpmMax]);

  const activePreset = AUTOMIX_PRESETS[config.preset];
  const activeEnergyLabel =
    ENERGY_OPTIONS.find((opt) => opt.id === config.energyCurve)?.label ?? 'Equilibrada';
  const activeAssistantsCount = DJ_AUTOMATION_CONTROLS.filter((ctrl) => config[ctrl.key]).length;

  const isPreCued =
    liveStatus.phase === 'precued' &&
    Boolean(liveStatus.preCuedVideoId) &&
    nextTrackPreview?.videoId === liveStatus.preCuedVideoId;

  const isFetchingTracks = isLoadingCustomRadio || isLoadingStyle || isLoadingRockolaSimilar;

  const audienceVibeProfile = useMemo(
    () => analyzeAudienceVibeProfile(rockolaHistory),
    [rockolaHistory],
  );

  const rockolaSimilarClusters = useMemo(
    () => groupSimilarTracksByStyleAndBpm(rockolaSimilarPool, audienceVibeProfile),
    [rockolaSimilarPool, audienceVibeProfile],
  );

  const displayItems = useMemo(
    () =>
      orderAutoListForDisplay({
        tracks: activeTracks,
        nextVideoId: nextTrackPreview?.videoId ?? null,
        activeVideoIdA,
        activeVideoIdB,
        playedIds: sessionPlayedIds,
      }),
    [activeTracks, nextTrackPreview, activeVideoIdA, activeVideoIdB, sessionPlayedIds],
  );

  const handleSubmitCustomRadio = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = seedInput.trim();
    if (!cleaned) return;
    onGenerateCustomRadio(cleaned, draftMode);
  };

  const handleSubmitBpmRange = (e: FormEvent) => {
    e.preventDefault();
    const min = Math.max(60, Math.min(190, Math.round(draftBpmMin)));
    const max = Math.max(min, Math.min(200, Math.round(draftBpmMax)));
    onApplyBpmRange(min, max);
  };

  const handleRetryCustomRadio = () => {
    const cleaned = (seedInput || config.customRadioSeed).trim();
    if (config.source === 'bpm_range') {
      onApplyBpmRange(config.bpmMin, config.bpmMax);
    } else if (cleaned) {
      onGenerateCustomRadio(cleaned, draftMode);
    }
  };

  return (
    <section
      id="automix-panel"
      aria-label="Control de Modo Automático AutoMix"
      className="bg-[#131722] border border-slate-800/90 rounded-xl p-4 flex flex-col gap-4"
    >
      {/* CABECERA PRINCIPAL: Switch Maestro + Estado en vivo + Mezclar ahora */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleEnabled}
            aria-pressed={config.enabled}
            className={`inline-flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 min-h-[42px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start ${
              config.enabled
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                : 'bg-[#1D2434] text-slate-100 border border-slate-700 hover:bg-[#262F44]'
            }`}
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>{config.enabled ? 'AutoMix: Encendido' : 'Activar AutoMix'}</span>
          </button>

          <div className="text-xs text-slate-400 leading-snug min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <p className="text-slate-100 font-semibold">{activeListTitle}</p>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="automix-live-status"
                className={`font-mono-tabular ${
                  liveStatus.phase === 'mixing'
                    ? 'text-amber-300 font-semibold'
                    : liveStatus.phase === 'precued'
                      ? 'text-emerald-300 font-medium'
                      : 'text-slate-300'
                }`}
              >
                {liveStatus.stepLabel}
                {liveStatus.secondsUntilMix !== null && liveStatus.phase !== 'mixing'
                  ? ` · Mezcla en ${formatTimecode(liveStatus.secondsUntilMix)}`
                  : ''}
              </span>
            </div>

            {nextTrackPreview ? (
              <p className="truncate mt-0.5" data-testid="automix-next-preview">
                <span className="text-emerald-300 font-semibold">Siguiente: </span>
                <span className="text-slate-100 font-medium">{nextTrackPreview.title}</span>
                <span aria-hidden="true"> · </span>
                <span>{nextTrackPreview.artist}</span>
                <span className="ml-1.5 font-mono-tabular text-[11px] text-slate-500">
                  {nextTrackPreview.bpm} BPM
                </span>
              </p>
            ) : (
              <p className="truncate mt-0.5 text-slate-400">
                Elige un estilo o escribe cualquier género abajo para generar tu lista automática.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onMixNextNow}
          disabled={isTransitioning}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[#1C2333] hover:bg-[#263046] disabled:opacity-50 border border-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isTransitioning ? 'Mezclando...' : 'Mezclar siguiente ahora'}</span>
        </button>
      </div>

      {/* Barra de progreso en vivo durante crossfade */}
      {liveStatus.phase === 'mixing' && (
        <div
          className="w-full h-1.5 rounded-full bg-slate-800/90 overflow-hidden"
          role="progressbar"
          aria-label="Progreso de transición AutoMix"
          aria-valuenow={Math.round(liveStatus.transitionProgress * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full bg-gradient-to-r from-amber-400 to-sky-400 transition-[width] duration-150"
            style={{ width: `${Math.round(liveStatus.transitionProgress * 100)}%` }}
          />
        </div>
      )}

      {/* PASO 1: ¿QUÉ MÚSICA SUENA? */}
      <div className="flex flex-col gap-3 pt-3 border-t border-slate-800/80 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              1. ¿Qué música suena?
            </span>
            <div
              role="group"
              aria-label="Origen de canciones para AutoMix"
              className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0D12] border border-slate-800"
            >
              <button
                type="button"
                data-testid="automix-source-custom"
                onClick={() => onChangeSource('custom_radio')}
                aria-pressed={config.source === 'custom_radio'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  config.source === 'custom_radio'
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>AutoLista Libre</span>
              </button>

              <button
                type="button"
                data-testid="automix-source-bpm"
                onClick={() => onChangeSource('bpm_range')}
                aria-pressed={config.source === 'bpm_range'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  config.source === 'bpm_range'
                    ? 'bg-sky-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Por Ritmo (BPM)</span>
              </button>

              <button
                type="button"
                data-testid="automix-source-style"
                onClick={() => onChangeSource('style')}
                aria-pressed={config.source === 'style'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  config.source === 'style'
                    ? 'bg-slate-200 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Estilos Rápidos</span>
              </button>

              <button
                type="button"
                data-testid="automix-source-playlist"
                onClick={() => onChangeSource('playlist')}
                aria-pressed={config.source === 'playlist'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  config.source === 'playlist'
                    ? 'bg-slate-200 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mi Cola ({queueCount})</span>
              </button>

              <button
                type="button"
                data-testid="automix-source-rockola"
                onClick={() => onChangeSource('rockola')}
                aria-pressed={config.source === 'rockola'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  config.source === 'rockola'
                    ? 'bg-emerald-400 text-slate-950 font-semibold'
                    : 'text-emerald-300/90 hover:text-emerald-200'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Rockola Público ({rockolaQueue.length})</span>
              </button>
            </div>
          </div>

          <span
            data-testid="session-history-counter"
            className="text-[11px] font-mono-tabular text-slate-400 whitespace-nowrap"
          >
            {unplayedInStyleCount} por sonar · {sessionPlayedCount} sonadas
          </span>
        </div>

        {/* Sub-panel 1: AutoLista Libre */}
        {config.source === 'custom_radio' && (
          <div
            data-testid="custom-radio-builder"
            className="rounded-xl bg-[#0B0D12] border border-amber-400/25 p-3 flex flex-col gap-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Criterio de AutoLista Libre"
                className="flex flex-wrap items-center gap-1"
              >
                {RADIO_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`custom-mode-${opt.id}`}
                    onClick={() => {
                      setDraftMode(opt.id);
                      if (seedInput.trim()) {
                        onGenerateCustomRadio(seedInput.trim(), opt.id);
                      }
                    }}
                    aria-pressed={draftMode === opt.id}
                    title={opt.desc}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                      draftMode === opt.id
                        ? 'bg-amber-400/20 border-amber-400/70 text-amber-200'
                        : 'bg-[#131722] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.id === 'artist' ? (
                      <UserRound className="w-3 h-3" aria-hidden="true" />
                    ) : opt.id === 'similar' ? (
                      <Disc3 className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Radio className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>

              {activeTrackLabel && (
                <button
                  type="button"
                  data-testid="radio-from-active-track"
                  onClick={onRadioFromActiveTrack}
                  disabled={isLoadingCustomRadio}
                  title={`Generar AutoLista automática similar a ${activeTrackLabel}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202E] hover:bg-[#242C3F] border border-slate-700 text-[11px] font-semibold text-sky-300 transition-colors whitespace-nowrap"
                >
                  <Disc3 className="w-3 h-3" aria-hidden="true" />
                  <span>Radio de esta canción</span>
                </button>
              )}
            </div>

            {/* Buscador libre + Generar + Guardar */}
            <form onSubmit={handleSubmitCustomRadio} className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[210px]">
                <Search
                  className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  data-testid="custom-radio-input"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value)}
                  placeholder={
                    draftMode === 'artist'
                      ? 'Escribe un artista (ej. Luis Miguel, Bad Bunny, BTS...)'
                      : draftMode === 'similar'
                        ? 'Artista base para radio similar (ej. Daft Punk, Karol G, TWICE...)'
                        : 'Escribe cualquier estilo o ambiente (ej. K-Pop, Salsa, Cumbia 90s, Jazz...)'
                  }
                  aria-label="Estilo, artista o ambiente para AutoLista automática"
                  className="w-full bg-[#131722] border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <button
                type="submit"
                data-testid="custom-radio-submit"
                disabled={isLoadingCustomRadio || !seedInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
              >
                {isLoadingCustomRadio ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{isLoadingCustomRadio ? 'Buscando...' : 'Generar AutoLista'}</span>
              </button>

              <button
                type="button"
                data-testid="save-custom-autolist"
                disabled={!seedInput.trim()}
                onClick={() => onSaveCustomAutoList(seedInput.trim(), draftMode)}
                title="Guardar esta AutoLista para reutilizarla en futuros eventos"
                className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[36px] rounded-lg bg-[#131722] hover:bg-[#1C2333] disabled:opacity-40 border border-slate-700 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span className="hidden sm:inline">Guardar</span>
              </button>
            </form>

            {/* Públicos populares en 1 toque */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-0.5 whitespace-nowrap">
                Estilos rápidos:
              </span>
              {CROWD_QUICK_STYLES.map((chip) => {
                const isSelected =
                  config.customRadioSeed.toLowerCase() === chip.seed.toLowerCase();
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setSeedInput(chip.seed);
                      setDraftMode(chip.mode);
                      onGenerateCustomRadio(chip.seed, chip.mode);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-amber-400/20 border-amber-400/70 text-amber-200 font-semibold'
                        : 'bg-[#131722] border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {/* AutoListas guardadas por el DJ */}
            {savedAutoLists.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-800/80">
                <span className="text-[11px] text-amber-300/90 font-medium mr-0.5 whitespace-nowrap">
                  Tus AutoListas:
                </span>
                {savedAutoLists.map((item) => (
                  <div
                    key={item.id}
                    className="inline-flex items-center rounded-md bg-[#1A202E] border border-amber-400/30 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSeedInput(item.seed);
                        setDraftMode(item.mode);
                        onGenerateCustomRadio(item.seed, item.mode);
                      }}
                      className="px-2 py-0.5 text-[11px] text-slate-100 hover:text-amber-300 transition-colors whitespace-nowrap"
                    >
                      {item.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedAutoList(item.id)}
                      aria-label={`Eliminar AutoLista ${item.label}`}
                      className="px-1 py-0.5 text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Estado honesto (Verde éxito / Ámbar advertencia con reintento) */}
            {customRadioStatus && (
              <div
                data-testid="custom-radio-status"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                  customRadioIsWarning
                    ? 'bg-amber-500/10 border border-amber-400/35 text-amber-200'
                    : 'bg-emerald-500/10 border border-emerald-400/25 text-emerald-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {customRadioIsWarning && (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{customRadioStatus}</span>
                </span>
                {customRadioIsWarning && (
                  <button
                    type="button"
                    onClick={handleRetryCustomRadio}
                    disabled={isLoadingCustomRadio}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-semibold hover:bg-amber-300 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Reintentar</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Sub-panel 2: Por Ritmo (BPM) */}
        {config.source === 'bpm_range' && (
          <div
            data-testid="bpm-range-builder"
            className="rounded-xl bg-[#0B0D12] border border-sky-400/25 p-3 flex flex-col gap-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap">
                Ritmos rápidos:
              </span>
              {BPM_RANGE_PRESETS.map((preset) => {
                const selected = config.bpmMin === preset.min && config.bpmMax === preset.max;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`bpm-preset-${preset.id}`}
                    onClick={() => {
                      setDraftBpmMin(preset.min);
                      setDraftBpmMax(preset.max);
                      onApplyBpmRange(preset.min, preset.max);
                    }}
                    aria-pressed={selected}
                    className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-sky-400/20 border-sky-400/70 text-sky-200 font-semibold'
                        : 'bg-[#131722] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span className="ml-1.5 font-mono-tabular opacity-75">
                      {preset.min}–{preset.max}
                    </span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleSubmitBpmRange}
              className="flex flex-wrap items-center gap-2.5 text-xs"
            >
              <label className="inline-flex items-center gap-1.5 text-slate-400">
                <span>BPM Mín:</span>
                <input
                  type="number"
                  min={60}
                  max={190}
                  value={draftBpmMin}
                  onChange={(e) => setDraftBpmMin(Number(e.target.value))}
                  className="w-16 bg-[#131722] border border-slate-700 rounded-md px-2 py-1 font-mono-tabular text-slate-100 focus:outline-none focus:border-sky-400"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-400">
                <span>BPM Máx:</span>
                <input
                  type="number"
                  min={65}
                  max={200}
                  value={draftBpmMax}
                  onChange={(e) => setDraftBpmMax(Number(e.target.value))}
                  className="w-16 bg-[#131722] border border-slate-700 rounded-md px-2 py-1 font-mono-tabular text-slate-100 focus:outline-none focus:border-sky-400"
                />
              </label>
              <button
                type="submit"
                disabled={isLoadingCustomRadio}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isLoadingCustomRadio ? 'Buscando...' : 'Aplicar rango BPM'}</span>
              </button>
              {customRadioStatus && (
                <span
                  className={`text-[11px] font-medium ${
                    customRadioIsWarning ? 'text-amber-300' : 'text-sky-300/90'
                  }`}
                >
                  {customRadioStatus}
                </span>
              )}
            </form>
          </div>
        )}

        {/* Sub-panel 3: Estilos Rápidos (Chips visuales en lugar de select escondido) */}
        {config.source === 'style' && (
          <div className="rounded-xl bg-[#0B0D12] border border-slate-800 p-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap">
              Elige estilo:
            </span>
            {MUSIC_STYLES.map((s) => {
              const selected = config.style === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeStyle(s)}
                  aria-pressed={selected}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-slate-200 border-slate-200 text-slate-950 font-semibold'
                      : 'bg-[#131722] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>
        )}
        {/* Sub-panel 4: Rockola Público (FIFO + Similares separados por estilo y BPM) */}
        {config.source === 'rockola' && (
          <div
            data-testid="rockola-automix-panel"
            className="rounded-xl bg-[#0B0D12] border border-emerald-400/30 p-3.5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Modo Rockola con AutoMix</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {rockolaHistory.length > 0
                    ? `Ambiente del público (${rockolaHistory.length} pedidos): ${audienceVibeProfile.dominantStyles.join(' · ')} · ~${audienceVibeProfile.medianBpm} BPM (${audienceVibeProfile.bpmRange[0]}–${audienceVibeProfile.bpmRange[1]} BPM)`
                    : 'Mezcla los pedidos en estricto orden de llegada y luego continúa con canciones similares organizadas por estilo y BPM.'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenAudienceQrModal && (
                  <button
                    type="button"
                    onClick={onOpenAudienceQrModal}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-200 text-[11px] font-semibold transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>QR Público</span>
                  </button>
                )}
                {onRefreshRockolaSimilar && (
                  <button
                    type="button"
                    data-testid="refresh-rockola-similar-btn"
                    onClick={onRefreshRockolaSimilar}
                    disabled={isLoadingRockolaSimilar}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161D2C] hover:bg-[#1F293D] disabled:opacity-50 border border-slate-700 text-slate-200 text-[11px] font-medium transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingRockolaSimilar ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Actualizar similares</span>
                  </button>
                )}
              </div>
            </div>

            {/* A) Cola solicitada en orden FIFO */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold uppercase tracking-wider text-amber-300">
                  1. Pedidos del público (orden solicitado)
                </span>
                <span className="font-mono-tabular text-slate-400">
                  {rockolaQueue.length} en espera
                </span>
              </div>

              {rockolaQueue.length === 0 ? (
                <div className="rounded-lg bg-[#111622] border border-slate-800/80 px-3 py-2.5 text-[11px] text-slate-400">
                  No hay pedidos pendientes en fila. AutoMix usará las canciones similares organizadas por estilo y BPM de abajo hasta que llegue otro pedido.
                </div>
              ) : (
                <ol
                  data-testid="automix-rockola-fifo-list"
                  className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#111622] max-h-56 overflow-y-auto"
                >
                  {rockolaQueue.map((entry, idx) => {
                    const isNext = nextTrackPreview?.videoId === entry.track.videoId;
                    return (
                      <li
                        key={entry.id}
                        className={`px-3 py-2 flex items-center gap-2.5 ${
                          isNext ? 'bg-emerald-500/10' : ''
                        }`}
                      >
                        <span className="w-5 text-center font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
                          {idx + 1}.
                        </span>
                        <ArtworkImage
                          src={entry.track.thumbnail}
                          fallbackSrc={entry.track.fallbackArt}
                          alt={entry.track.title}
                          className="w-8 h-8 rounded object-cover shrink-0 border border-slate-800"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-semibold text-white truncate">
                              {entry.track.title}
                            </p>
                            {isNext && (
                              <span className="text-[10px] font-semibold text-emerald-300 shrink-0">
                                · Siguiente
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 truncate">
                            {entry.track.artist} · {entry.track.style} ·{' '}
                            <span className="font-mono-tabular">{entry.track.bpm} BPM</span>
                            {entry.requestedBy ? ` · ${entry.requestedBy}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onLoadDeck('A', entry.track)}
                            className="px-2 py-1 rounded bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-slate-950 text-[10px] font-bold transition-colors"
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadDeck('B', entry.track)}
                            className="px-2 py-1 rounded bg-sky-400/15 hover:bg-sky-400 text-sky-300 hover:text-slate-950 text-[10px] font-bold transition-colors"
                          >
                            B
                          </button>
                          {onRemoveRockolaRequest && (
                            <button
                              type="button"
                              onClick={() => onRemoveRockolaRequest(entry.id)}
                              aria-label={`Quitar pedido ${entry.track.title}`}
                              className="p-1 rounded text-slate-400 hover:text-rose-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* B) Continuación automática: Similares del conjunto enviado separadas por estilo y BPM */}
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold uppercase tracking-wider text-sky-300">
                  2. Continuación similar al público (separadas por estilo y BPM)
                </span>
                <span className="font-mono-tabular text-slate-400">
                  {rockolaSimilarPool.length} sugeridas
                </span>
              </div>

              {isLoadingRockolaSimilar && rockolaSimilarClusters.length === 0 ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" aria-hidden="true" />
                  <span>Analizando estilo y BPM del conjunto enviado para sugerir canciones similares...</span>
                </div>
              ) : rockolaSimilarClusters.length === 0 ? (
                <div className="rounded-lg bg-[#111622] border border-slate-800/80 px-3 py-2.5 text-[11px] text-slate-400">
                  Envía o recibe pedidos del público para generar recomendaciones similares agrupadas por estilo y BPM.
                </div>
              ) : (
                <div
                  data-testid="rockola-similar-clusters"
                  className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-0.5"
                >
                  {rockolaSimilarClusters.map((cluster) => (
                    <div
                      key={cluster.id}
                      data-testid="rockola-similar-cluster"
                      className="rounded-lg bg-[#111622] border border-slate-800/90 overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#161C2B] border-b border-slate-800/80 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-slate-100 truncate">
                            {cluster.style}
                          </p>
                          <p className="text-[10px] font-mono-tabular text-sky-300 truncate">
                            {cluster.bpmBandLabel}
                          </p>
                        </div>
                        <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                          {cluster.tracks.length} temas
                        </span>
                      </div>

                      <ul className="divide-y divide-slate-800/60">
                        {cluster.tracks.slice(0, 6).map((track) => {
                          const isNext =
                            rockolaQueue.length === 0 &&
                            nextTrackPreview?.videoId === track.videoId;
                          return (
                            <li
                              key={track.videoId}
                              className={`px-2.5 py-1.5 flex items-center gap-2 ${
                                isNext ? 'bg-emerald-500/10' : 'hover:bg-[#171E2E]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-medium text-slate-100 truncate">
                                  {track.title}
                                  {isNext && (
                                    <span className="ml-1.5 text-[10px] font-semibold text-emerald-300">
                                      · Siguiente
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate">
                                  {track.artist} ·{' '}
                                  <span className="font-mono-tabular">{track.bpm} BPM</span>
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onLoadDeck('A', track)}
                                  className="px-1.5 py-0.5 rounded bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-slate-950 text-[10px] font-bold"
                                >
                                  A
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onLoadDeck('B', track)}
                                  className="px-1.5 py-0.5 rounded bg-sky-400/15 hover:bg-sky-400 text-sky-300 hover:text-slate-950 text-[10px] font-bold"
                                >
                                  B
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PASO 2: LISTA DE CANCIONES ACTIVA (Oculta en modo Rockola porque ya tiene su vista agrupada por FIFO + Estilo/BPM) */}
      {config.source !== 'rockola' && (
      <div
        data-testid="automix-track-list"
        className="rounded-xl bg-[#0B0D12] border border-slate-800/90 overflow-hidden flex flex-col"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#10141F] border-b border-slate-800/90">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              2. Canciones que mezclará AutoMix
            </span>
            <span className="text-xs text-slate-300 font-medium truncate">
              · {activeListTitle} ({displayItems.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canLoadMoreTracks && (
              <button
                type="button"
                data-testid="automix-load-more"
                onClick={onLoadMoreTracks}
                disabled={isFetchingTracks}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202E] hover:bg-[#242C3F] disabled:opacity-50 border border-slate-700 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
              >
                {isFetchingTracks ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="w-3 h-3 text-amber-300" aria-hidden="true" />
                )}
                <span>Cargar más canciones</span>
              </button>
            )}

            {config.source !== 'playlist' && customPoolCount > 0 && (
              <button
                type="button"
                data-testid="send-autolist-to-queue"
                onClick={onSendAutoListToQueue}
                title="Copia esta lista a Mi Cola para editar el orden manualmente"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202E] hover:bg-[#242C3F] border border-slate-700 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
              >
                <ListPlus className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>Copiar a Mi Cola</span>
              </button>
            )}
          </div>
        </div>

        {isFetchingTracks && displayItems.length === 0 ? (
          <div className="flex items-center justify-center gap-2.5 py-10 px-4 text-xs text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" aria-hidden="true" />
            <span>Buscando canciones reales en YouTube para tu {activeListTitle}...</span>
          </div>
        ) : displayItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center text-xs text-slate-400">
            <Music className="w-6 h-6 text-slate-600" aria-hidden="true" />
            <p className="text-slate-200 font-medium">
              {config.source === 'playlist'
                ? 'Tu Cola manual está vacía'
                : 'Aún no hay canciones cargadas en esta lista'}
            </p>
            <p className="max-w-md text-[11px] text-slate-400">
              {config.source === 'playlist'
                ? 'Ve a "Música YouTube" para añadir canciones con el botón + Cola, o usa una AutoLista Libre.'
                : 'Toca cualquier estilo rápido (como K-Pop Hits, Salsa o Cumbia) o escribe un género/artista y pulsa "Generar AutoLista".'}
            </p>
          </div>
        ) : (
          <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-800/50">
            {displayItems.map(({ track, status }) => {
              const isNext = status === 'next';
              const isPlayed = status === 'played';
              return (
                <div
                  key={track.videoId}
                  data-testid="automix-track-row"
                  data-track-status={status}
                  className={`flex items-center gap-3 px-3 py-2 transition-colors ${
                    isNext
                      ? 'bg-emerald-500/8 hover:bg-emerald-500/12'
                      : isPlayed
                        ? 'opacity-55 hover:opacity-85 hover:bg-[#141926]'
                        : 'hover:bg-[#141926]'
                  }`}
                >
                  <div className="w-10 h-10 rounded-md overflow-hidden shrink-0 bg-slate-900 border border-slate-800">
                    <ArtworkImage
                      src={track.thumbnail}
                      fallbackSrc={track.fallbackArt}
                      alt={`Miniatura de ${track.title}`}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs sm:text-sm font-medium text-slate-100 truncate">
                        {track.title}
                      </p>

                      {isNext && (
                        <span
                          data-testid="automix-next-badge"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/45 text-[10px] font-semibold text-emerald-300 shrink-0 whitespace-nowrap"
                        >
                          {isPreCued && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                          {isPreCued ? 'Pre-cargada · Siguiente' : 'Siguiente'}
                        </span>
                      )}
                      {status === 'deckA' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/35 text-[10px] font-semibold text-amber-300 shrink-0 whitespace-nowrap">
                          En Plato A
                        </span>
                      )}
                      {status === 'deckB' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-400/15 border border-sky-400/35 text-[10px] font-semibold text-sky-300 shrink-0 whitespace-nowrap">
                          En Plato B
                        </span>
                      )}
                      {isPlayed && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-medium text-slate-400 shrink-0 whitespace-nowrap">
                          Ya sonó
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate mt-0.5">
                      <span className="truncate text-slate-300">{track.artist}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular shrink-0">{track.bpm} BPM</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular shrink-0">
                        {formatTimecode(track.durationSec)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLoadDeck('A', track)}
                      aria-label={`Cargar ${track.title} en Plato A`}
                      className="px-2 py-1.5 min-h-[32px] rounded-md bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-slate-950 border border-amber-400/30 text-[11px] font-semibold transition-colors whitespace-nowrap"
                    >
                      Cargar A
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadDeck('B', track)}
                      aria-label={`Cargar ${track.title} en Plato B`}
                      className="px-2 py-1.5 min-h-[32px] rounded-md bg-sky-400/15 hover:bg-sky-400 text-sky-300 hover:text-slate-950 border border-sky-400/30 text-[11px] font-semibold transition-colors whitespace-nowrap"
                    >
                      Cargar B
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTrackFromActiveList(track.videoId)}
                      aria-label={`Quitar ${track.title} de la lista`}
                      title="Quitar canción de esta lista"
                      className="p-1.5 min-h-[32px] rounded-md bg-slate-800/70 hover:bg-rose-950 text-slate-400 hover:text-rose-300 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* ZONA 3: AJUSTES AVANZADOS DJ (Colapsable por defecto para mantener la pantalla limpia) */}
      <div className="rounded-xl bg-[#0B0D12] border border-slate-800/80 overflow-hidden">
        <button
          type="button"
          data-testid="automix-advanced-toggle"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[#131824] transition-colors"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Settings2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-slate-200">Ajustes avanzados DJ</span>
            <span className="text-[11px] text-slate-400">
              · {activePreset.label} ({activePreset.transitionSeconds}s) · Energía:{' '}
              {activeEnergyLabel} · {activeAssistantsCount} asistentes activos
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
            <span>{showAdvanced ? 'Ocultar' : 'Personalizar'}</span>
            {showAdvanced ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {showAdvanced && (
          <div
            data-testid="automix-advanced-content"
            className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-800/80 flex flex-col gap-3 text-xs"
          >
            {/* Estilo de mezcla (4 presets) */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400 whitespace-nowrap">Estilo de mezcla:</span>
              <div
                role="group"
                aria-label="Estilos preconfigurados de AutoMix"
                className="flex flex-wrap items-center gap-1.5"
              >
                {AUTOMIX_PRESET_LIST.map((preset) => {
                  const selected = config.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectPreset(preset.id)}
                      aria-pressed={selected}
                      title={preset.shortDesc}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-amber-400/15 border-amber-400/70 text-amber-200'
                          : 'bg-[#131722] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      <span>{preset.label}</span>
                      <span className="ml-1.5 font-mono-tabular text-[11px] opacity-75">
                        {preset.transitionSeconds}s
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Energía + Mezclar al faltar + Reiniciar historial */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="automix-energy"
                    className="inline-flex items-center gap-1 text-slate-400 whitespace-nowrap"
                  >
                    <Flame className="w-3.5 h-3.5 text-amber-400/80" aria-hidden="true" />
                    <span>Energía:</span>
                  </label>
                  <select
                    id="automix-energy"
                    value={config.energyCurve}
                    onChange={(e) => onChangeEnergyCurve(e.target.value as EnergyCurveMode)}
                    className="bg-[#131722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  >
                    {ENERGY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="automix-trigger" className="text-slate-400 whitespace-nowrap">
                    Mezclar al faltar:
                  </label>
                  <select
                    id="automix-trigger"
                    value={config.triggerBeforeEndSec}
                    onChange={(e) => onChangeTriggerBeforeEnd(Number(e.target.value))}
                    className="bg-[#131722] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-400"
                  >
                    <option value={26}>26s</option>
                    <option value={32}>32s (Recomendado)</option>
                    <option value={34}>34s (Club)</option>
                    <option value={45}>45s (Ágil)</option>
                    <option value={60}>60s (Solo lo mejor)</option>
                  </select>
                </div>
              </div>

              {sessionPlayedCount > 0 && (
                <button
                  type="button"
                  onClick={onResetSessionHistory}
                  title="Limpiar historial de canciones reproducidas en este evento"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#131722] border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-[11px] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reiniciar historial ({sessionPlayedCount})</span>
                </button>
              )}
            </div>

            {/* Asistentes DJ */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/70">
              <span className="text-[11px] font-medium text-slate-500 mr-1 whitespace-nowrap">
                Asistentes DJ:
              </span>
              {DJ_AUTOMATION_CONTROLS.map((ctrl) => {
                const active = config[ctrl.key];
                const Icon = ctrl.icon;
                return (
                  <button
                    key={ctrl.key}
                    type="button"
                    onClick={() => onToggleOption(ctrl.key)}
                    aria-pressed={active}
                    title={ctrl.title}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1A2436] border-sky-500/50 text-sky-200'
                        : 'bg-[#131722] border-slate-800 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{ctrl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
