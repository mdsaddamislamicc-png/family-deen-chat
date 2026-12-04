import { searchOfflineHadithKeyword } from './hadithService';
import {
  getSurahMetaByNumber,
  searchQuickJumps,
  searchSurahCatalog,
} from './quranCatalog';
import {
  searchOfflineQuranKeyword,
  searchQuranHindiKeyword,
} from './quranService';
import { buildBackendApiUrl } from './capacitorBridge';
import { supabase } from './supabase';

export type AiAssistantMode = 'deen' | 'general';

export interface AiContextSnippet {
  sourceType: 'quran' | 'hadith' | 'catalog';
  reference: string;
  title?: string;
  text: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  hindiContent?: string;
  showHindi?: boolean;
  createdAt: number;
  mode: AiAssistantMode;
  sources?: AiContextSnippet[];
  model?: string | null;
  quotaFallback?: boolean;
  scanPreviewDataUrl?: string;
  decodedQrCodes?: string[];
  isScanResult?: boolean;
  isMedicalResult?: boolean;
}

export interface AiAssistantHistoryStore {
  deen: AiChatMessage[];
  general: AiChatMessage[];
}

export interface SendAiAssistantResult {
  reply: string;
  model: string | null;
  quotaFallback: boolean;
  fallbackReason?: string;
}

const AI_HISTORY_STORAGE_KEY = 'fdc_ai_assistant_history_v1';
const MAX_MESSAGES_PER_MODE = 40;

const MEDICAL_LATIN_REGEX =
  /\b(hemoglobin|haemoglobin|cbc|wbc|rbc|platelet|platelets|hba1c|cholesterol|triglyceride|triglycerides|thyroid|tsh|creatinine|bilirubin|uric\s*acid|ferritin|sgot|sgpt|esr|mcv|mchc|ultrasound|sonography|x-?ray|ecg|ekg|mri|ct\s*scan|prescription|rx|dawai\w*|dava\w*|medicine\w*|medication\w*|tablet\w*|capsule\w*|syrup\w*|ointment|antibiotic\w*|paracetamol|ibuprofen|metformin|insulin|amoxicillin|azithromycin|pantoprazole|omeprazole|multivitamin|supplement\w*|vitamin\s*[a-d0-9]*|deficiency|anemia|anaemia|diabetes|hypertension|dosage|dose|pathology|diagnostic\w*|pharmacy|pharma|clinic|hospital|physician|blood\s*(?:test|report|count|sugar|pressure|group)|lab\s*report|medical\s*report|health\s*report|sugar\s*level|khoon\s*ki\s*(?:kami|jaanch)|ila+j|doctor)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g\/dl|mg\/dl|mmol\/l|iu\/l)\b/i;

const MEDICAL_DEVANAGARI_REGEX =
  /(दवाई|दवाइयाँ|दवा|डॉक्टर|हीमोग्लोबिन|विटामिन|शुगर|थायराइड|कोलेस्ट्रॉल|रक्त|खून की जांच|खून की कमी|टैबलेट|कैप्सूल|सिरप|लैब रिपोर्ट|मेडिकल रिपोर्ट)/;

export function isMedicalGeneralAiContent(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return MEDICAL_LATIN_REGEX.test(text) || MEDICAL_DEVANAGARI_REGEX.test(text);
}

const QUERY_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'what',
  'when',
  'where',
  'which',
  'about',
  'mein',
  'main',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'hai',
  'hain',
  'aur',
  'kya',
  'kitni',
  'kitne',
  'kaise',
  'par',
  'batao',
  'batayein',
  'please',
  'tell',
  'me',
  'kyaa',
  'hota',
  'hoti',
  'karna',
  'karein',
  'में',
  'का',
  'की',
  'के',
  'को',
  'से',
  'है',
  'हैं',
  'और',
  'क्या',
  'पर',
  'बताएं',
  'बताइए',
]);

