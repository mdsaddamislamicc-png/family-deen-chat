import { ChatMessage, isDeletedMessage, supabase } from './supabase';

export const AUTO_REPLY_PREFIX = '🤖 [Auto-Reply]: ';
export const LEGACY_AUTO_REPLY_PREFIX = '🤖 Auto-Reply: ';
export const AUTO_REPLY_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per sender for text messages
export const AUTO_REPLY_CHAT_DELAY_MS = 2 * 60 * 1000; // 2 minutes unanswered delay
export const AUTO_REPLY_CALL_DEDUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours per callId
export const AUTO_REPLY_CALL_DEDUP_MAX = 120;
export const AUTO_REPLY_PEER_CALL_FALLBACK_GUARD_MS = 20 * 1000; // 20s guard for call-history bubbles without callId

export type AutoReplyTriggerReason =
  | 'missed'
  | 'declined'
  | 'timeout'
  | 'cancelled'
  | 'message';

export interface AutoReplyTriggerContext {
  callId?: string | null;
  reason?: AutoReplyTriggerReason;
}

export const AUTO_REPLY_PRESETS = [
  'Abhi kaam / duty par hoon, free hote hi call karunga',
  'Meeting mein hoon, baad mein baat karte hain',
  'Abhi so raha hoon',
] as const;

export interface AutoReplyConfig {
  enabled: boolean;
  message: string;
  availableBackAt: string;
  updatedAt: string;
}

export const DEFAULT_AUTO_REPLY_CONFIG: AutoReplyConfig = {
  enabled: false,
  message: AUTO_REPLY_PRESETS[0],
  availableBackAt: '',
  updatedAt: '',
};

const AUTO_REPLY_STORAGE_PREFIX = 'fdc_auto_reply_v1_';
const AUTO_REPLY_COOLDOWN_PREFIX = 'fdc_auto_reply_cooldown_v1_';
const AUTO_REPLY_CALL_DEDUP_PREFIX = 'fdc_auto_reply_calls_v1_';

// In-memory atomic guards so concurrent signaling paths (cancel_call, messages INSERT,
// decline handler, timeout) never double-send for the same callId, even without localStorage.
const inMemoryCallClaims = new Map<string, number>();
const inMemoryPeerCallReplyAt = new Map<string, number>();

export function normalizeAutoReplyConfig(
  raw: Partial<AutoReplyConfig> | null | undefined
): AutoReplyConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUTO_REPLY_CONFIG };
  }
  const message =
    typeof raw.message === 'string' && raw.message.trim()
      ? raw.message.trim().slice(0, 240)
      : AUTO_REPLY_PRESETS[0];
  const availableBackAt =
    typeof raw.availableBackAt === 'string'
      ? raw.availableBackAt.trim().slice(0, 60)
      : '';
  const updatedAt =
    typeof raw.updatedAt === 'string' ? raw.updatedAt : '';
  return {
    enabled: raw.enabled === true,
    message,
    availableBackAt,
    updatedAt,
  };
}

export function isAutoReplyMessageContent(content?: string | null): boolean {
  if (!content) return false;
  const trimmed = content.trim();
  return (
    trimmed.startsWith('🤖 [Auto-Reply]:') ||
    trimmed.startsWith('🤖 Auto-Reply:') ||
    trimmed.startsWith('[Auto-Reply]:') ||
    trimmed.startsWith('[Auto-Reply] ')
  );
}

export function stripAutoReplyPrefix(content?: string | null): string {
  if (!content) return '';
  return content
    .trim()
    .replace(/^(?:🤖\s*)?(?:\[Auto-Reply\]|Auto-Reply):?\s*/i, '')
    .trim();
}

export function formatAutoReplyMessage(config: AutoReplyConfig): string {
  const cleanMsg = config.message.trim() || AUTO_REPLY_PRESETS[0];
  const cleanBack = config.availableBackAt.trim();
  if (cleanBack) {
    return `${AUTO_REPLY_PREFIX}${cleanMsg} (Available back: ${cleanBack})`;
  }
  return `${AUTO_REPLY_PREFIX}${cleanMsg}`;
}

