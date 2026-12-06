export interface NativeAuthStorageBridge {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clear(): Promise<void>;
}

export interface PersistedSessionTokens {
  access_token: string;
  refresh_token: string;
  savedAt: number;
  storageKey?: string;
}

export interface RestorableSupabaseAuth {
  getSession(): Promise<{
    data: { session: { access_token?: string; refresh_token?: string } | null };
  }>;
  setSession(tokens: {
    access_token: string;
    refresh_token: string;
  }): Promise<{
    data: { session: { access_token?: string; user?: unknown } | null };
    error: { message?: string; status?: number } | null;
  }>;
  refreshSession(params?: { refresh_token: string }): Promise<{
    data: { session: { access_token?: string; user?: unknown } | null };
    error: { message?: string; status?: number } | null;
  }>;
}

export const PERMANENT_SESSION_BACKUP_KEY = 'fdc_permanent_session_backup_v1';
const MAX_KEY_LENGTH = 256;

let explicitSignOutActive = false;
let nativeBridge: NativeAuthStorageBridge | null = null;
const memoryStore = new Map<string, string>();
let lastRestoreAttemptAt = 0;

function isValidKey(key: string): boolean {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_KEY_LENGTH;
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
    // WebView quota/privacy mode fallback stays in memory + native SharedPreferences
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
 * When false, transient offline/network refresh failures are blocked from
 * wiping the permanent session backup so users are never silently logged out.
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
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function persistPermanentSessionBackup(
  tokens: { access_token: string; refresh_token: string },
  storageKey?: string
): void {
  const access = (tokens.access_token || '').trim();
  const refresh = (tokens.refresh_token || '').trim();
  if (!access || !refresh) return;
  const serialized = JSON.stringify({
    access_token: access,
    refresh_token: refresh,
    savedAt: Date.now(),
    ...(storageKey ? { storageKey } : {}),
  } satisfies PersistedSessionTokens);
  memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
  safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
  if (nativeBridge) {
    void nativeBridge
      .setItem(PERMANENT_SESSION_BACKUP_KEY, serialized)
      .catch(() => undefined);
  }
}

export async function readPermanentSessionBackup(): Promise<PersistedSessionTokens | null> {
  const mem = parseBackupPayload(
    memoryStore.get(PERMANENT_SESSION_BACKUP_KEY) ?? null
  );
  if (mem) return mem;

  const local = parseBackupPayload(safeLocalGet(PERMANENT_SESSION_BACKUP_KEY));
  if (local) {
    memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, JSON.stringify(local));
    return local;
  }

  if (nativeBridge) {
    try {
      const nativeRaw = await nativeBridge.getItem(PERMANENT_SESSION_BACKUP_KEY);
      const nativeParsed = parseBackupPayload(nativeRaw);
      if (nativeParsed) {
        const serialized = JSON.stringify(nativeParsed);
        memoryStore.set(PERMANENT_SESSION_BACKUP_KEY, serialized);
        safeLocalSet(PERMANENT_SESSION_BACKUP_KEY, serialized);
        return nativeParsed;
      }
    } catch {
      // ignore native bridge error
    }
  }
  return null;
}

export async function clearNativeAuthSessionBackup(): Promise<void> {
  memoryStore.delete(PERMANENT_SESSION_BACKUP_KEY);
  safeLocalRemove(PERMANENT_SESSION_BACKUP_KEY);
  if (nativeBridge) {
    try {
      await nativeBridge.removeItem(PERMANENT_SESSION_BACKUP_KEY);
      await nativeBridge.clear();
    } catch {
      // ignore
    }
  }
}

