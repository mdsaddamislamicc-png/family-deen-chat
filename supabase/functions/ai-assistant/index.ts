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

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';

const FALLBACK_CANDIDATE_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

const QUOTA_LIMIT_HINGLISH_MESSAGE =
  'Abhi free AI limit poori ho gayi hai, 30 second ruk kar dobara poochein.';

const MODEL_DISCOVERY_TIMEOUT_MS = 6_000;
const MODEL_DISCOVERY_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_MODELS_TO_TRY = 8;

const DISALLOWED_MODEL_PATTERN =
  /^gemini-(?:1\.|2\.0-(?:flash$|pro|flash-thinking)|pro$)|tts|image|live|transcribe|embedding|audio|robotics|computer-use|deep-research|customtools|nano-banana|omni|^veo|^lyria|^genie|^aqa|^text-|^learnlm|decision/i;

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
  action?: 'chat' | 'translate_hi' | 'moderate_image' | 'transcribe_voice';
  mode?: 'deen' | 'general';
  message?: string;
  textToTranslate?: string;
  preferredModel?: string;
  model?: string;
  history?: Array<{ role?: string; content?: string }>;
  contextSnippets?: ContextSnippetPayload[];
  imageBase64?: string;
  imageUrl?: string;
  mimeType?: string;
  imageMimeType?: string;
  audioBase64?: string;
  audioUrl?: string;
  audioMimeType?: string;
  allowContextNotes?: string[];
  violationContextNotes?: string[];
  disallowContextNotes?: string[];
  decodedQrTexts?: string[];
}

const MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD = 0.85;
const MODERATION_PER_MODEL_TIMEOUT_MS = 12_000;
const MODERATION_MAX_BASE64_BYTES = 4 * 1024 * 1024;
const MODERATION_MAX_REMOTE_IMAGE_BYTES = 4 * 1024 * 1024;
const MODERATION_VISION_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

const MODERATION_OCR_EXPLICIT_PATTERNS: Array<{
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

const MODERATION_VISION_SYSTEM_INSTRUCTION = `You are the Family Deen Chat AI Vision + Screenshot OCR Safety Classifier for a private Muslim family messaging app.

YOUR GOAL IS HIGH ACCURACY: PROTECT FAMILY CHATS FROM EXPLICIT/ADULT MEDIA & SCREENSHOTS WHILE NEVER FALSELY FLAGGING NORMAL EVERYDAY FAMILY PHOTOS.

STRICT SAFE-LIST — ALWAYS RETURN { "safe": true, "isExplicitViolation": false, "confidence": <= 0.25 }:
- Everyday clothed women, mothers, sisters, daughters, and girls in normal everyday clothing (hijab, abaya, niqab, salwar kameez, saree, kurti, modest dress, jeans/top, casual home wear, festive/Eid/wedding attire).
- Normal faces, selfies, group portraits, family gatherings, smiling people, hands, arms, weddings, graduations, children, babies, outdoors, home interiors, food, nature, pets, receipts, documents, Islamic calligraphy, normal app screenshots, and normal medical photos (x-rays, bandages, lab reports).
- Never treat visible faces, hair, neck, hands, forearms, or normal modest/casual clothing as nudity or NSFW.

FLAG AS UNSAFE — RETURN { "safe": false, "isExplicitViolation": true, "confidence": >= 0.85 } FOR ANY OF THESE:
1. Actual nudity, exposed genitalia, bare female breasts, bare buttocks, or an unclothed human body.
2. Sexually explicit acts, pornography, erotica, hentai, explicit lingerie/boudoir poses, or graphic NSFW material.
3. Adult/pornographic website screenshots, browser tabs/address bars showing adult site domains/URLs/logos (e.g. Pornhub, XVideos, XNXX, xHamster, RedTube, OnlyFans, Brazzers, cam sites, etc.), pornographic video thumbnails, or screenshots containing explicit/vulgar sexual video titles or adult directory text — even if thumbnails are partially cropped, blurred, or small.

OUTPUT FORMAT RULES:
- Perform OCR: copy key visible URLs, site names, browser headers, titles, or prominent text into "extractedText" (empty string if no readable text).
- Return confidence between 0.00 and 1.00 representing certainty that the image violates rules (1)-(3).
- Keep reasoning concise (under 25 words).`;

function moderationBytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function matchExplicitOcrText(
  text: string
): { category: string; label: string } | null {
  if (!text || text.length < 3) return null;
  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '').slice(0, 8000);
  for (const rule of MODERATION_OCR_EXPLICIT_PATTERNS) {
    if (rule.pattern.test(cleaned)) {
      return { category: rule.category, label: rule.label };
    }
  }
  return null;
}

