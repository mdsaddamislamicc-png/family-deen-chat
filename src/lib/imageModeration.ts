import { supabase, type ModerationActionType } from './supabase';
import { createLocalModerationThumbnail } from './mediaOptimization';
import { isNativeCapacitorPlatform } from './capacitorBridge';

export const EXPLICIT_IMAGE_CONFIDENCE_THRESHOLD = 0.90;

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

export const DEFAULT_SAFE_FEEDBACK_NOTE =
  'This photo is safe and normal for everyday family chat';

export const MODERATION_REMOVED_MESSAGE = '🚫 Removed by Family Safety AI';
export const LEGACY_REDACTED_MODERATION_MESSAGE =
  '⚠️ This photo violated Family Deen Chat modesty rules and was automatically deleted.';
export const REDACTED_MODERATION_MESSAGE = MODERATION_REMOVED_MESSAGE;

const LOCAL_FEEDBACK_KEY = 'fdc_moderation_feedback_v1';
const CHECKED_PHOTOS_PREFIX = 'fdc_checked_photo_ids_';
const LOG_META_KEY = 'fdc_moderation_log_meta_v1';
const REVIEWED_SAFE_LOGS_KEY = 'fdc_reviewed_safe_logs_v1';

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
    content === LEGACY_REDACTED_MODERATION_MESSAGE
  );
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
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : []
    );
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

export async function loadAllowContextNotesAndSafeIds(): Promise<{
  allowContextNotes: string[];
  safeMessageIds: Set<string>;
}> {
  const local = readLocalFeedbackStore();
  const noteSet = new Set<string>(local.feedbackNotes);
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
          if (typeof n === 'string' && n.trim()) noteSet.add(n.trim());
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
      .limit(20);
    const raced = await Promise.race([
      sbQuery,
      new Promise<{ data: null }>((resolve) =>
        globalThis.setTimeout(() => resolve({ data: null }), 1800)
      ),
    ]);
    const data = raced?.data;
    if (Array.isArray(data)) {
      for (const row of data as Array<{
        feedback_note?: string | null;
        message_id?: string | null;
      }>) {
        if (row.feedback_note?.trim()) noteSet.add(row.feedback_note.trim());
        if (row.message_id?.trim()) idSet.add(row.message_id.trim());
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
  flagged: boolean;
  confidence: number;
  category: string;
  reasoning: string;
  blockedBySafetyFilter?: boolean;
  quotaSkipped?: boolean;
  silentBypass?: boolean;
  error?: string;
}

function makeSilentBypassModerationResult(): ImageModerationApiResult {
  return {
    safe: true,
    flagged: false,
    confidence: 0,
    category: 'moderation_skipped_offline',
    reasoning: '',
    silentBypass: true,
  };
}

export const IMAGE_MODERATION_TIMEOUT_MS = 45000;
const REMOTE_IMAGE_FETCH_TIMEOUT_MS = 10000;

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

  const timeout = createTimeoutSignal(REMOTE_IMAGE_FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(source, {
      mode: source.startsWith('http') ? 'cors' : undefined,
      signal: timeout.signal,
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  } finally {
    timeout.cleanup();
  }
}

async function createModerationThumbnailDataUrl(
  params: {
    imageBlob?: Blob;
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
  },
  maxDimension = 512,
  quality = 0.72
): Promise<{
  imageBase64?: string;
  imageUrl?: string;
  mimeType?: string;
}> {
  // Fast-path: already-prepared lightweight <= 512px JPEG thumbnail generated at pick/send time
  if (
    params.imageBase64 &&
    params.imageBase64.startsWith('data:image/jpeg;base64,') &&
    params.imageBase64.length <= 200_000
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
  const rawConfidence = Number(data.confidence ?? (blockedBySafety ? 0.99 : 0));
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(blockedBySafety ? 0.99 : 0, Math.min(1, rawConfidence))
    : blockedBySafety
      ? 0.99
      : 0;
  const flagged =
    blockedBySafety ||
    (Boolean(data.flagged) && confidence >= EXPLICIT_IMAGE_CONFIDENCE_THRESHOLD);

  return {
    safe: !flagged,
    flagged,
    confidence,
    category:
      data.category ||
      (blockedBySafety
        ? 'safety_filter_blocked'
        : flagged
          ? 'explicit_violation'
          : 'safe'),
    blockedBySafetyFilter: blockedBySafety,
    quotaSkipped,
    reasoning: data.reasoning || '',
  };
}

export async function evaluateImageModerationViaApi(
  params: {
    imageBlob?: Blob;
    imageBase64?: string;
    imageUrl?: string;
    mimeType?: string;
    allowContextNotes?: string[];
  },
  options?: {
    timeoutMs?: number;
  }
): Promise<ImageModerationApiResult> {
  const moderationApiUrl = buildModerationApiUrl('/api/moderate-image');
  if (!moderationApiUrl) {
    return makeSilentBypassModerationResult();
  }

  const [allowContextNotes, compressedPayload, authHeaders] = await Promise.all([
    params.allowContextNotes
      ? Promise.resolve(params.allowContextNotes)
      : loadAllowContextNotesAndSafeIds()
          .then((loaded) => loaded.allowContextNotes)
          .catch(() => [] as string[]),
    createModerationThumbnailDataUrl(params),
    getModerationAuthHeaders(),
  ]);

  const requestedTimeout = options?.timeoutMs ?? IMAGE_MODERATION_TIMEOUT_MS;
  const timeout = createTimeoutSignal(requestedTimeout);
  let errorReason = 'Moderation API unavailable.';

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
      return makeSilentBypassModerationResult();
    }

    let parsed: (Partial<ImageModerationApiResult> & { error?: string }) | null =
      null;
    try {
      parsed = rawBody
        ? (JSON.parse(rawBody) as Partial<ImageModerationApiResult> & {
            error?: string;
          })
        : null;
    } catch {
      return makeSilentBypassModerationResult();
    }

    if (resp.ok) {
      if (
        parsed &&
        typeof parsed === 'object' &&
        (typeof parsed.flagged === 'boolean' || typeof parsed.safe === 'boolean')
      ) {
        return normalizeServerModerationResponse(parsed);
      }
      errorReason = parsed?.error || 'Invalid moderation JSON response.';
    } else {
      const parsedError = parsed?.error || '';
      errorReason = parsedError || `Moderation check HTTP ${resp.status}`;
    }
  } catch (err) {
    if (isNativeCapacitorPlatform()) {
      return makeSilentBypassModerationResult();
    }
    errorReason =
      err instanceof Error ? err.message : 'Moderation check timed out.';
  } finally {
    timeout.cleanup();
  }

  return {
    safe: true,
    flagged: false,
    confidence: 0,
    category: 'error',
    reasoning: errorReason,
    error: errorReason,
  };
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
