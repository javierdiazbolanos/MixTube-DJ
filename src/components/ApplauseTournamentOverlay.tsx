import { Award, Mic, Sparkles, Trophy, Volume2 } from 'lucide-react';
import type { TournamentStageSnapshot } from '../lib/mixtube/tournamentEngine';

interface ApplauseTournamentOverlayProps {
  tournament?: TournamentStageSnapshot | null;
}

const RANK_MEDALS: Record<number, string> = {
  1: '1.º',
  2: '2.º',
  3: '3.º',
};

/**
 * Capa de proyección proporcional (`cqw`) para el Torneo Karaoke / Aplausómetro.
 * Se renderiza tanto en el monitor de la cabina como en la Pantalla Secundaria TV (`?stage=1`).
 */
export function ApplauseTournamentOverlay({ tournament }: ApplauseTournamentOverlayProps) {
  if (!tournament || !tournament.visible || tournament.ranked.length === 0) {
    return null;
  }

  const isCalibrating = tournament.phase === 'calibrating';
  const isMeasuring = tournament.phase === 'measuring';
  const isWinner = tournament.phase === 'winner';
  const topContestants = tournament.ranked.slice(0, 6);

  return (
    <div
      data-testid="tournament-stage-overlay"
      data-phase={tournament.phase}
      className="pointer-events-none absolute inset-0 z-[26] flex flex-col justify-between bg-[#070B14]/88 backdrop-blur-md text-slate-100"
      style={{
        padding: 'clamp(12px, 3.2cqw, 44px)',
        gap: 'clamp(10px, 2cqw, 26px)',
      }}
    >
      {/* Header: Active Singer / Winner Banner */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div
            className="inline-flex items-center gap-2 font-semibold uppercase tracking-[0.14em]"
            style={{
              fontSize: 'clamp(9px, 1.3cqw, 18px)',
              color: isWinner ? '#FBBF24' : isMeasuring ? '#34D399' : '#38BDF8',
            }}
          >
            {isWinner ? (
              <>
                <Trophy
                  style={{ width: 'clamp(12px, 1.8cqw, 24px)', height: 'clamp(12px, 1.8cqw, 24px)' }}
                  aria-hidden="true"
                />
                <span>Campeón del Torneo Karaoke</span>
              </>
            ) : isCalibrating ? (
              <>
                <Mic
                  style={{ width: 'clamp(12px, 1.7cqw, 22px)', height: 'clamp(12px, 1.7cqw, 22px)' }}
                  aria-hidden="true"
                />
                <span>Calibrando ruido ambiente...</span>
              </>
            ) : isMeasuring ? (
              <>
                <Volume2
                  style={{ width: 'clamp(12px, 1.7cqw, 22px)', height: 'clamp(12px, 1.7cqw, 22px)' }}
                  aria-hidden="true"
                />
                <span>¡APLAUSOS EN VIVO AHORA!</span>
              </>
            ) : (
              <>
                <Sparkles
                  style={{ width: 'clamp(12px, 1.7cqw, 22px)', height: 'clamp(12px, 1.7cqw, 22px)' }}
                  aria-hidden="true"
                />
                <span>Aplausómetro · Turno de ovación</span>
              </>
            )}
          </div>

          <h2
            data-testid="tournament-stage-active-name"
            className="font-display font-extrabold text-white leading-tight truncate mt-1"
            style={{ fontSize: 'clamp(18px, 4.2cqw, 64px)' }}
          >
            {isWinner && tournament.winnerName
              ? `¡Felicidades, ${tournament.winnerName}!`
              : tournament.activeContestantName}
          </h2>

          {!isWinner && tournament.activeSongTitle && (
            <p
              className="text-slate-300 truncate"
              style={{ fontSize: 'clamp(11px, 1.7cqw, 24px)' }}
            >
              {tournament.activeSongTitle}
            </p>
          )}
        </div>

        {/* Countdown or Live Score Readout */}
        <div
          className="shrink-0 text-right rounded-xl border border-white/15 bg-black/45"
          style={{
            padding: 'clamp(6px, 1.2cqw, 18px) clamp(10px, 1.8cqw, 26px)',
          }}
        >
          <div
            className="text-slate-400 uppercase tracking-wider font-semibold"
            style={{ fontSize: 'clamp(8px, 1.05cqw, 14px)' }}
          >
            {isCalibrating
              ? 'Prepárense'
              : isMeasuring
                ? `Restan ${tournament.remainingSec}s`
                : isWinner
                  ? 'Puntaje ganador'
                  : 'Nivel actual'}
          </div>
          <div
            data-testid="tournament-stage-live-score"
            className={`font-mono-tabular font-extrabold leading-none mt-1 ${
              isWinner
                ? 'text-amber-300'
                : isMeasuring
                  ? 'text-emerald-300'
                  : 'text-sky-300'
            }`}
            style={{ fontSize: 'clamp(20px, 3.8cqw, 56px)' }}
          >
            {isCalibrating ? `${Math.max(1, tournament.remainingSec)}` : `${tournament.liveLevelPct}`}
            {!isCalibrating && (
              <span
                className="text-slate-400 font-semibold ml-0.5"
                style={{ fontSize: 'clamp(10px, 1.4cqw, 20px)' }}
              >
                pts
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Live Applause VU Bar (prominent during calibration/measuring) */}
      {(isCalibrating || isMeasuring) && (
        <div className="flex flex-col" style={{ gap: 'clamp(4px, 0.7cqw, 10px)' }}>
          <div className="flex items-center justify-between text-slate-300 font-mono-tabular" style={{ fontSize: 'clamp(9px, 1.25cqw, 17px)' }}>
            <span>
              {isCalibrating
                ? 'Midiendo silencio base de la sala...'
                : 'Intensidad de aplausos captada por el micrófono'}
            </span>
            <span>{tournament.liveLevelPct}%</span>
          </div>
          <div
            className="w-full rounded-full overflow-hidden bg-slate-800/90 border border-white/10"
            style={{ height: 'clamp(10px, 1.9cqw, 26px)' }}
          >
            <div
              className={`h-full rounded-full transition-[width] duration-75 ${
                isCalibrating
                  ? 'bg-sky-400'
                  : tournament.liveLevelPct >= 75
                    ? 'bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-400'
                    : 'bg-gradient-to-r from-sky-400 to-emerald-400'
              }`}
              style={{ width: `${Math.max(4, tournament.liveLevelPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Horizontal Comparative Bar Chart of All Singers */}
      <div
        data-testid="tournament-stage-chart"
        className="flex-1 flex flex-col justify-center min-h-0"
        style={{ gap: 'clamp(6px, 1.05cqw, 15px)' }}
      >
        {topContestants.map((c) => {
          const barWidth = c.score > 0 ? Math.max(8, c.score) : 3;
          const isLeader = c.rank === 1 && c.score > 0;
          return (
            <div
              key={c.id}
              data-testid={`tournament-stage-bar-${c.id}`}
              className="grid items-center"
              style={{
                gridTemplateColumns: 'clamp(28px, 3.6cqw, 48px) minmax(0, 26%) minmax(0, 1fr) clamp(44px, 6cqw, 84px)',
                gap: 'clamp(6px, 1.2cqw, 18px)',
              }}
            >
              {/* Rank */}
              <span
                className={`font-mono-tabular font-bold text-right ${
                  isLeader
                    ? 'text-amber-300'
                    : c.rank === 2 && c.score > 0
                      ? 'text-slate-200'
                      : c.rank === 3 && c.score > 0
                        ? 'text-amber-500/90'
                        : 'text-slate-500'
                }`}
                style={{ fontSize: 'clamp(10px, 1.55cqw, 22px)' }}
              >
                {RANK_MEDALS[c.rank] ?? `${c.rank}.º`}
              </span>

              {/* Singer Name */}
              <div className="min-w-0 flex items-center gap-1.5">
                {isLeader && (
                  <Award
                    className="text-amber-300 shrink-0"
                    style={{ width: 'clamp(11px, 1.5cqw, 20px)', height: 'clamp(11px, 1.5cqw, 20px)' }}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={`font-semibold truncate ${
                    c.isActive ? 'text-white' : 'text-slate-200'
                  }`}
                  style={{ fontSize: 'clamp(11px, 1.65cqw, 24px)' }}
                >
                  {c.name}
                </span>
              </div>

              {/* Applause Bar */}
              <div
                className="w-full rounded-md overflow-hidden bg-slate-900/90 border border-white/10"
                style={{ height: 'clamp(12px, 2cqw, 28px)' }}
              >
                <div
                  className={`h-full rounded-md transition-[width] duration-200 ${
                    isLeader
                      ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300'
                      : c.isActive
                        ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                        : c.measured
                          ? 'bg-gradient-to-r from-sky-600 to-sky-400'
                          : 'bg-slate-700/70'
                  }`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>

              {/* Tabular Score */}
              <span
                className={`font-mono-tabular font-bold text-right ${
                  isLeader ? 'text-amber-300' : c.measured ? 'text-slate-100' : 'text-slate-500'
                }`}
                style={{ fontSize: 'clamp(11px, 1.65cqw, 24px)' }}
              >
                {c.measured || c.score > 0 ? `${c.score}` : '—'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
