import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import {
  isNativeAndroidApk,
  openExternalUrlSafely,
  registerCapacitorAppStateChange,
} from '../lib/capacitorBridge';

const GITHUB_REPO = 'mdsaddamislamicc-png/family-deen-chat';
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const FIXED_APK_DOWNLOAD_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/FamilyDeenChat.apk`;

const DISMISSED_UPDATE_KEY = 'fdc_dismissed_apk_update_v1';
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;
const RECHECK_MIN_INTERVAL_MS = 2 * 60 * 60 * 1000;
const STARTUP_CHECK_DELAY_MS = 2500;
// Allows up to 15 minutes for Gradle compilation & upload when falling back to timestamp comparison
const BUILD_DURATION_BUFFER_MS = 15 * 60 * 1000;

interface GithubReleaseAsset {
  name?: string;
  size?: number;
  updated_at?: string;
  browser_download_url?: string;
}

interface GithubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  target_commitish?: string;
  published_at?: string;
  created_at?: string;
  assets?: GithubReleaseAsset[];
}

interface AvailableUpdateInfo {
  signature: string;
  versionLabel: string;
  sizeLabel: string | null;
  publishedLabel: string | null;
  downloadUrl: string;
}

interface DismissedUpdateRecord {
  signature: string;
  dismissedAt: number;
}

function getInstalledBuildMeta(): {
  buildNumber: number;
  buildSha: string;
  buildTimeMs: number;
} {
  let buildNumber = 0;
  let buildSha = '';
  let buildTimeMs = 0;

  try {
    if (
      typeof __APP_BUILD_NUMBER__ === 'number' &&
      Number.isFinite(__APP_BUILD_NUMBER__) &&
      __APP_BUILD_NUMBER__ > 0
    ) {
      buildNumber = __APP_BUILD_NUMBER__;
    }
  } catch {
    // ignore
  }

  try {
    if (typeof __APP_BUILD_SHA__ === 'string') {
      buildSha = __APP_BUILD_SHA__.trim().toLowerCase();
    }
  } catch {
    // ignore
  }

  try {
    if (typeof __APP_BUILD_TIME__ === 'string' && __APP_BUILD_TIME__.trim()) {
      const parsed = new Date(__APP_BUILD_TIME__).getTime();
      if (Number.isFinite(parsed)) {
        buildTimeMs = parsed;
      }
    }
  } catch {
    // ignore
  }

  return { buildNumber, buildSha, buildTimeMs };
}

function parseReleaseMeta(release: GithubReleasePayload): {
  buildNumber: number;
  buildSha: string;
  buildTimeIso: string | null;
} {
  const body = typeof release.body === 'string' ? release.body : '';
  const name = typeof release.name === 'string' ? release.name : '';

  let buildNumber = 0;
  let buildSha = '';
  let buildTimeIso: string | null = null;

  const metaMatch = body.match(/FDC_META:([^\s>]+)/);
  if (metaMatch?.[1]) {
    for (const pair of metaMatch[1].split(';')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const key = pair.slice(0, eqIdx).trim().toUpperCase();
      const val = pair.slice(eqIdx + 1).trim();
      if (key === 'BUILD_NUMBER') {
        const n = Number.parseInt(val, 10);
        if (Number.isFinite(n) && n > 0) buildNumber = n;
      } else if (key === 'BUILD_SHA' && /^[0-9a-f]{7,40}$/i.test(val)) {
        buildSha = val.toLowerCase();
      } else if (key === 'BUILD_TIME' && val) {
        buildTimeIso = val;
      }
    }
  }

  if (buildNumber === 0) {
    const titleNum = `${name}\n${body}`.match(/Build[:\s]+#(\d+)/i);
    if (titleNum?.[1]) {
      const n = Number.parseInt(titleNum[1], 10);
      if (Number.isFinite(n) && n > 0) buildNumber = n;
    }
  }

  if (
    !buildSha &&
    typeof release.target_commitish === 'string' &&
    /^[0-9a-f]{7,40}$/i.test(release.target_commitish.trim())
  ) {
    buildSha = release.target_commitish.trim().toLowerCase();
  }

  return { buildNumber, buildSha, buildTimeIso };
}

function formatApkSize(bytes?: number): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatReleaseDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

function isDismissedRecently(signature: string): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISSED_UPDATE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<DismissedUpdateRecord>;
    if (parsed.signature !== signature) return false;
    if (typeof parsed.dismissedAt !== 'number') return false;
    return Date.now() - parsed.dismissedAt < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function saveDismissedSignature(signature: string): void {
  try {
    const payload: DismissedUpdateRecord = {
      signature,
      dismissedAt: Date.now(),
    };
    window.localStorage.setItem(DISMISSED_UPDATE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function resolveSafeDownloadUrl(assetUrl?: string): string {
  if (typeof assetUrl === 'string' && assetUrl.startsWith(`https://github.com/${GITHUB_REPO}/releases/`)) {
    return FIXED_APK_DOWNLOAD_URL;
  }
  return FIXED_APK_DOWNLOAD_URL;
}

