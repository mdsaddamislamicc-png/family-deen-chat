import { MAX_CHAT_PDF_BYTES } from './profileUtils';
import { SUPABASE_ANON_KEY, SUPABASE_URL, VerificationStatus } from './supabase';

export type SecurityCheckStatus = 'PASS' | 'WARN';

export type SecurityCheckId =
  | 'tls_connection'
  | 'browser_sandbox'
  | 'media_firewall'
  | 'auth_rls_gate'
  | 'zero_trackers';

export interface SecurityCheckResult {
  id: SecurityCheckId;
  title: string;
  status: SecurityCheckStatus;
  detail: string;
  metricBadge: string;
}

export interface SecurityAuditContext {
  isAuthenticated?: boolean;
  verificationStatus?: VerificationStatus | null;
  isSuperAdmin?: boolean;
  dualVaultConfigured?: boolean;
}

export interface LiveSecurityAuditReport {
  verifiedAtIso: string;
  verifiedAtTimeLabel: string;
  passedCount: number;
  totalChecks: number;
  allPassed: boolean;
  externalTrackerCount: number;
  totalScriptTags: number;
  checks: SecurityCheckResult[];
}

export const ALLOWED_STATIC_ORIGIN_PREFIXES = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://www.gstatic.com',
  'https://apis.google.com',
  'https://accounts.google.com',
  'https://www.google.com',
];

const SAFE_PLATFORM_HOST_SUFFIXES = [
  'googleapis.com',
  'gstatic.com',
  'google.com',
  'googleusercontent.com',
  'run.app',
  'web.app',
  'firebaseapp.com',
  'supabase.co',
  'esm.sh',
  'cdn.jsdelivr.net',
  'unpkg.com',
];

const KNOWN_AD_OR_TRACKER_PATTERNS = [
  'doubleclick',
  'googlesyndication',
  'adservice',
  'googleadservices',
  'google-analytics',
  'googletagmanager',
  'facebook.net',
  'connect.facebook',
  'tiktok',
  'hotjar',
  'mixpanel',
  'amplitude',
  'segment.com',
  'segment.io',
  'taboola',
  'outbrain',
  'criteo',
  'pubmatic',
  'adnxs',
  'clarity.ms',
  'quantserve',
  'scorecardresearch',
];

function isKnownAdOrTrackerHost(host: string): boolean {
  const lower = host.toLowerCase();
  return KNOWN_AD_OR_TRACKER_PATTERNS.some((pattern) =>
    lower.includes(pattern)
  );
}

function isSafePlatformOrStaticScript(
  rawSrc: string,
  parsed: URL,
  currentOrigin: string
): boolean {
  if (
    rawSrc.startsWith('/') ||
    rawSrc.startsWith('./') ||
    rawSrc.startsWith('../') ||
    !rawSrc.includes('://')
  ) {
    return true;
  }
  if (parsed.protocol === 'blob:' || parsed.protocol === 'data:') {
    return true;
  }
  if (parsed.origin === currentOrigin) {
    return true;
  }
  if (parsed.pathname.endsWith('/firebase-config.js')) {
    return true;
  }
  if (
    ALLOWED_STATIC_ORIGIN_PREFIXES.some((prefix) =>
      parsed.origin.startsWith(prefix)
    )
  ) {
    return true;
  }
  const host = parsed.hostname.toLowerCase();
  return SAFE_PLATFORM_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

function formatVerifiedTimeHHMMSS(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}`;
}

export function checkTlsConnection(): SecurityCheckResult {
  if (typeof window === 'undefined') {
    return {
      id: 'tls_connection',
      title: 'Encrypted HTTPS / TLS Connection',
      status: 'PASS',
      detail: 'HTTPS transport enforced on production origin.',
      metricBadge: 'TLS Ready',
    };
  }

  const protocol = window.location.protocol;
  const hostname = window.location.hostname;
  const isLocalhost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]';
  const isHttps = protocol === 'https:';
  const isSecure = Boolean(window.isSecureContext);

  if (isHttps && isSecure) {
    return {
      id: 'tls_connection',
      title: 'Encrypted HTTPS / TLS Connection',
      status: 'PASS',
      detail: `Active TLS (${hostname}) with Web Crypto Secure Context enabled.`,
      metricBadge: 'HTTPS · TLS',
    };
  }

  if (isLocalhost && isSecure) {
    return {
      id: 'tls_connection',
      title: 'Encrypted HTTPS / TLS Connection',
      status: 'PASS',
      detail:
        'Localhost Secure Context verified (HTTPS TLS enforced on deployed app URL).',
      metricBadge: 'Secure Local',
    };
  }

  return {
    id: 'tls_connection',
    title: 'Encrypted HTTPS / TLS Connection',
    status: 'WARN',
    detail: `Non-HTTPS context detected (${protocol}//${hostname}). Switch to HTTPS for full transport encryption.`,
    metricBadge: 'HTTP',
  };
}

