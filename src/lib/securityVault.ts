import {
  detectDeviceEnvironment,
  getOrCreateBrowserDeviceId,
} from './deviceTelemetry';
import {
  fetchEmergencyKillSwitchStatus,
  isSchemaMissingError,
  readCachedEmergencyKillSwitch,
  SecurityBlockedTargetRecord,
  SecurityIntrusionEventType,
  SecurityIntrusionLogRecord,
  SecurityIntrusionSeverity,
  supabase,
  writeCachedEmergencyKillSwitch,
} from './supabase';

export interface VisitorSecurityFingerprint {
  ipAddress: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  isp: string | null;
  deviceId: string;
  deviceInfo: string;
  userAgent: string;
}

const LOGIN_FAIL_STORAGE_KEY = 'fdc_security_login_fails_v1';
const LOCAL_INTRUSION_FALLBACK_KEY = 'fdc_security_intrusion_local_v1';
const LOCAL_BLOCKED_TARGETS_FALLBACK_KEY = 'fdc_security_blocked_local_v1';
const FINGERPRINT_CACHE_TTL_MS = 3 * 60 * 1000;
export const LOGIN_LOCKOUT_THRESHOLD = 5;
export const LOGIN_LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes

let cachedFingerprint: {
  value: VisitorSecurityFingerprint;
  fetchedAt: number;
} | null = null;
let fingerprintInFlight: Promise<VisitorSecurityFingerprint> | null = null;

async function fetchJsonSafe<T>(url: string, timeoutMs = 4000): Promise<T | null> {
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

export async function captureVisitorSecurityFingerprint(
  forceRefresh = false
): Promise<VisitorSecurityFingerprint> {
  if (
    !forceRefresh &&
    cachedFingerprint &&
    Date.now() - cachedFingerprint.fetchedAt < FINGERPRINT_CACHE_TTL_MS
  ) {
    return cachedFingerprint.value;
  }

  if (fingerprintInFlight && !forceRefresh) {
    return fingerprintInFlight;
  }

  const run = async (): Promise<VisitorSecurityFingerprint> => {
    const env = await detectDeviceEnvironment();
    const deviceId = getOrCreateBrowserDeviceId();
    const deviceParts = [
      env.model || env.deviceType,
      env.os !== 'Unknown' ? env.os : null,
      env.browser !== 'Unknown' ? env.browser : null,
    ].filter(Boolean);
    const deviceInfo = deviceParts.join(' · ') || 'Unknown Device';

    let ipAddress: string | null = null;
    let city: string | null = null;
    let region: string | null = null;
    let country: string | null = null;
    let isp: string | null = null;

    // 1. Primary lookup: https://ipapi.co/json/ (IP + City + Region + Country + ISP/Org)
    const ipapi = await fetchJsonSafe<{
      ip?: string;
      city?: string;
      region?: string;
      country_name?: string;
      org?: string;
      asn?: string;
      error?: boolean;
    }>('https://ipapi.co/json/', 4000);

    if (ipapi && !ipapi.error && typeof ipapi.ip === 'string' && ipapi.ip.trim()) {
      ipAddress = ipapi.ip.trim();
      city = typeof ipapi.city === 'string' ? ipapi.city.trim() || null : null;
      region =
        typeof ipapi.region === 'string' ? ipapi.region.trim() || null : null;
      country =
        typeof ipapi.country_name === 'string'
          ? ipapi.country_name.trim() || null
          : null;
      isp =
        typeof ipapi.org === 'string' && ipapi.org.trim()
          ? ipapi.org.trim()
          : typeof ipapi.asn === 'string' && ipapi.asn.trim()
            ? ipapi.asn.trim()
            : null;
    } else {
      // 2. Fallback: https://api.ipify.org?format=json for IP + ipwho.is for geo/ISP
      const [ipify, ipwho] = await Promise.all([
        fetchJsonSafe<{ ip?: string }>(
          'https://api.ipify.org?format=json',
          3500
        ),
        fetchJsonSafe<{
          success?: boolean;
          ip?: string;
          city?: string;
          region?: string;
          country?: string;
          connection?: { isp?: string; org?: string };
        }>('https://ipwho.is/', 3500),
      ]);

      ipAddress =
        (typeof ipify?.ip === 'string' && ipify.ip.trim()) ||
        (typeof ipwho?.ip === 'string' && ipwho.ip.trim()) ||
        null;

      if (ipwho && ipwho.success !== false) {
        city = typeof ipwho.city === 'string' ? ipwho.city.trim() || null : null;
        region =
          typeof ipwho.region === 'string' ? ipwho.region.trim() || null : null;
        country =
          typeof ipwho.country === 'string'
            ? ipwho.country.trim() || null
            : null;
        isp = ipwho.connection?.isp || ipwho.connection?.org || null;
      }
    }

    const result: VisitorSecurityFingerprint = {
      ipAddress,
      city,
      region,
      country,
      isp,
      deviceId,
      deviceInfo,
      userAgent: env.userAgent || '',
    };

    cachedFingerprint = {
      value: result,
      fetchedAt: Date.now(),
    };
    return result;
  };

  fingerprintInFlight = run().finally(() => {
    fingerprintInFlight = null;
  });
  return fingerprintInFlight;
}

function readLocalFallbackIntrusionLogs(): SecurityIntrusionLogRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_INTRUSION_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as SecurityIntrusionLogRecord[])
      : [];
  } catch {
    return [];
  }
}

