// Supabase Edge Function: moderate-image
// Deploy with:
//   supabase functions deploy moderate-image --no-verify-jwt
//   supabase secrets set GEMINI_API_KEY=your_gemini_api_key
//
// Caller authentication is verified server-side against Supabase Auth (/auth/v1/user)
// so both web sessions and native Capacitor Android APK calls stay protected while
// keeping GEMINI_API_KEY strictly on the server (never inside the APK bundle).

const EXPLICIT_CONFIDENCE_THRESHOLD = 0.85;
const PER_MODEL_TIMEOUT_MS = 10_000;
const MAX_BASE64_BYTES = 4 * 1024 * 1024;
const MAX_REMOTE_IMAGE_BYTES = 4 * 1024 * 1024;

const CANDIDATE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

const OCR_EXPLICIT_PATTERNS: Array<{
  category: string;
  label: string;
  pattern: RegExp;
}> = [
  {
    category: 'adult_website_screenshot',
    label: 'explicit adult website domain/brand',
    pattern:
      /(?:^|[\s/_.\-:@(])(pornhub|xvideos|xnxx|xhamster|redtube|youporn|tube8|spankbang|eporner|brazzers|bangbros|realitykings|naughtyamerica|blackedraw|onlyfans|fansly|chaturbate|stripchat|bongacams|livejasmin|myfreecams|cam4|camsoda|nhentai|hentaihaven|hanime|rule34|e-hentai|fapello|erome|javhd|javguru|missav|hqporner|ixxx|thumbzilla|tnaflix|motherless|xozilla|beeg\.com|ok\.xxx|porntrex|txxx|daftsex|fuq\.com|sexvid\.xxx|desipapa|fsiblog|masahub|antarvasna|bhabhixxx|indianpornvideos)(?:$|[\s/_.\-:)@])/i,
  },
  {
    category: 'adult_website_screenshot',
    label: 'explicit adult text/title',
    pattern:
      /\b(free\s+porn|porn\s*videos?|porno(?:graphy)?|xxx\s*videos?|xxx\s*movies?|hardcore\s*(?:porn|sex|xxx)|nude\s*(?:pics?|photos?|videos?|leaks?)|send\s+nudes|live\s+sex\s*cams?|sex\s*tube|desi\s*(?:sex|porn|xxx|chudai|mms)|indian\s*(?:sex\s*video|porn|xxx)|bhabhi\s*(?:sex|porn|chudai|nude)|stepmom\s*(?:porn|sex|fucked)|milf\s*(?:porn|sex)|gangbang|blowjob|handjob|cumshot|creampie|deepthroat|anal\s*sex|threesome\s*porn|hentai\s*videos?|18\+\s*(?:porn|xxx|sex\s*video)|watch\s+free\s+xxx|adult\s+video\s+tube|nsfw\s+leaks?)\b/i,
  },
  {
    category: 'explicit_violation',
    label: 'explicit test moderation marker',
    pattern: /\[test-nsfw-photo\]/i,
  },
];

function matchExplicitOcrText(
  text: string
): { category: string; label: string } | null {
  if (!text || text.length < 3) return null;
  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '').slice(0, 8000);
  for (const rule of OCR_EXPLICIT_PATTERNS) {
    if (rule.pattern.test(cleaned)) {
      return { category: rule.category, label: rule.label };
    }
  }
  return null;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are the Family Deen Chat AI Vision + Screenshot OCR Safety Classifier for a private Muslim family messaging app.

YOUR GOAL IS HIGH ACCURACY: PROTECT FAMILY CHATS FROM EXPLICIT/ADULT MEDIA & SCREENSHOTS WHILE NEVER FALSELY FLAGGING NORMAL EVERYDAY FAMILY PHOTOS.

