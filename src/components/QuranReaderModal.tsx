import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Gauge,
  HardDrive,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Share2,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Sun,
  Timer,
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
  getNativeAudioPlaybackState,
  isNativeAudioPlayerAvailable,
  isNativeTtsAvailable,
  NativePlaylistStateEvent,
  NativePlaylistTrack,
  nextNativeAudioTrack,
  pauseNativeAudioPlaylist,
  playNativeAudioPlaylist,
  prevNativeAudioTrack,
  resumeNativeAudioPlaylist,
  setNativeAudioLoopMode,
  setNativeAudioSpeed,
  setNativeBackgroundSession,
  speakNativeTts,
  stopNativeAudioPlaylist,
  stopNativeTts,
  subscribeNativeAudioPlaylistState,
} from '../lib/capacitorBridge';
import { formatBytesCompact } from '../lib/mediaOptimization';
import {
  getSurahMetaByNumber,
  QURAN_SURAH_CATALOG,
  QuranQuickJumpItem,
  QuranSurahMeta,
  searchQuickJumps,
  searchSurahCatalog,
} from '../lib/quranCatalog';
import {
  buildHindiTtsAudioUrl,
  downloadSurahAudioForOffline,
  fetchSurahWithHindi,
  getCachedAudioObjectUrl,
  listOfflineAudioSurahs,
  OfflineCachedSurahSummary,
  QuranAyah,
  QuranGlobalSearchHit,
  QuranPlaybackMode,
  QuranSurahData,
  readQuranPrefs,
  removeSurahOfflineAudio,
  searchQuranHindiKeyword,
  writeQuranPrefs,
} from '../lib/quranService';
import { supabase } from '../lib/supabase';

interface QuranReaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotifyToast?: (message: string) => void;
}

type PlaybackStatus =
  | 'idle'
  | 'playing_arabic'
  | 'pausing_between'
  | 'playing_hindi'
  | 'paused';

type LoopMode = 'off' | 'ayah' | 'surah';

const SPEED_OPTIONS = [0.85, 1, 1.25, 1.5] as const;
const BOTH_MODE_PAUSE_MS = 2500;

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

type BrowserNotifPermission = 'default' | 'granted' | 'denied' | 'unsupported';

function readNotificationPermission(): BrowserNotifPermission {
  try {
    if (
      typeof window === 'undefined' ||
      typeof Notification === 'undefined' ||
      !('Notification' in window)
    ) {
      return 'unsupported';
    }
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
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
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);
    // Remaining bytes are zeroed PCM silence

    const blob = new Blob([buffer], { type: 'audio/wav' });
    cachedSilentGapWavUrl = URL.createObjectURL(blob);
    return cachedSilentGapWavUrl;
  } catch {
    return null;
  }
}

let cachedSilentLoopWavUrl: string | null = null;

function getSilentLoopWavUrl(): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  if (cachedSilentLoopWavUrl) return cachedSilentLoopWavUrl;

  try {
    const sampleRate = 8000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const numSamples = sampleRate; // 1 second silent loop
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
    cachedSilentLoopWavUrl = URL.createObjectURL(blob);
    return cachedSilentLoopWavUrl;
  } catch {
    return null;
  }
}

