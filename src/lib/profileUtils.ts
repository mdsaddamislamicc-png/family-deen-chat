import {
  CompressedImageResult,
  compressImageForUpload,
} from './mediaOptimization';
import { extractStoragePathFromUrl } from './storageCleanup';
import { supabase } from './supabase';

export const FAMILY_RELATIONS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Son',
  'Daughter',
  'Uncle',
  'Aunt',
  'Cousin',
  'Grandparent',
  'Spouse',
  'Family Member',
  'Custom Title / Relation',
];

export function formatMemberRelationAndTitle(
  profile:
    | {
        family_relation?: string | null;
        custom_title?: string | null;
      }
    | null
    | undefined,
  fallback = 'Family Member'
): string {
  const title = profile?.custom_title?.trim() || '';
  const relation = profile?.family_relation?.trim() || '';

  if (title) {
    if (
      !relation ||
      relation === 'Custom Title / Relation' ||
      relation === 'Family Member' ||
      relation.toLowerCase() === title.toLowerCase()
    ) {
      return title;
    }
    return `${title} (${relation})`;
  }

  if (relation && relation !== 'Custom Title / Relation') {
    return relation;
  }
  return fallback;
}

const PENDING_SIGNUP_AVATAR_PREFIX = 'fdc_pending_signup_avatar_';
const inFlightPendingAvatarUploads = new Map<string, Promise<string | null>>();

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  if (!header.includes(';base64') || !base64) return null;
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function savePendingSignupAvatar(
  email: string,
  dataUrl: string | null | undefined
): void {
  if (typeof window === 'undefined' || !email.trim() || !dataUrl) return;
  try {
    const key = `${PENDING_SIGNUP_AVATAR_PREFIX}${email.trim().toLowerCase()}`;
    window.localStorage.setItem(key, dataUrl);
  } catch {
    // Ignore storage quota errors
  }
}

