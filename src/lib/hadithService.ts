import { buildBackendApiUrl } from './capacitorBridge';
import {
  getHadithBookMeta,
  getSectionMeta,
  HadithBookId,
  HadithBookMeta,
  HadithSectionMeta,
} from './hadithCatalog';
import { supabase } from './supabase';

async function getSupabaseAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export type HadithPlaybackMode = 'both' | 'arabic' | 'hindi';

export interface HadithGradeInfo {
  label: 'Sahih' | 'Hasan' | 'Daif' | 'Graded';
  detail: string;
}

export interface HadithEntry {
  hadithNumber: number;
  arabicNumber: number;
  referenceText: string;
  arabicText: string;
  englishText: string;
  hindiText: string;
  narrator: string;
  grade: HadithGradeInfo;
  adminVerified?: boolean;
  adminVerifiedAt?: number;
  adminVerifiedBy?: string;
}

export interface HadithChapterData {
  key: string; // `${bookId}:${sectionNumber}`
  book: HadithBookMeta;
  section: HadithSectionMeta;
  hadiths: HadithEntry[];
  cachedAt: number;
}

export interface HadithKeywordSearchHit {
  bookId: HadithBookId;
  bookEnglishName: string;
  sectionNumber: number;
  sectionTitle: string;
  hadithNumber: number;
  hindiSnippet: string;
}

export interface OfflineCachedHadithSummary {
  key: string; // `${bookId}:${sectionNumber}`
  bookId: HadithBookId;
  sectionNumber: number;
  hadithCount: number;
  totalBytes: number;
  cachedAt: number;
}

export interface HadithReaderPrefs {
  bookId: HadithBookId;
  sectionNumber: number;
  hadithIndex: number;
  mode: HadithPlaybackMode;
  playbackRate: number;
  autoScroll: boolean;
}

const HADITH_IDB_NAME = 'fdc_hadith_offline_v1';
const HADITH_IDB_VERSION = 1;
const STORE_CHAPTERS = 'hadith_chapters';
const STORE_AUDIO = 'hadith_audio_blobs';
const STORE_AUDIO_META = 'hadith_audio_meta';
const HADITH_PREFS_KEY = 'fdc_hadith_prefs_v1';

const VALID_BOOK_IDS: HadithBookId[] = [
  'bukhari',
  'muslim',
  'abudawud',
  'tirmidhi',
  'nasai',
  'ibnmajah',
];

