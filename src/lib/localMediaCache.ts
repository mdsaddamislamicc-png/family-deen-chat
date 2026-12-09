import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { ChatMessage } from './supabase';
import {
  isNativePdfDownloadAvailable,
  saveFileToPublicStorage,
} from './capacitorBridge';
import { publishSavedDownloadBanner } from './unifiedDownload';

export const AUTO_CACHE_MEDIA_PREFIX = 'fdc_auto_cache_media_';
export const AUTO_DOWNLOAD_NETWORK_PREFIX = 'fdc_auto_download_net_';
export const DOWNLOADED_DEVICE_MEDIA_PREFIX = 'fdc_downloaded_media_files_';
export const MAX_MEDIA_CACHE_BYTES = 350 * 1024 * 1024; // 350 MB cap (supports cached 30s videos + photos)
export const MAX_CACHEABLE_ITEM_BYTES = 5 * 1024 * 1024; // 5 MB max for photos, voice notes & PDFs
export const MAX_CACHEABLE_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB max for <=30s chat videos
export const MEDIA_CACHE_UPDATED_EVENT = 'fdc-media-cache-updated';
export const AUTO_DOWNLOAD_PREF_UPDATED_EVENT = 'fdc-auto-download-pref-updated';

const RESUMABLE_CHUNK_BYTES = 512 * 1024; // 512 KB chunks for resumable downloads
const MAX_PARTIAL_AGE_MS = 48 * 60 * 60 * 1000; // 48 hours
export const LOCAL_VIDEO_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours strict TTL for cached chat videos

const DB_NAME = 'family_deen_chat_local_v1';
const DB_VERSION = 2;
const MEDIA_STORE = 'media_cache';
const PARTIAL_STORE = 'partial_media_chunks';
export const RESTORED_MESSAGES_STORE = 'fdc_restored_messages_v1';

export type CachedMediaKind = 'photo' | 'voice' | 'pdf' | 'video';
export type AutoDownloadNetworkMode = 'wifi_and_mobile' | 'wifi_only';

export interface DownloadedDeviceMediaEntry {
  messageId: string;
  fileName: string;
  cacheFileName?: string;
  category?: 'photo' | 'video' | 'audio' | 'pdf' | 'document';
  savedToPublic?: boolean;
  nativePath?: string;
  savedAt: number;
}

interface PartialMediaChunkRecord {
  partialKey: string;
  ownerUid: string;
  messageId: string;
  url: string;
  mimeType: string;
  totalBytes: number | null;
  bytesReceived: number;
  chunks: Blob[];
  updatedAt: number;
}

export interface CachedMediaRecord {
  cacheKey: string;
  ownerUid: string;
  messageId: string;
  peerId: string;
  ownerPeerKey: string;
  kind: CachedMediaKind;
  mimeType: string;
  blob: Blob;
  sizeBytes: number;
  isWatermarked: boolean;
  fileName?: string;
  cachedAt: number;
  lastAccessedAt: number;
}

export interface RestoredMessageRecord {
  restoreKey: string;
  ownerUid: string;
  peerId: string;
  ownerPeerKey: string;
  message: ChatMessage;
  restoredAt: number;
}

export interface MediaCacheStats {
  count: number;
  totalBytes: number;
  restoredMessageCount: number;
  videoCount: number;
  photoCount: number;
}

function getAutoCacheStorageKey(uid: string): string {
  return `${AUTO_CACHE_MEDIA_PREFIX}${uid}`;
}

function getAutoDownloadNetworkStorageKey(uid: string): string {
  return `${AUTO_DOWNLOAD_NETWORK_PREFIX}${uid}`;
}

function getDownloadedDeviceMediaKey(uid: string): string {
  return `${DOWNLOADED_DEVICE_MEDIA_PREFIX}${uid}`;
}

function notifyAutoDownloadPrefUpdated(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(AUTO_DOWNLOAD_PREF_UPDATED_EVENT, {
        detail: {
          ownerUid: uid,
          enabled: isAutoCacheMediaEnabled(uid),
          networkMode: getAutoDownloadNetworkMode(uid),
        },
      })
    );
  } catch {
    // ignore CustomEvent failures
  }
}

export function isAutoCacheMediaEnabled(uid?: string | null): boolean {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    return window.localStorage.getItem(getAutoCacheStorageKey(uid)) === 'true';
  } catch {
    return false;
  }
}

export function setAutoCacheMediaEnabled(uid: string, enabled: boolean): void {
  if (typeof window === 'undefined' || !uid) return;
  const serialized = enabled ? 'true' : 'false';
  try {
    window.localStorage.setItem(getAutoCacheStorageKey(uid), serialized);
  } catch {
    // ignore storage quota errors
  }
  try {
    if (Capacitor.isNativePlatform()) {
      void Preferences.set({
        key: getAutoCacheStorageKey(uid),
        value: serialized,
      }).catch(() => undefined);
    }
  } catch {
    // ignore native preferences errors
  }
  notifyAutoDownloadPrefUpdated(uid);
}

export function getAutoDownloadNetworkMode(
  uid?: string | null
): AutoDownloadNetworkMode {
  if (typeof window === 'undefined' || !uid) return 'wifi_and_mobile';
  try {
    const raw = window.localStorage.getItem(
      getAutoDownloadNetworkStorageKey(uid)
    );
    return raw === 'wifi_only' ? 'wifi_only' : 'wifi_and_mobile';
  } catch {
    return 'wifi_and_mobile';
  }
}

export function setAutoDownloadNetworkMode(
  uid: string,
  mode: AutoDownloadNetworkMode
): void {
  if (typeof window === 'undefined' || !uid) return;
  const normalized: AutoDownloadNetworkMode =
    mode === 'wifi_only' ? 'wifi_only' : 'wifi_and_mobile';
  try {
    window.localStorage.setItem(
      getAutoDownloadNetworkStorageKey(uid),
      normalized
    );
  } catch {
    // ignore storage quota errors
  }
  try {
    if (Capacitor.isNativePlatform()) {
      void Preferences.set({
        key: getAutoDownloadNetworkStorageKey(uid),
        value: normalized,
      }).catch(() => undefined);
    }
  } catch {
    // ignore native preferences errors
  }
  notifyAutoDownloadPrefUpdated(uid);
}

export async function hydrateAutoDownloadPrefsFromNative(
  uid: string
): Promise<{ enabled: boolean; networkMode: AutoDownloadNetworkMode }> {
  let enabled = isAutoCacheMediaEnabled(uid);
  let networkMode = getAutoDownloadNetworkMode(uid);
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      const [prefEnabled, prefMode] = await Promise.all([
        Preferences.get({ key: getAutoCacheStorageKey(uid) }),
        Preferences.get({ key: getAutoDownloadNetworkStorageKey(uid) }),
      ]);
      if (prefEnabled?.value === 'true' || prefEnabled?.value === 'false') {
        enabled = prefEnabled.value === 'true';
        try {
          window.localStorage.setItem(
            getAutoCacheStorageKey(uid),
            prefEnabled.value
          );
        } catch {
          // ignore
        }
      }
      if (
        prefMode?.value === 'wifi_only' ||
        prefMode?.value === 'wifi_and_mobile'
      ) {
        networkMode = prefMode.value;
        try {
          window.localStorage.setItem(
            getAutoDownloadNetworkStorageKey(uid),
            prefMode.value
          );
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore native preference read failures
  }
  return { enabled, networkMode };
}

interface NetworkInfoLike {
  type?: string;
  saveData?: boolean;
}

export function canAutoDownloadOnCurrentNetwork(
  mode: AutoDownloadNetworkMode
): boolean {
  if (typeof navigator === 'undefined') return true;
  if (navigator.onLine === false) return false;
  if (mode === 'wifi_and_mobile') return true;
  const conn = (navigator as Navigator & { connection?: NetworkInfoLike })
    .connection;
  if (!conn || !conn.type) {
    // If browser/WebView does not expose connection.type, allow online download cleanly
    return true;
  }
  const type = String(conn.type).toLowerCase();
  return type === 'wifi' || type === 'ethernet';
}

function readDownloadedDeviceMediaMap(
  uid: string
): Record<string, DownloadedDeviceMediaEntry> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(getDownloadedDeviceMediaKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, DownloadedDeviceMediaEntry>;
  } catch {
    return {};
  }
}

function writeDownloadedDeviceMediaMap(
  uid: string,
  map: Record<string, DownloadedDeviceMediaEntry>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      window.localStorage.removeItem(getDownloadedDeviceMediaKey(uid));
      return;
    }
    window.localStorage.setItem(
      getDownloadedDeviceMediaKey(uid),
      JSON.stringify(map)
    );
  } catch {
    // ignore quota errors
  }
}

