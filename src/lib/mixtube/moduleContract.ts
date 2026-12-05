/**
 * @module mixtube/moduleContract
 * @description Contrato público y modular para incrustar MixTube DJ como un módulo/escena
 * dentro de una plataforma anfitriona de visualizaciones dinámicas (WebGL, MilkDrop, 3D, etc.).
 *
 * Permite:
 * 1. Registrar "MixTube DJ" como una opción más dentro del selector de visualizaciones del host.
 * 2. Montar `<MixTubeBoothModule embedded={true} ... />` sin barra de navegación redundante.
 * 3. Emitir en vivo el stream de audio reactivo (`onAudioFrame`) desde el video o micrófono
 *    para que los shaders/visualizadores externos bailen al ritmo real.
 * 4. Controlar la cabina desde Cue Pads o botones externos vía `MixTubeControllerHandle`.
 */

import type { ReactNode, Ref } from 'react';
import type { DeckId, MusicStyle, Track, VideoTransitionMode } from './types';
import type { DjEffectId } from '../../utils/scratchPhysics';
import type {
  AudioInputSource,
  AudioReactiveFrame,
  VisualizerStyle,
} from './audioAnalyzerEngine';

export type BoothViewDensity = 'essential' | 'pro';
export type BoothWorkspaceMode = 'dj' | 'karaoke_simple';

/**
 * Descriptor estándar para registrar MixTube DJ junto a escenas WebGL / 3D en un host externo.
 */
export interface MixTubeVisualizationDescriptor {
  id: 'mixtube_dj';
  name: string;
  shortDescription: string;
  category: 'dj_video_mixer';
  supportedAudioSources: AudioInputSource[];
  supportsExternalOverlay: boolean;
  supportsKaraoke: boolean;
  supportsSecondaryTv: boolean;
}

export const MIXTUBE_VISUALIZATION_DESCRIPTOR: MixTubeVisualizationDescriptor = {
  id: 'mixtube_dj',
  name: 'MixTube DJ',
  shortDescription: 'Doble plato YouTube con crossfade A/B, Karaoke y onda reactiva',
  category: 'dj_video_mixer',
  supportedAudioSources: ['song_sync', 'tab_audio', 'mic', 'external'],
  supportsExternalOverlay: true,
  supportsKaraoke: true,
  supportsSecondaryTv: true,
};

/**
 * Snapshot público y liviano que MixTube emite hacia la aplicación anfitriona.
 */
export interface MixTubePublicState {
  roomId: string;
  workspaceMode: BoothWorkspaceMode;
  viewDensity: BoothViewDensity;
  dominantDeck: DeckId;
  crossfader: number;
  isPlaying: boolean;
  isPlayingA: boolean;
  isPlayingB: boolean;
  activeBpm: number;
  trackA: Track | null;
  trackB: Track | null;
  autoMixEnabled: boolean;
  autoMixStyle: MusicStyle;
  karaokeEnabled: boolean;
  titlesEnabled: boolean;
  micActive: boolean;
  tvConnected: boolean;
  activeFx: DjEffectId | null;
  transitionMode: VideoTransitionMode;
  audioInputSource: AudioInputSource;
  visualizerStyle: VisualizerStyle;
}

/**
 * API imperativa expuesta mediante `controllerRef` para integrar con Cue Pads o macros externos.
 */
export interface MixTubeControllerHandle {
  togglePlay: (deck: DeckId) => void;
  setCrossfader: (value: number) => void;
  mixNow: () => void;
  toggleAutoMix: () => void;
  toggleKaraoke: () => void;
  toggleTitles: () => void;
  triggerFx: (fx: DjEffectId) => void;
  setTransitionMode: (mode: VideoTransitionMode) => void;
  setAudioInputSource: (source: AudioInputSource) => Promise<void> | void;
  setVisualizerStyle: (style: VisualizerStyle) => void;
  setViewDensity: (density: BoothViewDensity) => void;
  getAudioFrame: () => AudioReactiveFrame;
  getState: () => MixTubePublicState;
}

/**
 * Propiedades parametrizables del módulo `<MixTubeBoothModule />`.
 */
export interface MixTubeModuleProps {
  /**
   * Si es `true`, oculta el header/footer propios para integrarse limpiamente
   * dentro del layout de una aplicación anfitriona (ej. pestaña de visualizaciones).
   */
  embedded?: boolean;
  /** Vista inicial de cabina: `'essential'` (menos fatiga visual) o `'pro'` (controles completos). */
  initialViewDensity?: BoothViewDensity;
  /** Modo de trabajo inicial: `'dj'` o `'karaoke_simple'`. */
  initialWorkspaceMode?: BoothWorkspaceMode;
  /** Fuente inicial para la onda de sonido reactiva (`'song_sync' | 'mic' | 'tab_audio' | 'external'`). */
  initialAudioInputSource?: AudioInputSource;
  /** Estilo visual inicial de la onda inferior (`'hybrid_wave' | 'fluid_ribbon' | 'spectrum_bars'`). */
  initialVisualizerStyle?: VisualizerStyle;
  /** Frame de audio externo opcional (cuando el host ya analiza Mic/Mixer/MP3). */
  externalAudioFrame?: AudioReactiveFrame | null;
  /** Callback continuo (~30fps) con el frame de audio reactivo de MixTube para alimentar shaders/3D del host. */
  onAudioFrame?: (frame: AudioReactiveFrame) => void;
  /** Callback reactivo cuando cambia el estado principal de la cabina. */
  onStateChange?: (state: MixTubePublicState) => void;
  /**
   * Capa de visualización externa opcional sobre el monitor de video (z-index: 12).
   * Puede ser un ReactNode o una render-prop que recibe el `AudioReactiveFrame` en vivo.
   */
  visualizationOverlay?: ReactNode | ((frame: AudioReactiveFrame) => ReactNode);
  /** Reemplazo opcional del rótulo inferior (Lower-Third). */
  customTitleOverlay?: ReactNode;
  /** Referencia imperativa para controlar MixTube desde un deck o host externo. */
  controllerRef?: Ref<MixTubeControllerHandle>;
  /** Clase CSS adicional para el contenedor raíz del módulo. */
  className?: string;
}

/**
 * Construye una configuración efectiva aplicando valores por defecto seguros para el módulo.
 */
export function resolveMixTubeModuleDefaults(props: MixTubeModuleProps = {}) {
  return {
    embedded: Boolean(props.embedded),
    initialViewDensity: props.initialViewDensity ?? ('essential' as BoothViewDensity),
    initialWorkspaceMode: props.initialWorkspaceMode ?? ('dj' as BoothWorkspaceMode),
    initialAudioInputSource: props.initialAudioInputSource ?? ('song_sync' as AudioInputSource),
    initialVisualizerStyle: props.initialVisualizerStyle ?? ('hybrid_wave' as VisualizerStyle),
  };
}
