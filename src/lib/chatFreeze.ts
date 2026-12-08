/**
 * User-scoped 6-digit PIN Chat List Lock ("Transparent Bubble Guard")
 * - Salted SHA-256 hashing (Web Crypto `crypto.subtle` with pure-TS fallback for non-secure dev contexts)
 * - Dual persistence: `localStorage` (instant sync boot) + `IndexedDB` (survives Android WebView cache evictions)
 * - Gentle MX-Player style bubble/marimba Web Audio synthesizer (zero external assets)
 */

export interface ChatFreezeRecord {
  version: 1;
  enabled: boolean;
  saltHex: string;
  pinHashHex: string;
  updatedAt: number;
}

const LS_PREFIX = 'fdc_chat_freeze_v1:';
const IDB_NAME = 'fdc_chat_freeze_db_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'freeze_state';
const HASH_ROUNDS = 4096;
const HASH_DOMAIN = 'fdc:chat-freeze-pin:v1:';

function lsKeyForUser(userId: string): string {
  return `${LS_PREFIX}${userId}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function generateSaltHex(byteLen = 16): string {
  const buf = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < byteLen; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

/**
 * Pure TypeScript SHA-256 fallback used ONLY when Web Crypto `crypto.subtle`
 * is unavailable (e.g. plain HTTP LAN testing). In HTTPS / Capacitor WebView,
 * hardware-accelerated `crypto.subtle.digest('SHA-256', ...)` always runs.
 */
function sha256FallbackBytes(input: Uint8Array): Uint8Array {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

async function computeSaltedPinHash(
  userId: string,
  saltHex: string,
  pin: string
): Promise<string> {
  const encoder = new TextEncoder();
  const seed = encoder.encode(`${HASH_DOMAIN}${userId}:${saltHex}:${pin}`);
  const hasSubtle =
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle) &&
    typeof crypto.subtle.digest === 'function';

  if (hasSubtle) {
    let digest = new Uint8Array(await crypto.subtle.digest('SHA-256', seed));
    for (let i = 1; i < HASH_ROUNDS; i += 1) {
      const nextInput = new Uint8Array(digest.length + seed.length);
      nextInput.set(digest, 0);
      nextInput.set(seed, digest.length);
      digest = new Uint8Array(await crypto.subtle.digest('SHA-256', nextInput));
    }
    return bytesToHex(digest);
  }

  let digest = sha256FallbackBytes(seed);
  for (let i = 1; i < HASH_ROUNDS; i += 1) {
    const nextInput = new Uint8Array(digest.length + seed.length);
    nextInput.set(digest, 0);
    nextInput.set(seed, digest.length);
    digest = sha256FallbackBytes(nextInput);
  }
  return bytesToHex(digest);
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseRecord(raw: unknown): ChatFreezeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ChatFreezeRecord>;
  if (typeof obj.enabled !== 'boolean') return null;
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt)) {
    return null;
  }
  const saltHex = typeof obj.saltHex === 'string' ? obj.saltHex : '';
  const pinHashHex = typeof obj.pinHashHex === 'string' ? obj.pinHashHex : '';
  // Guard against corrupted "enabled: true" record with missing PIN hash
  if (obj.enabled && (!saltHex || !pinHashHex)) {
    return null;
  }
  return {
    version: 1,
    enabled: obj.enabled,
    saltHex,
    pinHashHex,
    updatedAt: obj.updatedAt,
  };
}

function readFromLocalStorage(userId: string): ChatFreezeRecord | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(lsKeyForUser(userId));
    if (!raw) return null;
    return parseRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeToLocalStorage(userId: string, record: ChatFreezeRecord): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(lsKeyForUser(userId), JSON.stringify(record));
  } catch {
    // ignore storage quota errors
  }
}

function openFreezeIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !window.indexedDB) {
        resolve(null);
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIndexedDb(
  userId: string
): Promise<ChatFreezeRecord | null> {
  const db = await openFreezeIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(userId);
      getReq.onsuccess = () => {
        resolve(parseRecord(getReq.result));
      };
      getReq.onerror = () => resolve(null);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(null);
    }
  });
}

async function writeToIndexedDb(
  userId: string,
  record: ChatFreezeRecord
): Promise<void> {
  const db = await openFreezeIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, userId);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
      tx.onabort = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    }
  });
}

/**
 * Synchronous initial check from localStorage to prevent any unlocked flash on reload.
 */
export function readChatFreezeEnabledSync(
  userId: string | null | undefined
): boolean {
  if (!userId) return false;
  const rec = readFromLocalStorage(userId);
  return Boolean(rec?.enabled);
}

/**
 * Loads the latest user-scoped Chat Freeze record across both localStorage & IndexedDB,
 * healing whichever store is missing or older.
 */
export async function loadChatFreezeRecord(
  userId: string | null | undefined
): Promise<ChatFreezeRecord | null> {
  if (!userId) return null;
  const lsRec = readFromLocalStorage(userId);
  const idbRec = await readFromIndexedDb(userId);

  if (!lsRec && !idbRec) return null;

  let winner: ChatFreezeRecord;
  if (lsRec && !idbRec) {
    winner = lsRec;
    await writeToIndexedDb(userId, winner);
  } else if (!lsRec && idbRec) {
    winner = idbRec;
    writeToLocalStorage(userId, winner);
  } else if (lsRec!.updatedAt >= idbRec!.updatedAt) {
    winner = lsRec!;
    if (lsRec!.updatedAt > idbRec!.updatedAt) {
      await writeToIndexedDb(userId, winner);
    }
  } else {
    winner = idbRec!;
    writeToLocalStorage(userId, winner);
  }

  return winner;
}

export async function enableChatFreezeWithPin(
  userId: string,
  rawPin: string
): Promise<{ ok: boolean; error?: string }> {
  const pin = rawPin.replace(/\D/g, '');
  if (pin.length !== 6) {
    return {
      ok: false,
      error: 'Please enter an exact 6-digit PIN (numbers only).',
    };
  }
  const saltHex = generateSaltHex(16);
  const pinHashHex = await computeSaltedPinHash(userId, saltHex, pin);
  const record: ChatFreezeRecord = {
    version: 1,
    enabled: true,
    saltHex,
    pinHashHex,
    updatedAt: Date.now(),
  };
  writeToLocalStorage(userId, record);
  await writeToIndexedDb(userId, record);
  return { ok: true };
}

export async function verifyAndDisableChatFreeze(
  userId: string,
  rawPin: string
): Promise<{ ok: boolean; error?: string }> {
  const pin = rawPin.replace(/\D/g, '');
  if (pin.length !== 6) {
    return {
      ok: false,
      error: 'Unlock karne ke liye 6-digit PIN daalein.',
    };
  }
  const existing = await loadChatFreezeRecord(userId);
  if (!existing || !existing.enabled) {
    return { ok: true };
  }
  const candidateHash = await computeSaltedPinHash(
    userId,
    existing.saltHex,
    pin
  );
  if (!timingSafeEqualHex(candidateHash, existing.pinHashHex)) {
    return {
      ok: false,
      error: 'Galat PIN hai. Sahi 6-digit PIN daal kar dobara try karein.',
    };
  }
  const unlockedRecord: ChatFreezeRecord = {
    version: 1,
    enabled: false,
    saltHex: '',
    pinHashHex: '',
    updatedAt: Date.now(),
  };
  writeToLocalStorage(userId, unlockedRecord);
  await writeToIndexedDb(userId, unlockedRecord);
  return { ok: true };
}

// ── Gentle MX-Player Style Bubble / Marimba Web Audio Synthesizer ──
const PENTATONIC_FREQS = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
];

let sharedBubbleAudioCtx: AudioContext | null = null;
let lastBubbleSoundAt = 0;
let noteCursor = 0;

function getBubbleAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedBubbleAudioCtx || sharedBubbleAudioCtx.state === 'closed') {
      sharedBubbleAudioCtx = new AudioCtx();
    }
    if (sharedBubbleAudioCtx.state === 'suspended') {
      void sharedBubbleAudioCtx.resume().catch(() => undefined);
    }
    return sharedBubbleAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Plays a soft, kid-friendly bubble pop or warm wooden marimba chime.
 * Throttled smoothly so finger dragging sounds musical and never harsh.
 */
export function playGentleBubbleMarimbaSound(kind: 'tap' | 'drag'): void {
  const nowMs = Date.now();
  const minGapMs = kind === 'drag' ? 95 : 40;
  if (nowMs - lastBubbleSoundAt < minGapMs) return;
  lastBubbleSoundAt = nowMs;

  const ctx = getBubbleAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t0 = ctx.currentTime;
    const baseFreq =
      PENTATONIC_FREQS[
        (noteCursor + Math.floor(Math.random() * 2)) % PENTATONIC_FREQS.length
      ];
    noteCursor = (noteCursor + 1) % PENTATONIC_FREQS.length;

    const useBubble = kind === 'drag' ? Math.random() < 0.65 : Math.random() < 0.45;

    if (useBubble) {
      // Soft glossy bubble pop (gentle upward sine chirp)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 0.68, t0);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.24, t0 + 0.09);

      const peak = kind === 'drag' ? 0.045 : 0.075;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.14);
    } else {
      // Warm gentle wooden marimba pluck
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const overGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, t0);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(baseFreq * 2, t0);

      const peak = kind === 'drag' ? 0.04 : 0.068;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);

      overGain.gain.setValueAtTime(0.0001, t0);
      overGain.gain.linearRampToValueAtTime(peak * 0.25, t0 + 0.005);
      overGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + 0.29);
      overtone.stop(t0 + 0.1);
    }
  } catch {
    // ignore Web Audio glitches on muted/restricted devices
  }
}
