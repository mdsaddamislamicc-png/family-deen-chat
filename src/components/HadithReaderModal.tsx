import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  Download,
  Flag,
  Gauge,
  HardDrive,
  Info,
  Loader2,
  Pause,
  Pencil,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Send,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  popNavStep,
  pushUniqueNavStep,
  resolveReaderDrawerBackAction,
  useBackHandler,
} from '../lib/backNavigation';
import {
  isNativeTtsAvailable,
  setNativeBackgroundSession,
  speakNativeTts,
  stopNativeTts,
} from '../lib/capacitorBridge';
import { formatBytesCompact } from '../lib/mediaOptimization';
import {
  FamilyProfile,
  isSuperAdminMenuAuthorized,
  supabase,
} from '../lib/supabase';
import {
  getBookSections,
  getHadithBookMeta,
  getSectionMeta,
  HADITH_BOOKS,
  HadithBookId,
  HadithBookMeta,
  HadithJumpTarget,
  HadithSectionMeta,
  HadithSectionSearchMatch,
  parseHadithJumpQuery,
  searchHadithBooks,
  searchHadithCatalog,
} from '../lib/hadithCatalog';
import {
  buildHadithTtsUrl,
  downloadChapterAudioForOffline,
  getCachedHadithAudioUrl,
  HadithChapterData,
  HadithEntry,
  HadithKeywordSearchHit,
  HadithPlaybackMode,
  HadithTranslationProgress,
  listOfflineHadithChapters,
  loadChapterProgressive,
  OfflineCachedHadithSummary,
  prioritizeChapterHadith,
  readHadithPrefs,
  removeChapterOfflineAudio,
  saveAdminVerifiedHadithTranslation,
  searchOfflineHadithKeyword,
  translatePriorityHadithBatch,
  writeHadithPrefs,
} from '../lib/hadithService';

export interface HadithCorrectionReportPayload {
  bookId: HadithBookId;
  bookEnglishName: string;
  sectionNumber: number;
  sectionTitle: string;
  hadithNumber: number;
  currentHindiText: string;
  comment: string;
}

interface HadithReaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotifyToast?: (message: string) => void;
  currentUser?: FamilyProfile | null;
  isSuperAdmin?: boolean;
  onSubmitHadithCorrection?: (
    payload: HadithCorrectionReportPayload
  ) => Promise<{ ok: boolean; error?: string }>;
}

type PlaybackStatus =
  | 'idle'
  | 'playing_arabic'
  | 'pausing_between'
  | 'playing_hindi'
  | 'paused';

type LoopMode = 'off' | 'hadith' | 'chapter';

const SPEED_OPTIONS = [0.85, 1, 1.25, 1.5] as const;
const BOTH_MODE_PAUSE_MS = 2500;
const HADITH_GTX_CACHE_KEY = 'fdc_hadith_hi_gtx_cache_v1';
const MAX_HADITH_GTX_CACHE_ENTRIES = 450;

function buildHadithCacheKey(
  bookId: HadithBookId,
  sectionNumber: number,
  hadithNumber: number
): string {
  return `${bookId}:${sectionNumber}:${hadithNumber}`;
}

/**
 * Returns true only when text is genuinely written in Devanagari Hindi script (`\u0900-\u097F`)
 * rather than English (Latin) or Arabic script.
 */
function isDevanagariHindiText(text: string | null | undefined): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  const devanagariCount = (trimmed.match(/[\u0900-\u097F]/g) || []).length;
  if (devanagariCount === 0) return false;
  const latinCount = (trimmed.match(/[A-Za-z]/g) || []).length;
  if (latinCount === 0) return true;
  return devanagariCount > latinCount;
}

function getHadithTranslationSourceText(hadith: HadithEntry): string {
  const en = (hadith.englishText || '').replace(/\s+/g, ' ').trim();
  if (en) return en;
  const hi = (hadith.hindiText || '').replace(/\s+/g, ' ').trim();
  if (hi && !isDevanagariHindiText(hi)) return hi;
  return (hadith.arabicText || '').replace(/\s+/g, ' ').trim();
}

function readHadithGtxCache(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(HADITH_GTX_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && isDevanagariHindiText(v)) {
        clean[k] = v.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeHadithGtxCache(cache: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(cache);
    let toStore = cache;
    if (keys.length > MAX_HADITH_GTX_CACHE_ENTRIES) {
      const keepKeys = keys.slice(keys.length - MAX_HADITH_GTX_CACHE_ENTRIES);
      toStore = {};
      for (const k of keepKeys) {
        toStore[k] = cache[k];
      }
    }
    try {
      window.localStorage.setItem(HADITH_GTX_CACHE_KEY, JSON.stringify(toStore));
    } catch {
      // Trim to most recent 180 entries if Android WebView storage quota is tight
      const trimmedKeys = Object.keys(toStore).slice(-180);
      const smaller: Record<string, string> = {};
      for (const k of trimmedKeys) {
        smaller[k] = toStore[k];
      }
      window.localStorage.setItem(HADITH_GTX_CACHE_KEY, JSON.stringify(smaller));
    }
  } catch {
    // Ignore storage failures in restricted WebViews
  }
}

function splitTextForGtx(text: string, maxChunkLen = 1100): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLen) return [normalized];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    if (normalized.length - cursor <= maxChunkLen) {
      const tail = normalized.slice(cursor).trim();
      if (tail) chunks.push(tail);
      break;
    }
    const windowEnd = cursor + maxChunkLen;
    let splitAt = -1;
    for (let i = windowEnd; i > cursor + Math.floor(maxChunkLen * 0.45); i -= 1) {
      const ch = normalized[i - 1];
      if (
        ch === '.' ||
        ch === '?' ||
        ch === '!' ||
        ch === ';' ||
        ch === '।' ||
        ch === '؟'
      ) {
        splitAt = i;
        break;
      }
    }
    if (splitAt === -1) {
      const spaceIdx = normalized.lastIndexOf(' ', windowEnd);
      splitAt = spaceIdx > cursor + 200 ? spaceIdx : windowEnd;
    }
    const part = normalized.slice(cursor, splitAt).trim();
    if (part) chunks.push(part);
    cursor = splitAt;
    while (cursor < normalized.length && normalized[cursor] === ' ') {
      cursor += 1;
    }
  }
  return chunks;
}

