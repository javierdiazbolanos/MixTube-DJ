import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';
import { buildAudiencePortalUrl } from '../lib/mixtube';

export interface StageQrOverlayProps {
  visible: boolean;
  roomId: string;
  rockolaCount?: number;
  karaokeCount?: number;
}

/**
 * Superposición discreta y nítida bajo demanda para mostrar el código QR del público
 * directamente en la pantalla de video o TV secundaria (se escala proporcionalmente con @container).
 */
export function StageQrOverlay({
  visible,
  roomId,
  rockolaCount = 0,
  karaokeCount = 0,
}: StageQrOverlayProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !roomId) return;
    let active = true;
    const url = buildAudiencePortalUrl(window.location.origin, roomId);
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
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
  }, [visible, roomId]);

  if (!visible) return null;

  return (
    <div
      data-testid="stage-qr-overlay"
      className="pointer-events-none absolute right-[2cqw] bottom-[2cqw] z-[25] flex items-center gap-[1.35cqw] rounded-[1.25cqw] bg-[#0B0D12]/48 backdrop-blur-md border border-white/18 p-[1.05cqw] shadow-[0_10px_30px_rgba(0,0,0,0.42)] max-w-[31cqw]"
    >
      <div
        data-testid="stage-qr-code-box"
        className="w-[9.4cqw] h-[9.4cqw] min-w-[66px] min-h-[66px] max-w-[140px] max-h-[140px] rounded-[0.75cqw] bg-white opacity-100 p-1.5 flex items-center justify-center shrink-0 shadow-sm"
      >
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`Código QR para pedir canciones en sala ${roomId}`}
            className="w-full h-full object-contain"
          />
        ) : (
          <QrCode className="w-8 h-8 text-slate-900" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0 pr-[0.4cqw]">
        <p className="font-display font-bold text-amber-300 leading-tight text-[clamp(11px,1.4cqw,20px)] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          Pide tu canción
        </p>
        <p className="text-white/95 leading-snug mt-0.5 text-[clamp(9.5px,1.08cqw,15px)] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          Escanea para <strong>Rockola</strong> o <strong>Karaoke</strong>
        </p>
        <p className="font-mono tabular-nums text-slate-200/90 mt-1 text-[clamp(8.5px,0.95cqw,13px)] drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
          Sala {roomId}
          {rockolaCount > 0 || karaokeCount > 0
            ? ` · ${rockolaCount} Rockola · ${karaokeCount} Karaoke`
            : ''}
        </p>
      </div>
    </div>
  );
}
