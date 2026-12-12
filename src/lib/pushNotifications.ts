import { deleteApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  getMessaging,
  getToken,
  isSupported,
  MessagePayload,
  onMessage,
} from 'firebase/messaging';
import {
  recoverAndSyncAuthSession,
} from './authPersistence';
import {
  getBackendApiBaseUrl,
  getNativeAndroidPushPermissionStatus,
  isCapacitorPluginAvailable,
  isNativeAndroidApk,
  isNativeAndroidFirebaseReady,
  isNativeAndroidPushEnabled,
  isWebPwaStandalone,
  registerNativeAndroidPushToken,
  showNativeAndroidTestNotification,
  subscribeNativeAndroidPushEvents,
} from './capacitorBridge';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

declare global {
  interface Window {
    __FIREBASE_CONFIG__?: Partial<FirebaseWebConfig>;
  }
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
}

const LAST_FCM_TOKEN_STORAGE_KEY = 'fdc_last_fcm_token';
const PRODUCTION_SERVER_URL_STORAGE_KEY = 'fdc_production_server_url';
const PRODUCTION_SERVER_URL_SETTING_KEY = 'production_server_url';
const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const DEFAULT_NATIVE_EXPRESS_BACKEND_URL =
  'https://ais-dev-77g5b7h4di6qyyam4sjm3o-136959007052.asia-northeast1.run.app';
const PRESENCE_PUSH_SQL_HINT =
  'Super Admin Dashboard -> Database & SQL -> Presence & Push Notifications SQL run karein.';

let lastHydratedServerUrlAtMs = 0;
let lastDeliveryAckAtMs = 0;
let inFlightDeliveryAck: Promise<boolean> | null = null;

function cleanConfigVal(val: string | undefined | null): string {
  if (!val) return '';
  return String(val)
    .replace(/[\r\n\t]+/g, '')
    .replace(/\\r|\\n/g, '')
    .trim()
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .trim();
}

function isBlockedTemporaryPreviewUrl(value: string): boolean {
  return value.trim().toLowerCase().includes('ais-pre-');
}

function isSupabaseProjectHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (host.endsWith('.supabase.co') || host.endsWith('.supabase.in')) {
    return true;
  }
  try {
    const supabaseHost = new URL(SUPABASE_URL).hostname.toLowerCase();
    if (supabaseHost && host === supabaseHost) {
      return true;
    }
  } catch {
    // ignore malformed SUPABASE_URL
  }
  return false;
}

function normalizeValidExpressBackendOrigin(
  rawUrl: string | undefined | null,
  isNative: boolean
): string | null {
  const cleaned = cleanConfigVal(rawUrl).replace(/\/+$/, '');
  if (!cleaned || isBlockedTemporaryPreviewUrl(cleaned)) return null;
  try {
    const parsed = new URL(cleaned);
    const proto = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    if (proto !== 'https:' && proto !== 'http:') {
      return null;
    }
    if (isBlockedTemporaryPreviewUrl(host) || isSupabaseProjectHostname(host)) {
      return null;
    }
    if (
      isNative &&
      (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0')
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function readStoredProductionServerUrl(isNative: boolean): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(
      PRODUCTION_SERVER_URL_STORAGE_KEY
    );
    if (!stored) return null;
    const valid = normalizeValidExpressBackendOrigin(stored, isNative);
    if (!valid) {
      // Purge any stale temporary ais-pre-* or invalid URL
      window.localStorage.removeItem(PRODUCTION_SERVER_URL_STORAGE_KEY);
      return null;
    }
    return valid;
  } catch {
    return null;
  }
}

export function getDefaultPublishedServerUrl(): string {
  const envCandidates: Array<string | undefined | null> = [
    import.meta.env?.VITE_API_BASE_URL,
    getBackendApiBaseUrl(),
  ];
  for (const candidate of envCandidates) {
    const valid = normalizeValidExpressBackendOrigin(candidate, true);
    if (valid) return valid;
  }
  return DEFAULT_NATIVE_EXPRESS_BACKEND_URL;
}

export function validateProductionServerUrlInput(rawUrl: string): {
  ok: boolean;
  normalizedUrl: string | null;
  error?: string;
} {
  const cleaned = cleanConfigVal(rawUrl).replace(/\/+$/, '');
  if (!cleaned) {
    return {
      ok: false,
      normalizedUrl: null,
      error: 'Please enter a valid https:// backend server URL.',
    };
  }
  if (isBlockedTemporaryPreviewUrl(cleaned)) {
    return {
      ok: false,
      normalizedUrl: null,
      error:
        'Temporary ais-pre-* preview URLs are blocked in APK. Use the permanent .run.app / ais-dev-* URL.',
    };
  }
  try {
    const parsed = new URL(cleaned);
    const proto = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    if (proto !== 'https:' && proto !== 'http:') {
      return {
        ok: false,
        normalizedUrl: null,
        error: 'Server URL must start with https:// or http://.',
      };
    }
    if (isSupabaseProjectHostname(host)) {
      return {
        ok: false,
        normalizedUrl: null,
        error:
          'Supabase database URL cannot be used as Express push server URL.',
      };
    }
    if (
      isNativeAndroidApk() &&
      (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0')
    ) {
      return {
        ok: false,
        normalizedUrl: null,
        error: 'localhost is unreachable from an Android APK.',
      };
    }
    return { ok: true, normalizedUrl: parsed.origin };
  } catch {
    return {
      ok: false,
      normalizedUrl: null,
      error: 'Invalid URL format. Example: https://your-service.run.app',
    };
  }
}

export async function hydrateProductionServerUrlFromSupabase(
  force = false
): Promise<string | null> {
  const now = Date.now();
  const isNative = isNativeAndroidApk();
  if (!force && now - lastHydratedServerUrlAtMs < 30_000) {
    return readStoredProductionServerUrl(isNative);
  }
  lastHydratedServerUrlAtMs = now;
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('text_value, bool_value')
      .eq('key', PRODUCTION_SERVER_URL_SETTING_KEY)
      .maybeSingle();

    if (error || !data) {
      return readStoredProductionServerUrl(isNative);
    }

    const row = data as {
      text_value?: string | null;
      bool_value?: boolean | null;
    };
    const remoteText = cleanConfigVal(row.text_value);
    if (row.bool_value === false || !remoteText) {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(PRODUCTION_SERVER_URL_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return null;
    }

    const validRemote = normalizeValidExpressBackendOrigin(
      remoteText,
      isNative
    );
    if (!validRemote) {
      return readStoredProductionServerUrl(isNative);
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          PRODUCTION_SERVER_URL_STORAGE_KEY,
          validRemote
        );
      } catch {
        // ignore storage quota errors
      }
    }
    return validRemote;
  } catch {
    return readStoredProductionServerUrl(isNative);
  }
}

export async function saveProductionServerUrlOverride(
  rawUrl: string,
  adminUserId?: string | null
): Promise<{
  ok: boolean;
  normalizedUrl: string | null;
  savedToCloud: boolean;
  cloudError?: string | null;
  error?: string;
}> {
  const validation = validateProductionServerUrlInput(rawUrl);
  if (!validation.ok || !validation.normalizedUrl) {
    return {
      ok: false,
      normalizedUrl: null,
      savedToCloud: false,
      error: validation.error || 'Invalid Production Server URL.',
    };
  }

  const normalizedUrl = validation.normalizedUrl;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        PRODUCTION_SERVER_URL_STORAGE_KEY,
        normalizedUrl
      );
    } catch {
      // ignore storage errors
    }
  }

  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: PRODUCTION_SERVER_URL_SETTING_KEY,
        bool_value: true,
        text_value: normalizedUrl,
        updated_by: adminUserId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    return {
      ok: true,
      normalizedUrl,
      savedToCloud: !error,
      cloudError: error ? error.message : null,
    };
  } catch (err) {
    return {
      ok: true,
      normalizedUrl,
      savedToCloud: false,
      cloudError:
        err instanceof Error ? err.message : 'Failed to sync URL to Supabase.',
    };
  }
}

