import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export interface NativeAuthTokenSnapshot {
  userId?: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  expiresAtMs?: number;
  updatedAtMs?: number;
}

export interface NativeAuthStorageBridge {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clear(): Promise<void>;
  getLatestTokens?: () => Promise<NativeAuthTokenSnapshot | null>;
}

export interface PersistedSessionTokens {
  access_token: string;
  refresh_token: string;
  savedAt: number;
  storageKey?: string;
  rawSessionJson?: string;
}

export interface RestorableSupabaseAuth {
  getSession(): Promise<{
    data: {
      session: {
        access_token?: string;
        refresh_token?: string;
        expires_at?: number;
        user?: unknown;
      } | null;
    };
  }>;
  setSession(tokens: {
    access_token: string;
    refresh_token: string;
  }): Promise<{
    data: {
      session: {
        access_token?: string;
        refresh_token?: string;
        expires_at?: number;
        user?: unknown;
      } | null;
    };
    error: { message?: string; status?: number } | null;
  }>;
  refreshSession(params?: { refresh_token: string }): Promise<{
    data: {
      session: {
        access_token?: string;
        refresh_token?: string;
        expires_at?: number;
        user?: unknown;
      } | null;
    };
    error: { message?: string; status?: number } | null;
  }>;
}

export const PERMANENT_SESSION_BACKUP_KEY = 'fdc_permanent_session_backup_v1';
const DURABLE_LAST_UID_KEY = 'fdc_last_uid';
const DURABLE_PROFILE_PREFIX = 'cached_profile_';
const MAX_KEY_LENGTH = 256;
const IDB_NAME = 'fdc_auth_persistence_v1';
const IDB_STORE = 'auth_kv';
const IDB_VERSION = 1;
const IDB_OP_TIMEOUT_MS = 1200;
const PREF_KEY_PREFIX = 'fdc_auth:';
const PROTECTED_OWNER_EMAIL = 'smarkfamilychait@gmail.com';

let explicitSignOutActive = false;
let nativeBridge: NativeAuthStorageBridge | null = null;
const memoryStore = new Map<string, string>();
const backfilledKeysThisBoot = new Set<string>();
let idbPromise: Promise<IDBDatabase | null> | null = null;
let hydratePromise: Promise<boolean> | null = null;
export const AUTH_SESSION_DEAD_EVENT = 'fdc:auth-session-dead';
export const SESSION_EXPIRED_REDIRECT_MESSAGE =
  'Session expired, please sign in again';

let inFlightRestorePromise: Promise<{
  restored: boolean;
  offline: boolean;
  permanentlyRevoked: boolean;
  sessionDead: boolean;
  hasBackup: boolean;
}> | null = null;
let lastRestoreAttemptAt = 0;
let lastSilentRefreshAt = 0;

export interface RecoverAndSyncAuthResult {
  ok: boolean;
  accessToken: string | null;
  offline: boolean;
  sessionDead?: boolean;
  errorMessage?: string;
}

let inFlightRecoverPromise: Promise<RecoverAndSyncAuthResult> | null = null;
let inFlightRecoverForced = false;

function isValidKey(key: string): boolean {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_KEY_LENGTH;
}

function isSupabaseAuthTokenKey(key: string): boolean {
  return /^sb-[a-z0-9_-]+-auth-token$/i.test(key);
}

function isNativeCapacitorRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function safeLocalGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // WebView storage temporarily unavailable
  }
  return null;
}

function safeLocalSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // WebView quota/privacy mode fallback stays in memory + IndexedDB + Preferences
  }
}

function safeLocalRemove(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

// ── IndexedDB Durable Mirror Layer (survives Android WebView localStorage cleanup) ──

function openAuthIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (idbPromise) {
    return idbPromise;
  }
  idbPromise = new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!db) {
        idbPromise = null;
      }
      resolve(db);
    };
    const timer = window.setTimeout(() => finish(null), IDB_OP_TIMEOUT_MS);
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        } catch {
          // ignore
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          idbPromise = null;
        };
        finish(db);
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
  return idbPromise;
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openAuthIdb();
  if (!db) return null;
  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), IDB_OP_TIMEOUT_MS);
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        finish(typeof req.result === 'string' ? req.result : null);
      };
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openAuthIdb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, IDB_OP_TIMEOUT_MS);
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

async function idbRemove(key: string): Promise<void> {
  const db = await openAuthIdb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, IDB_OP_TIMEOUT_MS);
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

async function idbClear(): Promise<void> {
  const db = await openAuthIdb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, IDB_OP_TIMEOUT_MS);
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

// ── @capacitor/preferences Native SharedPreferences Layer (Android/iOS) ──
// Namespaced with `fdc_auth:` so clear() never touches device telemetry or cache settings.
// On plain web browsers, Preferences maps to localStorage already handled by safeLocal*,
// so we run Preferences exclusively on native Capacitor platforms to avoid duplicate keys.

async function prefGet(key: string): Promise<string | null> {
  if (!isNativeCapacitorRuntime()) return null;
  try {
    const res = await Preferences.get({ key: `${PREF_KEY_PREFIX}${key}` });
    return typeof res?.value === 'string' ? res.value : null;
  } catch {
    return null;
  }
}

async function prefSet(key: string, value: string): Promise<void> {
  if (!isNativeCapacitorRuntime()) return;
  try {
    await Preferences.set({ key: `${PREF_KEY_PREFIX}${key}`, value });
  } catch {
    // non-fatal
  }
}

async function prefRemove(key: string): Promise<void> {
  if (!isNativeCapacitorRuntime()) return;
  try {
    await Preferences.remove({ key: `${PREF_KEY_PREFIX}${key}` });
  } catch {
    // non-fatal
  }
}

