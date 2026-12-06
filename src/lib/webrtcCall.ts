import { FamilyProfile } from './supabase';
import {
  startIncomingRingtone,
  startOutgoingRingbackTone,
} from './callRingtoneService';

export type CallKind = 'video' | 'voice';

export type CallPhase =
  | 'outgoing_ringing'
  | 'incoming_ringing'
  | 'connecting'
  | 'connected';

export interface ActiveCallSession {
  callId: string;
  roomId: string;
  peer: FamilyProfile;
  callType: CallKind;
  direction: 'outgoing' | 'incoming';
  phase: CallPhase;
}

export interface WaitingCallSession {
  callId: string;
  roomId: string;
  peer: FamilyProfile;
  callType: CallKind;
  receivedAt: number;
}

export interface IncomingCallInvitePayload {
  callId: string;
  roomId: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string | null;
  callerRelation?: string | null;
  callerCustomTitle?: string | null;
  callType: CallKind;
  sentAt: number;
}

export const CALL_RING_TIMEOUT_MS = 45_000;
export const CALL_INCOMING_AUTO_DISMISS_MS = CALL_RING_TIMEOUT_MS + 2_000;
export const CALL_INITIAL_ICE_TIMEOUT_MS = 32_000;
export const CALL_RECEIVER_READY_RETRY_MS = 1_200;
export const CALL_OFFER_RETRY_MS = 1_500;
export const CALL_ANSWER_RETRY_MS = 1_400;
export const CALL_SIGNAL_POLL_INTERVAL_MS = 1_500;
export const CALL_RING_BROADCAST_INTERVAL_MS = 1_500;
export const CALL_HEARTBEAT_INTERVAL_MS = 3_000;
export const CALL_RECONNECT_MAX_MS = 25_000;
export const CALL_CONTROLS_AUTOHIDE_MS = 8_000;

export const CALL_INBOX_SIGNAL_EVENT = 'fdc-call-inbox-signal';

export type CallsTableStatus =
  | 'ringing'
  | 'accepted'
  | 'connected'
  | 'rejected'
  | 'ended'
  | 'missed'
  | 'cancelled';

export interface CallsSignalingRow {
  id: string;
  call_id?: string | null;
  room_id?: string | null;
  caller_id?: string | null;
  sender_id?: string | null;
  receiver_id?: string | null;
  caller_name?: string | null;
  caller_avatar?: string | null;
  call_type?: string | null;
  type?: string | null;
  status?: string | null;
  offer_sdp?: RTCSessionDescriptionInit | null;
  answer_sdp?: RTCSessionDescriptionInit | null;
  caller_ice_candidates?: RTCIceCandidateInit[] | null;
  receiver_ice_candidates?: RTCIceCandidateInit[] | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// Shared auto-detection flags so App.tsx and CallOverlayModal.tsx never spam 404s when `public.calls` isn't installed yet
let sharedCallsTableMissing = false;
let sharedCallsSignalingColsMissing = false;

export function isCallsTableMissing(): boolean {
  return sharedCallsTableMissing;
}

export function markCallsTableMissing(): void {
  sharedCallsTableMissing = true;
}

export function isCallsSignalingColsMissing(): boolean {
  return sharedCallsTableMissing || sharedCallsSignalingColsMissing;
}

export function markCallsSignalingColsMissing(): void {
  sharedCallsSignalingColsMissing = true;
}

export function classifyCallsTableError(
  err: { code?: string | null; message?: string | null } | null | undefined
): 'table_missing' | 'column_or_rls' | 'other' | null {
  if (!err) return null;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  ) {
    sharedCallsTableMissing = true;
    return 'table_missing';
  }
  if (
    code === '42703' ||
    code === 'PGRST204' ||
    code === '22P02' ||
    code === '42501' ||
    msg.includes('column')
  ) {
    return 'column_or_rls';
  }
  return 'other';
}

export interface BroadcastCapableChannel {
  state?: string;
  send: (args: {
    type: 'broadcast';
    event: string;
    payload: Record<string, unknown>;
  }) => Promise<unknown>;
  httpSend?: (
    event: string,
    payload: Record<string, unknown>,
    opts?: { timeout?: number }
  ) => Promise<unknown>;
}