function evaluateLatestRelease(
  release: GithubReleasePayload
): AvailableUpdateInfo | null {
  if (!release || release.draft || release.prerelease) return null;

  const assets = Array.isArray(release.assets) ? release.assets : [];
  const apkAsset =
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        a.name.toLowerCase() === 'familydeenchat.apk'
    ) ||
    assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.apk')
    );

  if (!apkAsset) return null;

  const installed = getInstalledBuildMeta();
  const remote = parseReleaseMeta(release);

  const remoteTimeIso =
    remote.buildTimeIso ||
    apkAsset.updated_at ||
    release.published_at ||
    release.created_at ||
    null;
  const remoteTimeMs = remoteTimeIso ? new Date(remoteTimeIso).getTime() : 0;

  let isNewer = false;

  if (remote.buildNumber > 0 && installed.buildNumber > 0) {
    // Exact monotonic comparison from GitHub Actions run_number
    isNewer = remote.buildNumber > installed.buildNumber;
  } else if (
    remote.buildSha &&
    installed.buildSha &&
    (remote.buildSha.startsWith(installed.buildSha.slice(0, 7)) ||
      installed.buildSha.startsWith(remote.buildSha.slice(0, 7)))
  ) {
    // Installed APK was built from the exact same commit
    isNewer = false;
  } else if (
    Number.isFinite(remoteTimeMs) &&
    remoteTimeMs > 0 &&
    installed.buildTimeMs > 0
  ) {
    // Fallback timestamp comparison with 15-minute build-duration buffer
    isNewer = remoteTimeMs > installed.buildTimeMs + BUILD_DURATION_BUFFER_MS;
  } else if (remote.buildNumber > 0 && installed.buildNumber === 0) {
    // Legacy APK without embedded build number vs versioned release
    isNewer =
      !Number.isFinite(remoteTimeMs) ||
      remoteTimeMs === 0 ||
      installed.buildTimeMs === 0 ||
      remoteTimeMs > installed.buildTimeMs + BUILD_DURATION_BUFFER_MS;
  }

  if (!isNewer) return null;

  const shortSha = remote.buildSha ? remote.buildSha.slice(0, 7) : '';
  const signature =
    remote.buildNumber > 0
      ? `build:${remote.buildNumber}`
      : shortSha
        ? `sha:${shortSha}`
        : `ts:${apkAsset.updated_at || release.published_at || release.tag_name || 'latest'}`;

  const versionLabel =
    remote.buildNumber > 0
      ? `Build #${remote.buildNumber}${shortSha ? ` · ${shortSha}` : ''}`
      : release.tag_name && release.tag_name !== 'latest'
        ? release.tag_name
        : 'Latest APK';

  return {
    signature,
    versionLabel,
    sizeLabel: formatApkSize(apkAsset.size),
    publishedLabel: formatReleaseDate(remoteTimeIso),
    downloadUrl: resolveSafeDownloadUrl(apkAsset.browser_download_url),
  };
}

interface AppUpdateBannerProps {
  /** Temporarily hides popup without dismissing (e.g. during an active voice/video call) */
  paused?: boolean;
}