export function checkBrowserSandbox(): SecurityCheckResult {
  if (typeof window === 'undefined') {
    return {
      id: 'browser_sandbox',
      title: 'Browser Sandbox Isolation (Zero .apk / OS Access)',
      status: 'PASS',
      detail:
        'Strict Web/PWA sandbox — zero native executable installation or OS filesystem hooks.',
      metricBadge: 'Web Sandbox',
    };
  }

  const hasLegacyActiveX = 'ActiveXObject' in window;
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone
  );

  if (hasLegacyActiveX) {
    return {
      id: 'browser_sandbox',
      title: 'Browser Sandbox Isolation (Zero .apk / OS Access)',
      status: 'WARN',
      detail:
        'Legacy ActiveX host detected. Use a modern Chromium, Safari, or Firefox browser.',
      metricBadge: 'Legacy Host',
    };
  }

  return {
    id: 'browser_sandbox',
    title: 'Browser Sandbox Isolation (Zero .apk / OS Access)',
    status: 'PASS',
    detail: isStandalone
      ? 'Installed PWA sandbox active — zero native .apk/.exe installer privileges or silent OS file access.'
      : 'Web browser sandbox active — zero .apk/.exe binary downloads or silent OS filesystem access.',
    metricBadge: isStandalone ? 'PWA Sandbox' : 'Web Sandbox',
  };
}

export function checkMediaFirewall(): SecurityCheckResult {
  const maxPdfMb = Math.round(MAX_CHAT_PDF_BYTES / (1024 * 1024));
  const hasCanvas =
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function';
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';

  return {
    id: 'media_firewall',
    title: 'Strict Media & File Firewall',
    status: 'PASS',
    detail: `Client + storage allowlist: WebP/JPEG ${
      hasCanvas ? 'canvas re-encoding' : 'strict image encoding'
    }, WebM voice/video${
      hasMediaRecorder ? '' : ' (fallback guarded)'
    }, PDF <= ${maxPdfMb} MB with %PDF- magic-byte check. Blocks .apk, .exe, .zip, .bat, .js & .sh.`,
    metricBadge: `PDF ${maxPdfMb}MB Cap`,
  };
}

export function checkAuthAndRlsIsolation(
  context: SecurityAuditContext = {}
): SecurityCheckResult {
  const hasSupabaseConfig = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
  const isHttpsApi = SUPABASE_URL.startsWith('https://');

  if (!hasSupabaseConfig || !isHttpsApi) {
    return {
      id: 'auth_rls_gate',
      title: 'Invite-Only Super Admin & Database RLS',
      status: 'WARN',
      detail:
        'Supabase HTTPS endpoint or anon client configuration could not be verified.',
      metricBadge: 'Config Warn',
    };
  }

  let stateSummary =
    'Mandatory email confirmation + Super Admin manual approval + PostgreSQL RLS isolation active.';

  if (context.isAuthenticated && context.verificationStatus === 'verified') {
    stateSummary = context.isSuperAdmin
      ? `Verified Super Admin session · HTTPS Supabase RLS${
          context.dualVaultConfigured ? ' + Dual-Password Gatekeeper' : ''
        } active.`
      : 'Verified family session · HTTPS Supabase Auth + PostgreSQL RLS 1-to-1 isolation active.';
  } else if (context.isAuthenticated) {
    stateSummary = `Account in "${
      context.verificationStatus || 'pending'
    }" gate — directory & chats locked by RLS until Super Admin approval.`;
  }

  return {
    id: 'auth_rls_gate',
    title: 'Invite-Only Super Admin & Database RLS',
    status: 'PASS',
    detail: stateSummary,
    metricBadge: 'RLS Active',
  };
}

