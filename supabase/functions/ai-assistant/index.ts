// Supabase Edge Function: ai-assistant
// Deploy with:
//   supabase functions deploy ai-assistant --no-verify-jwt
//   supabase secrets set GEMINI_API_KEY=your_gemini_api_key
//
// Caller authentication is verified server-side against Supabase Auth (/auth/v1/user)
// so both Web sessions and native Capacitor Android APK calls stay protected while
// keeping GEMINI_API_KEY strictly on the server (never inside the APK bundle).

const PER_MODEL_TIMEOUT_MS = 18_000;
const MAX_IMAGE_BASE64_LENGTH = 2_200_000;
const MAX_MESSAGE_LENGTH = 1_200;
const MAX_TRANSLATE_LENGTH = 4_000;

const ALLOWED_SCAN_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const DEFAULT_PRIMARY_MODEL = 'gemini-3.8-flash';

const FALLBACK_CANDIDATE_MODELS = [
  'gemini-3.8-flash-lite',
  'gemini-3.8-pro',
] as const;

const QUOTA_LIMIT_HINGLISH_MESSAGE =
  'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.';

const MODEL_DISCOVERY_TIMEOUT_MS = 6_000;
const MODEL_DISCOVERY_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_MODELS_TO_TRY = 8;

const DISALLOWED_MODEL_PATTERN =
  /^gemini-(?:1\.|2\.0|pro$)|tts|image|live|transcribe|embedding|audio|robotics|computer-use|deep-research|customtools|nano-banana|omni|^veo|^lyria|^genie|^aqa|^text-|^learnlm|decision/i;

const MEDICAL_QUERY_LATIN_REGEX =
  /\b(hemoglobin|haemoglobin|cbc|wbc|rbc|platelets?|hba1c|cholesterol|triglycerides?|thyroid|tsh|creatinine|bilirubin|uric\s*acid|ferritin|sgot|sgpt|esr|mcv|mchc|lft|kft|lipid\s*profile|ultrasound|sonography|x-?ray|ecg|ekg|mri|ct\s*scan|prescription|rx|dawai\w*|dava\w*|medicines?|medications?|capsules?|syrups?|ointment|eye\s*drops|ear\s*drops|inhaler|antibiotics?|painkillers?|paracetamol|dolo|crocin|ibuprofen|combiflam|metformin|insulin|amoxicillin|azithromycin|pantoprazole|omeprazole|cetirizine|aspirin|multivitamin|dosage|dose|side\s*effects?|pharmacy|chemist|pathology|diagnostics?|blood\s*(?:test|report|count|sugar|pressure|group)|urine\s*test|stool\s*test|lab\s*report|medical\s*(?:report|test|checkup|advice|condition|help|emergency)|health\s*(?:report|checkup|issue|problem|condition)|sugar\s*(?:level|high|low|kam|zyada|jyada|badh\w*|patient|mareez|ki\s*bimari)|(?:high|low)\s*bp|bp\s*(?:high|low|kam|zyada|jyada|badh\w*|check|normal|ki\s*dawai|machine)|khoon\s*ki\s*(?:kami|jaanch)|vitamin\s*(?:b-?12|d-?3)|vitamin\s*[a-e0-9]*\s*(?:deficiency|kami|level|test|report|low|high|tablet|capsule|supplement|injection|drops|syrup|dose|dosage)|deficiency|ana?emia|diabetes|hypertension|b(?:i|ee?)mar\w*|bukhar|fever|viral|typhoid|dengue|malaria|jaundice|piliya|tabiyat|khansi|cough|zuka+m|nazla|sore\s*throat|gale\s*mein\s*dard|s[ai]r\s*dard|headache|migraine|pet\s*dard|stomach\s*(?:pain|ache|infection|upset)|acidity|gastric|constipation|kabz|diarrhea|loose\s*motion|vomiting|ulti|chakkar|dizziness|kamzori|weakness|body\s*pain|badan\s*dard|joint\s*pain|jodon\s*ka\s*dard|kamar\s*dard|back\s*pain|chest\s*pain|seene\s*mein\s*dard|toothache|daant\s*dard|infection|allergy|asthma|dama|breathing\s*problem|saans\s*(?:phool\w*|lene)|disease|illness|symptoms?|lakshan|treatment|ila+j|upchar|diagnosis|surgery|fracture|zakhm|khujli|itching|swelling|sujan|pregnan(?:t|cy)|pcos|pcod|kidney\s*stone|pathri|fatty\s*liver|heart\s*(?:problem|disease|attack|patient|pain)|doctors?|physicians?|cardiologist|dermatologist|pediatrician|gynecologist|dentist|hospital|clinic|opd|icu|patients?|mareez|mariz)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g\/dl|mg\/dl|mmol\/l|iu\/l)\b/i;

