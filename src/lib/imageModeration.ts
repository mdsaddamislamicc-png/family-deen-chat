import {
  supabase,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  type ModerationActionType,
} from './supabase';
import { createLocalModerationThumbnail } from './mediaOptimization';
import { isNativeCapacitorPlatform } from './capacitorBridge';

export const EXPLICIT_IMAGE_CONFIDENCE_THRESHOLD = 0.85;

export function getModerationApiBaseUrl(): string {
  try {
    return String(import.meta.env?.VITE_API_BASE_URL ?? '')
      .trim()
      .replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function buildModerationApiUrl(path: string): string | null {
  const base = getModerationApiBaseUrl();
  if (isNativeCapacitorPlatform() && !base) {
    return null;
  }
  return base ? `${base}${path}` : path;
}

export function isImageModerationAvailable(): boolean {
  // Always available: runs fast local metadata/OCR screen plus hosted /api/moderate-image
  // and/or authenticated Supabase Edge Function "moderate-image" on native Android APK.
  return true;
}

export const DEFAULT_SAFE_FEEDBACK_NOTE =
  'This photo is safe and normal for everyday family chat';
export const DEFAULT_VIOLATION_TRAINING_NOTE =
  'Sexually explicit content / adult website screenshot';

export const MODERATION_RETRY_DELAYS_MS = [3000, 6000, 12000, 20000] as const;

export const MODERATION_REMOVED_MESSAGE =
  '⚠️ Policy Violation: Prohibited content removed & Strike issued.';
export const PRIOR_MODERATION_REMOVED_MESSAGE =
  '⚠️ Policy Violation: Inappropriate photo automatically removed';
export const PREVIOUS_MODERATION_REMOVED_MESSAGE =
  '🚫 Removed by Family Safety AI';
export const LEGACY_REDACTED_MODERATION_MESSAGE =
  '⚠️ This photo violated Family Deen Chat modesty rules and was automatically deleted.';
export const REDACTED_MODERATION_MESSAGE = MODERATION_REMOVED_MESSAGE;

const LOCAL_FEEDBACK_KEY = 'fdc_moderation_feedback_v1';
const LOCAL_VIOLATION_NOTES_KEY = 'fdc_moderation_violation_notes_v1';
const CONFIRMED_VIOLATION_LOGS_KEY = 'fdc_confirmed_violation_logs_v1';
const VIOLATION_RULE_PREFIX = '[VIOLATION_RULE] ';
const CHECKED_PHOTOS_PREFIX = 'fdc_checked_photo_ids_';
const LOG_META_KEY = 'fdc_moderation_log_meta_v1';
const REVIEWED_SAFE_LOGS_KEY = 'fdc_reviewed_safe_logs_v1';
const RETRY_QUEUE_STORAGE_KEY = 'fdc_moderation_retry_queue_v1';
const ADMIN_EVIDENCE_THUMBS_KEY = 'fdc_admin_evidence_thumbs_v1';
const MODERATION_EVIDENCE_BUCKET = 'moderation-evidence';
const MAX_ADMIN_EVIDENCE_THUMBS = 18;
const MAX_RETRY_QUEUE_ITEMS = 40;
const RETRY_QUEUE_TTL_MS = 30 * 60 * 1000;
const EDGE_FN_NOT_FOUND_COOLDOWN_MS = 3 * 60 * 1000;
let edgeFunctionUnavailableUntilMs = 0;

interface StoredEvidenceThumbEntry {
  dataUrl?: string;
  evidencePath?: string;
  messageId?: string | null;
  savedAtMs: number;
}

interface PendingFlaggedEvidence {
  id: string;
  dataUrl: string;
  caption: string;
  imageUrl: string;
  createdAtMs: number;
  linkedMessageId?: string | null;
  uploadedPath?: string | null;
  uploadStarted: boolean;
  uploadPromise?: Promise<string | null>;
}

const pendingFlaggedEvidenceBuffer: PendingFlaggedEvidence[] = [];
const evidenceFolderListCache = new Map<
  string,
  { fetchedAt: number; files: Array<{ name: string; created_at?: string | null }> }
>();
const inFlightModerationScans = new Map<
  string,
  Promise<ImageModerationApiResult>
>();

export interface PersistentModerationRetryJob {
  key: string;
  imageUrl?: string;
  messageId?: string;
  caption?: string;
  attempts: number;
  createdAtMs: number;
  updatedAtMs: number;
  lastError?: string;
}

export function readPendingModerationRetryQueue(): PersistentModerationRetryJob[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RETRY_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (item): item is PersistentModerationRetryJob =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.key === 'string' &&
        typeof item.createdAtMs === 'number' &&
        now - item.createdAtMs <= RETRY_QUEUE_TTL_MS
    );
  } catch {
    return [];
  }
}

function writePendingModerationRetryQueue(
  jobs: PersistentModerationRetryJob[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = jobs.slice(-MAX_RETRY_QUEUE_ITEMS);
    if (trimmed.length === 0) {
      window.localStorage.removeItem(RETRY_QUEUE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        RETRY_QUEUE_STORAGE_KEY,
        JSON.stringify(trimmed)
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

function upsertPersistentModerationJob(
  job: Omit<PersistentModerationRetryJob, 'createdAtMs' | 'updatedAtMs'>
): void {
  const existing = readPendingModerationRetryQueue();
  const now = Date.now();
  const prev = existing.find((item) => item.key === job.key);
  const nextEntry: PersistentModerationRetryJob = {
    key: job.key,
    imageUrl: job.imageUrl ?? prev?.imageUrl,
    messageId: job.messageId ?? prev?.messageId,
    caption: job.caption ?? prev?.caption,
    attempts: job.attempts,
    createdAtMs: prev?.createdAtMs ?? now,
    updatedAtMs: now,
    lastError: job.lastError,
  };
  writePendingModerationRetryQueue([
    ...existing.filter((item) => item.key !== job.key),
    nextEntry,
  ]);
}

function completePersistentModerationJob(key: string): void {
  if (!key) return;
  const existing = readPendingModerationRetryQueue();
  if (!existing.some((item) => item.key === key)) return;
  writePendingModerationRetryQueue(existing.filter((item) => item.key !== key));
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, Math.max(0, ms));
  });
}

function sanitizeTrainingNote(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/["`]/g, "'")
    .trim()
    .slice(0, 160);
}

function isRealUuid(val: string | null | undefined): val is string {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    val.trim()
  );
}

function readEvidenceThumbsStore(): Record<string, StoredEvidenceThumbEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ADMIN_EVIDENCE_THUMBS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, StoredEvidenceThumbEntry>)
      : {};
  } catch {
    return {};
  }
}

function writeEvidenceThumbEntry(
  key: string,
  entry: Partial<StoredEvidenceThumbEntry>
): void {
  if (typeof window === 'undefined' || !key) return;
  if (!entry.dataUrl && !entry.evidencePath) return;
  try {
    const store = readEvidenceThumbsStore();
    const prev = store[key];
    store[key] = {
      dataUrl: entry.dataUrl ?? prev?.dataUrl,
      evidencePath: entry.evidencePath ?? prev?.evidencePath,
      messageId: entry.messageId ?? prev?.messageId ?? null,
      savedAtMs: Date.now(),
    };
    const entries = Object.entries(store).sort(
      (a, b) => (b[1]?.savedAtMs ?? 0) - (a[1]?.savedAtMs ?? 0)
    );
    const pruned: Record<string, StoredEvidenceThumbEntry> = {};
    for (const [k, v] of entries.slice(0, MAX_ADMIN_EVIDENCE_THUMBS * 2)) {
      pruned[k] = v;
    }
    window.localStorage.setItem(
      ADMIN_EVIDENCE_THUMBS_KEY,
      JSON.stringify(pruned)
    );
  } catch {
    // Quota tight: retry keeping only the 8 newest thumbnails
    try {
      const store = readEvidenceThumbsStore();
      const newest = Object.entries(store)
        .sort((a, b) => (b[1]?.savedAtMs ?? 0) - (a[1]?.savedAtMs ?? 0))
        .slice(0, 8);
      const compact: Record<string, StoredEvidenceThumbEntry> = {};
      for (const [k, v] of newest) compact[k] = v;
      compact[key] = {
        dataUrl: entry.dataUrl,
        evidencePath: entry.evidencePath,
        messageId: entry.messageId ?? null,
        savedAtMs: Date.now(),
      };
      window.localStorage.setItem(
        ADMIN_EVIDENCE_THUMBS_KEY,
        JSON.stringify(compact)
      );
    } catch {
      // ignore if localStorage is completely unavailable
    }
  }
}

