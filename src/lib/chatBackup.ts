import { isModerationRemovedContent } from './imageModeration';
import {
  CachedMediaKind,
  listCachedMediaForUser,
  MAX_CACHEABLE_ITEM_BYTES,
  putCachedMedia,
  putRestoredMessages,
} from './localMediaCache';
import { renderWatermarkedImageBlob } from './mediaOptimization';
import {
  ChatMessage,
  FamilyProfile,
  isDeletedMessage,
} from './supabase';

export const BACKUP_FORMAT_VERSION = 'fdc-backup-v1' as const;
const PBKDF2_ITERATIONS = 250_000;

export interface BackupMediaItem {
  messageId: string;
  peerId: string;
  kind: CachedMediaKind;
  mimeType: string;
  isWatermarked: boolean;
  fileName?: string;
  dataB64: string;
}

export interface BackupPeerProfileStub {
  id: string;
  full_name: string;
  family_relation: string | null;
  custom_title: string | null;
}

export interface ChatBackupPlaintextPayload {
  format: typeof BACKUP_FORMAT_VERSION;
  version: 1;
  exportedAt: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  messages: ChatMessage[];
  peerProfiles: BackupPeerProfileStub[];
  localState: {
    clearedChatsMap: Record<string, string>;
    hiddenMessageIds: string[];
    localReactionsMap: Record<string, Record<string, string[]>>;
  };
  mediaItems: BackupMediaItem[];
}

export interface EncryptedChatBackupEnvelope {
  format: typeof BACKUP_FORMAT_VERSION;
  version: 1;
  exportedAt: string;
  ownerUid: string;
  ownerEmail: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-GCM-256';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  stats: {
    messageCount: number;
    mediaCount: number;
  };
}

export interface ExportChatBackupOptions {
  currentUser: FamilyProfile;
  messages: ChatMessage[];
  profiles: FamilyProfile[];
  clearedChatsMap: Record<string, string>;
  hiddenMessageIds: string[];
  localReactionsMap: Record<string, Record<string, string[]>>;
  passphrase: string;
  includeMedia: boolean;
  onProgress?: (label: string) => void;
}

export interface ExportChatBackupResult {
  file: File;
  blob: Blob;
  fileName: string;
  canShareFile: boolean;
  stats: {
    messageCount: number;
    mediaCount: number;
    skippedMediaCount: number;
  };
}

export interface RestoreChatBackupOptions {
  file: File;
  passphrase: string;
  currentUser: FamilyProfile;
  onProgress?: (label: string) => void;
}

export interface RestoreChatBackupResult {
  exportedAt: string;
  ownerEmail: string;
  restoredMessages: ChatMessage[];
  restoredMessageCount: number;
  restoredMediaCount: number;
  peerProfiles: BackupPeerProfileStub[];
  localState: ChatBackupPlaintextPayload['localState'];
}

function normalizeAccountEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

function requireLockedAccountIdentity(user: FamilyProfile | null | undefined): {
  uid: string;
  email: string;
} {
  if (!user || !user.id) {
    throw new Error('You must be signed in to access encrypted backups.');
  }
  const email = normalizeAccountEmail(user.email);
  if (!email || !email.includes('@')) {
    throw new Error(
      'Your signed-in account does not have a verified registered email address.'
    );
  }
  return { uid: user.id, email };
}

function assertWebCryptoAvailable(): SubtleCrypto {
  if (
    typeof window === 'undefined' ||
    !window.crypto ||
    !window.crypto.subtle
  ) {
    throw new Error(
      'Encrypted backups require Web Crypto support in a secure browser context (HTTPS).'
    );
  }
  return window.crypto.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  return bytesToBase64(new Uint8Array(buffer));
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = assertWebCryptoAvailable();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

function detectMediaKindFromMessage(msg: ChatMessage): CachedMediaKind {
  const path = (msg.media_path || '').toLowerCase();
  const url = (msg.media_url || '').toLowerCase();
  if (
    path.includes('/voice-') ||
    path.startsWith('voice-') ||
    url.includes('/voice-') ||
    /\.(webm|ogg|m4a|mp3|wav)(\?|$)/i.test(path || url)
  ) {
    return 'voice';
  }
  if (
    path.includes('/doc-') ||
    path.startsWith('doc-') ||
    path.endsWith('.pdf') ||
    url.includes('/doc-') ||
    /\.pdf(\?|$)/i.test(path || url)
  ) {
    return 'pdf';
  }
  return 'photo';
}

function triggerFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function canShareBackupFileOnDevice(file?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const sample =
      file ||
      new File(['{}'], 'family-deen-backup.fdcbackup', {
        type: 'application/json',
      });
    return navigator.canShare({ files: [sample] });
  } catch {
    return false;
  }
}