export const AppUpdateBanner: React.FC<AppUpdateBannerProps> = ({
  paused = false,
}) => {
  const [updateInfo, setUpdateInfo] = useState<AvailableUpdateInfo | null>(null);
  const [downloadingStarted, setDownloadingStarted] = useState(false);
  const lastCheckAtRef = useRef<number>(0);
  const checkInFlightRef = useRef<boolean>(false);

  const checkForUpdate = useCallback(async (force = false) => {
    if (!isNativeAndroidApk()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (checkInFlightRef.current) return;

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < RECHECK_MIN_INTERVAL_MS) {
      return;
    }

    checkInFlightRef.current = true;
    lastCheckAtRef.current = now;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

    try {
      const resp = await fetch(GITHUB_LATEST_RELEASE_API, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!resp.ok) return;
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) return;

      const data = (await resp.json()) as GithubReleasePayload;
      const candidate = evaluateLatestRelease(data);
      if (candidate && !isDismissedRecently(candidate.signature)) {
        setUpdateInfo(candidate);
      } else {
        setUpdateInfo(null);
      }
    } catch {
      // Silently ignore offline / rate-limit / network failures
    } finally {
      window.clearTimeout(timeoutId);
      checkInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isNativeAndroidApk()) return;
    let disposed = false;
    let removeAppState: (() => void) | null = null;

    const timerId = window.setTimeout(() => {
      if (!disposed) {
        void checkForUpdate(true);
      }
    }, STARTUP_CHECK_DELAY_MS);

    void registerCapacitorAppStateChange((isActive) => {
      if (!disposed && isActive) {
        void checkForUpdate(false);
      }
    }).then((cleanup) => {
      if (disposed) {
        cleanup();
      } else {
        removeAppState = cleanup;
      }
    });

    return () => {
      disposed = true;
      window.clearTimeout(timerId);
      removeAppState?.();
    };
  }, [checkForUpdate]);

  const handleDismiss = useCallback(() => {
    if (updateInfo) {
      saveDismissedSignature(updateInfo.signature);
    }
    setDownloadingStarted(false);
    setUpdateInfo(null);
  }, [updateInfo]);

  const handleUpdateNow = useCallback(() => {
    if (!updateInfo) return;
    setDownloadingStarted(true);
    openExternalUrlSafely(updateInfo.downloadUrl);
  }, [updateInfo]);

  const isVisible = Boolean(updateInfo && !paused);
  useBackHandler(isVisible, handleDismiss, 45);

  if (!isVisible || !updateInfo) return null;

  const metaParts = [
    updateInfo.versionLabel,
    updateInfo.sizeLabel,
    updateInfo.publishedLabel,
  ].filter(Boolean);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fdc-app-update-title"
      className="fixed inset-0 z-[92] bg-[#0F2419]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl overflow-hidden">
        <div className="bg-[#15803D] px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2
                id="fdc-app-update-title"
                className="font-serif text-lg font-bold leading-snug"
              >
                Naya Update Available Hai!
              </h2>
              {metaParts.length > 0 && (
                <p className="text-[11px] text-emerald-100 truncate">
                  {metaParts.join(' · ')}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close update popup"
            className="min-h-[36px] min-w-[36px] -mr-1 -mt-0.5 rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 bg-[#FAFBF9]">
          <p className="text-sm leading-relaxed text-[#0F2419]">
            Behtar calling aur features ke liye update karein.
          </p>

          {downloadingStarted && (
            <p className="text-xs leading-relaxed text-[#14532D] bg-[#F2F6F3] border border-[#E2EBE4] rounded-xl px-3 py-2">
              Browser mein <span className="font-semibold">FamilyDeenChat.apk</span> download khul gaya hai. Download complete hone par APK tap karke install karein.
            </p>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDismiss}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs sm:text-sm font-semibold text-[#4A6355] transition-colors"
            >
              Baad Mein
            </button>
            <button
              type="button"
              onClick={handleUpdateNow}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] active:scale-[0.99] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-all"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Update Now</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