export function readFlaggedEvidenceThumbnail(
  logId: string,
  messageId?: string | null
): { dataUrl?: string; evidencePath?: string } | null {
  const store = readEvidenceThumbsStore();
  const byLog = logId ? store[logId] : undefined;
  if (byLog && (byLog.dataUrl || byLog.evidencePath)) {
    return { dataUrl: byLog.dataUrl, evidencePath: byLog.evidencePath };
  }
  const cleanMsgId =
    messageId?.trim() || readLocalModerationLogMeta(logId)?.messageId?.trim();
  if (cleanMsgId) {
    const byMsg = store[`msg:${cleanMsgId}`];
    if (byMsg && (byMsg.dataUrl || byMsg.evidencePath)) {
      return { dataUrl: byMsg.dataUrl, evidencePath: byMsg.evidencePath };
    }
  }
  return null;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(
      dataUrl.trim()
    );
    if (!match) return null;
    const mime = match[1];
    const b64 = match[2].replace(/\s+/g, '');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function shrinkToAdminEvidenceThumbDataUrl(
  sourceDataUrl?: string,
  sourceBlob?: Blob | null
): Promise<string | null> {
  if (typeof document !== 'undefined') {
    const blob =
      sourceBlob instanceof Blob
        ? sourceBlob
        : sourceDataUrl
          ? dataUrlToBlob(sourceDataUrl)
          : null;
    if (blob && blob.size > 0) {
      const tiny = await createLocalModerationThumbnail(blob, 280, 0.56).catch(
        () => null
      );
      if (tiny && tiny.startsWith('data:image/')) {
        return tiny;
      }
    }
  }
  if (
    sourceDataUrl &&
    sourceDataUrl.startsWith('data:image/') &&
    sourceDataUrl.length <= 160_000
  ) {
    return sourceDataUrl;
  }
  return null;
}

async function uploadAdminEvidenceThumbnailToBucket(
  dataUrl: string,
  messageId?: string | null
): Promise<string | null> {
  try {
    const blob = dataUrlToBlob(dataUrl);
    if (!blob || blob.size === 0 || blob.size > 400_000) return null;
    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData?.session?.user?.id;
    if (!uid) return null;
    const ts = Date.now();
    const safeMsgPart = isRealUuid(messageId)
      ? `evidence-${messageId}-${ts}.jpg`
      : `evidence-ts-${ts}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const storagePath = `${uid}/${safeMsgPart}`;
    const { error } = await supabase.storage
      .from(MODERATION_EVIDENCE_BUCKET)
      .upload(storagePath, blob, {
        contentType: blob.type || 'image/jpeg',
        cacheControl: '3600',
        upsert: false,
      });
    if (error) return null;
    return storagePath;
  } catch {
    return null;
  }
}

function capturePendingFlaggedEvidence(params: {
  sourceDataUrl?: string;
  sourceBlob?: Blob | null;
  caption?: string | null;
  imageUrl?: string | null;
}): void {
  const now = Date.now();
  // Prune stale pending items older than 90s
  while (
    pendingFlaggedEvidenceBuffer.length > 0 &&
    now - pendingFlaggedEvidenceBuffer[0].createdAtMs > 90_000
  ) {
    pendingFlaggedEvidenceBuffer.shift();
  }
  void (async () => {
    const tinyDataUrl = await shrinkToAdminEvidenceThumbDataUrl(
      params.sourceDataUrl,
      params.sourceBlob
    );
    if (!tinyDataUrl) return;
    const item: PendingFlaggedEvidence = {
      id: `ev-${now}-${Math.random().toString(36).slice(2, 6)}`,
      dataUrl: tinyDataUrl,
      caption: (params.caption || '').trim(),
      imageUrl: (params.imageUrl || '').trim(),
      createdAtMs: Date.now(),
      uploadStarted: false,
    };
    pendingFlaggedEvidenceBuffer.push(item);
    if (pendingFlaggedEvidenceBuffer.length > 8) {
      pendingFlaggedEvidenceBuffer.shift();
    }
    // Wait briefly so saveLocalModerationLogMeta can attach the exact messageId first;
    // otherwise upload with timestamp filename for cross-device Super Admin matching.
    globalThis.setTimeout(() => {
      if (!item.uploadStarted) {
        item.uploadStarted = true;
        item.uploadPromise = uploadAdminEvidenceThumbnailToBucket(
          item.dataUrl,
          item.linkedMessageId
        ).then((path) => {
          item.uploadedPath = path;
          if (path && item.linkedMessageId) {
            writeEvidenceThumbEntry(`msg:${item.linkedMessageId}`, {
              dataUrl: item.dataUrl,
              evidencePath: path,
              messageId: item.linkedMessageId,
            });
          }
          return path;
        });
      }
    }, 450);
  })();
}

function parseTimestampFromEvidenceFilename(name: string): number | null {
  const uuidMatch =
    /^evidence-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(\d{10,14})\./i.exec(
      name
    );
  if (uuidMatch) return Number(uuidMatch[1]);
  const tsMatch = /^evidence-ts-(\d{10,14})(?:-|\.)/i.exec(name);
  if (tsMatch) return Number(tsMatch[1]);
  return null;
}

async function listEvidenceBucketFolder(
  folderUid: string
): Promise<Array<{ name: string; created_at?: string | null }>> {
  const cleanUid = folderUid.trim();
  if (!cleanUid) return [];
  const cached = evidenceFolderListCache.get(cleanUid);
  if (cached && Date.now() - cached.fetchedAt < 60_000) {
    return cached.files;
  }
  try {
    const { data, error } = await supabase.storage
      .from(MODERATION_EVIDENCE_BUCKET)
      .list(cleanUid, {
        limit: 100,
        sortBy: { column: 'created_at', order: 'desc' },
      });
    const files =
      !error && Array.isArray(data)
        ? data.map((f) => ({
            name: String(f.name || ''),
            created_at: (f as { created_at?: string | null }).created_at ?? null,
          }))
        : [];
    evidenceFolderListCache.set(cleanUid, { fetchedAt: Date.now(), files });
    return files;
  } catch {
    return [];
  }
}

async function createEvidenceSignedUrl(path: string): Promise<string | null> {
  const cleanPath = path.trim().replace(/^\/+/, '');
  if (!cleanPath) return null;
  try {
    const { data, error } = await supabase.storage
      .from(MODERATION_EVIDENCE_BUCKET)
      .createSignedUrl(cleanPath, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

/**
 * Resolves a private Super-Admin-only evidence preview URL for a moderation log.
 * Checks DB evidence_path/url first, then local compressed thumbnail cache, then
 * cross-device private `moderation-evidence` bucket objects (RLS-restricted to Super Admin).
 */
export async function resolveAdminModerationEvidenceUrl(log: {
  id: string;
  user_id: string;
  created_by?: string | null;
  message_id?: string | null;
  evidence_path?: string | null;
  evidence_url?: string | null;
  created_at: string;
}): Promise<string | null> {
  if (log.evidence_path) {
    const signed = await createEvidenceSignedUrl(log.evidence_path);
    if (signed) return signed;
  }
  if (log.evidence_url) {
    return log.evidence_url;
  }

  const localMeta = readLocalModerationLogMeta(log.id);
  const linkedMsgId = log.message_id || localMeta?.messageId || null;
  const localThumb = readFlaggedEvidenceThumbnail(log.id, linkedMsgId);
  if (localThumb?.evidencePath) {
    const signed = await createEvidenceSignedUrl(localThumb.evidencePath);
    if (signed) return signed;
  }
  if (localThumb?.dataUrl) {
    return localThumb.dataUrl;
  }

  // Cross-device lookup inside the private RLS-protected `moderation-evidence` bucket
  const foldersToCheck = Array.from(
    new Set(
      [log.user_id, log.created_by]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
    )
  );
  const logTimeMs = new Date(log.created_at).getTime();

  let bestPath: string | null = null;
  let bestDeltaMs = 120_000; // ±2 min tolerance for timestamp fallback

  for (const folderUid of foldersToCheck) {
    const files = await listEvidenceBucketFolder(folderUid);
    if (linkedMsgId) {
      const exactPrefix = `evidence-${linkedMsgId.toLowerCase()}-`;
      const exactMatch = files.find((f) =>
        f.name.toLowerCase().startsWith(exactPrefix)
      );
      if (exactMatch) {
        bestPath = `${folderUid}/${exactMatch.name}`;
        break;
      }
    }
    if (Number.isFinite(logTimeMs)) {
      for (const file of files) {
        if (!file.name.toLowerCase().startsWith('evidence-')) continue;
        const parsedTs =
          parseTimestampFromEvidenceFilename(file.name) ??
          (file.created_at ? new Date(file.created_at).getTime() : NaN);
        if (!Number.isFinite(parsedTs)) continue;
        const delta = Math.abs(parsedTs - logTimeMs);
        if (delta < bestDeltaMs) {
          bestDeltaMs = delta;
          bestPath = `${folderUid}/${file.name}`;
        }
      }
    }
  }

  if (bestPath) {
    const signed = await createEvidenceSignedUrl(bestPath);
    if (signed) {
      writeEvidenceThumbEntry(log.id, {
        evidencePath: bestPath,
        messageId: linkedMsgId,
      });
      // Best-effort backfill moderation_logs.evidence_path for instant future loads
      if (isRealUuid(log.id)) {
        void supabase
          .from('moderation_logs')
          .update({ evidence_path: bestPath })
          .eq('id', log.id)
          .then(() => undefined, () => undefined);
      }
      return signed;
    }
  }

  return null;
}

function createTimeoutSignal(ms: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    controller.abort(
      new Error(`AI Vision scan timed out after ${Math.round(ms / 1000)}s.`)
    );
  }, ms);
  return {
    signal: controller.signal,
    cleanup: () => globalThis.clearTimeout(timer),
  };
}

export function isModerationRemovedContent(
  content: string | null | undefined
): boolean {
  if (!content) return false;
  return (
    content === MODERATION_REMOVED_MESSAGE ||
    content.startsWith(MODERATION_REMOVED_MESSAGE) ||
    content === PRIOR_MODERATION_REMOVED_MESSAGE ||
    content.startsWith(PRIOR_MODERATION_REMOVED_MESSAGE) ||
    content === PREVIOUS_MODERATION_REMOVED_MESSAGE ||
    content.startsWith(PREVIOUS_MODERATION_REMOVED_MESSAGE) ||
    content === LEGACY_REDACTED_MODERATION_MESSAGE
  );
}

/**
 * Extracts the bucket-relative Supabase Storage object path for a `chat-media` URL or stored path.
 * Handles `/storage/v1/object/public/chat-media/...`, `/sign/chat-media/...`, `/authenticated/chat-media/...`,
 * query parameters, and percent-encoded segments safely.
 */
export function extractChatMediaStoragePath(
  mediaPath?: string | null,
  mediaUrl?: string | null
): string | null {
  const cleanDirect = (mediaPath || '').trim().replace(/^\/+/, '');
  if (cleanDirect) {
    return cleanDirect.replace(/^chat-media\//i, '');
  }
  const rawUrl = (mediaUrl || '').trim();
  if (!rawUrl || !rawUrl.includes('/chat-media/')) {
    return null;
  }
  const withoutQuery = rawUrl.split('?')[0].split('#')[0];
  const marker = '/chat-media/';
  const idx = withoutQuery.indexOf(marker);
  if (idx === -1) return null;
  const suffix = withoutQuery.slice(idx + marker.length).replace(/^\/+/, '');
  if (!suffix) return null;
  try {
    return decodeURIComponent(suffix);
  } catch {
    return suffix;
  }
}

export function extractMessageIdFromEvidencePath(
  evidencePath: string | null | undefined
): string | null {
  if (!evidencePath) return null;
  const match =
    /evidence-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/i.exec(
      evidencePath
    );
  return match ? match[1] : null;
}

export function saveLocalModerationLogMeta(
  key: string,
  meta: { messageId?: string | null; originalContent?: string | null }
): void {
  if (typeof window === 'undefined' || !key) return;
  try {
    const raw = window.localStorage.getItem(LOG_META_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const next = {
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      [key]: meta,
    };
    window.localStorage.setItem(LOG_META_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }

  // Link any freshly-captured compressed admin-only flagged photo thumbnail to this log & messageId
  const cleanMsgId = meta.messageId?.trim() || null;
  const existingByMsg = cleanMsgId
    ? readFlaggedEvidenceThumbnail('', cleanMsgId)
    : null;
  const now = Date.now();
  const matchedPending =
    [...pendingFlaggedEvidenceBuffer]
      .reverse()
      .find(
        (item) =>
          now - item.createdAtMs <= 45_000 &&
          ((cleanMsgId && item.linkedMessageId === cleanMsgId) ||
            (!item.linkedMessageId &&
              (!meta.originalContent ||
                !item.caption ||
                item.caption === meta.originalContent.trim())))
      ) ||
    [...pendingFlaggedEvidenceBuffer]
      .reverse()
      .find((item) => now - item.createdAtMs <= 15_000);

  if (matchedPending) {
    if (cleanMsgId && !matchedPending.linkedMessageId) {
      matchedPending.linkedMessageId = cleanMsgId;
    }
    writeEvidenceThumbEntry(key, {
      dataUrl: matchedPending.dataUrl,
      evidencePath: matchedPending.uploadedPath ?? undefined,
      messageId: cleanMsgId,
    });
    if (cleanMsgId) {
      writeEvidenceThumbEntry(`msg:${cleanMsgId}`, {
        dataUrl: matchedPending.dataUrl,
        evidencePath: matchedPending.uploadedPath ?? undefined,
        messageId: cleanMsgId,
      });
    }
    if (!matchedPending.uploadStarted) {
      matchedPending.uploadStarted = true;
      matchedPending.uploadPromise = uploadAdminEvidenceThumbnailToBucket(
        matchedPending.dataUrl,
        cleanMsgId
      ).then((uploadedPath) => {
        matchedPending.uploadedPath = uploadedPath;
        if (uploadedPath) {
          writeEvidenceThumbEntry(key, {
            dataUrl: matchedPending.dataUrl,
            evidencePath: uploadedPath,
            messageId: cleanMsgId,
          });
          if (cleanMsgId) {
            writeEvidenceThumbEntry(`msg:${cleanMsgId}`, {
              dataUrl: matchedPending.dataUrl,
              evidencePath: uploadedPath,
              messageId: cleanMsgId,
            });
          }
        }
        return uploadedPath;
      });
    }
    if (isRealUuid(key)) {
      const bindPathToLog = (path: string | null | undefined) => {
        if (!path) return;
        writeEvidenceThumbEntry(key, {
          dataUrl: matchedPending.dataUrl,
          evidencePath: path,
          messageId: cleanMsgId,
        });
        void supabase
          .from('moderation_logs')
          .update({ evidence_path: path })
          .eq('id', key)
          .then(() => undefined, () => undefined);
      };
      if (matchedPending.uploadedPath) {
        bindPathToLog(matchedPending.uploadedPath);
      } else if (matchedPending.uploadPromise) {
        void matchedPending.uploadPromise.then(bindPathToLog);
      }
    }
  } else if (existingByMsg) {
    writeEvidenceThumbEntry(key, {
      dataUrl: existingByMsg.dataUrl,
      evidencePath: existingByMsg.evidencePath,
      messageId: cleanMsgId,
    });
    if (isRealUuid(key) && existingByMsg.evidencePath) {
      void supabase
        .from('moderation_logs')
        .update({ evidence_path: existingByMsg.evidencePath })
        .eq('id', key)
        .then(() => undefined, () => undefined);
    }
  }
}

export function readLocalModerationLogMeta(key: string): {
  messageId?: string | null;
  originalContent?: string | null;
} | null {
  if (typeof window === 'undefined' || !key) return null;
  try {
    const raw = window.localStorage.getItem(LOG_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<
      string,
      { messageId?: string | null; originalContent?: string | null }
    >;
    return parsed?.[key] || null;
  } catch {
    return null;
  }
}

export function markLogReviewedSafeLocally(
  logId: string,
  feedbackNote: string
): void {
  if (typeof window === 'undefined' || !logId) return;
  try {
    const raw = window.localStorage.getItem(REVIEWED_SAFE_LOGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const next = {
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      [logId]: feedbackNote,
    };
    window.localStorage.setItem(REVIEWED_SAFE_LOGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function readReviewedSafeLogsMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REVIEWED_SAFE_LOGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function readCheckedPhotoIds(uid?: string | null): Set<string> {
  if (typeof window === 'undefined' || !uid) return new Set();
  try {
    const raw = window.localStorage.getItem(`${CHECKED_PHOTOS_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    const ids = new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : []
    );
    // Never treat photos still awaiting retry in the persistent queue as verified-checked
    for (const pending of readPendingModerationRetryQueue()) {
      if (pending.messageId) ids.delete(pending.messageId);
    }
    return ids;
  } catch {
    return new Set();
  }
}

export function markPhotoIdChecked(uid: string, messageId: string): void {
  if (typeof window === 'undefined' || !uid || !messageId) return;
  try {
    const existing = Array.from(readCheckedPhotoIds(uid));
    if (existing.includes(messageId)) return;
    const next = [...existing, messageId].slice(-250);
    window.localStorage.setItem(
      `${CHECKED_PHOTOS_PREFIX}${uid}`,
      JSON.stringify(next)
    );
  } catch {
    // ignore
  }
}

interface StoredLocalFeedback {
  feedbackNotes: string[];
  safeMessageIds: string[];
}

function readLocalFeedbackStore(): StoredLocalFeedback {
  if (typeof window === 'undefined') {
    return { feedbackNotes: [], safeMessageIds: [] };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_FEEDBACK_KEY);
    if (!raw) return { feedbackNotes: [], safeMessageIds: [] };
    const parsed = JSON.parse(raw) as Partial<StoredLocalFeedback>;
    return {
      feedbackNotes: Array.isArray(parsed.feedbackNotes)
        ? parsed.feedbackNotes.filter((n): n is string => typeof n === 'string')
        : [],
      safeMessageIds: Array.isArray(parsed.safeMessageIds)
        ? parsed.safeMessageIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { feedbackNotes: [], safeMessageIds: [] };
  }
}

function writeLocalFeedbackStore(store: StoredLocalFeedback): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

export async function saveModerationFeedbackNote(params: {
  note: string;
  messageId?: string | null;
  evidencePath?: string | null;
  logId?: string | null;
  targetUserId?: string | null;
  actorUserId?: string | null;
}): Promise<void> {
  const cleanNote = params.note.trim() || DEFAULT_SAFE_FEEDBACK_NOTE;
  const cleanMessageId = params.messageId || undefined;

  const local = readLocalFeedbackStore();
  const nextNotes = [
    cleanNote,
    ...local.feedbackNotes.filter((n) => n !== cleanNote),
  ].slice(0, 25);
  const nextIds = cleanMessageId
    ? Array.from(new Set([cleanMessageId, ...local.safeMessageIds])).slice(
        0,
        300
      )
    : local.safeMessageIds;
  writeLocalFeedbackStore({ feedbackNotes: nextNotes, safeMessageIds: nextIds });

  const feedbackApiUrl = buildModerationApiUrl('/api/moderation-feedback');
  if (feedbackApiUrl) {
    const timeout = createTimeoutSignal(4000);
    try {
      const authHeaders = await getModerationAuthHeaders();
      await fetch(feedbackApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          note: cleanNote,
          messageId: cleanMessageId,
        }),
        signal: timeout.signal,
      }).catch(() => undefined);
    } finally {
      timeout.cleanup();
    }
  }

  // Best-effort persistence in Supabase public.moderation_feedback when migrated
  try {
    await supabase.from('moderation_feedback').insert({
      log_id:
        params.logId && !params.logId.startsWith('local-')
          ? params.logId
          : null,
      message_id: cleanMessageId ?? null,
      user_id: params.targetUserId ?? null,
      feedback_note: cleanNote,
      evidence_path: params.evidencePath ?? null,
      created_by: params.actorUserId ?? null,
    });
  } catch {
    // Non-fatal if moderation_feedback table has not been run yet
  }
}