const QuranEqualizerBars: React.FC<{ active: boolean }> = ({ active }) => (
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

type SleepTimerTab = 'duration' | 'clock';
type SleepMeridiemMode = 'auto' | 'AM' | 'PM';

const SLEEP_QUICK_CHIPS: readonly { label: string; seconds: number }[] = [
  { label: '15m', seconds: 15 * 60 },
  { label: '30m', seconds: 30 * 60 },
  { label: '45m', seconds: 45 * 60 },
  { label: '1h', seconds: 60 * 60 },
];

const SLEEP_CLOCK_PRESETS: readonly {
  label: string;
  input: string;
  meridiem: SleepMeridiemMode;
}[] = [
  { label: '10:00 PM', input: '10:00', meridiem: 'PM' },
  { label: '11:00 PM', input: '11:00', meridiem: 'PM' },
  { label: '11:30 PM', input: '11:30', meridiem: 'PM' },
  { label: '5:00 AM', input: '05:00', meridiem: 'AM' },
];

const MAX_SLEEP_TIMER_SECONDS = 23 * 3600 + 59 * 60 + 59;
const SLEEP_FADE_DURATION_MS = 3000;

function formatSleepCountdownPill(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatSleepCountdownFull(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationDigitsMask(digits: string): string {
  const padded = digits.replace(/\D/g, '').slice(-6).padStart(6, '0');
  return `${padded.slice(0, 2)}:${padded.slice(2, 4)}:${padded.slice(4, 6)}`;
}

function parseDurationDigitsToSeconds(digits: string): number {
  const padded = digits.replace(/\D/g, '').slice(-6).padStart(6, '0');
  const hh = Number.parseInt(padded.slice(0, 2), 10) || 0;
  const mm = Number.parseInt(padded.slice(2, 4), 10) || 0;
  const ss = Number.parseInt(padded.slice(4, 6), 10) || 0;
  return hh * 3600 + mm * 60 + ss;
}

function formatRelativeHinglishDuration(totalSec: number): string {
  const safe = Math.max(1, Math.floor(totalSec));
  if (safe < 60) {
    return `${safe} sec`;
  }
  const roundedMinutes = Math.max(1, Math.round(safe / 60));
  const hrs = Math.floor(roundedMinutes / 60);
  const mins = roundedMinutes % 60;
  if (hrs === 0) return `${mins} min`;
  if (mins === 0) return `${hrs} hr`;
  return `${hrs} hr ${mins} min`;
}

function getHinglishDayPeriod(hour24: number): 'Subah' | 'Dopahar' | 'Shaam' | 'Raat' {
  if (hour24 >= 4 && hour24 < 12) return 'Subah';
  if (hour24 >= 12 && hour24 < 16) return 'Dopahar';
  if (hour24 >= 16 && hour24 < 19) return 'Shaam';
  return 'Raat';
}

function formatClock12Hour(hour24: number, minute: number): string {
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${meridiem}`;
}

function formatStopAtHinglishLabel(targetMs: number, nowMs: number): string {
  const nowDate = new Date(nowMs);
  const targetDate = new Date(targetMs);
  const isSameDay =
    nowDate.getFullYear() === targetDate.getFullYear() &&
    nowDate.getMonth() === targetDate.getMonth() &&
    nowDate.getDate() === targetDate.getDate();
  const dayWord = isSameDay ? 'Aaj' : 'Kal';
  const period = getHinglishDayPeriod(targetDate.getHours());
  const clock12 = formatClock12Hour(
    targetDate.getHours(),
    targetDate.getMinutes()
  );
  return `${dayWord} ${period} ${clock12}`;
}

function formatClockInputValue(raw: string): string {
  const trimmed = raw.replace(/[^0-9:]/g, '');
  if (trimmed.includes(':')) {
    const [hRaw = '', ...rest] = trimmed.split(':');
    const h = hRaw.replace(/\D/g, '').slice(0, 2);
    const m = rest.join('').replace(/\D/g, '').slice(0, 2);
    return `${h}:${m}`;
  }
  const digits = trimmed.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

type SmartClockResolution =
  | { status: 'incomplete' }
  | { status: 'invalid'; message: string }
  | {
      status: 'valid';
      hourRaw: number;
      minute: number;
      resolvedHour24: number;
      resolvedMeridiem: 'AM' | 'PM';
      is24HourDetected: boolean;
      targetMs: number;
      diffSeconds: number;
      clock12Label: string;
      periodLabel: 'Subah' | 'Dopahar' | 'Shaam' | 'Raat';
      stopAtLabel: string;
      relativeLabel: string;
      previewText: string;
    };

function resolveSmartClockTarget(
  input: string,
  meridiemMode: SleepMeridiemMode,
  nowMs: number
): SmartClockResolution {
  const clean = input.trim();
  if (!clean) return { status: 'incomplete' };

  let hStr = '';
  let mStr = '';
  if (clean.includes(':')) {
    const parts = clean.split(':');
    hStr = (parts[0] || '').replace(/\D/g, '');
    mStr = (parts[1] || '').replace(/\D/g, '');
    if (hStr.length === 0 || mStr.length < 2) {
      return { status: 'incomplete' };
    }
  } else {
    const digits = clean.replace(/\D/g, '');
    if (digits.length < 4) {
      return { status: 'incomplete' };
    }
    hStr = digits.slice(0, 2);
    mStr = digits.slice(2, 4);
  }

  const hh = Number.parseInt(hStr, 10);
  const mm = Number.parseInt(mStr, 10);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh > 23 || mm > 59) {
    return {
      status: 'invalid',
      message: 'Valid time daalein (Hour: 00–23, Minute: 00–59).',
    };
  }

  const nextOccurrenceMs = (hour24: number): number => {
    const d = new Date(nowMs);
    d.setHours(hour24, mm, 0, 0);
    if (d.getTime() <= nowMs) {
      d.setDate(d.getDate() + 1);
    }
    return d.getTime();
  };

  const is24HourDetected = hh >= 13 || hh === 0;
  let resolvedHour24: number;
  let resolvedMeridiem: 'AM' | 'PM';
  let targetMs: number;

  if (is24HourDetected) {
    resolvedHour24 = hh;
    resolvedMeridiem = hh >= 12 ? 'PM' : 'AM';
    targetMs = nextOccurrenceMs(hh);
  } else {
    const amH24 = hh === 12 ? 0 : hh;
    const pmH24 = hh === 12 ? 12 : hh + 12;
    if (meridiemMode === 'AM') {
      resolvedHour24 = amH24;
      resolvedMeridiem = 'AM';
      targetMs = nextOccurrenceMs(amH24);
    } else if (meridiemMode === 'PM') {
      resolvedHour24 = pmH24;
      resolvedMeridiem = 'PM';
      targetMs = nextOccurrenceMs(pmH24);
    } else {
      const amMs = nextOccurrenceMs(amH24);
      const pmMs = nextOccurrenceMs(pmH24);
      if (amMs <= pmMs) {
        resolvedHour24 = amH24;
        resolvedMeridiem = 'AM';
        targetMs = amMs;
      } else {
        resolvedHour24 = pmH24;
        resolvedMeridiem = 'PM';
        targetMs = pmMs;
      }
    }
  }

  const diffSeconds = Math.max(1, Math.ceil((targetMs - nowMs) / 1000));
  const periodLabel = getHinglishDayPeriod(resolvedHour24);
  const clock12Label = formatClock12Hour(resolvedHour24, mm);
  const stopAtLabel = formatStopAtHinglishLabel(targetMs, nowMs);
  const relativeLabel = formatRelativeHinglishDuration(diffSeconds);

  return {
    status: 'valid',
    hourRaw: hh,
    minute: mm,
    resolvedHour24,
    resolvedMeridiem,
    is24HourDetected,
    targetMs,
    diffSeconds,
    clock12Label,
    periodLabel,
    stopAtLabel,
    relativeLabel,
    previewText: `${stopAtLabel} par Quran audio ruk jayega (${relativeLabel} baad)`,
  };
}

export const QuranReaderModal: React.FC<QuranReaderModalProps> = ({
  isOpen,
  onClose,
  onNotifyToast,
}) => {
  const initialPrefs = useMemo(() => readQuranPrefs(), []);

  const [selectedSurahNum, setSelectedSurahNum] = useState<number>(
    initialPrefs.surahNumber
  );
  const [surahData, setSurahData] = useState<QuranSurahData | null>(null);
  const [loadingSurah, setLoadingSurah] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [playbackMode, setPlaybackMode] = useState<QuranPlaybackMode>(
    initialPrefs.mode
  );
  const [playbackRate, setPlaybackRate] = useState<number>(
    initialPrefs.playbackRate
  );
  const [autoScroll, setAutoScroll] = useState<boolean>(
    initialPrefs.autoScroll
  );
  const [loopMode, setLoopMode] = useState<LoopMode>('off');

  const [activeAyahIndex, setActiveAyahIndex] = useState<number>(
    Math.max(0, initialPrefs.ayahNumber - 1)
  );
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');
  const [pausedStep, setPausedStep] = useState<'arabic' | 'hindi'>('arabic');
  const [activeSoloTrack, setActiveSoloTrack] = useState<'ar' | 'hi' | null>(
    null
  );
  const [copiedAyahNum, setCopiedAyahNum] = useState<number | null>(null);

  // Smart live search states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  const [globalSearchHits, setGlobalSearchHits] = useState<
    QuranGlobalSearchHit[]
  >([]);
  const [searchingGlobal, setSearchingGlobal] = useState<boolean>(false);

  // Surah list drawer & offline cache states
  const [surahDrawerOpen, setSurahDrawerOpen] = useState<boolean>(false);
  const [offlineSummaries, setOfflineSummaries] = useState<
    Record<number, OfflineCachedSurahSummary>
  >({});
  const [downloadingOfflineSurah, setDownloadingOfflineSurah] = useState<
    number | null
  >(null);
  const [offlineDownloadProgress, setOfflineDownloadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<BrowserNotifPermission>(
    () => readNotificationPermission()
  );
  const [bgPlayTipOpen, setBgPlayTipOpen] = useState<boolean>(false);

  // Quran Sleep Timer states
  const [sleepModalOpen, setSleepModalOpen] = useState<boolean>(false);
  const [sleepTab, setSleepTab] = useState<SleepTimerTab>('duration');
  const [sleepDurationDigits, setSleepDurationDigits] = useState<string>('');
  const [sleepClockInput, setSleepClockInput] = useState<string>('');
  const [sleepMeridiemMode, setSleepMeridiemMode] =
    useState<SleepMeridiemMode>('auto');
  const [sleepTimerEndAt, setSleepTimerEndAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [sleepStopLabel, setSleepStopLabel] = useState<string>('');
  const [isSleepFading, setIsSleepFading] = useState<boolean>(false);
  const [sleepPreviewNowMs, setSleepPreviewNowMs] = useState<number>(() =>
    Date.now()
  );
  const sleepCompletedRef = useRef<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const preloadedTracksRef = useRef<
    Map<string, { url: string; isObjectUrl: boolean }>
  >(new Map());
  const preloadingKeysRef = useRef<Set<string>>(new Set());
  const activeObjectUrlRef = useRef<string | null>(null);
  const ttsUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const activeGapCancelRef = useRef<(() => void) | null>(null);
  const activeTrackCancelRef = useRef<(() => void) | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const playSessionIdRef = useRef<number>(0);
  const nativePlaylistActiveRef = useRef<boolean>(false);
  const nativePlaylistSoloRef = useRef<boolean>(false);
  const activeAyahIndexRef = useRef<number>(activeAyahIndex);
  activeAyahIndexRef.current = activeAyahIndex;
  const downloadAbortRef = useRef<AbortController | null>(null);
  const pendingJumpAyahRef = useRef<number | null>(
    initialPrefs.ayahNumber > 1 ? initialPrefs.ayahNumber : null
  );
  const ayahCardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const playbackModeRef = useRef<QuranPlaybackMode>(playbackMode);
  playbackModeRef.current = playbackMode;
  const playbackRateRef = useRef<number>(playbackRate);
  playbackRateRef.current = playbackRate;
  const autoScrollRef = useRef<boolean>(autoScroll);
  autoScrollRef.current = autoScroll;
  const loopModeRef = useRef<LoopMode>(loopMode);
  loopModeRef.current = loopMode;
  const surahDataRef = useRef<QuranSurahData | null>(surahData);
  surahDataRef.current = surahData;
  const playbackStatusRef = useRef<PlaybackStatus>(playbackStatus);
  playbackStatusRef.current = playbackStatus;

  const stopKeepAliveAudio = useCallback(() => {
    if (!keepAliveAudioRef.current) return;
    try {
      keepAliveAudioRef.current.onended = null;
      keepAliveAudioRef.current.onerror = null;
      keepAliveAudioRef.current.loop = false;
      keepAliveAudioRef.current.pause();
      keepAliveAudioRef.current.currentTime = 0;
    } catch {
      // ignore keep-alive pause errors
    }
  }, []);

  const stopTtsFallbackInfra = useCallback(() => {
    ttsUtteranceRef.current = null;
    stopKeepAliveAudio();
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
  }, [stopKeepAliveAudio]);

  const clearPreloadedTracks = useCallback(() => {
    preloadingKeysRef.current.clear();
    for (const entry of preloadedTracksRef.current.values()) {
      if (entry.isObjectUrl && entry.url !== activeObjectUrlRef.current) {
        URL.revokeObjectURL(entry.url);
      }
    }
    preloadedTracksRef.current.clear();
  }, []);

  const cancelActivePlaybackKeepFocus = useCallback(() => {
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
      audioRef.current.muted = false;
      audioRef.current.volume = 1.0;
    }
    stopTtsFallbackInfra();
  }, [stopTtsFallbackInfra]);

  const stopAllAudio = useCallback(() => {
    cancelActivePlaybackKeepFocus();
    if (nativePlaylistActiveRef.current || isNativeAudioPlayerAvailable()) {
      nativePlaylistActiveRef.current = false;
      nativePlaylistSoloRef.current = false;
      void stopNativeAudioPlaylist();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
    }
    clearPreloadedTracks();
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    setActiveSoloTrack(null);
    setPlaybackStatus('idle');
  }, [cancelActivePlaybackKeepFocus, clearPreloadedTracks]);

  const surahDrawerOpenRef = useRef<boolean>(surahDrawerOpen);
  surahDrawerOpenRef.current = surahDrawerOpen;
  const surahHistoryRef = useRef<number[]>([]);
  const canStepBackToSurahListRef = useRef<boolean>(false);
  const closeOnDrawerBackRef = useRef<boolean>(false);

  const handleCloseModal = useCallback(() => {
    stopAllAudio();
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
    setCopiedAyahNum(null);
    surahHistoryRef.current = [];
    canStepBackToSurahListRef.current = false;
    closeOnDrawerBackRef.current = false;
    setSurahDrawerOpen(false);
    setSearchFocused(false);
    setBgPlayTipOpen(false);
    setSleepModalOpen(false);
    setSleepTimerEndAt(null);
    setSleepRemainingSec(0);
    setSleepStopLabel('');
    setIsSleepFading(false);
    onClose();
  }, [onClose, stopAllAudio]);

  const handleStepBack = useCallback(() => {
    const action = resolveReaderDrawerBackAction({
      drawerOpen: surahDrawerOpenRef.current,
      canStepBackToList: canStepBackToSurahListRef.current,
      closeOnDrawerBack: closeOnDrawerBackRef.current,
      historyLength: surahHistoryRef.current.length,
    });

    if (action === 'close_drawer') {
      closeOnDrawerBackRef.current = false;
      setSurahDrawerOpen(false);
      return;
    }
    if (action === 'open_list') {
      canStepBackToSurahListRef.current = false;
      closeOnDrawerBackRef.current = true;
      setSurahDrawerOpen(true);
      return;
    }
    if (action === 'pop_history') {
      const { popped, next } = popNavStep(surahHistoryRef.current);
      surahHistoryRef.current = next;
      if (typeof popped === 'number' && popped !== selectedSurahNum) {
        stopAllAudio();
        setSearchFocused(false);
        setSearchQuery('');
        pendingJumpAyahRef.current = 1;
        setSelectedSurahNum(popped);
        return;
      }
    }
    handleCloseModal();
  }, [handleCloseModal, selectedSurahNum, stopAllAudio]);

  // Back Navigation Integration: Surah Detail -> Surah List / previous Surah -> caller modal (zero loop)
  useBackHandler(
    isOpen && sleepModalOpen,
    () => setSleepModalOpen(false),
    33
  );
  useBackHandler(isOpen && surahDrawerOpen, handleStepBack, 32);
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

  // Persist user reading position & preferences locally
  useEffect(() => {
    const ayahNum =
      surahData?.ayahs?.[activeAyahIndex]?.numberInSurah ??
      activeAyahIndex + 1;
    writeQuranPrefs({
      surahNumber: selectedSurahNum,
      ayahNumber: ayahNum,
      mode: playbackMode,
      playbackRate,
      autoScroll,
    });
  }, [
    selectedSurahNum,
    activeAyahIndex,
    surahData,
    playbackMode,
    playbackRate,
    autoScroll,
  ]);

  // Load offline cache summary when opened
  const refreshOfflineSummaries = useCallback(async () => {
    const list = await listOfflineAudioSurahs();
    const map: Record<number, OfflineCachedSurahSummary> = {};
    for (const item of list) {
      map[item.surahNumber] = item;
    }
    setOfflineSummaries(map);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refreshOfflineSummaries();
  }, [isOpen, refreshOfflineSummaries]);

  // Stop audio cleanly if modal closes externally
  useEffect(() => {
    if (!isOpen) {
      stopAllAudio();
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
      setCopiedAyahNum(null);
    }
  }, [isOpen, stopAllAudio]);

  useEffect(() => {
    return () => {
      stopAllAudio();
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
      downloadAbortRef.current?.abort();
    };
  }, [stopAllAudio]);

  // Update playback rate & loop mode live on active audio element or native playlist service
  useEffect(() => {
    if (audioRef.current && playbackStatus !== 'pausing_between') {
      audioRef.current.playbackRate = playbackRate;
    }
    if (nativePlaylistActiveRef.current) {
      void setNativeAudioSpeed(playbackRate);
    }
  }, [playbackRate, playbackStatus]);

  useEffect(() => {
    if (nativePlaylistActiveRef.current) {
      void setNativeAudioLoopMode(loopMode);
    }
  }, [loopMode]);

  // Sync notification permission state whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setNotifPermission(readNotificationPermission());
  }, [isOpen]);

  // Fetch Surah when modal opens or selectedSurahNum changes
  const loadSurah = useCallback(async (surahNum: number) => {
    setLoadingSurah(true);
    setLoadError(null);
    try {
      const data = await fetchSurahWithHindi(surahNum);
      setSurahData(data);
      const jumpTarget = pendingJumpAyahRef.current;
      pendingJumpAyahRef.current = null;
      if (jumpTarget && jumpTarget >= 1 && jumpTarget <= data.ayahs.length) {
        const idx = jumpTarget - 1;
        setActiveAyahIndex(idx);
        window.setTimeout(() => {
          ayahCardRefs.current[jumpTarget]?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 120);
      } else {
        setActiveAyahIndex(0);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load Surah right now. Check your connection or open an offline-saved Surah.'
      );
    } finally {
      setLoadingSurah(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadSurah(selectedSurahNum);
  }, [isOpen, selectedSurahNum, loadSurah]);

  // Close search autocomplete when tapping outside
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

  // Debounced global Hindi keyword search via Al-Quran Cloud
  useEffect(() => {
    if (!isOpen) return;
    const q = searchQuery.trim();
    if (q.length < 3 || /^\d+(\s*[:./]\s*\d+)?$/.test(q)) {
      setGlobalSearchHits([]);
      setSearchingGlobal(false);
      return;
    }

    const controller = new AbortController();
    setSearchingGlobal(true);
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchQuranHindiKeyword(q, controller.signal);
        if (!controller.signal.aborted) {
          setGlobalSearchHits(hits);
        }
      } catch {
        if (!controller.signal.aborted) {
          setGlobalSearchHits([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchingGlobal(false);
        }
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [isOpen, searchQuery]);

  const scrollToAyahNumber = useCallback((ayahNumInSurah: number) => {
    window.requestAnimationFrame(() => {
      ayahCardRefs.current[ayahNumInSurah]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  }, []);

  const fetchAuthenticatedHindiTtsBlobUrl = useCallback(
    async (hindiText: string): Promise<string | null> => {
      const trimmed = hindiText.trim();
      if (!trimmed || typeof window === 'undefined') return null;

      const ttsUrl = buildHindiTtsAudioUrl(trimmed);
      if (!ttsUrl) return null;

      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller
        ? window.setTimeout(() => controller.abort(), 8000)
        : null;

      try {
        let accessToken: string | undefined;
        try {
          const { data } = await supabase.auth.getSession();
          accessToken = data.session?.access_token;
        } catch {
          accessToken = undefined;
        }

        const resp = await fetch(ttsUrl, {
          headers: accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : undefined,
          ...(controller ? { signal: controller.signal } : {}),
        });

        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
        if (!resp.ok || contentType.includes('text/html')) {
          return null;
        }
        const blob = await resp.blob();
        if (!blob || blob.size === 0) {
          return null;
        }
        return URL.createObjectURL(blob);
      } catch {
        return null;
      } finally {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
      }
    },
    []
  );

  const preloadTrack = useCallback(
    async (surahNum: number, ayah: QuranAyah | undefined, lang: 'ar' | 'hi') => {
      if (!ayah) return;
      if (lang === 'hi' && !ayah.hindiText.trim()) return;
      const key = `${surahNum}:${ayah.numberInSurah}:${lang}`;
      if (
        preloadedTracksRef.current.has(key) ||
        preloadingKeysRef.current.has(key)
      ) {
        return;
      }

      preloadingKeysRef.current.add(key);
      try {
        const cachedUrl = await getCachedAudioObjectUrl(
          surahNum,
          ayah.numberInSurah,
          lang
        );
        const currentSurahNum = surahDataRef.current?.meta.number ?? surahNum;
        if (currentSurahNum !== surahNum) {
          if (cachedUrl) URL.revokeObjectURL(cachedUrl);
          return;
        }

        let resolvedUrl = cachedUrl;
        let isObjectUrl = Boolean(cachedUrl);

        if (!resolvedUrl && lang === 'hi') {
          resolvedUrl = await fetchAuthenticatedHindiTtsBlobUrl(ayah.hindiText);
          isObjectUrl = Boolean(resolvedUrl);
          const stillSameSurah =
            (surahDataRef.current?.meta.number ?? surahNum) === surahNum;
          if (!stillSameSurah) {
            if (resolvedUrl) URL.revokeObjectURL(resolvedUrl);
            return;
          }
          if (!resolvedUrl) {
            // Do not store broken proxy URL; fallback to Web speechSynthesis cleanly at playback time
            return;
          }
        }

        const url = resolvedUrl || ayah.arabicAudioUrl;

        if (preloadedTracksRef.current.size >= 4) {
          const oldestKey = preloadedTracksRef.current.keys().next().value;
          if (oldestKey) {
            const oldest = preloadedTracksRef.current.get(oldestKey);
            preloadedTracksRef.current.delete(oldestKey);
            if (oldest?.isObjectUrl && oldest.url !== activeObjectUrlRef.current) {
              URL.revokeObjectURL(oldest.url);
            }
          }
        }

        preloadedTracksRef.current.set(key, {
          url,
          isObjectUrl,
        });
      } catch {
        // Ignore preload errors cleanly
      } finally {
        preloadingKeysRef.current.delete(key);
      }
    },
    [fetchAuthenticatedHindiTtsBlobUrl]
  );

  // Low-level audio player returning track outcome
  const playSingleAudioTrack = useCallback(
    async (
      ayah: QuranAyah,
      lang: 'ar' | 'hi',
      sessionId: number
    ): Promise<'ended' | 'aborted' | 'error'> => {
      if (playSessionIdRef.current !== sessionId) return 'aborted';

      // Ensure only ONE <audio> stream runs at a time (pause silent keep-alive before playing audioRef)
      stopKeepAliveAudio();

      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.preload = 'auto';
        audioRef.current.setAttribute('playsinline', 'true');
      }
      const audio = audioRef.current;
      audio.loop = false;
      audio.muted = false;
      audio.volume = 1.0;

      const surahNum = surahDataRef.current?.meta.number ?? selectedSurahNum;
      const trackKey = `${surahNum}:${ayah.numberInSurah}:${lang}`;
      const preloaded = preloadedTracksRef.current.get(trackKey);

      let primarySrc: string | null = null;
      let nextObjectUrl: string | null = null;
      let isCachedBlob = false;

      if (preloaded) {
        const keepInPreloadCache = loopModeRef.current === 'ayah';
        if (!keepInPreloadCache) {
          preloadedTracksRef.current.delete(trackKey);
        }
        primarySrc = preloaded.url;
        isCachedBlob = preloaded.isObjectUrl;
        nextObjectUrl =
          !keepInPreloadCache && preloaded.isObjectUrl ? preloaded.url : null;
      } else {
        const cachedUrl = await getCachedAudioObjectUrl(
          surahNum,
          ayah.numberInSurah,
          lang
        );
        if (playSessionIdRef.current !== sessionId) {
          if (cachedUrl) URL.revokeObjectURL(cachedUrl);
          return 'aborted';
        }
        if (cachedUrl) {
          primarySrc = cachedUrl;
          isCachedBlob = true;
          nextObjectUrl = cachedUrl;
        } else if (lang === 'ar') {
          primarySrc = ayah.arabicAudioUrl;
        } else {
          const ttsBlobUrl = await fetchAuthenticatedHindiTtsBlobUrl(
            ayah.hindiText
          );
          if (playSessionIdRef.current !== sessionId) {
            if (ttsBlobUrl) URL.revokeObjectURL(ttsBlobUrl);
            return 'aborted';
          }
          if (ttsBlobUrl) {
            primarySrc = ttsBlobUrl;
            isCachedBlob = true;
            nextObjectUrl = ttsBlobUrl;
          }
        }
      }

      const prevObjectUrl = activeObjectUrlRef.current;
      activeObjectUrlRef.current = nextObjectUrl;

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
          audio.muted = false;
          audio.volume = 1.0;
          audio.playbackRate = playbackRateRef.current;

          void audio.play().catch(() => {
            finish(playSessionIdRef.current !== sessionId ? 'aborted' : 'error');
          });

          // Revoke previous ayah's blob URL only after handing audio.src the new track
          if (prevObjectUrl && prevObjectUrl !== src) {
            const stillPreloaded = Array.from(
              preloadedTracksRef.current.values()
            ).some((entry) => entry.url === prevObjectUrl);
            if (!stillPreloaded) {
              URL.revokeObjectURL(prevObjectUrl);
            }
          }
        });

      let result: 'ended' | 'aborted' | 'error' = primarySrc
        ? await tryHtmlAudio(primarySrc)
        : 'error';

      // Arabic CDN fallback if primary remote stream failed (never network-retry an offline cached blob)
      if (
        result === 'error' &&
        lang === 'ar' &&
        !isCachedBlob &&
        ayah.arabicAudioFallbackUrl &&
        playSessionIdRef.current === sessionId
      ) {
        result = await tryHtmlAudio(ayah.arabicAudioFallbackUrl);
      }

      // Hindi graceful Native Android TTS / Web SpeechSynthesis fallback if MP3 proxy unreachable
      if (
        result === 'error' &&
        lang === 'hi' &&
        ayah.hindiText.trim() &&
        playSessionIdRef.current === sessionId
      ) {
        if (isNativeTtsAvailable()) {
          const nativeRes = await speakNativeTts({
            text: ayah.hindiText,
            lang: 'hi-IN',
            rate: playbackRateRef.current,
            keepAlive: true,
            title: `Al-Quran · Ayah ${ayah.numberInSurah}`,
            subtitle: 'Hindi Translation Audio',
          });
          result =
            nativeRes.aborted || playSessionIdRef.current !== sessionId
              ? 'aborted'
              : nativeRes.completed
                ? 'ended'
                : 'error';
        } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          result = await new Promise<'ended' | 'aborted' | 'error'>((resolve) => {
            let settled = false;
            const finishTts = (outcome: 'ended' | 'aborted' | 'error') => {
              if (settled) return;
              settled = true;
              activeTrackCancelRef.current = null;
              stopTtsFallbackInfra();
              resolve(outcome);
            };

            activeTrackCancelRef.current = () => finishTts('aborted');

            try {
              // Start dedicated silent low-volume looping <audio> keep-alive while Web Speech speaks
              const silentLoopUrl = getSilentLoopWavUrl();
              if (silentLoopUrl) {
                if (!keepAliveAudioRef.current) {
                  keepAliveAudioRef.current = new Audio(silentLoopUrl);
                  keepAliveAudioRef.current.preload = 'auto';
                  keepAliveAudioRef.current.setAttribute('playsinline', 'true');
                } else if (keepAliveAudioRef.current.src !== silentLoopUrl) {
                  keepAliveAudioRef.current.src = silentLoopUrl;
                }
                keepAliveAudioRef.current.loop = true;
                keepAliveAudioRef.current.muted = false;
                keepAliveAudioRef.current.volume = 0.01;
                void keepAliveAudioRef.current.play().catch(() => {});
              }

              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(ayah.hindiText);
              utter.lang = 'hi-IN';
              utter.rate = playbackRateRef.current;
              ttsUtteranceRef.current = utter;

              utter.onend = () =>
                finishTts(
                  playSessionIdRef.current === sessionId ? 'ended' : 'aborted'
                );
              utter.onerror = (ev) => {
                if (ev.error === 'interrupted' || ev.error === 'canceled') {
                  finishTts('aborted');
                  return;
                }
                finishTts(
                  playSessionIdRef.current === sessionId ? 'error' : 'aborted'
                );
              };

              window.speechSynthesis.speak(utter);
            } catch {
              finishTts('error');
            }
          });
        }
      }

      return result;
    },
    [
      fetchAuthenticatedHindiTtsBlobUrl,
      selectedSurahNum,
      stopKeepAliveAudio,
      stopTtsFallbackInfra,
    ]
  );

  // Active dedicated <audio> keep-alive during the 2.5s gap (NEVER overwrites audioRef)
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
          if (keepAliveAudioRef.current) {
            keepAliveAudioRef.current.onended = null;
            keepAliveAudioRef.current.onerror = null;
            try {
              keepAliveAudioRef.current.pause();
            } catch {
              // ignore pause cleanup
            }
          }
          resolve(completed && playSessionIdRef.current === sessionId);
        };

        activeGapCancelRef.current = () => finish(false);

        const silentUrl = getSilentGapWavUrl(durationMs);
        if (silentUrl) {
          if (!keepAliveAudioRef.current) {
            keepAliveAudioRef.current = new Audio();
            keepAliveAudioRef.current.preload = 'auto';
            keepAliveAudioRef.current.setAttribute('playsinline', 'true');
          }
          const keepAlive = keepAliveAudioRef.current;
          keepAlive.loop = false;
          keepAlive.muted = false;
          keepAlive.volume = 0.01;
          keepAlive.onended = () => finish(true);
          keepAlive.onerror = () => {
            // Fall back cleanly to pure timer if silent WAV cannot decode
            keepAlive.onended = null;
            keepAlive.onerror = null;
          };
          keepAlive.src = silentUrl;
          keepAlive.playbackRate = 1;
          void keepAlive.play().catch(() => {
            // Fallback timer handles completion cleanly
          });
        }

        // Safety timer guarantees exact/bounded completion even if codec stalls or runs headless
        pauseTimerRef.current = window.setTimeout(
          () => finish(true),
          silentUrl ? durationMs + 250 : durationMs
        );
      });
    },
    []
  );

  const buildNativeSurahPlaylist = useCallback(
    (data: QuranSurahData, mode: QuranPlaybackMode): NativePlaylistTrack[] => {
      const tracks: NativePlaylistTrack[] = [];
      const meta = data.meta;
      data.ayahs.forEach((ayah, idx) => {
        const title = `${meta.number}. ${meta.englishName} · Ayah ${ayah.numberInSurah}/${meta.numberOfAyahs}`;
        if (mode === 'arabic' || mode === 'both') {
          tracks.push({
            type: 'audio',
            url: ayah.arabicAudioUrl,
            fallbackUrl: ayah.arabicAudioFallbackUrl,
            title,
            subtitle: 'Arabic Recitation · Mishary Alafasy',
            ayahIndex: idx,
            ayahNumber: ayah.numberInSurah,
            step: 'arabic',
          });
        }
        if (mode === 'both' && ayah.hindiText.trim()) {
          tracks.push({
            type: 'pause',
            durationMs: BOTH_MODE_PAUSE_MS,
            title,
            subtitle: 'Pause 2.5s · Next: Hindi Translation',
            ayahIndex: idx,
            ayahNumber: ayah.numberInSurah,
            step: 'pausing_between',
          });
        }
        if ((mode === 'hindi' || mode === 'both') && ayah.hindiText.trim()) {
          tracks.push({
            type: 'tts',
            text: ayah.hindiText.trim(),
            lang: 'hi-IN',
            title,
            subtitle: 'Hindi Translation Audio',
            ayahIndex: idx,
            ayahNumber: ayah.numberInSurah,
            step: 'hindi',
          });
        }
      });
      return tracks;
    },
    []
  );

  // Continuous MP3-style sequence runner (Native Playlist Queue on Android APK + WebAudio fallback)
  const runContinuousAyah = useCallback(
    async (
      index: number,
      startStep: 'arabic' | 'hindi' | 'auto',
      overrideMode?: QuranPlaybackMode
    ) => {
      const data = surahDataRef.current;
      if (!data || index < 0 || index >= data.ayahs.length) {
        stopAllAudio();
        return;
      }

      // Keep active <audio> session & OS audio focus alive across ayah transitions
      cancelActivePlaybackKeepFocus();
      const mode = overrideMode ?? playbackModeRef.current;
      const ayah = data.ayahs[index];
      const surahNum = data.meta.number;

      setActiveSoloTrack(null);
      setActiveAyahIndex(index);
      if (autoScrollRef.current) {
        scrollToAyahNumber(ayah.numberInSurah);
      }

      // On native Android APK, hand the entire Surah playlist to KeepAliveForegroundService
      // so MediaPlayer.OnCompletionListener & native TTS advance continuously even when locked!
      if (isNativeAudioPlayerAvailable()) {
        const tracks = buildNativeSurahPlaylist(data, mode);
        if (tracks.length > 0) {
          let startIdx = tracks.findIndex((t) =>
            startStep === 'hindi'
              ? t.ayahIndex === index && t.step === 'hindi'
              : t.ayahIndex === index
          );
          if (startIdx < 0) startIdx = 0;

          const startTrack = tracks[startIdx];
          nativePlaylistActiveRef.current = true;
          nativePlaylistSoloRef.current = false;
          setPausedStep(startTrack.step === 'hindi' ? 'hindi' : 'arabic');
          setPlaybackStatus(
            startTrack.step === 'hindi'
              ? 'playing_hindi'
              : startTrack.step === 'pausing_between'
                ? 'pausing_between'
                : 'playing_arabic'
          );

          const started = await playNativeAudioPlaylist({
            tracks,
            startIndex: startIdx,
            surahNumber: data.meta.number,
            surahName: data.meta.englishName,
            loopMode: loopModeRef.current,
            playbackRate: playbackRateRef.current,
            solo: false,
          });
          if (started) {
            return;
          }
          nativePlaylistActiveRef.current = false;
        }
      }

      const sessionId = ++playSessionIdRef.current;

      const shouldPlayArabic =
        mode === 'arabic' || (mode === 'both' && startStep !== 'hindi');
      const shouldPlayHindi = mode === 'hindi' || mode === 'both';

      // Preload upcoming tracks for seamless lock-screen transition
      if (shouldPlayHindi && ayah.hindiText.trim()) {
        void preloadTrack(surahNum, ayah, 'hi');
      }
      const nextAyahCandidate =
        index + 1 < data.ayahs.length
          ? data.ayahs[index + 1]
          : loopModeRef.current === 'surah'
            ? data.ayahs[0]
            : undefined;
      if (nextAyahCandidate) {
        if (mode === 'arabic' || mode === 'both') {
          void preloadTrack(surahNum, nextAyahCandidate, 'ar');
        }
        if (mode === 'hindi') {
          void preloadTrack(surahNum, nextAyahCandidate, 'hi');
        }
      }

      if (shouldPlayArabic) {
        setPausedStep('arabic');
        setPlaybackStatus('playing_arabic');
        const arRes = await playSingleAudioTrack(ayah, 'ar', sessionId);
        if (arRes === 'aborted' || playSessionIdRef.current !== sessionId) {
          return;
        }
        if (arRes === 'error') {
          onNotifyToast?.('Arabic audio could not play right now.');
          stopAllAudio();
          return;
        }
      }

      if (mode === 'both' && startStep !== 'hindi') {
        if (ayah.hindiText.trim()) {
          void preloadTrack(surahNum, ayah, 'hi');
        }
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

      if (shouldPlayHindi && ayah.hindiText.trim()) {
        setPausedStep('hindi');
        setPlaybackStatus('playing_hindi');
        const hiRes = await playSingleAudioTrack(ayah, 'hi', sessionId);
        if (hiRes === 'aborted' || playSessionIdRef.current !== sessionId) {
          return;
        }
        if (hiRes === 'error') {
          onNotifyToast?.('Hindi audio unavailable for this verse.');
        }
      }

      if (playSessionIdRef.current !== sessionId) return;

      const activeLoop = loopModeRef.current;
      if (activeLoop === 'ayah') {
        void runContinuousAyah(index, 'auto', mode);
        return;
      }

      const nextIndex = index + 1;
      if (nextIndex < (surahDataRef.current?.ayahs.length ?? 0)) {
        void runContinuousAyah(nextIndex, 'auto', mode);
      } else if (activeLoop === 'surah') {
        void runContinuousAyah(0, 'auto', mode);
      } else {
        stopAllAudio();
        onNotifyToast?.(`Completed Surah ${data.meta.englishName}.`);
      }
    },
    [
      buildNativeSurahPlaylist,
      cancelActivePlaybackKeepFocus,
      onNotifyToast,
      playSilentGapKeepAlive,
      playSingleAudioTrack,
      preloadTrack,
      scrollToAyahNumber,
      stopAllAudio,
    ]
  );

  // Individual Ayah Arabic/Hindi button click
  const handlePlayIndividualTrack = useCallback(
    async (index: number, track: 'ar' | 'hi') => {
      const data = surahDataRef.current;
      if (!data || !data.ayahs[index]) return;

      const isSameTrackPlaying =
        activeAyahIndex === index &&
        ((track === 'ar' && playbackStatus === 'playing_arabic') ||
          (track === 'hi' && playbackStatus === 'playing_hindi'));

      if (isSameTrackPlaying) {
        stopAllAudio();
        setPausedStep(track === 'ar' ? 'arabic' : 'hindi');
        setPlaybackStatus('paused');
        return;
      }

      // If current mode matches single language, continue continuously from here; otherwise play solo track cleanly
      if (
        (track === 'ar' && playbackModeRef.current === 'arabic') ||
        (track === 'hi' && playbackModeRef.current === 'hindi')
      ) {
        void runContinuousAyah(index, track === 'ar' ? 'arabic' : 'hindi');
        return;
      }

      cancelActivePlaybackKeepFocus();
      const ayah = data.ayahs[index];
      setActiveAyahIndex(index);
      setActiveSoloTrack(track);
      setPausedStep(track === 'ar' ? 'arabic' : 'hindi');
      setPlaybackStatus(track === 'ar' ? 'playing_arabic' : 'playing_hindi');
      if (autoScrollRef.current) {
        scrollToAyahNumber(ayah.numberInSurah);
      }

      if (isNativeAudioPlayerAvailable()) {
        if (track === 'hi' && !ayah.hindiText.trim()) {
          onNotifyToast?.('Hindi translation unavailable for this verse.');
          stopAllAudio();
          return;
        }
        const meta = data.meta;
        const singleTrack: NativePlaylistTrack =
          track === 'ar'
            ? {
                type: 'audio',
                url: ayah.arabicAudioUrl,
                fallbackUrl: ayah.arabicAudioFallbackUrl,
                title: `${meta.number}. ${meta.englishName} · Ayah ${ayah.numberInSurah}/${meta.numberOfAyahs}`,
                subtitle: 'Arabic Recitation · Mishary Alafasy',
                ayahIndex: index,
                ayahNumber: ayah.numberInSurah,
                step: 'arabic',
              }
            : {
                type: 'tts',
                text: ayah.hindiText.trim(),
                lang: 'hi-IN',
                title: `${meta.number}. ${meta.englishName} · Ayah ${ayah.numberInSurah}/${meta.numberOfAyahs}`,
                subtitle: 'Hindi Translation Audio',
                ayahIndex: index,
                ayahNumber: ayah.numberInSurah,
                step: 'hindi',
              };

        nativePlaylistActiveRef.current = true;
        nativePlaylistSoloRef.current = true;
        const started = await playNativeAudioPlaylist({
          tracks: [singleTrack],
          startIndex: 0,
          surahNumber: meta.number,
          surahName: meta.englishName,
          loopMode: 'off',
          playbackRate: playbackRateRef.current,
          solo: true,
        });
        if (started) {
          return;
        }
        nativePlaylistActiveRef.current = false;
        nativePlaylistSoloRef.current = false;
      }

      const sessionId = ++playSessionIdRef.current;
      const res = await playSingleAudioTrack(ayah, track, sessionId);
      if (playSessionIdRef.current !== sessionId) return;
      if (res === 'error') {
        onNotifyToast?.(
          track === 'ar'
            ? 'Unable to stream Arabic audio.'
            : 'Unable to stream Hindi audio.'
        );
      }
      stopAllAudio();
    },
    [
      activeAyahIndex,
      cancelActivePlaybackKeepFocus,
      onNotifyToast,
      playSingleAudioTrack,
      playbackStatus,
      runContinuousAyah,
      scrollToAyahNumber,
      stopAllAudio,
    ]
  );

  const handleToggleMainPlayPause = useCallback(() => {
    if (!surahData || surahData.ayahs.length === 0) return;

    if (
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi'
    ) {
      const resumeStep =
        playbackStatus === 'playing_arabic' ? 'arabic' : 'hindi';
      if (isNativeAudioPlayerAvailable() && nativePlaylistActiveRef.current) {
        void pauseNativeAudioPlaylist();
        setPausedStep(resumeStep);
        setPlaybackStatus('paused');
        return;
      }
      stopAllAudio();
      setPausedStep(resumeStep);
      setPlaybackStatus('paused');
      return;
    }

    if (playbackStatus === 'paused') {
      if (isNativeAudioPlayerAvailable() && nativePlaylistActiveRef.current) {
        void resumeNativeAudioPlaylist();
        setPlaybackStatus(
          pausedStep === 'hindi' ? 'playing_hindi' : 'playing_arabic'
        );
        return;
      }
      void runContinuousAyah(activeAyahIndex, pausedStep);
      return;
    }

    void runContinuousAyah(activeAyahIndex, 'auto');
  }, [
    activeAyahIndex,
    pausedStep,
    playbackStatus,
    runContinuousAyah,
    stopAllAudio,
    surahData,
  ]);

  const handleSelectPlaybackMode = useCallback(
    (nextMode: QuranPlaybackMode) => {
      setPlaybackMode(nextMode);
      const isPlaying =
        playbackStatus === 'playing_arabic' ||
        playbackStatus === 'pausing_between' ||
        playbackStatus === 'playing_hindi';
      if (isPlaying) {
        void runContinuousAyah(activeAyahIndex, 'auto', nextMode);
      }
    },
    [activeAyahIndex, playbackStatus, runContinuousAyah]
  );

  const handlePrevAyah = useCallback(() => {
    if (!surahData) return;
    const prevIdx = Math.max(0, activeAyahIndex - 1);
    const wasPlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';
    if (wasPlaying) {
      if (
        isNativeAudioPlayerAvailable() &&
        nativePlaylistActiveRef.current &&
        !nativePlaylistSoloRef.current
      ) {
        void prevNativeAudioTrack();
        return;
      }
      void runContinuousAyah(prevIdx, 'auto');
    } else {
      stopAllAudio();
      setActiveAyahIndex(prevIdx);
      const targetNum = surahData.ayahs[prevIdx]?.numberInSurah;
      if (targetNum) scrollToAyahNumber(targetNum);
    }
  }, [
    activeAyahIndex,
    playbackStatus,
    runContinuousAyah,
    scrollToAyahNumber,
    stopAllAudio,
    surahData,
  ]);

  const handleNextAyah = useCallback(() => {
    if (!surahData) return;
    const nextIdx = Math.min(surahData.ayahs.length - 1, activeAyahIndex + 1);
    const wasPlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';
    if (wasPlaying) {
      if (
        isNativeAudioPlayerAvailable() &&
        nativePlaylistActiveRef.current &&
        !nativePlaylistSoloRef.current
      ) {
        void nextNativeAudioTrack();
        return;
      }
      void runContinuousAyah(nextIdx, 'auto');
    } else {
      stopAllAudio();
      setActiveAyahIndex(nextIdx);
      const targetNum = surahData.ayahs[nextIdx]?.numberInSurah;
      if (targetNum) scrollToAyahNumber(targetNum);
    }
  }, [
    activeAyahIndex,
    playbackStatus,
    runContinuousAyah,
    scrollToAyahNumber,
    stopAllAudio,
    surahData,
  ]);

  const handleJumpToSurahAyah = useCallback(
    (surahNum: number, ayahNum = 1) => {
      const cameFromDrawer = surahDrawerOpenRef.current;
      if (cameFromDrawer) {
        canStepBackToSurahListRef.current = true;
        closeOnDrawerBackRef.current = false;
      } else if (surahNum !== selectedSurahNum) {
        surahHistoryRef.current = pushUniqueNavStep(
          surahHistoryRef.current,
          selectedSurahNum
        );
      }
      stopAllAudio();
      setSearchFocused(false);
      setSearchQuery('');
      setSurahDrawerOpen(false);

      if (surahNum === selectedSurahNum && surahData) {
        const clamped = Math.max(
          1,
          Math.min(ayahNum, surahData.ayahs.length)
        );
        setActiveAyahIndex(clamped - 1);
        scrollToAyahNumber(clamped);
        return;
      }

      pendingJumpAyahRef.current = ayahNum;
      setSelectedSurahNum(surahNum);
    },
    [scrollToAyahNumber, selectedSurahNum, stopAllAudio, surahData]
  );

  const handleToggleOfflineCacheForCurrentSurah = useCallback(async () => {
    if (!surahData) return;
    const surahNum = surahData.meta.number;

    if (downloadingOfflineSurah === surahNum) {
      downloadAbortRef.current?.abort();
      setDownloadingOfflineSurah(null);
      setOfflineDownloadProgress(null);
      return;
    }

    if (offlineSummaries[surahNum]) {
      await removeSurahOfflineAudio(surahNum);
      await refreshOfflineSummaries();
      onNotifyToast?.(
        `Removed offline audio for Surah ${surahData.meta.englishName}.`
      );
      return;
    }

    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadingOfflineSurah(surahNum);
    setOfflineDownloadProgress({
      done: 0,
      total: surahData.ayahs.length * 2,
    });

    try {
      const summary = await downloadSurahAudioForOffline(
        surahData,
        (done, total) => {
          setOfflineDownloadProgress({ done, total });
        },
        controller.signal
      );
      await refreshOfflineSummaries();
      onNotifyToast?.(
        `Surah ${surahData.meta.englishName} saved offline (${formatBytesCompact(summary.totalBytes)}).`
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        onNotifyToast?.(
          err instanceof Error
            ? err.message
            : 'Unable to finish offline audio download.'
        );
      }
    } finally {
      setDownloadingOfflineSurah(null);
      setOfflineDownloadProgress(null);
    }
  }, [
    downloadingOfflineSurah,
    offlineSummaries,
    onNotifyToast,
    refreshOfflineSummaries,
    surahData,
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
      prev === 'off' ? 'ayah' : prev === 'ayah' ? 'surah' : 'off'
    );
  }, []);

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

  // ── Smart Quran Sleep Timer Engine (wall-clock accurate + 3s gentle fade-out) ──
  const cancelSleepTimer = useCallback(
    (showToast = false) => {
      sleepCompletedRef.current = false;
      setSleepTimerEndAt(null);
      setSleepRemainingSec(0);
      setSleepStopLabel('');
      setIsSleepFading(false);
      if (audioRef.current) {
        try {
          audioRef.current.volume = 1.0;
        } catch {
          // ignore volume restore error
        }
      }
      if (showToast) {
        onNotifyToast?.('🌙 Sleep Timer cancelled.');
      }
    },
    [onNotifyToast]
  );

  const startSleepTimerAt = useCallback(
    (targetMs: number, toastLabel?: string) => {
      const now = Date.now();
      const diffMs = targetMs - now;
      if (diffMs <= 0) return;
      const clampedMs = Math.min(diffMs, MAX_SLEEP_TIMER_SECONDS * 1000);
      const finalEndAt = now + clampedMs;
      const diffSec = Math.max(1, Math.ceil(clampedMs / 1000));
      const stopLabel = formatStopAtHinglishLabel(finalEndAt, now);

      sleepCompletedRef.current = false;
      setIsSleepFading(false);
      if (audioRef.current) {
        try {
          audioRef.current.volume = 1.0;
        } catch {
          // ignore volume restore error
        }
      }
      setSleepTimerEndAt(finalEndAt);
      setSleepRemainingSec(diffSec);
      setSleepStopLabel(stopLabel);
      setSleepModalOpen(false);
      onNotifyToast?.(
        toastLabel ||
          `🌙 Sleep Timer set — ${stopLabel} (${formatRelativeHinglishDuration(diffSec)})`
      );
    },
    [onNotifyToast]
  );

  const extendSleepTimerBySeconds = useCallback(
    (extraSec: number) => {
      const now = Date.now();
      const base =
        sleepTimerEndAt && sleepTimerEndAt > now ? sleepTimerEndAt : now;
      const nextEnd = Math.min(
        base + extraSec * 1000,
        now + MAX_SLEEP_TIMER_SECONDS * 1000
      );
      sleepCompletedRef.current = false;
      setIsSleepFading(false);
      if (audioRef.current) {
        try {
          audioRef.current.volume = 1.0;
        } catch {
          // ignore volume restore error
        }
      }
      setSleepTimerEndAt(nextEnd);
      setSleepRemainingSec(Math.max(1, Math.ceil((nextEnd - now) / 1000)));
      setSleepStopLabel(formatStopAtHinglishLabel(nextEnd, now));
      onNotifyToast?.(
        `🌙 Sleep Timer extended (+${Math.round(extraSec / 60)}m).`
      );
    },
    [onNotifyToast, sleepTimerEndAt]
  );

  const finishSleepTimerAndPause = useCallback(() => {
    if (sleepCompletedRef.current) return;
    sleepCompletedRef.current = true;
    setSleepTimerEndAt(null);
    setSleepRemainingSec(0);
    setSleepStopLabel('');
    setIsSleepFading(false);

    const currentStatus = playbackStatusRef.current;
    const wasPlaying =
      currentStatus === 'playing_arabic' ||
      currentStatus === 'pausing_between' ||
      currentStatus === 'playing_hindi';

    if (wasPlaying) {
      const resumeStep =
        currentStatus === 'playing_arabic' ? 'arabic' : 'hindi';
      // stopAllAudio halts Arabic + Hindi audio, TTS, silent keep-alive, and native BgPlay playlist loop,
      // and restores audioRef.current.volume = 1.0 for clean next playback.
      stopAllAudio();
      setPausedStep(resumeStep);
      setPlaybackStatus('paused');
    } else if (audioRef.current) {
      try {
        audioRef.current.volume = 1.0;
      } catch {
        // ignore volume restore error
      }
    }

    onNotifyToast?.('🌙 Sleep Timer complete — Quran recitation paused.');
  }, [onNotifyToast, stopAllAudio]);

  // Keep live preview clock fresh while Sleep Timer modal is open
  useEffect(() => {
    if (!sleepModalOpen) return;
    setSleepPreviewNowMs(Date.now());
    const id = window.setInterval(() => {
      setSleepPreviewNowMs(Date.now());
    }, 1000);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSleepModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('keydown', handleKey);
    };
  }, [sleepModalOpen]);

  // Active Sleep Timer ticker + 3-second gentle volume fade-out + exact end timeout + foreground sync
  useEffect(() => {
    if (sleepTimerEndAt === null) return;

    const tick = () => {
      const remainingMs = sleepTimerEndAt - Date.now();
      if (remainingMs <= 0) {
        finishSleepTimerAndPause();
        return;
      }

      setSleepRemainingSec(Math.ceil(remainingMs / 1000));

      if (remainingMs <= SLEEP_FADE_DURATION_MS) {
        setIsSleepFading(true);
        if (audioRef.current && !audioRef.current.paused) {
          const factor = Math.max(
            0.02,
            Math.min(1, remainingMs / SLEEP_FADE_DURATION_MS)
          );
          try {
            audioRef.current.volume = Number(factor.toFixed(3));
          } catch {
            // some mobile webviews expose read-only volume
          }
        }
      } else {
        setIsSleepFading(false);
      }
    };

    tick();
    // 200ms polling makes the 3-second fade silky smooth while staying lightweight
    const intervalId = window.setInterval(tick, 200);
    const exactEndTimeoutId = window.setTimeout(
      tick,
      Math.max(0, sleepTimerEndAt - Date.now()) + 40
    );
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(exactEndTimeoutId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [finishSleepTimerAndPause, sleepTimerEndAt]);

  const parsedDurationSeconds = useMemo(
    () => parseDurationDigitsToSeconds(sleepDurationDigits),
    [sleepDurationDigits]
  );

  const clampedDurationSeconds = Math.min(
    parsedDurationSeconds,
    MAX_SLEEP_TIMER_SECONDS
  );

  const smartClockResolution = useMemo(
    () =>
      resolveSmartClockTarget(
        sleepClockInput,
        sleepMeridiemMode,
        sleepPreviewNowMs
      ),
    [sleepClockInput, sleepMeridiemMode, sleepPreviewNowMs]
  );

  const handleDurationKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setSleepDurationDigits((prev) => `${prev}${e.key}`.slice(-6));
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        setSleepDurationDigits((prev) => prev.slice(0, -1));
        return;
      }
      if (e.key === 'Delete') {
        e.preventDefault();
        setSleepDurationDigits('');
        return;
      }
      if (e.key === 'Enter' && clampedDurationSeconds > 0) {
        e.preventDefault();
        startSleepTimerAt(Date.now() + clampedDurationSeconds * 1000);
      }
    },
    [clampedDurationSeconds, startSleepTimerAt]
  );

  const handleDurationChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      // Fallback for Android virtual keyboard IME where keyDown reports 'Unidentified'
      const raw = e.target.value.replace(/\D/g, '');
      setSleepDurationDigits((prev) => {
        const prevPadded = prev.padStart(6, '0');
        if (raw.length === 0) return '';
        if (raw.length < 6) {
          return prev.slice(0, -1);
        }
        if (raw.length > 6 && raw.startsWith(prevPadded)) {
          const added = raw.slice(prevPadded.length);
          return `${prev}${added}`.slice(-6);
        }
        return raw.slice(-6);
      });
    },
    []
  );

  const handleSelectClockMeridiem = useCallback(
    (choice: 'AM' | 'PM') => {
      setSleepMeridiemMode(choice);
      // If user already entered a 24-hour value like 22:30 or 00:30, convert cleanly to 12h so toggle takes effect
      setSleepClockInput((prev) => {
        const clean = prev.trim();
        if (!clean) return prev;
        const parts = clean.includes(':')
          ? clean.split(':')
          : clean.length === 4
            ? [clean.slice(0, 2), clean.slice(2, 4)]
            : null;
        if (!parts) return prev;
        const hh = Number.parseInt(parts[0], 10);
        const mmStr = (parts[1] || '').replace(/\D/g, '').slice(0, 2);
        if (Number.isNaN(hh)) return prev;
        if (hh >= 13 && hh <= 23) {
          const h12 = String(hh - 12).padStart(2, '0');
          return mmStr ? `${h12}:${mmStr}` : h12;
        }
        if (hh === 0) {
          return mmStr ? `12:${mmStr}` : '12';
        }
        return prev;
      });
    },
    []
  );

  const copyTextWithFallback = useCallback(async (text: string): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to execCommand fallback
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }, []);

  const formatShareableAyah = useCallback(
    (ayah: QuranAyah): string => {
      const meta =
        surahDataRef.current?.meta ||
        getSurahMetaByNumber(selectedSurahNum) ||
        QURAN_SURAH_CATALOG[0];
      const hindiPart = ayah.hindiText?.trim()
        ? `\n\n${ayah.hindiText.trim()}`
        : '';
      return `${ayah.arabicText}${hindiPart}\n\n— Surah ${meta.englishName} (${meta.hindiName}) (${meta.number}:${ayah.numberInSurah})`;
    },
    [selectedSurahNum]
  );

  const handleCopyAyah = useCallback(
    async (ayah: QuranAyah) => {
      const formatted = formatShareableAyah(ayah);
      const ok = await copyTextWithFallback(formatted);
      if (ok) {
        setCopiedAyahNum(ayah.number);
        if (copyResetTimerRef.current !== null) {
          window.clearTimeout(copyResetTimerRef.current);
        }
        copyResetTimerRef.current = window.setTimeout(() => {
          copyResetTimerRef.current = null;
          setCopiedAyahNum((curr) => (curr === ayah.number ? null : curr));
        }, 1800);
        onNotifyToast?.('Ayah copied to clipboard.');
      } else {
        onNotifyToast?.('Unable to copy Ayah on this device.');
      }
    },
    [copyTextWithFallback, formatShareableAyah, onNotifyToast]
  );

  const handleShareAyah = useCallback(
    async (ayah: QuranAyah) => {
      const meta =
        surahDataRef.current?.meta ||
        getSurahMetaByNumber(selectedSurahNum) ||
        QURAN_SURAH_CATALOG[0];
      const formatted = formatShareableAyah(ayah);
      const title = `Surah ${meta.number}:${ayah.numberInSurah}`;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text: formatted });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
        }
      }

      const ok = await copyTextWithFallback(formatted);
      if (ok) {
        setCopiedAyahNum(ayah.number);
        if (copyResetTimerRef.current !== null) {
          window.clearTimeout(copyResetTimerRef.current);
        }
        copyResetTimerRef.current = window.setTimeout(() => {
          copyResetTimerRef.current = null;
          setCopiedAyahNum((curr) => (curr === ayah.number ? null : curr));
        }, 1800);
        onNotifyToast?.('Ayah copied to clipboard for sharing.');
      } else {
        onNotifyToast?.('Sharing unavailable on this browser.');
      }
    },
    [copyTextWithFallback, formatShareableAyah, onNotifyToast, selectedSurahNum]
  );

  // Keep Media Session handlers pointed at latest state callbacks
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
    prev: handlePrevAyah,
    next: handleNextAyah,
    stop: stopAllAudio,
  };

  // Media Session API: lock-screen artwork, metadata, playback state & hardware controls (Web/PWA only; APK uses Native MediaSession)
  useEffect(() => {
    if (isNativeAudioPlayerAvailable()) {
      return;
    }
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

    const meta =
      surahData?.meta ||
      getSurahMetaByNumber(selectedSurahNum) ||
      QURAN_SURAH_CATALOG[0];
    const ayahNum =
      surahData?.ayahs?.[activeAyahIndex]?.numberInSurah ??
      activeAyahIndex + 1;
    const isActivePlaying =
      playbackStatus === 'playing_arabic' ||
      playbackStatus === 'pausing_between' ||
      playbackStatus === 'playing_hindi';

    mediaSession.playbackState = isActivePlaying ? 'playing' : 'paused';

    const artistLabel =
      playbackStatus === 'playing_arabic'
        ? 'Arabic Recitation · Mishary Alafasy'
        : playbackStatus === 'playing_hindi'
          ? 'Hindi Translation Audio'
          : playbackStatus === 'pausing_between'
            ? 'Pause 2.5s · Next: Hindi Translation'
            : 'Paused';

    if (typeof MediaMetadata !== 'undefined') {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      try {
        mediaSession.metadata = new MediaMetadata({
          title: `${meta.number}. ${meta.englishName} · Ayah ${ayahNum}/${meta.numberOfAyahs}`,
          artist: artistLabel,
          album: 'Family Deen Chat · Al-Quran',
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
  }, [activeAyahIndex, isOpen, playbackStatus, selectedSurahNum, surahData]);

  // Screen Wake Lock: keep screen awake while actively reciting, release cleanly on pause/close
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

    const wakeLockApi = (
      typeof navigator !== 'undefined'
        ? (
            navigator as Navigator & {
              wakeLock?: {
                request: (type: 'screen') => Promise<WakeLockSentinelLike>;
              };
            }
          ).wakeLock
        : undefined
    );

    if (!wakeLockApi) return;

    let cancelled = false;

    const acquire = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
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
        // Wake lock can fail silently on low-battery or unsupported browsers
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

  // Sync Native Android Playlist Service state back to React UI (live & upon unlocking phone)
  useEffect(() => {
    if (!isOpen || !isNativeAudioPlayerAvailable()) return;

    const applyNativeState = (ev: NativePlaylistStateEvent | null) => {
      if (!ev || !nativePlaylistActiveRef.current) return;
      if (
        typeof ev.surahNumber === 'number' &&
        ev.surahNumber !== selectedSurahNum
      ) {
        return;
      }

      if (ev.state === 'playing') {
        const nextIdx = Math.max(0, ev.ayahIndex ?? 0);
        if (nextIdx !== activeAyahIndexRef.current) {
          setActiveAyahIndex(nextIdx);
          if (autoScrollRef.current && ev.ayahNumber) {
            scrollToAyahNumber(ev.ayahNumber);
          }
        }
        setPausedStep(ev.step === 'hindi' ? 'hindi' : 'arabic');
        setPlaybackStatus(
          ev.step === 'hindi'
            ? 'playing_hindi'
            : ev.step === 'pausing_between'
              ? 'pausing_between'
              : 'playing_arabic'
        );
      } else if (ev.state === 'paused') {
        setActiveAyahIndex(Math.max(0, ev.ayahIndex ?? 0));
        setPausedStep(ev.step === 'hindi' ? 'hindi' : 'arabic');
        setPlaybackStatus('paused');
      } else if (ev.state === 'completed') {
        const wasSolo = nativePlaylistSoloRef.current;
        nativePlaylistActiveRef.current = false;
        nativePlaylistSoloRef.current = false;
        setActiveSoloTrack(null);
        setPlaybackStatus('idle');
        if (!wasSolo) {
          const completedName =
            surahDataRef.current?.meta.englishName ||
            ev.surahName ||
            'Surah';
          onNotifyToast?.(`Completed Surah ${completedName}.`);
        }
      } else if (ev.state === 'idle') {
        nativePlaylistActiveRef.current = false;
        nativePlaylistSoloRef.current = false;
        setActiveSoloTrack(null);
        setPlaybackStatus('idle');
      } else if (ev.state === 'error') {
        nativePlaylistActiveRef.current = false;
        nativePlaylistSoloRef.current = false;
        setActiveSoloTrack(null);
        setPlaybackStatus('idle');
        onNotifyToast?.(ev.message || 'Audio could not play right now.');
      }
    };

    let cleanupSub: () => void = () => undefined;
    let cancelled = false;

    void subscribeNativeAudioPlaylistState((ev) => {
      if (!cancelled) applyNativeState(ev);
    }).then((cleanup) => {
      if (cancelled) {
        cleanup();
      } else {
        cleanupSub = cleanup;
      }
    });

    const handleResumeSync = () => {
      if (
        document.visibilityState === 'visible' &&
        nativePlaylistActiveRef.current
      ) {
        void getNativeAudioPlaybackState().then((st) => {
          if (!cancelled) applyNativeState(st);
        });
      }
    };
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleResumeSync);
      cleanupSub();
    };
  }, [isOpen, onNotifyToast, scrollToAyahNumber, selectedSurahNum]);

  // Native Android Foreground Service + Partial WakeLock + AudioFocus for non-playlist fallback
  useEffect(() => {
    if (isNativeAudioPlayerAvailable()) {
      // NativeAudioPlayer manages KeepAliveForegroundService & rich media notification directly
      return;
    }

    const isPlaying =
      isOpen &&
      (playbackStatus === 'playing_arabic' ||
        playbackStatus === 'pausing_between' ||
        playbackStatus === 'playing_hindi');

    if (!isPlaying) {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
      return;
    }

    const meta =
      surahData?.meta ||
      getSurahMetaByNumber(selectedSurahNum) ||
      QURAN_SURAH_CATALOG[0];
    const ayahNum =
      surahData?.ayahs?.[activeAyahIndex]?.numberInSurah ??
      activeAyahIndex + 1;
    const subtitle =
      playbackStatus === 'playing_arabic'
        ? `Ayah ${ayahNum}/${meta.numberOfAyahs} · Arabic Recitation`
        : playbackStatus === 'playing_hindi'
          ? `Ayah ${ayahNum}/${meta.numberOfAyahs} · Hindi Translation`
          : `Ayah ${ayahNum}/${meta.numberOfAyahs} · Next: Hindi`;

    void setNativeBackgroundSession({
      active: true,
      mode: 'media',
      title: `Al-Quran · ${meta.englishName}`,
      subtitle,
    });

    return () => {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
    };
  }, [activeAyahIndex, isOpen, playbackStatus, selectedSurahNum, surahData]);

  // Instant autocomplete matches
  const colonJumpTarget = useMemo(() => {
    const match = searchQuery.trim().match(/^(\d{1,3})\s*[:./]\s*(\d{1,3})$/);
    if (!match) return null;
    const s = Number(match[1]);
    const a = Number(match[2]);
    const meta = getSurahMetaByNumber(s);
    if (!meta || a < 1 || a > meta.numberOfAyahs) return null;
    return { meta, ayahNumber: a };
  }, [searchQuery]);

  const quickJumpMatches: QuranQuickJumpItem[] = useMemo(
    () => searchQuickJumps(searchQuery),
    [searchQuery]
  );

  const surahSuggestions: QuranSurahMeta[] = useMemo(
    () => (searchQuery.trim() ? searchSurahCatalog(searchQuery) : []),
    [searchQuery]
  );

  const currentSurahAyahMatches: QuranAyah[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !surahData) return [];
    if (/^\d{1,3}$/.test(q)) {
      const num = Number(q);
      return surahData.ayahs.filter((a) => a.numberInSurah === num);
    }
    return surahData.ayahs
      .filter(
        (a) =>
          a.hindiText.toLowerCase().includes(q) || a.arabicText.includes(q.trim())
      )
      .slice(0, 6);
  }, [searchQuery, surahData]);

  if (!isOpen) return null;

  const currentMeta =
    surahData?.meta || getSurahMetaByNumber(selectedSurahNum) || QURAN_SURAH_CATALOG[0];
  const activeAyah = surahData?.ayahs?.[activeAyahIndex] || null;
  const isPlayingActive =
    playbackStatus === 'playing_arabic' ||
    playbackStatus === 'pausing_between' ||
    playbackStatus === 'playing_hindi';
  const isAudioSounding =
    playbackStatus === 'playing_arabic' || playbackStatus === 'playing_hindi';
  const loopLabel =
    loopMode === 'ayah'
      ? 'Loop: Ayah'
      : loopMode === 'surah'
        ? 'Loop: Surah'
        : 'Loop: Off';
  const currentOfflineSummary = offlineSummaries[currentMeta.number];
  const isDownloadingThisSurah = downloadingOfflineSurah === currentMeta.number;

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
      aria-label="Al-Quran Arabic and Hindi Audio Reader"
      className="fixed inset-0 z-[70] bg-[#FAFBF9] text-[#0F2419] flex flex-col overflow-hidden"
    >
      {/* Top Compact Bar */}
      <header className="min-h-14 pt-safe-header pb-2 px-2.5 sm:px-5 bg-white/95 backdrop-blur-md border-b border-[#E2EBE4] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleStepBack}
            aria-label="Back from Al-Quran"
            className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              closeOnDrawerBackRef.current = false;
              setSurahDrawerOpen(true);
            }}
            aria-label="Choose Surah"
            className="min-h-[44px] px-2 py-1.5 rounded-xl hover:bg-[#F2F6F3] flex items-center gap-2 min-w-0 flex-1 text-left transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="font-serif text-sm sm:text-base font-semibold text-[#0F2419] truncate">
                  {currentMeta.number}. {currentMeta.englishName}
                </span>
                <ChevronDown className="w-4 h-4 text-[#4A6355] shrink-0" />
              </div>
              <p className="text-[11px] text-[#4A6355] truncate">
                {currentMeta.hindiName} · {currentMeta.numberOfAyahs} Ayahs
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
            onClick={() => setSleepModalOpen(true)}
            title={
              sleepTimerEndAt !== null
                ? `Quran Sleep Timer active — stops ${sleepStopLabel}`
                : 'Set Quran Sleep Timer (duration or Raat/Subah clock time)'
            }
            aria-label={
              sleepTimerEndAt !== null
                ? `Sleep timer active, ${formatSleepCountdownPill(sleepRemainingSec)} remaining`
                : 'Open Quran Sleep Timer'
            }
            className={`min-h-[40px] px-2 sm:px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sleepTimerEndAt !== null
                ? 'bg-[#DCFCE7] border border-[#15803D]/45 text-[#14532D] shadow-2xs'
                : 'border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419]'
            }`}
          >
            <span className="text-xs sm:text-sm leading-none" aria-hidden="true">
              🌙
            </span>
            {sleepTimerEndAt !== null ? (
              <span
                className={`font-mono tabular-nums ${
                  isSleepFading ? 'animate-pulse text-[#15803D]' : ''
                }`}
              >
                {formatSleepCountdownPill(sleepRemainingSec)}
              </span>
            ) : (
              <span>Sleep</span>
            )}
          </button>

          <button
            type="button"
            disabled={!surahData || loadingSurah}
            onClick={() => void handleToggleOfflineCacheForCurrentSurah()}
            title={
              currentOfflineSummary
                ? `Saved offline (${formatBytesCompact(currentOfflineSummary.totalBytes)}). Tap to remove.`
                : 'Download this Surah Arabic + Hindi audio for offline listening'
            }
            className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              isDownloadingThisSurah
                ? 'bg-amber-50 border border-amber-200 text-amber-900'
                : currentOfflineSummary
                  ? 'bg-[#F2F6F3] border border-[#15803D]/35 text-[#14532D]'
                  : 'border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419]'
            }`}
          >
            {isDownloadingThisSurah ? (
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
            aria-label="Close Quran Reader"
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

          {/* 1. Smart Live Search Bar with Instant Autocomplete */}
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
                placeholder="Search Surah (Fatiha, Yaseen, Rehman, 36), 2:255, or Hindi/Arabic..."
                aria-label="Search Quran Surahs or Ayahs"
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
                {colonJumpTarget && (
                  <button
                    type="button"
                    onClick={() =>
                      handleJumpToSurahAyah(
                        colonJumpTarget.meta.number,
                        colonJumpTarget.ayahNumber
                      )
                    }
                    className="w-full min-h-[48px] px-4 py-2.5 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14532D] truncate">
                        Jump to {colonJumpTarget.meta.englishName} · Ayah{' '}
                        {colonJumpTarget.ayahNumber}
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        Surah {colonJumpTarget.meta.number} ·{' '}
                        {colonJumpTarget.meta.hindiName}
                      </p>
                    </div>
                    <span className="font-quran-arabic text-lg text-[#0F2419] shrink-0">
                      {colonJumpTarget.meta.name}
                    </span>
                  </button>
                )}

                {quickJumpMatches.map((qj) => (
                  <button
                    key={qj.id}
                    type="button"
                    onClick={() =>
                      handleJumpToSurahAyah(qj.surahNumber, qj.ayahNumber)
                    }
                    className="w-full min-h-[48px] px-4 py-2.5 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14532D] truncate">
                        {qj.label}
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        {qj.sublabel}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[#15803D] shrink-0">
                      {qj.surahNumber}:{qj.ayahNumber}
                    </span>
                  </button>
                ))}

                {surahSuggestions.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      Surahs
                    </p>
                    {surahSuggestions.map((s) => (
                      <button
                        key={s.number}
                        type="button"
                        onClick={() => handleJumpToSurahAyah(s.number, 1)}
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2419] truncate">
                            {s.number}. {s.englishName} ({s.hindiName})
                          </p>
                          <p className="text-xs text-[#4A6355] truncate">
                            {s.englishNameTranslation} · {s.numberOfAyahs} Ayahs
                            {offlineSummaries[s.number] ? ' · Offline Ready' : ''}
                          </p>
                        </div>
                        <span className="font-quran-arabic text-lg text-[#14532D] shrink-0">
                          {s.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {currentSurahAyahMatches.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      In {currentMeta.englishName}
                    </p>
                    {currentSurahAyahMatches.map((a) => (
                      <button
                        key={a.number}
                        type="button"
                        onClick={() =>
                          handleJumpToSurahAyah(
                            currentMeta.number,
                            a.numberInSurah
                          )
                        }
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] space-y-0.5"
                      >
                        <p className="text-xs font-semibold text-[#15803D]">
                          Ayah {currentMeta.number}:{a.numberInSurah}
                        </p>
                        <p className="text-xs text-[#0F2419] line-clamp-2">
                          {a.hindiText}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {searchingGlobal && (
                  <div className="px-4 py-3 flex items-center gap-2 text-xs text-[#4A6355]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                    <span>Searching all Quran Hindi verses...</span>
                  </div>
                )}

                {!searchingGlobal && globalSearchHits.length > 0 && (
                  <div className="py-1">
                    <p className="px-4 py-1.5 text-[11px] font-semibold text-[#4A6355]">
                      Matching Verses Across Quran (Hindi)
                    </p>
                    {globalSearchHits.map((hit, idx) => (
                      <button
                        key={`${hit.surahNumber}-${hit.ayahNumberInSurah}-${idx}`}
                        type="button"
                        onClick={() =>
                          handleJumpToSurahAyah(
                            hit.surahNumber,
                            hit.ayahNumberInSurah
                          )
                        }
                        className="w-full min-h-[48px] px-4 py-2 text-left hover:bg-[#F2F6F3] space-y-0.5"
                      >
                        <p className="text-xs font-semibold text-[#14532D]">
                          {hit.surahNumber}. {hit.surahEnglishName} · Ayah{' '}
                          {hit.ayahNumberInSurah}
                        </p>
                        <p className="text-xs text-[#4A6355] line-clamp-2">
                          {hit.hindiSnippet}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {!colonJumpTarget &&
                  quickJumpMatches.length === 0 &&
                  surahSuggestions.length === 0 &&
                  currentSurahAyahMatches.length === 0 &&
                  !searchingGlobal &&
                  globalSearchHits.length === 0 && (
                    <div className="px-4 py-4 text-xs text-[#4A6355]">
                      No Surah or Ayah matched &ldquo;{searchQuery}&rdquo;. Try a
                      Surah name like &ldquo;Yaseen&rdquo;, &ldquo;Rehman&rdquo;,
                      &ldquo;Mulk&rdquo;, or number &ldquo;1–114&rdquo;.
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* 2. Serene Surah Title + Three Top Playback Mode Buttons */}
          <section className="rounded-3xl border border-[#E2EBE4] bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h1 className="font-serif text-xl sm:text-2xl font-bold text-[#0F2419]">
                    {currentMeta.number}. {currentMeta.englishName}
                  </h1>
                  <span className="font-quran-arabic text-2xl sm:text-3xl text-[#14532D]">
                    {currentMeta.name}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#4A6355]">
                  {currentMeta.hindiName} · {currentMeta.englishNameTranslation}{' '}
                  · {currentMeta.revelationType} · {currentMeta.numberOfAyahs}{' '}
                  Ayahs
                </p>
              </div>

              <button
                type="button"
                disabled={!surahData || loadingSurah}
                onClick={handleToggleMainPlayPause}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isPlayingActive ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" />
                    <span>Pause Recitation</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {playbackStatus === 'paused'
                        ? 'Resume Recitation'
                        : 'Play Continuous'}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Three Top Playback Mode Buttons */}
            <div
              role="group"
              aria-label="Quran Audio Playback Mode"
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

            {/* Speed, Auto-Scroll & Offline Storage Controls */}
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
                  {loopMode === 'ayah' ? (
                    <Repeat1 className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Repeat
                      className={`w-3.5 h-3.5 ${
                        loopMode === 'surah' ? 'text-[#15803D]' : 'text-[#4A6355]'
                      }`}
                    />
                  )}
                  <span>{loopLabel}</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!surahData || loadingSurah}
                onClick={() => void handleToggleOfflineCacheForCurrentSurah()}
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
                      {isDownloadingThisSurah
                        ? `Downloading ${offlineDownloadProgress?.done ?? 0}/${offlineDownloadProgress?.total ?? 0}`
                        : 'Save Surah Offline'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Bismillah Header (for Surahs other than Al-Faatiha and At-Tawba) */}
          {currentMeta.number !== 1 && currentMeta.number !== 9 && (
            <div className="py-2 text-center">
              <p
                dir="rtl"
                className="font-quran-arabic text-2xl sm:text-3xl text-[#14532D]"
              >
                بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
              </p>
              <p className="text-xs text-[#4A6355] mt-1">
                अल्लाह के नाम से जो बड़ा मेहरबान, निहायत रहम वाला है
              </p>
            </div>
          )}

          {/* 3. Loading / Error / Ayah Cards */}
          {loadingSurah ? (
            <div className="rounded-3xl border border-[#E2EBE4] bg-white p-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#15803D]" />
              <p className="text-sm font-medium text-[#4A6355]">
                Loading {currentMeta.englishName} (Arabic &amp; Hindi)...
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
                onClick={() => void loadSurah(selectedSurahNum)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {surahData?.ayahs.map((ayah, idx) => {
                const isActive = idx === activeAyahIndex;
                const isPlayingThisArabic =
                  isActive && playbackStatus === 'playing_arabic';
                const isPausingThisBetween =
                  isActive && playbackStatus === 'pausing_between';
                const isPlayingThisHindi =
                  isActive && playbackStatus === 'playing_hindi';

                return (
                  <article
                    key={ayah.number}
                    ref={(el) => {
                      ayahCardRefs.current[ayah.numberInSurah] =
                        el as HTMLDivElement | null;
                    }}
                    className={`rounded-3xl border p-4 sm:p-5 space-y-4 transition-colors ${
                      isActive
                        ? 'border-[#15803D]/55 bg-[#F2F6F3]/80 shadow-xs'
                        : 'border-[#E2EBE4] bg-white'
                    }`}
                  >
                    {/* Ayah Header Row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-[#4A6355]">
                        <span className="font-mono font-bold tabular-nums text-[#14532D]">
                          {currentMeta.number}:{ayah.numberInSurah}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Juz {ayah.juz}</span>
                        {(isPlayingThisArabic ||
                          isPausingThisBetween ||
                          isPlayingThisHindi ||
                          (isActive && playbackStatus === 'paused')) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                              <QuranEqualizerBars
                                active={
                                  isPlayingThisArabic || isPlayingThisHindi
                                }
                              />
                              <span>
                                {isPlayingThisArabic
                                  ? 'Reciting Arabic'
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
                        onClick={() => void runContinuousAyah(idx, 'auto')}
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-xs font-semibold text-[#14532D] flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play From Here</span>
                      </button>
                    </div>

                    {/* Arabic Text + Individual Arabic Play Button */}
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => void handlePlayIndividualTrack(idx, 'ar')}
                        aria-label={
                          isPlayingThisArabic
                            ? `Pause Arabic Ayah ${ayah.numberInSurah}`
                            : `Play Arabic Ayah ${ayah.numberInSurah}`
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
                        className="flex-1 font-quran-arabic text-2xl sm:text-[29px] leading-[2.15] text-right text-[#0F2419] select-text"
                      >
                        {ayah.arabicText}
                      </p>
                    </div>

                    <div className="border-t border-[#E2EBE4]/80" />

                    {/* Hindi Translation Text + Individual Hindi Play Button */}
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => void handlePlayIndividualTrack(idx, 'hi')}
                        aria-label={
                          isPlayingThisHindi
                            ? `Pause Hindi Ayah ${ayah.numberInSurah}`
                            : `Play Hindi Ayah ${ayah.numberInSurah}`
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

                      <p className="flex-1 text-[15px] sm:text-base leading-relaxed text-[#2E523A] select-text">
                        {ayah.hindiText || 'Hindi translation unavailable.'}
                      </p>
                    </div>

                    {/* Bottom Utility Row: Copy & Modern Share (0 KB Storage) */}
                    <div className="mt-2.5 pt-2 border-t border-[#E2EBE4]/60 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCopyAyah(ayah);
                        }}
                        aria-label={`Copy Ayah ${currentMeta.number}:${ayah.numberInSurah}`}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 touch-manipulation transition-colors ${
                          copiedAyahNum === ayah.number
                            ? 'bg-[#ECFDF3] border-[#15803D] text-[#15803D]'
                            : 'bg-[#FAFBF9] border-[#E2EBE4] hover:bg-[#F2F6F3] text-[#14532D]'
                        }`}
                      >
                        {copiedAyahNum === ayah.number ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleShareAyah(ayah);
                        }}
                        aria-label={`Share Ayah ${currentMeta.number}:${ayah.numberInSurah}`}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 touch-manipulation transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </button>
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
                <QuranEqualizerBars active={isAudioSounding} />
              )}
              <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                {currentMeta.englishName} · Ayah{' '}
                <span className="font-mono tabular-nums">
                  {activeAyah?.numberInSurah ?? 1}/{currentMeta.numberOfAyahs}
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
              {loopMode === 'ayah' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={!surahData || activeAyahIndex <= 0}
              onClick={handlePrevAyah}
              aria-label="Previous Ayah"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] disabled:opacity-40 transition-colors"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              disabled={!surahData || loadingSurah}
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
                !surahData ||
                activeAyahIndex >= (surahData?.ayahs.length ?? 1) - 1
              }
              onClick={handleNextAyah}
              aria-label="Next Ayah"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#14532D] hover:bg-[#F2F6F3] disabled:opacity-40 transition-colors"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            {(isPlayingActive || playbackStatus === 'paused') && (
              <button
                type="button"
                onClick={stopAllAudio}
                aria-label="Stop recitation"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 114-Surah Drawer */}
      {surahDrawerOpen && (
        <div
          onClick={() => {
            closeOnDrawerBackRef.current = false;
            setSurahDrawerOpen(false);
          }}
          className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-xs flex justify-start"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white h-full border-r border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 pb-3.5 pt-safe-header border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-serif text-base font-semibold text-[#0F2419]">
                  All 114 Surahs
                </h2>
                <p className="text-xs text-[#4A6355]">
                  Arabic Uthmani + Hindi Translation
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (closeOnDrawerBackRef.current) {
                    handleCloseModal();
                  } else {
                    setSurahDrawerOpen(false);
                  }
                }}
                aria-label="Close Surah list"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E2EBE4]/70">
              {QURAN_SURAH_CATALOG.map((s) => {
                const isSelected = s.number === currentMeta.number;
                const isCached = Boolean(offlineSummaries[s.number]);
                return (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => handleJumpToSurahAyah(s.number, 1)}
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
                        {s.number}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F2419] truncate">
                          {s.englishName} · {s.hindiName}
                        </p>
                        <p className="text-xs text-[#4A6355] truncate">
                          {s.englishNameTranslation} · {s.numberOfAyahs} Ayahs
                          {isCached ? ' · Offline Ready' : ''}
                        </p>
                      </div>
                    </div>
                    <span className="font-quran-arabic text-xl text-[#14532D] shrink-0">
                      {s.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Dual-Mode Smart Quran Sleep Timer Modal / Sheet */}
      {sleepModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quran Sleep Timer"
          className="fixed inset-0 z-[90] bg-[#0F2419]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSleepModalOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-md max-h-[90dvh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden">
            {/* Sheet Header */}
            <div className="px-4 sm:px-5 py-3.5 bg-[#FAFBF9] border-b border-[#E2EBE4] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#DCFCE7] border border-[#15803D]/25 flex items-center justify-center text-lg leading-none shrink-0">
                  <span aria-hidden="true">🌙</span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-serif text-base font-semibold text-[#0F2419] truncate">
                    Quran Sleep Timer
                  </h2>
                  <p className="text-[11px] text-[#4A6355] truncate">
                    Audio gentle fade-out ke saath auto-pause hoga
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSleepModalOpen(false)}
                aria-label="Close Sleep Timer"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 pb-safe">
              {/* Active Timer Banner */}
              {sleepTimerEndAt !== null && (
                <div className="rounded-2xl border border-[#15803D]/35 bg-[#F2F6F3] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#15803D]">
                      {isSleepFading
                        ? 'Fading out gently...'
                        : 'Timer Active'}
                    </span>
                    <span className="text-[11px] font-medium text-[#2E523A] truncate">
                      {sleepStopLabel}
                    </span>
                  </div>
                  <p className="font-mono text-3xl font-bold text-[#0F2419] tabular-nums tracking-wider text-center py-0.5">
                    {formatSleepCountdownFull(sleepRemainingSec)}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => extendSleepTimerBySeconds(5 * 60)}
                      className="min-h-[34px] px-3 rounded-lg bg-white border border-[#D4E2D7] hover:border-[#15803D] text-xs font-semibold text-[#14532D] transition-colors cursor-pointer"
                    >
                      +5m
                    </button>
                    <button
                      type="button"
                      onClick={() => extendSleepTimerBySeconds(15 * 60)}
                      className="min-h-[34px] px-3 rounded-lg bg-white border border-[#D4E2D7] hover:border-[#15803D] text-xs font-semibold text-[#14532D] transition-colors cursor-pointer"
                    >
                      +15m
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelSleepTimer(true)}
                      className="min-h-[34px] px-3.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-xs font-semibold text-red-700 transition-colors cursor-pointer"
                    >
                      Cancel Timer
                    </button>
                  </div>
                </div>
              )}

              {/* Dual-Mode Tabs */}
              <div
                role="tablist"
                aria-label="Sleep timer mode"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2F6F3] border border-[#E2EBE4]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sleepTab === 'duration'}
                  onClick={() => setSleepTab('duration')}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    sleepTab === 'duration'
                      ? 'bg-white text-[#14532D] shadow-2xs border border-[#D4E2D7]'
                      : 'text-[#4A6355] hover:text-[#0F2419]'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5 shrink-0" />
                  <span>Duration</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sleepTab === 'clock'}
                  onClick={() => setSleepTab('clock')}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    sleepTab === 'clock'
                      ? 'bg-white text-[#14532D] shadow-2xs border border-[#D4E2D7]'
                      : 'text-[#4A6355] hover:text-[#0F2419]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Clock (Raat / Subah)</span>
                </button>
              </div>

              {/* TAB 1: Duration Countdown (HH : MM : SS) */}
              {sleepTab === 'duration' ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#4A6355]">
                      <span>Digits type karein (e.g. 010000 &rarr; 01:00:00)</span>
                      {sleepDurationDigits.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSleepDurationDigits('')}
                          className="text-[#15803D] font-semibold hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="rounded-2xl border border-[#D4E2D7] focus-within:border-[#15803D] focus-within:ring-2 focus-within:ring-[#15803D]/15 bg-[#FAFBF9] px-4 py-3 text-center">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={formatDurationDigitsMask(sleepDurationDigits)}
                        onKeyDown={handleDurationKeyDown}
                        onChange={handleDurationChange}
                        aria-label="Sleep timer duration HH:MM:SS"
                        className="w-full bg-transparent text-center font-mono text-3xl sm:text-4xl font-bold text-[#0F2419] tabular-nums tracking-[0.12em] focus:outline-none caret-[#15803D]"
                      />
                      <div className="mt-1 grid grid-cols-3 text-[10px] font-semibold uppercase tracking-widest text-[#6B8274] max-w-[220px] mx-auto">
                        <span>HH</span>
                        <span>MM</span>
                        <span>SS</span>
                      </div>
                    </div>
                  </div>

                  {/* Quick One-Tap Chips */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#4A6355]">
                      Quick start (1-tap):
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {SLEEP_QUICK_CHIPS.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() =>
                            startSleepTimerAt(
                              Date.now() + chip.seconds * 1000,
                              `🌙 Sleep Timer started for ${chip.label}.`
                            )
                          }
                          className="min-h-[42px] rounded-xl border border-[#D4E2D7] bg-white hover:bg-[#F2F6F3] hover:border-[#15803D] active:scale-95 text-xs font-bold text-[#14532D] transition-all cursor-pointer"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live Preview */}
                  {clampedDurationSeconds > 0 && (
                    <div className="rounded-xl bg-[#F2F6F3] border border-[#15803D]/20 px-3.5 py-2.5 text-xs text-[#14532D] text-center leading-relaxed">
                      <strong>
                        {formatStopAtHinglishLabel(
                          sleepPreviewNowMs + clampedDurationSeconds * 1000,
                          sleepPreviewNowMs
                        )}
                      </strong>{' '}
                      par Quran audio ruk jayega (
                      {formatRelativeHinglishDuration(clampedDurationSeconds)}{' '}
                      baad)
                      {parsedDurationSeconds > MAX_SLEEP_TIMER_SECONDS && (
                        <span className="block text-[10px] text-[#4A6355] mt-0.5">
                          Max limit 23:59:59 applied.
                        </span>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={clampedDurationSeconds <= 0}
                    onClick={() =>
                      startSleepTimerAt(
                        Date.now() + clampedDurationSeconds * 1000
                      )
                    }
                    className="w-full min-h-[46px] rounded-xl bg-[#15803D] hover:bg-[#14532D] disabled:bg-[#D4E2D7] disabled:text-[#6B8274] text-white text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    🌙 Start Sleep Timer
                  </button>
                </div>
              ) : (
                /* TAB 2: Clock Time (Raat / Subah) — Smart 12h & 24h Auto-Interpreter */
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#4A6355]">
                      <span>Time daalein (10:30 ya 22:30 dono chalega)</span>
                      {sleepClockInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setSleepClockInput('');
                            setSleepMeridiemMode('auto');
                          }}
                          className="text-[#15803D] font-semibold hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch gap-2">
                      <div className="flex-1 rounded-2xl border border-[#D4E2D7] focus-within:border-[#15803D] focus-within:ring-2 focus-within:ring-[#15803D]/15 bg-[#FAFBF9] px-3 py-2.5 flex items-center justify-center">
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="10:30"
                          value={sleepClockInput}
                          onChange={(e) => {
                            setSleepClockInput(
                              formatClockInputValue(e.target.value)
                            );
                            setSleepMeridiemMode('auto');
                          }}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              smartClockResolution.status === 'valid'
                            ) {
                              e.preventDefault();
                              startSleepTimerAt(smartClockResolution.targetMs);
                            }
                          }}
                          aria-label="Stop clock time HH:MM"
                          className="w-full bg-transparent text-center font-mono text-3xl font-bold text-[#0F2419] placeholder:text-[#9DB2A5] tabular-nums tracking-[0.1em] focus:outline-none caret-[#15803D]"
                        />
                      </div>

                      {/* Clear Subah (AM) / Raat (PM) Toggle */}
                      <div className="grid grid-cols-2 sm:grid-cols-1 gap-1.5 sm:w-[132px] shrink-0">
                        {(() => {
                          const activeMeridiem =
                            smartClockResolution.status === 'valid'
                              ? smartClockResolution.resolvedMeridiem
                              : sleepMeridiemMode === 'auto'
                                ? null
                                : sleepMeridiemMode;
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSelectClockMeridiem('AM')}
                                className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                  activeMeridiem === 'AM'
                                    ? 'bg-amber-50 border-amber-400 text-amber-900'
                                    : 'bg-white border-[#D4E2D7] text-[#4A6355] hover:bg-[#F2F6F3]'
                                }`}
                              >
                                <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span>Subah (AM)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSelectClockMeridiem('PM')}
                                className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                  activeMeridiem === 'PM'
                                    ? 'bg-[#DCFCE7] border-[#15803D] text-[#14532D]'
                                    : 'bg-white border-[#D4E2D7] text-[#4A6355] hover:bg-[#F2F6F3]'
                                }`}
                              >
                                <span
                                  className="text-xs leading-none"
                                  aria-hidden="true"
                                >
                                  🌙
                                </span>
                                <span>Raat (PM)</span>
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Smart 24h / Auto-Pick Helper Badge */}
                    {smartClockResolution.status === 'valid' && (
                      <p className="text-[11px] text-[#4A6355] flex items-center justify-between gap-2 px-0.5">
                        <span>
                          {smartClockResolution.is24HourDetected
                            ? `24-hour detected → ${smartClockResolution.clock12Label} (${smartClockResolution.periodLabel})`
                            : sleepMeridiemMode === 'auto'
                              ? `Auto-picked next upcoming: ${smartClockResolution.clock12Label}`
                              : `Manual selected: ${smartClockResolution.clock12Label}`}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Quick Clock Presets */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#4A6355]">
                      Common sleep times:
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {SLEEP_CLOCK_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setSleepClockInput(preset.input);
                            setSleepMeridiemMode(preset.meridiem);
                          }}
                          className="min-h-[36px] px-1 rounded-xl border border-[#D4E2D7] bg-white hover:bg-[#F2F6F3] hover:border-[#15803D] text-[11px] font-semibold text-[#14532D] tabular-nums transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live Preview / Validation */}
                  {smartClockResolution.status === 'invalid' && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 text-center">
                      {smartClockResolution.message}
                    </div>
                  )}
                  {smartClockResolution.status === 'valid' && (
                    <div className="rounded-xl bg-[#F2F6F3] border border-[#15803D]/25 px-3.5 py-2.5 text-xs text-[#14532D] text-center leading-relaxed font-medium">
                      🌙 {smartClockResolution.previewText}
                    </div>
                  )}
                  {smartClockResolution.status === 'incomplete' && (
                    <div className="rounded-xl bg-[#FAFBF9] border border-[#E2EBE4] px-3.5 py-2.5 text-[11px] text-[#5A7263] text-center leading-relaxed">
                      Jaise <strong>10:30</strong> (agle upcoming time ke liye)
                      ya <strong>22:30</strong> (seedha 10:30 PM Raat) type
                      karein.
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={smartClockResolution.status !== 'valid'}
                    onClick={() => {
                      if (smartClockResolution.status === 'valid') {
                        startSleepTimerAt(smartClockResolution.targetMs);
                      }
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-[#15803D] hover:bg-[#14532D] disabled:bg-[#D4E2D7] disabled:text-[#6B8274] text-white text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {smartClockResolution.status === 'valid'
                      ? `🌙 Stop at ${smartClockResolution.clock12Label}`
                      : '🌙 Set Sleep Clock Time'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
