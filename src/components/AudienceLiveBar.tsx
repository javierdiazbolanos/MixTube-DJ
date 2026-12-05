import { Disc3, Mic2, Play, QrCode, Sparkles } from 'lucide-react';
import type { AudienceRoomSnapshot, RockolaRequestEntry } from '../lib/mixtube';

interface AudienceLiveBarProps {
  audienceState: AudienceRoomSnapshot;
  rockolaAutoMixActive: boolean;
  isPlayingAnyDeck: boolean;
  onPlayRockolaNow: (entry?: RockolaRequestEntry) => void;
  onActivateRockolaAutoMix: () => void;
  onSwitchToKaraokeMode: () => void;
  onOpenQrModal: () => void;
}

export function AudienceLiveBar({
  audienceState,
  rockolaAutoMixActive,
  isPlayingAnyDeck,
  onPlayRockolaNow,
  onActivateRockolaAutoMix,
  onSwitchToKaraokeMode,
  onOpenQrModal,
}: AudienceLiveBarProps) {
  const rockolaCount = audienceState.rockolaQueue.length;
  const waitingKaraoke = audienceState.karaokeRequests.filter(
    (item) => item.status === 'waiting_karaoke' || item.status === 'active',
  );
  const nextRockola = audienceState.rockolaQueue[0] ?? null;
  const secondRockola = audienceState.rockolaQueue[1] ?? null;

  // Keep booth completely clean when there are no crowd requests and Rockola AutoMix isn't active
  if (rockolaCount === 0 && waitingKaraoke.length === 0 && !rockolaAutoMixActive) {
    return null;
  }

  return (
    <section
      aria-label="Pedidos en vivo del público"
      data-testid="cabina-audience-live-bar"
      className="rounded-xl bg-[#111726] border border-amber-400/35 px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shadow-sm"
    >
      {/* Left: Live incoming FIFO queue visibility right inside the Cabina */}
      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
        <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/35 flex items-center justify-center shrink-0">
          <Disc3 className="w-4 h-4 text-amber-300" aria-hidden="true" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Pedidos del Público
            </span>
            {rockolaCount > 0 && (
              <span
                data-testid="cabina-rockola-count"
                className="text-[11px] font-mono-tabular text-slate-200"
              >
                · {rockolaCount} {rockolaCount === 1 ? 'canción en cola' : 'canciones en cola'}
              </span>
            )}
            {rockolaAutoMixActive && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                AutoMix Rockola activo
              </span>
            )}
          </div>

          {nextRockola ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
              <span className="font-semibold text-white truncate max-w-[340px] sm:max-w-[460px]">
                <span className="font-mono-tabular text-amber-300 mr-1">#1</span>
                {nextRockola.track.title}
                <span className="font-normal text-slate-300"> — {nextRockola.track.artist}</span>
                {nextRockola.requestedBy && (
                  <span className="font-normal text-amber-200/85">
                    {' '}
                    ({nextRockola.requestedBy})
                  </span>
                )}
              </span>
              {secondRockola && (
                <span className="text-slate-400 truncate max-w-[240px] hidden xl:inline">
                  <span className="font-mono-tabular text-slate-500 mr-1">#2</span>
                  {secondRockola.track.title}
                </span>
              )}
              {rockolaCount > 2 && (
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  +{rockolaCount - 2} más
                </span>
              )}
            </div>
          ) : rockolaAutoMixActive ? (
            <p className="text-xs text-slate-300 mt-0.5 truncate">
              Cola solicitada completada · AutoMix sigue con canciones similares por estilo y BPM.
            </p>
          ) : (
            <p className="text-xs text-sky-200 mt-0.5 truncate">
              {waitingKaraoke.length}{' '}
              {waitingKaraoke.length === 1
                ? `turno de Karaoke en espera (${waitingKaraoke[0].singerName})`
                : `turnos de Karaoke en espera (primero: ${waitingKaraoke[0].singerName})`}
            </p>
          )}
        </div>
      </div>

      {/* Right: Immediate 1-click Booth Actions */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {nextRockola && (
          <button
            type="button"
            data-testid="cabina-play-rockola-now-btn"
            onClick={() => onPlayRockolaNow(nextRockola)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>{isPlayingAnyDeck ? 'Mezclar #1 ahora' : 'Tocar #1 ahora'}</span>
          </button>
        )}

        {!rockolaAutoMixActive && rockolaCount > 0 && (
          <button
            type="button"
            data-testid="cabina-activate-rockola-automix-btn"
            onClick={onActivateRockolaAutoMix}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>AutoMix Rockola</span>
          </button>
        )}

        {waitingKaraoke.length > 0 && (
          <button
            type="button"
            data-testid="cabina-switch-karaoke-btn"
            onClick={onSwitchToKaraokeMode}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Karaoke ({waitingKaraoke.length})
            </span>
          </button>
        )}

        <button
          type="button"
          data-testid="cabina-open-qr-btn"
          onClick={onOpenQrModal}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#181E2E] hover:bg-[#20283D] border border-slate-700/90 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <QrCode className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
          <span>Cola / QR</span>
        </button>
      </div>
    </section>
  );
}