export async function clearProductionServerUrlOverride(
  adminUserId?: string | null
): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PRODUCTION_SERVER_URL_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  try {
    await supabase.from('app_settings').upsert(
      {
        key: PRODUCTION_SERVER_URL_SETTING_KEY,
        bool_value: false,
        text_value: null,
        updated_by: adminUserId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // Non-fatal if DB row update is unavailable
  }
}

export function getPushBackendBaseUrl(): string {
  const isNative = isNativeAndroidApk();

  const storedOverride = readStoredProductionServerUrl(isNative);
  if (storedOverride) {
    return storedOverride;
  }

  const candidates: Array<string | undefined | null> = [
    import.meta.env?.VITE_API_BASE_URL,
    getBackendApiBaseUrl(),
  ];

  for (const candidate of candidates) {
    const valid = normalizeValidExpressBackendOrigin(candidate, isNative);
    if (valid) {
      return valid;
    }
  }

  if (isNative) {
    return DEFAULT_NATIVE_EXPRESS_BACKEND_URL;
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    const originValid = normalizeValidExpressBackendOrigin(
      window.location.origin,
      false
    );
    if (originValid) {
      return originValid;
    }
  }

  return '';
}

export function buildPushBackendUrl(path: string): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getPushBackendBaseUrl();
  if (isNativeAndroidApk() && !base) {
    return null;
  }
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function getSendPushEdgeFunctionUrl(): string {
  const configured =
    typeof SUPABASE_URL === 'string'
      ? SUPABASE_URL.trim().replace(/\/+$/, '')
      : '';
  const base = /^https?:\/\/[a-z0-9.-]+/i.test(configured)
    ? configured
    : 'https://phwjkqscarbeykadtsyj.supabase.co';
  return `${base}/functions/v1/send-push`;
}

function buildEdgeFunctionHeaders(accessToken: string): Record<string, string> {
  const anonKey =
    typeof SUPABASE_ANON_KEY === 'string' ? SUPABASE_ANON_KEY.trim() : '';
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
    ...(anonKey ? { apikey: anonKey } : {}),
  };
}

async function checkSendPushEdgeHealth(): Promise<{
  reachable: boolean;
  adminConfigured: boolean | null;
  error: string | null;
}> {
  const edgeUrl = getSendPushEdgeFunctionUrl();
  try {
    let accessToken = await resolvePushAuthAccessToken(false);
    if (!accessToken) {
      return {
        reachable: false,
        adminConfigured: null,
        error: 'Missing Supabase session access token (sign in to check send-push Edge Function).',
      };
    }

    const requestBody = JSON.stringify({ action: 'health' });
    let resp = await fetch(edgeUrl, {
      method: 'POST',
      headers: buildEdgeFunctionHeaders(accessToken),
      body: requestBody,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });

    if (resp.status === 401) {
      const refreshedToken = await resolvePushAuthAccessToken(true);
      if (refreshedToken && refreshedToken !== accessToken) {
        accessToken = refreshedToken;
        resp = await fetch(edgeUrl, {
          method: 'POST',
          headers: buildEdgeFunctionHeaders(accessToken),
          body: requestBody,
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        });
      }
    }

    if (resp.status === 404) {
      return {
        reachable: false,
        adminConfigured: null,
        error: 'Edge Function "send-push" is not deployed yet (HTTP 404).',
      };
    }

    const json = (await resp.json().catch(() => null)) as {
      configured?: boolean;
      adminConfigured?: boolean;
      error?: string | null;
    } | null;

    if (!resp.ok) {
      return {
        reachable: false,
        adminConfigured: null,
        error:
          (json && typeof json.error === 'string' && json.error) ||
          `HTTP ${resp.status} ${resp.statusText}`.trim(),
      };
    }

    const adminConfigured =
      typeof json?.adminConfigured === 'boolean'
        ? json.adminConfigured
        : typeof json?.configured === 'boolean'
          ? json.configured
          : null;

    return {
      reachable: true,
      adminConfigured,
      error:
        typeof json?.error === 'string' && json.error.trim()
          ? json.error.trim()
          : null,
    };
  } catch (err) {
    return {
      reachable: false,
      adminConfigured: null,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to reach Supabase send-push Edge Function.',
    };
  }
}

async function resolvePushAuthAccessToken(
  forceRefresh = false
): Promise<string | null> {
  try {
    if (!forceRefresh) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token?.trim() || '';
      const nowSec = Math.floor(Date.now() / 1000);
      const isExpiringSoon =
        typeof session?.expires_at === 'number' &&
        session.expires_at <= nowSec + 45;
      if (token && session?.user?.id && !isExpiringSoon) {
        return token;
      }
    }

    const recovered = await recoverAndSyncAuthSession(supabase.auth, {
      force: forceRefresh,
    });
    if (recovered.ok && recovered.accessToken) {
      return recovered.accessToken;
    }

    const {
      data: { session: recheckSession },
    } = await supabase.auth.getSession();
    return recheckSession?.access_token?.trim() || null;
  } catch {
    return null;
  }
}

async function requireAuthenticatedPushSession(
  expectedUserId: string
): Promise<{ userId: string; accessToken: string } | null> {
  const cleanUid = (expectedUserId || '').trim();
  if (!cleanUid) return null;

  try {
    let {
      data: { session },
    } = await supabase.auth.getSession();
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt =
      typeof session?.expires_at === 'number' ? session.expires_at : 0;

    if (
      !session?.access_token?.trim() ||
      !session?.user?.id ||
      (expiresAt > 0 && expiresAt <= nowSec + 15)
    ) {
      const recovered = await recoverAndSyncAuthSession(supabase.auth, {
        force: false,
      });
      if (!recovered.ok || !recovered.accessToken) {
        return null;
      }
      const rechecked = await supabase.auth.getSession();
      session = rechecked.data.session;
    }

    const token = session?.access_token?.trim() || '';
    const sessionUid = session?.user?.id?.trim() || '';
    if (!token || !sessionUid || sessionUid !== cleanUid) {
      return null;
    }

    return { userId: sessionUid, accessToken: token };
  } catch {
    return null;
  }
}

function formatPushTokenDbError(err: {
  code?: string | null;
  message?: string | null;
}): string {
  const code = (err.code || '').trim();
  const message =
    (err.message || '').trim() || 'Supabase user_push_tokens error.';
  const lower = message.toLowerCase();
  const isRlsOrMissingTable =
    code === '42501' ||
    code === '42P01' ||
    code === 'PGRST205' ||
    lower.includes('row-level security') ||
    lower.includes('rls') ||
    lower.includes('permission denied') ||
    lower.includes('user_push_tokens');
  if (isRlsOrMissingTable) {
    return `${PRESENCE_PUSH_SQL_HINT} (${code ? `[${code}] ` : ''}${message})`;
  }
  return `${code ? `[${code}] ` : ''}${message}`;
}

function isSchemaColumnOrConflictError(err: {
  code?: string | null;
  message?: string | null;
}): boolean {
  const code = (err.code || '').trim();
  const msg = (err.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    code === '42P10' ||
    msg.includes('could not find') ||
    msg.includes('column') ||
    msg.includes('on conflict') ||
    msg.includes('no unique or exclusion constraint')
  );
}

async function upsertPushTokenToSupabase(params: {
  userId: string;
  token: string;
  isNativeAndroid: boolean;
  platformValue?: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const { userId, token, isNativeAndroid } = params;
  if (!userId || !token) {
    return { ok: false, error: 'Missing userId or FCM token.' };
  }

  const authed = await requireAuthenticatedPushSession(userId);
  if (!authed) {
    return {
      ok: false,
      error: 'Skipped push token save: no active authenticated session.',
    };
  }

  const nowIso = new Date().toISOString();
  const webPlatform = params.platformValue || getDevicePlatform();
  const runAttempts: Array<
    () => ReturnType<ReturnType<typeof supabase.from>['upsert']>
  > = isNativeAndroid
    ? [
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              platform: 'android',
              updated_at: nowIso,
            },
            { onConflict: 'user_id,token' }
          ),
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              device_platform: 'android',
              updated_at: nowIso,
            },
            { onConflict: 'token' }
          ),
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              platform: 'android',
              updated_at: nowIso,
            },
            { onConflict: 'token' }
          ),
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              device_platform: 'android',
              updated_at: nowIso,
            },
            { onConflict: 'user_id,token' }
          ),
      ]
    : [
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              device_platform: webPlatform,
              updated_at: nowIso,
            },
            { onConflict: 'token' }
          ),
        () =>
          supabase.from('user_push_tokens').upsert(
            {
              user_id: userId,
              token,
              platform: webPlatform,
              updated_at: nowIso,
            },
            { onConflict: 'user_id,token' }
          ),
      ];

  let lastError: { code?: string | null; message?: string | null } | null =
    null;

  for (const runAttempt of runAttempts) {
    const { error } = await runAttempt();

    if (!error) {
      return { ok: true, error: null };
    }

    lastError = error;
    if (!isSchemaColumnOrConflictError(error)) {
      break;
    }
  }

  return {
    ok: false,
    error: formatPushTokenDbError(
      lastError || { message: 'Supabase user_push_tokens upsert failed.' }
    ),
  };
}