export function recordDownloadedDeviceMedia(
  ownerUid: string,
  entry: Omit<DownloadedDeviceMediaEntry, 'savedAt'>
): void {
  if (!ownerUid || !entry.messageId || !entry.fileName) return;
  const map = readDownloadedDeviceMediaMap(ownerUid);
  map[entry.messageId] = {
    ...entry,
    savedAt: Date.now(),
  };
  writeDownloadedDeviceMediaMap(ownerUid, map);
}

export function hasDownloadedDeviceMedia(
  ownerUid: string,
  messageId: string
): boolean {
  if (!ownerUid || !messageId) return false;
  const map = readDownloadedDeviceMediaMap(ownerUid);
  return Boolean(map[messageId]);
}

function notifyMediaCacheUpdated(ownerUid: string, peerId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(MEDIA_CACHE_UPDATED_EVENT, {
        detail: { ownerUid, peerId: peerId || null },
      })
    );
  } catch {
    // ignore CustomEvent failures
  }
}

function makeCacheKey(ownerUid: string, messageId: string): string {
  return `${ownerUid}::${messageId}`;
}

function makeOwnerPeerKey(ownerUid: string, peerId: string): string {
  return `${ownerUid}::${peerId}`;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MEDIA_STORE)) {
          const store = db.createObjectStore(MEDIA_STORE, {
            keyPath: 'cacheKey',
          });
          store.createIndex('by_owner', 'ownerUid', { unique: false });
          store.createIndex('by_peer', 'ownerPeerKey', { unique: false });
          store.createIndex('by_last_accessed', 'lastAccessedAt', {
            unique: false,
          });
        }
        if (!db.objectStoreNames.contains(RESTORED_MESSAGES_STORE)) {
          const rStore = db.createObjectStore(RESTORED_MESSAGES_STORE, {
            keyPath: 'restoreKey',
          });
          rStore.createIndex('by_owner', 'ownerUid', { unique: false });
          rStore.createIndex('by_peer', 'ownerPeerKey', { unique: false });
        }
        if (!db.objectStoreNames.contains(PARTIAL_STORE)) {
          const pStore = db.createObjectStore(PARTIAL_STORE, {
            keyPath: 'partialKey',
          });
          pStore.createIndex('by_owner', 'ownerUid', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function idbRequestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function idbTxComplete(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () =>
      reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export async function getCachedMedia(
  ownerUid: string,
  messageId: string
): Promise<CachedMediaRecord | null> {
  if (!ownerUid || !messageId) return null;
  const db = await openLocalDb();
  if (!db) return null;

  try {
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const store = tx.objectStore(MEDIA_STORE);
    const rec = (await idbRequestToPromise(
      store.get(makeCacheKey(ownerUid, messageId))
    )) as CachedMediaRecord | undefined;

    if (!rec) return null;
    if (rec.kind === 'photo' && !rec.isWatermarked) {
      // Safety guard: never return an unwatermarked photo record
      void deleteCachedMedia(ownerUid, messageId);
      return null;
    }
    if (
      rec.kind === 'video' &&
      Date.now() - (rec.cachedAt || 0) >= LOCAL_VIDEO_TTL_MS
    ) {
      void deleteMessageDeviceMedia(ownerUid, messageId);
      return null;
    }

    // Touch lastAccessedAt asynchronously for accurate LRU eviction
    const now = Date.now();
    if (now - rec.lastAccessedAt > 60_000) {
      try {
        const writeTx = db.transaction(MEDIA_STORE, 'readwrite');
        writeTx
          .objectStore(MEDIA_STORE)
          .put({ ...rec, lastAccessedAt: now });
      } catch {
        // non-fatal
      }
    }

    return rec;
  } catch {
    return null;
  }
}

export async function listCachedMediaByPeer(
  ownerUid: string,
  peerId: string
): Promise<CachedMediaRecord[]> {
  if (!ownerUid || !peerId) return [];
  const db = await openLocalDb();
  if (!db) return [];

  try {
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const index = tx.objectStore(MEDIA_STORE).index('by_peer');
    const rows = (await idbRequestToPromise(
      index.getAll(makeOwnerPeerKey(ownerUid, peerId))
    )) as CachedMediaRecord[];

    if (!Array.isArray(rows)) return [];
    const nowMs = Date.now();
    const valid: CachedMediaRecord[] = [];
    for (const r of rows) {
      if (r.kind === 'photo' && !r.isWatermarked) continue;
      if (r.kind === 'video' && nowMs - (r.cachedAt || 0) >= LOCAL_VIDEO_TTL_MS) {
        void deleteMessageDeviceMedia(ownerUid, r.messageId);
        continue;
      }
      valid.push(r);
    }
    return valid;
  } catch {
    return [];
  }
}

export async function listCachedMediaForUser(
  ownerUid: string
): Promise<CachedMediaRecord[]> {
  if (!ownerUid) return [];
  const db = await openLocalDb();
  if (!db) return [];

  try {
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const index = tx.objectStore(MEDIA_STORE).index('by_owner');
    const rows = (await idbRequestToPromise(
      index.getAll(ownerUid)
    )) as CachedMediaRecord[];

    return Array.isArray(rows)
      ? rows.filter((r) => r.kind !== 'photo' || r.isWatermarked)
      : [];
  } catch {
    return [];
  }
}

export async function pruneMediaCacheLRU(
  ownerUid: string,
  maxBytes = MAX_MEDIA_CACHE_BYTES
): Promise<number> {
  if (!ownerUid) return 0;
  const db = await openLocalDb();
  if (!db) return 0;

  try {
    const rows = await listCachedMediaForUser(ownerUid);
    let totalBytes = rows.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    if (totalBytes <= maxBytes) return 0;

    const sortedOldestFirst = [...rows].sort(
      (a, b) => (a.lastAccessedAt || a.cachedAt) - (b.lastAccessedAt || b.cachedAt)
    );

    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    let evicted = 0;

    for (const rec of sortedOldestFirst) {
      if (totalBytes <= maxBytes) break;
      store.delete(rec.cacheKey);
      totalBytes -= rec.sizeBytes || 0;
      evicted += 1;
    }

    await idbTxComplete(tx);
    if (evicted > 0) {
      notifyMediaCacheUpdated(ownerUid);
    }
    return evicted;
  } catch {
    return 0;
  }
}

export async function putCachedMedia(
  ownerUid: string,
  entry: {
    messageId: string;
    peerId: string;
    kind: CachedMediaKind;
    blob: Blob;
    mimeType?: string;
    isWatermarked: boolean;
    fileName?: string;
    silentNotify?: boolean;
  }
): Promise<boolean> {
  if (!ownerUid || !entry.messageId || !entry.peerId) return false;
  if (!(entry.blob instanceof Blob) || entry.blob.size <= 0) return false;
  const maxAllowedBytes =
    entry.kind === 'video'
      ? MAX_CACHEABLE_VIDEO_BYTES
      : MAX_CACHEABLE_ITEM_BYTES;
  if (entry.blob.size > maxAllowedBytes) return false;

  // Strict privacy invariant: NEVER store unwatermarked photos on disk
  if (entry.kind === 'photo' && !entry.isWatermarked) {
    return false;
  }

  const db = await openLocalDb();
  if (!db) return false;

  const now = Date.now();
  const record: CachedMediaRecord = {
    cacheKey: makeCacheKey(ownerUid, entry.messageId),
    ownerUid,
    messageId: entry.messageId,
    peerId: entry.peerId,
    ownerPeerKey: makeOwnerPeerKey(ownerUid, entry.peerId),
    kind: entry.kind,
    mimeType:
      entry.mimeType ||
      entry.blob.type ||
      (entry.kind === 'photo'
        ? 'image/jpeg'
        : entry.kind === 'video'
          ? 'video/mp4'
          : entry.kind === 'pdf'
            ? 'application/pdf'
            : 'audio/webm'),
    blob: entry.blob,
    sizeBytes: entry.blob.size,
    isWatermarked: entry.kind === 'photo' ? true : Boolean(entry.isWatermarked),
    fileName: entry.fileName,
    cachedAt: now,
    lastAccessedAt: now,
  };

  try {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    tx.objectStore(MEDIA_STORE).put(record);
    await idbTxComplete(tx);
    await pruneMediaCacheLRU(ownerUid, MAX_MEDIA_CACHE_BYTES);
    if (!entry.silentNotify) {
      notifyMediaCacheUpdated(ownerUid, entry.peerId);
    }
    return true;
  } catch {
    return false;
  }
}

export async function deleteCachedMedia(
  ownerUid: string,
  messageId: string
): Promise<void> {
  if (!ownerUid || !messageId) return;
  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction(
      [MEDIA_STORE, RESTORED_MESSAGES_STORE],
      'readwrite'
    );
    tx.objectStore(MEDIA_STORE).delete(makeCacheKey(ownerUid, messageId));
    tx.objectStore(RESTORED_MESSAGES_STORE).delete(
      makeCacheKey(ownerUid, messageId)
    );
    await idbTxComplete(tx);
    notifyMediaCacheUpdated(ownerUid);
  } catch {
    // non-fatal
  }
}

export async function clearCachedMediaByPeer(
  ownerUid: string,
  peerId: string
): Promise<void> {
  if (!ownerUid || !peerId) return;
  const db = await openLocalDb();
  if (!db) return;

  const key = makeOwnerPeerKey(ownerUid, peerId);
  try {
    const tx = db.transaction(
      [MEDIA_STORE, RESTORED_MESSAGES_STORE],
      'readwrite'
    );
    const mediaStore = tx.objectStore(MEDIA_STORE);
    const mediaKeys = (await idbRequestToPromise(
      mediaStore.index('by_peer').getAllKeys(key)
    )) as IDBValidKey[];
    for (const k of mediaKeys) {
      mediaStore.delete(k);
    }

    const restoredStore = tx.objectStore(RESTORED_MESSAGES_STORE);
    const restoredKeys = (await idbRequestToPromise(
      restoredStore.index('by_peer').getAllKeys(key)
    )) as IDBValidKey[];
    for (const k of restoredKeys) {
      restoredStore.delete(k);
    }

    await idbTxComplete(tx);
    notifyMediaCacheUpdated(ownerUid, peerId);
  } catch {
    // non-fatal
  }
}

export async function clearMediaCacheOnly(ownerUid: string): Promise<void> {
  if (!ownerUid) return;
  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const mediaStore = tx.objectStore(MEDIA_STORE);
    const keys = (await idbRequestToPromise(
      mediaStore.index('by_owner').getAllKeys(ownerUid)
    )) as IDBValidKey[];
    for (const k of keys) {
      mediaStore.delete(k);
    }
    await idbTxComplete(tx);
    notifyMediaCacheUpdated(ownerUid);
  } catch {
    // non-fatal
  }
}

export async function putRestoredMessages(
  ownerUid: string,
  messages: ChatMessage[]
): Promise<number> {
  if (!ownerUid || !Array.isArray(messages) || messages.length === 0) return 0;
  const db = await openLocalDb();
  if (!db) return 0;

  try {
    const now = Date.now();
    const tx = db.transaction(RESTORED_MESSAGES_STORE, 'readwrite');
    const store = tx.objectStore(RESTORED_MESSAGES_STORE);
    let count = 0;

    for (const msg of messages) {
      if (!msg?.id || !msg.sender_id || !msg.receiver_id) continue;
      if (msg.sender_id !== ownerUid && msg.receiver_id !== ownerUid) continue;
      const peerId = msg.sender_id === ownerUid ? msg.receiver_id : msg.sender_id;
      const cleanMsg: ChatMessage = {
        ...msg,
        _isUploading: false,
      };
      const record: RestoredMessageRecord = {
        restoreKey: makeCacheKey(ownerUid, cleanMsg.id),
        ownerUid,
        peerId,
        ownerPeerKey: makeOwnerPeerKey(ownerUid, peerId),
        message: cleanMsg,
        restoredAt: now,
      };
      store.put(record);
      count += 1;
    }

    await idbTxComplete(tx);
    return count;
  } catch {
    return 0;
  }
}

export async function listRestoredMessages(
  ownerUid: string
): Promise<ChatMessage[]> {
  if (!ownerUid) return [];
  const db = await openLocalDb();
  if (!db) return [];

  try {
    const tx = db.transaction(RESTORED_MESSAGES_STORE, 'readonly');
    const index = tx.objectStore(RESTORED_MESSAGES_STORE).index('by_owner');
    const rows = (await idbRequestToPromise(
      index.getAll(ownerUid)
    )) as RestoredMessageRecord[];
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => r.message).filter(Boolean);
  } catch {
    return [];
  }
}

