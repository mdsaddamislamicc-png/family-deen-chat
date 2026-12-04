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
}

interface ScreenSecurityPluginInterface {
  enable(): Promise<void>;
  disable(): Promise<void>;
  setSecureScreen(options: { secure: boolean }): Promise<void>;
  isFirebasePushAvailable(): Promise<{ available?: boolean }>;
  setBackgroundSessionState(
    options: NativeBackgroundSessionOptions
  ): Promise<{ active?: boolean }>;
  saveMediaToDownloads(options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }): Promise<{ saved?: boolean; uri?: string; location?: string }>;
}

const ScreenSecurity =
  registerPlugin<ScreenSecurityPluginInterface>('ScreenSecurity');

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
  if (!isNativeAndroidApk() || !isNativeAndroidPushEnabled()) {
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
): Promise<void> {
  if (!isNativeAndroidApk() || !isCapacitorPluginAvailable('ScreenSecurity')) {
    return;
  }
  try {
    await ScreenSecurity.setBackgroundSessionState(options);
  } catch {
    // Gracefully ignore when plugin method is unavailable on older native wrappers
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

export function exitCapacitorApp(): void {
  if (!isCapacitorPluginAvailable('App')) return;
  try {
    void CapacitorApp.exitApp().catch(() => undefined);
  } catch {
    // ignore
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
    const pos = await CapacitorGeolocation.getCurrentPosition({
      enableHighAccuracy: options?.enableHighAccuracy ?? true,
      timeout: options?.timeout ?? 9000,
      maximumAge: options?.maximumAge ?? 15000,
    });
    if (
      typeof pos?.coords?.latitude === 'number' &&
      typeof pos?.coords?.longitude === 'number'
    ) {
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy)
          ? pos.coords.accuracy
          : 0,
      };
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

  // Strictly block any call to @capacitor/push-notifications unless explicitly enabled
  // or google-services.json was compiled into the Android project.
  // Calling PushNotifications.register() without google-services.json causes a fatal
  // native Java IllegalStateException ("Default FirebaseApp is not initialized").
  if (!isNativeAndroidPushEnabled()) {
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