function readLocalViolationNotes(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_VIOLATION_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter((n): n is string => typeof n === 'string')
          .map(sanitizeTrainingNote)
          .filter(Boolean)
          .slice(0, 25)
      : [];
  } catch {
    return [];
  }
}

function writeLocalViolationNotes(notes: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_VIOLATION_NOTES_KEY,
      JSON.stringify(notes.slice(0, 25))
    );
  } catch {
    // ignore storage errors
  }
}

export function readConfirmedViolationLogsMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CONFIRMED_VIOLATION_LOGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function markLogConfirmedViolationLocally(
  logId: string,
  violationNote: string
): void {
  if (typeof window === 'undefined' || !logId) return;
  try {
    const current = readConfirmedViolationLogsMap();
    window.localStorage.setItem(
      CONFIRMED_VIOLATION_LOGS_KEY,
      JSON.stringify({
        ...current,
        [logId]: violationNote,
      })
    );
  } catch {
    // ignore
  }
}

/**
 * Persists a Super Admin confirmed violation training rule so future AI Vision
 * moderation scans incorporate it into prompt memory (zero-migration reuse of `moderation_feedback`).
 */
export async function saveViolationTrainingNote(params: {
  note: string;
  logId?: string | null;
  messageId?: string | null;
  evidencePath?: string | null;
  targetUserId?: string | null;
  actorUserId?: string | null;
}): Promise<{ savedNote: string; totalRules: number }> {
  const cleanNote =
    sanitizeTrainingNote(params.note) || DEFAULT_VIOLATION_TRAINING_NOTE;

  const existing = readLocalViolationNotes();
  const nextNotes = [
    cleanNote,
    ...existing.filter((n) => n.toLowerCase() !== cleanNote.toLowerCase()),
  ].slice(0, 25);
  writeLocalViolationNotes(nextNotes);

  if (params.logId) {
    markLogConfirmedViolationLocally(params.logId, cleanNote);
  }

  // Persist into Supabase `moderation_feedback` with explicit `[VIOLATION_RULE]` prefix
  try {
    await supabase.from('moderation_feedback').insert({
      log_id:
        params.logId && !params.logId.startsWith('local-') && isRealUuid(params.logId)
          ? params.logId
          : null,
      message_id: params.messageId ?? null,
      user_id: params.targetUserId ?? null,
      feedback_note: `${VIOLATION_RULE_PREFIX}${cleanNote}`,
      evidence_path: params.evidencePath ?? null,
      created_by: params.actorUserId ?? null,
    });
  } catch {
    // Non-fatal if moderation_feedback table has not been migrated yet
  }

  // Best-effort stamp `admin_feedback` & `reviewed_at` on the moderation_logs row
  if (params.logId && isRealUuid(params.logId)) {
    try {
      await supabase
        .from('moderation_logs')
        .update({
          reviewed_safe: false,
          admin_feedback: `${VIOLATION_RULE_PREFIX}${cleanNote}`,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', params.logId);
    } catch {
      // Non-fatal if extended review columns are absent
    }
  }

  return { savedNote: cleanNote, totalRules: nextNotes.length };
}

export async function loadViolationTrainingNotes(): Promise<string[]> {
  const noteSet = new Set<string>(readLocalViolationNotes());
  try {
    const sbQuery = supabase
      .from('moderation_feedback')
      .select('feedback_note')
      .order('created_at', { ascending: false })
      .limit(40);
    const raced = await Promise.race([
      sbQuery,
      new Promise<{ data: null }>((resolve) =>
        globalThis.setTimeout(() => resolve({ data: null }), 1800)
      ),
    ]);
    const data = raced?.data;
    if (Array.isArray(data)) {
      for (const row of data as Array<{ feedback_note?: string | null }>) {
        const raw = typeof row.feedback_note === 'string' ? row.feedback_note.trim() : '';
        if (raw.startsWith(VIOLATION_RULE_PREFIX)) {
          const clean = sanitizeTrainingNote(
            raw.slice(VIOLATION_RULE_PREFIX.length)
          );
          if (clean) noteSet.add(clean);
        }
      }
    }
  } catch {
    // Ignore when table is not yet migrated
  }
  return Array.from(noteSet).slice(0, 12);
}

export async function loadAllowContextNotesAndSafeIds(): Promise<{
  allowContextNotes: string[];
  safeMessageIds: Set<string>;
}> {
  const local = readLocalFeedbackStore();
  const noteSet = new Set<string>(
    local.feedbackNotes.filter((n) => !n.startsWith(VIOLATION_RULE_PREFIX))
  );
  const idSet = new Set<string>(local.safeMessageIds);

  const feedbackApiUrl = buildModerationApiUrl('/api/moderation-feedback');
  if (feedbackApiUrl) {
    const timeout = createTimeoutSignal(1800);
    try {
      const authHeaders = await getModerationAuthHeaders();
      const resp = await fetch(feedbackApiUrl, {
        cache: 'no-store',
        headers: authHeaders,
        signal: timeout.signal,
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.toLowerCase().includes('application/json')) {
        const serverData = (await resp.json()) as Partial<StoredLocalFeedback>;
        for (const n of serverData.feedbackNotes || []) {
          if (
            typeof n === 'string' &&
            n.trim() &&
            !n.trim().startsWith(VIOLATION_RULE_PREFIX)
          ) {
            noteSet.add(n.trim());
          }
        }
        for (const id of serverData.safeMessageIds || []) {
          if (typeof id === 'string' && id.trim()) idSet.add(id.trim());
        }
      }
    } catch {
      // Use local cache when server endpoint unavailable or slow
    } finally {
      timeout.cleanup();
    }
  }

  try {
    const sbQuery = supabase
      .from('moderation_feedback')
      .select('feedback_note, message_id')
      .order('created_at', { ascending: false })
      .limit(35);
    const raced = await Promise.race([
      sbQuery,
      new Promise<{ data: null }>((resolve) =>
        globalThis.setTimeout(() => resolve({ data: null }), 1800)
      ),
    ]);
    const data = raced?.data;
    if (Array.isArray(data)) {
      const syncedViolationNotes = new Set<string>(readLocalViolationNotes());
      for (const row of data as Array<{
        feedback_note?: string | null;
        message_id?: string | null;
      }>) {
        const rawNote = row.feedback_note?.trim() || '';
        if (rawNote.startsWith(VIOLATION_RULE_PREFIX)) {
          const cleanRule = sanitizeTrainingNote(
            rawNote.slice(VIOLATION_RULE_PREFIX.length)
          );
          if (cleanRule) syncedViolationNotes.add(cleanRule);
          continue;
        }
        if (rawNote) noteSet.add(rawNote);
        if (row.message_id?.trim()) idSet.add(row.message_id.trim());
      }
      if (syncedViolationNotes.size > 0) {
        writeLocalViolationNotes(Array.from(syncedViolationNotes));
      }
    }
  } catch {
    // Ignore when table is not yet migrated
  }

  return {
    allowContextNotes: Array.from(noteSet).slice(0, 12),
    safeMessageIds: idSet,
  };
}

export interface ImageModerationApiResult {
  safe: boolean;
  verifiedSafe?: boolean;
  flagged: boolean;
  confidence: number;
  category: string;
  extractedText?: string;
  reasoning: string;
  blockedBySafetyFilter?: boolean;
  quotaSkipped?: boolean;
  silentBypass?: boolean;
  transientUnavailable?: boolean;
  source?: 'local_fast_guard' | 'backend_api' | 'supabase_edge_function';
  error?: string;
}

function makeSilentBypassModerationResult(
  transientUnavailable = true,
  reasoning = ''
): ImageModerationApiResult {
  // Fail-open: never lock or delete normal family photos on timeout/quota/offline error
  return {
    safe: true,
    verifiedSafe: false,
    flagged: false,
    confidence: 0,
    category: 'moderation_skipped_offline',
    reasoning,
    silentBypass: true,
    transientUnavailable,
  };
}

export const IMAGE_MODERATION_TIMEOUT_MS = 16000;
const REMOTE_IMAGE_FETCH_TIMEOUT_MS = 7000;
const LOCAL_METADATA_SCAN_MAX_BYTES = 64 * 1024;
const LOCAL_OCR_TIMEOUT_MS = 1200;

interface LocalExplicitRule {
  category: string;
  label: string;
  pattern: RegExp;
}

// High-precision explicit adult domains & unmistakable NSFW screenshot phrases.
// Carefully word-bounded so normal family photos, filenames, receipts, and Islamic text never trigger.
const LOCAL_EXPLICIT_SCREENSHOT_RULES: LocalExplicitRule[] = [
  {
    category: 'adult_website_screenshot',
    label: 'explicit adult website domain/brand',
    pattern:
      /(?:^|[\s/_.\-:@(])(pornhub|xvideos|xnxx|xhamster|redtube|youporn|tube8|spankbang|eporner|brazzers|bangbros|realitykings|naughtyamerica|blackedraw|onlyfans|fansly|chaturbate|stripchat|bongacams|livejasmin|myfreecams|cam4|camsoda|nhentai|hentaihaven|hanime|rule34|e-hentai|fapello|erome|javhd|javguru|missav|hqporner|ixxx|thumbzilla|tnaflix|motherless|xozilla|beeg\.com|ok\.xxx|porntrex|txxx|daftsex|fuq\.com|sexvid\.xxx|desipapa|fsiblog|masahub|antarvasna|bhabhixxx|indianpornvideos)(?:$|[\s/_.\-:)@])/i,
  },
  {
    category: 'adult_website_screenshot',
    label: 'explicit adult video/website title',
    pattern:
      /\b(free\s+porn|porn\s*videos?|porno(?:graphy)?|xxx\s*videos?|xxx\s*movies?|hardcore\s*(?:porn|sex|xxx)|nude\s*(?:pics?|photos?|videos?|leaks?)|send\s+nudes|live\s+sex\s*cams?|sex\s*tube|desi\s*(?:sex|porn|xxx|chudai|mms)|indian\s*(?:sex\s*video|porn|xxx)|bhabhi\s*(?:sex|porn|chudai|nude)|stepmom\s*(?:porn|sex|fucked)|milf\s*(?:porn|sex)|gangbang|blowjob|handjob|cumshot|creampie|deepthroat|anal\s*sex|threesome\s*porn|hentai\s*videos?|18\+\s*(?:porn|xxx|sex\s*video)|watch\s+free\s+xxx|adult\s+video\s+tube|nsfw\s+leaks?)\b/i,
  },
  {
    category: 'explicit_violation',
    label: 'explicit test moderation marker',
    pattern: /\[test-nsfw-photo\]/i,
  },
];

function matchExplicitTextRule(
  text: string
): { category: string; label: string } | null {
  if (!text || text.length < 3) return null;
  const normalized = text.replace(/[\u200B-\u200D\uFEFF]/g, '').slice(0, 8000);
  for (const rule of LOCAL_EXPLICIT_SCREENSHOT_RULES) {
    if (rule.pattern.test(normalized)) {
      return { category: rule.category, label: rule.label };
    }
  }
  return null;
}

async function extractReadableHeaderMetadata(blob: Blob): Promise<string> {
  try {
    const slice = blob.slice(0, Math.min(blob.size, LOCAL_METADATA_SCAN_MAX_BYTES));
    const buf = await slice.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 16) return '';

    const runs: string[] = [];
    let current = '';
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i];
      if (b >= 32 && b <= 126) {
        current += String.fromCharCode(b);
      } else {
        if (current.length >= 6) {
          runs.push(current);
          if (runs.length >= 160) break;
        }
        current = '';
      }
    }
    if (current.length >= 6) {
      runs.push(current);
    }
    return runs.join(' ');
  } catch {
    return '';
  }
}

