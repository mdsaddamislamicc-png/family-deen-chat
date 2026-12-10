import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import {
  cancelNativeApkDownload,
  canRequestNativePackageInstalls,
  getNativeAppUpdaterSdkInt,
  installDownloadedNativeApk,
  isNativeAndroidApk,
  isNativeAppUpdaterAvailable,
  openNativeAppDetailsSettings,
  openNativeInstallPermissionSettings,
  registerCapacitorAppStateChange,
  startNativeApkDownloadAndInstall,
  subscribeNativeAppUpdateProgress,
} from '../lib/capacitorBridge';

const GITHUB_REPO = 'mdsaddamislamicc-png/family-deen-chat';
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const FIXED_APK_DOWNLOAD_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/FamilyDeenChat.apk`;

const DISMISSED_UPDATE_KEY = 'fdc_dismissed_apk_update_v1';
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;
const RECHECK_MIN_INTERVAL_MS = 2 * 60 * 60 * 1000;
const STARTUP_CHECK_DELAY_MS = 2500;
const SETTINGS_RETURN_SETTLE_MS = 450;
const INSTALL_DISMISS_GRACE_MS = 650;
const MIN_INSTALLER_AWAY_MS = 1200;
// Allows up to 15 minutes for Gradle compilation & upload when falling back to timestamp comparison
const BUILD_DURATION_BUFFER_MS = 15 * 60 * 1000;

type UpdateFlowPhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'install_cancelled'
  | 'permission_required'
  | 'error'
  | 'unsupported_legacy';

interface AnimatedDotSpec {
  id: number;
  positionClass: string;
  sizeClass: string;
  colorClass: string;
  animClass: string;
  delayClass: string;
  isSparkle?: boolean;
}

const ANIMATED_UPDATE_DOTS: AnimatedDotSpec[] = [
  {
    id: 1,
    positionClass: 'left-[8%] top-[24%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-emerald-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:0ms]',
  },
  {
    id: 2,
    positionClass: 'left-[16%] top-[68%]',
    sizeClass: 'w-2.5 h-2.5',
    colorClass: 'bg-amber-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:260ms]',
  },
  {
    id: 3,
    positionClass: 'left-[24%] top-[30%]',
    sizeClass: 'w-1.5 h-1.5',
    colorClass: 'bg-sky-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:540ms]',
    isSparkle: true,
  },
  {
    id: 4,
    positionClass: 'left-[31%] top-[74%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-rose-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:140ms]',
  },
  {
    id: 5,
    positionClass: 'left-[36%] top-[18%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-violet-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:420ms]',
  },
  {
    id: 6,
    positionClass: 'left-[12%] top-[46%]',
    sizeClass: 'w-1.5 h-1.5',
    colorClass: 'bg-teal-300',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:780ms]',
  },
  {
    id: 7,
    positionClass: 'right-[36%] top-[20%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-lime-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:320ms]',
  },
  {
    id: 8,
    positionClass: 'right-[30%] top-[72%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-sky-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:620ms]',
  },
  {
    id: 9,
    positionClass: 'right-[23%] top-[32%]',
    sizeClass: 'w-2.5 h-2.5',
    colorClass: 'bg-rose-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:90ms]',
    isSparkle: true,
  },
  {
    id: 10,
    positionClass: 'right-[16%] top-[66%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-violet-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:480ms]',
  },
  {
    id: 11,
    positionClass: 'right-[9%] top-[26%]',
    sizeClass: 'w-2 h-2',
    colorClass: 'bg-amber-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:210ms]',
  },
  {
    id: 12,
    positionClass: 'right-[12%] top-[48%]',
    sizeClass: 'w-1.5 h-1.5',
    colorClass: 'bg-emerald-400',
    animClass: 'fdc-update-dot-a',
    delayClass: '[animation-delay:690ms]',
  },
  {
    id: 13,
    positionClass: 'left-[22%] top-[52%]',
    sizeClass: 'w-1.5 h-1.5',
    colorClass: 'bg-orange-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:380ms]',
  },
  {
    id: 14,
    positionClass: 'right-[21%] top-[50%]',
    sizeClass: 'w-1.5 h-1.5',
    colorClass: 'bg-teal-400',
    animClass: 'fdc-update-dot-b',
    delayClass: '[animation-delay:850ms]',
  },
];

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
  sizeBytes: number;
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

function formatMbValue(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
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
  if (
    typeof assetUrl === 'string' &&
    assetUrl.startsWith(`https://github.com/${GITHUB_REPO}/releases/`)
  ) {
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
        : 'Latest Version';

  const sizeBytes =
    typeof apkAsset.size === 'number' &&
    Number.isFinite(apkAsset.size) &&
    apkAsset.size > 0
      ? Math.round(apkAsset.size)
      : 0;

  return {
    signature,
    versionLabel,
    sizeLabel: formatApkSize(sizeBytes),
    sizeBytes,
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
  const [phase, setPhase] = useState<UpdateFlowPhase>('idle');
  const [progress, setProgress] = useState<number>(0);
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [androidSdkInt, setAndroidSdkInt] = useState<number | null>(null);

  const lastCheckAtRef = useRef<number>(0);
  const checkInFlightRef = useRef<boolean>(false);
  const phaseRef = useRef<UpdateFlowPhase>('idle');
  phaseRef.current = phase;
  const awaitingInstallPermReturnRef = useRef<boolean>(false);
  const permReturnTimerRef = useRef<number | null>(null);
  const installReturnCheckTimerRef = useRef<number | null>(null);
  const installLaunchedAtRef = useRef<number>(0);
  const installLaunchInFlightRef = useRef<boolean>(false);
  const isBackgroundedRef = useRef<boolean>(false);

  const checkForUpdate = useCallback(async (force = false) => {
    if (!isNativeAndroidApk()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (checkInFlightRef.current) return;
    // Never wipe an active download/install modal while updating
    if (
      phaseRef.current === 'downloading' ||
      phaseRef.current === 'verifying' ||
      phaseRef.current === 'installing' ||
      phaseRef.current === 'install_cancelled' ||
      phaseRef.current === 'permission_required'
    ) {
      return;
    }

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

  const triggerDownloadedApkInstall = useCallback(async () => {
    if (installLaunchInFlightRef.current) return;
    installLaunchInFlightRef.current = true;
    if (installReturnCheckTimerRef.current !== null) {
      window.clearTimeout(installReturnCheckTimerRef.current);
      installReturnCheckTimerRef.current = null;
    }
    setErrorText(null);
    setProgress(100);
    installLaunchedAtRef.current = Date.now();
    try {
      const res = await installDownloadedNativeApk();
      if (res.launched) {
        installLaunchedAtRef.current = Date.now();
        setPhase('installing');
        return;
      }
      if (res.needsPermission) {
        setPhase('permission_required');
        return;
      }
      setPhase('error');
      setErrorText(
        res.missingFile
          ? 'Update file cache se hat gayi thi. Dobara download karein.'
          : res.error || 'Install dialog khul nahi saka. Dobara try karein.'
      );
    } finally {
      installLaunchInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isNativeAndroidApk()) return;
    let disposed = false;
    let removeAppState: (() => void) | null = null;
    let removeProgressSub: (() => void) | null = null;

    void getNativeAppUpdaterSdkInt().then((sdk) => {
      if (!disposed && sdk !== null) {
        setAndroidSdkInt(sdk);
      }
    });

    const timerId = window.setTimeout(() => {
      if (!disposed) {
        void checkForUpdate(true);
      }
    }, STARTUP_CHECK_DELAY_MS);

    void subscribeNativeAppUpdateProgress((ev) => {
      if (disposed) return;
      setProgress(ev.progress);
      if (ev.downloadedBytes > 0) {
        setDownloadedBytes(ev.downloadedBytes);
      }
      if (ev.totalBytes > 0) {
        setTotalBytes(ev.totalBytes);
      }

      if (ev.status === 'downloading') {
        setErrorText(null);
        setPhase('downloading');
      } else if (ev.status === 'verifying') {
        setErrorText(null);
        setProgress(100);
        setPhase('verifying');
      } else if (ev.status === 'installing') {
        if (installReturnCheckTimerRef.current !== null) {
          window.clearTimeout(installReturnCheckTimerRef.current);
          installReturnCheckTimerRef.current = null;
        }
        installLaunchedAtRef.current = Date.now();
        setErrorText(null);
        setProgress(100);
        setPhase('installing');
      } else if (ev.status === 'install_cancelled') {
        if (installReturnCheckTimerRef.current !== null) {
          window.clearTimeout(installReturnCheckTimerRef.current);
          installReturnCheckTimerRef.current = null;
        }
        setProgress(100);
        setPhase('install_cancelled');
        setErrorText(
          'Install prompt band ya cancel ho gaya. Agar Fingerprint/Lock ya Restricted Settings ne roka ho, toh neeche diye steps follow karke "Install Again" dabayein.'
        );
      } else if (ev.status === 'permission_required') {
        setErrorText(null);
        setProgress(100);
        setPhase('permission_required');
      } else if (ev.status === 'cancelled') {
        setPhase('idle');
        setProgress(0);
        setDownloadedBytes(0);
        setErrorText(null);
      } else if (ev.status === 'error') {
        if (installReturnCheckTimerRef.current !== null) {
          window.clearTimeout(installReturnCheckTimerRef.current);
          installReturnCheckTimerRef.current = null;
        }
        setPhase('error');
        setErrorText(
          ev.message ||
            'Update download nahi ho saka. Internet check karke dobara try karein.'
        );
      }
    }).then((cleanup) => {
      if (disposed) {
        cleanup();
      } else {
        removeProgressSub = cleanup;
      }
    });

    void registerCapacitorAppStateChange((isActive) => {
      if (disposed) return;

      if (!isActive) {
        isBackgroundedRef.current = true;
        return;
      }

      const wasBackgrounded = isBackgroundedRef.current;
      isBackgroundedRef.current = false;

      if (permReturnTimerRef.current !== null) {
        window.clearTimeout(permReturnTimerRef.current);
        permReturnTimerRef.current = null;
      }
      if (installReturnCheckTimerRef.current !== null) {
        window.clearTimeout(installReturnCheckTimerRef.current);
        installReturnCheckTimerRef.current = null;
      }

      // Wait briefly for Android Activity transition / window focus to settle before launching installer
      if (
        awaitingInstallPermReturnRef.current ||
        phaseRef.current === 'permission_required'
      ) {
        permReturnTimerRef.current = window.setTimeout(() => {
          permReturnTimerRef.current = null;
          if (disposed) return;
          awaitingInstallPermReturnRef.current = false;
          void canRequestNativePackageInstalls().then((allowed) => {
            if (!disposed && allowed && phaseRef.current === 'permission_required') {
              void triggerDownloadedApkInstall();
            }
          });
        }, SETTINGS_RETURN_SETTLE_MS);
        return;
      }

      // If user returned from the system installer / fingerprint prompt without installing, exit spinner cleanly
      if (
        wasBackgrounded &&
        phaseRef.current === 'installing' &&
        Date.now() - installLaunchedAtRef.current >= MIN_INSTALLER_AWAY_MS
      ) {
        installReturnCheckTimerRef.current = window.setTimeout(() => {
          installReturnCheckTimerRef.current = null;
          if (!disposed && phaseRef.current === 'installing') {
            setPhase('install_cancelled');
            setErrorText(
              'System install prompt poora hone se pehle band ho gaya. Neeche diye Android 14/15/16 steps check karke "Install Again" dabayein.'
            );
          }
        }, INSTALL_DISMISS_GRACE_MS);
        return;
      }

      void checkForUpdate(false);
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
      if (permReturnTimerRef.current !== null) {
        window.clearTimeout(permReturnTimerRef.current);
        permReturnTimerRef.current = null;
      }
      if (installReturnCheckTimerRef.current !== null) {
        window.clearTimeout(installReturnCheckTimerRef.current);
        installReturnCheckTimerRef.current = null;
      }
      removeAppState?.();
      removeProgressSub?.();
    };
  }, [checkForUpdate, triggerDownloadedApkInstall]);

  const isBusyDownloading = phase === 'downloading' || phase === 'verifying';

  const handleDismiss = useCallback(() => {
    if (isBusyDownloading) {
      // Do not dismiss silently mid-download; user can tap explicit Cancel button
      return;
    }
    if (updateInfo) {
      saveDismissedSignature(updateInfo.signature);
    }
    awaitingInstallPermReturnRef.current = false;
    if (permReturnTimerRef.current !== null) {
      window.clearTimeout(permReturnTimerRef.current);
      permReturnTimerRef.current = null;
    }
    if (installReturnCheckTimerRef.current !== null) {
      window.clearTimeout(installReturnCheckTimerRef.current);
      installReturnCheckTimerRef.current = null;
    }
    setPhase('idle');
    setProgress(0);
    setDownloadedBytes(0);
    setTotalBytes(0);
    setErrorText(null);
    setUpdateInfo(null);
  }, [isBusyDownloading, updateInfo]);

  const handleCancelDownload = useCallback(() => {
    void cancelNativeApkDownload();
    setPhase('idle');
    setProgress(0);
    setDownloadedBytes(0);
    setErrorText(null);
  }, []);

  const handleUpdateNow = useCallback(async () => {
    if (!updateInfo) return;
    setErrorText(null);

    if (!isNativeAppUpdaterAvailable()) {
      setPhase('unsupported_legacy');
      return;
    }

    setPhase('downloading');
    setProgress(0);
    setDownloadedBytes(0);
    setTotalBytes(updateInfo.sizeBytes || 0);

    try {
      const res = await startNativeApkDownloadAndInstall({
        url: updateInfo.downloadUrl,
        expectedBytes: updateInfo.sizeBytes || undefined,
      });
      if (!res.started) {
        setPhase('error');
        setErrorText(
          'In-app update start nahi ho saka. Dobara try karein.'
        );
      }
    } catch {
      setPhase('error');
      setErrorText(
        'Update download nahi ho saka. Internet check karke dobara try karein.'
      );
    }
  }, [updateInfo]);

  const handleOpenInstallPermission = useCallback(async () => {
    if (phaseRef.current === 'permission_required') {
      awaitingInstallPermReturnRef.current = true;
    }
    const opened = await openNativeInstallPermissionSettings();
    if (!opened) {
      awaitingInstallPermReturnRef.current = false;
      setErrorText(
        'Phone Settings mein "Install unknown apps" allow karke dobara try karein.'
      );
    }
  }, []);

  const handleOpenAppDetails = useCallback(async () => {
    if (phaseRef.current === 'permission_required') {
      awaitingInstallPermReturnRef.current = true;
    }
    const opened = await openNativeAppDetailsSettings();
    if (!opened) {
      awaitingInstallPermReturnRef.current = false;
      setErrorText(
        'Phone Settings -> Apps -> Family Deen Chat -> top-right (⋮) -> Allow restricted settings on karein.'
      );
    }
  }, []);

  const isVisible = Boolean(updateInfo && !paused);
  useBackHandler(isVisible, handleDismiss, 45);

  if (!isVisible || !updateInfo) return null;

  const metaParts = [
    updateInfo.versionLabel,
    updateInfo.sizeLabel,
    updateInfo.publishedLabel,
  ].filter(Boolean);

  const effectiveTotalBytes = totalBytes || updateInfo.sizeBytes || 0;
  const clampedProgress = Math.max(
    0,
    Math.min(
      100,
      phase === 'verifying' ||
        phase === 'installing' ||
        phase === 'install_cancelled' ||
        phase === 'permission_required'
        ? 100
        : progress
    )
  );
  const isAnimatedStageActive =
    phase === 'downloading' ||
    phase === 'verifying' ||
    phase === 'installing' ||
    phase === 'install_cancelled' ||
    phase === 'permission_required';

  const statusLineText =
    phase === 'installing' || phase === 'verifying'
      ? 'Installing...'
      : phase === 'install_cancelled'
        ? '100% Ready — Tap Install Again'
        : phase === 'permission_required'
          ? '100% Ready — Install permission chahiye'
          : effectiveTotalBytes > 0
            ? `Updating... (${formatMbValue(downloadedBytes)} / ${formatMbValue(effectiveTotalBytes)})`
            : `Updating... (${formatMbValue(downloadedBytes)})`;

  const showAndroid14GuidedSteps =
    phase === 'permission_required' ||
    phase === 'install_cancelled' ||
    phase === 'installing';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fdc-app-update-title"
      className="fixed inset-0 z-[92] bg-[#0F2419]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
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
                {phase === 'installing'
                  ? 'Update Install Ho Raha Hai'
                  : phase === 'install_cancelled'
                    ? 'Update Tayyar Hai — Install Karein'
                    : isBusyDownloading
                      ? 'App Update Ho Raha Hai'
                      : 'Naya Update Available Hai!'}
              </h2>
              {metaParts.length > 0 && (
                <p className="text-[11px] text-emerald-100 truncate">
                  {metaParts.join(' · ')}
                </p>
              )}
            </div>
          </div>

          {!isBusyDownloading && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close update popup"
              className="min-h-[36px] min-w-[36px] -mr-1 -mt-0.5 rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          )}
        </div>

        <div className="px-5 py-4 space-y-4 bg-[#FAFBF9]">
          {isAnimatedStageActive ? (
            <div className="space-y-4">
              {/* Floating multi-colour animated dots & sparkles showcase */}
              <div
                aria-hidden="true"
                className="relative h-24 rounded-2xl bg-gradient-to-br from-[#EDF7F0] via-[#F6FBF8] to-[#ECF5FF] border border-[#DCEAE0] overflow-hidden flex items-center justify-center"
              >
                {ANIMATED_UPDATE_DOTS.map((dot) => (
                  <span
                    key={dot.id}
                    className={`absolute ${dot.positionClass} ${dot.sizeClass} ${dot.colorClass} ${dot.animClass} ${dot.delayClass} ${
                      dot.isSparkle ? 'rotate-45 rounded-[2px]' : 'rounded-full'
                    } shadow-xs`}
                  />
                ))}

                <div className="relative z-10 w-14 h-14 rounded-2xl bg-white border border-emerald-200/80 shadow-md flex items-center justify-center">
                  <span className="absolute -inset-1.5 rounded-[18px] bg-emerald-400/20 animate-ping [animation-duration:2.2s]" />
                  {phase === 'installing' || phase === 'verifying' ? (
                    <CheckCircle2 className="relative w-7 h-7 text-[#15803D]" />
                  ) : phase === 'permission_required' || phase === 'install_cancelled' ? (
                    <ShieldCheck className="relative w-7 h-7 text-amber-600" />
                  ) : (
                    <Download className="relative w-6 h-6 text-[#15803D] animate-bounce [animation-duration:1.4s]" />
                  )}
                </div>
              </div>

              {/* Smooth multi-tone emerald progress bar (0% - 100%) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0F2419]">
                    {phase === 'installing' || phase === 'verifying'
                      ? 'Ready to install'
                      : phase === 'permission_required' || phase === 'install_cancelled'
                        ? 'Download complete'
                        : 'Downloading update'}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[#15803D]">
                    {clampedProgress}%
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={clampedProgress}
                  aria-label="App update download progress"
                  className="relative h-3.5 w-full rounded-full bg-[#E2ECE5] overflow-hidden shadow-inner"
                >
                  <div
                    className="relative h-full rounded-full bg-gradient-to-r from-[#15803D] via-[#10B981] to-[#0EA5E9] transition-[width] duration-200 ease-out overflow-hidden"
                    style={{ width: `${Math.max(clampedProgress, phase === 'downloading' ? 4 : 100)}%` }}
                  >
                    <span className="fdc-progress-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                  </div>
                </div>

                <p className="text-center text-xs sm:text-[13px] font-semibold text-[#14532D] font-mono tabular-nums pt-0.5">
                  {statusLineText}
                </p>

                {phase === 'installing' && (
                  <p className="text-center text-[11px] leading-relaxed text-[#4A6355]">
                    Screen par aaye popup mein{' '}
                    <span className="font-semibold text-[#0F2419]">Update</span>{' '}
                    dabayein. Aapka data aur chats safe rahengi.
                  </p>
                )}

                {phase === 'permission_required' && (
                  <p className="text-center text-[11px] leading-relaxed text-[#4A6355]">
                    Bas ek baar{' '}
                    <span className="font-semibold text-[#0F2419]">
                      Allow Unknown Apps
                    </span>{' '}
                    on karein — wapas aate hi install apne aap khul jayega.
                  </p>
                )}
              </div>

              {errorText && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorText}</span>
                </div>
              )}

              {showAndroid14GuidedSteps && (
                <div className="rounded-2xl bg-white border border-[#DCEAE0] p-3 space-y-2 text-[11px] leading-relaxed text-[#334E3F]">
                  <p className="font-semibold text-[#0F2419]">
                    {androidSdkInt && androidSdkInt >= 34
                      ? `Android ${androidSdkInt >= 36 ? '16' : androidSdkInt === 35 ? '15' : '14'} Update Setup Steps:`
                      : 'Android 14 / 15 / 16 Update Setup Steps:'}
                  </p>
                  <ol className="space-y-1.5 list-none">
                    <li>
                      <span className="font-semibold text-[#15803D]">1.</span>{' '}
                      Allow Unknown Apps: Tap{' '}
                      <span className="font-semibold text-[#0F2419]">
                        Allow Unknown Apps
                      </span>{' '}
                      and turn ON <span className="font-semibold text-[#0F2419]">Allow from this source</span>.
                    </li>
                    <li>
                      <span className="font-semibold text-[#15803D]">2.</span>{' '}
                      If greyed out: Tap{' '}
                      <span className="font-semibold text-[#0F2419]">
                        Open App Info
                      </span>{' '}
                      → top-right <span className="font-semibold text-[#0F2419]">3 dots (⋮)</span> →{' '}
                      <span className="font-semibold text-[#0F2419]">
                        Allow restricted settings
                      </span>.
                    </li>
                    <li>
                      <span className="font-semibold text-[#15803D]">3.</span>{' '}
                      On Play Protect popup: Tap{' '}
                      <span className="font-semibold text-[#0F2419]">
                        More details
                      </span>{' '}
                      →{' '}
                      <span className="font-semibold text-[#0F2419]">
                        Install anyway
                      </span>.
                    </li>
                  </ol>
                </div>
              )}

              {phase === 'downloading' && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    className="min-h-[40px] px-5 py-2 rounded-xl border border-[#DCE5DE] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {phase === 'permission_required' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenInstallPermission()}
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] active:scale-[0.99] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all"
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Allow Unknown Apps</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenAppDetails()}
                      className="min-h-[42px] px-3 py-2 rounded-xl border border-[#C7DBD0] bg-white hover:bg-[#F2F6F3] text-[#14532D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span>Open App Info</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="w-full min-h-[38px] px-4 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355] transition-colors"
                  >
                    Baad Mein
                  </button>
                </div>
              )}

              {(phase === 'installing' || phase === 'install_cancelled') && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void triggerDownloadedApkInstall()}
                      className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] active:scale-[0.99] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>Install Again</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDismiss}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355] transition-colors shrink-0"
                    >
                      Close
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenInstallPermission()}
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border border-[#DCEAE0] bg-white hover:bg-[#F2F6F3] text-[#14532D] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Allow Unknown Apps</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenAppDetails()}
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border border-[#DCEAE0] bg-white hover:bg-[#F2F6F3] text-[#14532D] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5 shrink-0" />
                      <span>Open App Info</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-[#0F2419]">
                Behtar calling aur features ke liye update karein. Update seedha
                app ke andar hi download aur install ho jayega.
              </p>

              {phase === 'error' && errorText && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs leading-relaxed text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorText}</span>
                </div>
              )}

              {phase === 'unsupported_legacy' && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs leading-relaxed text-amber-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Is purane app version mein direct in-app installer shaamil
                    nahi hai. Kripya ek baar naya APK install kar lein, uske
                    baad har update yahin app ke andar hoga.
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs sm:text-sm font-semibold text-[#4A6355] transition-colors"
                >
                  Baad Mein
                </button>
                {phase !== 'unsupported_legacy' && (
                  <button
                    type="button"
                    onClick={() => void handleUpdateNow()}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#166534] active:scale-[0.99] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-all"
                  >
                    {phase === 'error' ? (
                      <>
                        <RefreshCw className="w-4 h-4 shrink-0" />
                        <span>Retry Update</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" />
                        <span>Update Now</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