export async function getMediaCacheStats(
  ownerUid: string
): Promise<MediaCacheStats> {
  if (!ownerUid) {
    return {
      count: 0,
      totalBytes: 0,
      restoredMessageCount: 0,
      videoCount: 0,
      photoCount: 0,
    };
  }
  const db = await openLocalDb();
  if (!db) {
    return {
      count: 0,
      totalBytes: 0,
      restoredMessageCount: 0,
      videoCount: 0,
      photoCount: 0,
    };
  }

  try {
    const tx = db.transaction(
      [MEDIA_STORE, RESTORED_MESSAGES_STORE],
      'readonly'
    );
    const mediaRows = (await idbRequestToPromise(
      tx.objectStore(MEDIA_STORE).index('by_owner').getAll(ownerUid)
    )) as CachedMediaRecord[];
    const restoredCount = await idbRequestToPromise(
      tx.objectStore(RESTORED_MESSAGES_STORE).index('by_owner').count(ownerUid)
    );

    const validMedia = Array.isArray(mediaRows) ? mediaRows : [];
    const totalBytes = validMedia.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    let videoCount = 0;
    let photoCount = 0;
    for (const r of validMedia) {
      if (r.kind === 'video') videoCount += 1;
      else if (r.kind === 'photo') photoCount += 1;
    }

    return {
      count: validMedia.length,
      totalBytes,
      restoredMessageCount: typeof restoredCount === 'number' ? restoredCount : 0,
      videoCount,
      photoCount,
    };
  } catch {
    return {
      count: 0,
      totalBytes: 0,
      restoredMessageCount: 0,
      videoCount: 0,
      photoCount: 0,
    };
  }
}

export async function clearAllOfflineDataForUser(
  ownerUid: string
): Promise<void> {
  if (!ownerUid) return;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(getAutoCacheStorageKey(ownerUid));
      window.localStorage.removeItem(getAutoDownloadNetworkStorageKey(ownerUid));
      window.localStorage.removeItem(getDownloadedDeviceMediaKey(ownerUid));
    }
  } catch {
    // ignore
  }

  const db = await openLocalDb();
  if (!db) return;

  try {
    const storeNames = db.objectStoreNames.contains(PARTIAL_STORE)
      ? [MEDIA_STORE, RESTORED_MESSAGES_STORE, PARTIAL_STORE]
      : [MEDIA_STORE, RESTORED_MESSAGES_STORE];
    const tx = db.transaction(storeNames, 'readwrite');
    const mediaStore = tx.objectStore(MEDIA_STORE);
    const mediaKeys = (await idbRequestToPromise(
      mediaStore.index('by_owner').getAllKeys(ownerUid)
    )) as IDBValidKey[];
    for (const k of mediaKeys) {
      mediaStore.delete(k);
    }

    const restoredStore = tx.objectStore(RESTORED_MESSAGES_STORE);
    const restoredKeys = (await idbRequestToPromise(
      restoredStore.index('by_owner').getAllKeys(ownerUid)
    )) as IDBValidKey[];
    for (const k of restoredKeys) {
      restoredStore.delete(k);
    }

    if (db.objectStoreNames.contains(PARTIAL_STORE)) {
      const partialStore = tx.objectStore(PARTIAL_STORE);
      const partialKeys = (await idbRequestToPromise(
        partialStore.index('by_owner').getAllKeys(ownerUid)
      )) as IDBValidKey[];
      for (const k of partialKeys) {
        partialStore.delete(k);
      }
    }

    await idbTxComplete(tx);
    notifyMediaCacheUpdated(ownerUid);
  } catch {
    // non-fatal
  }
}

export async function deletePartialMediaDownload(
  ownerUid: string,
  messageId: string
): Promise<void> {
  if (!ownerUid || !messageId) return;
  const db = await openLocalDb();
  if (!db || !db.objectStoreNames.contains(PARTIAL_STORE)) return;
  try {
    const tx = db.transaction(PARTIAL_STORE, 'readwrite');
    tx.objectStore(PARTIAL_STORE).delete(makeCacheKey(ownerUid, messageId));
    await idbTxComplete(tx);
  } catch {
    // non-fatal
  }
}

