import { jsPDF } from 'jspdf';
import {
  ADMIN_ARCHIVES_BUCKET,
  ArchiveMessageRow,
  ChatMessage,
  FamilyProfile,
  fetchArchiveMasterHash,
  fetchArchiveMessagesWindow,
  saveArchiveMasterHash,
  supabase,
} from './supabase';
import {
  hashVaultSecretWithSalt,
  isValidVaultSecret,
  VAULT_SECRET_MIN_LENGTH,
  verifyVaultSecretHash,
} from './securityVault';
import {
  formatCallDurationTimer,
  parseCallHistoryContent,
} from './webrtcCall';
import {
  isNativePdfDownloadAvailable,
  openSavedNativePdf,
  savePdfToDownloads,
} from './capacitorBridge';
import { publishSavedDownloadBanner } from './unifiedDownload';
import {
  ChatMediaCleanupResult,
  cleanupOldChatMedia,
  OldChatMediaPreview,
  previewOldChatMedia,
} from './storageCleanup';

const A4_PX_WIDTH = 1654; // 200 DPI A4 width
const A4_PX_HEIGHT = 2339; // 200 DPI A4 height
const A4_MM_WIDTH = 210;
const A4_MM_HEIGHT = 297;
const PAGE_MARGIN_X = 96;
const CONTENT_WIDTH = A4_PX_WIDTH - PAGE_MARGIN_X * 2;
const HEADER_BOTTOM_Y = 186;
const FOOTER_TOP_Y = A4_PX_HEIGHT - 98;
const INDEX_ROWS_FIRST_PAGE = 11;
const INDEX_ROWS_NEXT_PAGE = 22;

export interface ArchiveMasterPasswordStatus {
  configured: boolean;
  hash: string | null;
  tableMissing: boolean;
}

export interface StagedArchiveItem {
  name: string;
  path: string;
  sizeBytes: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ArchiveGenerationProgress {
  phase:
    | 'fetching'
    | 'resolving_media'
    | 'hashing'
    | 'rendering'
    | 'encrypting'
    | 'uploading';
  label: string;
  percent: number;
}

export interface GeneratedMonthlyArchiveResult {
  blob: Blob;
  fileName: string;
  monthKey: string;
  periodLabel: string;
  sinceIso: string;
  untilIso: string;
  generatedAtUtc: string;
  sha256Seal: string;
  threadCount: number;
  messageCount: number;
  mediaCount: number;
  voiceCount: number;
  pageCount: number;
  usedFallbackLocalCache: boolean;
  rpcMissing: boolean;
  stagedPath: string | null;
  stagedError: string | null;
}

interface CompiledArchiveMessage {
  id: string;
  senderId: string;
  receiverId: string;
  senderName: string;
  receiverName: string;
  createdAt: string;
  formattedTime: string;
  bubbleTime: string;
  bodyText: string;
  kind: 'text' | 'call' | 'image' | 'voice' | 'pdf' | 'deleted';
  voiceDurationSec: number | null;
  imageThumbDataUrl: string | null;
  imageThumbWidth: number;
  imageThumbHeight: number;
  mediaFallbackNote: string | null;
}

interface CompiledArchiveThread {
  pairKey: string;
  pairLabel: string;
  participantAId: string;
  participantBId: string;
  participantAName: string;
  participantBName: string;
  messages: CompiledArchiveMessage[];
  mediaCount: number;
  voiceCount: number;
  startPage: number;
  endPage: number;
}

interface IndexHotspot {
  indexPageNum: number; // 1-based page number
  xPx: number;
  yPx: number;
  wPx: number;
  hPx: number;
  targetPage: number;
}

export function formatArchiveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatArchiveMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.00 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.01) {
    const kb = Math.max(0.1, bytes / 1024);
    return `${kb.toFixed(1)} KB (<0.01 MB)`;
  }
  return `${mb.toFixed(2)} MB`;
}

export interface CustomArchiveWindow {
  sinceIso: string;
  untilIso: string;
  fileName: string;
  monthKey: string;
  periodLabel: string;
}

export function buildPreCleanupArchiveWindow(
  retentionDays: number,
  kind: 'manual' | 'auto' = 'manual'
): CustomArchiveWindow {
  const safeDays = Math.max(1, Math.floor(retentionDays));
  const now = new Date();
  const cutoff = new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000);
  const todayStamp = now.toISOString().slice(0, 10);
  const cutoffStamp = cutoff.toISOString().slice(0, 10);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const fileName =
    kind === 'auto'
      ? `AutoBackup_Over${safeDays}d_${todayStamp}.pdf`
      : `PreCleanup_Over${safeDays}d_${todayStamp}_${hh}${mm}.pdf`;
  return {
    sinceIso: '2020-01-01T00:00:00.000Z',
    untilIso: cutoff.toISOString(),
    fileName,
    monthKey: cutoffStamp.slice(0, 7),
    periodLabel:
      kind === 'auto'
        ? `Auto Pre-Deletion Backup (Older than ${safeDays} Days · up to ${cutoffStamp})`
        : `Pre-Deletion Cleanup Backup (Older than ${safeDays} Days · up to ${cutoffStamp})`,
  };
}

export function getDefaultArchiveMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function buildArchiveWindowFromSelection(options: {
  mode: 'rolling_30d' | 'month';
  monthKey?: string;
}): {
  sinceIso: string;
  untilIso: string;
  fileName: string;
  monthKey: string;
  periodLabel: string;
} {
  if (options.mode === 'month') {
    const raw = (options.monthKey || getDefaultArchiveMonthKey()).trim();
    const match = raw.match(/^(\d{4})-(\d{2})$/);
    if (match) {
      const year = Number(match[1]);
      const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
      const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
      const mm = String(monthIdx + 1).padStart(2, '0');
      const monthDisplay = start.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      return {
        sinceIso: start.toISOString(),
        untilIso: end.toISOString(),
        fileName: `Archive_${year}_${mm}.pdf`,
        monthKey: `${year}-${mm}`,
        periodLabel: `${monthDisplay} (Full Month)`,
      };
    }
  }

  const until = new Date();
  const since = new Date(until.getTime() - 30 * 24 * 60 * 60 * 1000);
  const year = until.getUTCFullYear();
  const mm = String(until.getUTCMonth() + 1).padStart(2, '0');
  return {
    sinceIso: since.toISOString(),
    untilIso: until.toISOString(),
    fileName: `Archive_${year}_${mm}.pdf`,
    monthKey: `${year}-${mm}`,
    periodLabel: `Pre-Deletion 30-Day Window (${since.toISOString().slice(0, 10)} to ${until.toISOString().slice(0, 10)})`,
  };
}

export async function getArchiveMasterPasswordStatus(
  uid?: string | null
): Promise<ArchiveMasterPasswordStatus> {
  const res = await fetchArchiveMasterHash(uid);
  return {
    configured: Boolean(res.hash && res.hash.startsWith('v1$')),
    hash: res.hash,
    tableMissing: res.tableMissing,
  };
}

export async function setArchiveMasterPassword(
  newPassword: string,
  adminId?: string | null
): Promise<{
  ok: boolean;
  hash: string | null;
  tableMissing: boolean;
  error?: string;
}> {
  if (!isValidVaultSecret(newPassword)) {
    return {
      ok: false,
      hash: null,
      tableMissing: false,
      error: `Archive Master Password must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`,
    };
  }
  const hash = await hashVaultSecretWithSalt(newPassword);
  const saved = await saveArchiveMasterHash(hash, adminId);
  return {
    ok: saved.ok,
    hash: saved.ok ? hash : null,
    tableMissing: saved.tableMissing,
    error: saved.error,
  };
}

export async function verifyArchiveMasterPassword(
  candidate: string,
  storedHash: string | null
): Promise<boolean> {
  if (!candidate || !storedHash) return false;
  return verifyVaultSecretHash(candidate, storedHash);
}