export async function exportEncryptedChatBackup(
  options: ExportChatBackupOptions
): Promise<ExportChatBackupResult> {
  const { uid, email } = requireLockedAccountIdentity(options.currentUser);
  const passphrase = (options.passphrase || '').trim();
  if (passphrase.length < 6) {
    throw new Error(
      'Enter an encryption passphrase of at least 6 characters to protect your backup.'
    );
  }

  options.onProgress?.('Preparing visible chat messages...');

  const hiddenSet = new Set(options.hiddenMessageIds || []);
  const clearedMap = options.clearedChatsMap || {};

  const eligibleMessages: ChatMessage[] = [];
  const peerIds = new Set<string>();

  for (const msg of options.messages || []) {
    if (!msg?.id || msg.id.startsWith('temp-') || msg._isUploading) continue;
    if (msg.sender_id !== uid && msg.receiver_id !== uid) continue;
    if (hiddenSet.has(msg.id)) continue;

    const peerId = msg.sender_id === uid ? msg.receiver_id : msg.sender_id;
    const clearedIso = clearedMap[peerId];
    if (clearedIso) {
      const clearedMs = new Date(clearedIso).getTime();
      const msgMs = new Date(msg.created_at).getTime();
      if (Number.isFinite(clearedMs) && Number.isFinite(msgMs) && msgMs <= clearedMs) {
        continue;
      }
    }

    const deletedOrMod =
      isDeletedMessage(msg) || isModerationRemovedContent(msg.content);

    const cleanMsg: ChatMessage = deletedOrMod
      ? {
          ...msg,
          is_deleted: true,
          media_url: null,
          media_path: null,
          media_expires_at: null,
          reactions: {},
        }
      : {
          ...msg,
          _isUploading: false,
        };

    eligibleMessages.push(cleanMsg);
    peerIds.add(peerId);
  }

  const peerProfiles: BackupPeerProfileStub[] = (options.profiles || [])
    .filter((p) => peerIds.has(p.id))
    .map((p) => ({
      id: p.id,
      full_name: p.full_name,
      family_relation: p.family_relation ?? null,
      custom_title: p.custom_title ?? null,
    }));

  const mediaItems: BackupMediaItem[] = [];
  let skippedMediaCount = 0;

  if (options.includeMedia) {
    options.onProgress?.('Collecting watermarked offline media...');
    const cachedRecords = await listCachedMediaForUser(uid);
    const cachedByMsgId = new Map(cachedRecords.map((r) => [r.messageId, r]));

    for (const msg of eligibleMessages) {
      if (isDeletedMessage(msg) || isModerationRemovedContent(msg.content)) {
        continue;
      }
      const peerId = msg.sender_id === uid ? msg.receiver_id : msg.sender_id;
      const cached = cachedByMsgId.get(msg.id);

      if (cached) {
        if (cached.kind === 'photo' && !cached.isWatermarked) {
          skippedMediaCount += 1;
          continue;
        }
        try {
          const dataB64 = await blobToBase64(cached.blob);
          mediaItems.push({
            messageId: msg.id,
            peerId,
            kind: cached.kind,
            mimeType: cached.mimeType,
            isWatermarked: cached.isWatermarked,
            fileName: cached.fileName,
            dataB64,
          });
        } catch {
          skippedMediaCount += 1;
        }
        continue;
      }

      const expired =
        Boolean(msg.media_expires_at) &&
        new Date(msg.media_expires_at!).getTime() <= Date.now();
      if (!msg.media_url || expired) {
        continue;
      }

      const kind = detectMediaKindFromMessage(msg);
      if (kind === 'photo') {
        try {
          // Strict privacy rule: never pack unwatermarked photos into backup
          const watermarkedBlob = await renderWatermarkedImageBlob(msg.media_url);
          if (watermarkedBlob.size > MAX_CACHEABLE_ITEM_BYTES) {
            skippedMediaCount += 1;
            continue;
          }
          const dataB64 = await blobToBase64(watermarkedBlob);
          mediaItems.push({
            messageId: msg.id,
            peerId,
            kind: 'photo',
            mimeType: 'image/jpeg',
            isWatermarked: true,
            dataB64,
          });
        } catch {
          skippedMediaCount += 1;
        }
      } else {
        try {
          const resp = await fetch(msg.media_url, { mode: 'cors' });
          if (!resp.ok) {
            skippedMediaCount += 1;
            continue;
          }
          const blob = await resp.blob();
          if (blob.size <= 0 || blob.size > MAX_CACHEABLE_ITEM_BYTES) {
            skippedMediaCount += 1;
            continue;
          }
          const dataB64 = await blobToBase64(blob);
          mediaItems.push({
            messageId: msg.id,
            peerId,
            kind,
            mimeType:
              blob.type ||
              (kind === 'pdf' ? 'application/pdf' : 'audio/webm'),
            isWatermarked: false,
            dataB64,
          });
        } catch {
          skippedMediaCount += 1;
        }
      }
    }
  }

  options.onProgress?.('Encrypting backup with AES-256-GCM...');

  const exportedAt = new Date().toISOString();
  const payload: ChatBackupPlaintextPayload = {
    format: BACKUP_FORMAT_VERSION,
    version: 1,
    exportedAt,
    ownerUid: uid,
    ownerEmail: email,
    ownerName: options.currentUser.full_name || 'Family Member',
    messages: eligibleMessages,
    peerProfiles,
    localState: {
      clearedChatsMap: clearedMap,
      hiddenMessageIds: Array.from(hiddenSet),
      localReactionsMap: options.localReactionsMap || {},
    },
    mediaItems,
  };

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesGcmKey(passphrase, salt, PBKDF2_ITERATIONS, [
    'encrypt',
  ]);
  const encodedPlaintext = new TextEncoder().encode(JSON.stringify(payload));
  const subtle = assertWebCryptoAvailable();
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encodedPlaintext
  );

  const envelope: EncryptedChatBackupEnvelope = {
    format: BACKUP_FORMAT_VERSION,
    version: 1,
    exportedAt,
    ownerUid: uid,
    ownerEmail: email,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-GCM-256',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    stats: {
      messageCount: eligibleMessages.length,
      mediaCount: mediaItems.length,
    },
  };

  const jsonString = JSON.stringify(envelope, null, 2);
  const dateStamp = exportedAt.slice(0, 10);
  const fileName = `family-deen-backup-${dateStamp}.fdcbackup`;
  const blob = new Blob([jsonString], { type: 'application/json' });
  const file = new File([blob], fileName, { type: 'application/json' });

  triggerFileDownload(blob, fileName);

  return {
    file,
    blob,
    fileName,
    canShareFile: canShareBackupFileOnDevice(file),
    stats: {
      messageCount: eligibleMessages.length,
      mediaCount: mediaItems.length,
      skippedMediaCount,
    },
  };
}

