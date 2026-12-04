import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  HeartHandshake,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  Navigation,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import {
  buildSafeCheckInMapsLinks,
  CapturedLiveSelfieResult,
  captureCurrentGpsLocation,
  captureWatermarkedLiveSelfieFromVideo,
  collectFamilySharedLocationOptions,
  DESTINATION_VERIFIED_RADIUS_M,
  extractCoordinatesFromText,
  FamilySharedLocationOption,
  formatDistanceMeters,
  isSafeCheckInSessionActive,
  NominatimSearchPlace,
  parseSafeCheckInSessionMeta,
  playSafeCheckChime,
  resolveSafeCheckInSelfieSignedUrl,
  SAFE_CHECKIN_DURATIONS,
  SAFE_CHECKIN_MAX_HOURS,
  SAFE_CHECKIN_MIN_HOURS,
  SAFE_CHECKIN_PING_INTERVAL_MS,
  SAFE_CHECKIN_QUICK_TAGS,
  SAFE_CHECKIN_RADII_M,
  SAFE_CHECKOUT_ETA_PRESETS,
  SAFE_CHECKOUT_QUICK_DESTINATIONS,
  SafeCheckOutDestinationCoords,
  searchNominatimPlaces,
  showLocalSafeCheckTestNotification,
  stopSafeCheckAlarm,
  unlockSafeCheckAudioContext,
} from '../lib/safeCheckIn';
import {
  ChatMessage,
  FamilyProfile,
  isProtectedSuperAdmin,
  SafeCheckInBreadcrumb,
  SafeCheckInRecord,
} from '../lib/supabase';

