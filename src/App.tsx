import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Ban,
  BellRing,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Square,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  ActivityAuditEventType,
  ActivityAuditLog,
  ChatMessage,
  ChatRequest,
  DELETED_FOR_EVERYONE_SENTINEL,
  DELETED_FOR_EVERYONE_YOU,
  EMERGENCY_KILL_SWITCH_SETTING_KEY,
  computeEffectiveSosRecipients,
  ensureUserProfile,
  FamilyProfile,
  fetchEmergencyKillSwitchStatus,
  fetchHelperAdminIdsFromAppSettings,
  fetchMemberPushDiagnosticsAllowed,
  fetchRequireAdminApprovalSetting,
  fetchSuperAdminDualSecretHashes,
  fetchVideoUploadAllowedIdsFromAppSettings,
  HELPER_ADMIN_SETTING_PREFIX,
  isDeletedMessage,
  isHelperAdminMenuAuthorized,
  isHelperAdminProfile,
  isNetworkError,
  isProtectedSuperAdmin,
  isSchemaMissingError,
  isSuperAdminMenuAuthorized,
  LiveActiveCallEntry,
  LiveInteractionPresenceEntry,
  MAX_HELPER_ADMINS,
  MEMBER_PUSH_DIAGNOSTICS_SETTING_KEY,
  ModerationActionType,
  ModerationLog,
  normalizeProfile,
  PROTECTED_SUPER_ADMIN_EMAIL,
  readCachedEmergencyKillSwitch,
  readCachedHelperAdminIds,
  readCachedMemberPushDiagnosticsAllowed,
  readCachedRequireAdminApproval,
  readCachedSosTrustedContacts,
  readCachedDiscoverability,
  readCachedSuperAdminDualSecretHashes,
  reconnectSupabaseRealtime,
  REQUIRE_ADMIN_APPROVAL_SETTING_KEY,
  resolveMessageStatus,
  retryOnNetworkError,
  saveEmergencyKillSwitchStatus,
  saveHelperAdminStatusToAppSettings,
  saveMemberPushDiagnosticsAllowed,
  saveRequireAdminApprovalSetting,
  saveSuperAdminDualSecretHashes,
  saveVideoUploadPermissionToAppSettings,
  SecurityBlockedTargetRecord,
  SecurityIntrusionLogRecord,
  SafeCheckInRecord,
  SosAlertRecord,
  SuperAdminDualSecretHashes,
  supabase,
  SUPABASE_ANON_KEY,
  SUPABASE_RLS_FIX_SQL,
  SUPABASE_URL,
  syncSupabaseRealtimeAuth,
  updateOwnProfileDiscoverability,
  UserDeviceRecord,
  VAULT_SECRET_1_SETTING_KEY,
  VAULT_SECRET_2_SETTING_KEY,
  VIDEO_UPLOAD_SETTING_PREFIX,
  VerificationVideoRecord,
  writeCachedDiscoverability,
  writeCachedEmergencyKillSwitch,
  writeCachedHelperAdminIds,
  writeCachedMemberPushDiagnosticsAllowed,
  writeCachedRequireAdminApproval,
  writeCachedSosTrustedContacts,
  writeCachedSuperAdminDualSecretHashes,
} from './lib/supabase';
import {
  checkVisitorBlockedAndKillSwitch,
  clearAllSecurityIntrusionLogs,
  clearSuperAdminGateUnlock,
  detectSuspiciousInjection,
  fetchSecurityBlockedTargets,
  fetchSecurityIntrusionLogs,
  logSecurityIntrusionEvent,
  readValidSuperAdminGateUnlock,
  toggleIpAndDeviceBlock,
  trackActionRateAndDetectSpam,
  writeSuperAdminGateUnlock,
} from './lib/securityVault';
import {
  extractChatExternalUrls,
  inspectChatLinkSafety,
  LINK_FIREWALL_REMOVED_MESSAGE,
  parseGifMessageMarker,
  stripExternalUrlsForModeration,
} from './lib/securityAudit';
import { parseIslamicCardMarker } from './lib/islamicGreetings';
import {
  buildLiveLocationMarker,
  formatLiveLocationRemaining,
  isLiveLocationPayloadActive,
  type LiveLocationPayload,
  type LiveLocationPeerPin,
  type LiveLocationWatchController,
  parseLiveLocationMarker,
  type PeerJoinLocationWatchController,
  sanitizeLiveLocationPeerPin,
  startLiveLocationWatch,
  startPeerJoinLocationWatch,
} from './lib/liveLocation';
import {
  areSamePhysicalPhoneRecords,
  checkSuperAdminDeviceStatusFast,
  clearDeviceSessionLoginMs,
  clearLocalDeviceOwnerLock,
  clearNewDeviceVideoSubmittedLocally,
  evaluateDeviceEnforcement,
  getBatteryManagerIfSupported,
  getDeviceSessionLoginMs,
  getOrCreateBrowserDeviceId,
  getOrCreatePersistentInstallDeviceId,
  getPersistentDeviceFingerprints,
  isNewDeviceVideoSubmittedLocally,
  markNewDeviceVideoSubmittedLocally,
  readDurableDeviceSessionLoginMs,
  syncCurrentUserDeviceBatteryAndHeartbeat,
  syncCurrentUserDeviceSession,
  trustCurrentSuperAdminDevice,
  trustInitialUserDevice,
} from './lib/deviceTelemetry';
import {
  ChatWallpaperId,
  getChatTheme,
  getSavedWallpaper,
  saveWallpaper,
} from './lib/chatThemes';
import { ChatThemePickerModal } from './components/ChatThemePickerModal';
import {
  computeStrikeEscalation,
  DEFAULT_SAFE_FEEDBACK_NOTE,
  evaluateImageModerationViaApi,
  extractChatMediaStoragePath,
  extractMessageIdFromEvidencePath,
  formatStrikeWarningMessage,
  isImageModerationAvailable,
  isModerationRemovedContent,
  loadAllowContextNotesAndSafeIds,
  markLogReviewedSafeLocally,
  markPhotoIdChecked,
  MODERATION_REMOVED_MESSAGE,
  readCheckedPhotoIds,
  readLocalModerationLogMeta,
  runFastLocalImageModerationCheck,
  saveLocalModerationLogMeta,
  saveModerationFeedbackNote,
} from './lib/imageModeration';
import { evaluateSafetyModeration } from './lib/moderation';
import {
  BroadcastMediaInput,
  cleanupPreviousUserAvatars,
  consumeAndUploadPendingSignupAvatar,
  formatMemberRelationAndTitle,
  getSignedModerationEvidenceUrl,
  uploadAvatarToSupabase,
  uploadChatPhotoToSupabase,
  uploadChatVideoToSupabase,
  uploadChatVoiceNoteToSupabase,
} from './lib/profileUtils';
import {
  cleanupExpiredBroadcastMedia,
  cleanupExpiredChatVideos,
  cleanupExpiredSafeCheckInSelfies,
  cleanupExpiredVerificationVideos,
  extractStoragePathFromUrl,
  FullMediaCleanupSummary,
  getAutoCleanOldChatMediaEnabled,
  runFullMediaStorageCleanup,
} from './lib/storageCleanup';
import { runAutoClean30dWithPdfBackup } from './lib/archiveVault';
import { renderWatermarkedImageBlob } from './lib/mediaOptimization';
import {
  AutoDownloadNetworkMode,
  canAutoDownloadOnCurrentNetwork,
  clearAllOfflineDataForUser,
  clearCachedMediaByPeer,
  deleteCachedMedia,
  deleteMessageDeviceMedia,
  fetchMediaBlobResumable,
  getAutoDownloadNetworkMode,
  getCachedMedia,
  hydrateAutoDownloadPrefsFromNative,
  isAutoCacheMediaEnabled,
  isExpired24hVideoMessage,
  listRestoredMessages,
  MAX_CACHEABLE_ITEM_BYTES,
  MAX_CACHEABLE_VIDEO_BYTES,
  purgeExpiredLocalVideoCache,
  putCachedMedia,
  setAutoCacheMediaEnabled,
  setAutoDownloadNetworkMode,
} from './lib/localMediaCache';
import {
  exportEncryptedChatBackup,
  restoreEncryptedChatBackup,
} from './lib/chatBackup';
import {
  formatChatListTimestamp,
  formatLastSeenLabel,
  getChatRoomId,
} from './lib/presenceUtils';
import {
  acknowledgePendingMessagesDelivered,
  dismissCallNotificationInSw,
  enablePushNotificationsForUser,
  getPushPermissionState,
  hydrateProductionServerUrlFromSupabase,
  PushPermissionState,
  subscribeForegroundPushMessages,
  syncExistingPushTokenIfGranted,
  triggerServerPushNotification,
  unregisterFcmTokenForUser,
} from './lib/pushNotifications';
import {
  acquireCallMediaStream,
  ActiveCallSession,
  CALL_INBOX_SIGNAL_EVENT,
  CALL_SIGNAL_POLL_INTERVAL_MS,
  CallKind,
  CallPhase,
  CallsTableStatus,
  classifyCallsTableError,
  formatMissedCallBubble,
  IncomingCallInvitePayload,
  isCallsTableMissing,
  markCallsTableMissing,
  parseCallHistoryContent,
  sendRealtimeBroadcastReliable,
  stopMediaStream,
  WaitingCallSession,
} from './lib/webrtcCall';
import { unlockCallRingtoneAudio } from './lib/callRingtoneService';
import {
  AUTO_REPLY_CHAT_DELAY_MS,
  AutoReplyConfig,
  AutoReplyTriggerContext,
  canSendAutoReplyToPeer,
  claimAutoReplyForCall,
  DEFAULT_AUTO_REPLY_CONFIG,
  formatAutoReplyMessage,
  hasRecentCallAutoReplyForPeer,
  isAutoReplyMessageContent,
  readAutoReplyConfigFromUserMetadata,
  readLocalAutoReplyConfig,
  recordAutoReplySentCooldown,
  recordAutoReplySentForCallPeer,
  releaseAutoReplyCallClaim,
  saveAutoReplyConfig,
  stripAutoReplyPrefix,
  writeLocalAutoReplyConfig,
} from './lib/autoReply';
import {
  acknowledgeSosAlertInDb,
  buildGoogleMapsPinUrl,
  captureCurrentGpsLocation,
  capturePreciseLocationPin,
  dispatchOrQueueSosAlert,
  processSosRetryQueue,
  QueuedSosAlertJob,
  readSosRetryQueue,
  refreshActiveSosGpsLocation,
  removeSosRetryQueueItem,
  resolveSosAlertInDb,
  SOS_GPS_REFRESH_INTERVAL_MS,
  SOS_RERING_DELAYS_MS,
  startSosSirenRingtone,
  upsertSosRetryQueueItem,
} from './lib/sosEmergency';
import {
  attachSafeCheckInLiveSelfieWithGps,
  buildSafeCheckInMapsLinks,
  completeSafeCheckOutJourney,
  DESTINATION_VERIFIED_RADIUS_M,
  fetchActiveSafeCheckIns,
  formatDistanceMeters,
  isSafeCheckInSessionActive,
  parseSafeCheckInSessionMeta,
  playSafeCheckChime,
  respondIAmSafeWithFreshGps,
  SAFE_CHECKIN_PING_INTERVAL_MS,
  sendGuardianSafetyPrompt,
  sendSafeCheckInLivePing,
  showSafeCheckDeviceNotification,
  startHardwareSafeCheckIn,
  stopSafeCheckAlarm,
  stopSafeCheckInSession,
  triggerJourneyOverdueAlert,
} from './lib/safeCheckIn';
import {
  buildBackendApiUrl,
  consumePendingNativeIncomingCall,
  consumePendingNativeSafeCheckInDeepLink,
  disableNativeSecureScreen,
  exitCapacitorApp,
  getNativeAndroidPushPermissionStatus,
  hideNativeSplashScreen,
  isNativeAndroidApk,
  isNativeCapacitorPlatform,
  markNativeCallDismissed,
  type NativeIncomingCallPayload,
  type NativeSafeCheckInDeepLinkPayload,
  persistNativeAuthTokensToPrefs,
  registerCapacitorAppStateChange,
  registerCapacitorBackButton,
  registerNativeAppUrlOpenListener,
  showNativeMessageNotification,
  stopNativeEmergencySiren,
  subscribeNativeAndroidPushEvents,
  subscribeNativeIncomingCall,
  subscribeNativeSafeCheckInDeepLink,
  syncNativeCallWatcherSession,
} from './lib/capacitorBridge';
import {
  AUTH_SESSION_DEAD_EVENT,
  clearNativeAuthSessionBackup,
  hasPermanentSessionBackup,
  hydrateAuthStorageFromDurableBackups,
  isExplicitSignOutActive,
  markExplicitSignOut,
  persistDurableBootstrapProfile,
  readDurableBootstrapProfile,
  recoverAndSyncAuthSession,
  RecoverAndSyncAuthResult,
  restoreNativeAuthSessionBackup,
  SESSION_EXPIRED_REDIRECT_MESSAGE,
  syncFromLatestNativeAuthTokens,
} from './lib/authPersistence';
import {
  buildMessageNotificationPreview,
  buildMessageNotificationTag,
  claimMessageNotificationId,
} from './lib/notificationDedup';
import {
  consumePasswordRecoveryUrl,
  isInlineOtpResetInProgress,
} from './lib/passwordRecovery';
import { AppHeader } from './components/AppHeader';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { CallOverlayModal } from './components/CallOverlayModal';
import {
  ChatMediaPayload,
  ChatWindow,
  isPdfDocumentMedia,
  isVideoMedia,
  isVoiceNoteMedia,
} from './components/ChatWindow';
import { MessageStatusTicks } from './components/MessageStatusTicks';
import { NewRequestModal } from './components/NewRequestModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PendingVerificationScreen } from './components/PendingVerificationScreen';
import { PushDiagnosticsModal } from './components/PushDiagnosticsModal';
import { RequestCard } from './components/RequestCard';
import {
  ProfileEditFormData,
  SafetyShieldModal,
} from './components/SafetyShieldModal';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import {
  ConfirmSosResolutionModal,
  SosEmergencyModal,
} from './components/SosEmergencyModal';
import { SafeCheckInModal } from './components/SafeCheckInModal';
import { SecurityAuditModal } from './components/SecurityAuditCard';
import { StealthDualPasswordLockScreen } from './components/StealthDualPasswordLockScreen';
import { SuperAdminDashboardModal } from './components/SuperAdminDashboardModal';
import { SuperAdminSecurityVaultModal } from './components/SuperAdminSecurityVaultModal';
import { VerificationVideoPlayer } from './components/VerificationVideoPlayer';
import { VideoVerificationModal } from './components/VideoVerificationModal';
import { QuranReaderModal } from './components/QuranReaderModal';
import {
  HadithCorrectionReportPayload,
  HadithReaderModal,
} from './components/HadithReaderModal';
import { QasasUlAmbiyaModal } from './components/QasasUlAmbiyaModal';
import {
  enableChatFreezeWithPin,
  loadChatFreezeRecord,
  playGentleBubbleMarimbaSound,
  readChatFreezeEnabledSync,
  verifyAndDisableChatFreeze,
} from './lib/chatFreeze';
import { AppGuideModal } from './components/AppGuideModal';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { AndroidCallPermissionBanner } from './components/AndroidCallPermissionBanner';
import { AiAssistantModal } from './components/AiAssistantModal';
import { KidsTouchCanvasModal } from './components/KidsTouchCanvasModal';
import { KidsDressUpModal } from './components/KidsDressUpModal';
import { PrivateCycleTrackerModal } from './components/PrivateCycleTrackerModal';
import {
  BackLayerEntry,
  BackNavigationProvider,
  MAX_NAV_STACK_DEPTH,
  dispatchTopBackLayer,
  popNavStep,
  pushReturnStep,
  pushUniqueNavStep,
  removeNavStep,
} from './lib/backNavigation';

type HomeTab = 'chats' | 'requests';

type AppModalKey =
  | 'settings'
  | 'quran'
  | 'hadith'
  | 'qasas'
  | 'ai_assistant'
  | 'app_guide'
  | 'kids_canvas'
  | 'kids_dressup'
  | 'theme_picker'
  | 'safety'
  | 'super_admin'
  | 'push_diagnostics'
  | 'security_vault'
  | 'security_audit'
  | 'sos'
  | 'new_request'
  | 'safe_checkin'
  | 'video_verification'
  | 'cycle_tracker';

interface VideoTarget {
  requestId?: string | null;
  targetName?: string;
  mode?: 'initial' | 'request' | 'new_device';
}

const NAV_UID_KEY = 'fdc_active_uid';

interface BubbleGuardParticle {
  kind: 'bubble' | 'star' | 'ring';
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  maxSize: number;
  rotation: number;
  vr: number;
  color: string;
  glow: string;
  bornAt: number;
  lifeMs: number;
  points: number;
}

const BUBBLE_GUARD_PALETTE: readonly { color: string; glow: string }[] = [
  { color: '#38BDF8', glow: 'rgba(56, 189, 248, 0.72)' }, // sky
  { color: '#34D399', glow: 'rgba(52, 211, 153, 0.72)' }, // emerald
  { color: '#F472B6', glow: 'rgba(244, 114, 182, 0.74)' }, // pink
  { color: '#FBBF24', glow: 'rgba(251, 191, 36, 0.76)' }, // gold
  { color: '#A78BFA', glow: 'rgba(167, 139, 250, 0.74)' }, // violet
  { color: '#2DD4BF', glow: 'rgba(45, 212, 191, 0.72)' }, // teal
  { color: '#FB7185', glow: 'rgba(251, 113, 133, 0.74)' }, // coral
  { color: '#60A5FA', glow: 'rgba(96, 165, 250, 0.72)' }, // azure
];

function drawBubbleGuardStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number,
  rotation: number
): void {
  let rot = rotation - Math.PI / 2;
  const step = Math.PI / spikes;
  ctx.beginPath();
  for (let i = 0; i < spikes; i += 1) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
}

/**
 * 100% transparent pointer-capturing overlay scoped strictly to the Home User List area.
 * Keeps the underlying family chat list completely visible without darkening, intercepts
 * every tap/drag silently (zero PIN popup), and spawns MX-Player style glowing bubbles,
 * rotating stars, expanding ripple rings, and gentle bubble/marimba audio fading out in ~1.2s.
 */
const TransparentBubbleGuardOverlay: React.FC = React.memo(() => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<BubbleGuardParticle[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafIdRef.current = null;
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafIdRef.current = null;
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.width / dpr;
      const cssH = canvas.height / dpr;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const list = particlesRef.current;
      const survivors: BubbleGuardParticle[] = [];

      for (let i = 0; i < list.length; i += 1) {
        const p = list[i];
        const age = now - p.bornAt;
        if (age >= p.lifeMs) continue;
        const progress = age / p.lifeMs;
        // Smooth cubic ease-out fade over ~1.2s
        const alpha = Math.max(0, Math.pow(1 - progress, 1.55));

        if (p.kind === 'ring') {
          const ease = 1 - Math.pow(1 - progress, 3);
          const radius = p.size + (p.maxSize - p.size) * ease;
          ctx.save();
          ctx.globalAlpha = alpha * 0.85;
          ctx.strokeStyle = p.color;
          ctx.shadowColor = p.glow;
          ctx.shadowBlur = 12;
          ctx.lineWidth = Math.max(1, 3.2 * (1 - progress * 0.65));
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (p.kind === 'bubble') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.975;
          p.vy = p.vy * 0.975 - 18 * dt; // gentle buoyant upward float
          const popScale =
            progress < 0.14
              ? 0.5 + (progress / 0.14) * 0.62
              : 1.12 - progress * 0.14;
          const r = Math.max(2, p.size * popScale);

          ctx.save();
          ctx.globalAlpha = alpha * 0.9;
          ctx.shadowColor = p.glow;
          ctx.shadowBlur = 14;

          const grad = ctx.createRadialGradient(
            p.x - r * 0.32,
            p.y - r * 0.32,
            r * 0.08,
            p.x,
            p.y,
            r
          );
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
          grad.addColorStop(0.45, `${p.color}55`);
          grad.addColorStop(1, `${p.color}CC`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.lineWidth = 1.6;
          ctx.strokeStyle = p.color;
          ctx.stroke();

          // Glossy soap-bubble specular highlight
          ctx.shadowBlur = 0;
          ctx.globalAlpha = alpha * 0.95;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.beginPath();
          ctx.arc(
            p.x - r * 0.34,
            p.y - r * 0.34,
            Math.max(1.4, r * 0.22),
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.restore();
        } else {
          // Twinkling rotating star
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.96;
          p.vy = p.vy * 0.96 - 10 * dt;
          p.rotation += p.vr * dt;
          const twinkle =
            (progress < 0.16 ? progress / 0.16 : 1) *
            (0.88 + 0.12 * Math.sin(age * 0.025));
          const outerR = Math.max(2, p.size * twinkle);
          const innerR = outerR * (p.points === 4 ? 0.38 : 0.48);

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.shadowColor = p.glow;
          ctx.shadowBlur = 12;
          ctx.fillStyle = p.color;
          drawBubbleGuardStar(
            ctx,
            p.x,
            p.y,
            p.points,
            outerR,
            innerR,
            p.rotation
          );
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          drawBubbleGuardStar(
            ctx,
            p.x,
            p.y,
            p.points,
            outerR * 0.45,
            innerR * 0.45,
            p.rotation
          );
          ctx.fill();
          ctx.restore();
        }

        survivors.push(p);
      }

      particlesRef.current = survivors;
      ctx.restore();

      if (survivors.length > 0) {
        rafIdRef.current = window.requestAnimationFrame(step);
      } else {
        rafIdRef.current = null;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  }, []);

  const spawnAt = useCallback(
    (x: number, y: number, mode: 'tap' | 'drag') => {
      const now = performance.now();
      const list = particlesRef.current;
      const pick = () =>
        BUBBLE_GUARD_PALETTE[
          Math.floor(Math.random() * BUBBLE_GUARD_PALETTE.length)
        ];

      if (mode === 'tap') {
        const ringTheme = pick();
        list.push({
          kind: 'ring',
          x,
          y,
          vx: 0,
          vy: 0,
          size: 8,
          maxSize: 52 + Math.random() * 24,
          rotation: 0,
          vr: 0,
          color: ringTheme.color,
          glow: ringTheme.glow,
          bornAt: now,
          lifeMs: 1120,
          points: 0,
        });

        const bubbleCount = 5;
        for (let i = 0; i < bubbleCount; i += 1) {
          const angle = (Math.PI * 2 * i) / bubbleCount + (Math.random() - 0.5) * 0.6;
          const speed = 26 + Math.random() * 68;
          const theme = pick();
          list.push({
            kind: 'bubble',
            x: x + (Math.random() - 0.5) * 8,
            y: y + (Math.random() - 0.5) * 8,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 22,
            size: 10 + Math.random() * 14,
            maxSize: 0,
            rotation: 0,
            vr: 0,
            color: theme.color,
            glow: theme.glow,
            bornAt: now,
            lifeMs: 1050 + Math.random() * 220,
            points: 0,
          });
        }

        const starCount = 4;
        for (let i = 0; i < starCount; i += 1) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 38 + Math.random() * 82;
          const theme = pick();
          list.push({
            kind: 'star',
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 18,
            size: 7 + Math.random() * 7,
            maxSize: 0,
            rotation: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 5.2,
            color: theme.color,
            glow: theme.glow,
            bornAt: now,
            lifeMs: 980 + Math.random() * 240,
            points: i % 2 === 0 ? 5 : 4,
          });
        }
      } else {
        // Silky trail on finger drag
        const bTheme = pick();
        list.push({
          kind: 'bubble',
          x: x + (Math.random() - 0.5) * 10,
          y: y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 42,
          vy: -16 - Math.random() * 38,
          size: 7 + Math.random() * 12,
          maxSize: 0,
          rotation: 0,
          vr: 0,
          color: bTheme.color,
          glow: bTheme.glow,
          bornAt: now,
          lifeMs: 1020 + Math.random() * 220,
          points: 0,
        });

        if (Math.random() < 0.72) {
          const sTheme = pick();
          list.push({
            kind: 'star',
            x: x + (Math.random() - 0.5) * 14,
            y: y + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 56,
            vy: (Math.random() - 0.5) * 44 - 14,
            size: 5 + Math.random() * 6,
            maxSize: 0,
            rotation: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 6,
            color: sTheme.color,
            glow: sTheme.glow,
            bornAt: now,
            lifeMs: 950 + Math.random() * 250,
            points: Math.random() < 0.5 ? 4 : 5,
          });
        }

        if (Math.random() < 0.28) {
          const rTheme = pick();
          list.push({
            kind: 'ring',
            x,
            y,
            vx: 0,
            vy: 0,
            size: 5,
            maxSize: 34 + Math.random() * 14,
            rotation: 0,
            vr: 0,
            color: rTheme.color,
            glow: rTheme.glow,
            bornAt: now,
            lifeMs: 980,
            points: 0,
          });
        }
      }

      // Soft cap so rapid multi-finger dragging stays 60fps on budget Android devices
      if (list.length > 180) {
        list.splice(0, list.length - 180);
      }
      playGentleBubbleMarimbaSound(mode);
      startLoop();
    },
    [startLoop]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
    };
    syncSize();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(syncSize)
        : null;
    if (ro && canvas.parentElement) {
      ro.observe(canvas.parentElement);
    }
    window.addEventListener('resize', syncSize);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncSize);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const toLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore pointer capture error on older webviews
        }
        const pt = toLocalCoords(e);
        activePointersRef.current.set(e.pointerId, pt);
        spawnAt(pt.x, pt.y, 'tap');
      }}
      onPointerMove={(e) => {
        const prev = activePointersRef.current.get(e.pointerId);
        if (!prev) return;
        e.preventDefault();
        e.stopPropagation();
        const pt = toLocalCoords(e);
        const dx = pt.x - prev.x;
        const dy = pt.y - prev.y;
        if (dx * dx + dy * dy >= 18 * 18) {
          activePointersRef.current.set(e.pointerId, pt);
          spawnAt(pt.x, pt.y, 'drag');
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        activePointersRef.current.delete(e.pointerId);
      }}
      onPointerCancel={(e) => {
        activePointersRef.current.delete(e.pointerId);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="absolute inset-0 z-20 w-full h-full bg-transparent touch-none select-none cursor-pointer"
    />
  );
});

function syncNativeWatcherFromAuthSession(
  session:
    | {
        user?: { id?: string | null } | null;
        access_token?: string | null;
        refresh_token?: string | null;
        expires_at?: number | null;
      }
    | null
    | undefined
): void {
  if (!isNativeAndroidApk()) return;
  const uid = session?.user?.id || '';
  const accessToken = session?.access_token || '';
  if (!uid || !accessToken) {
    if (isExplicitSignOutActive()) {
      void syncNativeCallWatcherSession({ enabled: false });
    }
    return;
  }
  void syncNativeCallWatcherSession({
    enabled: true,
    supabaseUrl: SUPABASE_URL,
    supabaseAnonKey: SUPABASE_ANON_KEY,
    userId: uid,
    accessToken,
    refreshToken: session?.refresh_token || '',
    expiresAtMs: session?.expires_at ? session.expires_at * 1000 : 0,
  });
  if (session?.refresh_token) {
    void persistNativeAuthTokensToPrefs({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY,
      userId: uid,
      accessToken,
      refreshToken: session.refresh_token,
      expiresAtSec: session.expires_at ?? null,
    });
  }
}
const NAV_TAB_KEY = 'fdc_active_tab';
const NAV_CHAT_KEY = 'fdc_active_chat_peer_id';
const SNAPSHOT_KEY = 'fdc_app_snapshot_v1';
const LAST_UID_KEY = 'fdc_last_uid';
const CACHED_PROFILE_PREFIX = 'cached_profile_';
const CACHED_APP_STATE_PREFIX = 'cached_app_state_';
const MSG_REACTIONS_PREFIX = 'fdc_msg_reactions_';
const HIDDEN_MSGS_PREFIX = 'fdc_hidden_msgs_';
const CLEARED_CHATS_PREFIX = 'fdc_cleared_chats_';
const LOCAL_MOD_LOGS_PREFIX = 'fdc_local_mod_logs_';
const RECHECK_REQUESTED_BY_ME_PREFIX = 'fdc_recheck_req_by_me_';
const RECHECK_ASKED_OF_ME_PREFIX = 'fdc_recheck_asked_me_';
const RECHECK_UPLOADED_BY_ME_PREFIX = 'fdc_recheck_uploaded_me_';
const RECHECK_DISMISSED_PREFIX = 'fdc_recheck_dismissed_';

function readRecheckTrackMap(
  prefix: string,
  uid: string | null | undefined
): Record<string, string> {
  if (!uid || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${prefix}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function writeRecheckTrackEntry(
  prefix: string,
  uid: string | null | undefined,
  requestId: string,
  stamp: string
): Record<string, string> {
  const prev = readRecheckTrackMap(prefix, uid);
  const next = { ...prev, [requestId]: stamp };
  if (uid && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${prefix}${uid}`, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function removeRecheckTrackEntry(
  prefix: string,
  uid: string | null | undefined,
  requestId: string
): Record<string, string> {
  const prev = readRecheckTrackMap(prefix, uid);
  if (!(requestId in prev)) return prev;
  const next = { ...prev };
  delete next[requestId];
  if (uid && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${prefix}${uid}`, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function notifyVideoVerifyAlertRealtime(
  targetUserId: string,
  event: 'request_5s_video' | 'submitted_5s_video',
  payload: Record<string, unknown>
): void {
  if (!targetUserId) return;
  const alertChan = supabase.channel(`video-verify-alert:${targetUserId}`);
  void sendRealtimeBroadcastReliable(
    alertChan as unknown as Parameters<typeof sendRealtimeBroadcastReliable>[0],
    event,
    payload,
    { preferHttpAlso: true }
  )
    .then((ok) => {
      if (ok) {
        void supabase.removeChannel(alertChan);
        return;
      }
      alertChan.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void alertChan
            .send({
              type: 'broadcast',
              event,
              payload,
            })
            .finally(() => {
              void supabase.removeChannel(alertChan);
            });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          void supabase.removeChannel(alertChan);
        }
      });
    })
    .catch(() => {
      void supabase.removeChannel(alertChan);
    });
}

interface AcceptedChatEntry {
  request: ChatRequest;
  peer: FamilyProfile;
  lastMessage: ChatMessage | null;
  unreadCount: number;
}

interface AppSnapshot {
  uid: string;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  requests: ChatRequest[];
  messages: ChatMessage[];
  acceptedChats?: AcceptedChatEntry[];
  savedAt: number;
}

function getCachedProfileKey(uid: string): string {
  return `${CACHED_PROFILE_PREFIX}${uid}`;
}

function getCachedAppStateKey(uid: string): string {
  return `${CACHED_APP_STATE_PREFIX}${uid}`;
}

function buildAcceptedChatsList(
  user: FamilyProfile | null,
  reqs: ChatRequest[],
  msgs: ChatMessage[],
  query = '',
  hiddenIds?: Set<string>,
  clearedChatsMap?: Record<string, string>
): AcceptedChatEntry[] {
  if (!user) return [];
  const accepted = reqs.filter((r) => r.status === 'accepted');
  const peers: AcceptedChatEntry[] = [];

  for (const req of accepted) {
    const peer = req.sender_id === user.id ? req.receiver : req.sender;
    if (!peer) continue;
    if (peer.verification_status !== 'verified' || peer.is_blocked) continue;
    const clearedIso = clearedChatsMap?.[peer.id];
    const clearedAtMs = clearedIso ? new Date(clearedIso).getTime() : 0;
    const peerMsgs = msgs.filter(
      (m) =>
        (!hiddenIds || !hiddenIds.has(m.id)) &&
        (!clearedAtMs || new Date(m.created_at).getTime() > clearedAtMs) &&
        ((m.sender_id === user.id && m.receiver_id === peer.id) ||
          (m.sender_id === peer.id && m.receiver_id === user.id))
    );
    const lastMessage =
      peerMsgs.length > 0 ? peerMsgs[peerMsgs.length - 1] : null;
    const unreadCount = peerMsgs.filter(
      (m) =>
        m.sender_id === peer.id &&
        m.receiver_id === user.id &&
        resolveMessageStatus(m) !== 'read'
    ).length;
    peers.push({ request: req, peer, lastMessage, unreadCount });
  }

  const q = query.trim().toLowerCase();
  return peers
    .filter((item) => {
      if (!q) return true;
      return (
        item.peer.full_name.toLowerCase().includes(q) ||
        (item.peer.family_relation &&
          item.peer.family_relation.toLowerCase().includes(q)) ||
        (item.peer.custom_title &&
          item.peer.custom_title.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      const tA = a.lastMessage?.created_at || a.request.updated_at;
      const tB = b.lastMessage?.created_at || b.request.updated_at;
      return new Date(tB).getTime() - new Date(tA).getTime();
    });
}

function loadLockedCachedProfile(uid: string): FamilyProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getCachedProfileKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FamilyProfile;
    if (!parsed || parsed.id !== uid) return null;
    return normalizeProfile(parsed);
  } catch {
    return null;
  }
}

function lockVerifiedProfileInStorage(profile: FamilyProfile): void {
  if (typeof window === 'undefined') return;
  if (profile.verification_status !== 'verified') return;
  try {
    const normalizedJson = JSON.stringify(normalizeProfile(profile));
    window.localStorage.setItem(LAST_UID_KEY, profile.id);
    window.localStorage.setItem(
      getCachedProfileKey(profile.id),
      normalizedJson
    );
    void persistDurableBootstrapProfile(profile.id, normalizedJson);
  } catch {
    // ignore storage quota errors
  }
}

function loadCachedAppState(uid: string): AppSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawLocal = window.localStorage.getItem(getCachedAppStateKey(uid));
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal) as AppSnapshot;
      if (parsed && parsed.uid === uid && parsed.currentUser) {
        return parsed;
      }
    }
    const rawSession = window.sessionStorage.getItem(SNAPSHOT_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as AppSnapshot;
      if (parsed && parsed.uid === uid && parsed.currentUser) {
        return parsed;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedAppState(snapshot: AppSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    const cleanMessages = snapshot.messages
      .filter(
        (m) =>
          !m.id.startsWith('temp-') &&
          !m._isUploading &&
          !isExpired24hVideoMessage(m)
      )
      .slice(-250);
    const computedAccepted =
      snapshot.acceptedChats ??
      buildAcceptedChatsList(
        snapshot.currentUser,
        snapshot.requests,
        cleanMessages
      );
    const payload: AppSnapshot = {
      ...snapshot,
      messages: cleanMessages,
      acceptedChats: computedAccepted,
      savedAt: Date.now(),
    };
    const serialized = JSON.stringify(payload);
    window.localStorage.setItem(LAST_UID_KEY, snapshot.uid);
    window.localStorage.setItem(getCachedAppStateKey(snapshot.uid), serialized);
    window.sessionStorage.setItem(SNAPSHOT_KEY, serialized);
    void persistDurableBootstrapProfile(
      snapshot.uid,
      JSON.stringify(normalizeProfile(snapshot.currentUser))
    );
    if (snapshot.currentUser.verification_status === 'verified') {
      lockVerifiedProfileInStorage(snapshot.currentUser);
    }
  } catch {
    // ignore storage quota errors
  }
}

function getReactionsStorageKey(uid: string): string {
  return `${MSG_REACTIONS_PREFIX}${uid}`;
}

function getHiddenMsgsStorageKey(uid: string): string {
  return `${HIDDEN_MSGS_PREFIX}${uid}`;
}

function getLocalModLogsStorageKey(uid: string): string {
  return `${LOCAL_MOD_LOGS_PREFIX}${uid}`;
}

function readLocalModLogs(uid?: string | null): ModerationLog[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(getLocalModLogsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ModerationLog[]) : [];
  } catch {
    return [];
  }
}

function writeLocalModLogs(uid: string, logs: ModerationLog[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const onlyFallback = logs
      .filter((l) => l.id.startsWith('local-'))
      .slice(0, 50);
    if (onlyFallback.length === 0) {
      window.localStorage.removeItem(getLocalModLogsStorageKey(uid));
    } else {
      window.localStorage.setItem(
        getLocalModLogsStorageKey(uid),
        JSON.stringify(onlyFallback)
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

function mergeModerationLogs(
  primaryLogs: ModerationLog[],
  fallbackLogs: ModerationLog[]
): ModerationLog[] {
  const byId = new Map<string, ModerationLog>();
  for (const log of primaryLogs) {
    byId.set(log.id, log);
  }
  for (const log of fallbackLogs) {
    if (!byId.has(log.id)) {
      byId.set(log.id, log);
    }
  }
  return Array.from(byId.values())
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    .slice(0, 100);
}

function readLocalReactionsMap(
  uid?: string | null
): Record<string, Record<string, string[]>> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(getReactionsStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalReactionsMap(
  uid: string,
  map: Record<string, Record<string, string[]>>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(getReactionsStorageKey(uid), JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function readHiddenMessageIds(uid?: string | null): string[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(getHiddenMsgsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeHiddenMessageIds(uid: string, ids: string[]): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      getHiddenMsgsStorageKey(uid),
      JSON.stringify(ids.slice(-500))
    );
  } catch {
    // ignore storage quota errors
  }
}

function getClearedChatsStorageKey(uid: string): string {
  return `${CLEARED_CHATS_PREFIX}${uid}`;
}

function sanitizeClearedChatsRecord(
  input: unknown
): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [peerId, iso] of Object.entries(
    input as Record<string, unknown>
  )) {
    if (
      typeof peerId === 'string' &&
      peerId.trim() &&
      typeof iso === 'string' &&
      Number.isFinite(new Date(iso).getTime())
    ) {
      clean[peerId] = iso;
    }
  }
  return clean;
}

function mergeClearedChatsMaps(
  a: Record<string, string>,
  b: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...a };
  for (const [peerId, iso] of Object.entries(b)) {
    const existingMs = merged[peerId] ? new Date(merged[peerId]).getTime() : 0;
    const nextMs = new Date(iso).getTime();
    if (Number.isFinite(nextMs) && nextMs > existingMs) {
      merged[peerId] = iso;
    }
  }
  return merged;
}

function readClearedChatsMap(uid?: string | null): Record<string, string> {
  if (typeof window === 'undefined' || !uid) return {};
  try {
    const raw = window.localStorage.getItem(getClearedChatsStorageKey(uid));
    if (!raw) return {};
    return sanitizeClearedChatsRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeClearedChatsMap(
  uid: string,
  map: Record<string, string>
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      getClearedChatsStorageKey(uid),
      JSON.stringify(map)
    );
  } catch {
    // ignore storage quota errors
  }
}

function clearUserLocalCaches(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const targetUid = uid || window.localStorage.getItem(LAST_UID_KEY);
    if (targetUid) {
      window.localStorage.removeItem(getCachedProfileKey(targetUid));
      window.localStorage.removeItem(getCachedAppStateKey(targetUid));
      window.localStorage.removeItem(getReactionsStorageKey(targetUid));
      window.localStorage.removeItem(getHiddenMsgsStorageKey(targetUid));
      window.localStorage.removeItem(getClearedChatsStorageKey(targetUid));
      window.localStorage.removeItem(getLocalModLogsStorageKey(targetUid));
    }
    window.localStorage.removeItem(LAST_UID_KEY);
    window.sessionStorage.removeItem(NAV_UID_KEY);
    window.sessionStorage.removeItem(NAV_TAB_KEY);
    window.sessionStorage.removeItem(NAV_CHAT_KEY);
    window.sessionStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}

function readInitialNavState(): { tab: HomeTab; peerId: string | null } {
  if (typeof window === 'undefined') {
    return { tab: 'chats', peerId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const urlChat = params.get('chat');
    const urlTab = params.get('tab');
    if (urlTab === 'requests') {
      return { tab: 'requests', peerId: null };
    }
    if (urlChat) {
      return { tab: 'chats', peerId: urlChat };
    }

    const savedTab = window.sessionStorage.getItem(NAV_TAB_KEY);
    const savedPeer = window.sessionStorage.getItem(NAV_CHAT_KEY);
    return {
      tab: savedTab === 'requests' ? 'requests' : 'chats',
      peerId: savedPeer || null,
    };
  } catch {
    return { tab: 'chats', peerId: null };
  }
}

function readInitialBootstrapState(): {
  uid: string | null;
  currentUser: FamilyProfile | null;
  profiles: FamilyProfile[];
  requests: ChatRequest[];
  messages: ChatMessage[];
  acceptedChats: AcceptedChatEntry[];
} {
  if (typeof window === 'undefined') {
    return {
      uid: null,
      currentUser: null,
      profiles: [],
      requests: [],
      messages: [],
      acceptedChats: [],
    };
  }
  try {
    const lastUid =
      window.localStorage.getItem(LAST_UID_KEY) ||
      window.sessionStorage.getItem(NAV_UID_KEY);
    if (!lastUid) {
      return {
        uid: null,
        currentUser: null,
        profiles: [],
        requests: [],
        messages: [],
        acceptedChats: [],
      };
    }

    const cachedState = loadCachedAppState(lastUid);
    const lockedProfile = loadLockedCachedProfile(lastUid);
    let user = cachedState?.currentUser
      ? normalizeProfile(cachedState.currentUser)
      : lockedProfile;

    if (user && lockedProfile?.verification_status === 'verified') {
      user = normalizeProfile({
        ...user,
        verification_status: 'verified',
      });
    }

    if (!user) {
      return {
        uid: null,
        currentUser: null,
        profiles: [],
        requests: [],
        messages: [],
        acceptedChats: [],
      };
    }

    const profiles = Array.isArray(cachedState?.profiles)
      ? cachedState!.profiles.map((p) => normalizeProfile(p))
      : [user];
    const requests = Array.isArray(cachedState?.requests)
      ? cachedState!.requests
      : [];
    const messages = Array.isArray(cachedState?.messages)
      ? cachedState!.messages.filter((m) => !isExpired24hVideoMessage(m))
      : [];
    const acceptedChats = Array.isArray(cachedState?.acceptedChats)
      ? cachedState!.acceptedChats
      : buildAcceptedChatsList(user, requests, messages);

    return {
      uid: lastUid,
      currentUser: user,
      profiles,
      requests,
      messages,
      acceptedChats,
    };
  } catch {
    return {
      uid: null,
      currentUser: null,
      profiles: [],
      requests: [],
      messages: [],
      acceptedChats: [],
    };
  }
}

function clearSessionNavigationAndSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(NAV_UID_KEY);
    window.sessionStorage.removeItem(NAV_TAB_KEY);
    window.sessionStorage.removeItem(NAV_CHAT_KEY);
    window.sessionStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}

function mergeMessagesPreservingOptimistic(
  prev: ChatMessage[],
  fetched: ChatMessage[],
  preservePrevOnError: boolean
): ChatMessage[] {
  if (preservePrevOnError) {
    return prev.length > 0 ? prev : fetched;
  }
  const inFlightOptimistic = prev.filter((m) => {
    if (!m.id.startsWith('temp-')) return false;
    if (m._isUploading) return true;
    const optTime = new Date(m.created_at).getTime();
    const alreadyPersisted = fetched.some(
      (f) =>
        f.sender_id === m.sender_id &&
        f.receiver_id === m.receiver_id &&
        (f.content || '') === (m.content || '') &&
        Math.abs(new Date(f.created_at).getTime() - optTime) < 30_000
    );
    return !alreadyPersisted;
  });

  if (inFlightOptimistic.length === 0) return fetched;
  return [...fetched, ...inFlightOptimistic];
}

function mergeLiveAndRestoredMessages(
  liveMessages: ChatMessage[],
  restoredMessages: ChatMessage[]
): ChatMessage[] {
  const nowMs = Date.now();
  if (!restoredMessages || restoredMessages.length === 0) {
    return liveMessages;
  }
  const byId = new Map<string, ChatMessage>();
  for (const r of restoredMessages) {
    if (r?.id && !r.id.startsWith('temp-') && !isExpired24hVideoMessage(r, nowMs)) {
      byId.set(r.id, r);
    }
  }
  // Live Supabase rows always take precedence over locally restored snapshots
  for (const m of liveMessages) {
    if (m?.id) {
      byId.set(m.id, m);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export default function App() {
  const initialNav = useMemo(() => readInitialNavState(), []);
  const initialBootstrap = useMemo(() => readInitialBootstrapState(), []);
  const initialGateSetup = useMemo(() => {
    const cachedHashes = readCachedSuperAdminDualSecretHashes(
      initialBootstrap.uid
    );
    const hasDualSecrets = Boolean(
      cachedHashes.secret1Hash && cachedHashes.secret2Hash
    );
    const isAdmin = isSuperAdminMenuAuthorized(initialBootstrap.currentUser);
    if (!isAdmin || !hasDualSecrets || !initialBootstrap.uid) {
      return {
        hashes: cachedHashes,
        locked: false,
        expiresAt: null as number | null,
      };
    }
    const unlock = readValidSuperAdminGateUnlock(
      initialBootstrap.uid,
      getOrCreateBrowserDeviceId()
    );
    return {
      hashes: cachedHashes,
      locked: !unlock.valid,
      expiresAt: unlock.valid ? unlock.expiresAt : null,
    };
  }, [initialBootstrap]);

  const [initializing, setInitializing] = useState(
    () => !initialBootstrap.currentUser
  );
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [rlsError, setRlsError] = useState<string | null>(null);

  const [sessionUserId, setSessionUserId] = useState<string | null>(
    initialBootstrap.uid
  );
  const [currentUser, setCurrentUser] = useState<FamilyProfile | null>(
    initialBootstrap.currentUser
  );
  const [profiles, setProfiles] = useState<FamilyProfile[]>(() =>
    initialGateSetup.locked ? [] : initialBootstrap.profiles
  );
  const [requests, setRequests] = useState<ChatRequest[]>(() =>
    initialGateSetup.locked ? [] : initialBootstrap.requests
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    initialGateSetup.locked ? [] : initialBootstrap.messages
  );
  const [cachedAcceptedChats, setCachedAcceptedChats] = useState<
    AcceptedChatEntry[]
  >(() =>
    initialGateSetup.locked ? [] : initialBootstrap.acceptedChats
  );
  const [moderationLogs, setModerationLogs] = useState<ModerationLog[]>([]);
  const [verificationVideos, setVerificationVideos] = useState<
    VerificationVideoRecord[]
  >([]);
  const [userDevices, setUserDevices] = useState<UserDeviceRecord[]>([]);
  const [devicesTableMissing, setDevicesTableMissing] = useState<boolean>(false);
  const [activityAuditLogs, setActivityAuditLogs] = useState<ActivityAuditLog[]>(
    []
  );
  const [activityTableMissing, setActivityTableMissing] =
    useState<boolean>(false);
  const [liveActiveCalls, setLiveActiveCalls] = useState<LiveActiveCallEntry[]>(
    []
  );
  const [liveChatActivities, setLiveChatActivities] = useState<
    LiveInteractionPresenceEntry[]
  >([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlertRecord[]>([]);
  const [sosTableMissing, setSosTableMissing] = useState<boolean>(false);
  const [queuedSosJobs, setQueuedSosJobs] = useState<QueuedSosAlertJob[]>(() =>
    readSosRetryQueue(initialBootstrap.uid)
  );
  const [safeCheckIns, setSafeCheckIns] = useState<SafeCheckInRecord[]>([]);
  const [safeCheckInTableMissing, setSafeCheckInTableMissing] =
    useState<boolean>(false);
  const [safeCheckInModalOpen, setSafeCheckInModalOpen] =
    useState<boolean>(false);
  const [safeCheckInAutoOpenCamera, setSafeCheckInAutoOpenCamera] =
    useState<boolean>(false);
  const [safeCheckInPreselectedGuardianId, setSafeCheckInPreselectedGuardianId] =
    useState<string | null>(null);
  const [safeCheckInInitialTab, setSafeCheckInInitialTab] = useState<
    'mine' | 'family' | null
  >(null);
  const [safeCheckInInitialMineMode, setSafeCheckInInitialMineMode] = useState<
    'checkin' | 'journey' | null
  >(null);
  const [safeCheckInPreselectedDest, setSafeCheckInPreselectedDest] = useState<{
    lat: number;
    lng: number;
    label?: string | null;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<HomeTab>(initialNav.tab);
  const [activeChatPeerId, setActiveChatPeerId] = useState<string | null>(
    initialNav.peerId
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [wallpaperId, setWallpaperId] = useState<ChatWallpaperId>(() =>
    getSavedWallpaper(initialBootstrap.uid || initialBootstrap.currentUser?.id)
  );
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [quranModalOpen, setQuranModalOpen] = useState(false);
  const [hadithModalOpen, setHadithModalOpen] = useState(false);
  const [qasasModalOpen, setQasasModalOpen] = useState(false);
  const [appGuideModalOpen, setAppGuideModalOpen] = useState(false);
  const [kidsCanvasModalOpen, setKidsCanvasModalOpen] = useState(false);
  const [kidsDressUpModalOpen, setKidsDressUpModalOpen] = useState(false);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsTab>('general');
  const [settingsFocusSection, setSettingsFocusSection] = useState<
    'ringtone' | null
  >(null);
  const [sosConfirmModalOpen, setSosConfirmModalOpen] = useState(false);
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [pendingResolveSosAlertId, setPendingResolveSosAlertId] = useState<
    string | null
  >(null);
  const [acknowledgingSosBannerId, setAcknowledgingSosBannerId] = useState<
    string | null
  >(null);
  const [bannerAckNote, setBannerAckNote] = useState('');
  const [isSosSirenRinging, setIsSosSirenRinging] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyEditMode, setSafetyEditMode] = useState(false);
  const [cycleTrackerModalOpen, setCycleTrackerModalOpen] = useState(false);
  const [updatingDiscoverability, setUpdatingDiscoverability] = useState(false);
  const [discoverabilityColumnMissing, setDiscoverabilityColumnMissing] =
    useState(false);
  const [securityAuditModalOpen, setSecurityAuditModalOpen] = useState(false);
  const [pushDiagnosticsOpen, setPushDiagnosticsOpen] = useState(false);
  const [allowMemberPushDiagnostics, setAllowMemberPushDiagnostics] =
    useState<boolean>(() => readCachedMemberPushDiagnosticsAllowed());
  const [autoReplyConfig, setAutoReplyConfig] = useState<AutoReplyConfig>(() =>
    readLocalAutoReplyConfig(initialBootstrap.uid)
  );
  const [requireAdminApproval, setRequireAdminApproval] = useState<boolean>(
    () => readCachedRequireAdminApproval()
  );
  const [appSettingsTableMissing, setAppSettingsTableMissing] =
    useState<boolean>(false);
  const [helperAdminIds, setHelperAdminIds] = useState<string[]>(() =>
    readCachedHelperAdminIds()
  );
  const [superAdminModalOpen, setSuperAdminModalOpen] = useState(false);
  const [securityVaultOpen, setSecurityVaultOpen] = useState(false);
  const [superAdminSecretHashes, setSuperAdminSecretHashes] =
    useState<SuperAdminDualSecretHashes>(() => initialGateSetup.hashes);
  const [superAdminGateLocked, setSuperAdminGateLocked] = useState<boolean>(
    () => initialGateSetup.locked
  );
  const [superAdminGateExpiresAt, setSuperAdminGateExpiresAt] = useState<
    number | null
  >(() => initialGateSetup.expiresAt);
  const [currentSuperAdminDeviceUntrusted, setCurrentSuperAdminDeviceUntrusted] =
    useState(false);
  const [securityIntrusionLogs, setSecurityIntrusionLogs] = useState<
    SecurityIntrusionLogRecord[]
  >([]);
  const [securityBlockedTargets, setSecurityBlockedTargets] = useState<
    SecurityBlockedTargetRecord[]
  >([]);
  const [securityVaultTableMissing, setSecurityVaultTableMissing] =
    useState<boolean>(false);
  const [emergencyKillSwitchActive, setEmergencyKillSwitchActive] =
    useState<boolean>(() => readCachedEmergencyKillSwitch());
  const [newRequestModalOpen, setNewRequestModalOpen] = useState(false);
  const [chatFreezeEnabled, setChatFreezeEnabled] = useState<boolean>(() =>
    readChatFreezeEnabledSync(initialBootstrap.uid)
  );
  const chatFreezeEnabledRef = useRef<boolean>(chatFreezeEnabled);
  chatFreezeEnabledRef.current = chatFreezeEnabled;
  const [aiAssistantModalOpen, setAiAssistantModalOpen] = useState(false);
  const [videoModalTarget, setVideoModalTarget] = useState<VideoTarget | null>(
    null
  );
  const [requestedVideoMemberIds, setRequestedVideoMemberIds] = useState<
    Record<string, boolean>
  >({});
  const [recheckRequestedByMeMap, setRecheckRequestedByMeMap] = useState<
    Record<string, string>
  >(() =>
    readRecheckTrackMap(RECHECK_REQUESTED_BY_ME_PREFIX, initialBootstrap.uid)
  );
  const [recheckAskedOfMeMap, setRecheckAskedOfMeMap] = useState<
    Record<string, string>
  >(() =>
    readRecheckTrackMap(RECHECK_ASKED_OF_ME_PREFIX, initialBootstrap.uid)
  );
  const [recheckUploadedByMeMap, setRecheckUploadedByMeMap] = useState<
    Record<string, string>
  >(() =>
    readRecheckTrackMap(RECHECK_UPLOADED_BY_ME_PREFIX, initialBootstrap.uid)
  );
  const [recheckDismissedMap, setRecheckDismissedMap] = useState<
    Record<string, string>
  >(() => readRecheckTrackMap(RECHECK_DISMISSED_PREFIX, initialBootstrap.uid));
  const [deviceSecurityLockState, setDeviceSecurityLockState] = useState<{
    locked: boolean;
    currentDevice: UserDeviceRecord | null;
    previousDevice: UserDeviceRecord | null;
    videoSubmitted: boolean;
  }>({
    locked: false,
    currentDevice: null,
    previousDevice: null,
    videoSubmitted: false,
  });
  const multiDeviceAlertLoggedRef = useRef<Set<string>>(new Set());
  const superAdminNewDeviceLoggedRef = useRef<Set<string>>(new Set());
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resendingConfirmEmail, setResendingConfirmEmail] = useState(false);
  const [strikeAlertMessage, setStrikeAlertMessage] = useState<string | null>(
    null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [blockedAppealDraft, setBlockedAppealDraft] = useState('');
  const [sendingBlockedAppeal, setSendingBlockedAppeal] = useState(false);
  const [blockedAppealNotice, setBlockedAppealNotice] = useState<string | null>(
    null
  );
  const [blockedAppealError, setBlockedAppealError] = useState<string | null>(
    null
  );
  const [lastSubmittedAppeal, setLastSubmittedAppeal] = useState<{
    text: string;
    sentAt: string;
  } | null>(null);
  const lastAppealSentAtRef = useRef<number>(0);
  const cooldownAutoLiftKeyRef = useRef<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>(() =>
    readHiddenMessageIds(initialBootstrap.uid)
  );
  const [clearedChatsMap, setClearedChatsMap] = useState<
    Record<string, string>
  >(() => readClearedChatsMap(initialBootstrap.uid));
  const [localReactionsMap, setLocalReactionsMap] = useState<
    Record<string, Record<string, string[]>>
  >(() => readLocalReactionsMap(initialBootstrap.uid));
  const [restoredMessages, setRestoredMessages] = useState<ChatMessage[]>([]);
  const [autoCacheMediaEnabled, setAutoCacheMediaEnabledState] =
    useState<boolean>(() => isAutoCacheMediaEnabled(initialBootstrap.uid));
  const [autoDownloadNetworkMode, setAutoDownloadNetworkModeState] =
    useState<AutoDownloadNetworkMode>(() =>
      getAutoDownloadNetworkMode(initialBootstrap.uid)
    );
  const [mediaNetworkResumeTick, setMediaNetworkResumeTick] = useState(0);
  const autoCachedAttemptedRef = useRef<Set<string>>(new Set());
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  } | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(
        (typeof window.matchMedia === 'function' &&
          window.matchMedia('(display-mode: standalone)')?.matches) ||
          (window.navigator as unknown as { standalone?: boolean })?.standalone ===
            true
      );
    } catch {
      return false;
    }
  });

  // Realtime Presence, Last Seen, Typing & Lock-Screen Push Notification states
  const [onlineUserIds, setOnlineUserIds] = useState<Record<string, boolean>>(
    {}
  );
  const [onlineDeviceIds, setOnlineDeviceIds] = useState<
    Record<string, boolean>
  >({});
  const [peerLastSeenMap, setPeerLastSeenMap] = useState<
    Record<string, string>
  >({});
  const [dbPeerLastSeenMap, setDbPeerLastSeenMap] = useState<
    Record<string, string>
  >({});
  const [presenceHeartbeatTick, setPresenceHeartbeatTick] = useState<number>(
    () => Date.now()
  );
  const [typingByRoom, setTypingByRoom] = useState<Record<string, boolean>>({});
  const [pushStatus, setPushStatus] = useState<PushPermissionState>(() =>
    getPushPermissionState()
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushBannerDismissed, setPushBannerDismissed] = useState<boolean>(
    () => {
      try {
        return (
          window.localStorage.getItem('fdc_push_banner_dismissed') === 'true'
        );
      } catch {
        return false;
      }
    }
  );
  const [missingAvatarBannerDismissed, setMissingAvatarBannerDismissed] =
    useState<boolean>(false);

  const [activeCallSession, setActiveCallSession] =
    useState<ActiveCallSession | null>(null);
  const [waitingCall, setWaitingCall] = useState<WaitingCallSession | null>(
    null
  );
  const [autoAcceptCallId, setAutoAcceptCallId] = useState<string | null>(null);
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] = useState<boolean>(
    () => {
      if (typeof window === 'undefined') return false;
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      return hash.includes('type=recovery') || search.includes('type=recovery');
    }
  );
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [updatingRecoveryPassword, setUpdatingRecoveryPassword] =
    useState(false);

  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const appSettingsChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );
  const activeCallSessionRef = useRef<ActiveCallSession | null>(null);
  const waitingCallRef = useRef<WaitingCallSession | null>(null);
  const waitingSwitchTimerRef = useRef<number | null>(null);
  const waitingPromoteDelayTimerRef = useRef<number | null>(null);
  const activeCallLocalStreamRef = useRef<MediaStream | null>(null);
  const autoReplyConfigRef = useRef<AutoReplyConfig>(autoReplyConfig);
  const onlineUserIdsRef = useRef<Record<string, boolean>>({});
  const pendingAutoReplyTimersRef = useRef<
    Record<string, { timerId: number; triggerMsgMs: number }>
  >({});
  const autoReplySendingPeersRef = useRef<Set<string>>(new Set());
  const autoReplyFallbackCallAtRef = useRef<Record<string, number>>({});
  const sendAutoReplyToPeerRef = useRef<
    (peerId: string, context?: AutoReplyTriggerContext) => Promise<void>
  >(async () => undefined);
  const scheduleDelayedAutoReplyRef = useRef<
    (peerId: string, incomingCreatedAt: string) => void
  >(() => undefined);
  const clearPendingAutoReplyTimerRef = useRef<(peerId: string) => void>(
    () => undefined
  );
  const liveChatActivityRef = useRef<{
    peerId: string;
    kind: 'typing' | 'recording_voice';
    updatedAt: string;
  } | null>(null);
  const lastSeenMissingColRef = useRef(false);
  const lastSeenColumnRef = useRef<'last_seen_at' | 'last_seen'>('last_seen_at');
  const lastSeenWriteAtRef = useRef<number>(0);
  const presenceLeftAtRef = useRef<Record<string, number>>({});
  const presencePayloadBuilderRef = useRef<
    (() => Record<string, unknown>) | null
  >(null);
  const callsTableMissingRef = useRef(false);
  const callsTableWriteUnsupportedRef = useRef(false);
  const polledCallIdsRef = useRef<Set<string>>(new Set());
  const dismissedCallIdsRef = useRef<Set<string>>(new Set());
  const nativeFastPollRef = useRef<(() => Promise<void>) | null>(null);
  const [callInboxRetryKey, setCallInboxRetryKey] = useState(0);
  const everVerifiedUidsRef = useRef<Set<string>>(
    new Set(
      initialBootstrap.currentUser?.verification_status === 'verified'
        ? [initialBootstrap.currentUser.id]
        : []
    )
  );
  const pendingNavTargetRef = useRef<{
    chatPeerId?: string | null;
    tab?: HomeTab | null;
  } | null>(null);
  const pendingCallActionRef = useRef<{
    callId: string;
    senderId: string | null;
    callType: CallKind;
    action: 'ring' | 'accept' | 'reject';
    callerName?: string | null;
    callerAvatar?: string | null;
  } | null>(null);

  const currentUserRef = useRef<FamilyProfile | null>(currentUser);
  const profilesRef = useRef<FamilyProfile[]>(profiles);
  const requestsRef = useRef<ChatRequest[]>(requests);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const sosAlertsRef = useRef<SosAlertRecord[]>(sosAlerts);
  const safeCheckInsRef = useRef<SafeCheckInRecord[]>(safeCheckIns);
  const safeCheckChimeFiredRef = useRef<Set<string>>(new Set());
  const safeCheckChimeRecentAtRef = useRef<Map<string, number>>(new Map());
  const pendingSafeCheckInDeepLinkRef =
    useRef<NativeSafeCheckInDeepLinkPayload | null>(null);
  const openSafeCheckInDeepLinkRef = useRef<
    (rawUrlOrTab?: string | null) => void
  >(() => undefined);
  const journeyOverdueAttemptRef = useRef<Map<string, number>>(new Map());
  const stopSosSirenRef = useRef<(() => void) | null>(null);
  const sosReringTimersRef = useRef<Map<string, number[]>>(new Map());
  const sosSirenFiredStagesRef = useRef<Set<string>>(new Set());
  const sosEscalationPushFiredRef = useRef<Set<string>>(new Set());
  const emergencyKillSwitchRef = useRef<boolean>(emergencyKillSwitchActive);
  const pendingResolvePromiseRef = useRef<((confirmed: boolean) => void) | null>(
    null
  );
  const cachedAcceptedChatsRef = useRef<AcceptedChatEntry[]>(cachedAcceptedChats);
  const moderationLogsRef = useRef<ModerationLog[]>(moderationLogs);
  const helperAdminIdsRef = useRef<string[]>(helperAdminIds);
  const activeChatPeerIdRef = useRef<string | null>(activeChatPeerId);
  const clearedChatsMapRef = useRef<Record<string, string>>(clearedChatsMap);
  const localReactionsRef = useRef<Record<string, Record<string, string[]>>>(
    localReactionsMap
  );
  const loadInFlightRef = useRef<Promise<{
    profile: FamilyProfile | null;
    schemaMissing: boolean;
    rlsBlocked: boolean;
  }> | null>(null);
  const loadQueuedRef = useRef(false);
  const autoScannedPhotoIdsRef = useRef<Set<string>>(new Set());
  const failedPhotoRetryAtRef = useRef<Map<string, number>>(new Map());
  const purgedMessageIdsRef = useRef<Set<string>>(new Set());
  const startupScanRunningRef = useRef(false);
  const photoScanRetryTimerRef = useRef<number | null>(null);
  const [photoScanRetryTick, setPhotoScanRetryTick] = useState(0);
  const [, setSafeVerifiedPhotoIds] = useState<Record<string, true>>({});
  const [, setPhotoScanStatusByMsgId] = useState<
    Record<string, 'scanning' | 'safe' | 'failed'>
  >({});
  const isNewSignInRef = useRef<boolean>(false);
  const bootedOfflineFallbackRef = useRef<boolean>(false);
  const lastDeviceSyncAtRef = useRef<{ uid: string; at: number } | null>(null);
  const deviceSyncInFlightRef = useRef<boolean>(false);
  const resumeRecoveryPromiseRef = useRef<Promise<unknown> | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    null
  );
  const deadSessionRedirectInFlightRef = useRef<Promise<void> | null>(null);
  const handleDeadSessionRedirectRef = useRef<
    (reasonMessage?: string) => Promise<void>
  >(async () => undefined);

  const currentUserIdForPhotoCache = currentUser?.id ?? null;
  useEffect(() => {
    if (!currentUserIdForPhotoCache) {
      setSafeVerifiedPhotoIds({});
      setPhotoScanStatusByMsgId({});
      return;
    }
    const cached = readCheckedPhotoIds(currentUserIdForPhotoCache);
    const hydrated: Record<string, true> = {};
    cached.forEach((id) => {
      hydrated[id] = true;
    });
    setSafeVerifiedPhotoIds(hydrated);
  }, [currentUserIdForPhotoCache]);

  const markPhotoVerifiedSafe = useCallback(
    (uid: string, messageId: string, broadcastToPeer = true) => {
      if (!uid || !messageId) return;
      markPhotoIdChecked(uid, messageId);
      setSafeVerifiedPhotoIds((prev) =>
        prev[messageId] ? prev : { ...prev, [messageId]: true }
      );
      setPhotoScanStatusByMsgId((prev) =>
        prev[messageId] === 'safe' ? prev : { ...prev, [messageId]: 'safe' }
      );
      if (broadcastToPeer) {
        const ch = typingChannelRef.current;
        if (ch) {
          void ch
            .send({
              type: 'broadcast',
              event: 'message_moderation_safe',
              payload: { messageId },
            })
            .catch(() => undefined);
        }
      }
    },
    []
  );

  const schedulePhotoScanRetry = useCallback((delayMs = 15500) => {
    if (typeof window === 'undefined') return;
    if (photoScanRetryTimerRef.current !== null) return;
    photoScanRetryTimerRef.current = window.setTimeout(() => {
      photoScanRetryTimerRef.current = null;
      setPhotoScanRetryTick((t) => t + 1);
    }, delayMs);
  }, []);

  useEffect(() => {
    return () => {
      if (photoScanRetryTimerRef.current !== null) {
        window.clearTimeout(photoScanRetryTimerRef.current);
        photoScanRetryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  useEffect(() => {
    emergencyKillSwitchRef.current = emergencyKillSwitchActive;
  }, [emergencyKillSwitchActive]);
  useEffect(() => {
    helperAdminIdsRef.current = helperAdminIds;
  }, [helperAdminIds]);
  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    sosAlertsRef.current = sosAlerts;
  }, [sosAlerts]);
  useEffect(() => {
    safeCheckInsRef.current = safeCheckIns;
  }, [safeCheckIns]);
  useEffect(() => {
    moderationLogsRef.current = moderationLogs;
  }, [moderationLogs]);
  useEffect(() => {
    activeChatPeerIdRef.current = activeChatPeerId;
  }, [activeChatPeerId]);
  useEffect(() => {
    clearedChatsMapRef.current = clearedChatsMap;
  }, [clearedChatsMap]);
  useEffect(() => {
    localReactionsRef.current = localReactionsMap;
  }, [localReactionsMap]);
  useEffect(() => {
    autoReplyConfigRef.current = autoReplyConfig;
  }, [autoReplyConfig]);
  useEffect(() => {
    onlineUserIdsRef.current = onlineUserIds;
  }, [onlineUserIds]);
  useEffect(() => {
    activeCallSessionRef.current = activeCallSession;
    if (activeCallSession && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('fdc:dismiss-splash'));
    }
  }, [activeCallSession]);
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as Window & { __FDC_UI_PAINTED__?: boolean }).__FDC_UI_PAINTED__ =
        true;
    }
  }, []);
  useEffect(() => {
    if (!initializing && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('fdc:app-ready'));
      void hideNativeSplashScreen();
      return;
    }
    if (typeof window === 'undefined') return;
    const failsafeTimer = window.setTimeout(() => {
      setInitializing(false);
      window.dispatchEvent(new Event('fdc:app-ready'));
      window.dispatchEvent(new Event('fdc:dismiss-splash'));
      void hideNativeSplashScreen();
    }, 4500);
    return () => window.clearTimeout(failsafeTimer);
  }, [initializing]);
  useEffect(() => {
    waitingCallRef.current = waitingCall;
  }, [waitingCall]);
  useEffect(() => {
    return () => {
      if (waitingSwitchTimerRef.current !== null) {
        window.clearTimeout(waitingSwitchTimerRef.current);
        waitingSwitchTimerRef.current = null;
      }
      if (waitingPromoteDelayTimerRef.current !== null) {
        window.clearTimeout(waitingPromoteDelayTimerRef.current);
        waitingPromoteDelayTimerRef.current = null;
      }
    };
  }, []);

  const isReceiptColumnMissingError = (err: {
    code?: string;
    message?: string;
  } | null | undefined) => {
    if (!err) return false;
    return (
      err.code === '42703' ||
      err.code === 'PGRST204' ||
      Boolean(
        err.message &&
          (err.message.includes('status') || err.message.includes('delivered_at'))
      )
    );
  };

  const markMessagesDelivered = useCallback(async (messageIds: string[]) => {
    const realIds = messageIds.filter((id) => !id.startsWith('temp-'));
    if (realIds.length === 0) return;

    const nowIso = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) =>
        realIds.includes(m.id) && resolveMessageStatus(m) === 'sent'
          ? { ...m, status: 'delivered', delivered_at: m.delivered_at ?? nowIso }
          : m
      )
    );

    const { error } = await supabase
      .from('messages')
      .update({
        status: 'delivered',
        delivered_at: nowIso,
      })
      .in('id', realIds)
      .is('read_at', null);

    if (error && !isReceiptColumnMissingError(error)) {
      // Non-fatal: UI keeps local delivered state
    }
  }, []);

  const markMessagesReadByIds = useCallback(async (messageIds: string[]) => {
    const realIds = messageIds.filter((id) => !id.startsWith('temp-'));
    if (realIds.length === 0) return;

    const nowIso = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) =>
        realIds.includes(m.id) && resolveMessageStatus(m) !== 'read'
          ? {
              ...m,
              status: 'read',
              delivered_at: m.delivered_at ?? nowIso,
              read_at: m.read_at ?? nowIso,
            }
          : m
      )
    );

    const { error } = await supabase
      .from('messages')
      .update({
        status: 'read',
        read_at: nowIso,
      })
      .in('id', realIds)
      .is('read_at', null);

    if (error && isReceiptColumnMissingError(error)) {
      await supabase
        .from('messages')
        .update({ read_at: nowIso })
        .in('id', realIds)
        .is('read_at', null)
        .then(() => undefined, () => undefined);
    }
  }, []);

  useEffect(() => {
    cachedAcceptedChatsRef.current = cachedAcceptedChats;
  }, [cachedAcceptedChats]);

  const isUserVerifiedLocked = useCallback((uid?: string | null): boolean => {
    if (!uid) return false;
    if (everVerifiedUidsRef.current.has(uid)) return true;
    const locked = loadLockedCachedProfile(uid);
    if (locked?.verification_status === 'verified') {
      everVerifiedUidsRef.current.add(uid);
      return true;
    }
    return false;
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string, durationMs = 5500) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, durationMs);
  }, []);

  const fetchUserDevices = useCallback(async () => {
    if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
      setUserDevices([]);
      return;
    }
    const { data, error } = await supabase
      .from('user_devices')
      .select('*')
      .order('last_active_at', { ascending: false })
      .limit(400);

    if (error) {
      if (
        isSchemaMissingError(error) ||
        error.code === '42P01' ||
        Boolean(error.message?.includes('user_devices'))
      ) {
        setDevicesTableMissing(true);
        setUserDevices([]);
      }
      return;
    }

    setDevicesTableMissing(false);
    setUserDevices((data as UserDeviceRecord[]) || []);
  }, []);

  const fetchActivityAuditLogs = useCallback(async () => {
    if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
      setActivityAuditLogs([]);
      return;
    }
    const { data, error } = await supabase
      .from('activity_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(250);

    if (error) {
      if (
        isSchemaMissingError(error) ||
        error.code === '42P01' ||
        Boolean(error.message?.includes('activity_audit_logs'))
      ) {
        setActivityTableMissing(true);
        setActivityAuditLogs([]);
      }
      return;
    }

    setActivityTableMissing(false);
    setActivityAuditLogs((data as ActivityAuditLog[]) || []);
  }, []);

  const fetchSosAlerts = useCallback(async () => {
    const actor = currentUserRef.current;
    if (!actor) {
      setSosAlerts([]);
      return;
    }
    const { data, error } = await supabase
      .from('sos_alerts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (
        isSchemaMissingError(error) ||
        error.code === '42P01' ||
        Boolean(error.message?.includes('sos_alerts'))
      ) {
        setSosTableMissing(true);
        setSosAlerts([]);
      }
      return;
    }

    setSosTableMissing(false);
    setSosAlerts((data as SosAlertRecord[]) || []);
  }, []);

  const fetchSafeCheckIns = useCallback(async () => {
    const actor = currentUserRef.current;
    if (!actor) {
      setSafeCheckIns([]);
      return;
    }
    const res = await fetchActiveSafeCheckIns();
    setSafeCheckInTableMissing(res.tableMissing);
    if (!res.error) {
      setSafeCheckIns(res.records);
    }
  }, []);

  const fetchSecurityVaultData = useCallback(async () => {
    if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
      setSecurityIntrusionLogs([]);
      setSecurityBlockedTargets([]);
      setSecurityVaultTableMissing(false);
      return;
    }
    const [logsRes, targetsRes] = await Promise.all([
      fetchSecurityIntrusionLogs(),
      fetchSecurityBlockedTargets(),
    ]);
    setSecurityIntrusionLogs(logsRes.logs);
    setSecurityBlockedTargets(targetsRes.targets);
    setSecurityVaultTableMissing(logsRes.tableMissing || targetsRes.tableMissing);
  }, []);

  const logActivityAuditEvent = useCallback(
    async (params: {
      peerId?: string | null;
      eventType: ActivityAuditEventType;
      callType?: 'video' | 'voice' | null;
      callStatus?: string | null;
      durationSeconds?: number | null;
      summary: string;
    }) => {
      const actor = currentUserRef.current;
      if (!actor) return;
      try {
        const { data, error } = await supabase
          .from('activity_audit_logs')
          .insert({
            actor_id: actor.id,
            peer_id: params.peerId ?? null,
            event_type: params.eventType,
            call_type: params.callType ?? null,
            call_status: params.callStatus ?? null,
            duration_seconds:
              typeof params.durationSeconds === 'number'
                ? params.durationSeconds
                : null,
            summary: params.summary,
          })
          .select('*')
          .single();

        if (error) {
          if (
            error.code !== '23514' &&
            isSuperAdminMenuAuthorized(actor) &&
            (isSchemaMissingError(error) ||
              error.code === '42P01' ||
              Boolean(error.message?.includes('activity_audit_logs')))
          ) {
            setActivityTableMissing(true);
          }
          return;
        }

        if (data && isSuperAdminMenuAuthorized(actor)) {
          setActivityTableMissing(false);
          const saved = data as ActivityAuditLog;
          setActivityAuditLogs((prev) =>
            prev.some((row) => row.id === saved.id) ? prev : [saved, ...prev]
          );
        }
      } catch {
        // Gracefully fail silently if activity_audit_logs table is not initialized yet
      }
    },
    []
  );

  const enforceRemoteDeviceLogout = useCallback(
    async (
      uid: string | null | undefined,
      reason: 'blocked' | 'force_logout' | null
    ) => {
      // Absolute Super Admin immunity: never auto-logout or device-lock the protected Super Admin
      const activeProfile = currentUserRef.current;
      const targetProfile =
        (uid && activeProfile?.id === uid ? activeProfile : null) ||
        (uid ? profilesRef.current.find((p) => p.id === uid) : null) ||
        activeProfile;
      if (targetProfile && isProtectedSuperAdmin(targetProfile)) {
        setDeviceSecurityLockState((prev) =>
          prev.locked ? { ...prev, locked: false, videoSubmitted: false } : prev
        );
        return;
      }
      if (uid) {
        everVerifiedUidsRef.current.delete(uid);
        clearDeviceSessionLoginMs(uid);
        clearSuperAdminGateUnlock(uid);
        await unregisterFcmTokenForUser(uid).catch(() => undefined);
      }
      clearUserLocalCaches(uid);
      markExplicitSignOut(true);
      await clearNativeAuthSessionBackup();
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // ignore
      } finally {
        markExplicitSignOut(false);
      }
      setSessionUserId(null);
      setCurrentUser(null);
      setProfiles([]);
      setRequests([]);
      setMessages([]);
      setCachedAcceptedChats([]);
      setModerationLogs([]);
      setVerificationVideos([]);
      setUserDevices([]);
      setDevicesTableMissing(false);
      setActivityAuditLogs([]);
      setActivityTableMissing(false);
      setLiveActiveCalls([]);
      setSosAlerts([]);
      setSosTableMissing(false);
      setQueuedSosJobs([]);
      setBannerAckNote('');
      sosSirenFiredStagesRef.current.clear();
      setSettingsModalOpen(false);
      setSosConfirmModalOpen(false);
      setSosModalOpen(false);
      setPendingResolveSosAlertId(null);
      pendingResolvePromiseRef.current?.(false);
      pendingResolvePromiseRef.current = null;
      setSafetyModalOpen(false);
      setSafetyEditMode(false);
      setSuperAdminModalOpen(false);
      setSecurityVaultOpen(false);
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(null);
      setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
      setCurrentSuperAdminDeviceUntrusted(false);
      setSecurityIntrusionLogs([]);
      setSecurityBlockedTargets([]);
      setDeviceSecurityLockState({
        locked: false,
        currentDevice: null,
        previousDevice: null,
        videoSubmitted: false,
      });
      setActiveChatPeerId(null);
      setInitializing(false);
      showToast(
        reason === 'blocked'
          ? 'This device has been blocked by the Super Admin.'
          : 'This device session was signed out by the Super Admin.'
      );
    },
    [showToast]
  );

  const runLoadAppData = useCallback(async (): Promise<{
    profile: FamilyProfile | null;
    schemaMissing: boolean;
    rlsBlocked: boolean;
  }> => {
    const resolveOfflineFallbackProfile = async (): Promise<{
      profile: FamilyProfile | null;
      cachedState: AppSnapshot | null;
    }> => {
      if (isExplicitSignOutActive()) {
        return { profile: null, cachedState: null };
      }
      if (currentUserRef.current) {
        return {
          profile: currentUserRef.current,
          cachedState: loadCachedAppState(currentUserRef.current.id),
        };
      }
      const durable = await readDurableBootstrapProfile().catch(() => null);
      const fallbackUid =
        durable?.uid ||
        (typeof window !== 'undefined'
          ? window.localStorage.getItem(LAST_UID_KEY) ||
            window.sessionStorage.getItem(NAV_UID_KEY)
          : null);
      if (!fallbackUid) {
        return { profile: null, cachedState: null };
      }
      const cachedState = loadCachedAppState(fallbackUid);
      const locked = loadLockedCachedProfile(fallbackUid);
      let profile = cachedState?.currentUser
        ? normalizeProfile(cachedState.currentUser)
        : locked;
      if (!profile && durable?.profileJson) {
        try {
          const parsed = JSON.parse(durable.profileJson) as FamilyProfile;
          if (parsed?.id === fallbackUid) {
            profile = normalizeProfile(parsed);
          }
        } catch {
          // ignore malformed durable profile cache
        }
      }
      if (profile && locked?.verification_status === 'verified') {
        profile = normalizeProfile({
          ...profile,
          verification_status: 'verified',
        });
      }
      return { profile, cachedState };
    };

    const applyOfflineFallbackToState = (
      fallbackProfile: FamilyProfile,
      cachedState: AppSnapshot | null
    ): FamilyProfile => {
      bootedOfflineFallbackRef.current = true;
      setSessionUserId(fallbackProfile.id);
      setCurrentUser(fallbackProfile);
      if (cachedState?.profiles?.length) {
        setProfiles(cachedState.profiles.map((p) => normalizeProfile(p)));
      } else if (profilesRef.current.length === 0) {
        setProfiles([fallbackProfile]);
      }
      if (cachedState?.requests?.length && requestsRef.current.length === 0) {
        setRequests(cachedState.requests);
      }
      if (cachedState?.messages?.length && messagesRef.current.length === 0) {
        setMessages(
          cachedState.messages.filter((m) => !isExpired24hVideoMessage(m))
        );
      }
      if (cachedState?.acceptedChats?.length) {
        setCachedAcceptedChats(cachedState.acceptedChats);
      }
      setInitializing(false);
      return fallbackProfile;
    };

    let session = null;
    let recoveryHadBackup = false;
    try {
      // Restore auth keys & bootstrap profile from IndexedDB / @capacitor/preferences if WebView cleared localStorage
      if (!isExplicitSignOutActive()) {
        await hydrateAuthStorageFromDurableBackups();
      }
      const sessionRes = await Promise.race([
        retryOnNetworkError(
          async () => {
            const res = await supabase.auth.getSession();
            return { data: res.data, error: res.error };
          },
          1,
          450
        ),
        new Promise<{ data: { session: null }; error: Error }>((resolve) =>
          window.setTimeout(
            () =>
              resolve({
                data: { session: null },
                error: new Error('Startup session check timed out.'),
              }),
            4200
          )
        ),
      ]);
      if (sessionRes.error) {
        // Never block Login/cached workspace on transient auth/network errors or timeout
        const fallback = await resolveOfflineFallbackProfile();
        if (fallback.profile) {
          const restoredProfile = applyOfflineFallbackToState(
            fallback.profile,
            fallback.cachedState
          );
          return {
            profile: restoredProfile,
            schemaMissing: false,
            rlsBlocked: false,
          };
        }
        setInitializing(false);
        return {
          profile: currentUserRef.current,
          schemaMissing: false,
          rlsBlocked: false,
        };
      }
      session = sessionRes.data.session;
    } catch {
      const fallback = await resolveOfflineFallbackProfile();
      if (fallback.profile) {
        const restoredProfile = applyOfflineFallbackToState(
          fallback.profile,
          fallback.cachedState
        );
        return {
          profile: restoredProfile,
          schemaMissing: false,
          rlsBlocked: false,
        };
      }
      setInitializing(false);
      return {
        profile: currentUserRef.current,
        schemaMissing: false,
        rlsBlocked: false,
      };
    }

    if (!session?.user && !isExplicitSignOutActive()) {
      const hadPriorBackupOrUser =
        Boolean(currentUserRef.current) ||
        Boolean(await readDurableBootstrapProfile().catch(() => null)) ||
        (await hasPermanentSessionBackup().catch(() => false));
      const offlineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false;

      if (offlineNow) {
        const offlineRestore = await restoreNativeAuthSessionBackup(
          supabase.auth,
          { force: true }
        );
        recoveryHadBackup = offlineRestore.hasBackup || hadPriorBackupOrUser;
        if (offlineRestore.restored) {
          const refreshed = await supabase.auth.getSession().catch(() => null);
          session = refreshed?.data?.session ?? null;
        } else {
          const fallback = await resolveOfflineFallbackProfile();
          if (fallback.profile) {
            const restoredProfile = applyOfflineFallbackToState(
              fallback.profile,
              fallback.cachedState
            );
            return {
              profile: restoredProfile,
              schemaMissing: false,
              rlsBlocked: false,
            };
          }
        }
      } else {
        const recovery = await recoverAndSyncAuthSession(supabase.auth, {
          force: true,
        });
        recoveryHadBackup = hadPriorBackupOrUser && !recovery.sessionDead;
        if (recovery.ok) {
          const refreshed = await supabase.auth.getSession().catch(() => null);
          session = refreshed?.data?.session ?? null;
        } else if (recovery.sessionDead) {
          if (hadPriorBackupOrUser) {
            await handleDeadSessionRedirectRef.current(
              recovery.errorMessage || SESSION_EXPIRED_REDIRECT_MESSAGE
            );
            return {
              profile: null,
              schemaMissing: false,
              rlsBlocked: false,
            };
          }
        } else {
          const fallback = await resolveOfflineFallbackProfile();
          const activeUser = fallback.profile;
          if (activeUser && recovery.offline) {
            const restoredProfile = applyOfflineFallbackToState(
              activeUser,
              fallback.cachedState
            );
            return {
              profile: restoredProfile,
              schemaMissing: false,
              rlsBlocked: false,
            };
          }
        }
      }
    }

    if (!session?.user) {
      syncNativeWatcherFromAuthSession(null);
      // Only wipe local user caches on explicit sign-out or when no durable session backup exists
      if (isExplicitSignOutActive() || !recoveryHadBackup) {
        clearUserLocalCaches(currentUserRef.current?.id);
      }
      bootedOfflineFallbackRef.current = false;
      setSessionUserId(null);
      setCurrentUser(null);
      setProfiles([]);
      setRequests([]);
      setMessages([]);
      setCachedAcceptedChats([]);
      setModerationLogs([]);
      setUserDevices([]);
      setDevicesTableMissing(false);
      setActivityAuditLogs([]);
      setActivityTableMissing(false);
      setLiveActiveCalls([]);
      setSosAlerts([]);
      setSosTableMissing(false);
      setQueuedSosJobs([]);
      setSettingsModalOpen(false);
      setSosConfirmModalOpen(false);
      setSosModalOpen(false);
      setPendingResolveSosAlertId(null);
      pendingResolvePromiseRef.current?.(false);
      pendingResolvePromiseRef.current = null;
      setRlsError(null);
      setUnconfirmedEmail(null);
      setSuperAdminModalOpen(false);
      setSecurityVaultOpen(false);
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(null);
      setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
      setCurrentSuperAdminDeviceUntrusted(false);
      setActiveChatPeerId(null);
      setAutoReplyConfig(DEFAULT_AUTO_REPLY_CONFIG);
      clearAllPendingAutoReplyTimers();
      setInitializing(false);
      return { profile: null, schemaMissing: false, rlsBlocked: false };
    }

    bootedOfflineFallbackRef.current = false;
    if (session.access_token) {
      void syncSupabaseRealtimeAuth(session.access_token);
    }

    // Step 1: Mandatory Email Confirmation Gate before directory or request access
    const userEmail = session.user.email?.toLowerCase().trim() ?? '';
    const isProtectedOwnerEmail = userEmail === PROTECTED_SUPER_ADMIN_EMAIL;
    const isEmailConfirmed =
      Boolean(session.user.email_confirmed_at || session.user.confirmed_at) ||
      isProtectedOwnerEmail;

    if (!isEmailConfirmed) {
      syncNativeWatcherFromAuthSession(null);
      clearUserLocalCaches(session.user.id);
      setSessionUserId(null);
      setCurrentUser(null);
      setProfiles([]);
      setRequests([]);
      setMessages([]);
      setCachedAcceptedChats([]);
      setModerationLogs([]);
      setUserDevices([]);
      setDevicesTableMissing(false);
      setActivityAuditLogs([]);
      setActivityTableMissing(false);
      setLiveActiveCalls([]);
      setSosAlerts([]);
      setSosTableMissing(false);
      setQueuedSosJobs([]);
      setSettingsModalOpen(false);
      setSosConfirmModalOpen(false);
      setSosModalOpen(false);
      setPendingResolveSosAlertId(null);
      pendingResolvePromiseRef.current?.(false);
      pendingResolvePromiseRef.current = null;
      setRlsError(null);
      setSuperAdminModalOpen(false);
      setSecurityVaultOpen(false);
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(null);
      setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
      setCurrentSuperAdminDeviceUntrusted(false);
      setActiveChatPeerId(null);
      setAutoReplyConfig(DEFAULT_AUTO_REPLY_CONFIG);
      clearAllPendingAutoReplyTimers();
      setUnconfirmedEmail(session.user.email || 'your email address');
      setInitializing(false);
      return { profile: null, schemaMissing: false, rlsBlocked: false };
    }

    const uid = session.user.id;
    let isSameSessionUser = true;
    try {
      const prevUid =
        window.sessionStorage.getItem(NAV_UID_KEY) ||
        window.localStorage.getItem(LAST_UID_KEY);
      if (prevUid && prevUid !== uid) {
        isSameSessionUser = false;
        clearSessionNavigationAndSnapshot();
        currentUserRef.current = null;
        profilesRef.current = [];
        requestsRef.current = [];
        messagesRef.current = [];
        cachedAcceptedChatsRef.current = [];
        setActiveChatPeerId(null);
        setActiveTab('chats');
      }
      window.sessionStorage.setItem(NAV_UID_KEY, uid);
      window.localStorage.setItem(LAST_UID_KEY, uid);
    } catch {
      // ignore
    }

    const cachedState = loadCachedAppState(uid);
    const lockedProfile = loadLockedCachedProfile(uid);
    const wasEverVerified =
      everVerifiedUidsRef.current.has(uid) ||
      lockedProfile?.verification_status === 'verified' ||
      (isSameSessionUser &&
        currentUserRef.current?.id === uid &&
        currentUserRef.current.verification_status === 'verified') ||
      cachedState?.currentUser?.verification_status === 'verified';

    if (wasEverVerified) {
      everVerifiedUidsRef.current.add(uid);
    }

    // Ensure authenticated user has a profile row (auto-creating super_admin if first user)
    const ensured = await ensureUserProfile(session.user);

    if (ensured.schemaMissing) {
      const meta = session.user.user_metadata || {};
      const fallback = normalizeProfile({
        id: uid,
        full_name: meta.full_name || session.user.email || 'Family Member',
        email: session.user.email || null,
        phone: meta.phone || null,
        avatar_url: meta.avatar_url || null,
        family_relation: meta.family_relation || 'Family Member',
        custom_title:
          typeof meta.custom_title === 'string' && meta.custom_title.trim()
            ? meta.custom_title.trim()
            : null,
        role: 'member',
        verification_status: wasEverVerified ? 'verified' : 'pending',
        is_admin: false,
      });
      setSessionUserId(uid);
      setUnconfirmedEmail(null);
      setSchemaMissing(true);
      setRlsError(null);
      setCurrentUser(fallback);
      setInitializing(false);
      return { profile: fallback, schemaMissing: true, rlsBlocked: false };
    }

    let myProfile = ensured.profile || null;
    let transientNetworkFailure =
      ensured.networkError || isNetworkError(ensured.errorMessage);

    if (!myProfile && !transientNetworkFailure) {
      const { data: ownRow, error: ownErr } = await retryOnNetworkError(
        async () =>
          supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
        1,
        450
      );

      if (ownErr && isSchemaMissingError(ownErr)) {
        setSessionUserId(uid);
        setUnconfirmedEmail(null);
        setSchemaMissing(true);
        setInitializing(false);
        return {
          profile: currentUserRef.current,
          schemaMissing: true,
          rlsBlocked: false,
        };
      }
      if (ownErr && isNetworkError(ownErr)) {
        transientNetworkFailure = true;
      }
      if (ownRow) {
        myProfile = normalizeProfile(ownRow as FamilyProfile);
      }
    }

    // Restore from memory or localStorage cache when fetch returns null or fails
    if (!myProfile) {
      if (currentUserRef.current && currentUserRef.current.id === uid) {
        myProfile = currentUserRef.current;
      } else if (lockedProfile) {
        myProfile = lockedProfile;
      } else if (cachedState?.currentUser && cachedState.currentUser.id === uid) {
        myProfile = normalizeProfile(cachedState.currentUser);
      }
    }

    if (!myProfile) {
      const meta = session.user.user_metadata || {};
      myProfile = normalizeProfile({
        id: uid,
        full_name: meta.full_name || session.user.email || 'Family Member',
        email: session.user.email || null,
        phone: meta.phone || null,
        avatar_url: meta.avatar_url || null,
        family_relation: meta.family_relation || 'Family Member',
        custom_title:
          typeof meta.custom_title === 'string' && meta.custom_title.trim()
            ? meta.custom_title.trim()
            : null,
        role: isProtectedOwnerEmail ? 'super_admin' : 'member',
        verification_status:
          isProtectedOwnerEmail || wasEverVerified ? 'verified' : 'pending',
        is_admin: isProtectedOwnerEmail,
      });
    } else {
      const metaCustomTitle =
        typeof session.user.user_metadata?.custom_title === 'string' &&
        session.user.user_metadata.custom_title.trim()
          ? session.user.user_metadata.custom_title.trim()
          : null;
      if (!myProfile.email && session.user.email) {
        myProfile = normalizeProfile({
          ...myProfile,
          email: session.user.email,
        });
      }
      if (!myProfile.custom_title && metaCustomTitle) {
        myProfile = normalizeProfile({
          ...myProfile,
          custom_title: metaCustomTitle,
        });
      }
    }

    if (session.user.email && !myProfile.avatar_url) {
      const uploadedPendingAvatar = await consumeAndUploadPendingSignupAvatar(
        uid,
        session.user.email
      );
      if (uploadedPendingAvatar) {
        myProfile = normalizeProfile({
          ...myProfile,
          avatar_url: uploadedPendingAvatar,
        });
      }
    }

    // Strict verification lock: NEVER demote a user who was ever verified in session or localStorage (`cached_profile_<uid>`)
    if (wasEverVerified && myProfile.verification_status !== 'verified') {
      const baseVerified = lockedProfile || currentUserRef.current || myProfile;
      myProfile = normalizeProfile({
        ...baseVerified,
        ...myProfile,
        verification_status: 'verified',
      });
    }

    if (myProfile.verification_status === 'verified') {
      everVerifiedUidsRef.current.add(uid);
      lockVerifiedProfileInStorage(myProfile);
    }

    // Hydrate & merge per-user cleared chat cutoffs (localStorage + Supabase auth user_metadata)
    const localCleared = readClearedChatsMap(uid);
    const metaCleared = sanitizeClearedChatsRecord(
      session.user.user_metadata?.cleared_chats
    );
    const mergedCleared = mergeClearedChatsMaps(
      mergeClearedChatsMaps(localCleared, metaCleared),
      clearedChatsMapRef.current
    );
    setClearedChatsMap(mergedCleared);
    writeClearedChatsMap(uid, mergedCleared);

    // Hydrate per-user Auto-Reply / Answering Machine config (localStorage + auth user_metadata)
    const localAutoReply = readLocalAutoReplyConfig(uid);
    const metaAutoReply = readAutoReplyConfigFromUserMetadata(
      session.user.user_metadata as Record<string, unknown> | undefined
    );
    let resolvedAutoReply = localAutoReply;
    if (metaAutoReply) {
      const localMs = localAutoReply.updatedAt
        ? new Date(localAutoReply.updatedAt).getTime()
        : 0;
      const metaMs = metaAutoReply.updatedAt
        ? new Date(metaAutoReply.updatedAt).getTime()
        : 0;
      if (!localAutoReply.updatedAt || (Number.isFinite(metaMs) && metaMs > localMs)) {
        resolvedAutoReply = metaAutoReply;
      }
    }
    setAutoReplyConfig(resolvedAutoReply);
    writeLocalAutoReplyConfig(uid, resolvedAutoReply);

    // Hydrate SOS emergency trusted contacts (profiles.sos_trusted_contacts -> auth metadata -> localStorage)
    const dbTrustedSos = Array.isArray(myProfile.sos_trusted_contacts)
      ? myProfile.sos_trusted_contacts
      : [];
    const metaTrustedSos = Array.isArray(
      session.user.user_metadata?.sos_trusted_contacts
    )
      ? (session.user.user_metadata.sos_trusted_contacts as unknown[]).filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      : [];
    const cachedTrustedSos = readCachedSosTrustedContacts(uid);
    const effectiveTrustedSos =
      dbTrustedSos.length > 0
        ? dbTrustedSos
        : metaTrustedSos.length > 0
          ? metaTrustedSos
          : cachedTrustedSos;
    if (effectiveTrustedSos.length > 0 || myProfile.sos_trusted_contacts == null) {
      myProfile = normalizeProfile({
        ...myProfile,
        sos_trusted_contacts: effectiveTrustedSos,
      });
    }
    writeCachedSosTrustedContacts(uid, effectiveTrustedSos);
    setQueuedSosJobs(readSosRetryQueue(uid));

    // Auto-lift expired temporary cooldowns (24h / 7d) when ban_until has elapsed
    if (
      !isProtectedSuperAdmin(myProfile) &&
      !myProfile.is_permanently_blocked &&
      myProfile.ban_until &&
      new Date(myProfile.ban_until).getTime() <= Date.now() &&
      myProfile.is_blocked
    ) {
      await supabase
        .from('profiles')
        .update({
          is_blocked: false,
          ban_until: null,
          block_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', uid)
        .then(() => undefined, () => undefined);

      myProfile = normalizeProfile({
        ...myProfile,
        is_blocked: false,
        ban_until: null,
        block_reason: null,
      });
    }

    const isAdminAuthorized = isSuperAdminMenuAuthorized(myProfile);
    const initialHelperAuthorized =
      !isAdminAuthorized &&
      isHelperAdminMenuAuthorized(myProfile, helperAdminIdsRef.current);
    const isLockedVerified =
      wasEverVerified || myProfile.verification_status === 'verified';
    const isMemberUnlocked =
      isAdminAuthorized || (isLockedVerified && !myProfile.is_blocked);

    const wasNewSignIn = isNewSignInRef.current;
    if (wasNewSignIn) {
      isNewSignInRef.current = false;
    }

    // Full-App Stealth Dual-Password Gatekeeper pre-check for Super Admin BEFORE loading chats, history, SOS, or admin dashboards
    let resolvedDualSecretHashes: SuperAdminDualSecretHashes = {
      secret1Hash: null,
      secret2Hash: null,
    };
    let dualSecretsTableMissing = false;
    let mustLockSuperAdminFullApp = false;

    if (isAdminAuthorized) {
      const [dualSecretsRes, fastDevStatus] = await Promise.all([
        fetchSuperAdminDualSecretHashes(uid),
        checkSuperAdminDeviceStatusFast({
          userId: uid,
          profileDeviceFingerprint: myProfile.device_fingerprint ?? null,
          profileHardwareFingerprint: myProfile.hardware_fingerprint ?? null,
        }),
      ]);

      resolvedDualSecretHashes = dualSecretsRes.hashes;
      dualSecretsTableMissing = dualSecretsRes.tableMissing;
      setSuperAdminSecretHashes(resolvedDualSecretHashes);
      // Super Admin emergency recovery: verified email + password/OTP sign-in opens directly
      // into the app and Super Admin Dashboard without device-lock blocks even if localStorage was cleared.
      setCurrentSuperAdminDeviceUntrusted(false);
      setDeviceSecurityLockState((prev) =>
        prev.locked ? { ...prev, locked: false, videoSubmitted: false } : prev
      );
      mustLockSuperAdminFullApp = false;
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(null);
      void fastDevStatus;
      void wasNewSignIn;
    } else {
      setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(null);
      setCurrentSuperAdminDeviceUntrusted(false);
    }

    // Lightweight login & active-session device telemetry capture + remote block/logout enforcement
    const lastSync = lastDeviceSyncAtRef.current;
    const shouldRunDeviceSync =
      wasNewSignIn ||
      !lastSync ||
      lastSync.uid !== uid ||
      Date.now() - lastSync.at > 45_000;

    if (shouldRunDeviceSync && !deviceSyncInFlightRef.current) {
      deviceSyncInFlightRef.current = true;
      lastDeviceSyncAtRef.current = { uid, at: Date.now() };
      const syncedProfileEmail = myProfile.email;
      const syncedProfileName = myProfile.full_name;
      const isApprovedActiveAccount =
        myProfile.verification_status === 'verified' &&
        !myProfile.is_blocked &&
        !myProfile.is_permanently_blocked;
      let sessionIssuedAtMs: number | null = null;
      if (wasNewSignIn) {
        try {
          const jwtPart = session.access_token?.split('.')[1];
          if (jwtPart) {
            const b64 = jwtPart.replace(/-/g, '+').replace(/_/g, '/');
            const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
            const payload = JSON.parse(atob(padded)) as { iat?: unknown } | null;
            if (typeof payload?.iat === 'number' && Number.isFinite(payload.iat)) {
              sessionIssuedAtMs = payload.iat * 1000;
            }
          }
        } catch {
          // ignore JWT parse failure
        }
        if (!sessionIssuedAtMs && session.user.last_sign_in_at) {
          const parsedLast = new Date(session.user.last_sign_in_at).getTime();
          if (Number.isFinite(parsedLast)) {
            sessionIssuedAtMs = parsedLast;
          }
        }
      }
      void syncCurrentUserDeviceSession({
        userId: uid,
        userEmail: syncedProfileEmail,
        userPhone: myProfile.phone ?? null,
        isApprovedAccount: isApprovedActiveAccount,
        isNewSignIn: wasNewSignIn,
        isSuperAdmin: isAdminAuthorized,
        sessionIssuedAtMs,
        profileDeviceFingerprint: myProfile.device_fingerprint ?? null,
        profileHardwareFingerprint: myProfile.hardware_fingerprint ?? null,
      })
        .then((syncRes) => {
          if (syncRes.terminated) {
            void enforceRemoteDeviceLogout(uid, syncRes.reason);
            return;
          }

          const devId =
            syncRes.currentDeviceRecord?.device_id ||
            getOrCreateBrowserDeviceId();

          if (isAdminAuthorized) {
            // Super Admin emergency recovery: never block or wipe Super Admin session on cleared localStorage / new device
            setCurrentSuperAdminDeviceUntrusted(false);
            setSuperAdminGateLocked(false);
            setDeviceSecurityLockState({
              locked: false,
              currentDevice: syncRes.currentDeviceRecord,
              previousDevice: syncRes.previousDeviceRecord,
              videoSubmitted: false,
            });

            if (syncRes.isSuperAdminNewDevice) {

              const saAlertKey = `${uid}:${devId}`;
              if (!superAdminNewDeviceLoggedRef.current.has(saAlertKey)) {
                superAdminNewDeviceLoggedRef.current.add(saAlertKey);
                const newDevText = syncRes.currentDeviceRecord
                  ? `${syncRes.currentDeviceRecord.device_type} (${syncRes.currentDeviceRecord.browser} · ${syncRes.currentDeviceRecord.os})`
                  : 'Unrecognized Browser / Device';
                const prevDevText = syncRes.previousDeviceRecord
                  ? `${syncRes.previousDeviceRecord.device_type} (${syncRes.previousDeviceRecord.browser} · ${syncRes.previousDeviceRecord.os}${
                      syncRes.previousDeviceRecord.ip_address
                        ? `, IP: ${syncRes.previousDeviceRecord.ip_address}`
                        : ''
                    })`
                  : 'Registered Super Admin Device';
                const fpPreview = syncRes.deviceFingerprint
                  ? `FP:${syncRes.deviceFingerprint.slice(0, 12)}`
                  : '';
                void logSecurityIntrusionEvent({
                  eventType: 'super_admin_new_device',
                  severity: 'critical',
                  attemptedEmail: syncedProfileEmail,
                  actorUserId: uid,
                  details: `CRITICAL: Super Admin account signed in from a new/unrecognized device (${newDevText} ${fpPreview}). Full app & Security Vault locked behind Dual-Password Gatekeeper. Previous device: ${prevDevText}.`,
                }).then(() => {
                  if (!mustLockSuperAdminFullApp) {
                    void fetchSecurityVaultData();
                  }
                });
              }
            } else if (
              !syncRes.tableMissing &&
              syncRes.currentDeviceRecord?.is_trusted
            ) {
              setCurrentSuperAdminDeviceUntrusted(false);
            }
          }

          if (syncRes.isNewUntrustedDevice) {
            const alertKey = `${uid}:${devId}`;
            if (!multiDeviceAlertLoggedRef.current.has(alertKey)) {
              multiDeviceAlertLoggedRef.current.add(alertKey);
              const newDevText = syncRes.currentDeviceRecord
                ? `${syncRes.currentDeviceRecord.device_type} (${syncRes.currentDeviceRecord.browser} · ${syncRes.currentDeviceRecord.os})`
                : 'New Unknown Device';
              const prevDevText = syncRes.previousDeviceRecord
                ? `${syncRes.previousDeviceRecord.device_type} (${syncRes.previousDeviceRecord.browser} · ${syncRes.previousDeviceRecord.os}${
                    syncRes.previousDeviceRecord.ip_address
                      ? `, IP: ${syncRes.previousDeviceRecord.ip_address}`
                      : ''
                  }${
                    syncRes.previousDeviceRecord.city ||
                    syncRes.previousDeviceRecord.country
                      ? `, ${[
                          syncRes.previousDeviceRecord.city,
                          syncRes.previousDeviceRecord.country,
                        ]
                          .filter(Boolean)
                          .join(', ')}`
                      : ''
                  })`
                : 'Primary Registered Device';
              void logSecurityIntrusionEvent({
                eventType: 'multi_device_login',
                severity: 'high',
                attemptedEmail: syncedProfileEmail,
                actorUserId: uid,
                details: `Multi-Device Login Alert for ${syncedProfileName} (${syncedProfileEmail || uid}). New Device: ${newDevText} | Existing Device: ${prevDevText}.`,
              });
            }

            if (!isAdminAuthorized && isMemberUnlocked) {
              setDeviceSecurityLockState({
                locked: true,
                currentDevice: syncRes.currentDeviceRecord,
                previousDevice: syncRes.previousDeviceRecord,
                videoSubmitted: isNewDeviceVideoSubmittedLocally(uid, devId),
              });
            }
          } else {
            setDeviceSecurityLockState({
              locked: false,
              currentDevice: syncRes.currentDeviceRecord,
              previousDevice: syncRes.previousDeviceRecord,
              videoSubmitted: false,
            });
          }
          if (isAdminAuthorized) {
            if (syncRes.tableMissing) {
              setDevicesTableMissing(true);
            } else {
              void fetchUserDevices();
            }
          }
        })
        .catch(() => undefined)
        .finally(() => {
          deviceSyncInFlightRef.current = false;
        });
    }

    // Step 2: Pending/blocked users OR locked Super Admin Gatekeeper MUST NOT fetch or expose chats, contacts, SOS, or admin logs
    if (!isMemberUnlocked || mustLockSuperAdminFullApp) {
      setSessionUserId(uid);
      setUnconfirmedEmail(null);
      setSchemaMissing(false);
      setRlsError(
        ensured.rlsBlocked
          ? ensured.errorMessage ||
              'Row-level security policy blocked profile sync.'
          : null
      );
      setCurrentUser(myProfile);
      setProfiles(mustLockSuperAdminFullApp ? [] : [myProfile]);
      setRequests([]);
      setMessages([]);
      setCachedAcceptedChats([]);
      setModerationLogs([]);
      setVerificationVideos([]);
      setUserDevices([]);
      setDevicesTableMissing(false);
      setActivityAuditLogs([]);
      setActivityTableMissing(false);
      setLiveActiveCalls([]);
      setLiveChatActivities([]);
      setSosAlerts([]);
      setSosTableMissing(false);
      setSuperAdminModalOpen(false);
      setSecurityVaultOpen(false);
      setSettingsModalOpen(false);
      setSosConfirmModalOpen(false);
      setSosModalOpen(false);
      setSecurityIntrusionLogs([]);
      setSecurityBlockedTargets([]);
      setActiveChatPeerId(null);
      setInitializing(false);
      return {
        profile: myProfile,
        schemaMissing: false,
        rlsBlocked: ensured.rlsBlocked,
      };
    }

    // Fetch directory, moderation logs (Super Admin ONLY), verification videos (scoped per user/request below), requests, messages, user_devices (Super Admin ONLY), activity_audit_logs (Super Admin ONLY), sos_alerts, and app_settings in parallel with retry
    const [
      profilesRes,
      logsRes,
      reqRes,
      msgRes,
      verifyVideosRes,
      appSettingsRes,
      signupApprovalRes,
      helperAdminSettingsRes,
      videoUploadSettingsRes,
      killSwitchRes,
      devicesRes,
      activityRes,
      sosRes,
      safeCheckInsRes,
    ] = await Promise.all([
      retryOnNetworkError(
        async () =>
          supabase
            .from('profiles')
            .select('*')
            .order('created_at', { ascending: true }),
        2,
        500
      ),
      isAdminAuthorized
        ? retryOnNetworkError(
            async () =>
              supabase
                .from('moderation_logs')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(100),
            1,
            500
          )
        : Promise.resolve({ data: null, error: null }),
      retryOnNetworkError(
        async () =>
          supabase
            .from('chat_requests')
            .select('*')
            .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
            .order('updated_at', { ascending: false }),
        2,
        500
      ),
      retryOnNetworkError(
        async () =>
          supabase
            .from('messages')
            .select('*')
            .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
            .order('created_at', { ascending: true }),
        2,
        500
      ),
      retryOnNetworkError(
        async () =>
          supabase
            .from('verification_videos')
            .select('*')
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false })
            .limit(50),
        1,
        500
      ),
      fetchMemberPushDiagnosticsAllowed(),
      fetchRequireAdminApprovalSetting(),
      fetchHelperAdminIdsFromAppSettings(),
      fetchVideoUploadAllowedIdsFromAppSettings(),
      fetchEmergencyKillSwitchStatus(),
      isAdminAuthorized
        ? retryOnNetworkError(
            async () =>
              supabase
                .from('user_devices')
                .select('*')
                .order('last_active_at', { ascending: false })
                .limit(400),
            1,
            500
          )
        : Promise.resolve({ data: null, error: null }),
      isAdminAuthorized
        ? retryOnNetworkError(
            async () =>
              supabase
                .from('activity_audit_logs')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(250),
            1,
            500
          )
        : Promise.resolve({ data: null, error: null }),
      retryOnNetworkError(
        async () =>
          supabase
            .from('sos_alerts')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100),
        1,
        500
      ),
      fetchActiveSafeCheckIns(),
    ]);

    setAllowMemberPushDiagnostics(appSettingsRes.enabled);
    setRequireAdminApproval(signupApprovalRes.enabled);
    setAppSettingsTableMissing(
      appSettingsRes.tableMissing ||
        signupApprovalRes.tableMissing ||
        helperAdminSettingsRes.tableMissing ||
        videoUploadSettingsRes.tableMissing ||
        dualSecretsTableMissing
    );
    setEmergencyKillSwitchActive(killSwitchRes.enabled);
    if (isAdminAuthorized) {
      void fetchSecurityVaultData();
    } else {
      setSecurityIntrusionLogs([]);
      setSecurityBlockedTargets([]);
    }

    if (sosRes.error) {
      if (
        isSchemaMissingError(sosRes.error) ||
        sosRes.error.code === '42P01' ||
        Boolean(sosRes.error.message?.includes('sos_alerts'))
      ) {
        setSosTableMissing(true);
        setSosAlerts([]);
      }
    } else if (Array.isArray(sosRes.data)) {
      setSosTableMissing(false);
      setSosAlerts(sosRes.data as SosAlertRecord[]);
    }

    setSafeCheckInTableMissing(safeCheckInsRes.tableMissing);
    if (!safeCheckInsRes.error) {
      setSafeCheckIns(safeCheckInsRes.records);
    }

    if (!isAdminAuthorized) {
      setUserDevices([]);
      setDevicesTableMissing(false);
      setActivityAuditLogs([]);
      setActivityTableMissing(false);
      setLiveActiveCalls([]);
      setLiveChatActivities([]);
    } else {
      if (devicesRes.error) {
        if (
          isSchemaMissingError(devicesRes.error) ||
          devicesRes.error.code === '42P01' ||
          Boolean(devicesRes.error.message?.includes('user_devices'))
        ) {
          setDevicesTableMissing(true);
          setUserDevices([]);
        }
      } else if (Array.isArray(devicesRes.data)) {
        setDevicesTableMissing(false);
        setUserDevices(devicesRes.data as UserDeviceRecord[]);
      }

      if (activityRes.error) {
        if (
          isSchemaMissingError(activityRes.error) ||
          activityRes.error.code === '42P01' ||
          Boolean(activityRes.error.message?.includes('activity_audit_logs'))
        ) {
          setActivityTableMissing(true);
          setActivityAuditLogs([]);
        }
      } else if (Array.isArray(activityRes.data)) {
        setActivityTableMissing(false);
        setActivityAuditLogs(activityRes.data as ActivityAuditLog[]);
      }
    }

    if (profilesRes.error && isSchemaMissingError(profilesRes.error)) {
      setSessionUserId(uid);
      setUnconfirmedEmail(null);
      setSchemaMissing(true);
      setInitializing(false);
      return {
        profile: myProfile,
        schemaMissing: true,
        rlsBlocked: ensured.rlsBlocked,
      };
    }

    const fallbackProfiles =
      profilesRef.current.length > 0
        ? profilesRef.current
        : cachedState?.profiles && cachedState.profiles.length > 0
          ? cachedState.profiles.map((p) => normalizeProfile(p))
          : [];

    const profilesFailed =
      Boolean(profilesRes.error) || !Array.isArray(profilesRes.data);
    let profileList: FamilyProfile[];
    if (profilesFailed) {
      transientNetworkFailure = true;
      profileList =
        fallbackProfiles.length > 0 ? [...fallbackProfiles] : [myProfile];
    } else {
      profileList = (profilesRes.data as FamilyProfile[]).map((p) =>
        normalizeProfile(p)
      );
    }

    // Merge Helper Admin assignments from both DB profiles.role and app_settings (capped at MAX_HELPER_ADMINS)
    const dbHelperIds = profileList
      .filter((p) => !isProtectedSuperAdmin(p) && p.role === 'helper_admin')
      .map((p) => p.id);
    const settingsHelperIds = helperAdminSettingsRes.ids.filter((id) => {
      const match = profileList.find((p) => p.id === id);
      return !match || !isProtectedSuperAdmin(match);
    });
    const mergedHelperIds = Array.from(
      new Set([...settingsHelperIds, ...dbHelperIds])
    ).slice(0, MAX_HELPER_ADMINS);
    const mergedHelperSet = new Set(mergedHelperIds);
    const videoUploadAllowedSet = new Set(videoUploadSettingsRes.ids);

    setHelperAdminIds(mergedHelperIds);
    writeCachedHelperAdminIds(mergedHelperIds);

    if (
      !isProtectedSuperAdmin(myProfile) &&
      mergedHelperSet.has(myProfile.id) &&
      myProfile.role !== 'helper_admin'
    ) {
      myProfile = normalizeProfile({
        ...myProfile,
        role: 'helper_admin',
        is_admin: false,
      });
    }
    if (videoUploadAllowedSet.has(myProfile.id) && !myProfile.can_upload_video) {
      myProfile = normalizeProfile({
        ...myProfile,
        can_upload_video: true,
      });
    }

    profileList = profileList.map((p) => {
      const needsHelperSync =
        !isProtectedSuperAdmin(p) &&
        mergedHelperSet.has(p.id) &&
        p.role !== 'helper_admin';
      const needsVideoSync =
        videoUploadAllowedSet.has(p.id) && !p.can_upload_video;
      if (needsHelperSync || needsVideoSync) {
        return normalizeProfile({
          ...p,
          role: needsHelperSync ? 'helper_admin' : p.role,
          is_admin: needsHelperSync ? false : p.is_admin,
          can_upload_video: needsVideoSync ? true : p.can_upload_video,
        });
      }
      return p;
    });

    if (!profilesFailed && Array.isArray(profilesRes.data)) {
      const rawSelf = (profilesRes.data as Array<Record<string, unknown>>).find(
        (row) => row.id === myProfile!.id
      );
      if (rawSelf && typeof rawSelf.is_discoverable === 'boolean') {
        writeCachedDiscoverability(myProfile.id, rawSelf.is_discoverable);
        setDiscoverabilityColumnMissing(false);
      } else {
        const cachedSelfDiscoverable = readCachedDiscoverability(myProfile.id);
        if (cachedSelfDiscoverable === false && myProfile.is_discoverable !== false) {
          myProfile = normalizeProfile({
            ...myProfile,
            is_discoverable: false,
          });
        }
      }
    }

    if (!profileList.some((p) => p.id === myProfile!.id)) {
      profileList = [...profileList, myProfile];
    } else {
      profileList = profileList.map((p) =>
        p.id === myProfile!.id ? myProfile! : p
      );
    }

    const storedLocalModLogs = isAdminAuthorized ? readLocalModLogs(uid) : [];
    const inMemoryFallbackLogs = isAdminAuthorized
      ? moderationLogsRef.current.filter((l) => l.id.startsWith('local-'))
      : [];
    const nextModerationLogs: ModerationLog[] = isAdminAuthorized
      ? !logsRes.error && Array.isArray(logsRes.data)
        ? mergeModerationLogs(logsRes.data as ModerationLog[], [
            ...storedLocalModLogs,
            ...inMemoryFallbackLogs,
          ])
        : mergeModerationLogs(moderationLogsRef.current, storedLocalModLogs)
      : [];

    const profileMap = new Map(profileList.map((p) => [p.id, p]));
    const reqFailed = Boolean(reqRes.error) || !Array.isArray(reqRes.data);
    let nextRequests: ChatRequest[];
    if (reqFailed) {
      transientNetworkFailure = true;
      const baseRequests =
        requestsRef.current.length > 0
          ? requestsRef.current
          : cachedState?.requests || [];
      nextRequests = baseRequests.map((r) => ({
        ...r,
        sender: profileMap.get(r.sender_id) ?? r.sender,
        receiver: profileMap.get(r.receiver_id) ?? r.receiver,
      }));
    } else {
      nextRequests = (reqRes.data as ChatRequest[]).map((r) => ({
        ...r,
        sender: profileMap.get(r.sender_id),
        receiver: profileMap.get(r.receiver_id),
      }));
    }

    const msgFailed = Boolean(msgRes.error) || !Array.isArray(msgRes.data);
    if (msgFailed) {
      transientNetworkFailure = true;
    }

    const fetchedMessages: ChatMessage[] = !msgFailed
      ? (msgRes.data as ChatMessage[])
      : messagesRef.current.length > 0
        ? messagesRef.current
        : cachedState?.messages || [];

    const nextAcceptedChats = buildAcceptedChatsList(
      myProfile,
      nextRequests,
      fetchedMessages
    );
    const resolvedAcceptedChats =
      nextAcceptedChats.length > 0 || (!profilesFailed && !reqFailed)
        ? nextAcceptedChats
        : cachedAcceptedChatsRef.current.length > 0
          ? cachedAcceptedChatsRef.current
          : cachedState?.acceptedChats || [];

    // Commit ALL hydrated state in ONE atomic React render pass (background network errors remain silent)
    setSessionUserId(uid);
    setUnconfirmedEmail(null);
    setSchemaMissing(false);
    setRlsError(
      ensured.rlsBlocked
        ? ensured.errorMessage ||
            'Row-level security policy blocked profile sync.'
        : null
    );
    setCurrentUser(myProfile);
    setProfiles(profileList);
    setDbPeerLastSeenMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const p of profileList) {
        if (!p.last_seen_at) continue;
        const incomingMs = new Date(p.last_seen_at).getTime();
        const prevMs = next[p.id] ? new Date(next[p.id]).getTime() : 0;
        if (Number.isFinite(incomingMs) && incomingMs > prevMs) {
          next[p.id] = p.last_seen_at;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setModerationLogs(nextModerationLogs);
    const myRequestIdSet = new Set(nextRequests.map((r) => r.id));
    const resolvedIsHelperAdmin =
      !isAdminAuthorized &&
      isHelperAdminMenuAuthorized(myProfile, mergedHelperIds);
    const resolvedVerificationVideos: VerificationVideoRecord[] =
      !verifyVideosRes.error && Array.isArray(verifyVideosRes.data)
        ? isAdminAuthorized
          ? (verifyVideosRes.data as VerificationVideoRecord[])
          : resolvedIsHelperAdmin
            ? (verifyVideosRes.data as VerificationVideoRecord[]).filter((v) => {
                if (v.user_id === myProfile!.id) return true;
                if (v.request_id) return myRequestIdSet.has(v.request_id);
                const owner = profileMap.get(v.user_id);
                if (
                  owner &&
                  (isProtectedSuperAdmin(owner) ||
                    isHelperAdminProfile(owner, mergedHelperIds))
                ) {
                  return false;
                }
                return true;
              })
            : (verifyVideosRes.data as VerificationVideoRecord[]).filter(
                (v) =>
                  v.user_id === myProfile!.id ||
                  (Boolean(v.request_id) && myRequestIdSet.has(v.request_id!))
              )
        : [];

    const nowEnrichMs = Date.now();
    const dismissedMapNow = readRecheckTrackMap(RECHECK_DISMISSED_PREFIX, uid);
    const latestUnexpiredVideoByReqId = new Map<
      string,
      VerificationVideoRecord
    >();
    for (const v of resolvedVerificationVideos) {
      if (!v.request_id) continue;
      if (v.status === 'approved' || v.status === 'rejected') continue;
      if (new Date(v.expires_at).getTime() <= nowEnrichMs) continue;
      if (!latestUnexpiredVideoByReqId.has(v.request_id)) {
        latestUnexpiredVideoByReqId.set(v.request_id, v);
      }
    }

    nextRequests = nextRequests.map((r) => {
      const matchedVid = latestUnexpiredVideoByReqId.get(r.id);
      if (!matchedVid) return r;
      const dismissedIso = dismissedMapNow[r.id];
      const dismissedMs = dismissedIso ? Date.parse(dismissedIso) : 0;
      const vidCreatedMs = new Date(matchedVid.created_at).getTime();
      if (
        Number.isFinite(dismissedMs) &&
        dismissedMs > 0 &&
        Number.isFinite(vidCreatedMs) &&
        vidCreatedMs <= dismissedMs + 2000 &&
        !r.video_requested
      ) {
        return r;
      }
      const existingUrl = r.request_video_url || r.verification_video_url;
      const existingExpMs = r.verification_expires_at
        ? new Date(r.verification_expires_at).getTime()
        : 0;
      const hasValidExisting =
        Boolean(existingUrl) &&
        (!r.verification_expires_at || existingExpMs > nowEnrichMs);
      const reqUpdatedMs = new Date(r.updated_at || r.created_at).getTime();
      if (
        r.status === 'accepted' &&
        !r.video_requested &&
        !existingUrl &&
        Number.isFinite(reqUpdatedMs) &&
        Number.isFinite(vidCreatedMs) &&
        vidCreatedMs <= reqUpdatedMs + 2000
      ) {
        return r;
      }
      const vidNewer =
        Number.isFinite(vidCreatedMs) &&
        Number.isFinite(reqUpdatedMs) &&
        vidCreatedMs > reqUpdatedMs;
      if (hasValidExisting && !vidNewer) return r;
      return {
        ...r,
        request_video_url: matchedVid.video_url,
        verification_video_url: matchedVid.video_url,
        verification_expires_at: matchedVid.expires_at,
      };
    });

    setVerificationVideos(resolvedVerificationVideos);
    setRequests(nextRequests);
    setCachedAcceptedChats(resolvedAcceptedChats);
    setMessages((prev) =>
      mergeMessagesPreservingOptimistic(
        prev.length > 0 ? prev : fetchedMessages,
        fetchedMessages,
        msgFailed
      )
    );
    setInitializing(false);

    // Persist profiles, requests, messages, and acceptedChats in localStorage keyed by user.id
    if (!profilesFailed && !reqFailed && !msgFailed) {
      saveCachedAppState({
        uid,
        currentUser: myProfile,
        profiles: profileList,
        requests: nextRequests,
        messages: fetchedMessages,
        acceptedChats: resolvedAcceptedChats,
        savedAt: Date.now(),
      });
    } else if (!transientNetworkFailure) {
      saveCachedAppState({
        uid,
        currentUser: myProfile,
        profiles: profileList,
        requests: nextRequests,
        messages: fetchedMessages,
        acceptedChats: resolvedAcceptedChats,
        savedAt: Date.now(),
      });
    }

    // Automatically mark newly synced incoming 'sent' messages as 'delivered'
    if (!msgFailed) {
      const isWindowVisible =
        typeof document === 'undefined' ||
        document.visibilityState === 'visible';
      const openPeer = isWindowVisible ? activeChatPeerIdRef.current : null;
      const toMarkDelivered = fetchedMessages
        .filter(
          (m) =>
            m.receiver_id === uid &&
            m.sender_id !== openPeer &&
            resolveMessageStatus(m) === 'sent'
        )
        .map((m) => m.id);
      if (toMarkDelivered.length > 0) {
        void markMessagesDelivered(toMarkDelivered);
      }
    }

    return {
      profile: myProfile,
      schemaMissing: false,
      rlsBlocked: ensured.rlsBlocked,
    };
  }, [
    enforceRemoteDeviceLogout,
    fetchUserDevices,
    markMessagesDelivered,
  ]);

  // Single-flight coalesced loader: concurrent triggers share active promise and run at most one trailing refresh
  const loadAppData = useCallback(async (): Promise<{
    profile: FamilyProfile | null;
    schemaMissing: boolean;
    rlsBlocked: boolean;
  }> => {
    if (loadInFlightRef.current) {
      loadQueuedRef.current = true;
      return loadInFlightRef.current;
    }

    const promise = (async () => {
      try {
        return await runLoadAppData();
      } catch {
        setInitializing(false);
        return {
          profile: currentUserRef.current,
          schemaMissing: false,
          rlsBlocked: false,
        };
      } finally {
        loadInFlightRef.current = null;
        if (loadQueuedRef.current) {
          loadQueuedRef.current = false;
          void loadAppData();
        }
      }
    })();

    loadInFlightRef.current = promise;
    return promise;
  }, [runLoadAppData]);

  useEffect(() => {
    void loadAppData();
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        if (session?.access_token) {
          void syncSupabaseRealtimeAuth(session.access_token);
          syncNativeWatcherFromAuthSession(session);
        }
        return;
      }
      if (event === 'SIGNED_OUT') {
        if (!isExplicitSignOutActive()) {
          // Restore from native/durable mirrors when possible; if both native sync & refresh
          // confirm the session is dead while online, immediately clear stale state and redirect to Sign-In.
          void (async () => {
            const hadUserOrBackup =
              Boolean(currentUserRef.current) ||
              Boolean(await readDurableBootstrapProfile().catch(() => null)) ||
              (await hasPermanentSessionBackup());
            if (!hadUserOrBackup) {
              void syncSupabaseRealtimeAuth(null);
              syncNativeWatcherFromAuthSession(null);
              return;
            }
            const res = await recoverAndSyncAuthSession(supabase.auth, {
              force: true,
            });
            if (res.ok) {
              const { data } = await supabase.auth.getSession();
              if (data.session?.access_token) {
                void reconnectSupabaseRealtime({
                  accessToken: data.session.access_token,
                  force: true,
                });
                syncNativeWatcherFromAuthSession(data.session);
                if (!currentUserRef.current) {
                  void loadAppData();
                }
              }
            } else if (res.sessionDead) {
              await handleDeadSessionRedirectRef.current(
                res.errorMessage || SESSION_EXPIRED_REDIRECT_MESSAGE
              );
            }
            // Otherwise (offline / transient error) keep cached profile active until network returns
          })();
          return;
        }
        void syncSupabaseRealtimeAuth(null);
        syncNativeWatcherFromAuthSession(null);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        markExplicitSignOut(false);
        setSessionExpiredNotice(null);
        void reconnectSupabaseRealtime({
          accessToken: session?.access_token ?? null,
          force: true,
        });
        syncNativeWatcherFromAuthSession(session);
      }
      if (event === 'USER_UPDATED') return;
      if (isInlineOtpResetInProgress()) return;
      if (event === 'SIGNED_IN') {
        isNewSignInRef.current = true;
        setSuperAdminModalOpen(false);
        setSecurityVaultOpen(false);
      }
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryError(null);
        setPasswordRecoveryOpen(true);
      }
      void loadAppData();
    });
    const handleAuthSessionDeadEvent = (ev: Event) => {
      if (isExplicitSignOutActive()) return;
      const detail = (ev as CustomEvent<{ message?: string }>)?.detail;
      void handleDeadSessionRedirectRef.current(
        detail?.message || SESSION_EXPIRED_REDIRECT_MESSAGE
      );
    };
    window.addEventListener(AUTH_SESSION_DEAD_EVENT, handleAuthSessionDeadEvent);
    return () => {
      authSub.subscription.unsubscribe();
      window.removeEventListener(
        AUTH_SESSION_DEAD_EVENT,
        handleAuthSessionDeadEvent
      );
    };
  }, [loadAppData]);

  // Native Android deep link handler (familydeenchat://reset-password) for cold-start and warm-resume
  // password recovery emails, plus direct ?token_hash=&type=recovery support on web.
  useEffect(() => {
    let active = true;
    let cleanupNative: (() => void) | null = null;

    const handleRecoveryUrl = async (rawUrl: string) => {
      if (!active) return;
      const result = await consumePasswordRecoveryUrl(rawUrl, supabase.auth);
      if (!active || !result.handled) return;

      if (typeof window !== 'undefined' && !isNativeCapacitorPlatform()) {
        window.history.replaceState(null, '', window.location.pathname);
      }

      if (result.ok) {
        setRecoveryNewPassword('');
        setRecoveryConfirmPassword('');
        setRecoveryError(null);
        setPasswordRecoveryOpen(true);
        showToast('Reset link verified. Enter your new password.');
      } else {
        showToast(
          result.error ||
            'Reset link expired. Use the 6-digit email OTP in Forgot Password.'
        );
      }
    };

    void registerNativeAppUrlOpenListener((url) => {
      void handleRecoveryUrl(url);
    }).then((unsubscribe) => {
      if (!active) {
        unsubscribe();
      } else {
        cleanupNative = unsubscribe;
      }
    });

    if (typeof window !== 'undefined' && !isNativeCapacitorPlatform()) {
      const search = window.location.search || '';
      if (search.includes('token_hash=') && search.includes('type=recovery')) {
        void handleRecoveryUrl(window.location.href);
      }
    }

    return () => {
      active = false;
      cleanupNative?.();
    };
  }, [showToast]);

  // Realtime subscriptions for profiles, chat_requests, and messages (paused while Super Admin Full-App Gatekeeper is locked)
  useEffect(() => {
    if (
      !sessionUserId ||
      schemaMissing ||
      (isSuperAdminMenuAuthorized(currentUser) && superAdminGateLocked)
    ) {
      return;
    }

    const channel = supabase
      .channel(`family-deen-chat-${sessionUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          // Break the last_seen_at reload loop: patch presence-only updates in place
          if (payload.eventType === 'UPDATE' && payload.new) {
            const nextRow = normalizeProfile(payload.new as FamilyProfile);
            const prevRow = profilesRef.current.find(
              (p) => p.id === nextRow.id
            );
            const onlyPresenceChanged =
              Boolean(prevRow) &&
              prevRow!.full_name === nextRow.full_name &&
              prevRow!.avatar_url === nextRow.avatar_url &&
              prevRow!.family_relation === nextRow.family_relation &&
              prevRow!.custom_title === nextRow.custom_title &&
              prevRow!.role === nextRow.role &&
              prevRow!.verification_status === nextRow.verification_status &&
              prevRow!.verification_video_url === nextRow.verification_video_url &&
              prevRow!.verification_expires_at ===
                nextRow.verification_expires_at &&
              prevRow!.is_blocked === nextRow.is_blocked &&
              prevRow!.is_permanently_blocked ===
                nextRow.is_permanently_blocked &&
              prevRow!.ban_until === nextRow.ban_until &&
              prevRow!.is_admin === nextRow.is_admin &&
              prevRow!.admin_warning_message ===
                nextRow.admin_warning_message &&
              prevRow!.admin_warning_at === nextRow.admin_warning_at &&
              prevRow!.video_verification_requested_at ===
                nextRow.video_verification_requested_at &&
              Boolean(prevRow!.can_upload_video) ===
                Boolean(nextRow.can_upload_video) &&
              (prevRow!.is_discoverable !== false) ===
                (nextRow.is_discoverable !== false) &&
              prevRow!.moderation_flags_count ===
                nextRow.moderation_flags_count;

            if (onlyPresenceChanged) {
              setProfiles((prev) =>
                prev.map((p) => (p.id === nextRow.id ? nextRow : p))
              );
              if (nextRow.last_seen_at) {
                setPeerLastSeenMap((prev) => ({
                  ...prev,
                  [nextRow.id]: nextRow.last_seen_at!,
                }));
                setDbPeerLastSeenMap((prev) => ({
                  ...prev,
                  [nextRow.id]: nextRow.last_seen_at!,
                }));
                setPresenceHeartbeatTick(Date.now());
              }
              return;
            }
          }
          void loadAppData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_requests' },
        () => {
          void loadAppData();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const incoming = payload.new as ChatMessage;
          if (
            incoming.sender_id === sessionUserId ||
            incoming.receiver_id === sessionUserId
          ) {
            const isIncomingToMe = incoming.receiver_id === sessionUserId;
            const isTabVisible =
              typeof document === 'undefined' ||
              document.visibilityState === 'visible';
            const isCurrentlyOpen =
              isIncomingToMe &&
              isTabVisible &&
              activeChatPeerIdRef.current === incoming.sender_id;

            const nowIso = new Date().toISOString();
            const normalizedIncoming: ChatMessage = isCurrentlyOpen
              ? {
                  ...incoming,
                  status: 'read',
                  delivered_at: incoming.delivered_at ?? nowIso,
                  read_at: incoming.read_at ?? nowIso,
                }
              : isIncomingToMe && resolveMessageStatus(incoming) === 'sent'
                ? {
                    ...incoming,
                    status: 'delivered',
                    delivered_at: incoming.delivered_at ?? nowIso,
                  }
                : incoming;

            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              return [...prev, normalizedIncoming];
            });

            // Protect newly arriving live messages from minor phone-vs-server clock skew right after Clear Chat
            const peerIdForMsg =
              incoming.sender_id === sessionUserId
                ? incoming.receiver_id
                : incoming.sender_id;
            const prevClearedIso = clearedChatsMapRef.current[peerIdForMsg];
            if (prevClearedIso) {
              const prevClearedMs = new Date(prevClearedIso).getTime();
              const incomingMs = new Date(incoming.created_at).getTime();
              if (
                Number.isFinite(incomingMs) &&
                incomingMs <= prevClearedMs &&
                prevClearedMs - incomingMs < 120_000
              ) {
                const adjustedIso = new Date(incomingMs - 1).toISOString();
                const nextMap = {
                  ...clearedChatsMapRef.current,
                  [peerIdForMsg]: adjustedIso,
                };
                setClearedChatsMap(nextMap);
                writeClearedChatsMap(sessionUserId, nextMap);
              }
            }

            if (isCurrentlyOpen) {
              claimMessageNotificationId(incoming.id);
              void markMessagesReadByIds([incoming.id]);
              // Immediately alert the caller with an in-app banner even while viewing the chat
              if (
                !isDeletedMessage(incoming) &&
                !isModerationRemovedContent(incoming.content) &&
                isAutoReplyMessageContent(incoming.content)
              ) {
                const senderProfile = profilesRef.current.find(
                  (p) => p.id === incoming.sender_id
                );
                const senderLabel =
                  senderProfile?.full_name?.trim() || 'Family Member';
                const cleanReply = stripAutoReplyPrefix(incoming.content);
                if (cleanReply) {
                  showToast(
                    `${senderLabel} [Auto-Reply]: ${cleanReply.slice(0, 120)}`
                  );
                }
              }
            } else if (isIncomingToMe) {
              if (resolveMessageStatus(incoming) === 'sent') {
                void markMessagesDelivered([incoming.id]);
              }
              // Fire guaranteed per-message local/native notification for every distinct Photo,
              // Voice Note, PDF, Video, or Text when minimized/backgrounded or viewing another chat.
              if (
                !isDeletedMessage(incoming) &&
                !isModerationRemovedContent(incoming.content) &&
                claimMessageNotificationId(incoming.id)
              ) {
                const senderProfile = profilesRef.current.find(
                  (p) => p.id === incoming.sender_id
                );
                const senderLabel =
                  senderProfile?.full_name?.trim() || 'Family Member';
                const isIncomingAutoReply = isAutoReplyMessageContent(
                  incoming.content
                );
                const notifTitle = isIncomingAutoReply
                  ? `${senderLabel} [Auto-Reply]`
                  : senderLabel;
                const parsedCall = parseCallHistoryContent(incoming.content);
                if (!parsedCall || parsedCall.outcome === 'missed') {
                  const previewText = parsedCall
                    ? `Missed ${parsedCall.callType === 'voice' ? 'voice' : 'video'} call`
                    : isIncomingAutoReply
                      ? stripAutoReplyPrefix(incoming.content).slice(0, 140) ||
                        incoming.content
                      : isPdfDocumentMedia(incoming)
                        ? 'Sent a PDF document'
                        : isVoiceNoteMedia(incoming)
                          ? 'Sent a voice note'
                          : isVideoMedia(incoming)
                            ? 'Sent a video'
                            : incoming.media_url
                              ? 'Sent a photo'
                              : buildMessageNotificationPreview({
                                  content: incoming.content,
                                });
                  if (isNativeAndroidApk()) {
                    void showNativeMessageNotification({
                      messageId: incoming.id,
                      title: notifTitle,
                      body: previewText,
                      senderId: incoming.sender_id,
                      eventType: 'message',
                    });
                  } else if (
                    !isTabVisible &&
                    typeof Notification !== 'undefined' &&
                    Notification.permission === 'granted'
                  ) {
                    try {
                      const notifOpts: NotificationOptions & {
                        renotify?: boolean;
                      } = {
                        body: previewText,
                        icon: '/pwa-192x192.png',
                        badge: '/notification-badge.png',
                        tag: buildMessageNotificationTag(
                          incoming.id,
                          incoming.sender_id
                        ),
                        renotify: true,
                        silent: false,
                      };
                      const webNotif = new Notification(notifTitle, notifOpts);
                      webNotif.onclick = () => {
                        try {
                          window.focus();
                          webNotif.close();
                        } catch {
                          // ignore
                        }
                        if (!chatFreezeEnabledRef.current) {
                          setActiveChatPeerId(incoming.sender_id);
                        }
                      };
                    } catch {
                      // ignore restricted Notification API error
                    }
                  } else if (isTabVisible) {
                    showToast(`${notifTitle}: ${previewText}`);
                  }
                }
              }
            }

            // Auto-Reply / Answering Machine smart triggers
            if (incoming.sender_id === sessionUserId) {
              if (!isAutoReplyMessageContent(incoming.content)) {
                clearPendingAutoReplyTimerRef.current(incoming.receiver_id);
              }
            } else if (
              isIncomingToMe &&
              !isDeletedMessage(incoming) &&
              !isModerationRemovedContent(incoming.content) &&
              !isAutoReplyMessageContent(incoming.content)
            ) {
              const callInfo = parseCallHistoryContent(incoming.content);
              if (
                callInfo?.outcome === 'missed' ||
                callInfo?.outcome === 'declined'
              ) {
                const msgMs = new Date(incoming.created_at).getTime();
                if (
                  !Number.isFinite(msgMs) ||
                  Date.now() - msgMs <= 3 * 60 * 1000
                ) {
                  void sendAutoReplyToPeerRef.current(incoming.sender_id, {
                    reason: callInfo.outcome,
                  });
                }
              } else if (!callInfo) {
                scheduleDelayedAutoReplyRef.current(
                  incoming.sender_id,
                  incoming.created_at
                );
              }
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        (payload) => {
          const updated = payload.new as ChatMessage;
          if (
            updated.sender_id === sessionUserId ||
            updated.receiver_id === sessionUserId
          ) {
            const deleted = isDeletedMessage(updated);
            const modRemoved = isModerationRemovedContent(updated.content);
            if (deleted || modRemoved) {
              void deleteCachedMedia(sessionUserId, updated.id);
              setLocalReactionsMap((prev) => {
                if (!(updated.id in prev)) return prev;
                const next = { ...prev };
                delete next[updated.id];
                writeLocalReactionsMap(sessionUserId, next);
                return next;
              });
            }
            if (joinedLiveLocationSessionRef.current?.messageId === updated.id) {
              const updatedLive = parseLiveLocationMarker(updated.content);
              if (
                deleted ||
                modRemoved ||
                (updatedLive.isLiveLocation &&
                  updatedLive.payload &&
                  !isLiveLocationPayloadActive(updatedLive.payload))
              ) {
                if (joinedLiveWatchRef.current) {
                  const joinCtrl = joinedLiveWatchRef.current;
                  joinedLiveWatchRef.current = null;
                  void joinCtrl.stop();
                } else {
                  setJoinedLiveLocationSession(null);
                }
              }
            }
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== updated.id) return m;
                const nextReactions = deleted
                  ? {}
                  : updated.reactions && Object.keys(updated.reactions).length > 0
                    ? updated.reactions
                    : m.reactions ?? localReactionsRef.current[updated.id] ?? null;
                return {
                  ...updated,
                  is_deleted: deleted || Boolean(updated.is_deleted),
                  reactions: nextReactions,
                };
              })
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages' },
        (payload) => {
          const oldRow = payload.old as { id?: string } | null;
          if (oldRow?.id) {
            const removedId = oldRow.id;
            if (joinedLiveLocationSessionRef.current?.messageId === removedId) {
              if (joinedLiveWatchRef.current) {
                const joinCtrl = joinedLiveWatchRef.current;
                joinedLiveWatchRef.current = null;
                void joinCtrl.stop();
              } else {
                setJoinedLiveLocationSession(null);
              }
            }
            setMessages((prev) => prev.filter((m) => m.id !== removedId));
            void deleteMessageDeviceMedia(sessionUserId, removedId);
            setRestoredMessages((prev) =>
              prev.filter((m) => m.id !== removedId)
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'moderation_logs' },
        () => {
          void loadAppData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'verification_videos' },
        () => {
          void loadAppData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
        },
        (payload) => {
          const row = (payload.new || payload.old) as {
            key?: string;
            bool_value?: boolean;
          } | null;
          const changedKey = row?.key || '';
          if (changedKey === MEMBER_PUSH_DIAGNOSTICS_SETTING_KEY) {
            const newRow = payload.new as { bool_value?: boolean } | null;
            if (newRow && typeof newRow.bool_value === 'boolean') {
              writeCachedMemberPushDiagnosticsAllowed(newRow.bool_value);
              setAllowMemberPushDiagnostics(newRow.bool_value);
              setAppSettingsTableMissing(false);
            } else {
              void fetchMemberPushDiagnosticsAllowed().then((res) => {
                setAllowMemberPushDiagnostics(res.enabled);
                setAppSettingsTableMissing(res.tableMissing);
              });
            }
          } else if (changedKey === REQUIRE_ADMIN_APPROVAL_SETTING_KEY) {
            const newRow = payload.new as { bool_value?: boolean } | null;
            if (newRow && typeof newRow.bool_value === 'boolean') {
              writeCachedRequireAdminApproval(newRow.bool_value);
              setRequireAdminApproval(newRow.bool_value);
              setAppSettingsTableMissing(false);
            } else {
              void fetchRequireAdminApprovalSetting().then((res) => {
                setRequireAdminApproval(res.enabled);
                setAppSettingsTableMissing(res.tableMissing);
              });
            }
          } else if (changedKey.startsWith(HELPER_ADMIN_SETTING_PREFIX)) {
            void fetchHelperAdminIdsFromAppSettings().then((res) => {
              setHelperAdminIds(res.ids);
              void loadAppData();
            });
          } else if (changedKey.startsWith(VIDEO_UPLOAD_SETTING_PREFIX)) {
            void fetchVideoUploadAllowedIdsFromAppSettings().then(() => {
              void loadAppData();
            });
          } else if (changedKey === EMERGENCY_KILL_SWITCH_SETTING_KEY) {
            const newRow = payload.new as { bool_value?: boolean } | null;
            if (newRow && typeof newRow.bool_value === 'boolean') {
              writeCachedEmergencyKillSwitch(newRow.bool_value);
              setEmergencyKillSwitchActive(newRow.bool_value);
            } else {
              void fetchEmergencyKillSwitchStatus().then((res) => {
                setEmergencyKillSwitchActive(res.enabled);
              });
            }
          } else if (
            (changedKey === VAULT_SECRET_1_SETTING_KEY ||
              changedKey === VAULT_SECRET_2_SETTING_KEY) &&
            isSuperAdminMenuAuthorized(currentUserRef.current)
          ) {
            void fetchSuperAdminDualSecretHashes(currentUserRef.current?.id).then(
              (res) => {
                setSuperAdminSecretHashes(res.hashes);
              }
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_devices' },
        (payload) => {
          const row = (payload.new || null) as UserDeviceRecord | null;
          if (row && row.user_id === sessionUserId) {
            void getOrCreatePersistentInstallDeviceId().then(
              async (localDeviceId) => {
                if (row.device_id !== localDeviceId) return;
                const loginMs = await readDurableDeviceSessionLoginMs(
                  sessionUserId
                ).catch(() => getDeviceSessionLoginMs(sessionUserId));
                const enforcement = evaluateDeviceEnforcement(row, loginMs);
                if (enforcement.terminate) {
                  void enforceRemoteDeviceLogout(
                    sessionUserId,
                    enforcement.reason
                  );
                  return;
                }
                if (isSuperAdminMenuAuthorized(currentUserRef.current)) {
                  setCurrentSuperAdminDeviceUntrusted(!row.is_trusted);
                }
                if (row.is_trusted) {
                  clearNewDeviceVideoSubmittedLocally(
                    sessionUserId,
                    row.device_id
                  );
                  setDeviceSecurityLockState((prev) =>
                    prev.locked
                      ? {
                          ...prev,
                          locked: false,
                          currentDevice: row,
                          videoSubmitted: false,
                        }
                      : prev
                  );
                }
              }
            );
          }
          if (isSuperAdminMenuAuthorized(currentUserRef.current)) {
            void fetchUserDevices();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activity_audit_logs' },
        () => {
          if (isSuperAdminMenuAuthorized(currentUserRef.current)) {
            void fetchActivityAuditLogs();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sos_alerts' },
        (payload) => {
          const nextRow = (payload as { new?: Partial<SosAlertRecord> | null }).new;
          if (nextRow && typeof nextRow.id === 'string') {
            setSosAlerts((prev) => {
              const idx = prev.findIndex((a) => a.id === nextRow.id);
              if (idx === -1) return prev;
              const updated = { ...prev[idx], ...nextRow } as SosAlertRecord;
              return prev.map((a, i) => (i === idx ? updated : a));
            });
          }
          void fetchSosAlerts();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'safe_checkins' },
        (payload) => {
          const eventName = (payload as { eventType?: string }).eventType;
          const nextRow = (payload as { new?: Partial<SafeCheckInRecord> | null }).new;
          const prevRow = (payload as { old?: Partial<SafeCheckInRecord> | null }).old;
          if (nextRow && typeof nextRow.id === 'string') {
            setSafeCheckIns((prev) => {
              const idx = prev.findIndex((c) => c.id === nextRow.id);
              if (idx === -1) return prev;
              const updated = { ...prev[idx], ...nextRow } as SafeCheckInRecord;
              return prev.map((c, i) => (i === idx ? updated : c));
            });

            const actor = currentUserRef.current;
            const isReceiverTarget =
              actor &&
              nextRow.sender_id &&
              nextRow.sender_id !== actor.id &&
              ((Array.isArray(nextRow.guardian_ids) &&
                nextRow.guardian_ids.includes(actor.id)) ||
                isSuperAdminMenuAuthorized(actor));

            if (isReceiverTarget && isVerifiedForPresenceRef.current) {
              const nowTs = Date.now();
              const shouldChimeStage = (key: string, cooldownMs: number) => {
                const lastTs = safeCheckChimeRecentAtRef.current.get(key) || 0;
                if (nowTs - lastTs < cooldownMs) return false;
                safeCheckChimeRecentAtRef.current.set(key, nowTs);
                return true;
              };

              if (eventName === 'INSERT' && nextRow.status === 'active') {
                if (shouldChimeStage(`start:${nextRow.id}`, 30_000)) {
                  playSafeCheckChime('checkin');
                }
              } else if (
                eventName === 'UPDATE' &&
                nextRow.status === 'stopped' &&
                (nextRow.safety_confirmed_at || nextRow.stopped_at)
              ) {
                if (shouldChimeStage(`done:${nextRow.id}`, 30_000)) {
                  playSafeCheckChime('safe');
                }
              } else if (
                eventName === 'UPDATE' &&
                nextRow.status === 'active' &&
                nextRow.safety_confirmed_at &&
                nextRow.safety_confirmed_at !== prevRow?.safety_confirmed_at
              ) {
                if (shouldChimeStage(`safe:${nextRow.id}`, 12_000)) {
                  playSafeCheckChime('safe');
                }
              }
            }
          }
          void fetchSafeCheckIns();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'security_intrusion_logs' },
        () => {
          if (isSuperAdminMenuAuthorized(currentUserRef.current)) {
            void fetchSecurityVaultData();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'security_blocked_targets' },
        () => {
          if (isSuperAdminMenuAuthorized(currentUserRef.current)) {
            void fetchSecurityVaultData();
          } else {
            void checkVisitorBlockedAndKillSwitch().then((res) => {
              if (
                res.deviceBlocked &&
                !isSuperAdminMenuAuthorized(currentUserRef.current)
              ) {
                void enforceRemoteDeviceLogout(sessionUserId, 'blocked');
              }
            });
          }
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          void reconnectSupabaseRealtime();
        }
      });

    const settingsBroadcastChannel = supabase
      .channel('app-settings-sync', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'diagnostics_access_updated' }, ({ payload }) => {
        const data = payload as { enabled?: boolean } | null;
        if (data && typeof data.enabled === 'boolean') {
          writeCachedMemberPushDiagnosticsAllowed(data.enabled);
          setAllowMemberPushDiagnostics(data.enabled);
        }
      })
      .on('broadcast', { event: 'signup_approval_updated' }, ({ payload }) => {
        const data = payload as { enabled?: boolean } | null;
        if (data && typeof data.enabled === 'boolean') {
          writeCachedRequireAdminApproval(data.enabled);
          setRequireAdminApproval(data.enabled);
        }
      })
      .on('broadcast', { event: 'helper_admins_updated' }, () => {
        void fetchHelperAdminIdsFromAppSettings().then((res) => {
          setHelperAdminIds(res.ids);
          void loadAppData();
        });
      })
      .on('broadcast', { event: 'video_permissions_updated' }, () => {
        void fetchVideoUploadAllowedIdsFromAppSettings().then(() => {
          void loadAppData();
        });
      })
      .on('broadcast', { event: 'kill_switch_updated' }, ({ payload }) => {
        const data = payload as { enabled?: boolean } | null;
        if (data && typeof data.enabled === 'boolean') {
          writeCachedEmergencyKillSwitch(data.enabled);
          setEmergencyKillSwitchActive(data.enabled);
          showToast(
            data.enabled
              ? 'Emergency Kill Switch activated by Super Admin. Chats, media & calls are paused.'
              : 'Emergency Kill Switch lifted by Super Admin. App access restored.'
          );
        }
      })
      .on('broadcast', { event: 'ip_device_block_updated' }, () => {
        if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
          void checkVisitorBlockedAndKillSwitch().then((res) => {
            if (res.deviceBlocked) {
              void enforceRemoteDeviceLogout(sessionUserId, 'blocked');
            }
          });
        } else {
          void fetchSecurityVaultData();
        }
      })
      .on('broadcast', { event: 'force_device_logout' }, ({ payload }) => {
        if (isProtectedSuperAdmin(currentUserRef.current)) return;
        const data = payload as {
          userId?: string | null;
          deviceId?: string | null;
          reason?: 'blocked' | 'force_logout';
        } | null;
        if (!data?.deviceId) return;
        void getOrCreatePersistentInstallDeviceId().then((localDeviceId) => {
          const matchesUser = !data.userId || data.userId === sessionUserId;
          if (matchesUser && data.deviceId === localDeviceId) {
            void enforceRemoteDeviceLogout(
              sessionUserId,
              data.reason || 'force_logout'
            );
          }
        });
      })
      .on('broadcast', { event: 'device_trust_updated' }, ({ payload }) => {
        const data = payload as {
          userId?: string | null;
          deviceId?: string | null;
          isTrusted?: boolean;
        } | null;
        if (!data?.deviceId || data.userId !== sessionUserId) {
          return;
        }
        void getOrCreatePersistentInstallDeviceId().then((localDeviceId) => {
          if (data.deviceId !== localDeviceId) return;
          if (data.isTrusted) {
            clearNewDeviceVideoSubmittedLocally(sessionUserId, data.deviceId!);
            setDeviceSecurityLockState((prev) => ({
              ...prev,
              locked: false,
              videoSubmitted: false,
            }));
            showToast(
              'This device has been approved and trusted by the Super Admin!'
            );
          } else {
            lastDeviceSyncAtRef.current = null;
            void loadAppData();
          }
        });
      })
      .on('broadcast', { event: 'device_lock_reset' }, ({ payload }) => {
        const data = payload as {
          userId?: string | null;
          deviceId?: string | null;
        } | null;
        if (!data?.deviceId) return;
        const localDevId = getOrCreateBrowserDeviceId();
        if (
          data.deviceId.toLowerCase() === localDevId.toLowerCase() ||
          (data.userId && data.userId === sessionUserId)
        ) {
          clearLocalDeviceOwnerLock(localDevId);
        }
      })
      .on('broadcast', { event: 'sos_silenced' }, ({ payload }) => {
        const data = payload as {
          alertId?: string;
          acknowledgedBy?: string | null;
          acknowledgedAt?: string | null;
          acknowledgementNote?: string | null;
          resolved?: boolean;
          resolvedBy?: string | null;
          resolvedAt?: string | null;
          resolutionNote?: string | null;
        } | null;
        if (!data?.alertId) return;

        // Immediately stop ringing & clear scheduled re-ring timers across ALL devices
        if (stopSosSirenRef.current) {
          stopSosSirenRef.current();
          stopSosSirenRef.current = null;
        }
        setIsSosSirenRinging(false);
        const timers = sosReringTimersRef.current.get(data.alertId);
        if (timers) {
          timers.forEach((t) => window.clearTimeout(t));
          sosReringTimersRef.current.delete(data.alertId);
        }

        setSosAlerts((prev) =>
          prev.map((a) =>
            a.id === data.alertId
              ? {
                  ...a,
                  acknowledged_by: data.acknowledgedBy ?? a.acknowledged_by,
                  acknowledged_at: data.acknowledgedAt ?? a.acknowledged_at,
                  acknowledgement_note:
                    data.acknowledgementNote !== undefined
                      ? data.acknowledgementNote
                      : a.acknowledgement_note,
                  status: data.resolved ? 'resolved' : a.status,
                  resolved_by: data.resolvedBy ?? a.resolved_by,
                  resolved_at: data.resolvedAt ?? a.resolved_at,
                  resolution_note:
                    data.resolutionNote !== undefined
                      ? data.resolutionNote
                      : a.resolution_note,
                }
              : a
          )
        );
      })
      .subscribe();
    appSettingsChannelRef.current = settingsBroadcastChannel;

    const videoVerifyAlertChannel = supabase
      .channel(`video-verify-alert:${sessionUserId}`, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'request_5s_video' }, ({ payload }) => {
        const data = payload as {
          source?: 'super_admin' | 'chat_request' | 'chat_recheck';
          senderName?: string | null;
          requestId?: string | null;
        } | null;
        if (data?.source === 'chat_recheck' && data.requestId) {
          setRecheckAskedOfMeMap(
            writeRecheckTrackEntry(
              RECHECK_ASKED_OF_ME_PREFIX,
              sessionUserId,
              data.requestId,
              new Date().toISOString()
            )
          );
        }
        showToast(
          data?.source === 'super_admin'
            ? 'Super Admin requested a 5-second live camera verification!'
            : data?.source === 'chat_recheck'
              ? `${data?.senderName || 'A family member'} requested a fresh 5-second identity check in Requests.`
              : `${data?.senderName || 'A family member'} requested a 5-second live identity check before accepting your chat request.`
        );
        void loadAppData();
      })
      .on('broadcast', { event: 'submitted_5s_video' }, () => {
        void loadAppData();
      })
      .subscribe();

    return () => {
      appSettingsChannelRef.current = null;
      supabase.removeChannel(videoVerifyAlertChannel);
      supabase.removeChannel(settingsBroadcastChannel);
      supabase.removeChannel(channel);
    };
  }, [
    sessionUserId,
    schemaMissing,
    loadAppData,
    markMessagesDelivered,
    markMessagesReadByIds,
    enforceRemoteDeviceLogout,
    fetchUserDevices,
    fetchActivityAuditLogs,
    fetchSosAlerts,
    fetchSecurityVaultData,
    showToast,
  ]);

  // Automatic 24-hour self-destruct cleanup for expired 5-second verification clips & 24h chat videos
  useEffect(() => {
    if (!sessionUserId || schemaMissing || superAdminGateLocked) return;
    let active = true;

    const pruneLocalExpiredVideosState = async () => {
      const localPurgeRes = await purgeExpiredLocalVideoCache(
        sessionUserId,
        messagesRef.current
      ).catch(() => ({ removedCount: 0, removedMessageIds: [] as string[] }));
      if (!active) return localPurgeRes;

      const expiredIdSet = new Set(localPurgeRes.removedMessageIds);
      const hasExpiredInState =
        messagesRef.current.some(
          (m) => expiredIdSet.has(m.id) || isExpired24hVideoMessage(m)
        ) || expiredIdSet.size > 0;

      setRestoredMessages((prev) => {
        const next = prev.filter(
          (m) => !expiredIdSet.has(m.id) && !isExpired24hVideoMessage(m)
        );
        return next.length === prev.length ? prev : next;
      });

      if (hasExpiredInState) {
        setMessages((prev) => {
          const next = prev.filter(
            (m) => !expiredIdSet.has(m.id) && !isExpired24hVideoMessage(m)
          );
          if (next.length !== prev.length && currentUserRef.current) {
            saveCachedAppState({
              uid: sessionUserId,
              currentUser: currentUserRef.current,
              profiles: profilesRef.current,
              requests: requestsRef.current,
              messages: next,
              acceptedChats: cachedAcceptedChatsRef.current,
              savedAt: Date.now(),
            });
          }
          return next.length === prev.length ? prev : next;
        });
      }

      return localPurgeRes;
    };

    // Immediately sweep expired >24h local video cache & snapshots on app open/unlock
    void pruneLocalExpiredVideosState();

    const runExpiredVideoPurge = async () => {
      if (!active) return;
      await pruneLocalExpiredVideosState();
      await cleanupExpiredVerificationVideos().catch(() => undefined);
      const activeUser = currentUserRef.current;
      const canRunAuto30dBackup =
        getAutoCleanOldChatMediaEnabled() &&
        Boolean(activeUser && isSuperAdminMenuAuthorized(activeUser));

      const [chatVideoRes, broadcastMediaRes, safeCheckInRes, oldChatAutoRes] =
        await Promise.all([
          cleanupExpiredChatVideos({ includeVerificationVideos: false }).catch(
            () => null
          ),
          cleanupExpiredBroadcastMedia().catch(() => null),
          cleanupExpiredSafeCheckInSelfies().catch(() => null),
          canRunAuto30dBackup && activeUser
            ? runAutoClean30dWithPdfBackup({
                currentUser: activeUser,
                profiles: profilesRef.current,
                fallbackMessages: messagesRef.current,
              }).catch(() => null)
            : Promise.resolve(null),
        ]);
      const oldChatRes =
        oldChatAutoRes && oldChatAutoRes.status === 'cleaned'
          ? oldChatAutoRes.cleanupResult ?? null
          : null;
      if (
        active &&
        ((chatVideoRes &&
          (chatVideoRes.deletedDbMessages > 0 ||
            chatVideoRes.deletedStorageFiles > 0)) ||
          (broadcastMediaRes &&
            (broadcastMediaRes.clearedDbMessages > 0 ||
              broadcastMediaRes.deletedStorageFiles > 0)) ||
          (safeCheckInRes &&
            (safeCheckInRes.deletedDbRows > 0 ||
              safeCheckInRes.deletedStorageFiles > 0)) ||
          (oldChatRes &&
            (oldChatRes.clearedMessageRecords > 0 ||
              oldChatRes.deletedStorageFiles > 0)))
      ) {
        void loadAppData();
      }
    };
    const initialTimer = window.setTimeout(() => {
      void runExpiredVideoPurge();
    }, 8000);
    const intervalId = window.setInterval(() => {
      void runExpiredVideoPurge();
    }, 6 * 60 * 60 * 1000);
    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [sessionUserId, schemaMissing, superAdminGateLocked, loadAppData]);

  // Automatic 2-minute background retry loop for queued SOS alerts during weak/offline signal
  useEffect(() => {
    if (!sessionUserId) return;

    const runQueuePass = async (forceAll = false) => {
      const pending = readSosRetryQueue(sessionUserId);
      if (pending.length === 0) return;
      const result = await processSosRetryQueue(sessionUserId, { forceAll });
      setQueuedSosJobs(result.remainingJobs);
      if (result.tableMissing) {
        setSosTableMissing(true);
      }
      if (result.deliveredAlerts.length > 0) {
        setSosAlerts((prev) => {
          const map = new Map(prev.map((a) => [a.id, a]));
          for (const delivered of result.deliveredAlerts) {
            map.set(delivered.id, delivered);
          }
          return Array.from(map.values()).sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        });
        showToast(
          'Queued SOS alert delivered automatically to your trusted contacts & Super Admin!'
        );
      }
    };

    const intervalId = window.setInterval(() => {
      void runQueuePass(false);
    }, 15_000);

    const handleBackOnline = () => {
      void runQueuePass(true);
    };
    window.addEventListener('online', handleBackOnline);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleBackOnline);
    };
  }, [sessionUserId, showToast]);

  const flushReadReceipts = useCallback(() => {
    const user = currentUserRef.current;
    const peerId = activeChatPeerIdRef.current;
    if (!user || !peerId) return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible'
    ) {
      return;
    }
    const unreadIds = messagesRef.current
      .filter(
        (m) =>
          m.sender_id === peerId &&
          m.receiver_id === user.id &&
          resolveMessageStatus(m) !== 'read' &&
          !m.id.startsWith('temp-')
      )
      .map((m) => m.id);

    if (unreadIds.length > 0) {
      void markMessagesReadByIds(unreadIds);
    }
  }, [markMessagesReadByIds]);

  // Trigger read receipt flush when messages or active chat change
  useEffect(() => {
    if (!currentUser?.id || !activeChatPeerId) return;
    flushReadReceipts();
  }, [currentUser?.id, activeChatPeerId, messages, flushReadReceipts]);

  // Attach focus/visibilitychange listeners stably without churning on every message
  useEffect(() => {
    if (!currentUser?.id || !activeChatPeerId) return;
    window.addEventListener('focus', flushReadReceipts);
    document.addEventListener('visibilitychange', flushReadReceipts);
    return () => {
      window.removeEventListener('focus', flushReadReceipts);
      document.removeEventListener('visibilitychange', flushReadReceipts);
    };
  }, [currentUser?.id, activeChatPeerId, flushReadReceipts]);

  // Sync user's cached last appeal/maafinama from localStorage (regular users have INSERT-only RLS on moderation_logs)
  useEffect(() => {
    if (!currentUser?.id || typeof window === 'undefined') {
      setLastSubmittedAppeal(null);
      return;
    }
    try {
      const raw = window.localStorage.getItem(
        `fdc_last_moderation_appeal_${currentUser.id}`
      );
      if (!raw) {
        setLastSubmittedAppeal(null);
        return;
      }
      const parsed = JSON.parse(raw) as { text?: unknown; sentAt?: unknown };
      if (typeof parsed?.text === 'string' && typeof parsed?.sentAt === 'string') {
        setLastSubmittedAppeal({ text: parsed.text, sentAt: parsed.sentAt });
      }
    } catch {
      setLastSubmittedAppeal(null);
    }
  }, [currentUser?.id]);

  const handleAutoLiftExpiredCooldown = useCallback(async () => {
    if (
      !currentUser ||
      isProtectedSuperAdmin(currentUser) ||
      currentUser.is_permanently_blocked ||
      !currentUser.ban_until
    ) {
      return;
    }
    const targetMs = new Date(currentUser.ban_until).getTime();
    if (!Number.isFinite(targetMs) || targetMs > Date.now()) return;

    const uid = currentUser.id;
    setCurrentUser((prev) =>
      prev && prev.id === uid
        ? normalizeProfile({
            ...prev,
            is_blocked: false,
            ban_until: null,
            block_reason: null,
          })
        : prev
    );
    await supabase
      .from('profiles')
      .update({
        is_blocked: false,
        ban_until: null,
        block_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', uid)
      .then(() => undefined, () => undefined);

    showToast('Cooldown timer khatam! Aapka chat box unlock ho gaya hai.');
    await loadAppData().catch(() => undefined);
  }, [currentUser, loadAppData, showToast]);

  const handleSubmitModerationAppeal = useCallback(
    async (
      rawAppealText: string
    ): Promise<{ ok: boolean; error?: string; sentAt?: string }> => {
      if (!currentUser) {
        return { ok: false, error: 'Please sign in first.' };
      }
      const cleaned = rawAppealText
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
        .trim()
        .slice(0, 500);
      if (!cleaned) {
        return { ok: false, error: 'Kripya apni safai ya maafi likhein.' };
      }
      const now = Date.now();
      if (now - lastAppealSentAtRef.current < 10_000) {
        return {
          ok: false,
          error: 'Kripya 10 second wait karke agli appeal bhejein.',
        };
      }

      const nowIso = new Date().toISOString();
      const isPerm = Boolean(currentUser.is_permanently_blocked);
      const baseRow = {
        user_id: currentUser.id,
        user_email: currentUser.email,
        user_name: currentUser.full_name,
        user_role: currentUser.role,
        action_type: 'flagged' as const,
        rule_triggered: 'User Appeal / Maafinama',
        flagged_content: cleaned,
        was_blocked: Boolean(currentUser.is_blocked || isPerm),
        notes: isPerm
          ? 'Permanent ban appeal / maafinama sent to Super Admin'
          : 'Cooldown appeal / maafinama sent to Super Admin',
        created_by: currentUser.id,
      };

      // Minimal INSERT without .select() so blocked/regular users pass moderation_logs INSERT RLS cleanly
      const { error } = await supabase.from('moderation_logs').insert({
        ...baseRow,
        strike_number: currentUser.moderation_flags_count || 0,
        ban_status_snapshot: isPerm
          ? 'Permanent Ban Appeal'
          : currentUser.ban_until
            ? 'Cooldown Appeal'
            : 'Restricted Account Appeal',
      });

      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        const retry = await supabase.from('moderation_logs').insert(baseRow);
        if (retry.error) {
          return {
            ok: false,
            error: retry.error.message || 'Appeal send nahi ho saki.',
          };
        }
      } else if (error) {
        return {
          ok: false,
          error: error.message || 'Appeal send nahi ho saki.',
        };
      }

      lastAppealSentAtRef.current = now;
      const saved = { text: cleaned, sentAt: nowIso };
      setLastSubmittedAppeal(saved);
      try {
        window.localStorage.setItem(
          `fdc_last_moderation_appeal_${currentUser.id}`,
          JSON.stringify(saved)
        );
      } catch {
        // ignore storage quota errors
      }
      showToast('Appeal / maafinama Super Admin ko bhej di gayi hai.');
      return { ok: true, sentAt: nowIso };
    },
    [currentUser, showToast]
  );

  // Live cooldown countdown ticker when a regular member has an active timed ban (auto-unlocks at 00:00:00)
  useEffect(() => {
    if (
      !currentUser ||
      isProtectedSuperAdmin(currentUser) ||
      !currentUser.ban_until ||
      currentUser.is_permanently_blocked
    ) {
      cooldownAutoLiftKeyRef.current = null;
      return;
    }
    const targetMs = new Date(currentUser.ban_until).getTime();
    if (!Number.isFinite(targetMs)) return;

    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      if (
        now >= targetMs &&
        cooldownAutoLiftKeyRef.current !== currentUser.ban_until
      ) {
        cooldownAutoLiftKeyRef.current = currentUser.ban_until ?? null;
        void handleAutoLiftExpiredCooldown();
      }
    };

    tick();
    if (Date.now() >= targetMs) return;
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [currentUser, handleAutoLiftExpiredCooldown]);

  // Persist profiles.last_seen_at (with automatic fallback to profiles.last_seen) every 15s while open
  const updateOwnLastSeen = useCallback(
    async (userId: string, force = false) => {
      if (lastSeenMissingColRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastSeenWriteAtRef.current < 12_000) return;
      lastSeenWriteAtRef.current = now;
      const nowIso = new Date().toISOString();
      const col = lastSeenColumnRef.current;
      const { error } = await supabase
        .from('profiles')
        .update(col === 'last_seen_at' ? { last_seen_at: nowIso } : { last_seen: nowIso })
        .eq('id', userId);
      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.message.includes(col))
      ) {
        if (col === 'last_seen_at') {
          lastSeenColumnRef.current = 'last_seen';
          const { error: fallbackErr } = await supabase
            .from('profiles')
            .update({ last_seen: nowIso })
            .eq('id', userId);
          if (
            fallbackErr &&
            (fallbackErr.code === '42703' ||
              fallbackErr.code === 'PGRST204' ||
              fallbackErr.message.includes('last_seen'))
          ) {
            lastSeenMissingColRef.current = true;
          }
        } else {
          lastSeenMissingColRef.current = true;
        }
      }
    },
    []
  );

  // Lightweight 15s read of peer last_seen timestamps so "Online" works even when WebSocket Presence lags
  const refreshPeerLastSeenHeartbeats = useCallback(async () => {
    if (lastSeenMissingColRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const col = lastSeenColumnRef.current;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(`id, ${col}`)
        .limit(250);
      if (error) {
        if (
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.message.includes(col)
        ) {
          if (col === 'last_seen_at') {
            lastSeenColumnRef.current = 'last_seen';
          } else {
            lastSeenMissingColRef.current = true;
          }
        }
        return;
      }
      if (!Array.isArray(data) || data.length === 0) {
        setPresenceHeartbeatTick(Date.now());
        return;
      }
      const rows = data as unknown as Array<{
        id?: string;
        last_seen_at?: string | null;
        last_seen?: string | null;
      }>;
      setDbPeerLastSeenMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const row of rows) {
          const id = row?.id;
          const ts = row?.last_seen_at ?? row?.last_seen ?? null;
          if (!id || !ts) continue;
          const nextMs = new Date(ts).getTime();
          const prevMs = next[id] ? new Date(next[id]).getTime() : 0;
          if (Number.isFinite(nextMs) && nextMs > prevMs) {
            next[id] = ts;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setPeerLastSeenMap((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const row of rows) {
          const id = row?.id;
          const ts = row?.last_seen_at ?? row?.last_seen ?? null;
          if (!id || !ts) continue;
          const nextMs = new Date(ts).getTime();
          const prevMs = next[id] ? new Date(next[id]).getTime() : 0;
          if (Number.isFinite(nextMs) && nextMs > prevMs) {
            next[id] = ts;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setPresenceHeartbeatTick(Date.now());
    } catch {
      // Non-fatal on transient mobile network drop
    }
  }, []);

  // Combined UI online map: live Realtime Presence OR fresh profiles.last_seen_at heartbeat (<= 40s)
  const effectiveOnlineUserIds = useMemo(() => {
    const merged: Record<string, boolean> = { ...onlineUserIds };
    const now = presenceHeartbeatTick;
    const ONLINE_HEARTBEAT_WINDOW_MS = 40_000;
    const evaluate = (id: string, iso: string | null | undefined) => {
      if (!id || !iso || merged[id]) return;
      const seenMs = new Date(iso).getTime();
      if (!Number.isFinite(seenMs)) return;
      if (now - seenMs > ONLINE_HEARTBEAT_WINDOW_MS) return;
      const leftMs = presenceLeftAtRef.current[id] ?? 0;
      if (leftMs > 0 && seenMs <= leftMs) return;
      merged[id] = true;
    };
    for (const [id, iso] of Object.entries(dbPeerLastSeenMap)) {
      evaluate(id, iso);
    }
    for (const p of profiles) {
      evaluate(p.id, p.last_seen_at);
    }
    if (currentUser?.id) {
      merged[currentUser.id] = true;
    }
    return merged;
  }, [onlineUserIds, dbPeerLastSeenMap, profiles, presenceHeartbeatTick, currentUser?.id]);

  // Global Family Online Presence Channel + 15s heartbeat (paused if Super Admin Gate is locked)
  const isVerifiedForPresence =
    Boolean(currentUser) &&
    currentUser?.verification_status === 'verified' &&
    !(isSuperAdminMenuAuthorized(currentUser) && superAdminGateLocked) &&
    (isSuperAdminMenuAuthorized(currentUser) || !currentUser?.is_blocked);
  const isVerifiedForPresenceRef = useRef<boolean>(isVerifiedForPresence);
  isVerifiedForPresenceRef.current = isVerifiedForPresence;

  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence || schemaMissing) {
      presencePayloadBuilderRef.current = null;
      setOnlineUserIds({});
      setOnlineDeviceIds({});
      setLiveActiveCalls([]);
      setLiveChatActivities([]);
      return;
    }

    const uid = currentUser.id;
    const browserDeviceId = getOrCreateBrowserDeviceId();
    const presenceChannel = supabase.channel('family-presence', {
      config: { presence: { key: uid } },
    });
    presenceChannelRef.current = presenceChannel;

    const buildPresencePayload = () => {
      const activeCall = activeCallSessionRef.current;
      return {
        user_id: uid,
        device_id: browserDeviceId,
        online_at: new Date().toISOString(),
        active_call: activeCall
          ? {
              callId: activeCall.callId,
              callerId:
                activeCall.direction === 'outgoing' ? uid : activeCall.peer.id,
              peerId:
                activeCall.direction === 'outgoing' ? activeCall.peer.id : uid,
              callType: activeCall.callType,
              phase: activeCall.phase,
              startedAt: new Date().toISOString(),
            }
          : null,
        live_activity: liveChatActivityRef.current,
      };
    };
    presencePayloadBuilderRef.current = buildPresencePayload;

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        const nextOnline: Record<string, boolean> = {};
        const nextOnlineDevices: Record<string, boolean> = {};
        const activeCallMap = new Map<string, LiveActiveCallEntry>();
        const liveActivityMap = new Map<string, LiveInteractionPresenceEntry>();
        const canSeeLiveAdminActivity = isSuperAdminMenuAuthorized(
          currentUserRef.current
        );
        const nowMs = Date.now();

        for (const key of Object.keys(state)) {
          const entries = state[key] as Array<{
            device_id?: string | null;
            active_call?: LiveActiveCallEntry | null;
            live_activity?: {
              peerId?: string | null;
              kind?: 'typing' | 'recording_voice';
              updatedAt?: string;
            } | null;
          }>;
          if (Array.isArray(entries) && entries.length > 0) {
            nextOnline[key] = true;
            if (presenceLeftAtRef.current[key]) {
              delete presenceLeftAtRef.current[key];
            }
            for (const entry of entries) {
              if (entry?.device_id && typeof entry.device_id === 'string') {
                nextOnlineDevices[entry.device_id] = true;
              }
              if (canSeeLiveAdminActivity) {
                const ac = entry?.active_call;
                if (ac && ac.callId && ac.callerId && ac.peerId) {
                  const prev = activeCallMap.get(ac.callId);
                  if (!prev || ac.phase === 'connected') {
                    activeCallMap.set(ac.callId, ac);
                  }
                }
                const la = entry?.live_activity;
                if (
                  la &&
                  la.peerId &&
                  (la.kind === 'typing' || la.kind === 'recording_voice')
                ) {
                  const tsMs = la.updatedAt ? new Date(la.updatedAt).getTime() : nowMs;
                  if (!Number.isFinite(tsMs) || nowMs - tsMs <= 15_000) {
                    const pairKey = `${key}:${la.peerId}`;
                    liveActivityMap.set(pairKey, {
                      actorId: key,
                      peerId: la.peerId,
                      kind: la.kind,
                      updatedAt: la.updatedAt || new Date().toISOString(),
                    });
                  }
                }
              }
            }
          }
        }
        setOnlineUserIds(nextOnline);
        setOnlineDeviceIds(nextOnlineDevices);
        setLiveActiveCalls(
          canSeeLiveAdminActivity ? Array.from(activeCallMap.values()) : []
        );
        setLiveChatActivities(
          canSeeLiveAdminActivity ? Array.from(liveActivityMap.values()) : []
        );
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        if (!key) return;
        const leftNow = Date.now();
        presenceLeftAtRef.current[key] = leftNow;
        const leftAt = new Date(leftNow).toISOString();
        setPeerLastSeenMap((prev) => ({ ...prev, [key]: leftAt }));
        setPresenceHeartbeatTick(leftNow);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void Promise.resolve(
            presenceChannel.track(buildPresencePayload())
          ).catch(() => undefined);
          void updateOwnLastSeen(uid, true);
          void refreshPeerLastSeenHeartbeats();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          void reconnectSupabaseRealtime();
        }
      });

    // Write initial last_seen immediately even if WebSocket handshake is still connecting
    void updateOwnLastSeen(uid, true);
    void refreshPeerLastSeenHeartbeats();

    // 15-second Online Presence Heartbeat (profiles.last_seen_at + Realtime Presence track)
    const heartbeatIntervalId = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      void updateOwnLastSeen(uid);
      void Promise.resolve(presenceChannel.track(buildPresencePayload())).catch(
        () => undefined
      );
      void refreshPeerLastSeenHeartbeats();
    }, 15_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void Promise.resolve(presenceChannel.untrack()).catch(() => undefined);
        void updateOwnLastSeen(uid, true);
      } else if (document.visibilityState === 'visible') {
        void Promise.resolve(
          presenceChannel.track(buildPresencePayload())
        ).catch(() => undefined);
        void updateOwnLastSeen(uid, true);
        void refreshPeerLastSeenHeartbeats();
      }
    };

    const handlePageHide = () => {
      void Promise.resolve(presenceChannel.untrack()).catch(() => undefined);
      void updateOwnLastSeen(uid, true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeatIntervalId);
      presenceChannelRef.current = null;
      presencePayloadBuilderRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      void Promise.resolve(presenceChannel.untrack()).catch(() => undefined);
      void updateOwnLastSeen(uid);
      void supabase.removeChannel(presenceChannel);
    };
  }, [
    currentUser?.id,
    isVerifiedForPresence,
    schemaMissing,
    updateOwnLastSeen,
    refreshPeerLastSeenHeartbeats,
  ]);

  // Keep Supabase Auth session silently fresh & Realtime reconnected on unlock,
  // Capacitor appStateChange resume, tab focus, visibilitychange, and network reconnect.
  useEffect(() => {
    let disposed = false;
    let removeAppStateListener: (() => void) | null = null;

    const handleResumeOrReconnect = () => {
      if (disposed || isExplicitSignOutActive()) return;

      // If booted offline after localStorage cleanup (or in offline cached mode), silently restore session as soon as network/app resumes
      if (!sessionUserId || bootedOfflineFallbackRef.current) {
        const offlineBootTask = syncFromLatestNativeAuthTokens()
          .then(() => hasPermanentSessionBackup())
          .then(async (hasBackup) => {
            if (disposed || !hasBackup || isExplicitSignOutActive()) return;
            const res = await recoverAndSyncAuthSession(supabase.auth, {
              force: true,
            });
            if (!disposed && res.ok) {
              bootedOfflineFallbackRef.current = false;
              void loadAppData();
            }
          })
          .catch(() => undefined)
          .finally(() => {
            if (resumeRecoveryPromiseRef.current === offlineBootTask) {
              resumeRecoveryPromiseRef.current = null;
            }
          });
        resumeRecoveryPromiseRef.current = offlineBootTask;
        if (!sessionUserId) {
          return;
        }
      }

      try {
        void supabase.auth.startAutoRefresh();
      } catch {
        // ignore if unsupported
      }
      const resumeTask = recoverAndSyncAuthSession(supabase.auth)
        .catch(() => ({ ok: false, accessToken: null, offline: false }))
        .then(() => reconnectSupabaseRealtime({ force: true }))
        .then(() => {
          if (disposed) return;
          void hydrateProductionServerUrlFromSupabase(false);
          const uid = currentUserRef.current?.id;
          if (uid) {
            const ch = presenceChannelRef.current;
            const buildPayload = presencePayloadBuilderRef.current;
            if (ch && buildPayload) {
              void Promise.resolve(ch.track(buildPayload())).catch(
                () => undefined
              );
            }
            void updateOwnLastSeen(uid, true);
            void refreshPeerLastSeenHeartbeats();
            void acknowledgePendingMessagesDelivered({ userId: uid });
          }
          if (isNativeCapacitorPlatform()) {
            void nativeFastPollRef.current?.();
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (resumeRecoveryPromiseRef.current === resumeTask) {
            resumeRecoveryPromiseRef.current = null;
          }
        });
      resumeRecoveryPromiseRef.current = resumeTask;
    };

    const handleOnline = () => {
      handleResumeOrReconnect();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResumeOrReconnect();
      }
    };

    const handleWindowFocus = () => {
      handleResumeOrReconnect();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    if (isNativeCapacitorPlatform()) {
      void registerCapacitorAppStateChange((isActive) => {
        if (disposed) return;
        if (isActive) {
          handleResumeOrReconnect();
        } else {
          const uid = currentUserRef.current?.id;
          if (uid) {
            void updateOwnLastSeen(uid);
          }
        }
      }).then((cleanup) => {
        if (disposed) {
          cleanup();
        } else {
          removeAppStateListener = cleanup;
        }
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      removeAppStateListener?.();
    };
  }, [sessionUserId, loadAppData, updateOwnLastSeen, refreshPeerLastSeenHeartbeats]);

  const rememberDismissedCallId = useCallback((callId: string) => {
    if (!callId) return;
    const set = dismissedCallIdsRef.current;
    set.add(callId);
    if (set.size > 200) {
      const oldest = set.values().next().value;
      if (oldest) set.delete(oldest);
    }
  }, []);

  const sendOneShotCallRoomSignal = useCallback(
    (
      callId: string,
      peerId: string | null | undefined,
      event: string,
      payload: Record<string, unknown>
    ) => {
      if (!callId) return;
      const roomCh = supabase.channel(`call-room:${callId}`, {
        config: { broadcast: { self: false } },
      });
      void sendRealtimeBroadcastReliable(
        roomCh as unknown as Parameters<typeof sendRealtimeBroadcastReliable>[0],
        event,
        { callId, ...payload },
        { isSubscribed: false, preferHttpAlso: true }
      ).finally(() => {
        window.setTimeout(() => {
          void supabase.removeChannel(roomCh);
        }, 400);
      });

      if (peerId) {
        const peerInboxCh = supabase.channel(`call-inbox:${peerId}`, {
          config: { broadcast: { self: false } },
        });
        void sendRealtimeBroadcastReliable(
          peerInboxCh as unknown as Parameters<
            typeof sendRealtimeBroadcastReliable
          >[0],
          'call_signal',
          { callId, signalEvent: event, ...payload },
          { isSubscribed: false, preferHttpAlso: true }
        ).finally(() => {
          window.setTimeout(() => {
            void supabase.removeChannel(peerInboxCh);
          }, 400);
        });
      }
    },
    []
  );

  // Optional non-blocking sync helper for Supabase `calls` table (when present in DB schema)
  const syncCallsTableRow = useCallback(
    async (
      mode: 'insert' | 'update' | 'expire_stale_for_caller',
      params: {
        callId?: string;
        roomId?: string;
        callerId?: string;
        receiverId?: string;
        callerName?: string | null;
        callerAvatar?: string | null;
        callType?: CallKind;
        status?: CallsTableStatus;
      }
    ) => {
      if (
        callsTableMissingRef.current ||
        isCallsTableMissing() ||
        callsTableWriteUnsupportedRef.current
      ) {
        return;
      }
      try {
        if (mode === 'expire_stale_for_caller') {
          if (!params.callerId) return;
          const { error } = await supabase
            .from('calls')
            .update({ status: 'ended' })
            .eq('caller_id', params.callerId)
            .eq('status', 'ringing');
          const kind = classifyCallsTableError(error);
          if (kind === 'table_missing') {
            callsTableMissingRef.current = true;
            markCallsTableMissing();
          }
          return;
        }

        if (!params.callId || !params.status) return;
        const res =
          mode === 'insert'
            ? await supabase.from('calls').insert({
                id: params.callId,
                room_id: params.roomId,
                caller_id: params.callerId,
                receiver_id: params.receiverId,
                caller_name: params.callerName ?? null,
                caller_avatar: params.callerAvatar ?? null,
                call_type: params.callType ?? 'voice',
                status: params.status,
              })
            : await supabase
                .from('calls')
                .update({ status: params.status })
                .eq('id', params.callId);

        const kind = classifyCallsTableError(res.error);
        if (kind === 'table_missing') {
          callsTableMissingRef.current = true;
          markCallsTableMissing();
        } else if (kind === 'column_or_rls') {
          // Retry minimal insert without optional caller_name/caller_avatar before marking unsupported
          if (mode === 'insert') {
            const retry = await supabase.from('calls').insert({
              id: params.callId,
              room_id: params.roomId,
              caller_id: params.callerId,
              receiver_id: params.receiverId,
              call_type: params.callType ?? 'voice',
              status: params.status,
            });
            const retryKind = classifyCallsTableError(retry.error);
            if (retryKind === 'table_missing') {
              callsTableMissingRef.current = true;
              markCallsTableMissing();
            } else if (retryKind === 'column_or_rls') {
              callsTableWriteUnsupportedRef.current = true;
            }
          } else {
            callsTableWriteUnsupportedRef.current = true;
          }
        }
      } catch {
        // Non-fatal: WebRTC broadcast + REST httpSend remain active
      }
    },
    []
  );

  // 2.5-second lightweight Supabase polling fallback inside Capacitor native Android APK
  // Ensures incoming ringing calls, new messages, and double-tick delivery/read receipts work even if WebSocket lags on mobile data
  const isNativePollingGateLocked =
    isSuperAdminMenuAuthorized(currentUser) && superAdminGateLocked;

  useEffect(() => {
    if (
      !isNativeCapacitorPlatform() ||
      !sessionUserId ||
      schemaMissing ||
      isNativePollingGateLocked
    ) {
      nativeFastPollRef.current = null;
      return;
    }

    let disposed = false;
    let callPollInFlight = false;
    let msgPollInFlight = false;
    const uid = sessionUserId;

    const triggerIncomingCallIfNew = (params: {
      callId: string;
      callerId: string;
      roomId?: string | null;
      callType?: string | null;
      callerName?: string | null;
      callerAvatar?: string | null;
      fromCallsTable?: boolean;
    }) => {
      if (
        !params.callId ||
        !params.callerId ||
        params.callerId === uid ||
        emergencyKillSwitchRef.current ||
        dismissedCallIdsRef.current.has(params.callId)
      ) {
        return;
      }

      const existingCall = activeCallSessionRef.current;
      if (existingCall?.callId === params.callId) return;
      const currentWaiting = waitingCallRef.current;
      if (currentWaiting?.callId === params.callId) return;

      const matchedCaller = profilesRef.current.find(
        (p) => p.id === params.callerId
      );
      const nowIso = new Date().toISOString();
      const callerProfile: FamilyProfile =
        matchedCaller ||
        normalizeProfile({
          id: params.callerId,
          full_name: params.callerName || 'Family Member',
          email: null,
          phone: null,
          avatar_url: params.callerAvatar || null,
          family_relation: 'Family Member',
          custom_title: null,
          role: 'member',
          verification_status: 'verified',
          is_admin: false,
          is_blocked: false,
          created_at: nowIso,
          updated_at: nowIso,
        });

      if (callerProfile.is_blocked || callerProfile.is_permanently_blocked) {
        return;
      }

      const resolvedCallType: CallKind =
        params.callType === 'voice' ? 'voice' : 'video';
      const targetRoom = params.roomId || getChatRoomId(params.callerId, uid);

      if (params.fromCallsTable) {
        polledCallIdsRef.current.add(params.callId);
      }

      if (existingCall) {
        if (!currentWaiting) {
          const nextWaiting: WaitingCallSession = {
            callId: params.callId,
            roomId: targetRoom,
            peer: callerProfile,
            callType: resolvedCallType,
            receivedAt: Date.now(),
          };
          waitingCallRef.current = nextWaiting;
          setWaitingCall(nextWaiting);
          sendOneShotCallRoomSignal(params.callId, params.callerId, 'call_waiting', {
            receiverId: uid,
          });
        }
        return;
      }

      activeCallLocalStreamRef.current = null;
      const nextSession: ActiveCallSession = {
        callId: params.callId,
        roomId: targetRoom,
        peer: callerProfile,
        callType: resolvedCallType,
        direction: 'incoming',
        phase: 'incoming_ringing',
      };
      activeCallSessionRef.current = nextSession;
      setActiveCallSession(nextSession);
    };

    // 1.5-second fast incoming call detector (`public.calls` table + Realtime Presence `active_call`)
    const runFastIncomingCallPoll = async () => {
      if (disposed || callPollInFlight) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      callPollInFlight = true;
      try {
        if (!callsTableMissingRef.current && !isCallsTableMissing()) {
          const callsRes = await supabase
            .from('calls')
            .select('id, room_id, caller_id, receiver_id, caller_name, caller_avatar, call_type, status, created_at')
            .eq('receiver_id', uid)
            .eq('status', 'ringing')
            .order('created_at', { ascending: false })
            .limit(3);

          if (disposed) return;

          if (callsRes.error) {
            const kind = classifyCallsTableError(callsRes.error);
            if (kind === 'table_missing') {
              callsTableMissingRef.current = true;
              markCallsTableMissing();
            } else if (kind === 'column_or_rls') {
              // Fallback select('*') if caller_name/caller_avatar columns are absent on custom schema
              const retryRes = await supabase
                .from('calls')
                .select('*')
                .eq('receiver_id', uid)
                .eq('status', 'ringing')
                .order('created_at', { ascending: false })
                .limit(3);
              if (retryRes.error) {
                const retryKind = classifyCallsTableError(retryRes.error);
                if (retryKind === 'table_missing' || retryKind === 'column_or_rls') {
                  callsTableMissingRef.current = true;
                  markCallsTableMissing();
                }
              } else if (Array.isArray(retryRes.data)) {
                const nowMs = Date.now();
                for (const raw of retryRes.data as Array<Record<string, unknown>>) {
                  const callId = String(raw.call_id ?? raw.id ?? '').trim();
                  const callerId = String(raw.caller_id ?? raw.sender_id ?? '').trim();
                  if (!callId || !callerId) continue;
                  const createdIso = typeof raw.created_at === 'string' ? raw.created_at : null;
                  const createdMs = createdIso ? new Date(createdIso).getTime() : nowMs;
                  if (Number.isFinite(createdMs) && nowMs - createdMs > 65_000) continue;
                  triggerIncomingCallIfNew({
                    callId,
                    callerId,
                    roomId: typeof raw.room_id === 'string' ? raw.room_id : null,
                    callType: typeof raw.call_type === 'string' ? raw.call_type : 'video',
                    fromCallsTable: true,
                  });
                }
              }
            }
          } else if (Array.isArray(callsRes.data)) {
            const nowMs = Date.now();
            const activeRingingIds = new Set<string>();
            for (const raw of callsRes.data as Array<Record<string, unknown>>) {
              const callId = String(raw.id ?? '').trim();
              const callerId = String(raw.caller_id ?? '').trim();
              if (!callId || !callerId) continue;
              const createdIso =
                typeof raw.created_at === 'string' ? raw.created_at : null;
              const createdMs = createdIso ? new Date(createdIso).getTime() : nowMs;
              if (Number.isFinite(createdMs) && nowMs - createdMs > 65_000) {
                continue; // Ignore stale abandoned ringing rows
              }
              activeRingingIds.add(callId);
              triggerIncomingCallIfNew({
                callId,
                callerId,
                roomId: typeof raw.room_id === 'string' ? raw.room_id : null,
                callType:
                  typeof raw.call_type === 'string' ? raw.call_type : 'video',
                callerName:
                  typeof raw.caller_name === 'string' ? raw.caller_name : null,
                callerAvatar:
                  typeof raw.caller_avatar === 'string'
                    ? raw.caller_avatar
                    : null,
                fromCallsTable: true,
              });
            }

            // Dismiss ONLY if still strictly in `incoming_ringing` (never after user tapped Accept -> `connecting`/`connected`!)
            const currCall = activeCallSessionRef.current;
            if (
              currCall &&
              currCall.direction === 'incoming' &&
              currCall.phase === 'incoming_ringing' &&
              polledCallIdsRef.current.has(currCall.callId) &&
              !activeRingingIds.has(currCall.callId)
            ) {
              polledCallIdsRef.current.delete(currCall.callId);
              rememberDismissedCallId(currCall.callId);
              activeCallLocalStreamRef.current = null;
              activeCallSessionRef.current = null;
              setAutoAcceptCallId((prev) =>
                prev === currCall.callId ? null : prev
              );
              setActiveCallSession(null);
            }
          }
        }

        // Zero-query fallback: also inspect live Realtime Presence `active_call` in case `call-inbox` broadcast dropped
        const pCh = presenceChannelRef.current;
        if (pCh) {
          const pState = pCh.presenceState();
          const nowMs = Date.now();
          for (const key of Object.keys(pState)) {
            if (key === uid) continue;
            const entries = pState[key] as Array<{
              active_call?: LiveActiveCallEntry | null;
            }>;
            if (!Array.isArray(entries)) continue;
            for (const entry of entries) {
              const ac = entry?.active_call;
              if (
                ac &&
                ac.callId &&
                ac.callerId === key &&
                ac.peerId === uid &&
                ac.phase === 'outgoing_ringing'
              ) {
                const startedMs = ac.startedAt
                  ? new Date(ac.startedAt).getTime()
                  : nowMs;
                if (!Number.isFinite(startedMs) || nowMs - startedMs <= 60_000) {
                  triggerIncomingCallIfNew({
                    callId: ac.callId,
                    callerId: ac.callerId,
                    callType: ac.callType,
                  });
                }
              }
            }
          }
        }
      } catch {
        // Non-fatal: retry automatically on next 1.5s tick
      } finally {
        callPollInFlight = false;
      }
    };

    const runFastMessagePoll = async () => {
      if (disposed || msgPollInFlight) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      msgPollInFlight = true;

      try {
        // Poll latest 50 chat messages involving current user (new arrivals + delivered/read double-ticks)
        const msgsRes = await supabase
          .from('messages')
          .select('*')
          .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
          .order('created_at', { ascending: false })
          .limit(50);

        if (disposed) return;

        // Process latest chat messages & delivery/read double-ticks
        if (!msgsRes.error && Array.isArray(msgsRes.data)) {
          const latestAsc = [...(msgsRes.data as ChatMessage[])].reverse();
          const isTabVisible =
            typeof document === 'undefined' ||
            document.visibilityState === 'visible';
          const openPeer = isTabVisible ? activeChatPeerIdRef.current : null;
          const nowIso = new Date().toISOString();
          const toMarkDelivered: string[] = [];
          const toMarkRead: string[] = [];
          const prevList = messagesRef.current;
          const prevById = new Map(prevList.map((m) => [m.id, m]));
          let hasAnyChange = false;
          const newlyAddedIncoming: ChatMessage[] = [];

          const normalizedById = new Map<string, ChatMessage>();
          for (const rawMsg of latestAsc) {
            const isIncomingToMe = rawMsg.receiver_id === uid;
            const existing = prevById.get(rawMsg.id);
            const currentStatus = resolveMessageStatus(rawMsg);
            const shouldMarkRead =
              isIncomingToMe &&
              openPeer === rawMsg.sender_id &&
              currentStatus !== 'read';
            const shouldMarkDelivered =
              isIncomingToMe &&
              openPeer !== rawMsg.sender_id &&
              currentStatus === 'sent';

            if (shouldMarkRead) {
              toMarkRead.push(rawMsg.id);
            } else if (shouldMarkDelivered) {
              toMarkDelivered.push(rawMsg.id);
            }

            const deleted = isDeletedMessage(rawMsg);
            const nextReactions = deleted
              ? {}
              : rawMsg.reactions && Object.keys(rawMsg.reactions).length > 0
                ? rawMsg.reactions
                : existing?.reactions ??
                  localReactionsRef.current[rawMsg.id] ??
                  null;

            const normalized: ChatMessage = shouldMarkRead
              ? {
                  ...rawMsg,
                  status: 'read',
                  delivered_at: rawMsg.delivered_at ?? nowIso,
                  read_at: rawMsg.read_at ?? nowIso,
                  is_deleted: deleted || Boolean(rawMsg.is_deleted),
                  reactions: nextReactions,
                }
              : shouldMarkDelivered
                ? {
                    ...rawMsg,
                    status: 'delivered',
                    delivered_at: rawMsg.delivered_at ?? nowIso,
                    is_deleted: deleted || Boolean(rawMsg.is_deleted),
                    reactions: nextReactions,
                  }
                : {
                    ...rawMsg,
                    is_deleted: deleted || Boolean(rawMsg.is_deleted),
                    reactions: nextReactions,
                  };

            normalizedById.set(normalized.id, normalized);

            if (!existing) {
              hasAnyChange = true;
              if (isIncomingToMe) newlyAddedIncoming.push(normalized);
            } else if (
              resolveMessageStatus(existing) !== resolveMessageStatus(normalized) ||
              existing.delivered_at !== normalized.delivered_at ||
              existing.read_at !== normalized.read_at ||
              existing.content !== normalized.content ||
              Boolean(existing.is_deleted) !== Boolean(normalized.is_deleted) ||
              (existing.media_url ?? null) !== (normalized.media_url ?? null) ||
              JSON.stringify(existing.reactions ?? null) !==
                JSON.stringify(normalized.reactions ?? null)
            ) {
              hasAnyChange = true;
              if (deleted || isModerationRemovedContent(normalized.content)) {
                void deleteCachedMedia(uid, normalized.id);
              }
            }
          }

          if (hasAnyChange) {
            setMessages((prev) => {
              const mergedMap = new Map<string, ChatMessage>();
              for (const m of prev) {
                if (m.id.startsWith('temp-') && !m._isUploading) {
                  const optTime = new Date(m.created_at).getTime();
                  const persistedMatch = latestAsc.some(
                    (f) =>
                      f.sender_id === m.sender_id &&
                      f.receiver_id === m.receiver_id &&
                      (f.content || '') === (m.content || '') &&
                      Math.abs(new Date(f.created_at).getTime() - optTime) < 30_000
                  );
                  if (persistedMatch) continue;
                }
                mergedMap.set(m.id, normalizedById.get(m.id) ?? m);
              }
              for (const [id, msg] of normalizedById.entries()) {
                if (!mergedMap.has(id)) {
                  mergedMap.set(id, msg);
                }
              }
              return Array.from(mergedMap.values()).sort(
                (a, b) =>
                  new Date(a.created_at).getTime() -
                  new Date(b.created_at).getTime()
              );
            });
          }

          // Protect newly polled incoming messages from minor clock skew right after Clear Chat
          if (newlyAddedIncoming.length > 0) {
            let updatedCleared: Record<string, string> | null = null;
            for (const incoming of newlyAddedIncoming) {
              const peerIdForMsg = incoming.sender_id;
              const prevClearedIso = (
                updatedCleared ?? clearedChatsMapRef.current
              )[peerIdForMsg];
              if (!prevClearedIso) continue;
              const prevClearedMs = new Date(prevClearedIso).getTime();
              const incomingMs = new Date(incoming.created_at).getTime();
              if (
                Number.isFinite(incomingMs) &&
                incomingMs <= prevClearedMs &&
                prevClearedMs - incomingMs < 120_000
              ) {
                updatedCleared = {
                  ...(updatedCleared ?? clearedChatsMapRef.current),
                  [peerIdForMsg]: new Date(incomingMs - 1).toISOString(),
                };
              }
            }
            if (updatedCleared) {
              setClearedChatsMap(updatedCleared);
              writeClearedChatsMap(uid, updatedCleared);
            }
          }

          if (toMarkRead.length > 0) {
            void markMessagesReadByIds(toMarkRead);
          }
          if (toMarkDelivered.length > 0) {
            void markMessagesDelivered(toMarkDelivered);
          }
        }
      } catch {
        // Non-fatal: retry automatically on next 2.5s tick
      } finally {
        msgPollInFlight = false;
      }
    };

    let lastQueueSig = '';
    let lastQueuePollAt = 0;
    const runFastQueueAndRequestPoll = async (forceCheck = false) => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!forceCheck && now - lastQueuePollAt < 7000) return;
      lastQueuePollAt = now;
      try {
        const actor = currentUserRef.current;
        const canModProfiles =
          isSuperAdminMenuAuthorized(actor) ||
          isHelperAdminMenuAuthorized(actor, helperAdminIdsRef.current);
        const nowIso = new Date().toISOString();
        const [profHeadRes, vvHeadRes, reqHeadRes] = await Promise.all([
          canModProfiles
            ? supabase
                .from('profiles')
                .select('id, verification_status, verification_video_url, updated_at')
                .neq('verification_status', 'verified')
                .order('updated_at', { ascending: false })
                .limit(25)
            : supabase
                .from('profiles')
                .select('id, verification_status, video_verification_requested_at, updated_at')
                .eq('id', uid)
                .limit(1),
          supabase
            .from('verification_videos')
            .select('id, user_id, request_id, created_at')
            .gt('expires_at', nowIso)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('chat_requests')
            .select('id, status, video_requested, request_video_url, updated_at')
            .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
            .order('updated_at', { ascending: false })
            .limit(30),
        ]);
        if (disposed) return;
        const profSig = Array.isArray(profHeadRes.data)
          ? profHeadRes.data
              .map(
                (p: Record<string, unknown>) =>
                  `${p.id}:${p.verification_status ?? ''}:${p.verification_video_url ?? ''}:${p.video_verification_requested_at ?? ''}:${p.updated_at ?? ''}`
              )
              .join('|')
          : '';
        const vvSig = Array.isArray(vvHeadRes.data)
          ? vvHeadRes.data
              .map(
                (v: Record<string, unknown>) =>
                  `${v.id}:${v.request_id ?? ''}:${v.created_at ?? ''}`
              )
              .join('|')
          : '';
        const reqSig = Array.isArray(reqHeadRes.data)
          ? reqHeadRes.data
              .map(
                (r: Record<string, unknown>) =>
                  `${r.id}:${r.status ?? ''}:${r.video_requested ?? ''}:${r.request_video_url ?? ''}:${r.updated_at ?? ''}`
              )
              .join('|')
          : '';
        const nextSig = `${profSig}##${vvSig}##${reqSig}`;
        if (lastQueueSig && nextSig !== lastQueueSig) {
          lastQueueSig = nextSig;
          void loadAppData();
        } else if (!lastQueueSig) {
          lastQueueSig = nextSig;
        }
      } catch {
        // Non-fatal: next poll retries silently
      }
    };

    const runCombinedNativePoll = async () => {
      await Promise.all([
        runFastIncomingCallPoll(),
        runFastMessagePoll(),
        runFastQueueAndRequestPoll(true),
      ]);
    };

    nativeFastPollRef.current = runCombinedNativePoll;
    void runFastIncomingCallPoll();
    const callIntervalId = window.setInterval(() => {
      void runFastIncomingCallPoll();
    }, CALL_SIGNAL_POLL_INTERVAL_MS);
    const msgIntervalId = window.setInterval(() => {
      void runFastMessagePoll();
      void runFastQueueAndRequestPoll(false);
    }, 2500);

    // Optional instant postgres_changes channel for `public.calls` inserts (no-op if table not created)
    const callsDbChannel = !callsTableMissingRef.current && !isCallsTableMissing()
      ? supabase
          .channel(`calls-db:${uid}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'calls',
              filter: `receiver_id=eq.${uid}`,
            },
            (payload) => {
              const raw = (payload.new || {}) as Record<string, unknown>;
              if (String(raw.status || '') !== 'ringing') return;
              const callId = String(raw.id ?? '').trim();
              const callerId = String(raw.caller_id ?? '').trim();
              if (!callId || !callerId) return;
              triggerIncomingCallIfNew({
                callId,
                callerId,
                roomId: typeof raw.room_id === 'string' ? raw.room_id : null,
                callType: typeof raw.call_type === 'string' ? raw.call_type : 'video',
                callerName: typeof raw.caller_name === 'string' ? raw.caller_name : null,
                callerAvatar: typeof raw.caller_avatar === 'string' ? raw.caller_avatar : null,
                fromCallsTable: true,
              });
            }
          )
          .subscribe()
      : null;

    return () => {
      disposed = true;
      nativeFastPollRef.current = null;
      window.clearInterval(callIntervalId);
      window.clearInterval(msgIntervalId);
      if (callsDbChannel) {
        void supabase.removeChannel(callsDbChannel);
      }
    };
  }, [
    sessionUserId,
    schemaMissing,
    isNativePollingGateLocked,
    loadAppData,
    markMessagesDelivered,
    markMessagesReadByIds,
    rememberDismissedCallId,
    sendOneShotCallRoomSignal,
  ]);

  // Reload local 5s re-check tracking maps when active session user changes
  useEffect(() => {
    setRecheckRequestedByMeMap(
      readRecheckTrackMap(RECHECK_REQUESTED_BY_ME_PREFIX, sessionUserId)
    );
    setRecheckAskedOfMeMap(
      readRecheckTrackMap(RECHECK_ASKED_OF_ME_PREFIX, sessionUserId)
    );
    setRecheckUploadedByMeMap(
      readRecheckTrackMap(RECHECK_UPLOADED_BY_ME_PREFIX, sessionUserId)
    );
    setRecheckDismissedMap(
      readRecheckTrackMap(RECHECK_DISMISSED_PREFIX, sessionUserId)
    );
  }, [sessionUserId]);

  // Cross-platform (Web PWA + Native) lightweight diff poll for pending profiles, 5s verification videos, and chat requests
  useEffect(() => {
    if (!sessionUserId || schemaMissing || isNativePollingGateLocked) {
      return;
    }
    let disposed = false;
    let inFlight = false;
    let lastSig = '';

    const checkPendingQueueDiff = async () => {
      if (disposed || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      inFlight = true;
      try {
        const actor = currentUserRef.current;
        const canModProfiles =
          isSuperAdminMenuAuthorized(actor) ||
          isHelperAdminMenuAuthorized(actor, helperAdminIdsRef.current);
        const nowIso = new Date().toISOString();
        const [profRes, vvRes, reqRes] = await Promise.all([
          canModProfiles
            ? supabase
                .from('profiles')
                .select('id, verification_status, verification_video_url, updated_at')
                .neq('verification_status', 'verified')
                .order('updated_at', { ascending: false })
                .limit(25)
            : supabase
                .from('profiles')
                .select('id, verification_status, video_verification_requested_at, updated_at')
                .eq('id', sessionUserId)
                .limit(1),
          supabase
            .from('verification_videos')
            .select('id, user_id, request_id, created_at')
            .gt('expires_at', nowIso)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('chat_requests')
            .select('id, status, video_requested, request_video_url, updated_at')
            .or(`sender_id.eq.${sessionUserId},receiver_id.eq.${sessionUserId}`)
            .order('updated_at', { ascending: false })
            .limit(30),
        ]);
        if (disposed) return;
        const pSig = Array.isArray(profRes.data)
          ? profRes.data
              .map(
                (p: Record<string, unknown>) =>
                  `${p.id}:${p.verification_status ?? ''}:${p.verification_video_url ?? ''}:${p.video_verification_requested_at ?? ''}:${p.updated_at ?? ''}`
              )
              .join('|')
          : '';
        const vSig = Array.isArray(vvRes.data)
          ? vvRes.data
              .map(
                (v: Record<string, unknown>) =>
                  `${v.id}:${v.request_id ?? ''}:${v.created_at ?? ''}`
              )
              .join('|')
          : '';
        const rSig = Array.isArray(reqRes.data)
          ? reqRes.data
              .map(
                (r: Record<string, unknown>) =>
                  `${r.id}:${r.status ?? ''}:${r.video_requested ?? ''}:${r.request_video_url ?? ''}:${r.updated_at ?? ''}`
              )
              .join('|')
          : '';
        const nextSig = `${pSig}##${vSig}##${rSig}`;
        if (lastSig && nextSig !== lastSig) {
          lastSig = nextSig;
          void loadAppData();
        } else if (!lastSig) {
          lastSig = nextSig;
        }
      } catch {
        // Non-fatal: retry on next tick
      } finally {
        inFlight = false;
      }
    };

    void checkPendingQueueDiff();
    const intervalId = window.setInterval(() => {
      void checkPendingQueueDiff();
    }, 8000);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
    };
  }, [sessionUserId, schemaMissing, isNativePollingGateLocked, loadAppData]);

  // Mirror active call state into existing presence payload for Super Admin Live Now indicator (read-only)
  useEffect(() => {
    const ch = presenceChannelRef.current;
    if (!ch || !currentUser?.id || !isVerifiedForPresence || schemaMissing) {
      return;
    }
    const uid = currentUser.id;
    void Promise.resolve(
      ch.track({
        user_id: uid,
        device_id: getOrCreateBrowserDeviceId(),
        online_at: new Date().toISOString(),
        active_call: activeCallSession
          ? {
              callId: activeCallSession.callId,
              callerId:
                activeCallSession.direction === 'outgoing'
                  ? uid
                  : activeCallSession.peer.id,
              peerId:
                activeCallSession.direction === 'outgoing'
                  ? activeCallSession.peer.id
                  : uid,
              callType: activeCallSession.callType,
              phase: activeCallSession.phase,
              startedAt: new Date().toISOString(),
            }
          : null,
        live_activity: liveChatActivityRef.current,
      })
    ).catch(() => undefined);
  }, [
    activeCallSession?.callId,
    activeCallSession?.phase,
    activeCallSession?.callType,
    currentUser?.id,
    isVerifiedForPresence,
    schemaMissing,
  ]);

  // Real-time Battery Status API listener + 60s active device heartbeat
  useEffect(() => {
    if (!currentUser?.id || !isVerifiedForPresence || schemaMissing) {
      return;
    }

    const uid = currentUser.id;
    let cancelled = false;
    let lastBatteryPushMs = 0;
    let cleanupBatteryListeners: (() => void) | null = null;

    const pushHeartbeat = (forceImmediate = false) => {
      if (cancelled) return;
      const now = Date.now();
      if (!forceImmediate && now - lastBatteryPushMs < 15_000) return;
      lastBatteryPushMs = now;
      void syncCurrentUserDeviceBatteryAndHeartbeat(uid);
    };

    void getBatteryManagerIfSupported().then((battery) => {
      if (cancelled || !battery) return;
      const handleChargingChange = () => pushHeartbeat(true);
      const handleLevelChange = () => pushHeartbeat(false);
      battery.addEventListener('chargingchange', handleChargingChange);
      battery.addEventListener('levelchange', handleLevelChange);
      cleanupBatteryListeners = () => {
        battery.removeEventListener('chargingchange', handleChargingChange);
        battery.removeEventListener('levelchange', handleLevelChange);
      };
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        pushHeartbeat(true);
      }
    }, 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      cleanupBatteryListeners?.();
    };
  }, [currentUser?.id, isVerifiedForPresence, schemaMissing]);

  // Per-Chat Real-Time "typing..." Presence Channel
  useEffect(() => {
    if (
      !currentUser ||
      !activeChatPeerId ||
      !isVerifiedForPresence ||
      schemaMissing
    ) {
      typingChannelRef.current = null;
      return;
    }

    const uid = currentUser.id;
    const peerId = activeChatPeerId;
    const roomId = getChatRoomId(uid, peerId);
    let expiryTimer: number | null = null;

    const channel = supabase.channel(`typing:${roomId}`, {
      config: { presence: { key: uid } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<
          string,
          Array<{ is_typing?: boolean; updated_at?: number }>
        >;
        const peerEntries = state[peerId] || [];
        const isPeerActivelyTyping = peerEntries.some(
          (entry) =>
            entry?.is_typing === true &&
            (!entry.updated_at || Date.now() - entry.updated_at < 5000)
        );

        setTypingByRoom((prev) => ({
          ...prev,
          [roomId]: isPeerActivelyTyping,
        }));

        if (expiryTimer !== null) {
          window.clearTimeout(expiryTimer);
          expiryTimer = null;
        }
        if (isPeerActivelyTyping) {
          expiryTimer = window.setTimeout(() => {
            setTypingByRoom((prev) => ({ ...prev, [roomId]: false }));
          }, 3500);
        }
      })
      .on('broadcast', { event: 'message_reaction' }, ({ payload }) => {
        const data = payload as {
          messageId?: string;
          reactions?: Record<string, string[]>;
        } | null;
        if (!data?.messageId || !data.reactions) return;
        const msgId = data.messageId;
        const nextReactions = data.reactions;
        setLocalReactionsMap((prev) => {
          const nextMap = { ...prev, [msgId]: nextReactions };
          writeLocalReactionsMap(uid, nextMap);
          return nextMap;
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId ? { ...m, reactions: nextReactions } : m
          )
        );
      })
      .on('broadcast', { event: 'message_deleted' }, ({ payload }) => {
        const data = payload as { messageId?: string } | null;
        if (!data?.messageId) return;
        const msgId = data.messageId;
        void deleteCachedMedia(uid, msgId);
        setLocalReactionsMap((prev) => {
          if (!(msgId in prev)) return prev;
          const nextMap = { ...prev };
          delete nextMap[msgId];
          writeLocalReactionsMap(uid, nextMap);
          return nextMap;
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  is_deleted: true,
                  content: DELETED_FOR_EVERYONE_SENTINEL,
                  media_url: null,
                  media_path: null,
                  media_expires_at: null,
                  reactions: {},
                }
              : m
          )
        );
      })
      .on(
        'broadcast',
        { event: 'message_moderation_removed' },
        ({ payload }) => {
          const data = payload as { messageId?: string; content?: string } | null;
          if (!data?.messageId) return;
          const msgId = data.messageId;
          const removedText = data.content || MODERATION_REMOVED_MESSAGE;
          purgedMessageIdsRef.current.add(msgId);
          setSafeVerifiedPhotoIds((prev) => {
            if (!(msgId in prev)) return prev;
            const next = { ...prev };
            delete next[msgId];
            return next;
          });
          setPhotoScanStatusByMsgId((prev) => {
            if (!(msgId in prev)) return prev;
            const next = { ...prev };
            delete next[msgId];
            return next;
          });
          void deleteCachedMedia(uid, msgId);
          setLocalReactionsMap((prev) => {
            if (!(msgId in prev)) return prev;
            const nextMap = { ...prev };
            delete nextMap[msgId];
            writeLocalReactionsMap(uid, nextMap);
            return nextMap;
          });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    is_deleted: true,
                    content: removedText,
                    media_url: null,
                    media_path: null,
                    media_expires_at: null,
                    reactions: {},
                  }
                : m
            )
          );
        }
      )
      .on(
        'broadcast',
        { event: 'message_moderation_safe' },
        ({ payload }) => {
          const data = payload as { messageId?: string } | null;
          if (!data?.messageId) return;
          const msgId = data.messageId;
          if (purgedMessageIdsRef.current.has(msgId)) return;
          markPhotoIdChecked(uid, msgId);
          setSafeVerifiedPhotoIds((prev) =>
            prev[msgId] ? prev : { ...prev, [msgId]: true }
          );
          setPhotoScanStatusByMsgId((prev) =>
            prev[msgId] === 'safe' ? prev : { ...prev, [msgId]: 'safe' }
          );
        }
      )
      .on(
        'broadcast',
        { event: 'message_moderation_restored' },
        ({ payload }) => {
          const data = payload as {
            messageId?: string;
            content?: string;
            mediaUrl?: string | null;
            mediaPath?: string | null;
            mediaExpiresAt?: string | null;
          } | null;
          if (!data?.messageId) return;
          const restoredId = data.messageId;
          purgedMessageIdsRef.current.delete(restoredId);
          markPhotoIdChecked(uid, restoredId);
          setSafeVerifiedPhotoIds((prev) => ({ ...prev, [restoredId]: true }));
          setPhotoScanStatusByMsgId((prev) => ({
            ...prev,
            [restoredId]: 'safe',
          }));
          setMessages((prev) =>
            prev.map((m) =>
              m.id === restoredId
                ? {
                    ...m,
                    is_deleted: false,
                    content: data.content ?? '',
                    media_url: data.mediaUrl ?? m.media_url ?? null,
                    media_path: data.mediaPath ?? m.media_path ?? null,
                    media_expires_at:
                      data.mediaExpiresAt ?? m.media_expires_at ?? null,
                  }
                : m
            )
          );
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          typingChannelRef.current = channel;
        }
      });

    return () => {
      if (expiryTimer !== null) {
        window.clearTimeout(expiryTimer);
      }
      if (typingChannelRef.current === channel) {
        typingChannelRef.current = null;
      }
      setTypingByRoom((prev) => {
        if (!prev[roomId]) return prev;
        return { ...prev, [roomId]: false };
      });
      void supabase.removeChannel(channel);
    };
  }, [currentUser?.id, activeChatPeerId, isVerifiedForPresence, schemaMissing]);

  const syncPresenceLiveInteraction = useCallback(
    (
      peerId: string | null,
      kind: 'typing' | 'recording_voice' | null
    ) => {
      const user = currentUserRef.current;
      const ch = presenceChannelRef.current;
      if (!user || !ch) return;

      const nextActivity =
        peerId && kind
          ? {
              peerId,
              kind,
              updatedAt: new Date().toISOString(),
            }
          : null;

      const prev = liveChatActivityRef.current;
      if (!prev && !nextActivity) return;
      if (
        prev &&
        nextActivity &&
        prev.peerId === nextActivity.peerId &&
        prev.kind === nextActivity.kind &&
        Date.now() - new Date(prev.updatedAt).getTime() < 3500
      ) {
        return;
      }

      liveChatActivityRef.current = nextActivity;
      const activeCall = activeCallSessionRef.current;
      void Promise.resolve(
        ch.track({
          user_id: user.id,
          device_id: getOrCreateBrowserDeviceId(),
          online_at: new Date().toISOString(),
          active_call: activeCall
            ? {
                callId: activeCall.callId,
                callerId:
                  activeCall.direction === 'outgoing'
                    ? user.id
                    : activeCall.peer.id,
                peerId:
                  activeCall.direction === 'outgoing'
                    ? activeCall.peer.id
                    : user.id,
                callType: activeCall.callType,
                phase: activeCall.phase,
                startedAt: new Date().toISOString(),
              }
            : null,
          live_activity: nextActivity,
        })
      ).catch(() => undefined);
    },
    []
  );

  const emitTypingActivity = useCallback(
    (isTyping: boolean) => {
      const ch = typingChannelRef.current;
      if (ch && currentUser) {
        void ch.track({
          user_id: currentUser.id,
          is_typing: isTyping,
          updated_at: Date.now(),
        });
      }
      if (isTyping) {
        // Never overwrite an active voice note recording indicator with typing
        if (liveChatActivityRef.current?.kind !== 'recording_voice') {
          syncPresenceLiveInteraction(activeChatPeerIdRef.current, 'typing');
        }
      } else if (liveChatActivityRef.current?.kind === 'typing') {
        syncPresenceLiveInteraction(null, null);
      }
    },
    [currentUser, syncPresenceLiveInteraction]
  );

  const emitVoiceRecordingActivity = useCallback(
    (isRecording: boolean) => {
      if (isRecording) {
        syncPresenceLiveInteraction(
          activeChatPeerIdRef.current,
          'recording_voice'
        );
      } else if (liveChatActivityRef.current?.kind === 'recording_voice') {
        syncPresenceLiveInteraction(null, null);
      }
    },
    [syncPresenceLiveInteraction]
  );

  useEffect(() => {
    if (liveChatActivityRef.current) {
      syncPresenceLiveInteraction(null, null);
    }
  }, [activeChatPeerId, syncPresenceLiveInteraction]);

  // Global Incoming Call Inbox Listener (works regardless of which tab/chat is currently open)
  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence || schemaMissing) {
      return;
    }

    let disposed = false;
    let resubscribeTimer: number | null = null;
    const uid = currentUser.id;
    const inboxChannel = supabase.channel(`call-inbox:${uid}`, {
      config: { broadcast: { self: false } },
    });

    inboxChannel
      .on('broadcast', { event: 'incoming_call' }, ({ payload }) => {
        const data = payload as Partial<IncomingCallInvitePayload> | null;
        if (!data?.callId || !data?.callerId || data.callerId === uid) return;
        if (emergencyKillSwitchRef.current) {
          return;
        }
        // Prevent late delayed re-broadcasts from resurrecting already-ended/declined calls!
        if (dismissedCallIdsRef.current.has(data.callId)) {
          return;
        }
        if (
          typeof data.sentAt === 'number' &&
          Number.isFinite(data.sentAt) &&
          Date.now() - data.sentAt > 65_000
        ) {
          return;
        }

        const matchedCaller = profilesRef.current.find(
          (p) => p.id === data.callerId
        );
        const nowIso = new Date().toISOString();
        const callerProfile: FamilyProfile =
          matchedCaller ||
          normalizeProfile({
            id: data.callerId,
            full_name: data.callerName || 'Family Member',
            email: null,
            phone: null,
            avatar_url: data.callerAvatar || null,
            family_relation: data.callerRelation || 'Family Member',
            custom_title: data.callerCustomTitle ?? null,
            role: 'member',
            verification_status: 'verified',
            is_admin: false,
            is_blocked: false,
            created_at: nowIso,
            updated_at: nowIso,
          });

        const targetRoom =
          data.roomId || getChatRoomId(data.callerId, uid);
        const existingCall = activeCallSessionRef.current;

        if (
          callerProfile.is_blocked ||
          callerProfile.is_permanently_blocked
        ) {
          if (existingCall && existingCall.callId !== data.callId) {
            sendOneShotCallRoomSignal(data.callId, data.callerId, 'busy', {
              receiverId: uid,
            });
          }
          return;
        }

        if (existingCall) {
          if (existingCall.callId === data.callId) {
            return; // Ignore periodic ringing re-broadcast for same active call
          }

          const currentWaiting = waitingCallRef.current;
          if (currentWaiting && currentWaiting.callId === data.callId) {
            return; // Ignore periodic ringing re-broadcast for same waiting call
          }

          if (currentWaiting) {
            // A 3rd caller arrived while waiting slot is already occupied -> reply busy immediately
            sendOneShotCallRoomSignal(data.callId, data.callerId, 'busy', {
              receiverId: uid,
            });
            return;
          }

          // Store single 1-to-1 waiting banner & notify 2nd caller with call_waiting
          const nextWaiting: WaitingCallSession = {
            callId: data.callId,
            roomId: targetRoom,
            peer: callerProfile,
            callType: data.callType === 'voice' ? 'voice' : 'video',
            receivedAt: Date.now(),
          };
          waitingCallRef.current = nextWaiting;
          setWaitingCall(nextWaiting);

          sendOneShotCallRoomSignal(data.callId, data.callerId, 'call_waiting', {
            receiverId: uid,
          });
          return;
        }

        activeCallLocalStreamRef.current = null;
        const nextSession: ActiveCallSession = {
          callId: data.callId,
          roomId: targetRoom,
          peer: callerProfile,
          callType: data.callType === 'voice' ? 'voice' : 'video',
          direction: 'incoming',
          phase: 'incoming_ringing',
        };
        activeCallSessionRef.current = nextSession;
        setActiveCallSession(nextSession);
      })
      .on('broadcast', { event: 'call_signal' }, ({ payload }) => {
        const data = payload as Record<string, unknown> | null;
        if (!data || typeof data.callId !== 'string') return;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(CALL_INBOX_SIGNAL_EVENT, { detail: data })
          );
        }
      })
      .on('broadcast', { event: 'cancel_call' }, ({ payload }) => {
        const data = payload as { callId?: string; reason?: string } | null;
        if (!data?.callId) return;
        rememberDismissedCallId(data.callId);
        polledCallIdsRef.current.delete(data.callId);
        void dismissCallNotificationInSw(data.callId);

        const waiting = waitingCallRef.current;
        if (waiting && waiting.callId === data.callId) {
          waitingCallRef.current = null;
          setWaitingCall(null);
          if (data.reason === 'missed' || data.reason === 'cancelled') {
            void sendAutoReplyToPeerRef.current(waiting.peer.id, {
              callId: data.callId,
              reason: data.reason === 'missed' ? 'missed' : 'cancelled',
            });
          }
          showToast(
            data.reason === 'missed'
              ? `Missed ${waiting.callType} call from ${waiting.peer.full_name}.`
              : `${waiting.peer.full_name} cancelled the call.`
          );
          return;
        }

        const curr = activeCallSessionRef.current;
        if (
          curr &&
          curr.callId === data.callId &&
          curr.phase === 'incoming_ringing'
        ) {
          const missedCallerId = curr.peer.id;
          activeCallLocalStreamRef.current = null;
          activeCallSessionRef.current = null;
          setAutoAcceptCallId((prev) => (prev === data.callId ? null : prev));
          setActiveCallSession(null);
          if (data.reason === 'missed' || data.reason === 'cancelled') {
            void sendAutoReplyToPeerRef.current(missedCallerId, {
              callId: data.callId,
              reason: data.reason === 'missed' ? 'missed' : 'cancelled',
            });
          }
          showToast(
            data.reason === 'missed'
              ? `Missed ${curr.callType} call from ${curr.peer.full_name}.`
              : `${curr.peer.full_name} cancelled the call.`
          );
        }
      })
      .subscribe((status) => {
        if (disposed) return;
        if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          void reconnectSupabaseRealtime();
          if (resubscribeTimer === null) {
            resubscribeTimer = window.setTimeout(() => {
              resubscribeTimer = null;
              if (!disposed) {
                setCallInboxRetryKey((k) => k + 1);
              }
            }, 2200);
          }
        }
      });

    return () => {
      disposed = true;
      if (resubscribeTimer !== null) {
        window.clearTimeout(resubscribeTimer);
      }
      void supabase.removeChannel(inboxChannel);
    };
  }, [
    currentUser?.id,
    isVerifiedForPresence,
    schemaMissing,
    showToast,
    callInboxRetryKey,
    rememberDismissedCallId,
    sendOneShotCallRoomSignal,
  ]);

  // Persist activeTab & activeChatPeerId in sessionStorage + URL (?chat=) so Android Gallery/Camera return restores exact chat
  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence) return;
    try {
      window.sessionStorage.setItem(NAV_UID_KEY, currentUser.id);
      window.sessionStorage.setItem(NAV_TAB_KEY, activeTab);
      if (activeChatPeerId) {
        window.sessionStorage.setItem(NAV_CHAT_KEY, activeChatPeerId);
        const url = new URL(window.location.href);
        if (url.searchParams.get('chat') !== activeChatPeerId) {
          url.searchParams.delete('tab');
          url.searchParams.set('chat', activeChatPeerId);
          window.history.replaceState({}, '', `${url.pathname}${url.search}`);
        }
      } else {
        window.sessionStorage.removeItem(NAV_CHAT_KEY);
        const url = new URL(window.location.href);
        if (url.searchParams.has('chat') || url.searchParams.has('tab')) {
          url.searchParams.delete('chat');
          url.searchParams.delete('tab');
          window.history.replaceState({}, '', `${url.pathname}${url.search}`);
        }
      }
    } catch {
      // ignore storage/history errors
    }
  }, [currentUser?.id, isVerifiedForPresence, activeTab, activeChatPeerId]);

  const sendImmediateCallRejectSignal = useCallback(
    (senderId: string, callId: string) => {
      const uid = currentUserRef.current?.id;
      if (!callId) return;
      rememberDismissedCallId(callId);
      void markNativeCallDismissed(callId);
      polledCallIdsRef.current.delete(callId);
      void syncCallsTableRow('update', { callId, status: 'rejected' });
      void dismissCallNotificationInSw(callId);

      const curr = activeCallSessionRef.current;
      if (curr && curr.callId === callId) {
        stopMediaStream(activeCallLocalStreamRef.current);
        activeCallLocalStreamRef.current = null;
        activeCallSessionRef.current = null;
        setAutoAcceptCallId((prev) => (prev === callId ? null : prev));
        setActiveCallSession(null);
      }

      if (!uid || !senderId) return;
      sendOneShotCallRoomSignal(callId, senderId, 'reject', {
        receiverId: uid,
        reason: 'declined',
      });
      void sendAutoReplyToPeerRef.current(senderId, {
        callId,
        reason: 'declined',
      });
    },
    [rememberDismissedCallId, sendOneShotCallRoomSignal, syncCallsTableRow]
  );

  const activateIncomingCallFromNotification = useCallback(
    (params: {
      callId: string;
      senderId: string | null;
      callType: CallKind;
      autoAccept: boolean;
      callerName?: string | null;
      callerAvatar?: string | null;
    }) => {
      const uid = currentUserRef.current?.id;
      if (!uid || !params.callId) return;
      if (emergencyKillSwitchRef.current) {
        showToast('Emergency Kill Switch is active. Voice & video calls are paused.');
        return;
      }

      void dismissCallNotificationInSw(params.callId);

      if (params.senderId && !chatFreezeEnabledRef.current) {
        setActiveTab('chats');
        setActiveChatPeerId(params.senderId);
      }

      const existingCall = activeCallSessionRef.current;
      if (existingCall) {
        if (existingCall.callId === params.callId && params.autoAccept) {
          setAutoAcceptCallId(params.callId);
          return;
        }
        if (
          existingCall.callId !== params.callId &&
          !waitingCallRef.current &&
          params.senderId
        ) {
          const matchedWaitCaller = profilesRef.current.find(
            (p) => p.id === params.senderId
          );
          const nowWaitIso = new Date().toISOString();
          const waitCallerProfile: FamilyProfile =
            matchedWaitCaller ||
            normalizeProfile({
              id: params.senderId,
              full_name:
                (params.callerName && params.callerName.trim()) ||
                'Family Member',
              email: null,
              phone: null,
              avatar_url: params.callerAvatar || null,
              family_relation: 'Family Member',
              custom_title: null,
              role: 'member',
              verification_status: 'verified',
              is_admin: false,
              is_blocked: false,
              created_at: nowWaitIso,
              updated_at: nowWaitIso,
            });
          if (
            !waitCallerProfile.is_blocked &&
            !waitCallerProfile.is_permanently_blocked
          ) {
            const nextWaiting: WaitingCallSession = {
              callId: params.callId,
              roomId: getChatRoomId(waitCallerProfile.id, uid),
              peer: waitCallerProfile,
              callType: params.callType,
              receivedAt: Date.now(),
            };
            waitingCallRef.current = nextWaiting;
            setWaitingCall(nextWaiting);
          }
        }
        return;
      }

      const targetPeerId = params.senderId;
      if (!targetPeerId) return;

      const matchedCaller = profilesRef.current.find(
        (p) => p.id === targetPeerId
      );
      const nowIso = new Date().toISOString();
      const callerProfile: FamilyProfile =
        matchedCaller ||
        normalizeProfile({
          id: targetPeerId,
          full_name:
            (params.callerName && params.callerName.trim()) || 'Family Member',
          email: null,
          phone: null,
          avatar_url: params.callerAvatar || null,
          family_relation: 'Family Member',
          custom_title: null,
          role: 'member',
          verification_status: 'verified',
          is_admin: false,
          is_blocked: false,
          created_at: nowIso,
          updated_at: nowIso,
        });

      if (
        callerProfile.is_blocked ||
        callerProfile.is_permanently_blocked
      ) {
        return;
      }

      activeCallLocalStreamRef.current = null;
      if (params.autoAccept) {
        setAutoAcceptCallId(params.callId);
      }
      setActiveCallSession({
        callId: params.callId,
        roomId: getChatRoomId(callerProfile.id, uid),
        peer: callerProfile,
        callType: params.callType,
        direction: 'incoming',
        phase: 'incoming_ringing',
      });
    },
    [showToast]
  );

  const sendImmediateCallRejectSignalRef = useRef(sendImmediateCallRejectSignal);
  sendImmediateCallRejectSignalRef.current = sendImmediateCallRejectSignal;
  const activateIncomingCallFromNotificationRef = useRef(
    activateIncomingCallFromNotification
  );
  activateIncomingCallFromNotificationRef.current =
    activateIncomingCallFromNotification;

  // Capture notification deep links (?chat=<peerId>, ?tab=requests, ?openModal=safe-checkin, ?incomingCallId=...&callAction=accept|reject) + Service Worker click routing
  useEffect(() => {
    const cleanSafeCheckInQueryParams = () => {
      try {
        const cleanedUrl = new URL(window.location.href);
        if (
          cleanedUrl.searchParams.has('openModal') ||
          cleanedUrl.searchParams.get('tab') === 'family' ||
          cleanedUrl.searchParams.get('tab') === 'mine'
        ) {
          cleanedUrl.searchParams.delete('openModal');
          if (
            cleanedUrl.searchParams.get('tab') === 'family' ||
            cleanedUrl.searchParams.get('tab') === 'mine'
          ) {
            cleanedUrl.searchParams.delete('tab');
          }
          window.history.replaceState(
            {},
            '',
            `${cleanedUrl.pathname}${cleanedUrl.search}`
          );
        }
      } catch {
        // ignore history errors
      }
    };

    const openSafeCheckInFromDeepLink = (rawUrlOrTab?: string | null) => {
      let resolvedTab: 'mine' | 'family' = 'family';
      if (rawUrlOrTab) {
        if (rawUrlOrTab === 'mine') {
          resolvedTab = 'mine';
        } else if (rawUrlOrTab.includes('?')) {
          try {
            const parsed = new URL(rawUrlOrTab, window.location.origin);
            if (parsed.searchParams.get('tab') === 'mine') {
              resolvedTab = 'mine';
            }
          } catch {
            // default to family tab
          }
        }
      }
      setSafeCheckInPreselectedGuardianId(null);
      setSafeCheckInAutoOpenCamera(false);
      setSafeCheckInInitialTab(resolvedTab);
      setSafeCheckInModalOpen(true);
      cleanSafeCheckInQueryParams();
      void fetchSafeCheckIns();
    };
    openSafeCheckInDeepLinkRef.current = openSafeCheckInFromDeepLink;

    const params = new URLSearchParams(window.location.search);
    const chatParam = params.get('chat');
    const tabParam = params.get('tab');
    const sosParam = params.get('sos');
    const openModalParam = params.get('openModal');
    const incomingCallIdParam =
      params.get('incomingCallId') || params.get('call');
    const callTypeParam: CallKind =
      params.get('callType') === 'voice' ? 'voice' : 'video';
    const callActionParam = params.get('callAction');

    if (incomingCallIdParam) {
      const resolvedAction: 'ring' | 'accept' | 'reject' =
        callActionParam === 'accept'
          ? 'accept'
          : callActionParam === 'reject'
            ? 'reject'
            : 'ring';
      pendingCallActionRef.current = {
        callId: incomingCallIdParam,
        senderId: chatParam,
        callType: callTypeParam,
        action: resolvedAction,
        callerName: params.get('callerName'),
        callerAvatar: params.get('callerAvatar'),
      };
      window.dispatchEvent(new Event('fdc:dismiss-splash'));
      try {
        const cleanedUrl = new URL(window.location.href);
        cleanedUrl.searchParams.delete('incomingCallId');
        cleanedUrl.searchParams.delete('call');
        cleanedUrl.searchParams.delete('callType');
        cleanedUrl.searchParams.delete('callAction');
        cleanedUrl.searchParams.delete('callerName');
        cleanedUrl.searchParams.delete('callerAvatar');
        window.history.replaceState(
          {},
          '',
          `${cleanedUrl.pathname}${cleanedUrl.search}`
        );
      } catch {
        // ignore history errors
      }
    }

    if (openModalParam === 'safe-checkin') {
      openSafeCheckInFromDeepLink(tabParam === 'mine' ? 'mine' : 'family');
    } else if (sosParam) {
      setSettingsInitialTab('sos_alerts');
      setSettingsModalOpen(true);
    } else if (chatParam || tabParam === 'requests' || tabParam === 'chats') {
      pendingNavTargetRef.current = {
        chatPeerId: chatParam,
        tab: tabParam === 'requests' ? 'requests' : chatParam ? 'chats' : null,
      };
    }

    const handleForegroundSafeCheckInClick = (event: Event) => {
      const detail = (
        event as CustomEvent<{ url?: string; tab?: string; type?: string }>
      ).detail;
      openSafeCheckInFromDeepLink(detail?.tab || detail?.url || 'family');
    };
    window.addEventListener(
      'fdc:open-safe-checkin',
      handleForegroundSafeCheckInClick
    );

    let hasSafeServiceWorker = false;
    try {
      hasSafeServiceWorker =
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        Boolean(navigator.serviceWorker) &&
        !isNativeCapacitorPlatform();
    } catch {
      hasSafeServiceWorker = false;
    }

    if (hasSafeServiceWorker) {
      const handleSwMessage = (event: MessageEvent) => {
        const payload = event.data as
          | {
              type?: string;
              action?: string;
              chatPeerId?: string | null;
              senderId?: string | null;
              tab?: string | null;
              url?: string | null;
              eventType?: string | null;
              alertId?: string | null;
              callId?: string | null;
              callType?: string | null;
            }
          | undefined;

        if (payload?.type === 'CALL_NOTIFICATION_ACTION') {
          const notifCallId = payload.callId || '';
          const notifSenderId = payload.senderId || null;
          const notifCallType: CallKind =
            payload.callType === 'voice' ? 'voice' : 'video';

          if (payload.action === 'reject_call') {
            if (currentUserRef.current && notifCallId) {
              sendImmediateCallRejectSignalRef.current(
                notifSenderId || '',
                notifCallId
              );
            } else if (notifCallId) {
              pendingCallActionRef.current = {
                callId: notifCallId,
                senderId: notifSenderId,
                callType: notifCallType,
                action: 'reject',
              };
            }
            return;
          }

          if (payload.action === 'accept_call') {
            if (currentUserRef.current && notifCallId) {
              activateIncomingCallFromNotificationRef.current({
                callId: notifCallId,
                senderId: notifSenderId,
                callType: notifCallType,
                autoAccept: true,
              });
            } else if (notifCallId) {
              pendingCallActionRef.current = {
                callId: notifCallId,
                senderId: notifSenderId,
                callType: notifCallType,
                action: 'accept',
              };
            }
            return;
          }
        }

        if (
          payload?.type === 'OPEN_SAFE_CHECKIN_NOTIFICATION' ||
          payload?.eventType === 'safe_checkin' ||
          (typeof payload?.url === 'string' &&
            payload.url.includes('openModal=safe-checkin'))
        ) {
          openSafeCheckInFromDeepLink(payload?.url || payload?.tab || 'family');
          return;
        }

        if (payload?.type === 'OPEN_CHAT_NOTIFICATION') {
          if (payload.eventType === 'sos_emergency') {
            if (payload.senderId && payload.senderId === currentUserRef.current?.id) {
              setSosModalOpen(true);
            } else {
              setSettingsInitialTab('sos_alerts');
              setSettingsModalOpen(true);
            }
            return;
          }

          const resolvedPeerId =
            payload.chatPeerId || payload.senderId || null;
          const resolvedTab: HomeTab | null =
            payload.tab === 'requests' || payload.eventType === 'chat_request'
              ? 'requests'
              : resolvedPeerId
                ? 'chats'
                : null;

          pendingNavTargetRef.current = {
            chatPeerId: resolvedPeerId,
            tab: resolvedTab,
          };
          if (chatFreezeEnabledRef.current) {
            pendingNavTargetRef.current = null;
          } else if (resolvedTab === 'requests') {
            setActiveTab('requests');
            setActiveChatPeerId(null);
            pendingNavTargetRef.current = null;
          } else if (resolvedPeerId) {
            setActiveTab('chats');
            setActiveChatPeerId(resolvedPeerId);
            pendingNavTargetRef.current = null;
          }
        }
      };

      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => {
        window.removeEventListener(
          'fdc:open-safe-checkin',
          handleForegroundSafeCheckInClick
        );
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      };
    }

    return () => {
      window.removeEventListener(
        'fdc:open-safe-checkin',
        handleForegroundSafeCheckInClick
      );
    };
  }, [fetchSafeCheckIns]);

  // Capture browser PWA beforeinstallprompt & standalone display-mode status
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (isNativeCapacitorPlatform()) {
        setIsStandalonePwa(true);
        return;
      }

      const standaloneQuery =
        typeof window.matchMedia === 'function'
          ? window.matchMedia('(display-mode: standalone)')
          : null;
      const syncStandalone = () => {
        try {
          setIsStandalonePwa(
            Boolean(
              standaloneQuery?.matches ||
                (window.navigator as unknown as { standalone?: boolean })
                  ?.standalone === true
            )
          );
        } catch {
          setIsStandalonePwa(false);
        }
      };
      syncStandalone();

      const handleBeforeInstallPrompt = (event: Event) => {
        event.preventDefault();
        const promptEvt = event as unknown as {
          prompt?: () => Promise<void>;
          userChoice?: Promise<{
            outcome: 'accepted' | 'dismissed';
            platform: string;
          }>;
        };
        if (typeof promptEvt?.prompt === 'function' && promptEvt.userChoice) {
          setDeferredInstallPrompt({
            prompt: () => promptEvt.prompt!(),
            userChoice: promptEvt.userChoice,
          });
        }
      };

      const handleAppInstalled = () => {
        setIsStandalonePwa(true);
        setDeferredInstallPrompt(null);
      };

      window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', handleAppInstalled);
      standaloneQuery?.addEventListener?.('change', syncStandalone);

      return () => {
        window.removeEventListener(
          'beforeinstallprompt',
          handleBeforeInstallPrompt
        );
        window.removeEventListener('appinstalled', handleAppInstalled);
        standaloneQuery?.removeEventListener?.('change', syncStandalone);
      };
    } catch {
      return undefined;
    }
  }, []);

  const handleTriggerInstallApp = useCallback(async (): Promise<boolean> => {
    if (!deferredInstallPrompt) return false;
    try {
      await deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsStandalonePwa(true);
        setDeferredInstallPrompt(null);
        return true;
      }
    } catch {
      // Ignore user cancellation or browser prompt error
    }
    return false;
  }, [deferredInstallPrompt]);

  // Sync existing FCM push token + subscribe foreground alerts when unlocked
  useEffect(() => {
    try {
      setPushStatus(getPushPermissionState());
    } catch {
      setPushStatus('unsupported');
    }
    if (!currentUser || !isVerifiedForPresence) return;

    void syncExistingPushTokenIfGranted(currentUser.id)
      .then(async () => {
        if (isNativeAndroidApk()) {
          const nextPerm = await getNativeAndroidPushPermissionStatus();
          setPushStatus(nextPerm);
        }
      })
      .catch(() => undefined);

    let unsubscribeForeground: () => void = () => undefined;
    try {
      unsubscribeForeground = subscribeForegroundPushMessages((payload) => {
        const data = payload.data || {};
        const senderId = data.senderId || data.chatPeerId;
        const eventType = data.eventType;
        const title =
          payload.notification?.title || data.title || 'Family Deen Chat';
        const body =
          payload.notification?.body || data.body || 'New family activity';

        if (eventType === 'call' && senderId) {
          if (!activeCallSessionRef.current) {
            showToast(`${title}: ${body}`);
          }
          return;
        }

        if (eventType === 'safe_checkin') {
          void fetchSafeCheckIns();
          if (data.urgentAlarm === 'true') {
            playSafeCheckChime('overdue');
          } else {
            const isReliefOutcome =
              title.includes('Is Safe') ||
              title.includes('Arrival') ||
              title.includes('Reached Destination');
            const stagePrefix = title.includes('Reached Destination') ||
              title.includes('Arrival')
              ? 'done'
              : isReliefOutcome
                ? 'safe'
                : 'start';
            const dedupKey = `${stagePrefix}:${data.alertId || senderId || 'check'}`;
            const lastTs = safeCheckChimeRecentAtRef.current.get(dedupKey) || 0;
            const nowTs = Date.now();
            if (nowTs - lastTs >= 12_000) {
              safeCheckChimeRecentAtRef.current.set(dedupKey, nowTs);
              playSafeCheckChime(isReliefOutcome ? 'safe' : 'checkin');
            }
          }
          showToast(`${title}: ${body}`);
          return;
        }

        const pushMessageId =
          typeof data.messageId === 'string' ? data.messageId.trim() : '';

        if (
          (eventType === 'message' || Boolean(pushMessageId)) &&
          currentUserRef.current?.id
        ) {
          void acknowledgePendingMessagesDelivered({
            userId: currentUserRef.current.id,
            messageId: pushMessageId || null,
          });
        }

        if (
          eventType !== 'sos_emergency' &&
          senderId &&
          activeChatPeerIdRef.current === senderId &&
          document.visibilityState === 'visible'
        ) {
          if (pushMessageId) {
            claimMessageNotificationId(pushMessageId);
          }
          return;
        }

        if (eventType === 'message' && pushMessageId) {
          if (!claimMessageNotificationId(pushMessageId)) {
            return;
          }
        }
        showToast(`${title}: ${body}`);
      });
    } catch {
      unsubscribeForeground = () => undefined;
    }

    let unsubscribeNativeTap: () => void = () => undefined;
    let tapCancelled = false;
    if (isNativeAndroidApk()) {
      void subscribeNativeAndroidPushEvents({
        onNotificationTapped: (nativePayload) => {
          if (tapCancelled) return;
          const data = nativePayload.data || {};
          const eventType = data.eventType || '';
          const senderId = data.senderId || data.chatPeerId || null;
          const tapMessageId =
            typeof data.messageId === 'string' ? data.messageId.trim() : '';
          if (
            (eventType === 'message' || Boolean(tapMessageId)) &&
            currentUserRef.current?.id
          ) {
            void acknowledgePendingMessagesDelivered({
              userId: currentUserRef.current.id,
              messageId: tapMessageId || null,
            });
          }
          const callId = data.callId || '';
          const callType: CallKind = data.callType === 'voice' ? 'voice' : 'video';

          if (eventType === 'call' && callId && senderId) {
            activateIncomingCallFromNotificationRef.current({
              callId,
              senderId,
              callType,
              autoAccept: false,
            });
            return;
          }

          if (
            eventType === 'safe_checkin' ||
            (typeof data.url === 'string' &&
              data.url.includes('openModal=safe-checkin'))
          ) {
            window.dispatchEvent(
              new CustomEvent('fdc:open-safe-checkin', {
                detail: { url: data.url, tab: data.tab || 'family' },
              })
            );
            return;
          }

          if (eventType === 'sos_emergency') {
            if (senderId && senderId === currentUserRef.current?.id) {
              setSosModalOpen(true);
            } else {
              setSettingsInitialTab('sos_alerts');
              setSettingsModalOpen(true);
            }
            return;
          }

          if (chatFreezeEnabledRef.current) {
            // Silent anti-tamper guard: keep chat list locked on message/request push tap
          } else if (data.tab === 'requests' || eventType === 'chat_request') {
            setActiveTab('requests');
            setActiveChatPeerId(null);
          } else if (senderId) {
            setActiveTab('chats');
            setActiveChatPeerId(senderId);
          }
        },
      })
        .then((cleanup) => {
          if (tapCancelled) {
            cleanup();
          } else {
            unsubscribeNativeTap = cleanup;
          }
        })
        .catch(() => undefined);
    }

    return () => {
      tapCancelled = true;
      try {
        unsubscribeNativeTap();
      } catch {
        // ignore cleanup error
      }
      try {
        unsubscribeForeground();
      } catch {
        // ignore cleanup error
      }
    };
  }, [currentUser?.id, isVerifiedForPresence, showToast]);

  const handleEnablePushNotifications = useCallback(async () => {
    if (!currentUser) return;
    setEnablingPush(true);
    try {
      const result = await enablePushNotificationsForUser(currentUser.id);
      setPushStatus(result.permission);
      showToast(result.message);
    } catch {
      setPushStatus('unsupported');
      showToast('Push notifications are unavailable on this build.');
    } finally {
      setEnablingPush(false);
    }
  }, [currentUser, showToast]);

  // Derived lists
  const latestVideoByRequestId = useMemo(() => {
    const map = new Map<string, VerificationVideoRecord>();
    const now = Date.now();
    for (const v of verificationVideos) {
      if (!v.request_id) continue;
      if (v.status === 'approved' || v.status === 'rejected') continue;
      if (new Date(v.expires_at).getTime() <= now) continue;
      if (!map.has(v.request_id)) {
        map.set(v.request_id, v);
      }
    }
    return map;
  }, [verificationVideos]);

  const incomingRequests = useMemo(() => {
    if (!currentUser) return [];
    const now = Date.now();
    return requests.filter((r) => {
      if (
        r.receiver_id === currentUser.id &&
        (r.status === 'pending' ||
          r.status === 'video_requested' ||
          r.status === 'verification_required')
      ) {
        return true;
      }

      if (
        r.status === 'accepted' &&
        (r.sender_id === currentUser.id || r.receiver_id === currentUser.id)
      ) {
        const matchedVid = latestVideoByRequestId.get(r.id);
        const dismissedIso = recheckDismissedMap[r.id];
        const dismissedMs = dismissedIso ? Date.parse(dismissedIso) : 0;
        const reqUpdatedMs = r.updated_at ? Date.parse(r.updated_at) : 0;
        const matchedCreatedMs = matchedVid?.created_at
          ? Date.parse(matchedVid.created_at)
          : 0;
        const hasNewDbClipUrl = Boolean(
          r.request_video_url || r.verification_video_url
        );

        const alreadyDismissed =
          !hasNewDbClipUrl &&
          !r.video_requested &&
          Number.isFinite(dismissedMs) &&
          dismissedMs > 0 &&
          (!Number.isFinite(matchedCreatedMs) ||
            matchedCreatedMs <= dismissedMs + 2000) &&
          (!Number.isFinite(reqUpdatedMs) || reqUpdatedMs <= dismissedMs + 2000);

        if (alreadyDismissed) return false;

        const clipUrl =
          r.request_video_url ||
          r.verification_video_url ||
          matchedVid?.video_url ||
          null;
        const clipExpiresAt =
          r.verification_expires_at || matchedVid?.expires_at || null;
        const hasValidClip = Boolean(
          clipUrl &&
            (!clipExpiresAt || new Date(clipExpiresAt).getTime() > now)
        );
        const isAwaitingMyRecheck =
          r.video_requested === true && Boolean(recheckRequestedByMeMap[r.id]);

        const clipIsForMeToReview =
          hasValidClip &&
          (matchedVid
            ? matchedVid.user_id !== currentUser.id
            : !recheckUploadedByMeMap[r.id] &&
              (Boolean(recheckRequestedByMeMap[r.id]) ||
                r.receiver_id === currentUser.id));

        return isAwaitingMyRecheck || clipIsForMeToReview;
      }

      return false;
    });
  }, [
    requests,
    currentUser,
    latestVideoByRequestId,
    recheckRequestedByMeMap,
    recheckUploadedByMeMap,
    recheckDismissedMap,
  ]);

  const outgoingVerificationNeeded = useMemo(() => {
    if (!currentUser) return [];
    return requests.filter((r) => {
      if (
        r.sender_id === currentUser.id &&
        r.status !== 'accepted' &&
        r.status !== 'rejected' &&
        r.status !== 'blocked' &&
        (r.video_requested === true ||
          r.status === 'video_requested' ||
          r.status === 'verification_required')
      ) {
        return true;
      }
      if (
        r.status === 'accepted' &&
        r.video_requested === true &&
        (r.sender_id === currentUser.id || r.receiver_id === currentUser.id)
      ) {
        if (recheckRequestedByMeMap[r.id]) return false;
        return (
          Boolean(recheckAskedOfMeMap[r.id]) || r.sender_id === currentUser.id
        );
      }
      return false;
    });
  }, [requests, currentUser, recheckRequestedByMeMap, recheckAskedOfMeMap]);

  const outgoingPendingRequests = useMemo(() => {
    if (!currentUser) return [];
    return requests.filter(
      (r) =>
        r.sender_id === currentUser.id &&
        r.status === 'pending' &&
        !r.video_requested
    );
  }, [requests, currentUser]);

  const requestsTabBadgeCount =
    incomingRequests.length + outgoingVerificationNeeded.length;

  const hiddenMessageIdSet = useMemo(
    () => new Set(hiddenMessageIds),
    [hiddenMessageIds]
  );

  const mergedMessages = useMemo(
    () => mergeLiveAndRestoredMessages(messages, restoredMessages),
    [messages, restoredMessages]
  );

  const acceptedChats = useMemo(() => {
    const built = buildAcceptedChatsList(
      currentUser,
      requests,
      mergedMessages,
      searchQuery,
      hiddenMessageIdSet,
      clearedChatsMap
    );
    if (built.length > 0) return built;
    if (requests.length === 0 && cachedAcceptedChats.length > 0) {
      const q = searchQuery.trim().toLowerCase();
      return cachedAcceptedChats.filter((item) => {
        if (!q) return true;
        return (
          item.peer.full_name.toLowerCase().includes(q) ||
          (item.peer.family_relation &&
            item.peer.family_relation.toLowerCase().includes(q)) ||
          (item.peer.custom_title &&
            item.peer.custom_title.toLowerCase().includes(q))
        );
      });
    }
    return built;
  }, [
    requests,
    currentUser,
    mergedMessages,
    searchQuery,
    cachedAcceptedChats,
    hiddenMessageIdSet,
    clearedChatsMap,
  ]);

  const totalUnreadCount = useMemo(
    () => acceptedChats.reduce((sum, item) => sum + item.unreadCount, 0),
    [acceptedChats]
  );

  const activePeer = useMemo(() => {
    if (!activeChatPeerId) return null;
    const match = acceptedChats.find((c) => c.peer.id === activeChatPeerId);
    return match ? match.peer : null;
  }, [activeChatPeerId, acceptedChats]);

  // Apply deep-linked notification target once chats/requests finish loading
  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence) return;
    const pending = pendingNavTargetRef.current;
    if (!pending) return;
    if (chatFreezeEnabledRef.current) {
      pendingNavTargetRef.current = null;
      return;
    }

    if (pending.tab === 'requests') {
      setActiveTab('requests');
      setActiveChatPeerId(null);
      pendingNavTargetRef.current = null;
      return;
    }

    if (
      pending.chatPeerId &&
      acceptedChats.some((c) => c.peer.id === pending.chatPeerId)
    ) {
      setActiveTab('chats');
      setActiveChatPeerId(pending.chatPeerId);
      pendingNavTargetRef.current = null;
    }
  }, [currentUser, isVerifiedForPresence, acceptedChats]);

  // Hydrate user-scoped Family Chat List Lock (localStorage + IndexedDB dual persistence)
  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      setChatFreezeEnabled(false);
      return;
    }
    let cancelled = false;
    setChatFreezeEnabled(readChatFreezeEnabledSync(uid));
    void loadChatFreezeRecord(uid).then((rec) => {
      if (cancelled || !rec) return;
      setChatFreezeEnabled(Boolean(rec.enabled));
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Whenever Family Chat List Lock turns ON, return silently to the Home user list
  useEffect(() => {
    if (!chatFreezeEnabled) return;
    setActiveChatPeerId(null);
    setNewRequestModalOpen(false);
  }, [chatFreezeEnabled]);

  // Native Android IncomingCallActivity / CallStyle notification handoff (cold start + warm resume)
  useEffect(() => {
    if (!isNativeAndroidApk()) return;
    let disposed = false;

    const routeNativeCall = (payload: NativeIncomingCallPayload) => {
      if (disposed || !payload.callId) return;
      window.dispatchEvent(new Event('fdc:dismiss-splash'));

      if (currentUserRef.current && isVerifiedForPresenceRef.current) {
        if (payload.action === 'reject') {
          sendImmediateCallRejectSignalRef.current(
            payload.senderId || '',
            payload.callId
          );
        } else {
          activateIncomingCallFromNotificationRef.current({
            callId: payload.callId,
            senderId: payload.senderId,
            callType: payload.callType,
            autoAccept: payload.action === 'accept',
            callerName: payload.callerName,
            callerAvatar: payload.callerAvatar,
          });
        }
        return;
      }

      pendingCallActionRef.current = {
        callId: payload.callId,
        senderId: payload.senderId,
        callType: payload.callType,
        action: payload.action,
        callerName: payload.callerName,
        callerAvatar: payload.callerAvatar,
      };
    };

    const routeNativeSafeCheckIn = (
      payload: NativeSafeCheckInDeepLinkPayload
    ) => {
      if (disposed) return;
      window.dispatchEvent(new Event('fdc:dismiss-splash'));
      if (currentUserRef.current && isVerifiedForPresenceRef.current) {
        openSafeCheckInDeepLinkRef.current(
          payload.url || payload.tab || 'family'
        );
        return;
      }
      pendingSafeCheckInDeepLinkRef.current = payload;
    };

    const pullPendingNativeCall = () => {
      void consumePendingNativeIncomingCall().then((payload) => {
        if (payload) {
          routeNativeCall(payload);
        }
      });
      void consumePendingNativeSafeCheckInDeepLink().then((payload) => {
        if (payload) {
          routeNativeSafeCheckIn(payload);
        }
      });
    };

    pullPendingNativeCall();

    let unsubNativeEvent: () => void = () => undefined;
    void subscribeNativeIncomingCall(routeNativeCall).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unsubNativeEvent = fn;
      }
    });

    let unsubNativeSafeCheckInEvent: () => void = () => undefined;
    void subscribeNativeSafeCheckInDeepLink(routeNativeSafeCheckIn).then(
      (fn) => {
        if (disposed) {
          fn();
        } else {
          unsubNativeSafeCheckInEvent = fn;
        }
      }
    );

    let unsubAppState: () => void = () => undefined;
    void registerCapacitorAppStateChange((isActive) => {
      if (disposed || !isActive) return;
      pullPendingNativeCall();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unsubAppState = fn;
      }
    });

    return () => {
      disposed = true;
      unsubNativeEvent();
      unsubNativeSafeCheckInEvent();
      unsubAppState();
    };
  }, []);

  // Keep native killed-state call watcher synced once user session is verified
  useEffect(() => {
    if (!isNativeAndroidApk()) return;
    if (!currentUser || !isVerifiedForPresence) return;
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session?.access_token) {
        syncNativeWatcherFromAuthSession(data.session);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, isVerifiedForPresence]);

  // Execute cold-start call notification Accept/Reject/Ring actions once user & chats are ready
  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence) return;

    const dispatchPending = (pendingCall: {
      callId: string;
      senderId: string | null;
      callType: CallKind;
      action: 'ring' | 'accept' | 'reject';
      callerName?: string | null;
      callerAvatar?: string | null;
    }) => {
      if (pendingCall.action === 'reject') {
        sendImmediateCallRejectSignal(
          pendingCall.senderId || '',
          pendingCall.callId
        );
      } else {
        activateIncomingCallFromNotification({
          callId: pendingCall.callId,
          senderId: pendingCall.senderId,
          callType: pendingCall.callType,
          autoAccept: pendingCall.action === 'accept',
          callerName: pendingCall.callerName,
          callerAvatar: pendingCall.callerAvatar,
        });
      }
    };

    const pendingCall = pendingCallActionRef.current;
    if (pendingCall) {
      pendingCallActionRef.current = null;
      dispatchPending(pendingCall);
      return;
    }

    if (isNativeAndroidApk()) {
      let cancelled = false;
      const pendingSafeLink = pendingSafeCheckInDeepLinkRef.current;
      if (pendingSafeLink) {
        pendingSafeCheckInDeepLinkRef.current = null;
        window.dispatchEvent(new Event('fdc:dismiss-splash'));
        openSafeCheckInDeepLinkRef.current(
          pendingSafeLink.url || pendingSafeLink.tab || 'family'
        );
      } else {
        void consumePendingNativeSafeCheckInDeepLink().then((payload) => {
          if (cancelled || !payload) return;
          window.dispatchEvent(new Event('fdc:dismiss-splash'));
          openSafeCheckInDeepLinkRef.current(
            payload.url || payload.tab || 'family'
          );
        });
      }
      void consumePendingNativeIncomingCall().then((payload) => {
        if (cancelled || !payload) return;
        window.dispatchEvent(new Event('fdc:dismiss-splash'));
        dispatchPending(payload);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [
    currentUser,
    isVerifiedForPresence,
    sendImmediateCallRejectSignal,
    activateIncomingCallFromNotification,
  ]);

  useEffect(() => {
    if (!sessionUserId) {
      setRestoredMessages([]);
      setAutoCacheMediaEnabledState(false);
      setAutoDownloadNetworkModeState('wifi_and_mobile');
      return;
    }
    setHiddenMessageIds(readHiddenMessageIds(sessionUserId));
    setClearedChatsMap((prev) =>
      mergeClearedChatsMaps(prev, readClearedChatsMap(sessionUserId))
    );
    setLocalReactionsMap(readLocalReactionsMap(sessionUserId));
    setAutoCacheMediaEnabledState(isAutoCacheMediaEnabled(sessionUserId));
    setAutoDownloadNetworkModeState(getAutoDownloadNetworkMode(sessionUserId));

    let cancelled = false;
    void hydrateAutoDownloadPrefsFromNative(sessionUserId).then((prefs) => {
      if (!cancelled) {
        setAutoCacheMediaEnabledState(prefs.enabled);
        setAutoDownloadNetworkModeState(prefs.networkMode);
      }
    });
    void listRestoredMessages(sessionUserId).then((rows) => {
      if (!cancelled) {
        setRestoredMessages(rows.filter((r) => !isExpired24hVideoMessage(r)));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sessionUserId]);

  // Automatically resume paused/interrupted chunked media downloads when network reconnects or changes
  useEffect(() => {
    if (!autoCacheMediaEnabled || typeof window === 'undefined') return;
    const triggerResume = () => {
      if (canAutoDownloadOnCurrentNetwork(autoDownloadNetworkMode)) {
        setMediaNetworkResumeTick((t) => t + 1);
      }
    };
    window.addEventListener('online', triggerResume);
    const conn = (
      navigator as Navigator & {
        connection?: {
          addEventListener?: (type: string, cb: () => void) => void;
          removeEventListener?: (type: string, cb: () => void) => void;
        };
      }
    ).connection;
    conn?.addEventListener?.('change', triggerResume);
    return () => {
      window.removeEventListener('online', triggerResume);
      conn?.removeEventListener?.('change', triggerResume);
    };
  }, [autoCacheMediaEnabled, autoDownloadNetworkMode]);

  // Background Auto-Download hook: uses resumable 512 KB Range chunked fetch to cache
  // watermarked photos, chat videos (<= 25 MB, kept offline after 24h cloud auto-delete),
  // voice notes & PDFs (<= 5 MB) in IndexedDB when user toggle is ON.
  useEffect(() => {
    if (
      !autoCacheMediaEnabled ||
      !canAutoDownloadOnCurrentNetwork(autoDownloadNetworkMode) ||
      !currentUser ||
      currentUser.verification_status !== 'verified' ||
      currentUser.is_blocked ||
      currentUser.is_permanently_blocked
    ) {
      return;
    }

    let cancelled = false;
    const uid = currentUser.id;
    const blockedPeerIds = new Set<string>();
    for (const r of requests) {
      if (r.status === 'blocked' || r.status === 'rejected') {
        blockedPeerIds.add(
          r.sender_id === uid ? r.receiver_id : r.sender_id
        );
      }
    }
    for (const p of profiles) {
      if (p.is_blocked || p.is_permanently_blocked) {
        blockedPeerIds.add(p.id);
      }
    }

    const candidates = messages.filter((m) => {
      if (!m?.id || m.id.startsWith('temp-') || m._isUploading) return false;
      if (m.sender_id !== uid && m.receiver_id !== uid) return false;
      if (!m.media_url) return false;
      if (isDeletedMessage(m) || isModerationRemovedContent(m.content)) {
        return false;
      }
      if (hiddenMessageIdSet.has(m.id)) return false;

      const peerId = m.sender_id === uid ? m.receiver_id : m.sender_id;
      if (blockedPeerIds.has(peerId)) return false;

      const clearedIso = clearedChatsMap[peerId];
      if (clearedIso) {
        const clearedMs = new Date(clearedIso).getTime();
        const msgMs = new Date(m.created_at).getTime();
        if (Number.isFinite(clearedMs) && Number.isFinite(msgMs) && msgMs <= clearedMs) {
          return false;
        }
      }

      if (
        (m.media_expires_at &&
          new Date(m.media_expires_at).getTime() <= Date.now()) ||
        isExpired24hVideoMessage(m)
      ) {
        return false;
      }

      // 24-hour expiring broadcast media is streamed directly while active and never persisted locally
      if (
        (m.media_path &&
          /(?:^|\/)(?:broadcast-photo|voice-broadcast|video-broadcast)-/i.test(
            m.media_path
          )) ||
        (m.media_url &&
          /(?:broadcast-photo|voice-broadcast|video-broadcast)-/i.test(
            m.media_url
          ))
      ) {
        return false;
      }

      const attemptKey = `${uid}::${m.id}`;
      return !autoCachedAttemptedRef.current.has(attemptKey);
    });

    if (candidates.length === 0) return;

    const abortController = new AbortController();

    const timerId = window.setTimeout(() => {
      void (async () => {
        for (const msg of candidates) {
          if (cancelled || abortController.signal.aborted) break;
          if (!canAutoDownloadOnCurrentNetwork(autoDownloadNetworkMode)) break;

          const attemptKey = `${uid}::${msg.id}`;
          if (autoCachedAttemptedRef.current.has(attemptKey)) continue;

          try {
            const existing = await getCachedMedia(uid, msg.id);
            if (existing) {
              autoCachedAttemptedRef.current.add(attemptKey);
              continue;
            }
            if (cancelled || abortController.signal.aborted) break;

            const peerId =
              msg.sender_id === uid ? msg.receiver_id : msg.sender_id;
            const mediaUrl = msg.media_url;
            if (!mediaUrl) {
              autoCachedAttemptedRef.current.add(attemptKey);
              continue;
            }

            if (isVoiceNoteMedia(msg)) {
              const res = await fetchMediaBlobResumable(mediaUrl, {
                ownerUid: uid,
                messageId: msg.id,
                maxBytes: MAX_CACHEABLE_ITEM_BYTES,
                signal: abortController.signal,
              });
              if (res.aborted) break;
              if (res.permanentFailure || res.oversize) {
                autoCachedAttemptedRef.current.add(attemptKey);
                continue;
              }
              if (!res.blob) continue; // Keep partial chunks for resume when online
              const saved = await putCachedMedia(uid, {
                messageId: msg.id,
                peerId,
                kind: 'voice',
                blob: res.blob,
                mimeType: res.blob.type || 'audio/webm',
                isWatermarked: false,
              });
              if (saved) autoCachedAttemptedRef.current.add(attemptKey);
            } else if (isPdfDocumentMedia(msg)) {
              const res = await fetchMediaBlobResumable(mediaUrl, {
                ownerUid: uid,
                messageId: msg.id,
                maxBytes: MAX_CACHEABLE_ITEM_BYTES,
                signal: abortController.signal,
              });
              if (res.aborted) break;
              if (res.permanentFailure || res.oversize) {
                autoCachedAttemptedRef.current.add(attemptKey);
                continue;
              }
              if (!res.blob) continue;
              const saved = await putCachedMedia(uid, {
                messageId: msg.id,
                peerId,
                kind: 'pdf',
                blob: res.blob,
                mimeType: res.blob.type || 'application/pdf',
                isWatermarked: false,
              });
              if (saved) autoCachedAttemptedRef.current.add(attemptKey);
            } else if (isVideoMedia(msg)) {
              // Resumable chunked fetch for <=30s chat videos (cached for up to 24h auto-delete window)
              const res = await fetchMediaBlobResumable(mediaUrl, {
                ownerUid: uid,
                messageId: msg.id,
                maxBytes: MAX_CACHEABLE_VIDEO_BYTES,
                signal: abortController.signal,
              });
              if (res.aborted) break;
              if (res.permanentFailure || res.oversize) {
                autoCachedAttemptedRef.current.add(attemptKey);
                continue;
              }
              if (!res.blob) continue; // Partial chunks kept in IndexedDB for next resume
              const saved = await putCachedMedia(uid, {
                messageId: msg.id,
                peerId,
                kind: 'video',
                blob: res.blob,
                mimeType: res.blob.type || 'video/mp4',
                isWatermarked: false,
              });
              if (saved) {
                autoCachedAttemptedRef.current.add(attemptKey);
              }
            } else {
              // Resumable fetch + strict brand watermark BEFORE storing locally
              const res = await fetchMediaBlobResumable(mediaUrl, {
                ownerUid: uid,
                messageId: msg.id,
                maxBytes: MAX_CACHEABLE_ITEM_BYTES * 2,
                signal: abortController.signal,
              });
              if (res.aborted) break;
              if (res.permanentFailure || res.oversize) {
                autoCachedAttemptedRef.current.add(attemptKey);
                continue;
              }
              if (!res.blob) continue;
              const tempBlobUrl = URL.createObjectURL(res.blob);
              try {
                const watermarkedBlob =
                  await renderWatermarkedImageBlob(tempBlobUrl);
                if (
                  watermarkedBlob.size <= 0 ||
                  watermarkedBlob.size > MAX_CACHEABLE_ITEM_BYTES
                ) {
                  autoCachedAttemptedRef.current.add(attemptKey);
                  continue;
                }
                const saved = await putCachedMedia(uid, {
                  messageId: msg.id,
                  peerId,
                  kind: 'photo',
                  blob: watermarkedBlob,
                  mimeType: 'image/jpeg',
                  isWatermarked: true,
                });
                if (saved) autoCachedAttemptedRef.current.add(attemptKey);
              } finally {
                try {
                  URL.revokeObjectURL(tempBlobUrl);
                } catch {
                  // ignore
                }
              }
            }
          } catch {
            // Keep transient errors retryable; never cache unwatermarked raw photos
          }
        }
      })();
    }, 350);

    return () => {
      cancelled = true;
      abortController.abort();
      window.clearTimeout(timerId);
    };
  }, [
    autoCacheMediaEnabled,
    autoDownloadNetworkMode,
    mediaNetworkResumeTick,
    currentUser,
    messages,
    requests,
    profiles,
    hiddenMessageIdSet,
    clearedChatsMap,
  ]);

  const activeChatMessages = useMemo(() => {
    if (!currentUser || !activeChatPeerId) return [];
    const clearedIso = clearedChatsMap[activeChatPeerId];
    const clearedAtMs = clearedIso ? new Date(clearedIso).getTime() : 0;
    return mergedMessages
      .filter(
        (m) =>
          !hiddenMessageIdSet.has(m.id) &&
          (!clearedAtMs || new Date(m.created_at).getTime() > clearedAtMs) &&
          ((m.sender_id === currentUser.id &&
            m.receiver_id === activeChatPeerId) ||
            (m.sender_id === activeChatPeerId &&
              m.receiver_id === currentUser.id))
      )
      .map((m) => {
        const mergedReactions =
          m.reactions && Object.keys(m.reactions).length > 0
            ? m.reactions
            : localReactionsMap[m.id] ?? m.reactions ?? null;
        return mergedReactions !== m.reactions
          ? { ...m, reactions: mergedReactions }
          : m;
      });
  }, [
    mergedMessages,
    currentUser,
    activeChatPeerId,
    hiddenMessageIdSet,
    clearedChatsMap,
    localReactionsMap,
  ]);

  // Anti-spam: exclude peers with ANY existing relationship (pending, video_requested, accepted, rejected, or blocked)
  const existingPeerIds = useMemo(() => {
    const ids = new Set<string>();
    if (!currentUser) return ids;
    for (const r of requests) {
      ids.add(r.sender_id === currentUser.id ? r.receiver_id : r.sender_id);
    }
    return ids;
  }, [requests, currentUser]);

  const declinedOrBlockedRequests = useMemo(() => {
    if (!currentUser) return [];
    return requests
      .filter((r) => r.status === 'rejected' || r.status === 'blocked')
      .sort(
        (a, b) =>
          new Date(b.updated_at || b.created_at).getTime() -
          new Date(a.updated_at || a.created_at).getTime()
      );
  }, [requests, currentUser]);

  const isSuperAdmin =
    isSuperAdminMenuAuthorized(currentUser) ||
    (currentUser?.role === 'super_admin' && currentUser?.is_admin === true);
  const canOpenSuperAdminDashboard = isSuperAdminMenuAuthorized(currentUser);
  const isHelperAdmin =
    !canOpenSuperAdminDashboard &&
    isHelperAdminMenuAuthorized(currentUser, helperAdminIds);
  const canModerateNormalMembers = canOpenSuperAdminDashboard || isHelperAdmin;
  const canAccessPushDiagnostics =
    Boolean(currentUser) && (isSuperAdmin || allowMemberPushDiagnostics);

  const isSuperAdminFullGateLocked =
    canOpenSuperAdminDashboard &&
    superAdminGateLocked &&
    Boolean(
      superAdminSecretHashes.secret1Hash && superAdminSecretHashes.secret2Hash
    );

  // Automatic 72-hour trusted session expiry monitor for Super Admin Gatekeeper
  useEffect(() => {
    if (
      !canOpenSuperAdminDashboard ||
      superAdminGateLocked ||
      !superAdminSecretHashes.secret1Hash ||
      !superAdminSecretHashes.secret2Hash ||
      !currentUser?.id
    ) {
      return;
    }

    const checkExpiry = () => {
      const expiresAt = superAdminGateExpiresAt;
      if (expiresAt !== null && Date.now() >= expiresAt) {
        clearSuperAdminGateUnlock(currentUser.id);
        setSuperAdminGateLocked(true);
        setSuperAdminGateExpiresAt(null);
        setSuperAdminModalOpen(false);
        setSecurityVaultOpen(false);
        setSettingsModalOpen(false);
        setProfiles([]);
        setRequests([]);
        setMessages([]);
        setCachedAcceptedChats([]);
        setModerationLogs([]);
        setVerificationVideos([]);
        setUserDevices([]);
        setActivityAuditLogs([]);
        setLiveActiveCalls([]);
        setLiveChatActivities([]);
        setSosAlerts([]);
        setSecurityIntrusionLogs([]);
        setSecurityBlockedTargets([]);
      }
    };

    checkExpiry();
    const timer = window.setInterval(checkExpiry, 30_000);
    return () => window.clearInterval(timer);
  }, [
    canOpenSuperAdminDashboard,
    superAdminGateLocked,
    superAdminGateExpiresAt,
    superAdminSecretHashes.secret1Hash,
    superAdminSecretHashes.secret2Hash,
    currentUser?.id,
  ]);

  const requestOpenSuperAdminDashboard = useCallback(() => {
    if (!canModerateNormalMembers || isSuperAdminFullGateLocked) return;
    setSuperAdminModalOpen(true);
  }, [canModerateNormalMembers, isSuperAdminFullGateLocked]);

  const requestOpenSecurityVault = useCallback(() => {
    if (!canOpenSuperAdminDashboard || isSuperAdminFullGateLocked) return;
    setSecurityVaultOpen(true);
  }, [canOpenSuperAdminDashboard, isSuperAdminFullGateLocked]);

  useEffect(() => {
    if (pushDiagnosticsOpen && !canAccessPushDiagnostics) {
      setPushDiagnosticsOpen(false);
    }
  }, [pushDiagnosticsOpen, canAccessPushDiagnostics]);

  useEffect(() => {
    if (
      superAdminModalOpen &&
      (!canModerateNormalMembers || isSuperAdminFullGateLocked)
    ) {
      setSuperAdminModalOpen(false);
    }
  }, [
    superAdminModalOpen,
    canModerateNormalMembers,
    isSuperAdminFullGateLocked,
  ]);

  useEffect(() => {
    if (
      securityVaultOpen &&
      (!canOpenSuperAdminDashboard || isSuperAdminFullGateLocked)
    ) {
      setSecurityVaultOpen(false);
    }
  }, [
    securityVaultOpen,
    canOpenSuperAdminDashboard,
    isSuperAdminFullGateLocked,
  ]);

  // Monitor unauthorized admin/vault URL probes, URL XSS payloads, and IP/device blocks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawQueryAndHash = `${window.location.search || ''} ${window.location.hash || ''}`;
    const decodedQuery = (() => {
      try {
        return decodeURIComponent(rawQueryAndHash);
      } catch {
        return rawQueryAndHash;
      }
    })();

    const urlInjection = detectSuspiciousInjection(decodedQuery);
    if (urlInjection.detected) {
      void logSecurityIntrusionEvent({
        eventType: 'xss_injection_attempt',
        severity: 'critical',
        attemptedEmail: currentUserRef.current?.email || null,
        actorUserId: currentUserRef.current?.id || null,
        details: `Suspicious ${urlInjection.matchedRule} in page URL parameters.`,
      });
    }

    const lowerProbe = decodedQuery.toLowerCase();
    const probesAdminRoute =
      /[?&#](admin|superadmin|super_admin|vault|security_vault)(?:=|$|&|#)/i.test(
        lowerProbe
      ) || lowerProbe.includes('/admin');
    if (
      probesAdminRoute &&
      !isSuperAdminMenuAuthorized(currentUserRef.current)
    ) {
      void logSecurityIntrusionEvent({
        eventType: 'unauthorized_admin_access',
        severity: 'high',
        attemptedEmail: currentUserRef.current?.email || null,
        actorUserId: currentUserRef.current?.id || null,
        details: `Non-Super-Admin visitor probed admin/vault route (${window.location.pathname}${window.location.search}).`,
      });
    }

    void checkVisitorBlockedAndKillSwitch().then((res) => {
      setEmergencyKillSwitchActive(res.killSwitchActive);
      if (
        res.deviceBlocked &&
        sessionUserId &&
        !isSuperAdminMenuAuthorized(currentUserRef.current)
      ) {
        void logSecurityIntrusionEvent({
          eventType: 'blocked_ip_device_rejected',
          severity: 'high',
          attemptedEmail: currentUserRef.current?.email || null,
          actorUserId: sessionUserId,
          details:
            'Blocked Device attempted active session access and was automatically disconnected.',
        });
        void enforceRemoteDeviceLogout(sessionUserId, 'blocked');
      }
    });
  }, [sessionUserId, currentUser?.role, enforceRemoteDeviceLogout]);

  const handleToggleSecurityBlockTarget = useCallback(
    async (params: {
      ipAddress: string | null;
      deviceId: string | null;
      block: boolean;
      reason?: string;
    }) => {
      const actor = currentUserRef.current;
      if (!isSuperAdminMenuAuthorized(actor) || !actor) {
        showToast('Only the Super Admin can manage IP/device blocks.');
        return;
      }
      const res = await toggleIpAndDeviceBlock({
        ...params,
        adminId: actor.id,
      });
      setSecurityVaultTableMissing(res.tableMissing);
      await fetchSecurityVaultData();

      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'ip_device_block_updated',
            payload: {
              ipAddress: params.ipAddress,
              deviceId: params.deviceId,
              block: params.block,
            },
          })
          .catch(() => undefined);
      }

      if (res.error && !res.tableMissing) {
        showToast(res.error);
      } else {
        showToast(
          params.block
            ? 'IP / Device blocked immediately across the app.'
            : 'IP / Device block lifted.'
        );
      }
    },
    [fetchSecurityVaultData, showToast]
  );

  const handleToggleKillSwitch = useCallback(
    async (nextEnabled: boolean) => {
      const actor = currentUserRef.current;
      if (!isSuperAdminMenuAuthorized(actor) || !actor) {
        showToast('Only the Super Admin can toggle the Emergency Kill Switch.');
        return;
      }
      setEmergencyKillSwitchActive(nextEnabled);
      const res = await saveEmergencyKillSwitchStatus(nextEnabled, actor.id);
      setAppSettingsTableMissing(res.tableMissing);
      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'kill_switch_updated',
            payload: { enabled: nextEnabled },
          })
          .catch(() => undefined);
      }
      showToast(
        nextEnabled
          ? 'Emergency Kill Switch ACTIVATED — all messaging, uploads & calls paused.'
          : 'Emergency Kill Switch deactivated — normal family access restored.'
      );
    },
    [showToast]
  );

  const handleClearSecurityLogs = useCallback(async () => {
    if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
      return;
    }
    const res = await clearAllSecurityIntrusionLogs();
    if (!res.ok && res.error) {
      showToast(res.error);
      return;
    }
    setSecurityIntrusionLogs([]);
    showToast('Security intrusion logs cleared.');
  }, [showToast]);

  const handleSaveDualSecretHashes = useCallback(
    async (hashes: { secret1Hash: string; secret2Hash: string }) => {
      const actor = currentUserRef.current;
      if (!isSuperAdminMenuAuthorized(actor) || !actor) {
        return {
          ok: false,
          tableMissing: false,
          error:
            'Only the Super Admin can configure the Stealth Dual-Password Gatekeeper.',
        };
      }
      setSuperAdminSecretHashes(hashes);
      writeCachedSuperAdminDualSecretHashes(actor.id, hashes);
      const fpBundle = await getPersistentDeviceFingerprints();
      const expiresAt = writeSuperAdminGateUnlock(
        actor.id,
        fpBundle.deviceId,
        fpBundle.deviceFingerprint
      );
      setSuperAdminGateLocked(false);
      setSuperAdminGateExpiresAt(expiresAt);
      void trustCurrentSuperAdminDevice(actor.id);
      const res = await saveSuperAdminDualSecretHashes(hashes, actor.id);
      setAppSettingsTableMissing(res.tableMissing);
      if (res.ok) {
        showToast(
          'Stealth Dual-Password Gatekeeper updated & trusted for 72 hours!'
        );
      }
      return res;
    },
    [showToast]
  );

  const handleTrustCurrentSuperAdminDevice = useCallback(async () => {
    const actor = currentUserRef.current;
    if (!isSuperAdminMenuAuthorized(actor) || !actor) return;
    const ok = await trustCurrentSuperAdminDevice(actor.id);
    if (ok) {
      setCurrentSuperAdminDeviceUntrusted(false);
      void fetchUserDevices();
      showToast('This Super Admin device is now marked as Trusted.');
    } else {
      showToast(
        'Could not mark device trusted yet. Ensure Device & Security Audit SQL has been run.'
      );
    }
  }, [fetchUserDevices, showToast]);

  const handleUnlockSuperAdminGate = useCallback(async () => {
    const actor = currentUserRef.current;
    if (!isSuperAdminMenuAuthorized(actor) || !actor) return;
    const fpBundle = await getPersistentDeviceFingerprints();
    const expiresAt = writeSuperAdminGateUnlock(
      actor.id,
      fpBundle.deviceId,
      fpBundle.deviceFingerprint
    );
    await trustCurrentSuperAdminDevice(actor.id).catch(() => false);
    setCurrentSuperAdminDeviceUntrusted(false);
    setSuperAdminGateExpiresAt(expiresAt);
    setSuperAdminGateLocked(false);
    setInitializing(true);
    await loadAppData();
    showToast('Account unlocked for 72 hours on this trusted device.');
  }, [loadAppData, showToast]);

  const handleLockAppAndVaultNow = useCallback(() => {
    const actor = currentUserRef.current;
    if (actor?.id) {
      clearSuperAdminGateUnlock(actor.id);
    }
    setSuperAdminGateLocked(true);
    setSuperAdminGateExpiresAt(null);
    setSuperAdminModalOpen(false);
    setSecurityVaultOpen(false);
    setSettingsModalOpen(false);
    setSosConfirmModalOpen(false);
    setSosModalOpen(false);
    setProfiles([]);
    setRequests([]);
    setMessages([]);
    setCachedAcceptedChats([]);
    setModerationLogs([]);
    setVerificationVideos([]);
    setUserDevices([]);
    setActivityAuditLogs([]);
    setLiveActiveCalls([]);
    setLiveChatActivities([]);
    setSosAlerts([]);
    setSecurityIntrusionLogs([]);
    setSecurityBlockedTargets([]);
    setActiveChatPeerId(null);
  }, []);

  const clearPendingAutoReplyTimer = useCallback((peerId: string) => {
    const existing = pendingAutoReplyTimersRef.current[peerId];
    if (existing) {
      window.clearTimeout(existing.timerId);
      delete pendingAutoReplyTimersRef.current[peerId];
    }
  }, []);

  const clearAllPendingAutoReplyTimers = useCallback(() => {
    for (const entry of Object.values(pendingAutoReplyTimersRef.current)) {
      window.clearTimeout(entry.timerId);
    }
    pendingAutoReplyTimersRef.current = {};
  }, []);

  useEffect(() => {
    clearPendingAutoReplyTimerRef.current = clearPendingAutoReplyTimer;
  }, [clearPendingAutoReplyTimer]);

  useEffect(() => {
    return () => {
      clearAllPendingAutoReplyTimers();
    };
  }, [clearAllPendingAutoReplyTimers]);

  const sendAutoReplyToPeer = useCallback(
    async (peerId: string, context?: AutoReplyTriggerContext) => {
      const user = currentUserRef.current;
      const cfg = autoReplyConfigRef.current;
      if (!user || !cfg.enabled || !peerId || peerId === user.id) return;
      if (emergencyKillSwitchRef.current) return;
      if (user.is_blocked && !isProtectedSuperAdmin(user)) return;
      if (autoReplySendingPeersRef.current.has(peerId)) return;

      const hasAcceptedConsent = requestsRef.current.some(
        (r) =>
          r.status === 'accepted' &&
          ((r.sender_id === user.id && r.receiver_id === peerId) ||
            (r.sender_id === peerId && r.receiver_id === user.id))
      );
      if (!hasAcceptedConsent) return;

      const cleanCallId =
        typeof context?.callId === 'string' ? context.callId.trim() : '';
      const reason = context?.reason;
      const isCallTrigger =
        Boolean(cleanCallId) ||
        reason === 'missed' ||
        reason === 'declined' ||
        reason === 'timeout' ||
        reason === 'cancelled';

      const nowMs = Date.now();
      let claimedCallId = false;

      if (isCallTrigger) {
        if (cleanCallId) {
          // If the caller's missed/declined call-history bubble beat cancel_call by a couple seconds,
          // mark this callId as handled without sending a second reply.
          const lastFallbackAt =
            autoReplyFallbackCallAtRef.current[peerId] ?? 0;
          if (nowMs - lastFallbackAt < 8_000) {
            claimAutoReplyForCall(user.id, cleanCallId, nowMs);
            return;
          }
          if (!claimAutoReplyForCall(user.id, cleanCallId, nowMs)) {
            return;
          }
          claimedCallId = true;
        } else {
          // Call-history bubble without callId: skip if any call auto-reply was just sent to this peer
          if (hasRecentCallAutoReplyForPeer(user.id, peerId, nowMs)) {
            return;
          }
          const alreadyJustSent = messagesRef.current.some((m) => {
            if (m.sender_id !== user.id || m.receiver_id !== peerId) return false;
            if (isDeletedMessage(m) || !isAutoReplyMessageContent(m.content)) {
              return false;
            }
            const ms = new Date(m.created_at).getTime();
            return Number.isFinite(ms) && nowMs - ms < 15_000;
          });
          if (alreadyJustSent) {
            return;
          }
        }
      } else if (!canSendAutoReplyToPeer(user.id, peerId, messagesRef.current)) {
        return;
      }

      const replyContent = formatAutoReplyMessage(cfg);
      const linkCheck = inspectChatLinkSafety(replyContent);
      if (linkCheck.hasUnsafeLinks) {
        if (claimedCallId) {
          releaseAutoReplyCallClaim(user.id, cleanCallId);
        }
        return;
      }

      clearPendingAutoReplyTimer(peerId);
      autoReplySendingPeersRef.current.add(peerId);
      if (isCallTrigger) {
        recordAutoReplySentForCallPeer(user.id, peerId, nowMs);
        if (!cleanCallId) {
          autoReplyFallbackCallAtRef.current[peerId] = nowMs;
        }
      }
      recordAutoReplySentCooldown(user.id, peerId, nowMs);

      try {
        const insertPayload: Record<string, unknown> = {
          sender_id: user.id,
          receiver_id: peerId,
          content: replyContent,
          status: 'sent',
        };

        let { data, error } = await retryOnNetworkError(
          async () =>
            supabase
              .from('messages')
              .insert(insertPayload)
              .select('*')
              .single(),
          1,
          500
        );

        if (error && isReceiptColumnMissingError(error)) {
          const retry = await supabase
            .from('messages')
            .insert({
              sender_id: user.id,
              receiver_id: peerId,
              content: replyContent,
            })
            .select('*')
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (!error && data) {
          const saved = data as ChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]
          );
          // Always dispatch high-priority push notification to the caller (even when marked online right after hangup)
          void triggerServerPushNotification({
            receiverId: peerId,
            senderId: user.id,
            senderName: user.full_name,
            senderAvatar: user.avatar_url,
            title: `${user.full_name} [Auto-Reply]`,
            body: replyContent.slice(0, 140),
            eventType: 'message',
            messageId: saved.id,
          });
        } else if (claimedCallId) {
          releaseAutoReplyCallClaim(user.id, cleanCallId);
        }
      } catch {
        if (claimedCallId) {
          releaseAutoReplyCallClaim(user.id, cleanCallId);
        }
      } finally {
        autoReplySendingPeersRef.current.delete(peerId);
      }
    },
    [clearPendingAutoReplyTimer]
  );

  const scheduleDelayedAutoReplyForPeer = useCallback(
    (peerId: string, incomingCreatedAt: string) => {
      const user = currentUserRef.current;
      const cfg = autoReplyConfigRef.current;
      if (!user || !cfg.enabled || !peerId || peerId === user.id) return;
      if (emergencyKillSwitchRef.current) return;
      if (user.is_blocked && !isProtectedSuperAdmin(user)) return;
      if (!canSendAutoReplyToPeer(user.id, peerId, messagesRef.current)) return;

      // Avoid resetting if a 2-minute countdown is already active for this sender
      if (pendingAutoReplyTimersRef.current[peerId]) return;

      const parsedMs = new Date(incomingCreatedAt).getTime();
      const triggerMsgMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();

      const timerId = window.setTimeout(() => {
        delete pendingAutoReplyTimersRef.current[peerId];
        const latestUser = currentUserRef.current;
        const latestCfg = autoReplyConfigRef.current;
        if (!latestUser || latestUser.id !== user.id || !latestCfg.enabled) {
          return;
        }
        // Check if user already sent a manual reply after the incoming message
        const hasRepliedSince = messagesRef.current.some((m) => {
          if (m.sender_id !== latestUser.id || m.receiver_id !== peerId) {
            return false;
          }
          if (isDeletedMessage(m) || isAutoReplyMessageContent(m.content)) {
            return false;
          }
          const mMs = new Date(m.created_at).getTime();
          return Number.isFinite(mMs) && mMs >= triggerMsgMs - 2000;
        });
        if (hasRepliedSince) return;
        void sendAutoReplyToPeer(peerId);
      }, AUTO_REPLY_CHAT_DELAY_MS);

      pendingAutoReplyTimersRef.current[peerId] = { timerId, triggerMsgMs };
    },
    [sendAutoReplyToPeer]
  );

  useEffect(() => {
    sendAutoReplyToPeerRef.current = sendAutoReplyToPeer;
  }, [sendAutoReplyToPeer]);

  useEffect(() => {
    scheduleDelayedAutoReplyRef.current = scheduleDelayedAutoReplyForPeer;
  }, [scheduleDelayedAutoReplyForPeer]);

  const handleSaveAutoReplyConfig = useCallback(
    async (nextConfig: AutoReplyConfig) => {
      const uid = currentUserRef.current?.id;
      if (!uid) {
        setAutoReplyConfig(nextConfig);
        return;
      }
      const prevEnabled = autoReplyConfigRef.current.enabled;
      const saved = await saveAutoReplyConfig(uid, nextConfig);
      setAutoReplyConfig(saved);
      if (!saved.enabled) {
        clearAllPendingAutoReplyTimers();
      }
      if (prevEnabled !== saved.enabled) {
        showToast(
          saved.enabled
            ? 'Saved: Auto-Reply / Answering Machine turned ON.'
            : 'Saved: Auto-Reply / Answering Machine turned OFF.'
        );
      }
    },
    [clearAllPendingAutoReplyTimers, showToast]
  );

  const handleToggleAllowMemberPushDiagnostics = useCallback(
    async (nextEnabled: boolean) => {
      if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
        return { ok: false, tableMissing: false, error: 'Super Admin only.' };
      }
      setAllowMemberPushDiagnostics(nextEnabled);
      const res = await saveMemberPushDiagnosticsAllowed(
        nextEnabled,
        currentUserRef.current?.id
      );
      setAppSettingsTableMissing(res.tableMissing);
      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'diagnostics_access_updated',
            payload: { enabled: nextEnabled },
          })
          .catch(() => undefined);
      }
      showToast(
        nextEnabled
          ? 'Push & SW Diagnostics temporarily enabled for family members.'
          : 'Push & SW Diagnostics restricted to Super Admin only.'
      );
      return res;
    },
    [showToast]
  );

  const handleToggleRequireAdminApproval = useCallback(
    async (nextEnabled: boolean) => {
      if (!isSuperAdminMenuAuthorized(currentUserRef.current)) {
        return { ok: false, tableMissing: false, error: 'Super Admin only.' };
      }
      setRequireAdminApproval(nextEnabled);
      const res = await saveRequireAdminApprovalSetting(
        nextEnabled,
        currentUserRef.current?.id
      );
      if (!res.ok) {
        setRequireAdminApproval(!nextEnabled);
      }
      setAppSettingsTableMissing(res.tableMissing);
      if (res.ok && appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'signup_approval_updated',
            payload: { enabled: nextEnabled },
          })
          .catch(() => undefined);
      }
      if (res.ok) {
        showToast(
          nextEnabled
            ? 'Saved: Super Admin approval ON (new signups wait in Pending Verification).'
            : 'Saved: Super Admin approval OFF (new confirmed signups auto-verify).'
        );
      } else {
        showToast(res.error || 'Could not update signup approval setting.');
      }
      return res;
    },
    [showToast]
  );

  const handleUpdateDeviceSecurity = useCallback(
    async (
      deviceRecordId: string,
      action:
        | 'toggle_trust'
        | 'force_logout'
        | 'toggle_block'
        | 'reset_device_lock'
    ) => {
      const actor = currentUserRef.current;
      if (!isSuperAdminMenuAuthorized(actor)) {
        showToast('Only the Super Admin can manage device security.');
        return;
      }
      const target = userDevices.find((d) => d.id === deviceRecordId);
      if (!target) return;

      const currentDeviceId = getOrCreateBrowserDeviceId();
      const targetOwnerProfile =
        (target.user_id === actor?.id ? actor : null) ||
        profilesRef.current.find((p) => p.id === target.user_id) ||
        null;
      const isTargetSuperAdminDevice = Boolean(
        target.user_id === actor?.id ||
          (targetOwnerProfile && isProtectedSuperAdmin(targetOwnerProfile))
      );

      if (
        isTargetSuperAdminDevice &&
        ((action === 'toggle_block' && !target.is_blocked) ||
          action === 'force_logout' ||
          (action === 'toggle_trust' && target.is_trusted))
      ) {
        showToast(
          'Super Admin devices are permanently protected and cannot be blocked, untrusted, or force-logged out.'
        );
        return;
      }

      if (action === 'reset_device_lock') {
        if (
          target.user_id === actor?.id &&
          target.device_id === currentDeviceId
        ) {
          showToast(
            'You cannot clear the active Super Admin device you are currently using.'
          );
          return;
        }
        const nowIso = new Date().toISOString();
        // 1. Clear bound fingerprints on the user's profile so signup/device lock is released cleanly
        await supabase
          .from('profiles')
          .update({
            device_fingerprint: null,
            hardware_fingerprint: null,
            updated_at: nowIso,
          })
          .eq('id', target.user_id)
          .then(() => undefined, () => undefined);

        // 2. Delete the device lock record (Super Admin DELETE RLS), falling back to nullifying fingerprints if needed
        const { error: delErr } = await supabase
          .from('user_devices')
          .delete()
          .eq('id', deviceRecordId);

        if (delErr) {
          if (
            isSchemaMissingError(delErr) ||
            delErr.code === '42P01' ||
            Boolean(delErr.message?.includes('user_devices'))
          ) {
            setDevicesTableMissing(true);
            showToast(
              'Run "Device & Security Audit SQL" in the Database & SQL tab first.'
            );
            return;
          }
          const { error: clearErr } = await supabase
            .from('user_devices')
            .update({
              device_fingerprint: null,
              hardware_fingerprint: null,
              is_blocked: false,
              is_trusted: false,
              updated_at: nowIso,
            })
            .eq('id', deviceRecordId);
          if (clearErr) {
            showToast(`Failed to reset device lock: ${clearErr.message}`);
            return;
          }
          setUserDevices((prev) =>
            prev.map((d) =>
              d.id === deviceRecordId
                ? {
                    ...d,
                    device_fingerprint: null,
                    hardware_fingerprint: null,
                    is_blocked: false,
                    is_trusted: false,
                    updated_at: nowIso,
                  }
                : d
            )
          );
        } else {
          setUserDevices((prev) => prev.filter((d) => d.id !== deviceRecordId));
        }

        setProfiles((prev) =>
          prev.map((p) =>
            p.id === target.user_id
              ? { ...p, device_fingerprint: null, hardware_fingerprint: null }
              : p
          )
        );

        if (appSettingsChannelRef.current) {
          void appSettingsChannelRef.current
            .send({
              type: 'broadcast',
              event: 'device_lock_reset',
              payload: {
                userId: target.user_id,
                deviceId: target.device_id,
              },
            })
            .catch(() => undefined);
        }
        showToast(
          'Device lock cleared. This phone can register or sign in again cleanly.'
        );
        return;
      }

      const nowIso = new Date().toISOString();
      const updatePayload: Partial<UserDeviceRecord> = { updated_at: nowIso };

      if (action === 'toggle_trust') {
        const nextTrusted = !target.is_trusted;
        updatePayload.is_trusted = nextTrusted;
        if (nextTrusted) {
          updatePayload.force_logout_at = null;
          if (target.is_blocked) {
            updatePayload.is_blocked = false;
          }
        }
      } else if (action === 'force_logout') {
        updatePayload.force_logout_at = nowIso;
      } else if (action === 'toggle_block') {
        const nextBlocked = !target.is_blocked;
        updatePayload.is_blocked = nextBlocked;
        if (nextBlocked) {
          updatePayload.is_trusted = false;
          updatePayload.force_logout_at = nowIso;
        }
      }

      const { error } = await supabase
        .from('user_devices')
        .update(updatePayload)
        .eq('id', deviceRecordId);

      if (error) {
        if (
          isSchemaMissingError(error) ||
          error.code === '42P01' ||
          Boolean(error.message?.includes('user_devices'))
        ) {
          setDevicesTableMissing(true);
          showToast(
            'Run "Device & Security Audit SQL" in the Database & SQL tab first.'
          );
        } else {
          showToast(`Failed to update device security: ${error.message}`);
        }
        return;
      }

      const companionSamePhoneDevices =
        action === 'toggle_trust' && updatePayload.is_trusted
          ? userDevices.filter(
              (d) =>
                d.id !== deviceRecordId &&
                d.user_id === target.user_id &&
                !d.is_blocked &&
                !d.is_trusted &&
                areSamePhysicalPhoneRecords(target, d)
            )
          : [];

      if (companionSamePhoneDevices.length > 0) {
        await supabase
          .from('user_devices')
          .update({
            is_trusted: true,
            is_blocked: false,
            force_logout_at: null,
            updated_at: nowIso,
          })
          .in(
            'id',
            companionSamePhoneDevices.map((d) => d.id)
          )
          .then(() => undefined, () => undefined);
      }

      const companionIdSet = new Set(
        companionSamePhoneDevices.map((d) => d.id)
      );

      setUserDevices((prev) =>
        prev.map((d) =>
          d.id === deviceRecordId
            ? { ...d, ...updatePayload }
            : companionIdSet.has(d.id)
              ? {
                  ...d,
                  is_trusted: true,
                  is_blocked: false,
                  force_logout_at: null,
                  updated_at: nowIso,
                }
              : d
        )
      );

      if (action === 'toggle_trust') {
        if (appSettingsChannelRef.current) {
          const notifyDevices = [target, ...companionSamePhoneDevices];
          for (const notifyDev of notifyDevices) {
            void appSettingsChannelRef.current
              .send({
                type: 'broadcast',
                event: 'device_trust_updated',
                payload: {
                  userId: notifyDev.user_id,
                  deviceId: notifyDev.device_id,
                  isTrusted: Boolean(updatePayload.is_trusted),
                },
              })
              .catch(() => undefined);
          }
        }
        showToast(
          updatePayload.is_trusted
            ? 'Device marked as Trusted and unlocked.'
            : 'Trusted status removed from device.'
        );
      } else if (action === 'force_logout') {
        if (appSettingsChannelRef.current) {
          void appSettingsChannelRef.current
            .send({
              type: 'broadcast',
              event: 'force_device_logout',
              payload: {
                userId: target.user_id,
                deviceId: target.device_id,
                reason: 'force_logout',
              },
            })
            .catch(() => undefined);
        }
        showToast(
          'Single-device logout signal sent (other trusted devices stay logged in).'
        );
      } else if (action === 'toggle_block') {
        if (updatePayload.is_blocked && appSettingsChannelRef.current) {
          void appSettingsChannelRef.current
            .send({
              type: 'broadcast',
              event: 'force_device_logout',
              payload: {
                userId: target.user_id,
                deviceId: target.device_id,
                reason: 'blocked',
              },
            })
            .catch(() => undefined);
        }
        showToast(
          updatePayload.is_blocked
            ? 'Device blocked and signed out.'
            : 'Device unblocked. Member can sign in again.'
        );
      }
    },
    [showToast, userDevices]
  );

  const handleForceLogoutByDeviceId = useCallback(
    async (deviceId: string, userId?: string | null) => {
      const actor = currentUserRef.current;
      if (!isSuperAdminMenuAuthorized(actor) || !deviceId) {
        return;
      }
      const nowIso = new Date().toISOString();
      let query = supabase
        .from('user_devices')
        .update({ force_logout_at: nowIso, updated_at: nowIso })
        .eq('device_id', deviceId);
      if (userId) {
        query = query.eq('user_id', userId);
      }
      await query.then(() => undefined, () => undefined);

      setUserDevices((prev) =>
        prev.map((d) =>
          d.device_id === deviceId && (!userId || d.user_id === userId)
            ? { ...d, force_logout_at: nowIso, updated_at: nowIso }
            : d
        )
      );

      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'force_device_logout',
            payload: {
              userId: userId ?? null,
              deviceId,
              reason: 'force_logout',
            },
          })
          .catch(() => undefined);
      }
      showToast('Logout signal sent strictly to that specific device.');
    },
    [showToast]
  );

  const pendingBadgeCount = useMemo(() => {
    const profileReviews = canModerateNormalMembers
      ? profiles.filter((p) => {
          if (p.id === currentUser?.id || isProtectedSuperAdmin(p)) {
            return false;
          }
          if (isHelperAdmin && isHelperAdminProfile(p, helperAdminIds)) {
            return false;
          }
          return (
            p.verification_status === 'video_submitted' ||
            p.verification_status === 'pending'
          );
        }).length
      : 0;
    return incomingRequests.length + profileReviews;
  }, [
    incomingRequests.length,
    profiles,
    currentUser,
    canModerateNormalMembers,
    isHelperAdmin,
    helperAdminIds,
  ]);

  const myTrustedSosContacts = useMemo(() => {
    if (!currentUser) return [] as string[];
    if (Array.isArray(currentUser.sos_trusted_contacts)) {
      return currentUser.sos_trusted_contacts;
    }
    return readCachedSosTrustedContacts(currentUser.id);
  }, [currentUser]);

  const acceptedSafeCheckInContactIds = useMemo(() => {
    if (!currentUser) return [] as string[];
    const ids = new Set<string>();
    requests.forEach((r) => {
      if (r.status !== 'accepted') return;
      if (r.sender_id === currentUser.id) ids.add(r.receiver_id);
      if (r.receiver_id === currentUser.id) ids.add(r.sender_id);
    });
    return Array.from(ids);
  }, [requests, currentUser]);

  const myOwnActiveSafeCheckIn = useMemo(() => {
    if (!currentUser) return null;
    return (
      safeCheckIns.find(
        (c) =>
          c.sender_id === currentUser.id && isSafeCheckInSessionActive(c)
      ) || null
    );
  }, [safeCheckIns, currentUser]);

  const incomingActiveSafeCheckIns = useMemo(() => {
    if (!currentUser) return [] as SafeCheckInRecord[];
    return safeCheckIns.filter(
      (c) =>
        c.sender_id !== currentUser.id &&
        isSafeCheckInSessionActive(c) &&
        (c.guardian_ids.includes(currentUser.id) || canOpenSuperAdminDashboard)
    );
  }, [safeCheckIns, currentUser, canOpenSuperAdminDashboard]);

  const hasActiveJourneySession = useMemo(() => {
    if (
      myOwnActiveSafeCheckIn &&
      parseSafeCheckInSessionMeta(myOwnActiveSafeCheckIn).isJourney
    ) {
      return true;
    }
    return incomingActiveSafeCheckIns.some(
      (c) => parseSafeCheckInSessionMeta(c).isJourney
    );
  }, [myOwnActiveSafeCheckIn, incomingActiveSafeCheckIns]);

  const [safeCheckNowMs, setSafeCheckNowMs] = useState<number>(() =>
    Date.now()
  );

  useEffect(() => {
    if (!hasActiveJourneySession) return;
    setSafeCheckNowMs(Date.now());
    const id = window.setInterval(() => {
      setSafeCheckNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(id);
  }, [hasActiveJourneySession]);

  const myOwnJourneyMeta = useMemo(
    () =>
      myOwnActiveSafeCheckIn
        ? parseSafeCheckInSessionMeta(myOwnActiveSafeCheckIn, safeCheckNowMs)
        : null,
    [myOwnActiveSafeCheckIn, safeCheckNowMs]
  );

  const movedAlertIncomingSafeCheckIns = useMemo(
    () =>
      incomingActiveSafeCheckIns.filter(
        (c) =>
          !parseSafeCheckInSessionMeta(c).isJourney &&
          c.status === 'moved_alert'
      ),
    [incomingActiveSafeCheckIns]
  );

  const overdueIncomingJourneys = useMemo(
    () =>
      incomingActiveSafeCheckIns.filter((c) => {
        const meta = parseSafeCheckInSessionMeta(c, safeCheckNowMs);
        return meta.isJourney && meta.isOverdue;
      }),
    [incomingActiveSafeCheckIns, safeCheckNowMs]
  );

  const pendingSafePromptForMe = useMemo(() => {
    if (!myOwnActiveSafeCheckIn || !myOwnActiveSafeCheckIn.safety_prompt_at) {
      return null;
    }
    const promptMs = new Date(myOwnActiveSafeCheckIn.safety_prompt_at).getTime();
    const confirmedMs = myOwnActiveSafeCheckIn.safety_confirmed_at
      ? new Date(myOwnActiveSafeCheckIn.safety_confirmed_at).getTime()
      : 0;
    if (Number.isFinite(promptMs) && promptMs > confirmedMs) {
      return myOwnActiveSafeCheckIn;
    }
    return null;
  }, [myOwnActiveSafeCheckIn]);

  const visibleSosAlerts = useMemo(() => {
    if (!currentUser) return [] as SosAlertRecord[];
    return sosAlerts.filter(
      (a) =>
        canOpenSuperAdminDashboard ||
        a.sender_id === currentUser.id ||
        a.recipient_ids.includes(currentUser.id)
    );
  }, [sosAlerts, currentUser, canOpenSuperAdminDashboard]);

  const incomingActiveSosAlerts = useMemo(() => {
    if (!currentUser) return [] as SosAlertRecord[];
    return sosAlerts.filter(
      (a) =>
        a.status === 'active' &&
        a.sender_id !== currentUser.id &&
        (canOpenSuperAdminDashboard || a.recipient_ids.includes(currentUser.id))
    );
  }, [sosAlerts, currentUser, canOpenSuperAdminDashboard]);

  const unacknowledgedIncomingSosAlerts = useMemo(
    () => incomingActiveSosAlerts.filter((a) => !a.acknowledged_by),
    [incomingActiveSosAlerts]
  );

  const myOwnActiveSosAlert = useMemo(() => {
    if (!currentUser) return null;
    return (
      sosAlerts.find(
        (a) => a.sender_id === currentUser.id && a.status === 'active'
      ) || null
    );
  }, [sosAlerts, currentUser]);

  const hasOwnActiveSos = Boolean(myOwnActiveSosAlert || queuedSosJobs.length > 0);

  const stopActiveSosSiren = useCallback(() => {
    if (stopSosSirenRef.current) {
      stopSosSirenRef.current();
      stopSosSirenRef.current = null;
    }
    void stopNativeEmergencySiren();
    setIsSosSirenRinging(false);
  }, []);

  const clearAllSosReringTimers = useCallback(() => {
    sosReringTimersRef.current.forEach((timers) => {
      timers.forEach((t) => window.clearTimeout(t));
    });
    sosReringTimersRef.current.clear();
  }, []);

  // Emergency Siren Ringtone + 15m/30m Auto Re-Ring ONLY while active & unacknowledged
  useEffect(() => {
    const canReceiveSosAlerts = Boolean(
      currentUser &&
        currentUser.verification_status === 'verified' &&
        !isSuperAdminFullGateLocked &&
        !currentUser.is_blocked
    );

    if (!canReceiveSosAlerts || unacknowledgedIncomingSosAlerts.length === 0) {
      stopActiveSosSiren();
      clearAllSosReringTimers();
      return;
    }

    const activeUnackIds = new Set(unacknowledgedIncomingSosAlerts.map((a) => a.id));

    // Cancel scheduled re-ring timers for alerts that got acknowledged or resolved
    for (const [alertId, timers] of sosReringTimersRef.current.entries()) {
      if (!activeUnackIds.has(alertId)) {
        timers.forEach((t) => window.clearTimeout(t));
        sosReringTimersRef.current.delete(alertId);
      }
    }

    const triggerAlertSiren = (stageKey: string, alert?: SosAlertRecord) => {
      if (sosSirenFiredStagesRef.current.has(stageKey)) return;
      sosSirenFiredStagesRef.current.add(stageKey);
      stopActiveSosSiren();
      setIsSosSirenRinging(true);
      const senderProf = alert
        ? profilesRef.current.find((p) => p.id === alert.sender_id)
        : undefined;
      const alertSenderName =
        senderProf?.full_name?.trim() || 'Family Member';
      stopSosSirenRef.current = startSosSirenRingtone({
        maxDurationMs: 120_000,
        title: `SOS Emergency: ${alertSenderName}`,
        body:
          alert?.emergency_text?.trim() ||
          'Triggered an emergency SOS alert with live GPS! Tap immediately.',
        kind: 'sos',
        onAutoStop: () => {
          stopSosSirenRef.current = null;
          setIsSosSirenRinging(false);
        },
      });
    };

    for (const alert of unacknowledgedIncomingSosAlerts) {
      const createdMs = new Date(alert.created_at).getTime();
      const ageMs = Number.isFinite(createdMs) ? Date.now() - createdMs : 0;

      // Initial ring on arrival (or if opened within 2 hours while still unacknowledged)
      if (!sosSirenFiredStagesRef.current.has(`${alert.id}:initial`)) {
        if (ageMs < 2 * 60 * 60 * 1000) {
          triggerAlertSiren(`${alert.id}:initial`, alert);
        } else {
          sosSirenFiredStagesRef.current.add(`${alert.id}:initial`);
        }
      }

      // Schedule 15m & 30m re-ring timers ONLY while acknowledged_by IS NULL and status = 'active'
      if (!sosReringTimersRef.current.has(alert.id) && Number.isFinite(createdMs)) {
        const timers: number[] = [];
        const stages: Array<{ key: string; delayMs: number }> = [
          { key: '15m', delayMs: SOS_RERING_DELAYS_MS[0] },
          { key: '30m', delayMs: SOS_RERING_DELAYS_MS[1] },
        ];

        for (const stage of stages) {
          const stageKey = `${alert.id}:${stage.key}`;
          if (sosSirenFiredStagesRef.current.has(stageKey)) continue;
          const waitMs = createdMs + stage.delayMs - Date.now();
          if (waitMs > 0) {
            const tId = window.setTimeout(() => {
              const latest = sosAlertsRef.current.find((a) => a.id === alert.id);
              if (latest && latest.status === 'active' && !latest.acknowledged_by) {
                triggerAlertSiren(stageKey, latest);
              }
            }, waitMs);
            timers.push(tId);
          } else {
            sosSirenFiredStagesRef.current.add(stageKey);
          }
        }

        sosReringTimersRef.current.set(alert.id, timers);
      }
    }
  }, [
    currentUser,
    unacknowledgedIncomingSosAlerts,
    stopActiveSosSiren,
    clearAllSosReringTimers,
  ]);

  useEffect(() => {
    return () => {
      stopActiveSosSiren();
      clearAllSosReringTimers();
    };
  }, [stopActiveSosSiren, clearAllSosReringTimers]);

  // Continuous 5-Minute Live GPS Tracking while sender has an active SOS (even after acknowledged) until Resolved
  useEffect(() => {
    if (!sessionUserId) return;
    const hasActiveOwnServerAlert = Boolean(
      myOwnActiveSosAlert && myOwnActiveSosAlert.status === 'active'
    );
    const hasQueuedOwnAlert = queuedSosJobs.length > 0;
    if (!hasActiveOwnServerAlert && !hasQueuedOwnAlert) return;

    const refreshGpsTick = async () => {
      const gpsRes = await captureCurrentGpsLocation();
      if (!gpsRes.location) return;

      const currentActive = sosAlertsRef.current.find(
        (a) => a.sender_id === sessionUserId && a.status === 'active'
      );
      if (currentActive) {
        const updateRes = await refreshActiveSosGpsLocation(
          currentActive.id,
          gpsRes.location
        );
        if (updateRes.ok && updateRes.alert) {
          setSosAlerts((prev) =>
            prev.map((a) =>
              a.id === updateRes.alert!.id ? updateRes.alert! : a
            )
          );
        }
        return;
      }

      // If still offline-queued, keep latest GPS coordinates attached to the queued payload
      const pendingJobs = readSosRetryQueue(sessionUserId);
      if (pendingJobs.length > 0) {
        const updatedJobs = upsertSosRetryQueueItem({
          ...pendingJobs[0],
          latitude: gpsRes.location.latitude,
          longitude: gpsRes.location.longitude,
          accuracyMeters: gpsRes.location.accuracyMeters,
        });
        setQueuedSosJobs(updatedJobs);
      }
    };

    const intervalId = window.setInterval(() => {
      void refreshGpsTick();
    }, SOS_GPS_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    sessionUserId,
    myOwnActiveSosAlert?.id,
    myOwnActiveSosAlert?.status,
    queuedSosJobs.length,
  ]);

  // Continuous 2-Minute Foreground/Visibility Live GPS Ping Loop for active Safe Check-In
  useEffect(() => {
    if (
      !sessionUserId ||
      !myOwnActiveSafeCheckIn ||
      !isSafeCheckInSessionActive(myOwnActiveSafeCheckIn)
    ) {
      return;
    }

    const runSafePing = async () => {
      const latest = safeCheckInsRef.current.find(
        (c) => c.sender_id === sessionUserId && isSafeCheckInSessionActive(c)
      );
      if (!latest) return;
      const actorName = currentUserRef.current?.full_name || 'Family Member';
      const res = await sendSafeCheckInLivePing(latest, actorName);
      if (res.ok && res.checkIn) {
        setSafeCheckIns((prev) =>
          prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
        );
      }
    };

    const intervalId = window.setInterval(() => {
      void runSafePing();
    }, SAFE_CHECKIN_PING_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const latest = safeCheckInsRef.current.find(
        (c) => c.sender_id === sessionUserId && isSafeCheckInSessionActive(c)
      );
      if (!latest) return;
      const elapsedMs = Date.now() - new Date(latest.last_ping_at).getTime();
      if (!Number.isFinite(elapsedMs) || elapsedMs >= 90_000) {
        void runSafePing();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [sessionUserId, myOwnActiveSafeCheckIn?.id, myOwnActiveSafeCheckIn?.status]);

  // WhatsApp-Style In-Chat Dual-Participant Live Location Manager (persists across chat switches & tabs while app is open)
  const [liveLocationSession, setLiveLocationSession] = useState<{
    messageId: string;
    peerId: string;
    peerName: string;
    payload: LiveLocationPayload;
  } | null>(null);
  const liveLocationWatchRef = useRef<LiveLocationWatchController | null>(null);
  const liveLocationSessionRef = useRef(liveLocationSession);
  liveLocationSessionRef.current = liveLocationSession;
  const liveLocationDeletedIdsRef = useRef<Set<string>>(new Set());

  const [liveLocationPeerOverlays, setLiveLocationPeerOverlays] = useState<
    Record<string, LiveLocationPeerPin | null>
  >({});
  const [joinedLiveLocationSession, setJoinedLiveLocationSession] = useState<{
    messageId: string;
    peerId: string;
    peerName: string;
    hostPayload: LiveLocationPayload;
    peerPin: LiveLocationPeerPin;
  } | null>(null);
  const joinedLiveLocationSessionRef = useRef(joinedLiveLocationSession);
  joinedLiveLocationSessionRef.current = joinedLiveLocationSession;
  const joinedLiveWatchRef = useRef<PeerJoinLocationWatchController | null>(null);
  const [joiningLiveLocationMessageId, setJoiningLiveLocationMessageId] =
    useState<string | null>(null);
  const liveLocChannelsRef = useRef<
    Map<string, ReturnType<typeof supabase.channel>>
  >(new Map());

  const [focusChatMessageId, setFocusChatMessageId] = useState<string | null>(
    null
  );
  const clearFocusChatMessageId = useCallback(() => {
    setFocusChatMessageId(null);
  }, []);

  const sendLiveLocBroadcast = useCallback(
    (
      messageId: string,
      event: string,
      payload: Record<string, unknown>
    ) => {
      const ch = liveLocChannelsRef.current.get(messageId);
      if (!ch) return;
      void ch
        .send({
          type: 'broadcast',
          event,
          payload,
        })
        .catch(() => undefined);
    },
    []
  );

  const handleStopLiveLocation = useCallback(
    async (targetMessageId?: string, reason: 'stopped' | 'expired' = 'stopped') => {
      const active = liveLocationSessionRef.current;
      const msgIdToStop = targetMessageId || active?.messageId;
      if (!msgIdToStop) return;

      if (active && active.messageId === msgIdToStop && liveLocationWatchRef.current) {
        const controller = liveLocationWatchRef.current;
        liveLocationWatchRef.current = null;
        await controller.stop(reason);
        setLiveLocationSession(null);
        return;
      }

      // Fallback when user taps Stop on an older message row (e.g. after app reload)
      const uid = currentUserRef.current?.id;
      const existingMsg = messagesRef.current.find((m) => m.id === msgIdToStop);
      if (!uid || !existingMsg || isDeletedMessage(existingMsg)) return;
      const parsed = parseLiveLocationMarker(existingMsg.content);
      if (!parsed.isLiveLocation || !parsed.payload) return;
      const nowIso = new Date().toISOString();
      const stoppedPayload: LiveLocationPayload = {
        ...parsed.payload,
        status: reason,
        speedMps: 0,
        stoppedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextContent = buildLiveLocationMarker(stoppedPayload);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgIdToStop ? { ...m, content: nextContent } : m
        )
      );
      sendLiveLocBroadcast(msgIdToStop, 'sender_pin_update', {
        payload: stoppedPayload,
      });
      if (!msgIdToStop.startsWith('temp-')) {
        await supabase
          .from('messages')
          .update({ content: nextContent })
          .eq('id', msgIdToStop)
          .eq('sender_id', uid)
          .then(() => undefined, () => undefined);
      }
    },
    [sendLiveLocBroadcast]
  );

  const handleStopJoinedLiveLocation = useCallback(
    async (targetMessageId?: string) => {
      const activeJoined = joinedLiveLocationSessionRef.current;
      const msgIdToStop = targetMessageId || activeJoined?.messageId;
      if (!msgIdToStop) return;

      if (
        activeJoined &&
        activeJoined.messageId === msgIdToStop &&
        joinedLiveWatchRef.current
      ) {
        const controller = joinedLiveWatchRef.current;
        joinedLiveWatchRef.current = null;
        await controller.stop();
        return;
      }

      const uid = currentUserRef.current?.id;
      if (uid) {
        sendLiveLocBroadcast(msgIdToStop, 'peer_pin_stop', { userId: uid });
      }
      setLiveLocationPeerOverlays((prev) => {
        if (!(msgIdToStop in prev)) return prev;
        const next = { ...prev };
        delete next[msgIdToStop];
        return next;
      });
      setJoinedLiveLocationSession((prev) =>
        prev && prev.messageId === msgIdToStop ? null : prev
      );
    },
    [sendLiveLocBroadcast]
  );

  const handleStartLiveLocationWatch = useCallback(
    (savedMsg: ChatMessage, initialPayload: LiveLocationPayload) => {
      const senderUid = currentUserRef.current?.id;
      if (!senderUid) return;

      // Stop any prior active live location watch cleanly before starting a new one
      if (liveLocationWatchRef.current) {
        const prevController = liveLocationWatchRef.current;
        liveLocationWatchRef.current = null;
        void prevController.stop('stopped');
      }

      const peerId =
        savedMsg.sender_id === senderUid
          ? savedMsg.receiver_id
          : savedMsg.sender_id;
      const peerName =
        profilesRef.current.find((p) => p.id === peerId)?.full_name ||
        'Family Member';

      liveLocationDeletedIdsRef.current.delete(savedMsg.id);
      setLiveLocationSession({
        messageId: savedMsg.id,
        peerId,
        peerName,
        payload: initialPayload,
      });

      const controller = startLiveLocationWatch({
        initialPayload,
        onLocalUpdate: (nextPayload, markerContent) => {
          if (liveLocationDeletedIdsRef.current.has(savedMsg.id)) return;
          setLiveLocationSession((prev) =>
            prev && prev.messageId === savedMsg.id
              ? { ...prev, payload: nextPayload }
              : prev
          );
          setMessages((prev) =>
            prev.map((m) =>
              m.id === savedMsg.id && !isDeletedMessage(m)
                ? { ...m, content: markerContent }
                : m
            )
          );
          sendLiveLocBroadcast(savedMsg.id, 'sender_pin_update', {
            payload: nextPayload,
          });
        },
        onFlush: async (_nextPayload, markerContent) => {
          if (liveLocationDeletedIdsRef.current.has(savedMsg.id)) return;
          const currentRow = messagesRef.current.find(
            (m) => m.id === savedMsg.id
          );
          if (currentRow && isDeletedMessage(currentRow)) return;
          if (!savedMsg.id.startsWith('temp-')) {
            await supabase
              .from('messages')
              .update({ content: markerContent })
              .eq('id', savedMsg.id)
              .eq('sender_id', senderUid);
          }
        },
        onEnded: (finalPayload) => {
          sendLiveLocBroadcast(savedMsg.id, 'sender_pin_update', {
            payload: finalPayload,
          });
          if (liveLocationWatchRef.current === controller) {
            liveLocationWatchRef.current = null;
          }
          setLiveLocationSession((prev) =>
            prev && prev.messageId === savedMsg.id ? null : prev
          );
        },
      });
      liveLocationWatchRef.current = controller;
    },
    [sendLiveLocBroadcast]
  );

  const handleJoinLiveLocation = useCallback(
    async (msg: ChatMessage, hostPayload: LiveLocationPayload) => {
      const me = currentUserRef.current;
      if (!me || !isLiveLocationPayloadActive(hostPayload)) return;
      if (joiningLiveLocationMessageId === msg.id) return;

      setJoiningLiveLocationMessageId(msg.id);
      try {
        if (joinedLiveWatchRef.current) {
          const prevCtrl = joinedLiveWatchRef.current;
          joinedLiveWatchRef.current = null;
          await prevCtrl.stop().catch(() => undefined);
        }

        let initialPinRaw: LiveLocationPeerPin | null = null;
        const activeOwn = liveLocationSessionRef.current;
        if (
          activeOwn &&
          activeOwn.peerId === msg.sender_id &&
          isLiveLocationPayloadActive(activeOwn.payload)
        ) {
          initialPinRaw = {
            userId: me.id,
            name: me.full_name || 'Family Member',
            avatarUrl: me.avatar_url || null,
            lat: activeOwn.payload.lat,
            lng: activeOwn.payload.lng,
            acc: activeOwn.payload.acc,
            speedMps: activeOwn.payload.speedMps,
            heading: activeOwn.payload.heading,
            updatedAt: new Date().toISOString(),
            trail: activeOwn.payload.trail,
          };
        } else {
          const gps = await capturePreciseLocationPin({
            targetAccuracyMeters: 35,
            maxWaitMs: 9500,
            coarseRejectMeters: 200,
          });
          if (!gps.location) {
            showToast(
              gps.error || 'Could not acquire GPS fix to join live map.'
            );
            return;
          }
          const resolvedAcc =
            typeof gps.accuracyMeters === 'number'
              ? gps.accuracyMeters
              : gps.location.accuracyMeters;
          initialPinRaw = {
            userId: me.id,
            name: me.full_name || 'Family Member',
            avatarUrl: me.avatar_url || null,
            lat: gps.location.latitude,
            lng: gps.location.longitude,
            acc:
              typeof resolvedAcc === 'number'
                ? Math.max(1, Math.round(resolvedAcc))
                : null,
            speedMps: 0,
            heading: null,
            updatedAt: new Date().toISOString(),
            trail: [[gps.location.latitude, gps.location.longitude]],
          };
        }

        const cleanInitialPin = sanitizeLiveLocationPeerPin(initialPinRaw);
        if (!cleanInitialPin) {
          showToast('Invalid GPS coordinates for live map.');
          return;
        }

        const hostName =
          hostPayload.senderName?.trim() ||
          profilesRef.current.find((p) => p.id === msg.sender_id)?.full_name ||
          'Family Member';

        setLiveLocationPeerOverlays((prev) => ({
          ...prev,
          [msg.id]: cleanInitialPin,
        }));
        setJoinedLiveLocationSession({
          messageId: msg.id,
          peerId: msg.sender_id,
          peerName: hostName,
          hostPayload,
          peerPin: cleanInitialPin,
        });

        sendLiveLocBroadcast(msg.id, 'peer_pin_update', {
          pin: cleanInitialPin,
        });
        sendLiveLocBroadcast(msg.id, 'peer_request_sync', {
          requesterId: me.id,
        });

        const controller = startPeerJoinLocationWatch({
          initialPin: cleanInitialPin,
          expiresAtIso: hostPayload.expiresAt,
          onUpdate: (nextPin, shouldBroadcast) => {
            setLiveLocationPeerOverlays((prev) => ({
              ...prev,
              [msg.id]: nextPin,
            }));
            setJoinedLiveLocationSession((prev) =>
              prev && prev.messageId === msg.id
                ? { ...prev, peerPin: nextPin }
                : prev
            );
            if (shouldBroadcast) {
              sendLiveLocBroadcast(msg.id, 'peer_pin_update', {
                pin: nextPin,
              });
            }
          },
          onStop: () => {
            sendLiveLocBroadcast(msg.id, 'peer_pin_stop', { userId: me.id });
            setLiveLocationPeerOverlays((prev) => {
              if (!(msg.id in prev)) return prev;
              const next = { ...prev };
              delete next[msg.id];
              return next;
            });
            setJoinedLiveLocationSession((prev) =>
              prev && prev.messageId === msg.id ? null : prev
            );
          },
        });
        joinedLiveWatchRef.current = controller;
      } finally {
        setJoiningLiveLocationMessageId((prev) =>
          prev === msg.id ? null : prev
        );
      }
    },
    [joiningLiveLocationMessageId, sendLiveLocBroadcast, showToast]
  );

  // Single-owner channel registry for active dual-participant Live Location cards
  const monitoredLiveMsgIds = useMemo(() => {
    if (!sessionUserId) return [] as string[];
    const ids = new Set<string>();
    if (
      liveLocationSession?.messageId &&
      !liveLocationSession.messageId.startsWith('temp-')
    ) {
      ids.add(liveLocationSession.messageId);
    }
    if (
      joinedLiveLocationSession?.messageId &&
      !joinedLiveLocationSession.messageId.startsWith('temp-')
    ) {
      ids.add(joinedLiveLocationSession.messageId);
    }
    let chatActiveCount = 0;
    for (
      let i = activeChatMessages.length - 1;
      i >= 0 && chatActiveCount < 3;
      i -= 1
    ) {
      const m = activeChatMessages[i];
      if (!m || m.id.startsWith('temp-') || isDeletedMessage(m)) continue;
      const parsed = parseLiveLocationMarker(m.content);
      if (
        parsed.isLiveLocation &&
        parsed.payload &&
        isLiveLocationPayloadActive(parsed.payload)
      ) {
        ids.add(m.id);
        chatActiveCount += 1;
      }
    }
    return Array.from(ids);
  }, [
    sessionUserId,
    liveLocationSession?.messageId,
    joinedLiveLocationSession?.messageId,
    activeChatMessages,
  ]);
  const monitoredLiveMsgIdsKey = monitoredLiveMsgIds.join('|');

  useEffect(() => {
    if (!sessionUserId) {
      for (const ch of liveLocChannelsRef.current.values()) {
        void supabase.removeChannel(ch);
      }
      liveLocChannelsRef.current.clear();
      return;
    }

    const desiredIds = new Set(
      monitoredLiveMsgIdsKey ? monitoredLiveMsgIdsKey.split('|') : []
    );

    // Tear down channels no longer monitored
    for (const [id, ch] of liveLocChannelsRef.current.entries()) {
      if (!desiredIds.has(id)) {
        liveLocChannelsRef.current.delete(id);
        void supabase.removeChannel(ch);
      }
    }

    // Subscribe to newly monitored live-location channels
    for (const id of desiredIds) {
      if (liveLocChannelsRef.current.has(id)) continue;
      const channel = supabase.channel(`live-loc:${id}`, {
        config: { broadcast: { self: false } },
      });
      channel
        .on('broadcast', { event: 'peer_pin_update' }, (evt) => {
          const incomingPin = sanitizeLiveLocationPeerPin(
            (evt?.payload as { pin?: unknown } | undefined)?.pin
          );
          if (!incomingPin) return;
          setLiveLocationPeerOverlays((prev) => ({
            ...prev,
            [id]: incomingPin,
          }));
          if (
            liveLocationSessionRef.current?.messageId === id &&
            liveLocationWatchRef.current
          ) {
            liveLocationWatchRef.current.setPeerPin(incomingPin, false);
          }
        })
        .on('broadcast', { event: 'peer_pin_stop' }, () => {
          setLiveLocationPeerOverlays((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          if (
            liveLocationSessionRef.current?.messageId === id &&
            liveLocationWatchRef.current
          ) {
            liveLocationWatchRef.current.setPeerPin(null, true);
          }
        })
        .on('broadcast', { event: 'sender_pin_update' }, (evt) => {
          const senderPayload = (
            evt?.payload as { payload?: LiveLocationPayload } | undefined
          )?.payload;
          if (
            !senderPayload ||
            senderPayload.v !== 1 ||
            typeof senderPayload.id !== 'string' ||
            !Number.isFinite(senderPayload.lat) ||
            !Number.isFinite(senderPayload.lng)
          ) {
            return;
          }
          const markerContent = buildLiveLocationMarker(senderPayload);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === id && !isDeletedMessage(m)
                ? { ...m, content: markerContent }
                : m
            )
          );
          setJoinedLiveLocationSession((prev) =>
            prev && prev.messageId === id
              ? { ...prev, hostPayload: senderPayload }
              : prev
          );
          if (
            joinedLiveLocationSessionRef.current?.messageId === id &&
            !isLiveLocationPayloadActive(senderPayload)
          ) {
            if (joinedLiveWatchRef.current) {
              const joinCtrl = joinedLiveWatchRef.current;
              joinedLiveWatchRef.current = null;
              void joinCtrl.stop();
            } else {
              setJoinedLiveLocationSession(null);
            }
          }
        })
        .on('broadcast', { event: 'peer_request_sync' }, () => {
          if (liveLocationSessionRef.current?.messageId === id) {
            const latest =
              liveLocationWatchRef.current?.getLatestPayload() ||
              liveLocationSessionRef.current.payload;
            void channel
              .send({
                type: 'broadcast',
                event: 'sender_pin_update',
                payload: { payload: latest },
              })
              .catch(() => undefined);
          }
          if (joinedLiveLocationSessionRef.current?.messageId === id) {
            const latestPin =
              joinedLiveWatchRef.current?.getLatestPin() ||
              joinedLiveLocationSessionRef.current.peerPin;
            void channel
              .send({
                type: 'broadcast',
                event: 'peer_pin_update',
                payload: { pin: latestPin },
              })
              .catch(() => undefined);
          }
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            if (joinedLiveLocationSessionRef.current?.messageId === id) {
              const latestPin =
                joinedLiveWatchRef.current?.getLatestPin() ||
                joinedLiveLocationSessionRef.current.peerPin;
              void channel
                .send({
                  type: 'broadcast',
                  event: 'peer_pin_update',
                  payload: { pin: latestPin },
                })
                .catch(() => undefined);
              void channel
                .send({
                  type: 'broadcast',
                  event: 'peer_request_sync',
                  payload: { requesterId: sessionUserId },
                })
                .catch(() => undefined);
            }
            if (liveLocationSessionRef.current?.messageId === id) {
              const latest =
                liveLocationWatchRef.current?.getLatestPayload() ||
                liveLocationSessionRef.current.payload;
              void channel
                .send({
                  type: 'broadcast',
                  event: 'sender_pin_update',
                  payload: { payload: latest },
                })
                .catch(() => undefined);
            }
          }
        });
      liveLocChannelsRef.current.set(id, channel);
    }
  }, [sessionUserId, monitoredLiveMsgIdsKey]);

  // Auto-link own active live location onto incoming peer live location card in the same chat
  useEffect(() => {
    const me = currentUserRef.current;
    if (!me || !liveLocationSession || !isLiveLocationPayloadActive(liveLocationSession.payload)) {
      return;
    }
    const incomingPeerLiveMsg = [...activeChatMessages]
      .reverse()
      .find((m) => {
        if (
          m.sender_id !== liveLocationSession.peerId ||
          m.id.startsWith('temp-') ||
          isDeletedMessage(m)
        ) {
          return false;
        }
        const parsed = parseLiveLocationMarker(m.content);
        return Boolean(
          parsed.isLiveLocation &&
            parsed.payload &&
            isLiveLocationPayloadActive(parsed.payload)
        );
      });
    if (!incomingPeerLiveMsg) return;

    const myPin = sanitizeLiveLocationPeerPin({
      userId: me.id,
      name: me.full_name || 'Family Member',
      avatarUrl: me.avatar_url || null,
      lat: liveLocationSession.payload.lat,
      lng: liveLocationSession.payload.lng,
      acc: liveLocationSession.payload.acc,
      speedMps: liveLocationSession.payload.speedMps,
      heading: liveLocationSession.payload.heading,
      updatedAt: liveLocationSession.payload.updatedAt,
      trail: liveLocationSession.payload.trail,
    });
    if (!myPin) return;

    setLiveLocationPeerOverlays((prev) => ({
      ...prev,
      [incomingPeerLiveMsg.id]: myPin,
    }));
    sendLiveLocBroadcast(incomingPeerLiveMsg.id, 'peer_pin_update', {
      pin: myPin,
    });
  }, [activeChatMessages, liveLocationSession, sendLiveLocBroadcast]);

  useEffect(() => {
    return () => {
      if (liveLocationWatchRef.current) {
        const ctrl = liveLocationWatchRef.current;
        liveLocationWatchRef.current = null;
        void ctrl.stop('stopped');
      }
      if (joinedLiveWatchRef.current) {
        const joinCtrl = joinedLiveWatchRef.current;
        joinedLiveWatchRef.current = null;
        void joinCtrl.stop();
      }
      for (const ch of liveLocChannelsRef.current.values()) {
        void supabase.removeChannel(ch);
      }
      liveLocChannelsRef.current.clear();
    };
  }, [sessionUserId]);

  // Gentle Non-SOS Chimes for Safe Check-In Location Changes, Overdue Journeys & Guardian Safety Questions
  useEffect(() => {
    const verified =
      currentUser?.verification_status === 'verified' ||
      isUserVerifiedLocked(currentUser?.id);
    const blocked =
      Boolean(currentUser) &&
      !isProtectedSuperAdmin(currentUser) &&
      Boolean(currentUser?.is_blocked);
    const deviceLocked =
      !canOpenSuperAdminDashboard && deviceSecurityLockState.locked;

    if (!currentUser || !verified || blocked || deviceLocked) {
      return;
    }
    for (const c of movedAlertIncomingSafeCheckIns) {
      const key = `moved:${c.id}:${c.movement_alert_at || '1'}`;
      if (!safeCheckChimeFiredRef.current.has(key)) {
        safeCheckChimeFiredRef.current.add(key);
        playSafeCheckChime('moved');
        const senderName =
          profiles.find((p) => p.id === c.sender_id)?.full_name ||
          'Family Member';
        void showSafeCheckDeviceNotification(
          `Fi Amanillah • Safe Check-In Alert: ${senderName}`,
          `${senderName} moved ${formatDistanceMeters(c.distance_from_anchor_m)} from their Safe Spot${c.label ? ` (${c.label})` : ''}.`,
          `safe-checkin-moved-${c.id}`
        );
      }
    }
    for (const c of overdueIncomingJourneys) {
      const meta = parseSafeCheckInSessionMeta(c, safeCheckNowMs);
      const key = `overdue:${c.id}:${meta.etaAtIso || '1'}`;
      if (!safeCheckChimeFiredRef.current.has(key)) {
        safeCheckChimeFiredRef.current.add(key);
        playSafeCheckChime('overdue');
        const senderName =
          profiles.find((p) => p.id === c.sender_id)?.full_name ||
          'Family Member';
        const wrongPlace =
          meta.hasDestinationPin &&
          meta.liveDistToDestM !== null &&
          meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M;
        const maps = buildSafeCheckInMapsLinks(c);
        void showSafeCheckDeviceNotification(
          wrongPlace
            ? `🚨 Did Not Reach Destination: ${senderName}`
            : `🚨 Journey Overdue: ${senderName}`,
          wrongPlace
            ? `Did Not Reach Selected Destination (${meta.destLabel || 'Pin'}) — Current Live GPS Attached (${formatDistanceMeters(
                meta.liveDistToDestM
              )} away).${maps.liveUrl ? ` ${maps.liveUrl}` : ''}`
            : `${senderName} has not confirmed arrival${meta.displayLabel ? ` (${meta.displayLabel})` : ''}. Check live GPS now.`,
          `safe-checkin-overdue-${c.id}`
        );
      }
    }
    if (pendingSafePromptForMe?.safety_prompt_at) {
      const key = `prompt:${pendingSafePromptForMe.id}:${pendingSafePromptForMe.safety_prompt_at}`;
      if (!safeCheckChimeFiredRef.current.has(key)) {
        safeCheckChimeFiredRef.current.add(key);
        playSafeCheckChime('prompt');
      }
    }
  }, [
    currentUser,
    profiles,
    isUserVerifiedLocked,
    canOpenSuperAdminDashboard,
    deviceSecurityLockState.locked,
    movedAlertIncomingSafeCheckIns,
    overdueIncomingJourneys,
    safeCheckNowMs,
    pendingSafePromptForMe,
  ]);

  // Automatic Sender Journey Overdue Alert Trigger when ETA Countdown reaches 00:00
  useEffect(() => {
    const verified =
      currentUser?.verification_status === 'verified' ||
      isUserVerifiedLocked(currentUser?.id);
    const blocked =
      Boolean(currentUser) &&
      !isProtectedSuperAdmin(currentUser) &&
      Boolean(currentUser?.is_blocked);
    const deviceLocked =
      !canOpenSuperAdminDashboard && deviceSecurityLockState.locked;

    if (
      !currentUser ||
      !verified ||
      blocked ||
      deviceLocked ||
      !myOwnActiveSafeCheckIn ||
      !myOwnJourneyMeta?.isJourney ||
      !myOwnJourneyMeta.isOverdue ||
      myOwnJourneyMeta.overdueAtIso
    ) {
      return;
    }

    const sessionId = myOwnActiveSafeCheckIn.id;
    const now = Date.now();
    const lastAttemptAt = journeyOverdueAttemptRef.current.get(sessionId) ?? 0;
    if (now - lastAttemptAt < 30_000) {
      return;
    }
    journeyOverdueAttemptRef.current.set(sessionId, now);

    playSafeCheckChime('overdue');
    void showSafeCheckDeviceNotification(
      '🚨 Journey ETA Expired',
      `Your Journey ETA${myOwnJourneyMeta.displayLabel ? ` (${myOwnJourneyMeta.displayLabel})` : ''} reached 00:00. Tap "Alhamdulillah, Reached" once safe.`,
      `safe-checkin-sender-overdue-${sessionId}`
    );
    void triggerJourneyOverdueAlert(
      myOwnActiveSafeCheckIn,
      currentUser.full_name
    ).then((res) => {
      if (res.ok && res.checkIn) {
        setSafeCheckIns((prev) =>
          prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
        );
        showToast(
          res.wrongPlaceAlert
            ? `Journey ETA hit 00:00 (${formatDistanceMeters(
                res.destDistM
              )} from destination) — Urgent GPS alert sent to Guardians!`
            : 'Journey ETA reached 00:00 — Urgent Overdue Alert & latest GPS sent to your Guardians!'
        );
      }
    });
  }, [
    currentUser,
    isUserVerifiedLocked,
    canOpenSuperAdminDashboard,
    deviceSecurityLockState.locked,
    myOwnActiveSafeCheckIn,
    myOwnJourneyMeta,
    showToast,
  ]);

  // High-urgency SOS Web Push escalation at 15m & 30m if active SOS is still unacknowledged
  useEffect(() => {
    if (
      !sessionUserId ||
      !myOwnActiveSosAlert ||
      myOwnActiveSosAlert.status !== 'active' ||
      myOwnActiveSosAlert.acknowledged_by
    ) {
      return;
    }

    const alertSnapshot = myOwnActiveSosAlert;
    const createdMs = new Date(alertSnapshot.created_at).getTime();
    if (!Number.isFinite(createdMs)) return;

    const escalationTimers: number[] = [];
    const stages: Array<{ key: string; delayMs: number; label: string }> = [
      {
        key: '15m',
        delayMs: SOS_RERING_DELAYS_MS[0],
        label: '15-min SOS Escalation',
      },
      {
        key: '30m',
        delayMs: SOS_RERING_DELAYS_MS[1],
        label: '30-min Urgent SOS Escalation',
      },
    ];

    for (const stage of stages) {
      const stageKey = `${alertSnapshot.id}:${stage.key}`;
      if (sosEscalationPushFiredRef.current.has(stageKey)) continue;
      const waitMs = createdMs + stage.delayMs - Date.now();
      if (waitMs <= 0) {
        sosEscalationPushFiredRef.current.add(stageKey);
        continue;
      }

      const timerId = window.setTimeout(() => {
        const latest = sosAlertsRef.current.find(
          (a) => a.id === alertSnapshot.id
        );
        if (!latest || latest.status !== 'active' || latest.acknowledged_by) {
          return;
        }
        if (sosEscalationPushFiredRef.current.has(stageKey)) return;
        sosEscalationPushFiredRef.current.add(stageKey);

        const actor = currentUserRef.current;
        const senderName = actor?.full_name || 'Family Member';
        const recipients = Array.from(
          new Set(latest.recipient_ids || [])
        ).filter((id) => id && id !== sessionUserId);
        if (recipients.length === 0) return;

        void Promise.allSettled(
          recipients.map((recipientId) =>
            triggerServerPushNotification({
              receiverId: recipientId,
              senderId: sessionUserId,
              senderName,
              title: `🚨 ${stage.label}: ${senderName}`,
              body:
                latest.emergency_text?.trim() ||
                'SOS still unacknowledged! Tap to receive & check live GPS immediately.',
              eventType: 'sos_emergency',
              alertId: latest.id,
            })
          )
        );
      }, waitMs);

      escalationTimers.push(timerId);
    }

    return () => {
      escalationTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    sessionUserId,
    myOwnActiveSosAlert?.id,
    myOwnActiveSosAlert?.status,
    myOwnActiveSosAlert?.acknowledged_by,
    myOwnActiveSosAlert?.created_at,
  ]);

  const handleSaveSosTrustedContacts = useCallback(
    async (
      contactIds: string[]
    ): Promise<{ ok: boolean; savedLocallyOnly?: boolean; error?: string }> => {
      const actor = currentUserRef.current;
      if (!actor) {
        return { ok: false, error: 'Please sign in first.' };
      }

      const cleanIds = Array.from(
        new Set(
          contactIds.filter(
            (id) => typeof id === 'string' && id.trim().length > 0 && id !== actor.id
          )
        )
      );

      writeCachedSosTrustedContacts(actor.id, cleanIds);
      setCurrentUser((prev) =>
        prev ? { ...prev, sos_trusted_contacts: cleanIds } : prev
      );
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === actor.id ? { ...p, sos_trusted_contacts: cleanIds } : p
        )
      );

      // Persist in Supabase Auth user_metadata as durable mirror
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const existingMeta = userRes.user?.user_metadata || {};
        await supabase.auth.updateUser({
          data: { ...existingMeta, sos_trusted_contacts: cleanIds },
        });
      } catch {
        // Non-blocking fallback
      }

      const { error } = await supabase
        .from('profiles')
        .update({
          sos_trusted_contacts: cleanIds,
          updated_at: new Date().toISOString(),
        })
        .eq('id', actor.id);

      if (error) {
        if (
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          Boolean(error.message?.includes('sos_trusted_contacts'))
        ) {
          showToast(
            'Trusted SOS contacts saved! (Run SOS & Settings SQL for cross-device DB sync).'
          );
          return { ok: true, savedLocallyOnly: true };
        }
        return { ok: false, error: error.message };
      }

      showToast(
        cleanIds.length === 0
          ? 'Saved: SOS will notify Super Admin.'
          : `Saved ${cleanIds.length} trusted emergency contact${cleanIds.length === 1 ? '' : 's'} (+ Super Admin).`
      );
      return { ok: true };
    },
    [showToast]
  );

  const handleDispatchSos = useCallback(
    async (payload: {
      alertId: string;
      emergencyText: string | null;
      latitude: number | null;
      longitude: number | null;
      accuracyMeters: number | null;
      voiceNoteDataUrl: string | null;
      voiceNoteMime: string | null;
      photoDataUrl?: string | null;
      photoMime?: string | null;
      createdAt: string;
    }) => {
      const actor = currentUserRef.current;
      if (!actor) {
        return {
          delivered: false,
          queuedForRetry: false,
          tableMissing: false,
          error: 'User not signed in.',
          alert: null,
        };
      }

      const selected = Array.isArray(actor.sos_trusted_contacts)
        ? actor.sos_trusted_contacts
        : readCachedSosTrustedContacts(actor.id);
      const recipientIds = computeEffectiveSosRecipients(
        actor.id,
        selected,
        profilesRef.current
      );

      const existingActive = sosAlertsRef.current.find(
        (a) => a.id === payload.alertId
      );

      const hasNewVoice = Boolean(payload.voiceNoteDataUrl);
      const hasNewPhoto = Boolean(payload.photoDataUrl);

      const job: QueuedSosAlertJob = {
        alertId: payload.alertId,
        senderId: actor.id,
        senderName: actor.full_name,
        recipientIds,
        emergencyText: payload.emergencyText,
        latitude: payload.latitude,
        longitude: payload.longitude,
        accuracyMeters: payload.accuracyMeters,
        voiceNoteDataUrl: payload.voiceNoteDataUrl,
        voiceNoteMime: payload.voiceNoteMime,
        uploadedVoiceUrl: hasNewVoice ? null : (existingActive?.voice_note_url ?? null),
        uploadedVoicePath: hasNewVoice ? null : (existingActive?.voice_note_path ?? null),
        photoDataUrl: payload.photoDataUrl ?? null,
        photoMime: payload.photoMime ?? null,
        uploadedPhotoUrl: hasNewPhoto ? null : (existingActive?.photo_url ?? null),
        uploadedPhotoPath: hasNewPhoto ? null : (existingActive?.photo_path ?? null),
        createdAt: payload.createdAt,
        attempts: 0,
        lastAttemptAt: Date.now(),
        nextRetryAt: Date.now() + 120_000,
        lastError: null,
      };

      const res = await dispatchOrQueueSosAlert(job);
      setQueuedSosJobs(readSosRetryQueue(actor.id));
      if (res.tableMissing) {
        setSosTableMissing(true);
      }
      if (res.delivered && res.alert) {
        setSosAlerts((prev) => {
          const map = new Map(prev.map((a) => [a.id, a]));
          map.set(res.alert!.id, res.alert!);
          return Array.from(map.values()).sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        });
      }
      return {
        delivered: res.delivered,
        queuedForRetry: res.queuedForRetry,
        tableMissing: res.tableMissing,
        error: res.error,
        alert: res.alert,
      };
    },
    []
  );

  const handleRetryQueuedSosNow = useCallback(async () => {
    const actor = currentUserRef.current;
    if (!actor) return;
    const result = await processSosRetryQueue(actor.id, { forceAll: true });
    setQueuedSosJobs(result.remainingJobs);
    if (result.tableMissing) {
      setSosTableMissing(true);
    }
    if (result.deliveredAlerts.length > 0) {
      setSosAlerts((prev) => {
        const map = new Map(prev.map((a) => [a.id, a]));
        for (const delivered of result.deliveredAlerts) {
          map.set(delivered.id, delivered);
        }
        return Array.from(map.values()).sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      });
      showToast('Queued SOS alert sent successfully!');
    } else if (result.remainingJobs.length > 0) {
      showToast(
        'Still unable to reach server — automatic retry remains active every 2 minutes.'
      );
    }
  }, [showToast]);

  const handleAcknowledgeSosAlert = useCallback(
    async (alertId: string, note?: string) => {
      const actor = currentUserRef.current;
      if (!actor) return;

      const nowIso = new Date().toISOString();
      const cleanNote =
        typeof note === 'string' && note.trim().length > 0
          ? note.trim().slice(0, 240)
          : null;

      // Immediately stop siren locally and cancel re-ring timers for this alert
      stopActiveSosSiren();
      const timers = sosReringTimersRef.current.get(alertId);
      if (timers) {
        timers.forEach((t) => window.clearTimeout(t));
        sosReringTimersRef.current.delete(alertId);
      }

      setSosAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? {
                ...a,
                acknowledged_by: actor.id,
                acknowledged_at: nowIso,
                acknowledgement_note: cleanNote,
                updated_at: nowIso,
              }
            : a
        )
      );

      // Broadcast instant silence across all connected devices
      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current.send({
          type: 'broadcast',
          event: 'sos_silenced',
          payload: {
            alertId,
            acknowledgedBy: actor.id,
            acknowledgedAt: nowIso,
            acknowledgementNote: cleanNote,
            resolved: false,
          },
        });
      }

      const res = await acknowledgeSosAlertInDb(alertId, actor.id, cleanNote);
      if (res.ok && res.alert) {
        setSosAlerts((prev) =>
          prev.map((a) => (a.id === res.alert!.id ? res.alert! : a))
        );
        setBannerAckNote('');
        showToast(
          'SOS received! Emergency siren silenced on all phones while live GPS tracking continues.'
        );
        return;
      }

      if (res.missingAckColumns) {
        setBannerAckNote('');
        showToast(
          'Siren silenced across active devices! Ask Super Admin to re-run SOS & Settings SQL to save acknowledgement history.'
        );
        return;
      }

      if (res.error) {
        showToast(`Could not save acknowledgement: ${res.error}`);
        void fetchSosAlerts();
      }
    },
    [fetchSosAlerts, showToast, stopActiveSosSiren]
  );

  const pendingResolveAlertRecord = useMemo(() => {
    if (!pendingResolveSosAlertId) return null;
    const fromServer = sosAlerts.find((a) => a.id === pendingResolveSosAlertId);
    if (fromServer) return fromServer;
    const fromQueue = queuedSosJobs.find(
      (j) => j.alertId === pendingResolveSosAlertId
    );
    if (fromQueue) {
      return {
        id: fromQueue.alertId,
        sender_id: fromQueue.senderId,
        recipient_ids: fromQueue.recipientIds,
        status: 'active',
        emergency_text: fromQueue.emergencyText,
        voice_note_url: fromQueue.uploadedVoiceUrl,
        voice_note_path: fromQueue.uploadedVoicePath,
        photo_url: fromQueue.uploadedPhotoUrl ?? null,
        photo_path: fromQueue.uploadedPhotoPath ?? null,
        latitude: fromQueue.latitude,
        longitude: fromQueue.longitude,
        accuracy_meters: fromQueue.accuracyMeters,
        acknowledged_by: null,
        acknowledged_at: null,
        acknowledgement_note: null,
        resolved_by: null,
        resolved_at: null,
        resolution_note: null,
        created_at: fromQueue.createdAt,
        updated_at: fromQueue.createdAt,
      } satisfies SosAlertRecord;
    }
    return null;
  }, [pendingResolveSosAlertId, sosAlerts, queuedSosJobs]);

  // Step 1 of 2-step SOS Resolution: Intercepts every "Mark Resolved" button and opens the mandatory comment modal
  const handleResolveSosAlert = useCallback(
    (alertId: string): Promise<boolean> => {
      if (pendingResolvePromiseRef.current) {
        pendingResolvePromiseRef.current(false);
        pendingResolvePromiseRef.current = null;
      }
      setPendingResolveSosAlertId(alertId);
      return new Promise<boolean>((resolve) => {
        pendingResolvePromiseRef.current = resolve;
      });
    },
    []
  );

  const handleCancelResolveSosAlert = useCallback(() => {
    setPendingResolveSosAlertId(null);
    pendingResolvePromiseRef.current?.(false);
    pendingResolvePromiseRef.current = null;
  }, []);

  // Step 2 of 2-step SOS Resolution: Saves mandatory resolution_note, stops siren/timers, and notifies devices
  const handleConfirmResolveSosAlert = useCallback(
    async (alertId: string, resolutionNote: string) => {
      const actor = currentUserRef.current;
      if (!actor) {
        throw new Error('You must be signed in to resolve an SOS alert.');
      }
      const cleanNote = resolutionNote.trim().slice(0, 400);
      const nowIso = new Date().toISOString();

      const res = await resolveSosAlertInDb(alertId, actor.id, cleanNote);
      if (!res.ok) {
        if (res.tableMissing) {
          setSosTableMissing(true);
        }
        throw new Error(
          res.error || 'Could not mark SOS as resolved. Please try again.'
        );
      }

      stopActiveSosSiren();
      const timers = sosReringTimersRef.current.get(alertId);
      if (timers) {
        timers.forEach((t) => window.clearTimeout(t));
        sosReringTimersRef.current.delete(alertId);
      }

      const remainingQueued = removeSosRetryQueueItem(alertId, actor.id);
      setQueuedSosJobs(remainingQueued);

      setSosAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? {
                ...(res.alert || a),
                status: 'resolved',
                resolved_by: res.alert?.resolved_by ?? actor.id,
                resolved_at: res.alert?.resolved_at ?? nowIso,
                resolution_note: res.alert?.resolution_note ?? cleanNote,
                updated_at: res.alert?.updated_at ?? nowIso,
              }
            : a
        )
      );

      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current.send({
          type: 'broadcast',
          event: 'sos_silenced',
          payload: {
            alertId,
            resolved: true,
            resolvedBy: actor.id,
            resolvedAt: nowIso,
            resolutionNote: cleanNote,
          },
        });
      }

      setPendingResolveSosAlertId(null);
      pendingResolvePromiseRef.current?.(true);
      pendingResolvePromiseRef.current = null;

      if (res.missingResolutionNoteColumn) {
        showToast(
          'SOS resolved! Ask Super Admin to re-run SOS & Settings SQL to save resolution comments in the database.'
        );
      } else {
        showToast('SOS alert marked as Resolved with safety note.');
      }
    },
    [showToast, stopActiveSosSiren]
  );

  const modalReturnStackRef = useRef<AppModalKey[]>([]);
  const activeModalOrderRef = useRef<AppModalKey[]>([]);
  const tabHistoryRef = useRef<HomeTab[]>([]);

  const clearAllNavStacks = useCallback(() => {
    modalReturnStackRef.current = [];
    activeModalOrderRef.current = [];
    tabHistoryRef.current = [];
  }, []);

  const handleDeadSessionRedirect = useCallback(
    async (reasonMessage = SESSION_EXPIRED_REDIRECT_MESSAGE) => {
      if (deadSessionRedirectInFlightRef.current) {
        return deadSessionRedirectInFlightRef.current;
      }
      const run = (async () => {
        const uidToClear = currentUserRef.current?.id;
        if (uidToClear) {
          everVerifiedUidsRef.current.delete(uidToClear);
          clearDeviceSessionLoginMs(uidToClear);
        }
        clearUserLocalCaches(uidToClear);
        lastDeviceSyncAtRef.current = null;
        try {
          window.history.replaceState({}, '', window.location.pathname);
        } catch {
          // ignore
        }
        markExplicitSignOut(true);
        try {
          await clearNativeAuthSessionBackup().catch(() => undefined);
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          void syncSupabaseRealtimeAuth(null);
          syncNativeWatcherFromAuthSession(null);
          bootedOfflineFallbackRef.current = false;
          setDeviceSecurityLockState({
            locked: false,
            currentDevice: null,
            previousDevice: null,
            videoSubmitted: false,
          });
          clearAllNavStacks();
          setSafetyModalOpen(false);
          setSafetyEditMode(false);
          setSuperAdminModalOpen(false);
          setSecurityVaultOpen(false);
          setSuperAdminGateLocked(false);
          setSuperAdminGateExpiresAt(null);
          setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
          setCurrentSuperAdminDeviceUntrusted(false);
          setSecurityIntrusionLogs([]);
          setSecurityBlockedTargets([]);
          setSettingsModalOpen(false);
          setSosConfirmModalOpen(false);
          setSosModalOpen(false);
          setPendingResolveSosAlertId(null);
          pendingResolvePromiseRef.current?.(false);
          pendingResolvePromiseRef.current = null;
          setUserDevices([]);
          setDevicesTableMissing(false);
          setActivityAuditLogs([]);
          setActivityTableMissing(false);
          setLiveActiveCalls([]);
          setSosAlerts([]);
          setSosTableMissing(false);
          setQueuedSosJobs([]);
          setBannerAckNote('');
          sosSirenFiredStagesRef.current.clear();
          stopActiveSosSiren();
          clearAllSosReringTimers();
          clearAllPendingAutoReplyTimers();
          setSessionUserId(null);
          setCurrentUser(null);
          setProfiles([]);
          setRequests([]);
          setMessages([]);
          setCachedAcceptedChats([]);
          setModerationLogs([]);
          setRlsError(null);
          setUnconfirmedEmail(null);
          setActiveChatPeerId(null);
          setAutoReplyConfig(DEFAULT_AUTO_REPLY_CONFIG);
          setInitializing(false);
          setSessionExpiredNotice(reasonMessage);
          showToast(reasonMessage, 6000);
        } finally {
          markExplicitSignOut(false);
        }
      })().finally(() => {
        deadSessionRedirectInFlightRef.current = null;
      });
      deadSessionRedirectInFlightRef.current = run;
      return run;
    },
    [
      clearAllNavStacks,
      clearAllPendingAutoReplyTimers,
      clearAllSosReringTimers,
      showToast,
      stopActiveSosSiren,
    ]
  );

  useEffect(() => {
    handleDeadSessionRedirectRef.current = handleDeadSessionRedirect;
  }, [handleDeadSessionRedirect]);

  // Handlers
  const handleSignOut = async () => {
    if (liveLocationSessionRef.current || liveLocationWatchRef.current) {
      await handleStopLiveLocation(undefined, 'stopped').catch(() => undefined);
    }
    if (joinedLiveLocationSessionRef.current || joinedLiveWatchRef.current) {
      await handleStopJoinedLiveLocation().catch(() => undefined);
    }
    const uidToClear = currentUser?.id;
    if (uidToClear) {
      everVerifiedUidsRef.current.delete(uidToClear);
      clearDeviceSessionLoginMs(uidToClear);
      await unregisterFcmTokenForUser(uidToClear);
    }
    clearUserLocalCaches(uidToClear);
    lastDeviceSyncAtRef.current = null;
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore
    }
    markExplicitSignOut(true);
    await clearNativeAuthSessionBackup();
    await supabase.auth.signOut({ scope: 'local' });
    setDeviceSecurityLockState({
      locked: false,
      currentDevice: null,
      previousDevice: null,
      videoSubmitted: false,
    });
    clearAllNavStacks();
    setSafetyModalOpen(false);
    setSafetyEditMode(false);
    setSuperAdminModalOpen(false);
    setSecurityVaultOpen(false);
    setSuperAdminGateLocked(false);
    setSuperAdminGateExpiresAt(null);
    setSuperAdminSecretHashes({ secret1Hash: null, secret2Hash: null });
    setCurrentSuperAdminDeviceUntrusted(false);
    setSecurityIntrusionLogs([]);
    setSecurityBlockedTargets([]);
    setSettingsModalOpen(false);
    setSosConfirmModalOpen(false);
    setSosModalOpen(false);
    setPendingResolveSosAlertId(null);
    pendingResolvePromiseRef.current?.(false);
    pendingResolvePromiseRef.current = null;
    setUserDevices([]);
    setDevicesTableMissing(false);
    setActivityAuditLogs([]);
    setActivityTableMissing(false);
    setLiveActiveCalls([]);
    setSosAlerts([]);
    setSosTableMissing(false);
    setQueuedSosJobs([]);
    setBannerAckNote('');
    sosSirenFiredStagesRef.current.clear();
    stopActiveSosSiren();
    clearAllSosReringTimers();
    setActiveChatPeerId(null);
    setCachedAcceptedChats([]);
    await loadAppData();
    markExplicitSignOut(false);
  };

  const handleDeleteOwnAccount = async (
    confirmationKeyword?: string
  ): Promise<void> => {
    if (!currentUser) {
      throw new Error('You must be signed in to delete your account.');
    }
    if (
      isProtectedSuperAdmin(currentUser) ||
      isSuperAdminMenuAuthorized(currentUser)
    ) {
      throw new Error(
        'Super Admin account is permanently protected and cannot be deleted.'
      );
    }
    if (confirmationKeyword !== 'delete') {
      throw new Error(
        'Please complete all 3 confirmation steps and type "delete" in lowercase.'
      );
    }

    const uid = currentUser.id;
    everVerifiedUidsRef.current.delete(uid);

    // 1. Remove local/device push registration & all stored push tokens for this user
    await unregisterFcmTokenForUser(uid);
    await supabase
      .from('user_push_tokens')
      .delete()
      .eq('user_id', uid)
      .then(() => undefined, () => undefined);

    // 2. Try server-side admin deletion endpoint (/api/delete-account) if available & configured
    let fullyDeleted = false;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const deleteEndpoint = buildBackendApiUrl('/api/delete-account');
      if (accessToken && deleteEndpoint) {
        const resp = await fetch(deleteEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ targetUserId: uid }),
        });
        const contentType = resp.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const payload = (await resp.json().catch(() => ({}))) as {
            deleted?: boolean;
            error?: string;
          };
          if (resp.ok && payload.deleted) {
            fullyDeleted = true;
          } else if (resp.status === 400 || resp.status === 403 || resp.status >= 500) {
            throw new Error(
              payload.error || 'Unable to delete account on the server.'
            );
          }
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('protected') ||
          err.message.includes('Unable to delete account') ||
          err.message.includes('rejected'))
      ) {
        throw err;
      }
      // Static host or /api/delete-account not configured with service role key -> fallback to Supabase RPC
    }

    // 3. Fallback to Supabase SECURITY DEFINER RPC (deletes profile, messages, requests, push tokens, and auth user)
    if (!fullyDeleted) {
      const { error: rpcErr } = await supabase.rpc('delete_own_account');
      if (!rpcErr) {
        fullyDeleted = true;
      } else {
        // 4. Client-side cleanup fallback if RPC hasn't been installed yet
        await supabase
          .from('messages')
          .delete()
          .eq('sender_id', uid)
          .then(() => undefined, () => undefined);

        const { data: deletedRows, error: profileDelErr } = await supabase
          .from('profiles')
          .delete()
          .eq('id', uid)
          .select('id');

        if (profileDelErr || !deletedRows || deletedRows.length === 0) {
          throw new Error(
            'Could not permanently delete account yet. Please ask the Super Admin to run the updated SQL snippet or set SUPABASE_SERVICE_ROLE_KEY.'
          );
        }
        fullyDeleted = true;
      }
    }

    // 5. Clear local storage & IndexedDB caches and sign out cleanly to the login screen
    clearUserLocalCaches(uid);
    void clearAllOfflineDataForUser(uid);
    setRestoredMessages([]);
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore
    }

    markExplicitSignOut(true);
    await clearNativeAuthSessionBackup();
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      await supabase.auth.signOut().catch(() => undefined);
    }

    setSafetyModalOpen(false);
    setSafetyEditMode(false);
    setSuperAdminModalOpen(false);
    setSettingsModalOpen(false);
    setSosConfirmModalOpen(false);
    setSosModalOpen(false);
    setPendingResolveSosAlertId(null);
    pendingResolvePromiseRef.current?.(false);
    pendingResolvePromiseRef.current = null;
    setSosAlerts([]);
    setQueuedSosJobs([]);
    setActiveChatPeerId(null);
    setCurrentUser(null);
    setProfiles([]);
    setRequests([]);
    setMessages([]);
    setVerificationVideos([]);
    setCachedAcceptedChats([]);
    await loadAppData();
    markExplicitSignOut(false);
    showToast('Your account has been permanently deleted.');
  };

  useEffect(() => {
    setWallpaperId(getSavedWallpaper(currentUser?.id));
  }, [currentUser?.id]);

  const handleChangeWallpaper = (id: ChatWallpaperId) => {
    setWallpaperId(id);
    saveWallpaper(id, currentUser?.id);
    const chosen = getChatTheme(id);
    showToast(`Chat theme set to ${chosen.label}.`);
  };

  const recordModerationEvent = useCallback(
    async (params: {
      targetUser: FamilyProfile;
      actionType: ModerationActionType;
      ruleTriggered: string;
      flaggedContent?: string | null;
      confidenceScore?: number | null;
      strikeNumber?: number | null;
      evidenceUrl?: string | null;
      evidencePath?: string | null;
      banStatusSnapshot?: string | null;
      messageId?: string | null;
      originalContent?: string | null;
      wasBlocked: boolean;
      notes?: string | null;
    }): Promise<{ persisted: boolean; errorMessage: string | null }> => {
      const {
        targetUser,
        actionType,
        ruleTriggered,
        flaggedContent = null,
        confidenceScore = null,
        strikeNumber = null,
        evidenceUrl = null,
        evidencePath = null,
        banStatusSnapshot = null,
        messageId = null,
        originalContent = null,
        wasBlocked,
        notes = null,
      } = params;

      const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const actorUid = currentUser?.id ?? targetUser.id;
      const newLog: ModerationLog = {
        id: tempId,
        user_id: targetUser.id,
        user_email: targetUser.email,
        user_name: targetUser.full_name,
        user_role: targetUser.role,
        action_type: actionType,
        rule_triggered: ruleTriggered,
        flagged_content: flaggedContent,
        confidence_score: confidenceScore,
        strike_number: strikeNumber,
        evidence_url: evidenceUrl,
        evidence_path: evidencePath,
        ban_status_snapshot: banStatusSnapshot,
        message_id: messageId,
        original_content: originalContent,
        reviewed_safe: false,
        admin_feedback: null,
        reviewed_at: null,
        was_blocked: wasBlocked,
        notes,
        created_by: actorUid,
        created_at: new Date().toISOString(),
      };

      if (messageId || originalContent !== null) {
        saveLocalModerationLogMeta(tempId, { messageId, originalContent });
        if (evidencePath) {
          saveLocalModerationLogMeta(evidencePath, {
            messageId,
            originalContent,
          });
        }
      }

      // Optimistically show in Super Admin Dashboard ONLY (never expose moderationLogs state to Helper Admins/members)
      const isViewerSuperAdmin = isSuperAdminMenuAuthorized(
        currentUserRef.current
      );
      if (isViewerSuperAdmin) {
        setModerationLogs((prev) => [newLog, ...prev]);
      }

      // Helper: Regular members have INSERT RLS on moderation_logs without SELECT RLS.
      // Chaining .select('*').single() causes Postgres 42501 on RETURNING * and rolls back the insert!
      // Use minimal INSERT (no RETURNING) for non-Super-Admin users and retry minimal if 42501 ever occurs.
      const insertModerationLogRow = async (
        rowPayload: Record<string, unknown>
      ): Promise<{
        data: ModerationLog | null;
        error: { code?: string; message?: string } | null;
      }> => {
        if (isViewerSuperAdmin) {
          const withReturn = await supabase
            .from('moderation_logs')
            .insert(rowPayload)
            .select('*')
            .single();
          if (!withReturn.error) {
            return {
              data: (withReturn.data as ModerationLog | null) ?? null,
              error: null,
            };
          }
          if (withReturn.error.code !== '42501') {
            return { data: null, error: withReturn.error };
          }
        }
        const minimal = await supabase.from('moderation_logs').insert(rowPayload);
        if (!minimal.error) {
          return { data: null, error: null };
        }
        return { data: null, error: minimal.error };
      };

      const applyPersistedRow = (inserted: ModerationLog | null) => {
        if (!inserted) return;
        const persistedRow: ModerationLog = {
          ...inserted,
          message_id: inserted.message_id ?? messageId,
          original_content: inserted.original_content ?? originalContent,
        };
        if (messageId || originalContent !== null) {
          saveLocalModerationLogMeta(persistedRow.id, {
            messageId,
            originalContent,
          });
        }
        if (isViewerSuperAdmin) {
          setModerationLogs((prev) => {
            const withoutDupes = prev.filter(
              (l) => l.id !== tempId && l.id !== persistedRow.id
            );
            return [persistedRow, ...withoutDupes];
          });
        }
      };

      // Persist in Supabase moderation_logs (with schema fallback if extended columns aren't migrated yet)
      const primaryRes = await insertModerationLogRow({
        user_id: targetUser.id,
        user_email: targetUser.email,
        user_name: targetUser.full_name,
        user_role: targetUser.role,
        action_type: actionType,
        rule_triggered: ruleTriggered,
        flagged_content: flaggedContent,
        confidence_score: confidenceScore,
        strike_number: strikeNumber,
        evidence_url: evidenceUrl,
        evidence_path: evidencePath,
        ban_status_snapshot: banStatusSnapshot,
        message_id: messageId,
        original_content: originalContent,
        was_blocked: wasBlocked,
        notes,
        created_by: actorUid,
      });

      if (!primaryRes.error) {
        applyPersistedRow(primaryRes.data);
        return { persisted: true, errorMessage: null };
      }

      let finalError = primaryRes.error;
      if (
        finalError &&
        (finalError.code === '42703' ||
          finalError.code === 'PGRST204' ||
          finalError.code === '23514' ||
          finalError.message?.includes('column'))
      ) {
        // First retry with standard image moderation columns minus message_id/original_content
        const midRes = await insertModerationLogRow({
          user_id: targetUser.id,
          user_email: targetUser.email,
          user_name: targetUser.full_name,
          user_role: targetUser.role,
          action_type:
            actionType === 'marked_safe_false_positive'
              ? 'manual_unblock'
              : actionType,
          rule_triggered: ruleTriggered,
          flagged_content: flaggedContent,
          confidence_score: confidenceScore,
          strike_number: strikeNumber,
          evidence_url: evidenceUrl,
          evidence_path: evidencePath,
          ban_status_snapshot: banStatusSnapshot,
          was_blocked: wasBlocked,
          notes,
          created_by: actorUid,
        });

        if (!midRes.error) {
          applyPersistedRow(midRes.data);
          return { persisted: true, errorMessage: null };
        }

        const legacyAction: ModerationActionType =
          actionType === 'bypassed_super_admin_test' ||
          actionType === 'manual_block' ||
          actionType === 'manual_unblock' ||
          actionType === 'auto_blocked' ||
          actionType === 'flagged'
            ? actionType
            : wasBlocked
              ? 'auto_blocked'
              : 'flagged';

        const legacyRes = await insertModerationLogRow({
          user_id: targetUser.id,
          user_email: targetUser.email,
          user_name: targetUser.full_name,
          user_role: targetUser.role,
          action_type: legacyAction,
          rule_triggered: ruleTriggered,
          flagged_content: flaggedContent,
          was_blocked: wasBlocked,
          notes,
          created_by: actorUid,
        });

        if (!legacyRes.error) {
          applyPersistedRow(legacyRes.data);
          return { persisted: true, errorMessage: null };
        }
        finalError = legacyRes.error;
      }

      // Preserve fallback log in localStorage so Super Admin never loses log visibility on reload
      const existingFallback = readLocalModLogs(actorUid);
      writeLocalModLogs(actorUid, [newLog, ...existingFallback]);
      console.error(
        'Failed to persist moderation_logs row in Supabase:',
        finalError?.message || 'Unknown error'
      );
      return {
        persisted: false,
        errorMessage:
          finalError?.message || 'Unable to save to Supabase moderation_logs.',
      };
    },
    [currentUser?.id]
  );

  const handleSubmitHadithCorrection = useCallback(
    async (
      payload: HadithCorrectionReportPayload
    ): Promise<{ ok: boolean; error?: string }> => {
      const actor = currentUserRef.current;
      if (!actor) {
        return { ok: false, error: 'Please sign in first.' };
      }
      const refLabel = `${payload.bookEnglishName} · Ch. ${payload.sectionNumber} (${payload.sectionTitle}) · Hadith #${payload.hadithNumber}`;
      const res = await recordModerationEvent({
        targetUser: actor,
        actionType: 'flagged',
        ruleTriggered: 'hadith_correction',
        flaggedContent: refLabel,
        originalContent: payload.currentHindiText.slice(0, 600) || null,
        wasBlocked: false,
        notes: payload.comment.trim(),
      });
      if (!res.persisted && res.errorMessage) {
        return { ok: false, error: res.errorMessage };
      }
      return { ok: true };
    },
    [recordModerationEvent]
  );

  const handleUpdateProfile = async (updates: ProfileEditFormData) => {
    if (!currentUser) return;

    const previousAvatarUrl = currentUser.avatar_url;
    let nextAvatarUrl: string | undefined;
    if (updates.avatarBlob) {
      nextAvatarUrl = await uploadAvatarToSupabase(
        currentUser.id,
        updates.avatarBlob,
        {
          previousAvatarUrl,
          deferCleanup: true,
        }
      );
    }

    // Never send role, is_admin, or verification_status so Super Admin protection trigger remains intact
    const profilePatch: {
      full_name: string;
      phone: string | null;
      family_relation: string;
      custom_title?: string | null;
      updated_at: string;
      avatar_url?: string;
    } = {
      full_name: updates.full_name,
      phone: updates.phone,
      family_relation: updates.family_relation,
      custom_title: updates.custom_title,
      updated_at: new Date().toISOString(),
    };
    if (nextAvatarUrl !== undefined) {
      profilePatch.avatar_url = nextAvatarUrl;
    }

    let { data: updatedRow, error: updateErr } = await supabase
      .from('profiles')
      .update(profilePatch)
      .eq('id', currentUser.id)
      .select('*')
      .single();

    if (
      updateErr &&
      (updateErr.code === '42703' ||
        updateErr.code === 'PGRST204' ||
        updateErr.message.toLowerCase().includes('custom_title'))
    ) {
      const fallbackPatch = { ...profilePatch };
      delete fallbackPatch.custom_title;
      const retryRes = await supabase
        .from('profiles')
        .update(fallbackPatch)
        .eq('id', currentUser.id)
        .select('*')
        .single();
      updatedRow = retryRes.data;
      updateErr = retryRes.error;
    }

    if (updateErr) {
      throw new Error(updateErr.message);
    }

    if (nextAvatarUrl) {
      const newStoragePath = extractStoragePathFromUrl(nextAvatarUrl, 'avatars');
      void cleanupPreviousUserAvatars(
        currentUser.id,
        newStoragePath,
        previousAvatarUrl
      );
    }

    // Keep auth metadata quietly synced as well (non-blocking)
    await supabase.auth
      .updateUser({
        data: {
          full_name: updates.full_name,
          phone: updates.phone,
          family_relation: updates.family_relation,
          custom_title: updates.custom_title,
          ...(nextAvatarUrl !== undefined ? { avatar_url: nextAvatarUrl } : {}),
        },
      })
      .catch(() => undefined);

    if (updatedRow) {
      const normalized = normalizeProfile({
        ...(updatedRow as FamilyProfile),
        custom_title:
          (updatedRow as FamilyProfile).custom_title ?? updates.custom_title,
      });
      setCurrentUser(normalized);
      setProfiles((prev) =>
        prev.map((p) => (p.id === normalized.id ? normalized : p))
      );
    }

    showToast('Profile updated!');
    await loadAppData();
  };

  const handleToggleDiscoverability = async (nextVisible: boolean) => {
    if (!currentUser || updatingDiscoverability) return;
    const prevVisible = currentUser.is_discoverable !== false;
    setUpdatingDiscoverability(true);

    // Optimistic update so UI flips cleanly without lag
    const optimisticProfile = normalizeProfile({
      ...currentUser,
      is_discoverable: nextVisible,
    });
    setCurrentUser(optimisticProfile);
    setProfiles((prev) =>
      prev.map((p) => (p.id === optimisticProfile.id ? optimisticProfile : p))
    );

    try {
      const res = await updateOwnProfileDiscoverability(
        currentUser.id,
        nextVisible
      );
      setDiscoverabilityColumnMissing(res.columnMissing);

      if (!res.ok) {
        const reverted = normalizeProfile({
          ...currentUser,
          is_discoverable: prevVisible,
        });
        setCurrentUser(reverted);
        setProfiles((prev) =>
          prev.map((p) => (p.id === reverted.id ? reverted : p))
        );
        showToast(res.error || 'Could not update profile privacy.');
        return;
      }

      if (res.profile) {
        setCurrentUser(res.profile);
        setProfiles((prev) =>
          prev.map((p) => (p.id === res.profile!.id ? res.profile! : p))
        );
      }

      showToast(
        nextVisible
          ? 'Profile is now Visible to New Users for chat requests.'
          : 'Profile set to Private. New users cannot find you or send requests; existing chats stay active.'
      );
    } finally {
      setUpdatingDiscoverability(false);
    }
  };

  const handleCompletePasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    if (recoveryNewPassword.length < 6) {
      setRecoveryError('Password must be at least 6 characters.');
      return;
    }
    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setRecoveryError('Passwords do not match.');
      return;
    }
    setUpdatingRecoveryPassword(true);
    try {
      const { error: updatePassErr } = await supabase.auth.updateUser({
        password: recoveryNewPassword,
      });
      if (updatePassErr) {
        setRecoveryError(updatePassErr.message);
        return;
      }
      setPasswordRecoveryOpen(false);
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryError(null);
      if (typeof window !== 'undefined') {
        const cleanUrl = `${window.location.pathname}`;
        window.history.replaceState(null, '', cleanUrl);
      }
      showToast('Password updated! You are signed in.');
      await loadAppData();
    } catch (err) {
      setRecoveryError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    } finally {
      setUpdatingRecoveryPassword(false);
    }
  };

  const handleVideoSubmitted = async (videoUrl: string, expiresAt: string) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();

    const updateChatRequestVideoWithFallback = async (
      reqIds: string[],
      nextReqStatus?: ChatRequest['status']
    ) => {
      if (reqIds.length === 0) return { error: null as { message: string } | null };
      const fullPayload: Record<string, unknown> = {
        request_video_url: videoUrl,
        verification_video_url: videoUrl,
        verification_expires_at: expiresAt,
        video_requested: false,
        updated_at: nowIso,
        ...(nextReqStatus ? { status: nextReqStatus } : {}),
      };
      let { error } = await retryOnNetworkError(
        async () =>
          supabase.from('chat_requests').update(fullPayload).in('id', reqIds),
        1,
        500
      );

      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.message.includes('request_video_url') ||
          error.message.includes('video_requested') ||
          error.message.includes('verification_expires_at'))
      ) {
        const retryLegacy = await supabase
          .from('chat_requests')
          .update({
            verification_video_url: videoUrl,
            verification_expires_at: expiresAt,
            ...(nextReqStatus ? { status: nextReqStatus } : {}),
            updated_at: nowIso,
          })
          .in('id', reqIds);
        error = retryLegacy.error;

        if (
          error &&
          (error.code === '42703' || error.code === 'PGRST204')
        ) {
          const minimalRetry = await supabase
            .from('chat_requests')
            .update({
              verification_video_url: videoUrl,
              ...(nextReqStatus ? { status: nextReqStatus } : {}),
              updated_at: nowIso,
            })
            .in('id', reqIds);
          error = minimalRetry.error;
        }
      }
      return { error };
    };

    if (videoModalTarget?.requestId) {
      const targetReqId = videoModalTarget.requestId;
      const existingReq = requestsRef.current.find((r) => r.id === targetReqId);
      const nextReqStatus =
        existingReq?.status === 'accepted' ? 'accepted' : 'pending';

      // Attach on-demand 5s live video directly to this chat request for the recipient to review
      const { error: reqUpdateErr } = await updateChatRequestVideoWithFallback(
        [targetReqId],
        nextReqStatus
      );

      if (reqUpdateErr) {
        throw new Error(
          `Could not attach 5s video to chat request: ${reqUpdateErr.message}`
        );
      }

      setRecheckUploadedByMeMap(
        writeRecheckTrackEntry(
          RECHECK_UPLOADED_BY_ME_PREFIX,
          currentUser.id,
          targetReqId,
          nowIso
        )
      );
      setRecheckAskedOfMeMap(
        removeRecheckTrackEntry(
          RECHECK_ASKED_OF_ME_PREFIX,
          currentUser.id,
          targetReqId
        )
      );

      setVerificationVideos((prev) => [
        {
          id: `local-${Date.now()}`,
          user_id: currentUser.id,
          request_id: targetReqId,
          video_url: videoUrl,
          expires_at: expiresAt,
          status: 'pending_review',
          created_at: nowIso,
        },
        ...prev.filter((v) => v.request_id !== targetReqId),
      ]);

      setRequests((prev) =>
        prev.map((r) =>
          r.id === targetReqId
            ? {
                ...r,
                request_video_url: videoUrl,
                verification_video_url: videoUrl,
                verification_expires_at: expiresAt,
                video_requested: false,
                status: nextReqStatus,
                updated_at: nowIso,
              }
            : r
        )
      );

      const notifyPeerId = existingReq
        ? existingReq.sender_id === currentUser.id
          ? existingReq.receiver_id
          : existingReq.sender_id
        : null;
      if (notifyPeerId) {
        void triggerServerPushNotification({
          receiverId: notifyPeerId,
          senderId: currentUser.id,
          senderName: currentUser.full_name,
          title: `${currentUser.full_name} · Verification Video`,
          body: 'Sent a 5-second live verification video — open Requests to review.',
          eventType: 'chat_request',
        });
        notifyVideoVerifyAlertRealtime(notifyPeerId, 'submitted_5s_video', {
          senderId: currentUser.id,
          requestId: targetReqId,
          mode: 'chat_request',
        });
      }
    } else if (videoModalTarget?.mode === 'new_device') {
      const localDevId = getOrCreateBrowserDeviceId();
      markNewDeviceVideoSubmittedLocally(currentUser.id, localDevId);
      setDeviceSecurityLockState((prev) => ({
        ...prev,
        videoSubmitted: true,
      }));

      let { error: newDevProfErr } = await retryOnNetworkError(
        async () =>
          supabase
            .from('profiles')
            .update({
              verification_video_url: videoUrl,
              verification_expires_at: expiresAt,
              updated_at: nowIso,
            })
            .eq('id', currentUser.id),
        1,
        500
      );

      if (
        newDevProfErr &&
        (newDevProfErr.code === '42703' ||
          newDevProfErr.code === 'PGRST204' ||
          newDevProfErr.message.includes('verification_expires_at'))
      ) {
        const retryNewDevProf = await supabase
          .from('profiles')
          .update({
            verification_video_url: videoUrl,
            updated_at: nowIso,
          })
          .eq('id', currentUser.id);
        newDevProfErr = retryNewDevProf.error;
      }

      if (!newDevProfErr) {
        const updatedSelf = normalizeProfile({
          ...currentUser,
          verification_video_url: videoUrl,
          verification_expires_at: expiresAt,
          updated_at: nowIso,
        });
        setCurrentUser(updatedSelf);
        setProfiles((prev) =>
          prev.map((p) => (p.id === updatedSelf.id ? updatedSelf : p))
        );
      } else {
        console.warn(
          'new_device profile verification_video_url update note:',
          newDevProfErr.message
        );
      }

      const adminTargets = profilesRef.current.filter((p) =>
        isProtectedSuperAdmin(p)
      );
      adminTargets.forEach((admin) => {
        void triggerServerPushNotification({
          receiverId: admin.id,
          senderId: currentUser.id,
          senderName: currentUser.full_name,
          title: `New Device 5s Check · ${currentUser.full_name}`,
          body: 'Completed 5s live video on a new device. Open Super Admin -> Devices or Videos to Trust or Logout.',
          eventType: 'chat_request',
        });
        notifyVideoVerifyAlertRealtime(admin.id, 'submitted_5s_video', {
          senderId: currentUser.id,
          mode: 'new_device',
        });
      });
      showToast(
        '5-second new-device verification sent! Waiting for Super Admin trust approval.'
      );
      lastDeviceSyncAtRef.current = null;
      await loadAppData();
      return;
    } else {
      // Initial Super Admin verification video for a pending member (never overwrite verified status)
      const nextStatus =
        currentUser.verification_status === 'verified'
          ? 'verified'
          : 'video_submitted';
      const clearAdminVideoWarning = Boolean(
        currentUser.admin_warning_message?.startsWith('[5S_VIDEO_REQUEST]')
      );

      let { error: profErr } = await retryOnNetworkError(
        async () =>
          supabase
            .from('profiles')
            .update({
              verification_status: nextStatus,
              verification_video_url: videoUrl,
              verification_expires_at: expiresAt,
              video_verification_requested_at: null,
              ...(clearAdminVideoWarning
                ? { admin_warning_message: null, admin_warning_at: null }
                : {}),
              updated_at: nowIso,
            })
            .eq('id', currentUser.id),
        1,
        500
      );

      if (
        profErr &&
        (profErr.code === '42703' ||
          profErr.code === 'PGRST204' ||
          profErr.message.includes('verification_expires_at') ||
          profErr.message.includes('video_verification_requested_at'))
      ) {
        const retryProf = await supabase
          .from('profiles')
          .update({
            verification_status: nextStatus,
            verification_video_url: videoUrl,
            ...(clearAdminVideoWarning
              ? { admin_warning_message: null, admin_warning_at: null }
              : {}),
            updated_at: nowIso,
          })
          .eq('id', currentUser.id);
        profErr = retryProf.error;

        if (
          profErr &&
          (profErr.code === '42703' || profErr.code === 'PGRST204')
        ) {
          const minimalProf = await supabase
            .from('profiles')
            .update({
              verification_status: nextStatus,
              verification_video_url: videoUrl,
              updated_at: nowIso,
            })
            .eq('id', currentUser.id);
          profErr = minimalProf.error;
        }
      }

      if (profErr) {
        throw new Error(
          `Could not save 5s verification video to your profile: ${profErr.message}`
        );
      }

      setRequestedVideoMemberIds((prev) => {
        if (!(currentUser.id in prev)) return prev;
        const next = { ...prev };
        delete next[currentUser.id];
        return next;
      });

      const updatedSelf = normalizeProfile({
        ...currentUser,
        verification_status: nextStatus,
        verification_video_url: videoUrl,
        verification_expires_at: expiresAt,
        video_verification_requested_at: null,
        ...(clearAdminVideoWarning
          ? { admin_warning_message: null, admin_warning_at: null }
          : {}),
        updated_at: nowIso,
      });
      setCurrentUser(updatedSelf);
      setProfiles((prev) =>
        prev.map((p) => (p.id === updatedSelf.id ? updatedSelf : p))
      );

      const adminTargets = profilesRef.current.filter(
        (p) =>
          isProtectedSuperAdmin(p) ||
          isHelperAdminProfile(p, helperAdminIdsRef.current)
      );
      adminTargets.forEach((admin) => {
        void triggerServerPushNotification({
          receiverId: admin.id,
          senderId: currentUser.id,
          senderName: currentUser.full_name,
          title: `5s Live Video Submitted · ${currentUser.full_name}`,
          body: 'Recorded a 5-second live identity video — ready in 5s Video Queue.',
          eventType: 'chat_request',
        });
        notifyVideoVerifyAlertRealtime(admin.id, 'submitted_5s_video', {
          senderId: currentUser.id,
          mode: 'verification',
        });
      });

      // Also attach submitted 5s video to any matching pending/re-check chat_requests (even if requestId wasn't passed or video_requested column is absent)
      const matchingReCheckRows = requestsRef.current.filter(
        (r) =>
          (r.sender_id === currentUser.id || r.receiver_id === currentUser.id) &&
          (r.video_requested === true ||
            r.status === 'video_requested' ||
            r.status === 'verification_required' ||
            (r.sender_id === currentUser.id &&
              r.status === 'pending' &&
              !r.request_video_url &&
              !r.verification_video_url))
      );
      if (matchingReCheckRows.length > 0) {
        const acceptedIds = matchingReCheckRows
          .filter((r) => r.status === 'accepted')
          .map((r) => r.id);
        const nonAcceptedIds = matchingReCheckRows
          .filter((r) => r.status !== 'accepted')
          .map((r) => r.id);

        await Promise.all([
          updateChatRequestVideoWithFallback(acceptedIds, 'accepted'),
          updateChatRequestVideoWithFallback(nonAcceptedIds, 'pending'),
        ]);

        const matchingIds = matchingReCheckRows.map((r) => r.id);
        if (matchingIds.length === 1) {
          void supabase
            .from('verification_videos')
            .update({ request_id: matchingIds[0] })
            .eq('user_id', currentUser.id)
            .eq('video_url', videoUrl)
            .then(() => undefined, () => undefined);
        }

        for (const matchedReq of matchingReCheckRows) {
          setRecheckUploadedByMeMap(
            writeRecheckTrackEntry(
              RECHECK_UPLOADED_BY_ME_PREFIX,
              currentUser.id,
              matchedReq.id,
              nowIso
            )
          );
          setRecheckAskedOfMeMap(
            removeRecheckTrackEntry(
              RECHECK_ASKED_OF_ME_PREFIX,
              currentUser.id,
              matchedReq.id
            )
          );
          const peerId =
            matchedReq.sender_id === currentUser.id
              ? matchedReq.receiver_id
              : matchedReq.sender_id;
          if (peerId) {
            void triggerServerPushNotification({
              receiverId: peerId,
              senderId: currentUser.id,
              senderName: currentUser.full_name,
              title: `${currentUser.full_name} · Verification Video`,
              body: 'Sent a 5-second live verification video — open Requests to review.',
              eventType: 'chat_request',
            });
            notifyVideoVerifyAlertRealtime(peerId, 'submitted_5s_video', {
              senderId: currentUser.id,
              requestId: matchedReq.id,
              mode: 'chat_request',
            });
          }
        }

        setRequests((prev) =>
          prev.map((r) =>
            matchingIds.includes(r.id)
              ? {
                  ...r,
                  video_requested: false,
                  status: r.status === 'accepted' ? 'accepted' : 'pending',
                  request_video_url: videoUrl,
                  verification_video_url: videoUrl,
                  verification_expires_at: expiresAt,
                  updated_at: nowIso,
                }
              : r
          )
        );
      }
    }

    showToast(
      '5-second live verification sent! Video will auto-delete in 24 hours.'
    );
    await loadAppData();
  };

  const cleanupVerificationClipResources = async (
    req: ChatRequest,
    nextVideoStatus: 'approved' | 'rejected'
  ) => {
    const matchedVid = latestVideoByRequestId.get(req.id) ?? null;
    const candidateUrls = Array.from(
      new Set(
        [
          req.request_video_url,
          req.verification_video_url,
          matchedVid?.video_url,
          ...verificationVideos
            .filter((v) => v.request_id === req.id)
            .map((v) => v.video_url),
        ].filter((u): u is string => Boolean(u && u.trim()))
      )
    );

    const verificationBucketPaths: string[] = [];
    const chatMediaBucketPaths: string[] = [];
    for (const url of candidateUrls) {
      const vp = extractStoragePathFromUrl(url, 'verification-videos');
      if (vp) verificationBucketPaths.push(vp);
      const cp = extractStoragePathFromUrl(url, 'chat-media');
      if (cp) chatMediaBucketPaths.push(cp);
    }

    if (verificationBucketPaths.length > 0) {
      await supabase.storage
        .from('verification-videos')
        .remove(Array.from(new Set(verificationBucketPaths)))
        .catch(() => undefined);
    }
    if (chatMediaBucketPaths.length > 0) {
      await supabase.storage
        .from('chat-media')
        .remove(Array.from(new Set(chatMediaBucketPaths)))
        .catch(() => undefined);
    }

    await supabase
      .from('verification_videos')
      .update({ status: nextVideoStatus })
      .eq('request_id', req.id)
      .then(() => undefined, () => undefined);

    await supabase
      .from('verification_videos')
      .delete()
      .eq('request_id', req.id)
      .then(() => undefined, () => undefined);
  };

  const updateChatRequestClearClip = async (
    reqId: string,
    nextStatus: ChatRequest['status'],
    nowIso: string
  ) => {
    let { error } = await retryOnNetworkError(
      async () =>
        supabase
          .from('chat_requests')
          .update({
            status: nextStatus,
            video_requested: false,
            request_video_url: null,
            verification_video_url: null,
            verification_expires_at: null,
            updated_at: nowIso,
          })
          .eq('id', reqId),
      2,
      500
    );

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        error.message.includes('video_requested') ||
        error.message.includes('request_video_url') ||
        error.message.includes('verification_video_url') ||
        error.message.includes('verification_expires_at'))
    ) {
      const retryLegacy = await retryOnNetworkError(
        async () =>
          supabase
            .from('chat_requests')
            .update({
              status: nextStatus,
              verification_video_url: null,
              verification_expires_at: null,
              updated_at: nowIso,
            })
            .eq('id', reqId),
        1,
        500
      );
      error = retryLegacy.error;

      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        const minimalRetry = await supabase
          .from('chat_requests')
          .update({
            status: nextStatus,
            updated_at: nowIso,
          })
          .eq('id', reqId);
        error = minimalRetry.error;
      }
    }

    return { error };
  };

  const handleAcceptRequest = async (req: ChatRequest) => {
    const isAcceptedRecheck = req.status === 'accepted';
    if (
      !currentUser ||
      (isAcceptedRecheck
        ? req.sender_id !== currentUser.id && req.receiver_id !== currentUser.id
        : req.receiver_id !== currentUser.id)
    ) {
      showToast('Only the recipient of a chat request can accept it.');
      return;
    }
    if (emergencyKillSwitchRef.current) {
      showToast('Emergency Kill Switch is active. Accepting new chats is paused.');
      return;
    }
    if (currentUser.is_blocked && !isProtectedSuperAdmin(currentUser)) {
      void logSecurityIntrusionEvent({
        eventType: 'blocked_user_tamper',
        severity: 'high',
        attemptedEmail: currentUser.email,
        actorUserId: currentUser.id,
        details: 'Blocked user attempted to accept a chat request.',
      });
      showToast('Blocked accounts cannot accept chat requests.');
      return;
    }

    const peerId =
      req.sender_id === currentUser.id ? req.receiver_id : req.sender_id;
    const peerProfile =
      req.sender_id === currentUser.id ? req.receiver : req.sender;
    const nowIso = new Date().toISOString();

    const prevRequestsSnapshot = requestsRef.current;
    const prevVideosSnapshot = verificationVideos;

    // Optimistically clear the card and Requests badge immediately on tap
    setRequests((prev) =>
      prev.map((item) =>
        item.id === req.id
          ? {
              ...item,
              status: 'accepted',
              video_requested: false,
              request_video_url: null,
              verification_video_url: null,
              verification_expires_at: null,
              updated_at: nowIso,
            }
          : item
      )
    );
    setVerificationVideos((prev) => prev.filter((v) => v.request_id !== req.id));
    setRecheckDismissedMap(
      writeRecheckTrackEntry(
        RECHECK_DISMISSED_PREFIX,
        currentUser.id,
        req.id,
        nowIso
      )
    );
    setRecheckRequestedByMeMap(
      removeRecheckTrackEntry(
        RECHECK_REQUESTED_BY_ME_PREFIX,
        currentUser.id,
        req.id
      )
    );
    setRecheckAskedOfMeMap(
      removeRecheckTrackEntry(
        RECHECK_ASKED_OF_ME_PREFIX,
        currentUser.id,
        req.id
      )
    );
    setRecheckUploadedByMeMap(
      removeRecheckTrackEntry(
        RECHECK_UPLOADED_BY_ME_PREFIX,
        currentUser.id,
        req.id
      )
    );
    setActiveTab('chats');
    setActiveChatPeerId(peerId);

    try {
      const { error } = await updateChatRequestClearClip(
        req.id,
        'accepted',
        nowIso
      );

      if (!error) {
        await cleanupVerificationClipResources(req, 'approved');
        showToast(
          isAcceptedRecheck
            ? `${peerProfile?.full_name || 'Family member'} re-verified! Opened chat.`
            : `${peerProfile?.full_name || 'Family member'} moved to My Chats.`
        );
        await loadAppData();
      } else {
        setRequests(prevRequestsSnapshot);
        setVerificationVideos(prevVideosSnapshot);
        setRecheckDismissedMap(
          removeRecheckTrackEntry(
            RECHECK_DISMISSED_PREFIX,
            currentUser.id,
            req.id
          )
        );
        if (isNetworkError(error)) {
          showToast(
            'Network connection lost while accepting request. Please try again.'
          );
        } else {
          showToast(error.message);
        }
      }
    } catch (err) {
      setRequests(prevRequestsSnapshot);
      setVerificationVideos(prevVideosSnapshot);
      setRecheckDismissedMap(
        removeRecheckTrackEntry(
          RECHECK_DISMISSED_PREFIX,
          currentUser.id,
          req.id
        )
      );
      showToast(
        isNetworkError(err)
          ? 'Network connection lost while accepting request. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to accept request right now.'
      );
    }
  };

  const handleRejectRequest = async (req: ChatRequest) => {
    const isAcceptedRecheck = req.status === 'accepted';
    const peerProfile =
      currentUser && req.sender_id === currentUser.id
        ? req.receiver
        : req.sender;
    if (!isAcceptedRecheck && isProtectedSuperAdmin(peerProfile)) {
      showToast(
        'Super Admin account is permanently protected and cannot be blocked or rejected.'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStatus: ChatRequest['status'] = isAcceptedRecheck
      ? 'accepted'
      : 'rejected';
    const prevRequestsSnapshot = requestsRef.current;
    const prevVideosSnapshot = verificationVideos;

    // Optimistically remove the card and clear badge immediately on tap
    setRequests((prev) =>
      prev.map((item) =>
        item.id === req.id
          ? {
              ...item,
              status: nextStatus,
              video_requested: false,
              request_video_url: null,
              verification_video_url: null,
              verification_expires_at: null,
              updated_at: nowIso,
            }
          : item
      )
    );
    setVerificationVideos((prev) => prev.filter((v) => v.request_id !== req.id));
    if (currentUser) {
      setRecheckDismissedMap(
        writeRecheckTrackEntry(
          RECHECK_DISMISSED_PREFIX,
          currentUser.id,
          req.id,
          nowIso
        )
      );
      setRecheckRequestedByMeMap(
        removeRecheckTrackEntry(
          RECHECK_REQUESTED_BY_ME_PREFIX,
          currentUser.id,
          req.id
        )
      );
      setRecheckAskedOfMeMap(
        removeRecheckTrackEntry(
          RECHECK_ASKED_OF_ME_PREFIX,
          currentUser.id,
          req.id
        )
      );
      setRecheckUploadedByMeMap(
        removeRecheckTrackEntry(
          RECHECK_UPLOADED_BY_ME_PREFIX,
          currentUser.id,
          req.id
        )
      );
    }

    try {
      const { error } = await updateChatRequestClearClip(
        req.id,
        nextStatus,
        nowIso
      );

      if (!error) {
        await cleanupVerificationClipResources(req, 'rejected');
        showToast(
          isAcceptedRecheck
            ? '5s identity re-check dismissed.'
            : 'Request declined. No chat will open and sender cannot spam again.'
        );
        await loadAppData();
      } else {
        setRequests(prevRequestsSnapshot);
        setVerificationVideos(prevVideosSnapshot);
        if (currentUser) {
          setRecheckDismissedMap(
            removeRecheckTrackEntry(
              RECHECK_DISMISSED_PREFIX,
              currentUser.id,
              req.id
            )
          );
        }
        if (isNetworkError(error)) {
          showToast(
            'Network connection lost while declining request. Please try again.'
          );
        } else {
          showToast(error.message);
        }
      }
    } catch (err) {
      setRequests(prevRequestsSnapshot);
      setVerificationVideos(prevVideosSnapshot);
      if (currentUser) {
        setRecheckDismissedMap(
          removeRecheckTrackEntry(
            RECHECK_DISMISSED_PREFIX,
            currentUser.id,
            req.id
          )
        );
      }
      showToast(
        isNetworkError(err)
          ? 'Network connection lost while declining request. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to decline request right now.'
      );
    }
  };

  const handleRequestVerifyVideo = async (req: ChatRequest) => {
    if (req.status === 'accepted' && currentUser) {
      const peerId =
        req.sender_id === currentUser.id ? req.receiver_id : req.sender_id;
      const peerProfile =
        req.sender_id === currentUser.id ? req.receiver : req.sender;
      const ok = await handleRequestPeerVerification(peerId);
      if (ok) {
        showToast(
          `Asked ${peerProfile?.full_name || 'family member'} to record a fresh 5-second live camera check.`
        );
      }
      return;
    }

    const nowIso = new Date().toISOString();
    try {
      let { error } = await retryOnNetworkError(
        async () =>
          supabase
            .from('chat_requests')
            .update({
              status: 'video_requested',
              video_requested: true,
              updated_at: nowIso,
            })
            .eq('id', req.id),
        2,
        500
      );

      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.code === '23514' ||
          error.message.includes('video_requested') ||
          error.message.includes('status'))
      ) {
        const retry = await retryOnNetworkError(
          async () =>
            supabase
              .from('chat_requests')
              .update({
                status: 'verification_required',
                updated_at: nowIso,
              })
              .eq('id', req.id),
          1,
          500
        );
        error = retry.error;
      }

      if (!error) {
        setRequests((prev) =>
          prev.map((item) =>
            item.id === req.id
              ? {
                  ...item,
                  video_requested: true,
                  status: 'video_requested',
                  updated_at: nowIso,
                }
              : item
          )
        );
        if (currentUser) {
          void triggerServerPushNotification({
            receiverId: req.sender_id,
            senderId: currentUser.id,
            senderName: currentUser.full_name,
            title: `${currentUser.full_name} · Identity Check`,
            body: 'Identity verification requested before accepting your chat request.',
            eventType: 'chat_request',
          });
          notifyVideoVerifyAlertRealtime(req.sender_id, 'request_5s_video', {
            source: 'chat_request',
            senderName: currentUser.full_name,
            requestId: req.id,
          });
        }
        showToast(
          `Asked ${req.sender?.full_name || 'sender'} to record a live 5-second camera video.`
        );
        await loadAppData();
      } else if (isNetworkError(error)) {
        showToast(
          'Network connection lost while requesting verification. Please try again.'
        );
      } else {
        showToast(error.message);
      }
    } catch (err) {
      showToast(
        isNetworkError(err)
          ? 'Network connection lost while requesting verification. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to request video verification right now.'
      );
    }
  };

  const enforceContentModeration = async (text: string): Promise<boolean> => {
    if (!currentUser) return false;
    const mod = evaluateSafetyModeration(text);
    if (!mod.flagged || !mod.rule) return true;

    const nextFlagsCount = (currentUser.moderation_flags_count || 0) + 1;

    // Absolute Super Admin immunity: zero automatic strikes, zero suspension, zero auto-logout
    if (isProtectedSuperAdmin(currentUser)) {
      const updatedAdmin = normalizeProfile({
        ...currentUser,
        moderation_flags_count: 0,
        is_blocked: false,
        ban_until: null,
        is_permanently_blocked: false,
        block_reason: null,
      });
      setCurrentUser(updatedAdmin);
      setProfiles((prev) =>
        prev.map((p) => (p.id === updatedAdmin.id ? updatedAdmin : p))
      );

      await recordModerationEvent({
        targetUser: updatedAdmin,
        actionType: 'bypassed_super_admin_test',
        ruleTriggered: mod.rule,
        flaggedContent: text.slice(0, 200),
        strikeNumber: 0,
        banStatusSnapshot: 'Super Admin Immune (0 Strikes)',
        wasBlocked: false,
        notes: 'Super Admin immunity active — zero strikes applied, action allowed.',
      });

      showToast(
        `Moderation rule "${mod.rule}" logged — Super Admin immune (0 strikes), action allowed.`
      );
      return true;
    }

    // Regular member: enforce safety block until Super Admin manually unblocks
    const reason =
      mod.reason || `Safety moderation triggered: ${mod.rule}`;
    const blockedMember = normalizeProfile({
      ...currentUser,
      moderation_flags_count: nextFlagsCount,
      is_blocked: true,
      block_reason: reason,
    });
    setCurrentUser(blockedMember);
    setProfiles((prev) =>
      prev.map((p) => (p.id === blockedMember.id ? blockedMember : p))
    );
    setActiveChatPeerId(null);

    await supabase
      .from('profiles')
      .update({
        moderation_flags_count: nextFlagsCount,
        is_blocked: true,
        block_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentUser.id)
      .then(() => undefined, () => undefined);

    await recordModerationEvent({
      targetUser: blockedMember,
      actionType: 'auto_blocked',
      ruleTriggered: mod.rule,
      flaggedContent: text.slice(0, 200),
      wasBlocked: true,
      notes: reason,
    });

    showToast(
      `Message blocked by Family Safety Moderation (${mod.rule}). Contact Super Admin to review.`
    );
    return false;
  };

  const handleSendChatRequest = async (
    receiverId: string,
    introMessage: string
  ) => {
    if (!currentUser) return;

    if (emergencyKillSwitchRef.current) {
      showToast('Emergency Kill Switch is active. Chat requests are temporarily paused.');
      return;
    }

    if (currentUser.is_blocked && !isProtectedSuperAdmin(currentUser)) {
      void logSecurityIntrusionEvent({
        eventType: 'blocked_user_tamper',
        severity: 'high',
        attemptedEmail: currentUser.email,
        actorUserId: currentUser.id,
        details: `Blocked user attempted to send a chat request to ${receiverId}.`,
      });
      showToast('Your account is restricted from sending chat requests.');
      return;
    }

    if (currentUser.verification_status !== 'verified' || currentUser.is_blocked) {
      showToast(
        'Your account must be approved by the Super Admin before sending chat requests.'
      );
      return;
    }

    const introInj = detectSuspiciousInjection(introMessage);
    if (introInj.detected) {
      void logSecurityIntrusionEvent({
        eventType: 'xss_injection_attempt',
        severity: 'critical',
        attemptedEmail: currentUser.email,
        actorUserId: currentUser.id,
        details: `Suspicious ${introInj.matchedRule} in chat request intro message.`,
      });
      showToast('Suspicious code/script detected and blocked.');
      return;
    }

    const reqSpam = trackActionRateAndDetectSpam(`req:${currentUser.id}`, 5, 15_000);
    if (reqSpam.isSpam) {
      if (reqSpam.shouldLog) {
        void logSecurityIntrusionEvent({
          eventType: 'rapid_spam_request',
          severity: 'high',
          attemptedEmail: currentUser.email,
          actorUserId: currentUser.id,
          details: `Rapid chat request flood (${reqSpam.recentCount} attempts in 15s).`,
        });
      }
      showToast('Too many rapid requests. Please wait a moment.');
      return;
    }

    const recipient = profiles.find((p) => p.id === receiverId);
    if (
      !recipient ||
      recipient.verification_status !== 'verified' ||
      recipient.is_blocked
    ) {
      showToast('You can only send chat requests to verified family members.');
      return;
    }

    if (recipient.is_discoverable === false) {
      showToast('This member has set their profile to Private.');
      return;
    }

    // Double-check live discoverability state in Supabase in case recipient toggled Private recently
    const { data: liveRecipientRow, error: liveRecipientErr } = await supabase
      .from('profiles')
      .select('id, is_discoverable')
      .eq('id', receiverId)
      .maybeSingle();
    if (
      !liveRecipientErr &&
      liveRecipientRow &&
      (liveRecipientRow as { is_discoverable?: boolean }).is_discoverable === false
    ) {
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === receiverId ? { ...p, is_discoverable: false } : p
        )
      );
      showToast('This member has set their profile to Private.');
      return;
    }

    const existingRelation = requests.find(
      (r) =>
        (r.sender_id === currentUser.id && r.receiver_id === receiverId) ||
        (r.sender_id === receiverId && r.receiver_id === currentUser.id)
    );
    if (existingRelation) {
      if (
        existingRelation.status === 'rejected' ||
        existingRelation.status === 'blocked'
      ) {
        showToast(
          'This family member declined or blocked previous contact and cannot be messaged again.'
        );
      } else {
        showToast('A chat request or connection already exists with this member.');
      }
      return;
    }

    const allowed = await enforceContentModeration(introMessage);
    if (!allowed) return;

    const nowIso = new Date().toISOString();
    let { error } = await supabase.from('chat_requests').insert({
      sender_id: currentUser.id,
      receiver_id: receiverId,
      intro_message: introMessage,
      status: 'pending',
      video_requested: false,
      request_video_url: null,
      verification_video_url: null,
      verification_expires_at: null,
      updated_at: nowIso,
    });

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        error.message.includes('video_requested') ||
        error.message.includes('request_video_url'))
    ) {
      const retry = await supabase.from('chat_requests').insert({
        sender_id: currentUser.id,
        receiver_id: receiverId,
        intro_message: introMessage,
        status: 'pending',
        verification_video_url: null,
        verification_expires_at: null,
        updated_at: nowIso,
      });
      error = retry.error;
    }

    if (error) {
      const errLower = (error.message || '').toLowerCase();
      if (error.code === '42501' || errLower.includes('row-level security')) {
        showToast('This member has set their profile to Private.');
        return;
      }
      showToast(error.message);
      return;
    }

    void triggerServerPushNotification({
      receiverId,
      senderId: currentUser.id,
      senderName: currentUser.full_name,
      title: 'New Family Chat Request',
      body: `${currentUser.full_name} sent a private family chat request.`,
      eventType: 'chat_request',
    });

    showToast('Chat request sent! Waiting for recipient acceptance.');
    await loadAppData();
  };

  const enforceFlaggedPhotoRemoval = useCallback(
    async (
      msg: ChatMessage,
      result: {
        confidence: number;
        category: string;
        reasoning: string;
        blockedBySafetyFilter?: boolean;
      },
      sourceLabel: string,
      photoBlobOverride?: Blob
    ) => {
      const actorUser = currentUserRef.current;
      if (!actorUser) return;
      const alreadyPurgedLocally =
        Boolean(msg.id) && purgedMessageIdsRef.current.has(msg.id);
      if (msg.id) {
        purgedMessageIdsRef.current.add(msg.id);
        setSafeVerifiedPhotoIds((prev) => {
          if (!(msg.id in prev)) return prev;
          const next = { ...prev };
          delete next[msg.id];
          return next;
        });
        setPhotoScanStatusByMsgId((prev) => {
          if (!(msg.id in prev)) return prev;
          const next = { ...prev };
          delete next[msg.id];
          return next;
        });
      }
      const pct = Math.round(result.confidence * 100);
      const triggeredRule = result.blockedBySafetyFilter
        ? `AI Vision Safety Block (${sourceLabel})`
        : `AI Vision Explicit Modesty Filter (${result.category})`;

      const senderProfile =
        profilesRef.current.find((p) => p.id === msg.sender_id) || actorUser;

      const evidencePath: string | null = null;
      const evidenceUrl: string | null = null;
      const storagePathToRemove = extractChatMediaStoragePath(
        msg.media_path,
        msg.media_url
      );
      void photoBlobOverride;

      // 1. Immediately strip flagged photo from local cache, UI state, and broadcast to peer
      void deleteCachedMedia(actorUser.id, msg.id);
      setLocalReactionsMap((prev) => {
        if (!(msg.id in prev)) return prev;
        const nextMap = { ...prev };
        delete nextMap[msg.id];
        writeLocalReactionsMap(actorUser.id, nextMap);
        return nextMap;
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                is_deleted: true,
                media_url: null,
                media_path: null,
                media_expires_at: null,
                content: MODERATION_REMOVED_MESSAGE,
                reactions: {},
              }
            : m
        )
      );

      const ch = typingChannelRef.current;
      if (ch) {
        void ch
          .send({
            type: 'broadcast',
            event: 'message_moderation_removed',
            payload: {
              messageId: msg.id,
              content: MODERATION_REMOVED_MESSAGE,
            },
          })
          .catch(() => undefined);
      }

      // 2. Delete flagged image file from Supabase Storage (`chat-media`) AND redact/delete row in parallel
      // (Never duplicate flagged explicit media into extra buckets so Supabase Storage stays lean.)
      const removeStorageTask = async () => {
        if (!storagePathToRemove) return;
        const firstRemove = await supabase.storage
          .from('chat-media')
          .remove([storagePathToRemove]);
        if (firstRemove.error) {
          // One brief retry for transient mobile-network hiccups
          await supabase.storage
            .from('chat-media')
            .remove([storagePathToRemove])
            .then(
              (res) => {
                if (res.error) {
                  console.warn(
                    '[moderation] Could not delete flagged file from chat-media:',
                    storagePathToRemove,
                    res.error.message
                  );
                }
              },
              () => undefined
            );
        }
      };

      const removeMessageTask = async () => {
        if (!msg.id || msg.id.startsWith('temp-')) return;
        const { data: updatedRows, error: msgDelErr } = await supabase
          .from('messages')
          .update({
            is_deleted: true,
            media_url: null,
            media_path: null,
            media_expires_at: null,
            content: MODERATION_REMOVED_MESSAGE,
            reactions: {},
          })
          .eq('id', msg.id)
          .select('id');

        if (!msgDelErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
          return;
        }

        // Schema fallback when extended columns (is_deleted / reactions) are absent
        if (
          msgDelErr &&
          (msgDelErr.code === '42703' ||
            msgDelErr.code === 'PGRST204' ||
            msgDelErr.message?.includes('is_deleted') ||
            msgDelErr.message?.includes('reactions'))
        ) {
          const fallbackUpd = await supabase
            .from('messages')
            .update({
              media_url: null,
              media_path: null,
              media_expires_at: null,
              content: MODERATION_REMOVED_MESSAGE,
            })
            .eq('id', msg.id)
            .select('id');
          if (
            !fallbackUpd.error &&
            Array.isArray(fallbackUpd.data) &&
            fallbackUpd.data.length > 0
          ) {
            return;
          }
        }

        // Guaranteed cleanup fallback: hard-delete row if UPDATE was blocked by RLS or updated 0 rows
        const hardDel = await supabase
          .from('messages')
          .delete()
          .eq('id', msg.id);
        if (hardDel.error) {
          console.error(
            '[moderation] Failed to redact or delete flagged message:',
            msg.id,
            msgDelErr?.message || hardDel.error.message
          );
        }
      };

      await Promise.all([removeStorageTask(), removeMessageTask()]);

      // Deduplicate strike increment when sender + receiver or parallel scans flag the same message
      if (alreadyPurgedLocally) {
        return;
      }

      // 3. Apply strike logging (Super Admin is 100% immune to automatic strikes, suspension, device lock & auto-logout)
      const nextStrike = (senderProfile.moderation_flags_count || 0) + 1;
      if (isProtectedSuperAdmin(senderProfile)) {
        const updatedAdmin = normalizeProfile({
          ...senderProfile,
          moderation_flags_count: 0,
          is_blocked: false,
          ban_until: null,
          is_permanently_blocked: false,
          block_reason: null,
        });
        if (updatedAdmin.id === actorUser.id) {
          setCurrentUser(updatedAdmin);
        }
        setProfiles((prev) =>
          prev.map((p) => (p.id === updatedAdmin.id ? updatedAdmin : p))
        );

        await recordModerationEvent({
          targetUser: updatedAdmin,
          actionType: 'bypassed_super_admin_test',
          ruleTriggered: triggeredRule,
          flaggedContent:
            result.reasoning || `Explicit photo removed via ${sourceLabel}`,
          confidenceScore: result.confidence,
          strikeNumber: 0,
          evidenceUrl,
          evidencePath,
          banStatusSnapshot: 'Super Admin Immune (0 Strikes)',
          messageId: msg.id,
          originalContent: msg.content,
          wasBlocked: false,
          notes: `Photo removed for everyone via ${sourceLabel} (${pct}% AI confidence). Super Admin is permanently immune (0 strikes recorded).`,
        });

        if (senderProfile.id === actorUser.id) {
          showToast(
            `Flagged photo removed (${pct}% AI confidence). Super Admin is permanently immune — 0 strikes recorded.`
          );
        }
      } else {
        const escalation = computeStrikeEscalation(nextStrike);
        const updatedMember = normalizeProfile({
          ...senderProfile,
          moderation_flags_count: nextStrike,
          is_blocked: escalation.isBlocked,
          ban_until: escalation.banUntil,
          is_permanently_blocked: escalation.isPermanentlyBlocked,
          block_reason: escalation.blockReason,
        });
        if (updatedMember.id === actorUser.id) {
          setCurrentUser(updatedMember);
          if (escalation.isBlocked) {
            setActiveChatPeerId(null);
          }
        }
        setProfiles((prev) =>
          prev.map((p) => (p.id === updatedMember.id ? updatedMember : p))
        );

        const { error: profErr } = await supabase
          .from('profiles')
          .update({
            moderation_flags_count: nextStrike,
            is_blocked: escalation.isBlocked,
            ban_until: escalation.banUntil,
            is_permanently_blocked: escalation.isPermanentlyBlocked,
            block_reason: escalation.blockReason,
            updated_at: new Date().toISOString(),
          })
          .eq('id', senderProfile.id);

        if (
          profErr &&
          (profErr.code === '42703' || profErr.code === 'PGRST204')
        ) {
          await supabase
            .from('profiles')
            .update({
              moderation_flags_count: nextStrike,
              is_blocked: escalation.isBlocked,
              block_reason: escalation.blockReason,
              updated_at: new Date().toISOString(),
            })
            .eq('id', senderProfile.id);
        } else if (profErr) {
          // Regular member profiles cannot self-modify is_blocked/ban_until due to trigger protection;
          // still persist the incremented moderation_flags_count so Super Admin sees exact strikes.
          await supabase
            .from('profiles')
            .update({
              moderation_flags_count: nextStrike,
              updated_at: new Date().toISOString(),
            })
            .eq('id', senderProfile.id)
            .then(() => undefined, () => undefined);
        }

        await recordModerationEvent({
          targetUser: updatedMember,
          actionType: escalation.actionType,
          ruleTriggered: triggeredRule,
          flaggedContent:
            result.reasoning || `Explicit photo removed via ${sourceLabel}`,
          confidenceScore: result.confidence,
          strikeNumber: nextStrike,
          evidenceUrl,
          evidencePath,
          banStatusSnapshot: escalation.banStatusSnapshot,
          messageId: msg.id,
          originalContent: msg.content,
          wasBlocked: escalation.isBlocked,
          notes: `Deleted for everyone via ${sourceLabel} (${pct}% AI confidence). Violation #${nextStrike} of 5.`,
        });

        if (senderProfile.id === actorUser.id) {
          const warningNotice = formatStrikeWarningMessage(nextStrike);
          setStrikeAlertMessage(warningNotice);
          showToast(warningNotice);
        }

        // Send high-priority alert notification to Super Admin(s) when a strike or lock/ban occurs
        const superAdmins = profilesRef.current.filter(
          (p) => isProtectedSuperAdmin(p) && p.id !== actorUser.id
        );
        for (const adminProf of superAdmins) {
          void triggerServerPushNotification({
            receiverId: adminProf.id,
            senderId: actorUser.id,
            senderName: 'Family Safety AI',
            title: escalation.isBlocked
              ? `🚨 Account Locked · Strike ${nextStrike}/5`
              : `⚠️ Policy Violation · Strike ${nextStrike}/5`,
            body: `${senderProfile.full_name}: Prohibited media removed (${escalation.banStatusSnapshot}).`,
            eventType: 'message',
            messageId: msg.id,
            urgentAlarm: escalation.isBlocked,
          });
        }
      }
    },
    [recordModerationEvent, showToast]
  );

  const runPostSendImageModeration = useCallback(
    async (
      savedMsg: ChatMessage,
      media: ChatMediaPayload,
      senderProfile: FamilyProfile
    ) => {
      autoScannedPhotoIdsRef.current.add(savedMsg.id);
      setPhotoScanStatusByMsgId((prev) => ({
        ...prev,
        [savedMsg.id]: 'scanning',
      }));
      const { allowContextNotes, safeMessageIds } =
        await loadAllowContextNotesAndSafeIds().catch(() => ({
          allowContextNotes: [] as string[],
          safeMessageIds: new Set<string>(),
        }));

      if (safeMessageIds.has(savedMsg.id)) {
        markPhotoVerifiedSafe(senderProfile.id, savedMsg.id, true);
        return;
      }

      const result = await evaluateImageModerationViaApi(
        {
          imageBlob: media.photoBlob,
          rawBlob: media.rawPhotoFile,
          fileName: media.originalFileName,
          caption: savedMsg.content,
          imageBase64: media.moderationThumbnailDataUrl || media.photoDataUrl,
          imageUrl: media.mediaUrl,
          mimeType: media.moderationThumbnailDataUrl
            ? 'image/jpeg'
            : media.photoMimeType,
          allowContextNotes,
          skipLocalCheck: true,
        },
        { timeoutMs: 10000 }
      );

      if (result.flagged) {
        failedPhotoRetryAtRef.current.delete(savedMsg.id);
        await enforceFlaggedPhotoRemoval(
          savedMsg,
          result,
          'Post-Send AI Check',
          media.photoBlob
        );
        return;
      }

      if (
        result.silentBypass ||
        result.category === 'moderation_skipped_offline'
      ) {
        // Fail-open: keep normal family photo visible and retry silently in the background
        autoScannedPhotoIdsRef.current.delete(savedMsg.id);
        setPhotoScanStatusByMsgId((prev) => ({
          ...prev,
          [savedMsg.id]: 'failed',
        }));
        failedPhotoRetryAtRef.current.set(savedMsg.id, Date.now() + 20000);
        schedulePhotoScanRetry(20500);
        return;
      }

      if (result.error || result.category === 'error') {
        const errDetails =
          result.error || result.reasoning || 'Gemini Vision scan failed.';
        setPhotoScanStatusByMsgId((prev) => ({
          ...prev,
          [savedMsg.id]: 'failed',
        }));
        autoScannedPhotoIdsRef.current.delete(savedMsg.id);
        failedPhotoRetryAtRef.current.set(savedMsg.id, Date.now() + 20000);
        schedulePhotoScanRetry(20500);
        const isNonJsonOrOfflineApk =
          isNativeCapacitorPlatform() ||
          /non-json|<!doctype|<html|unexpected token|json/i.test(errDetails);
        if (isNonJsonOrOfflineApk) {
          return;
        }
        console.warn('AI Vision background scan skipped (photo kept visible):', errDetails);
        return;
      }

      if (
        result.quotaSkipped ||
        result.category === 'quota_skipped' ||
        result.verifiedSafe === false ||
        !result.safe
      ) {
        autoScannedPhotoIdsRef.current.delete(savedMsg.id);
        setPhotoScanStatusByMsgId((prev) => ({
          ...prev,
          [savedMsg.id]: 'failed',
        }));
        failedPhotoRetryAtRef.current.set(savedMsg.id, Date.now() + 15000);
        schedulePhotoScanRetry(15500);
        return;
      }

      failedPhotoRetryAtRef.current.delete(savedMsg.id);
      markPhotoVerifiedSafe(senderProfile.id, savedMsg.id, true);
    },
    [
      enforceFlaggedPhotoRemoval,
      markPhotoVerifiedSafe,
      recordModerationEvent,
      schedulePhotoScanRetry,
      showToast,
    ]
  );

  const handleSendMessage = async (
    content: string,
    media?: ChatMediaPayload
  ): Promise<ChatMessage | void> => {
    if (!currentUser || !activeChatPeerId) return;

    if (emergencyKillSwitchRef.current) {
      showToast('Emergency Kill Switch is active. Messaging & uploads are paused.');
      throw new Error('Emergency Kill Switch active.');
    }

    if (currentUser.is_blocked && !isProtectedSuperAdmin(currentUser)) {
      void logSecurityIntrusionEvent({
        eventType: 'blocked_user_tamper',
        severity: 'high',
        attemptedEmail: currentUser.email,
        actorUserId: currentUser.id,
        details: `Blocked user attempted to send a message to ${activeChatPeerId}.`,
      });
      showToast('Blocked accounts cannot send messages.');
      return;
    }

    const msgInj = detectSuspiciousInjection(content);
    if (msgInj.detected) {
      void logSecurityIntrusionEvent({
        eventType: 'xss_injection_attempt',
        severity: 'critical',
        attemptedEmail: currentUser.email,
        actorUserId: currentUser.id,
        details: `Suspicious ${msgInj.matchedRule} blocked in chat message.`,
      });
      showToast('Unsafe script/code pattern blocked and logged.');
      throw new Error('Unsafe script/code pattern blocked.');
    }

    const msgSpam = trackActionRateAndDetectSpam(`msg:${currentUser.id}`, 10, 10_000);
    if (msgSpam.isSpam) {
      if (msgSpam.shouldLog) {
        void logSecurityIntrusionEvent({
          eventType: 'rapid_spam_request',
          severity: 'high',
          attemptedEmail: currentUser.email,
          actorUserId: currentUser.id,
          details: `Rapid message flood detected (${msgSpam.recentCount} messages in 10s).`,
        });
      }
      showToast('You are sending messages too quickly. Please wait a few seconds.');
      throw new Error('Rate limit reached. Please slow down.');
    }

    // Step 3: Verify 1-to-1 chat consent without false-blocking cold-start approved chats or Super Admin
    const senderIsSuperAdmin = isProtectedSuperAdmin(currentUser);
    const activeRequestsSnapshot =
      requestsRef.current.length > 0 ? requestsRef.current : requests;
    let hasAcceptedConsent = activeRequestsSnapshot.some(
      (r) =>
        r.status === 'accepted' &&
        ((r.sender_id === currentUser.id &&
          r.receiver_id === activeChatPeerId) ||
          (r.sender_id === activeChatPeerId &&
            r.receiver_id === currentUser.id))
    );
    const targetPeerProfile = profilesRef.current.find(
      (p) => p.id === activeChatPeerId
    );
    const bothApprovedFamilyMembers = Boolean(
      (currentUser.verification_status === 'verified' || senderIsSuperAdmin) &&
        targetPeerProfile?.verification_status === 'verified' &&
        !targetPeerProfile.is_blocked
    );
    const hasExistingChatThread = messagesRef.current.some(
      (m) =>
        (m.sender_id === currentUser.id &&
          m.receiver_id === activeChatPeerId) ||
        (m.sender_id === activeChatPeerId && m.receiver_id === currentUser.id)
    );

    const ensureFreshAuthSession = async (
      forceRefresh: boolean
    ): Promise<RecoverAndSyncAuthResult> => {
      if (resumeRecoveryPromiseRef.current) {
        try {
          await resumeRecoveryPromiseRef.current;
        } catch {
          // Ignore resume listener errors and proceed with direct single-flight recovery
        }
      }
      const res = await recoverAndSyncAuthSession(supabase.auth, {
        force: forceRefresh,
      });
      if (res.sessionDead) {
        void handleDeadSessionRedirectRef.current(
          res.errorMessage || SESSION_EXPIRED_REDIRECT_MESSAGE
        );
      }
      return res;
    };

    const isUploadOrInsertAuthStale = (err: unknown): boolean => {
      if (!err) return false;
      const errObj =
        typeof err === 'object' && err !== null
          ? (err as { code?: unknown; status?: unknown; message?: unknown })
          : null;
      const errStatus = typeof errObj?.status === 'number' ? errObj.status : 0;
      const errCode = String(errObj?.code || '');
      const msg = (
        err instanceof Error ? err.message : String(errObj?.message ?? err)
      ).toLowerCase();
      return (
        errStatus === 401 ||
        errStatus === 403 ||
        errCode === 'PGRST301' ||
        msg.includes('jwt') ||
        msg.includes('unauthorized') ||
        msg.includes('401')
      );
    };

    const queryLiveChatRequestStatus = async (): Promise<
      'accepted' | 'pending' | 'rejected' | 'blocked' | 'none' | 'unknown'
    > => {
      try {
        const { data: reqRows, error: reqErr } = await supabase
          .from('chat_requests')
          .select('status')
          .or(
            `and(sender_id.eq.${currentUser.id},receiver_id.eq.${activeChatPeerId}),and(sender_id.eq.${activeChatPeerId},receiver_id.eq.${currentUser.id})`
          )
          .limit(5);
        if (reqErr || !Array.isArray(reqRows)) return 'unknown';
        const statuses = reqRows.map((row) =>
          String((row as { status?: string }).status || '').toLowerCase()
        );
        if (statuses.includes('accepted')) return 'accepted';
        if (statuses.includes('blocked')) return 'blocked';
        if (statuses.includes('rejected')) return 'rejected';
        if (statuses.includes('pending')) return 'pending';
        return 'none';
      } catch {
        return 'unknown';
      }
    };

    if (!hasAcceptedConsent) {
      await ensureFreshAuthSession(false);
      const liveStatus = await queryLiveChatRequestStatus();
      if (liveStatus === 'accepted') {
        hasAcceptedConsent = true;
      } else if (
        (liveStatus === 'blocked' || liveStatus === 'rejected') &&
        !senderIsSuperAdmin
      ) {
        showToast('This chat request was declined or blocked.');
        return;
      } else if (
        liveStatus === 'pending' &&
        !senderIsSuperAdmin &&
        !hasExistingChatThread
      ) {
        showToast(
          'Chat request is still pending. Please wait for the recipient to accept.'
        );
        return;
      } else if (
        liveStatus === 'none' &&
        !senderIsSuperAdmin &&
        !bothApprovedFamilyMembers &&
        !hasExistingChatThread
      ) {
        showToast('Chat is locked until the recipient accepts your request.');
        return;
      }
    }

    const isStructuredLiveLoc = parseLiveLocationMarker(
      content.trim()
    ).isLiveLocation;
    const externalUrlsInMessage =
      content.trim() && !isStructuredLiveLoc
        ? extractChatExternalUrls(content)
        : [];
    const hasExternalUrlsInMessage = externalUrlsInMessage.length > 0;

    if (content.trim() && !isStructuredLiveLoc) {
      const moderationText = hasExternalUrlsInMessage
        ? stripExternalUrlsForModeration(content)
        : content;
      if (moderationText) {
        const allowed = await enforceContentModeration(moderationText);
        if (!allowed) return;
      }

      const linkCheck = inspectChatLinkSafety(content);
      if (linkCheck.hasUnsafeLinks && !hasExternalUrlsInMessage) {
        const blockedReason =
          linkCheck.reasons[0] ||
          'Unsafe, shortened, non-HTTPS, or IP-tracking link blocked.';
        const insertBlockedPayload: Record<string, unknown> = {
          sender_id: currentUser.id,
          receiver_id: activeChatPeerId,
          content: LINK_FIREWALL_REMOVED_MESSAGE,
          is_deleted: true,
          status: 'sent',
        };
        let { data: blockedRow, error: blockedErr } = await supabase
          .from('messages')
          .insert(insertBlockedPayload)
          .select('*')
          .single();

        if (
          blockedErr &&
          (blockedErr.code === '42703' ||
            blockedErr.code === 'PGRST204' ||
            blockedErr.message?.includes('is_deleted') ||
            isReceiptColumnMissingError(blockedErr))
        ) {
          const fallbackInsert = await supabase
            .from('messages')
            .insert({
              sender_id: currentUser.id,
              receiver_id: activeChatPeerId,
              content: LINK_FIREWALL_REMOVED_MESSAGE,
            })
            .select('*')
            .single();
          blockedRow = fallbackInsert.data;
        }

        if (blockedRow) {
          const savedBlocked = blockedRow as ChatMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === savedBlocked.id)
              ? prev
              : [...prev, savedBlocked]
          );
          const ch = typingChannelRef.current;
          if (ch) {
            void ch
              .send({
                type: 'broadcast',
                event: 'message_moderation_removed',
                payload: {
                  messageId: savedBlocked.id,
                  content: LINK_FIREWALL_REMOVED_MESSAGE,
                },
              })
              .catch(() => undefined);
          }
        }
        showToast(`Blocked by Family Safety AI: ${blockedReason}`);
        return;
      }
    }

    const optimisticId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const needsPhotoUpload = Boolean(media?.photoBlob && !media.mediaUrl);
    const needsVideoUpload = Boolean(media?.videoBlob && !media.mediaUrl);

    if (needsVideoUpload && !currentUser.can_upload_video) {
      const blockedMsg = 'Video upload is disabled by Super Admin to save storage';
      showToast(blockedMsg);
      throw new Error(blockedMsg);
    }

    // Step A: Instant local pre-upload safety check (<100ms, works offline on Android APK too).
    // Blocks obvious adult website screenshots via filename, caption, raw metadata chunks, and WebView OCR
    // BEFORE uploading anything to Supabase Storage.
    if (needsPhotoUpload && media?.photoBlob) {
      const preUploadHit = await runFastLocalImageModerationCheck({
        fileName: media.originalFileName,
        caption: content,
        rawBlob: media.rawPhotoFile,
        imageBlob: media.photoBlob,
      });
      if (preUploadHit?.flagged) {
        const blockedPhotoPayload: Record<string, unknown> = {
          sender_id: currentUser.id,
          receiver_id: activeChatPeerId,
          content: MODERATION_REMOVED_MESSAGE,
          is_deleted: true,
          status: 'sent',
        };
        let { data: blockedRow, error: blockedErr } = await supabase
          .from('messages')
          .insert(blockedPhotoPayload)
          .select('*')
          .single();

        if (
          blockedErr &&
          (blockedErr.code === '42703' ||
            blockedErr.code === 'PGRST204' ||
            blockedErr.message?.includes('is_deleted') ||
            isReceiptColumnMissingError(blockedErr))
        ) {
          const fallbackInsert = await supabase
            .from('messages')
            .insert({
              sender_id: currentUser.id,
              receiver_id: activeChatPeerId,
              content: MODERATION_REMOVED_MESSAGE,
            })
            .select('*')
            .single();
          blockedRow = fallbackInsert.data;
        }

        const savedBlocked = (blockedRow as ChatMessage | null) ?? {
          id: optimisticId,
          sender_id: currentUser.id,
          receiver_id: activeChatPeerId,
          content: MODERATION_REMOVED_MESSAGE,
          is_deleted: true,
          media_url: null,
          media_path: null,
          media_expires_at: null,
          status: 'sent' as const,
          delivered_at: null,
          read_at: null,
          created_at: new Date().toISOString(),
        };

        setMessages((prev) =>
          prev.some((m) => m.id === savedBlocked.id)
            ? prev
            : [...prev, savedBlocked]
        );

        await enforceFlaggedPhotoRemoval(
          savedBlocked,
          preUploadHit,
          'Pre-Upload Guard'
        );
        return;
      }
    }

    const optimisticMsg: ChatMessage = {
      id: optimisticId,
      sender_id: currentUser.id,
      receiver_id: activeChatPeerId,
      content,
      media_url:
        media?.mediaUrl ?? media?.photoDataUrl ?? media?.videoDataUrl ?? null,
      media_path: media?.mediaPath ?? null,
      media_expires_at: media?.mediaExpiresAt ?? null,
      status: 'sent',
      delivered_at: null,
      read_at: null,
      created_at: new Date().toISOString(),
      _isUploading: needsPhotoUpload || needsVideoUpload,
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    let finalMedia: ChatMediaPayload | undefined = media;
    if (needsPhotoUpload || needsVideoUpload) {
      const preUploadAuth = await ensureFreshAuthSession(false);
      if (preUploadAuth.sessionDead) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        throw new Error(SESSION_EXPIRED_REDIRECT_MESSAGE);
      }
    }
    if (needsPhotoUpload && media?.photoBlob) {
      try {
        let uploaded;
        try {
          uploaded = await uploadChatPhotoToSupabase(
            currentUser.id,
            media.photoBlob
          );
        } catch (uploadErr) {
          if (!isUploadOrInsertAuthStale(uploadErr)) {
            throw uploadErr;
          }
          const recovered = await ensureFreshAuthSession(true);
          if (!recovered.ok) {
            throw uploadErr;
          }
          uploaded = await uploadChatPhotoToSupabase(
            currentUser.id,
            media.photoBlob
          );
        }
        finalMedia = {
          ...media,
          mediaUrl: uploaded.publicUrl,
          mediaPath: uploaded.storagePath,
          mediaExpiresAt: uploaded.expiresAt,
        };
        setMessages((prev) =>
          prev.map((m) =>
            m.id === optimisticId
              ? {
                  ...m,
                  media_url: uploaded.publicUrl,
                  media_path: uploaded.storagePath,
                  media_expires_at: uploaded.expiresAt,
                  _isUploading: false,
                }
              : m
          )
        );
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        throw err;
      }
    } else if (needsVideoUpload && media?.videoBlob) {
      try {
        let uploaded;
        try {
          uploaded = await uploadChatVideoToSupabase(
            currentUser.id,
            media.videoBlob
          );
        } catch (uploadErr) {
          if (!isUploadOrInsertAuthStale(uploadErr)) {
            throw uploadErr;
          }
          const recovered = await ensureFreshAuthSession(true);
          if (!recovered.ok) {
            throw uploadErr;
          }
          uploaded = await uploadChatVideoToSupabase(
            currentUser.id,
            media.videoBlob
          );
        }
        if (media.videoDataUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(media.videoDataUrl);
          } catch {
            // ignore
          }
        }
        finalMedia = {
          ...media,
          mediaUrl: uploaded.publicUrl,
          mediaPath: uploaded.storagePath,
          mediaExpiresAt: uploaded.expiresAt,
        };
        setMessages((prev) =>
          prev.map((m) =>
            m.id === optimisticId
              ? {
                  ...m,
                  media_url: uploaded.publicUrl,
                  media_path: uploaded.storagePath,
                  media_expires_at: uploaded.expiresAt,
                  _isUploading: false,
                }
              : m
          )
        );
      } catch (err) {
        if (media.videoDataUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(media.videoDataUrl);
          } catch {
            // ignore
          }
        }
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        throw err;
      }
    }

    const insertPayload: Record<string, unknown> = {
      sender_id: currentUser.id,
      receiver_id: activeChatPeerId,
      content,
      status: 'sent',
    };
    if (finalMedia?.mediaUrl) {
      insertPayload.media_url = finalMedia.mediaUrl;
      insertPayload.media_path = finalMedia.mediaPath;
      insertPayload.media_expires_at = finalMedia.mediaExpiresAt;
    }

    const performMessageInsert = async () => {
      const res = await supabase
        .from('messages')
        .insert(insertPayload)
        .select('*')
        .single();
      // Backward-compatible fallback if status column hasn't been migrated yet
      if (res.error && isReceiptColumnMissingError(res.error)) {
        const legacyPayload = { ...insertPayload };
        delete legacyPayload.status;
        return supabase
          .from('messages')
          .insert(legacyPayload)
          .select('*')
          .single();
      }
      return res;
    };

    const isMediaColMissingError = (err: { code?: string; message?: string } | null) =>
      Boolean(
        err &&
          finalMedia &&
          (err.code === '42703' ||
            err.code === 'PGRST204' ||
            (err.message || '').includes('media_url'))
      );

    // Ensure session JWT is fresh before first insert (fast ~1ms when healthy)
    const preInsertAuth = await ensureFreshAuthSession(false);
    if (preInsertAuth.sessionDead) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      throw new Error(SESSION_EXPIRED_REDIRECT_MESSAGE);
    }

    let data: unknown = null;
    let error: {
      code?: string;
      message?: string;
      details?: string;
      hint?: string;
      status?: number;
    } | null = null;

    const coldStartRetryDelaysMs = [0, 800, 1500];
    let confirmedLiveReqStatus:
      | 'accepted'
      | 'pending'
      | 'rejected'
      | 'blocked'
      | 'none'
      | 'unknown' = hasAcceptedConsent ? 'accepted' : 'unknown';

    for (let attempt = 0; attempt < coldStartRetryDelaysMs.length; attempt += 1) {
      const delay = coldStartRetryDelaysMs[attempt];
      if (attempt > 0) {
        // Silent cold-start recovery: refresh Supabase auth session and back off (800ms -> 1500ms)
        await ensureFreshAuthSession(true);
        await new Promise((resolve) => window.setTimeout(resolve, delay));
      }

      try {
        const res = await performMessageInsert();
        data = res.data;
        error = res.error ? { ...res.error, status: res.status } : null;
      } catch (thrown) {
        data = null;
        error =
          typeof thrown === 'object' && thrown !== null
            ? (thrown as { code?: string; message?: string; status?: number })
            : { message: String(thrown) };
      }

      if (!error && data) {
        break;
      }

      if (isMediaColMissingError(error)) {
        break;
      }

      // If this was an RLS 42501 error on a genuinely pending/declined request (not an existing/approved/super_admin chat), avoid unnecessary delay
      if (
        attempt === 0 &&
        error?.code === '42501' &&
        !hasAcceptedConsent &&
        !senderIsSuperAdmin &&
        !hasExistingChatThread
      ) {
        await ensureFreshAuthSession(true);
        confirmedLiveReqStatus = await queryLiveChatRequestStatus();
        if (
          confirmedLiveReqStatus === 'pending' ||
          confirmedLiveReqStatus === 'rejected' ||
          confirmedLiveReqStatus === 'blocked'
        ) {
          break;
        }
      }
    }

    let finalAuthRecoveryOffline = false;
    let finalAuthRecoveryDead = false;
    if (error && isUploadOrInsertAuthStale(error)) {
      const finalRecovery = await ensureFreshAuthSession(true);
      finalAuthRecoveryOffline = finalRecovery.offline;
      finalAuthRecoveryDead = Boolean(finalRecovery.sessionDead);
      if (finalRecovery.ok) {
        try {
          const finalRes = await performMessageInsert();
          if (!finalRes.error && finalRes.data) {
            data = finalRes.data;
            error = null;
          } else if (finalRes.error) {
            error = { ...finalRes.error, status: finalRes.status };
          }
        } catch (thrown) {
          data = null;
          error =
            typeof thrown === 'object' && thrown !== null
              ? (thrown as { code?: string; message?: string; status?: number })
              : { message: String(thrown) };
        }
      }
    }

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      const isMediaColMissing = isMediaColMissingError(error);
      const errCode = String(error.code || '');
      const errMsgLower = String(error.message || '').toLowerCase();
      const errStatus = typeof error.status === 'number' ? error.status : 0;
      const isTransientWakeup =
        isNetworkError(error) ||
        errStatus >= 500 ||
        errCode === '57P03' ||
        errCode === 'PGRST002' ||
        errMsgLower.includes('schema cache') ||
        errMsgLower.includes('starting up') ||
        errMsgLower.includes('service unavailable') ||
        errMsgLower.includes('bad gateway') ||
        errMsgLower.includes('gateway timeout');
      const isAuthStale =
        errStatus === 401 ||
        errCode === 'PGRST301' ||
        errMsgLower.includes('jwt') ||
        errMsgLower.includes('unauthorized');

      let errMsg: string;
      if (isMediaColMissing) {
        errMsg =
          'Run Storage & Auto-Cleanup SQL in Super Admin Dashboard to enable chat photos.';
      } else if (isTransientWakeup) {
        errMsg =
          'Connection was waking up. Please tap Send again in a moment.';
      } else if (isAuthStale) {
        if (finalAuthRecoveryDead) {
          errMsg = SESSION_EXPIRED_REDIRECT_MESSAGE;
          void handleDeadSessionRedirectRef.current(errMsg);
        } else {
          const isOfflineNow =
            finalAuthRecoveryOffline ||
            (typeof navigator !== 'undefined' && navigator.onLine === false);
          errMsg = isOfflineNow
            ? 'No internet connection. Please check your network and try again.'
            : 'Unable to verify your session right now. Please check your connection and try again.';
        }
      } else if (errCode === '42501' || errMsgLower.includes('row-level security')) {
        if (confirmedLiveReqStatus === 'unknown') {
          confirmedLiveReqStatus = await queryLiveChatRequestStatus();
        }
        if (confirmedLiveReqStatus === 'pending') {
          errMsg =
            'Chat request is still pending. Please wait for the recipient to accept.';
        } else if (
          confirmedLiveReqStatus === 'rejected' ||
          confirmedLiveReqStatus === 'blocked'
        ) {
          errMsg = 'This chat request was declined or blocked.';
        } else if (
          confirmedLiveReqStatus === 'none' &&
          !hasAcceptedConsent &&
          !hasExistingChatThread &&
          !bothApprovedFamilyMembers &&
          !senderIsSuperAdmin
        ) {
          errMsg = 'Chat request has not been accepted yet.';
        } else {
          errMsg =
            'Temporary connection delay while verifying chat. Please tap Send again.';
        }
      } else {
        errMsg = 'Could not send message right now. Please try again.';
      }
      showToast(errMsg);
      throw new Error(errMsg);
    }

    if (data) {
      const saved = data as ChatMessage;
      clearPendingAutoReplyTimer(activeChatPeerId);
      setMessages((prev) => {
        if (prev.some((m) => m.id === saved.id)) {
          return prev.filter((m) => m.id !== optimisticId);
        }
        return prev.map((m) => (m.id === optimisticId ? saved : m));
      });

      if (hasExternalUrlsInMessage) {
        const inspectEndpoint = buildBackendApiUrl('/api/inspect-link');
        if (inspectEndpoint) {
          void (async () => {
            try {
              const { data: sessData } = await supabase.auth.getSession();
              const token = sessData?.session?.access_token;
              if (!token) return;
              await Promise.all(
                externalUrlsInMessage.slice(0, 5).map((rawUrl) =>
                  fetch(inspectEndpoint, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ url: rawUrl }),
                  }).catch(() => undefined)
                )
              );
            } catch {
              // Best-effort cache warm only
            }
          })();
        }
      }

      const prevClearedIso = clearedChatsMapRef.current[activeChatPeerId];
      if (prevClearedIso) {
        const prevClearedMs = new Date(prevClearedIso).getTime();
        const savedMs = new Date(saved.created_at).getTime();
        if (Number.isFinite(savedMs) && savedMs <= prevClearedMs) {
          const adjustedIso = new Date(savedMs - 1).toISOString();
          const nextMap = {
            ...clearedChatsMapRef.current,
            [activeChatPeerId]: adjustedIso,
          };
          setClearedChatsMap(nextMap);
          writeClearedChatsMap(currentUser.id, nextMap);
        }
      }

      // If Auto-Download Media is ON, cache the sender's own uploaded video locally
      // for offline playback within its 24h lifetime (without persisting past 24h).
      if (
        autoCacheMediaEnabled &&
        finalMedia?.videoBlob &&
        finalMedia.videoBlob.size <= MAX_CACHEABLE_VIDEO_BYTES
      ) {
        const senderUid = currentUser.id;
        const videoBlobCopy = finalMedia.videoBlob;
        void putCachedMedia(senderUid, {
          messageId: saved.id,
          peerId: activeChatPeerId,
          kind: 'video',
          blob: videoBlobCopy,
          mimeType: finalMedia.videoMimeType || videoBlobCopy.type || 'video/mp4',
          isWatermarked: false,
        }).then((ok) => {
          if (!ok) return;
          autoCachedAttemptedRef.current.add(`${senderUid}::${saved.id}`);
        });
      }

      // Post-Send Asynchronous AI Vision Safety Check (only for photos, never blocks legitimate uploads)
      const isImageAttachment =
        Boolean(finalMedia) &&
        !finalMedia?.videoBlob &&
        !isVoiceNoteMedia(saved) &&
        !isPdfDocumentMedia(saved) &&
        !isVideoMedia(saved) &&
        Boolean(
          finalMedia?.moderationThumbnailDataUrl ||
            finalMedia?.photoDataUrl ||
            finalMedia?.photoBlob ||
            finalMedia?.mediaUrl
        );

      if (isImageAttachment && finalMedia) {
        void runPostSendImageModeration(saved, finalMedia, currentUser);
      }

      const peerName =
        profilesRef.current.find((p) => p.id === activeChatPeerId)?.full_name ||
        'Family Member';
      const isVoice = isVoiceNoteMedia(saved);
      const isPdf = isPdfDocumentMedia(saved);
      const isVideo = isVideoMedia(saved);
      const auditEventType: ActivityAuditEventType = isVoice
        ? 'message_voice_sent'
        : isPdf || isVideo || Boolean(finalMedia?.mediaUrl)
          ? 'message_media_sent'
          : 'message_text_sent';
      const auditKindLabel = isVoice
        ? 'Voice Note'
        : isPdf
          ? 'PDF Document'
          : isVideo
            ? 'Video (24h)'
            : finalMedia?.mediaUrl
              ? 'Photo'
              : 'Text Message';
      void logActivityAuditEvent({
        peerId: activeChatPeerId,
        eventType: auditEventType,
        summary: `${currentUser.full_name} → ${peerName} (${auditKindLabel})`,
      });

      // Always dispatch high-priority FCM push with exact messageId (never skip based on lingering
      // online presence when recipient just minimized/locked screen). Recipient deduplicates strictly
      // by exact message.id and stays quiet if actively viewing this chat in the foreground.
      {
        const trimmedContent = content.trim();
        const isModeratedPreview =
          Boolean(saved.is_deleted) ||
          trimmedContent.includes('Removed by Family Safety AI') ||
          trimmedContent === LINK_FIREWALL_REMOVED_MESSAGE;
        const bodyWithoutQuote = trimmedContent.startsWith('↩ ')
          ? trimmedContent.includes('\n\n')
            ? trimmedContent.slice(trimmedContent.indexOf('\n\n') + 2).trim()
            : trimmedContent
          : trimmedContent;
        const gifPreviewMatch = parseGifMessageMarker(bodyWithoutQuote);
        const cardPreviewMatch = !gifPreviewMatch.isGif
          ? parseIslamicCardMarker(bodyWithoutQuote)
          : { isCard: false, card: null, caption: bodyWithoutQuote };
        const liveLocPreviewMatch =
          !gifPreviewMatch.isGif && !cardPreviewMatch.isCard
            ? parseLiveLocationMarker(bodyWithoutQuote)
            : { isLiveLocation: false, payload: null, caption: bodyWithoutQuote };
        const pushPreview = isModeratedPreview
          ? 'Message checked by Family Safety AI'
          : finalMedia
            ? isPdfDocumentMedia(saved)
              ? 'Sent a PDF document'
              : isVoiceNoteMedia(saved)
                ? 'Sent a voice note'
                : isVideoMedia(saved)
                  ? 'Sent a video'
                  : 'Sent a photo'
            : cardPreviewMatch.isCard
              ? cardPreviewMatch.card
                ? `Sent ${cardPreviewMatch.card.title} greeting card`
                : 'Sent an Islamic greeting card'
              : liveLocPreviewMatch.isLiveLocation
                ? 'Started sharing live location'
                : gifPreviewMatch.isGif
                  ? 'Sent a GIF'
                  : trimmedContent.slice(0, 120) || 'New family message';
        void triggerServerPushNotification({
          receiverId: activeChatPeerId,
          senderId: currentUser.id,
          senderName: currentUser.full_name,
          senderAvatar: currentUser.avatar_url,
          title: currentUser.full_name,
          body: pushPreview,
          eventType: 'message',
          messageId: saved.id,
        });
      }
      return saved;
    }
  };

  const handleRecordCallHistory = useCallback(
    async (peerId: string, summaryText: string) => {
      const user = currentUserRef.current;
      if (!user || !summaryText.trim()) return;

      const optimisticId = `temp-call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const optimisticMsg: ChatMessage = {
        id: optimisticId,
        sender_id: user.id,
        receiver_id: peerId,
        content: summaryText,
        status: 'sent',
        delivered_at: null,
        read_at: null,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticMsg]);

      const insertPayload: Record<string, unknown> = {
        sender_id: user.id,
        receiver_id: peerId,
        content: summaryText,
        status: 'sent',
      };

      let { data, error } = await supabase
        .from('messages')
        .insert(insertPayload)
        .select('*')
        .single();

      if (error && isReceiptColumnMissingError(error)) {
        const retry = await supabase
          .from('messages')
          .insert({
            sender_id: user.id,
            receiver_id: peerId,
            content: summaryText,
          })
          .select('*')
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (!error && data) {
        const saved = data as ChatMessage;
        setMessages((prev) => {
          if (prev.some((m) => m.id === saved.id)) {
            return prev.filter((m) => m.id !== optimisticId);
          }
          return prev.map((m) => (m.id === optimisticId ? saved : m));
        });
      }

      const parsedCall = parseCallHistoryContent(summaryText);
      const peerName =
        profilesRef.current.find((p) => p.id === peerId)?.full_name ||
        'Family Member';
      let durationSec: number | null = null;
      if (parsedCall) {
        const durMatch = parsedCall.label.match(/(\d{1,2}):(\d{2})$/);
        if (durMatch) {
          durationSec = Number(durMatch[1]) * 60 + Number(durMatch[2]);
        }
      }
      const eventType: ActivityAuditEventType =
        parsedCall?.outcome === 'missed'
          ? 'call_missed'
          : parsedCall?.outcome === 'declined'
            ? 'call_declined'
            : 'call_completed';

      void logActivityAuditEvent({
        peerId,
        eventType,
        callType: parsedCall?.callType === 'video' ? 'video' : 'voice',
        callStatus:
          parsedCall?.outcome === 'missed'
            ? 'Missed'
            : parsedCall?.outcome === 'declined'
              ? 'Declined'
              : 'Completed',
        durationSeconds: durationSec,
        summary: `${user.full_name} → ${peerName} (${parsedCall?.label || summaryText})`,
      });
    },
    [logActivityAuditEvent]
  );

  const handleDeclineWaitingCall = useCallback(() => {
    const target = waitingCallRef.current;
    const uid = currentUserRef.current?.id;
    if (!target) return;

    waitingCallRef.current = null;
    setWaitingCall(null);
    rememberDismissedCallId(target.callId);
    polledCallIdsRef.current.delete(target.callId);
    void syncCallsTableRow('update', { callId: target.callId, status: 'rejected' });
    void dismissCallNotificationInSw(target.callId);
    void handleRecordCallHistory(
      target.peer.id,
      formatMissedCallBubble(target.callType)
    );

    if (!uid) return;
    sendOneShotCallRoomSignal(target.callId, target.peer.id, 'reject', {
      receiverId: uid,
      reason: 'busy',
      historyRecorded: true,
    });
    void sendAutoReplyToPeerRef.current(target.peer.id, {
      callId: target.callId,
      reason: 'declined',
    });
  }, [
    handleRecordCallHistory,
    rememberDismissedCallId,
    sendOneShotCallRoomSignal,
    syncCallsTableRow,
  ]);

  const handleEndAndAcceptWaitingCall = useCallback(() => {
    const nextCall = waitingCallRef.current;
    if (!nextCall) return;

    if (waitingPromoteDelayTimerRef.current !== null) {
      window.clearTimeout(waitingPromoteDelayTimerRef.current);
      waitingPromoteDelayTimerRef.current = null;
    }
    if (waitingSwitchTimerRef.current !== null) {
      window.clearTimeout(waitingSwitchTimerRef.current);
      waitingSwitchTimerRef.current = null;
    }

    waitingCallRef.current = null;
    setWaitingCall(null);
    void dismissCallNotificationInSw(nextCall.callId);

    stopMediaStream(activeCallLocalStreamRef.current);
    activeCallLocalStreamRef.current = null;
    setActiveCallSession(null);

    waitingSwitchTimerRef.current = window.setTimeout(() => {
      waitingSwitchTimerRef.current = null;
      if (emergencyKillSwitchRef.current) return;
      setAutoAcceptCallId(nextCall.callId);
      setActiveCallSession({
        callId: nextCall.callId,
        roomId: nextCall.roomId,
        peer: nextCall.peer,
        callType: nextCall.callType,
        direction: 'incoming',
        phase: 'incoming_ringing',
      });
    }, 350);
  }, []);

  const handleStartCall = useCallback(
    async (callType: CallKind) => {
      if (!currentUser || !activePeer) return;
      if (emergencyKillSwitchRef.current) {
        showToast('Emergency Kill Switch is active. Voice & video calls are paused.');
        return;
      }
      if (activeCallSessionRef.current) {
        showToast('You are already in an active call.');
        return;
      }

      const isPeerRestricted = Boolean(
        activePeer.is_blocked ||
          activePeer.is_permanently_blocked ||
          (activePeer.ban_until &&
            new Date(activePeer.ban_until).getTime() > Date.now())
      );
      const isSelfRestricted = Boolean(
        !isProtectedSuperAdmin(currentUser) &&
          (currentUser.is_blocked ||
            currentUser.is_permanently_blocked ||
            (currentUser.ban_until &&
              new Date(currentUser.ban_until).getTime() > Date.now()))
      );
      if (isPeerRestricted || isSelfRestricted) {
        showToast('Calling is unavailable while this member is restricted.');
        return;
      }

      // Synchronously unlock Web Audio inside user gesture before async getUserMedia
      unlockCallRingtoneAudio();

      try {
        // Ensure Realtime socket JWT is fresh before dialing repeat calls
        if (!supabase.realtime.isConnected()) {
          void reconnectSupabaseRealtime();
        }
        const stream = await acquireCallMediaStream(callType, 'user');
        const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const roomId = getChatRoomId(currentUser.id, activePeer.id);
        activeCallLocalStreamRef.current = stream;

        const nextSession: ActiveCallSession = {
          callId,
          roomId,
          peer: activePeer,
          callType,
          direction: 'outgoing',
          phase: 'outgoing_ringing',
        };
        activeCallSessionRef.current = nextSession;
        setActiveCallSession(nextSession);

        // Expire any lingering old `ringing` rows from this caller first, then insert fresh call row for 1.5s polling
        void syncCallsTableRow('expire_stale_for_caller', {
          callerId: currentUser.id,
        }).then(() =>
          syncCallsTableRow('insert', {
            callId,
            roomId,
            callerId: currentUser.id,
            receiverId: activePeer.id,
            callerName: currentUser.full_name,
            callerAvatar: currentUser.avatar_url,
            callType,
            status: 'ringing',
          })
        );

        // Also send high-priority lock-screen FCM push alert
        void triggerServerPushNotification({
          receiverId: activePeer.id,
          senderId: currentUser.id,
          senderName: currentUser.full_name,
          senderAvatar: currentUser.avatar_url,
          title: `${callType === 'video' ? '📹' : '📞'} Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call from ${currentUser.full_name}`,
          body: `Tap to answer ${currentUser.full_name}.`,
          eventType: 'call',
          callId,
          callType,
        });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Camera or microphone permission was denied.'
        );
      }
    },
    [activePeer, currentUser, showToast, syncCallsTableRow]
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!currentUser) return;
      const uid = currentUser.id;
      const targetMsg = messagesRef.current.find((m) => m.id === messageId);
      const currentReactions: Record<string, string[]> = {
        ...((targetMsg?.reactions && Object.keys(targetMsg.reactions).length > 0
          ? targetMsg.reactions
          : localReactionsRef.current[messageId]) || {}),
      };

      const alreadyReactedWithThisEmoji = Array.isArray(currentReactions[emoji])
        ? currentReactions[emoji].includes(uid)
        : false;

      // WhatsApp-style single active reaction per user on a message
      const nextReactions: Record<string, string[]> = {};
      for (const [key, users] of Object.entries(currentReactions)) {
        if (!Array.isArray(users)) continue;
        const filtered = users.filter((id) => id !== uid);
        if (filtered.length > 0) {
          nextReactions[key] = filtered;
        }
      }
      if (!alreadyReactedWithThisEmoji) {
        nextReactions[emoji] = [...(nextReactions[emoji] || []), uid];
      }

      setLocalReactionsMap((prev) => {
        const nextMap = { ...prev, [messageId]: nextReactions };
        writeLocalReactionsMap(uid, nextMap);
        return nextMap;
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, reactions: nextReactions } : m
        )
      );

      // Broadcast instantaneously over the active 1-to-1 room channel
      const ch = typingChannelRef.current;
      if (ch) {
        void ch
          .send({
            type: 'broadcast',
            event: 'message_reaction',
            payload: { messageId, reactions: nextReactions },
          })
          .catch(() => undefined);
      }

      // Best-effort DB persistence when messages.reactions JSONB column exists
      if (!messageId.startsWith('temp-')) {
        try {
          await supabase
            .from('messages')
            .update({ reactions: nextReactions })
            .eq('id', messageId);
        } catch {
          // Non-fatal if DB column hasn't been migrated yet
        }
      }
    },
    [currentUser]
  );

  const handleClearChat = useCallback(
    async (peerId: string) => {
      if (!currentUser) return;
      const uid = currentUser.id;
      let maxExistingMsgMs = 0;
      for (const m of messagesRef.current) {
        if (
          (m.sender_id === uid && m.receiver_id === peerId) ||
          (m.sender_id === peerId && m.receiver_id === uid)
        ) {
          const t = new Date(m.created_at).getTime();
          if (Number.isFinite(t) && t > maxExistingMsgMs) {
            maxExistingMsgMs = t;
          }
        }
      }
      const clearedAtIso = new Date(
        Math.max(Date.now(), maxExistingMsgMs)
      ).toISOString();

      const nextMap: Record<string, string> = {
        ...clearedChatsMapRef.current,
        [peerId]: clearedAtIso,
      };
      setClearedChatsMap(nextMap);
      writeClearedChatsMap(uid, nextMap);
      void clearCachedMediaByPeer(uid, peerId);
      setRestoredMessages((prev) =>
        prev.filter((m) => m.sender_id !== peerId && m.receiver_id !== peerId)
      );

      const unreadIds = messagesRef.current
        .filter(
          (m) =>
            m.sender_id === peerId &&
            m.receiver_id === uid &&
            resolveMessageStatus(m) !== 'read' &&
            !m.id.startsWith('temp-')
        )
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        const nowIso = new Date().toISOString();
        setMessages((prev) =>
          prev.map((m) =>
            unreadIds.includes(m.id) ? { ...m, read_at: nowIso } : m
          )
        );
        void supabase
          .from('messages')
          .update({ read_at: nowIso })
          .in('id', unreadIds)
          .eq('receiver_id', uid)
          .then(() => undefined, () => undefined);
      }

      // Persist per-user cleared timestamp in Supabase auth user_metadata (zero schema changes)
      void supabase.auth
        .updateUser({
          data: {
            cleared_chats: nextMap,
          },
        })
        .catch(() => undefined);

      const peerName =
        profilesRef.current.find((p) => p.id === peerId)?.full_name ||
        'Family Member';
      void logActivityAuditEvent({
        peerId,
        eventType: 'chat_cleared',
        summary: `${currentUser.full_name} cleared chat with ${peerName}`,
      });

      showToast('Chat cleared for you.');
    },
    [currentUser, logActivityAuditEvent, showToast]
  );

  const handleDeleteMessage = useCallback(
    async (
      msg: ChatMessage,
      mode: 'everyone' | 'me',
      options?: { deleteLocalMedia?: boolean }
    ) => {
      if (!currentUser) return;
      const uid = currentUser.id;
      const peerId =
        msg.sender_id === uid ? msg.receiver_id : msg.sender_id;
      const peerName =
        profilesRef.current.find((p) => p.id === peerId)?.full_name ||
        'Family Member';
      const shouldDeleteLocalMedia = options?.deleteLocalMedia ?? true;
      const hasMediaAttachment = Boolean(msg.media_url || msg.media_path);

      if (mode === 'me') {
        if (shouldDeleteLocalMedia) {
          void deleteMessageDeviceMedia(uid, msg.id, msg.media_url);
          setRestoredMessages((prev) => prev.filter((m) => m.id !== msg.id));
        }
        setHiddenMessageIds((prev) => {
          if (prev.includes(msg.id)) return prev;
          const next = [...prev, msg.id];
          writeHiddenMessageIds(uid, next);
          return next;
        });
        void logActivityAuditEvent({
          peerId,
          eventType: 'message_deleted_me',
          summary: `${currentUser.full_name} deleted a message for self in chat with ${peerName}`,
        });
        showToast(
          hasMediaAttachment
            ? shouldDeleteLocalMedia
              ? 'Message & downloaded media deleted from device.'
              : 'Message deleted for you (downloaded media kept).'
            : 'Message deleted for you.'
        );
        return;
      }

      // Delete for everyone (sender only)
      if (msg.sender_id !== uid) return;

      liveLocationDeletedIdsRef.current.add(msg.id);
      if (liveLocationSessionRef.current?.messageId === msg.id) {
        if (liveLocationWatchRef.current) {
          const ctrl = liveLocationWatchRef.current;
          liveLocationWatchRef.current = null;
          void ctrl.stop('stopped');
        }
        setLiveLocationSession(null);
      }

      if (shouldDeleteLocalMedia) {
        void deleteMessageDeviceMedia(uid, msg.id, msg.media_url);
      }
      setRestoredMessages((prev) =>
        prev.filter((m) => m.id !== msg.id)
      );
      if (msg.media_path) {
        await supabase.storage
          .from('chat-media')
          .remove([msg.media_path])
          .catch(() => undefined);
      }

      // Optimistically mark deleted for both sides and clear reactions/media locally
      setLocalReactionsMap((prev) => {
        if (!(msg.id in prev)) return prev;
        const nextMap = { ...prev };
        delete nextMap[msg.id];
        writeLocalReactionsMap(uid, nextMap);
        return nextMap;
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                is_deleted: true,
                content: DELETED_FOR_EVERYONE_SENTINEL,
                media_url: null,
                media_path: null,
                media_expires_at: null,
                reactions: {},
              }
            : m
        )
      );

      // Broadcast instantaneously over the active 1-to-1 room channel
      const ch = typingChannelRef.current;
      if (ch) {
        void ch
          .send({
            type: 'broadcast',
            event: 'message_deleted',
            payload: { messageId: msg.id },
          })
          .catch(() => undefined);
      }

      if (!msg.id.startsWith('temp-')) {
        const { error: fullErr } = await supabase
          .from('messages')
          .update({
            is_deleted: true,
            content: DELETED_FOR_EVERYONE_SENTINEL,
            media_url: null,
            media_path: null,
            media_expires_at: null,
            reactions: {},
          })
          .eq('id', msg.id)
          .eq('sender_id', uid);

        if (
          fullErr &&
          (fullErr.code === '42703' ||
            fullErr.code === 'PGRST204' ||
            fullErr.message?.includes('is_deleted') ||
            fullErr.message?.includes('reactions'))
        ) {
          // Graceful fallback when is_deleted or reactions columns aren't migrated yet
          await supabase
            .from('messages')
            .update({
              content: DELETED_FOR_EVERYONE_SENTINEL,
              media_url: null,
              media_path: null,
              media_expires_at: null,
            })
            .eq('id', msg.id)
            .eq('sender_id', uid);
        }
      }

      void logActivityAuditEvent({
        peerId,
        eventType: 'message_deleted_everyone',
        summary: `${currentUser.full_name} deleted a message for everyone in chat with ${peerName}`,
      });

      showToast('Message deleted for everyone.');
    },
    [currentUser, logActivityAuditEvent, showToast]
  );

  const purgeUnsafeLinkMessage = useCallback(
    async (msg: ChatMessage) => {
      if (!currentUser) return;
      if (msg.content && extractChatExternalUrls(msg.content).length > 0) {
        return;
      }
      const uid = currentUser.id;
      const canPurgeInDb =
        msg.sender_id === uid || isProtectedSuperAdmin(currentUser);

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                is_deleted: true,
                content: LINK_FIREWALL_REMOVED_MESSAGE,
                media_url: null,
                media_path: null,
                media_expires_at: null,
                reactions: {},
              }
            : m
        )
      );

      const ch = typingChannelRef.current;
      if (ch) {
        void ch
          .send({
            type: 'broadcast',
            event: 'message_moderation_removed',
            payload: {
              messageId: msg.id,
              content: LINK_FIREWALL_REMOVED_MESSAGE,
            },
          })
          .catch(() => undefined);
      }

      if (canPurgeInDb && !msg.id.startsWith('temp-')) {
        const { error: updateErr } = await supabase
          .from('messages')
          .update({
            is_deleted: true,
            content: LINK_FIREWALL_REMOVED_MESSAGE,
            media_url: null,
            media_path: null,
            media_expires_at: null,
            reactions: {},
          })
          .eq('id', msg.id);

        if (
          updateErr &&
          (updateErr.code === '42703' ||
            updateErr.code === 'PGRST204' ||
            updateErr.message?.includes('is_deleted') ||
            updateErr.message?.includes('reactions'))
        ) {
          await supabase
            .from('messages')
            .update({
              content: LINK_FIREWALL_REMOVED_MESSAGE,
              media_url: null,
              media_path: null,
              media_expires_at: null,
            })
            .eq('id', msg.id)
            .then(() => undefined, () => undefined);
        }
      }

      showToast('Unsafe or IP-tracking link blocked by Family Safety AI.');
    },
    [currentUser, showToast]
  );

  const getActingAdminSummary = () => {
    const actorName = currentUser?.full_name || 'Admin';
    return canOpenSuperAdminDashboard
      ? `Super Admin (${actorName})`
      : `Helper Admin (${actorName})`;
  };

  const canActorModerateTarget = (
    target: FamilyProfile | undefined | null
  ): string | null => {
    if (!target) return 'Member profile not found.';
    if (isProtectedSuperAdmin(target)) {
      return 'Super Admin account is permanently immune and cannot be modified.';
    }
    if (isHelperAdmin) {
      if (target.id === currentUser?.id) {
        return 'Helper Admins cannot moderate their own account.';
      }
      if (isHelperAdminProfile(target, helperAdminIds)) {
        return 'Helper Admins cannot view or moderate another Helper Admin account.';
      }
    }
    return null;
  };

  const handleToggleHelperAdminRole = async (
    profileId: string,
    makeHelper: boolean
  ) => {
    if (!canOpenSuperAdminDashboard) {
      showToast('Only the Super Admin can assign or remove Helper Admins.');
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;
    if (isProtectedSuperAdmin(target)) {
      showToast('Super Admin role cannot be changed.');
      return;
    }

    if (makeHelper) {
      const otherHelpersCount = profiles.filter(
        (p) =>
          !isProtectedSuperAdmin(p) &&
          p.id !== profileId &&
          isHelperAdminProfile(p, helperAdminIds)
      ).length;
      if (otherHelpersCount >= MAX_HELPER_ADMINS) {
        showToast(
          `Maximum of ${MAX_HELPER_ADMINS} Helper Admins already assigned. Demote one first.`
        );
        return;
      }
      if (target.is_blocked) {
        showToast('Unban this member before promoting them to Helper Admin.');
        return;
      }
    }

    const nextRole = makeHelper ? 'helper_admin' : 'member';
    const { error: profileRoleErr } = await supabase
      .from('profiles')
      .update({
        role: nextRole,
        is_admin: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    const settingsSaveRes = await saveHelperAdminStatusToAppSettings(
      profileId,
      makeHelper,
      currentUser?.id
    );

    if (profileRoleErr && !settingsSaveRes.ok) {
      showToast(
        'Run "Helper Admin Role & Guardrails SQL" in Database & SQL tab to persist Helper Admin roles.'
      );
      return;
    }

    const nextHelperIds = makeHelper
      ? Array.from(new Set([...helperAdminIds, profileId])).slice(
          0,
          MAX_HELPER_ADMINS
        )
      : helperAdminIds.filter((id) => id !== profileId);
    setHelperAdminIds(nextHelperIds);
    writeCachedHelperAdminIds(nextHelperIds);
    setProfiles((prev) =>
      prev.map((p) =>
        p.id === profileId
          ? normalizeProfile({ ...p, role: nextRole, is_admin: false })
          : p
      )
    );

    if (appSettingsChannelRef.current) {
      void appSettingsChannelRef.current
        .send({
          type: 'broadcast',
          event: 'helper_admins_updated',
          payload: { profileId, makeHelper },
        })
        .catch(() => undefined);
    }

    await recordModerationEvent({
      targetUser: { ...target, role: nextRole, is_admin: false },
      actionType: 'flagged',
      ruleTriggered: makeHelper
        ? 'Role Promoted to Helper Admin'
        : 'Role Demoted to Normal User',
      banStatusSnapshot: makeHelper ? 'Helper Admin Active' : 'Normal Member',
      wasBlocked: false,
      notes: `Action by ${getActingAdminSummary()}: ${
        makeHelper ? 'Promoted to Helper Admin' : 'Demoted to Normal User'
      }.`,
    });

    showToast(
      makeHelper
        ? `${target.full_name} is now a Helper Admin.`
        : `${target.full_name} returned to Normal User.`
    );
    await loadAppData();
  };

  const handleToggleMemberVideoUpload = async (
    profileId: string,
    allow: boolean
  ) => {
    if (!canOpenSuperAdminDashboard) {
      showToast('Only the Super Admin can change member video permissions.');
      return;
    }

    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;

    const { error: profileVideoErr } = await supabase
      .from('profiles')
      .update({
        can_upload_video: allow,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    const settingsSaveRes = await saveVideoUploadPermissionToAppSettings(
      profileId,
      allow,
      currentUser?.id
    );

    if (profileVideoErr && !settingsSaveRes.ok) {
      showToast(
        'Run "Storage Optimization SQL" in Database & SQL tab to persist video permissions.'
      );
      return;
    }

    setProfiles((prev) =>
      prev.map((p) =>
        p.id === profileId
          ? normalizeProfile({ ...p, can_upload_video: allow })
          : p
      )
    );
    if (currentUser?.id === profileId) {
      setCurrentUser((prev) =>
        prev ? normalizeProfile({ ...prev, can_upload_video: allow }) : prev
      );
    }

    if (appSettingsChannelRef.current) {
      void appSettingsChannelRef.current
        .send({
          type: 'broadcast',
          event: 'video_permissions_updated',
          payload: { profileId, allow },
        })
        .catch(() => undefined);
    }

    await recordModerationEvent({
      targetUser: { ...target, can_upload_video: allow },
      actionType: 'flagged',
      ruleTriggered: allow
        ? 'Video Upload Allowed by Super Admin'
        : 'Video Upload Disabled by Super Admin',
      banStatusSnapshot: allow ? 'Video Upload ON (24h TTL)' : 'Video Upload OFF',
      wasBlocked: false,
      notes: `Action by ${getActingAdminSummary()}: Video uploads ${allow ? 'enabled' : 'disabled'} for ${target.full_name}.`,
    });

    showToast(
      allow
        ? `Video uploads enabled for ${target.full_name} (24-hour auto-delete).`
        : `Video uploads disabled for ${target.full_name}.`
    );
  };

  const handleReviewMemberProfile = async (
    profileId: string,
    approve: boolean
  ) => {
    if (!canModerateNormalMembers) {
      showToast('Only Super Admin or Helper Admins can approve or decline members.');
      return;
    }

    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      showToast(guardError || 'Member profile not found.');
      return;
    }

    if (approve) {
      await trustInitialUserDevice(profileId);
    }

    const { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        verification_status: approve ? 'verified' : 'rejected',
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to update member verification status.'
      );
      return;
    }

    const nextStatus = approve ? 'verified' : 'rejected';
    setProfiles((prev) =>
      prev.map((p) => (p.id === profileId ? { ...p, verification_status: nextStatus } : p))
    );

    const actorSummary = getActingAdminSummary();
    await recordModerationEvent({
      targetUser: {
        ...target,
        verification_status: nextStatus,
      },
      actionType: 'flagged',
      ruleTriggered: approve
        ? 'Member Verification Approved'
        : 'Member Verification Declined',
      banStatusSnapshot: approve ? 'Verified' : 'Rejected',
      wasBlocked: false,
      notes: approve
        ? `Approved by ${actorSummary}`
        : `Rejected by ${actorSummary}`,
    });

    const actorLabel = canOpenSuperAdminDashboard
      ? 'Super Admin'
      : 'Helper Admin';
    showToast(
      approve
        ? `Family member approved by ${actorLabel}!`
        : `Verification declined by ${actorLabel}.`
    );
    await loadAppData();
  };

  const handleRequestMemberVideoVerification = async (
    profileId: string
  ): Promise<boolean> => {
    if (!canModerateNormalMembers) {
      showToast(
        'Only Super Admin or Helper Admins can request 5-second live verification.'
      );
      return false;
    }
    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      showToast(guardError || 'Member profile not found.');
      return false;
    }

    const nowIso = new Date().toISOString();
    const requestNotice =
      '[5S_VIDEO_REQUEST] Please record a live 5-second front-camera verification video so the Super Admin can verify your identity.';

    let { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        video_verification_requested_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', profileId)
      .select('id');

    let usedWarningFallback = false;
    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        error.message.includes('video_verification_requested_at'))
    ) {
      usedWarningFallback = true;
      const fallbackRes = await supabase
        .from('profiles')
        .update({
          admin_warning_message: requestNotice,
          admin_warning_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', profileId)
        .select('id');
      updatedRows = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to send 5-second live video request.'
      );
      return false;
    }

    setRequestedVideoMemberIds((prev) => ({ ...prev, [profileId]: true }));
    setProfiles((prev) =>
      prev.map((p) =>
        p.id === profileId
          ? {
              ...p,
              video_verification_requested_at: nowIso,
              ...(usedWarningFallback
                ? { admin_warning_message: requestNotice, admin_warning_at: nowIso }
                : {}),
              updated_at: nowIso,
            }
          : p
      )
    );

    if (currentUser) {
      void triggerServerPushNotification({
        receiverId: profileId,
        senderId: currentUser.id,
        senderName: currentUser.full_name,
        title: '5-Second Live Verification Requested',
        body: 'Super Admin requested a quick 5-second live camera video before approving your account.',
        eventType: 'chat_request',
      });
    }

    const alertChan = supabase.channel(`video-verify-alert:${profileId}`);
    alertChan.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void alertChan
          .send({
            type: 'broadcast',
            event: 'request_5s_video',
            payload: { source: 'super_admin' },
          })
          .finally(() => {
            void supabase.removeChannel(alertChan);
          });
      }
    });

    showToast(`5s live video verification requested from ${target.full_name}.`);
    await loadAppData();
    return true;
  };

  const handleBlockMember = async (profileId: string, reason: string) => {
    if (!canModerateNormalMembers) {
      showToast('Only Super Admin or Helper Admins can block normal members.');
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      if (guardError) showToast(guardError);
      return;
    }

    const nextFlags = (target.moderation_flags_count || 0) + 1;
    const { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        is_blocked: true,
        block_reason: reason,
        moderation_flags_count: nextFlags,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to block member.'
      );
      return;
    }

    await recordModerationEvent({
      targetUser: { ...target, moderation_flags_count: nextFlags, is_blocked: true },
      actionType: 'manual_block',
      ruleTriggered: canOpenSuperAdminDashboard
        ? 'Super Admin Manual Block'
        : 'Helper Admin Manual Block',
      flaggedContent: null,
      wasBlocked: true,
      notes: `Action by ${getActingAdminSummary()}: ${reason}`,
    });

    showToast(`${target.full_name} has been blocked.`);
    await loadAppData();
  };

  const handleApplyCooldownOrBan = async (
    profileId: string,
    mode: '24h' | '7d' | 'permanent',
    reasonInput?: string
  ) => {
    if (!canModerateNormalMembers) {
      showToast('Only Super Admin or Helper Admins can ban or apply cooldowns.');
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      if (guardError) showToast(guardError);
      return;
    }

    const isPermanent = mode === 'permanent';
    const banUntil =
      mode === '24h'
        ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        : mode === '7d'
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : null;
    const actorTitle = canOpenSuperAdminDashboard
      ? 'Super Admin'
      : 'Helper Admin';
    const defaultLabel =
      mode === '24h'
        ? `24-Hour Cooldown by ${actorTitle}`
        : mode === '7d'
          ? `7-Day Cooldown by ${actorTitle}`
          : `Permanent Block by ${actorTitle}`;
    const reason = reasonInput?.trim()
      ? `${defaultLabel}: ${reasonInput.trim()}`
      : defaultLabel;

    let { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        is_blocked: true,
        ban_until: banUntil,
        is_permanently_blocked: isPermanent,
        block_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      const fallbackRes = await supabase
        .from('profiles')
        .update({
          is_blocked: true,
          block_reason: reason,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profileId)
        .select('id');
      updatedRows = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to apply ban/cooldown.'
      );
      return;
    }

    await recordModerationEvent({
      targetUser: {
        ...target,
        is_blocked: true,
        ban_until: banUntil,
        is_permanently_blocked: isPermanent,
        block_reason: reason,
      },
      actionType: isPermanent ? 'manual_block' : 'manual_temp_ban',
      ruleTriggered: defaultLabel,
      banStatusSnapshot: defaultLabel,
      strikeNumber: target.moderation_flags_count,
      wasBlocked: true,
      notes: `Action by ${getActingAdminSummary()}: ${reason}`,
    });

    showToast(`${target.full_name}: ${defaultLabel} applied.`);
    await loadAppData();
  };

  const handleUnblockMember = async (profileId: string) => {
    if (!canModerateNormalMembers) {
      showToast('Only Super Admin or Helper Admins can unblock normal members.');
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      if (guardError) showToast(guardError);
      return;
    }

    let { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        is_blocked: false,
        ban_until: null,
        is_permanently_blocked: false,
        block_reason: null,
        moderation_flags_count: 0,
        admin_warning_message: null,
        admin_warning_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profileId)
      .select('id');

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      const fallbackRes = await supabase
        .from('profiles')
        .update({
          is_blocked: false,
          block_reason: null,
          moderation_flags_count: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profileId)
        .select('id');
      updatedRows = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to unban member.'
      );
      return;
    }

    await recordModerationEvent({
      targetUser: {
        ...target,
        is_blocked: false,
        ban_until: null,
        is_permanently_blocked: false,
        block_reason: null,
        moderation_flags_count: 0,
      },
      actionType: 'manual_unblock',
      ruleTriggered: canOpenSuperAdminDashboard
        ? 'Super Admin Manual Unban & Strike Reset'
        : 'Helper Admin Manual Unban & Strike Reset',
      strikeNumber: 0,
      banStatusSnapshot: 'Active (Strikes Reset 0/5)',
      wasBlocked: false,
      notes: `Action by ${getActingAdminSummary()}: Unbanned and strikes reset to 0/5.`,
    });

    showToast(`${target.full_name} unbanned and strikes reset to 0/5.`);
    await loadAppData();
  };

  const handleSendCustomWarning = async (
    profileId: string,
    warningText: string
  ) => {
    if (!canModerateNormalMembers) {
      showToast('Only Super Admin or Helper Admins can send warnings.');
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    const guardError = canActorModerateTarget(target);
    if (guardError || !target) {
      if (guardError) showToast(guardError);
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: updatedRows, error } = await supabase
      .from('profiles')
      .update({
        admin_warning_message: warningText,
        admin_warning_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', profileId)
      .select('id');

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      showToast(
        'Run AI Image Moderation SQL in Database & SQL tab to enable custom warning banners.'
      );
      return;
    }

    if (error || !updatedRows || updatedRows.length === 0) {
      showToast(
        isHelperAdmin
          ? 'Permission blocked by Supabase RLS. Ask Super Admin to run "Helper Admin Role & Guardrails SQL" in Database & SQL tab.'
          : error?.message || 'Unable to send custom warning.'
      );
      return;
    }

    await recordModerationEvent({
      targetUser: target,
      actionType: 'custom_warning',
      ruleTriggered: canOpenSuperAdminDashboard
        ? 'Super Admin Custom Warning'
        : 'Helper Admin Custom Warning',
      flaggedContent: warningText,
      strikeNumber: target.moderation_flags_count,
      banStatusSnapshot: 'Custom Warning Banner Active',
      wasBlocked: false,
      notes: `Action by ${getActingAdminSummary()}: Sent warning banner to member.`,
    });

    showToast(`Custom warning sent to ${target.full_name}.`);
    await loadAppData();
  };

  const handleSendAdminBroadcast = useCallback(
    async (
      recipientIds: string[],
      messageText: string,
      media?: BroadcastMediaInput | null
    ): Promise<{ sentCount: number; failedCount: number }> => {
      const actor = currentUserRef.current;
      if (!actor || !isSuperAdminMenuAuthorized(actor)) {
        showToast('Only the Super Admin can send family broadcasts.');
        return { sentCount: 0, failedCount: 0 };
      }

      const cleanBody = messageText.trim().slice(0, 2000);
      if (!cleanBody && !media) {
        showToast(
          'Please enter a broadcast message or attach a voice note, photo, or 10s video.'
        );
        return { sentCount: 0, failedCount: 0 };
      }

      const uniqueIds = Array.from(new Set(recipientIds));
      const recipients = uniqueIds
        .map((id) => profilesRef.current.find((p) => p.id === id))
        .filter((p): p is FamilyProfile => Boolean(p))
        .filter(
          (p) =>
            p.id !== actor.id &&
            !isProtectedSuperAdmin(p) &&
            p.verification_status === 'verified' &&
            !p.is_blocked
        );

      if (recipients.length === 0) {
        showToast('Select at least one verified family member.');
        return { sentCount: 0, failedCount: 0 };
      }

      // Single-copy upload BEFORE iterating recipients (strict 24h auto-delete TTL)
      let uploadedMedia: {
        publicUrl: string;
        storagePath: string;
        expiresAt: string;
      } | null = null;

      if (media) {
        try {
          if (media.kind === 'voice') {
            uploadedMedia = await uploadChatVoiceNoteToSupabase(
              actor.id,
              media.blob,
              {
                filePrefix: 'voice-broadcast',
                ttlHours: 24,
              }
            );
          } else if (media.kind === 'photo') {
            uploadedMedia = await uploadChatPhotoToSupabase(
              actor.id,
              media.blob,
              {
                filePrefix: 'broadcast-photo',
                ttlHours: 24,
              }
            );
          } else if (media.kind === 'video') {
            uploadedMedia = await uploadChatVideoToSupabase(
              actor.id,
              media.blob,
              {
                filePrefix: 'video-broadcast',
                ttlHours: 24,
              }
            );
          }
        } catch (err) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Failed to upload broadcast media attachment.'
          );
          return { sentCount: 0, failedCount: 0 };
        }
      }

      const finalContent = cleanBody
        ? /^📢\s*Broadcast(?:\s*[:—-]|\r?\n|\s)/i.test(cleanBody)
          ? cleanBody
          : `📢 Broadcast\n${cleanBody}`
        : '📢 Broadcast';

      const mediaPreviewLabel =
        media?.kind === 'voice'
          ? '🎤 Broadcast Voice Note'
          : media?.kind === 'photo'
            ? '📷 Broadcast Photo'
            : media?.kind === 'video'
              ? '🎥 Broadcast 10s Video'
              : '📢 Broadcast';

      let sentCount = 0;
      let failedCount = 0;
      let createdOrUpdatedRequest = false;
      const deliveredMessages: ChatMessage[] = [];
      const clearedUpdates: Record<string, string> = {};

      for (const target of recipients) {
        try {
          // Ensure an accepted 1-to-1 chat_requests row exists so Supabase messages RLS allows direct 1-to-1 delivery & replies
          let existingReq = requestsRef.current.find(
            (r) =>
              (r.sender_id === actor.id && r.receiver_id === target.id) ||
              (r.sender_id === target.id && r.receiver_id === actor.id)
          );

          if (!existingReq) {
            const { data: fetchedReq } = await supabase
              .from('chat_requests')
              .select('*')
              .or(
                `and(sender_id.eq.${actor.id},receiver_id.eq.${target.id}),and(sender_id.eq.${target.id},receiver_id.eq.${actor.id})`
              )
              .maybeSingle();
            if (fetchedReq) {
              existingReq = fetchedReq as ChatRequest;
            }
          }

          if (existingReq) {
            if (
              existingReq.status === 'rejected' ||
              existingReq.status === 'blocked'
            ) {
              failedCount += 1;
              continue;
            }
            if (existingReq.status !== 'accepted') {
              const { error: acceptErr } = await supabase
                .from('chat_requests')
                .update({
                  status: 'accepted',
                  updated_at: new Date().toISOString(),
                })
                .eq('id', existingReq.id);
              if (acceptErr) {
                failedCount += 1;
                continue;
              }
              createdOrUpdatedRequest = true;
            }
          } else {
            const { error: reqInsertErr } = await supabase
              .from('chat_requests')
              .insert({
                sender_id: actor.id,
                receiver_id: target.id,
                intro_message: '1-to-1 chat opened for Family Broadcast',
                status: 'accepted',
              });
            if (reqInsertErr) {
              failedCount += 1;
              continue;
            }
            createdOrUpdatedRequest = true;
          }

          const insertPayload: Record<string, unknown> = {
            sender_id: actor.id,
            receiver_id: target.id,
            content: finalContent,
            status: 'sent',
            ...(uploadedMedia
              ? {
                  media_url: uploadedMedia.publicUrl,
                  media_path: uploadedMedia.storagePath,
                  media_expires_at: uploadedMedia.expiresAt,
                }
              : {}),
          };

          let { data: msgData, error: msgErr } = await retryOnNetworkError(
            async () =>
              supabase
                .from('messages')
                .insert(insertPayload)
                .select('*')
                .single(),
            1,
            400
          );

          if (msgErr && isReceiptColumnMissingError(msgErr)) {
            const legacyPayload = { ...insertPayload };
            delete legacyPayload.status;
            const retry = await supabase
              .from('messages')
              .insert(legacyPayload)
              .select('*')
              .single();
            msgData = retry.data;
            msgErr = retry.error;
          }

          if (msgErr || !msgData) {
            failedCount += 1;
            continue;
          }

          const saved = msgData as ChatMessage;
          deliveredMessages.push(saved);
          sentCount += 1;

          const prevClearedIso = clearedChatsMapRef.current[target.id];
          if (prevClearedIso) {
            const prevClearedMs = new Date(prevClearedIso).getTime();
            const savedMs = new Date(saved.created_at).getTime();
            if (Number.isFinite(savedMs) && savedMs <= prevClearedMs) {
              clearedUpdates[target.id] = new Date(savedMs - 1).toISOString();
            }
          }

          const safeBroadcastPreview = !cleanBody
            ? mediaPreviewLabel
            : cleanBody.includes('Removed by Family Safety AI')
              ? 'Message checked by Family Safety AI'
              : cleanBody.slice(0, 120);
          void triggerServerPushNotification({
            receiverId: target.id,
            senderId: actor.id,
            senderName: actor.full_name,
            senderAvatar: actor.avatar_url,
            title: `${actor.full_name} · Broadcast`,
            body: safeBroadcastPreview,
            eventType: 'message',
            messageId: saved.id,
          });
        } catch {
          failedCount += 1;
        }
      }

      if (sentCount === 0 && uploadedMedia?.storagePath) {
        await supabase.storage
          .from('chat-media')
          .remove([uploadedMedia.storagePath])
          .catch(() => undefined);
      }

      if (deliveredMessages.length > 0) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const fresh = deliveredMessages.filter((m) => !existingIds.has(m.id));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      }

      if (Object.keys(clearedUpdates).length > 0) {
        const nextMap = {
          ...clearedChatsMapRef.current,
          ...clearedUpdates,
        };
        setClearedChatsMap(nextMap);
        writeClearedChatsMap(actor.id, nextMap);
      }

      if (sentCount > 0) {
        await recordModerationEvent({
          targetUser: actor,
          actionType: 'custom_warning',
          ruleTriggered: 'Super Admin Broadcast',
          flaggedContent: cleanBody ? cleanBody.slice(0, 400) : mediaPreviewLabel,
          banStatusSnapshot: `Delivered to ${sentCount} member${sentCount === 1 ? '' : 's'}`,
          wasBlocked: false,
          notes: `Action by Super Admin (${actor.email}): ${media ? `${mediaPreviewLabel} ` : ''}Broadcast delivered to ${sentCount} verified family member${sentCount === 1 ? '' : 's'}${failedCount > 0 ? ` (${failedCount} skipped)` : ''}${media ? ' (Single-copy · 24h auto-delete)' : ''}.`,
        });

        showToast(
          `Broadcast delivered to ${sentCount} family member${
            sentCount === 1 ? '' : 's'
          }`
        );

        if (createdOrUpdatedRequest) {
          void loadAppData();
        }
      } else {
        showToast('Could not deliver broadcast. Please check Supabase permissions.');
      }

      return { sentCount, failedCount };
    },
    [loadAppData, recordModerationEvent, showToast]
  );

  const handleDeleteMemberAccount = async (
    profileId: string,
    confirmationNote?: string
  ) => {
    if (!canOpenSuperAdminDashboard) {
      showToast('Only the Super Admin can delete member accounts.');
      return;
    }
    const cleanNote = (confirmationNote || '').trim();
    if (cleanNote.length < 2) {
      showToast(
        'Please type a brief reason/confirmation note before permanently deleting an account.'
      );
      return;
    }
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;

    if (isProtectedSuperAdmin(target)) {
      showToast(
        'Super Admin account is permanently protected and cannot be deleted.'
      );
      return;
    }

    // 1. Prefer server admin endpoint (cleans push tokens, messages, requests, profile, AND Supabase Auth user)
    let deleted = false;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const deleteEndpoint = buildBackendApiUrl('/api/delete-account');
      if (accessToken && deleteEndpoint) {
        const resp = await fetch(deleteEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ targetUserId: profileId }),
        });
        const contentType = resp.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const payload = (await resp.json().catch(() => ({}))) as {
            deleted?: boolean;
            error?: string;
          };
          if (resp.ok && payload.deleted) {
            deleted = true;
          } else if (resp.status === 400 || resp.status === 403 || resp.status >= 500) {
            showToast(payload.error || 'Unable to delete member account.');
            return;
          }
        }
      }
    } catch {
      // Fall through to Supabase RPC
    }

    // 2. Fallback to Supabase SECURITY DEFINER RPC (delete_member_account)
    if (!deleted) {
      const { error: rpcErr } = await supabase.rpc('delete_member_account', {
        p_target_user_id: profileId,
      });

      if (!rpcErr) {
        deleted = true;
      } else {
        // 3. Fallback direct Super Admin deletion if RPC isn't deployed yet
        await supabase
          .from('messages')
          .delete()
          .or(`sender_id.eq.${profileId},receiver_id.eq.${profileId}`)
          .then(() => undefined, () => undefined);

        const { data: deletedRows, error: delErr } = await supabase
          .from('profiles')
          .delete()
          .eq('id', profileId)
          .select('id');

        if (delErr || !deletedRows || deletedRows.length === 0) {
          showToast(
            `Unable to delete account (${delErr?.message || 'permission denied'}). Run AI Image Moderation SQL first.`
          );
          return;
        }
        deleted = true;
      }
    }

    if (!deleted) return;

    // Clean up any helper_admin setting if deleted account held a Helper Admin slot
    if (helperAdminIds.includes(profileId)) {
      await saveHelperAdminStatusToAppSettings(
        profileId,
        false,
        currentUser?.id
      );
      setHelperAdminIds((prev) => prev.filter((id) => id !== profileId));
      if (appSettingsChannelRef.current) {
        void appSettingsChannelRef.current
          .send({
            type: 'broadcast',
            event: 'helper_admins_updated',
            payload: { profileId, makeHelper: false },
          })
          .catch(() => undefined);
      }
    }

    setProfiles((prev) => prev.filter((p) => p.id !== profileId));
    setRequests((prev) =>
      prev.filter((r) => r.sender_id !== profileId && r.receiver_id !== profileId)
    );
    setMessages((prev) =>
      prev.filter((m) => m.sender_id !== profileId && m.receiver_id !== profileId)
    );
    setVerificationVideos((prev) => prev.filter((v) => v.user_id !== profileId));
    if (activeChatPeerId === profileId) {
      setActiveChatPeerId(null);
    }
    showToast(`${target.full_name}'s account has been permanently deleted.`);
    await loadAppData();
  };

  const handleRunTestModeration = async (sampleText: string) => {
    if (!currentUser || !canOpenSuperAdminDashboard) return;
    const mod = evaluateSafetyModeration(sampleText);
    const rule = mod.rule || 'Super Admin Test Rule Simulation';
    const nextFlagsCount = (currentUser.moderation_flags_count || 0) + 1;

    const updatedAdmin = normalizeProfile({
      ...currentUser,
      moderation_flags_count: nextFlagsCount,
      is_blocked: false,
      block_reason: null,
    });
    setCurrentUser(updatedAdmin);
    setProfiles((prev) =>
      prev.map((p) => (p.id === updatedAdmin.id ? updatedAdmin : p))
    );

    await supabase
      .from('profiles')
      .update({
        moderation_flags_count: nextFlagsCount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentUser.id)
      .then(() => undefined, () => undefined);

    const logOutcome = await recordModerationEvent({
      targetUser: updatedAdmin,
      actionType: 'bypassed_super_admin_test',
      ruleTriggered: rule,
      flaggedContent: sampleText.slice(0, 200),
      strikeNumber: nextFlagsCount,
      banStatusSnapshot: 'Super Admin Immune (Simulated Trigger)',
      wasBlocked: false,
      notes: `Super Admin test bypass verified — flag #${nextFlagsCount} incremented, account unblocked.`,
    });

    if (logOutcome.persisted) {
      showToast(
        `Test moderation logged in Supabase (Flag #${nextFlagsCount}) — Super Admin remains unblocked.`
      );
    } else {
      showToast(
        `Test moderation logged locally (Flag #${nextFlagsCount}) — DB note: ${logOutcome.errorMessage}`
      );
    }
  };

  const handleScanExistingChatPhotos = useCallback(
    async (
      onProgress?: (scanned: number, total: number) => void
    ): Promise<{ scanned: number; flagged: number; errors: number }> => {
      if (!currentUser || !canOpenSuperAdminDashboard) {
        showToast('Only the Super Admin can scan existing chat photos.');
        return { scanned: 0, flagged: 0, errors: 0 };
      }

      const { allowContextNotes, safeMessageIds } =
        await loadAllowContextNotesAndSafeIds();

      const { data: recentRows } = await supabase
        .from('messages')
        .select('*')
        .not('media_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(40);

      const candidateMap = new Map<string, ChatMessage>();
      for (const row of ((recentRows ?? []) as ChatMessage[]).concat(
        messagesRef.current
      )) {
        if (!row?.id || !row.media_url) continue;
        if (
          isDeletedMessage(row) ||
          isVoiceNoteMedia(row) ||
          isPdfDocumentMedia(row) ||
          isVideoMedia(row)
        ) {
          continue;
        }
        if (safeMessageIds.has(row.id)) continue;
        if (!candidateMap.has(row.id)) {
          candidateMap.set(row.id, row);
        }
      }

      const photoMessages = Array.from(candidateMap.values()).sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      if (photoMessages.length === 0) {
        showToast('No existing non-deleted chat photos found to scan.');
        return { scanned: 0, flagged: 0, errors: 0 };
      }

      let scanned = 0;
      let flagged = 0;
      let errors = 0;

      for (let idx = 0; idx < photoMessages.length; idx += 1) {
        const msg = photoMessages[idx];
        onProgress?.(idx + 1, photoMessages.length);
        scanned += 1;
        autoScannedPhotoIdsRef.current.add(msg.id);

        const mediaUrl = msg.media_url;
        if (!mediaUrl) continue;

        setPhotoScanStatusByMsgId((prev) => ({
          ...prev,
          [msg.id]: 'scanning',
        }));

        const result = await evaluateImageModerationViaApi({
          imageUrl: mediaUrl,
          caption: msg.content,
          allowContextNotes,
        });

        if (result.flagged) {
          failedPhotoRetryAtRef.current.delete(msg.id);
          flagged += 1;
          await enforceFlaggedPhotoRemoval(msg, result, 'Existing Photo Scan');
          continue;
        }

        if (
          result.silentBypass ||
          result.category === 'moderation_skipped_offline' ||
          result.error ||
          result.category === 'error' ||
          result.quotaSkipped ||
          result.category === 'quota_skipped' ||
          result.verifiedSafe === false ||
          !result.safe
        ) {
          autoScannedPhotoIdsRef.current.delete(msg.id);
          setPhotoScanStatusByMsgId((prev) => ({
            ...prev,
            [msg.id]: 'failed',
          }));
          failedPhotoRetryAtRef.current.set(msg.id, Date.now() + 20000);
          errors += 1;
          continue;
        }

        failedPhotoRetryAtRef.current.delete(msg.id);
        markPhotoVerifiedSafe(currentUser.id, msg.id, true);
      }

      if (flagged > 0) {
        await loadAppData();
        showToast(
          `Scanned ${scanned} photo${scanned === 1 ? '' : 's'}: ${flagged} flagged & removed for everyone${errors > 0 ? ` (${errors} failed)` : ''}.`
        );
      } else if (errors > 0) {
        showToast(
          `Scanned ${scanned} photo${scanned === 1 ? '' : 's'}: 0 flagged, ${errors} skipped (API busy, photos kept visible).`
        );
      } else {
        showToast(
          `Scanned ${scanned} photo${scanned === 1 ? '' : 's'}: all clear, no violations found.`
        );
      }

      return { scanned, flagged, errors };
    },
    [
      canOpenSuperAdminDashboard,
      currentUser,
      enforceFlaggedPhotoRemoval,
      loadAppData,
      markPhotoVerifiedSafe,
      showToast,
    ]
  );

  // 1-Tap Super Admin Instant Purge (deletes media from chat + Supabase Storage & issues Strike)
  const handleAdminInstantPurgeMedia = useCallback(
    async (params: {
      messageId?: string | null;
      mediaPath?: string | null;
      mediaUrl?: string | null;
      senderId: string;
      reason?: string;
      logId?: string | null;
    }) => {
      if (!currentUser || !canOpenSuperAdminDashboard) {
        showToast('Only the Super Admin can purge media and issue strikes.');
        return;
      }

      let targetMsg: ChatMessage | undefined = params.messageId
        ? messagesRef.current.find((m) => m.id === params.messageId)
        : undefined;

      if (!targetMsg && params.messageId) {
        const { data: fetchedRow } = await supabase
          .from('messages')
          .select('*')
          .eq('id', params.messageId)
          .maybeSingle();
        if (fetchedRow) {
          targetMsg = fetchedRow as ChatMessage;
        }
      }

      const syntheticId =
        targetMsg?.id || params.messageId || `admin-purge-${Date.now()}`;
      // Allow explicit manual Super Admin purge even if an earlier error scan touched it
      if (targetMsg && !isDeletedMessage(targetMsg)) {
        purgedMessageIdsRef.current.delete(targetMsg.id);
      }

      const messageForRemoval: ChatMessage = targetMsg || {
        id: syntheticId,
        sender_id: params.senderId,
        receiver_id: currentUser.id,
        content: params.reason || 'Reported media removed by Super Admin',
        media_path: params.mediaPath ?? null,
        media_url: params.mediaUrl ?? null,
        media_expires_at: null,
        is_deleted: false,
        read_at: null,
        created_at: new Date().toISOString(),
        reactions: {},
      };

      await enforceFlaggedPhotoRemoval(
        messageForRemoval,
        {
          confidence: 1,
          category: 'super_admin_purge',
          reasoning:
            params.reason ||
            'Manually purged & strike issued by Super Admin.',
        },
        'Super Admin Instant Purge'
      );

      const targetSender =
        profilesRef.current.find((p) => p.id === messageForRemoval.sender_id) ||
        (currentUser.id === messageForRemoval.sender_id ? currentUser : null);
      const targetIsProtectedAdmin = Boolean(
        targetSender && isProtectedSuperAdmin(targetSender)
      );

      await loadAppData();
      showToast(
        targetIsProtectedAdmin
          ? 'Media removed permanently. Super Admin account is immune to strikes.'
          : 'Media permanently purged & Strike issued.'
      );
    },
    [
      canOpenSuperAdminDashboard,
      currentUser,
      enforceFlaggedPhotoRemoval,
      loadAppData,
      showToast,
    ]
  );

  // Silent background check on unchecked sent & received photos (prioritizes currently open chat)
  useEffect(() => {
    if (!currentUser || !isVerifiedForPresence || schemaMissing) return;
    if (!isImageModerationAvailable()) return;
    if (messages.length === 0 || startupScanRunningRef.current) return;

    const uid = currentUser.id;
    const isAdminUser = isSuperAdminMenuAuthorized(currentUser);
    const checkedIds = readCheckedPhotoIds(uid);
    const now = Date.now();

    const isInActiveChat = (m: ChatMessage) =>
      Boolean(activeChatPeerId) &&
      ((m.sender_id === uid && m.receiver_id === activeChatPeerId) ||
        (m.sender_id === activeChatPeerId && m.receiver_id === uid));

    const candidates = messages
      .filter((m) => {
        if (
          m.id.startsWith('temp-') ||
          m._isUploading ||
          !m.media_url ||
          isDeletedMessage(m) ||
          isVoiceNoteMedia(m) ||
          isPdfDocumentMedia(m) ||
          isVideoMedia(m) ||
          checkedIds.has(m.id) ||
          autoScannedPhotoIdsRef.current.has(m.id)
        ) {
          return false;
        }
        const retryAt = failedPhotoRetryAtRef.current.get(m.id) ?? 0;
        if (retryAt > now) return false;
        return m.sender_id === uid || m.receiver_id === uid || isAdminUser;
      })
      .sort((a, b) => {
        const aActive = isInActiveChat(a) ? 1 : 0;
        const bActive = isInActiveChat(b) ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        return (
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      })
      .slice(0, 12);

    const pendingCooldownMsgs = messages.some((m) => {
      if (
        m.id.startsWith('temp-') ||
        m._isUploading ||
        !m.media_url ||
        isDeletedMessage(m) ||
        isVoiceNoteMedia(m) ||
        isPdfDocumentMedia(m) ||
        isVideoMedia(m) ||
        checkedIds.has(m.id)
      ) {
        return false;
      }
      if (!(m.sender_id === uid || m.receiver_id === uid || isAdminUser)) {
        return false;
      }
      const retryAt = failedPhotoRetryAtRef.current.get(m.id) ?? 0;
      return retryAt > now;
    });

    if (candidates.length === 0) {
      if (pendingCooldownMsgs) {
        schedulePhotoScanRetry(15500);
      }
      return;
    }

    startupScanRunningRef.current = true;
    let cancelled = false;

    void (async () => {
      let hasRetryableFailure = pendingCooldownMsgs;
      try {
        const { allowContextNotes, safeMessageIds } =
          await loadAllowContextNotesAndSafeIds();
        let anyRemoved = false;

        for (const msg of candidates) {
          if (cancelled) break;
          autoScannedPhotoIdsRef.current.add(msg.id);

          if (safeMessageIds.has(msg.id)) {
            markPhotoVerifiedSafe(uid, msg.id, true);
            continue;
          }
          if (!msg.media_url) continue;

          setPhotoScanStatusByMsgId((prev) =>
            prev[msg.id] === 'safe' ? prev : { ...prev, [msg.id]: 'scanning' }
          );

          const result = await evaluateImageModerationViaApi({
            imageUrl: msg.media_url,
            caption: msg.content,
            allowContextNotes,
          });

          if (cancelled) break;

          if (result.flagged) {
            failedPhotoRetryAtRef.current.delete(msg.id);
            anyRemoved = true;
            await enforceFlaggedPhotoRemoval(
              msg,
              result,
              'Background Auto-Check'
            );
            continue;
          }

          if (
            result.silentBypass ||
            result.category === 'moderation_skipped_offline' ||
            result.error ||
            result.category === 'error' ||
            result.quotaSkipped ||
            result.category === 'quota_skipped' ||
            result.verifiedSafe === false ||
            !result.safe
          ) {
            // Fail-closed: keep photo blurred/locked and retry later
            autoScannedPhotoIdsRef.current.delete(msg.id);
            setPhotoScanStatusByMsgId((prev) => ({
              ...prev,
              [msg.id]: 'failed',
            }));
            failedPhotoRetryAtRef.current.set(
              msg.id,
              Date.now() + (result.quotaSkipped ? 20000 : 30000)
            );
            hasRetryableFailure = true;
            continue;
          }

          failedPhotoRetryAtRef.current.delete(msg.id);
          markPhotoVerifiedSafe(uid, msg.id, true);
        }

        if (!cancelled && anyRemoved) {
          await loadAppData();
        }
      } finally {
        startupScanRunningRef.current = false;
        if (!cancelled && hasRetryableFailure) {
          schedulePhotoScanRetry(15500);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeChatPeerId,
    currentUser,
    enforceFlaggedPhotoRemoval,
    isVerifiedForPresence,
    loadAppData,
    markPhotoVerifiedSafe,
    messages,
    photoScanRetryTick,
    schedulePhotoScanRetry,
    schemaMissing,
  ]);

  const handleMarkModerationLogSafe = useCallback(
    async (log: ModerationLog, feedbackNote: string) => {
      if (!currentUser || !canOpenSuperAdminDashboard) {
        showToast('Only the Super Admin can mark flagged photos as safe.');
        return;
      }

      const cleanNote = feedbackNote.trim() || DEFAULT_SAFE_FEEDBACK_NOTE;
      const metaFromLogId = readLocalModerationLogMeta(log.id);
      const metaFromEvidence = log.evidence_path
        ? readLocalModerationLogMeta(log.evidence_path)
        : null;

      let targetMessageId: string | null =
        log.message_id ||
        metaFromLogId?.messageId ||
        metaFromEvidence?.messageId ||
        extractMessageIdFromEvidencePath(log.evidence_path) ||
        null;

      const originalContent =
        log.original_content ??
        metaFromLogId?.originalContent ??
        metaFromEvidence?.originalContent ??
        '';

      // Fallback message lookup by sender & moderation placeholder near log timestamp
      if (!targetMessageId && log.user_id) {
        const { data: candidateMsgs } = await supabase
          .from('messages')
          .select('id, created_at')
          .eq('sender_id', log.user_id)
          .eq('content', MODERATION_REMOVED_MESSAGE)
          .order('created_at', { ascending: false })
          .limit(5);

        if (Array.isArray(candidateMsgs) && candidateMsgs.length > 0) {
          const logTime = new Date(log.created_at).getTime();
          const closest = candidateMsgs.reduce((best, item) => {
            const diffItem = Math.abs(
              logTime - new Date(item.created_at).getTime()
            );
            const diffBest = Math.abs(
              logTime - new Date(best.created_at).getTime()
            );
            return diffItem < diffBest ? item : best;
          }, candidateMsgs[0]);
          if (closest?.id) {
            targetMessageId = closest.id;
          }
        }
      }

      // 1. Save Super Admin allow-context feedback + mark message safe so future scans skip it
      await saveModerationFeedbackNote({
        note: cleanNote,
        messageId: targetMessageId,
        evidencePath: log.evidence_path,
        logId: log.id,
        targetUserId: log.user_id,
        actorUserId: currentUser.id,
      });

      if (targetMessageId) {
        purgedMessageIdsRef.current.delete(targetMessageId);
        autoScannedPhotoIdsRef.current.add(targetMessageId);
        markPhotoVerifiedSafe(currentUser.id, targetMessageId, true);
      }

      // 2. Restore archived evidence photo back into the chat message (if present)
      let photoRestored = false;
      if (targetMessageId && (log.evidence_path || log.evidence_url)) {
        try {
          let evidenceBlob: Blob | null = null;
          if (log.evidence_path) {
            const { data: downloaded } = await supabase.storage
              .from('moderation-evidence')
              .download(log.evidence_path);
            if (downloaded) {
              evidenceBlob = downloaded;
            } else {
              const signedUrl = await getSignedModerationEvidenceUrl(
                log.evidence_path
              );
              if (signedUrl) {
                const resp = await fetch(signedUrl);
                if (resp.ok) evidenceBlob = await resp.blob();
              }
            }
          }
          if (!evidenceBlob && log.evidence_url) {
            const resp = await fetch(log.evidence_url);
            if (resp.ok) evidenceBlob = await resp.blob();
          }

          if (evidenceBlob) {
            const restoredMedia = await uploadChatPhotoToSupabase(
              log.user_id || currentUser.id,
              evidenceBlob
            );

            setMessages((prev) =>
              prev.map((m) =>
                m.id === targetMessageId
                  ? {
                      ...m,
                      is_deleted: false,
                      media_url: restoredMedia.publicUrl,
                      media_path: restoredMedia.storagePath,
                      media_expires_at: restoredMedia.expiresAt,
                      content: originalContent,
                    }
                  : m
              )
            );

            const { error: restoreErr } = await supabase
              .from('messages')
              .update({
                is_deleted: false,
                media_url: restoredMedia.publicUrl,
                media_path: restoredMedia.storagePath,
                media_expires_at: restoredMedia.expiresAt,
                content: originalContent,
              })
              .eq('id', targetMessageId);

            if (
              restoreErr &&
              (restoreErr.code === '42703' ||
                restoreErr.code === 'PGRST204' ||
                restoreErr.message?.includes('is_deleted'))
            ) {
              await supabase
                .from('messages')
                .update({
                  media_url: restoredMedia.publicUrl,
                  media_path: restoredMedia.storagePath,
                  media_expires_at: restoredMedia.expiresAt,
                  content: originalContent,
                })
                .eq('id', targetMessageId);
            }

            const ch = typingChannelRef.current;
            if (ch) {
              void ch
                .send({
                  type: 'broadcast',
                  event: 'message_moderation_restored',
                  payload: {
                    messageId: targetMessageId,
                    content: originalContent,
                    mediaUrl: restoredMedia.publicUrl,
                    mediaPath: restoredMedia.storagePath,
                    mediaExpiresAt: restoredMedia.expiresAt,
                  },
                })
                .catch(() => undefined);
            }
            photoRestored = true;
          }
        } catch {
          // Non-fatal: strike & feedback still update cleanly
        }
      }

      // 3. Decrement sender's strike and lift any cooldown/ban caused by this false positive
      const cachedTarget = profilesRef.current.find(
        (p) => p.id === log.user_id
      );
      const { data: freshProfile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', log.user_id)
        .maybeSingle();

      const targetProfile = freshProfile
        ? normalizeProfile(freshProfile as FamilyProfile)
        : cachedTarget ?? null;

      if (targetProfile) {
        const nextStrikes = Math.max(
          0,
          (targetProfile.moderation_flags_count || 0) - 1
        );
        const nowIso = new Date().toISOString();

        if (isProtectedSuperAdmin(targetProfile)) {
          const updatedAdmin = normalizeProfile({
            ...targetProfile,
            moderation_flags_count: nextStrikes,
            is_blocked: false,
            ban_until: null,
            is_permanently_blocked: false,
            block_reason: null,
          });
          if (updatedAdmin.id === currentUser.id) {
            setCurrentUser(updatedAdmin);
          }
          setProfiles((prev) =>
            prev.map((p) => (p.id === updatedAdmin.id ? updatedAdmin : p))
          );
          await supabase
            .from('profiles')
            .update({
              moderation_flags_count: nextStrikes,
              updated_at: nowIso,
            })
            .eq('id', targetProfile.id);
        } else {
          const escalation = computeStrikeEscalation(nextStrikes);
          // Lift any active cooldown/ban caused by the false positive strike
          const updatedMember = normalizeProfile({
            ...targetProfile,
            moderation_flags_count: nextStrikes,
            is_blocked: escalation.isBlocked && nextStrikes >= 3,
            ban_until: nextStrikes >= 3 ? targetProfile.ban_until : null,
            is_permanently_blocked:
              nextStrikes >= 5 ? targetProfile.is_permanently_blocked : false,
            block_reason: nextStrikes >= 3 ? escalation.blockReason : null,
            admin_warning_message: null,
            admin_warning_at: null,
          });
          setProfiles((prev) =>
            prev.map((p) => (p.id === updatedMember.id ? updatedMember : p))
          );

          const { error: profErr } = await supabase
            .from('profiles')
            .update({
              moderation_flags_count: nextStrikes,
              is_blocked: updatedMember.is_blocked,
              ban_until: updatedMember.ban_until,
              is_permanently_blocked: updatedMember.is_permanently_blocked,
              block_reason: updatedMember.block_reason,
              admin_warning_message: null,
              admin_warning_at: null,
              updated_at: nowIso,
            })
            .eq('id', targetProfile.id);

          if (
            profErr &&
            (profErr.code === '42703' || profErr.code === 'PGRST204')
          ) {
            await supabase
              .from('profiles')
              .update({
                moderation_flags_count: nextStrikes,
                is_blocked: updatedMember.is_blocked,
                block_reason: updatedMember.block_reason,
                updated_at: nowIso,
              })
              .eq('id', targetProfile.id);
          }
        }
      }

      // 4. Mark moderation log as reviewed_safe locally + in Supabase
      const reviewedAtIso = new Date().toISOString();
      markLogReviewedSafeLocally(log.id, cleanNote);
      setModerationLogs((prev) =>
        prev.map((item) =>
          item.id === log.id
            ? {
                ...item,
                reviewed_safe: true,
                admin_feedback: cleanNote,
                reviewed_at: reviewedAtIso,
              }
            : item
        )
      );

      if (!log.id.startsWith('local-')) {
        await supabase
          .from('moderation_logs')
          .update({
            reviewed_safe: true,
            admin_feedback: cleanNote,
            reviewed_at: reviewedAtIso,
          })
          .eq('id', log.id)
          .then(() => undefined, () => undefined);
      }

      await loadAppData();
      showToast(
        photoRestored
          ? 'Marked safe: photo restored to chat, strike removed & AI feedback saved.'
          : 'Marked safe: strike removed & AI feedback saved.'
      );
    },
    [canOpenSuperAdminDashboard, currentUser, loadAppData, showToast]
  );

  const handleRunMediaCleanup = useCallback(
    async (options?: {
      includeChatMedia?: boolean;
      chatMediaDays?: number;
      silent?: boolean;
    }): Promise<FullMediaCleanupSummary> => {
      const chatDays = options?.chatMediaDays ?? 30;
      const summary = await runFullMediaStorageCleanup({
        includeChatMedia: options?.includeChatMedia ?? true,
        chatMediaDays: chatDays,
      });

      const totalRemoved =
        summary.verificationVideosRemoved +
        summary.expiredChatVideosRemoved +
        summary.chatMediaFilesRemoved +
        summary.verificationDbCleared +
        summary.expiredChatVideoDbDeleted +
        summary.chatMediaDbCleared;

      if (totalRemoved > 0) {
        await loadAppData();
      }

      if (!options?.silent || totalRemoved > 0) {
        if (totalRemoved === 0) {
          showToast('Storage is already clean — no expired media found.');
        } else {
          const total24hVideos =
            summary.verificationVideosRemoved + summary.expiredChatVideosRemoved;
          showToast(
            `Cleaned ${total24hVideos} expired video(s) (>24h) & ${summary.chatMediaFilesRemoved} chat media file(s) (>${chatDays}d).`
          );
        }
      }

      return summary;
    },
    [loadAppData, showToast]
  );

  const handleRequestPeerVerification = async (
    peerId: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const nowIso = new Date().toISOString();
    const filterOr = `and(sender_id.eq.${currentUser.id},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${currentUser.id})`;
    const existingRelation = requestsRef.current.find(
      (r) =>
        (r.sender_id === currentUser.id && r.receiver_id === peerId) ||
        (r.sender_id === peerId && r.receiver_id === currentUser.id)
    );
    const isAlreadyAccepted = existingRelation?.status === 'accepted';

    try {
      let { error } = await retryOnNetworkError(
        async () =>
          supabase
            .from('chat_requests')
            .update(
              isAlreadyAccepted
                ? {
                    // Keep status: 'accepted' intact so chat stays in My Chats and never deadlocks
                    video_requested: true,
                    updated_at: nowIso,
                  }
                : {
                    status: 'video_requested',
                    video_requested: true,
                    updated_at: nowIso,
                  }
            )
            .or(filterOr),
        1,
        500
      );

      if (
        !isAlreadyAccepted &&
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.code === '23514')
      ) {
        const retry = await retryOnNetworkError(
          async () =>
            supabase
              .from('chat_requests')
              .update({
                status: 'verification_required',
                updated_at: nowIso,
              })
              .or(filterOr),
          1,
          500
        );
        error = retry.error;
      } else if (
        isAlreadyAccepted &&
        error &&
        (error.code === '42703' || error.code === 'PGRST204')
      ) {
        // Legacy schema without video_requested column: keep status='accepted' untouched and notify peer via push/realtime
        error = null;
      }

      if (error) {
        showToast(
          isNetworkError(error)
            ? 'Network error requesting re-verification. Please try again.'
            : error.message
        );
        return false;
      }

      if (existingRelation) {
        setRecheckRequestedByMeMap(
          writeRecheckTrackEntry(
            RECHECK_REQUESTED_BY_ME_PREFIX,
            currentUser.id,
            existingRelation.id,
            nowIso
          )
        );
        setRecheckDismissedMap(
          removeRecheckTrackEntry(
            RECHECK_DISMISSED_PREFIX,
            currentUser.id,
            existingRelation.id
          )
        );
        setRecheckUploadedByMeMap(
          removeRecheckTrackEntry(
            RECHECK_UPLOADED_BY_ME_PREFIX,
            currentUser.id,
            existingRelation.id
          )
        );
        setRequests((prev) =>
          prev.map((item) =>
            item.id === existingRelation.id
              ? {
                  ...item,
                  video_requested: true,
                  request_video_url: null,
                  verification_video_url: null,
                  verification_expires_at: null,
                  status: isAlreadyAccepted ? 'accepted' : 'video_requested',
                  updated_at: nowIso,
                }
              : item
          )
        );
      }

      void triggerServerPushNotification({
        receiverId: peerId,
        senderId: currentUser.id,
        senderName: currentUser.full_name,
        title: `${currentUser.full_name} · Identity Re-Check`,
        body: 'Requested a fresh 5-second live identity verification check.',
        eventType: 'chat_request',
      });
      notifyVideoVerifyAlertRealtime(peerId, 'request_5s_video', {
        source: 'chat_recheck',
        senderName: currentUser.full_name,
        requestId: existingRelation?.id ?? null,
      });

      await loadAppData();
      return true;
    } catch (err) {
      showToast(
        isNetworkError(err)
          ? 'Network error requesting re-verification. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Unable to send verification request.'
      );
      return false;
    }
  };

  const handleBlockPeer = async (peerId: string) => {
    if (!currentUser) return;
    const target = profiles.find((p) => p.id === peerId);
    if (target && isProtectedSuperAdmin(target)) {
      showToast(
        'Super Admin account is permanently protected and cannot be blocked.'
      );
      return;
    }

    await supabase
      .from('chat_requests')
      .update({
        status: 'blocked',
        updated_at: new Date().toISOString(),
      })
      .or(
        `and(sender_id.eq.${currentUser.id},receiver_id.eq.${peerId}),and(sender_id.eq.${peerId},receiver_id.eq.${currentUser.id})`
      );
    setActiveChatPeerId(null);
    showToast('Contact removed and blocked.');
    await loadAppData();
  };

  const handleReconnectOrUnblockPeer = async (
    req: ChatRequest
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const isAdminActor = isProtectedSuperAdmin(currentUser);
    if (!isAdminActor && (currentUser.is_blocked || currentUser.verification_status !== 'verified')) {
      showToast('Only verified, active family members can restore contacts.');
      return false;
    }

    const peerId =
      req.sender_id === currentUser.id
        ? req.receiver_id
        : req.receiver_id === currentUser.id
          ? req.sender_id
          : req.sender_id;
    const peer =
      (req.sender_id === currentUser.id ? req.receiver : req.sender) ||
      profiles.find((p) => p.id === peerId);
    const peerName = peer?.full_name || 'Family member';

    if (peer?.is_blocked) {
      showToast(
        `${peerName} is currently blocked by Family Safety Moderation. Unban them in Super Admin Dashboard first.`
      );
      return false;
    }

    if (!isAdminActor && peer?.is_discoverable === false) {
      showToast('This member has set their profile to Private.');
      return false;
    }

    const nowIso = new Date().toISOString();
    const canUpdateDirectly =
      currentUser.id === req.receiver_id ||
      (isAdminActor &&
        (req.sender_id === currentUser.id ||
          req.receiver_id === currentUser.id));

    let restored = false;
    let directErrorMessage: string | null = null;

    if (canUpdateDirectly) {
      let { error } = await retryOnNetworkError(
        async () =>
          supabase
            .from('chat_requests')
            .update({
              status: 'accepted',
              video_requested: false,
              updated_at: nowIso,
            })
            .eq('id', req.id),
        1,
        400
      );

      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.message.includes('video_requested'))
      ) {
        const retry = await supabase
          .from('chat_requests')
          .update({
            status: 'accepted',
            updated_at: nowIso,
          })
          .eq('id', req.id);
        error = retry.error;
      }

      if (!error) {
        restored = true;
      } else {
        directErrorMessage = error.message;
      }
    }

    if (!restored) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        const unblockEndpoint = buildBackendApiUrl('/api/chat-requests/unblock');
        if (accessToken && unblockEndpoint) {
          const serverResp = await fetch(unblockEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              requestId: req.id,
              peerId,
              nextStatus: 'accepted',
            }),
          });
          const contentType = serverResp.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const serverJson = (await serverResp.json().catch(() => ({}))) as {
              updated?: boolean;
              configured?: boolean;
              error?: string;
              reason?: string;
            };
            if (serverResp.ok && serverJson.updated) {
              restored = true;
            } else if (serverJson.configured === false) {
              showToast(
                `Only ${peerName} (recipient) or the Super Admin with server service-role configured can reopen this declined/blocked chat.`
              );
              return false;
            } else if (serverJson.error) {
              showToast(serverJson.error);
              return false;
            }
          }
        }
      } catch (err) {
        if (!directErrorMessage) {
          directErrorMessage =
            err instanceof Error
              ? err.message
              : 'Unable to restore contact right now.';
        }
      }
    }

    if (!restored) {
      showToast(
        directErrorMessage ||
          `Unable to unblock ${peerName} right now. Ask ${peerName} or Super Admin to restore the connection.`
      );
      return false;
    }

    setRequests((prev) =>
      prev.map((item) =>
        item.id === req.id
          ? {
              ...item,
              status: 'accepted',
              video_requested: false,
              updated_at: nowIso,
            }
          : item
      )
    );
    showToast(`${peerName} restored to My Chats.`);
    await loadAppData();
    return true;
  };

  // Determine if user is locked in Pending Verification / Request Mode or Blocked
  const isVerifiedUser =
    currentUser?.verification_status === 'verified' ||
    isUserVerifiedLocked(currentUser?.id);
  const hasActiveTimedCooldown = Boolean(
    currentUser &&
      !isProtectedSuperAdmin(currentUser) &&
      !currentUser.is_permanently_blocked &&
      currentUser.ban_until &&
      new Date(currentUser.ban_until).getTime() > nowMs
  );
  const didTimedCooldownExpire = Boolean(
    currentUser &&
      !isProtectedSuperAdmin(currentUser) &&
      !currentUser.is_permanently_blocked &&
      currentUser.ban_until &&
      new Date(currentUser.ban_until).getTime() <= nowMs
  );
  const isRegularMemberBlocked =
    Boolean(currentUser) &&
    !isProtectedSuperAdmin(currentUser) &&
    (Boolean(currentUser?.is_permanently_blocked) ||
      hasActiveTimedCooldown ||
      (Boolean(currentUser?.is_blocked) && !didTimedCooldownExpire));
  const isNewDeviceLocked =
    !canOpenSuperAdminDashboard && deviceSecurityLockState.locked;
  const activeTheme = getChatTheme(wallpaperId);
  const activeWallpaperClass = activeTheme.wallpaperClass;

  const backLayersRef = useRef<BackLayerEntry[]>([]);
  const prevModalOpenMapRef = useRef<Record<AppModalKey, boolean> | null>(null);
  const historyPushedCountRef = useRef<number>(0);
  const prevNavDepthRef = useRef<number>(0);
  const lastBackExitAttemptAtRef = useRef<number>(0);
  const lastBackDispatchedAtRef = useRef<number>(0);
  const lastBackSourceRef = useRef<'native' | 'popstate' | null>(null);
  const allowExitPopRef = useRef<boolean>(false);
  const sentinelArmedWithActivationRef = useRef<boolean>(false);
  const resolveTopmostBackActionRef = useRef<(() => boolean) | null>(null);

  const isVerifiedHomeUnlocked = Boolean(
    currentUser &&
      isVerifiedUser &&
      !isRegularMemberBlocked &&
      !isNewDeviceLocked
  );

  const pushHistoryTrapStep = useCallback((forceRootSentinel = false) => {
    if (typeof window === 'undefined' || !window.history) return;
    if (allowExitPopRef.current) return;
    // Never mutate browser history before the user's first gesture (zero startup overhead)
    if (!forceRootSentinel && !sentinelArmedWithActivationRef.current) {
      return;
    }
    if (!forceRootSentinel && historyPushedCountRef.current >= MAX_NAV_STACK_DEPTH) {
      return;
    }
    try {
      const nextCount = historyPushedCountRef.current + 1;
      window.history.pushState(
        { __fdcTrap: true, __fdcDepth: nextCount },
        '',
        window.location.href
      );
      historyPushedCountRef.current = nextCount;
      sentinelArmedWithActivationRef.current = true;
    } catch {
      // Ignore restricted history API contexts
    }
  }, []);

  const setModalOpenByKey = useCallback((key: AppModalKey, open: boolean) => {
    switch (key) {
      case 'settings':
        setSettingsModalOpen(open);
        if (!open) setSettingsFocusSection(null);
        break;
      case 'quran':
        setQuranModalOpen(open);
        break;
      case 'hadith':
        setHadithModalOpen(open);
        break;
      case 'qasas':
        setQasasModalOpen(open);
        break;
      case 'ai_assistant':
        setAiAssistantModalOpen(open);
        break;
      case 'app_guide':
        setAppGuideModalOpen(open);
        break;
      case 'kids_canvas':
        setKidsCanvasModalOpen(open);
        break;
      case 'kids_dressup':
        setKidsDressUpModalOpen(open);
        break;
      case 'theme_picker':
        setThemePickerOpen(open);
        break;
      case 'safety':
        setSafetyModalOpen(open);
        if (!open) setSafetyEditMode(false);
        break;
      case 'super_admin':
        setSuperAdminModalOpen(open);
        break;
      case 'push_diagnostics':
        setPushDiagnosticsOpen(open);
        break;
      case 'security_vault':
        setSecurityVaultOpen(open);
        break;
      case 'security_audit':
        setSecurityAuditModalOpen(open);
        break;
      case 'sos':
        setSosModalOpen(open);
        break;
      case 'new_request':
        setNewRequestModalOpen(open);
        break;
      case 'safe_checkin':
        setSafeCheckInModalOpen(open);
        if (!open) {
          setSafeCheckInAutoOpenCamera(false);
          setSafeCheckInPreselectedGuardianId(null);
          setSafeCheckInInitialTab(null);
          setSafeCheckInInitialMineMode(null);
          setSafeCheckInPreselectedDest(null);
        }
        break;
      case 'video_verification':
        setVideoModalTarget(open ? { requestId: null } : null);
        break;
      case 'cycle_tracker':
        setCycleTrackerModalOpen(open);
        break;
    }
  }, []);

  const canRestoreModalKey = useCallback(
    (key: AppModalKey): boolean => {
      if (!currentUser) return false;
      switch (key) {
        case 'settings':
        case 'ai_assistant':
        case 'sos':
        case 'new_request':
        case 'safe_checkin':
        case 'security_audit':
          return isVerifiedHomeUnlocked;
        case 'quran':
        case 'hadith':
        case 'qasas':
        case 'app_guide':
        case 'kids_canvas':
        case 'kids_dressup':
          return !isRegularMemberBlocked;
        case 'super_admin':
          return canModerateNormalMembers && !isSuperAdminFullGateLocked;
        case 'security_vault':
          return canOpenSuperAdminDashboard && !isSuperAdminFullGateLocked;
        case 'push_diagnostics':
          return canAccessPushDiagnostics;
        case 'safety':
        case 'theme_picker':
        case 'video_verification':
        case 'cycle_tracker':
          return true;
      }
    },
    [
      canAccessPushDiagnostics,
      canModerateNormalMembers,
      canOpenSuperAdminDashboard,
      currentUser,
      isRegularMemberBlocked,
      isSuperAdminFullGateLocked,
      isVerifiedHomeUnlocked,
    ]
  );

  const navigateToModal = useCallback(
    (target: AppModalKey, fromModal?: AppModalKey) => {
      if (fromModal && fromModal !== target) {
        modalReturnStackRef.current = pushReturnStep(
          modalReturnStackRef.current,
          fromModal,
          target
        );
        activeModalOrderRef.current = removeNavStep(
          activeModalOrderRef.current,
          fromModal
        );
        setModalOpenByKey(fromModal, false);
      } else {
        modalReturnStackRef.current = removeNavStep(
          modalReturnStackRef.current,
          target
        );
      }
      activeModalOrderRef.current = pushUniqueNavStep(
        activeModalOrderRef.current,
        target
      );
      setModalOpenByKey(target, true);
    },
    [setModalOpenByKey]
  );

  const closeModalStepBack = useCallback(
    (target: AppModalKey) => {
      activeModalOrderRef.current = removeNavStep(
        activeModalOrderRef.current,
        target
      );
      setModalOpenByKey(target, false);

      let stack = modalReturnStackRef.current;
      while (stack.length > 0) {
        const { popped, next } = popNavStep(stack);
        stack = next;
        if (popped && popped !== target && canRestoreModalKey(popped)) {
          modalReturnStackRef.current = stack;
          activeModalOrderRef.current = pushUniqueNavStep(
            activeModalOrderRef.current,
            popped
          );
          setModalOpenByKey(popped, true);
          return;
        }
      }
      modalReturnStackRef.current = [];
    },
    [canRestoreModalKey, setModalOpenByKey]
  );

  const handleSelectMainTab = useCallback(
    (nextTab: HomeTab) => {
      if (nextTab === activeTab) return;
      if (nextTab === 'chats') {
        tabHistoryRef.current = [];
      } else {
        tabHistoryRef.current = pushUniqueNavStep(
          tabHistoryRef.current,
          activeTab
        );
      }
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  // Clear return/history stacks ONLY on hard lock / block / signed-out transitions
  useEffect(() => {
    if (!currentUser || isRegularMemberBlocked || isSuperAdminFullGateLocked) {
      clearAllNavStacks();
    }
  }, [
    clearAllNavStacks,
    currentUser,
    isRegularMemberBlocked,
    isSuperAdminFullGateLocked,
  ]);

  // Keep activeModalOrderRef synced even for modals opened via standalone setters,
  // and push real user-activated history entries whenever navigation depth grows.
  const currentModalOpenMap: Record<AppModalKey, boolean> = useMemo(
    () => ({
      settings: isVerifiedHomeUnlocked && settingsModalOpen,
      quran: Boolean(currentUser && !isRegularMemberBlocked && quranModalOpen),
      hadith: Boolean(currentUser && !isRegularMemberBlocked && hadithModalOpen),
      qasas: Boolean(currentUser && !isRegularMemberBlocked && qasasModalOpen),
      ai_assistant: isVerifiedHomeUnlocked && aiAssistantModalOpen,
      app_guide: Boolean(
        currentUser && !isRegularMemberBlocked && appGuideModalOpen
      ),
      kids_canvas: Boolean(
        currentUser && !isRegularMemberBlocked && kidsCanvasModalOpen
      ),
      kids_dressup: Boolean(
        currentUser && !isRegularMemberBlocked && kidsDressUpModalOpen
      ),
      theme_picker: Boolean(currentUser && themePickerOpen),
      safety: safetyModalOpen,
      super_admin: Boolean(
        canModerateNormalMembers &&
          superAdminModalOpen &&
          !isSuperAdminFullGateLocked
      ),
      push_diagnostics: Boolean(pushDiagnosticsOpen && canAccessPushDiagnostics),
      security_vault: Boolean(
        canOpenSuperAdminDashboard &&
          securityVaultOpen &&
          !isSuperAdminFullGateLocked
      ),
      security_audit: isVerifiedHomeUnlocked && securityAuditModalOpen,
      sos: isVerifiedHomeUnlocked && sosModalOpen,
      new_request: isVerifiedHomeUnlocked && newRequestModalOpen,
      safe_checkin: isVerifiedHomeUnlocked && safeCheckInModalOpen,
      video_verification: Boolean(currentUser && videoModalTarget !== null),
      cycle_tracker: Boolean(currentUser && cycleTrackerModalOpen),
    }),
    [
      aiAssistantModalOpen,
      appGuideModalOpen,
      canAccessPushDiagnostics,
      canModerateNormalMembers,
      canOpenSuperAdminDashboard,
      currentUser,
      cycleTrackerModalOpen,
      hadithModalOpen,
      isRegularMemberBlocked,
      isSuperAdminFullGateLocked,
      isVerifiedHomeUnlocked,
      kidsCanvasModalOpen,
      kidsDressUpModalOpen,
      newRequestModalOpen,
      pushDiagnosticsOpen,
      qasasModalOpen,
      quranModalOpen,
      safeCheckInModalOpen,
      safetyModalOpen,
      securityAuditModalOpen,
      securityVaultOpen,
      settingsModalOpen,
      sosModalOpen,
      superAdminModalOpen,
      themePickerOpen,
      videoModalTarget,
    ]
  );

  useEffect(() => {
    try {
      const prev = prevModalOpenMapRef.current;
      const keys = Object.keys(currentModalOpenMap) as AppModalKey[];
      let openCount = 0;

      for (const key of keys) {
        const isNowOpen = currentModalOpenMap[key];
        if (isNowOpen) openCount += 1;
        const wasOpen = prev ? prev[key] : false;
        if (isNowOpen && !wasOpen) {
          activeModalOrderRef.current = pushUniqueNavStep(
            activeModalOrderRef.current,
            key
          );
        } else if (!isNowOpen && wasOpen) {
          activeModalOrderRef.current = removeNavStep(
            activeModalOrderRef.current,
            key
          );
        }
      }
      prevModalOpenMapRef.current = currentModalOpenMap;

      const extrasCount =
        (isVerifiedHomeUnlocked && Boolean(pendingResolveAlertRecord) ? 1 : 0) +
        (isVerifiedHomeUnlocked && sosConfirmModalOpen ? 1 : 0) +
        (passwordRecoveryOpen ? 1 : 0) +
        (isVerifiedHomeUnlocked && activeChatPeerId !== null ? 1 : 0) +
        (isVerifiedHomeUnlocked && activeTab !== 'chats' ? 1 : 0);

      const totalDepth =
        openCount + modalReturnStackRef.current.length + extrasCount;

      if (totalDepth > prevNavDepthRef.current) {
        pushHistoryTrapStep();
      }
      prevNavDepthRef.current = totalDepth;
    } catch {
      // Keep navigation tracking strictly non-blocking and crash-free
    }
  }, [
    activeChatPeerId,
    activeTab,
    currentModalOpenMap,
    isVerifiedHomeUnlocked,
    passwordRecoveryOpen,
    pendingResolveAlertRecord,
    pushHistoryTrapStep,
    sosConfirmModalOpen,
  ]);

  const handleBackLayerDepthChange = useCallback(
    (_depth: number, delta: 1 | -1) => {
      if (delta === 1) {
        pushHistoryTrapStep();
      }
    },
    [pushHistoryTrapStep]
  );

  resolveTopmostBackActionRef.current = () => {
    // When full-app stealth gate is active, no verified home screens/modals are accessible
    if (isSuperAdminFullGateLocked && currentUser) {
      return dispatchTopBackLayer(backLayersRef.current);
    }

    // 1) Highest-priority active registered child overlay (useBackHandler LIFO list)
    if (dispatchTopBackLayer(backLayersRef.current)) {
      return true;
    }

    // 2) Urgent alert/confirmation overlays above regular modals
    if (isVerifiedHomeUnlocked && Boolean(pendingResolveAlertRecord)) {
      handleCancelResolveSosAlert();
      return true;
    }
    if (isVerifiedHomeUnlocked && sosConfirmModalOpen) {
      setSosConfirmModalOpen(false);
      return true;
    }
    if (passwordRecoveryOpen) {
      setPasswordRecoveryOpen(false);
      setRecoveryError(null);
      return true;
    }

    // 3) Most recently opened app-level modal (strict LIFO order + return-stack restore)
    const order = activeModalOrderRef.current;
    for (let i = order.length - 1; i >= 0; i--) {
      const key = order[i];
      if (currentModalOpenMap[key]) {
        closeModalStepBack(key);
        return true;
      }
    }

    // Fallback safety check for any open modal not present in order ref
    const fallbackOrder: AppModalKey[] = [
      'security_vault',
      'sos',
      'video_verification',
      'security_audit',
      'push_diagnostics',
      'safe_checkin',
      'theme_picker',
      'new_request',
      'quran',
      'hadith',
      'qasas',
      'app_guide',
      'kids_canvas',
      'kids_dressup',
      'ai_assistant',
      'cycle_tracker',
      'super_admin',
      'safety',
      'settings',
    ];
    for (const key of fallbackOrder) {
      if (currentModalOpenMap[key]) {
        closeModalStepBack(key);
        return true;
      }
    }

    // 4) Active 1-to-1 chat room -> return to previous list view
    if (isVerifiedHomeUnlocked && activeChatPeerId !== null) {
      setActiveChatPeerId(null);
      return true;
    }

    // 5) Previous main tab from history stack -> return step-by-step to My Chats
    if (isVerifiedHomeUnlocked && tabHistoryRef.current.length > 0) {
      const { popped, next } = popNavStep(tabHistoryRef.current);
      tabHistoryRef.current = next;
      if (popped && popped !== activeTab) {
        setActiveTab(popped);
        return true;
      }
    }
    if (isVerifiedHomeUnlocked && activeTab !== 'chats') {
      tabHistoryRef.current = [];
      setActiveTab('chats');
      return true;
    }

    return false;
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !window.history) return;

    const armSentinelOnUserGesture = () => {
      if (sentinelArmedWithActivationRef.current || allowExitPopRef.current) {
        return;
      }
      pushHistoryTrapStep(true);
    };

    const handlePopState = () => {
      try {
        if (allowExitPopRef.current) {
          return;
        }

        historyPushedCountRef.current = Math.max(
          0,
          historyPushedCountRef.current - 1
        );

        // Deduplicate if native Capacitor backButton already handled this exact press
        const now = Date.now();
        if (
          lastBackSourceRef.current === 'native' &&
          now - lastBackDispatchedAtRef.current < 120
        ) {
          return;
        }
        lastBackSourceRef.current = 'popstate';
        lastBackDispatchedAtRef.current = now;

        const handledLayer = resolveTopmostBackActionRef.current?.() ?? false;
        if (handledLayer) {
          lastBackExitAttemptAtRef.current = 0;
          if (historyPushedCountRef.current === 0) {
            pushHistoryTrapStep(true);
          }
          return;
        }

        if (now - lastBackExitAttemptAtRef.current <= 2000) {
          lastBackExitAttemptAtRef.current = 0;
          sentinelArmedWithActivationRef.current = false;
          if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
          setToastMessage(null);
          if (isNativeCapacitorPlatform()) {
            exitCapacitorApp();
            return;
          }
          const stepsBack = Math.min(
            historyPushedCountRef.current + 1,
            Math.max(1, window.history.length - 1)
          );
          historyPushedCountRef.current = 0;
          allowExitPopRef.current = true;
          window.setTimeout(() => {
            allowExitPopRef.current = false;
          }, 400);
          if (window.history.length > 1) {
            if (stepsBack > 1) {
              window.history.go(-stepsBack);
            } else {
              window.history.back();
            }
          }
          return;
        }

        lastBackExitAttemptAtRef.current = now;
        if (historyPushedCountRef.current === 0) {
          pushHistoryTrapStep(true);
        }
        showToast('Press back again to exit', 2000);
      } catch {
        // Never allow popstate errors to crash the app
      }
    };

    window.addEventListener('pointerdown', armSentinelOnUserGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', armSentinelOnUserGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('pointerdown', armSentinelOnUserGesture, {
        capture: true,
      });
      window.removeEventListener('keydown', armSentinelOnUserGesture, {
        capture: true,
      });
      window.removeEventListener('popstate', handlePopState);
    };
  }, [pushHistoryTrapStep, showToast]);

  useEffect(() => {
    if (!isNativeCapacitorPlatform()) return;
    let disposed = false;
    let removeNativeListener: (() => void) | null = null;

    const handleNativeBackButton = () => {
      if (disposed) return;

      const now = Date.now();
      if (
        lastBackSourceRef.current === 'popstate' &&
        now - lastBackDispatchedAtRef.current < 120
      ) {
        return;
      }
      lastBackSourceRef.current = 'native';
      lastBackDispatchedAtRef.current = now;

      const handledLayer = resolveTopmostBackActionRef.current?.() ?? false;
      if (handledLayer) {
        lastBackExitAttemptAtRef.current = 0;
        return;
      }

      if (now - lastBackExitAttemptAtRef.current <= 2000) {
        lastBackExitAttemptAtRef.current = 0;
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
        setToastMessage(null);
        exitCapacitorApp();
        return;
      }

      lastBackExitAttemptAtRef.current = now;
      showToast('Press back again to exit', 2000);
    };

    void registerCapacitorBackButton(handleNativeBackButton)
      .then((cleanup) => {
        if (disposed) {
          cleanup();
        } else {
          removeNativeListener = cleanup;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (removeNativeListener) {
        removeNativeListener();
      }
    };
  }, [showToast]);

  // Ensure FLAG_SECURE is strictly OFF whenever no active call session is open (Login, PIN Gate, User List, Chats)
  useEffect(() => {
    if (!activeCallSession || isNewDeviceLocked || isSuperAdminFullGateLocked) {
      void disableNativeSecureScreen();
    }
  }, [activeCallSession, isNewDeviceLocked, isSuperAdminFullGateLocked]);

  // Full-App Stealth Dual-Password Gatekeeper Curtain:
  // Blocks ALL headers, chats, history, SOS alerts, Super Admin Dashboard & Crescent Moon Vault until unlocked.
  if (isSuperAdminFullGateLocked && currentUser) {
    if (initializing) {
      return (
        <div className="min-h-screen min-h-[100dvh] flex items-center justify-center bg-[#FAFBF9] p-6">
          <Loader2 className="w-6 h-6 animate-spin text-[#15803D]" />
        </div>
      );
    }
    return (
      <BackNavigationProvider layersRef={backLayersRef}>
        <StealthDualPasswordLockScreen
          currentUser={currentUser}
          secretHashes={superAdminSecretHashes}
          onUnlocked={handleUnlockSuperAdminGate}
          onSignOut={handleSignOut}
        />
        {toastMessage && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#0F2419] text-white text-xs sm:text-sm font-medium shadow-lg max-w-[92vw] text-center"
          >
            {toastMessage}
          </div>
        )}
        <OfflineIndicator />
      </BackNavigationProvider>
    );
  }

  return (
    <BackNavigationProvider
      layersRef={backLayersRef}
      onDepthChange={handleBackLayerDepthChange}
    >
      <div
      className={`${
        activeChatPeerId &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked
          ? 'h-screen h-[100dvh] overflow-hidden lg:min-h-screen lg:min-h-[100dvh] lg:h-auto lg:overflow-visible'
          : 'min-h-screen min-h-[100dvh]'
      } flex flex-col ${activeTheme.appShellBgClass} ${activeTheme.appShellTextClass} transition-colors`}
    >
      {/* Persistent Top Header on EVERY Screen */}
      <AppHeader
        showBack={Boolean(activeChatPeerId)}
        onBack={() => setActiveChatPeerId(null)}
        onOpenSafetyShield={() => {
          setSafetyEditMode(false);
          setSafetyModalOpen(true);
        }}
        onOpenProfileEdit={() => {
          setSafetyEditMode(true);
          setSafetyModalOpen(true);
        }}
        onOpenSuperAdminDashboard={
          canOpenSuperAdminDashboard
            ? requestOpenSuperAdminDashboard
            : undefined
        }
        onStartVideoVerification={
          currentUser && !isRegularMemberBlocked
            ? () => setVideoModalTarget({ requestId: null })
            : undefined
        }
        onSignOut={currentUser ? handleSignOut : undefined}
        wallpaperId={wallpaperId}
        onOpenThemePicker={
          currentUser ? () => setThemePickerOpen(true) : undefined
        }
        onOpenRingtoneSettings={
          currentUser &&
          isVerifiedUser &&
          !isRegularMemberBlocked &&
          !isNewDeviceLocked
            ? () => {
                setSettingsInitialTab('general');
                setSettingsFocusSection('ringtone');
                setSettingsModalOpen(true);
              }
            : undefined
        }
        onOpenQuran={
          currentUser && !isRegularMemberBlocked
            ? () => setQuranModalOpen(true)
            : undefined
        }
        onOpenHadith={
          currentUser && !isRegularMemberBlocked
            ? () => setHadithModalOpen(true)
            : undefined
        }
        onOpenQasas={
          currentUser && !isRegularMemberBlocked
            ? () => setQasasModalOpen(true)
            : undefined
        }
        onOpenAppGuide={
          currentUser && !isRegularMemberBlocked
            ? () => setAppGuideModalOpen(true)
            : undefined
        }
        onOpenKidsCanvas={
          currentUser && !isRegularMemberBlocked
            ? () => setKidsCanvasModalOpen(true)
            : undefined
        }
        onOpenKidsDressUp={
          currentUser && !isRegularMemberBlocked
            ? () => setKidsDressUpModalOpen(true)
            : undefined
        }
        verificationBadgeCount={pendingBadgeCount}
        currentUser={currentUser}
        onToggleDiscoverability={
          currentUser && isVerifiedUser && !isRegularMemberBlocked
            ? handleToggleDiscoverability
            : undefined
        }
        updatingDiscoverability={updatingDiscoverability}
        pushStatus={pushStatus}
        onEnablePushNotifications={
          currentUser ? handleEnablePushNotifications : undefined
        }
        onOpenPushDiagnostics={
          canAccessPushDiagnostics ? () => setPushDiagnosticsOpen(true) : undefined
        }
        allowMemberPushDiagnostics={allowMemberPushDiagnostics}
        onOpenSettings={
          currentUser &&
          isVerifiedUser &&
          !isRegularMemberBlocked &&
          !isNewDeviceLocked
            ? (tab) => {
                setSettingsInitialTab(tab || 'general');
                setSettingsFocusSection(null);
                setSettingsModalOpen(true);
              }
            : undefined
        }
        onTriggerSos={
          currentUser &&
          isVerifiedUser &&
          !isRegularMemberBlocked &&
          !isNewDeviceLocked
            ? () => {
                if (hasOwnActiveSos) {
                  setSosModalOpen(true);
                } else {
                  setSosConfirmModalOpen(true);
                }
              }
            : undefined
        }
        hasOwnActiveSos={hasOwnActiveSos}
        activeSosCount={incomingActiveSosAlerts.length}
        onOpenSafeCheckIn={
          currentUser &&
          isVerifiedUser &&
          !isRegularMemberBlocked &&
          !isNewDeviceLocked
            ? () => {
                setSafeCheckInPreselectedGuardianId(null);
                setSafeCheckInModalOpen(true);
              }
            : undefined
        }
        activeSafeCheckInCount={
          incomingActiveSafeCheckIns.length + (myOwnActiveSafeCheckIn ? 1 : 0)
        }
        onOpenSecurityAudit={
          currentUser &&
          isVerifiedUser &&
          !isRegularMemberBlocked &&
          !isNewDeviceLocked
            ? () => setSecurityAuditModalOpen(true)
            : undefined
        }
        onOpenSecurityVault={
          canOpenSuperAdminDashboard ? requestOpenSecurityVault : undefined
        }
      />

      {/* Slim WhatsApp-Style Top Return Bar for Active In-Chat Live Location */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        (liveLocationSession || joinedLiveLocationSession) && (() => {
          const isHostActive = Boolean(liveLocationSession);
          const activeBannerPeerId = liveLocationSession
            ? liveLocationSession.peerId
            : joinedLiveLocationSession!.peerId;
          const activeBannerMsgId = liveLocationSession
            ? liveLocationSession.messageId
            : joinedLiveLocationSession!.messageId;
          const activeBannerPeerName = liveLocationSession
            ? liveLocationSession.peerName
            : joinedLiveLocationSession!.peerName;
          const activeBannerPayload = liveLocationSession
            ? liveLocationSession.payload
            : joinedLiveLocationSession!.hostPayload;
          const isDualActive = Boolean(
            (liveLocationSession &&
              (liveLocationSession.payload.peer ||
                liveLocationPeerOverlays[liveLocationSession.messageId])) ||
              joinedLiveLocationSession
          );

          return (
            <div
              role="status"
              className={`${
                isHostActive
                  ? 'bg-[#14532D] border-emerald-400/25'
                  : 'bg-[#1E3A8A] border-blue-400/25'
              } text-white border-b px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-xs shadow-xs`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveChatPeerId(activeBannerPeerId);
                  setFocusChatMessageId(activeBannerMsgId);
                  window.setTimeout(() => {
                    const el = document.getElementById(
                      `chat-msg-${activeBannerMsgId}`
                    );
                    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }, 100);
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 hover:opacity-95 active:opacity-85 transition-opacity"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isHostActive ? 'bg-[#22C55E]' : 'bg-blue-400'
                  } animate-pulse shrink-0`}
                />
                <Radio
                  className={`w-3.5 h-3.5 ${
                    isHostActive ? 'text-emerald-300' : 'text-blue-300'
                  } shrink-0`}
                />
                <span className="truncate font-semibold">
                  {isDualActive
                    ? `Dual Live Map with ${activeBannerPeerName}`
                    : `Sharing Live Location with ${activeBannerPeerName}`}
                </span>
                <span
                  className={`hidden sm:inline ${
                    isHostActive ? 'text-emerald-200/90' : 'text-blue-200/90'
                  } text-[11px] shrink-0`}
                >
                  · {formatLiveLocationRemaining(activeBannerPayload)}
                </span>
                <span
                  className={`${
                    isHostActive ? 'text-emerald-200' : 'text-blue-200'
                  } underline underline-offset-2 text-[11px] shrink-0`}
                >
                  Tap to open map
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (liveLocationSession) {
                    void handleStopLiveLocation(liveLocationSession.messageId);
                  } else if (joinedLiveLocationSession) {
                    void handleStopJoinedLiveLocation(
                      joinedLiveLocationSession.messageId
                    );
                  }
                }}
                className="min-h-[28px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>{isHostActive ? 'Stop' : 'Stop My Pin'}</span>
              </button>
            </div>
          );
        })()}

      {/* Prompt to set Dual Vault Passwords if not configured yet */}
      {currentUser &&
        canOpenSuperAdminDashboard &&
        (!superAdminSecretHashes.secret1Hash ||
          !superAdminSecretHashes.secret2Hash) && (
          <div
            role="status"
            className="bg-amber-50 text-amber-950 border-b border-amber-300 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
              <p className="font-medium leading-snug">
                <strong className="text-amber-950">
                  Stealth Dual-Password Gatekeeper Not Configured:
                </strong>{' '}
                Set your 2 secret vault passwords inside the Secret Crescent Vault to lock all chats, SOS &amp; Admin screens on new devices and every 72 hours.
              </p>
            </div>
            <button
              type="button"
              onClick={requestOpenSecurityVault}
              className="min-h-[32px] px-3 py-1 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-bold shrink-0"
            >
              Set Dual Passwords
            </button>
          </div>
        )}

      {/* Global Emergency Kill Switch Lockdown Banner */}
      {currentUser && isVerifiedUser && emergencyKillSwitchActive && (
        <div
          role="alert"
          className="bg-[#0F2419] text-white border-b border-red-500/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldOff className="w-4 h-4 text-red-400 shrink-0" />
            <p className="font-medium leading-snug">
              <strong className="text-red-300">Emergency Kill Switch Active:</strong>{' '}
              All messaging, file sharing, and voice/video calls are temporarily paused by the Super Admin. SOS Emergency alerts remain operational.
            </p>
          </div>
          {canOpenSuperAdminDashboard && (
            <button
              type="button"
              onClick={requestOpenSecurityVault}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0"
            >
              Manage in Security Vault
            </button>
          )}
        </div>
      )}

      {/* Urgent Incoming Family SOS Emergency Banner */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        incomingActiveSosAlerts.length > 0 &&
        (() => {
          const topSos = incomingActiveSosAlerts[0];
          const sosSender = profiles.find((p) => p.id === topSos.sender_id);
          const sosAcknowledger = topSos.acknowledged_by
            ? profiles.find((p) => p.id === topSos.acknowledged_by)
            : null;
          const ackName =
            sosAcknowledger?.id === currentUser.id
              ? 'You'
              : sosAcknowledger?.full_name || 'Family Member';
          const ackTime = topSos.acknowledged_at
            ? new Date(topSos.acknowledged_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : null;
          const sosMapUrl = buildGoogleMapsPinUrl(
            topSos.latitude,
            topSos.longitude
          );
          const isAcknowledged = Boolean(topSos.acknowledged_by);
          const isAcknowledgingThis = acknowledgingSosBannerId === topSos.id;

          return (
            <div
              role="alert"
              className="bg-red-600 text-white border-b border-red-700 px-4 py-3 space-y-2.5 shadow-sm"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
                    {isSosSirenRinging && !isAcknowledged ? (
                      <Volume2 className="w-4 h-4 text-white animate-pulse" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-white animate-pulse" />
                    )}
                  </div>
                  <div className="min-w-0 text-xs sm:text-sm space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold leading-snug">
                        🚨 SOS EMERGENCY: {sosSender?.full_name || 'Family Member'} needs help!
                        {incomingActiveSosAlerts.length > 1
                          ? ` (+${incomingActiveSosAlerts.length - 1} more active)`
                          : ''}
                      </p>
                      {isSosSirenRinging && !isAcknowledged && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-300 text-amber-950 text-[10px] font-extrabold uppercase tracking-wider animate-pulse">
                          Siren Ringing
                        </span>
                      )}
                      {isAcknowledged && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-950 text-[11px] font-bold">
                          Received by {ackName}
                          {ackTime ? ` at ${ackTime}` : ''}
                        </span>
                      )}
                    </div>
                    {topSos.emergency_text && (
                      <p className="text-red-100 text-xs truncate">
                        “{topSos.emergency_text}”
                      </p>
                    )}
                    {isAcknowledged && topSos.acknowledgement_note && (
                      <p className="text-sky-100 text-xs font-medium">
                        Response note: “{topSos.acknowledgement_note}”
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {sosMapUrl && (
                    <a
                      href={sosMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white text-red-700 hover:bg-red-50 text-xs font-bold flex items-center gap-1"
                    >
                      View GPS Pin
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialTab('sos_alerts');
                      setSettingsModalOpen(true);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-800 hover:bg-red-900 text-white text-xs font-semibold border border-white/25"
                  >
                    Open SOS &amp; Voice Note
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleResolveSosAlert(topSos.id);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      isAcknowledged
                        ? 'bg-[#15803D] hover:bg-[#14532D] text-white'
                        : 'bg-red-900/60 hover:bg-red-950 text-white border border-white/25'
                    }`}
                  >
                    Mark Resolved
                  </button>
                </div>
              </div>

              {/* Call-style Receive / I'm On It Bar (visible until ANY recipient picks up) */}
              {!isAcknowledged && (
                <div className="rounded-xl bg-white/12 border border-white/20 p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    maxLength={240}
                    value={bannerAckNote}
                    onChange={(e) => setBannerAckNote(e.target.value)}
                    placeholder="Optional quick note (e.g. Main call/pahunch raha hoon)..."
                    className="flex-1 min-h-[38px] px-3 rounded-lg bg-white text-[#0F2419] placeholder:text-[#4A6355] text-xs font-medium focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isAcknowledgingThis}
                    onClick={async () => {
                      setAcknowledgingSosBannerId(topSos.id);
                      try {
                        await handleAcknowledgeSosAlert(
                          topSos.id,
                          bannerAckNote
                        );
                      } finally {
                        setAcknowledgingSosBannerId(null);
                      }
                    }}
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shrink-0 shadow-sm disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {isAcknowledgingThis
                        ? 'Receiving...'
                        : "Receive / I'm On It (Acknowledge)"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

      {/* Urgent Red Journey Overdue Alert Banner for Guardians */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        overdueIncomingJourneys.length > 0 &&
        (() => {
          const topOverdue = overdueIncomingJourneys[0];
          const sender = profiles.find((p) => p.id === topOverdue.sender_id);
          const meta = parseSafeCheckInSessionMeta(topOverdue, safeCheckNowMs);
          const maps = buildSafeCheckInMapsLinks(topOverdue);
          return (
            <div
              role="alert"
              className="bg-red-50 border-b border-red-300 text-red-950 px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5 animate-pulse">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0 text-xs sm:text-sm">
                  <p className="font-bold leading-snug">
                    {meta.hasDestinationPin &&
                    meta.liveDistToDestM !== null &&
                    meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M
                      ? `🚨 Did Not Reach Selected Destination: ${sender?.full_name || 'Family Member'} is ${formatDistanceMeters(
                          meta.liveDistToDestM
                        )} away from ${meta.destLabel || 'target pin'}`
                      : `🚨 Journey Overdue Alert: ${sender?.full_name || 'Family Member'} has not confirmed arrival${
                          meta.displayLabel ? ` (${meta.displayLabel})` : ''
                        }`}
                    {overdueIncomingJourneys.length > 1
                      ? ` (+${overdueIncomingJourneys.length - 1} more)`
                      : ''}
                  </p>
                  <p className="text-[11px] sm:text-xs text-red-900/90">
                    {meta.hasDestinationPin &&
                    meta.liveDistToDestM !== null &&
                    meta.liveDistToDestM > DESTINATION_VERIFIED_RADIUS_M
                      ? 'Current live hardware GPS attached'
                      : 'ETA expired — live hardware GPS tracking active'}
                    {typeof topOverdue.current_battery_level === 'number'
                      ? ` · Battery ${topOverdue.current_battery_level}%`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {maps.liveUrl && (
                  <a
                    href={maps.liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Check Live Location</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendGuardianSafetyPrompt({
                      checkInId: topOverdue.id,
                      guardianId: currentUser.id,
                      guardianName: currentUser.full_name,
                      senderId: topOverdue.sender_id,
                    });
                    if (res.ok && res.checkIn) {
                      setSafeCheckIns((prev) =>
                        prev.map((c) =>
                          c.id === res.checkIn!.id ? res.checkIn! : c
                        )
                      );
                      showToast(
                        `Sent "Assalamualaikum — Are You Safe?" to ${sender?.full_name || 'Family Member'}.`
                      );
                    }
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                >
                  Ask: Are You Safe?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSafeCheckInPreselectedGuardianId(null);
                    setSafeCheckInModalOpen(true);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-300 hover:bg-red-100 text-red-950 text-xs font-semibold"
                >
                  Open Journey
                </button>
                <button
                  type="button"
                  onClick={() => stopSafeCheckAlarm()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-300 hover:bg-red-100 text-red-950 text-xs font-semibold"
                >
                  Dismiss Now
                </button>
              </div>
            </div>
          );
        })()}

      {/* Sender Urgent Reminder Banner when Active Journey is Overdue */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        myOwnActiveSafeCheckIn &&
        myOwnJourneyMeta?.isJourney &&
        myOwnJourneyMeta.isOverdue && (
          <div
            role="alert"
            className="bg-red-50 border-b border-red-300 text-red-950 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-xs sm:text-sm">
              <Clock className="w-5 h-5 text-red-600 shrink-0" />
              <p className="font-bold leading-snug">
                Journey ETA expired
                {myOwnJourneyMeta.displayLabel
                  ? ` (${myOwnJourneyMeta.displayLabel})`
                  : ''}
                {' — '}Overdue alert sent to Guardians. Tap below once you reach safely.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  stopSafeCheckAlarm();
                  const res = await completeSafeCheckOutJourney(
                    myOwnActiveSafeCheckIn,
                    currentUser.full_name
                  );
                  if (res.ok && res.checkIn) {
                    setSafeCheckIns((prev) =>
                      prev.map((c) =>
                        c.id === res.checkIn!.id ? res.checkIn! : c
                      )
                    );
                    playSafeCheckChime('safe');
                    showToast(
                      res.destVerified === true
                        ? `Alhamdulillah! Verified Arrival at Destination ✓ (${formatDistanceMeters(
                            res.destDistM
                          )} from pin).`
                        : res.destVerified === false
                          ? `Arrival recorded (${formatDistanceMeters(
                              res.destDistM
                            )} from selected destination pin) — Guardians notified with live GPS.`
                          : 'Alhamdulillah! Arrival confirmed & Guardians notified safely.'
                    );
                  }
                }}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Alhamdulillah, Reached Destination</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSafeCheckInPreselectedGuardianId(null);
                  setSafeCheckInModalOpen(true);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-300 hover:bg-red-100 text-red-950 text-xs font-semibold"
              >
                Open Journey
              </button>
            </div>
          </div>
        )}

      {/* Warm Amber/Emerald Safe Check-In Banner for Guardians (Location Changed Alert) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        movedAlertIncomingSafeCheckIns.length > 0 &&
        (() => {
          const topAlert = movedAlertIncomingSafeCheckIns[0];
          const sender = profiles.find((p) => p.id === topAlert.sender_id);
          const maps = buildSafeCheckInMapsLinks(topAlert);
          return (
            <div
              role="status"
              className="bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-amber-200/80 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                  <Navigation className="w-4 h-4" />
                </div>
                <div className="min-w-0 text-xs sm:text-sm">
                  <p className="font-bold leading-snug">
                    Fi Amanillah • Safe Check-In Alert: {sender?.full_name || 'Family Member'} moved{' '}
                    {formatDistanceMeters(topAlert.distance_from_anchor_m)} from their Safe Spot
                    {topAlert.label ? ` (${topAlert.label})` : ''}
                    {movedAlertIncomingSafeCheckIns.length > 1
                      ? ` (+${movedAlertIncomingSafeCheckIns.length - 1} more)`
                      : ''}
                  </p>
                  <p className="text-[11px] sm:text-xs text-amber-900/90">
                    2-minute hardware GPS tracking is active
                    {typeof topAlert.current_battery_level === 'number'
                      ? ` · Battery ${topAlert.current_battery_level}%`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {maps.liveUrl && (
                  <a
                    href={maps.liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Check Live Location</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendGuardianSafetyPrompt({
                      checkInId: topAlert.id,
                      guardianId: currentUser.id,
                      guardianName: currentUser.full_name,
                      senderId: topAlert.sender_id,
                    });
                    if (res.ok && res.checkIn) {
                      setSafeCheckIns((prev) =>
                        prev.map((c) =>
                          c.id === res.checkIn!.id ? res.checkIn! : c
                        )
                      );
                      showToast(
                        `Sent "Assalamualaikum — Are You Safe?" to ${sender?.full_name || 'Family Member'}.`
                      );
                    }
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                >
                  Ask: Are You Safe?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSafeCheckInPreselectedGuardianId(null);
                    setSafeCheckInModalOpen(true);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-xs font-semibold"
                >
                  Open Check-In
                </button>
                <button
                  type="button"
                  onClick={() => stopSafeCheckAlarm()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-xs font-semibold"
                >
                  Dismiss Now
                </button>
              </div>
            </div>
          );
        })()}

      {/* Sender One-Tap "Alhamdulillah, I'm Safe" Prompt Banner */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        pendingSafePromptForMe &&
        (() => {
          const guardian = pendingSafePromptForMe.safety_prompt_by
            ? profiles.find(
                (p) => p.id === pendingSafePromptForMe.safety_prompt_by
              )
            : null;
          return (
            <div
              role="status"
              className="bg-emerald-50 border-b border-emerald-300 text-emerald-950 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0 text-xs sm:text-sm">
                <HeartHandshake className="w-5 h-5 text-[#15803D] shrink-0" />
                <p className="font-semibold leading-snug">
                  Assalamualaikum — {guardian?.full_name || 'Your Guardian'} asked:{' '}
                  <span className="font-normal">
                    “{pendingSafePromptForMe.safety_prompt_message || 'Are you safe?'}”
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await respondIAmSafeWithFreshGps({
                      checkIn: pendingSafePromptForMe,
                      senderName: currentUser.full_name,
                    });
                    if (res.ok && res.checkIn) {
                      setSafeCheckIns((prev) =>
                        prev.map((c) =>
                          c.id === res.checkIn!.id ? res.checkIn! : c
                        )
                      );
                      playSafeCheckChime('safe');
                      showToast(
                        'Alhamdulillah! Your Guardians received your "I\'m Safe" confirmation.'
                      );
                    }
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Alhamdulillah, I&apos;m Safe</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSafeCheckInPreselectedGuardianId(null);
                    setSafeCheckInAutoOpenCamera(true);
                    setSafeCheckInModalOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-amber-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span>Send Live Selfie + Fresh GPS</span>
                </button>
              </div>
            </div>
          );
        })()}

      {/* Database Schema Missing Notice (Strictly Super Admin only) */}
      {schemaMissing && canOpenSuperAdminDashboard && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Supabase connected, but database tables are not created yet.
            </span>
          </div>
          <button
            type="button"
            onClick={requestOpenSuperAdminDashboard}
            className="px-3 py-1 rounded-lg bg-[#15803D] text-white font-semibold hover:bg-[#14532D]"
          >
            Open SQL Setup
          </button>
        </div>
      )}

      {/* RLS Policy Error Banner (Strictly Super Admin only) */}
      {rlsError && !schemaMissing && canOpenSuperAdminDashboard && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-red-700 shrink-0" />
            <span>
              Profile sync blocked by Supabase RLS policy. Run the RLS Fix SQL,
              then click Check Status.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(SUPABASE_RLS_FIX_SQL);
                  showToast('Copied RLS Fix SQL to clipboard!');
                } catch {
                  setSafetyModalOpen(true);
                }
              }}
              className="px-3 py-1 rounded-lg bg-[#0F2419] text-white font-semibold hover:bg-[#14532D]"
            >
              Copy RLS Fix SQL
            </button>
            <button
              type="button"
              onClick={() => setSafetyModalOpen(true)}
              className="px-3 py-1 rounded-lg border border-red-300 bg-white text-red-900 font-semibold hover:bg-red-100"
            >
              View SQL
            </button>
          </div>
        </div>
      )}

      {/* Super Admin Custom Warning or 5s Video Verification Request Banner */}
      {currentUser &&
        !isProtectedSuperAdmin(currentUser) &&
        (currentUser.admin_warning_message ||
          (currentUser.video_verification_requested_at &&
            currentUser.verification_status !== 'verified')) && (() => {
          const isFiveSecRequest =
            Boolean(currentUser.video_verification_requested_at) ||
            Boolean(
              currentUser.admin_warning_message?.startsWith('[5S_VIDEO_REQUEST]')
            );
          const isAppealReplyNotice = Boolean(
            currentUser.admin_warning_message?.startsWith('[APPEAL_REPLY]') ||
              currentUser.admin_warning_message?.startsWith('[APPEAL_APPROVED]') ||
              currentUser.admin_warning_message?.startsWith('[APPEAL_REJECTED]')
          );
          const cleanWarningText = currentUser.admin_warning_message
            ? currentUser.admin_warning_message
                .replace(
                  /^\[(5S_VIDEO_REQUEST|APPEAL_REPLY|APPEAL_APPROVED|APPEAL_REJECTED)\]\s*/,
                  ''
                )
                .trim()
            : 'Super Admin requested a live 5-second front-camera video to verify your identity.';
          return (
            <div
              role="alert"
              className="bg-amber-50 border-b border-amber-300 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-950"
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                {isFiveSecRequest ? (
                  <Video className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                )}
                <div className="min-w-0">
                  <span className="font-semibold">
                    {isFiveSecRequest
                      ? '5s Live Verification Requested: '
                      : isAppealReplyNotice
                        ? 'Super Admin Appeal Update: '
                        : 'Super Admin Warning: '}
                  </span>
                  <span>{cleanWarningText}</span>
                </div>
              </div>
              {isFiveSecRequest ? (
                <button
                  type="button"
                  onClick={() => setVideoModalTarget({ mode: 'initial' })}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Video className="w-3.5 h-3.5" />
                  Record 5s Video Now
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    setCurrentUser((prev) =>
                      prev ? { ...prev, admin_warning_message: null } : prev
                    );
                    await supabase
                      .from('profiles')
                      .update({
                        admin_warning_message: null,
                        updated_at: new Date().toISOString(),
                      })
                      .eq('id', currentUser.id)
                      .then(() => undefined, () => undefined);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-200/70 hover:bg-amber-200 text-amber-950 text-xs font-semibold shrink-0"
                >
                  Acknowledge
                </button>
              )}
            </div>
          );
        })()}

      {/* Immediate Chat Request Identity Verification Alert (Visible across mobile & desktop) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        outgoingVerificationNeeded.length > 0 && (
          <div
            role="alert"
            className="bg-[#F2F6F3] border-b border-[#15803D]/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm text-[#14532D]"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Video className="w-4 h-4 text-[#15803D] shrink-0" />
              <span className="truncate">
                <strong>
                  {outgoingVerificationNeeded[0].receiver?.full_name ||
                    'Family Member'}
                  :
                </strong>{' '}
                Identity verification requested before accepting your chat
                request.
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setVideoModalTarget({
                  requestId: outgoingVerificationNeeded[0].id,
                  targetName:
                    outgoingVerificationNeeded[0].receiver?.full_name,
                  mode: 'request',
                })
              }
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Video className="w-3.5 h-3.5" />
              Record 5s Video Now
            </button>
          </div>
        )}

      {/* Immediate 5-Strike Moderation Warning Banner */}
      {strikeAlertMessage && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-4 py-3 flex items-start sm:items-center justify-between gap-3 text-xs sm:text-sm text-red-900"
        >
          <span className="font-medium">{strikeAlertMessage}</span>
          <button
            type="button"
            onClick={() => setStrikeAlertMessage(null)}
            aria-label="Dismiss warning"
            className="p-1 text-red-700 hover:text-red-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          className={`fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-xl text-white text-xs sm:text-sm font-medium shadow-lg max-w-[92vw] text-center ${
            toastMessage.startsWith('Saved:')
              ? 'bg-[#15803D] border border-emerald-300/40'
              : 'bg-[#0F2419]'
          }`}
        >
          {toastMessage}
        </div>
      )}

      {/* Main Content */}
      {initializing ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-[#15803D] text-white flex items-center justify-center mx-auto">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <p className="text-sm text-[#4A6355]">
              Connecting to Saddam Family sanctuary...
            </p>
          </div>
        </div>
      ) : !currentUser && unconfirmedEmail ? (
        <div className="flex-1 max-w-xl w-full mx-auto px-4 py-10 flex items-center justify-center">
          <section className="w-full rounded-3xl bg-white border border-[#E2EBE4] p-6 sm:p-8 shadow-xs space-y-5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#F2F6F3] border border-[#15803D]/20 text-[#15803D] flex items-center justify-center mx-auto">
              <Mail className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F2419]">
                Confirm Your Email Address
              </h1>
              <p className="text-xs sm:text-sm text-[#4A6355] leading-relaxed">
                For Saddam Family security, unconfirmed email accounts cannot
                access the member directory or send requests. Please click the
                verification link sent to{' '}
                <span className="font-semibold text-[#0F2419]">
                  {unconfirmedEmail}
                </span>
                .
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                disabled={resendingConfirmEmail}
                onClick={async () => {
                  setResendingConfirmEmail(true);
                  const { error } = await supabase.auth.resend({
                    type: 'signup',
                    email: unconfirmedEmail,
                    options: { emailRedirectTo: window.location.origin },
                  });
                  setResendingConfirmEmail(false);
                  if (error) {
                    showToast(error.message);
                  } else {
                    showToast(
                      `Confirmation email re-sent to ${unconfirmedEmail}.`
                    );
                  }
                }}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Mail className="w-4 h-4" />
                {resendingConfirmEmail
                  ? 'Sending...'
                  : 'Resend Confirmation Email'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await loadAppData();
                  if (res.profile) {
                    showToast('Email confirmed! Checking verification status.');
                  } else {
                    showToast(
                      'Email is still not confirmed. Check your inbox or spam folder.'
                    );
                  }
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#14532D] text-sm font-medium flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Check Status
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] text-sm font-medium flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </section>
        </div>
      ) : !currentUser ? (
        <AuthScreen
          onAuthSuccess={async () => {
            setSessionExpiredNotice(null);
            await loadAppData();
          }}
          onOpenSafetyShield={() => setSafetyModalOpen(true)}
          sessionExpiredNotice={sessionExpiredNotice}
        />
      ) : isRegularMemberBlocked ? (
        (() => {
          const targetBanMs =
            !currentUser.is_permanently_blocked && currentUser.ban_until
              ? new Date(currentUser.ban_until).getTime()
              : NaN;
          const remainingMs = Number.isFinite(targetBanMs)
            ? Math.max(0, targetBanMs - nowMs)
            : 0;
          const remainingTotalSec = Math.ceil(remainingMs / 1000);
          const pad2 = (n: number) => String(n).padStart(2, '0');
          const remainingCooldown =
            !currentUser.is_permanently_blocked && remainingMs > 0
              ? (() => {
                  const d = Math.floor(remainingTotalSec / 86400);
                  const h = Math.floor((remainingTotalSec % 86400) / 3600);
                  const m = Math.floor((remainingTotalSec % 3600) / 60);
                  const s = remainingTotalSec % 60;
                  return d > 0
                    ? `${d}d ${pad2(h)}h ${pad2(m)}m ${pad2(s)}s`
                    : `${pad2(h)}h ${pad2(m)}m ${pad2(s)}s`;
                })()
              : null;
          const rawAdminMsg = (currentUser.admin_warning_message || '').trim();
          const appealReplyStatus = rawAdminMsg.startsWith('[APPEAL_REJECTED]')
            ? 'rejected'
            : rawAdminMsg.startsWith('[APPEAL_REPLY]')
              ? 'reply'
              : null;
          const appealReplyText = appealReplyStatus
            ? rawAdminMsg
                .replace(/^\[(APPEAL_REPLY|APPEAL_REJECTED)\]\s*/, '')
                .trim()
            : '';

          return (
            <div className="flex-1 max-w-xl w-full mx-auto px-4 py-8 flex items-center justify-center">
              <section className="w-full rounded-3xl bg-white border border-red-200 p-6 sm:p-8 shadow-xs space-y-5 text-center">
                <div
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
                    currentUser.is_permanently_blocked
                      ? 'bg-red-50 border-red-200 text-red-600'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                  }`}
                >
                  {currentUser.is_permanently_blocked ? (
                    <Ban className="w-6 h-6" />
                  ) : (
                    <Clock className="w-6 h-6" />
                  )}
                </div>
                <div className="space-y-2.5">
                  <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F2419]">
                    {currentUser.is_permanently_blocked
                      ? 'Account Permanently Blocked'
                      : remainingCooldown
                        ? 'Chat Cooldown Active'
                        : 'Account Temporarily Restricted'}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#4A6355] leading-relaxed">
                    {currentUser.block_reason ||
                      'Your account was paused by Family Safety Moderation. Only the Saddam Family Super Admin can review and unblock your account.'}
                  </p>
                  <div className="rounded-2xl border border-red-200 bg-red-50/50 p-4 space-y-2 text-xs">
                    <p className="font-mono tabular-nums font-semibold text-red-800">
                      Moderation Strikes: {currentUser.moderation_flags_count} / 5
                    </p>
                    {currentUser.is_permanently_blocked ? (
                      <p className="text-red-700 font-medium">
                        Permanent Block Active — Only the Super Admin can lift
                        this block.
                      </p>
                    ) : remainingCooldown ? (
                      <div className="space-y-1">
                        <p className="text-[11px] uppercase tracking-wide font-semibold text-red-700">
                          Cooldown Remaining
                        </p>
                        <p className="font-mono tabular-nums text-2xl sm:text-3xl text-[#0F2419] font-bold tracking-tight">
                          {remainingCooldown}
                        </p>
                        <p className="text-[11px] text-[#4A6355]">
                          Aap abhi message/media nahi bhej sakte. Timer{' '}
                          <span className="font-mono font-semibold">
                            00:00:00
                          </span>{' '}
                          hote hi chat box apne aap unlock ho jayega.
                        </p>
                      </div>
                    ) : (
                      <p className="text-[#4A6355]">
                        If your cooldown has finished, tap Check Status below.
                      </p>
                    )}
                  </div>
                </div>

                {/* Live Super Admin Reply / Decision (synced via Realtime) */}
                {appealReplyStatus && appealReplyText && (
                  <div
                    className={`rounded-2xl border p-3.5 text-left space-y-1 text-xs ${
                      appealReplyStatus === 'rejected'
                        ? 'border-red-200 bg-red-50/70 text-red-900'
                        : 'border-[#15803D]/30 bg-[#F2F6F3] text-[#14532D]'
                    }`}
                  >
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      {appealReplyStatus === 'rejected'
                        ? 'Super Admin Decision (Appeal Declined)'
                        : 'Super Admin Reply'}
                    </p>
                    <p className="leading-relaxed break-words">
                      {appealReplyText}
                    </p>
                    {currentUser.admin_warning_at && (
                      <p className="text-[10px] font-mono opacity-75">
                        {new Date(currentUser.admin_warning_at).toLocaleString()}
                      </p>
                    )}
                  </div>
                )}

                {/* Appeal / Maafinama Box */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (sendingBlockedAppeal || !blockedAppealDraft.trim()) {
                      return;
                    }
                    setSendingBlockedAppeal(true);
                    setBlockedAppealNotice(null);
                    setBlockedAppealError(null);
                    try {
                      const res = await handleSubmitModerationAppeal(
                        blockedAppealDraft
                      );
                      if (res.ok) {
                        setBlockedAppealDraft('');
                        setBlockedAppealNotice(
                          'Aapki appeal / maafinama Super Admin ko bhej di gayi hai.'
                        );
                      } else {
                        setBlockedAppealError(
                          res.error || 'Appeal send nahi ho saki.'
                        );
                      }
                    } finally {
                      setSendingBlockedAppeal(false);
                    }
                  }}
                  className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 text-left space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0F2419] inline-flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 text-[#15803D]" />
                      Appeal / Maafinama to Super Admin
                    </p>
                    <span className="text-[10px] font-mono text-[#4A6355]">
                      {blockedAppealDraft.length}/500
                    </span>
                  </div>
                  {lastSubmittedAppeal && (
                    <div className="rounded-xl border border-[#15803D]/25 bg-white px-3 py-2 text-[11px] text-[#4A6355] space-y-0.5">
                      <p className="font-semibold text-[#14532D] inline-flex items-center gap-1">
                        <Check className="w-3 h-3 text-[#15803D]" />
                        Last Sent ·{' '}
                        {new Date(lastSubmittedAppeal.sentAt).toLocaleString()}
                      </p>
                      <p className="break-words">
                        &ldquo;{lastSubmittedAppeal.text}&rdquo;
                      </p>
                    </div>
                  )}
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={blockedAppealDraft}
                    disabled={sendingBlockedAppeal}
                    onChange={(e) => setBlockedAppealDraft(e.target.value)}
                    placeholder="Apni safai ya maafi Super Admin ko likhein..."
                    aria-label="Apni safai ya maafi Super Admin ko likhein"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2EBE4] bg-white text-xs sm:text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] resize-none"
                  />
                  <button
                    type="submit"
                    disabled={
                      sendingBlockedAppeal || !blockedAppealDraft.trim()
                    }
                    className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55"
                  >
                    {sendingBlockedAppeal ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    {sendingBlockedAppeal ? 'Sending Appeal...' : 'Send Appeal'}
                  </button>
                  {blockedAppealNotice && (
                    <p className="text-[11px] font-medium text-[#15803D]">
                      {blockedAppealNotice}
                    </p>
                  )}
                  {blockedAppealError && (
                    <p className="text-[11px] font-medium text-red-700">
                      {blockedAppealError}
                    </p>
                  )}
                </form>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await loadAppData();
                      if (res.profile && !res.profile.is_blocked) {
                        showToast('Your account is now active again!');
                      } else {
                        showToast(
                          'Still restricted — check cooldown timer or wait for Super Admin reply.'
                        );
                      }
                    }}
                    className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Check Status
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] text-sm font-medium flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              </section>
            </div>
          );
        })()
      ) : !isVerifiedUser ? (
        <PendingVerificationScreen
          profile={currentUser}
          rlsError={canOpenSuperAdminDashboard ? rlsError : null}
          onStartVideoVerification={() =>
            setVideoModalTarget({ requestId: null })
          }
          onRefreshStatus={async () => {
            const res = await loadAppData();
            if (res.profile?.verification_status === 'verified') {
              showToast(
                res.profile.role === 'super_admin'
                  ? 'Welcome, Super Admin! Your profile is verified and unlocked.'
                  : 'Your profile is verified! Welcome to Family Deen Chat.'
              );
            } else if (res.rlsBlocked && canOpenSuperAdminDashboard) {
              showToast(
                'Still blocked by Supabase RLS. Run the RLS Fix SQL in Supabase SQL Editor first.'
              );
            } else {
              showToast('Status checked — awaiting Super Admin approval.');
            }
          }}
          onOpenSafetyShield={() => {
            setSafetyEditMode(false);
            setSafetyModalOpen(true);
          }}
          onEditProfile={() => {
            setSafetyEditMode(true);
            setSafetyModalOpen(true);
          }}
          onSignOut={handleSignOut}
        />
      ) : !canOpenSuperAdminDashboard && deviceSecurityLockState.locked ? (
        <div className="flex-1 max-w-xl w-full mx-auto px-4 py-10 flex items-center justify-center">
          <section className="w-full rounded-3xl bg-white border border-amber-200 p-6 sm:p-8 shadow-xs space-y-5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F2419]">
                New Device Verification Required
              </h1>
              <p className="text-xs sm:text-sm text-[#4A6355] leading-relaxed">
                This family account is already active on another device. For security against unauthorized logins, chats, calls, and SOS stay locked on this new device until you complete a 5-second live front-camera video check and the Super Admin trusts this device.
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 text-left text-xs space-y-1.5">
              <p className="font-semibold text-[#0F2419]">
                New Untrusted Device:{' '}
                <span className="font-mono font-normal">
                  {deviceSecurityLockState.currentDevice
                    ? `${deviceSecurityLockState.currentDevice.device_type} · ${deviceSecurityLockState.currentDevice.browser} · ${deviceSecurityLockState.currentDevice.os}`
                    : 'Current Browser / Phone'}
                </span>
              </p>
              {deviceSecurityLockState.previousDevice && (
                <p className="text-[#4A6355]">
                  Existing Device:{' '}
                  <span className="font-mono text-[#0F2419]">
                    {deviceSecurityLockState.previousDevice.device_type} ·{' '}
                    {deviceSecurityLockState.previousDevice.browser} ·{' '}
                    {deviceSecurityLockState.previousDevice.os}
                  </span>
                </p>
              )}
            </div>

            {deviceSecurityLockState.videoSubmitted && (
              <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] px-4 py-3 text-xs text-[#14532D] font-medium">
                5-second live verification video submitted! Waiting for the Super Admin to tap &ldquo;Trust&rdquo; on this new device.
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  setVideoModalTarget({ requestId: null, mode: 'new_device' })
                }
                className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Video className="w-4 h-4" />
                {deviceSecurityLockState.videoSubmitted
                  ? 'Re-record 5-Second Live Video'
                  : 'Record 5-Second Live Video'}
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    lastDeviceSyncAtRef.current = null;
                    await loadAppData();
                    showToast('Checked device trust status.');
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  Check Status
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* Verified Home Experience: Responsive Mobile-First & Desktop Split */
        <main className="flex-1 max-w-7xl w-full mx-auto lg:px-6 lg:py-5 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 min-h-0">
          {/* Left Column: My Chats & Chat Requests (Hidden on mobile when inside an active Chat Window) */}
          <section
            className={`${
              activeChatPeerId ? 'hidden lg:flex' : 'flex'
            } lg:col-span-5 xl:col-span-4 flex-col ${activeTheme.sidebarPanelClass} lg:rounded-3xl lg:border overflow-hidden flex-1 min-h-0 lg:h-[calc(100dvh-7.5rem)] transition-colors`}
          >
            {/* Segmented Tabs: My Chats | Chat Requests */}
            <div className={`p-3 sm:p-4 border-b ${activeTheme.sidebarSectionBorderClass} space-y-3 shrink-0`}>
              <div className="flex items-center justify-between gap-2">
                <div className={`grid grid-cols-2 gap-1 p-1 ${activeTheme.sidebarTabTrackClass} rounded-xl flex-1`}>
                  <button
                    type="button"
                    onClick={() => handleSelectMainTab('chats')}
                    className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap tabular-nums flex items-center justify-center gap-1.5 ${
                      activeTab === 'chats'
                        ? activeTheme.sidebarActiveTabClass
                        : activeTheme.sidebarInactiveTabClass
                    }`}
                  >
                    <span>My Chats ({acceptedChats.length})</span>
                    {totalUnreadCount > 0 && (
                      <span
                        className={`min-w-[18px] h-[18px] px-1 rounded-full ${activeTheme.accentSolidBtnClass} text-[10px] font-mono font-bold inline-flex items-center justify-center tabular-nums`}
                      >
                        {totalUnreadCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectMainTab('requests')}
                    className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      activeTab === 'requests'
                        ? activeTheme.sidebarActiveTabClass
                        : activeTheme.sidebarInactiveTabClass
                    }`}
                  >
                    Chat Requests ({requestsTabBadgeCount})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setAiAssistantModalOpen(true)}
                  aria-label="Open Dual-Mode AI Assistant"
                  title="Deen & General AI Assistant"
                  className={`min-h-[44px] min-w-[44px] px-3 rounded-xl ${activeTheme.accentSolidBtnClass} flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0 transition-colors`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span className="hidden sm:inline lg:hidden xl:inline">
                    AI
                  </span>
                </button>
              </div>

              {activeTab === 'chats' && (
                <div className="relative">
                  <Search className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                  <input
                    type="text"
                    value={searchQuery}
                    disabled={chatFreezeEnabled}
                    onChange={(e) => {
                      if (chatFreezeEnabled) return;
                      setSearchQuery(e.target.value);
                    }}
                    placeholder="Search family chats..."
                    className={`w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border text-sm focus:outline-none transition-colors ${activeTheme.sidebarSearchClass}`}
                  />
                </div>
              )}
            </div>

            {/* List Body Wrapper (Scoped 100% Transparent Bubble Guard Overlay mounts ONLY here when locked) */}
            <div className="relative flex-1 min-h-0 flex flex-col">
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-20 lg:pb-4 space-y-3">

              {/* Outgoing requests needing on-demand 5s live camera verification */}
              {outgoingVerificationNeeded.map((req) => {
                const askerProfile =
                  req.sender_id === currentUser.id ? req.receiver : req.sender;
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl border border-[#15803D]/35 bg-[#F2F6F3] p-4 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <Video className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      <div className="text-xs text-[#14532D] space-y-1">
                        <p className="font-semibold">
                          5s Live Camera Verification Requested by{' '}
                          {askerProfile?.full_name || 'Family Member'}
                        </p>
                        <p>
                          Record a live 5-second front-camera video so they can
                          verify your identity
                          {req.status === 'accepted'
                            ? '.'
                            : ' and accept.'}{' '}
                          Auto-deletes after 24 hours.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setVideoModalTarget({
                          requestId: req.id,
                          targetName: askerProfile?.full_name,
                        })
                      }
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2"
                    >
                      <Video className="w-4 h-4" />
                      Record 5s Live Camera Verification
                    </button>
                  </div>
                );
              })}

              {activeTab === 'chats' ? (
                <>
                  {/* Active Auto-Reply / Answering Machine Reminder Banner */}
                  {autoReplyConfig.enabled && (
                    <div className="rounded-2xl border border-amber-300/80 bg-amber-50 p-3 flex items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2 min-w-0">
                        <Bot className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-amber-950 truncate">
                            Auto-Reply / Answering Machine ON
                          </p>
                          <p className="text-[11px] text-amber-900 truncate">
                            {autoReplyConfig.message}
                            {autoReplyConfig.availableBackAt
                              ? ` · Back: ${autoReplyConfig.availableBackAt}`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsInitialTab('general');
                            setSettingsFocusSection(null);
                            setSettingsModalOpen(true);
                          }}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-[11px] font-semibold text-amber-950"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSaveAutoReplyConfig({
                              ...autoReplyConfig,
                              enabled: false,
                            })
                          }
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-[11px] font-semibold text-white"
                        >
                          Turn OFF
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Incoming Chat Request Banner right inside My Chats so members can verify or accept immediately */}
                  {incomingRequests.length > 0 && (() => {
                    const topReq = incomingRequests[0];
                    const isAcceptedRecheck = topReq.status === 'accepted';
                    const peer =
                      topReq.sender_id === currentUser.id
                        ? topReq.receiver
                        : topReq.sender;
                    const peerName = peer?.full_name || 'Family Member';
                    const isPeerAdmin = isProtectedSuperAdmin(peer);
                    const fallbackVid = latestVideoByRequestId.get(topReq.id);
                    const reqVideoUrl =
                      topReq.request_video_url ||
                      topReq.verification_video_url ||
                      fallbackVid?.video_url ||
                      null;
                    const reqExpires =
                      topReq.verification_expires_at ||
                      fallbackVid?.expires_at ||
                      null;
                    const reqVideoValid = Boolean(
                      reqVideoUrl &&
                        (!reqExpires ||
                          new Date(reqExpires).getTime() > Date.now())
                    );
                    const isReqVideoRequested =
                      Boolean(topReq.video_requested) ||
                      topReq.status === 'video_requested' ||
                      topReq.status === 'verification_required';

                    return (
                      <div className="rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] p-3.5 space-y-2.5 mb-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#14532D] flex items-center gap-1.5">
                            <UserPlus className="w-3.5 h-3.5 text-[#15803D]" />
                            {isAcceptedRecheck
                              ? `5s Identity Re-Check (${incomingRequests.length})`
                              : `Incoming Chat Request (${incomingRequests.length})`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSelectMainTab('requests')}
                            className="text-[11px] font-semibold text-[#15803D] hover:underline"
                          >
                            Review All
                          </button>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            src={peer?.avatar_url}
                            name={peerName}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-xs text-[#0F2419] truncate">
                              {peerName}
                            </p>
                            <p className="text-[11px] text-[#4A6355] truncate">
                              {formatMemberRelationAndTitle(peer)}
                              {reqVideoValid
                                ? ' · 5s Live Video Ready'
                                : isReqVideoRequested
                                  ? ' · Awaiting 5s Live Video'
                                  : ''}
                            </p>
                          </div>
                        </div>

                        {reqVideoValid && reqVideoUrl && (
                          <VerificationVideoPlayer
                            src={reqVideoUrl}
                            className="w-full max-h-44 rounded-xl bg-black object-cover"
                          />
                        )}

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            tabIndex={chatFreezeEnabled ? -1 : undefined}
                            onClick={() => {
                              if (chatFreezeEnabled) return;
                              void handleAcceptRequest(topReq);
                            }}
                            className="min-h-[38px] px-2 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            {isAcceptedRecheck ? 'Mark Verified' : 'Accept'}
                          </button>
                          <button
                            type="button"
                            tabIndex={chatFreezeEnabled ? -1 : undefined}
                            disabled={isReqVideoRequested && !reqVideoValid}
                            onClick={() => {
                              if (chatFreezeEnabled) return;
                              void handleRequestVerifyVideo(topReq);
                            }}
                            className="min-h-[38px] px-2 py-1.5 rounded-xl border border-[#15803D]/35 bg-white hover:bg-[#E5EFE7] text-[#14532D] text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-70"
                          >
                            <Video className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                            <span className="truncate">
                              {isReqVideoRequested && !reqVideoValid
                                ? 'Video Requested ✓'
                                : 'Request 5s Live Video'}
                            </span>
                          </button>
                          <button
                            type="button"
                            tabIndex={chatFreezeEnabled ? -1 : undefined}
                            disabled={isPeerAdmin}
                            onClick={() => {
                              if (chatFreezeEnabled) return;
                              void handleRejectRequest(topReq);
                            }}
                            className="min-h-[38px] px-2 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-45"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            {isPeerAdmin ? 'Protected' : 'Decline'}
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {acceptedChats.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-3">
                    <div
                      className={`w-12 h-12 rounded-2xl border ${activeTheme.accentPillClass} flex items-center justify-center mx-auto`}
                    >
                      <MessageCircle className="w-6 h-6" />
                    </div>
                    <h3
                      className={`font-serif text-base font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                    >
                      No Active Family Chats Yet
                    </h3>
                    <p
                      className={`text-xs ${activeTheme.sidebarMutedTextClass} max-w-xs mx-auto leading-relaxed`}
                    >
                      Accept an incoming connection in Chat Requests or send a
                      new request to start a private 1-to-1 conversation.
                    </p>
                    <button
                      type="button"
                      tabIndex={chatFreezeEnabled ? -1 : undefined}
                      onClick={() => {
                        if (chatFreezeEnabled) return;
                        setNewRequestModalOpen(true);
                      }}
                      className={`min-h-[44px] px-5 py-2.5 rounded-xl ${activeTheme.accentSolidBtnClass} text-xs font-semibold inline-flex items-center gap-2`}
                    >
                      <UserPlus className="w-4 h-4" />
                      Send Chat Request
                    </button>
                  </div>
                ) : (
                  <div className={`divide-y ${activeTheme.sidebarDividerClass}`}>
                    {acceptedChats.map(({ peer, lastMessage, unreadCount }) => {
                      const isActive = activeChatPeerId === peer.id;
                      const isPeerOnline = Boolean(
                        effectiveOnlineUserIds[peer.id]
                      );
                      const peerLastSeenText = !isPeerOnline
                        ? formatLastSeenLabel(
                            peerLastSeenMap[peer.id] || peer.last_seen_at
                          )
                        : null;
                      const isLastMine =
                        lastMessage?.sender_id === currentUser.id;
                      const lastPreviewText = lastMessage
                        ? isDeletedMessage(lastMessage)
                          ? isModerationRemovedContent(lastMessage.content)
                            ? lastMessage.content.startsWith(
                                MODERATION_REMOVED_MESSAGE
                              )
                              ? lastMessage.content
                              : MODERATION_REMOVED_MESSAGE
                            : isLastMine
                              ? DELETED_FOR_EVERYONE_YOU
                              : DELETED_FOR_EVERYONE_SENTINEL
                          : (() => {
                              const rawLast = (lastMessage.content || '').trim();
                              const bodyLast = rawLast.startsWith('↩ ')
                                ? rawLast.includes('\n\n')
                                  ? rawLast.slice(rawLast.indexOf('\n\n') + 2).trim()
                                  : rawLast
                                : rawLast;
                              const gifLast = parseGifMessageMarker(bodyLast);
                              if (gifLast.isGif) {
                                return gifLast.caption
                                  ? `🎞️ GIF · ${gifLast.caption}`
                                  : '🎞️ GIF';
                              }
                              const cardLast = parseIslamicCardMarker(bodyLast);
                              if (cardLast.isCard) {
                                return cardLast.card
                                  ? `🕌 ${cardLast.card.title}`
                                  : '🕌 Islamic Greeting';
                              }
                              const liveLocLast = parseLiveLocationMarker(bodyLast);
                              if (liveLocLast.isLiveLocation && liveLocLast.payload) {
                                return isLiveLocationPayloadActive(liveLocLast.payload)
                                  ? '📍 Live Location'
                                  : '📍 Live Location Ended';
                              }
                              return (
                                lastMessage.content ||
                                (lastMessage.media_url
                                  ? isPdfDocumentMedia(lastMessage)
                                    ? 'PDF document'
                                    : isVoiceNoteMedia(lastMessage)
                                      ? 'Voice note'
                                      : isVideoMedia(lastMessage)
                                        ? '🎥 Video'
                                        : 'Shared photo'
                                  : 'Accepted · Ready to chat privately')
                              );
                            })()
                        : 'Accepted · Ready to chat privately';

                      return (
                        <button
                          key={peer.id}
                          type="button"
                          tabIndex={chatFreezeEnabled ? -1 : undefined}
                          aria-disabled={chatFreezeEnabled || undefined}
                          onClick={() => {
                            if (chatFreezeEnabled) return;
                            setActiveChatPeerId(peer.id);
                          }}
                          className={`w-full min-h-[64px] px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors ${
                            isActive
                              ? activeTheme.sidebarRowActiveClass
                              : activeTheme.sidebarRowHoverClass
                          }`}
                        >
                          <Avatar
                            src={peer.avatar_url}
                            name={peer.full_name}
                            size="md"
                            isOnline={isPeerOnline}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p
                                className={`font-semibold text-sm ${activeTheme.sidebarPrimaryTextClass} truncate`}
                              >
                                {peer.full_name}
                              </p>
                              {lastMessage && (
                                <span
                                  className={`text-[11px] tabular-nums shrink-0 ${
                                    unreadCount > 0
                                      ? `${activeTheme.headerAccentTextClass} font-semibold`
                                      : activeTheme.sidebarMutedTextClass
                                  }`}
                                >
                                  {formatChatListTimestamp(lastMessage.created_at)}
                                </span>
                              )}
                            </div>
                            <p
                              className={`text-[11px] ${activeTheme.headerAccentTextClass} font-medium truncate`}
                            >
                              {isPeerOnline
                                ? `${formatMemberRelationAndTitle(peer)} · Online`
                                : peerLastSeenText
                                  ? `${formatMemberRelationAndTitle(peer)} · ${peerLastSeenText}`
                                  : `${formatMemberRelationAndTitle(peer)}${peer.phone ? ` · ${peer.phone}` : ''}`}
                            </p>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <div className="flex items-center gap-1 min-w-0 flex-1">
                                {isLastMine &&
                                  lastMessage &&
                                  !isDeletedMessage(lastMessage) && (
                                    <MessageStatusTicks
                                      status={resolveMessageStatus(lastMessage)}
                                      variant="list"
                                    />
                                  )}
                                <p
                                  className={`text-xs truncate ${
                                    isDeletedMessage(lastMessage) ? 'italic ' : ''
                                  }${
                                    unreadCount > 0
                                      ? `${activeTheme.sidebarPrimaryTextClass} font-semibold`
                                      : activeTheme.sidebarMutedTextClass
                                  }`}
                                >
                                  {lastPreviewText}
                                </p>
                              </div>
                              {unreadCount > 0 && (
                                <span
                                  className={`min-w-[20px] h-5 px-1.5 rounded-full ${activeTheme.accentSolidBtnClass} text-[11px] font-mono font-bold flex items-center justify-center tabular-nums shrink-0`}
                                >
                                  {unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                </>
              ) : incomingRequests.length === 0 &&
                outgoingPendingRequests.length === 0 &&
                outgoingVerificationNeeded.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-3">
                  <div
                    className={`w-12 h-12 rounded-2xl border ${activeTheme.accentPillClass} flex items-center justify-center mx-auto`}
                  >
                    <Users className="w-6 h-6" />
                  </div>
                  <h3
                    className={`font-serif text-base font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    No Pending Chat Requests
                  </h3>
                  <p
                    className={`text-xs ${activeTheme.sidebarMutedTextClass} max-w-xs mx-auto leading-relaxed`}
                  >
                    When someone sends you a chat request, their 3-button
                    Request Card (Accept, Request 5s Live Video, or Reject) will
                    appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {incomingRequests.map((req) => (
                    <RequestCard
                      key={req.id}
                      request={req}
                      currentUserId={currentUser.id}
                      fallbackVideo={latestVideoByRequestId.get(req.id) ?? null}
                      onAccept={(r) =>
                        chatFreezeEnabled
                          ? Promise.resolve()
                          : handleAcceptRequest(r)
                      }
                      onReject={(r) =>
                        chatFreezeEnabled
                          ? Promise.resolve()
                          : handleRejectRequest(r)
                      }
                      onRequestVerifyVideo={(r) =>
                        chatFreezeEnabled
                          ? Promise.resolve()
                          : handleRequestVerifyVideo(r)
                      }
                      onOpenSafetyShield={() => setSafetyModalOpen(true)}
                    />
                  ))}

                  {outgoingPendingRequests.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6355] px-1">
                        Sent Requests Awaiting Acceptance (
                        {outgoingPendingRequests.length})
                      </p>
                      {outgoingPendingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 flex items-center gap-3"
                        >
                          <Avatar
                            src={req.receiver?.avatar_url}
                            name={req.receiver?.full_name || 'Family Member'}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#0F2419] truncate">
                              {req.receiver?.full_name || 'Family Member'}
                            </p>
                            <p className="text-[11px] text-[#4A6355] truncate">
                              {req.request_video_url ||
                              req.verification_video_url
                                ? '5s live video sent · Waiting for recipient approval'
                                : 'Waiting for recipient to accept'}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Non-blocking One-Tap Missing Profile Photo Prompt (e.g., if confirmed via isolated email WebView) */}
              {currentUser.verification_status === 'verified' &&
                !currentUser.avatar_url &&
                !missingAvatarBannerDismissed && (
                  <div className="rounded-2xl border border-[#15803D]/25 bg-[#FAFBF9] p-3.5 flex items-start justify-between gap-2.5 mt-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Camera className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      <div className="text-xs text-[#14532D] space-y-1 min-w-0">
                        <p className="font-semibold">
                          Add Your Profile Photo
                        </p>
                        <p className="text-[11px] text-[#2E523A] leading-relaxed">
                          Your profile is showing initials right now. Add a photo so family members recognize you in chats.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSafetyEditMode(true);
                            setSafetyModalOpen(true);
                          }}
                          className="mt-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Add Profile Photo
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMissingAvatarBannerDismissed(true)}
                      aria-label="Dismiss profile photo reminder"
                      className="p-1 rounded-lg text-[#4A6355] hover:bg-white/70 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

              {/* Friendly Lock-Screen Push Notification Setup Banner (Pinned below list so chat rows never shift) */}
              {(pushStatus === 'default' || pushStatus === 'unconfigured') &&
                !pushBannerDismissed && (
                  <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] p-3.5 flex items-start justify-between gap-2.5 mt-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <BellRing className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      <div className="text-xs text-[#14532D] space-y-1 min-w-0">
                        <p className="font-semibold">
                          Never Miss Family Messages
                        </p>
                        <p className="text-[11px] text-[#2E523A] leading-relaxed">
                          {pushStatus === 'unconfigured'
                            ? 'Install Deen Chat as a mobile app. Add Firebase Spark keys in Super Admin Dashboard to unlock lock-screen alerts.'
                            : 'Enable lock-screen push notifications so messages alert your phone even when closed.'}
                        </p>
                        {pushStatus === 'default' && (
                          <button
                            type="button"
                            disabled={enablingPush}
                            onClick={() => void handleEnablePushNotifications()}
                            className="mt-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                          >
                            <BellRing className="w-3.5 h-3.5" />
                            {enablingPush
                              ? 'Enabling...'
                              : 'Enable Lock-Screen Alerts'}
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPushBannerDismissed(true);
                        try {
                          window.localStorage.setItem(
                            'fdc_push_banner_dismissed',
                            'true'
                          );
                        } catch {
                          // ignore storage errors
                        }
                      }}
                      aria-label="Dismiss notification prompt"
                      className="p-1 rounded-lg text-[#4A6355] hover:bg-white/70 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
            </div>
            {chatFreezeEnabled && <TransparentBubbleGuardOverlay />}
            </div>
          </section>

          {/* Right Column: Active 1-to-1 Chat Window (Full screen on mobile when selected, always visible split pane on desktop) */}
          <section
            className={`${
              activeChatPeerId ? 'flex' : 'hidden lg:flex'
            } lg:col-span-7 xl:col-span-8 flex-col flex-1 min-h-0 lg:h-[calc(100dvh-7.5rem)]`}
          >
            {activePeer ? (
              <ChatWindow
                currentUser={currentUser}
                peer={activePeer}
                messages={activeChatMessages}
                wallpaperId={wallpaperId}
                wallpaperClass={activeWallpaperClass}
                isPeerOnline={Boolean(effectiveOnlineUserIds[activePeer.id])}
                isPeerTyping={Boolean(
                  typingByRoom[getChatRoomId(currentUser.id, activePeer.id)]
                )}
                peerLastSeen={
                  peerLastSeenMap[activePeer.id] || activePeer.last_seen_at
                }
                onTypingActivity={emitTypingActivity}
                onVoiceRecordingActivity={emitVoiceRecordingActivity}
                onSendMessage={handleSendMessage}
                onToggleReaction={handleToggleReaction}
                onDeleteMessage={handleDeleteMessage}
                onAutoPurgeUnsafeLink={purgeUnsafeLinkMessage}
                onClearChat={handleClearChat}
                onNotifyToast={showToast}
                onOpenSafetyShield={() => setSafetyModalOpen(true)}
                onOpenSafeCheckInWithPeer={(peerId) => {
                  setSafeCheckInPreselectedGuardianId(peerId);
                  setSafeCheckInInitialMineMode(null);
                  setSafeCheckInPreselectedDest(null);
                  setSafeCheckInModalOpen(true);
                }}
                onSetSafeCheckOutDestination={(dest) => {
                  setSafeCheckInPreselectedDest({
                    lat: dest.lat,
                    lng: dest.lng,
                    label: dest.label,
                  });
                  setSafeCheckInPreselectedGuardianId(dest.senderId || null);
                  setSafeCheckInInitialTab('mine');
                  setSafeCheckInInitialMineMode('journey');
                  setSafeCheckInModalOpen(true);
                }}
                onRequestPeerVerification={handleRequestPeerVerification}
                onBlockPeer={handleBlockPeer}
                onStartCall={(type) => void handleStartCall(type)}
                emergencyKillSwitchActive={emergencyKillSwitchActive}
                onAdminInstantPurgeMedia={
                  canOpenSuperAdminDashboard
                    ? (msg) =>
                        handleAdminInstantPurgeMedia({
                          messageId: msg.id,
                          mediaPath: msg.media_path,
                          mediaUrl: msg.media_url,
                          senderId: msg.sender_id,
                          reason: 'Super Admin Instant Media Purge',
                        })
                    : undefined
                }
                onSubmitModerationAppeal={handleSubmitModerationAppeal}
                onCooldownExpired={handleAutoLiftExpiredCooldown}
                activeLiveLocationMessageId={liveLocationSession?.messageId ?? null}
                onStartLiveLocationWatch={handleStartLiveLocationWatch}
                onStopLiveLocation={handleStopLiveLocation}
                activeJoinedLiveLocationMessageId={
                  joinedLiveLocationSession?.messageId ?? null
                }
                joiningLiveLocationMessageId={joiningLiveLocationMessageId}
                liveLocationPeerOverlays={liveLocationPeerOverlays}
                onJoinLiveLocation={handleJoinLiveLocation}
                onStopJoinedLiveLocation={handleStopJoinedLiveLocation}
                focusMessageId={focusChatMessageId}
                onClearFocusMessageId={clearFocusChatMessageId}
              />
            ) : (
              <div
                className={`flex-1 rounded-3xl border ${activeTheme.containerBorderClass} ${activeWallpaperClass} flex flex-col items-center justify-center p-8 text-center space-y-4`}
              >
                <div
                  className={`w-14 h-14 rounded-2xl border ${activeTheme.headerShieldBtnClass} flex items-center justify-center shadow-xs`}
                >
                  <ShieldCheck className="w-7 h-7" />
                </div>
                <div className="max-w-md space-y-2">
                  <h2
                    className={`font-serif text-2xl font-semibold ${activeTheme.emptyTitleClass}`}
                  >
                    Assalamu Alaikum, {currentUser.full_name}
                  </h2>
                  <p
                    className={`text-sm ${activeTheme.emptyBodyClass} leading-relaxed`}
                  >
                    Select a family conversation from My Chats or review
                    incoming connections in Chat Requests. All 5-second identity
                    verification videos auto-delete after 24 hours.
                  </p>
                </div>
                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    aria-disabled={chatFreezeEnabled || undefined}
                    onClick={() => {
                      if (chatFreezeEnabled) return;
                      setNewRequestModalOpen(true);
                    }}
                    className={`min-h-[44px] px-5 py-2.5 rounded-xl ${activeTheme.composerSendBtnClass} text-sm font-semibold flex items-center gap-2`}
                  >
                    <UserPlus className="w-4 h-4" />
                    New Family Request
                  </button>
                  <button
                    type="button"
                    onClick={() => setSafetyModalOpen(true)}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border ${activeTheme.headerShieldBtnClass} text-sm font-medium flex items-center gap-2`}
                  >
                    <Clock className="w-4 h-4" />
                    Safety Center
                  </button>
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* Mobile Fixed Bottom Thumb-Zone Navigation Bar (<= 56px, only when on Verified Home list view) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !activeChatPeerId && (
        <nav
          aria-label="Mobile navigation"
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 border-t ${activeTheme.bottomNavClass} grid grid-cols-4 items-center pb-safe transition-colors`}
        >
          <button
            type="button"
            onClick={() => handleSelectMainTab('chats')}
            className={`relative h-full flex flex-col items-center justify-center gap-0.5 ${
              activeTab === 'chats'
                ? activeTheme.bottomNavActiveClass
                : activeTheme.bottomNavInactiveClass
            }`}
          >
            <MessageCircle className="w-5 h-5" />
            <span className="text-[10px] font-semibold">My Chats</span>
            {totalUnreadCount > 0 && (
              <span
                className={`absolute top-1.5 right-6 min-w-[16px] h-4 px-1 rounded-full ${activeTheme.accentSolidBtnClass} text-[10px] font-mono font-bold flex items-center justify-center tabular-nums`}
              >
                {totalUnreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSelectMainTab('requests')}
            className={`relative h-full flex flex-col items-center justify-center gap-0.5 ${
              activeTab === 'requests'
                ? activeTheme.bottomNavActiveClass
                : activeTheme.bottomNavInactiveClass
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Requests</span>
            {requestsTabBadgeCount > 0 && (
              <span
                className={`absolute top-1.5 right-6 min-w-[16px] h-4 px-1 rounded-full ${activeTheme.accentSolidBtnClass} text-[10px] font-mono font-bold flex items-center justify-center tabular-nums`}
              >
                {requestsTabBadgeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-disabled={chatFreezeEnabled || undefined}
            onClick={() => {
              if (chatFreezeEnabled) return;
              setNewRequestModalOpen(true);
            }}
            className={`h-full flex flex-col items-center justify-center gap-0.5 ${activeTheme.bottomNavInactiveClass}`}
          >
            <UserPlus className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Connect</span>
          </button>

          <button
            type="button"
            onClick={() => setSafetyModalOpen(true)}
            className={`h-full flex flex-col items-center justify-center gap-0.5 ${activeTheme.bottomNavInactiveClass}`}
          >
            <ShieldCheck className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Shield</span>
          </button>
        </nav>
      )}

      {/* Safety Shield & Supabase Setup Modal */}
      <SafetyShieldModal
        isOpen={safetyModalOpen}
        onClose={() => closeModalStepBack('safety')}
        currentUser={currentUser}
        pendingProfiles={profiles}
        schemaMissing={schemaMissing}
        rlsError={rlsError}
        initialEditProfile={safetyEditMode}
        wallpaperId={wallpaperId}
        onStartOwnVerification={
          currentUser
            ? () => navigateToModal('video_verification', 'safety')
            : undefined
        }
        onReviewProfile={handleReviewMemberProfile}
        onUpdateProfile={currentUser ? handleUpdateProfile : undefined}
        onSignOut={currentUser ? handleSignOut : undefined}
        onDeleteOwnAccount={
          currentUser &&
          !isProtectedSuperAdmin(currentUser) &&
          !isSuperAdminMenuAuthorized(currentUser)
            ? handleDeleteOwnAccount
            : undefined
        }
        pushStatus={pushStatus}
        enablingPush={enablingPush}
        onEnablePushNotifications={
          currentUser ? handleEnablePushNotifications : undefined
        }
        onOpenPushDiagnostics={
          canAccessPushDiagnostics
            ? () => navigateToModal('push_diagnostics', 'safety')
            : undefined
        }
        allowMemberPushDiagnostics={allowMemberPushDiagnostics}
        isHelperAdmin={isHelperAdmin}
        helperAdminPendingCount={
          isHelperAdmin
            ? profiles.filter(
                (p) =>
                  p.id !== currentUser?.id &&
                  !isProtectedSuperAdmin(p) &&
                  !isHelperAdminProfile(p, helperAdminIds) &&
                  (p.verification_status === 'video_submitted' ||
                    p.verification_status === 'pending')
              ).length
            : 0
        }
        onOpenHelperAdminPanel={
          isHelperAdmin
            ? () => navigateToModal('super_admin', 'safety')
            : undefined
        }
        canInstallApp={Boolean(deferredInstallPrompt)}
        isAppInstalled={isStandalonePwa}
        onInstallApp={handleTriggerInstallApp}
        onNotifyToast={showToast}
        autoCacheMediaEnabled={autoCacheMediaEnabled}
        onToggleAutoCacheMedia={(enabled) => {
          if (!currentUser) return;
          setAutoCacheMediaEnabled(currentUser.id, enabled);
          setAutoCacheMediaEnabledState(enabled);
          if (enabled) {
            setMediaNetworkResumeTick((t) => t + 1);
          }
          showToast(
            enabled
              ? 'Auto-Download Media ON — photos & videos cache locally (resumable).'
              : 'Auto-Download Media paused.'
          );
        }}
        autoDownloadNetworkMode={autoDownloadNetworkMode}
        onChangeAutoDownloadNetworkMode={(mode) => {
          if (!currentUser) return;
          setAutoDownloadNetworkMode(currentUser.id, mode);
          setAutoDownloadNetworkModeState(mode);
          setMediaNetworkResumeTick((t) => t + 1);
          showToast(
            mode === 'wifi_only'
              ? 'Auto-Download set to Wi-Fi Only.'
              : 'Auto-Download set to Wi-Fi + Mobile Data.'
          );
        }}
        chatFreezeEnabled={chatFreezeEnabled}
        onEnableChatFreeze={
          currentUser
            ? async (pin) => {
                const res = await enableChatFreezeWithPin(currentUser.id, pin);
                if (res.ok) {
                  setChatFreezeEnabled(true);
                  setActiveChatPeerId(null);
                  setNewRequestModalOpen(false);
                }
                return res;
              }
            : undefined
        }
        onDisableChatFreeze={
          currentUser
            ? async (pin) => {
                const res = await verifyAndDisableChatFreeze(
                  currentUser.id,
                  pin
                );
                if (res.ok) {
                  setChatFreezeEnabled(false);
                }
                return res;
              }
            : undefined
        }
        onExportEncryptedBackup={
          currentUser
            ? async ({ passphrase, includeMedia, onProgress }) =>
                exportEncryptedChatBackup({
                  currentUser,
                  messages: mergedMessages,
                  profiles,
                  clearedChatsMap,
                  hiddenMessageIds,
                  localReactionsMap,
                  passphrase,
                  includeMedia,
                  onProgress,
                })
            : undefined
        }
        onRestoreEncryptedBackup={
          currentUser
            ? async ({ file, passphrase, onProgress }) => {
                const res = await restoreEncryptedChatBackup({
                  file,
                  passphrase,
                  currentUser,
                  onProgress,
                });
                const refreshed = await listRestoredMessages(currentUser.id);
                setRestoredMessages(refreshed);
                if (
                  res.localState.localReactionsMap &&
                  Object.keys(res.localState.localReactionsMap).length > 0
                ) {
                  setLocalReactionsMap((prev) => {
                    const merged = {
                      ...res.localState.localReactionsMap,
                      ...prev,
                    };
                    writeLocalReactionsMap(currentUser.id, merged);
                    return merged;
                  });
                }
                showToast(
                  `Restored ${res.restoredMessageCount} messages locally (zero Supabase upload).`
                );
                return res;
              }
            : undefined
        }
        declinedOrBlockedRequests={declinedOrBlockedRequests}
        onReconnectOrUnblock={handleReconnectOrUnblockPeer}
        onToggleDiscoverability={
          currentUser ? handleToggleDiscoverability : undefined
        }
        updatingDiscoverability={updatingDiscoverability}
        discoverabilityColumnMissing={discoverabilityColumnMissing}
        onOpenCycleTracker={
          currentUser
            ? () => navigateToModal('cycle_tracker', 'safety')
            : undefined
        }
        onRetryConnection={async () => {
          const res = await loadAppData();
          if (res.profile?.verification_status === 'verified') {
            setSafetyModalOpen(false);
            setSafetyEditMode(false);
            showToast(
              res.profile.role === 'super_admin'
                ? 'Super Admin verified and unlocked!'
                : 'Profile verified and unlocked!'
            );
          } else if (!res.rlsBlocked && !res.schemaMissing) {
            showToast('Supabase connection verified!');
          }
        }}
      />

      {/* 100% Private Local-Only Women's Period & Cycle Calculator Modal */}
      {currentUser && (
        <PrivateCycleTrackerModal
          isOpen={cycleTrackerModalOpen}
          onClose={() => closeModalStepBack('cycle_tracker')}
          userId={currentUser.id}
          wallpaperId={wallpaperId}
          onNotifyToast={showToast}
        />
      )}

      {/* Push & Service Worker Diagnostics Modal (Super Admin Only by Default) */}
      <PushDiagnosticsModal
        isOpen={pushDiagnosticsOpen && canAccessPushDiagnostics}
        onClose={() => closeModalStepBack('push_diagnostics')}
        userId={currentUser?.id ?? null}
        senderName={currentUser?.full_name || 'Family Member'}
        canAccess={canAccessPushDiagnostics}
        onEnablePushNotifications={
          currentUser ? handleEnablePushNotifications : undefined
        }
      />

      {/* In-App Super Admin Dashboard / Restricted Helper Admin Panel */}
      {canModerateNormalMembers && (
        <SuperAdminDashboardModal
          isOpen={superAdminModalOpen && !isSuperAdminFullGateLocked}
          onClose={() => closeModalStepBack('super_admin')}
          currentUser={currentUser}
          profiles={profiles}
          helperAdminIds={helperAdminIds}
          verificationVideos={
            canOpenSuperAdminDashboard
              ? verificationVideos
              : verificationVideos.filter((v) => !v.request_id)
          }
          chatRequests={canOpenSuperAdminDashboard ? requests : []}
          moderationLogs={canOpenSuperAdminDashboard ? moderationLogs : []}
          schemaMissing={schemaMissing}
          rlsError={rlsError}
          onReviewProfile={handleReviewMemberProfile}
          onBlockMember={handleBlockMember}
          onApplyCooldownOrBan={handleApplyCooldownOrBan}
          onUnblockMember={handleUnblockMember}
          onSendCustomWarning={handleSendCustomWarning}
          onToggleHelperAdminRole={
            canOpenSuperAdminDashboard ? handleToggleHelperAdminRole : undefined
          }
          onToggleMemberVideoUpload={
            canOpenSuperAdminDashboard ? handleToggleMemberVideoUpload : undefined
          }
          onDeleteMemberAccount={
            canOpenSuperAdminDashboard
              ? handleDeleteMemberAccount
              : async () => {
                  showToast('Only the Super Admin can delete accounts.');
                }
          }
          onRunTestModeration={
            canOpenSuperAdminDashboard
              ? handleRunTestModeration
              : async () => undefined
          }
          onScanExistingPhotos={
            canOpenSuperAdminDashboard
              ? handleScanExistingChatPhotos
              : undefined
          }
          onMarkLogSafe={
            canOpenSuperAdminDashboard ? handleMarkModerationLogSafe : undefined
          }
          onInstantPurgeMedia={
            canOpenSuperAdminDashboard
              ? handleAdminInstantPurgeMedia
              : undefined
          }
          onRunMediaCleanup={handleRunMediaCleanup}
          onRetryConnection={async () => {
            await loadAppData();
            showToast('Supabase connection & logs refreshed!');
          }}
          onRefreshQueue={loadAppData}
          allowMemberPushDiagnostics={allowMemberPushDiagnostics}
          appSettingsTableMissing={appSettingsTableMissing}
          onToggleAllowMemberPushDiagnostics={
            handleToggleAllowMemberPushDiagnostics
          }
          requireAdminApproval={requireAdminApproval}
          onToggleRequireAdminApproval={
            canOpenSuperAdminDashboard
              ? handleToggleRequireAdminApproval
              : undefined
          }
          userDevices={canOpenSuperAdminDashboard ? userDevices : undefined}
          devicesTableMissing={
            canOpenSuperAdminDashboard ? devicesTableMissing : false
          }
          onRefreshDevices={
            canOpenSuperAdminDashboard ? fetchUserDevices : undefined
          }
          onUpdateDeviceSecurity={
            canOpenSuperAdminDashboard ? handleUpdateDeviceSecurity : undefined
          }
          onSendBroadcast={
            canOpenSuperAdminDashboard ? handleSendAdminBroadcast : undefined
          }
          activityAuditLogs={
            canOpenSuperAdminDashboard ? activityAuditLogs : undefined
          }
          activityTableMissing={
            canOpenSuperAdminDashboard ? activityTableMissing : false
          }
          onlineUserIds={
            canOpenSuperAdminDashboard ? effectiveOnlineUserIds : undefined
          }
          onlineDeviceIds={
            canOpenSuperAdminDashboard ? onlineDeviceIds : undefined
          }
          liveActiveCalls={
            canOpenSuperAdminDashboard ? liveActiveCalls : undefined
          }
          liveChatActivities={
            canOpenSuperAdminDashboard ? liveChatActivities : undefined
          }
          chatMessages={canOpenSuperAdminDashboard ? messages : undefined}
          onRefreshActivity={
            canOpenSuperAdminDashboard ? fetchActivityAuditLogs : undefined
          }
          sosAlerts={canOpenSuperAdminDashboard ? sosAlerts : undefined}
          sosTableMissing={
            canOpenSuperAdminDashboard ? sosTableMissing : false
          }
          onAcknowledgeSosAlert={
            canOpenSuperAdminDashboard ? handleAcknowledgeSosAlert : undefined
          }
          onResolveSosAlert={
            canOpenSuperAdminDashboard ? handleResolveSosAlert : undefined
          }
          onOpenSecurityVault={
            canOpenSuperAdminDashboard
              ? () => {
                  if (!canOpenSuperAdminDashboard || isSuperAdminFullGateLocked) {
                    return;
                  }
                  navigateToModal('security_vault', 'super_admin');
                }
              : undefined
          }
          intrusionLogsCount={
            canOpenSuperAdminDashboard ? securityIntrusionLogs.length : 0
          }
          emergencyKillSwitchActive={emergencyKillSwitchActive}
          onRequestMemberVideoVerification={
            handleRequestMemberVideoVerification
          }
          requestedVideoMemberIds={requestedVideoMemberIds}
          onUnblockChatConnection={handleReconnectOrUnblockPeer}
          onOpenHadith={
            canOpenSuperAdminDashboard
              ? () => navigateToModal('hadith', 'super_admin')
              : undefined
          }
        />
      )}

      {/* Secret Crescent Moon Exclusive Super Admin Security & Anti-Hacking Vault */}
      {canOpenSuperAdminDashboard && (
        <SuperAdminSecurityVaultModal
          isOpen={securityVaultOpen && !isSuperAdminFullGateLocked}
          onClose={() => closeModalStepBack('security_vault')}
          currentUser={currentUser}
          logs={securityIntrusionLogs}
          blockedTargets={securityBlockedTargets}
          tableMissing={securityVaultTableMissing}
          emergencyKillSwitchActive={emergencyKillSwitchActive}
          secretHashes={superAdminSecretHashes}
          isCurrentDeviceUntrusted={currentSuperAdminDeviceUntrusted}
          gateUnlockExpiresAt={superAdminGateExpiresAt}
          onSaveDualSecretHashes={handleSaveDualSecretHashes}
          onLockAppAndVaultNow={handleLockAppAndVaultNow}
          onTrustCurrentDevice={handleTrustCurrentSuperAdminDevice}
          onRefresh={fetchSecurityVaultData}
          onToggleBlockTarget={handleToggleSecurityBlockTarget}
          onForceLogoutDevice={handleForceLogoutByDeviceId}
          onToggleKillSwitch={handleToggleKillSwitch}
          onClearLogs={handleClearSecurityLogs}
        />
      )}

      {/* New Chat Request Modal */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <NewRequestModal
          isOpen={newRequestModalOpen && !chatFreezeEnabled}
          onClose={() => closeModalStepBack('new_request')}
          currentUserId={currentUser.id}
          profiles={profiles}
          existingPeerIds={existingPeerIds}
          declinedOrBlockedRequests={declinedOrBlockedRequests}
          onSendRequest={handleSendChatRequest}
          onReconnectOrUnblock={handleReconnectOrUnblockPeer}
        />
      )}

      {/* 5-Second Live Video Verification Modal */}
      {currentUser && (
        <VideoVerificationModal
          isOpen={videoModalTarget !== null}
          userId={currentUser.id}
          requestId={videoModalTarget?.requestId}
          targetName={videoModalTarget?.targetName}
          customTitle={
            videoModalTarget?.mode === 'new_device'
              ? 'New Device 5-Second Security Check'
              : undefined
          }
          customSubtitle={
            videoModalTarget?.mode === 'new_device'
              ? 'Record a quick 5-second live front-camera video so the Super Admin can confirm this new device belongs to you.'
              : undefined
          }
          onClose={() => closeModalStepBack('video_verification')}
          onOpenSafetyShield={() =>
            navigateToModal('safety', 'video_verification')
          }
          onSubmitted={handleVideoSubmitted}
        />
      )}

      {/* 1-to-1 WebRTC Private Video & Voice Call Full-Screen Overlay */}
      {currentUser && activeCallSession && !isNewDeviceLocked && (
        <CallOverlayModal
          key={activeCallSession.callId}
          session={activeCallSession}
          currentUser={currentUser}
          initialLocalStream={activeCallLocalStreamRef.current}
          autoAcceptOnMount={activeCallSession.callId === autoAcceptCallId}
          waitingCall={waitingCall}
          onDeclineWaitingCall={handleDeclineWaitingCall}
          onEndAndAcceptWaitingCall={handleEndAndAcceptWaitingCall}
          onPhaseChange={(updatedCallId: string, nextPhase: CallPhase) => {
            const curr = activeCallSessionRef.current;
            if (curr && curr.callId === updatedCallId && curr.phase !== nextPhase) {
              const updated = { ...curr, phase: nextPhase };
              activeCallSessionRef.current = updated;
              setActiveCallSession(updated);
            }
          }}
          onClose={() => {
            const closingCallId = activeCallSession.callId;
            rememberDismissedCallId(closingCallId);
            void markNativeCallDismissed(closingCallId);
            polledCallIdsRef.current.delete(closingCallId);
            void syncCallsTableRow('update', {
              callId: closingCallId,
              status: 'ended',
            });
            void dismissCallNotificationInSw(closingCallId);
            setAutoAcceptCallId((prev) =>
              prev === closingCallId ? null : prev
            );
            stopMediaStream(activeCallLocalStreamRef.current);
            activeCallLocalStreamRef.current = null;
            // Clear ref synchronously so immediate repeat/waiting calls never see a stale active session
            activeCallSessionRef.current = null;
            setActiveCallSession(null);

            // If Call #1 ended naturally while a 2nd caller is still waiting, promote it smoothly
            if (
              waitingCallRef.current &&
              waitingSwitchTimerRef.current === null
            ) {
              if (waitingPromoteDelayTimerRef.current !== null) {
                window.clearTimeout(waitingPromoteDelayTimerRef.current);
              }
              waitingPromoteDelayTimerRef.current = window.setTimeout(() => {
                waitingPromoteDelayTimerRef.current = null;
                const pendingWaiting = waitingCallRef.current;
                if (
                  !pendingWaiting ||
                  waitingSwitchTimerRef.current !== null ||
                  activeCallSessionRef.current ||
                  emergencyKillSwitchRef.current
                ) {
                  return;
                }
                waitingCallRef.current = null;
                setWaitingCall(null);
                waitingSwitchTimerRef.current = window.setTimeout(() => {
                  waitingSwitchTimerRef.current = null;
                  if (
                    !activeCallSessionRef.current &&
                    !emergencyKillSwitchRef.current
                  ) {
                    activeCallLocalStreamRef.current = null;
                    setActiveCallSession({
                      callId: pendingWaiting.callId,
                      roomId: pendingWaiting.roomId,
                      peer: pendingWaiting.peer,
                      callType: pendingWaiting.callType,
                      direction: 'incoming',
                      phase: 'incoming_ringing',
                    });
                  }
                }, 350);
              }, 60);
            }
          }}
          onIncomingCallUnanswered={(peerId, unansweredCallId, reason) => {
            void sendAutoReplyToPeerRef.current(peerId, {
              callId: unansweredCallId,
              reason,
            });
          }}
          onRecordCallHistory={handleRecordCallHistory}
          onNotifyToast={showToast}
        />
      )}

      {/* Password Recovery ("Set New Password") Modal */}
      {passwordRecoveryOpen && (
        <div
          className="fixed inset-0 z-[90] bg-[#0F2419]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-modal-title"
        >
          <div className="w-full max-w-md bg-white rounded-3xl border border-[#E2EBE4] shadow-xl overflow-hidden">
            <div className="bg-[#14532D] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="recovery-modal-title"
                    className="font-serif text-lg font-semibold leading-tight"
                  >
                    Set New Password
                  </h2>
                  <p className="text-[11px] text-[#D1FAE5]">
                    Choose a new password for your Family Deen Chat account
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPasswordRecoveryOpen(false);
                  setRecoveryError(null);
                }}
                aria-label="Close password reset dialog"
                className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCompletePasswordRecovery}
              className="p-5 space-y-4"
            >
              {recoveryError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{recoveryError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="recovery-new-password"
                  className="block text-xs font-medium text-[#14532D] mb-1.5"
                >
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="recovery-new-password"
                    type={showRecoveryPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={recoveryNewPassword}
                    onChange={(e) => setRecoveryNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[44px] px-3.5 pr-11 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRecoveryPassword((v) => !v)}
                    aria-label={
                      showRecoveryPassword ? 'Hide password' : 'Show password'
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#4A6355] hover:bg-[#F2F6F3]"
                  >
                    {showRecoveryPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="recovery-confirm-password"
                  className="block text-xs font-medium text-[#14532D] mb-1.5"
                >
                  Confirm New Password
                </label>
                <input
                  id="recovery-confirm-password"
                  type={showRecoveryPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={recoveryConfirmPassword}
                  onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordRecoveryOpen(false);
                    setRecoveryError(null);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] text-sm font-medium text-[#4A6355] hover:bg-[#F2F6F3]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingRecoveryPassword}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
                >
                  {updatingRecoveryPassword ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Update Password
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {currentUser && (
        <ChatThemePickerModal
          isOpen={themePickerOpen}
          onClose={() => closeModalStepBack('theme_picker')}
          activeThemeId={wallpaperId}
          onSelectTheme={handleChangeWallpaper}
        />
      )}

      {/* Settings Modal (General Trusted Contacts & How-To Guide + Incoming/Sent SOS Alerts) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <SettingsModal
          isOpen={settingsModalOpen}
          initialTab={settingsInitialTab}
          focusSection={settingsFocusSection}
          onClose={() => closeModalStepBack('settings')}
          currentUser={currentUser}
          profiles={profiles}
          trustedContactIds={myTrustedSosContacts}
          onSaveTrustedContacts={handleSaveSosTrustedContacts}
          sosAlerts={visibleSosAlerts}
          sosTableMissing={sosTableMissing}
          queuedSosJobs={queuedSosJobs}
          onAcknowledgeSosAlert={handleAcknowledgeSosAlert}
          onResolveSosAlert={handleResolveSosAlert}
          onRetryQueuedSosNow={handleRetryQueuedSosNow}
          onOpenThemePicker={() => navigateToModal('theme_picker', 'settings')}
          onOpenQuran={() => navigateToModal('quran', 'settings')}
          onOpenHadith={() => navigateToModal('hadith', 'settings')}
          onOpenQasas={() => navigateToModal('qasas', 'settings')}
          onOpenAppGuide={() => navigateToModal('app_guide', 'settings')}
          onOpenKidsCanvas={() => navigateToModal('kids_canvas', 'settings')}
          onOpenKidsDressUp={() => navigateToModal('kids_dressup', 'settings')}
          autoReplyConfig={autoReplyConfig}
          onSaveAutoReplyConfig={handleSaveAutoReplyConfig}
          autoCacheMediaEnabled={autoCacheMediaEnabled}
          onToggleAutoCacheMedia={(enabled) => {
            if (!currentUser) return;
            setAutoCacheMediaEnabled(currentUser.id, enabled);
            setAutoCacheMediaEnabledState(enabled);
            if (enabled) {
              setMediaNetworkResumeTick((t) => t + 1);
            }
            showToast(
              enabled
                ? 'Auto-Download Media ON — photos & videos cache locally (resumable).'
                : 'Auto-Download Media paused.'
            );
          }}
          autoDownloadNetworkMode={autoDownloadNetworkMode}
          onChangeAutoDownloadNetworkMode={(mode) => {
            if (!currentUser) return;
            setAutoDownloadNetworkMode(currentUser.id, mode);
            setAutoDownloadNetworkModeState(mode);
            setMediaNetworkResumeTick((t) => t + 1);
            showToast(
              mode === 'wifi_only'
                ? 'Auto-Download set to Wi-Fi Only.'
                : 'Auto-Download set to Wi-Fi + Mobile Data.'
            );
          }}
          onOpenSafetyShield={() => {
            setSafetyEditMode(false);
            navigateToModal('safety', 'settings');
          }}
        />
      )}

      {/* Al-Quran (Arabic + Hindi Audio) Reader Modal */}
      {currentUser && !isRegularMemberBlocked && (
        <QuranReaderModal
          isOpen={quranModalOpen}
          onClose={() => closeModalStepBack('quran')}
          onNotifyToast={showToast}
        />
      )}

      {/* Al-Hadith (Sihah Sittah · Arabic + Hindi Audio) Reader Modal */}
      {currentUser && !isRegularMemberBlocked && (
        <HadithReaderModal
          isOpen={hadithModalOpen}
          onClose={() => closeModalStepBack('hadith')}
          onNotifyToast={showToast}
          currentUser={currentUser}
          isSuperAdmin={canOpenSuperAdminDashboard}
          onSubmitHadithCorrection={handleSubmitHadithCorrection}
        />
      )}

      {/* Qasas-ul-Ambiya (Stories of the Prophets · Dual Script + Offline Hindi Audio) */}
      {currentUser && !isRegularMemberBlocked && (
        <QasasUlAmbiyaModal
          isOpen={qasasModalOpen}
          onClose={() => closeModalStepBack('qasas')}
          onNotifyToast={showToast}
        />
      )}

      {/* Dual-Mode Free AI Assistant Modal (Deen Ilm + General AI, 0 KB Server Storage) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
          <AiAssistantModal
            isOpen={aiAssistantModalOpen}
            onClose={() => closeModalStepBack('ai_assistant')}
            onOpenQuran={() => navigateToModal('quran', 'ai_assistant')}
            onOpenHadith={() => navigateToModal('hadith', 'ai_assistant')}
          />
        )}

      {/* How to Use & App Guide Modal (Bilingual Hinglish/Hindi + English) */}
      {currentUser && !isRegularMemberBlocked && (
        <AppGuideModal
          isOpen={appGuideModalOpen}
          onClose={() => closeModalStepBack('app_guide')}
          onOpenQuran={() => navigateToModal('quran', 'app_guide')}
          onOpenSafetyShield={() => {
            setSafetyEditMode(false);
            navigateToModal('safety', 'app_guide');
          }}
          onOpenSettings={
            isVerifiedUser && !isNewDeviceLocked
              ? () => {
                  setSettingsInitialTab('general');
                  navigateToModal('settings', 'app_guide');
                }
              : undefined
          }
        />
      )}

      {/* Isolated Kids Touch & Relax Canvas Modal (0 KB Server Storage) */}
      {currentUser && !isRegularMemberBlocked && (
        <KidsTouchCanvasModal
          isOpen={kidsCanvasModalOpen}
          onClose={() => closeModalStepBack('kids_canvas')}
        />
      )}

      {/* Isolated Kids Dress-Up & Mehndi Studio Modal (0 KB Server Storage) */}
      {currentUser && !isRegularMemberBlocked && (
        <KidsDressUpModal
          isOpen={kidsDressUpModalOpen}
          onClose={() => closeModalStepBack('kids_dressup')}
        />
      )}

      {/* Full-View Confirm SOS Emergency Safeguard Modal */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked &&
        sosConfirmModalOpen && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-sos-dialog-title"
            className="fixed inset-0 z-[95] bg-[#0F2419]/65 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-3xl bg-white border border-red-200 shadow-2xl overflow-hidden">
              <div className="bg-red-600 px-5 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="confirm-sos-dialog-title"
                      className="font-serif text-lg font-bold leading-tight"
                    >
                      Confirm SOS Emergency
                    </h2>
                    <p className="text-xs text-red-100">
                      Instant Family Safety Alert
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSosConfirmModalOpen(false)}
                  aria-label="Cancel SOS Emergency"
                  className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 flex items-center justify-center shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 space-y-2 text-xs sm:text-sm text-[#0F2419]">
                  <p className="font-semibold text-red-950">
                    Are you in an emergency right now?
                  </p>
                  <p className="text-xs text-[#4A6355] leading-relaxed">
                    Tapping <strong>YES, SEND SOS NOW</strong> will immediately capture your live GPS coordinates, alert the <strong>Super Admin</strong> and your <strong>{myTrustedSosContacts.length}</strong> selected trusted family contact{myTrustedSosContacts.length === 1 ? '' : 's'}, and open quick voice note &amp; nearby Hospitals/Police Stations.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSosConfirmModalOpen(false);
                      setSosModalOpen(true);
                    }}
                    className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white text-sm sm:text-base font-bold tracking-wide flex items-center justify-center gap-2 shadow-md transition-all"
                  >
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>YES, SEND SOS NOW</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSosConfirmModalOpen(false)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-sm font-semibold text-[#4A6355] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* Red SOS Emergency Full-Screen Modal (Auto-GPS + Voice Note + Quick Presets + 2-Min Retry + Nearby Hospitals & Police) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <SosEmergencyModal
          isOpen={sosModalOpen}
          onClose={() => closeModalStepBack('sos')}
          currentUser={currentUser}
          profiles={profiles}
          trustedContactIds={myTrustedSosContacts}
          queuedJobs={queuedSosJobs}
          activeAlert={myOwnActiveSosAlert}
          onDispatchSos={handleDispatchSos}
          onRetryQueuedNow={handleRetryQueuedSosNow}
          onResolveAlert={handleResolveSosAlert}
        />
      )}

      {/* Mandatory 2-Step Confirm SOS Resolution Modal (with required comment + quick chips) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <ConfirmSosResolutionModal
          isOpen={Boolean(pendingResolveAlertRecord)}
          alert={pendingResolveAlertRecord}
          senderProfile={
            pendingResolveAlertRecord
              ? profiles.find((p) => p.id === pendingResolveAlertRecord.sender_id) ||
                null
              : null
          }
          onCancel={handleCancelResolveSosAlert}
          onConfirmResolve={handleConfirmResolveSosAlert}
        />
      )}

      {/* Hardware-Locked "Fi Amanillah" Safe Check-In & 2-Minute Live Journey Modal (All Verified Roles) */}
      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <SafeCheckInModal
          isOpen={safeCheckInModalOpen}
          onClose={() => closeModalStepBack('safe_checkin')}
          currentUser={currentUser}
          profiles={profiles}
          acceptedContactIds={acceptedSafeCheckInContactIds}
          trustedContactIds={myTrustedSosContacts}
          preselectedGuardianId={safeCheckInPreselectedGuardianId}
          openLiveCameraOnOpen={safeCheckInAutoOpenCamera}
          initialTab={safeCheckInInitialTab}
          initialMineMode={safeCheckInInitialMineMode}
          preselectedDestination={safeCheckInPreselectedDest}
          safeCheckIns={safeCheckIns}
          messages={messages}
          tableMissing={safeCheckInTableMissing}
          isSuperAdmin={canOpenSuperAdminDashboard}
          onStartSafeCheckIn={async (params) => {
            const res = await startHardwareSafeCheckIn({
              sender: currentUser,
              ...params,
            });
            if (res.tableMissing) setSafeCheckInTableMissing(true);
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) => [
                res.checkIn!,
                ...prev.filter((c) => c.id !== res.checkIn!.id),
              ]);
              playSafeCheckChime('safe');
              showToast(
                params.mode === 'journey'
                  ? 'Fi Amanillah! Live Journey started & GPS shared with Guardians.'
                  : 'Alhamdulillah! Safe Check-In hardware GPS locked.'
              );
            }
            return { ok: res.ok, error: res.error };
          }}
          onPingNow={async (session) => {
            const res = await sendSafeCheckInLivePing(
              session,
              currentUser.full_name
            );
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
            }
            return { ok: res.ok, error: res.error };
          }}
          onStopSession={async (checkInId) => {
            const res = await stopSafeCheckInSession(checkInId);
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
              showToast('Safe Check-In ended.');
            }
            return { ok: res.ok, error: res.error };
          }}
          onCompleteJourney={async (session) => {
            const res = await completeSafeCheckOutJourney(
              session,
              currentUser.full_name
            );
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
              playSafeCheckChime('safe');
              showToast(
                res.destVerified === true
                  ? `Alhamdulillah! Verified Arrival at Destination ✓ (${formatDistanceMeters(
                      res.destDistM
                    )} from pin).`
                  : res.destVerified === false
                    ? `Arrival recorded (${formatDistanceMeters(
                        res.destDistM
                      )} from selected destination pin) — Guardians notified with live GPS.`
                    : 'Alhamdulillah! Arrival confirmed & Guardians notified safely.'
              );
            }
            return {
              ok: res.ok,
              destVerified: res.destVerified,
              destDistM: res.destDistM,
              error: res.error,
            };
          }}
          onSendGuardianPrompt={async (session, message) => {
            const res = await sendGuardianSafetyPrompt({
              checkInId: session.id,
              guardianId: currentUser.id,
              guardianName: currentUser.full_name,
              senderId: session.sender_id,
              message,
            });
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
            }
            return { ok: res.ok, error: res.error };
          }}
          onRespondIAmSafe={async (session) => {
            const res = await respondIAmSafeWithFreshGps({
              checkIn: session,
              senderName: currentUser.full_name,
            });
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
              playSafeCheckChime('safe');
            }
            return { ok: res.ok, error: res.error };
          }}
          onSendLiveSelfieProof={async (session, selfieBlob) => {
            const res = await attachSafeCheckInLiveSelfieWithGps({
              checkIn: session,
              senderName: currentUser.full_name,
              selfieBlob,
            });
            if (res.ok && res.checkIn) {
              setSafeCheckIns((prev) =>
                prev.map((c) => (c.id === res.checkIn!.id ? res.checkIn! : c))
              );
              playSafeCheckChime('safe');
              showToast(
                'Alhamdulillah! Live selfie proof & fresh GPS sent to your Guardians.'
              );
            }
            return { ok: res.ok, error: res.error };
          }}
          onRefresh={fetchSafeCheckIns}
        />
      )}

      {currentUser &&
        isVerifiedUser &&
        !isRegularMemberBlocked &&
        !isNewDeviceLocked && (
        <SecurityAuditModal
          isOpen={securityAuditModalOpen}
          onClose={() => closeModalStepBack('security_audit')}
          isAuthenticated={Boolean(currentUser)}
          verificationStatus={currentUser?.verification_status ?? null}
          isSuperAdmin={canOpenSuperAdminDashboard}
          dualVaultConfigured={Boolean(
            superAdminSecretHashes.secret1Hash &&
              superAdminSecretHashes.secret2Hash
          )}
        />
      )}

      <AppUpdateBanner paused={Boolean(activeCallSession)} />
      <AndroidCallPermissionBanner
        enabled={Boolean(currentUser && isVerifiedForPresence)}
        paused={Boolean(activeCallSession)}
      />
      <OfflineIndicator />
    </div>
    </BackNavigationProvider>
  );
}