async function readPartialMediaDownload(
  ownerUid: string,
  messageId: string,
  url: string
): Promise<PartialMediaChunkRecord | null> {
  const db = await openLocalDb();
  if (!db || !db.objectStoreNames.contains(PARTIAL_STORE)) return null;
  try {
    const tx = db.transaction(PARTIAL_STORE, 'readonly');
    const rec = (await idbRequestToPromise(
      tx.objectStore(PARTIAL_STORE).get(makeCacheKey(ownerUid, messageId))
    )) as PartialMediaChunkRecord | undefined;
    if (!rec) return null;
    if (rec.url !== url || Date.now() - rec.updatedAt > MAX_PARTIAL_AGE_MS) {
      void deletePartialMediaDownload(ownerUid, messageId);
      return null;
    }
    return rec;
  } catch {
    return null;
  }
}

async function writePartialMediaDownload(
  record: PartialMediaChunkRecord
): Promise<void> {
  const db = await openLocalDb();
  if (!db || !db.objectStoreNames.contains(PARTIAL_STORE)) return;
  try {
    const tx = db.transaction(PARTIAL_STORE, 'readwrite');
    tx.objectStore(PARTIAL_STORE).put(record);
    await idbTxComplete(tx);
  } catch {
    // non-fatal: continue download in memory even if partial persist fails
  }
}

function parseContentRangeTotal(header: string | null): {
  start: number;
  end: number;
  total: number | null;
} | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? null : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  if (total !== null && (!Number.isFinite(total) || total <= 0)) {
    return null;
  }
  return { start, end, total };
}

export interface ResumableFetchResult {
  blob: Blob | null;
  permanentFailure?: boolean;
  oversize?: boolean;
  aborted?: boolean;
  resumedFromBytes?: number;
}

/**
 * Resumable chunked downloader using HTTP Range requests (512 KB chunks)
 * backed by IndexedDB partial chunk storage. If interrupted by offline state
 * or app reload, the next run resumes from the last persisted byte offset.
 * Gracefully falls back to full streaming fetch if the origin ignores Range.
 */
export async function fetchMediaBlobResumable(
  url: string,
  options: {
    ownerUid: string;
    messageId: string;
    maxBytes: number;
    chunkBytes?: number;
    signal?: AbortSignal;
    onProgress?: (
      percent: number,
      loadedBytes: number,
      totalBytes: number | null
    ) => void;
  }
): Promise<ResumableFetchResult> {
  const { ownerUid, messageId, maxBytes, signal, onProgress } = options;
  const chunkSize = Math.max(
    64 * 1024,
    options.chunkBytes || RESUMABLE_CHUNK_BYTES
  );

  if (!url || !ownerUid || !messageId) {
    return { blob: null, permanentFailure: true };
  }
  if (signal?.aborted) {
    return { blob: null, aborted: true };
  }

  let existing = await readPartialMediaDownload(ownerUid, messageId, url);
  const chunks: Blob[] = existing ? [...existing.chunks] : [];
  let offset = existing ? existing.bytesReceived : 0;
  let totalBytes: number | null = existing ? existing.totalBytes : null;
  let mimeType = existing ? existing.mimeType : '';
  const resumedFromBytes = offset;

  if (totalBytes !== null && totalBytes > maxBytes) {
    await deletePartialMediaDownload(ownerUid, messageId);
    return { blob: null, permanentFailure: true, oversize: true };
  }

  if (totalBytes !== null && offset >= totalBytes && chunks.length > 0) {
    const complete = new Blob(chunks, {
      type: mimeType || 'application/octet-stream',
    });
    await deletePartialMediaDownload(ownerUid, messageId);
    onProgress?.(100, complete.size, complete.size);
    return { blob: complete, resumedFromBytes };
  }

  const maxIterations = Math.ceil(maxBytes / chunkSize) + 4;

  for (let step = 0; step < maxIterations; step += 1) {
    if (signal?.aborted) {
      return { blob: null, aborted: true, resumedFromBytes };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { blob: null, resumedFromBytes };
    }

    const rangeEnd =
      totalBytes !== null
        ? Math.min(totalBytes - 1, offset + chunkSize - 1)
        : offset + chunkSize - 1;

    let resp: Response;
    try {
      resp = await fetch(url, {
        mode: 'cors',
        headers: {
          Range: `bytes=${offset}-${rangeEnd}`,
        },
        signal,
      });
    } catch {
      if (signal?.aborted) {
        return { blob: null, aborted: true, resumedFromBytes };
      }
      // Network interruption — keep persisted chunks for resume when online
      return { blob: null, resumedFromBytes };
    }

    // Permanent remote errors (deleted/expired/forbidden)
    if (
      resp.status === 404 ||
      resp.status === 410 ||
      resp.status === 403 ||
      resp.status === 400
    ) {
      await deletePartialMediaDownload(ownerUid, messageId);
      return { blob: null, permanentFailure: true };
    }

    // Stale byte range — clear partial state and retry cleanly once from 0
    if (resp.status === 416) {
      await deletePartialMediaDownload(ownerUid, messageId);
      if (offset === 0) {
        return { blob: null, permanentFailure: true };
      }
      chunks.length = 0;
      offset = 0;
      totalBytes = null;
      existing = null;
      continue;
    }

    // Origin returned full 200 OK instead of 206 Partial Content
    if (resp.status === 200) {
      const lenHeader = Number(resp.headers.get('content-length') || '0');
      if (Number.isFinite(lenHeader) && lenHeader > maxBytes) {
        await deletePartialMediaDownload(ownerUid, messageId);
        return { blob: null, permanentFailure: true, oversize: true };
      }
      const respMime =
        resp.headers.get('content-type') ||
        mimeType ||
        'application/octet-stream';
      try {
        if (resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader();
          const fullParts: Uint8Array<ArrayBuffer>[] = [];
          let loaded = 0;
          const knownTotal =
            Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : null;
          while (true) {
            if (signal?.aborted) {
              try {
                await reader.cancel();
              } catch {
                // ignore
              }
              return { blob: null, aborted: true };
            }
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              loaded += value.byteLength;
              if (loaded > maxBytes) {
                try {
                  await reader.cancel();
                } catch {
                  // ignore
                }
                await deletePartialMediaDownload(ownerUid, messageId);
                return { blob: null, permanentFailure: true, oversize: true };
              }
              const copy = new Uint8Array(value.byteLength);
              copy.set(value);
              fullParts.push(copy);
              if (knownTotal) {
                onProgress?.(
                  Math.min(99, Math.round((loaded / knownTotal) * 100)),
                  loaded,
                  knownTotal
                );
              }
            }
          }
          const fullBlob = new Blob(fullParts, { type: respMime });
          await deletePartialMediaDownload(ownerUid, messageId);
          onProgress?.(100, fullBlob.size, fullBlob.size);
          return {
            blob: fullBlob.size > 0 ? fullBlob : null,
            permanentFailure: fullBlob.size === 0,
          };
        }

        const fullBlob = await resp.blob();
        await deletePartialMediaDownload(ownerUid, messageId);
        if (fullBlob.size <= 0) {
          return { blob: null, permanentFailure: true };
        }
        if (fullBlob.size > maxBytes) {
          return { blob: null, permanentFailure: true, oversize: true };
        }
        onProgress?.(100, fullBlob.size, fullBlob.size);
        return { blob: fullBlob };
      } catch {
        return { blob: null };
      }
    }

    if (resp.status === 206) {
      const parsedRange = parseContentRangeTotal(
        resp.headers.get('content-range')
      );
      const headerMime = resp.headers.get('content-type');
      if (headerMime && !mimeType) {
        mimeType = headerMime;
      }
      if (parsedRange?.total !== null && parsedRange?.total !== undefined) {
        totalBytes = parsedRange.total;
        if (totalBytes > maxBytes) {
          await deletePartialMediaDownload(ownerUid, messageId);
          return { blob: null, permanentFailure: true, oversize: true };
        }
      }

      let chunkBlob: Blob;
      try {
        chunkBlob = await resp.blob();
      } catch {
        return { blob: null, resumedFromBytes };
      }

      if (chunkBlob.size <= 0) {
        break;
      }

      if (offset + chunkBlob.size > maxBytes) {
        await deletePartialMediaDownload(ownerUid, messageId);
        return { blob: null, permanentFailure: true, oversize: true };
      }

      chunks.push(chunkBlob);
      offset += chunkBlob.size;

      const isComplete =
        (totalBytes !== null && offset >= totalBytes) ||
        (totalBytes === null && chunkBlob.size < chunkSize);

      if (isComplete) {
        const finalBlob = new Blob(chunks, {
          type: mimeType || chunkBlob.type || 'application/octet-stream',
        });
        await deletePartialMediaDownload(ownerUid, messageId);
        onProgress?.(100, finalBlob.size, finalBlob.size);
        return { blob: finalBlob, resumedFromBytes };
      }

      await writePartialMediaDownload({
        partialKey: makeCacheKey(ownerUid, messageId),
        ownerUid,
        messageId,
        url,
        mimeType: mimeType || chunkBlob.type || 'application/octet-stream',
        totalBytes,
        bytesReceived: offset,
        chunks,
        updatedAt: Date.now(),
      });

      if (totalBytes) {
        onProgress?.(
          Math.min(99, Math.round((offset / totalBytes) * 100)),
          offset,
          totalBytes
        );
      }
      continue;
    }

    // Transient server error (5xx / 429) — preserve partials for later resume
    return { blob: null, resumedFromBytes };
  }

  return { blob: null, resumedFromBytes };
}