/**
 * Sends a Supabase Realtime broadcast reliably over WebSocket when subscribed,
 * and falls back explicitly to Supabase Realtime REST `httpSend()` when the socket
 * is still joining, closed, or timed out (prevents dropped invites/accept/offer/answer on 4G/5G).
 */
export async function sendRealtimeBroadcastReliable(
  channel: BroadcastCapableChannel | null | undefined,
  event: string,
  payload: Record<string, unknown>,
  options?: { preferHttpAlso?: boolean; isSubscribed?: boolean }
): Promise<boolean> {
  if (!channel) return false;
  const chState = channel.state;
  const wsReady =
    options?.isSubscribed === true || chState === 'joined';

  let wsOk = false;
  if (wsReady) {
    try {
      const res = await channel.send({
        type: 'broadcast',
        event,
        payload,
      });
      wsOk = res === 'ok';
    } catch {
      wsOk = false;
    }
  }

  if ((!wsOk || options?.preferHttpAlso) && typeof channel.httpSend === 'function') {
    try {
      await channel.httpSend(event, payload, { timeout: 6000 });
      return true;
    } catch {
      // Fallback below if httpSend returns 404 on older Realtime servers
    }
  }

  if (!wsOk && !wsReady) {
    try {
      const res = await channel.send({
        type: 'broadcast',
        event,
        payload,
      });
      return res === 'ok';
    } catch {
      return false;
    }
  }

  return wsOk;
}

export function buildIceCandidateKey(cand: RTCIceCandidateInit): string {
  return `${cand.candidate || ''}|${cand.sdpMid || ''}|${cand.sdpMLineIndex ?? ''}`;
}

export const CALL_STALE_SIGNAL_WINDOW_MS = 60_000;

export function buildSdpSignature(
  sdp: RTCSessionDescriptionInit | null | undefined
): string {
  if (!sdp?.sdp) return '';
  return `${sdp.type || ''}:${sdp.sdp}`;
}

export function createCallSignalId(
  callId: string,
  kind: 'offer' | 'answer' | 'reneg-offer' | 'reneg-answer',
  seq: number,
  now = Date.now()
): string {
  return `${callId}:${kind}:${seq}:${now}`;
}

export function shouldIgnoreIncomingCallSignal(params: {
  payloadCallId?: string | null;
  activeCallId: string;
  senderId?: string | null;
  currentUserId?: string | null;
  sentAt?: unknown;
  sessionStartedAt: number;
  staleWindowMs?: number;
}): boolean {
  if (!params.payloadCallId || params.payloadCallId !== params.activeCallId) {
    return true;
  }
  if (
    params.senderId &&
    params.currentUserId &&
    params.senderId === params.currentUserId
  ) {
    return true;
  }
  if (
    typeof params.sentAt === 'number' &&
    Number.isFinite(params.sentAt) &&
    params.sentAt > 0
  ) {
    const windowMs = params.staleWindowMs ?? CALL_STALE_SIGNAL_WINDOW_MS;
    if (params.sentAt < params.sessionStartedAt - windowMs) {
      return true;
    }
  }
  return false;
}

export type IncomingOfferDecision =
  | 'ignore'
  | 'resend_cached_answer'
  | 'apply'
  | 'rollback_and_apply';

/**
 * Pure Perfect Negotiation + deduplication decision for initial / ICE-restart `offer` signals.
 * In our signaling topology the caller (`outgoing`) owns initial & ICE-restart offers and NEVER
 * applies an `offer` via `setRemoteDescription` (prevents self-echo / duplicate `offer` causing
 * `ERROR_CONTENT: Failed to set SSL role for the transport` while in `have-local-offer`).
 */