function normalizeHistoryList(raw: unknown, mode: AiAssistantMode): AiChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const valid: AiChatMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const msg = item as Partial<AiChatMessage>;
    if (
      typeof msg.id === 'string' &&
      (msg.role === 'user' || msg.role === 'assistant') &&
      typeof msg.content === 'string' &&
      msg.content.trim().length > 0
    ) {
      valid.push({
        id: msg.id,
        role: msg.role,
        content: msg.content,
        hindiContent:
          typeof msg.hindiContent === 'string' && msg.hindiContent.trim()
            ? msg.hindiContent
            : undefined,
        showHindi: Boolean(msg.showHindi && msg.hindiContent),
        createdAt: typeof msg.createdAt === 'number' ? msg.createdAt : Date.now(),
        mode,
        sources: Array.isArray(msg.sources) ? msg.sources.slice(0, 12) : undefined,
        model: typeof msg.model === 'string' ? msg.model : null,
        quotaFallback: Boolean(msg.quotaFallback),
        scanPreviewDataUrl:
          typeof msg.scanPreviewDataUrl === 'string' &&
          msg.scanPreviewDataUrl.startsWith('data:image/') &&
          msg.scanPreviewDataUrl.length <= 45_000
            ? msg.scanPreviewDataUrl
            : undefined,
        decodedQrCodes: Array.isArray(msg.decodedQrCodes)
          ? msg.decodedQrCodes
              .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
              .map((q) => q.trim().slice(0, 500))
              .slice(0, 6)
          : undefined,
        isScanResult: Boolean(msg.isScanResult),
        isMedicalResult: Boolean(msg.isMedicalResult),
      });
    }
  }
  return valid.slice(-MAX_MESSAGES_PER_MODE);
}

export function readAiAssistantHistory(): AiAssistantHistoryStore {
  const empty: AiAssistantHistoryStore = { deen: [], general: [] };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(AI_HISTORY_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<AiAssistantHistoryStore>;
    return {
      deen: normalizeHistoryList(parsed.deen, 'deen'),
      general: normalizeHistoryList(parsed.general, 'general'),
    };
  } catch {
    return empty;
  }
}