interface DynamicFilesystemPlugin {
  writeFile?: (options: {
    path: string;
    data: string;
    directory?: string;
    recursive?: boolean;
  }) => Promise<{ uri?: string }>;
  getUri?: (options: {
    path: string;
    directory?: string;
  }) => Promise<{ uri?: string }>;
  deleteFile?: (options: { path: string; directory?: string }) => Promise<void>;
}

interface DynamicScreenSecurityPlugin {
  saveMediaToDownloads?: (options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }) => Promise<{ saved?: boolean; location?: string }>;
}

interface DynamicSharePlugin {
  share?: (options: {
    title?: string;
    text?: string;
    url?: string;
    files?: string[];
    dialogTitle?: string;
  }) => Promise<unknown>;
}

interface DynamicMediaScannerPlugin {
  scanFile?: (options: { path: string; mimeType?: string }) => Promise<unknown>;
}

interface DynamicPdfDownloadPlugin {
  deleteSavedFile?: (options: {
    fileName?: string;
    cacheFileName?: string;
    category?: string;
  }) => Promise<unknown>;
}

/**
 * Deletes a message's locally downloaded/cached media from:
 * 1) IndexedDB `media_cache` + `fdc_restored_messages_v1`
 * 2) IndexedDB `partial_media_chunks` (resumable download queue)
 * 3) Browser Cache Storage (matching mediaUrl)
 * 4) Native Capacitor Filesystem / PdfDownload plugin cache & saved files (if registered)
 */
export async function deleteMessageDeviceMedia(
  ownerUid: string,
  messageId: string,
  mediaUrl?: string | null
): Promise<{ removedLocalCache: boolean; attemptedNativeDelete: boolean }> {
  if (!ownerUid || !messageId) {
    return { removedLocalCache: false, attemptedNativeDelete: false };
  }

  const existingRecord = await getCachedMedia(ownerUid, messageId);
  await deleteCachedMedia(ownerUid, messageId);
  await deletePartialMediaDownload(ownerUid, messageId);

  // Best-effort Cache API cleanup (PWA / service worker caches)
  if (mediaUrl && typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cacheNames = await window.caches.keys();
      await Promise.allSettled(
        cacheNames.map(async (name) => {
          const cache = await window.caches.open(name);
          await cache.delete(mediaUrl, { ignoreSearch: false });
        })
      );
    } catch {
      // non-fatal
    }
  }

  const registry = readDownloadedDeviceMediaMap(ownerUid);
  const savedEntry = registry[messageId];
  let attemptedNativeDelete = false;

  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const capWindow = window as unknown as {
      Capacitor?: {
        Plugins?: {
          Filesystem?: DynamicFilesystemPlugin;
          PdfDownload?: DynamicPdfDownloadPlugin;
        };
      };
    };
    const fsPlugin = capWindow.Capacitor?.Plugins?.Filesystem;
    const pdfPlugin = capWindow.Capacitor?.Plugins?.PdfDownload;

    if (savedEntry) {
      const candidatePaths = [
        savedEntry.nativePath,
        savedEntry.cacheFileName,
        savedEntry.fileName
          ? `FamilyDeenChat/${savedEntry.fileName}`
          : undefined,
        savedEntry.fileName,
      ].filter((p): p is string => Boolean(p && p.trim()));

      if (fsPlugin?.deleteFile && candidatePaths.length > 0) {
        attemptedNativeDelete = true;
        const dirs = ['CACHE', 'DATA', 'DOCUMENTS', 'EXTERNAL_STORAGE'];
        for (const path of candidatePaths) {
          for (const directory of dirs) {
            try {
              await fsPlugin.deleteFile({ path, directory });
            } catch {
              // ignore missing path in specific directory
            }
          }
        }
      }

      if (pdfPlugin?.deleteSavedFile) {
        attemptedNativeDelete = true;
        try {
          await pdfPlugin.deleteSavedFile({
            fileName: savedEntry.fileName,
            cacheFileName: savedEntry.cacheFileName,
            category: savedEntry.category,
          });
        } catch {
          // non-fatal
        }
      }
    }
  }

  if (savedEntry) {
    delete registry[messageId];
    writeDownloadedDeviceMediaMap(ownerUid, registry);
  }

  return {
    removedLocalCache: Boolean(existingRecord || savedEntry),
    attemptedNativeDelete,
  };
}

function isVideoMessageEntry(msg: Partial<ChatMessage> | null | undefined): boolean {
  if (!msg) return false;
  const path = (msg.media_path || '').toLowerCase();
  const url = (msg.media_url || '').toLowerCase();
  if (
    path.includes('/voice-') ||
    path.startsWith('voice-') ||
    path.includes('/doc-') ||
    path.startsWith('doc-')
  ) {
    return false;
  }
  if (path.includes('/video-') || path.startsWith('video-')) return true;
  if (url.includes('/video-')) return true;
  return /\.(mp4|mov|m4v|3gp)(\?|$)/i.test(path || url);
}

export function isExpired24hVideoMessage(
  msg: Partial<ChatMessage> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!msg || !isVideoMessageEntry(msg)) return false;
  if (msg.media_expires_at) {
    const expMs = new Date(msg.media_expires_at).getTime();
    if (Number.isFinite(expMs) && expMs <= nowMs) return true;
  }
  if (msg.created_at) {
    const createdMs = new Date(msg.created_at).getTime();
    if (Number.isFinite(createdMs) && nowMs - createdMs >= LOCAL_VIDEO_TTL_MS) {
      return true;
    }
  }
  return false;
}

/**
 * 24-hour expiry cleanup sweep across:
 * 1) IndexedDB `media_cache` (MEDIA_STORE)
 * 2) IndexedDB `fdc_restored_messages_v1` (RESTORED_MESSAGES_STORE)
 * 3) IndexedDB `partial_media_chunks` (PARTIAL_STORE)
 * 4) `localStorage` downloaded media registry (`DOWNLOADED_DEVICE_MEDIA_PREFIX`)
 */