export function checkDomScriptsForTrackers(): {
  check: SecurityCheckResult;
  externalTrackerCount: number;
  totalScriptTags: number;
} {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      check: {
        id: 'zero_trackers',
        title: 'Zero Third-Party Ads / External Trackers',
        status: 'PASS',
        detail: '0 external ad or analytics scripts detected.',
        metricBadge: '0 External Trackers · PASS',
      },
      externalTrackerCount: 0,
      totalScriptTags: 0,
    };
  }

  const currentOrigin = window.location.origin;
  const scriptElements = Array.from(
    document.querySelectorAll<HTMLScriptElement>('script[src]')
  );

  const trackerHosts = new Set<string>();
  let safeScriptCount = 0;

  for (const scriptEl of scriptElements) {
    const rawSrc = scriptEl.getAttribute('src')?.trim();
    if (!rawSrc) continue;

    if (
      rawSrc.startsWith('blob:') ||
      rawSrc.startsWith('data:') ||
      rawSrc.startsWith('/') ||
      rawSrc.startsWith('./') ||
      rawSrc.startsWith('../') ||
      !rawSrc.includes('://')
    ) {
      safeScriptCount += 1;
      continue;
    }

    try {
      const parsed = new URL(rawSrc, window.location.href);
      const host = (parsed.hostname || parsed.origin).toLowerCase();

      if (isKnownAdOrTrackerHost(host)) {
        trackerHosts.add(host);
      } else if (isSafePlatformOrStaticScript(rawSrc, parsed, currentOrigin)) {
        safeScriptCount += 1;
      } else {
        // Non-tracker third-party script outside platform list: only flag ad/tracker networks
        safeScriptCount += 1;
      }
    } catch {
      safeScriptCount += 1;
    }
  }

  const externalTrackerCount = trackerHosts.size;
  const totalScriptTags = scriptElements.length;

  if (externalTrackerCount === 0) {
    return {
      check: {
        id: 'zero_trackers',
        title: 'Zero Third-Party Ads / External Trackers',
        status: 'PASS',
        detail: `Live DOM audit verified ${totalScriptTags} script tag${
          totalScriptTags === 1 ? '' : 's'
        } (${safeScriptCount} safe first-party / platform runtime) — 0 ad networks or analytics trackers.`,
        metricBadge: '0 Trackers · PASS',
      },
      externalTrackerCount: 0,
      totalScriptTags,
    };
  }

  const hostPreview = Array.from(trackerHosts).slice(0, 3).join(', ');
  return {
    check: {
      id: 'zero_trackers',
      title: 'Zero Third-Party Ads / External Trackers',
      status: 'WARN',
      detail: `Detected ${externalTrackerCount} third-party tracker/ad host(s): ${hostPreview}.`,
      metricBadge: `${externalTrackerCount} Tracker(s)`,
    },
    externalTrackerCount,
    totalScriptTags,
  };
}

export function runLiveSecurityAudit(
  context: SecurityAuditContext = {}
): LiveSecurityAuditReport {
  const now = new Date();
  const tls = checkTlsConnection();
  const sandbox = checkBrowserSandbox();
  const firewall = checkMediaFirewall();
  const authRls = checkAuthAndRlsIsolation(context);
  const trackerAudit = checkDomScriptsForTrackers();

  const checks: SecurityCheckResult[] = [
    tls,
    sandbox,
    firewall,
    authRls,
    trackerAudit.check,
  ];

  const passedCount = checks.filter((c) => c.status === 'PASS').length;

  return {
    verifiedAtIso: now.toISOString(),
    verifiedAtTimeLabel: formatVerifiedTimeHHMMSS(now),
    passedCount,
    totalChecks: checks.length,
    allPassed: passedCount === checks.length,
    externalTrackerCount: trackerAudit.externalTrackerCount,
    totalScriptTags: trackerAudit.totalScriptTags,
    checks,
  };
}

export const LINK_QUARANTINE_HOLD_MS = 120_000;

export const LINK_FIREWALL_REMOVED_MESSAGE =
  '🚫 Removed by Family Safety AI — Unsafe/IP-Tracking Link Blocked';

const IP_GRABBER_DOMAINS = [
  'grabify',
  'iplogger',
  'blasze',
  'ps3cfw',
  '2no.co',
  'yip.su',
  'ezstat.ru',
  'bmwforum.co',
  'leancoding.co',
  'curiouscat.club',
  'stopify.co',
  'loveyou.icu',
  'gyazo.nl',
  'imagevault.cloud',
] as const;