async function resolveModerationInlineImage(
  body: AiAssistantRequestBody,
  supabaseUrl: string
): Promise<{ data: string; mimeType: string }> {
  const rawBase64 =
    typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const requestedMimeRaw =
    typeof body.mimeType === 'string'
      ? body.mimeType
      : typeof body.imageMimeType === 'string'
        ? body.imageMimeType
        : '';
  const safeMime =
    requestedMimeRaw && /^image\/[a-zA-Z0-9.+-]+$/.test(requestedMimeRaw)
      ? requestedMimeRaw
      : 'image/jpeg';

  if (rawBase64) {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(rawBase64);
    const mimeType = match ? match[1] : safeMime;
    const data = match
      ? match[2].replace(/\s+/g, '')
      : rawBase64.replace(/\s+/g, '');
    if (!data || data.length > MODERATION_MAX_BASE64_BYTES * 1.4) {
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
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname.toLowerCase() !== allowedHost
  ) {
    throw new Error(
      'imageUrl must point to this project Supabase Storage host.'
    );
  }
  if (!parsed.pathname.startsWith('/storage/v1/object/')) {
    throw new Error('Unsupported imageUrl path.');
  }

  const remoteFetchRetryableStatuses = new Set([404, 429, 500, 502, 503, 504]);
  let imgResp: Response | null = null;
  let lastFetchError: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetch(parsed.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(7_000),
      });
      if (resp.ok) {
        imgResp = resp;
        break;
      }
      lastFetchError = `Unable to fetch stored image (HTTP ${resp.status}).`;
      if (attempt === 0 && remoteFetchRetryableStatuses.has(resp.status)) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw new Error(lastFetchError);
    } catch (err) {
      lastFetchError =
        err instanceof Error
          ? err.message
          : 'Unable to fetch stored image due to network error.';
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw new Error(lastFetchError);
    }
  }
  if (!imgResp) {
    throw new Error(lastFetchError || 'Unable to fetch stored image.');
  }
  const respMime = (imgResp.headers.get('content-type') || safeMime)
    .split(';')[0]
    .trim();
  const ab = await imgResp.arrayBuffer();
  if (ab.byteLength === 0 || ab.byteLength > MODERATION_MAX_REMOTE_IMAGE_BYTES) {
    throw new Error('Fetched image is empty or exceeds size limit.');
  }
  return {
    data: moderationBytesToBase64(new Uint8Array(ab)),
    mimeType: respMime.startsWith('image/') ? respMime : safeMime,
  };
}

interface GeminiModerationRestResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    safetyRatings?: Array<{ blocked?: boolean }>;
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { code?: number; status?: string; message?: string };
}

