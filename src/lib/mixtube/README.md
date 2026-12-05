# MixTube DJ Engine & Embeddable Module (`src/lib/mixtube`)

Biblioteca modular en TypeScript/React lista para integrarse como una escena/módulo más (**MixTube DJ**) dentro de tu plataforma de visualizaciones dinámicas (WebGL, MilkDrop, Bailarina 3D, etc.), compartiendo audio reactivo en tiempo real desde el **audio del video** o desde el **micrófono**.

## Estructura de módulos principales

| Módulo | Responsabilidad |
| --- | --- |
| `moduleContract.ts` | Contrato de integración (`MixTubeModuleProps`, `MixTubeControllerHandle`, `MixTubePublicState`, `MIXTUBE_VISUALIZATION_DESCRIPTOR`) para incrustar la cabina y controlarla desde un host externo. |
| `audioAnalyzerEngine.ts` | Bus de análisis de audio en tiempo real (`AudioSignalBus`, `AudioReactiveFrame`, `computeBandsFromSpectrum`, `synthesizeMusicalAudioFrame`, `smoothAudioFrame`). Soporta **Sincro Canción** (`song_sync`), **Audio real del Video/Pestaña** (`tab_audio` vía `getDisplayMedia` FFT), **Micrófono FFT** (`mic`) y **Frame externo** (`external`). |
| `streamDeckEngine.ts` | Motor multinivel estilo Elgato Stream Deck (carpetas de 1, 2 y 3+ niveles, breadcrumbs, retorno automático y atajos `[1..8]`). |
| `crossfadeEngine.ts` | Curvas de audio (`equal_power`, `club_punch`, `fast_cut`) y transiciones de video compositor-only (`dissolve`, `wipe`, `zoom`, `cut`). |
| `automixEngine.ts` | Motor AutoMix sin repeticiones, pre-carga silenciosa, Auto-Sync BPM, Auto Bass-Swap y Auto-Loop. |
| `beatGridEngine.ts` | Rejilla de compases y alineación de fase A/B sin GPU. |
| `karaokeEngine.ts` & `micEngine.ts` | Letras sincronizadas LRC y procesador Web Audio de micrófono con salida FFT pre-fader (`sampleFftData()`). |

## Integración en un módulo de visualizaciones dinámicas

```tsx
import { useRef } from 'react';
import {
  MixTubeBoothModule,
  MIXTUBE_VISUALIZATION_DESCRIPTOR,
  type AudioReactiveFrame,
  type MixTubeControllerHandle,
} from './components/MixTubeBoothModule';

export function HostVisualizationWorkspace() {
  const mixTubeRef = useRef<MixTubeControllerHandle>(null);

  const handleAudioFrame = (frame: AudioReactiveFrame) => {
    // Envía bass, mid, treble, beatPulse, rms, spectrum[48] y waveform[64]
    // directamente a tus shaders WebGL (MilkDrop, Dorado 24K, Bailarina 3D...)
    updateWebGlUniforms(frame);
  };

  return (
    <MixTubeBoothModule
      embedded
      initialViewDensity="essential"
      initialAudioInputSource="song_sync" // o 'tab_audio' (audio del video) / 'mic' (micrófono)
      initialVisualizerStyle="hybrid_wave"
      controllerRef={mixTubeRef}
      onAudioFrame={handleAudioFrame}
      onStateChange={(state) => syncHostMonitor(state)}
      visualizationOverlay={(frame) => <MyDynamicWebGLCanvas audio={frame} />}
    />
  );
}
```