interface SafeCheckInModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  acceptedContactIds: string[];
  trustedContactIds: string[];
  preselectedGuardianId?: string | null;
  openLiveCameraOnOpen?: boolean;
  initialTab?: ModalTab | null;
  initialMineMode?: MineMode | null;
  preselectedDestination?: SafeCheckOutDestinationCoords | null;
  safeCheckIns: SafeCheckInRecord[];
  messages?: ChatMessage[];
  tableMissing?: boolean;
  isSuperAdmin?: boolean;
  onStartSafeCheckIn: (params: {
    guardianIds: string[];
    durationMinutes: number | null;
    safeRadiusM: number;
    label?: string;
    selfieBlob?: Blob | null;
    mode?: 'checkin' | 'journey';
    destinationCoords?: SafeCheckOutDestinationCoords | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  onPingNow: (
    session: SafeCheckInRecord
  ) => Promise<{ ok: boolean; error?: string }>;
  onStopSession: (
    checkInId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onCompleteJourney?: (
    session: SafeCheckInRecord
  ) => Promise<{
    ok: boolean;
    destVerified?: boolean | null;
    destDistM?: number | null;
    error?: string;
  }>;
  onSendGuardianPrompt: (
    session: SafeCheckInRecord,
    message?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRespondIAmSafe: (
    session: SafeCheckInRecord
  ) => Promise<{ ok: boolean; error?: string }>;
  onSendLiveSelfieProof: (
    session: SafeCheckInRecord,
    selfieBlob: Blob
  ) => Promise<{ ok: boolean; error?: string }>;
  onRefresh: () => Promise<void> | void;
}

type ModalTab = 'mine' | 'family';
type MineMode = 'checkin' | 'journey';

interface SafetyDemoState {
  runId: number;
  mode: MineMode;
  stage: 'countdown' | 'triggered' | 'completed';
  secondsLeft: number;
  label: string;
  radiusM: number;
  simulatedDistanceM: number;
  gpsStatus: 'checking' | 'locked' | 'error';
  gpsAccuracyM: number | null;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsError: string | null;
  notificationShown: boolean;
  triggeredAtIso: string | null;
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRemainingTime(expiresAtIso: string, nowMs: number): string {
  const diff = new Date(expiresAtIso).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return 'Expired';
  const totalMins = Math.floor(diff / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

function formatJourneyCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '00:00';
  const totalSecs = Math.ceil(remainingMs / 1000);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs
      .toString()
      .padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs
    .toString()
    .padStart(2, '0')}`;
}

function formatJourneyOverdueElapsed(remainingMs: number): string {
  const overSecs = Math.max(0, Math.floor(-remainingMs / 1000));
  const hrs = Math.floor(overSecs / 3600);
  const mins = Math.floor((overSecs % 3600) / 60);
  const secs = overSecs % 60;
  if (hrs > 0) return `+${hrs}h ${mins}m overdue`;
  if (mins > 0) return `+${mins}m ${secs}s overdue`;
  return `+${secs}s overdue`;
}

function formatNextPingCountdown(lastPingIso: string, nowMs: number): string {
  const lastMs = new Date(lastPingIso).getTime();
  if (!Number.isFinite(lastMs)) return '2m';
  const elapsed = Math.max(0, nowMs - lastMs);
  const remainingSec = Math.max(
    0,
    Math.ceil((SAFE_CHECKIN_PING_INTERVAL_MS - (elapsed % SAFE_CHECKIN_PING_INTERVAL_MS)) / 1000)
  );
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const LiveCameraSelfieBox: React.FC<{
  accuracyMeters?: number | null;
  submitting?: boolean;
  confirmButtonLabel: string;
  onConfirmCapture: (captured: CapturedLiveSelfieResult) => Promise<void> | void;
  onCancel: () => void;
}> = ({
  accuracyMeters = null,
  submitting = false,
  confirmButtonLabel,
  onConfirmCapture,
  onCancel,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState<CapturedLiveSelfieResult | null>(
    null
  );

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopTracks();
      setCameraReady(false);
      setCameraError(null);
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Live camera is not supported in this browser. Gallery uploads are disabled for safety.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: mode,
              width: { ideal: 960 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg =
          err instanceof Error ? err.message : 'Camera permission denied.';
        setCameraError(
          `Allow live camera permission to snap proof (${msg}). Gallery uploads are disabled.`
        );
      }
    },
    [stopTracks]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (!captured) {
      void startCamera(facingMode);
    }
    return () => {
      mountedRef.current = false;
      stopTracks();
    };
  }, [facingMode, captured, startCamera, stopTracks]);

  const handleSnap = async () => {
    if (!videoRef.current) return;
    setCapturing(true);
    setCameraError(null);
    try {
      const result = await captureWatermarkedLiveSelfieFromVideo(
        videoRef.current,
        {
          mirrorHorizontal: facingMode === 'user',
          accuracyMeters,
        }
      );
      stopTracks();
      setCaptured(result);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Could not capture live camera snapshot.'
      );
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-300 bg-[#0F2419] text-white p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Camera className="w-4 h-4 text-amber-300" />
          <span>Live Camera Only (Zero Gallery)</span>
        </div>
        <div className="flex items-center gap-1.5">
          {!captured && (
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) =>
                  prev === 'user' ? 'environment' : 'user'
                )
              }
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{facingMode === 'user' ? 'Rear Cam' : 'Selfie Cam'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopTracks();
              onCancel();
            }}
            aria-label="Cancel live camera"
            className="min-h-[32px] min-w-[32px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {cameraError ? (
        <div className="rounded-xl bg-amber-950/60 border border-amber-400/40 p-3 text-xs text-amber-100 space-y-2">
          <p>{cameraError}</p>
          <button
            type="button"
            onClick={() => void startCamera(facingMode)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-amber-950 font-bold text-xs"
          >
            Retry Camera
          </button>
        </div>
      ) : captured ? (
        <div className="space-y-2.5">
          <div className="relative rounded-xl overflow-hidden bg-black border border-white/15">
            <img
              src={captured.previewDataUrl}
              alt="Watermarked live camera proof"
              className="w-full max-h-64 object-contain mx-auto"
            />
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-semibold text-emerald-200">
              {Math.max(1, Math.round(captured.bytes / 1024))} KB · Watermarked
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setCaptured(null)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retake</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void onConfirmCapture(captured)}
              className="flex-1 min-h-[40px] px-4 py-1.5 rounded-xl bg-[#15803D] hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{confirmButtonLabel}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3] max-h-64 mx-auto border border-white/15 flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
            {!cameraReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-emerald-100 gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Starting live camera...</span>
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={!cameraReady || capturing}
            onClick={() => void handleSnap()}
            className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {capturing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
            <span>Capture Live Proof Photo</span>
          </button>
        </div>
      )}
    </div>
  );
};

export const SafeCheckInModal: React.FC<SafeCheckInModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  profiles,
  acceptedContactIds,
  trustedContactIds,
  preselectedGuardianId = null,
  openLiveCameraOnOpen = false,
  initialTab = null,
  initialMineMode = null,
  preselectedDestination = null,
  safeCheckIns,
  messages = [],
  tableMissing = false,
  isSuperAdmin = false,
  onStartSafeCheckIn,
  onPingNow,
  onStopSession,
  onCompleteJourney,
  onSendGuardianPrompt,
  onRespondIAmSafe,
  onSendLiveSelfieProof,
  onRefresh,
}) => {
  const [lightboxSelfieUrl, setLightboxSelfieUrl] = useState<string | null>(
    null
  );
  useBackHandler(Boolean(lightboxSelfieUrl), () => setLightboxSelfieUrl(null), 40);
  useBackHandler(isOpen, onClose, 30);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeTab, setActiveTab] = useState<ModalTab>('mine');
  const [mineMode, setMineMode] = useState<MineMode>('checkin');
  const [selectedGuardianIds, setSelectedGuardianIds] = useState<string[]>([]);
  const [durationMinutes, setDurationMinutes] = useState<number | null>(240);
  const [isCustomDuration, setIsCustomDuration] = useState(false);
  const [customHoursInput, setCustomHoursInput] = useState<string>('12');
  const [safeRadiusM, setSafeRadiusM] = useState<number>(150);
  const [placeLabel, setPlaceLabel] = useState<string>('');
  const [journeyDestination, setJourneyDestination] = useState<string>('');
  const [selectedDestinationPin, setSelectedDestinationPin] =
    useState<SafeCheckOutDestinationCoords | null>(null);
  const [showFamilyLocationPicker, setShowFamilyLocationPicker] =
    useState(false);
  const [placeSearchQuery, setPlaceSearchQuery] = useState<string>('');
  const [placeSearchResults, setPlaceSearchResults] = useState<
    NominatimSearchPlace[]
  >([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState<string | null>(null);
  const [detectedPasteNotice, setDetectedPasteNotice] = useState<string | null>(
    null
  );
  const placeSearchAbortRef = useRef<AbortController | null>(null);
  const [journeyEtaMinutes, setJourneyEtaMinutes] = useState<number>(30);
  const [isCustomJourneyEta, setIsCustomJourneyEta] = useState(false);
  const [customJourneyValue, setCustomJourneyValue] = useState<string>('45');
  const [customJourneyUnit, setCustomJourneyUnit] = useState<'min' | 'hrs'>(
    'min'
  );
  const [arrivalCameraOpen, setArrivalCameraOpen] = useState(false);
  const [arrivalSelfie, setArrivalSelfie] =
    useState<CapturedLiveSelfieResult | null>(null);
  const [activeCameraOpen, setActiveCameraOpen] = useState(false);
  const [sendingSelfieId, setSendingSelfieId] = useState<string | null>(null);
  const [signedSelfieUrls, setSignedSelfieUrls] = useState<
    Record<string, string>
  >({});
  const [starting, setStarting] = useState(false);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const [confirmingSafeId, setConfirmingSafeId] = useState<string | null>(null);
  const [promptingId, setPromptingId] = useState<string | null>(null);
  const [customPromptNoteById, setCustomPromptNoteById] = useState<
    Record<string, string>
  >({});
  const [expandedTrailIds, setExpandedTrailIds] = useState<
    Record<string, boolean>
  >({});
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [demoState, setDemoState] = useState<SafetyDemoState | null>(null);
  const demoRunIdRef = useRef(0);
  const demoActiveRef = useRef(false);
  const demoBannerRef = useRef<HTMLDivElement | null>(null);

  const familySharedLocations = useMemo<FamilySharedLocationOption[]>(
    () =>
      collectFamilySharedLocationOptions({
        safeCheckIns,
        messages,
        profiles,
        currentUserId: currentUser.id,
      }),
    [safeCheckIns, messages, profiles, currentUser.id]
  );

  const myOwnActiveSession = useMemo(
    () =>
      safeCheckIns.find(
        (c) =>
          c.sender_id === currentUser.id && isSafeCheckInSessionActive(c, nowMs)
      ) || null,
    [safeCheckIns, currentUser.id, nowMs]
  );

  const incomingActiveSessions = useMemo(
    () =>
      safeCheckIns.filter(
        (c) =>
          c.sender_id !== currentUser.id &&
          isSafeCheckInSessionActive(c, nowMs) &&
          (c.guardian_ids.includes(currentUser.id) || isSuperAdmin)
      ),
    [safeCheckIns, currentUser.id, isSuperAdmin, nowMs]
  );

  const recentEndedSessions = useMemo(
    () =>
      safeCheckIns.filter(
        (c) =>
          !isSafeCheckInSessionActive(c, nowMs) &&
          (c.sender_id === currentUser.id ||
            c.guardian_ids.includes(currentUser.id) ||
            isSuperAdmin)
      ),
    [safeCheckIns, currentUser.id, isSuperAdmin, nowMs]
  );

  const eligibleGuardians = useMemo(() => {
    const acceptedSet = new Set(acceptedContactIds);
    const trustedSet = new Set(trustedContactIds);
    return profiles
      .filter(
        (p) =>
          p.id !== currentUser.id &&
          p.verification_status === 'verified' &&
          !p.is_blocked &&
          (acceptedSet.has(p.id) ||
            isProtectedSuperAdmin(p) ||
            p.is_discoverable !== false)
      )
      .sort((a, b) => {
        const score = (p: FamilyProfile) =>
          (preselectedGuardianId === p.id ? 8 : 0) +
          (trustedSet.has(p.id) ? 4 : 0) +
          (acceptedSet.has(p.id) ? 2 : 0) +
          (isProtectedSuperAdmin(p) ? 1 : 0);
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return a.full_name.localeCompare(b.full_name);
      });
  }, [
    profiles,
    currentUser.id,
    acceptedContactIds,
    trustedContactIds,
    preselectedGuardianId,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Initialize preselected guardians, destination & tab intelligently when modal opens
  useEffect(() => {
    if (!isOpen) {
      setArrivalCameraOpen(false);
      setActiveCameraOpen(false);
      setLightboxSelfieUrl(null);
      setShowFamilyLocationPicker(false);
      setDetectedPasteNotice(null);
      placeSearchAbortRef.current?.abort();
      demoRunIdRef.current += 1;
      if (demoActiveRef.current) {
        stopSafeCheckAlarm();
        demoActiveRef.current = false;
      }
      setDemoState(null);
      return;
    }
    setFeedback(null);
    if (openLiveCameraOnOpen && myOwnActiveSession) {
      setActiveTab('mine');
      setActiveCameraOpen(true);
    }

    if (preselectedDestination) {
      setActiveTab('mine');
      setMineMode('journey');
      setSelectedDestinationPin(preselectedDestination);
      if (preselectedDestination.label) {
        setJourneyDestination(preselectedDestination.label);
      }
      setPlaceSearchQuery('');
      setPlaceSearchResults([]);
      setPlaceSearchError(null);
      setDetectedPasteNotice(null);
      setShowFamilyLocationPicker(false);
    } else if (initialMineMode) {
      setMineMode(initialMineMode);
    }

    if (preselectedGuardianId) {
      setSelectedGuardianIds((prev) =>
        prev.includes(preselectedGuardianId)
          ? prev
          : [preselectedGuardianId, ...prev]
      );
    } else {
      setSelectedGuardianIds((prev) => {
        if (prev.length > 0) return prev;
        const validIds = new Set(eligibleGuardians.map((g) => g.id));
        const trustedDefaults = trustedContactIds.filter((id) =>
          validIds.has(id)
        );
        if (trustedDefaults.length > 0) return trustedDefaults;
        const acceptedDefaults = acceptedContactIds.filter((id) =>
          validIds.has(id)
        );
        return acceptedDefaults.slice(0, 2);
      });
    }

    if (initialTab === 'family') {
      setActiveTab('family');
      return;
    }
    if (initialTab === 'mine' || preselectedDestination || preselectedGuardianId) {
      setActiveTab('mine');
      return;
    }

    if (!myOwnActiveSession && incomingActiveSessions.length > 0 && !openLiveCameraOnOpen) {
      setActiveTab('family');
    } else {
      setActiveTab('mine');
    }
  }, [
    isOpen,
    openLiveCameraOnOpen,
    initialTab,
    initialMineMode,
    preselectedDestination,
    preselectedGuardianId,
    myOwnActiveSession,
    incomingActiveSessions.length,
    eligibleGuardians,
    trustedContactIds,
    acceptedContactIds,
  ]);

  // Resolve short-lived private signed URLs for visible Safe Check-In selfies
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const paths = Array.from(
      new Set(
        safeCheckIns
          .map((c) => c.selfie_path)
          .filter((p): p is string => Boolean(p && !signedSelfieUrls[p]))
      )
    );
    if (paths.length === 0) return;

    void Promise.all(
      paths.map(async (path) => {
        const url = await resolveSafeCheckInSelfieSignedUrl(path);
        return { path, url };
      })
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, string> = {};
      for (const item of results) {
        if (item.url) updates[item.path] = item.url;
      }
      if (Object.keys(updates).length > 0) {
        setSignedSelfieUrls((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, safeCheckIns, signedSelfieUrls]);

  // Drive 1-second ticks & auto-clear for the 10-Second Safety Alert Demo
  useEffect(() => {
    if (!isOpen || !demoState) return;

    const timerId = window.setTimeout(() => {
      if (demoState.stage === 'countdown') {
        if (demoState.secondsLeft > 1) {
          setDemoState((prev) =>
            prev && prev.runId === demoState.runId && prev.stage === 'countdown'
              ? { ...prev, secondsLeft: prev.secondsLeft - 1 }
              : prev
          );
          return;
        }

        const triggeredAtIso = new Date().toISOString();
        if (demoState.mode === 'checkin') {
          playSafeCheckChime('moved');
          void showLocalSafeCheckTestNotification(
            '[TEST] Safe Check-In Alert Preview',
            `Simulated ${demoState.simulatedDistanceM}m departure from ${demoState.label} (>${demoState.radiusM}m zone). No family members notified.`
          ).then((shown) => {
            if (!shown) return;
            setDemoState((prev) =>
              prev && prev.runId === demoState.runId
                ? { ...prev, notificationShown: true }
                : prev
            );
          });
        } else {
          playSafeCheckChime('overdue');
          void showLocalSafeCheckTestNotification(
            '[TEST] 🚨 Journey Overdue Alert Preview',
            `10s demo timer reached 00:00 for ${demoState.label}. Sound, vibration & alert preview verified.`
          ).then((shown) => {
            if (!shown) return;
            setDemoState((prev) =>
              prev && prev.runId === demoState.runId
                ? { ...prev, notificationShown: true }
                : prev
            );
          });
        }

        setDemoState((prev) =>
          prev && prev.runId === demoState.runId
            ? {
                ...prev,
                stage: 'triggered',
                secondsLeft: 10,
                triggeredAtIso,
              }
            : prev
        );
        return;
      }

      if (demoState.stage === 'triggered' || demoState.stage === 'completed') {
        if (demoState.secondsLeft > 1) {
          setDemoState((prev) =>
            prev && prev.runId === demoState.runId
              ? { ...prev, secondsLeft: prev.secondsLeft - 1 }
              : prev
          );
        } else {
          demoActiveRef.current = false;
          stopSafeCheckAlarm();
          setDemoState((prev) =>
            prev && prev.runId === demoState.runId ? null : prev
          );
        }
      }
    }, 1000);

    return () => window.clearTimeout(timerId);
  }, [
    isOpen,
    demoState?.runId,
    demoState?.mode,
    demoState?.stage,
    demoState?.secondsLeft,
    demoState?.label,
    demoState?.radiusM,
    demoState?.simulatedDistanceM,
  ]);

  const tryLockDirectPinFromInput = useCallback(
    (rawValue: string): boolean => {
      const extracted = extractCoordinatesFromText(rawValue);
      if (!extracted) {
        setDetectedPasteNotice(null);
        return false;
      }
      placeSearchAbortRef.current?.abort();
      setSearchingPlaces(false);
      setPlaceSearchResults([]);
      setPlaceSearchError(null);
      const cleanLabel =
        extracted.labelHint ||
        journeyDestination.trim() ||
        'Pinned GPS Destination';
      setSelectedDestinationPin({
        lat: extracted.lat,
        lng: extracted.lng,
        label: cleanLabel,
      });
      if (extracted.labelHint && !journeyDestination.trim()) {
        setJourneyDestination(extracted.labelHint);
      } else if (!journeyDestination.trim()) {
        setJourneyDestination('Pinned GPS Destination');
      }
      setDetectedPasteNotice(
        `GPS Pin locked (${extracted.lat.toFixed(5)}, ${extracted.lng.toFixed(5)}) from pasted link/coordinates.`
      );
      return true;
    },
    [journeyDestination]
  );

  const runNominatimPlaceSearch = useCallback(
    async (rawQuery: string) => {
      const clean = rawQuery.trim();
      if (tryLockDirectPinFromInput(clean)) {
        return;
      }
      placeSearchAbortRef.current?.abort();
      if (clean.length < 2) {
        setPlaceSearchResults([]);
        setPlaceSearchError(null);
        setSearchingPlaces(false);
        return;
      }
      const controller = new AbortController();
      placeSearchAbortRef.current = controller;
      setSearchingPlaces(true);
      setPlaceSearchError(null);
      try {
        const results = await searchNominatimPlaces(clean, controller.signal);
        if (controller.signal.aborted) return;
        setPlaceSearchResults(results);
        if (results.length === 0) {
          setPlaceSearchError(
            'No matching places found. Try pasting a Google Maps link or latitude, longitude.'
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setPlaceSearchError(
          err instanceof Error
            ? err.message
            : 'Could not search places right now.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setSearchingPlaces(false);
        }
      }
    },
    [tryLockDirectPinFromInput]
  );

  useEffect(() => {
    if (!isOpen || mineMode !== 'journey') return;
    const trimmed = placeSearchQuery.trim();
    if (trimmed.length === 0) {
      setPlaceSearchResults([]);
      setPlaceSearchError(null);
      setDetectedPasteNotice(null);
      return;
    }
    if (extractCoordinatesFromText(trimmed)) {
      return;
    }
    if (trimmed.length < 3) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runNominatimPlaceSearch(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isOpen, mineMode, placeSearchQuery, runNominatimPlaceSearch]);

  if (!isOpen) return null;

  const toggleGuardian = (id: string) => {
    setSelectedGuardianIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleTrail = (id: string) => {
    setExpandedTrailIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleStartSafetyAlertDemo = () => {
    unlockSafeCheckAudioContext();
    const runId = demoRunIdRef.current + 1;
    demoRunIdRef.current = runId;
    demoActiveRef.current = true;
    setFeedback(null);

    const isJourneyDemo = mineMode === 'journey';
    const demoLabel = isJourneyDemo
      ? journeyDestination.trim() || 'Demo Destination'
      : placeLabel.trim() || 'Safe Spot';

    setDemoState({
      runId,
      mode: mineMode,
      stage: 'countdown',
      secondsLeft: isJourneyDemo ? 10 : 3,
      label: demoLabel,
      radiusM: safeRadiusM,
      simulatedDistanceM: Math.max(165, safeRadiusM + 15),
      gpsStatus: 'checking',
      gpsAccuracyM: null,
      gpsLat: null,
      gpsLng: null,
      gpsError: null,
      notificationShown: false,
      triggeredAtIso: null,
    });

    window.requestAnimationFrame(() => {
      demoBannerRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });

    void captureCurrentGpsLocation().then((gpsRes) => {
      if (demoRunIdRef.current !== runId) return;
      if (gpsRes.location) {
        setDemoState((prev) =>
          prev && prev.runId === runId
            ? {
                ...prev,
                gpsStatus: 'locked',
                gpsAccuracyM: gpsRes.location!.accuracyMeters,
                gpsLat: gpsRes.location!.latitude,
                gpsLng: gpsRes.location!.longitude,
                gpsError: null,
              }
            : prev
        );
      } else {
        setDemoState((prev) =>
          prev && prev.runId === runId
            ? {
                ...prev,
                gpsStatus: 'error',
                gpsError: gpsRes.error || 'Location access denied',
              }
            : prev
        );
      }
    });
  };

  const handleCompleteJourneyDemo = () => {
    if (!demoState) return;
    stopSafeCheckAlarm();
    playSafeCheckChime('safe');
    setDemoState((prev) =>
      prev && prev.runId === demoState.runId
        ? { ...prev, stage: 'completed', secondsLeft: 4 }
        : prev
    );
  };

  const handleDismissDemo = () => {
    demoRunIdRef.current += 1;
    demoActiveRef.current = false;
    stopSafeCheckAlarm();
    setDemoState(null);
  };

  const handleStartSubmit = async () => {
    unlockSafeCheckAudioContext();
    handleDismissDemo();
    if (selectedGuardianIds.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select at least 1 Parent or Trusted Guardian first.',
      });
      return;
    }
    setStarting(true);
    setFeedback(null);
    try {
      let effectiveDurationMinutes: number | null;
      let effectiveLabel: string | undefined;
      let effectiveSafeRadiusM = safeRadiusM;

      if (mineMode === 'journey') {
        const parsedCustomVal = Math.round(Number(customJourneyValue));
        const maxCustomVal =
          customJourneyUnit === 'hrs' ? SAFE_CHECKIN_MAX_HOURS : 180;
        const clampedCustomVal =
          Number.isFinite(parsedCustomVal) && parsedCustomVal >= 1
            ? Math.min(maxCustomVal, parsedCustomVal)
            : 45;
        effectiveDurationMinutes = isCustomJourneyEta
          ? customJourneyUnit === 'hrs'
            ? clampedCustomVal * 60
            : clampedCustomVal
          : journeyEtaMinutes;
        effectiveLabel = journeyDestination.trim() || undefined;
        effectiveSafeRadiusM = 1000;
      } else {
        const parsedCustomHours = Math.round(Number(customHoursInput));
        const clampedCustomHours =
          Number.isFinite(parsedCustomHours) &&
          parsedCustomHours >= SAFE_CHECKIN_MIN_HOURS
            ? Math.min(SAFE_CHECKIN_MAX_HOURS, parsedCustomHours)
            : 12;
        effectiveDurationMinutes = isCustomDuration
          ? clampedCustomHours * 60
          : durationMinutes;
        effectiveLabel = placeLabel.trim() || undefined;
      }

      const res = await onStartSafeCheckIn({
        mode: mineMode,
        guardianIds: selectedGuardianIds,
        durationMinutes: effectiveDurationMinutes,
        safeRadiusM: effectiveSafeRadiusM,
        label: effectiveLabel,
        destinationCoords:
          mineMode === 'journey' ? selectedDestinationPin : null,
        selfieBlob: arrivalSelfie?.blob ?? null,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text:
            res.error ||
            'Could not lock hardware GPS. Please allow location access and retry.',
        });
      } else {
        if (mineMode === 'journey') {
          const hadLockedDestPin = Boolean(selectedDestinationPin);
          setJourneyDestination('');
          setSelectedDestinationPin(null);
          setShowFamilyLocationPicker(false);
          setPlaceSearchQuery('');
          setPlaceSearchResults([]);
          setPlaceSearchError(null);
          setArrivalSelfie(null);
          setArrivalCameraOpen(false);
          setFeedback({
            type: 'success',
            text: hadLockedDestPin
              ? 'Fi Amanillah! Live Journey & Destination GPS pin locked. Tap "Reached Destination" when you arrive.'
              : 'Fi Amanillah! Live Journey tracking started. Tap "Reached Destination" when you arrive.',
          });
        } else {
          setPlaceLabel('');
          setArrivalSelfie(null);
          setArrivalCameraOpen(false);
          setFeedback({
            type: 'success',
            text: arrivalSelfie
              ? 'Alhamdulillah! Hardware GPS & live selfie proof locked. Live 2-minute journey protection is active.'
              : 'Alhamdulillah! Hardware GPS locked. Live 2-minute journey protection is active.',
          });
        }
      }
    } finally {
      setStarting(false);
    }
  };

  const handleManualPing = async (session: SafeCheckInRecord) => {
    setPingingId(session.id);
    setFeedback(null);
    try {
      const res = await onPingNow(session);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not capture fresh GPS ping.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: 'Fresh hardware GPS ping recorded.',
        });
      }
    } finally {
      setPingingId(null);
    }
  };

  const handleStop = async (session: SafeCheckInRecord) => {
    stopSafeCheckAlarm();
    setStoppingId(session.id);
    setFeedback(null);
    try {
      const meta = parseSafeCheckInSessionMeta(session, nowMs);
      const res =
        meta.isJourney && onCompleteJourney
          ? await onCompleteJourney(session)
          : await onStopSession(session.id);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not stop Safe Check-In.',
        });
      } else if (meta.isJourney) {
        const journeyRes = res as {
          ok: boolean;
          destVerified?: boolean | null;
          destDistM?: number | null;
        };
        if (journeyRes.destVerified === false) {
          setFeedback({
            type: 'warning',
            text: `Check-Out completed, but your live hardware GPS was ${
              typeof journeyRes.destDistM === 'number'
                ? formatDistanceMeters(journeyRes.destDistM)
                : 'outside 200m'
            } away from your selected destination pin. Guardians received your current live GPS pin.`,
          });
        } else if (journeyRes.destVerified === true) {
          setFeedback({
            type: 'success',
            text: `Alhamdulillah! Verified Arrival at Destination${
              typeof journeyRes.destDistM === 'number'
                ? ` (${formatDistanceMeters(journeyRes.destDistM)} from pin)`
                : ''
            } and Guardians notified.`,
          });
        } else {
          setFeedback({
            type: 'success',
            text: 'Alhamdulillah! Destination arrival confirmed and Guardians notified.',
          });
        }
      } else {
        setFeedback({
          type: 'success',
          text: 'Safe Check-In ended cleanly.',
        });
      }
    } finally {
      setStoppingId(null);
    }
  };

  const handleRespondSafe = async (session: SafeCheckInRecord) => {
    stopSafeCheckAlarm();
    setConfirmingSafeId(session.id);
    setFeedback(null);
    try {
      const res = await onRespondIAmSafe(session);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not send safety confirmation.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: 'Alhamdulillah! Your Guardians received your "I\'m Safe" confirmation with fresh GPS.',
        });
      }
    } finally {
      setConfirmingSafeId(null);
    }
  };

  const handleAskAreYouSafe = async (session: SafeCheckInRecord) => {
    setPromptingId(session.id);
    setFeedback(null);
    try {
      const note = customPromptNoteById[session.id]?.trim();
      const res = await onSendGuardianPrompt(session, note || undefined);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not send check-in question.',
        });
      } else {
        setCustomPromptNoteById((prev) => ({ ...prev, [session.id]: '' }));
        setFeedback({
          type: 'success',
          text: 'Sent "Assalamualaikum — Are You Safe?" check-in alert.',
        });
      }
    } finally {
      setPromptingId(null);
    }
  };

  const handleSendActiveLiveSelfie = async (
    session: SafeCheckInRecord,
    captured: CapturedLiveSelfieResult
  ) => {
    setSendingSelfieId(session.id);
    setFeedback(null);
    try {
      const res = await onSendLiveSelfieProof(session, captured.blob);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not send live selfie proof.',
        });
      } else {
        setActiveCameraOpen(false);
        setFeedback({
          type: 'success',
          text: 'Alhamdulillah! Live camera selfie + fresh hardware GPS sent to your Guardians.',
        });
      }
    } finally {
      setSendingSelfieId(null);
    }
  };

  const renderSelfieProofCard = (session: SafeCheckInRecord) => {
    if (!session.selfie_path) return null;
    const resolvedUrl = signedSelfieUrls[session.selfie_path] || null;

    return (
      <div className="rounded-xl border border-[#E2EBE4] bg-white p-2.5 flex items-center gap-3">
        {resolvedUrl ? (
          <button
            type="button"
            onClick={() => setLightboxSelfieUrl(resolvedUrl)}
            className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#E2EBE4] shrink-0 group"
          >
            <img
              src={resolvedUrl}
              alt="Live camera safety proof"
              className="w-full h-full object-cover"
            />
            <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 flex items-center justify-center transition-colors">
              <Maximize2 className="w-4 h-4 text-white opacity-0 group-hover:opacity-100" />
            </span>
          </button>
        ) : (
          <div className="w-16 h-16 rounded-lg bg-[#FAFBF9] border border-[#E2EBE4] flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 animate-spin text-[#15803D]" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs font-bold text-[#0F2419] flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-[#15803D]" />
            <span>Live Camera Proof Attached</span>
          </p>
          <p className="text-[11px] text-[#4A6355]">
            Watermarked · Captured{' '}
            {formatShortTime(session.selfie_captured_at || session.last_ping_at)} ·
            Auto-purges after check-in (≤72h)
          </p>
          {resolvedUrl && (
            <button
              type="button"
              onClick={() => setLightboxSelfieUrl(resolvedUrl)}
              className="text-[11px] font-bold text-[#15803D] hover:underline"
            >
              Tap to enlarge photo
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderBreadcrumbTrail = (session: SafeCheckInRecord) => {
    const crumbs: SafeCheckInBreadcrumb[] = Array.isArray(session.breadcrumbs)
      ? [...session.breadcrumbs].reverse()
      : [];
    const expanded = Boolean(expandedTrailIds[session.id]);

    return (
      <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] overflow-hidden">
        <button
          type="button"
          onClick={() => toggleTrail(session.id)}
          className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-[#0F2419] hover:bg-[#F2F6F3] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Radio className="w-3.5 h-3.5 text-[#15803D]" />
            <span>
              2-Minute GPS Journey Trail ({crumbs.length}{' '}
              {crumbs.length === 1 ? 'ping' : 'pings'})
            </span>
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-[#4A6355]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#4A6355]" />
          )}
        </button>

        {expanded && (
          <div className="border-t border-[#E2EBE4] max-h-52 overflow-y-auto divide-y divide-[#E2EBE4] bg-white">
            {crumbs.length === 0 ? (
              <p className="p-3 text-xs text-[#4A6355]">No GPS pings yet.</p>
            ) : (
              crumbs.map((c, idx) => {
                const url = `https://maps.google.com/?q=${c.lat},${c.lng}`;
                const movedOut = c.dist_m > session.safe_radius_m;
                return (
                  <div
                    key={`${c.ts}-${idx}`}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#0F2419]">
                          {formatShortTime(c.ts)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            movedOut
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {formatDistanceMeters(c.dist_m)} from spot
                        </span>
                        {typeof c.acc === 'number' && (
                          <span className="text-[#4A6355]">±{c.acc}m</span>
                        )}
                        {typeof c.bat === 'number' && (
                          <span className="text-[#4A6355] inline-flex items-center gap-0.5">
                            <Battery className="w-3 h-3" />
                            {c.bat}%
                          </span>
                        )}
                      </div>
                    </div>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 px-2 py-1 rounded-lg bg-[#F2F6F3] hover:bg-[#E2EBE4] text-[#15803D] font-semibold inline-flex items-center gap-1"
                    >
                      <span>Map</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safe-checkin-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[94dvh] bg-white sm:rounded-3xl rounded-t-3xl border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#0F2419] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="safe-checkin-modal-title"
                  className="text-base sm:text-lg font-bold tracking-tight truncate"
                >
                  Fi Amanillah • Safe Check-In
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/30 text-amber-200 text-[10px] font-bold uppercase tracking-wider">
                  Hardware GPS
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-emerald-100/80 truncate">
                2-minute live location check &amp; instant departure alert for Parents &amp; Guardians
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setRefreshing(false);
                }
              }}
              aria-label="Refresh Safe Check-Ins"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Safe Check-In modal"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Hardware-Locked Trust Notice */}
        <div className="bg-emerald-50 border-b border-emerald-200/80 px-4 sm:px-6 py-2 flex items-center gap-2 text-[11px] sm:text-xs text-[#14532D] shrink-0">
          <Lock className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
          <p className="font-medium">
            <strong>Non-Editable GPS:</strong> Coordinates come directly from device hardware &amp; auto-purge after check-in ends (up to 72h max).
          </p>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('mine')}
            className={`flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'mine'
                ? 'bg-[#15803D] text-white shadow-xs'
                : 'bg-white border border-[#E2EBE4] text-[#0F2419] hover:bg-[#F2F6F3]'
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span>My Safe Check-In</span>
            {myOwnActiveSession && (() => {
              const ownMeta = parseSafeCheckInSessionMeta(myOwnActiveSession, nowMs);
              const isOwnAlert = ownMeta.isJourney
                ? ownMeta.isOverdue
                : myOwnActiveSession.status === 'moved_alert';
              return (
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOwnAlert
                      ? 'bg-amber-300 animate-pulse'
                      : 'bg-emerald-300 animate-pulse'
                  }`}
                />
              );
            })()}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('family')}
            className={`flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'family'
                ? 'bg-[#15803D] text-white shadow-xs'
                : 'bg-white border border-[#E2EBE4] text-[#0F2419] hover:bg-[#F2F6F3]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Family Check-Ins</span>
            {incomingActiveSessions.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                  incomingActiveSessions.some((s) => {
                    const m = parseSafeCheckInSessionMeta(s, nowMs);
                    return m.isJourney ? m.isOverdue : s.status === 'moved_alert';
                  })
                    ? 'bg-amber-400 text-amber-950'
                    : activeTab === 'family'
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-100 text-emerald-900'
                }`}
              >
                {incomingActiveSessions.length}
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {tableMissing && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Safe Check-In Table Setup Pending</span>
              </p>
              <p className="text-amber-900">
                {isSuperAdmin
                  ? 'Please copy and run "Safe Check-In SQL" inside Super Admin Dashboard -> Database & Maintenance.'
                  : 'Your Family Admin needs to enable the Safe Check-In SQL table once. Please check back shortly.'}
              </p>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* 10-Second Safety Alert & Chime Demo Preview Card */}
          {demoState && (
            <div
              ref={demoBannerRef}
              role="status"
              className={`rounded-2xl border-2 p-3.5 sm:p-4 space-y-2.5 shadow-sm ${
                demoState.stage === 'completed'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : demoState.stage === 'triggered' &&
                      demoState.mode === 'journey'
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      demoState.stage === 'completed'
                        ? 'bg-[#15803D] text-white'
                        : demoState.stage === 'triggered' &&
                            demoState.mode === 'journey'
                          ? 'bg-red-600 text-white animate-pulse'
                          : 'bg-amber-200 text-amber-950'
                    }`}
                  >
                    {demoState.stage === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : demoState.stage === 'triggered' ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <BellRing className="w-4 h-4 animate-pulse" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-black/10 text-[10px] font-extrabold uppercase tracking-wider">
                        [TEST] Demo
                      </span>
                      <p className="text-xs sm:text-sm font-bold leading-snug">
                        {demoState.mode === 'checkin'
                          ? demoState.stage === 'countdown'
                            ? `Simulating ${demoState.radiusM}m Safe Spot departure in ${demoState.secondsLeft}s...`
                            : `Guardian Alert Preview · Moved ${demoState.simulatedDistanceM}m (>${demoState.radiusM}m Zone)`
                          : demoState.stage === 'countdown'
                            ? `Fast Check-Out Countdown (${demoState.label})`
                            : demoState.stage === 'completed'
                              ? 'Alhamdulillah · Test Journey Completed Safely!'
                              : `🚨 Journey Overdue Alert Triggered (${demoState.label})`}
                      </p>
                    </div>
                    <p className="text-[11px] opacity-90">
                      {demoState.stage === 'countdown'
                        ? demoState.mode === 'journey'
                          ? 'Let timer reach 00:00 to test Overdue Chime + Alert Banner, or tap Reached below.'
                          : 'Testing local chime, vibration, GPS lock & Guardian banner without notifying family.'
                        : demoState.stage === 'completed'
                          ? `Overdue alert avoided before 00:00 · Auto-clears in ${demoState.secondsLeft}s`
                          : `Preview only (zero family spam) · Auto-clears in ${demoState.secondsLeft}s`}
                    </p>
                  </div>
                </div>

                {demoState.stage === 'countdown' ? (
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-mono font-bold tabular-nums text-amber-950 shrink-0">
                    00:{demoState.secondsLeft.toString().padStart(2, '0')}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10 text-[11px] font-mono font-bold tabular-nums shrink-0">
                    {demoState.secondsLeft}s
                  </span>
                )}
              </div>

              {/* Verification Telemetry Chips */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-md font-semibold border ${
                    demoState.gpsStatus === 'locked'
                      ? 'bg-emerald-100/90 border-emerald-300 text-emerald-950'
                      : demoState.gpsStatus === 'error'
                        ? 'bg-red-100 border-red-300 text-red-900'
                        : 'bg-white border-black/10 text-[#0F2419]'
                  }`}
                >
                  {demoState.gpsStatus === 'locked'
                    ? `GPS Locked ✓${
                        typeof demoState.gpsAccuracyM === 'number'
                          ? ` (±${demoState.gpsAccuracyM}m)`
                          : ''
                      }`
                    : demoState.gpsStatus === 'error'
                      ? `GPS: ${demoState.gpsError || 'Enable Location'}`
                      : 'Checking GPS Lock...'}
                </span>

                {demoState.stage === 'triggered' && (
                  <>
                    <span className="px-2 py-0.5 rounded-md bg-white/90 border border-black/10 font-semibold inline-flex items-center gap-1">
                      <Volume2 className="w-3 h-3" />
                      <span>
                        {demoState.mode === 'journey'
                          ? 'Overdue Chime & Vibration ✓'
                          : 'Guardian Chime & Vibration ✓'}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white/90 border border-black/10 font-semibold">
                      {demoState.notificationShown
                        ? 'Device Notification ✓'
                        : 'In-App Banner ✓'}
                    </span>
                  </>
                )}
              </div>

              {/* Temporary [TEST] Preview Alert Log (Check-In Mode) */}
              {demoState.mode === 'checkin' &&
                demoState.stage === 'triggered' && (
                  <div className="rounded-xl bg-white/90 border border-amber-300 px-3 py-2 text-[11px] text-[#0F2419] flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono">
                      [TEST] {formatShortTime(demoState.triggeredAtIso)} ·{' '}
                      {demoState.label} · {demoState.simulatedDistanceM}m moved
                    </span>
                    <span className="text-amber-800 font-semibold">
                      Auto-purges in {demoState.secondsLeft}s
                    </span>
                  </div>
                )}

              {/* Demo Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {demoState.mode === 'journey' &&
                  demoState.stage !== 'completed' && (
                    <button
                      type="button"
                      onClick={handleCompleteJourneyDemo}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {demoState.stage === 'countdown'
                          ? 'Alhamdulillah, Reached (Complete Test)'
                          : 'Alhamdulillah, Reached (Clear Test)'}
                      </span>
                    </button>
                  )}

                {demoState.mode === 'checkin' &&
                  demoState.stage === 'triggered' &&
                  selectedGuardianIds.length > 0 &&
                  !myOwnActiveSession && (
                    <button
                      type="button"
                      onClick={handleStartSubmit}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Start Real Safe Check-In</span>
                    </button>
                  )}

                {demoState.gpsStatus === 'locked' &&
                  demoState.gpsLat !== null &&
                  demoState.gpsLng !== null && (
                    <a
                      href={`https://www.google.com/maps?q=${encodeURIComponent(
                        `${demoState.gpsLat.toFixed(6)},${demoState.gpsLng.toFixed(6)}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-black/15 hover:bg-black/5 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <span>Verify GPS Pin</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}

                <button
                  type="button"
                  onClick={handleDismissDemo}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-white/90 border border-black/15 hover:bg-white text-xs font-semibold"
                >
                  {demoState.stage === 'countdown'
                    ? 'Cancel Demo'
                    : 'Dismiss Now'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'mine' ? (
            myOwnActiveSession ? (
              (() => {
                const maps = buildSafeCheckInMapsLinks(myOwnActiveSession);
                const meta = parseSafeCheckInSessionMeta(
                  myOwnActiveSession,
                  nowMs
                );
                const movedAlert =
                  !meta.isJourney &&
                  myOwnActiveSession.status === 'moved_alert';
                const journeyOverdue = meta.isJourney && meta.isOverdue;
                const hasPendingPrompt = Boolean(
                  myOwnActiveSession.safety_prompt_at &&
                    (!myOwnActiveSession.safety_confirmed_at ||
                      new Date(myOwnActiveSession.safety_prompt_at).getTime() >
                        new Date(
                          myOwnActiveSession.safety_confirmed_at
                        ).getTime())
                );
                const promptSender = myOwnActiveSession.safety_prompt_by
                  ? profiles.find(
                      (p) => p.id === myOwnActiveSession.safety_prompt_by
                    )
                  : null;
                const sharedNames = myOwnActiveSession.guardian_ids
                  .map(
                    (id) =>
                      profiles.find((p) => p.id === id)?.full_name || 'Guardian'
                  )
                  .join(', ');

                return (
                  <div className="space-y-4">
                    {/* Active Session Status Card */}
                    <div
                      className={`rounded-2xl border p-4 space-y-3 ${
                        journeyOverdue
                          ? 'bg-red-50 border-red-300'
                          : movedAlert
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-emerald-50/70 border-emerald-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                                journeyOverdue
                                  ? 'bg-red-600 text-white animate-pulse'
                                  : movedAlert
                                    ? 'bg-amber-200 text-amber-950'
                                    : 'bg-[#15803D] text-white'
                              }`}
                            >
                              {meta.isJourney ? (
                                <Navigation className="w-3.5 h-3.5" />
                              ) : (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              )}
                              {meta.isJourney
                                ? journeyOverdue
                                  ? 'Journey Overdue · Confirm Arrival Now'
                                  : `Live Journey · ${formatDistanceMeters(
                                      myOwnActiveSession.distance_from_anchor_m
                                    )} traveled`
                                : movedAlert
                                  ? `Location Changed · Moved ${formatDistanceMeters(
                                      myOwnActiveSession.distance_from_anchor_m
                                    )}`
                                  : `Alhamdulillah · At Safe Spot (${formatDistanceMeters(
                                      myOwnActiveSession.distance_from_anchor_m
                                    )})`}
                            </span>
                            {meta.displayLabel && (
                              <span className="px-2 py-0.5 rounded-lg bg-white border border-[#E2EBE4] text-xs font-semibold text-[#0F2419]">
                                {meta.isJourney ? 'To: ' : ''}
                                {meta.displayLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#4A6355]">
                            Shared privately with: <strong>{sharedNames}</strong>
                          </p>
                        </div>

                        {meta.isJourney ? (
                          <span
                            className={`px-2.5 py-1 rounded-lg border text-xs font-bold font-mono tabular-nums inline-flex items-center gap-1.5 ${
                              journeyOverdue
                                ? 'bg-red-600 border-red-700 text-white'
                                : 'bg-white border-emerald-300 text-[#15803D]'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {journeyOverdue
                                ? `00:00 (${formatJourneyOverdueElapsed(
                                    meta.remainingMs
                                  )})`
                                : formatJourneyCountdown(meta.remainingMs)}
                            </span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2EBE4] text-[11px] font-semibold text-[#0F2419] inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                            {formatRemainingTime(
                              myOwnActiveSession.expires_at,
                              nowMs
                            )}
                          </span>
                        )}
                      </div>

                      {journeyOverdue && (
                        <div className="rounded-xl bg-white border-2 border-red-400 p-3 text-xs text-red-950 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <p className="font-medium leading-snug">
                            {meta.hasDestinationPin &&
                            meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M ? (
                              <>
                                <strong>
                                  Did Not Reach Selected Destination (
                                  {formatDistanceMeters(meta.liveDistToDestM)} away):
                                </strong>{' '}
                                Your ETA hit 00:00 and Guardians received your current live GPS pin. Tap{' '}
                                <strong>Reached Destination</strong> once you arrive within {DESTINATION_VERIFIED_RADIUS_M}m.
                              </>
                            ) : (
                              <>
                                <strong>Journey Overdue Alert Sent:</strong> Your ETA timer hit 00:00 and selected Guardians received your latest GPS coordinates. Tap <strong>Reached Destination</strong> below as soon as you arrive safely.
                              </>
                            )}
                          </p>
                        </div>
                      )}

                      {meta.hasDestinationPin && (
                        <div
                          className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                            meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM <= DESTINATION_VERIFIED_RADIUS_M
                              ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                              : 'bg-white border-[#E2EBE4] text-[#0F2419]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <MapPin className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                            <span>
                              Target Pin ({meta.destLabel || 'Destination'}):{' '}
                              <strong>
                                {meta.liveDistToDestM !== null
                                  ? `${formatDistanceMeters(meta.liveDistToDestM)} away`
                                  : 'Locked'}
                              </strong>
                            </span>
                          </span>
                          <span className="text-[11px] font-bold">
                            {meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM <= DESTINATION_VERIFIED_RADIUS_M
                              ? 'Inside 200m Arrival Zone ✓'
                              : `Verifies within ${DESTINATION_VERIFIED_RADIUS_M}m`}
                          </span>
                        </div>
                      )}

                      {/* Incoming Guardian Prompt */}
                      {hasPendingPrompt && (
                        <div className="rounded-xl bg-white border-2 border-amber-400 p-3.5 space-y-2.5 shadow-xs">
                          <div className="space-y-1">
                            <p className="text-xs font-bold text-amber-900">
                              Assalamualaikum — {promptSender?.full_name || 'Your Guardian'} asked:
                            </p>
                            <p className="text-xs sm:text-sm font-medium text-[#0F2419]">
                              “
                              {myOwnActiveSession.safety_prompt_message ||
                                'Are you safe?'}
                              ”
                            </p>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={
                                confirmingSafeId === myOwnActiveSession.id
                              }
                              onClick={() => handleRespondSafe(myOwnActiveSession)}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                            >
                              {confirmingSafeId === myOwnActiveSession.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                              <span>Alhamdulillah, I&apos;m Safe</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveCameraOpen(true)}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-amber-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Camera className="w-4 h-4" />
                              <span>Send Live Selfie + Fresh GPS</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Hardware Telemetry Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="rounded-xl bg-white border border-[#E2EBE4] p-2.5">
                          <p className="text-[10px] text-[#4A6355] uppercase font-semibold">
                            Distance
                          </p>
                          <p className="font-bold text-[#0F2419] mt-0.5">
                            {formatDistanceMeters(
                              myOwnActiveSession.distance_from_anchor_m
                            )}{' '}
                            / {myOwnActiveSession.safe_radius_m}m
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-[#E2EBE4] p-2.5">
                          <p className="text-[10px] text-[#4A6355] uppercase font-semibold">
                            Next 2m Ping
                          </p>
                          <p className="font-bold font-mono text-[#15803D] mt-0.5">
                            {formatNextPingCountdown(
                              myOwnActiveSession.last_ping_at,
                              nowMs
                            )}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-[#E2EBE4] p-2.5">
                          <p className="text-[10px] text-[#4A6355] uppercase font-semibold">
                            GPS Accuracy
                          </p>
                          <p className="font-bold text-[#0F2419] mt-0.5">
                            {typeof myOwnActiveSession.current_accuracy_m ===
                            'number'
                              ? `±${myOwnActiveSession.current_accuracy_m}m`
                              : 'Locked'}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-[#E2EBE4] p-2.5">
                          <p className="text-[10px] text-[#4A6355] uppercase font-semibold">
                            Battery
                          </p>
                          <p className="font-bold text-[#0F2419] mt-0.5">
                            {typeof myOwnActiveSession.current_battery_level ===
                            'number'
                              ? `${myOwnActiveSession.current_battery_level}%`
                              : 'N/A'}
                          </p>
                        </div>
                      </div>

                      {/* Map Pin Links */}
                      <div className="flex flex-wrap gap-2">
                        {maps.anchorUrl && (
                          <a
                            href={maps.anchorUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#E2EBE4] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] inline-flex items-center gap-1.5"
                          >
                            <Lock className="w-3.5 h-3.5 text-[#15803D]" />
                            <span>
                              {meta.isJourney ? 'Start GPS Pin' : 'Locked Safe Spot Pin'}
                            </span>
                            <ExternalLink className="w-3 h-3 text-[#4A6355]" />
                          </a>
                        )}
                        {maps.destinationUrl && (
                          <a
                            href={maps.destinationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-xs font-semibold text-emerald-950 inline-flex items-center gap-1.5"
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                            <span>Destination Pin</span>
                            <ExternalLink className="w-3 h-3 text-[#15803D]" />
                          </a>
                        )}
                        {maps.liveUrl && (
                          <a
                            href={maps.liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#E2EBE4] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] inline-flex items-center gap-1.5"
                          >
                            <Navigation className="w-3.5 h-3.5 text-amber-600" />
                            <span>Live GPS Pin</span>
                            <ExternalLink className="w-3 h-3 text-[#4A6355]" />
                          </a>
                        )}
                      </div>

                      {/* Live Selfie Camera Box (for Zone-Exit / Safety Check Proof) */}
                      {activeCameraOpen && (
                        <LiveCameraSelfieBox
                          accuracyMeters={myOwnActiveSession.current_accuracy_m}
                          submitting={sendingSelfieId === myOwnActiveSession.id}
                          confirmButtonLabel="Send Live Selfie + Fresh GPS"
                          onConfirmCapture={(cap) =>
                            handleSendActiveLiveSelfie(myOwnActiveSession, cap)
                          }
                          onCancel={() => setActiveCameraOpen(false)}
                        />
                      )}

                      {renderSelfieProofCard(myOwnActiveSession)}

                      {/* Controls */}
                      {meta.isJourney ? (
                        <div className="space-y-2 pt-1">
                          <button
                            type="button"
                            disabled={stoppingId === myOwnActiveSession.id}
                            onClick={() => handleStop(myOwnActiveSession)}
                            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] active:scale-[0.99] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-60"
                          >
                            {stoppingId === myOwnActiveSession.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                            <span>
                              Alhamdulillah, Reached Destination (Complete Check-Out)
                            </span>
                          </button>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveCameraOpen((v) => !v)}
                              className="min-h-[42px] px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Camera className="w-4 h-4" />
                              <span>Update Live Selfie</span>
                            </button>

                            <button
                              type="button"
                              disabled={pingingId === myOwnActiveSession.id}
                              onClick={() => handleManualPing(myOwnActiveSession)}
                              className="min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#15803D] text-[#15803D] hover:bg-emerald-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                            >
                              {pingingId === myOwnActiveSession.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <RefreshCw className="w-4 h-4" />
                              )}
                              <span>Fresh GPS Ping</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setActiveCameraOpen((v) => !v)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Camera className="w-4 h-4" />
                            <span>
                              {movedAlert
                                ? 'Send Live Selfie + GPS'
                                : 'Update Live Selfie'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={pingingId === myOwnActiveSession.id}
                            onClick={() => handleManualPing(myOwnActiveSession)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#15803D] text-[#15803D] hover:bg-emerald-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                          >
                            {pingingId === myOwnActiveSession.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RefreshCw className="w-4 h-4" />
                            )}
                            <span>Fresh GPS Ping</span>
                          </button>

                          <button
                            type="button"
                            disabled={stoppingId === myOwnActiveSession.id}
                            onClick={() => handleStop(myOwnActiveSession)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                          >
                            {stoppingId === myOwnActiveSession.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                            <span>Stop Check-In</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {renderBreadcrumbTrail(myOwnActiveSession)}
                  </div>
                );
              })()
            ) : (
              /* Setup New Hardware-Locked Safe Check-In OR Safe Check-Out (Journey) */
              <div className="space-y-4">
                {/* Sub-Tab Toggle: Safe Check-In (Reached Spot) vs Safe Check-Out (Journey) */}
                <div
                  role="tablist"
                  aria-label="Safe Check-In Mode"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#FAFBF9] border border-[#E2EBE4]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mineMode === 'checkin'}
                    onClick={() => setMineMode('checkin')}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      mineMode === 'checkin'
                        ? 'bg-[#15803D] text-white shadow-xs'
                        : 'text-[#0F2419] hover:bg-[#F2F6F3]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Safe Check-In (Reached Spot)</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mineMode === 'journey'}
                    onClick={() => setMineMode('journey')}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      mineMode === 'journey'
                        ? 'bg-[#15803D] text-white shadow-xs'
                        : 'text-[#0F2419] hover:bg-[#F2F6F3]'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Safe Check-Out (Journey)</span>
                  </button>
                </div>

                {mineMode === 'journey' ? (
                  <>
                    {/* Destination Label & Real Destination GPS Coordinates */}
                    <div className="space-y-2.5">
                      <label className="block text-xs font-bold text-[#0F2419]">
                        Destination Label &amp; Target GPS Pin{' '}
                        <span className="font-normal text-[#4A6355]">
                          (Starting GPS always locks from hardware)
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SAFE_CHECKOUT_QUICK_DESTINATIONS.map((dest) => {
                          const active = journeyDestination === dest;
                          return (
                            <button
                              key={dest}
                              type="button"
                              onClick={() =>
                                setJourneyDestination((prev) =>
                                  prev === dest ? '' : dest
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                active
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                              }`}
                            >
                              {dest}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        maxLength={80}
                        value={journeyDestination}
                        onChange={(e) => setJourneyDestination(e.target.value)}
                        placeholder="Custom destination note (e.g. Coaching Center, Bus Stand)..."
                        className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs sm:text-sm text-[#0F2419] placeholder:text-[#4A6355] focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                      />

                      {/* Smart Destination GPS Pin Selector (Family Shared Location + Free Nominatim Search) */}
                      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#0F2419] inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                            <span>
                              Lock Exact Destination GPS (200m Arrival Check)
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setShowFamilyLocationPicker((v) => !v)
                            }
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition-colors ${
                              showFamilyLocationPicker
                                ? 'bg-[#15803D] text-white border-[#15803D]'
                                : 'bg-white text-[#15803D] border-emerald-300 hover:bg-emerald-50'
                            }`}
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Use Family Member&apos;s Shared Location</span>
                          </button>
                        </div>

                        {/* Option 1: Pick From Family Shared Locations / Active Safe Spots */}
                        {showFamilyLocationPicker && (
                          <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden">
                            <div className="px-3 py-1.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between">
                              <span className="text-[11px] font-bold text-[#14532D]">
                                Family Shared Pins &amp; Safe Spots
                              </span>
                              <button
                                type="button"
                                onClick={() => setShowFamilyLocationPicker(false)}
                                className="text-[11px] font-semibold text-[#4A6355] hover:text-[#0F2419]"
                              >
                                Close
                              </button>
                            </div>
                            {familySharedLocations.length === 0 ? (
                              <p className="p-3 text-xs text-[#4A6355]">
                                No shared family location pins found in recent chats or Safe Check-Ins yet. Use place search below.
                              </p>
                            ) : (
                              <div className="max-h-44 overflow-y-auto divide-y divide-[#E2EBE4]">
                                {familySharedLocations.map((opt) => {
                                  const isSelected =
                                    selectedDestinationPin !== null &&
                                    Math.abs(selectedDestinationPin.lat - opt.lat) <
                                      0.0001 &&
                                    Math.abs(selectedDestinationPin.lng - opt.lng) <
                                      0.0001;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        const pinLabel =
                                          opt.label ||
                                          `${opt.memberName}'s Location`;
                                        setSelectedDestinationPin({
                                          lat: opt.lat,
                                          lng: opt.lng,
                                          label: pinLabel,
                                        });
                                        if (!journeyDestination.trim()) {
                                          setJourneyDestination(pinLabel);
                                        }
                                        setShowFamilyLocationPicker(false);
                                      }}
                                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                                        isSelected
                                          ? 'bg-emerald-50'
                                          : 'hover:bg-[#FAFBF9]'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-[#0F2419] truncate">
                                          {opt.memberName}
                                          {opt.memberRelation
                                            ? ` (${opt.memberRelation})`
                                            : ''}{' '}
                                          · {opt.label}
                                        </p>
                                        <p className="text-[10px] text-[#4A6355] font-mono">
                                          {opt.source === 'chat_message'
                                            ? 'Chat Pin'
                                            : opt.isActiveSpot
                                              ? 'Active Safe Spot'
                                              : 'Saved Safe Spot'}{' '}
                                          · {opt.lat.toFixed(4)},{' '}
                                          {opt.lng.toFixed(4)}
                                        </p>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[10px] font-bold shrink-0">
                                        {isSelected ? 'Locked ✓' : 'Select'}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Option 2: Free OpenStreetMap Nominatim Place Search OR Paste Google Maps Link / Raw Coordinates */}
                        <div className="flex gap-1.5">
                          <div className="relative flex-1 min-w-0">
                            <Search className="w-3.5 h-3.5 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              maxLength={1000}
                              value={placeSearchQuery}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPlaceSearchQuery(val);
                                tryLockDirectPinFromInput(val);
                              }}
                              onPaste={(e) => {
                                const pasted =
                                  e.clipboardData?.getData('text') || '';
                                if (pasted) {
                                  window.setTimeout(() => {
                                    tryLockDirectPinFromInput(pasted);
                                  }, 0);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void runNominatimPlaceSearch(placeSearchQuery);
                                }
                              }}
                              placeholder="Search place, OR paste Google Maps link / 25.5941, 85.1376..."
                              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] placeholder:text-[#4A6355] focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={searchingPlaces || placeSearchQuery.trim().length < 2}
                            onClick={() =>
                              void runNominatimPlaceSearch(placeSearchQuery)
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                          >
                            {searchingPlaces ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Search className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {extractCoordinatesFromText(placeSearchQuery)
                                ? 'Lock Pin'
                                : 'Find Pin'}
                            </span>
                          </button>
                        </div>

                        {detectedPasteNotice && (
                          <p className="text-[11px] text-[#15803D] font-semibold">
                            ✓ {detectedPasteNotice}
                          </p>
                        )}

                        {placeSearchError && (
                          <p className="text-[11px] text-amber-800 font-medium">
                            {placeSearchError}
                          </p>
                        )}

                        {placeSearchResults.length > 0 && (
                          <div className="max-h-44 overflow-y-auto rounded-xl border border-[#E2EBE4] bg-white divide-y divide-[#E2EBE4]">
                            {placeSearchResults.map((place) => (
                              <button
                                key={place.placeId}
                                type="button"
                                onClick={() => {
                                  setSelectedDestinationPin({
                                    lat: place.lat,
                                    lng: place.lng,
                                    label: place.shortName,
                                  });
                                  if (!journeyDestination.trim()) {
                                    setJourneyDestination(place.shortName);
                                  }
                                  setPlaceSearchResults([]);
                                  setPlaceSearchError(null);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-emerald-50/70 flex items-start justify-between gap-2 transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#0F2419] truncate">
                                    {place.shortName}{' '}
                                    <span className="font-normal text-[10px] text-[#4A6355] capitalize">
                                      ({place.typeLabel})
                                    </span>
                                  </p>
                                  <p className="text-[10px] text-[#4A6355] line-clamp-1">
                                    {place.displayName}
                                  </p>
                                  <p className="text-[10px] font-mono text-[#15803D]">
                                    {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
                                  </p>
                                </div>
                                <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[10px] font-bold shrink-0 mt-0.5">
                                  Lock Pin
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Locked Target Destination GPS Summary */}
                        {selectedDestinationPin && (
                          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-bold text-[#14532D] truncate">
                                📍 Destination GPS Locked:{' '}
                                {selectedDestinationPin.label ||
                                  journeyDestination ||
                                  'Target Pin'}
                              </p>
                              <p className="text-[10px] font-mono text-[#15803D]">
                                {selectedDestinationPin.lat.toFixed(5)},{' '}
                                {selectedDestinationPin.lng.toFixed(5)} · Verifies arrival within {DESTINATION_VERIFIED_RADIUS_M}m
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <a
                                href={`https://www.google.com/maps?q=${encodeURIComponent(
                                  `${selectedDestinationPin.lat.toFixed(6)},${selectedDestinationPin.lng.toFixed(6)}`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2 py-1 rounded-lg bg-white border border-emerald-300 text-[11px] font-semibold text-[#15803D] inline-flex items-center gap-1"
                              >
                                <span>Preview</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <button
                                type="button"
                                onClick={() => setSelectedDestinationPin(null)}
                                className="px-2 py-1 rounded-lg bg-white border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                              >
                                Clear
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Expected Travel Time (ETA) */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-[#0F2419]">
                        Expected Travel Time (ETA){' '}
                        <span className="font-normal text-[#4A6355]">
                          (Urgent overdue alert fires at 00:00 if arrival isn&apos;t confirmed)
                        </span>
                      </label>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {SAFE_CHECKOUT_ETA_PRESETS.map((opt) => {
                          const selected =
                            !isCustomJourneyEta &&
                            journeyEtaMinutes === opt.valueMinutes;
                          return (
                            <button
                              key={opt.shortLabel}
                              type="button"
                              onClick={() => {
                                setIsCustomJourneyEta(false);
                                setJourneyEtaMinutes(opt.valueMinutes);
                              }}
                              className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                                selected
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomJourneyEta(true);
                            const maxV =
                              customJourneyUnit === 'hrs'
                                ? SAFE_CHECKIN_MAX_HOURS
                                : 180;
                            const parsed = Math.round(Number(customJourneyValue));
                            const clamped =
                              Number.isFinite(parsed) && parsed >= 1
                                ? Math.min(maxV, parsed)
                                : 45;
                            setCustomJourneyValue(String(clamped));
                            setJourneyEtaMinutes(
                              customJourneyUnit === 'hrs'
                                ? clamped * 60
                                : clamped
                            );
                          }}
                          className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                            isCustomJourneyEta
                              ? 'bg-[#15803D] text-white border-[#15803D]'
                              : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                          }`}
                        >
                          Custom
                        </button>
                      </div>

                      {isCustomJourneyEta && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 flex flex-wrap items-center gap-2">
                          <label
                            htmlFor="safe-checkout-custom-eta"
                            className="text-[11px] font-semibold text-[#0F2419] whitespace-nowrap"
                          >
                            Custom ETA:
                          </label>
                          <input
                            id="safe-checkout-custom-eta"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={
                              customJourneyUnit === 'hrs'
                                ? SAFE_CHECKIN_MAX_HOURS
                                : 180
                            }
                            step={1}
                            value={customJourneyValue}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setCustomJourneyValue('');
                                return;
                              }
                              const num = Math.floor(Number(raw));
                              if (!Number.isFinite(num)) return;
                              const maxV =
                                customJourneyUnit === 'hrs'
                                  ? SAFE_CHECKIN_MAX_HOURS
                                  : 180;
                              const clamped = Math.max(1, Math.min(maxV, num));
                              setCustomJourneyValue(String(clamped));
                              setJourneyEtaMinutes(
                                customJourneyUnit === 'hrs'
                                  ? clamped * 60
                                  : clamped
                              );
                            }}
                            onBlur={() => {
                              const num = Math.floor(Number(customJourneyValue));
                              const maxV =
                                customJourneyUnit === 'hrs'
                                  ? SAFE_CHECKIN_MAX_HOURS
                                  : 180;
                              const clamped =
                                Number.isFinite(num) && num >= 1
                                  ? Math.min(maxV, num)
                                  : 45;
                              setCustomJourneyValue(String(clamped));
                              setJourneyEtaMinutes(
                                customJourneyUnit === 'hrs'
                                  ? clamped * 60
                                  : clamped
                              );
                            }}
                            className="w-20 min-h-[36px] px-2.5 rounded-lg border border-[#E2EBE4] bg-white text-xs sm:text-sm font-bold text-[#0F2419] text-center focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                          />
                          <div className="inline-flex rounded-lg border border-[#E2EBE4] bg-white overflow-hidden">
                            {(['min', 'hrs'] as const).map((unit) => (
                              <button
                                key={unit}
                                type="button"
                                onClick={() => {
                                  setCustomJourneyUnit(unit);
                                  const maxV =
                                    unit === 'hrs' ? SAFE_CHECKIN_MAX_HOURS : 180;
                                  const fallback = unit === 'hrs' ? 2 : 45;
                                  const parsed = Math.floor(
                                    Number(customJourneyValue)
                                  );
                                  const clamped =
                                    Number.isFinite(parsed) && parsed >= 1
                                      ? Math.min(maxV, parsed)
                                      : fallback;
                                  setCustomJourneyValue(String(clamped));
                                  setJourneyEtaMinutes(
                                    unit === 'hrs' ? clamped * 60 : clamped
                                  );
                                }}
                                className={`min-h-[36px] px-2.5 text-xs font-bold transition-colors ${
                                  customJourneyUnit === unit
                                    ? 'bg-[#15803D] text-white'
                                    : 'text-[#0F2419] hover:bg-[#F2F6F3]'
                                }`}
                              >
                                {unit}
                              </button>
                            ))}
                          </div>
                          <span className="text-[11px] font-medium text-[#4A6355]">
                            {customJourneyUnit === 'hrs'
                              ? '(1–72h max)'
                              : '(1–180 min)'}
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {/* Quick Place Tag (Label only, NEVER overrides coordinates) */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-[#0F2419]">
                        Optional Place Note{' '}
                        <span className="font-normal text-[#4A6355]">
                          (Label only — GPS coordinates remain hardware-locked)
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SAFE_CHECKIN_QUICK_TAGS.map((tag) => {
                          const active = placeLabel === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() =>
                                setPlaceLabel((prev) =>
                                  prev === tag ? '' : tag
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                active
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                              }`}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        maxLength={80}
                        value={placeLabel}
                        onChange={(e) => setPlaceLabel(e.target.value)}
                        placeholder="Optional short tag (e.g. Library, Coaching Center)..."
                        className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs sm:text-sm text-[#0F2419] placeholder:text-[#4A6355] focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                      />
                    </div>
                  </>
                )}

                {/* Duration & Radius (Safe Check-In Reached Spot only) */}
                {mineMode === 'checkin' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-[#0F2419]">
                        Check-In Duration
                      </label>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                        {SAFE_CHECKIN_DURATIONS.map((opt) => {
                          const selected =
                            !isCustomDuration &&
                            durationMinutes === opt.valueMinutes;
                          return (
                            <button
                              key={opt.shortLabel}
                              type="button"
                              onClick={() => {
                                setIsCustomDuration(false);
                                setDurationMinutes(opt.valueMinutes);
                              }}
                              className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                                selected
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomDuration(true);
                            const parsed = Math.round(Number(customHoursInput));
                            const clamped =
                              Number.isFinite(parsed) &&
                              parsed >= SAFE_CHECKIN_MIN_HOURS
                                ? Math.min(SAFE_CHECKIN_MAX_HOURS, parsed)
                                : 12;
                            setCustomHoursInput(String(clamped));
                            setDurationMinutes(clamped * 60);
                          }}
                          className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                            isCustomDuration
                              ? 'bg-[#15803D] text-white border-[#15803D]'
                              : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                          }`}
                        >
                          Custom
                        </button>
                      </div>

                      {isCustomDuration && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 flex items-center gap-2.5">
                          <label
                            htmlFor="safe-checkin-custom-hours"
                            className="text-[11px] font-semibold text-[#0F2419] whitespace-nowrap"
                          >
                            Custom hours:
                          </label>
                          <input
                            id="safe-checkin-custom-hours"
                            type="number"
                            inputMode="numeric"
                            min={SAFE_CHECKIN_MIN_HOURS}
                            max={SAFE_CHECKIN_MAX_HOURS}
                            step={1}
                            value={customHoursInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setCustomHoursInput('');
                                return;
                              }
                              const num = Math.floor(Number(raw));
                              if (!Number.isFinite(num)) return;
                              const clamped = Math.max(
                                SAFE_CHECKIN_MIN_HOURS,
                                Math.min(SAFE_CHECKIN_MAX_HOURS, num)
                              );
                              setCustomHoursInput(String(clamped));
                              setDurationMinutes(clamped * 60);
                            }}
                            onBlur={() => {
                              const num = Math.floor(Number(customHoursInput));
                              const clamped =
                                Number.isFinite(num) &&
                                num >= SAFE_CHECKIN_MIN_HOURS
                                  ? Math.min(SAFE_CHECKIN_MAX_HOURS, num)
                                  : 12;
                              setCustomHoursInput(String(clamped));
                              setDurationMinutes(clamped * 60);
                            }}
                            className="w-20 min-h-[36px] px-2.5 rounded-lg border border-[#E2EBE4] bg-white text-xs sm:text-sm font-bold text-[#0F2419] text-center focus:outline-none focus:ring-2 focus:ring-[#15803D]/30"
                          />
                          <span className="text-[11px] font-medium text-[#4A6355]">
                            hrs (1–72h max)
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-[#0F2419]">
                        Safe Radius Alert Zone
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {SAFE_CHECKIN_RADII_M.map((r) => {
                          const selected = safeRadiusM === r;
                          return (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setSafeRadiusM(r)}
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                selected
                                  ? 'bg-[#15803D] text-white border-[#15803D]'
                                  : 'bg-[#FAFBF9] text-[#0F2419] border-[#E2EBE4] hover:bg-[#F2F6F3]'
                              }`}
                            >
                              {r}m Zone
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-[#4A6355]">
                        If you move beyond {safeRadiusM}m, selected Guardians get an instant chime &amp; live GPS alert.
                      </p>
                    </div>
                  </div>
                )}

                {/* Guardian Checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#0F2419]">
                      Select Parents / Trusted Guardians (Private Access Only)
                    </label>
                    <span className="text-[11px] font-semibold text-[#15803D]">
                      {selectedGuardianIds.length} selected
                    </span>
                  </div>

                  {eligibleGuardians.length === 0 ? (
                    <p className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3 text-xs text-[#4A6355]">
                      No other verified family members available yet.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto rounded-2xl border border-[#E2EBE4] divide-y divide-[#E2EBE4] bg-white">
                      {eligibleGuardians.map((member) => {
                        const checked = selectedGuardianIds.includes(member.id);
                        const isTrusted = trustedContactIds.includes(member.id);
                        const isPreselected = preselectedGuardianId === member.id;
                        return (
                          <button
                            key={member.id}
                            type="button"
                            onClick={() => toggleGuardian(member.id)}
                            className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                              checked
                                ? 'bg-emerald-50/70'
                                : 'hover:bg-[#FAFBF9]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                                  {member.full_name}
                                </span>
                                {isPreselected && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                    Active Chat
                                  </span>
                                )}
                                {isTrusted && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                                    Trusted
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#4A6355] truncate">
                                {formatMemberRelationAndTitle(member)}
                              </p>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-[#15803D] border-[#15803D] text-white'
                                  : 'border-[#C8D6CB] bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Optional Live Camera-Only Arrival Selfie Proof */}
                <div className="space-y-2">
                  {arrivalSelfie ? (
                    <div className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-3 flex items-center gap-3">
                      <img
                        src={arrivalSelfie.previewDataUrl}
                        alt="Arrival live selfie preview"
                        className="w-16 h-16 rounded-xl object-cover border border-emerald-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-bold text-[#0F2419]">
                          Live Camera Proof Ready ({Math.max(1, Math.round(arrivalSelfie.bytes / 1024))} KB)
                        </p>
                        <p className="text-[11px] text-[#4A6355]">
                          Watermarked · Private to selected Guardians · Auto-purges after check-in (≤72h)
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setArrivalSelfie(null);
                              setArrivalCameraOpen(true);
                            }}
                            className="text-[11px] font-bold text-[#15803D] hover:underline"
                          >
                            Retake
                          </button>
                          <button
                            type="button"
                            onClick={() => setArrivalSelfie(null)}
                            className="text-[11px] font-semibold text-red-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : arrivalCameraOpen ? (
                    <LiveCameraSelfieBox
                      confirmButtonLabel="Attach Live Selfie Proof"
                      onConfirmCapture={(cap) => {
                        setArrivalSelfie(cap);
                        setArrivalCameraOpen(false);
                      }}
                      onCancel={() => setArrivalCameraOpen(false)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setArrivalCameraOpen(true)}
                      className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-dashed border-[#15803D]/50 bg-emerald-50/50 hover:bg-emerald-50 text-[#14532D] text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Camera className="w-4 h-4 text-[#15803D]" />
                      <span>
                        Optional: Snap Live Selfie Proof (Camera Only · Zero Gallery)
                      </span>
                    </button>
                  )}
                </div>

                {/* Compact Subtle 10-Second Safety Alert Demo Button */}
                <button
                  type="button"
                  disabled={
                    starting ||
                    Boolean(demoState && demoState.stage === 'countdown')
                  }
                  onClick={handleStartSafetyAlertDemo}
                  className="w-full min-h-[38px] px-3.5 py-2 rounded-xl border border-amber-300/80 bg-amber-50/70 hover:bg-amber-100/80 text-amber-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <BellRing className="w-3.5 h-3.5 text-amber-700" />
                  <span>Test 10s Alert &amp; Chime (Demo)</span>
                </button>

                {/* Primary Hardware GPS Lock CTA */}
                <button
                  type="button"
                  disabled={
                    starting || tableMissing || selectedGuardianIds.length === 0
                  }
                  onClick={handleStartSubmit}
                  className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#15803D] hover:bg-[#14532D] active:scale-[0.99] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50"
                >
                  {starting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {mineMode === 'journey'
                          ? 'Starting Live Journey...'
                          : 'Locking Hardware GPS...'}
                      </span>
                    </>
                  ) : mineMode === 'journey' ? (
                    <>
                      <Navigation className="w-4 h-4" />
                      <span>Fi Amanillah, Starting Journey (Track Live)</span>
                    </>
                  ) : (
                    <>
                      <MapPin className="w-4 h-4" />
                      <span>
                        Alhamdulillah, Reached Safe Spot (Lock Hardware GPS)
                      </span>
                    </>
                  )}
                </button>
              </div>
            )
          ) : (
            /* Family Check-Ins (Guardian / Super Admin View) */
            <div className="space-y-4">
              {incomingActiveSessions.length === 0 ? (
                <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-white border border-[#E2EBE4] text-[#15803D] flex items-center justify-center mx-auto">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-[#0F2419]">
                    No Active Family Safe Check-Ins Right Now
                  </p>
                  <p className="text-xs text-[#4A6355] max-w-sm mx-auto leading-relaxed">
                    Whenever a family member locks their Safe Spot or starts a Safe Check-Out Journey and selects you as a Guardian, their live 2-minute GPS check-in and alerts appear here.
                  </p>
                </div>
              ) : (
                incomingActiveSessions.map((session) => {
                  const sender = profiles.find(
                    (p) => p.id === session.sender_id
                  );
                  const maps = buildSafeCheckInMapsLinks(session);
                  const meta = parseSafeCheckInSessionMeta(session, nowMs);
                  const journeyOverdue = meta.isJourney && meta.isOverdue;
                  const movedAlert =
                    !meta.isJourney && session.status === 'moved_alert';
                  const confirmedRecent = Boolean(session.safety_confirmed_at);

                  return (
                    <div
                      key={session.id}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        journeyOverdue
                          ? 'bg-red-50 border-red-300'
                          : movedAlert
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-white border-[#E2EBE4]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-[#0F2419]">
                              {sender?.full_name || 'Family Member'}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                                journeyOverdue
                                  ? 'bg-red-600 text-white animate-pulse'
                                  : movedAlert
                                    ? 'bg-amber-200 text-amber-950'
                                    : 'bg-emerald-100 text-emerald-900'
                              }`}
                            >
                              {meta.isJourney
                                ? journeyOverdue
                                  ? '🚨 Journey Overdue'
                                  : `Live Journey · ${formatDistanceMeters(
                                      session.distance_from_anchor_m
                                    )}`
                                : movedAlert
                                  ? `Location Changed · Moved ${formatDistanceMeters(
                                      session.distance_from_anchor_m
                                    )}`
                                  : `At Safe Spot (${formatDistanceMeters(
                                      session.distance_from_anchor_m
                                    )})`}
                            </span>
                            {meta.displayLabel && (
                              <span className="px-2 py-0.5 rounded-lg bg-[#FAFBF9] border border-[#E2EBE4] text-[11px] font-semibold text-[#0F2419]">
                                {meta.isJourney ? 'To: ' : ''}
                                {meta.displayLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#4A6355]">
                            {meta.isJourney ? 'Departed at ' : 'Hardware GPS Locked at '}
                            {formatShortTime(session.anchor_captured_at)} · Last
                            ping {formatShortTime(session.last_ping_at)} ·{' '}
                            {typeof session.current_accuracy_m === 'number'
                              ? `±${session.current_accuracy_m}m`
                              : 'GPS Verified'}
                            {typeof session.current_battery_level === 'number'
                              ? ` · Battery ${session.current_battery_level}%`
                              : ''}
                          </p>
                          {confirmedRecent && (
                            <p className="text-[11px] font-bold text-[#15803D] inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                Replied “Alhamdulillah, I&apos;m Safe” at{' '}
                                {formatShortTime(session.safety_confirmed_at)}
                              </span>
                            </p>
                          )}
                        </div>

                        {meta.isJourney ? (
                          <span
                            className={`px-2 py-1 rounded-lg border text-[11px] font-bold font-mono tabular-nums ${
                              journeyOverdue
                                ? 'bg-red-600 border-red-700 text-white'
                                : 'bg-[#FAFBF9] border-emerald-200 text-[#15803D]'
                            }`}
                          >
                            {journeyOverdue
                              ? `00:00 (${formatJourneyOverdueElapsed(
                                  meta.remainingMs
                                )})`
                              : `${formatJourneyCountdown(meta.remainingMs)} ETA`}
                          </span>
                        ) : (
                          <span className="px-2 py-1 rounded-lg bg-[#FAFBF9] border border-[#E2EBE4] text-[11px] font-semibold text-[#0F2419]">
                            {formatRemainingTime(session.expires_at, nowMs)}
                          </span>
                        )}
                      </div>

                      {meta.hasDestinationPin && (
                        <div
                          className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                            journeyOverdue &&
                            meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M
                              ? 'bg-red-100/80 border-red-300 text-red-950'
                              : meta.liveDistToDestM !== null &&
                                  meta.liveDistToDestM <=
                                    DESTINATION_VERIFIED_RADIUS_M
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                                : 'bg-[#FAFBF9] border-[#E2EBE4] text-[#0F2419]'
                          }`}
                        >
                          <span className="font-semibold">
                            {journeyOverdue &&
                            meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M
                              ? `🚨 Did Not Reach Selected Destination (${meta.destLabel || 'Pin'}) — ${formatDistanceMeters(
                                  meta.liveDistToDestM
                                )} away`
                              : `Target Destination (${meta.destLabel || 'Pin'}): ${
                                  meta.liveDistToDestM !== null
                                    ? `${formatDistanceMeters(
                                        meta.liveDistToDestM
                                      )} away`
                                    : 'GPS Locked'
                                }`}
                          </span>
                          {meta.liveDistToDestM !== null &&
                            meta.liveDistToDestM <=
                              DESTINATION_VERIFIED_RADIUS_M && (
                              <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                                Within 200m ✓
                              </span>
                            )}
                        </div>
                      )}

                      {/* Free Google Maps Links */}
                      <div className="flex flex-wrap gap-2">
                        {maps.anchorUrl && (
                          <a
                            href={maps.anchorUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#E2EBE4] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] inline-flex items-center gap-1.5"
                          >
                            <Lock className="w-3.5 h-3.5 text-[#15803D]" />
                            <span>
                              {meta.isJourney ? 'Start GPS Pin' : 'Safe Spot Pin'}
                            </span>
                            <ExternalLink className="w-3 h-3 text-[#4A6355]" />
                          </a>
                        )}
                        {maps.destinationUrl && (
                          <a
                            href={maps.destinationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-xs font-semibold text-emerald-950 inline-flex items-center gap-1.5"
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#15803D]" />
                            <span>Destination Pin</span>
                            <ExternalLink className="w-3 h-3 text-[#15803D]" />
                          </a>
                        )}
                        {maps.liveUrl && (
                          <a
                            href={maps.liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Check Live Location</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {maps.directionsUrl && (
                          <a
                            href={maps.directionsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#E2EBE4] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] inline-flex items-center gap-1.5"
                          >
                            <span>Directions</span>
                            <ExternalLink className="w-3 h-3 text-[#4A6355]" />
                          </a>
                        )}
                      </div>

                      {renderSelfieProofCard(session)}

                      {/* Guardian One-Tap Safety Check Prompt */}
                      <div className="rounded-xl bg-[#FAFBF9] border border-[#E2EBE4] p-2.5 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={160}
                          value={customPromptNoteById[session.id] || ''}
                          onChange={(e) =>
                            setCustomPromptNoteById((prev) => ({
                              ...prev,
                              [session.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional message (default: Assalamualaikum — Are you safe?)"
                          className="flex-1 min-h-[38px] px-3 rounded-lg bg-white border border-[#E2EBE4] text-xs text-[#0F2419] placeholder:text-[#4A6355] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={promptingId === session.id}
                          onClick={() => handleAskAreYouSafe(session)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
                        >
                          {promptingId === session.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>Ask: Are You Safe?</span>
                        </button>
                      </div>

                      {renderBreadcrumbTrail(session)}
                    </div>
                  );
                })
              )}

              {recentEndedSessions.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#E2EBE4]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#4A6355]">
                    Recent Check-Ins (≤72h · Auto-Purging)
                  </p>
                  <div className="space-y-1.5">
                    {recentEndedSessions.slice(0, 5).map((item) => {
                      const sender = profiles.find(
                        (p) => p.id === item.sender_id
                      );
                      const endedMeta = parseSafeCheckInSessionMeta(item, nowMs);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-semibold text-[#0F2419]">
                              {item.sender_id === currentUser.id
                                ? 'You'
                                : sender?.full_name || 'Family Member'}
                            </span>
                            {endedMeta.displayLabel
                              ? ` · ${endedMeta.displayLabel}`
                              : ''}
                            <span className="text-[#4A6355]">
                              {' '}
                              · Locked {formatShortTime(item.anchor_captured_at)}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${
                              endedMeta.destVerified === true
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : endedMeta.destVerified === false
                                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                                  : 'bg-white border-[#E2EBE4] text-[#4A6355] capitalize'
                            }`}
                          >
                            {endedMeta.destVerified === true
                              ? 'Verified Arrival ✓'
                              : endedMeta.destVerified === false
                                ? `Outside Pin (${formatDistanceMeters(
                                    endedMeta.destDistM
                                  )})`
                                : endedMeta.completedAtIso
                                  ? 'Arrived Safe'
                                  : item.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tap-to-Enlarge Live Selfie Proof Lightbox */}
      {lightboxSelfieUrl && (
        <div
          className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxSelfieUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxSelfieUrl(null)}
            aria-label="Close enlarged live selfie"
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxSelfieUrl}
            alt="Enlarged Safe Check-In live camera proof"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88dvh] rounded-2xl border border-white/20 shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
