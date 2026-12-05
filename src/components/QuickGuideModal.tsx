import { X } from 'lucide-react';

interface QuickGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function QuickGuideModal({ open, onClose }: QuickGuideModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#131722] border border-slate-700/90 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-800">
          <h2 id="guide-title" className="font-display text-lg font-semibold text-white">
            Cómo hacer tu primera mezcla profesional
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía rápida"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <ol className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
          <li>
            <strong className="text-slate-100">1. Elige tus dos temas:</strong> Usa la biblioteca de YouTube para cargar una canción en el <span className="text-amber-400 font-medium">Plato A</span> y otra en el <span className="text-sky-400 font-medium">Plato B</span>, o pega una playlist completa.
          </li>
          <li>
            <strong className="text-slate-100">2. Sincroniza y pulsa Play:</strong> Pulsa <strong className="text-slate-100">SYNC</strong> en el plato entrante para igualar los BPM automáticamente y presiona <strong className="text-slate-100">Play</strong>.
          </li>
          <li>
            <strong className="text-slate-100">3. Crossfade de Audio y Video:</strong> Desliza el crossfader central o pulsa <strong className="text-slate-100">Transición suave</strong>. El video y el sonido se fundirán al mismo tiempo, y el rótulo profesional con título y autor aparecerá suavemente durante 1 minuto antes de desvanecerse.
          </li>
          <li>
            <strong className="text-slate-100">4. AutoMix sin esfuerzo:</strong> Activa <strong className="text-amber-300">AutoMix</strong> y elige un estilo (<strong className="text-slate-100">Fiesta Dinámica</strong>, <strong className="text-slate-100">Club Suave</strong> o <strong className="text-slate-100">Radio Express</strong>). La cabina pre-carga la siguiente canción, iguala los BPM, intercambia los graves (Bass-Swap) y termina la mezcla antes de los videos sugeridos finales de YouTube.
          </li>
        </ol>

        <div className="mt-5 pt-4 border-t border-slate-800">
          <h3 className="text-xs font-semibold text-slate-400 mb-2">Atajos de teclado</h3>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
            <div><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono-tabular text-slate-100">Q</kbd> Play / Pausa Plato A</div>
            <div><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono-tabular text-slate-100">P</kbd> Play / Pausa Plato B</div>
            <div><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono-tabular text-slate-100">← / →</kbd> Mover Crossfader</div>
            <div><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono-tabular text-slate-100">M</kbd> Transición automática</div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors"
          >
            Entendido, volver a la cabina
          </button>
        </div>
      </div>
    </div>
  );
}