export function writeAiAssistantHistory(
  store: AiAssistantHistoryStore
): AiAssistantHistoryStore {
  const normalized: AiAssistantHistoryStore = {
    deen: store.deen.slice(-MAX_MESSAGES_PER_MODE),
    general: store.general.slice(-MAX_MESSAGES_PER_MODE),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        AI_HISTORY_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // If localStorage is tight, drop older thumbnails while keeping text & recent scan
      try {
        const pruneOldThumbnails = (list: AiChatMessage[]) =>
          list.map((m, idx) =>
            idx < list.length - 4 && m.scanPreviewDataUrl
              ? { ...m, scanPreviewDataUrl: undefined }
              : m
          );
        const compacted: AiAssistantHistoryStore = {
          deen: pruneOldThumbnails(normalized.deen),
          general: pruneOldThumbnails(normalized.general),
        };
        window.localStorage.setItem(
          AI_HISTORY_STORAGE_KEY,
          JSON.stringify(compacted)
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  }
  return normalized;
}

export function clearAiAssistantHistory(
  mode: AiAssistantMode
): AiAssistantHistoryStore {
  const current = readAiAssistantHistory();
  const next: AiAssistantHistoryStore = {
    ...current,
    [mode]: [],
  };
  return writeAiAssistantHistory(next);
}

function extractSearchKeywords(query: string): string[] {
  const cleaned = query
    .replace(/[?.,!;:"'()[\]{}]/g, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !QUERY_STOP_WORDS.has(t.toLowerCase()));

  const unique: string[] = [];
  for (const t of tokens) {
    const lower = t.toLowerCase();
    if (!unique.some((u) => u.toLowerCase() === lower)) {
      unique.push(t);
    }
    if (unique.length >= 4) break;
  }
  return unique;
}

export async function gatherDeenContextSnippets(
  query: string
): Promise<AiContextSnippet[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const snippets: AiContextSnippet[] = [];
  const seenKeys = new Set<string>();
  const pushUnique = (item: AiContextSnippet) => {
    const key = `${item.sourceType}:${item.reference}`.toLowerCase();
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    snippets.push(item);
  };

  // 1. Check explicit Surah:Ayah or Surah/QuickJump catalog matches
  const colonMatch = trimmed.match(/\b(\d{1,3})\s*[:./]\s*(\d{1,3})\b/);
  if (colonMatch) {
    const surahNum = Number(colonMatch[1]);
    const ayahNum = Number(colonMatch[2]);
    const meta = getSurahMetaByNumber(surahNum);
    if (meta && ayahNum >= 1 && ayahNum <= meta.numberOfAyahs) {
      pushUnique({
        sourceType: 'catalog',
        reference: `Surah ${meta.englishName} (${meta.hindiName}) ${meta.number}:${ayahNum}`,
        title: `${meta.englishNameTranslation} · ${meta.numberOfAyahs} Ayahs`,
        text: `Matched Surah ${meta.number} (${meta.englishName} / ${meta.hindiName}), Ayah ${ayahNum}.`,
      });
    }
  }

  for (const jump of searchQuickJumps(trimmed).slice(0, 3)) {
    pushUnique({
      sourceType: 'catalog',
      reference: `Surah ${jump.surahNumber}:${jump.ayahNumber}`,
      title: jump.label,
      text: `${jump.label} — ${jump.sublabel}`,
    });
  }

  const keywords = extractSearchKeywords(trimmed);
  for (const term of [trimmed, ...keywords]) {
    for (const surah of searchSurahCatalog(term).slice(0, 2)) {
      pushUnique({
        sourceType: 'catalog',
        reference: `Surah ${surah.englishName} #${surah.number}`,
        title: `${surah.hindiName} · ${surah.englishNameTranslation}`,
        text: `Surah ${surah.number}: ${surah.englishName} (${surah.name} / ${surah.hindiName}), ${surah.numberOfAyahs} Ayahs (${surah.revelationType}).`,
      });
    }
    if (snippets.length >= 4) break;
  }

  // 2. Search locally cached IndexedDB Hadiths + offline Quran Surahs in parallel
  const searchTerms = keywords.length > 0 ? keywords : [trimmed];
  const [hadithResultLists, offlineQuranLists] = await Promise.all([
    Promise.all(
      searchTerms.slice(0, 3).map((term) =>
        searchOfflineHadithKeyword(term).catch(() => [])
      )
    ),
    Promise.all(
      searchTerms.slice(0, 3).map((term) =>
        searchOfflineQuranKeyword(term).catch(() => [])
      )
    ),
  ]);

  for (const hitList of offlineQuranLists) {
    for (const hit of hitList.slice(0, 4)) {
      pushUnique({
        sourceType: 'quran',
        reference: `Surah ${hit.surahEnglishName} ${hit.surahNumber}:${hit.ayahNumberInSurah}`,
        title: 'Offline Al-Quran Cache',
        text: hit.hindiSnippet.slice(0, 420),
      });
    }
  }

  for (const hitList of hadithResultLists) {
    for (const hit of hitList.slice(0, 4)) {
      pushUnique({
        sourceType: 'hadith',
        reference: `${hit.bookEnglishName} #${hit.hadithNumber}`,
        title: hit.sectionTitle || `Chapter ${hit.sectionNumber}`,
        text: hit.hindiSnippet.slice(0, 420),
      });
    }
  }

  // 3. Optional online Quran Hindi keyword fallback if local Quran matches are scarce
  const quranCount = snippets.filter((s) => s.sourceType === 'quran').length;
  const isOnline =
    typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (quranCount < 2 && isOnline && searchTerms[0] && searchTerms[0].length >= 3) {
    try {
      const onlineHits = await searchQuranHindiKeyword(
        searchTerms[0],
        AbortSignal.timeout(4500)
      );
      for (const hit of onlineHits.slice(0, 3)) {
        pushUnique({
          sourceType: 'quran',
          reference: `Surah ${hit.surahEnglishName} ${hit.surahNumber}:${hit.ayahNumberInSurah}`,
          title: 'Al-Quran Hindi Search',
          text: hit.hindiSnippet.slice(0, 420),
        });
      }
    } catch {
      // Non-fatal; continue with offline matches
    }
  }

  return snippets.slice(0, 12);
}

export interface CompressedScanImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewThumbnailDataUrl: string;
  width: number;
  height: number;
}

interface BarcodeDetectorHitLike {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (
    image: ImageBitmap | HTMLImageElement | HTMLCanvasElement | Blob
  ) => Promise<BarcodeDetectorHitLike[]>;
}

type BarcodeDetectorCtor = new (options?: {
  formats?: string[];
}) => BarcodeDetectorLike;

function loadImageElementFromBlob(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read selected image. Please try another photo.'));
    };
    img.src = objectUrl;
  });
}