function appendLocalFallbackIntrusionLog(entry: SecurityIntrusionLogRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = readLocalFallbackIntrusionLogs();
    const next = [entry, ...existing].slice(0, 100);
    window.localStorage.setItem(
      LOCAL_INTRUSION_FALLBACK_KEY,
      JSON.stringify(next)
    );
  } catch {
    // ignore storage quota errors
  }
}

function readLocalFallbackBlockedTargets(): SecurityBlockedTargetRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_BLOCKED_TARGETS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as SecurityBlockedTargetRecord[])
      : [];
  } catch {
    return [];
  }
}

function writeLocalFallbackBlockedTargets(
  list: SecurityBlockedTargetRecord[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_BLOCKED_TARGETS_FALLBACK_KEY,
      JSON.stringify(list.slice(0, 150))
    );
  } catch {
    // ignore storage quota errors
  }
}

function isSecurityVaultMissingError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    isSchemaMissingError(error) ||
    error.code === '42P01' ||
    error.code === 'PGRST202' ||
    Boolean(error.message?.includes('security_intrusion_logs')) ||
    Boolean(error.message?.includes('security_blocked_targets')) ||
    Boolean(error.message?.includes('log_security_intrusion_event'))
  );
}

export async function logSecurityIntrusionEvent(params: {
  eventType: SecurityIntrusionEventType;
  severity?: SecurityIntrusionSeverity;
  attemptedEmail?: string | null;
  actorUserId?: string | null;
  details: string;
}): Promise<void> {
  try {
    const fp = await captureVisitorSecurityFingerprint();
    const severity: SecurityIntrusionSeverity =
      params.severity ||
      (params.eventType === 'brute_force_lockout' ||
      params.eventType === 'xss_injection_attempt' ||
      params.eventType === 'super_admin_new_device' ||
      params.eventType === 'super_admin_login_trap_triggered'
        ? 'critical'
        : params.eventType === 'unauthorized_admin_access' ||
            params.eventType === 'blocked_user_tamper' ||
            params.eventType === 'device_clone_blocked' ||
            params.eventType === 'multi_device_login' ||
            params.eventType === 'video_call_capture_attempt'
          ? 'high'
          : 'medium');

    const localFallbackEntry: SecurityIntrusionLogRecord = {
      id: `local-sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      event_type: params.eventType,
      severity,
      actor_user_id: params.actorUserId ?? null,
      attempted_email: params.attemptedEmail?.trim() || null,
      ip_address: fp.ipAddress,
      city: fp.city,
      region: fp.region,
      country: fp.country,
      isp: fp.isp,
      device_id: fp.deviceId,
      device_info: fp.deviceInfo,
      user_agent: fp.userAgent,
      details: params.details.slice(0, 500),
      is_ip_blocked: false,
      created_at: new Date().toISOString(),
    };

    const { error } = await supabase.rpc('log_security_intrusion_event', {
      p_event_type: params.eventType,
      p_severity: severity,
      p_attempted_email: params.attemptedEmail?.trim() || null,
      p_ip_address: fp.ipAddress,
      p_city: fp.city,
      p_region: fp.region,
      p_country: fp.country,
      p_isp: fp.isp,
      p_device_id: fp.deviceId,
      p_device_info: fp.deviceInfo,
      p_user_agent: fp.userAgent,
      p_details: params.details.slice(0, 500),
    });

    if (error) {
      appendLocalFallbackIntrusionLog(localFallbackEntry);
    }
  } catch {
    // Never throw from security logger
  }
}

export interface LoginFailTrackerState {
  failedCount: number;
  lockedUntilMs: number | null;
  lastEmail: string | null;
}

export function getLoginLockoutState(): LoginFailTrackerState & {
  isLocked: boolean;
  remainingSeconds: number;
} {
  if (typeof window === 'undefined') {
    return {
      failedCount: 0,
      lockedUntilMs: null,
      lastEmail: null,
      isLocked: false,
      remainingSeconds: 0,
    };
  }
  try {
    const raw = window.localStorage.getItem(LOGIN_FAIL_STORAGE_KEY);
    if (!raw) {
      return {
        failedCount: 0,
        lockedUntilMs: null,
        lastEmail: null,
        isLocked: false,
        remainingSeconds: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LoginFailTrackerState>;
    const now = Date.now();
    const lockedUntilMs =
      typeof parsed.lockedUntilMs === 'number' && parsed.lockedUntilMs > now
        ? parsed.lockedUntilMs
        : null;
    const failedCount =
      typeof parsed.failedCount === 'number' && parsed.failedCount > 0
        ? parsed.failedCount
        : 0;

    // Auto-reset expired lockout window
    if (
      typeof parsed.lockedUntilMs === 'number' &&
      parsed.lockedUntilMs > 0 &&
      parsed.lockedUntilMs <= now
    ) {
      window.localStorage.removeItem(LOGIN_FAIL_STORAGE_KEY);
      return {
        failedCount: 0,
        lockedUntilMs: null,
        lastEmail: null,
        isLocked: false,
        remainingSeconds: 0,
      };
    }

    const remainingSeconds = lockedUntilMs
      ? Math.max(0, Math.ceil((lockedUntilMs - now) / 1000))
      : 0;
    return {
      failedCount,
      lockedUntilMs,
      lastEmail: typeof parsed.lastEmail === 'string' ? parsed.lastEmail : null,
      isLocked: Boolean(lockedUntilMs && remainingSeconds > 0),
      remainingSeconds,
    };
  } catch {
    return {
      failedCount: 0,
      lockedUntilMs: null,
      lastEmail: null,
      isLocked: false,
      remainingSeconds: 0,
    };
  }
}

export async function recordFailedLoginAttempt(
  attemptedEmail: string,
  reasonMessage?: string
): Promise<{
  failedCount: number;
  isLockedNow: boolean;
  lockedUntilMs: number | null;
  remainingSeconds: number;
}> {
  const curr = getLoginLockoutState();
  const nextCount = curr.failedCount + 1;
  const shouldLock = nextCount >= LOGIN_LOCKOUT_THRESHOLD;
  const lockedUntilMs = shouldLock
    ? Date.now() + LOGIN_LOCKOUT_DURATION_MS
    : curr.lockedUntilMs;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        LOGIN_FAIL_STORAGE_KEY,
        JSON.stringify({
          failedCount: nextCount,
          lockedUntilMs,
          lastEmail: attemptedEmail.trim() || null,
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  const eventType: SecurityIntrusionEventType = shouldLock
    ? 'brute_force_lockout'
    : 'wrong_password';
  const severity: SecurityIntrusionSeverity = shouldLock
    ? 'critical'
    : nextCount >= 3
      ? 'high'
      : 'medium';

  const detailText = shouldLock
    ? `Auto-locked for 30 minutes after ${nextCount} failed login attempts for ${attemptedEmail || 'unknown email'}.`
    : nextCount >= 3
      ? `Repeated failed password login (#${nextCount} of ${LOGIN_LOCKOUT_THRESHOLD}) for ${attemptedEmail || 'unknown email'}${reasonMessage ? `: ${reasonMessage}` : '.'}`
      : `Wrong password / failed login attempt (#${nextCount}) for ${attemptedEmail || 'unknown email'}${reasonMessage ? `: ${reasonMessage}` : '.'}`;

  void logSecurityIntrusionEvent({
    eventType,
    severity,
    attemptedEmail,
    details: detailText,
  });

  const remainingSeconds = lockedUntilMs
    ? Math.max(0, Math.ceil((lockedUntilMs - Date.now()) / 1000))
    : 0;
  return {
    failedCount: nextCount,
    isLockedNow: shouldLock,
    lockedUntilMs,
    remainingSeconds,
  };
}

export function clearFailedLoginAttempts(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LOGIN_FAIL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

const SUSPICIOUS_INJECTION_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: '<script> tag', regex: /<\s*\/?\s*script\b/i },
  { label: 'javascript: URI', regex: /\bjavascript\s*:/i },
  { label: 'vbscript: URI', regex: /\bvbscript\s*:/i },
  { label: 'data:text/html payload', regex: /data\s*:\s*text\/html/i },
  {
    label: 'inline DOM event handler',
    regex: /\bon(?:error|load|click|mouseover|focus|submit|input)\s*=/i,
  },
  { label: '<iframe> / <object> injection', regex: /<\s*(?:iframe|object|embed)\b/i },
  { label: '<svg onload> injection', regex: /<\s*svg\b[^>]*\bon\w+\s*=/i },
  { label: 'document.cookie / eval()', regex: /\b(?:document\.cookie|eval\s*\(|window\.location\s*=)/i },
  {
    label: 'SQL injection pattern',
    regex: /(?:\bUNION\s+ALL?\s+SELECT\b|\bDROP\s+TABLE\b|;\s*DELETE\s+FROM\b|'\s*OR\s+'?1'?\s*=\s*'?1)/i,
  },
];

export function detectSuspiciousInjection(input: string | null | undefined): {
  detected: boolean;
  matchedRule: string | null;
} {
  if (!input || typeof input !== 'string') {
    return { detected: false, matchedRule: null };
  }
  const sample = input.slice(0, 2000);
  for (const rule of SUSPICIOUS_INJECTION_RULES) {
    if (rule.regex.test(sample)) {
      return { detected: true, matchedRule: rule.label };
    }
  }
  return { detected: false, matchedRule: null };
}

const spamSlidingWindows = new Map<string, number[]>();
const lastSpamLogAtMap = new Map<string, number>();

export function trackActionRateAndDetectSpam(
  actionKey: string,
  maxActions = 10,
  windowMs = 10_000
): { isSpam: boolean; shouldLog: boolean; recentCount: number } {
  const now = Date.now();
  const prev = spamSlidingWindows.get(actionKey) || [];
  const filtered = prev.filter((ts) => now - ts < windowMs);
  filtered.push(now);
  spamSlidingWindows.set(actionKey, filtered);

  const isSpam = filtered.length > maxActions;
  if (!isSpam) {
    return { isSpam: false, shouldLog: false, recentCount: filtered.length };
  }

  const lastLogAt = lastSpamLogAtMap.get(actionKey) || 0;
  const shouldLog = now - lastLogAt >= 30_000;
  if (shouldLog) {
    lastSpamLogAtMap.set(actionKey, now);
  }
  return { isSpam: true, shouldLog, recentCount: filtered.length };
}

export async function checkVisitorBlockedAndKillSwitch(): Promise<{
  blocked: boolean;
  deviceBlocked: boolean;
  ipBlocked: boolean;
  killSwitchActive: boolean;
  blockReason: string | null;
  fingerprint: VisitorSecurityFingerprint;
}> {
  const fingerprint = await captureVisitorSecurityFingerprint();
  const deviceId = fingerprint.deviceId;
  const ip = fingerprint.ipAddress;

  // Check local fallback cache first
  const localBlocked = readLocalFallbackBlockedTargets();
  const localDeviceMatch = localBlocked.find(
    (item) =>
      Boolean(deviceId) &&
      item.target_type === 'device' &&
      item.target_value === deviceId
  );
  const localIpMatch = localBlocked.find(
    (item) =>
      Boolean(ip) &&
      item.target_type === 'ip' &&
      item.target_value === ip
  );
  const localMatch = localDeviceMatch || localIpMatch;

  try {
    const { data, error } = await supabase.rpc('check_visitor_security_status', {
      p_ip: ip,
      p_device_id: deviceId,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0] as {
        blocked?: boolean;
        kill_switch_active?: boolean;
        block_reason?: string | null;
      };
      const killSwitchActive = Boolean(row.kill_switch_active);
      writeCachedEmergencyKillSwitch(killSwitchActive);
      const anyRemoteBlocked = Boolean(row.blocked);
      let remoteDeviceBlocked = false;
      if (anyRemoteBlocked && deviceId) {
        try {
          const { data: devData, error: devErr } = await supabase.rpc(
            'check_visitor_security_status',
            {
              p_ip: null,
              p_device_id: deviceId,
            }
          );
          if (!devErr && Array.isArray(devData) && devData.length > 0) {
            remoteDeviceBlocked = Boolean(
              (devData[0] as { blocked?: boolean }).blocked
            );
          }
        } catch {
          // ignore secondary check failure
        }
      }
      const deviceBlocked = remoteDeviceBlocked || Boolean(localDeviceMatch);
      const ipBlocked =
        (anyRemoteBlocked && !remoteDeviceBlocked) || Boolean(localIpMatch);
      return {
        blocked: anyRemoteBlocked || Boolean(localMatch),
        deviceBlocked,
        ipBlocked,
        killSwitchActive,
        blockReason: row.block_reason || localMatch?.reason || null,
        fingerprint,
      };
    }
  } catch {
    // Fall through to app_settings + local fallback
  }

  const killRes = await fetchEmergencyKillSwitchStatus();
  return {
    blocked: Boolean(localMatch),
    deviceBlocked: Boolean(localDeviceMatch),
    ipBlocked: Boolean(localIpMatch),
    killSwitchActive: killRes.enabled || readCachedEmergencyKillSwitch(),
    blockReason: localMatch?.reason || null,
    fingerprint,
  };
}

export async function fetchSecurityIntrusionLogs(): Promise<{
  logs: SecurityIntrusionLogRecord[];
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('security_intrusion_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      const localLogs = readLocalFallbackIntrusionLogs();
      return {
        logs: localLogs,
        tableMissing: isSecurityVaultMissingError(error),
      };
    }

    const remoteLogs = (data as SecurityIntrusionLogRecord[]) || [];
    const localLogs = readLocalFallbackIntrusionLogs();
    // Merge unsynced local-only logs if any
    const merged = [...remoteLogs, ...localLogs].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    return { logs: merged, tableMissing: false };
  } catch {
    return { logs: readLocalFallbackIntrusionLogs(), tableMissing: false };
  }
}

export async function fetchSecurityBlockedTargets(): Promise<{
  targets: SecurityBlockedTargetRecord[];
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('security_blocked_targets')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      return {
        targets: readLocalFallbackBlockedTargets(),
        tableMissing: isSecurityVaultMissingError(error),
      };
    }

    const rows = (data as SecurityBlockedTargetRecord[]) || [];
    writeLocalFallbackBlockedTargets(rows);
    return { targets: rows, tableMissing: false };
  } catch {
    return {
      targets: readLocalFallbackBlockedTargets(),
      tableMissing: false,
    };
  }
}