export function readHadithPrefs(): HadithReaderPrefs {
  const fallback: HadithReaderPrefs = {
    bookId: 'bukhari',
    sectionNumber: 1,
    hadithIndex: 0,
    mode: 'both',
    playbackRate: 1,
    autoScroll: true,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(HADITH_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HadithReaderPrefs>;
    const bookId =
      typeof parsed.bookId === 'string' &&
      VALID_BOOK_IDS.includes(parsed.bookId as HadithBookId)
        ? (parsed.bookId as HadithBookId)
        : 'bukhari';
    return {
      bookId,
      sectionNumber:
        typeof parsed.sectionNumber === 'number' && parsed.sectionNumber >= 0
          ? parsed.sectionNumber
          : 1,
      hadithIndex:
        typeof parsed.hadithIndex === 'number' && parsed.hadithIndex >= 0
          ? parsed.hadithIndex
          : 0,
      mode:
        parsed.mode === 'both' ||
        parsed.mode === 'arabic' ||
        parsed.mode === 'hindi'
          ? parsed.mode
          : 'both',
      playbackRate:
        typeof parsed.playbackRate === 'number' &&
        [0.85, 1, 1.25, 1.5].includes(parsed.playbackRate)
          ? parsed.playbackRate
          : 1,
      autoScroll:
        typeof parsed.autoScroll === 'boolean' ? parsed.autoScroll : true,
    };
  } catch {
    return fallback;
  }
}

export function writeHadithPrefs(prefs: HadithReaderPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HADITH_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function buildHadithTtsUrl(text: string, lang: 'ar' | 'hi'): string {
  const cleaned = text.replace(/\s+/g, ' ').trim().slice(0, 1800);
  return (
    buildBackendApiUrl(
      `/api/hadith-tts?lang=${lang}&text=${encodeURIComponent(cleaned)}`
    ) || ''
  );
}

function openHadithDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(HADITH_IDB_NAME, HADITH_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
          db.createObjectStore(STORE_CHAPTERS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO)) {
          db.createObjectStore(STORE_AUDIO, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO_META)) {
          db.createObjectStore(STORE_AUDIO_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openHadithDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openHadithDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openHadithDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

interface StoredChapterRecord {
  key: string;
  data: HadithChapterData;
}

interface StoredHadithAudioRecord {
  key: string; // `${bookId}:${sectionNumber}:${hadithNumber}:${lang}`
  chapterKey: string; // `${bookId}:${sectionNumber}`
  blob: Blob;
  size: number;
  cachedAt: number;
}

interface RawApiGrade {
  name?: string;
  grade?: string;
}

interface RawApiHadith {
  hadithnumber?: number;
  arabicnumber?: number;
  text?: string;
  grades?: RawApiGrade[];
  reference?: {
    book?: number;
    hadith?: number;
  };
}

interface RawApiSectionResponse {
  metadata?: {
    name?: string;
    section?: Record<string, string>;
  };
  hadiths?: RawApiHadith[];
}

function extractNarratorFromEnglish(englishText: string): string {
  const clean = englishText.replace(/\s+/g, ' ').trim();
  const narratedPrefix = clean.match(
    /^(?:Narrated|It was narrated (?:from|by)|Abu [^:]+ narrated|Ibn [^:]+ narrated|Anas [^:]+ narrated|Aishah [^:]+ narrated|[A-Z][a-zA-Z'’`\-\s]{2,42}?)\s*:/i
  );
  if (narratedPrefix?.[0]) {
    return narratedPrefix[0].replace(/:$/, '').trim();
  }
  const reportedMatch = clean.match(
    /^([A-Z][a-zA-Z'’`\-\s()]{2,45}?\s+(?:reported|narrated|said))/i
  );
  if (reportedMatch?.[1]) {
    return reportedMatch[1].trim();
  }
  return '';
}

function parseHadithGrade(
  grades: RawApiGrade[] | undefined,
  bookId: HadithBookId
): HadithGradeInfo {
  if (bookId === 'bukhari' || bookId === 'muslim') {
    return {
      label: 'Sahih',
      detail:
        bookId === 'bukhari'
          ? 'Sahih al-Bukhari (Authentic)'
          : 'Sahih Muslim (Authentic)',
    };
  }

  const valid = Array.isArray(grades)
    ? grades.filter((g) => g && typeof g.grade === 'string' && g.grade.trim())
    : [];

  if (valid.length === 0) {
    return {
      label: 'Graded',
      detail: 'Classical Sihah Sittah Collection',
    };
  }

  const joined = valid.map((g) => `${g.grade}${g.name ? ` (${g.name})` : ''}`).join(' · ');
  const combinedGrades = valid.map((g) => g.grade!.toLowerCase()).join(' ');

  if (combinedGrades.includes('sahih')) {
    return { label: 'Sahih', detail: joined };
  }
  if (combinedGrades.includes('hasan')) {
    return { label: 'Hasan', detail: joined };
  }
  if (
    combinedGrades.includes('daif') ||
    combinedGrades.includes("da'if") ||
    combinedGrades.includes('weak')
  ) {
    return { label: 'Daif', detail: joined };
  }
  return { label: 'Graded', detail: joined };
}

function needsHindiDevanagari(
  hindiText: string,
  sourceEnglish: string
): boolean {
  if (!sourceEnglish.trim()) return false;
  const trimmed = hindiText.trim();
  if (!trimmed) return true;
  if (!/[\u0900-\u097F]/.test(trimmed)) return true;
  const devanagariCount = (trimmed.match(/[\u0900-\u097F]/g) || []).length;
  const latinCount = (trimmed.match(/[A-Za-z]/g) || []).length;
  return latinCount > devanagariCount;
}

export interface HadithTranslationProgress {
  chapterKey: string;
  translatedCount: number;
  totalCount: number;
  isComplete: boolean;
  isTranslating: boolean;
}

export interface ProgressiveChapterOptions {
  priorityHadithNumber?: number | null;
  signal?: AbortSignal;
  onInitialReady?: (
    chapter: HadithChapterData,
    progress: HadithTranslationProgress
  ) => void;
  onBatchUpdate?: (
    chapter: HadithChapterData,
    progress: HadithTranslationProgress
  ) => void;
}

const PROGRESSIVE_BATCH_SIZE = 12;
const BACKGROUND_BATCH_DELAY_MS = 450;

interface ActiveTranslationJob {
  chapterKey: string;
  priorityHadithNumber: number | null;
  wakeUp: (() => void) | null;
}

const activeTranslationJobs = new Map<string, ActiveTranslationJob>();

export function prioritizeChapterHadith(
  bookId: HadithBookId,
  sectionNumber: number,
  hadithNumber: number
): void {
  const chapterKey = `${bookId}:${sectionNumber}`;
  const job = activeTranslationJobs.get(chapterKey);
  if (job) {
    job.priorityHadithNumber = hadithNumber;
    job.wakeUp?.();
  }
}

function getIndicesNeedingHindi(hadiths: HadithEntry[]): number[] {
  const indices: number[] = [];
  for (let i = 0; i < hadiths.length; i += 1) {
    const h = hadiths[i];
    if (h.adminVerified) continue;
    if (needsHindiDevanagari(h.hindiText, h.englishText)) {
      indices.push(i);
    }
  }
  return indices;
}

function countTranslatedHadiths(hadiths: HadithEntry[]): number {
  let count = 0;
  for (const h of hadiths) {
    if (h.adminVerified || !needsHindiDevanagari(h.hindiText, h.englishText)) {
      count += 1;
    }
  }
  return count;
}

function buildTranslationProgress(
  chapterKey: string,
  hadiths: HadithEntry[],
  isTranslating: boolean
): HadithTranslationProgress {
  const totalCount = hadiths.length;
  const translatedCount = countTranslatedHadiths(hadiths);
  return {
    chapterKey,
    translatedCount,
    totalCount,
    isComplete: translatedCount >= totalCount,
    isTranslating,
  };
}

function pickNextBatchIndices(
  hadiths: HadithEntry[],
  pendingIndices: number[],
  priorityHadithNumber: number | null,
  batchSize: number = PROGRESSIVE_BATCH_SIZE
): number[] {
  if (pendingIndices.length === 0) return [];

  if (priorityHadithNumber !== null) {
    const targetIdx = hadiths.findIndex(
      (h) => h.hadithNumber === priorityHadithNumber
    );
    if (targetIdx !== -1) {
      const posInPending = pendingIndices.indexOf(targetIdx);
      if (posInPending !== -1) {
        const startPos = Math.max(
          0,
          Math.min(
            posInPending - 2,
            Math.max(0, pendingIndices.length - batchSize)
          )
        );
        return pendingIndices.slice(startPos, startPos + batchSize);
      }
    }
  }

  return pendingIndices.slice(0, batchSize);
}

function sleepAbortable(
  ms: number,
  signal: AbortSignal | undefined,
  job: ActiveTranslationJob
): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      if (job.wakeUp === done) {
        job.wakeUp = null;
      }
      resolve();
    };
    job.wakeUp = done;
    const timer = window.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

async function translateSingleChunkToHindi(
  texts: string[],
  signal?: AbortSignal
): Promise<Array<string | null>> {
  if (texts.length === 0) return [];
  if (signal?.aborted) return texts.map(() => null);

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 45000);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const translateUrl = buildBackendApiUrl('/api/hadith-translate-hi');
    if (!translateUrl) {
      return texts.map(() => null);
    }
    const authHeaders = await getSupabaseAuthHeaders();
    const resp = await fetch(translateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({ texts }),
      signal: controller.signal,
    });
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok || contentType.includes('text/html')) {
      return texts.map(() => null);
    }
    const data = (await resp.json()) as { translations?: string[] };
    if (
      !Array.isArray(data.translations) ||
      data.translations.length !== texts.length
    ) {
      return texts.map(() => null);
    }
    return data.translations.map((t, idx) =>
      typeof t === 'string' && !needsHindiDevanagari(t, texts[idx]) ? t : null
    );
  } catch {
    return texts.map(() => null);
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function applyTranslatedBatch(
  chapterData: HadithChapterData,
  batchIndices: number[],
  signal?: AbortSignal
): Promise<{ updatedChapter: HadithChapterData; upgradedCount: number }> {
  const sourceTexts = batchIndices.map(
    (idx) => chapterData.hadiths[idx]?.englishText || ''
  );
  const translated = await translateSingleChunkToHindi(sourceTexts, signal);

  const latestStored = await idbGet<StoredChapterRecord>(
    STORE_CHAPTERS,
    chapterData.key
  );
  const storedByNumber = new Map<number, HadithEntry>();
  if (latestStored?.data?.hadiths) {
    for (const item of latestStored.data.hadiths) {
      storedByNumber.set(item.hadithNumber, item);
    }
  }

  let upgradedCount = 0;
  const nextHadiths = chapterData.hadiths.map((h) => {
    const storedMatch = storedByNumber.get(h.hadithNumber);
    if (storedMatch?.adminVerified) {
      return { ...storedMatch };
    }
    return { ...h };
  });

  batchIndices.forEach((hadithIdx, pos) => {
    if (nextHadiths[hadithIdx]?.adminVerified) return;
    const nextHi = translated[pos];
    if (nextHi) {
      nextHadiths[hadithIdx].hindiText = nextHi;
      upgradedCount += 1;
    }
  });

  if (upgradedCount === 0) {
    return { updatedChapter: chapterData, upgradedCount: 0 };
  }

  const updatedChapter: HadithChapterData = {
    ...chapterData,
    hadiths: nextHadiths,
    cachedAt: Date.now(),
  };

  await idbPut<StoredChapterRecord>(STORE_CHAPTERS, {
    key: chapterData.key,
    data: updatedChapter,
  });

  return { updatedChapter, upgradedCount };
}

async function fetchRawChapterFromCdn(
  bookId: HadithBookId,
  sectionNumber: number,
  signal?: AbortSignal
): Promise<HadithChapterData> {
  const bookMeta = getHadithBookMeta(bookId);
  const arUrl = `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${bookMeta.arabicEdition}/sections/${sectionNumber}.min.json`;
  const engUrl = `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${bookMeta.englishEdition}/sections/${sectionNumber}.min.json`;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const [arResp, engResp] = await Promise.all([
      fetch(arUrl, { signal: controller.signal }),
      fetch(engUrl, { signal: controller.signal }),
    ]);

    if (!arResp.ok && !engResp.ok) {
      throw new Error(
        `Unable to load ${bookMeta.englishName} Chapter ${sectionNumber}.`
      );
    }

    const arJson: RawApiSectionResponse = arResp.ok
      ? ((await arResp.json()) as RawApiSectionResponse)
      : {};
    const engJson: RawApiSectionResponse = engResp.ok
      ? ((await engResp.json()) as RawApiSectionResponse)
      : {};

    const arHadiths = Array.isArray(arJson.hadiths) ? arJson.hadiths : [];
    const engHadiths = Array.isArray(engJson.hadiths) ? engJson.hadiths : [];

    const arByNumber = new Map<number, RawApiHadith>();
    for (const h of arHadiths) {
      if (typeof h.hadithnumber === 'number') {
        arByNumber.set(h.hadithnumber, h);
      }
    }

    const baseList = engHadiths.length > 0 ? engHadiths : arHadiths;
    const hadiths: HadithEntry[] = baseList
      .filter((item) => {
        const hasEng =
          typeof item.text === 'string' && item.text.trim().length > 0;
        const arMatch =
          typeof item.hadithnumber === 'number'
            ? arByNumber.get(item.hadithnumber)
            : undefined;
        const hasAr =
          typeof arMatch?.text === 'string' && arMatch.text.trim().length > 0;
        return hasEng || hasAr;
      })
      .map((item, idx) => {
        const hNum =
          typeof item.hadithnumber === 'number' ? item.hadithnumber : idx + 1;
        const arItem =
          engHadiths.length > 0
            ? arByNumber.get(hNum) || arHadiths[idx]
            : item;
        const engItem = engHadiths.length > 0 ? item : undefined;
        const arabicText = (arItem?.text || '').replace(/\s+/g, ' ').trim();
        const englishText = (engItem?.text || '').replace(/\s+/g, ' ').trim();
        const grades =
          (engItem?.grades && engItem.grades.length > 0
            ? engItem.grades
            : arItem?.grades) || [];
        const refBook = item.reference?.book ?? sectionNumber;
        const refHadith = item.reference?.hadith ?? hNum;

        return {
          hadithNumber: hNum,
          arabicNumber:
            typeof item.arabicnumber === 'number' ? item.arabicnumber : hNum,
          referenceText: `Book ${refBook}, Hadith ${refHadith}`,
          arabicText,
          englishText,
          hindiText: '',
          narrator: extractNarratorFromEnglish(englishText),
          grade: parseHadithGrade(grades, bookId),
        };
      });

    const sectionFromApi =
      engJson.metadata?.section?.[String(sectionNumber)] ||
      arJson.metadata?.section?.[String(sectionNumber)];
    const catalogSection = getSectionMeta(bookId, sectionNumber);
    const section: HadithSectionMeta = catalogSection || {
      sectionNumber,
      title: sectionFromApi || `Chapter ${sectionNumber}`,
      firstHadith: hadiths[0]?.hadithNumber ?? 1,
      lastHadith: hadiths[hadiths.length - 1]?.hadithNumber ?? hadiths.length,
    };

    return {
      key: `${bookId}:${sectionNumber}`,
      book: bookMeta,
      section,
      hadiths,
      cachedAt: Date.now(),
    };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function runRemainingTranslationLoop(
  initialChapter: HadithChapterData,
  job: ActiveTranslationJob,
  signal: AbortSignal | undefined,
  onBatchUpdate?: (
    chapter: HadithChapterData,
    progress: HadithTranslationProgress
  ) => void
): Promise<HadithChapterData> {
  let workingChapter = initialChapter;
  let consecutiveZeroUpgrades = 0;

  let isFirstIteration = true;
  while (!signal?.aborted) {
    const pendingIndices = getIndicesNeedingHindi(workingChapter.hadiths);
    if (pendingIndices.length === 0) {
      onBatchUpdate?.(
        workingChapter,
        buildTranslationProgress(
          workingChapter.key,
          workingChapter.hadiths,
          false
        )
      );
      break;
    }

    if (!isFirstIteration || job.priorityHadithNumber === null) {
      await sleepAbortable(BACKGROUND_BATCH_DELAY_MS, signal, job);
      if (signal?.aborted) break;
    }
    isFirstIteration = false;

    const currentPending = getIndicesNeedingHindi(workingChapter.hadiths);
    if (currentPending.length === 0) break;

    const priorityNum = job.priorityHadithNumber;
    job.priorityHadithNumber = null;

    const batchIndices = pickNextBatchIndices(
      workingChapter.hadiths,
      currentPending,
      priorityNum,
      PROGRESSIVE_BATCH_SIZE
    );
    if (batchIndices.length === 0) break;

    const { updatedChapter, upgradedCount } = await applyTranslatedBatch(
      workingChapter,
      batchIndices,
      signal
    );

    if (signal?.aborted) break;
    workingChapter = updatedChapter;

    if (upgradedCount === 0) {
      consecutiveZeroUpgrades += 1;
      if (consecutiveZeroUpgrades >= 2) {
        onBatchUpdate?.(
          workingChapter,
          buildTranslationProgress(
            workingChapter.key,
            workingChapter.hadiths,
            false
          )
        );
        break;
      }
    } else {
      consecutiveZeroUpgrades = 0;
    }

    const remainingAfter = getIndicesNeedingHindi(workingChapter.hadiths);
    onBatchUpdate?.(
      workingChapter,
      buildTranslationProgress(
        workingChapter.key,
        workingChapter.hadiths,
        remainingAfter.length > 0
      )
    );
  }

  return workingChapter;
}

export async function loadChapterProgressive(
  bookId: HadithBookId,
  sectionNumber: number,
  options: ProgressiveChapterOptions = {}
): Promise<HadithChapterData> {
  const {
    priorityHadithNumber = null,
    signal,
    onInitialReady,
    onBatchUpdate,
  } = options;
  const chapterKey = `${bookId}:${sectionNumber}`;

  const job: ActiveTranslationJob = {
    chapterKey,
    priorityHadithNumber,
    wakeUp: null,
  };
  activeTranslationJobs.set(chapterKey, job);

  const cleanupJob = () => {
    if (activeTranslationJobs.get(chapterKey) === job) {
      activeTranslationJobs.delete(chapterKey);
    }
  };

  try {
    const cached = await idbGet<StoredChapterRecord>(STORE_CHAPTERS, chapterKey);
    let workingChapter: HadithChapterData;

    if (
      cached?.data &&
      Array.isArray(cached.data.hadiths) &&
      cached.data.hadiths.length > 0
    ) {
      // Normalize any legacy English-fallback hindiText values to empty while leaving real Devanagari & adminVerified entries intact
      const normalizedHadiths = cached.data.hadiths.map((h) => ({
        ...h,
        hindiText:
          h.adminVerified || !needsHindiDevanagari(h.hindiText, h.englishText)
            ? h.hindiText
            : '',
      }));
      workingChapter = {
        ...cached.data,
        hadiths: normalizedHadiths,
      };

      const pendingIndices = getIndicesNeedingHindi(workingChapter.hadiths);
      if (pendingIndices.length === 0) {
        // 0-ms instant return when chapter is completely cached in Hindi
        const doneProgress = buildTranslationProgress(
          chapterKey,
          workingChapter.hadiths,
          false
        );
        onInitialReady?.(workingChapter, doneProgress);
        cleanupJob();
        return workingChapter;
      }

      // If at least some Hadiths are already cached in Hindi, render immediately in 0 ms
      // and resume ONLY the remaining untranslated batches in the background.
      const alreadyTranslated = countTranslatedHadiths(workingChapter.hadiths);
      if (alreadyTranslated > 0) {
        const resumeProgress = buildTranslationProgress(
          chapterKey,
          workingChapter.hadiths,
          true
        );
        onInitialReady?.(workingChapter, resumeProgress);

        void runRemainingTranslationLoop(
          workingChapter,
          job,
          signal,
          onBatchUpdate
        ).finally(cleanupJob);

        return workingChapter;
      }
    } else {
      workingChapter = await fetchRawChapterFromCdn(
        bookId,
        sectionNumber,
        signal
      );
      if (signal?.aborted) {
        cleanupJob();
        return workingChapter;
      }
    }

    // Translate ONLY the first 12 Hadiths (or 12 around priorityHadithNumber) for 1-2s first render
    const initialPending = getIndicesNeedingHindi(workingChapter.hadiths);
    const activePriority = job.priorityHadithNumber;
    job.priorityHadithNumber = null;

    const firstBatch = pickNextBatchIndices(
      workingChapter.hadiths,
      initialPending,
      activePriority,
      PROGRESSIVE_BATCH_SIZE
    );

    if (firstBatch.length > 0) {
      const { updatedChapter } = await applyTranslatedBatch(
        workingChapter,
        firstBatch,
        signal
      );
      workingChapter = updatedChapter;
    }

    if (signal?.aborted) {
      cleanupJob();
      return workingChapter;
    }

    const remainingAfterFirst = getIndicesNeedingHindi(workingChapter.hadiths);
    const initialProgress = buildTranslationProgress(
      chapterKey,
      workingChapter.hadiths,
      remainingAfterFirst.length > 0
    );
    onInitialReady?.(workingChapter, initialProgress);

    if (remainingAfterFirst.length > 0) {
      void runRemainingTranslationLoop(
        workingChapter,
        job,
        signal,
        onBatchUpdate
      ).finally(cleanupJob);
    } else {
      cleanupJob();
    }

    return workingChapter;
  } catch (err) {
    cleanupJob();
    throw err;
  }
}

export async function fetchChapterWithHindi(
  bookId: HadithBookId,
  sectionNumber: number,
  options?: ProgressiveChapterOptions
): Promise<HadithChapterData> {
  return loadChapterProgressive(bookId, sectionNumber, options);
}

export async function translatePriorityHadithBatch(
  chapterData: HadithChapterData,
  hadithNumber: number,
  signal?: AbortSignal
): Promise<HadithChapterData | null> {
  const pending = getIndicesNeedingHindi(chapterData.hadiths);
  if (pending.length === 0) return null;

  const batchIndices = pickNextBatchIndices(
    chapterData.hadiths,
    pending,
    hadithNumber,
    PROGRESSIVE_BATCH_SIZE
  );
  if (batchIndices.length === 0) return null;

  const { updatedChapter, upgradedCount } = await applyTranslatedBatch(
    chapterData,
    batchIndices,
    signal
  );
  return upgradedCount > 0 ? updatedChapter : null;
}

export async function saveAdminVerifiedHadithTranslation(
  chapterData: HadithChapterData,
  hadithNumber: number,
  nextHindiText: string,
  verifiedByLabel: string = 'Admin / Mufti'
): Promise<HadithChapterData> {
  const trimmedHindi = nextHindiText.trim();
  const latestStored = await idbGet<StoredChapterRecord>(
    STORE_CHAPTERS,
    chapterData.key
  );
  const baseChapter =
    latestStored?.data && latestStored.data.hadiths.length > 0
      ? latestStored.data
      : chapterData;

  const baseMap = new Map<number, HadithEntry>(
    baseChapter.hadiths.map((h) => [h.hadithNumber, h])
  );

  const mergedHadiths = chapterData.hadiths.map((h) => {
    const stored = baseMap.get(h.hadithNumber);
    const chosenHindi =
      h.hadithNumber === hadithNumber
        ? trimmedHindi || h.hindiText || h.englishText
        : stored?.adminVerified
          ? stored.hindiText
          : h.hindiText || stored?.hindiText || '';

    if (h.hadithNumber === hadithNumber) {
      return {
        ...h,
        hindiText: chosenHindi,
        adminVerified: true,
        adminVerifiedAt: Date.now(),
        adminVerifiedBy: verifiedByLabel,
      };
    }

    return stored?.adminVerified
      ? {
          ...h,
          hindiText: stored.hindiText,
          adminVerified: true,
          adminVerifiedAt: stored.adminVerifiedAt,
          adminVerifiedBy: stored.adminVerifiedBy,
        }
      : {
          ...h,
          hindiText: chosenHindi,
        };
  });

  const updatedChapter: HadithChapterData = {
    ...chapterData,
    hadiths: mergedHadiths,
    cachedAt: Date.now(),
  };

  await idbPut<StoredChapterRecord>(STORE_CHAPTERS, {
    key: chapterData.key,
    data: updatedChapter,
  });

  return updatedChapter;
}

export async function searchOfflineHadithKeyword(
  keyword: string
): Promise<HadithKeywordSearchHit[]> {
  const clean = keyword.trim().toLowerCase();
  if (clean.length < 2) return [];

  const chapters = await idbGetAll<StoredChapterRecord>(STORE_CHAPTERS);
  const hits: HadithKeywordSearchHit[] = [];

  for (const record of chapters) {
    const ch = record?.data;
    if (!ch || !Array.isArray(ch.hadiths)) continue;
    for (const h of ch.hadiths) {
      const matched =
        h.hindiText.toLowerCase().includes(clean) ||
        h.englishText.toLowerCase().includes(clean) ||
        h.arabicText.includes(keyword.trim()) ||
        h.narrator.toLowerCase().includes(clean);

      if (matched) {
        hits.push({
          bookId: ch.book.id,
          bookEnglishName: ch.book.englishName,
          sectionNumber: ch.section.sectionNumber,
          sectionTitle: ch.section.title,
          hadithNumber: h.hadithNumber,
          hindiSnippet: h.hindiText || h.englishText,
        });
        if (hits.length >= 12) return hits;
      }
    }
  }

  return hits;
}

export async function getCachedHadithAudioUrl(
  bookId: HadithBookId,
  sectionNumber: number,
  hadithNumber: number,
  lang: 'ar' | 'hi'
): Promise<string | null> {
  const key = `${bookId}:${sectionNumber}:${hadithNumber}:${lang}`;
  const rec = await idbGet<StoredHadithAudioRecord>(STORE_AUDIO, key);
  if (!rec?.blob) return null;
  return URL.createObjectURL(rec.blob);
}

export async function listOfflineHadithChapters(): Promise<
  OfflineCachedHadithSummary[]
> {
  return idbGetAll<OfflineCachedHadithSummary>(STORE_AUDIO_META);
}

export async function downloadChapterAudioForOffline(
  chapterData: HadithChapterData,
  onProgress?: (completedSteps: number, totalSteps: number) => void,
  signal?: AbortSignal
): Promise<OfflineCachedHadithSummary> {
  const chapterKey = chapterData.key;
  const existingRecord = await idbGet<StoredChapterRecord>(
    STORE_CHAPTERS,
    chapterKey
  );
  const existingTranslatedCount = existingRecord?.data?.hadiths
    ? countTranslatedHadiths(existingRecord.data.hadiths)
    : 0;
  const incomingTranslatedCount = countTranslatedHadiths(chapterData.hadiths);
  const effectiveChapter =
    existingRecord?.data && existingTranslatedCount > incomingTranslatedCount
      ? existingRecord.data
      : chapterData;

  await idbPut<StoredChapterRecord>(STORE_CHAPTERS, {
    key: chapterKey,
    data: effectiveChapter,
  });

  const tasks: Array<{ key: string; url: string }> = [];
  for (const h of effectiveChapter.hadiths) {
    if (h.arabicText.trim()) {
      tasks.push({
        key: `${chapterKey}:${h.hadithNumber}:ar`,
        url: buildHadithTtsUrl(h.arabicText, 'ar'),
      });
    }
    if (
      h.hindiText.trim() &&
      !needsHindiDevanagari(h.hindiText, h.englishText)
    ) {
      tasks.push({
        key: `${chapterKey}:${h.hadithNumber}:hi`,
        url: buildHadithTtsUrl(h.hindiText, 'hi'),
      });
    }
  }

  let completed = 0;
  let totalBytes = 0;
  const total = tasks.length;
  onProgress?.(0, total);

  const concurrency = 3;
  let cursor = 0;

  const worker = async () => {
    while (cursor < tasks.length) {
      if (signal?.aborted) {
        throw new Error('Download cancelled.');
      }
      const idx = cursor++;
      const task = tasks[idx];
      const existing = await idbGet<StoredHadithAudioRecord>(
        STORE_AUDIO,
        task.key
      );
      if (existing?.blob && existing.size > 0) {
        totalBytes += existing.size;
        completed += 1;
        onProgress?.(completed, total);
        continue;
      }

      if (!task.url) {
        completed += 1;
        onProgress?.(completed, total);
        continue;
      }

      const authHeaders = task.url.includes('/api/')
        ? await getSupabaseAuthHeaders()
        : {};
      const resp = await fetch(task.url, {
        signal,
        headers: authHeaders,
      });
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (resp.ok && !contentType.includes('text/html')) {
        const blob = await resp.blob();
        if (blob.size > 0) {
          totalBytes += blob.size;
          await idbPut<StoredHadithAudioRecord>(STORE_AUDIO, {
            key: task.key,
            chapterKey,
            blob,
            size: blob.size,
            cachedAt: Date.now(),
          });
        }
      }
      completed += 1;
      onProgress?.(completed, total);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, tasks.length)) }, () =>
      worker()
    )
  );

  const summary: OfflineCachedHadithSummary = {
    key: chapterKey,
    bookId: chapterData.book.id,
    sectionNumber: chapterData.section.sectionNumber,
    hadithCount: chapterData.hadiths.length,
    totalBytes,
    cachedAt: Date.now(),
  };
  await idbPut<OfflineCachedHadithSummary>(STORE_AUDIO_META, summary);
  return summary;
}

export async function removeChapterOfflineAudio(
  bookId: HadithBookId,
  sectionNumber: number
): Promise<void> {
  const db = await openHadithDb();
  if (!db) return;
  const chapterKey = `${bookId}:${sectionNumber}`;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_AUDIO, STORE_AUDIO_META], 'readwrite');
      const audioStore = tx.objectStore(STORE_AUDIO);
      const req = audioStore.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const val = cursor.value as StoredHadithAudioRecord;
        if (val.chapterKey === chapterKey) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.objectStore(STORE_AUDIO_META).delete(chapterKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
