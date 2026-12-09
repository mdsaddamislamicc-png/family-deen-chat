// Supabase Edge Function: send-push
// Deploy with:
//   supabase functions deploy send-push --no-verify-jwt
//   supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
//
// Caller authentication is verified server-side against Supabase Auth (/auth/v1/user)
// so both web PWA sessions and native Capacitor Android APK calls stay protected while
// keeping Firebase Admin credentials strictly on the server (never inside the APK bundle).

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
};

const DEFAULT_SUPABASE_URL = 'https://phwjkqscarbeykadtsyj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_ndJG4bbRjTgu4uYt4zWINA_F-y4BTZE';

const CALL_PUSH_DEDUP_TTL_MS = 90_000;
const sentCallPushIds = new Map<string, number>();

const SOS_VIBRATION_PATTERN = [
  800, 200, 800, 200, 800, 400, 1200, 200, 1200, 400, 800, 200, 800,
];
const CALL_VIBRATION_PATTERN = [500, 250, 500, 250, 500];

interface ServiceAccountConfig {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface CachedGoogleOAuthToken {
  accessToken: string;
  clientEmail: string;
  expiresAtMs: number;
}

let cachedOAuthToken: CachedGoogleOAuthToken | null = null;

interface SendPushRequestBody {
  action?: string;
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

function cleanJsonEnvValue(val: string | undefined): string {
  if (!val) return '';
  let trimmed = val.trim();
  while (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    if (trimmed.startsWith('"')) {
      try {
        const maybeParsed = JSON.parse(trimmed);
        if (typeof maybeParsed === 'string') {
          trimmed = maybeParsed.trim();
          continue;
        }
      } catch {
        // Fall through to strip mismatched outer quotes
      }
    }
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseServiceAccountFromEnv(): {
  config: ServiceAccountConfig | null;
  error: string | null;
  rawSecret: string;
} {
  const rawCandidate =
    cleanJsonEnvValue(Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON')) ||
    cleanJsonEnvValue(Deno.env.get('FIREBASE_SERVICE_ACCOUNT'));

  if (!rawCandidate) {
    return {
      config: null,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON missing in Supabase Edge Function Secrets',
      rawSecret: '',
    };
  }

  try {
    let rawJson = rawCandidate;
    if (!rawJson.startsWith('{') && !rawJson.startsWith('"')) {
      try {
        const decoded = atob(rawJson.replace(/\s+/g, '')).trim();
        if (decoded.startsWith('{')) {
          rawJson = decoded;
        }
      } catch {
        // Keep rawJson as-is if not base64
      }
    }

    let parsedUnknown: unknown = JSON.parse(rawJson);
    if (typeof parsedUnknown === 'string') {
      parsedUnknown = JSON.parse(cleanJsonEnvValue(parsedUnknown));
    }

    const parsed = parsedUnknown as Partial<ServiceAccountConfig> | null;
    if (
      !parsed ||
      typeof parsed.project_id !== 'string' ||
      typeof parsed.client_email !== 'string' ||
      typeof parsed.private_key !== 'string' ||
      !parsed.project_id.trim() ||
      !parsed.client_email.trim() ||
      !parsed.private_key.trim()
    ) {
      return {
        config: null,
        error:
          'FIREBASE_SERVICE_ACCOUNT_JSON is invalid (missing project_id, client_email, or private_key).',
        rawSecret: rawCandidate,
      };
    }

    return {
      config: {
        project_id: parsed.project_id.trim(),
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
      },
      error: null,
      rawSecret: rawCandidate,
    };
  } catch {
    return {
      config: null,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed as valid JSON.',
      rawSecret: rawCandidate,
    };
  }
}

function toBase64UrlBytes(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function toBase64UrlString(text: string): string {
  return toBase64UrlBytes(new TextEncoder().encode(text));
}

function pemToPkcs8Der(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!body) {
    throw new Error('Firebase service account private_key PEM is empty.');
  }
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getGoogleOAuthAccessToken(
  sa: ServiceAccountConfig
): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedOAuthToken &&
    cachedOAuthToken.clientEmail === sa.client_email &&
    cachedOAuthToken.expiresAtMs - 300_000 > nowMs
  ) {
    return cachedOAuthToken.accessToken;
  }

  const der = pemToPkcs8Der(sa.private_key);
  const signingKey = await crypto.subtle.importKey(
    'pkcs8',
    der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const headerSegment = toBase64UrlString(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' })
  );
  const claimSegment = toBase64UrlString(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    })
  );

  const unsignedJwt = `${headerSegment}.${claimSegment}`;
  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const signedJwt = `${unsignedJwt}.${toBase64UrlBytes(
    new Uint8Array(signatureBuffer)
  )}`;

  const formBody = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: signedJwt,
  });

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
    signal: AbortSignal.timeout(8000),
  });

  const tokenJson = (await tokenResp.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenResp.ok || !tokenJson?.access_token) {
    const detail =
      tokenJson?.error_description ||
      tokenJson?.error ||
      `Google OAuth token exchange failed (HTTP ${tokenResp.status}).`;
    throw new Error(detail);
  }

  const expiresInSec =
    typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 60
      ? tokenJson.expires_in
      : 3600;

  cachedOAuthToken = {
    accessToken: tokenJson.access_token,
    clientEmail: sa.client_email,
    expiresAtMs: nowMs + expiresInSec * 1000,
  };

  return tokenJson.access_token;
}