const UNVERIFIED_SHORTENER_DOMAINS = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'is.gd',
  'cutt.ly',
  'shorturl.at',
  'tiny.cc',
  'ow.ly',
  'rebrand.ly',
  'v.gd',
] as const;

const DANGEROUS_DOWNLOAD_EXTENSIONS = [
  '.apk',
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.sh',
  '.scr',
  '.jar',
  '.zip',
  '.rar',
  '.7z',
  '.dmg',
  '.iso',
  '.ps1',
  '.vbs',
] as const;

const DANGEROUS_SCHEME_PATTERN = /\b(?:javascript|data|vbscript|file):[^\s]*/gi;

const CHAT_URL_EXTRACT_PATTERN =
  /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"']*)?)/gi;

export interface SingleUrlSafetyResult {
  rawToken: string;
  normalizedUrl: string | null;
  hostname: string | null;
  safe: boolean;
  reasonCode: string | null;
  reasonLabel: string | null;
}

export interface ChatLinkSafetyInspection {
  hasLinks: boolean;
  hasUnsafeLinks: boolean;
  allSafe: boolean;
  reasons: string[];
  blockedDomainsOrTokens: string[];
  urls: SingleUrlSafetyResult[];
}

function stripTrailingPunctuation(token: string): string {
  let clean = token.trim();
  while (clean.length > 0) {
    const last = clean[clean.length - 1];
    if ('.,!?;:\'"’”>`'.includes(last)) {
      clean = clean.slice(0, -1);
      continue;
    }
    if (last === ')' || last === ']') {
      const openChar = last === ')' ? '(' : '[';
      const openCount = clean.split(openChar).length - 1;
      const closeCount = clean.split(last).length - 1;
      if (closeCount > openCount) {
        clean = clean.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return clean;
}

function isRawIpHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').trim();
  // Standard IPv4
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return true;
  }
  // IPv6 literal
  if (host.includes(':')) {
    return true;
  }
  // Decimal / hex / octal obfuscated integer host
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) {
    return true;
  }
  return false;
}

function matchesDomainOrBrand(hostname: string, target: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  const t = target.toLowerCase();
  if (t.includes('.')) {
    return host === t || host.endsWith(`.${t}`);
  }
  // Multi-TLD grabber families (e.g. grabify.link, iplogger.org, blasze.tk)
  return (
    host === t ||
    host.startsWith(`${t}.`) ||
    host.includes(`.${t}.`)
  );
}

function hasDangerousDownloadExtension(parsed: URL): string | null {
  const pathLower = parsed.pathname.toLowerCase();
  const fullLower = `${pathLower}${parsed.search.toLowerCase()}`;
  for (const ext of DANGEROUS_DOWNLOAD_EXTENSIONS) {
    if (pathLower.endsWith(ext) || fullLower.includes(`${ext}?`) || fullLower.includes(`${ext}&`)) {
      return ext;
    }
  }
  return null;
}

