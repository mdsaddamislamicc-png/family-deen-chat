export const PASSWORD_RESET_SCHEME = 'familydeenchat:';
export const PASSWORD_RESET_HOST = 'reset-password';
const MAX_RECOVERY_URL_LENGTH = 8192;
const HANDLED_URL_TTL_MS = 60_000;

export type ParsedRecoveryLink =
  | { kind: 'ignored' }
  | { kind: 'error'; message: string }
  | { kind: 'implicit_tokens'; accessToken: string; refreshToken: string }
  | { kind: 'pkce_code'; code: string }
  | { kind: 'token_hash'; tokenHash: string; otpType: 'recovery' };

export interface RecoveryAuthClient {
  setSession: (params: {
    access_token: string;
    refresh_token: string;
  }) => Promise<{ error: { message: string } | null }>;
  exchangeCodeForSession: (
    authCode: string
  ) => Promise<{ error: { message: string } | null }>;
  verifyOtp: (params: {
    token_hash: string;
    type: 'recovery';
  }) => Promise<{ error: { message: string } | null }>;
}

export interface ConsumeRecoveryResult {
  handled: boolean;
  ok: boolean;
  error?: string;
}

let inlineOtpResetActive = false;
const recentlyHandledFingerprints = new Map<string, number>();

export function setInlineOtpResetInProgress(active: boolean): void {
  inlineOtpResetActive = active;
}

export function isInlineOtpResetInProgress(): boolean {
  return inlineOtpResetActive;
}

/**
 * Strips non-digit characters from an email OTP code and caps length to 8 digits.
 * Supabase defaults to 6-digit recovery OTPs (and allows up to 8 digits).
 */
export function sanitizeRecoveryOtp(raw: string): string {
  return String(raw || '')
    .replace(/\D/g, '')
    .slice(0, 8);
}

export function isValidRecoveryOtp(raw: string): boolean {
  const clean = sanitizeRecoveryOtp(raw);
  return clean.length >= 6 && clean.length <= 8;
}

export function formatFriendlyRecoveryError(
  rawCode?: string | null,
  rawMessage?: string | null
): string {
  const combined = `${rawCode || ''} ${rawMessage || ''}`.toLowerCase();
  if (
    combined.includes('otp_expired') ||
    combined.includes('expired') ||
    combined.includes('invalid') ||
    combined.includes('access_denied') ||
    combined.includes('flow_state_not_found') ||
    combined.includes('code verifier')
  ) {
    return 'This reset link is invalid or expired. Tap "Forgot Password?" and use the 6-digit email OTP right inside the app.';
  }
  const cleanMsg = (rawMessage || '').replace(/\+/g, ' ').trim();
  if (cleanMsg && cleanMsg.length <= 180) {
    return cleanMsg;
  }
  return 'Could not verify the password reset link. Please request a new reset code inside Forgot Password.';
}

/**
 * Non-reversible compact fingerprint used purely for short-term URL deduplication
 * so raw recovery tokens/codes are never kept in memory logs or sets.
 */