function drawResizedJpeg(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): { dataUrl: string; width: number; height: number } {
  const srcWidth = img.naturalWidth || img.width || 1;
  const srcHeight = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser image processor unavailable.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width,
    height,
  };
}

/**
 * 100% zero-storage in-memory compression (max 800px for Gemini Vision, tiny 180px thumbnail for local UI).
 * Never uploads images to Supabase Storage or any third-party host.
 */
export async function compressScanImageInMemory(
  file: File
): Promise<CompressedScanImage> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Selected photo is too large (max 20 MB).');
  }

  const img = await loadImageElementFromBlob(file);
  const full = drawResizedJpeg(img, 800, 0.82);
  const thumb = drawResizedJpeg(img, 180, 0.66);

  const commaIdx = full.dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? full.dataUrl.slice(commaIdx + 1) : full.dataUrl;

  return {
    base64,
    mimeType: 'image/jpeg',
    previewThumbnailDataUrl: thumb.dataUrl,
    width: full.width,
    height: full.height,
  };
}

/**
 * Local in-browser QR code & barcode decoder using native BarcodeDetector when supported.
 * Always falls back cleanly to [] without blocking image scanning.
 */
export async function detectQrOrBarcodesLocally(file: File): Promise<string[]> {
  if (typeof window === 'undefined') return [];
  const win = window as unknown as {
    BarcodeDetector?: BarcodeDetectorCtor;
  };
  const Detector = win.BarcodeDetector;
  if (typeof Detector !== 'function') {
    return [];
  }

  let detector: BarcodeDetectorLike;
  try {
    detector = new Detector({
      formats: [
        'qr_code',
        'ean_13',
        'ean_8',
        'upc_a',
        'upc_e',
        'code_128',
        'code_39',
        'aztec',
        'data_matrix',
        'pdf417',
      ],
    });
  } catch {
    try {
      detector = new Detector();
    } catch {
      return [];
    }
  }

  let bitmap: ImageBitmap | null = null;
  try {
    let source: ImageBitmap | HTMLImageElement;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      source = bitmap;
    } else {
      source = await loadImageElementFromBlob(file);
    }

    const hits = await detector.detect(source);
    if (!Array.isArray(hits) || hits.length === 0) return [];

    const unique: string[] = [];
    const seen = new Set<string>();
    for (const hit of hits) {
      const value = typeof hit?.rawValue === 'string' ? hit.rawValue.trim() : '';
      if (!value || seen.has(value)) continue;
      seen.add(value);
      unique.push(value.slice(0, 500));
      if (unique.length >= 6) break;
    }
    return unique;
  } catch {
    return [];
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      try {
        bitmap.close();
      } catch {
        // ignore cleanup error
      }
    }
  }
}

