import { supabase } from './supabase';

export const IMEI_VAULT_UPDATED_EVENT = 'fdc:device-imei-updated';
export const IMEI_VAULT_BROADCAST_CHANNEL = 'fdc_device_imei_sync_v1';

export interface DeviceImeiVaultUpdateDetail {
  userId: string;
  deviceId?: string | null;
  emergencyImei: string | null;
  emergencyImei2: string | null;
  updatedAt: string | null;
}

export interface ExtractedImeisResult {
  imei1: string | null;
  imei2: string | null;
  candidates: string[];
}

export interface ImeiScreenshotScanResult extends ExtractedImeisResult {
  source: 'barcode' | 'ocr' | 'barcode+ocr' | 'none';
  rawTextPreview?: string;
}

/**
 * Standard GSM 15-digit IMEI Luhn checksum validator.
 */
export function isValidImeiLuhn(digits: string): boolean {
  if (!/^\d{15}$/.test(digits)) return false;
  if (/^(\d)\1{14}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    let d = digits.charCodeAt(i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === digits.charCodeAt(14) - 48;
}

/**
 * Normalizes common OCR digit-confusion characters inside digit-heavy tokens.
 */
function repairOcrNumericToken(token: string): string {
  const mapped = token
    .replace(/[OoDQ]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[G]/g, '6')
    .replace(/[B]/g, '8');
  return mapped.replace(/\D/g, '');
}

function isTrivialDigitRun(digits: string): boolean {
  return /^(\d)\1+$/.test(digits) || digits === '123456789012345';
}

interface CandidateHit {
  value: string;
  slotHint: 1 | 2 | 0;
  luhnValid: boolean;
  labeled: boolean;
  order: number;
}

/**
 * Extracts up to 2 unique 15-digit IMEI numbers from clipboard or *#06# OCR text.
 * Handles spaces/hyphens/slashes (e.g. "35 693803 564380 9", "356938035643809 / 01"),
 * ignores 32-digit eSIM EIDs, repairs mild OCR lookalikes, and prefers Luhn-valid 15-digit IMEIs.
 */
export function extractImeisFromText(
  rawText: string,
  options?: { allowOcrRepair?: boolean }
): ExtractedImeisResult {
  const allowOcrRepair = Boolean(options?.allowOcrRepair);
  if (!rawText || !rawText.trim()) {
    return { imei1: null, imei2: null, candidates: [] };
  }

  const hits: CandidateHit[] = [];
  let orderCounter = 0;

  const pushCandidate = (
    digits: string,
    slotHint: 1 | 2 | 0,
    labeled: boolean
  ) => {
    if (!digits) return;
    // Skip very long numbers such as 32-digit eSIM EIDs or 19-22 digit ICCIDs
    if (digits.length >= 19) return;

    let normalized = '';
    if (digits.length === 15) {
      normalized = digits;
    } else if (digits.length === 17 && (labeled || isValidImeiLuhn(digits.slice(0, 15)))) {
      // Common "IMEI / SV" where SV is 2 trailing digits merged together (e.g. 35693803564380901)
      normalized = digits.slice(0, 15);
    } else if (digits.length === 16 && isValidImeiLuhn(digits.slice(0, 15))) {
      normalized = digits.slice(0, 15);
    } else {
      return;
    }

    if (isTrivialDigitRun(normalized)) return;
    const luhnValid = isValidImeiLuhn(normalized);
    hits.push({
      value: normalized,
      slotHint,
      luhnValid,
      labeled,
      order: orderCounter++,
    });
  };

  // Normalize line breaks for line-aware label inspection
  const lines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  let pendingSlotHint: 1 | 2 | 0 = 0;
  let pendingImeiLabel = false;
  let skipNextLineForEid = false;

  for (const line of lines) {
    const upper = line.toUpperCase();

    // Detect EID / ICCID / SN headers so we avoid treating them as IMEIs
    const isNonImeiHeader =
      /\b(EID|ICCID|MAC|SERIAL|S\/N|MODEL|MEID)\b/.test(upper) &&
      !/\bIMEI/.test(upper);
    if (isNonImeiHeader) {
      const onlyLabel = line.replace(/[^0-9]/g, '').length < 6;
      skipNextLineForEid = onlyLabel;
      pendingSlotHint = 0;
      pendingImeiLabel = false;
      continue;
    }

    // Detect IMEI 1 / IMEI 2 labels on this line
    const hasImeiWord = /IMEI|1MEI|IME1|LMEI/i.test(line);
    let lineSlot: 1 | 2 | 0 = 0;
    if (/(?:IMEI|1MEI|IME1|LMEI)\s*(?:\(|\[|SLOT|SIM|#|-|:|\s)*1\b/i.test(line)) {
      lineSlot = 1;
    } else if (
      /(?:IMEI|1MEI|IME1|LMEI)\s*(?:\(|\[|SLOT|SIM|#|-|:|\s)*2\b/i.test(line)
    ) {
      lineSlot = 2;
    } else if (/\bSIM\s*1\b|\bSLOT\s*1\b/i.test(line)) {
      lineSlot = 1;
    } else if (/\bSIM\s*2\b|\bSLOT\s*2\b/i.test(line)) {
      lineSlot = 2;
    }

    if (skipNextLineForEid && !hasImeiWord) {
      const compactLen = line.replace(/\D/g, '').length;
      if (compactLen >= 18) {
        continue;
      }
      skipNextLineForEid = false;
    }

    const activeSlot = lineSlot || pendingSlotHint;
    const isLabeled = hasImeiWord || pendingImeiLabel;

    // Strip any trailing "/ 01" or "/01" software version suffix so the 15-digit IMEI stays intact
    const svCleanedLine = line.replace(/\/\s*\d{2}\b/g, ' ');

    // Remove the "IMEI 1" / "IMEI 2" prefix before scanning digit clusters so "1" doesn't glue onto the IMEI
    const valuePart = svCleanedLine.replace(
      /(?:IMEI|1MEI|IME1|LMEI)\s*(?:\(?\s*(?:SLOT|SIM)?\s*[12]\s*\)?)?\s*(?:\/\s*SV)?\s*[:#\-]?\s*/gi,
      ' '
    );

    // 1. Exact digit clusters (allowing internal spaces or hyphens)
    const digitClusterRe = /(?<![0-9])[0-9](?:[0-9\s\-]{12,26})[0-9](?![0-9])/g;
    let foundOnLine = false;
    let match: RegExpExecArray | null;
    while ((match = digitClusterRe.exec(valuePart)) !== null) {
      const rawChunk = match[0];
      // Split if there are 2+ spaces or separate slash-separated IMEIs
      const subParts = rawChunk.split(/\s{2,}/);
      for (const sub of subParts) {
        const compact = sub.replace(/\D/g, '');
        if (compact.length === 15 || compact.length === 16 || compact.length === 17) {
          pushCandidate(compact, activeSlot, isLabeled);
          foundOnLine = true;
        } else if (compact.length === 30) {
          // Two 15-digit IMEIs concatenated on one line
          pushCandidate(compact.slice(0, 15), 1, isLabeled);
          pushCandidate(compact.slice(15, 30), 2, isLabeled);
          foundOnLine = true;
        }
      }
    }

    // 2. OCR lookalike repair pass for slightly noisy lines
    if (!foundOnLine && allowOcrRepair) {
      const ocrClusterRe =
        /[0-9OoDQI l|!ZzSsGB\-]{14,24}/g;
      while ((match = ocrClusterRe.exec(valuePart)) !== null) {
        const segment = match[0].trim();
        const digitCount = (segment.match(/\d/g) || []).length;
        // Require mostly real digits (>= 11) so we never manufacture numbers from plain English words
        if (digitCount < 11) continue;
        const repaired = repairOcrNumericToken(segment);
        if (repaired.length === 15 || repaired.length === 17) {
          pushCandidate(repaired, activeSlot, isLabeled);
          foundOnLine = true;
        }
      }
    }

    // Remember pending label if the line was just "IMEI1" and the digits are on the next line
    if (hasImeiWord && !foundOnLine) {
      pendingSlotHint = lineSlot;
      pendingImeiLabel = true;
    } else if (foundOnLine) {
      pendingSlotHint = 0;
      pendingImeiLabel = false;
    } else {
      pendingSlotHint = 0;
      pendingImeiLabel = false;
    }
  }

  // Also scan raw compact 15-digit runs across the entire text (handles weird line wraps in clipboard copy)
  const globalRe = /(?<!\d)\d{15}(?!\d)/g;
  let gm: RegExpExecArray | null;
  while ((gm = globalRe.exec(rawText)) !== null) {
    pushCandidate(gm[0], 0, false);
  }

  // Deduplicate keeping the strongest metadata per unique IMEI
  const bestByValue = new Map<string, CandidateHit>();
  for (const hit of hits) {
    const prev = bestByValue.get(hit.value);
    if (!prev) {
      bestByValue.set(hit.value, hit);
    } else {
      bestByValue.set(hit.value, {
        value: hit.value,
        slotHint: prev.slotHint || hit.slotHint,
        luhnValid: prev.luhnValid || hit.luhnValid,
        labeled: prev.labeled || hit.labeled,
        order: Math.min(prev.order, hit.order),
      });
    }
  }

  const ranked = Array.from(bestByValue.values()).sort((a, b) => {
    if (a.luhnValid !== b.luhnValid) return a.luhnValid ? -1 : 1;
    if (a.labeled !== b.labeled) return a.labeled ? -1 : 1;
    return a.order - b.order;
  });

  // Preserve visual top-to-bottom order among the winning top candidates
  const luhnHits = ranked.filter((c) => c.luhnValid);
  const pool =
    luhnHits.length >= 2
      ? luhnHits.sort((a, b) => a.order - b.order)
      : ranked;

  let imei1: string | null = null;
  let imei2: string | null = null;

  const explicit1 = pool.find((c) => c.slotHint === 1);
  const explicit2 = pool.find(
    (c) => c.slotHint === 2 && c.value !== explicit1?.value
  );

  if (explicit1) imei1 = explicit1.value;
  if (explicit2) imei2 = explicit2.value;

  for (const item of pool) {
    if (item.value === imei1 || item.value === imei2) continue;
    if (!imei1) {
      imei1 = item.value;
    } else if (!imei2) {
      imei2 = item.value;
    }
  }

  return {
    imei1,
    imei2,
    candidates: pool.map((c) => c.value),
  };
}

/**
 * Safely opens the phone's native dialer pre-filled with *#06# (URL-encoded).
 * Uses an ephemeral anchor element instead of window.open for iframe & Capacitor WebView safety.
 */
export function launchStarHash06Dialer(): void {
  if (typeof document === 'undefined') return;
  try {
    const a = document.createElement('a');
    a.href = 'tel:*%2306%23';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {
        // ignore removal errors
      }
    }, 150);
  } catch {
    // ignore dialer errors on desktop browsers without tel: handler
  }
}

/**
 * Loads an image File into an HTMLImageElement safely.
 */
function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected screenshot image.'));
    };
    img.src = url;
  });
}

/**
 * Preprocesses a *#06# screenshot on an offscreen canvas for crisp OCR:
 * - Upscales small screenshots (~1400px target width, capped at 2000px for mobile memory safety)
 * - Auto-detects Dark Mode (low average luminance) and inverts to crisp dark text on white background
 * - Applies contrast stretching (and optional hard binarization for pass 2)
 */
function renderPreprocessedCanvas(
  img: HTMLImageElement,
  mode: 'enhanced' | 'threshold_center'
): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const cropY = mode === 'threshold_center' ? Math.floor(srcH * 0.08) : 0;
  const cropH =
    mode === 'threshold_center' ? Math.max(1, Math.floor(srcH * 0.84)) : srcH;

  const targetWidth = Math.min(2000, Math.max(srcW, 1300));
  const scale = srcW > 0 ? Math.min(2.5, targetWidth / srcW) : 1;
  const dstW = Math.max(1, Math.round(srcW * scale));
  const dstH = Math.max(1, Math.round(cropH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dstW;
  canvas.height = dstH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, cropY, srcW, cropH, 0, 0, dstW, dstH);

  const imageData = ctx.getImageData(0, 0, dstW, dstH);
  const data = imageData.data;

  // Compute mean luminance using fast strided sample to detect Dark Mode screenshots
  let lumaSum = 0;
  let sampleCount = 0;
  for (let i = 0; i < data.length; i += 16) {
    lumaSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sampleCount += 1;
  }
  const meanLuma = sampleCount > 0 ? lumaSum / sampleCount : 200;
  const shouldInvert = meanLuma < 128;

  for (let i = 0; i < data.length; i += 4) {
    let gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (shouldInvert) {
      gray = 255 - gray;
    }
    if (mode === 'threshold_center') {
      gray = gray > 165 ? 255 : 0;
    } else {
      // Gentle contrast stretch centered around mid-gray
      gray = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 128));
    }
    data[i] = gray;
    data[i + 1] = gray;
    data[i + 2] = gray;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

interface NativeBarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

/**
 * Attempts hardware-accelerated native BarcodeDetector on Android/Chrome
 * to read Code-128 barcodes commonly shown on *#06# screens with 100% digit accuracy.
 */
async function tryReadImeiBarcodes(img: HTMLImageElement): Promise<string[]> {
  try {
    const win = window as unknown as {
      BarcodeDetector?: new (opts?: {
        formats?: string[];
      }) => NativeBarcodeDetectorLike;
    };
    if (typeof win.BarcodeDetector !== 'function') return [];

    const detector = new win.BarcodeDetector({
      formats: ['code_128', 'code_39', 'itf', 'codabar', 'ean_13', 'qr_code'],
    });
    const barcodes = await detector.detect(img);
    if (!Array.isArray(barcodes) || barcodes.length === 0) return [];

    const found: string[] = [];
    const seen = new Set<string>();
    for (const bc of barcodes) {
      const val = (bc.rawValue || '').trim();
      if (!val) continue;
      const extracted = extractImeisFromText(val);
      for (const imei of extracted.candidates) {
        if (!seen.has(imei)) {
          seen.add(imei);
          found.push(imei);
        }
      }
    }
    return found;
  } catch {
    return [];
  }
}

/**
 * Client-side *#06# screenshot scanner (100% on-device — image never leaves the user's phone):
 * 1) Instant native BarcodeDetector pass (reads Code-128 barcodes under IMEIs on Android)
 * 2) Lazy-loaded Tesseract.js WASM OCR pass with auto Dark Mode inversion & contrast enhancement
 * 3) Fallback high-contrast binarized center pass if < 2 IMEIs were detected
 */
export async function scanImeiScreenshot(
  file: File,
  onProgress?: (pct: number, label: string) => void
): Promise<ImeiScreenshotScanResult> {
  onProgress?.(10, 'Loading screenshot...');
  const img = await loadImageFromFile(file);

  // Stage 1: Instant BarcodeDetector pass
  onProgress?.(20, 'Checking *#06# barcodes...');
  const barcodeImeis = await tryReadImeiBarcodes(img);
  if (barcodeImeis.length >= 2) {
    onProgress?.(100, 'Both IMEIs read from barcode!');
    return {
      imei1: barcodeImeis[0],
      imei2: barcodeImeis[1],
      candidates: barcodeImeis,
      source: 'barcode',
    };
  }

  // Stage 2: Client-side OCR with lazy-loaded tesseract.js
  onProgress?.(30, 'Starting on-device OCR...');
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (msg: { status?: string; progress?: number }) => {
      if (typeof msg.progress !== 'number') return;
      if (msg.status === 'recognizing text') {
        const pct = Math.min(92, Math.round(45 + msg.progress * 45));
        onProgress?.(pct, 'Reading IMEI digits...');
      } else if (msg.status === 'loading language traineddata') {
        const pct = Math.min(44, Math.round(30 + msg.progress * 14));
        onProgress?.(pct, 'Preparing offline OCR engine...');
      }
    },
  });

  try {
    const pass1Canvas = renderPreprocessedCanvas(img, 'enhanced');
    const pass1Result = await worker.recognize(pass1Canvas);
    let combinedText = pass1Result.data?.text || '';
    let parsed = extractImeisFromText(combinedText, { allowOcrRepair: true });

    // Merge barcode hit(s) ahead of OCR hits
    const mergeUnique = (primary: string[], secondary: string[]): string[] => {
      const out: string[] = [];
      const seen = new Set<string>();
      for (const item of [...primary, ...secondary]) {
        if (!item || seen.has(item)) continue;
        seen.add(item);
        out.push(item);
      }
      return out;
    };

    let merged = mergeUnique(barcodeImeis, parsed.candidates);

    // Stage 3: High-contrast center-cropped pass if we still have fewer than 2 IMEIs
    if (merged.length < 2) {
      onProgress?.(82, 'Running high-contrast pass...');
      const pass2Canvas = renderPreprocessedCanvas(img, 'threshold_center');
      const pass2Result = await worker.recognize(pass2Canvas);
      const pass2Text = pass2Result.data?.text || '';
      if (pass2Text.trim()) {
        combinedText = `${combinedText}\n${pass2Text}`;
        parsed = extractImeisFromText(combinedText, { allowOcrRepair: true });
        merged = mergeUnique(barcodeImeis, parsed.candidates);
      }
    }

    onProgress?.(100, 'Scan complete');

    // Respect explicit IMEI 1 / IMEI 2 slot hints when barcode didn't already supply both
    const imei1 =
      barcodeImeis[0] || parsed.imei1 || merged[0] || null;
    const imei2 =
      merged.find((v) => v !== imei1) ||
      (parsed.imei2 && parsed.imei2 !== imei1 ? parsed.imei2 : null);

    const source: ImeiScreenshotScanResult['source'] =
      merged.length === 0
        ? 'none'
        : barcodeImeis.length > 0 && parsed.candidates.length > 0
          ? 'barcode+ocr'
          : barcodeImeis.length > 0
            ? 'barcode'
            : 'ocr';

    return {
      imei1,
      imei2,
      candidates: merged,
      source,
      rawTextPreview: combinedText.slice(0, 200),
    };
  } finally {
    try {
      await worker.terminate();
    } catch {
      // ignore worker cleanup error
    }
  }
}

/**
 * Reliable copy helper with hidden textarea fallback for Android WebViews / iframes.
 */
export async function copyTextReliable(value: string): Promise<boolean> {
  if (!value) return false;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // fall through to execCommand
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Triggers instant sync of saved Emergency IMEI 1 / IMEI 2 to the Super Admin Dashboard:
 * 1) Same-device/same-tab window CustomEvent (0ms optimistic update)
 * 2) Privacy-safe Supabase Realtime broadcast ping (NO raw IMEI digits transmitted —
 *    Super Admin re-fetches via authenticated RLS-protected query)
 */
export function notifyDeviceImeiVaultUpdated(
  detail: DeviceImeiVaultUpdateDetail
): void {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent<DeviceImeiVaultUpdateDetail>(IMEI_VAULT_UPDATED_EVENT, {
          detail,
        })
      );
    } catch {
      // ignore event dispatch failure
    }
  }

  // Fire-and-forget cross-device Realtime broadcast ping (works even if postgres_changes
  // publication wasn't enabled on user_devices yet)
  try {
    const channel = supabase.channel(IMEI_VAULT_BROADCAST_CHANNEL);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        void supabase.removeChannel(channel);
      } catch {
        // ignore cleanup error
      }
    };
    const safetyTimer = window.setTimeout(cleanup, 4000);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          .send({
            type: 'broadcast',
            event: 'imei_updated',
            payload: {
              userId: detail.userId,
              deviceId: detail.deviceId || null,
              updatedAt: detail.updatedAt || new Date().toISOString(),
            },
          })
          .finally(() => {
            window.clearTimeout(safetyTimer);
            window.setTimeout(cleanup, 250);
          });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(safetyTimer);
        cleanup();
      }
    });
  } catch {
    // ignore realtime ping failure; DB write already succeeded
  }
}
