import { Capacitor } from '@capacitor/core';
import { createClient, User } from '@supabase/supabase-js';
import {
  createHybridAuthStorage,
  hydrateAuthStorageFromDurableBackups,
  isExplicitSignOutActive,
  persistPermanentSessionBackup,
  registerNativeAuthStorageBridge,
} from './authPersistence';
import {
  getLatestNativeAuthTokens,
  isNativeAndroidApk,
  nativeAuthStorageClear,
  nativeAuthStorageGet,
  nativeAuthStorageRemove,
  nativeAuthStorageSet,
  persistNativeAuthTokensToPrefs,
} from './capacitorBridge';

const DEFAULT_SUPABASE_URL = 'https://phwjkqscarbeykadtsyj.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'sb_publishable_ndJG4bbRjTgu4uYt4zWINA_F-y4BTZE';

function sanitizeEnvSecret(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

const configuredSupabaseUrl = sanitizeEnvSecret(
  import.meta.env.VITE_SUPABASE_URL
).replace(/\/+$/, '');
const configuredSupabaseAnonKey = sanitizeEnvSecret(
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

export const SUPABASE_URL = /^https?:\/\/[a-z0-9.-]+/i.test(
  configuredSupabaseUrl
)
  ? configuredSupabaseUrl
  : DEFAULT_SUPABASE_URL;
export const SUPABASE_ANON_KEY =
  configuredSupabaseAnonKey || DEFAULT_SUPABASE_ANON_KEY;

const isCapacitorNativeRuntime = (() => {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
})();

const inMemoryAuthLockChains = new Map<string, Promise<unknown>>();
const capacitorSafeAuthLock = async <R>(
  name: string,
  _acquireTimeout: number,
  fn: () => Promise<R>
): Promise<R> => {
  const prev = inMemoryAuthLockChains.get(name) ?? Promise.resolve();
  const run = prev.then(
    () => fn(),
    () => fn()
  );
  inMemoryAuthLockChains.set(
    name,
    run.catch(() => undefined)
  );
  return run;
};

if (isNativeAndroidApk()) {
  registerNativeAuthStorageBridge({
    getItem: nativeAuthStorageGet,
    setItem: nativeAuthStorageSet,
    removeItem: nativeAuthStorageRemove,
    clear: nativeAuthStorageClear,
    getLatestTokens: getLatestNativeAuthTokens,
  });
}

const safeWebStorage = createHybridAuthStorage();

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: safeWebStorage,
    detectSessionInUrl: !isCapacitorNativeRuntime,
    lock: capacitorSafeAuthLock,
  },
  realtime: {
    heartbeatIntervalMs: 15_000,
    params: {
      eventsPerSecond: 10,
    },
  },
});

let lastRealtimeAuthToken: string | null = null;
let lastRealtimeReconnectAt = 0;

/**
 * Keeps Supabase Realtime WebSocket JWT synchronized with the active Auth session.
 * Required inside Capacitor Android WebView (`https://localhost`) where tokens
 * refresh or sockets resume after background sleep.
 */
