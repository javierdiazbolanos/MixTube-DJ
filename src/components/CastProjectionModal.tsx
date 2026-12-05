import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Cast,
  Check,
  Copy,
  ExternalLink,
  Mic2,
  Power,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { buildRemoteControlUrl } from '../lib/mixtube/stageSync';
import {
  buildCastSafeStageUrl,
  detectCastEnvironment,
  type CastConnectionPhase,
} from '../lib/mixtube/castManager';

interface CastProjectionModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  tvConnected: boolean;
  viewerCount: number;
  showTvVisualizer: boolean;
  onToggleTvVisualizer: () => void;
  karaokeEnabled: boolean;
  onToggleKaraoke: () => void;
  titlesEnabled: boolean;
  onToggleTitles: () => void;
  castPhase: CastConnectionPhase;
  castFeedback: string | null;
  onStartDirectCast: () => void;
  onStopDirectCast: () => void;
}

export function CastProjectionModal({
  open,
  onClose,
  roomId,
  tvConnected,
  viewerCount,
  showTvVisualizer,
  onToggleTvVisualizer,
  karaokeEnabled,
  onToggleKaraoke,
  titlesEnabled,
  onToggleTitles,
  castPhase,
  castFeedback,
  onStartDirectCast,
  onStopDirectCast,
}: CastProjectionModalProps) {
  const [tvQrDataUrl, setTvQrDataUrl] = useState<string | null>(null);
  const [remoteQrDataUrl, setRemoteQrDataUrl] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'tv' | 'remote' | 'code' | null>(null);

  const stageUrl = useMemo(() => buildCastSafeStageUrl(undefined, roomId, true), [roomId]);
  const remoteUrl = useMemo(() => buildRemoteControlUrl(undefined, roomId), [roomId]);
  const castEnv = useMemo(() => detectCastEnvironment(), []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const qrOpts = {
      width: 168,
      margin: 1,
      color: { dark: '#0B0D12', light: '#F8FAFC' },
    };
    void QRCode.toDataURL(stageUrl, qrOpts)
      .then((url) => {
        if (!cancelled) setTvQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setTvQrDataUrl(null);
      });
    void QRCode.toDataURL(remoteUrl, qrOpts)
      .then((url) => {
        if (!cancelled) setRemoteQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setRemoteQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, stageUrl, remoteUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async (text: string, target: 'tv' | 'remote' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const isCastActive = castPhase === 'connected' || castPhase === 'connecting';
  const isCastWarning =
    castPhase === 'black_screen_fallback' ||
    castPhase === 'blocked_iframe' ||
    castPhase === 'error';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cast-modal-title"
      data-testid="cast-projection-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[#111520] border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300 shrink-0">
              <Cast className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="cast-modal-title" className="font-display text-base sm:text-lg font-bold text-white truncate">
                Cast, Samsung TV / Proyector y Control Remoto
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Proyección estable sin pantalla negra ni cierres en Smart TV, Chromecast o HDMI
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel Cast"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 max-h-[82vh] overflow-y-auto">
          {/* Live Room Status + Primary Safe Projection Action */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B0E16] border border-emerald-500/30">
            <div className="flex items-center gap-3 min-w-0">
              <Radio
                className={`w-5 h-5 shrink-0 ${tvConnected ? 'text-emerald-400' : 'text-amber-300'}`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Sala en vivo:</span>
                  <button
                    type="button"
                    data-testid="cast-room-code"
                    onClick={() => void handleCopy(roomId, 'code')}
                    className="inline-flex items-center gap-1.5 font-mono-tabular text-sm font-bold tracking-widest text-amber-300 hover:text-amber-200"
                    title="Copiar código de sala"
                  >
                    <span>{roomId}</span>
                    {copiedTarget === 'code' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  {tvConnected
                    ? `Señal sincronizada en vivo (${viewerCount > 0 ? viewerCount : 1} pantalla conectada)`
                    : 'Modo Ligero TV listo · Sincronización en vivo sin sobrecargar el navegador'}
                </p>
              </div>
            </div>

            <a
              href={stageUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="modal-open-tv-link"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
            >
              <Tv className="w-4 h-4" aria-hidden="true" />
              <span>Abrir Pantalla TV (Samsung / Cast)</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>

          {/* Samsung TV / Smart TV Zero-Black-Screen Quick Guide */}
          <div
            data-testid="samsung-tv-guide"
            className="rounded-xl bg-[#141A28] border border-slate-700/80 p-3.5 flex flex-col gap-2"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Cómo proyectar en Samsung TV / LG sin pantalla negra ni cierres</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-slate-300 leading-relaxed">
              <div className="rounded-lg bg-[#0B0E16] border border-slate-800 px-3 py-2">
                <p className="font-semibold text-white mb-0.5">Desde PC / Portátil → Samsung TV</p>
                <p>
                  1. Pulsa <strong className="text-emerald-300">Abrir Pantalla TV</strong> arriba.
                  <br />
                  2. En esa pestaña limpia usa Chrome{' '}
                  <strong className="text-slate-100">⋮ → Transmitir → Fuentes: Transmitir pestaña</strong>{' '}
                  (o <strong className="text-slate-100">Win + K</strong> / cable HDMI) y elige tu Samsung TV. Pulsa <strong className="text-slate-100">F11</strong>.
                </p>
              </div>
              <div className="rounded-lg bg-[#0B0E16] border border-slate-800 px-3 py-2">
                <p className="font-semibold text-white mb-0.5">Desde Tablet / Celular → Samsung TV</p>
                <p>
                  1. Activa <strong className="text-slate-100">Smart View / Emitir pantalla</strong> hacia tu Samsung TV y abre{' '}
                  <strong className="text-emerald-300">Pantalla TV</strong> en pantalla completa.
                  <br />
                  2. O proyecta desde el PC y maneja todo a distancia con el <strong className="text-sky-300">QR Control Remoto</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Live Cast Feedback Banner (Success / Anti-Black-Screen Auto-Recovery) */}
          {castFeedback && (
            <div
              role="status"
              data-testid="cast-feedback"
              data-cast-phase={castPhase}
              className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2.5 border ${
                isCastWarning
                  ? 'bg-amber-950/50 border-amber-500/50 text-amber-100'
                  : 'bg-emerald-950/50 border-emerald-500/45 text-emerald-100'
              }`}
            >
              {isCastWarning ? (
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <Cast className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{castFeedback}</span>
            </div>
          )}

          {/* Dual Cards: TV / Projector Output + Tablet / Smartphone Remote Controller */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Card 1: Secondary TV / Projector Screen + Guarded Chromecast Direct */}
            <div className="flex flex-col gap-3 p-4 rounded-xl bg-[#151A27] border border-slate-800/90">
              <div className="flex items-center gap-2.5">
                <Tv className="w-5 h-5 text-amber-300 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-white">Pantalla TV y Cast directo</h3>
                  <p className="text-[11px] text-slate-400">
                    Enlace TV, QR o Cast directo protegido para Chromecast
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <div className="w-28 h-28 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center overflow-hidden">
                  {tvQrDataUrl ? (
                    <img
                      src={tvQrDataUrl}
                      alt={`Código QR Pantalla TV sala ${roomId}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-500">QR TV</span>
                  )}
                </div>
                <div className="flex-1 flex flex-col gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(stageUrl, 'tv')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[#0E121B] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium transition-colors"
                  >
                    {copiedTarget === 'tv' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span className="text-emerald-300">Enlace TV copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copiar enlace TV</span>
                      </>
                    )}
                  </button>

                  {isCastActive ? (
                    <button
                      type="button"
                      onClick={onStopDirectCast}
                      data-testid="stop-cast-button"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 text-xs font-semibold transition-colors"
                    >
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {castPhase === 'connecting' ? 'Verificando TV...' : 'Desconectar Cast'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onStartDirectCast}
                      data-testid="native-cast-button"
                      title="Solo para Chromecast / Google TV. Incluye detección automática de pantalla negra para Samsung TV."
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[#1A2233] hover:bg-[#232D44] border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                    >
                      <Cast className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                      <span>
                        {castEnv.hasPresentationApi
                          ? 'Cast directo (Chromecast)'
                          : 'Verificar Cast directo'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                <strong className="text-slate-200">Protección Samsung TV:</strong> si un televisor no responde al Cast directo en 5s, MixTube cierra esa sesión sin cerrar la app para evitar pantallas negras.
              </p>
            </div>

            {/* Card 2: Remote Control for Tablet / Smartphone */}
            <div className="flex flex-col gap-3 p-4 rounded-xl bg-[#151A27] border border-slate-800/90">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-sky-300 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-white">Control Remoto Tablet / Móvil</h3>
                  <p className="text-[11px] text-slate-400">
                    Stream Deck táctil + Crossfader a distancia
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <div className="w-28 h-28 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center overflow-hidden">
                  {remoteQrDataUrl ? (
                    <img
                      src={remoteQrDataUrl}
                      alt={`Código QR Control Remoto sala ${roomId}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-500">QR Remoto</span>
                  )}
                </div>
                <div className="flex-1 flex flex-col gap-2 min-w-0">
                  <a
                    href={remoteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="modal-open-remote-link"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold transition-colors"
                  >
                    <span>Abrir Control Remoto</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy(remoteUrl, 'remote')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[#0E121B] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium transition-colors"
                  >
                    {copiedTarget === 'remote' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span className="text-emerald-300">Enlace remoto copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copiar enlace Remoto</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Escanea el QR con tu tablet o celular para mezclar, lanzar Scratch, AutoMix y Karaoke caminando por la sala mientras el PC proyecta a la TV.
              </p>
            </div>
          </div>

          {/* Quick Stage Layer Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={onToggleTvVisualizer}
              aria-pressed={showTvVisualizer}
              className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                showTvVisualizer
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                  : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Visualizador 2D</span>
              </span>
              <span className="font-bold">{showTvVisualizer ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleKaraoke}
              aria-pressed={karaokeEnabled}
              className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                karaokeEnabled
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                  : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Letras Karaoke</span>
              </span>
              <span className="font-bold">{karaokeEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTitles}
              aria-pressed={titlesEnabled}
              className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                titlesEnabled
                  ? 'bg-slate-800 border-slate-700 text-slate-100'
                  : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Títulos inferiores</span>
              <span className="font-bold">{titlesEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