export async function toggleIpAndDeviceBlock(params: {
  ipAddress: string | null;
  deviceId: string | null;
  block: boolean;
  reason?: string;
  adminId: string;
}): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  const cleanIp = params.ipAddress?.trim() || null;
  const cleanDevice = params.deviceId?.trim() || null;
  if (!cleanIp && !cleanDevice) {
    return {
      ok: false,
      tableMissing: false,
      error: 'No IP address or Device ID recorded on this event.',
    };
  }

  const reason =
    params.reason?.trim() ||
    (params.block ? 'Blocked by Super Admin from Security Vault' : null);

  // Update local fallback list immediately
  const existingLocal = readLocalFallbackBlockedTargets();
  if (params.block) {
    const nextLocal = [...existingLocal];
    if (
      cleanIp &&
      !nextLocal.some((t) => t.target_type === 'ip' && t.target_value === cleanIp)
    ) {
      nextLocal.unshift({
        id: `local-ip-${Date.now()}`,
        target_type: 'ip',
        target_value: cleanIp,
        reason,
        blocked_by: params.adminId,
        created_at: new Date().toISOString(),
      });
    }
    if (
      cleanDevice &&
      !nextLocal.some(
        (t) => t.target_type === 'device' && t.target_value === cleanDevice
      )
    ) {
      nextLocal.unshift({
        id: `local-dev-${Date.now()}`,
        target_type: 'device',
        target_value: cleanDevice,
        reason,
        blocked_by: params.adminId,
        created_at: new Date().toISOString(),
      });
    }
    writeLocalFallbackBlockedTargets(nextLocal);
  } else {
    writeLocalFallbackBlockedTargets(
      existingLocal.filter(
        (t) =>
          !(cleanIp && t.target_type === 'ip' && t.target_value === cleanIp) &&
          !(
            cleanDevice &&
            t.target_type === 'device' &&
            t.target_value === cleanDevice
          )
      )
    );
  }

  try {
    if (params.block) {
      const inserts: Array<{
        target_type: 'ip' | 'device';
        target_value: string;
        reason: string | null;
        blocked_by: string;
      }> = [];
      if (cleanIp) {
        inserts.push({
          target_type: 'ip',
          target_value: cleanIp,
          reason,
          blocked_by: params.adminId,
        });
      }
      if (cleanDevice) {
        inserts.push({
          target_type: 'device',
          target_value: cleanDevice,
          reason,
          blocked_by: params.adminId,
        });
      }
      const { error: upsertErr } = await supabase
        .from('security_blocked_targets')
        .upsert(inserts, { onConflict: 'target_type,target_value' });

      if (upsertErr) {
        return {
          ok: false,
          tableMissing: isSecurityVaultMissingError(upsertErr),
          error: upsertErr.message,
        };
      }
    } else {
      if (cleanIp) {
        await supabase
          .from('security_blocked_targets')
          .delete()
          .eq('target_type', 'ip')
          .eq('target_value', cleanIp);
      }
      if (cleanDevice) {
        await supabase
          .from('security_blocked_targets')
          .delete()
          .eq('target_type', 'device')
          .eq('target_value', cleanDevice);
      }
    }

    // Sync is_ip_blocked flag across matching intrusion log rows
    if (cleanIp) {
      await supabase
        .from('security_intrusion_logs')
        .update({ is_ip_blocked: params.block })
        .eq('ip_address', cleanIp);
    }
    if (cleanDevice) {
      await supabase
        .from('security_intrusion_logs')
        .update({ is_ip_blocked: params.block })
        .eq('device_id', cleanDevice);
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to update IP/Device block status.',
    };
  }
}

