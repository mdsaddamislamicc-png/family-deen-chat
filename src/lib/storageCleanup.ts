import { supabase } from './supabase';

const AUTO_CLEAN_CHAT_MEDIA_KEY = 'saddam_family_auto_clean_chat_media_30d';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 72 * 60 * 60 * 1000;

export function getAutoCleanOldChatMediaEnabled(): boolean {
  try {
    const val = window.localStorage.getItem(AUTO_CLEAN_CHAT_MEDIA_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setAutoCleanOldChatMediaEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(
      AUTO_CLEAN_CHAT_MEDIA_KEY,
      enabled ? 'true' : 'false'
    );
  } catch {
    // Ignore storage errors
  }
}

export function extractStoragePathFromUrl(
  url: string | null | undefined,
  bucketName: string
): string | null {
  if (!url || url.startsWith('data:')) return null;
  try {
    const marker = `/storage/v1/object/public/${bucketName}/`;
    const idx = url.indexOf(marker);
    if (idx !== -1) {
      return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
    }
    const authMarker = `/storage/v1/object/authenticated/${bucketName}/`;
    const authIdx = url.indexOf(authMarker);
    if (authIdx !== -1) {
      return decodeURIComponent(
        url.slice(authIdx + authMarker.length).split('?')[0]
      );
    }
    return null;
  } catch {
    return null;
  }
}

function isObjectOlderThan(
  item: { name: string; created_at?: string | null; updated_at?: string | null },
  cutoffMs: number
): boolean {
  const timestampStr = item.created_at || item.updated_at;
  if (timestampStr) {
    const parsed = new Date(timestampStr).getTime();
    if (!Number.isNaN(parsed) && parsed < cutoffMs) {
      return true;
    }
  }

  // Fallback: check leading Unix ms timestamp in filenames like `${Date.now()}_verify.webm`
  const match = item.name.match(/^(\d{13})[-_]/);
  if (match) {
    const fileTs = Number(match[1]);
    if (!Number.isNaN(fileTs) && fileTs < cutoffMs) {
      return true;
    }
  }

  return false;
}

function isProtectedSosStoragePath(path: string): boolean {
  if (!path) return false;
  const lower = path.toLowerCase();
  if (
    lower.includes('/sos/') ||
    lower.startsWith('sos/') ||
    lower.includes('/sos-evidence/')
  ) {
    return true;
  }
  const fileName = lower.split('/').pop() || lower;
  return fileName.startsWith('sos-photo-') || fileName.startsWith('sos-voice-');
}

function isChatVideoStorageEntry(pathOrUrl: string): boolean {
  if (!pathOrUrl) return false;
  const lower = pathOrUrl.toLowerCase();
  if (
    isProtectedSosStoragePath(lower) ||
    isBroadcastMediaStorageEntry(lower) ||
    lower.includes('/voice-') ||
    lower.startsWith('voice-') ||
    lower.includes('/doc-') ||
    lower.startsWith('doc-')
  ) {
    return false;
  }
  const fileName = lower.split('/').pop()?.split('?')[0] || lower;
  if (fileName.startsWith('video-')) return true;
  return /\.(mp4|mov|m4v|3gp)(\?|$)/i.test(lower);
}

function isBroadcastMediaStorageEntry(pathOrUrl: string): boolean {
  if (!pathOrUrl) return false;
  const lower = pathOrUrl.toLowerCase();
  if (isProtectedSosStoragePath(lower)) return false;
  const fileName = lower.split('/').pop()?.split('?')[0] || lower;
  return (
    fileName.startsWith('broadcast-photo-') ||
    fileName.startsWith('voice-broadcast-') ||
    fileName.startsWith('video-broadcast-')
  );
}

interface ExpiredBucketObject {
  path: string;
  sizeBytes: number;
}

function getBucketItemSizeBytes(item: unknown): number {
  const metaSize = (item as { metadata?: { size?: unknown } | null })?.metadata
    ?.size;
  const parsed = Number(metaSize);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function listAllBucketFolderEntries(
  bucketName: string,
  folderPath: string
) {
  const PAGE_SIZE = 200;
  const MAX_PAGES = 50;
  const allEntries: Array<{
    id: string | null;
    name: string;
    created_at?: string | null;
    updated_at?: string | null;
    metadata?: unknown;
  }> = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = page * PAGE_SIZE;
    const { data, error } = await supabase.storage
      .from(bucketName)
      .list(folderPath, { limit: PAGE_SIZE, offset });
    if (error || !Array.isArray(data) || data.length === 0) break;
    allEntries.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  return allEntries;
}

async function listExpiredBucketFiles(
  bucketName: string,
  cutoffMs: number,
  options?: { protectSosSubfolders?: boolean }
): Promise<ExpiredBucketObject[]> {
  const expiredEntries: ExpiredBucketObject[] = [];
  const protectSos = options?.protectSosSubfolders ?? false;

  try {
    const folderQueue: string[] = [''];
    const visitedFolders = new Set<string>();

    while (folderQueue.length > 0) {
      const currentFolder = folderQueue.shift() ?? '';
      if (visitedFolders.has(currentFolder)) continue;
      visitedFolders.add(currentFolder);

      const entries = await listAllBucketFolderEntries(bucketName, currentFolder);
      for (const entry of entries) {
        if (!entry.name) continue;
        const fullPath = currentFolder
          ? `${currentFolder}/${entry.name}`
          : entry.name;
        const isFolder = entry.id === null;

        if (isFolder) {
          if (protectSos && entry.name.toLowerCase() === 'sos') continue;
          folderQueue.push(fullPath);
          continue;
        }

        if (protectSos && isProtectedSosStoragePath(fullPath)) continue;
        if (isObjectOlderThan(entry, cutoffMs)) {
          expiredEntries.push({
            path: fullPath,
            sizeBytes: getBucketItemSizeBytes(entry),
          });
        }
      }
    }
  } catch {
    // Non-fatal if bucket does not exist yet
  }

  return expiredEntries;
}

async function mapBucketObjectSizesForPaths(
  bucketName: string,
  paths: string[]
): Promise<Map<string, number>> {
  const sizeMap = new Map<string, number>();
  const uniqueFolders = Array.from(
    new Set(
      paths
        .filter(Boolean)
        .map((p) => {
          const idx = p.lastIndexOf('/');
          return idx >= 0 ? p.slice(0, idx) : '';
        })
    )
  ).slice(0, 40);

  for (const folder of uniqueFolders) {
    try {
      const { data: entries } = await supabase.storage
        .from(bucketName)
        .list(folder, { limit: 200 });
      if (!entries) continue;
      for (const entry of entries) {
        if (!entry.name || entry.id === null) continue;
        const fullPath = folder ? `${folder}/${entry.name}` : entry.name;
        sizeMap.set(fullPath, getBucketItemSizeBytes(entry));
      }
    } catch {
      // Non-fatal
    }
  }
  return sizeMap;
}

async function removeStoragePathsInChunks(
  bucketName: string,
  paths: string[],
  sizeByPath?: Map<string, number>
): Promise<{ removed: number; freedBytes: number; error: string | null }> {
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  if (uniquePaths.length === 0) return { removed: 0, freedBytes: 0, error: null };

  const resolvedSizes =
    sizeByPath && sizeByPath.size > 0
      ? sizeByPath
      : await mapBucketObjectSizesForPaths(bucketName, uniquePaths);

  let removed = 0;
  let freedBytes = 0;
  let lastError: string | null = null;

  for (let i = 0; i < uniquePaths.length; i += 50) {
    const batch = uniquePaths.slice(i, i + 50);
    const { data, error } = await supabase.storage
      .from(bucketName)
      .remove(batch);
    if (error) {
      lastError = error.message;
    } else {
      removed += data?.length ?? batch.length;
      for (const p of batch) {
        freedBytes += resolvedSizes.get(p) ?? 0;
      }
    }
  }

  return { removed, freedBytes, error: lastError };
}

export interface VerificationCleanupResult {
  deletedStorageFiles: number;
  clearedDbRecords: number;
  freedBytes: number;
  error: string | null;
}

/**
 * Automatically purges 5-second verification videos older than 24 hours from both
 * the `verification-videos` storage bucket and Supabase database tables.
 */
export async function cleanupExpiredVerificationVideos(): Promise<VerificationCleanupResult> {
  const nowIso = new Date().toISOString();
  const cutoff24hMs = Date.now() - ONE_DAY_MS;
  const storagePathsToRemove: string[] = [];
  let clearedDbRecords = 0;

  try {
    // 1. Collect expired storage URLs from DB records
    const [expiredVideosRes, expiredProfilesRes, expiredRequestsRes] =
      await Promise.all([
        supabase
          .from('verification_videos')
          .select('id, video_url')
          .lt('expires_at', nowIso),
        supabase
          .from('profiles')
          .select('id, verification_video_url')
          .not('verification_video_url', 'is', null)
          .lt('verification_expires_at', nowIso),
        supabase
          .from('chat_requests')
          .select('id, verification_video_url, request_video_url')
          .lt('verification_expires_at', nowIso),
      ]);

    const expiredVideos = expiredVideosRes.data || [];
    const expiredProfiles = expiredProfilesRes.data || [];
    const expiredRequests = expiredRequestsRes.data || [];

    const chatMediaFallbackPaths: string[] = [];

    for (const row of expiredVideos) {
      const p = extractStoragePathFromUrl(row.video_url, 'verification-videos');
      if (p) storagePathsToRemove.push(p);
      const cp = extractStoragePathFromUrl(row.video_url, 'chat-media');
      if (cp && cp.includes('verification-24h-')) chatMediaFallbackPaths.push(cp);
    }
    for (const row of expiredProfiles) {
      const p = extractStoragePathFromUrl(
        row.verification_video_url,
        'verification-videos'
      );
      if (p) storagePathsToRemove.push(p);
      const cp = extractStoragePathFromUrl(
        row.verification_video_url,
        'chat-media'
      );
      if (cp && cp.includes('verification-24h-')) chatMediaFallbackPaths.push(cp);
    }
    for (const row of expiredRequests) {
      const p1 = extractStoragePathFromUrl(
        row.verification_video_url,
        'verification-videos'
      );
      if (p1) storagePathsToRemove.push(p1);
      const cp1 = extractStoragePathFromUrl(
        row.verification_video_url,
        'chat-media'
      );
      if (cp1 && cp1.includes('verification-24h-')) chatMediaFallbackPaths.push(cp1);
      const reqVid = (row as { request_video_url?: string | null })
        .request_video_url;
      const p2 = extractStoragePathFromUrl(reqVid, 'verification-videos');
      if (p2) storagePathsToRemove.push(p2);
      const cp2 = extractStoragePathFromUrl(reqVid, 'chat-media');
      if (cp2 && cp2.includes('verification-24h-')) chatMediaFallbackPaths.push(cp2);
    }

    // 2. Scan `verification-videos` bucket directly for any orphaned files >24h old
    const bucketExpiredEntries = await listExpiredBucketFiles(
      'verification-videos',
      cutoff24hMs
    );
    const verificationSizeByPath = new Map<string, number>();
    for (const item of bucketExpiredEntries) {
      storagePathsToRemove.push(item.path);
      verificationSizeByPath.set(item.path, item.sizeBytes);
    }

    const storageResult = await removeStoragePathsInChunks(
      'verification-videos',
      storagePathsToRemove,
      verificationSizeByPath.size === storagePathsToRemove.length
        ? verificationSizeByPath
        : undefined
    );
    const chatFallbackResult =
      chatMediaFallbackPaths.length > 0
        ? await removeStoragePathsInChunks(
            'chat-media',
            chatMediaFallbackPaths
          )
        : { removed: 0, freedBytes: 0 };
    const totalFilesRemoved =
      storageResult.removed + chatFallbackResult.removed;
    const totalFreedBytes =
      storageResult.freedBytes + chatFallbackResult.freedBytes;

    // 3. Delete expired DB records & clear references
    if (expiredVideos.length > 0) {
      const { error: delErr } = await supabase
        .from('verification_videos')
        .delete()
        .lt('expires_at', nowIso);
      if (!delErr) clearedDbRecords += expiredVideos.length;
    }

    if (expiredProfiles.length > 0) {
      const { error: profErr } = await supabase
        .from('profiles')
        .update({
          verification_video_url: null,
          verification_expires_at: null,
        })
        .lt('verification_expires_at', nowIso);
      if (!profErr) clearedDbRecords += expiredProfiles.length;
    }

    if (expiredRequests.length > 0) {
      const { error: reqErr } = await supabase
        .from('chat_requests')
        .update({
          request_video_url: null,
          verification_video_url: null,
          verification_expires_at: null,
        })
        .lt('verification_expires_at', nowIso);
      if (reqErr) {
        const { error: fallbackReqErr } = await supabase
          .from('chat_requests')
          .update({
            verification_video_url: null,
            verification_expires_at: null,
          })
          .lt('verification_expires_at', nowIso);
        if (!fallbackReqErr) clearedDbRecords += expiredRequests.length;
      } else {
        clearedDbRecords += expiredRequests.length;
      }
    }

    return {
      deletedStorageFiles: totalFilesRemoved,
      clearedDbRecords,
      freedBytes: totalFreedBytes,
      error: storageResult.error,
    };
  } catch (err) {
    return {
      deletedStorageFiles: 0,
      clearedDbRecords,
      freedBytes: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to clean expired verification videos.',
    };
  }
}

export interface OldChatMediaPreview {
  retentionDays: number;
  cutoffIso: string;
  fileCount: number;
  messageCount: number;
  totalBytes: number;
  oldestCreatedAt: string | null;
  error: string | null;
}

/**
 * Dry-run scan of chat media older than `retentionDays` in `chat-media` storage
 * and `messages` (strictly excluding protected SOS evidence paths).
 * Does NOT delete any files or modify any database rows.
 */
export async function previewOldChatMedia(
  retentionDays: number
): Promise<OldChatMediaPreview> {
  const safeDays = Math.max(1, Math.floor(retentionDays));
  const cutoffDate = new Date(Date.now() - safeDays * ONE_DAY_MS);
  const cutoffIso = cutoffDate.toISOString();

  try {
    const protectedSosPaths = new Set<string>();
    try {
      const { data: sosRows } = await supabase
        .from('sos_alerts')
        .select('photo_path, photo_url, voice_note_path, voice_note_url');
      if (sosRows) {
        for (const row of sosRows as Array<{
          photo_path?: string | null;
          photo_url?: string | null;
          voice_note_path?: string | null;
          voice_note_url?: string | null;
        }>) {
          if (row.photo_path) protectedSosPaths.add(row.photo_path);
          if (row.voice_note_path) protectedSosPaths.add(row.voice_note_path);
          const photoUrlPath = extractStoragePathFromUrl(
            row.photo_url,
            'chat-media'
          );
          if (photoUrlPath) protectedSosPaths.add(photoUrlPath);
          const voiceUrlPath = extractStoragePathFromUrl(
            row.voice_note_url,
            'chat-media'
          );
          if (voiceUrlPath) protectedSosPaths.add(voiceUrlPath);
        }
      }
    } catch {
      // Non-fatal if sos_alerts table is not created yet
    }

    const [msgQueryRes, bucketOldEntries] = await Promise.all([
      supabase
        .from('messages')
        .select('id, media_url, media_path, created_at')
        .not('media_url', 'is', null)
        .lt('created_at', cutoffIso)
        .order('created_at', { ascending: true }),
      listExpiredBucketFiles('chat-media', cutoffDate.getTime(), {
        protectSosSubfolders: true,
      }),
    ]);

    const uniquePaths = new Set<string>();
    const sizeByPath = new Map<string, number>();

    for (const item of bucketOldEntries) {
      if (
        !item.path ||
        isProtectedSosStoragePath(item.path) ||
        protectedSosPaths.has(item.path)
      ) {
        continue;
      }
      uniquePaths.add(item.path);
      sizeByPath.set(
        item.path,
        Math.max(sizeByPath.get(item.path) || 0, item.sizeBytes || 0)
      );
    }

    let messageCount = 0;
    let oldestCreatedAt: string | null = null;
    if (!msgQueryRes.error && msgQueryRes.data) {
      for (const msg of msgQueryRes.data as Array<{
        id: string;
        media_url: string | null;
        media_path?: string | null;
        created_at?: string | null;
      }>) {
        const path =
          msg.media_path ||
          extractStoragePathFromUrl(msg.media_url, 'chat-media');
        if (
          path &&
          (isProtectedSosStoragePath(path) || protectedSosPaths.has(path))
        ) {
          continue;
        }
        messageCount += 1;
        if (!oldestCreatedAt && msg.created_at) {
          oldestCreatedAt = msg.created_at;
        }
        if (path) {
          uniquePaths.add(path);
        }
      }
    }

    let totalBytes = 0;
    for (const bytes of sizeByPath.values()) {
      totalBytes += bytes;
    }

    return {
      retentionDays: safeDays,
      cutoffIso,
      fileCount: uniquePaths.size,
      messageCount,
      totalBytes,
      oldestCreatedAt,
      error: msgQueryRes.error ? msgQueryRes.error.message : null,
    };
  } catch (err) {
    return {
      retentionDays: safeDays,
      cutoffIso,
      fileCount: 0,
      messageCount: 0,
      totalBytes: 0,
      oldestCreatedAt: null,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to scan old chat media.',
    };
  }
}

export interface ChatMediaCleanupResult {
  deletedStorageFiles: number;
  clearedMessageRecords: number;
  freedBytes: number;
  error: string | null;
}

/**
 * Purges chat images/media older than `retentionDays` from `chat-media` storage and
 * clears `media_url` on `messages` while keeping every text message intact.
 */
export async function cleanupOldChatMedia(
  retentionDays = 30
): Promise<ChatMediaCleanupResult> {
  const retentionMs = retentionDays * ONE_DAY_MS;
  const cutoffDate = new Date(Date.now() - retentionMs);
  const cutoffIso = cutoffDate.toISOString();
  const nowIso = new Date().toISOString();
  const storagePathsToRemove: string[] = [];
  let clearedMessageRecords = 0;

  try {
    // 1. Find any visible messages with media_url older than 30 days or past media_expires_at
    const { data: oldMediaMessages, error: msgQueryErr } = await supabase
      .from('messages')
      .select('id, media_url, media_path, media_expires_at, created_at')
      .not('media_url', 'is', null)
      .or(`media_expires_at.lt.${nowIso},created_at.lt.${cutoffIso}`);

    if (!msgQueryErr && oldMediaMessages) {
      for (const msg of oldMediaMessages) {
        if (msg.media_path) {
          storagePathsToRemove.push(msg.media_path);
        } else {
          const p = extractStoragePathFromUrl(msg.media_url, 'chat-media');
          if (p) storagePathsToRemove.push(p);
        }
      }
    }

    // 1b. Collect all active/resolved SOS evidence paths so they are NEVER deleted by 30-day chat cleanup
    const protectedSosPaths = new Set<string>();
    try {
      const { data: sosRows } = await supabase
        .from('sos_alerts')
        .select('photo_path, photo_url, voice_note_path, voice_note_url');
      if (sosRows) {
        for (const row of sosRows as Array<{
          photo_path?: string | null;
          photo_url?: string | null;
          voice_note_path?: string | null;
          voice_note_url?: string | null;
        }>) {
          if (row.photo_path) protectedSosPaths.add(row.photo_path);
          if (row.voice_note_path) protectedSosPaths.add(row.voice_note_path);
          const photoUrlPath = extractStoragePathFromUrl(row.photo_url, 'chat-media');
          if (photoUrlPath) protectedSosPaths.add(photoUrlPath);
          const voiceUrlPath = extractStoragePathFromUrl(
            row.voice_note_url,
            'chat-media'
          );
          if (voiceUrlPath) protectedSosPaths.add(voiceUrlPath);
        }
      }
    } catch {
      // Non-fatal if sos_alerts table is not created yet
    }

    // 2. Scan `chat-media` storage bucket directly for regular chat objects older than 30 days (excluding SOS evidence)
    const bucketOldEntries = await listExpiredBucketFiles(
      'chat-media',
      cutoffDate.getTime(),
      { protectSosSubfolders: true }
    );
    const chatSizeByPath = new Map<string, number>();
    for (const item of bucketOldEntries) {
      storagePathsToRemove.push(item.path);
      chatSizeByPath.set(item.path, item.sizeBytes);
    }

    const safePathsToRemove = storagePathsToRemove.filter(
      (path) => !isProtectedSosStoragePath(path) && !protectedSosPaths.has(path)
    );

    const storageResult = await removeStoragePathsInChunks(
      'chat-media',
      safePathsToRemove,
      chatSizeByPath.size === safePathsToRemove.length
        ? chatSizeByPath
        : undefined
    );

    // 3. Call SECURITY DEFINER RPC so ALL expired media metadata across all users is cleared cleanly
    // while keeping text messages 100% intact.
    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      'cleanup_expired_media_metadata',
      { p_chat_media_days: retentionDays }
    );

    if (!rpcErr && typeof rpcResult === 'number') {
      clearedMessageRecords = rpcResult;
    } else if (!msgQueryErr && oldMediaMessages && oldMediaMessages.length > 0) {
      // Fallback: update any messages accessible under RLS
      const ids = oldMediaMessages.map((m) => m.id);
      const { error: updErr } = await supabase
        .from('messages')
        .update({
          media_url: null,
          media_path: null,
          media_expires_at: null,
        })
        .in('id', ids);
      if (!updErr) {
        clearedMessageRecords = ids.length;
      }
    }

    return {
      deletedStorageFiles: storageResult.removed,
      clearedMessageRecords,
      freedBytes: storageResult.freedBytes,
      error: storageResult.error,
    };
  } catch (err) {
    return {
      deletedStorageFiles: 0,
      clearedMessageRecords,
      freedBytes: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to clean old chat media.',
    };
  }
}

export interface SafeCheckInCleanupResult {
  deletedStorageFiles: number;
  deletedDbRows: number;
  freedBytes: number;
  error: string | null;
}

/**
 * Purges expired Safe Check-In live selfies after their `expires_at` timestamp
 * (or after 72 hours maximum) from private `safe-checkin-selfies` storage and
 * deletes expired `safe_checkins` rows so 2-3 day visits stay connected cleanly.
 */
export async function cleanupExpiredSafeCheckInSelfies(): Promise<SafeCheckInCleanupResult> {
  const nowIso = new Date().toISOString();
  const cutoff72hMs = Date.now() - THREE_DAYS_MS;
  const cutoff72hIso = new Date(cutoff72hMs).toISOString();
  const pathsToRemove: string[] = [];

  try {
    const { data: expiredRows } = await supabase
      .from('safe_checkins')
      .select('selfie_path')
      .not('selfie_path', 'is', null)
      .or(`expires_at.lt.${nowIso},created_at.lt.${cutoff72hIso}`);

    if (Array.isArray(expiredRows)) {
      for (const row of expiredRows as Array<{ selfie_path?: string | null }>) {
        if (row.selfie_path) {
          pathsToRemove.push(row.selfie_path);
        }
      }
    }

    const bucketExpired = await listExpiredBucketFiles(
      'safe-checkin-selfies',
      cutoff72hMs
    );
    const selfieSizeByPath = new Map<string, number>();
    for (const item of bucketExpired) {
      pathsToRemove.push(item.path);
      selfieSizeByPath.set(item.path, item.sizeBytes);
    }

    const storageRes = await removeStoragePathsInChunks(
      'safe-checkin-selfies',
      pathsToRemove,
      selfieSizeByPath.size === pathsToRemove.length
        ? selfieSizeByPath
        : undefined
    );

    const { data: rpcDeleted, error: rpcErr } = await supabase.rpc(
      'cleanup_expired_safe_checkins'
    );

    const ignorableRpcErr =
      rpcErr &&
      (rpcErr.code === '42P01' ||
        rpcErr.code === 'PGRST205' ||
        String(rpcErr.message || '')
          .toLowerCase()
          .includes('cleanup_expired_safe_checkins'));

    return {
      deletedStorageFiles: storageRes.removed,
      deletedDbRows: !rpcErr && typeof rpcDeleted === 'number' ? rpcDeleted : 0,
      freedBytes: storageRes.freedBytes,
      error:
        storageRes.error || (!ignorableRpcErr && rpcErr ? rpcErr.message : null),
    };
  } catch {
    return {
      deletedStorageFiles: 0,
      deletedDbRows: 0,
      freedBytes: 0,
      error: null,
    };
  }
}

export interface ChatVideoCleanupResult {
  deletedStorageFiles: number;
  deletedDbMessages: number;
  freedBytes: number;
  verificationVideosRemoved?: number;
  verificationDbCleared?: number;
  error: string | null;
}

/**
 * Permanently deletes chat videos older than 24 hours from BOTH
 * Supabase Storage (`chat-media`) and the `public.messages` table,
 * and (by default) also purges expired >24h `verification_videos` rows/files.
 */
export async function cleanupExpiredChatVideos(options?: {
  includeVerificationVideos?: boolean;
}): Promise<ChatVideoCleanupResult> {
  const includeVerificationVideos =
    options?.includeVerificationVideos ?? true;
  const cutoff24hMs = Date.now() - ONE_DAY_MS;
  const cutoff24hIso = new Date(cutoff24hMs).toISOString();
  const nowIso = new Date().toISOString();
  const storagePathsToRemove: string[] = [];
  const expiredVideoMsgIds: string[] = [];
  let deletedDbMessages = 0;

  try {
    const verificationPromise = includeVerificationVideos
      ? cleanupExpiredVerificationVideos().catch(() => null)
      : Promise.resolve(null);

    const { data: expiredCandidates, error: queryErr } = await supabase
      .from('messages')
      .select('id, media_url, media_path, media_expires_at, created_at')
      .not('media_url', 'is', null)
      .or(`media_expires_at.lt.${nowIso},created_at.lt.${cutoff24hIso}`);

    if (!queryErr && Array.isArray(expiredCandidates)) {
      for (const msg of expiredCandidates as Array<{
        id: string;
        media_url?: string | null;
        media_path?: string | null;
      }>) {
        const ref = msg.media_path || msg.media_url || '';
        if (!isChatVideoStorageEntry(ref)) continue;
        expiredVideoMsgIds.push(msg.id);
        if (msg.media_path) {
          storagePathsToRemove.push(msg.media_path);
        } else {
          const parsedPath = extractStoragePathFromUrl(msg.media_url, 'chat-media');
          if (parsedPath) storagePathsToRemove.push(parsedPath);
        }
      }
    }

    const bucketOldEntries = await listExpiredBucketFiles(
      'chat-media',
      cutoff24hMs,
      { protectSosSubfolders: true }
    );
    const videoSizeByPath = new Map<string, number>();
    for (const item of bucketOldEntries) {
      if (!isChatVideoStorageEntry(item.path)) continue;
      storagePathsToRemove.push(item.path);
      videoSizeByPath.set(item.path, item.sizeBytes);
    }

    const safeVideoPaths = storagePathsToRemove.filter(
      (path) => !isProtectedSosStoragePath(path) && isChatVideoStorageEntry(path)
    );

    const storageResult = await removeStoragePathsInChunks(
      'chat-media',
      safeVideoPaths,
      videoSizeByPath.size > 0 && videoSizeByPath.size === safeVideoPaths.length
        ? videoSizeByPath
        : undefined
    );

    const { data: rpcDeleted, error: rpcErr } = await supabase.rpc(
      'cleanup_expired_chat_videos'
    );

    if (!rpcErr && typeof rpcDeleted === 'number') {
      deletedDbMessages = rpcDeleted;
    } else if (expiredVideoMsgIds.length > 0) {
      const { error: delErr } = await supabase
        .from('messages')
        .delete()
        .in('id', expiredVideoMsgIds);
      if (!delErr) {
        deletedDbMessages = expiredVideoMsgIds.length;
      }
    }

    const verRes = await verificationPromise;

    return {
      deletedStorageFiles:
        storageResult.removed + (verRes?.deletedStorageFiles ?? 0),
      deletedDbMessages,
      freedBytes: storageResult.freedBytes + (verRes?.freedBytes ?? 0),
      verificationVideosRemoved: verRes?.deletedStorageFiles ?? 0,
      verificationDbCleared: verRes?.clearedDbRecords ?? 0,
      error: storageResult.error || verRes?.error || null,
    };
  } catch (err) {
    return {
      deletedStorageFiles: 0,
      deletedDbMessages,
      freedBytes: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to clean expired chat videos.',
    };
  }
}

export interface BroadcastMediaCleanupResult {
  deletedStorageFiles: number;
  clearedDbMessages: number;
  freedBytes: number;
  error: string | null;
}

/**
 * Enforces strict 24-hour auto-delete for ALL Super Admin broadcast media
 * (Voice Notes, Compressed Photos, and 10-second Videos): removes the single
 * storage copy from `chat-media` and clears/removes expired references on `messages`.
 */
export async function cleanupExpiredBroadcastMedia(): Promise<BroadcastMediaCleanupResult> {
  const cutoff24hMs = Date.now() - ONE_DAY_MS;
  const cutoff24hIso = new Date(cutoff24hMs).toISOString();
  const nowIso = new Date().toISOString();
  const storagePathsToRemove: string[] = [];
  const expiredBroadcastMsgIds: string[] = [];
  let clearedDbMessages = 0;

  try {
    const { data: expiredCandidates, error: queryErr } = await supabase
      .from('messages')
      .select('id, media_url, media_path, media_expires_at, created_at')
      .not('media_url', 'is', null)
      .or(`media_expires_at.lt.${nowIso},created_at.lt.${cutoff24hIso}`);

    if (!queryErr && Array.isArray(expiredCandidates)) {
      for (const msg of expiredCandidates as Array<{
        id: string;
        media_url?: string | null;
        media_path?: string | null;
        media_expires_at?: string | null;
        created_at?: string | null;
      }>) {
        const ref = msg.media_path || msg.media_url || '';
        if (!isBroadcastMediaStorageEntry(ref)) continue;

        expiredBroadcastMsgIds.push(msg.id);

        if (msg.media_path) {
          storagePathsToRemove.push(msg.media_path);
        } else {
          const parsedPath = extractStoragePathFromUrl(msg.media_url, 'chat-media');
          if (parsedPath) storagePathsToRemove.push(parsedPath);
        }
      }
    }

    const bucketOldEntries = await listExpiredBucketFiles(
      'chat-media',
      cutoff24hMs,
      { protectSosSubfolders: true }
    );
    const broadcastSizeByPath = new Map<string, number>();
    for (const item of bucketOldEntries) {
      if (!isBroadcastMediaStorageEntry(item.path)) continue;
      storagePathsToRemove.push(item.path);
      broadcastSizeByPath.set(item.path, item.sizeBytes);
    }

    const safeBroadcastPaths = storagePathsToRemove.filter(
      (path) => !isProtectedSosStoragePath(path) && isBroadcastMediaStorageEntry(path)
    );

    const storageResult = await removeStoragePathsInChunks(
      'chat-media',
      safeBroadcastPaths,
      broadcastSizeByPath.size > 0 &&
        broadcastSizeByPath.size === safeBroadcastPaths.length
        ? broadcastSizeByPath
        : undefined
    );

    // Clear ONLY media_url, media_path, media_expires_at across ALL expired broadcast media
    // (photo, voice note, and 10s video) so the Super Admin's text caption stays 100% intact.
    if (expiredBroadcastMsgIds.length > 0) {
      const { error: updErr } = await supabase
        .from('messages')
        .update({
          media_url: null,
          media_path: null,
          media_expires_at: null,
        })
        .in('id', expiredBroadcastMsgIds);
      if (!updErr) {
        clearedDbMessages += expiredBroadcastMsgIds.length;
      }
    }

    return {
      deletedStorageFiles: storageResult.removed,
      clearedDbMessages,
      freedBytes: storageResult.freedBytes,
      error: storageResult.error,
    };
  } catch (err) {
    return {
      deletedStorageFiles: 0,
      clearedDbMessages,
      freedBytes: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to clean expired broadcast media.',
    };
  }
}

export interface FullMediaCleanupSummary {
  verificationVideosRemoved: number;
  verificationDbCleared: number;
  verificationBytesFreed: number;
  expiredChatVideosRemoved: number;
  expiredChatVideoDbDeleted: number;
  expiredChatVideoBytesFreed: number;
  broadcastMediaRemoved?: number;
  broadcastMediaDbCleared?: number;
  broadcastMediaBytesFreed?: number;
  chatMediaFilesRemoved: number;
  chatMediaDbCleared: number;
  chatMediaBytesFreed: number;
  chatMediaRetentionDays?: number;
  safeCheckInSelfiesRemoved?: number;
  safeCheckInBytesFreed?: number;
  estimatedBytesFreed: number;
  errors: string[];
  ranAt: string;
}

export async function runFullMediaStorageCleanup(options?: {
  includeChatMedia?: boolean;
  chatMediaDays?: number;
}): Promise<FullMediaCleanupSummary> {
  const includeChatMedia = options?.includeChatMedia ?? true;
  const chatMediaDays = Math.max(1, Math.floor(options?.chatMediaDays ?? 30));
  const errors: string[] = [];

  const verRes = await cleanupExpiredVerificationVideos();
  if (verRes.error) errors.push(verRes.error);

  const videoRes = await cleanupExpiredChatVideos({
    includeVerificationVideos: false,
  });
  if (videoRes.error) errors.push(videoRes.error);

  const broadcastRes = await cleanupExpiredBroadcastMedia();
  if (broadcastRes.error) errors.push(broadcastRes.error);

  let chatRes: ChatMediaCleanupResult = {
    deletedStorageFiles: 0,
    clearedMessageRecords: 0,
    freedBytes: 0,
    error: null,
  };

  if (includeChatMedia) {
    chatRes = await cleanupOldChatMedia(chatMediaDays);
    if (chatRes.error) errors.push(chatRes.error);
  }

  // Purge expired Safe Check-In live selfies (past expires_at or >72h max) + DB rows
  const safeRes = await cleanupExpiredSafeCheckInSelfies();
  if (safeRes.error) errors.push(safeRes.error);

  return {
    verificationVideosRemoved: verRes.deletedStorageFiles,
    verificationDbCleared: verRes.clearedDbRecords,
    verificationBytesFreed: verRes.freedBytes,
    expiredChatVideosRemoved: videoRes.deletedStorageFiles,
    expiredChatVideoDbDeleted: videoRes.deletedDbMessages,
    expiredChatVideoBytesFreed: videoRes.freedBytes,
    broadcastMediaRemoved: broadcastRes.deletedStorageFiles,
    broadcastMediaDbCleared: broadcastRes.clearedDbMessages,
    broadcastMediaBytesFreed: broadcastRes.freedBytes,
    chatMediaFilesRemoved: chatRes.deletedStorageFiles,
    chatMediaDbCleared: chatRes.clearedMessageRecords,
    chatMediaBytesFreed: chatRes.freedBytes,
    chatMediaRetentionDays: chatMediaDays,
    safeCheckInSelfiesRemoved: safeRes.deletedStorageFiles,
    safeCheckInBytesFreed: safeRes.freedBytes,
    estimatedBytesFreed:
      verRes.freedBytes +
      videoRes.freedBytes +
      broadcastRes.freedBytes +
      chatRes.freedBytes +
      safeRes.freedBytes,
    errors,
    ranAt: new Date().toISOString(),
  };
}
