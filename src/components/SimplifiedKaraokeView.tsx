import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Cast,
  Check,
  Hand,
  HeartHandshake,
  Mic,
  Mic2,
  MicOff,
  Pause,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Trophy,
  Tv,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DeckState, Track } from '../types/dj';
import type { SingerQueueEntry } from '../lib/mixtube/singerQueue';
import {
  rankContestants,
  type TournamentState,
} from '../lib/mixtube/tournamentEngine';
import { ArtworkImage } from './ArtworkImage';

export type SimpleKaraokeTab = 'cantar' | 'torneo';

const QUICK_KARAOKE_QUERIES = [
  'Pop Español',
  'Reggaeton',
  'Baladas 80s 90s',
  'Rock Clásico',
  'Cumbia Fiesta',
];

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export interface SimplifiedKaraokeHeaderProps {
  activeTab: SimpleKaraokeTab;
  onChangeTab: (tab: SimpleKaraokeTab) => void;
  waitingCount: number;
  contestantsCount: number;
  tvConnected: boolean;
  onOpenCastModal: () => void;
  onSwitchToDjPro: () => void;
  onOpenAudienceQrModal?: () => void;
  audienceQrVisible?: boolean;
  audiencePendingCount?: number;
}

export function SimplifiedKaraokeHeader({
  activeTab,
  onChangeTab,
  waitingCount,
  contestantsCount,
  tvConnected,
  onOpenCastModal,
  onSwitchToDjPro,
  onOpenAudienceQrModal,
  audienceQrVisible = false,
  audiencePendingCount = 0,
}: SimplifiedKaraokeHeaderProps) {
  return (
    <div
      data-testid="simplified-karaoke-header"
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#121722] border border-slate-800/80"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/30 flex items-center justify-center shrink-0">
          <Mic2 className="w-4 h-4 text-amber-300" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-base font-bold text-slate-50 leading-tight truncate">
            Modo Karaoke Fácil
          </h1>
          <p className="text-xs text-slate-400 truncate">
            Vista serena sin controles DJ: busca en YouTube, asigna cantantes y anima el torneo.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <div
          role="tablist"
          aria-label="Secciones de Karaoke"
          className="flex items-center p-1 rounded-lg bg-[#0B0E16] border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cantar'}
            data-testid="simple-tab-cantar"
            onClick={() => onChangeTab('cantar')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'cantar'
                ? 'bg-slate-200 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Buscar y Turnos ({waitingCount})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'torneo'}
            data-testid="simple-tab-torneo"
            onClick={() => onChangeTab('torneo')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'torneo'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Torneo Aplausómetro ({contestantsCount})</span>
          </button>
        </div>

        {onOpenAudienceQrModal && (
          <button
            type="button"
            data-testid="karaoke-open-audience-qr-btn"
            onClick={onOpenAudienceQrModal}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              audienceQrVisible
                ? 'bg-amber-400 text-slate-950 border-amber-300'
                : 'bg-[#182030] hover:bg-[#202A3E] text-amber-200 border-amber-400/35'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
            <span>QR Público</span>
            {audiencePendingCount > 0 && (
              <span className="font-mono tabular-nums text-[11px]">
                ({audiencePendingCount})
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenCastModal}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
            tvConnected
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-[#182030] hover:bg-[#202A3E] text-slate-200 border-slate-700'
          }`}
        >
          <Cast className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{tvConnected ? 'TV Conectada' : 'Proyectar TV / Cast'}</span>
        </button>

        <button
          type="button"
          data-testid="switch-to-dj-pro-btn"
          onClick={onSwitchToDjPro}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0B0E16] hover:bg-slate-800 text-slate-300 border border-slate-700/90 transition-colors whitespace-nowrap"
        >
          <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Volver a Cabina DJ</span>
        </button>
      </div>
    </div>
  );
}

export interface SimplifiedKaraokeTransportBarProps {
  activeDeck: DeckState;
  onTogglePlayActive: () => void;
  masterVolume: number;
  masterMuted: boolean;
  onChangeMasterVolume: (value: number) => void;
  onToggleMasterMute: () => void;
  micActive: boolean;
  micError: string | null;
  micLevelPct: number;
  onToggleMic: () => void;
  applauseEnabled: boolean;
  onToggleApplause: () => void;
  onTriggerApplause?: () => void;
  currentSinger: SingerQueueEntry | null;
  waitingCount: number;
  onDismissCurrentSinger: () => void;
  onLaunchNextSinger: () => void;
}

export function SimplifiedKaraokeTransportBar({
  activeDeck,
  onTogglePlayActive,
  masterVolume,
  masterMuted,
  onChangeMasterVolume,
  onToggleMasterMute,
  micActive,
  micError,
  micLevelPct,
  onToggleMic,
  applauseEnabled,
  onToggleApplause,
  onTriggerApplause,
  currentSinger,
  waitingCount,
  onDismissCurrentSinger,
  onLaunchNextSinger,
}: SimplifiedKaraokeTransportBarProps) {
  return (
    <div
      data-testid="simplified-karaoke-transport"
      className="p-3.5 rounded-xl bg-[#121722] border border-slate-800/80 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlayActive}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm transition-colors min-h-[42px]"
          >
            {activeDeck.isPlaying ? (
              <>
                <Pause className="w-4 h-4" aria-hidden="true" />
                <span>Pausar</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Reproducir</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="simple-mic-toggle-btn"
            onClick={onToggleMic}
            aria-pressed={micActive}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-semibold border transition-colors min-h-[42px] ${
              micActive
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-[#182030] hover:bg-[#202A3E] text-slate-200 border-slate-700'
            }`}
          >
            {micActive ? (
              <Mic className="w-4 h-4 text-emerald-300" aria-hidden="true" />
            ) : (
              <MicOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
            <span>{micActive ? `Mic Activo (${micLevelPct}%)` : 'Activar Micrófono'}</span>
          </button>

          <button
            type="button"
            data-testid="simple-applause-toggle"
            onClick={onToggleApplause}
            aria-pressed={applauseEnabled}
            title="Activar o silenciar los aplausos al presentar y despedir al cantante"
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold border transition-colors min-h-[42px] whitespace-nowrap ${
              applauseEnabled
                ? 'bg-amber-400/15 text-amber-200 border-amber-400/40 hover:bg-amber-400/20'
                : 'bg-[#182030] hover:bg-[#202A3E] text-slate-400 border-slate-700'
            }`}
          >
            <Hand className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{applauseEnabled ? 'Aplausos ON' : 'Aplausos OFF'}</span>
          </button>

          {onTriggerApplause && (
            <button
              type="button"
              data-testid="simple-applause-trigger-btn"
              onClick={onTriggerApplause}
              title="Disparar aplausos ahora (también desbloquea y prueba el sonido)"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold border border-amber-400/35 bg-[#182030] hover:bg-amber-400/20 text-amber-200 transition-colors min-h-[42px] whitespace-nowrap active:scale-[0.98]"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span>Aplaudir</span>
            </button>
          )}
        </div>

        {/* Master Volume */}
        <div className="flex items-center gap-2 min-w-[160px]">
          <button
            type="button"
            onClick={onToggleMasterMute}
            aria-label={masterMuted ? 'Quitar silencio' : 'Silenciar volumen'}
            className="p-2 rounded-lg bg-[#0B0E16] border border-slate-800 text-slate-300 hover:text-white"
          >
            {masterMuted || masterVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-slate-300" aria-hidden="true" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value))}
            aria-label="Volumen de la música"
            className="w-28 accent-amber-400 cursor-pointer"
          />
          <span className="text-xs font-mono-tabular text-slate-400 w-9 text-right">
            {Math.round((masterMuted ? 0 : masterVolume) * 100)}%
          </span>
        </div>
      </div>

      {micError && (
        <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-lg px-3 py-2">
          {micError}
        </p>
      )}

      {/* Active Singer Farewell & Next Turn Bar */}
      <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            En escenario ahora
          </div>
          <div className="text-sm font-semibold text-slate-100 truncate">
            {currentSinger
              ? `${currentSinger.singerName} — ${currentSinger.track.title}`
              : activeDeck.track
                ? activeDeck.track.title
                : 'Listo para el próximo cantante'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="dismiss-singer-farewell-btn"
            onClick={onDismissCurrentSinger}
            disabled={!currentSinger}
            title={
              waitingCount > 0
                ? 'Despedir al cantante actual y avanzar automáticamente al siguiente turno con 5s de conteo'
                : "Despedir al cantante actual con mensaje '¡Gracias!' durante 4 segundos"
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/35 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <HeartHandshake className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{waitingCount > 0 ? 'Despedir y seguir' : 'Despedir (¡Gracias!)'}</span>
          </button>

          <button
            type="button"
            data-testid="simple-launch-next-singer-btn"
            onClick={onLaunchNextSinger}
            disabled={waitingCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/35 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Siguiente cantante ({waitingCount})</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export interface SimplifiedKaraokeRightPanelProps {
  activeTab: SimpleKaraokeTab;
  onChangeTab: (tab: SimpleKaraokeTab) => void;
  // Search
  searchQuery: string;
  searchResults: Track[];
  searchLoading: boolean;
  searchError: string | null;
  onlyLyricsFilter: boolean;
  onToggleOnlyLyricsFilter: (enabled: boolean) => void;
  onSearchYouTube: (query: string) => void;
  // Singer Queue
  singerQueue: SingerQueueEntry[];
  onAddSinger: (singerName: string, track: Track) => void;
  onRemoveSinger: (id: string) => void;
  onMoveSinger: (id: string, direction: 'up' | 'down') => void;
  onLaunchSinger: (entry: SingerQueueEntry) => void;
  onDismissCurrentSinger: () => void;
  // Tournament
  tournament: TournamentState;
  tournamentMicNotice: string | null;
  onAddManualContestant: (name: string, songTitle: string) => void;
  onRemoveContestant: (id: string) => void;
  onSelectContestant: (id: string) => void;
  onNextContestant: () => void;
  onStartApplauseMeasure: () => void;
  onStopApplauseMeasure: () => void;
  onToggleProjectTournament: () => void;
  onManualApplausePulse: () => void;
  onSetManualScore: (contestantId: string, score: number) => void;
  onCrownWinner: () => void;
  onResetTournament: () => void;
}

export function SimplifiedKaraokeRightPanel({
  activeTab,
  onChangeTab,
  searchQuery,
  searchResults,
  searchLoading,
  searchError,
  onlyLyricsFilter,
  onToggleOnlyLyricsFilter,
  onSearchYouTube,
  singerQueue,
  onAddSinger,
  onRemoveSinger,
  onMoveSinger,
  onLaunchSinger,
  onDismissCurrentSinger,
  tournament,
  tournamentMicNotice,
  onAddManualContestant,
  onRemoveContestant,
  onSelectContestant,
  onNextContestant,
  onStartApplauseMeasure,
  onStopApplauseMeasure,
  onToggleProjectTournament,
  onManualApplausePulse,
  onSetManualScore,
  onCrownWinner,
  onResetTournament,
}: SimplifiedKaraokeRightPanelProps) {
  const [queryInput, setQueryInput] = useState(searchQuery);
  const [singerNameInput, setSingerNameInput] = useState('');
  const [justAssignedId, setJustAssignedId] = useState<string | null>(null);
  const [manualContestantName, setManualContestantName] = useState('');
  const [manualContestantSong, setManualContestantSong] = useState('');

  const rankedContestants = useMemo(
    () => rankContestants(tournament.contestants),
    [tournament.contestants],
  );
  const activeContestant = useMemo(
    () =>
      tournament.contestants.find((c) => c.id === tournament.activeContestantId) ??
      tournament.contestants[0] ??
      null,
    [tournament.contestants, tournament.activeContestantId],
  );
  const isMeasuringOrCalibrating =
    tournament.phase === 'calibrating' || tournament.phase === 'measuring';

  useEffect(() => {
    if (searchQuery) {
      setQueryInput(searchQuery);
    }
  }, [searchQuery]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryInput.trim();
    if (!trimmed) return;
    onSearchYouTube(trimmed);
  };

  const handleAssignTrackToSinger = (track: Track) => {
    const cleanName = singerNameInput.trim() || `Cantante ${singerQueue.length + 1}`;
    onAddSinger(cleanName, track);
    setJustAssignedId(track.videoId);
    window.setTimeout(() => setJustAssignedId(null), 1500);
    setSingerNameInput('');
  };

  const handleSubmitManualContestant = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualContestantName.trim()) return;
    onAddManualContestant(manualContestantName.trim(), manualContestantSong.trim());
    setManualContestantName('');
    setManualContestantSong('');
  };

  if (activeTab === 'torneo') {
    return (
      <div
        data-testid="tournament-panel"
        className="p-4 rounded-xl bg-[#121722] border border-slate-800/80 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-50 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>Torneo Karaoke · Aplausómetro en Vivo</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pasa los nombres de cada cantante, mide los aplausos del público con el micrófono (sin acople) y proyecta la gráfica en la TV.
            </p>
          </div>

          <button
            type="button"
            data-testid="tournament-project-tv-toggle"
            onClick={onToggleProjectTournament}
            aria-pressed={tournament.projectOnStage}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              tournament.projectOnStage
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-[#0B0E16] text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            <Tv className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {tournament.projectOnStage ? 'Gráfica proyectada en TV' : 'Proyectar gráfica en TV'}
            </span>
          </button>
        </div>

        {/* Active Singer Spotlight + Main Controls */}
        <div className="p-4 rounded-xl bg-[#0B0E16] border border-slate-800/90 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Cantante en el aplausómetro
              </div>
              <div
                data-testid="tournament-active-singer"
                className="font-display text-xl font-extrabold text-white truncate mt-0.5"
              >
                {activeContestant ? activeContestant.name : 'Agrega participantes abajo'}
              </div>
              {activeContestant && (
                <div className="text-xs text-slate-400 truncate">
                  {activeContestant.songTitle}
                </div>
              )}
            </div>

            <div className="text-right shrink-0">
              <div className="text-[11px] text-slate-400">
                {tournament.phase === 'calibrating'
                  ? 'Calibrando ruido...'
                  : tournament.phase === 'measuring'
                    ? '¡APLAUSOS!'
                    : 'Puntaje'}
              </div>
              <div
                data-testid="tournament-live-meter-value"
                className="font-mono-tabular text-2xl font-extrabold text-amber-300 leading-none mt-1"
              >
                {tournament.liveLevelPct}
                <span className="text-xs text-slate-400 font-normal ml-0.5">pts</span>
              </div>
            </div>
          </div>

          <div className="w-full h-3.5 rounded-full overflow-hidden bg-slate-900 border border-slate-800">
            <div
              className={`h-full rounded-full transition-[width] duration-75 ${
                tournament.phase === 'calibrating'
                  ? 'bg-sky-400'
                  : tournament.liveLevelPct >= 75
                    ? 'bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-400'
                    : 'bg-gradient-to-r from-sky-400 to-emerald-400'
              }`}
              style={{ width: `${Math.max(3, tournament.liveLevelPct)}%` }}
            />
          </div>

          {tournamentMicNotice && (
            <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-400/25 rounded-lg px-3 py-2">
              {tournamentMicNotice}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="tournament-next-singer-btn"
              onClick={onNextContestant}
              disabled={tournament.contestants.length === 0 || isMeasuringOrCalibrating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#182030] hover:bg-[#222E44] text-slate-100 border border-slate-700 text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              <SkipForward className="w-4 h-4 text-sky-300" aria-hidden="true" />
              <span>Siguiente cantante</span>
            </button>

            {!isMeasuringOrCalibrating ? (
              <button
                type="button"
                data-testid="tournament-measure-btn"
                onClick={onStartApplauseMeasure}
                disabled={!activeContestant}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold disabled:opacity-40 transition-colors"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Medir aplausos (5s)</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="tournament-stop-measure-btn"
                onClick={onStopApplauseMeasure}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold transition-colors"
              >
                <span>Cerrar medición ahora</span>
              </button>
            )}

            {isMeasuringOrCalibrating && (
              <button
                type="button"
                data-testid="tournament-manual-clap-btn"
                onClick={onManualApplausePulse}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/40 text-xs font-semibold transition-colors"
              >
                <Hand className="w-4 h-4" aria-hidden="true" />
                <span>Aplaudir (sin mic)</span>
              </button>
            )}

            <button
              type="button"
              data-testid="tournament-crown-winner-btn"
              onClick={onCrownWinner}
              disabled={tournament.contestants.length === 0 || isMeasuringOrCalibrating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/35 text-xs font-semibold disabled:opacity-40 transition-colors ml-auto"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>Coronar ganador</span>
            </button>
          </div>
        </div>

        {/* Live Ranking Bar Chart */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Gráfica de aplausos en vivo
            </h3>
            {tournament.contestants.length > 0 && (
              <button
                type="button"
                onClick={onResetTournament}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reiniciar puntajes</span>
              </button>
            )}
          </div>

          {rankedContestants.length === 0 ? (
            <div className="p-5 rounded-lg bg-[#0B0E16] border border-slate-800 text-center text-xs text-slate-400">
              Los cantantes que agregues en <strong className="text-slate-200">Buscar y Turnos</strong> aparecen aquí automáticamente, o puedes añadir participantes abajo.
            </div>
          ) : (
            <div data-testid="tournament-host-chart" className="flex flex-col gap-2">
              {rankedContestants.map((c) => {
                const isActive = c.id === activeContestant?.id;
                const isLeader = c.rank === 1 && c.score > 0;
                return (
                  <div
                    key={c.id}
                    data-testid={`tournament-host-bar-${c.id}`}
                    className={`p-3 rounded-lg border transition-colors ${
                      isActive
                        ? 'bg-[#171E2E] border-amber-400/45'
                        : 'bg-[#0B0E16] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectContestant(c.id)}
                        className="flex items-center gap-2 min-w-0 text-left"
                      >
                        <span
                          className={`text-xs font-mono-tabular font-bold w-6 shrink-0 ${
                            isLeader ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        >
                          {c.rank}.º
                        </span>
                        {isLeader && (
                          <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-sm font-bold text-slate-100 truncate">
                          {c.name}
                        </span>
                        <span className="text-xs text-slate-500 truncate hidden sm:inline">
                          · {c.songTitle}
                        </span>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-tabular text-sm font-bold text-amber-300">
                          {c.measured || c.score > 0 ? `${c.score} pts` : 'Pendiente'}
                        </span>
                        {!isMeasuringOrCalibrating && (
                          <button
                            type="button"
                            title="Ajuste rápido manual (+10 pts) si no hay micrófono"
                            onClick={() =>
                              onSetManualScore(c.id, Math.min(100, (c.score || 60) + 10))
                            }
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono-tabular text-slate-300"
                          >
                            +10
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveContestant(c.id)}
                          aria-label={`Quitar a ${c.name} del torneo`}
                          className="p-1 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="w-full h-2.5 rounded-full overflow-hidden bg-slate-900">
                      <div
                        className={`h-full rounded-full transition-[width] duration-200 ${
                          isLeader
                            ? 'bg-gradient-to-r from-amber-500 to-yellow-300'
                            : isActive
                              ? 'bg-emerald-400'
                              : 'bg-sky-400'
                        }`}
                        style={{ width: `${c.score > 0 ? Math.max(6, c.score) : 2}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add Extra Contestant Manually */}
        <form
          onSubmit={handleSubmitManualContestant}
          className="pt-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-12 gap-2"
        >
          <input
            type="text"
            data-testid="tournament-add-name-input"
            value={manualContestantName}
            onChange={(e) => setManualContestantName(e.target.value)}
            placeholder="Añadir participante (ej. Carlos)"
            aria-label="Nombre de nuevo participante"
            className="sm:col-span-5 px-3 py-2 rounded-lg bg-[#0B0E16] border border-slate-700/90 focus:border-amber-400 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
          />
          <input
            type="text"
            value={manualContestantSong}
            onChange={(e) => setManualContestantSong(e.target.value)}
            placeholder="Canción (opcional)"
            aria-label="Canción del participante"
            className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B0E16] border border-slate-700/90 focus:border-sky-400 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            data-testid="tournament-add-contestant-btn"
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-200 hover:bg-white text-slate-950 text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Añadir</span>
          </button>
        </form>
      </div>
    );
  }

  return (
    <>
      {/* Panel 1: Buscar en YouTube y Asignar Cantante */}
      <div className="p-4 rounded-xl bg-[#121722] border border-slate-800/80 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-100">
            1. Busca una canción en YouTube y asigna el cantante
          </h2>
          <span
            data-testid="karaoke-lyrics-filter-active"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 select-none"
          >
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Solo canciones con letra verificada</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-5 relative">
            <UserPlus
              className="w-4 h-4 text-amber-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="simple-singer-name-input"
              value={singerNameInput}
              onChange={(e) => setSingerNameInput(e.target.value)}
              placeholder="Nombre del cantante (ej. Ana)"
              aria-label="Nombre del cantante"
              className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0B0E16] border border-slate-700/90 focus:border-amber-400 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <form onSubmit={handleSubmitSearch} className="sm:col-span-7 flex gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                data-testid="simple-youtube-search-input"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Canción o artista en YouTube..."
                aria-label="Buscar canción en YouTube"
                className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0B0E16] border border-slate-700/90 focus:border-sky-400 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              data-testid="simple-youtube-search-btn"
              className="px-4 py-2.5 rounded-lg bg-slate-200 hover:bg-white text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
            >
              {searchLoading ? 'Buscando...' : 'Buscar'}
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500 mr-1">Rápido:</span>
          {QUICK_KARAOKE_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQueryInput(q);
                onSearchYouTube(q);
              }}
              className="px-2.5 py-1 rounded-md bg-[#0B0E16] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>

        {searchError && (
          <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            {searchError}
          </p>
        )}

        <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-800/80 border border-slate-800/80 rounded-lg bg-[#0B0E16]">
          {searchLoading ? (
            <div className="p-6 text-center text-xs text-slate-300">
              Buscando y verificando canciones con letra disponible…
            </div>
          ) : searchResults.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              {searchQuery ? (
                <>
                  No encontramos canciones con letra disponible para{' '}
                  <strong className="text-slate-200">&quot;{searchQuery}&quot;</strong>. Prueba con
                  otro título o artista.
                </>
              ) : (
                <>
                  Escribe el nombre del cantante arriba, busca cualquier canción en YouTube y pulsa{' '}
                  <strong className="text-slate-200">Asignar</strong> para añadirla a los turnos.
                </>
              )}
            </div>
          ) : (
            searchResults.slice(0, 12).map((track) => {
              const assigned = justAssignedId === track.videoId;
              return (
                <div
                  key={track.videoId}
                  data-testid={`simple-search-row-${track.videoId}`}
                  data-lyrics-status={track.lyricsStatus ?? 'none'}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-900/70 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ArtworkImage
                      src={track.thumbnail}
                      fallbackSrc={track.fallbackArt}
                      alt={track.title}
                      className="w-11 h-8 rounded object-cover shrink-0 bg-slate-900"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {track.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate font-mono-tabular">
                        {track.artist} · {formatDuration(track.durationSec)}
                        {track.lyricsStatus === 'synced' ? (
                          <span className="text-emerald-300"> · Letra SRT</span>
                        ) : track.lyricsStatus === 'plain' ? (
                          <span className="text-sky-300"> · Con letra</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`simple-assign-btn-${track.videoId}`}
                    onClick={() => handleAssignTrackToSinger(track)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      assigned
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    }`}
                  >
                    {assigned ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>En lista</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Asignar</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Panel 2: Lista de Turnos de Cantantes */}
      <div className="p-4 rounded-xl bg-[#121722] border border-slate-800/80 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-100">
            2. Turnos de cantantes ({singerQueue.length})
          </h2>
          <button
            type="button"
            onClick={() => onChangeTab('torneo')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors"
          >
            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Abrir Torneo Aplausómetro →</span>
          </button>
        </div>

        {singerQueue.length === 0 ? (
          <div className="p-5 rounded-lg bg-[#0B0E16] border border-slate-800/80 text-center text-xs text-slate-400">
            Aún no hay cantantes asignados. Al terminar cada canción se despedirá con{' '}
            <span className="text-amber-300 font-medium">«¡Gracias, [Nombre]!»</span> y avanzará
            automáticamente al siguiente turno con el conteo de 5 segundos.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800/80 bg-[#0B0E16] overflow-hidden">
            {singerQueue.map((entry, idx) => {
              const isSinging = entry.status === 'singing';
              const isAnnouncing = entry.status === 'announcing';
              const isDone = entry.status === 'done';
              return (
                <div
                  key={entry.id}
                  data-testid={`simple-queue-row-${entry.id}`}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                    isSinging || isAnnouncing ? 'bg-amber-400/10' : ''
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="text-xs font-mono-tabular text-slate-500 w-5 text-right shrink-0">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-bold truncate ${
                            isSinging || isAnnouncing
                              ? 'text-amber-300'
                              : isDone
                                ? 'text-slate-500 line-through'
                                : 'text-slate-100'
                          }`}
                        >
                          {entry.singerName}
                        </span>
                        {isAnnouncing && (
                          <span className="text-[11px] font-semibold text-amber-300">
                            · Llamando al escenario…
                          </span>
                        )}
                        {isSinging && (
                          <span className="text-[11px] font-semibold text-emerald-300">
                            · Cantando ahora
                          </span>
                        )}
                        {isDone && <span className="text-[11px] text-slate-500">· Cantó</span>}
                      </div>
                      <div className="text-xs text-slate-400 truncate">{entry.track.title}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isSinging ? (
                      <button
                        type="button"
                        onClick={onDismissCurrentSinger}
                        className="px-2.5 py-1.5 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/35 text-xs font-semibold whitespace-nowrap"
                      >
                        Despedir
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid={`simple-launch-singer-${entry.id}`}
                        onClick={() => onLaunchSinger(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 text-xs font-semibold whitespace-nowrap"
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        <span>Cantar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onMoveSinger(entry.id, 'up')}
                      disabled={idx === 0}
                      aria-label={`Subir a ${entry.singerName}`}
                      className="p-1.5 rounded text-slate-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveSinger(entry.id, 'down')}
                      disabled={idx === singerQueue.length - 1}
                      aria-label={`Bajar a ${entry.singerName}`}
                      className="p-1.5 rounded text-slate-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSinger(entry.id)}
                      aria-label={`Quitar a ${entry.singerName}`}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400"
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
    </>
  );
}