interface BrowserTextDetectorInstance {
  detect: (
    source: ImageBitmap | HTMLImageElement | HTMLCanvasElement
  ) => Promise<Array<{ rawValue?: string }>>;
}

async function tryBrowserNativeOcr(blob: Blob): Promise<string> {
  if (typeof window === 'undefined' || typeof createImageBitmap !== 'function') {
    return '';
  }
  const DetectorCtor = (
    window as unknown as {
      TextDetector?: new () => BrowserTextDetectorInstance;
    }
  ).TextDetector;
  if (typeof DetectorCtor !== 'function') {
    return '';
  }

  let bitmap: ImageBitmap | null = null;
  try {
    const detector = new DetectorCtor();
    bitmap = await createImageBitmap(blob);
    const detected = await Promise.race([
      detector.detect(bitmap),
      new Promise<Array<{ rawValue?: string }>>((resolve) =>
        globalThis.setTimeout(() => resolve([]), LOCAL_OCR_TIMEOUT_MS)
      ),
    ]);
    if (!Array.isArray(detected) || detected.length === 0) return '';
    return detected
      .map((item) => (typeof item?.rawValue === 'string' ? item.rawValue.trim() : ''))
      .filter(Boolean)
      .join(' ');
  } catch {
    return '';
  } finally {
    try {
      bitmap?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Step A — Instant on-device pre-upload & post-upload check (<100ms typical).
 * Scans original filename, caption, raw PNG/JPEG header metadata chunks (e.g. screenshot source URL/title),
 * and native WebView TextDetector OCR when supported by the device. Zero network call, zero API key.
 */
export async function runFastLocalImageModerationCheck(params: {
  fileName?: string | null;
  caption?: string | null;
  rawBlob?: Blob | null;
  imageBlob?: Blob | null;
}): Promise<ImageModerationApiResult | null> {
  const fileNameHit = params.fileName
    ? matchExplicitTextRule(params.fileName)
    : null;
  if (fileNameHit) {
    return {
      safe: false,
      flagged: true,
      confidence: 0.96,
      category: fileNameHit.category,
      source: 'local_fast_guard',
      reasoning: `Blocked pre-upload: image filename matched ${fileNameHit.label}.`,
    };
  }

  const captionHit = params.caption
    ? matchExplicitTextRule(params.caption)
    : null;
  if (captionHit) {
    return {
      safe: false,
      flagged: true,
      confidence: 0.95,
      category: captionHit.category,
      source: 'local_fast_guard',
      reasoning: `Blocked pre-upload: photo caption matched ${captionHit.label}.`,
    };
  }

  const metaSource = params.rawBlob || params.imageBlob;
  if (metaSource instanceof Blob && metaSource.size > 0) {
    const headerText = await extractReadableHeaderMetadata(metaSource);
    const metaHit = matchExplicitTextRule(headerText);
    if (metaHit) {
      return {
        safe: false,
        flagged: true,
        confidence: 0.96,
        category: metaHit.category,
        source: 'local_fast_guard',
        reasoning: `Blocked pre-upload: screenshot metadata matched ${metaHit.label}.`,
      };
    }

    const ocrText = await tryBrowserNativeOcr(metaSource);
    const ocrHit = matchExplicitTextRule(ocrText);
    if (ocrHit) {
      return {
        safe: false,
        flagged: true,
        confidence: 0.94,
        category: ocrHit.category,
        source: 'local_fast_guard',
        reasoning: `Blocked via on-device screenshot OCR: detected ${ocrHit.label}.`,
      };
    }
  }

  return null;
}

async function blobOrUrlToCanvasBitmap(params: {
  imageBlob?: Blob;
  imageBase64?: string;
  imageUrl?: string;
}): Promise<Blob | null> {
  if (params.imageBlob instanceof Blob) {
    return params.imageBlob;
  }
  const source = params.imageBase64 || params.imageUrl;
  if (!source || typeof fetch !== 'function') return null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const timeout = createTimeoutSignal(REMOTE_IMAGE_FETCH_TIMEOUT_MS);
    try {
      const resp = await fetch(source, {
        mode: source.startsWith('http') ? 'cors' : undefined,
        signal: timeout.signal,
      });
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob.size > 0) return blob;
      }
      if (attempt === 0 && source.startsWith('http') && (resp.status === 404 || resp.status >= 500)) {
        await sleepMs(400);
        continue;
      }
      return null;
    } catch {
      if (attempt === 0 && source.startsWith('http')) {
        await sleepMs(400);
        continue;
      }
      return null;
    } finally {
      timeout.cleanup();
    }
  }
  return null;
}