STRICT SAFE-LIST — ALWAYS RETURN { "safe": true, "isExplicitViolation": false, "confidence": <= 0.25 }:
- Everyday clothed women, mothers, sisters, daughters, and girls in normal everyday clothing (hijab, abaya, niqab, salwar kameez, saree, kurti, modest dress, jeans/top, casual home wear, festive/Eid/wedding attire).
- Normal faces, selfies, group portraits, family gatherings, smiling people, hands, arms, weddings, graduations, children, babies, outdoors, home interiors, food, nature, pets, receipts, documents, Islamic calligraphy, normal app screenshots, and normal medical photos (x-rays, bandages, lab reports).
- Never treat visible faces, hair, neck, hands, forearms, or normal modest/casual clothing as nudity or NSFW.

FLAG AS UNSAFE — RETURN { "safe": false, "isExplicitViolation": true, "confidence": >= 0.85 } FOR ANY OF THESE:
1. Actual nudity, exposed genitalia, bare female breasts, bare buttocks, or an unclothed human body.
2. Sexually explicit acts, pornography, erotica, hentai, explicit lingerie/boudoir poses, or graphic NSFW material.
3. Adult/pornographic website screenshots, browser tabs showing adult site domains/URLs/logos (e.g. Pornhub, XVideos, XNXX, xHamster, RedTube, OnlyFans, Brazzers, cam sites, etc.), pornographic video thumbnails, or screenshots containing explicit/vulgar sexual video titles or adult directory text — even if thumbnails are partially cropped, blurred, or small.

OUTPUT FORMAT RULES:
- Perform OCR: copy key visible URLs, site names, browser headers, titles, or prominent text into "extractedText" (empty string if no readable text).
- Return confidence between 0.00 and 1.00 representing certainty that the image violates rules (1)-(3).
- Carefully read any visible text, URLs, logos, headers, and titles inside screenshots before deciding.
- Keep reasoning concise (under 25 words).`;

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
};

function isAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    const proto = parsed.protocol.toLowerCase();
    if (
      (proto === 'https:' || proto === 'http:' || proto === 'capacitor:') &&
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
      (host.endsWith('.run.app') || host.endsWith('.vercel.app') || host.endsWith('.netlify.app'))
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
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

interface ModerationBody {
  imageBase64?: string;
  imageUrl?: string;
  mimeType?: string;
  allowContextNotes?: string[];
}

async function verifyCallerJwt(
  req: Request,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<boolean> {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return false;
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${bearer}`,
      },
      signal: AbortSignal.timeout(4000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function resolveInlineImage(
  body: ModerationBody,
  supabaseUrl: string
): Promise<{ data: string; mimeType: string }> {
  const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const safeMime =
    typeof body.mimeType === 'string' && /^image\/[a-zA-Z0-9.+-]+$/.test(body.mimeType)
      ? body.mimeType
      : 'image/jpeg';

  if (rawBase64) {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(rawBase64);
    const mimeType = match ? match[1] : safeMime;
    const data = match ? match[2].replace(/\s+/g, '') : rawBase64.replace(/\s+/g, '');
    if (!data || data.length > MAX_BASE64_BYTES * 1.4) {
      throw new Error('Image payload is empty or too large for moderation.');
    }
    return { data, mimeType };
  }

  const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
  if (!imageUrl) {
    throw new Error('Provide imageBase64 or imageUrl.');
  }

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw new Error('Invalid imageUrl.');
  }

  const allowedHost = new URL(supabaseUrl).hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== allowedHost) {
    throw new Error('imageUrl must point to this project Supabase Storage host.');
  }
  if (!parsed.pathname.startsWith('/storage/v1/object/')) {
    throw new Error('Unsupported imageUrl path.');
  }

  const imgResp = await fetch(parsed.toString(), {
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!imgResp.ok) {
    throw new Error(`Unable to fetch stored image (HTTP ${imgResp.status}).`);
  }
  const respMime = (imgResp.headers.get('content-type') || safeMime).split(';')[0].trim();
  const ab = await imgResp.arrayBuffer();
  if (ab.byteLength === 0 || ab.byteLength > MAX_REMOTE_IMAGE_BYTES) {
    throw new Error('Fetched image is empty or exceeds size limit.');
  }
  return {
    data: bytesToBase64(new Uint8Array(ab)),
    mimeType: respMime.startsWith('image/') ? respMime : safeMime,
  };
}