async function prefClear(): Promise<void> {
  if (!isNativeCapacitorRuntime()) return;
  try {
    const { keys } = await Preferences.keys();
    const authKeys = (keys || []).filter((k) => k.startsWith(PREF_KEY_PREFIX));
    await Promise.allSettled(
      authKeys.map((k) => Preferences.remove({ key: k }))
    );
  } catch {
    // non-fatal
  }
}

async function mirrorWriteToDurableLayers(
  key: string,
  value: string
): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    idbSet(key, value),
    prefSet(key, value),
  ];
  if (nativeBridge) {
    tasks.push(nativeBridge.setItem(key, value).catch(() => undefined));
  }
  await Promise.allSettled(tasks);
}

async function removeFromAllDurableLayers(key: string): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    idbRemove(key),
    prefRemove(key),
  ];
  if (nativeBridge) {
    tasks.push(nativeBridge.removeItem(key).catch(() => undefined));
  }
  await Promise.allSettled(tasks);
}

/**
 * Returns true ONLY when the stored Supabase payload explicitly represents a
 * brand-new unconfirmed email signup session (so Signup OTP flow can still call
 * signOut() to clear an unconfirmed account before email verification).
 */
function isUnconfirmedSignupSessionRaw(raw: string | null): boolean {
  if (!raw || raw.length < 20) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return false;
    const candidate =
      (parsed.user as Record<string, unknown> | undefined) ||
      ((parsed.currentSession as Record<string, unknown> | undefined)?.user as
        | Record<string, unknown>
        | undefined);
    if (!candidate || typeof candidate !== 'object') return false;
    const email =
      typeof candidate.email === 'string'
        ? candidate.email.toLowerCase().trim()
        : '';
    if (email === PROTECTED_OWNER_EMAIL) return false;
    const confirmed = Boolean(
      candidate.email_confirmed_at || candidate.confirmed_at
    );
    return !confirmed && Boolean(email);
  } catch {
    return false;
  }
}

export function registerNativeAuthStorageBridge(
  bridge: NativeAuthStorageBridge | null
): void {
  nativeBridge = bridge;
}

/**
 * Mark whether the current sign-out was intentionally triggered by:
 * 1) manual Sign Out button,
 * 2) user deleting their own account, or
 * 3) verified Super Admin remote force-logout / device block.
 *
 * When false, transient offline/network/cold-start refresh failures are blocked
 * from wiping any auth layer so users stay permanently signed in.
 */
export function markExplicitSignOut(active: boolean): void {
  explicitSignOutActive = active;
}

export function isExplicitSignOutActive(): boolean {
  return explicitSignOutActive;
}

