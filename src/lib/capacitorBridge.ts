import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Geolocation as CapacitorGeolocation } from '@capacitor/geolocation';
import { PushNotifications as CapacitorPushNotifications } from '@capacitor/push-notifications';
import { SplashScreen } from '@capacitor/splash-screen';

export interface NativeBackgroundSessionOptions {
  active: boolean;
  mode?: 'media' | 'call';
  title?: string;
  subtitle?: string;
  callType?: 'voice' | 'video';
  ringing?: boolean;
  incomingRinging?: boolean;
  speaker?: boolean;
}

export interface NativePlaylistTrack {
  type: 'audio' | 'pause' | 'tts';
  url?: string;
  fallbackUrl?: string;
  text?: string;
  lang?: string;
  title: string;
  subtitle: string;
  ayahIndex: number;
  ayahNumber: number;
  step: 'arabic' | 'pausing_between' | 'hindi';
  durationMs?: number;
}

export interface NativePlaylistStateEvent {
  state: 'idle' | 'playing' | 'paused' | 'completed' | 'error';
  queueIndex: number;
  ayahIndex: number;
  ayahNumber: number;
  step: 'arabic' | 'pausing_between' | 'hindi';
  surahNumber: number;
  surahName?: string;
  message?: string;
}

interface ScreenSecurityPluginInterface {
  enable(): Promise<void>;
  disable(): Promise<void>;
  setSecureScreen(options: { secure: boolean }): Promise<void>;
  isFirebasePushAvailable(): Promise<{ available?: boolean }>;
  setBackgroundSessionState(
    options: NativeBackgroundSessionOptions
  ): Promise<{ active?: boolean; nativeRingtoneActive?: boolean }>;
  setCallAudioRoute(options: {
    speaker: boolean;
  }): Promise<{ speaker?: boolean; applied?: boolean }>;
  saveMediaToDownloads(options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }): Promise<{ saved?: boolean; uri?: string; location?: string }>;
  showTestNotification(options: {
    title?: string;
    body?: string;
  }): Promise<{ triggered?: boolean; channelId?: string; reason?: string }>;
}

