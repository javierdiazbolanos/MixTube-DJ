import { useEffect, useRef, useState } from 'react';
import { ChevronRight, HeartHandshake, Mic2, Sparkles } from 'lucide-react';
import {
  evaluateSyncedSingerAnnouncement,
  pickSingerCheerMessage,
  type SingerAnnouncementState,
} from '../lib/mixtube/singerQueue';

interface SingerAnnouncementBannerProps {
  announcement: SingerAnnouncementState;
  /** Nombre del cantante actualmente en escena para la cinta discreta "Cantando ▸ Nombre" */
  activeSingerName?: string | null;
  /** Timestamp `sentAt` enviado por la cabina (hace al TV inmune a desfase de relojes) */
  referenceSentAt?: number;
  /** Ajusta el margen superior para convivir con la barra A/B en cabina o lucir libre en TV gigante */
  topOffsetMode?: 'console' | 'tv';
  /** Permite al DJ omitir el conteo de 5s y lanzar la pista de inmediato (solo consola) */
  onSkipCountdown?: () => void;
}

/**
 * Sistema escénico en 2 etapas para Karaoke (escala `cqw` desde móvil hasta TV 4K):
 * 1) Pantalla previa "Al escenario <Nombre>" con conteo regresivo de 5 segundos (5..1)
 *    mientras suenan los aplausos para que el cantante tome el micrófono antes de iniciar la pista;
 *    al finalizar la canción, muestra el banner traslúcido superior de despedida (4s).
 * 2) Durante la interpretación, se minimiza en una cinta discreta arriba a la izquierda:
 *    `Cantando › Nombre`.
 */