const AUTO_ARCHIVE_PWD_KEY_PREFIX = 'fdc_archive_auto_pwd_v1_';
const AUTO_ARCHIVE_30D_DATE_KEY_PREFIX = 'fdc_last_auto30d_pdf_date_v1_';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveLocalArchiveAesKey(
  adminId: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'capacitor://localhost';
  const seed = new TextEncoder().encode(
    `${adminId}::${origin}::fdc-archive-master-v1`
  );
  const baseKey = await crypto.subtle.importKey(
    'raw',
    seed,
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const saltCopy = new Uint8Array(salt.length);
  saltCopy.set(salt);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function hasSavedArchiveMasterPassword(adminId?: string | null): boolean {
  if (!adminId || typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.localStorage.getItem(`${AUTO_ARCHIVE_PWD_KEY_PREFIX}${adminId}`)
    );
  } catch {
    return false;
  }
}

export function clearSavedArchiveMasterPassword(adminId?: string | null): void {
  if (!adminId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${AUTO_ARCHIVE_PWD_KEY_PREFIX}${adminId}`);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Encrypts and stores the verified Super Admin Archive Master Password locally
 * on this device (AES-256-GCM + PBKDF2) so 1-tap cleanup backup and automatic
 * 30-day pre-deletion PDF backups can run seamlessly without plaintext storage.
 */
export async function saveAutoArchivePasswordLocally(
  adminId: string,
  password: string
): Promise<boolean> {
  if (
    !adminId ||
    !isValidVaultSecret(password) ||
    typeof window === 'undefined' ||
    !globalThis.crypto?.subtle
  ) {
    return false;
  }
  try {
    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(salt);
    crypto.getRandomValues(iv);
    const key = await deriveLocalArchiveAesKey(adminId, salt);
    const plaintext = new TextEncoder().encode(password);
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plaintext
    );
    window.localStorage.setItem(
      `${AUTO_ARCHIVE_PWD_KEY_PREFIX}${adminId}`,
      JSON.stringify({
        v: 1,
        s: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        ct: bytesToBase64(new Uint8Array(ciphertext)),
      })
    );
    return true;
  } catch {
    return false;
  }
}

export async function loadSavedArchiveMasterPassword(
  adminId?: string | null
): Promise<string | null> {
  if (
    !adminId ||
    typeof window === 'undefined' ||
    !globalThis.crypto?.subtle
  ) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(
      `${AUTO_ARCHIVE_PWD_KEY_PREFIX}${adminId}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      v?: number;
      s?: string;
      iv?: string;
      ct?: string;
    };
    if (parsed?.v !== 1 || !parsed.s || !parsed.iv || !parsed.ct) return null;
    const salt = base64ToBytes(parsed.s);
    const ivBytes = base64ToBytes(parsed.iv);
    const iv = new Uint8Array(ivBytes.length);
    iv.set(ivBytes);
    const ctBytes = base64ToBytes(parsed.ct);
    const ct = new Uint8Array(ctBytes.length);
    ct.set(ctBytes);
    const key = await deriveLocalArchiveAesKey(adminId, salt);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ct
    );
    const password = new TextDecoder().decode(decrypted);
    return isValidVaultSecret(password) ? password : null;
  } catch {
    return null;
  }
}

function generateRandomOwnerPassword(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function computeSha256Hex(payload: string): Promise<string> {
  const encoded = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

function isPdfMediaUrl(url?: string | null, path?: string | null): boolean {
  const target = `${url || ''} ${path || ''}`.toLowerCase();
  return target.includes('.pdf') || target.includes('/pdf-');
}

function isVoiceMediaUrl(url?: string | null, path?: string | null): boolean {
  const target = `${url || ''} ${path || ''}`.toLowerCase();
  return (
    target.includes('/voice-') ||
    target.includes('voice-note') ||
    /\.(webm|ogg|mp3|m4a|wav|aac)(\?|$)/i.test(target)
  );
}

async function probeVoiceDurationSeconds(
  url: string,
  timeoutMs = 2400
): Promise<number | null> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    let settled = false;
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.crossOrigin = 'anonymous';

    const cleanup = (result: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      try {
        audio.src = '';
      } catch {
        // ignore
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => cleanup(null), timeoutMs);

    audio.onloadedmetadata = () => {
      const dur = audio.duration;
      if (Number.isFinite(dur) && dur > 0) {
        cleanup(Math.round(dur));
      } else {
        cleanup(null);
      }
    };
    audio.onerror = () => cleanup(null);
    audio.src = url;
  });
}

async function loadImageThumbnailDataUrl(
  url: string,
  timeoutMs = 3800
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const cleanup = (
      res: { dataUrl: string; width: number; height: number } | null
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(res);
    };

    const timer = window.setTimeout(() => cleanup(null), timeoutMs);

    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        if (!naturalW || !naturalH) {
          cleanup(null);
          return;
        }
        const maxW = 360;
        const maxH = 240;
        const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
        const targetW = Math.max(40, Math.round(naturalW * scale));
        const targetH = Math.max(40, Math.round(naturalH * scale));
        const off = document.createElement('canvas');
        off.width = targetW;
        off.height = targetH;
        const octx = off.getContext('2d');
        if (!octx) {
          cleanup(null);
          return;
        }
        octx.fillStyle = '#FFFFFF';
        octx.fillRect(0, 0, targetW, targetH);
        octx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = off.toDataURL('image/jpeg', 0.8);
        cleanup({ dataUrl, width: targetW, height: targetH });
      } catch {
        cleanup(null);
      }
    };
    img.onerror = () => cleanup(null);
    img.src = url;
  });
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(limit, Math.max(1, items.length)) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx], idx);
      }
    }
  );
  await Promise.all(runners);
  return results;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawChatBubbleRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tailSide: 'left' | 'right'
) {
  const r = 22;
  const tailR = 6;
  const tl = tailSide === 'left' ? tailR : r;
  const tr = tailSide === 'right' ? tailR : r;
  const br = r;
  const bl = r;

  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (!text || ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 40
): string[] {
  const normalized = (text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      if (lines.length >= maxLines) break;
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) break;
          current = '';
        }
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          // Break long unbroken token cleanly
          let chunk = '';
          for (const ch of Array.from(word)) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              if (lines.length >= maxLines) break;
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
      if (lines.length >= maxLines) break;
    }

    if (lines.length < maxLines && current) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }

  if (lines.length >= maxLines) {
    const lastIdx = maxLines - 1;
    lines[lastIdx] = `${lines[lastIdx].slice(0, 72)}…`;
    return lines.slice(0, maxLines);
  }
  return lines;
}

function createBaseA4Canvas(backgroundColor = '#FFFFFF'): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = A4_PX_WIDTH;
  canvas.height = A4_PX_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize high-DPI canvas context for PDF archive.');
  }
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, A4_PX_WIDTH, A4_PX_HEIGHT);
  return { canvas, ctx };
}

function stampRunningHeader(
  ctx: CanvasRenderingContext2D,
  leftTitle: string,
  rightSubtitle: string
) {
  ctx.fillStyle = '#0F2419';
  ctx.fillRect(0, 0, A4_PX_WIDTH, 118);

  ctx.fillStyle = '#15803D';
  ctx.fillRect(0, 118, A4_PX_WIDTH, 8);

  ctx.font = '600 17px "Courier New", monospace';
  ctx.fillStyle = '#86EFAC';
  const badge = 'SUPER ADMIN SEALED VAULT';
  const badgeWidth = ctx.measureText(badge).width;
  ctx.fillText(badge, A4_PX_WIDTH - PAGE_MARGIN_X - badgeWidth, 62);

  const maxTitleWidth = CONTENT_WIDTH - badgeWidth - 36;
  ctx.font = 'bold 25px "Georgia", "Times New Roman", serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(
    truncateCanvasText(ctx, leftTitle, maxTitleWidth),
    PAGE_MARGIN_X,
    62
  );

  ctx.font = '600 18px "Inter", "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = '#BCE3C8';
  ctx.fillText(
    truncateCanvasText(ctx, rightSubtitle, CONTENT_WIDTH),
    PAGE_MARGIN_X,
    95
  );
}