async function signCallRejectToken(
  rawSecret: string,
  payload: {
    callId: string;
    senderId: string;
    receiverId: string;
    exp: number;
  }
): Promise<string> {
  const secretSeed = rawSecret || crypto.randomUUID();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(secretSeed)
  );
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const encodedPayload = toBase64UrlString(JSON.stringify(payload));
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    hmacKey,
    new TextEncoder().encode(encodedPayload)
  );
  return `${encodedPayload}.${toBase64UrlBytes(new Uint8Array(sigBuf))}`;
}

async function verifyCallerJwt(
  req: Request,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<{ ok: boolean; bearerToken: string; userId: string | null }> {
  const authHeader = req.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearerToken) {
    return { ok: false, bearerToken: '', userId: null };
  }

  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${bearerToken}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      return { ok: false, bearerToken, userId: null };
    }
    const caller = (await resp.json().catch(() => null)) as { id?: string } | null;
    return {
      ok: Boolean(caller?.id),
      bearerToken,
      userId: caller?.id || null,
    };
  } catch {
    return { ok: false, bearerToken, userId: null };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, 405, {
      sent: false,
      error: 'Method not allowed. Use POST.',
    });
  }

  const supabaseUrl = (
    Deno.env.get('SUPABASE_URL') || DEFAULT_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const supabaseAnonKey = (
    Deno.env.get('SUPABASE_ANON_KEY') || DEFAULT_SUPABASE_ANON_KEY
  ).trim();

  const auth = await verifyCallerJwt(req, supabaseUrl, supabaseAnonKey);
  if (!auth.ok || !auth.userId) {
    return jsonResponse(req, 401, {
      sent: false,
      error: 'Invalid or missing Supabase session token.',
    });
  }

  const { config: sa, error: saError, rawSecret } = parseServiceAccountFromEnv();

  let body: SendPushRequestBody;
  try {
    body = (await req.json()) as SendPushRequestBody;
  } catch {
    return jsonResponse(req, 400, {
      sent: false,
      error: 'Invalid JSON request body.',
    });
  }

  if (body?.action === 'health') {
    return jsonResponse(req, 200, {
      ok: true,
      via: 'supabase-edge-function',
      configured: Boolean(sa),
      adminConfigured: Boolean(sa),
      projectId: sa?.project_id || null,
      error: saError,
    });
  }

  if (!sa) {
    return jsonResponse(req, 200, {
      sent: false,
      configured: false,
      via: 'supabase-edge-function',
      error:
        saError ||
        'FIREBASE_SERVICE_ACCOUNT_JSON missing in Supabase Edge Function Secrets',
      reason:
        saError ||
        'FIREBASE_SERVICE_ACCOUNT_JSON missing in Supabase Edge Function Secrets',
    });
  }

  try {
    const receiverId =
      typeof body.receiverId === 'string' ? body.receiverId.trim() : '';
    if (!receiverId) {
      return jsonResponse(req, 400, {
        sent: false,
        configured: true,
        error: 'Missing receiverId.',
      });
    }

    const callerId = auth.userId || body.senderId || '';
    if (!callerId) {
      return jsonResponse(req, 401, {
        sent: false,
        error: 'Unable to resolve authenticated sender.',
      });
    }

    // 1. Fetch recipient FCM tokens via protected Supabase RPC
    const tokensResp = await fetch(
      `${supabaseUrl}/rest/v1/rpc/get_recipient_push_tokens`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${auth.bearerToken}`,
        },
        body: JSON.stringify({ p_recipient_id: receiverId }),
        signal: AbortSignal.timeout(6000),
      }
    );

    if (!tokensResp.ok) {
      const errText = await tokensResp.text().catch(() => '');
      return jsonResponse(req, 200, {
        sent: false,
        configured: true,
        via: 'supabase-edge-function',
        reason: errText.includes('get_recipient_push_tokens')
          ? 'Run Presence & Push Notifications SQL in Super Admin Dashboard first.'
          : 'No push tokens available for recipient.',
      });
    }

    const tokenRows = (await tokensResp.json().catch(() => [])) as Array<{
      token?: string;
    }>;
    const tokens = Array.from(
      new Set(
        (Array.isArray(tokenRows) ? tokenRows : [])
          .map((r) => (typeof r.token === 'string' ? r.token.trim() : ''))
          .filter(Boolean)
      )
    );

    if (tokens.length === 0) {
      return jsonResponse(req, 200, {
        sent: false,
        configured: true,
        deliveredCount: 0,
        via: 'supabase-edge-function',
        reason: 'Recipient has not enabled lock-screen push notifications yet.',
      });
    }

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
      eventType === 'call_cancel' || eventType === 'message' || isSafeCheckIn;

    const alertId = typeof body.alertId === 'string' ? body.alertId.trim() : '';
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
        return jsonResponse(req, 200, {
          sent: true,
          deduplicated: true,
          configured: true,
          deliveredCount: 0,
          via: 'supabase-edge-function',
        });
      }
    }

    const rejectToken =
      isIncomingCall && callId
        ? await signCallRejectToken(rawSecret, {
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
              ? 'Fi Amanillah • Safe Check-In Alert'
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

    const configuredAppUrl = (Deno.env.get('APP_URL') || '')
      .trim()
      .replace(/\/+$/, '');
    const defaultAppIconUrl = configuredAppUrl
      ? `${configuredAppUrl}/pwa-192x192.png`
      : '/pwa-192x192.png';
    const defaultBadgeUrl = configuredAppUrl
      ? `${configuredAppUrl}/notification-badge.png`
      : '/notification-badge.png';
    const resolvedSenderAvatar =
      senderAvatar && senderAvatar.startsWith('/') && configuredAppUrl
        ? `${configuredAppUrl}${senderAvatar}`
        : senderAvatar;

    // All values in FCM v1 `message.data` MUST be strings
    const dataPayload: Record<string, string> = {
      title,
      body: messageBody,
      senderId: callerId,
      receiverId,
      senderName,
      eventType,
      urgency: 'high',
      url: targetUrl,
    };

    if (resolvedSenderAvatar) dataPayload.senderAvatar = resolvedSenderAvatar;
    if (isSafeCheckIn) dataPayload.type = 'safe_checkin';
    else if (isIncomingCall) dataPayload.type = 'incoming_call';
    else if (eventType === 'call_cancel') dataPayload.type = 'call_cancel';
    if (messageId) dataPayload.messageId = messageId;
    if (urgentAlarm) dataPayload.urgentAlarm = 'true';
    if ((isSosEmergency || isSafeCheckIn) && alertId) dataPayload.alertId = alertId;
    if (isIncomingCall || eventType === 'call_cancel') {
      dataPayload.callId = callId;
      dataPayload.callType = callType;
    }
    if (rejectToken) dataPayload.rejectToken = rejectToken;

    const androidConfig: Record<string, unknown> = {
      priority: 'HIGH',
      ...(eventType === 'message' ? {} : { collapse_key: notificationTag }),
      ...(isIncomingCall
        ? { ttl: '120s' }
        : eventType === 'call_cancel'
          ? { ttl: '15s' }
          : isSosEmergency
            ? { ttl: '86400s' }
            : {}),
    };

    const webpushConfig: Record<string, unknown> = {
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
            fcm_options: {
              link: targetUrl,
            },
          }),
    };

    const googleAccessToken = await getGoogleOAuthAccessToken(sa);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
      sa.project_id
    )}/messages:send`;

    const sendResults = await Promise.allSettled(
      tokens.map(async (fcmToken, index) => {
        const resp = await fetch(fcmEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: fcmToken,
              data: dataPayload,
              android: androidConfig,
              webpush: webpushConfig,
            },
          }),
          signal: AbortSignal.timeout(8000),
        });

        if (resp.ok) {
          return { ok: true as const, index };
        }

        const errJson = (await resp.json().catch(() => null)) as {
          error?: {
            status?: string;
            message?: string;
            details?: Array<{ errorCode?: string }>;
          };
        } | null;

        const fcmErrorCode =
          errJson?.error?.details?.find((d) => typeof d.errorCode === 'string')
            ?.errorCode ||
          errJson?.error?.status ||
          `HTTP_${resp.status}`;
        const fcmErrorMsg =
          errJson?.error?.message || `FCM HTTP ${resp.status} delivery error`;

        return {
          ok: false as const,
          index,
          code: fcmErrorCode,
          message: fcmErrorMsg,
        };
      })
    );

    let deliveredCount = 0;
    const failedResponses: Array<{
      index: number;
      code: string;
      message: string;
    }> = [];

    sendResults.forEach((outcome, idx) => {
      if (outcome.status === 'fulfilled') {
        if (outcome.value.ok) {
          deliveredCount += 1;
        } else {
          failedResponses.push({
            index: outcome.value.index,
            code: outcome.value.code,
            message: outcome.value.message,
          });
        }
      } else {
        failedResponses.push({
          index: idx,
          code: 'NETWORK_ERROR',
          message:
            outcome.reason instanceof Error
              ? outcome.reason.message
              : 'FCM request failed',
        });
      }
    });

    if (eventType === 'call' && callId && deliveredCount > 0) {
      sentCallPushIds.set(callId, Date.now());
    }

    return jsonResponse(req, 200, {
      sent: deliveredCount > 0,
      configured: true,
      deliveredCount,
      failureCount: failedResponses.length,
      via: 'supabase-edge-function',
      ...(failedResponses.length > 0 ? { errors: failedResponses } : {}),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to dispatch push notification.';
    return jsonResponse(req, 500, {
      sent: false,
      configured: true,
      via: 'supabase-edge-function',
      error: message,
    });
  }
});