export function decideInitialOfferAction(params: {
  direction: 'outgoing' | 'incoming';
  signalingState: RTCSignalingState;
  isIceRestart: boolean;
  offerId?: string | null;
  sdpSignature: string;
  seenOfferIds: ReadonlySet<string>;
  lastAppliedOfferSdpStr: string;
  hasCachedAnswer: boolean;
  hasLocalDescription: boolean;
  hasRemoteDescription: boolean;
  applyingOffer: boolean;
  makingOffer: boolean;
}): IncomingOfferDecision {
  if (params.direction === 'outgoing') {
    return 'ignore';
  }
  if (params.signalingState === 'closed' || !params.sdpSignature) {
    return 'ignore';
  }
  const seenById = Boolean(
    params.offerId && params.seenOfferIds.has(params.offerId)
  );
  const seenBySdp = Boolean(
    params.lastAppliedOfferSdpStr &&
      params.lastAppliedOfferSdpStr === params.sdpSignature
  );
  if (seenById || seenBySdp) {
    return params.hasCachedAnswer ? 'resend_cached_answer' : 'ignore';
  }
  if (
    !params.isIceRestart &&
    params.hasRemoteDescription &&
    params.hasLocalDescription &&
    params.signalingState === 'stable'
  ) {
    return params.hasCachedAnswer ? 'resend_cached_answer' : 'ignore';
  }
  if (params.applyingOffer) {
    return 'ignore';
  }
  const isPolitePeer = params.direction === 'incoming';
  const offerCollision =
    params.makingOffer || params.signalingState !== 'stable';
  if (offerCollision) {
    return isPolitePeer ? 'rollback_and_apply' : 'ignore';
  }
  return 'apply';
}

export type RenegotiateOfferDecision =
  | 'ignore'
  | 'apply'
  | 'rollback_and_apply';

/**
 * Pure Perfect Negotiation + deduplication decision for mid-call `renegotiate-offer` signals
 * (e.g., screen-share or camera/track upgrades). Receiver (`incoming`) is polite and rolls back;
 * caller (`outgoing`) is impolite and ignores colliding offers without terminating the call.
 */
export function decideRenegotiateOfferAction(params: {
  direction: 'outgoing' | 'incoming';
  signalingState: RTCSignalingState;
  offerId?: string | null;
  sdpSignature: string;
  seenOfferIds: ReadonlySet<string>;
  lastAppliedOfferSdpStr: string;
  applyingOffer: boolean;
  makingOffer: boolean;
}): RenegotiateOfferDecision {
  if (params.signalingState === 'closed' || !params.sdpSignature) {
    return 'ignore';
  }
  if (params.offerId && params.seenOfferIds.has(params.offerId)) {
    return 'ignore';
  }
  if (
    params.lastAppliedOfferSdpStr &&
    params.lastAppliedOfferSdpStr === params.sdpSignature
  ) {
    return 'ignore';
  }
  if (params.applyingOffer) {
    return 'ignore';
  }
  const isPolitePeer = params.direction === 'incoming';
  const offerCollision =
    params.makingOffer || params.signalingState !== 'stable';
  if (offerCollision) {
    return isPolitePeer ? 'rollback_and_apply' : 'ignore';
  }
  return 'apply';
}

export function decideIncomingAnswerAction(params: {
  signalingState: RTCSignalingState;
  answerId?: string | null;
  forOfferId?: string | null;
  activeOfferId?: string | null;
  sdpSignature: string;
  seenAnswerIds: ReadonlySet<string>;
}): 'apply' | 'ignore' {
  if (params.signalingState !== 'have-local-offer' || !params.sdpSignature) {
    return 'ignore';
  }
  if (params.answerId && params.seenAnswerIds.has(params.answerId)) {
    return 'ignore';
  }
  if (params.seenAnswerIds.has(params.sdpSignature)) {
    return 'ignore';
  }
  if (
    params.forOfferId &&
    params.activeOfferId &&
    params.forOfferId !== params.activeOfferId
  ) {
    return 'ignore';
  }
  return 'apply';
}

export function isBenignSdpNegotiationRaceError(err: unknown): boolean {
  if (!err) return false;
  const name =
    typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'InvalidStateError' || name === 'InvalidModificationError') {
    return true;
  }
  return /failed to set ssl role|error_content|called in wrong state|cannot set remote (?:offer|answer) in state|order of m-lines|dtls role/i.test(
    msg
  );
}

