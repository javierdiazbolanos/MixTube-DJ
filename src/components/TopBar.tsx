import { Sparkles } from 'lucide-react';

export type ActiveSection = 'cabina' | 'karaoke' | 'biblioteca' | 'automix';

interface TopBarProps {
  activeSection: ActiveSection;
  onSelectSection: (section: ActiveSection) => void;
  autoMixEnabled: boolean;
  onToggleAutoMix: () => void;
  onOpenGuide: () => void;
}

export function TopBar({
  activeSection,
  onSelectSection,
  autoMixEnabled,
  onToggleAutoMix,
  onOpenGuide,
}: TopBarProps) {
  return (
    <header className="w-full border-b border-slate-800/80 bg-[#0B0D12]/95 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#cabina"
          onClick={(e) => {
            e.preventDefault();
            onSelectSection('cabina');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
        >
          MixTube DJ
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => onSelectSection('cabina')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'cabina'
                ? 'border-amber-400 text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Cabina
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('karaoke')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'karaoke'
                ? 'border-amber-400 text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Karaoke &amp; TV
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('automix')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'automix'
                ? 'border-amber-400 text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            AutoMix
          </button>
          <button
            type="button"
            onClick={() => onSelectSection('biblioteca')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeSection === 'biblioteca'
                ? 'border-amber-400 text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            Biblioteca YouTube
          </button>
          <button
            type="button"
            onClick={onOpenGuide}
            className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent text-slate-400 hover:text-slate-100 transition-colors"
          >
            Guía Rápida
          </button>
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onToggleAutoMix}
            aria-pressed={autoMixEnabled}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
              autoMixEnabled
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{autoMixEnabled ? 'AutoMix Activo' : 'Activar AutoMix'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