export async function purgeExpiredLocalVideoCache(
  ownerUid: string,
  knownMessages?: ChatMessage[]
): Promise<{ removedCount: number; removedMessageIds: string[] }> {
  if (!ownerUid) {
    return { removedCount: 0, removedMessageIds: [] };
  }

  const nowMs = Date.now();
  const msgById = new Map<string, ChatMessage>();
  if (Array.isArray(knownMessages)) {
    for (const m of knownMessages) {
      if (m?.id) msgById.set(m.id, m);
    }
  }

  const expiredTargetMap = new Map<string, string | null | undefined>();
  const db = await openLocalDb();

  if (db) {
    try {
      const storeNames: string[] = [MEDIA_STORE, RESTORED_MESSAGES_STORE];
      if (db.objectStoreNames.contains(PARTIAL_STORE)) {
        storeNames.push(PARTIAL_STORE);
      }
      const tx = db.transaction(storeNames, 'readonly');

      const [mediaRows, restoredRows, partialRows] = await Promise.all([
        idbRequestToPromise(
          tx.objectStore(MEDIA_STORE).index('by_owner').getAll(ownerUid)
        ) as Promise<CachedMediaRecord[]>,
        idbRequestToPromise(
          tx
            .objectStore(RESTORED_MESSAGES_STORE)
            .index('by_owner')
            .getAll(ownerUid)
        ) as Promise<RestoredMessageRecord[]>,
        db.objectStoreNames.contains(PARTIAL_STORE)
          ? (idbRequestToPromise(
              tx.objectStore(PARTIAL_STORE).index('by_owner').getAll(ownerUid)
            ) as Promise<PartialMediaChunkRecord[]>)
          : Promise.resolve([] as PartialMediaChunkRecord[]),
      ]);

      if (Array.isArray(restoredRows)) {
        for (const r of restoredRows) {
          if (r?.message?.id && !msgById.has(r.message.id)) {
            msgById.set(r.message.id, r.message);
          }
          if (!r?.message?.id) continue;
          const isVideoRestored =
            isVideoMessageEntry(r.message) ||
            (Array.isArray(mediaRows) &&
              mediaRows.some(
                (m) => m.messageId === r.message.id && m.kind === 'video'
              ));
          if (!isVideoRestored) continue;
          if (
            isExpired24hVideoMessage(r.message, nowMs) ||
            nowMs - (r.restoredAt || 0) >= LOCAL_VIDEO_TTL_MS
          ) {
            expiredTargetMap.set(r.message.id, r.message.media_url);
          }
        }
      }

      if (Array.isArray(mediaRows)) {
        for (const rec of mediaRows) {
          if (!rec?.messageId || rec.kind !== 'video') continue;
          const matchedMsg = msgById.get(rec.messageId);
          const expiredByTime =
            nowMs - (rec.cachedAt || 0) >= LOCAL_VIDEO_TTL_MS;
          const expiredByMsg = matchedMsg
            ? isExpired24hVideoMessage(matchedMsg, nowMs)
            : false;
          if (expiredByTime || expiredByMsg) {
            expiredTargetMap.set(rec.messageId, matchedMsg?.media_url);
          }
        }
      }

      if (Array.isArray(partialRows)) {
        for (const partial of partialRows) {
          if (!partial?.messageId) continue;
          const matchedMsg = msgById.get(partial.messageId);
          const isVideoPartial =
            /^video\//i.test(partial.mimeType || '') ||
            /(?:^|\/)video-|\.(?:mp4|mov|m4v|3gp)(?:\?|$)/i.test(
              partial.url || ''
            ) ||
            isVideoMessageEntry(matchedMsg);
          if (!isVideoPartial) continue;
          const expiredByTime =
            nowMs - (partial.updatedAt || 0) >= LOCAL_VIDEO_TTL_MS;
          const expiredByMsg = matchedMsg
            ? isExpired24hVideoMessage(matchedMsg, nowMs)
            : false;
          if (expiredByTime || expiredByMsg) {
            expiredTargetMap.set(
              partial.messageId,
              matchedMsg?.media_url || partial.url
            );
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  const registry = readDownloadedDeviceMediaMap(ownerUid);
  let registryChanged = false;
  for (const [messageId, entry] of Object.entries(registry)) {
    if (!entry) continue;
    const isVideoEntry =
      entry.category === 'video' ||
      /\.(mp4|mov|m4v|3gp)$/i.test(entry.fileName || '');
    if (!isVideoEntry) continue;
    const matchedMsg = msgById.get(messageId);
    const expiredBySavedAt = nowMs - (entry.savedAt || 0) >= LOCAL_VIDEO_TTL_MS;
    const expiredByMsg = matchedMsg
      ? isExpired24hVideoMessage(matchedMsg, nowMs)
      : false;
    if (expiredBySavedAt || expiredByMsg) {
      expiredTargetMap.set(messageId, matchedMsg?.media_url);
      delete registry[messageId];
      registryChanged = true;
    }
  }
  if (registryChanged) {
    writeDownloadedDeviceMediaMap(ownerUid, registry);
  }

  const removedMessageIds: string[] = [];
  for (const [messageId, mediaUrl] of expiredTargetMap.entries()) {
    await deleteMessageDeviceMedia(ownerUid, messageId, mediaUrl);
    await deleteCachedMedia(ownerUid, messageId);
    await deletePartialMediaDownload(ownerUid, messageId);
    removedMessageIds.push(messageId);
  }

  return {
    removedCount: removedMessageIds.length,
    removedMessageIds,
  };
}

function normalizePureBase64Payload(raw: string): string {
  if (!raw) return '';
  const commaIdx = raw.indexOf(',');
  const afterHeader =
    commaIdx >= 0 && raw.slice(0, commaIdx).toLowerCase().includes('base64')
      ? raw.slice(commaIdx + 1)
      : commaIdx >= 0 && raw.startsWith('data:')
        ? raw.slice(commaIdx + 1)
        : raw;
  // Strip any whitespace/line breaks and normalize URL-safe base64 characters
  let cleaned = afterHeader
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (!cleaned) return '';
  // Validate standard base64 alphabet before padding
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    return '';
  }
  const mod = cleaned.length % 4;
  if (mod === 1) return '';
  if (mod === 2) cleaned += '==';
  else if (mod === 3) cleaned += '=';
  return cleaned;
}

function arrayBufferToPureBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) return '';
  // Chunk size must be a multiple of 3 so intermediate btoa() calls never add '=' padding
  const chunkSize = 32766;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.byteLength);
    let binary = '';
    for (let i = offset; i < end; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    parts.push(btoa(binary));
  }
  return parts.join('');
}

/**
 * Converts any media Blob into a clean, pure RFC-4648 base64 string (WITHOUT the
 * `data:...;base64,` prefix or whitespace) using `FileReader.readAsDataURL(blob)`
 * with an automatic chunked `ArrayBuffer` fallback so native Android plugins never
 * reject the payload with "Invalid base64 file payload.".
 */
export async function blobToPureBase64(blob: Blob): Promise<string> {
  if (!(blob instanceof Blob) || blob.size <= 0) {
    throw new Error('Media file is empty or unavailable.');
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.length > 0) {
          resolve(reader.result);
        } else {
          reject(new Error('Empty FileReader result'));
        }
      };
      reader.onerror = () =>
        reject(reader.error || new Error('FileReader failed to read blob'));
      reader.readAsDataURL(blob);
    });
    const pure = normalizePureBase64Payload(dataUrl);
    if (pure.length > 0) {
      return pure;
    }
  } catch {
    // Fall through to ArrayBuffer chunked base64 encoder
  }

  const buffer = await blob.arrayBuffer();
  const fallbackBase64 = arrayBufferToPureBase64(buffer);
  if (!fallbackBase64) {
    throw new Error('Could not encode media file for saving.');
  }
  return fallbackBase64;
}

function sanitizeDownloadFileName(rawName: string, fallback: string): string {
  const trimmed = (rawName || '').trim() || fallback;
  const cleaned = trimmed
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export interface SaveMediaBlobToDeviceOptions {
  blob: Blob;
  fileName: string;
  mimeType?: string;
  category: 'photo' | 'video' | 'audio' | 'pdf' | 'document';
  showBanner?: boolean;
}

export interface SaveMediaBlobToDeviceResult {
  ok: boolean;
  cancelled?: boolean;
  mode: 'native' | 'web' | 'share';
  fileName: string;
  folderLabel: string;
  cacheFileName?: string;
  nativePath?: string;
  savedToPublic: boolean;
  canOpen: boolean;
  error?: string;
}

function triggerWebBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignore
    }
    anchor.remove();
  }, 2000);
}

/**
 * Reliable manual download helper for photos, videos, voice notes & PDFs.
 * Always passes PURE base64 (stripped of `data:...;base64,`) to native Android
 * storage plugins (`PdfDownload` MediaStore -> Capacitor `Filesystem.writeFile`
 * into Downloads/Documents + MediaScanner -> `ScreenSecurity` -> Share-Save sheet),
 * with standard `<a download>` on Web browsers.
 */
