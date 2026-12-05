/**
 * Punto de entrada modular para incrustar MixTube DJ dentro de plataformas
 * de visualizaciones dinámicas (WebGL, MilkDrop, 3D, etc.).
 *
 * @example
 * ```tsx
 * import {
 *   MixTubeBoothModule,
 *   MIXTUBE_VISUALIZATION_DESCRIPTOR,
 *   type AudioReactiveFrame,
 *   type MixTubeControllerHandle,
 * } from './components/MixTubeBoothModule';
 * ```
 */
export { MixTubeBoothModule } from '../App';
export {
  MIXTUBE_VISUALIZATION_DESCRIPTOR,
  audioSignalBus,
  computeBandsFromSpectrum,
  createSilentAudioFrame,
  resolveMixTubeModuleDefaults,
  resolveStreamDeckPage,
  smoothAudioFrame,
  synthesizeMusicalAudioFrame,
  type AudioInputSource,
  type AudioReactiveFrame,
  type BoothViewDensity,
  type BoothWorkspaceMode,
  type MixTubeControllerHandle,
  type MixTubeModuleProps,
  type MixTubePublicState,
  type MixTubeVisualizationDescriptor,
  type StreamDeckNode,
  type VisualizerStyle,
} from '../lib/mixtube';