function readAutoReplyCallDedupMap(
  uid?: string | null,
  nowMs = Date.now()
): Record<string, number> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(
      `${AUTO_REPLY_CALL_DEDUP_PREFIX}${uid}`
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    const cutoff = nowMs - AUTO_REPLY_CALL_DEDUP_TTL_MS;
    for (const [key, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff) {
        clean[key] = ts;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeAutoReplyCallDedupMap(
  uid: string,
  map: Record<string, number>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    const trimmed = Object.fromEntries(entries.slice(0, AUTO_REPLY_CALL_DEDUP_MAX));
    window.localStorage.setItem(
      `${AUTO_REPLY_CALL_DEDUP_PREFIX}${uid}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // ignore storage errors
  }
}

function pruneInMemoryCallClaims(nowMs: number): void {
  const cutoff = nowMs - AUTO_REPLY_CALL_DEDUP_TTL_MS;
  for (const [k, ts] of inMemoryCallClaims.entries()) {
    if (ts <= cutoff) {
      inMemoryCallClaims.delete(k);
    }
  }
  if (inMemoryCallClaims.size > AUTO_REPLY_CALL_DEDUP_MAX) {
    const sorted = Array.from(inMemoryCallClaims.entries()).sort(
      (a, b) => a[1] - b[1]
    );
    const excess = sorted.length - AUTO_REPLY_CALL_DEDUP_MAX;
    for (let i = 0; i < excess; i += 1) {
      inMemoryCallClaims.delete(sorted[i][0]);
    }
  }
}

export function hasSentAutoReplyForCall(
  uid?: string | null,
  callId?: string | null,
  nowMs = Date.now()
): boolean {
  const cleanCallId = typeof callId === 'string' ? callId.trim() : '';
  if (!uid || !cleanCallId) return false;
  const compositeKey = `${uid}:${cleanCallId}`;
  const cutoff = nowMs - AUTO_REPLY_CALL_DEDUP_TTL_MS;
  const memTs = inMemoryCallClaims.get(compositeKey);
  if (typeof memTs === 'number' && memTs > cutoff) {
    return true;
  }
  const map = readAutoReplyCallDedupMap(uid, nowMs);
  return typeof map[cleanCallId] === 'number' && map[cleanCallId] > cutoff;
}

/**
 * Atomically checks and reserves a callId so the exact same missed/declined/timeout call
 * can NEVER send duplicate auto-replies across overlapping signal handlers.
 */
export function claimAutoReplyForCall(
  uid?: string | null,
  callId?: string | null,
  nowMs = Date.now()
): boolean {
  const cleanCallId = typeof callId === 'string' ? callId.trim() : '';
  if (!uid || !cleanCallId) return false;
  pruneInMemoryCallClaims(nowMs);
  if (hasSentAutoReplyForCall(uid, cleanCallId, nowMs)) {
    return false;
  }
  const compositeKey = `${uid}:${cleanCallId}`;
  inMemoryCallClaims.set(compositeKey, nowMs);
  const map = readAutoReplyCallDedupMap(uid, nowMs);
  map[cleanCallId] = nowMs;
  writeAutoReplyCallDedupMap(uid, map);
  return true;
}

/**
 * Releases a previously claimed callId if the Supabase message insert failed,
 * allowing a retry path to deliver the auto-reply.
 */
export function releaseAutoReplyCallClaim(
  uid?: string | null,
  callId?: string | null
): void {
  const cleanCallId = typeof callId === 'string' ? callId.trim() : '';
  if (!uid || !cleanCallId) return;
  inMemoryCallClaims.delete(`${uid}:${cleanCallId}`);
  const map = readAutoReplyCallDedupMap(uid);
  if (cleanCallId in map) {
    delete map[cleanCallId];
    writeAutoReplyCallDedupMap(uid, map);
  }
}

export function recordAutoReplySentForCallPeer(
  uid: string,
  peerId: string,
  nowMs = Date.now()
): void {
  if (!uid || !peerId) return;
  inMemoryPeerCallReplyAt.set(`${uid}:${peerId}`, nowMs);
}

export function hasRecentCallAutoReplyForPeer(
  uid: string,
  peerId: string,
  nowMs = Date.now(),
  windowMs = AUTO_REPLY_PEER_CALL_FALLBACK_GUARD_MS
): boolean {
  if (!uid || !peerId) return false;
  const last = inMemoryPeerCallReplyAt.get(`${uid}:${peerId}`);
  return typeof last === 'number' && nowMs - last < windowMs;
}

export function readLocalAutoReplyConfig(uid?: string | null): AutoReplyConfig {
  if (typeof window === 'undefined' || !uid) {
    return { ...DEFAULT_AUTO_REPLY_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(`${AUTO_REPLY_STORAGE_PREFIX}${uid}`);
    if (!raw) return { ...DEFAULT_AUTO_REPLY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AutoReplyConfig>;
    return normalizeAutoReplyConfig(parsed);
  } catch {
    return { ...DEFAULT_AUTO_REPLY_CONFIG };
  }
}

export function writeLocalAutoReplyConfig(
  uid: string,
  config: AutoReplyConfig
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      `${AUTO_REPLY_STORAGE_PREFIX}${uid}`,
      JSON.stringify(normalizeAutoReplyConfig(config))
    );
  } catch {
    // ignore storage errors
  }
}

export function readAutoReplyConfigFromUserMetadata(
  metadata: Record<string, unknown> | null | undefined
): AutoReplyConfig | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = metadata.auto_reply_config;
  if (!raw || typeof raw !== 'object') return null;
  return normalizeAutoReplyConfig(raw as Partial<AutoReplyConfig>);
}

export async function saveAutoReplyConfig(
  uid: string,
  config: AutoReplyConfig
): Promise<AutoReplyConfig> {
  const normalized: AutoReplyConfig = {
    ...normalizeAutoReplyConfig(config),
    updatedAt: new Date().toISOString(),
  };
  writeLocalAutoReplyConfig(uid, normalized);
  try {
    await supabase.auth.updateUser({
      data: {
        auto_reply_config: normalized,
      },
    });
  } catch {
    // Keep local config active even if offline or auth metadata sync fails
  }
  return normalized;
}

export function readAutoReplyCooldownMap(
  uid?: string | null
): Record<string, number> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(`${AUTO_REPLY_COOLDOWN_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    const cutoff = Date.now() - AUTO_REPLY_COOLDOWN_MS;
    for (const [peerId, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff) {
        clean[peerId] = ts;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function recordAutoReplySentCooldown(
  uid: string,
  peerId: string,
  sentAtMs = Date.now()
): void {
  if (typeof window === 'undefined' || !uid || !peerId) return;
  try {
    const map = readAutoReplyCooldownMap(uid);
    map[peerId] = sentAtMs;
    window.localStorage.setItem(
      `${AUTO_REPLY_COOLDOWN_PREFIX}${uid}`,
      JSON.stringify(map)
    );
  } catch {
    // ignore storage errors
  }
}

export function canSendAutoReplyToPeer(
  uid: string,
  peerId: string,
  messages: ChatMessage[],
  nowMs = Date.now()
): boolean {
  if (!uid || !peerId || uid === peerId) return false;

  const cooldownMap = readAutoReplyCooldownMap(uid);
  const lastRecordedMs = cooldownMap[peerId];
  if (
    typeof lastRecordedMs === 'number' &&
    nowMs - lastRecordedMs < AUTO_REPLY_COOLDOWN_MS
  ) {
    return false;
  }

  // Also check recent persisted messages so cooldown survives across browser tabs/devices
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.sender_id !== uid || msg.receiver_id !== peerId) continue;
    if (isDeletedMessage(msg)) continue;
    if (!isAutoReplyMessageContent(msg.content)) continue;
    const msgMs = new Date(msg.created_at).getTime();
    if (Number.isFinite(msgMs) && nowMs - msgMs < AUTO_REPLY_COOLDOWN_MS) {
      return false;
    }
  }

  return true;
}
