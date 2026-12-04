import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  Copy,
  Loader2,
  Square,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import {
  getSavedCallRingtoneId,
  getSavedCallRingVolume,
  previewCallRingtone,
  stopCallRingtonePreview,
  unlockCallRingtoneAudio,
} from '../lib/callRingtoneService';
import { showNativeAndroidTestNotification } from '../lib/capacitorBridge';
import { formatBytesCompact } from '../lib/mediaOptimization';
import { runPushDiagnostics } from '../lib/pushNotifications';
import { listOfflineAudioSurahs } from '../lib/quranService';

interface AudioCallDiagnosticsCardProps {
  userId?: string | null;
}

type LogLevel = 'INFO' | 'PASS' | 'WARN' | 'FAIL';

interface DiagnosticLogEntry {
  id: number;
  time: string;
  level: LogLevel;
  message: string;
}

interface DeviceSummaryInfo {
  platform: string;
  browser: string;
  brandModel: string;
  standaloneMode: string;
  userAgent: string;
}

function getTimeStamp(): string {
  try {
    return new Date().toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

function readDeviceSummary(): DeviceSummaryInfo {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      platform: 'unknown',
      browser: 'unknown',
      brandModel: 'unknown',
      standaloneMode: 'No',
      userAgent: 'SSR',
    };
  }

  const ua = navigator.userAgent || 'Unknown UA';
  const navWithUad = navigator as Navigator & {
    userAgentData?: {
      platform?: string;
      mobile?: boolean;
      brands?: Array<{ brand: string; version: string }>;
    };
  };

  let browser = 'Unknown Browser';
  if (/EdgA?\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS\//i.test(ua)) browser = 'Chrome (iOS)';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const platform =
    navWithUad.userAgentData?.platform ||
    navigator.platform ||
    (/android/i.test(ua) ? 'Android' : /iphone|ipad|ipod/i.test(ua) ? 'iOS' : 'Web');

  let brandModel = platform;
  const androidModelMatch = ua.match(/Android\s+[^;)]*;\s*([^;)]+)\s*(?:Build\/|\))/i);
  if (androidModelMatch?.[1]) {
    brandModel = `${platform} (${androidModelMatch[1].trim()})`;
  } else if (/iPhone/i.test(ua)) {
    brandModel = 'Apple iPhone';
  } else if (/iPad/i.test(ua)) {
    brandModel = 'Apple iPad';
  } else if (navWithUad.userAgentData?.brands?.length) {
    const primaryBrand = navWithUad.userAgentData.brands.find(
      (b) => !/not.?a.?brand/i.test(b.brand)
    );
    if (primaryBrand) {
      brandModel = `${platform} · ${primaryBrand.brand} v${primaryBrand.version}`;
    }
  }

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  return {
    platform,
    browser,
    brandModel,
    standaloneMode: isStandalone ? 'Yes (Installed PWA)' : 'No (Browser Tab)',
    userAgent: ua,
  };
}