export async function clearAllSecurityIntrusionLogs(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LOCAL_INTRUSION_FALLBACK_KEY);
    } catch {
      // ignore
    }
  }
  try {
    const { error } = await supabase
      .from('security_intrusion_logs')
      .delete()
      .not('id', 'is', null);
    if (error && !isSecurityVaultMissingError(error)) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to clear logs.',
    };
  }
}

// ============================================================================
// Super Admin Stealth Dual-Password Gatekeeper (Salted SHA-256 + 3-Attempt 30m Trap + 72h Session)
// ============================================================================

const SA_GATE_FAIL_STORAGE_KEY = 'fdc_sa_dual_gate_fails_v1';
const SA_GATE_UNLOCK_STORAGE_PREFIX = 'fdc_sa_dual_gate_unlock_v1_';
const VAULT_SECRET_HASH_ROUNDS = 10_000;
export const VAULT_SECRET_MIN_LENGTH = 6;
export const SUPER_ADMIN_GATE_LOCKOUT_THRESHOLD = 3;
export const SUPER_ADMIN_GATE_LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes
export const SUPER_ADMIN_GATE_TRUST_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours (3 days)

let inMemorySaGateFails: {
  failedCount: number;
  lockedUntilMs: number | null;
} = {
  failedCount: 0,
  lockedUntilMs: null,
};

