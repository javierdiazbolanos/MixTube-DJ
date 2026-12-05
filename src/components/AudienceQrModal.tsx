import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Disc3,
  ExternalLink,
  Eye,
  EyeOff,
  ListMusic,
  Mic2,
  QrCode,
  Radio,
  Sparkles,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import type { DeckId, Track } from '../types/dj';
import {
  buildAudiencePortalUrl,
  type AudienceRoomSnapshot,
} from '../lib/mixtube';
import { ArtworkImage } from './ArtworkImage';

export interface AudienceQrModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  audienceState: AudienceRoomSnapshot;
  qrOnStageVisible: boolean;
  onToggleQrOnStage: () => void;
  onToggleAcceptingRequests: () => void;
  rockolaAutoMixActive: boolean;
  onActivateRockolaAutoMix: () => void;
  karaokeModeActive: boolean;
  onSwitchToKaraokeMode: () => void;
  onLoadRockolaTrackToDeck: (deck: DeckId, track: Track) => void;
  onRemoveRockolaRequest: (requestId: string) => void;
  onClearRockolaQueue: () => void;
  onRemoveKaraokeRequest: (requestId: string) => void;
}

export function AudienceQrModal({
  open,
  onClose,
  roomId,
  audienceState,
  qrOnStageVisible,
  onToggleQrOnStage,
  onToggleAcceptingRequests,
  rockolaAutoMixActive,
  onActivateRockolaAutoMix,
  karaokeModeActive,
  onSwitchToKaraokeMode,
  onLoadRockolaTrackToDeck,
  onRemoveRockolaRequest,
  onClearRockolaQueue,
  onRemoveKaraokeRequest,
}: AudienceQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const audienceUrl = useMemo(
    () => buildAudiencePortalUrl(window.location.origin, roomId),
    [roomId],
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(audienceUrl, {
      width: 280,
      margin: 2,
      color: {
        dark: '#0B0D12',
        light: '#FFFFFF',
      },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [open, audienceUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const waitingKaraokeCount = audienceState.karaokeRequests.filter(
    (item) => item.status === 'waiting_karaoke' || item.status === 'active',
  ).length;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(audienceUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard may be restricted
    }
  };

  return (
    <div
      data-testid="audience-qr-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audience-qr-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#111520] border border-slate-700/90 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-[#111520]/95 backdrop-blur border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-amber-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="audience-qr-modal-title"
                className="font-display text-lg font-bold text-white leading-tight truncate"
              >
                QR Interactivo para el Público
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Los asistentes escanean para pedir canciones en Rockola o anotarse al Karaoke.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel QR"
            data-testid="close-audience-qr-modal"
            className="w-9 h-9 rounded-lg bg-[#1A2132] hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: QR Code & Controls */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl bg-[#0B0D12] border border-slate-800 p-4 flex flex-col items-center text-center space-y-3">
              <div className="w-52 h-52 rounded-xl bg-white p-2.5 flex items-center justify-center shadow-lg">
                {qrDataUrl ? (
                  <img
                    data-testid="audience-qr-image"
                    src={qrDataUrl}
                    alt={`Código QR del público para sala ${roomId}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <QrCode className="w-16 h-16 text-slate-800" aria-hidden="true" />
                )}
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Código de sala
                </p>
                <p
                  data-testid="audience-qr-room-code"
                  className="font-mono text-xl font-bold tracking-widest text-amber-300 mt-0.5"
                >
                  {roomId}
                </p>
              </div>

              <div className="w-full flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#182030] hover:bg-[#222C42] border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-300">Enlace copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>

                <a
                  href={audienceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="open-audience-portal-link"
                  className="flex-1 min-h-[40px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Abrir portal</span>
                </a>
              </div>
            </div>

            {/* On-Demand Stage Projection + Accepting Requests */}
            <div className="space-y-2.5">
              <button
                type="button"
                data-testid="toggle-stage-qr-btn"
                onClick={onToggleQrOnStage}
                className={`w-full min-h-[46px] px-4 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 transition-colors ${
                  qrOnStageVisible
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                    : 'bg-[#171D2C] hover:bg-[#1F273B] border-slate-700 text-slate-200'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Tv className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Mostrar QR en pantalla / TV</span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono uppercase">
                  {qrOnStageVisible ? (
                    <>
                      <Eye className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                      <span>Visible</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>Oculto</span>
                    </>
                  )}
                </span>
              </button>

              <button
                type="button"
                data-testid="toggle-accepting-requests-btn"
                onClick={onToggleAcceptingRequests}
                className={`w-full min-h-[44px] px-4 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 transition-colors ${
                  audienceState.acceptingRequests
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                }`}
              >
                <span>Solicitudes del público</span>
                <span className="font-mono uppercase">
                  {audienceState.acceptingRequests ? 'Abiertas' : 'Pausadas'}
                </span>
              </button>

              <button
                type="button"
                data-testid="activate-rockola-automix-btn"
                onClick={onActivateRockolaAutoMix}
                className={`w-full min-h-[46px] px-4 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
                  rockolaAutoMixActive
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-[#171D2C] hover:bg-[#1F273B] border-amber-400/35 text-amber-200'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {rockolaAutoMixActive
                      ? 'AutoMix Rockola activo'
                      : 'Activar AutoMix Rockola'}
                  </span>
                </span>
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Right: Live Rockola & Karaoke Queues */}
          <div className="lg:col-span-7 space-y-4">
            {/* Live Rockola Queue */}
            <section className="rounded-xl bg-[#0B0D12] border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Disc3 className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Cola Rockola (orden solicitado)
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-amber-300">
                    ({audienceState.rockolaQueue.length})
                  </span>
                </div>

                {audienceState.rockolaQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearRockolaQueue}
                    className="text-[11px] text-slate-400 hover:text-rose-300 transition-colors"
                  >
                    Limpiar fila
                  </button>
                )}
              </div>

              {audienceState.rockolaQueue.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  Sin pedidos aún. Cuando el público envíe canciones aparecerán aquí en orden de llegada y AutoMix seguirá con temas similares al terminar.
                </p>
              ) : (
                <ol className="divide-y divide-slate-800/80 max-h-52 overflow-y-auto rounded-lg border border-slate-800/80 bg-[#111622]">
                  {audienceState.rockolaQueue.map((entry, idx) => (
                    <li
                      key={entry.id}
                      className="px-3 py-2 flex items-center gap-2.5"
                    >
                      <span className="w-5 text-center font-mono tabular-nums text-xs font-bold text-amber-300 shrink-0">
                        {idx + 1}.
                      </span>
                      <ArtworkImage
                        src={entry.track.thumbnail}
                        fallbackSrc={entry.track.fallbackArt}
                        alt={entry.track.title}
                        className="w-8 h-8 rounded object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">
                          {entry.track.title}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {entry.track.artist} · {entry.track.bpm} BPM
                          {entry.requestedBy ? ` · ${entry.requestedBy}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onLoadRockolaTrackToDeck('A', entry.track)}
                          className="px-2 py-1 rounded bg-amber-400/15 hover:bg-amber-400/30 text-amber-200 text-[11px] font-bold"
                          title="Cargar en Plato A"
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadRockolaTrackToDeck('B', entry.track)}
                          className="px-2 py-1 rounded bg-sky-400/15 hover:bg-sky-400/30 text-sky-200 text-[11px] font-bold"
                          title="Cargar en Plato B"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveRockolaRequest(entry.id)}
                          aria-label={`Quitar ${entry.track.title}`}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* Live Karaoke Queue */}
            <section className="rounded-xl bg-[#0B0D12] border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic2 className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Turnos Karaoke del público
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-sky-300">
                    ({waitingKaraokeCount})
                  </span>
                </div>

                {!karaokeModeActive && waitingKaraokeCount > 0 && (
                  <button
                    type="button"
                    data-testid="activate-karaoke-from-qr-btn"
                    onClick={() => {
                      onSwitchToKaraokeMode();
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pasar a Modo Karaoke</span>
                  </button>
                )}
              </div>

              {audienceState.karaokeRequests.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  Nadie se ha anotado al Karaoke todavía. Las solicitudes quedarán guardadas en espera y se activarán automáticamente al entrar a Modo Karaoke.
                </p>
              ) : (
                <ol className="divide-y divide-slate-800/80 max-h-52 overflow-y-auto rounded-lg border border-slate-800/80 bg-[#111622]">
                  {audienceState.karaokeRequests.map((entry, idx) => (
                    <li
                      key={entry.id}
                      className="px-3 py-2 flex items-center gap-2.5"
                    >
                      <span className="w-5 text-center font-mono tabular-nums text-xs font-bold text-sky-300 shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">
                          {entry.singerName}{' '}
                          <span className="font-normal text-slate-300">
                            — {entry.track.title}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {entry.track.artist} ·{' '}
                          <span
                            className={
                              entry.status === 'singing'
                                ? 'text-emerald-300'
                                : entry.status === 'active'
                                  ? 'text-sky-300'
                                  : entry.status === 'done'
                                    ? 'text-slate-500'
                                    : 'text-amber-300'
                            }
                          >
                            {entry.status === 'singing'
                              ? 'Cantando'
                              : entry.status === 'active'
                                ? 'Activado en Karaoke'
                                : entry.status === 'done'
                                  ? 'Completado'
                                  : 'En espera (al pasar a Karaoke)'}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveKaraokeRequest(entry.id)}
                        aria-label={`Quitar turno de ${entry.singerName}`}
                        className="p-1.5 rounded text-slate-400 hover:text-rose-300 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}

              <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <ListMusic className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <span>
                  {karaokeModeActive
                    ? 'Modo Karaoke encendido: los turnos nuevos entran de inmediato a la fila de cantantes.'
                    : 'Los turnos se mantendrán en espera y se activarán automáticamente al cambiar a Modo Karaoke.'}
                </span>
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
