import { buildBackendApiUrl } from './capacitorBridge';
import { getSurahMetaByNumber, QuranSurahMeta } from './quranCatalog';
import { supabase } from './supabase';

export type QuranPlaybackMode = 'both' | 'arabic' | 'hindi';

export interface QuranAyah {
  number: number; // Global Ayah number 1..6236
  numberInSurah: number;
  juz: number;
  page: number;
  arabicText: string;
  hindiText: string;
  arabicAudioUrl: string;
  arabicAudioFallbackUrl: string;
}

export interface QuranSurahData {
  meta: QuranSurahMeta;
  ayahs: QuranAyah[];
  cachedAt: number;
}

export interface QuranGlobalSearchHit {
  surahNumber: number;
  surahEnglishName: string;
  ayahNumberInSurah: number;
  hindiSnippet: string;
}

export interface OfflineCachedSurahSummary {
  surahNumber: number;
  ayahCount: number;
  totalBytes: number;
  cachedAt: number;
}

const QURAN_IDB_NAME = 'fdc_quran_offline_v1';
const QURAN_IDB_VERSION = 1;
const STORE_SURAHS = 'surahs';
const STORE_AUDIO = 'audio_blobs';
const STORE_AUDIO_META = 'audio_meta';
const QURAN_PREFS_KEY = 'fdc_quran_prefs_v1';

export interface QuranReaderPrefs {
  surahNumber: number;
  ayahNumber: number;
  mode: QuranPlaybackMode;
  playbackRate: number;
  autoScroll: boolean;
}