function stampIntegrityFooterOnCanvas(
  ctx: CanvasRenderingContext2D,
  pageNumber: number,
  totalPages: number,
  generatedAtUtc: string,
  sha256Seal: string
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, FOOTER_TOP_Y, A4_PX_WIDTH, A4_PX_HEIGHT - FOOTER_TOP_Y);

  ctx.strokeStyle = '#D4E2D7';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAGE_MARGIN_X, FOOTER_TOP_Y);
  ctx.lineTo(A4_PX_WIDTH - PAGE_MARGIN_X, FOOTER_TOP_Y);
  ctx.stroke();

  ctx.font = '600 16px "Courier New", monospace';
  ctx.fillStyle = '#4A6355';
  const leftText = `UTC ${generatedAtUtc}  ·  SHA-256: ${sha256Seal.slice(0, 28)}…`;
  ctx.fillText(leftText, PAGE_MARGIN_X, FOOTER_TOP_Y + 38);

  const rightText = `Page ${pageNumber} of ${totalPages}`;
  const rw = ctx.measureText(rightText).width;
  ctx.fillStyle = '#0F2419';
  ctx.fillText(rightText, A4_PX_WIDTH - PAGE_MARGIN_X - rw, FOOTER_TOP_Y + 38);
}

async function decodeDataUrlImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatBubbleTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function getMessageDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateDividerLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function generateEncryptedMonthlyArchivePdf(options: {
  archiveMasterPassword: string;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  fallbackMessages?: ChatMessage[];
  periodMode: 'rolling_30d' | 'month';
  monthKey?: string;
  customWindow?: CustomArchiveWindow;
  stageInBucket?: boolean;
  onProgress?: (progress: ArchiveGenerationProgress) => void;
}): Promise<GeneratedMonthlyArchiveResult> {
  const {
    archiveMasterPassword,
    currentUser,
    profiles,
    fallbackMessages = [],
    periodMode,
    monthKey: requestedMonthKey,
    customWindow,
    stageInBucket = true,
    onProgress,
  } = options;

  if (!isValidVaultSecret(archiveMasterPassword)) {
    throw new Error('Archive Master Password is invalid or not unlocked.');
  }

  const windowInfo =
    customWindow ||
    buildArchiveWindowFromSelection({
      mode: periodMode,
      monthKey: requestedMonthKey,
    });

  const profileNameMap = new Map<string, string>();
  for (const p of profiles) {
    profileNameMap.set(p.id, p.full_name || 'Family Member');
  }
  profileNameMap.set(
    currentUser.id,
    currentUser.full_name || 'Super Admin'
  );

  onProgress?.({
    phase: 'fetching',
    label: 'Querying all family 1-to-1 threads in window...',
    percent: 12,
  });

  const rpcRes = await fetchArchiveMessagesWindow(
    windowInfo.sinceIso,
    windowInfo.untilIso
  );

  let rawRows: ArchiveMessageRow[] = rpcRes.rows;
  let usedFallbackLocalCache = false;

  if (rpcRes.rpcMissing) {
    usedFallbackLocalCache = true;
    const sinceMs = new Date(windowInfo.sinceIso).getTime();
    const untilMs = new Date(windowInfo.untilIso).getTime();
    rawRows = fallbackMessages
      .filter((m) => {
        const ts = new Date(m.created_at).getTime();
        return !Number.isNaN(ts) && ts >= sinceMs && ts <= untilMs;
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((m) => ({
        id: m.id,
        sender_id: m.sender_id,
        receiver_id: m.receiver_id,
        sender_name: profileNameMap.get(m.sender_id) || 'Family Member',
        receiver_name: profileNameMap.get(m.receiver_id) || 'Family Member',
        content: m.content || '',
        media_url: m.media_url ?? null,
        media_path: m.media_path ?? null,
        media_expires_at: m.media_expires_at ?? null,
        is_deleted: Boolean(m.is_deleted),
        created_at: m.created_at,
      }));
  } else if (rpcRes.error) {
    throw new Error(rpcRes.error);
  }

  onProgress?.({
    phase: 'resolving_media',
    label: `Resolving photos & voice durations (${rawRows.length} messages)...`,
    percent: 32,
  });

  const compiledMessages = await runWithConcurrency<
    ArchiveMessageRow,
    CompiledArchiveMessage
  >(rawRows, 6, async (row) => {
    const senderName =
      row.sender_name || profileNameMap.get(row.sender_id) || 'Family Member';
    const receiverName =
      row.receiver_name ||
      profileNameMap.get(row.receiver_id) ||
      'Family Member';
    const formattedTime = formatMessageTime(row.created_at);
    const bubbleTime = formatBubbleTime(row.created_at) || formattedTime;
    const callInfo = parseCallHistoryContent(row.content);

    if (row.is_deleted) {
      return {
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        senderName,
        receiverName,
        createdAt: row.created_at,
        formattedTime,
        bubbleTime,
        bodyText: '[Message Deleted by Sender]',
        kind: 'deleted',
        voiceDurationSec: null,
        imageThumbDataUrl: null,
        imageThumbWidth: 0,
        imageThumbHeight: 0,
        mediaFallbackNote: null,
      };
    }

    if (callInfo) {
      const typeLabel =
        callInfo.callType === 'video' ? 'Video Call' : 'Voice Call';
      return {
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        senderName,
        receiverName,
        createdAt: row.created_at,
        formattedTime,
        bubbleTime,
        bodyText: `${typeLabel} · ${callInfo.label}`,
        kind: 'call',
        voiceDurationSec: null,
        imageThumbDataUrl: null,
        imageThumbWidth: 0,
        imageThumbHeight: 0,
        mediaFallbackNote: null,
      };
    }

    if (row.media_url) {
      if (isPdfMediaUrl(row.media_url, row.media_path)) {
        return {
          id: row.id,
          senderId: row.sender_id,
          receiverId: row.receiver_id,
          senderName,
          receiverName,
          createdAt: row.created_at,
          formattedTime,
          bubbleTime,
          bodyText: row.content
            ? `PDF Document Attachment\n${row.content}`
            : 'PDF Document Attachment',
          kind: 'pdf',
          voiceDurationSec: null,
          imageThumbDataUrl: null,
          imageThumbWidth: 0,
          imageThumbHeight: 0,
          mediaFallbackNote: null,
        };
      }

      if (isVoiceMediaUrl(row.media_url, row.media_path)) {
        const durSec = await probeVoiceDurationSeconds(row.media_url);
        const durStr =
          durSec !== null
            ? formatCallDurationTimer(durSec)
            : 'Duration unavailable';
        return {
          id: row.id,
          senderId: row.sender_id,
          receiverId: row.receiver_id,
          senderName,
          receiverName,
          createdAt: row.created_at,
          formattedTime,
          bubbleTime,
          bodyText: `Voice Note · ${durStr}`,
          kind: 'voice',
          voiceDurationSec: durSec,
          imageThumbDataUrl: null,
          imageThumbWidth: 0,
          imageThumbHeight: 0,
          mediaFallbackNote: null,
        };
      }

      const thumb = await loadImageThumbnailDataUrl(row.media_url);
      return {
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        senderName,
        receiverName,
        createdAt: row.created_at,
        formattedTime,
        bubbleTime,
        bodyText: row.content || '',
        kind: 'image',
        voiceDurationSec: null,
        imageThumbDataUrl: thumb?.dataUrl ?? null,
        imageThumbWidth: thumb?.width ?? 0,
        imageThumbHeight: thumb?.height ?? 0,
        mediaFallbackNote: thumb ? null : '[Photo Expired / Unavailable]',
      };
    }

    if (row.media_path) {
      return {
        id: row.id,
        senderId: row.sender_id,
        receiverId: row.receiver_id,
        senderName,
        receiverName,
        createdAt: row.created_at,
        formattedTime,
        bubbleTime,
        bodyText: row.content || '',
        kind: 'image',
        voiceDurationSec: null,
        imageThumbDataUrl: null,
        imageThumbWidth: 0,
        imageThumbHeight: 0,
        mediaFallbackNote: '[Media Cleaned / Expired from Storage]',
      };
    }

    return {
      id: row.id,
      senderId: row.sender_id,
      receiverId: row.receiver_id,
      senderName,
      receiverName,
      createdAt: row.created_at,
      formattedTime,
      bubbleTime,
      bodyText: row.content || '(Empty message)',
      kind: 'text',
      voiceDurationSec: null,
      imageThumbDataUrl: null,
      imageThumbWidth: 0,
      imageThumbHeight: 0,
      mediaFallbackNote: null,
    };
  });

  // Group into canonical 1-to-1 threads
  const pairMap = new Map<string, CompiledArchiveThread>();
  for (const msg of compiledMessages) {
    const ids = [msg.senderId, msg.receiverId].sort();
    const pairKey = `${ids[0]}::${ids[1]}`;
    const nameA =
      ids[0] === msg.senderId ? msg.senderName : msg.receiverName;
    const nameB =
      ids[1] === msg.senderId ? msg.senderName : msg.receiverName;

    let entry = pairMap.get(pairKey);
    if (!entry) {
      entry = {
        pairKey,
        pairLabel: `${nameA}  ↔  ${nameB}`,
        participantAId: ids[0],
        participantBId: ids[1],
        participantAName: nameA,
        participantBName: nameB,
        messages: [],
        mediaCount: 0,
        voiceCount: 0,
        startPage: 2,
        endPage: 2,
      };
      pairMap.set(pairKey, entry);
    }
    entry.messages.push(msg);
    if (msg.kind === 'image' || msg.kind === 'pdf') entry.mediaCount += 1;
    if (msg.kind === 'voice') entry.voiceCount += 1;
  }

  const threads = Array.from(pairMap.values()).sort((a, b) =>
    a.pairLabel.localeCompare(b.pairLabel)
  );

  const generatedAtUtc = new Date().toISOString();

  onProgress?.({
    phase: 'hashing',
    label: 'Computing SHA-256 tamper-proof integrity digest...',
    percent: 52,
  });

  const canonicalHashPayload = JSON.stringify({
    app: 'Family Deen Chat',
    fileName: windowInfo.fileName,
    sinceIso: windowInfo.sinceIso,
    untilIso: windowInfo.untilIso,
    generatedAtUtc,
    generatedBy: currentUser.id,
    threads: threads.map((t) => ({
      pairKey: t.pairKey,
      count: t.messages.length,
      items: t.messages.map((m) => ({
        id: m.id,
        ts: m.createdAt,
        s: m.senderId,
        r: m.receiverId,
        k: m.kind,
        b: m.bodyText,
      })),
    })),
  });
  const sha256Seal = await computeSha256Hex(canonicalHashPayload);

  // Determine exact index page count deterministically BEFORE drawing transcripts
  let indexPageCount = 1;
  if (threads.length > INDEX_ROWS_FIRST_PAGE) {
    indexPageCount += Math.ceil(
      (threads.length - INDEX_ROWS_FIRST_PAGE) / INDEX_ROWS_NEXT_PAGE
    );
  }
  const firstTranscriptPage = 1 + indexPageCount;

  onProgress?.({
    phase: 'rendering',
    label: 'Flattening high-DPI transcript pages onto locked canvases...',
    percent: 65,
  });

  const transcriptCanvases: Array<{
    pageNumber: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  }> = [];

  if (threads.length === 0) {
    const { canvas, ctx } = createBaseA4Canvas('#F2F6F3');
    stampRunningHeader(
      ctx,
      'THREAD TRANSCRIPTS — NO MESSAGES IN WINDOW',
      windowInfo.periodLabel
    );
    ctx.font = '600 26px "Inter", Arial, sans-serif';
    ctx.fillStyle = '#0F2419';
    ctx.fillText(
      'No 1-to-1 messages were recorded during this archive window.',
      PAGE_MARGIN_X,
      320
    );
    ctx.font = '400 20px "Inter", Arial, sans-serif';
    ctx.fillStyle = '#4A6355';
    ctx.fillText(
      'This empty tamper-proof receipt certifies that the archive check ran cleanly.',
      PAGE_MARGIN_X,
      366
    );
    transcriptCanvases.push({
      pageNumber: firstTranscriptPage,
      canvas,
      ctx,
    });
  } else {
    let nextPageNum = firstTranscriptPage;
    const maxBubbleWidth = Math.round(CONTENT_WIDTH * 0.68);
    const minBubbleWidth = 340;
    const bubblePadX = 24;
    const bubbleTextMaxWidth = maxBubbleWidth - bubblePadX * 2;
    const datePillHeight = 42;

    for (let tIdx = 0; tIdx < threads.length; tIdx += 1) {
      const thread = threads[tIdx];
      thread.startPage = nextPageNum;

      const headerPairTitle = `${thread.participantAName} (Left)  ↔  ${thread.participantBName} (Right)`;
      const headerSubtitle = `Thread ${tIdx + 1}/${threads.length} · ${windowInfo.periodLabel} · ${thread.messages.length} messages`;

      let { canvas, ctx } = createBaseA4Canvas('#F2F6F3');
      stampRunningHeader(ctx, headerPairTitle, headerSubtitle);
      let cursorY = HEADER_BOTTOM_Y;
      let lastDateKey: string | null = null;

      const pushCurrentPageAndStartContinuation = () => {
        transcriptCanvases.push({
          pageNumber: nextPageNum,
          canvas,
          ctx,
        });
        nextPageNum += 1;
        const fresh = createBaseA4Canvas('#F2F6F3');
        canvas = fresh.canvas;
        ctx = fresh.ctx;
        stampRunningHeader(
          ctx,
          `${headerPairTitle} (cont.)`,
          headerSubtitle
        );
        cursorY = HEADER_BOTTOM_Y;
      };

      const drawDateDividerPill = (dateLabel: string) => {
        ctx.font = 'bold 17px "Inter", "Helvetica Neue", Arial, sans-serif';
        const pillTextW = ctx.measureText(dateLabel).width;
        const pillW = Math.max(190, pillTextW + 56);
        const pillX = Math.round((A4_PX_WIDTH - pillW) / 2);

        drawRoundedRect(ctx, pillX, cursorY, pillW, datePillHeight, 21);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#D4E2D7';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#2E523A';
        ctx.fillText(dateLabel, pillX + (pillW - pillTextW) / 2, cursorY + 27);
        cursorY += datePillHeight + 18;
      };

      for (const msg of thread.messages) {
        const isLeftUserA = msg.senderId === thread.participantAId;
        const msgDateKey = getMessageDateKey(msg.createdAt);
        const needsDateDivider = msgDateKey !== lastDateKey;

        const isDeleted = msg.kind === 'deleted';
        const isCall = msg.kind === 'call';
        const isVoice = msg.kind === 'voice';
        const isPdf = msg.kind === 'pdf';
        const badgeLabel = isDeleted
          ? 'DELETED'
          : isCall
            ? 'CALL LOG'
            : isVoice
              ? 'VOICE NOTE'
              : isPdf
                ? 'PDF FILE'
                : null;

        ctx.font = '400 21px "Inter", "Helvetica Neue", Arial, sans-serif';
        const wrappedBody = wrapCanvasText(
          ctx,
          msg.bodyText,
          bubbleTextMaxWidth,
          28
        );

        let maxLineW = 0;
        for (const line of wrappedBody) {
          const lw = ctx.measureText(line).width;
          if (lw > maxLineW) maxLineW = lw;
        }

        ctx.font = 'bold 18px "Inter", "Helvetica Neue", Arial, sans-serif';
        const senderNameW = ctx.measureText(msg.senderName).width;
        let badgeW = 0;
        if (badgeLabel) {
          ctx.font = 'bold 14px "Inter", "Helvetica Neue", Arial, sans-serif';
          badgeW = ctx.measureText(badgeLabel).width + 24;
        }

        ctx.font = '500 16px "Inter", "Helvetica Neue", Arial, sans-serif';
        const timeW = ctx.measureText(msg.bubbleTime).width;

        let fallbackW = 0;
        if (msg.mediaFallbackNote) {
          ctx.font = 'italic 18px "Inter", Arial, sans-serif';
          fallbackW = ctx.measureText(msg.mediaFallbackNote).width;
        }

        const headerRowNeededW = senderNameW + (badgeW ? badgeW + 14 : 0);
        const contentNeededW = Math.max(
          headerRowNeededW,
          maxLineW,
          msg.imageThumbWidth,
          fallbackW,
          timeW + 32
        );
        const bubbleWidth = Math.min(
          maxBubbleWidth,
          Math.max(minBubbleWidth, Math.ceil(contentNeededW + bubblePadX * 2))
        );

        let extraHeight = 0;
        if (msg.imageThumbDataUrl && msg.imageThumbHeight > 0) {
          extraHeight += msg.imageThumbHeight + 16;
        } else if (msg.mediaFallbackNote) {
          extraHeight += 32;
        }

        const headerHeight = 36;
        const bodyHeight = wrappedBody.length > 0 ? wrappedBody.length * 29 + 8 : 0;
        const footerRowHeight = 28;
        const topBottomPad = 24;
        const bubbleHeight = Math.max(
          86,
          topBottomPad + headerHeight + bodyHeight + extraHeight + footerRowHeight
        );

        const dateDividerBlockHeight = needsDateDivider ? datePillHeight + 18 : 0;

        if (cursorY + dateDividerBlockHeight + bubbleHeight > FOOTER_TOP_Y - 18) {
          pushCurrentPageAndStartContinuation();
        }

        if (needsDateDivider) {
          drawDateDividerPill(formatDateDividerLabel(msg.createdAt));
          lastDateKey = msgDateKey;
        }

        const bubbleX = isLeftUserA
          ? PAGE_MARGIN_X
          : PAGE_MARGIN_X + CONTENT_WIDTH - bubbleWidth;
        const bubbleY = cursorY;

        // Chat Bubble Container (Left = White, Right = Deep Emerald #0F5149)
        drawChatBubbleRect(
          ctx,
          bubbleX,
          bubbleY,
          bubbleWidth,
          bubbleHeight,
          isLeftUserA ? 'left' : 'right'
        );
        ctx.fillStyle = isLeftUserA ? '#FFFFFF' : '#0F5149';
        ctx.fill();
        ctx.strokeStyle = isLeftUserA
          ? isDeleted
            ? '#FCA5A5'
            : '#D8E4DC'
          : isDeleted
            ? '#FCA5A5'
            : '#0B3D37';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Sender Name (Top-Left inside bubble)
        ctx.font = 'bold 18px "Inter", "Helvetica Neue", Arial, sans-serif';
        ctx.fillStyle = isLeftUserA ? '#15803D' : '#86EFAC';
        const maxNameW = bubbleWidth - bubblePadX * 2 - (badgeW ? badgeW + 12 : 0);
        ctx.fillText(
          truncateCanvasText(ctx, msg.senderName, Math.max(120, maxNameW)),
          bubbleX + bubblePadX,
          bubbleY + 32
        );

        // Optional Call / Voice / PDF / Deleted Pill Badge (Top-Right inside bubble)
        if (badgeLabel) {
          const pillW = badgeW;
          const pillH = 26;
          const pillX = bubbleX + bubbleWidth - bubblePadX - pillW;
          const pillY = bubbleY + 13;
          drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 13);
          ctx.fillStyle = isDeleted
            ? isLeftUserA
              ? '#FEE2E2'
              : '#7F1D1D'
            : isLeftUserA
              ? '#ECFDF5'
              : 'rgba(255, 255, 255, 0.16)';
          ctx.fill();

          ctx.font = 'bold 14px "Inter", "Helvetica Neue", Arial, sans-serif';
          ctx.fillStyle = isDeleted
            ? isLeftUserA
              ? '#991B1B'
              : '#FECACA'
            : isLeftUserA
              ? '#15803D'
              : '#A7F3D0';
          ctx.fillText(badgeLabel, pillX + 12, pillY + 18);
        }

        let innerY = bubbleY + 64;

        // Body Lines
        ctx.font = '400 21px "Inter", "Helvetica Neue", Arial, sans-serif';
        ctx.fillStyle = isDeleted
          ? isLeftUserA
            ? '#991B1B'
            : '#FECACA'
          : isLeftUserA
            ? '#0F2419'
            : '#FFFFFF';
        for (const line of wrappedBody) {
          ctx.fillText(line, bubbleX + bubblePadX, innerY);
          innerY += 29;
        }

        // Embedded Photo Thumbnail or Expired Media Notice
        if (msg.imageThumbDataUrl) {
          const decoded = await decodeDataUrlImage(msg.imageThumbDataUrl);
          if (decoded) {
            const imgX = bubbleX + bubblePadX;
            const imgY = innerY + 2;
            ctx.drawImage(
              decoded,
              imgX,
              imgY,
              msg.imageThumbWidth,
              msg.imageThumbHeight
            );
            ctx.strokeStyle = isLeftUserA ? '#D8E4DC' : '#1B6B60';
            ctx.lineWidth = 2;
            ctx.strokeRect(
              imgX,
              imgY,
              msg.imageThumbWidth,
              msg.imageThumbHeight
            );
            innerY += msg.imageThumbHeight + 14;
          }
        } else if (msg.mediaFallbackNote) {
          ctx.font = 'italic 18px "Inter", Arial, sans-serif';
          ctx.fillStyle = isLeftUserA ? '#92400E' : '#FDE68A';
          ctx.fillText(msg.mediaFallbackNote, bubbleX + bubblePadX, innerY + 4);
        }

        // Timestamp (Bottom-Right inside bubble)
        ctx.font = '500 16px "Inter", "Helvetica Neue", Arial, sans-serif';
        ctx.fillStyle = isLeftUserA ? '#64748B' : '#BCE3C8';
        ctx.fillText(
          msg.bubbleTime,
          bubbleX + bubbleWidth - bubblePadX - timeW,
          bubbleY + bubbleHeight - 14
        );

        cursorY += bubbleHeight + 16;
      }

      thread.endPage = nextPageNum;
      transcriptCanvases.push({
        pageNumber: nextPageNum,
        canvas,
        ctx,
      });
      nextPageNum += 1;
    }
  }

  const totalPages = indexPageCount + transcriptCanvases.length;

  // Draw Index Pages (Page 1..indexPageCount) with clickable hotspot coordinates
  const indexCanvases: Array<{
    pageNumber: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  }> = [];
  const hotspots: IndexHotspot[] = [];

  const totalMediaCount = compiledMessages.filter(
    (m) => m.kind === 'image' || m.kind === 'pdf'
  ).length;
  const totalVoiceCount = compiledMessages.filter(
    (m) => m.kind === 'voice'
  ).length;

  let threadOffset = 0;
  for (let idxPage = 1; idxPage <= indexPageCount; idxPage += 1) {
    const { canvas, ctx } = createBaseA4Canvas();
    stampRunningHeader(
      ctx,
      'FAMILY DEEN CHAT — ENCRYPTED ARCHIVE VAULT',
      `Monthly Pre-Deletion Record · ${windowInfo.fileName}`
    );

    let y = HEADER_BOTTOM_Y;

    if (idxPage === 1) {
      // Metadata & Integrity Summary Card
      drawRoundedRect(ctx, PAGE_MARGIN_X, y, CONTENT_WIDTH, 286, 20);
      ctx.fillStyle = '#F2F6F3';
      ctx.fill();
      ctx.strokeStyle = '#15803D';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.font = 'bold 26px "Georgia", serif';
      ctx.fillStyle = '#0F2419';
      ctx.fillText('Archive Summary & Tamper-Proof Seal', PAGE_MARGIN_X + 28, y + 46);

      ctx.font = '500 19px "Inter", Arial, sans-serif';
      ctx.fillStyle = '#2E523A';
      ctx.fillText(`Window: ${windowInfo.periodLabel}`, PAGE_MARGIN_X + 28, y + 84);
      ctx.fillText(
        `Compiled By: ${currentUser.full_name} (${currentUser.email})`,
        PAGE_MARGIN_X + 28,
        y + 114
      );
      ctx.fillText(
        `Generated UTC: ${generatedAtUtc}`,
        PAGE_MARGIN_X + 28,
        y + 144
      );

      // 4 Mini Stat Boxes
      const stats = [
        { label: '1-to-1 Threads', value: String(threads.length) },
        { label: 'Total Messages', value: String(compiledMessages.length) },
        { label: 'Photos / Docs', value: String(totalMediaCount) },
        { label: 'Voice / Pages', value: `${totalVoiceCount} / ${totalPages}p` },
      ];
      const gap = 18;
      const boxW = (CONTENT_WIDTH - 56 - gap * 3) / 4;
      stats.forEach((st, i) => {
        const bx = PAGE_MARGIN_X + 28 + i * (boxW + gap);
        const by = y + 168;
        drawRoundedRect(ctx, bx, by, boxW, 92, 14);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#D4E2D7';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.font = 'bold 28px "Inter", Arial, sans-serif';
        ctx.fillStyle = '#15803D';
        ctx.fillText(st.value, bx + 18, by + 44);

        ctx.font = '600 16px "Inter", Arial, sans-serif';
        ctx.fillStyle = '#4A6355';
        ctx.fillText(st.label, bx + 18, by + 74);
      });

      y += 312;

      // Full SHA-256 Digest Strip
      drawRoundedRect(ctx, PAGE_MARGIN_X, y, CONTENT_WIDTH, 88, 14);
      ctx.fillStyle = '#0F2419';
      ctx.fill();
      ctx.font = 'bold 17px "Courier New", monospace';
      ctx.fillStyle = '#86EFAC';
      ctx.fillText('SHA-256 INTEGRITY SEAL (CANONICAL DIGEST)', PAGE_MARGIN_X + 24, y + 34);
      ctx.font = '600 18px "Courier New", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(sha256Seal, PAGE_MARGIN_X + 24, y + 66);

      y += 120;

      ctx.font = 'bold 24px "Georgia", serif';
      ctx.fillStyle = '#0F2419';
      ctx.fillText(
        'Clickable Conversation Index (Tap any row to jump)',
        PAGE_MARGIN_X,
        y
      );
      y += 28;
    } else {
      ctx.font = 'bold 24px "Georgia", serif';
      ctx.fillStyle = '#0F2419';
      ctx.fillText(
        `Clickable Conversation Index (Page ${idxPage} of ${indexPageCount})`,
        PAGE_MARGIN_X,
        y + 12
      );
      y += 38;
    }

    const rowCapacity =
      idxPage === 1 ? INDEX_ROWS_FIRST_PAGE : INDEX_ROWS_NEXT_PAGE;
    const slice = threads.slice(threadOffset, threadOffset + rowCapacity);
    threadOffset += slice.length;

    if (slice.length === 0 && idxPage === 1) {
      drawRoundedRect(ctx, PAGE_MARGIN_X, y + 10, CONTENT_WIDTH, 82, 14);
      ctx.fillStyle = '#FAFBF9';
      ctx.fill();
      ctx.strokeStyle = '#E2EBE4';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = '500 20px "Inter", Arial, sans-serif';
      ctx.fillStyle = '#4A6355';
      ctx.fillText(
        'No 1-to-1 conversation pairs found in the selected period.',
        PAGE_MARGIN_X + 24,
        y + 58
      );
    } else {
      slice.forEach((thread, idx) => {
        const rowY = y + idx * 84;
        const rowH = 72;
        drawRoundedRect(ctx, PAGE_MARGIN_X, rowY, CONTENT_WIDTH, rowH, 14);
        ctx.fillStyle = idx % 2 === 0 ? '#FAFBF9' : '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#D4E2D7';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.font = 'bold 21px "Inter", Arial, sans-serif';
        ctx.fillStyle = '#0F2419';
        ctx.fillText(thread.pairLabel, PAGE_MARGIN_X + 22, rowY + 32);

        ctx.font = '500 17px "Inter", Arial, sans-serif';
        ctx.fillStyle = '#4A6355';
        ctx.fillText(
          `${thread.messages.length} msgs · ${thread.mediaCount} media · ${thread.voiceCount} voice`,
          PAGE_MARGIN_X + 22,
          rowY + 58
        );

        const pageRangeLabel =
          thread.startPage === thread.endPage
            ? `Page ${thread.startPage} →`
            : `Pages ${thread.startPage}–${thread.endPage} →`;
        ctx.font = 'bold 19px "Courier New", monospace';
        ctx.fillStyle = '#15803D';
        const prW = ctx.measureText(pageRangeLabel).width;
        ctx.fillText(
          pageRangeLabel,
          PAGE_MARGIN_X + CONTENT_WIDTH - 24 - prW,
          rowY + 44
        );

        hotspots.push({
          indexPageNum: idxPage,
          xPx: PAGE_MARGIN_X,
          yPx: rowY,
          wPx: CONTENT_WIDTH,
          hPx: rowH,
          targetPage: thread.startPage,
        });
      });
    }

    indexCanvases.push({
      pageNumber: idxPage,
      canvas,
      ctx,
    });
  }

  // Stamp Integrity Footer on EVERY page
  const allPages = [...indexCanvases, ...transcriptCanvases].sort(
    (a, b) => a.pageNumber - b.pageNumber
  );
  for (const page of allPages) {
    stampIntegrityFooterOnCanvas(
      page.ctx,
      page.pageNumber,
      totalPages,
      generatedAtUtc,
      sha256Seal
    );
  }

  onProgress?.({
    phase: 'encrypting',
    label: 'Encrypting PDF with Master Archive Password...',
    percent: 82,
  });

  const ownerPassword = generateRandomOwnerPassword();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
    encryption: {
      userPassword: archiveMasterPassword,
      ownerPassword,
      userPermissions: ['print'],
    },
  });

  for (let i = 0; i < allPages.length; i += 1) {
    const page = allPages[i];
    if (i > 0) {
      doc.addPage('a4', 'portrait');
    }
    const pageJpeg = page.canvas.toDataURL('image/jpeg', 0.88);
    doc.addImage(
      pageJpeg,
      'JPEG',
      0,
      0,
      A4_MM_WIDTH,
      A4_MM_HEIGHT,
      undefined,
      'FAST'
    );

    // Overlay clickable links on Index Pages
    const pageHotspots = hotspots.filter(
      (h) => h.indexPageNum === page.pageNumber
    );
    for (const spot of pageHotspots) {
      const mmX = (spot.xPx / A4_PX_WIDTH) * A4_MM_WIDTH;
      const mmY = (spot.yPx / A4_PX_HEIGHT) * A4_MM_HEIGHT;
      const mmW = (spot.wPx / A4_PX_WIDTH) * A4_MM_WIDTH;
      const mmH = (spot.hPx / A4_PX_HEIGHT) * A4_MM_HEIGHT;
      doc.link(mmX, mmY, mmW, mmH, { pageNumber: spot.targetPage });
    }
  }

  const blob = doc.output('blob');

  let stagedPath: string | null = null;
  let stagedError: string | null = null;

  if (stageInBucket) {
    onProgress?.({
      phase: 'uploading',
      label: 'Staging encrypted PDF in private admin-archives bucket...',
      percent: 93,
    });
    const uploadRes = await stageMonthlyArchiveInBucket(
      blob,
      windowInfo.fileName,
      currentUser.id
    );
    if (uploadRes.ok) {
      stagedPath = uploadRes.path;
    } else {
      stagedError = uploadRes.error || 'Could not stage archive in Supabase.';
    }
  }

  onProgress?.({
    phase: 'encrypting',
    label: 'Archive encrypted and ready.',
    percent: 100,
  });

  return {
    blob,
    fileName: windowInfo.fileName,
    monthKey: windowInfo.monthKey,
    periodLabel: windowInfo.periodLabel,
    sinceIso: windowInfo.sinceIso,
    untilIso: windowInfo.untilIso,
    generatedAtUtc,
    sha256Seal,
    threadCount: threads.length,
    messageCount: compiledMessages.length,
    mediaCount: totalMediaCount,
    voiceCount: totalVoiceCount,
    pageCount: totalPages,
    usedFallbackLocalCache,
    rpcMissing: rpcRes.rpcMissing,
    stagedPath,
    stagedError,
  };
}

