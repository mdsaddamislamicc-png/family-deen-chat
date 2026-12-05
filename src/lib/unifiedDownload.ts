import {
  isNativeAndroidApk,
  NativePublicFileCategory,
  openSavedNativeFile,
  openSavedNativePdf,
  saveNativeMediaToDevice,
} from './capacitorBridge';

export type UnifiedFileCategory = NativePublicFileCategory;

export interface UnifiedDownloadBannerItem {
  id: number;
  title: string;
  fileName: string;
  folderLabel: string;
  category: UnifiedFileCategory;
  mimeType: string;
  sizeBytes?: number;
  mode: 'native' | 'web';
  cacheFileName?: string;
  blobUrl?: string;
  blob?: Blob;
  canOpen: boolean;
  canShare: boolean;
  createdAtMs: number;
  durationMs: number;
  isPdfPluginCache?: boolean;
}

export interface SaveAndNotifyDownloadOptions {
  blob: Blob;
  fileName: string;
  mimeType?: string;
  category?: UnifiedFileCategory;
  titleOverride?: string;
  showBanner?: boolean;
  durationMs?: number;
}

export interface SaveAndNotifyDownloadResult {
  ok: boolean;
  mode: 'native' | 'web';
  fileName: string;
  folderLabel: string;
  category: UnifiedFileCategory;
  mimeType: string;
  cacheFileName?: string;
  savedToPublic: boolean;
  canOpen: boolean;
  error?: string;
}

const DEFAULT_BANNER_DURATION_MS = 6000;

type BannerListener = (item: UnifiedDownloadBannerItem | null) => void;

const listeners = new Set<BannerListener>();
let currentBanner: UnifiedDownloadBannerItem | null = null;
let autoDismissTimer: number | null = null;
let nextBannerId = 1;

function revokeBannerBlobUrl(item: UnifiedDownloadBannerItem | null): void {
  if (!item?.blobUrl) return;
  try {
    URL.revokeObjectURL(item.blobUrl);
  } catch {
    // ignore
  }
}

function clearDismissTimer(): void {
  if (autoDismissTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(autoDismissTimer);
  }
  autoDismissTimer = null;
}

function emitBanner(next: UnifiedDownloadBannerItem | null): void {
  const prev = currentBanner;
  currentBanner = next;
  if (prev && prev.id !== next?.id) {
    revokeBannerBlobUrl(prev);
  }
  listeners.forEach((listener) => {
    try {
      listener(currentBanner);
    } catch {
      // ignore listener errors
    }
  });
}

function scheduleDismiss(id: number, delayMs: number): void {
  clearDismissTimer();
  if (typeof window === 'undefined') return;
  autoDismissTimer = window.setTimeout(() => {
    if (currentBanner?.id === id) {
      clearDismissTimer();
      emitBanner(null);
    }
  }, Math.max(1200, delayMs));
}

export function subscribeUnifiedDownloadBanner(
  listener: BannerListener
): () => void {
  listeners.add(listener);
  listener(currentBanner);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissUnifiedDownloadBanner(id?: number): void {
  if (id !== undefined && currentBanner && currentBanner.id !== id) {
    return;
  }
  clearDismissTimer();
  emitBanner(null);
}

export function extendUnifiedDownloadBannerTimer(
  id: number,
  extraMs = 3500
): void {
  if (!currentBanner || currentBanner.id !== id) return;
  scheduleDismiss(id, extraMs);
}

export function inferDownloadCategory(
  fileName: string,
  mimeType?: string,
  explicit?: UnifiedFileCategory
): UnifiedFileCategory {
  if (explicit) return explicit;
  const normMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const lowerName = (fileName || '').trim().toLowerCase();
  if (
    normMime.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif)$/i.test(lowerName)
  ) {
    return 'photo';
  }
  if (normMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return 'pdf';
  }
  if (normMime.startsWith('video/') || /\.(mp4|mov)$/i.test(lowerName)) {
    return 'video';
  }
  if (
    normMime.startsWith('audio/') ||
    /\.(webm|ogg|opus|m4a|mp3|wav|aac)$/i.test(lowerName)
  ) {
    return 'audio';
  }
  return 'document';
}

