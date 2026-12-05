import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { DjEffectId } from '../utils/scratchPhysics';
import type { ScratchWaxPreset } from '../utils/scratchDsp';
import type { VideoTransitionMode } from '../types/dj';
import type { AudioInputSource, VisualizerStyle } from '../lib/mixtube/audioAnalyzerEngine';
import {
  enterStreamDeckFolder,
  resolveStreamDeckPage,
  stepBackStreamDeckPath,
  type StreamDeckAccent as EngineAccent,
  type StreamDeckIconId,
  type StreamDeckNode,
} from '../lib/mixtube/streamDeckEngine';

export type { StreamDeckIconId };
export type StreamDeckAccent = EngineAccent | 'amber';

export interface StreamDeckKeyProps {
  icon: StreamDeckIconId;
  label: string;
  sublabel?: string;
  active?: boolean;
  accent?: StreamDeckAccent;
  badgeText?: string;
  hotkeyLabel?: string;
  isFolder?: boolean;
  folderCount?: number;
  disabled?: boolean;
  compact?: boolean;
  testId?: string;
  onClick: () => void;
}

const ACCENT_RING: Record<
  StreamDeckAccent,
  { border: string; surface: string; label: string; thumbBg: string }
> = {
  gold: {
    border: 'border-amber-400/90',
    surface: 'bg-[#171510] shadow-[0_0_20px_-6px_rgba(245,196,68,0.45)]',
    label: 'text-amber-200',
    thumbBg: 'from-[#2A2210] via-[#17140D] to-[#0D0E13]',
  },
  amber: {
    border: 'border-amber-400/90',
    surface: 'bg-[#171510] shadow-[0_0_20px_-6px_rgba(245,196,68,0.45)]',
    label: 'text-amber-200',
    thumbBg: 'from-[#2A2210] via-[#17140D] to-[#0D0E13]',
  },
  sky: {
    border: 'border-sky-400/85',
    surface: 'bg-[#0F1722] shadow-[0_0_20px_-6px_rgba(56,189,248,0.4)]',
    label: 'text-sky-200',
    thumbBg: 'from-[#10253A] via-[#0E1622] to-[#0B0D13]',
  },
  emerald: {
    border: 'border-emerald-400/85',
    surface: 'bg-[#0E1A16] shadow-[0_0_20px_-6px_rgba(52,211,153,0.4)]',
    label: 'text-emerald-200',
    thumbBg: 'from-[#0E2920] via-[#0E1815] to-[#0B0D13]',
  },
  rose: {
    border: 'border-rose-400/85',
    surface: 'bg-[#1C1116] shadow-[0_0_20px_-6px_rgba(251,113,133,0.4)]',
    label: 'text-rose-200',
    thumbBg: 'from-[#2D141C] via-[#191015] to-[#0B0D13]',
  },
  violet: {
    border: 'border-violet-400/85',
    surface: 'bg-[#161322] shadow-[0_0_20px_-6px_rgba(167,139,250,0.4)]',
    label: 'text-violet-200',
    thumbBg: 'from-[#23193A] via-[#151220] to-[#0B0D13]',
  },
  slate: {
    border: 'border-slate-400/75',
    surface: 'bg-[#151923]',
    label: 'text-slate-100',
    thumbBg: 'from-[#1C2230] via-[#121620] to-[#0B0D13]',
  },
};

/**
 * Miniaturas gráficas LCD a todo color inspiradas en Elgato Stream Deck.
 * Cada tecla muestra una escena visual inmediatamente reconocible sin leer texto pequeño.
 */