export function getFirebaseWebConfig(): FirebaseWebConfig {
  const runtimeCfg =
    typeof window !== 'undefined' ? window.__FIREBASE_CONFIG__ : undefined;

  return {
    apiKey:
      cleanConfigVal(runtimeCfg?.apiKey) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_API_KEY),
    authDomain:
      cleanConfigVal(runtimeCfg?.authDomain) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId:
      cleanConfigVal(runtimeCfg?.projectId) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_PROJECT_ID),
    storageBucket:
      cleanConfigVal(runtimeCfg?.storageBucket) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
    messagingSenderId:
      cleanConfigVal(runtimeCfg?.messagingSenderId) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
    appId:
      cleanConfigVal(runtimeCfg?.appId) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_APP_ID),
    vapidKey:
      cleanConfigVal(runtimeCfg?.vapidKey) ||
      cleanConfigVal(import.meta.env.VITE_FIREBASE_VAPID_KEY),
  };
}

export function isFirebaseClientConfigured(): boolean {
  const cfg = getFirebaseWebConfig();
  return Boolean(
    cfg.apiKey &&
      cfg.projectId &&
      cfg.messagingSenderId &&
      cfg.appId &&
      cfg.vapidKey
  );
}

export async function ensureRuntimeFirebaseConfig(): Promise<FirebaseWebConfig> {
  if (typeof window !== 'undefined' && !isNativeAndroidApk()) {
    try {
      const cfgUrl = buildPushBackendUrl('/api/firebase-config') || '/api/firebase-config';
      const resp = await fetch(cfgUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as Partial<FirebaseWebConfig>;
        if (json && typeof json === 'object') {
          const merged: Partial<FirebaseWebConfig> = {
            ...(window.__FIREBASE_CONFIG__ || {}),
          };
          for (const key of [
            'apiKey',
            'authDomain',
            'projectId',
            'storageBucket',
            'messagingSenderId',
            'appId',
            'vapidKey',
          ] as const) {
            const val = cleanConfigVal(json[key]);
            if (val) merged[key] = val;
          }
          window.__FIREBASE_CONFIG__ = merged;
        }
      }
    } catch {
      // Non-fatal fallback to existing window.__FIREBASE_CONFIG__ or Vite build-time env
    }
  }
  return getFirebaseWebConfig();
}

export type PushPermissionState =
  | 'unsupported'
  | 'unconfigured'
  | 'default'
  | 'granted'
  | 'denied';

export function getPushPermissionState(): PushPermissionState {
  try {
    if (isNativeAndroidApk()) {
      try {
        if (window.localStorage.getItem('fdc_push_enabled') === 'true') {
          return 'granted';
        }
      } catch {
        // ignore
      }
      return isNativeAndroidPushEnabled() ? 'default' : 'unsupported';
    }
    if (
      typeof window === 'undefined' ||
      typeof Notification === 'undefined' ||
      !('Notification' in window) ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator)
    ) {
      return 'unsupported';
    }
    if (!isFirebaseClientConfigured()) {
      return 'unconfigured';
    }
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'default';
  } catch {
    return 'unsupported';
  }
}

async function getOrInitFirebaseApp() {
  const cfg = getFirebaseWebConfig();
  if (getApps().length > 0) {
    const existing = getApp();
    const opts = existing.options || {};
    const matchesCurrent =
      opts.apiKey === cfg.apiKey &&
      opts.projectId === cfg.projectId &&
      opts.messagingSenderId === cfg.messagingSenderId &&
      opts.appId === cfg.appId;
    if (matchesCurrent) {
      return existing;
    }
    await deleteApp(existing).catch(() => undefined);
  }
  return initializeApp({
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain || undefined,
    projectId: cfg.projectId,
    storageBucket: cfg.storageBucket || undefined,
    messagingSenderId: cfg.messagingSenderId,
    appId: cfg.appId,
  });
}

async function waitForActiveServiceWorker(
  registration: ServiceWorkerRegistration,
  timeoutMs = 12000
): Promise<ServiceWorker> {
  if (registration.active && registration.active.state === 'activated') {
    return registration.active;
  }

  const candidate =
    registration.active || registration.waiting || registration.installing;

  if (!candidate) {
    throw new Error(
      'Push notification Service Worker could not be initialized. Please refresh the page and try again.'
    );
  }

  if (candidate.state === 'activated') {
    return candidate;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      candidate.removeEventListener('statechange', onStateChange);
      if (err) reject(err);
      else resolve();
    };

    const onStateChange = () => {
      if (registration.active && registration.active.state === 'activated') {
        finish();
        return;
      }
      if (candidate.state === 'activated') {
        finish();
      } else if (candidate.state === 'redundant') {
        finish(
          new Error(
            'Notification Service Worker became redundant. Please reload the app and try again.'
          )
        );
      }
    };

    const timer = window.setTimeout(() => {
      if (registration.active) {
        finish();
      } else {
        finish(
          new Error(
            'Timed out waiting for the notification Service Worker to activate.'
          )
        );
      }
    }, timeoutMs);

    candidate.addEventListener('statechange', onStateChange);
    // Re-check immediately in case state transitioned before listener attached
    onStateChange();
  });

  const activeWorker = registration.active || candidate;
  if (!activeWorker || activeWorker.state !== 'activated') {
    throw new Error(
      'Notification Service Worker is not active yet. Please refresh and try again.'
    );
  }
  return activeWorker;
}

async function registerFcmServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(FCM_SW_URL, {
    scope: FCM_SW_SCOPE,
  });

  // Trigger update check silently in case a newer SW script was deployed
  void registration.update().catch(() => undefined);

  const activeWorker = await waitForActiveServiceWorker(registration);

  const cfg = getFirebaseWebConfig();
  const payload = {
    type: 'SET_FIREBASE_CONFIG',
    config: {
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
      messagingSenderId: cfg.messagingSenderId,
      appId: cfg.appId,
    },
  };

  activeWorker.postMessage(payload);
  return registration;
}

function getDevicePlatform(): string {
  if (isNativeAndroidApk()) return 'android-apk';
  if (typeof navigator === 'undefined') return 'web';
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return 'ios-pwa';
  if (/android/i.test(navigator.userAgent)) {
    return isWebPwaStandalone() ? 'android-pwa' : 'android-web';
  }
  return 'desktop-web';
}

export async function supersedeWebPushTokensForUser(
  userId: string
): Promise<void> {
  if (!userId || !isNativeAndroidApk()) return;
  try {
    const authed = await requireAuthenticatedPushSession(userId);
    if (!authed) return;
    await supabase
      .from('user_push_tokens')
      .delete()
      .eq('user_id', authed.userId)
      .in('device_platform', ['android-web', 'android-pwa', 'web', 'web-pwa']);
  } catch {
    // Non-fatal token cleanup
  }
}

