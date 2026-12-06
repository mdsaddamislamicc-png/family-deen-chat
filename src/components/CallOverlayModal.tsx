import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  ChevronDown,
  FlipHorizontal,
  Gauge,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  MoreVertical,
  Phone,
  PhoneOff,
  ScreenShare,
  ScreenShareOff,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  disableNativeSecureScreen,
  enableNativeSecureScreen,
  isNativeAndroidApk,
  isNativeScreenShareAvailable,
  type NativeScreenShareSession,
  setNativeBackgroundSession,
  setNativeCallAudioRoute,
  startNativeScreenShareStream,
  stopNativeScreenShare,
} from '../lib/capacitorBridge';
import {
  type CallAudioMixer,
  createCallAudioMixer,
} from '../lib/screenAudioMixer';
import { FamilyProfile, reconnectSupabaseRealtime, supabase } from '../lib/supabase';
import {
  acquireCallMediaStream,
  acquireCameraTrackForFacingMode,
  ActiveCallSession,
  applyAdaptiveVideoSenderParameters,
  applyAudioOutputSink,
  applyNativeVideoTrackHint,
  AudioDeviceOption,
  buildCameraTrackConstraints,
  buildIceCandidateKey,
  buildSdpSignature,
  CALL_ANSWER_RETRY_MS,
  CALL_CONTROLS_AUTOHIDE_MS,
  CALL_HEARTBEAT_INTERVAL_MS,
  CALL_INBOX_SIGNAL_EVENT,
  CALL_INCOMING_AUTO_DISMISS_MS,
  CALL_INITIAL_ICE_TIMEOUT_MS,
  CALL_OFFER_RETRY_MS,
  CALL_RECEIVER_READY_RETRY_MS,
  CALL_RECONNECT_MAX_MS,
  CALL_RING_BROADCAST_INTERVAL_MS,
  CALL_RING_TIMEOUT_MS,
  CALL_SIGNAL_POLL_INTERVAL_MS,
  CallPhase,
  CallsSignalingRow,
  CallsTableStatus,
  classifyCallsTableError,
  createCallSignalId,
  decideIncomingAnswerAction,
  decideInitialOfferAction,
  decideRenegotiateOfferAction,
  detectPreferredAudioDevices,
  formatCallDurationTimer,
  formatCompletedCallBubble,
  formatDeclinedCallBubble,
  formatMissedCallBubble,
  FREE_STUN_ICE_SERVERS,
  IncomingCallInvitePayload,
  isAudioOutputSelectionSupported,
  isBenignSdpNegotiationRaceError,
  isCallsSignalingColsMissing,
  isCallsTableMissing,
  markCallsSignalingColsMissing,
  reacquireActiveAudioTrack,
  requestScreenWakeLock,
  sendRealtimeBroadcastReliable,
  shouldIgnoreIncomingCallSignal,
  startCallRingtone,
  stopMediaStream,
  VideoQualityMode,
  WaitingCallSession,
} from '../lib/webrtcCall';
import {
  startCallWaitingBeepLoop,
  startCallWaitingRingbackTone,
} from '../lib/callRingtoneService';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import { logSecurityIntrusionEvent } from '../lib/securityVault';
import { useBackHandler } from '../lib/backNavigation';
import {
  dismissCallNotificationInSw,
  triggerServerPushNotification,
} from '../lib/pushNotifications';
import { Avatar } from './Avatar';

const PRIVACY_SHIELD_WARNING_TEXT =
  'Restricted Privacy Security — Screenshots and Screen Recording are not allowed during family video calls.';

const WATERMARK_POSITIONS: ReadonlyArray<{
  top: string;
  left: string;
  rotate: string;
}> = [
  { top: '20%', left: '34%', rotate: '-rotate-12' },
  { top: '30%', left: '64%', rotate: '-rotate-12' },
  { top: '46%', left: '40%', rotate: '-rotate-12' },
  { top: '58%', left: '62%', rotate: '-rotate-12' },
  { top: '70%', left: '36%', rotate: '-rotate-12' },
  { top: '38%', left: '52%', rotate: '-rotate-12' },
];

function formatWatermarkTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatWatermarkIdentity(
  phone: string | null | undefined,
  userId: string
): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length >= 6) {
    const normalized = digits.length > 10 ? digits.slice(-10) : digits;
    return `${normalized.slice(0, 3)}****${normalized.slice(-3)}`;
  }
  const shortId = userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
  return `ID: #${shortId || 'MEMBER'}`;
}

const getAudioContextConstructor = (): typeof AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext || win.webkitAudioContext || null;
};

interface CallOverlayModalProps {
  session: ActiveCallSession;
  currentUser: FamilyProfile;
  initialLocalStream: MediaStream | null;
  autoAcceptOnMount?: boolean;
  waitingCall?: WaitingCallSession | null;
  onDeclineWaitingCall?: () => void;
  onEndAndAcceptWaitingCall?: () => void;
  onPhaseChange?: (callId: string, nextPhase: CallPhase) => void;
  onIncomingCallUnanswered?: (
    peerId: string,
    callId: string,
    reason: 'missed' | 'declined' | 'timeout' | 'cancelled'
  ) => void;
  onClose: () => void;
  onRecordCallHistory: (peerId: string, summaryText: string) => Promise<void> | void;
  onNotifyToast: (message: string) => void;
}