export function extractSessionTokensFromRaw(
  raw: string
): { access_token: string; refresh_token: string } | null {
  if (!raw || raw.length < 20) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const directAccess =
      typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
    const directRefresh =
      typeof parsed.refresh_token === 'string' ? parsed.refresh_token.trim() : '';
    if (directAccess && directRefresh) {
      return { access_token: directAccess, refresh_token: directRefresh };
    }
    const nested = parsed.currentSession as Record<string, unknown> | undefined;
    if (nested && typeof nested === 'object') {
      const nestedAccess =
        typeof nested.access_token === 'string' ? nested.access_token.trim() : '';
      const nestedRefresh =
        typeof nested.refresh_token === 'string' ? nested.refresh_token.trim() : '';
      if (nestedAccess && nestedRefresh) {
        return { access_token: nestedAccess, refresh_token: nestedRefresh };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseBackupPayload(raw: string | null): PersistedSessionTokens | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedSessionTokens> | null;
    if (
      parsed &&
      typeof parsed.access_token === 'string' &&
      parsed.access_token.trim() &&
      typeof parsed.refresh_token === 'string' &&
      parsed.refresh_token.trim()
    ) {
      return {
        access_token: parsed.access_token.trim(),
        refresh_token: parsed.refresh_token.trim(),
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        storageKey:
          typeof parsed.storageKey === 'string' ? parsed.storageKey : undefined,
        rawSessionJson:
          typeof parsed.rawSessionJson === 'string' &&
          parsed.rawSessionJson.length > 20
            ? parsed.rawSessionJson
            : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function decodeJwtExpSec(jwt: string | null | undefined): number | null {
  if (!jwt || typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const base64Url = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64Url.length % 4)) % 4;
    const padded = base64Url + '='.repeat(padLen);
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { exp?: unknown } | null;
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp
      : null;
  } catch {
    return null;
  }
}

function patchRawSessionJsonTokens(
  prevRawJson: string | undefined,
  accessToken: string,
  refreshToken: string,
  expiresAtSec?: number
): string | undefined {
  if (!prevRawJson || prevRawJson.length < 20) return undefined;
  try {
    const parsed = JSON.parse(prevRawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return undefined;
    const resolvedExp =
      typeof expiresAtSec === 'number' && Number.isFinite(expiresAtSec)
        ? expiresAtSec
        : decodeJwtExpSec(accessToken) ?? undefined;

    if (typeof parsed.access_token === 'string' || 'access_token' in parsed) {
      parsed.access_token = accessToken;
    }
    if (typeof parsed.refresh_token === 'string' || 'refresh_token' in parsed) {
      parsed.refresh_token = refreshToken;
    }
    if (resolvedExp !== undefined && 'expires_at' in parsed) {
      parsed.expires_at = resolvedExp;
    }
    const nested = parsed.currentSession as Record<string, unknown> | undefined;
    if (nested && typeof nested === 'object') {
      nested.access_token = accessToken;
      nested.refresh_token = refreshToken;
      if (resolvedExp !== undefined) {
        nested.expires_at = resolvedExp;
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return undefined;
  }
}

export function persistPermanentSessionBackup(
  tokens: {
    access_token: string;
    refresh_token: string;
    expires_at?: number;
  },
  storageKey?: string,
  rawSessionJson?: string
): Promise<void> {
  const access = (tokens.access_token || '').trim();
  const refresh = (tokens.refresh_token || '').trim();
  if (!access || !refresh) return Promise.resolve();
  if (rawSessionJson && isUnconfirmedSignupSessionRaw(rawSessionJson)) {
    return Promise.resolve();
  }

  // Always patch tokens inside preserved rawSessionJson so stale refresh_tokens never linger
  const prev =
    parseBackupPayload(memoryStore.get(PERMANENT_SESSION_BACKUP_KEY) ?? null) ||
    parseBackupPayload(safeLocalGet(PERMANENT_SESSION_BACKUP_KEY));
  const resolvedStorageKey = storageKey || prev?.storageKey;
  const resolvedRawJson =
    rawSessionJson ||
    patchRawSessionJsonTokens(
      prev?.rawSessionJson,
      access,
      refresh,
      tokens.expires_at
    );

  const serialized = JSON.stringify({
    access_token: access,
    refresh_token: refresh,
    savedAt: Date.now(),
    ...(resolvedStorageKey ? { storageKey: resolvedStorageKey } : {}),
    ...(resolvedRawJson ? { rawSessionJson: resolvedRawJson } : {}),
  } satisfies PersistedSessionTokens);

  memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
  safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
  return mirrorWriteToDurableLayers(PERMANENT_SESSION_BACKUP_KEY, serialized);
}

export async function readPermanentSessionBackup(): Promise<PersistedSessionTokens | null> {
  const mem = parseBackupPayload(
    memoryStore.get(PERMANENT_SESSION_BACKUP_KEY) ?? null
  );
  if (mem) return mem;

  const local = parseBackupPayload(safeLocalGet(PERMANENT_SESSION_BACKUP_KEY));
  if (local) {
    const serialized = JSON.stringify(local);
    memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
    if (!backfilledKeysThisBoot.has(PERMANENT_SESSION_BACKUP_KEY)) {
      backfilledKeysThisBoot.add(PERMANENT_SESSION_BACKUP_KEY);
      void mirrorWriteToDurableLayers(PERMANENT_SESSION_BACKUP_KEY, serialized);
    }
    return local;
  }

  // Layer 2: IndexedDB mirror
  const idbRaw = await idbGet(PERMANENT_SESSION_BACKUP_KEY);
  const idbParsed = parseBackupPayload(idbRaw);
  if (idbParsed) {
    const serialized = JSON.stringify(idbParsed);
    memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
    safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
    void prefSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
    return idbParsed;
  }

  // Layer 3: Native @capacitor/preferences (Android SharedPreferences / iOS UserDefaults)
  const prefRaw = await prefGet(PERMANENT_SESSION_BACKUP_KEY);
  const prefParsed = parseBackupPayload(prefRaw);
  if (prefParsed) {
    const serialized = JSON.stringify(prefParsed);
    memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
    safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
    void idbSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
    return prefParsed;
  }

  // Layer 4: Legacy/custom ScreenSecurity native bridge (Android APK)
  if (nativeBridge) {
    try {
      const nativeRaw = await nativeBridge.getItem(PERMANENT_SESSION_BACKUP_KEY);
      const nativeParsed = parseBackupPayload(nativeRaw);
      if (nativeParsed) {
        const serialized = JSON.stringify(nativeParsed);
        memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
        safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
        void idbSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
        void prefSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
        return nativeParsed;
      }
    } catch {
      // ignore native bridge error
    }
  }
  return null;
}

async function readKeyAcrossDurableLayers(
  key: string
): Promise<string | null> {
  if (!isValidKey(key)) return null;
  const localVal = safeLocalGet(key);
  if (localVal !== null) {
    memoryStore.set(key, localVal);
    return localVal;
  }
  const memVal = memoryStore.get(key);
  if (memVal !== undefined) {
    safeLocalSet(key, memVal);
    return memVal;
  }
  const idbVal = await idbGet(key);
  if (idbVal !== null) {
    memoryStore.set(key, idbVal);
    safeLocalSet(key, idbVal);
    void prefSet(key, idbVal);
    return idbVal;
  }
  const prefVal = await prefGet(key);
  if (prefVal !== null) {
    memoryStore.set(key, prefVal);
    safeLocalSet(key, prefVal);
    void idbSet(key, prefVal);
    return prefVal;
  }
  if (nativeBridge) {
    try {
      const nativeVal = await nativeBridge.getItem(key);
      if (nativeVal !== null) {
        memoryStore.set(key, nativeVal);
        safeLocalSet(key, nativeVal);
        void idbSet(key, nativeVal);
        void prefSet(key, nativeVal);
        return nativeVal;
      }
    } catch {
      // ignore native bridge error
    }
  }
  return null;
}

export async function persistDurableBootstrapProfile(
  uid: string,
  profileJson: string
): Promise<void> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid || !profileJson) return;
  const profileKey = `${DURABLE_PROFILE_PREFIX}${cleanUid}`;
  memoryStore.set(DURABLE_LAST_UID_KEY, cleanUid);
  memoryStore.set(profileKey, profileJson);
  safeLocalSet(DURABLE_LAST_UID_KEY, cleanUid);
  safeLocalSet(profileKey, profileJson);
  await Promise.allSettled([
    mirrorWriteToDurableLayers(DURABLE_LAST_UID_KEY, cleanUid),
    mirrorWriteToDurableLayers(profileKey, profileJson),
  ]);
}

export async function readDurableBootstrapProfile(
  expectedUid?: string | null
): Promise<{ uid: string; profileJson: string } | null> {
  try {
    const uid =
      (expectedUid && expectedUid.trim()) ||
      (await readKeyAcrossDurableLayers(DURABLE_LAST_UID_KEY));
    if (!uid) return null;
    const profileKey = `${DURABLE_PROFILE_PREFIX}${uid}`;
    const profileJson = await readKeyAcrossDurableLayers(profileKey);
    if (!profileJson) return null;
    safeLocalSet(DURABLE_LAST_UID_KEY, uid);
    safeLocalSet(profileKey, profileJson);
    return { uid, profileJson };
  } catch {
    return null;
  }
}

export async function syncFromLatestNativeAuthTokens(): Promise<boolean> {
  if (explicitSignOutActive || !nativeBridge) return false;
  try {
    let nativeTokens: NativeAuthTokenSnapshot | null =
      nativeBridge.getLatestTokens
        ? await nativeBridge.getLatestTokens().catch(() => null)
        : null;

    if (!nativeTokens?.accessToken || !nativeTokens?.refreshToken) {
      const [directJsonRaw, directAccess, directRefresh, directUid] =
        await Promise.all([
          nativeBridge
            .getItem('fdc_latest_native_auth_tokens_v1')
            .catch(() => null),
          nativeBridge.getItem('access_token').catch(() => null),
          nativeBridge.getItem('refresh_token').catch(() => null),
          nativeBridge.getItem('user_id').catch(() => null),
        ]);
      if (directJsonRaw) {
        try {
          const parsed = JSON.parse(directJsonRaw) as {
            userId?: string | null;
            accessToken?: string | null;
            refreshToken?: string | null;
            expiresAtMs?: number;
            updatedAtMs?: number;
          };
          if (parsed?.accessToken?.trim() && parsed?.refreshToken?.trim()) {
            nativeTokens = {
              userId: parsed.userId || null,
              accessToken: parsed.accessToken.trim(),
              refreshToken: parsed.refreshToken.trim(),
              expiresAtMs:
                typeof parsed.expiresAtMs === 'number' ? parsed.expiresAtMs : 0,
              updatedAtMs:
                typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
            };
          }
        } catch {
          // ignore malformed JSON
        }
      }
      if (
        (!nativeTokens?.accessToken || !nativeTokens?.refreshToken) &&
        directAccess?.trim() &&
        directRefresh?.trim()
      ) {
        nativeTokens = {
          userId: directUid?.trim() || null,
          accessToken: directAccess.trim(),
          refreshToken: directRefresh.trim(),
        };
      }
    }

    const nativeAccess = nativeTokens?.accessToken?.trim() || '';
    const nativeRefresh = nativeTokens?.refreshToken?.trim() || '';
    if (!nativeAccess || !nativeRefresh) return false;

    const existing = await readPermanentSessionBackup();
    const nativeExpSec =
      decodeJwtExpSec(nativeAccess) ??
      (nativeTokens?.expiresAtMs && nativeTokens.expiresAtMs > 0
        ? Math.floor(nativeTokens.expiresAtMs / 1000)
        : 0);
    const existingExpSec = existing
      ? decodeJwtExpSec(existing.access_token) ?? 0
      : 0;
    const nativeUpdatedMs = nativeTokens?.updatedAtMs || 0;

    const shouldAdopt =
      !existing ||
      nativeExpSec > existingExpSec ||
      (nativeRefresh !== existing.refresh_token &&
        nativeUpdatedMs > existing.savedAt);

    if (!shouldAdopt) return false;

    const storageKey = existing?.storageKey;
    const patchedRaw = patchRawSessionJsonTokens(
      existing?.rawSessionJson,
      nativeAccess,
      nativeRefresh,
      nativeExpSec || undefined
    );
    await persistPermanentSessionBackup(
      {
        access_token: nativeAccess,
        refresh_token: nativeRefresh,
        ...(nativeExpSec ? { expires_at: nativeExpSec } : {}),
      },
      storageKey,
      patchedRaw
    );
    if (storageKey && patchedRaw) {
      memoryStore.set(storageKey, patchedRaw);
      safeLocalSet(storageKey, patchedRaw);
      await mirrorWriteToDurableLayers(storageKey, patchedRaw);
    }
    return true;
  } catch {
    return false;
  }
}

export async function hasPermanentSessionBackup(): Promise<boolean> {
  if (explicitSignOutActive) return false;
  await syncFromLatestNativeAuthTokens();
  const backup = await readPermanentSessionBackup();
  return Boolean(backup?.access_token && backup?.refresh_token);
}

/**
 * Proactively hydrates `localStorage` from IndexedDB / `@capacitor/preferences` /
 * native SharedPreferences on app boot whenever Android WebView memory cleanup or
 * phone restart cleared `localStorage`.
 */
export async function hydrateAuthStorageFromDurableBackups(): Promise<boolean> {
  if (explicitSignOutActive) return false;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      await syncFromLatestNativeAuthTokens();
      const [backup] = await Promise.all([
        readPermanentSessionBackup(),
        readDurableBootstrapProfile().catch(() => null),
      ]);
      if (!backup) return false;

      if (backup.storageKey) {
        const existingLocal = safeLocalGet(backup.storageKey);
        if (!existingLocal) {
          const mirroredRaw =
            (await idbGet(backup.storageKey)) ||
            (await prefGet(backup.storageKey)) ||
            (nativeBridge
              ? await nativeBridge
                  .getItem(backup.storageKey)
                  .catch(() => null)
              : null) ||
            backup.rawSessionJson ||
            null;
          if (mirroredRaw) {
            memoryStore.set(backup.storageKey, mirroredRaw);
            safeLocalSet(backup.storageKey, mirroredRaw);
            return true;
          }
        } else if (!backfilledKeysThisBoot.has(backup.storageKey)) {
          backfilledKeysThisBoot.add(backup.storageKey);
          void mirrorWriteToDurableLayers(backup.storageKey, existingLocal);
        }
      }
      return Boolean(backup.access_token && backup.refresh_token);
    } catch {
      return false;
    } finally {
      hydratePromise = null;
    }
  })();

  return hydratePromise;
}

export async function clearNativeAuthSessionBackup(): Promise<void> {
  const prevBackup =
    parseBackupPayload(memoryStore.get(PERMANENT_SESSION_BACKUP_KEY) ?? null) ||
    parseBackupPayload(safeLocalGet(PERMANENT_SESSION_BACKUP_KEY));
  if (prevBackup?.storageKey) {
    memoryStore.delete(prevBackup.storageKey);
    safeLocalRemove(prevBackup.storageKey);
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && isSupabaseAuthTokenKey(k)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        memoryStore.delete(k);
        safeLocalRemove(k);
      }
    }
  } catch {
    // ignore localStorage enumeration failures
  }
  memoryStore.clear();
  backfilledKeysThisBoot.clear();
  safeLocalRemove(PERMANENT_SESSION_BACKUP_KEY);

  await Promise.allSettled([
    idbClear(),
    prefClear(),
    nativeBridge
      ? nativeBridge
          .removeItem(PERMANENT_SESSION_BACKUP_KEY)
          .then(() => nativeBridge?.removeItem('fdc_latest_native_auth_tokens_v1'))
          .then(() => nativeBridge?.removeItem('access_token'))
          .then(() => nativeBridge?.removeItem('refresh_token'))
          .then(() => nativeBridge?.clear())
          .catch(() => undefined)
      : Promise.resolve(),
  ]);
}