export const AUDIO_CALL_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function buildDefaultIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  const env = (
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: Record<string, string | undefined> }).env
      : undefined
  ) ?? {};

  const customTurnUrl = (env.VITE_TURN_URL || '').trim();
  const customTurnUsername = (env.VITE_TURN_USERNAME || '').trim();
  const customTurnCredential = (env.VITE_TURN_CREDENTIAL || '').trim();

  if (customTurnUrl) {
    const urls = customTurnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls: urls.length === 1 ? urls[0] : urls,
        ...(customTurnUsername ? { username: customTurnUsername } : {}),
        ...(customTurnCredential ? { credential: customTurnCredential } : {}),
      });
    }
  }

  servers.push(
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turns:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    }
  );

  return servers;
}

export const FREE_STUN_ICE_SERVERS: RTCIceServer[] = buildDefaultIceServers();

export const WEBRTC_ICE_SERVERS = FREE_STUN_ICE_SERVERS;

export function formatCallDurationTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCompletedCallBubble(
  callType: CallKind,
  durationSeconds: number
): string {
  const icon = callType === 'video' ? '📹' : '📞';
  const label = callType === 'video' ? 'Video call' : 'Voice call';
  return `${icon} ${label} · ${formatCallDurationTimer(durationSeconds)}`;
}

export function formatMissedCallBubble(callType: CallKind): string {
  return callType === 'video' ? '📵 Missed video call' : '📵 Missed voice call';
}

export function formatDeclinedCallBubble(callType: CallKind): string {
  return callType === 'video'
    ? '📵 Declined video call'
    : '📵 Declined voice call';
}

export interface ParsedCallHistory {
  isCallLog: boolean;
  callType: CallKind;
  outcome: 'completed' | 'missed' | 'declined';
  label: string;
}

export function parseCallHistoryContent(
  content: string | null | undefined
): ParsedCallHistory | null {
  if (!content) return null;
  const trimmed = content.trim();

  if (trimmed.startsWith('📹 Video call · ')) {
    return {
      isCallLog: true,
      callType: 'video',
      outcome: 'completed',
      label: trimmed.replace(/^📹\s*/, ''),
    };
  }
  if (trimmed.startsWith('📞 Voice call · ')) {
    return {
      isCallLog: true,
      callType: 'voice',
      outcome: 'completed',
      label: trimmed.replace(/^📞\s*/, ''),
    };
  }
  if (trimmed === '📵 Missed video call') {
    return {
      isCallLog: true,
      callType: 'video',
      outcome: 'missed',
      label: 'Missed video call',
    };
  }
  if (trimmed === '📵 Missed voice call') {
    return {
      isCallLog: true,
      callType: 'voice',
      outcome: 'missed',
      label: 'Missed voice call',
    };
  }
  if (trimmed === '📵 Declined video call') {
    return {
      isCallLog: true,
      callType: 'video',
      outcome: 'declined',
      label: 'Declined video call',
    };
  }
  if (trimmed === '📵 Declined voice call') {
    return {
      isCallLog: true,
      callType: 'voice',
      outcome: 'declined',
      label: 'Declined voice call',
    };
  }

  return null;
}

export function mapMediaPermissionError(
  err: unknown,
  callType: CallKind
): string {
  const target = callType === 'video' ? 'camera and microphone' : 'microphone';
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return `Permission denied: Please allow ${target} access in browser settings to make a call.`;
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return `No ${target} was detected on this device.`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return `Your ${target} is currently in use by another app.`;
    }
  }
  return err instanceof Error && err.message
    ? err.message
    : `Unable to access ${target} for calling.`;
}

export type VideoQualityMode = 'reality_hd' | 'data_saver';
export type VideoSenderMode = 'camera' | 'screen';