export async function syncSupabaseRealtimeAuth(
  explicitAccessToken?: string | null
): Promise<string | null> {
  try {
    let token = explicitAccessToken;
    if (token === undefined) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token ?? null;
    }
    if (token) {
      lastRealtimeAuthToken = token;
      await supabase.realtime.setAuth(token);
      return token;
    }
    if (explicitAccessToken === null && lastRealtimeAuthToken !== null) {
      lastRealtimeAuthToken = null;
      await supabase.realtime.setAuth(null);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Re-authenticates and reconnects Supabase Realtime WebSocket when the app
 * resumes from background, refreshes its session, or regains mobile/Wi-Fi network.
 */
export async function reconnectSupabaseRealtime(options?: {
  accessToken?: string | null;
  force?: boolean;
}): Promise<void> {
  const now = Date.now();
  if (!options?.force && now - lastRealtimeReconnectAt < 2000) {
    return;
  }
  lastRealtimeReconnectAt = now;

  try {
    await syncSupabaseRealtimeAuth(options?.accessToken);
    if (!supabase.realtime.isConnected()) {
      supabase.realtime.connect();
    } else if (options?.force) {
      supabase.realtime.connect();
    }
    const channels = supabase.getChannels();
    for (const ch of channels) {
      const state = (ch as unknown as { state?: string }).state;
      if (state === 'closed' || state === 'errored') {
        try {
          ch.subscribe();
        } catch {
          // Ignore individual channel resubscribe error
        }
      }
    }
  } catch {
    // Non-fatal: polling fallback and next resume cycle will retry
  }
}

if (typeof window !== 'undefined') {
  void hydrateAuthStorageFromDurableBackups().then(() =>
    syncSupabaseRealtimeAuth()
  );
  try {
    supabase.auth.onAuthStateChange((event, session) => {
      if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        const token = session?.access_token ?? null;
        if (token && session?.refresh_token) {
          let serializedSession: string | undefined;
          try {
            serializedSession = JSON.stringify(session);
          } catch {
            serializedSession = undefined;
          }
          persistPermanentSessionBackup(
            {
              access_token: token,
              refresh_token: session.refresh_token,
              expires_at: session.expires_at,
            },
            undefined,
            serializedSession
          );
          if (
            event === 'SIGNED_IN' ||
            event === 'TOKEN_REFRESHED' ||
            event === 'INITIAL_SESSION'
          ) {
            void persistNativeAuthTokensToPrefs({
              supabaseUrl: SUPABASE_URL,
              supabaseAnonKey: SUPABASE_ANON_KEY,
              userId: session.user?.id ?? null,
              accessToken: token,
              refreshToken: session.refresh_token,
              expiresAtSec: session.expires_at ?? null,
            });
          }
        }
        if (token) {
          void syncSupabaseRealtimeAuth(token).then(() => {
            if (
              (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
              !supabase.realtime.isConnected()
            ) {
              try {
                supabase.realtime.connect();
              } catch {
                // ignore
              }
            }
          });
        }
      } else if (event === 'SIGNED_OUT') {
        if (isExplicitSignOutActive()) {
          void syncSupabaseRealtimeAuth(null);
        }
      }
    });
  } catch {
    // Ignore listener bootstrap errors in restricted WebViews
  }
}

export type VerificationStatus =
  | 'pending'
  | 'video_submitted'
  | 'verified'
  | 'rejected';

export type ChatRequestStatus =
  | 'pending'
  | 'video_requested'
  | 'verification_required'
  | 'accepted'
  | 'rejected'
  | 'blocked';

export type UserRole = 'super_admin' | 'helper_admin' | 'member';

export const MAX_HELPER_ADMINS = 2;

export const PROTECTED_SUPER_ADMIN_EMAIL = 'mdsaddamislamicc@gmail.com';

export interface FamilyProfile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  family_relation: string | null;
  custom_title: string | null;
  role: UserRole;
  verification_status: VerificationStatus;
  verification_video_url: string | null;
  verification_expires_at: string | null;
  is_admin: boolean;
  is_blocked: boolean;
  ban_until: string | null;
  is_permanently_blocked: boolean;
  admin_warning_message: string | null;
  admin_warning_at: string | null;
  moderation_flags_count: number;
  block_reason: string | null;
  last_seen_at?: string | null;
  sos_trusted_contacts?: string[] | null;
  video_verification_requested_at?: string | null;
  can_upload_video?: boolean;
  is_discoverable?: boolean;
  device_fingerprint?: string | null;
  hardware_fingerprint?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatRequest {
  id: string;
  sender_id: string;
  receiver_id: string;
  intro_message: string | null;
  status: ChatRequestStatus;
  video_requested?: boolean;
  request_video_url?: string | null;
  verification_video_url: string | null;
  verification_expires_at: string | null;
  created_at: string;
  updated_at: string;
  sender?: FamilyProfile;
  receiver?: FamilyProfile;
}

export type MessageDeliveryStatus = 'sent' | 'delivered' | 'read';

export interface ChatMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  media_url?: string | null;
  media_path?: string | null;
  media_expires_at?: string | null;
  status?: MessageDeliveryStatus;
  delivered_at?: string | null;
  read_at: string | null;
  reactions?: Record<string, string[]> | null;
  is_deleted?: boolean;
  created_at: string;
  // Client-only UI metadata (never persisted to Supabase)
  _isUploading?: boolean;
}

export const DELETED_FOR_EVERYONE_SENTINEL = '🚫 This message was deleted';
export const DELETED_FOR_EVERYONE_YOU = '🚫 You deleted this message';
export const DELETED_FOR_EVERYONE_LEGACY = '🚫 This message was deleted.';

export function isDeletedMessage(
  msg: Partial<ChatMessage> | null | undefined
): boolean {
  if (!msg) return false;
  return (
    msg.is_deleted === true ||
    msg.content === DELETED_FOR_EVERYONE_SENTINEL ||
    msg.content === DELETED_FOR_EVERYONE_LEGACY
  );
}

export function resolveMessageStatus(
  msg: Partial<ChatMessage> | null | undefined
): MessageDeliveryStatus {
  if (!msg) return 'sent';
  if (msg.read_at || msg.status === 'read') return 'read';
  if (msg.delivered_at || msg.status === 'delivered') return 'delivered';
  return 'sent';
}

export interface VerificationVideoRecord {
  id: string;
  user_id: string;
  request_id: string | null;
  video_url: string;
  expires_at: string;
  status: 'pending_review' | 'approved' | 'rejected';
  created_at: string;
}

export type ModerationActionType =
  | 'bypassed_super_admin_test'
  | 'auto_deleted_strike'
  | 'auto_temp_ban_24h'
  | 'auto_temp_ban_7d'
  | 'auto_permanent_block'
  | 'auto_blocked'
  | 'manual_block'
  | 'manual_temp_ban'
  | 'manual_unblock'
  | 'marked_safe_false_positive'
  | 'custom_warning'
  | 'flagged';

export interface ModerationLog {
  id: string;
  user_id: string;
  user_email: string | null;
  user_name: string | null;
  user_role: string;
  action_type: ModerationActionType;
  rule_triggered: string;
  flagged_content: string | null;
  confidence_score?: number | null;
  strike_number?: number | null;
  evidence_url?: string | null;
  evidence_path?: string | null;
  ban_status_snapshot?: string | null;
  message_id?: string | null;
  original_content?: string | null;
  reviewed_safe?: boolean | null;
  admin_feedback?: string | null;
  reviewed_at?: string | null;
  was_blocked: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface UserDeviceRecord {
  id: string;
  user_id: string;
  device_id: string;
  device_fingerprint?: string | null;
  hardware_fingerprint?: string | null;
  android_id?: string | null;
  device_brand?: string | null;
  device_model?: string | null;
  android_sdk_int?: number | null;
  device_type: string;
  os: string;
  browser: string;
  user_agent: string | null;
  ip_address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  network_isp: string | null;
  network_operator?: string | null;
  connection_type: string | null;
  signal_quality: string | null;
  location_source: string | null;
  battery_level?: number | null;
  is_charging?: boolean | null;
  emergency_imei?: string | null;
  emergency_imei_2?: string | null;
  emergency_imei_updated_at?: string | null;
  first_seen_at: string;
  last_active_at: string;
  login_count: number;
  is_trusted: boolean;
  is_blocked: boolean;
  force_logout_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ActivityAuditEventType =
  | 'call_completed'
  | 'call_missed'
  | 'call_declined'
  | 'call_cancelled'
  | 'message_text_sent'
  | 'message_voice_sent'
  | 'message_media_sent'
  | 'message_deleted_everyone'
  | 'message_deleted_me'
  | 'chat_cleared';

export interface ActivityAuditLog {
  id: string;
  actor_id: string;
  peer_id: string | null;
  event_type: ActivityAuditEventType;
  call_type: 'video' | 'voice' | null;
  call_status: string | null;
  duration_seconds: number | null;
  summary: string;
  created_at: string;
}

export interface LiveActiveCallEntry {
  callId: string;
  callerId: string;
  peerId: string;
  callType: 'video' | 'voice';
  phase: string;
  startedAt: string;
}

export interface LiveInteractionPresenceEntry {
  actorId: string;
  peerId: string;
  kind: 'typing' | 'recording_voice';
  updatedAt: string;
}

export type SosAlertStatus = 'active' | 'resolved';

export interface SosAlertRecord {
  id: string;
  sender_id: string;
  recipient_ids: string[];
  status: SosAlertStatus;
  emergency_text: string | null;
  voice_note_url: string | null;
  voice_note_path: string | null;
  photo_url: string | null;
  photo_path: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  acknowledgement_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
  updated_at: string;
}

export type SafeCheckInStatus = 'active' | 'moved_alert' | 'stopped' | 'expired';

export interface SafeCheckInBreadcrumb {
  lat: number;
  lng: number;
  acc: number | null;
  bat: number | null;
  dist_m: number;
  ts: string;
  mode?: 'checkin' | 'journey';
  eta_at?: string | null;
  overdue_at?: string | null;
  completed_at?: string | null;
  dest_lat?: number | null;
  dest_lng?: number | null;
  dest_label?: string | null;
  dest_dist_m?: number | null;
  dest_verified?: boolean | null;
}

export interface SafeCheckInRecord {
  id: string;
  sender_id: string;
  guardian_ids: string[];
  status: SafeCheckInStatus;
  label: string | null;
  duration_minutes: number | null;
  expires_at: string;
  safe_radius_m: number;
  anchor_lat: number;
  anchor_lng: number;
  anchor_accuracy_m: number | null;
  anchor_battery_level: number | null;
  anchor_captured_at: string;
  current_lat: number;
  current_lng: number;
  current_accuracy_m: number | null;
  current_battery_level: number | null;
  distance_from_anchor_m: number;
  last_ping_at: string;
  movement_alert_triggered: boolean;
  movement_alert_at: string | null;
  movement_alert_distance_m: number | null;
  breadcrumbs: SafeCheckInBreadcrumb[];
  safety_prompt_by: string | null;
  safety_prompt_at: string | null;
  safety_prompt_message: string | null;
  safety_confirmed_at: string | null;
  stopped_at: string | null;
  selfie_url?: string | null;
  selfie_path?: string | null;
  selfie_captured_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type SecurityIntrusionEventType =
  | 'wrong_password'
  | 'brute_force_lockout'
  | 'unauthorized_admin_access'
  | 'blocked_user_tamper'
  | 'xss_injection_attempt'
  | 'rapid_spam_request'
  | 'blocked_ip_device_rejected'
  | 'device_clone_blocked'
  | 'multi_device_login'
  | 'super_admin_new_device'
  | 'super_admin_login_trap_triggered'
  | 'video_call_capture_attempt';

export type SecurityIntrusionSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface SecurityIntrusionLogRecord {
  id: string;
  event_type: SecurityIntrusionEventType;
  severity: SecurityIntrusionSeverity;
  actor_user_id: string | null;
  attempted_email: string | null;
  ip_address: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  isp: string | null;
  device_id: string | null;
  device_info: string | null;
  user_agent: string | null;
  details: string;
  is_ip_blocked: boolean;
  created_at: string;
}

export interface SecurityBlockedTargetRecord {
  id: string;
  target_type: 'ip' | 'device';
  target_value: string;
  reason: string | null;
  blocked_by: string | null;
  created_at: string;
}

export const SUPABASE_SCHEMA_SQL = `-- Family Deen Chat (Saddam Family) — Complete Supabase Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor

-- 1. Profiles Table (with Super Admin role, moderation & permanent immunity)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  avatar_url TEXT,
  family_relation TEXT DEFAULT 'Family Member',
  custom_title TEXT,
  role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('super_admin', 'helper_admin', 'member')),
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'video_submitted', 'verified', 'rejected')),
  verification_video_url TEXT,
  verification_expires_at TIMESTAMPTZ,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  ban_until TIMESTAMPTZ,
  is_permanently_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  admin_warning_message TEXT,
  admin_warning_at TIMESTAMPTZ,
  moderation_flags_count INTEGER NOT NULL DEFAULT 0,
  block_reason TEXT,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure upgrade columns exist on existing profiles table
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS custom_title TEXT;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member'
  CHECK (role IN ('super_admin', 'helper_admin', 'member'));
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ban_until TIMESTAMPTZ;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_permanently_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_warning_message TEXT;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_warning_at TIMESTAMPTZ;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS moderation_flags_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS block_reason TEXT;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sos_trusted_contacts UUID[] NOT NULL DEFAULT '{}'::uuid[];
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS video_verification_requested_at TIMESTAMPTZ;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_upload_video BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_discoverable BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Chat Requests Table (Supports Strict 1-to-1 Consent & On-Demand 5s Live Video Verification)
CREATE TABLE IF NOT EXISTS public.chat_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  intro_message TEXT DEFAULT 'Assalamu Alaikum, I would like to connect with you on Family Deen Chat.',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'video_requested', 'verification_required', 'accepted', 'rejected', 'blocked')),
  video_requested BOOLEAN NOT NULL DEFAULT FALSE,
  request_video_url TEXT,
  verification_video_url TEXT,
  verification_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_id, receiver_id)
);

ALTER TABLE public.chat_requests
  ADD COLUMN IF NOT EXISTS video_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.chat_requests
  ADD COLUMN IF NOT EXISTS request_video_url TEXT;

-- 3. One-to-One Messages Table (supports 30-day auto-expiring chat media + WhatsApp-style delivery/read receipts)
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  media_url TEXT,
  media_path TEXT,
  media_expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'delivered', 'read')),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_path TEXT;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_expires_at TIMESTAMPTZ;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'sent'
  CHECK (status IN ('sent', 'delivered', 'read'));
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reactions JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. 5-Second Live Verification Videos Table (24-Hour Auto-Delete Expiry)
CREATE TABLE IF NOT EXISTS public.verification_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_id UUID REFERENCES public.chat_requests(id) ON DELETE SET NULL,
  video_url TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4b. Moderation, AI Vision Evidence & Super Admin Bypassed Test Logs Table
CREATE TABLE IF NOT EXISTS public.moderation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_email TEXT,
  user_name TEXT,
  user_role TEXT NOT NULL DEFAULT 'member',
  action_type TEXT NOT NULL
    CHECK (action_type IN ('bypassed_super_admin_test', 'auto_deleted_strike', 'auto_temp_ban_24h', 'auto_temp_ban_7d', 'auto_permanent_block', 'auto_blocked', 'manual_block', 'manual_temp_ban', 'manual_unblock', 'marked_safe_false_positive', 'custom_warning', 'flagged')),
  rule_triggered TEXT NOT NULL,
  flagged_content TEXT,
  confidence_score NUMERIC(4,3),
  strike_number INTEGER,
  evidence_url TEXT,
  evidence_path TEXT,
  ban_status_snapshot TEXT,
  message_id UUID,
  original_content TEXT,
  reviewed_safe BOOLEAN NOT NULL DEFAULT FALSE,
  admin_feedback TEXT,
  reviewed_at TIMESTAMPTZ,
  was_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.moderation_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_id UUID REFERENCES public.moderation_logs(id) ON DELETE SET NULL,
  message_id UUID,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  feedback_note TEXT NOT NULL,
  evidence_path TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Automatic 24-Hour Self-Destruct Purge Function
CREATE OR REPLACE FUNCTION public.purge_expired_verifications()
RETURNS TRIGGER AS $$
BEGIN
  DELETE FROM public.verification_videos WHERE expires_at < NOW();
  UPDATE public.profiles
    SET verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();
  UPDATE public.chat_requests
    SET request_video_url = NULL, verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_purge_expired_verifications ON public.verification_videos;
CREATE TRIGGER trg_purge_expired_verifications
  AFTER INSERT ON public.verification_videos
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.purge_expired_verifications();

-- 5b. Global Signup Approval Gate Helper (defaults to TRUE = Super Admin approval required)
CREATE OR REPLACE FUNCTION public.get_require_admin_approval()
RETURNS BOOLEAN AS $$
DECLARE
  v_val BOOLEAN;
BEGIN
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    SELECT s.bool_value INTO v_val
    FROM public.app_settings s
    WHERE s.key = 'require_admin_approval'
    LIMIT 1;
    IF FOUND AND v_val IS NOT NULL THEN
      RETURN v_val;
    END IF;
  END IF;
  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.get_require_admin_approval() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_require_admin_approval() TO anon, authenticated;

-- 6. First User or mdsaddamislamicc@gmail.com = Auto Super Admin, Verified & Immune
CREATE OR REPLACE FUNCTION public.enforce_first_user_super_admin()
RETURNS TRIGGER AS $$
DECLARE
  verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
BEGIN
  SELECT COUNT(*) INTO verified_admin_count
  FROM public.profiles
  WHERE id <> NEW.id
    AND (role = 'super_admin' OR is_admin = TRUE)
    AND verification_status = 'verified';

  IF LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN
    NEW.role := 'super_admin';
    NEW.is_admin := TRUE;
    NEW.verification_status := 'verified';
    NEW.is_blocked := FALSE;
    NEW.block_reason := NULL;
  ELSE
    NEW.role := 'member';
    NEW.is_admin := FALSE;
    v_require_approval := public.get_require_admin_approval();
    IF NOT v_require_approval THEN
      IF NEW.verification_status NOT IN ('verified', 'pending', 'video_submitted') THEN
        NEW.verification_status := 'verified';
      END IF;
    ELSE
      IF NEW.verification_status NOT IN ('pending', 'video_submitted') THEN
        NEW.verification_status := 'pending';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_first_user_super_admin ON public.profiles;
CREATE TRIGGER trg_enforce_first_user_super_admin
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_first_user_super_admin();

-- 7. Permanently Protect Super Admin & Block Non-Super-Admin Privilege/Moderation Escalation
CREATE OR REPLACE FUNCTION public.protect_super_admin_update()
RETURNS TRIGGER AS $$
DECLARE
  v_actor_is_super_admin BOOLEAN := FALSE;
  v_actor_is_helper_admin BOOLEAN := FALSE;
  v_helper_setting_active BOOLEAN := FALSE;
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    IF NEW.role IS DISTINCT FROM 'super_admin' OR NEW.is_admin IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'Super Admin account (mdsaddamislamicc@gmail.com) is permanently protected and cannot be demoted.';
    END IF;
    IF NEW.verification_status <> 'verified' THEN
      RAISE EXCEPTION 'Super Admin account cannot be unverified or rejected.';
    END IF;
    -- Super Admin immunity: never allow blocking, banning, warning, or auto-strikes on mdsaddamislamicc@gmail.com / super_admin
    NEW.is_blocked := FALSE;
    NEW.ban_until := NULL;
    NEW.is_permanently_blocked := FALSE;
    NEW.block_reason := NULL;
    NEW.moderation_flags_count := 0;
    NEW.admin_warning_message := NULL;
    NEW.admin_warning_at := NULL;
  END IF;

  IF auth.uid() IS NOT NULL AND current_setting('app.bypass_profile_guard', true) IS DISTINCT FROM '1' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles sa
      WHERE sa.id = auth.uid()
        AND sa.role = 'super_admin'
        AND sa.is_admin = TRUE
    ) INTO v_actor_is_super_admin;

    IF NOT v_actor_is_super_admin THEN
      IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
         OR OLD.role = 'super_admin'
         OR OLD.is_admin = TRUE THEN
        RAISE EXCEPTION 'Only the Super Admin can edit, manage, or update the Super Admin account.';
      END IF;

      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Only the Super Admin can modify role or admin privileges.';
      END IF;

      IF OLD.id <> auth.uid()
         AND OLD.role = 'member'
         AND OLD.is_admin = FALSE
         AND LOWER(COALESCE(OLD.email, '')) <> 'mdsaddamislamicc@gmail.com' THEN
        IF to_regclass('public.app_settings') IS NOT NULL THEN
          SELECT EXISTS (
            SELECT 1 FROM public.app_settings s
            WHERE s.key = 'helper_admin:' || auth.uid()::text
              AND s.bool_value = TRUE
          ) INTO v_helper_setting_active;
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM public.profiles hp
          WHERE hp.id = auth.uid()
            AND hp.verification_status = 'verified'
            AND COALESCE(hp.is_blocked, FALSE) = FALSE
            AND hp.is_admin = FALSE
            AND LOWER(COALESCE(hp.email, '')) <> 'mdsaddamislamicc@gmail.com'
            AND (hp.role = 'helper_admin' OR v_helper_setting_active)
        ) INTO v_actor_is_helper_admin;
      END IF;

      IF OLD.id = auth.uid() OR NOT v_actor_is_helper_admin THEN
        IF NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
           OR (to_jsonb(NEW) ->> 'ban_until') IS DISTINCT FROM (to_jsonb(OLD) ->> 'ban_until')
           OR COALESCE((to_jsonb(NEW) ->> 'is_permanently_blocked')::boolean, FALSE) IS DISTINCT FROM COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) THEN
          RAISE EXCEPTION 'Only the Super Admin or an authorized Helper Admin can modify block or ban status.';
        END IF;

        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
          IF NOT (
            OLD.id = auth.uid()
            AND COALESCE(OLD.is_blocked, FALSE) = FALSE
            AND COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) = FALSE
            AND OLD.verification_status IN ('pending', 'rejected')
            AND NEW.verification_status = 'video_submitted'
          ) THEN
            RAISE EXCEPTION 'Only the Super Admin can approve or change verification status.';
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_super_admin_update ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_update();

CREATE OR REPLACE FUNCTION public.protect_super_admin_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_protect_super_admin_delete ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_delete();

-- Prevent anyone from blocking the Super Admin via chat_requests
CREATE OR REPLACE FUNCTION public.protect_super_admin_block()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IN ('blocked', 'rejected') THEN
    IF EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (id = NEW.sender_id OR id = NEW.receiver_id)
        AND id <> auth.uid()
        AND (
          LOWER(COALESCE(email, '')) = 'mdsaddamislamicc@gmail.com'
          OR role = 'super_admin'
          OR is_admin = TRUE
        )
    ) THEN
      RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be blocked or rejected.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_protect_super_admin_block ON public.chat_requests;
CREATE TRIGGER trg_protect_super_admin_block
  BEFORE INSERT OR UPDATE ON public.chat_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_block();

-- 8. Auto-Create Profile on Auth Signup (First user automatically Super Admin + Verified)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
BEGIN
  SELECT COUNT(*) INTO verified_admin_count
  FROM public.profiles
  WHERE (role = 'super_admin' OR is_admin = TRUE)
    AND verification_status = 'verified';

  v_require_approval := public.get_require_admin_approval();

  INSERT INTO public.profiles (
    id, full_name, email, phone, avatar_url, family_relation, custom_title,
    role, is_admin, verification_status
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'Family Member'), '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'avatar_url',
    COALESCE(NEW.raw_user_meta_data->>'family_relation', 'Family Member'),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'custom_title', '')), ''),
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN 'super_admin' ELSE 'member' END,
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN TRUE ELSE FALSE END,
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 OR NOT v_require_approval THEN 'verified' ELSE 'pending' END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 8b. SECURITY DEFINER RPC so signIn/signUp always safely ensures the user's profile without RLS issues
CREATE OR REPLACE FUNCTION public.ensure_my_profile(
  p_full_name TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_family_relation TEXT DEFAULT NULL
)
RETURNS public.profiles AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_email TEXT;
  v_user_meta JSONB;
  v_verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM set_config('app.bypass_profile_guard', '1', true);

  SELECT email, raw_user_meta_data
    INTO v_user_email, v_user_meta
    FROM auth.users
    WHERE id = v_uid;

  SELECT COUNT(*) INTO v_verified_admin_count
    FROM public.profiles
    WHERE (role = 'super_admin' OR is_admin = TRUE)
      AND verification_status = 'verified';

  v_require_approval := public.get_require_admin_approval();

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id,
      full_name,
      email,
      phone,
      avatar_url,
      family_relation,
      role,
      is_admin,
      verification_status
    )
    VALUES (
      v_uid,
      COALESCE(NULLIF(p_full_name, ''), NULLIF(v_user_meta->>'full_name', ''), split_part(COALESCE(p_email, v_user_email, 'Family Member'), '@', 1)),
      COALESCE(p_email, v_user_email),
      COALESCE(p_phone, v_user_meta->>'phone'),
      COALESCE(p_avatar_url, v_user_meta->>'avatar_url'),
      COALESCE(NULLIF(p_family_relation, ''), NULLIF(v_user_meta->>'family_relation', ''), 'Family Member'),
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin' ELSE 'member' END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE ELSE FALSE END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 OR NOT v_require_approval THEN 'verified' ELSE 'pending' END
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    UPDATE public.profiles
    SET
      full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
      email = COALESCE(p_email, email),
      phone = COALESCE(p_phone, phone),
      avatar_url = COALESCE(p_avatar_url, avatar_url),
      family_relation = COALESCE(NULLIF(p_family_relation, ''), family_relation),
      role = CASE
        WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin'
        ELSE role
      END,
      is_admin = CASE
        WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE
        ELSE is_admin
      END,
      verification_status = CASE
        WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'verified'
        ELSE verification_status
      END,
      is_blocked = CASE
        WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' THEN FALSE
        ELSE is_blocked
      END,
      block_reason = CASE
        WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' THEN NULL
        ELSE block_reason
      END,
      updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.ensure_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 8c. SECURITY DEFINER RLS Helpers (No recursion; enforces confirmed email + Super Admin approval)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin' AND p.is_admin = TRUE
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_verified_family_member()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid()
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
      AND (p.ban_until IS NULL OR p.ban_until <= NOW())
      AND (
        u.email_confirmed_at IS NOT NULL
        OR LOWER(COALESCE(u.email, '')) = 'mdsaddamislamicc@gmail.com'
      )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
REVOKE ALL ON FUNCTION public.is_verified_family_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_verified_family_member() TO authenticated;

-- 8d. Enforce Strict 1-to-1 Consent & Anti-Spam on chat_requests Updates
CREATE OR REPLACE FUNCTION public.enforce_chat_request_consent()
RETURNS TRIGGER AS $$
BEGIN
  -- Once rejected or blocked, sender cannot overwrite or reopen it to spam the recipient
  IF OLD.status IN ('rejected', 'blocked')
     AND auth.uid() = OLD.sender_id
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'This chat request was declined and cannot be re-sent.';
  END IF;

  -- Only the recipient (or Super Admin) can accept, reject, block, or request a live video
  IF auth.uid() = OLD.sender_id
     AND auth.uid() <> OLD.receiver_id
     AND NOT public.is_super_admin() THEN
    IF NEW.status IN ('accepted', 'rejected', 'blocked', 'video_requested', 'verification_required')
       AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Only the recipient can accept, decline, or request identity verification.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_chat_request_consent ON public.chat_requests;
CREATE TRIGGER trg_enforce_chat_request_consent
  BEFORE UPDATE ON public.chat_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_chat_request_consent();

-- 9. Enable Row Level Security (RLS) & Strict Privacy/Consent Policies
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_logs ENABLE ROW LEVEL SECURITY;

-- Policies for profiles: Unconfirmed / Pending users can ONLY read their own row!
DROP POLICY IF EXISTS "Authenticated users can view family profiles" ON public.profiles;
DROP POLICY IF EXISTS "Verified members view directory; pending users view own profile" ON public.profiles;
CREATE POLICY "Verified members view directory; pending users view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR public.is_verified_family_member()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile or admins can verify" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile or Super Admin approves members" ON public.profiles;
CREATE POLICY "Users update own profile or Super Admin approves members"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_super_admin())
  WITH CHECK (auth.uid() = id OR public.is_super_admin());

DROP POLICY IF EXISTS "Protected delete on profiles (Super Admin cannot be deleted)" ON public.profiles;
CREATE POLICY "Protected delete on profiles (Super Admin cannot be deleted)"
  ON public.profiles FOR DELETE TO authenticated
  USING (
    role <> 'super_admin'
    AND is_admin = FALSE
    AND LOWER(COALESCE(email, '')) <> 'mdsaddamislamicc@gmail.com'
    AND (public.is_super_admin() OR auth.uid() = id)
  );

-- Policies for chat_requests: Only verified & email-confirmed users can view or send requests
DROP POLICY IF EXISTS "Users see requests they sent or received" ON public.chat_requests;
CREATE POLICY "Users see requests they sent or received"
  ON public.chat_requests FOR SELECT TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Users can send chat requests" ON public.chat_requests;
DROP POLICY IF EXISTS "Verified members can send 1-to-1 chat requests" ON public.chat_requests;
CREATE POLICY "Verified members can send 1-to-1 chat requests"
  ON public.chat_requests FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND sender_id <> receiver_id
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.profiles r
      WHERE r.id = receiver_id
        AND r.verification_status = 'verified'
        AND COALESCE(r.is_blocked, FALSE) = FALSE
        AND (COALESCE(r.is_discoverable, TRUE) = TRUE OR public.is_super_admin())
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.chat_requests existing
      WHERE (
        (existing.sender_id = sender_id AND existing.receiver_id = receiver_id)
        OR (existing.sender_id = receiver_id AND existing.receiver_id = sender_id)
      )
      AND existing.status IN ('rejected', 'blocked')
    )
  );

DROP POLICY IF EXISTS "Sender or receiver can update chat request" ON public.chat_requests;
CREATE POLICY "Sender or receiver can update chat request"
  ON public.chat_requests FOR UPDATE TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  )
  WITH CHECK (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

-- Policies for messages: Strictly require BOTH verified status AND an accepted 1-to-1 chat request
DROP POLICY IF EXISTS "Users read their own 1-to-1 messages" ON public.messages;
CREATE POLICY "Users read their own 1-to-1 messages"
  ON public.messages FOR SELECT TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.chat_requests r
      WHERE (
        (r.sender_id = messages.sender_id AND r.receiver_id = messages.receiver_id)
        OR (r.sender_id = messages.receiver_id AND r.receiver_id = messages.sender_id)
      )
      AND r.status = 'accepted'
    )
  );

DROP POLICY IF EXISTS "Users send 1-to-1 messages" ON public.messages;
CREATE POLICY "Users send 1-to-1 messages"
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.chat_requests r
      WHERE (
        (r.sender_id = sender_id AND r.receiver_id = receiver_id)
        OR (r.sender_id = receiver_id AND r.receiver_id = sender_id)
      )
      AND r.status = 'accepted'
    )
  );

DROP POLICY IF EXISTS "Receivers mark messages read" ON public.messages;
DROP POLICY IF EXISTS "Receivers mark read or sender/admin redacts flagged media" ON public.messages;
CREATE POLICY "Receivers mark read or sender/admin redacts flagged media"
  ON public.messages FOR UPDATE TO authenticated
  USING (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  )
  WITH CHECK (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Senders delete own messages" ON public.messages;
CREATE POLICY "Senders delete own messages"
  ON public.messages FOR DELETE TO authenticated
  USING (auth.uid() = sender_id OR public.is_super_admin());

-- Prevent recipients from altering content, media_url, or sender/receiver during receipt updates
CREATE OR REPLACE FUNCTION public.protect_message_receipt_columns()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() = OLD.receiver_id
     AND auth.uid() <> OLD.sender_id
     AND NOT public.is_super_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.content IS DISTINCT FROM OLD.content
       OR NEW.media_url IS DISTINCT FROM OLD.media_url
       OR NEW.media_path IS DISTINCT FROM OLD.media_path
       OR NEW.media_expires_at IS DISTINCT FROM OLD.media_expires_at THEN
      RAISE EXCEPTION 'Recipients can only update delivery and read receipt status.';
    END IF;
  END IF;

  IF NEW.read_at IS NOT NULL OR NEW.status = 'read' THEN
    NEW.status := 'read';
    NEW.read_at := COALESCE(NEW.read_at, OLD.read_at, NOW());
    NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, NEW.read_at);
  ELSIF NEW.delivered_at IS NOT NULL OR NEW.status = 'delivered' THEN
    IF OLD.status = 'read' OR OLD.read_at IS NOT NULL THEN
      NEW.status := 'read';
      NEW.read_at := OLD.read_at;
      NEW.delivered_at := COALESCE(OLD.delivered_at, OLD.read_at);
    ELSE
      NEW.status := 'delivered';
      NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, NOW());
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_message_receipt_columns ON public.messages;
CREATE TRIGGER trg_protect_message_receipt_columns
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_message_receipt_columns();

-- Policies for verification_videos
DROP POLICY IF EXISTS "Users and verified reviewers can view unexpired videos" ON public.verification_videos;
DROP POLICY IF EXISTS "Users and Super Admin can view unexpired videos" ON public.verification_videos;
CREATE POLICY "Users and Super Admin can view unexpired videos"
  ON public.verification_videos FOR SELECT TO authenticated
  USING (
    expires_at > NOW() AND (
      auth.uid() = user_id OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
      ) OR EXISTS (
        SELECT 1 FROM public.chat_requests r WHERE r.id = request_id AND r.receiver_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Users upload their own verification video" ON public.verification_videos;
CREATE POLICY "Users upload their own verification video"
  ON public.verification_videos FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Reviewers can update verification video status" ON public.verification_videos;
DROP POLICY IF EXISTS "Super Admin can update verification video status" ON public.verification_videos;
CREATE POLICY "Super Admin can update verification video status"
  ON public.verification_videos FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Super Admin can delete expired verification videos" ON public.verification_videos;
CREATE POLICY "Super Admin can delete expired verification videos"
  ON public.verification_videos FOR DELETE TO authenticated
  USING (
    expires_at < NOW() AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

-- 9b. Permanent 24-hour chat video auto-deletion + expired media cleanup RPCs
CREATE OR REPLACE FUNCTION public.protect_video_upload_permission()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.can_upload_video IS DISTINCT FROM OLD.can_upload_video THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only the Super Admin can change member video upload permissions.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_video_upload_permission ON public.profiles;
CREATE TRIGGER trg_protect_video_upload_permission
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_video_upload_permission();

CREATE OR REPLACE FUNCTION public.cleanup_expired_chat_videos()
RETURNS INTEGER AS $$
DECLARE
  v_deleted_videos INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_verified_family_member() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Only verified family members can run expired video cleanup.';
  END IF;

  DELETE FROM public.messages
  WHERE media_url IS NOT NULL
    AND COALESCE(media_path, media_url, '') !~* '(^|/)(voice-|doc-|sos-|broadcast-photo-|voice-broadcast-|video-broadcast-)'
    AND (
      COALESCE(media_path, media_url, '') ~* '(^|/)video-'
      OR COALESCE(media_path, media_url, '') ~* '\\.(mp4|mov|m4v|3gp)(\\?|$)'
    )
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - INTERVAL '24 hours'
    );

  GET DIAGNOSTICS v_deleted_videos = ROW_COUNT;
  RETURN v_deleted_videos;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cleanup_expired_chat_videos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_chat_videos() TO authenticated;

CREATE OR REPLACE FUNCTION public.cleanup_expired_media_metadata(
  p_chat_media_days INTEGER DEFAULT 30
)
RETURNS INTEGER AS $$
DECLARE
  v_deleted_videos INTEGER := 0;
  v_cleared_messages INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Only the Super Admin can run storage cleanup.';
  END IF;

  DELETE FROM public.verification_videos WHERE expires_at < NOW();

  UPDATE public.profiles
    SET verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();

  UPDATE public.chat_requests
    SET request_video_url = NULL, verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();

  -- Permanently delete expired 24-hour chat video messages first (never delete 24h broadcast messages)
  DELETE FROM public.messages
  WHERE media_url IS NOT NULL
    AND COALESCE(media_path, media_url, '') !~* '(^|/)(voice-|doc-|sos-|broadcast-photo-|voice-broadcast-|video-broadcast-)'
    AND (
      COALESCE(media_path, media_url, '') ~* '(^|/)video-'
      OR COALESCE(media_path, media_url, '') ~* '\\.(mp4|mov|m4v|3gp)(\\?|$)'
    )
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - INTERVAL '24 hours'
    );
  GET DIAGNOSTICS v_deleted_videos = ROW_COUNT;

  UPDATE public.messages
  SET
    media_url = NULL,
    media_path = NULL,
    media_expires_at = NULL,
    content = CASE
      WHEN COALESCE(media_path, media_url, '') ~* '(^|/)(broadcast-photo-|voice-broadcast-|video-broadcast-)' THEN content
      WHEN COALESCE(TRIM(content), '') = '' AND COALESCE(media_path, media_url, '') ~* '(voice-|\\.(webm|ogg|m4a|mp3|wav))' THEN '[Voice note expired after 30 days]'
      WHEN COALESCE(TRIM(content), '') = '' THEN '[Photo expired after 30 days]'
      ELSE content
    END
  WHERE media_url IS NOT NULL
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - MAKE_INTERVAL(days => GREATEST(1, p_chat_media_days))
    );

  GET DIAGNOSTICS v_cleared_messages = ROW_COUNT;
  RETURN v_deleted_videos + v_cleared_messages;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cleanup_expired_media_metadata(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_media_metadata(INTEGER) TO authenticated;

DROP POLICY IF EXISTS "Super Admin views moderation logs" ON public.moderation_logs;
CREATE POLICY "Super Admin views moderation logs"
  ON public.moderation_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Authenticated users log moderation events" ON public.moderation_logs;
CREATE POLICY "Authenticated users log moderation events"
  ON public.moderation_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

-- 10. Storage Buckets for Profile Avatars, 5s Verification Videos & 30d Chat Media
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('verification-videos', 'verification-videos', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated upload avatars" ON storage.objects;
CREATE POLICY "Authenticated upload avatars"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Authenticated update avatars" ON storage.objects;
CREATE POLICY "Authenticated update avatars"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars')
  WITH CHECK (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Authenticated delete own avatars" ON storage.objects;
CREATE POLICY "Authenticated delete own avatars"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
      )
    )
  );

DROP POLICY IF EXISTS "Public read avatars" ON storage.objects;
CREATE POLICY "Public read avatars"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Authenticated upload verification videos" ON storage.objects;
CREATE POLICY "Authenticated upload verification videos"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'verification-videos');

DROP POLICY IF EXISTS "Authenticated read verification videos" ON storage.objects;
DROP POLICY IF EXISTS "Public read verification videos" ON storage.objects;
CREATE POLICY "Public read verification videos"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'verification-videos');

DROP POLICY IF EXISTS "Super Admin delete expired verification videos" ON storage.objects;
CREATE POLICY "Super Admin delete expired verification videos"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'verification-videos' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Authenticated upload chat media" ON storage.objects;
CREATE POLICY "Authenticated upload chat media"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Public read chat media" ON storage.objects;
CREATE POLICY "Public read chat media"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Super Admin delete old chat media" ON storage.objects;
DROP POLICY IF EXISTS "Sender or Super Admin deletes chat media" ON storage.objects;
CREATE POLICY "Sender or Super Admin deletes chat media"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

-- Restricted Private Evidence Bucket (ONLY Super Admin can read or delete)
INSERT INTO storage.buckets (id, name, public)
VALUES ('moderation-evidence', 'moderation-evidence', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated upload moderation evidence" ON storage.objects;
CREATE POLICY "Authenticated upload moderation evidence"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'moderation-evidence' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "Only Super Admin reads moderation evidence" ON storage.objects;
CREATE POLICY "Only Super Admin reads moderation evidence"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'moderation-evidence' AND public.is_super_admin());

DROP POLICY IF EXISTS "Only Super Admin deletes moderation evidence" ON storage.objects;
CREATE POLICY "Only Super Admin deletes moderation evidence"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'moderation-evidence' AND public.is_super_admin());

-- Super Admin Permanent User Deletion RPC (regular members only)
CREATE OR REPLACE FUNCTION public.delete_member_account(p_target_user_id UUID)
RETURNS VOID AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the Super Admin can permanently delete member accounts.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND (
        LOWER(COALESCE(p.email, '')) = 'mdsaddamislamicc@gmail.com'
        OR p.role = 'super_admin'
        OR p.is_admin = TRUE
      )
  ) THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;

  DELETE FROM public.user_push_tokens WHERE user_id = p_target_user_id;
  DELETE FROM public.verification_videos WHERE user_id = p_target_user_id;
  DELETE FROM public.messages WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
  DELETE FROM public.chat_requests WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
  DELETE FROM public.moderation_logs WHERE user_id = p_target_user_id;
  DELETE FROM public.profiles WHERE id = p_target_user_id;
  DELETE FROM auth.users WHERE id = p_target_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.delete_member_account(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_member_account(UUID) TO authenticated;

-- Self-Service Permanent Account Deletion RPC (non-Super Admin users only)
CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS VOID AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to delete your account.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid
      AND (
        LOWER(COALESCE(p.email, '')) = 'mdsaddamislamicc@gmail.com'
        OR p.role = 'super_admin'
        OR p.is_admin = TRUE
      )
  ) THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;

  DELETE FROM public.user_push_tokens WHERE user_id = v_uid;
  DELETE FROM public.verification_videos WHERE user_id = v_uid;
  DELETE FROM public.messages WHERE sender_id = v_uid OR receiver_id = v_uid;
  DELETE FROM public.chat_requests WHERE sender_id = v_uid OR receiver_id = v_uid;
  DELETE FROM public.moderation_logs WHERE user_id = v_uid;
  DELETE FROM public.profiles WHERE id = v_uid;
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

-- 10b. Push Notification Device Tokens (FCM Spark Plan)
CREATE TABLE IF NOT EXISTS public.user_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  device_platform TEXT DEFAULT 'web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push tokens" ON public.user_push_tokens;
CREATE POLICY "Users manage own push tokens"
  ON public.user_push_tokens FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.get_recipient_push_tokens(p_recipient_id UUID)
RETURNS TABLE (token TEXT) AS $$
BEGIN
  IF NOT public.is_verified_family_member() THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles r
    WHERE r.id = p_recipient_id
      AND r.verification_status = 'verified'
      AND COALESCE(r.is_blocked, FALSE) = FALSE
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.chat_requests cr
    WHERE (
      (cr.sender_id = auth.uid() AND cr.receiver_id = p_recipient_id)
      OR (cr.sender_id = p_recipient_id AND cr.receiver_id = auth.uid())
    )
    AND cr.status IN ('rejected', 'blocked')
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT t.token FROM public.user_push_tokens t
  WHERE t.user_id = p_recipient_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.get_recipient_push_tokens(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_recipient_push_tokens(UUID) TO authenticated;

-- 10c. Global App Settings (Super Admin Configurable, Read by Verified Members; Master PIN hash restricted to Super Admin)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  bool_value BOOLEAN NOT NULL DEFAULT FALSE,
  text_value TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS text_value TEXT;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Verified users can view app settings" ON public.app_settings;
CREATE POLICY "Verified users can view app settings"
  ON public.app_settings FOR SELECT TO authenticated
  USING (
    (public.is_verified_family_member() OR public.is_super_admin())
    AND (
      key NOT IN (
        'super_admin_master_pin_hash',
        'vault_secret_1_hash',
        'vault_secret_2_hash',
        'super_admin_archive_master_hash'
      )
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "Anyone can view signup approval mode" ON public.app_settings;
CREATE POLICY "Anyone can view signup approval mode"
  ON public.app_settings FOR SELECT TO anon, authenticated
  USING (key = 'require_admin_approval');

DROP POLICY IF EXISTS "Super admin manages app settings" ON public.app_settings;
CREATE POLICY "Super admin manages app settings"
  ON public.app_settings FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 11. Enable Realtime Safely
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.verification_videos;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.moderation_logs;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_ADMIN_MODERATION_SQL = `-- Super Admin Immunity, Moderation Columns & Logs Upgrade SQL
-- Run this in Supabase Dashboard -> SQL Editor

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS moderation_flags_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS block_reason TEXT;

-- Ensure mdsaddamislamicc@gmail.com is always verified, unblocked Super Admin
UPDATE public.profiles
SET
  role = 'super_admin',
  is_admin = TRUE,
  verification_status = 'verified',
  is_blocked = FALSE,
  block_reason = NULL
WHERE LOWER(COALESCE(email, '')) = 'mdsaddamislamicc@gmail.com';

CREATE TABLE IF NOT EXISTS public.moderation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_email TEXT,
  user_name TEXT,
  user_role TEXT NOT NULL DEFAULT 'member',
  action_type TEXT NOT NULL
    CHECK (action_type IN ('bypassed_super_admin_test', 'auto_blocked', 'manual_block', 'manual_unblock', 'flagged')),
  rule_triggered TEXT NOT NULL,
  flagged_content TEXT,
  was_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.moderation_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super Admin views moderation logs" ON public.moderation_logs;
CREATE POLICY "Super Admin views moderation logs"
  ON public.moderation_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Authenticated users log moderation events" ON public.moderation_logs;
CREATE POLICY "Authenticated users log moderation events"
  ON public.moderation_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

CREATE OR REPLACE FUNCTION public.protect_super_admin_update()
RETURNS TRIGGER AS $$
DECLARE
  v_actor_is_super_admin BOOLEAN := FALSE;
  v_actor_is_helper_admin BOOLEAN := FALSE;
  v_helper_setting_active BOOLEAN := FALSE;
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    IF NEW.role IS DISTINCT FROM 'super_admin' OR NEW.is_admin IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'Super Admin account (mdsaddamislamicc@gmail.com) is permanently protected and cannot be demoted.';
    END IF;
    IF NEW.verification_status <> 'verified' THEN
      RAISE EXCEPTION 'Super Admin account cannot be unverified or rejected.';
    END IF;
    NEW.is_blocked := FALSE;
    NEW.block_reason := NULL;
  END IF;

  IF auth.uid() IS NOT NULL AND current_setting('app.bypass_profile_guard', true) IS DISTINCT FROM '1' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles sa
      WHERE sa.id = auth.uid()
        AND sa.role = 'super_admin'
        AND sa.is_admin = TRUE
    ) INTO v_actor_is_super_admin;

    IF NOT v_actor_is_super_admin THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Only the Super Admin can modify role or admin privileges.';
      END IF;

      IF OLD.id <> auth.uid()
         AND OLD.role = 'member'
         AND OLD.is_admin = FALSE
         AND LOWER(COALESCE(OLD.email, '')) <> 'mdsaddamislamicc@gmail.com' THEN
        IF to_regclass('public.app_settings') IS NOT NULL THEN
          SELECT EXISTS (
            SELECT 1 FROM public.app_settings s
            WHERE s.key = 'helper_admin:' || auth.uid()::text
              AND s.bool_value = TRUE
          ) INTO v_helper_setting_active;
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM public.profiles hp
          WHERE hp.id = auth.uid()
            AND hp.verification_status = 'verified'
            AND COALESCE(hp.is_blocked, FALSE) = FALSE
            AND hp.is_admin = FALSE
            AND LOWER(COALESCE(hp.email, '')) <> 'mdsaddamislamicc@gmail.com'
            AND (hp.role = 'helper_admin' OR v_helper_setting_active)
        ) INTO v_actor_is_helper_admin;
      END IF;

      IF OLD.id = auth.uid() OR NOT v_actor_is_helper_admin THEN
        IF NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
           OR (to_jsonb(NEW) ->> 'ban_until') IS DISTINCT FROM (to_jsonb(OLD) ->> 'ban_until')
           OR COALESCE((to_jsonb(NEW) ->> 'is_permanently_blocked')::boolean, FALSE) IS DISTINCT FROM COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) THEN
          RAISE EXCEPTION 'Only the Super Admin or an authorized Helper Admin can modify block or ban status.';
        END IF;

        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
          IF NOT (
            OLD.id = auth.uid()
            AND COALESCE(OLD.is_blocked, FALSE) = FALSE
            AND COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) = FALSE
            AND OLD.verification_status IN ('pending', 'rejected')
            AND NEW.verification_status = 'video_submitted'
          ) THEN
            RAISE EXCEPTION 'Only the Super Admin can approve or change verification status.';
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_super_admin_update ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_update();

