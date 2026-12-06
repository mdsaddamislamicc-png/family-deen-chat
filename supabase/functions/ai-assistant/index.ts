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

const CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;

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
        host.endsWith('.netlify.app'))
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
      'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-api-version',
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
      signal: AbortSignal.timeout(4500),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function callGeminiWithFallback(params: {
  apiKey: string;
  systemInstruction: string;
  contents: Array<{
    role: 'user' | 'model';
    parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    >;
  }>;
}): Promise<
  | { ok: true; text: string; model: string }
  | { ok: false; status: number; quotaHit: boolean; error: string }
> {
  let lastStatus = 502;
  let lastError = 'No Gemini model responded.';
  let quotaHit = false;

  for (const modelId of CANDIDATE_MODELS) {
    const payload: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: params.systemInstruction }],
      },
      contents: params.contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 2048,
      },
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
            'x-goog-api-key': params.apiKey,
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
        continue;
      }

      lastStatus = resp.status;
      lastError = parsed?.error?.message || `Gemini HTTP ${resp.status}`;
      if (resp.status === 429) {
        quotaHit = true;
        continue;
      }
      if (
        resp.status === 404 ||
        resp.status === 503 ||
        resp.status === 500 ||
        resp.status === 400
      ) {
        continue;
      }
      break;
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Gemini request timed out.';
      continue;
    }
  }

  return { ok: false, status: lastStatus, quotaHit, error: lastError };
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
  const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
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
        systemInstruction: translateInstruction,
        contents: [{ role: 'user', parts: [{ text: textToTranslate }] }],
      });

      if (!result.ok) {
        return jsonResponse(req, result.quotaHit ? 429 : 502, {
          error: result.quotaHit
            ? 'AI translation quota temporarily reached. Please try again shortly.'
            : 'Hindi translation is temporarily unavailable. Please try again.',
          fallbackReason: result.quotaHit
            ? 'quota_exhausted'
            : 'model_unavailable',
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
  1. If the user writes in Romanized Hindi / Hinglish (using Latin letters, e.g., "Jummah ki namaz mein kitni rakat hoti hai?"), reply 100% in natural Romanized Hindi (Latin script) — NEVER switch to Hindi Devanagari script unless the user explicitly asks for Devanagari. (Even if local context snippets contain Devanagari or English, express them in natural Romanized Hindi.)
  2. If the user writes in Hindi Devanagari script (e.g., "जुम्मा की नमाज़ में कितनी रकअत होती है?"), reply 100% in clean Hindi Devanagari script.
  3. If the user writes in English, reply 100% in natural Indian English.`;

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
- Be polite, warm, practical, concise, and helpful for everyday questions, drafting polite family messages, travel/health reminders, recipes, study help, document/notice reading, and general knowledge.
- Avoid fabricating facts; if unsure, say so honestly in the user's exact script.
${generalMedicalReassuranceRules}`;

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
      systemInstruction,
      contents,
    });

    if (!result.ok) {
      return jsonResponse(
        req,
        result.quotaHit
          ? 429
          : result.status >= 400 && result.status < 600
            ? result.status
            : 502,
        {
          error: result.quotaHit
            ? 'Abhi AI service par temporary quota limit hai. Thodi der baad dubara koshish karein.'
            : 'AI service abhi respond nahi kar pa rahi hai. Kripya thodi der baad dubara koshish karein.',
          fallbackReason: result.quotaHit
            ? 'quota_exhausted'
            : 'model_unavailable',
        }
      );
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