export function StreamDeckArt({ icon, active }: { icon: StreamDeckIconId; active?: boolean }) {
  switch (icon) {
    case 'back':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="10" width="52" height="28" rx="7" fill="#1E2534" stroke="#475569" strokeWidth="1.5" />
          <path d="M46 24 H27 M34 17 L26 24 L34 31" fill="none" stroke="#F8FAFC" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'mix_now':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="24" cy="21" r="14" fill="#181A22" stroke="#F59E0B" strokeWidth="2.4" />
          <circle cx="24" cy="21" r="5" fill="#F59E0B" fillOpacity={active ? '1' : '0.85'} />
          <circle cx="24" cy="21" r="1.8" fill="#0B0D12" />
          <circle cx="56" cy="21" r="14" fill="#181A22" stroke="#38BDF8" strokeWidth="2.4" />
          <circle cx="56" cy="21" r="5" fill="#38BDF8" fillOpacity={active ? '1' : '0.85'} />
          <circle cx="56" cy="21" r="1.8" fill="#0B0D12" />
          <path d="M18 40 H62" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          <rect x="34" y="35" width="12" height="10" rx="2.5" fill="#F8FAFC" />
          <path d="M40 37 V43" stroke="#0B0D12" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'automix':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="sd2-auto" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="50%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>
          <path
            d="M23 16 C13 16 12 34 23 34 C33 34 47 16 57 16 C68 16 67 34 57 34 C47 34 33 16 23 16 Z"
            fill="none"
            stroke="url(#sd2-auto)"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <circle cx="23" cy="25" r="2.8" fill="#FBBF24" />
          <circle cx="57" cy="25" r="2.8" fill="#38BDF8" />
          <path d="M40 4 L41.8 9 L47 10.8 L41.8 12.6 L40 17.5 L38.2 12.6 L33 10.8 L38.2 9 Z" fill="#FDE047" />
        </svg>
      );

    case 'folder_fx':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M12 13 C12 10.8 13.8 9 16 9 H31 L36 14 H64 C66.2 14 68 15.8 68 18 V37 C68 39.2 66.2 41 64 41 H16 C13.8 41 12 39.2 12 37 Z" fill="#1C1929" stroke="#A78BFA" strokeWidth="1.8" />
          <path d="M42 18 L34 28 H41 L38 37 L48 25 H41 Z" fill="#FBBF24" />
          <circle cx="24" cy="28" r="3" fill="#38BDF8" fillOpacity="0.8" />
          <circle cx="57" cy="28" r="3" fill="#FB7185" fillOpacity="0.8" />
        </svg>
      );

    case 'folder_transitions':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="10" width="32" height="24" rx="4" fill="#F59E0B" fillOpacity="0.24" stroke="#F59E0B" strokeWidth="1.8" />
          <rect x="36" y="14" width="32" height="24" rx="4" fill="#38BDF8" fillOpacity="0.24" stroke="#38BDF8" strokeWidth="1.8" />
          <path d="M35 26 H45 M42 22 L46 26 L42 30" fill="none" stroke="#F8FAFC" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'folder_stage':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <polygon points="18,9 32,9 26,38 10,38" fill="#F59E0B" fillOpacity="0.22" />
          <polygon points="48,9 62,9 70,38 54,38" fill="#38BDF8" fillOpacity="0.22" />
          <rect x="22" y="13" width="36" height="22" rx="3.5" fill="#0F1420" stroke="#F2C94C" strokeWidth="1.8" />
          <path d="M32 39 H48" stroke="#94A3B8" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="40" cy="24" r="5" fill="#F2C94C" fillOpacity="0.85" />
        </svg>
      );

    case 'folder_audio':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path
            d="M8 26 Q 16 10, 24 26 T 40 26 T 56 26 T 72 26"
            fill="none"
            stroke="#F2C94C"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M8 26 Q 16 38, 24 26 T 40 26 T 56 26 T 72 26"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.8"
            strokeOpacity="0.7"
            strokeLinecap="round"
          />
          <rect x="20" y="34" width="4" height="7" rx="1.5" fill="#F2C94C" fillOpacity="0.65" />
          <rect x="29" y="30" width="4" height="11" rx="1.5" fill="#F2C94C" fillOpacity="0.85" />
          <rect x="38" y="27" width="4" height="14" rx="1.5" fill="#38BDF8" />
          <rect x="47" y="31" width="4" height="10" rx="1.5" fill="#38BDF8" fillOpacity="0.8" />
          <rect x="56" y="35" width="4" height="6" rx="1.5" fill="#34D399" fillOpacity="0.7" />
        </svg>
      );

    case 'folder_karaoke_tools':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="13" y="10" width="54" height="28" rx="6" fill="#1A1812" stroke="#F2C94C" strokeWidth="1.6" />
          <rect x="21" y="17" width="38" height="4" rx="2" fill="#F2C94C" />
          <rect x="25" y="24" width="30" height="3.5" rx="1.7" fill="#94A3B8" />
          <circle cx="57" cy="31" r="5" fill="#38BDF8" />
          <path d="M55 31 H59 M57 29 V33" stroke="#0B0D12" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'karaoke':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="15" y="8" width="13" height="19" rx="6.5" fill="#F2C94C" />
          <path d="M12 20 C12 28 31 28 31 20" fill="none" stroke="#E2E8F0" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M21.5 27 V38 M15 38 H28" stroke="#E2E8F0" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="38" y="11" width="28" height="5" rx="2.5" fill="#F2C94C" />
          <rect x="38" y="21" width="22" height="4" rx="2" fill="#94A3B8" />
          <rect x="38" y="30" width="16" height="3.5" rx="1.7" fill="#64748B" />
        </svg>
      );

    case 'mic':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="40" cy="24" r="19" fill={active ? '#34D399' : '#64748B'} fillOpacity={active ? '0.16' : '0.08'} />
          <rect x="33" y="7" width="14" height="20" rx="7" fill={active ? '#34D399' : '#CBD5E1'} />
          <path d="M27 21 C27 30 53 30 53 21" fill="none" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M40 29 V39 M32 39 H48" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'super_scratch':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="40" cy="24" r="17" fill="#141822" stroke="#F59E0B" strokeWidth="2.4" />
          <circle cx="40" cy="24" r="11.5" fill="none" stroke="#475569" strokeWidth="1.2" strokeDasharray="4 3" />
          <circle cx="40" cy="24" r="6" fill="#F59E0B" />
          <circle cx="40" cy="24" r="2" fill="#0B0D12" />
          <path d="M13 15 C18 8 24 6 30 6" fill="none" stroke="#FDE047" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M67 33 C62 40 56 42 50 42" fill="none" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'riser_drop':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="33" width="6" height="8" rx="1.5" fill="#38BDF8" />
          <rect x="22" y="27" width="6" height="14" rx="1.5" fill="#60A5FA" />
          <rect x="32" y="21" width="6" height="20" rx="1.5" fill="#818CF8" />
          <rect x="42" y="14" width="6" height="27" rx="1.5" fill="#A78BFA" />
          <rect x="52" y="8" width="6" height="33" rx="1.5" fill="#F2C94C" />
          <path d="M61 18 L69 9 M69 9 H62 M69 9 V16" stroke="#F2C94C" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'brake':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="36" cy="24" r="16" fill="#18131A" stroke="#FB7185" strokeWidth="2.4" />
          <rect x="31" y="19" width="10" height="10" rx="2" fill="#FB7185" />
          <path d="M56 12 C64 17 64 31 56 36" fill="none" stroke="#FDA4AF" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case 'siren':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M16 21 L42 11 V35 L16 25 Z" fill="#F43F5E" />
          <rect x="13" y="20" width="5" height="7" rx="2" fill="#FDA4AF" />
          <path d="M23 27 L26 38 H19 L17 26" fill="#E2E8F0" />
          <path d="M49 17 C54 20 54 26 49 29" fill="none" stroke="#F2C94C" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M56 12 C63 17 63 29 56 34" fill="none" stroke="#FDE047" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'strobe_echo':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="24" cy="24" r="10" fill="#38BDF8" fillOpacity="0.25" stroke="#38BDF8" strokeWidth="2" />
          <circle cx="40" cy="24" r="12" fill="#38BDF8" fillOpacity="0.4" stroke="#7DD3FC" strokeWidth="2" />
          <circle cx="56" cy="24" r="10" fill="#F2C94C" fillOpacity="0.55" stroke="#FDE047" strokeWidth="2" />
        </svg>
      );

    case 'space_filter':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <ellipse cx="40" cy="24" rx="25" ry="9" fill="none" stroke="#A78BFA" strokeWidth="2.2" transform="rotate(-14 40 24)" />
          <ellipse cx="40" cy="24" rx="17" ry="6" fill="none" stroke="#38BDF8" strokeWidth="1.8" transform="rotate(14 40 24)" />
          <circle cx="40" cy="24" r="5" fill="#F2C94C" />
        </svg>
      );

    case 'wax_preset':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="40" cy="24" r="16" fill="#181D29" stroke="#CBD5E1" strokeWidth="1.8" />
          <circle cx="40" cy="24" r="7" fill="#F2C94C" />
          <circle cx="40" cy="24" r="2" fill="#0B0D12" />
        </svg>
      );

    case 'trans_dissolve':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="10" width="36" height="28" rx="4" fill="#F59E0B" fillOpacity="0.45" />
          <rect x="32" y="10" width="36" height="28" rx="4" fill="#38BDF8" fillOpacity="0.45" />
        </svg>
      );

    case 'trans_wipe':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="10" width="56" height="28" rx="4" fill="#181E2C" stroke="#475569" strokeWidth="1.5" />
          <path d="M12 14 C12 11.8 13.8 10 16 10 H40 V38 H16 C13.8 38 12 36.2 12 34 Z" fill="#F59E0B" fillOpacity="0.55" />
          <path d="M40 10 H64 C66.2 10 68 11.8 68 14 V34 C68 36.2 66.2 38 64 38 H40 Z" fill="#38BDF8" fillOpacity="0.4" />
          <line x1="40" y1="8" x2="40" y2="40" stroke="#F8FAFC" strokeWidth="2.5" />
        </svg>
      );

    case 'trans_zoom':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="9" width="56" height="30" rx="4" fill="#161C29" stroke="#38BDF8" strokeWidth="1.5" />
          <rect x="24" y="15" width="32" height="18" rx="3" fill="#F2C94C" fillOpacity="0.35" stroke="#F2C94C" strokeWidth="2" />
        </svg>
      );

    case 'trans_cut':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <polygon points="12,10 42,10 34,38 12,38" fill="#F59E0B" fillOpacity="0.65" />
          <polygon points="46,10 68,10 68,38 38,38" fill="#38BDF8" fillOpacity="0.65" />
        </svg>
      );

    case 'dur_fast':
    case 'dur_club':
    case 'dur_smooth': {
      const txt = icon === 'dur_fast' ? '5s' : icon === 'dur_club' ? '8s' : '12s';
      const col = icon === 'dur_fast' ? '#FB7185' : icon === 'dur_club' ? '#F2C94C' : '#38BDF8';
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="40" cy="24" r="17" fill="#121722" stroke={col} strokeWidth="2.2" />
          <text x="40" y="29" textAnchor="middle" fill="#F8FAFC" fontSize="14" fontWeight="700" fontFamily="monospace">
            {txt}
          </text>
        </svg>
      );
    }

    case 'cast_tv':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M16 17 V12 C16 10 17.8 8.5 20 8.5 H60 C62.2 8.5 64 10 64 12 V36 C64 38 62.2 39.5 60 39.5 H46" fill="none" stroke="#34D399" strokeWidth="3" strokeLinecap="round" />
          <rect x="23" y="13.5" width="34" height="15" rx="2" fill="#38BDF8" fillOpacity="0.16" />
          <path d="M16 36.5 A3 3 0 0 1 19 39.5 H16 Z" fill="#34D399" />
          <path d="M16 30 A9.5 9.5 0 0 1 25.5 39.5" fill="none" stroke="#34D399" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M16 23.5 A16 16 0 0 1 32 39.5" fill="none" stroke="#6EE7B7" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'qr_code':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="21" y="7" width="14" height="14" rx="2" fill="none" stroke="#F2C94C" strokeWidth="2.5" />
          <rect x="25.5" y="11.5" width="5" height="5" fill="#F2C94C" />
          <rect x="45" y="7" width="14" height="14" rx="2" fill="none" stroke="#F2C94C" strokeWidth="2.5" />
          <rect x="49.5" y="11.5" width="5" height="5" fill="#F2C94C" />
          <rect x="21" y="27" width="14" height="14" rx="2" fill="none" stroke="#F2C94C" strokeWidth="2.5" />
          <rect x="25.5" y="31.5" width="5" height="5" fill="#F2C94C" />
          <rect x="45" y="27" width="5" height="5" fill="#38BDF8" />
          <rect x="54" y="27" width="5" height="5" fill="#E2E8F0" />
          <rect x="45" y="36" width="14" height="5" fill="#38BDF8" />
        </svg>
      );

    case 'titles':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="12" y="8" width="56" height="32" rx="4" fill="#151B28" stroke="#38BDF8" strokeWidth="1.8" />
          <rect x="18" y="26" width="44" height="9" rx="2" fill="#0B0F19" />
          <rect x="22" y="29" width="24" height="3" rx="1.5" fill="#F2C94C" />
          <rect x="49" y="29" width="9" height="3" rx="1.5" fill="#38BDF8" />
        </svg>
      );

    case 'visualizer':
    case 'wave_bars':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="23" width="6" height="17" rx="2" fill="#38BDF8" />
          <rect x="24" y="14" width="6" height="26" rx="2" fill="#818CF8" />
          <rect x="34" y="8" width="6" height="32" rx="2" fill="#F2C94C" />
          <rect x="44" y="16" width="6" height="24" rx="2" fill="#34D399" />
          <rect x="54" y="22" width="6" height="18" rx="2" fill="#38BDF8" />
          <rect x="34" y="4" width="6" height="2" rx="1" fill="#FEF08A" />
        </svg>
      );

    case 'wave_hybrid':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="16" y="28" width="5" height="12" rx="1.5" fill="#F2C94C" fillOpacity="0.45" />
          <rect x="26" y="22" width="5" height="18" rx="1.5" fill="#F2C94C" fillOpacity="0.65" />
          <rect x="36" y="16" width="5" height="24" rx="1.5" fill="#38BDF8" fillOpacity="0.7" />
          <rect x="46" y="21" width="5" height="19" rx="1.5" fill="#38BDF8" fillOpacity="0.55" />
          <rect x="56" y="27" width="5" height="13" rx="1.5" fill="#F2C94C" fillOpacity="0.45" />
          <path d="M10 26 Q 22 8, 34 26 T 58 26 T 70 22" fill="none" stroke="#FDE047" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'wave_ribbon':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M8 25 C20 6, 30 42, 42 22 C52 8, 62 36, 72 20" fill="none" stroke="#F2C94C" strokeWidth="3" strokeLinecap="round" />
          <path d="M8 25 C20 38, 30 10, 42 26 C52 38, 62 12, 72 26" fill="none" stroke="#38BDF8" strokeWidth="2" strokeOpacity="0.8" strokeLinecap="round" />
        </svg>
      );

    case 'audio_song':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="30" cy="31" r="7" fill="#F2C94C" />
          <path d="M37 31 V12 L56 9 V27" fill="none" stroke="#F2C94C" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="50" cy="28" r="6" fill="#38BDF8" />
        </svg>
      );

    case 'audio_mic':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="26" y="9" width="12" height="18" rx="6" fill="#34D399" />
          <path d="M21 21 C21 29 43 29 43 21 M32 28 V37 M26 37 H38" fill="none" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M48 18 C52 21 52 27 48 30 M54 14 C60 19 60 29 54 34" fill="none" stroke="#34D399" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'audio_tab':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="13" y="9" width="54" height="30" rx="4" fill="#131B2A" stroke="#38BDF8" strokeWidth="2" />
          <polygon points="34,17 49,24 34,31" fill="#F2C94C" />
          <path d="M55 18 C58 20 58 28 55 30" fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'mute_master':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M18 19 H27 L38 11 V37 L27 29 H18 Z" fill={active ? '#FB7185' : '#94A3B8'} />
          <path d="M47 18 L59 30 M59 18 L47 30" stroke="#FB7185" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case 'tournament':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M28 10 H52 V20 C52 27 46 31 40 31 C34 31 28 27 28 20 Z" fill="#F2C94C" />
          <path d="M28 14 H21 C21 20 24 23 28 23 M52 14 H59 C59 20 56 23 52 23" fill="none" stroke="#F59E0B" strokeWidth="2.2" />
          <path d="M40 31 V38 M32 38 H48" stroke="#FDE047" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'fullscreen':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <path d="M18 19 V12 H26 M62 19 V12 H54 M18 29 V36 H26 M62 29 V36 H54" fill="none" stroke="#E2E8F0" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'next_singer':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <circle cx="30" cy="17" r="7" fill="#F2C94C" />
          <path d="M18 37 C18 29 42 29 42 37" fill="#F59E0B" />
          <path d="M49 15 L63 24 L49 33 Z" fill="#38BDF8" />
        </svg>
      );

    case 'font_normal':
    case 'font_large':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <text
            x="40"
            y="31"
            textAnchor="middle"
            fill={icon === 'font_large' ? '#F2C94C' : '#E2E8F0'}
            fontSize={icon === 'font_large' ? '24' : '16'}
            fontWeight="700"
          >
            Aa
          </text>
        </svg>
      );

    case 'sync_minus':
    case 'sync_plus':
    case 'sync_reset': {
      const label = icon === 'sync_minus' ? '-0.5s' : icon === 'sync_plus' ? '+0.5s' : '0.0s';
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="11" width="52" height="26" rx="6" fill="#141925" stroke="#38BDF8" strokeWidth="1.6" />
          <text x="40" y="28.5" textAnchor="middle" fill="#F8FAFC" fontSize="13" fontWeight="700" fontFamily="monospace">
            {label}
          </text>
        </svg>
      );
    }

    case 'simple_karaoke':
      return (
        <svg viewBox="0 0 80 48" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="9" width="52" height="30" rx="6" fill="#17140D" stroke="#F2C94C" strokeWidth="1.8" />
          <circle cx="30" cy="24" r="6" fill="#F2C94C" />
          <rect x="42" y="18" width="16" height="4" rx="2" fill="#F8FAFC" />
          <rect x="42" y="26" width="12" height="3.5" rx="1.7" fill="#94A3B8" />
        </svg>
      );
  }
}

