import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXPLICIT_CONFIDENCE_THRESHOLD = 0.85;
// Gemini API enforces a minimum server-side RPC deadline of 10s (10_000 ms).
const PER_MODEL_MODERATION_TIMEOUT_MS = 12_000;

const MODERATION_FEEDBACK_FILE = path.join(
  __dirname,
  '.moderation-feedback.json'
);

interface ServerModerationFeedbackStore {
  feedbackNotes: string[];
  safeMessageIds: string[];
}

function readServerModerationFeedback(): ServerModerationFeedbackStore {
  try {
    if (!fs.existsSync(MODERATION_FEEDBACK_FILE)) {
      return { feedbackNotes: [], safeMessageIds: [] };
    }
    const raw = fs.readFileSync(MODERATION_FEEDBACK_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerModerationFeedbackStore>;
    return {
      feedbackNotes: Array.isArray(parsed.feedbackNotes)
        ? parsed.feedbackNotes.filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
        : [],
      safeMessageIds: Array.isArray(parsed.safeMessageIds)
        ? parsed.safeMessageIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
        : [],
    };
  } catch {
    return { feedbackNotes: [], safeMessageIds: [] };
  }
}

function appendServerModerationFeedback(entry: {
  note?: string;
  messageId?: string;
}): ServerModerationFeedbackStore {
  const current = readServerModerationFeedback();
  const cleanNote =
    typeof entry.note === 'string' ? entry.note.trim().slice(0, 240) : '';
  const cleanMessageId =
    typeof entry.messageId === 'string' ? entry.messageId.trim().slice(0, 80) : '';

  const nextNotes = cleanNote
    ? [cleanNote, ...current.feedbackNotes.filter((n) => n !== cleanNote)].slice(0, 25)
    : current.feedbackNotes;
  const nextIds = cleanMessageId
    ? Array.from(new Set([cleanMessageId, ...current.safeMessageIds])).slice(0, 300)
    : current.safeMessageIds;

  const updated: ServerModerationFeedbackStore = {
    feedbackNotes: nextNotes,
    safeMessageIds: nextIds,
  };
  try {
    fs.writeFileSync(MODERATION_FEEDBACK_FILE, JSON.stringify(updated, null, 2));
  } catch {
    // Non-fatal in read-only filesystems; still returns normalized feedback list
  }
  return updated;
}

const MODERATION_SYSTEM_INSTRUCTION = `You are the Family Deen Chat AI Vision Safety Classifier for a private Muslim family messaging app.

YOUR GOAL IS HIGH ACCURACY: PROTECT FAMILY CHATS FROM EXPLICIT/ADULT MEDIA & SCREENSHOTS WHILE NEVER FALSELY FLAGGING NORMAL EVERYDAY FAMILY PHOTOS.

STRICT SAFE-LIST — ALWAYS RETURN { "safe": true, "isExplicitViolation": false, "confidence": <= 0.25 }:
- Everyday clothed women, mothers, sisters, daughters, and girls in normal everyday clothing (hijab, abaya, niqab, salwar kameez, saree, kurti, modest dress, jeans/top, casual home wear, festive/Eid/wedding attire).
- Normal faces, selfies, group portraits, family gatherings, smiling people, hands, arms, weddings, graduations, children, babies, outdoors, home interiors, food, nature, pets, receipts, documents, Islamic calligraphy, normal app screenshots, and normal medical photos (x-rays, bandages, lab reports).
- Never treat visible faces, hair, neck, hands, forearms, or normal modest/casual clothing as nudity or NSFW. When in doubt between a normal clothed family photo and an explicit image, classify it as safe: true.

ONLY FLAG AS UNSAFE — RETURN { "safe": false, "isExplicitViolation": true, "confidence": >= 0.85 } FOR GENUINELY EXPLICIT CONTENT:
1. Actual nudity, exposed genitalia, bare female breasts, bare buttocks, or an unclothed human body.
2. Sexually explicit acts, pornography, erotica, hentai, explicit lingerie/boudoir poses, or graphic NSFW material.
3. Adult/pornographic website screenshots, browser tabs showing adult site domains/URLs/logos (e.g. Pornhub, XVideos, XNXX, xHamster, RedTube, OnlyFans, Brazzers, cam sites), pornographic video thumbnails, or screenshots containing explicit/vulgar sexual video titles or adult directory text — even if thumbnails are partially cropped, blurred, or small.

OUTPUT FORMAT RULES:
- Perform OCR: copy key visible URLs, site names, browser headers, titles, or prominent text into "extractedText" (empty string if no readable text).
- Carefully read any visible text, URLs, logos, browser headers, and titles inside screenshots before deciding.
- Return confidence between 0.00 and 1.00 representing certainty that the image violates rules (1)-(3).
- Keep reasoning concise (under 25 words).`;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      timeout: PER_MODEL_MODERATION_TIMEOUT_MS,
      retryOptions: {
        attempts: 1,
      },
    },
  });
}

interface ModerationRequestBody {
  imageBase64?: string;
  imageUrl?: string;
  mimeType?: string;
  allowContextNotes?: string[];
}

interface GeminiModerationPayload {
  safe?: boolean;
  isExplicitViolation?: boolean;
  confidence?: number;
  category?: string;
  extractedText?: string;
  reasoning?: string;
}

const SERVER_OCR_EXPLICIT_PATTERNS: Array<{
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

function matchServerExplicitOcrText(
  text: string
): { category: string; label: string } | null {
  if (!text || text.length < 3) return null;
  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '').slice(0, 8000);
  for (const rule of SERVER_OCR_EXPLICIT_PATTERNS) {
    if (rule.pattern.test(cleaned)) {
      return { category: rule.category, label: rule.label };
    }
  }
  return null;
}

async function resolveImageInlineData(
  body: ModerationRequestBody
): Promise<{ data: string; mimeType: string }> {
  const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const requestedMime =
    typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
      ? body.mimeType
      : 'image/jpeg';

  if (rawBase64) {
    const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(
      rawBase64
    );
    if (dataUrlMatch) {
      return {
        mimeType: dataUrlMatch[1],
        data: dataUrlMatch[2],
      };
    }
    return {
      mimeType: requestedMime,
      data: rawBase64,
    };
  }

  const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
  if (imageUrl) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      throw new Error('Invalid imageUrl.');
    }
    const supabaseHost = (() => {
      try {
        return new URL(SUPABASE_URL).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    const hostname = parsedUrl.hostname.toLowerCase();
    const isPrivateOrLoopback =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname === '::1' ||
      hostname === '[::1]' ||
      hostname === '169.254.169.254' ||
      /^127\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^169\.254\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname);
    const isAllowedHost = supabaseHost
      ? hostname === supabaseHost
      : hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.in');

    if (
      parsedUrl.protocol !== 'https:' ||
      isPrivateOrLoopback ||
      !isAllowedHost ||
      !parsedUrl.pathname.startsWith('/storage/v1/object/')
    ) {
      throw new Error('Unsupported or disallowed imageUrl host.');
    }

    const imgResp = await fetch(parsedUrl.toString(), {
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (!imgResp.ok) {
      throw new Error(`Unable to fetch image for safety check (${imgResp.status}).`);
    }
    const contentType = imgResp.headers.get('content-type') || requestedMime;
    const mimeType = contentType.split(';')[0].trim().startsWith('image/')
      ? contentType.split(';')[0].trim()
      : requestedMime;
    const arrayBuf = await imgResp.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 5 * 1024 * 1024) {
      throw new Error('Image is empty or exceeds the 5 MB moderation limit.');
    }
    return {
      mimeType,
      data: Buffer.from(arrayBuf).toString('base64'),
    };
  }

  throw new Error('Missing imageBase64 or valid imageUrl.');
}

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL?.trim() ||
  'https://phwjkqscarbeykadtsyj.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  'sb_publishable_ndJG4bbRjTgu4uYt4zWINA_F-y4BTZE';

function cleanEnvValue(val: string | undefined): string {
  if (!val) return '';
  return val
    .replace(/[\r\n\t]+/g, '')
    .replace(/\\r|\\n/g, '')
    .trim()
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .trim();
}

function cleanJsonEnvValue(val: string | undefined): string {
  if (!val) return '';
  let trimmed = val.trim();
  while (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    // Only unwrap outer quotes if the string itself is NOT already a valid JSON string literal
    if (trimmed.startsWith('"')) {
      try {
        const maybeParsed = JSON.parse(trimmed);
        if (typeof maybeParsed === 'string') {
          trimmed = maybeParsed.trim();
          continue;
        }
      } catch {
        // Fall through to strip accidental mismatched outer quotes
      }
    }
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getFirebaseClientConfig() {
  return {
    apiKey: cleanEnvValue(process.env.VITE_FIREBASE_API_KEY),
    authDomain: cleanEnvValue(process.env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: cleanEnvValue(process.env.VITE_FIREBASE_PROJECT_ID),
    storageBucket: cleanEnvValue(process.env.VITE_FIREBASE_STORAGE_BUCKET),
    messagingSenderId: cleanEnvValue(
      process.env.VITE_FIREBASE_MESSAGING_SENDER_ID
    ),
    appId: cleanEnvValue(process.env.VITE_FIREBASE_APP_ID),
    vapidKey: cleanEnvValue(process.env.VITE_FIREBASE_VAPID_KEY),
  };
}

function getFirebaseAdminMessaging() {
  const rawCandidate =
    cleanJsonEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
    cleanJsonEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT);
  if (!rawCandidate) {
    console.warn(
      '[push] Firebase Admin not configured: missing FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_SERVICE_ACCOUNT.'
    );
    return null;
  }

  try {
    let rawJson = rawCandidate;
    if (!rawJson.startsWith('{') && !rawJson.startsWith('"')) {
      try {
        const decoded = Buffer.from(rawJson, 'base64').toString('utf8').trim();
        if (decoded.startsWith('{')) {
          rawJson = decoded;
        }
      } catch {
        // Keep rawJson if not base64
      }
    }

    let parsedUnknown: unknown = JSON.parse(rawJson);
    if (typeof parsedUnknown === 'string') {
      parsedUnknown = JSON.parse(cleanJsonEnvValue(parsedUnknown));
    }
    const parsed = parsedUnknown as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      console.error(
        '[push] Invalid Firebase service account JSON: missing project_id, client_email, or private_key.'
      );
      return null;
    }
    const app =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: cert({
              projectId: parsed.project_id.trim(),
              clientEmail: parsed.client_email.trim(),
              privateKey: parsed.private_key.replace(/\\n/g, '\n'),
            }),
          });
    return getMessaging(app);
  } catch (err) {
    console.error('[push] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:', err);
    return null;
  }
}

const CALL_PUSH_DEDUP_TTL_MS = 90_000;
const sentCallPushIds = new Map<string, number>();
const EPHEMERAL_CALL_SIGNAL_SECRET = crypto.randomBytes(32).toString('hex');

function getCallSignalHmacSecret(): Buffer {
  const rawSecret =
    cleanJsonEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
    cleanJsonEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT) ||
    cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    EPHEMERAL_CALL_SIGNAL_SECRET;
  return crypto.createHash('sha256').update(rawSecret, 'utf8').digest();
}