export function buildCameraTrackConstraints(
  facingMode: 'user' | 'environment',
  qualityMode: VideoQualityMode = 'reality_hd'
): MediaTrackConstraints {
  if (qualityMode === 'data_saver') {
    return {
      facingMode: { ideal: facingMode },
      width: { ideal: 640, max: 854 },
      height: { ideal: 480, max: 480 },
      frameRate: { ideal: 24, max: 24 },
    };
  }
  return {
    facingMode: { ideal: facingMode },
    width: { ideal: 1280, max: 1920 },
    height: { ideal: 720, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
  };
}

export function applyNativeVideoTrackHint(
  track: MediaStreamTrack | null | undefined,
  mode: VideoSenderMode
): void {
  if (!track || track.kind !== 'video') return;
  try {
    if ('contentHint' in track) {
      track.contentHint = mode === 'screen' ? 'detail' : 'motion';
    }
  } catch {
    // ignore read-only or unsupported contentHint implementations
  }
}

export async function applyAdaptiveVideoSenderParameters(
  pc: RTCPeerConnection | null | undefined,
  mode: VideoSenderMode,
  qualityMode: VideoQualityMode = 'reality_hd'
): Promise<void> {
  if (!pc || pc.signalingState === 'closed') return;

  const targetMaxBitrate =
    mode === 'screen'
      ? 2_500_000
      : qualityMode === 'data_saver'
        ? 650_000
        : 1_800_000;
  const targetDegradation: RTCDegradationPreference =
    mode === 'screen' ? 'maintain-resolution' : 'maintain-framerate';

  const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
  const videoSenders = pc.getSenders().filter(
    (s) =>
      s.track?.kind === 'video' ||
      (!s.track &&
        transceivers.some(
          (tr) => tr.sender === s && tr.receiver.track?.kind === 'video'
        ))
  );

  for (const sender of videoSenders) {
    if (typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
      continue;
    }
    try {
      const params = sender.getParameters();
      const encodings =
        Array.isArray(params.encodings) && params.encodings.length > 0
          ? params.encodings.map((enc, idx) =>
              idx === 0 ? { ...enc, maxBitrate: targetMaxBitrate } : enc
            )
          : [{ maxBitrate: targetMaxBitrate }];

      try {
        await sender.setParameters({
          ...params,
          encodings,
          degradationPreference: targetDegradation,
        });
      } catch {
        // Retry without degradationPreference for browsers (e.g. Safari) that only accept encodings
        await sender.setParameters({
          ...params,
          encodings,
        });
      }
    } catch {
      // Ignore transient negotiation or browser parameter rejections
    }
  }
}

function getMediaErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: string }).name || '');
  }
  return '';
}

function isHardwareBusyError(err: unknown): boolean {
  const name = getMediaErrorName(err);
  return name === 'NotReadableError' || name === 'TrackStartError';
}

export async function acquireCallMediaStream(
  callType: CallKind,
  facingMode: 'user' | 'environment' = 'user',
  qualityMode: VideoQualityMode = 'reality_hd'
): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    throw new Error(
      'Audio/video calling requires a modern browser over HTTPS.'
    );
  }

  const audioConstraints: MediaTrackConstraints = AUDIO_CALL_CONSTRAINTS;

  if (callType === 'voice') {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });
    } catch (err) {
      if (isHardwareBusyError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
          });
        } catch (retryErr) {
          throw new Error(mapMediaPermissionError(retryErr, 'voice'));
        }
      }
      throw new Error(mapMediaPermissionError(err, 'voice'));
    }
  }

  const fallbackTiers: Array<MediaTrackConstraints | boolean> =
    qualityMode === 'data_saver'
      ? [
          buildCameraTrackConstraints(facingMode, 'data_saver'),
          {
            facingMode: { ideal: facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
          },
          { facingMode: { ideal: facingMode } },
          true,
        ]
      : [
          buildCameraTrackConstraints(facingMode, 'reality_hd'),
          {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          {
            facingMode: { ideal: facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
          },
          { facingMode: { ideal: facingMode } },
          true,
        ];

  let lastErr: unknown = null;
  let hardwareBusyRetried = false;
  for (let i = 0; i < fallbackTiers.length; i += 1) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: fallbackTiers[i],
      });
      stream.getVideoTracks().forEach((track) => {
        applyNativeVideoTrackHint(track, 'camera');
      });
      return stream;
    } catch (err) {
      lastErr = err;
      if (isHardwareBusyError(err) && !hardwareBusyRetried) {
        hardwareBusyRetried = true;
        await new Promise((resolve) => setTimeout(resolve, 450));
        i -= 1;
        continue;
      }
      const name = getMediaErrorName(err);
      const isConstraintError =
        name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError';
      if (!isConstraintError || i === fallbackTiers.length - 1) {
        throw new Error(mapMediaPermissionError(err, 'video'));
      }
    }
  }

  throw new Error(mapMediaPermissionError(lastErr, 'video'));
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore individual track stop errors
    }
  }
}