export async function sendAiAssistantMessage(params: {
  mode: AiAssistantMode;
  message: string;
  history: AiChatMessage[];
  contextSnippets?: AiContextSnippet[];
  imageBase64?: string;
  imageMimeType?: string;
  decodedQrTexts?: string[];
  signal?: AbortSignal;
}): Promise<SendAiAssistantResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const accessToken = session?.access_token;

  if (!accessToken) {
    throw new Error('Please sign in to use the Family Deen AI Assistant.');
  }

  const compactHistory = params.history
    .filter((m) => m.mode === params.mode)
    .slice(-8)
    .map((m) => ({
      role: m.role,
      content:
        m.decodedQrCodes && m.decodedQrCodes.length > 0
          ? `${m.content}\n[Decoded QR/Barcode: ${m.decodedQrCodes.join(' | ')}]`
          : m.content,
    }));

  const hasImage = Boolean(params.imageBase64 && params.imageBase64.trim());
  const aiApiUrl = buildBackendApiUrl('/api/ai-assistant');
  if (!aiApiUrl) {
    throw new Error(
      'AI Assistant server URL is not configured for this offline APK build.'
    );
  }

  const resp = await fetch(aiApiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      mode: params.mode,
      message: params.message,
      history: compactHistory,
      contextSnippets:
        params.mode === 'deen' ? params.contextSnippets || [] : [],
      ...(hasImage
        ? {
            imageBase64: params.imageBase64,
            imageMimeType: params.imageMimeType || 'image/jpeg',
          }
        : {}),
      ...(params.decodedQrTexts && params.decodedQrTexts.length > 0
        ? { decodedQrTexts: params.decodedQrTexts }
        : {}),
    }),
    signal: params.signal ?? AbortSignal.timeout(hasImage ? 35_000 : 25_000),
  });

  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'AI Assistant backend is unreachable right now. Please try again later.'
    );
  }

  if (!resp.ok) {
    const errPayload = (await resp.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      errPayload.error || `AI request failed (${resp.status}). Please try again.`
    );
  }

  const json = (await resp.json()) as Partial<SendAiAssistantResult>;
  return {
    reply:
      typeof json.reply === 'string' && json.reply.trim()
        ? json.reply.trim()
        : 'Jawab abhi generate nahi ho saka. Kripya dubara koshish karein.',
    model: typeof json.model === 'string' ? json.model : null,
    quotaFallback: Boolean(json.quotaFallback),
    fallbackReason:
      typeof json.fallbackReason === 'string' ? json.fallbackReason : undefined,
  };
}

export function updateAiAssistantMessageHindi(params: {
  mode: AiAssistantMode;
  messageId: string;
  hindiContent?: string;
  showHindi: boolean;
}): AiAssistantHistoryStore {
  const current = readAiAssistantHistory();
  const updatedList = current[params.mode].map((msg) => {
    if (msg.id !== params.messageId) return msg;
    const nextHindi =
      typeof params.hindiContent === 'string' && params.hindiContent.trim()
        ? params.hindiContent.trim()
        : msg.hindiContent;
    return {
      ...msg,
      hindiContent: nextHindi,
      showHindi: Boolean(params.showHindi && nextHindi),
    };
  });
  return writeAiAssistantHistory({
    ...current,
    [params.mode]: updatedList,
  });
}