async function translateTextToHindiViaGtx(
  sourceText: string,
  signal?: AbortSignal
): Promise<string | null> {
  const cleaned = sourceText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (isDevanagariHindiText(cleaned)) return cleaned;
  if (signal?.aborted) return null;

  const chunks = splitTextForGtx(cleaned, 1100);
  if (chunks.length === 0) return null;

  const translatedParts: string[] = [];
  for (const chunk of chunks) {
    if (signal?.aborted) return null;
    const reqController = new AbortController();
    const timeoutId = window.setTimeout(() => reqController.abort(), 14000);
    const onParentAbort = () => reqController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=hi&dt=t&q=${encodeURIComponent(
        chunk
      )}`;
      const resp = await fetch(url, {
        method: 'GET',
        signal: reqController.signal,
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as unknown;
      if (!Array.isArray(json) || !Array.isArray(json[0])) return null;
      const piece = (json[0] as unknown[])
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (!piece) return null;
      translatedParts.push(piece);
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  const combined = translatedParts.join(' ').replace(/\s+/g, ' ').trim();
  return isDevanagariHindiText(combined) ? combined : null;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

type BrowserNotifPermission = 'default' | 'granted' | 'denied' | 'unsupported';

function readNotificationPermission(): BrowserNotifPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

let cachedSilentGapWavUrl: string | null = null;

function getSilentGapWavUrl(durationMs: number): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  if (cachedSilentGapWavUrl) return cachedSilentGapWavUrl;

  try {
    const sampleRate = 8000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const numSamples = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
    const dataByteLength = numSamples * numChannels * (bitsPerSample / 8);
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    const writeAscii = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);

    const blob = new Blob([buffer], { type: 'audio/wav' });
    cachedSilentGapWavUrl = URL.createObjectURL(blob);
    return cachedSilentGapWavUrl;
  } catch {
    return null;
  }
}

const HadithEqualizerBars: React.FC<{ active: boolean }> = ({ active }) => (
  <span
    aria-hidden="true"
    className="inline-flex items-end gap-[2px] h-3.5 shrink-0"
  >
    <span
      className={`w-[3px] h-full rounded-full bg-[#15803D] ${
        active ? 'quran-eq-bar quran-eq-d1' : 'quran-eq-bar-paused'
      }`}
    />
    <span
      className={`w-[3px] h-full rounded-full bg-[#15803D] ${
        active ? 'quran-eq-bar quran-eq-d2' : 'quran-eq-bar-paused'
      }`}
    />
    <span
      className={`w-[3px] h-full rounded-full bg-[#15803D] ${
        active ? 'quran-eq-bar quran-eq-d3' : 'quran-eq-bar-paused'
      }`}
    />
    <span
      className={`w-[3px] h-full rounded-full bg-[#15803D] ${
        active ? 'quran-eq-bar quran-eq-d4' : 'quran-eq-bar-paused'
      }`}
    />
  </span>
);

export const HadithReaderModal: React.FC<HadithReaderModalProps> = ({
  isOpen,
  onClose,
  onNotifyToast,
  currentUser = null,
  isSuperAdmin = false,
  onSubmitHadithCorrection,
}) => {
  const initialPrefs = useMemo(() => readHadithPrefs(), []);
  const canSuperAdminVerify = Boolean(
    isSuperAdmin || (currentUser && isSuperAdminMenuAuthorized(currentUser))
  );

  const [selectedBookId, setSelectedBookId] = useState<HadithBookId>(
    initialPrefs.bookId
  );
  const [selectedSectionNum, setSelectedSectionNum] = useState<number>(
    initialPrefs.sectionNumber
  );
  const [chapterData, setChapterData] = useState<HadithChapterData | null>(
    null
  );
  const [loadingChapter, setLoadingChapter] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [translationProgress, setTranslationProgress] =
    useState<HadithTranslationProgress | null>(null);

  const [playbackMode, setPlaybackMode] = useState<HadithPlaybackMode>(
    initialPrefs.mode
  );
  const [playbackRate, setPlaybackRate] = useState<number>(
    initialPrefs.playbackRate
  );
  const [autoScroll, setAutoScroll] = useState<boolean>(
    initialPrefs.autoScroll
  );
  const [loopMode, setLoopMode] = useState<LoopMode>('off');

  const [activeHadithIndex, setActiveHadithIndex] = useState<number>(
    initialPrefs.hadithIndex
  );
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');
  const [pausedStep, setPausedStep] = useState<'arabic' | 'hindi'>('arabic');
  const [activeSoloTrack, setActiveSoloTrack] = useState<'ar' | 'hi' | null>(
    null
  );

  // Live search states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [offlineSearchHits, setOfflineSearchHits] = useState<
    HadithKeywordSearchHit[]
  >([]);
  const [searchingOffline, setSearchingOffline] = useState<boolean>(false);

  // Chapter drawer & offline cache states
  const [chapterDrawerOpen, setChapterDrawerOpen] = useState<boolean>(false);
  const [drawerFilter, setDrawerFilter] = useState<string>('');
  const [offlineSummaries, setOfflineSummaries] = useState<
    Record<string, OfflineCachedHadithSummary>
  >({});
  const [downloadingChapterKey, setDownloadingChapterKey] = useState<
    string | null
  >(null);
  const [offlineDownloadProgress, setOfflineDownloadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [notifPermission, setNotifPermission] =
    useState<BrowserNotifPermission>(() => readNotificationPermission());
  const [bgPlayTipOpen, setBgPlayTipOpen] = useState<boolean>(false);

  // Per-Hadith Correction Report & Super Admin Verify/Edit states
  const [reportingHadithNum, setReportingHadithNum] = useState<number | null>(
    null
  );
  const [reportCommentDraft, setReportCommentDraft] = useState<string>('');
  const [submittingReport, setSubmittingReport] = useState<boolean>(false);
  const [editingHadithNum, setEditingHadithNum] = useState<number | null>(null);
  const [editHindiDraft, setEditHindiDraft] = useState<string>('');
  const [savingVerifiedEdit, setSavingVerifiedEdit] = useState<boolean>(false);

  const [localHindiMap, setLocalHindiMap] = useState<Record<string, string>>(
    () => readHadithGtxCache()
  );
  const [gtxTranslatingKeys, setGtxTranslatingKeys] = useState<
    Record<string, boolean>
  >({});
  const [gtxFailedKeys, setGtxFailedKeys] = useState<Record<string, boolean>>(
    {}
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const activeGapCancelRef = useRef<(() => void) | null>(null);
  const activeTrackCancelRef = useRef<(() => void) | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const playSessionIdRef = useRef<number>(0);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const chapterAbortRef = useRef<AbortController | null>(null);
  const gtxChapterAbortRef = useRef<AbortController | null>(null);
  const inFlightGtxRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const localHindiMapRef = useRef<Record<string, string>>(localHindiMap);
  localHindiMapRef.current = localHindiMap;
  const loadSessionIdRef = useRef<number>(0);
  const pendingJumpHadithNumRef = useRef<number | null>(null);
  const hadithCardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const playbackModeRef = useRef<HadithPlaybackMode>(playbackMode);
  playbackModeRef.current = playbackMode;
  const playbackRateRef = useRef<number>(playbackRate);
  playbackRateRef.current = playbackRate;
  const autoScrollRef = useRef<boolean>(autoScroll);
  autoScrollRef.current = autoScroll;
  const loopModeRef = useRef<LoopMode>(loopMode);
  loopModeRef.current = loopMode;
  const chapterDataRef = useRef<HadithChapterData | null>(chapterData);
  chapterDataRef.current = chapterData;
  const playbackStatusRef = useRef<PlaybackStatus>(playbackStatus);
  playbackStatusRef.current = playbackStatus;
  const translationProgressRef = useRef<HadithTranslationProgress | null>(
    translationProgress
  );
  translationProgressRef.current = translationProgress;

  const stopAllAudio = useCallback(() => {
    playSessionIdRef.current += 1;
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (activeGapCancelRef.current) {
      const cancelGap = activeGapCancelRef.current;
      activeGapCancelRef.current = null;
      cancelGap();
    }
    if (activeTrackCancelRef.current) {
      const cancelTrack = activeTrackCancelRef.current;
      activeTrackCancelRef.current = null;
      cancelTrack();
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.loop = false;
      audioRef.current.volume = 1;
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
    }
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    if (isNativeTtsAvailable()) {
      void stopNativeTts();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synthesis cancellation errors
      }
    }
    setActiveSoloTrack(null);
    setPlaybackStatus('idle');
  }, []);

  const chapterDrawerOpenRef = useRef<boolean>(chapterDrawerOpen);
  chapterDrawerOpenRef.current = chapterDrawerOpen;
  const chapterHistoryRef = useRef<string[]>([]);
  const canStepBackToChapterListRef = useRef<boolean>(false);
  const closeOnDrawerBackRef = useRef<boolean>(false);

  const handleCloseModal = useCallback(() => {
    stopAllAudio();
    chapterHistoryRef.current = [];
    canStepBackToChapterListRef.current = false;
    closeOnDrawerBackRef.current = false;
    setChapterDrawerOpen(false);
    setSearchFocused(false);
    setBgPlayTipOpen(false);
    onClose();
  }, [onClose, stopAllAudio]);

  const handleStepBack = useCallback(() => {
    const action = resolveReaderDrawerBackAction({
      drawerOpen: chapterDrawerOpenRef.current,
      canStepBackToList: canStepBackToChapterListRef.current,
      closeOnDrawerBack: closeOnDrawerBackRef.current,
      historyLength: chapterHistoryRef.current.length,
    });

    if (action === 'close_drawer') {
      closeOnDrawerBackRef.current = false;
      setChapterDrawerOpen(false);
      return;
    }
    if (action === 'open_list') {
      canStepBackToChapterListRef.current = false;
      closeOnDrawerBackRef.current = true;
      setChapterDrawerOpen(true);
      return;
    }
    if (action === 'pop_history') {
      const { popped, next } = popNavStep(chapterHistoryRef.current);
      chapterHistoryRef.current = next;
      if (popped) {
        const sepIdx = popped.indexOf(':');
        if (sepIdx > 0) {
          const prevBookId = popped.slice(0, sepIdx) as HadithBookId;
          const prevSectionNum = Number(popped.slice(sepIdx + 1));
          if (
            Number.isFinite(prevSectionNum) &&
            (prevBookId !== selectedBookId ||
              prevSectionNum !== selectedSectionNum)
          ) {
            stopAllAudio();
            setSearchFocused(false);
            setSearchQuery('');
            setDrawerFilter('');
            pendingJumpHadithNumRef.current = null;
            setActiveHadithIndex(0);
            setSelectedBookId(prevBookId);
            setSelectedSectionNum(prevSectionNum);
            return;
          }
        }
      }
    }
    handleCloseModal();
  }, [handleCloseModal, selectedBookId, selectedSectionNum, stopAllAudio]);

  // Back Navigation Integration matching QuranReaderModal (32 / 31 / 30 / 28, zero loop)
  useBackHandler(isOpen && chapterDrawerOpen, handleStepBack, 32);
  useBackHandler(
    isOpen && bgPlayTipOpen,
    () => setBgPlayTipOpen(false),
    31
  );
  useBackHandler(
    isOpen && searchFocused && searchQuery.trim().length > 0,
    () => {
      setSearchFocused(false);
      setSearchQuery('');
    },
    30
  );
  useBackHandler(isOpen, handleStepBack, 28);

  // Persist reading position & preferences locally
  useEffect(() => {
    writeHadithPrefs({
      bookId: selectedBookId,
      sectionNumber: selectedSectionNum,
      hadithIndex: activeHadithIndex,
      mode: playbackMode,
      playbackRate,
      autoScroll,
    });
  }, [
    selectedBookId,
    selectedSectionNum,
    activeHadithIndex,
    playbackMode,
    playbackRate,
    autoScroll,
  ]);

  const refreshOfflineSummaries = useCallback(async () => {
    const list = await listOfflineHadithChapters();
    const map: Record<string, OfflineCachedHadithSummary> = {};
    for (const item of list) {
      map[item.key] = item;
    }
    setOfflineSummaries(map);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refreshOfflineSummaries();
  }, [isOpen, refreshOfflineSummaries]);

  useEffect(() => {
    if (!isOpen) {
      stopAllAudio();
      loadSessionIdRef.current += 1;
      chapterAbortRef.current?.abort();
      chapterAbortRef.current = null;
      gtxChapterAbortRef.current?.abort();
      gtxChapterAbortRef.current = null;
      setTranslationProgress(null);
    }
  }, [isOpen, stopAllAudio]);

  useEffect(() => {
    return () => {
      stopAllAudio();
      downloadAbortRef.current?.abort();
      chapterAbortRef.current?.abort();
      gtxChapterAbortRef.current?.abort();
    };
  }, [stopAllAudio]);

  useEffect(() => {
    if (audioRef.current && playbackStatus !== 'pausing_between') {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, playbackStatus]);

  useEffect(() => {
    if (!isOpen) return;
    setNotifPermission(readNotificationPermission());
  }, [isOpen]);

  const getResolvedHindiText = useCallback(
    (
      bookId: HadithBookId,
      sectionNum: number,
      hadith: HadithEntry,
      mapOverride?: Record<string, string>
    ): string => {
      if (hadith.adminVerified && isDevanagariHindiText(hadith.hindiText)) {
        return hadith.hindiText.trim();
      }
      if (isDevanagariHindiText(hadith.hindiText)) {
        return hadith.hindiText.trim();
      }
      const cacheKey = buildHadithCacheKey(
        bookId,
        sectionNum,
        hadith.hadithNumber
      );
      const cached = (mapOverride ?? localHindiMapRef.current)[cacheKey];
      if (isDevanagariHindiText(cached)) {
        return cached.trim();
      }
      return '';
    },
    []
  );

  const ensureHadithHindiText = useCallback(
    async (
      bookId: HadithBookId,
      sectionNum: number,
      hadith: HadithEntry,
      signal?: AbortSignal
    ): Promise<string | null> => {
      const existing = getResolvedHindiText(bookId, sectionNum, hadith);
      if (existing) return existing;

      const sourceText = getHadithTranslationSourceText(hadith);
      if (!sourceText) return null;

      const cacheKey = buildHadithCacheKey(
        bookId,
        sectionNum,
        hadith.hadithNumber
      );
      const pending = inFlightGtxRef.current.get(cacheKey);
      if (pending) {
        return pending;
      }

      setGtxTranslatingKeys((prev) =>
        prev[cacheKey] ? prev : { ...prev, [cacheKey]: true }
      );
      setGtxFailedKeys((prev) => {
        if (!prev[cacheKey]) return prev;
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });

      const task = (async (): Promise<string | null> => {
        try {
          const translated = await translateTextToHindiViaGtx(sourceText, signal);
          if (translated && isDevanagariHindiText(translated)) {
            const nextMap = {
              ...localHindiMapRef.current,
              [cacheKey]: translated,
            };
            localHindiMapRef.current = nextMap;
            writeHadithGtxCache(nextMap);
            setLocalHindiMap(nextMap);

            const targetChapterKey = `${bookId}:${sectionNum}`;
            setChapterData((prev) => {
              if (!prev || prev.key !== targetChapterKey) return prev;
              let changed = false;
              const nextHadiths = prev.hadiths.map((item) => {
                if (
                  item.hadithNumber === hadith.hadithNumber &&
                  !isDevanagariHindiText(item.hindiText)
                ) {
                  changed = true;
                  return { ...item, hindiText: translated };
                }
                return item;
              });
              return changed ? { ...prev, hadiths: nextHadiths } : prev;
            });
            return translated;
          }
          if (!signal?.aborted) {
            setGtxFailedKeys((prev) => ({ ...prev, [cacheKey]: true }));
          }
          return null;
        } finally {
          inFlightGtxRef.current.delete(cacheKey);
          setGtxTranslatingKeys((prev) => {
            if (!prev[cacheKey]) return prev;
            const next = { ...prev };
            delete next[cacheKey];
            return next;
          });
        }
      })();

      inFlightGtxRef.current.set(cacheKey, task);
      return task;
    },
    [getResolvedHindiText]
  );

  const requestHadithTranslationPriority = useCallback(
    (bookId: HadithBookId, sectionNum: number, hadithNumber: number) => {
      const targetKey = `${bookId}:${sectionNum}`;
      prioritizeChapterHadith(bookId, sectionNum, hadithNumber);

      const currentData = chapterDataRef.current;
      const targetEntry =
        currentData && currentData.key === targetKey
          ? currentData.hadiths.find((h) => h.hadithNumber === hadithNumber)
          : undefined;
      if (
        targetEntry &&
        !getResolvedHindiText(bookId, sectionNum, targetEntry) &&
        getHadithTranslationSourceText(targetEntry)
      ) {
        void ensureHadithHindiText(bookId, sectionNum, targetEntry);
      }

      const isIdle = !translationProgressRef.current?.isTranslating;
      if (
        isIdle &&
        currentData &&
        currentData.key === targetKey &&
        currentData.hadiths.some(
          (h) =>
            h.hadithNumber === hadithNumber &&
            !isDevanagariHindiText(h.hindiText) &&
            h.englishText.trim()
        )
      ) {
        const sessionAtStart = loadSessionIdRef.current;
        void translatePriorityHadithBatch(
          currentData,
          hadithNumber,
          chapterAbortRef.current?.signal
        ).then((upgraded) => {
          if (upgraded && loadSessionIdRef.current === sessionAtStart) {
            setChapterData(upgraded);
          }
        });
      }
    },
    [ensureHadithHindiText, getResolvedHindiText]
  );

  // Load chapter (0ms from IndexedDB if cached, or 1-2s first 12 Hadiths + background completion)
  const loadChapter = useCallback(
    async (bookId: HadithBookId, sectionNum: number) => {
      const mySessionId = ++loadSessionIdRef.current;
      chapterAbortRef.current?.abort();
      const controller = new AbortController();
      chapterAbortRef.current = controller;

      setLoadingChapter(true);
      setLoadError(null);
      setTranslationProgress(null);
      setReportingHadithNum(null);
      setReportCommentDraft('');
      setEditingHadithNum(null);
      setEditHindiDraft('');

      const priorityHadithNumber = pendingJumpHadithNumRef.current;
      let initialRendered = false;

      const applyInitial = (
        data: HadithChapterData,
        progress: HadithTranslationProgress
      ) => {
        if (
          loadSessionIdRef.current !== mySessionId ||
          controller.signal.aborted
        ) {
          return;
        }
        initialRendered = true;
        setChapterData(data);
        setTranslationProgress(progress);
        setLoadingChapter(false);

        const jumpHadithNum = pendingJumpHadithNumRef.current;
        pendingJumpHadithNumRef.current = null;
        if (jumpHadithNum !== null) {
          const foundIdx = data.hadiths.findIndex(
            (h) => h.hadithNumber === jumpHadithNum
          );
          const idx = foundIdx >= 0 ? foundIdx : 0;
          setActiveHadithIndex(idx);
          const targetNum = data.hadiths[idx]?.hadithNumber;
          if (targetNum !== undefined) {
            window.setTimeout(() => {
              hadithCardRefs.current[targetNum]?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }, 120);
          }
        } else {
          setActiveHadithIndex((prev) =>
            prev >= 0 && prev < data.hadiths.length ? prev : 0
          );
        }
      };

      try {
        const data = await loadChapterProgressive(bookId, sectionNum, {
          priorityHadithNumber,
          signal: controller.signal,
          onInitialReady: applyInitial,
          onBatchUpdate: (updatedData, progress) => {
            if (
              loadSessionIdRef.current !== mySessionId ||
              controller.signal.aborted
            ) {
              return;
            }
            setChapterData(updatedData);
            setTranslationProgress(progress);
          },
        });

        if (
          !initialRendered &&
          loadSessionIdRef.current === mySessionId &&
          !controller.signal.aborted
        ) {
          const totalCount = data.hadiths.length;
          const translatedCount = data.hadiths.filter(
            (h) => h.hindiText.trim().length > 0 || !h.englishText.trim()
          ).length;
          applyInitial(data, {
            chapterKey: data.key,
            translatedCount,
            totalCount,
            isComplete: translatedCount >= totalCount,
            isTranslating: false,
          });
        }
      } catch (err) {
        if (
          loadSessionIdRef.current !== mySessionId ||
          controller.signal.aborted
        ) {
          return;
        }
        setLoadingChapter(false);
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load Hadith chapter right now. Check your internet connection or open an offline-saved chapter.'
        );
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    void loadChapter(selectedBookId, selectedSectionNum);
  }, [isOpen, selectedBookId, selectedSectionNum, loadChapter]);

  // Automatic client-side Google Translate fallback for any Hadith not yet in Devanagari Hindi script
  const loadedChapterKey = chapterData?.key ?? '';
  const loadedChapterCount = chapterData?.hadiths.length ?? 0;
  useEffect(() => {
    if (!isOpen || !loadedChapterKey || loadedChapterCount === 0) {
      return;
    }
    const data = chapterDataRef.current;
    if (!data || data.key !== loadedChapterKey) return;

    gtxChapterAbortRef.current?.abort();
    const controller = new AbortController();
    gtxChapterAbortRef.current = controller;

    const bookId = data.book.id;
    const sectionNum = data.section.sectionNumber;
    const totalCount = data.hadiths.length;

    const computeDoneCount = () =>
      (chapterDataRef.current?.key === loadedChapterKey
        ? chapterDataRef.current.hadiths
        : data.hadiths
      ).filter(
        (h) =>
          Boolean(getResolvedHindiText(bookId, sectionNum, h)) ||
          !getHadithTranslationSourceText(h)
      ).length;

    // Order pending Hadiths so the currently visible/active Hadith & nearby cards translate first
    const pivot = Math.max(0, Math.min(activeHadithIndex, totalCount - 1));
    const orderedIndices: number[] = [];
    const seen = new Set<number>();
    const pushIdx = (i: number) => {
      if (i >= 0 && i < totalCount && !seen.has(i)) {
        seen.add(i);
        orderedIndices.push(i);
      }
    };
    pushIdx(pivot);
    for (let offset = 1; offset <= 8; offset += 1) {
      pushIdx(pivot + offset);
    }
    for (let offset = 1; offset <= 3; offset += 1) {
      pushIdx(pivot - offset);
    }
    for (let i = 0; i < totalCount; i += 1) {
      pushIdx(i);
    }

    const pendingHadiths = orderedIndices
      .map((i) => data.hadiths[i])
      .filter(
        (h) =>
          !getResolvedHindiText(bookId, sectionNum, h) &&
          Boolean(getHadithTranslationSourceText(h))
      );

    if (pendingHadiths.length === 0) {
      setTranslationProgress({
        chapterKey: loadedChapterKey,
        translatedCount: totalCount,
        totalCount,
        isComplete: true,
        isTranslating: false,
      });
      return () => controller.abort();
    }

    let cursor = 0;
    const CONCURRENCY = 2;
    setTranslationProgress({
      chapterKey: loadedChapterKey,
      translatedCount: computeDoneCount(),
      totalCount,
      isComplete: false,
      isTranslating: true,
    });

    const worker = async () => {
      while (!controller.signal.aborted) {
        const myIdx = cursor;
        cursor += 1;
        if (myIdx >= pendingHadiths.length) break;
        const entry = pendingHadiths[myIdx];
        if (!getResolvedHindiText(bookId, sectionNum, entry)) {
          await ensureHadithHindiText(bookId, sectionNum, entry);
        }
        if (controller.signal.aborted) break;
        const done = computeDoneCount();
        setTranslationProgress({
          chapterKey: loadedChapterKey,
          translatedCount: done,
          totalCount,
          isComplete: done >= totalCount,
          isTranslating: done < totalCount && cursor < pendingHadiths.length,
        });
        await new Promise<void>((resolve) => {
          const t = window.setTimeout(resolve, 100);
          controller.signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(t);
              resolve();
            },
            { once: true }
          );
        });
      }
    };

    void Promise.all(Array.from({ length: CONCURRENCY }, () => worker())).then(
      () => {
        if (controller.signal.aborted) return;
        const done = computeDoneCount();
        setTranslationProgress({
          chapterKey: loadedChapterKey,
          translatedCount: done,
          totalCount,
          isComplete: done >= totalCount,
          isTranslating: false,
        });
      }
    );

    return () => {
      controller.abort();
    };
  }, [
    isOpen,
    loadedChapterKey,
    loadedChapterCount,
    activeHadithIndex,
    ensureHadithHindiText,
    getResolvedHindiText,
  ]);

  // Close autocomplete when clicking outside
  useEffect(() => {
    if (!searchFocused) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(target)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [searchFocused]);

  // Debounced keyword search across locally cached Hadith chapters in IndexedDB
  useEffect(() => {
    if (!isOpen) return;
    const q = searchQuery.trim();
    if (q.length < 3 || /^\d+$/.test(q)) {
      setOfflineSearchHits([]);
      setSearchingOffline(false);
      return;
    }

    let cancelled = false;
    setSearchingOffline(true);
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchOfflineHadithKeyword(q);
        if (!cancelled) {
          setOfflineSearchHits(hits);
        }
      } catch {
        if (!cancelled) {
          setOfflineSearchHits([]);
        }
      } finally {
        if (!cancelled) {
          setSearchingOffline(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, searchQuery]);

  const scrollToHadithNumber = useCallback((hadithNum: number) => {
    window.requestAnimationFrame(() => {
      hadithCardRefs.current[hadithNum]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  }, []);

  const playSingleAudioTrack = useCallback(
    async (
      hadith: HadithEntry,
      lang: 'ar' | 'hi',
      sessionId: number
    ): Promise<'ended' | 'aborted' | 'error'> => {
      if (playSessionIdRef.current !== sessionId) return 'aborted';

      const bookId = chapterDataRef.current?.book.id ?? selectedBookId;
      const sectionNum =
        chapterDataRef.current?.section.sectionNumber ?? selectedSectionNum;

      let textToSpeak = hadith.arabicText;
      if (lang === 'hi') {
        const resolvedHindi = await ensureHadithHindiText(
          bookId,
          sectionNum,
          hadith
        );
        if (playSessionIdRef.current !== sessionId) return 'aborted';
        // Strict guard: NEVER send English/Latin text to Hindi TTS
        if (!resolvedHindi || !isDevanagariHindiText(resolvedHindi)) {
          return 'error';
        }
        textToSpeak = resolvedHindi;
      }
      if (!textToSpeak.trim()) return 'ended';

      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.preload = 'auto';
        audioRef.current.setAttribute('playsinline', 'true');
      }
      const audio = audioRef.current;
      audio.loop = false;
      audio.volume = 1;

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }

      const canUseCachedAudio =
        lang === 'ar' || isDevanagariHindiText(hadith.hindiText);
      const cachedUrl = canUseCachedAudio
        ? await getCachedHadithAudioUrl(
            bookId,
            sectionNum,
            hadith.hadithNumber,
            lang
          )
        : null;
      if (playSessionIdRef.current !== sessionId) {
        if (cachedUrl) URL.revokeObjectURL(cachedUrl);
        return 'aborted';
      }

      let primarySrc: string | null = cachedUrl;
      if (cachedUrl) {
        activeObjectUrlRef.current = cachedUrl;
      } else {
        const ttsUrl = buildHadithTtsUrl(textToSpeak, lang);
        if (ttsUrl) {
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            const accessToken = sessionData.session?.access_token;
            const ttsResp = await fetch(ttsUrl, {
              headers: accessToken
                ? { Authorization: `Bearer ${accessToken}` }
                : undefined,
            });
            if (playSessionIdRef.current !== sessionId) {
              return 'aborted';
            }
            const contentType = (
              ttsResp.headers.get('content-type') || ''
            ).toLowerCase();
            if (ttsResp.ok && !contentType.includes('text/html')) {
              const ttsBlob = await ttsResp.blob();
              if (playSessionIdRef.current !== sessionId) {
                return 'aborted';
              }
              if (ttsBlob.size > 0) {
                const objUrl = URL.createObjectURL(ttsBlob);
                activeObjectUrlRef.current = objUrl;
                primarySrc = objUrl;
              }
            }
          } catch {
            primarySrc = null;
          }
        }
      }

      const tryHtmlAudio = (src: string): Promise<'ended' | 'aborted' | 'error'> =>
        new Promise((resolve) => {
          if (playSessionIdRef.current !== sessionId) {
            resolve('aborted');
            return;
          }
          let settled = false;
          const finish = (outcome: 'ended' | 'aborted' | 'error') => {
            if (settled) return;
            settled = true;
            activeTrackCancelRef.current = null;
            audio.onended = null;
            audio.onerror = null;
            resolve(outcome);
          };
          activeTrackCancelRef.current = () => finish('aborted');
          audio.onended = () => {
            finish(playSessionIdRef.current !== sessionId ? 'aborted' : 'ended');
          };
          audio.onerror = () => {
            finish(playSessionIdRef.current !== sessionId ? 'aborted' : 'error');
          };
          audio.src = src;
          audio.playbackRate = playbackRateRef.current;
          void audio.play().catch(() => {
            finish(playSessionIdRef.current !== sessionId ? 'aborted' : 'error');
          });
        });

      let result: 'ended' | 'aborted' | 'error' = primarySrc
        ? await tryHtmlAudio(primarySrc)
        : 'error';

      // Graceful Native Android TTS / Web SpeechSynthesis fallback if MP3 proxy is unreachable
      if (result === 'error' && playSessionIdRef.current === sessionId) {
        if (isNativeTtsAvailable()) {
          const nativeRes = await speakNativeTts({
            text: textToSpeak.slice(0, 3000),
            lang: lang === 'ar' ? 'ar-SA' : 'hi-IN',
            rate: playbackRateRef.current,
            keepAlive: true,
            title: `Al-Hadith #${hadith.hadithNumber}`,
            subtitle: lang === 'ar' ? 'Arabic Audio' : 'Hindi Audio',
          });
          result =
            nativeRes.aborted || playSessionIdRef.current !== sessionId
              ? 'aborted'
              : nativeRes.completed
                ? 'ended'
                : 'error';
        } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          result = await new Promise<'ended' | 'aborted' | 'error'>((resolve) => {
            try {
              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(textToSpeak.slice(0, 1500));
              utter.lang = lang === 'ar' ? 'ar-SA' : 'hi-IN';
              utter.rate = playbackRateRef.current;
              utter.onend = () =>
                resolve(
                  playSessionIdRef.current === sessionId ? 'ended' : 'aborted'
                );
              utter.onerror = () =>
                resolve(
                  playSessionIdRef.current === sessionId ? 'error' : 'aborted'
                );
              window.speechSynthesis.speak(utter);
            } catch {
              resolve('error');
            }
          });
        }
      }

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      return result;
    },
    [ensureHadithHindiText, selectedBookId, selectedSectionNum]
  );

  // Active <audio> keep-alive during the 2.5s gap so Android/Chrome stays awake in background
  const playSilentGapKeepAlive = useCallback(
    (sessionId: number, durationMs: number): Promise<boolean> => {
      if (playSessionIdRef.current !== sessionId) {
        return Promise.resolve(false);
      }

      return new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (completed: boolean) => {
          if (settled) return;
          settled = true;
          activeGapCancelRef.current = null;
          if (pauseTimerRef.current !== null) {
            window.clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = null;
          }
          if (audioRef.current) {
            audioRef.current.onended = null;
            audioRef.current.onerror = null;
          }
          resolve(completed && playSessionIdRef.current === sessionId);
        };

        activeGapCancelRef.current = () => finish(false);

        const silentUrl = getSilentGapWavUrl(durationMs);
        if (silentUrl) {
          if (!audioRef.current) {
            audioRef.current = new Audio();
            audioRef.current.preload = 'auto';
            audioRef.current.setAttribute('playsinline', 'true');
          }
          const audio = audioRef.current;
          audio.loop = false;
          audio.volume = 1;
          audio.onended = () => finish(true);
          audio.onerror = () => {
            audio.onended = null;
            audio.onerror = null;
          };
          audio.src = silentUrl;
          audio.playbackRate = 1;
          void audio.play().catch(() => {
            // fallback timer handles completion cleanly
          });
        }

        pauseTimerRef.current = window.setTimeout(
          () => finish(true),
          silentUrl ? durationMs + 250 : durationMs
        );
      });
    },
    []
  );

  // Continuous MP3-style Hadith sequence runner
  const runContinuousHadith = useCallback(
    async (
      index: number,
      startStep: 'arabic' | 'hindi' | 'auto',
      overrideMode?: HadithPlaybackMode
    ) => {
      const data = chapterDataRef.current;
      if (!data || index < 0 || index >= data.hadiths.length) {
        stopAllAudio();
        return;
      }

      stopAllAudio();
      const sessionId = ++playSessionIdRef.current;
      const mode = overrideMode ?? playbackModeRef.current;
      const hadith = data.hadiths[index];

      const existingHindi = getResolvedHindiText(
        data.book.id,
        data.section.sectionNumber,
        hadith
      );
      const hasHindiSource = Boolean(
        existingHindi || getHadithTranslationSourceText(hadith)
      );

      // Kick off client-side Devanagari Hindi translation early (so during Arabic audio in Both mode it's already ready)
      let prefetchHindiPromise: Promise<string | null> | null = null;
      if ((mode === 'hindi' || mode === 'both') && !existingHindi && hasHindiSource) {
        prefetchHindiPromise = ensureHadithHindiText(
          data.book.id,
          data.section.sectionNumber,
          hadith
        );
      }

      setActiveHadithIndex(index);
      if (autoScrollRef.current) {
        scrollToHadithNumber(hadith.hadithNumber);
      }

      const shouldPlayArabic =
        (mode === 'arabic' || (mode === 'both' && startStep !== 'hindi')) &&
        Boolean(hadith.arabicText.trim());
      const shouldPlayHindi =
        (mode === 'hindi' || mode === 'both') && hasHindiSource;

      if (shouldPlayArabic) {
        setPausedStep('arabic');
        setPlaybackStatus('playing_arabic');
        const arRes = await playSingleAudioTrack(hadith, 'ar', sessionId);
        if (arRes === 'aborted' || playSessionIdRef.current !== sessionId) {
          return;
        }
        if (arRes === 'error') {
          onNotifyToast?.('Arabic Hadith audio could not play right now.');
          if (mode === 'arabic') {
            stopAllAudio();
            return;
          }
        }
      }

      if (mode === 'both' && startStep !== 'hindi' && shouldPlayHindi) {
        setPausedStep('hindi');
        setPlaybackStatus('pausing_between');
        const pauseCompleted = await playSilentGapKeepAlive(
          sessionId,
          BOTH_MODE_PAUSE_MS
        );
        if (!pauseCompleted || playSessionIdRef.current !== sessionId) {
          return;
        }
      }

      if (shouldPlayHindi) {
        setPausedStep('hindi');
        setPlaybackStatus('playing_hindi');
        const verifiedHindi = prefetchHindiPromise
          ? await prefetchHindiPromise
          : await ensureHadithHindiText(
              data.book.id,
              data.section.sectionNumber,
              hadith
            );
        if (playSessionIdRef.current !== sessionId) {
          return;
        }
        if (!verifiedHindi || !isDevanagariHindiText(verifiedHindi)) {
          onNotifyToast?.(
            'हिंदी अनुवाद अभी उपलब्ध नहीं है — कृपया इंटरनेट कनेक्शन चेक करें।'
          );
        } else {
          const hadithWithHindi: HadithEntry = {
            ...hadith,
            hindiText: verifiedHindi,
          };
          const hiRes = await playSingleAudioTrack(hadithWithHindi, 'hi', sessionId);
          if (hiRes === 'aborted' || playSessionIdRef.current !== sessionId) {
            return;
          }
          if (hiRes === 'error') {
            onNotifyToast?.('Hindi audio unavailable for this Hadith.');
          }
        }
      }

      if (playSessionIdRef.current !== sessionId) return;

      const activeLoop = loopModeRef.current;
      if (activeLoop === 'hadith') {
        void runContinuousHadith(index, 'auto', mode);
        return;
      }

      const nextIndex = index + 1;
      if (nextIndex < (chapterDataRef.current?.hadiths.length ?? 0)) {
        void runContinuousHadith(nextIndex, 'auto', mode);
      } else if (activeLoop === 'chapter') {
        void runContinuousHadith(0, 'auto', mode);
      } else {
        stopAllAudio();
        onNotifyToast?.(`Completed ${data.section.title}.`);
      }
    },
    [
      ensureHadithHindiText,
      getResolvedHindiText,
      onNotifyToast,
      playSilentGapKeepAlive,
      playSingleAudioTrack,
      scrollToHadithNumber,
      stopAllAudio,
    ]
  );

  // Individual Hadith Arabic / Hindi track play
  const handlePlayIndividualTrack = useCallback(
    async (index: number, track: 'ar' | 'hi') => {
      const data = chapterDataRef.current;
      if (!data || !data.hadiths[index]) return;

      const isSameTrackPlaying =
        activeHadithIndex === index &&
        ((track === 'ar' && playbackStatus === 'playing_arabic') ||
          (track === 'hi' && playbackStatus === 'playing_hindi'));

      if (isSameTrackPlaying) {
        stopAllAudio();
        setPausedStep(track === 'ar' ? 'arabic' : 'hindi');
        setPlaybackStatus('paused');
        return;
      }

      if (
        (track === 'ar' && playbackModeRef.current === 'arabic') ||
        (track === 'hi' && playbackModeRef.current === 'hindi')
      ) {
        void runContinuousHadith(index, track === 'ar' ? 'arabic' : 'hindi');
        return;
      }

      stopAllAudio();
      const sessionId = ++playSessionIdRef.current;
      const hadith = data.hadiths[index];

      setActiveHadithIndex(index);
      setActiveSoloTrack(track);
      setPausedStep(track === 'ar' ? 'arabic' : 'hindi');
      setPlaybackStatus(track === 'ar' ? 'playing_arabic' : 'playing_hindi');
      if (autoScrollRef.current) {
        scrollToHadithNumber(hadith.hadithNumber);
      }

      let entryToPlay: HadithEntry = hadith;
      if (track === 'hi') {
        const verifiedHindi = await ensureHadithHindiText(
          data.book.id,
          data.section.sectionNumber,
          hadith
        );
        if (playSessionIdRef.current !== sessionId) return;
        if (!verifiedHindi || !isDevanagariHindiText(verifiedHindi)) {
          onNotifyToast?.(
            'हिंदी अनुवाद अभी लोड नहीं हो सका — कृपया इंटरनेट चेक करके दोबारा दबाएं।'
          );
          stopAllAudio();
          return;
        }
        entryToPlay = { ...hadith, hindiText: verifiedHindi };
      }

      const res = await playSingleAudioTrack(entryToPlay, track, sessionId);
      if (playSessionIdRef.current !== sessionId) return;
      if (res === 'error') {
        onNotifyToast?.(
          track === 'ar'
            ? 'Unable to stream Arabic Hadith audio.'
            : 'Hindi audio unavailable for this Hadith.'
        );
      }
      stopAllAudio();
    },
    [
      activeHadithIndex,
      ensureHadithHindiText,
      onNotifyToast,
      playSingleAudioTrack,
      playbackStatus,
      runContinuousHadith,
      scrollToHadithNumber,
      stopAllAudio,
    ]
  );

  const handleToggleMainPlayPause = useCallback(() => {
    if (!chapterData || chapterData.hadiths.length === 0) return;

    if (
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi'
    ) {
      const resumeStep =
        playbackStatus === 'playing_arabic' ? 'arabic' : 'hindi';
      stopAllAudio();
      setPausedStep(resumeStep);
      setPlaybackStatus('paused');
      return;
    }

    if (playbackStatus === 'paused') {
      void runContinuousHadith(activeHadithIndex, pausedStep);
      return;
    }

    void runContinuousHadith(activeHadithIndex, 'auto');
  }, [
    activeHadithIndex,
    chapterData,
    pausedStep,
    playbackStatus,
    runContinuousHadith,
    stopAllAudio,
  ]);

  const handleSelectPlaybackMode = useCallback(
    (nextMode: HadithPlaybackMode) => {
      setPlaybackMode(nextMode);
      const isPlaying =
        playbackStatus === 'playing_arabic' ||
        playbackStatus === 'pausing_between' ||
        playbackStatus === 'playing_hindi';
      if (isPlaying) {
        void runContinuousHadith(activeHadithIndex, 'auto', nextMode);
      }
    },
    [activeHadithIndex, playbackStatus, runContinuousHadith]
  );

  const handlePrevHadith = useCallback(() => {
    if (!chapterData) return;
    const prevIdx = Math.max(0, activeHadithIndex - 1);
    const wasPlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';
    if (wasPlaying) {
      void runContinuousHadith(prevIdx, 'auto');
    } else {
      stopAllAudio();
      setActiveHadithIndex(prevIdx);
      const targetNum = chapterData.hadiths[prevIdx]?.hadithNumber;
      if (targetNum !== undefined) scrollToHadithNumber(targetNum);
    }
  }, [
    activeHadithIndex,
    chapterData,
    playbackStatus,
    runContinuousHadith,
    scrollToHadithNumber,
    stopAllAudio,
  ]);

  const handleNextHadith = useCallback(() => {
    if (!chapterData) return;
    const nextIdx = Math.min(chapterData.hadiths.length - 1, activeHadithIndex + 1);
    const wasPlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';
    if (wasPlaying) {
      void runContinuousHadith(nextIdx, 'auto');
    } else {
      stopAllAudio();
      setActiveHadithIndex(nextIdx);
      const targetNum = chapterData.hadiths[nextIdx]?.hadithNumber;
      if (targetNum !== undefined) scrollToHadithNumber(targetNum);
    }
  }, [
    activeHadithIndex,
    chapterData,
    playbackStatus,
    runContinuousHadith,
    scrollToHadithNumber,
    stopAllAudio,
  ]);

  const handleSelectBook = useCallback(
    (bookId: HadithBookId) => {
      if (bookId === selectedBookId) return;
      if (!chapterDrawerOpenRef.current) {
        chapterHistoryRef.current = pushUniqueNavStep(
          chapterHistoryRef.current,
          `${selectedBookId}:${selectedSectionNum}`
        );
      }
      stopAllAudio();
      setSearchFocused(false);
      setDrawerFilter('');
      const sections = getBookSections(bookId);
      const firstSectionNum = sections[0]?.sectionNumber ?? 1;
      pendingJumpHadithNumRef.current = null;
      setActiveHadithIndex(0);
      setSelectedBookId(bookId);
      setSelectedSectionNum(firstSectionNum);
    },
    [selectedBookId, selectedSectionNum, stopAllAudio]
  );

  const handleJumpToChapterHadith = useCallback(
    (bookId: HadithBookId, sectionNum: number, hadithNum?: number) => {
      const cameFromDrawer = chapterDrawerOpenRef.current;
      if (cameFromDrawer) {
        canStepBackToChapterListRef.current = true;
        closeOnDrawerBackRef.current = false;
      } else if (
        bookId !== selectedBookId ||
        sectionNum !== selectedSectionNum
      ) {
        chapterHistoryRef.current = pushUniqueNavStep(
          chapterHistoryRef.current,
          `${selectedBookId}:${selectedSectionNum}`
        );
      }
      stopAllAudio();
      setSearchFocused(false);
      setSearchQuery('');
      setChapterDrawerOpen(false);
      setDrawerFilter('');

      if (
        bookId === selectedBookId &&
        sectionNum === selectedSectionNum &&
        chapterData
      ) {
        if (hadithNum !== undefined) {
          const foundIdx = chapterData.hadiths.findIndex(
            (h) => h.hadithNumber === hadithNum
          );
          const idx = foundIdx >= 0 ? foundIdx : 0;
          setActiveHadithIndex(idx);
          const targetHadith = chapterData.hadiths[idx];
          if (targetHadith) {
            scrollToHadithNumber(targetHadith.hadithNumber);
            if (
              !getResolvedHindiText(bookId, sectionNum, targetHadith) &&
              getHadithTranslationSourceText(targetHadith)
            ) {
              requestHadithTranslationPriority(
                bookId,
                sectionNum,
                targetHadith.hadithNumber
              );
            }
          }
        } else {
          setActiveHadithIndex(0);
          const targetNum = chapterData.hadiths[0]?.hadithNumber;
          if (targetNum !== undefined) scrollToHadithNumber(targetNum);
        }
        return;
      }

      pendingJumpHadithNumRef.current = hadithNum ?? null;
      setActiveHadithIndex(0);
      setSelectedBookId(bookId);
      setSelectedSectionNum(sectionNum);
    },
    [
      chapterData,
      getResolvedHindiText,
      requestHadithTranslationPriority,
      scrollToHadithNumber,
      selectedBookId,
      selectedSectionNum,
      stopAllAudio,
    ]
  );

  const handleToggleOfflineCacheForCurrentChapter = useCallback(async () => {
    if (!chapterData) return;
    const key = chapterData.key;

    if (downloadingChapterKey === key) {
      downloadAbortRef.current?.abort();
      setDownloadingChapterKey(null);
      setOfflineDownloadProgress(null);
      return;
    }

    if (offlineSummaries[key]) {
      await removeChapterOfflineAudio(
        chapterData.book.id,
        chapterData.section.sectionNumber
      );
      await refreshOfflineSummaries();
      onNotifyToast?.(
        `Removed offline audio for ${chapterData.book.shortLabel} · ${chapterData.section.title}.`
      );
      return;
    }

    if (translationProgress?.isTranslating) {
      onNotifyToast?.(
        `Translating remaining Hadiths to Hindi (${translationProgress.translatedCount}/${translationProgress.totalCount}) — please tap Save Offline once complete.`
      );
      return;
    }

    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadingChapterKey(key);
    setOfflineDownloadProgress({
      done: 0,
      total: chapterData.hadiths.length * 2,
    });

    try {
      const summary = await downloadChapterAudioForOffline(
        chapterData,
        (done, total) => {
          setOfflineDownloadProgress({ done, total });
        },
        controller.signal
      );
      await refreshOfflineSummaries();
      onNotifyToast?.(
        `Chapter saved offline (${formatBytesCompact(summary.totalBytes)}).`
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        onNotifyToast?.(
          err instanceof Error
            ? err.message
            : 'Unable to finish offline chapter download.'
        );
      }
    } finally {
      setDownloadingChapterKey(null);
      setOfflineDownloadProgress(null);
    }
  }, [
    chapterData,
    downloadingChapterKey,
    offlineSummaries,
    onNotifyToast,
    refreshOfflineSummaries,
    translationProgress,
  ]);

  const cyclePlaybackRate = useCallback(() => {
    const idx = SPEED_OPTIONS.indexOf(
      playbackRate as (typeof SPEED_OPTIONS)[number]
    );
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  }, [playbackRate]);

  const cycleLoopMode = useCallback(() => {
    setLoopMode((prev) =>
      prev === 'off' ? 'hadith' : prev === 'hadith' ? 'chapter' : 'off'
    );
  }, []);

  const handleOpenReportBox = useCallback(
    (hadith: HadithEntry) => {
      if (reportingHadithNum === hadith.hadithNumber) {
        setReportingHadithNum(null);
        setReportCommentDraft('');
        return;
      }
      setEditingHadithNum(null);
      setReportingHadithNum(hadith.hadithNumber);
      setReportCommentDraft('');
    },
    [reportingHadithNum]
  );

  const handleSubmitCorrectionComment = useCallback(
    async (hadith: HadithEntry) => {
      const data = chapterDataRef.current;
      const trimmed = reportCommentDraft.trim();
      if (!data || !trimmed) return;

      if (!onSubmitHadithCorrection) {
        onNotifyToast?.('Please sign in to submit a Hadith correction report.');
        return;
      }

      setSubmittingReport(true);
      try {
        const res = await onSubmitHadithCorrection({
          bookId: data.book.id,
          bookEnglishName: data.book.englishName,
          sectionNumber: data.section.sectionNumber,
          sectionTitle: data.section.title,
          hadithNumber: hadith.hadithNumber,
          currentHindiText:
            getResolvedHindiText(
              data.book.id,
              data.section.sectionNumber,
              hadith
            ) ||
            hadith.hindiText ||
            hadith.englishText ||
            '',
          comment: trimmed,
        });
        if (res.ok) {
          setReportingHadithNum(null);
          setReportCommentDraft('');
          onNotifyToast?.(
            `JazakAllah Khair! Correction report for ${data.book.shortLabel} #${hadith.hadithNumber} sent to Mufti/Admin.`
          );
        } else {
          onNotifyToast?.(
            res.error || 'Unable to submit correction report right now.'
          );
        }
      } finally {
        setSubmittingReport(false);
      }
    },
    [
      getResolvedHindiText,
      onNotifyToast,
      onSubmitHadithCorrection,
      reportCommentDraft,
    ]
  );

  const handleOpenAdminEditBox = useCallback(
    (hadith: HadithEntry) => {
      if (editingHadithNum === hadith.hadithNumber) {
        setEditingHadithNum(null);
        setEditHindiDraft('');
        return;
      }
      setReportingHadithNum(null);
      setEditingHadithNum(hadith.hadithNumber);
      const data = chapterDataRef.current;
      const resolvedHi = data
        ? getResolvedHindiText(data.book.id, data.section.sectionNumber, hadith)
        : '';
      setEditHindiDraft(resolvedHi || hadith.hindiText || hadith.englishText || '');
    },
    [editingHadithNum, getResolvedHindiText]
  );

  const handleSaveAdminVerifiedHindi = useCallback(
    async (hadith: HadithEntry) => {
      const data = chapterDataRef.current;
      const trimmed = editHindiDraft.trim();
      if (!data || !trimmed) return;

      setSavingVerifiedEdit(true);
      try {
        const verifiedByLabel = currentUser?.full_name
          ? `Mufti / Admin (${currentUser.full_name})`
          : 'Admin / Mufti';
        const updatedChapter = await saveAdminVerifiedHadithTranslation(
          data,
          hadith.hadithNumber,
          trimmed,
          verifiedByLabel
        );
        if (isDevanagariHindiText(trimmed)) {
          const cacheKey = buildHadithCacheKey(
            data.book.id,
            data.section.sectionNumber,
            hadith.hadithNumber
          );
          const nextMap = { ...localHindiMapRef.current, [cacheKey]: trimmed };
          localHindiMapRef.current = nextMap;
          writeHadithGtxCache(nextMap);
          setLocalHindiMap(nextMap);
        }
        setChapterData(updatedChapter);
        setEditingHadithNum(null);
        setEditHindiDraft('');
        onNotifyToast?.(
          `Saved & marked ${data.book.shortLabel} #${hadith.hadithNumber} as Admin / Mufti Verified.`
        );
      } catch {
        onNotifyToast?.('Failed to save verified Hindi translation locally.');
      } finally {
        setSavingVerifiedEdit(false);
      }
    },
    [currentUser?.full_name, editHindiDraft, onNotifyToast]
  );

  const handleBackgroundPlayHelperClick = useCallback(
    async (toggleTip = true) => {
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        try {
          const perm = await Notification.requestPermission();
          setNotifPermission(perm);
          if (perm === 'granted') {
            onNotifyToast?.('Lock-screen media permission enabled.');
          }
        } catch {
          // ignore permission prompt error
        }
      } else {
        setNotifPermission(readNotificationPermission());
      }
      if (toggleTip) {
        setBgPlayTipOpen((prev) => !prev);
      }
    },
    [onNotifyToast]
  );

  // MediaSession handler refs
  const mediaHandlersRef = useRef({
    play: () => {},
    pause: () => {},
    prev: () => {},
    next: () => {},
    stop: () => {},
  });

  mediaHandlersRef.current = {
    play: () => {
      const st = playbackStatusRef.current;
      if (st === 'idle' || st === 'paused') {
        handleToggleMainPlayPause();
      }
    },
    pause: () => {
      const st = playbackStatusRef.current;
      if (
        st === 'playing_arabic' ||
        st === 'pausing_between' ||
        st === 'playing_hindi'
      ) {
        handleToggleMainPlayPause();
      }
    },
    prev: handlePrevHadith,
    next: handleNextHadith,
    stop: stopAllAudio,
  };

  // Media Session API: lock-screen artwork, metadata, playback state & hardware controls
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      !navigator.mediaSession
    ) {
      return;
    }

    const mediaSession = navigator.mediaSession;
    const isSessionActive = isOpen && playbackStatus !== 'idle';

    if (!isSessionActive) {
      try {
        mediaSession.playbackState = 'none';
        mediaSession.metadata = null;
        mediaSession.setActionHandler('play', null);
        mediaSession.setActionHandler('pause', null);
        mediaSession.setActionHandler('previoustrack', null);
        mediaSession.setActionHandler('nexttrack', null);
        mediaSession.setActionHandler('stop', null);
      } catch {
        // ignore cleanup errors on older browsers
      }
      return;
    }

    const bookMeta = chapterData?.book || getHadithBookMeta(selectedBookId);
    const activeHadith = chapterData?.hadiths?.[activeHadithIndex];
    const hNum = activeHadith?.hadithNumber ?? activeHadithIndex + 1;
    const isActivePlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';

    mediaSession.playbackState = isActivePlaying ? 'playing' : 'paused';

    const artistLabel =
      playbackStatus === 'playing_arabic'
        ? `Arabic Hadith · ${bookMeta.shortLabel}`
        : playbackStatus === 'playing_hindi'
          ? 'Hindi Translation Audio'
          : playbackStatus === 'pausing_between'
            ? 'Pause 2.5s · Next: Hindi Audio'
            : 'Paused';

    if (typeof MediaMetadata !== 'undefined') {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      try {
        mediaSession.metadata = new MediaMetadata({
          title: `${bookMeta.englishName} · Hadith #${hNum}`,
          artist: artistLabel,
          album: 'Family Deen Chat · Al-Hadith',
          artwork: origin
            ? [
                {
                  src: `${origin}/pwa-192x192.png`,
                  sizes: '192x192',
                  type: 'image/png',
                },
                {
                  src: `${origin}/pwa-512x512.png`,
                  sizes: '512x512',
                  type: 'image/png',
                },
              ]
            : [],
        });
      } catch {
        // ignore MediaMetadata errors
      }
    }

    const safeBind = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // ignore unsupported MediaSessionAction
      }
    };

    safeBind('play', () => mediaHandlersRef.current.play());
    safeBind('pause', () => mediaHandlersRef.current.pause());
    safeBind('previoustrack', () => mediaHandlersRef.current.prev());
    safeBind('nexttrack', () => mediaHandlersRef.current.next());
    safeBind('stop', () => mediaHandlersRef.current.stop());
  }, [activeHadithIndex, chapterData, isOpen, playbackStatus, selectedBookId]);

  // Screen Wake Lock while actively listening
  useEffect(() => {
    const isPlaying =
      isOpen &&
      (playbackStatus === 'playing_arabic' ||
        playbackStatus === 'pausing_between' ||
        playbackStatus === 'playing_hindi');

    const releaseCurrentWakeLock = () => {
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
    };

    if (!isPlaying) {
      releaseCurrentWakeLock();
      return;
    }

    const wakeLockApi =
      typeof navigator !== 'undefined'
        ? (
            navigator as Navigator & {
              wakeLock?: {
                request: (type: 'screen') => Promise<WakeLockSentinelLike>;
              };
            }
          ).wakeLock
        : undefined;

    if (!wakeLockApi) return;

    let cancelled = false;
    const acquire = async () => {
      if (cancelled) return;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try {
        const sentinel = await wakeLockApi.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
        });
      } catch {
        // ignore wake lock refusal
      }
    };

    void acquire();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseCurrentWakeLock();
    };
  }, [isOpen, playbackStatus]);

  // Native Android Foreground Service + Partial WakeLock + AudioFocus for screen-off Hadith audio
  useEffect(() => {
    const isPlaying =
      isOpen &&
      (playbackStatus === 'playing_arabic' ||
        playbackStatus === 'pausing_between' ||
        playbackStatus === 'playing_hindi');

    if (!isPlaying) {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
      return;
    }

    const bookMeta = chapterData?.book || getHadithBookMeta(selectedBookId);
    const activeHadith = chapterData?.hadiths?.[activeHadithIndex];
    const hNum = activeHadith?.hadithNumber ?? activeHadithIndex + 1;
    const subtitle =
      playbackStatus === 'playing_arabic'
        ? `Hadith #${hNum} · Arabic`
        : playbackStatus === 'playing_hindi'
          ? `Hadith #${hNum} · Hindi Audio`
          : `Hadith #${hNum} · Next: Hindi`;

    void setNativeBackgroundSession({
      active: true,
      mode: 'media',
      title: `Al-Hadith · ${bookMeta.shortLabel}`,
      subtitle,
    });

    return () => {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
    };
  }, [activeHadithIndex, chapterData, isOpen, playbackStatus, selectedBookId]);

  // Autocomplete search computations
  const jumpTarget: HadithJumpTarget | null = useMemo(
    () => parseHadithJumpQuery(searchQuery, selectedBookId),
    [searchQuery, selectedBookId]
  );

  const bookSuggestions: HadithBookMeta[] = useMemo(
    () => (searchQuery.trim() ? searchHadithBooks(searchQuery) : []),
    [searchQuery]
  );

  const sectionSuggestions: HadithSectionSearchMatch[] = useMemo(
    () =>
      searchQuery.trim()
        ? searchHadithCatalog(searchQuery, selectedBookId)
        : [],
    [searchQuery, selectedBookId]
  );

  const currentChapterHadithMatches: HadithEntry[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !chapterData) return [];
    if (/^\d{1,5}$/.test(q)) {
      const num = Number(q);
      return chapterData.hadiths.filter((h) => h.hadithNumber === num);
    }
    return chapterData.hadiths
      .filter((h) => {
        const resolvedHi = getResolvedHindiText(
          chapterData.book.id,
          chapterData.section.sectionNumber,
          h,
          localHindiMap
        );
        return (
          resolvedHi.toLowerCase().includes(q) ||
          h.hindiText.toLowerCase().includes(q) ||
          h.englishText.toLowerCase().includes(q) ||
          h.narrator.toLowerCase().includes(q) ||
          h.arabicText.includes(searchQuery.trim())
        );
      })
      .slice(0, 6);
  }, [chapterData, getResolvedHindiText, localHindiMap, searchQuery]);

  // If user searches inside the open chapter for a Hadith further down, prioritize its batch next
  useEffect(() => {
    if (!isOpen || !chapterData || currentChapterHadithMatches.length === 0) {
      return;
    }
    const firstMatch = currentChapterHadithMatches[0];
    if (
      firstMatch &&
      !firstMatch.hindiText.trim() &&
      firstMatch.englishText.trim() &&
      translationProgressRef.current?.isTranslating
    ) {
      prioritizeChapterHadith(
        chapterData.book.id,
        chapterData.section.sectionNumber,
        firstMatch.hadithNumber
      );
    }
  }, [chapterData, currentChapterHadithMatches, isOpen]);

  const activeBookSections = useMemo(
    () => getBookSections(selectedBookId),
    [selectedBookId]
  );

  const filteredDrawerSections = useMemo(() => {
    const q = drawerFilter.trim().toLowerCase();
    if (!q) return activeBookSections;
    return activeBookSections.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        String(s.sectionNumber).includes(q) ||
        `${s.firstHadith}-${s.lastHadith}`.includes(q)
    );
  }, [activeBookSections, drawerFilter]);

  if (!isOpen) return null;

  const currentBook = chapterData?.book || getHadithBookMeta(selectedBookId);
  const currentSection =
    chapterData?.section ||
    getSectionMeta(selectedBookId, selectedSectionNum) ||
    activeBookSections[0];
  const currentChapterKey = `${currentBook.id}:${currentSection.sectionNumber}`;
  const activeHadith = chapterData?.hadiths?.[activeHadithIndex] || null;
  const isPlayingActive =
    playbackStatus === 'playing_arabic' ||
    playbackStatus === 'pausing_between' ||
    playbackStatus === 'playing_hindi';
  const isAudioSounding =
    playbackStatus === 'playing_arabic' || playbackStatus === 'playing_hindi';
  const loopLabel =
    loopMode === 'hadith'
      ? 'Loop: Hadith'
      : loopMode === 'chapter'
        ? 'Loop: Chapter'
        : 'Loop: Off';
  const currentOfflineSummary = offlineSummaries[currentChapterKey];
  const isDownloadingThisChapter = downloadingChapterKey === currentChapterKey;

  const statusText = (() => {
    if (playbackStatus === 'playing_arabic') {
      return activeSoloTrack === 'ar' ? 'Arabic (Single)' : 'Playing Arabic';
    }
    if (playbackStatus === 'pausing_between') {
      return 'Pause 2.5s before Hindi...';
    }
    if (playbackStatus === 'playing_hindi') {
      return activeSoloTrack === 'hi' ? 'Hindi (Single)' : 'Playing Hindi';
    }
    if (playbackStatus === 'paused') return 'Paused';
    return playbackMode === 'both'
      ? 'Arabic + 2.5s Pause + Hindi'
      : playbackMode === 'arabic'
        ? 'Arabic Continuous'
        : 'Hindi Continuous';
  })();

  const showAutocomplete = searchFocused && searchQuery.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Al-Hadith Sihah Sittah Arabic and Hindi Audio Reader"
      className="fixed inset-0 z-[70] bg-[#FAFBF9] text-[#0F2419] flex flex-col overflow-hidden"
    >
      {/* Top Compact Bar */}
      <header className="min-h-14 pt-safe-header pb-2 px-2.5 sm:px-5 bg-white/95 backdrop-blur-md border-b border-[#E2EBE4] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleStepBack}
            aria-label="Back from Al-Hadith"
            className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              closeOnDrawerBackRef.current = false;
              setChapterDrawerOpen(true);
            }}
            aria-label="Choose Hadith Book or Chapter"
            className="min-h-[44px] px-2 py-1.5 rounded-xl hover:bg-[#F2F6F3] flex items-center gap-2 min-w-0 flex-1 text-left transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <BookMarked className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="font-serif text-sm sm:text-base font-semibold text-[#0F2419] truncate">
                  {currentBook.shortLabel} · Ch. {currentSection.sectionNumber}
                </span>
                <ChevronDown className="w-4 h-4 text-[#4A6355] shrink-0" />
              </div>
              <p className="text-[11px] text-[#4A6355] truncate">
                {currentSection.title} · #{currentSection.firstHadith}–
                {currentSection.lastHadith}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleBackgroundPlayHelperClick()}
            title="Enable lock-screen media controls & view Android background playback tip"
            aria-expanded={bgPlayTipOpen}
            className={`min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              bgPlayTipOpen || notifPermission === 'granted'
                ? 'bg-[#F2F6F3] border border-[#15803D]/35 text-[#14532D]'
                : 'border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419]'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-[#15803D]" />
            <span className="hidden sm:inline">Background Play</span>
            <span className="sm:hidden">Bg Play</span>
          </button>

          <button
            type="button"
            disabled={!chapterData || loadingChapter}
            onClick={() => void handleToggleOfflineCacheForCurrentChapter()}
            title={
              currentOfflineSummary
                ? `Saved offline (${formatBytesCompact(currentOfflineSummary.totalBytes)}). Tap to remove.`
                : 'Download this chapter Arabic + Hindi audio for offline listening'
            }
            className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              isDownloadingThisChapter
                ? 'bg-amber-50 border border-amber-200 text-amber-900'
                : currentOfflineSummary
                  ? 'bg-[#F2F6F3] border border-[#15803D]/35 text-[#14532D]'
                  : 'border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419]'
            }`}
          >
            {isDownloadingThisChapter ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
                <span className="font-mono tabular-nums">
                  {offlineDownloadProgress
                    ? `${Math.round((offlineDownloadProgress.done / Math.max(1, offlineDownloadProgress.total)) * 100)}%`
                    : 'Saving'}
                </span>
              </>
            ) : currentOfflineSummary ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                <span className="hidden sm:inline">Offline Ready</span>
                <span className="sm:hidden">Offline</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-[#15803D]" />
                <span className="hidden sm:inline">Offline Cache</span>
                <span className="sm:hidden">Save</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close Hadith Reader"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Scrollable Reader Area */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 pt-3 pb-28 space-y-4">
          {bgPlayTipOpen && (
            <div className="rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-white border border-[#E2EBE4] flex items-center justify-center shrink-0 mt-0.5">
                  <Smartphone className="w-4 h-4 text-[#15803D]" />
                </div>
                <div className="space-y-1 min-w-0 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-[#14532D]">
                      Lock-Screen &amp; Background Audio Ready
                    </p>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#E2EBE4] text-[11px] font-medium text-[#4A6355]">
                      {notifPermission === 'granted'
                        ? 'Notifications: Allowed'
                        : notifPermission === 'denied'
                          ? 'Notifications: Blocked'
                          : notifPermission === 'unsupported'
                            ? 'Media Controls Active'
                            : 'Notifications: Tap to Allow'}
                    </span>
                  </div>
                  <p className="text-[#2E523A] leading-relaxed">
                    <strong>Android tip:</strong> If playback pauses when your
                    phone locks, long-press the <strong>Chrome</strong> app icon
                    &rarr; <strong>App info</strong> &rarr;{' '}
                    <strong>Battery</strong> &rarr; choose{' '}
                    <strong>Unrestricted</strong>.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {notifPermission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleBackgroundPlayHelperClick(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Allow Permission
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBgPlayTipOpen(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-[#14532D] text-xs font-semibold whitespace-nowrap"
                >
                  Got it
                </button>
              </div>
            </div>
          )}

          {/* 1. Smart Live Search Bar */}
          <div ref={searchContainerRef} className="relative z-20">
            <div className="relative">
              <Search className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search Hadith # (Bukhari 1, Muslim 2564), chapter (Prayer, Zakat, Marriage), or Hindi/English..."
                aria-label="Search Sihah Sittah Hadiths"
                className="w-full min-h-[46px] pl-10 pr-11 rounded-2xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] placeholder:text-[#4A6355]/75 focus:outline-none focus:ring-2 focus:ring-[#15803D] shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="min-h-[40px] min-w-[40px] absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {showAutocomplete && (
              <div className="mt-1.5 rounded-2xl border border-[#E2EBE4] bg-white shadow-xl max-h-[60dvh] overflow-y-auto divide-y divide-[#E2EBE4]/70">
                {jumpTarget && (
                  <button
                    type="button"
                    onClick={() =>
                      handleJumpToChapterHadith(
                        jumpTarget.book.id,
                        jumpTarget.section.sectionNumber,
                        jumpTarget.hadithNumber
                      )
                    }
                    className="w-full min-h-[48px] px-4 py-2.5 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14532D] truncate">
                        Jump to {jumpTarget.book.englishName} · Hadith #
                        {jumpTarget.hadithNumber}
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        Ch. {jumpTarget.section.sectionNumber}:{' '}
                        {jumpTarget.section.title}
                      </p>
                    </div>
                    <span className="font-quran-arabic text-lg text-[#0F2419] shrink-0">
                      {jumpTarget.book.arabicName}
                    </span>
                  </button>
                )}

                {bookSuggestions.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      Sihah Sittah Books
                    </p>
                    {bookSuggestions.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleSelectBook(b.id)}
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2419] truncate">
                            {b.englishName} ({b.hindiName})
                          </p>
                          <p className="text-xs text-[#4A6355] truncate">
                            {b.author} · {b.totalHadiths.toLocaleString()} Hadiths
                          </p>
                        </div>
                        <span className="font-quran-arabic text-lg text-[#14532D] shrink-0">
                          {b.arabicName}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {sectionSuggestions.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      Matching Chapters
                    </p>
                    {sectionSuggestions.map((m) => (
                      <button
                        key={`${m.book.id}:${m.section.sectionNumber}`}
                        type="button"
                        onClick={() =>
                          handleJumpToChapterHadith(
                            m.book.id,
                            m.section.sectionNumber
                          )
                        }
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2419] truncate">
                            {m.section.title}
                          </p>
                          <p className="text-xs text-[#4A6355] truncate">
                            {m.book.shortLabel} · Ch. {m.section.sectionNumber}{' '}
                            · Hadiths #{m.section.firstHadith}–
                            {m.section.lastHadith}
                          </p>
                        </div>
                        {offlineSummaries[
                          `${m.book.id}:${m.section.sectionNumber}`
                        ] && (
                          <span className="text-[11px] font-medium text-[#15803D] shrink-0">
                            Offline Ready
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {currentChapterHadithMatches.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      In {currentBook.shortLabel} · Ch.{' '}
                      {currentSection.sectionNumber}
                    </p>
                    {currentChapterHadithMatches.map((h) => (
                      <button
                        key={h.hadithNumber}
                        type="button"
                        onClick={() =>
                          handleJumpToChapterHadith(
                            currentBook.id,
                            currentSection.sectionNumber,
                            h.hadithNumber
                          )
                        }
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] space-y-0.5"
                      >
                        <p className="text-xs font-semibold text-[#15803D]">
                          Hadith #{h.hadithNumber}
                          {h.narrator ? ` · ${h.narrator}` : ''}
                        </p>
                        <p className="text-xs text-[#0F2419] line-clamp-2">
                          {getResolvedHindiText(
                            currentBook.id,
                            currentSection.sectionNumber,
                            h,
                            localHindiMap
                          ) || 'हिंदी अनुवाद लोड हो रहा है...'}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {searchingOffline && (
                  <div className="px-4 py-3 flex items-center gap-2 text-xs text-[#4A6355]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                    <span>Searching locally saved Hadiths...</span>
                  </div>
                )}

                {!searchingOffline && offlineSearchHits.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      Matching Hadiths in Saved Chapters
                    </p>
                    {offlineSearchHits.map((hit, idx) => (
                      <button
                        key={`${hit.bookId}-${hit.sectionNumber}-${hit.hadithNumber}-${idx}`}
                        type="button"
                        onClick={() =>
                          handleJumpToChapterHadith(
                            hit.bookId,
                            hit.sectionNumber,
                            hit.hadithNumber
                          )
                        }
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] space-y-0.5"
                      >
                        <p className="text-xs font-semibold text-[#14532D]">
                          {hit.bookEnglishName} · Hadith #{hit.hadithNumber} ·{' '}
                          {hit.sectionTitle}
                        </p>
                        <p className="text-xs text-[#4A6355] line-clamp-2">
                          {hit.hindiSnippet}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {!jumpTarget &&
                  bookSuggestions.length === 0 &&
                  sectionSuggestions.length === 0 &&
                  currentChapterHadithMatches.length === 0 &&
                  !searchingOffline &&
                  offlineSearchHits.length === 0 && (
                    <div className="px-4 py-4 text-xs text-[#4A6355]">
                      No Hadith or chapter matched &ldquo;{searchQuery}&rdquo;.
                      Try &ldquo;Bukhari 1&rdquo;, &ldquo;Muslim 2564&rdquo;,
                      &ldquo;Prayer&rdquo;, or &ldquo;Fasting&rdquo;.
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* 2. Sihah Sittah Book Selector + Chapter Header & Controls */}
          <section className="rounded-3xl border border-[#E2EBE4] bg-white p-4 sm:p-5 space-y-4">
            {/* 6 Sihah Sittah Book Switcher */}
            <div
              role="tablist"
              aria-label="Sihah Sittah Collections"
              className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
            >
              {HADITH_BOOKS.map((book) => {
                const isSelected = book.id === selectedBookId;
                return (
                  <button
                    key={book.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSelectBook(book.id)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#15803D] text-white shadow-2xs'
                        : 'bg-[#F2F6F3] text-[#2E523A] hover:bg-[#E2EBE4]/70'
                    }`}
                  >
                    {book.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Respectful Scholarly & Authenticity Disclaimer */}
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex items-start gap-2 text-[11px] sm:text-xs text-[#4A6355]">
              <Info className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Arabic text &amp; grades sourced from Sihah Sittah · Hindi
                translation is AI-assisted. Please report any translation
                inaccuracy for Mufti/Admin review.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h1 className="font-serif text-xl sm:text-2xl font-bold text-[#0F2419]">
                    {currentBook.englishName}
                  </h1>
                  <span className="font-quran-arabic text-xl sm:text-2xl text-[#14532D]">
                    {currentBook.arabicName}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#4A6355]">
                  {currentBook.hindiName} · Chapter{' '}
                  {currentSection.sectionNumber}: {currentSection.title} ·{' '}
                  Hadiths #{currentSection.firstHadith}–
                  {currentSection.lastHadith}
                </p>
              </div>

              <button
                type="button"
                disabled={!chapterData || loadingChapter}
                onClick={handleToggleMainPlayPause}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isPlayingActive ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" />
                    <span>Pause Narration</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {playbackStatus === 'paused'
                        ? 'Resume Narration'
                        : 'Play Continuous'}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Three Top Playback Mode Buttons */}
            <div
              role="group"
              aria-label="Hadith Audio Playback Mode"
              className="grid grid-cols-3 gap-1.5 p-1 bg-[#F2F6F3] rounded-xl"
            >
              <button
                type="button"
                onClick={() => handleSelectPlaybackMode('both')}
                className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap truncate ${
                  playbackMode === 'both'
                    ? 'bg-white text-[#14532D] shadow-xs'
                    : 'text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Both (AR + HI)
              </button>
              <button
                type="button"
                onClick={() => handleSelectPlaybackMode('arabic')}
                className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap truncate ${
                  playbackMode === 'arabic'
                    ? 'bg-white text-[#14532D] shadow-xs'
                    : 'text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Arabic Only
              </button>
              <button
                type="button"
                onClick={() => handleSelectPlaybackMode('hindi')}
                className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap truncate ${
                  playbackMode === 'hindi'
                    ? 'bg-white text-[#14532D] shadow-xs'
                    : 'text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Hindi Only
              </button>
            </div>

            {/* Speed, Auto-Scroll, Loop & Offline Storage Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#4A6355]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={cyclePlaybackRate}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] font-medium text-[#0F2419] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Gauge className="w-3.5 h-3.5 text-[#15803D]" />
                  <span className="font-mono tabular-nums">{playbackRate}x</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoScroll((v) => !v)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    autoScroll
                      ? 'border-[#15803D]/35 bg-[#F2F6F3] text-[#14532D]'
                      : 'border-[#E2EBE4] bg-[#FAFBF9] text-[#4A6355]'
                  }`}
                >
                  <span>Auto-Scroll: {autoScroll ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={cycleLoopMode}
                  aria-label={`Repeat mode: ${loopLabel}`}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    loopMode !== 'off'
                      ? 'border-[#15803D]/35 bg-[#F2F6F3] text-[#14532D]'
                      : 'border-[#E2EBE4] bg-[#FAFBF9] text-[#4A6355]'
                  }`}
                >
                  {loopMode === 'hadith' ? (
                    <Repeat1 className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Repeat
                      className={`w-3.5 h-3.5 ${
                        loopMode === 'chapter'
                          ? 'text-[#15803D]'
                          : 'text-[#4A6355]'
                      }`}
                    />
                  )}
                  <span>{loopLabel}</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!chapterData || loadingChapter}
                onClick={() => void handleToggleOfflineCacheForCurrentChapter()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] font-medium text-[#0F2419] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                {currentOfflineSummary ? (
                  <>
                    <Trash2 className="w-3.5 h-3.5 text-[#15803D]" />
                    <span>
                      Cached ({formatBytesCompact(currentOfflineSummary.totalBytes)})
                    </span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3.5 h-3.5 text-[#15803D]" />
                    <span>
                      {isDownloadingThisChapter
                        ? `Downloading ${offlineDownloadProgress?.done ?? 0}/${offlineDownloadProgress?.total ?? 0}`
                        : 'Save Chapter Offline'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* 3. Loading / Error / Hadith Cards */}
          {loadingChapter ? (
            <div className="rounded-3xl border border-[#E2EBE4] bg-white p-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#15803D]" />
              <p className="text-sm font-medium text-[#4A6355]">
                Loading {currentBook.shortLabel} · {currentSection.title} (Arabic
                &amp; Hindi)...
              </p>
            </div>
          ) : loadError ? (
            <div className="rounded-3xl border border-red-200 bg-white p-6 text-center space-y-3">
              <WifiOff className="w-7 h-7 text-red-600 mx-auto" />
              <p className="text-sm font-semibold text-[#0F2419]">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => void loadChapter(selectedBookId, selectedSectionNum)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {translationProgress?.isTranslating && (
                <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0 text-[#14532D] font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D] shrink-0" />
                      <span className="truncate">
                        Translating chapter to Hindi in background ·{' '}
                        {translationProgress.translatedCount}/
                        {translationProgress.totalCount} saved offline
                      </span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#15803D] shrink-0">
                      {Math.round(
                        (translationProgress.translatedCount /
                          Math.max(1, translationProgress.totalCount)) *
                          100
                      )}
                      %
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#E2EBE4] overflow-hidden">
                    <div
                      className="h-full bg-[#15803D] transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (translationProgress.translatedCount /
                              Math.max(1, translationProgress.totalCount)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {chapterData?.hadiths.map((hadith, idx) => {
                const isActive = idx === activeHadithIndex;
                const isPlayingThisArabic =
                  isActive && playbackStatus === 'playing_arabic';
                const isPausingThisBetween =
                  isActive && playbackStatus === 'pausing_between';
                const isPlayingThisHindi =
                  isActive && playbackStatus === 'playing_hindi';

                const cacheKey = buildHadithCacheKey(
                  currentBook.id,
                  currentSection.sectionNumber,
                  hadith.hadithNumber
                );
                const resolvedHindiText = getResolvedHindiText(
                  currentBook.id,
                  currentSection.sectionNumber,
                  hadith,
                  localHindiMap
                );
                const hasTranslationSource = Boolean(
                  getHadithTranslationSourceText(hadith)
                );
                const isTranslatingThisHindi =
                  !resolvedHindiText &&
                  hasTranslationSource &&
                  (Boolean(gtxTranslatingKeys[cacheKey]) ||
                    !gtxFailedKeys[cacheKey]);
                const isFailedThisHindi =
                  !resolvedHindiText &&
                  hasTranslationSource &&
                  Boolean(gtxFailedKeys[cacheKey]);

                const gradeTone =
                  hadith.grade.label === 'Sahih'
                    ? 'text-[#15803D]'
                    : hadith.grade.label === 'Hasan'
                      ? 'text-amber-700'
                      : 'text-[#4A6355]';

                return (
                  <article
                    key={`${currentBook.id}-${currentSection.sectionNumber}-${hadith.hadithNumber}-${idx}`}
                    ref={(el) => {
                      hadithCardRefs.current[hadith.hadithNumber] =
                        el as HTMLDivElement | null;
                    }}
                    className={`rounded-3xl border p-4 sm:p-5 space-y-4 transition-colors ${
                      isActive
                        ? 'border-[#15803D]/55 bg-[#F2F6F3]/80 shadow-xs'
                        : 'border-[#E2EBE4] bg-white'
                    }`}
                  >
                    {/* Hadith Metadata Header Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#4A6355]">
                        <span className="font-mono font-bold tabular-nums text-[#14532D]">
                          {currentBook.shortLabel} #{hadith.hadithNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          title={hadith.grade.detail}
                          className={`font-semibold ${gradeTone}`}
                        >
                          {hadith.grade.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[180px] sm:max-w-[260px]">
                          {currentSection.title}
                        </span>
                        {hadith.adminVerified && (
                          <span
                            title={
                              hadith.adminVerifiedBy
                                ? `Verified by ${hadith.adminVerifiedBy}`
                                : 'Verified by Admin / Mufti'
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#15803D] text-white text-[11px] font-semibold shrink-0"
                          >
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            <span>Admin / Mufti Verified</span>
                          </span>
                        )}
                        {(isPlayingThisArabic ||
                          isPausingThisBetween ||
                          isPlayingThisHindi ||
                          (isActive && playbackStatus === 'paused')) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                              <HadithEqualizerBars
                                active={
                                  isPlayingThisArabic || isPlayingThisHindi
                                }
                              />
                              <span>
                                {isPlayingThisArabic
                                  ? 'Speaking Arabic'
                                  : isPausingThisBetween
                                    ? 'Pause 2.5s...'
                                    : isPlayingThisHindi
                                      ? 'Speaking Hindi'
                                      : 'Paused'}
                              </span>
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void runContinuousHadith(idx, 'auto')}
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-xs font-semibold text-[#14532D] flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play From Here</span>
                      </button>
                    </div>

                    {/* Arabic Hadith Text + Individual Arabic Play Button */}
                    {hadith.arabicText && (
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => void handlePlayIndividualTrack(idx, 'ar')}
                          aria-label={
                            isPlayingThisArabic
                              ? `Pause Arabic Hadith ${hadith.hadithNumber}`
                              : `Play Arabic Hadith ${hadith.hadithNumber}`
                          }
                          className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 mt-1 transition-colors ${
                            isPlayingThisArabic
                              ? 'bg-[#15803D] border-[#15803D] text-white'
                              : 'bg-[#FAFBF9] border-[#E2EBE4] hover:bg-[#F2F6F3] text-[#14532D]'
                          }`}
                        >
                          {isPlayingThisArabic ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>Arabic</span>
                        </button>

                        <p
                          dir="rtl"
                          className="flex-1 font-quran-arabic text-xl sm:text-[26px] leading-[2.05] text-right text-[#0F2419] select-text"
                        >
                          {hadith.arabicText}
                        </p>
                      </div>
                    )}

                    <div className="border-t border-[#E2EBE4]/80" />

                    {/* Hindi Translation Text + Individual Hindi Play Button */}
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => void handlePlayIndividualTrack(idx, 'hi')}
                        aria-label={
                          isPlayingThisHindi
                            ? `Pause Hindi Hadith ${hadith.hadithNumber}`
                            : `Play Hindi Hadith ${hadith.hadithNumber}`
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                          isPlayingThisHindi
                            ? 'bg-[#15803D] border-[#15803D] text-white'
                            : 'bg-[#FAFBF9] border-[#E2EBE4] hover:bg-[#F2F6F3] text-[#14532D]'
                        }`}
                      >
                        {isPlayingThisHindi ? (
                          <Pause className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>Hindi</span>
                      </button>

                      <div className="flex-1 space-y-1.5 min-w-0">
                        {resolvedHindiText ? (
                          <p className="text-[15px] sm:text-base leading-relaxed text-[#2E523A] select-text">
                            {resolvedHindiText}
                          </p>
                        ) : isTranslatingThisHindi ? (
                          <p className="text-sm font-medium text-[#15803D] flex items-center gap-2 py-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>हिंदी अनुवाद लोड हो रहा है...</span>
                          </p>
                        ) : isFailedThisHindi ? (
                          <div className="space-y-1.5 py-0.5">
                            <p className="text-xs font-medium text-amber-800">
                              हिंदी अनुवाद लोड नहीं हो सका। इंटरनेट चेक करके पुनः प्रयास करें।
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void ensureHadithHindiText(
                                  currentBook.id,
                                  currentSection.sectionNumber,
                                  hadith
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#E2EBE4] text-xs font-semibold text-[#14532D] transition-colors"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>हिंदी में अनुवाद करें</span>
                            </button>
                          </div>
                        ) : (
                          <p className="text-sm text-[#4A6355]">
                            अनुवाद उपलब्ध नहीं है।
                          </p>
                        )}
                        <p className="text-[11px] text-[#4A6355]">
                          {hadith.referenceText} · {hadith.grade.detail}
                        </p>
                      </div>
                    </div>

                    {/* Card Bottom Actions: Report Correction (All Members) & Verify / Edit Hindi (Super Admin) */}
                    <div className="pt-2 border-t border-[#E2EBE4]/70 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenReportBox(hadith)}
                          className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                            reportingHadithNum === hadith.hadithNumber
                              ? 'border-amber-300 bg-amber-50 text-amber-900'
                              : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#4A6355] hover:text-[#0F2419]'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5 shrink-0" />
                          <span>सुधार भेजें / Report</span>
                        </button>

                        {canSuperAdminVerify && (
                          <button
                            type="button"
                            onClick={() => handleOpenAdminEditBox(hadith)}
                            className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                              editingHadithNum === hadith.hadithNumber
                                ? 'border-[#15803D] bg-[#15803D] text-white'
                                : hadith.adminVerified
                                  ? 'border-[#15803D]/35 bg-[#F2F6F3] text-[#14532D] hover:bg-[#E2EBE4]/70'
                                  : 'border-[#15803D]/35 bg-white hover:bg-[#F2F6F3] text-[#14532D]'
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5 shrink-0" />
                            <span>Verify / Edit Hindi</span>
                          </button>
                        )}
                      </div>

                      {reportingHadithNum === hadith.hadithNumber && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-amber-950">
                              Report Translation Correction ·{' '}
                              {currentBook.shortLabel} Ch.{' '}
                              {currentSection.sectionNumber} · Hadith #
                              {hadith.hadithNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setReportingHadithNum(null);
                                setReportCommentDraft('');
                              }}
                              aria-label="Close report form"
                              className="p-1 rounded-lg text-amber-900/70 hover:bg-amber-100"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={reportCommentDraft}
                            onChange={(e) =>
                              setReportCommentDraft(e.target.value)
                            }
                            placeholder="यहाँ हिंदी अनुवाद की गलती या सुझाव लिखें... / Describe what needs correction for Mufti/Admin review..."
                            className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs text-[#0F2419] placeholder:text-[#4A6355]/75 focus:outline-none focus:ring-2 focus:ring-[#15803D] resize-y"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReportingHadithNum(null);
                                setReportCommentDraft('');
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white text-xs font-semibold text-[#4A6355] hover:text-[#0F2419]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={
                                submittingReport || !reportCommentDraft.trim()
                              }
                              onClick={() =>
                                void handleSubmitCorrectionComment(hadith)
                              }
                              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {submittingReport ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {submittingReport
                                  ? 'Sending...'
                                  : 'Submit Report'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}

                      {canSuperAdminVerify &&
                        editingHadithNum === hadith.hadithNumber && (
                          <div className="rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#14532D] inline-flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                                Super Admin / Mufti · Edit &amp; Verify Hindi
                                (Hadith #{hadith.hadithNumber})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingHadithNum(null);
                                  setEditHindiDraft('');
                                }}
                                aria-label="Close Hindi editor"
                                className="p-1 rounded-lg text-[#14532D]/70 hover:bg-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              rows={3}
                              value={editHindiDraft}
                              onChange={(e) => setEditHindiDraft(e.target.value)}
                              placeholder="Enter verified Hindi Devanagari translation..."
                              className="w-full px-3 py-2 rounded-xl border border-[#15803D]/25 bg-white text-xs sm:text-sm text-[#0F2419] focus:outline-none focus:ring-2 focus:ring-[#15803D] resize-y"
                            />
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] text-[#4A6355]">
                                Saved permanently in local IndexedDB &amp; marked
                                verified.
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingHadithNum(null);
                                    setEditHindiDraft('');
                                  }}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white text-xs font-semibold text-[#4A6355]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    savingVerifiedEdit || !editHindiDraft.trim()
                                  }
                                  onClick={() =>
                                    void handleSaveAdminVerifiedHindi(hadith)
                                  }
                                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  {savingVerifiedEdit ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {savingVerifiedEdit
                                      ? 'Saving...'
                                      : 'Save & Mark Verified'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom MP3 Mini-Player Bar */}
      <div className="sticky bottom-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E2EBE4] px-3 sm:px-6 py-2 pb-safe shrink-0">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              {(isPlayingActive || playbackStatus === 'paused') && (
                <HadithEqualizerBars active={isAudioSounding} />
              )}
              <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                {currentBook.shortLabel} · Hadith{' '}
                <span className="font-mono tabular-nums">
                  #{activeHadith?.hadithNumber ?? currentSection.firstHadith}
                </span>
              </p>
            </div>
            <p className="text-[11px] text-[#15803D] font-medium truncate">
              {statusText}
              {loopMode !== 'off' ? ` · ${loopLabel}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleLoopMode}
              title={loopLabel}
              aria-label={`Cycle repeat mode (current: ${loopLabel})`}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
                loopMode !== 'off'
                  ? 'bg-[#F2F6F3] text-[#15803D]'
                  : 'text-[#4A6355] hover:bg-[#F2F6F3]'
              }`}
            >
              {loopMode === 'hadith' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={!chapterData || activeHadithIndex <= 0}
              onClick={handlePrevHadith}
              aria-label="Previous Hadith"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] disabled:opacity-40 transition-colors"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              disabled={!chapterData || loadingChapter}
              onClick={handleToggleMainPlayPause}
              aria-label={isPlayingActive ? 'Pause' : 'Play'}
              className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 transition-colors"
            >
              {isPlayingActive ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              disabled={
                !chapterData ||
                activeHadithIndex >= (chapterData?.hadiths.length ?? 1) - 1
              }
              onClick={handleNextHadith}
              aria-label="Next Hadith"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] disabled:opacity-40 transition-colors"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            {(isPlayingActive || playbackStatus === 'paused') && (
              <button
                type="button"
                onClick={stopAllAudio}
                aria-label="Stop narration"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Book Chapters Drawer */}
      {chapterDrawerOpen && (
        <div
          onClick={() => {
            closeOnDrawerBackRef.current = false;
            setChapterDrawerOpen(false);
          }}
          className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-xs flex justify-start"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white h-full border-r border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 pb-3.5 pt-safe-header border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-serif text-base font-semibold text-[#0F2419] truncate">
                  {currentBook.englishName}
                </h2>
                <p className="text-xs text-[#4A6355] truncate">
                  {activeBookSections.length} Chapters · Arabic + Hindi
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (closeOnDrawerBackRef.current) {
                    handleCloseModal();
                  } else {
                    setChapterDrawerOpen(false);
                  }
                }}
                aria-label="Close chapter list"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/60 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-3 py-2.5 border-b border-[#E2EBE4] bg-white shrink-0">
              <input
                type="text"
                value={drawerFilter}
                onChange={(e) => setDrawerFilter(e.target.value)}
                placeholder={`Filter ${currentBook.shortLabel} chapters...`}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] placeholder:text-[#4A6355]/75 focus:outline-none focus:ring-2 focus:ring-[#15803D]"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E2EBE4]/70">
              {filteredDrawerSections.map((sec) => {
                const isSelected =
                  sec.sectionNumber === currentSection.sectionNumber;
                const secKey = `${currentBook.id}:${sec.sectionNumber}`;
                const isCached = Boolean(offlineSummaries[secKey]);
                return (
                  <button
                    key={sec.sectionNumber}
                    type="button"
                    onClick={() =>
                      handleJumpToChapterHadith(
                        currentBook.id,
                        sec.sectionNumber
                      )
                    }
                    className={`w-full min-h-[60px] px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-[#F2F6F3]' : 'hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg font-mono text-xs font-bold tabular-nums flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#15803D] text-white'
                            : 'bg-[#F2F6F3] text-[#14532D]'
                        }`}
                      >
                        {sec.sectionNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F2419] truncate">
                          {sec.title}
                        </p>
                        <p className="text-xs text-[#4A6355] truncate">
                          Hadiths #{sec.firstHadith}–{sec.lastHadith}
                          {isCached ? ' · Offline Ready' : ''}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