export function isValidVaultSecret(secret: string): boolean {
  return secret.trim().length >= VAULT_SECRET_MIN_LENGTH;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeIteratedSaltedSha256(
  saltHex: string,
  secret: string
): Promise<string> {
  if (
    typeof crypto === 'undefined' ||
    !crypto.subtle ||
    typeof TextEncoder === 'undefined'
  ) {
    throw new Error(
      'Web Crypto SHA-256 is required to protect your Vault Security Passwords.'
    );
  }
  const encoder = new TextEncoder();
  let digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(`${saltHex}:fdc-sa-vault-secret-v1:${secret.trim()}`)
    )
  );

  for (let i = 1; i < VAULT_SECRET_HASH_ROUNDS; i += 1) {
    digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', digest.buffer)
    );
  }
  return bytesToHex(digest);
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashVaultSecretWithSalt(secret: string): Promise<string> {
  const clean = secret.trim();
  if (!isValidVaultSecret(clean)) {
    throw new Error(
      `Vault password must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`
    );
  }
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('Secure random generator is unavailable.');
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await computeIteratedSaltedSha256(saltHex, clean);
  return `v1$${saltHex}$${hashHex}`;
}

export async function verifyVaultSecretHash(
  secret: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  const clean = secret.trim();
  if (!clean || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const [, saltHex, expectedHashHex] = parts;
  if (!saltHex || !expectedHashHex) return false;
  try {
    const computedHex = await computeIteratedSaltedSha256(saltHex, clean);
    return constantTimeHexEqual(computedHex, expectedHashHex);
  } catch {
    return false;
  }
}

export const SUPER_ADMIN_PIN_MIN_LENGTH = 4;

export function isValidSuperAdminPin(pin: string): boolean {
  const clean = pin.trim();
  return clean.length >= SUPER_ADMIN_PIN_MIN_LENGTH && clean.length <= 32;
}

export async function hashSuperAdminPinWithSalt(pin: string): Promise<string> {
  const clean = pin.trim();
  if (!isValidSuperAdminPin(clean)) {
    throw new Error(
      `Security PIN must be at least ${SUPER_ADMIN_PIN_MIN_LENGTH} characters.`
    );
  }
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('Secure random generator is unavailable.');
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await computeIteratedSaltedSha256(saltHex, clean);
  return `v1$${saltHex}$${hashHex}`;
}

export async function verifySuperAdminPinHash(
  pin: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  return verifyVaultSecretHash(pin, storedHash);
}

export function getSuperAdminGateLockoutState(): {
  failedCount: number;
  isLocked: boolean;
  lockedUntilMs: number | null;
  remainingAttempts: number;
  remainingSeconds: number;
} {
  let state = { ...inMemorySaGateFails };
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SA_GATE_FAIL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<typeof state>;
        const storedCount =
          typeof parsed.failedCount === 'number' ? parsed.failedCount : 0;
        const storedLock =
          typeof parsed.lockedUntilMs === 'number'
            ? parsed.lockedUntilMs
            : null;
        state = {
          failedCount: Math.max(state.failedCount, storedCount),
          lockedUntilMs:
            state.lockedUntilMs && storedLock
              ? Math.max(state.lockedUntilMs, storedLock)
              : state.lockedUntilMs || storedLock,
        };
      }
    } catch {
      // ignore storage errors
    }
  }

  const now = Date.now();
  if (state.lockedUntilMs && state.lockedUntilMs <= now) {
    inMemorySaGateFails = { failedCount: 0, lockedUntilMs: null };
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(SA_GATE_FAIL_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return {
      failedCount: 0,
      isLocked: false,
      lockedUntilMs: null,
      remainingAttempts: SUPER_ADMIN_GATE_LOCKOUT_THRESHOLD,
      remainingSeconds: 0,
    };
  }

  const remainingSeconds = state.lockedUntilMs
    ? Math.max(0, Math.ceil((state.lockedUntilMs - now) / 1000))
    : 0;
  const isLocked = Boolean(state.lockedUntilMs && remainingSeconds > 0);
  const remainingAttempts = isLocked
    ? 0
    : Math.max(0, SUPER_ADMIN_GATE_LOCKOUT_THRESHOLD - state.failedCount);

  return {
    failedCount: state.failedCount,
    isLocked,
    lockedUntilMs: state.lockedUntilMs,
    remainingAttempts,
    remainingSeconds,
  };
}

