/**
 * @module mixtube/audioAnalyzerEngine
 * @description Motor modular de análisis de audio en tiempo real y síntesis espectral musical.
 *
 * Unifica 4 fuentes de señal en un mismo contrato (`AudioReactiveFrame`) para alimentar:
 * 1. La onda reactiva inferior de MixTube DJ (`StageAudioVisualizer`).
 * 2. Cualquier módulo externo de visualizaciones dinámicas (WebGL, MilkDrop, Three.js, 3D, etc.)
 *    que desee reaccionar al sonido de MixTube DJ (audio del video, micrófono o sincronía musical).
 *
 * Fuentes soportadas:
 * - `song_sync`: Modelo espectral multi-banda sincronizado al tiempo real, BPM, estilo rítmico,
 *   EQ (graves/medios/agudos), crossfader, scratch y FX de la canción activa (0 permisos requeridos).
 * - `mic`: FFT real en tiempo real vía Web Audio `AnalyserNode` desde el micrófono.
 * - `tab_audio`: FFT real del audio del video de YouTube vía `getDisplayMedia` (captura de pestaña).
 * - `external`: Frame inyectado por una app anfitriona (ej. módulo de visualizaciones con MP3/Mixer).
 */

import type { DeckEqState, DeckId, MusicStyle } from './types';
import type { DjEffectId } from '../../utils/scratchPhysics';
import { karaokeMicEngine } from './micEngine';

export type AudioInputSource = 'song_sync' | 'mic' | 'tab_audio' | 'external';
export type VisualizerStyle = 'hybrid_wave' | 'fluid_ribbon' | 'spectrum_bars';

export const SPECTRUM_BINS = 48;
export const WAVEFORM_SAMPLES = 64;

/**
 * Paquete estandarizado de audio reactivo emitido en tiempo real (~30fps).
 * Diseñado para consumirse directamente por shaders WebGL, visualizadores Canvas 2D o avatares 3D.
 */
export interface AudioReactiveFrame {
  source: AudioInputSource;
  /** true cuando proviene de un AnalyserNode real (micrófono o captura de audio de pestaña/video). */
  isRealFft: boolean;
  /** Nivel global RMS normalizado (0..1). */
  rms: number;
  /** Energía de sub-graves y bombo (20Hz–180Hz), 0..1. */
  bass: number;
  /** Energía de medios / voces / sintetizadores (180Hz–2.5kHz), 0..1. */
  mid: number;
  /** Energía de agudos / platillos / aire (2.5kHz–16kHz), 0..1. */
  treble: number;
  /** Pulso instantáneo del golpe de bombo (0..1), útil para flashes, zooms y baile 3D. */
  beatPulse: number;
  /** BPM efectivo activo. */
  bpm: number;
  /** Posición de mezcla entre Plato A (0) y Plato B (1). */
  crossfader: number;
  /** Plato dominante actual. */
  dominantDeck: DeckId;
  /** true si hay música o señal de audio activa. */
  isActive: boolean;
  /** 48 bandas de espectro normalizadas (0..1), listas para barras o shaders. */
  spectrum: Float32Array;
  /** 64 muestras de forma de onda bipolar (-1..+1), listas para osciloscopio / cinta fluida. */
  waveform: Float32Array;
  /** Timestamp en ms (`performance.now()` o `Date.now()`). */
  timestamp: number;
}

export interface SongSyncSynthesisInput {
  isPlayingA: boolean;
  isPlayingB: boolean;
  timeA: number;
  timeB: number;
  durationA: number;
  durationB: number;
  bpmA: number;
  bpmB: number;
  playbackRateA: number;
  playbackRateB: number;
  gainA: number;
  gainB: number;
  eqA: DeckEqState;
  eqB: DeckEqState;
  styleA?: MusicStyle;
  styleB?: MusicStyle;
  trackSeedA: string;
  trackSeedB: string;
  crossfader: number;
  masterMuted: boolean;
  scratchActive: boolean;
  scratchIntensity: number;
  activeFx: DjEffectId | null;
  micLevelPct?: number;
  nowMs: number;
}

