import { Preferences } from '@capacitor/preferences';
import {
  getNativeDeviceHardwareInfo,
  isNativeAndroidApk,
  isNativeCapacitorPlatform,
  isWebPwaStandalone,
} from './capacitorBridge';
import { isSchemaMissingError, supabase, UserDeviceRecord } from './supabase';

const INSTALL_DEVICE_UUID_KEY = 'fdc_install_device_uuid';
const BROWSER_DEVICE_UUID_KEY = 'fdc_browser_device_uuid';
const SESSION_LOGIN_MS_PREFIX = 'fdc_device_login_ms_';

interface NavigatorHighEntropyValues {
  model?: string;
  platform?: string;
  platformVersion?: string;
}

interface NavigatorUADataLike {
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (
    hints: string[]
  ) => Promise<NavigatorHighEntropyValues>;
}

export interface DetectedDeviceEnv {
  deviceType: string;
  baseType: 'Mobile' | 'Desktop';
  model: string | null;
  brand?: string | null;
  exactModel?: string | null;
  androidId?: string | null;
  androidSdkInt?: number | null;
  networkOperator?: string | null;
  os: string;
  browser: string;
  userAgent: string;
}

export interface DeviceDisplayInfo {
  baseType: 'Mobile' | 'Desktop';
  isDesktop: boolean;
  modelName: string | null;
  listLabel: string;
  detailValue: string;
}

export interface IpGeoSnapshot {
  ipAddress: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  networkIsp: string | null;
  connectionType: string | null;
  signalQuality: 'great' | 'decent' | 'poor';
  locationSource: string;
}

const STRICT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GENERIC_DEVICE_ID_BLACKLIST = new Set([
  'unknown',
  'default',
  'none',
  'null',
  'undefined',
  'n/a',
  'na',
  'android',
  'ios',
  'web',
  'webview',
  'browser',
  'mobile',
  'desktop',
  'device',
  'server-device',
  'ephemeral-device',
  'anonymous',
  'guest',
  'fallback',
  'temp',
  'test',
  'localhost',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
]);

/**
 * Returns true ONLY for a genuine non-generic, non-hardware-only installation UUID.
 * Rejects placeholders ("unknown", "default", "ephemeral-device", nil UUID) as well as
 * legacy pure hardware SHA-256 / deterministic fallback hashes (`fp_...` or bare hex strings).
 */
export function isValidUniqueInstallDeviceId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 36) return false;
  const lower = trimmed.toLowerCase();
  if (GENERIC_DEVICE_ID_BLACKLIST.has(lower)) return false;
  if (/^fp_[0-9a-f]+_[0-9a-f]+$/i.test(trimmed)) return false;
  if (/^(.)\1+$/i.test(lower.replace(/-/g, ''))) return false;
  return STRICT_UUID_REGEX.test(trimmed);
}

export function generateUniqueInstallUuid(): string {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().toLowerCase();
    }
    if (typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      // RFC 4122 version 4 & variant 1 bits
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
        ''
      );
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
  // CSPRNG-less last-resort RFC-4122 v4 format (still unique per call, never a static fallback string)
  const template = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx';
  let seed = Date.now() ^ Math.floor(Math.random() * 0x100000000);
  return template.replace(/[xy]/g, (c) => {
    seed = (seed + Math.floor(Math.random() * 16)) % 16;
    const v = c === 'x' ? seed : (seed & 0x3) | 0x8;
    return v.toString(16);
  });
}

let inMemoryInstallDeviceUuid: string | null = null;
let installUuidHydrationPromise: Promise<string> | null = null;

function readLocalStorageInstallUuid(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const primary = window.localStorage.getItem(INSTALL_DEVICE_UUID_KEY);
    if (isValidUniqueInstallDeviceId(primary)) {
      return primary.trim().toLowerCase();
    }
    // Seamlessly migrate valid legacy UUIDs so existing trusted devices stay recognized
    const legacy = window.localStorage.getItem(BROWSER_DEVICE_UUID_KEY);
    if (isValidUniqueInstallDeviceId(legacy)) {
      const normalized = legacy.trim().toLowerCase();
      try {
        window.localStorage.setItem(INSTALL_DEVICE_UUID_KEY, normalized);
      } catch {
        // ignore storage quota errors
      }
      return normalized;
    }
  } catch {
    // ignore storage access errors (private browsing, etc.)
  }
  return null;
}

function writeLocalStorageInstallUuid(uuid: string): void {
  if (typeof window === 'undefined' || !isValidUniqueInstallDeviceId(uuid)) {
    return;
  }
  try {
    window.localStorage.setItem(INSTALL_DEVICE_UUID_KEY, uuid);
    window.localStorage.setItem(BROWSER_DEVICE_UUID_KEY, uuid);
  } catch {
    // ignore storage access errors
  }
}

async function readCapacitorPreferencesInstallUuid(): Promise<string | null> {
  try {
    const res = await Preferences.get({ key: INSTALL_DEVICE_UUID_KEY });
    if (isValidUniqueInstallDeviceId(res?.value)) {
      return res.value.trim().toLowerCase();
    }
    const legacyRes = await Preferences.get({ key: BROWSER_DEVICE_UUID_KEY });
    if (isValidUniqueInstallDeviceId(legacyRes?.value)) {
      return legacyRes.value.trim().toLowerCase();
    }
  } catch {
    // Non-fatal: Preferences may be unavailable in restricted SSR/test runtimes
  }
  return null;
}

async function writeCapacitorPreferencesInstallUuid(uuid: string): Promise<void> {
  if (!isValidUniqueInstallDeviceId(uuid)) return;
  try {
    await Preferences.set({ key: INSTALL_DEVICE_UUID_KEY, value: uuid });
  } catch {
    // Non-fatal
  }
}

/**
 * Resolves the truly unique per-installation persistent UUID from Capacitor `Preferences`
 * and `localStorage`, generating a fresh `crypto.randomUUID()` on first launch and mirroring
 * it to both stores so it survives WebView cache clears on Android APK.
 */
export async function getOrCreatePersistentInstallDeviceId(): Promise<string> {
  if (installUuidHydrationPromise) {
    return installUuidHydrationPromise;
  }

  const run = (async (): Promise<string> => {
    // 1. Native-durable Capacitor Preferences first (survives Android WebView cache clears)
    const fromPrefs = await readCapacitorPreferencesInstallUuid();
    if (fromPrefs) {
      inMemoryInstallDeviceUuid = fromPrefs;
      writeLocalStorageInstallUuid(fromPrefs);
      return fromPrefs;
    }

    // 2. Existing valid UUID in localStorage (preserves already-trusted devices on upgrade)
    const fromLocal = readLocalStorageInstallUuid();
    if (fromLocal) {
      inMemoryInstallDeviceUuid = fromLocal;
      writeLocalStorageInstallUuid(fromLocal);
      await writeCapacitorPreferencesInstallUuid(fromLocal);
      return fromLocal;
    }

    // 3. Reuse in-memory UUID if generated earlier in this same session before hydration finished
    if (isValidUniqueInstallDeviceId(inMemoryInstallDeviceUuid)) {
      const existingMem = inMemoryInstallDeviceUuid.toLowerCase();
      writeLocalStorageInstallUuid(existingMem);
      await writeCapacitorPreferencesInstallUuid(existingMem);
      return existingMem;
    }

    // 4. First launch on this installation: generate a brand-new RFC-4122 UUID
    const created = generateUniqueInstallUuid();
    inMemoryInstallDeviceUuid = created;
    writeLocalStorageInstallUuid(created);
    await writeCapacitorPreferencesInstallUuid(created);
    return created;
  })();

  installUuidHydrationPromise = run;
  try {
    return await run;
  } finally {
    installUuidHydrationPromise = null;
  }
}

export function getOrCreateBrowserDeviceId(): string {
  if (isValidUniqueInstallDeviceId(inMemoryInstallDeviceUuid)) {
    return inMemoryInstallDeviceUuid;
  }
  const fromLocal = readLocalStorageInstallUuid();
  if (fromLocal) {
    inMemoryInstallDeviceUuid = fromLocal;
    void writeCapacitorPreferencesInstallUuid(fromLocal);
    return fromLocal;
  }
  const created = generateUniqueInstallUuid();
  inMemoryInstallDeviceUuid = created;
  writeLocalStorageInstallUuid(created);
  void writeCapacitorPreferencesInstallUuid(created);
  return created;
}

// Early background hydration on app boot so native Capacitor Preferences UUID takes precedence
if (typeof window !== 'undefined') {
  void readCapacitorPreferencesInstallUuid()
    .then((prefUuid) => {
      if (prefUuid) {
        inMemoryInstallDeviceUuid = prefUuid;
        writeLocalStorageInstallUuid(prefUuid);
      }
    })
    .catch(() => undefined);
}

export function recordDeviceSessionLoginMs(
  userId: string,
  timestampMs = Date.now()
): number {
  if (typeof window === 'undefined' || !userId) return timestampMs;
  try {
    window.localStorage.setItem(
      `${SESSION_LOGIN_MS_PREFIX}${userId}`,
      String(timestampMs)
    );
  } catch {
    // ignore storage errors
  }
  if (isNativeCapacitorPlatform()) {
    void Preferences.set({
      key: `${SESSION_LOGIN_MS_PREFIX}${userId}`,
      value: String(timestampMs),
    }).catch(() => undefined);
  }
  return timestampMs;
}

export function getDeviceSessionLoginMs(userId: string): number {
  if (typeof window === 'undefined' || !userId) return Date.now();
  try {
    const raw = window.localStorage.getItem(
      `${SESSION_LOGIN_MS_PREFIX}${userId}`
    );
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    // Initialize once for already-active sessions so subsequent force_logout_at timestamps compare cleanly
    return recordDeviceSessionLoginMs(userId, Date.now());
  } catch {
    return Date.now();
  }
}

export async function readDurableDeviceSessionLoginMs(
  userId: string
): Promise<number> {
  if (typeof window === 'undefined' || !userId) return Date.now();
  try {
    const rawLocal = window.localStorage.getItem(
      `${SESSION_LOGIN_MS_PREFIX}${userId}`
    );
    const parsedLocal = rawLocal ? Number(rawLocal) : NaN;
    if (Number.isFinite(parsedLocal) && parsedLocal > 0) {
      return parsedLocal;
    }
    if (isNativeCapacitorPlatform()) {
      const prefRes = await Preferences.get({
        key: `${SESSION_LOGIN_MS_PREFIX}${userId}`,
      }).catch(() => ({ value: null }));
      const parsedPref = prefRes?.value ? Number(prefRes.value) : NaN;
      if (Number.isFinite(parsedPref) && parsedPref > 0) {
        try {
          window.localStorage.setItem(
            `${SESSION_LOGIN_MS_PREFIX}${userId}`,
            String(parsedPref)
          );
        } catch {
          // ignore
        }
        return parsedPref;
      }
    }
  } catch {
    // ignore
  }
  return recordDeviceSessionLoginMs(userId, Date.now());
}

export function clearDeviceSessionLoginMs(userId?: string | null): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.removeItem(`${SESSION_LOGIN_MS_PREFIX}${userId}`);
  } catch {
    // ignore storage errors
  }
  if (isNativeCapacitorPlatform()) {
    void Preferences.remove({
      key: `${SESSION_LOGIN_MS_PREFIX}${userId}`,
    }).catch(() => undefined);
  }
}

const REGISTERED_DEVICE_OWNERS_KEY = 'fdc_registered_device_owners_v1';
const NEW_DEVICE_VIDEO_SUBMITTED_PREFIX = 'fdc_new_device_video_submitted_v1_';

export interface DeviceFingerprintBundle {
  deviceId: string;
  /** Deprecated: always empty so shared canvas/screen/WebGL hardware hashes never collide across distinct phones. */
  hardwareFingerprint: string;
  /** Unique persistent per-installation UUID (stored in Capacitor Preferences + localStorage). */
  deviceFingerprint: string;
}

let cachedFingerprintBundle: DeviceFingerprintBundle | null = null;

export async function getPersistentDeviceFingerprints(): Promise<DeviceFingerprintBundle> {
  const deviceId = await getOrCreatePersistentInstallDeviceId();
  if (
    cachedFingerprintBundle &&
    cachedFingerprintBundle.deviceId === deviceId &&
    cachedFingerprintBundle.deviceFingerprint === deviceId
  ) {
    return cachedFingerprintBundle;
  }

  cachedFingerprintBundle = {
    deviceId,
    hardwareFingerprint: '',
    deviceFingerprint: deviceId,
  };
  return cachedFingerprintBundle;
}

