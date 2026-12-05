import { useCallback, useEffect, useState } from 'react';
import {
  Pause,
  Play,
  Radio,
  Smartphone,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_AUTO_ROOM_ID,
  isValidStageMessage,
  normalizeRoomId,
  readRoomIdFromUrl,
  type StageRemoteCommand,
  type StageSyncPayload,
} from '../lib/mixtube/stageSync';
import type { VideoTransitionMode } from '../lib/mixtube/types';
import { ArtworkImage } from './ArtworkImage';
import { StreamDeckKeycap } from './StreamDeckPadBar';

const TRANSITION_MODES: Array<{ id: VideoTransitionMode; label: string }> = [
  { id: 'dissolve', label: 'Disolver' },
  { id: 'wipe', label: 'Cortinilla' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'cut', label: 'Corte' },
];

/**
 * Control Remoto táctil dedicado para Tablet y Smartphone (`?remote=1&room=XXXX`).
 * Se conecta en tiempo real a la cabina MixTube DJ vía SSE + REST para manejar platos,
 * crossfader, AutoMix, Karaoke y un panel visual completo estilo Elgato Stream Deck a distancia.
 */
export function RemoteDeckApp() {
  const [roomId, setRoomId] = useState<string>(() => readRoomIdFromUrl() ?? DEFAULT_AUTO_ROOM_ID);
  const [roomInput, setRoomInput] = useState<string>(() => readRoomIdFromUrl() ?? '');
  const [stageState, setStageState] = useState<StageSyncPayload | null>(null);
  const [connected, setConnected] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);
  const [localCrossfader, setLocalCrossfader] = useState<number>(0);
  const [draggingCf, setDraggingCf] = useState(false);

  // Conectar al flujo SSE en vivo de la cabina
  useEffect(() => {
    let cancelled = false;
    const queryRoom = encodeURIComponent(roomId);

    void fetch(`/api/stage/state?room=${queryRoom}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { state?: unknown } | null) => {
        if (cancelled || !data?.state) return;
        if (isValidStageMessage({ type: 'STAGE_STATE', payload: data.state })) {
          const snap = data.state as StageSyncPayload;
          setStageState(snap);
          if (!draggingCf) setLocalCrossfader(snap.crossfader);
          setConnected(true);
        }
      })
      .catch(() => {});

    const es = new EventSource(`/api/stage/stream?room=${queryRoom}`);
    const onState = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as unknown;
        if (isValidStageMessage({ type: 'STAGE_STATE', payload: parsed })) {
          const snap = parsed as StageSyncPayload;
          setStageState(snap);
          if (!draggingCf) setLocalCrossfader(snap.crossfader);
          setConnected(true);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    es.addEventListener('state', onState as EventListener);
    return () => {
      cancelled = true;
      es.removeEventListener('state', onState as EventListener);
      es.close();
    };
  }, [roomId, draggingCf]);

  const sendCommand = useCallback(
    async (command: StageRemoteCommand, feedbackLabel?: string) => {
      try {
        const targetRoom = stageState?.roomId || roomId;
        const resp = await fetch('/api/stage/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: targetRoom, command }),
        });
        if (resp.ok && feedbackLabel) {
          setLastFeedback(feedbackLabel);
          window.setTimeout(() => {
            setLastFeedback((curr) => (curr === feedbackLabel ? null : curr));
          }, 1600);
        }
      } catch {
        setLastFeedback('Sin conexión con la cabina');
      }
    },
    [roomId, stageState?.roomId],
  );

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = normalizeRoomId(roomInput);
    setRoomId(valid ?? DEFAULT_AUTO_ROOM_ID);
  };

  if (!stageState) {
    return (
      <div
        data-testid="remote-deck-waiting"
        className="min-h-screen w-full bg-[#090B10] text-slate-100 flex flex-col items-center justify-center p-6 text-center gap-5"
      >
        <div className="w-16 h-16 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300">
          <Smartphone className="w-8 h-8" aria-hidden="true" />
        </div>
        <div className="space-y-2 max-w-sm">
          <h1 className="font-display text-2xl font-bold text-white">
            Control Remoto MixTube DJ
          </h1>
          <p className="text-sm text-slate-400">
            Esperando conexión con tu cabina DJ
            {roomId !== DEFAULT_AUTO_ROOM_ID ? ` (Sala ${roomId})` : ''}. Mantén la cabina abierta en tu portátil o PC.
          </p>
        </div>

        <form
          onSubmit={handleRoomSubmit}
          className="flex flex-wrap items-center justify-center gap-2 bg-[#111520] border border-slate-800 rounded-xl p-3 max-w-sm w-full"
        >
          <label htmlFor="remote-room-code" className="text-xs text-slate-400 w-full text-left">
            Código de sala de la cabina
          </label>
          <input
            id="remote-room-code"
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            placeholder="Ej. 4K8M"
            maxLength={12}
            className="flex-1 min-w-[120px] px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-700 text-sm font-mono-tabular uppercase tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold transition-colors"
          >
            Conectar
          </button>
        </form>
      </div>
    );
  }

  const displayedRoom = stageState.roomId || (roomId !== DEFAULT_AUTO_ROOM_ID ? roomId : 'LIVE');
  const activeDeck = stageState.crossfader < 0.5 ? 'A' : 'B';
  const masterVolPct = Math.round((stageState.masterVolume ?? 0.88) * 100);

  return (
    <div
      data-testid="remote-deck-app"
      data-room={displayedRoom}
      className="min-h-screen w-full bg-[#090B10] text-slate-100 flex flex-col"
    >
      {/* Compact Sticky Remote Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 bg-[#0D1018]/95 backdrop-blur-md border-b border-slate-800/90 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-base font-bold text-white whitespace-nowrap">
            MixTube Remoto
          </span>
          <span className="text-xs font-mono-tabular text-sky-300 whitespace-nowrap">
            Sala {displayedRoom}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs shrink-0">
          {lastFeedback && (
            <span className="text-amber-300 font-medium truncate max-w-[140px]">
              {lastFeedback}
            </span>
          )}
          <Radio
            className={`w-4 h-4 ${connected ? 'text-emerald-400' : 'text-slate-500'}`}
            aria-hidden="true"
          />
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto p-3.5 sm:p-5 flex flex-col gap-4">
        {/* Dual Deck Live Transport Strip (Touch-Friendly) */}
        <section aria-label="Platos A y B" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Deck A */}
          <div
            className={`flex items-center gap-3 p-3 rounded-2xl border transition-colors ${
              activeDeck === 'A'
                ? 'bg-[#151A27] border-amber-400/50'
                : 'bg-[#111520] border-slate-800'
            }`}
          >
            {stageState.deckA.track && (
              <ArtworkImage
                src={stageState.deckA.track.thumbnail}
                fallbackSrc={stageState.deckA.track.fallbackArt}
                alt={stageState.deckA.track.title}
                className="w-12 h-12 rounded-xl object-cover shrink-0"
              />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-amber-300 uppercase">Plato A</span>
                {activeDeck === 'A' && (
                  <span className="text-[10px] font-semibold text-emerald-300">AL AIRE</span>
                )}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-white truncate">
                {stageState.deckA.track?.title || 'Sin canción'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {stageState.deckA.track?.artist || '—'}
              </div>
            </div>
            <button
              type="button"
              data-testid="remote-play-a"
              aria-label={stageState.deckA.isPlaying ? 'Pausar Plato A' : 'Reproducir Plato A'}
              onClick={() => void sendCommand({ type: 'toggle_play', deck: 'A' }, 'Plato A')}
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                stageState.deckA.isPlaying
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              }`}
            >
              {stageState.deckA.isPlaying ? (
                <Pause className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Deck B */}
          <div
            className={`flex items-center gap-3 p-3 rounded-2xl border transition-colors ${
              activeDeck === 'B'
                ? 'bg-[#151A27] border-sky-400/50'
                : 'bg-[#111520] border-slate-800'
            }`}
          >
            {stageState.deckB.track && (
              <ArtworkImage
                src={stageState.deckB.track.thumbnail}
                fallbackSrc={stageState.deckB.track.fallbackArt}
                alt={stageState.deckB.track.title}
                className="w-12 h-12 rounded-xl object-cover shrink-0"
              />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-sky-300 uppercase">Plato B</span>
                {activeDeck === 'B' && (
                  <span className="text-[10px] font-semibold text-emerald-300">AL AIRE</span>
                )}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-white truncate">
                {stageState.deckB.track?.title || 'Sin canción'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {stageState.deckB.track?.artist || '—'}
              </div>
            </div>
            <button
              type="button"
              data-testid="remote-play-b"
              aria-label={stageState.deckB.isPlaying ? 'Pausar Plato B' : 'Reproducir Plato B'}
              onClick={() => void sendCommand({ type: 'toggle_play', deck: 'B' }, 'Plato B')}
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                stageState.deckB.isPlaying
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              }`}
            >
              {stageState.deckB.isPlaying ? (
                <Pause className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </section>

        {/* Tactile Crossfader + Video Mode + Master Volume */}
        <section
          aria-label="Crossfader remoto"
          className="bg-[#111520] border border-slate-800 rounded-2xl p-4 flex flex-col gap-3.5"
        >
          <div className="flex items-center justify-between text-xs font-mono-tabular">
            <span className="text-amber-300 font-bold">
              A {Math.round((1 - localCrossfader) * 100)}%
            </span>
            <span className="text-slate-400 font-sans font-medium">Crossfader en Vivo</span>
            <span className="text-sky-300 font-bold">
              B {Math.round(localCrossfader * 100)}%
            </span>
          </div>

          <input
            type="range"
            aria-label="Crossfader remoto A y B"
            min={0}
            max={1}
            step={0.02}
            value={localCrossfader}
            onPointerDown={() => setDraggingCf(true)}
            onPointerUp={() => setDraggingCf(false)}
            onPointerCancel={() => setDraggingCf(false)}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setLocalCrossfader(v);
              void sendCommand({ type: 'set_crossfader', value: v });
            }}
            className="w-full h-10 accent-amber-400 cursor-pointer"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#090B10] border border-slate-800">
              {TRANSITION_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    void sendCommand({ type: 'set_transition_mode', mode: m.id }, `Video: ${m.label}`)
                  }
                  aria-pressed={stageState.transitionMode === m.id}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    stageState.transitionMode === m.id
                      ? 'bg-slate-200 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 min-w-[150px] flex-1 sm:flex-initial">
              <Volume2 className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                type="range"
                aria-label="Volumen maestro remoto"
                min={0}
                max={1}
                step={0.04}
                value={stageState.masterVolume ?? 0.88}
                onChange={(e) =>
                  void sendCommand({
                    type: 'set_master_volume',
                    value: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-sky-400 cursor-pointer"
              />
              <span className="text-xs font-mono-tabular text-slate-300 w-9 text-right">
                {masterVolPct}%
              </span>
            </div>
          </div>
        </section>

        {/* Full Elgato Stream Deck Tactile Visual Grid for Tablet / Smartphone */}
        <section
          aria-label="Stream Deck Remoto"
          className="bg-[#111520] border border-slate-800 rounded-2xl p-3.5 sm:p-4"
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-xs sm:text-sm font-bold tracking-wide uppercase text-slate-100">
              Consola Visual Stream Deck
            </h2>
            <span className="text-[11px] text-slate-400">
              Toque directo · Sincronizado con TV
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <StreamDeckKeycap
              icon="mix_now"
              label="Mezclar Ya"
              sublabel="Cruzar A ↔ B"
              accent="sky"
              testId="remote-sd-mix"
              onClick={() => void sendCommand({ type: 'mix_next_now' }, 'Mezclando...')}
            />

            <StreamDeckKeycap
              icon="automix"
              label="AutoMix"
              sublabel={stageState.autoMixEnabled ? 'Activo' : 'Activar'}
              active={Boolean(stageState.autoMixEnabled)}
              accent="amber"
              badgeText={stageState.autoMixEnabled ? 'ON' : undefined}
              testId="remote-sd-automix"
              onClick={() => void sendCommand({ type: 'toggle_automix' }, 'AutoMix')}
            />

            <StreamDeckKeycap
              icon="karaoke"
              label="Karaoke"
              sublabel={stageState.karaokeEnabled ? 'Letras ON' : 'Letras TV'}
              active={stageState.karaokeEnabled}
              accent="amber"
              badgeText={stageState.karaokeEnabled ? 'ON' : undefined}
              testId="remote-sd-karaoke"
              onClick={() => void sendCommand({ type: 'toggle_karaoke' }, 'Karaoke')}
            />

            <StreamDeckKeycap
              icon="titles"
              label="Títulos TV"
              sublabel={stageState.titlesEnabled ? 'Visibles' : 'Ocultos'}
              active={stageState.titlesEnabled}
              accent="sky"
              badgeText={stageState.titlesEnabled ? 'ON' : 'OFF'}
              testId="remote-sd-titles"
              onClick={() => void sendCommand({ type: 'toggle_titles' }, 'Títulos')}
            />

            <StreamDeckKeycap
              icon="super_scratch"
              label="Super Scratch"
              sublabel="Vinilo batalla"
              active={stageState.activeFx === 'super_scratch'}
              accent="amber"
              testId="remote-sd-scratch"
              onClick={() =>
                void sendCommand({ type: 'trigger_fx', fx: 'super_scratch' }, 'Scratch!')
              }
            />

            <StreamDeckKeycap
              icon="riser_drop"
              label="Riser + Drop"
              sublabel="Subida club"
              active={stageState.activeFx === 'riser_drop'}
              accent="violet"
              testId="remote-sd-riser"
              onClick={() =>
                void sendCommand({ type: 'trigger_fx', fx: 'riser_drop' }, 'Riser + Drop')
              }
            />

            <StreamDeckKeycap
              icon="brake"
              label="Freno Vinilo"
              sublabel="Parada plato"
              active={stageState.activeFx === 'brake'}
              accent="rose"
              testId="remote-sd-brake"
              onClick={() => void sendCommand({ type: 'trigger_fx', fx: 'brake' }, 'Freno')}
            />

            <StreamDeckKeycap
              icon="siren"
              label="Sirena Club"
              sublabel="Efecto DJ"
              active={stageState.activeFx === 'siren'}
              accent="rose"
              testId="remote-sd-siren"
              onClick={() => void sendCommand({ type: 'trigger_fx', fx: 'siren' }, 'Sirena')}
            />

            <StreamDeckKeycap
              icon="visualizer"
              label="Visualizador"
              sublabel={stageState.showTvVisualizer ? '2D Activo' : 'Apagado'}
              active={stageState.showTvVisualizer}
              accent="sky"
              badgeText={stageState.showTvVisualizer ? 'ON' : 'OFF'}
              testId="remote-sd-visualizer"
              onClick={() => void sendCommand({ type: 'toggle_visualizer' }, 'Visualizador')}
            />

            <StreamDeckKeycap
              icon="next_singer"
              label="Cantante"
              sublabel={
                stageState.waitingSingersCount && stageState.waitingSingersCount > 0
                  ? `${stageState.waitingSingersCount} en cola`
                  : 'Lanzar turno'
              }
              active={Boolean(stageState.waitingSingersCount && stageState.waitingSingersCount > 0)}
              accent="emerald"
              testId="remote-sd-singer"
              onClick={() =>
                void sendCommand({ type: 'launch_next_singer' }, 'Siguiente cantante')
              }
            />
          </div>
        </section>
      </main>
    </div>
  );
}
