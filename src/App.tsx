import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AudioWaveform, Cast, Disc3, Mic2, Music2, QrCode, Sliders, Sparkles, X } from 'lucide-react';
import {
  CURATED_TRACKS,
  MUSIC_STYLES,
} from './data/catalog';
import type {
  AutoMixConfig,
  AutoMixLiveStatus,
  AutoMixPresetId,
  AutoMixSource,
  BroadcastOverlayState,
  CrossfadeCurveType,
  DeckEqState,
  DeckId,
  DeckState,
  EnergyCurveMode,
  MusicStyle,
  Track,
  VideoTransitionMode,
} from './types/dj';
import {
  AUTO_ADVANCE_FAREWELL_MS,
  AUTOMIX_PRESETS,
  CAST_HANDSHAKE_TIMEOUT_MS,
  DEFAULT_MIC_SETTINGS,
  DEFAULT_SINGER_ANNOUNCEMENT_MS,
  DEFAULT_SINGER_FAREWELL_MS,
  MIC_PRESETS,
  OVERLAY_VISIBLE_MS,
  STAGE_BROADCAST_CHANNEL,
  addManualContestant,
  advanceToNextContestant,
  applyAutoMixPreset,
  beginApplauseMeasure,
  buildCastSafeStageUrl,
  buildInitialSessionPlan,
  buildKaraokeSearchQuery,
  buildSingerAnnouncement,
  buildSingerFarewell,
  buildSyncedDeckSnapshot,
  buildTournamentStageSnapshot,
  clamp,
  computeAutoBassSwapEq,
  computeAutoLoopBounds,
  computeDeckAudioLevels,
  computeEffectiveBpm,
  computeSafeMixTriggerSec,
  computeSmartCueInSec,
  computeSyncRate,
  countUnplayedTracksInStyle,
  createEmptyAudienceRoomSnapshot,
  createEmptySingerAnnouncement,
  createOverlayState,
  createTournamentState,
  crownTournamentWinner,
  decideKaraokeTrackEndAction,
  detectCastEnvironment,
  enqueueSinger,
  evaluateCastHandshake,
  finishApplauseMeasure,
  formatTimecode,
  getCurrentlySingingEntry,
  getDominantDeck,
  getNextWaitingSinger,
  getOrCreateSessionRoomId,
  isInEndScreenDangerZone,
  isBeatRollLength,
  isSingerTurnActive,
  isValidRemoteCommand,
  isValidStageMessage,
  karaokeMicEngine,
  loadSavedAutoLists,
  moveSinger,
  parsePresentationMessage,
  persistSavedAutoLists,
  persistStageSnapshot,
  pickNextAutoMixTrack,
  pickNextRockolaTrack,
  pickNextVideoTransitionMode,
  readPreviousStartupStyle,
  readRoomIdFromUrl,
  rememberStartupStyle,
  removeContestant,
  removeSinger,
  resetTournamentScores,
  sampleApplauseFrame,
  sanitizeCustomSeed,
  selectContestant,
  serializePresentationMessage,
  setManualApplauseScore,
  isLatestSearchRequest,
  shouldDeferAutoMixForKaraoke,
  shouldEnforceKaraokeLyricsFilter,
  shouldPreCueNextRockolaRequest,
  shouldPreCueNextTrack,
  shouldTriggerAutoMix,
  stepLoopBeats,
  syncAudienceKaraokeIntoSingerQueue,
  syncContestantsFromSingers,
  type AudienceKaraokeStatus,
  type AudienceRoomSnapshot,
  type CastConnectionPhase,
  tickOverlayLifecycle,
  triggerTrackOverlay,
  updateSingerStatus,
  type CustomRadioMode,
  type LoopBeats,
  type MicPresetId,
  type MicSettings,
  type RockolaRequestEntry,
  type SavedCustomAutoList,
  type SingerAnnouncementState,
  type SingerQueueEntry,
  type StageChannelMessage,
  type StageRemoteCommand,
  type StageSyncPayload,
  type TournamentState,
  audioSignalBus,
  buildTempoGlideSchedule,
  computeDualDeckTransitionSync,
  computeSubtlePhaseLockOffsetSec,
  computeSubtleSyncPlan,
  createSilentAudioFrame,
  resolveMixTubeModuleDefaults,
  type AudioInputSource,
  type AudioReactiveFrame,
  type BoothViewDensity,
  type MixTubeModuleProps,
  type MixTubePublicState,
  type VisualizerStyle,
} from './lib/mixtube';
import { useYouTubePlayer } from './hooks/useYouTubePlayer';
import { useTrackLyrics } from './hooks/useTrackLyrics';
import {
  computeAutoScratchPattern,
  computeScratchKinematics,
  computeVideoFxStyles,
  type DjEffectId,
  type ScratchDirection,
  type XyPadMode,
  type XyPadState,
} from './utils/scratchPhysics';
import type { ScratchWaxPreset } from './utils/scratchDsp';
import { djAudioFx } from './utils/djAudioFx';
import { TopBar, type ActiveSection } from './components/TopBar';
import { VideoCrossfadeStage } from './components/VideoCrossfadeStage';
import { TurntableDeck } from './components/TurntableDeck';
import { CenterMixer } from './components/CenterMixer';
import { FxPadDeck } from './components/FxPadDeck';
import { AutoMixPanel, type AutoMixBooleanKey } from './components/AutoMixPanel';
import {
  KaraokeStudioPanel,
  type KaraokeStudioTab,
} from './components/KaraokeStudioPanel';
import { StageAudioVisualizer } from './components/StageAudioVisualizer';
import { LibraryDock, type LibraryTab } from './components/LibraryDock';
import { QuickGuideModal } from './components/QuickGuideModal';
import { StreamDeckPadBar } from './components/StreamDeckPadBar';
import { CastProjectionModal } from './components/CastProjectionModal';
import { AudienceQrModal } from './components/AudienceQrModal';
import { AudienceLiveBar } from './components/AudienceLiveBar';
import { DualBeatWaveformGuide } from './components/DualBeatWaveformGuide';
import {
  SimplifiedKaraokeHeader,
  SimplifiedKaraokeRightPanel,
  SimplifiedKaraokeTransportBar,
  type SimpleKaraokeTab,
} from './components/SimplifiedKaraokeView';

type WorkspaceDockTab = 'musica' | 'fx' | 'automix' | 'karaoke';
type WorkspaceMode = 'dj' | 'karaoke_simple';

function createInitialDeck(id: DeckId, track: Track): DeckState {
  return {
    id,
    track,
    isPlaying: false,
    isReady: false,
    currentTime: 0,
    duration: track.durationSec,
    cuePoint: 0,
    hotCues: [null, null, null],
    loop: { active: false, beats: 4, startSec: 0, endSec: 0 },
    volume: 0.9,
    muted: false,
    playbackRate: 1,
    eq: { low: 0, mid: 0, high: 0 },
    embedError: null,
  };
}