interface LocalRegisteredDeviceEntry {
  deviceId?: string;
  deviceFingerprint: string;
  hardwareFingerprint?: string;
  email: string;
  phone?: string;
  userId?: string | null;
  isApproved?: boolean;
  recordedAt: string;
}

function normalizePhoneDigits(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/\D+/g, '');
}

function readLocalRegisteredDeviceOwners(): LocalRegisteredDeviceEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(REGISTERED_DEVICE_OWNERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    // Filter out legacy shared hardware-only entries so they can never cause false blocks
    return (parsed as LocalRegisteredDeviceEntry[]).filter((entry) => {
      if (!entry || typeof entry !== 'object') return false;
      const candidateId = entry.deviceId || entry.deviceFingerprint;
      return isValidUniqueInstallDeviceId(candidateId);
    });
  } catch {
    return [];
  }
}

export function clearLocalDeviceOwnerLock(targetDeviceId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!targetDeviceId) {
      window.localStorage.removeItem(REGISTERED_DEVICE_OWNERS_KEY);
      return;
    }
    const cleanTarget = targetDeviceId.trim().toLowerCase();
    const existing = readLocalRegisteredDeviceOwners();
    const next = existing.filter((entry) => {
      const entryId = (entry.deviceId || entry.deviceFingerprint || '')
        .trim()
        .toLowerCase();
      return entryId !== cleanTarget;
    });
    if (next.length === 0) {
      window.localStorage.removeItem(REGISTERED_DEVICE_OWNERS_KEY);
    } else {
      window.localStorage.setItem(
        REGISTERED_DEVICE_OWNERS_KEY,
        JSON.stringify(next)
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function recordDeviceOwnerLocally(params: {
  deviceId?: string;
  deviceFingerprint: string;
  hardwareFingerprint?: string;
  email?: string | null;
  phone?: string | null;
  userId?: string | null;
  isApproved?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const installId = (params.deviceId || params.deviceFingerprint || '')
    .trim()
    .toLowerCase();
  if (!isValidUniqueInstallDeviceId(installId)) return;
  const cleanEmail = (params.email || '').trim().toLowerCase();
  const cleanPhone = normalizePhoneDigits(params.phone);
  if (!cleanEmail && !params.userId) return;
  try {
    const existing = readLocalRegisteredDeviceOwners();
    const prevSame = existing.find(
      (entry) =>
        (entry.deviceId || entry.deviceFingerprint).toLowerCase() ===
          installId &&
        ((cleanEmail && entry.email === cleanEmail) ||
          (params.userId && entry.userId === params.userId))
    );
    const filtered = existing.filter(
      (entry) =>
        !(
          (entry.deviceId || entry.deviceFingerprint).toLowerCase() ===
            installId &&
          ((cleanEmail && entry.email === cleanEmail) ||
            (params.userId && entry.userId === params.userId))
        )
    );
    const resolvedApproved =
      typeof params.isApproved === 'boolean'
        ? params.isApproved
        : Boolean(prevSame?.isApproved);
    const next: LocalRegisteredDeviceEntry[] = [
      {
        deviceId: installId,
        deviceFingerprint: installId,
        email: cleanEmail,
        phone: cleanPhone || undefined,
        userId: params.userId ?? null,
        isApproved: resolvedApproved,
        recordedAt: new Date().toISOString(),
      },
      ...filtered,
    ].slice(0, 10);
    window.localStorage.setItem(
      REGISTERED_DEVICE_OWNERS_KEY,
      JSON.stringify(next)
    );
  } catch {
    // ignore storage errors
  }
}

export interface EvaluateSignupDeviceLockParams {
  deviceId: string;
  dbMatched: boolean | null;
  attemptedEmail?: string | null;
  attemptedPhone?: string | null;
  localOwners: ReadonlyArray<{
    deviceId?: string;
    deviceFingerprint: string;
    email?: string;
    phone?: string;
    isApproved?: boolean;
  }>;
}

/**
 * Pure decision function for signup device lock enforcement:
 * - Never matches generic/fallback strings or pure hardware hashes.
 * - Never blocks when DB confirms this exact unique installation UUID has no active approved owner.
 * - Only blocks when this exact installation UUID is linked to an active approved account.
 * - Avoids false blocks on unapproved/pending local attempts or when entering a brand-new email/phone
 *   without an active approved owner bound to this unique installation UUID.
 */
export function evaluateSignupDeviceLockDecision(
  params: EvaluateSignupDeviceLockParams
): { isRegistered: boolean; source: 'database' | 'local' | 'none' } {
  if (!isValidUniqueInstallDeviceId(params.deviceId)) {
    return { isRegistered: false, source: 'none' };
  }
  const cleanId = params.deviceId.trim().toLowerCase();
  const cleanEmail = (params.attemptedEmail || '').trim().toLowerCase();
  const cleanPhone = normalizePhoneDigits(params.attemptedPhone);

  const matchingInstallEntries = params.localOwners.filter((entry) => {
    const entryId = (entry.deviceId || entry.deviceFingerprint || '')
      .trim()
      .toLowerCase();
    return isValidUniqueInstallDeviceId(entryId) && entryId === cleanId;
  });
  const approvedLocalOwner = matchingInstallEntries.find(
    (entry) => entry.isApproved === true
  );
  const onlyUnapprovedLocalAttempts =
    matchingInstallEntries.length > 0 && !approvedLocalOwner;

  const isSameAccountIdentity = (entry: {
    email?: string;
    phone?: string;
  }): boolean => {
    const entryEmail = (entry.email || '').trim().toLowerCase();
    const entryPhone = normalizePhoneDigits(entry.phone);
    if (cleanEmail && entryEmail && entryEmail === cleanEmail) return true;
    if (
      cleanPhone.length >= 7 &&
      entryPhone.length >= 7 &&
      entryPhone === cleanPhone
    ) {
      return true;
    }
    return false;
  };

  if (params.dbMatched === false) {
    // Database explicitly confirmed this exact unique installation UUID is free (e.g. new phone or admin reset lock)
    return { isRegistered: false, source: 'none' };
  }

  if (params.dbMatched === true) {
    // If local state proves only an unapproved/pending signup attempt occurred on this exact install
    // (before DB RPC migration filters verification_status = 'verified'), don't falsely block a new email/phone
    if (onlyUnapprovedLocalAttempts) {
      const retriesNewIdentity = matchingInstallEntries.every(
        (entry) => !isSameAccountIdentity(entry)
      );
      if (retriesNewIdentity && (cleanEmail || cleanPhone.length >= 7)) {
        return { isRegistered: false, source: 'none' };
      }
    }
    if (approvedLocalOwner && isSameAccountIdentity(approvedLocalOwner)) {
      return { isRegistered: false, source: 'none' };
    }
    return { isRegistered: true, source: 'database' };
  }

  // DB check unavailable/errored: only block if this exact installation UUID has a confirmed approved owner locally
  if (approvedLocalOwner && !isSameAccountIdentity(approvedLocalOwner)) {
    return { isRegistered: true, source: 'local' };
  }

  return { isRegistered: false, source: 'none' };
}

export async function checkDeviceAlreadyRegisteredForAnotherAccount(params?: {
  email?: string | null;
  phone?: string | null;
}): Promise<{
  isRegistered: boolean;
  deviceId: string;
  deviceFingerprint: string;
  hardwareFingerprint: string;
  source: 'database' | 'local' | 'none';
}> {
  const { deviceId, deviceFingerprint } =
    await getPersistentDeviceFingerprints();

  if (!isValidUniqueInstallDeviceId(deviceId)) {
    return {
      isRegistered: false,
      deviceId,
      deviceFingerprint,
      hardwareFingerprint: '',
      source: 'none',
    };
  }

  let dbMatched: boolean | null = null;
  try {
    // IMPORTANT: Pass p_hardware_fingerprint: null so even unmigrated live RPCs NEVER
    // collide on shared Android WebView canvas/screen/hardware hashes across distinct phones.
    const { data, error } = await supabase.rpc('check_device_clone_registration', {
      p_device_fingerprint: deviceId,
      p_hardware_fingerprint: null,
    });
    if (!error && typeof data === 'boolean') {
      dbMatched = data;
      if (data === false) {
        // Super Admin may have cleared/reset this device lock in DB — clear any stale local cache
        clearLocalDeviceOwnerLock(deviceId);
      }
    }
  } catch {
    dbMatched = null;
  }

  const localOwners = readLocalRegisteredDeviceOwners();
  const decision = evaluateSignupDeviceLockDecision({
    deviceId,
    dbMatched,
    attemptedEmail: params?.email,
    attemptedPhone: params?.phone,
    localOwners,
  });

  return {
    isRegistered: decision.isRegistered,
    deviceId,
    deviceFingerprint: deviceId,
    hardwareFingerprint: '',
    source: decision.source,
  };
}

export function markNewDeviceVideoSubmittedLocally(
  userId: string,
  deviceId: string
): void {
  if (typeof window === 'undefined' || !userId || !deviceId) return;
  try {
    window.localStorage.setItem(
      `${NEW_DEVICE_VIDEO_SUBMITTED_PREFIX}${userId}_${deviceId}`,
      new Date().toISOString()
    );
  } catch {
    // ignore storage errors
  }
}

export function isNewDeviceVideoSubmittedLocally(
  userId: string,
  deviceId: string
): boolean {
  if (typeof window === 'undefined' || !userId || !deviceId) return false;
  try {
    return Boolean(
      window.localStorage.getItem(
        `${NEW_DEVICE_VIDEO_SUBMITTED_PREFIX}${userId}_${deviceId}`
      )
    );
  } catch {
    return false;
  }
}

export function clearNewDeviceVideoSubmittedLocally(
  userId: string,
  deviceId: string
): void {
  if (typeof window === 'undefined' || !userId || !deviceId) return;
  try {
    window.localStorage.removeItem(
      `${NEW_DEVICE_VIDEO_SUBMITTED_PREFIX}${userId}_${deviceId}`
    );
  } catch {
    // ignore storage errors
  }
}

const ONEPLUS_MODEL_PATTERN =
  /^(?:in20\d{2}|le21\d{2}|ne22\d{2}|dn21\d{2}|iv22\d{2}|gm19\d{2}|hd19\d{2}|kb20\d{2}|ac20\d{2}|eb21\d{2}|mt21\d{2}|pj[a-z]\d+|opd\d+|cph2413|cph2415|cph2447|cph2449|cph2467|cph2491|cph2493|cph2515|cph2581|cph2583|cph2585|cph2609|cph2611|cph2613|cph2621|cph2645|cph2653|cph2663|cph2691)$/i;

function isIgnoredModelToken(token: string): boolean {
  const lower = token.trim().toLowerCase();
  if (!lower || lower.length < 2) return true;
  if (
    lower === 'k' ||
    lower === 'u' ||
    lower === 'wv' ||
    lower === 'linux' ||
    lower === 'android' ||
    lower === 'mobile' ||
    lower === 'tablet' ||
    lower === 'unknown' ||
    lower === 'generic' ||
    lower === 'sdk_gphone' ||
    lower === 'android sdk built for x86'
  ) {
    return true;
  }
  if (/^android\s*[\d.]+$/i.test(lower)) return true;
  if (/^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(lower)) return true;
  return false;
}

function extractRawModelFromUserAgent(
  ua: string,
  treatMacAsIpad = false
): string | null {
  if (!ua) return null;
  if (/\bipad\b/i.test(ua) || (treatMacAsIpad && /macintosh/i.test(ua))) {
    return 'iPad';
  }
  if (/\biphone\b/i.test(ua)) return 'iPhone';
  if (/\bipod\b/i.test(ua)) return 'iPod';

  const parenMatch = ua.match(/\(([^)]+)\)/);
  if (!parenMatch) return null;

  const segments = parenMatch[1]
    .split(';')
    .map((s) =>
      s
        .replace(/\s+Build\/.*$/i, '')
        .replace(/\s+MIUI\/.*$/i, '')
        .trim()
    )
    .filter(Boolean);

  for (const seg of segments) {
    if (isIgnoredModelToken(seg)) continue;
    // Skip Windows/macOS/ChromeOS tokens
    if (/^(?:windows nt|win64|wow64|mac os x|intel mac|macintosh|x11|cros)/i.test(seg)) {
      continue;
    }
    return seg;
  }

  return null;
}

export function normalizePhoneBrandAndModel(
  rawModel: string | null | undefined,
  ua: string,
  treatMacAsIpad = false
): string | null {
  const cleanedRaw = (rawModel || '')
    .replace(/\s+Build\/.*$/i, '')
    .replace(/\s+MIUI\/.*$/i, '')
    .trim();

  const candidate =
    cleanedRaw && !isIgnoredModelToken(cleanedRaw)
      ? cleanedRaw
      : extractRawModelFromUserAgent(ua, treatMacAsIpad);

  if (!candidate || isIgnoredModelToken(candidate)) {
    return null;
  }

  // Apple devices
  if (/^ipad$/i.test(candidate)) return 'iPad';
  if (/^iphone$/i.test(candidate)) return 'iPhone';
  if (/^ipod$/i.test(candidate)) return 'iPod';

  // OnePlus
  if (/oneplus/i.test(candidate)) {
    return candidate.replace(/oneplus/gi, 'OnePlus').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (ONEPLUS_MODEL_PATTERN.test(candidate)) {
    return `OnePlus ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Vivo / iQOO
  if (/iqoo/i.test(candidate)) {
    return candidate.replace(/iqoo/gi, 'iQOO').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^i\d{4}[a-z]?$/i.test(candidate)) {
    return `iQOO ${candidate.toUpperCase()}`.slice(0, 48);
  }
  if (/\bvivo\b/i.test(candidate)) {
    return candidate.replace(/\bvivo\b/gi, 'Vivo').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^(?:v\d{4}[a-z]?|pd\d{4}[a-z]?)$/i.test(candidate)) {
    return `Vivo ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Xiaomi / Redmi / POCO
  if (/redmi/i.test(candidate)) {
    return candidate.replace(/redmi/gi, 'Redmi').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/poco/i.test(candidate)) {
    return candidate.replace(/poco/gi, 'POCO').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/xiaomi/i.test(candidate)) {
    return candidate.replace(/xiaomi/gi, 'Xiaomi').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^mi\s+/i.test(candidate)) {
    return `Xiaomi ${candidate}`.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^(?:m\d{4}[a-z]\d+[a-z]?|2\d{6}[a-z]{1,3})$/i.test(candidate)) {
    return `Xiaomi ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Samsung
  if (/samsung/i.test(candidate)) {
    return candidate
      .replace(/samsung/gi, 'Samsung')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
  }
  if (/galaxy/i.test(candidate)) {
    return `Samsung ${candidate}`.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^(?:sm-[a-z]\d+[a-z0-9]*|gt-[a-z]\d+|sc-\d+[a-z]*)$/i.test(candidate)) {
    return `Samsung ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Realme
  if (/realme/i.test(candidate)) {
    return candidate.replace(/realme/gi, 'Realme').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^rmx\d{4}[a-z0-9]*$/i.test(candidate)) {
    return `Realme ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // OPPO (canonical uppercase brand matching Android Build.BRAND formatting)
  if (/oppo/i.test(candidate)) {
    return candidate.replace(/oppo/gi, 'OPPO').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^(?:cph\d{4}|pg[a-z]\d{2}|pe[a-z]\d{2}|ph[a-z]\d{2}|p[a-z]m\d{2})$/i.test(candidate)) {
    return `OPPO ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Google Pixel
  if (/^pixel/i.test(candidate)) {
    return `Google ${candidate}`.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/pixel/i.test(candidate)) {
    return candidate.replace(/google/gi, 'Google').replace(/\s+/g, ' ').trim().slice(0, 48);
  }

  // Nothing
  if (/nothing/i.test(candidate)) {
    return candidate.replace(/nothing/gi, 'Nothing').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^(?:a059|a063|a065|a142|ain\d+)$/i.test(candidate)) {
    return `Nothing ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Motorola
  if (/motorola/i.test(candidate)) {
    return candidate.replace(/motorola/gi, 'Motorola').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^moto/i.test(candidate)) {
    return `Motorola ${candidate}`.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  if (/^xt\d{4}/i.test(candidate)) {
    return `Motorola ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Other recognizable brands (aligned with Android native DeviceHardwareInfoPlugin)
  if (/^nokia/i.test(candidate)) return candidate.replace(/^nokia/i, 'Nokia').slice(0, 48);
  if (/^honor/i.test(candidate)) return candidate.replace(/^honor/i, 'HONOR').slice(0, 48);
  if (/^huawei/i.test(candidate)) return candidate.replace(/^huawei/i, 'Huawei').slice(0, 48);
  if (/^infinix/i.test(candidate)) return candidate.replace(/^infinix/i, 'Infinix').slice(0, 48);
  if (/^tecno/i.test(candidate)) return candidate.replace(/^tecno/i, 'TECNO').slice(0, 48);
  if (/^itel/i.test(candidate)) return candidate.replace(/^itel/i, 'Itel').slice(0, 48);
  if (/^asus/i.test(candidate)) return candidate.replace(/^asus/i, 'ASUS').slice(0, 48);
  if (/^sony/i.test(candidate)) return candidate.replace(/^sony/i, 'Sony').slice(0, 48);

  return candidate.replace(/\s+/g, ' ').trim().slice(0, 48);
}

const KNOWN_PHONE_BRANDS = [
  'OnePlus',
  'OPPO',
  'Nothing',
  'Samsung',
  'Xiaomi',
  'Redmi',
  'POCO',
  'Vivo',
  'iQOO',
  'Realme',
  'Google',
  'Motorola',
  'Nokia',
  'HONOR',
  'Huawei',
  'Infinix',
  'TECNO',
  'Itel',
  'ASUS',
  'Lenovo',
  'Sony',
  'LG',
];

/**
 * Extracts consistent `brand` and `exactModel` values for both Web PWA and Native Android APK
 * so `user_devices.device_brand` and `user_devices.device_model` stay populated uniformly.
 */
export function extractBrandAndModelParts(
  resolvedLabel: string | null | undefined,
  explicitBrand?: string | null,
  explicitModel?: string | null
): { brand: string | null; exactModel: string | null } {
  const cleanBrand = (explicitBrand || '').replace(/\s+/g, ' ').trim() || null;
  const cleanModel = (explicitModel || '').replace(/\s+/g, ' ').trim() || null;
  if (cleanBrand && cleanModel) {
    const modelNoBrand = cleanModel.toLowerCase().startsWith(cleanBrand.toLowerCase())
      ? cleanModel.slice(cleanBrand.length).trim() || cleanModel
      : cleanModel;
    return { brand: cleanBrand, exactModel: modelNoBrand };
  }

  const label = (resolvedLabel || '').replace(/\s+/g, ' ').trim();
  if (!label || /^(?:mobile|desktop|iphone|ipad|ipod)$/i.test(label)) {
    return { brand: cleanBrand, exactModel: cleanModel };
  }

  for (const known of KNOWN_PHONE_BRANDS) {
    if (label.toLowerCase().startsWith(`${known.toLowerCase()} `)) {
      const rest = label.slice(known.length).trim();
      return {
        brand: cleanBrand || known,
        exactModel: cleanModel || rest || null,
      };
    }
  }

  const firstSpace = label.indexOf(' ');
  if (firstSpace > 0) {
    return {
      brand: cleanBrand || label.slice(0, firstSpace).trim(),
      exactModel: cleanModel || label.slice(firstSpace + 1).trim() || null,
    };
  }

  return {
    brand: cleanBrand,
    exactModel: cleanModel || label,
  };
}

const GENERIC_CANONICAL_PHONE_KEYS = new Set([
  'mobile',
  'desktop',
  'tablet',
  'android',
  'ios',
  'iphone',
  'ipad',
  'ipod',
  'unknown',
  'generic',
  'browser',
  'webview',
  'k',
  'u',
  'wv',
  'linux',
]);

/**
 * Case-insensitive normalizer strictly for hardware telemetry tokens (brand/model/type/android_id).
 * Strips whitespace, hyphens, and underscores. Never used for passwords or auth credentials.
 */
export function normalizeHardwareToken(raw: string | null | undefined): string {
  return (raw || '').trim().toLowerCase().replace(/[\s\-_]+/g, '');
}

export function extractCanonicalPhoneKeys(input: {
  device_brand?: string | null;
  device_model?: string | null;
  device_type?: string | null;
  user_agent?: string | null;
}): {
  brandKey: string | null;
  modelKey: string | null;
  fullKey: string | null;
} {
  let rawModel = (input.device_model || '').replace(/\s+Build\/.*$/i, '').replace(/\s+MIUI\/.*$/i, '').trim();
  if (!rawModel && input.device_type) {
    const paren = input.device_type.match(/\(([^)]+)\)/);
    rawModel = (paren ? paren[1] : input.device_type).trim();
  }
  if (!rawModel && input.user_agent) {
    rawModel = normalizePhoneBrandAndModel(null, input.user_agent, false) || '';
  }

  let cleanKey = normalizeHardwareToken(rawModel);
  if (!cleanKey || GENERIC_CANONICAL_PHONE_KEYS.has(cleanKey)) {
    return { brandKey: null, modelKey: null, fullKey: null };
  }

  const brandKeyRaw = normalizeHardwareToken(input.device_brand);
  let brandKey: string | null = brandKeyRaw || null;

  let modelKey = cleanKey;
  if (brandKey && modelKey.startsWith(brandKey) && modelKey.length - brandKey.length >= 2) {
    modelKey = modelKey.slice(brandKey.length);
  } else {
    for (const known of KNOWN_PHONE_BRANDS) {
      const k = normalizeHardwareToken(known);
      if (modelKey.startsWith(k) && modelKey.length - k.length >= 2) {
        if (!brandKey) brandKey = k;
        modelKey = modelKey.slice(k.length);
        break;
      }
    }
  }

  if (!modelKey || GENERIC_CANONICAL_PHONE_KEYS.has(modelKey)) {
    return { brandKey: null, modelKey: null, fullKey: null };
  }

  return {
    brandKey,
    modelKey,
    fullKey: brandKey ? `${brandKey}${modelKey}` : modelKey,
  };
}

function resolveOsFamily(os: string | null | undefined): string {
  const lower = (os || '').trim().toLowerCase();
  if (lower.startsWith('android')) return 'android';
  if (lower.startsWith('ios')) return 'ios';
  if (lower.startsWith('windows')) return 'windows';
  if (lower.startsWith('mac')) return 'macos';
  if (lower.startsWith('chromeos')) return 'chromeos';
  if (lower.startsWith('linux')) return 'linux';
  return lower || 'unknown';
}

function areCompatibleDeviceBrands(aBrand: string | null, bBrand: string | null): boolean {
  if (!aBrand || !bBrand || aBrand === bBrand) return true;
  const xiaomiGroup = new Set(['xiaomi', 'redmi', 'poco']);
  if (xiaomiGroup.has(aBrand) && xiaomiGroup.has(bBrand)) return true;
  const bbkVivoGroup = new Set(['vivo', 'iqoo']);
  if (bbkVivoGroup.has(aBrand) && bbkVivoGroup.has(bBrand)) return true;
  return false;
}

/**
 * Determines whether two device telemetry snapshots represent the SAME physical phone
 * across Web PWA and Native Android APK using strictly case-insensitive hardware fields
 * (`android_id`, `device_brand`, `device_model`, `device_type`).
 */
export function areSamePhysicalPhoneRecords(
  a: {
    androidId?: string | null;
    android_id?: string | null;
    brand?: string | null;
    device_brand?: string | null;
    exactModel?: string | null;
    device_model?: string | null;
    model?: string | null;
    deviceType?: string | null;
    device_type?: string | null;
    baseType?: string | null;
    os?: string | null;
    userAgent?: string | null;
    user_agent?: string | null;
  },
  b: {
    androidId?: string | null;
    android_id?: string | null;
    brand?: string | null;
    device_brand?: string | null;
    exactModel?: string | null;
    device_model?: string | null;
    model?: string | null;
    deviceType?: string | null;
    device_type?: string | null;
    baseType?: string | null;
    os?: string | null;
    userAgent?: string | null;
    user_agent?: string | null;
  }
): boolean {
  const aAndroidId = (a.androidId ?? a.android_id ?? '').trim().toLowerCase();
  const bAndroidId = (b.androidId ?? b.android_id ?? '').trim().toLowerCase();
  if (aAndroidId && bAndroidId) {
    return aAndroidId === bAndroidId;
  }

  const aType = (a.deviceType ?? a.device_type ?? a.baseType ?? '').trim().toLowerCase();
  const bType = (b.deviceType ?? b.device_type ?? b.baseType ?? '').trim().toLowerCase();
  const aIsDesktop = aType.startsWith('desktop');
  const bIsDesktop = bType.startsWith('desktop');
  if (aIsDesktop !== bIsDesktop) {
    return false;
  }

  const aOsFamily = resolveOsFamily(a.os);
  const bOsFamily = resolveOsFamily(b.os);
  if (
    aOsFamily !== 'unknown' &&
    bOsFamily !== 'unknown' &&
    aOsFamily !== bOsFamily
  ) {
    return false;
  }

  const aKeys = extractCanonicalPhoneKeys({
    device_brand: a.brand ?? a.device_brand,
    device_model: a.exactModel ?? a.device_model ?? a.model,
    device_type: a.deviceType ?? a.device_type,
    user_agent: a.userAgent ?? a.user_agent,
  });
  const bKeys = extractCanonicalPhoneKeys({
    device_brand: b.brand ?? b.device_brand,
    device_model: b.exactModel ?? b.device_model ?? b.model,
    device_type: b.deviceType ?? b.device_type,
    user_agent: b.userAgent ?? b.user_agent,
  });

  if (!aKeys.modelKey || !bKeys.modelKey) {
    return false;
  }
  if (aKeys.modelKey !== bKeys.modelKey) {
    return false;
  }
  return areCompatibleDeviceBrands(aKeys.brandKey, bKeys.brandKey);
}

function detectStaticBrowserAndOs(ua: string): {
  baseType: 'Mobile' | 'Desktop';
  os: string;
  browser: string;
  isIpadDesktopMode: boolean;
} {
  const uaLower = ua.toLowerCase();
  const isIpadDesktopMode =
    /mac os x|macintosh/i.test(ua) &&
    typeof navigator !== 'undefined' &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;

  let os = 'Unknown';
  if (/android/i.test(ua)) {
    const androidVerMatch = ua.match(/Android\s+(\d+(?:\.\d+)?)/i);
    // Do not hardcode frozen "Android 10" when Chrome freeze marker "; K)" is present
    if (androidVerMatch && !/Android\s+10;\s*K\b/i.test(ua)) {
      os = `Android ${androidVerMatch[1].split('.')[0]}`;
    } else {
      os = 'Android';
    }
  } else if (/iphone|ipad|ipod/i.test(ua) || isIpadDesktopMode) {
    os = 'iOS';
  } else if (/windows nt/i.test(ua)) {
    os = 'Windows';
  } else if (/mac os x|macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/cros/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/samsungbrowser/i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/edg|edga|edgios/i.test(ua)) {
    browser = 'Edge';
  } else if (/opr|opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/firefox|fxios/i.test(ua)) {
    browser = 'Firefox';
  } else if (/chrome|crios/i.test(ua) && !/edg/i.test(ua)) {
    browser = 'Chrome';
  } else if (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua)) {
    browser = 'Safari';
  }

  const isMobile =
    os.startsWith('Android') ||
    os === 'iOS' ||
    /mobile|tablet|mobi|android|iphone|ipad/i.test(uaLower);

  return {
    baseType: isMobile ? 'Mobile' : 'Desktop',
    os,
    browser,
    isIpadDesktopMode,
  };
}

export function detectDeviceEnvironment(): DetectedDeviceEnv {
  if (typeof navigator === 'undefined') {
    return {
      deviceType: 'Desktop',
      baseType: 'Desktop',
      model: null,
      os: 'Unknown',
      browser: 'Unknown',
      userAgent: '',
    };
  }

  const ua = navigator.userAgent || '';
  const { baseType, os, browser, isIpadDesktopMode } =
    detectStaticBrowserAndOs(ua);
  const isApk = isNativeAndroidApk();
  const isNative = isNativeCapacitorPlatform();
  const isPwa = !isNative && isWebPwaStandalone();

  let resolvedOs = os;
  if (isApk && !resolvedOs.startsWith('Android')) {
    resolvedOs = 'Android';
  }

  let resolvedBrowser = browser;
  if (isApk) {
    resolvedBrowser = 'Android APK';
  } else if (isNative) {
    resolvedBrowser = 'Native App';
  } else if (isPwa) {
    resolvedBrowser = 'Web PWA';
  } else if (browser && browser !== 'Browser' && browser !== 'Unknown') {
    resolvedBrowser = `Web PWA (${browser})`;
  } else {
    resolvedBrowser = 'Web PWA';
  }

  const resolvedBaseType: 'Mobile' | 'Desktop' = isApk ? 'Mobile' : baseType;
  const model =
    resolvedBaseType === 'Mobile'
      ? normalizePhoneBrandAndModel(null, ua, isIpadDesktopMode)
      : null;

  return {
    deviceType: model ? `${resolvedBaseType} (${model})` : resolvedBaseType,
    baseType: resolvedBaseType,
    model,
    os: resolvedOs,
    browser: resolvedBrowser,
    userAgent: ua.slice(0, 320),
  };
}

function combineBrandAndModel(
  brand: string | null | undefined,
  model: string | null | undefined
): string | null {
  const cleanBrand = (brand || '').replace(/\s+/g, ' ').trim();
  const cleanModel = (model || '').replace(/\s+/g, ' ').trim();
  if (cleanBrand && cleanModel) {
    if (cleanModel.toLowerCase().startsWith(cleanBrand.toLowerCase())) {
      return cleanModel;
    }
    return `${cleanBrand} ${cleanModel}`;
  }
  return cleanModel || cleanBrand || null;
}

export async function detectDeviceEnvironmentAsync(): Promise<DetectedDeviceEnv> {
  const baseline = detectDeviceEnvironment();
  if (typeof navigator === 'undefined') {
    return baseline;
  }

  // Prefer privacy-safe native Android Build/Settings.Secure/TelephonyManager fields on APK
  const nativeInfoPromise = getNativeDeviceHardwareInfo().catch(() => null);

  const nav = navigator as Navigator & {
    userAgentData?: NavigatorUADataLike;
  };
  const uaData = nav.userAgentData;
  const uaHintsPromise: Promise<NavigatorHighEntropyValues | null> =
    uaData && typeof uaData.getHighEntropyValues === 'function'
      ? Promise.race<NavigatorHighEntropyValues | null>([
          uaData.getHighEntropyValues(['model', 'platformVersion']),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
        ]).catch(() => null)
      : Promise.resolve(null);

  try {
    const [nativeInfo, hints] = await Promise.all([
      nativeInfoPromise,
      uaHintsPromise,
    ]);

    const ua = navigator.userAgent || '';
    const isIpadDesktopMode =
      /mac os x|macintosh/i.test(ua) &&
      typeof navigator.maxTouchPoints === 'number' &&
      navigator.maxTouchPoints > 1;

    let refinedOs = baseline.os;
    if (nativeInfo?.androidRelease) {
      refinedOs = nativeInfo.androidSdkInt
        ? `Android ${nativeInfo.androidRelease} (API ${nativeInfo.androidSdkInt})`
        : `Android ${nativeInfo.androidRelease}`;
    } else if (hints) {
      const platformVer = (hints.platformVersion || '').trim();
      const majorMatch = platformVer.match(/^(\d+)/);
      const majorNum = majorMatch ? Number(majorMatch[1]) : NaN;

      if (baseline.os.startsWith('Android') && Number.isFinite(majorNum) && majorNum > 0) {
        refinedOs = `Android ${majorNum}`;
      } else if (baseline.os === 'Windows' && Number.isFinite(majorNum)) {
        if (majorNum >= 13) {
          refinedOs = 'Windows 11';
        } else if (majorNum >= 1) {
          refinedOs = 'Windows 10';
        }
      }
    }

    const baseType: 'Mobile' | 'Desktop' =
      nativeInfo || uaData?.mobile === true || baseline.baseType === 'Mobile'
        ? 'Mobile'
        : 'Desktop';

    const nativeBrand = nativeInfo?.brand || nativeInfo?.manufacturer || null;
    const nativeExactModel = nativeInfo?.model || null;
    const nativeCombined = combineBrandAndModel(nativeBrand, nativeExactModel);
    const nativeNormalized =
      nativeCombined || nativeExactModel
        ? normalizePhoneBrandAndModel(
            nativeCombined || nativeExactModel,
            '',
            false
          ) || nativeCombined
        : null;

    const hintNormalized = hints?.model
      ? normalizePhoneBrandAndModel(hints.model, ua, isIpadDesktopMode)
      : null;

    const resolvedModel =
      nativeNormalized ||
      nativeCombined ||
      hintNormalized ||
      baseline.model;

    const { brand: resolvedBrand, exactModel: resolvedExactModel } =
      extractBrandAndModelParts(resolvedModel, nativeBrand, nativeExactModel);

    return {
      deviceType: resolvedModel ? `${baseType} (${resolvedModel})` : baseType,
      baseType,
      model: resolvedModel,
      brand: resolvedBrand,
      exactModel: resolvedExactModel,
      androidId: nativeInfo?.androidId || null,
      androidSdkInt: nativeInfo?.androidSdkInt ?? null,
      networkOperator: nativeInfo?.networkOperator || null,
      os: refinedOs,
      browser: baseline.browser,
      userAgent: baseline.userAgent,
    };
  } catch {
    return baseline;
  }
}

export function resolveDeviceDisplayInfo(
  device: Pick<UserDeviceRecord, 'device_type' | 'user_agent'> & {
    device_brand?: string | null;
    device_model?: string | null;
  }
): DeviceDisplayInfo {
  const rawType = (device.device_type || '').trim();
  const isDesktop = rawType.toLowerCase().startsWith('desktop');
  const baseType: 'Mobile' | 'Desktop' = isDesktop ? 'Desktop' : 'Mobile';

  // Prefer hardware Brand + Exact Model when recorded, normalized identically across Web & APK
  const rawNativeCombined = combineBrandAndModel(
    device.device_brand,
    device.device_model
  );
  const nativeCombined = rawNativeCombined
    ? normalizePhoneBrandAndModel(rawNativeCombined, '', false) ||
      rawNativeCombined
    : null;

  // Extract explicit model saved inside device_type e.g. "Mobile (OnePlus CPH2447)"
  const parenModelMatch = rawType.match(/^(?:Mobile|Desktop)\s*\(([^)]+)\)$/i);
  const storedModel = parenModelMatch ? parenModelMatch[1].trim() : null;

  // Normalize storedModel or fallback-parse from saved user_agent for mobile rows
  const normalizedModel =
    !nativeCombined && (!isDesktop || storedModel)
      ? normalizePhoneBrandAndModel(
          storedModel,
          isDesktop ? '' : device.user_agent || '',
          false
        )
      : null;

  const modelName = nativeCombined || normalizedModel || storedModel || null;
  const listLabel = modelName || baseType;
  const detailValue = modelName ? `${baseType} (${modelName})` : baseType;

  return {
    baseType,
    isDesktop,
    modelName,
    listLabel,
    detailValue,
  };
}

export function normalizeTelecomIsp(rawIsp: string | null | undefined): string {
  const clean = (rawIsp || '').trim();
  if (!clean) return 'Unknown Network';
  const lower = clean.toLowerCase();

  if (lower.includes('airtel') || lower.includes('bharti')) return 'Airtel';
  if (lower.includes('jio') || lower.includes('reliance')) return 'Jio';
  if (lower.includes('vodafone') || lower.includes('idea') || lower === 'vi') {
    return 'Vi';
  }
  if (lower.includes('bsnl') || lower.includes('mtnl')) return 'BSNL';
  if (
    lower.includes('act ') ||
    lower.includes('atria') ||
    lower.includes('hathway') ||
    lower.includes('excitel') ||
    lower.includes('tikona') ||
    lower.includes('spectra') ||
    lower.includes('railwire') ||
    lower.includes('fiber') ||
    lower.includes('broadband') ||
    lower.includes('wifi') ||
    lower.includes('wi-fi')
  ) {
    return 'Wi-Fi';
  }

  // Return concise ISP label
  return clean.replace(/\s+(pvt|ltd|limited|inc|llc|communications)\.?/gi, '').trim().slice(0, 32) || clean.slice(0, 32);
}

export function getIspBadgeVisual(networkIsp: string | null | undefined): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  const label = normalizeTelecomIsp(networkIsp);
  const lower = label.toLowerCase();
  if (lower === 'airtel') {
    return {
      label: 'Airtel',
      dotClass: 'bg-red-500',
      pillClass: 'bg-red-50 border-red-200 text-red-800',
    };
  }
  if (lower === 'jio') {
    return {
      label: 'Jio',
      dotClass: 'bg-blue-600',
      pillClass: 'bg-blue-50 border-blue-200 text-blue-800',
    };
  }
  if (lower === 'vi') {
    return {
      label: 'Vi',
      dotClass: 'bg-amber-500',
      pillClass: 'bg-amber-50 border-amber-200 text-amber-900',
    };
  }
  if (lower === 'bsnl') {
    return {
      label: 'BSNL',
      dotClass: 'bg-emerald-600',
      pillClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    };
  }
  if (lower === 'wi-fi' || lower.includes('wifi')) {
    return {
      label: 'Wi-Fi',
      dotClass: 'bg-teal-600',
      pillClass: 'bg-teal-50 border-teal-200 text-teal-800',
    };
  }
  return {
    label,
    dotClass: 'bg-slate-500',
    pillClass: 'bg-slate-50 border-slate-200 text-slate-700',
  };
}

interface NavigatorConnectionLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
}

function getNetworkConnectionHint(rawIsp: string | null): {
  connectionType: string;
  signalQuality: 'great' | 'decent' | 'poor';
} {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          connection?: NavigatorConnectionLike;
          mozConnection?: NavigatorConnectionLike;
          webkitConnection?: NavigatorConnectionLike;
        })
      : null;
  const conn =
    nav?.connection || nav?.mozConnection || nav?.webkitConnection || null;

  const connTypeLower = (conn?.type || '').toLowerCase();
  const effectiveLower = (conn?.effectiveType || '').toLowerCase();
  const downlink = typeof conn?.downlink === 'number' ? conn.downlink : null;
  const ispLower = (rawIsp || '').toLowerCase();

  const looksLikeWifi =
    connTypeLower === 'wifi' ||
    connTypeLower === 'ethernet' ||
    ispLower.includes('fiber') ||
    ispLower.includes('broadband') ||
    ispLower.includes('wifi') ||
    ispLower.includes('wi-fi') ||
    ispLower.includes('hathway') ||
    ispLower.includes('act ') ||
    ispLower.includes('excitel') ||
    ispLower.includes('railwire');

  const isPoor =
    effectiveLower === '2g' ||
    effectiveLower === 'slow-2g' ||
    (downlink !== null && downlink > 0 && downlink < 1.0);

  if (looksLikeWifi) {
    return {
      connectionType: connTypeLower === 'ethernet' ? 'Ethernet / Wi-Fi' : 'Wi-Fi',
      signalQuality: isPoor ? 'poor' : 'great',
    };
  }

  if (connTypeLower === 'cellular' || effectiveLower) {
    const label = effectiveLower ? `Mobile (${effectiveLower.toUpperCase()})` : 'Mobile';
    if (isPoor) {
      return { connectionType: label, signalQuality: 'poor' };
    }
    return {
      connectionType: label,
      signalQuality: downlink !== null && downlink >= 10 ? 'great' : 'decent',
    };
  }

  return {
    connectionType: 'Mobile / Unknown',
    signalQuality: isPoor ? 'poor' : 'decent',
  };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 3500
): Promise<T | null> {
  try {
    const resp = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

async function readGrantedBrowserCoordinates(): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.isPluginAvailable('Geolocation')
    ) {
      const { Geolocation } = await import('@capacitor/geolocation');
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
        return null;
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 3500,
        maximumAge: 300_000,
      });
      if (
        Number.isFinite(pos?.coords?.latitude) &&
        Number.isFinite(pos?.coords?.longitude)
      ) {
        return {
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
        };
      }
      return null;
    }
  } catch {
    // Fall through to browser geolocation check
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.geolocation ||
    !navigator.permissions
  ) {
    return null;
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (status.state !== 'granted') {
      return null;
    }
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(null), 4000);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer);
          if (
            Number.isFinite(pos.coords.latitude) &&
            Number.isFinite(pos.coords.longitude)
          ) {
            resolve({
              latitude: Number(pos.coords.latitude.toFixed(5)),
              longitude: Number(pos.coords.longitude.toFixed(5)),
            });
          } else {
            resolve(null);
          }
        },
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 3500, maximumAge: 300_000 }
      );
    });
  } catch {
    return null;
  }
}