/**
 * Tecla LCD táctil individual estilo Elgato Stream Deck (miniatura visual + bisel físico + carpeta multinivel).
 */
export function StreamDeckKeycap({
  icon,
  label,
  sublabel,
  active = false,
  accent = 'gold',
  badgeText,
  hotkeyLabel,
  isFolder = false,
  folderCount,
  disabled = false,
  compact = false,
  testId,
  onClick,
}: StreamDeckKeyProps) {
  const accentStyle = ACCENT_RING[accent] ?? ACCENT_RING.gold;
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={!isFolder ? active : undefined}
      aria-haspopup={isFolder ? 'menu' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={`group relative flex flex-col items-stretch justify-between rounded-xl border transition-all duration-150 select-none active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed overflow-hidden text-left ${
        compact ? 'min-h-[86px] p-1.5' : 'min-h-[102px] p-1.5'
      } ${
        active
          ? `${accentStyle.border} ${accentStyle.surface}`
          : 'border-slate-800/90 bg-[#10131B] hover:border-slate-600/90 hover:bg-[#151A26]'
      }`}
    >
      {/* Recessed LCD Thumbnail Canvas */}
      <div
        className={`relative w-full h-12 sm:h-13 rounded-lg bg-gradient-to-b ${accentStyle.thumbBg} border border-white/[0.04] flex items-center justify-center px-1.5 py-1 overflow-hidden`}
      >
        {hotkeyLabel && (
          <span className="pointer-events-none absolute top-1 left-1.5 text-[9px] font-mono-tabular text-slate-500 leading-none">
            {hotkeyLabel}
          </span>
        )}

        {badgeText && (
          <span
            className={`pointer-events-none absolute top-1 right-1 px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide leading-none ${
              active
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-950/80 text-slate-300 border border-white/10'
            }`}
          >
            {badgeText}
          </span>
        )}

        {isFolder && !badgeText && (
          <span
            className="pointer-events-none absolute top-1 right-1 inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-slate-950/80 border border-white/10 text-[9px] font-mono-tabular text-slate-300 leading-none"
            aria-hidden="true"
          >
            {typeof folderCount === 'number' ? folderCount : ''}
            <ChevronRight className="w-2.5 h-2.5 text-amber-300" />
          </span>
        )}

        <div className="w-16 h-10 flex items-center justify-center transition-transform duration-150 group-hover:scale-105">
          <StreamDeckArt icon={icon} active={active} />
        </div>
      </div>

      {/* Crisp Key Title & Subtitle */}
      <div className="w-full px-1 pt-1.5 pb-0.5 leading-tight">
        <div
          className={`text-[11px] sm:text-xs font-semibold truncate ${
            active ? accentStyle.label : 'text-slate-100 group-hover:text-white'
          }`}
        >
          {label}
        </div>
        {sublabel && (
          <div className="text-[10px] text-slate-400 truncate mt-0.5">{sublabel}</div>
        )}
      </div>
    </button>
  );
}

