import {
  isNativeAndroidApk,
  isNativeCapacitorPlatform,
  isWebPwaStandalone,
} from './capacitorBridge';
import { isSchemaMissingError, supabase, UserDeviceRecord } from './supabase';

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

export function getOrCreateBrowserDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device';
  try {
    const existing = window.localStorage.getItem(BROWSER_DEVICE_UUID_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(BROWSER_DEVICE_UUID_KEY, created);
    return created;
  } catch {
    return 'ephemeral-device';
  }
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

export function clearDeviceSessionLoginMs(userId?: string | null): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.removeItem(`${SESSION_LOGIN_MS_PREFIX}${userId}`);
  } catch {
    // ignore storage errors
  }
}

const REGISTERED_DEVICE_OWNERS_KEY = 'fdc_registered_device_owners_v1';
const NEW_DEVICE_VIDEO_SUBMITTED_PREFIX = 'fdc_new_device_video_submitted_v1_';

export interface DeviceFingerprintBundle {
  deviceId: string;
  hardwareFingerprint: string;
  deviceFingerprint: string;
}

let cachedFingerprintBundle: DeviceFingerprintBundle | null = null;

function fallbackDeterministicHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

async function sha256Hex(input: string): Promise<string> {
  try {
    if (
      typeof window !== 'undefined' &&
      window.crypto &&
      window.crypto.subtle &&
      typeof TextEncoder !== 'undefined'
    ) {
      const encoded = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 40);
    }
  } catch {
    // Fallback below when subtle crypto is unavailable
  }
  return `fp_${fallbackDeterministicHash(input)}_${fallbackDeterministicHash(`${input}#v2`)}`;
}

function getCanvasAndGpuSignature(): string {
  if (typeof document === 'undefined') return 'no-dom';
  let canvasSig = 'no-canvas';
  let gpuSig = 'no-gpu';

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0F2419';
      ctx.fillRect(0, 0, 220, 48);
      ctx.fillStyle = '#15803D';
      ctx.font = '14px sans-serif';
      ctx.fillText('FDC-AntiClone-Check-786', 8, 22);
      ctx.strokeStyle = '#86EFAC';
      ctx.beginPath();
      ctx.arc(170, 24, 14, 0, Math.PI * 2);
      ctx.stroke();
      canvasSig = fallbackDeterministicHash(canvas.toDataURL());
    }
  } catch {
    canvasSig = 'canvas-blocked';
  }

  try {
    const glCanvas = document.createElement('canvas');
    const gl =
      (glCanvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (glCanvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const vendor = dbg
        ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '')
        : String(gl.getParameter(gl.VENDOR) || '');
      const renderer = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
      const maxTex = String(gl.getParameter(gl.MAX_TEXTURE_SIZE) || '');
      gpuSig = `${vendor}|${renderer}|${maxTex}`;
    }
  } catch {
    gpuSig = 'gpu-blocked';
  }

  return `${canvasSig}::${gpuSig}`;
}

export async function getPersistentDeviceFingerprints(): Promise<DeviceFingerprintBundle> {
  const deviceId = getOrCreateBrowserDeviceId();
  if (
    cachedFingerprintBundle &&
    cachedFingerprintBundle.deviceId === deviceId
  ) {
    return cachedFingerprintBundle;
  }

  const screenMetrics =
    typeof window !== 'undefined' && typeof window.screen !== 'undefined'
      ? `${window.screen.width}x${window.screen.height}x${window.screen.availWidth}x${window.screen.availHeight}x${window.screen.colorDepth}@${window.devicePixelRatio || 1}`
      : '0x0';

  const concurrency =
    typeof navigator !== 'undefined'
      ? `${navigator.hardwareConcurrency || 0}|${(navigator as { deviceMemory?: number }).deviceMemory || 0}|${navigator.platform || ''}|${navigator.maxTouchPoints || 0}`
      : '0|0||0';

  let tz = 'UTC';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    tz = 'UTC';
  }

  const gpuCanvasSig = getCanvasAndGpuSignature();
  const hardwareRaw = `${screenMetrics}||${concurrency}||${tz}||${gpuCanvasSig}`;
  const hardwareFingerprint = await sha256Hex(hardwareRaw);
  const deviceFingerprint = await sha256Hex(`${hardwareFingerprint}||${deviceId}`);

  cachedFingerprintBundle = {
    deviceId,
    hardwareFingerprint,
    deviceFingerprint,
  };
  return cachedFingerprintBundle;
}

