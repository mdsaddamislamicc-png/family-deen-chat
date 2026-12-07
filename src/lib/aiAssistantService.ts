import { searchOfflineHadithKeyword } from './hadithService';
import {
  getSurahMetaByNumber,
  searchQuickJumps,
  searchSurahCatalog,
} from './quranCatalog';
import {
  fetchSurahWithHindi,
  searchOfflineQuranKeyword,
  searchQuranHindiKeyword,
} from './quranService';
import {
  buildBackendApiUrl,
  isNativeCapacitorPlatform,
} from './capacitorBridge';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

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
  /\b(hemoglobin|haemoglobin|cbc|wbc|rbc|platelets?|hba1c|cholesterol|triglycerides?|thyroid|tsh|creatinine|bilirubin|uric\s*acid|ferritin|sgot|sgpt|esr|mcv|mchc|lft|kft|lipid\s*profile|ultrasound|sonography|x-?ray|ecg|ekg|mri|ct\s*scan|prescription|rx|dawai\w*|dava\w*|medicines?|medications?|capsules?|syrups?|ointment|eye\s*drops|ear\s*drops|inhaler|antibiotics?|painkillers?|paracetamol|dolo|crocin|ibuprofen|combiflam|metformin|insulin|amoxicillin|azithromycin|pantoprazole|omeprazole|cetirizine|aspirin|multivitamin|dosage|dose|side\s*effects?|pharmacy|chemist|pathology|diagnostics?|blood\s*(?:test|report|count|sugar|pressure|group)|urine\s*test|stool\s*test|lab\s*report|medical\s*(?:report|test|checkup|advice|condition|help|emergency)|health\s*(?:report|checkup|issue|problem|condition)|sugar\s*(?:level|high|low|kam|zyada|jyada|badh\w*|patient|mareez|ki\s*bimari)|(?:high|low)\s*bp|bp\s*(?:high|low|kam|zyada|jyada|badh\w*|check|normal|ki\s*dawai|machine)|khoon\s*ki\s*(?:kami|jaanch)|vitamin\s*(?:b-?12|d-?3)|vitamin\s*[a-e0-9]*\s*(?:deficiency|kami|level|test|report|low|high|tablet|capsule|supplement|injection|drops|syrup|dose|dosage)|(?:deficiency|kami)\s+of\s+vitamin|deficiency|ana?emia|diabetes|hypertension|b(?:i|ee?)mar\w*|bukhar|fever|viral|typhoid|dengue|malaria|jaundice|piliya|tabiyat|khansi|cough|zuka+m|nazla|sore\s*throat|gale\s*mein\s*dard|s[ai]r\s*dard|headache|migraine|pet\s*dard|stomach\s*(?:pain|ache|infection|upset)|acidity|gastric|constipation|kabz|diarrhea|loose\s*motion|vomiting|ulti|chakkar|dizziness|kamzori|weakness|body\s*pain|badan\s*dard|joint\s*pain|jodon\s*ka\s*dard|kamar\s*dard|back\s*pain|chest\s*pain|seene\s*mein\s*dard|toothache|daant\s*dard|infection|allergy|asthma|dama|breathing\s*problem|saans\s*(?:phool\w*|lene)|disease|illness|symptoms?|lakshan|treatment|ila+j|upchar|diagnosis|surgery|fracture|zakhm|khujli|itching|swelling|sujan|pregnan(?:t|cy)|pcos|pcod|kidney\s*stone|pathri|fatty\s*liver|heart\s*(?:problem|disease|attack|patient|pain)|doctors?|physicians?|cardiologist|dermatologist|pediatrician|gynecologist|dentist|hospital|clinic|opd|icu|patients?|mareez|mariz)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g\/dl|mg\/dl|mmol\/l|iu\/l)\b/i;

const MEDICAL_DEVANAGARI_REGEX =
  /(दवाई|दवाइयाँ|दवाइयां|दवा|डॉक्टर|अस्पताल|क्लीनिक|बीमारी|बीमार|बुखार|तबीयत|खांसी|जुकाम|नज़ला|दर्द|सिरदर्द|इंफेक्शन|संक्रमण|एलर्जी|अस्थमा|दमा|इलाज|उपचार|लक्षण|मरीज़|मरीज|हीमोग्लोबिन|शुगर|मधुमेह|डायबिटीज|ब्लड\s*प्रेशर|बीपी|थायराइड|कोलेस्ट्रॉल|रक्तचाप|खून\s*की\s*जांच|खून\s*की\s*कमी|एनीमिया|कैप्सूल|सिरप|मलहम|एंटीबायोटिक|पैरासिटामोल|इंसुलिन|लैब\s*रिपोर्ट|मेडिकल\s*रिपोर्ट|जांच\s*रिपोर्ट|एक्स-?रे|अल्ट्रासाउंड|पर्ची|खुराक|विटामिन\s*(?:बी\s*12|डी\s*3?|की\s*कमी|कैप्सूल|टैबलेट|सप्लीमेंट|रिपोर्ट|जांच)|(?:गोली|खुराक|एमजी|खान[ेा]|लेन[ेा]|काम\s*आती).*टैबलेट|टैबलेट.*(?:गोली|खुराक|एमजी|खान[ेा]|लेन[ेा]|काम\s*आती))/;

const MEDICAL_URDU_REGEX =
  /(دوائی|دوائیاں|دوا|ڈاکٹر|ہسپتال|کلینک|بیماری|بیمار|بخار|طبیعت|کھانسی|زکام|نزلہ|درد|سردرد|انفیکشن|الرجی|دمہ|علاج|علامات|مریض|ہیموگلوبن|شوگر|ذیابیطس|بلڈ\s*پریشر|بلڈ\s*ٹیسٹ|تھائرائیڈ|کولیسٹرول|خون\s*کی\s*کمی|خون\s*کا\s*ٹیسٹ|کیپسول|سیرپ|مرہم|اینٹی\s*بائیوٹک|میڈیکل\s*رپورٹ|لیب\s*رپورٹ|ٹیسٹ\s*رپورٹ|ایکس\s*رے|الٹراساؤنڈ|نسخہ|خوراک)/;

const TECH_TABLET_CONTEXT_REGEX =
  /\b(?:screen[\s-]*time|ipad|android|mobile|smart\s*phone|phone|laptop|computer|pc|gadget|device|battery|charg(?:er|ing)|wifi|wi-fi|youtube|cartoon|video\s*game|gaming|online\s*class|study|homework|school|apps?)\b/i;

const MEDICINE_TABLET_CUE_REGEX =
  /\b(?:\d+\s*(?:mg|mcg)|strip|patti|goli|khane|khana|lena|leni|kaam\s*aati|use|uses|subah|shaam|raat|dard|bukhar|fever|pain|cold|cough|infection|prescrib\w*|salt|composition|generic)\b/i;

