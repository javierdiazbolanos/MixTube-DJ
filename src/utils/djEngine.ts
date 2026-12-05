/**
 * Puente de compatibilidad hacia la biblioteca modular `src/lib/mixtube`.
 */
export * from '../lib/mixtube/crossfadeEngine';
export * from '../lib/mixtube/overlayLifecycle';
export * from '../lib/mixtube/youtubeParser';
export {
  pickNextAutoMixTrack,
  shouldTriggerAutoMix,
  countUnplayedTracksInStyle,
} from '../lib/mixtube/automixEngine';
