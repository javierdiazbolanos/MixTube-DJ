/**
 * @module mixtube/micEngine
 * @description Procesador de micrófono en vivo para Karaoke 100% Web Audio API (sin GPU).
 *
 * Cadena de señal de escenario en tiempo real:
 * `getUserMedia` -> High-Pass (85Hz) -> Presencia Vocal (3.2kHz) -> `DynamicsCompressorNode`
 *   ├─ Dry Gain (voz directa clara)
 *   ├─ Reverb Send -> `ConvolverNode` (respuesta de impulso de estudio generada por código)
 *   └─ Echo Send -> `DelayNode` (220ms) + Damping Low-Pass + Feedback controlado
 * -> Master Mic Gain -> `AnalyserNode` (medidor VU en tiempo real) -> Salida de audio.
 */

export type MicPresetId = 'studio' | 'concert' | 'club_echo' | 'dry';

export interface MicSettings {
  volume: number; // 0..1.5
  reverb: number; // 0..1
  echo: number; // 0..1
  muted: boolean;
  antiFeedback: boolean;
  preset: MicPresetId;
}

export interface MicPresetDefinition {
  id: MicPresetId;
  label: string;
  description: string;
  reverb: number;
  echo: number;
  delaySec: number;
  feedback: number;
}

export const MIC_PRESETS: Record<MicPresetId, MicPresetDefinition> = {
  studio: {
    id: 'studio',
    label: 'Estudio',
    description: 'Reverb cálida de cabina y eco sutil',
    reverb: 0.3,
    echo: 0.14,
    delaySec: 0.21,
    feedback: 0.24,
  },
  concert: {
    id: 'concert',
    label: 'Concierto',
    description: 'Reverb amplia de escenario grande',
    reverb: 0.58,
    echo: 0.26,
    delaySec: 0.26,
    feedback: 0.34,
  },
  club_echo: {
    id: 'club_echo',
    label: 'Eco Club',
    description: 'Eco rítmico estilo animador y karaoke',
    reverb: 0.25,
    echo: 0.44,
    delaySec: 0.28,
    feedback: 0.42,
  },
  dry: {
    id: 'dry',
    label: 'Voz Seca',
    description: 'Solo compresor vocal sin efectos',
    reverb: 0,
    echo: 0,
    delaySec: 0.2,
    feedback: 0.15,
  },
};

export const DEFAULT_MIC_SETTINGS: MicSettings = {
  volume: 0.9,
  reverb: MIC_PRESETS.studio.reverb,
  echo: MIC_PRESETS.studio.echo,
  muted: false,
  antiFeedback: true,
  preset: 'studio',
};

/**
 * Genera muestras deterministas de respuesta de impulso (Impulse Response) estéreo
 * para alimentar un `ConvolverNode` de reverb de escenario sin cargar archivos externos.
 * Función pura testeable en Node.
 */
export function generateReverbImpulseSamples(
  sampleRate: number,
  durationSec = 1.9,
  decay = 2.6,
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> } {
  const safeRate = Math.max(8_000, Math.round(sampleRate));
  const length = Math.max(256, Math.round(safeRate * Math.max(0.2, durationSec)));
  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  // Generador pseudoaleatorio determinista (LCG) para reverb suave sin picos abruptos
  let seedL = 133791;
  let seedR = 791933;
  const nextRand = (s: number) => (Math.imul(1664525, s) + 1013904223) >>> 0;

  let lpL = 0;
  let lpR = 0;

  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    // Envolvente de ataque suave (pre-delay natural de ~12ms) + caída exponencial
    const attack = Math.min(1, i / Math.max(1, safeRate * 0.012));
    const env = attack * Math.pow(1 - t, decay);

    seedL = nextRand(seedL);
    seedR = nextRand(seedR);
    const whiteL = (seedL / 0xffffffff) * 2 - 1;
    const whiteR = (seedR / 0xffffffff) * 2 - 1;

    // Suavizado paso-bajo progresivo (simula absorción acústica real de sala)
    const damp = 0.28 + 0.55 * t;
    lpL = lpL * damp + whiteL * (1 - damp);
    lpR = lpR * damp + whiteR * (1 - damp);

    left[i] = lpL * env * 0.65;
    right[i] = lpR * env * 0.65;
  }

  return { left, right };
}

/**
 * Convierte el nivel RMS (0..1) de una señal de audio en un porcentaje visual suavizado para el medidor VU.
 */