export function createSilentAudioFrame(
  source: AudioInputSource = 'song_sync',
  bpm = 120,
  crossfader = 0,
  timestamp = 0,
): AudioReactiveFrame {
  return {
    source,
    isRealFft: false,
    rms: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    beatPulse: 0,
    bpm,
    crossfader,
    dominantDeck: crossfader < 0.5 ? 'A' : 'B',
    isActive: false,
    spectrum: new Float32Array(SPECTRUM_BINS),
    waveform: new Float32Array(WAVEFORM_SAMPLES),
    timestamp,
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function eqBandScale(eqVal: number): number {
  // eqVal in [-1, 1] -> gain multiplier [0.18, 1.45]
  return Math.max(0.18, Math.min(1.45, 1 + eqVal * 0.65));
}

/**
 * Calcula perfil rítmico realista (kick, snare/clap, hihat, melodía) según estilo y posición exacta de la canción.
 */
function sampleDeckGroove(params: {
  timeSec: number;
  durationSec: number;
  bpm: number;
  style?: MusicStyle;
  seedHash: number;
  eq: DeckEqState;
}): { bass: number; mid: number; treble: number; kick: number; phase: number } {
  const safeBpm = Math.max(65, Math.min(195, params.bpm || 120));
  const beatDur = 60 / safeBpm;
  const beatFloat = Math.max(0, params.timeSec) / beatDur;
  const beatIdx = Math.floor(beatFloat);
  const beatPos = beatFloat - beatIdx;
  const barPos = (beatIdx % 4) + beatPos; // 0..4
  const phraseIdx = Math.floor(beatIdx / 16); // bloques de 4 compases

  // Macro-dinámica realista de la canción (intro -> verso -> subida -> drop/coro -> puente -> outro)
  const safeDur = Math.max(30, params.durationSec || 210);
  const songProgress = clamp01(params.timeSec / safeDur);
  const introEnv = Math.min(1, 0.42 + songProgress * 7.5);
  const outroEnv = Math.min(1, 0.35 + (1 - songProgress) * 8.5);
  const sectionCycle = ((phraseIdx + (params.seedHash % 4)) % 6);
  // 0: intro/verso, 1: pre-coro, 2: coro/drop, 3: coro alto, 4: breakdown suave, 5: clímax
  const sectionEnergies = [0.68, 0.82, 0.98, 1.0, 0.56, 0.94];
  const macroEnergy = introEnv * outroEnv * sectionEnergies[sectionCycle];

  // Patrones de percusión por estilo musical
  const isLatinDembow = params.style === 'Latino & Reggaetón';
  const isRock = params.style === 'Rock Clásico';
  const isChill = params.style === 'Synthwave & Chill';

  // Bombo principal
  let kick = Math.exp(-beatPos * (isChill ? 4.2 : 5.2));
  if (isLatinDembow) {
    // Pulso dembow: golpe fuerte en 0 y síncopa característica en 0.75 y 0.5
    const syncopation =
      Math.exp(-Math.pow((beatPos - 0.75) * 9, 2)) * 0.72 +
      Math.exp(-Math.pow((beatPos - 0.5) * 8, 2)) * (beatIdx % 2 === 1 ? 0.55 : 0.2);
    kick = Math.min(1, kick * 0.95 + syncopation * 0.65);
  } else if (isRock) {
    // Pulso rock clásico con doble bombo ligero en el 3er tiempo
    const doubleKick =
      beatIdx % 4 === 2 ? Math.exp(-Math.pow((beatPos - 0.5) * 8, 2)) * 0.62 : 0;
    kick = Math.min(1, kick * 0.85 + doubleKick * 0.65);
  }

  // Caja / Clap en tiempos 2 y 4 (barPos ~ 1 y 3)
  const snareHit =
    Math.exp(-Math.pow((barPos - 1) * 7.5, 2)) +
    Math.exp(-Math.pow((barPos - 3) * 7.5, 2));

  // Hi-hat en contratiempos (0.5) y semicorcheas suaves
  const hihat =
    Math.exp(-Math.pow((beatPos - 0.5) * 10, 2)) * 0.85 +
    Math.exp(-Math.pow((beatPos - 0.25) * 13, 2)) * 0.35 +
    Math.exp(-Math.pow((beatPos - 0.75) * 13, 2)) * 0.42;

  // Movimiento melódico/vocal en medios (modulaciones armónicas ligadas a la semilla de la pista)
  const seedPhase = (params.seedHash % 360) * 0.01745;
  const melodicWave =
    0.48 +
    0.26 * Math.sin(params.timeSec * (safeBpm / 60) * 1.5 + seedPhase) +
    0.16 * Math.cos(params.timeSec * 3.7 + seedPhase * 2) +
    0.1 * Math.sin(params.timeSec * 7.3 - seedPhase);

  const bass = clamp01((0.18 + kick * 0.82) * macroEnergy * eqBandScale(params.eq.low));
  const mid = clamp01(
    (0.16 + melodicWave * 0.54 + snareHit * 0.42) * macroEnergy * eqBandScale(params.eq.mid),
  );
  const treble = clamp01(
    (0.12 + hihat * 0.58 + snareHit * 0.34 + melodicWave * 0.16) *
      macroEnergy *
      eqBandScale(params.eq.high),
  );

  return { bass, mid, treble, kick: clamp01(kick * macroEnergy), phase: beatFloat * Math.PI * 2 };
}

/**
 * Calcula bandas normalizadas (rms, bass, mid, treble, beatPulse, spectrum[48], waveform[64])
 * a partir de datos reales de un `AnalyserNode` Web Audio (`frequencyData` y `timeDomainData`).
 * Función pura y determinista, 100% testeable en Node.
 */
export function computeBandsFromSpectrum(
  frequencyData: Uint8Array,
  timeDomainData: Uint8Array,
  meta: {
    source: AudioInputSource;
    bpm: number;
    crossfader: number;
    timestamp: number;
  },
): AudioReactiveFrame {
  const spectrum = new Float32Array(SPECTRUM_BINS);
  const waveform = new Float32Array(WAVEFORM_SAMPLES);

  const binCount = Math.max(1, frequencyData.length);
  // Distribución logarítmica para que graves, medios y agudos ocupen un ancho visual equilibrado
  for (let i = 0; i < SPECTRUM_BINS; i += 1) {
    const startRatio = Math.pow(i / SPECTRUM_BINS, 1.65);
    const endRatio = Math.pow((i + 1) / SPECTRUM_BINS, 1.65);
    const startBin = Math.min(binCount - 1, Math.floor(startRatio * binCount * 0.78));
    const endBin = Math.max(startBin + 1, Math.min(binCount, Math.ceil(endRatio * binCount * 0.78)));

    let sum = 0;
    let peak = 0;
    for (let b = startBin; b < endBin; b += 1) {
      const norm = frequencyData[b] / 255;
      sum += norm;
      if (norm > peak) peak = norm;
    }
    const avg = sum / Math.max(1, endBin - startBin);
    // Combinar media + pico para transientes nítidos sin perder cuerpo
    spectrum[i] = clamp01(avg * 0.55 + peak * 0.45);
  }

  // Sub-bandas musicales
  let bassSum = 0;
  let midSum = 0;
  let trebleSum = 0;
  const bassEnd = Math.floor(SPECTRUM_BINS * 0.22); // bins 0..10
  const midEnd = Math.floor(SPECTRUM_BINS * 0.65); // bins 10..31

  for (let i = 0; i < SPECTRUM_BINS; i += 1) {
    if (i < bassEnd) bassSum += spectrum[i];
    else if (i < midEnd) midSum += spectrum[i];
    else trebleSum += spectrum[i];
  }

  const bass = clamp01((bassSum / Math.max(1, bassEnd)) * 1.15);
  const mid = clamp01((midSum / Math.max(1, midEnd - bassEnd)) * 1.12);
  const treble = clamp01((trebleSum / Math.max(1, SPECTRUM_BINS - midEnd)) * 1.2);

  // Forma de onda real en el dominio del tiempo (-1..+1) + cálculo RMS
  const tdLen = Math.max(1, timeDomainData.length);
  let sumSq = 0;
  for (let i = 0; i < WAVEFORM_SAMPLES; i += 1) {
    const idx = Math.min(tdLen - 1, Math.floor((i / WAVEFORM_SAMPLES) * tdLen));
    const sample = (timeDomainData[idx] - 128) / 128;
    waveform[i] = Math.max(-1, Math.min(1, sample * 1.45));
    sumSq += sample * sample;
  }

  const timeRms = Math.sqrt(sumSq / WAVEFORM_SAMPLES);
  const freqRms = bass * 0.45 + mid * 0.35 + treble * 0.2;
  const rms = clamp01(Math.max(timeRms * 2.2, freqRms));
  const beatPulse = clamp01(Math.pow(bass, 1.35) * 1.15);
  const isActive = rms > 0.025;

  return {
    source: meta.source,
    isRealFft: true,
    rms,
    bass,
    mid,
    treble,
    beatPulse,
    bpm: meta.bpm,
    crossfader: meta.crossfader,
    dominantDeck: meta.crossfader < 0.5 ? 'A' : 'B',
    isActive,
    spectrum,
    waveform,
    timestamp: meta.timestamp,
  };
}

/**
 * Sintetiza un `AudioReactiveFrame` musicalmente fiel a los platos activos (BPM, tiempo exacto,
 * estilo musical, volumen, crossfader, EQ 3 bandas, scratch y FX) cuando no hay captura FFT directa.
 */
export function synthesizeMusicalAudioFrame(input: SongSyncSynthesisInput): AudioReactiveFrame {
  const dominantDeck: DeckId = input.crossfader < 0.5 ? 'A' : 'B';
  const activeBpm =
    dominantDeck === 'A'
      ? Math.max(65, Math.min(195, input.bpmA * input.playbackRateA))
      : Math.max(65, Math.min(195, input.bpmB * input.playbackRateB));

  const micBoost = clamp01((input.micLevelPct ?? 0) / 100);
  const effGainA = input.masterMuted || !input.isPlayingA ? 0 : clamp01(input.gainA);
  const effGainB = input.masterMuted || !input.isPlayingB ? 0 : clamp01(input.gainB);
  const hasDeckSignal = effGainA > 0.01 || effGainB > 0.01;
  const isActive = hasDeckSignal || micBoost > 0.04 || input.scratchActive;

  const spectrum = new Float32Array(SPECTRUM_BINS);
  const waveform = new Float32Array(WAVEFORM_SAMPLES);

  if (!isActive) {
    return {
      source: 'song_sync',
      isRealFft: false,
      rms: 0,
      bass: 0,
      mid: 0,
      treble: 0,
      beatPulse: 0,
      bpm: activeBpm,
      crossfader: input.crossfader,
      dominantDeck,
      isActive: false,
      spectrum,
      waveform,
      timestamp: input.nowMs,
    };
  }

  const grooveA =
    effGainA > 0.01
      ? sampleDeckGroove({
          timeSec: input.timeA,
          durationSec: input.durationA,
          bpm: input.bpmA * input.playbackRateA,
          style: input.styleA,
          seedHash: hashSeed(input.trackSeedA || 'A'),
          eq: input.eqA,
        })
      : { bass: 0, mid: 0, treble: 0, kick: 0, phase: 0 };

  const grooveB =
    effGainB > 0.01
      ? sampleDeckGroove({
          timeSec: input.timeB,
          durationSec: input.durationB,
          bpm: input.bpmB * input.playbackRateB,
          style: input.styleB,
          seedHash: hashSeed(input.trackSeedB || 'B'),
          eq: input.eqB,
        })
      : { bass: 0, mid: 0, treble: 0, kick: 0, phase: 0 };

  // Combinar ambos platos respetando ganancia real del crossfader
  const totalWeight = Math.max(0.55, effGainA + effGainB);
  let bass = clamp01((grooveA.bass * effGainA + grooveB.bass * effGainB) / totalWeight);
  let mid = clamp01(
    (grooveA.mid * effGainA + grooveB.mid * effGainB) / totalWeight + micBoost * 0.55,
  );
  let treble = clamp01(
    (grooveA.treble * effGainA + grooveB.treble * effGainB) / totalWeight + micBoost * 0.28,
  );
  let beatPulse = clamp01((grooveA.kick * effGainA + grooveB.kick * effGainB) / totalWeight);

  // Modulación real por FX en vivo y Scratch táctil
  const tSec = input.nowMs / 1000;
  if (input.scratchActive) {
    const s = clamp01(input.scratchIntensity);
    mid = clamp01(mid * 0.5 + 0.45 + s * 0.48);
    treble = clamp01(treble * 0.6 + s * 0.55);
    beatPulse = clamp01(Math.max(beatPulse, 0.35 + s * 0.65));
  } else if (input.activeFx === 'riser_drop') {
    const sweep = (tSec * 0.85) % 1;
    mid = clamp01(mid + sweep * 0.42);
    treble = clamp01(treble + sweep * 0.55);
  } else if (input.activeFx === 'brake') {
    bass *= 0.45;
    mid *= 0.35;
    treble *= 0.22;
  } else if (input.activeFx === 'strobe_echo') {
    const gate = Math.sin(tSec * 24) > 0 ? 1.15 : 0.25;
    bass = clamp01(bass * gate);
    mid = clamp01(mid * gate);
    treble = clamp01(treble * gate);
  }

  const rms = clamp01(bass * 0.44 + mid * 0.36 + treble * 0.2);

  // Llenar espectro de 48 bandas con perfil de analizador real (sub-bass izq -> medios centro -> agudos der)
  const dominantPhase = dominantDeck === 'A' ? grooveA.phase : grooveB.phase;
  const activeTime = dominantDeck === 'A' ? input.timeA : input.timeB;
  const seed = hashSeed((dominantDeck === 'A' ? input.trackSeedA : input.trackSeedB) || 'mix');

  for (let i = 0; i < SPECTRUM_BINS; i += 1) {
    const u = i / (SPECTRUM_BINS - 1); // 0..1
    // Peso suave de cada banda en su rango de frecuencia
    const wBass = Math.exp(-Math.pow(u / 0.24, 2));
    const wMid = Math.exp(-Math.pow((u - 0.46) / 0.26, 2));
    const wTreble = Math.exp(-Math.pow((u - 0.84) / 0.24, 2));
    const bandSum = Math.max(0.001, wBass + wMid + wTreble);
    const bandEnergy = (bass * wBass + mid * wMid + treble * wTreble) / bandSum;

    // Micro-resonancia por frecuencia vinculada al tiempo real de la pista (se detiene si pausas)
    const harmonic =
      0.74 +
      0.16 * Math.sin(activeTime * (4.2 + u * 11.5) + i * 0.7 + (seed % 11)) +
      0.1 * Math.cos(dominantPhase * (1 + Math.floor(u * 3)) - i * 0.42);

    const scratchJitter = input.scratchActive
      ? 0.22 * Math.sin(tSec * 42 + i * 1.7) * input.scratchIntensity
      : 0;

    spectrum[i] = clamp01(bandEnergy * harmonic + scratchJitter);
  }

  // Llenar forma de onda bipolar (-1..+1) tipo osciloscopio musical con envolvente Hann en bordes
  for (let i = 0; i < WAVEFORM_SAMPLES; i += 1) {
    const u = i / (WAVEFORM_SAMPLES - 1);
    const windowHann = Math.sin(u * Math.PI); // 0 en extremos, 1 en centro
    const fundamental = Math.sin(u * Math.PI * 4 + dominantPhase * 2.0) * bass * 0.62;
    const body = Math.sin(u * Math.PI * 10 - activeTime * 12.5 + (seed % 7)) * mid * 0.42;
    const air = Math.sin(u * Math.PI * 22 + activeTime * 27.0) * treble * 0.22;
    const scratchZip = input.scratchActive
      ? Math.sin(u * Math.PI * 30 + tSec * 68) * input.scratchIntensity * 0.45
      : 0;

    waveform[i] = Math.max(-1, Math.min(1, (fundamental + body + air + scratchZip) * (0.32 + 0.68 * windowHann)));
  }

  return {
    source: 'song_sync',
    isRealFft: false,
    rms,
    bass,
    mid,
    treble,
    beatPulse,
    bpm: activeBpm,
    crossfader: input.crossfader,
    dominantDeck,
    isActive: true,
    spectrum,
    waveform,
    timestamp: input.nowMs,
  };
}

/**
 * Aplica balística de estudio (ataque rápido en transientes, caída orgánica en silencios)
 * entre el frame anterior y el nuevo frame. Evita parpadeos bruscos y da peso físico real.
 */
export function smoothAudioFrame(
  prev: AudioReactiveFrame | null,
  next: AudioReactiveFrame,
  attack = 0.52,
  release = 0.16,
): AudioReactiveFrame {
  if (!prev || prev.spectrum.length !== next.spectrum.length) {
    return next;
  }

  const lerpBallistic = (a: number, b: number) => {
    const k = b > a ? attack : release;
    return a + (b - a) * k;
  };

  const spectrum = new Float32Array(next.spectrum.length);
  for (let i = 0; i < next.spectrum.length; i += 1) {
    spectrum[i] = lerpBallistic(prev.spectrum[i], next.spectrum[i]);
  }

  const waveform = new Float32Array(next.waveform.length);
  for (let i = 0; i < next.waveform.length; i += 1) {
    waveform[i] = prev.waveform[i] + (next.waveform[i] - prev.waveform[i]) * 0.48;
  }

  return {
    ...next,
    rms: lerpBallistic(prev.rms, next.rms),
    bass: lerpBallistic(prev.bass, next.bass),
    mid: lerpBallistic(prev.mid, next.mid),
    treble: lerpBallistic(prev.treble, next.treble),
    beatPulse: lerpBallistic(prev.beatPulse, next.beatPulse),
    spectrum,
    waveform,
  };
}

/**
 * Buffer circular PCM ligero (0% GPU) que mantiene continuamente los últimos ~4 segundos
 * del audio real que suena en el plato (vía captura de pestaña) para:
 * - Scratch bidireccional con el sonido REAL de la canción
 * - Beat Repeat (1/16..1 beat) cortando la frase real en vivo
 * - Freno de Vinilo y Backspin reales sobre el tema actual
 * - Echo Freeze con cola de dub real
 */
export class PcmRingBuffer {
  private readonly buf: Float32Array;
  private readonly sampleRate: number;
  private writeIndex = 0;
  private filledSamples = 0;
  private recentEnergy = 0;

  constructor(durationSec = 4.0, sampleRate = 44100) {
    this.sampleRate = Math.max(8000, Math.round(sampleRate));
    const capacity = Math.max(2048, Math.round(this.sampleRate * Math.max(0.5, durationSec)));
    this.buf = new Float32Array(capacity);
  }

  public getSampleRate(): number {
    return this.sampleRate;
  }

  public write(samples: Float32Array): void {
    const cap = this.buf.length;
    let sumSq = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      this.buf[this.writeIndex] = s;
      this.writeIndex = (this.writeIndex + 1) % cap;
      sumSq += s * s;
    }
    this.filledSamples = Math.min(cap, this.filledSamples + samples.length);
    const chunkRms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
    this.recentEnergy = this.recentEnergy * 0.72 + chunkRms * 0.28;
  }

  public hasAudio(): boolean {
    return this.filledSamples >= Math.round(this.sampleRate * 0.12) && this.recentEnergy > 0.0025;
  }

  public clear(): void {
    this.buf.fill(0);
    this.writeIndex = 0;
    this.filledSamples = 0;
    this.recentEnergy = 0;
  }

  /**
   * Extrae en orden cronológico los últimos `durationSec` segundos del buffer con
   * micro-fade de entrada/salida (de-click de 4ms) listo para scratch o beat-repeat sin clics.
   */
  public extractRecent(durationSec: number): Float32Array {
    const cap = this.buf.length;
    const requested = Math.max(256, Math.round(this.sampleRate * Math.max(0.03, durationSec)));
    const count = Math.min(requested, this.filledSamples);
    const out = new Float32Array(count);
    if (count === 0) return out;

    const startIdx = (this.writeIndex - count + cap) % cap;
    for (let i = 0; i < count; i += 1) {
      out[i] = this.buf[(startIdx + i) % cap];
    }

    // Micro-fade de 4ms en ambos extremos para evitar clics al hacer loop o scratch
    const fadeLen = Math.min(Math.floor(count / 6), Math.round(this.sampleRate * 0.004));
    for (let i = 0; i < fadeLen; i += 1) {
      const env = i / Math.max(1, fadeLen);
      out[i] *= env;
      out[count - 1 - i] *= env;
    }
    return out;
  }
}

/**
 * Bus Web Audio para capturar FFT real y buffer PCM en vivo desde:
 * - Audio de pestaña / video YouTube (`getDisplayMedia` con audio)
 * - Micrófono directo (`getUserMedia` o reutilizando `karaokeMicEngine` si ya está activo)
 * Sin reproducir eco duplicado en los altavoces.
 */
export class AudioSignalBus {
  private tabCtx: AudioContext | null = null;
  private tabStream: MediaStream | null = null;
  private tabAnalyser: AnalyserNode | null = null;
  private tabFreqBuf: Uint8Array<ArrayBuffer> | null = null;
  private tabTimeBuf: Uint8Array<ArrayBuffer> | null = null;
  private tabRingBuffer: PcmRingBuffer | null = null;
  private tabRecorderNode: ScriptProcessorNode | null = null;
  private tabSilentSink: GainNode | null = null;
  private tabCaptureFrozen = false;

  private listenMicCtx: AudioContext | null = null;
  private listenMicStream: MediaStream | null = null;
  private listenMicAnalyser: AnalyserNode | null = null;
  private listenMicFreqBuf: Uint8Array<ArrayBuffer> | null = null;
  private listenMicTimeBuf: Uint8Array<ArrayBuffer> | null = null;

  public isTabAudioActive(): boolean {
    return Boolean(this.tabAnalyser && this.tabStream?.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  public hasLiveDeckAudio(): boolean {
    return Boolean(this.isTabAudioActive() && this.tabRingBuffer?.hasAudio());
  }

  /**
   * Congela o reanuda la escritura del buffer circular mientras suena un scratch/repeat
   * para no sobrescribir el buffer con silencio o con el propio efecto.
   */
  public setDeckBufferFrozen(frozen: boolean): void {
    this.tabCaptureFrozen = frozen;
  }

  /**
   * Obtiene una copia del audio REAL más reciente del plato capturado (hasta 4s).
   */
  public getLiveDeckAudioSnapshot(durationSec = 2.4): { pcm: Float32Array; sampleRate: number } | null {
    if (!this.isTabAudioActive() || !this.tabRingBuffer || !this.tabRingBuffer.hasAudio()) {
      return null;
    }
    const pcm = this.tabRingBuffer.extractRecent(durationSec);
    if (pcm.length < 256) return null;
    return { pcm, sampleRate: this.tabRingBuffer.getSampleRate() };
  }

  public isMicListenerActive(): boolean {
    return (
      karaokeMicEngine.isActive() ||
      Boolean(this.listenMicAnalyser && this.listenMicStream?.getAudioTracks().some((t) => t.readyState === 'live'))
    );
  }

  /**
   * Inicia la captura del audio real de la pestaña/video de YouTube (FFT + buffer circular en vivo).
   */
  public async startTabAudioCapture(): Promise<void> {
    if (this.isTabAudioActive()) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Tu navegador no soporta captura de audio de pestaña (usa Chrome o Edge en escritorio).');
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API no está disponible.');
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        throw new Error('Captura cancelada. Elige esta pestaña y marca "Compartir audio de la pestaña".');
      }
      throw new Error('No se pudo capturar el audio del video. Verifica los permisos del navegador.');
    }

    // Detenemos el video inmediatamente: solo necesitamos el flujo de audio para FFT y sampler en vivo
    for (const vTrack of stream.getVideoTracks()) {
      vTrack.stop();
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      for (const t of stream.getTracks()) t.stop();
      throw new Error('No se compartió audio. Activa la casilla "Compartir audio de la pestaña" al seleccionar.');
    }

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.72;
    source.connect(analyser);

    // Captura silenciosa en anillo de los últimos 4.0s de la canción real (para Scratch & Beat Repeat reales)
    const ring = new PcmRingBuffer(4.0, ctx.sampleRate || 44100);
    let recorder: ScriptProcessorNode | null = null;
    let silentSink: GainNode | null = null;
    if (typeof ctx.createScriptProcessor === 'function') {
      try {
        recorder = ctx.createScriptProcessor(1024, 2, 1);
        silentSink = ctx.createGain();
        silentSink.gain.value = 0; // Silencio total en salida para evitar doble audio/eco
        recorder.onaudioprocess = (ev) => {
          if (this.tabCaptureFrozen) return;
          const inL = ev.inputBuffer.getChannelData(0);
          const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
          const mono = new Float32Array(inL.length);
          for (let i = 0; i < inL.length; i += 1) {
            mono[i] = (inL[i] + inR[i]) * 0.5;
          }
          ring.write(mono);
        };
        source.connect(recorder);
        recorder.connect(silentSink);
        silentSink.connect(ctx.destination);
      } catch {
        recorder = null;
        silentSink = null;
      }
    }

    audioTracks[0].addEventListener('ended', () => {
      this.stopTabAudioCapture();
    });

    this.tabCtx = ctx;
    this.tabStream = stream;
    this.tabAnalyser = analyser;
    this.tabRingBuffer = ring;
    this.tabRecorderNode = recorder;
    this.tabSilentSink = silentSink;
    this.tabCaptureFrozen = false;
    this.tabFreqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.tabTimeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  }

  public stopTabAudioCapture(): void {
    if (this.tabRecorderNode) {
      try {
        this.tabRecorderNode.onaudioprocess = null;
        this.tabRecorderNode.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.tabSilentSink) {
      try {
        this.tabSilentSink.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.tabStream) {
      for (const track of this.tabStream.getTracks()) track.stop();
    }
    if (this.tabCtx) {
      void this.tabCtx.close().catch(() => {});
    }
    this.tabStream = null;
    this.tabCtx = null;
    this.tabAnalyser = null;
    this.tabRingBuffer = null;
    this.tabRecorderNode = null;
    this.tabSilentSink = null;
    this.tabCaptureFrozen = false;
    this.tabFreqBuf = null;
    this.tabTimeBuf = null;
  }

  /**
   * Inicia captura silenciosa de micrófono solo para análisis FFT (sin retorno a altavoces = cero acople).
   * Si `karaokeMicEngine` ya está activo, reutiliza directamente su AnalyserNode pre-fader.
   */
  public async startMicListener(): Promise<void> {
    if (karaokeMicEngine.isActive() || this.isMicListenerActive()) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite acceso al micrófono en este contexto.');
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API no está disponible.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.68;
    source.connect(analyser);

    this.listenMicCtx = ctx;
    this.listenMicStream = stream;
    this.listenMicAnalyser = analyser;
    this.listenMicFreqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.listenMicTimeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  }

  public stopMicListener(): void {
    if (this.listenMicStream) {
      for (const track of this.listenMicStream.getTracks()) track.stop();
    }
    if (this.listenMicCtx) {
      void this.listenMicCtx.close().catch(() => {});
    }
    this.listenMicStream = null;
    this.listenMicCtx = null;
    this.listenMicAnalyser = null;
    this.listenMicFreqBuf = null;
    this.listenMicTimeBuf = null;
  }

  /**
   * Lee un `AudioReactiveFrame` real desde la fuente FFT solicitada (`tab_audio` o `mic`),
   * o devuelve `null` si esa fuente no está conectada (permitiendo caer con elegancia a `song_sync`).
   */
  public sampleRealFftFrame(
    source: 'tab_audio' | 'mic',
    meta: { bpm: number; crossfader: number; timestamp: number },
  ): AudioReactiveFrame | null {
    if (source === 'tab_audio') {
      if (!this.tabAnalyser || !this.tabFreqBuf || !this.tabTimeBuf) return null;
      this.tabAnalyser.getByteFrequencyData(this.tabFreqBuf);
      this.tabAnalyser.getByteTimeDomainData(this.tabTimeBuf);
      return computeBandsFromSpectrum(this.tabFreqBuf, this.tabTimeBuf, {
        source: 'tab_audio',
        ...meta,
      });
    }

    // Micrófono: prioriza el analizador activo de karaokeMicEngine si existe; si no, el listener silencioso
    const karaokeSamples = karaokeMicEngine.sampleFftData();
    if (karaokeSamples) {
      return computeBandsFromSpectrum(karaokeSamples.frequencyData, karaokeSamples.timeDomainData, {
        source: 'mic',
        ...meta,
      });
    }

    if (!this.listenMicAnalyser || !this.listenMicFreqBuf || !this.listenMicTimeBuf) return null;
    this.listenMicAnalyser.getByteFrequencyData(this.listenMicFreqBuf);
    this.listenMicAnalyser.getByteTimeDomainData(this.listenMicTimeBuf);
    return computeBandsFromSpectrum(this.listenMicFreqBuf, this.listenMicTimeBuf, {
      source: 'mic',
      ...meta,
    });
  }

  public dispose(): void {
    this.stopTabAudioCapture();
    this.stopMicListener();
  }
}

export const audioSignalBus = new AudioSignalBus();