export function isMedicalGeneralAiContent(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  if (
    MEDICAL_LATIN_REGEX.test(text) ||
    MEDICAL_DEVANAGARI_REGEX.test(text) ||
    MEDICAL_URDU_REGEX.test(text)
  ) {
    return true;
  }
  if (
    /\btablets?\b/i.test(text) &&
    !TECH_TABLET_CONTEXT_REGEX.test(text) &&
    MEDICINE_TABLET_CUE_REGEX.test(text)
  ) {
    return true;
  }
  return false;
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

const HINGLISH_TO_DEVANAGARI_TERMS: Record<string, string> = {
  namaz: 'नमाज़',
  salah: 'नमाज़',
  salat: 'नमाज़',
  roza: 'रोज़ा',
  ramzan: 'रमज़ान',
  ramadan: 'रमज़ान',
  zakat: 'ज़कात',
  zakaat: 'ज़कात',
  sabr: 'सब्र',
  patience: 'धैर्य',
  shukr: 'शुक्र',
  dua: 'दुआ',
  duayein: 'दुआ',
  wazu: 'वज़ू',
  wudu: 'वज़ू',
  ghusl: 'ग़ुस्ल',
  jannat: 'जन्नत',
  jahannam: 'जहन्नम',
  tauba: 'तौबा',
  tawbah: 'तौबा',
  sadqa: 'सदक़ा',
  sadaqah: 'सदक़ा',
  khairat: 'दान',
  niyat: 'नियत',
  ikhlas: 'इख्लास',
  jummah: 'जुम्मा',
  jumma: 'जुम्मा',
  hajj: 'हज',
  umrah: 'उमरा',
  walidain: 'माता-पिता',
  parents: 'माता-पिता',
  rehmat: 'दया',
  rahmat: 'दया',
  maghfirat: 'क्षमा',
  rizq: 'रोज़ी',
  barkat: 'बरकत',
  iman: 'ईमान',
  imaan: 'ईमान',
  taqwa: 'तक़वा',
  nikah: 'निकाह',
  tahajjud: 'तहज्जुद',
  kursi: 'कुर्सी',
  allah: 'अल्लाह',
  rasool: 'रसूल',
  nabi: 'नबी',
  quran: 'क़ुरआन',
};

function expandDeenSearchTerms(keywords: string[], fallbackQuery: string): string[] {
  const base = keywords.length > 0 ? keywords : [fallbackQuery];
  const expanded: string[] = [];
  const seen = new Set<string>();
  const add = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    expanded.push(clean);
  };
  for (const term of base) {
    add(term);
    const mapped = HINGLISH_TO_DEVANAGARI_TERMS[term.toLowerCase()];
    if (mapped) add(mapped);
  }
  return expanded.slice(0, 6);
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

  let explicitSurahAyah: { surahNumber: number; ayahNumber: number } | null = null;

  // 1. Check explicit Surah:Ayah or Surah/QuickJump catalog matches
  const colonMatch = trimmed.match(/\b(\d{1,3})\s*[:./]\s*(\d{1,3})\b/);
  if (colonMatch) {
    const surahNum = Number(colonMatch[1]);
    const ayahNum = Number(colonMatch[2]);
    const meta = getSurahMetaByNumber(surahNum);
    if (meta && ayahNum >= 1 && ayahNum <= meta.numberOfAyahs) {
      explicitSurahAyah = { surahNumber: meta.number, ayahNumber: ayahNum };
      pushUnique({
        sourceType: 'catalog',
        reference: `Surah ${meta.englishName} (${meta.hindiName}) ${meta.number}:${ayahNum}`,
        title: `${meta.englishNameTranslation} · ${meta.numberOfAyahs} Ayahs`,
        text: `Matched Surah ${meta.number} (${meta.englishName} / ${meta.hindiName}), Ayah ${ayahNum}.`,
      });
    }
  }

  const matchedJumps = searchQuickJumps(trimmed).slice(0, 3);
  for (const jump of matchedJumps) {
    if (!explicitSurahAyah && jump.surahNumber && jump.ayahNumber) {
      explicitSurahAyah = {
        surahNumber: jump.surahNumber,
        ayahNumber: jump.ayahNumber,
      };
    }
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

  // 1b. If an exact Surah:Ayah or QuickJump matched (e.g. 2:255 / Ayatul Kursi), pull real Ayah text from cache/alquran.cloud
  const exactAyahPromise = explicitSurahAyah
    ? Promise.race([
        fetchSurahWithHindi(explicitSurahAyah.surahNumber)
          .then((surah) => {
            const target = surah.ayahs.find(
              (a) => a.numberInSurah === explicitSurahAyah!.ayahNumber
            );
            if (!target) return null;
            return {
              surah,
              ayah: target,
            };
          })
          .catch(() => null),
        new Promise<null>((resolve) =>
          globalThis.setTimeout(() => resolve(null), 3500)
        ),
      ])
    : Promise.resolve(null);

  // 2. Search locally cached IndexedDB Hadiths + offline Quran Surahs (including Hinglish->Devanagari terms) in parallel
  const searchTerms = expandDeenSearchTerms(keywords, trimmed);
  const [exactAyahMatch, hadithResultLists, offlineQuranLists] = await Promise.all([
    exactAyahPromise,
    Promise.all(
      searchTerms.slice(0, 4).map((term) =>
        searchOfflineHadithKeyword(term).catch(() => [])
      )
    ),
    Promise.all(
      searchTerms.slice(0, 4).map((term) =>
        searchOfflineQuranKeyword(term).catch(() => [])
      )
    ),
  ]);

  if (exactAyahMatch) {
    const combinedText = [
      exactAyahMatch.ayah.arabicText,
      exactAyahMatch.ayah.hindiText,
    ]
      .filter(Boolean)
      .join(' — ');
    pushUnique({
      sourceType: 'quran',
      reference: `Surah ${exactAyahMatch.surah.meta.englishName} ${exactAyahMatch.surah.meta.number}:${exactAyahMatch.ayah.numberInSurah}`,
      title: `${exactAyahMatch.surah.meta.hindiName} · Exact Ayah`,
      text: combinedText.slice(0, 520),
    });
  }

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

  // 3. Direct public HTTPS Quran Hindi keyword search (alquran.cloud — works directly on native APK)
  const quranCount = snippets.filter((s) => s.sourceType === 'quran').length;
  const isOnline =
    typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const preferredHindiTerm =
    searchTerms.find((t) => /[\u0900-\u097F]/.test(t) && t.length >= 2) ||
    searchTerms.find((t) => t.length >= 3);
  if (quranCount < 2 && isOnline && preferredHindiTerm) {
    try {
      const onlineHits = await searchQuranHindiKeyword(
        preferredHindiTerm,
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

type AiTransportAttemptResult =
  | { ok: true; data: Partial<SendAiAssistantResult> }
  | {
      ok: false;
      kind: 'not_deployed' | 'network' | 'missing_key' | 'quota' | 'auth' | 'http';
      status?: number;
      errorCode?: string;
      error: string;
    };

const AI_EDGE_FN_NAME = 'ai-assistant';
export const PREFERRED_GEMINI_MODEL = 'gemini-4-hydrogen';
const AI_EDGE_NOT_FOUND_COOLDOWN_MS = 60_000;
let aiEdgeUnavailableUntilMs = 0;

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

function isRawNetworkErrorMessage(msg: string): boolean {
  return /failed to fetch|load failed|networkerror|network request failed|unable to send a request to the edge function/i.test(
    msg
  );
}

export function isDeprecatedModelErrorMessage(msg?: string | null): boolean {
  if (!msg) return false;
  return /no longer available|please update your code to use models\/|deprecated model|models\/gemini-[a-z0-9._-]+.*(?:not found|not supported|deprecated|unavailable)|is not supported for generatecontent/i.test(
    msg
  );
}

export function extractSuggestedGeminiModel(msg?: string | null): string | null {
  if (!msg) return null;
  const match =
    /use\s+(?:models\/)?(gemini-[a-zA-Z0-9][a-zA-Z0-9._-]{1,60})/i.exec(msg);
  if (!match) return null;
  const candidate = match[1].replace(/[.,;:!?)'"]+$/, '');
  if (/^gemini-(?:1\.|2\.0|pro$)/i.test(candidate)) return null;
  return candidate;
}

async function callHostedAiAssistantApi(params: {
  url: string;
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<AiTransportAttemptResult> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = globalThis.setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const resp = await fetch(params.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify(params.body),
      signal: controller.signal,
    });

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        kind: 'network',
        status: resp.status,
        error: 'Hosted AI endpoint returned a non-JSON response.',
      };
    }

    const json = (await resp.json().catch(() => ({}))) as Partial<SendAiAssistantResult> & {
      error?: string;
    };

    if (!resp.ok) {
      if (resp.status === 401) {
        return {
          ok: false,
          kind: 'auth',
          status: 401,
          error: json.error || 'Session expired. Please sign in again.',
        };
      }
      if (resp.status === 429 || json.fallbackReason === 'quota_exhausted') {
        return {
          ok: false,
          kind: 'quota',
          status: 429,
          error:
            json.error ||
            'Abhi AI service par temporary quota limit hai. Thodi der baad dubara koshish karein.',
        };
      }
      if (json.fallbackReason === 'missing_api_key') {
        return {
          ok: false,
          kind: 'missing_key',
          status: resp.status,
          error: json.error || 'AI service API key is not configured on the server.',
        };
      }
      if (resp.status === 404 && !isDeprecatedModelErrorMessage(json.error)) {
        return {
          ok: false,
          kind: 'not_deployed',
          status: 404,
          error: json.error || 'AI backend route not found.',
        };
      }
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        error: json.error || `AI request failed (${resp.status}).`,
      };
    }

    return { ok: true, data: json };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Network request failed.';
    return {
      ok: false,
      kind: 'network',
      error: isAbortError(err) ? 'AI request timed out.' : msg,
    };
  } finally {
    globalThis.clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function callSupabaseAiAssistantEdgeFunction(params: {
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
  bypassCooldown?: boolean;
}): Promise<AiTransportAttemptResult> {
  if (!params.bypassCooldown && Date.now() < aiEdgeUnavailableUntilMs) {
    return {
      ok: false,
      kind: 'not_deployed',
      status: 404,
      error: 'Supabase Edge Function "ai-assistant" is not deployed yet.',
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });
  if (params.signal?.aborted) {
    controller.abort();
  }

  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, params.timeoutMs);

  try {
    const raced = await supabase.functions.invoke(AI_EDGE_FN_NAME, {
      body: params.body,
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
      signal: controller.signal,
    });

    if (raced.error) {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (timedOut) {
        return {
          ok: false,
          kind: 'network',
          errorCode: 'client_timeout',
          error: 'AI Edge Function se jawab aane mein zyada waqt lag gaya (timeout).',
        };
      }
      const errObj = raced.error as {
        message?: string;
        status?: number;
        isTimeout?: boolean;
        context?: Response | { status?: number };
      };
      let status = errObj.status;
      let serverMsg = '';
      let fallbackReason = '';
      let errorCode = '';

      if (errObj.context && typeof (errObj.context as Response).status === 'number') {
        status = (errObj.context as Response).status;
        if (typeof (errObj.context as Response).clone === 'function') {
          try {
            const parsed = (await (errObj.context as Response)
              .clone()
              .json()) as {
              error?: string;
              fallbackReason?: string;
              errorCode?: string;
            };
            if (typeof parsed?.error === 'string') serverMsg = parsed.error;
            if (typeof parsed?.fallbackReason === 'string') {
              fallbackReason = parsed.fallbackReason;
            }
            if (typeof parsed?.errorCode === 'string') {
              errorCode = parsed.errorCode;
            }
          } catch {
            // ignore non-JSON error body
          }
        }
      }

      const combinedMsg = serverMsg || String(errObj.message || '');
      if (
        fallbackReason === 'missing_api_key' ||
        fallbackReason === 'invalid_api_key' ||
        errorCode === 'api_key_invalid' ||
        /GEMINI_API_KEY|api\s*key\s*not\s*valid|invalid\s*api\s*key/i.test(
          combinedMsg
        )
      ) {
        return {
          ok: false,
          kind: 'missing_key',
          status: status || 503,
          errorCode: errorCode || fallbackReason || 'missing_api_key',
          error:
            serverMsg ||
            'GEMINI_API_KEY secret Supabase Edge Functions mein set ya valid nahi hai.',
        };
      }
      if (status === 401) {
        return {
          ok: false,
          kind: 'auth',
          status: 401,
          errorCode: errorCode || 'auth_401',
          error: serverMsg || 'Session expired. Please sign in again.',
        };
      }
      const isDeprecatedModelErr =
        fallbackReason === 'model_deprecated' ||
        errorCode === 'model_not_found' ||
        isDeprecatedModelErrorMessage(combinedMsg);
      if (isDeprecatedModelErr) {
        return {
          ok: false,
          kind: 'http',
          status: status || 502,
          errorCode: errorCode || 'model_not_found',
          error:
            serverMsg ||
            combinedMsg ||
            `Model unavailable. Retry with ${PREFERRED_GEMINI_MODEL}.`,
        };
      }
      const isExplicitFunctionMissing =
        /requested function was not found|function not found/i.test(
          combinedMsg
        ) || (status === 404 && !fallbackReason && !errorCode);
      if (isExplicitFunctionMissing) {
        aiEdgeUnavailableUntilMs = Date.now() + AI_EDGE_NOT_FOUND_COOLDOWN_MS;
        return {
          ok: false,
          kind: 'not_deployed',
          status: 404,
          errorCode: 'function_404',
          error: 'Supabase Edge Function "ai-assistant" is not deployed yet.',
        };
      }
      if (status === 429 || fallbackReason === 'quota_exhausted') {
        return {
          ok: false,
          kind: 'quota',
          status: 429,
          errorCode: 'quota_429',
          error:
            serverMsg ||
            'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.',
        };
      }
      const isEdgeSendFailed =
        /failed to send a request to the edge function|unable to send a request to the edge function/i.test(
          combinedMsg
        );
      if (isEdgeSendFailed) {
        return {
          ok: false,
          kind: 'network',
          status,
          errorCode: 'edge_fetch_failed',
          error:
            'Supabase Edge Function se connection nahi ban paaya (network, DNS, ya CORS block). Internet aur VITE_SUPABASE_URL check karein.',
        };
      }
      if (
        errObj.isTimeout ||
        fallbackReason === 'upstream_timeout' ||
        errorCode === 'upstream_timeout' ||
        isRawNetworkErrorMessage(combinedMsg)
      ) {
        return {
          ok: false,
          kind: 'network',
          status,
          errorCode:
            errorCode || (errObj.isTimeout ? 'client_timeout' : 'network_error'),
          error:
            serverMsg ||
            (errObj.isTimeout
              ? 'AI Edge Function timed out.'
              : 'Could not reach Supabase Edge Function.'),
        };
      }
      return {
        ok: false,
        kind: 'http',
        status,
        errorCode: errorCode || (status ? `http_${status}` : 'http_error'),
        error: serverMsg || 'AI Edge Function returned an error.',
      };
    }

    const data = (raced.data || {}) as Partial<SendAiAssistantResult> & {
      error?: string;
      errorCode?: string;
    };
    if (
      (data.error && !data.reply) ||
      (typeof data.reply === 'string' &&
        isDeprecatedModelErrorMessage(data.reply))
    ) {
      return {
        ok: false,
        kind:
          data.fallbackReason === 'missing_api_key' ||
          data.fallbackReason === 'invalid_api_key' ||
          data.errorCode === 'api_key_invalid'
            ? 'missing_key'
            : data.fallbackReason === 'quota_exhausted'
              ? 'quota'
              : 'http',
        errorCode: data.errorCode || data.fallbackReason || 'http_error',
        error: data.error || data.reply || 'AI model unavailable.',
      };
    }

    // Clear cooldown on successful call
    aiEdgeUnavailableUntilMs = 0;
    return { ok: true, data };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    if (timedOut || isAbortError(err)) {
      return {
        ok: false,
        kind: 'network',
        errorCode: 'client_timeout',
        error: 'AI Edge Function se jawab aane mein zyada waqt lag gaya (timeout).',
      };
    }
    return {
      ok: false,
      kind: 'network',
      errorCode: 'network_error',
      error: 'Could not reach Supabase Edge Function.',
    };
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

const DEFAULT_SUPABASE_EDGE_BASE_URL =
  'https://phwjkqscarbeykadtsyj.supabase.co';

function buildSupabaseEdgeFunctionUrl(fnName: string): string {
  const configured =
    typeof SUPABASE_URL === 'string'
      ? SUPABASE_URL.trim().replace(/\/+$/, '')
      : '';
  const base = /^https?:\/\/[a-z0-9.-]+/i.test(configured)
    ? configured
    : DEFAULT_SUPABASE_EDGE_BASE_URL;
  return `${base}/functions/v1/${fnName}`;
}

function sanitizeEdgeErrorSnippet(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/(?:AIza[0-9A-Za-z_-]{10,}|sb_(?:secret|publishable)_[0-9A-Za-z_-]+|eyJ[0-9A-Za-z_-]+\.[0-9A-Za-z_-]+\.[0-9A-Za-z_-]+)/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function classifyDirectEdgeErrorPayload(params: {
  status: number;
  serverMsg: string;
  fallbackReason: string;
  errorCode: string;
}): Extract<AiTransportAttemptResult, { ok: false }> {
  const { status, serverMsg, fallbackReason, errorCode } = params;
  const combinedMsg = serverMsg || '';

  if (
    fallbackReason === 'missing_api_key' ||
    fallbackReason === 'invalid_api_key' ||
    errorCode === 'api_key_invalid' ||
    /GEMINI_API_KEY|api\s*key\s*not\s*valid|invalid\s*api\s*key/i.test(
      combinedMsg
    )
  ) {
    return {
      ok: false,
      kind: 'missing_key',
      status: status || 503,
      errorCode: errorCode || fallbackReason || 'missing_api_key',
      error:
        serverMsg ||
        'GEMINI_API_KEY secret Supabase Edge Functions mein set ya valid nahi hai.',
    };
  }

  if (status === 401) {
    return {
      ok: false,
      kind: 'auth',
      status: 401,
      errorCode: errorCode || 'auth_401',
      error: serverMsg || 'Session expired. Please sign in again.',
    };
  }

  const isDeprecatedModelErr =
    fallbackReason === 'model_deprecated' ||
    errorCode === 'model_not_found' ||
    isDeprecatedModelErrorMessage(combinedMsg);
  if (isDeprecatedModelErr) {
    return {
      ok: false,
      kind: 'http',
      status: status || 502,
      errorCode: errorCode || 'model_not_found',
      error:
        serverMsg ||
        `Model unavailable (HTTP ${status || 502}). Retry with ${PREFERRED_GEMINI_MODEL}.`,
    };
  }

  const isExplicitFunctionMissing =
    /requested function was not found|function not found/i.test(combinedMsg) ||
    (status === 404 && !fallbackReason && !errorCode);
  if (isExplicitFunctionMissing) {
    aiEdgeUnavailableUntilMs = Date.now() + AI_EDGE_NOT_FOUND_COOLDOWN_MS;
    return {
      ok: false,
      kind: 'not_deployed',
      status: 404,
      errorCode: 'function_404',
      error: 'Supabase Edge Function "ai-assistant" is not deployed yet (HTTP 404).',
    };
  }

  if (status === 429 || fallbackReason === 'quota_exhausted') {
    return {
      ok: false,
      kind: 'quota',
      status: 429,
      errorCode: 'quota_429',
      error:
        serverMsg ||
        'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.',
    };
  }

  if (
    status === 504 ||
    fallbackReason === 'upstream_timeout' ||
    errorCode === 'upstream_timeout'
  ) {
    return {
      ok: false,
      kind: 'network',
      status: status || 504,
      errorCode: errorCode || 'upstream_timeout',
      error:
        serverMsg ||
        `AI Edge Function se jawab aane mein zyada waqt lag gaya (HTTP ${status || 504}).`,
    };
  }

  return {
    ok: false,
    kind: 'http',
    status,
    errorCode: errorCode || (status ? `http_${status}` : 'http_error'),
    error: serverMsg
      ? /http\s*\d{3}/i.test(serverMsg) || !status
        ? serverMsg
        : `${serverMsg} (HTTP ${status})`
      : `AI Edge Function returned HTTP ${status || 'error'}.`,
  };
}

/**
 * Direct HTTPS fallback for Native Android APK (`Capacitor.isNativePlatform()`).
 * Calls `https://<project>.supabase.co/functions/v1/ai-assistant` directly with
 * `apikey` + `Authorization: Bearer <user_or_anon_token>` whenever `supabase.functions.invoke`
 * fails on Android WebView or network wrappers, preserving the real HTTP status/error message.
 */
async function callSupabaseAiAssistantDirectFetch(params: {
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<AiTransportAttemptResult> {
  const endpoint = buildSupabaseEdgeFunctionUrl(AI_EDGE_FN_NAME);
  const anonKey =
    typeof SUPABASE_ANON_KEY === 'string' ? SUPABASE_ANON_KEY.trim() : '';
  const userToken = (params.accessToken || '').trim();
  const bearerToken = userToken || anonKey;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (anonKey) {
    headers.apikey = anonKey;
  }
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });
  if (params.signal?.aborted) {
    controller.abort();
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, params.timeoutMs);

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(params.body),
      signal: controller.signal,
    });

    const rawText = await resp.text().catch(() => '');
    let parsed: (Partial<SendAiAssistantResult> & {
      error?: string;
      message?: string;
      errorCode?: string;
    }) | null = null;

    if (rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
      try {
        const candidate = JSON.parse(rawText);
        if (candidate && typeof candidate === 'object') {
          parsed = candidate as Partial<SendAiAssistantResult> & {
            error?: string;
            message?: string;
            errorCode?: string;
          };
        }
      } catch {
        parsed = null;
      }
    }

    if (!resp.ok) {
      const serverMsg =
        (typeof parsed?.error === 'string' && parsed.error.trim()) ||
        (typeof parsed?.message === 'string' && parsed.message.trim()) ||
        sanitizeEdgeErrorSnippet(rawText);
      const fallbackReason =
        typeof parsed?.fallbackReason === 'string'
          ? parsed.fallbackReason.trim()
          : '';
      const errorCode =
        typeof parsed?.errorCode === 'string' ? parsed.errorCode.trim() : '';
      return classifyDirectEdgeErrorPayload({
        status: resp.status,
        serverMsg,
        fallbackReason,
        errorCode,
      });
    }

    if (!parsed) {
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        errorCode: `non_json_${resp.status}`,
        error: `AI Edge Function returned non-JSON response (HTTP ${resp.status}).`,
      };
    }

    if (
      (parsed.error && !parsed.reply) ||
      (typeof parsed.reply === 'string' &&
        isDeprecatedModelErrorMessage(parsed.reply))
    ) {
      return classifyDirectEdgeErrorPayload({
        status: resp.status,
        serverMsg: parsed.error || parsed.reply || 'AI model unavailable.',
        fallbackReason:
          typeof parsed.fallbackReason === 'string'
            ? parsed.fallbackReason
            : '',
        errorCode:
          typeof parsed.errorCode === 'string' ? parsed.errorCode : '',
      });
    }

    aiEdgeUnavailableUntilMs = 0;
    return { ok: true, data: parsed };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    if (timedOut || isAbortError(err)) {
      return {
        ok: false,
        kind: 'network',
        errorCode: 'direct_fetch_timeout',
        error: 'Direct AI server request timed out.',
      };
    }
    const rawMsg = err instanceof Error ? err.message : '';
    const snippet = sanitizeEdgeErrorSnippet(rawMsg);
    return {
      ok: false,
      kind: 'network',
      errorCode: 'direct_fetch_failed',
      error: snippet && !isRawNetworkErrorMessage(snippet)
        ? `Direct AI server connection failed: ${snippet}`
        : 'Supabase Edge Function se direct connection nahi ban paaya (network, DNS, ya SSL error).',
    };
  } finally {
    globalThis.clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function directFetchEdgeWithModelHintFallback(params: {
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<AiTransportAttemptResult> {
  const firstRes = await callSupabaseAiAssistantDirectFetch(params);
  if (firstRes.ok || !isDeprecatedModelErrorMessage(firstRes.error)) {
    return firstRes;
  }
  const suggestedModel =
    extractSuggestedGeminiModel(firstRes.error) || PREFERRED_GEMINI_MODEL;
  const currentHint =
    typeof params.body.preferredModel === 'string'
      ? params.body.preferredModel
      : '';
  const nextModelHint =
    suggestedModel && suggestedModel !== currentHint
      ? suggestedModel
      : PREFERRED_GEMINI_MODEL;
  return callSupabaseAiAssistantDirectFetch({
    ...params,
    body: {
      ...params.body,
      preferredModel: nextModelHint,
      model: nextModelHint,
    },
  });
}

function pickMoreInformativeNativeFailure(
  invokeRes: Extract<AiTransportAttemptResult, { ok: false }>,
  directRes: Extract<AiTransportAttemptResult, { ok: false }>
): Extract<AiTransportAttemptResult, { ok: false }> {
  // Always prefer concrete HTTP response status/body from direct fetch over generic invoke fetch error
  const invokeHasRealStatus =
    typeof invokeRes.status === 'number' && invokeRes.status >= 400;
  const directHasRealStatus =
    typeof directRes.status === 'number' && directRes.status >= 400;

  if (directHasRealStatus && !invokeHasRealStatus) {
    return directRes;
  }
  if (invokeHasRealStatus && !directHasRealStatus) {
    return invokeRes;
  }
  if (directHasRealStatus && invokeHasRealStatus) {
    if (
      directRes.errorCode &&
      directRes.errorCode !== `http_${directRes.status}` &&
      (!invokeRes.errorCode ||
        invokeRes.errorCode === `http_${invokeRes.status}`)
    ) {
      return directRes;
    }
    return directRes;
  }
  if (
    invokeRes.errorCode === 'edge_fetch_failed' &&
    directRes.errorCode &&
    directRes.errorCode !== 'direct_fetch_failed'
  ) {
    return directRes;
  }
  return directRes.error ? directRes : invokeRes;
}

async function invokeEdgeWithModelHintFallback(params: {
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
  bypassCooldown?: boolean;
}): Promise<AiTransportAttemptResult> {
  const firstRes = await callSupabaseAiAssistantEdgeFunction(params);
  if (firstRes.ok || !isDeprecatedModelErrorMessage(firstRes.error)) {
    return firstRes;
  }
  const suggestedModel =
    extractSuggestedGeminiModel(firstRes.error) || PREFERRED_GEMINI_MODEL;
  const currentHint =
    typeof params.body.preferredModel === 'string'
      ? params.body.preferredModel
      : '';
  const nextModelHint =
    suggestedModel && suggestedModel !== currentHint
      ? suggestedModel
      : PREFERRED_GEMINI_MODEL;
  return callSupabaseAiAssistantEdgeFunction({
    ...params,
    bypassCooldown: true,
    body: {
      ...params.body,
      preferredModel: nextModelHint,
      model: nextModelHint,
    },
  });
}

async function dispatchAiAssistantPayload(params: {
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<AiTransportAttemptResult> {
  const hostedUrl = buildBackendApiUrl('/api/ai-assistant');
  const isNative = isNativeCapacitorPlatform();
  const bodyWithPreferredModel: Record<string, unknown> = {
    preferredModel: PREFERRED_GEMINI_MODEL,
    ...params.body,
  };
  const enrichedParams = {
    ...params,
    body: bodyWithPreferredModel,
  };

  if (isNative) {
    // Native Android APK: try supabase.functions.invoke('ai-assistant') first (zero localhost dependency)
    let edgeRes = await invokeEdgeWithModelHintFallback({
      ...enrichedParams,
      // Always try again if no hosted fallback is configured
      bypassCooldown: !hostedUrl,
    });
    if (edgeRes.ok) {
      return edgeRes;
    }

    // Native Android APK direct HTTPS fallback whenever invoke() fails (skip duplicate hit on confirmed 429 quota)
    if (!(edgeRes.kind === 'quota' && edgeRes.status === 429)) {
      const directRes = await directFetchEdgeWithModelHintFallback(enrichedParams);
      if (directRes.ok) {
        return directRes;
      }
      edgeRes = pickMoreInformativeNativeFailure(edgeRes, directRes);
    }

    if (edgeRes.kind === 'auth') {
      return edgeRes;
    }

    // Optional fallback to explicitly configured VITE_API_BASE_URL if Edge Function isn't ready
    if (hostedUrl) {
      const apiRes = await callHostedAiAssistantApi({
        url: hostedUrl,
        ...enrichedParams,
      });
      if (apiRes.ok) {
        return apiRes;
      }
      if (edgeRes.kind === 'missing_key' || edgeRes.kind === 'quota') {
        return edgeRes;
      }
      return apiRes;
    }

    return edgeRes;
  }

  // Web / PWA: try Express /api/ai-assistant first, fall back to Supabase Edge Function if unreachable
  if (hostedUrl) {
    let apiRes = await callHostedAiAssistantApi({
      url: hostedUrl,
      ...enrichedParams,
    });
    if (!apiRes.ok && isDeprecatedModelErrorMessage(apiRes.error)) {
      const nextHint =
        extractSuggestedGeminiModel(apiRes.error) || PREFERRED_GEMINI_MODEL;
      apiRes = await callHostedAiAssistantApi({
        url: hostedUrl,
        ...enrichedParams,
        body: {
          ...bodyWithPreferredModel,
          preferredModel: nextHint,
        },
      });
    }
    if (apiRes.ok) {
      const shouldFallbackToEdgeFromSoft200 =
        Boolean(apiRes.data.quotaFallback) &&
        (apiRes.data.fallbackReason === 'missing_api_key' ||
          apiRes.data.fallbackReason === 'model_unavailable' ||
          apiRes.data.fallbackReason === 'assistant_error' ||
          apiRes.data.fallbackReason === 'empty_response' ||
          apiRes.data.fallbackReason === 'translate_error');
      if (shouldFallbackToEdgeFromSoft200) {
        const edgeRes = await invokeEdgeWithModelHintFallback(enrichedParams);
        if (
          edgeRes.ok &&
          (!edgeRes.data.quotaFallback ||
            (apiRes.data.fallbackReason === 'missing_api_key' &&
              edgeRes.data.fallbackReason === 'quota_exhausted'))
        ) {
          return edgeRes;
        }
      }
      return apiRes;
    }
    if (apiRes.kind === 'auth') {
      return apiRes;
    }
    if (
      apiRes.kind === 'network' ||
      apiRes.kind === 'not_deployed' ||
      apiRes.kind === 'missing_key' ||
      isDeprecatedModelErrorMessage(apiRes.error) ||
      (apiRes.status && apiRes.status >= 500)
    ) {
      const edgeRes = await invokeEdgeWithModelHintFallback(enrichedParams);
      if (edgeRes.ok) {
        return edgeRes;
      }
      if (apiRes.kind === 'missing_key') return apiRes;
    }
    return apiRes;
  }

  return invokeEdgeWithModelHintFallback({
    ...enrichedParams,
    bypassCooldown: true,
  });
}

function buildFriendlyAiUnavailableError(
  attempt: Extract<AiTransportAttemptResult, { ok: false }>
): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Internet connection offline hai. Network on karke dubara koshish karein.';
  }
  if (attempt.kind === 'auth') {
    return 'Aapka session expire ho gaya hai. Kripya dubara sign in karein.';
  }
  if (attempt.kind === 'quota') {
    return attempt.error;
  }
  if (attempt.kind === 'missing_key') {
    return attempt.errorCode === 'api_key_invalid'
      ? 'Supabase GEMINI_API_KEY invalid ya restricted hai. Admin se valid API key update karne ko kahein.'
      : 'Live AI key abhi server / Supabase Edge Function secrets mein set nahi hai. Admin se GEMINI_API_KEY set karne ko kahein.';
  }
  if (attempt.kind === 'not_deployed') {
    return 'Android APK ke liye Supabase Edge Function "ai-assistant" abhi deploy nahi hui hai. Admin ko "supabase functions deploy ai-assistant --no-verify-jwt" run karna hoga.';
  }
  if (attempt.kind === 'network') {
    if (
      attempt.errorCode === 'edge_fetch_failed' ||
      attempt.errorCode === 'direct_fetch_failed'
    ) {
      return 'Supabase Edge Function se connection nahi ban paaya (network, DNS, ya CORS block). Internet aur Supabase URL check karein.';
    }
    if (
      attempt.errorCode === 'client_timeout' ||
      attempt.errorCode === 'direct_fetch_timeout' ||
      attempt.errorCode === 'upstream_timeout'
    ) {
      return 'AI server se jawab aane mein zyada waqt lag gaya. Kripya dubara koshish karein.';
    }
    return 'AI service se abhi connect nahi ho paaya. Internet check karein ya thodi der baad dubara koshish karein.';
  }
  if (isDeprecatedModelErrorMessage(attempt.error)) {
    return `Live AI Edge Function mein purana model deployed hai. Admin ko updated "ai-assistant" function (${PREFERRED_GEMINI_MODEL}) redeploy karni hogi.`;
  }
  if (attempt.error && !isRawNetworkErrorMessage(attempt.error)) {
    return attempt.status && !/http\s*\d{3}/i.test(attempt.error)
      ? `${attempt.error} (HTTP ${attempt.status})`
      : attempt.error;
  }
  return attempt.status
    ? `AI service abhi uplabdh nahi hai (HTTP ${attempt.status}). Thodi der baad dubara koshish karein.`
    : 'AI service abhi uplabdh nahi hai. Thodi der baad dubara koshish karein.';
}

function buildLiveAiSetupFooter(
  attempt: Extract<AiTransportAttemptResult, { ok: false }>
): string {
  const codeTag = attempt.errorCode ? ` [${attempt.errorCode}]` : '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return '*Offline Mode: Aapka internet abhi band hai. Network on hote hi live AI automatic chal padega.*';
  }
  if (attempt.kind === 'quota') {
    return '*Status: Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.*';
  }
  if (attempt.kind === 'missing_key') {
    return `*Live AI Setup Note (Admin)${codeTag}: Supabase Edge Function secret \`GEMINI_API_KEY\` check/set karein:* \`supabase secrets set GEMINI_API_KEY=your_key\``;
  }
  if (attempt.kind === 'not_deployed') {
    return `*Live AI Setup Note (Admin)${codeTag}: Full Android APK AI ke liye Supabase par \`ai-assistant\` Edge Function deploy karein (\`supabase functions deploy ai-assistant --no-verify-jwt\`).*`;
  }
  return `*Offline Helper Mode${codeTag}: ${buildFriendlyAiUnavailableError(attempt)}*`;
}

/**
 * Formats genuine verbatim local Quran / Hadith cache matches when Deen Ilm Assistant
 * cannot reach live AI (e.g., offline phone or Edge Function not deployed yet).
 * Never fabricates AI reasoning — shows only authentic matched entries or clear offline guidance.
 */
function buildVerbatimLocalDeenResults(
  message: string,
  snippets: AiContextSnippet[],
  attempt: Extract<AiTransportAttemptResult, { ok: false }>
): string {
  const footer = buildLiveAiSetupFooter(attempt);
  const authenticEntries = snippets.filter(
    (s) => s.sourceType === 'quran' || s.sourceType === 'hadith'
  );
  if (authenticEntries.length > 0) {
    const lines = authenticEntries.slice(0, 5).map((item, idx) => {
      const tag = item.sourceType === 'quran' ? 'Al-Quran' : 'Al-Hadith';
      return `${idx + 1}. **[${tag}] ${item.reference}**\n${item.text}`;
    });
    return `**Offline Quran & Hadith Matches** *(Local Cache)*\n\n${lines.join('\n\n')}\n\n---\n${footer}\n*Tafseeli fiqhi rehnumai ke liye apne qareebi Mufti ya Aalim se rabta karein.*`;
  }

  const lower = (message || '').trim().toLowerCase();
  const isGreeting =
    /^(assalam|asalam|salam|salaam|walaikum|hi|hello|hey|hlo|kaise ho|kya haal)\b/.test(
      lower
    );

  if (isGreeting) {
    return `**Wa Alaikum Assalam wa Rahmatullahi wa Barakatuh!** *(Offline Deen Cache Mode)*\n\nMain abhi aapke phone ke **local Quran & Hadith cache** se seedha search kar sakta hoon. Niche diye topics try karein:\n- **Surah ya Ayat:** \`Ayatul Kursi\`, \`Surah Fatiha\`, \`Surah Yaseen\`, \`Surah Ikhlas\`\n- **Topics:** \`Namaz\`, \`Jummah\`, \`Roza\`, \`Zakat\`, \`Sabr\`, \`Walidain\`, \`Dua\`, \`Tauba\`\n\n---\n${footer}`;
  }

  return `**Offline Deen Search Mode**\n\nIs sawal ka exact match local cached Quran/Hadith mein nahi mila. Seedha authentic ayat ya hadith dekhne ke liye **ek simple keyword** likhein (jaise \`Surah Fatiha\`, \`Sabr\`, \`Namaz\`, \`Roza\`, \`Dua\`, \`Walidain\`, \`Zakat\`) ya **Quran / Hadith Library** tab kholein.\n\n---\n${footer}`;
}

/**
 * Provides clearly labeled offline Hinglish smart templates for General AI Helper
 * whenever live Supabase Edge Function AI is offline or not yet deployed,
 * avoiding a raw red error screen inside the native Android APK.
 */
function buildOfflineGeneralAiTemplateReply(params: {
  message: string;
  attempt: Extract<AiTransportAttemptResult, { ok: false }>;
  hasImage: boolean;
  decodedQrTexts?: string[];
}): string {
  const { message, attempt, hasImage, decodedQrTexts } = params;
  const footer = buildLiveAiSetupFooter(attempt);
  const lower = (message || '').trim().toLowerCase();

  if (hasImage) {
    const qrBlock =
      decodedQrTexts && decodedQrTexts.length > 0
        ? `**Locally Decoded QR / Barcode:**\n${decodedQrTexts.map((q, i) => `${i + 1}. \`${q}\``).join('\n')}\n\n`
        : '';
    return `**Offline Smart Helper**\n\n${qrBlock}Photo ka detail AI scan karne ke liye live **ai-assistant** service zaroori hai (abhi offline mode active hai). QR / barcode code upar copy kiya ja sakta hai.\n\n---\n${footer}`;
  }

  if (/\b(eid|jummah|jumma|jumah)\b/.test(lower)) {
    return `**Ready-to-Copy Family Messages** *(Offline Smart Template)*\n\n**1. Jummah Mubarak (Family ke liye):**\nAssalamualaikum! Aap sabhi gharwalon ko dil se Jummah Mubarak. Allah Ta'ala hamare parivaar par apni rehmat, sehat, sukoon aur barkat hamesha banaye rakhe. Ameen.\n\n**2. Eid Mubarak (Family & Rishtedaron ke liye):**\nAssalamualaikum! Aapko aur aapke poore parivaar ko Eid Mubarak! Allah aapki har dua aur ibadat qubool farmaye aur ghar ko khushiyon se bhar de. Ameen.\n\n**3. Short Pyara Message:**\nJummah / Eid Mubarak! Duaon mein humein bhi zaroor yaad rakhein.\n\n---\n${footer}`;
  }

  if (/\b(ramzan|ramadan|sehri|iftar|shab|tarawih|roza)\b/.test(lower)) {
    return `**Ramzan & Mubarakbad Templates** *(Offline Smart Template)*\n\n**1. Ramzan Mubarak:**\nAssalamualaikum! Aap sabko maah-e-Ramzan ki dili mubarakbad. Allah humein poore roza, namaz aur tilawat ki taufeeq ata farmaye. Ameen.\n\n**2. Iftar / Sehri Dua Reminder:**\nAssalamualaikum! Sehri / Iftar ke waqt apne poore parivaar ki sehat aur hifazat ke liye khas dua karein.\n\n---\n${footer}`;
  }

  if (/\b(nikah|shaadi|shadi|wedding|anniversary|mubarak|birthday|janamdin)\b/.test(lower)) {
    return `**Family Mubarakbad Templates** *(Offline Smart Template)*\n\n**1. Nikah / Shaadi Mubarak:**\nAssalamualaikum! Dil se bahut-bahut mubarakbad. *Barakallahu lakuma wa baraka alaikuma wa jama'a bainakuma fi khair.* Allah naye safar mein hamesha mohabbat aur barkat de. Ameen.\n\n**2. Salgirah / Anniversary / Khushi ka Mauqa:**\nAllah aapko lambi umr, achhi sehat, imaan ki mazbooti aur dher saari khushiyan ata farmaye. Ameen.\n\n---\n${footer}`;
  }

  if (/\b(shifa|bimar|bimari|tabiyat|hospital|health|safar|travel|exam|dua)\b/.test(lower)) {
    return `**Care & Dua Messages** *(Offline Smart Template)*\n\n**1. Sehat / Shifa ke liye:**\nAssalamualaikum! Allah Ta'ala aapko jald se jald mukammal aur kamila shifa ata farmaye. Himmat rakhein, hum sab aapke liye dua kar rahe hain. Ameen.\n\n**2. Safar ki Dua:**\nAllah aapka safar aasaan aur mehfooz farmaye aur khairiyat se manzil tak pahunchaye. Fi Amanillah!\n\n---\n${footer}`;
  }

  if (/\b(shukriya|jazak|thank|thanks|thx|meherbani)\b/.test(lower)) {
    return `**Wa Iyyakum / Aapka Shukriya!** *(Offline Smart Helper)*\n\nJab bhi koi family message, Jummah/Eid wish, dua template, ya offline Quran/Hadith search chahiye ho to zaroor puchein.\n\n---\n${footer}`;
  }

  if (
    /^(assalam|asalam|salam|salaam|walaikum|hi|hello|hey|hlo|good morning|good night|subah|shab bakhair|kaise ho|kya haal|how are you)\b/.test(
      lower
    )
  ) {
    const isSalam = /^(assalam|asalam|salam|salaam|walaikum)\b/.test(lower);
    const intro = isSalam
      ? '**Wa Alaikum Assalam wa Rahmatullahi wa Barakatuh!**'
      : '**Assalamualaikum / Hello!**';
    return `${intro} *(Offline Smart Helper Mode)*\n\nAbhi live AI server offline/deploy pending hai, lekin main turant in **ready family templates** mein madad kar sakta hoon:\n- \`Eid / Jummah Mubarak message\`\n- \`Ramzan / Iftar wish\`\n- \`Nikah / Birthday / Anniversary mubarakbad\`\n- \`Shifa / Safar dua message\`\n- Ya upar **Deen Ilm Assistant** tab mein local **Quran & Hadith** search karein.\n\n---\n${footer}`;
  }

  return `**Offline Smart Helper Mode**\n\nAapke sawal *"${message.trim().slice(0, 120)}${message.trim().length > 120 ? '…' : ''}"* ka custom live jawab dene ke liye abhi server AI connected nahi hai.\n\n**Abhi offline ready features:**\n- **Family messages:** \`Jummah Mubarak\`, \`Eid Mubarak\`, \`Ramzan\`, \`Nikah / Birthday\`, \`Shifa / Safar dua\`\n- **Deen Library:** Upar **Deen Ilm Assistant** tab mein cached Quran & Hadith search karein\n\n---\n${footer}`;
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
  const requestBody: Record<string, unknown> = {
    mode: params.mode,
    message: params.message,
    preferredModel: PREFERRED_GEMINI_MODEL,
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
  };

  let attempt = await dispatchAiAssistantPayload({
    accessToken,
    body: requestBody,
    timeoutMs: hasImage ? 45_000 : 35_000,
    signal: params.signal,
  });

  if (!attempt.ok && attempt.kind === 'auth') {
    try {
      const refreshed = await supabase.auth.refreshSession();
      const freshToken = refreshed.data.session?.access_token;
      if (freshToken && freshToken !== accessToken) {
        attempt = await dispatchAiAssistantPayload({
          accessToken: freshToken,
          body: requestBody,
          timeoutMs: hasImage ? 45_000 : 35_000,
          signal: params.signal,
        });
      }
    } catch {
      // Keep original attempt result so offline fallback handles it cleanly
    }
  }

  if (!attempt.ok) {
    if (
      attempt.kind === 'auth' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      throw new Error(buildFriendlyAiUnavailableError(attempt));
    }
    if (params.mode === 'deen') {
      return {
        reply: buildVerbatimLocalDeenResults(
          params.message,
          params.contextSnippets || [],
          attempt
        ),
        model: 'local-cache',
        quotaFallback: true,
        fallbackReason: attempt.kind,
      };
    }
    return {
      reply: buildOfflineGeneralAiTemplateReply({
        message: params.message,
        attempt,
        hasImage,
        decodedQrTexts: params.decodedQrTexts,
      }),
      model: 'local-template',
      quotaFallback: true,
      fallbackReason: attempt.kind,
    };
  }

  const json = attempt.data;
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

  const attempt = await dispatchAiAssistantPayload({
    accessToken,
    body: {
      action: 'translate_hi',
      textToTranslate: cleanText,
      preferredModel: PREFERRED_GEMINI_MODEL,
    },
    timeoutMs: 35_000,
    signal: params.signal,
  });

  if (!attempt.ok) {
    throw new Error(buildFriendlyAiUnavailableError(attempt));
  }

  const json = attempt.data;
  const translated = typeof json.reply === 'string' ? json.reply.trim() : '';

  if (json.quotaFallback && json.fallbackReason === 'quota_exhausted') {
    throw new Error(
      translated ||
        'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.'
    );
  }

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