interface LocalRegisteredDeviceEntry {
  deviceFingerprint: string;
  hardwareFingerprint: string;
  email: string;
  userId?: string | null;
  recordedAt: string;
}

function readLocalRegisteredDeviceOwners(): LocalRegisteredDeviceEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(REGISTERED_DEVICE_OWNERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as LocalRegisteredDeviceEntry[])
      : [];
  } catch {
    return [];
  }
}

export function recordDeviceOwnerLocally(params: {
  deviceFingerprint: string;
  hardwareFingerprint: string;
  email?: string | null;
  userId?: string | null;
}): void {
  if (typeof window === 'undefined') return;
  const cleanEmail = (params.email || '').trim().toLowerCase();
  if (!cleanEmail && !params.userId) return;
  try {
    const existing = readLocalRegisteredDeviceOwners();
    const filtered = existing.filter(
      (entry) =>
        entry.deviceFingerprint !== params.deviceFingerprint &&
        entry.hardwareFingerprint !== params.hardwareFingerprint
    );
    const next: LocalRegisteredDeviceEntry[] = [
      {
        deviceFingerprint: params.deviceFingerprint,
        hardwareFingerprint: params.hardwareFingerprint,
        email: cleanEmail,
        userId: params.userId ?? null,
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

export async function checkDeviceAlreadyRegisteredForAnotherAccount(params?: {
  email?: string | null;
}): Promise<{
  isRegistered: boolean;
  deviceFingerprint: string;
  hardwareFingerprint: string;
  source: 'database' | 'local' | 'none';
}> {
  const { deviceFingerprint, hardwareFingerprint } =
    await getPersistentDeviceFingerprints();
  const cleanEmail = (params?.email || '').trim().toLowerCase();

  try {
    const { data, error } = await supabase.rpc('check_device_clone_registration', {
      p_device_fingerprint: deviceFingerprint,
      p_hardware_fingerprint: hardwareFingerprint,
    });
    if (!error && data === true) {
      return {
        isRegistered: true,
        deviceFingerprint,
        hardwareFingerprint,
        source: 'database',
      };
    }
  } catch {
    // Fallback to local registry check below
  }

  const localOwners = readLocalRegisteredDeviceOwners();
  const matched = localOwners.find(
    (entry) =>
      entry.deviceFingerprint === deviceFingerprint ||
      entry.hardwareFingerprint === hardwareFingerprint
  );
  if (matched) {
    // If same browser already registered an account under another email (or any account when creating a new signup)
    if (!cleanEmail || !matched.email || matched.email !== cleanEmail) {
      return {
        isRegistered: true,
        deviceFingerprint,
        hardwareFingerprint,
        source: 'local',
      };
    }
  }

  return {
    isRegistered: false,
    deviceFingerprint,
    hardwareFingerprint,
    source: 'none',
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
    return candidate.replace(/oneplus/gi, 'OnePlus').slice(0, 48);
  }
  if (ONEPLUS_MODEL_PATTERN.test(candidate)) {
    return `OnePlus ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Vivo / iQOO
  if (/iqoo/i.test(candidate)) {
    return candidate.replace(/iqoo/gi, 'iQOO').slice(0, 48);
  }
  if (/^i\d{4}[a-z]?$/i.test(candidate)) {
    return `iQOO ${candidate.toUpperCase()}`.slice(0, 48);
  }
  if (/\bvivo\b/i.test(candidate)) {
    return candidate.replace(/\bvivo\b/gi, 'Vivo').slice(0, 48);
  }
  if (/^(?:v\d{4}[a-z]?|pd\d{4}[a-z]?)$/i.test(candidate)) {
    return `Vivo ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Xiaomi / Redmi / POCO
  if (/redmi/i.test(candidate)) {
    return candidate.replace(/redmi/gi, 'Redmi').slice(0, 48);
  }
  if (/poco/i.test(candidate)) {
    return candidate.replace(/poco/gi, 'POCO').slice(0, 48);
  }
  if (/xiaomi/i.test(candidate)) {
    return candidate.replace(/xiaomi/gi, 'Xiaomi').slice(0, 48);
  }
  if (/^mi\s+/i.test(candidate)) {
    return `Xiaomi ${candidate}`.slice(0, 48);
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
    return `Samsung ${candidate}`.slice(0, 48);
  }
  if (/^(?:sm-[a-z]\d+[a-z0-9]*|gt-[a-z]\d+|sc-\d+[a-z]*)$/i.test(candidate)) {
    return `Samsung ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Realme
  if (/realme/i.test(candidate)) {
    return candidate.replace(/realme/gi, 'Realme').slice(0, 48);
  }
  if (/^rmx\d{4}[a-z0-9]*$/i.test(candidate)) {
    return `Realme ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Oppo
  if (/oppo/i.test(candidate)) {
    return candidate.replace(/oppo/gi, 'Oppo').slice(0, 48);
  }
  if (/^(?:cph\d{4}|pg[a-z]\d{2}|pe[a-z]\d{2}|ph[a-z]\d{2}|p[a-z]m\d{2})$/i.test(candidate)) {
    return `Oppo ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Google Pixel
  if (/^pixel/i.test(candidate)) {
    return `Google ${candidate}`.slice(0, 48);
  }
  if (/pixel/i.test(candidate)) {
    return candidate.slice(0, 48);
  }

  // Nothing
  if (/nothing/i.test(candidate)) {
    return candidate.replace(/nothing/gi, 'Nothing').slice(0, 48);
  }
  if (/^(?:a063|a065|a142|ain\d+)$/i.test(candidate)) {
    return `Nothing ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Motorola
  if (/motorola/i.test(candidate)) {
    return candidate.replace(/motorola/gi, 'Motorola').slice(0, 48);
  }
  if (/^moto/i.test(candidate)) {
    return `Motorola ${candidate}`.slice(0, 48);
  }
  if (/^xt\d{4}/i.test(candidate)) {
    return `Motorola ${candidate.toUpperCase()}`.slice(0, 48);
  }

  // Other recognizable brands
  if (/^nokia/i.test(candidate)) return candidate.replace(/^nokia/i, 'Nokia').slice(0, 48);
  if (/^honor/i.test(candidate)) return candidate.replace(/^honor/i, 'Honor').slice(0, 48);
  if (/^huawei/i.test(candidate)) return candidate.replace(/^huawei/i, 'Huawei').slice(0, 48);
  if (/^infinix/i.test(candidate)) return candidate.replace(/^infinix/i, 'Infinix').slice(0, 48);
  if (/^tecno/i.test(candidate)) return candidate.replace(/^tecno/i, 'Tecno').slice(0, 48);
  if (/^itel/i.test(candidate)) return candidate.replace(/^itel/i, 'Itel').slice(0, 48);
  if (/^asus/i.test(candidate)) return candidate.replace(/^asus/i, 'Asus').slice(0, 48);
  if (/^sony/i.test(candidate)) return candidate.replace(/^sony/i, 'Sony').slice(0, 48);

  return candidate.slice(0, 48);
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

export async function detectDeviceEnvironmentAsync(): Promise<DetectedDeviceEnv> {
  const baseline = detectDeviceEnvironment();
  if (typeof navigator === 'undefined') {
    return baseline;
  }

  const nav = navigator as Navigator & {
    userAgentData?: NavigatorUADataLike;
  };
  const uaData = nav.userAgentData;
  if (!uaData || typeof uaData.getHighEntropyValues !== 'function') {
    return baseline;
  }

  try {
    const hints = await Promise.race<NavigatorHighEntropyValues | null>([
      uaData.getHighEntropyValues(['model', 'platformVersion']),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);

    if (!hints) return baseline;

    const ua = navigator.userAgent || '';
    const isIpadDesktopMode =
      /mac os x|macintosh/i.test(ua) &&
      typeof navigator.maxTouchPoints === 'number' &&
      navigator.maxTouchPoints > 1;

    let refinedOs = baseline.os;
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

    const baseType: 'Mobile' | 'Desktop' =
      uaData.mobile === true || baseline.baseType === 'Mobile'
        ? 'Mobile'
        : 'Desktop';

    const resolvedModel =
      normalizePhoneBrandAndModel(hints.model, ua, isIpadDesktopMode) ||
      baseline.model;

    return {
      deviceType: resolvedModel ? `${baseType} (${resolvedModel})` : baseType,
      baseType,
      model: resolvedModel,
      os: refinedOs,
      browser: baseline.browser,
      userAgent: baseline.userAgent,
    };
  } catch {
    return baseline;
  }
}

export function resolveDeviceDisplayInfo(
  device: Pick<UserDeviceRecord, 'device_type' | 'user_agent'>
): DeviceDisplayInfo {
  const rawType = (device.device_type || '').trim();
  const isDesktop = rawType.toLowerCase().startsWith('desktop');
  const baseType: 'Mobile' | 'Desktop' = isDesktop ? 'Desktop' : 'Mobile';

  // Extract explicit model saved inside device_type e.g. "Mobile (OnePlus CPH2447)"
  const parenModelMatch = rawType.match(/^(?:Mobile|Desktop)\s*\(([^)]+)\)$/i);
  const storedModel = parenModelMatch ? parenModelMatch[1].trim() : null;

  // Normalize storedModel or fallback-parse from saved user_agent for mobile rows
  const normalizedModel =
    !isDesktop || storedModel
      ? normalizePhoneBrandAndModel(
          storedModel,
          isDesktop ? '' : device.user_agent || '',
          false
        )
      : null;

  const modelName = normalizedModel || storedModel || null;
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
      const hardwareMismatch = Boolean(
        profileHardwareFingerprint &&
          profileHardwareFingerprint !== hardwareFingerprint
      );
      const deviceFpMismatch = Boolean(
        profileDeviceFingerprint &&
          profileDeviceFingerprint !== deviceFingerprint
      );
      return {
        tableMissing,
        currentDeviceRecord: null,
        previousDeviceRecord: null,
        isNewUntrustedSuperAdminDevice: hardwareMismatch || deviceFpMismatch,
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

    const hardwareMismatch = Boolean(
      profileHardwareFingerprint &&
        profileHardwareFingerprint !== hardwareFingerprint
    );
    const deviceFpMismatch = Boolean(
      profileDeviceFingerprint &&
        profileDeviceFingerprint !== deviceFingerprint
    );

    const isVeryFirstDevice =
      allUserDevices.length === 0 &&
      !profileDeviceFingerprint &&
      !profileHardwareFingerprint;

    const isNewUntrustedSuperAdminDevice = isVeryFirstDevice
      ? false
      : !currentDeviceRecord?.is_trusted &&
        (otherDevices.length > 0 || hardwareMismatch || deviceFpMismatch);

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
      .select('id, is_trusted, is_blocked')
      .eq('user_id', userId)
      .order('first_seen_at', { ascending: true });

    const rows = (data || []) as Array<{
      id: string;
      is_trusted: boolean;
      is_blocked: boolean;
    }>;
    if (rows.length === 0) return;
    if (rows.some((r) => r.is_trusted)) return;

    const firstUnblocked = rows.find((r) => !r.is_blocked);
    if (!firstUnblocked) return;

    await supabase
      .from('user_devices')
      .update({
        is_trusted: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', firstUnblocked.id);
  } catch {
    // Ignore non-fatal error
  }
}

export async function syncCurrentUserDeviceSession(params: {
  userId: string;
  userEmail?: string | null;
  isNewSignIn?: boolean;
  isSuperAdmin?: boolean;
  profileDeviceFingerprint?: string | null;
  profileHardwareFingerprint?: string | null;
}): Promise<DeviceSessionSyncResult> {
  const {
    userId,
    userEmail = null,
    isNewSignIn = false,
    isSuperAdmin = false,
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
      deviceFingerprint,
      hardwareFingerprint,
      email: userEmail,
      userId,
    });

    const localLoginMs = isNewSignIn
      ? recordDeviceSessionLoginMs(userId, Date.now())
      : getDeviceSessionLoginMs(userId);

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

    if (existingRow) {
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

    const [env, geo, battery] = await Promise.all([
      detectDeviceEnvironmentAsync(),
      collectNetworkAndGeoTelemetry(),
      readDeviceBatterySnapshot(),
    ]);
    const nowIso = new Date().toISOString();

    const matchesSamePhysicalPhone = (candidate: UserDeviceRecord): boolean => {
      if (
        hardwareFingerprint &&
        candidate.hardware_fingerprint &&
        candidate.hardware_fingerprint === hardwareFingerprint
      ) {
        return true;
      }
      if (env.model && candidate.device_type === env.deviceType) {
        return true;
      }
      return false;
    };

    // If running on Web/PWA and a newer Android APK session is active on the same phone, cleanly terminate stale Web session
    if (!isNativeCapacitorPlatform() && !isNewSignIn) {
      const apkRows = previousDevices.filter(
        (d) => d.browser === 'Android APK' && !d.is_blocked
      );
      const supersedingApk = apkRows.find((d) => {
        const matchesPhone =
          matchesSamePhysicalPhone(d) ||
          (apkRows.length === 1 &&
            env.os.startsWith('Android') &&
            d.os.startsWith('Android'));
        if (!matchesPhone) return false;
        const apkActiveMs = new Date(
          d.last_active_at || d.first_seen_at
        ).getTime();
        return Number.isFinite(apkActiveMs) && apkActiveMs > localLoginMs + 2000;
      });
      if (supersedingApk) {
        return {
          ...emptyResult,
          terminated: true,
          reason: 'force_logout',
          currentDeviceRecord: existingRow,
          previousDeviceRecord: supersedingApk,
        };
      }
    }

    let syncedCurrentRecord: UserDeviceRecord | null = existingRow;

    if (!existingRow) {
      const isInitialSuperAdminPrimaryDevice =
        isSuperAdmin &&
        previousDevices.length === 0 &&
        !profileDeviceFingerprint &&
        !profileHardwareFingerprint;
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
        network_isp: geo.networkIsp,
        connection_type: geo.connectionType,
        signal_quality: geo.signalQuality,
        location_source: geo.locationSource,
        first_seen_at: nowIso,
        last_active_at: nowIso,
        login_count: 1,
        is_trusted: isInitialSuperAdminPrimaryDevice,
        is_blocked: false,
        force_logout_at: null,
        updated_at: nowIso,
      };

      let insertedData: UserDeviceRecord | null = null;
      let { data: fullInsData, error: insertErr } = await supabase
        .from('user_devices')
        .insert({
          ...baseInsertPayload,
          device_fingerprint: deviceFingerprint,
          hardware_fingerprint: hardwareFingerprint,
          battery_level: battery.batteryLevel,
          is_charging: battery.isCharging,
        })
        .select('*')
        .maybeSingle();

      insertedData = (fullInsData as UserDeviceRecord | null) || null;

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
          ...baseInsertPayload,
          device_fingerprint: deviceFingerprint,
          hardware_fingerprint: hardwareFingerprint,
          battery_level: battery.batteryLevel,
          is_charging: battery.isCharging,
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
        network_isp: geo.networkIsp ?? current.network_isp,
        connection_type: geo.connectionType ?? current.connection_type,
        signal_quality: geo.signalQuality ?? current.signal_quality,
        location_source: geo.locationSource,
        last_active_at: nowIso,
        login_count: nextLoginCount,
        updated_at: nowIso,
      };

      let { error: updateErr } = await supabase
        .from('user_devices')
        .update({
          ...baseUpdatePayload,
          device_fingerprint: deviceFingerprint,
          hardware_fingerprint: hardwareFingerprint,
          battery_level: battery.batteryLevel,
          is_charging: battery.isCharging,
        })
        .eq('id', current.id)
        .eq('user_id', userId);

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
        ...baseUpdatePayload,
        device_fingerprint: deviceFingerprint,
        hardware_fingerprint: hardwareFingerprint,
        battery_level: battery.batteryLevel,
        is_charging: battery.isCharging,
      };
    }

    // Bind initial device_fingerprint / hardware_fingerprint to profiles, or refresh when user has a single primary device
    if (
      (!profileDeviceFingerprint && !profileHardwareFingerprint) ||
      (!isSuperAdmin &&
        previousDevices.length === 0 &&
        (profileDeviceFingerprint !== deviceFingerprint ||
          profileHardwareFingerprint !== hardwareFingerprint))
    ) {
      await supabase
        .from('profiles')
        .update({
          device_fingerprint: deviceFingerprint,
          hardware_fingerprint: hardwareFingerprint,
        })
        .eq('id', userId)
        .then(() => undefined, () => undefined);
    }

    // Check if this is a NEW / untrusted additional device for this user
    const hasDifferentProfileHardware = Boolean(
      profileHardwareFingerprint &&
        profileHardwareFingerprint !== hardwareFingerprint
    );
    const hasDifferentProfileDevice = Boolean(
      profileDeviceFingerprint &&
        profileDeviceFingerprint !== deviceFingerprint
    );
    const hasOtherRegisteredDevices = previousDevices.length > 0;
    const isTrustedOnCurrent = Boolean(syncedCurrentRecord?.is_trusted);

    if (isTrustedOnCurrent) {
      clearNewDeviceVideoSubmittedLocally(userId, deviceId);
    }

    // Seamless Web-to-APK Handover: when signing into Android APK on the same phone,
    // cleanly supersede older Chrome/Web PWA sessions & clean up duplicate Web push tokens.
    if (isNativeAndroidApk()) {
      const webRows = previousDevices.filter(
        (d) => d.browser !== 'Android APK' && !d.is_blocked
      );
      const hardwareMatched = webRows.filter((d) => matchesSamePhysicalPhone(d));
      const fallbackAndroidWeb =
        hardwareMatched.length > 0
          ? hardwareMatched
          : webRows.filter((d) => d.os.startsWith('Android'));

      const supersededWebDevices =
        hardwareMatched.length > 0
          ? hardwareMatched
          : fallbackAndroidWeb.length === 1
            ? fallbackAndroidWeb
            : [];

      if (supersededWebDevices.length > 0) {
        if (isSuperAdmin) {
          const supersededIds = supersededWebDevices.map((d) => d.id);
          void supabase
            .from('user_devices')
            .update({
              force_logout_at: nowIso,
              updated_at: nowIso,
            })
            .in('id', supersededIds)
            .then(() => undefined, () => undefined);
        }

        try {
          const handoverChannel = supabase.channel('app-settings-sync');
          for (const prevWeb of supersededWebDevices) {
            void handoverChannel
              .send({
                type: 'broadcast',
                event: 'force_device_logout',
                payload: {
                  userId,
                  deviceId: prevWeb.device_id,
                  reason: 'force_logout',
                },
              })
              .catch(() => undefined);
          }
        } catch {
          // ignore broadcast failure if channel unavailable
        }
      }

      // Clean up stale Android Web / PWA push tokens so the phone never gets duplicate notifications
      void supabase
        .from('user_push_tokens')
        .delete()
        .eq('user_id', userId)
        .in('device_platform', ['android-web', 'android-pwa', 'web', 'web-pwa'])
        .then(() => undefined, () => undefined);
    }

    const effectivePreviousDevices = isNativeAndroidApk()
      ? previousDevices.filter((d) => !matchesSamePhysicalPhone(d))
      : previousDevices;

    const isNewUntrustedDevice =
      !isTrustedOnCurrent && effectivePreviousDevices.length > 0;

    const isSuperAdminNewDevice =
      isSuperAdmin &&
      !isTrustedOnCurrent &&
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

export function isDeviceSuspicious(
  device: UserDeviceRecord,
  allDevices: UserDeviceRecord[]
): boolean {
  if (device.is_blocked || device.is_trusted) return false;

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