export async function restoreEncryptedChatBackup(
  options: RestoreChatBackupOptions
): Promise<RestoreChatBackupResult> {
  const { uid, email } = requireLockedAccountIdentity(options.currentUser);
  const passphrase = (options.passphrase || '').trim();
  if (!passphrase) {
    throw new Error('Enter the backup encryption passphrase to decrypt.');
  }
  if (!options.file || options.file.size <= 0) {
    throw new Error('Selected backup file is empty.');
  }

  options.onProgress?.('Reading & verifying backup header...');
  const rawText = await options.file.text();

  let envelope: EncryptedChatBackupEnvelope;
  try {
    envelope = JSON.parse(rawText) as EncryptedChatBackupEnvelope;
  } catch {
    throw new Error('Invalid backup file format. Select a .fdcbackup file.');
  }

  if (
    !envelope ||
    envelope.format !== BACKUP_FORMAT_VERSION ||
    envelope.kdf !== 'PBKDF2-SHA256' ||
    envelope.cipher !== 'AES-GCM-256' ||
    !envelope.saltB64 ||
    !envelope.ivB64 ||
    !envelope.ciphertextB64
  ) {
    throw new Error('Unsupported or corrupted Family Deen Chat backup file.');
  }

  // Strict Registered Account Email & UID lock check BEFORE decryption
  const envelopeEmail = normalizeAccountEmail(envelope.ownerEmail);
  if (envelope.ownerUid !== uid || envelopeEmail !== email) {
    throw new Error(
      `Account lock mismatch: This backup is locked to ${envelope.ownerEmail || 'another account'} and cannot be restored into ${email}.`
    );
  }

  options.onProgress?.('Decrypting backup locally...');
  const iterations =
    typeof envelope.iterations === 'number' &&
    envelope.iterations >= 50_000 &&
    envelope.iterations <= 2_000_000
      ? envelope.iterations
      : PBKDF2_ITERATIONS;

  let plaintextBytes: ArrayBuffer;
  try {
    const salt = base64ToBytes(envelope.saltB64);
    const iv = base64ToBytes(envelope.ivB64);
    const ciphertext = base64ToBytes(envelope.ciphertextB64);
    const key = await deriveAesGcmKey(passphrase, salt, iterations, [
      'decrypt',
    ]);
    const subtle = assertWebCryptoAvailable();
    plaintextBytes = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );
  } catch {
    throw new Error(
      'Incorrect passphrase or tampered backup file. Decryption failed.'
    );
  }

  let payload: ChatBackupPlaintextPayload;
  try {
    payload = JSON.parse(
      new TextDecoder().decode(plaintextBytes)
    ) as ChatBackupPlaintextPayload;
  } catch {
    throw new Error('Decrypted backup payload is corrupted.');
  }

  // Strict Registered Account Email & UID lock verification INSIDE decrypted payload
  if (
    !payload ||
    payload.format !== BACKUP_FORMAT_VERSION ||
    payload.ownerUid !== uid ||
    normalizeAccountEmail(payload.ownerEmail) !== email
  ) {
    throw new Error(
      `Security lock rejected restore: Backup payload is not locked to ${email}.`
    );
  }

  options.onProgress?.('Saving restored messages & media to this device...');

  const validMessages = (
    Array.isArray(payload.messages) ? payload.messages : []
  ).filter(
    (m) =>
      Boolean(m?.id) &&
      (m.sender_id === uid || m.receiver_id === uid) &&
      !m.id.startsWith('temp-')
  );

  // Store strictly in local IndexedDB (ZERO Supabase DB or Storage writes)
  const restoredMessageCount = await putRestoredMessages(uid, validMessages);

  let restoredMediaCount = 0;
  const rawMedia = Array.isArray(payload.mediaItems) ? payload.mediaItems : [];
  for (const item of rawMedia) {
    if (!item?.messageId || !item.peerId || !item.dataB64) continue;
    if (item.kind === 'photo' && !item.isWatermarked) continue;
    try {
      const bytes = base64ToBytes(item.dataB64);
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: item.mimeType || 'application/octet-stream',
      });
      const saved = await putCachedMedia(uid, {
        messageId: item.messageId,
        peerId: item.peerId,
        kind: item.kind,
        blob,
        mimeType: item.mimeType,
        isWatermarked: item.kind === 'photo' ? true : Boolean(item.isWatermarked),
        fileName: item.fileName,
        silentNotify: true,
      });
      if (saved) restoredMediaCount += 1;
    } catch {
      // skip corrupt media item cleanly
    }
  }

  return {
    exportedAt: payload.exportedAt || envelope.exportedAt,
    ownerEmail: email,
    restoredMessages: validMessages,
    restoredMessageCount,
    restoredMediaCount,
    peerProfiles: Array.isArray(payload.peerProfiles)
      ? payload.peerProfiles
      : [],
    localState: {
      clearedChatsMap: payload.localState?.clearedChatsMap || {},
      hiddenMessageIds: Array.isArray(payload.localState?.hiddenMessageIds)
        ? payload.localState.hiddenMessageIds
        : [],
      localReactionsMap: payload.localState?.localReactionsMap || {},
    },
  };
}