CREATE OR REPLACE FUNCTION public.protect_super_admin_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_protect_super_admin_delete ON public.profiles;
CREATE TRIGGER trg_protect_super_admin_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_super_admin_delete();

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.moderation_logs;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_STORAGE_OPTIMIZATION_SQL = `-- Free-Tier Storage Optimization & Auto-Cleanup Upgrade SQL
-- Run this in Supabase Dashboard -> SQL Editor

-- 1. Add per-user video permission flag + optional auto-expiring media columns to messages
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_upload_video BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.protect_video_upload_permission()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.can_upload_video IS DISTINCT FROM OLD.can_upload_video THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only the Super Admin can change member video upload permissions.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_video_upload_permission ON public.profiles;
CREATE TRIGGER trg_protect_video_upload_permission
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_video_upload_permission();

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_path TEXT;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_expires_at TIMESTAMPTZ;

-- 2. Create chat-media bucket for compressed photos, voice notes, PDFs & 24h videos
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO NOTHING;

-- 3. Allow Super Admin to delete expired verification videos & 30d+ chat media
DROP POLICY IF EXISTS "Super Admin can delete expired verification videos" ON public.verification_videos;
CREATE POLICY "Super Admin can delete expired verification videos"
  ON public.verification_videos FOR DELETE TO authenticated
  USING (
    expires_at < NOW() AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Authenticated delete own avatars" ON storage.objects;
CREATE POLICY "Authenticated delete own avatars"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
      )
    )
  );

DROP POLICY IF EXISTS "Super Admin delete expired verification videos" ON storage.objects;
CREATE POLICY "Super Admin delete expired verification videos"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'verification-videos' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

DROP POLICY IF EXISTS "Authenticated upload chat media" ON storage.objects;
CREATE POLICY "Authenticated upload chat media"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Public read chat media" ON storage.objects;
CREATE POLICY "Public read chat media"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Super Admin delete old chat media" ON storage.objects;
CREATE POLICY "Super Admin delete old chat media"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
    )
  );

-- 4. RPCs to permanently delete 24h expired chat videos & clean expired verification videos (>24h) & old chat media (>30d)
CREATE OR REPLACE FUNCTION public.cleanup_expired_chat_videos()
RETURNS INTEGER AS $$
DECLARE
  v_deleted_videos INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_verified_family_member() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Only verified family members can run expired video cleanup.';
  END IF;

  DELETE FROM public.messages
  WHERE media_url IS NOT NULL
    AND COALESCE(media_path, media_url, '') !~* '(^|/)(voice-|doc-|sos-|broadcast-photo-|voice-broadcast-|video-broadcast-)'
    AND (
      COALESCE(media_path, media_url, '') ~* '(^|/)video-'
      OR COALESCE(media_path, media_url, '') ~* '\\.(mp4|mov|m4v|3gp)(\\?|$)'
    )
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - INTERVAL '24 hours'
    );

  GET DIAGNOSTICS v_deleted_videos = ROW_COUNT;
  RETURN v_deleted_videos;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cleanup_expired_chat_videos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_chat_videos() TO authenticated;

CREATE OR REPLACE FUNCTION public.cleanup_expired_media_metadata(
  p_chat_media_days INTEGER DEFAULT 30
)
RETURNS INTEGER AS $$
DECLARE
  v_deleted_videos INTEGER := 0;
  v_cleared_messages INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.is_admin = TRUE AND p.role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Only the Super Admin can run storage cleanup.';
  END IF;

  DELETE FROM public.verification_videos WHERE expires_at < NOW();

  UPDATE public.profiles
    SET verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();

  UPDATE public.chat_requests
    SET request_video_url = NULL, verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();

  -- Permanently delete expired 24-hour chat video messages (never delete 24h broadcast messages)
  DELETE FROM public.messages
  WHERE media_url IS NOT NULL
    AND COALESCE(media_path, media_url, '') !~* '(^|/)(voice-|doc-|sos-|broadcast-photo-|voice-broadcast-|video-broadcast-)'
    AND (
      COALESCE(media_path, media_url, '') ~* '(^|/)video-'
      OR COALESCE(media_path, media_url, '') ~* '\\.(mp4|mov|m4v|3gp)(\\?|$)'
    )
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - INTERVAL '24 hours'
    );
  GET DIAGNOSTICS v_deleted_videos = ROW_COUNT;

  UPDATE public.messages
  SET
    media_url = NULL,
    media_path = NULL,
    media_expires_at = NULL,
    content = CASE
      WHEN COALESCE(media_path, media_url, '') ~* '(^|/)(broadcast-photo-|voice-broadcast-|video-broadcast-)' THEN content
      WHEN COALESCE(TRIM(content), '') = '' AND COALESCE(media_path, media_url, '') ~* '(voice-|\\.(webm|ogg|m4a|mp3|wav))' THEN '[Voice note expired after 30 days]'
      WHEN COALESCE(TRIM(content), '') = '' THEN '[Photo expired after 30 days]'
      ELSE content
    END
  WHERE media_url IS NOT NULL
    AND (
      (media_expires_at IS NOT NULL AND media_expires_at < NOW())
      OR created_at < NOW() - MAKE_INTERVAL(days => GREATEST(1, p_chat_media_days))
    );

  GET DIAGNOSTICS v_cleared_messages = ROW_COUNT;
  RETURN v_deleted_videos + v_cleared_messages;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cleanup_expired_media_metadata(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_media_metadata(INTEGER) TO authenticated;

-- 5. Live Database (500 MB) & File Storage (1,024 MB) Usage Stats RPC (Super Admin ONLY)
CREATE OR REPLACE FUNCTION public.get_admin_storage_stats()
RETURNS JSONB AS $$
DECLARE
  v_is_super_admin BOOLEAN := FALSE;
  v_db_used BIGINT := 0;
  v_storage_used BIGINT := 0;
  v_storage_files BIGINT := 0;
  v_buckets JSONB := '[]'::jsonb;
BEGIN
  IF auth.role() = 'service_role' THEN
    v_is_super_admin := TRUE;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_admin = TRUE
        AND p.role = 'super_admin'
        AND p.verification_status = 'verified'
        AND LOWER(TRIM(p.email)) = 'mdsaddamislamicc@gmail.com'
    ) INTO v_is_super_admin;
  END IF;

  IF NOT v_is_super_admin THEN
    RAISE EXCEPTION 'Only the verified Super Admin can inspect database & storage usage.';
  END IF;

  SELECT pg_database_size(current_database())::BIGINT INTO v_db_used;

  SELECT
    COALESCE(SUM(COALESCE((o.metadata->>'size')::BIGINT, 0)), 0)::BIGINT,
    COUNT(*)::BIGINT
  INTO v_storage_used, v_storage_files
  FROM storage.objects o;

  WITH known_buckets AS (
    SELECT unnest(ARRAY[
      'safe-checkin-selfies',
      'chat-media',
      'avatars',
      'verification-videos',
      'moderation-evidence',
      'admin-archives'
    ]) AS bucket_id
    UNION
    SELECT DISTINCT o.bucket_id FROM storage.objects o
  ),
  bucket_agg AS (
    SELECT
      o.bucket_id,
      COALESCE(SUM(COALESCE((o.metadata->>'size')::BIGINT, 0)), 0)::BIGINT AS used_bytes,
      COUNT(*)::BIGINT AS file_count
    FROM storage.objects o
    GROUP BY o.bucket_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'bucket_id', kb.bucket_id,
        'used_bytes', COALESCE(ba.used_bytes, 0),
        'file_count', COALESCE(ba.file_count, 0)
      )
      ORDER BY COALESCE(ba.used_bytes, 0) DESC, kb.bucket_id ASC
    ),
    '[]'::jsonb
  )
  INTO v_buckets
  FROM known_buckets kb
  LEFT JOIN bucket_agg ba ON ba.bucket_id = kb.bucket_id;

  RETURN jsonb_build_object(
    'db_used_bytes', v_db_used,
    'db_limit_bytes', 524288000,
    'storage_used_bytes', v_storage_used,
    'storage_limit_bytes', 1073741824,
    'storage_file_count', v_storage_files,
    'buckets', v_buckets,
    'measured_at', NOW()
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage;

REVOKE ALL ON FUNCTION public.get_admin_storage_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_storage_stats() TO authenticated;
`;

export const SUPABASE_PRIVACY_CONSENT_SQL = `-- Strict 4-Step Family Privacy, Email Confirmation, Consent & 5s Video Verification SQL
-- Run this once in Supabase Dashboard -> SQL Editor

-- 1. Add on-demand 5s live video columns & status to chat_requests
ALTER TABLE public.chat_requests
  ADD COLUMN IF NOT EXISTS video_requested BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.chat_requests
  ADD COLUMN IF NOT EXISTS request_video_url TEXT;

DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.chat_requests'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.chat_requests DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.chat_requests
  ADD CONSTRAINT chat_requests_status_check
  CHECK (status IN ('pending', 'video_requested', 'verification_required', 'accepted', 'rejected', 'blocked'));

-- 2. SECURITY DEFINER helpers (prevents RLS recursion; enforces confirmed email + Super Admin approval)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin' AND p.is_admin = TRUE
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_verified_family_member()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid()
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND (
        u.email_confirmed_at IS NOT NULL
        OR LOWER(COALESCE(u.email, '')) = 'mdsaddamislamicc@gmail.com'
      )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
REVOKE ALL ON FUNCTION public.is_verified_family_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_verified_family_member() TO authenticated;

-- 3. Trigger enforcing strict 1-to-1 recipient consent & anti-spam after Reject
CREATE OR REPLACE FUNCTION public.enforce_chat_request_consent()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('rejected', 'blocked')
     AND auth.uid() = OLD.sender_id
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'This chat request was declined and cannot be re-sent.';
  END IF;

  IF auth.uid() = OLD.sender_id
     AND auth.uid() <> OLD.receiver_id
     AND NOT public.is_super_admin() THEN
    IF NEW.status IN ('accepted', 'rejected', 'blocked', 'video_requested', 'verification_required')
       AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Only the recipient can accept, decline, or request identity verification.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_chat_request_consent ON public.chat_requests;
CREATE TRIGGER trg_enforce_chat_request_consent
  BEFORE UPDATE ON public.chat_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_chat_request_consent();

-- 4. Lock down profiles directory: pending/unconfirmed accounts only see their own profile row
DROP POLICY IF EXISTS "Authenticated users can view family profiles" ON public.profiles;
DROP POLICY IF EXISTS "Verified members view directory; pending users view own profile" ON public.profiles;
CREATE POLICY "Verified members view directory; pending users view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR public.is_verified_family_member()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Users update own profile or admins can verify" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile or Super Admin approves members" ON public.profiles;
CREATE POLICY "Users update own profile or Super Admin approves members"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_super_admin())
  WITH CHECK (auth.uid() = id OR public.is_super_admin());

-- 5. Lock down chat_requests: only email-confirmed, Super-Admin-verified members can send/view
DROP POLICY IF EXISTS "Users see requests they sent or received" ON public.chat_requests;
CREATE POLICY "Users see requests they sent or received"
  ON public.chat_requests FOR SELECT TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Users can send chat requests" ON public.chat_requests;
DROP POLICY IF EXISTS "Verified members can send 1-to-1 chat requests" ON public.chat_requests;
CREATE POLICY "Verified members can send 1-to-1 chat requests"
  ON public.chat_requests FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND sender_id <> receiver_id
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.profiles r
      WHERE r.id = receiver_id
        AND r.verification_status = 'verified'
        AND COALESCE(r.is_blocked, FALSE) = FALSE
        AND (COALESCE(r.is_discoverable, TRUE) = TRUE OR public.is_super_admin())
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.chat_requests existing
      WHERE (
        (existing.sender_id = sender_id AND existing.receiver_id = receiver_id)
        OR (existing.sender_id = receiver_id AND existing.receiver_id = sender_id)
      )
      AND existing.status IN ('rejected', 'blocked')
    )
  );

DROP POLICY IF EXISTS "Sender or receiver can update chat request" ON public.chat_requests;
CREATE POLICY "Sender or receiver can update chat request"
  ON public.chat_requests FOR UPDATE TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  )
  WITH CHECK (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

-- 6. Lock down messages: strictly require BOTH verified status AND an accepted 1-to-1 chat request
DROP POLICY IF EXISTS "Users read their own 1-to-1 messages" ON public.messages;
CREATE POLICY "Users read their own 1-to-1 messages"
  ON public.messages FOR SELECT TO authenticated
  USING (
    (auth.uid() = sender_id OR auth.uid() = receiver_id)
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.chat_requests r
      WHERE (
        (r.sender_id = messages.sender_id AND r.receiver_id = messages.receiver_id)
        OR (r.sender_id = messages.receiver_id AND r.receiver_id = messages.sender_id)
      )
      AND r.status = 'accepted'
    )
  );

DROP POLICY IF EXISTS "Users send 1-to-1 messages" ON public.messages;
CREATE POLICY "Users send 1-to-1 messages"
  ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND public.is_verified_family_member()
    AND EXISTS (
      SELECT 1 FROM public.chat_requests r
      WHERE (
        (r.sender_id = sender_id AND r.receiver_id = receiver_id)
        OR (r.sender_id = receiver_id AND r.receiver_id = sender_id)
      )
      AND r.status = 'accepted'
    )
  );

-- 7. Keep 24-hour auto-purge clearing request_video_url as well
CREATE OR REPLACE FUNCTION public.purge_expired_verifications()
RETURNS TRIGGER AS $$
BEGIN
  DELETE FROM public.verification_videos WHERE expires_at < NOW();
  UPDATE public.profiles
    SET verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();
  UPDATE public.chat_requests
    SET request_video_url = NULL, verification_video_url = NULL, verification_expires_at = NULL
    WHERE verification_expires_at IS NOT NULL AND verification_expires_at < NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
`;

export const SUPABASE_IMAGE_MODERATION_SQL = `-- Post-Send AI Image Moderation, 5-Strike Ban Ladder, Evidence Bucket & Super Admin Console SQL
-- Run this once in Supabase Dashboard -> SQL Editor

-- 1. Add 5-strike ban ladder & custom warning columns to public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ban_until TIMESTAMPTZ;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_permanently_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_warning_message TEXT;
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS admin_warning_at TIMESTAMPTZ;

-- 2. Add AI confidence, strike number, restricted evidence & admin false-positive review columns to public.moderation_logs
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(4,3);
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS strike_number INTEGER;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS evidence_url TEXT;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS evidence_path TEXT;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS ban_status_snapshot TEXT;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS message_id UUID;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS original_content TEXT;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS reviewed_safe BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS admin_feedback TEXT;
ALTER TABLE public.moderation_logs
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.moderation_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_id UUID REFERENCES public.moderation_logs(id) ON DELETE SET NULL,
  message_id UUID,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  feedback_note TEXT NOT NULL,
  evidence_path TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.moderation_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Verified members read moderation allow context" ON public.moderation_feedback;
CREATE POLICY "Verified members read moderation allow context"
  ON public.moderation_feedback FOR SELECT TO authenticated
  USING (public.is_verified_family_member() OR public.is_super_admin());

DROP POLICY IF EXISTS "Super Admin manages moderation feedback" ON public.moderation_feedback;
CREATE POLICY "Super Admin manages moderation feedback"
  ON public.moderation_feedback FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.moderation_logs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%action_type%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.moderation_logs DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.moderation_logs
  ADD CONSTRAINT moderation_logs_action_type_check
  CHECK (action_type IN (
    'bypassed_super_admin_test',
    'auto_deleted_strike',
    'auto_temp_ban_24h',
    'auto_temp_ban_7d',
    'auto_permanent_block',
    'auto_blocked',
    'manual_block',
    'manual_temp_ban',
    'manual_unblock',
    'marked_safe_false_positive',
    'custom_warning',
    'flagged'
  ));

-- 3. Protect Super Admin & Block Non-Super-Admin Privilege/Moderation Escalation
CREATE OR REPLACE FUNCTION public.protect_super_admin_update()
RETURNS TRIGGER AS $$
DECLARE
  v_actor_is_super_admin BOOLEAN := FALSE;
  v_actor_is_helper_admin BOOLEAN := FALSE;
  v_helper_setting_active BOOLEAN := FALSE;
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    IF NEW.role IS DISTINCT FROM 'super_admin' OR NEW.is_admin IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'Super Admin account (mdsaddamislamicc@gmail.com) is permanently protected and cannot be demoted.';
    END IF;
    IF NEW.verification_status <> 'verified' THEN
      RAISE EXCEPTION 'Super Admin account cannot be unverified or rejected.';
    END IF;
    NEW.is_blocked := FALSE;
    NEW.ban_until := NULL;
    NEW.is_permanently_blocked := FALSE;
    NEW.block_reason := NULL;
  END IF;

  IF auth.uid() IS NOT NULL AND current_setting('app.bypass_profile_guard', true) IS DISTINCT FROM '1' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles sa
      WHERE sa.id = auth.uid()
        AND sa.role = 'super_admin'
        AND sa.is_admin = TRUE
    ) INTO v_actor_is_super_admin;

    IF NOT v_actor_is_super_admin THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Only the Super Admin can modify role or admin privileges.';
      END IF;

      IF OLD.id <> auth.uid()
         AND OLD.role = 'member'
         AND OLD.is_admin = FALSE
         AND LOWER(COALESCE(OLD.email, '')) <> 'mdsaddamislamicc@gmail.com' THEN
        IF to_regclass('public.app_settings') IS NOT NULL THEN
          SELECT EXISTS (
            SELECT 1 FROM public.app_settings s
            WHERE s.key = 'helper_admin:' || auth.uid()::text
              AND s.bool_value = TRUE
          ) INTO v_helper_setting_active;
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM public.profiles hp
          WHERE hp.id = auth.uid()
            AND hp.verification_status = 'verified'
            AND COALESCE(hp.is_blocked, FALSE) = FALSE
            AND hp.is_admin = FALSE
            AND LOWER(COALESCE(hp.email, '')) <> 'mdsaddamislamicc@gmail.com'
            AND (hp.role = 'helper_admin' OR v_helper_setting_active)
        ) INTO v_actor_is_helper_admin;
      END IF;

      IF OLD.id = auth.uid() OR NOT v_actor_is_helper_admin THEN
        IF NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
           OR (to_jsonb(NEW) ->> 'ban_until') IS DISTINCT FROM (to_jsonb(OLD) ->> 'ban_until')
           OR COALESCE((to_jsonb(NEW) ->> 'is_permanently_blocked')::boolean, FALSE) IS DISTINCT FROM COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) THEN
          RAISE EXCEPTION 'Only the Super Admin or an authorized Helper Admin can modify block or ban status.';
        END IF;

        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
          IF NOT (
            OLD.id = auth.uid()
            AND COALESCE(OLD.is_blocked, FALSE) = FALSE
            AND COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) = FALSE
            AND OLD.verification_status IN ('pending', 'rejected')
            AND NEW.verification_status = 'video_submitted'
          ) THEN
            RAISE EXCEPTION 'Only the Super Admin can approve or change verification status.';
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 4. Update verified family member helper to enforce temporary cooldowns & permanent blocks via RLS
CREATE OR REPLACE FUNCTION public.is_verified_family_member()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid()
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
      AND (p.ban_until IS NULL OR p.ban_until <= NOW())
      AND (
        u.email_confirmed_at IS NOT NULL
        OR LOWER(COALESCE(u.email, '')) = 'mdsaddamislamicc@gmail.com'
      )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, auth;

-- 5. Allow sender or Super Admin to redact/delete flagged messages on both sides, delete flagged media from chat-media, and log moderation events
DROP POLICY IF EXISTS "Receivers mark messages read" ON public.messages;
DROP POLICY IF EXISTS "Receivers mark read or sender/admin redacts flagged media" ON public.messages;
CREATE POLICY "Receivers mark read or sender/admin redacts flagged media"
  ON public.messages FOR UPDATE TO authenticated
  USING (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  )
  WITH CHECK (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Senders delete own messages" ON public.messages;
CREATE POLICY "Senders delete own messages"
  ON public.messages FOR DELETE TO authenticated
  USING (
    auth.uid() = sender_id
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Super Admin views moderation logs" ON public.moderation_logs;
CREATE POLICY "Super Admin views moderation logs"
  ON public.moderation_logs FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "Authenticated users log moderation events" ON public.moderation_logs;
DROP POLICY IF EXISTS "Verified members insert moderation logs" ON public.moderation_logs;
CREATE POLICY "Verified members insert moderation logs"
  ON public.moderation_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR auth.uid() = created_by
    OR public.is_super_admin()
  );

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.moderation_logs;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

DROP POLICY IF EXISTS "Super Admin delete old chat media" ON storage.objects;
DROP POLICY IF EXISTS "Sender or Super Admin deletes chat media" ON storage.objects;
CREATE POLICY "Sender or Super Admin deletes chat media"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

-- 6. Restricted Private moderation-evidence bucket (ONLY Super Admin can read or delete)
INSERT INTO storage.buckets (id, name, public)
VALUES ('moderation-evidence', 'moderation-evidence', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated upload moderation evidence" ON storage.objects;
CREATE POLICY "Authenticated upload moderation evidence"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'moderation-evidence' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "Only Super Admin reads moderation evidence" ON storage.objects;
CREATE POLICY "Only Super Admin reads moderation evidence"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'moderation-evidence' AND public.is_super_admin());

DROP POLICY IF EXISTS "Only Super Admin deletes moderation evidence" ON storage.objects;
CREATE POLICY "Only Super Admin deletes moderation evidence"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'moderation-evidence' AND public.is_super_admin());

-- 7. Permanent Member Account Deletion RPC (Super Admin only; Super Admin account immune)
CREATE OR REPLACE FUNCTION public.delete_member_account(p_target_user_id UUID)
RETURNS VOID AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the Super Admin can permanently delete member accounts.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND (
        LOWER(COALESCE(p.email, '')) = 'mdsaddamislamicc@gmail.com'
        OR p.role = 'super_admin'
        OR p.is_admin = TRUE
      )
  ) THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;

  DELETE FROM public.user_push_tokens WHERE user_id = p_target_user_id;
  DELETE FROM public.verification_videos WHERE user_id = p_target_user_id;
  DELETE FROM public.messages WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
  DELETE FROM public.chat_requests WHERE sender_id = p_target_user_id OR receiver_id = p_target_user_id;
  DELETE FROM public.moderation_logs WHERE user_id = p_target_user_id;
  DELETE FROM public.profiles WHERE id = p_target_user_id;
  DELETE FROM auth.users WHERE id = p_target_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.delete_member_account(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_member_account(UUID) TO authenticated;

-- 8. Self-Service Permanent Account Deletion RPC (non-Super Admin users only)
CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS VOID AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to delete your account.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid
      AND (
        LOWER(COALESCE(p.email, '')) = 'mdsaddamislamicc@gmail.com'
        OR p.role = 'super_admin'
        OR p.is_admin = TRUE
      )
  ) THEN
    RAISE EXCEPTION 'Super Admin account is permanently protected and cannot be deleted.';
  END IF;

  DELETE FROM public.user_push_tokens WHERE user_id = v_uid;
  DELETE FROM public.verification_videos WHERE user_id = v_uid;
  DELETE FROM public.messages WHERE sender_id = v_uid OR receiver_id = v_uid;
  DELETE FROM public.chat_requests WHERE sender_id = v_uid OR receiver_id = v_uid;
  DELETE FROM public.moderation_logs WHERE user_id = v_uid;
  DELETE FROM public.profiles WHERE id = v_uid;
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;
`;