export function createHybridAuthStorage() {
  return {
    getItem: async (key: string): Promise<string | null> => {
      if (!isValidKey(key)) return null;

      // 1. Fast path: localStorage (and lazily back-fill durable mirrors once per boot)
      const localVal = safeLocalGet(key);
      if (localVal !== null) {
        memoryStore.set(key, localVal);
        if (
          !backfilledKeysThisBoot.has(key) &&
          !isUnconfirmedSignupSessionRaw(localVal)
        ) {
          backfilledKeysThisBoot.add(key);
          void mirrorWriteToDurableLayers(key, localVal);
          const tokens = extractSessionTokensFromRaw(localVal);
          if (tokens) {
            persistPermanentSessionBackup(tokens, key, localVal);
          }
        }
        return localVal;
      }

      // 2. In-memory cache
      const memVal = memoryStore.get(key);
      if (memVal !== undefined) {
        safeLocalSet(key, memVal);
        return memVal;
      }

      // 3. IndexedDB durable backup (survives WebView cache/localStorage purge)
      const idbVal = await idbGet(key);
      if (idbVal !== null) {
        memoryStore.set(key, idbVal);
        safeLocalSet(key, idbVal);
        void prefSet(key, idbVal);
        return idbVal;
      }

      // 4. Native @capacitor/preferences (Android SharedPreferences / iOS UserDefaults)
      const prefVal = await prefGet(key);
      if (prefVal !== null) {
        memoryStore.set(key, prefVal);
        safeLocalSet(key, prefVal);
        void idbSet(key, prefVal);
        return prefVal;
      }

      // 5. Optional custom ScreenSecurity native bridge
      if (nativeBridge) {
        try {
          const nativeVal = await nativeBridge.getItem(key);
          if (nativeVal !== null) {
            memoryStore.set(key, nativeVal);
            safeLocalSet(key, nativeVal);
            void idbSet(key, nativeVal);
            void prefSet(key, nativeVal);
            return nativeVal;
          }
        } catch {
          // ignore native read failure
        }
      }

      // 6. Final safety net: rebuild main Supabase auth key from permanent session backup
      if (!explicitSignOutActive && isSupabaseAuthTokenKey(key)) {
        const backup = await readPermanentSessionBackup();
        if (backup?.rawSessionJson) {
          memoryStore.set(key, backup.rawSessionJson);
          safeLocalSet(key, backup.rawSessionJson);
          void mirrorWriteToDurableLayers(key, backup.rawSessionJson);
          return backup.rawSessionJson;
        }
      }

      return null;
    },

    setItem: async (key: string, value: string): Promise<void> => {
      if (!isValidKey(key) || typeof value !== 'string') return;
      memoryStore.set(key, value);
      safeLocalSet(key, value);

      if (isUnconfirmedSignupSessionRaw(value)) {
        return;
      }

      backfilledKeysThisBoot.add(key);
      await mirrorWriteToDurableLayers(key, value);

      const tokens = extractSessionTokensFromRaw(value);
      if (tokens) {
        await persistPermanentSessionBackup(tokens, key, value);
      }
    },

    removeItem: async (key: string): Promise<void> => {
      if (!isValidKey(key)) return;

      // Always allow full cleanup on explicit manual Sign Out, account deletion,
      // or verified Super Admin remote force-logout / device block.
      if (explicitSignOutActive) {
        memoryStore.delete(key);
        backfilledKeysThisBoot.delete(key);
        safeLocalRemove(key);
        await removeFromAllDurableLayers(key);
        return;
      }

      const existing = safeLocalGet(key) ?? memoryStore.get(key) ?? null;

      // Allow clearing temporary unconfirmed signup sessions (Signup OTP flow)
      if (isUnconfirmedSignupSessionRaw(existing)) {
        memoryStore.delete(key);
        safeLocalRemove(key);
        return;
      }

      // ZERO AUTO-LOGOUT POLICY:
      // Never delete a confirmed user's auth token during offline mode, Supabase
      // cold-start wake-up, or temporary token refresh errors. Keep localStorage
      // + IndexedDB + SharedPreferences mirrors intact so automatic recovery succeeds.
      if (existing) {
        const tokens = extractSessionTokensFromRaw(existing);
        if (tokens) {
          persistPermanentSessionBackup(tokens, key, existing);
          return;
        }
      }

      // For non-token auxiliary keys (e.g. PKCE code verifier), allow normal removal
      if (!isSupabaseAuthTokenKey(key)) {
        memoryStore.delete(key);
        safeLocalRemove(key);
        await removeFromAllDurableLayers(key);
      }
    },
  };
}