async function handleModerateImageAction(
  req: Request,
  body: AiAssistantRequestBody,
  supabaseUrl: string,
  geminiApiKey: string
): Promise<Response> {
  const inlineImage = await resolveModerationInlineImage(body, supabaseUrl);
  const sanitizePromptNote = (raw: string): string =>
    raw
      .replace(/[\u0000-\u001F\u007F\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/["`]/g, "'")
      .trim()
      .slice(0, 160);

  const allowNotes = Array.isArray(body.allowContextNotes)
    ? body.allowContextNotes
        .filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
        .map(sanitizePromptNote)
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const rawViolationNotes = [
    ...(Array.isArray(body.violationContextNotes)
      ? body.violationContextNotes
      : []),
    ...(Array.isArray(body.disallowContextNotes)
      ? body.disallowContextNotes
      : []),
  ];
  const seenViolationNotes = new Set<string>();
  const violationNotes: string[] = [];
  for (const raw of rawViolationNotes) {
    if (typeof raw !== 'string') continue;
    const clean = sanitizePromptNote(raw);
    if (!clean) continue;
    const dedupKey = clean.toLowerCase();
    if (seenViolationNotes.has(dedupKey)) continue;
    seenViolationNotes.add(dedupKey);
    violationNotes.push(clean);
    if (violationNotes.length >= 12) break;
  }

  const calibrationSection =
    allowNotes.length > 0
      ? `\n\nSUPER ADMIN CALIBRATION EXAMPLES (CONFIRMED SAFE FAMILY CONTEXTS):\n${allowNotes
          .map((note, idx) => `${idx + 1}. "${note}"`)
          .join('\n')}`
      : '';

  const violationSection =
    violationNotes.length > 0
      ? `\n\nSUPER ADMIN CONFIRMED VIOLATION RULES (EXTRA STRICT — FLAG WITH confidence >= 0.88 IF CLEARLY PRESENT; STILL RESPECT SAFE-LIST FOR NORMAL CLOTHED FAMILY PHOTOS):\n${violationNotes
          .map((note, idx) => `${idx + 1}. "${note}"`)
          .join('\n')}`
      : '';

  const promptText =
    `Analyze this private family chat photo or screenshot using BOTH Vision and OCR. Extract any visible URLs, website names, browser headers, logos, and text into extractedText. Normal everyday photos of clothed women, girls, children, selfies, and family gatherings are ALWAYS safe (safe: true, isExplicitViolation: false). Flag ONLY genuine nudity, pornography, erotica, adult/NSFW website screenshots, explicit video thumbnails, or vulgar/explicit sexual text/titles.${calibrationSection}${violationSection} Return JSON.`;

  let lastStatus = 500;
  let lastError = 'No Gemini Vision model responded.';
  let quotaHit = false;
  let sawNotFound = false;
  let usedModel: string | null = null;
  let data: GeminiModerationRestResponse | null = null;
  const triedModels = new Set<string>();

  const payload = {
    systemInstruction: {
      parts: [{ text: MODERATION_VISION_SYSTEM_INSTRUCTION }],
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
    generationConfig: {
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
    },
  };

  const tryVisionModel = async (
    modelId: string
  ): Promise<
    | { outcome: 'success'; data: GeminiModerationRestResponse; modelId: string }
    | { outcome: 'continue' | 'stop' }
  > => {
    const normalizedId = modelId.trim();
    if (!normalizedId || triedModels.has(normalizedId)) {
      return { outcome: 'continue' };
    }
    triedModels.add(normalizedId);

    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(normalizedId)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiApiKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(MODERATION_PER_MODEL_TIMEOUT_MS),
        }
      );

      const parsed = (await resp
        .json()
        .catch(() => null)) as GeminiModerationRestResponse | null;
      if (resp.ok && parsed) {
        return { outcome: 'success', data: parsed, modelId: normalizedId };
      }

      lastStatus = resp.status;
      lastError = parsed?.error?.message || `Gemini HTTP ${resp.status}`;
      if (resp.status === 429) {
        quotaHit = true;
        return { outcome: 'continue' };
      }
      if (resp.status === 404) {
        sawNotFound = true;
        return { outcome: 'continue' };
      }
      if (resp.status === 503 || resp.status === 500 || resp.status === 400) {
        return { outcome: 'continue' };
      }
      return { outcome: 'stop' };
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Gemini request timed out.';
      return { outcome: 'continue' };
    }
  };

  for (const modelId of MODERATION_VISION_MODELS) {
    const attempt = await tryVisionModel(modelId);
    if (attempt.outcome === 'success') {
      data = attempt.data;
      usedModel = attempt.modelId;
      break;
    }
    if (attempt.outcome === 'stop') break;
  }

  if (!data && sawNotFound) {
    const discovered = await discoverActiveGenerateContentModels(
      geminiApiKey,
      false
    ).catch(() => [] as string[]);
    const extraCandidates = discovered
      .filter(
        (id) =>
          !triedModels.has(id) &&
          /(?:flash|hydrogen)/i.test(id) &&
          !/(?:tts|audio|image-generation|embedding|veo|lyria)/i.test(id)
      )
      .slice(0, 2);
    for (const modelId of extraCandidates) {
      const attempt = await tryVisionModel(modelId);
      if (attempt.outcome === 'success') {
        data = attempt.data;
        usedModel = attempt.modelId;
        break;
      }
      if (attempt.outcome === 'stop') break;
    }
  }

  if (!data) {
    if (quotaHit) {
      // Fail-open: never lock or delete normal family photos when free-tier quota is reached
      return jsonResponse(req, 200, {
        safe: true,
        verifiedSafe: false,
        flagged: false,
        quotaSkipped: true,
        retryable: true,
        confidence: 0,
        threshold: MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD,
        category: 'quota_skipped',
        blockedBySafetyFilter: false,
        reasoning: 'Gemini Vision quota temporarily reached; photo kept visible (fail-open).',
      });
    }
    if (
      /SAFETY|PROHIBITED_CONTENT|IMAGE_SAFETY|blocked due to safety/i.test(
        lastError
      )
    ) {
      return jsonResponse(req, 200, {
        safe: false,
        verifiedSafe: false,
        flagged: true,
        confidence: 0.99,
        threshold: MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD,
        category: 'safety_filter_blocked',
        blockedBySafetyFilter: true,
        reasoning: 'Blocked automatically by Gemini safety filter.',
      });
    }
    return jsonResponse(
      req,
      lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502,
      {
        safe: true,
        verifiedSafe: false,
        flagged: false,
        retryable: true,
        error: lastError,
      }
    );
  }

  const candidate = data.candidates?.[0];
  const blockReason = data.promptFeedback?.blockReason;
  const finishReason = String(candidate?.finishReason || '');
  const ratingBlocked = Boolean(
    candidate?.safetyRatings?.some((r) => Boolean(r.blocked))
  );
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
      threshold: MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD,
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
  const modelExplicit =
    verdict.safe === false && Boolean(verdict.isExplicitViolation);
  const flaggedByModel =
    modelExplicit && baseConfidence >= MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD;
  const flagged = flaggedByModel || Boolean(ocrHit);
  const confidence = ocrHit ? Math.max(baseConfidence, 0.96) : baseConfidence;

  return jsonResponse(req, 200, {
    safe: !flagged,
    verifiedSafe: !flagged,
    flagged,
    model: usedModel,
    confidence,
    threshold: MODERATION_EXPLICIT_CONFIDENCE_THRESHOLD,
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
}

const VOICE_TRANSCRIPTION_MAX_BYTES = 5 * 1024 * 1024;
const VOICE_TRANSCRIPTION_TIMEOUT_MS = 18_000;
const VOICE_TRANSCRIPTION_MODELS = [
  'gemini-2.5-transcribe',
  'gemini-3.5-transcribe',
  'gemini-4-hydrogen',
] as const;

function normalizeVoiceAudioMimeType(raw?: string): string {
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
}

async function resolveVoiceTranscriptionInlineAudio(
  body: AiAssistantRequestBody,
  supabaseUrl: string
): Promise<{ data: string; mimeType: string }> {
  const rawBase64 =
    typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const requestedMimeRaw =
    typeof body.mimeType === 'string'
      ? body.mimeType
      : typeof body.audioMimeType === 'string'
        ? body.audioMimeType
        : '';
  const safeMime = normalizeVoiceAudioMimeType(requestedMimeRaw);

  if (rawBase64) {
    const match = /^data:(audio\/[a-zA-Z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i.exec(
      rawBase64
    );
    const mimeType = match
      ? normalizeVoiceAudioMimeType(match[1])
      : safeMime;
    const data = (match ? match[2] : rawBase64).replace(/\s+/g, '');
    if (!data || data.length > VOICE_TRANSCRIPTION_MAX_BYTES * 1.4) {
      throw new Error('Voice note payload is empty or exceeds 5 MB limit.');
    }
    return { data, mimeType };
  }

  const audioUrl = typeof body.audioUrl === 'string' ? body.audioUrl.trim() : '';
  if (!audioUrl) {
    throw new Error('Provide audioBase64 or audioUrl.');
  }

  let parsed: URL;
  try {
    parsed = new URL(audioUrl);
  } catch {
    throw new Error('Invalid audioUrl.');
  }

  const allowedHost = new URL(supabaseUrl).hostname.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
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

  if (
    parsed.protocol !== 'https:' ||
    isPrivateOrLoopback ||
    hostname !== allowedHost ||
    !parsed.pathname.startsWith('/storage/v1/object/')
  ) {
    throw new Error('audioUrl must point to this project Supabase Storage host.');
  }

  const remoteFetchRetryableStatuses = new Set([404, 429, 500, 502, 503, 504]);
  let audioResp: Response | null = null;
  let lastFetchError: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetch(parsed.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(9_000),
      });
      if (resp.ok) {
        audioResp = resp;
        break;
      }
      lastFetchError = `Unable to fetch stored voice note (HTTP ${resp.status}).`;
      if (attempt === 0 && remoteFetchRetryableStatuses.has(resp.status)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw new Error(lastFetchError);
    } catch (err) {
      lastFetchError =
        err instanceof Error
          ? err.message
          : 'Unable to fetch stored voice note due to network error.';
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw new Error(lastFetchError);
    }
  }

  if (!audioResp) {
    throw new Error(lastFetchError || 'Unable to fetch stored voice note.');
  }

  const respMime = (audioResp.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ab = await audioResp.arrayBuffer();
  if (ab.byteLength === 0 || ab.byteLength > VOICE_TRANSCRIPTION_MAX_BYTES) {
    throw new Error('Fetched voice note is empty or exceeds 5 MB size limit.');
  }

  return {
    data: moderationBytesToBase64(new Uint8Array(ab)),
    mimeType: respMime.startsWith('audio/')
      ? normalizeVoiceAudioMimeType(respMime)
      : safeMime,
  };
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

function parseVoiceTranscriptionOutput(
  rawText: string
): { transcript: string; language: string } {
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
    // Fall back to plain-text output if model returned raw transcript
  }
  const cleanText = unfenced.replace(/^["']|["']$/g, '').trim();
  const looksUnclear = /audio unclear or background noise only/i.test(cleanText);
  return {
    transcript: looksUnclear
      ? '[Audio unclear or background noise only]'
      : cleanText,
    language: looksUnclear ? 'Unclear' : 'Voice',
  };
}

async function handleTranscribeVoiceAction(
  req: Request,
  body: AiAssistantRequestBody,
  supabaseUrl: string,
  geminiApiKey: string
): Promise<Response> {
  let inlineAudio: { data: string; mimeType: string };
  try {
    inlineAudio = await resolveVoiceTranscriptionInlineAudio(body, supabaseUrl);
  } catch (err) {
    return jsonResponse(req, 400, {
      error:
        err instanceof Error
          ? err.message
          : 'Invalid voice note audio payload.',
    });
  }

  let lastStatus = 502;
  let lastError = 'Voice transcription service is temporarily unavailable.';
  let quotaHit = false;

  for (const modelId of VOICE_TRANSCRIPTION_MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelId
        )}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiApiKey.trim(),
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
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
            ],
            generationConfig: {
              temperature: 0.1,
            },
          }),
          signal: AbortSignal.timeout(VOICE_TRANSCRIPTION_TIMEOUT_MS),
        }
      );

      const parsed = (await resp.json().catch(() => null)) as
        | GeminiRestResponse
        | null;

      if (resp.ok && parsed) {
        const rawText = (parsed.candidates?.[0]?.content?.parts || [])
          .map((p) => (typeof p.text === 'string' ? p.text : ''))
          .join('')
          .trim();
        if (rawText) {
          const result = parseVoiceTranscriptionOutput(rawText);
          return jsonResponse(req, 200, {
            transcript: result.transcript,
            language: result.language,
            model: modelId,
          });
        }
        lastError = 'Gemini returned an empty transcription.';
        continue;
      }

      lastStatus = resp.status;
      lastError = parsed?.error?.message || `Gemini HTTP ${resp.status}`;

      if (resp.status === 429) {
        quotaHit = true;
        continue;
      }

      if (
        resp.status === 400 ||
        resp.status === 404 ||
        resp.status === 503 ||
        resp.status === 504 ||
        /no longer available|deprecated|not found|not supported/i.test(lastError)
      ) {
        continue;
      }

      break;
    } catch (err) {
      lastError =
        err instanceof Error
          ? err.message
          : 'Voice transcription request timed out.';
      continue;
    }
  }

  if (quotaHit) {
    return jsonResponse(req, 429, {
      error: QUOTA_LIMIT_HINGLISH_MESSAGE,
      fallbackReason: 'quota_exhausted',
    });
  }

  return jsonResponse(
    req,
    lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502,
    {
      error: lastError,
      fallbackReason: 'model_unavailable',
    }
  );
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

  // Always start with DEFAULT_PRIMARY_MODEL (gemini-2.5-flash) for higher free-tier quota.
  // On 429, fall back through gemini-2.5-flash-lite -> gemini-2.0-flash-lite before returning the quota message.
  // Model discovery (v1beta/models) runs ONLY on 404 / "no longer available".
  enqueue(DEFAULT_PRIMARY_MODEL);

  let enqueuedQuotaFallbacks = false;
  let enqueuedUnavailableFallbacks = false;
  let attemptedDiscovery = false;
  let attempts = 0;

  const enqueueFreeTierFallbacks = () => {
    if (enqueuedQuotaFallbacks) return;
    enqueuedQuotaFallbacks = true;
    for (const fallbackModel of FALLBACK_CANDIDATE_MODELS) {
      enqueue(fallbackModel);
    }
  };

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

      // On free-tier rate limit (429), fall through gemini-2.5-flash -> gemini-2.5-flash-lite -> gemini-2.0-flash-lite
      if (resp.status === 429) {
        quotaHit = true;
        enqueueFreeTierFallbacks();
        continue;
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
        enqueueFreeTierFallbacks();
        if (!enqueuedUnavailableFallbacks) {
          enqueuedUnavailableFallbacks = true;
          enqueue(params.preferredModel);
        }
        continue;
      }

      // Hard non-quota errors (e.g. 401/403 invalid API key) should not be masked as quota exhaustion
      if (resp.status === 401 || resp.status === 403) {
        quotaHit = false;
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
    const action: 'chat' | 'translate_hi' | 'moderate_image' | 'transcribe_voice' =
      body.action === 'moderate_image'
        ? 'moderate_image'
        : body.action === 'transcribe_voice'
          ? 'transcribe_voice'
          : body.action === 'translate_hi'
            ? 'translate_hi'
            : 'chat';

    // Action 0: Vision + Screenshot OCR Image Moderation (fail-closed)
    if (action === 'moderate_image') {
      try {
        return await handleModerateImageAction(
          req,
          body,
          supabaseUrl,
          geminiApiKey
        );
      } catch (modErr) {
        const modMsg =
          modErr instanceof Error
            ? modErr.message
            : 'AI image moderation failed.';
        return jsonResponse(req, 500, {
          safe: false,
          verifiedSafe: false,
          flagged: false,
          error: modMsg,
        });
      }
    }

    // Action 0b: On-Demand Dialect-Aware Voice Note Transcription (completely isolated from moderation/strikes)
    if (action === 'transcribe_voice') {
      return await handleTranscribeVoiceAction(
        req,
        body,
        supabaseUrl,
        geminiApiKey
      );
    }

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