export const CallOverlayModal: React.FC<CallOverlayModalProps> = ({
  session,
  currentUser,
  initialLocalStream,
  autoAcceptOnMount = false,
  waitingCall = null,
  onDeclineWaitingCall,
  onEndAndAcceptWaitingCall,
  onPhaseChange,
  onIncomingCallUnanswered,
  onClose,
  onRecordCallHistory,
  onNotifyToast,
}) => {
  const { callId, roomId, peer, callType, direction } = session;

  const [phase, setPhase] = useState<CallPhase>(session.phase);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isPeerBusyWaiting, setIsPeerBusyWaiting] = useState(false);
  const [switchingToWaitingCall, setSwitchingToWaitingCall] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(callType === 'voice');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flippingCamera, setFlippingCamera] = useState(false);
  const [videoQualityMode, setVideoQualityMode] = useState<VideoQualityMode>('reality_hd');
  const [switchingVideoQuality, setSwitchingVideoQuality] = useState(false);
  const [mirrorSelfView, setMirrorSelfView] = useState(true);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [availableAudioOutputs, setAvailableAudioOutputs] = useState<AudioDeviceOption[]>([]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState<string | null>(null);
  const [switchingAudioOutput, setSwitchingAudioOutput] = useState(false);
  const [nativeSpeakerOn, setNativeSpeakerOn] = useState<boolean>(
    callType === 'video'
  );
  const nativeSpeakerOnRef = useRef<boolean>(callType === 'video');
  const nativeRingtoneActiveRef = useRef<boolean>(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [togglingScreenShare, setTogglingScreenShare] = useState(false);
  const [shareDeviceAudio, setShareDeviceAudio] = useState(true);
  const [screenAudioActive, setScreenAudioActive] = useState(false);
  const [remoteScreenSharing, setRemoteScreenSharing] = useState(false);
  const [acceptingCall, setAcceptingCall] = useState(false);
  const [roomSubscribed, setRoomSubscribed] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined'
      ? true
      : document.visibilityState === 'visible'
  );
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasLocalStream, setHasLocalStream] = useState(
    Boolean(initialLocalStream)
  );
  const [remoteCameraOff, setRemoteCameraOff] = useState(callType === 'voice');
  const [remoteMicMuted, setRemoteMicMuted] = useState(false);
  const [isPipSwapped, setIsPipSwapped] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);

  useBackHandler(!isMinimized, () => setIsMinimized(true), 25);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [privacyCurtainActive, setPrivacyCurtainActive] = useState(false);
  const [privacyCurtainCanDismiss, setPrivacyCurtainCanDismiss] = useState(false);
  const [privacyCurtainReason, setPrivacyCurtainReason] = useState<string>('');
  const [remotePrivacyAlert, setRemotePrivacyAlert] = useState<string | null>(null);
  const [watermarkSlot, setWatermarkSlot] = useState(0);
  const [watermarkNow, setWatermarkNow] = useState(() => new Date());
  const [localStreamRev, setLocalStreamRev] = useState(0);
  const [remoteStreamRev, setRemoteStreamRev] = useState(0);
  const [pipOffset, setPipOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [miniPosOffset, setMiniPosOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pipContainerRef = useRef<HTMLDivElement | null>(null);
  const miniWindowRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remotePumpAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioBoostCtxRef = useRef<AudioContext | null>(null);
  const audioBoostSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const audioBoostGainRef = useRef<GainNode | null>(null);
  const audioBoostCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const audioBoostDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const boostedOutputStreamRef = useRef<MediaStream | null>(null);
  const audioBoostTrackSigRef = useRef<string>('');
  const preferredOutputSinkIdRef = useRef<string | null>(null);

  // Refs keeping callbacks and UI-toggle state stable so the WebRTC/signaling effect never tears down mid-call
  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const onIncomingCallUnansweredRef = useRef(onIncomingCallUnanswered);
  onIncomingCallUnansweredRef.current = onIncomingCallUnanswered;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onRecordCallHistoryRef = useRef(onRecordCallHistory);
  onRecordCallHistoryRef.current = onRecordCallHistory;
  const onNotifyToastRef = useRef(onNotifyToast);
  onNotifyToastRef.current = onNotifyToast;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const peerRef = useRef(peer);
  peerRef.current = peer;
  const facingModeRef = useRef(facingMode);
  facingModeRef.current = facingMode;
  const videoQualityModeRef = useRef<VideoQualityMode>(videoQualityMode);
  videoQualityModeRef.current = videoQualityMode;
  const isMinimizedRef = useRef(isMinimized);
  isMinimizedRef.current = isMinimized;
  const isPipSwappedRef = useRef(isPipSwapped);
  isPipSwappedRef.current = isPipSwapped;
  const remoteCameraOffRef = useRef(remoteCameraOff);
  remoteCameraOffRef.current = remoteCameraOff;
  const shareDeviceAudioRef = useRef(shareDeviceAudio);
  shareDeviceAudioRef.current = shareDeviceAudio;
  const screenAudioMixerRef = useRef<CallAudioMixer | null>(null);
  const rawMicTrackBeforeMixRef = useRef<MediaStreamTrack | null>(null);
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);

  const localStreamRef = useRef<MediaStream | null>(initialLocalStream);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const roomChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const outgoingInboxRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const roomSubscribedRef = useRef(false);
  const queuedAcceptRef = useRef(false);
  const queuedReceiverReadyRef = useRef(false);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingOutgoingReceiverIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingIncomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingIncomingOfferMetaRef = useRef<{
    offerId?: string;
    sentAt?: number;
    isIceRestart?: boolean;
  } | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const incomingRingTimeoutRef = useRef<number | null>(null);
  const ringBroadcastIntervalRef = useRef<number | null>(null);
  const receiverReadyRetryIntervalRef = useRef<number | null>(null);
  const offerRetryIntervalRef = useRef<number | null>(null);
  const answerRetryIntervalRef = useRef<number | null>(null);
  const callsDbPollIntervalRef = useRef<number | null>(null);
  const localIceDbFlushTimerRef = useRef<number | null>(null);
  const localIceAllForDbRef = useRef<RTCIceCandidateInit[]>([]);
  const seenRemoteIceKeysRef = useRef<Set<string>>(new Set());
  const seenLocalIceKeysRef = useRef<Set<string>>(new Set());
  const seenOfferIdsRef = useRef<Set<string>>(new Set());
  const seenAnswerIdsRef = useRef<Set<string>>(new Set());
  const seenRenegotiateOfferIdsRef = useRef<Set<string>>(new Set());
  const seenRenegotiateAnswerIdsRef = useRef<Set<string>>(new Set());
  const callSessionStartedAtRef = useRef<number>(Date.now());
  const signalSeqRef = useRef<number>(0);
  const makingOfferRef = useRef<boolean>(false);
  const ignoreOfferRef = useRef<boolean>(false);
  const activeOfferIdRef = useRef<string>('');
  const activeAnswerIdRef = useRef<string>('');
  const activeAnswerForOfferIdRef = useRef<string>('');
  const activeRenegotiateOfferIdRef = useRef<string>('');
  const lastAppliedRenegotiateOfferSdpRef = useRef<string>('');
  const lastAnswerSdpRef = useRef<RTCSessionDescriptionInit | null>(null);
  const lastAppliedOfferSdpStrRef = useRef<string>('');
  const offerReceivedRef = useRef(false);
  const offerInFlightRef = useRef(false);
  const prepareOfferPromiseRef = useRef<Promise<RTCSessionDescriptionInit | null> | null>(null);
  const applyingOfferRef = useRef(false);
  const answerReceivedRef = useRef(false);
  const lastOfferSdpRef = useRef<RTCSessionDescriptionInit | null>(null);
  const lastOfferSentAtRef = useRef<number>(0);
  const peerInboxRelayChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const outgoingInboxSubscribedRef = useRef(false);
  const hasMediaConnectedRef = useRef(false);
  const initialIceTimeoutRef = useRef<number | null>(null);
  const initialIceRestartTimerRef = useRef<number | null>(null);
  const reconnectingAutoEndTimerRef = useRef<number | null>(null);
  const iceRestartTimerRef = useRef<number | null>(null);
  const deviceSwitchTimerRef = useRef<number | null>(null);
  const controlsAutoHideTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const lastAudioRoutingSignatureRef = useRef<string | null>(null);
  const wasUsingBluetoothRef = useRef(false);
  const manualOutputOverrideIdRef = useRef<string | null>(null);
  const seenAudioOutputIdsRef = useRef<Set<string>>(new Set());
  const seenAudioInputIdsRef = useRef<Set<string>>(new Set());
  const lastIceRestartAtRef = useRef<number>(0);
  const iceRestartAttemptsRef = useRef<number>(0);
  const connectedAtRef = useRef<number | null>(null);
  const accumulatedConnectedMsRef = useRef<number>(0);
  const activeTickAnchorRef = useRef<number | null>(null);
  const lastPeerHeartbeatRef = useRef<number>(0);
  const isReconnectingRef = useRef<boolean>(false);
  const micMutedRef = useRef<boolean>(false);
  const cameraOffRef = useRef<boolean>(callType === 'voice');
  cameraOffRef.current = cameraOff;
  const isScreenSharingRef = useRef<boolean>(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const nativeScreenShareRef = useRef<NativeScreenShareSession | null>(null);
  const renegotiateRetryTimerRef = useRef<number | null>(null);
  const stoppingScreenShareRef = useRef<boolean>(false);
  const preScreenShareCameraOffRef = useRef<boolean>(false);
  const displayMediaPickerOpenRef = useRef<boolean>(false);
  const lastPrivacyCaptureReportAtRef = useRef<number>(0);
  const privacyDismissTimerRef = useRef<number | null>(null);
  const remotePrivacyAlertTimerRef = useRef<number | null>(null);
  const phaseRef = useRef<CallPhase>(session.phase);
  const closedRef = useRef(false);
  const historyRecordedRef = useRef(false);

  // PiP drag & tap-to-swap tracking
  const pipDragStartRef = useRef<{
    pointerId: number;
    pointerX: number;
    pointerY: number;
    startX: number;
    startY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    hasMoved: boolean;
  } | null>(null);

  // Minimized floating window drag & tap-to-expand tracking
  const miniDragStartRef = useRef<{
    pointerId: number;
    pointerX: number;
    pointerY: number;
    startX: number;
    startY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    hasMoved: boolean;
  } | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Reset PiP and mini-window coordinates cleanly to top-right whenever a new call starts
  useEffect(() => {
    setPipOffset({ x: 0, y: 0 });
    setMiniPosOffset({ x: 0, y: 0 });
  }, [callId]);

  // If peer turns camera off while swapped, gracefully return to default view
  useEffect(() => {
    if (remoteCameraOff && isPipSwapped) {
      setIsPipSwapped(false);
    }
  }, [remoteCameraOff, isPipSwapped]);

  const stopRingtone = useCallback(() => {
    if (stopRingtoneRef.current) {
      stopRingtoneRef.current();
      stopRingtoneRef.current = null;
    }
  }, []);

  const bindVideoElementStream = useCallback(
    (
      el: HTMLVideoElement | null,
      stream: MediaStream | null,
      forceRebind = false,
      shouldMute = true
    ) => {
      if (!el) return;
      el.muted = shouldMute;
      el.volume = 1.0;
      el.playsInline = true;
      el.autoplay = true;
      if (forceRebind || el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (stream) {
        void el.play().catch(() => undefined);
      }
    },
    []
  );

  // Always bind dedicated remoteVideoRef -> remoteStream & localVideoRef -> localStream
  // Remote audio plays via remoteAudioRef (boosted stream when Web Audio is running, or remoteStream fallback)
  const syncAllMediaElements = useCallback(
    (forceRebind = false) => {
      const localStream = localStreamRef.current;
      const remoteStream = remoteStreamRef.current;
      const boostedStream = boostedOutputStreamRef.current;
      const audioOutputStream = boostedStream ?? remoteStream;

      if (remotePumpAudioRef.current) {
        remotePumpAudioRef.current.muted = true;
        remotePumpAudioRef.current.volume = 0;
        const pumpStream = boostedStream ? remoteStream : null;
        if (forceRebind || remotePumpAudioRef.current.srcObject !== pumpStream) {
          remotePumpAudioRef.current.srcObject = pumpStream;
        }
        if (pumpStream) {
          void remotePumpAudioRef.current.play().catch(() => undefined);
        }
      }

      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = 1.0;
        if (forceRebind || remoteAudioRef.current.srcObject !== audioOutputStream) {
          remoteAudioRef.current.srcObject = audioOutputStream;
        }
        if (preferredOutputSinkIdRef.current) {
          void applyAudioOutputSink(
            remoteAudioRef.current,
            preferredOutputSinkIdRef.current
          );
        }
        if (audioOutputStream) {
          void remoteAudioRef.current.play().catch(() => undefined);
        }
      }

      const muteRemoteVideo = Boolean(remoteAudioRef.current);
      bindVideoElementStream(
        remoteVideoRef.current,
        remoteStream,
        forceRebind,
        muteRemoteVideo
      );
      bindVideoElementStream(localVideoRef.current, localStream, forceRebind, true);
    },
    [bindVideoElementStream]
  );

  const setRemoteAudioElement = useCallback((el: HTMLAudioElement | null) => {
    remoteAudioRef.current = el;
    if (!el) return;
    el.muted = false;
    el.volume = 1.0;
    const outputStream = boostedOutputStreamRef.current ?? remoteStreamRef.current;
    if (el.srcObject !== outputStream) {
      el.srcObject = outputStream;
    }
    if (preferredOutputSinkIdRef.current) {
      void applyAudioOutputSink(el, preferredOutputSinkIdRef.current);
    }
    if (outputStream) {
      void el.play().catch(() => undefined);
    }
  }, []);

  const setRemotePumpAudioElement = useCallback((el: HTMLAudioElement | null) => {
    remotePumpAudioRef.current = el;
    if (!el) return;
    el.muted = true;
    el.volume = 0;
    const pumpStream = boostedOutputStreamRef.current
      ? remoteStreamRef.current
      : null;
    if (el.srcObject !== pumpStream) {
      el.srcObject = pumpStream;
    }
    if (pumpStream) {
      void el.play().catch(() => undefined);
    }
  }, []);

  const setRemoteVideoElement = useCallback(
    (el: HTMLVideoElement | null) => {
      if (el) {
        remoteVideoRef.current = el;
        bindVideoElementStream(
          el,
          remoteStreamRef.current,
          true,
          Boolean(remoteAudioRef.current)
        );
      } else {
        remoteVideoRef.current = null;
      }
    },
    [bindVideoElementStream]
  );

  const setLocalVideoElement = useCallback(
    (el: HTMLVideoElement | null) => {
      if (el) {
        localVideoRef.current = el;
        bindVideoElementStream(el, localStreamRef.current, true, true);
      } else {
        localVideoRef.current = null;
      }
    },
    [bindVideoElementStream]
  );

  const attachLocalStreamToVideo = useCallback(
    (stream: MediaStream | null) => {
      localStreamRef.current = stream;
      setHasLocalStream(Boolean(stream && stream.getTracks().length > 0));
      setLocalStreamRev((rev) => rev + 1);
      bindVideoElementStream(localVideoRef.current, stream, true);
    },
    [bindVideoElementStream]
  );

  const attachRemoteStreamToElements = useCallback(
    (stream: MediaStream | null) => {
      remoteStreamRef.current = stream;
      if (stream) {
        setHasRemoteVideo(stream.getVideoTracks().length > 0);
      } else {
        setHasRemoteVideo(false);
      }
      setRemoteStreamRev((rev) => rev + 1);
      syncAllMediaElements(true);
    },
    [syncAllMediaElements]
  );

  // Always keep srcObject attached and call .play() whenever streams, swap state, or minimize state changes
  useEffect(() => {
    syncAllMediaElements(false);
    if (remoteVideoRef.current && remoteStreamRef.current) {
      void remoteVideoRef.current.play().catch(() => undefined);
    }
    if (localVideoRef.current && localStreamRef.current) {
      void localVideoRef.current.play().catch(() => undefined);
    }
  }, [
    phase,
    cameraOff,
    callType,
    hasLocalStream,
    hasRemoteVideo,
    remoteCameraOff,
    isPipSwapped,
    isMinimized,
    localStreamRev,
    remoteStreamRev,
    facingMode,
    isScreenSharing,
    remoteScreenSharing,
    syncAllMediaElements,
  ]);

  const teardownRemoteAudioBoost = useCallback((closeContext: boolean) => {
    try {
      audioBoostSourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      audioBoostGainRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      audioBoostCompressorRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      audioBoostDestRef.current?.disconnect();
    } catch {
      // ignore
    }
    audioBoostSourceRef.current = null;
    audioBoostGainRef.current = null;
    audioBoostCompressorRef.current = null;
    audioBoostDestRef.current = null;
    boostedOutputStreamRef.current = null;
    audioBoostTrackSigRef.current = '';

    if (closeContext && audioBoostCtxRef.current) {
      const ctx = audioBoostCtxRef.current;
      audioBoostCtxRef.current = null;
      ctx.onstatechange = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
    }
  }, []);

  const refreshRemoteAudioBoost = useCallback(
    (stream: MediaStream | null) => {
      const audioTracks =
        stream?.getAudioTracks().filter((t) => t.readyState !== 'ended') ?? [];
      if (audioTracks.length === 0) {
        if (audioBoostTrackSigRef.current || boostedOutputStreamRef.current) {
          teardownRemoteAudioBoost(false);
          syncAllMediaElements(true);
        }
        return;
      }

      const sig = audioTracks
        .map((t) => t.id)
        .sort()
        .join(',');
      if (
        sig === audioBoostTrackSigRef.current &&
        audioBoostCtxRef.current &&
        audioBoostCtxRef.current.state !== 'closed' &&
        audioBoostDestRef.current
      ) {
        const shouldUseBoost = audioBoostCtxRef.current.state === 'running';
        const nextBoosted = shouldUseBoost
          ? audioBoostDestRef.current.stream
          : null;
        if (boostedOutputStreamRef.current !== nextBoosted) {
          boostedOutputStreamRef.current = nextBoosted;
          syncAllMediaElements(true);
        }
        return;
      }

      const AudioCtxCtor = getAudioContextConstructor();
      if (!AudioCtxCtor) {
        boostedOutputStreamRef.current = null;
        syncAllMediaElements(true);
        return;
      }

      try {
        let ctx = audioBoostCtxRef.current;
        if (!ctx || ctx.state === 'closed') {
          ctx = new AudioCtxCtor();
          audioBoostCtxRef.current = ctx;
        }

        teardownRemoteAudioBoost(false);

        const audioOnlyStream = new MediaStream(audioTracks);
        const source = ctx.createMediaStreamSource(audioOnlyStream);
        const gainNode = ctx.createGain();
        gainNode.gain.value = 2.0;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-12, ctx.currentTime);
        compressor.knee.setValueAtTime(12, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        const dest = ctx.createMediaStreamDestination();
        source.connect(gainNode);
        gainNode.connect(compressor);
        compressor.connect(dest);

        audioBoostSourceRef.current = source;
        audioBoostGainRef.current = gainNode;
        audioBoostCompressorRef.current = compressor;
        audioBoostDestRef.current = dest;
        audioBoostTrackSigRef.current = sig;

        ctx.onstatechange = () => {
          if (closedRef.current || audioBoostCtxRef.current !== ctx) return;
          const activeDest = audioBoostDestRef.current;
          const nextStream =
            ctx.state === 'running' && activeDest ? activeDest.stream : null;
          if (boostedOutputStreamRef.current !== nextStream) {
            boostedOutputStreamRef.current = nextStream;
            syncAllMediaElements(true);
          }
        };

        if (ctx.state === 'running') {
          boostedOutputStreamRef.current = dest.stream;
          syncAllMediaElements(true);
        } else {
          // While suspended on mobile, fall back cleanly to raw remoteStream until gesture resumes AudioContext
          boostedOutputStreamRef.current = null;
          syncAllMediaElements(true);
          if (ctx.state === 'suspended') {
            void ctx
              .resume()
              .then(() => {
                if (
                  !closedRef.current &&
                  ctx.state === 'running' &&
                  audioBoostDestRef.current === dest
                ) {
                  boostedOutputStreamRef.current = dest.stream;
                  syncAllMediaElements(true);
                }
              })
              .catch(() => undefined);
          }
        }
      } catch {
        // Fallback cleanly to standard <audio>/<video> playback if Web Audio fails
        teardownRemoteAudioBoost(false);
        syncAllMediaElements(true);
      }
    },
    [syncAllMediaElements, teardownRemoteAudioBoost]
  );

  // Keep Web Audio boost graph synchronized whenever remoteStream tracks update
  useEffect(() => {
    refreshRemoteAudioBoost(remoteStreamRef.current);
  }, [remoteStreamRev, phase, refreshRemoteAudioBoost]);

  // Resume suspended AudioContext & unpause media on first mobile user interaction (touchend / click)
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleUserAudioUnlock = () => {
      const ctx = audioBoostCtxRef.current;
      if (ctx && ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            if (
              !closedRef.current &&
              ctx.state === 'running' &&
              audioBoostDestRef.current
            ) {
              boostedOutputStreamRef.current = audioBoostDestRef.current.stream;
              syncAllMediaElements(true);
            }
          })
          .catch(() => undefined);
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = 1.0;
        if (remoteAudioRef.current.paused && remoteAudioRef.current.srcObject) {
          void remoteAudioRef.current.play().catch(() => undefined);
        }
      }
    };

    document.addEventListener('touchend', handleUserAudioUnlock, {
      capture: true,
      passive: true,
    });
    document.addEventListener('click', handleUserAudioUnlock, {
      capture: true,
      passive: true,
    });

    return () => {
      document.removeEventListener('touchend', handleUserAudioUnlock, true);
      document.removeEventListener('click', handleUserAudioUnlock, true);
    };
  }, [syncAllMediaElements]);

  const stopReceiverReadyRetry = useCallback(() => {
    if (receiverReadyRetryIntervalRef.current !== null) {
      window.clearInterval(receiverReadyRetryIntervalRef.current);
      receiverReadyRetryIntervalRef.current = null;
    }
  }, []);

  const stopOfferRetry = useCallback(() => {
    if (offerRetryIntervalRef.current !== null) {
      window.clearInterval(offerRetryIntervalRef.current);
      offerRetryIntervalRef.current = null;
    }
  }, []);

  const stopAnswerRetry = useCallback(() => {
    if (answerRetryIntervalRef.current !== null) {
      window.clearInterval(answerRetryIntervalRef.current);
      answerRetryIntervalRef.current = null;
    }
  }, []);

  const updatePhaseTracked = useCallback(
    (nextPhase: CallPhase) => {
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      try {
        onPhaseChangeRef.current?.(callId, nextPhase);
      } catch {
        // ignore callback error
      }
    },
    [callId]
  );

  const persistCallTablePatch = useCallback(
    async (
      patch: Partial<{
        status: CallsTableStatus;
        offer_sdp: RTCSessionDescriptionInit | null;
        answer_sdp: RTCSessionDescriptionInit | null;
        caller_ice_candidates: RTCIceCandidateInit[];
        receiver_ice_candidates: RTCIceCandidateInit[];
      }>
    ) => {
      if (isCallsTableMissing()) return;
      const hasSignalingFields =
        patch.offer_sdp !== undefined ||
        patch.answer_sdp !== undefined ||
        patch.caller_ice_candidates !== undefined ||
        patch.receiver_ice_candidates !== undefined;
      if (hasSignalingFields && isCallsSignalingColsMissing()) {
        if (!patch.status) return;
        const { error } = await supabase
          .from('calls')
          .update({ status: patch.status })
          .eq('id', callId);
        classifyCallsTableError(error);
        return;
      }
      try {
        const { error } = await supabase
          .from('calls')
          .update({
            ...patch,
            updated_at: new Date().toISOString(),
          })
          .eq('id', callId);
        const kind = classifyCallsTableError(error);
        if (kind === 'column_or_rls') {
          if (hasSignalingFields) {
            markCallsSignalingColsMissing();
          }
          if (patch.status) {
            const { error: statusErr } = await supabase
              .from('calls')
              .update({ status: patch.status })
              .eq('id', callId);
            classifyCallsTableError(statusErr);
          }
        }
      } catch {
        // Non-fatal: Realtime broadcast + REST httpSend remain active
      }
    },
    [callId]
  );

  const scheduleLocalIceDbFlush = useCallback(() => {
    if (isCallsSignalingColsMissing() || closedRef.current) return;
    if (localIceDbFlushTimerRef.current !== null) return;
    localIceDbFlushTimerRef.current = window.setTimeout(() => {
      localIceDbFlushTimerRef.current = null;
      if (closedRef.current || isCallsSignalingColsMissing()) return;
      const snapshot = localIceAllForDbRef.current.slice(-40);
      if (snapshot.length === 0) return;
      if (direction === 'outgoing') {
        void persistCallTablePatch({ caller_ice_candidates: snapshot });
      } else {
        void persistCallTablePatch({ receiver_ice_candidates: snapshot });
      }
    }, 350);
  }, [direction, persistCallTablePatch]);

  const cleanupAllMediaAndSignaling = useCallback(() => {
    stopRingtone();
    stopReceiverReadyRetry();
    stopOfferRetry();
    stopAnswerRetry();
    if (callsDbPollIntervalRef.current !== null) {
      window.clearInterval(callsDbPollIntervalRef.current);
      callsDbPollIntervalRef.current = null;
    }
    if (localIceDbFlushTimerRef.current !== null) {
      window.clearTimeout(localIceDbFlushTimerRef.current);
      localIceDbFlushTimerRef.current = null;
    }
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (incomingRingTimeoutRef.current !== null) {
      window.clearTimeout(incomingRingTimeoutRef.current);
      incomingRingTimeoutRef.current = null;
    }
    if (ringBroadcastIntervalRef.current !== null) {
      window.clearInterval(ringBroadcastIntervalRef.current);
      ringBroadcastIntervalRef.current = null;
    }
    if (initialIceTimeoutRef.current !== null) {
      window.clearTimeout(initialIceTimeoutRef.current);
      initialIceTimeoutRef.current = null;
    }
    if (initialIceRestartTimerRef.current !== null) {
      window.clearTimeout(initialIceRestartTimerRef.current);
      initialIceRestartTimerRef.current = null;
    }
    if (reconnectingAutoEndTimerRef.current !== null) {
      window.clearTimeout(reconnectingAutoEndTimerRef.current);
      reconnectingAutoEndTimerRef.current = null;
    }
    if (iceRestartTimerRef.current !== null) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    if (deviceSwitchTimerRef.current !== null) {
      window.clearTimeout(deviceSwitchTimerRef.current);
      deviceSwitchTimerRef.current = null;
    }
    if (controlsAutoHideTimerRef.current !== null) {
      window.clearTimeout(controlsAutoHideTimerRef.current);
      controlsAutoHideTimerRef.current = null;
    }
    if (privacyDismissTimerRef.current !== null) {
      window.clearTimeout(privacyDismissTimerRef.current);
      privacyDismissTimerRef.current = null;
    }
    if (remotePrivacyAlertTimerRef.current !== null) {
      window.clearTimeout(remotePrivacyAlertTimerRef.current);
      remotePrivacyAlertTimerRef.current = null;
    }
    displayMediaPickerOpenRef.current = false;
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => undefined);
      wakeLockRef.current = null;
    }
    if (typeof document !== 'undefined' && document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => undefined);
    }
    pendingIceRef.current = [];
    pendingLocalIceRef.current = [];
    pendingOutgoingReceiverIceRef.current = [];
    localIceAllForDbRef.current = [];
    seenRemoteIceKeysRef.current.clear();
    seenLocalIceKeysRef.current.clear();
    seenOfferIdsRef.current.clear();
    seenAnswerIdsRef.current.clear();
    seenRenegotiateOfferIdsRef.current.clear();
    seenRenegotiateAnswerIdsRef.current.clear();
    pendingIncomingOfferRef.current = null;
    pendingIncomingOfferMetaRef.current = null;
    lastAnswerSdpRef.current = null;
    lastAppliedOfferSdpStrRef.current = '';
    lastAppliedRenegotiateOfferSdpRef.current = '';
    activeOfferIdRef.current = '';
    activeAnswerIdRef.current = '';
    activeAnswerForOfferIdRef.current = '';
    activeRenegotiateOfferIdRef.current = '';
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    offerReceivedRef.current = false;
    offerInFlightRef.current = false;
    prepareOfferPromiseRef.current = null;
    applyingOfferRef.current = false;
    answerReceivedRef.current = false;
    hasMediaConnectedRef.current = false;
    lastOfferSdpRef.current = null;
    lastOfferSentAtRef.current = 0;
    outgoingInboxSubscribedRef.current = false;
    nativeRingtoneActiveRef.current = false;

    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }

    teardownRemoteAudioBoost(true);
    if (renegotiateRetryTimerRef.current !== null) {
      window.clearTimeout(renegotiateRetryTimerRef.current);
      renegotiateRetryTimerRef.current = null;
    }
    if (screenAudioMixerRef.current) {
      try {
        screenAudioMixerRef.current.dispose();
      } catch {
        // ignore
      }
      screenAudioMixerRef.current = null;
    }
    if (screenAudioTrackRef.current) {
      try {
        screenAudioTrackRef.current.onended = null;
        screenAudioTrackRef.current.stop();
      } catch {
        // ignore
      }
      screenAudioTrackRef.current = null;
    }
    rawMicTrackBeforeMixRef.current = null;
    setScreenAudioActive(false);
    if (nativeScreenShareRef.current) {
      const nativeSession = nativeScreenShareRef.current;
      nativeScreenShareRef.current = null;
      void nativeSession.stop().catch(() => undefined);
    } else if (isScreenSharingRef.current) {
      void stopNativeScreenShare();
    }
    if (screenTrackRef.current) {
      screenTrackRef.current.onended = null;
      screenTrackRef.current = null;
    }
    stopMediaStream(screenStreamRef.current);
    screenStreamRef.current = null;
    isScreenSharingRef.current = false;
    stoppingScreenShareRef.current = false;
    void disableNativeSecureScreen();
    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    setHasLocalStream(false);
    stopMediaStream(remoteStreamRef.current);
    remoteStreamRef.current = null;

    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (remotePumpAudioRef.current) remotePumpAudioRef.current.srcObject = null;

    preferredOutputSinkIdRef.current = null;
    manualOutputOverrideIdRef.current = null;
    seenAudioOutputIdsRef.current.clear();
    seenAudioInputIdsRef.current.clear();
    lastAudioRoutingSignatureRef.current = null;
    wasUsingBluetoothRef.current = false;

    void dismissCallNotificationInSw(callId);

    if (outgoingInboxRef.current) {
      const ch = outgoingInboxRef.current;
      outgoingInboxRef.current = null;
      void supabase.removeChannel(ch);
    }
    if (peerInboxRelayChannelRef.current) {
      const ch = peerInboxRelayChannelRef.current;
      peerInboxRelayChannelRef.current = null;
      void supabase.removeChannel(ch);
    }
    if (roomChannelRef.current) {
      const ch = roomChannelRef.current;
      roomChannelRef.current = null;
      roomSubscribedRef.current = false;
      void supabase.removeChannel(ch);
    }
  }, [
    callId,
    stopAnswerRetry,
    stopOfferRetry,
    stopReceiverReadyRetry,
    stopRingtone,
    teardownRemoteAudioBoost,
  ]);

  const recordHistoryOnce = useCallback(
    (summaryText: string) => {
      if (historyRecordedRef.current) return;
      historyRecordedRef.current = true;
      void onRecordCallHistoryRef.current(peerRef.current.id, summaryText);
    },
    []
  );

  const finalizeAndClose = useCallback(
    (toastMsg?: string) => {
      if (closedRef.current) return;
      closedRef.current = true;
      cleanupAllMediaAndSignaling();
      if (toastMsg) {
        onNotifyToastRef.current(toastMsg);
      }
      onCloseRef.current();
    },
    [cleanupAllMediaAndSignaling]
  );

  const getCurrentDurationSeconds = useCallback(() => {
    if (!connectedAtRef.current) return 0;
    const runningSliceMs =
      !isReconnectingRef.current && activeTickAnchorRef.current !== null
        ? Math.max(0, Date.now() - activeTickAnchorRef.current)
        : 0;
    const totalMs = accumulatedConnectedMsRef.current + runningSliceMs;
    return Math.max(1, Math.floor(totalMs / 1000));
  }, []);

  const pauseCallTimer = useCallback(() => {
    if (activeTickAnchorRef.current !== null) {
      accumulatedConnectedMsRef.current += Math.max(
        0,
        Date.now() - activeTickAnchorRef.current
      );
      activeTickAnchorRef.current = null;
    }
  }, []);

  const resumeCallTimer = useCallback(() => {
    if (
      phaseRef.current === 'connected' &&
      !isReconnectingRef.current &&
      activeTickAnchorRef.current === null
    ) {
      activeTickAnchorRef.current = Date.now();
    }
  }, []);

  const sendPeerInboxSignalRelay = useCallback(
    async (event: string, payload: Record<string, unknown>) => {
      const peerId = peerRef.current.id;
      if (!peerId) return;
      try {
        const target =
          outgoingInboxRef.current ||
          peerInboxRelayChannelRef.current ||
          supabase.channel(`call-inbox:${peerId}`, {
            config: { broadcast: { self: false } },
          });
        if (!outgoingInboxRef.current && !peerInboxRelayChannelRef.current) {
          peerInboxRelayChannelRef.current = target;
        }
        await sendRealtimeBroadcastReliable(
          target as unknown as Parameters<typeof sendRealtimeBroadcastReliable>[0],
          'call_signal',
          {
            callId,
            signalEvent: event,
            ...payload,
          },
          {
            isSubscribed:
              target === outgoingInboxRef.current && outgoingInboxSubscribedRef.current,
          }
        );
      } catch {
        // Non-fatal: primary call-room channel & calls DB polling remain active
      }
    },
    [callId]
  );

  const sendRoomSignal = useCallback(
    async (
      event: string,
      payload: Record<string, unknown>,
      options?: { mirrorToPeerInbox?: boolean; preferHttpAlso?: boolean }
    ) => {
      const ch = roomChannelRef.current;
      const fullPayload = { callId, ...payload };
      const shouldMirror =
        options?.mirrorToPeerInbox === true ||
        event === 'accept' ||
        event === 'receiver_ready' ||
        event === 'reject' ||
        event === 'end' ||
        event === 'call_ended';

      const tasks: Promise<unknown>[] = [];
      if (ch) {
        tasks.push(
          sendRealtimeBroadcastReliable(
            ch as unknown as Parameters<typeof sendRealtimeBroadcastReliable>[0],
            event,
            fullPayload,
            {
              isSubscribed: roomSubscribedRef.current,
              preferHttpAlso:
                options?.preferHttpAlso ||
                event === 'accept' ||
                event === 'offer' ||
                event === 'answer' ||
                event === 'reject' ||
                event === 'end',
            }
          ).catch(() => false)
        );
      }
      if (shouldMirror) {
        tasks.push(sendPeerInboxSignalRelay(event, payload).catch(() => undefined));
      }
      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    },
    [callId, sendPeerInboxSignalRelay]
  );

  const triggerPrivacyCaptureShield = useCallback(
    (reason: string) => {
      if (closedRef.current || callType !== 'video' || phaseRef.current === 'incoming_ringing') {
        return;
      }

      setPrivacyCurtainActive(true);
      setPrivacyCurtainCanDismiss(false);
      setPrivacyCurtainReason(reason);

      if (privacyDismissTimerRef.current !== null) {
        window.clearTimeout(privacyDismissTimerRef.current);
      }
      privacyDismissTimerRef.current = window.setTimeout(() => {
        privacyDismissTimerRef.current = null;
        if (!closedRef.current && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          setPrivacyCurtainCanDismiss(true);
        }
      }, 1500);

      const now = Date.now();
      if (now - lastPrivacyCaptureReportAtRef.current >= 4000) {
        lastPrivacyCaptureReportAtRef.current = now;

        void sendRoomSignal('privacy-shield-triggered', {
          senderId: currentUserRef.current.id,
          senderName: currentUserRef.current.full_name,
          reason,
          triggeredAt: new Date(now).toISOString(),
        });

        void logSecurityIntrusionEvent({
          eventType: 'video_call_capture_attempt',
          severity: 'high',
          actorUserId: currentUserRef.current.id,
          attemptedEmail: currentUserRef.current.email,
          details: `Video call anti-capture shield triggered (${reason}) during call ${callId} with ${peerRef.current.full_name} (${peerRef.current.email || peerRef.current.id}).`,
        });
      }
    },
    [callId, callType, sendRoomSignal]
  );

  // Moving privacy watermark ticker & 15-second coordinate shift during active video calls
  useEffect(() => {
    if (callType !== 'video' || phase === 'incoming_ringing') return;

    setWatermarkNow(new Date());
    const clockTimer = window.setInterval(() => {
      if (!closedRef.current) {
        setWatermarkNow(new Date());
      }
    }, 1000);

    const shiftTimer = window.setInterval(() => {
      if (!closedRef.current) {
        setWatermarkSlot((prev) => (prev + 1) % WATERMARK_POSITIONS.length);
      }
    }, 15_000);

    return () => {
      window.clearInterval(clockTimer);
      window.clearInterval(shiftTimer);
    };
  }, [callType, phase]);

  // Anti-capture detection (PrintScreen/shortcuts, visibilitychange/blur, PiP attempts) during active video calls
  useEffect(() => {
    if (callType !== 'video' || phase === 'incoming_ringing') return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const isScreenshotKeyCombo = (e: KeyboardEvent): string | null => {
      const key = (e.key || '').toLowerCase();
      const code = (e.code || '').toLowerCase();
      if (key === 'printscreen' || code === 'printscreen' || e.keyCode === 44) {
        return 'PrintScreen key pressed';
      }
      if (e.metaKey && e.shiftKey && ['3', '4', '5', '6', 's'].includes(key)) {
        return `Screenshot shortcut (${e.metaKey ? 'Meta' : ''}+Shift+${key.toUpperCase()})`;
      }
      if ((e.ctrlKey || e.altKey) && (key === 'printscreen' || code === 'printscreen')) {
        return 'System screen-capture shortcut';
      }
      return null;
    };

    const handleKeyCaptureAttempt = (e: KeyboardEvent) => {
      const reason = isScreenshotKeyCombo(e);
      if (!reason) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        void navigator.clipboard?.writeText?.('').catch(() => undefined);
      } catch {
        // ignore clipboard denial
      }
      triggerPrivacyCaptureShield(reason);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (displayMediaPickerOpenRef.current || isScreenSharingRef.current) return;
        triggerPrivacyCaptureShield('App backgrounded / notification or record shade opened');
      } else if (document.visibilityState === 'visible') {
        setPrivacyCurtainCanDismiss(true);
      }
    };

    const handleWindowBlur = () => {
      if (
        displayMediaPickerOpenRef.current ||
        isScreenSharingRef.current ||
        phaseRef.current !== 'connected'
      ) {
        return;
      }
      triggerPrivacyCaptureShield('Window lost focus / notification shade or screen recorder opened');
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        setPrivacyCurtainCanDismiss(true);
      }
    };

    const handleEnterPipAttempt = (e: Event) => {
      e.preventDefault();
      if (document.pictureInPictureElement) {
        void document.exitPictureInPicture().catch(() => undefined);
      }
      triggerPrivacyCaptureShield('Picture-in-Picture capture attempt blocked');
    };

    window.addEventListener('keydown', handleKeyCaptureAttempt, true);
    window.addEventListener('keyup', handleKeyCaptureAttempt, true);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (phase === 'connected') {
      window.addEventListener('blur', handleWindowBlur);
    }
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('enterpictureinpicture', handleEnterPipAttempt, true);

    return () => {
      window.removeEventListener('keydown', handleKeyCaptureAttempt, true);
      window.removeEventListener('keyup', handleKeyCaptureAttempt, true);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (phase === 'connected') {
        window.removeEventListener('blur', handleWindowBlur);
      }
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('enterpictureinpicture', handleEnterPipAttempt, true);
    };
  }, [callType, phase, triggerPrivacyCaptureShield]);

  const terminateForConnectionLost = useCallback(() => {
    if (closedRef.current) return;
    pauseCallTimer();
    const dur = getCurrentDurationSeconds();
    if (dur > 0) {
      recordHistoryOnce(formatCompletedCallBubble(callType, dur));
    }
    const endPayload = {
      senderId: currentUserRef.current.id,
      reason: 'connection_lost',
      durationSeconds: dur,
      historyRecorded: true,
    };
    void sendRoomSignal('call_ended', endPayload);
    void sendRoomSignal('end', endPayload);
    finalizeAndClose('Call Ended · Connection Lost');
  }, [
    callType,
    finalizeAndClose,
    getCurrentDurationSeconds,
    pauseCallTimer,
    recordHistoryOnce,
    sendRoomSignal,
  ]);

  const enterReconnectingState = useCallback(() => {
    // Only show "Reconnecting..." after media/ICE has actually connected at least once
    if (
      closedRef.current ||
      !hasMediaConnectedRef.current ||
      phaseRef.current !== 'connected'
    ) {
      return;
    }
    if (!isReconnectingRef.current) {
      isReconnectingRef.current = true;
      pauseCallTimer();
      setIsReconnecting(true);
    }
    if (reconnectingAutoEndTimerRef.current === null) {
      reconnectingAutoEndTimerRef.current = window.setTimeout(() => {
        reconnectingAutoEndTimerRef.current = null;
        if (!closedRef.current && isReconnectingRef.current) {
          terminateForConnectionLost();
        }
      }, CALL_RECONNECT_MAX_MS);
    }
  }, [pauseCallTimer, terminateForConnectionLost]);

  const exitReconnectingState = useCallback(() => {
    if (reconnectingAutoEndTimerRef.current !== null) {
      window.clearTimeout(reconnectingAutoEndTimerRef.current);
      reconnectingAutoEndTimerRef.current = null;
    }
    if (isReconnectingRef.current) {
      isReconnectingRef.current = false;
      setIsReconnecting(false);
      resumeCallTimer();
    }
  }, [resumeCallTimer]);

  const ensureLocalTracksAdded = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const senders = pc.getSenders();
    const senderMode = isScreenSharingRef.current ? 'screen' : 'camera';
    let hasVideoTrack = false;
    for (const track of stream.getTracks()) {
      if (track.kind === 'video') {
        hasVideoTrack = true;
        applyNativeVideoTrackHint(track, senderMode);
      }
      const alreadyAdded = senders.some((s) => s.track?.id === track.id);
      if (!alreadyAdded) {
        pc.addTrack(track, stream);
      }
    }
    if (hasVideoTrack) {
      void applyAdaptiveVideoSenderParameters(
        pc,
        senderMode,
        videoQualityModeRef.current
      );
    }
  }, []);

  const attemptIceRestart = useCallback(
    async (pc: RTCPeerConnection, reason: 'disconnected' | 'failed') => {
      if (closedRef.current || pcRef.current !== pc) return;
      const now = Date.now();
      if (
        iceRestartAttemptsRef.current >= 3 ||
        now - lastIceRestartAtRef.current < 4000
      ) {
        return;
      }
      iceRestartAttemptsRef.current += 1;
      lastIceRestartAtRef.current = now;

      try {
        pc.restartIce?.();
      } catch {
        // ignore if unsupported
      }

      if (direction === 'outgoing') {
        if (
          pc.signalingState !== 'stable' ||
          makingOfferRef.current ||
          applyingOfferRef.current
        ) {
          return;
        }
        makingOfferRef.current = true;
        try {
          ensureLocalTracksAdded(pc);
          const restartOffer = await pc.createOffer({ iceRestart: true });
          if (closedRef.current || pcRef.current !== pc || pc.signalingState !== 'stable') {
            return;
          }
          await pc.setLocalDescription(restartOffer);
          const sentAt = Date.now();
          signalSeqRef.current += 1;
          const restartOfferId = createCallSignalId(
            callId,
            'offer',
            signalSeqRef.current,
            sentAt
          );
          activeOfferIdRef.current = restartOfferId;
          const restartOfferPayload: RTCSessionDescriptionInit = {
            type: restartOffer.type,
            sdp: restartOffer.sdp,
          };
          lastOfferSdpRef.current = restartOfferPayload;
          lastOfferSentAtRef.current = sentAt;
          answerReceivedRef.current = false;
          await sendRoomSignal('offer', {
            type: 'offer',
            offerId: restartOfferId,
            sentAt,
            senderId: currentUserRef.current.id,
            sdp: restartOfferPayload,
            iceRestart: true,
          });
        } catch {
          // ignore transient renegotiation errors
        } finally {
          makingOfferRef.current = false;
        }
      } else {
        await sendRoomSignal('ice-restart-request', {
          senderId: currentUserRef.current.id,
          sentAt: Date.now(),
          reason,
        });
      }
    },
    [callId, direction, ensureLocalTracksAdded, sendRoomSignal]
  );

  const createConfiguredPeerConnection = useCallback(() => {
    // Guarantee only ONE active RTCPeerConnection per call
    if (pcRef.current && pcRef.current.signalingState !== 'closed') {
      ensureLocalTracksAdded(pcRef.current);
      return pcRef.current;
    }

    const pc = new RTCPeerConnection({
      iceServers: FREE_STUN_ICE_SERVERS,
      iceCandidatePoolSize: 8,
    });

    const remoteTracks = new Map<string, MediaStreamTrack>();
    const syncSnapshotFromRemoteTracks = () => {
      const liveTracks = Array.from(remoteTracks.values()).filter(
        (t) => t.readyState !== 'ended'
      );
      const snapshot = new MediaStream(liveTracks);
      attachRemoteStreamToElements(snapshot);
    };

    const markConnected = () => {
      stopReceiverReadyRetry();
      stopOfferRetry();
      stopAnswerRetry();
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (ringBroadcastIntervalRef.current !== null) {
        window.clearInterval(ringBroadcastIntervalRef.current);
        ringBroadcastIntervalRef.current = null;
      }
      if (initialIceTimeoutRef.current !== null) {
        window.clearTimeout(initialIceTimeoutRef.current);
        initialIceTimeoutRef.current = null;
      }
      if (initialIceRestartTimerRef.current !== null) {
        window.clearTimeout(initialIceRestartTimerRef.current);
        initialIceRestartTimerRef.current = null;
      }
      if (iceRestartTimerRef.current !== null) {
        window.clearTimeout(iceRestartTimerRef.current);
        iceRestartTimerRef.current = null;
      }
      iceRestartAttemptsRef.current = 0;
      hasMediaConnectedRef.current = true;

      const isFirstConnect = phaseRef.current !== 'connected';
      if (isFirstConnect) {
        stopRingtone();
        if (!connectedAtRef.current) {
          connectedAtRef.current = Date.now();
        }
        lastPeerHeartbeatRef.current = Date.now();
        activeTickAnchorRef.current = Date.now();
        setControlsVisible(true);
        updatePhaseTracked('connected');
        void persistCallTablePatch({ status: 'connected' });
        void sendRoomSignal('call_heartbeat', {
          senderId: currentUserRef.current.id,
          sentAt: Date.now(),
        });
      }

      // Clear Reconnecting state immediately whenever ICE/media is connected
      exitReconnectingState();
      syncAllMediaElements(true);
      void applyAdaptiveVideoSenderParameters(
        pc,
        isScreenSharingRef.current ? 'screen' : 'camera',
        videoQualityModeRef.current
      );
    };

    // Attach ICE & Track listeners immediately upon creating RTCPeerConnection
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const candJson = ev.candidate.toJSON();
        const key = buildIceCandidateKey(candJson);
        if (!seenLocalIceKeysRef.current.has(key)) {
          seenLocalIceKeysRef.current.add(key);
          localIceAllForDbRef.current.push(candJson);
          scheduleLocalIceDbFlush();
        }
        if (direction === 'outgoing' && !answerReceivedRef.current) {
          pendingLocalIceRef.current.push(candJson);
        } else if (direction === 'incoming' && !hasMediaConnectedRef.current) {
          pendingOutgoingReceiverIceRef.current.push(candJson);
        }
        void sendRoomSignal('ice-candidate', {
          senderId: currentUserRef.current.id,
          sentAt: Date.now(),
          candidate: candJson,
        });
      }
    };

    pc.ontrack = (ev) => {
      const incomingStream = ev.streams?.[0];
      const tracksToRegister = incomingStream
        ? incomingStream.getTracks()
        : ev.track
          ? [ev.track]
          : [];

      for (const track of tracksToRegister) {
        if (!remoteTracks.has(track.id)) {
          remoteTracks.set(track.id, track);
          track.onunmute = () => {
            syncSnapshotFromRemoteTracks();
          };
          track.onended = () => {
            remoteTracks.delete(track.id);
            syncSnapshotFromRemoteTracks();
          };
        }
      }

      if (ev.track && !remoteTracks.has(ev.track.id)) {
        remoteTracks.set(ev.track.id, ev.track);
      }

      syncSnapshotFromRemoteTracks();
      syncAllMediaElements(true);
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') {
        markConnected();
      } else if (st === 'failed') {
        if (hasMediaConnectedRef.current) {
          enterReconnectingState();
        }
        void attemptIceRestart(pc, 'failed');
      } else if (st === 'disconnected' && hasMediaConnectedRef.current) {
        enterReconnectingState();
      }
    };

    pc.oniceconnectionstatechange = () => {
      const ice = pc.iceConnectionState;
      if (ice === 'connected' || ice === 'completed') {
        markConnected();
      } else if (ice === 'failed') {
        if (hasMediaConnectedRef.current) {
          enterReconnectingState();
        }
        void attemptIceRestart(pc, 'failed');
      } else if (
        ice === 'disconnected' &&
        (hasMediaConnectedRef.current || phaseRef.current === 'connecting')
      ) {
        if (hasMediaConnectedRef.current) {
          enterReconnectingState();
        }
        if (iceRestartTimerRef.current === null) {
          iceRestartTimerRef.current = window.setTimeout(() => {
            iceRestartTimerRef.current = null;
            if (
              !closedRef.current &&
              pcRef.current === pc &&
              (pc.iceConnectionState === 'disconnected' ||
                pc.iceConnectionState === 'failed')
            ) {
              void attemptIceRestart(pc, 'disconnected');
            }
          }, 3000);
        }
      }
    };

    // Add local audio + video tracks BEFORE any createOffer / createAnswer
    remoteStreamRef.current = new MediaStream();
    ensureLocalTracksAdded(pc);

    pcRef.current = pc;
    return pc;
  }, [
    attachRemoteStreamToElements,
    attemptIceRestart,
    direction,
    ensureLocalTracksAdded,
    enterReconnectingState,
    exitReconnectingState,
    persistCallTablePatch,
    scheduleLocalIceDbFlush,
    sendRoomSignal,
    stopAnswerRetry,
    stopOfferRetry,
    stopReceiverReadyRetry,
    stopRingtone,
    syncAllMediaElements,
    updatePhaseTracked,
  ]);

  const flushPendingIceCandidates = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingIceRef.current.length === 0) return;
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE candidate errors
      }
    }
  }, []);

  const addRemoteIceCandidateDeduped = useCallback(
    async (cand: RTCIceCandidateInit) => {
      if (!cand || closedRef.current) return;
      const key = buildIceCandidateKey(cand);
      if (seenRemoteIceKeysRef.current.has(key)) return;
      seenRemoteIceKeysRef.current.add(key);
      const pc = pcRef.current;
      if (pc && pc.remoteDescription && pc.remoteDescription.type) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // ignore bad candidate
        }
      } else {
        pendingIceRef.current.push(cand);
      }
    },
    []
  );

  // Start ringtone depending on ringing phase (swapping to gentle waiting tone if peer is on another call).
  // On native Android APK, KeepAliveForegroundService plays the looping system ringtone + vibration during incoming_ringing.
  useEffect(() => {
    if (phase === 'incoming_ringing') {
      stopRingtone();
      if (!isNativeAndroidApk() || !nativeRingtoneActiveRef.current) {
        stopRingtoneRef.current = startCallRingtone('incoming');
      }
    } else if (phase === 'outgoing_ringing') {
      stopRingtone();
      stopRingtoneRef.current = isPeerBusyWaiting
        ? startCallWaitingRingbackTone()
        : startCallRingtone('outgoing');
    } else {
      stopRingtone();
    }
    return () => {
      stopRingtone();
    };
  }, [phase, isPeerBusyWaiting, stopRingtone]);

  // Gentle 2-beep Web Audio call-waiting chime while a 2nd caller is waiting (never touches active mic/Bluetooth)
  useEffect(() => {
    if (!waitingCall) return;
    const stopWaitingBeep = startCallWaitingBeepLoop();
    return () => {
      stopWaitingBeep();
    };
  }, [waitingCall?.callId]);

  // Incoming ring safety auto-dismiss (47s buffer) if caller drops offline before sending cancel_call/end
  useEffect(() => {
    if (direction !== 'incoming' || phase !== 'incoming_ringing') {
      if (incomingRingTimeoutRef.current !== null) {
        window.clearTimeout(incomingRingTimeoutRef.current);
        incomingRingTimeoutRef.current = null;
      }
      return;
    }

    if (incomingRingTimeoutRef.current !== null) {
      window.clearTimeout(incomingRingTimeoutRef.current);
    }
    incomingRingTimeoutRef.current = window.setTimeout(() => {
      incomingRingTimeoutRef.current = null;
      if (!closedRef.current && phaseRef.current === 'incoming_ringing') {
        stopRingtone();
        void dismissCallNotificationInSw(callId);
        onIncomingCallUnansweredRef.current?.(
          peerRef.current.id,
          callId,
          'timeout'
        );
        finalizeAndClose(
          `Missed ${callType} call from ${peerRef.current.full_name}.`
        );
      }
    }, CALL_INCOMING_AUTO_DISMISS_MS);

    return () => {
      if (incomingRingTimeoutRef.current !== null) {
        window.clearTimeout(incomingRingTimeoutRef.current);
        incomingRingTimeoutRef.current = null;
      }
    };
  }, [direction, phase, callId, callType, stopRingtone, finalizeAndClose]);

  // Give initial WebRTC ICE negotiation 25s with an automatic 10s mid-handshake ICE restart nudge on mobile 3G/4G/5G
  useEffect(() => {
    if (phase !== 'connecting' || hasMediaConnectedRef.current) {
      if (initialIceTimeoutRef.current !== null) {
        window.clearTimeout(initialIceTimeoutRef.current);
        initialIceTimeoutRef.current = null;
      }
      if (initialIceRestartTimerRef.current !== null) {
        window.clearTimeout(initialIceRestartTimerRef.current);
        initialIceRestartTimerRef.current = null;
      }
      return;
    }

    if (initialIceRestartTimerRef.current !== null) {
      window.clearTimeout(initialIceRestartTimerRef.current);
    }
    initialIceRestartTimerRef.current = window.setTimeout(() => {
      initialIceRestartTimerRef.current = null;
      const pc = pcRef.current;
      if (
        !closedRef.current &&
        phaseRef.current === 'connecting' &&
        !hasMediaConnectedRef.current &&
        pc &&
        pc.iceConnectionState !== 'connected' &&
        pc.iceConnectionState !== 'completed'
      ) {
        if (pc.iceConnectionState === 'checking') {
          // Do not interrupt active TURN/STUN probing at 10s; extend fallback nudge to 14s total
          initialIceRestartTimerRef.current = window.setTimeout(() => {
            initialIceRestartTimerRef.current = null;
            const currentPc = pcRef.current;
            if (
              !closedRef.current &&
              phaseRef.current === 'connecting' &&
              !hasMediaConnectedRef.current &&
              currentPc &&
              currentPc.iceConnectionState !== 'connected' &&
              currentPc.iceConnectionState !== 'completed'
            ) {
              void attemptIceRestart(
                currentPc,
                currentPc.iceConnectionState === 'failed' ? 'failed' : 'disconnected'
              );
            }
          }, 6_000);
        } else {
          void attemptIceRestart(
            pc,
            pc.iceConnectionState === 'failed' ? 'failed' : 'disconnected'
          );
        }
      }
    }, 8_000);

    if (initialIceTimeoutRef.current !== null) {
      window.clearTimeout(initialIceTimeoutRef.current);
    }
    initialIceTimeoutRef.current = window.setTimeout(() => {
      initialIceTimeoutRef.current = null;
      if (
        !closedRef.current &&
        phaseRef.current === 'connecting' &&
        !hasMediaConnectedRef.current
      ) {
        finalizeAndClose(
          'Could not connect media on mobile network. Please try again.'
        );
      }
    }, CALL_INITIAL_ICE_TIMEOUT_MS);

    return () => {
      if (initialIceRestartTimerRef.current !== null) {
        window.clearTimeout(initialIceRestartTimerRef.current);
        initialIceRestartTimerRef.current = null;
      }
      if (initialIceTimeoutRef.current !== null) {
        window.clearTimeout(initialIceTimeoutRef.current);
        initialIceTimeoutRef.current = null;
      }
    };
  }, [phase, attemptIceRestart, finalizeAndClose]);

  // Live call duration ticker + keepalive heartbeat + WebRTC ICE-only liveness monitor
  useEffect(() => {
    if (phase !== 'connected') return;
    if (!connectedAtRef.current) {
      connectedAtRef.current = Date.now();
    }
    if (!lastPeerHeartbeatRef.current) {
      lastPeerHeartbeatRef.current = Date.now();
    }
    if (!isReconnectingRef.current && activeTickAnchorRef.current === null) {
      activeTickAnchorRef.current = Date.now();
    }

    const displayTimer = window.setInterval(() => {
      if (closedRef.current) return;
      if (!isReconnectingRef.current && activeTickAnchorRef.current !== null) {
        const totalMs =
          accumulatedConnectedMsRef.current +
          Math.max(0, Date.now() - activeTickAnchorRef.current);
        setElapsedSeconds(Math.floor(totalMs / 1000));
      }
    }, 250);

    const heartbeatSender = window.setInterval(() => {
      if (closedRef.current || phaseRef.current !== 'connected') return;
      void sendRoomSignal('call_heartbeat', {
        senderId: currentUserRef.current.id,
        sentAt: Date.now(),
      });
    }, CALL_HEARTBEAT_INTERVAL_MS);

    const livenessWatchdog = window.setInterval(() => {
      if (closedRef.current || phaseRef.current !== 'connected') return;
      const pc = pcRef.current;
      const iceState = pc?.iceConnectionState;
      const iceBad = iceState === 'disconnected' || iceState === 'failed';

      // Never terminate or pause timer because of Realtime heartbeat lag — only monitor actual WebRTC ICE state
      if (hasMediaConnectedRef.current && iceBad) {
        enterReconnectingState();
      } else if (
        isReconnectingRef.current &&
        !iceBad &&
        (iceState === 'connected' ||
          iceState === 'completed' ||
          pc?.connectionState === 'connected')
      ) {
        exitReconnectingState();
      }
    }, 1000);

    return () => {
      window.clearInterval(displayTimer);
      window.clearInterval(heartbeatSender);
      window.clearInterval(livenessWatchdog);
    };
  }, [
    phase,
    sendRoomSignal,
    enterReconnectingState,
    exitReconnectingState,
  ]);

  // Automatic Bluetooth & audio input/output switching on devicechange
  const switchAudioDevicesIfNeeded = useCallback(
    async (announceChanges: boolean) => {
      if (closedRef.current || phaseRef.current === 'incoming_ringing') return;

      const {
        audioOutputs,
        audioInputs,
        newlyConnectedOutput,
        newlyConnectedInput,
        preferredOutputId,
        preferredInputId,
        bluetoothDeviceLabel,
        routingSignature,
      } = await detectPreferredAudioDevices(
        seenAudioOutputIdsRef.current,
        seenAudioInputIdsRef.current
      );

      seenAudioOutputIdsRef.current = new Set(audioOutputs.map((d) => d.deviceId));
      seenAudioInputIdsRef.current = new Set(audioInputs.map((d) => d.deviceId));
      setAvailableAudioOutputs(audioOutputs);

      // Clear manual speaker override if a brand-new Bluetooth/external output just connected mid-call
      if (announceChanges && newlyConnectedOutput) {
        manualOutputOverrideIdRef.current = null;
      }

      const activeManualOutput =
        manualOutputOverrideIdRef.current &&
        audioOutputs.some((d) => d.deviceId === manualOutputOverrideIdRef.current)
          ? manualOutputOverrideIdRef.current
          : null;
      if (manualOutputOverrideIdRef.current && !activeManualOutput) {
        manualOutputOverrideIdRef.current = null;
      }

      const targetOutputId =
        activeManualOutput || newlyConnectedOutput?.deviceId || preferredOutputId;

      preferredOutputSinkIdRef.current = targetOutputId || null;
      setSelectedAudioOutputId(targetOutputId || null);

      if (remoteAudioRef.current && targetOutputId) {
        await applyAudioOutputSink(remoteAudioRef.current, targetOutputId);
      }

      if (
        announceChanges &&
        lastAudioRoutingSignatureRef.current === routingSignature
      ) {
        return;
      }
      lastAudioRoutingSignatureRef.current = routingSignature;

      const localStream = localStreamRef.current;
      if (localStream) {
        const currentAudioTrack = localStream.getAudioTracks()[0] || null;
        const currentDeviceId = currentAudioTrack?.getSettings?.().deviceId;
        const targetInputId = newlyConnectedInput?.deviceId || preferredInputId;
        const bluetoothJustDropped =
          announceChanges && wasUsingBluetoothRef.current && !bluetoothDeviceLabel;

        // On initial mount (announceChanges === false), avoid racing createOffer unless the mic track ended
        const shouldReplaceMic =
          !currentAudioTrack ||
          currentAudioTrack.readyState === 'ended' ||
          (announceChanges &&
            (Boolean(newlyConnectedInput && currentDeviceId !== newlyConnectedInput.deviceId) ||
              Boolean(targetInputId && currentDeviceId !== targetInputId) ||
              bluetoothJustDropped));

        if (shouldReplaceMic) {
          const freshAudioTrack = await reacquireActiveAudioTrack(targetInputId);
          if (freshAudioTrack && !closedRef.current) {
            freshAudioTrack.enabled = !micMutedRef.current;

            const pc = pcRef.current;
            if (pc) {
              const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
              const audioSender = pc
                .getSenders()
                .find(
                  (s) =>
                    s.track?.kind === 'audio' ||
                    (!s.track &&
                      transceivers.some(
                        (tr) => tr.sender === s && tr.receiver.track?.kind === 'audio'
                      ))
                );
              if (audioSender) {
                await audioSender.replaceTrack(freshAudioTrack).catch(() => undefined);
              } else {
                pc.addTrack(freshAudioTrack, localStream);
              }
            }

            localStream.getAudioTracks().forEach((oldTrack) => {
              if (oldTrack.id !== freshAudioTrack.id) {
                localStream.removeTrack(oldTrack);
                try {
                  oldTrack.stop();
                } catch {
                  // ignore
                }
              }
            });
            if (
              !localStream
                .getAudioTracks()
                .some((t) => t.id === freshAudioTrack.id)
            ) {
              localStream.addTrack(freshAudioTrack);
            }
          } else if (freshAudioTrack) {
            freshAudioTrack.stop();
          }
        }
      }

      const activeOutputOption = audioOutputs.find(
        (d) => d.deviceId === targetOutputId
      );
      const isNowBluetooth = Boolean(
        bluetoothDeviceLabel ||
          activeOutputOption?.isBluetooth ||
          (newlyConnectedOutput && !newlyConnectedOutput.isDefault)
      );
      const activeBtLabel =
        bluetoothDeviceLabel ||
        (activeOutputOption?.isBluetooth ? activeOutputOption.label : null) ||
        newlyConnectedOutput?.label ||
        'Bluetooth audio';

      if (announceChanges) {
        if (isNowBluetooth && !wasUsingBluetoothRef.current) {
          onNotifyToastRef.current(`Audio switched to ${activeBtLabel}`);
        } else if (!isNowBluetooth && wasUsingBluetoothRef.current) {
          onNotifyToastRef.current(
            'Bluetooth disconnected · Switched to phone audio'
          );
        }
      }
      wasUsingBluetoothRef.current = isNowBluetooth;
    },
    []
  );

  const handleSelectNativeAudioRoute = async (speaker: boolean) => {
    if (switchingAudioOutput) return;
    setSwitchingAudioOutput(true);
    setMoreMenuOpen(false);
    try {
      nativeSpeakerOnRef.current = speaker;
      setNativeSpeakerOn(speaker);
      await setNativeCallAudioRoute(speaker);
      onNotifyToast(`Audio output: ${speaker ? 'Speaker' : 'Phone Earpiece'}`);
    } finally {
      setSwitchingAudioOutput(false);
      if (canAutoHideControls) {
        setControlsVisible(true);
        scheduleControlsAutoHide();
      }
    }
  };

  const handleSelectAudioOutput = async (option: AudioDeviceOption) => {
    if (switchingAudioOutput) return;
    setSwitchingAudioOutput(true);
    setMoreMenuOpen(false);
    try {
      manualOutputOverrideIdRef.current = option.deviceId;
      preferredOutputSinkIdRef.current = option.deviceId;
      setSelectedAudioOutputId(option.deviceId);
      const applied = await applyAudioOutputSink(
        remoteAudioRef.current,
        option.deviceId
      );
      if (applied) {
        onNotifyToast(`Audio output: ${option.label}`);
      } else {
        onNotifyToast('Audio output is managed by your device settings.');
      }
    } finally {
      setSwitchingAudioOutput(false);
      if (canAutoHideControls) {
        setControlsVisible(true);
        scheduleControlsAutoHide();
      }
    }
  };

  useEffect(() => {
    if (
      phase === 'incoming_ringing' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices
    ) {
      return;
    }

    // Apply initial preferred output sink / routing when call becomes active
    void switchAudioDevicesIfNeeded(false);

    const handleDeviceChange = () => {
      if (deviceSwitchTimerRef.current !== null) {
        window.clearTimeout(deviceSwitchTimerRef.current);
      }
      deviceSwitchTimerRef.current = window.setTimeout(() => {
        deviceSwitchTimerRef.current = null;
        void switchAudioDevicesIfNeeded(true);
      }, 350);
    };

    const mediaDevices = navigator.mediaDevices;
    if (typeof mediaDevices.addEventListener === 'function') {
      mediaDevices.addEventListener('devicechange', handleDeviceChange);
    } else {
      mediaDevices.ondevicechange = handleDeviceChange;
    }

    return () => {
      if (deviceSwitchTimerRef.current !== null) {
        window.clearTimeout(deviceSwitchTimerRef.current);
        deviceSwitchTimerRef.current = null;
      }
      if (typeof mediaDevices.removeEventListener === 'function') {
        mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      } else if (mediaDevices.ondevicechange === handleDeviceChange) {
        mediaDevices.ondevicechange = null;
      }
    };
  }, [phase, switchAudioDevicesIfNeeded]);

  // Request screen WakeLock during active & ringing calls & re-acquire when returning to foreground
  useEffect(() => {
    let cancelled = false;

    const acquireWakeLock = async () => {
      if (cancelled || closedRef.current) return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      const sentinel = await requestScreenWakeLock();
      if (cancelled || closedRef.current) {
        if (sentinel) {
          void sentinel.release().catch(() => undefined);
        }
        return;
      }
      wakeLockRef.current = sentinel;
    };

    void acquireWakeLock();

    const handleVisibilityRestore = () => {
      if (document.visibilityState === 'visible' && !closedRef.current) {
        void acquireWakeLock();
        if (phaseRef.current === 'connected') {
          void sendRoomSignal('call_heartbeat', {
            senderId: currentUserRef.current.id,
            sentAt: Date.now(),
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityRestore);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityRestore);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => undefined);
        wakeLockRef.current = null;
      }
    };
  }, [phase, sendRoomSignal]);

  // Native Android KeepAliveForegroundService + AudioFocus + Lock-Screen Ringtone + MediaSession for calls
  // Note: Do NOT stop the foreground service on phase changes (only on unmount below) to avoid dropping AudioFocus mid-handshake.
  useEffect(() => {
    let cancelled = false;
    const isIncomingRinging = phase === 'incoming_ringing';
    const isRinging = isIncomingRinging || phase === 'outgoing_ringing';
    const subtitle = isIncomingRinging
      ? `Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call`
      : phase === 'outgoing_ringing'
        ? `Ringing ${peer.full_name}...`
        : phase === 'connecting' || isReconnecting
          ? `Connecting ${callType === 'video' ? 'video' : 'voice'} call...`
          : `${callType === 'video' ? 'Video' : 'Voice'} call active`;

    void setNativeBackgroundSession({
      active: true,
      mode: 'call',
      title: peer.full_name,
      subtitle,
      callType,
      callId: session.callId,
      callerId: peer.id,
      callerAvatar: peer.avatar_url || undefined,
      ringing: isRinging,
      incomingRinging: isIncomingRinging,
      speaker: nativeSpeakerOnRef.current,
    }).then((res) => {
      if (cancelled) return;
      if (isIncomingRinging && res.nativeRingtoneActive) {
        nativeRingtoneActiveRef.current = true;
        // Stop duplicate Web Audio incoming ringtone now that native Android looping ringtone is active
        stopRingtone();
      } else if (!isIncomingRinging) {
        nativeRingtoneActiveRef.current = false;
      }
    });

    if (!isIncomingRinging && isNativeAndroidApk()) {
      void setNativeCallAudioRoute(nativeSpeakerOnRef.current);
    }

    if (
      typeof navigator !== 'undefined' &&
      'mediaSession' in navigator &&
      navigator.mediaSession
    ) {
      try {
        navigator.mediaSession.playbackState = 'playing';
        if (typeof MediaMetadata !== 'undefined') {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: peer.full_name,
            artist: subtitle,
            album: 'Family Deen Chat · Call',
          });
        }
      } catch {
        // ignore MediaSession errors
      }
    }

    return () => {
      cancelled = true;
    };
  }, [
    callType,
    isReconnecting,
    peer.avatar_url,
    peer.full_name,
    peer.id,
    phase,
    session.callId,
    stopRingtone,
  ]);

  // Stop native KeepAliveForegroundService + clear MediaSession strictly when the call overlay unmounts
  useEffect(() => {
    return () => {
      nativeRingtoneActiveRef.current = false;
      if (nativeScreenShareRef.current) {
        const activeNativeShare = nativeScreenShareRef.current;
        nativeScreenShareRef.current = null;
        void activeNativeShare.stop().catch(() => undefined);
      } else if (isScreenSharingRef.current) {
        void stopNativeScreenShare();
      }
      void setNativeBackgroundSession({
        active: false,
        mode: 'call',
        ringing: false,
        incomingRinging: false,
      });
      if (
        typeof navigator !== 'undefined' &&
        'mediaSession' in navigator &&
        navigator.mediaSession
      ) {
        try {
          navigator.mediaSession.playbackState = 'none';
          navigator.mediaSession.metadata = null;
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  // Only signal call_ended on actual tab/app close (beforeunload), NOT pagehide or visibilitychange
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAppUnload = () => {
      if (closedRef.current) return;
      const isRinging =
        direction === 'outgoing' && phaseRef.current === 'outgoing_ringing';
      const dur = getCurrentDurationSeconds();
      if (isRinging && outgoingInboxRef.current) {
        void outgoingInboxRef.current
          .send({
            type: 'broadcast',
            event: 'cancel_call',
            payload: { callId, reason: 'cancelled' },
          })
          .catch(() => undefined);
      }
      const exitPayload = {
        senderId: currentUserRef.current.id,
        reason: isRinging ? 'cancelled' : 'connection_lost',
        durationSeconds: dur,
        historyRecorded: false,
      };
      void sendRoomSignal('call_ended', exitPayload);
      void sendRoomSignal('end', exitPayload);
    };

    window.addEventListener('beforeunload', handleAppUnload);
    return () => {
      window.removeEventListener('beforeunload', handleAppUnload);
    };
  }, [callId, direction, getCurrentDurationSeconds, sendRoomSignal]);

  // Attach initial local stream if caller
  useEffect(() => {
    if (initialLocalStream && callType === 'video') {
      attachLocalStreamToVideo(initialLocalStream);
    }
  }, [initialLocalStream, callType, attachLocalStreamToVideo]);

  // Track foreground visibility for safe auto-accept getUserMedia execution
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    const syncVisibility = () => {
      setIsPageVisible(document.visibilityState === 'visible');
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
    };
  }, []);

  // Dedicated per-call Supabase Realtime signaling channel (`call-room:${callId}`)
  // Using unique `callId` guarantees Call #2/#3 NEVER collide with Call #1's async removeChannel() teardown.
  useEffect(() => {
    closedRef.current = false;
    roomSubscribedRef.current = false;
    outgoingInboxSubscribedRef.current = false;
    callSessionStartedAtRef.current = Date.now();
    signalSeqRef.current = 0;
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    applyingOfferRef.current = false;
    offerInFlightRef.current = false;
    prepareOfferPromiseRef.current = null;
    offerReceivedRef.current = false;
    answerReceivedRef.current = false;
    activeOfferIdRef.current = '';
    activeAnswerIdRef.current = '';
    activeAnswerForOfferIdRef.current = '';
    activeRenegotiateOfferIdRef.current = '';
    lastOfferSdpRef.current = null;
    lastAnswerSdpRef.current = null;
    lastAppliedOfferSdpStrRef.current = '';
    lastAppliedRenegotiateOfferSdpRef.current = '';
    lastOfferSentAtRef.current = 0;
    pendingIncomingOfferRef.current = null;
    pendingIncomingOfferMetaRef.current = null;
    pendingIceRef.current = [];
    pendingLocalIceRef.current = [];
    pendingOutgoingReceiverIceRef.current = [];
    localIceAllForDbRef.current = [];
    seenRemoteIceKeysRef.current.clear();
    seenLocalIceKeysRef.current.clear();
    seenOfferIdsRef.current.clear();
    seenAnswerIdsRef.current.clear();
    seenRenegotiateOfferIdsRef.current.clear();
    seenRenegotiateAnswerIdsRef.current.clear();
    setRoomSubscribed(false);

    const roomChannel = supabase.channel(`call-room:${callId}`, {
      config: { broadcast: { self: false } },
    });
    roomChannelRef.current = roomChannel;

    let inboxChannel: ReturnType<typeof supabase.channel> | null = null;
    if (direction === 'outgoing') {
      inboxChannel = supabase.channel(`call-inbox:${peer.id}`, {
        config: { broadcast: { self: false } },
      });
      outgoingInboxRef.current = inboxChannel;
    }

    const sendIncomingInviteToPeerInbox = () => {
      if (!inboxChannel || phaseRef.current !== 'outgoing_ringing' || closedRef.current) {
        return;
      }
      const cu = currentUserRef.current;
      const invitePayload: IncomingCallInvitePayload = {
        callId,
        roomId,
        callerId: cu.id,
        callerName: cu.full_name,
        callerAvatar: cu.avatar_url,
        callerRelation: cu.family_relation,
        callerCustomTitle: cu.custom_title,
        callType,
        sentAt: Date.now(),
      };
      void sendRealtimeBroadcastReliable(
        inboxChannel as unknown as Parameters<typeof sendRealtimeBroadcastReliable>[0],
        'incoming_call',
        invitePayload as unknown as Record<string, unknown>,
        {
          isSubscribed: outgoingInboxSubscribedRef.current,
          preferHttpAlso: !outgoingInboxSubscribedRef.current,
        }
      ).catch(() => undefined);
    };

    const stopOutgoingRingTimers = () => {
      stopRingtone();
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      if (ringBroadcastIntervalRef.current !== null) {
        window.clearInterval(ringBroadcastIntervalRef.current);
        ringBroadcastIntervalRef.current = null;
      }
      outgoingInboxSubscribedRef.current = false;
      if (outgoingInboxRef.current) {
        const ch = outgoingInboxRef.current;
        outgoingInboxRef.current = null;
        void supabase.removeChannel(ch);
      }
    };

    const ensureCallerStreamReady = async () => {
      const existing = localStreamRef.current;
      const hasAudio = Boolean(
        existing?.getAudioTracks().some((t) => t.readyState === 'live')
      );
      const hasVideo =
        callType === 'voice' ||
        Boolean(existing?.getVideoTracks().some((t) => t.readyState === 'live'));

      if (existing && hasAudio && hasVideo) {
        return;
      }

      const freshStream = await acquireCallMediaStream(
        callType,
        facingModeRef.current,
        videoQualityModeRef.current
      );
      if (closedRef.current) {
        stopMediaStream(freshStream);
        return;
      }
      if (existing && existing !== freshStream) {
        stopMediaStream(existing);
      }
      attachLocalStreamToVideo(freshStream);
    };

    const prepareCallerOffer = async (): Promise<RTCSessionDescriptionInit | null> => {
      if (direction !== 'outgoing' || closedRef.current) {
        return lastOfferSdpRef.current;
      }
      if (lastOfferSdpRef.current) {
        return lastOfferSdpRef.current;
      }
      if (prepareOfferPromiseRef.current) {
        return prepareOfferPromiseRef.current;
      }

      const task = (async () => {
        offerInFlightRef.current = true;
        makingOfferRef.current = true;
        try {
          await ensureCallerStreamReady();
          if (closedRef.current) return null;

          const pc = createConfiguredPeerConnection();
          ensureLocalTracksAdded(pc);
          if (pc.signalingState !== 'stable') {
            if (pc.localDescription?.type === 'offer' && pc.localDescription.sdp) {
              const existingOffer: RTCSessionDescriptionInit = {
                type: pc.localDescription.type,
                sdp: pc.localDescription.sdp,
              };
              lastOfferSdpRef.current = existingOffer;
              return existingOffer;
            }
            return lastOfferSdpRef.current;
          }
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: callType === 'video',
          });
          if (closedRef.current || pc.signalingState !== 'stable') {
            return lastOfferSdpRef.current;
          }
          await pc.setLocalDescription(offer);
          const sentAt = Date.now();
          signalSeqRef.current += 1;
          const offerId = createCallSignalId(
            callId,
            'offer',
            signalSeqRef.current,
            sentAt
          );
          activeOfferIdRef.current = offerId;
          const offerPayload: RTCSessionDescriptionInit = {
            type: offer.type,
            sdp: offer.sdp,
          };
          lastOfferSdpRef.current = offerPayload;

          // Persist offer_sdp in public.calls DB row (when table exists) for instant 1.5s polling pickup
          void persistCallTablePatch({ offer_sdp: offerPayload });

          if (
            !closedRef.current &&
            !answerReceivedRef.current &&
            !pc.remoteDescription &&
            Date.now() - lastOfferSentAtRef.current >= 700
          ) {
            lastOfferSentAtRef.current = sentAt;
            void sendRoomSignal('offer', {
              type: 'offer',
              offerId,
              sentAt,
              senderId: currentUserRef.current.id,
              sdp: offerPayload,
            });
            if (pendingLocalIceRef.current.length > 0) {
              const queued = [...pendingLocalIceRef.current];
              for (const cand of queued) {
                void sendRoomSignal('ice-candidate', {
                  senderId: currentUserRef.current.id,
                  sentAt: Date.now(),
                  candidate: cand,
                });
              }
            }
          }
          return offerPayload;
        } catch (err) {
          finalizeAndClose(
            err instanceof Error
              ? `Could not establish call (${err.message}).`
              : 'Could not establish call connection.'
          );
          return null;
        } finally {
          makingOfferRef.current = false;
          offerInFlightRef.current = false;
          prepareOfferPromiseRef.current = null;
        }
      })();

      prepareOfferPromiseRef.current = task;
      return task;
    };

    const sendCallerOfferAndBufferedIce = async (forceResend = false) => {
      if (
        direction !== 'outgoing' ||
        closedRef.current ||
        answerReceivedRef.current ||
        pcRef.current?.remoteDescription
      ) {
        stopOfferRetry();
        return;
      }
      const offer = lastOfferSdpRef.current || (await prepareCallerOffer());
      if (!offer || closedRef.current || answerReceivedRef.current) return;

      const now = Date.now();
      if (!forceResend && now - lastOfferSentAtRef.current < 800) {
        return;
      }
      lastOfferSentAtRef.current = now;
      if (!activeOfferIdRef.current) {
        signalSeqRef.current += 1;
        activeOfferIdRef.current = createCallSignalId(
          callId,
          'offer',
          signalSeqRef.current,
          now
        );
      }
      void persistCallTablePatch({ offer_sdp: offer });
      await sendRoomSignal(
        'offer',
        {
          type: 'offer',
          offerId: activeOfferIdRef.current,
          sentAt: now,
          senderId: currentUserRef.current.id,
          sdp: offer,
        },
        { preferHttpAlso: true, mirrorToPeerInbox: forceResend }
      );

      if (pendingLocalIceRef.current.length > 0) {
        const queued = [...pendingLocalIceRef.current];
        for (const cand of queued) {
          void sendRoomSignal('ice-candidate', {
            senderId: currentUserRef.current.id,
            sentAt: Date.now(),
            candidate: cand,
          });
        }
      }
    };

    const startCallerOfferRetryLoop = () => {
      if (
        direction !== 'outgoing' ||
        closedRef.current ||
        answerReceivedRef.current ||
        offerRetryIntervalRef.current !== null
      ) {
        return;
      }
      offerRetryIntervalRef.current = window.setInterval(() => {
        if (
          closedRef.current ||
          answerReceivedRef.current ||
          pcRef.current?.remoteDescription
        ) {
          stopOfferRetry();
          return;
        }
        void sendCallerOfferAndBufferedIce(true);
      }, CALL_OFFER_RETRY_MS);
    };

    const startReceiverAnswerRetryLoop = () => {
      if (
        direction !== 'incoming' ||
        closedRef.current ||
        hasMediaConnectedRef.current ||
        answerRetryIntervalRef.current !== null
      ) {
        return;
      }
      answerRetryIntervalRef.current = window.setInterval(() => {
        if (closedRef.current || hasMediaConnectedRef.current) {
          stopAnswerRetry();
          return;
        }
        const ans = lastAnswerSdpRef.current || pcRef.current?.localDescription;
        if (!ans) return;
        const ansPayload: RTCSessionDescriptionInit = {
          type: ans.type,
          sdp: ans.sdp,
        };
        const sentAt = Date.now();
        if (!activeAnswerIdRef.current) {
          signalSeqRef.current += 1;
          activeAnswerIdRef.current = createCallSignalId(
            callId,
            'answer',
            signalSeqRef.current,
            sentAt
          );
        }
        void sendRoomSignal(
          'accept',
          { receiverId: currentUserRef.current.id, sentAt },
          { mirrorToPeerInbox: true }
        );
        void sendRoomSignal(
          'answer',
          {
            type: 'answer',
            answerId: activeAnswerIdRef.current,
            forOfferId: activeAnswerForOfferIdRef.current || undefined,
            sentAt,
            senderId: currentUserRef.current.id,
            sdp: ansPayload,
          },
          { preferHttpAlso: true, mirrorToPeerInbox: true }
        );
        if (pendingOutgoingReceiverIceRef.current.length > 0) {
          const batch = pendingOutgoingReceiverIceRef.current.slice(-15);
          for (const cand of batch) {
            void sendRoomSignal('ice-candidate', {
              senderId: currentUserRef.current.id,
              sentAt: Date.now(),
              candidate: cand,
            });
          }
        }
      }, CALL_ANSWER_RETRY_MS);
    };

    const applyIncomingOfferAndSendAnswer = async (
      offerSdp: RTCSessionDescriptionInit,
      isIceRestart = false,
      offerMeta?: { offerId?: string; sentAt?: number }
    ) => {
      // Caller NEVER applies an incoming initial/ICE-restart `offer` (prevents SSL role collision from self-echo/duplicate retry)
      if (direction === 'outgoing' || closedRef.current) return;

      const sdpSignature = buildSdpSignature(offerSdp);
      if (!sdpSignature) return;
      const incomingOfferId =
        typeof offerMeta?.offerId === 'string' && offerMeta.offerId.trim()
          ? offerMeta.offerId.trim()
          : undefined;

      const existingPc = pcRef.current;
      const preDecision = decideInitialOfferAction({
        direction,
        signalingState: existingPc ? existingPc.signalingState : 'stable',
        isIceRestart,
        offerId: incomingOfferId,
        sdpSignature,
        seenOfferIds: seenOfferIdsRef.current,
        lastAppliedOfferSdpStr: lastAppliedOfferSdpStrRef.current,
        hasCachedAnswer: Boolean(
          lastAnswerSdpRef.current ||
            (existingPc?.localDescription?.type === 'answer' &&
              existingPc.localDescription.sdp)
        ),
        hasLocalDescription: Boolean(existingPc?.localDescription),
        hasRemoteDescription: Boolean(existingPc?.remoteDescription),
        applyingOffer: applyingOfferRef.current,
        makingOffer: makingOfferRef.current,
      });

      if (preDecision === 'ignore') {
        ignoreOfferRef.current = true;
        return;
      }

      if (preDecision === 'resend_cached_answer') {
        const cachedAns: RTCSessionDescriptionInit | null =
          lastAnswerSdpRef.current ||
          (existingPc?.localDescription?.type === 'answer' &&
          existingPc.localDescription.sdp
            ? {
                type: existingPc.localDescription.type,
                sdp: existingPc.localDescription.sdp,
              }
            : null);
        if (cachedAns) {
          lastAnswerSdpRef.current = cachedAns;
          const sentAt = Date.now();
          if (!activeAnswerIdRef.current) {
            signalSeqRef.current += 1;
            activeAnswerIdRef.current = createCallSignalId(
              callId,
              'answer',
              signalSeqRef.current,
              sentAt
            );
          }
          await sendRoomSignal(
            'answer',
            {
              type: 'answer',
              answerId: activeAnswerIdRef.current,
              forOfferId:
                incomingOfferId || activeAnswerForOfferIdRef.current || undefined,
              sentAt,
              senderId: currentUserRef.current.id,
              sdp: cachedAns,
            },
            { preferHttpAlso: true, mirrorToPeerInbox: true }
          );
          startReceiverAnswerRetryLoop();
        }
        return;
      }

      ignoreOfferRef.current = false;
      applyingOfferRef.current = true;
      try {
        const pc = createConfiguredPeerConnection();
        ensureLocalTracksAdded(pc);

        const decision = decideInitialOfferAction({
          direction,
          signalingState: pc.signalingState,
          isIceRestart,
          offerId: incomingOfferId,
          sdpSignature,
          seenOfferIds: seenOfferIdsRef.current,
          lastAppliedOfferSdpStr: lastAppliedOfferSdpStrRef.current,
          hasCachedAnswer: Boolean(
            lastAnswerSdpRef.current ||
              (pc.localDescription?.type === 'answer' && pc.localDescription.sdp)
          ),
          hasLocalDescription: Boolean(pc.localDescription),
          hasRemoteDescription: Boolean(pc.remoteDescription),
          applyingOffer: false,
          makingOffer: makingOfferRef.current,
        });

        if (decision === 'ignore') {
          ignoreOfferRef.current = true;
          return;
        }
        if (decision === 'resend_cached_answer') {
          const existingAns: RTCSessionDescriptionInit | null =
            lastAnswerSdpRef.current ||
            (pc.localDescription
              ? {
                  type: pc.localDescription.type,
                  sdp: pc.localDescription.sdp,
                }
              : null);
          if (existingAns) {
            lastAnswerSdpRef.current = existingAns;
            const sentAt = Date.now();
            if (!activeAnswerIdRef.current) {
              signalSeqRef.current += 1;
              activeAnswerIdRef.current = createCallSignalId(
                callId,
                'answer',
                signalSeqRef.current,
                sentAt
              );
            }
            void persistCallTablePatch({
              status: 'accepted',
              answer_sdp: existingAns,
            });
            await sendRoomSignal(
              'answer',
              {
                type: 'answer',
                answerId: activeAnswerIdRef.current,
                forOfferId:
                  incomingOfferId ||
                  activeAnswerForOfferIdRef.current ||
                  undefined,
                sentAt,
                senderId: currentUserRef.current.id,
                sdp: existingAns,
              },
              { preferHttpAlso: true, mirrorToPeerInbox: true }
            );
            startReceiverAnswerRetryLoop();
          }
          return;
        }

        if (decision === 'rollback_and_apply') {
          await pc.setLocalDescription({ type: 'rollback' });
        }

        await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
        lastAppliedOfferSdpStrRef.current = sdpSignature;
        if (incomingOfferId) {
          seenOfferIdsRef.current.add(incomingOfferId);
        }
        await flushPendingIceCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const answerPayload: RTCSessionDescriptionInit = {
          type: answer.type,
          sdp: answer.sdp,
        };
        const sentAt = Date.now();
        signalSeqRef.current += 1;
        const answerId = createCallSignalId(
          callId,
          'answer',
          signalSeqRef.current,
          sentAt
        );
        activeAnswerIdRef.current = answerId;
        activeAnswerForOfferIdRef.current = incomingOfferId || '';
        lastAnswerSdpRef.current = answerPayload;
        void persistCallTablePatch({
          status: 'accepted',
          answer_sdp: answerPayload,
        });
        await sendRoomSignal(
          'answer',
          {
            type: 'answer',
            answerId,
            forOfferId: incomingOfferId,
            sentAt,
            senderId: currentUserRef.current.id,
            sdp: answerPayload,
          },
          { preferHttpAlso: true, mirrorToPeerInbox: true }
        );
        startReceiverAnswerRetryLoop();
      } finally {
        applyingOfferRef.current = false;
      }
    };

    const handleCallerReceivedAcceptOrReady = (forceOfferResend: boolean) => {
      if (direction !== 'outgoing' || closedRef.current) return;
      stopOutgoingRingTimers();
      if (phaseRef.current === 'outgoing_ringing') {
        updatePhaseTracked('connecting');
      }
      if (!answerReceivedRef.current) {
        void sendCallerOfferAndBufferedIce(forceOfferResend);
        startCallerOfferRetryLoop();
      }
    };

    const handleIncomingOfferSignal = async (
      offerSdp: RTCSessionDescriptionInit,
      isIceRestart = false,
      offerMeta?: { offerId?: string; sentAt?: number; senderId?: string }
    ) => {
      if (!offerSdp?.sdp || closedRef.current) return;
      // Caller owns initial & ICE-restart offers; strictly ignore any echoed/duplicate `offer` on outgoing peer
      if (direction === 'outgoing') return;
      if (
        offerMeta?.senderId &&
        offerMeta.senderId === currentUserRef.current.id
      ) {
        return;
      }
      if (
        offerMeta?.offerId &&
        seenOfferIdsRef.current.has(offerMeta.offerId) &&
        !lastAnswerSdpRef.current &&
        phaseRef.current === 'incoming_ringing'
      ) {
        return;
      }
      if (direction === 'incoming' && phaseRef.current === 'incoming_ringing') {
        pendingIncomingOfferRef.current = offerSdp;
        pendingIncomingOfferMetaRef.current = {
          offerId: offerMeta?.offerId,
          sentAt: offerMeta?.sentAt,
          isIceRestart,
        };
        return;
      }
      offerReceivedRef.current = true;
      stopReceiverReadyRetry();
      try {
        await applyIncomingOfferAndSendAnswer(offerSdp, isIceRestart, offerMeta);
      } catch (err) {
        // Ignore benign duplicate/glare/SSL-role races without dropping an active or connecting call at 00:00
        if (isBenignSdpNegotiationRaceError(err)) {
          if (lastAnswerSdpRef.current && !closedRef.current) {
            startReceiverAnswerRetryLoop();
          }
          return;
        }
        finalizeAndClose(
          err instanceof Error
            ? `Call negotiation failed (${err.message}).`
            : 'Call negotiation failed.'
        );
      }
    };

    const handleIncomingAnswerSignal = async (
      answerSdp: RTCSessionDescriptionInit,
      answerMeta?: {
        answerId?: string;
        forOfferId?: string;
        sentAt?: number;
        senderId?: string;
      }
    ) => {
      if (!answerSdp?.sdp || closedRef.current || direction !== 'outgoing') {
        return;
      }
      if (
        answerMeta?.senderId &&
        answerMeta.senderId === currentUserRef.current.id
      ) {
        return;
      }
      const sdpSignature = buildSdpSignature(answerSdp);
      if (!sdpSignature) return;

      // Always stop outgoing ringing immediately on receiving an answer (even if `accept` packet dropped!)
      stopOutgoingRingTimers();
      stopOfferRetry();
      if (phaseRef.current === 'outgoing_ringing') {
        updatePhaseTracked('connecting');
      }

      if (!pcRef.current) {
        await prepareCallerOffer();
      }
      const pc = pcRef.current;
      if (!pc || closedRef.current) return;

      const decision = decideIncomingAnswerAction({
        signalingState: pc.signalingState,
        answerId: answerMeta?.answerId,
        forOfferId: answerMeta?.forOfferId,
        activeOfferId: activeOfferIdRef.current || undefined,
        sdpSignature,
        seenAnswerIds: seenAnswerIdsRef.current,
      });
      if (decision === 'ignore') {
        return;
      }

      try {
        answerReceivedRef.current = true;
        pendingLocalIceRef.current = [];
        seenAnswerIdsRef.current.add(sdpSignature);
        if (answerMeta?.answerId) {
          seenAnswerIdsRef.current.add(answerMeta.answerId);
        }
        await pc.setRemoteDescription(new RTCSessionDescription(answerSdp));
        await flushPendingIceCandidates(pc);
      } catch {
        // ignore duplicate or superseded answer
        if (pc.signalingState === 'have-local-offer') {
          answerReceivedRef.current = false;
        }
      }
    };

    const handleRemoteRejectSignal = (data: {
      reason?: string;
      historyRecorded?: boolean;
    }) => {
      if (closedRef.current) return;
      if (data.historyRecorded) {
        historyRecordedRef.current = true;
      }
      if (direction === 'outgoing') {
        recordHistoryOnce(
          data.reason === 'busy'
            ? formatMissedCallBubble(callType)
            : formatDeclinedCallBubble(callType)
        );
      }
      finalizeAndClose(
        data.reason === 'busy'
          ? `${peerRef.current.full_name} is on another call.`
          : `${peerRef.current.full_name} declined the call.`
      );
    };

    const handleRemoteEndSignal = (data: {
      reason?: 'completed' | 'missed' | 'cancelled' | 'connection_lost';
      durationSeconds?: number;
      historyRecorded?: boolean;
    }) => {
      if (closedRef.current) return;
      if (data.historyRecorded) {
        historyRecordedRef.current = true;
      }
      pauseCallTimer();
      const dur =
        typeof data.durationSeconds === 'number' && data.durationSeconds > 0
          ? data.durationSeconds
          : getCurrentDurationSeconds();
      const reason = data.reason;
      if (
        direction === 'incoming' &&
        phaseRef.current === 'incoming_ringing' &&
        (reason === 'missed' || reason === 'cancelled')
      ) {
        onIncomingCallUnansweredRef.current?.(
          peerRef.current.id,
          callId,
          reason
        );
      }
      const msg =
        reason === 'connection_lost'
          ? 'Call Ended · Connection Lost'
          : reason === 'missed' || reason === 'cancelled'
            ? 'Call cancelled.'
            : dur > 0
              ? `Call ended · ${formatCallDurationTimer(dur)}`
              : 'Call ended.';
      finalizeAndClose(msg);
    };

    // Listen to redundant signals relayed via permanent `call-inbox:${uid}` channel in App.tsx
    const handleInboxRelayEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (
        !detail ||
        closedRef.current ||
        shouldIgnoreIncomingCallSignal({
          payloadCallId:
            typeof detail.callId === 'string' ? detail.callId : undefined,
          activeCallId: callId,
          senderId:
            typeof detail.senderId === 'string' ? detail.senderId : undefined,
          currentUserId: currentUserRef.current.id,
          sentAt: detail.sentAt,
          sessionStartedAt: callSessionStartedAtRef.current,
        })
      ) {
        return;
      }
      const signalEvent = String(detail.signalEvent || '');
      if (signalEvent === 'accept') {
        handleCallerReceivedAcceptOrReady(true);
      } else if (signalEvent === 'receiver_ready') {
        handleCallerReceivedAcceptOrReady(false);
      } else if (signalEvent === 'offer' && detail.sdp) {
        void handleIncomingOfferSignal(
          detail.sdp as RTCSessionDescriptionInit,
          Boolean(detail.iceRestart),
          {
            offerId:
              typeof detail.offerId === 'string' ? detail.offerId : undefined,
            sentAt:
              typeof detail.sentAt === 'number' ? detail.sentAt : undefined,
            senderId:
              typeof detail.senderId === 'string' ? detail.senderId : undefined,
          }
        );
      } else if (signalEvent === 'answer' && detail.sdp) {
        void handleIncomingAnswerSignal(
          detail.sdp as RTCSessionDescriptionInit,
          {
            answerId:
              typeof detail.answerId === 'string' ? detail.answerId : undefined,
            forOfferId:
              typeof detail.forOfferId === 'string'
                ? detail.forOfferId
                : undefined,
            sentAt:
              typeof detail.sentAt === 'number' ? detail.sentAt : undefined,
            senderId:
              typeof detail.senderId === 'string' ? detail.senderId : undefined,
          }
        );
      } else if (signalEvent === 'reject') {
        handleRemoteRejectSignal({
          reason: typeof detail.reason === 'string' ? detail.reason : undefined,
          historyRecorded: Boolean(detail.historyRecorded),
        });
      } else if (signalEvent === 'busy') {
        handleRemoteRejectSignal({ reason: 'busy' });
      } else if (signalEvent === 'call_waiting' && direction === 'outgoing') {
        setIsPeerBusyWaiting(true);
      } else if (signalEvent === 'end' || signalEvent === 'call_ended') {
        handleRemoteEndSignal({
          reason: detail.reason as
            | 'completed'
            | 'missed'
            | 'cancelled'
            | 'connection_lost'
            | undefined,
          durationSeconds:
            typeof detail.durationSeconds === 'number'
              ? detail.durationSeconds
              : undefined,
          historyRecorded: Boolean(detail.historyRecorded),
        });
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(CALL_INBOX_SIGNAL_EVENT, handleInboxRelayEvent);
    }

    // Caller immediately creates peer connection, adds tracks, and prepares offer + ICE upfront
    if (direction === 'outgoing') {
      void prepareCallerOffer();
    }

    roomChannel
      .on('broadcast', { event: 'accept' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          receiverId?: string;
          senderId?: string;
          sentAt?: number;
        } | null;
        if (
          !data ||
          closedRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId || data.receiverId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        handleCallerReceivedAcceptOrReady(true);
      })
      .on('broadcast', { event: 'receiver_ready' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          receiverId?: string;
          senderId?: string;
          sentAt?: number;
        } | null;
        if (
          !data ||
          closedRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId || data.receiverId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        handleCallerReceivedAcceptOrReady(false);
      })
      .on('broadcast', { event: 'offer' }, async ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          offerId?: string;
          sentAt?: number;
          sdp?: RTCSessionDescriptionInit;
          iceRestart?: boolean;
        } | null;
        if (
          !data ||
          !data.sdp ||
          closedRef.current ||
          direction === 'outgoing' ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        await handleIncomingOfferSignal(data.sdp, Boolean(data.iceRestart), {
          offerId: data.offerId,
          sentAt: data.sentAt,
          senderId: data.senderId,
        });
      })
      .on('broadcast', { event: 'answer' }, async ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          answerId?: string;
          forOfferId?: string;
          sentAt?: number;
          sdp?: RTCSessionDescriptionInit;
        } | null;
        if (
          !data ||
          !data.sdp ||
          closedRef.current ||
          direction !== 'outgoing' ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        await handleIncomingAnswerSignal(data.sdp, {
          answerId: data.answerId,
          forOfferId: data.forOfferId,
          sentAt: data.sentAt,
          senderId: data.senderId,
        });
      })
      .on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          sentAt?: number;
          candidate?: RTCIceCandidateInit;
        } | null;
        if (
          !data ||
          !data.candidate ||
          closedRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        try {
          await addRemoteIceCandidateDeduped(data.candidate);
        } catch {
          if (!ignoreOfferRef.current) {
            // Non-fatal candidate race
          }
        }
      })
      .on('broadcast', { event: 'ice-restart-request' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          sentAt?: number;
        } | null;
        if (
          !data ||
          direction !== 'outgoing' ||
          closedRef.current ||
          !pcRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        void attemptIceRestart(pcRef.current, 'failed');
      })
      .on('broadcast', { event: 'call_waiting' }, ({ payload }) => {
        const data = payload as { callId?: string } | null;
        if (
          !data ||
          data.callId !== callId ||
          direction !== 'outgoing' ||
          closedRef.current
        ) {
          return;
        }
        setIsPeerBusyWaiting(true);
      })
      .on('broadcast', { event: 'reject' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          reason?: string;
          historyRecorded?: boolean;
        } | null;
        if (!data || data.callId !== callId || closedRef.current) return;
        handleRemoteRejectSignal(data);
      })
      .on('broadcast', { event: 'busy' }, ({ payload }) => {
        const data = payload as { callId?: string } | null;
        if (!data || data.callId !== callId || closedRef.current) return;
        handleRemoteRejectSignal({ reason: 'busy' });
      })
      .on('broadcast', { event: 'renegotiate-offer' }, async ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          offerId?: string;
          sentAt?: number;
          sdp?: RTCSessionDescriptionInit;
        } | null;
        if (
          !data ||
          !data.sdp?.sdp ||
          closedRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        const pc = pcRef.current;
        if (!pc || pc.signalingState === 'closed') return;

        const sdpSignature = buildSdpSignature(data.sdp);
        const decision = decideRenegotiateOfferAction({
          direction,
          signalingState: pc.signalingState,
          offerId: data.offerId,
          sdpSignature,
          seenOfferIds: seenRenegotiateOfferIdsRef.current,
          lastAppliedOfferSdpStr: lastAppliedRenegotiateOfferSdpRef.current,
          applyingOffer: applyingOfferRef.current,
          makingOffer: makingOfferRef.current,
        });
        if (decision === 'ignore') {
          ignoreOfferRef.current = true;
          return;
        }

        ignoreOfferRef.current = false;
        applyingOfferRef.current = true;
        try {
          if (decision === 'rollback_and_apply') {
            await pc.setLocalDescription({ type: 'rollback' });
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          lastAppliedRenegotiateOfferSdpRef.current = sdpSignature;
          if (data.offerId) {
            seenRenegotiateOfferIdsRef.current.add(data.offerId);
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const sentAt = Date.now();
          signalSeqRef.current += 1;
          const answerId = createCallSignalId(
            callId,
            'reneg-answer',
            signalSeqRef.current,
            sentAt
          );
          await sendRoomSignal(
            'renegotiate-answer',
            {
              answerId,
              forOfferId: data.offerId,
              sentAt,
              senderId: currentUserRef.current.id,
              sdp: { type: answer.type, sdp: answer.sdp },
            },
            { preferHttpAlso: true }
          );
          await flushPendingIceCandidates(pc);
        } catch {
          // Ignore transient mid-call renegotiation race without disrupting audio
        } finally {
          applyingOfferRef.current = false;
        }
      })
      .on('broadcast', { event: 'renegotiate-answer' }, async ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          answerId?: string;
          forOfferId?: string;
          sentAt?: number;
          sdp?: RTCSessionDescriptionInit;
        } | null;
        if (
          !data ||
          !data.sdp?.sdp ||
          closedRef.current ||
          shouldIgnoreIncomingCallSignal({
            payloadCallId: data.callId,
            activeCallId: callId,
            senderId: data.senderId,
            currentUserId: currentUserRef.current.id,
            sentAt: data.sentAt,
            sessionStartedAt: callSessionStartedAtRef.current,
          })
        ) {
          return;
        }
        const pc = pcRef.current;
        if (!pc) return;
        const sdpSignature = buildSdpSignature(data.sdp);
        const decision = decideIncomingAnswerAction({
          signalingState: pc.signalingState,
          answerId: data.answerId,
          forOfferId: data.forOfferId,
          activeOfferId: activeRenegotiateOfferIdRef.current || undefined,
          sdpSignature,
          seenAnswerIds: seenRenegotiateAnswerIdsRef.current,
        });
        if (decision === 'ignore') return;
        try {
          if (renegotiateRetryTimerRef.current !== null) {
            window.clearTimeout(renegotiateRetryTimerRef.current);
            renegotiateRetryTimerRef.current = null;
          }
          seenRenegotiateAnswerIdsRef.current.add(sdpSignature);
          if (data.answerId) {
            seenRenegotiateAnswerIdsRef.current.add(data.answerId);
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushPendingIceCandidates(pc);
        } catch {
          // Ignore duplicate mid-call renegotiation answer
        }
      })
      .on('broadcast', { event: 'media-state' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          micMuted?: boolean;
          cameraOff?: boolean;
          screenSharing?: boolean;
        } | null;
        if (!data || data.callId !== callId || closedRef.current) return;
        if (typeof data.micMuted === 'boolean') {
          setRemoteMicMuted(data.micMuted);
        }
        if (typeof data.cameraOff === 'boolean') {
          remoteCameraOffRef.current = data.cameraOff;
          setRemoteCameraOff(data.cameraOff);
        }
        if (typeof data.screenSharing === 'boolean') {
          setRemoteScreenSharing(data.screenSharing);
        }
      })
      .on('broadcast', { event: 'privacy-shield-triggered' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          senderId?: string;
          senderName?: string;
        } | null;
        if (
          !data ||
          data.callId !== callId ||
          data.senderId === currentUserRef.current.id ||
          closedRef.current
        ) {
          return;
        }
        const alertMsg = 'Privacy Shield triggered on remote device';
        setRemotePrivacyAlert(alertMsg);
        onNotifyToastRef.current(alertMsg);
        if (remotePrivacyAlertTimerRef.current !== null) {
          window.clearTimeout(remotePrivacyAlertTimerRef.current);
        }
        remotePrivacyAlertTimerRef.current = window.setTimeout(() => {
          remotePrivacyAlertTimerRef.current = null;
          if (!closedRef.current) {
            setRemotePrivacyAlert(null);
          }
        }, 8000);
      })
      .on('broadcast', { event: 'call_heartbeat' }, ({ payload }) => {
        const data = payload as { callId?: string; senderId?: string } | null;
        if (
          !data ||
          data.callId !== callId ||
          data.senderId === currentUserRef.current.id ||
          closedRef.current
        ) {
          return;
        }
        lastPeerHeartbeatRef.current = Date.now();
        const pc = pcRef.current;
        const iceOk =
          pc?.iceConnectionState === 'connected' ||
          pc?.iceConnectionState === 'completed' ||
          pc?.connectionState === 'connected';
        if (isReconnectingRef.current && iceOk) {
          exitReconnectingState();
        }
      })
      .on('broadcast', { event: 'call_ended' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          reason?: 'completed' | 'missed' | 'cancelled' | 'connection_lost';
          durationSeconds?: number;
          historyRecorded?: boolean;
        } | null;
        if (!data || data.callId !== callId || closedRef.current) return;
        handleRemoteEndSignal(data);
      })
      .on('broadcast', { event: 'end' }, ({ payload }) => {
        const data = payload as {
          callId?: string;
          reason?: 'completed' | 'missed' | 'cancelled' | 'connection_lost';
          durationSeconds?: number;
          historyRecorded?: boolean;
        } | null;
        if (!data || data.callId !== callId || closedRef.current) return;
        handleRemoteEndSignal(data);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          roomSubscribedRef.current = true;
          setRoomSubscribed(true);
          if (direction === 'outgoing') {
            if (phaseRef.current === 'outgoing_ringing') {
              void sendRoomSignal('ringing', {
                callerId: currentUserRef.current.id,
                callType,
              });
              if (!answerReceivedRef.current) {
                void sendCallerOfferAndBufferedIce(false);
              }
            } else if (
              phaseRef.current === 'connecting' &&
              !answerReceivedRef.current
            ) {
              void sendCallerOfferAndBufferedIce(true);
              startCallerOfferRetryLoop();
            }
          } else {
            if (queuedAcceptRef.current) {
              queuedAcceptRef.current = false;
              void sendRoomSignal(
                'accept',
                { receiverId: currentUserRef.current.id },
                { mirrorToPeerInbox: true }
              );
            }
            if (queuedReceiverReadyRef.current && !offerReceivedRef.current) {
              queuedReceiverReadyRef.current = false;
              void sendRoomSignal(
                'receiver_ready',
                {
                  type: 'receiver_ready',
                  receiverId: currentUserRef.current.id,
                  callType,
                },
                { mirrorToPeerInbox: true }
              );
            }
            if (lastAnswerSdpRef.current && !hasMediaConnectedRef.current) {
              const sentAt = Date.now();
              if (!activeAnswerIdRef.current) {
                signalSeqRef.current += 1;
                activeAnswerIdRef.current = createCallSignalId(
                  callId,
                  'answer',
                  signalSeqRef.current,
                  sentAt
                );
              }
              void sendRoomSignal(
                'answer',
                {
                  type: 'answer',
                  answerId: activeAnswerIdRef.current,
                  forOfferId: activeAnswerForOfferIdRef.current || undefined,
                  sentAt,
                  senderId: currentUserRef.current.id,
                  sdp: lastAnswerSdpRef.current,
                },
                { preferHttpAlso: true, mirrorToPeerInbox: true }
              );
            }
            if (pendingOutgoingReceiverIceRef.current.length > 0) {
              const queued = [...pendingOutgoingReceiverIceRef.current];
              for (const cand of queued) {
                void sendRoomSignal('ice-candidate', {
                  senderId: currentUserRef.current.id,
                  candidate: cand,
                });
              }
            }
          }
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          roomSubscribedRef.current = false;
          setRoomSubscribed(false);
          if (!closedRef.current) {
            void reconnectSupabaseRealtime();
          }
        }
      });

    // 1.5-second fast DB signaling poll (`public.calls`) while ringing or connecting
    // Zero-cost no-op whenever `public.calls` is not created in Supabase yet.
    const pollCallRowSignaling = async () => {
      if (closedRef.current || isCallsTableMissing()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const { data, error } = await supabase
          .from('calls')
          .select('*')
          .eq('id', callId)
          .maybeSingle();
        if (error) {
          classifyCallsTableError(error);
          return;
        }
        if (!data || closedRef.current) return;
        const row = data as CallsSignalingRow;
        const st = String(row.status || '').toLowerCase();

        if (st === 'rejected') {
          handleRemoteRejectSignal({ reason: 'declined' });
          return;
        }
        if (st === 'ended' || st === 'missed' || st === 'cancelled') {
          handleRemoteEndSignal({
            reason:
              st === 'missed'
                ? 'missed'
                : st === 'cancelled'
                  ? 'cancelled'
                  : 'completed',
          });
          return;
        }

        if (direction === 'outgoing') {
          if (st === 'accepted' || st === 'connected') {
            handleCallerReceivedAcceptOrReady(false);
          }
          if (row.answer_sdp && !answerReceivedRef.current) {
            await handleIncomingAnswerSignal(row.answer_sdp);
          }
          if (Array.isArray(row.receiver_ice_candidates)) {
            for (const cand of row.receiver_ice_candidates) {
              await addRemoteIceCandidateDeduped(cand);
            }
          }
        } else {
          if (row.offer_sdp) {
            if (phaseRef.current === 'incoming_ringing') {
              pendingIncomingOfferRef.current = row.offer_sdp;
            } else if (!lastAnswerSdpRef.current) {
              await handleIncomingOfferSignal(row.offer_sdp, false);
            }
          }
          if (Array.isArray(row.caller_ice_candidates)) {
            for (const cand of row.caller_ice_candidates) {
              await addRemoteIceCandidateDeduped(cand);
            }
          }
        }
      } catch {
        // Non-fatal: retry on next 1.5s tick
      }
    };

    if (!isCallsTableMissing()) {
      void pollCallRowSignaling();
      callsDbPollIntervalRef.current = window.setInterval(() => {
        if (closedRef.current || isCallsTableMissing()) {
          if (callsDbPollIntervalRef.current !== null) {
            window.clearInterval(callsDbPollIntervalRef.current);
            callsDbPollIntervalRef.current = null;
          }
          return;
        }
        void pollCallRowSignaling();
      }, CALL_SIGNAL_POLL_INTERVAL_MS);
    }

    if (inboxChannel && direction === 'outgoing') {
      // Send initial invite immediately via REST httpSend while WebSocket subscribes so receiver pops instantly
      sendIncomingInviteToPeerInbox();

      inboxChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          outgoingInboxSubscribedRef.current = true;
          sendIncomingInviteToPeerInbox();
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          outgoingInboxSubscribedRef.current = false;
        }
      });

      // Fast 1.5s re-broadcast while ringing so backgrounded/waking receivers open immediately
      ringBroadcastIntervalRef.current = window.setInterval(() => {
        if (phaseRef.current !== 'outgoing_ringing' || closedRef.current) return;
        sendIncomingInviteToPeerInbox();
        void sendRoomSignal('ringing', {
          callerId: currentUserRef.current.id,
          callType,
        });
      }, CALL_RING_BROADCAST_INTERVAL_MS);

      // 45-second WhatsApp-standard ringing timeout -> Missed call
      ringTimeoutRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'outgoing_ringing' && !closedRef.current) {
          void (async () => {
            recordHistoryOnce(formatMissedCallBubble(callType));
            void persistCallTablePatch({ status: 'missed' });
            await Promise.all([
              sendRoomSignal('end', {
                senderId: currentUserRef.current.id,
                reason: 'missed',
                durationSeconds: 0,
                historyRecorded: true,
              }),
              outgoingInboxRef.current
                ? sendRealtimeBroadcastReliable(
                    outgoingInboxRef.current as unknown as Parameters<
                      typeof sendRealtimeBroadcastReliable
                    >[0],
                    'cancel_call',
                    { callId, reason: 'missed' },
                    {
                      isSubscribed: outgoingInboxSubscribedRef.current,
                      preferHttpAlso: true,
                    }
                  ).catch(() => undefined)
                : Promise.resolve(),
              triggerServerPushNotification({
                receiverId: peerRef.current.id,
                senderId: currentUserRef.current.id,
                senderName: currentUserRef.current.full_name,
                senderAvatar: currentUserRef.current.avatar_url,
                body: '',
                eventType: 'call_cancel',
                callId,
                callType,
              }),
            ]);
            finalizeAndClose(
              `${peerRef.current.full_name} did not answer — ${callType === 'video' ? 'missed video call' : 'missed voice call'}.`
            );
          })();
        }
      }, CALL_RING_TIMEOUT_MS);
    }

    return () => {
      closedRef.current = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener(CALL_INBOX_SIGNAL_EVENT, handleInboxRelayEvent);
      }
      cleanupAllMediaAndSignaling();
    };
  }, [
    callId,
    roomId,
    peer.id,
    direction,
    callType,
    addRemoteIceCandidateDeduped,
    attachLocalStreamToVideo,
    attemptIceRestart,
    createConfiguredPeerConnection,
    ensureLocalTracksAdded,
    exitReconnectingState,
    flushPendingIceCandidates,
    pauseCallTimer,
    persistCallTablePatch,
    sendRoomSignal,
    stopAnswerRetry,
    stopOfferRetry,
    stopReceiverReadyRetry,
    stopRingtone,
    recordHistoryOnce,
    finalizeAndClose,
    getCurrentDurationSeconds,
    cleanupAllMediaAndSignaling,
    updatePhaseTracked,
  ]);

  const didAutoAcceptRef = useRef(false);

  const handleAcceptIncomingCall = async (fromAutoAccept = false) => {
    if (acceptingCall || phase !== 'incoming_ringing') return;
    setAcceptingCall(true);
    stopRingtone();
    void dismissCallNotificationInSw(callId);
    // Unlock Web Audio context synchronously inside user Accept tap gesture
    const AudioCtxCtor = getAudioContextConstructor();
    if (AudioCtxCtor) {
      try {
        if (
          !audioBoostCtxRef.current ||
          audioBoostCtxRef.current.state === 'closed'
        ) {
          audioBoostCtxRef.current = new AudioCtxCtor();
        }
        if (audioBoostCtxRef.current.state === 'suspended') {
          void audioBoostCtxRef.current.resume().catch(() => undefined);
        }
      } catch {
        // ignore Web Audio unlock failure; HTMLAudio fallback remains active
      }
    }
    try {
      // Pre-warm single RTCPeerConnection (iceCandidatePoolSize: 6) in parallel with media capture
      const pc = createConfiguredPeerConnection();

      const stream = await acquireCallMediaStream(
        callType,
        facingMode,
        videoQualityModeRef.current
      );
      if (closedRef.current) {
        stopMediaStream(stream);
        return;
      }
      localStreamRef.current = stream;
      if (callType === 'video') {
        attachLocalStreamToVideo(stream);
      } else {
        setHasLocalStream(true);
      }

      // Attach local audio/video tracks to pre-warmed RTCPeerConnection BEFORE SDP negotiation
      ensureLocalTracksAdded(pc);
      updatePhaseTracked('connecting');
      void persistCallTablePatch({ status: 'accepted' });

      // Send `accept` immediately over BOTH call-room (with REST httpSend fallback) AND caller's call-inbox relay
      if (!roomSubscribedRef.current) {
        queuedAcceptRef.current = true;
      }
      await sendRoomSignal(
        'accept',
        { receiverId: currentUserRef.current.id },
        { mirrorToPeerInbox: true, preferHttpAlso: true }
      );

      // If caller's offer already arrived while ringing, apply immediately, send answer, AND retry until media connects!
      if (pendingIncomingOfferRef.current) {
        const bufferedOffer = pendingIncomingOfferRef.current;
        const bufferedMeta = pendingIncomingOfferMetaRef.current;
        pendingIncomingOfferRef.current = null;
        pendingIncomingOfferMetaRef.current = null;
        offerReceivedRef.current = true;

        const sdpSignature = buildSdpSignature(bufferedOffer);
        const bufferedOfferId =
          typeof bufferedMeta?.offerId === 'string' && bufferedMeta.offerId.trim()
            ? bufferedMeta.offerId.trim()
            : undefined;

        const decision = decideInitialOfferAction({
          direction,
          signalingState: pc.signalingState,
          isIceRestart: Boolean(bufferedMeta?.isIceRestart),
          offerId: bufferedOfferId,
          sdpSignature,
          seenOfferIds: seenOfferIdsRef.current,
          lastAppliedOfferSdpStr: lastAppliedOfferSdpStrRef.current,
          hasCachedAnswer: Boolean(
            lastAnswerSdpRef.current ||
              (pc.localDescription?.type === 'answer' && pc.localDescription.sdp)
          ),
          hasLocalDescription: Boolean(pc.localDescription),
          hasRemoteDescription: Boolean(pc.remoteDescription),
          applyingOffer: applyingOfferRef.current,
          makingOffer: makingOfferRef.current,
        });

        if (decision !== 'ignore') {
          applyingOfferRef.current = true;
          try {
            let finalAnswer: RTCSessionDescriptionInit | null = null;
            if (decision === 'resend_cached_answer') {
              finalAnswer =
                lastAnswerSdpRef.current ||
                (pc.localDescription
                  ? {
                      type: pc.localDescription.type,
                      sdp: pc.localDescription.sdp,
                    }
                  : null);
            } else {
              if (decision === 'rollback_and_apply') {
                await pc.setLocalDescription({ type: 'rollback' });
              }
              if (pc.signalingState === 'stable') {
                await pc.setRemoteDescription(
                  new RTCSessionDescription(bufferedOffer)
                );
                lastAppliedOfferSdpStrRef.current = sdpSignature;
                if (bufferedOfferId) {
                  seenOfferIdsRef.current.add(bufferedOfferId);
                }
                await flushPendingIceCandidates(pc);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                finalAnswer = {
                  type: answer.type,
                  sdp: answer.sdp,
                };
                const createdAt = Date.now();
                signalSeqRef.current += 1;
                activeAnswerIdRef.current = createCallSignalId(
                  callId,
                  'answer',
                  signalSeqRef.current,
                  createdAt
                );
                activeAnswerForOfferIdRef.current = bufferedOfferId || '';
              }
            }

            if (finalAnswer) {
              const sentAt = Date.now();
              if (!activeAnswerIdRef.current) {
                signalSeqRef.current += 1;
                activeAnswerIdRef.current = createCallSignalId(
                  callId,
                  'answer',
                  signalSeqRef.current,
                  sentAt
                );
              }
              const stableAnswerId = activeAnswerIdRef.current;
              const stableForOfferId =
                bufferedOfferId || activeAnswerForOfferIdRef.current || undefined;
              const answerToSend = finalAnswer;
              lastAnswerSdpRef.current = answerToSend;
              void persistCallTablePatch({
                status: 'accepted',
                answer_sdp: answerToSend,
              });
              await sendRoomSignal(
                'answer',
                {
                  type: 'answer',
                  answerId: stableAnswerId,
                  forOfferId: stableForOfferId,
                  sentAt,
                  senderId: currentUserRef.current.id,
                  sdp: answerToSend,
                },
                { preferHttpAlso: true, mirrorToPeerInbox: true }
              );
              stopAnswerRetry();
              answerRetryIntervalRef.current = window.setInterval(() => {
                if (closedRef.current || hasMediaConnectedRef.current) {
                  stopAnswerRetry();
                  return;
                }
                const retryAt = Date.now();
                void sendRoomSignal(
                  'accept',
                  { receiverId: currentUserRef.current.id, sentAt: retryAt },
                  { mirrorToPeerInbox: true }
                );
                void sendRoomSignal(
                  'answer',
                  {
                    type: 'answer',
                    answerId: stableAnswerId,
                    forOfferId: stableForOfferId,
                    sentAt: retryAt,
                    senderId: currentUserRef.current.id,
                    sdp: answerToSend,
                  },
                  { preferHttpAlso: true, mirrorToPeerInbox: true }
                );
              }, CALL_ANSWER_RETRY_MS);
            }
          } catch (offerErr) {
            if (!isBenignSdpNegotiationRaceError(offerErr)) {
              throw offerErr;
            }
          } finally {
            applyingOfferRef.current = false;
          }
        }
        return;
      }

      const emitReceiverReady = () => {
        if (closedRef.current || offerReceivedRef.current) {
          stopReceiverReadyRetry();
          return;
        }
        if (!roomSubscribedRef.current) {
          queuedReceiverReadyRef.current = true;
        }
        void sendRoomSignal(
          'accept',
          { receiverId: currentUserRef.current.id },
          { mirrorToPeerInbox: true }
        );
        void sendRoomSignal(
          'receiver_ready',
          {
            type: 'receiver_ready',
            receiverId: currentUserRef.current.id,
            callType,
          },
          { mirrorToPeerInbox: true, preferHttpAlso: true }
        );
      };

      emitReceiverReady();

      stopReceiverReadyRetry();
      receiverReadyRetryIntervalRef.current = window.setInterval(
        emitReceiverReady,
        CALL_RECEIVER_READY_RETRY_MS
      );
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Camera or microphone permission was denied.';
      if (fromAutoAccept) {
        onNotifyToastRef.current(
          'Tap Accept to connect microphone/camera.'
        );
        return;
      }
      await sendRoomSignal('reject', {
        receiverId: currentUserRef.current.id,
        reason: 'permission_denied',
      });
      finalizeAndClose(errMsg);
    } finally {
      setAcceptingCall(false);
    }
  };

  const handleAcceptIncomingCallRef = useRef(handleAcceptIncomingCall);
  handleAcceptIncomingCallRef.current = handleAcceptIncomingCall;

  useEffect(() => {
    if (
      !autoAcceptOnMount ||
      didAutoAcceptRef.current ||
      closedRef.current ||
      phase !== 'incoming_ringing' ||
      acceptingCall ||
      !roomSubscribed ||
      !isPageVisible
    ) {
      return;
    }
    didAutoAcceptRef.current = true;
    const timer = window.setTimeout(() => {
      const currentPc = pcRef.current;
      const isSignalingStable =
        !currentPc || currentPc.signalingState === 'stable';
      if (
        !closedRef.current &&
        phaseRef.current === 'incoming_ringing' &&
        document.visibilityState === 'visible' &&
        isSignalingStable &&
        !makingOfferRef.current &&
        !applyingOfferRef.current
      ) {
        void handleAcceptIncomingCallRef.current(true);
      } else {
        didAutoAcceptRef.current = false;
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [
    autoAcceptOnMount,
    phase,
    acceptingCall,
    roomSubscribed,
    isPageVisible,
  ]);

  const handleDeclineIncomingCall = async () => {
    stopRingtone();
    void dismissCallNotificationInSw(callId);
    void persistCallTablePatch({ status: 'rejected' });
    await sendRoomSignal(
      'reject',
      {
        receiverId: currentUserRef.current.id,
        reason: 'declined',
      },
      { mirrorToPeerInbox: true, preferHttpAlso: true }
    );
    onIncomingCallUnansweredRef.current?.(
      peerRef.current.id,
      callId,
      'declined'
    );
    finalizeAndClose('Call declined.');
  };

  const handleEndCall = async () => {
    pauseCallTimer();
    const dur = getCurrentDurationSeconds();
    const isUnansweredOutgoing =
      direction === 'outgoing' && phaseRef.current === 'outgoing_ringing';

    if (isUnansweredOutgoing) {
      recordHistoryOnce(formatMissedCallBubble(callType));
      void persistCallTablePatch({ status: 'cancelled' });
      const cancelInboxTask = outgoingInboxRef.current
        ? sendRealtimeBroadcastReliable(
            outgoingInboxRef.current as unknown as Parameters<
              typeof sendRealtimeBroadcastReliable
            >[0],
            'cancel_call',
            { callId, reason: 'cancelled' },
            {
              isSubscribed: outgoingInboxSubscribedRef.current,
              preferHttpAlso: true,
            }
          ).catch(() => undefined)
        : sendPeerInboxSignalRelay('end', {
            senderId: currentUserRef.current.id,
            reason: 'cancelled',
            durationSeconds: 0,
            historyRecorded: true,
          }).catch(() => undefined);
      void triggerServerPushNotification({
        receiverId: peerRef.current.id,
        senderId: currentUserRef.current.id,
        senderName: currentUserRef.current.full_name,
        senderAvatar: currentUserRef.current.avatar_url,
        body: '',
        eventType: 'call_cancel',
        callId,
        callType,
      });
      const cancelPayload = {
        senderId: currentUserRef.current.id,
        reason: 'cancelled',
        durationSeconds: 0,
        historyRecorded: true,
      };
      await Promise.all([
        cancelInboxTask,
        sendRoomSignal('call_ended', cancelPayload, { preferHttpAlso: true }),
        sendRoomSignal('end', cancelPayload, { preferHttpAlso: true }),
      ]);
      finalizeAndClose();
      return;
    }

    const summary = formatCompletedCallBubble(callType, dur);
    recordHistoryOnce(summary);
    void persistCallTablePatch({ status: 'ended' });
    const endPayload = {
      senderId: currentUserRef.current.id,
      reason: 'completed',
      durationSeconds: dur,
      historyRecorded: true,
    };
    await Promise.all([
      sendRoomSignal('call_ended', endPayload, { preferHttpAlso: true }),
      sendRoomSignal('end', endPayload, { preferHttpAlso: true }),
    ]);
    finalizeAndClose(
      dur > 0 ? `Call ended · ${formatCallDurationTimer(dur)}` : undefined
    );
  };

  const handleSwitchToWaitingCall = async () => {
    if (!waitingCall || switchingToWaitingCall) return;
    setSwitchingToWaitingCall(true);
    try {
      if (phaseRef.current === 'incoming_ringing') {
        await handleDeclineIncomingCall();
      } else {
        await handleEndCall();
      }
      onEndAndAcceptWaitingCall?.();
    } finally {
      setSwitchingToWaitingCall(false);
    }
  };

  const canAutoHideControls =
    (callType === 'video' || remoteScreenSharing) &&
    phase === 'connected' &&
    !isReconnecting;
  const shouldShowControls = !canAutoHideControls || controlsVisible;

  const scheduleControlsAutoHide = useCallback(() => {
    if (controlsAutoHideTimerRef.current !== null) {
      window.clearTimeout(controlsAutoHideTimerRef.current);
      controlsAutoHideTimerRef.current = null;
    }
    if (!canAutoHideControls || closedRef.current) return;
    controlsAutoHideTimerRef.current = window.setTimeout(() => {
      controlsAutoHideTimerRef.current = null;
      if (!closedRef.current && callType === 'video' && phaseRef.current === 'connected') {
        setControlsVisible(false);
      }
    }, CALL_CONTROLS_AUTOHIDE_MS);
  }, [callType, canAutoHideControls]);

  useEffect(() => {
    if (!canAutoHideControls) {
      if (controlsAutoHideTimerRef.current !== null) {
        window.clearTimeout(controlsAutoHideTimerRef.current);
        controlsAutoHideTimerRef.current = null;
      }
      setControlsVisible(true);
      setMoreMenuOpen(false);
      return;
    }

    if (controlsVisible && !moreMenuOpen) {
      scheduleControlsAutoHide();
    } else {
      if (controlsAutoHideTimerRef.current !== null) {
        window.clearTimeout(controlsAutoHideTimerRef.current);
        controlsAutoHideTimerRef.current = null;
      }
      if (!controlsVisible) {
        setMoreMenuOpen(false);
      }
    }

    return () => {
      if (controlsAutoHideTimerRef.current !== null) {
        window.clearTimeout(controlsAutoHideTimerRef.current);
        controlsAutoHideTimerRef.current = null;
      }
    };
  }, [canAutoHideControls, controlsVisible, moreMenuOpen, scheduleControlsAutoHide]);

  const handleToggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    micMutedRef.current = nextMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    if (rawMicTrackBeforeMixRef.current) {
      rawMicTrackBeforeMixRef.current.enabled = !nextMuted;
    }
    // Keep internal device/YouTube screen-share audio playing even if user mutes their microphone
    if (screenAudioMixerRef.current) {
      screenAudioMixerRef.current.setMicMuted(nextMuted);
    }
    setMicMuted(nextMuted);
    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }
    void sendRoomSignal('media-state', {
      senderId: currentUser.id,
      micMuted: nextMuted,
      cameraOff,
      screenSharing: isScreenSharingRef.current,
    });
  };

  const handleToggleCamera = () => {
    if (callType !== 'video') return;
    if (isScreenSharingRef.current) {
      onNotifyToast('Stop screen sharing first to toggle your camera.');
      return;
    }
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCameraOff(nextOff);
    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }
    void sendRoomSignal('media-state', {
      senderId: currentUser.id,
      micMuted,
      cameraOff: nextOff,
      screenSharing: isScreenSharingRef.current,
    });
  };

  const handleFlipCamera = async () => {
    if (callType !== 'video' || flippingCamera || isScreenSharingRef.current) return;
    const stream = localStreamRef.current;
    if (!stream) return;

    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }

    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    const previousDeviceId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
    setFlippingCamera(true);
    try {
      // Release active camera hardware first to prevent Android/Vivo Camera2 lock
      stream.getVideoTracks().forEach((oldTrack) => {
        stream.removeTrack(oldTrack);
        try {
          oldTrack.stop();
        } catch {
          // ignore
        }
      });
      await new Promise((resolve) => window.setTimeout(resolve, 80));

      const result = await acquireCameraTrackForFacingMode(
        nextFacing,
        previousDeviceId,
        videoQualityModeRef.current
      );

      if (!result.track) {
        onNotifyToast('Unable to switch camera on this device.');
        return;
      }

      if (closedRef.current) {
        try {
          result.track.stop();
        } catch {
          // ignore
        }
        return;
      }

      result.track.enabled = !cameraOff;
      applyNativeVideoTrackHint(result.track, 'camera');

      // Replace video track on active RTCPeerConnection sender without dropping call
      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc
          .getSenders()
          .find(
            (s) =>
              s.track?.kind === 'video' ||
              (!s.track && pc.getTransceivers().some((tr) => tr.sender === s && tr.receiver.track?.kind === 'video'))
          );
        if (videoSender) {
          await videoSender.replaceTrack(result.track);
        } else {
          pc.addTrack(result.track, stream);
        }
        await applyAdaptiveVideoSenderParameters(
          pc,
          'camera',
          videoQualityModeRef.current
        );
      }

      stream.addTrack(result.track);
      attachLocalStreamToVideo(stream);
      setFacingMode(result.facingMode);

      if (result.fellBackToFront) {
        onNotifyToast('Rear camera unavailable — kept front camera.');
      }
    } catch {
      onNotifyToast('Unable to switch camera on this device.');
    } finally {
      setFlippingCamera(false);
    }
  };

  const handleSelectVideoQuality = async (nextMode: VideoQualityMode) => {
    if (callType !== 'video' || switchingVideoQuality) return;
    if (nextMode === videoQualityModeRef.current) {
      setMoreMenuOpen(false);
      return;
    }

    setSwitchingVideoQuality(true);
    videoQualityModeRef.current = nextMode;
    setVideoQualityMode(nextMode);
    setMoreMenuOpen(false);

    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }

    try {
      const stream = localStreamRef.current;
      const pc = pcRef.current;

      if (stream && !isScreenSharingRef.current) {
        const currentTrack = stream.getVideoTracks()[0];
        if (currentTrack && currentTrack.readyState === 'live') {
          let appliedInPlace = false;
          try {
            await currentTrack.applyConstraints(
              buildCameraTrackConstraints(facingModeRef.current, nextMode)
            );
            applyNativeVideoTrackHint(currentTrack, 'camera');
            appliedInPlace = true;
          } catch {
            appliedInPlace = false;
          }

          if (!appliedInPlace) {
            const prevDeviceId = currentTrack.getSettings?.().deviceId;
            stream.getVideoTracks().forEach((oldTrack) => {
              stream.removeTrack(oldTrack);
              try {
                oldTrack.stop();
              } catch {
                // ignore
              }
            });
            const reacquired = await acquireCameraTrackForFacingMode(
              facingModeRef.current,
              prevDeviceId,
              nextMode
            );
            if (reacquired.track && !closedRef.current) {
              reacquired.track.enabled = !cameraOffRef.current;
              applyNativeVideoTrackHint(reacquired.track, 'camera');
              if (pc) {
                const videoSender = pc
                  .getSenders()
                  .find(
                    (s) =>
                      s.track?.kind === 'video' ||
                      (!s.track &&
                        pc
                          .getTransceivers()
                          .some(
                            (tr) =>
                              tr.sender === s &&
                              tr.receiver.track?.kind === 'video'
                          ))
                  );
                if (videoSender) {
                  await videoSender.replaceTrack(reacquired.track);
                } else {
                  pc.addTrack(reacquired.track, stream);
                }
              }
              stream.addTrack(reacquired.track);
              attachLocalStreamToVideo(stream);
            }
          }
        }
      }

      if (pc) {
        await applyAdaptiveVideoSenderParameters(
          pc,
          isScreenSharingRef.current ? 'screen' : 'camera',
          nextMode
        );
      }

      onNotifyToast(
        nextMode === 'reality_hd'
          ? 'Natural Reality HD active (720p · 30fps)'
          : 'Data Saver Smooth active (480p · 24fps)'
      );
    } catch {
      onNotifyToast('Adaptive bitrate updated for your network.');
    } finally {
      setSwitchingVideoQuality(false);
    }
  };

  const triggerMidCallRenegotiation = useCallback(
    async (pc: RTCPeerConnection) => {
      if (closedRef.current || pc.signalingState === 'closed') return;
      for (let waitAttempt = 0; waitAttempt < 3; waitAttempt += 1) {
        if (
          pc.signalingState === 'stable' &&
          !makingOfferRef.current &&
          !applyingOfferRef.current
        ) {
          break;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
        if (closedRef.current || (pc.signalingState as RTCSignalingState) === 'closed') {
          return;
        }
      }
      if (
        closedRef.current ||
        pcRef.current !== pc ||
        pc.signalingState !== 'stable' ||
        makingOfferRef.current ||
        applyingOfferRef.current
      ) {
        return;
      }
      makingOfferRef.current = true;
      try {
        const offer = await pc.createOffer();
        if (
          closedRef.current ||
          pcRef.current !== pc ||
          pc.signalingState !== 'stable'
        ) {
          return;
        }
        await pc.setLocalDescription(offer);
        const sentAt = Date.now();
        signalSeqRef.current += 1;
        const renegOfferId = createCallSignalId(
          callId,
          'reneg-offer',
          signalSeqRef.current,
          sentAt
        );
        activeRenegotiateOfferIdRef.current = renegOfferId;
        const offerPayload: RTCSessionDescriptionInit = {
          type: offer.type,
          sdp: offer.sdp,
        };
        await sendRoomSignal(
          'renegotiate-offer',
          {
            offerId: renegOfferId,
            sentAt,
            senderId: currentUserRef.current.id,
            sdp: offerPayload,
          },
          { preferHttpAlso: true }
        );
        if (renegotiateRetryTimerRef.current !== null) {
          window.clearTimeout(renegotiateRetryTimerRef.current);
        }
        renegotiateRetryTimerRef.current = window.setTimeout(() => {
          renegotiateRetryTimerRef.current = null;
          const activePc = pcRef.current;
          if (
            !closedRef.current &&
            activePc === pc &&
            activePc.signalingState === 'have-local-offer' &&
            activePc.localDescription &&
            activeRenegotiateOfferIdRef.current === renegOfferId
          ) {
            void sendRoomSignal(
              'renegotiate-offer',
              {
                offerId: renegOfferId,
                sentAt: Date.now(),
                senderId: currentUserRef.current.id,
                sdp: {
                  type: activePc.localDescription.type,
                  sdp: activePc.localDescription.sdp,
                },
              },
              { preferHttpAlso: true }
            );
          }
        }, 1600);
      } catch {
        // Ignore transient renegotiation failure; audio stays connected
      } finally {
        makingOfferRef.current = false;
      }
    },
    [callId, sendRoomSignal]
  );

  const stopScreenShareAndRestoreCamera = useCallback(async () => {
    if (stoppingScreenShareRef.current || closedRef.current) return;
    stoppingScreenShareRef.current = true;
    setTogglingScreenShare(true);

    try {
      const stream = localStreamRef.current;

      if (renegotiateRetryTimerRef.current !== null) {
        window.clearTimeout(renegotiateRetryTimerRef.current);
        renegotiateRetryTimerRef.current = null;
      }

      const findAudioSender = (activePc: RTCPeerConnection | null) => {
        if (!activePc || activePc.signalingState === 'closed') return undefined;
        const txs = activePc.getTransceivers();
        return activePc
          .getSenders()
          .find(
            (s) =>
              s.track?.kind === 'audio' ||
              (!s.track &&
                txs.some(
                  (tr) => tr.sender === s && tr.receiver.track?.kind === 'audio'
                ))
          );
      };

      const prevMicTrack =
        rawMicTrackBeforeMixRef.current ||
        stream?.getAudioTracks()[0] ||
        null;
      if (screenAudioMixerRef.current) {
        const audioSender = findAudioSender(pcRef.current);
        if (audioSender && prevMicTrack && prevMicTrack.readyState === 'live') {
          prevMicTrack.enabled = !micMutedRef.current;
          await audioSender.replaceTrack(prevMicTrack).catch(() => undefined);
        }
        try {
          screenAudioMixerRef.current.dispose();
        } catch {
          // ignore
        }
        screenAudioMixerRef.current = null;
      }
      if (screenAudioTrackRef.current) {
        try {
          screenAudioTrackRef.current.onended = null;
          screenAudioTrackRef.current.stop();
        } catch {
          // ignore
        }
        screenAudioTrackRef.current = null;
      }
      rawMicTrackBeforeMixRef.current = null;
      setScreenAudioActive(false);

      if (nativeScreenShareRef.current) {
        const nativeSession = nativeScreenShareRef.current;
        nativeScreenShareRef.current = null;
        await nativeSession.stop().catch(() => undefined);
      } else if (isNativeScreenShareAvailable()) {
        await stopNativeScreenShare();
      }

      if (screenTrackRef.current) {
        screenTrackRef.current.onended = null;
        if (stream) {
          stream.removeTrack(screenTrackRef.current);
        }
        try {
          screenTrackRef.current.stop();
        } catch {
          // ignore
        }
        screenTrackRef.current = null;
      }

      if (screenStreamRef.current) {
        stopMediaStream(screenStreamRef.current);
        screenStreamRef.current = null;
      }

      // Remove any leftover non-camera video tracks before restoring camera / voice state
      if (stream) {
        stream.getVideoTracks().forEach((t) => {
          stream.removeTrack(t);
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      }

      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      if (callType === 'video' && !closedRef.current && !isMinimizedRef.current) {
        void enableNativeSecureScreen();
      } else {
        void disableNativeSecureScreen();
      }

      // Voice call: detach video track cleanly without turning on camera
      if (callType !== 'video') {
        const pc = pcRef.current;
        if (pc && pc.signalingState !== 'closed') {
          const videoSender = pc
            .getSenders()
            .find(
              (s) =>
                s.track?.kind === 'video' ||
                (!s.track &&
                  pc
                    .getTransceivers()
                    .some(
                      (tr) => tr.sender === s && tr.receiver.track?.kind === 'video'
                    ))
            );
          if (videoSender) {
            await videoSender.replaceTrack(null).catch(() => undefined);
          }
        }
        setCameraOff(true);
        if (stream) {
          attachLocalStreamToVideo(stream);
        }
        void sendRoomSignal(
          'media-state',
          {
            senderId: currentUserRef.current.id,
            micMuted: micMutedRef.current,
            cameraOff: true,
            screenSharing: false,
          },
          { preferHttpAlso: true }
        );
        return;
      }

      const restoreCameraOff = preScreenShareCameraOffRef.current;
      const result = await acquireCameraTrackForFacingMode(
        facingModeRef.current,
        undefined,
        videoQualityModeRef.current
      );

      if (closedRef.current) {
        if (result.track) {
          try {
            result.track.stop();
          } catch {
            // ignore
          }
        }
        return;
      }

      if (result.track) {
        result.track.enabled = !restoreCameraOff;
        applyNativeVideoTrackHint(result.track, 'camera');

        const pc = pcRef.current;
        if (pc) {
          const videoSender = pc
            .getSenders()
            .find(
              (s) =>
                s.track?.kind === 'video' ||
                (!s.track &&
                  pc
                    .getTransceivers()
                    .some(
                      (tr) => tr.sender === s && tr.receiver.track?.kind === 'video'
                    ))
            );
          if (videoSender) {
            await videoSender.replaceTrack(result.track);
          } else if (stream) {
            pc.addTrack(result.track, stream);
          }
          await applyAdaptiveVideoSenderParameters(
            pc,
            'camera',
            videoQualityModeRef.current
          );
        }

        const activeLocalStream = stream || new MediaStream();
        activeLocalStream.addTrack(result.track);
        attachLocalStreamToVideo(activeLocalStream);
        setFacingMode(result.facingMode);
        setCameraOff(restoreCameraOff);
      } else {
        setCameraOff(true);
        if (stream) {
          attachLocalStreamToVideo(stream);
        }
      }

      void sendRoomSignal(
        'media-state',
        {
          senderId: currentUserRef.current.id,
          micMuted: micMutedRef.current,
          cameraOff: result.track ? restoreCameraOff : true,
          screenSharing: false,
        },
        { preferHttpAlso: true }
      );

      if (canAutoHideControls) {
        setControlsVisible(true);
        scheduleControlsAutoHide();
      }
    } catch {
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      if (callType === 'video' && !closedRef.current && !isMinimizedRef.current) {
        void enableNativeSecureScreen();
      } else {
        void disableNativeSecureScreen();
      }
    } finally {
      stoppingScreenShareRef.current = false;
      setTogglingScreenShare(false);
    }
  }, [attachLocalStreamToVideo, callType, canAutoHideControls, scheduleControlsAutoHide, sendRoomSignal]);

  const handleToggleScreenShare = async () => {
    if (togglingScreenShare) return;

    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }

    if (isScreenSharingRef.current) {
      await stopScreenShareAndRestoreCamera();
      return;
    }

    const useNativeAndroidProjection = isNativeScreenShareAvailable();
    const hasWebDisplayMedia =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function';

    if (!useNativeAndroidProjection && !hasWebDisplayMedia) {
      onNotifyToast(
        isNativeAndroidApk()
          ? 'Please update to the latest APK to use native Android screen sharing.'
          : 'Screen sharing is supported in the Android app and modern desktop browsers.'
      );
      return;
    }

    const pc = pcRef.current;
    if (!pc || (phaseRef.current !== 'connected' && phaseRef.current !== 'connecting')) {
      onNotifyToast('Wait for the call to connect before sharing your screen.');
      return;
    }

    setTogglingScreenShare(true);
    displayMediaPickerOpenRef.current = true;
    await disableNativeSecureScreen();

    let startedNativeSession: NativeScreenShareSession | null = null;
    try {
      let displayStream: MediaStream;
      let screenTrack: MediaStreamTrack | undefined;
      let capturedSystemAudioTrack: MediaStreamTrack | null = null;
      const wantDeviceAudio = shareDeviceAudioRef.current;

      if (useNativeAndroidProjection) {
        startedNativeSession = await startNativeScreenShareStream({
          maxDimension: videoQualityModeRef.current === 'data_saver' ? 720 : 960,
          fps: videoQualityModeRef.current === 'data_saver' ? 10 : 12,
          quality: videoQualityModeRef.current === 'data_saver' ? 60 : 72,
          shareAudio: wantDeviceAudio,
          onSystemStopped: () => {
            if (!closedRef.current && isScreenSharingRef.current) {
              void stopScreenShareAndRestoreCamera();
            }
          },
        });
        displayStream = startedNativeSession.stream;
        screenTrack = startedNativeSession.track;
        if (startedNativeSession.audioActive && startedNativeSession.audioTrack) {
          capturedSystemAudioTrack = startedNativeSession.audioTrack;
        }
      } else {
        try {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30, max: 30 } },
            audio: wantDeviceAudio
              ? {
                  echoCancellation: false,
                  noiseSuppression: false,
                  autoGainControl: false,
                }
              : false,
          });
        } catch (displayErr) {
          const errName =
            displayErr && typeof displayErr === 'object' && 'name' in displayErr
              ? String((displayErr as { name?: unknown }).name || '')
              : '';
          if (
            !wantDeviceAudio ||
            errName === 'NotAllowedError' ||
            errName === 'AbortError'
          ) {
            throw displayErr;
          }
          // Fallback cleanly to video-only if browser rejects system audio constraints
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30, max: 30 } },
            audio: false,
          });
        }
        screenTrack = displayStream.getVideoTracks()[0];
        capturedSystemAudioTrack = displayStream.getAudioTracks()[0] || null;
      }
      displayMediaPickerOpenRef.current = false;

      if (!screenTrack) {
        if (startedNativeSession) {
          await startedNativeSession.stop().catch(() => undefined);
        } else {
          stopMediaStream(displayStream);
        }
        if (callType === 'video' && !closedRef.current && !isMinimizedRef.current) {
          void enableNativeSecureScreen();
        }
        onNotifyToast('No screen video track was selected.');
        return;
      }

      if (closedRef.current || !pcRef.current) {
        if (startedNativeSession) {
          await startedNativeSession.stop().catch(() => undefined);
        } else {
          stopMediaStream(displayStream);
        }
        void disableNativeSecureScreen();
        return;
      }

      preScreenShareCameraOffRef.current = cameraOffRef.current;
      applyNativeVideoTrackHint(screenTrack, 'screen');

      const activePc = pcRef.current;
      const transceivers = activePc.getTransceivers();
      const videoSender = activePc
        .getSenders()
        .find(
          (s) =>
            s.track?.kind === 'video' ||
            (!s.track &&
              transceivers.some(
                (tr) => tr.sender === s && tr.receiver.track?.kind === 'video'
              ))
        );

      const stream = localStreamRef.current || new MediaStream();
      localStreamRef.current = stream;
      let needsRenegotiation = false;

      if (videoSender) {
        const matchedTr = transceivers.find((tr) => tr.sender === videoSender);
        if (
          matchedTr &&
          (matchedTr.direction === 'recvonly' || matchedTr.direction === 'inactive')
        ) {
          matchedTr.direction = 'sendrecv';
          needsRenegotiation = true;
        }
        await videoSender.replaceTrack(screenTrack);
      } else {
        activePc.addTrack(screenTrack, stream);
        needsRenegotiation = true;
      }

      await applyAdaptiveVideoSenderParameters(
        activePc,
        'screen',
        videoQualityModeRef.current
      );

      // Stop and detach camera video tracks while screen sharing (keeping mic audio intact)
      stream.getVideoTracks().forEach((oldTrack) => {
        if (oldTrack.id === screenTrack!.id) return;
        stream.removeTrack(oldTrack);
        try {
          oldTrack.stop();
        } catch {
          // ignore
        }
      });

      stream.addTrack(screenTrack);
      nativeScreenShareRef.current = startedNativeSession;
      startedNativeSession = null;
      screenStreamRef.current = displayStream;
      screenTrackRef.current = screenTrack;
      isScreenSharingRef.current = true;

      screenTrack.onended = () => {
        if (!closedRef.current && isScreenSharingRef.current) {
          void stopScreenShareAndRestoreCamera();
        } else if (callType === 'video' && !closedRef.current && !isMinimizedRef.current) {
          void enableNativeSecureScreen();
        } else {
          void disableNativeSecureScreen();
        }
      };

      // Mix microphone + captured device/YouTube audio cleanly onto the outgoing WebRTC audio sender
      let audioMixedSuccessfully = false;
      if (capturedSystemAudioTrack) {
        const audioSender = activePc
          .getSenders()
          .find(
            (s) =>
              s.track?.kind === 'audio' ||
              (!s.track &&
                transceivers.some(
                  (tr) => tr.sender === s && tr.receiver.track?.kind === 'audio'
                ))
          );
        const origMicTrack =
          stream.getAudioTracks()[0] || audioSender?.track || null;
        const mixer = createCallAudioMixer({
          micTrack: origMicTrack,
          systemAudioTrack: capturedSystemAudioTrack,
          initialMicMuted: micMutedRef.current,
          initialSystemMuted: !wantDeviceAudio,
        });
        if (mixer && audioSender) {
          try {
            await audioSender.replaceTrack(mixer.mixedTrack);
            screenAudioMixerRef.current = mixer;
            rawMicTrackBeforeMixRef.current = origMicTrack;
            screenAudioTrackRef.current = capturedSystemAudioTrack;
            audioMixedSuccessfully = true;
            capturedSystemAudioTrack.onended = () => {
              if (screenAudioTrackRef.current === capturedSystemAudioTrack) {
                setScreenAudioActive(false);
              }
            };
          } catch {
            mixer.dispose();
          }
        } else if (mixer) {
          mixer.dispose();
        }
      }
      setScreenAudioActive(audioMixedSuccessfully);

      setIsScreenSharing(true);
      setCameraOff(false);
      attachLocalStreamToVideo(stream);

      if (needsRenegotiation) {
        await triggerMidCallRenegotiation(activePc);
      }

      if (audioMixedSuccessfully && wantDeviceAudio) {
        onNotifyToast('Screen & device audio sharing started.');
      } else if (wantDeviceAudio && !audioMixedSuccessfully) {
        onNotifyToast(
          useNativeAndroidProjection
            ? 'Screen shared (device audio needs Android 10+ & mic permission).'
            : 'Screen shared (check "Share audio" in browser prompt for media sound).'
        );
      }

      void sendRoomSignal(
        'media-state',
        {
          senderId: currentUserRef.current.id,
          micMuted: micMutedRef.current,
          cameraOff: false,
          screenSharing: true,
        },
        { preferHttpAlso: true }
      );
    } catch (err) {
      if (startedNativeSession) {
        await startedNativeSession.stop().catch(() => undefined);
      }
      if (callType === 'video' && !closedRef.current && !isMinimizedRef.current) {
        void enableNativeSecureScreen();
      } else {
        void disableNativeSecureScreen();
      }
      const errName =
        err && typeof err === 'object' && 'name' in err
          ? String((err as { name?: string }).name || '')
          : '';
      if (errName === 'NotAllowedError' || errName === 'AbortError') {
        // User cancelled screen picker or denied permission — keep existing call/camera active
        return;
      }
      onNotifyToast(
        useNativeAndroidProjection
          ? 'Could not start Android screen sharing. Please try again.'
          : 'Could not start screen sharing on this browser.'
      );
    } finally {
      displayMediaPickerOpenRef.current = false;
      if (
        !isScreenSharingRef.current &&
        callType === 'video' &&
        !closedRef.current &&
        !isMinimizedRef.current
      ) {
        void enableNativeSecureScreen();
      } else if (closedRef.current || isMinimizedRef.current) {
        void disableNativeSecureScreen();
      }
      setTogglingScreenShare(false);
    }
  };

  const handleToggleShareDeviceAudio = async () => {
    const nextEnabled = !shareDeviceAudioRef.current;
    shareDeviceAudioRef.current = nextEnabled;
    setShareDeviceAudio(nextEnabled);

    if (canAutoHideControls) {
      setControlsVisible(true);
      scheduleControlsAutoHide();
    }

    if (!isScreenSharingRef.current) {
      onNotifyToast(
        nextEnabled
          ? 'Device audio will be shared when you start screen share.'
          : 'Screen share will start without device audio.'
      );
      return;
    }

    // Active screen share: mute/unmute existing WebRTC audio mixer & native capture live
    if (screenAudioMixerRef.current) {
      screenAudioMixerRef.current.setSystemMuted(!nextEnabled);
      if (nativeScreenShareRef.current) {
        await nativeScreenShareRef.current
          .setShareAudioEnabled(nextEnabled)
          .catch(() => false);
      }
      onNotifyToast(
        nextEnabled
          ? 'Device audio sharing ON.'
          : 'Device audio muted (your mic is still independent).'
      );
      return;
    }

    // If native Android screen share started with audio OFF and user turns it ON mid-share,
    // activate AudioPlaybackCapture lazily on the active MediaProjection and attach mixer.
    const nativeSession = nativeScreenShareRef.current;
    const activePc = pcRef.current;
    if (nextEnabled && nativeSession && activePc && activePc.signalingState !== 'closed') {
      const becameActive = await nativeSession
        .setShareAudioEnabled(true)
        .catch(() => false);
      const liveTrack = nativeSession.audioTrack;
      if (becameActive && liveTrack) {
        const txs = activePc.getTransceivers();
        const audioSender = activePc
          .getSenders()
          .find(
            (s) =>
              s.track?.kind === 'audio' ||
              (!s.track &&
                txs.some(
                  (tr) => tr.sender === s && tr.receiver.track?.kind === 'audio'
                ))
          );
        const origMicTrack =
          localStreamRef.current?.getAudioTracks()[0] ||
          audioSender?.track ||
          null;
        const mixer = createCallAudioMixer({
          micTrack: origMicTrack,
          systemAudioTrack: liveTrack,
          initialMicMuted: micMutedRef.current,
          initialSystemMuted: false,
        });
        if (mixer && audioSender) {
          try {
            await audioSender.replaceTrack(mixer.mixedTrack);
            screenAudioMixerRef.current = mixer;
            rawMicTrackBeforeMixRef.current = origMicTrack;
            screenAudioTrackRef.current = liveTrack;
            setScreenAudioActive(true);
            onNotifyToast('Device audio sharing ON.');
            return;
          } catch {
            mixer.dispose();
          }
        } else if (mixer) {
          mixer.dispose();
        }
      }
      onNotifyToast(
        'Device audio unavailable on this Android version or without mic permission.'
      );
      return;
    }

    if (nextEnabled) {
      onNotifyToast(
        'Stop & restart Screen Share with "Share audio" enabled to include media sound.'
      );
    } else {
      onNotifyToast('Device audio OFF.');
    }
  };

  // Enforce Android FLAG_SECURE ONLY while an active 1-on-1 Video Call overlay is open and expanded.
  // Clears immediately when ringing on lock screen, minimized, ended, voice-only, or screen-sharing.
  const shouldEnforceVideoCallScreenSecurity =
    callType === 'video' &&
    phase !== 'incoming_ringing' &&
    !isMinimized &&
    !isScreenSharing &&
    !togglingScreenShare;

  useEffect(() => {
    if (shouldEnforceVideoCallScreenSecurity) {
      void enableNativeSecureScreen();
    } else {
      void disableNativeSecureScreen();
    }
  }, [shouldEnforceVideoCallScreenSecurity]);

  useEffect(() => {
    return () => {
      void disableNativeSecureScreen();
    };
  }, []);

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture fails
    }

    const stageRect = stageRef.current?.getBoundingClientRect();
    const pipRect = pipContainerRef.current?.getBoundingClientRect();
    let minX = -220;
    let maxX = 4;
    let minY = 0;
    let maxY = 380;

    if (pipRect) {
      const vw =
        typeof window !== 'undefined'
          ? window.innerWidth
          : stageRect?.width || 390;
      const vh =
        typeof window !== 'undefined'
          ? window.innerHeight
          : stageRect?.height || 844;
      const safeLeft = (stageRect ? Math.max(stageRect.left, 0) : 0) + 12;
      const safeRight = (stageRect ? Math.min(stageRect.right, vw) : vw) - 12;
      const safeTop = (stageRect ? Math.max(stageRect.top, 0) : 0) + 84;
      const safeBottom =
        (stageRect ? Math.min(stageRect.bottom, vh) : vh) - 120;

      const baseLeft = pipRect.left - pipOffset.x;
      const baseTop = pipRect.top - pipOffset.y;
      minX = safeLeft - baseLeft;
      maxX = Math.max(minX, safeRight - pipRect.width - baseLeft);
      minY = safeTop - baseTop;
      maxY = Math.max(minY, safeBottom - pipRect.height - baseTop);
    }

    pipDragStartRef.current = {
      pointerId: e.pointerId,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: pipOffset.x,
      startY: pipOffset.y,
      minX,
      maxX,
      minY,
      maxY,
      hasMoved: false,
    };
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.pointerX;
    const dy = e.clientY - drag.pointerY;
    if (!drag.hasMoved && Math.hypot(dx, dy) >= 6) {
      drag.hasMoved = true;
    }
    if (!drag.hasMoved) return;
    setPipOffset({
      x: Math.max(drag.minX, Math.min(drag.maxX, drag.startX + dx)),
      y: Math.max(drag.minY, Math.min(drag.maxY, drag.startY + dy)),
    });
  };

  const handlePipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const startState = pipDragStartRef.current;
    if (startState && startState.pointerId === e.pointerId) {
      pipDragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (!startState.hasMoved && phase === 'connected' && showRemoteVideoSurface) {
        setIsPipSwapped((prev) => !prev);
      }
    }
  };

  const handlePipPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pipDragStartRef.current?.pointerId === e.pointerId) {
      pipDragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleMiniPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture fails
    }

    const miniRect = miniWindowRef.current?.getBoundingClientRect();
    let minX = -220;
    let maxX = 4;
    let minY = -48;
    let maxY = 500;

    if (miniRect && typeof window !== 'undefined') {
      const pad = 12;
      const baseLeft = miniRect.left - miniPosOffset.x;
      const baseTop = miniRect.top - miniPosOffset.y;
      minX = pad - baseLeft;
      maxX = Math.max(minX, window.innerWidth - miniRect.width - pad - baseLeft);
      minY = pad - baseTop;
      maxY = Math.max(minY, window.innerHeight - miniRect.height - pad - baseTop);
    }

    miniDragStartRef.current = {
      pointerId: e.pointerId,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: miniPosOffset.x,
      startY: miniPosOffset.y,
      minX,
      maxX,
      minY,
      maxY,
      hasMoved: false,
    };
  };

  const handleMiniPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = miniDragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.pointerX;
    const dy = e.clientY - drag.pointerY;
    if (!drag.hasMoved && Math.hypot(dx, dy) >= 6) {
      drag.hasMoved = true;
    }
    if (!drag.hasMoved) return;
    setMiniPosOffset({
      x: Math.max(drag.minX, Math.min(drag.maxX, drag.startX + dx)),
      y: Math.max(drag.minY, Math.min(drag.maxY, drag.startY + dy)),
    });
  };

  const handleMiniPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const startState = miniDragStartRef.current;
    if (startState && startState.pointerId === e.pointerId) {
      miniDragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (!startState.hasMoved) {
        setIsMinimized(false);
        setControlsVisible(true);
      }
    }
  };

  const handleMiniPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (miniDragStartRef.current?.pointerId === e.pointerId) {
      miniDragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const showRemoteVideoSurface =
    (phase === 'connecting' || phase === 'connected') &&
    hasRemoteVideo &&
    (remoteScreenSharing || (callType === 'video' && !remoteCameraOff));

  const canShowLocalPreview =
    phase !== 'incoming_ringing' &&
    hasLocalStream &&
    (isScreenSharing || (callType === 'video' && !cameraOff));

  const isSwappedInFull = !isMinimized && showRemoteVideoSurface && isPipSwapped;
  const mainShowsLocal = isSwappedInFull;
  const activeWatermarkPos = WATERMARK_POSITIONS[watermarkSlot % WATERMARK_POSITIONS.length];
  const watermarkTimeLabel = formatWatermarkTimestamp(watermarkNow);
  const watermarkIdentityLabel = formatWatermarkIdentity(
    currentUser.phone,
    currentUser.id
  );
  const watermarkText = `${currentUser.full_name} • ${watermarkIdentityLabel} • ${watermarkTimeLabel}`;
  const canShareScreenInCall =
    isNativeAndroidApk() ||
    (typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function');

  const statusLabel =
    phase === 'incoming_ringing'
      ? `Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call`
      : phase === 'outgoing_ringing'
        ? isPeerBusyWaiting
          ? `${peer.full_name} is on another call (Waiting)...`
          : 'Ringing...'
        : phase === 'connecting'
          ? 'Connecting...'
          : formatCallDurationTimer(elapsedSeconds);

  const renderCallWaitingBanner = (floatingTop: boolean) => {
    if (!waitingCall || privacyCurtainActive) return null;
    return (
      <div
        role="region"
        aria-label={`Incoming waiting ${waitingCall.callType} call from ${waitingCall.peer.full_name}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`${
          floatingTop
            ? 'fixed top-[max(0.75rem,env(safe-area-inset-top))] z-[65]'
            : 'absolute top-[max(1rem,env(safe-area-inset-top))] z-[55]'
        } left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md rounded-2xl bg-[#0F2419]/95 backdrop-blur-xl border border-emerald-400/45 px-3 py-2.5 shadow-2xl flex items-center justify-between gap-2.5 text-white`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <Avatar
              src={waitingCall.peer.avatar_url}
              name={waitingCall.peer.full_name}
              size="sm"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0F2419] animate-pulse" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate leading-tight">
              {waitingCall.peer.full_name}
            </p>
            <p className="text-[11px] text-emerald-300 font-medium truncate leading-tight mt-0.5">
              {waitingCall.callType === 'video' ? 'Incoming Video Call' : 'Incoming Voice Call'} · Waiting
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={switchingToWaitingCall}
            onClick={(e) => {
              e.stopPropagation();
              onDeclineWaitingCall?.();
            }}
            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-red-600/90 hover:bg-red-500 active:scale-95 text-white text-[11px] font-semibold transition-all disabled:opacity-50"
          >
            Decline
          </button>
          <button
            type="button"
            disabled={switchingToWaitingCall}
            onClick={(e) => {
              e.stopPropagation();
              void handleSwitchToWaitingCall();
            }}
            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-[#15803D] hover:bg-emerald-500 active:scale-95 text-white text-[11px] font-semibold flex items-center gap-1 transition-all disabled:opacity-60"
          >
            {switchingToWaitingCall ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : null}
            <span>End &amp; Accept</span>
          </button>
        </div>
      </div>
    );
  };

  // Voice-only minimized pill (no video streams needed)
  if (isMinimized && callType === 'voice') {
    return (
      <>
        {renderCallWaitingBanner(true)}
        <audio ref={setRemoteAudioElement} autoPlay playsInline className="hidden" />
        <audio
          ref={setRemotePumpAudioElement}
          autoPlay
          playsInline
          muted
          className="hidden"
        />
        <div
          ref={miniWindowRef}
          onPointerDown={handleMiniPointerDown}
          onPointerMove={handleMiniPointerMove}
          onPointerUp={handleMiniPointerUp}
          onPointerCancel={handleMiniPointerCancel}
          style={{
            transform: `translate3d(${miniPosOffset.x}px, ${miniPosOffset.y}px, 0)`,
            willChange: 'transform',
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsMinimized(false);
            }
          }}
          aria-label={`Minimized voice call with ${peer.full_name} — drag to move or tap to return to full screen`}
          className="fixed top-[84px] right-4 z-50 rounded-full bg-[#14532D]/95 backdrop-blur-md border border-white/25 text-white shadow-2xl pl-2 pr-2 py-1.5 flex items-center gap-2.5 max-w-[260px] touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="relative shrink-0 pointer-events-none">
            <Avatar src={peer.avatar_url} name={peer.full_name} size="sm" />
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#14532D] ${
                isReconnecting
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-emerald-400 animate-pulse'
              }`}
            />
          </div>

          <div className="min-w-0 flex-1 pointer-events-none">
            <p className="text-xs font-semibold text-white truncate leading-tight">
              {peer.full_name}
            </p>
            <p
              className={`text-[10px] font-mono tabular-nums truncate ${
                isReconnecting
                  ? 'text-amber-200 font-sans font-semibold animate-pulse'
                  : 'text-emerald-200'
              }`}
            >
              {isReconnecting ? 'Reconnecting...' : statusLabel}
            </p>
          </div>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void handleEndCall();
            }}
            aria-label="End call"
            title="End Call"
            className="w-8 h-8 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </>
    );
  }

  const pipRestingClasses =
    'absolute top-[calc(max(env(safe-area-inset-top,0px),28px)+64px)] right-4 z-30 w-[110px] h-[150px] sm:w-[132px] sm:h-[180px] rounded-2xl overflow-hidden border-2 border-white/35 bg-[#0F2419] shadow-2xl touch-none select-none cursor-grab active:cursor-grabbing';

  return (
    <div
      ref={isMinimized ? miniWindowRef : undefined}
      role="dialog"
      aria-modal={!isMinimized}
      aria-label={`${callType === 'video' ? 'Video' : 'Voice'} call with ${peer.full_name}`}
      onPointerDown={isMinimized ? handleMiniPointerDown : undefined}
      onPointerMove={isMinimized ? handleMiniPointerMove : undefined}
      onPointerUp={isMinimized ? handleMiniPointerUp : undefined}
      onPointerCancel={isMinimized ? handleMiniPointerCancel : undefined}
      onClick={() => {
        if (remoteAudioRef.current && remoteAudioRef.current.paused && remoteStreamRef.current) {
          void remoteAudioRef.current.play().catch(() => undefined);
        }
      }}
      style={
        isMinimized
          ? {
              transform: `translate3d(${miniPosOffset.x}px, ${miniPosOffset.y}px, 0)`,
              willChange: 'transform',
            }
          : undefined
      }
      className={
        isMinimized
          ? 'fixed top-[calc(max(env(safe-area-inset-top,0px),28px)+60px)] right-4 z-50 w-[132px] h-[184px] rounded-2xl overflow-hidden border-2 border-white/30 bg-[#0F2419] text-white shadow-2xl flex flex-col touch-none select-none cursor-grab active:cursor-grabbing'
          : 'fixed inset-0 z-50 bg-[#0B141A] text-white flex flex-col overflow-hidden select-none'
      }
    >
      {/* Dedicated unmuted remote audio element + silent WebRTC pump for Web Audio boost */}
      <audio ref={setRemoteAudioElement} autoPlay playsInline className="hidden" />
      <audio
        ref={setRemotePumpAudioElement}
        autoPlay
        playsInline
        muted
        className="hidden"
      />

      {/* Unified Call Viewport Stage — persistent Remote & Local <video> elements NEVER unmount or detach across Minimize or PiP Swap */}
      <div
        ref={stageRef}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (moreMenuOpen) {
            setMoreMenuOpen(false);
            if (canAutoHideControls) {
              scheduleControlsAutoHide();
            }
            return;
          }
          if (!isMinimized && canAutoHideControls) {
            setControlsVisible((prev) => !prev);
          }
        }}
        className="relative isolate flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-gradient-to-b from-[#0F2419] via-[#0B141A] to-[#070E12] select-none"
      >
        {/* Persistent Dedicated Remote Video Slot (full-screen z-10, mini background z-10, or swapped PiP z-30) */}
        {(callType === 'video' || remoteScreenSharing || hasRemoteVideo) && (
          <div
            ref={isSwappedInFull ? pipContainerRef : undefined}
            onClick={isSwappedInFull ? (e) => e.stopPropagation() : undefined}
            onPointerDown={isSwappedInFull ? handlePipPointerDown : undefined}
            onPointerMove={isSwappedInFull ? handlePipPointerMove : undefined}
            onPointerUp={isSwappedInFull ? handlePipPointerUp : undefined}
            onPointerCancel={isSwappedInFull ? handlePipPointerCancel : undefined}
            style={
              isSwappedInFull
                ? {
                    transform: `translate3d(${pipOffset.x}px, ${pipOffset.y}px, 0)`,
                    willChange: 'transform',
                  }
                : undefined
            }
            className={
              isSwappedInFull
                ? `${pipRestingClasses} ${
                    showRemoteVideoSurface
                      ? 'opacity-100'
                      : 'opacity-0 pointer-events-none'
                  }`
                : `absolute inset-0 z-10 transition-opacity duration-200 ${
                    showRemoteVideoSurface
                      ? 'opacity-100'
                      : 'opacity-0 pointer-events-none'
                  }`
            }
          >
            <video
              ref={setRemoteVideoElement}
              muted
              autoPlay
              playsInline
              disablePictureInPicture
              controlsList="nodownload noplaybackrate"
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (callType === 'video' && phase !== 'incoming_ringing') {
                  triggerPrivacyCaptureShield('Video context menu capture attempt blocked');
                }
              }}
              onLoadedMetadata={(e) => {
                void e.currentTarget.play().catch(() => undefined);
              }}
              style={{
                transform: 'translateZ(0)',
                filter: 'none',
                WebkitFilter: 'none',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
              className={`w-full h-full select-none ${
                remoteScreenSharing ? 'object-contain bg-black' : 'object-cover'
              }`}
            />
            {isSwappedInFull && (
              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-medium text-white/90 pointer-events-none">
                {peer.full_name.split(' ')[0]}
              </span>
            )}
          </div>
        )}

        {/* Persistent Dedicated Local Video Slot (PiP z-30, mini corner z-30, or swapped full-screen z-10) */}
        {(callType === 'video' || isScreenSharing) && (
          <div
            ref={!isMinimized && !isSwappedInFull ? pipContainerRef : undefined}
            onClick={
              !isMinimized && !isSwappedInFull
                ? (e) => e.stopPropagation()
                : undefined
            }
            onPointerDown={
              !isMinimized && !isSwappedInFull ? handlePipPointerDown : undefined
            }
            onPointerMove={
              !isMinimized && !isSwappedInFull ? handlePipPointerMove : undefined
            }
            onPointerUp={
              !isMinimized && !isSwappedInFull ? handlePipPointerUp : undefined
            }
            onPointerCancel={
              !isMinimized && !isSwappedInFull ? handlePipPointerCancel : undefined
            }
            style={
              !isMinimized && !isSwappedInFull
                ? {
                    transform: `translate3d(${pipOffset.x}px, ${pipOffset.y}px, 0)`,
                    willChange: 'transform',
                  }
                : undefined
            }
            aria-label={
              !isMinimized && !isSwappedInFull
                ? 'Self camera preview — drag to move or tap to swap view'
                : undefined
            }
            className={
              isMinimized
                ? `absolute top-2 right-2 z-30 w-[40px] h-[54px] rounded-lg overflow-hidden border border-white/40 bg-black shadow-md pointer-events-none ${
                    canShowLocalPreview ? 'opacity-100' : 'opacity-0'
                  }`
                : isSwappedInFull
                  ? `absolute inset-0 z-10 transition-opacity duration-200 ${
                      canShowLocalPreview
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    }`
                  : `${pipRestingClasses} ${
                      canShowLocalPreview
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    }`
            }
          >
            <video
              ref={setLocalVideoElement}
              muted
              autoPlay
              playsInline
              disablePictureInPicture
              controlsList="nodownload noplaybackrate"
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (callType === 'video' && phase !== 'incoming_ringing') {
                  triggerPrivacyCaptureShield('Video context menu capture attempt blocked');
                }
              }}
              onLoadedMetadata={(e) => {
                void e.currentTarget.play().catch(() => undefined);
              }}
              style={{
                transform:
                  !isScreenSharing && facingMode === 'user' && mirrorSelfView
                    ? 'scaleX(-1) translateZ(0)'
                    : 'translateZ(0)',
                filter: 'none',
                WebkitFilter: 'none',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
              className={`w-full h-full select-none ${
                isScreenSharing ? 'object-contain bg-black' : 'object-cover'
              }`}
            />
            {!isMinimized && !isSwappedInFull && (
              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-medium text-white/90 pointer-events-none">
                {isScreenSharing ? 'Screen' : 'You'}
              </span>
            )}
          </div>
        )}

        {/* Minimized Window Quick Expand & End Controls */}
        {isMinimized && (
          <>
            {!showRemoteVideoSurface && (
              <div className="relative z-20 w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-b from-[#14532D] to-[#0B141A] pointer-events-none">
                <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-white/25 mb-1.5">
                  {peer.avatar_url ? (
                    <img
                      src={peer.avatar_url}
                      alt={peer.full_name}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Avatar name={peer.full_name} size="md" />
                  )}
                </div>
                <p className="text-[11px] font-semibold text-white truncate max-w-full">
                  {peer.full_name.split(' ')[0]}
                </p>
              </div>
            )}

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized(false);
                setControlsVisible(true);
              }}
              aria-label="Expand call to full screen"
              title="Expand Call"
              className="absolute top-2 left-2 z-40 w-6 h-6 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs flex items-center justify-center text-white active:scale-95"
            >
              <Maximize2 className="w-3 h-3" />
            </button>

            <div className="absolute bottom-0 inset-x-0 z-40 px-2 py-1.5 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-center justify-between gap-1.5">
              <span
                className={`text-[10px] font-mono tabular-nums truncate pointer-events-none ${
                  isReconnecting
                    ? 'text-amber-300 font-sans font-semibold animate-pulse'
                    : 'text-emerald-300 font-semibold'
                }`}
              >
                {isReconnecting ? 'Reconnecting...' : statusLabel}
              </span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleEndCall();
                }}
                aria-label="End call"
                title="End Call"
                className="w-7 h-7 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}

        {/* Expanded Full-Screen Avatar / Status Centerpiece (ringing, connecting, voice, or cam off) */}
        {!isMinimized &&
          (!showRemoteVideoSurface || (mainShowsLocal && !canShowLocalPreview)) && (
            <div className="relative z-20 flex flex-col items-center text-center px-6 space-y-5">
              <div className="relative">
                {(phase === 'incoming_ringing' || phase === 'outgoing_ringing') && (
                  <span
                    aria-hidden="true"
                    className="absolute -inset-3 rounded-full border-2 border-[#15803D]/55 animate-ping"
                  />
                )}
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full ring-4 ring-white/15 shadow-2xl overflow-hidden bg-[#14532D] flex items-center justify-center">
                  {peer.avatar_url ? (
                    <img
                      src={peer.avatar_url}
                      alt={peer.full_name}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Avatar name={peer.full_name} size="lg" />
                  )}
                </div>
              </div>

              <div className="space-y-1.5 max-w-sm">
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                  {peer.full_name}
                </h2>
                <p className="text-sm text-white/80 font-medium">
                  {formatMemberRelationAndTitle(peer)}
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums text-emerald-300">
                    {statusLabel}
                  </span>
                </p>
                {phase === 'connected' && isReconnecting && (
                  <div className="pt-1 flex justify-center">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 text-xs font-semibold animate-pulse">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      Reconnecting...
                    </span>
                  </div>
                )}
                {phase === 'connected' && remoteCameraOff && callType === 'video' && (
                  <p className="text-xs text-white/65 pt-1">
                    {peer.full_name} turned off their camera
                  </p>
                )}
              </div>
            </div>
          )}

        {/* Top Bar with Minimize, Browser PiP & Measured Contrast Scrim (z-40) */}
        {!isMinimized && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ transform: 'translateZ(0)' }}
            className={`absolute top-0 left-0 right-0 z-40 px-4 pt-[max(env(safe-area-inset-top,0px),28px)] pb-8 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-start justify-between gap-3 transition-all duration-300 ease-out pointer-events-none ${
              shouldShowControls
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 -translate-y-4'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {phase !== 'incoming_ringing' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMinimized(true);
                  }}
                  aria-label="Minimize call"
                  title="Minimize Call"
                  className={`w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center shrink-0 active:scale-95 transition-all ${
                    shouldShowControls ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              )}
              <div className="min-w-0 space-y-0.5 pt-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300/90">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Private Family Call</span>
                </div>
                {showRemoteVideoSurface && (
                  <>
                    <h3 className="text-base sm:text-lg font-semibold text-white truncate">
                      {mainShowsLocal
                        ? isScreenSharing
                          ? 'Your Shared Screen'
                          : 'You (Self Camera)'
                        : peer.full_name}
                    </h3>
                    <div className="text-xs font-mono tabular-nums text-white/85 flex flex-wrap items-center gap-2">
                      <span>{statusLabel}</span>
                      {remoteScreenSharing && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/45 text-emerald-200 font-sans font-semibold">
                          <ScreenShare className="w-3 h-3 shrink-0" />
                          Sharing Screen
                        </span>
                      )}
                      {isReconnecting && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/45 text-amber-200 font-sans font-semibold animate-pulse">
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                          Reconnecting...
                        </span>
                      )}
                      {remoteMicMuted && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <MicOff className="w-3 h-3" />
                          {peer.full_name.split(' ')[0]} Muted
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Top-right slot intentionally reserved (Browser Picture-in-Picture disabled for video privacy) */}
          </div>
        )}

        {/* Dynamic Moving Privacy Watermark Overlay across active Video Call (shifts every 15s) */}
        {!isMinimized &&
          callType === 'video' &&
          phase !== 'incoming_ringing' &&
          !privacyCurtainActive && (
            <div
              aria-hidden="true"
              className="absolute inset-0 z-[25] pointer-events-none select-none overflow-hidden"
            >
              <div
                style={{
                  top: activeWatermarkPos.top,
                  left: activeWatermarkPos.left,
                }}
                className={`absolute -translate-x-1/2 max-w-[calc(100%-2rem)] transition-all duration-1000 ease-in-out ${activeWatermarkPos.rotate} px-3 py-1.5 rounded-lg bg-black/15 border border-white/10 backdrop-blur-[1px]`}
              >
                <p className="text-[11px] sm:text-xs font-semibold font-mono tabular-nums text-white/30 tracking-wide whitespace-nowrap truncate">
                  {watermarkText}
                </p>
              </div>
              <div className="absolute bottom-[22%] right-[6%] max-w-[calc(100%-2rem)] -rotate-12 opacity-60">
                <p className="text-[10px] font-semibold font-mono tabular-nums text-white/25 tracking-wide whitespace-nowrap truncate">
                  {watermarkText}
                </p>
              </div>
            </div>
          )}

        {/* Compact WhatsApp/SIM-Style 1-to-1 Call Waiting Banner (Decline | End & Accept) */}
        {renderCallWaitingBanner(isMinimized)}

        {/* Remote Device Privacy Shield Alert Banner */}
        {!isMinimized && callType === 'video' && remotePrivacyAlert && !privacyCurtainActive && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-[max(4.75rem,calc(env(safe-area-inset-top)+3.75rem))] left-1/2 -translate-x-1/2 z-[45] w-[calc(100%-2rem)] max-w-md rounded-2xl bg-red-950/95 backdrop-blur-md border border-red-400/60 px-3.5 py-2.5 shadow-2xl flex items-center gap-2.5"
          >
            <ShieldAlert className="w-4.5 h-4.5 text-red-300 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-red-100">
              {remotePrivacyAlert}
            </span>
          </div>
        )}

        {/* Compact Floating Active Screen Share Banner with Direct Stop Button (voice & video calls) */}
        {!isMinimized && isScreenSharing && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={
              remotePrivacyAlert
                ? { top: 'max(8.25rem, calc(env(safe-area-inset-top) + 7.25rem))' }
                : undefined
            }
            className="absolute top-[max(4.75rem,calc(env(safe-area-inset-top)+3.75rem))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-[#0B2216]/94 backdrop-blur-xl border border-emerald-400/50 pl-3.5 pr-2 py-2 shadow-2xl flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
              </span>
              <span className="text-xs sm:text-[13px] font-semibold text-white truncate">
                {screenAudioActive && shareDeviceAudio
                  ? 'Sharing screen + audio'
                  : "You're sharing your screen"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label={
                  shareDeviceAudio && screenAudioActive
                    ? 'Mute device audio'
                    : 'Share device audio'
                }
                title={
                  screenAudioActive
                    ? shareDeviceAudio
                      ? 'Device audio ON (tap to mute)'
                      : 'Device audio muted (tap to unmute)'
                    : 'Enable device audio'
                }
                onClick={() => void handleToggleShareDeviceAudio()}
                className={`min-h-[34px] min-w-[34px] px-2 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center active:scale-95 transition-all ${
                  shareDeviceAudio && screenAudioActive
                    ? 'bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/40'
                    : 'bg-white/12 hover:bg-white/20 text-white/75 border border-white/15'
                }`}
              >
                {shareDeviceAudio && screenAudioActive ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={togglingScreenShare}
                onClick={() => void stopScreenShareAndRestoreCamera()}
                className="min-h-[34px] px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-md disabled:opacity-60 transition-all"
              >
                {togglingScreenShare ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ScreenShareOff className="w-3.5 h-3.5" />
                )}
                <span>Stop</span>
              </button>
            </div>
          </div>
        )}

        {/* Instant Solid Dark Anti-Capture Privacy Curtain (covers both Full & Minimized video feeds) */}
        {callType === 'video' && privacyCurtainActive && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute inset-0 z-[70] bg-[#070B0E] flex flex-col items-center justify-center text-center select-none ${
              isMinimized ? 'p-2.5 gap-2' : 'p-6 gap-4'
            }`}
          >
            <div
              className={`rounded-full bg-red-500/15 border border-red-400/45 flex items-center justify-center text-red-400 ${
                isMinimized ? 'w-10 h-10' : 'w-20 h-20'
              }`}
            >
              <ShieldAlert className={isMinimized ? 'w-5 h-5' : 'w-10 h-10'} />
            </div>
            {!isMinimized ? (
              <>
                <div className="max-w-md space-y-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-red-300">
                    Privacy Shield Active
                  </p>
                  <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                    {PRIVACY_SHIELD_WARNING_TEXT}
                  </h3>
                  {privacyCurtainReason && (
                    <p className="text-xs text-white/60">
                      Detected trigger: {privacyCurtainReason}
                    </p>
                  )}
                </div>
                {privacyCurtainCanDismiss && (
                  <button
                    type="button"
                    onClick={() => setPrivacyCurtainActive(false)}
                    className="mt-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-emerald-600 active:scale-95 text-white text-sm font-semibold shadow-lg transition-all"
                  >
                    Return to Call
                  </button>
                )}
              </>
            ) : (
              <p className="text-[10px] font-semibold text-red-200 leading-tight">
                Privacy Shield Active
              </p>
            )}
          </div>
        )}

        {/* Bottom Controls Overlay with Measured Contrast Scrim & 8s Auto-Hide (z-40) */}
        {!isMinimized && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ transform: 'translateZ(0)' }}
            className={`absolute bottom-0 left-0 right-0 z-40 px-5 pt-12 pb-[max(2rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-all duration-300 ease-out ${
              shouldShowControls
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-6 pointer-events-none'
            }`}
          >
          {phase === 'incoming_ringing' ? (
            /* Incoming Call Thumb-Zone Accept / Decline Controls */
            <div className="max-w-sm mx-auto flex items-center justify-around gap-8">
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  disabled={acceptingCall}
                  onClick={() => void handleDeclineIncomingCall()}
                  aria-label="Decline call"
                  className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow-xl transition-transform disabled:opacity-60"
                >
                  <PhoneOff className="w-7 h-7" />
                </button>
                <span className="text-xs font-semibold text-white/90">
                  Decline
                </span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  disabled={acceptingCall}
                  onClick={() => void handleAcceptIncomingCall()}
                  aria-label="Accept call"
                  className="w-16 h-16 rounded-full bg-[#15803D] hover:bg-emerald-500 active:scale-95 text-white flex items-center justify-center shadow-xl transition-transform disabled:opacity-60"
                >
                  {acceptingCall ? (
                    <Loader2 className="w-7 h-7 animate-spin" />
                  ) : callType === 'video' ? (
                    <Video className="w-7 h-7" />
                  ) : (
                    <Phone className="w-7 h-7" />
                  )}
                </button>
                <span className="text-xs font-semibold text-white/90">
                  {acceptingCall ? 'Joining...' : 'Accept'}
                </span>
              </div>
            </div>
          ) : (
            /* Active / Outgoing WhatsApp-Style Bottom Call Control Bar */
            <div className="relative max-w-lg mx-auto">
              {(() => {
                const isAndroidApk = isNativeAndroidApk();
                const audioOutputSupported = isAudioOutputSelectionSupported();
                const canSwitchAudioOutput =
                  isAndroidApk ||
                  (audioOutputSupported && availableAudioOutputs.length > 1);
                const showMoreMenuButton =
                  callType === 'video' ||
                  canSwitchAudioOutput ||
                  canShareScreenInCall;
                const isCallActiveForScreenShare =
                  phase === 'connected' || phase === 'connecting';

                return (
                  <>
                    {showMoreMenuButton && shouldShowControls && moreMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Call options"
                        onClick={(e) => e.stopPropagation()}
                        className="absolute bottom-full right-2 sm:right-6 mb-3 w-72 max-w-[calc(100vw-2rem)] max-h-[68vh] overflow-y-auto rounded-2xl bg-[#0B141A]/94 backdrop-blur-xl border border-white/15 shadow-2xl p-2 text-left text-white z-50"
                      >
                        {canShareScreenInCall && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={
                                togglingScreenShare ||
                                (!isScreenSharing && !isCallActiveForScreenShare)
                              }
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void handleToggleScreenShare();
                              }}
                              className={`w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl text-left transition-all active:scale-[0.98] disabled:opacity-45 ${
                                isScreenSharing
                                  ? 'bg-red-500/20 hover:bg-red-500/30 border border-red-400/45 text-white'
                                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-white'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    isScreenSharing
                                      ? 'bg-red-500/30 text-red-200'
                                      : 'bg-emerald-500/25 text-emerald-200'
                                  }`}
                                >
                                  {togglingScreenShare ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : isScreenSharing ? (
                                    <ScreenShareOff className="w-4 h-4" />
                                  ) : (
                                    <ScreenShare className="w-4 h-4" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold leading-tight text-white">
                                    {isScreenSharing
                                      ? 'Stop Screen Share'
                                      : 'Share Screen'}
                                  </p>
                                  <p className="text-[11px] text-white/65 leading-tight mt-0.5 truncate">
                                    {isScreenSharing
                                      ? 'Return to normal call view'
                                      : 'Show your screen to help or guide'}
                                  </p>
                                </div>
                              </div>
                              {isScreenSharing && (
                                <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse shrink-0" />
                              )}
                            </button>
                            <button
                              type="button"
                              role="menuitemcheckbox"
                              aria-checked={shareDeviceAudio}
                              onClick={() => void handleToggleShareDeviceAudio()}
                              className="mt-1 w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-white/90 transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {shareDeviceAudio ? (
                                  <Volume2 className="w-4 h-4 text-emerald-300 shrink-0" />
                                ) : (
                                  <VolumeX className="w-4 h-4 text-white/60 shrink-0" />
                                )}
                                <div className="min-w-0 text-left">
                                  <p className="text-xs font-medium leading-tight">
                                    Share Device Audio
                                  </p>
                                  <p className="text-[10px] text-white/55 leading-tight mt-0.5 truncate">
                                    {isScreenSharing
                                      ? screenAudioActive
                                        ? shareDeviceAudio
                                          ? 'Streaming YouTube & media sound'
                                          : 'Device audio muted'
                                        : 'Not captured on this share'
                                      : 'Include YouTube & media sound'}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                  shareDeviceAudio
                                    ? 'bg-emerald-500/25 text-emerald-200'
                                    : 'bg-white/10 text-white/65'
                                }`}
                              >
                                {shareDeviceAudio ? 'On' : 'Off'}
                              </span>
                            </button>
                            {(callType === 'video' || canSwitchAudioOutput) && (
                              <div className="my-1.5 border-t border-white/10" />
                            )}
                          </>
                        )}

                        {callType === 'video' && (
                          <>
                            <div className="px-2.5 py-1.5 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/60">
                                Camera &amp; Stream Mode
                              </span>
                              <span className="text-[10px] font-medium text-emerald-300/90">
                                Zero Filters
                              </span>
                            </div>

                            <button
                              type="button"
                              role="menuitemradio"
                              aria-checked={videoQualityMode === 'reality_hd'}
                              disabled={switchingVideoQuality}
                              onClick={() => void handleSelectVideoQuality('reality_hd')}
                              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                videoQualityMode === 'reality_hd'
                                  ? 'bg-emerald-500/20 text-white border border-emerald-400/35'
                                  : 'hover:bg-white/10 text-white/85 border border-transparent'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <Sparkles className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold leading-tight">
                                    Natural Reality HD
                                  </p>
                                  <p className="text-[11px] text-white/65 leading-tight mt-0.5">
                                    720p · 30fps pure native camera
                                  </p>
                                </div>
                              </div>
                              {videoQualityMode === 'reality_hd' && (
                                <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                              )}
                            </button>

                            <button
                              type="button"
                              role="menuitemradio"
                              aria-checked={videoQualityMode === 'data_saver'}
                              disabled={switchingVideoQuality}
                              onClick={() => void handleSelectVideoQuality('data_saver')}
                              className={`mt-1 w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                videoQualityMode === 'data_saver'
                                  ? 'bg-emerald-500/20 text-white border border-emerald-400/35'
                                  : 'hover:bg-white/10 text-white/85 border border-transparent'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <Gauge className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold leading-tight">
                                    Data Saver Smooth
                                  </p>
                                  <p className="text-[11px] text-white/65 leading-tight mt-0.5">
                                    480p · 24fps for weak 4G networks
                                  </p>
                                </div>
                              </div>
                              {videoQualityMode === 'data_saver' && (
                                <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                              )}
                            </button>

                            <div className="my-1.5 border-t border-white/10" />

                            <button
                              type="button"
                              role="menuitem"
                              disabled={flippingCamera || cameraOff || isScreenSharing}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void handleFlipCamera();
                              }}
                              className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-white/90 transition-colors disabled:opacity-45"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <SwitchCamera className="w-4 h-4 text-white/80 shrink-0" />
                                <span className="text-xs font-medium">
                                  Flip Camera ({facingMode === 'user' ? 'Front' : 'Back'})
                                </span>
                              </div>
                            </button>

                            <button
                              type="button"
                              role="menuitemcheckbox"
                              aria-checked={mirrorSelfView}
                              disabled={isScreenSharing}
                              onClick={() => {
                                setMirrorSelfView((prev) => !prev);
                                setMoreMenuOpen(false);
                                if (canAutoHideControls) {
                                  setControlsVisible(true);
                                  scheduleControlsAutoHide();
                                }
                              }}
                              className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-white/90 transition-colors disabled:opacity-45"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <FlipHorizontal className="w-4 h-4 text-white/80 shrink-0" />
                                <span className="text-xs font-medium">Mirror Self-View</span>
                              </div>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                  mirrorSelfView
                                    ? 'bg-emerald-500/25 text-emerald-200'
                                    : 'bg-white/10 text-white/65'
                                }`}
                              >
                                {mirrorSelfView ? 'On' : 'Off'}
                              </span>
                            </button>
                          </>
                        )}

                        {canSwitchAudioOutput ? (
                          <>
                            {callType === 'video' && (
                              <div className="my-1.5 border-t border-white/10" />
                            )}
                            <div className="px-2.5 py-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/60">
                                Audio Output
                              </span>
                              <span className="text-[10px] text-white/50">
                                Speaker / BT
                              </span>
                            </div>
                            <div className="space-y-1">
                              {isAndroidApk ? (
                                <>
                                  {[
                                    { label: 'Speaker', speaker: true },
                                    { label: 'Phone Earpiece', speaker: false },
                                  ].map((route) => {
                                    const isActive =
                                      nativeSpeakerOn === route.speaker;
                                    return (
                                      <button
                                        key={route.label}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={isActive}
                                        disabled={switchingAudioOutput}
                                        onClick={() =>
                                          void handleSelectNativeAudioRoute(
                                            route.speaker
                                          )
                                        }
                                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                          isActive
                                            ? 'bg-emerald-500/20 text-white border border-emerald-400/35'
                                            : 'hover:bg-white/10 text-white/85 border border-transparent'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
                                          <span className="text-xs font-medium truncate">
                                            {route.label}
                                          </span>
                                        </div>
                                        {isActive && (
                                          <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                                        )}
                                      </button>
                                    );
                                  })}
                                </>
                              ) : (
                                availableAudioOutputs.map((output) => {
                                  const isActive =
                                    selectedAudioOutputId === output.deviceId;
                                  return (
                                    <button
                                      key={output.deviceId}
                                      type="button"
                                      role="menuitemradio"
                                      aria-checked={isActive}
                                      disabled={switchingAudioOutput}
                                      onClick={() => void handleSelectAudioOutput(output)}
                                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                        isActive
                                          ? 'bg-emerald-500/20 text-white border border-emerald-400/35'
                                          : 'hover:bg-white/10 text-white/85 border border-transparent'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        {output.isBluetooth ? (
                                          <Bluetooth className="w-4 h-4 text-sky-300 shrink-0" />
                                        ) : (
                                          <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
                                        )}
                                        <span className="text-xs font-medium truncate">
                                          {output.label}
                                        </span>
                                      </div>
                                      {isActive && (
                                        <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </>
                        ) : (
                          callType === 'video' &&
                          !audioOutputSupported && (
                            <>
                              <div className="my-1.5 border-t border-white/10" />
                              <div className="px-2.5 py-1.5 flex items-center gap-2 text-[11px] text-white/55">
                                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Audio output follows system Bluetooth</span>
                              </div>
                            </>
                          )
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-center gap-2 sm:gap-4">
                      {callType === 'video' && (
                        <button
                          type="button"
                          disabled={flippingCamera || cameraOff || isScreenSharing}
                          onClick={() => void handleFlipCamera()}
                          aria-label="Flip camera"
                          title={
                            isScreenSharing
                              ? 'Stop screen sharing to flip camera'
                              : 'Flip Camera'
                          }
                          className="w-12 h-12 sm:w-13 sm:h-13 min-w-[46px] min-h-[46px] rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center active:scale-95 transition-all disabled:opacity-45"
                        >
                          <SwitchCamera className="w-5 h-5" />
                        </button>
                      )}

                      {callType === 'video' && (
                        <button
                          type="button"
                          onClick={handleToggleCamera}
                          aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                          title={cameraOff ? 'Turn Camera On' : 'Turn Camera Off'}
                          className={`w-12 h-12 sm:w-13 sm:h-13 min-w-[46px] min-h-[46px] rounded-full backdrop-blur-md flex items-center justify-center active:scale-95 transition-all ${
                            cameraOff
                              ? 'bg-white text-[#0F2419]'
                              : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                        >
                          {cameraOff ? (
                            <VideoOff className="w-5 h-5" />
                          ) : (
                            <Video className="w-5 h-5" />
                          )}
                        </button>
                      )}

                      {/* Screen Share lives cleanly inside the 3-dot (⋮) menu to keep the call bar uncluttered */}

                      <button
                        type="button"
                        onClick={handleToggleMic}
                        aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                        title={micMuted ? 'Unmute Mic' : 'Mute Mic'}
                        className={`w-12 h-12 sm:w-13 sm:h-13 min-w-[46px] min-h-[46px] rounded-full backdrop-blur-md flex items-center justify-center active:scale-95 transition-all ${
                          micMuted
                            ? 'bg-white text-[#0F2419]'
                            : 'bg-white/15 hover:bg-white/25 text-white'
                        }`}
                      >
                        {micMuted ? (
                          <MicOff className="w-5 h-5" />
                        ) : (
                          <Mic className="w-5 h-5" />
                        )}
                      </button>

                      {showMoreMenuButton && (
                        <button
                          type="button"
                          aria-haspopup="menu"
                          aria-expanded={moreMenuOpen}
                          aria-label="Call audio and camera options"
                          title="Audio Output & Call Options"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMoreMenuOpen((prev) => !prev);
                            if (canAutoHideControls) {
                              setControlsVisible(true);
                            }
                          }}
                          className={`w-12 h-12 sm:w-13 sm:h-13 min-w-[46px] min-h-[46px] rounded-full backdrop-blur-md flex items-center justify-center active:scale-95 transition-all ${
                            moreMenuOpen
                              ? 'bg-white text-[#0F2419]'
                              : 'bg-white/15 hover:bg-white/25 text-white'
                          }`}
                        >
                          <MoreVertical className="w-5 h-5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleEndCall()}
                        aria-label="End call"
                        title="End Call"
                        className="w-13 h-13 sm:w-14 sm:h-14 min-w-[50px] min-h-[50px] rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg active:scale-95 transition-all"
                      >
                        <PhoneOff className="w-6 h-6" />
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          )}
          </div>
        )}
      </div>
    </div>
  );
};