export interface AcquiredCameraTrackResult {
  track: MediaStreamTrack | null;
  facingMode: 'user' | 'environment';
  fellBackToFront: boolean;
}

async function tryGetSingleVideoTrack(
  videoConstraint: boolean | MediaTrackConstraints
): Promise<MediaStreamTrack | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return null;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraint,
      audio: false,
    });
    const track = stream.getVideoTracks()[0] || null;
    if (!track) {
      stopMediaStream(stream);
      return null;
    }
    applyNativeVideoTrackHint(track, 'camera');
    return track;
  } catch {
    return null;
  }
}

export async function acquireCameraTrackForFacingMode(
  targetFacing: 'user' | 'environment',
  previousDeviceId?: string,
  qualityMode: VideoQualityMode = 'reality_hd'
): Promise<AcquiredCameraTrackResult> {
  const isDataSaver = qualityMode === 'data_saver';

  // 1) Soft facingMode with ideal HD/SD resolution & frameRate (no strict `exact` lock)
  let track = await tryGetSingleVideoTrack(
    isDataSaver
      ? {
          facingMode: targetFacing,
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24 },
        }
      : {
          facingMode: targetFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        }
  );

  // 2) Graceful SD fallback before dropping resolution constraints
  if (!track && !isDataSaver) {
    track = await tryGetSingleVideoTrack({
      facingMode: targetFacing,
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 24 },
    });
  }

  // 3) Bare soft facingMode fallback for stricter mobile HALs (e.g. Android/Vivo)
  if (!track) {
    track = await tryGetSingleVideoTrack({
      facingMode: targetFacing,
    });
  }

  // 4) enumerateDevices() deviceId fallback when facingMode constraint fails (preserving HD/SD constraints)
  if (
    !track &&
    typeof navigator !== 'undefined' &&
    navigator.mediaDevices?.enumerateDevices
  ) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      const regex =
        targetFacing === 'environment'
          ? /back|rear|environment|world/i
          : /front|user|selfie|face/i;

      const labelMatch = videoInputs.find(
        (d) => d.deviceId && d.deviceId !== previousDeviceId && regex.test(d.label || '')
      );
      const alternateDevice = videoInputs.find(
        (d) => d.deviceId && d.deviceId !== previousDeviceId
      );
      const chosen = labelMatch || alternateDevice;
      if (chosen?.deviceId) {
        track = await tryGetSingleVideoTrack(
          isDataSaver
            ? {
                deviceId: { ideal: chosen.deviceId },
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 24 },
              }
            : {
                deviceId: { ideal: chosen.deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 },
              }
        );
        if (!track) {
          track = await tryGetSingleVideoTrack({
            deviceId: { ideal: chosen.deviceId },
          });
        }
      }
    } catch {
      // ignore enumeration errors
    }
  }

  if (track) {
    applyNativeVideoTrackHint(track, 'camera');
    return {
      track,
      facingMode: targetFacing,
      fellBackToFront: false,
    };
  }

  // 5) If switching to rear failed, automatically re-acquire front camera so video never freezes
  if (targetFacing === 'environment') {
    let frontTrack = await tryGetSingleVideoTrack(
      isDataSaver
        ? {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
          }
        : {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          }
    );
    if (!frontTrack) {
      frontTrack = await tryGetSingleVideoTrack({ facingMode: 'user' });
    }
    if (!frontTrack) {
      frontTrack = await tryGetSingleVideoTrack(true);
    }
    if (frontTrack) {
      applyNativeVideoTrackHint(frontTrack, 'camera');
      return {
        track: frontTrack,
        facingMode: 'user',
        fellBackToFront: true,
      };
    }
  }

  return {
    track: null,
    facingMode: targetFacing,
    fellBackToFront: false,
  };
}