export const SUPABASE_READ_RECEIPTS_SQL = `-- WhatsApp-Style Message Delivery & Read Receipts Migration SQL
-- Run this once in Supabase Dashboard -> SQL Editor

-- 1. Add delivery status & receipt timestamps to public.messages
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'sent'
  CHECK (status IN ('sent', 'delivered', 'read'));

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Backfill any existing messages that already have read_at set
UPDATE public.messages
SET
  status = 'read',
  delivered_at = COALESCE(delivered_at, read_at)
WHERE read_at IS NOT NULL AND status <> 'read';

-- 2. RLS UPDATE policy: Recipients can update receipt status; sender/Super Admin can redact flagged media
DROP POLICY IF EXISTS "Receivers mark messages read" ON public.messages;
DROP POLICY IF EXISTS "Receivers mark read or sender/admin redacts flagged media" ON public.messages;
CREATE POLICY "Receivers mark read or sender/admin redacts flagged media"
  ON public.messages FOR UPDATE TO authenticated
  USING (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  )
  WITH CHECK (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  );

-- 3. Trigger protecting content & media_url so recipients can ONLY update status, delivered_at, and read_at
CREATE OR REPLACE FUNCTION public.protect_message_receipt_columns()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() = OLD.receiver_id
     AND auth.uid() <> OLD.sender_id
     AND NOT public.is_super_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.content IS DISTINCT FROM OLD.content
       OR NEW.media_url IS DISTINCT FROM OLD.media_url
       OR NEW.media_path IS DISTINCT FROM OLD.media_path
       OR NEW.media_expires_at IS DISTINCT FROM OLD.media_expires_at THEN
      RAISE EXCEPTION 'Recipients can only update delivery and read receipt status.';
    END IF;
  END IF;

  IF NEW.read_at IS NOT NULL OR NEW.status = 'read' THEN
    NEW.status := 'read';
    NEW.read_at := COALESCE(NEW.read_at, OLD.read_at, NOW());
    NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, NEW.read_at);
  ELSIF NEW.delivered_at IS NOT NULL OR NEW.status = 'delivered' THEN
    IF OLD.status = 'read' OR OLD.read_at IS NOT NULL THEN
      NEW.status := 'read';
      NEW.read_at := OLD.read_at;
      NEW.delivered_at := COALESCE(OLD.delivered_at, OLD.read_at);
    ELSE
      NEW.status := 'delivered';
      NEW.delivered_at := COALESCE(OLD.delivered_at, NEW.delivered_at, NOW());
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_message_receipt_columns ON public.messages;
CREATE TRIGGER trg_protect_message_receipt_columns
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_message_receipt_columns();

-- 4. Ensure Realtime broadcasts message updates cleanly
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_PRESENCE_PUSH_SQL = `-- Presence (last_seen_at) & FCM Push Notification Tokens SQL
-- Run this once in Supabase Dashboard -> SQL Editor

-- 1. Add last_seen_at to public.profiles for offline "Last seen today at HH:MM" status
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- 2. Create user_push_tokens table to store FCM Web Push device tokens
CREATE TABLE IF NOT EXISTS public.user_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  device_platform TEXT DEFAULT 'web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push tokens" ON public.user_push_tokens;
CREATE POLICY "Users manage own push tokens"
  ON public.user_push_tokens FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Protected RPC so /api/send-push can look up recipient tokens without exposing user_push_tokens publicly
CREATE OR REPLACE FUNCTION public.get_recipient_push_tokens(p_recipient_id UUID)
RETURNS TABLE (token TEXT) AS $$
BEGIN
  IF NOT public.is_verified_family_member() THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles r
    WHERE r.id = p_recipient_id
      AND r.verification_status = 'verified'
      AND COALESCE(r.is_blocked, FALSE) = FALSE
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.chat_requests cr
    WHERE (
      (cr.sender_id = auth.uid() AND cr.receiver_id = p_recipient_id)
      OR (cr.sender_id = p_recipient_id AND cr.receiver_id = auth.uid())
    )
    AND cr.status IN ('rejected', 'blocked')
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT t.token FROM public.user_push_tokens t
  WHERE t.user_id = p_recipient_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.get_recipient_push_tokens(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_recipient_push_tokens(UUID) TO authenticated;
`;

export const SUPABASE_CUSTOM_TITLE_SQL = `-- Optional Custom Title / Designation Column Migration SQL
-- Run this once in Supabase Dashboard -> SQL Editor
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS custom_title TEXT;
`;

export const SUPABASE_APP_SETTINGS_SQL = `-- Global App Settings Table, Signup Approval Gate & Phase 2 Security Hardening SQL
-- Run this once in Supabase Dashboard -> SQL Editor

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  bool_value BOOLEAN NOT NULL DEFAULT FALSE,
  text_value TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS text_value TEXT;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Verified users can view app settings" ON public.app_settings;
CREATE POLICY "Verified users can view app settings"
  ON public.app_settings FOR SELECT TO authenticated
  USING (
    (public.is_verified_family_member() OR public.is_super_admin())
    AND (
      key NOT IN (
        'super_admin_master_pin_hash',
        'vault_secret_1_hash',
        'vault_secret_2_hash',
        'super_admin_archive_master_hash'
      )
      OR public.is_super_admin()
    )
  );

DROP POLICY IF EXISTS "Anyone can view signup approval mode" ON public.app_settings;
CREATE POLICY "Anyone can view signup approval mode"
  ON public.app_settings FOR SELECT TO anon, authenticated
  USING (key = 'require_admin_approval');

DROP POLICY IF EXISTS "Super admin manages app settings" ON public.app_settings;
CREATE POLICY "Super admin manages app settings"
  ON public.app_settings FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

INSERT INTO public.app_settings (key, bool_value)
VALUES ('require_admin_approval', TRUE)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_require_admin_approval()
RETURNS BOOLEAN AS $$
DECLARE
  v_val BOOLEAN;
BEGIN
  IF to_regclass('public.app_settings') IS NOT NULL THEN
    SELECT s.bool_value INTO v_val
    FROM public.app_settings s
    WHERE s.key = 'require_admin_approval'
    LIMIT 1;
    IF FOUND AND v_val IS NOT NULL THEN
      RETURN v_val;
    END IF;
  END IF;
  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.get_require_admin_approval() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_require_admin_approval() TO anon, authenticated;

-- Sync signup triggers & privilege-escalation protection
CREATE OR REPLACE FUNCTION public.enforce_first_user_super_admin()
RETURNS TRIGGER AS $$
DECLARE
  verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
BEGIN
  SELECT COUNT(*) INTO verified_admin_count
  FROM public.profiles
  WHERE id <> NEW.id
    AND (role = 'super_admin' OR is_admin = TRUE)
    AND verification_status = 'verified';

  IF LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN
    NEW.role := 'super_admin';
    NEW.is_admin := TRUE;
    NEW.verification_status := 'verified';
    NEW.is_blocked := FALSE;
    NEW.block_reason := NULL;
  ELSE
    NEW.role := 'member';
    NEW.is_admin := FALSE;
    v_require_approval := public.get_require_admin_approval();
    IF NOT v_require_approval THEN
      IF NEW.verification_status NOT IN ('verified', 'pending', 'video_submitted') THEN
        NEW.verification_status := 'verified';
      END IF;
    ELSE
      IF NEW.verification_status NOT IN ('pending', 'video_submitted') THEN
        NEW.verification_status := 'pending';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.protect_super_admin_update()
RETURNS TRIGGER AS $$
DECLARE
  v_actor_is_super_admin BOOLEAN := FALSE;
  v_actor_is_helper_admin BOOLEAN := FALSE;
  v_helper_setting_active BOOLEAN := FALSE;
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
     OR OLD.role = 'super_admin'
     OR OLD.is_admin = TRUE THEN
    IF NEW.role IS DISTINCT FROM 'super_admin' OR NEW.is_admin IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'Super Admin account (mdsaddamislamicc@gmail.com) is permanently protected and cannot be demoted.';
    END IF;
    IF NEW.verification_status <> 'verified' THEN
      RAISE EXCEPTION 'Super Admin account cannot be unverified or rejected.';
    END IF;
    NEW.is_blocked := FALSE;
    NEW.ban_until := NULL;
    NEW.is_permanently_blocked := FALSE;
    NEW.block_reason := NULL;
  END IF;

  IF auth.uid() IS NOT NULL AND current_setting('app.bypass_profile_guard', true) IS DISTINCT FROM '1' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles sa
      WHERE sa.id = auth.uid()
        AND sa.role = 'super_admin'
        AND sa.is_admin = TRUE
    ) INTO v_actor_is_super_admin;

    IF NOT v_actor_is_super_admin THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Only the Super Admin can modify role or admin privileges.';
      END IF;

      IF OLD.id <> auth.uid()
         AND OLD.role = 'member'
         AND OLD.is_admin = FALSE
         AND LOWER(COALESCE(OLD.email, '')) <> 'mdsaddamislamicc@gmail.com' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.app_settings s
          WHERE s.key = 'helper_admin:' || auth.uid()::text
            AND s.bool_value = TRUE
        ) INTO v_helper_setting_active;

        SELECT EXISTS (
          SELECT 1 FROM public.profiles hp
          WHERE hp.id = auth.uid()
            AND hp.verification_status = 'verified'
            AND COALESCE(hp.is_blocked, FALSE) = FALSE
            AND hp.is_admin = FALSE
            AND LOWER(COALESCE(hp.email, '')) <> 'mdsaddamislamicc@gmail.com'
            AND (hp.role = 'helper_admin' OR v_helper_setting_active)
        ) INTO v_actor_is_helper_admin;
      END IF;

      IF OLD.id = auth.uid() OR NOT v_actor_is_helper_admin THEN
        IF NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
           OR (to_jsonb(NEW) ->> 'ban_until') IS DISTINCT FROM (to_jsonb(OLD) ->> 'ban_until')
           OR COALESCE((to_jsonb(NEW) ->> 'is_permanently_blocked')::boolean, FALSE) IS DISTINCT FROM COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) THEN
          RAISE EXCEPTION 'Only the Super Admin or an authorized Helper Admin can modify block or ban status.';
        END IF;

        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
          IF NOT (
            OLD.id = auth.uid()
            AND COALESCE(OLD.is_blocked, FALSE) = FALSE
            AND COALESCE((to_jsonb(OLD) ->> 'is_permanently_blocked')::boolean, FALSE) = FALSE
            AND OLD.verification_status IN ('pending', 'rejected')
            AND NEW.verification_status = 'video_submitted'
          ) THEN
            RAISE EXCEPTION 'Only the Super Admin can approve or change verification status.';
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
BEGIN
  SELECT COUNT(*) INTO verified_admin_count
  FROM public.profiles
  WHERE (role = 'super_admin' OR is_admin = TRUE)
    AND verification_status = 'verified';

  v_require_approval := public.get_require_admin_approval();

  INSERT INTO public.profiles (
    id, full_name, email, phone, avatar_url, family_relation, custom_title,
    role, is_admin, verification_status
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'Family Member'), '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'avatar_url',
    COALESCE(NEW.raw_user_meta_data->>'family_relation', 'Family Member'),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'custom_title', '')), ''),
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN 'super_admin' ELSE 'member' END,
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN TRUE ELSE FALSE END,
    CASE WHEN LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 OR NOT v_require_approval THEN 'verified' ELSE 'pending' END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.ensure_my_profile(
  p_full_name TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_family_relation TEXT DEFAULT NULL
)
RETURNS public.profiles AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_email TEXT;
  v_user_meta JSONB;
  v_verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM set_config('app.bypass_profile_guard', '1', true);

  SELECT email, raw_user_meta_data
    INTO v_user_email, v_user_meta
    FROM auth.users
    WHERE id = v_uid;

  SELECT COUNT(*) INTO v_verified_admin_count
    FROM public.profiles
    WHERE (role = 'super_admin' OR is_admin = TRUE)
      AND verification_status = 'verified';

  v_require_approval := public.get_require_admin_approval();

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id, full_name, email, phone, avatar_url, family_relation,
      role, is_admin, verification_status
    )
    VALUES (
      v_uid,
      COALESCE(NULLIF(p_full_name, ''), NULLIF(v_user_meta->>'full_name', ''), split_part(COALESCE(p_email, v_user_email, 'Family Member'), '@', 1)),
      COALESCE(p_email, v_user_email),
      COALESCE(p_phone, v_user_meta->>'phone'),
      COALESCE(p_avatar_url, v_user_meta->>'avatar_url'),
      COALESCE(NULLIF(p_family_relation, ''), NULLIF(v_user_meta->>'family_relation', ''), 'Family Member'),
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin' ELSE 'member' END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE ELSE FALSE END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 OR NOT v_require_approval THEN 'verified' ELSE 'pending' END
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    UPDATE public.profiles
    SET
      full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
      email = COALESCE(p_email, email),
      phone = COALESCE(p_phone, phone),
      avatar_url = COALESCE(p_avatar_url, avatar_url),
      family_relation = COALESCE(NULLIF(p_family_relation, ''), family_relation),
      role = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin' ELSE role END,
      is_admin = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE ELSE is_admin END,
      verification_status = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'verified' ELSE verification_status END,
      updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

DROP POLICY IF EXISTS "Receivers mark read or sender/admin redacts flagged media" ON public.messages;
CREATE POLICY "Receivers mark read or sender/admin redacts flagged media"
  ON public.messages FOR UPDATE TO authenticated
  USING (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  )
  WITH CHECK (
    (auth.uid() = receiver_id AND public.is_verified_family_member())
    OR auth.uid() = sender_id
    OR public.is_super_admin()
  );

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_HELPER_ADMIN_SQL = `-- Helper Admin Role & Strict Privacy Guardrails SQL (1 Super Admin + Max 2 Helper Admins)
-- Run this once in Supabase Dashboard -> SQL Editor

-- 1. Allow 'helper_admin' in public.profiles.role
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.profiles'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%role%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'helper_admin', 'member'));

-- 2. Helper Admin verification function (verified, unblocked, never Super Admin)
CREATE OR REPLACE FUNCTION public.is_helper_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND p.is_admin = FALSE
      AND LOWER(COALESCE(p.email, '')) <> 'mdsaddamislamicc@gmail.com'
      AND (
        p.role = 'helper_admin'
        OR EXISTS (
          SELECT 1 FROM public.app_settings s
          WHERE s.key = 'helper_admin:' || p.id::text
            AND s.bool_value = TRUE
        )
      )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.is_helper_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_helper_admin() TO authenticated;

-- 3. Enforce max 2 Helper Admins & prevent Helper Admins from touching Super Admin, other Helper Admins, or roles
CREATE OR REPLACE FUNCTION public.protect_helper_admin_scope()
RETURNS TRIGGER AS $$
DECLARE
  v_helper_count INTEGER := 0;
BEGIN
  -- Enforce max 2 Helper Admins when Super Admin promotes a member
  IF NEW.role = 'helper_admin' AND OLD.role IS DISTINCT FROM 'helper_admin' THEN
    IF LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com'
       OR OLD.role = 'super_admin'
       OR OLD.is_admin = TRUE THEN
      RAISE EXCEPTION 'Super Admin role cannot be changed to Helper Admin.';
    END IF;

    SELECT COUNT(*) INTO v_helper_count
    FROM public.profiles
    WHERE id <> NEW.id AND role = 'helper_admin';

    IF v_helper_count >= 2 THEN
      RAISE EXCEPTION 'Maximum 2 Helper Admins allowed at a time.';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL AND public.is_helper_admin() AND NOT public.is_super_admin() THEN
    -- Helper Admins cannot modify themselves via admin actions, other Helper Admins, or the Super Admin
    IF OLD.id = auth.uid()
       OR OLD.role IN ('super_admin', 'helper_admin')
       OR OLD.is_admin = TRUE
       OR LOWER(COALESCE(OLD.email, '')) = 'mdsaddamislamicc@gmail.com' THEN
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         OR NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
         OR NEW.ban_until IS DISTINCT FROM OLD.ban_until
         OR NEW.is_permanently_blocked IS DISTINCT FROM OLD.is_permanently_blocked
         OR NEW.admin_warning_message IS DISTINCT FROM OLD.admin_warning_message
         OR NEW.role IS DISTINCT FROM OLD.role
         OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
        RAISE EXCEPTION 'Helper Admins can only moderate normal family members.';
      END IF;
    END IF;

    -- Helper Admins can never promote/demote roles, grant is_admin, or alter video permissions
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_admin IS DISTINCT FROM OLD.is_admin
       OR NEW.can_upload_video IS DISTINCT FROM OLD.can_upload_video THEN
      RAISE EXCEPTION 'Only the Super Admin can change user roles or video permissions.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_helper_admin_scope ON public.profiles;
CREATE TRIGGER trg_protect_helper_admin_scope
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_helper_admin_scope();

-- 4. Update profiles SELECT & UPDATE RLS to permit Helper Admins to moderate normal members only
DROP POLICY IF EXISTS "Verified members view directory; pending users view own profile" ON public.profiles;
CREATE POLICY "Verified members view directory; pending users view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR public.is_verified_family_member()
    OR public.is_super_admin()
    OR public.is_helper_admin()
  );

DROP POLICY IF EXISTS "Users update own profile or Super Admin approves members" ON public.profiles;
CREATE POLICY "Users update own profile or Super Admin approves members"
  ON public.profiles FOR UPDATE TO authenticated
  USING (
    auth.uid() = id
    OR public.is_super_admin()
    OR (
      public.is_helper_admin()
      AND role = 'member'
      AND is_admin = FALSE
      AND LOWER(COALESCE(email, '')) <> 'mdsaddamislamicc@gmail.com'
    )
  )
  WITH CHECK (
    auth.uid() = id
    OR public.is_super_admin()
    OR (
      public.is_helper_admin()
      AND role = 'member'
      AND is_admin = FALSE
      AND LOWER(COALESCE(email, '')) <> 'mdsaddamislamicc@gmail.com'
    )
  );

-- 5. Allow Helper Admins to review pending 5-second verification videos for normal members only
DROP POLICY IF EXISTS "Users and Super Admin can view unexpired videos" ON public.verification_videos;
CREATE POLICY "Users and Super Admin can view unexpired videos"
  ON public.verification_videos FOR SELECT TO authenticated
  USING (
    expires_at > NOW() AND (
      auth.uid() = user_id
      OR public.is_super_admin()
      OR (
        public.is_helper_admin()
        AND EXISTS (
          SELECT 1 FROM public.profiles tp
          WHERE tp.id = verification_videos.user_id
            AND tp.role = 'member'
            AND tp.is_admin = FALSE
            AND LOWER(COALESCE(tp.email, '')) <> 'mdsaddamislamicc@gmail.com'
        )
      )
      OR EXISTS (
        SELECT 1 FROM public.chat_requests r WHERE r.id = request_id AND r.receiver_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Super Admin can update verification video status" ON public.verification_videos;
CREATE POLICY "Super Admin can update verification video status"
  ON public.verification_videos FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_helper_admin()
      AND EXISTS (
        SELECT 1 FROM public.profiles tp
        WHERE tp.id = verification_videos.user_id
          AND tp.role = 'member'
          AND tp.is_admin = FALSE
          AND LOWER(COALESCE(tp.email, '')) <> 'mdsaddamislamicc@gmail.com'
      )
    )
  );

-- 6. Allow Helper Admins to INSERT audit logs for their actions, while keeping SELECT strictly Super Admin ONLY
DROP POLICY IF EXISTS "Super Admin views moderation logs" ON public.moderation_logs;
CREATE POLICY "Super Admin views moderation logs"
  ON public.moderation_logs FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "Verified members insert moderation logs" ON public.moderation_logs;
CREATE POLICY "Verified members insert moderation logs"
  ON public.moderation_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR public.is_super_admin()
    OR (public.is_helper_admin() AND auth.uid() = created_by)
  );
`;

export const SUPABASE_RLS_FIX_SQL = `-- Quick RLS & Super Admin Fix for public.profiles
-- Paste & Run in Supabase Dashboard -> SQL Editor

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member'
  CHECK (role IN ('super_admin', 'helper_admin', 'member'));

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin' AND p.is_admin = TRUE
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_verified_family_member()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid()
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND (
        u.email_confirmed_at IS NOT NULL
        OR LOWER(COALESCE(u.email, '')) = 'mdsaddamislamicc@gmail.com'
      )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, auth;

DROP POLICY IF EXISTS "Authenticated users can view family profiles" ON public.profiles;
DROP POLICY IF EXISTS "Verified members view directory; pending users view own profile" ON public.profiles;
CREATE POLICY "Verified members view directory; pending users view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR public.is_verified_family_member()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile or admins can verify" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile or Super Admin approves members" ON public.profiles;
CREATE POLICY "Users update own profile or Super Admin approves members"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_super_admin())
  WITH CHECK (auth.uid() = id OR public.is_super_admin());

CREATE OR REPLACE FUNCTION public.enforce_first_user_super_admin()
RETURNS TRIGGER AS $$
DECLARE
  verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
BEGIN
  SELECT COUNT(*) INTO verified_admin_count
  FROM public.profiles
  WHERE id <> NEW.id
    AND (role = 'super_admin' OR is_admin = TRUE)
    AND verification_status = 'verified';

  IF LOWER(COALESCE(NEW.email, '')) = 'mdsaddamislamicc@gmail.com' OR verified_admin_count = 0 THEN
    NEW.role := 'super_admin';
    NEW.is_admin := TRUE;
    NEW.verification_status := 'verified';
  ELSE
    NEW.role := 'member';
    NEW.is_admin := FALSE;
    IF to_regclass('public.app_settings') IS NOT NULL THEN
      SELECT COALESCE(
        (SELECT s.bool_value FROM public.app_settings s WHERE s.key = 'require_admin_approval' LIMIT 1),
        TRUE
      ) INTO v_require_approval;
    END IF;
    IF NOT v_require_approval THEN
      IF NEW.verification_status NOT IN ('verified', 'pending', 'video_submitted') THEN
        NEW.verification_status := 'verified';
      END IF;
    ELSE
      IF NEW.verification_status NOT IN ('pending', 'video_submitted') THEN
        NEW.verification_status := 'pending';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_first_user_super_admin ON public.profiles;
CREATE TRIGGER trg_enforce_first_user_super_admin
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_first_user_super_admin();

CREATE OR REPLACE FUNCTION public.ensure_my_profile(
  p_full_name TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_family_relation TEXT DEFAULT NULL
)
RETURNS public.profiles AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_email TEXT;
  v_user_meta JSONB;
  v_verified_admin_count INTEGER;
  v_require_approval BOOLEAN := TRUE;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM set_config('app.bypass_profile_guard', '1', true);

  SELECT email, raw_user_meta_data
    INTO v_user_email, v_user_meta
    FROM auth.users
    WHERE id = v_uid;

  SELECT COUNT(*) INTO v_verified_admin_count
    FROM public.profiles
    WHERE (role = 'super_admin' OR is_admin = TRUE)
      AND verification_status = 'verified';

  IF to_regclass('public.app_settings') IS NOT NULL THEN
    SELECT COALESCE(
      (SELECT s.bool_value FROM public.app_settings s WHERE s.key = 'require_admin_approval' LIMIT 1),
      TRUE
    ) INTO v_require_approval;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id, full_name, email, phone, avatar_url, family_relation,
      role, is_admin, verification_status
    )
    VALUES (
      v_uid,
      COALESCE(NULLIF(p_full_name, ''), NULLIF(v_user_meta->>'full_name', ''), split_part(COALESCE(p_email, v_user_email, 'Family Member'), '@', 1)),
      COALESCE(p_email, v_user_email),
      COALESCE(p_phone, v_user_meta->>'phone'),
      COALESCE(p_avatar_url, v_user_meta->>'avatar_url'),
      COALESCE(NULLIF(p_family_relation, ''), NULLIF(v_user_meta->>'family_relation', ''), 'Family Member'),
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin' ELSE 'member' END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE ELSE FALSE END,
      CASE WHEN LOWER(COALESCE(p_email, v_user_email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 OR NOT v_require_approval THEN 'verified' ELSE 'pending' END
    )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    UPDATE public.profiles
    SET
      full_name = COALESCE(NULLIF(p_full_name, ''), full_name),
      email = COALESCE(p_email, email),
      phone = COALESCE(p_phone, phone),
      avatar_url = COALESCE(p_avatar_url, avatar_url),
      family_relation = COALESCE(NULLIF(p_family_relation, ''), family_relation),
      role = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'super_admin' ELSE role END,
      is_admin = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN TRUE ELSE is_admin END,
      verification_status = CASE WHEN LOWER(COALESCE(p_email, v_user_email, email, '')) = 'mdsaddamislamicc@gmail.com' OR v_verified_admin_count = 0 THEN 'verified' ELSE verification_status END,
      updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  RETURN v_profile;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.ensure_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_my_profile(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
`;

export function isSchemaMissingError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST205' ||
    Boolean(error.message && error.message.includes('schema cache'))
  );
}