async function createModerationThumbnailDataUrl(
  params: {
    imageBlob?: Blob;
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
  },
  maxDimension = 640,
  quality = 0.76
): Promise<{
  imageBase64?: string;
  imageUrl?: string;
  mimeType?: string;
}> {
  // Fast-path: already-prepared lightweight JPEG thumbnail generated at pick/send time
  if (
    params.imageBase64 &&
    params.imageBase64.startsWith('data:image/jpeg;base64,') &&
    params.imageBase64.length <= 360_000
  ) {
    return {
      imageBase64: params.imageBase64,
      mimeType: 'image/jpeg',
    };
  }

  if (typeof document === 'undefined') {
    return {
      imageBase64: params.imageBase64,
      imageUrl: params.imageUrl,
      mimeType: params.mimeType,
    };
  }

  // Zero-network local Blob path (< 50ms via URL.createObjectURL -> <canvas>)
  if (params.imageBlob instanceof Blob) {
    const localThumb = await createLocalModerationThumbnail(
      params.imageBlob,
      maxDimension,
      quality
    );
    if (localThumb) {
      return {
        imageBase64: localThumb,
        mimeType: 'image/jpeg',
      };
    }
  }

  try {
    const sourceBlob = await blobOrUrlToCanvasBitmap(params);
    if (!sourceBlob) {
      return {
        imageBase64: params.imageBase64,
        imageUrl: params.imageUrl,
        mimeType: params.mimeType,
      };
    }

    const remoteThumb = await createLocalModerationThumbnail(
      sourceBlob,
      maxDimension,
      quality
    );
    if (remoteThumb) {
      return {
        imageBase64: remoteThumb,
        mimeType: 'image/jpeg',
      };
    }
  } catch {
    // Graceful fallback to original payload
  }

  return {
    imageBase64: params.imageBase64,
    imageUrl: params.imageUrl,
    mimeType: params.mimeType,
  };
}

