import type { ScratchKinematics, XyPadMode } from './scratchPhysics';
import {
  angularVelocityToScratchSpeed,
  createInitialScratchDspState,
  generateWaxSampleBuffer,
  stepScratchDsp,
  type ScratchDspState,
  type ScratchWaxPreset,
} from './scratchDsp';
import { audioSignalBus } from '../lib/mixtube/audioAnalyzerEngine';

export type ApplauseVariant = 'intro' | 'farewell';

export const APPLAUSE_AUDIO_PATHS: Record<ApplauseVariant, string> = {
  intro: '/original-applause-cheer-intro.mp3',
  farewell: '/original-applause-cheer-outro.mp3',
};

/**
 * Inline AudioWorklet processor source for glitch-free, zero-latency bidirectional
 * vinyl groove scrubbing on the dedicated audio rendering thread.
 */
const SCRATCH_WORKLET_CODE = `
class VinylScratchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wax = new Float32Array(0);
    this.playhead = 0;
    this.smoothedVelocity = 0;
    this.targetVelocity = 0;
    this.active = false;
    this.noiseState = 0;
    this.lpState = 0;
    this.rngState = 2463534242;
    this.deckPitchOffset = 1.0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'buffer' && msg.buffer) {
        this.wax = new Float32Array(msg.buffer);
        this.playhead = Math.min(this.playhead, Math.max(0, this.wax.length - 1));
      } else if (msg.type === 'velocity') {
        this.targetVelocity = Number.isFinite(msg.velocity) ? msg.velocity : 0;
        if (typeof msg.active === 'boolean') this.active = msg.active;
        if (typeof msg.deckPitchOffset === 'number') this.deckPitchOffset = msg.deckPitchOffset;
      } else if (msg.type === 'resetHead') {
        if (this.wax.length > 0) {
          this.playhead = (msg.ratio || 0) * this.wax.length;
        }
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0]?.[0];
    if (!out) return true;
    const wax = this.wax;
    const bufLen = wax.length;
    if (bufLen < 4) {
      out.fill(0);
      return true;
    }

    const sr = sampleRate || 44100;
    const smoothAlpha = Math.min(1, 1 - Math.exp(-1 / (sr * 0.0045)));
    const lpAlpha = Math.min(1, 1 - Math.exp((-2 * Math.PI * 5200) / sr));

    for (let i = 0; i < out.length; i += 1) {
      const target = this.active ? this.targetVelocity * this.deckPitchOffset : 0;
      this.smoothedVelocity += (target - this.smoothedVelocity) * smoothAlpha;

      const vel = this.smoothedVelocity;
      const absVel = Math.abs(vel);
      if (absVel < 0.012) {
        out[i] = 0;
        continue;
      }

      this.playhead += vel;
      while (this.playhead >= bufLen) this.playhead -= bufLen;
      while (this.playhead < 0) this.playhead += bufLen;

      const idx0 = Math.floor(this.playhead);
      const idx1 = (idx0 + 1) % bufLen;
      const frac = this.playhead - idx0;
      const rawSample = wax[idx0] * (1 - frac) + wax[idx1] * frac;

      const velGain = Math.min(1.0, Math.pow(absVel / 0.85, 0.48)) * 0.96;

      let x = this.rngState;
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      this.rngState = x;
      const white = ((x >>> 0) / 4294967296) * 2 - 1;
      const hpNoise = white - this.noiseState;
      this.noiseState = white * 0.72 + this.noiseState * 0.28;
      const friction = hpNoise * Math.min(0.11, absVel * 0.032);

      const pre = (rawSample * velGain + friction) * 1.18;
      this.lpState += (pre - this.lpState) * lpAlpha;
      const tone = this.lpState * 0.65 + pre * 0.35;
      out[i] = Math.tanh(tone * 1.25);
    }

    // Mirror mono scratch voice to stereo right channel if present
    if (outputs[0][1]) {
      outputs[0][1].set(out);
    }
    return true;
  }
}

registerProcessor('vinyl-scratch-processor', VinylScratchProcessor);
`;

/**
 * Web Audio API DJ Scratch & Live Performance FX Synthesizer.
 *
 * Features a true continuous phase-locked bidirectional Vinyl Scratch Engine
 * (AudioWorklet + ScriptProcessor fallback) running through a studio DJ phono
 * channel strip (presence EQ + analog warmth + dynamics compressor) so manual
 * turntable scratches, backspins, and Super Scratch solos cut loudly and
 * realistically over YouTube mixes.
 */
class DjAudioFxEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private scratchBusGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private waxBuffers: Partial<Record<ScratchWaxPreset, Float32Array>> = {};
  private waxAudioBuffers: Partial<Record<ScratchWaxPreset, AudioBuffer>> = {};
  private activeWaxPreset: ScratchWaxPreset = 'ahh';
  private applauseAudioEls: Partial<Record<ApplauseVariant, HTMLAudioElement>> = {};
  private applauseBuffers: Partial<Record<ApplauseVariant, AudioBuffer>> = {};
  private applauseBufferPromises: Partial<Record<ApplauseVariant, Promise<AudioBuffer | null>>> = {};
  private activeApplauseEl: HTMLAudioElement | null = null;
  private activeApplauseSource: AudioBufferSourceNode | null = null;
  private activeSynthNodes: AudioNode[] = [];
  private activeApplauseVariant: ApplauseVariant = 'intro';
  private lastApplauseMode: 'webaudio-mp3' | 'webaudio-synth' | 'html-audio' | 'none' = 'none';

  // Continuous Vinyl Scratch real-time engine (AudioWorklet preferred, ScriptProcessor fallback)
  private scratchWorkletNode: AudioWorkletNode | null = null;
  private scratchScriptNode: ScriptProcessorNode | null = null;
  private scratchWorkletLoading = false;
  private scratchDspState: ScratchDspState = createInitialScratchDspState();
  private scratchDeckPitchOffset = 1.0;
  private scratchStopWatchdogId: number | null = null;
  private scratchStrokeTimers: number[] = [];
  private activeLiveScratchPcm: Float32Array | null = null;
  private usingRealDeckScratch = false;

  // Live Real-Audio Beat-Repeat Looper (slices real song PCM when tab audio is captured)
  private liveRepeatSource: AudioBufferSourceNode | null = null;
  private liveRepeatFilter: BiquadFilterNode | null = null;
  private liveRepeatGain: GainNode | null = null;
  private liveRepeatBasePcm: Float32Array | null = null;
  private liveRepeatSampleRate = 44100;

  // Continuous XY pad nodes
  private xyOsc1: OscillatorNode | null = null;
  private xyOsc2: OscillatorNode | null = null;
  private xyNoise: AudioBufferSourceNode | null = null;
  private xyFilter: BiquadFilterNode | null = null;
  private xyGain: GainNode | null = null;

  // Continuous Space Filter & Wash Out nodes
  private spaceSource: AudioBufferSourceNode | null = null;
  private spaceFilter: BiquadFilterNode | null = null;
  private spaceGain: GainNode | null = null;
  private washSource: AudioBufferSourceNode | null = null;
  private washFilter: BiquadFilterNode | null = null;
  private washGain: GainNode | null = null;

  private masterLevel = 0.9;
  private masterMuted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();

        // Master output bus with gentle club-level protection limiter
        const masterComp = this.ctx.createDynamicsCompressor();
        masterComp.threshold.value = -6;
        masterComp.knee.value = 10;
        masterComp.ratio.value = 4;
        masterComp.attack.value = 0.003;
        masterComp.release.value = 0.12;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterMuted ? 0 : this.masterLevel * 0.95;
        this.masterGain.connect(masterComp);
        masterComp.connect(this.ctx.destination);

        // Dedicated Phono Scratch Channel Strip (presence + bass body + punch compressor)
        const lowShelf = this.ctx.createBiquadFilter();
        lowShelf.type = 'lowshelf';
        lowShelf.frequency.value = 180;
        lowShelf.gain.value = 3.5;

        const presencePeak = this.ctx.createBiquadFilter();
        presencePeak.type = 'peaking';
        presencePeak.frequency.value = 1950;
        presencePeak.Q.value = 1.05;
        presencePeak.gain.value = 4.5;

        const scratchComp = this.ctx.createDynamicsCompressor();
        scratchComp.threshold.value = -14;
        scratchComp.knee.value = 8;
        scratchComp.ratio.value = 5.5;
        scratchComp.attack.value = 0.002;
        scratchComp.release.value = 0.08;

        this.scratchBusGain = this.ctx.createGain();
        this.scratchBusGain.gain.value = 1.28;

        this.scratchBusGain.connect(lowShelf);
        lowShelf.connect(presencePeak);
        presencePeak.connect(scratchComp);
        scratchComp.connect(this.masterGain);

        this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
        this.ensureWaxBuffer(this.ctx, this.activeWaxPreset);
        this.initScratchNode(this.ctx);
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private ensureWaxBuffer(ctx: AudioContext, preset: ScratchWaxPreset): Float32Array {
    let pcm = this.waxBuffers[preset];
    if (!pcm) {
      pcm = generateWaxSampleBuffer(preset, ctx.sampleRate);
      this.waxBuffers[preset] = pcm;
      const ab = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
      ab.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
      this.waxAudioBuffers[preset] = ab;
    }
    return pcm;
  }

  /**
   * Initializes the continuous bidirectional scratch processor:
   * immediately connects a synchronous ScriptProcessor fallback so the very first
   * touch produces zero-latency audio, then hot-upgrades to AudioWorkletNode once ready.
   */
  private initScratchNode(ctx: AudioContext): void {
    if (!this.scratchBusGain) return;

    // 1. Immediate synchronous ScriptProcessorNode so the very first drag works instantly
    if (!this.scratchScriptNode && typeof ctx.createScriptProcessor === 'function') {
      try {
        const proc = ctx.createScriptProcessor(512, 0, 2);
        proc.onaudioprocess = (ev) => {
          const left = ev.outputBuffer.getChannelData(0);
          const right = ev.outputBuffer.getChannelData(1);
          // Once AudioWorklet takes over, output silence on fallback node
          if (this.scratchWorkletNode) {
            left.fill(0);
            right.fill(0);
            return;
          }
          const wax = this.activeLiveScratchPcm ?? this.waxBuffers[this.activeWaxPreset];
          if (!wax) {
            left.fill(0);
            right.fill(0);
            return;
          }
          const savedTarget = this.scratchDspState.targetVelocity;
          this.scratchDspState.targetVelocity = savedTarget * this.scratchDeckPitchOffset;
          stepScratchDsp(this.scratchDspState, wax, left, ctx.sampleRate);
          this.scratchDspState.targetVelocity = savedTarget;
          right.set(left);
        };
        proc.connect(this.scratchBusGain);
        this.scratchScriptNode = proc;
      } catch {
        // Ignore if deprecated/unavailable
      }
    }

    // 2. Async upgrade to dedicated audio-thread AudioWorkletNode
    if (
      !this.scratchWorkletNode &&
      !this.scratchWorkletLoading &&
      typeof AudioWorkletNode !== 'undefined' &&
      ctx.audioWorklet &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined'
    ) {
      this.scratchWorkletLoading = true;
      const blob = new Blob([SCRATCH_WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      ctx.audioWorklet
        .addModule(url)
        .then(() => {
          URL.revokeObjectURL(url);
          if (!this.ctx || !this.scratchBusGain) return;
          const node = new AudioWorkletNode(this.ctx, 'vinyl-scratch-processor', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          const pcm = this.ensureWaxBuffer(this.ctx, this.activeWaxPreset);
          node.port.postMessage({ type: 'buffer', buffer: pcm });
          node.port.postMessage({
            type: 'velocity',
            velocity: this.scratchDspState.targetVelocity,
            active: this.scratchDspState.active,
            deckPitchOffset: this.scratchDeckPitchOffset,
          });
          node.connect(this.scratchBusGain);
          this.scratchWorkletNode = node;
          // Disconnect fallback script node cleanly once worklet is live
          if (this.scratchScriptNode) {
            try {
              this.scratchScriptNode.disconnect();
            } catch {
              // ignore
            }
            this.scratchScriptNode = null;
          }
        })
        .catch(() => {
          URL.revokeObjectURL(url);
          // Fallback ScriptProcessorNode continues handling real-time audio seamlessly
        })
        .finally(() => {
          this.scratchWorkletLoading = false;
        });
    }
  }

  private postScratchState(velocity: number, active: boolean, deckAccent: 'A' | 'B'): void {
    this.scratchDeckPitchOffset = deckAccent === 'A' ? 1.0 : 1.06;
    this.scratchDspState.targetVelocity = velocity;
    this.scratchDspState.active = active;

    if (this.scratchWorkletNode) {
      this.scratchWorkletNode.port.postMessage({
        type: 'velocity',
        velocity,
        active,
        deckPitchOffset: this.scratchDeckPitchOffset,
      });
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setMasterLevel(volume: number, muted: boolean): void {
    this.masterLevel = Math.max(0, Math.min(1, volume));
    this.masterMuted = muted;
    if (this.activeApplauseEl) {
      const baseScale = this.activeApplauseVariant === 'farewell' ? 0.92 : 0.78;
      this.activeApplauseEl.muted = muted;
      this.activeApplauseEl.volume = Math.max(0, Math.min(1, this.masterLevel * baseScale));
    }
    if (!this.masterGain || !this.ctx) return;
    const target = muted ? 0 : this.masterLevel * 0.95;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
  }

  /**
   * Switches the active Vinyl Battle Record sample ('ahh' | 'fresh' | 'beat').
   */
  setScratchWaxPreset(preset: ScratchWaxPreset): void {
    this.activeWaxPreset = preset;
    if (!this.ctx) return;
    const pcm = this.ensureWaxBuffer(this.ctx, preset);
    this.scratchDspState.playhead = 0;
    if (this.scratchWorkletNode) {
      this.scratchWorkletNode.port.postMessage({ type: 'buffer', buffer: pcm });
      this.scratchWorkletNode.port.postMessage({ type: 'resetHead', ratio: 0 });
    }
  }

  getScratchWaxPreset(): ScratchWaxPreset {
    return this.activeWaxPreset;
  }

  /**
   * Indica si el motor de scratch está usando el audio REAL capturado del plato.
   */
  isUsingRealDeckAudio(): boolean {
    return this.usingRealDeckScratch || audioSignalBus.hasLiveDeckAudio();
  }

  /**
   * Carga en el procesador de scratch el audio REAL recién capturado del plato si existe;
   * si no, mantiene el vinilo seleccionado.
   */
  private loadScratchSourceBuffer(ctx: AudioContext): boolean {
    const snap = audioSignalBus.getLiveDeckAudioSnapshot(2.2);
    if (snap && snap.pcm.length >= 1024) {
      audioSignalBus.setDeckBufferFrozen(true);
      this.activeLiveScratchPcm = snap.pcm;
      this.usingRealDeckScratch = true;
      // Posicionar el cabezal en el 78% final para poder arrastrar atrás y adelante sobre el beat actual
      const startRatio = 0.78;
      this.scratchDspState.playhead = Math.floor(snap.pcm.length * startRatio);
      if (this.scratchWorkletNode) {
        this.scratchWorkletNode.port.postMessage({ type: 'buffer', buffer: snap.pcm });
        this.scratchWorkletNode.port.postMessage({ type: 'resetHead', ratio: startRatio });
      }
      return true;
    }

    this.activeLiveScratchPcm = null;
    this.usingRealDeckScratch = false;
    const wax = this.ensureWaxBuffer(ctx, this.activeWaxPreset);
    if (this.scratchWorkletNode) {
      this.scratchWorkletNode.port.postMessage({ type: 'buffer', buffer: wax });
    }
    return false;
  }

  /**
   * Engages the continuous vinyl scratch engine when the DJ places their hand on the disc.
   * Automatically uses real live deck song audio when Tab Audio capture is active.
   */
  startContinuousScratch(deckAccent: 'A' | 'B'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.clearStrokeTimers();
    this.loadScratchSourceBuffer(ctx);
    this.playNeedleTouch();
    this.postScratchState(0, true, deckAccent);
  }

  /**
   * Feeds instantaneous turntable velocity (deg/s) directly into the continuous bidirectional
   * vinyl scratch DSP. Automatically settles to 0 if the hand pauses on the disc.
   */
  updateContinuousScratch(angularVelocityDegPerSec: number, deckAccent: 'A' | 'B'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const speedRatio = angularVelocityToScratchSpeed(angularVelocityDegPerSec);
    this.postScratchState(speedRatio, true, deckAccent);

    if (this.scratchStopWatchdogId !== null) {
      window.clearTimeout(this.scratchStopWatchdogId);
    }
    this.scratchStopWatchdogId = window.setTimeout(() => {
      if (this.scratchDspState.active) {
        this.postScratchState(0, true, deckAccent);
      }
      this.scratchStopWatchdogId = null;
    }, 55);
  }

  /**
   * Disengages the continuous vinyl scratch voice when hand + slipmat inertia finish.
   */
  stopContinuousScratch(deckAccent: 'A' | 'B' = 'A'): void {
    if (this.scratchStopWatchdogId !== null) {
      window.clearTimeout(this.scratchStopWatchdogId);
      this.scratchStopWatchdogId = null;
    }
    this.postScratchState(0, false, deckAccent);
    this.activeLiveScratchPcm = null;
    this.usingRealDeckScratch = false;
    audioSignalBus.setDeckBufferFrozen(false);
  }

  private clearStrokeTimers(): void {
    for (const id of this.scratchStrokeTimers) {
      window.clearTimeout(id);
    }
    this.scratchStrokeTimers = [];
  }

  /**
   * Triggers a realistic curved hand-whip scratch stroke (used for keyboard arrows
   * and BPM-synced Super Scratch solos) through the continuous bidirectional vinyl engine.
   */
  triggerVinylScratchGrain(kinematics: ScratchKinematics, deckAccent: 'A' | 'B'): void {
    if (kinematics.direction === 'idle' || kinematics.intensity < 0.05) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.activeLiveScratchPcm && audioSignalBus.hasLiveDeckAudio()) {
      this.loadScratchSourceBuffer(ctx);
    }

    const peakSpeed = angularVelocityToScratchSpeed(kinematics.angularVelocityDegPerSec);
    const boostedPeak =
      Math.sign(peakSpeed || (kinematics.direction === 'forward' ? 1 : -1)) *
      Math.max(1.25, Math.min(2.85, Math.abs(peakSpeed) * 1.15));

    const steps = [
      { ms: 0, mult: 0.65 },
      { ms: 22, mult: 1.0 },
      { ms: 54, mult: 0.78 },
      { ms: 86, mult: 0.25 },
      { ms: 112, mult: 0 },
    ];

    this.postScratchState(boostedPeak * steps[0].mult, true, deckAccent);
    for (let i = 1; i < steps.length; i += 1) {
      const st = steps[i];
      const timerId = window.setTimeout(() => {
        if (st.mult === 0) {
          this.postScratchState(0, false, deckAccent);
        } else {
          this.postScratchState(boostedPeak * st.mult, true, deckAccent);
        }
      }, st.ms);
      this.scratchStrokeTimers.push(timerId);
    }
  }

  /**
   * Captura y reproduce en bucle continuo (0 latencia) un fragmento REAL del audio del plato
   * (1/16, 1/8, 1/4, 1/2 o 1 beat) estilo YouDJ / Pioneer RMX cuando el audio de pestaña está activo.
   * Devuelve `true` si se activó el bucle sobre audio real, o `false` para usar el motor híbrido YouTube.
   */
  startLiveBeatRepeat(beats: number, bpm: number, tension = 0): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    const safeBpm = Math.max(60, Math.min(200, bpm || 120));
    const sliceSec = Math.max(0.035, Math.min(1.8, (60 / safeBpm) * beats));

    // Reutilizar el buffer base si ya estamos redimensionando en vivo (ej. 1/2 -> 1/4 -> 1/8 -> 1/16)
    if (!this.liveRepeatBasePcm) {
      const snap = audioSignalBus.getLiveDeckAudioSnapshot(1.6);
      if (!snap || snap.pcm.length < 512) return false;
      audioSignalBus.setDeckBufferFrozen(true);
      this.liveRepeatBasePcm = snap.pcm;
      this.liveRepeatSampleRate = snap.sampleRate;
    }

    this.stopLiveBeatRepeatNodesOnly();

    const sr = this.liveRepeatSampleRate || ctx.sampleRate || 44100;
    const sliceLen = Math.max(256, Math.min(this.liveRepeatBasePcm.length, Math.round(sr * sliceSec)));
    const offset = Math.max(0, this.liveRepeatBasePcm.length - sliceLen);

    const ab = ctx.createBuffer(1, sliceLen, sr);
    const ch = ab.getChannelData(0);
    const fadeSamples = Math.min(Math.floor(sliceLen / 8), Math.round(sr * 0.0035));
    for (let i = 0; i < sliceLen; i += 1) {
      let sample = this.liveRepeatBasePcm[offset + i];
      if (i < fadeSamples) sample *= i / Math.max(1, fadeSamples);
      else if (i > sliceLen - fadeSamples) sample *= (sliceLen - i) / Math.max(1, fadeSamples);
      ch[i] = sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = ab;
    src.loop = true;
    // Ligera subida de pitch opcional cuando `tension > 0` (estilo build-up club)
    src.playbackRate.value = 1 + Math.max(0, Math.min(1, tension)) * 0.16;

    const filter = ctx.createBiquadFilter();
    filter.type = tension > 0.15 ? 'highpass' : 'lowshelf';
    filter.frequency.value = tension > 0.15 ? 120 + tension * 1400 : 120;
    filter.Q.value = tension > 0.15 ? 1.4 + tension * 3.5 : 0.7;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(1.08, now + 0.012);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    this.liveRepeatSource = src;
    this.liveRepeatFilter = filter;
    this.liveRepeatGain = gain;
    return true;
  }

  private stopLiveBeatRepeatNodesOnly(): void {
    if (this.liveRepeatSource) {
      try {
        this.liveRepeatSource.stop();
        this.liveRepeatSource.disconnect();
      } catch {
        // ignore
      }
      this.liveRepeatSource = null;
    }
    if (this.liveRepeatFilter) {
      try {
        this.liveRepeatFilter.disconnect();
      } catch {
        // ignore
      }
      this.liveRepeatFilter = null;
    }
    if (this.liveRepeatGain) {
      try {
        this.liveRepeatGain.disconnect();
      } catch {
        // ignore
      }
      this.liveRepeatGain = null;
    }
  }

  stopLiveBeatRepeat(): void {
    this.stopLiveBeatRepeatNodesOnly();
    this.liveRepeatBasePcm = null;
    audioSignalBus.setDeckBufferFrozen(false);
  }

  /**
   * Plays a crisp vinyl grab thump + cartridge micro-click when touching the disc.
   */
  playNeedleTouch(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Sub-platter finger tap thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.055);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);

    // Subtle phono needle crackle tick
    if (this.noiseBuffer) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200;
      bp.Q.value = 2.0;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.16, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      nSrc.start(now, Math.random() * 0.6, 0.03);
    }
  }

  /**
   * Vinyl Power-Down Brake sound (uses REAL captured deck audio if available, otherwise wax buffer).
   * Smoothly decelerates turntable motor from 1.0x down to 0.04x before automatic deck pause.
   */
  playVinylBrake(durationSec = 1.15): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.scratchBusGain) return false;
    const now = ctx.currentTime;

    let playBuf: AudioBuffer | null = null;
    let usedRealDeck = false;
    const snap = audioSignalBus.getLiveDeckAudioSnapshot(1.6);
    if (snap && snap.pcm.length >= 512) {
      const ab = ctx.createBuffer(1, snap.pcm.length, snap.sampleRate);
      ab.copyToChannel(snap.pcm as Float32Array<ArrayBuffer>, 0);
      playBuf = ab;
      usedRealDeck = true;
    } else {
      this.ensureWaxBuffer(ctx, this.activeWaxPreset);
      playBuf = this.waxAudioBuffers[this.activeWaxPreset] ?? null;
    }
    if (!playBuf) return false;

    const src = ctx.createBufferSource();
    src.buffer = playBuf;
    src.loop = true;
    src.playbackRate.setValueAtTime(usedRealDeck ? 1.0 : 1.15, now);
    src.playbackRate.exponentialRampToValueAtTime(0.04, now + durationSec);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(usedRealDeck ? 6800 : 4200, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + durationSec);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(usedRealDeck ? 1.05 : 0.72, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.scratchBusGain);
    src.start(now, 0, durationSec + 0.06);
    return usedRealDeck;
  }

  /**
   * High-impact Backspin / Rewind (0% GPU): reverses live deck song buffer at rapid whip speed,
   * or synthesizes an authentic vinyl spin-back zip when Tab Audio is not active.
   */
  playBackspin(durationSec = 1.05): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.scratchBusGain) return false;
    const now = ctx.currentTime;

    let playBuf: AudioBuffer | null = null;
    let usedReal = false;
    const snap = audioSignalBus.getLiveDeckAudioSnapshot(1.5);
    if (snap && snap.pcm.length >= 512) {
      const reversed = new Float32Array(snap.pcm.length);
      for (let i = 0; i < snap.pcm.length; i += 1) {
        reversed[i] = snap.pcm[snap.pcm.length - 1 - i];
      }
      const ab = ctx.createBuffer(1, reversed.length, snap.sampleRate);
      ab.copyToChannel(reversed as Float32Array<ArrayBuffer>, 0);
      playBuf = ab;
      usedReal = true;
    } else {
      const wax = this.ensureWaxBuffer(ctx, this.activeWaxPreset);
      const revWax = new Float32Array(wax.length);
      for (let i = 0; i < wax.length; i += 1) revWax[i] = wax[wax.length - 1 - i];
      const ab = ctx.createBuffer(1, revWax.length, ctx.sampleRate);
      ab.copyToChannel(revWax as Float32Array<ArrayBuffer>, 0);
      playBuf = ab;
    }

    const src = ctx.createBufferSource();
    src.buffer = playBuf;
    src.loop = true;
    // Fast whip acceleration -> coast down to crisp stop
    src.playbackRate.setValueAtTime(1.4, now);
    src.playbackRate.exponentialRampToValueAtTime(3.6, now + durationSec * 0.28);
    src.playbackRate.exponentialRampToValueAtTime(0.18, now + durationSec);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + durationSec * 0.3);
    bp.frequency.exponentialRampToValueAtTime(420, now + durationSec);
    bp.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(usedReal ? 1.0 : 0.78, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.scratchBusGain);
    src.start(now, 0, durationSec + 0.05);
    return usedReal;
  }

  /**
   * Classic Pioneer DJM Echo Freeze (0% GPU): captures a real 3/4-beat slice of the song
   * (or warm dub chord fallback) and decays it through a tempo-locked feedback echo tail.
   */
  playEchoFreeze(bpm: number): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;
    const now = ctx.currentTime;
    const safeBpm = Math.max(65, Math.min(195, bpm || 122));
    const dottedEighthSec = Math.max(0.16, Math.min(0.65, (60 / safeBpm) * 0.75));

    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = dottedEighthSec;

    const feedback = ctx.createGain();
    feedback.gain.setValueAtTime(0.66, now);
    feedback.gain.exponentialRampToValueAtTime(0.08, now + dottedEighthSec * 6.5);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 460;

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.95, now);
    wetGain.gain.exponentialRampToValueAtTime(0.001, now + dottedEighthSec * 7);

    delay.connect(hp);
    hp.connect(feedback);
    feedback.connect(delay);
    delay.connect(wetGain);
    wetGain.connect(this.masterGain);

    const snap = audioSignalBus.getLiveDeckAudioSnapshot(dottedEighthSec);
    if (snap && snap.pcm.length >= 256) {
      const ab = ctx.createBuffer(1, snap.pcm.length, snap.sampleRate);
      ab.copyToChannel(snap.pcm as Float32Array<ArrayBuffer>, 0);
      const src = ctx.createBufferSource();
      src.buffer = ab;
      src.connect(delay);
      src.connect(wetGain);
      src.start(now);
      return true;
    }

    // Fallback dub stab when tab audio capture is off
    const freqs = [220, 329.63, 440, 523.25];
    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(delay);
      g.connect(wetGain);
      osc.start(now);
      osc.stop(now + 0.26);
    });
    return false;
  }

  /**
   * Festival 808 Sub-Bass Impact Drop (0% GPU): punchy tuned sub boom (94Hz -> 32Hz).
   */
  playSubBassDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.95);

    const punch = ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(190, now);
    punch.frequency.exponentialRampToValueAtTime(52, now + 0.14);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.78, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    const punchGain = ctx.createGain();
    punchGain.gain.setValueAtTime(0.001, now);
    punchGain.gain.linearRampToValueAtTime(0.32, now + 0.005);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    sub.connect(subGain);
    punch.connect(punchGain);
    subGain.connect(this.masterGain);
    punchGain.connect(this.masterGain);

    sub.start(now);
    punch.start(now);
    sub.stop(now + 1.2);
    punch.stop(now + 0.18);
  }

  /**
   * Press-and-hold Pioneer DJM Wash Out air-filter transition buildup (0% GPU).
   */
  startWashOut(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    this.stopWashOut();
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.Q.value = 3.2;
    hp.frequency.setValueAtTime(420, now);
    hp.frequency.exponentialRampToValueAtTime(4800, now + 2.2);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.45);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    this.washSource = src;
    this.washFilter = hp;
    this.washGain = gain;
  }

  stopWashOut(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.washGain) {
      try {
        this.washGain.gain.cancelScheduledValues(now);
        this.washGain.gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        // ignore
      }
    }
    const oldSrc = this.washSource;
    if (oldSrc) {
      window.setTimeout(() => {
        try {
          oldSrc.stop();
        } catch {
          // ignore
        }
      }, 160);
    }
    this.washSource = null;
    this.washFilter = null;
    this.washGain = null;
  }

  /**
   * Subtle rhythmic sidechain tick to accentuate Trance Gate cuts (0% GPU).
   */
  playTranceGateClick(stepIndex: number, depth = 0.7): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const accent = stepIndex % 4 === 0 ? 1 : 0.55;

    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = stepIndex % 4 === 0 ? 3200 : 2100;
    bp.Q.value = 3.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09 * depth * accent, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    nSrc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    nSrc.start(now, (stepIndex * 0.09) % 1.1, 0.04);
  }

  /**
   * Festival Riser + Sub-Bass Drop impact.
   */
  playRiserAndDrop(durationSec = 2.4): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const riseEnd = now + durationSec * 0.72;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4.2;
    bp.frequency.setValueAtTime(220, now);
    bp.frequency.exponentialRampToValueAtTime(6400, riseEnd);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.01, now);
    nGain.gain.exponentialRampToValueAtTime(0.36, riseEnd);
    nGain.gain.exponentialRampToValueAtTime(0.001, riseEnd + 0.09);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(riseEnd + 0.12);

    const riserOsc = ctx.createOscillator();
    riserOsc.type = 'sawtooth';
    riserOsc.frequency.setValueAtTime(160, now);
    riserOsc.frequency.exponentialRampToValueAtTime(980, riseEnd);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.008, now);
    rGain.gain.linearRampToValueAtTime(0.16, riseEnd);
    rGain.gain.exponentialRampToValueAtTime(0.001, riseEnd + 0.06);
    riserOsc.connect(rGain);
    rGain.connect(this.masterGain);
    riserOsc.start(now);
    riserOsc.stop(riseEnd + 0.08);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, riseEnd);
    sub.frequency.exponentialRampToValueAtTime(34, riseEnd + 0.65);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, riseEnd);
    subGain.gain.linearRampToValueAtTime(0.65, riseEnd + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.001, riseEnd + 0.78);

    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(riseEnd);
    sub.stop(riseEnd + 0.8);
  }

  /**
   * Iconic DJ Airhorn / Dub Siren chord with rhythmic echo.
   */
  playDjSiren(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const hits = [0, 0.24, 0.48];
    const chord = [466.16, 587.33, 698.46, 932.33];

    hits.forEach((offset, idx) => {
      const start = now + offset;
      const dur = idx === hits.length - 1 ? 0.68 : 0.19;
      const hitGain = ctx.createGain();
      hitGain.gain.setValueAtTime(0.001, start);
      hitGain.gain.linearRampToValueAtTime(0.16, start + 0.012);
      hitGain.gain.setValueAtTime(0.14, start + dur * 0.7);
      hitGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(1600, start);

      filter.connect(hitGain);
      hitGain.connect(this.masterGain!);

      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * 0.96, start);
        osc.frequency.exponentialRampToValueAtTime(freq, start + 0.035);
        osc.connect(filter);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      });
    });
  }

  /**
   * Rhythmic Strobe / Beat-Gate pulse chime.
   */
  playStrobePulse(bpm: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const stepSec = 60 / Math.max(80, Math.min(170, bpm)) / 2;

    for (let i = 0; i < 6; i += 1) {
      const t = now + i * stepSec;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640 - i * 45, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + stepSec * 0.65);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + stepSec * 0.7);
    }
  }

  /**
   * Press-and-hold Space Jet Filter sweep.
   */
  startSpaceFilter(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    this.stopSpaceFilter();

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 6.5;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(3800, now + 1.4);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.12);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);

    this.spaceSource = src;
    this.spaceFilter = filter;
    this.spaceGain = gain;
  }

  stopSpaceFilter(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.spaceGain) {
      try {
        this.spaceGain.gain.cancelScheduledValues(now);
        this.spaceGain.gain.setTargetAtTime(0.0001, now, 0.05);
      } catch {
        // ignore
      }
    }
    const oldSrc = this.spaceSource;
    if (oldSrc) {
      window.setTimeout(() => {
        try {
          oldSrc.stop();
        } catch {
          // ignore
        }
      }, 150);
    }
    this.spaceSource = null;
    this.spaceFilter = null;
    this.spaceGain = null;
  }

  /**
   * Interactive 4-Mode Zero-GPU XY Live FX Pad synthesizer.
   * Modes:
   * - 'filter_echo': Classic DJM resonant bandpass filter sweep + air shimmer
   * - 'beat_repeat': Handled via live beat-repeat looper + light tension air
   * - 'trance_gate': Soft ambient pad under rhythmic deck chopper
   * - 'dub_pitch': Warm dub space drone + resonance
   */
  updateXyPad(x: number, y: number, active: boolean, mode: XyPadMode = 'filter_echo'): void {
    if (!active) {
      this.stopXyPad();
      return;
    }

    // In beat_repeat / trance_gate XY modes, skip heavy oscillator tones so the real track shines
    if (mode === 'beat_repeat' || mode === 'trance_gate') {
      this.stopXyPad();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    if (!this.xyGain || !this.xyFilter || !this.xyOsc1 || !this.xyOsc2) {
      const filter = ctx.createBiquadFilter();
      filter.type = mode === 'dub_pitch' ? 'lowpass' : 'bandpass';

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);

      const osc1 = ctx.createOscillator();
      osc1.type = mode === 'dub_pitch' ? 'triangle' : 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';

      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.52;

      osc1.connect(filter);
      osc2.connect(filter);
      noise.connect(noiseGain);
      noiseGain.connect(filter);

      filter.connect(gain);
      gain.connect(this.masterGain);

      osc1.start(now);
      osc2.start(now);
      noise.start(now);

      this.xyOsc1 = osc1;
      this.xyOsc2 = osc2;
      this.xyNoise = noise;
      this.xyFilter = filter;
      this.xyGain = gain;
    }

    const safeX = Math.max(0, Math.min(1, x));
    const safeY = Math.max(0, Math.min(1, y));

    const freqHz =
      mode === 'dub_pitch'
        ? 180 * Math.pow(16, safeX)
        : 220 * Math.pow(24, safeX);
    const pitchBase =
      mode === 'dub_pitch'
        ? 82 * Math.pow(3, safeX)
        : 110 * Math.pow(4, safeX);
    const qVal = 1.8 + safeY * 10;
    const level = (mode === 'dub_pitch' ? 0.08 : 0.1) + safeY * 0.2;

    this.xyFilter.frequency.setTargetAtTime(freqHz, now, 0.02);
    this.xyFilter.Q.setTargetAtTime(qVal, now, 0.02);
    this.xyOsc1.frequency.setTargetAtTime(pitchBase, now, 0.02);
    this.xyOsc2.frequency.setTargetAtTime(pitchBase * 1.5, now, 0.02);
    this.xyGain.gain.setTargetAtTime(level, now, 0.03);
  }

  stopXyPad(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.xyGain) {
      try {
        this.xyGain.gain.cancelScheduledValues(now);
        this.xyGain.gain.setTargetAtTime(0.0001, now, 0.04);
      } catch {
        // ignore
      }
    }
    const osc1 = this.xyOsc1;
    const osc2 = this.xyOsc2;
    const noise = this.xyNoise;
    window.setTimeout(() => {
      try {
        osc1?.stop();
        osc2?.stop();
        noise?.stop();
      } catch {
        // ignore
      }
    }, 140);
    this.xyOsc1 = null;
    this.xyOsc2 = null;
    this.xyNoise = null;
    this.xyFilter = null;
    this.xyGain = null;
  }

  /**
   * Ultra-lightweight, tasteful DJ Color-FX air-filter wash used during AutoMix
   * mid-transitions to glue two tracks together seamlessly (zero GPU cost).
   */
  playSmoothTransitionBridge(durationSec = 3.2, energy: 'subtle' | 'energetic' = 'subtle'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = Math.max(1.4, Math.min(6, durationSec));
    const peakTime = now + dur * 0.55;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = energy === 'energetic' ? 4.5 : 2.8;
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(energy === 'energetic' ? 3800 : 2200, peakTime);
    bp.frequency.exponentialRampToValueAtTime(420, now + dur);

    const gain = ctx.createGain();
    const peakGain = energy === 'energetic' ? 0.14 : 0.085;
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, peakTime);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);

    noise.start(now);
    noise.stop(now + dur + 0.08);
  }

  /**
   * Crisp Web Audio Beat-Roll transient pulse for ultra-fast DJ loops (1/8, 1/4, 1/2, 1 beat).
   * Gives tactile club roll punch synced to the exact beat division with near-zero CPU cost.
   */
  playBeatRollPulse(beats: number, deckAccent: 'A' | 'B', stepIndex: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const isUltraFast = beats <= 0.25;
    const dur = Math.max(0.03, Math.min(0.11, beats * 0.14));
    const accent = stepIndex % 4 === 0 ? 1 : 0.72;

    // Punchy rhythmic tonal chop
    const osc = ctx.createOscillator();
    osc.type = isUltraFast ? 'triangle' : 'sine';
    const baseFreq = deckAccent === 'A' ? 190 : 215;
    const riseSemis = Math.min(8, (stepIndex % 8) * (isUltraFast ? 0.85 : 0.45));
    const startFreq = baseFreq * Math.pow(2, riseSemis / 12);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(68, startFreq * 0.48), now + dur);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.18 * accent, now + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    // Subtle crisp snare-tick transient on 1/8 and 1/4 rolls
    if (this.noiseBuffer && beats <= 0.5) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isUltraFast ? 2600 + (stepIndex % 8) * 180 : 1850;
      bp.Q.value = 2.6;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.11 * accent, now + 0.003);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.055, dur));

      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      nSrc.start(now, (stepIndex * 0.07) % 1.2, 0.06);
    }
  }

  /**
   * Detiene inmediatamente cualquier aplauso en reproducción.
   */
  stopCrowdApplause(): void {
    if (this.activeApplauseSource) {
      try {
        this.activeApplauseSource.onended = null;
        this.activeApplauseSource.stop();
        this.activeApplauseSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.activeApplauseSource = null;
    }

    if (this.activeSynthNodes.length > 0) {
      for (const node of this.activeSynthNodes) {
        try {
          if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
            (node as AudioScheduledSourceNode).stop();
          }
          node.disconnect();
        } catch {
          // Ignore already-stopped synth node
        }
      }
      this.activeSynthNodes = [];
    }

    if (!this.activeApplauseEl) return;
    try {
      this.activeApplauseEl.pause();
      this.activeApplauseEl.currentTime = 0;
    } catch {
      // Ignorar si el elemento aún no está listo
    }
    this.activeApplauseEl = null;
  }

  /**
   * Precarga y decodifica un archivo MP3 de aplausos en memoria Web Audio (`AudioBuffer`)
   * para reproducción instantánea sin bloqueos de autoplay de HTMLAudioElement.
   */
  private preloadApplauseVariant(
    ctx: AudioContext,
    variant: ApplauseVariant,
  ): Promise<AudioBuffer | null> {
    const existing = this.applauseBuffers[variant];
    if (existing) return Promise.resolve(existing);

    const inflight = this.applauseBufferPromises[variant];
    if (inflight) return inflight;

    const promise = fetch(APPLAUSE_AUDIO_PATHS[variant])
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf.slice(0)))
      .then((decoded) => {
        this.applauseBuffers[variant] = decoded;
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        delete this.applauseBufferPromises[variant];
      });

    this.applauseBufferPromises[variant] = promise;
    return promise;
  }

  /**
   * Desbloquea el AudioContext en el primer gesto del usuario y precarga los MP3 de aplausos.
   */
  unlockAndPreloadApplause(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    void this.preloadApplauseVariant(ctx, 'intro');
    void this.preloadApplauseVariant(ctx, 'farewell');
  }

  /**
   * Vincula un desbloqueo automático único al primer toque/clic/tecla en la ventana
   * para que los aplausos automáticos (AutoMix, conteo de 5s, despedida) siempre suenen.
   */
  bindGlobalAudioUnlock(): () => void {
    if (typeof window === 'undefined') return () => {};
    const onFirstGesture = () => {
      this.unlockAndPreloadApplause();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }

  getLastApplausePlaybackMode(): 'webaudio-mp3' | 'webaudio-synth' | 'html-audio' | 'none' {
    return this.lastApplauseMode;
  }

  private playDecodedApplauseBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    variant: ApplauseVariant,
  ): void {
    if (!this.masterGain || this.masterMuted || this.masterLevel <= 0.001) return;
    this.stopCrowdApplause();

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Compensación de sonoridad (+4.5 dB a +5.5 dB sobre el MP3 original de -21 dB) pasando por el limitador master
    const gain = ctx.createGain();
    gain.gain.value = variant === 'farewell' ? 1.85 : 1.65;

    source.connect(gain);
    gain.connect(this.masterGain);

    this.activeApplauseSource = source;
    this.activeApplauseVariant = variant;
    this.lastApplauseMode = 'webaudio-mp3';

    source.onended = () => {
      if (this.activeApplauseSource === source) {
        this.activeApplauseSource = null;
      }
      try {
        gain.disconnect();
      } catch {
        // Ignore disconnect error
      }
    };
    source.start(0);
  }

  /**
   * Respaldo instantáneo 100% Web Audio (aplauso coral estéreo sintetizado de ~4.8s)
   * si el MP3 aún no termina de descargarse o no pudo decodificarse.
   */
  private playSynthesizedApplause(ctx: AudioContext, variant: ApplauseVariant): void {
    if (!this.masterGain || this.masterMuted || this.masterLevel <= 0.001) return;
    this.stopCrowdApplause();

    const durationSec = variant === 'farewell' ? 4.4 : 4.9;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    // Generar multitud de palmas estéreo con ataque suave y caída natural
    const numClaps = 220;
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let seed = ch === 0 ? 133791 : 918273;
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      // Base de murmullo / ambiente de aplauso continuo
      for (let i = 0; i < length; i += 1) {
        const t = i / sampleRate;
        const env =
          t < 0.45
            ? t / 0.45
            : t > durationSec - 1.2
              ? Math.max(0, (durationSec - t) / 1.2)
              : 1;
        data[i] = (nextRand() * 2 - 1) * 0.14 * env;
      }

      // Palmas individuales distribuidas en el tiempo
      for (let c = 0; c < numClaps; c += 1) {
        const startSec = nextRand() * (durationSec - 0.5);
        const startIdx = Math.floor(startSec * sampleRate);
        const clapLen = Math.floor((0.022 + nextRand() * 0.03) * sampleRate);
        const amp = 0.25 + nextRand() * 0.45;
        const envPos =
          startSec < 0.4
            ? startSec / 0.4
            : startSec > durationSec - 1.1
              ? Math.max(0, (durationSec - startSec) / 1.1)
              : 1;
        for (let j = 0; j < clapLen && startIdx + j < length; j += 1) {
          const decay = Math.exp((-j / clapLen) * 5.2);
          data[startIdx + j] += (nextRand() * 2 - 1) * amp * decay * envPos;
        }
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1350;
    bandpass.Q.value = 0.65;

    const gain = ctx.createGain();
    gain.gain.value = 0.72;

    source.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(this.masterGain);

    this.activeApplauseSource = source;
    this.activeSynthNodes = [bandpass, gain];
    this.activeApplauseVariant = variant;
    this.lastApplauseMode = 'webaudio-synth';

    source.onended = () => {
      if (this.activeApplauseSource === source) {
        this.activeApplauseSource = null;
      }
      this.activeSynthNodes = [];
      try {
        bandpass.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    source.start(0);
  }

  /**
   * Reproduce los aplausos reales de /public por Web Audio API (con compensación de volumen
   * e inmunidad a bloqueos de autoplay tras el primer toque), con respaldo automático sintetizado.
   * - `intro`: /original-applause-cheer-intro.mp3
   * - `farewell`: /original-applause-cheer-outro.mp3
   */
  playCrowdApplause(variant: ApplauseVariant = 'intro'): void {
    if (typeof window === 'undefined') return;
    if (this.masterMuted || this.masterLevel <= 0.001) return;

    this.stopCrowdApplause();

    const ctx = this.ensureContext();
    if (ctx && this.masterGain) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const cached = this.applauseBuffers[variant];
      if (cached) {
        this.playDecodedApplauseBuffer(ctx, cached, variant);
        return;
      }

      // Cargar el MP3 real; si demora más de 450ms o falla, disparar respaldo Web Audio instantáneo
      let settled = false;
      const fallbackTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.playSynthesizedApplause(ctx, variant);
        }
      }, 450);

      void this.preloadApplauseVariant(ctx, variant).then((decoded) => {
        window.clearTimeout(fallbackTimer);
        if (settled) return;
        settled = true;
        if (decoded) {
          this.playDecodedApplauseBuffer(ctx, decoded, variant);
        } else {
          this.playSynthesizedApplause(ctx, variant);
        }
      });
      return;
    }

    // Fallback final si Web Audio no está disponible en el navegador
    if (typeof Audio === 'undefined') return;
    let el = this.applauseAudioEls[variant];
    if (!el) {
      el = new Audio(APPLAUSE_AUDIO_PATHS[variant]);
      el.preload = 'auto';
      this.applauseAudioEls[variant] = el;
    }

    el.muted = this.masterMuted;
    el.volume = Math.max(0, Math.min(1, this.masterLevel));
    try {
      el.currentTime = 0;
    } catch {
      // Ignorar si todavía está cargando metadatos
    }

    this.activeApplauseEl = el;
    this.activeApplauseVariant = variant;
    this.lastApplauseMode = 'html-audio';
    el.onended = () => {
      if (this.activeApplauseEl === el) {
        this.activeApplauseEl = null;
      }
    };

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Ignorar si el navegador bloquea reproducción sin gesto previo
      });
    }
  }
}

export const djAudioFx = new DjAudioFxEngine();