export function isRlsError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === '42501' ||
    Boolean(
      error.message &&
        error.message.toLowerCase().includes('row-level security policy')
    )
  );
}

export function isProtectedSuperAdmin(
  profile: Partial<FamilyProfile> | null | undefined
): boolean {
  if (!profile) return false;
  const isOwnerEmail =
    profile.email?.toLowerCase().trim() === PROTECTED_SUPER_ADMIN_EMAIL;
  return (
    isOwnerEmail ||
    profile.role === 'super_admin' ||
    profile.is_admin === true
  );
}

export function isSuperAdminMenuAuthorized(
  profile: Partial<FamilyProfile> | null | undefined
): boolean {
  if (!profile) return false;
  return (
    profile.email?.toLowerCase().trim() === PROTECTED_SUPER_ADMIN_EMAIL &&
    profile.role === 'super_admin'
  );
}

export function isHelperAdminProfile(
  profile: Partial<FamilyProfile> | null | undefined,
  helperAdminIds?: ReadonlySet<string> | string[]
): boolean {
  if (!profile || isProtectedSuperAdmin(profile)) return false;
  if (profile.role === 'helper_admin') return true;
  if (profile.id && helperAdminIds) {
    return Array.isArray(helperAdminIds)
      ? helperAdminIds.includes(profile.id)
      : helperAdminIds.has(profile.id);
  }
  return false;
}

export function isHelperAdminMenuAuthorized(
  profile: Partial<FamilyProfile> | null | undefined,
  helperAdminIds?: ReadonlySet<string> | string[]
): boolean {
  if (!profile || isProtectedSuperAdmin(profile)) return false;
  if (profile.verification_status !== 'verified' || profile.is_blocked) {
    return false;
  }
  return isHelperAdminProfile(profile, helperAdminIds);
}

export function normalizeProfile(
  raw: Partial<FamilyProfile> & { id: string }
): FamilyProfile {
  const isOwnerEmail =
    raw.email?.toLowerCase().trim() === PROTECTED_SUPER_ADMIN_EMAIL;
  const isAdmin = isOwnerEmail || Boolean(raw.is_admin);
  const role: UserRole =
    isOwnerEmail || raw.role === 'super_admin' || isAdmin
      ? 'super_admin'
      : raw.role === 'helper_admin'
        ? 'helper_admin'
        : 'member';
  const isImmuneSuperAdmin = role === 'super_admin';

  const isActiveTimedBan =
    !isImmuneSuperAdmin &&
    Boolean(raw.ban_until && new Date(raw.ban_until).getTime() > Date.now());
  const isPermBlocked = isImmuneSuperAdmin
    ? false
    : Boolean(raw.is_permanently_blocked);

  return {
    id: raw.id,
    full_name: raw.full_name || 'Family Member',
    email: raw.email ?? null,
    phone: raw.phone ?? null,
    avatar_url: raw.avatar_url ?? null,
    family_relation: raw.family_relation ?? 'Family Member',
    custom_title:
      typeof raw.custom_title === 'string' && raw.custom_title.trim()
        ? raw.custom_title.trim()
        : null,
    role,
    verification_status: isImmuneSuperAdmin
      ? 'verified'
      : raw.verification_status || 'pending',
    verification_video_url: raw.verification_video_url ?? null,
    verification_expires_at: raw.verification_expires_at ?? null,
    video_verification_requested_at: isImmuneSuperAdmin
      ? null
      : raw.video_verification_requested_at ?? null,
    can_upload_video: Boolean(raw.can_upload_video),
    is_discoverable: raw.is_discoverable === false ? false : true,
    is_admin: isImmuneSuperAdmin ? true : isAdmin,
    is_blocked: isImmuneSuperAdmin
      ? false
      : isPermBlocked || isActiveTimedBan || Boolean(raw.is_blocked),
    ban_until: isImmuneSuperAdmin ? null : raw.ban_until ?? null,
    is_permanently_blocked: isPermBlocked,
    admin_warning_message: isImmuneSuperAdmin
      ? null
      : raw.admin_warning_message ?? null,
    admin_warning_at: isImmuneSuperAdmin ? null : raw.admin_warning_at ?? null,
    moderation_flags_count: isImmuneSuperAdmin
      ? 0
      : Number(raw.moderation_flags_count ?? 0),
    block_reason: isImmuneSuperAdmin ? null : raw.block_reason ?? null,
    last_seen_at: raw.last_seen_at ?? null,
    sos_trusted_contacts: Array.isArray(raw.sos_trusted_contacts)
      ? Array.from(
          new Set(
            raw.sos_trusted_contacts.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : null,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || new Date().toISOString(),
  };
}

export function isNetworkError(
  error:
    | {
        code?: string;
        message?: string;
        details?: string;
        hint?: string;
        name?: string;
        status?: number;
      }
    | unknown
): boolean {
  if (!error) return false;
  if (typeof error === 'object' && error !== null) {
    const errObj = error as {
      name?: unknown;
      status?: unknown;
      message?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    if (errObj.name === 'AuthRetryableFetchError' || errObj.status === 0) {
      return true;
    }
    const combined = [errObj.message, errObj.details, errObj.hint, errObj.name]
      .filter((v) => typeof v === 'string')
      .join(' ')
      .toLowerCase();
    if (
      combined.includes('failed to fetch') ||
      combined.includes('networkerror') ||
      combined.includes('network request failed') ||
      combined.includes('load failed') ||
      combined.includes('err_network') ||
      combined.includes('fetcherror') ||
      combined.includes('timeout') ||
      combined.includes('aborted') ||
      combined.includes('econnreset') ||
      combined.includes('enotfound')
    ) {
      return true;
    }
  }
  const msg = typeof error === 'string' ? error : String(error);
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('err_network') ||
    lower.includes('fetcherror') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  );
}

export async function retryOnNetworkError<T extends { error?: unknown }>(
  fn: () => Promise<T>,
  retries = 2,
  delayMs = 550
): Promise<T> {
  let lastResult: T;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      lastResult = await fn();
      if (!lastResult.error || !isNetworkError(lastResult.error) || attempt === retries) {
        return lastResult;
      }
    } catch (err) {
      if (!isNetworkError(err) || attempt === retries) {
        throw err;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
  }
  return fn();
}

export interface EnsureProfileResult {
  profile: FamilyProfile | null;
  schemaMissing: boolean;
  rlsBlocked: boolean;
  networkError: boolean;
  errorMessage: string | null;
}

export async function ensureUserProfile(
  authUser: User,
  overrides?: Partial<
    Pick<
      FamilyProfile,
      | 'full_name'
      | 'email'
      | 'phone'
      | 'avatar_url'
      | 'family_relation'
      | 'custom_title'
    >
  >
): Promise<EnsureProfileResult> {
  try {
    const metaCustomTitle =
      typeof authUser.user_metadata?.custom_title === 'string' &&
      authUser.user_metadata.custom_title.trim()
        ? authUser.user_metadata.custom_title.trim()
        : null;
    const desiredCustomTitle =
      overrides?.custom_title !== undefined
        ? overrides.custom_title?.trim() || null
        : metaCustomTitle;

    // 1. Prefer SECURITY DEFINER RPC `ensure_my_profile` (bypasses RLS safely)
    const rpcRes = await retryOnNetworkError(
      async () =>
        supabase.rpc('ensure_my_profile', {
          p_full_name: overrides?.full_name ?? null,
          p_email: overrides?.email ?? authUser.email ?? null,
          p_phone: overrides?.phone ?? null,
          p_avatar_url: overrides?.avatar_url ?? null,
          p_family_relation: overrides?.family_relation ?? null,
        }),
      1,
      500
    );

    if (!rpcRes.error && rpcRes.data) {
      let synced = normalizeProfile(rpcRes.data as FamilyProfile);
      // Sync custom_title separately so existing 5-arg ensure_my_profile RPC keeps working seamlessly
      if (
        desiredCustomTitle !== null &&
        desiredCustomTitle !== (synced.custom_title ?? null)
      ) {
        const titlePatch = await supabase
          .from('profiles')
          .update({
            custom_title: desiredCustomTitle,
            updated_at: new Date().toISOString(),
          })
          .eq('id', authUser.id)
          .select('*')
          .maybeSingle();
        if (!titlePatch.error && titlePatch.data) {
          synced = normalizeProfile(titlePatch.data as FamilyProfile);
        } else {
          synced = normalizeProfile({
            ...synced,
            custom_title: desiredCustomTitle,
          });
        }
      } else if (!synced.custom_title && metaCustomTitle) {
        synced = normalizeProfile({
          ...synced,
          custom_title: metaCustomTitle,
        });
      }
      return {
        profile: synced,
        schemaMissing: false,
        rlsBlocked: false,
        networkError: false,
        errorMessage: null,
      };
    }

    if (rpcRes.error && isNetworkError(rpcRes.error)) {
      return {
        profile: null,
        schemaMissing: false,
        rlsBlocked: false,
        networkError: true,
        errorMessage: rpcRes.error.message,
      };
    }

    // 2. Fallback to direct table queries when RPC is not yet installed
    const { data: existing, error: fetchErr } = await retryOnNetworkError(
      async () =>
        supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle(),
      1,
      500
    );

    if (fetchErr) {
      return {
        profile: null,
        schemaMissing: isSchemaMissingError(fetchErr),
        rlsBlocked: isRlsError(fetchErr),
        networkError: isNetworkError(fetchErr),
        errorMessage: fetchErr.message,
      };
    }

    // Check if ANY verified Super Admin exists yet
    const { count: verifiedAdminCount, error: adminCountErr } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .or('role.eq.super_admin,is_admin.eq.true')
      .eq('verification_status', 'verified');

    if (adminCountErr && isNetworkError(adminCountErr)) {
      return {
        profile: existing ? normalizeProfile(existing as FamilyProfile) : null,
        schemaMissing: false,
        rlsBlocked: false,
        networkError: true,
        errorMessage: adminCountErr.message,
      };
    }

    const isOwnerEmail =
      authUser.email?.toLowerCase().trim() === PROTECTED_SUPER_ADMIN_EMAIL;
    const needsFirstSuperAdmin =
      isOwnerEmail || (!adminCountErr && (verifiedAdminCount ?? 0) === 0);

    if (existing) {
      const normalizedExisting = normalizeProfile(existing as FamilyProfile);
      const shouldPromoteToSuperAdmin =
        needsFirstSuperAdmin &&
        (normalizedExisting.role !== 'super_admin' ||
          !normalizedExisting.is_admin ||
          normalizedExisting.verification_status !== 'verified');

      if (shouldPromoteToSuperAdmin || (overrides && Object.keys(overrides).length > 0)) {
        const updatePayload: Record<string, unknown> = {
          ...(overrides || {}),
          updated_at: new Date().toISOString(),
        };
        if (shouldPromoteToSuperAdmin) {
          updatePayload.role = 'super_admin';
          updatePayload.is_admin = true;
          updatePayload.verification_status = 'verified';
        }

        let { data: updated, error: updateErr } = await retryOnNetworkError(
          async () =>
            supabase
              .from('profiles')
              .update(updatePayload)
              .eq('id', authUser.id)
              .select('*')
              .maybeSingle(),
          1,
          500
        );

        if (
          updateErr &&
          (updateErr.code === '42703' ||
            updateErr.code === 'PGRST204' ||
            updateErr.message.includes('custom_title')) &&
          'custom_title' in updatePayload
        ) {
          const { custom_title: _ignoredTitle, ...withoutCustomTitle } =
            updatePayload;
          const retryUpdate = await supabase
            .from('profiles')
            .update(withoutCustomTitle)
            .eq('id', authUser.id)
            .select('*')
            .maybeSingle();
          updated = retryUpdate.data;
          updateErr = retryUpdate.error;
        }

        if (updateErr && isRlsError(updateErr)) {
          return {
            profile: normalizedExisting,
            schemaMissing: false,
            rlsBlocked: true,
            networkError: false,
            errorMessage: updateErr.message,
          };
        }

        if (updateErr && isNetworkError(updateErr)) {
          return {
            profile: normalizedExisting,
            schemaMissing: false,
            rlsBlocked: false,
            networkError: true,
            errorMessage: updateErr.message,
          };
        }

        if (updated) {
          const normalizedUpdated = normalizeProfile(updated as FamilyProfile);
          return {
            profile:
              !normalizedUpdated.custom_title && desiredCustomTitle
                ? normalizeProfile({
                    ...normalizedUpdated,
                    custom_title: desiredCustomTitle,
                  })
                : normalizedUpdated,
            schemaMissing: false,
            rlsBlocked: false,
            networkError: false,
            errorMessage: null,
          };
        }
      }

      return {
        profile:
          !normalizedExisting.custom_title && desiredCustomTitle
            ? normalizeProfile({
                ...normalizedExisting,
                custom_title: desiredCustomTitle,
              })
            : normalizedExisting,
        schemaMissing: false,
        rlsBlocked: false,
        networkError: false,
        errorMessage: null,
      };
    }

    // No row in public.profiles yet: check total rows as backup check too
    const { count: totalCount } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    const isFirstUser = isOwnerEmail || needsFirstSuperAdmin || (totalCount ?? 0) === 0;
    const requireApprovalRes = isFirstUser
      ? { enabled: true }
      : await fetchRequireAdminApprovalSetting();
    const autoApproveSignup = !isFirstUser && !requireApprovalRes.enabled;
    const meta = authUser.user_metadata || {};

    const baseFields = {
      id: authUser.id,
      full_name:
        overrides?.full_name ||
        meta.full_name ||
        authUser.email?.split('@')[0] ||
        'Family Member',
      email: overrides?.email !== undefined ? overrides.email : authUser.email || null,
      phone: overrides?.phone !== undefined ? overrides.phone : meta.phone || null,
      avatar_url:
        overrides?.avatar_url !== undefined
          ? overrides.avatar_url
          : meta.avatar_url || null,
      family_relation:
        overrides?.family_relation || meta.family_relation || 'Family Member',
      is_admin: isFirstUser,
      verification_status: (isFirstUser || autoApproveSignup
        ? 'verified'
        : 'pending') as VerificationStatus,
    };

    const fullPayload = {
      ...baseFields,
      ...(desiredCustomTitle ? { custom_title: desiredCustomTitle } : {}),
      role: (isFirstUser ? 'super_admin' : 'member') as UserRole,
    };

    // Use INSERT (not UPSERT) so Postgres only checks the INSERT RLS policy
    let { data: created, error: insertErr } = await retryOnNetworkError(
      async () =>
        supabase
          .from('profiles')
          .insert(fullPayload)
          .select('*')
          .single(),
      1,
      500
    );

    // Graceful fallback if existing Supabase table hasn't added `role` or `custom_title` columns yet
    if (
      insertErr &&
      (insertErr.code === '42703' ||
        insertErr.code === 'PGRST204' ||
        insertErr.message.includes("'role'") ||
        insertErr.message.includes('column "role"') ||
        insertErr.message.includes('custom_title'))
    ) {
      const retry = await supabase
        .from('profiles')
        .insert(baseFields)
        .select('*')
        .single();
      created = retry.data;
      insertErr = retry.error;
    }

    if (insertErr) {
      return {
        profile: null,
        schemaMissing: isSchemaMissingError(insertErr),
        rlsBlocked: isRlsError(insertErr),
        networkError: isNetworkError(insertErr),
        errorMessage: insertErr.message,
      };
    }

    return {
      profile: created
        ? normalizeProfile({
            ...(created as FamilyProfile),
            role: isFirstUser ? 'super_admin' : (created as FamilyProfile).role,
          })
        : null,
      schemaMissing: false,
      rlsBlocked: false,
      networkError: false,
      errorMessage: null,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Network error syncing profile.';
    return {
      profile: null,
      schemaMissing: false,
      rlsBlocked: false,
      networkError: isNetworkError(err),
      errorMessage: message,
    };
  }
}
export const MEMBER_PUSH_DIAGNOSTICS_SETTING_KEY =
  'allow_member_push_diagnostics';
const MEMBER_PUSH_DIAGNOSTICS_LOCAL_KEY = 'fdc_allow_member_push_diagnostics';

export function readCachedMemberPushDiagnosticsAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.localStorage.getItem(MEMBER_PUSH_DIAGNOSTICS_LOCAL_KEY) === 'true'
    );
  } catch {
    return false;
  }
}

export function writeCachedMemberPushDiagnosticsAllowed(
  enabled: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MEMBER_PUSH_DIAGNOSTICS_LOCAL_KEY,
      enabled ? 'true' : 'false'
    );
  } catch {
    // ignore storage errors
  }
}

function isMissingAppSettingsTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    isSchemaMissingError(error) ||
    error.code === '42P01' ||
    Boolean(error.message && error.message.includes('app_settings'))
  );
}

export async function fetchMemberPushDiagnosticsAllowed(): Promise<{
  enabled: boolean;
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('bool_value')
      .eq('key', MEMBER_PUSH_DIAGNOSTICS_SETTING_KEY)
      .maybeSingle();

    if (error) {
      if (isMissingAppSettingsTableError(error)) {
        return {
          enabled: readCachedMemberPushDiagnosticsAllowed(),
          tableMissing: true,
        };
      }
      return {
        enabled: readCachedMemberPushDiagnosticsAllowed(),
        tableMissing: false,
      };
    }

    const enabled = Boolean(
      (data as { bool_value?: boolean } | null)?.bool_value
    );
    writeCachedMemberPushDiagnosticsAllowed(enabled);
    return { enabled, tableMissing: false };
  } catch {
    return {
      enabled: readCachedMemberPushDiagnosticsAllowed(),
      tableMissing: false,
    };
  }
}