export interface StreamDeckPadBarProps {
  autoMixEnabled: boolean;
  karaokeEnabled: boolean;
  titlesEnabled: boolean;
  showTvVisualizer: boolean;
  micActive: boolean;
  masterMuted: boolean;
  tvConnected: boolean;
  qrOnStageVisible: boolean;
  viewerCount: number;
  waitingSingersCount: number;
  activeFx: DjEffectId | null;
  scratchWaxPreset: ScratchWaxPreset;
  transitionMode: VideoTransitionMode;
  transitionSeconds: number;
  isAutoTransitioning: boolean;
  audioInputSource: AudioInputSource;
  visualizerStyle: VisualizerStyle;
  karaokeSize: 'normal' | 'large';
  karaokeSyncOffset: number;
  onMixNow: () => void;
  onToggleAutoMix: () => void;
  onToggleKaraoke: () => void;
  onToggleTitles: () => void;
  onToggleVisualizer: () => void;
  onTriggerFx: (fx: DjEffectId) => void;
  onCycleScratchWax: () => void;
  onChangeTransitionMode: (mode: VideoTransitionMode) => void;
  onChangeTransitionSeconds: (sec: number) => void;
  onOpenCastModal: () => void;
  onOpenAudienceQrModal: () => void;
  onToggleMic: () => void;
  onToggleMasterMute: () => void;
  onSelectAudioInputSource: (src: AudioInputSource) => void;
  onSelectVisualizerStyle: (style: VisualizerStyle) => void;
  onOpenTournament: () => void;
  onEnterSimpleKaraoke: () => void;
  onLaunchNextSinger: () => void;
  onChangeKaraokeSize: (size: 'normal' | 'large') => void;
  onChangeKaraokeSyncOffset: (offsetSec: number) => void;
}