export async function translateAiReplyToHindiDevanagari(params: {
  text: string;
  signal?: AbortSignal;
}): Promise<string> {
  const cleanText = params.text.trim().slice(0, 4000);
  if (!cleanText) {
    throw new Error('No message text to translate.');
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const accessToken = session?.access_token;

  if (!accessToken) {
    throw new Error('Please sign in to translate AI replies.');
  }

  const aiTranslateUrl = buildBackendApiUrl('/api/ai-assistant');
  if (!aiTranslateUrl) {
    throw new Error(
      'Hindi translation server is not configured for this offline APK build.'
    );
  }

  const resp = await fetch(aiTranslateUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      action: 'translate_hi',
      textToTranslate: cleanText,
    }),
    signal: params.signal ?? AbortSignal.timeout(25_000),
  });

  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Hindi translation service is unreachable right now. Please try again later.'
    );
  }

  if (!resp.ok) {
    const errPayload = (await resp.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      errPayload.error || `Translation failed (${resp.status}). Please try again.`
    );
  }

  const json = (await resp.json()) as Partial<SendAiAssistantResult>;
  const translated = typeof json.reply === 'string' ? json.reply.trim() : '';

  if (json.quotaFallback || !translated || !/[\u0900-\u097F]/.test(translated)) {
    throw new Error(
      'Hindi translation abhi uplabdh nahi ho paaya (AI load ya quota limit). Thodi der baad dubara koshish karein.'
    );
  }

  return translated;
}

export interface AiSmartSuggestion {
  id: string;
  text: string;
  subtitle: string;
  kind: 'recent' | 'quran' | 'fiqh' | 'general';
}

interface CuratedSuggestionSeed {
  text: string;
  subtitle: string;
  keywords: string;
}

const DEEN_FIQH_SUGGESTION_SEEDS: CuratedSuggestionSeed[] = [
  {
    text: 'Jummah ki namaz mein kitni Farz aur Sunnat rakatein hain?',
    subtitle: 'Namaz & Jummah',
    keywords: 'jummah jumma friday namaz rakat farz sunnat जुम्मा नमाज़',
  },
  {
    text: 'Wazu ke faraiz aur sunnatein kya hain?',
    subtitle: 'Taharah & Wazu',
    keywords: 'wazu wudu wuzu faraiz sunnat farz taharah वज़ू',
  },
  {
    text: 'Tahajjud ki namaz ka tareeqa aur waqt kya hai?',
    subtitle: 'Nawafil & Ibadat',
    keywords: 'tahajjud night prayer namaz waqt tareeqa तहज्जुद',
  },
  {
    text: 'Roza kin cheezon se toot jata hai?',
    subtitle: 'Roza & Ramazan',
    keywords: 'roza ramzan ramadan fasting tootna sahri iftar रोज़ा रमज़ान',
  },
  {
    text: 'Zakat kis par farz hai aur kitni deni hoti hai?',
    subtitle: 'Zakat & Nisab',
    keywords: 'zakat zakaat nisab charity gold silver farz ज़कात',
  },
  {
    text: 'Subah aur shaam ki masnoon duayein batayein',
    subtitle: 'Masnoon Duayein',
    keywords: 'subah shaam morning evening dua azkar masnoon दुआ सुबह शाम',
  },
  {
    text: 'Ghusl ka masnoon tareeqa aur faraiz kya hain?',
    subtitle: 'Taharah & Ghusl',
    keywords: 'ghusl gusl bath farz sunnat tareeqa ग़ुस्ल',
  },
  {
    text: 'Fajr, Zuhr, Asr, Maghrib aur Isha ki rakaton ki tafseel batayein',
    subtitle: '5 Waqt Namaz',
    keywords: 'fajr zuhr zohar asr maghrib isha witr rakat namaz फज्र नमाज़',
  },
  {
    text: 'Niyat aur ikhlas par Sihah Sittah ki Hadith batayein',
    subtitle: 'Al-Hadith · Bukhari #1',
    keywords: 'niyat ikhlas intention bukhari hadith sihah sittah नियत हदीस',
  },
  {
    text: 'Maa-baap ke huqooq par Quran aur Hadith ki roshni mein batayein',
    subtitle: 'Huqooq-ul-Ibad',
    keywords: 'maa baap parents walidain mother father huqooq अम्मी अब्बू वालिदैन',
  },
  {
    text: 'Sadqa aur khairat ki fazilat Quran o Hadith se batayein',
    subtitle: 'Sadqa & Khairat',
    keywords: 'sadqa sadaqah khairat charity fazilat सदक़ा',
  },
  {
    text: 'Qaza namaz padhne ka sahi tareeqa kya hai?',
    subtitle: 'Namaz Masail',
    keywords: 'qaza kaza missed namaz prayer tareeqa क़ज़ा',
  },
  {
    text: 'Safar mein Qasr namaz ke ahkaam kya hain?',
    subtitle: 'Safar & Qasr',
    keywords: 'safar travel qasr kasr namaz distance मुसाफिर क़स्र',
  },
  {
    text: 'Namaz-e-Janazah ka tareeqa aur dua batayein',
    subtitle: 'Janazah & Dua',
    keywords: 'janazah janaza funeral dua namaz जनाज़ा',
  },
  {
    text: 'Sajda Sahw kab aur kaise kiya jata hai?',
    subtitle: 'Namaz Masail',
    keywords: 'sajda sahw sahu mistake namaz सजदा सह्व',
  },
  {
    text: 'नमाज़ में खुशू और ध्यान कैसे बढ़ाएं?',
    subtitle: 'Namaz & Khushu',
    keywords: 'नमाज़ खुशू ध्यान namaz khushu focus',
  },
  {
    text: 'घर में बरकत और सुकून के लिए क़ुरआन और सुन्नत की दुआएं बताएं',
    subtitle: 'Masnoon Duayein',
    keywords: 'घर बरकत सुकून दुआ ghar barkat sukoon dua',
  },
];