interface NativeAudioPlayerPluginInterface {
  playPlaylist(options: {
    tracks?: NativePlaylistTrack[];
    urls?: string[];
    titles?: string[];
    startIndex?: number;
    surahNumber?: number;
    surahName?: string;
    loopMode?: 'off' | 'ayah' | 'surah';
    playbackRate?: number;
    solo?: boolean;
  }): Promise<{ started?: boolean; count?: number }>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seekToAyah(options: { ayahIndex: number }): Promise<void>;
  setPlaybackRate(options: { rate: number }): Promise<void>;
  setLoopMode(options: { loopMode: 'off' | 'ayah' | 'surah' }): Promise<void>;
  getPlaybackState(): Promise<NativePlaylistStateEvent>;
  addListener(
    eventName: 'playbackStateChanged',
    listenerFunc: (state: NativePlaylistStateEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

interface NativeTTSPluginInterface {
  speak(options: {
    text: string;
    lang?: string;
    rate?: number;
    pitch?: number;
    keepAlive?: boolean;
    title?: string;
    subtitle?: string;
  }): Promise<{ completed?: boolean; aborted?: boolean }>;
  stop(): Promise<void>;
  isAvailable(): Promise<{
    available?: boolean;
    hindiAvailable?: boolean;
    englishAvailable?: boolean;
  }>;
}

const ScreenSecurity =
  registerPlugin<ScreenSecurityPluginInterface>('ScreenSecurity');
const NativeAudioPlayer =
  registerPlugin<NativeAudioPlayerPluginInterface>('NativeAudioPlayer');
const NativeTTS = registerPlugin<NativeTTSPluginInterface>('NativeTTS');

export function isNativeCapacitorPlatform(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroidApk(): boolean {
  try {
    return (
      isNativeCapacitorPlatform() && Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function isCapacitorPluginAvailable(pluginName: string): boolean {
  try {
    return (
      isNativeCapacitorPlatform() &&
      typeof Capacitor.isPluginAvailable === 'function' &&
      Capacitor.isPluginAvailable(pluginName)
    );
  } catch {
    return false;
  }
}

export function getBackendApiBaseUrl(): string {
  try {
    return String(import.meta.env?.VITE_API_BASE_URL ?? '')
      .trim()
      .replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function buildBackendApiUrl(path: string): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getBackendApiBaseUrl();
  if (isNativeCapacitorPlatform() && !base) {
    return null;
  }
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function isNativeAndroidPushEnabled(): boolean {
  try {
    const flagEnabled =
      String(import.meta.env?.VITE_ENABLE_NATIVE_PUSH ?? '')
        .trim()
        .toLowerCase() === 'true';
    const hasGoogleServices =
      typeof __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__ === 'boolean' &&
      __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__;
    return flagEnabled || hasGoogleServices;
  } catch {
    return false;
  }
}

export async function isNativeAndroidFirebaseReady(): Promise<boolean> {
  if (!isNativeAndroidApk()) {
    return false;
  }
  if (!isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.isFirebasePushAvailable();
    return Boolean(res?.available);
  } catch {
    return false;
  }
}

export function isWebPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const standaloneMedia = window.matchMedia?.(
      '(display-mode: standalone)'
    )?.matches;
    const iosStandalone = Boolean(
      (window.navigator as { standalone?: boolean }).standalone
    );
    return Boolean(standaloneMedia || iosStandalone);
  } catch {
    return false;
  }
}

export async function hideNativeSplashScreen(): Promise<void> {
  if (!isCapacitorPluginAvailable('SplashScreen')) return;
  try {
    await SplashScreen.hide();
  } catch {
    // Gracefully ignore when native SplashScreen plugin is already hidden/unavailable
  }
}

export async function unregisterWebViewServiceWorkers(): Promise<void> {
  if (!isNativeCapacitorPlatform() || typeof navigator === 'undefined') return;
  try {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker) return;
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map((reg) => reg.unregister().catch(() => false))
    );
  } catch {
    // ignore
  }
}

/**
 * Enables Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 * Strictly reserved for active, non-minimized 1-on-1 Live Video Calls.
 */
export async function enableNativeSecureScreen(): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.enable();
  } catch {
    // Gracefully ignore when plugin is unavailable
  }
}

/**
 * Clears Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 * Active across Login, Dual-PIN Gate, User List, Chats, Voice Calls, Minimized PiP, and Screen Share.
 */
export async function disableNativeSecureScreen(): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.disable();
  } catch {
    // Gracefully ignore when plugin is unavailable
  }
}

/**
 * Toggles Android WindowManager.LayoutParams.FLAG_SECURE natively via ScreenSecurityPlugin.
 */
export async function setNativeSecureScreen(secure: boolean): Promise<void> {
  if (secure) {
    await enableNativeSecureScreen();
  } else {
    await disableNativeSecureScreen();
  }
}

/**
 * Starts/updates or stops the native Android KeepAliveForegroundService + WakeLock + AudioFocus
 * so Quran/Hadith/Qasas audio and Voice/Video call ringing/streaming stay alive when locked.
 */
export async function setNativeBackgroundSession(
  options: NativeBackgroundSessionOptions
): Promise<{ active: boolean; nativeRingtoneActive: boolean }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return { active: false, nativeRingtoneActive: false };
  }
  try {
    const res = await ScreenSecurity.setBackgroundSessionState(options);
    return {
      active: Boolean(res?.active ?? options.active),
      nativeRingtoneActive: Boolean(res?.nativeRingtoneActive),
    };
  } catch {
    // Gracefully ignore when plugin method is unavailable on older native wrappers
    return { active: false, nativeRingtoneActive: false };
  }
}

/**
 * Routes native Android call audio between Speakerphone and Earpiece via AudioManager
 * (using Android 12+ setCommunicationDevice with legacy setSpeakerphoneOn fallback).
 */
export async function setNativeCallAudioRoute(speaker: boolean): Promise<boolean> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return false;
  }
  try {
    const res = await ScreenSecurity.setCallAudioRoute({ speaker });
    return Boolean(res?.applied ?? true);
  } catch {
    return false;
  }
}

/**
 * Native Android Background Playlist Engine (MediaPlayer + MediaSession + TextToSpeech)
 */
export function isNativeAudioPlayerAvailable(): boolean {
  return (
    isNativeAndroidApk() && isCapacitorPluginAvailable('NativeAudioPlayer')
  );
}

export async function playNativeAudioPlaylist(options: {
  tracks?: NativePlaylistTrack[];
  urls?: string[];
  titles?: string[];
  startIndex?: number;
  surahNumber?: number;
  surahName?: string;
  loopMode?: 'off' | 'ayah' | 'surah';
  playbackRate?: number;
  solo?: boolean;
}): Promise<boolean> {
  if (!isNativeAudioPlayerAvailable()) return false;
  try {
    const res = await NativeAudioPlayer.playPlaylist(options);
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export async function pauseNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.pause();
  } catch {
    // ignore
  }
}

