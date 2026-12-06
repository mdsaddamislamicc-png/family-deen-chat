import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  List,
  Pause,
  Play,
  ScrollText,
  Search,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  ProphetStory,
  QASAS_UL_AMBIYA_STORIES,
} from '../data/qasasUlAmbiya';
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

interface QasasUlAmbiyaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotifyToast?: (message: string) => void;
}

type ScriptMode = 'hi' | 'hinglish';
type NarrationStatus = 'idle' | 'playing' | 'paused';
type SpeechRateOption = 0.85 | 1 | 1.2;

const PREFS_STORAGE_KEY = 'fdc_qasas_prefs_v1';

interface StoredQasasPrefs {
  scriptMode?: ScriptMode;
  fontSizeStep?: number;
  selectedStoryId?: string;
  speechRate?: SpeechRateOption;
}

const FONT_SIZE_STEPS = [
  { label: 'Normal', bodyClass: 'text-[15px] leading-[1.85]', sabaqClass: 'text-sm leading-relaxed' },
  { label: 'Medium', bodyClass: 'text-[17px] leading-[1.9]', sabaqClass: 'text-[15px] leading-relaxed' },
  { label: 'Large', bodyClass: 'text-[20px] leading-[1.95]', sabaqClass: 'text-[17px] leading-relaxed' },
  { label: 'Elder', bodyClass: 'text-[23px] leading-[2.0]', sabaqClass: 'text-[19px] leading-relaxed' },
] as const;

function loadQasasPrefs(): StoredQasasPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as StoredQasasPrefs;
  } catch {
    return {};
  }
}

function saveQasasPrefs(prefs: StoredQasasPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors
  }
}

function splitHindiIntoTtsChunks(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const MAX_CHUNK = 145;
  if (cleaned.length <= MAX_CHUNK) return [cleaned];

  const rawSentences = cleaned
    .split(/(?<=[।.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= MAX_CHUNK) {
      chunks.push(sentence);
      continue;
    }
    const subParts = sentence
      .split(/(?<=[,;:\-—])\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    let buffer = '';
    for (const part of subParts) {
      if (!buffer) {
        buffer = part;
      } else if (`${buffer} ${part}`.length <= MAX_CHUNK) {
        buffer = `${buffer} ${part}`;
      } else {
        chunks.push(buffer);
        buffer = part;
      }
    }
    if (buffer) {
      if (buffer.length <= MAX_CHUNK) {
        chunks.push(buffer);
      } else {
        const words = buffer.split(' ');
        let wordBuf = '';
        for (const w of words) {
          if (!wordBuf) {
            wordBuf = w;
          } else if (`${wordBuf} ${w}`.length <= MAX_CHUNK - 10) {
            wordBuf = `${wordBuf} ${w}`;
          } else {
            chunks.push(wordBuf);
            wordBuf = w;
          }
        }
        if (wordBuf) chunks.push(wordBuf);
      }
    }
  }
  return chunks.length > 0 ? chunks : [cleaned];
}

function pickHindiVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === 'hi-in') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
    voices.find((v) => v.lang.toLowerCase() === 'ur-in') ||
    null
  );
}

interface NarrationSegment {
  /** Paragraph index 0..N-1, or 'sabaq' for the final moral lesson */
  target: number | 'sabaq';
  text: string;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

let cachedQasasSilentLoopWavUrl: string | null = null;

function getQasasSilentLoopWavUrl(): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  if (cachedQasasSilentLoopWavUrl) return cachedQasasSilentLoopWavUrl;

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
    cachedQasasSilentLoopWavUrl = URL.createObjectURL(blob);
    return cachedQasasSilentLoopWavUrl;
  } catch {
    return null;
  }
}