export async function stageMonthlyArchiveInBucket(
  blob: Blob,
  fileName: string,
  adminId: string
): Promise<{ ok: boolean; path: string | null; error?: string }> {
  const safeFile = fileName.replace(/[^A-Za-z0-9_.-]/g, '_');
  const storagePath = `${adminId}/${safeFile}`;
  try {
    const { error } = await supabase.storage
      .from(ADMIN_ARCHIVES_BUCKET)
      .upload(storagePath, blob, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (error) {
      return { ok: false, path: null, error: error.message };
    }
    return { ok: true, path: storagePath };
  } catch (err) {
    return {
      ok: false,
      path: null,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to upload archive to private bucket.',
    };
  }
}

export async function listStagedMonthlyArchives(adminId?: string | null): Promise<{
  items: StagedArchiveItem[];
  totalBytes: number;
  bucketMissing: boolean;
  error?: string;
}> {
  const collected: StagedArchiveItem[] = [];
  try {
    const foldersToCheck = new Set<string>(['']);
    if (adminId) foldersToCheck.add(adminId);

    const { data: rootEntries, error: rootErr } = await supabase.storage
      .from(ADMIN_ARCHIVES_BUCKET)
      .list('', { limit: 100 });

    if (rootErr) {
      const msg = (rootErr.message || '').toLowerCase();
      const bucketMissing =
        msg.includes('not found') ||
        msg.includes('does not exist') ||
        msg.includes('bucket');
      return {
        items: [],
        totalBytes: 0,
        bucketMissing,
        error: rootErr.message,
      };
    }

    for (const entry of rootEntries || []) {
      if (!entry.name) continue;
      if (entry.id === null) {
        foldersToCheck.add(entry.name);
      } else if (entry.name.toLowerCase().endsWith('.pdf')) {
        const meta = (entry.metadata || {}) as { size?: number };
        collected.push({
          name: entry.name,
          path: entry.name,
          sizeBytes: typeof meta.size === 'number' ? meta.size : 0,
          createdAt: entry.created_at ?? null,
          updatedAt: entry.updated_at ?? null,
        });
      }
    }

    for (const folder of foldersToCheck) {
      if (!folder) continue;
      const { data: children } = await supabase.storage
        .from(ADMIN_ARCHIVES_BUCKET)
        .list(folder, { limit: 100 });
      for (const child of children || []) {
        if (!child.name || child.id === null) continue;
        if (!child.name.toLowerCase().endsWith('.pdf')) continue;
        const meta = (child.metadata || {}) as { size?: number };
        collected.push({
          name: child.name,
          path: `${folder}/${child.name}`,
          sizeBytes: typeof meta.size === 'number' ? meta.size : 0,
          createdAt: child.created_at ?? null,
          updatedAt: child.updated_at ?? null,
        });
      }
    }

    // Deduplicate by path and sort newest first
    const byPath = new Map<string, StagedArchiveItem>();
    for (const item of collected) {
      byPath.set(item.path, item);
    }
    const items = Array.from(byPath.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || b.name).localeCompare(
        a.updatedAt || a.createdAt || a.name
      )
    );
    const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0);
    return { items, totalBytes, bucketMissing: false };
  } catch (err) {
    return {
      items: [],
      totalBytes: 0,
      bucketMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to list staged archives.',
    };
  }
}