export async function recordFailedSuperAdminGateAttempt(params: {
  email?: string | null;
  actorUserId?: string | null;
  enteredMatchingTrap?: boolean;
}): Promise<{
  failedCount: number;
  isLockedNow: boolean;
  remainingAttempts: number;
  remainingSeconds: number;
}> {
  const curr = getSuperAdminGateLockoutState();
  const nextCount = curr.failedCount + 1;
  const shouldLock = nextCount >= SUPER_ADMIN_GATE_LOCKOUT_THRESHOLD;
  const lockedUntilMs = shouldLock
    ? Date.now() + SUPER_ADMIN_GATE_LOCKOUT_DURATION_MS
    : curr.lockedUntilMs;

  inMemorySaGateFails = { failedCount: nextCount, lockedUntilMs };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        SA_GATE_FAIL_STORAGE_KEY,
        JSON.stringify(inMemorySaGateFails)
      );
    } catch {
      // ignore storage errors
    }
  }

  if (shouldLock) {
    void logSecurityIntrusionEvent({
      eventType: 'super_admin_login_trap_triggered',
      severity: 'critical',
      attemptedEmail: params.email ?? null,
      actorUserId: params.actorUserId ?? null,
      details: params.enteredMatchingTrap
        ? `CRITICAL: Super Admin Stealth Login Trap triggered after ${nextCount} failed attempts (matching passwords entered in disguised "New Password" / "Confirm Password" boxes). Full app locked for 30 minutes.`
        : `CRITICAL: Super Admin Stealth Dual-Password Gate locked for 30 minutes after ${nextCount} failed unlock attempts.`,
    });
  }

  const remainingSeconds = lockedUntilMs
    ? Math.max(0, Math.ceil((lockedUntilMs - Date.now()) / 1000))
    : 0;
  const remainingAttempts = shouldLock
    ? 0
    : Math.max(0, SUPER_ADMIN_GATE_LOCKOUT_THRESHOLD - nextCount);

  return {
    failedCount: nextCount,
    isLockedNow: shouldLock,
    remainingAttempts,
    remainingSeconds,
  };
}