export function SingerAnnouncementBanner({
  announcement,
  activeSingerName = null,
  referenceSentAt,
  topOffsetMode = 'console',
  onSkipCountdown,
}: SingerAnnouncementBannerProps) {
  const [now, setNow] = useState(() => Date.now());
  const anchorRef = useRef<{ key: string; receivedAt: number; sentAt?: number }>({
    key: '',
    receivedAt: Date.now(),
    sentAt: referenceSentAt,
  });

  // Anclar cada evento único de anuncio/despedida usando el reloj local de esta pantalla
  const eventKey = announcement.active
    ? `${announcement.entryId ?? ''}:${announcement.kind ?? 'intro'}:${announcement.startedAt}`
    : '';

  if (eventKey && anchorRef.current.key !== eventKey) {
    anchorRef.current = {
      key: eventKey,
      receivedAt: Date.now(),
      sentAt: referenceSentAt,
    };
  }

  useEffect(() => {
    if (!announcement.active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 75);
    return () => window.clearInterval(id);
  }, [announcement.active, eventKey]);

  const status = evaluateSyncedSingerAnnouncement(
    announcement,
    referenceSentAt !== undefined ? anchorRef.current.sentAt : undefined,
    anchorRef.current.receivedAt,
    now,
  );

  const isFarewell = announcement.kind === 'farewell';
  const showCompactRibbon = !status.visible && Boolean(activeSingerName?.trim());

  // Margen superior limpio: en cabina queda justo debajo de la barra A/B; en TV luce flotando arriba
  const topPaddingClass =
    topOffsetMode === 'tv'
      ? 'pt-[clamp(18px,3.8cqw,56px)]'
      : 'pt-[clamp(40px,7.2cqw,68px)]';

  const ribbonTopClass =
    topOffsetMode === 'tv'
      ? 'top-[clamp(14px,2.8cqw,40px)] left-[clamp(14px,2.8cqw,44px)]'
      : 'top-[clamp(40px,7.2cqw,62px)] left-[clamp(10px,2.2cqw,28px)]';

  if (status.visible) {
    const displayName = announcement.singerName?.trim() || 'Invitado Especial';
    const cheer = pickSingerCheerMessage(
      displayName,
      isFarewell ? 'farewell' : 'intro',
    );
    const isExiting = status.visualPhase === 'exiting';

    // Stage 1A: Pantalla previa de llamado al escenario con conteo regresivo de 5 segundos
    if (!isFarewell) {
      const remainingRatio = Math.max(0, Math.min(1, 1 - status.progress));
      const ringRadius = 42;
      const ringCircumference = 2 * Math.PI * ringRadius;
      const ringDashOffset = ringCircumference * (1 - remainingRatio);

      return (
        <div
          data-testid="singer-announcement-banner"
          data-kind="intro"
          data-phase={status.visualPhase}
          role="status"
          aria-live="assertive"
          className={`pointer-events-none absolute inset-0 z-[28] flex flex-col items-center justify-center px-[5cqw] py-[4cqw] text-center bg-[#070A12]/84 backdrop-blur-xl transition-all duration-400 ease-out select-none overflow-hidden ${
            isExiting ? 'opacity-0 scale-[1.02]' : 'opacity-100 scale-100'
          }`}
        >
          {/* Warm theatrical spotlight glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 68% 58% at 50% 42%, rgba(251,191,36,0.16) 0%, rgba(244,114,182,0.06) 44%, rgba(7,10,18,0) 76%)',
            }}
          />

          <div className="relative z-10 flex flex-col items-center max-w-[88%] gap-[clamp(6px,1.25cqw,24px)]">
            {/* Stage Call Eyebrow */}
            <div className="inline-flex items-center gap-[clamp(6px,0.9cqw,16px)] text-[clamp(10px,1.5cqw,26px)] font-semibold uppercase tracking-[0.26em] text-amber-300">
              <Mic2
                className="w-[clamp(13px,1.8cqw,30px)] h-[clamp(13px,1.8cqw,30px)] shrink-0"
                aria-hidden="true"
              />
              <span>Al escenario</span>
              <Sparkles
                className="w-[clamp(11px,1.5cqw,26px)] h-[clamp(11px,1.5cqw,26px)] shrink-0 opacity-90"
                aria-hidden="true"
              />
            </div>

            {/* Hero Singer Name */}
            <h2
              data-testid="singer-announcement-name"
              className="font-gala italic font-bold text-[clamp(28px,6.2cqw,132px)] leading-[1.06] tracking-tight text-[#FFFDF7] break-words max-w-full text-balance"
              style={{
                textShadow:
                  '0 4px 28px rgba(251,191,36,0.45), 0 2px 8px rgba(0,0,0,0.9)',
              }}
            >
              {displayName}
            </h2>

            {/* Song & Microphone Cue */}
            <p
              data-testid="singer-announcement-track"
              className="font-sans font-medium text-[clamp(11px,1.55cqw,28px)] text-slate-200/90 leading-snug max-w-[92%] truncate"
            >
              <span>
                {announcement.trackTitle}
                {announcement.trackArtist ? ` — ${announcement.trackArtist}` : ''}
              </span>
              <span className="mx-[0.45em] text-amber-300/60" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-200/95">{cheer}</span>
            </p>

            {/* 5-Second Circular Stage Countdown */}
            <div className="mt-[clamp(4px,0.9cqw,18px)] flex flex-col items-center gap-[clamp(4px,0.7cqw,12px)]">
              <div className="relative flex items-center justify-center w-[clamp(66px,11.5cqw,196px)] h-[clamp(66px,11.5cqw,196px)]">
                <svg
                  viewBox="0 0 100 100"
                  className="w-full h-full -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="rgba(11,13,18,0.45)"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    className="transition-[stroke-dashoffset] duration-75 ease-linear"
                  />
                </svg>
                <span
                  data-testid="singer-stage-countdown"
                  className="absolute font-mono tabular-nums font-extrabold text-[clamp(26px,4.9cqw,92px)] leading-none text-amber-300"
                  style={{
                    textShadow: '0 2px 18px rgba(251,191,36,0.55)',
                  }}
                >
                  {status.remainingSec}
                </span>
              </div>

              <p className="font-sans text-[clamp(10px,1.25cqw,22px)] text-slate-300/90">
                Toma el micrófono · Comienza en{' '}
                <span className="font-mono tabular-nums font-semibold text-amber-200">
                  {status.remainingSec}s
                </span>
              </p>

              {topOffsetMode === 'console' && onSkipCountdown && (
                <button
                  type="button"
                  data-testid="singer-countdown-skip-btn"
                  onClick={onSkipCountdown}
                  className="pointer-events-auto mt-1 px-3 py-1 rounded-md bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-medium text-slate-100 transition-colors whitespace-nowrap"
                >
                  Empezar ahora
                </button>
              )}
            </div>
          </div>

          {/* Bottom progress filament */}
          <div className="absolute inset-x-0 bottom-0 h-[clamp(3px,0.35cqw,6px)] bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-yellow-200 to-amber-300 transition-[width] duration-75 ease-linear"
              style={{ width: `${remainingRatio * 100}%` }}
            />
          </div>
        </div>
      );
    }

    // Stage 1B: Farewell applause banner at the end of the performance
    return (
      <div
        data-testid="singer-announcement-banner"
        data-kind="farewell"
        data-phase={status.visualPhase}
        role="status"
        aria-live="assertive"
        className={`pointer-events-none absolute inset-x-0 top-0 z-[28] flex justify-center px-[3.5cqw] ${topPaddingClass}`}
      >
        <div
          className={`relative w-full max-w-[74%] overflow-hidden rounded-[clamp(14px,1.8cqw,34px)] backdrop-blur-xl transition-all duration-500 ease-out bg-gradient-to-br from-[#071816]/72 via-[#0B1726]/66 to-[#141A24]/70 border border-emerald-300/40 shadow-[0_14px_48px_rgba(16,185,129,0.22)] ${
            isExiting
              ? '-translate-y-3 scale-[0.96] opacity-0'
              : 'translate-y-0 scale-100 opacity-100'
          }`}
        >
          {/* Animated translucent light sheen sweeping across glass */}
          <div
            aria-hidden="true"
            className="singer-shimmer-beam pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-emerald-200/20 to-transparent"
          />

          {/* Subtle radiant halo behind the singer's name */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1/2 left-1/2 -translate-x-1/2 w-[65%] h-[140%] rounded-full blur-2xl opacity-35 bg-radial from-emerald-400/50 via-teal-400/20 to-transparent"
          />

          <div className="relative px-[clamp(14px,3cqw,56px)] py-[clamp(10px,1.9cqw,36px)] flex flex-col items-center text-center gap-[clamp(4px,0.7cqw,12px)]">
            <div className="inline-flex items-center gap-[clamp(5px,0.8cqw,14px)] text-[clamp(8px,1.25cqw,22px)] font-semibold uppercase tracking-[0.22em] text-emerald-200">
              <HeartHandshake
                className="w-[clamp(10px,1.4cqw,24px)] h-[clamp(10px,1.4cqw,24px)] shrink-0"
                aria-hidden="true"
              />
              <span>{cheer} · ¡Bravooo!</span>
              <Sparkles
                className="w-[clamp(9px,1.25cqw,22px)] h-[clamp(9px,1.25cqw,22px)] shrink-0 opacity-90"
                aria-hidden="true"
              />
            </div>

            <h2
              data-testid="singer-announcement-name"
              className="font-gala italic font-bold text-[clamp(22px,4.9cqw,114px)] leading-[1.1] tracking-tight break-words max-w-full text-[#F0FFF8]"
              style={{
                textShadow:
                  '0 2px 20px rgba(16,185,129,0.55), 0 1px 4px rgba(0,0,0,0.85)',
              }}
            >
              ¡Gracias, {displayName}!
            </h2>

            <p
              data-testid="singer-announcement-track"
              className="font-sans font-medium text-[clamp(10px,1.5cqw,26px)] leading-snug max-w-[94%] truncate text-emerald-100/90"
            >
              Excelente interpretación · {announcement.trackTitle}
            </p>
          </div>

          <div className="h-[clamp(2px,0.28cqw,5px)] w-full bg-white/10">
            <div
              className="h-full transition-[width] duration-100 ease-linear bg-gradient-to-r from-emerald-300 via-teal-200 to-amber-200"
              style={{ width: `${Math.max(0, (1 - status.progress) * 100)}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Stage 2: Minimized translucent top-left ribbon ("Cantando › Nombre") during the song
  if (showCompactRibbon) {
    return (
      <div
        data-testid="singer-active-ribbon"
        aria-live="polite"
        className={`pointer-events-none absolute z-[25] ${ribbonTopClass}`}
      >
        <div className="inline-flex items-center gap-[clamp(5px,0.8cqw,14px)] px-[clamp(9px,1.4cqw,24px)] py-[clamp(4px,0.65cqw,12px)] rounded-full bg-[#0A0F1C]/52 backdrop-blur-md border border-amber-200/25 shadow-[0_6px_22px_rgba(0,0,0,0.42)]">
          {/* Animated mini audio-wave bars */}
          <span
            aria-hidden="true"
            className="inline-flex items-end gap-[2px] h-[clamp(9px,1.2cqw,18px)]"
          >
            <span
              className="singer-eq-bar w-[clamp(2px,0.22cqw,3.5px)] h-full rounded-full bg-amber-300"
              style={{ animationDelay: '0ms' }}
            />
            <span
              className="singer-eq-bar w-[clamp(2px,0.22cqw,3.5px)] h-full rounded-full bg-amber-200"
              style={{ animationDelay: '180ms' }}
            />
            <span
              className="singer-eq-bar w-[clamp(2px,0.22cqw,3.5px)] h-full rounded-full bg-amber-300"
              style={{ animationDelay: '340ms' }}
            />
          </span>

          <span className="font-sans text-[clamp(8px,1.05cqw,18px)] uppercase tracking-[0.16em] text-amber-200/85 font-semibold whitespace-nowrap">
            Cantando
          </span>
          <ChevronRight
            className="w-[clamp(9px,1.2cqw,18px)] h-[clamp(9px,1.2cqw,18px)] text-amber-300/75 -mx-1 shrink-0"
            aria-hidden="true"
          />
          <span
            data-testid="singer-active-ribbon-name"
            className="font-gala italic font-bold text-[clamp(11px,1.55cqw,28px)] text-white leading-none truncate max-w-[clamp(90px,22cqw,360px)]"
          >
            {activeSingerName}
          </span>
        </div>
      </div>
    );
  }

  return null;
}