function createVerificationToneWavBlobUrl(durationSec = 2): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  try {
    const sampleRate = 16000;
    const numSamples = Math.max(1, Math.round(sampleRate * durationSec));
    const dataByteLength = numSamples * 2;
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
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);

    const notes: Array<[number, number, number]> = [
      [523.25, 0.02, 0.45],
      [659.25, 0.48, 0.45],
      [783.99, 0.96, 0.9],
    ];

    for (let i = 0; i < numSamples; i += 1) {
      const t = i / sampleRate;
      let sample = 0;
      for (const [freq, startSec, durSec] of notes) {
        if (t >= startSec && t < startSec + durSec) {
          const lt = t - startSec;
          const env =
            Math.min(1, lt / 0.02) * Math.exp((-3.2 * lt) / durSec);
          sample += Math.sin(2 * Math.PI * freq * lt) * env * 0.25;
        }
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function createRingtoneFallbackTestDataUrl(durationSec = 1.5): string | null {
  if (typeof window === 'undefined' || typeof btoa !== 'function') {
    return null;
  }
  try {
    const sampleRate = 16000;
    const numSamples = Math.max(1, Math.round(sampleRate * durationSec));
    const dataByteLength = numSamples * 2;
    const bytes = new Uint8Array(44 + dataByteLength);
    const view = new DataView(bytes.buffer);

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
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);

    const notes: Array<[number, number, number]> = [
      [659.25, 0.0, 0.24],
      [783.99, 0.16, 0.24],
      [987.77, 0.32, 0.26],
      [1318.51, 0.5, 0.45],
    ];

    for (let i = 0; i < numSamples; i += 1) {
      const t = i / sampleRate;
      let sample = 0;
      for (const [freq, startSec, durSec] of notes) {
        if (t >= startSec && t < startSec + durSec) {
          const lt = t - startSec;
          const env =
            Math.min(1, lt / 0.008) * Math.exp((-4.5 * lt) / durSec);
          sample +=
            (Math.sin(2 * Math.PI * freq * lt) +
              0.3 * Math.sin(2 * Math.PI * freq * 2 * lt)) *
            env *
            0.35;
        }
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }

    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return `data:audio/wav;base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

function formatErrorDetails(err: unknown): string {
  if (err instanceof Error) {
    const stackPreview = err.stack
      ? ` | ${err.stack.split('\n').slice(0, 2).join(' -> ').trim()}`
      : '';
    return `${err.name}: ${err.message}${stackPreview}`;
  }
  return String(err);
}

export const AudioCallDiagnosticsCard: React.FC<
  AudioCallDiagnosticsCardProps
> = ({ userId = null }) => {
  const deviceInfo = useMemo(() => readDeviceSummary(), []);
  const [logs, setLogs] = useState<DiagnosticLogEntry[]>([]);
  const [runningAudioTest, setRunningAudioTest] = useState(false);
  const [runningCallTest, setRunningCallTest] = useState(false);
  const [ringtonePlaying, setRingtonePlaying] = useState(false);
  const [copied, setCopied] = useState(false);

  const logIdRef = useRef(1);
  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const audioToneTimerRef = useRef<number | null>(null);
  const audioTestCtxRef = useRef<AudioContext | null>(null);
  const htmlTestAudioRef = useRef<HTMLAudioElement | null>(null);
  const htmlTestObjectUrlRef = useRef<string | null>(null);
  const callFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const callStageTimerRef = useRef<number | null>(null);
  const callStopTimerRef = useRef<number | null>(null);
  const callTestCancelledRef = useRef(false);

  const appendLog = useCallback((level: LogLevel, message: string) => {
    const entry: DiagnosticLogEntry = {
      id: logIdRef.current++,
      time: getTimeStamp(),
      level,
      message,
    };
    setLogs((prev) => [...prev.slice(-79), entry]);
  }, []);

  // Scroll log box smoothly when new entries arrive
  useEffect(() => {
    if (!logBoxRef.current) return;
    logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
  }, [logs]);

  // Capture console warnings & errors from audio/call/push services while card is open
  useEffect(() => {
    if (typeof console === 'undefined') return;
    const origWarn = console.warn;
    const origError = console.error;
    const serviceKeywords =
      /audio|tts|speech|quran|qasas|media|ringtone|call|push|fcm|firebase|service\s*worker|notification|webrtc|indexeddb/i;

    const formatConsoleArgs = (args: unknown[]) =>
      args
        .map((arg) => {
          if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
          if (typeof arg === 'string') return arg;
          try {
            return JSON.stringify(arg);
          } catch {
            return String(arg);
          }
        })
        .join(' ')
        .slice(0, 260);

    console.warn = (...args: unknown[]) => {
      origWarn.apply(console, args);
      const text = formatConsoleArgs(args);
      if (serviceKeywords.test(text)) {
        appendLog('WARN', `console.warn: ${text}`);
      }
    };

    console.error = (...args: unknown[]) => {
      origError.apply(console, args);
      const text = formatConsoleArgs(args);
      if (serviceKeywords.test(text)) {
        appendLog('FAIL', `console.error: ${text}`);
      }
    };

    return () => {
      console.warn = origWarn;
      console.error = origError;
    };
  }, [appendLog]);

  const stopAudioTestMedia = useCallback(() => {
    if (audioToneTimerRef.current !== null) {
      window.clearTimeout(audioToneTimerRef.current);
      audioToneTimerRef.current = null;
    }
    if (htmlTestAudioRef.current) {
      try {
        htmlTestAudioRef.current.pause();
        htmlTestAudioRef.current.removeAttribute('src');
      } catch {
        // ignore cleanup error
      }
      htmlTestAudioRef.current = null;
    }
    if (htmlTestObjectUrlRef.current) {
      URL.revokeObjectURL(htmlTestObjectUrlRef.current);
      htmlTestObjectUrlRef.current = null;
    }
    if (audioTestCtxRef.current) {
      try {
        void audioTestCtxRef.current.close().catch(() => undefined);
      } catch {
        // ignore close error
      }
      audioTestCtxRef.current = null;
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
      } catch {
        // ignore cleanup error
      }
    }
  }, []);

  const stopCallRingtoneTest = useCallback(
    (logStop = true) => {
      callTestCancelledRef.current = true;
      if (callStageTimerRef.current !== null) {
        window.clearTimeout(callStageTimerRef.current);
        callStageTimerRef.current = null;
      }
      if (callStopTimerRef.current !== null) {
        window.clearTimeout(callStopTimerRef.current);
        callStopTimerRef.current = null;
      }
      stopCallRingtonePreview();
      if (callFallbackAudioRef.current) {
        try {
          callFallbackAudioRef.current.loop = false;
          callFallbackAudioRef.current.pause();
          callFallbackAudioRef.current.currentTime = 0;
        } catch {
          // ignore cleanup error
        }
        callFallbackAudioRef.current = null;
      }
      if (typeof navigator !== 'undefined') {
        try {
          navigator.vibrate?.(0);
        } catch {
          // ignore vibrate cancel error
        }
      }
      setRingtonePlaying(false);
      setRunningCallTest(false);
      if (logStop) {
        appendLog('INFO', 'Ringtone & wake-up audio test stopped.');
      }
    },
    [appendLog]
  );

  // Clean up any active test audio on unmount
  useEffect(() => {
    return () => {
      stopAudioTestMedia();
      callTestCancelledRef.current = true;
      if (callStageTimerRef.current !== null) {
        window.clearTimeout(callStageTimerRef.current);
      }
      if (callStopTimerRef.current !== null) {
        window.clearTimeout(callStopTimerRef.current);
      }
      stopCallRingtonePreview();
      if (callFallbackAudioRef.current) {
        try {
          callFallbackAudioRef.current.pause();
        } catch {
          // ignore
        }
      }
    };
  }, [stopAudioTestMedia]);

  const handleRunQuranAudioTest = async () => {
    if (runningAudioTest) return;
    stopCallRingtoneTest(false);
    stopAudioTestMedia();
    setRunningAudioTest(true);
    appendLog('INFO', '--- Test 1: Quran & Background Audio ---');

    try {
      // 1. AudioContext check + 2-second test verification tone
      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = win.AudioContext || win.webkitAudioContext;
      if (!AudioCtx) {
        appendLog('FAIL', 'AudioContext: Not supported in this browser.');
      } else {
        try {
          const ctx = new AudioCtx();
          audioTestCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(523.25, now);
          osc.frequency.setValueAtTime(659.25, now + 0.65);
          osc.frequency.setValueAtTime(783.99, now + 1.3);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(0.12, now + 0.05);
          gain.gain.setValueAtTime(0.12, now + 1.75);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 2.0);

          appendLog(
            ctx.state === 'running' ? 'PASS' : 'WARN',
            `AudioContext: state=${ctx.state}, sampleRate=${ctx.sampleRate}Hz (playing 2s verification tone)`
          );
        } catch (err) {
          appendLog('FAIL', `AudioContext error: ${formatErrorDetails(err)}`);
        }
      }

      // 2. HTML5 <audio> readiness check
      try {
        if (typeof Audio === 'undefined') {
          appendLog('FAIL', 'HTML5 <audio>: Audio constructor unavailable.');
        } else {
          const wavUrl = createVerificationToneWavBlobUrl(2);
          if (!wavUrl) {
            appendLog('FAIL', 'HTML5 <audio>: Unable to allocate WAV test blob.');
          } else {
            htmlTestObjectUrlRef.current = wavUrl;
            const el = new Audio(wavUrl);
            el.preload = 'auto';
            el.volume = 0.05;
            el.setAttribute('playsinline', 'true');
            htmlTestAudioRef.current = el;
            const mp3Support = el.canPlayType('audio/mpeg') || 'no';
            const wavSupport = el.canPlayType('audio/wav') || 'no';
            await el.play();
            appendLog(
              'PASS',
              `HTML5 <audio>: play() OK (mp3=${mp3Support}, wav=${wavSupport})`
            );
          }
        }
      } catch (err) {
        appendLog('FAIL', `HTML5 <audio> blocked/error: ${formatErrorDetails(err)}`);
      }

      // 3. navigator.mediaSession check
      try {
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && navigator.mediaSession) {
          const hasMeta = typeof MediaMetadata !== 'undefined';
          if (hasMeta) {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: 'Audio Verification Tone',
              artist: 'Family Deen Chat Diagnostics',
              album: 'Diagnostic Check',
            });
            navigator.mediaSession.playbackState = 'playing';
          }
          appendLog(
            'PASS',
            `MediaSession: supported (MediaMetadata=${hasMeta ? 'yes' : 'no'})`
          );
        } else {
          appendLog('FAIL', 'MediaSession: navigator.mediaSession unsupported.');
        }
      } catch (err) {
        appendLog('FAIL', `MediaSession error: ${formatErrorDetails(err)}`);
      }

      // 4. speechSynthesis voices availability
      try {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          appendLog('FAIL', 'SpeechSynthesis: window.speechSynthesis unsupported.');
        } else {
          let voices = window.speechSynthesis.getVoices();
          if (voices.length === 0) {
            await new Promise<void>((resolve) => {
              let done = false;
              const finish = () => {
                if (done) return;
                done = true;
                window.speechSynthesis.removeEventListener?.(
                  'voiceschanged',
                  finish
                );
                resolve();
              };
              window.speechSynthesis.addEventListener?.('voiceschanged', finish);
              window.setTimeout(finish, 300);
            });
            voices = window.speechSynthesis.getVoices();
          }
          const hiVoices = voices.filter((v) =>
            v.lang.toLowerCase().startsWith('hi')
          );
          const urVoices = voices.filter((v) =>
            v.lang.toLowerCase().startsWith('ur')
          );
          appendLog(
            voices.length > 0 ? 'PASS' : 'WARN',
            `SpeechSynthesis: totalVoices=${voices.length}, Hindi(hi)=${hiVoices.length}${
              hiVoices[0] ? ` (${hiVoices[0].name})` : ''
            }, Urdu(ur)=${urVoices.length}`
          );
        }
      } catch (err) {
        appendLog('FAIL', `SpeechSynthesis error: ${formatErrorDetails(err)}`);
      }

      // 5. IndexedDB Quran audio cache check
      try {
        if (typeof indexedDB === 'undefined') {
          appendLog('FAIL', 'IndexedDB: indexedDB unavailable in this context.');
        } else {
          const cachedSurahs = await listOfflineAudioSurahs();
          const totalBytes = cachedSurahs.reduce(
            (sum, item) => sum + (item.totalBytes || 0),
            0
          );
          const totalAyahs = cachedSurahs.reduce(
            (sum, item) => sum + (item.ayahCount || 0),
            0
          );
          appendLog(
            'PASS',
            `IndexedDB Audio Cache: ready (${cachedSurahs.length} Surahs cached, ${totalAyahs} ayahs, ${formatBytesCompact(totalBytes)})`
          );
        }
      } catch (err) {
        appendLog('FAIL', `IndexedDB error: ${formatErrorDetails(err)}`);
      }

      // Let the 2-second test verification tone complete, then clean up
      await new Promise<void>((resolve) => {
        audioToneTimerRef.current = window.setTimeout(() => {
          stopAudioTestMedia();
          resolve();
        }, 2000);
      });
      appendLog('PASS', 'Test 1 completed (2s verification tone finished).');
    } catch (err) {
      appendLog('FAIL', `Test 1 unexpected error: ${formatErrorDetails(err)}`);
      stopAudioTestMedia();
    } finally {
      setRunningAudioTest(false);
    }
  };

  const handleRunCallAndPushTest = async () => {
    if (runningCallTest) {
      stopCallRingtoneTest(true);
      return;
    }

    stopAudioTestMedia();
    callTestCancelledRef.current = false;
    setRunningCallTest(true);
    setRingtonePlaying(true);
    appendLog('INFO', '--- Test 2: Call Ringtone & Push Wake-Up ---');

    try {
      // 1. Check Push Permission, Background Transport, & FCM Token via runPushDiagnostics
      const pushReport = await runPushDiagnostics(userId);
      if (callTestCancelledRef.current) return;

      appendLog(
        pushReport.notificationPermission === 'granted' ? 'PASS' : 'FAIL',
        pushReport.isNativeApp
          ? `Native Push Permission: ${pushReport.notificationPermission} (Runtime=android-apk)`
          : `Notification.permission: ${pushReport.notificationPermission} (Standalone=${
              pushReport.isStandalone ? 'Yes' : 'No'
            })`
      );

      if (pushReport.isNativeApp) {
        appendLog(
          pushReport.nativeFirebaseConfigured ? 'PASS' : 'FAIL',
          `Native Android FCM: ${
            pushReport.nativeFirebaseConfigured
              ? 'Native FCM Active (FirebaseMessagingService)'
              : 'google-services.json missing in APK'
          }`
        );
      } else {
        appendLog(
          pushReport.swRegistered && pushReport.swActiveState === 'activated'
            ? 'PASS'
            : 'FAIL',
          `Service Worker (firebase-messaging-sw.js): registered=${
            pushReport.swRegistered ? 'yes' : 'no'
          }, active=${pushReport.swActiveState || 'none'}${
            pushReport.swError ? ` | error=${pushReport.swError}` : ''
          }`
        );
      }

      if (pushReport.fcmTokenMasked) {
        appendLog(
          'PASS',
          `FCM Push Token: present (${pushReport.fcmTokenMasked}, len=${
            pushReport.fcmTokenLength ?? '?'
          }, dbSynced=${
            pushReport.dbCurrentTokenMatch === null
              ? 'N/A'
              : pushReport.dbCurrentTokenMatch
                ? 'Yes'
                : 'Mismatch'
          })`
        );
      } else {
        appendLog(
          'FAIL',
          `FCM Push Token: missing (${pushReport.fcmTokenError || 'No token returned'})`
        );
      }

      // 2. Trigger local high-priority test notification (Native Android channel or Web SW)
      if (pushReport.isNativeApp) {
        const localRes = await showNativeAndroidTestNotification({
          title: '🔔 Test Incoming Call Alert',
          body: 'Diagnostics check: verify lock-screen vibration & notification sound.',
        });
        if (localRes.triggered) {
          appendLog(
            'PASS',
            `Native Android Test Notification: triggered via ${localRes.channelId || 'family_deen_test_alerts'}`
          );
        } else {
          appendLog(
            'WARN',
            `Native Android Test Notification skipped: ${localRes.reason || 'Permission required'}`
          );
        }
      } else if (
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          const allRegs = await navigator.serviceWorker.getRegistrations();
          const swReg =
            allRegs.find((r) =>
              (
                r.active?.scriptURL ||
                r.waiting?.scriptURL ||
                r.installing?.scriptURL ||
                ''
              ).includes('firebase-messaging-sw.js')
            ) || (await navigator.serviceWorker.ready);

          if (swReg?.showNotification) {
            await swReg.showNotification('🔔 Test Incoming Call Alert', {
              body: 'Diagnostics check: verify lock-screen vibration & notification sound.',
              icon: '/pwa-192x192.png',
              badge: '/notification-badge.png',
              tag: 'diagnostics-call-test',
              renotify: true,
              requireInteraction: false,
              silent: false,
              vibrate: [500, 250, 500],
              data: {
                url: '/',
                eventType: 'diagnostics_test',
              },
            } as NotificationOptions & {
              renotify?: boolean;
              vibrate?: number[];
            });
            appendLog(
              'PASS',
              `SW Local Test Notification: triggered via ${swReg.scope}`
            );
          } else {
            appendLog(
              'FAIL',
              'SW Local Test Notification: No active ServiceWorkerRegistration.showNotification().'
            );
          }
        } catch (err) {
          appendLog(
            'FAIL',
            `SW Local Test Notification failed: ${formatErrorDetails(err)}`
          );
        }
      } else {
        appendLog(
          'WARN',
          `SW Local Test Notification skipped: Notification.permission=${
            typeof Notification !== 'undefined'
              ? Notification.permission
              : 'unsupported'
          }`
        );
      }

      if (callTestCancelledRef.current) return;

      // 3A. Web Audio Call Ringtone test (0s -> 1.5s)
      const presetId = getSavedCallRingtoneId();
      const ringVolume = getSavedCallRingVolume();
      try {
        unlockCallRingtoneAudio();
        previewCallRingtone(presetId, { maxDurationMs: 1500 });
        appendLog(
          'PASS',
          `Web Audio Ringtone: playing preset="${presetId}" (volume=${ringVolume}) for 1.5s`
        );
      } catch (err) {
        appendLog(
          'FAIL',
          `Web Audio Ringtone failed: ${formatErrorDetails(err)}`
        );
      }

      // 3B. HTML5 <audio> Ringtone Fallback test (1.5s -> 3.0s)
      callStageTimerRef.current = window.setTimeout(() => {
        if (callTestCancelledRef.current) return;
        stopCallRingtonePreview();

        try {
          const fallbackUrl = createRingtoneFallbackTestDataUrl(1.5);
          if (!fallbackUrl || typeof Audio === 'undefined') {
            appendLog(
              'FAIL',
              'HTML5 <audio> Ringtone Fallback: Audio or WAV data URI unsupported.'
            );
          } else {
            const el = new Audio(fallbackUrl);
            el.preload = 'auto';
            el.setAttribute('playsinline', 'true');
            el.volume =
              ringVolume === 'normal' ? 0.55 : ringVolume === 'max' ? 1 : 0.85;
            callFallbackAudioRef.current = el;
            void el
              .play()
              .then(() => {
                if (!callTestCancelledRef.current) {
                  appendLog(
                    'PASS',
                    'HTML5 <audio> Ringtone Fallback: WAV data URI playing cleanly for 1.5s'
                  );
                }
              })
              .catch((err) => {
                if (!callTestCancelledRef.current) {
                  appendLog(
                    'FAIL',
                    `HTML5 <audio> Ringtone Fallback play() error: ${formatErrorDetails(err)}`
                  );
                }
              });
          }
        } catch (err) {
          appendLog(
            'FAIL',
            `HTML5 <audio> Ringtone Fallback error: ${formatErrorDetails(err)}`
          );
        }
      }, 1500);

      // Auto-stop after full 3 seconds
      callStopTimerRef.current = window.setTimeout(() => {
        if (callTestCancelledRef.current) return;
        stopCallRingtoneTest(false);
        appendLog('PASS', 'Test 2 completed (3s dual-engine ringtone test finished).');
      }, 3000);
    } catch (err) {
      appendLog('FAIL', `Test 2 unexpected error: ${formatErrorDetails(err)}`);
      stopCallRingtoneTest(false);
    }
  };

  const handleCopyReport = async () => {
    const headerLines = [
      '=== Family Deen Chat · Audio & Call Diagnostics Report ===',
      `Generated At: ${new Date().toISOString()}`,
      `Device / OS: ${deviceInfo.brandModel}`,
      `Browser: ${deviceInfo.browser}`,
      `PWA Standalone: ${deviceInfo.standaloneMode}`,
      `User-Agent: ${deviceInfo.userAgent}`,
      '',
      '--- Diagnostic Log ---',
      ...(logs.length > 0
        ? logs.map((l) => `[${l.time}] [${l.level}] ${l.message}`)
        : ['No tests run yet. Tap a test button above first.']),
    ];
    const reportText = headerLines.join('\n');

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(reportText);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = reportText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        appendLog('WARN', 'Unable to copy report to clipboard on this browser.');
      }
    }
  };

  return (
    <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0F2419]">
              Audio &amp; Call Diagnostics (Test &amp; Copy Error)
            </h3>
            <p className="text-xs text-[#4A6355] leading-relaxed">
              Test background Quran/TTS playback, call ringtone fallback, Service Worker &amp; lock-screen wake-up on this device.
            </p>
          </div>
        </div>

        {logs.length > 0 && (
          <button
            type="button"
            onClick={() => setLogs([])}
            title="Clear diagnostic log"
            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#4A6355] inline-flex items-center gap-1 shrink-0"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={runningAudioTest}
          onClick={() => void handleRunQuranAudioTest()}
          className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
        >
          {runningAudioTest ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <Volume2 className="w-4 h-4 shrink-0" />
          )}
          <span>
            {runningAudioTest
              ? 'Testing Audio (2s)...'
              : 'Test Quran & Background Audio'}
          </span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRunCallAndPushTest()}
            className={`flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
              ringtonePlaying
                ? 'bg-[#0F2419] hover:bg-[#14532D] text-white'
                : 'bg-[#14532D] hover:bg-[#0F2419] text-white'
            }`}
          >
            {runningCallTest && !ringtonePlaying ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <BellRing className="w-4 h-4 shrink-0" />
            )}
            <span>
              {ringtonePlaying
                ? 'Ringing (3s Test)...'
                : 'Test Call Ringtone & Push Wake-Up'}
            </span>
          </button>

          {ringtonePlaying && (
            <button
              type="button"
              onClick={() => stopCallRingtoneTest(true)}
              aria-label="Stop ringtone test"
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          )}
        </div>
      </div>

      {/* Dark Scrollable Error & Diagnostic Log Box */}
      <div
        ref={logBoxRef}
        className="rounded-xl border border-[#1B3A29] bg-[#0B1B13] text-[#E2EBE4] p-3 font-mono text-[11px] leading-relaxed max-h-60 overflow-y-auto space-y-1.5"
      >
        <div className="pb-2 border-b border-[#1E3A2B] text-[#A7F3D0] space-y-0.5">
          <div>Device: {deviceInfo.brandModel}</div>
          <div>
            Browser: {deviceInfo.browser} · PWA: {deviceInfo.standaloneMode}
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="text-[#86A896] py-1">
            Tap either test button above to inspect AudioContext, HTML5 &lt;audio&gt;, MediaSession, SpeechSynthesis voices, IndexedDB cache, Service Worker, FCM token, and ringtone fallback.
          </p>
        ) : (
          logs.map((entry) => {
            const levelColor =
              entry.level === 'PASS'
                ? 'text-emerald-300'
                : entry.level === 'FAIL'
                  ? 'text-rose-300'
                  : entry.level === 'WARN'
                    ? 'text-amber-300'
                    : 'text-sky-300';
            return (
              <div key={entry.id} className="break-words">
                <span className="text-[#7EA38F]">[{entry.time}]</span>{' '}
                <span className={`font-bold ${levelColor}`}>
                  [{entry.level}]
                </span>{' '}
                <span>{entry.message}</span>
              </div>
            );
          })
        )}
      </div>

      {/* One-Tap Copy Diagnostic Report Button */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopyReport()}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          {copied ? (
            <>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/20 text-[#A7F3D0] border border-emerald-400/30">
                <Check className="w-3.5 h-3.5" />
                <span>Copied!</span>
              </span>
              <span className="text-xs font-medium text-emerald-100">
                Diagnostic Report Ready to Paste
              </span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              <span>Copy Diagnostic Report</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
};