export function clearFailedSuperAdminGateAttempts(): void {
  inMemorySaGateFails = { failedCount: 0, lockedUntilMs: null };
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SA_GATE_FAIL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface StoredSaGateUnlockRecord {
  unlockedAt: number;
  expiresAt: number;
  deviceId: string;
  deviceFingerprint: string;
}

export function readValidSuperAdminGateUnlock(
  uid?: string | null,
  deviceId?: string | null,
  deviceFingerprint?: string | null
): {
  valid: boolean;
  unlockedAt: number | null;
  expiresAt: number | null;
} {
  if (typeof window === 'undefined' || !uid) {
    return { valid: false, unlockedAt: null, expiresAt: null };
  }
  try {
    const raw = window.localStorage.getItem(
      `${SA_GATE_UNLOCK_STORAGE_PREFIX}${uid}`
    );
    if (!raw) return { valid: false, unlockedAt: null, expiresAt: null };
    const parsed = JSON.parse(raw) as Partial<StoredSaGateUnlockRecord>;
    const now = Date.now();
    if (
      typeof parsed.unlockedAt !== 'number' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= now
    ) {
      return { valid: false, unlockedAt: null, expiresAt: null };
    }
    if (deviceId && parsed.deviceId && parsed.deviceId !== deviceId) {
      return { valid: false, unlockedAt: null, expiresAt: null };
    }
    if (
      deviceFingerprint &&
      parsed.deviceFingerprint &&
      parsed.deviceFingerprint !== deviceFingerprint
    ) {
      return { valid: false, unlockedAt: null, expiresAt: null };
    }
    return {
      valid: true,
      unlockedAt: parsed.unlockedAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return { valid: false, unlockedAt: null, expiresAt: null };
  }
}

export function writeSuperAdminGateUnlock(
  uid: string,
  deviceId: string,
  deviceFingerprint: string
): number {
  const unlockedAt = Date.now();
  const expiresAt = unlockedAt + SUPER_ADMIN_GATE_TRUST_TTL_MS;
  if (typeof window !== 'undefined' && uid) {
    try {
      const payload: StoredSaGateUnlockRecord = {
        unlockedAt,
        expiresAt,
        deviceId,
        deviceFingerprint,
      };
      window.localStorage.setItem(
        `${SA_GATE_UNLOCK_STORAGE_PREFIX}${uid}`,
        JSON.stringify(payload)
      );
    } catch {
      // ignore storage errors
    }
  }
  return expiresAt;
}

export function clearSuperAdminGateUnlock(uid?: string | null): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(`${SA_GATE_UNLOCK_STORAGE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

