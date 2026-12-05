import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Link2,
  ListPlus,
  Loader2,
  Mic2,
  Music,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AutoMixSource, DeckId, MusicStyle, Track } from '../types/dj';
import { MUSIC_STYLES } from '../data/catalog';
import { formatTimecode } from '../utils/djEngine';
import { ArtworkImage } from './ArtworkImage';

export type LibraryTab = 'buscar' | 'estilos' | 'playlist' | 'cola';

interface LibraryDockProps {
  activeTab: LibraryTab;
  onChangeTab: (tab: LibraryTab) => void;
  catalogTracks: Track[];
  searchResults: Track[];
  searchSource: string | null;
  lastSearchQuery?: string;
  searchTotalBeforeFilter?: number | null;
  onlyLyricsFilter: boolean;
  onToggleOnlyLyricsFilter: (enabled: boolean) => void;
  isSearching: boolean;
  searchError: string | null;
  onSearchYouTube: (query: string) => void;
  onResolveUrl: (url: string, target: 'A' | 'B' | 'queue') => Promise<void>;
  isResolvingUrl: boolean;
  urlError: string | null;
  urlSuccessMsg: string | null;
  queue: Track[];
  onLoadDeck: (deck: DeckId, track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onRemoveFromQueue: (index: number) => void;
  onClearQueue: () => void;
  onSelectForSinger?: (track: Track) => void;
  activeVideoIdA?: string;
  activeVideoIdB?: string;
  autoMixActiveSource?: AutoMixSource;
  autoMixActiveLabel?: string;
  autoMixActiveTracks?: Track[];
  nextAutoMixVideoId?: string | null;
  onOpenAutoMixTab?: () => void;
  onSwitchAutoMixToQueue?: () => void;
  onRemoveFromActiveAutoMix?: (videoId: string) => void;
}

export function LibraryDock({
  activeTab,
  onChangeTab,
  catalogTracks,
  searchResults,
  searchSource,
  lastSearchQuery = '',
  searchTotalBeforeFilter = null,
  onlyLyricsFilter,
  onToggleOnlyLyricsFilter,
  isSearching,
  searchError,
  onSearchYouTube,
  onResolveUrl,
  isResolvingUrl,
  urlError,
  urlSuccessMsg,
  queue,
  onLoadDeck,
  onAddToQueue,
  onRemoveFromQueue,
  onClearQueue,
  onSelectForSinger,
  activeVideoIdA,
  activeVideoIdB,
  autoMixActiveSource = 'playlist',
  autoMixActiveLabel = 'Mi Cola manual',
  autoMixActiveTracks = [],
  nextAutoMixVideoId = null,
  onOpenAutoMixTab,
  onSwitchAutoMixToQueue,
  onRemoveFromActiveAutoMix,
}: LibraryDockProps) {
  const [query, setQuery] = useState(lastSearchQuery);
  const [selectedStyle, setSelectedStyle] = useState<MusicStyle | 'Todos'>('Todos');
  const [urlInput, setUrlInput] = useState('');
  const [urlTarget, setUrlTarget] = useState<'A' | 'B' | 'queue'>('queue');
  const [localUrlValidation, setLocalUrlValidation] = useState<string | null>(null);
  const [colaView, setColaView] = useState<'active' | 'manual'>(
    autoMixActiveSource !== 'playlist' ? 'active' : 'manual',
  );

  const hasNonQueueAutoList = autoMixActiveSource !== 'playlist';

  useEffect(() => {
    setColaView(autoMixActiveSource !== 'playlist' ? 'active' : 'manual');
  }, [autoMixActiveSource, autoMixActiveLabel]);

  useEffect(() => {
    if (lastSearchQuery) {
      setQuery(lastSearchQuery);
    }
  }, [lastSearchQuery]);

  const filteredCatalog =
    selectedStyle === 'Todos'
      ? catalogTracks
      : catalogTracks.filter((t) => t.style === selectedStyle);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    onSearchYouTube(trimmed);
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setLocalUrlValidation('Pega una URL de video o playlist de YouTube antes de importar.');
      return;
    }
    setLocalUrlValidation(null);
    await onResolveUrl(trimmed, urlTarget);
  };

  const renderTrackRow = (
    track: Track,
    idx: number,
    mode: 'browse' | 'queue' | 'activeAutoList' = 'browse',
  ) => {
    const loadedA = activeVideoIdA === track.videoId;
    const loadedB = activeVideoIdB === track.videoId;
    const isNextUp =
      (mode === 'activeAutoList' || (mode === 'queue' && autoMixActiveSource === 'playlist')) &&
      Boolean(nextAutoMixVideoId) &&
      track.videoId === nextAutoMixVideoId;

    return (
      <div
        key={`${track.id}-${idx}`}
        className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors border-b border-slate-800/50 last:border-b-0 ${
          isNextUp ? 'bg-emerald-500/8 hover:bg-emerald-500/12' : 'hover:bg-[#191F2E]'
        }`}
      >
        <div className="w-11 h-11 rounded-md overflow-hidden shrink-0 bg-slate-900 border border-slate-800">
          <ArtworkImage
            src={track.thumbnail}
            fallbackSrc={track.fallbackArt}
            alt={`Miniatura de ${track.title}`}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-slate-100 truncate">{track.title}</p>
            {isNextUp && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-semibold text-emerald-300 shrink-0 whitespace-nowrap">
                Siguiente
              </span>
            )}
            {track.lyricsStatus === 'synced' && (
              <span
                data-testid="track-lyrics-badge"
                title="Letra sincronizada (SRT/LRC) verificada y lista para Karaoke"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300 shrink-0 whitespace-nowrap"
              >
                <Captions className="w-3 h-3" aria-hidden="true" />
                SRT / LRC
              </span>
            )}
            {track.hasYoutubeCaptions && track.lyricsStatus !== 'synced' && (
              <span
                title="Subtítulos CC detectados en YouTube"
                className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-medium text-slate-300 shrink-0 whitespace-nowrap"
              >
                CC YT
              </span>
            )}
            {loadedA && (
              <span className="text-[11px] font-semibold text-amber-400 shrink-0">
                En Plato A
              </span>
            )}
            {loadedB && (
              <span className="text-[11px] font-semibold text-sky-400 shrink-0">
                En Plato B
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400 truncate mt-0.5">
            <span className="truncate text-slate-300">{track.artist}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{track.style}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular shrink-0">{track.bpm} BPM</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular shrink-0">{formatTimecode(track.durationSec)}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onLoadDeck('A', track)}
            aria-label={`Cargar ${track.title} en Plato A`}
            className="px-2.5 py-1.5 min-h-[34px] rounded-md bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-slate-950 border border-amber-400/30 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Cargar A
          </button>
          <button
            type="button"
            onClick={() => onLoadDeck('B', track)}
            aria-label={`Cargar ${track.title} en Plato B`}
            className="px-2.5 py-1.5 min-h-[34px] rounded-md bg-sky-400/15 hover:bg-sky-400 text-sky-300 hover:text-slate-950 border border-sky-400/30 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Cargar B
          </button>

          {onSelectForSinger && (
            <button
              type="button"
              onClick={() => onSelectForSinger(track)}
              aria-label={`Asignar ${track.title} a un cantante de Karaoke`}
              title="Asignar a un cantante de Karaoke"
              className="p-1.5 min-h-[34px] rounded-md bg-amber-400/10 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 transition-colors"
            >
              <Mic2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {mode === 'queue' ? (
            <button
              type="button"
              onClick={() => onRemoveFromQueue(idx)}
              aria-label={`Quitar ${track.title} de la cola`}
              className="p-1.5 min-h-[34px] rounded-md bg-slate-800/80 hover:bg-rose-950 text-slate-400 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : mode === 'activeAutoList' && onRemoveFromActiveAutoMix ? (
            <button
              type="button"
              onClick={() => onRemoveFromActiveAutoMix(track.videoId)}
              aria-label={`Quitar ${track.title} de la AutoLista`}
              title="Quitar de la AutoLista activa"
              className="p-1.5 min-h-[34px] rounded-md bg-slate-800/80 hover:bg-rose-950 text-slate-400 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onAddToQueue(track)}
              aria-label={`Añadir ${track.title} a la cola AutoMix`}
              title="Añadir a la cola AutoMix"
              className="p-1.5 min-h-[34px] rounded-md bg-[#1C2333] hover:bg-[#28324A] border border-slate-700/80 text-slate-300 hover:text-white transition-colors"
            >
              <ListPlus className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      id="biblioteca-youtube"
      aria-label="Biblioteca musical de YouTube"
      className="bg-[#131722] border border-slate-800/90 rounded-xl overflow-hidden"
    >
      {/* Library Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/90">
        <div role="tablist" aria-label="Secciones de biblioteca" className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0D12] border border-slate-800">
          {([
            ['estilos', 'Estilos y Catálogo'],
            ['buscar', 'Buscar en YouTube'],
            ['playlist', 'Playlist / URL'],
            [
              'cola',
              hasNonQueueAutoList
                ? `Lista AutoMix (${autoMixActiveTracks.length})`
                : `Cola AutoMix (${queue.length})`,
            ],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => onChangeTab(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'bg-slate-200 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Quick Search Form always accessible */}
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2 flex-1 max-w-2xl min-w-[240px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar canción, artista o remix en YouTube..."
              aria-label="Buscar canciones en YouTube"
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#0B0D12] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 min-h-[36px] rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {isSearching ? 'Buscando...' : 'Buscar'}
          </button>
          <button
            type="button"
            disabled={isSearching}
            data-testid="library-karaoke-search-button"
            onClick={() => {
              const base = query.trim() || 'exitos';
              const q = /karaoke|instrumental/i.test(base)
                ? base
                : `${base} karaoke instrumental`;
              setQuery(q);
              onSearchYouTube(q);
            }}
            title="Buscar pista Karaoke / Instrumental limpia en YouTube"
            className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[36px] rounded-lg bg-[#1A202E] hover:bg-[#242C3F] border border-amber-400/30 text-amber-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Mic2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Karaoke</span>
          </button>

          <label
            title="Verifica y muestra únicamente canciones que cuentan con letra sincronizada (SRT/LRC) para el motor de Karaoke"
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[36px] rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors whitespace-nowrap shrink-0 ${
              onlyLyricsFilter
                ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                : 'bg-[#0B0D12] border-slate-700/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <input
              type="checkbox"
              checked={onlyLyricsFilter}
              onChange={(e) => onToggleOnlyLyricsFilter(e.target.checked)}
              data-testid="filter-only-lyrics-checkbox"
              className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
            />
            <span>Solo con letras (SRT)</span>
          </label>
        </form>
      </div>

      {/* Tab Body */}
      <div className="p-4">
        {/* TAB: Estilos y Catálogo */}
        {activeTab === 'estilos' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por estilo musical">
              {(['Todos', ...MUSIC_STYLES] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setSelectedStyle(style)}
                  aria-pressed={selectedStyle === style}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    selectedStyle === style
                      ? 'bg-slate-200 text-slate-950'
                      : 'bg-[#0B0D12] text-slate-400 border border-slate-800 hover:text-slate-100'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>

            <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-800/40 pr-1">
              {filteredCatalog.map((track, idx) => renderTrackRow(track, idx))}
            </div>
          </div>
        )}

        {/* TAB: Buscar en YouTube */}
        {activeTab === 'buscar' && (
          <div className="flex flex-col gap-3">
            {isSearching && (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>
                  {onlyLyricsFilter
                    ? 'Buscando en YouTube y verificando letras sincronizadas (SRT/LRC)...'
                    : 'Buscando videos musicales en YouTube...'}
                </span>
              </div>
            )}

            {!isSearching && searchError && (
              <div
                role="alert"
                className="rounded-lg bg-rose-950/50 border border-rose-800 px-3.5 py-3 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2.5"
              >
                <span>{searchError}</span>
                {(lastSearchQuery || query.trim()) && (
                  <button
                    type="button"
                    onClick={() => onSearchYouTube(lastSearchQuery || query.trim())}
                    className="px-3 py-1.5 rounded-md bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    Reintentar búsqueda
                  </button>
                )}
              </div>
            )}

            {!isSearching && searchResults.length === 0 && !searchError && (
              onlyLyricsFilter && searchTotalBeforeFilter !== null && searchTotalBeforeFilter > 0 ? (
                <div
                  data-testid="lyrics-filter-empty"
                  className="flex flex-col items-center justify-center py-9 text-center text-slate-400 gap-2.5"
                >
                  <Captions className="w-7 h-7 text-emerald-400/70" aria-hidden="true" />
                  <p className="text-sm text-slate-200 font-medium">
                    Ninguno de los {searchTotalBeforeFilter} resultados para &quot;{lastSearchQuery}&quot; tiene letra sincronizada (SRT/LRC) verificada
                  </p>
                  <p className="text-xs max-w-md">
                    Muchas pistas de Karaoke en YouTube ya traen la letra dibujada en el propio video. Puedes quitar el filtro para verlas todas.
                  </p>
                  <button
                    type="button"
                    onClick={() => onToggleOnlyLyricsFilter(false)}
                    className="mt-1 px-3.5 py-1.5 rounded-lg bg-slate-200 hover:bg-white text-slate-950 text-xs font-semibold transition-colors"
                  >
                    Ver todos los resultados ({searchTotalBeforeFilter})
                  </button>
                </div>
              ) : lastSearchQuery ? (
                <div className="flex flex-col items-center justify-center py-10 text-center text-slate-400 gap-2">
                  <Music className="w-7 h-7 text-slate-600" aria-hidden="true" />
                  <p className="text-sm text-slate-200 font-medium">
                    Sin resultados en YouTube para &quot;{lastSearchQuery}&quot;
                  </p>
                  <p className="text-xs max-w-md">
                    Prueba con otro nombre de canción o artista, o intenta buscar nuevamente.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-center text-slate-400 gap-2">
                  <Music className="w-7 h-7 text-slate-600" aria-hidden="true" />
                  <p className="text-sm text-slate-200 font-medium">
                    Busca cualquier canción o artista en YouTube
                  </p>
                  <p className="text-xs max-w-md">
                    Escribe un artista, título o género en el buscador superior (por ejemplo: &quot;Daft Punk&quot;, &quot;Bad Bunny&quot; o &quot;Queen&quot;) y activa &quot;Solo con letras (SRT)&quot; si deseas filtrar pistas con letra sincronizada.
                  </p>
                </div>
              )
            )}

            {!isSearching && !searchError && searchResults.length > 0 && (
              <>
                <div
                  data-testid="youtube-search-summary"
                  className="text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {lastSearchQuery && (
                      <>
                        Resultados para{' '}
                        <strong className="text-slate-100">&quot;{lastSearchQuery}&quot;</strong>
                        {' · '}
                      </>
                    )}
                    {onlyLyricsFilter && searchTotalBeforeFilter !== null
                      ? `${searchResults.length} de ${searchTotalBeforeFilter} con letra sincronizada (SRT/LRC)`
                      : `${searchResults.length} resultados disponibles`}
                    {searchSource === 'youtube' ? ' desde YouTube' : ' del catálogo listo para mezclar'}
                  </span>
                  {onlyLyricsFilter && (
                    <span className="text-emerald-300 font-medium">
                      Filtro SRT/LRC activo · Letras listas al instante
                    </span>
                  )}
                </div>
                <div className="max-h-[320px] overflow-y-auto pr-1">
                  {searchResults.map((track, idx) => renderTrackRow(track, idx))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB: Playlist / URL */}
        {activeTab === 'playlist' && (
          <form onSubmit={handleUrlSubmit} className="flex flex-col gap-4 max-w-2xl">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Importar video o playlist pública de YouTube
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Pega un enlace de canción (`youtube.com/watch?v=...` o `youtu.be/...`) o una playlist completa (`youtube.com/playlist?list=...`) para mezclarla automáticamente en AutoMix.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Link2
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (localUrlValidation) setLocalUrlValidation(null);
                  }}
                  placeholder="https://www.youtube.com/watch?v=... o playlist?list=..."
                  aria-label="URL de video o playlist de YouTube"
                  className="w-full pl-9 pr-3 py-2.5 text-xs bg-[#0B0D12] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <select
                value={urlTarget}
                onChange={(e) => setUrlTarget(e.target.value as 'A' | 'B' | 'queue')}
                aria-label="Destino de importación"
                className="bg-[#0B0D12] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              >
                <option value="queue">Enviar a Cola AutoMix</option>
                <option value="A">Cargar en Plato A</option>
                <option value="B">Cargar en Plato B</option>
              </select>

              <button
                type="submit"
                disabled={isResolvingUrl}
                className="px-4 py-2.5 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                {isResolvingUrl ? 'Importando...' : 'Importar enlace'}
              </button>
            </div>

            {(localUrlValidation || urlError) && (
              <div role="alert" className="rounded-lg bg-rose-950/50 border border-rose-800 px-3.5 py-2.5 text-xs text-rose-200">
                {localUrlValidation || urlError}
              </div>
            )}

            {urlSuccessMsg && (
              <div role="status" className="rounded-lg bg-emerald-950/40 border border-emerald-800/80 px-3.5 py-2.5 text-xs text-emerald-200">
                {urlSuccessMsg}
              </div>
            )}
          </form>
        )}

        {/* TAB: Lista / Cola AutoMix */}
        {activeTab === 'cola' && (
          <div className="flex flex-col gap-3">
            {hasNonQueueAutoList && (
              <div
                data-testid="cola-active-autolist-banner"
                className="rounded-xl bg-[#0B0D12] border border-amber-400/30 p-3 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>AutoMix está usando:</span>
                  </span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#131722] border border-slate-800">
                    <button
                      type="button"
                      data-testid="cola-view-active"
                      onClick={() => setColaView('active')}
                      aria-pressed={colaView === 'active'}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        colaView === 'active'
                          ? 'bg-amber-400 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {autoMixActiveLabel} ({autoMixActiveTracks.length})
                    </button>
                    <button
                      type="button"
                      data-testid="cola-view-manual"
                      onClick={() => setColaView('manual')}
                      aria-pressed={colaView === 'manual'}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        colaView === 'manual'
                          ? 'bg-slate-200 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      Cola manual ({queue.length})
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {colaView === 'manual' && onSwitchAutoMixToQueue && (
                    <button
                      type="button"
                      onClick={onSwitchAutoMixToQueue}
                      className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Usar esta Cola manual en AutoMix
                    </button>
                  )}
                  {onOpenAutoMixTab && (
                    <button
                      type="button"
                      onClick={onOpenAutoMixTab}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202E] hover:bg-[#242C3F] border border-slate-700 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <span>Cambiar en AutoMix Pro</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {hasNonQueueAutoList && colaView === 'active' ? (
              autoMixActiveTracks.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Aún no hay canciones cargadas en <strong className="text-slate-200">{autoMixActiveLabel}</strong>. Abre <strong className="text-amber-300">AutoMix Pro</strong> para generar una lista.
                </div>
              ) : (
                <div
                  data-testid="cola-active-autolist-rows"
                  className="max-h-[320px] overflow-y-auto pr-1"
                >
                  {autoMixActiveTracks.map((track, idx) =>
                    renderTrackRow(track, idx, 'activeAutoList'),
                  )}
                </div>
              )
            ) : (
              <>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {queue.length > 0
                      ? `${queue.length} canciones en tu Cola manual`
                      : 'Tu Cola manual está vacía. Añade canciones o importa una playlist de YouTube.'}
                  </span>
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearQueue}
                      className="text-rose-300 hover:text-rose-200 font-medium transition-colors"
                    >
                      Vaciar cola
                    </button>
                  )}
                </div>

                {queue.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Usa el botón <strong className="text-slate-200">+ Cola</strong> en cualquier canción o importa una playlist de YouTube para llenar la cola.
                  </div>
                ) : (
                  <div className="max-h-[320px] overflow-y-auto pr-1">
                    {queue.map((track, idx) => renderTrackRow(track, idx, 'queue'))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