export const QasasUlAmbiyaModal: React.FC<QasasUlAmbiyaModalProps> = ({
  isOpen,
  onClose,
  onNotifyToast,
}) => {
  const initialPrefs = useMemo(() => loadQasasPrefs(), []);

  const [scriptMode, setScriptMode] = useState<ScriptMode>(
    initialPrefs.scriptMode === 'hinglish' ? 'hinglish' : 'hi'
  );
  const [fontSizeStep, setFontSizeStep] = useState<number>(() => {
    const step = Number(initialPrefs.fontSizeStep);
    return Number.isFinite(step) && step >= 0 && step < FONT_SIZE_STEPS.length
      ? step
      : 1;
  });
  const [selectedStoryId, setSelectedStoryId] = useState<string>(() => {
    const exists = QASAS_UL_AMBIYA_STORIES.some(
      (s) => s.id === initialPrefs.selectedStoryId
    );
    return exists
      ? (initialPrefs.selectedStoryId as string)
      : QASAS_UL_AMBIYA_STORIES[0].id;
  });
  const [speechRate, setSpeechRate] = useState<SpeechRateOption>(() => {
    if (
      initialPrefs.speechRate === 0.85 ||
      initialPrefs.speechRate === 1 ||
      initialPrefs.speechRate === 1.2
    ) {
      return initialPrefs.speechRate;
    }
    return 1;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [narrationStatus, setNarrationStatus] =
    useState<NarrationStatus>('idle');
  const [activeNarrationTarget, setActiveNarrationTarget] = useState<
    number | 'sabaq' | null
  >(null);

  const narrationSessionRef = useRef<number>(0);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const lastChunkStartedAtRef = useRef<number>(0);
  const stalledAdvanceRef = useRef<(() => void) | null>(null);
  const resumeTargetRef = useRef<{
    storyId: string;
    segmentIdx: number;
  }>({ storyId: selectedStoryId, segmentIdx: 0 });
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const paragraphRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const speechSupported =
    isNativeTtsAvailable() ||
    (typeof window !== 'undefined' && 'speechSynthesis' in window);

  const startKeepAliveAudio = useCallback(() => {
    const url = getQasasSilentLoopWavUrl();
    if (!url) return;
    try {
      if (!keepAliveAudioRef.current) {
        keepAliveAudioRef.current = new Audio(url);
        keepAliveAudioRef.current.preload = 'auto';
        keepAliveAudioRef.current.setAttribute('playsinline', 'true');
      } else if (keepAliveAudioRef.current.src !== url) {
        keepAliveAudioRef.current.src = url;
      }
      keepAliveAudioRef.current.loop = true;
      keepAliveAudioRef.current.volume = 0.01;
      void keepAliveAudioRef.current.play().catch(() => {});
    } catch {
      // Ignore silent keep-alive errors
    }
  }, []);

  const stopKeepAliveAudio = useCallback(() => {
    if (!keepAliveAudioRef.current) return;
    try {
      keepAliveAudioRef.current.loop = false;
      keepAliveAudioRef.current.pause();
      keepAliveAudioRef.current.currentTime = 0;
    } catch {
      // Ignore silent keep-alive pause errors
    }
  }, []);

  useEffect(() => {
    saveQasasPrefs({
      scriptMode,
      fontSizeStep,
      selectedStoryId,
      speechRate,
    });
  }, [scriptMode, fontSizeStep, selectedStoryId, speechRate]);

  const stopNarration = useCallback(() => {
    narrationSessionRef.current += 1;
    activeUtteranceRef.current = null;
    stalledAdvanceRef.current = null;
    stopKeepAliveAudio();
    if (isNativeTtsAvailable()) {
      void stopNativeTts();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore TTS cancel errors
      }
    }
    setNarrationStatus('idle');
    setActiveNarrationTarget(null);
  }, [stopKeepAliveAudio]);

  // Stop narration automatically when modal closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      stopNarration();
      setMobileDrawerOpen(false);
    }
  }, [isOpen, stopNarration]);

  useEffect(() => {
    return () => {
      narrationSessionRef.current += 1;
      activeUtteranceRef.current = null;
      stalledAdvanceRef.current = null;
      stopKeepAliveAudio();
      if (isNativeTtsAvailable()) {
        void stopNativeTts();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore unmount cancel error
        }
      }
    };
  }, [stopKeepAliveAudio]);

  // Chrome / Android Web Speech API watchdog: prevents 15s pause stall & silent onend drops across 8-12 paragraphs
  useEffect(() => {
    if (
      !isOpen ||
      isNativeTtsAvailable() ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      narrationStatus !== 'playing'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      try {
        const synth = window.speechSynthesis;
        if (synth.paused) {
          synth.resume();
        } else if (
          !synth.speaking &&
          !synth.pending &&
          Date.now() - lastChunkStartedAtRef.current > 1800 &&
          stalledAdvanceRef.current
        ) {
          const advance = stalledAdvanceRef.current;
          stalledAdvanceRef.current = null;
          advance();
        }
      } catch {
        // Ignore watchdog check error
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isOpen, speechSupported, narrationStatus]);

  // Prime speechSynthesis voices list early on Android/Desktop Chrome
  useEffect(() => {
    if (!isOpen || !speechSupported) return;
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // Ignore
    }
  }, [isOpen, speechSupported]);

  const mobileDrawerOpenRef = useRef(mobileDrawerOpen);
  mobileDrawerOpenRef.current = mobileDrawerOpen;
  const storyHistoryRef = useRef<string[]>([]);
  const canStepBackToStoryListRef = useRef(false);
  const closeOnDrawerBackRef = useRef(false);

  const handleCloseModal = useCallback(() => {
    stopNarration();
    storyHistoryRef.current = [];
    canStepBackToStoryListRef.current = false;
    closeOnDrawerBackRef.current = false;
    setMobileDrawerOpen(false);
    onClose();
  }, [onClose, stopNarration]);

  const handleStepBack = useCallback(() => {
    const action = resolveReaderDrawerBackAction({
      drawerOpen: mobileDrawerOpenRef.current,
      canStepBackToList: canStepBackToStoryListRef.current,
      closeOnDrawerBack: closeOnDrawerBackRef.current,
      historyLength: storyHistoryRef.current.length,
    });

    if (action === 'close_drawer') {
      closeOnDrawerBackRef.current = false;
      setMobileDrawerOpen(false);
      return;
    }
    if (action === 'open_list') {
      canStepBackToStoryListRef.current = false;
      closeOnDrawerBackRef.current = true;
      setMobileDrawerOpen(true);
      return;
    }
    if (action === 'pop_history') {
      const { popped, next } = popNavStep(storyHistoryRef.current);
      storyHistoryRef.current = next;
      if (popped && popped !== selectedStoryId) {
        stopNarration();
        resumeTargetRef.current = { storyId: popped, segmentIdx: 0 };
        setSelectedStoryId(popped);
        if (contentScrollRef.current) {
          contentScrollRef.current.scrollTop = 0;
        }
        return;
      }
    }
    handleCloseModal();
  }, [handleCloseModal, selectedStoryId, stopNarration]);

  useBackHandler(isOpen && mobileDrawerOpen, handleStepBack, 32);
  useBackHandler(isOpen && !mobileDrawerOpen, handleStepBack, 28);

  const filteredStories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return QASAS_UL_AMBIYA_STORIES;
    return QASAS_UL_AMBIYA_STORIES.filter((story) => {
      const haystack = [
        story.prophetName,
        story.arabicTitle,
        story.eraTag,
        story.quranRef,
        story.titleHi,
        story.titleHinglish,
        story.sabaqHi,
        story.sabaqHinglish,
        ...story.keywords,
        ...story.paragraphsHi,
        ...story.paragraphsHinglish,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery]);

  const activeStory: ProphetStory = useMemo(() => {
    return (
      QASAS_UL_AMBIYA_STORIES.find((s) => s.id === selectedStoryId) ||
      QASAS_UL_AMBIYA_STORIES[0]
    );
  }, [selectedStoryId]);

  const activeStoryIndex = useMemo(
    () => QASAS_UL_AMBIYA_STORIES.findIndex((s) => s.id === activeStory.id),
    [activeStory.id]
  );

  const buildNarrationSegments = useCallback(
    (story: ProphetStory): NarrationSegment[] => {
      const segments: NarrationSegment[] = [];
      story.paragraphsHi.forEach((para, idx) => {
        const chunks = splitHindiIntoTtsChunks(para);
        for (const chunk of chunks) {
          segments.push({ target: idx, text: chunk });
        }
      });
      const sabaqIntro = `सबक़: ${story.sabaqHi}`;
      for (const chunk of splitHindiIntoTtsChunks(sabaqIntro)) {
        segments.push({ target: 'sabaq', text: chunk });
      }
      return segments;
    },
    []
  );

  const speakSegmentsFromIndex = useCallback(
    (story: ProphetStory, startSegmentIdx: number, rate: SpeechRateOption) => {
      if (!speechSupported) {
        onNotifyToast?.('Audio narration is not supported on this browser.');
        return;
      }

      const segments = buildNarrationSegments(story);
      if (segments.length === 0) return;

      const boundedStart = Math.max(
        0,
        Math.min(startSegmentIdx, segments.length - 1)
      );

      narrationSessionRef.current += 1;
      const mySession = narrationSessionRef.current;

      if (isNativeTtsAvailable()) {
        void stopNativeTts();
        setNarrationStatus('playing');

        const speakNativeFrom = async (startIdx: number) => {
          for (let idx = startIdx; idx < segments.length; idx += 1) {
            if (narrationSessionRef.current !== mySession) return;
            const seg = segments[idx];
            resumeTargetRef.current = { storyId: story.id, segmentIdx: idx };
            setActiveNarrationTarget(seg.target);

            const elKey =
              seg.target === 'sabaq' ? 'sabaq' : `para-${seg.target}`;
            const el = paragraphRefs.current[elKey];
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }

            const res = await speakNativeTts({
              text: seg.text,
              lang: 'hi-IN',
              rate,
              keepAlive: true,
              title: `Qasas-ul-Ambiya · ${story.prophetName}`,
              subtitle: story.titleHinglish,
            });
            if (narrationSessionRef.current !== mySession || res.aborted) {
              return;
            }
            if (!res.completed) {
              setNarrationStatus('idle');
              setActiveNarrationTarget(null);
              onNotifyToast?.('Hindi voice engine unavailable on this device.');
              return;
            }
          }

          if (narrationSessionRef.current === mySession) {
            setNarrationStatus('idle');
            setActiveNarrationTarget(null);
            resumeTargetRef.current = { storyId: story.id, segmentIdx: 0 };
          }
        };

        void speakNativeFrom(boundedStart);
        return;
      }

      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }

      setNarrationStatus('playing');
      // Start silent looping <audio> keep-alive synchronously on user gesture
      startKeepAliveAudio();

      const speakNext = (idx: number) => {
        if (narrationSessionRef.current !== mySession) return;
        if (idx >= segments.length) {
          activeUtteranceRef.current = null;
          stalledAdvanceRef.current = null;
          stopKeepAliveAudio();
          setNarrationStatus('idle');
          setActiveNarrationTarget(null);
          resumeTargetRef.current = { storyId: story.id, segmentIdx: 0 };
          return;
        }

        const seg = segments[idx];
        resumeTargetRef.current = { storyId: story.id, segmentIdx: idx };
        setActiveNarrationTarget(seg.target);

        const elKey =
          seg.target === 'sabaq' ? 'sabaq' : `para-${seg.target}`;
        const el = paragraphRefs.current[elKey];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        const utterance = new SpeechSynthesisUtterance(seg.text);
        utterance.lang = 'hi-IN';
        utterance.rate = rate;
        utterance.pitch = 1;
        const hiVoice = pickHindiVoice();
        if (hiVoice) {
          utterance.voice = hiVoice;
        }

        // Retain reference so Chrome V8 GC does not drop onend mid-chapter
        activeUtteranceRef.current = utterance;
        lastChunkStartedAtRef.current = Date.now();
        let advanced = false;

        const goNext = () => {
          if (advanced || narrationSessionRef.current !== mySession) return;
          advanced = true;
          stalledAdvanceRef.current = null;
          speakNext(idx + 1);
        };

        stalledAdvanceRef.current = goNext;

        utterance.onend = () => {
          goNext();
        };

        utterance.onerror = (event) => {
          if (narrationSessionRef.current !== mySession) return;
          if (event.error === 'interrupted' || event.error === 'canceled') {
            return;
          }
          activeUtteranceRef.current = null;
          stalledAdvanceRef.current = null;
          stopKeepAliveAudio();
          setNarrationStatus('idle');
          setActiveNarrationTarget(null);
          onNotifyToast?.(
            'Hindi voice engine unavailable on this device.'
          );
        };

        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          activeUtteranceRef.current = null;
          stalledAdvanceRef.current = null;
          stopKeepAliveAudio();
          setNarrationStatus('idle');
          setActiveNarrationTarget(null);
        }
      };

      // Slight delay after cancel() keeps Android Chrome TTS reliable
      window.setTimeout(() => {
        if (narrationSessionRef.current === mySession) {
          speakNext(boundedStart);
        }
      }, 60);
    },
    [
      buildNarrationSegments,
      onNotifyToast,
      speechSupported,
      startKeepAliveAudio,
      stopKeepAliveAudio,
    ]
  );

  const handleTogglePlayPause = useCallback(() => {
    if (!speechSupported) {
      onNotifyToast?.('Audio narration is not supported on this browser.');
      return;
    }

    if (narrationStatus === 'playing') {
      // Pause by recording current segment & cancelling (more reliable on Android Chrome than speechSynthesis.pause)
      narrationSessionRef.current += 1;
      activeUtteranceRef.current = null;
      stalledAdvanceRef.current = null;
      stopKeepAliveAudio();
      if (isNativeTtsAvailable()) {
        void stopNativeTts();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
      setNarrationStatus('paused');
      return;
    }

    if (
      narrationStatus === 'paused' &&
      resumeTargetRef.current.storyId === activeStory.id
    ) {
      speakSegmentsFromIndex(
        activeStory,
        resumeTargetRef.current.segmentIdx,
        speechRate
      );
      return;
    }

    speakSegmentsFromIndex(activeStory, 0, speechRate);
  }, [
    activeStory,
    narrationStatus,
    onNotifyToast,
    speakSegmentsFromIndex,
    speechRate,
    speechSupported,
    stopKeepAliveAudio,
  ]);

  const handleListenFromTarget = useCallback(
    (target: number | 'sabaq') => {
      const segments = buildNarrationSegments(activeStory);
      const startIdx = segments.findIndex((s) => s.target === target);
      speakSegmentsFromIndex(
        activeStory,
        startIdx >= 0 ? startIdx : 0,
        speechRate
      );
    },
    [activeStory, buildNarrationSegments, speakSegmentsFromIndex, speechRate]
  );

  const handleChangeSpeechRate = (newRate: SpeechRateOption) => {
    setSpeechRate(newRate);
    if (narrationStatus === 'playing') {
      const idx =
        resumeTargetRef.current.storyId === activeStory.id
          ? resumeTargetRef.current.segmentIdx
          : 0;
      speakSegmentsFromIndex(activeStory, idx, newRate);
    }
  };

  const handleSelectStory = useCallback((storyId: string) => {
    const cameFromDrawer = mobileDrawerOpenRef.current;
    if (cameFromDrawer) {
      canStepBackToStoryListRef.current = true;
      closeOnDrawerBackRef.current = false;
    } else if (storyId !== selectedStoryId) {
      storyHistoryRef.current = pushUniqueNavStep(
        storyHistoryRef.current,
        selectedStoryId
      );
    }
    stopNarration();
    resumeTargetRef.current = { storyId, segmentIdx: 0 };
    setSelectedStoryId(storyId);
    setMobileDrawerOpen(false);
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [selectedStoryId, stopNarration]);

  const handleMediaStepSection = useCallback(
    (direction: -1 | 1) => {
      const totalParas = activeStory.paragraphsHi.length;
      if (direction === -1) {
        if (activeNarrationTarget === 'sabaq') {
          handleListenFromTarget(Math.max(0, totalParas - 1));
          return;
        }
        if (typeof activeNarrationTarget === 'number' && activeNarrationTarget > 0) {
          handleListenFromTarget(activeNarrationTarget - 1);
          return;
        }
        if (activeStoryIndex > 0) {
          const prev = QASAS_UL_AMBIYA_STORIES[activeStoryIndex - 1];
          handleSelectStory(prev.id);
          speakSegmentsFromIndex(prev, 0, speechRate);
        }
        return;
      }

      if (typeof activeNarrationTarget === 'number') {
        if (activeNarrationTarget + 1 < totalParas) {
          handleListenFromTarget(activeNarrationTarget + 1);
        } else {
          handleListenFromTarget('sabaq');
        }
        return;
      }
      if (
        activeStoryIndex >= 0 &&
        activeStoryIndex < QASAS_UL_AMBIYA_STORIES.length - 1
      ) {
        const next = QASAS_UL_AMBIYA_STORIES[activeStoryIndex + 1];
        handleSelectStory(next.id);
        speakSegmentsFromIndex(next, 0, speechRate);
      }
    },
    [
      activeNarrationTarget,
      activeStory,
      activeStoryIndex,
      handleListenFromTarget,
      handleSelectStory,
      speakSegmentsFromIndex,
      speechRate,
    ]
  );

  const mediaHandlersRef = useRef({
    play: () => {},
    pause: () => {},
    prev: () => {},
    next: () => {},
    stop: () => {},
  });

  mediaHandlersRef.current = {
    play: () => {
      if (narrationStatus !== 'playing') {
        handleTogglePlayPause();
      }
    },
    pause: () => {
      if (narrationStatus === 'playing') {
        handleTogglePlayPause();
      }
    },
    prev: () => handleMediaStepSection(-1),
    next: () => handleMediaStepSection(1),
    stop: stopNarration,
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
    const isSessionActive = isOpen && narrationStatus !== 'idle';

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

    mediaSession.playbackState =
      narrationStatus === 'playing' ? 'playing' : 'paused';

    const sectionLabel =
      activeNarrationTarget === 'sabaq'
        ? 'Sabaq (Moral)'
        : typeof activeNarrationTarget === 'number'
          ? `Part ${activeNarrationTarget + 1}/${activeStory.paragraphsHi.length}`
          : activeStory.titleHi;

    if (typeof MediaMetadata !== 'undefined') {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      try {
        mediaSession.metadata = new MediaMetadata({
          title: `${activeStory.prophetName} · ${sectionLabel}`,
          artist:
            narrationStatus === 'playing'
              ? activeStory.titleHi
              : `Paused · ${activeStory.titleHi}`,
          album: 'Family Deen Chat · Qasas-ul-Ambiya',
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
  }, [activeNarrationTarget, activeStory, isOpen, narrationStatus]);

  // Screen Wake Lock: keep screen awake while actively narrating, release cleanly on pause/stop/close
  useEffect(() => {
    const isPlaying = isOpen && narrationStatus === 'playing';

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
  }, [isOpen, narrationStatus]);

  // Native Android Foreground Service + Partial WakeLock + AudioFocus for screen-off Qasas narration
  useEffect(() => {
    const isPlaying = isOpen && narrationStatus === 'playing';
    if (!isPlaying) {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
      return;
    }

    const sectionLabel =
      activeNarrationTarget === 'sabaq'
        ? 'Sabaq (Moral)'
        : typeof activeNarrationTarget === 'number'
          ? `Part ${activeNarrationTarget + 1}/${activeStory.paragraphsHi.length}`
          : activeStory.titleHi;

    void setNativeBackgroundSession({
      active: true,
      mode: 'media',
      title: `Qasas-ul-Ambiya · ${activeStory.prophetName}`,
      subtitle: sectionLabel,
    });

    return () => {
      void setNativeBackgroundSession({ active: false, mode: 'media' });
    };
  }, [activeNarrationTarget, activeStory, isOpen, narrationStatus]);

  if (!isOpen) return null;

  const currentFontSpec =
    FONT_SIZE_STEPS[fontSizeStep] || FONT_SIZE_STEPS[1];
  const paragraphs =
    scriptMode === 'hi'
      ? activeStory.paragraphsHi
      : activeStory.paragraphsHinglish;
  const displayTitle =
    scriptMode === 'hi' ? activeStory.titleHi : activeStory.titleHinglish;
  const displaySabaq =
    scriptMode === 'hi' ? activeStory.sabaqHi : activeStory.sabaqHinglish;

  const prevStory =
    activeStoryIndex > 0
      ? QASAS_UL_AMBIYA_STORIES[activeStoryIndex - 1]
      : null;
  const nextStory =
    activeStoryIndex >= 0 &&
    activeStoryIndex < QASAS_UL_AMBIYA_STORIES.length - 1
      ? QASAS_UL_AMBIYA_STORIES[activeStoryIndex + 1]
      : null;

  const renderStoriesList = () => (
    <div className="flex flex-col h-full bg-[#FAFBF9]">
      <div className="p-3 border-b border-[#E2EBE4] bg-white shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Prophet, Surah, or topic..."
            className="w-full min-h-[40px] pl-9 pr-8 py-2 rounded-xl border border-[#D4E2D7] bg-[#FAFBF9] text-xs sm:text-sm text-[#0F2419] placeholder:text-[#6B8475] focus:outline-none focus:ring-2 focus:ring-[#15803D]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#4A6355] hover:bg-[#E2EBE4]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <p className="text-[11px] text-[#4A6355] mt-2 px-1">
          {filteredStories.length} of {QASAS_UL_AMBIYA_STORIES.length} Prophets
          · Quran &amp; Sahih Hadith
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {filteredStories.length === 0 ? (
          <div className="text-center py-8 px-4">
            <p className="text-sm font-medium text-[#0F2419]">
              No stories match &ldquo;{searchQuery}&rdquo;
            </p>
            <p className="text-xs text-[#4A6355] mt-1">
              Try searching Adam, Nuh, Ibrahim, Yusuf, Musa, or Isa.
            </p>
          </div>
        ) : (
          filteredStories.map((story) => {
            const isSelected = story.id === activeStory.id;
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => handleSelectStory(story.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                  isSelected
                    ? 'bg-[#14532D] text-white border-[#14532D] shadow-xs'
                    : 'bg-white hover:bg-[#F2F6F3] text-[#0F2419] border-[#E2EBE4]'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${
                    isSelected
                      ? 'bg-[#E6C675] text-[#081E15]'
                      : 'bg-[#E7F0EA] text-[#14532D]'
                  }`}
                >
                  {story.order}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-xs sm:text-sm font-semibold truncate">
                      {story.prophetName}
                    </p>
                    <span
                      className={`text-[10px] shrink-0 ${
                        isSelected ? 'text-[#E6C675]' : 'text-[#4A6355]'
                      }`}
                    >
                      {story.readTimeMin}m
                    </span>
                  </div>
                  <p
                    className={`text-[11px] truncate mt-0.5 ${
                      isSelected ? 'text-[#D4E2D7]' : 'text-[#4A6355]'
                    }`}
                  >
                    {scriptMode === 'hi' ? story.titleHi : story.titleHinglish}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Qasas-ul-Ambiya Stories of the Prophets"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full h-full sm:h-[92dvh] sm:max-w-5xl bg-[#FAFBF9] sm:rounded-3xl border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Masjid Emerald Header */}
        <header className="bg-[#081E15] text-white px-3 sm:px-5 pb-3 pt-safe-header sm:pt-3 border-b border-[#14532D] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleStepBack}
              aria-label="Back from Qasas-ul-Ambiya"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-white/10 transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                closeOnDrawerBackRef.current = false;
                setMobileDrawerOpen((v) => !v);
              }}
              aria-label="Open Prophet stories index"
              className="lg:hidden min-h-[40px] px-2.5 rounded-xl bg-[#14532D] text-[#E6C675] hover:bg-[#166534] text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <List className="w-4 h-4" />
              <span>Stories</span>
            </button>

            <div className="hidden sm:flex w-9 h-9 rounded-xl bg-[#14532D] border border-[#E6C675]/35 text-[#E6C675] items-center justify-center shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>

            <div className="min-w-0">
              <h2 className="font-serif text-sm sm:text-base font-semibold text-white truncate">
                Qasas-ul-Ambiya
              </h2>
              <p className="text-[11px] text-[#B7DEC5] truncate">
                {activeStory.prophetName} · Stories of Prophets
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Dual-Script Toggle (Hindi / Hinglish) */}
            <div
              role="group"
              aria-label="Script mode"
              className="flex items-center rounded-xl bg-[#14532D] p-0.5 border border-white/15"
            >
              <button
                type="button"
                onClick={() => setScriptMode('hi')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  scriptMode === 'hi'
                    ? 'bg-[#E6C675] text-[#081E15]'
                    : 'text-[#D4E2D7] hover:text-white'
                }`}
              >
                हिंदी
              </button>
              <button
                type="button"
                onClick={() => setScriptMode('hinglish')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  scriptMode === 'hinglish'
                    ? 'bg-[#E6C675] text-[#081E15]'
                    : 'text-[#D4E2D7] hover:text-white'
                }`}
              >
                Hinglish
              </button>
            </div>

            {/* Elder-Friendly Font Size Controls */}
            <div className="hidden xs:flex sm:flex items-center rounded-xl bg-[#14532D] border border-white/15 overflow-hidden">
              <button
                type="button"
                onClick={() => setFontSizeStep((s) => Math.max(0, s - 1))}
                disabled={fontSizeStep === 0}
                aria-label="Decrease text size"
                title="Decrease text size"
                className="min-h-[34px] px-2 text-xs font-bold text-[#D4E2D7] hover:bg-white/10 disabled:opacity-40"
              >
                A-
              </button>
              <span className="w-px h-4 bg-white/15" />
              <button
                type="button"
                onClick={() =>
                  setFontSizeStep((s) =>
                    Math.min(FONT_SIZE_STEPS.length - 1, s + 1)
                  )
                }
                disabled={fontSizeStep === FONT_SIZE_STEPS.length - 1}
                aria-label="Increase text size"
                title="Increase text size"
                className="min-h-[34px] px-2 text-xs font-bold text-[#E6C675] hover:bg-white/10 disabled:opacity-40"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                stopNarration();
                onClose();
              }}
              aria-label="Close Qasas-ul-Ambiya"
              className="min-h-[40px] min-w-[40px] hidden sm:flex items-center justify-center rounded-xl text-[#D4E2D7] hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Zero-Cost Audio Narration Bar + Mobile Font Size Row */}
        <div className="px-3 sm:px-5 py-2.5 bg-[#F2F6F3] border-b border-[#E2EBE4] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleTogglePlayPause}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-xs transition-colors ${
                narrationStatus === 'playing'
                  ? 'bg-[#B48327] text-white hover:bg-[#9C6F1E]'
                  : 'bg-[#15803D] text-white hover:bg-[#14532D]'
              }`}
            >
              {narrationStatus === 'playing' ? (
                <>
                  <Pause className="w-4 h-4 shrink-0" />
                  <span>Pause Audio</span>
                </>
              ) : narrationStatus === 'paused' ? (
                <>
                  <Play className="w-4 h-4 shrink-0" />
                  <span>Resume Suniye</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 shrink-0" />
                  <span>Listen / Suniye</span>
                </>
              )}
            </button>

            {narrationStatus !== 'idle' && (
              <button
                type="button"
                onClick={stopNarration}
                aria-label="Stop narration"
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#D4E2D7] text-xs font-semibold text-[#0F2419] hover:bg-[#FAFBF9] flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current text-red-600" />
                <span>Stop</span>
              </button>
            )}

            {activeNarrationTarget !== null && (
              <span className="px-2 py-1 rounded-lg bg-[#14532D]/10 text-[#14532D] font-mono text-[11px] font-semibold tabular-nums shrink-0">
                {activeNarrationTarget === 'sabaq'
                  ? 'Sabaq'
                  : `${activeNarrationTarget + 1}/${paragraphs.length}`}
              </span>
            )}

            <span className="hidden md:inline text-xs text-[#4A6355] truncate">
              {narrationStatus === 'playing'
                ? 'Speaking full Hindi chapter (0 KB storage)...'
                : narrationStatus === 'paused'
                  ? 'Paused — tap Resume to continue'
                  : 'Built-in offline Hindi voice narration'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile font adjust buttons */}
            <div className="flex sm:hidden items-center rounded-xl bg-white border border-[#D4E2D7] overflow-hidden">
              <button
                type="button"
                onClick={() => setFontSizeStep((s) => Math.max(0, s - 1))}
                disabled={fontSizeStep === 0}
                aria-label="Decrease text size"
                className="min-h-[34px] px-2.5 text-xs font-bold text-[#0F2419] disabled:opacity-40"
              >
                A-
              </button>
              <span className="w-px h-4 bg-[#E2EBE4]" />
              <button
                type="button"
                onClick={() =>
                  setFontSizeStep((s) =>
                    Math.min(FONT_SIZE_STEPS.length - 1, s + 1)
                  )
                }
                disabled={fontSizeStep === FONT_SIZE_STEPS.length - 1}
                aria-label="Increase text size"
                className="min-h-[34px] px-2.5 text-xs font-bold text-[#15803D] disabled:opacity-40"
              >
                A+
              </button>
            </div>

            {/* Narration Speed */}
            <div
              role="group"
              aria-label="Audio speed"
              className="flex items-center rounded-xl bg-white border border-[#D4E2D7] p-0.5"
            >
              {([0.85, 1, 1.2] as SpeechRateOption[]).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => handleChangeSpeechRate(rate)}
                  className={`px-2 py-1 rounded-lg font-mono text-[11px] font-semibold transition-colors ${
                    speechRate === rate
                      ? 'bg-[#14532D] text-white'
                      : 'text-[#4A6355] hover:text-[#0F2419]'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="relative flex-1 min-h-0 flex overflow-hidden">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-80 border-r border-[#E2EBE4] shrink-0 overflow-hidden">
            {renderStoriesList()}
          </aside>

          {/* Mobile Drawer Overlay */}
          {mobileDrawerOpen && (
            <div className="lg:hidden absolute inset-0 z-30 flex">
              <div className="w-[85%] max-w-xs h-full border-r border-[#E2EBE4] shadow-2xl bg-[#FAFBF9]">
                <div className="px-4 py-3 bg-[#14532D] text-white flex items-center justify-between">
                  <span className="font-serif text-sm font-semibold">
                    Select Prophet Story
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (closeOnDrawerBackRef.current) {
                        handleCloseModal();
                      } else {
                        setMobileDrawerOpen(false);
                      }
                    }}
                    aria-label="Close stories drawer"
                    className="p-1.5 rounded-lg hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="h-[calc(100%-48px)]">
                  {renderStoriesList()}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close drawer backdrop"
                onClick={() => {
                  closeOnDrawerBackRef.current = false;
                  setMobileDrawerOpen(false);
                }}
                className="flex-1 bg-black/40"
              />
            </div>
          )}

          {/* Story Reader Pane */}
          <main
            ref={contentScrollRef}
            className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 bg-[#FAFBF9]"
          >
            <div className="max-w-3xl mx-auto space-y-5">
              {/* Prophet Banner Card */}
              <div className="rounded-3xl bg-gradient-to-br from-[#081E15] via-[#14532D] to-[#166534] text-white p-5 sm:p-6 shadow-md border border-[#E6C675]/30">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <span className="px-2.5 py-1 rounded-lg bg-[#E6C675]/15 border border-[#E6C675]/35 text-[#FDE68A] text-[11px] font-semibold">
                    Story {activeStory.order} of {QASAS_UL_AMBIYA_STORIES.length}{' '}
                    · {activeStory.eraTag}
                  </span>
                  <span className="text-xs text-[#D4E2D7] font-medium">
                    ~{activeStory.readTimeMin} min read · {paragraphs.length} sections
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h1 className="font-serif text-2xl sm:text-3xl font-bold text-white tracking-tight">
                      {activeStory.prophetName}
                    </h1>
                    <p className="text-sm sm:text-base font-medium text-[#FDE68A] mt-1">
                      {displayTitle}
                    </p>
                  </div>
                  <p
                    dir="rtl"
                    className="text-xl sm:text-2xl font-serif text-[#E6C675] shrink-0"
                  >
                    {activeStory.arabicTitle}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-white/15 flex items-center gap-2 text-xs text-[#D4E2D7]">
                  <BookOpenCheck className="w-4 h-4 text-[#E6C675] shrink-0" />
                  <span>{activeStory.quranRef}</span>
                </div>
              </div>

              {/* Story Paragraphs */}
              <div className="space-y-4">
                {paragraphs.map((paragraph, idx) => {
                  const isActivePara = activeNarrationTarget === idx;
                  return (
                    <div
                      key={`${activeStory.id}-${idx}`}
                      ref={(node) => {
                        paragraphRefs.current[`para-${idx}`] = node;
                      }}
                      className={`group rounded-2xl border p-4 sm:p-5 transition-all ${
                        isActivePara
                          ? 'bg-[#E7F0EA] border-[#15803D] ring-2 ring-[#15803D]/25 shadow-sm'
                          : 'bg-white border-[#E2EBE4]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono text-[11px] font-semibold text-[#4A6355] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleListenFromTarget(idx)}
                          aria-label={`Listen from paragraph ${idx + 1}`}
                          title="Listen from here"
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                            isActivePara
                              ? 'bg-[#15803D] text-white'
                              : 'bg-[#F2F6F3] text-[#14532D] hover:bg-[#E7F0EA]'
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{isActivePara ? 'Playing' : 'Play'}</span>
                        </button>
                      </div>
                      <p
                        className={`mt-2 text-[#0F2419] ${currentFontSpec.bodyClass}`}
                      >
                        {paragraph}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Sabaq / Moral Lesson Card */}
              <div
                ref={(node) => {
                  paragraphRefs.current['sabaq'] = node;
                }}
                className={`rounded-2xl border-2 p-5 transition-all ${
                  activeNarrationTarget === 'sabaq'
                    ? 'bg-[#FEF3C7] border-[#B48327] ring-2 ring-[#B48327]/30'
                    : 'bg-[#FFFBEB] border-[#E6C675]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-[#B48327] text-white flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-serif text-base font-bold text-[#78350F]">
                        Sabaq / Moral Lesson
                      </h3>
                      <p className="text-[11px] text-[#92400E]">
                        Key takeaway for our family
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleListenFromTarget('sabaq')}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-[#E6C675] text-xs font-semibold text-[#78350F] hover:bg-[#FEF3C7] flex items-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Listen Sabaq</span>
                  </button>
                </div>
                <p
                  className={`text-[#451A03] font-medium ${currentFontSpec.sabaqClass}`}
                >
                  {displaySabaq}
                </p>
              </div>

              {/* Previous / Next Story Footer Navigation */}
              <div className="pt-2 pb-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={!prevStory}
                  onClick={() => prevStory && handleSelectStory(prevStory.id)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4E2D7] bg-white hover:bg-[#F2F6F3] disabled:opacity-40 text-xs sm:text-sm font-semibold text-[#0F2419] flex items-center gap-2 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span className="truncate max-w-[130px] sm:max-w-[200px]">
                    {prevStory ? prevStory.prophetName : 'Start'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!nextStory}
                  onClick={() => nextStory && handleSelectStory(nextStory.id)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] disabled:opacity-40 text-xs sm:text-sm font-semibold text-white flex items-center gap-2 transition-colors"
                >
                  <span className="truncate max-w-[130px] sm:max-w-[200px]">
                    {nextStory ? nextStory.prophetName : 'Completed'}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};