export function createHybridAuthStorage() {
  return {
    getItem: async (key: string): Promise<string | null> => {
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
      if (nativeBridge) {
        try {
          const nativeVal = await nativeBridge.getItem(key);
          if (nativeVal !== null) {
            memoryStore.set(key, nativeVal);
            safeLocalSet(key, nativeVal);
            return nativeVal;
          }
        } catch {
          // ignore native read failure
        }
      }
      return null;
    },
    setItem: async (key: string, value: string): Promise<void> => {
      if (!isValidKey(key) || typeof value !== 'string') return;
      memoryStore.set(key, value);
      safeLocalSet(key, value);
      if (nativeBridge) {
        try {
          await nativeBridge.setItem(key, value);
        } catch {
          // ignore native write failure
        }
      }
      const tokens = extractSessionTokensFromRaw(value);
      if (tokens) {
        persistPermanentSessionBackup(tokens, key);
      }
    },
    removeItem: async (key: string): Promise<void> => {
      if (!isValidKey(key)) return;
      // Only remove the permanent backup & native SharedPreferences copy when
      // the user explicitly signed out, deleted their account, or was force-logged-out
      // by Super Admin. During transient offline/token-refresh errors, keep the
      // native mirror & backup intact so auto-recovery restores the session seamlessly.
      if (explicitSignOutActive) {
        memoryStore.delete(key);
        safeLocalRemove(key);
        if (nativeBridge) {
          try {
            await nativeBridge.removeItem(key);
          } catch {
            // ignore
          }
        }
        return;
      }

      // Preserve any existing token pair inside backup before Supabase clears its key.
      const existing = safeLocalGet(key) ?? memoryStore.get(key) ?? null;
      if (existing) {
        const tokens = extractSessionTokensFromRaw(existing);
        if (tokens) {
          persistPermanentSessionBackup(tokens, key);
        }
      }
      // Keep localStorage intact when offline so cold-start doesn't lose the session
      const isOffline =
        typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        return;
      }
      memoryStore.delete(key);
      safeLocalRemove(key);
    },
  };
}

function isPermanentInvalidGrantError(err: {
  message?: string;
  status?: number;
} | null): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  if (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('load failed')
  ) {
    return false;
  }
  if (err.status && err.status >= 500) return false;
  if (err.status === 429) return false;
  return (
    msg.includes('user not found') ||
    msg.includes('user_banned') ||
    msg.includes('invalid refresh token: already used') ||
    msg.includes('refresh_token_not_found')
  );
}

/**
 * Attempts to restore a permanent login session from the mirrored backup
 * (memory -> localStorage -> Android SharedPreferences) whenever Supabase
 * reports a missing session without an explicit manual sign-out.
 */
export async function restoreNativeAuthSessionBackup(
  auth: RestorableSupabaseAuth,
  options?: { force?: boolean }
): Promise<{
  restored: boolean;
  offline: boolean;
  permanentlyRevoked: boolean;
}> {
  if (explicitSignOutActive) {
    return { restored: false, offline: false, permanentlyRevoked: false };
  }
  const now = Date.now();
  if (!options?.force && now - lastRestoreAttemptAt < 1500) {
    return { restored: false, offline: false, permanentlyRevoked: false };
  }
  lastRestoreAttemptAt = now;

  try {
    const existing = await auth.getSession();
    if (existing.data.session?.access_token) {
      if (existing.data.session.refresh_token) {
        persistPermanentSessionBackup({
          access_token: existing.data.session.access_token,
          refresh_token: existing.data.session.refresh_token,
        });
      }
      return { restored: true, offline: false, permanentlyRevoked: false };
    }
  } catch {
    // continue to backup lookup
  }

  const backup = await readPermanentSessionBackup();
  if (!backup) {
    const offline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    return { restored: false, offline, permanentlyRevoked: false };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { restored: false, offline: true, permanentlyRevoked: false };
  }

  try {
    const setRes = await auth.setSession({
      access_token: backup.access_token,
      refresh_token: backup.refresh_token,
    });
    if (setRes.data.session?.access_token && !setRes.error) {
      return { restored: true, offline: false, permanentlyRevoked: false };
    }
    const refreshRes = await auth.refreshSession({
      refresh_token: backup.refresh_token,
    });
    if (refreshRes.data.session?.access_token && !refreshRes.error) {
      return { restored: true, offline: false, permanentlyRevoked: false };
    }
    const permanentlyRevoked =
      isPermanentInvalidGrantError(refreshRes.error) &&
      isPermanentInvalidGrantError(setRes.error);
    return {
      restored: false,
      offline: false,
      permanentlyRevoked,
    };
  } catch {
    return {
      restored: false,
      offline: typeof navigator !== 'undefined' && navigator.onLine === false,
      permanentlyRevoked: false,
    };
  }
}

export function __resetAuthPersistenceForTests(): void {
  explicitSignOutActive = false;
  nativeBridge = null;
  memoryStore.clear();
  lastRestoreAttemptAt = 0;
}
