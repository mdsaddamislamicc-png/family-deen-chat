import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Camera,
  Check,
  Clock,
  Copy,
  ImagePlus,
  Languages,
  Loader2,
  Mic,
  MicOff,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiAssistantHistoryStore,
  AiAssistantMode,
  AiChatMessage,
  AiSmartSuggestion,
  clearAiAssistantHistory,
  compressScanImageInMemory,
  detectQrOrBarcodesLocally,
  gatherDeenContextSnippets,
  getSmartAssistantSuggestions,
  isMedicalGeneralAiContent,
  readAiAssistantHistory,
  sendAiAssistantMessage,
  translateAiReplyToHindiDevanagari,
  updateAiAssistantMessageHindi,
  writeAiAssistantHistory,
} from '../lib/aiAssistantService';
import { useBackHandler } from '../lib/backNavigation';
import { inspectSingleChatUrl } from '../lib/securityAudit';

interface AiAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenQuran?: () => void;
  onOpenHadith?: () => void;
}

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionResultAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const DEEN_QUICK_PROMPTS = [
  'Jummah ki namaz mein kitni Farz aur Sunnat rakatein hain?',
  'Ayat-ul-Kursi (2:255) ka tarjuma aur fazilat batayein',
  'Niyat aur ikhlas par Sihah Sittah ki Hadith batayein',
  'Maa-baap ke huqooq par Quran aur Hadith ki roshni mein batayein',
];

const GENERAL_QUICK_PROMPTS = [
  'Parivaar ke liye ek pyara Eid / Jummah Mubarak message likh dein',
  'Ghar ke buzurgon ke liye healthy sehri / breakfast ideas batayein',
  'Bachon ke daily study aur screen-time routine ka simple plan banayein',
  'Safar (travel) par nikalne se pehle zaroori checklist batayein',
];

const SCAN_FOLLOW_UP_OPTIONS = [
  'Iska aasaan Hindi matlab samjhayein',
  'Kya yeh QR / jaankari surakshit hai?',
  'Is par mazeed tafseel batayein',
] as const;

const MEDICAL_SCAN_FOLLOW_UP_OPTIONS = [
  'Is dawai ka aam istemal kya hai?',
  'Report ke points aasaan bhasha mein samjhayein',
  'Doctor se kya-kya puchna chahiye?',
] as const;

function isMedicalUserPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (
    (MEDICAL_SCAN_FOLLOW_UP_OPTIONS as readonly string[]).includes(trimmed)
  ) {
    return true;
  }
  return isMedicalGeneralAiContent(trimmed);
}

interface PendingLensScan {
  base64: string;
  mimeType: 'image/jpeg';
  previewThumbnailDataUrl: string;
  decodedQrCodes: string[];
  width: number;
  height: number;
}

interface QrSafetySummary {
  badge: string;
  tone: 'emerald' | 'amber' | 'red' | 'neutral';
  detail: string;
}

function classifyQrPayloadSafety(rawValue: string): QrSafetySummary {
  const trimmed = rawValue.trim();
  if (/^upi:\/\//i.test(trimmed)) {
    return {
      badge: 'UPI Payment QR',
      tone: 'amber',
      detail: 'Payee ka naam aur amount dhyan se verify karne ke baad hi payment karein.',
    };
  }
  if (/^(?:https?:\/\/|www\.)/i.test(trimmed) || /^(?:javascript|data|vbscript|file):/i.test(trimmed)) {
    const verdict = inspectSingleChatUrl(trimmed);
    if (verdict.safe) {
      return {
        badge: 'Safe HTTPS Link',
        tone: 'emerald',
        detail: verdict.hostname ? `Domain: ${verdict.hostname}` : 'HTTPS link',
      };
    }
    return {
      badge: 'Caution · Risky Link',
      tone: 'red',
      detail: verdict.reasonLabel || 'Is link ko kholne se pehle savdhaan rahein.',
    };
  }
  return {
    badge: 'Decoded QR / Barcode',
    tone: 'neutral',
    detail: 'Plain text preview (auto-open disabled)',
  };
}