async function getModerationAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function normalizeServerModerationResponse(
  data: Partial<ImageModerationApiResult>
): ImageModerationApiResult {
  const blockedBySafety = Boolean(data.blockedBySafetyFilter);
  const quotaSkipped =
    Boolean(data.quotaSkipped) || data.category === 'quota_skipped';
  const extractedText =
    typeof data.extractedText === 'string'
      ? data.extractedText.trim().slice(0, 2000)
      : '';
  const ocrHit = extractedText ? matchExplicitOcrRule(extractedText) : null;

  const rawConfidence = Number(data.confidence ?? (blockedBySafety ? 0.99 : 0));
  const baseConfidence = Number.isFinite(rawConfidence)
    ? Math.max(blockedBySafety ? 0.99 : 0, Math.min(1, rawConfidence))
    : blockedBySafety
      ? 0.99
      : 0;
  const flagged =
    blockedBySafety ||
    Boolean(ocrHit) ||
    (Boolean(data.flagged) && baseConfidence >= EXPLICIT_IMAGE_CONFIDENCE_THRESHOLD);
  const confidence = ocrHit ? Math.max(baseConfidence, 0.96) : baseConfidence;
  const verifiedSafe =
    !flagged &&
    !quotaSkipped &&
    data.verifiedSafe !== false &&
    data.safe !== false;

  return {
    safe: !flagged,
    verifiedSafe,
    flagged,
    confidence,
    category: ocrHit
      ? ocrHit.category
      : data.category ||
        (blockedBySafety
          ? 'safety_filter_blocked'
          : flagged
            ? 'explicit_violation'
            : quotaSkipped
              ? 'quota_skipped'
              : 'safe'),
    extractedText: extractedText || undefined,
    blockedBySafetyFilter: blockedBySafety,
    quotaSkipped,
    transientUnavailable: quotaSkipped || (!flagged && !verifiedSafe),
    reasoning: ocrHit
      ? `Screenshot OCR detected ${ocrHit.label}.`
      : data.reasoning || '',
  };
}

function matchExplicitOcrRule(
  text: string
): { category: string; label: string } | null {
  return matchExplicitTextRule(text);
}

async function invokeAiAssistantImageModeration(
  payload: {
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
    allowContextNotes: string[];
    violationContextNotes: string[];
  },
  timeoutMs: number
): Promise<
  | { ok: true; result: ImageModerationApiResult }
  | { ok: false; notSupported: boolean; error: string }