export async function consumeAndUploadPendingSignupAvatar(
  userId: string,
  email: string | null | undefined
): Promise<string | null> {
  if (typeof window === 'undefined' || !userId || !email?.trim()) return null;

  const existingPromise = inFlightPendingAvatarUploads.get(userId);
  if (existingPromise) {
    return existingPromise;
  }

  const key = `${PENDING_SIGNUP_AVATAR_PREFIX}${email.trim().toLowerCase()}`;
  let dataUrl: string | null = null;
  try {
    dataUrl = window.localStorage.getItem(key);
  } catch {
    return null;
  }
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

  const uploadPromise = (async (): Promise<string | null> => {
    try {
      const blob = dataUrlToBlob(dataUrl);
      if (!blob || blob.size === 0) return null;
      const publicUrl = await uploadAvatarToSupabase(userId, blob, {
        deferCleanup: true,
      });

      let profileSynced = false;
      const { error: profileUpdateErr } = await supabase
        .from('profiles')
        .update({
          avatar_url: publicUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (!profileUpdateErr) {
        profileSynced = true;
      } else {
        const { error: rpcErr } = await supabase.rpc('ensure_my_profile', {
          p_full_name: null,
          p_email: email.trim(),
          p_phone: null,
          p_avatar_url: publicUrl,
          p_family_relation: null,
        });
        profileSynced = !rpcErr;
      }

      if (!profileSynced) {
        // Keep localStorage backup intact so next sign-in/refresh retries cleanly
        return null;
      }

      const newStoragePath = extractStoragePathFromUrl(publicUrl, 'avatars');
      void cleanupPreviousUserAvatars(userId, newStoragePath, null);

      void supabase.auth
        .updateUser({
          data: { avatar_url: publicUrl },
        })
        .catch(() => undefined);

      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
      return publicUrl;
    } catch {
      // Keep localStorage backup intact on upload/network errors for automatic retry
      return null;
    } finally {
      inFlightPendingAvatarUploads.delete(userId);
    }
  })();

  inFlightPendingAvatarUploads.set(userId, uploadPromise);
  return uploadPromise;
}

export const CHAT_MEDIA_TTL_DAYS = 30;

export const AVATAR_MAX_DIMENSION_PX = 256;
export const AVATAR_MAX_BYTES = 80 * 1024;

export async function compressAvatarFile(
  file: File
): Promise<CompressedImageResult> {
  return compressImageForUpload(file, {
    maxDimension: AVATAR_MAX_DIMENSION_PX,
    targetMaxBytes: AVATAR_MAX_BYTES,
    minQuality: 0.34,
    squareCrop: true,
    strictMaxBytes: true,
  });
}

export async function compressChatPhotoFile(
  file: File
): Promise<CompressedImageResult> {
  return compressImageForUpload(file, {
    maxDimension: 1080,
    targetMaxBytes: 165 * 1024,
    minQuality: 0.48,
    squareCrop: false,
    includeModerationThumbnail: true,
  });
}

function isProtectedSosAvatarEntry(nameOrPath: string): boolean {
  const lower = (nameOrPath || '').toLowerCase();
  return (
    lower.includes('sos-evidence') ||
    lower.startsWith('sos-') ||
    lower.includes('/sos-') ||
    lower.includes('/sos/')
  );
}

/**
 * Deletes a user's previous avatar path and any orphaned older avatar files inside
 * `avatars/<userId>/` while keeping `keepStoragePath` and any `sos-evidence/` fallback files intact.
 */
export async function cleanupPreviousUserAvatars(
  userId: string,
  keepStoragePath?: string | null,
  previousAvatarUrl?: string | null
): Promise<number> {
  if (!userId) return 0;

  const pathsToRemove = new Set<string>();
  const oldPath = extractStoragePathFromUrl(previousAvatarUrl, 'avatars');
  if (
    oldPath &&
    oldPath !== keepStoragePath &&
    oldPath.startsWith(`${userId}/`) &&
    !isProtectedSosAvatarEntry(oldPath)
  ) {
    pathsToRemove.add(oldPath);
  }

  try {
    const { data: existingFiles } = await supabase.storage
      .from('avatars')
      .list(userId, { limit: 100 });

    if (existingFiles && existingFiles.length > 0) {
      for (const f of existingFiles) {
        if (!f.name || f.id === null) continue;
        const fullPath = `${userId}/${f.name}`;
        if (fullPath === keepStoragePath) continue;
        if (isProtectedSosAvatarEntry(fullPath)) continue;
        pathsToRemove.add(fullPath);
      }
    }
  } catch {
    // Non-blocking list error
  }

  const removeList = Array.from(pathsToRemove);
  if (removeList.length === 0) return 0;

  try {
    const { data, error } = await supabase.storage
      .from('avatars')
      .remove(removeList);
    if (error) return 0;
    return data?.length ?? removeList.length;
  } catch {
    return 0;
  }
}

export interface UploadAvatarOptions {
  previousAvatarUrl?: string | null;
  deferCleanup?: boolean;
}

export async function uploadAvatarToSupabase(
  userId: string,
  fileOrBlob: File | Blob,
  options?: UploadAvatarOptions
): Promise<string> {
  if (!fileOrBlob || fileOrBlob.size <= 0) {
    throw new Error('Please choose a valid profile photo before uploading.');
  }
  if (fileOrBlob.type && !fileOrBlob.type.toLowerCase().startsWith('image/')) {
    throw new Error('Only JPEG, PNG, or WebP images are allowed for profile photos.');
  }

  let uploadBlob: Blob = fileOrBlob;
  const isPreferredFormat =
    uploadBlob.type === 'image/webp' || uploadBlob.type === 'image/jpeg';

  if (uploadBlob.size > AVATAR_MAX_BYTES || !isPreferredFormat) {
    const fileForCompression =
      uploadBlob instanceof File
        ? uploadBlob
        : new File([uploadBlob], 'avatar.jpg', {
            type: uploadBlob.type || 'image/jpeg',
          });
    const recompressed = await compressAvatarFile(fileForCompression);
    uploadBlob = recompressed.blob;
  }

  if (uploadBlob.size > AVATAR_MAX_BYTES) {
    throw new Error(
      `Profile photo must be ${Math.round(AVATAR_MAX_BYTES / 1024)} KB or smaller (max ${AVATAR_MAX_DIMENSION_PX}×${AVATAR_MAX_DIMENSION_PX}px).`
    );
  }

  const isWebp = uploadBlob.type === 'image/webp';
  const ext = isWebp ? 'webp' : 'jpg';
  const contentType = isWebp ? 'image/webp' : 'image/jpeg';
  const fileName = `avatar-${Date.now()}.${ext}`;
  const path = `${userId}/${fileName}`;

  const { error: uploadErr } = await supabase.storage
    .from('avatars')
    .upload(path, uploadBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(
      `Photo upload to avatars bucket failed: ${uploadErr.message}`
    );
  }

  if (!options?.deferCleanup) {
    await cleanupPreviousUserAvatars(userId, path, options?.previousAvatarUrl);
  }

  const { data: pub } = supabase.storage.from('avatars').getPublicUrl(path);
  return pub.publicUrl;
}

export interface UploadedChatMedia {
  publicUrl: string;
  storagePath: string;
  expiresAt: string;
}

export interface BroadcastMediaInput {
  kind: 'voice' | 'photo' | 'video';
  blob: Blob;
  mimeType?: string;
  durationSeconds?: number;
}

export interface ChatMediaUploadOptions {
  filePrefix?: string;
  ttlHours?: number;
}

export async function uploadChatPhotoToSupabase(
  userId: string,
  fileOrBlob: File | Blob,
  options?: ChatMediaUploadOptions
): Promise<UploadedChatMedia> {
  const isWebp = fileOrBlob.type === 'image/webp';
  const ext = isWebp ? 'webp' : 'jpg';
  const contentType = isWebp ? 'image/webp' : 'image/jpeg';
  const rand = Math.random().toString(36).slice(2, 7);
  const prefix = options?.filePrefix ? `${options.filePrefix}-` : '';
  const storagePath = `${userId}/${prefix}${Date.now()}-${rand}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(storagePath, fileOrBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(
      `Chat photo upload failed (${uploadErr.message}). Make sure the "chat-media" bucket & Storage SQL have been applied in Super Admin Dashboard -> Database & SQL.`
    );
  }

  const { data: pub } = supabase.storage
    .from('chat-media')
    .getPublicUrl(storagePath);

  const ttlMs =
    typeof options?.ttlHours === 'number' && options.ttlHours > 0
      ? options.ttlHours * 60 * 60 * 1000
      : CHAT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  return {
    publicUrl: pub.publicUrl,
    storagePath,
    expiresAt,
  };
}

export async function uploadChatVoiceNoteToSupabase(
  userId: string,
  audioBlob: Blob,
  options?: ChatMediaUploadOptions
): Promise<UploadedChatMedia> {
  const mime = (audioBlob.type || 'audio/webm').toLowerCase();
  let ext = 'webm';
  let contentType = 'audio/webm';

  if (mime.includes('ogg')) {
    ext = 'ogg';
    contentType = 'audio/ogg';
  } else if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) {
    ext = 'm4a';
    contentType = 'audio/mp4';
  } else if (mime.includes('mpeg') || mime.includes('mp3')) {
    ext = 'mp3';
    contentType = 'audio/mpeg';
  }

  const rand = Math.random().toString(36).slice(2, 7);
  const prefix = options?.filePrefix || 'voice';
  const storagePath = `${userId}/${prefix}-${Date.now()}-${rand}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(storagePath, audioBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(
      `Voice note upload failed (${uploadErr.message}). Make sure the "chat-media" bucket & Storage SQL have been applied in Super Admin Dashboard -> Database & SQL.`
    );
  }

  const { data: pub } = supabase.storage
    .from('chat-media')
    .getPublicUrl(storagePath);

  const ttlMs =
    typeof options?.ttlHours === 'number' && options.ttlHours > 0
      ? options.ttlHours * 60 * 60 * 1000
      : CHAT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  return {
    publicUrl: pub.publicUrl,
    storagePath,
    expiresAt,
  };
}

export const MAX_CHAT_PDF_BYTES = 5 * 1024 * 1024;

export async function uploadChatPdfToSupabase(
  userId: string,
  pdfFile: File
): Promise<UploadedChatMedia> {
  if (!pdfFile || pdfFile.size <= 0) {
    throw new Error('Selected PDF file is empty.');
  }
  if (pdfFile.size > MAX_CHAT_PDF_BYTES) {
    throw new Error('PDF must be under 5 MB to protect family storage.');
  }

  const lowerType = (pdfFile.type || '').toLowerCase();
  const lowerName = (pdfFile.name || '').toLowerCase();
  if (lowerType !== 'application/pdf' && !lowerName.endsWith('.pdf')) {
    throw new Error('Only PDF documents (.pdf) are supported.');
  }

  const headerText = await pdfFile.slice(0, 5).text();
  if (headerText !== '%PDF-') {
    throw new Error('Please select a valid PDF document.');
  }

  const rand = Math.random().toString(36).slice(2, 7);
  const storagePath = `${userId}/doc-${Date.now()}-${rand}.pdf`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(storagePath, pdfFile, {
      contentType: 'application/pdf',
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(
      `PDF upload failed (${uploadErr.message}). Make sure the "chat-media" bucket & Storage SQL have been applied in Super Admin Dashboard -> Database & SQL.`
    );
  }

  const { data: pub } = supabase.storage
    .from('chat-media')
    .getPublicUrl(storagePath);

  const expiresAt = new Date(
    Date.now() + CHAT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  return {
    publicUrl: pub.publicUrl,
    storagePath,
    expiresAt,
  };
}

export const CHAT_VIDEO_TTL_HOURS = 24;
export const MAX_CHAT_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB limit to protect family storage

export async function uploadChatVideoToSupabase(
  userId: string,
  videoFileOrBlob: Blob,
  options?: ChatMediaUploadOptions
): Promise<{
  publicUrl: string;
  storagePath: string;
  expiresAt: string;
}> {
  if (videoFileOrBlob.size <= 0) {
    throw new Error('Selected video file is empty.');
  }
  if (videoFileOrBlob.size > MAX_CHAT_VIDEO_BYTES) {
    throw new Error('Video must be under 25 MB to protect family storage.');
  }

  const rawName =
    videoFileOrBlob instanceof File ? (videoFileOrBlob.name || '').toLowerCase() : '';
  const lowerType = (videoFileOrBlob.type || '').toLowerCase();
  const isAllowedVideo =
    lowerType.startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|3gp)$/i.test(rawName);
  if (!isAllowedVideo) {
    throw new Error('Only MP4, MOV, or WebM video clips are supported.');
  }

  let ext = 'mp4';
  if (lowerType.includes('webm') || rawName.endsWith('.webm')) {
    ext = 'webm';
  } else if (lowerType.includes('quicktime') || rawName.endsWith('.mov')) {
    ext = 'mov';
  } else if (rawName.endsWith('.m4v')) {
    ext = 'm4v';
  }

  const contentType = lowerType.startsWith('video/')
    ? lowerType
    : ext === 'webm'
      ? 'video/webm'
      : ext === 'mov'
        ? 'video/quicktime'
        : 'video/mp4';

  const rand = Math.random().toString(36).slice(2, 7);
  const prefix = options?.filePrefix || 'video';
  const storagePath = `${userId}/${prefix}-${Date.now()}-${rand}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(storagePath, videoFileOrBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(
      `Video upload failed (${uploadErr.message}). Make sure the "chat-media" bucket & Storage SQL have been applied in Super Admin Dashboard -> Database & SQL.`
    );
  }

  const { data: pub } = supabase.storage
    .from('chat-media')
    .getPublicUrl(storagePath);

  const ttlHours =
    typeof options?.ttlHours === 'number' && options.ttlHours > 0
      ? options.ttlHours
      : CHAT_VIDEO_TTL_HOURS;
  const expiresAt = new Date(
    Date.now() + ttlHours * 60 * 60 * 1000
  ).toISOString();

  return {
    publicUrl: pub.publicUrl,
    storagePath,
    expiresAt,
  };
}

export interface UploadedModerationEvidence {
  evidencePath: string;
  evidenceUrl: string | null;
}

export async function uploadModerationEvidenceToSupabase(
  userId: string,
  fileOrBlob: Blob,
  messageId: string
): Promise<UploadedModerationEvidence | null> {
  try {
    const isWebp = fileOrBlob.type === 'image/webp';
    const ext = isWebp ? 'webp' : 'jpg';
    const contentType = isWebp ? 'image/webp' : 'image/jpeg';
    const evidencePath = `${userId}/evidence-${messageId}-${Date.now()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from('moderation-evidence')
      .upload(evidencePath, fileOrBlob, {
        contentType,
        cacheControl: '3600',
      });

    if (uploadErr) {
      return null;
    }

    const { data: pub } = supabase.storage
      .from('moderation-evidence')
      .getPublicUrl(evidencePath);

    return {
      evidencePath,
      evidenceUrl: pub?.publicUrl ?? null,
    };
  } catch {
    return null;
  }
}

export async function getSignedModerationEvidenceUrl(
  evidencePath: string
): Promise<string | null> {
  if (!evidencePath) return null;
  const { data, error } = await supabase.storage
    .from('moderation-evidence')
    .createSignedUrl(evidencePath, 300);
  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