async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number
): Promise<{
  city: string | null;
  state: string | null;
  country: string | null;
} | null> {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(String(latitude))}&longitude=${encodeURIComponent(String(longitude))}&localityLanguage=en`;
  const geo = await fetchJsonWithTimeout<{
    city?: string;
    locality?: string;
    principalSubdivision?: string;
    countryName?: string;
  }>(url, 3000);

  if (!geo) return null;
  const resolvedCity = (geo.city || geo.locality || '').trim() || null;
  const resolvedState = (geo.principalSubdivision || '').trim() || null;
  const resolvedCountry = (geo.countryName || '').trim() || null;
  if (!resolvedCity && !resolvedState && !resolvedCountry) {
    return null;
  }
  return {
    city: resolvedCity,
    state: resolvedState,
    country: resolvedCountry,
  };
}

export async function collectNetworkAndGeoTelemetry(): Promise<IpGeoSnapshot> {
  let ipAddress: string | null = null;
  let city: string | null = null;
  let state: string | null = null;
  let country: string | null = null;
  let latitude: number | null = null;
  let longitude: number | null = null;
  let rawIsp: string | null = null;

  // Primary HTTPS IP-geo lookup (CORS enabled, no key required)
  const ipwho = await fetchJsonWithTimeout<{
    success?: boolean;
    ip?: string;
    city?: string;
    region?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
    connection?: { isp?: string; org?: string };
  }>('https://ipwho.is/');

  if (ipwho && ipwho.success !== false && ipwho.ip) {
    ipAddress = ipwho.ip || null;
    city = ipwho.city || null;
    state = ipwho.region || null;
    country = ipwho.country || null;
    latitude =
      typeof ipwho.latitude === 'number' && Number.isFinite(ipwho.latitude)
        ? Number(ipwho.latitude.toFixed(4))
        : null;
    longitude =
      typeof ipwho.longitude === 'number' && Number.isFinite(ipwho.longitude)
        ? Number(ipwho.longitude.toFixed(4))
        : null;
    rawIsp = ipwho.connection?.isp || ipwho.connection?.org || null;
  } else {
    // Fallback HTTPS IP-geo lookup
    const geojs = await fetchJsonWithTimeout<{
      ip?: string;
      city?: string;
      region?: string;
      country?: string;
      latitude?: string | number;
      longitude?: string | number;
      organization_name?: string;
    }>('https://get.geojs.io/v1/ip/geo.json');

    if (geojs && geojs.ip) {
      ipAddress = geojs.ip || null;
      city = geojs.city || null;
      state = geojs.region || null;
      country = geojs.country || null;
      const latNum = Number(geojs.latitude);
      const lngNum = Number(geojs.longitude);
      latitude = Number.isFinite(latNum) ? Number(latNum.toFixed(4)) : null;
      longitude = Number.isFinite(lngNum) ? Number(lngNum.toFixed(4)) : null;
      rawIsp = geojs.organization_name || null;
    }
  }

  let locationSource = 'IP Geolocation';
  const grantedCoords = await readGrantedBrowserCoordinates();
  if (grantedCoords) {
    latitude = grantedCoords.latitude;
    longitude = grantedCoords.longitude;
    locationSource = 'GPS (Browser)';
    const reverseGeo = await reverseGeocodeCoordinates(
      grantedCoords.latitude,
      grantedCoords.longitude
    );
    if (reverseGeo) {
      if (reverseGeo.city || reverseGeo.state) {
        city = reverseGeo.city;
        state = reverseGeo.state;
      }
      if (reverseGeo.country) {
        country = reverseGeo.country;
      }
    }
  }

  const connHint = getNetworkConnectionHint(rawIsp);
  const normalizedIsp = normalizeTelecomIsp(
    rawIsp || (connHint.connectionType.includes('Wi-Fi') ? 'Wi-Fi' : null)
  );

  return {
    ipAddress,
    city,
    state,
    country,
    latitude,
    longitude,
    networkIsp: normalizedIsp,
    connectionType: connHint.connectionType,
    signalQuality: connHint.signalQuality,
    locationSource,
  };
}

export function evaluateDeviceEnforcement(
  row: Pick<UserDeviceRecord, 'is_blocked' | 'force_logout_at'>,
  localLoginMs: number
): { terminate: boolean; reason: 'blocked' | 'force_logout' | null } {
  if (row.is_blocked) {
    return { terminate: true, reason: 'blocked' };
  }
  if (row.force_logout_at) {
    const forceMs = new Date(row.force_logout_at).getTime();
    if (Number.isFinite(forceMs) && forceMs > localLoginMs) {
      return { terminate: true, reason: 'force_logout' };
    }
  }
  return { terminate: false, reason: null };
}

export interface BatteryManagerLike extends EventTarget {
  level?: number;
  charging?: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

export interface DeviceBatterySnapshot {
  batteryLevel: number | null;
  isCharging: boolean | null;
}

export interface BatteryDisplayInfo {
  supported: boolean;
  level: number | null;
  isCharging: boolean;
  label: string;
  tone: 'charging' | 'low' | 'normal' | 'unknown';
}

export async function getBatteryManagerIfSupported(): Promise<BatteryManagerLike | null> {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithBattery;
  if (typeof nav.getBattery !== 'function') return null;
  try {
    return await Promise.race<BatteryManagerLike | null>([
      nav.getBattery(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);
  } catch {
    return null;
  }
}

export async function readDeviceBatterySnapshot(): Promise<DeviceBatterySnapshot> {
  const battery = await getBatteryManagerIfSupported();
  if (
    !battery ||
    typeof battery.level !== 'number' ||
    !Number.isFinite(battery.level)
  ) {
    return { batteryLevel: null, isCharging: null };
  }
  const pct = Math.max(0, Math.min(100, Math.round(battery.level * 100)));
  return {
    batteryLevel: pct,
    isCharging:
      typeof battery.charging === 'boolean' ? battery.charging : null,
  };
}

export function formatDeviceBatteryDisplay(
  batteryLevel?: number | null,
  isCharging?: boolean | null
): BatteryDisplayInfo {
  if (
    typeof batteryLevel !== 'number' ||
    !Number.isFinite(batteryLevel)
  ) {
    return {
      supported: false,
      level: null,
      isCharging: false,
      label: 'N/A',
      tone: 'unknown',
    };
  }
  const pct = Math.max(0, Math.min(100, Math.round(batteryLevel)));
  const charging = isCharging === true;
  return {
    supported: true,
    level: pct,
    isCharging: charging,
    label: charging ? `${pct}% ⚡ Charging` : `${pct}%`,
    tone: charging ? 'charging' : pct <= 20 ? 'low' : 'normal',
  };
}

export function isDeviceLiveOnline(params: {
  device: Pick<
    UserDeviceRecord,
    'device_id' | 'user_id' | 'last_active_at' | 'is_blocked'
  >;
  onlineUserIds: Record<string, boolean>;
  onlineDeviceIds: Record<string, boolean>;
  allDevices: Array<
    Pick<UserDeviceRecord, 'device_id' | 'user_id' | 'last_active_at'>
  >;
}): boolean {
  const { device, onlineUserIds, onlineDeviceIds, allDevices } = params;
  if (device.is_blocked) return false;

  if (onlineDeviceIds[device.device_id]) {
    return true;
  }

  if (onlineUserIds[device.user_id]) {
    const userDevices = allDevices.filter((d) => d.user_id === device.user_id);
    const hasAnyExplicitDevicePresence = userDevices.some(
      (d) => onlineDeviceIds[d.device_id]
    );
    if (!hasAnyExplicitDevicePresence && userDevices.length > 0) {
      const latest = [...userDevices].sort(
        (a, b) =>
          new Date(b.last_active_at).getTime() -
          new Date(a.last_active_at).getTime()
      )[0];
      if (latest?.device_id === device.device_id) {
        return true;
      }
    }
  }

  return false;
}

function isMissingBatteryColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    msg.includes('battery_level') ||
    msg.includes('is_charging')
  );
}

export async function syncCurrentUserDeviceBatteryAndHeartbeat(
  userId: string
): Promise<void> {
  if (!userId) return;
  try {
    const deviceId = getOrCreateBrowserDeviceId();
    const battery = await readDeviceBatterySnapshot();
    const nowIso = new Date().toISOString();

    const payloadWithBattery: Record<string, unknown> = {
      last_active_at: nowIso,
      updated_at: nowIso,
    };
    if (battery.batteryLevel !== null) {
      payloadWithBattery.battery_level = battery.batteryLevel;
      payloadWithBattery.is_charging = battery.isCharging;
    } else {
      payloadWithBattery.battery_level = null;
      payloadWithBattery.is_charging = null;
    }

    const { error } = await supabase
      .from('user_devices')
      .update(payloadWithBattery)
      .eq('user_id', userId)
      .eq('device_id', deviceId);

    if (error && isMissingBatteryColumnError(error)) {
      await supabase
        .from('user_devices')
        .update({
          last_active_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', userId)
        .eq('device_id', deviceId);
    }
  } catch {
    // Ignore errors silently during background battery/heartbeat updates
  }
}

function isMissingDeviceFingerprintColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    msg.includes('device_fingerprint') ||
    msg.includes('hardware_fingerprint')
  );
}

function isMissingHardwareMetadataColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    msg.includes('android_id') ||
    msg.includes('device_brand') ||
    msg.includes('device_model') ||
    msg.includes('android_sdk_int') ||
    msg.includes('network_operator') ||
    msg.includes('emergency_imei')
  );
}

function isMissingImei2ColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('emergency_imei_2') &&
    (err.code === '42703' ||
      err.code === 'PGRST204' ||
      msg.includes('column') ||
      msg.includes('schema cache'))
  );
}

export interface DeviceSessionSyncResult {
  terminated: boolean;
  reason: 'blocked' | 'force_logout' | null;
  tableMissing: boolean;
  isNewUntrustedDevice: boolean;
  isSuperAdminNewDevice: boolean;
  currentDeviceRecord: UserDeviceRecord | null;
  previousDeviceRecord: UserDeviceRecord | null;
  deviceFingerprint: string;
  hardwareFingerprint: string;
}

export async function trustCurrentSuperAdminDevice(
  userId: string
): Promise<boolean> {
  if (!userId) return false;
  try {
    const deviceId = getOrCreateBrowserDeviceId();
    const { error } = await supabase
      .from('user_devices')
      .update({
        is_trusted: true,
        is_blocked: false,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('device_id', deviceId);
    return !error;
  } catch {
    return false;
  }
}

export interface SuperAdminFastDeviceStatus {
  tableMissing: boolean;
  currentDeviceRecord: UserDeviceRecord | null;
  previousDeviceRecord: UserDeviceRecord | null;
  isNewUntrustedSuperAdminDevice: boolean;
  deviceId: string;
  deviceFingerprint: string;
  hardwareFingerprint: string;
}

export async function checkSuperAdminDeviceStatusFast(params: {
  userId: string;
  profileDeviceFingerprint?: string | null;
  profileHardwareFingerprint?: string | null;
}): Promise<SuperAdminFastDeviceStatus> {
  const {
    userId,
    profileDeviceFingerprint = null,
    profileHardwareFingerprint = null,
  } = params;
  const fpBundle = await getPersistentDeviceFingerprints();
  const { deviceId, deviceFingerprint, hardwareFingerprint } = fpBundle;

  if (!userId) {
    return {
      tableMissing: false,
      currentDeviceRecord: null,
      previousDeviceRecord: null,
      isNewUntrustedSuperAdminDevice: false,
      deviceId,
      deviceFingerprint,
      hardwareFingerprint,
    };
  }

  try {
    const { data, error } = await supabase
      .from('user_devices')
      .select('*')
      .eq('user_id', userId)
      .order('is_trusted', { ascending: false })
      .order('last_active_at', { ascending: false });

    if (error) {
      const tableMissing =
        isSchemaMissingError(error) ||
        error.code === '42P01' ||
        Boolean(error.message?.includes('user_devices'));
      // Only treat mismatch against another valid unique installation UUID (never legacy canvas/hardware hashes)
      const deviceFpMismatch = Boolean(
        isValidUniqueInstallDeviceId(profileDeviceFingerprint) &&
          profileDeviceFingerprint.toLowerCase() !== deviceId.toLowerCase()
      );
      return {
        tableMissing,
        currentDeviceRecord: null,
        previousDeviceRecord: null,
        isNewUntrustedSuperAdminDevice: deviceFpMismatch,
        deviceId,
        deviceFingerprint,
        hardwareFingerprint,
      };
    }

    const allUserDevices = (data || []) as UserDeviceRecord[];
    const currentDeviceRecord =
      allUserDevices.find((d) => d.device_id === deviceId) || null;
    const otherDevices = allUserDevices.filter((d) => d.device_id !== deviceId);
    const previousDeviceRecord = otherDevices[0] || null;

    const deviceFpMismatch = Boolean(
      isValidUniqueInstallDeviceId(profileDeviceFingerprint) &&
        profileDeviceFingerprint.toLowerCase() !== deviceId.toLowerCase()
    );

    const isVeryFirstDevice =
      allUserDevices.length === 0 &&
      !isValidUniqueInstallDeviceId(profileDeviceFingerprint);

    const isNewUntrustedSuperAdminDevice = isVeryFirstDevice
      ? false
      : !currentDeviceRecord?.is_trusted &&
        (otherDevices.length > 0 || deviceFpMismatch);

    return {
      tableMissing: false,
      currentDeviceRecord,
      previousDeviceRecord,
      isNewUntrustedSuperAdminDevice,
      deviceId,
      deviceFingerprint,
      hardwareFingerprint,
    };
  } catch {
    return {
      tableMissing: false,
      currentDeviceRecord: null,
      previousDeviceRecord: null,
      isNewUntrustedSuperAdminDevice: false,
      deviceId,
      deviceFingerprint,
      hardwareFingerprint,
    };
  }
}

export async function trustInitialUserDevice(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const { data } = await supabase
      .from('user_devices')
      .select(
        'id, user_id, device_id, device_type, os, browser, user_agent, android_id, device_brand, device_model, is_trusted, is_blocked'
      )
      .eq('user_id', userId)
      .order('first_seen_at', { ascending: true });

    const rows = (data || []) as UserDeviceRecord[];
    if (rows.length === 0) return;

    const firstUnblocked =
      rows.find((r) => r.is_trusted && !r.is_blocked) ||
      rows.find((r) => !r.is_blocked);
    if (!firstUnblocked) return;

    const idsToTrust = rows
      .filter(
        (r) =>
          !r.is_blocked &&
          !r.is_trusted &&
          (r.id === firstUnblocked.id ||
            areSamePhysicalPhoneRecords(firstUnblocked, r))
      )
      .map((r) => r.id);

    if (idsToTrust.length === 0) return;

    await supabase
      .from('user_devices')
      .update({
        is_trusted: true,
        force_logout_at: null,
        updated_at: new Date().toISOString(),
      })
      .in('id', idsToTrust);
  } catch {
    // Ignore non-fatal error
  }
}

export async function syncCurrentUserDeviceSession(params: {
  userId: string;
  userEmail?: string | null;
  userPhone?: string | null;
  isApprovedAccount?: boolean;
  isNewSignIn?: boolean;
  isSuperAdmin?: boolean;
  sessionIssuedAtMs?: number | null;
  profileDeviceFingerprint?: string | null;
  profileHardwareFingerprint?: string | null;
}): Promise<DeviceSessionSyncResult> {
  const {
    userId,
    userEmail = null,
    userPhone = null,
    isApprovedAccount = false,
    isNewSignIn = false,
    isSuperAdmin = false,
    sessionIssuedAtMs = null,
    profileDeviceFingerprint = null,
    profileHardwareFingerprint = null,
  } = params;

  const emptyResult: DeviceSessionSyncResult = {
    terminated: false,
    reason: null,
    tableMissing: false,
    isNewUntrustedDevice: false,
    isSuperAdminNewDevice: false,
    currentDeviceRecord: null,
    previousDeviceRecord: null,
    deviceFingerprint: '',
    hardwareFingerprint: '',
  };

  if (!userId) {
    return emptyResult;
  }

  try {
    const fpBundle = await getPersistentDeviceFingerprints();
    const { deviceId, deviceFingerprint, hardwareFingerprint } = fpBundle;
    emptyResult.deviceFingerprint = deviceFingerprint;
    emptyResult.hardwareFingerprint = hardwareFingerprint;

    recordDeviceOwnerLocally({
      deviceId,
      deviceFingerprint: deviceId,
      email: userEmail,
      phone: userPhone,
      userId,
      isApproved: isApprovedAccount || isSuperAdmin,
    });

    const baselineNowMs = Math.max(
      Date.now(),
      typeof sessionIssuedAtMs === 'number' && Number.isFinite(sessionIssuedAtMs)
        ? sessionIssuedAtMs
        : 0
    );
    const localLoginMs = isNewSignIn
      ? recordDeviceSessionLoginMs(userId, baselineNowMs)
      : await readDurableDeviceSessionLoginMs(userId);

    // 1. Fetch all registered devices for this user so we can detect multi-device logins accurately
    const { data: userDeviceRows, error: selectErr } = await supabase
      .from('user_devices')
      .select('*')
      .eq('user_id', userId)
      .order('is_trusted', { ascending: false })
      .order('last_active_at', { ascending: false });

    if (selectErr) {
      return {
        ...emptyResult,
        tableMissing:
          isSchemaMissingError(selectErr) ||
          selectErr.code === '42P01' ||
          Boolean(selectErr.message?.includes('user_devices')),
      };
    }

    const allUserDevices = (userDeviceRows || []) as UserDeviceRecord[];
    const existingRow =
      allUserDevices.find((d) => d.device_id === deviceId) || null;
    const previousDevices = allUserDevices.filter((d) => d.device_id !== deviceId);
    const previousDeviceRecord = previousDevices[0] || null;

    if (existingRow && !isSuperAdmin) {
      if (isNewSignIn) {
        // Fresh interactive sign-in strictly honors hard device blocks, never stale pre-login force_logout_at
        if (existingRow.is_blocked) {
          return {
            ...emptyResult,
            terminated: true,
            reason: 'blocked',
            currentDeviceRecord: existingRow,
            previousDeviceRecord,
          };
        }
      } else {
        const enforcement = evaluateDeviceEnforcement(existingRow, localLoginMs);
        if (enforcement.terminate) {
          return {
            ...emptyResult,
            terminated: true,
            reason: enforcement.reason,
            currentDeviceRecord: existingRow,
            previousDeviceRecord,
          };
        }
      }
    }

    const [env, geo, battery] = await Promise.all([
      detectDeviceEnvironmentAsync(),
      collectNetworkAndGeoTelemetry(),
      readDeviceBatterySnapshot(),
    ]);
    const nowIso = new Date().toISOString();

    const matchesSamePhysicalPhone = (candidate: UserDeviceRecord): boolean => {
      if (candidate.is_blocked) return false;
      return areSamePhysicalPhoneRecords(env, candidate);
    };

    const resolvedNetworkIsp =
      geo.networkIsp && geo.networkIsp !== 'Unknown Network'
        ? geo.networkIsp
        : env.networkOperator
          ? normalizeTelecomIsp(env.networkOperator)
          : geo.networkIsp;

    let syncedCurrentRecord: UserDeviceRecord | null = existingRow;

    if (!existingRow) {
      // Verified Super Admin login auto-trusts recovered devices (e.g. after cleared localStorage)
      const shouldAutoTrustSuperAdminDevice = Boolean(
        isSuperAdmin ||
          (isSuperAdmin &&
            previousDevices.length === 0 &&
            !profileDeviceFingerprint &&
            !profileHardwareFingerprint)
      );
      const baseInsertPayload = {
        user_id: userId,
        device_id: deviceId,
        device_type: env.deviceType,
        os: env.os,
        browser: env.browser,
        user_agent: env.userAgent,
        ip_address: geo.ipAddress,
        city: geo.city,
        state: geo.state,
        country: geo.country,
        latitude: geo.latitude,
        longitude: geo.longitude,
        network_isp: resolvedNetworkIsp,
        connection_type: geo.connectionType,
        signal_quality: geo.signalQuality,
        location_source: geo.locationSource,
        first_seen_at: nowIso,
        last_active_at: nowIso,
        login_count: 1,
        is_trusted: shouldAutoTrustSuperAdminDevice,
        is_blocked: false,
        force_logout_at: null,
        updated_at: nowIso,
      };
      const extendedInsertPayload = {
        ...baseInsertPayload,
        device_fingerprint: deviceId,
        hardware_fingerprint: null,
        battery_level: battery.batteryLevel,
        is_charging: battery.isCharging,
      };
      const hardwareInsertFields = {
        android_id: env.androidId ?? null,
        device_brand: env.brand ?? null,
        device_model: env.exactModel ?? null,
        android_sdk_int: env.androidSdkInt ?? null,
        network_operator: env.networkOperator ?? null,
      };

      let insertedData: UserDeviceRecord | null = null;
      let { data: fullInsData, error: insertErr } = await supabase
        .from('user_devices')
        .insert({
          ...extendedInsertPayload,
          ...hardwareInsertFields,
        })
        .select('*')
        .maybeSingle();

      insertedData = (fullInsData as UserDeviceRecord | null) || null;

      if (insertErr && isMissingHardwareMetadataColumnError(insertErr)) {
        const midRetry = await supabase
          .from('user_devices')
          .insert(extendedInsertPayload)
          .select('*')
          .maybeSingle();
        insertErr = midRetry.error;
        insertedData = (midRetry.data as UserDeviceRecord | null) || null;
      }

      if (
        insertErr &&
        (isMissingBatteryColumnError(insertErr) ||
          isMissingDeviceFingerprintColumnError(insertErr))
      ) {
        const retryRes = await supabase
          .from('user_devices')
          .insert(baseInsertPayload)
          .select('*')
          .maybeSingle();
        insertErr = retryRes.error;
        insertedData = (retryRes.data as UserDeviceRecord | null) || null;
      }

      if (insertErr) {
        return {
          ...emptyResult,
          tableMissing:
            isSchemaMissingError(insertErr) ||
            insertErr.code === '42P01' ||
            Boolean(insertErr.message?.includes('user_devices')),
        };
      }

      syncedCurrentRecord =
        insertedData ||
        ({
          id: `temp-${deviceId}`,
          ...extendedInsertPayload,
          ...hardwareInsertFields,
          created_at: nowIso,
        } as UserDeviceRecord);
    } else {
      const current = existingRow;
      const nextLoginCount = isNewSignIn
        ? Math.max(1, Number(current.login_count || 1) + 1)
        : Math.max(1, Number(current.login_count || 1));

      const baseUpdatePayload = {
        device_type: env.deviceType,
        os: env.os,
        browser: env.browser,
        user_agent: env.userAgent,
        ip_address: geo.ipAddress ?? current.ip_address,
        city: geo.city ?? current.city,
        state: geo.state ?? current.state,
        country: geo.country ?? current.country,
        latitude: geo.latitude ?? current.latitude,
        longitude: geo.longitude ?? current.longitude,
        network_isp: resolvedNetworkIsp ?? current.network_isp,
        connection_type: geo.connectionType ?? current.connection_type,
        signal_quality: geo.signalQuality ?? current.signal_quality,
        location_source: geo.locationSource,
        last_active_at: nowIso,
        login_count: nextLoginCount,
        ...(isSuperAdmin
          ? { is_trusted: true, is_blocked: false, force_logout_at: null }
          : isNewSignIn
            ? { force_logout_at: null }
            : {}),
        updated_at: nowIso,
      };
      const extendedUpdatePayload = {
        ...baseUpdatePayload,
        device_fingerprint: deviceId,
        hardware_fingerprint: null,
        battery_level: battery.batteryLevel,
        is_charging: battery.isCharging,
      };
      // Never overwrite user-entered emergency_imei during automatic session sync
      const hardwareUpdateFields = {
        android_id: env.androidId ?? current.android_id ?? null,
        device_brand: env.brand ?? current.device_brand ?? null,
        device_model: env.exactModel ?? current.device_model ?? null,
        android_sdk_int: env.androidSdkInt ?? current.android_sdk_int ?? null,
        network_operator: env.networkOperator ?? current.network_operator ?? null,
      };

      let { error: updateErr } = await supabase
        .from('user_devices')
        .update({
          ...extendedUpdatePayload,
          ...hardwareUpdateFields,
        })
        .eq('id', current.id)
        .eq('user_id', userId);

      if (updateErr && isMissingHardwareMetadataColumnError(updateErr)) {
        const midRetry = await supabase
          .from('user_devices')
          .update(extendedUpdatePayload)
          .eq('id', current.id)
          .eq('user_id', userId);
        updateErr = midRetry.error;
      }

      if (
        updateErr &&
        (isMissingBatteryColumnError(updateErr) ||
          isMissingDeviceFingerprintColumnError(updateErr))
      ) {
        const retryRes = await supabase
          .from('user_devices')
          .update(baseUpdatePayload)
          .eq('id', current.id)
          .eq('user_id', userId);
        updateErr = retryRes.error;
      }

      if (updateErr) {
        return {
          ...emptyResult,
          tableMissing:
            isSchemaMissingError(updateErr) ||
            updateErr.code === '42P01' ||
            Boolean(updateErr.message?.includes('user_devices')),
        };
      }

      syncedCurrentRecord = {
        ...current,
        ...extendedUpdatePayload,
        ...hardwareUpdateFields,
      };
    }

    const trustedSamePhoneCompanion = previousDevices.find(
      (d) => !d.is_blocked && d.is_trusted && matchesSamePhysicalPhone(d)
    );

    if (
      syncedCurrentRecord &&
      !syncedCurrentRecord.is_trusted &&
      !syncedCurrentRecord.is_blocked &&
      isApprovedAccount &&
      trustedSamePhoneCompanion
    ) {
      try {
        const { data: autoTrusted, error: autoTrustErr } = await supabase.rpc(
          'auto_trust_matching_same_phone_device',
          {
            p_device_id: deviceId,
            p_device_brand: env.brand ?? null,
            p_device_model: env.exactModel ?? env.model ?? null,
            p_device_type: env.deviceType,
            p_android_id: env.androidId ?? null,
          }
        );
        if (!autoTrustErr && autoTrusted === true) {
          syncedCurrentRecord = {
            ...syncedCurrentRecord,
            is_trusted: true,
            is_blocked: false,
            force_logout_at: null,
          };
        }
      } catch {
        // Fallback to bidirectional client recognition if RPC migration has not been run yet
      }
    }

    const isTrustedOnCurrent = Boolean(syncedCurrentRecord?.is_trusted);
    const hasLegacyProfileHardwareHash = Boolean(profileHardwareFingerprint);
    const hasLegacyProfileDeviceHash = Boolean(
      profileDeviceFingerprint &&
        !isValidUniqueInstallDeviceId(profileDeviceFingerprint)
    );

    // Bind unique installation UUID to profiles & clear any legacy shared hardware_fingerprint
    if (
      (!profileDeviceFingerprint && !profileHardwareFingerprint) ||
      (isTrustedOnCurrent &&
        previousDevices.length === 0 &&
        (hasLegacyProfileHardwareHash ||
          hasLegacyProfileDeviceHash ||
          profileDeviceFingerprint !== deviceId)) ||
      (!isSuperAdmin &&
        previousDevices.length === 0 &&
        (profileDeviceFingerprint !== deviceId || hasLegacyProfileHardwareHash))
    ) {
      await supabase
        .from('profiles')
        .update({
          device_fingerprint: deviceId,
          hardware_fingerprint: null,
        })
        .eq('id', userId)
        .then(() => undefined, () => undefined);
    }

    // Check if this is a NEW / untrusted additional device for this user (compare unique install UUIDs only)
    const hasDifferentProfileHardware = false;
    const hasDifferentProfileDevice = Boolean(
      isValidUniqueInstallDeviceId(profileDeviceFingerprint) &&
        profileDeviceFingerprint.toLowerCase() !== deviceId.toLowerCase()
    );

    if (isTrustedOnCurrent || trustedSamePhoneCompanion) {
      clearNewDeviceVideoSubmittedLocally(userId, deviceId);
    }

    // Clean up stale Android Web / PWA push tokens when opening native Android APK
    // so the phone never gets duplicate notifications, while keeping Web PWA & APK mutually trusted.
    if (isNativeAndroidApk()) {
      void supabase
        .from('user_push_tokens')
        .delete()
        .eq('user_id', userId)
        .in('device_platform', ['android-web', 'android-pwa', 'web', 'web-pwa'])
        .then(() => undefined, () => undefined);
    }

    // Bidirectional same-phone recognition (Web <-> APK):
    // Exclude companion rows representing the exact same physical phone model.
    const effectivePreviousDevices = previousDevices.filter(
      (d) => !matchesSamePhysicalPhone(d)
    );

    const isNewUntrustedDevice =
      !isTrustedOnCurrent &&
      !trustedSamePhoneCompanion &&
      effectivePreviousDevices.length > 0;

    const isSuperAdminNewDevice =
      isSuperAdmin &&
      !isTrustedOnCurrent &&
      !trustedSamePhoneCompanion &&
      (effectivePreviousDevices.length > 0 ||
        hasDifferentProfileHardware ||
        hasDifferentProfileDevice);

    return {
      terminated: false,
      reason: null,
      tableMissing: false,
      isNewUntrustedDevice,
      isSuperAdminNewDevice,
      currentDeviceRecord: syncedCurrentRecord,
      previousDeviceRecord,
      deviceFingerprint,
      hardwareFingerprint,
    };
  } catch {
    // Gracefully fail silently so app never breaks if offline or table missing
    return emptyResult;
  }
}

export function isSamePhoneAsTrustedDevice(
  device: UserDeviceRecord,
  allDevices: UserDeviceRecord[]
): boolean {
  if (device.is_blocked) return false;
  if (device.is_trusted) return true;
  return allDevices.some(
    (other) =>
      other.id !== device.id &&
      other.user_id === device.user_id &&
      other.is_trusted &&
      !other.is_blocked &&
      areSamePhysicalPhoneRecords(device, other)
  );
}

export function isDeviceSuspicious(
  device: UserDeviceRecord,
  allDevices: UserDeviceRecord[]
): boolean {
  if (device.is_blocked || device.is_trusted) return false;
  if (isSamePhoneAsTrustedDevice(device, allDevices)) return false;

  const userDevices = allDevices.filter((d) => d.user_id === device.user_id);
  const currentLocationKey = [
    (device.city || '').trim().toLowerCase(),
    (device.country || '').trim().toLowerCase(),
  ]
    .filter(Boolean)
    .join('|');

  const trustedLocationKeys = new Set(
    userDevices
      .filter((d) => d.id !== device.id && d.is_trusted)
      .map((d) =>
        [(d.city || '').trim().toLowerCase(), (d.country || '').trim().toLowerCase()]
          .filter(Boolean)
          .join('|')
      )
      .filter(Boolean)
  );

  // Untrusted login from a city/country different from user's trusted locations
  if (
    trustedLocationKeys.size > 0 &&
    currentLocationKey &&
    !trustedLocationKeys.has(currentLocationKey)
  ) {
    return true;
  }

  // Or user has logins spread across multiple distinct locations while this device remains untrusted
  const distinctLocations = new Set(
    userDevices
      .map((d) =>
        [(d.city || '').trim().toLowerCase(), (d.country || '').trim().toLowerCase()]
          .filter(Boolean)
          .join('|')
      )
      .filter(Boolean)
  );
  if (distinctLocations.size > 1) {
    return true;
  }

  // First-time untrusted device login (1 login, not yet reviewed/trusted)
  return Number(device.login_count || 1) <= 1;
}

export function formatRelativeDeviceTime(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

function isValidLuhnDigits(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export interface EmergencyImeiValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
  luhnHint?: string;
}

/**
 * Validates an optional user-entered IMEI / IMEISV (dial *#06#).
 * Empty string clears the saved IMEI (`normalized: null`).
 * Strips spaces, hyphens, and slashes; requires strictly 14-16 digits.
 */
export function normalizeAndValidateEmergencyImei(
  raw: string
): EmergencyImeiValidationResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: null };
  }
  const cleaned = trimmed.replace(/[\s\-/]/g, '');
  if (!/^\d+$/.test(cleaned)) {
    return {
      valid: false,
      normalized: null,
      error: 'IMEI should contain digits only (dial *#06# to check).',
    };
  }
  if (cleaned.length < 14 || cleaned.length > 16) {
    return {
      valid: false,
      normalized: null,
      error: 'Please enter a valid 14 to 16 digit IMEI (usually 15 digits).',
    };
  }
  if (/^(\d)\1+$/.test(cleaned)) {
    return {
      valid: false,
      normalized: null,
      error: 'Please enter a real device IMEI number (dial *#06#).',
    };
  }
  const luhnHint =
    cleaned.length === 15 && !isValidLuhnDigits(cleaned)
      ? 'Saved, though please double-check the digits via *#06#.'
      : undefined;
  return { valid: true, normalized: cleaned, luhnHint };
}

/**
 * Masks an IMEI for shoulder-surfing safety, keeping only the last 4 digits visible.
 */
export function formatMaskedImei(imei: string | null | undefined): string {
  const clean = (imei || '').replace(/\D/g, '');
  if (!clean) return 'Not entered';
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export interface CurrentDeviceVaultSnapshot {
  deviceRowId: string | null;
  brand: string | null;
  model: string | null;
  displayLabel: string;
  os: string;
  browser: string;
  androidId: string | null;
  networkOperator: string | null;
  emergencyImei: string | null;
  emergencyImei2: string | null;
  emergencyImeiUpdatedAt: string | null;
  needsSqlMigration: boolean;
  imei2ColumnMissing?: boolean;
}

/**
 * Loads the current member's own hardware summary (including dual-SIM carriers)
 * and optional saved Emergency IMEI 1 & IMEI 2.
 * Strictly queries `auth.uid() = user_id` under `public.user_devices` RLS.
 */
export async function loadCurrentDeviceEmergencyImei(
  userId: string
): Promise<CurrentDeviceVaultSnapshot> {
  const env = await detectDeviceEnvironmentAsync();
  const fallbackLabel =
    combineBrandAndModel(env.brand, env.exactModel) ||
    env.model ||
    env.baseType;

  const baseSnapshot: CurrentDeviceVaultSnapshot = {
    deviceRowId: null,
    brand: env.brand ?? null,
    model: env.exactModel ?? env.model ?? null,
    displayLabel: fallbackLabel,
    os: env.os,
    browser: env.browser,
    androidId: env.androidId ?? null,
    networkOperator: env.networkOperator ?? null,
    emergencyImei: null,
    emergencyImei2: null,
    emergencyImeiUpdatedAt: null,
    needsSqlMigration: false,
    imei2ColumnMissing: false,
  };

  if (!userId) return baseSnapshot;

  try {
    const deviceId = getOrCreateBrowserDeviceId();
    let imei2ColumnMissing = false;
    let rows: Partial<UserDeviceRecord>[] = [];

    const primaryRes = await supabase
      .from('user_devices')
      .select(
        'id, device_id, device_type, os, browser, user_agent, android_id, device_brand, device_model, network_operator, emergency_imei, emergency_imei_2, emergency_imei_updated_at'
      )
      .eq('user_id', userId)
      .order('last_active_at', { ascending: false })
      .limit(10);

    if (primaryRes.error) {
      if (isMissingImei2ColumnError(primaryRes.error)) {
        imei2ColumnMissing = true;
        const legacyRes = await supabase
          .from('user_devices')
          .select(
            'id, device_id, device_type, os, browser, user_agent, android_id, device_brand, device_model, network_operator, emergency_imei, emergency_imei_updated_at'
          )
          .eq('user_id', userId)
          .order('last_active_at', { ascending: false })
          .limit(10);
        if (legacyRes.error) {
          if (isMissingHardwareMetadataColumnError(legacyRes.error)) {
            return { ...baseSnapshot, needsSqlMigration: true };
          }
          return baseSnapshot;
        }
        rows = (legacyRes.data || []) as Partial<UserDeviceRecord>[];
      } else if (isMissingHardwareMetadataColumnError(primaryRes.error)) {
        return { ...baseSnapshot, needsSqlMigration: true };
      } else {
        return baseSnapshot;
      }
    } else {
      rows = (primaryRes.data || []) as Partial<UserDeviceRecord>[];
    }

    const currentRow =
      rows.find((r) => r.device_id === deviceId) ||
      (env.androidId
        ? rows.find(
            (r) =>
              r.android_id &&
              r.android_id.toLowerCase() === env.androidId!.toLowerCase()
          )
        : undefined) ||
      rows[0] ||
      null;

    if (!currentRow) return { ...baseSnapshot, imei2ColumnMissing };

    const brand = env.brand || currentRow.device_brand || null;
    const model = env.exactModel || currentRow.device_model || env.model || null;
    const displayLabel =
      combineBrandAndModel(brand, model) ||
      resolveDeviceDisplayInfo({
        device_type: currentRow.device_type || env.deviceType,
        user_agent: currentRow.user_agent ?? env.userAgent,
        device_brand: brand,
        device_model: model,
      }).listLabel;

    return {
      deviceRowId: currentRow.id || null,
      brand,
      model,
      displayLabel,
      os: env.os || currentRow.os || 'Unknown',
      browser: env.browser || currentRow.browser || 'Unknown',
      androidId: env.androidId || currentRow.android_id || null,
      networkOperator:
        env.networkOperator || currentRow.network_operator || null,
      emergencyImei: currentRow.emergency_imei || null,
      emergencyImei2: currentRow.emergency_imei_2 || null,
      emergencyImeiUpdatedAt: currentRow.emergency_imei_updated_at || null,
      needsSqlMigration: false,
      imei2ColumnMissing,
    };
  } catch {
    return baseSnapshot;
  }
}

/**
 * Saves or clears the optional Emergency IMEI 1 (and optional IMEI 2 for dual-SIM phones)
 * on the current user's own device row.
 * Never caches raw IMEIs in localStorage or writes them to public.profiles.
 */
export async function saveCurrentDeviceEmergencyImei(
  userId: string,
  rawImei1: string,
  rawImei2?: string
): Promise<{
  ok: boolean;
  savedImei: string | null;
  savedImei2: string | null;
  updatedAt: string | null;
  luhnHint?: string;
  needsSql?: boolean;
  error?: string;
}> {
  if (!userId) {
    return {
      ok: false,
      savedImei: null,
      savedImei2: null,
      updatedAt: null,
      error: 'Please sign in first to save your device IMEI.',
    };
  }

  const validation1 = normalizeAndValidateEmergencyImei(rawImei1);
  if (!validation1.valid) {
    return {
      ok: false,
      savedImei: null,
      savedImei2: null,
      updatedAt: null,
      error: `IMEI 1: ${validation1.error || 'Invalid IMEI format.'}`,
    };
  }

  const includesImei2 = rawImei2 !== undefined;
  const validation2 = includesImei2
    ? normalizeAndValidateEmergencyImei(rawImei2)
    : { valid: true, normalized: null as string | null, luhnHint: undefined };

  if (!validation2.valid) {
    return {
      ok: false,
      savedImei: null,
      savedImei2: null,
      updatedAt: null,
      error: `IMEI 2: ${validation2.error || 'Invalid IMEI format.'}`,
    };
  }

  if (
    includesImei2 &&
    validation1.normalized &&
    validation2.normalized &&
    validation1.normalized === validation2.normalized
  ) {
    return {
      ok: false,
      savedImei: null,
      savedImei2: null,
      updatedAt: null,
      error: 'IMEI 1 and IMEI 2 must be different numbers (dial *#06# to check both slots).',
    };
  }

  const combinedLuhnHint =
    validation1.luhnHint && validation2.luhnHint
      ? 'Saved, though please double-check both IMEI digits via *#06#.'
      : validation1.luhnHint
        ? `IMEI 1: ${validation1.luhnHint}`
        : validation2.luhnHint
          ? `IMEI 2: ${validation2.luhnHint}`
          : undefined;

  const deviceId = getOrCreateBrowserDeviceId();
  const nowIso = new Date().toISOString();
  const hasAnyImei = Boolean(
    validation1.normalized || (includesImei2 && validation2.normalized)
  );
  const nextUpdatedAt = hasAnyImei ? nowIso : null;

  try {
    const { data: existingRows, error: fetchErr } = await supabase
      .from('user_devices')
      .select('id, device_id')
      .eq('user_id', userId)
      .eq('device_id', deviceId)
      .limit(1);

    if (fetchErr) {
      if (isSchemaMissingError(fetchErr) || fetchErr.code === '42P01') {
        return {
          ok: false,
          savedImei: null,
          savedImei2: null,
          updatedAt: null,
          needsSql: true,
          error:
            'Device audit table is not set up yet. Please ask the Super Admin to run the updated Device Audit SQL.',
        };
      }
      return {
        ok: false,
        savedImei: null,
        savedImei2: null,
        updatedAt: null,
        error: 'Could not reach server. Please try again.',
      };
    }

    const env = await detectDeviceEnvironmentAsync();
    const existingId = (existingRows?.[0] as { id?: string } | undefined)?.id;

    if (existingId) {
      const baseUpdatePayload: Record<string, unknown> = {
        emergency_imei: validation1.normalized,
        emergency_imei_updated_at: nextUpdatedAt,
        ...(env.androidId ? { android_id: env.androidId } : {}),
        ...(env.brand ? { device_brand: env.brand } : {}),
        ...(env.exactModel ? { device_model: env.exactModel } : {}),
        ...(env.androidSdkInt ? { android_sdk_int: env.androidSdkInt } : {}),
        ...(env.networkOperator
          ? { network_operator: env.networkOperator }
          : {}),
        updated_at: nowIso,
      };
      const fullUpdatePayload = includesImei2
        ? { ...baseUpdatePayload, emergency_imei_2: validation2.normalized }
        : baseUpdatePayload;

      const { error: updateErr } = await supabase
        .from('user_devices')
        .update(fullUpdatePayload)
        .eq('id', existingId)
        .eq('user_id', userId);

      if (updateErr) {
        if (includesImei2 && isMissingImei2ColumnError(updateErr)) {
          // Gracefully save IMEI 1 even before Super Admin runs ADD COLUMN emergency_imei_2 SQL
          const legacyRetry = await supabase
            .from('user_devices')
            .update({
              ...baseUpdatePayload,
              emergency_imei_updated_at: validation1.normalized ? nowIso : null,
            })
            .eq('id', existingId)
            .eq('user_id', userId);

          if (!legacyRetry.error && !validation2.normalized) {
            return {
              ok: true,
              savedImei: validation1.normalized,
              savedImei2: null,
              updatedAt: validation1.normalized ? nowIso : null,
              luhnHint: validation1.luhnHint,
            };
          }
          return {
            ok: false,
            savedImei: legacyRetry.error ? null : validation1.normalized,
            savedImei2: null,
            updatedAt:
              !legacyRetry.error && validation1.normalized ? nowIso : null,
            needsSql: true,
            error:
              !legacyRetry.error && validation1.normalized
                ? 'IMEI 1 saved! For IMEI 2, ask the Super Admin to run the updated Device Audit SQL (adds emergency_imei_2).'
                : 'IMEI 2 requires a quick DB column update. Ask the Super Admin to run the updated Device Audit SQL.',
          };
        }
        if (isMissingHardwareMetadataColumnError(updateErr)) {
          return {
            ok: false,
            savedImei: null,
            savedImei2: null,
            updatedAt: null,
            needsSql: true,
            error:
              'Database update required. Ask the Super Admin to run the latest Device Audit SQL in the Admin Dashboard.',
          };
        }
        return {
          ok: false,
          savedImei: null,
          savedImei2: null,
          updatedAt: null,
          error: 'Could not save IMEI right now. Please try again.',
        };
      }

      return {
        ok: true,
        savedImei: validation1.normalized,
        savedImei2: includesImei2 ? validation2.normalized : null,
        updatedAt: nextUpdatedAt,
        luhnHint: combinedLuhnHint,
      };
    }

    // Create current device row if it has not been synced yet
    const baseInsertPayload: Record<string, unknown> = {
      user_id: userId,
      device_id: deviceId,
      device_type: env.deviceType,
      os: env.os,
      browser: env.browser,
      user_agent: env.userAgent,
      android_id: env.androidId ?? null,
      device_brand: env.brand ?? null,
      device_model: env.exactModel ?? null,
      android_sdk_int: env.androidSdkInt ?? null,
      network_operator: env.networkOperator ?? null,
      emergency_imei: validation1.normalized,
      emergency_imei_updated_at: nextUpdatedAt,
      first_seen_at: nowIso,
      last_active_at: nowIso,
      login_count: 1,
      is_trusted: false,
      is_blocked: false,
      updated_at: nowIso,
    };
    const fullInsertPayload = includesImei2
      ? { ...baseInsertPayload, emergency_imei_2: validation2.normalized }
      : baseInsertPayload;

    const { error: insertErr } = await supabase
      .from('user_devices')
      .insert(fullInsertPayload);

    if (insertErr) {
      if (includesImei2 && isMissingImei2ColumnError(insertErr)) {
        const legacyInsert = await supabase.from('user_devices').insert({
          ...baseInsertPayload,
          emergency_imei_updated_at: validation1.normalized ? nowIso : null,
        });
        if (!legacyInsert.error && !validation2.normalized) {
          return {
            ok: true,
            savedImei: validation1.normalized,
            savedImei2: null,
            updatedAt: validation1.normalized ? nowIso : null,
            luhnHint: validation1.luhnHint,
          };
        }
        return {
          ok: false,
          savedImei: legacyInsert.error ? null : validation1.normalized,
          savedImei2: null,
          updatedAt:
            !legacyInsert.error && validation1.normalized ? nowIso : null,
          needsSql: true,
          error:
            !legacyInsert.error && validation1.normalized
              ? 'IMEI 1 saved! For IMEI 2, ask the Super Admin to run the updated Device Audit SQL (adds emergency_imei_2).'
              : 'IMEI 2 requires a quick DB column update. Ask the Super Admin to run the updated Device Audit SQL.',
        };
      }
      if (
        isMissingHardwareMetadataColumnError(insertErr) ||
        isSchemaMissingError(insertErr)
      ) {
        return {
          ok: false,
          savedImei: null,
          savedImei2: null,
          updatedAt: null,
          needsSql: true,
          error:
            'Database update required. Ask the Super Admin to run the latest Device Audit SQL in the Admin Dashboard.',
        };
      }
      return {
        ok: false,
        savedImei: null,
        savedImei2: null,
        updatedAt: null,
        error: 'Could not save IMEI right now. Please try again.',
      };
    }

    return {
      ok: true,
      savedImei: validation1.normalized,
      savedImei2: includesImei2 ? validation2.normalized : null,
      updatedAt: nextUpdatedAt,
      luhnHint: combinedLuhnHint,
    };
  } catch {
    return {
      ok: false,
      savedImei: null,
      savedImei2: null,
      updatedAt: null,
      error: 'Could not save IMEI right now. Please try again.',
    };
  }
}