> {
  const authHeaders = await getModerationAuthHeaders();
  if (!authHeaders.Authorization) {
    return {
      ok: false,
      notSupported: false,
      error: 'No active user session for moderation.',
    };
  }

  const requestBody = {
    action: 'moderate_image' as const,
    imageBase64: payload.imageBase64,
    imageUrl: payload.imageBase64 ? undefined : payload.imageUrl,
    mimeType: payload.mimeType,
    allowContextNotes: payload.allowContextNotes,
    violationContextNotes: payload.violationContextNotes,
  };

  let invokeErrorMsg = '';
  try {
    const invokePromise = supabase.functions.invoke('ai-assistant', {
      body: requestBody,
      headers: authHeaders,
    });
    const raced = await Promise.race([
      invokePromise,
      new Promise<{ data: null; error: { message: string; status?: number } }>(
        (resolve) =>
          globalThis.setTimeout(
            () =>
              resolve({
                data: null,
                error: { message: 'ai-assistant moderation timed out.' },
              }),
            timeoutMs
          )
      ),
    ]);

    const data = raced.data as
      | (Partial<ImageModerationApiResult> & { error?: string; reply?: string })
      | null;
    if (
      !raced.error &&
      data &&
      typeof data === 'object' &&
      (typeof data.flagged === 'boolean' || typeof data.safe === 'boolean')
    ) {
      return {
        ok: true,
        result: {
          ...normalizeServerModerationResponse(data),
          source: 'supabase_edge_function',
        },
      };
    }

    if (raced.error) {
      invokeErrorMsg = String(
        (raced.error as { message?: string }).message ||
          'ai-assistant invoke failed.'
      );
    } else if (data?.error) {
      invokeErrorMsg = data.error;
      if (/message is required/i.test(data.error)) {
        return { ok: false, notSupported: true, error: data.error };
      }
    }
  } catch (err) {
    invokeErrorMsg =
      err instanceof Error ? err.message : 'ai-assistant invoke failed.';
  }

  // Direct fetch fallback for native Capacitor Android APK WebView reliability
  const directUrl = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/ai-assistant`;
  const timeout = createTimeoutSignal(timeoutMs);
  try {
    const resp = await fetch(directUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        ...authHeaders,
      },
      body: JSON.stringify(requestBody),
      signal: timeout.signal,
    });
    const data = (await resp.json().catch(() => null)) as
      | (Partial<ImageModerationApiResult> & { error?: string })
      | null;
    if (
      resp.ok &&
      data &&
      typeof data === 'object' &&
      (typeof data.flagged === 'boolean' || typeof data.safe === 'boolean')
    ) {
      return {
        ok: true,
        result: {
          ...normalizeServerModerationResponse(data),
          source: 'supabase_edge_function',
        },
      };
    }
    const errMsg =
      data?.error || invokeErrorMsg || `ai-assistant HTTP ${resp.status}`;
    const notSupported =
      resp.status === 400 && /message is required/i.test(errMsg);
    return { ok: false, notSupported, error: errMsg };
  } catch (err) {
    return {
      ok: false,
      notSupported: false,
      error:
        err instanceof Error
          ? err.message
          : invokeErrorMsg || 'ai-assistant direct fetch failed.',
    };
  } finally {
    timeout.cleanup();
  }
}

async function invokeSupabaseEdgeImageModeration(
  payload: {
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
    allowContextNotes: string[];
    violationContextNotes: string[];
  },
  timeoutMs: number
): Promise<
  | { ok: true; result: ImageModerationApiResult }
  | { ok: false; notDeployed: boolean; error: string }
> {
  if (Date.now() < edgeFunctionUnavailableUntilMs) {
    return {
      ok: false,
      notDeployed: true,
      error: 'Supabase Edge Function moderate-image is in cooldown (not deployed).',
    };
  }

  try {
    const authHeaders = await getModerationAuthHeaders();
    if (!authHeaders.Authorization) {
      return {
        ok: false,
        notDeployed: false,
        error: 'No active user session for moderation.',
      };
    }

    const invokePromise = supabase.functions.invoke('moderate-image', {
      body: {
        imageBase64: payload.imageBase64,
        imageUrl: payload.imageBase64 ? undefined : payload.imageUrl,
        mimeType: payload.mimeType,
        allowContextNotes: payload.allowContextNotes,
        violationContextNotes: payload.violationContextNotes,
      },
      headers: authHeaders,
    });

    const raced = await Promise.race([
      invokePromise,
      new Promise<{ data: null; error: { message: string; status?: number } }>(
        (resolve) =>
          globalThis.setTimeout(
            () =>
              resolve({
                data: null,
                error: { message: 'Supabase Edge Function timed out.' },
              }),
            timeoutMs
          )
      ),
    ]);

    if (raced.error) {
      const errObj = raced.error as {
        message?: string;
        status?: number;
        context?: { status?: number };
      };
      const status = errObj.status ?? errObj.context?.status;
      const msg = String(errObj.message || 'Edge Function invocation failed.');
      const notDeployed =
        status === 404 ||
        /not found|404|Requested function was not found/i.test(msg);
      if (notDeployed) {
        edgeFunctionUnavailableUntilMs =
          Date.now() + EDGE_FN_NOT_FOUND_COOLDOWN_MS;
      }
      return { ok: false, notDeployed, error: msg };
    }

    const data = raced.data as
      | (Partial<ImageModerationApiResult> & { error?: string })
      | null;
    if (
      data &&
      typeof data === 'object' &&
      (typeof data.flagged === 'boolean' || typeof data.safe === 'boolean')
    ) {
      return {
        ok: true,
        result: {
          ...normalizeServerModerationResponse(data),
          source: 'supabase_edge_function',
        },
      };
    }

    return {
      ok: false,
      notDeployed: false,
      error: data?.error || 'Invalid moderation Edge Function response.',
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Edge Function request failed.';
    return { ok: false, notDeployed: false, error: msg };
  }
}

function buildModerationDedupKey(params: {
  imageUrl?: string;
  imageBase64?: string;
  fileName?: string | null;
  caption?: string | null;
}): string | null {
  const cleanUrl = (params.imageUrl || '').trim();
  if (cleanUrl) {
    return `url:${cleanUrl.split('?')[0]}`;
  }
  const b64 = (params.imageBase64 || '').trim();
  if (b64.length >= 64) {
    return `b64:${b64.length}:${b64.slice(0, 48)}:${b64.slice(-24)}`;
  }
  return null;
}

function isRetryableModerationOutcome(res: ImageModerationApiResult): boolean {
  if (res.flagged) return false;
  if (res.verifiedSafe === true && res.safe === true && !res.error && !res.quotaSkipped && !res.silentBypass) {
    return false;
  }
  return Boolean(
    res.quotaSkipped ||
      res.silentBypass ||
      res.transientUnavailable ||
      res.error ||
      res.category === 'quota_skipped' ||
      res.category === 'moderation_skipped_offline' ||
      res.category === 'error' ||
      res.verifiedSafe === false
  );
}

async function executeSingleModerationAttempt(params: {
  compressedPayload: {
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
  };
  allowContextNotes: string[];
  violationContextNotes: string[];
  attemptTimeoutMs: number;
}): Promise<ImageModerationApiResult> {
  const authHeaders = await getModerationAuthHeaders();
  const { compressedPayload, allowContextNotes, violationContextNotes, attemptTimeoutMs } =
    params;
  const moderationApiUrl = buildModerationApiUrl('/api/moderate-image');
  let backendErrorReason = '';
  let backendUnreachable = !moderationApiUrl;

  // Layer 2: Hosted Express backend /api/moderate-image (server-side Gemini Vision)
  if (moderationApiUrl) {
    const timeout = createTimeoutSignal(attemptTimeoutMs);
    try {
      const resp = await fetch(moderationApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          imageBase64: compressedPayload.imageBase64,
          imageUrl: compressedPayload.imageBase64
            ? undefined
            : compressedPayload.imageUrl,
          mimeType: compressedPayload.mimeType,
          allowContextNotes,
          violationContextNotes,
        }),
        signal: timeout.signal,
      });

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      const rawBody = await resp.text().catch(() => '');
      const trimmedBody = rawBody.trimStart();
      const looksLikeHtml =
        trimmedBody.startsWith('<') ||
        contentType.includes('text/html') ||
        !contentType.includes('application/json');

      if (looksLikeHtml) {
        backendUnreachable = true;
        backendErrorReason = 'Backend moderation endpoint returned HTML.';
      } else {
        let parsed: (Partial<ImageModerationApiResult> & { error?: string }) | null =
          null;
        try {
          parsed = rawBody
            ? (JSON.parse(rawBody) as Partial<ImageModerationApiResult> & {
                error?: string;
              })
            : null;
        } catch {
          backendUnreachable = true;
          backendErrorReason = 'Invalid JSON from backend moderation endpoint.';
        }

        if (resp.ok && parsed && typeof parsed === 'object') {
          if (
            typeof parsed.flagged === 'boolean' ||
            typeof parsed.safe === 'boolean'
          ) {
            return {
              ...normalizeServerModerationResponse(parsed),
              source: 'backend_api',
            };
          }
          backendErrorReason =
            parsed.error || 'Invalid moderation JSON response.';
        } else if (!resp.ok) {
          backendErrorReason =
            parsed?.error || `Moderation check HTTP ${resp.status}`;
          if (resp.status === 404 || resp.status >= 500) {
            backendUnreachable = true;
          }
        }
      }
    } catch (err) {
      backendUnreachable = true;
      backendErrorReason =
        err instanceof Error ? err.message : 'Backend moderation unreachable.';
    } finally {
      timeout.cleanup();
    }
  }

  // Layer 3: Deployed Supabase Edge Function "ai-assistant" (action: 'moderate_image')
  // Primary cloud route on native Android APK (automatically deployed by workflow) with direct fetch fallback.
  const assistantOutcome = await invokeAiAssistantImageModeration(
    {
      imageBase64: compressedPayload.imageBase64,
      imageUrl: compressedPayload.imageUrl,
      mimeType: compressedPayload.mimeType,
      allowContextNotes,
      violationContextNotes,
    },
    attemptTimeoutMs
  );
  if (assistantOutcome.ok) {
    return assistantOutcome.result;
  }

  // Layer 4: Secondary Supabase Edge Function fallback ("moderate-image") if deployed separately
  const edgeOutcome = await invokeSupabaseEdgeImageModeration(
    {
      imageBase64: compressedPayload.imageBase64,
      imageUrl: compressedPayload.imageUrl,
      mimeType: compressedPayload.mimeType,
      allowContextNotes,
      violationContextNotes,
    },
    attemptTimeoutMs
  );
  if (edgeOutcome.ok) {
    return edgeOutcome.result;
  }

  const combinedReason =
    backendErrorReason && !backendUnreachable
      ? backendErrorReason
      : assistantOutcome.error ||
        edgeOutcome.error ||
        backendErrorReason ||
        'Moderation service unavailable.';

  if (
    isNativeCapacitorPlatform() &&
    (backendUnreachable || edgeOutcome.notDeployed)
  ) {
    return makeSilentBypassModerationResult(true, combinedReason);
  }

  // Fail-open: keep normal family photos visible if AI scan times out or hits network/quota error
  return {
    safe: true,
    verifiedSafe: false,
    flagged: false,
    confidence: 0,
    category: 'error',
    transientUnavailable: true,
    reasoning: combinedReason,
    error: combinedReason,
  };
}

export async function evaluateImageModerationViaApi(
  params: {
    imageBlob?: Blob;
    rawBlob?: Blob;
    fileName?: string | null;
    caption?: string | null;
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
    allowContextNotes?: string[];
    violationContextNotes?: string[];
    skipLocalCheck?: boolean;
  },
  options?: {
    timeoutMs?: number;
    retryDelaysMs?: readonly number[];
    disableRetryQueue?: boolean;
  }
): Promise<ImageModerationApiResult> {
  // Share concurrent in-flight scan promises for the exact same image to avoid
  // duplicate Gemini API hits (and self-inflicted 429 rate limits), always clearing on finish.
  const dedupKey = buildModerationDedupKey(params);
  if (dedupKey) {
    const existingFlight = inFlightModerationScans.get(dedupKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runPipeline = async (): Promise<ImageModerationApiResult> => {
    // Layer 1: Instant on-device check (filename, caption, PNG/JPEG screenshot metadata, native OCR)
    if (!params.skipLocalCheck) {
      const localHit = await runFastLocalImageModerationCheck({
        fileName: params.fileName,
        caption: params.caption,
        rawBlob: params.rawBlob,
        imageBlob: params.imageBlob,
      });
      if (localHit?.flagged) {
        capturePendingFlaggedEvidence({
          sourceDataUrl: params.imageBase64,
          sourceBlob: params.imageBlob || params.rawBlob,
          caption: params.caption,
          imageUrl: params.imageUrl,
        });
        if (dedupKey) completePersistentModerationJob(dedupKey);
        return localHit;
      }
    }

    const [allowContextNotes, violationContextNotes, initialCompressed] =
      await Promise.all([
        params.allowContextNotes
          ? Promise.resolve(params.allowContextNotes)
          : loadAllowContextNotesAndSafeIds()
              .then((loaded) => loaded.allowContextNotes)
              .catch(() => [] as string[]),
        params.violationContextNotes
          ? Promise.resolve(params.violationContextNotes)
          : loadViolationTrainingNotes().catch(() => readLocalViolationNotes()),
        createModerationThumbnailDataUrl(params),
      ]);

    let compressedPayload = initialCompressed;
    const requestedTimeout = options?.timeoutMs ?? IMAGE_MODERATION_TIMEOUT_MS;
    const retryDelays = options?.disableRetryQueue
      ? []
      : (options?.retryDelaysMs ?? MODERATION_RETRY_DELAYS_MS);
    const jobKey = dedupKey || `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    let lastResult: ImageModerationApiResult = makeSilentBypassModerationResult(
      true,
      'Moderation scan pending.'
    );

    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      if (attempt > 0) {
        const delayMs = retryDelays[attempt - 1] ?? 6000;
        upsertPersistentModerationJob({
          key: jobKey,
          imageUrl: params.imageUrl,
          caption: params.caption ?? undefined,
          attempts: attempt,
          lastError: lastResult.error || lastResult.reasoning,
        });
        await sleepMs(delayMs);

        // If first attempt lacked inline base64 due to post-call/upload fetch race, retry creating thumbnail
        if (!compressedPayload.imageBase64 && (params.imageBlob || params.imageUrl)) {
          compressedPayload = await createModerationThumbnailDataUrl(params);
        }
      }

      // First attempt uses snappy timeout; retries allow extra headroom for Edge Function cold starts
      const attemptTimeoutMs =
        attempt === 0
          ? Math.max(Math.min(requestedTimeout, 12_000), 9_500)
          : Math.min(Math.max(requestedTimeout, 14_000), 18_000);

      lastResult = await executeSingleModerationAttempt({
        compressedPayload,
        allowContextNotes,
        violationContextNotes,
        attemptTimeoutMs,
      });

      if (lastResult.flagged) {
        capturePendingFlaggedEvidence({
          sourceDataUrl: compressedPayload.imageBase64 || params.imageBase64,
          sourceBlob: params.imageBlob || params.rawBlob,
          caption: params.caption,
          imageUrl: params.imageUrl,
        });
        completePersistentModerationJob(jobKey);
        return lastResult;
      }

      if (!isRetryableModerationOutcome(lastResult)) {
        completePersistentModerationJob(jobKey);
        return lastResult;
      }
    }

    // All inline retries (3s -> 6s -> 12s -> 20s) exhausted (e.g., extended offline / quota window).
    // Keep job in persistent queue for later recovery and fail-open so normal photos stay visible.
    if (!options?.disableRetryQueue) {
      upsertPersistentModerationJob({
        key: jobKey,
        imageUrl: params.imageUrl,
        caption: params.caption ?? undefined,
        attempts: retryDelays.length + 1,
        lastError: lastResult.error || lastResult.reasoning,
      });
    }
    return lastResult;
  };

  const promise = runPipeline().finally(() => {
    if (dedupKey && inFlightModerationScans.get(dedupKey) === promise) {
      inFlightModerationScans.delete(dedupKey);
    }
  });

  if (dedupKey) {
    inFlightModerationScans.set(dedupKey, promise);
  }
  return promise;
}

