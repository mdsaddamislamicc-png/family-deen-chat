import {
  buildBackendApiUrl,
  isNativeCapacitorPlatform,
} from './capacitorBridge';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

export interface VoiceTranscriptionResult {
  transcript: string;
  language: string;
  model: string | null;
}

export interface CachedVoiceTranscript extends VoiceTranscriptionResult {
  updatedAt: number;
}

const VOICE_TRANSCRIPTS_STORAGE_KEY = 'fdc_voice_transcripts_v1';
const MAX_CACHED_TRANSCRIPTS = 150;
const MAX_CLIENT_AUDIO_BYTES = 5 * 1024 * 1024;
const TRANSCRIBE_TIMEOUT_MS = 26_000;
const AI_EDGE_FN_NAME = 'ai-assistant';
const DEFAULT_SUPABASE_EDGE_BASE_URL =
  'https://phwjkqscarbeykadtsyj.supabase.co';

function readTranscriptCacheMap(): Record<string, CachedVoiceTranscript> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(VOICE_TRANSCRIPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedVoiceTranscript>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getCachedVoiceTranscript(
  messageId: string
): CachedVoiceTranscript | null {
  if (!messageId) return null;
  const map = readTranscriptCacheMap();
  const entry = map[messageId];
  if (!entry || typeof entry.transcript !== 'string' || !entry.transcript.trim()) {
    return null;
  }
  return {
    transcript: entry.transcript,
    language:
      typeof entry.language === 'string' && entry.language.trim()
        ? entry.language
        : 'Voice',
    model: typeof entry.model === 'string' ? entry.model : null,
    updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
  };
}

export function saveCachedVoiceTranscript(
  messageId: string,
  result: VoiceTranscriptionResult
): CachedVoiceTranscript {
  const entry: CachedVoiceTranscript = {
    transcript: result.transcript.trim(),
    language: result.language.trim() || 'Voice',
    model: result.model ?? null,
    updatedAt: Date.now(),
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage || !messageId) {
      return entry;
    }
    const map = readTranscriptCacheMap();
    map[messageId] = entry;
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_TRANSCRIPTS) {
      keys
        .sort((a, b) => (map[a]?.updatedAt || 0) - (map[b]?.updatedAt || 0))
        .slice(0, keys.length - MAX_CACHED_TRANSCRIPTS)
        .forEach((k) => {
          delete map[k];
        });
    }
    window.localStorage.setItem(
      VOICE_TRANSCRIPTS_STORAGE_KEY,
      JSON.stringify(map)
    );
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

function normalizeClientAudioMime(raw?: string): string {
  const cleaned = String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
  if (cleaned === 'audio/mp3') return 'audio/mpeg';
  if (cleaned.startsWith('audio/')) return cleaned;
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Could not encode cached voice note audio.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () =>
      reject(new Error('Failed to read local voice note audio file.'));
    reader.readAsDataURL(blob);
  });
}

function isSupabaseStorageObjectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const configuredHost = (() => {
      try {
        return new URL(SUPABASE_URL).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    const hostname = parsed.hostname.toLowerCase();
    const hostOk = configuredHost
      ? hostname === configuredHost
      : hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.in');
    return hostOk && parsed.pathname.startsWith('/storage/v1/object/');
  } catch {
    return false;
  }
}

async function prepareAudioRequestPayload(src: string): Promise<{
  audioBase64?: string;
  audioUrl?: string;
  mimeType?: string;
}> {
  const trimmed = (src || '').trim();
  if (!trimmed) {
    throw new Error('Voice note audio source is unavailable.');
  }

  if (trimmed.startsWith('data:')) {
    const match = /^data:(audio\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i.exec(
      trimmed
    );
    if (!match || !match[2]) {
      throw new Error('Unsupported inline voice note format.');
    }
    return {
      audioBase64: match[2],
      mimeType: normalizeClientAudioMime(match[1]),
    };
  }

  // Convert locally cached blob:/file: URLs (or non-Supabase URLs) to base64
  // so transcription works even when remote media has expired on the server.
  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file:') ||
    !isSupabaseStorageObjectUrl(trimmed)
  ) {
    const resp = await fetch(trimmed);
    if (!resp.ok) {
      throw new Error('Local voice note copy could not be loaded.');
    }
    const blob = await resp.blob();
    if (blob.size === 0 || blob.size > MAX_CLIENT_AUDIO_BYTES) {
      throw new Error('Voice note is empty or exceeds the 5 MB transcription limit.');
    }
    const base64 = await blobToBase64(blob);
    return {
      audioBase64: base64,
      mimeType: normalizeClientAudioMime(blob.type),
    };
  }

  return {
    audioUrl: trimmed,
  };
}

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

type TranscribeAttemptResult =
  | { ok: true; data: VoiceTranscriptionResult }
  | {
      ok: false;
      kind: 'auth' | 'quota' | 'missing_key' | 'not_deployed' | 'network' | 'http';
      status?: number;
      error: string;
    };

async function callHostedTranscribeApi(params: {
  url: string;
  accessToken: string;
  payload: Record<string, unknown>;
}): Promise<TranscribeAttemptResult> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(),
    TRANSCRIBE_TIMEOUT_MS
  );
  try {
    const resp = await fetch(params.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify(params.payload),
      signal: controller.signal,
    });
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        kind: 'network',
        status: resp.status,
        error: 'Hosted transcription endpoint returned non-JSON response.',
      };
    }
    const json = (await resp.json().catch(() => ({}))) as {
      transcript?: string;
      language?: string;
      model?: string | null;
      error?: string;
      fallbackReason?: string;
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
            'AI limit temporarily reached. Please try again in 30 seconds.',
        };
      }
      if (json.fallbackReason === 'missing_api_key') {
        return {
          ok: false,
          kind: 'missing_key',
          status: resp.status,
          error: json.error || 'Server GEMINI_API_KEY is missing.',
        };
      }
      if (resp.status === 404) {
        return {
          ok: false,
          kind: 'not_deployed',
          status: 404,
          error: json.error || 'Transcription endpoint not found.',
        };
      }
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        error: json.error || `Transcription failed (${resp.status}).`,
      };
    }
    if (!json.transcript || !json.transcript.trim()) {
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        error: 'Transcription returned empty text.',
      };
    }
    return {
      ok: true,
      data: {
        transcript: json.transcript.trim(),
        language: (json.language || 'Voice').trim(),
        model: json.model ?? null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      kind: 'network',
      error:
        err instanceof Error
          ? err.message
          : 'Network error while transcribing voice note.',
    };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function callEdgeTranscribeFunction(params: {
  accessToken: string;
  payload: Record<string, unknown>;
}): Promise<TranscribeAttemptResult> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(),
    TRANSCRIBE_TIMEOUT_MS
  );
  try {
    const { data, error } = await supabase.functions.invoke(AI_EDGE_FN_NAME, {
      body: {
        action: 'transcribe_voice',
        ...params.payload,
      },
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
      signal: controller.signal,
    });

    if (error) {
      const errObj = error as {
        message?: string;
        status?: number;
        context?: Response | { status?: number };
      };
      let status = errObj.status;
      let serverMsg = '';
      let fallbackReason = '';
      if (
        errObj.context &&
        typeof (errObj.context as Response).status === 'number'
      ) {
        status = (errObj.context as Response).status;
        if (typeof (errObj.context as Response).clone === 'function') {
          try {
            const parsed = (await (errObj.context as Response)
              .clone()
              .json()) as { error?: string; fallbackReason?: string };
            if (typeof parsed?.error === 'string') serverMsg = parsed.error;
            if (typeof parsed?.fallbackReason === 'string') {
              fallbackReason = parsed.fallbackReason;
            }
          } catch {
            // ignore non-JSON body
          }
        }
      }
      const msg = serverMsg || errObj.message || 'Edge transcription failed.';
      if (status === 401) {
        return { ok: false, kind: 'auth', status: 401, error: msg };
      }
      if (status === 429 || fallbackReason === 'quota_exhausted') {
        return { ok: false, kind: 'quota', status: 429, error: msg };
      }
      if (fallbackReason === 'missing_api_key') {
        return {
          ok: false,
          kind: 'missing_key',
          status: status || 503,
          error: msg,
        };
      }
      if (status === 404 || /function not found/i.test(msg)) {
        return { ok: false, kind: 'not_deployed', status: 404, error: msg };
      }
      return {
        ok: false,
        kind: /failed to send|network/i.test(msg) ? 'network' : 'http',
        status,
        error: msg,
      };
    }

    const parsed = (data || {}) as {
      transcript?: string;
      language?: string;
      model?: string | null;
      error?: string;
    };
    if (!parsed.transcript || !parsed.transcript.trim()) {
      return {
        ok: false,
        kind: 'http',
        error: parsed.error || 'Voice transcription returned empty text.',
      };
    }
    return {
      ok: true,
      data: {
        transcript: parsed.transcript.trim(),
        language: (parsed.language || 'Voice').trim(),
        model: parsed.model ?? null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      kind: 'network',
      error:
        err instanceof Error
          ? err.message
          : 'Could not reach Supabase Edge Function.',
    };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function callEdgeTranscribeDirectFetch(params: {
  accessToken: string;
  payload: Record<string, unknown>;
}): Promise<TranscribeAttemptResult> {
  const endpoint = buildSupabaseEdgeFunctionUrl(AI_EDGE_FN_NAME);
  const anonKey =
    typeof SUPABASE_ANON_KEY === 'string' ? SUPABASE_ANON_KEY.trim() : '';
  const bearerToken = params.accessToken.trim() || anonKey;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (anonKey) headers.apikey = anonKey;
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(),
    TRANSCRIBE_TIMEOUT_MS
  );
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'transcribe_voice',
        ...params.payload,
      }),
      signal: controller.signal,
    });
    const json = (await resp.json().catch(() => ({}))) as {
      transcript?: string;
      language?: string;
      model?: string | null;
      error?: string;
      fallbackReason?: string;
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
          error: json.error || 'AI limit reached. Please retry shortly.',
        };
      }
      if (json.fallbackReason === 'missing_api_key') {
        return {
          ok: false,
          kind: 'missing_key',
          status: resp.status,
          error: json.error || 'GEMINI_API_KEY is missing in Edge secrets.',
        };
      }
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        error: json.error || `Edge transcription failed (${resp.status}).`,
      };
    }
    if (!json.transcript || !json.transcript.trim()) {
      return {
        ok: false,
        kind: 'http',
        status: resp.status,
        error: 'Voice transcription returned empty text.',
      };
    }
    return {
      ok: true,
      data: {
        transcript: json.transcript.trim(),
        language: (json.language || 'Voice').trim(),
        model: json.model ?? null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      kind: 'network',
      error:
        err instanceof Error
          ? err.message
          : 'Could not reach Supabase Edge Function.',
    };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function dispatchVoiceTranscription(params: {
  accessToken: string;
  payload: Record<string, unknown>;
}): Promise<TranscribeAttemptResult> {
  const hostedUrl = buildBackendApiUrl('/api/transcribe-voice');
  const isNative = isNativeCapacitorPlatform();

  if (isNative) {
    let edgeRes = await callEdgeTranscribeFunction(params);
    if (edgeRes.ok) return edgeRes;
    if (!(edgeRes.kind === 'quota' && edgeRes.status === 429)) {
      const directRes = await callEdgeTranscribeDirectFetch(params);
      if (directRes.ok) return directRes;
      if (directRes.status && !edgeRes.status) edgeRes = directRes;
    }
    if (edgeRes.kind === 'auth') return edgeRes;
    if (hostedUrl) {
      const apiRes = await callHostedTranscribeApi({
        url: hostedUrl,
        ...params,
      });
      if (apiRes.ok) return apiRes;
    }
    return edgeRes;
  }

  if (hostedUrl) {
    const apiRes = await callHostedTranscribeApi({
      url: hostedUrl,
      ...params,
    });
    if (apiRes.ok) return apiRes;
    if (apiRes.kind === 'auth') return apiRes;
    if (
      apiRes.kind === 'not_deployed' ||
      apiRes.kind === 'network' ||
      apiRes.kind === 'missing_key'
    ) {
      const edgeRes = await callEdgeTranscribeFunction(params);
      if (edgeRes.ok) return edgeRes;
      if (!(edgeRes.kind === 'quota' && edgeRes.status === 429)) {
        const directRes = await callEdgeTranscribeDirectFetch(params);
        if (directRes.ok) return directRes;
      }
      return edgeRes;
    }
    return apiRes;
  }

  const edgeRes = await callEdgeTranscribeFunction(params);
  if (edgeRes.ok) return edgeRes;
  return callEdgeTranscribeDirectFetch(params);
}

export async function transcribeVoiceNote(params: {
  messageId: string;
  src: string;
}): Promise<CachedVoiceTranscript> {
  const cached = getCachedVoiceTranscript(params.messageId);
  if (cached) return cached;

  const audioPayload = await prepareAudioRequestPayload(params.src);
  const { data: sessionData } = await supabase.auth.getSession();
  let accessToken = sessionData.session?.access_token?.trim() || '';

  if (!accessToken) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    accessToken = refreshed.session?.access_token?.trim() || '';
  }
  if (!accessToken) {
    throw new Error('Please sign in again to transcribe voice notes.');
  }

  let attempt = await dispatchVoiceTranscription({
    accessToken,
    payload: audioPayload,
  });

  if (!attempt.ok && attempt.kind === 'auth') {
    const { data: refreshed } = await supabase.auth.refreshSession();
    const retryToken = refreshed.session?.access_token?.trim() || '';
    if (retryToken && retryToken !== accessToken) {
      attempt = await dispatchVoiceTranscription({
        accessToken: retryToken,
        payload: audioPayload,
      });
    }
  }

  if (!attempt.ok) {
    throw new Error(attempt.error || 'Unable to transcribe voice note right now.');
  }

  return saveCachedVoiceTranscript(params.messageId, attempt.data);
}