export function readQuranPrefs(): QuranReaderPrefs {
  const fallback: QuranReaderPrefs = {
    surahNumber: 1,
    ayahNumber: 1,
    mode: 'both',
    playbackRate: 1,
    autoScroll: true,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(QURAN_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<QuranReaderPrefs>;
    return {
      surahNumber:
        typeof parsed.surahNumber === 'number' &&
        parsed.surahNumber >= 1 &&
        parsed.surahNumber <= 114
          ? parsed.surahNumber
          : 1,
      ayahNumber:
        typeof parsed.ayahNumber === 'number' && parsed.ayahNumber >= 1
          ? parsed.ayahNumber
          : 1,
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

export function writeQuranPrefs(prefs: QuranReaderPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QURAN_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function pad3(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(3, '0');
}

export function buildArabicAudioUrl(
  surahNumber: number,
  ayahInSurah: number
): string {
  return `https://everyayah.com/data/Alafasy_128kbps/${pad3(surahNumber)}${pad3(ayahInSurah)}.mp3`;
}

export function buildHindiTtsAudioUrl(hindiText: string): string {
  return (
    buildBackendApiUrl(
      `/api/quran-hindi-tts?text=${encodeURIComponent(hindiText.trim())}`
    ) || ''
  );
}

function openQuranDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(QURAN_IDB_NAME, QURAN_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SURAHS)) {
          db.createObjectStore(STORE_SURAHS, { keyPath: 'surahNumber' });
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO)) {
          db.createObjectStore(STORE_AUDIO, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO_META)) {
          db.createObjectStore(STORE_AUDIO_META, { keyPath: 'surahNumber' });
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
  const db = await openQuranDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openQuranDb();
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
  const db = await openQuranDb();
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

interface StoredSurahRecord {
  surahNumber: number;
  data: QuranSurahData;
}

interface StoredAudioRecord {
  key: string; // `${surahNumber}:${ayahInSurah}:${lang}`
  surahNumber: number;
  blob: Blob;
  size: number;
  cachedAt: number;
}

export async function fetchSurahWithHindi(
  surahNumber: number
): Promise<QuranSurahData> {
  const cached = await idbGet<StoredSurahRecord>(STORE_SURAHS, surahNumber);
  if (cached?.data && cached.data.ayahs.length > 0) {
    return cached.data;
  }

  const endpoint = `https://api.alquran.cloud/v1/surah/${surahNumber}/editions/quran-uthmani,hi.hindi`;
  const resp = await fetch(endpoint, {
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`Unable to load Surah ${surahNumber} (HTTP ${resp.status}).`);
  }

  const json = (await resp.json()) as {
    code?: number;
    data?: Array<{
      number: number;
      name: string;
      englishName: string;
      englishNameTranslation: string;
      revelationType: 'Meccan' | 'Medinan';
      numberOfAyahs: number;
      ayahs: Array<{
        number: number;
        numberInSurah: number;
        juz: number;
        page: number;
        text: string;
      }>;
    }>;
  };

  const arEdition = json?.data?.[0];
  const hiEdition = json?.data?.[1];
  if (!arEdition || !Array.isArray(arEdition.ayahs)) {
    throw new Error('Unexpected Quran API response format.');
  }

  const catalogMeta = getSurahMetaByNumber(surahNumber);
  const meta: QuranSurahMeta = catalogMeta || {
    number: arEdition.number,
    name: arEdition.name,
    englishName: arEdition.englishName,
    englishNameTranslation: arEdition.englishNameTranslation,
    hindiName: arEdition.englishName,
    numberOfAyahs: arEdition.numberOfAyahs,
    revelationType: arEdition.revelationType,
  };

  const ayahs: QuranAyah[] = arEdition.ayahs.map((arAyah, idx) => {
    const hiAyah = hiEdition?.ayahs?.[idx];
    return {
      number: arAyah.number,
      numberInSurah: arAyah.numberInSurah,
      juz: arAyah.juz,
      page: arAyah.page,
      arabicText: arAyah.text,
      hindiText: hiAyah?.text || '',
      arabicAudioUrl: buildArabicAudioUrl(surahNumber, arAyah.numberInSurah),
      arabicAudioFallbackUrl: `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${arAyah.number}.mp3`,
    };
  });

  const surahData: QuranSurahData = {
    meta,
    ayahs,
    cachedAt: Date.now(),
  };

  await idbPut<StoredSurahRecord>(STORE_SURAHS, {
    surahNumber,
    data: surahData,
  });

  return surahData;
}

export async function searchQuranHindiKeyword(
  keyword: string,
  signal?: AbortSignal
): Promise<QuranGlobalSearchHit[]> {
  const clean = keyword.trim();
  if (clean.length < 3) return [];
  const url = `https://api.alquran.cloud/v1/search/${encodeURIComponent(clean)}/all/hi.hindi`;
  const resp = await fetch(url, { signal });
  if (!resp.ok) return [];
  const json = (await resp.json()) as {
    data?: {
      matches?: Array<{
        numberInSurah: number;
        text: string;
        surah?: { number: number; englishName: string };
      }>;
    };
  };
  const matches = json?.data?.matches || [];
  return matches.slice(0, 10).map((m) => ({
    surahNumber: m.surah?.number || 1,
    surahEnglishName:
      m.surah?.englishName ||
      getSurahMetaByNumber(m.surah?.number || 1)?.englishName ||
      'Surah',
    ayahNumberInSurah: m.numberInSurah,
    hindiSnippet: m.text,
  }));
}

export async function searchOfflineQuranKeyword(
  keyword: string
): Promise<QuranGlobalSearchHit[]> {
  const trimmed = keyword.trim();
  const clean = trimmed.toLowerCase();
  if (clean.length < 2) return [];

  const records = await idbGetAll<StoredSurahRecord>(STORE_SURAHS);
  const hits: QuranGlobalSearchHit[] = [];

  for (const record of records) {
    const surahData = record?.data;
    if (!surahData || !Array.isArray(surahData.ayahs)) continue;

    for (const ayah of surahData.ayahs) {
      const matched =
        ayah.hindiText.toLowerCase().includes(clean) ||
        ayah.arabicText.includes(trimmed);
      if (matched) {
        hits.push({
          surahNumber: surahData.meta.number,
          surahEnglishName: surahData.meta.englishName,
          ayahNumberInSurah: ayah.numberInSurah,
          hindiSnippet: ayah.hindiText || ayah.arabicText,
        });
        if (hits.length >= 12) return hits;
      }
    }
  }

  return hits;
}

export async function getCachedAudioObjectUrl(
  surahNumber: number,
  ayahInSurah: number,
  lang: 'ar' | 'hi'
): Promise<string | null> {
  const key = `${surahNumber}:${ayahInSurah}:${lang}`;
  const rec = await idbGet<StoredAudioRecord>(STORE_AUDIO, key);
  if (!rec?.blob) return null;
  return URL.createObjectURL(rec.blob);
}

export async function listOfflineAudioSurahs(): Promise<
  OfflineCachedSurahSummary[]
> {
  return idbGetAll<OfflineCachedSurahSummary>(STORE_AUDIO_META);
}

export async function downloadSurahAudioForOffline(
  surahData: QuranSurahData,
  onProgress?: (completedSteps: number, totalSteps: number) => void,
  signal?: AbortSignal
): Promise<OfflineCachedSurahSummary> {
  const surahNumber = surahData.meta.number;
  await idbPut<StoredSurahRecord>(STORE_SURAHS, {
    surahNumber,
    data: surahData,
  });

  const tasks: Array<{
    key: string;
    url: string;
  }> = [];

  for (const ayah of surahData.ayahs) {
    tasks.push({
      key: `${surahNumber}:${ayah.numberInSurah}:ar`,
      url: ayah.arabicAudioUrl,
    });
    if (ayah.hindiText.trim()) {
      tasks.push({
        key: `${surahNumber}:${ayah.numberInSurah}:hi`,
        url: buildHindiTtsAudioUrl(ayah.hindiText),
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
      const existing = await idbGet<StoredAudioRecord>(STORE_AUDIO, task.key);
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

      let fetchHeaders: Record<string, string> | undefined;
      if (task.url.includes('/api/')) {
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          const token = sessionData.session?.access_token;
          if (token) {
            fetchHeaders = { Authorization: `Bearer ${token}` };
          }
        } catch {
          // ignore session lookup failure
        }
      }
      const resp = await fetch(task.url, { signal, headers: fetchHeaders });
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (resp.ok && !contentType.includes('text/html')) {
        const blob = await resp.blob();
        if (blob.size > 0) {
          totalBytes += blob.size;
          await idbPut<StoredAudioRecord>(STORE_AUDIO, {
            key: task.key,
            surahNumber,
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

  const summary: OfflineCachedSurahSummary = {
    surahNumber,
    ayahCount: surahData.ayahs.length,
    totalBytes,
    cachedAt: Date.now(),
  };
  await idbPut<OfflineCachedSurahSummary>(STORE_AUDIO_META, summary);
  return summary;
}

export async function removeSurahOfflineAudio(
  surahNumber: number
): Promise<void> {
  const db = await openQuranDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_AUDIO, STORE_AUDIO_META], 'readwrite');
      const audioStore = tx.objectStore(STORE_AUDIO);
      const req = audioStore.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const val = cursor.value as StoredAudioRecord;
        if (val.surahNumber === surahNumber) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.objectStore(STORE_AUDIO_META).delete(surahNumber);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