const BLUETOOTH_DEVICE_LABEL_REGEX =
  /bluetooth|airpods|buds|earbuds|earphone|earpiece|headset|hands-free|handsfree|hfp|a2dp|wireless|neckband|headphone|tws|sco|\bbt\b/i;

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  isBluetooth: boolean;
  isDefault: boolean;
}

export function isAudioOutputSelectionSupported(): boolean {
  if (typeof HTMLAudioElement === 'undefined') return false;
  const proto = HTMLAudioElement.prototype as HTMLAudioElement & {
    setSinkId?: (id: string) => Promise<void>;
  };
  return typeof proto.setSinkId === 'function';
}

export interface PreferredAudioDevicesResult {
  audioOutputs: AudioDeviceOption[];
  audioInputs: AudioDeviceOption[];
  newlyConnectedOutput: AudioDeviceOption | null;
  newlyConnectedInput: AudioDeviceOption | null;
  preferredOutputId: string | null;
  preferredInputId: string | undefined;
  bluetoothDeviceLabel: string | null;
  routingSignature: string;
}

function formatAudioDeviceOption(
  device: MediaDeviceInfo,
  kind: 'audiooutput' | 'audioinput',
  index: number
): AudioDeviceOption {
  const rawLabel = (device.label || '').trim();
  const isDefault =
    device.deviceId === 'default' || device.deviceId === 'communications';
  const isBluetooth = BLUETOOTH_DEVICE_LABEL_REGEX.test(rawLabel);

  let label = rawLabel;
  if (!label) {
    if (device.deviceId === 'default') {
      label = kind === 'audiooutput' ? 'Phone Speaker / Default' : 'Default Microphone';
    } else if (device.deviceId === 'communications') {
      label = kind === 'audiooutput' ? 'Earpiece / Communications' : 'Communications Mic';
    } else {
      label = kind === 'audiooutput' ? `Audio Output ${index + 1}` : `Microphone ${index + 1}`;
    }
  } else if (device.deviceId === 'default' && !isBluetooth && /^default\b/i.test(label)) {
    label = kind === 'audiooutput' ? label.replace(/^default/i, 'Phone / Default') : label;
  }

  return {
    deviceId: device.deviceId,
    label,
    isBluetooth,
    isDefault,
  };
}

export async function detectPreferredAudioDevices(
  seenOutputIds?: ReadonlySet<string>,
  seenInputIds?: ReadonlySet<string>
): Promise<PreferredAudioDevicesResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.enumerateDevices
  ) {
    return {
      audioOutputs: [],
      audioInputs: [],
      newlyConnectedOutput: null,
      newlyConnectedInput: null,
      preferredOutputId: null,
      preferredInputId: undefined,
      bluetoothDeviceLabel: null,
      routingSignature: 'default',
    };
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices
      .filter((d) => d.kind === 'audioinput' && Boolean(d.deviceId))
      .map((d, idx) => formatAudioDeviceOption(d, 'audioinput', idx));
    const audioOutputs = devices
      .filter((d) => d.kind === 'audiooutput' && Boolean(d.deviceId))
      .map((d, idx) => formatAudioDeviceOption(d, 'audiooutput', idx));

    const newlyConnectedOutput =
      seenOutputIds && seenOutputIds.size > 0
        ? audioOutputs.find(
            (d) => !seenOutputIds.has(d.deviceId) && (d.isBluetooth || !d.isDefault)
          ) || null
        : null;

    const newlyConnectedInput =
      seenInputIds && seenInputIds.size > 0
        ? audioInputs.find(
            (d) => !seenInputIds.has(d.deviceId) && (d.isBluetooth || !d.isDefault)
          ) || null
        : null;

    const btOutput = audioOutputs.find((d) => d.isBluetooth);
    const commOutput = audioOutputs.find((d) => d.deviceId === 'communications');
    const defaultOutput = audioOutputs.find((d) => d.deviceId === 'default');
    const selectedOutput =
      btOutput || newlyConnectedOutput || commOutput || defaultOutput || audioOutputs[0];

    const btInput = audioInputs.find((d) => d.isBluetooth);
    const commInput = audioInputs.find((d) => d.deviceId === 'communications');
    const defaultInput = audioInputs.find((d) => d.deviceId === 'default');
    const selectedInput =
      btInput || newlyConnectedInput || commInput || defaultInput || audioInputs[0];

    const btLabel =
      btOutput?.label ||
      btInput?.label ||
      (newlyConnectedOutput && !newlyConnectedOutput.isDefault
        ? newlyConnectedOutput.label
        : null) ||
      (newlyConnectedInput && !newlyConnectedInput.isDefault
        ? newlyConnectedInput.label
        : null) ||
      null;

    const routingSignature = `${selectedOutput?.deviceId || 'none'}|${selectedInput?.deviceId || 'none'}|${audioOutputs
      .map((d) => d.deviceId)
      .join(',')}|${audioInputs.map((d) => d.deviceId).join(',')}`;

    return {
      audioOutputs,
      audioInputs,
      newlyConnectedOutput,
      newlyConnectedInput,
      preferredOutputId: selectedOutput?.deviceId || null,
      preferredInputId: selectedInput?.deviceId || undefined,
      bluetoothDeviceLabel: btLabel,
      routingSignature,
    };
  } catch {
    return {
      audioOutputs: [],
      audioInputs: [],
      newlyConnectedOutput: null,
      newlyConnectedInput: null,
      preferredOutputId: null,
      preferredInputId: undefined,
      bluetoothDeviceLabel: null,
      routingSignature: 'error',
    };
  }
}