export async function saveMediaBlobToDeviceDownloads(
  options: SaveMediaBlobToDeviceOptions
): Promise<SaveMediaBlobToDeviceResult> {
  const { blob, category, showBanner = true } = options;
  const defaultExt =
    category === 'photo'
      ? 'jpg'
      : category === 'video'
        ? 'mp4'
        : category === 'pdf'
          ? 'pdf'
          : category === 'audio'
            ? 'm4a'
            : 'bin';
  const defaultMime =
    category === 'photo'
      ? 'image/jpeg'
      : category === 'video'
        ? 'video/mp4'
        : category === 'pdf'
          ? 'application/pdf'
          : category === 'audio'
            ? 'audio/webm'
            : 'application/octet-stream';

  const safeName = sanitizeDownloadFileName(
    options.fileName,
    `FamilyDeenChat_${category}_${Date.now()}.${defaultExt}`
  );
  // Strip ";codecs=..." suffix because Android MediaStore rejects parameterized MIME types
  const resolvedMime =
    (options.mimeType || blob.type || '')
      .split(';')[0]
      .trim()
      .toLowerCase() || defaultMime;

  if (!(blob instanceof Blob) || blob.size <= 0) {
    return {
      ok: false,
      mode: Capacitor.isNativePlatform() ? 'native' : 'web',
      fileName: safeName,
      folderLabel: 'Downloads',
      savedToPublic: false,
      canOpen: false,
      error: 'Media file is empty or unavailable.',
    };
  }

  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    let pureBase64: string;
    try {
      pureBase64 = await blobToPureBase64(blob);
    } catch (err) {
      return {
        ok: false,
        mode: 'native',
        fileName: safeName,
        folderLabel: 'Downloads/FamilyDeenChat',
        savedToPublic: false,
        canOpen: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not prepare media file for download.',
      };
    }

    let lastError: string | undefined;

    // 1. Primary native MediaStore saver (`PdfDownload.saveFileToPublicStorage`)
    // Receives PURE base64 (never a `data:...;base64,` URL) so Android Base64.decode succeeds.
    if (isNativePdfDownloadAvailable()) {
      try {
        const res = await saveFileToPublicStorage(pureBase64, safeName, {
          mimeType: resolvedMime,
          category,
          showToast: false,
        });
        if (res.ok) {
          const finalName = res.fileName || safeName;
          const savedToPublic = res.savedToPublic !== false;
          const folderLabel =
            res.folderLabel ||
            (savedToPublic
              ? category === 'photo'
                ? 'Pictures/FamilyDeenChat'
                : 'Downloads/FamilyDeenChat'
              : 'App Storage');
          if (showBanner) {
            publishSavedDownloadBanner({
              fileName: finalName,
              category: res.category || category,
              mimeType: res.mimeType || resolvedMime,
              mode: 'native',
              savedToPublic,
              folderLabel,
              sizeBytes: res.bytesWritten || blob.size,
              cacheFileName: res.cacheFileName,
              canOpen: Boolean(res.canOpen && res.cacheFileName),
            });
          }
          return {
            ok: true,
            mode: 'native',
            fileName: finalName,
            folderLabel,
            cacheFileName: res.cacheFileName,
            nativePath: res.location,
            savedToPublic,
            canOpen: Boolean(res.canOpen && res.cacheFileName),
          };
        }
        lastError = res.error;
      } catch (err) {
        lastError =
          err instanceof Error ? err.message : 'Native MediaStore save failed.';
      }
    }

    const capWindow = window as unknown as {
      Capacitor?: {
        Plugins?: {
          Filesystem?: DynamicFilesystemPlugin;
          ScreenSecurity?: DynamicScreenSecurityPlugin;
          Share?: DynamicSharePlugin;
          MediaScanner?: DynamicMediaScannerPlugin;
        };
      };
    };
    const fsPlugin = capWindow.Capacitor?.Plugins?.Filesystem;
    const screenSecPlugin = capWindow.Capacitor?.Plugins?.ScreenSecurity;
    const sharePlugin = capWindow.Capacitor?.Plugins?.Share;
    const mediaScanner = capWindow.Capacitor?.Plugins?.MediaScanner;

    // 2. Capacitor Filesystem.writeFile -> Downloads / Documents / ExternalStorage / Data
    if (fsPlugin?.writeFile) {
      const targets: Array<{
        directory: string;
        path: string;
        folderLabel: string;
        isPublic: boolean;
      }> = [
        {
          directory: 'DOWNLOADS',
          path: `FamilyDeenChat/${safeName}`,
          folderLabel: 'Downloads/FamilyDeenChat',
          isPublic: true,
        },
        {
          directory: 'EXTERNAL_STORAGE',
          path: `Download/FamilyDeenChat/${safeName}`,
          folderLabel: 'Downloads/FamilyDeenChat',
          isPublic: true,
        },
        {
          directory: 'DOCUMENTS',
          path: `FamilyDeenChat/${safeName}`,
          folderLabel: 'Documents/FamilyDeenChat',
          isPublic: true,
        },
        {
          directory: 'DATA',
          path: `FamilyDeenChat/${safeName}`,
          folderLabel: 'App Storage/FamilyDeenChat',
          isPublic: false,
        },
      ];

      for (const target of targets) {
        try {
          const writeRes = await fsPlugin.writeFile({
            path: target.path,
            data: pureBase64,
            directory: target.directory,
            recursive: true,
          });
          if (mediaScanner?.scanFile && writeRes?.uri) {
            void mediaScanner
              .scanFile({ path: writeRes.uri, mimeType: resolvedMime })
              .catch(() => undefined);
          }
          if (showBanner) {
            publishSavedDownloadBanner({
              fileName: safeName,
              category,
              mimeType: resolvedMime,
              mode: 'native',
              savedToPublic: target.isPublic,
              folderLabel: target.folderLabel,
              sizeBytes: blob.size,
              canOpen: false,
            });
          }
          return {
            ok: true,
            mode: 'native',
            fileName: safeName,
            folderLabel: target.folderLabel,
            nativePath: target.path,
            savedToPublic: target.isPublic,
            canOpen: false,
          };
        } catch (err) {
          lastError =
            err instanceof Error ? err.message : 'Filesystem write failed.';
        }
      }
    }

    // 3. ScreenSecurity.saveMediaToDownloads fallback with PURE base64
    if (screenSecPlugin?.saveMediaToDownloads) {
      try {
        const res = await screenSecPlugin.saveMediaToDownloads({
          base64Data: pureBase64,
          fileName: safeName,
          mimeType: resolvedMime,
        });
        if (res?.saved) {
          const folderLabel =
            category === 'photo'
              ? 'Pictures/FamilyDeenChat'
              : 'Downloads/FamilyDeenChat';
          if (showBanner) {
            publishSavedDownloadBanner({
              fileName: safeName,
              category,
              mimeType: resolvedMime,
              mode: 'native',
              savedToPublic: true,
              folderLabel,
              sizeBytes: blob.size,
              canOpen: false,
            });
          }
          return {
            ok: true,
            mode: 'native',
            fileName: safeName,
            folderLabel,
            nativePath: res.location,
            savedToPublic: true,
            canOpen: false,
          };
        }
      } catch (err) {
        lastError =
          err instanceof Error ? err.message : 'Native download helper failed.';
      }
    }

    // 4. Native Share-Save fallback (Capacitor Cache + Share plugin or Web Share API)
    if (fsPlugin?.writeFile && sharePlugin?.share) {
      try {
        const cachePath = `share_tmp/${safeName}`;
        const written = await fsPlugin.writeFile({
          path: cachePath,
          data: pureBase64,
          directory: 'CACHE',
          recursive: true,
        });
        const uri =
          written?.uri ||
          (fsPlugin.getUri
            ? (await fsPlugin.getUri({ path: cachePath, directory: 'CACHE' }))
                ?.uri
            : undefined);
        if (uri) {
          await sharePlugin.share({
            title: safeName,
            url: uri,
            files: [uri],
            dialogTitle: `Save ${safeName}`,
          });
          return {
            ok: true,
            mode: 'share',
            fileName: safeName,
            folderLabel: 'Downloads',
            nativePath: cachePath,
            savedToPublic: true,
            canOpen: false,
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/cancel/i.test(msg)) {
          return {
            ok: false,
            cancelled: true,
            mode: 'share',
            fileName: safeName,
            folderLabel: 'Downloads',
            savedToPublic: false,
            canOpen: false,
            error: 'Download cancelled.',
          };
        }
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      typeof File !== 'undefined'
    ) {
      try {
        const file = new File([blob], safeName, { type: resolvedMime });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: safeName });
          return {
            ok: true,
            mode: 'share',
            fileName: safeName,
            folderLabel: 'Downloads',
            savedToPublic: true,
            canOpen: false,
          };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {
            ok: false,
            cancelled: true,
            mode: 'share',
            fileName: safeName,
            folderLabel: 'Downloads',
            savedToPublic: false,
            canOpen: false,
            error: 'Download cancelled.',
          };
        }
      }
    }

    return {
      ok: false,
      mode: 'native',
      fileName: safeName,
      folderLabel: 'Downloads/FamilyDeenChat',
      savedToPublic: false,
      canOpen: false,
      error: lastError || 'Could not save file to phone storage.',
    };
  }

  // Web / Desktop browser download
  triggerWebBlobDownload(blob, safeName);
  if (showBanner) {
    publishSavedDownloadBanner({
      fileName: safeName,
      category,
      mimeType: resolvedMime,
      mode: 'web',
      savedToPublic: true,
      folderLabel: 'Downloads',
      sizeBytes: blob.size,
      blob,
    });
  }
  return {
    ok: true,
    mode: 'web',
    fileName: safeName,
    folderLabel: 'Downloads',
    savedToPublic: true,
    canOpen: true,
  };
}