export async function saveMemberPushDiagnosticsAllowed(
  enabled: boolean,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  writeCachedMemberPushDiagnosticsAllowed(enabled);
  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: MEMBER_PUSH_DIAGNOSTICS_SETTING_KEY,
        bool_value: enabled,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing: isMissingAppSettingsTableError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error: err instanceof Error ? err.message : 'Unable to save setting.',
    };
  }
}

export const REQUIRE_ADMIN_APPROVAL_SETTING_KEY = 'require_admin_approval';
const REQUIRE_ADMIN_APPROVAL_LOCAL_KEY = 'fdc_require_admin_approval_v1';

export function readCachedRequireAdminApproval(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(REQUIRE_ADMIN_APPROVAL_LOCAL_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeCachedRequireAdminApproval(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      REQUIRE_ADMIN_APPROVAL_LOCAL_KEY,
      enabled ? 'true' : 'false'
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchRequireAdminApprovalSetting(): Promise<{
  enabled: boolean;
  tableMissing: boolean;
}> {
  try {
    const { data: rowData, error: rowErr } = await supabase
      .from('app_settings')
      .select('bool_value')
      .eq('key', REQUIRE_ADMIN_APPROVAL_SETTING_KEY)
      .maybeSingle();

    if (!rowErr) {
      if (rowData && typeof (rowData as { bool_value?: unknown }).bool_value === 'boolean') {
        const enabled = Boolean((rowData as { bool_value: boolean }).bool_value);
        writeCachedRequireAdminApproval(enabled);
        return { enabled, tableMissing: false };
      }
      // Row not set yet -> default ON (true)
      return { enabled: true, tableMissing: false };
    }

    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      'get_require_admin_approval'
    );
    if (!rpcErr && typeof rpcData === 'boolean') {
      writeCachedRequireAdminApproval(rpcData);
      return { enabled: rpcData, tableMissing: false };
    }

    if (isMissingAppSettingsTableError(rowErr)) {
      return {
        enabled: readCachedRequireAdminApproval(),
        tableMissing: true,
      };
    }

    return {
      enabled: readCachedRequireAdminApproval(),
      tableMissing: false,
    };
  } catch {
    return {
      enabled: readCachedRequireAdminApproval(),
      tableMissing: false,
    };
  }
}

export async function saveRequireAdminApprovalSetting(
  enabled: boolean,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: REQUIRE_ADMIN_APPROVAL_SETTING_KEY,
        bool_value: enabled,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      const sqlMissing =
        isMissingAppSettingsTableError(error) || error.code === '42501';
      return {
        ok: false,
        tableMissing: sqlMissing,
        error: error.message,
      };
    }

    writeCachedRequireAdminApproval(enabled);
    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error: err instanceof Error ? err.message : 'Unable to save signup approval setting.',
    };
  }
}

export const SUPER_ADMIN_MASTER_PIN_SETTING_KEY = 'super_admin_master_pin_hash';
const SUPER_ADMIN_MASTER_PIN_CACHE_PREFIX = 'fdc_sa_master_pin_hash_';

export function readCachedSuperAdminMasterPinHash(
  uid?: string | null
): string | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(
      `${SUPER_ADMIN_MASTER_PIN_CACHE_PREFIX}${uid}`
    );
    return raw && raw.startsWith('v1$') ? raw : null;
  } catch {
    return null;
  }
}

export function writeCachedSuperAdminMasterPinHash(
  uid: string | null | undefined,
  pinHash: string | null
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = `${SUPER_ADMIN_MASTER_PIN_CACHE_PREFIX}${uid}`;
    if (pinHash && pinHash.startsWith('v1$')) {
      window.localStorage.setItem(key, pinHash);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchSuperAdminMasterPinHash(
  uid?: string | null
): Promise<{
  pinHash: string | null;
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('text_value')
      .eq('key', SUPER_ADMIN_MASTER_PIN_SETTING_KEY)
      .maybeSingle();

    if (error) {
      return {
        pinHash: readCachedSuperAdminMasterPinHash(uid),
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          Boolean(error.message?.toLowerCase().includes('text_value')),
      };
    }

    const val = (data as { text_value?: string | null } | null)?.text_value;
    if (typeof val === 'string' && val.startsWith('v1$')) {
      writeCachedSuperAdminMasterPinHash(uid, val);
      return { pinHash: val, tableMissing: false };
    }

    return {
      pinHash: readCachedSuperAdminMasterPinHash(uid),
      tableMissing: false,
    };
  } catch {
    return {
      pinHash: readCachedSuperAdminMasterPinHash(uid),
      tableMissing: false,
    };
  }
}

export async function saveSuperAdminMasterPinHash(
  pinHash: string,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: SUPER_ADMIN_MASTER_PIN_SETTING_KEY,
        bool_value: true,
        text_value: pinHash,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          error.code === '42703' ||
          error.code === '42501' ||
          error.code === 'PGRST204' ||
          Boolean(error.message?.toLowerCase().includes('text_value')),
        error: error.message,
      };
    }

    writeCachedSuperAdminMasterPinHash(adminId, pinHash);
    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to save Super Admin Security PIN.',
    };
  }
}

export const HELPER_ADMIN_SETTING_PREFIX = 'helper_admin:';
const HELPER_ADMINS_LOCAL_CACHE_KEY = 'family_deen_helper_admin_ids';

export function readCachedHelperAdminIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HELPER_ADMINS_LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, MAX_HELPER_ADMINS);
  } catch {
    return [];
  }
}

export function writeCachedHelperAdminIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids.filter(Boolean))).slice(
      0,
      MAX_HELPER_ADMINS
    );
    window.localStorage.setItem(
      HELPER_ADMINS_LOCAL_CACHE_KEY,
      JSON.stringify(unique)
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchHelperAdminIdsFromAppSettings(): Promise<{
  ids: string[];
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, bool_value')
      .like('key', `${HELPER_ADMIN_SETTING_PREFIX}%`);

    if (error) {
      return {
        ids: readCachedHelperAdminIds(),
        tableMissing: isMissingAppSettingsTableError(error),
      };
    }

    const activeIds = (
      (data as Array<{ key?: string; bool_value?: boolean }> | null) || []
    )
      .filter(
        (row) =>
          row.bool_value === true &&
          typeof row.key === 'string' &&
          row.key.startsWith(HELPER_ADMIN_SETTING_PREFIX)
      )
      .map((row) => row.key!.slice(HELPER_ADMIN_SETTING_PREFIX.length))
      .filter(Boolean)
      .slice(0, MAX_HELPER_ADMINS);

    writeCachedHelperAdminIds(activeIds);
    return { ids: activeIds, tableMissing: false };
  } catch {
    return {
      ids: readCachedHelperAdminIds(),
      tableMissing: false,
    };
  }
}

export async function saveHelperAdminStatusToAppSettings(
  profileId: string,
  enabled: boolean,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  const current = readCachedHelperAdminIds();
  const next = enabled
    ? Array.from(new Set([...current, profileId])).slice(0, MAX_HELPER_ADMINS)
    : current.filter((id) => id !== profileId);
  writeCachedHelperAdminIds(next);

  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: `${HELPER_ADMIN_SETTING_PREFIX}${profileId}`,
        bool_value: enabled,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing: isMissingAppSettingsTableError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error ? err.message : 'Unable to save Helper Admin role.',
    };
  }
}

export const VIDEO_UPLOAD_SETTING_PREFIX = 'video_upload:';
const VIDEO_UPLOAD_ALLOWED_LOCAL_CACHE_KEY = 'family_deen_video_upload_allowed_ids';

export function readCachedVideoUploadAllowedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIDEO_UPLOAD_ALLOWED_LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0
    );
  } catch {
    return [];
  }
}

export function writeCachedVideoUploadAllowedIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    window.localStorage.setItem(
      VIDEO_UPLOAD_ALLOWED_LOCAL_CACHE_KEY,
      JSON.stringify(unique)
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchVideoUploadAllowedIdsFromAppSettings(): Promise<{
  ids: string[];
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, bool_value')
      .like('key', `${VIDEO_UPLOAD_SETTING_PREFIX}%`);

    if (error) {
      return {
        ids: readCachedVideoUploadAllowedIds(),
        tableMissing: isMissingAppSettingsTableError(error),
      };
    }

    const activeIds = (
      (data as Array<{ key?: string; bool_value?: boolean }> | null) ?? []
    )
      .filter(
        (row) =>
          row.bool_value === true &&
          typeof row.key === 'string' &&
          row.key.startsWith(VIDEO_UPLOAD_SETTING_PREFIX)
      )
      .map((row) => row.key!.slice(VIDEO_UPLOAD_SETTING_PREFIX.length))
      .filter(Boolean);

    writeCachedVideoUploadAllowedIds(activeIds);
    return { ids: activeIds, tableMissing: false };
  } catch {
    return {
      ids: readCachedVideoUploadAllowedIds(),
      tableMissing: false,
    };
  }
}

export async function saveVideoUploadPermissionToAppSettings(
  profileId: string,
  allowed: boolean,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  const current = readCachedVideoUploadAllowedIds();
  const next = allowed
    ? Array.from(new Set([...current, profileId]))
    : current.filter((id) => id !== profileId);
  writeCachedVideoUploadAllowedIds(next);

  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: `${VIDEO_UPLOAD_SETTING_PREFIX}${profileId}`,
        bool_value: allowed,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing: isMissingAppSettingsTableError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to save video upload permission.',
    };
  }
}

const PROFILE_DISCOVERABILITY_LOCAL_PREFIX = 'fdc_profile_discoverable_';

export function readCachedDiscoverability(
  uid?: string | null
): boolean | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(
      `${PROFILE_DISCOVERABILITY_LOCAL_PREFIX}${uid}`
    );
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function writeCachedDiscoverability(
  uid: string | null | undefined,
  isDiscoverable: boolean
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      `${PROFILE_DISCOVERABILITY_LOCAL_PREFIX}${uid}`,
      isDiscoverable ? 'true' : 'false'
    );
  } catch {
    // ignore storage errors
  }
}

export async function updateOwnProfileDiscoverability(
  userId: string,
  isDiscoverable: boolean
): Promise<{
  ok: boolean;
  savedLocallyOnly: boolean;
  columnMissing: boolean;
  profile: FamilyProfile | null;
  error?: string;
}> {
  writeCachedDiscoverability(userId, isDiscoverable);
  const nowIso = new Date().toISOString();

  // Keep user metadata quietly synced as secondary backup
  void supabase.auth
    .updateUser({
      data: { is_discoverable: isDiscoverable },
    })
    .catch(() => undefined);

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        is_discoverable: isDiscoverable,
        updated_at: nowIso,
      })
      .eq('id', userId)
      .select('*')
      .single();

    if (error) {
      const msgLower = (error.message || '').toLowerCase();
      const missingCol =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        msgLower.includes('is_discoverable');

      if (missingCol) {
        return {
          ok: true,
          savedLocallyOnly: true,
          columnMissing: true,
          profile: null,
        };
      }

      return {
        ok: false,
        savedLocallyOnly: false,
        columnMissing: false,
        profile: null,
        error: error.message,
      };
    }

    return {
      ok: true,
      savedLocallyOnly: false,
      columnMissing: false,
      profile: data ? normalizeProfile(data as FamilyProfile) : null,
    };
  } catch (err) {
    return {
      ok: false,
      savedLocallyOnly: false,
      columnMissing: false,
      profile: null,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to update profile visibility.',
    };
  }
}

export const SUPABASE_USER_DEVICES_SQL = `-- Family Deen Chat — Device, Login Heatmap & Signal Security Audit SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor

CREATE TABLE IF NOT EXISTS public.user_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  device_fingerprint TEXT,
  hardware_fingerprint TEXT,
  android_id TEXT,
  device_brand TEXT,
  device_model TEXT,
  android_sdk_int INTEGER,
  device_type TEXT NOT NULL DEFAULT 'Mobile',
  os TEXT NOT NULL DEFAULT 'Unknown',
  browser TEXT NOT NULL DEFAULT 'Unknown',
  user_agent TEXT,
  ip_address TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  network_isp TEXT,
  network_operator TEXT,
  connection_type TEXT,
  signal_quality TEXT DEFAULT 'decent',
  location_source TEXT DEFAULT 'IP Geolocation',
  battery_level INTEGER,
  is_charging BOOLEAN,
  emergency_imei TEXT,
  emergency_imei_2 TEXT,
  emergency_imei_updated_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  login_count INTEGER NOT NULL DEFAULT 1,
  is_trusted BOOLEAN NOT NULL DEFAULT FALSE,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  force_logout_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_id)
);

ALTER TABLE public.user_devices
  ADD COLUMN IF NOT EXISTS battery_level INTEGER,
  ADD COLUMN IF NOT EXISTS is_charging BOOLEAN,
  ADD COLUMN IF NOT EXISTS device_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS hardware_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS android_id TEXT,
  ADD COLUMN IF NOT EXISTS device_brand TEXT,
  ADD COLUMN IF NOT EXISTS device_model TEXT,
  ADD COLUMN IF NOT EXISTS android_sdk_int INTEGER,
  ADD COLUMN IF NOT EXISTS network_operator TEXT,
  ADD COLUMN IF NOT EXISTS emergency_imei TEXT,
  ADD COLUMN IF NOT EXISTS emergency_imei_2 TEXT,
  ADD COLUMN IF NOT EXISTS emergency_imei_updated_at TIMESTAMPTZ;

-- Enforce clean 14-16 digit format when optional Emergency IMEI 1 / IMEI 2 are stored
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_user_devices_emergency_imei_format'
      AND conrelid = 'public.user_devices'::regclass
  ) THEN
    ALTER TABLE public.user_devices
      ADD CONSTRAINT chk_user_devices_emergency_imei_format
      CHECK (emergency_imei IS NULL OR emergency_imei ~ '^[0-9]{14,16}$');
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_user_devices_emergency_imei_2_format'
      AND conrelid = 'public.user_devices'::regclass
  ) THEN
    ALTER TABLE public.user_devices
      ADD CONSTRAINT chk_user_devices_emergency_imei_2_format
      CHECK (emergency_imei_2 IS NULL OR emergency_imei_2 ~ '^[0-9]{14,16}$');
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS device_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS hardware_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_user_devices_user_id
  ON public.user_devices (user_id);

CREATE INDEX IF NOT EXISTS idx_user_devices_last_active
  ON public.user_devices (last_active_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_devices_device_fingerprint
  ON public.user_devices (device_fingerprint);

CREATE INDEX IF NOT EXISTS idx_user_devices_hardware_fingerprint
  ON public.user_devices (hardware_fingerprint);

CREATE INDEX IF NOT EXISTS idx_user_devices_android_id
  ON public.user_devices (android_id);

CREATE INDEX IF NOT EXISTS idx_profiles_hardware_fingerprint
  ON public.profiles (hardware_fingerprint);

ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;

-- Ensure non-Super Admin users cannot alter trust, block, or force-logout flags,
-- and guarantee Super Admin devices can never be blocked, untrusted, or force-logged-out.
CREATE OR REPLACE FUNCTION public.protect_user_device_security_columns()
RETURNS TRIGGER AS $$
DECLARE
  v_target_is_super_admin BOOLEAN := FALSE;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles sa
    WHERE sa.id = COALESCE(NEW.user_id, OLD.user_id)
      AND (
        LOWER(COALESCE(sa.email, '')) = 'mdsaddamislamicc@gmail.com'
        OR sa.role = 'super_admin'
        OR sa.is_admin = TRUE
      )
  ) INTO v_target_is_super_admin;

  IF v_target_is_super_admin THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only the Super Admin can modify Super Admin device records.';
    END IF;
    NEW.is_trusted := TRUE;
    NEW.is_blocked := FALSE;
    NEW.force_logout_at := NULL;
    RETURN NEW;
  END IF;

  IF NOT public.is_super_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_trusted := FALSE;
      NEW.is_blocked := FALSE;
      NEW.force_logout_at := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.is_trusted := OLD.is_trusted;
      NEW.is_blocked := OLD.is_blocked;
      NEW.force_logout_at := OLD.force_logout_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_user_device_security_columns ON public.user_devices;
CREATE TRIGGER trg_protect_user_device_security_columns
  BEFORE INSERT OR UPDATE ON public.user_devices
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_device_security_columns();

-- Anti-Clone RPC: checks during signup ONLY if this exact unique installation UUID belongs to an active approved account without leaking PII.
-- Generic placeholders and shared canvas/screen/hardware fingerprints are strictly ignored to prevent false blocks on new phones.
CREATE OR REPLACE FUNCTION public.check_device_clone_registration(
  p_device_fingerprint TEXT DEFAULT NULL,
  p_hardware_fingerprint TEXT DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
  v_clean_uuid TEXT := lower(btrim(COALESCE(p_device_fingerprint, '')));
  v_found BOOLEAN := FALSE;
BEGIN
  -- Require a strict RFC-4122 UUID (rejects empty strings, "unknown", "default", nil UUID, and pure hardware hashes)
  IF v_clean_uuid = ''
     OR v_clean_uuid = '00000000-0000-0000-0000-000000000000'
     OR v_clean_uuid = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
     OR v_clean_uuid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_devices ud
    INNER JOIN public.profiles p ON p.id = ud.user_id
    WHERE p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
      AND (
        lower(COALESCE(ud.device_id, '')) = v_clean_uuid
        OR lower(COALESCE(ud.device_fingerprint, '')) = v_clean_uuid
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
      AND lower(COALESCE(p.device_fingerprint, '')) = v_clean_uuid
  )
  INTO v_found;

  RETURN COALESCE(v_found, FALSE);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.check_device_clone_registration(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_device_clone_registration(TEXT, TEXT) TO anon, authenticated;

-- Strict RLS: Only public.is_super_admin() can view or manage all devices;
-- authenticated users can only read/upsert their own device telemetry.
DROP POLICY IF EXISTS "Users read own devices or Super Admin reads all" ON public.user_devices;
CREATE POLICY "Users read own devices or Super Admin reads all"
  ON public.user_devices FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_super_admin());

DROP POLICY IF EXISTS "Users upsert own device telemetry" ON public.user_devices;
CREATE POLICY "Users upsert own device telemetry"
  ON public.user_devices FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own device or Super Admin manages all" ON public.user_devices;
CREATE POLICY "Users update own device or Super Admin manages all"
  ON public.user_devices FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_super_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_super_admin());

DROP POLICY IF EXISTS "Only Super Admin deletes device records" ON public.user_devices;
CREATE POLICY "Only Super Admin deletes device records"
  ON public.user_devices FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- Case-insensitive hardware model normalizer for cross-client (Web PWA <-> Android APK) same-phone matching
CREATE OR REPLACE FUNCTION public.normalize_device_model_key(
  p_brand TEXT DEFAULT NULL,
  p_model TEXT DEFAULT NULL,
  p_device_type TEXT DEFAULT NULL
)
RETURNS TEXT AS $$
DECLARE
  v_raw TEXT;
  v_clean TEXT;
  v_brand_clean TEXT;
  v_stripped TEXT;
BEGIN
  v_raw := NULLIF(btrim(COALESCE(p_model, '')), '');
  IF v_raw IS NULL AND p_device_type IS NOT NULL THEN
    v_raw := substring(p_device_type FROM '\(([^)]+)\)');
    IF v_raw IS NULL THEN
      v_raw := p_device_type;
    END IF;
  END IF;

  IF v_raw IS NULL THEN
    RETURN NULL;
  END IF;

  v_raw := regexp_replace(v_raw, '\s+Build/.*$', '', 'i');
  v_raw := regexp_replace(v_raw, '\s+MIUI/.*$', '', 'i');
  v_clean := regexp_replace(lower(btrim(v_raw)), '[^a-z0-9]+', '', 'g');

  IF v_clean = '' OR v_clean IN (
    'mobile', 'desktop', 'tablet', 'android', 'ios', 'iphone', 'ipad', 'ipod',
    'unknown', 'generic', 'browser', 'webview', 'k', 'u', 'wv', 'linux'
  ) THEN
    RETURN NULL;
  END IF;

  v_brand_clean := regexp_replace(lower(btrim(COALESCE(p_brand, ''))), '[^a-z0-9]+', '', 'g');
  IF v_brand_clean <> '' AND left(v_clean, length(v_brand_clean)) = v_brand_clean THEN
    v_stripped := substr(v_clean, length(v_brand_clean) + 1);
    IF length(v_stripped) >= 2 THEN
      v_clean := v_stripped;
    END IF;
  END IF;

  v_stripped := regexp_replace(
    v_clean,
    '^(oneplus|oppo|nothing|samsung|xiaomi|redmi|poco|vivo|iqoo|realme|google|motorola|honor|huawei|infinix|tecno|itel|nokia|asus|lenovo|sony|lg)+',
    ''
  );
  IF length(v_stripped) >= 2 THEN
    v_clean := v_stripped;
  END IF;

  RETURN NULLIF(v_clean, '');
END;
$$ LANGUAGE plpgsql IMMUTABLE SET search_path = public;

-- Server-authoritative cross-client (Web PWA <-> Android APK) same-phone auto-trust RPC.
-- Strictly verifies auth.uid() and ONLY trusts when an already-trusted, unblocked companion row
-- on the same account shares the same ANDROID_ID or same normalized hardware model key.
CREATE OR REPLACE FUNCTION public.auto_trust_matching_same_phone_device(
  p_device_id TEXT,
  p_device_brand TEXT DEFAULT NULL,
  p_device_model TEXT DEFAULT NULL,
  p_device_type TEXT DEFAULT NULL,
  p_android_id TEXT DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_dev_id TEXT := NULLIF(btrim(COALESCE(p_device_id, '')), '');
  v_target public.user_devices%ROWTYPE;
  v_target_android_id TEXT;
  v_target_model_key TEXT;
  v_has_trusted_companion BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL OR v_clean_dev_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
  ) THEN
    RETURN FALSE;
  END IF;

  SELECT *
  INTO v_target
  FROM public.user_devices
  WHERE user_id = v_uid
    AND device_id = v_clean_dev_id
    AND COALESCE(is_blocked, FALSE) = FALSE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  v_target_android_id := COALESCE(
    NULLIF(lower(btrim(COALESCE(p_android_id, ''))), ''),
    NULLIF(lower(btrim(COALESCE(v_target.android_id, ''))), '')
  );
  v_target_model_key := public.normalize_device_model_key(
    COALESCE(NULLIF(btrim(COALESCE(p_device_brand, '')), ''), v_target.device_brand),
    COALESCE(NULLIF(btrim(COALESCE(p_device_model, '')), ''), v_target.device_model),
    COALESCE(NULLIF(btrim(COALESCE(p_device_type, '')), ''), v_target.device_type)
  );

  SELECT EXISTS (
    SELECT 1
    FROM public.user_devices td
    WHERE td.user_id = v_uid
      AND td.id <> v_target.id
      AND td.is_trusted = TRUE
      AND COALESCE(td.is_blocked, FALSE) = FALSE
      AND (
        (
          v_target_android_id IS NOT NULL
          AND NULLIF(lower(btrim(COALESCE(td.android_id, ''))), '') = v_target_android_id
        )
        OR (
          (
            v_target_android_id IS NULL
            OR NULLIF(lower(btrim(COALESCE(td.android_id, ''))), '') IS NULL
          )
          AND v_target_model_key IS NOT NULL
          AND public.normalize_device_model_key(td.device_brand, td.device_model, td.device_type) = v_target_model_key
        )
      )
  )
  INTO v_has_trusted_companion;

  IF NOT v_has_trusted_companion THEN
    RETURN FALSE;
  END IF;

  UPDATE public.user_devices ud
  SET is_trusted = TRUE,
      is_blocked = FALSE,
      force_logout_at = NULL,
      updated_at = NOW()
  WHERE ud.user_id = v_uid
    AND COALESCE(ud.is_blocked, FALSE) = FALSE
    AND (
      ud.id = v_target.id
      OR (
        v_target_android_id IS NOT NULL
        AND NULLIF(lower(btrim(COALESCE(ud.android_id, ''))), '') = v_target_android_id
      )
      OR (
        (
          v_target_android_id IS NULL
          OR NULLIF(lower(btrim(COALESCE(ud.android_id, ''))), '') IS NULL
        )
        AND v_target_model_key IS NOT NULL
        AND public.normalize_device_model_key(ud.device_brand, ud.device_model, ud.device_type) = v_target_model_key
      )
    );

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.auto_trust_matching_same_phone_device(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auto_trust_matching_same_phone_device(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Idempotent One-Time Backfill: auto-heal existing users whose Web PWA and Android APK rows
-- represent the exact same physical phone model (never trusts genuinely different phone models).
UPDATE public.user_devices ud
SET is_trusted = TRUE,
    force_logout_at = NULL,
    updated_at = NOW()
WHERE ud.is_trusted = FALSE
  AND COALESCE(ud.is_blocked, FALSE) = FALSE
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = ud.user_id
      AND p.verification_status = 'verified'
      AND COALESCE(p.is_blocked, FALSE) = FALSE
      AND COALESCE(p.is_permanently_blocked, FALSE) = FALSE
  )
  AND EXISTS (
    SELECT 1
    FROM public.user_devices td
    WHERE td.user_id = ud.user_id
      AND td.id <> ud.id
      AND td.is_trusted = TRUE
      AND COALESCE(td.is_blocked, FALSE) = FALSE
      AND (
        (
          NULLIF(lower(btrim(COALESCE(ud.android_id, ''))), '') IS NOT NULL
          AND NULLIF(lower(btrim(COALESCE(td.android_id, ''))), '') = NULLIF(lower(btrim(COALESCE(ud.android_id, ''))), '')
        )
        OR (
          (
            NULLIF(lower(btrim(COALESCE(ud.android_id, ''))), '') IS NULL
            OR NULLIF(lower(btrim(COALESCE(td.android_id, ''))), '') IS NULL
          )
          AND public.normalize_device_model_key(ud.device_brand, ud.device_model, ud.device_type) IS NOT NULL
          AND public.normalize_device_model_key(ud.device_brand, ud.device_model, ud.device_type) =
              public.normalize_device_model_key(td.device_brand, td.device_model, td.device_type)
        )
      )
  );

-- Enable Realtime updates for single-device remote logout & instant new-device trust unlocking
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.user_devices;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_ACTIVITY_AUDIT_SQL = `-- Family Deen Chat — Live Activity & Call/Deletion Audit SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor

CREATE TABLE IF NOT EXISTS public.activity_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  peer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'call_completed',
      'call_missed',
      'call_declined',
      'call_cancelled',
      'message_text_sent',
      'message_voice_sent',
      'message_media_sent',
      'message_deleted_everyone',
      'message_deleted_me',
      'chat_cleared'
    )),
  call_type TEXT CHECK (call_type IN ('video', 'voice')),
  call_status TEXT,
  duration_seconds INTEGER,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade existing constraint idempotently if table already existed
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.activity_audit_logs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%event_type%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.activity_audit_logs DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.activity_audit_logs
  ADD CONSTRAINT activity_audit_logs_event_type_check
  CHECK (event_type IN (
    'call_completed',
    'call_missed',
    'call_declined',
    'call_cancelled',
    'message_text_sent',
    'message_voice_sent',
    'message_media_sent',
    'message_deleted_everyone',
    'message_deleted_me',
    'chat_cleared'
  ));

CREATE INDEX IF NOT EXISTS idx_activity_audit_logs_created_at
  ON public.activity_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_audit_logs_actor_id
  ON public.activity_audit_logs (actor_id);

ALTER TABLE public.activity_audit_logs ENABLE ROW LEVEL SECURITY;

-- Strict RLS: ONLY public.is_super_admin() can view or delete activity audit logs;
-- verified members can only insert their own call/message/deletion events.
DROP POLICY IF EXISTS "Only Super Admin reads activity audit logs" ON public.activity_audit_logs;
CREATE POLICY "Only Super Admin reads activity audit logs"
  ON public.activity_audit_logs FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "Verified members insert own activity audit events" ON public.activity_audit_logs;
CREATE POLICY "Verified members insert own activity audit events"
  ON public.activity_audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = actor_id
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Only Super Admin deletes activity audit logs" ON public.activity_audit_logs;
CREATE POLICY "Only Super Admin deletes activity audit logs"
  ON public.activity_audit_logs FOR DELETE TO authenticated
  USING (public.is_super_admin());

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_audit_logs;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;

const SOS_TRUSTED_CONTACTS_LOCAL_PREFIX = 'fdc_sos_trusted_contacts_';

export function readCachedSosTrustedContacts(uid?: string | null): string[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(
      `${SOS_TRUSTED_CONTACTS_LOCAL_PREFIX}${uid}`
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      )
    );
  } catch {
    return [];
  }
}

export function writeCachedSosTrustedContacts(
  uid: string | null | undefined,
  ids: string[]
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const clean = Array.from(
      new Set(
        ids.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      )
    );
    window.localStorage.setItem(
      `${SOS_TRUSTED_CONTACTS_LOCAL_PREFIX}${uid}`,
      JSON.stringify(clean)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function computeEffectiveSosRecipients(
  senderId: string,
  selectedContactIds: string[],
  allProfiles: FamilyProfile[]
): string[] {
  const superAdminIds = allProfiles
    .filter((p) => isProtectedSuperAdmin(p))
    .map((p) => p.id);

  const validSelectedIds = selectedContactIds.filter((id) => {
    if (!id || id === senderId) return false;
    const match = allProfiles.find((p) => p.id === id);
    return !match || (match.verification_status === 'verified' && !match.is_blocked);
  });

  return Array.from(new Set([...superAdminIds, ...validSelectedIds])).filter(
    (id) => id && id !== senderId
  );
}

export const SUPABASE_SOS_SYSTEM_SQL = `-- Family Deen Chat — Settings Emergency Contacts & SOS Emergency System SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor

-- 1. Add sos_trusted_contacts column to public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS sos_trusted_contacts UUID[] NOT NULL DEFAULT '{}'::uuid[];

-- 2. Create public.sos_alerts table
CREATE TABLE IF NOT EXISTS public.sos_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'resolved')),
  emergency_text TEXT,
  voice_note_url TEXT,
  voice_note_path TEXT,
  photo_url TEXT,
  photo_path TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  accuracy_meters INTEGER,
  acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  acknowledgement_note TEXT,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure existing deployments get acknowledgement, resolution & photo evidence columns cleanly
ALTER TABLE public.sos_alerts
  ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledgement_note TEXT,
  ADD COLUMN IF NOT EXISTS resolution_note TEXT,
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS photo_path TEXT;

CREATE INDEX IF NOT EXISTS idx_sos_alerts_created_at
  ON public.sos_alerts (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sos_alerts_sender_id
  ON public.sos_alerts (sender_id);

CREATE INDEX IF NOT EXISTS idx_sos_alerts_status
  ON public.sos_alerts (status);

-- 3. Always auto-include Super Admin(s) in recipient_ids and protect acknowledgement, media & resolution columns
CREATE OR REPLACE FUNCTION public.enforce_sos_alert_invariants()
RETURNS TRIGGER AS $$
DECLARE
  v_admin_ids UUID[];
BEGIN
  SELECT COALESCE(ARRAY_AGG(p.id), '{}'::uuid[]) INTO v_admin_ids
  FROM public.profiles p
  WHERE p.id <> NEW.sender_id
    AND (
      p.role = 'super_admin'
      OR p.is_admin = TRUE
      OR LOWER(COALESCE(p.email, '')) = 'mdsaddamislamicc@gmail.com'
    );

  NEW.recipient_ids := ARRAY(
    SELECT DISTINCT elem
    FROM UNNEST(COALESCE(NEW.recipient_ids, '{}'::uuid[]) || COALESCE(v_admin_ids, '{}'::uuid[])) AS elem
    WHERE elem IS NOT NULL AND elem <> NEW.sender_id
  );

  -- Normalize optional media URLs/paths so blank strings never overwrite existing evidence
  NEW.photo_url := NULLIF(BTRIM(NEW.photo_url), '');
  NEW.photo_path := NULLIF(BTRIM(NEW.photo_path), '');
  NEW.voice_note_url := NULLIF(BTRIM(NEW.voice_note_url), '');
  NEW.voice_note_path := NULLIF(BTRIM(NEW.voice_note_path), '');

  IF TG_OP = 'UPDATE' THEN
    IF OLD.sender_id IS DISTINCT FROM NEW.sender_id THEN
      RAISE EXCEPTION 'Cannot change SOS alert sender.';
    END IF;
    -- Allow attaching or updating photo_url & photo_path after alert creation;
    -- only preserve OLD.photo_url when a partial update omits photo_url (NULL).
    IF NEW.photo_url IS NOT NULL THEN
      NEW.photo_url := NEW.photo_url;
      NEW.photo_path := COALESCE(NEW.photo_path, OLD.photo_path);
    ELSIF OLD.photo_url IS NOT NULL THEN
      NEW.photo_url := OLD.photo_url;
      NEW.photo_path := COALESCE(NEW.photo_path, OLD.photo_path);
    END IF;

    -- Allow attaching or updating voice_note_url & voice_note_path after alert creation;
    -- only preserve OLD.voice_note_url when a partial update omits it (NULL).
    IF NEW.voice_note_url IS NOT NULL THEN
      NEW.voice_note_url := NEW.voice_note_url;
      NEW.voice_note_path := COALESCE(NEW.voice_note_path, OLD.voice_note_path);
    ELSIF OLD.voice_note_url IS NOT NULL THEN
      NEW.voice_note_url := OLD.voice_note_url;
      NEW.voice_note_path := COALESCE(NEW.voice_note_path, OLD.voice_note_path);
    END IF;

    IF OLD.acknowledged_by IS NOT NULL AND NEW.acknowledged_by IS NULL THEN
      NEW.acknowledged_by := OLD.acknowledged_by;
      NEW.acknowledged_at := COALESCE(NEW.acknowledged_at, OLD.acknowledged_at);
      NEW.acknowledgement_note := COALESCE(NEW.acknowledgement_note, OLD.acknowledgement_note);
    ELSIF NEW.acknowledged_by IS NOT NULL AND OLD.acknowledged_by IS NULL THEN
      NEW.acknowledged_by := COALESCE(NEW.acknowledged_by, auth.uid());
      NEW.acknowledged_at := COALESCE(NEW.acknowledged_at, NOW());
    END IF;
    IF NEW.status = 'resolved' AND OLD.status <> 'resolved' THEN
      NEW.resolved_by := COALESCE(NEW.resolved_by, auth.uid());
      NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_sos_alert_invariants ON public.sos_alerts;
CREATE TRIGGER trg_enforce_sos_alert_invariants
  BEFORE INSERT OR UPDATE ON public.sos_alerts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sos_alert_invariants();

-- 4. Enable Strict Row Level Security on public.sos_alerts
ALTER TABLE public.sos_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Sender, selected recipients, or Super Admin view SOS alerts" ON public.sos_alerts;
CREATE POLICY "Sender, selected recipients, or Super Admin view SOS alerts"
  ON public.sos_alerts FOR SELECT TO authenticated
  USING (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(recipient_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Verified members can trigger own SOS alerts" ON public.sos_alerts;
CREATE POLICY "Verified members can trigger own SOS alerts"
  ON public.sos_alerts FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Sender, recipients, or Super Admin update/resolve SOS alerts" ON public.sos_alerts;
CREATE POLICY "Sender, recipients, or Super Admin update/resolve SOS alerts"
  ON public.sos_alerts FOR UPDATE TO authenticated
  USING (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(recipient_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
  )
  WITH CHECK (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(recipient_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Only Super Admin deletes SOS alerts" ON public.sos_alerts;
CREATE POLICY "Only Super Admin deletes SOS alerts"
  ON public.sos_alerts FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 5. Ensure public chat-media bucket exists for SOS photo & voice evidence
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Authenticated upload chat media" ON storage.objects;
CREATE POLICY "Authenticated upload chat media"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Authenticated update own chat media" ON storage.objects;
CREATE POLICY "Authenticated update own chat media"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Public read chat media" ON storage.objects;
CREATE POLICY "Public read chat media"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'chat-media');

-- 6. Enable Realtime updates for public.sos_alerts
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.sos_alerts;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;

export const EMERGENCY_KILL_SWITCH_SETTING_KEY = 'emergency_kill_switch';
const EMERGENCY_KILL_SWITCH_CACHE_KEY = 'fdc_emergency_kill_switch_active';

export function readCachedEmergencyKillSwitch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(EMERGENCY_KILL_SWITCH_CACHE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeCachedEmergencyKillSwitch(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      EMERGENCY_KILL_SWITCH_CACHE_KEY,
      active ? 'true' : 'false'
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchEmergencyKillSwitchStatus(): Promise<{
  enabled: boolean;
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('bool_value')
      .eq('key', EMERGENCY_KILL_SWITCH_SETTING_KEY)
      .maybeSingle();

    if (error) {
      return {
        enabled: readCachedEmergencyKillSwitch(),
        tableMissing: isMissingAppSettingsTableError(error),
      };
    }

    const enabled = Boolean(
      (data as { bool_value?: boolean } | null)?.bool_value
    );
    writeCachedEmergencyKillSwitch(enabled);
    return { enabled, tableMissing: false };
  } catch {
    return {
      enabled: readCachedEmergencyKillSwitch(),
      tableMissing: false,
    };
  }
}

export async function saveEmergencyKillSwitchStatus(
  enabled: boolean,
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  writeCachedEmergencyKillSwitch(enabled);
  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: EMERGENCY_KILL_SWITCH_SETTING_KEY,
        bool_value: enabled,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing: isMissingAppSettingsTableError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to update Emergency Kill Switch.',
    };
  }
}

export const VAULT_SECRET_1_SETTING_KEY = 'vault_secret_1_hash';
export const VAULT_SECRET_2_SETTING_KEY = 'vault_secret_2_hash';
const SUPER_ADMIN_DUAL_SECRETS_CACHE_PREFIX = 'fdc_sa_dual_secrets_hash_';

export interface SuperAdminDualSecretHashes {
  secret1Hash: string | null;
  secret2Hash: string | null;
}

function isMissingTextValueColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    msg.includes('text_value')
  );
}

export function readCachedSuperAdminDualSecretHashes(
  uid?: string | null
): SuperAdminDualSecretHashes {
  if (typeof window === 'undefined' || !uid) {
    return { secret1Hash: null, secret2Hash: null };
  }
  try {
    const raw = window.localStorage.getItem(
      `${SUPER_ADMIN_DUAL_SECRETS_CACHE_PREFIX}${uid}`
    );
    if (!raw) return { secret1Hash: null, secret2Hash: null };
    const parsed = JSON.parse(raw) as Partial<SuperAdminDualSecretHashes>;
    const secret1Hash =
      typeof parsed.secret1Hash === 'string' &&
      parsed.secret1Hash.startsWith('v1$')
        ? parsed.secret1Hash
        : null;
    const secret2Hash =
      typeof parsed.secret2Hash === 'string' &&
      parsed.secret2Hash.startsWith('v1$')
        ? parsed.secret2Hash
        : null;
    return { secret1Hash, secret2Hash };
  } catch {
    return { secret1Hash: null, secret2Hash: null };
  }
}

export function writeCachedSuperAdminDualSecretHashes(
  uid: string | null | undefined,
  hashes: SuperAdminDualSecretHashes | null
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = `${SUPER_ADMIN_DUAL_SECRETS_CACHE_PREFIX}${uid}`;
    if (
      hashes &&
      hashes.secret1Hash?.startsWith('v1$') &&
      hashes.secret2Hash?.startsWith('v1$')
    ) {
      window.localStorage.setItem(key, JSON.stringify(hashes));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchSuperAdminDualSecretHashes(
  uid?: string | null
): Promise<{
  hashes: SuperAdminDualSecretHashes;
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, text_value')
      .in('key', [VAULT_SECRET_1_SETTING_KEY, VAULT_SECRET_2_SETTING_KEY]);

    if (error) {
      return {
        hashes: readCachedSuperAdminDualSecretHashes(uid),
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          isMissingTextValueColumnError(error),
      };
    }

    const rows =
      (data as Array<{ key?: string; text_value?: string | null }> | null) ||
      [];
    const row1 = rows.find((r) => r.key === VAULT_SECRET_1_SETTING_KEY);
    const row2 = rows.find((r) => r.key === VAULT_SECRET_2_SETTING_KEY);
    const secret1Hash =
      typeof row1?.text_value === 'string' && row1.text_value.startsWith('v1$')
        ? row1.text_value
        : null;
    const secret2Hash =
      typeof row2?.text_value === 'string' && row2.text_value.startsWith('v1$')
        ? row2.text_value
        : null;

    if (secret1Hash && secret2Hash) {
      const next = { secret1Hash, secret2Hash };
      writeCachedSuperAdminDualSecretHashes(uid, next);
      return { hashes: next, tableMissing: false };
    }

    const cached = readCachedSuperAdminDualSecretHashes(uid);
    return {
      hashes: {
        secret1Hash: secret1Hash || cached.secret1Hash,
        secret2Hash: secret2Hash || cached.secret2Hash,
      },
      tableMissing: false,
    };
  } catch {
    return {
      hashes: readCachedSuperAdminDualSecretHashes(uid),
      tableMissing: false,
    };
  }
}

export async function saveSuperAdminDualSecretHashes(
  hashes: { secret1Hash: string; secret2Hash: string },
  adminId?: string | null
): Promise<{
  ok: boolean;
  tableMissing: boolean;
  error?: string;
}> {
  writeCachedSuperAdminDualSecretHashes(adminId, hashes);
  const nowIso = new Date().toISOString();
  try {
    const { error } = await supabase.from('app_settings').upsert(
      [
        {
          key: VAULT_SECRET_1_SETTING_KEY,
          bool_value: true,
          text_value: hashes.secret1Hash,
          updated_by: adminId ?? null,
          updated_at: nowIso,
        },
        {
          key: VAULT_SECRET_2_SETTING_KEY,
          bool_value: true,
          text_value: hashes.secret2Hash,
          updated_by: adminId ?? null,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          isMissingTextValueColumnError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to save Dual Vault Security Passwords.',
    };
  }
}

export const SUPABASE_SECURITY_VAULT_SQL = `-- Family Deen Chat — Super Admin Security & Anti-Hacking Vault SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor

-- 0. Ensure app_settings exists for global Emergency Kill Switch & Dual Vault Secret hashes
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  bool_value BOOLEAN NOT NULL DEFAULT FALSE,
  text_value TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS text_value TEXT;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Verified users can view app settings" ON public.app_settings;
CREATE POLICY "Verified users can view app settings"
  ON public.app_settings FOR SELECT TO authenticated
  USING (
    key NOT IN (
      'super_admin_master_pin_hash',
      'vault_secret_1_hash',
      'vault_secret_2_hash',
      'super_admin_archive_master_hash'
    )
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Super admin manages app settings" ON public.app_settings;
CREATE POLICY "Super admin manages app settings"
  ON public.app_settings FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 1. Intrusion & Hacker Attempts Audit Table
CREATE TABLE IF NOT EXISTS public.security_intrusion_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'wrong_password',
      'brute_force_lockout',
      'unauthorized_admin_access',
      'blocked_user_tamper',
      'xss_injection_attempt',
      'rapid_spam_request',
      'blocked_ip_device_rejected',
      'device_clone_blocked',
      'multi_device_login',
      'super_admin_new_device',
      'super_admin_login_trap_triggered',
      'video_call_capture_attempt'
    )),
  severity TEXT NOT NULL DEFAULT 'medium'
    CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  attempted_email TEXT,
  ip_address TEXT,
  city TEXT,
  region TEXT,
  country TEXT,
  isp TEXT,
  device_id TEXT,
  device_info TEXT,
  user_agent TEXT,
  details TEXT NOT NULL,
  is_ip_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade existing event_type check constraint idempotently
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.security_intrusion_logs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%event_type%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.security_intrusion_logs DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.security_intrusion_logs
  ADD CONSTRAINT security_intrusion_logs_event_type_check
  CHECK (event_type IN (
    'wrong_password',
    'brute_force_lockout',
    'unauthorized_admin_access',
    'blocked_user_tamper',
    'xss_injection_attempt',
    'rapid_spam_request',
    'blocked_ip_device_rejected',
    'device_clone_blocked',
    'multi_device_login',
    'super_admin_new_device',
    'super_admin_login_trap_triggered',
    'video_call_capture_attempt'
  ));

CREATE INDEX IF NOT EXISTS idx_security_intrusion_logs_created_at
  ON public.security_intrusion_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_intrusion_logs_ip
  ON public.security_intrusion_logs (ip_address);

ALTER TABLE public.security_intrusion_logs ENABLE ROW LEVEL SECURITY;

-- Strict Privacy: ONLY Super Admin can read, update, or delete intrusion logs
DROP POLICY IF EXISTS "Only Super Admin reads security intrusion logs" ON public.security_intrusion_logs;
CREATE POLICY "Only Super Admin reads security intrusion logs"
  ON public.security_intrusion_logs FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "Only Super Admin updates security intrusion logs" ON public.security_intrusion_logs;
CREATE POLICY "Only Super Admin updates security intrusion logs"
  ON public.security_intrusion_logs FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Only Super Admin deletes security intrusion logs" ON public.security_intrusion_logs;
CREATE POLICY "Only Super Admin deletes security intrusion logs"
  ON public.security_intrusion_logs FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 2. Blocked IPs & Devices Table (Super Admin ONLY)
CREATE TABLE IF NOT EXISTS public.security_blocked_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('ip', 'device')),
  target_value TEXT NOT NULL,
  reason TEXT,
  blocked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (target_type, target_value)
);

ALTER TABLE public.security_blocked_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only Super Admin manages blocked targets" ON public.security_blocked_targets;
CREATE POLICY "Only Super Admin manages blocked targets"
  ON public.security_blocked_targets FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 3. Secure RPC to log intrusion events cleanly (supports failed logins before auth + active session events)
CREATE OR REPLACE FUNCTION public.log_security_intrusion_event(
  p_event_type TEXT,
  p_severity TEXT DEFAULT 'medium',
  p_attempted_email TEXT DEFAULT NULL,
  p_ip_address TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_region TEXT DEFAULT NULL,
  p_country TEXT DEFAULT NULL,
  p_isp TEXT DEFAULT NULL,
  p_device_id TEXT DEFAULT NULL,
  p_device_info TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL,
  p_details TEXT DEFAULT 'Security event captured'
)
RETURNS UUID AS $$
DECLARE
  v_id UUID;
  v_clean_event TEXT;
  v_clean_severity TEXT;