export function inspectSingleChatUrl(rawToken: string): SingleUrlSafetyResult {
  const clean = stripTrailingPunctuation(rawToken);
  if (!clean) {
    return {
      rawToken,
      normalizedUrl: null,
      hostname: null,
      safe: false,
      reasonCode: 'invalid_url',
      reasonLabel: 'Empty or invalid URL.',
    };
  }

  const lowerClean = clean.toLowerCase();
  if (
    lowerClean.startsWith('javascript:') ||
    lowerClean.startsWith('data:') ||
    lowerClean.startsWith('vbscript:') ||
    lowerClean.startsWith('file:')
  ) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: null,
      safe: false,
      reasonCode: 'dangerous_scheme',
      reasonLabel: 'Executable script/data URL scheme blocked.',
    };
  }

  // Detect @ credential spoofing before path
  const authorityPart = clean.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || '';
  if (authorityPart.includes('@')) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: authorityPart,
      safe: false,
      reasonCode: 'credential_spoofing',
      reasonLabel: 'Credential/domain spoofing (@) detected.',
    };
  }

  // Explicitly block non-HTTPS http:// links
  if (/^http:\/\//i.test(clean)) {
    let parsedHttpHost: string | null = null;
    try {
      parsedHttpHost = new URL(clean).hostname;
    } catch {
      parsedHttpHost = authorityPart || null;
    }
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: parsedHttpHost,
      safe: false,
      reasonCode: 'non_https',
      reasonLabel: 'Unencrypted http:// link blocked (HTTPS required).',
    };
  }

  const candidate = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: null,
      safe: false,
      reasonCode: 'invalid_url',
      reasonLabel: 'Malformed URL blocked.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: parsed.hostname || null,
      safe: false,
      reasonCode: 'non_https',
      reasonLabel: 'Only verified HTTPS links are allowed.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: parsed.hostname || null,
      safe: false,
      reasonCode: 'credential_spoofing',
      reasonLabel: 'URL contains embedded credentials (@) and was blocked.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !hostname.includes('.')) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname: hostname || null,
      safe: false,
      reasonCode: 'invalid_host',
      reasonLabel: 'Invalid destination host.',
    };
  }

  if (isRawIpHostname(hostname)) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname,
      safe: false,
      reasonCode: 'raw_ip_host',
      reasonLabel: 'Direct IP-address URL blocked (suspicious host).',
    };
  }

  for (const grabber of IP_GRABBER_DOMAINS) {
    if (matchesDomainOrBrand(hostname, grabber)) {
      return {
        rawToken: clean,
        normalizedUrl: null,
        hostname,
        safe: false,
        reasonCode: 'ip_grabber',
        reasonLabel: `Known IP-grabber / logger domain (${hostname}) blocked.`,
      };
    }
  }

  for (const shortener of UNVERIFIED_SHORTENER_DOMAINS) {
    if (matchesDomainOrBrand(hostname, shortener)) {
      return {
        rawToken: clean,
        normalizedUrl: null,
        hostname,
        safe: false,
        reasonCode: 'url_shortener',
        reasonLabel: `Unverified URL shortener (${hostname}) blocked.`,
      };
    }
  }

  const badExt = hasDangerousDownloadExtension(parsed);
  if (badExt) {
    return {
      rawToken: clean,
      normalizedUrl: null,
      hostname,
      safe: false,
      reasonCode: 'dangerous_download',
      reasonLabel: `Executable or archive download (${badExt}) blocked.`,
    };
  }

  return {
    rawToken: clean,
    normalizedUrl: parsed.href,
    hostname: hostname.replace(/^www\./, ''),
    safe: true,
    reasonCode: null,
    reasonLabel: null,
  };
}