function fingerprintUrl(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${value.length}:${(hash >>> 0).toString(16)}`;
}

function pruneHandledFingerprints(now: number): void {
  for (const [key, ts] of recentlyHandledFingerprints.entries()) {
    if (now - ts > HANDLED_URL_TTL_MS) {
      recentlyHandledFingerprints.delete(key);
    }
  }
}

/**
 * Parses and strictly validates a native Android deep link
 * (`familydeenchat://reset-password`) or same-origin web recovery URL.
 * Supports implicit hash tokens, PKCE `?code=`, direct `?token_hash=`, and error payloads.
 */
export function parsePasswordRecoveryDeepLink(
  rawUrl: string,
  allowedWebOrigin?: string
): ParsedRecoveryLink {
  if (typeof rawUrl !== 'string') return { kind: 'ignored' };
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_RECOVERY_URL_LENGTH) {
    return { kind: 'ignored' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'ignored' };
  }

  const protocol = parsed.protocol.toLowerCase();
  const isNativeResetScheme =
    protocol === PASSWORD_RESET_SCHEME &&
    parsed.host.toLowerCase() === PASSWORD_RESET_HOST;

  const expectedOrigin =
    allowedWebOrigin ??
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : undefined);

  const isAllowedWebOrigin =
    Boolean(expectedOrigin) &&
    (protocol === 'https:' || protocol === 'http:') &&
    parsed.origin === expectedOrigin;

  if (!isNativeResetScheme && !isAllowedWebOrigin) {
    return { kind: 'ignored' };
  }

  const queryParams = parsed.searchParams;
  const rawHash = parsed.hash ? parsed.hash.replace(/^#/, '') : '';
  const hashParams = new URLSearchParams(rawHash);

  const readParam = (name: string): string =>
    (hashParams.get(name) || queryParams.get(name) || '').trim();

  const errorCode = readParam('error_code') || readParam('error');
  const errorDesc = readParam('error_description');
  const paramType = readParam('type').toLowerCase();

  if (errorCode || errorDesc) {
    if (isNativeResetScheme || paramType === 'recovery') {
      return {
        kind: 'error',
        message: formatFriendlyRecoveryError(errorCode, errorDesc),
      };
    }
    return { kind: 'ignored' };
  }

  // On custom native scheme `familydeenchat://reset-password`, the host itself is
  // dedicated exclusively to password recovery, so reject only explicit non-recovery types.
  if (paramType && paramType !== 'recovery') {
    return { kind: 'ignored' };
  }

  const isRecoveryConfirmed = isNativeResetScheme || paramType === 'recovery';
  if (!isRecoveryConfirmed) {
    return { kind: 'ignored' };
  }

  const accessToken = readParam('access_token');
  const refreshToken = readParam('refresh_token');
  if (accessToken && refreshToken) {
    return {
      kind: 'implicit_tokens',
      accessToken,
      refreshToken,
    };
  }

  const tokenHash = readParam('token_hash');
  if (tokenHash) {
    return {
      kind: 'token_hash',
      tokenHash,
      otpType: 'recovery',
    };
  }

  const code = readParam('code');
  if (code) {
    return {
      kind: 'pkce_code',
      code,
    };
  }

  if (isNativeResetScheme) {
    return {
      kind: 'error',
      message: formatFriendlyRecoveryError(
        'missing_token',
        'Reset link is incomplete or expired.'
      ),
    };
  }

  return { kind: 'ignored' };
}

/**
 * Exchanges recovery credentials from a validated deep link or web URL via Supabase Auth.
 * Deduplicates repeat delivery (e.g. cold-start getLaunchUrl + warm appUrlOpen).
 */
export async function consumePasswordRecoveryUrl(
  rawUrl: string,
  authClient: RecoveryAuthClient,
  allowedWebOrigin?: string
): Promise<ConsumeRecoveryResult> {
  const parsed = parsePasswordRecoveryDeepLink(rawUrl, allowedWebOrigin);
  if (parsed.kind === 'ignored') {
    return { handled: false, ok: false };
  }

  const now = Date.now();
  pruneHandledFingerprints(now);
  const key = fingerprintUrl(rawUrl.trim());
  if (recentlyHandledFingerprints.has(key)) {
    return { handled: false, ok: false };
  }
  recentlyHandledFingerprints.set(key, now);

  if (parsed.kind === 'error') {
    return { handled: true, ok: false, error: parsed.message };
  }

  try {
    if (parsed.kind === 'implicit_tokens') {
      const { error } = await authClient.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) {
        return {
          handled: true,
          ok: false,
          error: formatFriendlyRecoveryError(null, error.message),
        };
      }
      return { handled: true, ok: true };
    }

    if (parsed.kind === 'token_hash') {
      const { error } = await authClient.verifyOtp({
        token_hash: parsed.tokenHash,
        type: 'recovery',
      });
      if (error) {
        return {
          handled: true,
          ok: false,
          error: formatFriendlyRecoveryError(null, error.message),
        };
      }
      return { handled: true, ok: true };
    }

    const { error } = await authClient.exchangeCodeForSession(parsed.code);
    if (error) {
      return {
        handled: true,
        ok: false,
        error: formatFriendlyRecoveryError(null, error.message),
      };
    }
    return { handled: true, ok: true };
  } catch (err) {
    return {
      handled: true,
      ok: false,
      error: formatFriendlyRecoveryError(
        null,
        err instanceof Error ? err.message : null
      ),
    };
  }
}
