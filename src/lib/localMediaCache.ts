import { ChatMessage } from './supabase';

export const AUTO_CACHE_MEDIA_PREFIX = 'fdc_auto_cache_media_';
export const MAX_MEDIA_CACHE_BYTES = 150 * 1024 * 1024; // 150 MB cap
export const MAX_CACHEABLE_ITEM_BYTES = 5 * 1024 * 1024; // 5 MB max per item
export const MEDIA_CACHE_UPDATED_EVENT = 'fdc-media-cache-updated';

const DB_NAME = 'family_deen_chat_local_v1';
const DB_VERSION = 1;
const MEDIA_STORE = 'media_cache';
export const RESTORED_MESSAGES_STORE = 'fdc_restored_messages_v1';

export type CachedMediaKind = 'photo' | 'voice' | 'pdf';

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
}

function getAutoCacheStorageKey(uid: string): string {
  return `${AUTO_CACHE_MEDIA_PREFIX}${uid}`;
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
  try {
    if (enabled) {
      window.localStorage.setItem(getAutoCacheStorageKey(uid), 'true');
    } else {
      window.localStorage.setItem(getAutoCacheStorageKey(uid), 'false');
    }
  } catch {
    // ignore storage quota errors
  }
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

    return Array.isArray(rows)
      ? rows.filter((r) => r.kind !== 'photo' || r.isWatermarked)
      : [];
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
  if (entry.blob.size > MAX_CACHEABLE_ITEM_BYTES) return false;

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
    return { count: 0, totalBytes: 0, restoredMessageCount: 0 };
  }
  const db = await openLocalDb();
  if (!db) {
    return { count: 0, totalBytes: 0, restoredMessageCount: 0 };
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

    return {
      count: validMedia.length,
      totalBytes,
      restoredMessageCount: typeof restoredCount === 'number' ? restoredCount : 0,
    };
  } catch {
    return { count: 0, totalBytes: 0, restoredMessageCount: 0 };
  }
}

export async function clearAllOfflineDataForUser(
  ownerUid: string
): Promise<void> {
  if (!ownerUid) return;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(getAutoCacheStorageKey(ownerUid));
    }
  } catch {
    // ignore
  }

  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction(
      [MEDIA_STORE, RESTORED_MESSAGES_STORE],
      'readwrite'
    );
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

    await idbTxComplete(tx);
    notifyMediaCacheUpdated(ownerUid);
  } catch {
    // non-fatal
  }
}