BEGIN
  v_clean_event := CASE
    WHEN p_event_type IN (
      'wrong_password',
      'brute_force_lockout',
      'unauthorized_admin_access',
      'blocked_user_tamper',
      'xss_injection_attempt',
      'rapid_spam_request',
      'blocked_ip_device_rejected',
      'device_clone_blocked',
      'multi_device_login',
      'super_admin_new_device',
      'super_admin_login_trap_triggered',
      'video_call_capture_attempt'
    ) THEN p_event_type
    ELSE 'unauthorized_admin_access'
  END;

  v_clean_severity := CASE
    WHEN p_severity IN ('low', 'medium', 'high', 'critical') THEN p_severity
    ELSE 'medium'
  END;

  INSERT INTO public.security_intrusion_logs (
    event_type,
    severity,
    actor_user_id,
    attempted_email,
    ip_address,
    city,
    region,
    country,
    isp,
    device_id,
    device_info,
    user_agent,
    details,
    is_ip_blocked
  )
  VALUES (
    v_clean_event,
    v_clean_severity,
    auth.uid(),
    NULLIF(LEFT(COALESCE(p_attempted_email, ''), 160), ''),
    NULLIF(LEFT(COALESCE(p_ip_address, ''), 80), ''),
    NULLIF(LEFT(COALESCE(p_city, ''), 120), ''),
    NULLIF(LEFT(COALESCE(p_region, ''), 120), ''),
    NULLIF(LEFT(COALESCE(p_country, ''), 120), ''),
    NULLIF(LEFT(COALESCE(p_isp, ''), 160), ''),
    NULLIF(LEFT(COALESCE(p_device_id, ''), 120), ''),
    NULLIF(LEFT(COALESCE(p_device_info, ''), 200), ''),
    NULLIF(LEFT(COALESCE(p_user_agent, ''), 360), ''),
    COALESCE(NULLIF(LEFT(COALESCE(p_details, ''), 500), ''), 'Security event detected'),
    FALSE
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.log_security_intrusion_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_security_intrusion_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 4. Secure RPC to check whether current visitor IP/device is blocked or Emergency Kill Switch is active (without exposing tables)
CREATE OR REPLACE FUNCTION public.check_visitor_security_status(
  p_ip TEXT DEFAULT NULL,
  p_device_id TEXT DEFAULT NULL
)
RETURNS TABLE(
  blocked BOOLEAN,
  kill_switch_active BOOLEAN,
  block_reason TEXT
) AS $$
DECLARE
  v_reason TEXT;
  v_kill BOOLEAN := FALSE;
BEGIN
  SELECT t.reason INTO v_reason
  FROM public.security_blocked_targets t
  WHERE (p_ip IS NOT NULL AND p_ip <> '' AND t.target_type = 'ip' AND t.target_value = p_ip)
     OR (p_device_id IS NOT NULL AND p_device_id <> '' AND t.target_type = 'device' AND t.target_value = p_device_id)
  ORDER BY t.created_at DESC
  LIMIT 1;

  SELECT COALESCE(s.bool_value, FALSE) INTO v_kill
  FROM public.app_settings s
  WHERE s.key = 'emergency_kill_switch'
  LIMIT 1;

  RETURN QUERY SELECT (v_reason IS NOT NULL OR EXISTS (
    SELECT 1 FROM public.security_blocked_targets t2
    WHERE (p_ip IS NOT NULL AND p_ip <> '' AND t2.target_type = 'ip' AND t2.target_value = p_ip)
       OR (p_device_id IS NOT NULL AND p_device_id <> '' AND t2.target_type = 'device' AND t2.target_value = p_device_id)
  )), COALESCE(v_kill, FALSE), v_reason;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.check_visitor_security_status(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_visitor_security_status(TEXT, TEXT) TO anon, authenticated;

-- 5. Enable Realtime updates for Super Admin Security Vault & App Settings
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.security_intrusion_logs;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.security_blocked_targets;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;

export const ARCHIVE_MASTER_HASH_SETTING_KEY = 'super_admin_archive_master_hash';
export const ADMIN_ARCHIVES_BUCKET = 'admin-archives';
const ARCHIVE_HASH_CACHE_PREFIX = 'fdc_super_admin_archive_hash_v1_';

export interface ArchiveMessageRow {
  id: string;
  sender_id: string;
  receiver_id: string;
  sender_name: string | null;
  receiver_name: string | null;
  content: string;
  media_url: string | null;
  media_path: string | null;
  media_expires_at: string | null;
  is_deleted: boolean;
  created_at: string;
}

function readCachedArchiveMasterHash(uid?: string | null): string | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${ARCHIVE_HASH_CACHE_PREFIX}${uid}`);
    return typeof raw === 'string' && raw.startsWith('v1$') ? raw : null;
  } catch {
    return null;
  }
}

function writeCachedArchiveMasterHash(
  uid: string | null | undefined,
  hash: string | null
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = `${ARCHIVE_HASH_CACHE_PREFIX}${uid}`;
    if (hash && hash.startsWith('v1$')) {
      window.localStorage.setItem(key, hash);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchArchiveMasterHash(
  uid?: string | null
): Promise<{ hash: string | null; tableMissing: boolean }> {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, text_value')
      .eq('key', ARCHIVE_MASTER_HASH_SETTING_KEY)
      .maybeSingle();

    if (error) {
      return {
        hash: readCachedArchiveMasterHash(uid),
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          isMissingTextValueColumnError(error),
      };
    }

    const row = data as { key?: string; text_value?: string | null } | null;
    const hash =
      typeof row?.text_value === 'string' && row.text_value.startsWith('v1$')
        ? row.text_value
        : null;

    if (hash) {
      writeCachedArchiveMasterHash(uid, hash);
      return { hash, tableMissing: false };
    }

    return {
      hash: readCachedArchiveMasterHash(uid),
      tableMissing: false,
    };
  } catch {
    return {
      hash: readCachedArchiveMasterHash(uid),
      tableMissing: false,
    };
  }
}

export async function saveArchiveMasterHash(
  hash: string,
  adminId?: string | null
): Promise<{ ok: boolean; tableMissing: boolean; error?: string }> {
  writeCachedArchiveMasterHash(adminId, hash);
  try {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: ARCHIVE_MASTER_HASH_SETTING_KEY,
        bool_value: true,
        text_value: hash,
        updated_by: adminId ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    if (error) {
      return {
        ok: false,
        tableMissing:
          isMissingAppSettingsTableError(error) ||
          isMissingTextValueColumnError(error),
        error: error.message,
      };
    }

    return { ok: true, tableMissing: false };
  } catch (err) {
    return {
      ok: false,
      tableMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to save Archive Master Password.',
    };
  }
}

export async function fetchArchiveMessagesWindow(
  sinceIso: string,
  untilIso: string
): Promise<{
  rows: ArchiveMessageRow[];
  rpcMissing: boolean;
  error?: string;
}> {
  try {
    const { data, error } = await supabase.rpc('get_archive_messages_window', {
      p_since: sinceIso,
      p_until: untilIso,
    });

    if (error) {
      const msg = (error.message || '').toLowerCase();
      const rpcMissing =
        error.code === 'PGRST202' ||
        error.code === '42883' ||
        msg.includes('could not find the function') ||
        msg.includes('does not exist');
      return {
        rows: [],
        rpcMissing,
        error: error.message,
      };
    }

    const rows = Array.isArray(data) ? (data as ArchiveMessageRow[]) : [];
    return { rows, rpcMissing: false };
  } catch (err) {
    return {
      rows: [],
      rpcMissing: false,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to fetch archive messages window.',
    };
  }
}

export const SUPABASE_ARCHIVE_VAULT_SQL = `-- Family Deen Chat — Super Admin Monthly Encrypted PDF Archive Vault SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor

-- 1. Ensure app_settings text_value column exists & exclude archive password hash from regular users
ALTER TABLE IF EXISTS public.app_settings
  ADD COLUMN IF NOT EXISTS text_value TEXT;

DROP POLICY IF EXISTS "Verified users can view app settings" ON public.app_settings;
CREATE POLICY "Verified users can view app settings"
  ON public.app_settings FOR SELECT TO authenticated
  USING (
    key NOT IN (
      'super_admin_master_pin_hash',
      'vault_secret_1_hash',
      'vault_secret_2_hash',
      'super_admin_archive_master_hash'
    )
    OR public.is_super_admin()
  );

-- 2. Private Storage Bucket for Temporary Encrypted PDF Staging (0 KB once purged)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'admin-archives',
  'admin-archives',
  FALSE,
  52428800,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = 52428800,
      allowed_mime_types = ARRAY['application/pdf'];

DROP POLICY IF EXISTS "Super admin reads admin archives" ON storage.objects;
CREATE POLICY "Super admin reads admin archives"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'admin-archives' AND public.is_super_admin());

DROP POLICY IF EXISTS "Super admin uploads admin archives" ON storage.objects;
CREATE POLICY "Super admin uploads admin archives"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'admin-archives' AND public.is_super_admin());

DROP POLICY IF EXISTS "Super admin updates admin archives" ON storage.objects;
CREATE POLICY "Super admin updates admin archives"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'admin-archives' AND public.is_super_admin())
  WITH CHECK (bucket_id = 'admin-archives' AND public.is_super_admin());

DROP POLICY IF EXISTS "Super admin deletes admin archives" ON storage.objects;
CREATE POLICY "Super admin deletes admin archives"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'admin-archives' AND public.is_super_admin());

-- 3. Super Admin-only SECURITY DEFINER RPC to compile pre-deletion 1-to-1 threads
CREATE OR REPLACE FUNCTION public.get_archive_messages_window(
  p_since TIMESTAMPTZ,
  p_until TIMESTAMPTZ
)
RETURNS TABLE(
  id UUID,
  sender_id UUID,
  receiver_id UUID,
  sender_name TEXT,
  receiver_name TEXT,
  content TEXT,
  media_url TEXT,
  media_path TEXT,
  media_expires_at TIMESTAMPTZ,
  is_deleted BOOLEAN,
  created_at TIMESTAMPTZ
) AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the Super Admin can export pre-deletion archives.';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.sender_id,
    m.receiver_id,
    sp.full_name AS sender_name,
    rp.full_name AS receiver_name,
    COALESCE(m.content, '') AS content,
    m.media_url,
    m.media_path,
    m.media_expires_at,
    COALESCE(m.is_deleted, FALSE) AS is_deleted,
    m.created_at
  FROM public.messages m
  LEFT JOIN public.profiles sp ON sp.id = m.sender_id
  LEFT JOIN public.profiles rp ON rp.id = m.receiver_id
  WHERE m.created_at >= p_since
    AND m.created_at <= p_until
  ORDER BY m.created_at ASC, m.id ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_archive_messages_window(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_archive_messages_window(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
`;

export const SUPABASE_SAFE_CHECKIN_SQL = `-- Family Deen Chat — "Fi Amanillah" Hardware-Locked Safe Check-In & 2-Minute Live Journey SQL
-- Paste & Run in Supabase Dashboard -> SQL Editor (100% isolated from sos_alerts)

-- 1. Create public.safe_checkins table
CREATE TABLE IF NOT EXISTS public.safe_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  guardian_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'moved_alert', 'stopped', 'expired')),
  label TEXT,
  duration_minutes INTEGER,
  expires_at TIMESTAMPTZ NOT NULL,
  safe_radius_m INTEGER NOT NULL DEFAULT 150,
  anchor_lat DOUBLE PRECISION NOT NULL,
  anchor_lng DOUBLE PRECISION NOT NULL,
  anchor_accuracy_m INTEGER,
  anchor_battery_level INTEGER,
  anchor_captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_lat DOUBLE PRECISION NOT NULL,
  current_lng DOUBLE PRECISION NOT NULL,
  current_accuracy_m INTEGER,
  current_battery_level INTEGER,
  distance_from_anchor_m INTEGER NOT NULL DEFAULT 0,
  last_ping_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  movement_alert_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  movement_alert_at TIMESTAMPTZ,
  movement_alert_distance_m INTEGER,
  breadcrumbs JSONB NOT NULL DEFAULT '[]'::jsonb,
  safety_prompt_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  safety_prompt_at TIMESTAMPTZ,
  safety_prompt_message TEXT,
  safety_confirmed_at TIMESTAMPTZ,
  stopped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_safe_checkins_sender_id
  ON public.safe_checkins (sender_id);

CREATE INDEX IF NOT EXISTS idx_safe_checkins_status
  ON public.safe_checkins (status);

CREATE INDEX IF NOT EXISTS idx_safe_checkins_expires_at
  ON public.safe_checkins (expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_safe_checkins_created_at
  ON public.safe_checkins (created_at DESC);

-- 2. Hardware-Locked Anchor Immutability, Server-Side Haversine & 72h Auto-Purge Trigger
CREATE OR REPLACE FUNCTION public.enforce_safe_checkin_invariants()
RETURNS TRIGGER AS $$
DECLARE
  v_dlat DOUBLE PRECISION;
  v_dlng DOUBLE PRECISION;
  v_a DOUBLE PRECISION;
  v_dist_m INTEGER;
  v_crumbs_count INTEGER;
BEGIN
  -- Auto-purge stale records (past expires_at + 2h grace, or >72h max) opportunistically
  IF TG_OP = 'INSERT' THEN
    DELETE FROM public.safe_checkins
    WHERE created_at < NOW() - INTERVAL '72 hours'
       OR expires_at < NOW() - INTERVAL '2 hours';
  END IF;

  -- Clean guardian_ids (at least 1 non-sender verified guardian required)
  NEW.guardian_ids := ARRAY(
    SELECT DISTINCT elem
    FROM UNNEST(COALESCE(NEW.guardian_ids, '{}'::uuid[])) AS elem
    WHERE elem IS NOT NULL AND elem <> NEW.sender_id
  );

  IF COALESCE(ARRAY_LENGTH(NEW.guardian_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Select at least 1 Parent or Trusted Guardian to start Safe Check-In.';
  END IF;

  -- Validate coordinates & clamp safe radius
  IF NEW.anchor_lat < -90 OR NEW.anchor_lat > 90 OR NEW.anchor_lng < -180 OR NEW.anchor_lng > 180 THEN
    RAISE EXCEPTION 'Invalid hardware GPS anchor coordinates.';
  END IF;
  IF NEW.current_lat < -90 OR NEW.current_lat > 90 OR NEW.current_lng < -180 OR NEW.current_lng > 180 THEN
    RAISE EXCEPTION 'Invalid live GPS ping coordinates.';
  END IF;

  NEW.safe_radius_m := GREATEST(50, LEAST(1000, COALESCE(NEW.safe_radius_m, 150)));
  NEW.label := NULLIF(LEFT(BTRIM(COALESCE(NEW.label, '')), 120), '');
  NEW.safety_prompt_message := NULLIF(LEFT(BTRIM(COALESCE(NEW.safety_prompt_message, '')), 200), '');

  IF TG_OP = 'UPDATE' THEN
    -- Strictly non-editable hardware-locked anchor & sender
    IF OLD.sender_id IS DISTINCT FROM NEW.sender_id THEN
      RAISE EXCEPTION 'Cannot change Safe Check-In sender.';
    END IF;
    IF OLD.anchor_lat IS DISTINCT FROM NEW.anchor_lat
       OR OLD.anchor_lng IS DISTINCT FROM NEW.anchor_lng
       OR OLD.anchor_accuracy_m IS DISTINCT FROM NEW.anchor_accuracy_m
       OR OLD.anchor_captured_at IS DISTINCT FROM NEW.anchor_captured_at THEN
      RAISE EXCEPTION 'Safe Check-In anchor coordinates are hardware-locked and cannot be edited.';
    END IF;
  END IF;

  -- Server-side Haversine distance in meters between locked anchor and current ping
  v_dlat := RADIANS(NEW.current_lat - NEW.anchor_lat);
  v_dlng := RADIANS(NEW.current_lng - NEW.anchor_lng);
  v_a := POWER(SIN(v_dlat / 2.0), 2)
       + COS(RADIANS(NEW.anchor_lat))
       * COS(RADIANS(NEW.current_lat))
       * POWER(SIN(v_dlng / 2.0), 2);
  v_dist_m := ROUND(6371000.0 * 2.0 * ATAN2(SQRT(v_a), SQRT(GREATEST(0.0, 1.0 - v_a))))::INTEGER;
  NEW.distance_from_anchor_m := GREATEST(0, v_dist_m);

  -- Trigger movement alert automatically when leaving safe radius
  IF NEW.status IN ('active', 'moved_alert') AND NEW.distance_from_anchor_m > NEW.safe_radius_m THEN
    NEW.movement_alert_triggered := TRUE;
    NEW.status := 'moved_alert';
    IF NEW.movement_alert_at IS NULL THEN
      NEW.movement_alert_at := NOW();
    END IF;
    IF NEW.movement_alert_distance_m IS NULL THEN
      NEW.movement_alert_distance_m := NEW.distance_from_anchor_m;
    END IF;
  END IF;

  IF NEW.status = 'stopped' AND NEW.stopped_at IS NULL THEN
    NEW.stopped_at := NOW();
  END IF;

  -- Cap breadcrumbs array to latest 60 points (~4 KB max)
  IF jsonb_typeof(NEW.breadcrumbs) = 'array' THEN
    v_crumbs_count := jsonb_array_length(NEW.breadcrumbs);
    IF v_crumbs_count > 60 THEN
      NEW.breadcrumbs := (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (
          SELECT elem
          FROM jsonb_array_elements(NEW.breadcrumbs) WITH ORDINALITY AS t(elem, ord)
          WHERE ord > (v_crumbs_count - 60)
          ORDER BY ord ASC
        ) sub
      );
    END IF;
  ELSE
    NEW.breadcrumbs := '[]'::jsonb;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_safe_checkin_invariants ON public.safe_checkins;
CREATE TRIGGER trg_enforce_safe_checkin_invariants
  BEFORE INSERT OR UPDATE ON public.safe_checkins
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_safe_checkin_invariants();

-- 3. Strict Row Level Security (Sender, Selected Guardians, or Super Admin ONLY)
ALTER TABLE public.safe_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Sender, selected guardians, or Super Admin view safe checkins" ON public.safe_checkins;
CREATE POLICY "Sender, selected guardians, or Super Admin view safe checkins"
  ON public.safe_checkins FOR SELECT TO authenticated
  USING (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(guardian_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
    AND (expires_at > NOW() OR created_at > NOW() - INTERVAL '72 hours')
  );

DROP POLICY IF EXISTS "Verified members start own safe checkins" ON public.safe_checkins;
CREATE POLICY "Verified members start own safe checkins"
  ON public.safe_checkins FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Sender, guardians, or Super Admin update safe checkins" ON public.safe_checkins;
CREATE POLICY "Sender, guardians, or Super Admin update safe checkins"
  ON public.safe_checkins FOR UPDATE TO authenticated
  USING (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(guardian_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
  )
  WITH CHECK (
    (
      auth.uid() = sender_id
      OR auth.uid() = ANY(guardian_ids)
      OR public.is_super_admin()
    )
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Sender or Super Admin deletes safe checkins" ON public.safe_checkins;
CREATE POLICY "Sender or Super Admin deletes safe checkins"
  ON public.safe_checkins FOR DELETE TO authenticated
  USING (auth.uid() = sender_id OR public.is_super_admin());

-- 4. Dynamic Expiry & 72-Hour Max Auto-Purge RPC (~0 KB residual DB storage)
CREATE OR REPLACE FUNCTION public.cleanup_expired_safe_checkins()
RETURNS INTEGER AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.safe_checkins
  WHERE created_at < NOW() - INTERVAL '72 hours'
     OR expires_at < NOW()
     OR (status IN ('stopped', 'expired') AND updated_at < NOW() - INTERVAL '6 hours');
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cleanup_expired_safe_checkins() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_safe_checkins() TO authenticated;

-- 5. Enable Realtime updates for public.safe_checkins
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.safe_checkins;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 6. Live Camera-Only Selfie Proof Columns & Private Storage Bucket (~0 KB after 24h auto-purge)
ALTER TABLE public.safe_checkins
  ADD COLUMN IF NOT EXISTS selfie_url TEXT,
  ADD COLUMN IF NOT EXISTS selfie_path TEXT,
  ADD COLUMN IF NOT EXISTS selfie_captured_at TIMESTAMPTZ;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'safe-checkin-selfies',
  'safe-checkin-selfies',
  FALSE,
  524288,
  ARRAY['image/webp', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = 524288,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

DROP POLICY IF EXISTS "Verified members upload own safe checkin selfies" ON storage.objects;
CREATE POLICY "Verified members upload own safe checkin selfies"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'safe-checkin-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (public.is_verified_family_member() OR public.is_super_admin())
  );

DROP POLICY IF EXISTS "Sender, selected guardians, or Super Admin read safe checkin selfies" ON storage.objects;
CREATE POLICY "Sender, selected guardians, or Super Admin read safe checkin selfies"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'safe-checkin-selfies'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.safe_checkins sc
        WHERE sc.selfie_path = name
          AND (auth.uid() = sc.sender_id OR auth.uid() = ANY(sc.guardian_ids))
      )
    )
  );

DROP POLICY IF EXISTS "Sender or Super Admin deletes safe checkin selfies" ON storage.objects;
CREATE POLICY "Sender or Super Admin deletes safe checkin selfies"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'safe-checkin-selfies'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

-- 7. Durable WhatsApp-Style Voice/Video Call Signaling Table (1.5s Polling + Realtime Fallback)
CREATE TABLE IF NOT EXISTS public.calls (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  caller_name TEXT,
  caller_avatar TEXT,
  call_type TEXT NOT NULL DEFAULT 'video' CHECK (call_type IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'accepted', 'connected', 'rejected', 'ended', 'missed', 'cancelled')),
  offer_sdp JSONB,
  answer_sdp JSONB,
  caller_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  receiver_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_receiver_status_created
  ON public.calls (receiver_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_caller_status_created
  ON public.calls (caller_id, status, created_at DESC);

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants read own calls" ON public.calls;
CREATE POLICY "Participants read own calls"
  ON public.calls FOR SELECT TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Caller creates own call row" ON public.calls;
CREATE POLICY "Caller creates own call row"
  ON public.calls FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = caller_id);

DROP POLICY IF EXISTS "Participants update own call signaling" ON public.calls;
CREATE POLICY "Participants update own call signaling"
  ON public.calls FOR UPDATE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = caller_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Participants delete own old call rows" ON public.calls;
CREATE POLICY "Participants delete own old call rows"
  ON public.calls FOR DELETE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.calls;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;

export const SUPABASE_CALLS_SQL = `-- Run once in Supabase SQL Editor for durable DB-backed WebRTC call signaling (1.5s poll + Realtime)
CREATE TABLE IF NOT EXISTS public.calls (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  caller_name TEXT,
  caller_avatar TEXT,
  call_type TEXT NOT NULL DEFAULT 'video' CHECK (call_type IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'accepted', 'connected', 'rejected', 'ended', 'missed', 'cancelled')),
  offer_sdp JSONB,
  answer_sdp JSONB,
  caller_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  receiver_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_receiver_status_created
  ON public.calls (receiver_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_caller_status_created
  ON public.calls (caller_id, status, created_at DESC);

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants read own calls" ON public.calls;
CREATE POLICY "Participants read own calls"
  ON public.calls FOR SELECT TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Caller creates own call row" ON public.calls;
CREATE POLICY "Caller creates own call row"
  ON public.calls FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = caller_id);

DROP POLICY IF EXISTS "Participants update own call signaling" ON public.calls;
CREATE POLICY "Participants update own call signaling"
  ON public.calls FOR UPDATE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = caller_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Participants delete own old call rows" ON public.calls;
CREATE POLICY "Participants delete own old call rows"
  ON public.calls FOR DELETE TO authenticated
  USING (auth.uid() = caller_id OR auth.uid() = receiver_id);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.calls;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
`;