export async function applyAudioOutputSink(
  audioEl: HTMLAudioElement | null,
  sinkId: string | null
): Promise<boolean> {
  if (!audioEl || !sinkId) return false;
  const sinkCapableEl = audioEl as HTMLAudioElement & {
    setSinkId?: (id: string) => Promise<void>;
  };
  if (typeof sinkCapableEl.setSinkId !== 'function') {
    return false;
  }
  try {
    await sinkCapableEl.setSinkId(sinkId);
    return true;
  } catch {
    return false;
  }
}

export async function reacquireActiveAudioTrack(
  deviceId?: string
): Promise<MediaStreamTrack | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return null;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId
        ? { ...AUDIO_CALL_CONSTRAINTS, deviceId: { ideal: deviceId } }
        : AUDIO_CALL_CONSTRAINTS,
      video: false,
    });
    const track = stream.getAudioTracks()[0] || null;
    if (!track) {
      stopMediaStream(stream);
    }
    return track;
  } catch {
    if (deviceId) {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CALL_CONSTRAINTS,
          video: false,
        });
        const track = fallbackStream.getAudioTracks()[0] || null;
        if (!track) {
          stopMediaStream(fallbackStream);
        }
        return track;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function requestScreenWakeLock(): Promise<WakeLockSentinel | null> {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
  };
  if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
    return null;
  }
  try {
    return await nav.wakeLock.request('screen');
  } catch {
    return null;
  }
}

export function isScreenShareSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(
      navigator.mediaDevices &&
        typeof navigator.mediaDevices.getDisplayMedia === 'function'
    )
  );
}

export function isBrowserPictureInPictureSupported(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.pictureInPictureEnabled &&
      typeof HTMLVideoElement !== 'undefined' &&
      typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function'
  );
}

export async function toggleBrowserPictureInPicture(
  videoEl: HTMLVideoElement | null
): Promise<'entered' | 'exited' | 'unsupported'> {
  if (typeof document === 'undefined') return 'unsupported';
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
      return 'exited';
    }
    if (
      !videoEl ||
      !document.pictureInPictureEnabled ||
      typeof videoEl.requestPictureInPicture !== 'function' ||
      !videoEl.srcObject
    ) {
      return 'unsupported';
    }
    if (videoEl.paused) {
      await videoEl.play().catch(() => undefined);
    }
    await videoEl.requestPictureInPicture();
    return 'entered';
  } catch {
    return 'unsupported';
  }
}

export function startCallRingtone(mode: 'incoming' | 'outgoing'): () => void {
  return mode === 'incoming'
    ? startIncomingRingtone()
    : startOutgoingRingbackTone();
}