// ---------------------------------------------------------------------------
// Lightweight in-memory video first-frame poster cache (prevents Android WebView
// black-and-white default play-icon box on chat bubble <video> players).
// ---------------------------------------------------------------------------
const MAX_VIDEO_POSTER_CACHE = 60;
const videoPosterMemoryCache = new Map<string, string>();
const videoPosterInFlight = new Map<string, Promise<string | null>>();
const videoDurationMemoryCache = new Map<string, number>();

export function getCachedVideoPoster(cacheId: string): string | null {
  if (!cacheId) return null;
  return videoPosterMemoryCache.get(cacheId) || null;
}

export function getCachedVideoDuration(cacheId: string): number | null {
  if (!cacheId) return null;
  const val = videoDurationMemoryCache.get(cacheId);
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

export function setCachedVideoDuration(cacheId: string, seconds: number): void {
  if (!cacheId || !Number.isFinite(seconds) || seconds <= 0) return;
  if (videoDurationMemoryCache.has(cacheId)) {
    videoDurationMemoryCache.delete(cacheId);
  }
  videoDurationMemoryCache.set(cacheId, seconds);
  while (videoDurationMemoryCache.size > MAX_VIDEO_POSTER_CACHE * 2) {
    const oldestKey = videoDurationMemoryCache.keys().next().value;
    if (!oldestKey) break;
    videoDurationMemoryCache.delete(oldestKey);
  }
}

export function formatCompactVideoDuration(
  seconds?: number | null
): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const rounded = Math.max(1, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatWhatsAppFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024) return `${Math.max(1, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${Math.max(1, Math.round(kb))} kB`;
  }
  const mb = kb / 1024;
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

const MAX_REMOTE_SIZE_CACHE = 160;
const remoteMediaSizeCache = new Map<string, number>();
const remoteMediaSizeInFlight = new Map<string, Promise<number | null>>();

export function getCachedRemoteMediaSize(cacheId: string): number | null {
  if (!cacheId) return null;
  const val = remoteMediaSizeCache.get(cacheId);
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

function rememberRemoteMediaSize(cacheId: string, bytes: number): void {
  if (!cacheId || !Number.isFinite(bytes) || bytes <= 0) return;
  if (remoteMediaSizeCache.has(cacheId)) {
    remoteMediaSizeCache.delete(cacheId);
  }
  remoteMediaSizeCache.set(cacheId, bytes);
  while (remoteMediaSizeCache.size > MAX_REMOTE_SIZE_CACHE) {
    const oldestKey = remoteMediaSizeCache.keys().next().value;
    if (!oldestKey) break;
    remoteMediaSizeCache.delete(oldestKey);
  }
}

/**
 * Lightweight probe for remote media byte size (`HEAD` Content-Length, with a
 * 1-byte `Range: bytes=0-0` Content-Range fallback) so uncached incoming bubbles
 * can display WhatsApp-style pills like `↓ 76 kB` / `↓ 1.2 MB` without downloading.
 */
export function probeRemoteMediaSizeBytes(
  cacheId: string,
  url: string
): Promise<number | null> {
  if (!cacheId || !url || !/^https?:\/\//i.test(url)) {
    return Promise.resolve(null);
  }
  const cached = getCachedRemoteMediaSize(cacheId);
  if (cached !== null) return Promise.resolve(cached);

  const pending = remoteMediaSizeInFlight.get(cacheId);
  if (pending) return pending;

  const cleanUrl = stripVideoPreviewFragment(url);
  const job = (async (): Promise<number | null> => {
    try {
      const headResp = await fetch(cleanUrl, { method: 'HEAD', mode: 'cors' });
      if (headResp.ok) {
        const len = Number(headResp.headers.get('content-length') || '0');
        if (Number.isFinite(len) && len > 0) {
          rememberRemoteMediaSize(cacheId, len);
          return len;
        }
      }
    } catch {
      // Fall through to 1-byte Range probe
    }

    try {
      const rangeResp = await fetch(cleanUrl, {
        method: 'GET',
        mode: 'cors',
        headers: { Range: 'bytes=0-0' },
      });
      const contentRange = rangeResp.headers.get('content-range');
      if (contentRange) {
        const parsed = parseContentRangeTotal(contentRange);
        if (parsed?.total && parsed.total > 0) {
          rememberRemoteMediaSize(cacheId, parsed.total);
          return parsed.total;
        }
      }
      const len = Number(rangeResp.headers.get('content-length') || '0');
      if (rangeResp.status === 200 && Number.isFinite(len) && len > 0) {
        rememberRemoteMediaSize(cacheId, len);
        return len;
      }
    } catch {
      // Silent best-effort failure
    }
    return null;
  })().finally(() => {
    remoteMediaSizeInFlight.delete(cacheId);
  });

  remoteMediaSizeInFlight.set(cacheId, job);
  return job;
}

export function setCachedVideoPoster(cacheId: string, dataUrl: string): void {
  if (!cacheId || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  if (videoPosterMemoryCache.has(cacheId)) {
    videoPosterMemoryCache.delete(cacheId);
  }
  videoPosterMemoryCache.set(cacheId, dataUrl);
  while (videoPosterMemoryCache.size > MAX_VIDEO_POSTER_CACHE) {
    const oldestKey = videoPosterMemoryCache.keys().next().value;
    if (!oldestKey) break;
    videoPosterMemoryCache.delete(oldestKey);
  }
}

export function buildVideoPreviewSrc(url: string): string {
  if (!url) return '';
  if (url.includes('#')) return url;
  return `${url}#t=0.1`;
}

export function stripVideoPreviewFragment(url: string): string {
  if (!url) return '';
  return url.replace(/#t=[^#]*$/i, '');
}

/**
 * Extracts a crisp JPEG first-frame thumbnail from a local `blob:` or CORS-enabled
 * `https:` video URL using an offscreen muted `<video>` + `<canvas>`.
 * Resolves to `null` silently on CORS/codec restrictions (caller still gets `#t=0.1`).
 */
export function captureVideoFirstFramePoster(
  cacheId: string,
  videoUrl: string,
  maxWidth = 480
): Promise<string | null> {
  if (typeof document === 'undefined' || !cacheId || !videoUrl) {
    return Promise.resolve(null);
  }
  const existing = videoPosterMemoryCache.get(cacheId);
  if (existing) return Promise.resolve(existing);

  const pending = videoPosterInFlight.get(cacheId);
  if (pending) return pending;

  const cleanUrl = stripVideoPreviewFragment(videoUrl);
  const job = new Promise<string | null>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    if (/^https?:\/\//i.test(cleanUrl)) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    let seekAttempted = false;
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
    };
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      cleanup();
      if (result) {
        setCachedVideoPoster(cacheId, result);
      }
      resolve(result);
    };

    const drawCurrentFrame = (): string | null => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return null;
      try {
        const scale = vw > maxWidth ? maxWidth / vw : 1;
        const cw = Math.max(1, Math.round(vw * scale));
        const ch = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(video, 0, 0, cw, ch);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
        return dataUrl && dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length > 200
          ? dataUrl
          : null;
      } catch {
        // Canvas tainted by CORS or WebView hardware decoder unavailable
        return null;
      }
    };

    const timerId = window.setTimeout(() => {
      finish(drawCurrentFrame());
    }, 6500);

    video.onloadedmetadata = () => {
      if (settled) return;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (dur > 0) {
        setCachedVideoDuration(cacheId, dur);
      }
      const targetTime = dur > 0.25 ? 0.1 : dur > 0.05 ? dur * 0.2 : 0;
      if (targetTime > 0 && !seekAttempted) {
        seekAttempted = true;
        try {
          video.currentTime = targetTime;
        } catch {
          const frame = drawCurrentFrame();
          if (frame) finish(frame);
        }
      }
    };

    video.onseeked = () => {
      finish(drawCurrentFrame());
    };

    video.onloadeddata = () => {
      if (settled) return;
      if (!seekAttempted) {
        const frame = drawCurrentFrame();
        if (frame) finish(frame);
      }
    };

    video.onerror = () => {
      finish(null);
    };

    try {
      video.src = cleanUrl;
      video.load();
    } catch {
      finish(null);
    }
  }).finally(() => {
    videoPosterInFlight.delete(cacheId);
  });

  videoPosterInFlight.set(cacheId, job);
  return job;
}