export function buildSavedTitle(
  category: UnifiedFileCategory,
  savedToPublic: boolean,
  mode: 'native' | 'web',
  titleOverride?: string
): string {
  if (titleOverride && titleOverride.trim()) {
    return titleOverride.trim();
  }
  if (category === 'photo') {
    if (mode === 'native' && savedToPublic) return 'Photo saved to Gallery';
    return 'Photo saved';
  }
  if (category === 'pdf') {
    return savedToPublic || mode === 'web'
      ? 'PDF saved to Downloads'
      : 'PDF saved';
  }
  if (category === 'audio') {
    return savedToPublic || mode === 'web'
      ? 'Voice note saved to Downloads'
      : 'Voice note saved';
  }
  if (category === 'video') {
    return savedToPublic || mode === 'web'
      ? 'Video saved to Downloads'
      : 'Video saved';
  }
  return savedToPublic || mode === 'web'
    ? 'File saved to Downloads'
    : 'File saved';
}

function canWebShareBlob(blob: Blob | undefined, fileName: string, mimeType: string): boolean {
  if (
    !blob ||
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File === 'undefined'
  ) {
    return false;
  }
  try {
    const testFile = new File([blob], fileName, {
      type: mimeType || blob.type || 'application/octet-stream',
    });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}

export function publishSavedDownloadBanner(input: {
  fileName: string;
  category: UnifiedFileCategory;
  mimeType: string;
  mode: 'native' | 'web';
  savedToPublic: boolean;
  folderLabel?: string;
  sizeBytes?: number;
  cacheFileName?: string;
  blob?: Blob;
  canOpen?: boolean;
  titleOverride?: string;
  durationMs?: number;
  isPdfPluginCache?: boolean;
}): UnifiedDownloadBannerItem {
  const id = nextBannerId++;
  const durationMs = input.durationMs ?? DEFAULT_BANNER_DURATION_MS;
  const folderLabel =
    input.folderLabel ||
    (input.mode === 'native'
      ? input.savedToPublic
        ? input.category === 'photo'
          ? 'Pictures/FamilyDeenChat'
          : 'Downloads/FamilyDeenChat'
        : 'App Storage'
      : 'Downloads');

  let blobUrl: string | undefined;
  let canWebShare = false;
  if (input.mode === 'web' && input.blob && typeof URL !== 'undefined') {
    try {
      blobUrl = URL.createObjectURL(input.blob);
    } catch {
      blobUrl = undefined;
    }
    canWebShare = canWebShareBlob(input.blob, input.fileName, input.mimeType);
  }

  const canOpen =
    input.mode === 'native'
      ? Boolean(input.canOpen && input.cacheFileName)
      : Boolean(
          blobUrl &&
            (input.category === 'photo' ||
              input.category === 'pdf' ||
              input.category === 'audio' ||
              input.category === 'video')
        );

  const canShare =
    input.mode === 'native'
      ? Boolean(input.canOpen && input.cacheFileName)
      : canWebShare;

  const item: UnifiedDownloadBannerItem = {
    id,
    title: buildSavedTitle(
      input.category,
      input.savedToPublic,
      input.mode,
      input.titleOverride
    ),
    fileName: input.fileName,
    folderLabel,
    category: input.category,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    mode: input.mode,
    cacheFileName: input.cacheFileName,
    blobUrl,
    blob: input.mode === 'web' && canWebShare ? input.blob : undefined,
    canOpen,
    canShare,
    createdAtMs: Date.now(),
    durationMs,
    isPdfPluginCache: input.isPdfPluginCache,
  };

  emitBanner(item);
  scheduleDismiss(id, durationMs);
  return item;
}

export async function openUnifiedSavedItem(
  item: UnifiedDownloadBannerItem,
  mode: 'view' | 'share'
): Promise<{ ok: boolean; error?: string }> {
  if (item.mode === 'native') {
    if (!item.cacheFileName) {
      return {
        ok: false,
        error: 'Cached copy unavailable. Please save the file again.',
      };
    }
    extendUnifiedDownloadBannerTimer(item.id, 3500);
    if (item.isPdfPluginCache && item.category === 'pdf') {
      const pdfRes = await openSavedNativePdf(
        item.cacheFileName,
        mode,
        item.fileName
      );
      if (pdfRes.ok) return { ok: true };
      const genericRes = await openSavedNativeFile(item.cacheFileName, mode, {
        displayName: item.fileName,
        mimeType: item.mimeType || 'application/pdf',
        category: 'pdf',
      });
      return genericRes.ok
        ? { ok: true }
        : { ok: false, error: genericRes.error || pdfRes.error };
    }
    const res = await openSavedNativeFile(item.cacheFileName, mode, {
      displayName: item.fileName,
      mimeType: item.mimeType,
      category: item.category,
    });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }

  if (mode === 'share' && item.blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([item.blob], item.fileName, {
        type: item.mimeType || item.blob.type || 'application/octet-stream',
      });
      await navigator.share({
        title: item.fileName,
        files: [file],
      });
      return { ok: true };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: true };
      }
      return { ok: false, error: 'Share sheet could not be opened.' };
    }
  }

  return { ok: false, error: 'Action unavailable in this browser.' };
}

function triggerWebBlobAnchorDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
    link.remove();
  }, 1800);
}

export async function saveAndNotifyDownload(
  options: SaveAndNotifyDownloadOptions
): Promise<SaveAndNotifyDownloadResult> {
  const { blob, fileName } = options;
  const resolvedMime =
    options.mimeType || blob.type || 'application/octet-stream';
  const category = inferDownloadCategory(
    fileName,
    resolvedMime,
    options.category
  );
  const showBanner = options.showBanner !== false;

  if (isNativeAndroidApk()) {
    const nativeRes = await saveNativeMediaToDevice(
      blob,
      fileName,
      resolvedMime,
      category
    );
    if (nativeRes.saved) {
      const finalCategory = nativeRes.category || category;
      const finalName = nativeRes.fileName || fileName;
      const finalMime = nativeRes.mimeType || resolvedMime;
      const savedToPublic = nativeRes.savedToPublic !== false;
      const folderLabel =
        nativeRes.folderLabel ||
        (savedToPublic
          ? finalCategory === 'photo'
            ? 'Pictures/FamilyDeenChat'
            : 'Downloads/FamilyDeenChat'
          : 'App Storage');
      const canOpen = Boolean(nativeRes.canOpen && nativeRes.cacheFileName);

      if (showBanner) {
        publishSavedDownloadBanner({
          fileName: finalName,
          category: finalCategory,
          mimeType: finalMime,
          mode: 'native',
          savedToPublic,
          folderLabel,
          sizeBytes: nativeRes.bytesWritten || blob.size,
          cacheFileName: nativeRes.cacheFileName,
          canOpen,
          titleOverride: options.titleOverride,
          durationMs: options.durationMs,
        });
      }

      return {
        ok: true,
        mode: 'native',
        fileName: finalName,
        folderLabel,
        category: finalCategory,
        mimeType: finalMime,
        cacheFileName: nativeRes.cacheFileName,
        savedToPublic,
        canOpen,
      };
    }

    return {
      ok: false,
      mode: 'native',
      fileName,
      folderLabel:
        category === 'photo'
          ? 'Pictures/FamilyDeenChat'
          : 'Downloads/FamilyDeenChat',
      category,
      mimeType: resolvedMime,
      savedToPublic: false,
      canOpen: false,
      error: nativeRes.error || 'Could not save file to device storage.',
    };
  }

  triggerWebBlobAnchorDownload(blob, fileName);

  if (showBanner) {
    publishSavedDownloadBanner({
      fileName,
      category,
      mimeType: resolvedMime,
      mode: 'web',
      savedToPublic: true,
      folderLabel: 'Downloads',
      sizeBytes: blob.size,
      blob,
      titleOverride: options.titleOverride,
      durationMs: options.durationMs,
    });
  }

  return {
    ok: true,
    mode: 'web',
    fileName,
    folderLabel: 'Downloads',
    category,
    mimeType: resolvedMime,
    savedToPublic: true,
    canOpen: true,
  };
}