function isTransientNetworkOrServerError(err: {
  message?: string;
  status?: number;
  name?: string;
} | null | undefined): boolean {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = (err.message || '').toLowerCase();
  if (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('fetch failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('load failed') ||
    msg.includes('connection') ||
    msg.includes('offline')
  ) {
    return true;
  }
  if (err.status && (err.status >= 500 || err.status === 429 || err.status === 0)) {
    return true;
  }
  return false;
}

function isPermanentAccountRevokedError(err: {
  message?: string;
  status?: number;
} | null): boolean {
  if (!err) return false;
  if (isTransientNetworkOrServerError(err)) return false;
  const msg = (err.message || '').toLowerCase();
  // Strictly limit permanent revocation to explicit server account deletion / ban.
  return (
    msg.includes('user_banned') ||
    msg.includes('user from sub claim in jwt does not exist') ||
    msg.includes('user_not_found')
  );
}

function isDeadAuthSessionError(err: {
  message?: string;
  status?: number;
  name?: string;
} | null | undefined): boolean {
  if (!err) return false;
  if (isTransientNetworkOrServerError(err)) return false;
  if (isPermanentAccountRevokedError(err)) return true;
  const name = (err.name || '').toLowerCase();
  const msg = (err.message || '').toLowerCase();
  if (name.includes('authsessionmissing')) return true;
  if (
    msg.includes('invalid refresh token') ||
    msg.includes('refresh token not found') ||
    msg.includes('refresh_token_not_found') ||
    msg.includes('auth session missing') ||
    msg.includes('authsessionmissingerror') ||
    msg.includes('invalid_grant') ||
    msg.includes('already used') ||
    msg.includes('refresh_token_already_used') ||
    msg.includes('session_not_found') ||
    msg.includes('session not found') ||
    msg.includes('token_revoked') ||
    msg.includes('token revoked') ||
    msg.includes('token has expired')
  ) {
    return true;
  }
  return err.status === 400 || err.status === 401 || err.status === 403;
}

/**
 * Single-flight recovery that restores a permanent login session from the mirrored
 * backups (memory -> localStorage -> IndexedDB -> @capacitor/preferences -> native)
 * whenever Supabase reports a missing session without an explicit manual sign-out.
 */
export async function restoreNativeAuthSessionBackup(
  auth: RestorableSupabaseAuth,
  options?: { force?: boolean; refreshIfExpiring?: boolean }
): Promise<{
  restored: boolean;
  offline: boolean;
  permanentlyRevoked: boolean;
  sessionDead: boolean;
  hasBackup: boolean;
}> {
  if (explicitSignOutActive) {
    return {
      restored: false,
      offline: false,
      permanentlyRevoked: false,
      sessionDead: false,
      hasBackup: false,
    };
  }

  if (inFlightRestorePromise) {
    return inFlightRestorePromise;
  }

  const now = Date.now();
  if (!options?.force && now - lastRestoreAttemptAt < 1200) {
    const backupExists = await hasPermanentSessionBackup();
    return {
      restored: false,
      offline: typeof navigator !== 'undefined' && navigator.onLine === false,
      permanentlyRevoked: false,
      sessionDead: false,
      hasBackup: backupExists,
    };
  }
  lastRestoreAttemptAt = now;

  inFlightRestorePromise = (async () => {
    const nativeAdopted = await syncFromLatestNativeAuthTokens();
    await hydrateAuthStorageFromDurableBackups();

    try {
      const latestBackup = nativeAdopted
        ? await readPermanentSessionBackup()
        : null;
      if (nativeAdopted && latestBackup) {
        const adoptedSet = await auth.setSession({
          access_token: latestBackup.access_token,
          refresh_token: latestBackup.refresh_token,
        });
        if (adoptedSet.data.session?.access_token && !adoptedSet.error) {
          if (adoptedSet.data.session.refresh_token) {
            await persistPermanentSessionBackup({
              access_token: adoptedSet.data.session.access_token,
              refresh_token: adoptedSet.data.session.refresh_token,
              expires_at: adoptedSet.data.session.expires_at,
            });
          }
          return {
            restored: true,
            offline: false,
            permanentlyRevoked: false,
            sessionDead: false,
            hasBackup: true,
          };
        }
      }

      const existing = await auth.getSession();
      const activeSession = existing.data.session;
      if (activeSession?.access_token) {
        if (activeSession.refresh_token) {
          persistPermanentSessionBackup({
            access_token: activeSession.access_token,
            refresh_token: activeSession.refresh_token,
            expires_at: activeSession.expires_at,
          });
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const isExpiring =
          typeof activeSession.expires_at === 'number' &&
          activeSession.expires_at <= nowSec + 180;
        const isOnline =
          typeof navigator === 'undefined' || navigator.onLine !== false;
        if (options?.refreshIfExpiring && isExpiring && isOnline) {
          try {
            const refreshed = await auth.refreshSession();
            if (
              refreshed.data.session?.access_token &&
              refreshed.data.session?.refresh_token
            ) {
              persistPermanentSessionBackup({
                access_token: refreshed.data.session.access_token,
                refresh_token: refreshed.data.session.refresh_token,
              });
            }
          } catch {
            // Keep existing session active on transient refresh error
          }
        }
        return {
          restored: true,
          offline: false,
          permanentlyRevoked: false,
          sessionDead: false,
          hasBackup: true,
        };
      }
    } catch {
      // continue to backup lookup
    }

    const backup = await readPermanentSessionBackup();
    if (!backup) {
      const offline =
        typeof navigator !== 'undefined' && navigator.onLine === false;
      return {
        restored: false,
        offline,
        permanentlyRevoked: false,
        sessionDead: !offline,
        hasBackup: false,
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        restored: false,
        offline: true,
        permanentlyRevoked: false,
        sessionDead: false,
        hasBackup: true,
      };
    }

    try {
      const setRes = await auth.setSession({
        access_token: backup.access_token,
        refresh_token: backup.refresh_token,
      });
      if (setRes.data.session?.access_token && !setRes.error) {
        if (setRes.data.session.refresh_token) {
          persistPermanentSessionBackup({
            access_token: setRes.data.session.access_token,
            refresh_token: setRes.data.session.refresh_token,
          });
        }
        return {
          restored: true,
          offline: false,
          permanentlyRevoked: false,
          sessionDead: false,
          hasBackup: true,
        };
      }

      // Before retrying with old refresh_token, check whether a concurrent refresh already succeeded
      const recheck = await auth.getSession().catch(() => null);
      if (recheck?.data?.session?.access_token) {
        if (recheck.data.session.refresh_token) {
          persistPermanentSessionBackup({
            access_token: recheck.data.session.access_token,
            refresh_token: recheck.data.session.refresh_token,
          });
        }
        return {
          restored: true,
          offline: false,
          permanentlyRevoked: false,
          sessionDead: false,
          hasBackup: true,
        };
      }

      const refreshRes = await auth.refreshSession({
        refresh_token: backup.refresh_token,
      });
      if (refreshRes.data.session?.access_token && !refreshRes.error) {
        if (refreshRes.data.session.refresh_token) {
          persistPermanentSessionBackup({
            access_token: refreshRes.data.session.access_token,
            refresh_token: refreshRes.data.session.refresh_token,
          });
        }
        return {
          restored: true,
          offline: false,
          permanentlyRevoked: false,
          sessionDead: false,
          hasBackup: true,
        };
      }

      const permanentlyRevoked =
        isPermanentAccountRevokedError(refreshRes.error) &&
        isPermanentAccountRevokedError(setRes.error);
      const sessionDead =
        permanentlyRevoked ||
        isDeadAuthSessionError(refreshRes.error) ||
        isDeadAuthSessionError(setRes.error);
      return {
        restored: false,
        offline: false,
        permanentlyRevoked,
        sessionDead,
        hasBackup: true,
      };
    } catch (caught) {
      const offline =
        typeof navigator !== 'undefined' && navigator.onLine === false;
      const errObj =
        typeof caught === 'object' && caught !== null
          ? (caught as { message?: string; status?: number; name?: string })
          : { message: String(caught) };
      return {
        restored: false,
        offline,
        permanentlyRevoked: false,
        sessionDead: !offline && isDeadAuthSessionError(errObj),
        hasBackup: true,
      };
    }
  })().finally(() => {
    inFlightRestorePromise = null;
  });

  return inFlightRestorePromise;
}

/**
 * Single-flight (deduplicated) native-aware auth session recovery.
 * Concurrent callers (resume listeners, media uploads, message sends) share the
 * same in-flight promise instead of colliding on single-use refresh tokens or
 * getting blocked by cooldowns during wake-up.
 */
export async function recoverAndSyncAuthSession(
  auth: RestorableSupabaseAuth,
  options?: { force?: boolean; expiryBufferSec?: number }
): Promise<RecoverAndSyncAuthResult> {
  if (explicitSignOutActive) {
    return {
      ok: false,
      accessToken: null,
      offline: false,
      sessionDead: false,
      errorMessage: 'Signed out.',
    };
  }

  const requestedForce = Boolean(options?.force);
  const expiryBufferSec =
    typeof options?.expiryBufferSec === 'number' && options.expiryBufferSec >= 0
      ? options.expiryBufferSec
      : 90;

  if (inFlightRecoverPromise) {
    if (!requestedForce || inFlightRecoverForced) {
      return inFlightRecoverPromise;
    }
    // Wait for the non-forced pass first; if it already produced a fresh token, reuse it.
    const prevResult = await inFlightRecoverPromise;
    if (prevResult.ok && prevResult.accessToken) {
      const nowSec = Math.floor(Date.now() / 1000);
      const expSec = decodeJwtExpSec(prevResult.accessToken) ?? 0;
      if (expSec > nowSec + expiryBufferSec) {
        return prevResult;
      }
    }
  }

  const runRecovery = async (): Promise<RecoverAndSyncAuthResult> => {
    // 1. Always adopt any newer tokens rotated in native Android SharedPreferences first
    //    and sync them into the live supabase-js client via setSession().
    await syncFromLatestNativeAuthTokens();
    const firstRestore = await restoreNativeAuthSessionBackup(auth, {
      force: true,
      refreshIfExpiring: true,
    });

    const readCurrentSession = async () => {
      try {
        const { data } = await auth.getSession();
        return data?.session ?? null;
      } catch {
        return null;
      }
    };

    const sess = await readCurrentSession();
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec =
      typeof sess?.expires_at === 'number' && Number.isFinite(sess.expires_at)
        ? sess.expires_at
        : decodeJwtExpSec(sess?.access_token) ?? 0;

    const needsRefresh =
      requestedForce ||
      !sess?.access_token ||
      !expSec ||
      expSec <= nowSec + expiryBufferSec;

    if (!needsRefresh && sess?.access_token) {
      return {
        ok: true,
        accessToken: sess.access_token,
        offline: false,
        sessionDead: false,
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        accessToken: sess?.access_token ?? null,
        offline: true,
        sessionDead: false,
        errorMessage: 'No internet connection.',
      };
    }

    let refreshError: {
      message?: string;
      status?: number;
      name?: string;
    } | null = null;
    let refreshErrorMsg: string | undefined;
    try {
      const refreshRes = await auth.refreshSession();
      if (!refreshRes.error && refreshRes.data?.session?.access_token) {
        if (refreshRes.data.session.refresh_token) {
          await persistPermanentSessionBackup({
            access_token: refreshRes.data.session.access_token,
            refresh_token: refreshRes.data.session.refresh_token,
            expires_at: refreshRes.data.session.expires_at,
          });
        }
        return {
          ok: true,
          accessToken: refreshRes.data.session.access_token,
          offline: false,
          sessionDead: false,
        };
      }
      refreshError = refreshRes.error;
      refreshErrorMsg =
        refreshRes.error?.message || 'Unable to refresh auth session.';
    } catch (err) {
      refreshError =
        typeof err === 'object' && err !== null
          ? (err as { message?: string; status?: number; name?: string })
          : { message: String(err) };
      refreshErrorMsg =
        err instanceof Error ? err.message : 'Unable to refresh auth session.';
    }

    // Fallback: if refreshSession() failed (e.g., KeepAliveForegroundService already
    // rotated the single-use refresh_token while WebView was asleep), re-adopt from
    // native Android storage and push into supabase-js via setSession().
    await syncFromLatestNativeAuthTokens();
    const secondRestore = await restoreNativeAuthSessionBackup(auth, {
      force: true,
      refreshIfExpiring: false,
    });

    const fallbackSess = await readCurrentSession();
    const fallbackNowSec = Math.floor(Date.now() / 1000);
    const fallbackExpSec =
      typeof fallbackSess?.expires_at === 'number' &&
      Number.isFinite(fallbackSess.expires_at)
        ? fallbackSess.expires_at
        : decodeJwtExpSec(fallbackSess?.access_token) ?? 0;

    if (fallbackSess?.access_token && fallbackExpSec > fallbackNowSec + 15) {
      return {
        ok: true,
        accessToken: fallbackSess.access_token,
        offline: false,
        sessionDead: false,
      };
    }

    const offlineNow =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    const isTransient =
      offlineNow ||
      secondRestore.offline ||
      isTransientNetworkOrServerError(refreshError);
    const isDeadSession =
      !isTransient &&
      (secondRestore.sessionDead ||
        firstRestore.sessionDead ||
        isDeadAuthSessionError(refreshError) ||
        (!fallbackSess?.access_token && !secondRestore.hasBackup));

    if (isDeadSession) {
      const hadPriorAuthState = Boolean(
        sess?.access_token ||
          fallbackSess?.access_token ||
          firstRestore.hasBackup ||
          secondRestore.hasBackup
      );
      await clearNativeAuthSessionBackup().catch(() => undefined);
      if (hadPriorAuthState && typeof window !== 'undefined') {
        try {
          window.dispatchEvent(
            new CustomEvent(AUTH_SESSION_DEAD_EVENT, {
              detail: { message: SESSION_EXPIRED_REDIRECT_MESSAGE },
            })
          );
        } catch {
          // ignore CustomEvent errors in older WebViews
        }
      }
      return {
        ok: false,
        accessToken: null,
        offline: false,
        sessionDead: true,
        errorMessage: SESSION_EXPIRED_REDIRECT_MESSAGE,
      };
    }

    return {
      ok: false,
      accessToken: fallbackSess?.access_token ?? sess?.access_token ?? null,
      offline: offlineNow || secondRestore.offline,
      sessionDead: false,
      errorMessage: refreshErrorMsg,
    };
  };

  inFlightRecoverForced = requestedForce;
  const recoveryPromise = runRecovery().finally(() => {
    if (inFlightRecoverPromise === recoveryPromise) {
      inFlightRecoverPromise = null;
      inFlightRecoverForced = false;
    }
  });
  inFlightRecoverPromise = recoveryPromise;
  return recoveryPromise;
}

/**
 * Silent foreground/resume/network-reconnect token keeper.
 * Refreshes expiring tokens or restores from durable backup without EVER logging out.
 */
export async function silentRefreshSupabaseSession(
  auth: RestorableSupabaseAuth,
  options?: { force?: boolean }
): Promise<boolean> {
  if (explicitSignOutActive) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const now = Date.now();
  if (!options?.force && now - lastSilentRefreshAt < 2500) {
    return false;
  }
  lastSilentRefreshAt = now;

  const result = await recoverAndSyncAuthSession(auth, {
    force: options?.force,
  });
  return result.ok;
}

export function __resetAuthPersistenceForTests(): void {
  explicitSignOutActive = false;
  nativeBridge = null;
  memoryStore.clear();
  backfilledKeysThisBoot.clear();
  idbPromise = null;
  hydratePromise = null;
  inFlightRestorePromise = null;
  inFlightRecoverPromise = null;
  inFlightRecoverForced = false;
  lastRestoreAttemptAt = 0;
  lastSilentRefreshAt = 0;
}
