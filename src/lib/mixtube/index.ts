/**
 * @module mixtube
 * @description Biblioteca reutilizable de mezcla DJ de Audio y Video (MixTube Engine).
 *
 * Diseñada con funciones puras y arquitectura modular para poder integrarse fácilmente
 * en aplicaciones existentes que ya cuenten con visualizaciones propias (Canvas, WebGL, SVG)
 * y sistemas de rótulos o títulos superpuestos.
 *
 * @example
 * ```tsx
 * import {
 *   computeDeckAudioLevels,
 *   computeVideoTransitionStyles,
 *   pickNextAutoMixTrack,
 *   triggerTrackOverlay,
 * } from './lib/mixtube';
 *
 * const { layerA, layerB } = computeVideoTransitionStyles(crossfader, 'dissolve');
 * // Coloca tu capa de visualizaciones con zIndex: 10 entre layerA/layerB (zIndex 1-2)
 * // y tu capa de títulos con zIndex: 25.
 * ```
 */

export * from './types';
export * from './crossfadeEngine';
export * from './harmonicEngine';
export * from './automixEngine';
export * from './proSyncEngine';
export * from './autoListEngine';
export * from './sessionSeed';
export * from './beatGridEngine';
export * from './audioAnalyzerEngine';
export * from './streamDeckEngine';
export * from './moduleContract';
export * from './overlayLifecycle';
export * from './karaokeEngine';
export * from './singerQueue';
export * from './tournamentEngine';
export * from './micEngine';
export * from './stageSync';
export * from './rockolaEngine';
export * from './castManager';
export * from './youtubeParser';
export * from './youtubeSearch';
export * from '../../utils/scratchPhysics';
export { djAudioFx } from '../../utils/djAudioFx';