export function MixTubeBoothModule(moduleProps: MixTubeModuleProps = {}) {
  const resolvedDefaults = useMemo(
    () => resolveMixTubeModuleDefaults(moduleProps),
    // Initialize defaults once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    resolvedDefaults.initialWorkspaceMode,
  );
  const workspaceModeRef = useRef<WorkspaceMode>(resolvedDefaults.initialWorkspaceMode);
  workspaceModeRef.current = workspaceMode;
  const [viewDensity, setViewDensity] = useState<BoothViewDensity>(
    resolvedDefaults.initialViewDensity,
  );
  const [audioInputSource, setAudioInputSource] = useState<AudioInputSource>(
    resolvedDefaults.initialAudioInputSource,
  );
  const [visualizerStyle, setVisualizerStyle] = useState<VisualizerStyle>(
    resolvedDefaults.initialVisualizerStyle,
  );
  const [audioSourceNotice, setAudioSourceNotice] = useState<string | null>(null);
  const latestAudioFrameRef = useRef<AudioReactiveFrame>(
    createSilentAudioFrame(resolvedDefaults.initialAudioInputSource),
  );
  const [simpleKaraokeTab, setSimpleKaraokeTab] = useState<SimpleKaraokeTab>('cantar');
  const [activeSection, setActiveSection] = useState<ActiveSection>('cabina');
  const [activeDockTab, setActiveDockTab] = useState<WorkspaceDockTab>('musica');
  const [mobileActiveDeck, setMobileActiveDeck] = useState<DeckId>('A');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('estilos');
  const [guideOpen, setGuideOpen] = useState(false);
  const [castModalOpen, setCastModalOpen] = useState(false);
  const [audienceModalOpen, setAudienceModalOpen] = useState(false);
  const [qrOnStageVisible, setQrOnStageVisible] = useState(false);
  const [roomId] = useState<string>(() => readRoomIdFromUrl() || getOrCreateSessionRoomId());
  const [viewerCount, setViewerCount] = useState<number>(0);

  // Interactive Audience Rockola & Karaoke real-time state
  const [audienceState, setAudienceState] = useState<AudienceRoomSnapshot>(() =>
    createEmptyAudienceRoomSnapshot(readRoomIdFromUrl() || getOrCreateSessionRoomId()),
  );
  const [rockolaSimilarPool, setRockolaSimilarPool] = useState<Track[]>([]);
  const [isLoadingRockolaSimilar, setIsLoadingRockolaSimilar] = useState(false);
  const rockolaSimilarPageRef = useRef<number>(0);
  const isFetchingRockolaSimilarRef = useRef(false);
  const audienceStateRef = useRef(audienceState);
  const rockolaSimilarPoolRef = useRef(rockolaSimilarPool);
  const rockolaLaunchGuardUntilRef = useRef<number>(0);
  audienceStateRef.current = audienceState;
  rockolaSimilarPoolRef.current = rockolaSimilarPool;

  // Karaoke Tournament & Applause-O-Meter state
  const [tournament, setTournament] = useState<TournamentState>(() => createTournamentState());
  const [tournamentMicNotice, setTournamentMicNotice] = useState<string | null>(null);
  const [tournamentNowTick, setTournamentNowTick] = useState<number>(() => Date.now());
  const manualApplauseBoostRef = useRef<number>(0);
  const lastFarewellEntryIdRef = useRef<string | null>(null);
  const handleSingerTrackEndedRef = useRef<(deck: DeckId) => boolean>(() => false);
  const singerCountdownTimerRef = useRef<number | null>(null);
  const autoAdvanceSingerTimerRef = useRef<number | null>(null);
  const pendingSingerLaunchRef = useRef<{ entry: SingerQueueEntry; targetDeck: DeckId } | null>(
    null,
  );
  const handleLaunchSingerRef = useRef<(entry: SingerQueueEntry) => void>(() => {});

  // Random startup session seed: varies initial style, Deck A/B tracks, queue, catalog order & discovery pages
  const [startupSession] = useState(() => {
    const previousStyle = readPreviousStartupStyle(MUSIC_STYLES);
    const plan = buildInitialSessionPlan(CURATED_TRACKS, MUSIC_STYLES, { previousStyle });
    rememberStartupStyle(plan.style);
    return plan;
  });

  // Dual decks state
  const [deckA, setDeckA] = useState<DeckState>(() =>
    createInitialDeck('A', startupSession.deckATrack),
  );
  const [deckB, setDeckB] = useState<DeckState>(() =>
    createInitialDeck('B', startupSession.deckBTrack),
  );

  // Mixer state (0 = full A, 1 = full B)
  const [crossfader, setCrossfader] = useState(0);
  const [crossfadeCurve, setCrossfadeCurve] = useState<CrossfadeCurveType>('equal_power');
  const [masterVolume, setMasterVolume] = useState(0.88);
  const [masterMuted, setMasterMuted] = useState(false);
  const [transitionMode, setTransitionMode] = useState<VideoTransitionMode>('dissolve');
  const [isAutoTransitioning, setIsAutoTransitioning] = useState(false);

  // Pro Centered Karaoke & Lower-Third Titles visibility state
  const [titlesEnabled, setTitlesEnabled] = useState(true);
  const [karaokeEnabled, setKaraokeEnabled] = useState(false);
  const [karaokeSyncOffset, setKaraokeSyncOffset] = useState(0);
  const [karaokeSize, setKaraokeSize] = useState<'normal' | 'large'>('normal');
  const lyricsA = useTrackLyrics(deckA.track, karaokeEnabled);
  const lyricsB = useTrackLyrics(deckB.track, karaokeEnabled);

  // Karaoke Studio: Singer Queue, Live Web Audio Mic & BroadcastChannel Secondary TV Screen
  const [karaokeStudioTab, setKaraokeStudioTab] = useState<KaraokeStudioTab>('cantantes');
  const [singerQueue, setSingerQueue] = useState<SingerQueueEntry[]>([]);
  const [selectedSingerDraftTrack, setSelectedSingerDraftTrack] = useState<Track | null>(
    startupSession.deckATrack,
  );
  const [autoAnnounceSingers, setAutoAnnounceSingers] = useState(true);
  const [applauseEnabled, setApplauseEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('mixtube_applause_enabled_v1');
      if (saved === '0') return false;
    } catch {
      // Ignore storage access errors
    }
    return true;
  });
  const [singerAnnouncement, setSingerAnnouncement] = useState<SingerAnnouncementState>(() =>
    createEmptySingerAnnouncement(),
  );
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micSettings, setMicSettings] = useState<MicSettings>(DEFAULT_MIC_SETTINGS);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [tvConnected, setTvConnected] = useState(false);
  const [showTvVisualizer, setShowTvVisualizer] = useState(true);
  const lastTvPongAtRef = useRef<number>(0);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const [castPhase, setCastPhase] = useState<CastConnectionPhase>('idle');
  const [castFeedback, setCastFeedback] = useState<string | null>(null);
  const castConnectionRef = useRef<{
    state?: string;
    send?: (data: string) => void;
    close?: () => void;
    terminate?: () => void;
    onconnect?: (() => void) | null;
    onclose?: (() => void) | null;
    onterminate?: (() => void) | null;
    onmessage?: ((ev: MessageEvent) => void) | null;
  } | null>(null);
  const castHandshakeTimerRef = useRef<number | null>(null);
  const castStartedAtRef = useRef<number>(0);
  const castAckAtRef = useRef<number | null>(null);
  const singerQueueRef = useRef(singerQueue);
  const autoAnnounceSingersRef = useRef(autoAnnounceSingers);
  const applauseEnabledRef = useRef(applauseEnabled);
  const karaokeEnabledRef = useRef(karaokeEnabled);
  singerQueueRef.current = singerQueue;
  autoAnnounceSingersRef.current = autoAnnounceSingers;
  applauseEnabledRef.current = applauseEnabled;
  karaokeEnabledRef.current = karaokeEnabled;

  // AutoMix Pro state (supports built-in styles, unlimited custom style/artist radio, BPM range, and playlists)
  const [autoMix, setAutoMix] = useState<AutoMixConfig>({
    enabled: false,
    source: 'style',
    style: startupSession.style,
    customRadioSeed: '',
    customRadioMode: 'style',
    bpmMin: startupSession.initialBpmMin,
    bpmMax: startupSession.initialBpmMax,
    preset: 'party_dynamic',
    energyCurve: 'build_up',
    transitionSeconds: AUTOMIX_PRESETS.party_dynamic.transitionSeconds,
    triggerBeforeEndSec: AUTOMIX_PRESETS.party_dynamic.triggerBeforeEndSec,
    playlistTitle: null,
    avoidEndScreens: true,
    autoBpmSync: true,
    smartIntroSkip: true,
    autoBassSwap: true,
    autoTransitionFx: true,
    autoRotateVideoMode: false,
    smartBpmOrder: true,
    noRepeatSession: true,
  });
  const [transitionProgress, setTransitionProgress] = useState(0);
  const [preCuedInfo, setPreCuedInfo] = useState<{
    forActiveKey: string;
    deck: DeckId;
    videoId: string;
    rockolaRequestId?: string | null;
  } | null>(null);
  const [isTempoGliding, setIsTempoGliding] = useState(false);
  const [queue, setQueue] = useState<Track[]>(() => startupSession.initialQueue);
  const [stylePool, setStylePool] = useState<Track[]>(() => startupSession.catalogOrder);
  const [customRadioPool, setCustomRadioPool] = useState<Track[]>([]);
  const [customRadioStatus, setCustomRadioStatus] = useState<string | null>(null);
  const [customRadioIsWarning, setCustomRadioIsWarning] = useState(false);
  const [isLoadingStylePool, setIsLoadingStylePool] = useState(false);
  const [isLoadingCustomRadio, setIsLoadingCustomRadio] = useState(false);
  const [savedAutoLists, setSavedAutoLists] = useState<SavedCustomAutoList[]>(() =>
    loadSavedAutoLists(),
  );
  // Full event session history (ordered oldest -> newest, no 12-item cap so songs never repeat)
  const [sessionPlayedIds, setSessionPlayedIds] = useState<string[]>(() => [
    startupSession.deckATrack.videoId,
    startupSession.deckBTrack.videoId,
  ]);
  const stylePageMapRef = useRef<Partial<Record<MusicStyle, number>>>({
    ...startupSession.stylePageOffsets,
  });
  const isFetchingStylePageRef = useRef(false);
  const customRadioPageRef = useRef<number>(0);
  const isFetchingCustomRadioRef = useRef(false);

  // YouTube search & URL importer state
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchSource, setSearchSource] = useState<string | null>(null);
  const [lastSearchQuery, setLastSearchQuery] = useState('');
  const [searchTotalBeforeFilter, setSearchTotalBeforeFilter] = useState<number | null>(null);
  const [onlyLyricsFilter, setOnlyLyricsFilter] = useState(false);
  const onlyLyricsFilterRef = useRef(false);
  const lastSearchQueryRef = useRef('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlSuccessMsg, setUrlSuccessMsg] = useState<string | null>(null);

  // Live Scratch & YouDJ Performance FX state
  const [activeFx, setActiveFx] = useState<DjEffectId | null>(null);
  const [fxPulsePhase, setFxPulsePhase] = useState(0);
  const [fxDuck, setFxDuck] = useState(1);
  const [rollDuckA, setRollDuckA] = useState(1);
  const [rollDuckB, setRollDuckB] = useState(1);
  const [scratchWaxPreset, setScratchWaxPreset] = useState<ScratchWaxPreset>('ahh');
  const [xyPadMode, setXyPadMode] = useState<XyPadMode>('filter_echo');
  const [xyPad, setXyPad] = useState<XyPadState>({
    active: false,
    x: 0.5,
    y: 0.5,
    mode: 'filter_echo',
  });
  const [scratchState, setScratchState] = useState<{
    deck: DeckId | null;
    active: boolean;
    intensity: number;
    direction: ScratchDirection;
  }>({ deck: null, active: false, intensity: 0, direction: 'idle' });
  const [externalScratchPulseA, setExternalScratchPulseA] = useState<{
    angleDeltaDeg: number;
    seq: number;
  } | null>(null);
  const [externalScratchPulseB, setExternalScratchPulseB] = useState<{
    angleDeltaDeg: number;
    seq: number;
  } | null>(null);

  const fxTimersRef = useRef<number[]>([]);
  const fxPulseIntervalRef = useRef<number | null>(null);
  const syncGlideTimersRef = useRef<{ A: number[]; B: number[] }>({ A: [], B: [] });
  const holdRateRestoreRef = useRef<{ deck: DeckId; prevRate: number } | null>(null);
  const xyIntervalRef = useRef<number | null>(null);
  const xyPrevRateRef = useRef<{ deck: DeckId; prevRate: number } | null>(null);
  const xyLastDivRef = useRef<number | null>(null);

  // Broadcast Lower-Third Overlay state (60s Fade-In -> Auto Fade-Out)
  const [overlay, setOverlay] = useState<BroadcastOverlayState>(() =>
    triggerTrackOverlay(
      startupSession.deckATrack,
      'A',
      Date.now(),
      startupSession.deckATrack.style,
      OVERLAY_VISIBLE_MS,
    ),
  );

  const containerARef = useRef<HTMLDivElement | null>(null);
  const containerBRef = useRef<HTMLDivElement | null>(null);
  const transitionRafRef = useRef<number | null>(null);
  const mixDelayTimerRef = useRef<number | null>(null);
  const lastErrorSkipAtRef = useRef<number>(0);
  const tempoGlideTimersRef = useRef<number[]>([]);
  const lastAnnouncedKeyRef = useRef<string>(`A:${startupSession.deckATrack.videoId}`);

  // Refs for latest state inside animation & timer callbacks
  const deckARef = useRef(deckA);
  const deckBRef = useRef(deckB);
  const crossfaderRef = useRef(crossfader);
  const autoMixRef = useRef(autoMix);
  const transitionModeRef = useRef(transitionMode);
  const queueRef = useRef(queue);
  const stylePoolRef = useRef(stylePool);
  const customRadioPoolRef = useRef(customRadioPool);
  const sessionPlayedIdsRef = useRef(sessionPlayedIds);
  const isTransitioningRef = useRef(isAutoTransitioning);
  const preCuedRef = useRef(preCuedInfo);

  deckARef.current = deckA;
  deckBRef.current = deckB;
  crossfaderRef.current = crossfader;
  autoMixRef.current = autoMix;
  transitionModeRef.current = transitionMode;
  queueRef.current = queue;
  stylePoolRef.current = stylePool;
  customRadioPoolRef.current = customRadioPool;
  sessionPlayedIdsRef.current = sessionPlayedIds;
  isTransitioningRef.current = isAutoTransitioning;
  preCuedRef.current = preCuedInfo;

  // Audio mix calculations (multi-curve crossfade + subtle ducking during live scratch/brake/space filter)
  const audioLevels = useMemo(() => {
    const base = computeDeckAudioLevels({
      crossfader,
      curve: crossfadeCurve,
      volumeA: deckA.volume,
      volumeB: deckB.volume,
      masterVolume,
      mutedA: deckA.muted,
      mutedB: deckB.muted,
      masterMuted,
      eqA: deckA.eq,
      eqB: deckB.eq,
    });

    let duckA = rollDuckA * fxDuck;
    let duckB = rollDuckB * fxDuck;
    // Al sujetar/hacer scratch en un vinilo real, el sonido normal del plato se detiene por completo
    if (scratchState.active && scratchState.deck === 'A') duckA = 0;
    if (scratchState.active && scratchState.deck === 'B') duckB = 0;
    if (activeFx === 'super_scratch') {
      if (crossfader < 0.5) duckA = 0;
      else duckB = 0;
    } else if (activeFx === 'space_filter') {
      duckA *= 0.62;
      duckB *= 0.62;
    } else if (
      xyPad.active &&
      (xyPad.mode === 'filter_echo' || xyPad.mode === 'dub_pitch' || !xyPad.mode)
    ) {
      const att = 1 - xyPad.y * 0.42;
      duckA *= att;
      duckB *= att;
    } else if (activeFx === 'strobe_echo' && fxPulsePhase < 0.5) {
      duckA *= 0.25;
      duckB *= 0.25;
    }

    return {
      gainA: base.gainA * duckA,
      gainB: base.gainB * duckB,
      ytVolumeA: Math.round(base.ytVolumeA * duckA),
      ytVolumeB: Math.round(base.ytVolumeB * duckB),
    };
  }, [
    crossfader,
    crossfadeCurve,
    deckA.volume,
    deckB.volume,
    deckA.muted,
    deckB.muted,
    deckA.eq,
    deckB.eq,
    masterVolume,
    masterMuted,
    rollDuckA,
    rollDuckB,
    fxDuck,
    scratchState.active,
    scratchState.deck,
    activeFx,
    xyPad.active,
    xyPad.y,
    xyPad.mode,
    fxPulsePhase,
  ]);

  // Sync Web Audio FX master volume with console master slider
  useEffect(() => {
    djAudioFx.setMasterLevel(masterVolume, masterMuted);
  }, [masterVolume, masterMuted]);

  // Unlock Web Audio & preload applause buffers on first user gesture so async triggers never get blocked
  useEffect(() => djAudioFx.bindGlobalAudioUnlock(), []);

  const clearScheduledFx = useCallback(() => {
    for (const id of fxTimersRef.current) {
      window.clearTimeout(id);
    }
    fxTimersRef.current = [];
    if (fxPulseIntervalRef.current !== null) {
      window.clearInterval(fxPulseIntervalRef.current);
      fxPulseIntervalRef.current = null;
    }
    if (holdRateRestoreRef.current) {
      const { deck, prevRate } = holdRateRestoreRef.current;
      holdRateRestoreRef.current = null;
      const p = deck === 'A' ? playerARef.current : playerBRef.current;
      const s = deck === 'A' ? setDeckA : setDeckB;
      p.setPlaybackRate(prevRate);
      s((prev) => ({ ...prev, playbackRate: prevRate }));
    }
    djAudioFx.stopWashOut();
    setFxDuck(1);
  }, []);

  const clearDeckSyncGlide = useCallback((deckId: DeckId) => {
    for (const id of syncGlideTimersRef.current[deckId]) {
      window.clearTimeout(id);
    }
    syncGlideTimersRef.current[deckId] = [];
  }, []);

  const clearTempoGlide = useCallback(() => {
    for (const id of tempoGlideTimersRef.current) {
      window.clearTimeout(id);
    }
    tempoGlideTimersRef.current = [];
    clearDeckSyncGlide('A');
    clearDeckSyncGlide('B');
    setIsTempoGliding(false);
  }, [clearDeckSyncGlide]);

  useEffect(() => {
    return () => {
      clearScheduledFx();
      clearTempoGlide();
      if (xyIntervalRef.current !== null) {
        window.clearInterval(xyIntervalRef.current);
        xyIntervalRef.current = null;
      }
      if (mixDelayTimerRef.current !== null) {
        window.clearTimeout(mixDelayTimerRef.current);
      }
      if (transitionRafRef.current !== null) {
        cancelAnimationFrame(transitionRafRef.current);
      }
      djAudioFx.stopSpaceFilter();
      djAudioFx.stopWashOut();
      djAudioFx.stopLiveBeatRepeat();
      djAudioFx.stopXyPad();
      karaokeMicEngine.stop();
      audioSignalBus.dispose();
    };
  }, [clearScheduledFx, clearTempoGlide]);

  const dominantDeck = getDominantDeck(crossfader, deckA.isPlaying, deckB.isPlaying);

  const announceTrackOverlay = useCallback(
    (track: Track | null, deck: DeckId) => {
      if (!track) return;
      const sourceLabel =
        autoMixRef.current.enabled && autoMixRef.current.source === 'playlist' && autoMixRef.current.playlistTitle
          ? autoMixRef.current.playlistTitle
          : track.style;
      lastAnnouncedKeyRef.current = `${deck}:${track.videoId}`;
      setOverlay(triggerTrackOverlay(track, deck, Date.now(), sourceLabel, OVERLAY_VISIBLE_MS));
    },
    [],
  );

  // Mount dual YouTube IFrame players
  const playerA = useYouTubePlayer({
    containerRef: containerARef,
    initialVideoId: startupSession.deckATrack.videoId,
    initialVolume: audioLevels.ytVolumeA,
    onReady: (dur) => {
      setDeckA((prev) => ({
        ...prev,
        isReady: true,
        duration: dur > 0 ? dur : prev.duration,
      }));
    },
    onStateChange: (playing, ended) => {
      setDeckA((prev) => ({
        ...prev,
        isPlaying: playing,
        embedError: playing ? null : prev.embedError,
      }));
      if (ended) {
        const handledByKaraoke = handleSingerTrackEndedRef.current('A');
        if (!handledByKaraoke && autoMixRef.current.enabled && !isTransitioningRef.current) {
          triggerAutoMixNextRef.current();
        }
      }
    },
    onError: (msg, code) => {
      setDeckA((prev) => ({ ...prev, embedError: msg }));
      const now = Date.now();
      if (
        (code === 101 || code === 150) &&
        crossfaderRef.current < 0.5 &&
        autoMixRef.current.enabled &&
        !isTransitioningRef.current &&
        mixDelayTimerRef.current === null &&
        now - lastErrorSkipAtRef.current >= 2500
      ) {
        lastErrorSkipAtRef.current = now;
        triggerAutoMixNextRef.current();
      }
    },
  });

  const playerB = useYouTubePlayer({
    containerRef: containerBRef,
    initialVideoId: startupSession.deckBTrack.videoId,
    initialVolume: audioLevels.ytVolumeB,
    onReady: (dur) => {
      setDeckB((prev) => ({
        ...prev,
        isReady: true,
        duration: dur > 0 ? dur : prev.duration,
      }));
    },
    onStateChange: (playing, ended) => {
      setDeckB((prev) => ({
        ...prev,
        isPlaying: playing,
        embedError: playing ? null : prev.embedError,
      }));
      if (ended) {
        const handledByKaraoke = handleSingerTrackEndedRef.current('B');
        if (!handledByKaraoke && autoMixRef.current.enabled && !isTransitioningRef.current) {
          triggerAutoMixNextRef.current();
        }
      }
    },
    onError: (msg, code) => {
      setDeckB((prev) => ({ ...prev, embedError: msg }));
      const now = Date.now();
      if (
        (code === 101 || code === 150) &&
        crossfaderRef.current >= 0.5 &&
        autoMixRef.current.enabled &&
        !isTransitioningRef.current &&
        mixDelayTimerRef.current === null &&
        now - lastErrorSkipAtRef.current >= 2500
      ) {
        lastErrorSkipAtRef.current = now;
        triggerAutoMixNextRef.current();
      }
    },
  });

  const playerARef = useRef(playerA);
  const playerBRef = useRef(playerB);
  playerARef.current = playerA;
  playerBRef.current = playerB;

  // Keep YouTube player volumes synced to equal-power audio mix levels
  useEffect(() => {
    playerA.setVolume(audioLevels.ytVolumeA);
  }, [audioLevels.ytVolumeA, playerA]);

  useEffect(() => {
    playerB.setVolume(audioLevels.ytVolumeB);
  }, [audioLevels.ytVolumeB, playerB]);

  // Trigger Broadcast Lower-Third whenever the dominant deck / track changes
  useEffect(() => {
    const activeTrack = dominantDeck === 'A' ? deckA.track : deckB.track;
    if (!activeTrack) return;
    const key = `${dominantDeck}:${activeTrack.videoId}`;
    if (key !== lastAnnouncedKeyRef.current) {
      announceTrackOverlay(activeTrack, dominantDeck);
    }
  }, [dominantDeck, deckA.track, deckB.track, announceTrackOverlay]);

  // Tick the 1-minute Broadcast Lower-Third lifecycle cleanly
  useEffect(() => {
    const timer = window.setInterval(() => {
      setOverlay((prev) => {
        if (prev.phase === 'hidden') return prev;
        return tickOverlayLifecycle(prev, Date.now());
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  // Load track into Deck A or Deck B (with optional Smart Intro Skip startSeconds)
  const loadTrackIntoDeck = useCallback(
    (deckId: DeckId, track: Track, autoplay = false, startSeconds = 0) => {
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const player = deckId === 'A' ? playerARef.current : playerBRef.current;
      const safeStart = Math.max(0, Math.floor(startSeconds));

      setter((prev) => ({
        ...prev,
        track,
        currentTime: safeStart,
        duration: track.durationSec,
        cuePoint: safeStart,
        hotCues: [null, null, null],
        loop: { active: false, beats: 4, startSec: 0, endSec: 0 },
        isPlaying: autoplay,
        playbackRate: 1,
        eq: { low: 0, mid: 0, high: 0 },
        embedError: null,
      }));

      player.loadTrack(track.videoId, autoplay, safeStart);
      player.setPlaybackRate(1);
      setSessionPlayedIds((prev) => [
        ...prev.filter((id) => id !== track.videoId),
        track.videoId,
      ]);

      // Invalidate any stale pre-cue record if user manually replaced this standby deck
      if (preCuedRef.current && preCuedRef.current.deck === deckId && preCuedRef.current.videoId !== track.videoId) {
        setPreCuedInfo(null);
      }

      const currentDom = getDominantDeck(
        crossfaderRef.current,
        deckId === 'A' ? autoplay : deckARef.current.isPlaying,
        deckId === 'B' ? autoplay : deckBRef.current.isPlaying,
      );
      if (currentDom === deckId) {
        announceTrackOverlay(track, deckId);
      }
    },
    [announceTrackOverlay],
  );

  // Play / Pause deck
  const togglePlayDeck = useCallback(
    (deckId: DeckId) => {
      const state = deckId === 'A' ? deckARef.current : deckBRef.current;
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const player = deckId === 'A' ? playerARef.current : playerBRef.current;

      if (!state.track) return;

      if (state.isPlaying) {
        player.pause();
        setter((prev) => ({ ...prev, isPlaying: false }));
      } else {
        player.play();
        setter((prev) => ({ ...prev, isPlaying: true, embedError: null }));
        if (
          (deckId === 'A' && crossfaderRef.current <= 0.55) ||
          (deckId === 'B' && crossfaderRef.current >= 0.45)
        ) {
          announceTrackOverlay(state.track, deckId);
        }
      }
    },
    [announceTrackOverlay],
  );

  // Smooth automated Audio + Video crossfade animation with Pro DJ assistants
  const runSmoothCrossfade = useCallback(
    (targetDeck: DeckId, durationSec?: number, options?: { useAutoDj?: boolean }) => {
      if (transitionRafRef.current !== null) {
        cancelAnimationFrame(transitionRafRef.current);
      }
      clearTempoGlide();

      const cfg = autoMixRef.current;
      const useAutoDj = options?.useAutoDj ?? cfg.enabled;

      const startVal = crossfaderRef.current;
      const endVal = targetDeck === 'A' ? 0 : 1;
      const totalMs = Math.max(1200, (durationSec ?? cfg.transitionSeconds) * 1000);

      const incomingState = targetDeck === 'A' ? deckARef.current : deckBRef.current;
      const incomingPlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
      const setIncoming = targetDeck === 'A' ? setDeckA : setDeckB;
      const outgoingDeck: DeckId = targetDeck === 'A' ? 'B' : 'A';
      const outgoingState = outgoingDeck === 'A' ? deckARef.current : deckBRef.current;
      const outgoingPlayer = outgoingDeck === 'A' ? playerARef.current : playerBRef.current;
      const setOutgoing = outgoingDeck === 'A' ? setDeckA : setDeckB;

      // 1. Optional Auto Video Mode Rotation (compositor-only, zero GPU bloat)
      if (useAutoDj && cfg.autoRotateVideoMode) {
        setTransitionMode(pickNextVideoTransitionMode(transitionModeRef.current, cfg.preset));
      }

      // 2. Subtle Pro BPM Sync ("Meet-in-the-Middle") — active in BOTH manual transitions AND AutoMix
      const enableSubtleSync = cfg.autoBpmSync && Boolean(incomingState.track && outgoingState.track);
      let syncedStartRate = incomingState.playbackRate;
      let syncPlanOutgoingRate = outgoingState.playbackRate;

      if (enableSubtleSync && incomingState.track && outgoingState.track) {
        const syncPlan = computeDualDeckTransitionSync({
          outgoingBaseBpm: outgoingState.track.bpm,
          outgoingCurrentRate: outgoingState.playbackRate,
          incomingBaseBpm: incomingState.track.bpm,
          enabled: true,
          maxIncomingDrift: 0.065,
          maxOutgoingDrift: 0.025,
        });
        syncedStartRate = syncPlan.incomingStartRate;
        syncPlanOutgoingRate = syncPlan.outgoingTargetRate;

        // Place incoming deck at the subtle bridge BPM right before entry
        incomingPlayer.setPlaybackRate(syncedStartRate);
        setIncoming((prev) => ({ ...prev, playbackRate: syncedStartRate }));

        // Gently nudge outgoing deck toward the bridge BPM over the first 40% of the crossfade
        if (Math.abs(syncPlanOutgoingRate - outgoingState.playbackRate) >= 0.006) {
          const outGlide = buildTempoGlideSchedule(
            outgoingState.playbackRate,
            syncPlanOutgoingRate,
            Math.max(500, Math.round(totalMs * 0.42)),
            5,
          );
          for (const gStep of outGlide) {
            const tid = window.setTimeout(() => {
              outgoingPlayer.setPlaybackRate(gStep.rate);
              setOutgoing((prev) => ({ ...prev, playbackRate: gStep.rate }));
            }, gStep.delayMs);
            tempoGlideTimersRef.current.push(tid);
          }
        }

        // Subtle beat phase-lock so kicks line up smoothly without stuttering
        if (outgoingState.isPlaying) {
          const outYt = outgoingPlayer.getTime();
          const inYt = incomingPlayer.getTime();
          const outTime = outYt && outYt.currentTime > 0 ? outYt.currentTime : outgoingState.currentTime;
          const inTime = inYt && inYt.currentTime > 0 ? inYt.currentTime : incomingState.currentTime;
          const phaseOffset = computeSubtlePhaseLockOffsetSec({
            masterTimeSec: outTime,
            masterEffectiveBpm: syncPlan.bridgeBpm,
            slaveTimeSec: inTime,
            slaveEffectiveBpm: computeEffectiveBpm(incomingState.track.bpm, syncedStartRate),
          });
          if (Math.abs(phaseOffset) >= 0.028 && Math.abs(phaseOffset) <= 0.42) {
            const alignedTarget = clamp(inTime + phaseOffset, 0, Math.max(1, incomingState.duration - 1));
            incomingPlayer.seekTo(alignedTarget);
            setIncoming((prev) => ({ ...prev, currentTime: alignedTarget }));
          }
        }
      }

      // 3. Ensure incoming deck is playing
      if (incomingState.track && !incomingState.isPlaying) {
        incomingPlayer.play();
        setIncoming((prev) => ({ ...prev, isPlaying: true }));
      }

      const enableBassSwap = useAutoDj && cfg.autoBassSwap;
      const enableFilterBridge = useAutoDj && cfg.autoTransitionFx;
      let bridgeFired = false;
      let lastThrottledUiAt = 0;

      setIsAutoTransitioning(true);
      setTransitionProgress(0);
      setPreCuedInfo(null);
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = clamp(elapsed / totalMs, 0, 1);
        // Smooth cosine S-curve easing for pro DJ transitions
        const eased = 0.5 - 0.5 * Math.cos(progress * Math.PI);
        const current = startVal + (endVal - startVal) * eased;
        setCrossfader(current);

        // Fire lightweight Web Audio air-filter bridge near blend entry
        if (enableFilterBridge && !bridgeFired && progress >= 0.16) {
          bridgeFired = true;
          djAudioFx.playSmoothTransitionBridge(
            Math.min(4.4, (totalMs / 1000) * 0.62),
            cfg.preset === 'energy_drop' ? 'energetic' : 'subtle',
          );
        }

        // Throttle EQ Bass-Swap & progress bar updates (~12Hz) so weak browsers stay ultra-smooth
        if (now - lastThrottledUiAt >= 80 || progress >= 1) {
          lastThrottledUiAt = now;
          setTransitionProgress(progress);

          if (enableBassSwap) {
            const { outgoingEq, incomingEq } = computeAutoBassSwapEq(progress);
            setOutgoing((prev) => ({ ...prev, eq: outgoingEq }));
            setIncoming((prev) => ({ ...prev, eq: incomingEq }));
          }
        }

        if (progress < 1) {
          transitionRafRef.current = requestAnimationFrame(step);
        } else {
          transitionRafRef.current = null;
          setCrossfader(endVal);
          setTransitionProgress(0);
          setIsAutoTransitioning(false);

          // Pause outgoing deck cleanly right away and restore its neutral tempo
          outgoingPlayer.pause();
          outgoingPlayer.setPlaybackRate(1);
          setOutgoing((prev) => ({
            ...prev,
            isPlaying: false,
            playbackRate: 1,
            eq: { low: 0, mid: 0, high: 0 },
          }));
          setIncoming((prev) => ({
            ...prev,
            eq: { low: 0, mid: 0, high: 0 },
          }));

          // 4. Cosine S-Curve Tempo Glide back to 1.00x so incoming track settles naturally
          if (enableSubtleSync && Math.abs(syncedStartRate - 1) >= 0.01) {
            setIsTempoGliding(true);
            const glideSteps = buildTempoGlideSchedule(syncedStartRate, 1, 6400, 8);
            for (const gStep of glideSteps) {
              const timerId = window.setTimeout(() => {
                incomingPlayer.setPlaybackRate(gStep.rate);
                setIncoming((prev) => ({ ...prev, playbackRate: gStep.rate }));
                if (gStep.isFinal) {
                  setIsTempoGliding(false);
                }
              }, gStep.delayMs);
              tempoGlideTimersRef.current.push(timerId);
            }
          }
        }
      };

      transitionRafRef.current = requestAnimationFrame(step);
    },
    [clearTempoGlide],
  );

  const syncAudienceConsoleAction = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        const res = await fetch('/api/audience/console-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId, ...payload }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; state?: AudienceRoomSnapshot };
        if (data.ok && data.state) {
          setAudienceState(data.state);
        }
      } catch {
        // Ignore transient network errors
      }
    },
    [roomId],
  );

  const fetchRockolaSimilarTracks = useCallback(
    async (append = false) => {
      if (isFetchingRockolaSimilarRef.current) return;
      isFetchingRockolaSimilarRef.current = true;
      setIsLoadingRockolaSimilar(true);
      try {
        const nextPage = append ? rockolaSimilarPageRef.current + 1 : 0;
        const res = await fetch(
          `/api/youtube/rockola-similar?room=${encodeURIComponent(roomId)}&page=${nextPage}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { tracks?: Track[] };
        const incoming = Array.isArray(data.tracks) ? data.tracks : [];
        rockolaSimilarPageRef.current = nextPage;
        setRockolaSimilarPool((prev) => {
          const base = append ? prev : [];
          const seen = new Set(base.map((t) => t.videoId));
          const merged = [...base];
          for (const t of incoming) {
            if (!seen.has(t.videoId)) {
              seen.add(t.videoId);
              merged.push(t);
            }
          }
          return merged;
        });
      } catch {
        // Keep existing pool on network error
      } finally {
        isFetchingRockolaSimilarRef.current = false;
        setIsLoadingRockolaSimilar(false);
      }
    },
    [roomId],
  );

  // Silent background Pre-Cue of the next track onto the standby deck (~14s before mix)
  const preCueStandbyDeck = useCallback(() => {
    if (isTransitioningRef.current) return;
    const currentActive: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
    const standbyDeck: DeckId = currentActive === 'A' ? 'B' : 'A';
    const activeTrack =
      currentActive === 'A' ? deckARef.current.track : deckBRef.current.track;
    const activeKey = `${currentActive}:${activeTrack?.videoId ?? ''}`;

    if (preCuedRef.current?.forActiveKey === activeKey) return;

    const activeIds = [
      deckARef.current.track?.videoId,
      deckBRef.current.track?.videoId,
    ].filter((x): x is string => Boolean(x));

    const activeBpm = activeTrack
      ? computeEffectiveBpm(
          activeTrack.bpm,
          currentActive === 'A'
            ? deckARef.current.playbackRate
            : deckBRef.current.playbackRate,
        )
      : undefined;

    const cfg = autoMixRef.current;

    if (cfg.source === 'rockola') {
      const rockolaPick = pickNextRockolaTrack({
        rockolaQueue: audienceStateRef.current.rockolaQueue,
        rockolaHistory: audienceStateRef.current.rockolaHistory,
        similarPool:
          rockolaSimilarPoolRef.current.length > 0
            ? rockolaSimilarPoolRef.current
            : stylePoolRef.current,
        activeVideoIds: activeIds,
        sessionPlayedIds: sessionPlayedIdsRef.current,
        currentBpm: activeBpm,
        currentStyle: activeTrack?.style,
        currentCamelotKey: activeTrack?.camelotKey,
        currentArtist: activeTrack?.artist,
        energyCurve: cfg.energyCurve,
        noRepeatSession: cfg.noRepeatSession,
      });

      if (!rockolaPick.nextTrack) return;

      const cueInSec = computeSmartCueInSec(
        rockolaPick.nextTrack.durationSec,
        autoMixRef.current.smartIntroSkip,
      );
      loadTrackIntoDeck(standbyDeck, rockolaPick.nextTrack, false, cueInSec);
      setPreCuedInfo({
        forActiveKey: activeKey,
        deck: standbyDeck,
        videoId: rockolaPick.nextTrack.videoId,
        rockolaRequestId: rockolaPick.consumedRequestId,
      });
      return;
    }

    const effectivePool =
      cfg.source === 'custom_radio' && customRadioPoolRef.current.length > 0
        ? customRadioPoolRef.current
        : cfg.source === 'bpm_range' && customRadioPoolRef.current.length > 0
          ? [...customRadioPoolRef.current, ...stylePoolRef.current]
          : stylePoolRef.current;

    const { nextTrack, remainingQueue } = pickNextAutoMixTrack({
      queue: cfg.source === 'playlist' ? queueRef.current : [],
      stylePool: effectivePool,
      activeVideoIds: activeIds,
      recentVideoIds: sessionPlayedIdsRef.current,
      preferredStyle: cfg.source === 'style' ? cfg.style : undefined,
      bpmRange: cfg.source === 'bpm_range' ? [cfg.bpmMin, cfg.bpmMax] : undefined,
      allowSameArtist: cfg.source === 'custom_radio' && cfg.customRadioMode === 'artist',
      currentBpm: activeBpm,
      currentCamelotKey: activeTrack?.camelotKey,
      currentArtist: activeTrack?.artist,
      energyCurve: cfg.energyCurve,
      smartBpmOrder: cfg.smartBpmOrder,
      noRepeatSession: cfg.noRepeatSession,
    });

    if (!nextTrack) return;

    if (
      autoMixRef.current.source === 'playlist' &&
      remainingQueue.length !== queueRef.current.length
    ) {
      setQueue(remainingQueue);
    }

    const cueInSec = computeSmartCueInSec(
      nextTrack.durationSec,
      autoMixRef.current.smartIntroSkip,
    );
    loadTrackIntoDeck(standbyDeck, nextTrack, false, cueInSec);
    setPreCuedInfo({
      forActiveKey: activeKey,
      deck: standbyDeck,
      videoId: nextTrack.videoId,
    });
  }, [loadTrackIntoDeck]);

  // AutoMix: reuse pre-cued standby track (zero-gap), prioritize waiting Karaoke singers, or load next track with Smart Intro Skip
  const triggerAutoMixNext = useCallback(() => {
    if (isTransitioningRef.current || mixDelayTimerRef.current !== null) return;

    const currentActive: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
    const targetDeck: DeckId = currentActive === 'A' ? 'B' : 'A';
    const activeState = currentActive === 'A' ? deckARef.current : deckBRef.current;
    const standbyState = targetDeck === 'A' ? deckARef.current : deckBRef.current;
    const activeKey = `${currentActive}:${activeState.track?.videoId ?? ''}`;

    // If Karaoke mode is active and there is a waiting singer in the queue, call them to stage with 5s countdown
    if (karaokeEnabledRef.current || workspaceModeRef.current === 'karaoke_simple') {
      const nextSinger = getNextWaitingSinger(singerQueueRef.current);
      if (nextSinger) {
        handleLaunchSingerRef.current(nextSinger);
        return;
      }
    }

    const hasValidPreCue =
      preCuedRef.current !== null &&
      preCuedRef.current.forActiveKey === activeKey &&
      preCuedRef.current.deck === targetDeck &&
      standbyState.track?.videoId === preCuedRef.current.videoId;

    if (hasValidPreCue) {
      // Consume queued Rockola request now that it is actually mixing in
      if (preCuedRef.current?.rockolaRequestId) {
        void syncAudienceConsoleAction({
          action: 'consume_rockola',
          requestId: preCuedRef.current.rockolaRequestId,
        });
      }
      // Already pre-cued silently! Start playback immediately with minimal settle delay
      const standbyPlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
      const setStandby = targetDeck === 'A' ? setDeckA : setDeckB;
      standbyPlayer.play();
      setStandby((prev) => ({ ...prev, isPlaying: true }));

      mixDelayTimerRef.current = window.setTimeout(() => {
        mixDelayTimerRef.current = null;
        runSmoothCrossfade(targetDeck, autoMixRef.current.transitionSeconds, {
          useAutoDj: true,
        });
      }, 260);
      return;
    }

    const activeIds = [
      deckARef.current.track?.videoId,
      deckBRef.current.track?.videoId,
    ].filter((x): x is string => Boolean(x));

    const activeBpm = activeState.track
      ? computeEffectiveBpm(activeState.track.bpm, activeState.playbackRate)
      : undefined;

    const cfg = autoMixRef.current;

    if (cfg.source === 'rockola') {
      const rockolaPick = pickNextRockolaTrack({
        rockolaQueue: audienceStateRef.current.rockolaQueue,
        rockolaHistory: audienceStateRef.current.rockolaHistory,
        similarPool:
          rockolaSimilarPoolRef.current.length > 0
            ? rockolaSimilarPoolRef.current
            : stylePoolRef.current,
        activeVideoIds: activeIds,
        sessionPlayedIds: sessionPlayedIdsRef.current,
        currentBpm: activeBpm,
        currentStyle: activeState.track?.style,
        currentCamelotKey: activeState.track?.camelotKey,
        currentArtist: activeState.track?.artist,
        energyCurve: cfg.energyCurve,
        noRepeatSession: cfg.noRepeatSession,
      });

      if (rockolaPick.consumedRequestId) {
        void syncAudienceConsoleAction({
          action: 'consume_rockola',
          requestId: rockolaPick.consumedRequestId,
        });
      }

      if (rockolaPick.nextTrack) {
        const cueInSec = computeSmartCueInSec(
          rockolaPick.nextTrack.durationSec,
          autoMixRef.current.smartIntroSkip,
        );
        loadTrackIntoDeck(targetDeck, rockolaPick.nextTrack, true, cueInSec);
      }

      mixDelayTimerRef.current = window.setTimeout(() => {
        mixDelayTimerRef.current = null;
        runSmoothCrossfade(targetDeck, autoMixRef.current.transitionSeconds, {
          useAutoDj: true,
        });
      }, 650);
      return;
    }

    const effectivePool =
      cfg.source === 'custom_radio' && customRadioPoolRef.current.length > 0
        ? customRadioPoolRef.current
        : cfg.source === 'bpm_range' && customRadioPoolRef.current.length > 0
          ? [...customRadioPoolRef.current, ...stylePoolRef.current]
          : stylePoolRef.current;

    const { nextTrack, remainingQueue } = pickNextAutoMixTrack({
      queue: cfg.source === 'playlist' ? queueRef.current : [],
      stylePool: effectivePool,
      activeVideoIds: activeIds,
      recentVideoIds: sessionPlayedIdsRef.current,
      preferredStyle: cfg.source === 'style' ? cfg.style : undefined,
      bpmRange: cfg.source === 'bpm_range' ? [cfg.bpmMin, cfg.bpmMax] : undefined,
      allowSameArtist: cfg.source === 'custom_radio' && cfg.customRadioMode === 'artist',
      currentBpm: activeBpm,
      currentCamelotKey: activeState.track?.camelotKey,
      currentArtist: activeState.track?.artist,
      energyCurve: cfg.energyCurve,
      smartBpmOrder: cfg.smartBpmOrder,
      noRepeatSession: cfg.noRepeatSession,
    });

    if (
      autoMixRef.current.source === 'playlist' &&
      remainingQueue.length !== queueRef.current.length
    ) {
      setQueue(remainingQueue);
    }

    if (nextTrack) {
      const cueInSec = computeSmartCueInSec(
        nextTrack.durationSec,
        autoMixRef.current.smartIntroSkip,
      );
      loadTrackIntoDeck(targetDeck, nextTrack, true, cueInSec);
    }

    // Give YouTube player ~650ms to buffer & lock playback before sliding the crossfader
    mixDelayTimerRef.current = window.setTimeout(() => {
      mixDelayTimerRef.current = null;
      runSmoothCrossfade(targetDeck, autoMixRef.current.transitionSeconds, {
        useAutoDj: true,
      });
    }, 650);
  }, [loadTrackIntoDeck, runSmoothCrossfade, syncAudienceConsoleAction]);

  const preCueStandbyDeckRef = useRef(preCueStandbyDeck);
  preCueStandbyDeckRef.current = preCueStandbyDeck;

  const triggerAutoMixNextRef = useRef(triggerAutoMixNext);
  triggerAutoMixNextRef.current = triggerAutoMixNext;

  // Poll YouTube playback clocks, silently pre-cue next track, and check safe AutoMix trigger
  useEffect(() => {
    const interval = window.setInterval(() => {
      // Deck A time sync + Beat-Synced Auto-Loop enforcement
      if (deckARef.current.isPlaying) {
        const ytTime = playerARef.current.getTime();
        const currentLoop = deckARef.current.loop;
        const estimatedNext =
          ytTime && ytTime.currentTime > 0
            ? ytTime.currentTime
            : Math.min(
                deckARef.current.duration,
                deckARef.current.currentTime + 0.25 * deckARef.current.playbackRate,
              );

        if (
          currentLoop.active &&
          !isBeatRollLength(currentLoop.beats) &&
          currentLoop.endSec > currentLoop.startSec &&
          estimatedNext >= currentLoop.endSec - 0.12
        ) {
          playerARef.current.seekTo(currentLoop.startSec);
          setDeckA((prev) => ({
            ...prev,
            currentTime: currentLoop.startSec,
            duration: ytTime && ytTime.duration > 0 ? ytTime.duration : prev.duration,
          }));
        } else {
          setDeckA((prev) => {
            if (!prev.isPlaying) return prev;
            const nextTime =
              ytTime && ytTime.currentTime > 0
                ? ytTime.currentTime
                : Math.min(prev.duration, prev.currentTime + 0.25 * prev.playbackRate);
            const nextDur = ytTime && ytTime.duration > 0 ? ytTime.duration : prev.duration;
            return { ...prev, currentTime: nextTime, duration: nextDur };
          });
        }
      }

      // Deck B time sync + Beat-Synced Auto-Loop enforcement
      if (deckBRef.current.isPlaying) {
        const ytTime = playerBRef.current.getTime();
        const currentLoop = deckBRef.current.loop;
        const estimatedNext =
          ytTime && ytTime.currentTime > 0
            ? ytTime.currentTime
            : Math.min(
                deckBRef.current.duration,
                deckBRef.current.currentTime + 0.25 * deckBRef.current.playbackRate,
              );

        if (
          currentLoop.active &&
          !isBeatRollLength(currentLoop.beats) &&
          currentLoop.endSec > currentLoop.startSec &&
          estimatedNext >= currentLoop.endSec - 0.12
        ) {
          playerBRef.current.seekTo(currentLoop.startSec);
          setDeckB((prev) => ({
            ...prev,
            currentTime: currentLoop.startSec,
            duration: ytTime && ytTime.duration > 0 ? ytTime.duration : prev.duration,
          }));
        } else {
          setDeckB((prev) => {
            if (!prev.isPlaying) return prev;
            const nextTime =
              ytTime && ytTime.currentTime > 0
                ? ytTime.currentTime
                : Math.min(prev.duration, prev.currentTime + 0.25 * prev.playbackRate);
            const nextDur = ytTime && ytTime.duration > 0 ? ytTime.duration : prev.duration;
            return { ...prev, currentTime: nextTime, duration: nextDur };
          });
        }
      }

      // AutoMix Pre-Cue & Safe Anti-Endscreen Trigger evaluation
      const activeDeckId: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeState = activeDeckId === 'A' ? deckARef.current : deckBRef.current;
      const activeKey = `${activeDeckId}:${activeState.track?.videoId ?? ''}`;
      const cfg = autoMixRef.current;
      const karaokeActiveNow =
        karaokeEnabledRef.current || workspaceModeRef.current === 'karaoke_simple';
      const deferAutoMixForKaraoke = shouldDeferAutoMixForKaraoke({
        isKaraokeModeActive: karaokeActiveNow,
        queue: singerQueueRef.current,
        hasPendingCountdown: singerCountdownTimerRef.current !== null,
        hasPendingAutoAdvance: autoAdvanceSingerTimerRef.current !== null,
      });

      if (
        !deferAutoMixForKaraoke &&
        shouldPreCueNextTrack({
          enabled: cfg.enabled,
          isTransitioning: isTransitioningRef.current,
          alreadyPreCuedForActive: preCuedRef.current?.forActiveKey === activeKey,
          activePlaying: activeState.isPlaying,
          currentTime: activeState.currentTime,
          duration: activeState.duration,
          triggerBeforeEndSec: cfg.triggerBeforeEndSec,
          transitionSeconds: cfg.transitionSeconds,
          avoidEndScreens: cfg.avoidEndScreens,
        })
      ) {
        preCueStandbyDeckRef.current();
      }

      if (
        !deferAutoMixForKaraoke &&
        shouldTriggerAutoMix({
          enabled: cfg.enabled,
          isTransitioning: isTransitioningRef.current,
          activePlaying: activeState.isPlaying,
          currentTime: activeState.currentTime,
          duration: activeState.duration,
          triggerBeforeEndSec: cfg.triggerBeforeEndSec,
          transitionSeconds: cfg.transitionSeconds,
          avoidEndScreens: cfg.avoidEndScreens,
        })
      ) {
        triggerAutoMixNextRef.current();
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, []);

  // Fetch paginated style-matched YouTube single tracks to keep long events fresh without repeats
  const fetchStyleTracks = useCallback(async (style: MusicStyle, forceNextPage = false) => {
    if (isFetchingStylePageRef.current) return;
    isFetchingStylePageRef.current = true;
    setIsLoadingStylePool(true);
    try {
      const currentPage = stylePageMapRef.current[style] ?? 0;
      const pageToFetch = forceNextPage ? currentPage + 1 : currentPage;
      const resp = await fetch(
        `/api/youtube/style-tracks?style=${encodeURIComponent(style)}&page=${pageToFetch}`,
      );
      if (resp.ok) {
        const data = (await resp.json()) as { tracks?: Track[] };
        stylePageMapRef.current[style] = pageToFetch;
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          setStylePool((prev) => {
            const merged = [...prev, ...data.tracks!, ...CURATED_TRACKS];
            const unique = new Map<string, Track>();
            for (const item of merged) {
              if (!unique.has(item.videoId)) unique.set(item.videoId, item);
            }
            return Array.from(unique.values());
          });
        }
      }
    } catch {
      // Keep curated catalog pool
    } finally {
      isFetchingStylePageRef.current = false;
      setIsLoadingStylePool(false);
    }
  }, []);

  // Fetch flexible AutoLista tracks (ANY custom style, artist, similar radio, or BPM range)
  const fetchCustomRadioTracks = useCallback(
    async (params: {
      mode: CustomRadioMode | 'bpm';
      seed?: string;
      bpmMin?: number;
      bpmMax?: number;
      append?: boolean;
    }) => {
      if (isFetchingCustomRadioRef.current) return;
      isFetchingCustomRadioRef.current = true;
      setIsLoadingCustomRadio(true);
      try {
        const nextPage = params.append ? customRadioPageRef.current + 1 : 0;
        const qs = new URLSearchParams({
          mode: params.mode,
          page: String(nextPage),
        });
        if (params.mode === 'bpm') {
          qs.set('bpmMin', String(params.bpmMin ?? 110));
          qs.set('bpmMax', String(params.bpmMax ?? 128));
        } else {
          qs.set('seed', sanitizeCustomSeed(params.seed ?? ''));
        }

        const resp = await fetch(`/api/youtube/custom-radio?${qs.toString()}`);
        if (resp.ok) {
          const data = (await resp.json()) as {
            tracks?: Track[];
            source?: string;
            seed?: string;
            isGenericFallback?: boolean;
            warning?: string;
          };
          customRadioPageRef.current = nextPage;
          const incoming = Array.isArray(data.tracks) ? data.tracks : [];
          const label = data.seed || params.seed || 'AutoLista';

          if (data.isGenericFallback && incoming.length === 0) {
            setCustomRadioIsWarning(true);
            setCustomRadioStatus(
              data.warning ||
                `YouTube tardó en responder para "${label}". Pulsa "Reintentar" o "Generar AutoLista".`,
            );
            if (!params.append) {
              setCustomRadioPool([]);
            }
          } else {
            setCustomRadioIsWarning(false);
            setCustomRadioPool((prev) => {
              const combined = params.append ? [...prev, ...incoming] : incoming;
              const unique = new Map<string, Track>();
              for (const item of combined) {
                if (!unique.has(item.videoId)) unique.set(item.videoId, item);
              }
              const list = Array.from(unique.values());
              setCustomRadioStatus(
                `✓ AutoLista "${label}" lista: ${list.length} canciones individuales${
                  data.source === 'youtube' ? ' desde YouTube' : ' del catálogo'
                }`,
              );
              return list;
            });
          }
          setPreCuedInfo(null);
        }
      } catch {
        setCustomRadioIsWarning(true);
        setCustomRadioStatus(
          'No se pudo conectar con YouTube en este momento. Pulsa "Reintentar" para volver a buscar.',
        );
      } finally {
        isFetchingCustomRadioRef.current = false;
        setIsLoadingCustomRadio(false);
      }
    },
    [],
  );

  const handleGenerateCustomRadio = useCallback(
    (rawSeed: string, mode: CustomRadioMode) => {
      const cleaned = sanitizeCustomSeed(rawSeed);
      if (!cleaned) return;
      setAutoMix((prev) => ({
        ...prev,
        source: 'custom_radio',
        customRadioSeed: cleaned,
        customRadioMode: mode,
      }));
      void fetchCustomRadioTracks({ mode, seed: cleaned, append: false });
    },
    [fetchCustomRadioTracks],
  );

  const handleApplyBpmRange = useCallback(
    (minBpm: number, maxBpm: number) => {
      const safeMin = Math.max(60, Math.min(190, Math.round(minBpm)));
      const safeMax = Math.max(safeMin, Math.min(200, Math.round(maxBpm)));
      setAutoMix((prev) => ({
        ...prev,
        source: 'bpm_range',
        bpmMin: safeMin,
        bpmMax: safeMax,
      }));
      void fetchCustomRadioTracks({
        mode: 'bpm',
        bpmMin: safeMin,
        bpmMax: safeMax,
        append: false,
      });
    },
    [fetchCustomRadioTracks],
  );

  const handleRadioFromActiveTrack = useCallback(() => {
    const active = crossfaderRef.current < 0.5 ? deckARef.current.track : deckBRef.current.track;
    if (!active) return;
    const baseSeed =
      active.artist && active.artist.toLowerCase() !== 'youtube'
        ? active.artist
        : active.title;
    handleGenerateCustomRadio(baseSeed, 'similar');
  }, [handleGenerateCustomRadio]);

  const handleSaveCustomAutoList = useCallback((rawSeed: string, mode: CustomRadioMode) => {
    const cleaned = sanitizeCustomSeed(rawSeed);
    if (!cleaned) return;
    setSavedAutoLists((prev) => {
      const exists = prev.some(
        (item) => item.seed.toLowerCase() === cleaned.toLowerCase() && item.mode === mode,
      );
      if (exists) return prev;
      const modeTag = mode === 'artist' ? ' (Artista)' : mode === 'similar' ? ' (Radio)' : '';
      const next: SavedCustomAutoList[] = [
        {
          id: `al-${Date.now()}`,
          label: `${cleaned}${modeTag}`,
          seed: cleaned,
          mode,
          createdAt: Date.now(),
        },
        ...prev,
      ].slice(0, 12);
      persistSavedAutoLists(next);
      return next;
    });
  }, []);

  const handleRemoveSavedAutoList = useCallback((id: string) => {
    setSavedAutoLists((prev) => {
      const next = prev.filter((item) => item.id !== id);
      persistSavedAutoLists(next);
      return next;
    });
  }, []);

  const handleSendAutoListToQueue = useCallback(() => {
    const pool = customRadioPoolRef.current;
    if (pool.length === 0) return;
    const label =
      autoMixRef.current.source === 'bpm_range'
        ? `Ritmo ${autoMixRef.current.bpmMin}–${autoMixRef.current.bpmMax} BPM`
        : autoMixRef.current.customRadioSeed || 'AutoLista Libre';
    setQueue(pool);
    setAutoMix((prev) => ({
      ...prev,
      source: 'playlist',
      playlistTitle: label,
    }));
    setCustomRadioIsWarning(false);
    setCustomRadioStatus(`✓ ${pool.length} canciones copiadas a Mi Cola ("${label}").`);
  }, []);

  const handleRemoveTrackFromActiveAutoMix = useCallback(
    (videoId: string) => {
      const src = autoMixRef.current.source;
      if (src === 'playlist') {
        setQueue((prev) => prev.filter((t) => t.videoId !== videoId));
      } else if (src === 'rockola') {
        const matched = audienceStateRef.current.rockolaQueue.find(
          (entry) => entry.track.videoId === videoId,
        );
        if (matched) {
          void syncAudienceConsoleAction({ action: 'remove_rockola', requestId: matched.id });
        } else {
          setRockolaSimilarPool((prev) => prev.filter((t) => t.videoId !== videoId));
        }
      } else if (src === 'custom_radio') {
        setCustomRadioPool((prev) => prev.filter((t) => t.videoId !== videoId));
      } else if (src === 'bpm_range') {
        setCustomRadioPool((prev) => prev.filter((t) => t.videoId !== videoId));
        setStylePool((prev) => prev.filter((t) => t.videoId !== videoId));
      } else {
        setStylePool((prev) => prev.filter((t) => t.videoId !== videoId));
      }
      setPreCuedInfo((prev) => (prev?.videoId === videoId ? null : prev));
    },
    [syncAudienceConsoleAction],
  );

  const handleLoadMoreAutoMixTracks = useCallback(() => {
    const cfg = autoMixRef.current;
    if (cfg.source === 'rockola') {
      void fetchRockolaSimilarTracks(true);
    } else if (cfg.source === 'custom_radio' && cfg.customRadioSeed) {
      void fetchCustomRadioTracks({
        mode: cfg.customRadioMode,
        seed: cfg.customRadioSeed,
        append: true,
      });
    } else if (cfg.source === 'bpm_range') {
      void fetchCustomRadioTracks({
        mode: 'bpm',
        bpmMin: cfg.bpmMin,
        bpmMax: cfg.bpmMax,
        append: true,
      });
    } else if (cfg.source === 'style') {
      void fetchStyleTracks(cfg.style, true);
    }
  }, [fetchCustomRadioTracks, fetchStyleTracks]);

  const handlePlayRockolaNow = useCallback(
    (targetEntry?: RockolaRequestEntry) => {
      const entry = targetEntry ?? audienceStateRef.current.rockolaQueue[0];
      if (!entry) return;

      // Optimistic FIFO removal + authoritative server consume
      setAudienceState((prev) => ({
        ...prev,
        rockolaQueue: prev.rockolaQueue.filter((item) => item.id !== entry.id),
        rockolaHistory: prev.rockolaHistory.map((item) =>
          item.id === entry.id ? { ...item, status: 'played' as const } : item,
        ),
        updatedAt: Date.now(),
      }));
      void syncAudienceConsoleAction({
        action: 'consume_rockola',
        requestId: entry.id,
      });

      // Keep AutoMix locked onto Rockola so remaining FIFO requests & similar songs keep flowing
      setAutoMix((prev) => ({ ...prev, source: 'rockola', enabled: true }));
      void fetchRockolaSimilarTracks(false);

      const currentActive: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const standbyDeck: DeckId = currentActive === 'A' ? 'B' : 'A';
      const isAnyPlaying = deckARef.current.isPlaying || deckBRef.current.isPlaying;

      // Guard auto-wake effect while YouTube player transitions into playing state so #2 stays queued & pre-cued
      rockolaLaunchGuardUntilRef.current = Date.now() + 3000;

      if (!isAnyPlaying) {
        loadTrackIntoDeck(currentActive, entry.track, true, 0);
        setPreCuedInfo(null);
      } else {
        const cueInSec = computeSmartCueInSec(
          entry.track.durationSec,
          autoMixRef.current.smartIntroSkip,
        );
        loadTrackIntoDeck(standbyDeck, entry.track, true, cueInSec);
        setPreCuedInfo(null);
        if (mixDelayTimerRef.current !== null) {
          window.clearTimeout(mixDelayTimerRef.current);
        }
        mixDelayTimerRef.current = window.setTimeout(() => {
          mixDelayTimerRef.current = null;
          runSmoothCrossfade(standbyDeck, Math.min(6, autoMixRef.current.transitionSeconds), {
            useAutoDj: true,
          });
        }, 450);
      }
    },
    [
      syncAudienceConsoleAction,
      fetchRockolaSimilarTracks,
      loadTrackIntoDeck,
      runSmoothCrossfade,
    ],
  );

  const handleActivateRockolaAutoMix = useCallback(() => {
    setAutoMix((prev) => ({ ...prev, source: 'rockola', enabled: true }));
    void fetchRockolaSimilarTracks(false);

    const isAnyPlaying = deckARef.current.isPlaying || deckBRef.current.isPlaying;
    const firstRockola = audienceStateRef.current.rockolaQueue[0];
    if (!isAnyPlaying && firstRockola) {
      handlePlayRockolaNow(firstRockola);
      return;
    }

    if (!isAnyPlaying) {
      const activeId: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeState = activeId === 'A' ? deckARef.current : deckBRef.current;
      if (activeState.track) {
        const player = activeId === 'A' ? playerARef.current : playerBRef.current;
        const setter = activeId === 'A' ? setDeckA : setDeckB;
        player.play();
        setter((d) => ({ ...d, isPlaying: true }));
        announceTrackOverlay(activeState.track, activeId);
      }
    }
  }, [fetchRockolaSimilarTracks, handlePlayRockolaNow, announceTrackOverlay]);

  const handleToggleAutoMix = useCallback(() => {
    const currentlyEnabled = autoMixRef.current.enabled;
    const nextEnabled = !currentlyEnabled;
    if (nextEnabled) {
      const pendingRockola = audienceStateRef.current.rockolaQueue[0];
      const isAnyPlaying = deckARef.current.isPlaying || deckBRef.current.isPlaying;

      // If audience already queued Rockola tracks, prioritize Rockola immediately!
      if (pendingRockola) {
        setAutoMix((prev) => ({ ...prev, source: 'rockola', enabled: true }));
        void fetchRockolaSimilarTracks(false);
        if (!isAnyPlaying) {
          handlePlayRockolaNow(pendingRockola);
        }
        return;
      }

      // Start dominant deck automatically if nothing is playing yet
      const activeId: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeState = activeId === 'A' ? deckARef.current : deckBRef.current;
      if (!activeState.isPlaying && activeState.track) {
        const player = activeId === 'A' ? playerARef.current : playerBRef.current;
        const setter = activeId === 'A' ? setDeckA : setDeckB;
        player.play();
        setter((d) => ({ ...d, isPlaying: true }));
        announceTrackOverlay(activeState.track, activeId);
      }

      const prevSource = autoMixRef.current.source;
      if (prevSource === 'style') {
        void fetchStyleTracks(autoMixRef.current.style);
      } else if (
        prevSource === 'custom_radio' &&
        autoMixRef.current.customRadioSeed &&
        customRadioPoolRef.current.length === 0
      ) {
        void fetchCustomRadioTracks({
          mode: autoMixRef.current.customRadioMode,
          seed: autoMixRef.current.customRadioSeed,
          append: false,
        });
      } else if (prevSource === 'bpm_range' && customRadioPoolRef.current.length === 0) {
        void fetchCustomRadioTracks({
          mode: 'bpm',
          bpmMin: autoMixRef.current.bpmMin,
          bpmMax: autoMixRef.current.bpmMax,
          append: false,
        });
      } else if (prevSource === 'rockola') {
        void fetchRockolaSimilarTracks(false);
      }
    }
    setAutoMix((prev) => ({ ...prev, enabled: nextEnabled }));
  }, [
    announceTrackOverlay,
    fetchStyleTracks,
    fetchCustomRadioTracks,
    fetchRockolaSimilarTracks,
    handlePlayRockolaNow,
  ]);

  const handleChangeAutoMixStyle = useCallback(
    (style: MusicStyle) => {
      setAutoMix((prev) => ({ ...prev, style, source: 'style' }));
      void fetchStyleTracks(style);
    },
    [fetchStyleTracks],
  );

  // YouTube Live Search (supports real-time SRT/LRC synced lyrics verification filter)
  const handleSearchYouTube = useCallback(async (query: string, overrideOnlyLyrics?: boolean) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const useOnlyLyrics =
      typeof overrideOnlyLyrics === 'boolean'
        ? overrideOnlyLyrics
        : shouldEnforceKaraokeLyricsFilter({
            isSimpleKaraoke: workspaceModeRef.current === 'karaoke_simple',
            karaokeEnabled: karaokeEnabledRef.current,
            onlyLyricsFilter: onlyLyricsFilterRef.current,
          });

    // Cancel any in-flight search so older slower responses never overwrite newer results
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const reqId = searchRequestIdRef.current + 1;
    searchRequestIdRef.current = reqId;

    if (workspaceModeRef.current !== 'karaoke_simple') {
      setActiveDockTab('musica');
    }
    setLibraryTab('buscar');
    setLastSearchQuery(trimmed);
    lastSearchQueryRef.current = trimmed;
    // Clear previous search list immediately so the user never sees stale results
    setSearchResults([]);
    setSearchSource(null);
    setSearchTotalBeforeFilter(null);
    setSearchError(null);
    setIsSearching(true);

    try {
      const params = new URLSearchParams({
        q: trimmed,
        style: autoMixRef.current.style,
      });
      if (useOnlyLyrics) {
        params.set('onlyLyrics', '1');
      }
      const resp = await fetch(`/api/youtube/search?${params.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      const data = (await resp.json()) as {
        query?: string;
        tracks?: Track[];
        source?: string;
        totalBeforeFilter?: number;
        error?: string;
      };
      if (!isLatestSearchRequest(reqId, searchRequestIdRef.current)) return;

      if (!resp.ok) {
        setSearchError(data.error || 'No se pudo completar la búsqueda en YouTube.');
        setSearchResults([]);
        setSearchSource(null);
        setSearchTotalBeforeFilter(null);
      } else {
        setSearchResults(Array.isArray(data.tracks) ? data.tracks : []);
        setSearchSource(data.source || null);
        setSearchTotalBeforeFilter(
          typeof data.totalBeforeFilter === 'number' ? data.totalBeforeFilter : null,
        );
      }
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        !isLatestSearchRequest(reqId, searchRequestIdRef.current)
      ) {
        return;
      }
      setSearchError('Error de red al buscar en YouTube. Inténtalo de nuevo.');
      setSearchResults([]);
      setSearchSource(null);
      setSearchTotalBeforeFilter(null);
    } finally {
      if (isLatestSearchRequest(reqId, searchRequestIdRef.current)) {
        setIsSearching(false);
      }
    }
  }, []);

  const handleToggleOnlyLyricsFilter = useCallback(
    (enabled: boolean) => {
      onlyLyricsFilterRef.current = enabled;
      setOnlyLyricsFilter(enabled);
      if (lastSearchQueryRef.current) {
        void handleSearchYouTube(lastSearchQueryRef.current, enabled);
      }
    },
    [handleSearchYouTube],
  );

  // Resolve YouTube video or playlist URL
  const handleResolveUrl = useCallback(
    async (input: string, target: 'A' | 'B' | 'queue') => {
      setIsResolvingUrl(true);
      setUrlError(null);
      setUrlSuccessMsg(null);
      try {
        const resp = await fetch(
          `/api/youtube/resolve?input=${encodeURIComponent(input)}&style=${encodeURIComponent(autoMixRef.current.style)}`,
        );
        const data = (await resp.json()) as {
          kind?: string;
          playlistTitle?: string;
          tracks?: Track[];
          error?: string;
        };

        if (!resp.ok || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          setUrlError(
            data.error || 'No se encontraron videos válidos en ese enlace de YouTube.',
          );
          return;
        }

        if (data.kind === 'playlist') {
          setQueue(data.tracks);
          setAutoMix((prev) => ({
            ...prev,
            source: 'playlist',
            playlistTitle: data.playlistTitle || 'Playlist de YouTube',
          }));
          if (data.tracks[0] && target === 'A') {
            loadTrackIntoDeck('A', data.tracks[0], false);
          } else if (data.tracks[0] && target === 'B') {
            loadTrackIntoDeck('B', data.tracks[0], false);
          }
          setUrlSuccessMsg(
            `Playlist "${data.playlistTitle || 'YouTube'}" importada con ${data.tracks.length} canciones en la Cola AutoMix.`,
          );
        } else {
          const track = data.tracks[0];
          if (target === 'A') {
            loadTrackIntoDeck('A', track, false);
            setUrlSuccessMsg(`"${track.title}" cargada en el Plato A.`);
          } else if (target === 'B') {
            loadTrackIntoDeck('B', track, false);
            setUrlSuccessMsg(`"${track.title}" cargada en el Plato B.`);
          } else {
            setQueue((prev) => [track, ...prev]);
            setUrlSuccessMsg(`"${track.title}" añadida a la Cola AutoMix.`);
          }
        }
      } catch {
        setUrlError('No se pudo conectar con el servidor para leer el enlace.');
      } finally {
        setIsResolvingUrl(false);
      }
    },
    [loadTrackIntoDeck],
  );

  // Deck utility handlers
  const handleSeek = useCallback((deckId: DeckId, seconds: number) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    const player = deckId === 'A' ? playerARef.current : playerBRef.current;
    const dur = deckId === 'A' ? deckARef.current.duration : deckBRef.current.duration;
    const clamped = clamp(seconds, 0, Math.max(1, dur));
    player.seekTo(clamped);
    setter((prev) => ({ ...prev, currentTime: clamped }));
  }, []);

  const handleNudge = useCallback(
    (deckId: DeckId, deltaSec: number) => {
      const current = deckId === 'A' ? deckARef.current.currentTime : deckBRef.current.currentTime;
      handleSeek(deckId, current + deltaSec);
    },
    [handleSeek],
  );

  const handleCue = useCallback(
    (deckId: DeckId) => {
      const state = deckId === 'A' ? deckARef.current : deckBRef.current;
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const player = deckId === 'A' ? playerARef.current : playerBRef.current;

      if (!state.isPlaying && Math.abs(state.currentTime - state.cuePoint) > 1.5) {
        // Set new cue point at paused location
        setter((prev) => ({ ...prev, cuePoint: prev.currentTime }));
        return;
      }

      player.pause();
      player.seekTo(state.cuePoint);
      setter((prev) => ({ ...prev, isPlaying: false, currentTime: prev.cuePoint }));
    },
    [],
  );

  const handleSetCueHere = useCallback((deckId: DeckId) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => ({ ...prev, cuePoint: prev.currentTime }));
  }, []);

  const handleChangePlaybackRate = useCallback((deckId: DeckId, rate: number) => {
    const clamped = Math.round(clamp(rate, 0.75, 1.25) * 100) / 100;
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    const player = deckId === 'A' ? playerARef.current : playerBRef.current;
    player.setPlaybackRate(clamped);
    setter((prev) => ({ ...prev, playbackRate: clamped }));
  }, []);

  // Subtle Pro BPM SYNC: glides smoothly over ~1.1s (vocal-safe ±8% + half/double time) + beat phase-lock
  const handleSyncBpm = useCallback(
    (deckId: DeckId) => {
      const self = deckId === 'A' ? deckARef.current : deckBRef.current;
      const other = deckId === 'A' ? deckBRef.current : deckARef.current;
      if (!self.track || !other.track) return;

      clearDeckSyncGlide(deckId);
      const targetEff = computeEffectiveBpm(other.track.bpm, other.playbackRate);
      const plan = computeSubtleSyncPlan(self.track.bpm, targetEff, {
        maxDriftRatio: 0.08,
        allowHalfDouble: true,
      });

      const schedule = buildTempoGlideSchedule(self.playbackRate, plan.targetRate, 1100, 6);
      setIsTempoGliding(true);

      for (const step of schedule) {
        const tid = window.setTimeout(() => {
          handleChangePlaybackRate(deckId, step.rate);
          if (step.isFinal) {
            setIsTempoGliding(false);
          }
        }, step.delayMs);
        syncGlideTimersRef.current[deckId].push(tid);
      }

      // If both decks are currently playing, align downbeat phase subtly without harsh jumps
      if (self.isPlaying && other.isPlaying) {
        const selfPlayer = deckId === 'A' ? playerARef.current : playerBRef.current;
        const otherPlayer = deckId === 'A' ? playerBRef.current : playerARef.current;
        const selfYt = selfPlayer.getTime();
        const otherYt = otherPlayer.getTime();
        const selfTime = selfYt && selfYt.currentTime > 0 ? selfYt.currentTime : self.currentTime;
        const otherTime = otherYt && otherYt.currentTime > 0 ? otherYt.currentTime : other.currentTime;

        const offsetSec = computeSubtlePhaseLockOffsetSec({
          masterTimeSec: otherTime,
          masterEffectiveBpm: targetEff,
          slaveTimeSec: selfTime,
          slaveEffectiveBpm: plan.resultingEffectiveBpm,
        });
        if (Math.abs(offsetSec) >= 0.028 && Math.abs(offsetSec) <= 0.42) {
          handleNudge(deckId, offsetSec);
        }
      }
    },
    [clearDeckSyncGlide, handleChangePlaybackRate, handleNudge],
  );

  const handleChangeEq = useCallback((deckId: DeckId, eq: DeckEqState) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => ({ ...prev, eq }));
  }, []);

  // Hot Cues (1 / 2 / 3): first click saves position, subsequent clicks jump instantaneously
  const handleTriggerHotCue = useCallback(
    (deckId: DeckId, slotIndex: 0 | 1 | 2) => {
      const state = deckId === 'A' ? deckARef.current : deckBRef.current;
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const saved = state.hotCues[slotIndex];
      if (saved === null) {
        setter((prev) => {
          const nextCues: [number | null, number | null, number | null] = [...prev.hotCues];
          nextCues[slotIndex] = prev.currentTime;
          return { ...prev, hotCues: nextCues };
        });
      } else {
        handleSeek(deckId, saved);
      }
    },
    [handleSeek],
  );

  const handleClearHotCue = useCallback((deckId: DeckId, slotIndex: 0 | 1 | 2) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextCues: [number | null, number | null, number | null] = [...prev.hotCues];
      nextCues[slotIndex] = null;
      return { ...prev, hotCues: nextCues };
    });
  }, []);

  // YouDJ-style Auto-Loop & Hybrid Beat-Roll (1/8 to 32 beats)
  const handleToggleAutoLoop = useCallback((deckId: DeckId, beats?: LoopBeats) => {
    const state = deckId === 'A' ? deckARef.current : deckBRef.current;
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    if (!state.track) return;

    const targetBeats: LoopBeats = beats ?? state.loop.beats;

    if (state.loop.active && (beats === undefined || state.loop.beats === beats)) {
      setter((prev) => ({
        ...prev,
        loop: { ...prev.loop, active: false },
      }));
      return;
    }

    const effBpm = computeEffectiveBpm(state.track.bpm, state.playbackRate);
    const { startSec, endSec } = computeAutoLoopBounds(
      state.currentTime,
      effBpm,
      targetBeats,
      state.duration,
    );
    setter((prev) => ({
      ...prev,
      loop: { active: true, beats: targetBeats, startSec, endSec },
    }));
  }, []);

  const handleStepLoopBeats = useCallback((deckId: DeckId, direction: -1 | 1) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextBeats = stepLoopBeats(prev.loop.beats, direction);
      if (nextBeats === prev.loop.beats) return prev;
      if (!prev.loop.active || !prev.track) {
        return {
          ...prev,
          loop: { ...prev.loop, beats: nextBeats },
        };
      }
      const effBpm = computeEffectiveBpm(prev.track.bpm, prev.playbackRate);
      const { startSec, endSec } = computeAutoLoopBounds(
        prev.currentTime,
        effBpm,
        nextBeats,
        prev.duration,
        prev.loop.startSec,
      );
      return {
        ...prev,
        loop: { active: true, beats: nextBeats, startSec, endSec },
      };
    });
  }, []);

  // 1-Click Phase Alignment on the Dual Beat-Grid Waveform Guide
  const handleAlignPhase = useCallback(
    (suggestedNudgeBSec: number) => {
      const a = deckARef.current;
      const b = deckBRef.current;
      if (a.track && b.track) {
        const effA = computeEffectiveBpm(a.track.bpm, a.playbackRate);
        let effB = computeEffectiveBpm(b.track.bpm, b.playbackRate);
        if (Math.abs(effA - effB) > 1.5) {
          const syncedRate = computeSyncRate(b.track.bpm, effA);
          handleChangePlaybackRate('B', syncedRate);
          effB = computeEffectiveBpm(b.track.bpm, syncedRate);
        }
        const beatDurA = 60 / Math.max(60, Math.min(200, effA));
        const beatDurB = 60 / Math.max(60, Math.min(200, effB));
        const phaseA = ((a.currentTime / beatDurA) % 1 + 1) % 1;
        const phaseB = ((b.currentTime / beatDurB) % 1 + 1) % 1;
        let diffBeats = phaseB - phaseA;
        if (diffBeats > 0.5) diffBeats -= 1;
        if (diffBeats < -0.5) diffBeats += 1;
        const exactNudge = Math.round(-diffBeats * beatDurB * 1000) / 1000;
        handleNudge('B', exactNudge);
        return;
      }
      handleNudge('B', suggestedNudgeBSec);
    },
    [handleNudge, handleChangePlaybackRate],
  );

  // Active-only High-Precision Loop & Hybrid Beat-Roll Engine (0% CPU when no loop is active)
  useEffect(() => {
    const loopAActive = deckA.loop.active && deckA.isPlaying;
    const loopBActive = deckB.loop.active && deckB.isPlaying;

    if (!loopAActive) setRollDuckA(1);
    if (!loopBActive) setRollDuckB(1);
    if (!loopAActive && !loopBActive) return;

    const cleanups: Array<() => void> = [];

    const setupDeckLoop = (deckId: DeckId) => {
      const state = deckId === 'A' ? deckARef.current : deckBRef.current;
      const player = deckId === 'A' ? playerARef.current : playerBRef.current;
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      const setRollDuck = deckId === 'A' ? setRollDuckA : setRollDuckB;

      if (!state.loop.active || !state.isPlaying || !state.track) return;

      const effBpm = computeEffectiveBpm(state.track.bpm, state.playbackRate);
      const beats = state.loop.beats;

      if (isBeatRollLength(beats)) {
        // Upgraded YouDJ-style Beat Repeat (1/16, 1/8, 1/4, 1/2, 1 beat):
        // 1) When real deck Tab Audio capture is active -> seamless zero-latency live PCM slice loop!
        // 2) Fallback -> ultra-crisp rhythmic stutter + Web Audio micro-pulse + safe anchor window.
        const tension =
          beats <= 0.0625 ? 0.58 : beats <= 0.125 ? 0.36 : beats <= 0.25 ? 0.18 : 0;
        const liveRepeatStarted = djAudioFx.startLiveBeatRepeat(beats, effBpm, tension);

        if (liveRepeatStarted) {
          // Real song PCM slice is looping cleanly — mute YouTube temporarily so there is zero double audio
          setRollDuck(0);

          const safeWindowSec = Math.max(1.2, (60 / Math.max(60, effBpm)) * 2);
          const anchorInterval = window.setInterval(() => {
            const cur = deckId === 'A' ? deckARef.current : deckBRef.current;
            if (!cur.loop.active || !cur.isPlaying) return;
            const yt = player.getTime();
            const t = yt && yt.currentTime > 0 ? yt.currentTime : cur.currentTime;
            if (t >= cur.loop.startSec + safeWindowSec) {
              player.seekTo(cur.loop.startSec);
              setter((prev) => ({ ...prev, currentTime: cur.loop.startSec }));
            }
          }, 120);

          cleanups.push(() => {
            window.clearInterval(anchorInterval);
            djAudioFx.stopLiveBeatRepeat();
            setRollDuck(1);
          });
        } else {
          const stepMs = Math.max(42, Math.round((60_000 / Math.max(60, effBpm)) * beats));
          const halfMs = Math.max(18, Math.round(stepMs * (beats <= 0.125 ? 0.48 : 0.56)));
          const offGate = beats <= 0.125 ? 0.16 : 0.25;
          let stepIdx = 0;
          let offTimer: number | null = null;

          const fireRollHit = () => {
            djAudioFx.playBeatRollPulse(beats, deckId, stepIdx);
            stepIdx += 1;
            setRollDuck(1);
            if (offTimer !== null) window.clearTimeout(offTimer);
            offTimer = window.setTimeout(() => {
              setRollDuck(offGate);
            }, halfMs);
          };

          fireRollHit();
          const rollInterval = window.setInterval(fireRollHit, stepMs);

          // Safe YouTube anchor window (~2 beats) so video stays locked on the looped phrase
          const safeWindowSec = Math.max(1.0, (60 / Math.max(60, effBpm)) * 2);
          const anchorInterval = window.setInterval(() => {
            const cur = deckId === 'A' ? deckARef.current : deckBRef.current;
            if (!cur.loop.active || !cur.isPlaying) return;
            const yt = player.getTime();
            const t = yt && yt.currentTime > 0 ? yt.currentTime : cur.currentTime;
            if (t >= cur.loop.startSec + safeWindowSec) {
              player.seekTo(cur.loop.startSec);
              setter((prev) => ({ ...prev, currentTime: cur.loop.startSec }));
            }
          }, 120);

          cleanups.push(() => {
            window.clearInterval(rollInterval);
            window.clearInterval(anchorInterval);
            if (offTimer !== null) window.clearTimeout(offTimer);
            setRollDuck(1);
          });
        }
      } else {
        // Tight standard loop check (2..32 beats) at 60ms resolution for crisp downbeat re-entry
        const tightInterval = window.setInterval(() => {
          const cur = deckId === 'A' ? deckARef.current : deckBRef.current;
          if (!cur.loop.active || !cur.isPlaying) return;
          const yt = player.getTime();
          const t = yt && yt.currentTime > 0 ? yt.currentTime : cur.currentTime;
          if (cur.loop.endSec > cur.loop.startSec && t >= cur.loop.endSec - 0.08) {
            player.seekTo(cur.loop.startSec);
            setter((prev) => ({ ...prev, currentTime: cur.loop.startSec }));
          }
        }, 60);

        cleanups.push(() => {
          window.clearInterval(tightInterval);
        });
      }
    };

    if (loopAActive) setupDeckLoop('A');
    if (loopBActive) setupDeckLoop('B');

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [
    deckA.loop.active,
    deckA.loop.beats,
    deckA.loop.startSec,
    deckA.loop.endSec,
    deckA.isPlaying,
    deckA.playbackRate,
    deckB.loop.active,
    deckB.loop.beats,
    deckB.loop.startSec,
    deckB.loop.endSec,
    deckB.isPlaying,
    deckB.playbackRate,
  ]);

  // Keyboard shortcuts for fast ergonomic DJ control
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        togglePlayDeck('A');
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        togglePlayDeck('B');
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        runSmoothCrossfade(crossfaderRef.current < 0.5 ? 'B' : 'A');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCrossfader((v) => clamp(v - 0.08, 0, 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCrossfader((v) => clamp(v + 0.08, 0, 1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayDeck, runSmoothCrossfade]);

  // Smooth section navigation from top bar & workspace dock
  const handleSelectSection = useCallback((section: ActiveSection) => {
    setActiveSection(section);
    setWorkspaceMode('dj');
    if (section === 'biblioteca') {
      setActiveDockTab('musica');
      window.setTimeout(() => {
        document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } else if (section === 'karaoke') {
      setActiveDockTab('karaoke');
      window.setTimeout(() => {
        document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } else if (section === 'automix') {
      setActiveDockTab('automix');
      window.setTimeout(() => {
        document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const effectiveBpmA = deckA.track
    ? computeEffectiveBpm(deckA.track.bpm, deckA.playbackRate)
    : 120;
  const effectiveBpmB = deckB.track
    ? computeEffectiveBpm(deckB.track.bpm, deckB.playbackRate)
    : 120;

  const activeDeckForMix: DeckId = crossfader < 0.5 ? 'A' : 'B';
  const activeDeckState = activeDeckForMix === 'A' ? deckA : deckB;
  const activeEffectiveBpm = activeDeckForMix === 'A' ? effectiveBpmA : effectiveBpmB;

  const activeAutoMixPool = useMemo(() => {
    if (autoMix.source === 'rockola') {
      return rockolaSimilarPool.length > 0 ? rockolaSimilarPool : stylePool;
    }
    if (autoMix.source === 'custom_radio') {
      return customRadioPool;
    }
    if (autoMix.source === 'bpm_range' && customRadioPool.length > 0) {
      const unique = new Map<string, Track>();
      for (const t of [...customRadioPool, ...stylePool]) {
        if (!unique.has(t.videoId)) unique.set(t.videoId, t);
      }
      return Array.from(unique.values());
    }
    return stylePool;
  }, [autoMix.source, customRadioPool, stylePool, rockolaSimilarPool]);

  const activeAutoMixDisplayTracks = useMemo(() => {
    if (autoMix.source === 'rockola') {
      const unique = new Map<string, Track>();
      for (const entry of audienceState.rockolaQueue) {
        if (!unique.has(entry.track.videoId)) unique.set(entry.track.videoId, entry.track);
      }
      for (const t of rockolaSimilarPool) {
        if (!unique.has(t.videoId)) unique.set(t.videoId, t);
      }
      return Array.from(unique.values());
    }
    if (autoMix.source === 'playlist') return queue;
    if (autoMix.source === 'custom_radio') return customRadioPool;
    if (autoMix.source === 'bpm_range') {
      const unique = new Map<string, Track>();
      for (const t of [...customRadioPool, ...stylePool]) {
        if (
          !unique.has(t.videoId) &&
          t.bpm >= autoMix.bpmMin - 4 &&
          t.bpm <= autoMix.bpmMax + 4
        ) {
          unique.set(t.videoId, t);
        }
      }
      return unique.size > 0 ? Array.from(unique.values()) : customRadioPool;
    }
    return stylePool.filter((t) => t.style === autoMix.style);
  }, [
    autoMix.source,
    autoMix.style,
    autoMix.bpmMin,
    autoMix.bpmMax,
    queue,
    customRadioPool,
    stylePool,
    audienceState.rockolaQueue,
    rockolaSimilarPool,
  ]);

  const activeAutoMixLabel = useMemo(() => {
    if (autoMix.source === 'rockola') {
      return audienceState.rockolaQueue.length > 0
        ? `Rockola Público (${audienceState.rockolaQueue.length} en orden + similares)`
        : 'Rockola Público (Similares por estilo y BPM)';
    }
    if (autoMix.source === 'custom_radio') {
      return autoMix.customRadioSeed
        ? `AutoLista "${autoMix.customRadioSeed}"`
        : 'AutoLista Libre';
    }
    if (autoMix.source === 'bpm_range') {
      return `Ritmo ${autoMix.bpmMin}–${autoMix.bpmMax} BPM`;
    }
    if (autoMix.source === 'style') {
      return `Estilo ${autoMix.style}`;
    }
    return autoMix.playlistTitle ? `Mi Cola: ${autoMix.playlistTitle}` : 'Mi Cola manual';
  }, [
    autoMix.source,
    autoMix.customRadioSeed,
    autoMix.bpmMin,
    autoMix.bpmMax,
    autoMix.style,
    autoMix.playlistTitle,
    audienceState.rockolaQueue.length,
  ]);

  const unplayedInStyleCount = useMemo(() => {
    if (autoMix.source === 'rockola') {
      return (
        audienceState.rockolaQueue.length +
        countUnplayedTracksInStyle({
          stylePool: activeAutoMixPool,
          activeVideoIds: [deckA.track?.videoId, deckB.track?.videoId].filter(
            (x): x is string => Boolean(x),
          ),
          sessionPlayedIds,
        })
      );
    }
    return countUnplayedTracksInStyle({
      stylePool: autoMix.source === 'playlist' ? queue : activeAutoMixPool,
      preferredStyle: autoMix.source === 'style' ? autoMix.style : undefined,
      bpmRange: autoMix.source === 'bpm_range' ? [autoMix.bpmMin, autoMix.bpmMax] : undefined,
      activeVideoIds: [deckA.track?.videoId, deckB.track?.videoId].filter(
        (x): x is string => Boolean(x),
      ),
      sessionPlayedIds,
    });
  }, [
    autoMix.source,
    autoMix.style,
    autoMix.bpmMin,
    autoMix.bpmMax,
    queue,
    activeAutoMixPool,
    sessionPlayedIds,
    deckA.track,
    deckB.track,
    audienceState.rockolaQueue.length,
  ]);

  // Refresh similar Rockola recommendations whenever the audience submits new tracks or Rockola mode opens
  useEffect(() => {
    if (audienceState.rockolaHistory.length > 0 || autoMix.source === 'rockola') {
      void fetchRockolaSimilarTracks(false);
    }
  }, [audienceState.rockolaHistory.length, autoMix.source, fetchRockolaSimilarTracks]);

  // Auto-replenish fresh YouTube single-song pages during long events when unplayed tracks get low
  useEffect(() => {
    if (!autoMix.enabled || unplayedInStyleCount > 3) return;
    if (autoMix.source === 'rockola') {
      if (rockolaSimilarPageRef.current < 4) {
        void fetchRockolaSimilarTracks(true);
      }
    } else if (autoMix.source === 'style') {
      const currentPage = stylePageMapRef.current[autoMix.style] ?? 0;
      if (currentPage < 4) {
        void fetchStyleTracks(autoMix.style, true);
      }
    } else if (autoMix.source === 'custom_radio' && autoMix.customRadioSeed) {
      if (customRadioPageRef.current < 4) {
        void fetchCustomRadioTracks({
          mode: autoMix.customRadioMode,
          seed: autoMix.customRadioSeed,
          append: true,
        });
      }
    } else if (autoMix.source === 'bpm_range') {
      if (customRadioPageRef.current < 4) {
        void fetchCustomRadioTracks({
          mode: 'bpm',
          bpmMin: autoMix.bpmMin,
          bpmMax: autoMix.bpmMax,
          append: true,
        });
      }
    }
  }, [
    autoMix.enabled,
    autoMix.source,
    autoMix.style,
    autoMix.customRadioSeed,
    autoMix.customRadioMode,
    autoMix.bpmMin,
    autoMix.bpmMax,
    unplayedInStyleCount,
    fetchStyleTracks,
    fetchCustomRadioTracks,
    fetchRockolaSimilarTracks,
  ]);

  const nextAutoMixPreview = useMemo(() => {
    if (autoMix.source === 'custom_radio' && customRadioPool.length === 0) {
      return null;
    }
    // If already pre-cued onto the standby deck, show the exact pre-cued track
    if (preCuedInfo) {
      const standbyTrack = preCuedInfo.deck === 'A' ? deckA.track : deckB.track;
      if (standbyTrack && standbyTrack.videoId === preCuedInfo.videoId) {
        return standbyTrack;
      }
    }
    const activeIds = [deckA.track?.videoId, deckB.track?.videoId].filter(
      (x): x is string => Boolean(x),
    );
    if (autoMix.source === 'rockola') {
      return pickNextRockolaTrack({
        rockolaQueue: audienceState.rockolaQueue,
        rockolaHistory: audienceState.rockolaHistory,
        similarPool: rockolaSimilarPool.length > 0 ? rockolaSimilarPool : stylePool,
        activeVideoIds: activeIds,
        sessionPlayedIds,
        currentBpm: activeEffectiveBpm,
        currentStyle: activeDeckState.track?.style,
        currentCamelotKey: activeDeckState.track?.camelotKey,
        currentArtist: activeDeckState.track?.artist,
        energyCurve: autoMix.energyCurve,
        noRepeatSession: autoMix.noRepeatSession,
      }).nextTrack;
    }
    return pickNextAutoMixTrack({
      queue: autoMix.source === 'playlist' ? queue : [],
      stylePool: activeAutoMixPool,
      activeVideoIds: activeIds,
      recentVideoIds: sessionPlayedIds,
      preferredStyle: autoMix.source === 'style' ? autoMix.style : undefined,
      bpmRange: autoMix.source === 'bpm_range' ? [autoMix.bpmMin, autoMix.bpmMax] : undefined,
      allowSameArtist: autoMix.source === 'custom_radio' && autoMix.customRadioMode === 'artist',
      currentBpm: activeEffectiveBpm,
      currentCamelotKey: activeDeckState.track?.camelotKey,
      currentArtist: activeDeckState.track?.artist,
      energyCurve: autoMix.energyCurve,
      smartBpmOrder: autoMix.smartBpmOrder,
      noRepeatSession: autoMix.noRepeatSession,
    }).nextTrack;
  }, [
    preCuedInfo,
    deckA.track,
    deckB.track,
    autoMix.source,
    autoMix.style,
    autoMix.bpmMin,
    autoMix.bpmMax,
    autoMix.customRadioMode,
    autoMix.energyCurve,
    autoMix.smartBpmOrder,
    autoMix.noRepeatSession,
    queue,
    activeAutoMixPool,
    sessionPlayedIds,
    activeEffectiveBpm,
    audienceState.rockolaQueue,
    audienceState.rockolaHistory,
    rockolaSimilarPool,
    stylePool,
    customRadioPool.length,
    activeDeckState.track?.camelotKey,
    activeDeckState.track?.artist,
  ]);

  const autoMixLiveStatus: AutoMixLiveStatus = useMemo(() => {
    const effectiveTriggerSec = computeSafeMixTriggerSec({
      duration: activeDeckState.duration,
      triggerBeforeEndSec: autoMix.triggerBeforeEndSec,
      transitionSeconds: autoMix.transitionSeconds,
      avoidEndScreens: autoMix.avoidEndScreens,
    });

    if (isAutoTransitioning) {
      const pct = Math.round(transitionProgress * 100);
      const features: string[] = [];
      if (autoMix.autoBassSwap) features.push('Bass-Swap');
      if (autoMix.autoBpmSync) features.push('Sync BPM');
      return {
        phase: 'mixing',
        secondsUntilMix: 0,
        effectiveTriggerSec,
        preCuedVideoId: null,
        preCuedDeck: null,
        transitionProgress,
        stepLabel: `Mezclando${features.length ? ` · ${features.join(' + ')}` : ''} (${pct}%)`,
      };
    }

    if (isTempoGliding) {
      return {
        phase: 'tempo_glide',
        secondsUntilMix: null,
        effectiveTriggerSec,
        preCuedVideoId: null,
        preCuedDeck: null,
        transitionProgress: 0,
        stepLabel: 'Ajustando tempo suavemente a 100%',
      };
    }

    if (!autoMix.enabled) {
      return {
        phase: 'idle',
        secondsUntilMix: null,
        effectiveTriggerSec,
        preCuedVideoId: null,
        preCuedDeck: null,
        transitionProgress: 0,
        stepLabel: autoMix.avoidEndScreens
          ? `Listo · Corte seguro antes de videos finales (${effectiveTriggerSec}s)`
          : `Listo · Mezcla al faltar ${effectiveTriggerSec}s`,
      };
    }

    const remaining = Math.max(0, activeDeckState.duration - activeDeckState.currentTime);
    const secondsUntilMix = activeDeckState.isPlaying
      ? Math.max(0, Math.ceil(remaining - effectiveTriggerSec))
      : null;

    const activeKey = `${activeDeckForMix}:${activeDeckState.track?.videoId ?? ''}`;
    if (preCuedInfo && preCuedInfo.forActiveKey === activeKey) {
      return {
        phase: 'precued',
        secondsUntilMix,
        effectiveTriggerSec,
        preCuedVideoId: preCuedInfo.videoId,
        preCuedDeck: preCuedInfo.deck,
        transitionProgress: 0,
        stepLabel: `Siguiente pre-cargada en Plato ${preCuedInfo.deck}`,
      };
    }

    return {
      phase: 'watching',
      secondsUntilMix,
      effectiveTriggerSec,
      preCuedVideoId: null,
      preCuedDeck: null,
      transitionProgress: 0,
      stepLabel: autoMix.avoidEndScreens
        ? 'Protegiendo contra pantallas finales'
        : 'Monitoreando mezcla automática',
    };
  }, [
    activeDeckState.duration,
    activeDeckState.currentTime,
    activeDeckState.isPlaying,
    activeDeckState.track?.videoId,
    activeDeckForMix,
    autoMix.enabled,
    autoMix.triggerBeforeEndSec,
    autoMix.transitionSeconds,
    autoMix.avoidEndScreens,
    autoMix.autoBassSwap,
    autoMix.autoBpmSync,
    isAutoTransitioning,
    transitionProgress,
    isTempoGliding,
    preCuedInfo,
  ]);

  const hideEndScreenA = isInEndScreenDangerZone(
    deckA.currentTime,
    deckA.duration,
    autoMix.avoidEndScreens,
  );
  const hideEndScreenB = isInEndScreenDangerZone(
    deckB.currentTime,
    deckB.duration,
    autoMix.avoidEndScreens,
  );

  const autoMixStageLabel = useMemo(() => {
    if (isAutoTransitioning) {
      return autoMix.autoBassSwap
        ? `Mezclando · Bass-Swap ${Math.round(transitionProgress * 100)}%`
        : `Mezclando ${Math.round(transitionProgress * 100)}%`;
    }
    if (
      autoMix.enabled &&
      autoMixLiveStatus.secondsUntilMix !== null &&
      autoMixLiveStatus.secondsUntilMix <= 15
    ) {
      return `AutoMix en ${formatTimecode(autoMixLiveStatus.secondsUntilMix)}`;
    }
    return null;
  }, [
    isAutoTransitioning,
    autoMix.autoBassSwap,
    autoMix.enabled,
    transitionProgress,
    autoMixLiveStatus.secondsUntilMix,
  ]);

  // Always respect user's manual video transition choice (disables auto-rotation when picked)
  const handleChangeTransitionMode = useCallback((mode: VideoTransitionMode) => {
    setTransitionMode(mode);
    setAutoMix((prev) => (prev.autoRotateVideoMode ? { ...prev, autoRotateVideoMode: false } : prev));
  }, []);

  const handleSelectAutoMixPreset = useCallback((presetId: AutoMixPresetId) => {
    // Presets update timing/curve assistants without hijacking the user's chosen video transition
    setAutoMix((prev) => applyAutoMixPreset(prev, presetId));
  }, []);

  const handleChangeEnergyCurve = useCallback((energyCurve: EnergyCurveMode) => {
    setAutoMix((prev) => ({ ...prev, energyCurve }));
  }, []);

  const handleToggleAutoMixOption = useCallback((key: AutoMixBooleanKey) => {
    setAutoMix((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleResetSessionHistory = useCallback(() => {
    const activeIds = [
      deckARef.current.track?.videoId,
      deckBRef.current.track?.videoId,
    ].filter((x): x is string => Boolean(x));
    setSessionPlayedIds(activeIds);
    stylePageMapRef.current = {};
  }, []);

  const handleReplayOverlay = useCallback(() => {
    const track = dominantDeck === 'A' ? deckA.track : deckB.track;
    if (track) {
      announceTrackOverlay(track, dominantDeck);
    } else {
      setOverlay(createOverlayState());
    }
  }, [dominantDeck, deckA.track, deckB.track, announceTrackOverlay]);

  // Trigger instant Zero-GPU DJ performance FX (audio + deck + video)
  const handleTriggerFx = useCallback(
    (fx: DjEffectId) => {
      clearScheduledFx();
      setActiveFx(fx);

      const targetDeck: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeDeckState = targetDeck === 'A' ? deckARef.current : deckBRef.current;
      const activePlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
      const activeSetter = targetDeck === 'A' ? setDeckA : setDeckB;
      const setPulse = targetDeck === 'A' ? setExternalScratchPulseA : setExternalScratchPulseB;
      const activeBpm = activeDeckState.track
        ? computeEffectiveBpm(activeDeckState.track.bpm, activeDeckState.playbackRate)
        : 122;

      if (fx === 'super_scratch') {
        const steps = computeAutoScratchPattern(activeBpm);
        steps.forEach((step, idx) => {
          const timerId = window.setTimeout(() => {
            const kin = computeScratchKinematics(step.angleDeltaDeg, Math.max(24, step.durationMs * 0.6));
            djAudioFx.triggerVinylScratchGrain(kin, targetDeck);
            setPulse({ angleDeltaDeg: step.angleDeltaDeg, seq: Date.now() + idx });
            setFxPulsePhase(step.direction === 'forward' ? 0.85 : 0.15);
          }, step.delayMs);
          fxTimersRef.current.push(timerId);
        });
        const totalMs = steps[steps.length - 1].delayMs + steps[steps.length - 1].durationMs + 220;
        fxTimersRef.current.push(
          window.setTimeout(() => {
            setActiveFx(null);
            setFxPulsePhase(0);
          }, totalMs),
        );
      } else if (fx === 'riser_drop') {
        djAudioFx.playRiserAndDrop(2.4);
        let stepCount = 0;
        fxPulseIntervalRef.current = window.setInterval(() => {
          stepCount += 1;
          setFxPulsePhase(Math.min(1, stepCount / 16));
        }, 120);
        fxTimersRef.current.push(
          window.setTimeout(() => {
            clearScheduledFx();
            setActiveFx(null);
            setFxPulsePhase(0);
          }, 2500),
        );
      } else if (fx === 'brake') {
        // Freno de Vinilo con parada de motor realista + PAUSA AUTOMÁTICA al finalizar
        const usedRealAudio = djAudioFx.playVinylBrake(1.15);
        const prevRate = activeDeckState.playbackRate;
        setFxPulsePhase(0.2);

        if (usedRealAudio) {
          setFxDuck(0);
        } else {
          setFxDuck(0.82);
        }

        // Progressive turntable motor power-down curve
        const brakeSteps: Array<{ ms: number; rate: number; duck: number; angle: number; phase: number }> = [
          { ms: 0, rate: 0.75, duck: usedRealAudio ? 0 : 0.78, angle: 34, phase: 0.25 },
          { ms: 260, rate: 0.5, duck: usedRealAudio ? 0 : 0.56, angle: 22, phase: 0.5 },
          { ms: 560, rate: 0.25, duck: usedRealAudio ? 0 : 0.3, angle: 12, phase: 0.78 },
          { ms: 880, rate: 0.25, duck: 0.08, angle: 5, phase: 0.95 },
        ];

        brakeSteps.forEach((st, idx) => {
          fxTimersRef.current.push(
            window.setTimeout(() => {
              activePlayer.setPlaybackRate(st.rate);
              setFxDuck(st.duck);
              setFxPulsePhase(st.phase);
              setPulse({ angleDeltaDeg: st.angle, seq: Date.now() + idx });
            }, st.ms),
          );
        });

        // At motor stop (~1150ms): automatically PAUSE the active deck and restore normal speed for next Play!
        fxTimersRef.current.push(
          window.setTimeout(() => {
            activePlayer.pause();
            activePlayer.setPlaybackRate(prevRate);
            activeSetter((prev) => ({
              ...prev,
              isPlaying: false,
              playbackRate: prevRate,
            }));
            setFxDuck(1);
            setActiveFx(null);
            setFxPulsePhase(0);
          }, 1150),
        );
      } else if (fx === 'backspin') {
        const usedReal = djAudioFx.playBackspin(1.05);
        setFxDuck(usedReal ? 0 : 0.14);
        const whipAngles = [-115, -98, -82, -62, -44, -26];
        whipAngles.forEach((ang, idx) => {
          fxTimersRef.current.push(
            window.setTimeout(() => {
              setPulse({ angleDeltaDeg: ang, seq: Date.now() + idx });
              setFxPulsePhase(1 - idx / whipAngles.length);
            }, idx * 145),
          );
        });
        fxTimersRef.current.push(
          window.setTimeout(() => {
            handleNudge(targetDeck, -3.5);
            setFxDuck(1);
            setActiveFx(null);
            setFxPulsePhase(0);
          }, 1060),
        );
      } else if (fx === 'echo_freeze') {
        const usedReal = djAudioFx.playEchoFreeze(activeBpm);
        setFxDuck(usedReal ? 0.08 : 0.26);
        setFxPulsePhase(1);
        fxTimersRef.current.push(
          window.setTimeout(() => {
            setFxPulsePhase(0.5);
          }, 680),
        );
        fxTimersRef.current.push(
          window.setTimeout(() => {
            setFxDuck(1);
            setActiveFx(null);
            setFxPulsePhase(0);
          }, 1550),
        );
      } else if (fx === 'bass_drop') {
        djAudioFx.playSubBassDrop();
        setFxPulsePhase(1);
        let stepCount = 0;
        fxPulseIntervalRef.current = window.setInterval(() => {
          stepCount += 1;
          setFxPulsePhase(Math.max(0, 1 - stepCount / 10));
        }, 105);
        fxTimersRef.current.push(
          window.setTimeout(() => {
            clearScheduledFx();
            setActiveFx(null);
            setFxPulsePhase(0);
          }, 1120),
        );
      } else if (fx === 'siren') {
        djAudioFx.playDjSiren();
        fxTimersRef.current.push(
          window.setTimeout(() => {
            setActiveFx(null);
          }, 1250),
        );
      } else if (fx === 'strobe_echo') {
        djAudioFx.playStrobePulse(activeBpm);
        const beatStepMs = Math.round(60_000 / Math.max(80, Math.min(170, activeBpm)) / 2);
        let flip = true;
        setFxPulsePhase(1);
        fxPulseIntervalRef.current = window.setInterval(() => {
          flip = !flip;
          setFxPulsePhase(flip ? 1 : 0);
        }, beatStepMs);
        fxTimersRef.current.push(
          window.setTimeout(() => {
            clearScheduledFx();
            setActiveFx(null);
            setFxPulsePhase(0);
          }, beatStepMs * 6 + 120),
        );
      }
    },
    [clearScheduledFx, handleNudge],
  );

  const handleHoldFxStart = useCallback(
    (fx: DjEffectId) => {
      clearScheduledFx();
      const targetDeck: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeDeckState = targetDeck === 'A' ? deckARef.current : deckBRef.current;
      const activePlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
      const activeSetter = targetDeck === 'A' ? setDeckA : setDeckB;
      const activeBpm = activeDeckState.track
        ? computeEffectiveBpm(activeDeckState.track.bpm, activeDeckState.playbackRate)
        : 122;

      if (fx === 'space_filter') {
        setActiveFx('space_filter');
        djAudioFx.startSpaceFilter();
      } else if (fx === 'trance_gate') {
        setActiveFx('trance_gate');
        const stepMs = Math.max(60, Math.round(60_000 / Math.max(70, Math.min(180, activeBpm)) / 4));
        let idx = 0;
        const tickGate = () => {
          const open = idx % 2 === 0;
          setFxDuck(open ? 1 : 0.1);
          setFxPulsePhase(open ? 1 : 0);
          if (open) {
            djAudioFx.playTranceGateClick(idx, 0.72);
          }
          idx += 1;
        };
        tickGate();
        fxPulseIntervalRef.current = window.setInterval(tickGate, stepMs);
      } else if (fx === 'wash_out') {
        setActiveFx('wash_out');
        djAudioFx.startWashOut();
        setFxDuck(0.52);
        let ramp = 0;
        fxPulseIntervalRef.current = window.setInterval(() => {
          ramp = Math.min(1, ramp + 0.08);
          setFxPulsePhase(ramp);
        }, 120);
      } else if (fx === 'halftime') {
        setActiveFx('halftime');
        holdRateRestoreRef.current = {
          deck: targetDeck,
          prevRate: activeDeckState.playbackRate,
        };
        activePlayer.setPlaybackRate(0.5);
        activeSetter((prev) => ({ ...prev, playbackRate: 0.5 }));
      }
    },
    [clearScheduledFx],
  );

  const handleHoldFxEnd = useCallback(
    (fx: DjEffectId) => {
      if (fx === 'space_filter') {
        djAudioFx.stopSpaceFilter();
        setActiveFx((prev) => (prev === 'space_filter' ? null : prev));
      } else if (fx === 'trance_gate' || fx === 'wash_out' || fx === 'halftime') {
        clearScheduledFx();
        setFxPulsePhase(0);
        setActiveFx((prev) => (prev === fx ? null : prev));
      }
    },
    [clearScheduledFx],
  );

  const stopXyLiveHelpers = useCallback(() => {
    if (xyIntervalRef.current !== null) {
      window.clearInterval(xyIntervalRef.current);
      xyIntervalRef.current = null;
    }
    xyLastDivRef.current = null;
    djAudioFx.stopLiveBeatRepeat();
    if (xyPrevRateRef.current) {
      const { deck, prevRate } = xyPrevRateRef.current;
      xyPrevRateRef.current = null;
      const p = deck === 'A' ? playerARef.current : playerBRef.current;
      const s = deck === 'A' ? setDeckA : setDeckB;
      p.setPlaybackRate(prevRate);
      s((prev) => ({ ...prev, playbackRate: prevRate }));
    }
    setFxDuck(1);
  }, []);

  const handleChangeXyPadMode = useCallback(
    (nextMode: XyPadMode) => {
      stopXyLiveHelpers();
      djAudioFx.stopXyPad();
      setXyPadMode(nextMode);
      setXyPad((prev) => ({ ...prev, active: false, mode: nextMode }));
    },
    [stopXyLiveHelpers],
  );

  const handleXyPadChange = useCallback(
    (next: XyPadState) => {
      const mode: XyPadMode = next.mode ?? xyPadMode;
      const normalized: XyPadState = { ...next, mode };
      setXyPad(normalized);
      djAudioFx.updateXyPad(normalized.x, normalized.y, normalized.active, mode);

      const targetDeck: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
      const activeDeckState = targetDeck === 'A' ? deckARef.current : deckBRef.current;
      const activePlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
      const activeSetter = targetDeck === 'A' ? setDeckA : setDeckB;
      const activeBpm = activeDeckState.track
        ? computeEffectiveBpm(activeDeckState.track.bpm, activeDeckState.playbackRate)
        : 122;

      if (!normalized.active) {
        stopXyLiveHelpers();
        return;
      }

      if (mode === 'beat_repeat') {
        const div: LoopBeats =
          normalized.x < 0.2
            ? 1
            : normalized.x < 0.4
              ? 0.5
              : normalized.x < 0.6
                ? 0.25
                : normalized.x < 0.8
                  ? 0.125
                  : 0.0625;

        if (xyLastDivRef.current !== div || xyIntervalRef.current === null) {
          xyLastDivRef.current = div;
          const liveOk = djAudioFx.startLiveBeatRepeat(div, activeBpm, normalized.y * 0.7);
          if (liveOk) {
            if (xyIntervalRef.current !== null) {
              window.clearInterval(xyIntervalRef.current);
              xyIntervalRef.current = null;
            }
            setFxDuck(0);
          } else {
            if (xyIntervalRef.current !== null) {
              window.clearInterval(xyIntervalRef.current);
            }
            const stepMs = Math.max(48, Math.round((60_000 / Math.max(60, activeBpm)) * div));
            let sIdx = 0;
            const pulse = () => {
              djAudioFx.playBeatRollPulse(div, targetDeck, sIdx);
              setFxDuck(sIdx % 2 === 0 ? 1 : 0.22);
              sIdx += 1;
            };
            pulse();
            xyIntervalRef.current = window.setInterval(pulse, stepMs);
          }
        }
      } else if (mode === 'trance_gate') {
        const gateDiv = normalized.x < 0.33 ? 1 : normalized.x < 0.66 ? 2 : 4;
        if (xyLastDivRef.current !== gateDiv || xyIntervalRef.current === null) {
          xyLastDivRef.current = gateDiv;
          if (xyIntervalRef.current !== null) {
            window.clearInterval(xyIntervalRef.current);
          }
          const stepMs = Math.max(55, Math.round(60_000 / Math.max(70, Math.min(180, activeBpm)) / gateDiv));
          let idx = 0;
          const depth = Math.max(0.08, 1 - normalized.y * 0.9);
          const tick = () => {
            const open = idx % 2 === 0;
            setFxDuck(open ? 1 : depth);
            if (open) djAudioFx.playTranceGateClick(idx, normalized.y);
            idx += 1;
          };
          tick();
          xyIntervalRef.current = window.setInterval(tick, stepMs);
        }
      } else if (mode === 'dub_pitch') {
        if (!xyPrevRateRef.current) {
          xyPrevRateRef.current = {
            deck: targetDeck,
            prevRate: activeDeckState.playbackRate,
          };
        }
        const bend = Math.round((0.85 + normalized.x * 0.3) * 100) / 100;
        activePlayer.setPlaybackRate(bend);
        activeSetter((prev) => ({ ...prev, playbackRate: bend }));
      }
    },
    [xyPadMode, stopXyLiveHelpers],
  );

  const handleChangeScratchWaxPreset = useCallback((preset: ScratchWaxPreset) => {
    setScratchWaxPreset(preset);
    djAudioFx.setScratchWaxPreset(preset);
    // Pequeño golpe de muestra al cambiar de vinilo para escuchar el sonido al instante
    const previewKin = computeScratchKinematics(42, 34);
    djAudioFx.triggerVinylScratchGrain(previewKin, crossfaderRef.current < 0.5 ? 'A' : 'B');
  }, []);

  const videoFx = useMemo(
    () =>
      computeVideoFxStyles({
        activeFx,
        xyPad,
        scratchIntensity: scratchState.active ? scratchState.intensity : 0,
        scratchDirection: scratchState.active ? scratchState.direction : 'idle',
        fxPulsePhase,
      }),
    [activeFx, xyPad, scratchState.active, scratchState.intensity, scratchState.direction, fxPulsePhase],
  );

  // Reset per-track Karaoke sync offset whenever the active on-air song changes
  const activeKaraokeTrackKey = `${activeDeckForMix}:${activeDeckState.track?.videoId ?? ''}`;
  useEffect(() => {
    setKaraokeSyncOffset(0);
  }, [activeKaraokeTrackKey]);

  const handleSearchKaraokeVersion = useCallback(() => {
    const track = crossfaderRef.current < 0.5 ? deckARef.current.track : deckBRef.current.track;
    if (!track) return;
    setActiveDockTab('musica');
    onlyLyricsFilterRef.current = true;
    setOnlyLyricsFilter(true);
    void handleSearchYouTube(buildKaraokeSearchQuery(track.title, track.artist), true);
    window.setTimeout(() => {
      document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  }, [handleSearchYouTube]);

  // Singer Queue handlers & automatic stage announcements
  const availableTracksForSingers = useMemo(() => {
    const merged: Track[] = [];
    const seen = new Set<string>();
    const addUnique = (t: Track | null | undefined) => {
      if (!t || seen.has(t.videoId)) return;
      seen.add(t.videoId);
      merged.push(t);
    };
    addUnique(selectedSingerDraftTrack);
    searchResults.forEach(addUnique);
    addUnique(deckA.track);
    addUnique(deckB.track);
    startupSession.catalogOrder.forEach(addUnique);
    return merged;
  }, [selectedSingerDraftTrack, searchResults, deckA.track, deckB.track, startupSession.catalogOrder]);

  const handleAddSinger = useCallback((singerName: string, track: Track) => {
    setSingerQueue((prev) => enqueueSinger(prev, singerName, track));
  }, []);

  const handleRemoveSinger = useCallback((id: string) => {
    setSingerQueue((prev) => removeSinger(prev, id));
  }, []);

  const handleMoveSinger = useCallback((id: string, direction: 'up' | 'down') => {
    setSingerQueue((prev) => moveSinger(prev, id, direction));
  }, []);

  const handleToggleApplause = useCallback(() => {
    setApplauseEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mixtube_applause_enabled_v1', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      if (next) {
        djAudioFx.unlockAndPreloadApplause();
      } else {
        djAudioFx.stopCrowdApplause();
      }
      return next;
    });
  }, []);

  const handleTriggerManualApplause = useCallback(() => {
    djAudioFx.unlockAndPreloadApplause();
    djAudioFx.playCrowdApplause('intro');
  }, []);

  const startPendingSingerNow = useCallback(() => {
    if (singerCountdownTimerRef.current !== null) {
      window.clearTimeout(singerCountdownTimerRef.current);
      singerCountdownTimerRef.current = null;
    }
    const pending = pendingSingerLaunchRef.current;
    if (!pending) return;
    pendingSingerLaunchRef.current = null;

    const { entry, targetDeck } = pending;
    const otherDeck: DeckId = targetDeck === 'A' ? 'B' : 'A';
    const targetPlayer = targetDeck === 'A' ? playerARef.current : playerBRef.current;
    const otherPlayer = otherDeck === 'A' ? playerARef.current : playerBRef.current;
    const setTargetDeck = targetDeck === 'A' ? setDeckA : setDeckB;
    const setOtherDeck = otherDeck === 'A' ? setDeckA : setDeckB;

    setSingerQueue((prev) => updateSingerStatus(prev, entry.id, 'singing'));
    setSingerAnnouncement(createEmptySingerAnnouncement());

    if (entry.id.startsWith('aud-kar-')) {
      void syncAudienceConsoleAction({
        action: 'update_karaoke_status',
        requestId: entry.id.slice('aud-kar-'.length),
        status: 'singing' satisfies AudienceKaraokeStatus,
      });
    }

    // Ensure outgoing deck is silent and switch stage cleanly onto the cued singer deck
    otherPlayer.pause();
    setOtherDeck((d) => ({ ...d, isPlaying: false }));
    const targetCrossfader = targetDeck === 'A' ? 0 : 1;
    crossfaderRef.current = targetCrossfader;
    setCrossfader(targetCrossfader);

    targetPlayer.play();
    setTargetDeck((d) => ({ ...d, isPlaying: true }));
  }, [syncAudienceConsoleAction]);

  const handleLaunchSinger = useCallback(
    (entry: SingerQueueEntry) => {
      if (singerCountdownTimerRef.current !== null) {
        window.clearTimeout(singerCountdownTimerRef.current);
        singerCountdownTimerRef.current = null;
      }
      if (autoAdvanceSingerTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceSingerTimerRef.current);
        autoAdvanceSingerTimerRef.current = null;
      }
      pendingSingerLaunchRef.current = null;

      const targetDeck: DeckId = crossfaderRef.current < 0.5 ? 'B' : 'A';
      lastFarewellEntryIdRef.current = null;
      setKaraokeEnabled(true);

      if (autoAnnounceSingersRef.current) {
        // Pause both decks so the 5-second applause & mic handoff happen cleanly before the track starts
        playerARef.current.pause();
        playerBRef.current.pause();
        setDeckA((d) => ({ ...d, isPlaying: false }));
        setDeckB((d) => ({ ...d, isPlaying: false }));

        // Pre-cue singer's track silently at 0s so it buffers during the 5-second countdown
        loadTrackIntoDeck(targetDeck, entry.track, false, 0);
        setSingerQueue((prev) => updateSingerStatus(prev, entry.id, 'announcing'));
        setSingerAnnouncement(
          buildSingerAnnouncement(entry, targetDeck, Date.now(), DEFAULT_SINGER_ANNOUNCEMENT_MS),
        );
        if (applauseEnabledRef.current) {
          djAudioFx.unlockAndPreloadApplause();
          djAudioFx.playCrowdApplause('intro');
        }

        pendingSingerLaunchRef.current = { entry, targetDeck };
        singerCountdownTimerRef.current = window.setTimeout(() => {
          startPendingSingerNow();
        }, DEFAULT_SINGER_ANNOUNCEMENT_MS);
        return;
      }

      // Immediate launch when stage announcements are turned off
      setSingerQueue((prev) => updateSingerStatus(prev, entry.id, 'singing'));
      if (entry.id.startsWith('aud-kar-')) {
        void syncAudienceConsoleAction({
          action: 'update_karaoke_status',
          requestId: entry.id.slice('aud-kar-'.length),
          status: 'singing' satisfies AudienceKaraokeStatus,
        });
      }

      loadTrackIntoDeck(targetDeck, entry.track, true, 0);
      window.setTimeout(() => {
        runSmoothCrossfade(targetDeck, Math.min(4, autoMixRef.current.transitionSeconds), {
          useAutoDj: false,
        });
      }, 450);
    },
    [loadTrackIntoDeck, runSmoothCrossfade, startPendingSingerNow, syncAudienceConsoleAction],
  );

  handleLaunchSingerRef.current = handleLaunchSinger;

  useEffect(() => {
    return () => {
      if (singerCountdownTimerRef.current !== null) {
        window.clearTimeout(singerCountdownTimerRef.current);
      }
      if (autoAdvanceSingerTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceSingerTimerRef.current);
      }
    };
  }, []);

  const handleLaunchNextSinger = useCallback(() => {
    const next = getNextWaitingSinger(singerQueueRef.current);
    if (!next) return;
    handleLaunchSinger(next);
  }, [handleLaunchSinger]);

  // Automatic singer farewell ("¡Gracias, <Nombre>!") + seamless auto-advance to next waiting singer in Karaoke mode
  const triggerFarewellForSinger = useCallback(
    (
      entry: SingerQueueEntry,
      deck: DeckId,
      options?: { durationMs?: number; autoAdvanceNext?: boolean },
    ) => {
      if (lastFarewellEntryIdRef.current === entry.id) return;
      lastFarewellEntryIdRef.current = entry.id;
      const farewellMs = options?.durationMs ?? DEFAULT_SINGER_FAREWELL_MS;

      if (autoAdvanceSingerTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceSingerTimerRef.current);
        autoAdvanceSingerTimerRef.current = null;
      }

      setSingerAnnouncement(buildSingerFarewell(entry, deck, Date.now(), farewellMs));
      setSingerQueue((prev) => updateSingerStatus(prev, entry.id, 'done'));
      if (entry.id.startsWith('aud-kar-')) {
        void syncAudienceConsoleAction({
          action: 'update_karaoke_status',
          requestId: entry.id.slice('aud-kar-'.length),
          status: 'done' satisfies AudienceKaraokeStatus,
        });
      }
      if (applauseEnabledRef.current) {
        djAudioFx.playCrowdApplause('farewell');
      }

      if (options?.autoAdvanceNext) {
        autoAdvanceSingerTimerRef.current = window.setTimeout(() => {
          autoAdvanceSingerTimerRef.current = null;
          const stillKaraoke =
            karaokeEnabledRef.current || workspaceModeRef.current === 'karaoke_simple';
          if (!stillKaraoke) return;
          const next = getNextWaitingSinger(singerQueueRef.current);
          if (next) {
            handleLaunchSingerRef.current(next);
          }
        }, farewellMs);
      }
    },
    [syncAudienceConsoleAction],
  );

  handleSingerTrackEndedRef.current = (endedDeck: DeckId): boolean => {
    const endedTrack = endedDeck === 'A' ? deckARef.current.track : deckBRef.current.track;
    const isDominantDeck =
      getDominantDeck(
        crossfaderRef.current,
        deckARef.current.isPlaying,
        deckBRef.current.isPlaying,
      ) === endedDeck;
    const isKaraokeNow =
      karaokeEnabledRef.current || workspaceModeRef.current === 'karaoke_simple';

    const decision = decideKaraokeTrackEndAction({
      isKaraokeModeActive: isKaraokeNow,
      queue: singerQueueRef.current,
      endedTrackVideoId: endedTrack?.videoId,
      isDominantDeck,
    });

    if (decision.type === 'farewell_and_advance') {
      triggerFarewellForSinger(decision.finishedSinger, endedDeck, {
        durationMs: decision.farewellMs,
        autoAdvanceNext: true,
      });
      return true;
    }
    if (decision.type === 'farewell_only') {
      triggerFarewellForSinger(decision.finishedSinger, endedDeck, {
        durationMs: decision.farewellMs,
        autoAdvanceNext: false,
      });
      return true;
    }
    if (decision.type === 'advance_immediately') {
      handleLaunchSingerRef.current(decision.nextSinger);
      return true;
    }
    return false;
  };

  const handleDismissCurrentSinger = useCallback(() => {
    const singing = getCurrentlySingingEntry(singerQueueRef.current);
    if (!singing) return;
    const activeDeckId = getDominantDeck(
      crossfaderRef.current,
      deckARef.current.isPlaying,
      deckBRef.current.isPlaying,
    );
    // Pause active deck gently so the crowd applause can shine
    if (activeDeckId === 'A') {
      playerARef.current.pause();
      setDeckA((d) => ({ ...d, isPlaying: false }));
    } else {
      playerBRef.current.pause();
      setDeckB((d) => ({ ...d, isPlaying: false }));
    }
    const isKaraokeNow =
      karaokeEnabledRef.current || workspaceModeRef.current === 'karaoke_simple';
    const hasNextWaiting = isKaraokeNow && Boolean(getNextWaitingSinger(singerQueueRef.current));
    triggerFarewellForSinger(singing, activeDeckId, {
      durationMs: hasNextWaiting ? AUTO_ADVANCE_FAREWELL_MS : DEFAULT_SINGER_FAREWELL_MS,
      autoAdvanceNext: hasNextWaiting,
    });
  }, [triggerFarewellForSinger]);

  // Deferred Karaoke Activation: audience karaoke submissions stay waiting until Karaoke mode activates
  const isKaraokeModeActive = karaokeEnabled || workspaceMode === 'karaoke_simple';
  const prevKaraokeModeActiveRef = useRef<boolean>(false);

  useEffect(() => {
    const justEnteredKaraoke = isKaraokeModeActive && !prevKaraokeModeActiveRef.current;
    prevKaraokeModeActiveRef.current = isKaraokeModeActive;
    if (!isKaraokeModeActive) return;

    let syncedQueue = singerQueueRef.current;
    let newlyActivated = 0;
    if (audienceState.karaokeRequests.length > 0) {
      const synced = syncAudienceKaraokeIntoSingerQueue(
        singerQueueRef.current,
        audienceState.karaokeRequests,
        true,
      );
      if (synced.newlyActivatedCount > 0) {
        syncedQueue = synced.nextSingerQueue;
        newlyActivated = synced.newlyActivatedCount;
        setSingerQueue(synced.nextSingerQueue);
      }
    }

    // If Karaoke mode just activated (or new QR karaoke turns arrived) while completely idle,
    // automatically call the first waiting singer into the 5-second stage countdown
    const isStageIdle =
      !deckARef.current.isPlaying &&
      !deckBRef.current.isPlaying &&
      !isSingerTurnActive(syncedQueue) &&
      singerCountdownTimerRef.current === null &&
      autoAdvanceSingerTimerRef.current === null;

    if ((justEnteredKaraoke || newlyActivated > 0) && isStageIdle) {
      const nextWaiting = getNextWaitingSinger(syncedQueue);
      if (nextWaiting) {
        handleLaunchSingerRef.current(nextWaiting);
      }
    }
  }, [isKaraokeModeActive, audienceState.karaokeRequests]);

  // Immediate Rockola Cabina integration:
  // 1) If AutoMix is active on default 'style' when audience requests arrive, switch seamlessly to 'rockola'
  // 2) Pre-cue the #1 FIFO audience song immediately onto the standby deck so the DJ sees it ready in the Cabina
  // 3) If AutoMix Rockola is already ON and both decks are idle, start playing the incoming #1 request automatically
  useEffect(() => {
    if (audienceState.rockolaQueue.length === 0 || isKaraokeModeActive) return;

    if (autoMixRef.current.enabled && autoMixRef.current.source === 'style') {
      setAutoMix((prev) => (prev.source === 'style' ? { ...prev, source: 'rockola' } : prev));
    }

    const isAnyPlaying = deckARef.current.isPlaying || deckBRef.current.isPlaying;
    const withinLaunchGuard = Date.now() < rockolaLaunchGuardUntilRef.current;
    if (
      autoMixRef.current.enabled &&
      autoMixRef.current.source === 'rockola' &&
      !isAnyPlaying &&
      !withinLaunchGuard &&
      !isTransitioningRef.current
    ) {
      handlePlayRockolaNow(audienceState.rockolaQueue[0]);
      return;
    }

    const currentActive: DeckId = crossfaderRef.current < 0.5 ? 'A' : 'B';
    const standbyDeck: DeckId = currentActive === 'A' ? 'B' : 'A';
    const activeState = currentActive === 'A' ? deckARef.current : deckBRef.current;
    const standbyState = standbyDeck === 'A' ? deckARef.current : deckBRef.current;

    const nextToCue = shouldPreCueNextRockolaRequest({
      rockolaQueue: audienceState.rockolaQueue,
      activeDeckVideoId: activeState.track?.videoId,
      standbyDeckVideoId: standbyState.track?.videoId,
      standbyDeckPlaying: standbyState.isPlaying,
      currentPreCueRequestId: preCuedRef.current?.rockolaRequestId,
      isTransitioning: isTransitioningRef.current,
    });

    if (!nextToCue) return;

    const activeKey = `${currentActive}:${activeState.track?.videoId ?? ''}`;
    const cueInSec = computeSmartCueInSec(
      nextToCue.track.durationSec,
      autoMixRef.current.smartIntroSkip,
    );
    loadTrackIntoDeck(standbyDeck, nextToCue.track, false, cueInSec);
    setPreCuedInfo({
      forActiveKey: activeKey,
      deck: standbyDeck,
      videoId: nextToCue.track.videoId,
      rockolaRequestId: nextToCue.id,
    });
  }, [
    audienceState.rockolaQueue,
    isKaraokeModeActive,
    loadTrackIntoDeck,
    handlePlayRockolaNow,
  ]);

  // Keep audience portal synced with current now-playing track & active modes
  useEffect(() => {
    const dominantTrack = activeDeckState.track;
    void syncAudienceConsoleAction({
      action: 'set_status',
      karaokeActive: isKaraokeModeActive,
      rockolaAutoMixActive: autoMix.enabled && autoMix.source === 'rockola',
      qrVisibleOnStage: qrOnStageVisible,
      nowPlaying: dominantTrack
        ? {
            title: dominantTrack.title,
            artist: dominantTrack.artist,
            thumbnail: dominantTrack.thumbnail,
            mode: isKaraokeModeActive
              ? 'karaoke'
              : autoMix.source === 'rockola'
                ? 'rockola'
                : 'dj',
            singerName: null,
          }
        : null,
    });
  }, [
    isKaraokeModeActive,
    autoMix.enabled,
    autoMix.source,
    qrOnStageVisible,
    activeDeckState.track?.title,
    activeDeckState.track?.artist,
    activeDeckState.track?.thumbnail,
    syncAudienceConsoleAction,
  ]);

  // Automatically sync Karaoke singer queue into Tournament contestants without duplicates
  useEffect(() => {
    if (singerQueue.length === 0) return;
    setTournament((prev) => syncContestantsFromSingers(prev, singerQueue));
  }, [singerQueue]);

  // Live microphone & manual pulse sampling loop for the Applause-O-Meter Tournament
  const isTournamentSampling =
    tournament.phase === 'calibrating' || tournament.phase === 'measuring';

  useEffect(() => {
    if (!isTournamentSampling) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const micInputPct = karaokeMicEngine.isActive()
        ? karaokeMicEngine.getInputLevelPercent()
        : 0;
      const boostPct = manualApplauseBoostRef.current;
      if (boostPct > 0) {
        manualApplauseBoostRef.current = Math.max(0, boostPct - 5.5);
      }
      const combinedLevel = Math.min(100, Math.max(micInputPct, Math.round(boostPct)));
      setTournamentNowTick(now);
      setTournament((prev) => sampleApplauseFrame(prev, combinedLevel, now));
    }, 65);
    return () => window.clearInterval(id);
  }, [isTournamentSampling]);

  const playWinnerFanfare = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.09;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.52);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.55);
      });
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 1200);
    } catch {
      // Ignore if AudioContext blocked
    }
  }, []);

  const handleStartApplauseMeasure = useCallback(async () => {
    setTournamentMicNotice(null);
    manualApplauseBoostRef.current = 0;

    // Auto-start microphone in silent pre-fader mode if not active yet (zero speaker feedback!)
    if (!karaokeMicEngine.isActive()) {
      try {
        await karaokeMicEngine.start({ ...micSettings, muted: true });
        setMicActive(true);
        setMicSettings((prev) => ({ ...prev, muted: true }));
      } catch {
        setTournamentMicNotice(
          'Micrófono no detectado o sin permiso: puedes medir igualmente tocando «Aplaudir (sin mic)» o ajustando los puntos manualmente.',
        );
      }
    }

    const now = Date.now();
    setTournamentNowTick(now);
    setTournament((prev) => beginApplauseMeasure(prev, now));
  }, [micSettings]);

  const handleStopApplauseMeasure = useCallback(() => {
    const now = Date.now();
    setTournamentNowTick(now);
    setTournament((prev) => finishApplauseMeasure(prev, now));
  }, []);

  const handleManualApplausePulse = useCallback(() => {
    manualApplauseBoostRef.current = Math.min(100, Math.max(78, manualApplauseBoostRef.current + 22));
  }, []);

  const handleCrownTournamentWinner = useCallback(() => {
    const now = Date.now();
    setTournamentNowTick(now);
    setTournament((prev) => ({
      ...crownTournamentWinner(prev, now),
      projectOnStage: true,
    }));
    playWinnerFanfare();
  }, [playWinnerFanfare]);

  // Automatically enforce lyrics filtering whenever Karaoke mode is turned ON
  useEffect(() => {
    if (!isKaraokeModeActive) return;
    if (!onlyLyricsFilterRef.current) {
      onlyLyricsFilterRef.current = true;
      setOnlyLyricsFilter(true);
    }
  }, [isKaraokeModeActive]);

  // If entering Modo Karaoke Fácil while the idle stage deck has an instrumental/no-lyrics track,
  // auto-cue the first verified-lyrics search result so the user never starts on a "sin letra" error.
  useEffect(() => {
    if (workspaceMode !== 'karaoke_simple') return;
    if (deckA.isPlaying || deckB.isPlaying) return;
    if (singerQueue.length > 0) return;

    const dominant: DeckId = crossfader < 0.5 ? 'A' : 'B';
    const activeLyrics = dominant === 'A' ? lyricsA : lyricsB;
    const activeHasNoLyrics =
      activeLyrics?.status === 'instrumental' || activeLyrics?.status === 'not_found';
    if (!activeHasNoLyrics) return;

    const firstWithLyrics = searchResults.find(
      (t) => t.lyricsStatus === 'synced' || t.lyricsStatus === 'plain',
    );
    if (!firstWithLyrics) return;

    const activeTrackId = dominant === 'A' ? deckA.track?.videoId : deckB.track?.videoId;
    if (activeTrackId === firstWithLyrics.videoId) return;

    loadTrackIntoDeck(dominant, firstWithLyrics, false, 0);
  }, [
    workspaceMode,
    deckA.isPlaying,
    deckB.isPlaying,
    deckA.track?.videoId,
    deckB.track?.videoId,
    crossfader,
    lyricsA,
    lyricsB,
    singerQueue.length,
    searchResults,
    loadTrackIntoDeck,
  ]);

  const handleEnterSimpleKaraoke = useCallback(
    (initialTab: SimpleKaraokeTab = 'cantar') => {
      setWorkspaceMode('karaoke_simple');
      workspaceModeRef.current = 'karaoke_simple';
      setSimpleKaraokeTab(initialTab);
      setKaraokeEnabled(true);
      onlyLyricsFilterRef.current = true;
      setOnlyLyricsFilter(true);

      const hasUnverifiedResults = searchResults.some(
        (t) => t.lyricsStatus !== 'synced' && t.lyricsStatus !== 'plain',
      );
      if (initialTab === 'torneo') {
        setTournament((prev) => ({
          ...prev,
          projectOnStage: true,
        }));
      } else if ((searchResults.length === 0 || hasUnverifiedResults) && !isSearching) {
        void handleSearchYouTube(
          lastSearchQueryRef.current || startupSession.karaokeStarterQuery,
          true,
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [searchResults, isSearching, handleSearchYouTube, startupSession.karaokeStarterQuery],
  );

  // Live Web Audio Karaoke Microphone handlers
  const handleToggleMic = useCallback(async () => {
    if (micActive) {
      karaokeMicEngine.stop();
      setMicActive(false);
      setMicLevelPct(0);
      setMicError(null);
      return;
    }
    setMicError(null);
    try {
      await karaokeMicEngine.start(micSettings);
      setMicActive(true);
    } catch (err) {
      setMicError(
        err instanceof Error ? err.message : 'No se pudo activar el micrófono en el navegador.',
      );
      setMicActive(false);
    }
  }, [micActive, micSettings]);

  const handleChangeMicSettings = useCallback(
    (patch: Partial<MicSettings>) => {
      setMicSettings((prev) => {
        const next = { ...prev, ...patch };
        karaokeMicEngine.applySettings(next);
        if (patch.antiFeedback !== undefined && micActive) {
          // Restart stream cleanly to apply new echoCancellation browser constraint
          karaokeMicEngine.stop();
          void karaokeMicEngine.start(next).catch((err) => {
            setMicError(err instanceof Error ? err.message : 'Error al actualizar micrófono.');
            setMicActive(false);
          });
        }
        return next;
      });
    },
    [micActive],
  );

  const handleApplyMicPreset = useCallback((presetId: MicPresetId) => {
    const preset = MIC_PRESETS[presetId];
    setMicSettings((prev) => {
      const next: MicSettings = {
        ...prev,
        preset: presetId,
        reverb: preset.reverb,
        echo: preset.echo,
      };
      karaokeMicEngine.applySettings(next);
      return next;
    });
  }, []);

  // Poll live mic VU meter only while mic is active
  useEffect(() => {
    if (!micActive) {
      setMicLevelPct(0);
      return;
    }
    const id = window.setInterval(() => {
      setMicLevelPct(karaokeMicEngine.getLevelPercent());
    }, 75);
    return () => window.clearInterval(id);
  }, [micActive]);

  // Server SSE + BroadcastChannel synchronization to Secondary TV (?stage=1) & Tablet Remote (?remote=1)
  const latestStageSnapshotRef = useRef<StageSyncPayload | null>(null);
  const lastServerSyncAtRef = useRef<number>(0);
  const pendingServerSyncTimerRef = useRef<number | null>(null);
  const waitingSingersCount = useMemo(
    () => singerQueue.filter((entry) => entry.status === 'waiting').length,
    [singerQueue],
  );

  const tournamentStageSnapshot = useMemo(
    () =>
      workspaceMode === 'karaoke_simple' && simpleKaraokeTab === 'torneo'
        ? buildTournamentStageSnapshot(tournament, tournamentNowTick)
        : tournament.projectOnStage &&
            (tournament.phase === 'calibrating' ||
              tournament.phase === 'measuring' ||
              tournament.phase === 'winner')
          ? buildTournamentStageSnapshot(tournament, tournamentNowTick)
          : null,
    [workspaceMode, simpleKaraokeTab, tournament, tournamentNowTick],
  );

  const currentSingingEntry = useMemo(
    () => getCurrentlySingingEntry(singerQueue),
    [singerQueue],
  );

  const audiencePendingCount =
    audienceState.rockolaQueue.length +
    audienceState.karaokeRequests.filter((item) => item.status !== 'done').length;

  const currentStageSnapshot: StageSyncPayload = useMemo(
    () => ({
      roomId,
      deckA: buildSyncedDeckSnapshot(deckA, hideEndScreenA),
      deckB: buildSyncedDeckSnapshot(deckB, hideEndScreenB),
      crossfader,
      transitionMode,
      videoFx,
      overlay,
      titlesEnabled,
      karaokeEnabled,
      lyricsA,
      lyricsB,
      karaokeSyncOffset,
      karaokeSize,
      singerAnnouncement,
      activeSingerName: currentSingingEntry?.singerName ?? null,
      showTvVisualizer,
      micLevelPct,
      autoMixEnabled: autoMix.enabled,
      autoMixStyle: autoMix.style,
      waitingSingersCount,
      activeFx,
      micActive,
      masterVolume,
      scratchWaxPreset,
      tournament: tournamentStageSnapshot,
      audienceQrOverlay: qrOnStageVisible
        ? {
            visible: true,
            roomId,
            rockolaCount: audienceState.rockolaQueue.length,
            karaokeCount: audienceState.karaokeRequests.filter((item) => item.status !== 'done')
              .length,
          }
        : null,
      sentAt: Date.now(),
    }),
    [
      roomId,
      deckA,
      deckB,
      hideEndScreenA,
      hideEndScreenB,
      crossfader,
      transitionMode,
      videoFx,
      overlay,
      titlesEnabled,
      karaokeEnabled,
      lyricsA,
      lyricsB,
      karaokeSyncOffset,
      karaokeSize,
      singerAnnouncement,
      currentSingingEntry?.singerName,
      showTvVisualizer,
      micLevelPct,
      autoMix.enabled,
      autoMix.style,
      waitingSingersCount,
      activeFx,
      micActive,
      masterVolume,
      scratchWaxPreset,
      tournamentStageSnapshot,
      qrOnStageVisible,
      audienceState.rockolaQueue.length,
      audienceState.karaokeRequests,
    ],
  );
  latestStageSnapshotRef.current = currentStageSnapshot;

  // Execute commands received from Tablet / Smartphone Remote Controller (?remote=1)
  const executeRemoteCommand = useCallback(
    (cmd: StageRemoteCommand) => {
      switch (cmd.type) {
        case 'toggle_play':
          togglePlayDeck(cmd.deck);
          break;
        case 'set_crossfader':
          if (transitionRafRef.current !== null) {
            cancelAnimationFrame(transitionRafRef.current);
            transitionRafRef.current = null;
            setIsAutoTransitioning(false);
            setTransitionProgress(0);
          }
          setCrossfader(clamp(cmd.value, 0, 1));
          break;
        case 'auto_transition':
          runSmoothCrossfade(cmd.targetDeck ?? (crossfaderRef.current < 0.5 ? 'B' : 'A'));
          break;
        case 'toggle_automix':
          handleToggleAutoMix();
          break;
        case 'mix_next_now':
          if (autoMixRef.current.enabled) {
            triggerAutoMixNext();
          } else {
            runSmoothCrossfade(crossfaderRef.current < 0.5 ? 'B' : 'A');
          }
          break;
        case 'trigger_fx':
          handleTriggerFx(cmd.fx);
          break;
        case 'toggle_karaoke':
          setKaraokeEnabled((prev) => !prev);
          break;
        case 'toggle_titles':
          setTitlesEnabled((prev) => !prev);
          break;
        case 'toggle_visualizer':
          setShowTvVisualizer((prev) => !prev);
          break;
        case 'set_transition_mode':
          handleChangeTransitionMode(cmd.mode);
          break;
        case 'launch_next_singer':
          handleLaunchNextSinger();
          break;
        case 'set_master_volume':
          setMasterMuted(false);
          setMasterVolume(clamp(cmd.value, 0, 1));
          break;
        case 'set_scratch_wax':
          handleChangeScratchWaxPreset(cmd.preset);
          break;
      }
    },
    [
      togglePlayDeck,
      runSmoothCrossfade,
      handleToggleAutoMix,
      triggerAutoMixNext,
      handleTriggerFx,
      handleChangeTransitionMode,
      handleLaunchNextSinger,
      handleChangeScratchWaxPreset,
    ],
  );
  const executeRemoteCommandRef = useRef(executeRemoteCommand);
  executeRemoteCommandRef.current = executeRemoteCommand;

  // Subscribe to Server SSE + 3s resilient fallback poll for live viewer count, remote commands & Audience Rockola/Karaoke state
  useEffect(() => {
    let active = true;

    const applyAudienceSnapshotIfChanged = (incoming: AudienceRoomSnapshot) => {
      if (!active || !incoming || typeof incoming.roomId !== 'string') return;
      setAudienceState((prev) => {
        const sameMeta =
          prev.roomId === incoming.roomId &&
          prev.updatedAt === incoming.updatedAt &&
          prev.rockolaQueue.length === incoming.rockolaQueue.length &&
          prev.karaokeRequests.length === incoming.karaokeRequests.length &&
          prev.rockolaQueue[0]?.id === incoming.rockolaQueue[0]?.id &&
          prev.karaokeRequests[0]?.id === incoming.karaokeRequests[0]?.id &&
          prev.acceptingRequests === incoming.acceptingRequests;
        return sameMeta ? prev : incoming;
      });
    };

    const pollAudienceState = () => {
      void fetch(`/api/audience/state?room=${encodeURIComponent(roomId)}&_t=${Date.now()}`, {
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { state?: AudienceRoomSnapshot } | null) => {
          if (data?.state) {
            applyAudienceSnapshotIfChanged(data.state);
          }
        })
        .catch(() => {});
    };

    pollAudienceState();
    const pollTimer = window.setInterval(pollAudienceState, 3000);

    const es = new EventSource(`/api/stage/commands?room=${encodeURIComponent(roomId)}`);

    const onCommand = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as { command?: unknown };
        if (isValidRemoteCommand(parsed?.command)) {
          executeRemoteCommandRef.current(parsed.command);
        }
      } catch {
        // Ignore malformed command frame
      }
    };

    const onViewers = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as { viewers?: unknown };
        if (typeof parsed?.viewers === 'number') {
          setViewerCount(parsed.viewers);
          setTvConnected(parsed.viewers > 0);
        }
      } catch {
        // Ignore malformed viewers frame
      }
    };

    const onAudienceState = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as AudienceRoomSnapshot;
        applyAudienceSnapshotIfChanged(parsed);
      } catch {
        // Ignore malformed audience_state frame
      }
    };

    es.addEventListener('command', onCommand as EventListener);
    es.addEventListener('viewers', onViewers as EventListener);
    es.addEventListener('audience_state', onAudienceState as EventListener);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      es.removeEventListener('command', onCommand as EventListener);
      es.removeEventListener('viewers', onViewers as EventListener);
      es.removeEventListener('audience_state', onAudienceState as EventListener);
      es.close();
    };
  }, [roomId]);

  // Local BroadcastChannel booster (zero-latency inside same browser origin)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(STAGE_BROADCAST_CHANNEL);
    broadcastChannelRef.current = channel;

    channel.onmessage = (event) => {
      if (!isValidStageMessage(event.data)) return;
      if (event.data.type === 'STAGE_PONG') {
        lastTvPongAtRef.current = Date.now();
        setTvConnected(true);
      } else if (event.data.type === 'STAGE_REQUEST_SYNC') {
        lastTvPongAtRef.current = Date.now();
        setTvConnected(true);
        if (latestStageSnapshotRef.current) {
          const msg: StageChannelMessage = {
            type: 'STAGE_STATE',
            payload: { ...latestStageSnapshotRef.current, sentAt: Date.now() },
          };
          channel.postMessage(msg);
        }
      }
    };

    const healthCheck = window.setInterval(() => {
      if (lastTvPongAtRef.current > 0 && Date.now() - lastTvPongAtRef.current > 6000) {
        setTvConnected((curr) => (viewerCount > 0 ? true : curr && false));
      }
    }, 2500);

    return () => {
      window.clearInterval(healthCheck);
      channel.close();
      broadcastChannelRef.current = null;
    };
  }, [viewerCount]);

  // Persistent, Samsung-TV-safe Direct Cast controller (lives at App root so closing modal never kills Cast)
  const stopDirectCast = useCallback((reasonFeedback?: string, nextPhase: CastConnectionPhase = 'idle') => {
    if (castHandshakeTimerRef.current !== null) {
      window.clearTimeout(castHandshakeTimerRef.current);
      castHandshakeTimerRef.current = null;
    }
    const conn = castConnectionRef.current;
    castConnectionRef.current = null;
    castAckAtRef.current = null;
    if (conn) {
      try {
        conn.onmessage = null;
        conn.onclose = null;
        conn.onterminate = null;
        conn.terminate?.();
      } catch {
        try {
          conn.close?.();
        } catch {
          // Ignore teardown errors
        }
      }
    }
    setCastPhase(nextPhase);
    if (reasonFeedback !== undefined) {
      setCastFeedback(reasonFeedback);
    } else {
      setCastFeedback(null);
    }
  }, []);

  const startDirectCast = useCallback(async () => {
    const env = detectCastEnvironment();
    const castStageUrl = buildCastSafeStageUrl(undefined, roomId, true);

    if (env.isInIframe) {
      setCastPhase('blocked_iframe');
      setCastFeedback(
        'Para evitar cierres o pantalla negra en Samsung TV desde una vista previa embebida, usa el botón verde "Abrir Pantalla TV" arriba y transmite esa pestaña limpia desde Chrome (⋮ → Transmitir → Transmitir pestaña) o Smart View.',
      );
      return;
    }

    type PresentationRequestCtor = new (urls: string[]) => {
      start: () => Promise<{
        state?: string;
        send?: (data: string) => void;
        close?: () => void;
        terminate?: () => void;
        onconnect?: (() => void) | null;
        onclose?: (() => void) | null;
        onterminate?: (() => void) | null;
        onmessage?: ((ev: MessageEvent) => void) | null;
      }>;
    };

    const Ctor = (window as unknown as { PresentationRequest?: PresentationRequestCtor })
      .PresentationRequest;

    if (!Ctor) {
      setCastPhase('error');
      setCastFeedback(
        'Este navegador no expone Cast directo. Pulsa el botón verde "Abrir Pantalla TV" y proyecta esa ventana mediante Chrome (Transmitir pestaña), Win+K, Smart View o HDMI.',
      );
      return;
    }

    stopDirectCast(undefined, 'connecting');
    setCastFeedback('Conectando con el receptor Cast y verificando señal de video...');

    try {
      const request = new Ctor([castStageUrl]);
      const conn = await request.start();
      castConnectionRef.current = conn;
      castStartedAtRef.current = Date.now();
      castAckAtRef.current = null;

      const sendSnapshotNow = () => {
        const snap = latestStageSnapshotRef.current;
        if (!snap || !conn.send) return;
        try {
          conn.send(serializePresentationMessage({ type: 'STAGE_STATE', payload: snap }));
          conn.send(serializePresentationMessage({ type: 'STAGE_PING', sentAt: Date.now() }));
        } catch {
          // Ignore transient send error until connected
        }
      };

      conn.onconnect = () => {
        sendSnapshotNow();
      };

      conn.onmessage = (event) => {
        const msg = parsePresentationMessage(event.data);
        if (msg?.type === 'STAGE_RECEIVER_READY') {
          castAckAtRef.current = Date.now();
          if (castHandshakeTimerRef.current !== null) {
            window.clearTimeout(castHandshakeTimerRef.current);
            castHandshakeTimerRef.current = null;
          }
          setTvConnected(true);
          setCastPhase('connected');
          setCastFeedback(
            `Conectado por Cast en vivo (Sala ${roomId}). Puedes cerrar esta ventana y seguir mezclando sin interrupciones.`,
          );
        }
      };

      conn.onclose = () => {
        if (castConnectionRef.current === conn) {
          stopDirectCast(
            'La conexión Cast se cerró desde el televisor. Puedes reconectar o usar "Abrir Pantalla TV" + Transmitir pestaña.',
            'idle',
          );
        }
      };

      conn.onterminate = () => {
        if (castConnectionRef.current === conn) {
          stopDirectCast('Sesión Cast finalizada.', 'idle');
        }
      };

      if (conn.state === 'connected') {
        sendSnapshotNow();
      }

      // Protección anti-pantalla-negra (Samsung TV / receptores DIAL que no abren apps web):
      // Si el televisor no confirma STAGE_RECEIVER_READY en 5.5s, cerramos la sesión de forma limpia.
      castHandshakeTimerRef.current = window.setTimeout(() => {
        if (castConnectionRef.current !== conn) return;
        const handshake = evaluateCastHandshake(
          castStartedAtRef.current,
          castAckAtRef.current,
          Date.now(),
          CAST_HANDSHAKE_TIMEOUT_MS,
        );
        if (handshake === 'black_screen_timeout') {
          stopDirectCast(
            'El televisor seleccionado (ej. Samsung TV) no cargó la señal de Cast directo y quedó en pantalla negra, por lo que desconectamos de forma segura sin cerrar MixTube. Pulsa el botón verde "Abrir Pantalla TV" arriba y usa Chrome (⋮ → Transmitir → Fuentes: Transmitir pestaña) o Smart View / Win+K.',
            'black_screen_fallback',
          );
        }
      }, CAST_HANDSHAKE_TIMEOUT_MS);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError' || name === 'NotAllowedError') {
        setCastPhase('idle');
        setCastFeedback(
          'Selección de Cast cancelada. Para Samsung TV usa "Abrir Pantalla TV" arriba y elige Transmitir pestaña en Chrome o Smart View.',
        );
      } else {
        setCastPhase('error');
        setCastFeedback(
          'No se detectó un Chromecast compatible en esta sesión. Usa "Abrir Pantalla TV" para proyectar por Transmitir pestaña, Smart View, Win+K o HDMI sin pantalla negra.',
        );
      }
    }
  }, [roomId, stopDirectCast]);

  const lastUrgentSyncKeyRef = useRef<string>('');

  // Push live snapshots to local BroadcastChannel, active Direct Cast socket, and Express SSE server bridge
  useEffect(() => {
    persistStageSnapshot(currentStageSnapshot);
    if (broadcastChannelRef.current) {
      const msg: StageChannelMessage = {
        type: 'STAGE_STATE',
        payload: currentStageSnapshot,
      };
      broadcastChannelRef.current.postMessage(msg);
    }

    if (castConnectionRef.current?.send) {
      try {
        castConnectionRef.current.send(
          serializePresentationMessage({
            type: 'STAGE_STATE',
            payload: currentStageSnapshot,
          }),
        );
      } catch {
        // Ignore transient Cast socket write error
      }
    }

    const pushToServer = () => {
      lastServerSyncAtRef.current = Date.now();
      const snapshot = latestStageSnapshotRef.current;
      if (!snapshot) return;
      void fetch('/api/stage/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, payload: snapshot }),
      }).catch(() => {
        // Keep booth resilient if offline
      });
    };

    // Eventos críticos de escenario (anuncio o despedida "¡Gracias!" de 4s) se envían al instante sin esperar el throttle
    const urgentKey = `${currentStageSnapshot.singerAnnouncement.kind ?? 'intro'}:${currentStageSnapshot.singerAnnouncement.startedAt}:${currentStageSnapshot.activeSingerName ?? ''}`;
    const isUrgentStageEvent = urgentKey !== lastUrgentSyncKeyRef.current;
    if (isUrgentStageEvent) {
      lastUrgentSyncKeyRef.current = urgentKey;
    }

    const elapsed = Date.now() - lastServerSyncAtRef.current;
    if (isUrgentStageEvent || elapsed >= 180) {
      if (pendingServerSyncTimerRef.current !== null) {
        window.clearTimeout(pendingServerSyncTimerRef.current);
        pendingServerSyncTimerRef.current = null;
      }
      pushToServer();
    } else if (pendingServerSyncTimerRef.current === null) {
      pendingServerSyncTimerRef.current = window.setTimeout(() => {
        pendingServerSyncTimerRef.current = null;
        pushToServer();
      }, 180 - elapsed);
    }
  }, [currentStageSnapshot, roomId]);

  useEffect(() => {
    return () => {
      if (pendingServerSyncTimerRef.current !== null) {
        window.clearTimeout(pendingServerSyncTimerRef.current);
      }
      stopDirectCast();
    };
  }, [stopDirectCast]);

  const handleStreamDeckMixNow = useCallback(() => {
    if (autoMixRef.current.enabled) {
      triggerAutoMixNext();
    } else {
      runSmoothCrossfade(crossfaderRef.current < 0.5 ? 'B' : 'A');
    }
  }, [triggerAutoMixNext, runSmoothCrossfade]);

  const handleToggleTitles = useCallback(() => {
    setTitlesEnabled((prev) => {
      const next = !prev;
      if (next) {
        const track = dominantDeck === 'A' ? deckA.track : deckB.track;
        if (track) announceTrackOverlay(track, dominantDeck);
      }
      return next;
    });
  }, [dominantDeck, deckA.track, deckB.track, announceTrackOverlay]);

  const handleSelectAudioInputSource = useCallback(async (nextSource: AudioInputSource) => {
    setAudioSourceNotice(null);
    if (nextSource === 'song_sync' || nextSource === 'external') {
      audioSignalBus.stopTabAudioCapture();
      audioSignalBus.stopMicListener();
      setAudioInputSource(nextSource);
      return;
    }

    if (nextSource === 'tab_audio') {
      try {
        audioSignalBus.stopMicListener();
        await audioSignalBus.startTabAudioCapture();
        setAudioInputSource('tab_audio');
      } catch (err) {
        setAudioInputSource('song_sync');
        setAudioSourceNotice(
          err instanceof Error
            ? err.message
            : 'No se pudo capturar el audio del video. Usando onda sincronizada a la canción.',
        );
      }
      return;
    }

    if (nextSource === 'mic') {
      try {
        audioSignalBus.stopTabAudioCapture();
        await audioSignalBus.startMicListener();
        setAudioInputSource('mic');
      } catch (err) {
        setAudioInputSource('song_sync');
        setAudioSourceNotice(
          err instanceof Error
            ? err.message
            : 'No se pudo activar el micrófono para la onda. Usando onda sincronizada a la canción.',
        );
      }
    }
  }, []);

  const handleCycleScratchWax = useCallback(() => {
    const order: ScratchWaxPreset[] = ['ahh', 'fresh', 'beat'];
    const idx = order.indexOf(scratchWaxPreset);
    handleChangeScratchWaxPreset(order[(idx + 1) % order.length]);
  }, [scratchWaxPreset, handleChangeScratchWaxPreset]);

  const publicState: MixTubePublicState = useMemo(
    () => ({
      roomId,
      workspaceMode,
      viewDensity,
      dominantDeck,
      crossfader,
      isPlaying: deckA.isPlaying || deckB.isPlaying,
      isPlayingA: deckA.isPlaying,
      isPlayingB: deckB.isPlaying,
      activeBpm: activeEffectiveBpm,
      trackA: deckA.track,
      trackB: deckB.track,
      autoMixEnabled: autoMix.enabled,
      autoMixStyle: autoMix.style,
      karaokeEnabled,
      titlesEnabled,
      micActive,
      tvConnected,
      activeFx,
      transitionMode,
      audioInputSource,
      visualizerStyle,
    }),
    [
      roomId,
      workspaceMode,
      viewDensity,
      dominantDeck,
      crossfader,
      deckA.isPlaying,
      deckB.isPlaying,
      activeEffectiveBpm,
      deckA.track,
      deckB.track,
      autoMix.enabled,
      autoMix.style,
      karaokeEnabled,
      titlesEnabled,
      micActive,
      tvConnected,
      activeFx,
      transitionMode,
      audioInputSource,
      visualizerStyle,
    ],
  );

  const onStateChangeRef = useRef(moduleProps.onStateChange);
  onStateChangeRef.current = moduleProps.onStateChange;
  useEffect(() => {
    onStateChangeRef.current?.(publicState);
  }, [publicState]);

  useImperativeHandle(
    moduleProps.controllerRef,
    () => ({
      togglePlay: (deck) => togglePlayDeck(deck),
      setCrossfader: (value) => setCrossfader(clamp(value, 0, 1)),
      mixNow: () => handleStreamDeckMixNow(),
      toggleAutoMix: () => handleToggleAutoMix(),
      toggleKaraoke: () => setKaraokeEnabled((v) => !v),
      toggleTitles: () => handleToggleTitles(),
      triggerFx: (fx) => handleTriggerFx(fx),
      setTransitionMode: (mode) => handleChangeTransitionMode(mode),
      setAudioInputSource: (src) => handleSelectAudioInputSource(src),
      setVisualizerStyle: (style) => setVisualizerStyle(style),
      setViewDensity: (density) => setViewDensity(density),
      getAudioFrame: () => latestAudioFrameRef.current,
      getState: () => publicState,
    }),
    [
      togglePlayDeck,
      handleStreamDeckMixNow,
      handleToggleAutoMix,
      handleToggleTitles,
      handleTriggerFx,
      handleChangeTransitionMode,
      handleSelectAudioInputSource,
      publicState,
    ],
  );

  const isSimpleKaraoke = workspaceMode === 'karaoke_simple';
  const activeStageDeck = dominantDeck === 'A' ? deckA : deckB;
  const isEmbedded = Boolean(moduleProps.embedded);

  const audioSourceBadge =
    audioInputSource === 'tab_audio'
      ? 'FFT · Video'
      : audioInputSource === 'mic'
        ? 'FFT · Mic'
        : audioInputSource === 'external'
          ? 'FFT · Host'
          : 'Onda · Canción';

  const stageSongState = useMemo(
    () => ({
      isPlayingA: deckA.isPlaying,
      isPlayingB: deckB.isPlaying,
      timeA: deckA.currentTime,
      timeB: deckB.currentTime,
      durationA: deckA.duration,
      durationB: deckB.duration,
      bpmA: deckA.track?.bpm ?? 122,
      bpmB: deckB.track?.bpm ?? 122,
      playbackRateA: deckA.playbackRate,
      playbackRateB: deckB.playbackRate,
      gainA: audioLevels.gainA,
      gainB: audioLevels.gainB,
      eqA: deckA.eq,
      eqB: deckB.eq,
      styleA: deckA.track?.style,
      styleB: deckB.track?.style,
      trackSeedA: deckA.track?.videoId ?? 'A',
      trackSeedB: deckB.track?.videoId ?? 'B',
      masterMuted,
      scratchActive: scratchState.active,
      scratchIntensity: scratchState.intensity,
      activeFx,
    }),
    [
      deckA.isPlaying,
      deckB.isPlaying,
      deckA.currentTime,
      deckB.currentTime,
      deckA.duration,
      deckB.duration,
      deckA.track?.bpm,
      deckB.track?.bpm,
      deckA.playbackRate,
      deckB.playbackRate,
      audioLevels.gainA,
      audioLevels.gainB,
      deckA.eq,
      deckB.eq,
      deckA.track?.style,
      deckB.track?.style,
      deckA.track?.videoId,
      deckB.track?.videoId,
      masterMuted,
      scratchState.active,
      scratchState.intensity,
      activeFx,
    ],
  );

  const customVisualizationLayer =
    typeof moduleProps.visualizationOverlay === 'function'
      ? moduleProps.visualizationOverlay(latestAudioFrameRef.current)
      : moduleProps.visualizationOverlay;

  return (
    <div
      data-testid="mixtube-booth-module"
      data-embedded={isEmbedded ? 'true' : 'false'}
      data-view-density={viewDensity}
      className={`${isEmbedded ? '' : 'min-h-screen pb-16 md:pb-0'} flex flex-col bg-[#090B10] text-slate-100 ${moduleProps.className ?? ''}`}
    >
      {!isEmbedded && (
        <TopBar
          activeSection={activeSection}
          onSelectSection={handleSelectSection}
          autoMixEnabled={autoMix.enabled}
          onToggleAutoMix={handleToggleAutoMix}
          onOpenGuide={() => setGuideOpen(true)}
        />
      )}

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-3.5 sm:py-5 flex flex-col gap-4 sm:gap-5">
        {/* Ergonomic Mode Switcher Strip (Calm visual separation: DJ Booth vs Distraction-Free Karaoke Mode) */}
        {isSimpleKaraoke ? (
          <SimplifiedKaraokeHeader
            activeTab={simpleKaraokeTab}
            onChangeTab={(tab) => {
              setSimpleKaraokeTab(tab);
              if (tab === 'torneo') {
                setTournament((prev) => ({ ...prev, projectOnStage: true }));
              }
            }}
            waitingCount={waitingSingersCount}
            contestantsCount={tournament.contestants.length}
            tvConnected={tvConnected}
            onOpenCastModal={() => setCastModalOpen(true)}
            onSwitchToDjPro={() => setWorkspaceMode('dj')}
            onOpenAudienceQrModal={() => setAudienceModalOpen(true)}
            audienceQrVisible={qrOnStageVisible}
            audiencePendingCount={audiencePendingCount}
          />
        ) : (
          <div
            data-testid="workspace-mode-bar"
            className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#0F1219] border border-slate-800/80"
          >
            {/* Left: Mode (Cabina DJ / Karaoke) + Progressive Density (Esencial / Pro) */}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div
                role="group"
                aria-label="Cambiar entre Cabina DJ y Modo Karaoke"
                className="flex items-center p-0.5 rounded-lg bg-[#090B10] border border-slate-800"
              >
                <button
                  type="button"
                  data-testid="mode-dj-pro-btn"
                  aria-pressed={!isSimpleKaraoke}
                  onClick={() => setWorkspaceMode('dj')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-400 text-slate-950 whitespace-nowrap"
                >
                  <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cabina DJ</span>
                </button>
                <button
                  type="button"
                  data-testid="mode-karaoke-simple-btn"
                  aria-pressed={isSimpleKaraoke}
                  onClick={() => handleEnterSimpleKaraoke('cantar')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  <Mic2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Karaoke</span>
                </button>
              </div>

              <div
                role="group"
                aria-label="Nivel de detalle de la cabina"
                className="flex items-center p-0.5 rounded-lg bg-[#090B10] border border-slate-800"
              >
                <button
                  type="button"
                  data-testid="density-essential-btn"
                  aria-pressed={viewDensity === 'essential'}
                  onClick={() => setViewDensity('essential')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    viewDensity === 'essential'
                      ? 'bg-[#212736] text-slate-50 border border-white/15 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  Vista Esencial
                </button>
                <button
                  type="button"
                  data-testid="density-pro-btn"
                  aria-pressed={viewDensity === 'pro'}
                  onClick={() => setViewDensity('pro')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    viewDensity === 'pro'
                      ? 'bg-[#212736] text-slate-50 border border-white/15 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  Vista Pro
                </button>
              </div>
            </div>

            {/* Right: Audio Wave Input Source (Canción / Video FFT / Mic FFT) + QR Público */}
            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Fuente de sonido para la onda reactiva"
                className="hidden md:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#090B10] border border-slate-800"
              >
                <span className="hidden lg:inline-flex items-center gap-1 px-2 text-[11px] text-slate-400 whitespace-nowrap">
                  <AudioWaveform className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  Onda:
                </span>
                {(
                  [
                    ['song_sync', 'Canción'],
                    ['tab_audio', 'Audio Video'],
                    ['mic', 'Mic FFT'],
                  ] as const
                ).map(([srcId, label]) => (
                  <button
                    key={srcId}
                    type="button"
                    data-testid={`audio-source-${srcId}`}
                    aria-pressed={audioInputSource === srcId}
                    onClick={() => void handleSelectAudioInputSource(srcId)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      audioInputSource === srcId
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-400/45'
                        : 'text-slate-400 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="open-audience-qr-btn"
                onClick={() => setAudienceModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  qrOnStageVisible
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-[#151A26] hover:bg-[#1C2333] text-slate-200 border-slate-700/80'
                }`}
              >
                <QrCode className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span className="hidden sm:inline">QR Público</span>
                <span className="sm:hidden">QR</span>
                {audiencePendingCount > 0 && (
                  <span className="font-mono-tabular text-[11px]">
                    ({audiencePendingCount})
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {audioSourceNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-amber-500/10 border border-amber-400/35 text-xs text-amber-200"
          >
            <span>{audioSourceNotice}</span>
            <button
              type="button"
              onClick={() => setAudioSourceNotice(null)}
              aria-label="Cerrar aviso de audio"
              className="p-1 rounded hover:bg-amber-400/15 text-amber-200"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Live Cabina Rockola & Karaoke Queue Strip — visible immediately whenever the audience submits songs */}
        {!isSimpleKaraoke && (
          <AudienceLiveBar
            audienceState={audienceState}
            rockolaAutoMixActive={autoMix.enabled && autoMix.source === 'rockola'}
            isPlayingAnyDeck={deckA.isPlaying || deckB.isPlaying}
            onPlayRockolaNow={handlePlayRockolaNow}
            onActivateRockolaAutoMix={handleActivateRockolaAutoMix}
            onSwitchToKaraokeMode={() => handleEnterSimpleKaraoke('cantar')}
            onOpenQrModal={() => setAudienceModalOpen(true)}
          />
        )}

        {/* Primary Console Grid — Stable Stage Column NEVER unmounts VideoCrossfadeStage when toggling modes */}
        <div
          id="cabina"
          className={
            isSimpleKaraoke
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
              : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-stretch'
          }
        >
          {/* Stable Child 1: VideoCrossfadeStage (YouTube IFrames remain alive across mode switches!) */}
          <div
            key="stable-stage-column"
            className={
              isSimpleKaraoke
                ? 'lg:col-span-6 flex flex-col gap-3'
                : 'order-1 md:order-1 md:col-span-2 xl:order-2 xl:col-span-6 flex flex-col gap-3.5 justify-between'
            }
          >
            <VideoCrossfadeStage
              deckA={deckA}
              deckB={deckB}
              containerARef={containerARef}
              containerBRef={containerBRef}
              isVideoPlayingA={playerA.isPlayingVideo}
              isVideoPlayingB={playerB.isPlayingVideo}
              hideEndScreenA={hideEndScreenA}
              hideEndScreenB={hideEndScreenB}
              crossfader={crossfader}
              transitionMode={transitionMode}
              onChangeTransitionMode={handleChangeTransitionMode}
              autoRotateVideoMode={autoMix.autoRotateVideoMode}
              overlay={overlay}
              onReplayOverlay={handleReplayOverlay}
              isAutoTransitioning={isAutoTransitioning}
              autoMixStageLabel={autoMixStageLabel}
              videoFx={videoFx}
              titlesEnabled={titlesEnabled}
              onToggleTitles={handleToggleTitles}
              karaokeEnabled={karaokeEnabled}
              onToggleKaraoke={() => setKaraokeEnabled((prev) => !prev)}
              lyricsA={lyricsA}
              lyricsB={lyricsB}
              karaokeSyncOffset={karaokeSyncOffset}
              onChangeKaraokeSyncOffset={setKaraokeSyncOffset}
              karaokeSize={karaokeSize}
              onChangeKaraokeSize={setKaraokeSize}
              onSearchKaraokeVersion={handleSearchKaraokeVersion}
              singerAnnouncement={singerAnnouncement}
              activeSingerName={currentSingingEntry?.singerName ?? null}
              onSkipSingerCountdown={startPendingSingerNow}
              onOpenCastModal={() => setCastModalOpen(true)}
              tvConnected={tvConnected}
              tournament={tournamentStageSnapshot}
              hideTransitionBar={isSimpleKaraoke || viewDensity === 'essential'}
              compactChrome={!isSimpleKaraoke && viewDensity === 'essential'}
              audioSourceBadge={showTvVisualizer ? audioSourceBadge : null}
              audienceQrOverlay={currentStageSnapshot.audienceQrOverlay}
              onOpenAudienceQrModal={() => setAudienceModalOpen(true)}
              audiencePendingCount={audiencePendingCount}
              customTitleOverlay={moduleProps.customTitleOverlay}
              visualizationOverlay={
                <>
                  {customVisualizationLayer}
                  <StageAudioVisualizer
                    enabled={showTvVisualizer}
                    isPlaying={deckA.isPlaying || deckB.isPlaying}
                    bpm={activeEffectiveBpm}
                    crossfader={crossfader}
                    micLevelPct={micLevelPct}
                    audioInputSource={audioInputSource}
                    visualizerStyle={visualizerStyle}
                    songState={stageSongState}
                    externalAudioFrame={moduleProps.externalAudioFrame}
                    onAudioFrame={moduleProps.onAudioFrame}
                    latestFrameRef={latestAudioFrameRef}
                  />
                </>
              }
            />

            {isSimpleKaraoke ? (
              <SimplifiedKaraokeTransportBar
                activeDeck={activeStageDeck}
                onTogglePlayActive={() => togglePlayDeck(dominantDeck)}
                masterVolume={masterVolume}
                masterMuted={masterMuted}
                onChangeMasterVolume={(v) => {
                  setMasterMuted(false);
                  setMasterVolume(clamp(v, 0, 1));
                }}
                onToggleMasterMute={() => setMasterMuted((m) => !m)}
                micActive={micActive}
                micError={micError}
                micLevelPct={micLevelPct}
                onToggleMic={() => void handleToggleMic()}
                applauseEnabled={applauseEnabled}
                onToggleApplause={handleToggleApplause}
                onTriggerApplause={handleTriggerManualApplause}
                currentSinger={currentSingingEntry}
                waitingCount={waitingSingersCount}
                onDismissCurrentSinger={handleDismissCurrentSinger}
                onLaunchNextSinger={handleLaunchNextSinger}
              />
            ) : (
              <CenterMixer
                density={viewDensity}
                beatGuide={
                  <DualBeatWaveformGuide
                    deckATrackId={deckA.track?.videoId ?? 'A'}
                    deckBTrackId={deckB.track?.videoId ?? 'B'}
                    timeA={deckA.currentTime}
                    timeB={deckB.currentTime}
                    durationA={deckA.duration}
                    durationB={deckB.duration}
                    bpmA={effectiveBpmA}
                    bpmB={effectiveBpmB}
                    playingA={deckA.isPlaying}
                    playingB={deckB.isPlaying}
                    playbackRateA={deckA.playbackRate}
                    playbackRateB={deckB.playbackRate}
                    loopA={deckA.loop}
                    loopB={deckB.loop}
                    onNudgeDeck={handleNudge}
                    onAlignPhase={handleAlignPhase}
                  />
                }
                crossfader={crossfader}
                onChangeCrossfader={(v) => {
                  if (transitionRafRef.current !== null) {
                    cancelAnimationFrame(transitionRafRef.current);
                    transitionRafRef.current = null;
                    setIsAutoTransitioning(false);
                    setTransitionProgress(0);
                    setDeckA((p) => ({ ...p, eq: { low: 0, mid: 0, high: 0 } }));
                    setDeckB((p) => ({ ...p, eq: { low: 0, mid: 0, high: 0 } }));
                  }
                  setCrossfader(clamp(v, 0, 1));
                }}
                crossfadeCurve={crossfadeCurve}
                onChangeCrossfadeCurve={setCrossfadeCurve}
                volumeA={deckA.volume}
                volumeB={deckB.volume}
                onChangeVolumeA={(v) => setDeckA((p) => ({ ...p, volume: clamp(v, 0, 1) }))}
                onChangeVolumeB={(v) => setDeckB((p) => ({ ...p, volume: clamp(v, 0, 1) }))}
                masterVolume={masterVolume}
                masterMuted={masterMuted}
                onChangeMasterVolume={(v) => {
                  setMasterMuted(false);
                  setMasterVolume(clamp(v, 0, 1));
                }}
                onToggleMasterMute={() => setMasterMuted((m) => !m)}
                gainA={audioLevels.gainA}
                gainB={audioLevels.gainB}
                playingA={deckA.isPlaying}
                playingB={deckB.isPlaying}
                transitionSeconds={autoMix.transitionSeconds}
                onChangeTransitionSeconds={(sec) =>
                  setAutoMix((prev) => ({ ...prev, transitionSeconds: sec }))
                }
                isAutoTransitioning={isAutoTransitioning}
                onTriggerAutoTransition={(target) => runSmoothCrossfade(target)}
              />
            )}
          </div>

          {isSimpleKaraoke ? (
            <div
              key="simple-karaoke-right"
              data-testid="simplified-karaoke-view"
              className="lg:col-span-6 flex flex-col gap-4"
            >
              <SimplifiedKaraokeRightPanel
                activeTab={simpleKaraokeTab}
                onChangeTab={(tab) => {
                  setSimpleKaraokeTab(tab);
                  if (tab === 'torneo') {
                    setTournament((prev) => ({ ...prev, projectOnStage: true }));
                  }
                }}
                searchQuery={lastSearchQuery}
                searchResults={searchResults}
                searchLoading={isSearching}
                searchError={searchError}
                onlyLyricsFilter={onlyLyricsFilter}
                onToggleOnlyLyricsFilter={handleToggleOnlyLyricsFilter}
                onSearchYouTube={(q) => void handleSearchYouTube(q)}
                singerQueue={singerQueue}
                onAddSinger={handleAddSinger}
                onRemoveSinger={handleRemoveSinger}
                onMoveSinger={handleMoveSinger}
                onLaunchSinger={handleLaunchSinger}
                onDismissCurrentSinger={handleDismissCurrentSinger}
                tournament={tournament}
                tournamentMicNotice={tournamentMicNotice}
                onAddManualContestant={(name, songTitle) =>
                  setTournament((prev) => addManualContestant(prev, name, songTitle))
                }
                onRemoveContestant={(id) =>
                  setTournament((prev) => removeContestant(prev, id))
                }
                onSelectContestant={(id) =>
                  setTournament((prev) => selectContestant(prev, id))
                }
                onNextContestant={() =>
                  setTournament((prev) => advanceToNextContestant(prev))
                }
                onStartApplauseMeasure={() => void handleStartApplauseMeasure()}
                onStopApplauseMeasure={handleStopApplauseMeasure}
                onToggleProjectTournament={() =>
                  setTournament((prev) => ({
                    ...prev,
                    projectOnStage: !prev.projectOnStage,
                  }))
                }
                onManualApplausePulse={handleManualApplausePulse}
                onSetManualScore={(contestantId, score) =>
                  setTournament((prev) =>
                    setManualApplauseScore(prev, contestantId, score, Date.now()),
                  )
                }
                onCrownWinner={handleCrownTournamentWinner}
                onResetTournament={() =>
                  setTournament((prev) => resetTournamentScores(prev))
                }
              />
            </div>
          ) : (
            <>
              {/* Mobile-only Deck A / Deck B Quick Switcher */}
              <div className="order-2 md:hidden flex items-center gap-1.5 p-1 rounded-xl bg-[#131722] border border-slate-800/90">
                <button
                  type="button"
                  onClick={() => setMobileActiveDeck('A')}
                  aria-pressed={mobileActiveDeck === 'A'}
                  className={`flex-1 py-2.5 min-h-[44px] rounded-lg text-xs font-bold transition-colors ${
                    mobileActiveDeck === 'A'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Plato A {deckA.isPlaying ? '· ▶' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileActiveDeck('B')}
                  aria-pressed={mobileActiveDeck === 'B'}
                  className={`flex-1 py-2.5 min-h-[44px] rounded-lg text-xs font-bold transition-colors ${
                    mobileActiveDeck === 'B'
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Plato B {deckB.isPlaying ? '· ▶' : ''}
                </button>
              </div>

              {/* Left Turntable — Deck A */}
              <div
                className={`order-3 md:order-2 xl:order-1 xl:col-span-3 flex-col ${
                  mobileActiveDeck === 'A' ? 'flex' : 'hidden md:flex'
                }`}
              >
                <TurntableDeck
                  density={viewDensity}
                  deck={deckA}
                  otherEffectiveBpm={effectiveBpmB}
                  otherCamelotKey={deckB.track?.camelotKey}
                  isOnAir={dominantDeck === 'A'}
                  externalScratchPulse={externalScratchPulseA}
                  onTogglePlay={() => togglePlayDeck('A')}
                  onCue={() => handleCue('A')}
                  onSetCueHere={() => handleSetCueHere('A')}
                  onSeek={(sec) => handleSeek('A', sec)}
                  onNudge={(delta) => handleNudge('A', delta)}
                  onSyncBpm={() => handleSyncBpm('A')}
                  onChangePlaybackRate={(rate) => handleChangePlaybackRate('A', rate)}
                  onChangeEq={(eq) => handleChangeEq('A', eq)}
                  onTriggerHotCue={(slot) => handleTriggerHotCue('A', slot)}
                  onClearHotCue={(slot) => handleClearHotCue('A', slot)}
                  onToggleAutoLoop={(beats) => handleToggleAutoLoop('A', beats)}
                  onStepLoopBeats={(dir) => handleStepLoopBeats('A', dir)}
                  onScratchChange={(st) =>
                    setScratchState({
                      deck: st.active ? 'A' : null,
                      active: st.active,
                      intensity: st.intensity,
                      direction: st.direction,
                    })
                  }
                  onFindAlternativeVersion={
                    deckA.track
                      ? () => {
                          setActiveDockTab('musica');
                          void handleSearchYouTube(`${deckA.track!.artist} ${deckA.track!.title} audio`);
                          window.setTimeout(() => {
                            document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth' });
                          }, 40);
                        }
                      : undefined
                  }
                />
              </div>

              {/* Right Turntable — Deck B */}
              <div
                className={`order-4 md:order-3 xl:order-3 xl:col-span-3 flex-col ${
                  mobileActiveDeck === 'B' ? 'flex' : 'hidden md:flex'
                }`}
              >
                <TurntableDeck
                  density={viewDensity}
                  deck={deckB}
                  otherEffectiveBpm={effectiveBpmA}
                  otherCamelotKey={deckA.track?.camelotKey}
                  isOnAir={dominantDeck === 'B'}
                  externalScratchPulse={externalScratchPulseB}
                  onTogglePlay={() => togglePlayDeck('B')}
                  onCue={() => handleCue('B')}
                  onSetCueHere={() => handleSetCueHere('B')}
                  onSeek={(sec) => handleSeek('B', sec)}
                  onNudge={(delta) => handleNudge('B', delta)}
                  onSyncBpm={() => handleSyncBpm('B')}
                  onChangePlaybackRate={(rate) => handleChangePlaybackRate('B', rate)}
                  onChangeEq={(eq) => handleChangeEq('B', eq)}
                  onTriggerHotCue={(slot) => handleTriggerHotCue('B', slot)}
                  onClearHotCue={(slot) => handleClearHotCue('B', slot)}
                  onToggleAutoLoop={(beats) => handleToggleAutoLoop('B', beats)}
                  onStepLoopBeats={(dir) => handleStepLoopBeats('B', dir)}
                  onScratchChange={(st) =>
                    setScratchState({
                      deck: st.active ? 'B' : null,
                      active: st.active,
                      intensity: st.intensity,
                      direction: st.direction,
                    })
                  }
                  onFindAlternativeVersion={
                    deckB.track
                      ? () => {
                          setActiveDockTab('musica');
                          void handleSearchYouTube(`${deckB.track!.artist} ${deckB.track!.title} audio`);
                          window.setTimeout(() => {
                            document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth' });
                          }, 40);
                        }
                      : undefined
                  }
                />
              </div>
            </>
          )}
        </div>

        {/* DJ Command Bar & Modular Workspace Dock — hidden in Modo Karaoke Fácil for visual calm */}
        {!isSimpleKaraoke && (
          <>
            <StreamDeckPadBar
              autoMixEnabled={autoMix.enabled}
              karaokeEnabled={karaokeEnabled}
              titlesEnabled={titlesEnabled}
              showTvVisualizer={showTvVisualizer}
              micActive={micActive}
              masterMuted={masterMuted}
              tvConnected={tvConnected}
              qrOnStageVisible={qrOnStageVisible}
              viewerCount={viewerCount}
              waitingSingersCount={waitingSingersCount}
              activeFx={activeFx}
              scratchWaxPreset={scratchWaxPreset}
              transitionMode={transitionMode}
              transitionSeconds={autoMix.transitionSeconds}
              isAutoTransitioning={isAutoTransitioning}
              audioInputSource={audioInputSource}
              visualizerStyle={visualizerStyle}
              karaokeSize={karaokeSize}
              karaokeSyncOffset={karaokeSyncOffset}
              onMixNow={handleStreamDeckMixNow}
              onToggleAutoMix={handleToggleAutoMix}
              onToggleKaraoke={() => setKaraokeEnabled((v) => !v)}
              onToggleTitles={handleToggleTitles}
              onToggleVisualizer={() => setShowTvVisualizer((v) => !v)}
              onTriggerFx={handleTriggerFx}
              onCycleScratchWax={handleCycleScratchWax}
              onChangeTransitionMode={handleChangeTransitionMode}
              onChangeTransitionSeconds={(sec) =>
                setAutoMix((prev) => ({ ...prev, transitionSeconds: sec }))
              }
              onOpenCastModal={() => setCastModalOpen(true)}
              onOpenAudienceQrModal={() => setAudienceModalOpen(true)}
              onToggleMic={() => void handleToggleMic()}
              onToggleMasterMute={() => setMasterMuted((m) => !m)}
              onSelectAudioInputSource={(src) => void handleSelectAudioInputSource(src)}
              onSelectVisualizerStyle={setVisualizerStyle}
              onOpenTournament={() => handleEnterSimpleKaraoke('torneo')}
              onEnterSimpleKaraoke={() => handleEnterSimpleKaraoke('cantar')}
              onLaunchNextSinger={handleLaunchNextSinger}
              onChangeKaraokeSize={setKaraokeSize}
              onChangeKaraokeSyncOffset={setKaraokeSyncOffset}
            />

            <section
              id="workspace-dock"
              aria-label="Estación modular de música, efectos, AutoMix y karaoke"
              data-testid="workspace-dock"
              className="flex flex-col gap-3"
            >
              <div
                role="tablist"
                aria-label="Herramientas de cabina"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 rounded-2xl bg-[#111520] border border-slate-800/90"
              >
            <button
              type="button"
              role="tab"
              aria-selected={activeDockTab === 'musica'}
              data-testid="dock-tab-musica"
              onClick={() => {
                setActiveDockTab('musica');
                setActiveSection('biblioteca');
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeDockTab === 'musica'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Music2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Música YouTube</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeDockTab === 'fx'}
              data-testid="dock-tab-fx"
              onClick={() => {
                setActiveDockTab('fx');
                setActiveSection('cabina');
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeDockTab === 'fx'
                  ? 'bg-sky-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Sliders className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Efectos y Pad XY</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeDockTab === 'automix'}
              data-testid="dock-tab-automix"
              onClick={() => {
                setActiveDockTab('automix');
                setActiveSection('automix');
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeDockTab === 'automix'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>AutoMix Pro{autoMix.enabled ? ' · ON' : ''}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeDockTab === 'karaoke'}
              data-testid="dock-tab-karaoke"
              onClick={() => {
                setActiveDockTab('karaoke');
                setActiveSection('karaoke');
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                activeDockTab === 'karaoke'
                  ? 'bg-emerald-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Mic2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Karaoke, Mic y TV{waitingSingersCount > 0 ? ` (${waitingSingersCount})` : ''}
              </span>
            </button>
          </div>

          {activeDockTab === 'musica' && (
            <LibraryDock
              activeTab={libraryTab}
              onChangeTab={setLibraryTab}
              catalogTracks={startupSession.catalogOrder}
              searchResults={searchResults}
              searchSource={searchSource}
              lastSearchQuery={lastSearchQuery}
              searchTotalBeforeFilter={searchTotalBeforeFilter}
              onlyLyricsFilter={onlyLyricsFilter}
              onToggleOnlyLyricsFilter={handleToggleOnlyLyricsFilter}
              isSearching={isSearching}
              searchError={searchError}
              onSearchYouTube={handleSearchYouTube}
              onResolveUrl={handleResolveUrl}
              isResolvingUrl={isResolvingUrl}
              urlError={urlError}
              urlSuccessMsg={urlSuccessMsg}
              queue={queue}
              onLoadDeck={(deck, track) => loadTrackIntoDeck(deck, track, false)}
              onAddToQueue={(track) => setQueue((prev) => [...prev, track])}
              onRemoveFromQueue={(idx) =>
                setQueue((prev) => prev.filter((_, i) => i !== idx))
              }
              onClearQueue={() => setQueue([])}
              onSelectForSinger={(track) => {
                setSelectedSingerDraftTrack(track);
                setKaraokeStudioTab('cantantes');
                setActiveDockTab('karaoke');
              }}
              activeVideoIdA={deckA.track?.videoId}
              activeVideoIdB={deckB.track?.videoId}
              autoMixActiveSource={autoMix.source}
              autoMixActiveLabel={activeAutoMixLabel}
              autoMixActiveTracks={activeAutoMixDisplayTracks}
              nextAutoMixVideoId={nextAutoMixPreview?.videoId ?? null}
              onOpenAutoMixTab={() => setActiveDockTab('automix')}
              onSwitchAutoMixToQueue={() =>
                setAutoMix((prev) => ({ ...prev, source: 'playlist' }))
              }
              onRemoveFromActiveAutoMix={handleRemoveTrackFromActiveAutoMix}
            />
          )}

          {activeDockTab === 'fx' && (
            <FxPadDeck
              activeFx={activeFx}
              xyPad={xyPad}
              xyPadMode={xyPadMode}
              liveDeckAudioActive={audioInputSource === 'tab_audio'}
              scratchWaxPreset={scratchWaxPreset}
              onChangeScratchWaxPreset={handleChangeScratchWaxPreset}
              onEnableLiveDeckAudio={() => void handleSelectAudioInputSource('tab_audio')}
              onChangeXyPadMode={handleChangeXyPadMode}
              onTriggerFx={handleTriggerFx}
              onHoldFxStart={handleHoldFxStart}
              onHoldFxEnd={handleHoldFxEnd}
              onXyPadChange={handleXyPadChange}
            />
          )}

          {activeDockTab === 'automix' && (
            <AutoMixPanel
              config={autoMix}
              liveStatus={autoMixLiveStatus}
              activeTrackLabel={
                activeDeckState.track
                  ? `${activeDeckState.track.artist} — ${activeDeckState.track.title}`
                  : null
              }
              activeListTitle={activeAutoMixLabel}
              activeTracks={activeAutoMixDisplayTracks}
              activeVideoIdA={deckA.track?.videoId}
              activeVideoIdB={deckB.track?.videoId}
              sessionPlayedIds={sessionPlayedIds}
              queueCount={queue.length}
              customPoolCount={customRadioPool.length}
              customRadioStatus={customRadioStatus}
              customRadioIsWarning={customRadioIsWarning}
              savedAutoLists={savedAutoLists}
              sessionPlayedCount={sessionPlayedIds.length}
              unplayedInStyleCount={unplayedInStyleCount}
              nextTrackPreview={nextAutoMixPreview}
              isTransitioning={isAutoTransitioning}
              isLoadingStyle={isLoadingStylePool}
              isLoadingCustomRadio={isLoadingCustomRadio}
              canLoadMoreTracks={
                autoMix.source === 'rockola' ||
                autoMix.source === 'style' ||
                autoMix.source === 'bpm_range' ||
                (autoMix.source === 'custom_radio' && Boolean(autoMix.customRadioSeed))
              }
              onToggleEnabled={handleToggleAutoMix}
              onSelectPreset={handleSelectAutoMixPreset}
              onChangeEnergyCurve={handleChangeEnergyCurve}
              onToggleOption={handleToggleAutoMixOption}
              onResetSessionHistory={handleResetSessionHistory}
              onChangeSource={(source: AutoMixSource) => {
                setAutoMix((prev) => ({ ...prev, source }));
                if (source === 'bpm_range' && customRadioPoolRef.current.length === 0) {
                  void fetchCustomRadioTracks({
                    mode: 'bpm',
                    bpmMin: autoMixRef.current.bpmMin,
                    bpmMax: autoMixRef.current.bpmMax,
                    append: false,
                  });
                } else if (source === 'rockola' && rockolaSimilarPoolRef.current.length === 0) {
                  void fetchRockolaSimilarTracks(false);
                }
              }}
              onChangeStyle={handleChangeAutoMixStyle}
              onGenerateCustomRadio={handleGenerateCustomRadio}
              onRadioFromActiveTrack={handleRadioFromActiveTrack}
              onApplyBpmRange={handleApplyBpmRange}
              onSaveCustomAutoList={handleSaveCustomAutoList}
              onRemoveSavedAutoList={handleRemoveSavedAutoList}
              onSendAutoListToQueue={handleSendAutoListToQueue}
              onChangeTriggerBeforeEnd={(sec) =>
                setAutoMix((prev) => ({ ...prev, triggerBeforeEndSec: sec }))
              }
              onMixNextNow={triggerAutoMixNext}
              onLoadDeck={(deck, track) => loadTrackIntoDeck(deck, track, false)}
              onRemoveTrackFromActiveList={handleRemoveTrackFromActiveAutoMix}
              onLoadMoreTracks={handleLoadMoreAutoMixTracks}
              rockolaQueue={audienceState.rockolaQueue}
              rockolaHistory={audienceState.rockolaHistory}
              rockolaSimilarPool={rockolaSimilarPool}
              isLoadingRockolaSimilar={isLoadingRockolaSimilar}
              onRefreshRockolaSimilar={() => void fetchRockolaSimilarTracks(false)}
              onRemoveRockolaRequest={(requestId) =>
                void syncAudienceConsoleAction({ action: 'remove_rockola', requestId })
              }
              onOpenAudienceQrModal={() => setAudienceModalOpen(true)}
            />
          )}

          {activeDockTab === 'karaoke' && (
            <KaraokeStudioPanel
              activeTab={karaokeStudioTab}
              onChangeTab={setKaraokeStudioTab}
              singerQueue={singerQueue}
              availableTracks={availableTracksForSingers}
              selectedDraftTrack={selectedSingerDraftTrack}
              onSelectDraftTrack={setSelectedSingerDraftTrack}
              onAddSinger={handleAddSinger}
              onRemoveSinger={handleRemoveSinger}
              onMoveSinger={handleMoveSinger}
              onLaunchSinger={handleLaunchSinger}
              onLaunchNextSinger={handleLaunchNextSinger}
              autoAnnounceSingers={autoAnnounceSingers}
              onToggleAutoAnnounceSingers={() => setAutoAnnounceSingers((v) => !v)}
              applauseEnabled={applauseEnabled}
              onToggleApplause={handleToggleApplause}
              onSearchKaraokeQuery={(q) => {
                setActiveDockTab('musica');
                void handleSearchYouTube(q);
              }}
              onlyLyricsFilter={onlyLyricsFilter}
              onToggleOnlyLyricsFilter={handleToggleOnlyLyricsFilter}
              micActive={micActive}
              micError={micError}
              micSettings={micSettings}
              micLevelPct={micLevelPct}
              onToggleMic={() => void handleToggleMic()}
              onChangeMicSettings={handleChangeMicSettings}
              onApplyMicPreset={handleApplyMicPreset}
              roomId={roomId}
              tvConnected={tvConnected}
              showTvVisualizer={showTvVisualizer}
              onToggleTvVisualizer={() => setShowTvVisualizer((v) => !v)}
              karaokeEnabled={karaokeEnabled}
              onToggleKaraoke={() => setKaraokeEnabled((v) => !v)}
              titlesEnabled={titlesEnabled}
              onToggleTitles={handleToggleTitles}
              onOpenCastModal={() => setCastModalOpen(true)}
            />
          )}
        </section>
          </>
        )}
      </main>

      {!isEmbedded && (
        <footer className="border-t border-slate-900 py-4 px-4 sm:px-6 text-xs text-slate-500">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>MixTube DJ — Sala {roomId} · Mezcla de audio, video, Karaoke y Cast</span>
            <span>Atajos: Q (Play A) · P (Play B) · ←/→ (Crossfader) · 1–8 (Cue Pads)</span>
          </div>
        </footer>
      )}

      {/* Compact Sticky Mobile Bottom Thumb Navigation (<= 7% viewport height, touch-ergonomic) */}
      {!isEmbedded && (
        <nav
          aria-label="Navegación rápida móvil"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#090B10]/95 backdrop-blur-md border-t border-slate-800/90 grid grid-cols-5 px-1"
        >
          <button
            type="button"
            onClick={() => handleSelectSection('cabina')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeSection === 'cabina' ? 'text-amber-300' : 'text-slate-400'
            }`}
          >
            <Disc3 className="w-4 h-4" aria-hidden="true" />
            <span>Cabina</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('biblioteca')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeDockTab === 'musica' && activeSection === 'biblioteca'
                ? 'text-amber-300'
                : 'text-slate-400'
            }`}
          >
            <Music2 className="w-4 h-4" aria-hidden="true" />
            <span>Música</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveDockTab('fx');
              document.getElementById('workspace-dock')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              activeDockTab === 'fx' ? 'text-sky-300' : 'text-slate-400'
            }`}
          >
            <Sliders className="w-4 h-4" aria-hidden="true" />
            <span>FX</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('automix')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              autoMix.enabled ? 'text-amber-300' : 'text-slate-400'
            }`}
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>AutoMix</span>
          </button>
          <button
            type="button"
            onClick={() => setCastModalOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
              tvConnected ? 'text-emerald-300' : 'text-slate-300'
            }`}
          >
            <Cast className="w-4 h-4" aria-hidden="true" />
            <span>Cast</span>
          </button>
        </nav>
      )}

      <CastProjectionModal
        open={castModalOpen}
        onClose={() => setCastModalOpen(false)}
        roomId={roomId}
        tvConnected={tvConnected}
        viewerCount={viewerCount}
        showTvVisualizer={showTvVisualizer}
        onToggleTvVisualizer={() => setShowTvVisualizer((v) => !v)}
        karaokeEnabled={karaokeEnabled}
        onToggleKaraoke={() => setKaraokeEnabled((v) => !v)}
        titlesEnabled={titlesEnabled}
        onToggleTitles={handleToggleTitles}
        castPhase={castPhase}
        castFeedback={castFeedback}
        onStartDirectCast={() => void startDirectCast()}
        onStopDirectCast={() => stopDirectCast('Sesión Cast desconectada.', 'idle')}
      />

      <AudienceQrModal
        open={audienceModalOpen}
        onClose={() => setAudienceModalOpen(false)}
        roomId={roomId}
        audienceState={audienceState}
        qrOnStageVisible={qrOnStageVisible}
        onToggleQrOnStage={() => setQrOnStageVisible((prev) => !prev)}
        onToggleAcceptingRequests={() =>
          void syncAudienceConsoleAction({
            action: 'set_status',
            acceptingRequests: !audienceState.acceptingRequests,
          })
        }
        rockolaAutoMixActive={autoMix.enabled && autoMix.source === 'rockola'}
        onActivateRockolaAutoMix={() => {
          handleActivateRockolaAutoMix();
          setActiveDockTab('automix');
          setAudienceModalOpen(false);
        }}
        karaokeModeActive={isKaraokeModeActive}
        onSwitchToKaraokeMode={() => handleEnterSimpleKaraoke('cantar')}
        onLoadRockolaTrackToDeck={(deck, track) => loadTrackIntoDeck(deck, track, false)}
        onRemoveRockolaRequest={(requestId) =>
          void syncAudienceConsoleAction({ action: 'remove_rockola', requestId })
        }
        onClearRockolaQueue={() =>
          void syncAudienceConsoleAction({ action: 'clear_rockola_queue' })
        }
        onRemoveKaraokeRequest={(requestId) =>
          void syncAudienceConsoleAction({ action: 'remove_karaoke', requestId })
        }
      />

      <QuickGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}

export default function App() {
  return <MixTubeBoothModule />;
}