function persistLocalFcmToken(token: string) {
  try {
    window.localStorage.setItem(LAST_FCM_TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export interface EnablePushResult {
  enabled: boolean;
  permission: PushPermissionState;
  token?: string;
  message: string;
}

export async function enablePushNotificationsForUser(
  userId: string
): Promise<EnablePushResult> {
  if (isNativeAndroidApk()) {
    try {
      const nativeRes = await registerNativeAndroidPushToken();
      if (nativeRes.skipped) {
        return {
          enabled: false,
          permission: 'unsupported',
          message:
            'Firebase google-services.json is not initialized in this APK build yet.',
        };
      }
      if (nativeRes.token) {
        persistLocalFcmToken(nativeRes.token);
        const upsertRes = await upsertPushTokenToSupabase({
          userId,
          token: nativeRes.token,
          isNativeAndroid: true,
        });
        await supersedeWebPushTokensForUser(userId);
        if (upsertRes.ok) {
          try {
            window.localStorage.setItem('fdc_push_enabled', 'true');
          } catch {
            // ignore
          }
        }
        return {
          enabled: true,
          permission: 'granted',
          token: nativeRes.token,
          message: !upsertRes.ok
            ? `Notifications allowed, token save warning: ${upsertRes.error}`
            : 'Android APK push notifications enabled!',
        };
      }
      return {
        enabled: false,
        permission: nativeRes.permission,
        message:
          nativeRes.error ||
          'Could not register native Android push token on this build.',
      };
    } catch {
      return {
        enabled: false,
        permission: 'unsupported',
        message: 'Native Android push setup is currently unavailable.',
      };
    }
  }

  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return {
      enabled: false,
      permission: 'unsupported',
      message: 'Push notifications are not supported in this browser.',
    };
  }

  await ensureRuntimeFirebaseConfig();

  if (!isFirebaseClientConfigured()) {
    return {
      enabled: false,
      permission: 'unconfigured',
      message:
        'Firebase Spark Web Push keys are not configured yet. Add VITE_FIREBASE_* keys in Secrets (see Super Admin Dashboard -> Database & SQL).',
    };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return {
      enabled: false,
      permission: 'unsupported',
      message:
        'This browser requires installing the app to your Home Screen first (iOS Safari 16.4+) to enable push notifications.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      enabled: false,
      permission: permission === 'denied' ? 'denied' : 'default',
      message:
        permission === 'denied'
          ? 'Notifications are blocked in browser settings. Enable notifications in your site permissions to receive lock-screen alerts.'
          : 'Notification permission was dismissed.',
    };
  }

  try {
    const app = await getOrInitFirebaseApp();
    const messaging = getMessaging(app);
    const swRegistration = await registerFcmServiceWorker();
    const cfg = getFirebaseWebConfig();

    const fcmToken = await getToken(messaging, {
      vapidKey: cfg.vapidKey,
      serviceWorkerRegistration: swRegistration,
    });

    if (!fcmToken) {
      console.warn(
        '[push] enablePushNotificationsForUser: getToken() returned empty token.'
      );
      return {
        enabled: false,
        permission: 'granted',
        message: 'Could not retrieve FCM device token. Please try again.',
      };
    }

    persistLocalFcmToken(fcmToken);

    const authed = await requireAuthenticatedPushSession(userId);
    if (!authed) {
      return {
        enabled: false,
        permission: 'granted',
        token: fcmToken,
        message: 'Sign in session is expired. Please sign in again to save notifications.',
      };
    }

    const { error } = await supabase.from('user_push_tokens').upsert(
      {
        user_id: authed.userId,
        token: fcmToken,
        device_platform: getDevicePlatform(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'token' }
    );

    if (error) {
      console.warn(
        '[push] enablePushNotificationsForUser: user_push_tokens upsert failed:',
        error.code,
        error.message
      );
      const tableMissing =
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        error.message.includes('user_push_tokens');
      return {
        enabled: true,
        permission: 'granted',
        token: fcmToken,
        message: tableMissing
          ? 'Browser notifications allowed, but user_push_tokens table is missing. Run Presence & Push Notifications SQL.'
          : `Notifications allowed, token save warning: ${error.message}`,
      };
    }

    try {
      window.localStorage.setItem('fdc_push_enabled', 'true');
    } catch {
      // ignore storage errors
    }

    return {
      enabled: true,
      permission: 'granted',
      token: fcmToken,
      message: 'Lock-screen push notifications enabled for this device!',
    };
  } catch (err) {
    console.warn('[push] enablePushNotificationsForUser failed:', err);
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Unable to register for push notifications.';
    const friendlyMsg =
      rawMsg.includes('API key not valid') ||
      rawMsg.includes('installations/request-failed')
        ? 'Firebase API key rejected (400 INVALID_ARGUMENT). Verify VITE_FIREBASE_API_KEY in Secrets matches your Firebase Web App and permits Firebase Installations + FCM APIs.'
        : rawMsg;
    return {
      enabled: false,
      permission: getPushPermissionState(),
      message: friendlyMsg,
    };
  }
}

export async function acknowledgePendingMessagesDelivered(params: {
  userId: string;
  messageId?: string | null;
  force?: boolean;
}): Promise<boolean> {
  const uid = cleanConfigVal(params.userId);
  if (!uid) return false;

  const now = Date.now();
  if (!params.force && !params.messageId && now - lastDeliveryAckAtMs < 1200) {
    return false;
  }
  if (inFlightDeliveryAck) {
    return inFlightDeliveryAck;
  }

  lastDeliveryAckAtMs = now;
  inFlightDeliveryAck = (async () => {
    try {
      const token = await resolvePushAuthAccessToken(false);
      if (!token) return false;

      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('messages')
        .update({
          status: 'delivered',
          delivered_at: nowIso,
        })
        .eq('receiver_id', uid)
        .is('delivered_at', null)
        .is('read_at', null);

      return !error;
    } catch {
      return false;
    } finally {
      inFlightDeliveryAck = null;
    }
  })();

  return inFlightDeliveryAck;
}

export async function syncExistingPushTokenIfGranted(
  userId: string
): Promise<void> {
  void hydrateProductionServerUrlFromSupabase(false);
  if (isNativeAndroidApk()) {
    try {
      const firebaseReady = await isNativeAndroidFirebaseReady();
      if (!firebaseReady) {
        return;
      }
      const nativeRes = await registerNativeAndroidPushToken();
      if (nativeRes.skipped) return;
      if (nativeRes.token) {
        await supersedeWebPushTokensForUser(userId);
        persistLocalFcmToken(nativeRes.token);
        const upsertRes = await upsertPushTokenToSupabase({
          userId,
          token: nativeRes.token,
          isNativeAndroid: true,
        });
        if (upsertRes.ok) {
          try {
            window.localStorage.setItem('fdc_push_enabled', 'true');
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // Non-fatal native push skip
    }
    return;
  }

  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    Notification.permission !== 'granted'
  ) {
    return;
  }

  await ensureRuntimeFirebaseConfig();
  if (!isFirebaseClientConfigured()) return;

  try {
    const supported = await isSupported().catch(() => false);
    if (!supported) return;
    const app = await getOrInitFirebaseApp();
    const messaging = getMessaging(app);
    const swRegistration = await registerFcmServiceWorker();
    const cfg = getFirebaseWebConfig();
    const token = await getToken(messaging, {
      vapidKey: cfg.vapidKey,
      serviceWorkerRegistration: swRegistration,
    });
    if (!token) {
      console.warn(
        '[push] syncExistingPushTokenIfGranted: getToken() returned empty token.'
      );
      return;
    }

    persistLocalFcmToken(token);

    const authed = await requireAuthenticatedPushSession(userId);
    if (!authed) {
      return;
    }

    const { error: upsertError } = await supabase
      .from('user_push_tokens')
      .upsert(
        {
          user_id: authed.userId,
          token,
          device_platform: getDevicePlatform(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'token' }
      );

    if (upsertError) {
      console.warn(
        '[push] syncExistingPushTokenIfGranted: user_push_tokens upsert failed:',
        upsertError.code,
        upsertError.message
      );
    }
  } catch (err) {
    console.warn(
      '[push] syncExistingPushTokenIfGranted: getToken() or SW sync failed:',
      err
    );
  }
}

export async function unregisterFcmTokenForUser(userId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    let tokenToRemove: string | null = null;
    try {
      tokenToRemove = window.localStorage.getItem(LAST_FCM_TOKEN_STORAGE_KEY);
    } catch {
      tokenToRemove = null;
    }

    if (
      !isNativeAndroidApk() &&
      !tokenToRemove &&
      typeof Notification !== 'undefined' &&
      'serviceWorker' in navigator &&
      Notification.permission === 'granted'
    ) {
      await ensureRuntimeFirebaseConfig();
      if (isFirebaseClientConfigured()) {
        const reg = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
        if (reg?.active && reg.active.state === 'activated') {
          const app = await getOrInitFirebaseApp();
          const messaging = getMessaging(app);
          const cfg = getFirebaseWebConfig();
          tokenToRemove = await getToken(messaging, {
            vapidKey: cfg.vapidKey,
            serviceWorkerRegistration: reg,
          }).catch(() => null);
        }
      }
    }

    if (tokenToRemove) {
      const authed = await requireAuthenticatedPushSession(userId);
      if (authed) {
        await supabase
          .from('user_push_tokens')
          .delete()
          .eq('user_id', authed.userId)
          .eq('token', tokenToRemove)
          .then(() => undefined, () => undefined);
      }
    }

    try {
      window.localStorage.removeItem(LAST_FCM_TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  } catch {
    // Non-fatal cleanup on sign out
  }
}

export function subscribeForegroundPushMessages(
  handler: (payload: MessagePayload) => void
): () => void {
  let unsubscribeFcm: (() => void) | null = null;
  let cancelled = false;

  if (isNativeAndroidApk()) {
    void subscribeNativeAndroidPushEvents({
      onNotificationReceived: (nativePayload) => {
        if (cancelled) return;
        handler({
          notification: {
            title: nativePayload.title,
            body: nativePayload.body,
          },
          data: nativePayload.data || {},
        } as unknown as MessagePayload);
      },
    })
      .then((cleanup) => {
        if (cancelled) {
          cleanup();
        } else {
          unsubscribeFcm = cleanup;
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (unsubscribeFcm) unsubscribeFcm();
    };
  }

  void ensureRuntimeFirebaseConfig()
    .then(async () => {
      if (cancelled || !isFirebaseClientConfigured()) return;
      const supported = await isSupported().catch(() => false);
      if (!supported || cancelled) return;
      const app = await getOrInitFirebaseApp();
      const messaging = getMessaging(app);
      unsubscribeFcm = onMessage(messaging, handler);
    })
    .catch(() => undefined);

  return () => {
    cancelled = true;
    if (unsubscribeFcm) unsubscribeFcm();
  };
}

export async function dismissCallNotificationInSw(
  callId: string
): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !callId
  ) {
    return;
  }
  try {
    const payload = {
      type: 'DISMISS_CALL_NOTIFICATION',
      callId,
    };
    const fcmReg = await navigator.serviceWorker
      .getRegistration(FCM_SW_SCOPE)
      .catch(() => undefined);
    fcmReg?.active?.postMessage(payload);
    navigator.serviceWorker.controller?.postMessage(payload);
  } catch {
    // Non-fatal SW dismissal failure
  }
}

export async function triggerServerPushNotification(params: {
  receiverId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string | null;
  title?: string;
  body?: string;
  eventType:
    | 'message'
    | 'chat_request'
    | 'call'
    | 'call_cancel'
    | 'sos_emergency'
    | 'safe_checkin';
  url?: string;
  alertId?: string;
  callId?: string;
  callType?: 'video' | 'voice';
  messageId?: string;
  urgentAlarm?: boolean;
}): Promise<void> {
  try {
    let token = await resolvePushAuthAccessToken(false);
    if (!token) return;

    const sendPushUrl = getSendPushEdgeFunctionUrl();

    const requestBody = JSON.stringify({
      ...params,
      body: params.body ?? '',
    });

    let resp = await fetch(sendPushUrl, {
      method: 'POST',
      headers: buildEdgeFunctionHeaders(token),
      body: requestBody,
    });

    if (resp.status === 401) {
      const refreshedToken = await resolvePushAuthAccessToken(true);
      if (refreshedToken && refreshedToken !== token) {
        token = refreshedToken;
        resp = await fetch(sendPushUrl, {
          method: 'POST',
          headers: buildEdgeFunctionHeaders(token),
          body: requestBody,
        });
      }
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      console.warn('[push] send-push Edge Function HTTP error:', resp.status, errBody);
      return;
    }

    const result = (await resp.json().catch(() => null)) as {
      sent?: boolean;
      reason?: string;
      error?: string;
      errors?: Array<{ code?: string; message?: string }>;
    } | null;

    if (result && !result.sent) {
      console.warn(
        '[push] send-push Edge Function did not deliver:',
        result.error || result.reason || result.errors || result
      );
    }
  } catch (err) {
    console.warn('[push] triggerServerPushNotification failed:', err);
  }
}

export interface ServiceWorkerRegistrationSummary {
  scope: string;
  scriptURL: string | null;
  activeState: string | null;
  installingState: string | null;
  waitingState: string | null;
}

export interface FirebaseConfigFieldCheck {
  key: 'apiKey' | 'projectId' | 'messagingSenderId' | 'appId' | 'vapidKey';
  present: boolean;
  preview: string;
}

export interface PushDiagnosticsReport {
  checkedAt: string;
  origin: string;
  platform: string;
  isNativeApp: boolean;
  nativeFirebaseConfigured: boolean;
  backendBaseUrl: string | null;
  userAgent: string;
  notificationSupported: boolean;
  notificationPermission: 'default' | 'granted' | 'denied' | 'unsupported';
  serviceWorkerSupported: boolean;
  fcmSupported: boolean;
  isStandalone: boolean;
  swRegistered: boolean;
  swScope: string | null;
  swScriptUrl: string | null;
  swActiveState: string | null;
  swInstallingState: string | null;
  swWaitingState: string | null;
  swError: string | null;
  allSwRegistrations: ServiceWorkerRegistrationSummary[];
  windowFirebaseConfigPresent: boolean;
  runtimeFetchOk: boolean;
  runtimeFetchError: string | null;
  serverAdminConfigured: boolean | null;
  configFields: FirebaseConfigFieldCheck[];
  missingConfigKeys: string[];
  fcmTokenMasked: string | null;
  fcmTokenLength: number | null;
  fcmTokenError: string | null;
  dbTokenSaved: boolean | null;
  dbCurrentTokenMatch: boolean | null;
  dbTokenCountForUser: number | null;
  dbError: string | null;
}

export interface TestPushResult {
  testedAt: string;
  ok: boolean;
  httpStatus: number | null;
  fcmTokenMasked: string | null;
  getTokenError: string | null;
  upsertOk: boolean;
  upsertError: string | null;
  localFallbackUsed?: boolean;
  localNotificationTriggered?: boolean;
  backendError?: string | null;
  serverResponse: unknown;
  error: string | null;
}

export function maskPushToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (trimmed.length <= 16) return `${trimmed.slice(0, 4)}...`;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-8)}`;
}

function maskConfigPreview(
  key: FirebaseConfigFieldCheck['key'],
  val: string
): string {
  if (!val) return 'MISSING';
  if (key === 'projectId' || key === 'messagingSenderId') {
    return val;
  }
  if (val.length <= 12) return `${val.slice(0, 4)}*** (len ${val.length})`;
  return `${val.slice(0, 8)}...${val.slice(-4)} (len ${val.length})`;
}

export function isPwaStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const displayModeStandalone =
      typeof window.matchMedia === 'function' &&
      Boolean(window.matchMedia('(display-mode: standalone)')?.matches);
    const iosStandalone =
      (window.navigator as Navigator & { standalone?: boolean })?.standalone ===
      true;
    return Boolean(displayModeStandalone || iosStandalone);
  } catch {
    return false;
  }
}

export async function runPushDiagnostics(
  userId?: string | null
): Promise<PushDiagnosticsReport> {
  const checkedAt = new Date().toISOString();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const platform = getDevicePlatform();
  const isNativeApp = isNativeAndroidApk();
  const backendBaseUrl = getSendPushEdgeFunctionUrl();
  const userAgent =
    typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';

  if (isNativeApp) {
    const nativeFirebaseConfigured = await isNativeAndroidFirebaseReady();
    const pushPluginAvailable = isCapacitorPluginAvailable('PushNotifications');
    const notificationPermission = await getNativeAndroidPushPermissionStatus();

    const edgeHealth = await checkSendPushEdgeHealth();
    const runtimeFetchOk = edgeHealth.reachable;
    const runtimeFetchError = edgeHealth.error;
    const serverAdminConfigured = edgeHealth.adminConfigured;

    let cachedToken: string | null = null;
    try {
      cachedToken = window.localStorage.getItem(LAST_FCM_TOKEN_STORAGE_KEY);
    } catch {
      cachedToken = null;
    }

    let liveToken: string | null = null;
    let fcmTokenError: string | null = null;

    if (!nativeFirebaseConfigured) {
      fcmTokenError =
        'google-services.json is not initialized in this Android APK build.';
    } else if (!pushPluginAvailable) {
      fcmTokenError =
        '@capacitor/push-notifications plugin is unavailable on this device.';
    } else if (notificationPermission === 'granted') {
      const nativeRes = await registerNativeAndroidPushToken();
      if (nativeRes.token) {
        liveToken = nativeRes.token;
        persistLocalFcmToken(nativeRes.token);
      } else if (cachedToken) {
        liveToken = cachedToken;
      } else {
        fcmTokenError =
          nativeRes.error || 'Native Android FCM token could not be fetched.';
      }
    } else {
      if (cachedToken) {
        liveToken = cachedToken;
      }
      fcmTokenError =
        notificationPermission === 'denied'
          ? 'Android notification permission is denied. Enable notifications in Android App Settings.'
          : "Tap 'Enable Lock-Screen Alerts' to grant Android notification permission and sync FCM token.";
    }

    let dbTokenSaved: boolean | null = null;
    let dbCurrentTokenMatch: boolean | null = null;
    let dbTokenCountForUser: number | null = null;
    let dbError: string | null = null;

    if (userId) {
      let nativeUpsertHint: string | null = null;
      if (liveToken && notificationPermission === 'granted') {
        const syncRes = await upsertPushTokenToSupabase({
          userId,
          token: liveToken,
          isNativeAndroid: true,
        });
        if (!syncRes.ok && syncRes.error) {
          nativeUpsertHint = syncRes.error;
        }
      }
      try {
        const { data, error } = await supabase
          .from('user_push_tokens')
          .select('token, updated_at')
          .eq('user_id', userId);

        if (error) {
          dbError = formatPushTokenDbError(error);
          dbTokenSaved = false;
        } else {
          const rows = Array.isArray(data) ? data : [];
          dbTokenCountForUser = rows.length;
          dbTokenSaved = rows.length > 0;
          if (liveToken) {
            dbCurrentTokenMatch = rows.some((r) => r.token === liveToken);
          } else {
            dbCurrentTokenMatch = null;
          }
          if (nativeUpsertHint && !dbCurrentTokenMatch) {
            dbError = nativeUpsertHint;
          }
        }
      } catch (err) {
        dbError =
          err instanceof Error
            ? err.message
            : 'Failed to query user_push_tokens table.';
        dbTokenSaved = false;
      }
    } else {
      dbError = 'No authenticated user session.';
    }

    return {
      checkedAt,
      origin,
      platform,
      isNativeApp: true,
      nativeFirebaseConfigured,
      backendBaseUrl,
      userAgent,
      notificationSupported: pushPluginAvailable,
      notificationPermission,
      serviceWorkerSupported: false,
      fcmSupported: nativeFirebaseConfigured && pushPluginAvailable,
      isStandalone: true,
      swRegistered: false,
      swScope: 'Native Android FirebaseMessagingService (No Service Worker needed)',
      swScriptUrl: null,
      swActiveState: nativeFirebaseConfigured ? 'native-active' : 'unconfigured',
      swInstallingState: null,
      swWaitingState: null,
      swError: null,
      allSwRegistrations: [],
      windowFirebaseConfigPresent: nativeFirebaseConfigured,
      runtimeFetchOk,
      runtimeFetchError,
      serverAdminConfigured,
      configFields: [],
      missingConfigKeys: nativeFirebaseConfigured ? [] : ['google-services.json'],
      fcmTokenMasked: maskPushToken(liveToken),
      fcmTokenLength: liveToken ? liveToken.length : null,
      fcmTokenError,
      dbTokenSaved,
      dbCurrentTokenMatch,
      dbTokenCountForUser,
      dbError,
    };
  }

  const notificationSupported =
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    'Notification' in window;
  const serviceWorkerSupported =
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    Boolean(navigator.serviceWorker);
  let notificationPermission: PushDiagnosticsReport['notificationPermission'] =
    'unsupported';
  try {
    notificationPermission = !notificationSupported
      ? 'unsupported'
      : Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
          ? 'denied'
          : 'default';
  } catch {
    notificationPermission = 'unsupported';
  }
  const isStandalone = isPwaStandaloneMode();

  let expressConfigOk = false;
  let expressFetchError: string | null = null;
  let expressAdminConfigured: boolean | null = null;
  const runtimeCfgUrl = buildPushBackendUrl('/api/firebase-config');
  if (typeof window !== 'undefined' && runtimeCfgUrl) {
    try {
      const resp = await fetch(runtimeCfgUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) {
        expressFetchError = `HTTP ${resp.status} ${resp.statusText}`;
      } else {
        const json = (await resp.json()) as Partial<FirebaseWebConfig> & {
          adminConfigured?: boolean;
        };
        if (json && typeof json === 'object') {
          if (typeof json.adminConfigured === 'boolean') {
            expressAdminConfigured = json.adminConfigured;
          }
          const merged: Partial<FirebaseWebConfig> = {
            ...(window.__FIREBASE_CONFIG__ || {}),
          };
          for (const key of [
            'apiKey',
            'authDomain',
            'projectId',
            'storageBucket',
            'messagingSenderId',
            'appId',
            'vapidKey',
          ] as const) {
            const val = cleanConfigVal(json[key]);
            if (val) merged[key] = val;
          }
          window.__FIREBASE_CONFIG__ = merged;
          expressConfigOk = true;
        }
      }
    } catch (err) {
      expressFetchError =
        err instanceof Error ? err.message : 'Failed to fetch /api/firebase-config';
    }
  }

  const edgeHealth = await checkSendPushEdgeHealth();
  const runtimeFetchOk = edgeHealth.reachable || expressConfigOk;
  const serverAdminConfigured = edgeHealth.reachable
    ? edgeHealth.adminConfigured
    : expressAdminConfigured;
  const runtimeFetchError = edgeHealth.reachable
    ? edgeHealth.error
    : edgeHealth.error || expressFetchError;

  const windowFirebaseConfigPresent =
    typeof window !== 'undefined' && Boolean(window.__FIREBASE_CONFIG__);
  const windowCfg =
    typeof window !== 'undefined' ? window.__FIREBASE_CONFIG__ || {} : {};
  const resolvedCfg = getFirebaseWebConfig();

  const requiredKeys: FirebaseConfigFieldCheck['key'][] = [
    'apiKey',
    'projectId',
    'messagingSenderId',
    'appId',
    'vapidKey',
  ];

  const configFields: FirebaseConfigFieldCheck[] = requiredKeys.map((key) => {
    const windowVal = cleanConfigVal(windowCfg[key]);
    const finalVal = windowVal || resolvedCfg[key];
    return {
      key,
      present: Boolean(finalVal),
      preview: maskConfigPreview(key, finalVal),
    };
  });

  const missingConfigKeys = configFields
    .filter((f) => !f.present)
    .map((f) => f.key);

  const fcmSupported = await isSupported().catch(() => false);

  let swRegistered = false;
  let swScope: string | null = null;
  let swScriptUrl: string | null = null;
  let swActiveState: string | null = null;
  let swInstallingState: string | null = null;
  let swWaitingState: string | null = null;
  let swError: string | null = null;
  let allSwRegistrations: ServiceWorkerRegistrationSummary[] = [];
  let fcmRegistration: ServiceWorkerRegistration | undefined;

  if (serviceWorkerSupported) {
    try {
      fcmRegistration = await navigator.serviceWorker.getRegistration(
        FCM_SW_SCOPE
      );
      if (!fcmRegistration && notificationPermission === 'granted') {
        fcmRegistration = await registerFcmServiceWorker();
      }
      const regs = await navigator.serviceWorker.getRegistrations();
      allSwRegistrations = regs.map((reg) => ({
        scope: reg.scope,
        scriptURL:
          reg.active?.scriptURL ||
          reg.waiting?.scriptURL ||
          reg.installing?.scriptURL ||
          null,
        activeState: reg.active?.state ?? null,
        installingState: reg.installing?.state ?? null,
        waitingState: reg.waiting?.state ?? null,
      }));

      const matchedFcmReg =
        fcmRegistration ||
        regs.find((reg) => {
          const url =
            reg.active?.scriptURL ||
            reg.waiting?.scriptURL ||
            reg.installing?.scriptURL ||
            '';
          return url.includes('firebase-messaging-sw.js');
        });

      if (matchedFcmReg) {
        fcmRegistration = matchedFcmReg;
        swRegistered = true;
        swScope = matchedFcmReg.scope;
        swScriptUrl =
          matchedFcmReg.active?.scriptURL ||
          matchedFcmReg.waiting?.scriptURL ||
          matchedFcmReg.installing?.scriptURL ||
          null;
        swActiveState = matchedFcmReg.active?.state ?? null;
        swInstallingState = matchedFcmReg.installing?.state ?? null;
        swWaitingState = matchedFcmReg.waiting?.state ?? null;
      }
    } catch (err) {
      swError =
        err instanceof Error
          ? err.message
          : 'Failed to inspect Service Worker registration.';
    }
  } else {
    swError = 'Service Worker API is not supported in this browser.';
  }

  let liveToken: string | null = null;
  let fcmTokenError: string | null = null;

  if (!fcmSupported) {
    fcmTokenError =
      'Firebase Messaging is not supported in this browser context (on iOS, install to Home Screen first).';
  } else if (!isFirebaseClientConfigured()) {
    fcmTokenError = `Missing Firebase config keys: ${missingConfigKeys.join(', ') || 'unknown'}`;
  } else if (notificationPermission !== 'granted') {
    fcmTokenError = `Notification permission is '${notificationPermission}' (must be 'granted' to issue FCM token).`;
  } else {
    try {
      const reg = fcmRegistration || (await registerFcmServiceWorker());
      swRegistered = true;
      swScope = reg.scope;
      swScriptUrl =
        reg.active?.scriptURL ||
        reg.waiting?.scriptURL ||
        reg.installing?.scriptURL ||
        swScriptUrl;
      swActiveState = reg.active?.state ?? swActiveState;
      swInstallingState = reg.installing?.state ?? swInstallingState;
      swWaitingState = reg.waiting?.state ?? swWaitingState;

      const app = await getOrInitFirebaseApp();
      const messaging = getMessaging(app);
      const token = await getToken(messaging, {
        vapidKey: resolvedCfg.vapidKey,
        serviceWorkerRegistration: reg,
      });

      if (!token) {
        fcmTokenError = 'getToken() returned an empty value.';
      } else {
        liveToken = token;
        persistLocalFcmToken(token);
      }
    } catch (err) {
      fcmTokenError =
        err instanceof Error ? err.message : 'getToken() failed unexpectedly.';
    }
  }

  let dbTokenSaved: boolean | null = null;
  let dbCurrentTokenMatch: boolean | null = null;
  let dbTokenCountForUser: number | null = null;
  let dbError: string | null = null;

  if (userId) {
    try {
      const { data, error } = await supabase
        .from('user_push_tokens')
        .select('token, updated_at')
        .eq('user_id', userId);

      if (error) {
        dbError = formatPushTokenDbError(error);
        dbTokenSaved = false;
      } else {
        const rows = Array.isArray(data) ? data : [];
        dbTokenCountForUser = rows.length;
        dbTokenSaved = rows.length > 0;
        if (liveToken) {
          dbCurrentTokenMatch = rows.some((r) => r.token === liveToken);
        } else {
          dbCurrentTokenMatch = null;
        }
      }
    } catch (err) {
      dbError =
        err instanceof Error
          ? err.message
          : 'Failed to query user_push_tokens table.';
      dbTokenSaved = false;
    }
  } else {
    dbError = 'No authenticated user session.';
  }

  return {
    checkedAt,
    origin,
    platform,
    isNativeApp: false,
    nativeFirebaseConfigured: false,
    backendBaseUrl,
    userAgent,
    notificationSupported,
    notificationPermission,
    serviceWorkerSupported,
    fcmSupported,
    isStandalone,
    swRegistered,
    swScope,
    swScriptUrl,
    swActiveState,
    swInstallingState,
    swWaitingState,
    swError,
    allSwRegistrations,
    windowFirebaseConfigPresent,
    runtimeFetchOk,
    runtimeFetchError,
    serverAdminConfigured,
    configFields,
    missingConfigKeys,
    fcmTokenMasked: maskPushToken(liveToken),
    fcmTokenLength: liveToken ? liveToken.length : null,
    fcmTokenError,
    dbTokenSaved,
    dbCurrentTokenMatch,
    dbTokenCountForUser,
    dbError,
  };
}

export async function testTokenAndSendSamplePush(params: {
  userId: string;
  senderName: string;
}): Promise<TestPushResult> {
  const testedAt = new Date().toISOString();
  let fcmToken: string | null = null;
  let getTokenError: string | null = null;
  let upsertOk = false;
  let upsertError: string | null = null;

  if (isNativeAndroidApk()) {
    const firebaseReady = await isNativeAndroidFirebaseReady();
    if (!firebaseReady) {
      return {
        testedAt,
        ok: false,
        httpStatus: null,
        fcmTokenMasked: null,
        getTokenError:
          'Native Android push disabled (google-services.json not configured).',
        upsertOk: false,
        upsertError: null,
        serverResponse: null,
        error:
          'Native Android push is skipped until google-services.json is configured.',
      };
    }
    const nativeRes = await registerNativeAndroidPushToken();
    if (!nativeRes.token) {
      return {
        testedAt,
        ok: false,
        httpStatus: null,
        fcmTokenMasked: null,
        getTokenError:
          nativeRes.error || 'Native Android FCM token unavailable.',
        upsertOk: false,
        upsertError: null,
        serverResponse: null,
        error: nativeRes.error || 'Native Android FCM token unavailable.',
      };
    }
    fcmToken = nativeRes.token;
    persistLocalFcmToken(fcmToken);
  } else {
    try {
      await ensureRuntimeFirebaseConfig();
      if (!isFirebaseClientConfigured()) {
        throw new Error('Firebase Web configuration is incomplete.');
      }
      if (
        typeof window === 'undefined' ||
        !('Notification' in window) ||
        Notification.permission !== 'granted'
      ) {
        throw new Error(
          `Notification permission is '${
            typeof window !== 'undefined' && 'Notification' in window
              ? Notification.permission
              : 'unsupported'
          }'. Grant permission first.`
        );
      }

      const supported = await isSupported().catch(() => false);
      if (!supported) {
        throw new Error('Firebase Messaging is not supported on this browser.');
      }

      const swRegistration = await registerFcmServiceWorker();
      const app = await getOrInitFirebaseApp();
      const messaging = getMessaging(app);
      const cfg = getFirebaseWebConfig();
      fcmToken = await getToken(messaging, {
        vapidKey: cfg.vapidKey,
        serviceWorkerRegistration: swRegistration,
      });

      if (!fcmToken) {
        throw new Error('getToken() returned an empty token.');
      }
      persistLocalFcmToken(fcmToken);
    } catch (err) {
      getTokenError =
        err instanceof Error ? err.message : 'Unable to obtain FCM token.';
      return {
        testedAt,
        ok: false,
        httpStatus: null,
        fcmTokenMasked: maskPushToken(fcmToken),
        getTokenError,
        upsertOk: false,
        upsertError: null,
        serverResponse: null,
        error: getTokenError,
      };
    }
  }

  try {
    const upsertRes = await upsertPushTokenToSupabase({
      userId: params.userId,
      token: fcmToken,
      isNativeAndroid: isNativeAndroidApk(),
    });
    if (upsertRes.ok) {
      upsertOk = true;
    } else {
      upsertError = upsertRes.error;
    }
  } catch (err) {
    upsertError =
      err instanceof Error
        ? err.message
        : 'Supabase user_push_tokens upsert failed.';
  }

  const triggerNativeLocalFallback = async (
    backendReason: string,
    httpStatus: number | null = null,
    serverResponse: unknown = null
  ): Promise<TestPushResult | null> => {
    if (!isNativeAndroidApk()) return null;
    const masked = maskPushToken(fcmToken);
    const localRes = await showNativeAndroidTestNotification({
      title: 'Family Deen Chat · Native Test Alert',
      body: upsertOk
        ? `Android lock-screen alerts active! Native FCM token (${masked || 'ready'}) is saved in Supabase.`
        : 'Local Android lock-screen test notification triggered.',
    });
    return {
      testedAt,
      ok: localRes.triggered,
      httpStatus,
      fcmTokenMasked: masked,
      getTokenError: null,
      upsertOk,
      upsertError,
      localFallbackUsed: true,
      localNotificationTriggered: localRes.triggered,
      backendError: backendReason,
      serverResponse: serverResponse ?? {
        fallback: 'native-android-local-notification',
        channelId: localRes.channelId || 'family_deen_test_alerts',
        nativeNotificationTriggered: localRes.triggered,
        dbTokenSaved: upsertOk,
        backendReason,
      },
      error: localRes.triggered
        ? null
        : localRes.reason || backendReason,
    };
  };

  try {
    let accessToken = await resolvePushAuthAccessToken(false);
    if (!accessToken) {
      return {
        testedAt,
        ok: false,
        httpStatus: 401,
        fcmTokenMasked: maskPushToken(fcmToken),
        getTokenError: null,
        upsertOk,
        upsertError,
        serverResponse: null,
        error:
          'Missing Supabase session access token (refreshSession also returned no active session). Please sign in again.',
      };
    }

    const sendPushUrl = getSendPushEdgeFunctionUrl();

    const requestBody = JSON.stringify({
      receiverId: params.userId,
      senderId: params.userId,
      senderName: params.senderName,
      title: 'Family Deen Chat · Test Push',
      body: `Test notification delivered at ${new Date().toLocaleTimeString()}`,
      eventType: 'message',
    });

    let resp = await fetch(sendPushUrl, {
      method: 'POST',
      headers: buildEdgeFunctionHeaders(accessToken),
      signal: AbortSignal.timeout(9000),
      body: requestBody,
    });

    if (resp.status === 401) {
      const refreshedToken = await resolvePushAuthAccessToken(true);
      if (refreshedToken && refreshedToken !== accessToken) {
        accessToken = refreshedToken;
        resp = await fetch(sendPushUrl, {
          method: 'POST',
          headers: buildEdgeFunctionHeaders(accessToken),
          signal: AbortSignal.timeout(9000),
          body: requestBody,
        });
      }
    }

    const rawText = await resp.text();
    const isHtmlResponse = rawText.trim().toLowerCase().startsWith('<!doctype');
    let parsed: unknown = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // Keep raw text when response is not JSON
    }

    if (isNativeAndroidApk() && (isHtmlResponse || (!resp.ok && resp.status === 404))) {
      const fallbackResult = await triggerNativeLocalFallback(
        `Supabase Edge Function send-push returned HTTP ${resp.status}.`,
        resp.status,
        typeof parsed === 'object' ? parsed : undefined
      );
      if (fallbackResult) return fallbackResult;
    }

    const sentOk =
      resp.ok &&
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { sent?: boolean }).sent === true;

    return {
      testedAt,
      ok: sentOk,
      httpStatus: resp.status,
      fcmTokenMasked: maskPushToken(fcmToken),
      getTokenError: null,
      upsertOk,
      upsertError,
      serverResponse: parsed,
      error: sentOk
        ? null
        : typeof parsed === 'object' &&
            parsed !== null &&
            ((parsed as { error?: string }).error ||
              (parsed as { reason?: string }).reason)
          ? String(
              (parsed as { error?: string }).error ||
                (parsed as { reason?: string }).reason
            )
          : !resp.ok
            ? `HTTP ${resp.status}`
            : 'Server reported sent: false',
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Failed to call send-push Edge Function.';
    const fallbackResult = await triggerNativeLocalFallback(message);
    if (fallbackResult) return fallbackResult;
    return {
      testedAt,
      ok: false,
      httpStatus: null,
      fcmTokenMasked: maskPushToken(fcmToken),
      getTokenError: null,
      upsertOk,
      upsertError,
      serverResponse: null,
      error: message,
    };
  }
}