const GENERAL_SUGGESTION_SEEDS: CuratedSuggestionSeed[] = [
  {
    text: 'Parivaar ke liye ek pyara Jummah / Eid Mubarak message likh dein',
    subtitle: 'Family Message',
    keywords: 'family parivaar message wish jummah eid salam संदेश',
  },
  {
    text: 'Ghar ke buzurgon ke liye healthy breakfast aur lunch ideas batayein',
    subtitle: 'Family Health & Meals',
    keywords: 'breakfast lunch healthy food meal buzurg sehri khana नाश्ता खाना',
  },
  {
    text: 'Bachon ke daily study aur screen-time routine ka simple plan banayein',
    subtitle: 'Kids Study Plan',
    keywords: 'bachon kids study homework routine timetable screen time पढ़ाई',
  },
  {
    text: 'Safar (travel) par nikalne se pehle zaroori packing checklist batayein',
    subtitle: 'Travel Checklist',
    keywords: 'travel safar packing checklist bag journey सफर',
  },
  {
    text: 'Monthly ghar ke kharch aur savings ka aasaan budget plan batayein',
    subtitle: 'Home Budget',
    keywords: 'budget kharch savings money ghar monthly हिसाब बजट',
  },
  {
    text: 'Is text ko aasaan Hindi aur polite English mein translate kar dein',
    subtitle: 'Translate & Draft',
    keywords: 'translate hindi english letter email draft लिखें अनुवाद',
  },
  {
    text: 'Doctor appointment par jaane se pehle poochne wale zaroori sawal batayein',
    subtitle: 'Health Prep',
    keywords: 'doctor health medicine appointment clinic दवाई डॉक्टर',
  },
  {
    text: 'Bachon ko sunane ke liye ek acchi moral story batayein',
    subtitle: 'Kids Story',
    keywords: 'story kahani kids moral bachon कहानी',
  },
];

