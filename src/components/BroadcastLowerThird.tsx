import type { BroadcastOverlayState } from '../types/dj';
import { formatTimecode } from '../utils/djEngine';
import { ArtworkImage } from './ArtworkImage';

interface BroadcastLowerThirdProps {
  overlay: BroadcastOverlayState;
}

/**
 * Rótulo profesional (Lower-Third) proporcional al ancho del monitor de video (`cqw`).
 * Escala automáticamente desde vista móvil/embebida hasta pantallas 1080p y 4K completas.
 */
export function BroadcastLowerThird({ overlay }: BroadcastLowerThirdProps) {
  const { track, deck, phase, elapsedMs, visibleDurationMs, sourceLabel } = overlay;

  if (!track) return null;

  const isVisible = phase === 'entering' || phase === 'visible';
  const progressPct = Math.min(100, Math.max(0, (elapsedMs / visibleDurationMs) * 100));

  const deckColorText = deck === 'A' ? 'text-amber-300' : 'text-sky-300';
  const deckBarColor = deck === 'A' ? 'bg-amber-400' : 'bg-sky-400';

  const phaseClass =
    phase === 'entering'
      ? 'lower-third-entering'
      : phase === 'visible'
        ? 'lower-third-visible'
        : phase === 'exiting'
          ? 'lower-third-exiting'
          : 'lower-third-hidden';

  return (
    <div
      data-testid="broadcast-lower-third"
      data-phase={phase}
      aria-live="polite"
      aria-hidden={!isVisible}
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end pt-[8cqw] pb-[9.5cqw] px-[2.8cqw] bg-gradient-to-t from-black/45 via-black/14 to-transparent transition-opacity duration-700 ${
        isVisible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        data-testid="lower-third-panel"
        className={`lower-third-panel ${phaseClass} w-fit max-w-[min(94%,max(320px,64cqw))] bg-[#0B0D12]/72 backdrop-blur-md border border-white/14 rounded-[clamp(8px,1.2cqw,32px)] overflow-hidden shadow-2xl`}
      >
        <div className="flex items-center gap-[clamp(10px,1.8cqw,48px)] p-[clamp(10px,1.7cqw,44px)]">
          {/* Square Cover Art Thumbnail — scales proportionally up to 4K */}
          <div className="w-[clamp(44px,8.5cqw,280px)] h-[clamp(44px,8.5cqw,280px)] rounded-[clamp(6px,0.9cqw,22px)] overflow-hidden shrink-0 border border-white/15 bg-slate-900 shadow-md">
            <ArtworkImage
              src={track.thumbnail}
              fallbackSrc={track.fallbackArt}
              alt={`Portada de ${track.title}`}
              className="w-full h-full object-cover"
            />
          </div>

          {/* Broadcast Typographic Metadata — proportional cqw scale */}
          <div className="min-w-0 flex-1 pr-[clamp(4px,0.8cqw,24px)]">
            <div className="flex items-center gap-[clamp(5px,0.8cqw,22px)] text-[clamp(10px,1.45cqw,48px)] font-medium tracking-wide text-slate-300 leading-tight mb-[clamp(2px,0.35cqw,12px)] truncate">
              <span className={`font-semibold whitespace-nowrap ${deckColorText}`}>En el aire</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="whitespace-nowrap">Plato {deck}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="truncate text-slate-300">{sourceLabel || track.style}</span>
            </div>

            <h2
              data-testid="lower-third-title"
              className="font-display text-[clamp(15px,2.85cqw,104px)] font-bold text-white leading-[1.12] truncate tracking-tight"
            >
              {track.title}
            </h2>

            <div className="flex items-center gap-[clamp(5px,0.8cqw,22px)] text-[clamp(11px,1.85cqw,64px)] text-slate-200/90 leading-snug mt-[clamp(2px,0.3cqw,10px)] truncate">
              <span data-testid="lower-third-artist" className="font-medium truncate">
                {track.artist}
              </span>
              {track.album && (
                <>
                  <span aria-hidden="true" className="text-slate-500">/</span>
                  <span className="text-slate-300/80 truncate">{track.album}</span>
                </>
              )}
              {track.year && (
                <>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-slate-300/80 shrink-0">{track.year}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-[clamp(6px,0.9cqw,24px)] text-[clamp(10px,1.4cqw,44px)] text-slate-400 leading-tight mt-[clamp(2px,0.35cqw,10px)] font-mono-tabular">
              <span>{track.bpm} BPM</span>
              <span aria-hidden="true">·</span>
              <span>{formatTimecode(track.durationSec)}</span>
              {track.channel && track.channel !== track.artist && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans truncate text-slate-400">{track.channel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Sleek proportional progress bar showing the 1-minute broadcast display lifecycle */}
        <div className="h-[clamp(2px,0.38cqw,10px)] w-full bg-white/10">
          <div
            className={`h-full ${deckBarColor} transition-[width] duration-300 ease-linear`}
            style={{ width: `${100 - progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