function renderFormattedLine(line: string, lineIdx: number): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return (
    <span key={lineIdx} className="block min-h-[1.2em]">
      {parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-[#0F2419]">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}

let lastSelectedAiAssistantMode: AiAssistantMode = 'deen';

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  isOpen,
  onClose,
  onOpenQuran,
  onOpenHadith,
}) => {
  const [mode, setMode] = useState<AiAssistantMode>(
    () => lastSelectedAiAssistantMode
  );
  useEffect(() => {
    lastSelectedAiAssistantMode = mode;
  }, [mode]);
  const [historyStore, setHistoryStore] = useState<AiAssistantHistoryStore>(() =>
    readAiAssistantHistory()
  );
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const [speechSupported] = useState<boolean>(
    () => getSpeechRecognitionConstructor() !== null
  );
  const [isListening, setIsListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<'hi-IN' | 'en-IN'>('hi-IN');
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedQrKey, setCopiedQrKey] = useState<string | null>(null);
  const [translatingMessageIds, setTranslatingMessageIds] = useState<
    Record<string, boolean>
  >({});
  const [scanMenuOpen, setScanMenuOpen] = useState(false);
  const [isProcessingScan, setIsProcessingScan] = useState(false);
  const [pendingScan, setPendingScan] = useState<PendingLensScan | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const voiceBaseTextRef = useRef<string>('');
  const voiceToastTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const composerAreaRef = useRef<HTMLDivElement | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const showVoiceToast = useCallback((msg: string) => {
    setVoiceToast(msg);
    if (voiceToastTimerRef.current !== null) {
      window.clearTimeout(voiceToastTimerRef.current);
    }
    voiceToastTimerRef.current = window.setTimeout(() => {
      setVoiceToast(null);
      voiceToastTimerRef.current = null;
    }, 3500);
  }, []);

  const stopVoiceInput = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
    setIsListening(false);
  }, []);

  useBackHandler(
    isOpen && confirmClear,
    () => setConfirmClear(false),
    32
  );
  useBackHandler(
    isOpen && scanMenuOpen,
    () => setScanMenuOpen(false),
    31
  );
  useBackHandler(
    isOpen && Boolean(pendingScan) && !isSending,
    () => setPendingScan(null),
    30
  );
  useBackHandler(isOpen, onClose, 28);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      stopVoiceInput();
      setConfirmClear(false);
      setErrorText(null);
      setVoiceToast(null);
      setSuggestionsDismissed(false);
      setHighlightedIndex(-1);
      setScanMenuOpen(false);
      setPendingScan(null);
      setIsProcessingScan(false);
      return;
    }
    setHistoryStore(readAiAssistantHistory());
  }, [isOpen, stopVoiceInput]);

  useEffect(() => {
    return () => {
      stopVoiceInput();
      if (voiceToastTimerRef.current !== null) {
        window.clearTimeout(voiceToastTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [stopVoiceInput]);

  // Close auto-suggest dropdown and scan menu when tapping outside the smart search bar
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        composerAreaRef.current &&
        target &&
        !composerAreaRef.current.contains(target)
      ) {
        setInputFocused(false);
        setScanMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const activeMessages = useMemo(
    () => historyStore[mode] || [],
    [historyStore, mode]
  );

  const suggestions = useMemo(
    () =>
      getSmartAssistantSuggestions({
        query: inputText,
        mode,
        recentMessages: activeMessages,
      }),
    [inputText, mode, activeMessages]
  );

  const showSuggestions =
    inputFocused &&
    !suggestionsDismissed &&
    !isSending &&
    inputText.trim().length >= 1 &&
    suggestions.length > 0;

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [inputText, mode]);

  useEffect(() => {
    if (!isOpen) return;
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, activeMessages.length, isSending, mode]);

  // Auto-resize textarea height neatly for single-line search bar -> multi-line
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [inputText]);

  const latestScanAssistantMessageId = useMemo(() => {
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const candidate = activeMessages[i];
      if (candidate.role === 'assistant' && candidate.isScanResult) {
        return candidate.id;
      }
    }
    return null;
  }, [activeMessages]);

  if (!isOpen) return null;

  const quickPrompts =
    mode === 'deen' ? DEEN_QUICK_PROMPTS : GENERAL_QUICK_PROMPTS;

  const handleModeSwitch = (nextMode: AiAssistantMode) => {
    if (nextMode === mode || isSending) return;
    stopVoiceInput();
    setMode(nextMode);
    setConfirmClear(false);
    setErrorText(null);
    setHighlightedIndex(-1);
    setScanMenuOpen(false);
  };

  const handleClearActiveMode = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    const updated = clearAiAssistantHistory(mode);
    setHistoryStore(updated);
    setConfirmClear(false);
    setErrorText(null);
    setPendingScan(null);
  };

  const startVoiceInput = (langOverride?: 'hi-IN' | 'en-IN') => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      showVoiceToast('Voice search is not supported on this browser.');
      return;
    }
    if (isSending) return;

    stopVoiceInput();
    const activeLang = langOverride ?? speechLang;
    voiceBaseTextRef.current = inputText.trim();

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = activeLang;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalTranscript = '';
        let interimTranscript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result?.isFinal) {
            finalTranscript += text;
          } else {
            interimTranscript += text;
          }
        }
        const spoken = `${finalTranscript}${interimTranscript}`.trim();
        const prefix = voiceBaseTextRef.current;
        const combined = prefix ? `${prefix} ${spoken}`.trim() : spoken;
        setInputText(combined);
        setSuggestionsDismissed(false);
        setInputFocused(true);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const errCode = event?.error || 'unknown';
        if (errCode === 'language-not-supported' && activeLang === 'hi-IN') {
          setSpeechLang('en-IN');
          startVoiceInput('en-IN');
          return;
        }
        stopVoiceInput();
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          showVoiceToast(
            'Microphone permission denied. Allow mic access or type your question.'
          );
        } else if (errCode === 'no-speech') {
          showVoiceToast('Koi awaaz sunai nahi di. Dubara mic tap karke bolein.');
        } else if (errCode !== 'aborted') {
          showVoiceToast('Voice input unavailable right now. Please type below.');
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
        inputRef.current?.focus();
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      setVoiceToast(null);
      recognition.start();
    } catch {
      stopVoiceInput();
      showVoiceToast('Voice search could not start on this browser.');
    }
  };

  const handleToggleVoice = () => {
    if (isListening) {
      stopVoiceInput();
    } else {
      startVoiceInput();
    }
  };

  const handleScanFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setScanMenuOpen(false);
    if (!file || isSending) return;

    setErrorText(null);
    setIsProcessingScan(true);
    try {
      const [compressed, qrCodes] = await Promise.all([
        compressScanImageInMemory(file),
        detectQrOrBarcodesLocally(file),
      ]);

      setPendingScan({
        base64: compressed.base64,
        mimeType: compressed.mimeType,
        previewThumbnailDataUrl: compressed.previewThumbnailDataUrl,
        decodedQrCodes: qrCodes,
        width: compressed.width,
        height: compressed.height,
      });
      setSuggestionsDismissed(true);
      inputRef.current?.focus();
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Photo process karne mein samasya aayi. Kripya dubara chunein.'
      );
    } finally {
      setIsProcessingScan(false);
    }
  };

  const handleCopyQrText = async (qrKey: string, qrValue: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(qrValue);
        setCopiedQrKey(qrKey);
        window.setTimeout(() => {
          setCopiedQrKey((prev) => (prev === qrKey ? null : prev));
        }, 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSendPrompt = async (overrideText?: string) => {
    const typedText = (overrideText ?? inputText).trim();
    const attachedScan = overrideText ? null : pendingScan;
    if ((!typedText && !attachedScan) || isSending || isProcessingScan) return;

    const effectivePrompt =
      typedText ||
      (attachedScan?.decodedQrCodes && attachedScan.decodedQrCodes.length > 0
        ? 'Is photo aur QR / barcode ko padhkar aasaan Hinglish mein samjhayein aur batayein kya yeh surakshit hai.'
        : mode === 'deen'
          ? 'Is photo / Islamic kitab / ayat ko padhkar aasaan Hinglish mein samjhayein.'
          : 'Is photo / notice / text ko padhkar aasaan Hinglish mein samjhayein.');

    stopVoiceInput();
    const currentMode = mode;
    setErrorText(null);
    setConfirmClear(false);
    setSuggestionsDismissed(true);
    setScanMenuOpen(false);
    setHighlightedIndex(-1);
    if (!overrideText) {
      setInputText('');
      setPendingScan(null);
    }

    const userMsg: AiChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      content: effectivePrompt,
      createdAt: Date.now(),
      mode: currentMode,
      ...(attachedScan
        ? {
            scanPreviewDataUrl: attachedScan.previewThumbnailDataUrl,
            decodedQrCodes:
              attachedScan.decodedQrCodes.length > 0
                ? attachedScan.decodedQrCodes
                : undefined,
          }
        : {}),
    };

    const prevStore = readAiAssistantHistory();
    const withUserStore = writeAiAssistantHistory({
      ...prevStore,
      [currentMode]: [...prevStore[currentMode], userMsg],
    });
    setHistoryStore(withUserStore);
    setIsSending(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const contextSnippets =
        currentMode === 'deen'
          ? await gatherDeenContextSnippets(effectivePrompt)
          : [];

      const result = await sendAiAssistantMessage({
        mode: currentMode,
        message: effectivePrompt,
        history: withUserStore[currentMode].slice(0, -1),
        contextSnippets,
        ...(attachedScan
          ? {
              imageBase64: attachedScan.base64,
              imageMimeType: attachedScan.mimeType,
              decodedQrTexts: attachedScan.decodedQrCodes,
            }
          : {}),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const isMedicalDetected =
        currentMode === 'general' &&
        !result.quotaFallback &&
        (attachedScan
          ? isMedicalUserPrompt(effectivePrompt) ||
            isMedicalGeneralAiContent(result.reply)
          : isMedicalUserPrompt(effectivePrompt));

      const assistantMsg: AiChatMessage = {
        id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        content: result.reply,
        createdAt: Date.now(),
        mode: currentMode,
        sources:
          currentMode === 'deen' && contextSnippets.length > 0
            ? contextSnippets.slice(0, 6)
            : undefined,
        model: result.model,
        quotaFallback: result.quotaFallback,
        isScanResult: Boolean(attachedScan),
        isMedicalResult: isMedicalDetected,
      };

      const latest = readAiAssistantHistory();
      const updated = writeAiAssistantHistory({
        ...latest,
        [currentMode]: [...latest[currentMode], assistantMsg],
      });
      setHistoryStore(updated);
    } catch (err) {
      if (controller.signal.aborted) return;
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Jawab bhejne mein samasya aayi. Kripya dubara koshish karein.'
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsSending(false);
    }
  };

  const handleSelectSuggestionFill = (suggestion: AiSmartSuggestion) => {
    setInputText(suggestion.text);
    setSuggestionsDismissed(true);
    setHighlightedIndex(-1);
    inputRef.current?.focus();
  };

  const handleCopyReply = async (messageId: string, textToCopy: string) => {
    const clean = textToCopy.trim();
    if (!clean) return;
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const temp = document.createElement('textarea');
        temp.value = clean;
        temp.setAttribute('readonly', 'true');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(temp);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedMessageId(messageId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === messageId ? null : prev));
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleToggleHindiTranslation = async (msg: AiChatMessage) => {
    if (msg.role !== 'assistant') return;
    setErrorText(null);

    if (msg.hindiContent) {
      const updated = updateAiAssistantMessageHindi({
        mode: msg.mode,
        messageId: msg.id,
        showHindi: !msg.showHindi,
      });
      setHistoryStore(updated);
      return;
    }

    if (translatingMessageIds[msg.id]) return;
    setTranslatingMessageIds((prev) => ({ ...prev, [msg.id]: true }));

    try {
      const translated = await translateAiReplyToHindiDevanagari({
        text: msg.content,
      });
      const updated = updateAiAssistantMessageHindi({
        mode: msg.mode,
        messageId: msg.id,
        hindiContent: translated,
        showHindi: true,
      });
      setHistoryStore(updated);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Hindi translation abhi nahi ho saka. Kripya dubara koshish karein.'
      );
    } finally {
      setTranslatingMessageIds((prev) => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSuggestions) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev < suggestions.length - 1 ? prev + 1 : 0
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : suggestions.length - 1
        );
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggestionsDismissed(true);
        setHighlightedIndex(-1);
        return;
      }
      if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        highlightedIndex >= 0 &&
        suggestions[highlightedIndex]
      ) {
        e.preventDefault();
        void handleSendPrompt(suggestions[highlightedIndex].text);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendPrompt();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F2419]/60 backdrop-blur-xs flex items-end sm:items-center justify-center pt-safe-header sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Dual-Mode AI Assistant"
    >
      <div className="w-full h-[94dvh] sm:h-[88dvh] sm:max-w-2xl bg-[#F4F7F4] sm:rounded-3xl rounded-t-3xl shadow-2xl border border-[#DCE6DF] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white border-b border-[#E2EBE4] px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#15803D]/10 border border-[#15803D]/20 text-[#15803D] flex items-center justify-center shrink-0">
              {mode === 'deen' ? (
                <BookOpen className="w-5 h-5" />
              ) : (
                <Sparkles className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-[#0F2419] truncate">
                {mode === 'deen' ? 'Deen Ilm Assistant' : 'General AI Helper'}
              </h2>
              <p className="text-[11px] text-[#4A6355] truncate">
                {mode === 'deen'
                  ? 'Al-Quran & Sihah Sittah Grounded · Local Storage Only'
                  : 'Hindi / Hinglish / English · 0 KB Server Storage'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeMessages.length > 0 && (
              <button
                type="button"
                onClick={handleClearActiveMode}
                disabled={isSending}
                title={confirmClear ? 'Tap again to confirm clear' : 'Clear chat'}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  confirmClear
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-[#F4F7F4] border-[#DCE6DF] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmClear ? 'Confirm Clear' : 'Clear'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Assistant"
              className="w-11 h-11 rounded-xl bg-[#F4F7F4] hover:bg-[#E7EFE9] text-[#0F2419] flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Dual-Mode Switcher */}
        <div className="bg-white/80 border-b border-[#E2EBE4] px-4 py-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EBF1EC]">
            <button
              type="button"
              onClick={() => handleModeSwitch('deen')}
              disabled={isSending}
              className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                mode === 'deen'
                  ? 'bg-[#15803D] text-white shadow-xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Deen Ilm Assistant</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('general')}
              disabled={isSending}
              className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                mode === 'general'
                  ? 'bg-[#15803D] text-white shadow-xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>General AI</span>
            </button>
          </div>

          {mode === 'deen' && (
            <div className="mt-2 rounded-xl bg-emerald-50/90 border border-[#15803D]/20 px-3 py-2 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed text-[#224432] flex-1">
                <span>
                  References are grounded in local Al-Quran &amp; Sihah Sittah
                  cache. For personal fatwas or fiqh rulings, please consult a
                  qualified local <strong>Mufti / Aalim</strong>.
                </span>
                {(onOpenQuran || onOpenHadith) && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {onOpenQuran && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenQuran();
                        }}
                        className="px-2.5 py-1 rounded-md bg-white border border-[#15803D]/25 text-[#15803D] font-semibold hover:bg-[#15803D]/5 whitespace-nowrap"
                      >
                        Open Al-Quran
                      </button>
                    )}
                    {onOpenHadith && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenHadith();
                        }}
                        className="px-2.5 py-1 rounded-md bg-white border border-[#15803D]/25 text-[#15803D] font-semibold hover:bg-[#15803D]/5 whitespace-nowrap"
                      >
                        Open Al-Hadith
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
          {activeMessages.length === 0 ? (
            <div className="py-3 space-y-4">
              <div className="bg-white rounded-2xl border border-[#DCE6DF] p-4 shadow-2xs">
                <div className="flex items-center gap-2 text-[#15803D] font-bold text-sm">
                  {mode === 'deen' ? (
                    <BookOpen className="w-4 h-4" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {mode === 'deen'
                      ? 'Assalamu Alaikum! Deen se judi maloomat poochein'
                      : 'Assalamu Alaikum! Rozmarra ki madad ke liye poochein'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#4A6355] leading-relaxed">
                  {mode === 'deen'
                    ? 'Neeche Google-style search bar mein type karein ya Mic dabakar bolein — yeh aapke phone mein saved Al-Quran aur Sihah Sittah chapters se references check karke jawab deta hai.'
                    : 'Neeche search bar mein Hindi, Hinglish ya English mein type karein ya Mic se bolein. Aapki chat sirf aapke device par save hoti hai.'}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-[#4A6355] px-1">
                  Quick Starters
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isSending}
                      onClick={() => void handleSendPrompt(prompt)}
                      className="min-h-[44px] text-left p-3 rounded-xl bg-white border border-[#DCE6DF] hover:border-[#15803D]/50 hover:bg-emerald-50/40 text-xs text-[#0F2419] font-medium leading-snug transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            activeMessages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user';
              const isShowingHindi = Boolean(
                !isUser && msg.showHindi && msg.hindiContent
              );
              const displayedReply = isShowingHindi
                ? msg.hindiContent!
                : msg.content;
              const isCopied = copiedMessageId === msg.id;
              const isTranslating = Boolean(translatingMessageIds[msg.id]);
              let prevUserMsg: AiChatMessage | undefined;
              if (!isUser) {
                for (let i = msgIdx - 1; i >= 0; i -= 1) {
                  if (activeMessages[i].role === 'user') {
                    prevUserMsg = activeMessages[i];
                    break;
                  }
                }
              }
              const showMedicalDoctorBanner =
                !isUser &&
                msg.mode === 'general' &&
                !msg.quotaFallback &&
                (msg.isScanResult
                  ? Boolean(msg.isMedicalResult) &&
                    (prevUserMsg
                      ? isMedicalUserPrompt(prevUserMsg.content) ||
                        isMedicalGeneralAiContent(msg.content)
                      : isMedicalGeneralAiContent(msg.content))
                  : prevUserMsg
                    ? isMedicalUserPrompt(prevUserMsg.content)
                    : Boolean(msg.isMedicalResult));
              const isLatestAssistantMsg =
                !isUser &&
                activeMessages[activeMessages.length - 1]?.id === msg.id;
              const showFollowUpChips =
                !isUser &&
                !isSending &&
                !msg.quotaFallback &&
                ((msg.isScanResult && msg.id === latestScanAssistantMessageId) ||
                  (showMedicalDoctorBanner && isLatestAssistantMsg));
              const followUpOptions = showMedicalDoctorBanner
                ? MEDICAL_SCAN_FOLLOW_UP_OPTIONS
                : SCAN_FOLLOW_UP_OPTIONS;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isUser ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-2xs ${
                      isUser
                        ? 'bg-[#15803D] text-white rounded-br-md'
                        : 'bg-white text-[#0F2419] border border-[#DCE6DF] rounded-bl-md'
                    }`}
                  >
                    {isUser ? (
                      <div className="space-y-2">
                        {msg.scanPreviewDataUrl && (
                          <div className="rounded-xl overflow-hidden border border-white/25 bg-black/10 max-w-[210px]">
                            <img
                              src={msg.scanPreviewDataUrl}
                              alt="Scanned preview"
                              className="w-full max-h-40 object-cover block"
                            />
                          </div>
                        )}
                        {msg.decodedQrCodes && msg.decodedQrCodes.length > 0 && (
                          <div className="rounded-xl bg-[#0F2419]/35 border border-white/20 p-2 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>QR / Barcode Decoded (Safe Preview)</span>
                            </div>
                            {msg.decodedQrCodes.map((qrVal, qrIdx) => {
                              const safety = classifyQrPayloadSafety(qrVal);
                              const qrKey = `${msg.id}-qr-${qrIdx}`;
                              const isQrCopied = copiedQrKey === qrKey;
                              return (
                                <div
                                  key={qrKey}
                                  className="rounded-lg bg-white text-[#0F2419] p-2 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                        safety.tone === 'red'
                                          ? 'bg-red-100 text-red-700'
                                          : safety.tone === 'amber'
                                            ? 'bg-amber-100 text-amber-800'
                                            : safety.tone === 'emerald'
                                              ? 'bg-emerald-100 text-[#15803D]'
                                              : 'bg-[#EBF1EC] text-[#355242]'
                                      }`}
                                    >
                                      {safety.badge}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyQrText(qrKey, qrVal)}
                                      className="text-[10px] font-semibold text-[#15803D] hover:underline flex items-center gap-1"
                                    >
                                      {isQrCopied ? 'Copied ✓' : 'Copy'}
                                    </button>
                                  </div>
                                  <p className="text-[11px] font-mono break-all select-all text-[#0F2419]">
                                    {qrVal}
                                  </p>
                                  <p className="text-[10px] text-[#4A6355]">
                                    {safety.detail}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words">
                          {msg.content}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1 break-words">
                        {displayedReply
                          .split('\n')
                          .map((line, idx) => renderFormattedLine(line, idx))}
                      </div>
                    )}

                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-[#E6EEE8]">
                        <p className="text-[11px] font-semibold text-[#4A6355] mb-1">
                          Local Cache Sources Checked
                        </p>
                        <p className="text-[11px] text-[#1F4A33] leading-relaxed">
                          {msg.sources
                            .map(
                              (src) =>
                                `${src.sourceType.toUpperCase()} · ${src.reference}`
                            )
                            .join('  /  ')}
                        </p>
                      </div>
                    )}

                    {showMedicalDoctorBanner && (
                      <div className="mt-2.5 rounded-xl bg-emerald-50/95 border border-[#15803D]/25 px-3 py-2.5 text-[11px] leading-relaxed text-[#1B432E]">
                        💚 <strong>Ghabrane ki koi baat nahi:</strong> Yeh jaankari
                        sirf aapki samajh ke liye hai. Doctor ke paas har pareshani
                        ka sahi ilaaj hota hai—isliye apni report/dawai apne Doctor
                        ko zaroor dikhayein aur unki salah se hi koi dawai lein.
                      </div>
                    )}

                    {!isUser && (
                      <div className="mt-2.5 pt-2 border-t border-[#EDF3EE] flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyReply(msg.id, displayedReply)
                          }
                          aria-label="Copy reply"
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                            isCopied
                              ? 'bg-emerald-50 border-[#15803D]/35 text-[#15803D]'
                              : 'bg-[#F4F7F4] border-[#DCE6DF] text-[#4A6355] hover:text-[#0F2419] hover:border-[#B9CEC0]'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied ✓</span>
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
                          onClick={() => void handleToggleHindiTranslation(msg)}
                          disabled={isTranslating}
                          aria-label={
                            isShowingHindi
                              ? 'Show original reply'
                              : 'Translate reply to Hindi Devanagari'
                          }
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 ${
                            isShowingHindi
                              ? 'bg-emerald-50 border-[#15803D]/35 text-[#15803D]'
                              : 'bg-[#F4F7F4] border-[#DCE6DF] text-[#4A6355] hover:text-[#0F2419] hover:border-[#B9CEC0]'
                          }`}
                        >
                          {isTranslating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                              <span>Translating...</span>
                            </>
                          ) : (
                            <>
                              <Languages className="w-3.5 h-3.5" />
                              <span>
                                {isShowingHindi
                                  ? 'Show Original'
                                  : 'हिंदी में पढ़ें'}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {showFollowUpChips && (
                        <div className="mt-2.5 pt-2.5 border-t border-[#E6EEE8] space-y-2">
                          <p className="text-[11px] font-bold text-[#1F4A33]">
                            Iske baare mein aap aur kya jaanna chahte hain?
                          </p>
                          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1.5">
                            {followUpOptions.map((followUpText) => (
                              <button
                                key={followUpText}
                                type="button"
                                onClick={() => void handleSendPrompt(followUpText)}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F4F7F4] hover:bg-emerald-50 border border-[#DCE6DF] hover:border-[#15803D]/45 text-left text-[11px] font-semibold text-[#0F2419] transition-colors"
                              >
                                {followUpText}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                </div>
              );
            })
          )}

          {isSending && (
            <div className="flex items-start">
              <div className="bg-white border border-[#DCE6DF] rounded-2xl rounded-bl-md px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#4A6355]">
                <Loader2 className="w-4 h-4 animate-spin text-[#15803D]" />
                <span>
                  {mode === 'deen'
                    ? 'Checking Quran & Sihah Sittah references...'
                    : 'Thinking...'}
                </span>
              </div>
            </div>
          )}

          {errorText && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
              {errorText}
            </div>
          )}

          <div ref={scrollAnchorRef} />
        </div>

        {/* Google-Style Smart Search Bar + Floating Auto-Suggest + Camera Lens + Voice Mic */}
        <div
          ref={composerAreaRef}
          className="relative w-full max-w-full min-w-0 bg-white border-t border-[#E2EBE4] px-2.5 py-2.5 sm:p-3 shrink-0"
        >
          {/* Hidden zero-storage camera & gallery file inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleScanFileSelected}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleScanFileSelected}
          />

          {/* Camera / Gallery Lens Menu Popover */}
          {scanMenuOpen && (
            <div
              role="menu"
              aria-label="Smart Camera and Gallery Scanner"
              className="absolute bottom-full right-2.5 sm:right-3 mb-2 w-64 bg-white rounded-2xl border border-[#D4E2D8] shadow-xl overflow-hidden z-30"
            >
              <div className="px-3.5 py-2 border-b border-[#EDF3EE] flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#1F4A33]">
                  Smart Lens Scanner
                </span>
                <span className="text-[10px] font-semibold text-[#4A6355]">
                  0 KB Cloud Storage
                </span>
              </div>
              <div className="p-1.5 space-y-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => cameraInputRef.current?.click()}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center gap-2.5 hover:bg-emerald-50 text-[#0F2419] transition-colors"
                >
                  <span className="w-8 h-8 rounded-lg bg-[#15803D]/10 text-[#15803D] flex items-center justify-center shrink-0">
                    <Camera className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      Take Live Photo (Camera)
                    </span>
                    <span className="block text-[10px] text-[#4A6355]">
                      Book, Quran, Notice ya QR scan karein
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => galleryInputRef.current?.click()}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center gap-2.5 hover:bg-emerald-50 text-[#0F2419] transition-colors"
                >
                  <span className="w-8 h-8 rounded-lg bg-[#15803D]/10 text-[#15803D] flex items-center justify-center shrink-0">
                    <ImagePlus className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      Pick from Gallery
                    </span>
                    <span className="block text-[10px] text-[#4A6355]">
                      Saved photo ya screenshot padhwayein
                    </span>
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Floating Google-Style Live Auto-Suggest Dropdown */}
          {showSuggestions && !scanMenuOpen && (
            <div
              role="listbox"
              aria-label="Smart Search Suggestions"
              className="absolute bottom-full left-2.5 right-2.5 sm:left-3 sm:right-3 mb-2 bg-white rounded-2xl border border-[#D4E2D8] shadow-xl overflow-hidden z-20 max-h-64 overflow-y-auto"
            >
              <div className="px-3.5 py-2 border-b border-[#EDF3EE] flex items-center justify-between text-[11px] text-[#4A6355]">
                <span>
                  {mode === 'deen'
                    ? 'Deen Ilm & Al-Quran Suggestions'
                    : 'Smart Suggestions'}
                </span>
                <span>Tap text to edit or arrow to send</span>
              </div>
              <div className="divide-y divide-[#F0F5F1]">
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <div
                      key={item.id}
                      role="option"
                      aria-selected={isHighlighted}
                      className={`flex items-center gap-1 pr-1.5 transition-colors ${
                        isHighlighted
                          ? 'bg-emerald-50/90'
                          : 'hover:bg-[#F5F9F6]'
                      }`}
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectSuggestionFill(item)}
                        className="flex-1 min-h-[46px] px-3.5 py-2 text-left flex items-center gap-2.5 min-w-0"
                      >
                        <span className="text-[#4A6355] shrink-0">
                          {item.kind === 'recent' ? (
                            <Clock className="w-4 h-4" />
                          ) : item.kind === 'quran' ? (
                            <BookOpen className="w-4 h-4 text-[#15803D]" />
                          ) : (
                            <Search className="w-4 h-4" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-[#0F2419] truncate">
                            {item.text}
                          </span>
                          <span className="block text-[11px] text-[#4A6355] truncate">
                            {item.subtitle}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void handleSendPrompt(item.text)}
                        aria-label={`Send suggestion: ${item.text}`}
                        title="Send now"
                        className="min-h-[44px] min-w-[44px] rounded-xl text-[#15803D] hover:bg-[#15803D]/10 flex items-center justify-center shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Processing indicator when compressing image / scanning local QR */}
          {isProcessingScan && (
            <div className="mb-2 rounded-xl bg-emerald-50 border border-[#15803D]/25 px-3 py-2 flex items-center gap-2 text-xs text-[#1F4A33]">
              <Loader2 className="w-4 h-4 animate-spin text-[#15803D] shrink-0" />
              <span>Preparing zero-storage scan &amp; checking QR code...</span>
            </div>
          )}

          {/* Pending In-Memory Scan Preview Strip */}
          {pendingScan && !isProcessingScan && (
            <div className="mb-2 rounded-2xl bg-[#F4F7F4] border border-[#CFE0D4] p-2.5 space-y-2">
              <div className="flex items-center gap-2.5">
                <img
                  src={pendingScan.previewThumbnailDataUrl}
                  alt="Ready to scan preview"
                  className="w-12 h-12 rounded-xl object-cover border border-[#DCE6DF] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#0F2419] truncate">
                    Scan Ready ({pendingScan.width}×{pendingScan.height})
                  </p>
                  <p className="text-[11px] text-[#4A6355] truncate">
                    In-memory only · Sawal likhein ya &quot;Scan &amp; Read&quot; dabayein
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSendPrompt()}
                  disabled={isSending}
                  className="min-h-[36px] px-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  Scan &amp; Read
                </button>
                <button
                  type="button"
                  onClick={() => setPendingScan(null)}
                  aria-label="Remove scanned image"
                  className="w-9 h-9 rounded-xl bg-white border border-[#DCE6DF] text-[#4A6355] hover:text-[#0F2419] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {pendingScan.decodedQrCodes.length > 0 && (
                <div className="space-y-1">
                  {pendingScan.decodedQrCodes.map((qrVal, idx) => {
                    const safety = classifyQrPayloadSafety(qrVal);
                    return (
                      <div
                        key={`pending-qr-${idx}`}
                        className="rounded-xl bg-white border border-[#DCE6DF] px-2.5 py-1.5 flex items-start gap-2"
                      >
                        {safety.tone === 'red' ? (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        ) : (
                          <QrCode className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold text-[#1F4A33]">
                              {safety.badge}
                            </span>
                            <span className="text-[10px] text-[#4A6355]">
                              · {safety.detail}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-[#0F2419] break-all select-all">
                            {qrVal}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Voice Listening Status or Fallback Toast */}
          {isListening && (
            <div className="mb-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 motion-safe:animate-pulse shrink-0" />
                <span className="text-xs font-medium text-red-800 truncate">
                  Listening ({speechLang === 'hi-IN' ? 'Hindi / Hinglish' : 'English'})… Speak your question
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const nextLang = speechLang === 'hi-IN' ? 'en-IN' : 'hi-IN';
                    setSpeechLang(nextLang);
                    startVoiceInput(nextLang);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-100/50 whitespace-nowrap"
                >
                  {speechLang === 'hi-IN' ? 'Switch to EN' : 'Switch to HI'}
                </button>
                <button
                  type="button"
                  onClick={stopVoiceInput}
                  className="min-h-[32px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 whitespace-nowrap"
                >
                  Stop
                </button>
              </div>
            </div>
          )}

          {voiceToast && !isListening && (
            <div className="mb-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-center justify-between gap-2 min-w-0">
              <span className="min-w-0 break-words">{voiceToast}</span>
              <button
                type="button"
                onClick={() => setVoiceToast(null)}
                aria-label="Dismiss voice notice"
                className="text-amber-800 hover:text-amber-950 p-1 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Google-Style Smart Input Bar */}
          <div className="flex items-end gap-1.5 sm:gap-2 w-full max-w-full min-w-0 overflow-hidden">
            <div
              className={`flex-1 min-w-0 max-w-full overflow-hidden flex items-center gap-1 rounded-[22px] border bg-[#F4F7F4] px-2.5 sm:px-3 py-1 transition-all ${
                isListening
                  ? 'border-red-400 bg-white ring-2 ring-red-500/15'
                  : inputFocused
                    ? 'border-[#15803D] bg-white ring-2 ring-[#15803D]/15 shadow-xs'
                    : 'border-[#DCE6DF]'
              }`}
            >
              <Search className="w-4 h-4 text-[#4A6355] shrink-0" />
              <textarea
                ref={inputRef}
                rows={1}
                value={inputText}
                onFocus={() => {
                  setInputFocused(true);
                  setSuggestionsDismissed(false);
                }}
                onChange={(e) => {
                  setInputText(e.target.value);
                  setInputFocused(true);
                  setSuggestionsDismissed(false);
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  pendingScan
                    ? 'Photo ke baare mein sawal poochein (optional)...'
                    : mode === 'deen'
                      ? 'Search Quran, Hadith, Namaz, Dua...'
                      : 'Ask anything in Hindi, Hinglish, or English...'
                }
                maxLength={1200}
                aria-autocomplete="list"
                aria-expanded={showSuggestions}
                className="flex-1 min-w-0 w-0 resize-none bg-transparent py-2 text-sm text-[#0F2419] placeholder:text-[#6B8275] focus:outline-none max-h-28 leading-snug break-words overflow-y-auto"
              />

              {inputText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText('');
                    setHighlightedIndex(-1);
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search input"
                  title="Clear input"
                  className="min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] -my-0.5 rounded-full text-[#4A6355] hover:text-[#0F2419] hover:bg-[#E7EFE9] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSuggestionsDismissed(true);
                  setScanMenuOpen((prev) => !prev);
                }}
                disabled={isSending || isProcessingScan}
                aria-label="Scan photo or QR code with Camera or Gallery"
                aria-expanded={scanMenuOpen}
                title="Smart Camera & Gallery Scanner (Lens)"
                className={`min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] -my-0.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  scanMenuOpen || pendingScan
                    ? 'bg-[#15803D] text-white'
                    : 'text-[#15803D] hover:bg-[#15803D]/10'
                }`}
              >
                <Camera className="w-4 h-4" />
              </button>

              {speechSupported && (
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  disabled={isSending}
                  aria-label={
                    isListening ? 'Stop voice search' : 'Start voice search'
                  }
                  title={
                    isListening
                      ? 'Stop voice input'
                      : 'Voice search (Hindi / English)'
                  }
                  className={`min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] -my-0.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isListening
                      ? 'bg-red-600 text-white motion-safe:animate-pulse'
                      : 'text-[#15803D] hover:bg-[#15803D]/10'
                  }`}
                >
                  {isListening ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleSendPrompt()}
              disabled={
                isSending ||
                isProcessingScan ||
                (!inputText.trim() && !pendingScan)
              }
              aria-label="Send message to AI Assistant"
              className="min-h-[44px] min-w-[44px] sm:min-h-[46px] sm:min-w-[46px] sm:px-3.5 rounded-2xl bg-[#15803D] hover:bg-[#14532D] disabled:opacity-45 disabled:cursor-not-allowed text-white flex items-center justify-center shrink-0 transition-colors"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