/**
 * Consola táctil multinivel inspirada en Elgato Stream Deck (1, 2 y 3 niveles).
 * Reduce drásticamente la fatiga visual al agrupar acciones secundarias dentro de carpetas
 * visuales con miniaturas claras y retorno instantáneo en 1 toque.
 */
export function StreamDeckPadBar(props: StreamDeckPadBarProps) {
  const [folderPath, setFolderPath] = useState<string[]>([]);

  const rootNodes: StreamDeckNode[] = useMemo(
    () => [
      {
        kind: 'action',
        id: 'mix_now',
        actionId: 'mix_now',
        label: props.isAutoTransitioning ? 'Mezclando...' : 'Mezclar Ya',
        sublabel: 'Cruzar A ↔ B',
        icon: 'mix_now',
        accent: 'sky',
        active: props.isAutoTransitioning,
        testId: 'sd-key-mix',
      },
      {
        kind: 'action',
        id: 'automix',
        actionId: 'automix',
        label: 'AutoMix',
        sublabel: props.autoMixEnabled ? 'DJ en vivo' : 'Mezcla auto',
        icon: 'automix',
        accent: 'gold',
        active: props.autoMixEnabled,
        badgeText: props.autoMixEnabled ? 'ON' : undefined,
        testId: 'sd-key-automix',
      },
      {
        kind: 'folder',
        id: 'fx',
        label: 'Efectos DJ',
        sublabel: props.activeFx ? 'FX activo' : 'Scratch · Drops',
        icon: 'folder_fx',
        accent: 'violet',
        active: Boolean(props.activeFx),
        testId: 'sd-folder-fx',
        children: [
          {
            kind: 'action',
            id: 'fx_scratch',
            actionId: 'fx:super_scratch',
            label: 'Scratch',
            sublabel: 'Batalla vinilo',
            icon: 'super_scratch',
            accent: 'gold',
            active: props.activeFx === 'super_scratch',
            testId: 'sd-key-scratch',
          },
          {
            kind: 'action',
            id: 'fx_riser',
            actionId: 'fx:riser_drop',
            label: 'Riser Drop',
            sublabel: 'Subida club',
            icon: 'riser_drop',
            accent: 'violet',
            active: props.activeFx === 'riser_drop',
            testId: 'sd-key-riser',
          },
          {
            kind: 'action',
            id: 'fx_brake',
            actionId: 'fx:brake',
            label: 'Freno Vinilo',
            sublabel: 'Parada + pausa',
            icon: 'brake',
            accent: 'rose',
            active: props.activeFx === 'brake',
            testId: 'sd-key-brake',
          },
          {
            kind: 'action',
            id: 'fx_siren',
            actionId: 'fx:siren',
            label: 'Sirena Club',
            sublabel: 'Disparo DJ',
            icon: 'siren',
            accent: 'rose',
            active: props.activeFx === 'siren',
            testId: 'sd-key-siren',
          },
          {
            kind: 'action',
            id: 'fx_strobe',
            actionId: 'fx:strobe_echo',
            label: 'Strobe Echo',
            sublabel: 'Pulso eco',
            icon: 'strobe_echo',
            accent: 'sky',
            active: props.activeFx === 'strobe_echo',
            testId: 'sd-key-strobe',
          },
          {
            kind: 'action',
            id: 'fx_space',
            actionId: 'fx:space_filter',
            label: 'Filtro Espacio',
            sublabel: 'Atmósfera',
            icon: 'space_filter',
            accent: 'violet',
            active: props.activeFx === 'space_filter',
            testId: 'sd-key-space',
          },
          {
            kind: 'action',
            id: 'fx_wax',
            actionId: 'cycle_wax',
            label: `Vinilo ${props.scratchWaxPreset.toUpperCase()}`,
            sublabel: 'Cambiar sample',
            icon: 'wax_preset',
            accent: 'gold',
            testId: 'sd-key-wax',
          },
        ],
      },
      {
        kind: 'folder',
        id: 'transitions',
        label: 'Transiciones',
        sublabel: `${
          props.transitionMode === 'dissolve'
            ? 'Disolver'
            : props.transitionMode === 'wipe'
              ? 'Cortinilla'
              : props.transitionMode === 'zoom'
                ? 'Zoom'
                : 'Corte'
        } · ${props.transitionSeconds}s`,
        icon: 'folder_transitions',
        accent: 'sky',
        testId: 'sd-folder-transitions',
        children: [
          {
            kind: 'action',
            id: 'tr_dissolve',
            actionId: 'trans:dissolve',
            label: 'Disolver',
            sublabel: 'Fundido suave',
            icon: 'trans_dissolve',
            accent: 'gold',
            active: props.transitionMode === 'dissolve',
            testId: 'sd-key-trans-dissolve',
          },
          {
            kind: 'action',
            id: 'tr_wipe',
            actionId: 'trans:wipe',
            label: 'Cortinilla',
            sublabel: 'Barrido lateral',
            icon: 'trans_wipe',
            accent: 'sky',
            active: props.transitionMode === 'wipe',
            testId: 'sd-key-trans-wipe',
          },
          {
            kind: 'action',
            id: 'tr_zoom',
            actionId: 'trans:zoom',
            label: 'Zoom',
            sublabel: 'Acercamiento',
            icon: 'trans_zoom',
            accent: 'violet',
            active: props.transitionMode === 'zoom',
            testId: 'sd-key-trans-zoom',
          },
          {
            kind: 'action',
            id: 'tr_cut',
            actionId: 'trans:cut',
            label: 'Corte',
            sublabel: 'Cambio directo',
            icon: 'trans_cut',
            accent: 'rose',
            active: props.transitionMode === 'cut',
            testId: 'sd-key-trans-cut',
          },
          {
            kind: 'action',
            id: 'dur_5',
            actionId: 'dur:5',
            label: 'Rápida 5s',
            sublabel: 'Mezcla ágil',
            icon: 'dur_fast',
            accent: 'rose',
            active: props.transitionSeconds === 5,
            testId: 'sd-key-dur-5',
          },
          {
            kind: 'action',
            id: 'dur_8',
            actionId: 'dur:8',
            label: 'Club 8s',
            sublabel: 'Estándar DJ',
            icon: 'dur_club',
            accent: 'gold',
            active: props.transitionSeconds === 8,
            testId: 'sd-key-dur-8',
          },
          {
            kind: 'action',
            id: 'dur_12',
            actionId: 'dur:12',
            label: 'Suave 12s',
            sublabel: 'Larga progresiva',
            icon: 'dur_smooth',
            accent: 'sky',
            active: props.transitionSeconds === 12,
            testId: 'sd-key-dur-12',
          },
        ],
      },
      {
        kind: 'folder',
        id: 'stage',
        label: 'Escenario & TV',
        sublabel: props.tvConnected ? 'TV conectada' : 'Cast · QR · TV',
        icon: 'folder_stage',
        accent: 'emerald',
        active: props.tvConnected || props.qrOnStageVisible,
        testId: 'sd-folder-stage',
        children: [
          {
            kind: 'action',
            id: 'stage_cast',
            actionId: 'cast_modal',
            label: 'Cast / TV',
            sublabel: props.tvConnected ? `${props.viewerCount || 1} pantalla` : 'Proyectar TV',
            icon: 'cast_tv',
            accent: 'emerald',
            active: props.tvConnected,
            badgeText: props.tvConnected ? 'TV' : undefined,
            testId: 'sd-key-cast',
          },
          {
            kind: 'action',
            id: 'stage_qr',
            actionId: 'qr_modal',
            label: 'QR Público',
            sublabel: props.qrOnStageVisible ? 'Visible en TV' : 'Rockola + Voz',
            icon: 'qr_code',
            accent: 'gold',
            active: props.qrOnStageVisible,
            testId: 'sd-key-qr',
          },
          {
            kind: 'action',
            id: 'stage_titles',
            actionId: 'toggle_titles',
            label: 'Rótulos',
            sublabel: props.titlesEnabled ? 'Visibles' : 'Ocultos',
            icon: 'titles',
            accent: 'sky',
            active: props.titlesEnabled,
            badgeText: props.titlesEnabled ? 'ON' : undefined,
            testId: 'sd-key-titles',
          },
          {
            kind: 'action',
            id: 'stage_viz',
            actionId: 'toggle_viz',
            label: 'Onda Visual',
            sublabel: props.showTvVisualizer ? 'Activa abajo' : 'Apagada',
            icon: 'visualizer',
            accent: 'gold',
            active: props.showTvVisualizer,
            badgeText: props.showTvVisualizer ? 'ON' : undefined,
            testId: 'sd-key-viz',
          },
          {
            kind: 'action',
            id: 'stage_tournament',
            actionId: 'open_tournament',
            label: 'Torneo',
            sublabel: 'Aplausómetro',
            icon: 'tournament',
            accent: 'gold',
            testId: 'sd-key-tournament',
          },
          {
            kind: 'folder',
            id: 'karaoke_tools',
            label: 'Ajustes Karaoke',
            sublabel: 'Nivel 3 · Letras',
            icon: 'folder_karaoke_tools',
            accent: 'gold',
            active: props.karaokeEnabled,
            testId: 'sd-folder-karaoke-tools',
            children: [
              {
                kind: 'action',
                id: 'kar_next',
                actionId: 'next_singer',
                label: 'Sig. Cantante',
                sublabel:
                  props.waitingSingersCount > 0
                    ? `${props.waitingSingersCount} en fila`
                    : 'Sin espera',
                icon: 'next_singer',
                accent: 'gold',
                disabled: props.waitingSingersCount === 0,
                testId: 'sd-key-next-singer',
              },
              {
                kind: 'action',
                id: 'kar_normal',
                actionId: 'kar_size:normal',
                label: 'Letra Normal',
                sublabel: 'Tamaño estándar',
                icon: 'font_normal',
                accent: 'slate',
                active: props.karaokeSize === 'normal',
                testId: 'sd-key-font-normal',
              },
              {
                kind: 'action',
                id: 'kar_large',
                actionId: 'kar_size:large',
                label: 'Letra Grande',
                sublabel: 'Para proyector',
                icon: 'font_large',
                accent: 'gold',
                active: props.karaokeSize === 'large',
                testId: 'sd-key-font-large',
              },
              {
                kind: 'action',
                id: 'kar_sync_m',
                actionId: 'kar_sync:-0.5',
                label: 'Atrasar -0.5s',
                sublabel: `Actual ${props.karaokeSyncOffset.toFixed(1)}s`,
                icon: 'sync_minus',
                accent: 'sky',
                testId: 'sd-key-sync-minus',
              },
              {
                kind: 'action',
                id: 'kar_sync_p',
                actionId: 'kar_sync:+0.5',
                label: 'Adelantar +0.5s',
                sublabel: `Actual ${props.karaokeSyncOffset.toFixed(1)}s`,
                icon: 'sync_plus',
                accent: 'sky',
                testId: 'sd-key-sync-plus',
              },
              {
                kind: 'action',
                id: 'kar_sync_0',
                actionId: 'kar_sync:0',
                label: 'Sincro 0.0s',
                sublabel: 'Restablecer',
                icon: 'sync_reset',
                accent: 'slate',
                testId: 'sd-key-sync-reset',
              },
              {
                kind: 'action',
                id: 'kar_simple',
                actionId: 'simple_karaoke',
                label: 'Vista Fácil',
                sublabel: 'Solo Karaoke',
                icon: 'simple_karaoke',
                accent: 'gold',
                testId: 'sd-key-simple-karaoke',
              },
            ],
          },
          {
            kind: 'action',
            id: 'stage_simple_kar',
            actionId: 'simple_karaoke',
            label: 'Modo Karaoke',
            sublabel: 'Vista sin fatiga',
            icon: 'simple_karaoke',
            accent: 'gold',
            testId: 'sd-key-stage-karaoke',
          },
        ],
      },
      {
        kind: 'folder',
        id: 'audio_wave',
        label: 'Audio y Onda',
        sublabel:
          props.audioInputSource === 'tab_audio'
            ? 'Video FFT real'
            : props.audioInputSource === 'mic'
              ? 'Micrófono FFT'
              : 'Sincro canción',
        icon: 'folder_audio',
        accent: 'gold',
        active: props.audioInputSource !== 'song_sync',
        testId: 'sd-folder-audio',
        children: [
          {
            kind: 'action',
            id: 'src_song',
            actionId: 'audio_src:song_sync',
            label: 'Onda Canción',
            sublabel: 'BPM + EQ + Groove',
            icon: 'audio_song',
            accent: 'gold',
            active: props.audioInputSource === 'song_sync',
            badgeText: props.audioInputSource === 'song_sync' ? 'ACTIVA' : undefined,
            testId: 'sd-key-src-song',
          },
          {
            kind: 'action',
            id: 'src_tab',
            actionId: 'audio_src:tab_audio',
            label: 'Audio Video',
            sublabel: 'FFT real pestaña',
            icon: 'audio_tab',
            accent: 'sky',
            active: props.audioInputSource === 'tab_audio',
            badgeText: props.audioInputSource === 'tab_audio' ? 'FFT' : undefined,
            testId: 'sd-key-src-tab',
          },
          {
            kind: 'action',
            id: 'src_mic',
            actionId: 'audio_src:mic',
            label: 'Micrófono FFT',
            sublabel: 'Entrada en vivo',
            icon: 'audio_mic',
            accent: 'emerald',
            active: props.audioInputSource === 'mic',
            badgeText: props.audioInputSource === 'mic' ? 'FFT' : undefined,
            testId: 'sd-key-src-mic',
          },
          {
            kind: 'action',
            id: 'viz_hybrid',
            actionId: 'viz_style:hybrid_wave',
            label: 'Onda + Barras',
            sublabel: 'Híbrido estudio',
            icon: 'wave_hybrid',
            accent: 'gold',
            active: props.visualizerStyle === 'hybrid_wave',
            testId: 'sd-key-viz-hybrid',
          },
          {
            kind: 'action',
            id: 'viz_ribbon',
            actionId: 'viz_style:fluid_ribbon',
            label: 'Cinta Fluida',
            sublabel: 'Osciloscopio',
            icon: 'wave_ribbon',
            accent: 'sky',
            active: props.visualizerStyle === 'fluid_ribbon',
            testId: 'sd-key-viz-ribbon',
          },
          {
            kind: 'action',
            id: 'viz_bars',
            actionId: 'viz_style:spectrum_bars',
            label: 'Espectro Pro',
            sublabel: '48 bandas + picos',
            icon: 'wave_bars',
            accent: 'violet',
            active: props.visualizerStyle === 'spectrum_bars',
            testId: 'sd-key-viz-bars',
          },
          {
            kind: 'action',
            id: 'audio_mute',
            actionId: 'mute_master',
            label: props.masterMuted ? 'Activar Audio' : 'Silenciar',
            sublabel: 'Master cabina',
            icon: 'mute_master',
            accent: 'rose',
            active: props.masterMuted,
            badgeText: props.masterMuted ? 'MUTE' : undefined,
            testId: 'sd-key-mute',
          },
        ],
      },
      {
        kind: 'action',
        id: 'karaoke',
        actionId: 'karaoke',
        label: 'Karaoke',
        sublabel: props.karaokeEnabled ? 'Letras en pantalla' : 'Activar letras',
        icon: 'karaoke',
        accent: 'gold',
        active: props.karaokeEnabled,
        badgeText: props.karaokeEnabled ? 'ON' : undefined,
        testId: 'sd-key-karaoke',
      },
      {
        kind: 'action',
        id: 'mic',
        actionId: 'mic',
        label: 'Micrófono',
        sublabel: props.micActive ? 'Voz en vivo' : 'Reverb y eco',
        icon: 'mic',
        accent: 'emerald',
        active: props.micActive,
        badgeText: props.micActive ? 'LIVE' : undefined,
        testId: 'sd-key-mic',
      },
    ],
    [props],
  );

  const page = useMemo(
    () => resolveStreamDeckPage(rootNodes, folderPath, 'Principal'),
    [rootNodes, folderPath],
  );

  const executeAction = (actionId: string) => {
    if (actionId === 'mix_now') props.onMixNow();
    else if (actionId === 'automix') props.onToggleAutoMix();
    else if (actionId === 'karaoke') props.onToggleKaraoke();
    else if (actionId === 'mic') props.onToggleMic();
    else if (actionId === 'cast_modal') props.onOpenCastModal();
    else if (actionId === 'qr_modal') props.onOpenAudienceQrModal();
    else if (actionId === 'toggle_titles') props.onToggleTitles();
    else if (actionId === 'toggle_viz') props.onToggleVisualizer();
    else if (actionId === 'open_tournament') props.onOpenTournament();
    else if (actionId === 'simple_karaoke') props.onEnterSimpleKaraoke();
    else if (actionId === 'next_singer') props.onLaunchNextSinger();
    else if (actionId === 'mute_master') props.onToggleMasterMute();
    else if (actionId === 'cycle_wax') props.onCycleScratchWax();
    else if (actionId.startsWith('fx:')) {
      props.onTriggerFx(actionId.slice(3) as DjEffectId);
    } else if (actionId.startsWith('trans:')) {
      props.onChangeTransitionMode(actionId.slice(6) as VideoTransitionMode);
    } else if (actionId.startsWith('dur:')) {
      props.onChangeTransitionSeconds(Number(actionId.slice(4)));
    } else if (actionId.startsWith('audio_src:')) {
      props.onSelectAudioInputSource(actionId.slice(10) as AudioInputSource);
    } else if (actionId.startsWith('viz_style:')) {
      props.onSelectVisualizerStyle(actionId.slice(10) as VisualizerStyle);
    } else if (actionId.startsWith('kar_size:')) {
      props.onChangeKaraokeSize(actionId.slice(9) as 'normal' | 'large');
    } else if (actionId === 'kar_sync:-0.5') {
      props.onChangeKaraokeSyncOffset(Math.round((props.karaokeSyncOffset - 0.5) * 10) / 10);
    } else if (actionId === 'kar_sync:+0.5') {
      props.onChangeKaraokeSyncOffset(Math.round((props.karaokeSyncOffset + 0.5) * 10) / 10);
    } else if (actionId === 'kar_sync:0') {
      props.onChangeKaraokeSyncOffset(0);
    }
  };

  // Atajos de teclado [1..8] para las teclas visibles del Stream Deck y [Esc] para subir un nivel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape' && folderPath.length > 0) {
        e.preventDefault();
        setFolderPath((p) => stepBackStreamDeckPath(p));
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key >= '1' && e.key <= '8') {
        const idx = Number(e.key) - 1;
        const item = page.items[idx];
        if (!item || item.disabled) return;
        e.preventDefault();
        if (item.kind === 'back') {
          setFolderPath((p) => stepBackStreamDeckPath(p));
        } else if (item.kind === 'folder') {
          setFolderPath((p) => enterStreamDeckFolder(p, item.id));
        } else {
          executeAction(item.actionId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <section
      aria-label="Panel rápido táctil multinivel estilo Stream Deck"
      data-testid="stream-deck-bar"
      data-deck-level={page.level}
      className="bg-[#0F1219] border border-slate-800/80 rounded-2xl p-3 sm:p-3.5"
    >
      {/* Clean Stream Deck Breadcrumb Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 px-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="font-display text-xs sm:text-sm font-semibold text-slate-100 whitespace-nowrap">
            Cue Pads
          </h2>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <nav aria-label="Niveles del Stream Deck" className="flex items-center gap-1 text-xs min-w-0 overflow-x-auto">
            {page.breadcrumbs.map((crumb, idx) => {
              const isCurrent = idx === page.breadcrumbs.length - 1;
              return (
                <div key={crumb.id} className="flex items-center gap-1 shrink-0">
                  {idx > 0 && (
                    <ChevronRight className="w-3 h-3 text-slate-500" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    data-testid={`sd-crumb-${crumb.id}`}
                    onClick={() => setFolderPath(crumb.path)}
                    disabled={isCurrent}
                    className={`transition-colors whitespace-nowrap ${
                      isCurrent
                        ? 'text-amber-300 font-semibold cursor-default'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        <span className="hidden sm:inline text-[11px] font-mono-tabular text-slate-500 whitespace-nowrap">
          Nivel {page.level} · Teclas 1–8{page.level > 1 ? ' · Esc volver' : ''}
        </span>
      </div>

      {/* Tactile 8-Key Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {page.items.map((item, idx) => {
          const hotkey = idx < 8 ? `[${idx + 1}]` : undefined;
          if (item.kind === 'back') {
            return (
              <StreamDeckKeycap
                key={item.id}
                icon={item.icon}
                label={item.label}
                sublabel={item.sublabel}
                accent="slate"
                hotkeyLabel={hotkey}
                testId={item.testId}
                onClick={() => setFolderPath((p) => stepBackStreamDeckPath(p))}
              />
            );
          }

          if (item.kind === 'folder') {
            return (
              <StreamDeckKeycap
                key={item.id}
                icon={item.icon}
                label={item.label}
                sublabel={item.sublabel}
                accent={item.accent}
                active={item.active}
                isFolder
                folderCount={item.children.length}
                hotkeyLabel={hotkey}
                testId={item.testId}
                onClick={() => setFolderPath((p) => enterStreamDeckFolder(p, item.id))}
              />
            );
          }

          return (
            <StreamDeckKeycap
              key={item.id}
              icon={item.icon}
              label={item.label}
              sublabel={item.sublabel}
              accent={item.accent}
              active={item.active}
              badgeText={item.badgeText}
              disabled={item.disabled}
              hotkeyLabel={hotkey}
              testId={item.testId}
              onClick={() => executeAction(item.actionId)}
            />
          );
        })}
      </div>
    </section>
  );
}