const MEDICAL_QUERY_DEVANAGARI_REGEX =
  /(दवाई|दवाइयाँ|दवाइयां|दवा|डॉक्टर|अस्पताल|क्लीनिक|बीमारी|बीमार|बुखार|तबीयत|खांसी|जुकाम|नज़ला|दर्द|सिरदर्द|इंफेक्शन|संक्रमण|एलर्जी|अस्थमा|दमा|इलाज|उपचार|लक्षण|मरीज़|मरीज|हीमोग्लोबिन|शुगर|मधुमेह|डायबिटीज|ब्लड\s*प्रेशर|बीपी|थायराइड|कोलेस्ट्रॉल|रक्तचाप|खून\s*की\s*जांच|खून\s*की\s*कमी|एनीमिया|कैप्सूल|सिरप|मलहम|एंटीबायोटिक|पैरासिटामोल|इंसुलिन|लैब\s*रिपोर्ट|मेडिकल\s*रिपोर्ट|जांच\s*रिपोर्ट|एक्स-?रे|अल्ट्रासाउंड|पर्ची|खुराक|विटामिन\s*(?:बी\s*12|डी\s*3?|की\s*कमी|कैप्सूल|टैबलेट|सप्लीमेंट|रिपोर्ट|जांच))/;

const MEDICAL_QUERY_URDU_REGEX =
  /(دوائی|دوائیاں|دوا|ڈاکٹر|ہسپتال|کلینک|بیماری|بیمار|بخار|طبیعت|کھانسی|زکام|نزلہ|درد|سردرد|انفیکشن|الرجی|دمہ|علاج|علامات|مریض|ہیموگلوبن|شوگر|ذیابیطس|بلڈ\s*پریشر|بلڈ\s*ٹیسٹ|تھائرائیڈ|کولیسٹرول|خون\s*کی\s*کمی|خون\s*کا\s*ٹیسٹ|کیپسول|سیرپ|مرہم|اینٹی\s*بائیوٹک|میڈیکل\s*رپورٹ|لیب\s*رپورٹ|ٹیسٹ\s*رپورٹ|ایکس\s*رے|الٹراساؤنڈ|نسخہ|خوراک)/;

const TECH_TABLET_CONTEXT_REGEX =
  /\b(?:screen[\s-]*time|ipad|android|mobile|smart\s*phone|phone|laptop|computer|pc|gadget|device|battery|charg(?:er|ing)|wifi|wi-fi|youtube|cartoon|video\s*game|gaming|online\s*class|study|homework|school|apps?)\b/i;

const MEDICINE_TABLET_CUE_REGEX =
  /\b(?:\d+\s*(?:mg|mcg)|strip|patti|goli|khane|khana|lena|leni|kaam\s*aati|use|uses|subah|shaam|raat|dard|bukhar|fever|pain|cold|cough|infection|prescrib\w*|salt|composition|generic)\b/i;

function isMedicalGeneralQuery(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  if (
    MEDICAL_QUERY_LATIN_REGEX.test(text) ||
    MEDICAL_QUERY_DEVANAGARI_REGEX.test(text) ||
    MEDICAL_QUERY_URDU_REGEX.test(text)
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

let cachedDiscoveredModels: string[] | null = null;
let cachedDiscoveredAtMs = 0;

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
};

interface ContextSnippetPayload {
  sourceType?: 'quran' | 'hadith' | 'catalog';
  reference?: string;
  title?: string;
  text?: string;
}

interface AiAssistantRequestBody {
  action?: 'chat' | 'translate_hi';
  mode?: 'deen' | 'general';
  message?: string;
  textToTranslate?: string;
  preferredModel?: string;
  model?: string;
  history?: Array<{ role?: string; content?: string }>;
  contextSnippets?: ContextSnippetPayload[];
  imageBase64?: string;
  imageMimeType?: string;
  decodedQrTexts?: string[];
}

interface GeminiRestResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { code?: number; status?: string; message?: string };
}

function isAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    const proto = parsed.protocol.toLowerCase();
    if (
      (proto === 'https:' ||
        proto === 'http:' ||
        proto === 'capacitor:' ||
        proto === 'ionic:') &&
      (host === 'localhost' || host === '127.0.0.1')
    ) {
      return origin;
    }
    const configuredAppUrl = (Deno.env.get('APP_URL') || '').trim();
    if (configuredAppUrl) {
      try {
        const appParsed = new URL(configuredAppUrl);
        if (appParsed.origin === parsed.origin) {
          return origin;
        }
      } catch {
        // ignore invalid APP_URL
      }
    }
    if (
      proto === 'https:' &&
      (host.endsWith('.run.app') ||
        host.endsWith('.vercel.app') ||
        host.endsWith('.netlify.app') ||
        host.endsWith('.github.io') ||
        host.endsWith('.pages.dev'))
    ) {
      return origin;
    }
    const extraOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(origin)) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const allowed = isAllowedOrigin(req.headers.get('origin'));
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-api-version, x-retry-count, x-region, traceparent, tracestate, baggage',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (allowed) {
    headers['Access-Control-Allow-Origin'] = allowed;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildCorsHeaders(req),
  });
}

function classifyGeminiFailure(params: {
  status: number;
  error: string;
  deprecatedHit: boolean;
}): {
  httpStatus: number;
  errorCode: string;
  fallbackReason: string;
  userMessage: string;
} {
  const msg = String(params.error || '');
  if (
    params.status === 401 ||
    params.status === 403 ||
    /api\s*key\s*not\s*valid|invalid\s*api\s*key|api_key_invalid|permission\s*denied/i.test(
      msg
    )
  ) {
    return {
      httpStatus: 502,
      errorCode: 'api_key_invalid',
      fallbackReason: 'invalid_api_key',
      userMessage:
        'Supabase GEMINI_API_KEY invalid ya restricted hai. Admin se valid API key set karne ko kahein.',
    };
  }
  if (params.deprecatedHit || params.status === 404) {
    return {
      httpStatus: 502,
      errorCode: 'model_not_found',
      fallbackReason: 'model_deprecated',
      userMessage:
        'Configured Gemini AI model abhi uplabdh nahi hai. Thodi der baad dubara koshish karein.',
    };
  }
  if (/timed?\s*out|timeout|aborted/i.test(msg)) {
    return {
      httpStatus: 504,
      errorCode: 'upstream_timeout',
      fallbackReason: 'upstream_timeout',
      userMessage:
        'AI server se jawab aane mein zyada waqt lag gaya. Kripya dubara koshish karein.',
    };
  }
  if (params.status === 503 || params.status === 500 || params.status === 502 || params.status === 504) {
    return {
      httpStatus: params.status === 503 ? 503 : 502,
      errorCode: `upstream_${params.status}`,
      fallbackReason: 'model_unavailable',
      userMessage:
        'Gemini AI server abhi temporarily busy hai. Thodi der baad dubara koshish karein.',
    };
  }
  if (params.status === 400) {
    return {
      httpStatus: 502,
      errorCode: 'bad_upstream_request',
      fallbackReason: 'model_unavailable',
      userMessage:
        'AI request process nahi ho paayi. Kripya chhota ya saaf sawal bhej kar dubara koshish karein.',
    };
  }
  return {
    httpStatus: 502,
    errorCode: 'upstream_error',
    fallbackReason: 'model_unavailable',
    userMessage:
      'AI service abhi respond nahi kar pa rahi hai. Kripya thodi der baad dubara koshish karein.',
  };
}

