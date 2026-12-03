import { ChatMessage, isDeletedMessage, supabase } from './supabase';

export const AUTO_REPLY_PREFIX = '🤖 Auto-Reply: ';
export const AUTO_REPLY_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per sender
export const AUTO_REPLY_CHAT_DELAY_MS = 2 * 60 * 1000; // 2 minutes unanswered delay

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
  return content.trim().startsWith('🤖 Auto-Reply:');
}

export function formatAutoReplyMessage(config: AutoReplyConfig): string {
  const cleanMsg = config.message.trim() || AUTO_REPLY_PRESETS[0];
  const cleanBack = config.availableBackAt.trim();
  if (cleanBack) {
    return `${AUTO_REPLY_PREFIX}${cleanMsg} (Available back: ${cleanBack})`;
  }
  return `${AUTO_REPLY_PREFIX}${cleanMsg}`;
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