export async function downloadStagedArchiveBlob(
  storagePath: string
): Promise<{ blob: Blob | null; error?: string }> {
  try {
    const { data, error } = await supabase.storage
      .from(ADMIN_ARCHIVES_BUCKET)
      .download(storagePath);
    if (error || !data) {
      return { blob: null, error: error?.message || 'Download failed.' };
    }
    return { blob: data };
  } catch (err) {
    return {
      blob: null,
      error: err instanceof Error ? err.message : 'Download failed.',
    };
  }
}

export async function purgeStagedArchiveFromBucket(
  storagePath: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await supabase.storage
      .from(ADMIN_ARCHIVES_BUCKET)
      .remove([storagePath]);
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Purge failed.',
    };
  }
}

export interface TriggerLocalPdfDownloadResult {
  ok: boolean;
  mode: 'web' | 'native_downloads';
  fileName: string;
  cacheFileName?: string;
  savedToPublicDownloads?: boolean;
  canOpen?: boolean;
  error?: string;
}

function blobToBase64String(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => {
      reject(new Error('Could not read PDF file bytes for download.'));
    };
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0 || commaIdx >= result.length - 1) {
        reject(new Error('PDF encoding produced empty data.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export async function triggerLocalPdfDownload(
  blob: Blob,
  fileName: string
): Promise<TriggerLocalPdfDownloadResult> {
  if (isNativePdfDownloadAvailable()) {
    try {
      const base64Data = await blobToBase64String(blob);
      const saved = await savePdfToDownloads(base64Data, fileName, {
        showToast: false,
      });
      if (saved.ok) {
        publishSavedDownloadBanner({
          fileName: saved.fileName,
          category: 'pdf',
          mimeType: 'application/pdf',
          mode: 'native',
          savedToPublic: saved.savedToPublicDownloads,
          folderLabel:
            saved.folderLabel ||
            (saved.savedToPublicDownloads
              ? 'Downloads/FamilyDeenChat'
              : 'App Storage'),
          sizeBytes: saved.bytesWritten || blob.size,
          cacheFileName: saved.cacheFileName || undefined,
          canOpen: saved.canOpen,
          isPdfPluginCache: true,
        });
        return {
          ok: true,
          mode: 'native_downloads',
          fileName: saved.fileName,
          cacheFileName: saved.cacheFileName || undefined,
          savedToPublicDownloads: saved.savedToPublicDownloads,
          canOpen: saved.canOpen,
        };
      }
      return {
        ok: false,
        mode: 'native_downloads',
        fileName,
        error: saved.error,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'native_downloads',
        fileName,
        error:
          err instanceof Error
            ? err.message
            : 'Could not save PDF to Downloads.',
      };
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
    link.remove();
  }, 1500);
  publishSavedDownloadBanner({
    fileName,
    category: 'pdf',
    mimeType: 'application/pdf',
    mode: 'web',
    savedToPublic: true,
    folderLabel: 'Downloads',
    sizeBytes: blob.size,
    blob,
  });
  return {
    ok: true,
    mode: 'web',
    fileName,
  };
}

export async function openNativeArchivePdf(
  cacheFileName: string,
  mode: 'view' | 'share' = 'view',
  displayName?: string
): Promise<{ ok: boolean; modeUsed?: 'view' | 'share'; error?: string }> {
  return openSavedNativePdf(cacheFileName, mode, displayName);
}

export interface BackupAndCleanProgress {
  phase: ArchiveGenerationProgress['phase'] | 'deleting';
  label: string;
  percent: number;
}

export interface BackupAndCleanResult {
  ok: boolean;
  archiveResult: GeneratedMonthlyArchiveResult | null;
  cleanupResult: ChatMediaCleanupResult | null;
  error: string | null;
}

/**
 * Generates a password-encrypted PDF archive of all threads & compressed photo
 * thumbnails older than `retentionDays`, uploads it to the private `admin-archives`
 * bucket (PDF Archives Vault), and ONLY AFTER the PDF is safely stored does it
 * permanently purge those media files from `chat-media` storage and DB links.
 */
export async function backupAndCleanOldChatMedia(options: {
  retentionDays: number;
  archiveMasterPassword: string;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  fallbackMessages?: ChatMessage[];
  kind?: 'manual' | 'auto';
  onProgress?: (progress: BackupAndCleanProgress) => void;
}): Promise<BackupAndCleanResult> {
  const {
    retentionDays,
    archiveMasterPassword,
    currentUser,
    profiles,
    fallbackMessages = [],
    kind = 'manual',
    onProgress,
  } = options;

  const safeDays = Math.max(1, Math.floor(retentionDays));
  const customWindow = buildPreCleanupArchiveWindow(safeDays, kind);

  try {
    const archiveResult = await generateEncryptedMonthlyArchivePdf({
      archiveMasterPassword,
      currentUser,
      profiles,
      fallbackMessages,
      periodMode: 'rolling_30d',
      customWindow,
      stageInBucket: true,
      onProgress: (p) =>
        onProgress?.({
          phase: p.phase,
          label: p.label,
          percent: Math.min(88, Math.round(p.percent * 0.88)),
        }),
    });

    if (!archiveResult.stagedPath) {
      return {
        ok: false,
        archiveResult,
        cleanupResult: null,
        error:
          archiveResult.stagedError ||
          'Encrypted PDF could not be saved to PDF Archives bucket. Original media was NOT deleted.',
      };
    }

    onProgress?.({
      phase: 'deleting',
      label: `Encrypted PDF saved (${archiveResult.fileName}). Deleting media older than ${safeDays} days...`,
      percent: 94,
    });

    const cleanupResult = await cleanupOldChatMedia(safeDays);
    onProgress?.({
      phase: 'deleting',
      label: 'Backup & media cleanup complete.',
      percent: 100,
    });

    return {
      ok: !cleanupResult.error,
      archiveResult,
      cleanupResult,
      error: cleanupResult.error,
    };
  } catch (err) {
    return {
      ok: false,
      archiveResult: null,
      cleanupResult: null,
      error:
        err instanceof Error
          ? err.message
          : 'Backup failed. Original media was NOT deleted.',
    };
  }
}

export interface AutoClean30dWithPdfResult {
  status:
    | 'cleaned'
    | 'nothing_to_clean'
    | 'skipped_no_password'
    | 'skipped_busy'
    | 'error';
  preview?: OldChatMediaPreview;
  archiveFileName?: string | null;
  archiveStagedPath?: string | null;
  cleanupResult?: ChatMediaCleanupResult | null;
  message?: string;
}

let autoClean30dInFlight = false;

/**
 * Safe automatic 30-day chat media cleanup for Super Admin:
 * Checks if any media >30d exists; if so, ALWAYS ensures a password-encrypted
 * PDF backup exists in `admin-archives` before permanently deleting old media.
 * If no verified saved Master Password is available on this device, it skips
 * deleting >30d chat media so nothing is ever lost without a PDF backup.
 */
export async function runAutoClean30dWithPdfBackup(options: {
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  fallbackMessages?: ChatMessage[];
}): Promise<AutoClean30dWithPdfResult> {
  if (autoClean30dInFlight) {
    return { status: 'skipped_busy' };
  }
  autoClean30dInFlight = true;
  try {
    const { currentUser, profiles, fallbackMessages = [] } = options;
    const preview = await previewOldChatMedia(30);
    if (preview.error) {
      return { status: 'error', preview, message: preview.error };
    }
    if (preview.fileCount === 0 && preview.messageCount === 0) {
      return { status: 'nothing_to_clean', preview };
    }

    const [pwdStatus, savedPwd] = await Promise.all([
      getArchiveMasterPasswordStatus(currentUser.id),
      loadSavedArchiveMasterPassword(currentUser.id),
    ]);

    if (!pwdStatus.configured || !pwdStatus.hash || !savedPwd) {
      return {
        status: 'skipped_no_password',
        preview,
        message:
          'Unlock or set your Archive Master Password once so automatic 30-day cleanup can save an encrypted PDF backup first.',
      };
    }

    const valid = await verifyArchiveMasterPassword(savedPwd, pwdStatus.hash);
    if (!valid) {
      clearSavedArchiveMasterPassword(currentUser.id);
      return {
        status: 'skipped_no_password',
        preview,
        message:
          'Archive Master Password changed. Unlock it once to resume automatic 30-day encrypted PDF backup.',
      };
    }

    const todayStamp = new Date().toISOString().slice(0, 10);
    const expectedAutoName = `AutoBackup_Over30d_${todayStamp}.pdf`;
    const dateKey = `${AUTO_ARCHIVE_30D_DATE_KEY_PREFIX}${currentUser.id}`;

    let alreadyBackedUpToday = false;
    try {
      if (window.localStorage.getItem(dateKey) === todayStamp) {
        const staged = await listStagedMonthlyArchives(currentUser.id);
        alreadyBackedUpToday = staged.items.some(
          (item) => item.name === expectedAutoName
        );
      }
    } catch {
      alreadyBackedUpToday = false;
    }

    if (alreadyBackedUpToday) {
      const cleanupResult = await cleanupOldChatMedia(30);
      return {
        status: cleanupResult.error ? 'error' : 'cleaned',
        preview,
        archiveFileName: expectedAutoName,
        cleanupResult,
        message: cleanupResult.error || undefined,
      };
    }

    const backupRes = await backupAndCleanOldChatMedia({
      retentionDays: 30,
      archiveMasterPassword: savedPwd,
      currentUser,
      profiles,
      fallbackMessages,
      kind: 'auto',
    });

    if (backupRes.archiveResult?.stagedPath) {
      try {
        window.localStorage.setItem(dateKey, todayStamp);
      } catch {
        // Ignore storage quota errors
      }
    }

    if (!backupRes.ok) {
      return {
        status: 'error',
        preview,
        archiveFileName: backupRes.archiveResult?.fileName ?? null,
        archiveStagedPath: backupRes.archiveResult?.stagedPath ?? null,
        cleanupResult: backupRes.cleanupResult,
        message: backupRes.error || 'Auto-backup failed; >30d media preserved.',
      };
    }

    return {
      status: 'cleaned',
      preview,
      archiveFileName: backupRes.archiveResult?.fileName ?? null,
      archiveStagedPath: backupRes.archiveResult?.stagedPath ?? null,
      cleanupResult: backupRes.cleanupResult,
    };
  } finally {
    autoClean30dInFlight = false;
  }
}