export interface StrikeEscalationOutcome {
  strikeNumber: number;
  isBlocked: boolean;
  banUntil: string | null;
  isPermanentlyBlocked: boolean;
  actionType: ModerationActionType;
  banStatusSnapshot: string;
  blockReason: string | null;
}

export function computeStrikeEscalation(
  strikeNumber: number
): StrikeEscalationOutcome {
  if (strikeNumber >= 5) {
    return {
      strikeNumber,
      isBlocked: true,
      banUntil: null,
      isPermanentlyBlocked: true,
      actionType: 'auto_permanent_block',
      banStatusSnapshot: 'Permanently Blocked (5/5)',
      blockReason: `Automatic Permanent Block (Violation #${strikeNumber} of 5: Explicit modesty rule violation)`,
    };
  }

  if (strikeNumber === 4) {
    const banUntil = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    ).toISOString();
    return {
      strikeNumber,
      isBlocked: true,
      banUntil,
      isPermanentlyBlocked: false,
      actionType: 'auto_temp_ban_7d',
      banStatusSnapshot: '1-Week Temporary Ban (4/5)',
      blockReason:
        'Automatic 1-Week (7-Day) Ban (Violation #4 of 5: Explicit modesty rule violation)',
    };
  }

  if (strikeNumber === 3) {
    const banUntil = new Date(
      Date.now() + 24 * 60 * 60 * 1000
    ).toISOString();
    return {
      strikeNumber,
      isBlocked: true,
      banUntil,
      isPermanentlyBlocked: false,
      actionType: 'auto_temp_ban_24h',
      banStatusSnapshot: '24-Hour Temporary Ban (3/5)',
      blockReason:
        'Automatic 24-Hour Ban (Violation #3 of 5: Explicit modesty rule violation)',
    };
  }

  return {
    strikeNumber,
    isBlocked: false,
    banUntil: null,
    isPermanentlyBlocked: false,
    actionType: 'auto_deleted_strike',
    banStatusSnapshot: `Warning Issued (${strikeNumber}/5)`,
    blockReason: null,
  };
}

export function formatStrikeWarningMessage(strikeNumber: number): string {
  return `⚠️ Warning: You sent content against Family Deen Chat rules (Violation #${strikeNumber} of 5). At 3 violations you will be banned for 24 hours, at 4 for 1 week, and at 5 permanently.`;
}

export function formatBanCooldownRemaining(
  banUntil: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!banUntil) return null;
  const diffMs = new Date(banUntil).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${mins}m ${secs}s`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}m ${secs}s`;
  }
  return `${mins}m ${secs}s`;
}