export function computeMicMeterPercent(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0.002) return 0;
  // Curva perceptiva para que voces normales llenen 45%-85% del medidor
  const normalized = Math.min(1, Math.pow(rms * 3.8, 0.72));
  return Math.round(normalized * 100);
}

/**
 * Motor Web Audio API de Micrófono Karaoke con Reverb (`ConvolverNode`), Eco (`DelayNode`) y Compresor (`DynamicsCompressorNode`).
 */
export class KaraokeMicEngine {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private echoSendGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private echoFeedbackGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuffer: Uint8Array<ArrayBuffer> | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private inputAnalyserBuffer: Uint8Array<ArrayBuffer> | null = null;
  private inputFreqBuffer: Uint8Array<ArrayBuffer> | null = null;
  private settings: MicSettings = { ...DEFAULT_MIC_SETTINGS };
  private active = false;

  public isActive(): boolean {
    return this.active;
  }

  public async start(initialSettings?: Partial<MicSettings>): Promise<void> {
    if (initialSettings) {
      this.settings = { ...this.settings, ...initialSettings };
    }

    if (this.active) {
      this.applySettings(this.settings);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite capturar micrófono en este contexto.');
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API no está disponible en este navegador.');
    }

    let mediaStream: MediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: this.settings.antiFeedback,
          noiseSuppression: true,
          autoGainControl: false,
        },
        video: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new Error(
          'Permiso de micrófono denegado. Actívalo en el candado de tu navegador para cantar en vivo.',
        );
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        throw new Error('No se detectó ningún micrófono conectado al equipo.');
      }
      throw new Error('No se pudo iniciar el micrófono. Verifica la conexión e inténtalo de nuevo.');
    }

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(mediaStream);

    // 1. Filtro paso-alto (85Hz) para eliminar golpes de mano y viento
    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 85;
    highPass.Q.value = 0.7;

    // 2. Realce sutil de presencia vocal (3.2kHz) para cortar sobre la música de YouTube
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.Q.value = 1.1;
    presence.gain.value = 2.6;

    // 3. Compresor de escenario (DynamicsCompressorNode)
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -22;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    // 4. Bus de mezcla: Seco + Reverb (ConvolverNode) + Eco (DelayNode)
    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.92;

    const reverbSendGain = ctx.createGain();
    const convolver = ctx.createConvolver();
    const ir = generateReverbImpulseSamples(ctx.sampleRate, 1.9, 2.6);
    const irBuffer = ctx.createBuffer(2, ir.left.length, ctx.sampleRate);
    irBuffer.copyToChannel(ir.left, 0);
    irBuffer.copyToChannel(ir.right, 1);
    convolver.buffer = irBuffer;

    const echoSendGain = ctx.createGain();
    const delayNode = ctx.createDelay(1.0);
    const echoDamp = ctx.createBiquadFilter();
    echoDamp.type = 'lowpass';
    echoDamp.frequency.value = 3000;
    const echoFeedbackGain = ctx.createGain();

    // 5. Master Gain + AnalyserNode (salida) + Input AnalyserNode pre-fader (aplausómetro sin acople)
    const masterGain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;

    const inputAnalyser = ctx.createAnalyser();
    inputAnalyser.fftSize = 256;
    inputAnalyser.smoothingTimeConstant = 0.55;

    // Enrutamiento de cadena vocal
    source.connect(highPass);
    highPass.connect(inputAnalyser);
    highPass.connect(presence);
    presence.connect(compressor);

    // Rama seca
    compressor.connect(dryGain);
    dryGain.connect(masterGain);

    // Rama Reverb (ConvolverNode)
    compressor.connect(reverbSendGain);
    reverbSendGain.connect(convolver);
    convolver.connect(masterGain);

    // Rama Eco (DelayNode con realimentación amortiguada)
    compressor.connect(echoSendGain);
    echoSendGain.connect(delayNode);
    delayNode.connect(echoDamp);
    echoDamp.connect(masterGain);
    echoDamp.connect(echoFeedbackGain);
    echoFeedbackGain.connect(delayNode);

    // Salida y medidor
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.stream = mediaStream;
    this.source = source;
    this.compressor = compressor;
    this.dryGain = dryGain;
    this.reverbSendGain = reverbSendGain;
    this.convolver = convolver;
    this.echoSendGain = echoSendGain;
    this.delayNode = delayNode;
    this.echoFeedbackGain = echoFeedbackGain;
    this.masterGain = masterGain;
    this.analyser = analyser;
    this.analyserBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.inputAnalyser = inputAnalyser;
    this.inputAnalyserBuffer = new Uint8Array(new ArrayBuffer(inputAnalyser.fftSize));
    this.active = true;

    this.applySettings(this.settings);
  }

  public applySettings(next: Partial<MicSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (!this.ctx || !this.active) return;

    const now = this.ctx.currentTime;
    const presetDef = MIC_PRESETS[this.settings.preset] ?? MIC_PRESETS.studio;
    const targetMaster = this.settings.muted ? 0 : Math.max(0, Math.min(1.5, this.settings.volume));
    const targetReverb = Math.max(0, Math.min(1, this.settings.reverb)) * 0.85;
    const targetEcho = Math.max(0, Math.min(1, this.settings.echo)) * 0.65;

    this.masterGain?.gain.setTargetAtTime(targetMaster, now, 0.025);
    this.reverbSendGain?.gain.setTargetAtTime(targetReverb, now, 0.03);
    this.echoSendGain?.gain.setTargetAtTime(targetEcho, now, 0.03);
    this.delayNode?.delayTime.setTargetAtTime(presetDef.delaySec, now, 0.04);
    this.echoFeedbackGain?.gain.setTargetAtTime(
      targetEcho > 0.01 ? presetDef.feedback : 0,
      now,
      0.04,
    );
  }

  /**
   * Devuelve el nivel instantáneo de entrada vocal (0..100) para el medidor VU.
   */
  public getLevelPercent(): number {
    if (!this.active || !this.analyser || !this.analyserBuffer || this.settings.muted) {
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.analyserBuffer);
    let sumSq = 0;
    for (let i = 0; i < this.analyserBuffer.length; i += 1) {
      const v = (this.analyserBuffer[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.analyserBuffer.length);
    return computeMicMeterPercent(rms);
  }

  /**
   * Devuelve el nivel instantáneo de entrada directa del micrófono (pre-fader, 0..100).
   * Funciona incluso con el altavoz del micrófono silenciado (`muted: true`), ideal para el
   * Aplausómetro sin riesgo de acople/pitido acústico.
   */
  public getInputLevelPercent(): number {
    if (!this.active || !this.inputAnalyser || !this.inputAnalyserBuffer) {
      return 0;
    }
    this.inputAnalyser.getByteTimeDomainData(this.inputAnalyserBuffer);
    let sumSq = 0;
    for (let i = 0; i < this.inputAnalyserBuffer.length; i += 1) {
      const v = (this.inputAnalyserBuffer[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.inputAnalyserBuffer.length);
    return computeMicMeterPercent(rms);
  }

  /**
   * Devuelve arrays FFT (frecuencia + dominio de tiempo) directamente desde el analizador pre-fader
   * del micrófono para alimentar visualizadores reactivos sin abrir un segundo stream de audio.
   */
  public sampleFftData(): {
    frequencyData: Uint8Array<ArrayBuffer>;
    timeDomainData: Uint8Array<ArrayBuffer>;
  } | null {
    if (!this.active || !this.inputAnalyser || !this.inputAnalyserBuffer) {
      return null;
    }
    if (!this.inputFreqBuffer || this.inputFreqBuffer.length !== this.inputAnalyser.frequencyBinCount) {
      this.inputFreqBuffer = new Uint8Array(new ArrayBuffer(this.inputAnalyser.frequencyBinCount));
    }
    this.inputAnalyser.getByteFrequencyData(this.inputFreqBuffer);
    this.inputAnalyser.getByteTimeDomainData(this.inputAnalyserBuffer);
    return {
      frequencyData: this.inputFreqBuffer,
      timeDomainData: this.inputAnalyserBuffer,
    };
  }

  public stop(): void {
    this.active = false;
    try {
      this.source?.disconnect();
      this.compressor?.disconnect();
      this.dryGain?.disconnect();
      this.reverbSendGain?.disconnect();
      this.convolver?.disconnect();
      this.echoSendGain?.disconnect();
      this.delayNode?.disconnect();
      this.echoFeedbackGain?.disconnect();
      this.masterGain?.disconnect();
      this.analyser?.disconnect();
      this.inputAnalyser?.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.compressor = null;
    this.dryGain = null;
    this.reverbSendGain = null;
    this.convolver = null;
    this.echoSendGain = null;
    this.delayNode = null;
    this.echoFeedbackGain = null;
    this.masterGain = null;
    this.analyser = null;
    this.analyserBuffer = null;
    this.inputAnalyser = null;
    this.inputAnalyserBuffer = null;
    this.inputFreqBuffer = null;
  }
}

export const karaokeMicEngine = new KaraokeMicEngine();