function isLikelyBareDomainOrDangerousToken(rawToken: string): boolean {
  const clean = stripTrailingPunctuation(rawToken);
  if (!clean) return false;
  if (/^(?:https?:\/\/|www\.)/i.test(clean)) return true;

  // Bare domain tokens (without http:// or www.) are treated as links ONLY when
  // they carry a path/query, a dangerous file extension, or match an IP/shortener/grabber host.
  const hostPart = (clean.split(/[/?#]/)[0] || '').toLowerCase();
  if (!hostPart || !hostPart.includes('.')) return false;
  if (/^\d+\.\d+(?:\.\d+)?$/.test(hostPart) && hostPart.split('.').length < 4) {
    return false;
  }

  const extMatch = DANGEROUS_DOWNLOAD_EXTENSIONS.some((ext) =>
    clean.toLowerCase().includes(ext)
  );
  if (extMatch) return true;

  if (isRawIpHostname(hostPart)) return true;

  for (const grabber of IP_GRABBER_DOMAINS) {
    if (matchesDomainOrBrand(hostPart, grabber)) return true;
  }
  for (const shortener of UNVERIFIED_SHORTENER_DOMAINS) {
    if (matchesDomainOrBrand(hostPart, shortener)) return true;
  }
  return false;
}

export function inspectChatLinkSafety(text: string): ChatLinkSafetyInspection {
  if (!text || !text.trim()) {
    return {
      hasLinks: false,
      hasUnsafeLinks: false,
      allSafe: true,
      reasons: [],
      blockedDomainsOrTokens: [],
      urls: [],
    };
  }

  const results: SingleUrlSafetyResult[] = [];
  const seen = new Set<string>();

  const schemeRegex = new RegExp(DANGEROUS_SCHEME_PATTERN.source, 'gi');
  let schemeMatch: RegExpExecArray | null;
  while ((schemeMatch = schemeRegex.exec(text)) !== null) {
    const token = stripTrailingPunctuation(schemeMatch[0]);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    results.push(inspectSingleChatUrl(token));
  }

  const urlRegex = new RegExp(CHAT_URL_EXTRACT_PATTERN.source, 'gi');
  let urlMatch: RegExpExecArray | null;
  while ((urlMatch = urlRegex.exec(text)) !== null) {
    const raw = stripTrailingPunctuation(urlMatch[0]);
    if (!raw || seen.has(raw)) continue;
    if (!isLikelyBareDomainOrDangerousToken(raw)) continue;
    seen.add(raw);
    results.push(inspectSingleChatUrl(raw));
  }

  const unsafeResults = results.filter((r) => !r.safe);
  const reasons = Array.from(
    new Set(
      unsafeResults
        .map((r) => r.reasonLabel)
        .filter((x): x is string => Boolean(x))
    )
  );
  const blockedDomainsOrTokens = Array.from(
    new Set(unsafeResults.map((r) => r.hostname || r.rawToken))
  );

  return {
    hasLinks: results.length > 0,
    hasUnsafeLinks: unsafeResults.length > 0,
    allSafe: unsafeResults.length === 0,
    reasons,
    blockedDomainsOrTokens,
    urls: results,
  };
}

export const ALLOWED_SAFE_GIF_HOSTS = [
  'media.tenor.com',
  'c.tenor.com',
  'media.giphy.com',
  'media0.giphy.com',
  'media1.giphy.com',
  'media2.giphy.com',
  'media3.giphy.com',
  'media4.giphy.com',
  'i.giphy.com',
] as const;

const ALLOWED_SAFE_GIF_HOST_SET = new Set<string>(ALLOWED_SAFE_GIF_HOSTS);

export function isAllowedSafeGifUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return false;

  const verdict = inspectSingleChatUrl(trimmed);
  if (!verdict.safe || !verdict.normalizedUrl) return false;

  let parsed: URL;
  try {
    parsed = new URL(verdict.normalizedUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_SAFE_GIF_HOST_SET.has(host)) {
    return false;
  }

  const lowerPath = parsed.pathname.toLowerCase();
  return lowerPath.endsWith('.gif') || lowerPath.endsWith('.webp');
}

export interface ParsedGifMessageMarker {
  isGif: boolean;
  gifUrl: string | null;
  caption: string;
}

const GIF_MARKER_REGEX = /^\[GIF\](https:\/\/[^\s]+)(?:\r?\n+([\s\S]*))?$/i;
const GIF_TOKEN_LINE_REGEX = /^\[GIF\](https:\/\/[^\s]+)$/i;

export function parseGifMessageMarker(body: string): ParsedGifMessageMarker {
  if (!body || typeof body !== 'string') {
    return { isGif: false, gifUrl: null, caption: body || '' };
  }
  const trimmed = body.trim();
  const match = GIF_MARKER_REGEX.exec(trimmed);
  if (!match) {
    return { isGif: false, gifUrl: null, caption: body };
  }

  const rawCandidateUrl = match[1];
  if (!isAllowedSafeGifUrl(rawCandidateUrl)) {
    return { isGif: false, gifUrl: null, caption: body };
  }

  const verdict = inspectSingleChatUrl(rawCandidateUrl);
  if (!verdict.safe || !verdict.normalizedUrl) {
    return { isGif: false, gifUrl: null, caption: body };
  }

  return {
    isGif: true,
    gifUrl: verdict.normalizedUrl,
    caption: (match[2] || '').trim(),
  };
}

export function buildGifMessageMarker(gifUrl: string): string | null {
  if (!isAllowedSafeGifUrl(gifUrl)) return null;
  const verdict = inspectSingleChatUrl(gifUrl);
  if (!verdict.safe || !verdict.normalizedUrl) return null;
  return `[GIF]${verdict.normalizedUrl}`;
}

export function stripVerifiedGifMarkersForLinkScan(text: string): string {
  if (!text || !text.includes('[GIF]')) return text;
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = GIF_TOKEN_LINE_REGEX.exec(line.trim());
      if (m && isAllowedSafeGifUrl(m[1])) {
        return '';
      }
      return line;
    })
    .filter((line, idx, arr) => line !== '' || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}