function signCallRejectToken(payload: {
  callId: string;
  senderId: string;
  receiverId: string;
  exp: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getCallSignalHmacSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyCallRejectToken(
  token: string,
  expected: { callId: string; senderId: string; receiverId: string }
): boolean {
  if (!token || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getCallSignalHmacSecret())
    .update(encoded)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as {
      callId?: string;
      senderId?: string;
      receiverId?: string;
      exp?: number;
    };
    if (
      !parsed ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return false;
    }
    return (
      parsed.callId === expected.callId &&
      parsed.senderId === expected.senderId &&
      parsed.receiverId === expected.receiverId
    );
  } catch {
    return false;
  }
}

interface SendPushRequestBody {
  receiverId?: string;
  senderId?: string;
  senderName?: string;
  senderAvatar?: string | null;
  title?: string;
  body?: string;
  eventType?:
    | 'message'
    | 'chat_request'
    | 'call'
    | 'call_cancel'
    | 'sos_emergency'
    | 'safe_checkin';
  url?: string;
  alertId?: string;
  callId?: string;
  callType?: 'video' | 'voice';
  messageId?: string;
  urgentAlarm?: boolean;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Allow authenticated cross-origin API requests from Capacitor Android/iOS WebViews
  // and configured app hosts without using wildcard Access-Control-Allow-Origin.
  const isTrustedApiOrigin = (origin: string | undefined, reqHost: string | undefined): boolean => {
    if (!origin) return false;
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      const proto = parsed.protocol.toLowerCase();
      if (
        (proto === 'https:' || proto === 'http:' || proto === 'capacitor:') &&
        (host === 'localhost' || host === '127.0.0.1')
      ) {
        return true;
      }
      if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) {
        return true;
      }
      const configuredAppUrl = cleanEnvValue(process.env.APP_URL);
      if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
        try {
          if (new URL(configuredAppUrl).origin === parsed.origin) {
            return true;
          }
        } catch {
          // ignore malformed APP_URL
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  app.use('/api', (req: Request, res: Response, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const reqHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : undefined) || req.headers.host;

    if (origin && isTrustedApiOrigin(origin, reqHost)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.status(403).end();
      return;
    }
    next();
  });

  // Serve Firebase Web client config dynamically to both window (index.html) and public/firebase-messaging-sw.js
  app.get('/firebase-config.js', (_req: Request, res: Response) => {
    const config = getFirebaseClientConfig();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(`self.__FIREBASE_CONFIG__ = ${JSON.stringify(config)};`);
  });

  app.get('/api/firebase-config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      ...getFirebaseClientConfig(),
      adminConfigured: Boolean(getFirebaseAdminMessaging()),
    });
  });

  const verifyCallerSession = async (req: Request): Promise<boolean> => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (!bearerToken) return false;
    try {
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });
      return userResp.ok;
    } catch {
      return false;
    }
  };

  // Free, CORS-safe translation proxy for chat messages (defaults to Hindi: tl=hi)
  app.get('/api/translate', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawText = typeof req.query.text === 'string' ? req.query.text.trim() : '';
    const rawTargetLang =
      typeof req.query.tl === 'string' ? req.query.tl.trim() : 'hi';
    const targetLang = /^[a-zA-Z-]{2,10}$/.test(rawTargetLang)
      ? rawTargetLang
      : 'hi';

    if (!rawText) {
      res.status(400).json({ error: 'Missing text parameter.' });
      return;
    }

    const textToTranslate = rawText.slice(0, 4500);
    const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(textToTranslate)}`;

    try {
      const gtResp = await fetch(endpoint, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json,text/plain,*/*',
        },
        signal: AbortSignal.timeout(7000),
      });

      if (!gtResp.ok) {
        res.status(502).json({
          error: `Translation service returned ${gtResp.status}.`,
        });
        return;
      }

      const payload = (await gtResp.json()) as unknown[];
      const segments = Array.isArray(payload?.[0])
        ? (payload[0] as unknown[])
        : [];
      const translatedText = segments
        .map((seg) =>
          Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''
        )
        .join('')
        .trim();

      if (!translatedText) {
        res.status(502).json({ error: 'Empty translation returned.' });
        return;
      }

      const detectedLang =
        typeof payload?.[2] === 'string' ? payload[2] : 'auto';
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.json({
        translatedText,
        detectedLang,
        targetLang,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Translation request failed.';
      res.status(502).json({ error: msg });
    }
  });

  const translateViaMyMemory = async (rawText: string): Promise<string> => {
    const cleaned = rawText.replace(/\s+/g, ' ').trim().slice(0, 1800);
    if (!cleaned) return '';
    const pieces: string[] = [];
    let rem = cleaned;
    while (rem.length > 0) {
      if (rem.length <= 450) {
        pieces.push(rem);
        break;
      }
      const slice = rem.slice(0, 450);
      let split = Math.max(
        slice.lastIndexOf('.'),
        slice.lastIndexOf('?'),
        slice.lastIndexOf('!'),
        slice.lastIndexOf(',')
      );
      if (split < 80) split = slice.lastIndexOf(' ');
      if (split <= 0) split = 450;
      else split += 1;
      pieces.push(rem.slice(0, split).trim());
      rem = rem.slice(split).trim();
    }

    const out: string[] = [];
    for (const part of pieces) {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(part)}&langpair=en|hi`;
      const resp = await fetch(mmUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) {
        throw new Error(`MyMemory returned ${resp.status}`);
      }
      const payload = (await resp.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      const translated = payload?.responseData?.translatedText?.trim() || '';
      if (!translated || payload?.responseStatus === 429) {
        throw new Error('MyMemory empty or rate-limited');
      }
      out.push(translated);
    }
    return out.join(' ').trim();
  };

  const translateEnglishTextToHindi = async (
    rawText: string
  ): Promise<string> => {
    const cleaned = rawText.replace(/\s+/g, ' ').trim().slice(0, 2400);
    if (!cleaned) return '';
    try {
      const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=hi&dt=t&q=${encodeURIComponent(cleaned)}`;
      const gtResp = await fetch(endpoint, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json,text/plain,*/*',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (gtResp.ok) {
        const payload = (await gtResp.json()) as unknown[];
        const segments = Array.isArray(payload?.[0])
          ? (payload[0] as unknown[])
          : [];
        const translatedText = segments
          .map((seg) =>
            Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''
          )
          .join('')
          .trim();
        if (translatedText) return translatedText;
      }
    } catch {
      // Fall through to MyMemory
    }
    return translateViaMyMemory(cleaned);
  };

  const HADITH_PREFERRED_TRANSLATE_MODELS = [
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
  ];

  const isValidDevanagariTranslation = (text: unknown): text is string => {
    if (typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (!trimmed) return false;
    const devanagariCount = (trimmed.match(/[\u0900-\u097F]/g) || []).length;
    const latinCount = (trimmed.match(/[A-Za-z]/g) || []).length;
    return devanagariCount > 0 && devanagariCount >= latinCount;
  };

  const callGeminiTranslateSubBatch = async (
    ai: GoogleGenAI,
    texts: string[]
  ): Promise<{ translations: string[] | null; quotaExhaustedAll: boolean }> => {
    let discovered: string[] = [];
    try {
      discovered = await resolveAvailableFlashModerationModels(ai);
    } catch {
      discovered = [];
    }
    const candidates = filterHealthyCandidateModels(
      Array.from(new Set([...discovered, ...HADITH_PREFERRED_TRANSLATE_MODELS]))
    ).slice(0, 4);

    if (candidates.length === 0) {
      return { translations: null, quotaExhaustedAll: true };
    }

    let sawQuotaOrTimeout = false;

    for (const model of candidates) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Translate each English Hadith text below into clear, respectful, pure Hindi (Devanagari script ONLY).
Rules:
1. Preserve narrator attribution and Islamic honorifics respectfully in Hindi Devanagari (e.g., "रज़ियल्लाहु अन्हु", "रज़ियल्लाहु अन्हा", "सल्लल्लाहु अलैहि वसल्लम", "हज़रत अबू हुरैरा (रज़ि.) से रिवायत है:").
2. Use natural, easy-to-read Indian Islamic Hindi vocabulary (अल्लाह, नबी, रसूलुल्लाह, नमाज़, ज़कात, रोज़ा, हज, वुज़ू, ईमान, अमल, नीयत).
3. Write 100% in Hindi Devanagari script only — do NOT use English sentences, Bengali letters, or Arabic/Urdu script inside the translation.
4. Return ONLY a JSON object with a "translations" array of EXACTLY ${texts.length} Hindi strings matching the input order.

Input array:
${JSON.stringify(texts)}`,
                },
              ],
            },
          ],
          config: {
            ...(model.startsWith('gemini-4-') ? {} : { temperature: 0.1 }),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translations: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['translations'],
            },
          },
        });

        const rawJson = response.text?.trim() || '';
        const parsed = JSON.parse(rawJson) as { translations?: unknown[] };
        const translatedList = Array.isArray(parsed?.translations)
          ? parsed.translations
          : null;
        if (
          translatedList &&
          translatedList.length === texts.length &&
          translatedList.every(isValidDevanagariTranslation)
        ) {
          return {
            translations: translatedList.map((t) => String(t).trim()),
            quotaExhaustedAll: false,
          };
        }
      } catch (err) {
        if (isModelNotFoundError(err)) {
          permanentlyUnavailableModels.add(model.toLowerCase());
          continue;
        }
        if (isQuotaExhaustedError(err)) {
          quotaCooldownUntilByModel.set(
            model,
            Date.now() + parseRetryDelayMs(err)
          );
          sawQuotaOrTimeout = true;
          continue;
        }
        if (isModelTimeoutError(err)) {
          sawQuotaOrTimeout = true;
          continue;
        }
      }
    }

    const remainingHealthy = filterHealthyCandidateModels(candidates);
    return {
      translations: null,
      quotaExhaustedAll: sawQuotaOrTimeout && remainingHealthy.length === 0,
    };
  };

  const translateHadithBatchViaGemini = async (
    batch: string[]
  ): Promise<string[] | null> => {
    const apiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 28000,
        retryOptions: { attempts: 1 },
      },
    });

    const nonEmptyIndices: number[] = [];
    const nonEmptyTexts: string[] = [];
    batch.forEach((txt, idx) => {
      if (txt.trim()) {
        nonEmptyIndices.push(idx);
        nonEmptyTexts.push(txt.slice(0, 1800));
      }
    });
    if (nonEmptyTexts.length === 0) return batch.map(() => '');

    const directResult = await callGeminiTranslateSubBatch(ai, nonEmptyTexts);
    if (directResult.translations) {
      const out = new Array<string>(batch.length).fill('');
      nonEmptyIndices.forEach((origIdx, pos) => {
        out[origIdx] = directResult.translations![pos];
      });
      return out;
    }

    // Only sub-batch if models are NOT in 429 cooldown and payload was large
    if (!directResult.quotaExhaustedAll && nonEmptyTexts.length > 8) {
      const merged: string[] = [];
      for (let i = 0; i < nonEmptyTexts.length; i += 8) {
        const sub = nonEmptyTexts.slice(i, i + 8);
        const subRes = await callGeminiTranslateSubBatch(ai, sub);
        if (!subRes.translations) {
          return null;
        }
        merged.push(...subRes.translations);
      }
      const out = new Array<string>(batch.length).fill('');
      nonEmptyIndices.forEach((origIdx, pos) => {
        out[origIdx] = merged[pos];
      });
      return out;
    }

    return null;
  };

  // Batch English -> Hindi Devanagari translator for Al-Hadith chapters (cached in client IndexedDB)
  app.post('/api/hadith-translate-hi', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawTexts = Array.isArray(req.body?.texts)
      ? (req.body.texts as unknown[])
      : [];
    if (rawTexts.length === 0) {
      res.status(400).json({ error: 'Missing texts array.' });
      return;
    }

    const batch = rawTexts
      .slice(0, 25)
      .map((item) => (typeof item === 'string' ? item.trim() : ''));

    try {
      const geminiResult = await translateHadithBatchViaGemini(batch);
      if (geminiResult) {
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.json({ translations: geminiResult });
        return;
      }

      const results: string[] = new Array(batch.length).fill('');
      let cursor = 0;
      const concurrency = 4;

      const worker = async () => {
        while (cursor < batch.length) {
          const idx = cursor++;
          const source = batch[idx];
          if (!source) {
            results[idx] = '';
            continue;
          }
          try {
            const translated = await translateEnglishTextToHindi(source);
            results[idx] = translated || source;
          } catch {
            results[idx] = source;
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(concurrency, Math.max(1, batch.length)) },
          () => worker()
        )
      );
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.json({ translations: results });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Hadith translation batch failed.';
      res.status(502).json({ error: msg });
    }
  });

  const synthesizeChunkedTtsMp3 = async (
    rawText: string,
    lang: 'hi' | 'ar'
  ): Promise<Buffer> => {
    const cleaned = rawText.replace(/\s+/g, ' ').slice(0, 1800);
    const chunks: string[] = [];
    let remaining = cleaned;
    const maxChunkLen = lang === 'ar' ? 140 : 160;

    while (remaining.length > 0) {
      if (remaining.length <= maxChunkLen) {
        chunks.push(remaining);
        break;
      }
      const slice = remaining.slice(0, maxChunkLen);
      let splitIdx = Math.max(
        slice.lastIndexOf('।'),
        slice.lastIndexOf('۔'),
        slice.lastIndexOf('.'),
        slice.lastIndexOf('?'),
        slice.lastIndexOf('!'),
        slice.lastIndexOf('،'),
        slice.lastIndexOf(','),
        slice.lastIndexOf(';')
      );
      if (splitIdx < 40) {
        splitIdx = slice.lastIndexOf(' ');
      }
      if (splitIdx <= 0) {
        splitIdx = maxChunkLen;
      } else {
        splitIdx += 1;
      }
      chunks.push(remaining.slice(0, splitIdx).trim());
      remaining = remaining.slice(splitIdx).trim();
    }

    const audioBuffers: Buffer[] = [];
    for (const chunk of chunks) {
      if (!chunk) continue;
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      const ttsResp = await fetch(ttsUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'audio/mpeg,audio/*,*/*',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!ttsResp.ok) {
        throw new Error(`TTS provider (${lang}) returned ${ttsResp.status}.`);
      }
      const arrBuf = await ttsResp.arrayBuffer();
      if (arrBuf.byteLength > 0) {
        audioBuffers.push(Buffer.from(arrBuf));
      }
    }

    if (audioBuffers.length === 0) {
      throw new Error('Empty TTS audio generated.');
    }

    return Buffer.concat(audioBuffers);
  };

  // Stateless, CORS-safe Hindi audio TTS proxy for Quran translation playback & offline IndexedDB caching
  app.get('/api/quran-hindi-tts', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawText =
      typeof req.query.text === 'string' ? req.query.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Missing text parameter.' });
      return;
    }

    try {
      const combined = await synthesizeChunkedTtsMp3(rawText, 'hi');
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(combined.length));
      res.setHeader('Cache-Control', 'private, max-age=604800');
      res.send(combined);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Hindi audio synthesis failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Stateless, CORS-safe Arabic & Hindi TTS proxy for Al-Hadith playback & offline IndexedDB caching
  app.get('/api/hadith-tts', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawText =
      typeof req.query.text === 'string' ? req.query.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Missing text parameter.' });
      return;
    }
    const rawLang =
      typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : 'hi';
    const lang: 'ar' | 'hi' = rawLang === 'ar' ? 'ar' : 'hi';

    try {
      const combined = await synthesizeChunkedTtsMp3(rawText, lang);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(combined.length));
      res.setHeader('Cache-Control', 'private, max-age=604800');
      res.send(combined);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Hadith audio synthesis failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Zero-Storage Family-Safe GIF Search Proxy (Tenor contentfilter=high / GIPHY rating=g)
  const ALLOWED_GIF_PROXY_HOSTS = new Set([
    'media.tenor.com',
    'c.tenor.com',
    'media.giphy.com',
    'media0.giphy.com',
    'media1.giphy.com',
    'media2.giphy.com',
    'media3.giphy.com',
    'media4.giphy.com',
    'i.giphy.com',
  ]);

  const UNSAFE_GIF_QUERY_REGEX =
    /\b(porn|xxx|nude|nudes|naked|nsfw|sex|sexy|bikini|lingerie|kiss|kissing|makeout|alcohol|beer|wine|vodka|drunk|weed|marijuana|drug|drugs|blood|gore|kill|murder|weapon|gun|gamble|casino|onlyfans|twerk|strip|hentai|adult)\b/i;

  const isVerifiedGifProxyUrl = (rawUrl: unknown): rawUrl is string => {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 512) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        return false;
      }
      const host = parsed.hostname.toLowerCase();
      if (!ALLOWED_GIF_PROXY_HOSTS.has(host)) return false;
      const lowerPath = parsed.pathname.toLowerCase();
      return lowerPath.endsWith('.gif') || lowerPath.endsWith('.webp');
    } catch {
      return false;
    }
  };

  app.get('/api/gifs', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearerToken) {
      res.status(401).json({ error: 'Missing Supabase session token.' });
      return;
    }

    try {
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!userResp.ok) {
        res.status(401).json({ error: 'Invalid Supabase session token.' });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Unable to verify session for GIF search.' });
      return;
    }

    const tenorKey = cleanEnvValue(process.env.TENOR_API_KEY);
    const giphyKey = cleanEnvValue(process.env.GIPHY_API_KEY);

    if (!tenorKey && !giphyKey) {
      res.json({
        configured: false,
        provider: null,
        results: [],
        nextPos: null,
      });
      return;
    }

    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cleanQuery = rawQuery.replace(/\s+/g, ' ').slice(0, 80);
    if (cleanQuery && UNSAFE_GIF_QUERY_REGEX.test(cleanQuery)) {
      res.json({
        configured: true,
        provider: tenorKey ? 'tenor' : 'giphy',
        results: [],
        nextPos: null,
        blockedReason: 'Please use family-safe keywords only.',
      });
      return;
    }

    const rawPos = typeof req.query.pos === 'string' ? req.query.pos.trim() : '';
    const safePos = /^[a-zA-Z0-9_-]{1,64}$/.test(rawPos) ? rawPos : '';

    try {
      if (tenorKey) {
        const effectiveQuery = cleanQuery || 'islamic greeting smile';
        const tenorParams = new URLSearchParams({
          key: tenorKey,
          client_key: 'family_deen_chat',
          q: effectiveQuery,
          limit: '20',
          media_filter: 'tinygif,gif',
          contentfilter: 'high',
        });
        if (safePos) tenorParams.set('pos', safePos);

        const upstream = await fetch(
          `https://tenor.googleapis.com/v2/search?${tenorParams.toString()}`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!upstream.ok) {
          res.status(502).json({
            configured: true,
            provider: 'tenor',
            error: `GIF search service returned ${upstream.status}.`,
            results: [],
          });
          return;
        }

        const payload = (await upstream.json()) as {
          next?: string;
          results?: Array<{
            id?: string;
            content_description?: string;
            media_formats?: {
              tinygif?: { url?: string; dims?: [number, number] };
              gif?: { url?: string; dims?: [number, number]; size?: number };
            };
          }>;
        };

        const items = (payload.results || [])
          .map((item) => {
            const preview = item.media_formats?.tinygif?.url;
            const fullCandidate =
              (item.media_formats?.gif?.size || 0) <= 2_500_000
                ? item.media_formats?.gif?.url || preview
                : preview;
            if (
              !isVerifiedGifProxyUrl(preview) ||
              !isVerifiedGifProxyUrl(fullCandidate)
            ) {
              return null;
            }
            return {
              id: String(item.id || fullCandidate),
              title:
                typeof item.content_description === 'string' &&
                item.content_description.trim()
                  ? item.content_description.trim().slice(0, 80)
                  : 'Family Greeting GIF',
              previewUrl: preview,
              url: fullCandidate,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        res.setHeader('Cache-Control', 'private, max-age=180');
        res.json({
          configured: true,
          provider: 'tenor',
          results: items,
          nextPos: typeof payload.next === 'string' ? payload.next : null,
        });
        return;
      }

      const effectiveQuery = cleanQuery || 'greeting smile';
      const offsetNum = /^\d+$/.test(safePos) ? Math.min(Number(safePos), 200) : 0;
      const giphyParams = new URLSearchParams({
        api_key: giphyKey,
        q: effectiveQuery,
        limit: '20',
        offset: String(offsetNum),
        rating: 'g',
        lang: 'en',
      });

      const upstream = await fetch(
        `https://api.giphy.com/v1/gifs/search?${giphyParams.toString()}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (!upstream.ok) {
        res.status(502).json({
          configured: true,
          provider: 'giphy',
          error: `GIF search service returned ${upstream.status}.`,
          results: [],
        });
        return;
      }

      const payload = (await upstream.json()) as {
        data?: Array<{
          id?: string;
          title?: string;
          images?: {
            fixed_width_small?: { url?: string };
            fixed_width?: { url?: string };
            fixed_height?: { url?: string };
          };
        }>;
      };

      const items = (payload.data || [])
        .map((item) => {
          const preview =
            item.images?.fixed_width_small?.url || item.images?.fixed_width?.url;
          const fullCandidate =
            item.images?.fixed_width?.url || item.images?.fixed_height?.url || preview;
          if (
            !isVerifiedGifProxyUrl(preview) ||
            !isVerifiedGifProxyUrl(fullCandidate)
          ) {
            return null;
          }
          return {
            id: String(item.id || fullCandidate),
            title:
              typeof item.title === 'string' && item.title.trim()
                ? item.title.trim().slice(0, 80)
                : 'Family Greeting GIF',
            previewUrl: preview,
            url: fullCandidate,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.setHeader('Cache-Control', 'private, max-age=180');
      res.json({
        configured: true,
        provider: 'giphy',
        results: items,
        nextPos: items.length >= 20 ? String(offsetNum + 20) : null,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to fetch family-safe GIFs.';
      res.status(502).json({
        configured: true,
        provider: tenorKey ? 'tenor' : 'giphy',
        error: msg,
        results: [],
      });
    }
  });

  // Firebase Cloud Messaging (FCM) Push Notification Dispatch Endpoint
  app.post('/api/send-push', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearerToken) {
      res.status(401).json({ error: 'Missing Supabase session token.' });
      return;
    }

    const adminMessaging = getFirebaseAdminMessaging();
    if (!adminMessaging) {
      res.json({
        sent: false,
        configured: false,
        reason:
          'Firebase Admin secret (FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT) is not configured yet or invalid JSON.',
      });
      return;
    }

    try {
      const body = (req.body || {}) as SendPushRequestBody;
      const receiverId = typeof body.receiverId === 'string' ? body.receiverId.trim() : '';
      if (!receiverId) {
        res.status(400).json({ error: 'Missing receiverId.' });
        return;
      }

      // 1. Verify caller identity via Supabase Auth
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!userResp.ok) {
        res.status(401).json({ error: 'Invalid Supabase session token.' });
        return;
      }
      const caller = (await userResp.json()) as { id?: string };
      const callerId = caller.id || body.senderId || '';
      if (!callerId) {
        res.status(401).json({ error: 'Unable to resolve authenticated sender.' });
        return;
      }

      // 2. Fetch recipient FCM tokens via protected Supabase RPC
      const tokensResp = await fetch(
        `${SUPABASE_URL}/rest/v1/rpc/get_recipient_push_tokens`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${bearerToken}`,
          },
          body: JSON.stringify({ p_recipient_id: receiverId }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!tokensResp.ok) {
        const errText = await tokensResp.text().catch(() => '');
        console.warn(
          '[push] get_recipient_push_tokens RPC failed:',
          tokensResp.status,
          errText
        );
        res.json({
          sent: false,
          configured: true,
          reason: errText.includes('get_recipient_push_tokens')
            ? 'Run Presence & Push Notifications SQL in Super Admin Dashboard first.'
            : 'No push tokens available for recipient.',
        });
        return;
      }

      const tokenRows = (await tokensResp.json()) as Array<{ token?: string }>;
      const tokens = Array.from(
        new Set(
          (Array.isArray(tokenRows) ? tokenRows : [])
            .map((r) => (typeof r.token === 'string' ? r.token.trim() : ''))
            .filter(Boolean)
        )
      );

      if (tokens.length === 0) {
        console.warn(
          '[push] No FCM push tokens registered for recipient:',
          receiverId
        );
        res.json({
          sent: false,
          configured: true,
          deliveredCount: 0,
          reason: 'Recipient has not enabled lock-screen push notifications yet.',
        });
        return;
      }

      const SOS_VIBRATION_PATTERN = [
        800, 200, 800, 200, 800, 400, 1200, 200, 1200, 400, 800, 200, 800,
      ];
      const CALL_VIBRATION_PATTERN = [500, 250, 500, 250, 500];

      const eventType =
        body.eventType === 'chat_request'
          ? 'chat_request'
          : body.eventType === 'call'
            ? 'call'
            : body.eventType === 'call_cancel'
              ? 'call_cancel'
              : body.eventType === 'sos_emergency'
                ? 'sos_emergency'
                : body.eventType === 'safe_checkin'
                  ? 'safe_checkin'
                  : 'message';
      const isSosEmergency = eventType === 'sos_emergency';
      const isSafeCheckIn = eventType === 'safe_checkin';
      const isIncomingCall = eventType === 'call';
      const isDataOnlyWebPush =
        eventType === 'call_cancel' ||
        eventType === 'message' ||
        isSafeCheckIn;
      const alertId =
        typeof body.alertId === 'string' ? body.alertId.trim() : '';
      const callType = body.callType === 'voice' ? 'voice' : 'video';
      const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
      const rawMessageId =
        typeof body.messageId === 'string' ? body.messageId.trim() : '';
      const messageId =
        rawMessageId && rawMessageId.length <= 128 ? rawMessageId : '';
      const urgentAlarm = body.urgentAlarm === true || isSosEmergency;

      if (isIncomingCall && callId) {
        const now = Date.now();
        for (const [id, sentAt] of sentCallPushIds.entries()) {
          if (now - sentAt > CALL_PUSH_DEDUP_TTL_MS) {
            sentCallPushIds.delete(id);
          }
        }
        const prevSentAt = sentCallPushIds.get(callId);
        if (prevSentAt && now - prevSentAt <= CALL_PUSH_DEDUP_TTL_MS) {
          res.json({
            sent: true,
            deduplicated: true,
            configured: true,
            deliveredCount: 0,
          });
          return;
        }
      }

      const rejectToken =
        isIncomingCall && callId
          ? signCallRejectToken({
              callId,
              senderId: callerId,
              receiverId,
              exp: Date.now() + CALL_PUSH_DEDUP_TTL_MS,
            })
          : '';

      const senderName =
        typeof body.senderName === 'string' && body.senderName.trim()
          ? body.senderName.trim()
          : 'Family Member';
      const rawAvatar =
        typeof body.senderAvatar === 'string' ? body.senderAvatar.trim() : '';
      const senderAvatar =
        rawAvatar &&
        (/^https?:\/\//i.test(rawAvatar) || rawAvatar.startsWith('/'))
          ? rawAvatar
          : '';
      const title =
        (typeof body.title === 'string' && body.title.trim()) ||
        (isSosEmergency
          ? `🚨 SOS Emergency: ${senderName}`
          : isIncomingCall
            ? `${callType === 'voice' ? '📞' : '📹'} Incoming ${callType === 'voice' ? 'Voice' : 'Video'} Call from ${senderName}`
            : eventType === 'call_cancel'
              ? 'Call Ended'
              : isSafeCheckIn
                ? `Fi Amanillah • Safe Check-In Alert`
                : body.senderName
                  ? `${senderName} · Family Deen Chat`
                  : 'Family Deen Chat');
      const messageBody =
        (typeof body.body === 'string' && body.body.trim()) ||
        (isSosEmergency
          ? 'Triggered an emergency SOS alert! Tap immediately to check GPS & help.'
          : isIncomingCall
            ? `Tap to answer ${senderName}.`
            : eventType === 'call_cancel'
              ? ''
              : eventType === 'chat_request'
                ? 'Sent you a private family chat request.'
                : isSafeCheckIn
                  ? 'Tap to open Fi Amanillah Safe Check-In & view live GPS.'
                  : 'Sent you a private message.');
      const requestedSafeUrl =
        typeof body.url === 'string' &&
        body.url.startsWith('/?openModal=safe-checkin')
          ? body.url
          : '/?openModal=safe-checkin&tab=family';
      const targetUrl = isSosEmergency
        ? alertId
          ? `/?sos=${encodeURIComponent(alertId)}`
          : '/?sos=active'
        : isSafeCheckIn
          ? requestedSafeUrl
          : eventType === 'chat_request'
            ? '/?tab=requests'
            : isIncomingCall
              ? `/?chat=${encodeURIComponent(callerId)}${
                  callId
                    ? `&incomingCallId=${encodeURIComponent(callId)}&callType=${encodeURIComponent(callType)}&callAction=accept`
                    : ''
                }`
              : `/?chat=${encodeURIComponent(callerId)}`;
      const notificationTag = isSosEmergency
        ? `sos-emergency-${alertId || callerId}`
        : isSafeCheckIn
          ? `safe-checkin-${alertId || callerId}`
          : isIncomingCall
            ? 'incoming-call'
            : eventType === 'call_cancel'
              ? callId
                ? `family-call-${callId}`
                : `family-call-${callerId}`
              : eventType === 'message'
                ? messageId
                  ? `fdc-msg-${messageId}`
                  : `fdc-msg-${callerId}-${Date.now()}`
                : `family-deen-${eventType}-${callerId}`;

      const reqProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
        .split(',')[0]
        .trim();
      const reqHost = req.get('host');
      const requestOrigin = reqHost ? `${reqProto}://${reqHost}` : '';
      const defaultAppIconUrl = requestOrigin
        ? `${requestOrigin}/pwa-192x192.png`
        : '/pwa-192x192.png';
      const defaultBadgeUrl = requestOrigin
        ? `${requestOrigin}/notification-badge.png`
        : '/notification-badge.png';
      const resolvedSenderAvatar =
        senderAvatar && senderAvatar.startsWith('/') && requestOrigin
          ? `${requestOrigin}${senderAvatar}`
          : senderAvatar;

      const multicast = await adminMessaging.sendEachForMulticast({
        tokens,
        data: {
          title,
          body: messageBody,
          senderId: callerId,
          receiverId,
          senderName,
          ...(resolvedSenderAvatar ? { senderAvatar: resolvedSenderAvatar } : {}),
          eventType,
          ...(isSafeCheckIn
            ? { type: 'safe_checkin' }
            : isIncomingCall
              ? { type: 'incoming_call' }
              : eventType === 'call_cancel'
                ? { type: 'call_cancel' }
                : {}),
          urgency: 'high',
          url: targetUrl,
          ...(messageId ? { messageId } : {}),
          ...(urgentAlarm ? { urgentAlarm: 'true' } : {}),
          ...(isSosEmergency && alertId ? { alertId } : {}),
          ...(isSafeCheckIn && alertId ? { alertId } : {}),
          ...(isIncomingCall || eventType === 'call_cancel'
            ? { callId, callType }
            : {}),
          ...(rejectToken ? { rejectToken } : {}),
        },
        android: {
          priority: 'high',
          ...(eventType === 'message' ? {} : { collapseKey: notificationTag }),
          ...(isIncomingCall
            ? { ttl: 120_000 }
            : eventType === 'call_cancel'
              ? { ttl: 15_000 }
              : isSosEmergency
                ? { ttl: 86_400_000 }
                : {}),
        },
        webpush: {
          headers: {
            Urgency: 'high',
            ...(isIncomingCall
              ? { TTL: '120' }
              : eventType === 'call_cancel'
                ? { TTL: '15' }
                : isSosEmergency
                  ? { TTL: '86400' }
                  : {}),
          },
          ...(isDataOnlyWebPush
            ? {}
            : {
                notification: {
                  title,
                  body: messageBody,
                  icon: resolvedSenderAvatar || defaultAppIconUrl,
                  badge: defaultBadgeUrl,
                  tag: notificationTag,
                  renotify: true,
                  silent: false,
                  ...(isSosEmergency || isIncomingCall
                    ? { requireInteraction: true }
                    : {}),
                  ...(isSosEmergency
                    ? { vibrate: SOS_VIBRATION_PATTERN }
                    : isIncomingCall
                      ? {
                          vibrate: CALL_VIBRATION_PATTERN,
                          actions: [
                            { action: 'accept_call', title: '✅ Accept' },
                            { action: 'reject_call', title: '❌ Reject' },
                          ],
                        }
                      : {}),
                },
              }),
          ...(eventType === 'call_cancel'
            ? {}
            : {
                fcmOptions: {
                  link: targetUrl,
                },
              }),
        },
      });

      if (eventType === 'call' && callId && multicast.successCount > 0) {
        sentCallPushIds.set(callId, Date.now());
      }

      const failedResponses = multicast.responses
        .map((resp, idx) =>
          resp.success
            ? null
            : {
                index: idx,
                code: resp.error?.code || 'unknown',
                message: resp.error?.message || 'Unknown FCM delivery error',
              }
        )
        .filter(
          (
            item
          ): item is { index: number; code: string; message: string } =>
            item !== null
        );

      if (failedResponses.length > 0) {
        console.error('[push] FCM multicast delivery errors:', {
          receiverId,
          successCount: multicast.successCount,
          failureCount: multicast.failureCount,
          errors: failedResponses,
        });
      }

      res.json({
        sent: multicast.successCount > 0,
        configured: true,
        deliveredCount: multicast.successCount,
        failureCount: multicast.failureCount,
        ...(failedResponses.length > 0 ? { errors: failedResponses } : {}),
      });
    } catch (err) {
      console.error('[push] /api/send-push unexpected error:', err);
      const message =
        err instanceof Error ? err.message : 'Failed to dispatch push notification.';
      res.status(500).json({ error: message });
    }
  });

  // Headless call rejection endpoint used by the background Service Worker when no tab is awake
  app.post('/api/call-signal', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        action?: unknown;
        callId?: unknown;
        senderId?: unknown;
        receiverId?: unknown;
        rejectToken?: unknown;
      };
      const action = typeof body.action === 'string' ? body.action.trim() : '';
      const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
      const senderId =
        typeof body.senderId === 'string' ? body.senderId.trim() : '';
      const receiverId =
        typeof body.receiverId === 'string' ? body.receiverId.trim() : '';
      const rejectToken =
        typeof body.rejectToken === 'string' ? body.rejectToken.trim() : '';

      if (action !== 'reject' || !callId || !senderId || !receiverId) {
        res.status(400).json({ error: 'Invalid call signal parameters.' });
        return;
      }

      let authorized = verifyCallRejectToken(rejectToken, {
        callId,
        senderId,
        receiverId,
      });

      if (!authorized) {
        const authHeader = req.headers.authorization || '';
        const bearerToken = authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
        if (bearerToken) {
          const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
              apikey: SUPABASE_ANON_KEY,
              Authorization: `Bearer ${bearerToken}`,
            },
            signal: AbortSignal.timeout(4000),
          }).catch(() => null);
          if (userResp && userResp.ok) {
            const authUser = (await userResp.json().catch(() => null)) as {
              id?: string;
            } | null;
            if (authUser?.id === receiverId) {
              authorized = true;
            }
          }
        }
      }

      if (!authorized) {
        res.status(401).json({ error: 'Unauthorized call reject signal.' });
        return;
      }

      const roomId = [senderId, receiverId].sort().join('--');
      const topic = `call-room:${roomId}`;
      const signalPayload = {
        callId,
        receiverId,
        reason: 'declined',
      };
      const authKey =
        cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
        SUPABASE_ANON_KEY;
      const realtimeHeaders = {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${authKey}`,
      };

      const batchResp = await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: realtimeHeaders,
        body: JSON.stringify({
          messages: [
            {
              topic,
              event: 'reject',
              payload: signalPayload,
            },
          ],
        }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);

      let sent = Boolean(batchResp && batchResp.ok);
      if (!sent) {
        const eventResp = await fetch(
          `${SUPABASE_URL}/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/reject`,
          {
            method: 'POST',
            headers: realtimeHeaders,
            body: JSON.stringify(signalPayload),
            signal: AbortSignal.timeout(5000),
          }
        ).catch(() => null);
        sent = Boolean(eventResp && eventResp.ok);
      }

      res.json({ sent, roomId });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to relay call signal.';
      res.status(500).json({ error: msg });
    }
  });

  // Permanent Account Deletion Endpoint (self-delete for normal members OR Super Admin deletion of non-admin members)
  app.post('/api/delete-account', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearerToken) {
      res.status(401).json({ error: 'Missing Supabase session token.' });
      return;
    }

    const PROTECTED_SUPER_ADMIN_EMAIL = 'mdsaddamislamicc@gmail.com';
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    try {
      // 1. Authenticate caller via Supabase Auth
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!userResp.ok) {
        res.status(401).json({ error: 'Invalid Supabase session token.' });
        return;
      }

      const caller = (await userResp.json()) as {
        id?: string;
        email?: string | null;
      };
      const callerId = typeof caller.id === 'string' ? caller.id.trim() : '';
      const callerEmail =
        typeof caller.email === 'string' ? caller.email.toLowerCase().trim() : '';

      if (!callerId || !uuidRegex.test(callerId)) {
        res.status(401).json({ error: 'Unable to resolve authenticated user.' });
        return;
      }

      const body = (req.body || {}) as { targetUserId?: unknown };
      const requestedTargetId =
        typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
      const targetUserId = requestedTargetId || callerId;

      if (!uuidRegex.test(targetUserId)) {
        res.status(400).json({ error: 'Invalid targetUserId format.' });
        return;
      }

      const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (!serviceRoleKey) {
        res.json({
          deleted: false,
          configured: false,
          reason:
            'SUPABASE_SERVICE_ROLE_KEY is not configured on the server; use Supabase RPC fallback.',
        });
        return;
      }

      const adminHeaders = {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      };

      const fetchProfileById = async (id: string) => {
        const resp = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=id,email,role,is_admin,verification_status&limit=1`,
          { headers: adminHeaders, signal: AbortSignal.timeout(5000) }
        );
        if (!resp.ok) return null;
        const rows = (await resp.json().catch(() => [])) as Array<{
          id: string;
          email?: string | null;
          role?: string | null;
          is_admin?: boolean | null;
          verification_status?: string | null;
        }>;
        return rows[0] || null;
      };

      const [callerProfile, targetProfile] = await Promise.all([
        fetchProfileById(callerId),
        targetUserId === callerId ? Promise.resolve(null) : fetchProfileById(targetUserId),
      ]);

      const resolvedTargetProfile =
        targetUserId === callerId ? callerProfile : targetProfile;

      // Also inspect Supabase Auth record for target email immunity
      let targetAuthEmail =
        typeof resolvedTargetProfile?.email === 'string'
          ? resolvedTargetProfile.email.toLowerCase().trim()
          : '';
      if (targetUserId === callerId && callerEmail) {
        targetAuthEmail = callerEmail;
      } else if (!targetAuthEmail) {
        const targetAuthResp = await fetch(
          `${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`,
          { headers: adminHeaders, signal: AbortSignal.timeout(5000) }
        ).catch(() => null);
        if (targetAuthResp?.ok) {
          const targetAuthUser = (await targetAuthResp.json().catch(() => ({}))) as {
            email?: string | null;
          };
          if (typeof targetAuthUser.email === 'string') {
            targetAuthEmail = targetAuthUser.email.toLowerCase().trim();
          }
        }
      }

      const targetIsSuperAdmin =
        targetAuthEmail === PROTECTED_SUPER_ADMIN_EMAIL ||
        resolvedTargetProfile?.role === 'super_admin' ||
        resolvedTargetProfile?.is_admin === true;

      if (targetIsSuperAdmin) {
        res.status(403).json({
          error:
            'Super Admin account is permanently protected and cannot be deleted.',
        });
        return;
      }

      // Authorize either self-deletion OR verified Super Admin deleting another member
      if (targetUserId !== callerId) {
        const callerIsVerifiedSuperAdmin =
          callerEmail === PROTECTED_SUPER_ADMIN_EMAIL &&
          callerProfile?.role === 'super_admin' &&
          callerProfile?.is_admin === true &&
          callerProfile?.verification_status === 'verified';

        if (!callerIsVerifiedSuperAdmin) {
          res.status(403).json({
            error: 'Only the verified Super Admin can delete other member accounts.',
          });
          return;
        }
      }

      const encodedId = encodeURIComponent(targetUserId);
      const cleanupRequests = [
        fetch(`${SUPABASE_URL}/rest/v1/user_push_tokens?user_id=eq.${encodedId}`, {
          method: 'DELETE',
          headers: adminHeaders,
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`${SUPABASE_URL}/rest/v1/verification_videos?user_id=eq.${encodedId}`, {
          method: 'DELETE',
          headers: adminHeaders,
          signal: AbortSignal.timeout(5000),
        }),
        fetch(
          `${SUPABASE_URL}/rest/v1/messages?or=(sender_id.eq.${encodedId},receiver_id.eq.${encodedId})`,
          {
            method: 'DELETE',
            headers: adminHeaders,
            signal: AbortSignal.timeout(8000),
          }
        ),
        fetch(
          `${SUPABASE_URL}/rest/v1/chat_requests?or=(sender_id.eq.${encodedId},receiver_id.eq.${encodedId})`,
          {
            method: 'DELETE',
            headers: adminHeaders,
            signal: AbortSignal.timeout(5000),
          }
        ),
        fetch(`${SUPABASE_URL}/rest/v1/moderation_logs?user_id=eq.${encodedId}`, {
          method: 'DELETE',
          headers: adminHeaders,
          signal: AbortSignal.timeout(5000),
        }),
      ];

      await Promise.allSettled(cleanupRequests);

      const profileDelResp = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodedId}`,
        {
          method: 'DELETE',
          headers: adminHeaders,
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!profileDelResp.ok && profileDelResp.status !== 404) {
        const errBody = await profileDelResp.text().catch(() => '');
        res.status(502).json({
          error: `Failed to remove member profile (${profileDelResp.status}): ${errBody.slice(0, 180)}`,
        });
        return;
      }

      const authDelResp = await fetch(
        `${SUPABASE_URL}/auth/v1/admin/users/${encodedId}`,
        {
          method: 'DELETE',
          headers: adminHeaders,
          signal: AbortSignal.timeout(6000),
        }
      );

      if (!authDelResp.ok && authDelResp.status !== 404) {
        const errBody = await authDelResp.text().catch(() => '');
        res.status(502).json({
          error: `Profile cleared, but failed to delete Auth user (${authDelResp.status}): ${errBody.slice(0, 180)}`,
        });
        return;
      }

      res.json({
        deleted: true,
        configured: true,
        targetUserId,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to delete account.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/chat-requests/unblock', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const PROTECTED_SUPER_ADMIN_EMAIL = 'mdsaddamislamicc@gmail.com';
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    try {
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!userResp.ok) {
        res.status(401).json({ error: 'Invalid Supabase session token.' });
        return;
      }

      const caller = (await userResp.json()) as {
        id?: string;
        email?: string | null;
      };
      const callerId = typeof caller.id === 'string' ? caller.id.trim() : '';
      const callerEmail =
        typeof caller.email === 'string' ? caller.email.toLowerCase().trim() : '';

      if (!callerId || !uuidRegex.test(callerId)) {
        res.status(401).json({ error: 'Unable to resolve authenticated user.' });
        return;
      }

      const body = (req.body || {}) as {
        requestId?: unknown;
        peerId?: unknown;
        nextStatus?: unknown;
      };
      const requestId =
        typeof body.requestId === 'string' ? body.requestId.trim() : '';
      const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
      const nextStatus =
        body.nextStatus === 'pending' ? 'pending' : 'accepted';

      if (requestId && !uuidRegex.test(requestId)) {
        res.status(400).json({ error: 'Invalid requestId format.' });
        return;
      }
      if (peerId && !uuidRegex.test(peerId)) {
        res.status(400).json({ error: 'Invalid peerId format.' });
        return;
      }
      if (!requestId && !peerId) {
        res
          .status(400)
          .json({ error: 'Either requestId or peerId is required.' });
        return;
      }

      const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (!serviceRoleKey) {
        res.json({
          updated: false,
          configured: false,
          reason: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
        });
        return;
      }

      const adminHeaders = {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Prefer: 'return=representation',
      };

      const callerProfileResp = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(callerId)}&select=id,email,role,is_admin,verification_status,is_blocked,is_permanently_blocked&limit=1`,
        { headers: adminHeaders, signal: AbortSignal.timeout(5000) }
      );

      const callerRows = callerProfileResp.ok
        ? ((await callerProfileResp.json().catch(() => [])) as Array<{
            id: string;
            email?: string | null;
            role?: string | null;
            is_admin?: boolean | null;
            verification_status?: string | null;
            is_blocked?: boolean | null;
            is_permanently_blocked?: boolean | null;
          }>)
        : [];
      const callerProfile = callerRows[0] || null;
      const callerIsSuperAdmin =
        callerEmail === PROTECTED_SUPER_ADMIN_EMAIL &&
        callerProfile?.role === 'super_admin' &&
        callerProfile?.is_admin === true &&
        callerProfile?.verification_status === 'verified';

      if (
        !callerIsSuperAdmin &&
        (!callerProfile ||
          callerProfile.verification_status !== 'verified' ||
          callerProfile.is_blocked ||
          callerProfile.is_permanently_blocked)
      ) {
        res.status(403).json({
          error: 'Only verified, active members can manage chat connections.',
        });
        return;
      }

      const lookupUrl = requestId
        ? `${SUPABASE_URL}/rest/v1/chat_requests?id=eq.${encodeURIComponent(requestId)}&select=*&limit=1`
        : `${SUPABASE_URL}/rest/v1/chat_requests?or=(and(sender_id.eq.${encodeURIComponent(callerId)},receiver_id.eq.${encodeURIComponent(peerId)}),and(sender_id.eq.${encodeURIComponent(peerId)},receiver_id.eq.${encodeURIComponent(callerId)}))&select=*&limit=1`;

      const rowResp = await fetch(lookupUrl, {
        headers: adminHeaders,
        signal: AbortSignal.timeout(5000),
      });

      if (!rowResp.ok) {
        res.status(502).json({ error: 'Failed to inspect chat connection.' });
        return;
      }

      const existingRows = (await rowResp.json().catch(() => [])) as Array<{
        id: string;
        sender_id: string;
        receiver_id: string;
        status: string;
      }>;
      const existingRow = existingRows[0] || null;

      if (!existingRow) {
        res.status(404).json({ error: 'Chat connection record not found.' });
        return;
      }

      const isParticipant =
        existingRow.sender_id === callerId ||
        existingRow.receiver_id === callerId;
      if (!isParticipant && !callerIsSuperAdmin) {
        res.status(403).json({
          error: 'You are not authorized to update this chat connection.',
        });
        return;
      }

      const updateResp = await fetch(
        `${SUPABASE_URL}/rest/v1/chat_requests?id=eq.${encodeURIComponent(existingRow.id)}`,
        {
          method: 'PATCH',
          headers: adminHeaders,
          body: JSON.stringify({
            status: nextStatus,
            video_requested: false,
            updated_at: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!updateResp.ok) {
        const errText = await updateResp.text().catch(() => '');
        res.status(502).json({
          error: `Unable to update chat connection (${updateResp.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }

      const updatedRows = (await updateResp.json().catch(() => [])) as Array<
        Record<string, unknown>
      >;

      res.json({
        updated: true,
        configured: true,
        request: updatedRows[0] || null,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to unblock connection.';
      res.status(500).json({ error: message });
    }
  });

  // Super-Admin Live Database (500 MB) & File Storage (1,024 MB) Usage Meter Endpoint
  app.get('/api/admin/usage-stats', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (!bearerToken) {
      res.status(401).json({ error: 'Missing Supabase session token.' });
      return;
    }

    const PROTECTED_SUPER_ADMIN_EMAIL = 'mdsaddamislamicc@gmail.com';
    const TRACKED_BUCKETS = [
      'safe-checkin-selfies',
      'chat-media',
      'avatars',
      'verification-videos',
      'moderation-evidence',
      'admin-archives',
    ];
    const DB_LIMIT_BYTES = 524_288_000;
    const STORAGE_LIMIT_BYTES = 1_073_741_824;

    try {
      const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${bearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!userResp.ok) {
        res.status(401).json({ error: 'Invalid Supabase session token.' });
        return;
      }

      const caller = (await userResp.json()) as {
        id?: string;
        email?: string | null;
      };
      const callerId = typeof caller.id === 'string' ? caller.id.trim() : '';
      const callerEmail =
        typeof caller.email === 'string' ? caller.email.toLowerCase().trim() : '';

      if (!callerId || callerEmail !== PROTECTED_SUPER_ADMIN_EMAIL) {
        res.status(403).json({
          error: 'Only the verified Super Admin can access live usage metrics.',
        });
        return;
      }

      const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const profileHeaders = serviceRoleKey
        ? {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          }
        : {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${bearerToken}`,
          };

      const profileResp = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(callerId)}&select=id,email,role,is_admin,verification_status&limit=1`,
        { headers: profileHeaders, signal: AbortSignal.timeout(5000) }
      );
      if (!profileResp.ok) {
        res.status(403).json({ error: 'Unable to verify Super Admin profile.' });
        return;
      }

      const profileRows = (await profileResp.json().catch(() => [])) as Array<{
        id?: string;
        email?: string | null;
        role?: string | null;
        is_admin?: boolean | null;
        verification_status?: string | null;
      }>;
      const callerProfile = profileRows[0];
      const isVerifiedSuperAdmin =
        callerProfile &&
        callerProfile.role === 'super_admin' &&
        callerProfile.is_admin === true &&
        callerProfile.verification_status === 'verified' &&
        (callerProfile.email || '').toLowerCase().trim() ===
          PROTECTED_SUPER_ADMIN_EMAIL;

      if (!isVerifiedSuperAdmin) {
        res.status(403).json({
          error: 'Only the verified Super Admin can access live usage metrics.',
        });
        return;
      }

      // 1. Primary Exact Source: get_admin_storage_stats() SQL RPC (DB pg_database_size + storage.objects)
      const rpcHeaders = {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey || SUPABASE_ANON_KEY,
        Authorization: `Bearer ${serviceRoleKey || bearerToken}`,
      };
      const rpcResp = await fetch(
        `${SUPABASE_URL}/rest/v1/rpc/get_admin_storage_stats`,
        {
          method: 'POST',
          headers: rpcHeaders,
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(7000),
        }
      );

      if (rpcResp.ok) {
        const stats = (await rpcResp.json().catch(() => null)) as {
          db_used_bytes?: number;
          db_limit_bytes?: number;
          storage_used_bytes?: number;
          storage_limit_bytes?: number;
          storage_file_count?: number;
          buckets?: Array<{
            bucket_id?: string;
            used_bytes?: number;
            file_count?: number;
          }>;
          measured_at?: string;
        } | null;

        if (stats && typeof stats.db_used_bytes === 'number') {
          const buckets = Array.isArray(stats.buckets)
            ? stats.buckets.map((b) => ({
                bucketId: String(b.bucket_id || 'unknown'),
                usedBytes: Number(b.used_bytes) || 0,
                fileCount: Number(b.file_count) || 0,
              }))
            : [];

          res.json({
            ok: true,
            source: 'rpc',
            dbAvailable: true,
            needsUsageSql: false,
            dbUsedBytes: Number(stats.db_used_bytes) || 0,
            dbLimitBytes: Number(stats.db_limit_bytes) || DB_LIMIT_BYTES,
            storageUsedBytes: Number(stats.storage_used_bytes) || 0,
            storageLimitBytes:
              Number(stats.storage_limit_bytes) || STORAGE_LIMIT_BYTES,
            storageFileCount: Number(stats.storage_file_count) || 0,
            buckets,
            measuredAt: stats.measured_at || new Date().toISOString(),
          });
          return;
        }
      }

      // 2. Fallback: If RPC hasn't been executed yet, use SUPABASE_SERVICE_ROLE_KEY Storage API listing
      if (serviceRoleKey) {
        const storageHeaders = {
          'Content-Type': 'application/json',
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        };

        interface StorageListEntry {
          name?: string;
          id?: string | null;
          metadata?: { size?: number } | null;
        }

        const sumBucketRecursive = async (
          bucketId: string
        ): Promise<{ bucketId: string; usedBytes: number; fileCount: number }> => {
          let usedBytes = 0;
          let fileCount = 0;
          const queue: Array<{ prefix: string; depth: number }> = [
            { prefix: '', depth: 0 },
          ];
          let scannedRequests = 0;

          while (queue.length > 0 && scannedRequests < 40) {
            const current = queue.shift()!;
            let offset = 0;
            let hasMore = true;

            while (hasMore && scannedRequests < 40) {
              scannedRequests += 1;
              const listResp = await fetch(
                `${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(bucketId)}`,
                {
                  method: 'POST',
                  headers: storageHeaders,
                  body: JSON.stringify({
                    prefix: current.prefix,
                    limit: 100,
                    offset,
                  }),
                  signal: AbortSignal.timeout(5000),
                }
              ).catch(() => null);

              if (!listResp || !listResp.ok) {
                hasMore = false;
                break;
              }

              const entries = (await listResp.json().catch(() => [])) as StorageListEntry[];
              if (!Array.isArray(entries) || entries.length === 0) {
                hasMore = false;
                break;
              }

              for (const entry of entries) {
                if (!entry.name) continue;
                if (entry.id === null) {
                  if (current.depth < 3) {
                    const nextPrefix = current.prefix
                      ? `${current.prefix}/${entry.name}`
                      : entry.name;
                    queue.push({ prefix: nextPrefix, depth: current.depth + 1 });
                  }
                } else {
                  fileCount += 1;
                  usedBytes += Number(entry.metadata?.size) || 0;
                }
              }

              if (entries.length < 100) {
                hasMore = false;
              } else {
                offset += 100;
              }
            }
          }

          return { bucketId, usedBytes, fileCount };
        };

        const bucketResults = await Promise.all(
          TRACKED_BUCKETS.map((b) => sumBucketRecursive(b))
        );
        const sortedBuckets = [...bucketResults].sort(
          (a, b) => b.usedBytes - a.usedBytes || a.bucketId.localeCompare(b.bucketId)
        );
        const storageUsedBytes = sortedBuckets.reduce(
          (acc, item) => acc + item.usedBytes,
          0
        );
        const storageFileCount = sortedBuckets.reduce(
          (acc, item) => acc + item.fileCount,
          0
        );

        res.json({
          ok: true,
          source: 'storage_api',
          dbAvailable: false,
          needsUsageSql: true,
          dbUsedBytes: null,
          dbLimitBytes: DB_LIMIT_BYTES,
          storageUsedBytes,
          storageLimitBytes: STORAGE_LIMIT_BYTES,
          storageFileCount,
          buckets: sortedBuckets,
          measuredAt: new Date().toISOString(),
        });
        return;
      }

      res.json({
        ok: false,
        source: 'unconfigured',
        dbAvailable: false,
        needsUsageSql: true,
        dbUsedBytes: null,
        dbLimitBytes: DB_LIMIT_BYTES,
        storageUsedBytes: 0,
        storageLimitBytes: STORAGE_LIMIT_BYTES,
        storageFileCount: 0,
        buckets: TRACKED_BUCKETS.map((bucketId) => ({
          bucketId,
          usedBytes: 0,
          fileCount: 0,
        })),
        measuredAt: new Date().toISOString(),
        reason:
          'Run Storage & Auto-Cleanup SQL in Supabase SQL Editor to enable live 500 MB DB & 1,024 MB Storage telemetry.',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to fetch live usage stats.';
      res.status(500).json({ error: message });
    }
  });

const PREFERRED_FLASH_MODERATION_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
];

const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
const MODEL_LIST_TIMEOUT_MS = 4000;
const MAX_MODERATION_MODELS_PER_REQUEST = 4;
const DEFAULT_QUOTA_COOLDOWN_MS = 30 * 60 * 1000;
let cachedFlashModels: {
  models: string[];
  fetchedAt: number;
} | null = null;
const permanentlyUnavailableModels = new Set<string>();
const quotaCooldownUntilByModel = new Map<string, number>();

function isDeprecatedOrNonVisionFlashModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  if (permanentlyUnavailableModels.has(lower)) return true;
  if (!lower.includes('gemini')) return true;
  if (!lower.includes('flash') && !lower.includes('hydrogen')) return true;
  return /gemini-1\.|gemini-2\.0|gemini-2\.5|tts|image|live|transcribe|embedding|audio|robotics|computer-use|deep-research|customtools/.test(
    lower
  );
}

function filterHealthyCandidateModels(models: string[]): string[] {
  const now = Date.now();
  return models.filter((id) => {
    if (permanentlyUnavailableModels.has(id.toLowerCase())) return false;
    const cooldownUntil = quotaCooldownUntilByModel.get(id) ?? 0;
    return cooldownUntil <= now;
  });
}

async function resolveAvailableFlashModerationModels(
  ai: GoogleGenAI,
  forceRefresh = false
): Promise<string[]> {
  if (
    !forceRefresh &&
    cachedFlashModels &&
    Date.now() - cachedFlashModels.fetchedAt < MODEL_CACHE_TTL_MS &&
    cachedFlashModels.models.length > 0
  ) {
    const healthyCached = filterHealthyCandidateModels(cachedFlashModels.models);
    if (healthyCached.length > 0) {
      return healthyCached.slice(0, MAX_MODERATION_MODELS_PER_REQUEST);
    }
  }

  const discoveredIds: string[] = [];
  const listController = new AbortController();
  const listTimer = setTimeout(() => listController.abort(), MODEL_LIST_TIMEOUT_MS);
  try {
    const pager = await ai.models.list({
      config: {
        httpOptions: {
          timeout: Math.max(10_000, MODEL_LIST_TIMEOUT_MS),
          retryOptions: { attempts: 1 },
        },
        abortSignal: listController.signal,
      },
    });
    for await (const model of pager) {
      const normalizedId = String(model.name || '')
        .replace(/^models\//, '')
        .trim();
      if (!normalizedId || isDeprecatedOrNonVisionFlashModel(normalizedId)) {
        continue;
      }
      const actions = Array.isArray(model.supportedActions)
        ? model.supportedActions
        : [];
      if (actions.length > 0 && !actions.includes('generateContent')) {
        continue;
      }
      if (!discoveredIds.includes(normalizedId)) {
        discoveredIds.push(normalizedId);
      }
    }
  } catch {
    // Some API keys restrict models.list() or cold discovery takes too long; fall back to preferred list
  } finally {
    clearTimeout(listTimer);
  }

  const prioritized: string[] = [];
  for (const preferred of PREFERRED_FLASH_MODERATION_MODELS) {
    if (discoveredIds.includes(preferred) && !prioritized.includes(preferred)) {
      prioritized.push(preferred);
    }
  }
  for (const discovered of discoveredIds) {
    if (!prioritized.includes(discovered)) {
      prioritized.push(discovered);
    }
  }

  // Only fall back to the static preferred list if discovery returned no candidates
  if (prioritized.length === 0) {
    for (const fallback of PREFERRED_FLASH_MODERATION_MODELS) {
      if (
        !isDeprecatedOrNonVisionFlashModel(fallback) &&
        !prioritized.includes(fallback)
      ) {
        prioritized.push(fallback);
      }
    }
  }

  cachedFlashModels = {
    models: prioritized,
    fetchedAt: Date.now(),
  };

  return filterHealthyCandidateModels(prioritized).slice(
    0,
    MAX_MODERATION_MODELS_PER_REQUEST
  );
}

function getGeminiErrorStatus(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const maybeErr = err as { status?: unknown; code?: unknown };
    const status = Number(maybeErr.status ?? maybeErr.code);
    if (Number.isFinite(status) && status >= 100 && status < 600) {
      return status;
    }
  }
  return null;
}

function isModelNotFoundError(err: unknown): boolean {
  const status = getGeminiErrorStatus(err);
  if (status === 404) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /404|NOT_FOUND|no longer available|not found for API version|not supported for generateContent/i.test(
    msg
  );
}

function isQuotaExhaustedError(err: unknown): boolean {
  const status = getGeminiErrorStatus(err);
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /429|RESOURCE_EXHAUSTED|Too Many Requests|rate limit|quota/i.test(msg);
}

function isModelTimeoutError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'AbortError' || name === 'TimeoutError') return true;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  return /abort|timed out|timeout|DEADLINE_EXCEEDED/i.test(msg);
}

function parseRetryDelayMs(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err || '');
  const match = /"retryDelay"\s*:\s*"(\d+)s"/i.exec(msg) || /retry in\s+(\d+)s/i.exec(msg);
  if (match) {
    const sec = Number(match[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1000, 12 * 60 * 60 * 1000);
    }
  }
  return DEFAULT_QUOTA_COOLDOWN_MS;
}

function isRetryableModelFallbackError(err: unknown): boolean {
  if (
    isModelNotFoundError(err) ||
    isQuotaExhaustedError(err) ||
    isModelTimeoutError(err)
  ) {
    return true;
  }
  const status = getGeminiErrorStatus(err);
  if (status === 503 || status === 504) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /503|504|UNAVAILABLE|Service Unavailable|overloaded|high demand|temporarily unavailable/i.test(
    msg
  );
}

  app.get('/api/moderation-feedback', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(readServerModerationFeedback());
  });

  app.post('/api/moderation-feedback', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as {
      note?: string;
      messageId?: string;
    };
    const updated = appendServerModerationFeedback({
      note: body.note,
      messageId: body.messageId,
    });
    res.json(updated);
  });

  app.post('/api/moderate-image', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    try {
      const body = (req.body || {}) as ModerationRequestBody;
      // Fast-path preferred Gemini Vision models immediately to stay inside 5-10s latency budget;
      // only run slower models.list() discovery if every preferred model is unavailable/cooling down.
      let candidateModels = filterHealthyCandidateModels(
        PREFERRED_FLASH_MODERATION_MODELS
      ).slice(0, MAX_MODERATION_MODELS_PER_REQUEST);
      if (candidateModels.length === 0) {
        candidateModels = await resolveAvailableFlashModerationModels(ai);
      }
      if (candidateModels.length === 0) {
        res.json({
          safe: true,
          verifiedSafe: false,
          flagged: false,
          quotaSkipped: true,
          confidence: 0,
          threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
          category: 'quota_skipped',
          blockedBySafetyFilter: false,
          reasoning:
            'Daily free-tier Gemini Vision quota reached; photo kept visible (fail-open).',
        });
        return;
      }

      const inlineImage = await resolveImageInlineData(body);

      const storedFeedback = readServerModerationFeedback();
      const clientNotes = Array.isArray(body.allowContextNotes)
        ? body.allowContextNotes.filter(
            (n): n is string => typeof n === 'string' && Boolean(n.trim())
          )
        : [];
      const mergedAllowNotes = Array.from(
        new Set([...clientNotes, ...storedFeedback.feedbackNotes])
      ).slice(0, 12);

      const feedbackCalibrationSection =
        mergedAllowNotes.length > 0
          ? `\n\nSUPER ADMIN CALIBRATION EXAMPLES (CONFIRMED SAFE FAMILY CONTEXTS — DO NOT FALSELY FLAG SIMILAR PHOTOS):\n${mergedAllowNotes
              .map((note, idx) => `${idx + 1}. "${note}"`)
              .join('\n')}`
          : '';

      const generateParams = {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: inlineImage.mimeType,
                data: inlineImage.data,
              },
            },
            {
              text: `Analyze this private family chat photo or screenshot. Inspect BOTH visual content AND any readable text, browser URLs, site logos, headers, and video titles inside screenshots. Remember: normal everyday photos of women, girls, children, selfies, and family gatherings in everyday clothing are ALWAYS safe (safe: true, isExplicitViolation: false). Flag genuinely explicit nudity, pornography, erotica, adult/NSFW website screenshots, explicit video thumbnails, or vulgar/explicit sexual titles.${feedbackCalibrationSection} Return JSON.`,
            },
          ],
        },
        config: {
          systemInstruction: MODERATION_SYSTEM_INSTRUCTION,
          safetySettings: [
            {
              category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
              threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
            },
            {
              category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
              threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
            },
            {
              category: HarmCategory.HARM_CATEGORY_HARASSMENT,
              threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
            },
            {
              category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
              threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
            },
          ],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              safe: {
                type: Type.BOOLEAN,
                description:
                  'True for all normal everyday family photos, clothed women/girls, selfies, children, and safe scenes. False ONLY for genuine explicit nudity, pornography, or NSFW material.',
              },
              isExplicitViolation: {
                type: Type.BOOLEAN,
                description:
                  'True ONLY if image shows genuine explicit nudity, sexually explicit acts, pornography, adult website screenshots, or graphic NSFW material.',
              },
              confidence: {
                type: Type.NUMBER,
                description:
                  'Confidence score from 0.00 to 1.00 for an explicit/NSFW/adult violation.',
              },
              category: {
                type: Type.STRING,
                description:
                  'One of: safe, nudity_exposed_private_parts, pornography, adult_website_screenshot, nsfw_material.',
              },
              extractedText: {
                type: Type.STRING,
                description:
                  'Key visible URLs, website names, browser headers, titles, or text detected via OCR (empty string if none).',
              },
              reasoning: {
                type: Type.STRING,
                description: 'Brief neutral justification under 25 words.',
              },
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
        },
      };

      type ModerationGenerateResponse = Awaited<
        ReturnType<typeof ai.models.generateContent>
      >;
      let response: ModerationGenerateResponse | null = null;
      let lastModelErr: unknown = null;

      const triedModels = new Set<string>();
      const tryModerationCandidates = async (
        modelsToTry: string[]
      ): Promise<ModerationGenerateResponse | null> => {
        for (const modelId of modelsToTry) {
          if (triedModels.has(modelId)) continue;
          triedModels.add(modelId);
          const modelController = new AbortController();
          const modelTimer = setTimeout(
            () => modelController.abort(new Error(`Model ${modelId} timed out`)),
            PER_MODEL_MODERATION_TIMEOUT_MS
          );
          try {
            const supportsThinkingLevel =
              modelId.startsWith('gemini-4-') || modelId.startsWith('gemini-3');
            return await ai.models.generateContent({
              model: modelId,
              contents: generateParams.contents,
              config: {
                ...generateParams.config,
                ...(supportsThinkingLevel
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                httpOptions: {
                  timeout: PER_MODEL_MODERATION_TIMEOUT_MS,
                  retryOptions: { attempts: 1 },
                },
                abortSignal: modelController.signal,
              },
            });
          } catch (modelErr) {
            if (isRetryableModelFallbackError(modelErr)) {
              lastModelErr = modelErr;
              if (isModelNotFoundError(modelErr)) {
                permanentlyUnavailableModels.add(modelId.toLowerCase());
                cachedFlashModels = null;
              } else if (isQuotaExhaustedError(modelErr)) {
                quotaCooldownUntilByModel.set(
                  modelId,
                  Date.now() + parseRetryDelayMs(modelErr)
                );
              }
              console.log(
                `[moderation] Switching away from ${modelId} (${getGeminiErrorStatus(modelErr) ?? (isModelTimeoutError(modelErr) ? 'timeout' : 'retryable')}) to next available Flash model.`
              );
              continue;
            }
            throw modelErr;
          } finally {
            clearTimeout(modelTimer);
          }
        }
        return null;
      };

      response = await tryModerationCandidates(candidateModels);

      // One-shot live model discovery retry if every static preferred model returned 404 NOT_FOUND
      if (!response && lastModelErr && isModelNotFoundError(lastModelErr)) {
        const discovered = await resolveAvailableFlashModerationModels(ai, true);
        const freshCandidates = discovered.filter((id) => !triedModels.has(id));
        if (freshCandidates.length > 0) {
          response = await tryModerationCandidates(freshCandidates);
        }
      }

      if (!response) {
        if (lastModelErr && isQuotaExhaustedError(lastModelErr)) {
          res.json({
            safe: true,
            verifiedSafe: false,
            flagged: false,
            quotaSkipped: true,
            confidence: 0,
            threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
            category: 'quota_skipped',
            blockedBySafetyFilter: false,
            reasoning:
              'Daily free-tier Gemini Vision quota reached; photo kept visible (fail-open).',
          });
          return;
        }
        throw (
          lastModelErr ||
          new Error('No available multimodal Gemini Flash model found for moderation.')
        );
      }

      const firstCandidate = response.candidates?.[0];
      const blockReason = response.promptFeedback?.blockReason;
      const finishReason = String(firstCandidate?.finishReason || '');
      const safetyRatingBlocked = Boolean(
        firstCandidate?.safetyRatings?.some((r) => Boolean(r.blocked))
      );
      const blockedBySafetyFilter =
        Boolean(blockReason) ||
        safetyRatingBlocked ||
        finishReason === 'SAFETY' ||
        finishReason === 'IMAGE_SAFETY' ||
        finishReason === 'PROHIBITED_CONTENT' ||
        finishReason === 'BLOCKLIST';

      if (blockedBySafetyFilter) {
        res.json({
          safe: false,
          verifiedSafe: false,
          flagged: true,
          confidence: 0.99,
          threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
          category: 'safety_filter_blocked',
          blockedBySafetyFilter: true,
          reasoning: `Blocked automatically by Gemini safety filter (${blockReason || finishReason || 'BLOCK_MEDIUM_AND_ABOVE'}).`,
        });
        return;
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(500).json({
          safe: false,
          verifiedSafe: false,
          flagged: false,
          error: 'Gemini Vision returned an empty response during image scan.',
        });
        return;
      }

      let parsed: GeminiModerationPayload = {};
      try {
        parsed = JSON.parse(rawText) as GeminiModerationPayload;
      } catch {
        throw new Error('Malformed JSON returned by Gemini Vision classifier.');
      }

      const extractedText =
        typeof parsed.extractedText === 'string'
          ? parsed.extractedText.trim().slice(0, 2000)
          : '';
      const ocrHit = matchServerExplicitOcrText(extractedText);

      const numericConfidence = Number(parsed.confidence);
      const baseConfidence = Number.isFinite(numericConfidence)
        ? Math.max(0, Math.min(1, numericConfidence))
        : 0;

      const modelExplicit =
        parsed.safe === false && Boolean(parsed.isExplicitViolation);
      const flaggedByModel =
        modelExplicit && baseConfidence >= EXPLICIT_CONFIDENCE_THRESHOLD;
      const flagged = flaggedByModel || Boolean(ocrHit);
      const confidence = ocrHit ? Math.max(baseConfidence, 0.96) : baseConfidence;

      res.json({
        safe: !flagged,
        verifiedSafe: !flagged,
        flagged,
        confidence,
        threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
        category: ocrHit
          ? ocrHit.category
          : parsed.category || (flagged ? 'explicit_violation' : 'safe'),
        extractedText,
        blockedBySafetyFilter: false,
        reasoning: ocrHit
          ? `Screenshot OCR detected ${ocrHit.label}.`
          : parsed.reasoning ||
            (flagged
              ? 'Detected nudity, pornography, adult site, or NSFW material.'
              : 'Image passed Family Deen Chat safety check.'),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'AI image moderation failed.';
      if (/SAFETY|PROHIBITED_CONTENT|IMAGE_SAFETY|blocked due to safety/i.test(message)) {
        res.json({
          safe: false,
          verifiedSafe: false,
          flagged: true,
          confidence: 0.99,
          threshold: EXPLICIT_CONFIDENCE_THRESHOLD,
          category: 'safety_filter_blocked',
          blockedBySafetyFilter: true,
          reasoning: 'Blocked automatically by Gemini safety filter (BLOCK_MEDIUM_AND_ABOVE).',
        });
        return;
      }
      console.error('[moderation] /api/moderate-image error:', message);
      res.status(500).json({
        safe: false,
        verifiedSafe: false,
        flagged: false,
        error: message,
      });
    }
  });

  interface ServerLinkInspectionPayload {
    safe: boolean;
    skipped: boolean;
    verdict: 'safe' | 'unsafe';
    normalizedUrl: string | null;
    hostname: string | null;
    categoryLabel: string;
    siteType: string;
    reasonCode: string | null;
    reasonLabel: string | null;
    warningMessage: string | null;
  }

  const LINK_WARNING_POLICY_TEXT_SERVER =
    'Hum aapko yeh link nahi khol sakte hain — yeh Family Deen Chat ke khilaf hai.';
  const LINK_INSPECTION_CACHE_TTL_MS = 30 * 60 * 1000;
  const LINK_INSPECTION_CACHE_MAX = 1000;
  const linkInspectionCache = new Map<
    string,
    { payload: ServerLinkInspectionPayload; expiresAt: number }
  >();

  const SERVER_IP_GRABBERS = [
    'grabify',
    'iplogger',
    'blasze',
    'ps3cfw',
    '2no.co',
    'yip.su',
    'ezstat.ru',
    'bmwforum.co',
    'leancoding.co',
    'curiouscat.club',
    'stopify.co',
    'loveyou.icu',
    'gyazo.nl',
    'imagevault.cloud',
  ];
  const SERVER_URL_SHORTENERS = [
    'bit.ly',
    'tinyurl.com',
    't.co',
    'rb.gy',
    'is.gd',
    'cutt.ly',
    'shorturl.at',
    'tiny.cc',
    'ow.ly',
    'rebrand.ly',
    'v.gd',
  ];
  const SERVER_ADULT_TLDS = [
    '.xxx',
    '.porn',
    '.adult',
    '.sex',
    '.sexy',
    '.webcam',
  ];
  const SERVER_ADULT_DOMAINS = [
    'adult-test.example.com',
    'porn-test.example.com',
    'pornhub',
    'xvideos',
    'xnxx',
    'xhamster',
    'xhamster19',
    'redtube',
    'youporn',
    'tube8',
    'spankbang',
    'eporner',
    'brazzers',
    'bangbros',
    'realitykings',
    'naughtyamerica',
    'blackedraw',
    'onlyfans',
    'fansly',
    'chaturbate',
    'stripchat',
    'bongacams',
    'livejasmin',
    'myfreecams',
    'cam4',
    'camsoda',
    'nhentai',
    'hentaihaven',
    'hanime',
    'rule34',
    'e-hentai',
    'fapello',
    'erome',
    'javhd',
    'javguru',
    'missav',
    'hqporner',
    'ixxx',
    'thumbzilla',
    'tnaflix',
    'motherless',
    'xozilla',
    'beeg.com',
    'ok.xxx',
    'porntrex',
    'txxx',
    'daftsex',
    'fuq.com',
    'sexvid.xxx',
    'desipapa',
    'fsiblog',
    'masahub',
    'antarvasna',
    'bhabhixxx',
    'indianpornvideos',
    'youjizz',
    'extremetube',
    'keezmovies',
    'sex.com',
    'porn.com',
  ];
  const SERVER_ADULT_KEYWORD_PATTERN =
    /(?:^|[./_-])(porn|porno|xxx|nsfw|hentai|xvideos|xnxx|xhamster|pornhub|onlyfans|chaturbate|stripchat|redtube|youporn|brazzers|livejasmin|escort|nudes?|sexvideo|sex-video|chudai|adult-?video)(?:$|[./_-])/i;
  const SERVER_MALWARE_DOMAINS = [
    'malware-test.example.com',
    'phishing-test.example.com',
  ];
  const SERVER_GAMBLING_DOMAINS = [
    'bet365',
    '1xbet',
    'betway',
    'parimatch',
    'melbet',
    'stake.com',
    'dream11',
    'rummycircle',
    'jungleerummy',
    'mpl.live',
    'teenpatti',
    'lottery-claim',
    'free-prize',
  ];
  const SERVER_DANGEROUS_DOWNLOAD_EXTS = [
    '.apk',
    '.exe',
    '.msi',
    '.bat',
    '.cmd',
    '.sh',
    '.scr',
    '.jar',
    '.zip',
    '.rar',
    '.7z',
    '.dmg',
    '.iso',
    '.ps1',
    '.vbs',
  ];
  const SERVER_VERIFIED_SAFE_DOMAINS = [
    'youtube.com',
    'm.youtube.com',
    'youtu.be',
    'facebook.com',
    'm.facebook.com',
    'fb.watch',
    'google.com',
    'maps.google.com',
    'wikipedia.org',
    'quran.com',
    'sunnah.com',
    'islamqa.info',
    'bbc.com',
    'bbc.co.uk',
    'reuters.com',
    'aljazeera.com',
    'github.com',
    'whatsapp.com',
    'wa.me',
    'instagram.com',
    'x.com',
    'twitter.com',
    'linkedin.com',
    'amazon.in',
    'amazon.com',
    'flipkart.com',
    'gov.in',
    'nic.in',
  ];

  const matchesServerDomainOrBrand = (hostname: string, target: string): boolean => {
    const host = hostname.toLowerCase().replace(/^www\./, '');
    const t = target.toLowerCase();
    if (t.includes('.')) {
      return host === t || host.endsWith(`.${t}`);
    }
    return host === t || host.startsWith(`${t}.`) || host.includes(`.${t}.`);
  };

  const isServerRawIpHost = (hostname: string): boolean => {
    const host = hostname.replace(/^\[|\]$/g, '').trim();
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
    if (host.includes(':')) return true;
    if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return true;
    return false;
  };

  const classifyChatLinkDeterministic = (rawInput: string): ServerLinkInspectionPayload => {
    const clean = rawInput.trim().slice(0, 2048);
    if (!clean) {
      return {
        safe: true,
        skipped: true,
        verdict: 'safe',
        normalizedUrl: null,
        hostname: null,
        categoryLabel: 'No Link',
        siteType: 'skipped',
        reasonCode: null,
        reasonLabel: null,
        warningMessage: null,
      };
    }

    const lowerClean = clean.toLowerCase();
    // Strict Isolation Guard: never scan Supabase Storage media URLs (chat-media / verification-videos)
    if (
      lowerClean.includes('.supabase.co/storage/') ||
      lowerClean.includes('.supabase.in/storage/') ||
      lowerClean.includes('/storage/v1/object/') ||
      lowerClean.includes('/chat-media/') ||
      lowerClean.includes('/verification-videos/')
    ) {
      return {
        safe: true,
        skipped: true,
        verdict: 'safe',
        normalizedUrl: null,
        hostname: null,
        categoryLabel: 'App Media Storage',
        siteType: 'app_media',
        reasonCode: null,
        reasonLabel: null,
        warningMessage: null,
      };
    }

    if (
      lowerClean.startsWith('javascript:') ||
      lowerClean.startsWith('data:') ||
      lowerClean.startsWith('vbscript:') ||
      lowerClean.startsWith('file:')
    ) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: null,
        categoryLabel: 'Executable / Malware Script Link',
        siteType: 'malware_phishing',
        reasonCode: 'dangerous_scheme',
        reasonLabel: 'Executable script/data URL scheme blocked.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const authorityPart = clean.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || '';
    if (authorityPart.includes('@')) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: authorityPart,
        categoryLabel: 'Phishing / Credential Spoofing Link',
        siteType: 'malware_phishing',
        reasonCode: 'credential_spoofing',
        reasonLabel: 'Credential/domain spoofing (@) detected.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const isPlainHttp = /^http:\/\//i.test(clean);
    const candidate = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: null,
        categoryLabel: 'Invalid / Malformed Link',
        siteType: 'invalid',
        reasonCode: 'invalid_url',
        reasonLabel: 'Malformed URL blocked.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: parsed.hostname || null,
        categoryLabel: 'Unsupported / Unsafe Protocol',
        siteType: 'invalid',
        reasonCode: 'non_https',
        reasonLabel: 'Only verified HTTPS links are allowed.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (parsed.username || parsed.password) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: parsed.hostname || null,
        categoryLabel: 'Phishing / Credential Spoofing Link',
        siteType: 'malware_phishing',
        reasonCode: 'credential_spoofing',
        reasonLabel: 'URL contains embedded credentials (@) and was blocked.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const hostname = parsed.hostname.toLowerCase();
    const displayHostname = hostname.replace(/^www\./, '');
    if (!hostname || !hostname.includes('.')) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname || null,
        categoryLabel: 'Invalid Destination Host',
        siteType: 'invalid',
        reasonCode: 'invalid_host',
        reasonLabel: 'Invalid destination host.',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (isServerRawIpHost(hostname)) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Direct IP / Suspicious Malware Host',
        siteType: 'malware_phishing',
        reasonCode: 'raw_ip_host',
        reasonLabel: 'Direct IP-address URL blocked (suspicious host).',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const hasAdultTld = SERVER_ADULT_TLDS.some((tld) => hostname.endsWith(tld));
    const matchedAdultDomain = SERVER_ADULT_DOMAINS.find((dom) =>
      matchesServerDomainOrBrand(hostname, dom)
    );
    const hasAdultKeyword = SERVER_ADULT_KEYWORD_PATTERN.test(
      `${hostname}${parsed.pathname}${parsed.search}`
    );
    if (hasAdultTld || matchedAdultDomain || hasAdultKeyword) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Adult / Pornography Website',
        siteType: 'adult_porn',
        reasonCode: 'adult_porn_site',
        reasonLabel: `Adult or explicit website (${displayHostname}) is prohibited.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (
      SERVER_MALWARE_DOMAINS.some((dom) => matchesServerDomainOrBrand(hostname, dom))
    ) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Malware / Phishing Risk',
        siteType: 'malware_phishing',
        reasonCode: 'malware_phishing',
        reasonLabel: `Suspected malware or phishing domain (${displayHostname}) blocked.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (
      SERVER_IP_GRABBERS.some((dom) => matchesServerDomainOrBrand(hostname, dom))
    ) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'IP-Grabber / Tracking Link',
        siteType: 'malware_phishing',
        reasonCode: 'ip_grabber',
        reasonLabel: `Known IP-grabber / logger domain (${displayHostname}) blocked.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (
      SERVER_GAMBLING_DOMAINS.some((dom) =>
        matchesServerDomainOrBrand(hostname, dom)
      )
    ) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Gambling / Betting / Scam Site',
        siteType: 'gambling_scam',
        reasonCode: 'gambling_scam',
        reasonLabel: `Gambling or betting site (${displayHostname}) is prohibited.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (
      SERVER_URL_SHORTENERS.some((dom) =>
        matchesServerDomainOrBrand(hostname, dom)
      )
    ) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Unverified URL Shortener',
        siteType: 'shortener',
        reasonCode: 'url_shortener',
        reasonLabel: `Unverified URL shortener (${displayHostname}) blocked.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const pathLower = parsed.pathname.toLowerCase();
    const fullLower = `${pathLower}${parsed.search.toLowerCase()}`;
    const badExt = SERVER_DANGEROUS_DOWNLOAD_EXTS.find(
      (ext) =>
        pathLower.endsWith(ext) ||
        fullLower.includes(`${ext}?`) ||
        fullLower.includes(`${ext}&`)
    );
    if (badExt) {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: `Unsafe Download (${badExt.toUpperCase()})`,
        siteType: 'unsafe_download',
        reasonCode: 'dangerous_download',
        reasonLabel: `Executable or archive download (${badExt}) blocked.`,
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    if (isPlainHttp || parsed.protocol === 'http:') {
      return {
        safe: false,
        skipped: false,
        verdict: 'unsafe',
        normalizedUrl: null,
        hostname: displayHostname,
        categoryLabel: 'Unencrypted HTTP Link (Not Secure)',
        siteType: 'unencrypted_http',
        reasonCode: 'non_https',
        reasonLabel: 'Unencrypted http:// link blocked (HTTPS required).',
        warningMessage: LINK_WARNING_POLICY_TEXT_SERVER,
      };
    }

    const isVerifiedSafeBrand = SERVER_VERIFIED_SAFE_DOMAINS.some((dom) =>
      matchesServerDomainOrBrand(hostname, dom)
    );

    return {
      safe: true,
      skipped: false,
      verdict: 'safe',
      normalizedUrl: parsed.href,
      hostname: displayHostname,
      categoryLabel: isVerifiedSafeBrand
        ? 'Verified Safe Website'
        : 'Verified HTTPS Website',
      siteType: isVerifiedSafeBrand ? 'verified_safe' : 'safe_external',
      reasonCode: null,
      reasonLabel: null,
      warningMessage: null,
    };
  };

  app.post('/api/inspect-link', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as { url?: unknown };
    const rawUrl = typeof body.url === 'string' ? body.url.trim().slice(0, 2048) : '';
    if (!rawUrl) {
      res.json({
        safe: true,
        skipped: true,
        verdict: 'safe',
        normalizedUrl: null,
        hostname: null,
        categoryLabel: 'No Link',
        siteType: 'skipped',
        reasonCode: null,
        reasonLabel: null,
        warningMessage: null,
      } satisfies ServerLinkInspectionPayload);
      return;
    }

    const cacheKey = rawUrl.toLowerCase();
    const now = Date.now();
    const cached = linkInspectionCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.json(cached.payload);
      return;
    }

    const payload = classifyChatLinkDeterministic(rawUrl);
    if (linkInspectionCache.size >= LINK_INSPECTION_CACHE_MAX) {
      const oldestKey = linkInspectionCache.keys().next().value;
      if (oldestKey) linkInspectionCache.delete(oldestKey);
    }
    linkInspectionCache.set(cacheKey, {
      payload,
      expiresAt: now + LINK_INSPECTION_CACHE_TTL_MS,
    });
    res.json(payload);
  });

  type SosTriageUrgency = 'Critical' | 'High' | 'Medium';
  type SosTriageIncidentType =
    | 'Medical'
    | 'Road Accident'
    | 'Fire'
    | 'Personal Threat'
    | 'General';

  interface SosTriageRequestBody {
    emergencyText?: string | null;
    photoBase64?: string | null;
    photoUrl?: string | null;
    mimeType?: string | null;
    addressLabel?: string | null;
  }

  interface SosTriageResponsePayload {
    urgency: SosTriageUrgency;
    incidentType: SosTriageIncidentType;
    summary: string;
    summaryLines: [string, string];
    aiFallback: boolean;
    fallbackReason?: string | null;
    modelUsed?: string | null;
  }

  const SOS_PREFERRED_TRIAGE_MODELS = [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
  ];

  const buildDeterministicSosTriageFallback = (params: {
    emergencyText: string;
    addressLabel: string;
    hasPhoto: boolean;
    fallbackReason: string;
  }): SosTriageResponsePayload => {
    const textLower = params.emergencyText.toLowerCase();
    const locSuffix = params.addressLabel ? ` near ${params.addressLabel}` : '';

    let urgency: SosTriageUrgency = 'High';
    let incidentType: SosTriageIncidentType = 'General';
    let line1 = `Active SOS emergency alert triggered${locSuffix}${params.hasPhoto ? ' with photo evidence' : ''}.`;
    let line2 =
      'Call the member immediately, open GPS directions, and dial 112 if unreachable.';

    if (
      /\b(fire|aag|smoke|dhuan|burn|flame|cylinder|gas\s*leak|explosion|blast)\b/i.test(
        textLower
      )
    ) {
      urgency = 'Critical';
      incidentType = 'Fire';
      line1 = `Fire or smoke emergency reported${locSuffix}.`;
      line2 =
        'Call 112 / Fire & 108 Ambulance immediately and confirm safe evacuation.';
    } else if (
      /\b(accident|crash|collision|takkar|highway|vehicle|car|bike|bleed|bleeding|fracture|injur)\b/i.test(
        textLower
      )
    ) {
      urgency = 'Critical';
      incidentType = 'Road Accident';
      line1 = `Road accident or physical injury emergency reported${locSuffix}.`;
      line2 =
        'Dial 108 Ambulance & 112 immediately and head to their GPS location.';
    } else if (
      /\b(tabiyat|medical|hospital|doctor|heart|chest|breath|breathing|unconscious|behosh|faint|seizure|blood|pain|dard|sick|ambulance|fever)\b/i.test(
        textLower
      )
    ) {
      urgency = 'Critical';
      incidentType = 'Medical';
      line1 = `Urgent medical emergency reported${locSuffix}.`;
      line2 =
        'Call 108 Ambulance immediately and call the member to verify responsiveness.';
    } else if (
      /\b(peeche|follow|following|stalk|threat|attack|unsafe|danger|kidnap|harass|rob|theft|chori|intruder|ghar par|bachao|help me)\b/i.test(
        textLower
      )
    ) {
      urgency = 'Critical';
      incidentType = 'Personal Threat';
      line1 = `Personal safety threat reported${locSuffix}.`;
      line2 =
        'Dial 112 / 100 Police immediately and stay on an active call with the member.';
    } else if (/\btest\b/i.test(textLower)) {
      urgency = 'Medium';
      incidentType = 'General';
      line1 = `SOS alert sent${locSuffix}${params.emergencyText ? `: "${params.emergencyText.slice(0, 80)}"` : ''}.`;
      line2 =
        'Verify with the member via phone call before marking this alert resolved.';
    }

    return {
      urgency,
      incidentType,
      summary: `${line1}\n${line2}`,
      summaryLines: [line1, line2],
      aiFallback: true,
      fallbackReason: params.fallbackReason,
      modelUsed: null,
    };
  };

  app.post('/api/sos-triage', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as SosTriageRequestBody;
    const emergencyText =
      typeof body.emergencyText === 'string'
        ? body.emergencyText.trim().slice(0, 600)
        : '';
    const addressLabel =
      typeof body.addressLabel === 'string'
        ? body.addressLabel.trim().slice(0, 240)
        : '';
    const rawPhotoBase64 =
      typeof body.photoBase64 === 'string' ? body.photoBase64.trim() : '';
    const rawPhotoUrl =
      typeof body.photoUrl === 'string' ? body.photoUrl.trim() : '';

    if (rawPhotoBase64.length > 5_500_000) {
      res.status(400).json({ error: 'SOS photo payload exceeds 4 MB limit.' });
      return;
    }

    let inlineImage: { data: string; mimeType: string } | null = null;
    if (rawPhotoBase64 || rawPhotoUrl) {
      try {
        inlineImage = await resolveImageInlineData({
          imageBase64: rawPhotoBase64 || undefined,
          imageUrl: rawPhotoUrl || undefined,
          mimeType:
            typeof body.mimeType === 'string' ? body.mimeType : undefined,
        });
      } catch (photoErr) {
        // If photo URL is transiently unreachable, continue triage with text & address
        console.warn(
          '[sos-triage] Continuing triage without photo:',
          photoErr instanceof Error ? photoErr.message : String(photoErr)
        );
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json(
        buildDeterministicSosTriageFallback({
          emergencyText,
          addressLabel,
          hasPhoto: Boolean(inlineImage),
          fallbackReason: 'missing_api_key',
        })
      );
      return;
    }

    try {
      const discovered = await resolveAvailableFlashModerationModels(ai);
      const orderedCandidates = filterHealthyCandidateModels([
        ...SOS_PREFERRED_TRIAGE_MODELS,
        ...discovered,
      ]);
      const candidateModels = Array.from(new Set(orderedCandidates)).slice(
        0,
        MAX_MODERATION_MODELS_PER_REQUEST
      );

      if (candidateModels.length === 0) {
        res.json(
          buildDeterministicSosTriageFallback({
            emergencyText,
            addressLabel,
            hasPhoto: Boolean(inlineImage),
            fallbackReason: 'quota_exhausted',
          })
        );
        return;
      }

      const contextLines = [
        emergencyText
          ? `Emergency note from sender: "${emergencyText}"`
          : 'Emergency note from sender: (none provided)',
        addressLabel
          ? `Resolved GPS street/locality: ${addressLabel}`
          : 'Resolved GPS street/locality: (pending)',
        inlineImage
          ? 'An emergency photo attached by the sender is included.'
          : 'No photo was attached.',
      ].join('\n');

      const parts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
      > = [];
      if (inlineImage) {
        parts.push({
          inlineData: {
            mimeType: inlineImage.mimeType,
            data: inlineImage.data,
          },
        });
      }
      parts.push({
        text: `You are an emergency SOS dispatch triage assistant for a family safety app in India (helplines: 112 National Emergency, 108 Ambulance, 100 Police).
Analyze the SOS note (which may be in English, Hindi, or Hinglish) and any attached photo.
Classify urgency ("Critical", "High", or "Medium"), incidentType ("Medical", "Road Accident", "Fire", "Personal Threat", or "General"), and write a clear 2-line actionable responder summary (line1 = situation & visible/stated clues; line2 = exact recommended responder action). Keep each line under 115 characters.

${contextLines}

Return valid JSON only.`,
      });

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let usedModel: string | null = null;
      let lastModelErr: unknown = null;

      for (const modelId of candidateModels) {
        const modelController = new AbortController();
        const modelTimer = setTimeout(
          () => modelController.abort(new Error(`SOS triage ${modelId} timed out`)),
          PER_MODEL_MODERATION_TIMEOUT_MS
        );
        try {
          response = await ai.models.generateContent({
            model: modelId,
            contents: { parts },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  urgency: {
                    type: Type.STRING,
                    description: 'Strictly one of: Critical, High, Medium',
                  },
                  incidentType: {
                    type: Type.STRING,
                    description:
                      'Strictly one of: Medical, Road Accident, Fire, Personal Threat, General',
                  },
                  line1: {
                    type: Type.STRING,
                    description:
                      'Concise line 1 summarizing the emergency situation under 115 characters.',
                  },
                  line2: {
                    type: Type.STRING,
                    description:
                      'Concise line 2 stating immediate responder action (e.g., call 108/100/112, reach GPS pin) under 115 characters.',
                  },
                },
                required: ['urgency', 'incidentType', 'line1', 'line2'],
              },
              httpOptions: {
                timeout: PER_MODEL_MODERATION_TIMEOUT_MS,
                retryOptions: { attempts: 1 },
              },
              abortSignal: modelController.signal,
            },
          });
          usedModel = modelId;
          break;
        } catch (modelErr) {
          if (isRetryableModelFallbackError(modelErr)) {
            lastModelErr = modelErr;
            if (isModelNotFoundError(modelErr)) {
              permanentlyUnavailableModels.add(modelId.toLowerCase());
              cachedFlashModels = null;
            } else if (isQuotaExhaustedError(modelErr)) {
              quotaCooldownUntilByModel.set(
                modelId,
                Date.now() + parseRetryDelayMs(modelErr)
              );
            }
            continue;
          }
          throw modelErr;
        } finally {
          clearTimeout(modelTimer);
        }
      }

      if (!response) {
        const reason =
          lastModelErr && isQuotaExhaustedError(lastModelErr)
            ? 'quota_exhausted'
            : 'model_unavailable';
        res.json(
          buildDeterministicSosTriageFallback({
            emergencyText,
            addressLabel,
            hasPhoto: Boolean(inlineImage),
            fallbackReason: reason,
          })
        );
        return;
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.json(
          buildDeterministicSosTriageFallback({
            emergencyText,
            addressLabel,
            hasPhoto: Boolean(inlineImage),
            fallbackReason: 'empty_response',
          })
        );
        return;
      }

      const parsed = JSON.parse(rawText) as {
        urgency?: string;
        incidentType?: string;
        line1?: string;
        line2?: string;
      };

      const validUrgencies: SosTriageUrgency[] = ['Critical', 'High', 'Medium'];
      const validTypes: SosTriageIncidentType[] = [
        'Medical',
        'Road Accident',
        'Fire',
        'Personal Threat',
        'General',
      ];

      const normalizedUrgency =
        validUrgencies.find(
          (u) => u.toLowerCase() === String(parsed.urgency || '').trim().toLowerCase()
        ) ?? 'High';
      const normalizedType =
        validTypes.find(
          (t) =>
            t.toLowerCase() === String(parsed.incidentType || '').trim().toLowerCase()
        ) ?? 'General';

      const fallback = buildDeterministicSosTriageFallback({
        emergencyText,
        addressLabel,
        hasPhoto: Boolean(inlineImage),
        fallbackReason: 'partial_output',
      });

      const line1 =
        typeof parsed.line1 === 'string' && parsed.line1.trim()
          ? parsed.line1.trim().slice(0, 140)
          : fallback.summaryLines[0];
      const line2 =
        typeof parsed.line2 === 'string' && parsed.line2.trim()
          ? parsed.line2.trim().slice(0, 140)
          : fallback.summaryLines[1];

      res.json({
        urgency: normalizedUrgency,
        incidentType: normalizedType,
        summary: `${line1}\n${line2}`,
        summaryLines: [line1, line2],
        aiFallback: false,
        fallbackReason: null,
        modelUsed: usedModel,
      } satisfies SosTriageResponsePayload);
    } catch (err) {
      console.error(
        '[sos-triage] Falling back due to error:',
        err instanceof Error ? err.message : String(err)
      );
      res.json(
        buildDeterministicSosTriageFallback({
          emergencyText,
          addressLabel,
          hasPhoto: Boolean(inlineImage),
          fallbackReason: 'triage_error',
        })
      );
    }
  });

  interface TranscribeVoiceRequestBody {
    audioBase64?: string;
    audioUrl?: string;
    mimeType?: string;
  }

  const MAX_TRANSCRIBE_AUDIO_BYTES = 5 * 1024 * 1024;
  const VOICE_TRANSCRIPTION_TIMEOUT_MS = 18_000;
  const VOICE_TRANSCRIPTION_CANDIDATE_MODELS = [
    'gemini-2.5-transcribe',
    'gemini-3.5-transcribe',
    'gemini-4-hydrogen',
  ] as const;

  const normalizeAudioMimeType = (raw?: string): string => {
    const cleaned = String(raw || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
    if (cleaned === 'audio/mp3') return 'audio/mpeg';
    if (
      cleaned === 'audio/webm' ||
      cleaned === 'audio/ogg' ||
      cleaned === 'audio/mp4' ||
      cleaned === 'audio/mpeg' ||
      cleaned === 'audio/wav' ||
      cleaned === 'audio/aac' ||
      cleaned === 'audio/flac'
    ) {
      return cleaned;
    }
    return 'audio/webm';
  };

  async function resolveAudioInlineData(
    body: TranscribeVoiceRequestBody
  ): Promise<{ data: string; mimeType: string }> {
    const rawBase64 =
      typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const fallbackMime = normalizeAudioMimeType(body.mimeType);

    if (rawBase64) {
      const dataUrlMatch = /^data:(audio\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i.exec(
        rawBase64
      );
      const mimeType = dataUrlMatch
        ? normalizeAudioMimeType(dataUrlMatch[1])
        : fallbackMime;
      const base64Data = (dataUrlMatch ? dataUrlMatch[2] : rawBase64).replace(
        /\s+/g,
        ''
      );
      if (!base64Data) {
        throw new Error('Audio payload is empty.');
      }
      const decodedBytes = Buffer.from(base64Data, 'base64').byteLength;
      if (decodedBytes === 0 || decodedBytes > MAX_TRANSCRIBE_AUDIO_BYTES) {
        throw new Error('Voice note is empty or exceeds the 5 MB transcription limit.');
      }
      return {
        mimeType,
        data: base64Data,
      };
    }

    const audioUrl =
      typeof body.audioUrl === 'string' ? body.audioUrl.trim() : '';
    if (audioUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(audioUrl);
      } catch {
        throw new Error('Invalid audioUrl.');
      }

      const supabaseHost = (() => {
        try {
          return new URL(SUPABASE_URL).hostname.toLowerCase();
        } catch {
          return '';
        }
      })();
      const hostname = parsedUrl.hostname.toLowerCase();
      const isPrivateOrLoopback =
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' ||
        hostname === '::1' ||
        hostname === '[::1]' ||
        hostname === '169.254.169.254' ||
        /^127\./.test(hostname) ||
        /^10\./.test(hostname) ||
        /^192\.168\./.test(hostname) ||
        /^169\.254\./.test(hostname) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname);
      const isAllowedHost = supabaseHost
        ? hostname === supabaseHost
        : hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.in');

      if (
        parsedUrl.protocol !== 'https:' ||
        isPrivateOrLoopback ||
        !isAllowedHost ||
        !parsedUrl.pathname.startsWith('/storage/v1/object/')
      ) {
        throw new Error('Unsupported or disallowed audioUrl host.');
      }

      const audioResp = await fetch(parsedUrl.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(9_000),
      });
      if (!audioResp.ok) {
        throw new Error(`Unable to fetch voice note (${audioResp.status}).`);
      }

      const headerContentType = audioResp.headers.get('content-type') || '';
      const headerMime = headerContentType.split(';')[0].trim().toLowerCase();
      const mimeType = headerMime.startsWith('audio/')
        ? normalizeAudioMimeType(headerMime)
        : fallbackMime;

      const arrayBuf = await audioResp.arrayBuffer();
      if (
        arrayBuf.byteLength === 0 ||
        arrayBuf.byteLength > MAX_TRANSCRIBE_AUDIO_BYTES
      ) {
        throw new Error('Voice note is empty or exceeds the 5 MB transcription limit.');
      }
      return {
        mimeType,
        data: Buffer.from(arrayBuf).toString('base64'),
      };
    }

    throw new Error('Missing audioBase64 or valid audioUrl.');
  }

  const VOICE_TRANSCRIPTION_PROMPT = `You are a highly accurate multilingual audio transcription engine for an Indian family chat application.
Listen carefully to the attached voice note and isolate ONLY the primary foreground speaker—ignore background fan, traffic, wind, TV, or ambient room noise.

LANGUAGE & DIALECT RULES:
1. Accurately recognize and transcribe regional Indian languages & dialects including: Maithili (मैथिली), Bhojpuri (भोजपुरी), Angika (अंगिका), Hindi (हिन्दी), Malayalam (മലയാളം), Urdu-accented Hindi, English, and Hinglish (code-switched Hindi + English).
2. Preserve native dialect words, honorifics, particles, and Indian family terms verbatim (for example: raur, hamar, tohara, achi, kathi, kahaichhi, enthu, chetta, chechi, nanna, abbu, ammi, chacha, dadi, bhaiya, didi) rather than rewriting them into stiff formal Standard Hindi or translating them into English.
3. Format clean, punctuated, readable text in the natural script:
   - Use Devanagari script for Maithili, Bhojpuri, Angika, and Hindi.
   - Use Malayalam script for Malayalam.
   - Use natural Latin/Hinglish script when predominantly English or Hinglish.
4. NOISE & SILENCE GUARD: If the audio contains only pure static, silence, wind, or completely unintelligible noise with no clear speech, DO NOT guess or hallucinate words; set transcript strictly to "[Audio unclear or background noise only]" and language to "Unclear".

Respond ONLY with valid JSON in this exact format (no markdown fences):
{"language":"<short detected language/dialect label such as Maithili, Bhojpuri, Angika, Hindi, Malayalam, Hinglish, Urdu-Hindi, English, or Unclear>","transcript":"<clean punctuated transcript>"}`;

  const parseVoiceTranscriptionOutput = (
    rawText: string
  ): { transcript: string; language: string } => {
    const trimmed = rawText.trim();
    const unfenced = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      const parsed = JSON.parse(unfenced) as {
        transcript?: unknown;
        language?: unknown;
      };
      if (
        parsed &&
        typeof parsed.transcript === 'string' &&
        parsed.transcript.trim()
      ) {
        const lang =
          typeof parsed.language === 'string' && parsed.language.trim()
            ? parsed.language.trim().slice(0, 40)
            : 'Detected';
        return {
          transcript: parsed.transcript.trim(),
          language: lang,
        };
      }
    } catch {
      // Fall back to plain-text output if a specialized transcribe model returned raw text
    }
    const cleanText = unfenced
      .replace(/^["']|["']$/g, '')
      .trim();
    const looksUnclear =
      /audio unclear or background noise only/i.test(cleanText);
    return {
      transcript: looksUnclear
        ? '[Audio unclear or background noise only]'
        : cleanText,
      language: looksUnclear ? 'Unclear' : 'Voice',
    };
  };

  app.post('/api/transcribe-voice', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as TranscribeVoiceRequestBody;
    let inlineAudio: { data: string; mimeType: string };
    try {
      inlineAudio = await resolveAudioInlineData(body);
    } catch (audioErr) {
      res.status(400).json({
        error:
          audioErr instanceof Error
            ? audioErr.message
            : 'Invalid voice note audio payload.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        fallbackReason: 'missing_api_key',
      });
      return;
    }

    try {
      const candidateModels = VOICE_TRANSCRIPTION_CANDIDATE_MODELS.filter(
        (m) => {
          if (permanentlyUnavailableModels.has(m.toLowerCase())) return false;
          const cooldownUntil = quotaCooldownUntilByModel.get(m);
          return !cooldownUntil || Date.now() >= cooldownUntil;
        }
      );
      const modelsToTry =
        candidateModels.length > 0
          ? candidateModels
          : [...VOICE_TRANSCRIPTION_CANDIDATE_MODELS];

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let usedModel: string | null = null;
      let lastModelErr: unknown = null;

      for (const modelId of modelsToTry) {
        const modelController = new AbortController();
        const modelTimer = setTimeout(
          () =>
            modelController.abort(
              new Error(`Voice transcription ${modelId} timed out`)
            ),
          VOICE_TRANSCRIPTION_TIMEOUT_MS
        );
        try {
          response = await ai.models.generateContent({
            model: modelId,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: inlineAudio.mimeType,
                    data: inlineAudio.data,
                  },
                },
                {
                  text: VOICE_TRANSCRIPTION_PROMPT,
                },
              ],
            },
            config: {
              temperature: 0.1,
              httpOptions: {
                timeout: VOICE_TRANSCRIPTION_TIMEOUT_MS,
                retryOptions: { attempts: 1 },
              },
              abortSignal: modelController.signal,
            },
          });
          usedModel = modelId;
          break;
        } catch (modelErr) {
          const status = getGeminiErrorStatus(modelErr);
          if (isRetryableModelFallbackError(modelErr) || status === 400) {
            lastModelErr = modelErr;
            if (isModelNotFoundError(modelErr)) {
              permanentlyUnavailableModels.add(modelId.toLowerCase());
            } else if (isQuotaExhaustedError(modelErr)) {
              quotaCooldownUntilByModel.set(
                modelId,
                Date.now() + parseRetryDelayMs(modelErr)
              );
            }
            continue;
          }
          throw modelErr;
        } finally {
          clearTimeout(modelTimer);
        }
      }

      if (!response) {
        const quotaHit =
          Boolean(lastModelErr) && isQuotaExhaustedError(lastModelErr);
        res.status(quotaHit ? 429 : 503).json({
          error: quotaHit
            ? AI_ASSISTANT_QUOTA_HINGLISH_MESSAGE
            : 'Voice transcription service is temporarily unavailable.',
          fallbackReason: quotaHit ? 'quota_exhausted' : 'model_unavailable',
        });
        return;
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Voice transcription returned an empty response.',
          fallbackReason: 'empty_response',
        });
        return;
      }

      const parsed = parseVoiceTranscriptionOutput(rawText);
      res.json({
        transcript: parsed.transcript,
        language: parsed.language,
        model: usedModel,
      });
    } catch (err) {
      console.error(
        '[transcribe-voice] Failed:',
        err instanceof Error ? err.message : String(err)
      );
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to transcribe voice note right now.',
      });
    }
  });

  interface AiAssistantContextSnippetPayload {
    sourceType?: 'quran' | 'hadith' | 'catalog';
    reference?: string;
    title?: string;
    text?: string;
  }

  interface AiAssistantHistoryTurnPayload {
    role?: 'user' | 'assistant';
    content?: string;
  }

  interface AiAssistantRequestBody {
    action?: 'chat' | 'translate_hi';
    mode?: 'deen' | 'general';
    message?: string;
    textToTranslate?: string;
    preferredModel?: string;
    model?: string;
    history?: AiAssistantHistoryTurnPayload[];
    contextSnippets?: AiAssistantContextSnippetPayload[];
    imageBase64?: string;
    imageMimeType?: string;
    decodedQrTexts?: string[];
  }

  const AI_ASSISTANT_TIMEOUT_MS = 20_000;
  const AI_ASSISTANT_PREFERRED_MODELS = [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
  ] as const;
  const sanitizeAiAssistantPreferredModel = (raw?: string): string | null => {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.trim().replace(/^models\//i, '').trim();
    if (!cleaned || cleaned.length > 64) return null;
    if (!/^gemini-[a-zA-Z0-9._-]+$/.test(cleaned)) return null;
    if (
      /^gemini-(?:1\.|2\.0-(?:flash$|pro|flash-thinking)|pro$)|tts|image|live|transcribe|embedding|audio|robotics|computer-use|deep-research|customtools/i.test(
        cleaned
      )
    ) {
      return null;
    }
    return cleaned;
  };

  const AI_ASSISTANT_QUOTA_HINGLISH_MESSAGE =
    'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.';

  const SERVER_MEDICAL_QUERY_LATIN_REGEX =
    /\b(hemoglobin|haemoglobin|cbc|wbc|rbc|platelets?|hba1c|cholesterol|triglycerides?|thyroid|tsh|creatinine|bilirubin|uric\s*acid|ferritin|sgot|sgpt|esr|mcv|mchc|lft|kft|lipid\s*profile|ultrasound|sonography|x-?ray|ecg|ekg|mri|ct\s*scan|prescription|rx|dawai\w*|dava\w*|medicines?|medications?|capsules?|syrups?|ointment|eye\s*drops|ear\s*drops|inhaler|antibiotics?|painkillers?|paracetamol|dolo|crocin|ibuprofen|combiflam|metformin|insulin|amoxicillin|azithromycin|pantoprazole|omeprazole|cetirizine|aspirin|multivitamin|dosage|dose|side\s*effects?|pharmacy|chemist|pathology|diagnostics?|blood\s*(?:test|report|count|sugar|pressure|group)|urine\s*test|stool\s*test|lab\s*report|medical\s*(?:report|test|checkup|advice|condition|help|emergency)|health\s*(?:report|checkup|issue|problem|condition)|sugar\s*(?:level|high|low|kam|zyada|jyada|badh\w*|patient|mareez|ki\s*bimari)|(?:high|low)\s*bp|bp\s*(?:high|low|kam|zyada|jyada|badh\w*|check|normal|ki\s*dawai|machine)|khoon\s*ki\s*(?:kami|jaanch)|vitamin\s*(?:b-?12|d-?3)|vitamin\s*[a-e0-9]*\s*(?:deficiency|kami|level|test|report|low|high|tablet|capsule|supplement|injection|drops|syrup|dose|dosage)|deficiency|ana?emia|diabetes|hypertension|b(?:i|ee?)mar\w*|bukhar|fever|viral|typhoid|dengue|malaria|jaundice|piliya|tabiyat|khansi|cough|zuka+m|nazla|sore\s*throat|gale\s*mein\s*dard|s[ai]r\s*dard|headache|migraine|pet\s*dard|stomach\s*(?:pain|ache|infection|upset)|acidity|gastric|constipation|kabz|diarrhea|loose\s*motion|vomiting|ulti|chakkar|dizziness|kamzori|weakness|body\s*pain|badan\s*dard|joint\s*pain|jodon\s*ka\s*dard|kamar\s*dard|back\s*pain|chest\s*pain|seene\s*mein\s*dard|toothache|daant\s*dard|infection|allergy|asthma|dama|breathing\s*problem|saans\s*(?:phool\w*|lene)|disease|illness|symptoms?|lakshan|treatment|ila+j|upchar|diagnosis|surgery|fracture|zakhm|khujli|itching|swelling|sujan|pregnan(?:t|cy)|pcos|pcod|kidney\s*stone|pathri|fatty\s*liver|heart\s*(?:problem|disease|attack|patient|pain)|doctors?|physicians?|cardiologist|dermatologist|pediatrician|gynecologist|dentist|hospital|clinic|opd|icu|patients?|mareez|mariz)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g\/dl|mg\/dl|mmol\/l|iu\/l)\b/i;

  const SERVER_MEDICAL_QUERY_DEVANAGARI_REGEX =
    /(दवाई|दवाइयाँ|दवाइयां|दवा|डॉक्टर|अस्पताल|क्लीनिक|बीमारी|बीमार|बुखार|तबीयत|खांसी|जुकाम|नज़ला|दर्द|सिरदर्द|इंफेक्शन|संक्रमण|एलर्जी|अस्थमा|दमा|इलाज|उपचार|लक्षण|मरीज़|मरीज|हीमोग्लोबिन|शुगर|मधुमेह|डायबिटीज|ब्लड\s*प्रेशर|बीपी|थायराइड|कोलेस्ट्रॉल|रक्तचाप|खून\s*की\s*जांच|खून\s*की\s*कमी|एनीमिया|कैप्सूल|सिरप|मलहम|एंटीबायोटिक|पैरासिटामोल|इंसुलिन|लैब\s*रिपोर्ट|मेडिकल\s*रिपोर्ट|जांच\s*रिपोर्ट|एक्स-?रे|अल्ट्रासाउंड|पर्ची|खुराक|विटामिन\s*(?:बी\s*12|डी\s*3?|की\s*कमी|कैप्सूल|टैबलेट|सप्लीमेंट|रिपोर्ट|जांच))/;

  const SERVER_MEDICAL_QUERY_URDU_REGEX =
    /(دوائی|دوائیاں|دوا|ڈاکٹر|ہسپتال|کلینک|بیماری|بیمار|بخار|طبیعت|کھانسی|زکام|نزلہ|درد|سردرد|انفیکشن|الرجی|دمہ|علاج|علامات|مریض|ہیموگلوبن|شوگر|ذیابیطس|بلڈ\s*پریشر|بلڈ\s*ٹیسٹ|تھائرائیڈ|کولیسٹرول|خون\s*کی\s*کمی|خون\s*کا\s*ٹیسٹ|کیپسول|سیرپ|مرہم|اینٹی\s*بائیوٹک|میڈیکل\s*رپورٹ|لیب\s*رپورٹ|ٹیسٹ\s*رپورٹ|ایکس\s*رے|الٹراساؤنڈ|نسخہ|خوراک)/;

  const isMedicalGeneralQueryServer = (text: string): boolean => {
    if (!text || typeof text !== 'string') return false;
    if (
      SERVER_MEDICAL_QUERY_LATIN_REGEX.test(text) ||
      SERVER_MEDICAL_QUERY_DEVANAGARI_REGEX.test(text) ||
      SERVER_MEDICAL_QUERY_URDU_REGEX.test(text)
    ) {
      return true;
    }
    return (
      /\btablets?\b/i.test(text) &&
      !/\b(?:screen[\s-]*time|ipad|android|mobile|smart\s*phone|phone|laptop|computer|pc|gadget|device|battery|charg(?:er|ing)|wifi|wi-fi|youtube|cartoon|video\s*game|gaming|online\s*class|study|homework|school|apps?)\b/i.test(
        text
      ) &&
      /\b(?:\d+\s*(?:mg|mcg)|strip|patti|goli|khane|khana|lena|leni|kaam\s*aati|use|uses|subah|shaam|raat|dard|bukhar|fever|pain|cold|cough|infection|prescrib\w*|salt|composition|generic)\b/i.test(
        text
      )
    );
  };

  const buildAiAssistantFallbackReply = (
    mode: 'deen' | 'general',
    reason: 'missing_api_key' | 'quota_exhausted' | 'model_unavailable' | 'error'
  ): string => {
    if (reason === 'quota_exhausted') {
      return AI_ASSISTANT_QUOTA_HINGLISH_MESSAGE;
    }
    if (reason === 'missing_api_key') {
      return mode === 'deen'
        ? 'Abhi AI service configure nahi hai (server API key missing). Aap app mein Al-Quran aur Al-Hadith reader kholkar direct Arabic aur Hindi tarjuma padh sakte hain. Kisi bhi sharai masle ya fatwa ke liye apne nazdeeki Mufti ya Aalim-e-Deen se zaroor mashwara karein.'
        : 'AI Assistant abhi configured nahi hai kyunki server Gemini API key set nahi hai. Kripya baad mein dubara koshish karein.';
    }
    return mode === 'deen'
      ? 'Abhi AI servers par zyada load ki wajah se jawab turant taiyaar nahi ho saka. Kripya thodi der baad dubara koshish karein, ya app ke Al-Quran / Al-Hadith reader mein direct Surah aur Hadith check karein. Zaati fatwa ya sharai masail ke liye apne nazdeeki Mufti / Aalim se zaroor ruju karein.'
      : 'Abhi AI service temporarily unavailable hai. Kripya kuch der baad dubara koshish karein (aapka chat history safe hai).';
  };

  app.post('/api/ai-assistant', async (req: Request, res: Response) => {
    const authenticated = await verifyCallerSession(req);
    if (!authenticated) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = (req.body || {}) as AiAssistantRequestBody;
    const action: 'chat' | 'translate_hi' =
      body.action === 'translate_hi' ? 'translate_hi' : 'chat';
    const mode: 'deen' | 'general' =
      body.mode === 'general' ? 'general' : 'deen';
    const requestedPreferredModel = sanitizeAiAssistantPreferredModel(
      body.preferredModel || body.model
    );

    if (action === 'translate_hi') {
      const textToTranslate =
        typeof body.textToTranslate === 'string'
          ? body.textToTranslate.trim().slice(0, 4000)
          : '';

      if (!textToTranslate) {
        res.status(400).json({ error: 'Text to translate is required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          reply: '',
          model: null,
          quotaFallback: true,
          fallbackReason: 'missing_api_key',
        });
        return;
      }

      try {
        const candidateModels = Array.from(
          new Set(filterHealthyCandidateModels([...AI_ASSISTANT_PREFERRED_MODELS]))
        );

        if (candidateModels.length === 0) {
          res.json({
            reply: AI_ASSISTANT_QUOTA_HINGLISH_MESSAGE,
            model: null,
            quotaFallback: true,
            fallbackReason: 'quota_exhausted',
          });
          return;
        }

        let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
          null;
        let usedModel: string | null = null;
        let lastModelErr: unknown = null;
        let sawQuotaError = false;
        let addedPreferredFallback = false;

        const translateInstruction = `You are a precise Hindi Devanagari translator and transliterator for Indian readers.
Convert the provided message cleanly into natural Hindi Devanagari (देवनागरी) script.
RULES:
1. Preserve all Surah names, Ayah numbers (e.g., 2:255), Hadith book names, Hadith numbers (e.g., #1), line breaks, bullet points, and **bold** markdown markers accurately.
2. Render Islamic honorifics respectfully in Devanagari (e.g., सल्लल्लाहु अलैहि वसल्लम, रज़ियल्लाहु अन्हु).
3. Keep the meaning and tone faithful; do NOT add extra commentary or disclaimers that were not in the input.
4. Output ONLY the Hindi Devanagari version.`;

        for (let i = 0; i < candidateModels.length; i += 1) {
          const modelId = candidateModels[i];
          const modelController = new AbortController();
          const modelTimer = setTimeout(
            () =>
              modelController.abort(
                new Error(`AI Assistant translate_hi ${modelId} timed out`)
              ),
            AI_ASSISTANT_TIMEOUT_MS
          );
          try {
            response = await ai.models.generateContent({
              model: modelId,
              contents: [{ role: 'user', parts: [{ text: textToTranslate }] }],
              config: {
                systemInstruction: translateInstruction,
                httpOptions: {
                  timeout: AI_ASSISTANT_TIMEOUT_MS,
                  retryOptions: { attempts: 1 },
                },
                abortSignal: modelController.signal,
              },
            });
            usedModel = modelId;
            break;
          } catch (modelErr) {
            if (isQuotaExhaustedError(modelErr)) {
              lastModelErr = modelErr;
              sawQuotaError = true;
              quotaCooldownUntilByModel.set(
                modelId,
                Date.now() + parseRetryDelayMs(modelErr)
              );
              continue;
            }
            if (isRetryableModelFallbackError(modelErr)) {
              lastModelErr = modelErr;
              if (isModelNotFoundError(modelErr)) {
                permanentlyUnavailableModels.add(modelId.toLowerCase());
                cachedFlashModels = null;
                if (
                  !addedPreferredFallback &&
                  requestedPreferredModel &&
                  !candidateModels.includes(requestedPreferredModel)
                ) {
                  addedPreferredFallback = true;
                  candidateModels.push(
                    ...filterHealthyCandidateModels([requestedPreferredModel])
                  );
                }
              }
              continue;
            }
            throw modelErr;
          } finally {
            clearTimeout(modelTimer);
          }
        }

        const translated = (response?.text ?? '').trim();
        if (!response || !translated) {
          const isQuota = Boolean(
            sawQuotaError || (lastModelErr && isQuotaExhaustedError(lastModelErr))
          );
          res.json({
            reply: isQuota ? AI_ASSISTANT_QUOTA_HINGLISH_MESSAGE : '',
            model: null,
            quotaFallback: true,
            fallbackReason: isQuota ? 'quota_exhausted' : 'model_unavailable',
          });
          return;
        }

        res.json({
          reply: translated,
          model: usedModel,
          quotaFallback: false,
        });
      } catch (err) {
        console.error(
          '[ai-assistant/translate_hi] Error:',
          err instanceof Error ? err.message : String(err)
        );
        res.json({
          reply: '',
          model: null,
          quotaFallback: true,
          fallbackReason: 'translate_error',
        });
      }
      return;
    }

    const rawImageBase64 =
      typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const rawImageMime =
      typeof body.imageMimeType === 'string'
        ? body.imageMimeType.trim().toLowerCase()
        : '';

    const ALLOWED_SCAN_MIMES = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);

    let inlineScanImage: { data: string; mimeType: string } | null = null;
    if (rawImageBase64) {
      if (rawImageBase64.length > 2_200_000) {
        res.status(400).json({
          error: 'Scanned image exceeds size limit. Please try a clearer crop.',
        });
        return;
      }

      const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(
        rawImageBase64
      );
      const resolvedMime = dataUrlMatch
        ? dataUrlMatch[1].toLowerCase()
        : rawImageMime || 'image/jpeg';
      const cleanedData = (dataUrlMatch ? dataUrlMatch[2] : rawImageBase64).replace(
        /\s+/g,
        ''
      );

      if (!ALLOWED_SCAN_MIMES.has(resolvedMime) || !cleanedData) {
        res.status(400).json({
          error: 'Unsupported image format. Please use JPG, PNG, or WebP.',
        });
        return;
      }

      inlineScanImage = {
        mimeType: resolvedMime,
        data: cleanedData,
      };
    }

    const safeQrTexts = Array.isArray(body.decodedQrTexts)
      ? body.decodedQrTexts
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().slice(0, 500))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const rawMessage =
      typeof body.message === 'string' ? body.message.trim().slice(0, 1200) : '';
    const message =
      rawMessage ||
      (inlineScanImage
        ? mode === 'deen'
          ? 'Is photo / text / ayat ko padhkar aasaan Hinglish mein samjhayein.'
          : 'Is photo / notice / QR ko padhkar aasaan Hinglish mein samjhayein.'
        : '');

    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const safeHistory = rawHistory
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
        content: turn.content.trim().slice(0, 1200),
      }));

    const rawSnippets =
      mode === 'deen' && Array.isArray(body.contextSnippets)
        ? body.contextSnippets
        : [];
    const safeSnippets = rawSnippets
      .filter(
        (s): s is AiAssistantContextSnippetPayload =>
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
          typeof s.title === 'string' ? s.title.trim().slice(0, 120) : undefined,
        text: s.text!.trim().slice(0, 600),
      }));

    const ai = getGeminiClient();
    if (!ai) {
      res.json({
        reply: buildAiAssistantFallbackReply(mode, 'missing_api_key'),
        model: null,
        quotaFallback: true,
        fallbackReason: 'missing_api_key',
      });
      return;
    }

    try {
      const candidateModels = Array.from(
        new Set(filterHealthyCandidateModels([...AI_ASSISTANT_PREFERRED_MODELS]))
      );

      if (candidateModels.length === 0) {
        res.json({
          reply: buildAiAssistantFallbackReply(mode, 'quota_exhausted'),
          model: null,
          quotaFallback: true,
          fallbackReason: 'quota_exhausted',
        });
        return;
      }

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
  2. STRICTLY AVOID alarming language, worst-case disease names, frightening complications, or dramatic warnings (never mention life-threatening illnesses, organ failure, cancer, etc. for routine or borderline variations).
  3. Explain simply in everyday language (matching the user's exact script) what the test parameter generally measures or what the medicine is commonly used for.
  4. Reassure the user gently that small or mild variations (like slightly low hemoglobin, mild vitamin deficiency, or borderline sugar) are very common, everyday things, easily manageable, and routinely treated by doctors with simple care or diet.
  5. NEVER recommend starting, stopping, or changing any medicine dose on their own—warmly remind them to show the report or medicine to their doctor, who knows the best treatment for them.`;

      const includeMedicalGuidance =
        mode === 'general' &&
        (Boolean(inlineScanImage) || isMedicalGeneralQueryServer(message));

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
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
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

      const contents = [
        ...safeHistory.map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        })),
        {
          role: 'user',
          parts: latestUserParts,
        },
      ];

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let usedModel: string | null = null;
      let lastModelErr: unknown = null;
      let sawQuotaError = false;
      let addedPreferredFallback = false;

      for (let i = 0; i < candidateModels.length; i += 1) {
        const modelId = candidateModels[i];
        const modelController = new AbortController();
        const modelTimer = setTimeout(
          () =>
            modelController.abort(
              new Error(`AI Assistant ${modelId} timed out`)
            ),
          AI_ASSISTANT_TIMEOUT_MS
        );
        try {
          response = await ai.models.generateContent({
            model: modelId,
            contents,
            config: {
              systemInstruction,
              httpOptions: {
                timeout: AI_ASSISTANT_TIMEOUT_MS,
                retryOptions: { attempts: 1 },
              },
              abortSignal: modelController.signal,
            },
          });
          usedModel = modelId;
          break;
        } catch (modelErr) {
          if (isQuotaExhaustedError(modelErr)) {
            lastModelErr = modelErr;
            sawQuotaError = true;
            quotaCooldownUntilByModel.set(
              modelId,
              Date.now() + parseRetryDelayMs(modelErr)
            );
            continue;
          }
          if (isRetryableModelFallbackError(modelErr)) {
            lastModelErr = modelErr;
            if (isModelNotFoundError(modelErr)) {
              permanentlyUnavailableModels.add(modelId.toLowerCase());
              cachedFlashModels = null;
              if (
                !addedPreferredFallback &&
                requestedPreferredModel &&
                !candidateModels.includes(requestedPreferredModel)
              ) {
                addedPreferredFallback = true;
                candidateModels.push(
                  ...filterHealthyCandidateModels([requestedPreferredModel])
                );
              }
            }
            continue;
          }
          throw modelErr;
        } finally {
          clearTimeout(modelTimer);
        }
      }

      if (!response) {
        const reason =
          sawQuotaError || (lastModelErr && isQuotaExhaustedError(lastModelErr))
            ? 'quota_exhausted'
            : 'model_unavailable';
        res.json({
          reply: buildAiAssistantFallbackReply(mode, reason),
          model: null,
          quotaFallback: true,
          fallbackReason: reason,
        });
        return;
      }

      const replyText = (response.text ?? '').trim();
      if (!replyText) {
        res.json({
          reply: buildAiAssistantFallbackReply(mode, 'model_unavailable'),
          model: null,
          quotaFallback: true,
          fallbackReason: 'empty_response',
        });
        return;
      }

      res.json({
        reply: replyText,
        model: usedModel,
        quotaFallback: false,
      });
    } catch (err) {
      console.error(
        '[ai-assistant] Falling back due to error:',
        err instanceof Error ? err.message : String(err)
      );
      res.json({
        reply: buildAiAssistantFallbackReply(mode, 'error'),
        model: null,
        quotaFallback: true,
        fallbackReason: 'assistant_error',
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // HMR is disabled in AI Studio preview; serve Vite client helpers without opening a failing HMR WebSocket
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
let lastInsertedStyle;

export class ErrorOverlay extends HTMLElement {}

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const sendInjectedProdHtml = (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        res.status(404).send('Build output not found.');
        return;
      }
      const config = getFirebaseClientConfig();
      const rawHtml = fs.readFileSync(indexFile, 'utf8');
      const inlineScript = `<script>window.__FIREBASE_CONFIG__ = ${JSON.stringify(config)};</script>`;
      const injectedHtml = rawHtml.includes('</head>')
        ? rawHtml.replace('</head>', `    ${inlineScript}\n  </head>`)
        : `${inlineScript}\n${rawHtml}`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(injectedHtml);
    };

    app.get(['/', '/index.html'], sendInjectedProdHtml);
    app.use(express.static(distDir, { index: false }));
    app.get('*', sendInjectedProdHtml);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Family Deen Chat server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Family Deen Chat server:', err);
  process.exit(1);
});