export function formatPushDiagnosticsText(
  report: PushDiagnosticsReport,
  testResult?: TestPushResult | null
): string {
  const lines: string[] = [
    '=== Family Deen Chat · Push & SW Diagnostics ===',
    `Checked At: ${report.checkedAt}`,
    `Origin: ${report.origin}`,
    `Platform: ${report.platform}`,
    `Native Android APK Mode: ${report.isNativeApp ? 'Yes' : 'No'}`,
  ];

  if (report.isNativeApp) {
    lines.push(
      `PushNotifications.checkPermissions(): ${report.notificationPermission}`,
      `Native Firebase (google-services.json): ${report.nativeFirebaseConfigured ? 'Initialized (Native FCM Active)' : 'Missing'}`,
      `Background Transport: Android FirebaseMessagingService (No Service Worker needed)`,
      `Push Relay Edge Function: ${report.backendBaseUrl || getSendPushEdgeFunctionUrl()}`,
      `Edge Function Reachable: ${report.runtimeFetchOk ? 'Yes' : `No (${report.runtimeFetchError || 'offline'})`}`,
      `FIREBASE_SERVICE_ACCOUNT_JSON Secret: ${
        report.serverAdminConfigured === null
          ? 'Unknown'
          : report.serverAdminConfigured
            ? 'Configured & Ready'
            : `Missing (${report.runtimeFetchError || 'not set in Supabase Edge Function Secrets'})`
      }`
    );
  } else {
    lines.push(
      `PWA Standalone Mode: ${report.isStandalone ? 'Yes (Installed)' : 'No (Browser Tab)'}`,
      `Notification.permission: ${report.notificationPermission}`,
      `FCM Browser Support (isSupported): ${report.fcmSupported ? 'Yes' : 'No'}`,
      '',
      '--- Service Worker (/firebase-messaging-sw.js) ---',
      `Registered: ${report.swRegistered ? 'Yes' : 'No'}`,
      `Scope: ${report.swScope || 'N/A'}`,
      `Script URL: ${report.swScriptUrl || 'N/A'}`,
      `States: active=${report.swActiveState || 'none'}, installing=${report.swInstallingState || 'none'}, waiting=${report.swWaitingState || 'none'}`,
      `SW Error: ${report.swError || 'None'}`,
      `All Registered SW Scopes (${report.allSwRegistrations.length}): ${
        report.allSwRegistrations.length > 0
          ? report.allSwRegistrations
              .map(
                (r) =>
                  `${r.scope} [active=${r.activeState || 'none'}, script=${r.scriptURL || 'unknown'}]`
              )
              .join('; ')
          : 'None'
      }`,
      '',
      '--- Runtime Firebase Config & Push Relay Edge Function ---',
      `window.__FIREBASE_CONFIG__ present: ${report.windowFirebaseConfigPresent ? 'Yes' : 'No'}`,
      `Push Relay Edge Function: ${report.backendBaseUrl || getSendPushEdgeFunctionUrl()}`,
      `Relay Status: ${report.runtimeFetchOk ? 'OK' : `Failed (${report.runtimeFetchError || 'unknown'})`}`,
      `FIREBASE_SERVICE_ACCOUNT_JSON Secret: ${
        report.serverAdminConfigured === null
          ? 'Unknown'
          : report.serverAdminConfigured
            ? 'Configured & Ready'
            : `Missing (${report.runtimeFetchError || 'not set'})`
      }`,
      ...report.configFields.map(
        (f) => `  ${f.key}: ${f.present ? `LOADED (${f.preview})` : 'MISSING'}`
      )
    );
  }

  lines.push(
    '',
    '--- Live FCM Token & Supabase user_push_tokens ---',
    `FCM Token: ${report.fcmTokenMasked || 'Unavailable'}${report.fcmTokenLength ? ` (len ${report.fcmTokenLength})` : ''}`,
    `Token Error: ${report.fcmTokenError || 'None'}`,
    `Saved in Supabase user_push_tokens: ${
      report.dbTokenSaved === null ? 'Unknown' : report.dbTokenSaved ? 'Yes' : 'No'
    }`,
    `Current Device Token Matches DB: ${
      report.dbCurrentTokenMatch === null
        ? 'N/A'
        : report.dbCurrentTokenMatch
          ? 'Yes'
          : 'No'
    }`,
    `Total Tokens Saved for User: ${report.dbTokenCountForUser ?? 'N/A'}`,
    `Supabase Token Query Error: ${report.dbError || 'None'}`
  );

  if (testResult) {
    lines.push(
      '',
      '--- Test Token & Sample Push (send-push Edge Function) ---',
      `Tested At: ${testResult.testedAt}`,
      `Overall Success: ${testResult.ok ? 'Yes' : 'No'}`,
      `Local Native Fallback Used: ${testResult.localFallbackUsed ? 'Yes' : 'No'}`,
      `HTTP Status: ${testResult.httpStatus ?? 'N/A'}`,
      `FCM Token: ${testResult.fcmTokenMasked || 'N/A'}`,
      `Token Error: ${testResult.getTokenError || 'None'}`,
      `DB Upsert OK: ${testResult.upsertOk ? 'Yes' : `No (${testResult.upsertError || 'N/A'})`}`,
      `Backend Error: ${testResult.backendError || 'None'}`,
      `Error Summary: ${testResult.error || 'None'}`,
      `Response: ${JSON.stringify(testResult.serverResponse, null, 2)}`
    );
  }

  lines.push('', `User-Agent: ${report.userAgent}`);
  return lines.join('\n');
}