export async function resumeNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.resume();
  } catch {
    // ignore
  }
}

export async function stopNativeAudioPlaylist(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.stop();
  } catch {
    // ignore
  }
}

export async function nextNativeAudioTrack(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.next();
  } catch {
    // ignore
  }
}

export async function prevNativeAudioTrack(): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.previous();
  } catch {
    // ignore
  }
}

export async function setNativeAudioSpeed(rate: number): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.setPlaybackRate({ rate });
  } catch {
    // ignore
  }
}

export async function setNativeAudioLoopMode(
  loopMode: 'off' | 'ayah' | 'surah'
): Promise<void> {
  if (!isNativeAudioPlayerAvailable()) return;
  try {
    await NativeAudioPlayer.setLoopMode({ loopMode });
  } catch {
    // ignore
  }
}

export async function getNativeAudioPlaybackState(): Promise<NativePlaylistStateEvent | null> {
  if (!isNativeAudioPlayerAvailable()) return null;
  try {
    return await NativeAudioPlayer.getPlaybackState();
  } catch {
    return null;
  }
}

export async function subscribeNativeAudioPlaylistState(
  listener: (state: NativePlaylistStateEvent) => void
): Promise<() => void> {
  if (!isNativeAudioPlayerAvailable()) return () => undefined;
  try {
    const handle = await NativeAudioPlayer.addListener(
      'playbackStateChanged',
      listener
    );
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

/**
 * Native Android Text-To-Speech Plugin (Hindi hi-IN + English fallback + Foreground KeepAlive)
 */
export function isNativeTtsAvailable(): boolean {
  return isNativeCapacitorPlatform() && isCapacitorPluginAvailable('NativeTTS');
}

export async function speakNativeTts(options: {
  text: string;
  lang?: string;
  rate?: number;
  pitch?: number;
  keepAlive?: boolean;
  title?: string;
  subtitle?: string;
}): Promise<{ completed: boolean; aborted: boolean }> {
  if (!isNativeTtsAvailable()) {
    return { completed: false, aborted: false };
  }
  try {
    const res = await NativeTTS.speak(options);
    return {
      completed: Boolean(res?.completed),
      aborted: Boolean(res?.aborted),
    };
  } catch {
    return { completed: false, aborted: false };
  }
}

export async function stopNativeTts(): Promise<void> {
  if (!isNativeTtsAvailable()) return;
  try {
    await NativeTTS.stop();
  } catch {
    // ignore
  }
}

export async function checkNativeTtsAvailability(): Promise<{
  available: boolean;
  hindiAvailable: boolean;
  englishAvailable: boolean;
}> {
  if (!isNativeTtsAvailable()) {
    return { available: false, hindiAvailable: false, englishAvailable: false };
  }
  try {
    const res = await NativeTTS.isAvailable();
    return {
      available: Boolean(res?.available),
      hindiAvailable: Boolean(res?.hindiAvailable),
      englishAvailable: Boolean(res?.englishAvailable),
    };
  } catch {
    return { available: false, hindiAvailable: false, englishAvailable: false };
  }
}

function blobToBase64String(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode file data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read media blob.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves downloaded photos, videos, voice notes, or PDFs directly to Android MediaStore
 * (Pictures/FamilyDeenChat, Movies/FamilyDeenChat, Music/FamilyDeenChat, Downloads/FamilyDeenChat)
 * because Android WebView does not support <a download="blob:..."> natively.
 */
export async function saveNativeMediaToDevice(
  blob: Blob,
  fileName: string,
  mimeType?: string
): Promise<{ saved: boolean; location?: string }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return { saved: false };
  }
  try {
    const base64Data = await blobToBase64String(blob);
    const resolvedMime =
      mimeType || blob.type || 'application/octet-stream';
    const res = await ScreenSecurity.saveMediaToDownloads({
      base64Data,
      fileName,
      mimeType: resolvedMime,
    });
    return {
      saved: Boolean(res?.saved),
      location: res?.location,
    };
  } catch {
    return { saved: false };
  }
}

export async function registerCapacitorBackButton(
  onBackPressed: () => void
): Promise<() => void> {
  if (!isCapacitorPluginAvailable('App')) {
    return () => undefined;
  }
  try {
    const handle = await CapacitorApp.addListener('backButton', () => {
      try {
        onBackPressed();
      } catch {
        // Ignore handler runtime error inside native listener
      }
    });
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export async function registerCapacitorAppStateChange(
  onStateChange: (isActive: boolean) => void
): Promise<() => void> {
  if (!isCapacitorPluginAvailable('App')) {
    return () => undefined;
  }
  try {
    const handle = await CapacitorApp.addListener(
      'appStateChange',
      ({ isActive }) => {
        try {
          onStateChange(Boolean(isActive));
        } catch {
          // Ignore handler runtime error inside native listener
        }
      }
    );
    return () => {
      try {
        void handle.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

export function exitCapacitorApp(): void {
  if (!isCapacitorPluginAvailable('App')) return;
  try {
    void CapacitorApp.exitApp().catch(() => undefined);
  } catch {
    // ignore
  }
}

export function openExternalUrlSafely(rawUrl: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const parsed = new URL(rawUrl, window.location.href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'tel:' && parsed.protocol !== 'mailto:') {
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = parsed.href;
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Ignore malformed external URLs
  }
}

export async function getCapacitorCurrentPosition(options?: {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}): Promise<{
  latitude: number;
  longitude: number;
  accuracy: number;
} | null> {
  if (!isCapacitorPluginAvailable('Geolocation')) return null;
  try {
    const perm = await CapacitorGeolocation.checkPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
      const requested = await CapacitorGeolocation.requestPermissions();
      if (
        requested.location !== 'granted' &&
        requested.coarseLocation !== 'granted'
      ) {
        return null;
      }
    }

    const extractCoords = (
      pos: { coords?: { latitude?: number; longitude?: number; accuracy?: number } } | null | undefined
    ) => {
      if (
        typeof pos?.coords?.latitude === 'number' &&
        typeof pos?.coords?.longitude === 'number'
      ) {
        return {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy)
            ? Number(pos.coords.accuracy)
            : 0,
        };
      }
      return null;
    };

    try {
      const pos = await CapacitorGeolocation.getCurrentPosition({
        enableHighAccuracy: options?.enableHighAccuracy ?? true,
        timeout: options?.timeout ?? 9000,
        maximumAge: options?.maximumAge ?? 15000,
      });
      const extracted = extractCoords(pos);
      if (extracted) return extracted;
    } catch {
      // Fall through to cached/network coarse fix indoors
    }

    if (options?.enableHighAccuracy !== false) {
      try {
        const fallbackPos = await CapacitorGeolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 6500,
          maximumAge: Math.max(options?.maximumAge ?? 15000, 60_000),
        });
        const extracted = extractCoords(fallbackPos);
        if (extracted) return extracted;
      } catch {
        // Ignore fallback failure
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function ensureNativeAndroidNotificationChannels(): Promise<void> {
  if (!isCapacitorPluginAvailable('PushNotifications')) return;
  try {
    await CapacitorPushNotifications.createChannel({
      id: 'family_deen_calls',
      name: 'Incoming Family Calls',
      description: 'High-priority ringing alerts for voice and video calls',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    await CapacitorPushNotifications.createChannel({
      id: 'family_deen_messages',
      name: 'Family Messages & Alerts',
      description: 'Real-time family messages, safe check-ins, and requests',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
    });
  } catch {
    // Ignore channel creation error on unsupported Android APIs
  }
}

export async function showNativeAndroidTestNotification(options: {
  title: string;
  body: string;
}): Promise<{ triggered: boolean; channelId?: string; reason?: string }> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return {
      triggered: false,
      reason: 'Native Android notification plugin unavailable.',
    };
  }
  try {
    const res = await ScreenSecurity.showTestNotification({
      title: options.title,
      body: options.body,
    });
    return {
      triggered: Boolean(res?.triggered),
      channelId: res?.channelId,
      reason: res?.reason,
    };
  } catch (err) {
    return {
      triggered: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Failed to trigger native Android test notification.',
    };
  }
}

export async function getNativeAndroidPushPermissionStatus(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('PushNotifications')) {
    return 'unsupported';
  }
  try {
    const status = await CapacitorPushNotifications.checkPermissions();
    if (status.receive === 'granted') return 'granted';
    if (status.receive === 'denied') return 'denied';
    return 'default';
  } catch {
    return 'unsupported';
  }
}

export async function registerNativeAndroidPushToken(): Promise<{
  permission: 'granted' | 'denied' | 'default';
  token: string | null;
  error: string | null;
  skipped?: boolean;
}> {
  if (!isNativeAndroidApk()) {
    return {
      permission: 'default',
      token: null,
      error: null,
      skipped: true,
    };
  }

  if (!isCapacitorPluginAvailable('PushNotifications')) {
    return {
      permission: 'default',
      token: null,
      error: null,
      skipped: true,
    };
  }

  try {
    // Strictly block any call to @capacitor/push-notifications unless FirebaseApp is
    // actually initialized from google-services.json at runtime.
    const firebaseReady = await isNativeAndroidFirebaseReady();
    if (!firebaseReady) {
      return {
        permission: 'default',
        token: null,
        error: null,
        skipped: true,
      };
    }

    await ensureNativeAndroidNotificationChannels();

    let status = await CapacitorPushNotifications.checkPermissions();
    if (
      status.receive === 'prompt' ||
      status.receive === 'prompt-with-rationale'
    ) {
      status = await CapacitorPushNotifications.requestPermissions();
    }
    if (status.receive !== 'granted') {
      return {
        permission: status.receive === 'denied' ? 'denied' : 'default',
        token: null,
        error: 'Android notification permission was not granted.',
      };
    }

    return await new Promise((resolve) => {
      let settled = false;
      let timer: number | null = null;
      const cleanupHandles: Array<{ remove: () => Promise<void> }> = [];

      const finish = (result: {
        permission: 'granted' | 'denied' | 'default';
        token: string | null;
        error: string | null;
        skipped?: boolean;
      }) => {
        if (settled) return;
        settled = true;
        if (timer !== null && typeof window !== 'undefined') {
          window.clearTimeout(timer);
        }
        for (const h of cleanupHandles) {
          try {
            void h.remove().catch(() => undefined);
          } catch {
            // ignore
          }
        }
        resolve(result);
      };

      if (typeof window !== 'undefined') {
        timer = window.setTimeout(() => {
          finish({
            permission: 'granted',
            token: null,
            error:
              'Native FCM registration timed out (ensure google-services.json is configured in the Android project).',
          });
        }, 7000);
      }

      void Promise.all([
        CapacitorPushNotifications.addListener('registration', (tok) => {
          finish({
            permission: 'granted',
            token: tok?.value || null,
            error: tok?.value ? null : 'Empty native FCM token.',
          });
        }),
        CapacitorPushNotifications.addListener('registrationError', (err) => {
          finish({
            permission: 'granted',
            token: null,
            error:
              typeof err?.error === 'string'
                ? err.error
                : 'Native FCM registration failed.',
          });
        }),
      ])
        .then((handles) => {
          cleanupHandles.push(...handles);
          return CapacitorPushNotifications.register();
        })
        .catch((err) => {
          finish({
            permission: 'granted',
            token: null,
            error:
              err instanceof Error
                ? err.message
                : 'Native PushNotifications.register() failed.',
          });
        });
    });
  } catch (err) {
    return {
      permission: 'default',
      token: null,
      error:
        err instanceof Error
          ? err.message
          : 'Native push notification setup failed.',
    };
  }
}

export interface NativePushPayload {
  title?: string;
  body?: string;
  data?: Record<string, string>;
}

export async function subscribeNativeAndroidPushEvents(callbacks: {
  onNotificationReceived?: (payload: NativePushPayload) => void;
  onNotificationTapped?: (payload: NativePushPayload) => void;
}): Promise<() => void> {
  if (!(await isNativeAndroidFirebaseReady())) {
    return () => undefined;
  }
  if (!isCapacitorPluginAvailable('PushNotifications')) {
    return () => undefined;
  }

  const handles: Array<{ remove: () => Promise<void> }> = [];
  const normalizeData = (raw: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (v !== undefined && v !== null) {
          out[k] = String(v);
        }
      }
    }
    return out;
  };

  try {
    if (callbacks.onNotificationReceived) {
      const h = await CapacitorPushNotifications.addListener(
        'pushNotificationReceived',
        (notif) => {
          callbacks.onNotificationReceived?.({
            title: notif?.title,
            body: notif?.body,
            data: normalizeData(notif?.data),
          });
        }
      );
      handles.push(h);
    }

    if (callbacks.onNotificationTapped) {
      const h = await CapacitorPushNotifications.addListener(
        'pushNotificationActionPerformed',
        (action) => {
          const notif = action?.notification;
          callbacks.onNotificationTapped?.({
            title: notif?.title,
            body: notif?.body,
            data: normalizeData(notif?.data),
          });
        }
      );
      handles.push(h);
    }
  } catch {
    // Non-fatal listener attachment guard
  }

  return () => {
    for (const h of handles) {
      try {
        void h.remove().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  };
}