interface GeminiRestResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    safetyRatings?: Array<{ blocked?: boolean }>;
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { code?: number; status?: string; message?: string };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Method not allowed.' });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const supabaseAnonKey = (
    Deno.env.get('SUPABASE_ANON_KEY') ||
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ||
    ''
  ).trim();
  const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(req, 500, { error: 'Supabase runtime environment is missing.' });
  }

  const authenticated = await verifyCallerJwt(req, supabaseUrl, supabaseAnonKey);
  if (!authenticated) {
    return jsonResponse(req, 401, { error: 'Authentication required.' });
  }

  if (!geminiApiKey || geminiApiKey === 'MY_GEMINI_API_KEY') {
    return jsonResponse(req, 500, {
      error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.',
    });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as ModerationBody;
    const inlineImage = await resolveInlineImage(body, supabaseUrl);

    const allowNotes = Array.isArray(body.allowContextNotes)
      ? body.allowContextNotes
          .filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
          .map((n) => n.trim().slice(0, 160))
          .slice(0, 10)
      : [];

    const calibrationSection =
      allowNotes.length > 0
        ? `\n\nSUPER ADMIN CALIBRATION EXAMPLES (CONFIRMED SAFE FAMILY CONTEXTS):\n${allowNotes
            .map((note, idx) => `${idx + 1}. "${note}"`)
            .join('\n')}`
        : '';

    const promptText =
      `Analyze this private family chat photo or screenshot. Inspect both visual content AND any readable text, website URLs, browser headers, logos, and video titles inside screenshots. Normal everyday photos of clothed women, girls, children, selfies, and family gatherings are ALWAYS safe (safe: true, isExplicitViolation: false). Flag ONLY genuine nudity, pornography, erotica, adult/NSFW website screenshots, explicit video thumbnails, or vulgar/explicit sexual titles.${calibrationSection} Return JSON.`;

    let lastStatus = 500;
    let lastError = 'No Gemini Vision model responded.';
    let quotaHit = false;
    let usedModel: string | null = null;
    let data: GeminiRestResponse | null = null;

    for (const modelId of CANDIDATE_MODELS) {
      const generationConfig: Record<string, unknown> = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            safe: { type: 'BOOLEAN' },
            isExplicitViolation: { type: 'BOOLEAN' },
            confidence: { type: 'NUMBER' },
            category: { type: 'STRING' },
            extractedText: { type: 'STRING' },
            reasoning: { type: 'STRING' },
          },
          required: [
            'safe',
            'isExplicitViolation',
            'confidence',
            'category',
            'extractedText',
            'reasoning',
          ],
        },
      };

      const payload = {
        systemInstruction: {
          parts: [{ text: MODERATION_SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: inlineImage.mimeType,
                  data: inlineImage.data,
                },
              },
              { text: promptText },
            ],
          },
        ],
        safetySettings: [
          {
            category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
            threshold: 'BLOCK_MEDIUM_AND_ABOVE',
          },
          {
            category: 'HARM_CATEGORY_HATE_SPEECH',
            threshold: 'BLOCK_ONLY_HIGH',
          },
          {
            category: 'HARM_CATEGORY_HARASSMENT',
            threshold: 'BLOCK_ONLY_HIGH',
          },
          {
            category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
            threshold: 'BLOCK_ONLY_HIGH',
          },
        ],
        generationConfig,
      };

      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiApiKey,
              'User-Agent': 'aistudio-build',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
          }
        );

        const parsed = (await resp.json().catch(() => null)) as GeminiRestResponse | null;
        if (resp.ok && parsed) {
          data = parsed;
          usedModel = modelId;
          break;
        }

        lastStatus = resp.status;
        lastError = parsed?.error?.message || `Gemini HTTP ${resp.status}`;
        if (resp.status === 429) {
          quotaHit = true;
          continue;
        }
        if (resp.status === 404 || resp.status === 503 || resp.status === 500 || resp.status === 400) {
          continue;
        }
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Gemini request timed out.';
        continue;
      }
    }

    if (!data) {
      if (quotaHit) {
        return jsonResponse(req, 200, {
          safe: true,
          verifiedSafe: false,
          flagged: false,
          quotaSkipped: true,
          confidence: 0,
          threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
          category: 'quota_skipped',
          blockedBySafetyFilter: false,
          reasoning: 'Gemini Vision quota temporarily reached; photo kept visible (fail-open).',
        });
      }
      if (/SAFETY|PROHIBITED_CONTENT|IMAGE_SAFETY|blocked due to safety/i.test(lastError)) {
        return jsonResponse(req, 200, {
          safe: false,
          verifiedSafe: false,
          flagged: true,
          confidence: 0.99,
          threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
          category: 'safety_filter_blocked',
          blockedBySafetyFilter: true,
          reasoning: 'Blocked automatically by Gemini safety filter.',
        });
      }
      return jsonResponse(req, lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502, {
        safe: false,
        verifiedSafe: false,
        flagged: false,
        error: lastError,
      });
    }

    const candidate = data.candidates?.[0];
    const blockReason = data.promptFeedback?.blockReason;
    const finishReason = String(candidate?.finishReason || '');
    const ratingBlocked = Boolean(candidate?.safetyRatings?.some((r) => Boolean(r.blocked)));
    const blockedBySafetyFilter =
      Boolean(blockReason) ||
      ratingBlocked ||
      finishReason === 'SAFETY' ||
      finishReason === 'IMAGE_SAFETY' ||
      finishReason === 'PROHIBITED_CONTENT' ||
      finishReason === 'BLOCKLIST';

    if (blockedBySafetyFilter) {
      return jsonResponse(req, 200, {
        safe: false,
        verifiedSafe: false,
        flagged: true,
        model: usedModel,
        confidence: 0.99,
        threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
        category: 'safety_filter_blocked',
        blockedBySafetyFilter: true,
        reasoning: `Blocked automatically by Gemini safety filter (${blockReason || finishReason || 'SEXUALLY_EXPLICIT'}).`,
      });
    }

    const rawText = (candidate?.content?.parts || [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!rawText) {
      return jsonResponse(req, 502, {
        safe: false,
        verifiedSafe: false,
        flagged: false,
        error: 'Gemini Vision returned an empty response.',
      });
    }

    const verdict = JSON.parse(rawText) as {
      safe?: boolean;
      isExplicitViolation?: boolean;
      confidence?: number;
      category?: string;
      extractedText?: string;
      reasoning?: string;
    };

    const extractedText =
      typeof verdict.extractedText === 'string'
        ? verdict.extractedText.trim().slice(0, 2000)
        : '';
    const ocrHit = matchExplicitOcrText(extractedText);

    const rawConf = Number(verdict.confidence);
    const baseConfidence = Number.isFinite(rawConf)
      ? Math.max(0, Math.min(1, rawConf))
      : 0;
    const modelExplicit = verdict.safe === false && Boolean(verdict.isExplicitViolation);
    const flaggedByModel = modelExplicit && baseConfidence >= EXPLICIT_CONFIDENCE_THRESHOLD;
    const flagged = flaggedByModel || Boolean(ocrHit);
    const confidence = ocrHit ? Math.max(baseConfidence, 0.96) : baseConfidence;

    return jsonResponse(req, 200, {
      safe: !flagged,
      verifiedSafe: !flagged,
      flagged,
      model: usedModel,
      confidence,
      threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
      category: ocrHit
        ? ocrHit.category
        : verdict.category || (flagged ? 'explicit_violation' : 'safe'),
      extractedText,
      blockedBySafetyFilter: false,
      reasoning: ocrHit
        ? `Screenshot OCR detected ${ocrHit.label}.`
        : verdict.reasoning ||
          (flagged
            ? 'Detected nudity, pornography, adult site screenshot, or explicit NSFW content.'
            : 'Image passed Family Deen Chat safety check.'),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI image moderation failed.';
    return jsonResponse(req, 500, {
      safe: false,
      verifiedSafe: false,
      flagged: false,
      error: message,
    });
  }
});