async function verifyCallerJwt(
  req: Request,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<boolean> {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearer) return false;
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${bearer}`,
      },
      signal: AbortSignal.timeout(7000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

function sanitizeModelId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^models\//i, '').trim();
  if (!cleaned || cleaned.length > 64) return null;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(cleaned)) return null;
  if (!/^gemini-/i.test(cleaned)) return null;
  if (DISALLOWED_MODEL_PATTERN.test(cleaned)) return null;
  return cleaned;
}

function extractSuggestedReplacementModel(errorMsg?: string | null): string | null {
  if (!errorMsg) return null;
  const match =
    /use\s+(?:models\/)?(gemini-[a-zA-Z0-9][a-zA-Z0-9._-]{1,60})/i.exec(errorMsg);
  return match ? sanitizeModelId(match[1]) : null;
}

function scoreDiscoveredModel(modelId: string): number {
  const id = modelId.toLowerCase();
  let score = 0;
  const verMatch = /^gemini-(\d+)(?:\.(\d+))?/.exec(id);
  if (verMatch) {
    const major = Number(verMatch[1]) || 0;
    const minor = Number(verMatch[2]) || 0;
    score += major * 1000 + minor * 50;
  }
  if (id.includes('flash') && !id.includes('lite')) score += 40;
  else if (id.includes('hydrogen')) score += 38;
  else if (id.includes('flash-lite') || id.includes('lite')) score += 30;
  else if (id.includes('pro') || id.includes('neon')) score += 20;
  if (id.includes('preview') || id.includes('exp')) score -= 10;
  return score;
}

async function discoverActiveGenerateContentModels(
  apiKey: string,
  forceRefresh = false
): Promise<string[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedDiscoveredModels &&
    cachedDiscoveredModels.length > 0 &&
    now - cachedDiscoveredAtMs < MODEL_DISCOVERY_CACHE_TTL_MS
  ) {
    return cachedDiscoveredModels;
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) return [];

  try {
    const resp = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': trimmedKey,
          'User-Agent': 'aistudio-build',
        },
        signal: AbortSignal.timeout(MODEL_DISCOVERY_TIMEOUT_MS),
      }
    );
    if (!resp.ok) return cachedDiscoveredModels || [];
    const json = (await resp.json().catch(() => null)) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    } | null;

    const active = (Array.isArray(json?.models) ? json.models : [])
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => sanitizeModelId(m.name))
      .filter((id): id is string => Boolean(id));

    const uniqueSorted = Array.from(new Set(active)).sort(
      (a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a)
    );
    if (uniqueSorted.length > 0) {
      cachedDiscoveredModels = uniqueSorted;
      cachedDiscoveredAtMs = now;
    }
    return uniqueSorted;
  } catch {
    return cachedDiscoveredModels || [];
  }
}

async function callGeminiWithFallback(params: {
  apiKey: string;
  preferredModel?: string | null;
  systemInstruction: string;
  contents: Array<{
    role: 'user' | 'model';
    parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    >;
  }>;
}): Promise<
  | { ok: true; text: string; model: string }
  | {
      ok: false;
      status: number;
      quotaHit: boolean;
      deprecatedHit: boolean;
      error: string;
    }
> {
  const trimmedKey = params.apiKey.trim();
  let lastStatus = 502;
  let lastError = 'No Gemini model responded.';
  let quotaHit = false;
  let deprecatedHit = false;

  const queue: string[] = [];
  const seen = new Set<string>();
  const enqueue = (raw?: string | null, front = false) => {
    const id = sanitizeModelId(raw);
    if (!id) return;
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (front) {
      queue.unshift(id);
    } else {
      queue.push(id);
    }
  };

  // Single fast call directly to preferredModel or gemini-3.8-flash.
  // Extra fallback models and v1beta/models discovery are ONLY queued on 404 / "no longer available".
  const initialModel =
    sanitizeModelId(params.preferredModel) || DEFAULT_PRIMARY_MODEL;
  enqueue(initialModel);

  let enqueuedFallbacks = false;
  let attemptedDiscovery = false;
  let attempts = 0;

  while (attempts < MAX_MODELS_TO_TRY) {
    if (queue.length === 0) {
      if (!deprecatedHit || attemptedDiscovery) break;
      attemptedDiscovery = true;
      const discovered = await discoverActiveGenerateContentModels(
        trimmedKey,
        true
      );
      for (const m of discovered) {
        enqueue(m);
      }
      if (queue.length === 0) break;
    }

    const modelId = queue.shift()!;
    attempts += 1;

    const isGemini4 = /^gemini-4-/i.test(modelId);
    const generationConfig: Record<string, unknown> = isGemini4
      ? { maxOutputTokens: 4096 }
      : { temperature: 0.4, maxOutputTokens: 3072 };

    const payload: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: params.systemInstruction }],
      },
      contents: params.contents,
      generationConfig,
    };

    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelId
        )}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': trimmedKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
        }
      );

      const parsed = (await resp.json().catch(() => null)) as
        | GeminiRestResponse
        | null;

      if (resp.ok && parsed) {
        const text = (parsed.candidates?.[0]?.content?.parts || [])
          .map((p) => (typeof p.text === 'string' ? p.text : ''))
          .join('')
          .trim();
        if (text) {
          return { ok: true, text, model: modelId };
        }
        lastError = 'Gemini returned an empty response.';
        break;
      }

      lastStatus = resp.status;
      lastError = parsed?.error?.message || `Gemini HTTP ${resp.status}`;

      // Stop immediately on free-tier rate limit (429) without burning extra quota
      if (resp.status === 429) {
        quotaHit = true;
        break;
      }

      const isModelUnavailable =
        resp.status === 404 ||
        /no longer available|deprecated|not found|not supported for generatecontent/i.test(
          lastError
        );

      if (isModelUnavailable) {
        deprecatedHit = true;
        const suggested = extractSuggestedReplacementModel(lastError);
        if (suggested) {
          enqueue(suggested, true);
        }
        if (!enqueuedFallbacks) {
          enqueuedFallbacks = true;
          enqueue(DEFAULT_PRIMARY_MODEL);
          for (const fallbackModel of FALLBACK_CANDIDATE_MODELS) {
            enqueue(fallbackModel);
          }
        }
        continue;
      }

      break;
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Gemini request timed out.';
      break;
    }
  }

  return {
    ok: false,
    status: lastStatus,
    quotaHit,
    deprecatedHit,
    error: lastError,
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Method not allowed.' });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '')
    .trim()
    .replace(/\/+$/, '');
  const supabaseAnonKey = (
    Deno.env.get('SUPABASE_ANON_KEY') ||
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ||
    ''
  ).trim();
  const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(req, 500, {
      error: 'Supabase runtime environment is missing.',
    });
  }

  const authenticated = await verifyCallerJwt(
    req,
    supabaseUrl,
    supabaseAnonKey
  );
  if (!authenticated) {
    return jsonResponse(req, 401, { error: 'Authentication required.' });
  }

  if (!geminiApiKey || geminiApiKey === 'MY_GEMINI_API_KEY') {
    return jsonResponse(req, 503, {
      error:
        'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.',
      fallbackReason: 'missing_api_key',
    });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as AiAssistantRequestBody;
    const action: 'chat' | 'translate_hi' =
      body.action === 'translate_hi' ? 'translate_hi' : 'chat';
    const mode: 'deen' | 'general' =
      body.mode === 'general' ? 'general' : 'deen';
    const preferredModel = sanitizeModelId(
      typeof body.preferredModel === 'string'
        ? body.preferredModel
        : typeof body.model === 'string'
          ? body.model
          : null
    );

    // Action 1: Hindi Devanagari translation of an existing AI reply
    if (action === 'translate_hi') {
      const textToTranslate =
        typeof body.textToTranslate === 'string'
          ? body.textToTranslate.trim().slice(0, MAX_TRANSLATE_LENGTH)
          : '';

      if (!textToTranslate) {
        return jsonResponse(req, 400, {
          error: 'Text to translate is required.',
        });
      }

      const translateInstruction = `You are a precise Hindi Devanagari translator and transliterator for Indian readers.
Convert the provided message cleanly into natural Hindi Devanagari (देवनागरी) script.
RULES:
1. Preserve all Surah names, Ayah numbers (e.g., 2:255), Hadith book names, Hadith numbers (e.g., #1), line breaks, bullet points, and **bold** markdown markers accurately.
2. Render Islamic honorifics respectfully in Devanagari (e.g., सल्लल्लाहु अलैहि वसल्लम, रज़ियल्लाहु अन्हु).
3. Keep the meaning and tone faithful; do NOT add extra commentary or disclaimers that were not in the input.
4. Output ONLY the Hindi Devanagari version.`;

      const result = await callGeminiWithFallback({
        apiKey: geminiApiKey,
        preferredModel,
        systemInstruction: translateInstruction,
        contents: [{ role: 'user', parts: [{ text: textToTranslate }] }],
      });

      if (!result.ok) {
        if (result.quotaHit) {
          return jsonResponse(req, 200, {
            reply: QUOTA_LIMIT_HINGLISH_MESSAGE,
            model: null,
            quotaFallback: true,
            fallbackReason: 'quota_exhausted',
          });
        }
        const failure = classifyGeminiFailure({
          status: result.status,
          error: result.error,
          deprecatedHit: result.deprecatedHit,
        });
        console.error(
          `[ai-assistant/translate_hi] upstream failure code=${failure.errorCode} status=${result.status}`
        );
        return jsonResponse(req, failure.httpStatus, {
          error:
            failure.errorCode === 'api_key_invalid'
              ? failure.userMessage
              : 'Hindi translation is temporarily unavailable. Please try again.',
          errorCode: failure.errorCode,
          fallbackReason: failure.fallbackReason,
        });
      }

      return jsonResponse(req, 200, {
        reply: result.text,
        model: result.model,
        quotaFallback: false,
      });
    }

    // Action 2: Deen Ilm Assistant & General AI Helper chat (with optional Lens photo/QR)
    const rawImageBase64 =
      typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const rawImageMime =
      typeof body.imageMimeType === 'string'
        ? body.imageMimeType.trim().toLowerCase()
        : '';

    let inlineScanImage: { data: string; mimeType: string } | null = null;
    if (rawImageBase64) {
      if (rawImageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
        return jsonResponse(req, 400, {
          error:
            'Scanned image exceeds size limit. Please try a clearer crop.',
        });
      }
      const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(
        rawImageBase64
      );
      const resolvedMime = dataUrlMatch
        ? dataUrlMatch[1].toLowerCase()
        : rawImageMime || 'image/jpeg';
      const cleanedData = (
        dataUrlMatch ? dataUrlMatch[2] : rawImageBase64
      ).replace(/\s+/g, '');

      if (!ALLOWED_SCAN_MIMES.has(resolvedMime) || !cleanedData) {
        return jsonResponse(req, 400, {
          error: 'Unsupported image format. Please use JPG, PNG, or WebP.',
        });
      }
      inlineScanImage = { mimeType: resolvedMime, data: cleanedData };
    }

    const safeQrTexts = Array.isArray(body.decodedQrTexts)
      ? body.decodedQrTexts
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().slice(0, 500))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const rawMessage =
      typeof body.message === 'string'
        ? body.message.trim().slice(0, MAX_MESSAGE_LENGTH)
        : '';
    const message =
      rawMessage ||
      (inlineScanImage
        ? mode === 'deen'
          ? 'Is photo / text / ayat ko padhkar aasaan Hinglish mein samjhayein.'
          : 'Is photo / notice / QR ko padhkar aasaan Hinglish mein samjhayein.'
        : '');

    if (!message) {
      return jsonResponse(req, 400, { error: 'Message is required.' });
    }

    const safeHistory = (Array.isArray(body.history) ? body.history : [])
      .filter(
        (turn): turn is { role: 'user' | 'assistant'; content: string } =>
          Boolean(turn) &&
          (turn.role === 'user' || turn.role === 'assistant') &&
          typeof turn.content === 'string' &&
          turn.content.trim().length > 0
      )
      .slice(-8)
      .map((turn) => ({
        role: turn.role,
        content: turn.content.trim().slice(0, MAX_MESSAGE_LENGTH),
      }));

    const safeSnippets = (
      mode === 'deen' && Array.isArray(body.contextSnippets)
        ? body.contextSnippets
        : []
    )
      .filter(
        (s): s is ContextSnippetPayload =>
          Boolean(s) &&
          typeof s.reference === 'string' &&
          s.reference.trim().length > 0 &&
          typeof s.text === 'string' &&
          s.text.trim().length > 0
      )
      .slice(0, 14)
      .map((s) => ({
        sourceType:
          s.sourceType === 'quran' ||
          s.sourceType === 'hadith' ||
          s.sourceType === 'catalog'
            ? s.sourceType
            : 'catalog',
        reference: s.reference!.trim().slice(0, 120),
        title:
          typeof s.title === 'string'
            ? s.title.trim().slice(0, 120)
            : undefined,
        text: s.text!.trim().slice(0, 600),
      }));

    const sameScriptInstruction = `STRICT LANGUAGE & SCRIPT MIRRORING RULE (HIGHEST PRIORITY):
- You MUST mirror the exact language AND exact writing script of the user's latest message:
  1. If the user writes in Romanized Hindi / Hinglish (using Latin letters, e.g., "Jummah ki namaz mein kitni rakat hoti hai?"), reply 100% in natural Romanized Hindi (Latin script) — NEVER switch to Hindi Devanagari or Urdu script unless the user explicitly asks for it. (Even if local context snippets contain Devanagari or English, express them in natural Romanized Hindi.)
  2. If the user writes in Hindi Devanagari script (e.g., "जुम्मा की नमाज़ में कितनी रकअत होती है?"), reply 100% in clean Hindi Devanagari script.
  3. If the user writes in Urdu script (اردو، e.g., "جمعہ کی نماز میں کتنی رکعت ہوتی ہیں؟"), reply 100% in clean, natural, polite Urdu (اردو) script.
  4. If the user writes in English, reply 100% in natural Indian English.`;

    const lensInstruction =
      inlineScanImage || safeQrTexts.length > 0
        ? `\n\nIMAGE / DOCUMENT / QR LENS RULES:
- Carefully read any Arabic Quranic verses, Hadith text, Islamic book pages, Urdu/Hindi/English notices, newspapers, labels, bills, lab reports, medicine strips/bottles, or photos visible in the image.
- Summarize what is visible clearly and explain its meaning in simple, family-friendly language matching the user's script.
- If a QR code or barcode text/URL/UPI string is decoded or visible: explain clearly what destination domain, UPI payee details, or text it contains, and mention any safety caution (e.g., unencrypted http://, URL shortener, unknown payment request, or suspicious link) before anyone opens or pays it.${
            mode === 'general'
              ? '\n- If the photo is a medical lab report, prescription, or medicine strip/bottle/syrup: follow the CALM & REASSURING MEDICAL EXPLANATION RULES below strictly.'
              : ''
          }`
        : '';

    const generalMedicalReassuranceRules = `
CALM & REASSURING MEDICAL REPORT / MEDICINE RULES (STRICT):
- Whenever the user asks about or scans a medical lab report (such as CBC, hemoglobin/Hb, vitamins, blood sugar/HbA1c, thyroid, cholesterol, kidney/liver values, urine test, X-ray/ultrasound summary, or prescription) OR a medicine bottle/tablet/strip/syrup:
  1. ALWAYS speak in a calm, warm, gentle, reassuring, and stress-free tone—never scare, shock, panic, or depress the user or their family.
  2. STRICTLY AVOID alarming language, worst-case disease names, frightening complications, or dramatic warnings.
  3. Explain simply in everyday language (matching the user's exact script) what the test parameter generally measures or what the medicine is commonly used for.
  4. Reassure the user gently that small or mild variations are very common, everyday things, easily manageable, and routinely treated by doctors with simple care or diet.
  5. NEVER recommend starting, stopping, or changing any medicine dose on their own—warmly remind them to show the report or medicine to their doctor.`;

    const includeMedicalGuidance =
      mode === 'general' &&
      (Boolean(inlineScanImage) || isMedicalGeneralQuery(message));

    const systemInstruction =
      mode === 'deen'
        ? `You are the "Deen Ilm Assistant" inside Family Deen Chat, a private Muslim family app.

${sameScriptInstruction}${lensInstruction}

TONE & CITATION ACCURACY RULES:
1. Keep tone respectful, calm, clear, and concise.
2. Answer strictly based on the provided Al-Quran and Sihah Sittah (Sahih al-Bukhari, Sahih Muslim, Sunan Abu Dawud, Jami at-Tirmidhi, Sunan an-Nasa'i, Sunan Ibn Majah) local context snippets and verified classical Islamic textual sources.
3. Whenever citing a Quranic verse or Hadith, include the exact Surah Name + SurahNumber:AyahNumber (e.g., Surah Al-Baqarah 2:255) and/or the exact Sihah Sittah Book Name + Hadith Number (e.g., Sahih al-Bukhari #1).
4. NEVER fabricate, guess, or invent Hadith numbers, Arabic verses, or Surah:Ayah numbers. If the provided local offline cache snippets do not contain an exact match and you are not 100% certain of an exact citation/number, explicitly say (in the user's exact script) that the local offline cache did not have an exact match for that reference and suggest opening Al-Quran or Al-Hadith in the app to load/save the relevant Surah or Chapter.
5. Keep explanations balanced and avoid sectarian arguments or harsh rulings.
6. MANDATORY CLOSING: End EVERY response with a brief, respectful reminder (written in the exact same language and script as the user's message) to consult a qualified local Mufti or Aalim for personal fatwas, family rulings, or specific fiqh situations.`
        : `You are the "General AI" helper inside Family Deen Chat, a private family messaging app.

${sameScriptInstruction}${lensInstruction}

HELPFULNESS RULES:
- Be polite, warm, practical, concise, and helpful for everyday questions, drafting polite family messages, travel reminders, recipes, study help, document/notice reading, and general knowledge.
- Avoid fabricating facts; if unsure, say so honestly in the user's exact script.${
            includeMedicalGuidance
              ? `\n${generalMedicalReassuranceRules}`
              : '\n- Do NOT add medical or doctor disclaimers for normal non-medical questions.'
          }`;

    const snippetBlock =
      mode === 'deen' && safeSnippets.length > 0
        ? `\n\n[LOCAL OFFLINE AL-QURAN & SIHAH SITTAH CONTEXT SNIPPETS]\n${safeSnippets
            .map(
              (s, idx) =>
                `${idx + 1}. [${s.sourceType.toUpperCase()}] ${s.reference}${
                  s.title ? ` (${s.title})` : ''
                }: ${s.text}`
            )
            .join('\n')}\n[END CONTEXT SNIPPETS]`
        : mode === 'deen' && !inlineScanImage
          ? '\n\n[LOCAL OFFLINE CACHE NOTE: No pre-cached Surah/Hadith snippet matched this query yet. Rely only on 100% certain verified Quran/Sihah Sittah references, do NOT guess any citation numbers, and mention that the user can open Al-Quran / Al-Hadith in the app to cache chapters offline.]'
          : '';

    const qrContextBlock =
      safeQrTexts.length > 0
        ? `\n\n[DECODED QR / BARCODE STRINGS FROM IMAGE]\n${safeQrTexts
            .map((q, idx) => `${idx + 1}. ${q}`)
            .join('\n')}\n[END QR / BARCODE]`
        : '';

    const latestUserParts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = [];
    if (inlineScanImage) {
      latestUserParts.push({
        inlineData: {
          mimeType: inlineScanImage.mimeType,
          data: inlineScanImage.data,
        },
      });
    }
    latestUserParts.push({
      text: `${message}${qrContextBlock}${snippetBlock}`,
    });

    const contents: Array<{
      role: 'user' | 'model';
      parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      >;
    }> = [
      ...safeHistory.map((turn) => ({
        role: (turn.role === 'assistant' ? 'model' : 'user') as
          | 'user'
          | 'model',
        parts: [{ text: turn.content }],
      })),
      {
        role: 'user',
        parts: latestUserParts,
      },
    ];

    const result = await callGeminiWithFallback({
      apiKey: geminiApiKey,
      preferredModel,
      systemInstruction,
      contents,
    });

    if (!result.ok) {
      if (result.quotaHit) {
        return jsonResponse(req, 200, {
          reply: QUOTA_LIMIT_HINGLISH_MESSAGE,
          model: null,
          quotaFallback: true,
          fallbackReason: 'quota_exhausted',
        });
      }
      const failure = classifyGeminiFailure({
        status: result.status,
        error: result.error,
        deprecatedHit: result.deprecatedHit,
      });
      console.error(
        `[ai-assistant/chat] upstream failure code=${failure.errorCode} status=${result.status}`
      );
      return jsonResponse(req, failure.httpStatus, {
        error: failure.userMessage,
        errorCode: failure.errorCode,
        fallbackReason: failure.fallbackReason,
      });
    }

    return jsonResponse(req, 200, {
      reply: result.text,
      model: result.model,
      quotaFallback: false,
    });
  } catch {
    return jsonResponse(req, 500, {
      error: 'AI Assistant request failed. Please try again.',
    });
  }
});