export function getSmartAssistantSuggestions(params: {
  query: string;
  mode: AiAssistantMode;
  recentMessages: AiChatMessage[];
}): AiSmartSuggestion[] {
  const rawQuery = params.query.trim();
  if (!rawQuery) return [];

  const qLower = rawQuery.toLowerCase();
  const tokens = qLower.split(/\s+/).filter((t) => t.length >= 1);
  const results: AiSmartSuggestion[] = [];
  const seen = new Set<string>();

  const pushSuggestion = (item: AiSmartSuggestion) => {
    const key = item.text.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  // 1. Recent user queries from localStorage matching active mode
  const recentUserTexts: string[] = [];
  for (let i = params.recentMessages.length - 1; i >= 0; i -= 1) {
    const m = params.recentMessages[i];
    if (m.role === 'user' && m.mode === params.mode) {
      const txt = m.content.trim();
      if (txt && txt.toLowerCase().includes(qLower)) {
        recentUserTexts.push(txt);
        if (recentUserTexts.length >= 2) break;
      }
    }
  }
  for (let idx = 0; idx < recentUserTexts.length; idx += 1) {
    pushSuggestion({
      id: `recent-${idx}`,
      text: recentUserTexts[idx],
      subtitle: 'Recent search',
      kind: 'recent',
    });
  }

  // 2. Mode-specific smart matches
  if (params.mode === 'deen') {
    for (const jump of searchQuickJumps(rawQuery).slice(0, 2)) {
      pushSuggestion({
        id: `jump-${jump.id}`,
        text: `${jump.label} (${jump.surahNumber}:${jump.ayahNumber}) ka Hindi tarjuma aur fazilat batayein`,
        subtitle: `Al-Quran · ${jump.sublabel}`,
        kind: 'quran',
      });
    }

    const colonMatch = rawQuery.match(/^(\d{1,3})\s*[:./]\s*(\d{1,3})$/);
    for (const surah of searchSurahCatalog(rawQuery).slice(0, 3)) {
      const text = colonMatch
        ? `Surah ${surah.englishName} (${surah.number}:${colonMatch[2]}) ka Hindi tarjuma aur tafseer batayein`
        : `Surah ${surah.englishName} (${surah.hindiName}) ki fazilat aur khulasa batayein`;
      pushSuggestion({
        id: `surah-${surah.number}`,
        text,
        subtitle: `Surah #${surah.number} · ${surah.englishNameTranslation}`,
        kind: 'quran',
      });
    }

    const scoredSeeds = DEEN_FIQH_SUGGESTION_SEEDS.map((seed) => {
      const hay = `${seed.text} ${seed.subtitle} ${seed.keywords}`.toLowerCase();
      let score = 0;
      if (seed.text.toLowerCase().includes(qLower)) score += 3;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { seed, score };
    })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { seed } of scoredSeeds.slice(0, 4)) {
      pushSuggestion({
        id: `fiqh-${seed.text.slice(0, 24)}`,
        text: seed.text,
        subtitle: seed.subtitle,
        kind: 'fiqh',
      });
    }

    if (results.length < 5 && rawQuery.length >= 2) {
      pushSuggestion({
        id: 'deen-custom-ref',
        text: `${rawQuery} ke baare mein Quran aur Sihah Sittah ki roshni mein batayein`,
        subtitle: 'Deen Ilm Search',
        kind: 'fiqh',
      });
    }
  } else {
    const scoredGeneral = GENERAL_SUGGESTION_SEEDS.map((seed) => {
      const hay = `${seed.text} ${seed.subtitle} ${seed.keywords}`.toLowerCase();
      let score = 0;
      if (seed.text.toLowerCase().includes(qLower)) score += 3;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { seed, score };
    })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { seed } of scoredGeneral.slice(0, 4)) {
      pushSuggestion({
        id: `gen-${seed.text.slice(0, 24)}`,
        text: seed.text,
        subtitle: seed.subtitle,
        kind: 'general',
      });
    }

    if (results.length < 5 && rawQuery.length >= 2) {
      pushSuggestion({
        id: 'gen-explain',
        text: `${rawQuery} ke baare mein aasaan Hindi / Hinglish mein samjhayein`,
        subtitle: 'Quick Explain',
        kind: 'general',
      });
      pushSuggestion({
        id: 'gen-steps',
        text: `${rawQuery} ke liye ek practical step-by-step plan batayein`,
        subtitle: 'Step-by-Step Guide',
        kind: 'general',
      });
    }
  }

  return results.slice(0, 7);
}
