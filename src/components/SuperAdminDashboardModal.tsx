import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Battery,
  BatteryCharging,
  BellRing,
  BookMarked,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  HardDrive,
  ImagePlus,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  MessageSquareWarning,
  Mic,
  MoreHorizontal,
  Phone,
  PhoneMissed,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Unlock,
  UserCheck,
  UserMinus,
  UserX,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import {
  popNavStep,
  pushUniqueNavStep,
  useBackHandler,
} from '../lib/backNavigation';
import {
  ActivityAuditLog,
  ChatMessage,
  ChatRequest,
  DELETED_FOR_EVERYONE_SENTINEL,
  fetchSuperAdminDualSecretHashes,
  fetchSuperAdminMasterPinHash,
  FamilyProfile,
  isDeletedMessage,
  isHelperAdminMenuAuthorized,
  isHelperAdminProfile,
  isProtectedSuperAdmin,
  isSuperAdminMenuAuthorized,
  LiveActiveCallEntry,
  LiveInteractionPresenceEntry,
  MAX_HELPER_ADMINS,
  ModerationLog,
  saveSuperAdminMasterPinHash,
  SosAlertRecord,
  supabase,
  SuperAdminDualSecretHashes,
  SUPABASE_ACTIVITY_AUDIT_SQL,
  SUPABASE_ADMIN_MODERATION_SQL,
  SUPABASE_APP_SETTINGS_SQL,
  SUPABASE_ARCHIVE_VAULT_SQL,
  SUPABASE_CUSTOM_TITLE_SQL,
  SUPABASE_HELPER_ADMIN_SQL,
  SUPABASE_IMAGE_MODERATION_SQL,
  SUPABASE_PRESENCE_PUSH_SQL,
  SUPABASE_PRIVACY_CONSENT_SQL,
  SUPABASE_READ_RECEIPTS_SQL,
  SUPABASE_RLS_FIX_SQL,
  SUPABASE_SAFE_CHECKIN_SQL,
  SUPABASE_SCHEMA_SQL,
  SUPABASE_SECURITY_VAULT_SQL,
  SUPABASE_SOS_SYSTEM_SQL,
  SUPABASE_STORAGE_OPTIMIZATION_SQL,
  SUPABASE_URL,
  SUPABASE_USER_DEVICES_SQL,
  UserDeviceRecord,
  VerificationVideoRecord,
} from '../lib/supabase';
import {
  copyTextReliable,
  type DeviceImeiVaultUpdateDetail,
  IMEI_VAULT_BROADCAST_CHANNEL,
  IMEI_VAULT_UPDATED_EVENT,
} from '../lib/imeiScanner';
import {
  ArchiveGenerationProgress,
  ArchiveMasterPasswordStatus,
  backupAndCleanOldChatMedia,
  BackupAndCleanProgress,
  clearSavedArchiveMasterPassword,
  downloadStagedArchiveBlob,
  formatArchiveBytes,
  formatArchiveMb,
  GeneratedMonthlyArchiveResult,
  generateEncryptedMonthlyArchivePdf,
  getArchiveMasterPasswordStatus,
  getDefaultArchiveMonthKey,
  hasSavedArchiveMasterPassword,
  listStagedMonthlyArchives,
  loadSavedArchiveMasterPassword,
  openNativeArchivePdf,
  purgeStagedArchiveFromBucket,
  runAutoClean30dWithPdfBackup,
  saveAutoArchivePasswordLocally,
  setArchiveMasterPassword,
  StagedArchiveItem,
  triggerLocalPdfDownload,
  verifyArchiveMasterPassword,
} from '../lib/archiveVault';
import {
  hashSuperAdminPinWithSalt,
  isValidSuperAdminPin,
  logSecurityIntrusionEvent,
  SUPER_ADMIN_PIN_MIN_LENGTH,
  VAULT_SECRET_MIN_LENGTH,
  verifySuperAdminPinHash,
  verifyVaultSecretHash,
} from '../lib/securityVault';
import {
  formatCallDurationTimer,
  parseCallHistoryContent,
} from '../lib/webrtcCall';
import {
  DEFAULT_SAFE_FEEDBACK_NOTE,
  DEFAULT_VIOLATION_TRAINING_NOTE,
  extractChatMediaStoragePath,
  extractMessageIdFromEvidencePath,
  formatBanCooldownRemaining,
  readConfirmedViolationLogsMap,
  readFlaggedEvidenceThumbnail,
  readLocalModerationLogMeta,
  readReviewedSafeLogsMap,
  resolveAdminModerationEvidenceUrl,
  saveViolationTrainingNote,
} from '../lib/imageModeration';
import {
  BroadcastMediaInput,
  formatMemberRelationAndTitle,
} from '../lib/profileUtils';
import {
  compressImageForUpload,
  trimAndCompressVideoTo10s,
} from '../lib/mediaOptimization';
import {
  formatDeviceBatteryDisplay,
  formatMaskedImei,
  formatRelativeDeviceTime,
  getIspBadgeVisual,
  isDeviceLiveOnline,
  isDeviceSuspicious,
  isSamePhoneAsTrustedDevice,
  resolveDeviceDisplayInfo,
} from '../lib/deviceTelemetry';
import {
  cleanupOldChatMedia,
  FullMediaCleanupSummary,
  getAutoCleanOldChatMediaEnabled,
  OldChatMediaPreview,
  previewOldChatMedia,
  setAutoCleanOldChatMediaEnabled,
} from '../lib/storageCleanup';
import { AdminDeviceMaps } from './AdminDeviceMaps';
import {
  AdminStorageBatteryMeter,
  AdminUsageStats,
  CleanupUsageDelta,
  fetchAdminUsageStats,
  formatBytesCompactLabel,
} from './AdminStorageBatteryMeter';
import { AudioCallDiagnosticsCard } from './AudioCallDiagnosticsCard';
import { Avatar } from './Avatar';
import { isPdfDocumentMedia, isVoiceNoteMedia } from './ChatWindow';
import { formatRemaining24h } from './SafetyShieldModal';
import { SosAlertsFeed } from './SosEmergencyModal';
import { openExternalUrlSafely } from '../lib/capacitorBridge';
import { VerificationVideoPlayer } from './VerificationVideoPlayer';

type AdminTab =
  | 'members'
  | 'pending'
  | 'appeals'
  | 'videos'
  | 'broadcast'
  | 'activity'
  | 'sos'
  | 'devices'
  | 'heatmap'
  | 'signal'
  | 'logs'
  | 'database';
type ActivityFilter = 'all' | 'live' | 'chat' | 'calls' | 'deleted';
type LogFilter =
  | 'all'
  | 'hadith_corrections'
  | 'ai_images'
  | 'bypassed'
  | 'blocks';
type SqlSnippetType =
  | 'archive_vault'
  | 'safe_checkin'
  | 'security_vault'
  | 'sos_system'
  | 'activity_audit'
  | 'device_audit'
  | 'helper_admin'
  | 'presence_push'
  | 'app_settings'
  | 'receipts'
  | 'image_moderation'
  | 'privacy'
  | 'storage'
  | 'moderation'
  | 'custom_title'
  | 'full'
  | 'rls';

interface SuperAdminDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FamilyProfile | null;
  profiles: FamilyProfile[];
  helperAdminIds?: string[];
  verificationVideos?: VerificationVideoRecord[];
  chatRequests?: ChatRequest[];
  moderationLogs: ModerationLog[];
  schemaMissing: boolean;
  rlsError: string | null;
  onReviewProfile: (profileId: string, approve: boolean) => Promise<void>;
  onBlockMember: (profileId: string, reason: string) => Promise<void>;
  onApplyCooldownOrBan: (
    profileId: string,
    mode: '24h' | '7d' | 'permanent',
    reason?: string
  ) => Promise<void>;
  onUnblockMember: (profileId: string) => Promise<void>;
  onSendCustomWarning: (profileId: string, warningText: string) => Promise<void>;
  onToggleHelperAdminRole?: (
    profileId: string,
    makeHelper: boolean
  ) => Promise<void>;
  onToggleMemberVideoUpload?: (
    profileId: string,
    allow: boolean
  ) => Promise<void>;
  onDeleteMemberAccount: (
    profileId: string,
    confirmationNote?: string
  ) => Promise<void>;
  onRunTestModeration: (sampleText: string) => Promise<void>;
  onScanExistingPhotos?: (
    onProgress: (scanned: number, total: number) => void
  ) => Promise<{ scanned: number; flagged: number; errors: number }>;
  onMarkLogSafe?: (log: ModerationLog, feedbackNote: string) => Promise<void>;
  onInstantPurgeMedia?: (params: {
    messageId?: string | null;
    mediaPath?: string | null;
    mediaUrl?: string | null;
    senderId: string;
    reason?: string;
    logId?: string | null;
  }) => Promise<void>;
  onRunMediaCleanup: (options?: {
    includeChatMedia?: boolean;
    chatMediaDays?: number;
    silent?: boolean;
  }) => Promise<FullMediaCleanupSummary>;
  onRetryConnection: () => Promise<void>;
  onRefreshQueue?: () => Promise<unknown> | void;
  allowMemberPushDiagnostics: boolean;
  appSettingsTableMissing?: boolean;
  onToggleAllowMemberPushDiagnostics: (
    nextEnabled: boolean
  ) => Promise<{ ok: boolean; tableMissing: boolean; error?: string }>;
  requireAdminApproval?: boolean;
  onToggleRequireAdminApproval?: (
    nextEnabled: boolean
  ) => Promise<{ ok: boolean; tableMissing: boolean; error?: string }>;
  userDevices?: UserDeviceRecord[];
  devicesTableMissing?: boolean;
  onRefreshDevices?: () => Promise<void>;
  onUpdateDeviceSecurity?: (
    deviceRecordId: string,
    action:
      | 'toggle_trust'
      | 'force_logout'
      | 'toggle_block'
      | 'reset_device_lock'
  ) => Promise<void>;
  onSendBroadcast?: (
    recipientIds: string[],
    messageText: string,
    media?: BroadcastMediaInput | null
  ) => Promise<{ sentCount: number; failedCount: number }>;
  activityAuditLogs?: ActivityAuditLog[];
  activityTableMissing?: boolean;
  onlineUserIds?: Record<string, boolean>;
  onlineDeviceIds?: Record<string, boolean>;
  liveActiveCalls?: LiveActiveCallEntry[];
  liveChatActivities?: LiveInteractionPresenceEntry[];
  chatMessages?: ChatMessage[];
  onRefreshActivity?: () => Promise<void>;
  sosAlerts?: SosAlertRecord[];
  sosTableMissing?: boolean;
  onAcknowledgeSosAlert?: (alertId: string, note?: string) => Promise<void>;
  onResolveSosAlert?: (alertId: string) => Promise<boolean | void>;
  onOpenSecurityVault?: () => void;
  intrusionLogsCount?: number;
  emergencyKillSwitchActive?: boolean;
  onRequestMemberVideoVerification?: (profileId: string) => Promise<boolean | void>;
  requestedVideoMemberIds?: Record<string, boolean>;
  onUnblockChatConnection?: (req: ChatRequest) => Promise<boolean>;
  onOpenHadith?: () => void;
}

export const SuperAdminDashboardModal: React.FC<
  SuperAdminDashboardModalProps
> = ({
  isOpen,
  onClose,
  currentUser,
  profiles,
  helperAdminIds = [],
  verificationVideos = [],
  chatRequests = [],
  moderationLogs,
  schemaMissing,
  rlsError,
  onReviewProfile,
  onBlockMember,
  onApplyCooldownOrBan,
  onUnblockMember,
  onSendCustomWarning,
  onToggleHelperAdminRole,
  onToggleMemberVideoUpload,
  onDeleteMemberAccount,
  onRunTestModeration,
  onScanExistingPhotos,
  onMarkLogSafe,
  onInstantPurgeMedia,
  onRunMediaCleanup,
  onRetryConnection,
  onRefreshQueue,
  allowMemberPushDiagnostics,
  appSettingsTableMissing = false,
  onToggleAllowMemberPushDiagnostics,
  requireAdminApproval = true,
  onToggleRequireAdminApproval,
  userDevices = [],
  devicesTableMissing = false,
  onRefreshDevices,
  onUpdateDeviceSecurity,
  onSendBroadcast,
  activityAuditLogs = [],
  activityTableMissing = false,
  onlineUserIds = {},
  onlineDeviceIds = {},
  liveActiveCalls = [],
  liveChatActivities = [],
  chatMessages = [],
  onRefreshActivity,
  sosAlerts = [],
  sosTableMissing = false,
  onAcknowledgeSosAlert,
  onResolveSosAlert,
  onOpenSecurityVault,
  intrusionLogsCount = 0,
  emergencyKillSwitchActive = false,
  onRequestMemberVideoVerification,
  requestedVideoMemberIds = {},
  onUnblockChatConnection,
  onOpenHadith,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('members');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<'all' | 'blocked'>('all');
  const [deviceSearch, setDeviceSearch] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [revealedImeiDeviceId, setRevealedImeiDeviceId] = useState<string | null>(
    null
  );
  const [copiedDeviceField, setCopiedDeviceField] = useState<
    'android_id' | 'imei' | 'imei2' | null
  >(null);
  const [liveDeviceImeiOverrides, setLiveDeviceImeiOverrides] = useState<
    Record<
      string,
      {
        emergency_imei?: string | null;
        emergency_imei_2?: string | null;
        emergency_imei_updated_at?: string | null;
      }
    >
  >({});
  const [liveSyncedImeiDeviceId, setLiveSyncedImeiDeviceId] = useState<
    string | null
  >(null);
  const liveSyncedImeiTimerRef = useRef<number | null>(null);
  const [busyDeviceAction, setBusyDeviceAction] = useState<string | null>(null);
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [refreshingActivity, setRefreshingActivity] = useState(false);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [sqlType, setSqlType] = useState<SqlSnippetType>('device_audit');
  const [copiedSql, setCopiedSql] = useState<SqlSnippetType | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [openMenuMemberId, setOpenMenuMemberId] = useState<string | null>(null);
  const [blockingTargetId, setBlockingTargetId] = useState<string | null>(null);
  const [blockingMode, setBlockingMode] = useState<'cooldown' | 'ban'>(
    'cooldown'
  );
  const [blockReasonDraft, setBlockReasonDraft] = useState(
    'Safety guideline violation'
  );
  const [warningTargetId, setWarningTargetId] = useState<string | null>(null);
  const [warningDraft, setWarningDraft] = useState(
    'Please follow Family Deen Chat modesty and respectful communication rules.'
  );
  const [deleteModalMember, setDeleteModalMember] =
    useState<FamilyProfile | null>(null);
  const [deleteConfirmNote, setDeleteConfirmNote] = useState('');
  const [deletingMember, setDeletingMember] = useState(false);
  const [revealedEvidence, setRevealedEvidence] = useState<
    Record<string, string | null>
  >({});
  const [loadingEvidenceId, setLoadingEvidenceId] = useState<string | null>(
    null
  );
  const [testModerationText, setTestModerationText] = useState(
    '[test-moderation] Testing Super Admin immunity & flag counter'
  );
  const [runningTest, setRunningTest] = useState(false);
  const [scanningExistingPhotos, setScanningExistingPhotos] = useState(false);
  const [scanProgressLabel, setScanProgressLabel] = useState<string | null>(
    null
  );
  const [autoClean30dChatMedia, setAutoClean30dChatMedia] = useState<boolean>(
    () => getAutoCleanOldChatMediaEnabled()
  );
  const [cleaningMedia, setCleaningMedia] = useState(false);
  const [lastCleanupSummary, setLastCleanupSummary] =
    useState<FullMediaCleanupSummary | null>(null);
  const [usageStats, setUsageStats] = useState<AdminUsageStats | null>(null);
  const [loadingUsageStats, setLoadingUsageStats] = useState(false);
  const [usageStatsError, setUsageStatsError] = useState<string | null>(null);
  const [cleanupDelta, setCleanupDelta] = useState<CleanupUsageDelta | null>(
    null
  );
  const usageStatsRef = useRef<AdminUsageStats | null>(null);
  const [safeFeedbackDrafts, setSafeFeedbackDrafts] = useState<
    Record<string, string>
  >({});
  const [markingSafeLogId, setMarkingSafeLogId] = useState<string | null>(null);
  const [purgingMediaKey, setPurgingMediaKey] = useState<string | null>(null);
  const [showActiveMediaPurge, setShowActiveMediaPurge] = useState(false);
  const [selectedActiveMediaIds, setSelectedActiveMediaIds] = useState<
    string[]
  >([]);
  const [bulkPurgeMode, setBulkPurgeMode] = useState<null | 'clean' | 'strike'>(
    null
  );
  const [bulkPurgeProgress, setBulkPurgeProgress] = useState<string | null>(
    null
  );
  const [bulkPurgeNotice, setBulkPurgeNotice] = useState<string | null>(null);
  const [locallyCleanedMediaIds, setLocallyCleanedMediaIds] = useState<
    Record<string, boolean>
  >({});
  const [adminNowMs, setAdminNowMs] = useState<number>(() => Date.now());
  const [appealsFilter, setAppealsFilter] = useState<'pending' | 'all'>('pending');
  const [appealReplyDrafts, setAppealReplyDrafts] = useState<
    Record<string, string>
  >({});
  const [busyAppealId, setBusyAppealId] = useState<string | null>(null);
  const [appealActionNotice, setAppealActionNotice] = useState<string | null>(
    null
  );
  const [localAppealResolutions, setLocalAppealResolutions] = useState<
    Record<
      string,
      { status: 'replied' | 'approved' | 'rejected'; text: string; at: string }
    >
  >(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem('fdc_admin_appeal_resolutions_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [thumbnailUrls, setThumbnailUrls] = useState<
    Record<string, string | null>
  >({});
  const [violationFeedbackDrafts, setViolationFeedbackDrafts] = useState<
    Record<string, string>
  >({});
  const [confirmingViolationLogId, setConfirmingViolationLogId] = useState<
    string | null
  >(null);
  const [confirmedViolationTick, setConfirmedViolationTick] = useState(0);
  const [inspectedThumbLogIds, setInspectedThumbLogIds] = useState<
    Record<string, boolean>
  >({});
  const [violationSavedNoticeByLogId, setViolationSavedNoticeByLogId] =
    useState<Record<string, string>>({});
  const [savingDiagnosticsSetting, setSavingDiagnosticsSetting] =
    useState(false);
  const [diagnosticsSettingNotice, setDiagnosticsSettingNotice] = useState<
    string | null
  >(null);

  // PIN-protected "Require Super Admin Approval for New Signups" state
  const [masterPinHash, setMasterPinHash] = useState<string | null>(null);
  const [dualVaultHashes, setDualVaultHashes] =
    useState<SuperAdminDualSecretHashes>({
      secret1Hash: null,
      secret2Hash: null,
    });
  const [approvalPinModalMode, setApprovalPinModalMode] = useState<
    null | 'verify_toggle' | 'setup_and_toggle' | 'change_pin'
  >(null);
  const [pendingApprovalNextValue, setPendingApprovalNextValue] = useState<
    boolean | null
  >(null);
  const [approvalPinInput, setApprovalPinInput] = useState('');
  const [approvalNewPinInput, setApprovalNewPinInput] = useState('');
  const [approvalConfirmPinInput, setApprovalConfirmPinInput] = useState('');
  const [showApprovalPin, setShowApprovalPin] = useState(false);
  const [approvalPinError, setApprovalPinError] = useState<string | null>(null);
  const [approvalSqlMissingError, setApprovalSqlMissingError] = useState(false);
  const [savingApprovalSetting, setSavingApprovalSetting] = useState(false);
  const [approvalSettingNotice, setApprovalSettingNotice] = useState<
    string | null
  >(null);
  const [approvalSuccessNotice, setApprovalSuccessNotice] = useState<
    string | null
  >(null);
  const [broadcastSelectedIds, setBroadcastSelectedIds] = useState<string[]>(
    []
  );
  const [broadcastCustomizedSelection, setBroadcastCustomizedSelection] =
    useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [lastBroadcastSummary, setLastBroadcastSummary] = useState<
    string | null
  >(null);
  const [broadcastPendingMedia, setBroadcastPendingMedia] = useState<{
    kind: 'voice' | 'photo' | 'video';
    blob: Blob;
    mimeType?: string;
    durationSeconds?: number;
    previewUrl: string;
    sizeBytes: number;
    detailLabel: string;
  } | null>(null);
  const [broadcastMediaError, setBroadcastMediaError] = useState<string | null>(
    null
  );
  const [broadcastShowVideoMenu, setBroadcastShowVideoMenu] = useState(false);
  const [broadcastProcessingMedia, setBroadcastProcessingMedia] = useState<
    string | null
  >(null);
  const [broadcastVideoTrimPct, setBroadcastVideoTrimPct] = useState(0);
  const [broadcastVoiceRecording, setBroadcastVoiceRecording] = useState(false);
  const [broadcastVoiceSeconds, setBroadcastVoiceSeconds] = useState(0);
  const [broadcastVideoRecording, setBroadcastVideoRecording] = useState(false);
  const [broadcastVideoSeconds, setBroadcastVideoSeconds] = useState(0);

  const broadcastPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const broadcastVideoInputRef = useRef<HTMLInputElement | null>(null);
  const broadcastVoiceRecorderRef = useRef<MediaRecorder | null>(null);
  const broadcastVoiceStreamRef = useRef<MediaStream | null>(null);
  const broadcastVoiceChunksRef = useRef<Blob[]>([]);
  const broadcastVoiceTimerRef = useRef<number | null>(null);
  const broadcastVoiceActionRef = useRef<'save' | 'cancel' | null>(null);
  const broadcastVoiceSecondsRef = useRef<number>(0);

  const broadcastVideoRecorderRef = useRef<MediaRecorder | null>(null);
  const broadcastVideoStreamRef = useRef<MediaStream | null>(null);
  const broadcastVideoChunksRef = useRef<Blob[]>([]);
  const broadcastVideoTimerRef = useRef<number | null>(null);
  const broadcastVideoActionRef = useRef<'save' | 'cancel' | null>(null);
  const broadcastVideoSecondsRef = useRef<number>(0);
  const broadcastLiveVideoRef = useRef<HTMLVideoElement | null>(null);
  const broadcastPendingMediaRef = useRef<{
    previewUrl: string;
  } | null>(null);
  broadcastPendingMediaRef.current = broadcastPendingMedia;
  const [acknowledgingSosId, setAcknowledgingSosId] = useState<string | null>(
    null
  );

  // Super Admin Monthly Encrypted PDF Archive Vault State
  const [archivePasswordStatus, setArchivePasswordStatus] =
    useState<ArchiveMasterPasswordStatus | null>(null);
  const [archiveLoadingStatus, setArchiveLoadingStatus] = useState(false);
  const [archiveUnlockedPassword, setArchiveUnlockedPassword] = useState<
    string | null
  >(null);
  const [archiveUnlockInput, setArchiveUnlockInput] = useState('');
  const [archiveShowPassword, setArchiveShowPassword] = useState(false);
  const [archiveSetupDraft, setArchiveSetupDraft] = useState('');
  const [archiveSetupConfirm, setArchiveSetupConfirm] = useState('');
  const [archiveRotatingPassword, setArchiveRotatingPassword] = useState(false);
  const [archivePasswordBusy, setArchivePasswordBusy] = useState(false);
  const [archivePasswordError, setArchivePasswordError] = useState<string | null>(
    null
  );
  const [archivePasswordSuccess, setArchivePasswordSuccess] = useState<
    string | null
  >(null);
  const [archivePeriodMode, setArchivePeriodMode] = useState<
    'rolling_30d' | 'month'
  >('rolling_30d');
  const [archiveMonthKey, setArchiveMonthKey] = useState<string>(() =>
    getDefaultArchiveMonthKey()
  );
  const [archiveStageInBucket, setArchiveStageInBucket] = useState(true);
  const [archiveGenerating, setArchiveGenerating] = useState(false);
  const [archiveProgress, setArchiveProgress] =
    useState<ArchiveGenerationProgress | null>(null);
  const [lastGeneratedArchive, setLastGeneratedArchive] =
    useState<GeneratedMonthlyArchiveResult | null>(null);
  const [lastSavedNativePdf, setLastSavedNativePdf] = useState<{
    cacheFileName: string;
    displayName: string;
  } | null>(null);
  const [savingLocalPdf, setSavingLocalPdf] = useState(false);
  const [stagedArchives, setStagedArchives] = useState<StagedArchiveItem[]>([]);
  const [stagedTotalBytes, setStagedTotalBytes] = useState(0);
  const [stagedBucketMissing, setStagedBucketMissing] = useState(false);
  const [loadingStagedArchives, setLoadingStagedArchives] = useState(false);
  const [busyStagedPath, setBusyStagedPath] = useState<string | null>(null);
  const [confirmPurgePath, setConfirmPurgePath] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const [archivePasswordSavedLocally, setArchivePasswordSavedLocally] =
    useState(false);
  const [autoClean30dNotice, setAutoClean30dNotice] = useState<string | null>(
    null
  );
  const [cleanupConfirmDays, setCleanupConfirmDays] = useState<
    7 | 15 | 30 | null
  >(null);
  const [cleanupPreviewLoading, setCleanupPreviewLoading] = useState(false);
  const [cleanupPreview, setCleanupPreview] =
    useState<OldChatMediaPreview | null>(null);
  const [cleanupDialogBusyMode, setCleanupDialogBusyMode] = useState<
    'backup_delete' | 'delete_only' | null
  >(null);
  const [cleanupDialogProgress, setCleanupDialogProgress] =
    useState<BackupAndCleanProgress | null>(null);
  const [cleanupDialogError, setCleanupDialogError] = useState<string | null>(
    null
  );
  const [cleanupInlinePassword, setCleanupInlinePassword] = useState('');
  const [cleanupInlinePasswordConfirm, setCleanupInlinePasswordConfirm] =
    useState('');
  const [cleanupInlineShowPassword, setCleanupInlineShowPassword] =
    useState(false);
  const cleanupPreviewReqRef = useRef(0);
  const manualVaultLockedRef = useRef(false);

  const wasOpenedRef = useRef(false);
  const thumbnailFetchedIdsRef = useRef<Set<string>>(new Set());
  const isSuperAdminMode = isSuperAdminMenuAuthorized(currentUser);
  const isHelperAdminMode =
    !isSuperAdminMode && isHelperAdminMenuAuthorized(currentUser, helperAdminIds);
  const authorized = isSuperAdminMode || isHelperAdminMode;

  const activeSosAlertsCount = useMemo(
    () => sosAlerts.filter((a) => a.status === 'active').length,
    [sosAlerts]
  );

  // Load Super Admin Security PIN hash and Dual-Vault secret hashes when dashboard opens
  useEffect(() => {
    if (!isOpen || !isSuperAdminMode || !currentUser?.id) return;
    let cancelled = false;
    void Promise.all([
      fetchSuperAdminMasterPinHash(currentUser.id),
      fetchSuperAdminDualSecretHashes(currentUser.id),
    ]).then(([pinRes, dualRes]) => {
      if (cancelled) return;
      setMasterPinHash(pinRes.pinHash);
      setDualVaultHashes(dualRes.hashes);
      if (pinRes.tableMissing || dualRes.tableMissing) {
        setApprovalSqlMissingError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isSuperAdminMode, currentUser?.id]);

  const hasDualVaultPin = Boolean(
    dualVaultHashes.secret1Hash || dualVaultHashes.secret2Hash
  );
  const hasAnyConfiguredApprovalPin = Boolean(masterPinHash) || hasDualVaultPin;

  const verifyApprovalPinCandidate = useCallback(
    async (candidate: string): Promise<boolean> => {
      const checks = await Promise.all([
        masterPinHash
          ? verifySuperAdminPinHash(candidate, masterPinHash)
          : Promise.resolve(false),
        dualVaultHashes.secret1Hash
          ? verifyVaultSecretHash(candidate, dualVaultHashes.secret1Hash)
          : Promise.resolve(false),
        dualVaultHashes.secret2Hash
          ? verifyVaultSecretHash(candidate, dualVaultHashes.secret2Hash)
          : Promise.resolve(false),
      ]);
      return checks.some(Boolean);
    },
    [
      masterPinHash,
      dualVaultHashes.secret1Hash,
      dualVaultHashes.secret2Hash,
    ]
  );

  const closeInlineApprovalPinBox = useCallback(() => {
    if (savingApprovalSetting) return;
    setApprovalPinModalMode(null);
    setPendingApprovalNextValue(null);
    setApprovalPinInput('');
    setApprovalNewPinInput('');
    setApprovalConfirmPinInput('');
    setApprovalPinError(null);
    setApprovalSqlMissingError(false);
  }, [savingApprovalSetting]);

  const handleConfirmApprovalPinAction = useCallback(async () => {
    if (!approvalPinModalMode || savingApprovalSetting) return;
    setApprovalPinError(null);
    setApprovalSqlMissingError(false);
    setApprovalSettingNotice(null);
    setApprovalSuccessNotice(null);

    if (approvalPinModalMode === 'verify_toggle') {
      if (!approvalPinInput.trim()) {
        setApprovalPinError(
          hasDualVaultPin && !masterPinHash
            ? 'Please enter your Dual-Vault PIN (Secret 1 or 2).'
            : 'Please enter your Super Admin Security PIN or Dual-Vault PIN.'
        );
        return;
      }
      setSavingApprovalSetting(true);
      try {
        const matches = await verifyApprovalPinCandidate(approvalPinInput);
        if (!matches) {
          void logSecurityIntrusionEvent({
            eventType: 'unauthorized_admin_access',
            severity: 'high',
            attemptedEmail: currentUser?.email,
            actorUserId: currentUser?.id,
            details:
              'Incorrect Super Admin Security PIN / Dual-Vault PIN entered while trying to toggle Require Super Admin Approval for New Signups.',
          });
          setApprovalPinError(
            'Incorrect Security PIN or Dual-Vault PIN. Attempt logged.'
          );
          return;
        }

        if (
          onToggleRequireAdminApproval &&
          pendingApprovalNextValue !== null
        ) {
          const targetNextVal = pendingApprovalNextValue;
          const res = await onToggleRequireAdminApproval(targetNextVal);
          if (res.tableMissing) {
            setApprovalSqlMissingError(true);
            setSqlType('app_settings');
            setApprovalPinError(
              'app_settings SQL has not been run yet in Supabase SQL Editor. Tap "Copy App Settings SQL" below, run it in Supabase, then tap Confirm again.'
            );
            return;
          }
          if (!res.ok) {
            setApprovalPinError(
              res.error ||
                'Could not save setting to Supabase app_settings. Please check your connection or run App Settings SQL.'
            );
            return;
          }
          setApprovalSuccessNotice(
            targetNextVal
              ? 'Saved! Require Super Admin Approval is now ON — new signups wait for your approval.'
              : 'Saved! Require Super Admin Approval is now OFF — confirmed signups auto-verify.'
          );
        }

        setApprovalPinModalMode(null);
        setPendingApprovalNextValue(null);
        setApprovalPinInput('');
      } finally {
        setSavingApprovalSetting(false);
      }
      return;
    }

    if (approvalPinModalMode === 'change_pin') {
      if (!approvalPinInput.trim()) {
        setApprovalPinError('Enter your current Security PIN or Dual-Vault PIN.');
        return;
      }
      setSavingApprovalSetting(true);
      try {
        const currentMatches = await verifyApprovalPinCandidate(approvalPinInput);
        if (!currentMatches) {
          setApprovalPinError(
            'Current Security PIN / Dual-Vault PIN is incorrect.'
          );
          return;
        }
        if (!isValidSuperAdminPin(approvalNewPinInput)) {
          setApprovalPinError(
            `New Security PIN must be at least ${SUPER_ADMIN_PIN_MIN_LENGTH} digits or characters.`
          );
          return;
        }
        if (approvalNewPinInput.trim() !== approvalConfirmPinInput.trim()) {
          setApprovalPinError('New Security PINs do not match.');
          return;
        }

        const nextHash = await hashSuperAdminPinWithSalt(approvalNewPinInput);
        const savePinRes = await saveSuperAdminMasterPinHash(
          nextHash,
          currentUser?.id
        );
        if (savePinRes.tableMissing) {
          setApprovalSqlMissingError(true);
          setSqlType('app_settings');
          setApprovalPinError(
            'app_settings SQL (with text_value column) has not been run yet in Supabase SQL Editor. Tap "Copy App Settings SQL" below and run it first.'
          );
          return;
        }
        if (!savePinRes.ok) {
          setApprovalPinError(
            savePinRes.error || 'Could not save Security PIN to Supabase.'
          );
          return;
        }

        setMasterPinHash(nextHash);
        setApprovalPinModalMode(null);
        setPendingApprovalNextValue(null);
        setApprovalPinInput('');
        setApprovalNewPinInput('');
        setApprovalConfirmPinInput('');
        setApprovalSuccessNotice(
          'Super Admin Security PIN updated and saved to Supabase!'
        );
      } catch (err) {
        setApprovalPinError(
          err instanceof Error
            ? err.message
            : 'Could not save Super Admin Security PIN.'
        );
      } finally {
        setSavingApprovalSetting(false);
      }
      return;
    }

    // setup_and_toggle
    if (!isValidSuperAdminPin(approvalNewPinInput)) {
      setApprovalPinError(
        `Security PIN must be at least ${SUPER_ADMIN_PIN_MIN_LENGTH} digits or characters.`
      );
      return;
    }
    if (approvalNewPinInput.trim() !== approvalConfirmPinInput.trim()) {
      setApprovalPinError('Security PINs do not match.');
      return;
    }

    setSavingApprovalSetting(true);
    try {
      const nextHash = await hashSuperAdminPinWithSalt(approvalNewPinInput);
      const savePinRes = await saveSuperAdminMasterPinHash(
        nextHash,
        currentUser?.id
      );
      if (savePinRes.tableMissing) {
        setApprovalSqlMissingError(true);
        setSqlType('app_settings');
        setApprovalPinError(
          'app_settings SQL has not been run yet in Supabase SQL Editor. Tap "Copy App Settings SQL" below, run it in Supabase, then tap Save PIN again.'
        );
        return;
      }
      if (!savePinRes.ok) {
        setApprovalPinError(
          savePinRes.error || 'Could not save Security PIN to Supabase.'
        );
        return;
      }

      setMasterPinHash(nextHash);

      if (
        onToggleRequireAdminApproval &&
        pendingApprovalNextValue !== null
      ) {
        const targetNextVal = pendingApprovalNextValue;
        const res = await onToggleRequireAdminApproval(targetNextVal);
        if (res.tableMissing) {
          setApprovalSqlMissingError(true);
          setSqlType('app_settings');
          setApprovalPinError(
            'Security PIN saved, but app_settings SQL needs to be updated before toggling. Copy & run App Settings SQL below.'
          );
          return;
        }
        if (!res.ok) {
          setApprovalPinError(
            res.error || 'PIN saved, but signup approval setting failed to update.'
          );
          return;
        }
        setApprovalSuccessNotice(
          targetNextVal
            ? 'Security PIN saved & Require Super Admin Approval turned ON!'
            : 'Security PIN saved & Require Super Admin Approval turned OFF!'
        );
      } else {
        setApprovalSuccessNotice('Super Admin Security PIN saved!');
      }

      setApprovalPinModalMode(null);
      setPendingApprovalNextValue(null);
      setApprovalPinInput('');
      setApprovalNewPinInput('');
      setApprovalConfirmPinInput('');
    } catch (err) {
      setApprovalPinError(
        err instanceof Error
          ? err.message
          : 'Could not save Super Admin Security PIN.'
      );
    } finally {
      setSavingApprovalSetting(false);
    }
  }, [
    approvalPinModalMode,
    savingApprovalSetting,
    approvalPinInput,
    approvalNewPinInput,
    approvalConfirmPinInput,
    hasDualVaultPin,
    masterPinHash,
    verifyApprovalPinCandidate,
    currentUser?.email,
    currentUser?.id,
    onToggleRequireAdminApproval,
    pendingApprovalNextValue,
  ]);

  // Enforce strict tab isolation for non-Super Admins (no Broadcast, Activity, SOS, Devices, Heatmap, Signal, Logs, or Database & SQL)
  useEffect(() => {
    if (
      !isSuperAdminMode &&
      (activeTab === 'broadcast' ||
        activeTab === 'activity' ||
        activeTab === 'sos' ||
        activeTab === 'devices' ||
        activeTab === 'heatmap' ||
        activeTab === 'signal' ||
        activeTab === 'logs' ||
        activeTab === 'database')
    ) {
      setActiveTab('members');
    }
  }, [isSuperAdminMode, activeTab]);

  // Load Archive Vault status & staged PDFs when Super Admin opens Database & SQL tab
  const refreshArchiveVaultState = useCallback(async (uid: string) => {
    setArchiveLoadingStatus(true);
    setLoadingStagedArchives(true);
    try {
      const [pwdStatus, stagedRes] = await Promise.all([
        getArchiveMasterPasswordStatus(uid),
        listStagedMonthlyArchives(uid),
      ]);
      setArchivePasswordStatus(pwdStatus);
      setStagedArchives(stagedRes.items);
      setStagedTotalBytes(stagedRes.totalBytes);
      setStagedBucketMissing(stagedRes.bucketMissing);

      if (pwdStatus.configured && pwdStatus.hash) {
        const savedPwd = await loadSavedArchiveMasterPassword(uid);
        if (savedPwd) {
          const valid = await verifyArchiveMasterPassword(
            savedPwd,
            pwdStatus.hash
          );
          if (valid) {
            setArchivePasswordSavedLocally(true);
            if (!manualVaultLockedRef.current) {
              setArchiveUnlockedPassword((prev) => prev || savedPwd);
            }
          } else {
            clearSavedArchiveMasterPassword(uid);
            setArchivePasswordSavedLocally(false);
          }
        } else {
          setArchivePasswordSavedLocally(false);
        }
      } else {
        setArchivePasswordSavedLocally(hasSavedArchiveMasterPassword(uid));
      }
    } finally {
      setArchiveLoadingStatus(false);
      setLoadingStagedArchives(false);
    }
  }, []);

  const refreshUsageStats = useCallback(async (): Promise<AdminUsageStats | null> => {
    if (!isSuperAdminMode) return null;
    setLoadingUsageStats(true);
    setUsageStatsError(null);
    try {
      const nextStats = await fetchAdminUsageStats();
      usageStatsRef.current = nextStats;
      setUsageStats(nextStats);
      return nextStats;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load storage meter.';
      setUsageStatsError(message);
      return null;
    } finally {
      setLoadingUsageStats(false);
    }
  }, [isSuperAdminMode]);

  const executeMediaCleanupWithStats = useCallback(
    async (
      includeChatMedia: boolean,
      silent: boolean,
      chatMediaDays = 30
    ) => {
      setCleaningMedia(true);
      try {
        const beforeStats =
          usageStatsRef.current ||
          (await fetchAdminUsageStats().catch(() => null));
        const summary = await onRunMediaCleanup({
          includeChatMedia,
          chatMediaDays,
          silent,
        });
        setLastCleanupSummary(summary);
        const afterStats = await fetchAdminUsageStats().catch(() => null);
        if (afterStats) {
          usageStatsRef.current = afterStats;
          setUsageStats(afterStats);
          setUsageStatsError(null);
        }
        const measuredStorageFreed =
          beforeStats && afterStats
            ? Math.max(
                0,
                beforeStats.storageUsedBytes - afterStats.storageUsedBytes
              )
            : 0;
        const storageFreedBytes = Math.max(
          measuredStorageFreed,
          summary.estimatedBytesFreed || 0
        );
        const dbFreedBytes =
          beforeStats &&
          afterStats &&
          beforeStats.dbUsedBytes !== null &&
          afterStats.dbUsedBytes !== null
            ? Math.max(0, beforeStats.dbUsedBytes - afterStats.dbUsedBytes)
            : 0;
        if (!silent || storageFreedBytes > 0 || dbFreedBytes > 0) {
          setCleanupDelta({
            storageFreedBytes,
            dbFreedBytes,
            ranAt: summary.ranAt,
          });
        }
        return summary;
      } finally {
        setCleaningMedia(false);
      }
    },
    [onRunMediaCleanup]
  );

  const openAgeCleanupDialog = useCallback(
    async (days: 7 | 15 | 30) => {
      if (!currentUser?.id) return;
      const reqId = cleanupPreviewReqRef.current + 1;
      cleanupPreviewReqRef.current = reqId;
      setCleanupConfirmDays(days);
      setCleanupPreview(null);
      setCleanupPreviewLoading(true);
      setCleanupDialogBusyMode(null);
      setCleanupDialogProgress(null);
      setCleanupDialogError(null);
      setCleanupInlinePassword('');
      setCleanupInlinePasswordConfirm('');
      setCleanupInlineShowPassword(false);

      const previewPromise = previewOldChatMedia(days);
      if (!archivePasswordStatus || !archiveUnlockedPassword) {
        void refreshArchiveVaultState(currentUser.id).catch(() => undefined);
      }

      try {
        const res = await previewPromise;
        if (cleanupPreviewReqRef.current !== reqId) return;
        setCleanupPreview(res);
        if (res.error) {
          setCleanupDialogError(res.error);
        }
      } finally {
        if (cleanupPreviewReqRef.current === reqId) {
          setCleanupPreviewLoading(false);
        }
      }
    },
    [
      currentUser?.id,
      archivePasswordStatus,
      archiveUnlockedPassword,
      refreshArchiveVaultState,
    ]
  );

  useEffect(() => {
    if (!isOpen || !isSuperAdminMode || !currentUser?.id) {
      manualVaultLockedRef.current = false;
      setArchiveUnlockedPassword(null);
      setArchiveUnlockInput('');
      setArchiveSetupDraft('');
      setArchiveSetupConfirm('');
      setArchiveRotatingPassword(false);
      setConfirmPurgePath(null);
      setCleanupConfirmDays(null);
      setCleanupPreview(null);
      setCleanupDialogBusyMode(null);
      setCleanupDialogProgress(null);
      setCleanupDialogError(null);
      setCleanupInlinePassword('');
      setCleanupInlinePasswordConfirm('');
      return;
    }
    if (activeTab === 'database') {
      void refreshArchiveVaultState(currentUser.id);
      void refreshUsageStats();
    }
  }, [
    isOpen,
    isSuperAdminMode,
    activeTab,
    currentUser?.id,
    refreshArchiveVaultState,
    refreshUsageStats,
  ]);

  // Close 3-dot dropdown on outside click or Escape key
  useEffect(() => {
    if (!openMenuMemberId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-member-action-menu]')) return;
      setOpenMenuMemberId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuMemberId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuMemberId]);

  useEffect(() => {
    setRevealedImeiDeviceId(null);
    setCopiedDeviceField(null);
  }, [selectedDeviceId, isOpen]);

  // Helper to flash a brief "Live updated" badge when a member saves IMEI 1 / IMEI 2
  const markDeviceImeiLiveSynced = useCallback((rowId: string) => {
    setLiveSyncedImeiDeviceId(rowId);
    if (liveSyncedImeiTimerRef.current !== null) {
      window.clearTimeout(liveSyncedImeiTimerRef.current);
    }
    liveSyncedImeiTimerRef.current = window.setTimeout(() => {
      setLiveSyncedImeiDeviceId((curr) => (curr === rowId ? null : curr));
      liveSyncedImeiTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (liveSyncedImeiTimerRef.current !== null) {
        window.clearTimeout(liveSyncedImeiTimerRef.current);
      }
    };
  }, []);

  // Fetch single latest device IMEI columns whenever Super Admin opens a Device Details drawer
  const fetchFreshDeviceImeiRow = useCallback(
    async (rowId: string, showFlash = false) => {
      if (!rowId) return;
      try {
        const { data, error } = await supabase
          .from('user_devices')
          .select(
            'id, emergency_imei, emergency_imei_2, emergency_imei_updated_at'
          )
          .eq('id', rowId)
          .maybeSingle();
        if (error || !data) return;
        const fresh = data as {
          id: string;
          emergency_imei?: string | null;
          emergency_imei_2?: string | null;
          emergency_imei_updated_at?: string | null;
        };
        setLiveDeviceImeiOverrides((prev) => ({
          ...prev,
          [fresh.id]: {
            emergency_imei: fresh.emergency_imei ?? null,
            emergency_imei_2: fresh.emergency_imei_2 ?? null,
            emergency_imei_updated_at: fresh.emergency_imei_updated_at ?? null,
          },
        }));
        if (showFlash) {
          markDeviceImeiLiveSynced(fresh.id);
        }
      } catch {
        // Fallback silently if emergency_imei_2 column hasn't been migrated yet
      }
    },
    [markDeviceImeiLiveSynced]
  );

  useEffect(() => {
    if (!isOpen || !isSuperAdminMode || !selectedDeviceId) return;
    void fetchFreshDeviceImeiRow(selectedDeviceId, false);
  }, [fetchFreshDeviceImeiRow, isOpen, isSuperAdminMode, selectedDeviceId]);

  // Clear stale local overrides once parent userDevices prop catches up
  const userDevicesRef = useRef<UserDeviceRecord[]>(userDevices);
  userDevicesRef.current = userDevices;
  const selectedDeviceIdRef = useRef<string | null>(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;

  // Instant IMEI sync: Supabase Realtime postgres_changes + broadcast ping + same-tab event
  useEffect(() => {
    if (!isOpen || !isSuperAdminMode) return;

    const handleLocalEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<DeviceImeiVaultUpdateDetail>).detail;
      if (!detail?.userId) return;
      const matched = userDevicesRef.current.find(
        (d) =>
          (detail.deviceId &&
            (d.id === detail.deviceId || d.device_id === detail.deviceId)) ||
          (d.user_id === detail.userId && d.id === selectedDeviceIdRef.current)
      );
      if (matched) {
        setLiveDeviceImeiOverrides((prev) => ({
          ...prev,
          [matched.id]: {
            emergency_imei: detail.emergencyImei ?? null,
            emergency_imei_2: detail.emergencyImei2 ?? null,
            emergency_imei_updated_at: detail.updatedAt ?? null,
          },
        }));
        markDeviceImeiLiveSynced(matched.id);
      }
      if (onRefreshDevices) {
        void onRefreshDevices();
      }
    };

    window.addEventListener(IMEI_VAULT_UPDATED_EVENT, handleLocalEvent);

    const dbChannel = supabase
      .channel(`admin-device-imei-db-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_devices' },
        (payload) => {
          const row = payload.new as
            | {
                id?: string;
                emergency_imei?: string | null;
                emergency_imei_2?: string | null;
                emergency_imei_updated_at?: string | null;
              }
            | undefined;
          if (row?.id) {
            const existing = userDevicesRef.current.find(
              (d) => d.id === row.id
            );
            const imeiChanged =
              !existing ||
              (existing.emergency_imei ?? null) !==
                (row.emergency_imei ?? null) ||
              (existing.emergency_imei_2 ?? null) !==
                (row.emergency_imei_2 ?? null);
            setLiveDeviceImeiOverrides((prev) => ({
              ...prev,
              [row.id!]: {
                emergency_imei: row.emergency_imei ?? null,
                emergency_imei_2: row.emergency_imei_2 ?? null,
                emergency_imei_updated_at:
                  row.emergency_imei_updated_at ?? null,
              },
            }));
            if (imeiChanged) {
              markDeviceImeiLiveSynced(row.id);
            }
          }
          if (onRefreshDevices) {
            void onRefreshDevices();
          }
        }
      )
      .subscribe();

    const broadcastChannel = supabase
      .channel(IMEI_VAULT_BROADCAST_CHANNEL)
      .on('broadcast', { event: 'imei_updated' }, (msg) => {
        const payload = msg.payload as
          | { userId?: string; deviceId?: string | null }
          | undefined;
        const openId = selectedDeviceIdRef.current;
        if (openId) {
          const openRow = userDevicesRef.current.find((d) => d.id === openId);
          if (
            !payload?.userId ||
            !openRow ||
            openRow.user_id === payload.userId ||
            openId === payload.deviceId
          ) {
            void fetchFreshDeviceImeiRow(openId, true);
          }
        } else if (payload?.deviceId) {
          void fetchFreshDeviceImeiRow(payload.deviceId, true);
        }
        if (onRefreshDevices) {
          void onRefreshDevices();
        }
      })
      .subscribe();

    return () => {
      window.removeEventListener(IMEI_VAULT_UPDATED_EVENT, handleLocalEvent);
      void supabase.removeChannel(dbChannel);
      void supabase.removeChannel(broadcastChannel);
    };
  }, [
    fetchFreshDeviceImeiRow,
    isOpen,
    isSuperAdminMode,
    markDeviceImeiLiveSynced,
    onRefreshDevices,
  ]);

  const adminTabHistoryRef = useRef<AdminTab[]>([]);
  const prevAdminTabRef = useRef<AdminTab>(activeTab);
  const poppingAdminTabRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      adminTabHistoryRef.current = [];
      prevAdminTabRef.current = activeTab;
      poppingAdminTabRef.current = false;
      return;
    }
    if (prevAdminTabRef.current !== activeTab) {
      if (poppingAdminTabRef.current) {
        poppingAdminTabRef.current = false;
      } else {
        adminTabHistoryRef.current = pushUniqueNavStep(
          adminTabHistoryRef.current,
          prevAdminTabRef.current
        );
      }
      prevAdminTabRef.current = activeTab;
    }
  }, [activeTab, isOpen]);

  const handleStepBackAdminTab = useCallback(() => {
    const { popped, next } = popNavStep(adminTabHistoryRef.current);
    adminTabHistoryRef.current = next;
    if (popped && popped !== activeTab) {
      poppingAdminTabRef.current = true;
      setActiveTab(popped);
      return;
    }
    if (activeTab !== 'members') {
      poppingAdminTabRef.current = true;
      setActiveTab('members');
    }
  }, [activeTab]);

  useBackHandler(
    isOpen &&
      isSuperAdminMode &&
      approvalPinModalMode !== null &&
      !savingApprovalSetting,
    () => setApprovalPinModalMode(null),
    36
  );
  useBackHandler(
    isOpen && isSuperAdminMode && Boolean(selectedDeviceId) && !busyDeviceAction,
    () => setSelectedDeviceId(null),
    35
  );
  useBackHandler(
    isOpen && isSuperAdminMode && Boolean(deleteModalMember) && !deletingMember,
    () => setDeleteModalMember(null),
    30
  );
  useBackHandler(
    isOpen && Boolean(blockingTargetId),
    () => setBlockingTargetId(null),
    20
  );
  useBackHandler(
    isOpen && Boolean(warningTargetId),
    () => setWarningTargetId(null),
    20
  );
  useBackHandler(
    isOpen && Boolean(openMenuMemberId),
    () => setOpenMenuMemberId(null),
    12
  );
  useBackHandler(
    isOpen &&
      (adminTabHistoryRef.current.length > 0 || activeTab !== 'members'),
    handleStepBackAdminTab,
    10
  );

  const stopBroadcastVoiceResources = useCallback(() => {
    if (broadcastVoiceTimerRef.current !== null) {
      window.clearInterval(broadcastVoiceTimerRef.current);
      broadcastVoiceTimerRef.current = null;
    }
    if (broadcastVoiceStreamRef.current) {
      broadcastVoiceStreamRef.current.getTracks().forEach((t) => t.stop());
      broadcastVoiceStreamRef.current = null;
    }
  }, []);

  const stopBroadcastVideoResources = useCallback(() => {
    if (broadcastVideoTimerRef.current !== null) {
      window.clearInterval(broadcastVideoTimerRef.current);
      broadcastVideoTimerRef.current = null;
    }
    if (broadcastVideoStreamRef.current) {
      broadcastVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      broadcastVideoStreamRef.current = null;
    }
    if (broadcastLiveVideoRef.current) {
      broadcastLiveVideoRef.current.srcObject = null;
    }
  }, []);

  const stopAllBroadcastCaptures = useCallback(() => {
    if (
      broadcastVoiceRecorderRef.current &&
      broadcastVoiceRecorderRef.current.state === 'recording'
    ) {
      broadcastVoiceActionRef.current = 'cancel';
      try {
        broadcastVoiceRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopBroadcastVoiceResources();
    setBroadcastVoiceRecording(false);
    setBroadcastVoiceSeconds(0);

    if (
      broadcastVideoRecorderRef.current &&
      broadcastVideoRecorderRef.current.state === 'recording'
    ) {
      broadcastVideoActionRef.current = 'cancel';
      try {
        broadcastVideoRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopBroadcastVideoResources();
    setBroadcastVideoRecording(false);
    setBroadcastVideoSeconds(0);
    setBroadcastShowVideoMenu(false);
  }, [stopBroadcastVideoResources, stopBroadcastVoiceResources]);

  const clearBroadcastPendingMedia = useCallback(() => {
    setBroadcastPendingMedia((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (broadcastVideoRecording && broadcastLiveVideoRef.current && broadcastVideoStreamRef.current) {
      broadcastLiveVideoRef.current.srcObject = broadcastVideoStreamRef.current;
      void broadcastLiveVideoRef.current.play().catch(() => undefined);
    }
  }, [broadcastVideoRecording]);

  useEffect(() => {
    if (activeTab !== 'broadcast') {
      stopAllBroadcastCaptures();
    }
  }, [activeTab, stopAllBroadcastCaptures]);

  useEffect(() => {
    return () => {
      stopAllBroadcastCaptures();
      if (broadcastPendingMediaRef.current?.previewUrl) {
        URL.revokeObjectURL(broadcastPendingMediaRef.current.previewUrl);
      }
    };
  }, [stopAllBroadcastCaptures]);

  const formatTimerMmSs = (totalSecs: number): string => {
    const safe = Math.max(0, Math.floor(totalSecs));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleStopBroadcastVoice = useCallback(
    (save: boolean) => {
      broadcastVoiceActionRef.current = save ? 'save' : 'cancel';
      if (
        broadcastVoiceRecorderRef.current &&
        broadcastVoiceRecorderRef.current.state === 'recording'
      ) {
        try {
          broadcastVoiceRecorderRef.current.stop();
          return;
        } catch {
          // fall through to resource cleanup
        }
      }
      stopBroadcastVoiceResources();
      setBroadcastVoiceRecording(false);
      setBroadcastVoiceSeconds(0);
    },
    [stopBroadcastVoiceResources]
  );

  const handleStartBroadcastVoice = async () => {
    if (
      sendingBroadcast ||
      broadcastProcessingMedia ||
      broadcastVoiceRecording ||
      broadcastVideoRecording
    ) {
      return;
    }
    setBroadcastMediaError(null);
    setBroadcastShowVideoMenu(false);
    setLastBroadcastSummary(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setBroadcastMediaError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      broadcastVoiceStreamRef.current = stream;
      broadcastVoiceChunksRef.current = [];
      broadcastVoiceActionRef.current = null;
      broadcastVoiceSecondsRef.current = 0;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const supportedMime = mimeCandidates.find((m) =>
        MediaRecorder.isTypeSupported(m)
      );

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          audioBitsPerSecond: 36_000,
          ...(supportedMime ? { mimeType: supportedMime } : {}),
        });
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      }

      broadcastVoiceRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          broadcastVoiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const action = broadcastVoiceActionRef.current;
        const duration = Math.max(1, broadcastVoiceSecondsRef.current);
        const chunks = [...broadcastVoiceChunksRef.current];
        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        stopBroadcastVoiceResources();
        setBroadcastVoiceRecording(false);
        setBroadcastVoiceSeconds(0);

        if (action !== 'save' || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size <= 0) {
          setBroadcastMediaError('Voice recording was empty. Please try again.');
          return;
        }
        clearBroadcastPendingMedia();
        const previewUrl = URL.createObjectURL(blob);
        setBroadcastPendingMedia({
          kind: 'voice',
          blob,
          mimeType,
          durationSeconds: duration,
          previewUrl,
          sizeBytes: blob.size,
          detailLabel: `Voice Note · ${formatTimerMmSs(duration)} · ${formatBytesCompactLabel(blob.size)}`,
        });
      };

      recorder.start(250);
      setBroadcastVoiceRecording(true);
      setBroadcastVoiceSeconds(0);
      broadcastVoiceTimerRef.current = window.setInterval(() => {
        broadcastVoiceSecondsRef.current += 1;
        setBroadcastVoiceSeconds(broadcastVoiceSecondsRef.current);
        if (broadcastVoiceSecondsRef.current >= 60) {
          handleStopBroadcastVoice(true);
        }
      }, 1000);
    } catch {
      stopBroadcastVoiceResources();
      setBroadcastVoiceRecording(false);
      setBroadcastMediaError('Could not access microphone. Please allow mic permission.');
    }
  };

  const handleBroadcastPhotoChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBroadcastMediaError(null);
    setBroadcastShowVideoMenu(false);
    setLastBroadcastSummary(null);

    if (!(file.type || '').toLowerCase().startsWith('image/')) {
      setBroadcastMediaError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }

    setBroadcastProcessingMedia('Compressing photo (max 1080px)...');
    try {
      const compressed = await compressImageForUpload(file, {
        maxDimension: 1080,
        targetMaxBytes: 165 * 1024,
        minQuality: 0.5,
      });
      clearBroadcastPendingMedia();
      const previewUrl = URL.createObjectURL(compressed.blob);
      setBroadcastPendingMedia({
        kind: 'photo',
        blob: compressed.blob,
        mimeType: compressed.mimeType,
        previewUrl,
        sizeBytes: compressed.compressedBytes,
        detailLabel: `Photo · ${compressed.width}×${compressed.height} · ${formatBytesCompactLabel(compressed.compressedBytes)}`,
      });
    } catch (err) {
      setBroadcastMediaError(
        err instanceof Error ? err.message : 'Failed to compress selected photo.'
      );
    } finally {
      setBroadcastProcessingMedia(null);
    }
  };

  const handleBroadcastVideoChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBroadcastMediaError(null);
    setBroadcastShowVideoMenu(false);
    setLastBroadcastSummary(null);
    setBroadcastVideoTrimPct(0);
    setBroadcastProcessingMedia('Trimming & compressing video to 10s max...');

    try {
      const result = await trimAndCompressVideoTo10s(file, (pct) => {
        setBroadcastVideoTrimPct(pct);
      });
      clearBroadcastPendingMedia();
      const previewUrl = URL.createObjectURL(result.blob);
      setBroadcastPendingMedia({
        kind: 'video',
        blob: result.blob,
        mimeType: result.mimeType,
        durationSeconds: result.durationSeconds,
        previewUrl,
        sizeBytes: result.compressedBytes,
        detailLabel: `Video · ${Math.max(1, Math.round(result.durationSeconds))}s · ${formatBytesCompactLabel(result.compressedBytes)}`,
      });
    } catch (err) {
      setBroadcastMediaError(
        err instanceof Error ? err.message : 'Could not process selected video.'
      );
    } finally {
      setBroadcastProcessingMedia(null);
      setBroadcastVideoTrimPct(0);
    }
  };

  const handleStopBroadcastLiveVideo = useCallback(
    (save: boolean) => {
      broadcastVideoActionRef.current = save ? 'save' : 'cancel';
      if (
        broadcastVideoRecorderRef.current &&
        broadcastVideoRecorderRef.current.state === 'recording'
      ) {
        try {
          broadcastVideoRecorderRef.current.stop();
          return;
        } catch {
          // fall through
        }
      }
      stopBroadcastVideoResources();
      setBroadcastVideoRecording(false);
      setBroadcastVideoSeconds(0);
    },
    [stopBroadcastVideoResources]
  );

  const handleStartBroadcastLiveVideo = async () => {
    if (
      sendingBroadcast ||
      broadcastProcessingMedia ||
      broadcastVoiceRecording ||
      broadcastVideoRecording
    ) {
      return;
    }
    setBroadcastMediaError(null);
    setBroadcastShowVideoMenu(false);
    setLastBroadcastSummary(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setBroadcastMediaError('Live camera recording is not supported in this browser.');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: true,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      }

      broadcastVideoStreamRef.current = stream;
      broadcastVideoChunksRef.current = [];
      broadcastVideoActionRef.current = null;
      broadcastVideoSecondsRef.current = 0;

      const mimeCandidates = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const supportedMime = mimeCandidates.find((m) =>
        MediaRecorder.isTypeSupported(m)
      );

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          videoBitsPerSecond: 900_000,
          audioBitsPerSecond: 48_000,
          ...(supportedMime ? { mimeType: supportedMime } : {}),
        });
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      }

      broadcastVideoRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          broadcastVideoChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const action = broadcastVideoActionRef.current;
        const duration = Math.max(1, Math.min(10, broadcastVideoSecondsRef.current));
        const chunks = [...broadcastVideoChunksRef.current];
        const mimeType = recorder.mimeType || supportedMime || 'video/webm';
        stopBroadcastVideoResources();
        setBroadcastVideoRecording(false);
        setBroadcastVideoSeconds(0);

        if (action !== 'save' || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size <= 0) {
          setBroadcastMediaError('Recorded video was empty. Please try again.');
          return;
        }
        clearBroadcastPendingMedia();
        const previewUrl = URL.createObjectURL(blob);
        setBroadcastPendingMedia({
          kind: 'video',
          blob,
          mimeType,
          durationSeconds: duration,
          previewUrl,
          sizeBytes: blob.size,
          detailLabel: `Video · ${duration}s · ${formatBytesCompactLabel(blob.size)}`,
        });
      };

      recorder.start(250);
      setBroadcastVideoRecording(true);
      setBroadcastVideoSeconds(0);
      broadcastVideoTimerRef.current = window.setInterval(() => {
        broadcastVideoSecondsRef.current += 1;
        setBroadcastVideoSeconds(broadcastVideoSecondsRef.current);
        if (broadcastVideoSecondsRef.current >= 10) {
          handleStopBroadcastLiveVideo(true);
        }
      }, 1000);
    } catch {
      stopBroadcastVideoResources();
      setBroadcastVideoRecording(false);
      setBroadcastMediaError(
        'Could not access camera or microphone. Please allow permissions.'
      );
    }
  };

  // Automatically remove expired 5s verification videos (>24h) and optional 30d+ chat media on Super Admin Dashboard open
  useEffect(() => {
    const justOpened = isOpen && !wasOpenedRef.current;
    wasOpenedRef.current = isOpen;

    if (!isOpen) {
      setOpenMenuMemberId(null);
      setDeleteModalMember(null);
      setDeleteConfirmNote('');
      setDeletingMember(false);
      setSelectedDeviceId(null);
      setDeviceSearch('');
      setBusyDeviceAction(null);
      setBroadcastCustomizedSelection(false);
      setLastBroadcastSummary(null);
      setSendingBroadcast(false);
      setBroadcastMediaError(null);
      setBroadcastProcessingMedia(null);
      setBroadcastVideoTrimPct(0);
      stopAllBroadcastCaptures();
      clearBroadcastPendingMedia();
    }

    if (justOpened && isSuperAdminMode) {
      void (async () => {
        // 1. Clean expired 24h clips/selfies first without deleting >30d chat media
        const baseSummary = await executeMediaCleanupWithStats(
          false,
          true
        ).catch(() => null);
        // 2. If 30-day auto-clean is ON, ALWAYS save an Encrypted PDF backup first
        if (autoClean30dChatMedia && currentUser) {
          const autoRes = await runAutoClean30dWithPdfBackup({
            currentUser,
            profiles,
            fallbackMessages: chatMessages,
          }).catch(() => null);
          if (!autoRes) return;
          if (autoRes.status === 'cleaned' && autoRes.cleanupResult) {
            const c = autoRes.cleanupResult;
            if (baseSummary) {
              setLastCleanupSummary({
                ...baseSummary,
                chatMediaFilesRemoved: c.deletedStorageFiles,
                chatMediaDbCleared: c.clearedMessageRecords,
                chatMediaBytesFreed: c.freedBytes,
                chatMediaRetentionDays: 30,
                estimatedBytesFreed:
                  (baseSummary.estimatedBytesFreed || 0) + c.freedBytes,
                ranAt: new Date().toISOString(),
              });
            }
            setAutoClean30dNotice(
              `Auto-backup saved (${autoRes.archiveFileName || 'Encrypted PDF'}) in PDF Archives Vault & cleaned ${c.deletedStorageFiles} file(s) (>30d), freeing ${formatArchiveMb(c.freedBytes)}.`
            );
            void refreshArchiveVaultState(currentUser.id).catch(() => undefined);
            void refreshUsageStats().catch(() => undefined);
          } else if (autoRes.status === 'skipped_no_password') {
            setAutoClean30dNotice(
              `${autoRes.preview?.fileCount ?? 0} file(s) (${formatArchiveMb(autoRes.preview?.totalBytes ?? 0)}) are older than 30 days — preserved safely. ${autoRes.message || ''}`
            );
          } else if (autoRes.status === 'error' && autoRes.message) {
            setAutoClean30dNotice(
              `Auto 30-day backup paused (>30d media preserved): ${autoRes.message}`
            );
          }
        }
      })();
    }
  }, [
    isOpen,
    isSuperAdminMode,
    autoClean30dChatMedia,
    currentUser,
    profiles,
    chatMessages,
    executeMediaCleanupWithStats,
    refreshArchiveVaultState,
    refreshUsageStats,
    stopAllBroadcastCaptures,
    clearBroadcastPendingMedia,
  ]);

  const prevOpenForQueueRef = useRef(false);
  const prevTabForQueueRef = useRef<AdminTab>(activeTab);
  useEffect(() => {
    const justOpened = isOpen && !prevOpenForQueueRef.current;
    const switchedToQueueTab =
      isOpen &&
      prevTabForQueueRef.current !== activeTab &&
      (activeTab === 'videos' || activeTab === 'pending');
    prevOpenForQueueRef.current = isOpen;
    prevTabForQueueRef.current = activeTab;
    if (justOpened || switchedToQueueTab) {
      void onRefreshQueue?.();
    }
  }, [isOpen, activeTab, onRefreshQueue]);

  const reviewedSafeMap = useMemo(
    () => readReviewedSafeLogsMap(),
    [moderationLogs, markingSafeLogId, isOpen]
  );

  const confirmedViolationMap = useMemo(
    () => readConfirmedViolationLogsMap(),
    [moderationLogs, confirmingViolationLogId, confirmedViolationTick, isOpen]
  );

  // Auto-load compact archived thumbnails for AI Vision flagged photo logs (Super Admin ONLY)
  useEffect(() => {
    if (!isOpen || !isSuperAdminMode || activeTab !== 'logs') return;
    let cancelled = false;
    const candidateLogs = moderationLogs.filter((log) => {
      if (thumbnailFetchedIdsRef.current.has(log.id)) return false;
      const isPhotoOrVisionLog = Boolean(
        log.evidence_path ||
          log.evidence_url ||
          typeof log.confidence_score === 'number' ||
          log.action_type === 'auto_deleted_strike' ||
          log.action_type === 'auto_temp_ban_24h' ||
          log.action_type === 'auto_temp_ban_7d' ||
          log.action_type === 'auto_permanent_block' ||
          log.action_type === 'bypassed_super_admin_test' ||
          log.rule_triggered?.toLowerCase().includes('ai vision')
      );
      return isPhotoOrVisionLog;
    });
    if (candidateLogs.length === 0) return;

    void (async () => {
      for (const log of candidateLogs.slice(0, 20)) {
        if (cancelled) break;
        thumbnailFetchedIdsRef.current.add(log.id);
        const linkedMsgId =
          readLocalModerationLogMeta(log.id)?.messageId ||
          extractMessageIdFromEvidencePath(log.evidence_path);
        const instantThumb = readFlaggedEvidenceThumbnail(log.id, linkedMsgId);
        if (instantThumb?.dataUrl && !cancelled) {
          setThumbnailUrls((prev) =>
            prev[log.id] ? prev : { ...prev, [log.id]: instantThumb.dataUrl ?? null }
          );
        }
        const resolved = await resolveAdminModerationEvidenceUrl({
          id: log.id,
          user_id: log.user_id,
          created_by: log.created_by,
          message_id: linkedMsgId,
          evidence_path: log.evidence_path,
          evidence_url: log.evidence_url,
          created_at: log.created_at,
        }).catch(() => instantThumb?.dataUrl ?? null);
        if (!cancelled) {
          setThumbnailUrls((prev) => ({
            ...prev,
            [log.id]: resolved ?? instantThumb?.dataUrl ?? null,
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, authorized, isSuperAdminMode, activeTab, moderationLogs]);

  // Lightweight 1-second live cooldown ticker while modal is open & any member has an active timed ban
  const hasAnyActiveMemberCooldown = useMemo(
    () =>
      profiles.some(
        (p) =>
          !isProtectedSuperAdmin(p) &&
          !p.is_permanently_blocked &&
          Boolean(p.ban_until) &&
          new Date(p.ban_until!).getTime() > Date.now()
      ),
    [profiles]
  );

  useEffect(() => {
    if (!isOpen || !hasAnyActiveMemberCooldown) return;
    setAdminNowMs(Date.now());
    const id = window.setInterval(() => setAdminNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen, hasAnyActiveMemberCooldown]);

  const isMemberRestrictedNow = useCallback(
    (p: FamilyProfile): boolean => {
      if (isProtectedSuperAdmin(p)) return false;
      const activeTimedBan = Boolean(
        !p.is_permanently_blocked &&
          p.ban_until &&
          new Date(p.ban_until).getTime() > adminNowMs
      );
      return Boolean(p.is_blocked || p.is_permanently_blocked || activeTimedBan);
    },
    [adminNowMs]
  );

  const isUserAppealLog = (log: ModerationLog): boolean =>
    log.rule_triggered === 'User Appeal / Maafinama';

  const isAppealResolutionLog = (log: ModerationLog): boolean =>
    log.rule_triggered === 'Appeal Reply' ||
    log.rule_triggered === 'Appeal Approved' ||
    log.rule_triggered === 'Appeal Rejected';

  const appealEntries = useMemo(() => {
    if (!isSuperAdminMode) return [];
    const resolutionByAppealId = new Map<
      string,
      Array<{
        status: 'replied' | 'approved' | 'rejected';
        text: string;
        at: string;
      }>
    >();

    for (const log of moderationLogs) {
      if (!isAppealResolutionLog(log)) continue;
      const match = /appeal_ref:([^\s|]+)/.exec(log.notes || '');
      if (!match) continue;
      const appealId = match[1];
      const status: 'replied' | 'approved' | 'rejected' =
        log.rule_triggered === 'Appeal Approved'
          ? 'approved'
          : log.rule_triggered === 'Appeal Rejected'
            ? 'rejected'
            : 'replied';
      const arr = resolutionByAppealId.get(appealId) || [];
      arr.push({
        status,
        text: (log.flagged_content || '').trim(),
        at: log.created_at,
      });
      resolutionByAppealId.set(appealId, arr);
    }

    return moderationLogs
      .filter((log) => isUserAppealLog(log))
      .map((log) => {
        const dbReplies = (resolutionByAppealId.get(log.id) || []).sort(
          (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()
        );
        const rawFb = (log.admin_feedback || '').trim();
        let fbStatus: 'replied' | 'approved' | 'rejected' | null = null;
        let fbText = '';
        if (rawFb.startsWith('[APPEAL_APPROVED]')) {
          fbStatus = 'approved';
          fbText = rawFb.replace(/^\[APPEAL_APPROVED\]\s*/, '').trim();
        } else if (rawFb.startsWith('[APPEAL_REJECTED]')) {
          fbStatus = 'rejected';
          fbText = rawFb.replace(/^\[APPEAL_REJECTED\]\s*/, '').trim();
        } else if (rawFb.startsWith('[APPEAL_REPLY]')) {
          fbStatus = 'replied';
          fbText = rawFb.replace(/^\[APPEAL_REPLY\]\s*/, '').trim();
        }
        const localRes = localAppealResolutions[log.id] || null;
        const latestDb = dbReplies[dbReplies.length - 1] || null;

        let status: 'pending' | 'replied' | 'approved' | 'rejected' = 'pending';
        let latestReplyText = '';
        let latestReplyAt: string | null = null;

        if (latestDb) {
          status = latestDb.status;
          latestReplyText = latestDb.text;
          latestReplyAt = latestDb.at;
        } else if (fbStatus) {
          status = fbStatus;
          latestReplyText = fbText;
          latestReplyAt = log.reviewed_at || null;
        }
        if (
          localRes &&
          (!latestReplyAt ||
            new Date(localRes.at).getTime() >= new Date(latestReplyAt).getTime())
        ) {
          status = localRes.status;
          latestReplyText = localRes.text;
          latestReplyAt = localRes.at;
        }

        return {
          log,
          status,
          latestReplyText,
          latestReplyAt,
          replies: dbReplies,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.log.created_at).getTime() -
          new Date(a.log.created_at).getTime()
      );
  }, [isSuperAdminMode, moderationLogs, localAppealResolutions]);

  const pendingAppealsCount = useMemo(
    () => appealEntries.filter((entry) => entry.status === 'pending').length,
    [appealEntries]
  );

  const helperAdminCount = useMemo(
    () =>
      profiles.filter((p) => isHelperAdminProfile(p, helperAdminIds)).length,
    [profiles, helperAdminIds]
  );

  // Strict privacy & scope filtering: Helper Admins NEVER see Super Admin or other Helper Admins
  const visibleDirectoryMembers = useMemo(() => {
    if (isSuperAdminMode) return profiles;
    return profiles.filter(
      (p) =>
        p.id !== currentUser?.id &&
        !isProtectedSuperAdmin(p) &&
        !isHelperAdminProfile(p, helperAdminIds)
    );
  }, [isSuperAdminMode, profiles, currentUser?.id, helperAdminIds]);

  const peerBlockedRequestByMemberId = useMemo(() => {
    const map = new Map<string, ChatRequest>();
    if (!currentUser) return map;
    for (const req of chatRequests) {
      if (req.status !== 'blocked' && req.status !== 'rejected') continue;
      const peerId =
        req.sender_id === currentUser.id
          ? req.receiver_id
          : req.receiver_id === currentUser.id
            ? req.sender_id
            : req.sender_id;
      if (peerId && !map.has(peerId)) {
        map.set(peerId, req);
      }
    }
    return map;
  }, [chatRequests, currentUser]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return visibleDirectoryMembers.filter((p) => {
      if (memberFilter === 'blocked') {
        const isPeerBlocked = peerBlockedRequestByMemberId.has(p.id);
        if (
          isProtectedSuperAdmin(p) ||
          (!isMemberRestrictedNow(p) && !isPeerBlocked)
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        (p.email && p.email.toLowerCase().includes(q)) ||
        (p.phone && p.phone.toLowerCase().includes(q)) ||
        (p.family_relation && p.family_relation.toLowerCase().includes(q)) ||
        (p.custom_title && p.custom_title.toLowerCase().includes(q))
      );
    });
  }, [
    visibleDirectoryMembers,
    memberSearch,
    memberFilter,
    peerBlockedRequestByMemberId,
    isMemberRestrictedNow,
  ]);

  const latestUnexpiredVideoByUser = useMemo(() => {
    const map = new Map<string, VerificationVideoRecord>();
    const now = Date.now();
    for (const v of verificationVideos) {
      if (new Date(v.expires_at).getTime() <= now) continue;
      if (!v.request_id && !map.has(v.user_id)) {
        map.set(v.user_id, v);
      }
    }
    for (const v of verificationVideos) {
      if (new Date(v.expires_at).getTime() <= now) continue;
      if (!map.has(v.user_id)) {
        map.set(v.user_id, v);
      }
    }
    return map;
  }, [verificationVideos]);

  const pendingApprovalMembers = useMemo(() => {
    return visibleDirectoryMembers
      .filter(
        (p) =>
          !isProtectedSuperAdmin(p) && p.verification_status === 'pending'
      )
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
  }, [visibleDirectoryMembers]);

  const pendingReviewMembers = useMemo(() => {
    return visibleDirectoryMembers.filter((p) => {
      if (isProtectedSuperAdmin(p)) return false;
      const hasExplicitVideoRequest =
        Boolean(requestedVideoMemberIds[p.id]) ||
        Boolean(p.video_verification_requested_at) ||
        Boolean(p.admin_warning_message?.startsWith('[5S_VIDEO_REQUEST]'));
      return (
        p.verification_status === 'video_submitted' ||
        p.verification_status === 'pending' ||
        (p.verification_status !== 'verified' && hasExplicitVideoRequest)
      );
    });
  }, [visibleDirectoryMembers, requestedVideoMemberIds]);

  const activeRequestVideoClips = useMemo(() => {
    // Helper Admins only review signup/5s verification approvals for normal members (zero private 1-to-1 request video access)
    if (!isSuperAdminMode) return [];
    const now = Date.now();
    const seenKeys = new Set<string>();
    const items: Array<{
      id: string;
      senderProfile: FamilyProfile | undefined;
      receiverName: string | null;
      videoUrl: string;
      expiresAt: string | null;
      createdAt: string;
    }> = [];

    for (const req of chatRequests) {
      const url = req.request_video_url || req.verification_video_url;
      if (!url) continue;
      if (
        req.verification_expires_at &&
        new Date(req.verification_expires_at).getTime() <= now
      ) {
        continue;
      }
      seenKeys.add(`req:${req.id}`);
      items.push({
        id: `req-${req.id}`,
        senderProfile:
          req.sender || profiles.find((p) => p.id === req.sender_id),
        receiverName:
          req.receiver?.full_name ||
          profiles.find((p) => p.id === req.receiver_id)?.full_name ||
          null,
        videoUrl: url,
        expiresAt: req.verification_expires_at,
        createdAt: req.updated_at || req.created_at,
      });
    }

    for (const v of verificationVideos) {
      if (new Date(v.expires_at).getTime() <= now) continue;
      if (!v.request_id || seenKeys.has(`req:${v.request_id}`)) continue;
      seenKeys.add(`vv:${v.id}`);
      items.push({
        id: `vv-${v.id}`,
        senderProfile: profiles.find((p) => p.id === v.user_id),
        receiverName: null,
        videoUrl: v.video_url,
        expiresAt: v.expires_at,
        createdAt: v.created_at,
      });
    }

    return items;
  }, [isSuperAdminMode, chatRequests, verificationVideos, profiles]);

  const untrustedNewDeviceClips = useMemo(() => {
    if (!isSuperAdminMode) return [];
    const now = Date.now();
    const untrustedDevices = userDevices.filter(
      (d) =>
        !d.is_blocked &&
        !d.is_trusted &&
        !isSamePhoneAsTrustedDevice(d, userDevices)
    );

    const items: Array<{
      device: UserDeviceRecord;
      owner: FamilyProfile | undefined;
      videoUrl: string | null;
      expiresAt: string | null;
    }> = [];

    for (const dev of untrustedDevices) {
      const owner = profiles.find((p) => p.id === dev.user_id);
      if (
        !owner ||
        isProtectedSuperAdmin(owner) ||
        owner.verification_status !== 'verified'
      ) {
        continue;
      }
      const matchedVideo =
        verificationVideos.find(
          (v) =>
            v.user_id === dev.user_id &&
            !v.request_id &&
            new Date(v.expires_at).getTime() > now &&
            new Date(v.created_at).getTime() >=
              new Date(dev.first_seen_at).getTime() - 120_000
        ) ||
        verificationVideos.find(
          (v) =>
            v.user_id === dev.user_id &&
            !v.request_id &&
            new Date(v.expires_at).getTime() > now
        );
      const profileClipUrl = owner.verification_video_url?.trim() || '';
      const profileClipUnexpired =
        Boolean(profileClipUrl) &&
        (!owner.verification_expires_at ||
          new Date(owner.verification_expires_at).getTime() > now);
      const resolvedVideoUrl =
        matchedVideo?.video_url?.trim() ||
        (profileClipUnexpired ? profileClipUrl : '') ||
        null;
      const resolvedExpiresAt =
        matchedVideo?.expires_at ||
        (profileClipUnexpired ? owner.verification_expires_at : null) ||
        null;
      items.push({
        device: dev,
        owner,
        videoUrl: resolvedVideoUrl,
        expiresAt: resolvedExpiresAt,
      });
    }

    return items;
  }, [isSuperAdminMode, userDevices, profiles, verificationVideos]);

  const totalVideoQueueCount =
    pendingReviewMembers.length +
    untrustedNewDeviceClips.length +
    activeRequestVideoClips.length;

  const blockedMembersCount = useMemo(
    () =>
      visibleDirectoryMembers.filter(
        (p) =>
          !isProtectedSuperAdmin(p) &&
          (isMemberRestrictedNow(p) || peerBlockedRequestByMemberId.has(p.id))
      ).length,
    [visibleDirectoryMembers, peerBlockedRequestByMemberId, isMemberRestrictedNow]
  );

  const isHadithCorrectionLog = (log: ModerationLog): boolean =>
    log.rule_triggered === 'hadith_correction' ||
    Boolean(log.rule_triggered?.toLowerCase().includes('hadith_correction'));

  const hadithCorrectionLogsCount = useMemo(
    () =>
      isSuperAdminMode
        ? moderationLogs.filter((log) => isHadithCorrectionLog(log)).length
        : 0,
    [isSuperAdminMode, moderationLogs]
  );

  const filteredLogs = useMemo(() => {
    if (!isSuperAdminMode) return [];
    return moderationLogs.filter((log) => {
      if (logFilter === 'hadith_corrections') {
        return isHadithCorrectionLog(log);
      }
      if (logFilter === 'ai_images') {
        if (isHadithCorrectionLog(log)) return false;
        const ruleLower = (log.rule_triggered || '').toLowerCase();
        return (
          typeof log.confidence_score === 'number' ||
          Boolean(log.evidence_path || log.evidence_url) ||
          log.action_type === 'auto_deleted_strike' ||
          log.action_type === 'auto_temp_ban_24h' ||
          log.action_type === 'auto_temp_ban_7d' ||
          log.action_type === 'auto_permanent_block' ||
          ruleLower.includes('ai vision') ||
          ruleLower.includes('modesty')
        );
      }
      if (logFilter === 'bypassed') {
        return log.action_type === 'bypassed_super_admin_test';
      }
      if (logFilter === 'blocks') {
        return (
          log.action_type === 'auto_blocked' ||
          log.action_type === 'auto_temp_ban_24h' ||
          log.action_type === 'auto_temp_ban_7d' ||
          log.action_type === 'auto_permanent_block' ||
          log.action_type === 'manual_block' ||
          log.action_type === 'manual_temp_ban' ||
          log.action_type === 'manual_unblock'
        );
      }
      return true;
    });
  }, [isSuperAdminMode, moderationLogs, logFilter]);

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const visibleDevices = useMemo(() => {
    if (!isSuperAdminMode) return [];
    const overrideKeys = Object.keys(liveDeviceImeiOverrides);
    if (overrideKeys.length === 0) return userDevices;
    return userDevices.map((d) => {
      const patch = liveDeviceImeiOverrides[d.id];
      return patch ? { ...d, ...patch } : d;
    });
  }, [isSuperAdminMode, liveDeviceImeiOverrides, userDevices]);

  const filteredDevices = useMemo(() => {
    if (!isSuperAdminMode) return [];
    const q = deviceSearch.trim().toLowerCase();
    return visibleDevices.filter((d) => {
      if (!q) return true;
      const owner = profileById.get(d.user_id);
      const ispLabel = getIspBadgeVisual(d.network_isp).label;
      const deviceInfo = resolveDeviceDisplayInfo(d);
      const batteryInfo = formatDeviceBatteryDisplay(
        d.battery_level,
        d.is_charging
      );
      const isOnline = isDeviceLiveOnline({
        device: d,
        onlineUserIds,
        onlineDeviceIds,
        allDevices: visibleDevices,
      });
      return (
        (owner?.full_name && owner.full_name.toLowerCase().includes(q)) ||
        (owner?.email && owner.email.toLowerCase().includes(q)) ||
        deviceInfo.listLabel.toLowerCase().includes(q) ||
        deviceInfo.detailValue.toLowerCase().includes(q) ||
        batteryInfo.label.toLowerCase().includes(q) ||
        (isOnline ? 'online' : 'offline').includes(q) ||
        d.browser.toLowerCase().includes(q) ||
        d.os.toLowerCase().includes(q) ||
        d.device_type.toLowerCase().includes(q) ||
        (d.city && d.city.toLowerCase().includes(q)) ||
        (d.state && d.state.toLowerCase().includes(q)) ||
        (d.country && d.country.toLowerCase().includes(q)) ||
        ispLabel.toLowerCase().includes(q) ||
        (d.network_isp && d.network_isp.toLowerCase().includes(q)) ||
        (d.network_operator && d.network_operator.toLowerCase().includes(q)) ||
        (d.device_brand && d.device_brand.toLowerCase().includes(q)) ||
        (d.device_model && d.device_model.toLowerCase().includes(q)) ||
        (d.android_id && d.android_id.toLowerCase().includes(q)) ||
        (d.emergency_imei && d.emergency_imei.toLowerCase().includes(q)) ||
        (d.emergency_imei_2 && d.emergency_imei_2.toLowerCase().includes(q)) ||
        (d.connection_type && d.connection_type.toLowerCase().includes(q))
      );
    });
  }, [
    isSuperAdminMode,
    visibleDevices,
    deviceSearch,
    profileById,
    onlineUserIds,
    onlineDeviceIds,
  ]);

  const suspiciousDevicesCount = useMemo(
    () =>
      visibleDevices.filter((d) => isDeviceSuspicious(d, visibleDevices))
        .length,
    [visibleDevices]
  );

  const blockedDevicesCount = useMemo(
    () => visibleDevices.filter((d) => d.is_blocked).length,
    [visibleDevices]
  );

  const selectedDevice = useMemo(
    () =>
      isSuperAdminMode && selectedDeviceId
        ? visibleDevices.find((d) => d.id === selectedDeviceId) || null
        : null,
    [isSuperAdminMode, selectedDeviceId, visibleDevices]
  );

  const eligibleBroadcastMembers = useMemo(
    () =>
      isSuperAdminMode
        ? profiles
            .filter(
              (p) =>
                p.id !== currentUser?.id &&
                !isProtectedSuperAdmin(p) &&
                p.verification_status === 'verified' &&
                !p.is_blocked
            )
            .sort((a, b) => a.full_name.localeCompare(b.full_name))
        : [],
    [isSuperAdminMode, profiles, currentUser?.id]
  );

  useEffect(() => {
    if (!isOpen || !isSuperAdminMode) return;
    const validIds = new Set(eligibleBroadcastMembers.map((m) => m.id));
    if (!broadcastCustomizedSelection) {
      setBroadcastSelectedIds(eligibleBroadcastMembers.map((m) => m.id));
      return;
    }
    setBroadcastSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [
    isOpen,
    isSuperAdminMode,
    eligibleBroadcastMembers,
    broadcastCustomizedSelection,
  ]);

  const onlineMembersList = useMemo(
    () =>
      isSuperAdminMode
        ? profiles
            .filter((p) => Boolean(onlineUserIds[p.id]))
            .sort((a, b) => a.full_name.localeCompare(b.full_name))
        : [],
    [isSuperAdminMode, profiles, onlineUserIds]
  );

  interface ActivityTimelineEntry {
    id: string;
    category: 'text' | 'voice_note' | 'media' | 'call' | 'deleted';
    actorId: string;
    peerId: string | null;
    callType: 'video' | 'voice' | null;
    callStatus: 'Completed' | 'Missed' | 'Declined' | 'Cancelled' | null;
    durationSeconds: number | null;
    eventLabel: string;
    summary: string;
    createdAt: string;
  }

  interface InteractionPairSummary {
    pairKey: string;
    senderId: string;
    receiverId: string;
    textCount: number;
    lastTextAt: string | null;
    voiceNoteCount: number;
    lastVoiceNoteAt: string | null;
    mediaCount: number;
    lastMediaAt: string | null;
    voiceCallCount: number;
    lastVoiceCallStatus:
      | 'Live'
      | 'Completed'
      | 'Missed'
      | 'Declined'
      | 'Cancelled'
      | null;
    lastVoiceCallDuration: number | null;
    lastVoiceCallAt: string | null;
    videoCallCount: number;
    lastVideoCallStatus:
      | 'Live'
      | 'Completed'
      | 'Missed'
      | 'Declined'
      | 'Cancelled'
      | null;
    lastVideoCallDuration: number | null;
    lastVideoCallAt: string | null;
    liveCall: LiveActiveCallEntry | null;
    liveChatKind: 'typing' | 'recording_voice' | null;
    lastActiveAt: string;
  }

  const activityTimelineEntries = useMemo<ActivityTimelineEntry[]>(() => {
    if (!isSuperAdminMode) return [];
    const items: ActivityTimelineEntry[] = [];
    const loggedFingerprints: Array<{
      pairKey: string;
      kindKey: string;
      ms: number;
    }> = [];

    for (const row of activityAuditLogs) {
      const actorName =
        profileById.get(row.actor_id)?.full_name || 'Family Member';
      const peerName = row.peer_id
        ? profileById.get(row.peer_id)?.full_name || 'Family Member'
        : null;
      const ms = new Date(row.created_at).getTime();

      if (row.event_type.startsWith('call_')) {
        const pairKey = [row.actor_id, row.peer_id || '']
          .sort()
          .join(':');
        const statusNorm: ActivityTimelineEntry['callStatus'] =
          row.event_type === 'call_completed'
            ? 'Completed'
            : row.event_type === 'call_missed'
              ? 'Missed'
              : row.event_type === 'call_declined'
                ? 'Declined'
                : 'Cancelled';
        if (Number.isFinite(ms)) {
          loggedFingerprints.push({
            pairKey,
            kindKey: `call:${statusNorm.toLowerCase()}`,
            ms,
          });
        }
        items.push({
          id: `audit-${row.id}`,
          category: 'call',
          actorId: row.actor_id,
          peerId: row.peer_id,
          callType: row.call_type === 'video' ? 'video' : 'voice',
          callStatus: statusNorm,
          durationSeconds:
            typeof row.duration_seconds === 'number'
              ? row.duration_seconds
              : null,
          eventLabel:
            row.call_type === 'video' ? 'Video Call' : 'Voice Call',
          summary:
            row.summary ||
            `${actorName} ➔ ${peerName || 'Family Member'}`,
          createdAt: row.created_at,
        });
      } else if (
        row.event_type === 'message_text_sent' ||
        row.event_type === 'message_voice_sent' ||
        row.event_type === 'message_media_sent'
      ) {
        const category: ActivityTimelineEntry['category'] =
          row.event_type === 'message_voice_sent'
            ? 'voice_note'
            : row.event_type === 'message_media_sent'
              ? 'media'
              : 'text';
        const eventLabel =
          category === 'voice_note'
            ? 'Voice Note'
            : category === 'media'
              ? 'Photo / PDF'
              : 'Text Message';
        if (Number.isFinite(ms) && row.peer_id) {
          loggedFingerprints.push({
            pairKey: `${row.actor_id}->${row.peer_id}`,
            kindKey: category,
            ms,
          });
        }
        items.push({
          id: `audit-${row.id}`,
          category,
          actorId: row.actor_id,
          peerId: row.peer_id,
          callType: null,
          callStatus: null,
          durationSeconds: null,
          eventLabel,
          summary:
            row.summary ||
            `${actorName} ➔ ${peerName || 'Family Member'} (${eventLabel})`,
          createdAt: row.created_at,
        });
      } else {
        const eventLabel =
          row.event_type === 'chat_cleared'
            ? 'Cleared Chat'
            : row.event_type === 'message_deleted_me'
              ? 'Deleted for Self'
              : 'Deleted for Everyone';
        items.push({
          id: `audit-${row.id}`,
          category: 'deleted',
          actorId: row.actor_id,
          peerId: row.peer_id,
          callType: null,
          callStatus: null,
          durationSeconds: null,
          eventLabel,
          summary:
            row.summary ||
            `${actorName} ${
              row.event_type === 'chat_cleared'
                ? 'cleared chat'
                : 'deleted a message'
            }${peerName ? ` in chat with ${peerName}` : ''}`,
          createdAt: row.created_at,
        });
      }
    }

    // Merge messages & historical call bubbles visible to Super Admin (deduped against activity_audit_logs)
    for (const msg of chatMessages) {
      const msgMs = new Date(msg.created_at).getTime();
      const parsedCall = parseCallHistoryContent(msg.content);
      const actorName =
        profileById.get(msg.sender_id)?.full_name || 'Family Member';
      const peerName =
        profileById.get(msg.receiver_id)?.full_name || 'Family Member';

      if (parsedCall) {
        const pairKey = [msg.sender_id, msg.receiver_id].sort().join(':');
        const alreadyLogged = loggedFingerprints.some(
          (fp) =>
            fp.pairKey === pairKey &&
            fp.kindKey === `call:${parsedCall.outcome}` &&
            Math.abs(fp.ms - msgMs) < 25_000
        );
        if (alreadyLogged) continue;

        let durationSec: number | null = null;
        const durMatch = parsedCall.label.match(/(\d{1,2}):(\d{2})$/);
        if (durMatch) {
          durationSec = Number(durMatch[1]) * 60 + Number(durMatch[2]);
        }

        const callStatus: ActivityTimelineEntry['callStatus'] =
          parsedCall.outcome === 'completed'
            ? 'Completed'
            : parsedCall.outcome === 'missed'
              ? 'Missed'
              : 'Declined';

        items.push({
          id: `msg-call-${msg.id}`,
          category: 'call',
          actorId: msg.sender_id,
          peerId: msg.receiver_id,
          callType: parsedCall.callType === 'video' ? 'video' : 'voice',
          callStatus,
          durationSeconds: durationSec,
          eventLabel:
            parsedCall.callType === 'video' ? 'Video Call' : 'Voice Call',
          summary: `${actorName} ➔ ${peerName}`,
          createdAt: msg.created_at,
        });
        continue;
      }

      if (
        msg.is_deleted ||
        msg.content?.startsWith('🚫')
      ) {
        continue;
      }

      const category: ActivityTimelineEntry['category'] = isVoiceNoteMedia(msg)
        ? 'voice_note'
        : isPdfDocumentMedia(msg) || Boolean(msg.media_url)
          ? 'media'
          : 'text';
      const dirKey = `${msg.sender_id}->${msg.receiver_id}`;
      const alreadyLogged = loggedFingerprints.some(
        (fp) =>
          fp.pairKey === dirKey &&
          fp.kindKey === category &&
          Math.abs(fp.ms - msgMs) < 25_000
      );
      if (alreadyLogged) continue;

      const eventLabel =
        category === 'voice_note'
          ? 'Voice Note'
          : category === 'media'
            ? 'Photo / PDF'
            : 'Text Message';

      items.push({
        id: `msg-chat-${msg.id}`,
        category,
        actorId: msg.sender_id,
        peerId: msg.receiver_id,
        callType: null,
        callStatus: null,
        durationSeconds: null,
        eventLabel,
        summary: `${actorName} ➔ ${peerName} (${eventLabel})`,
        createdAt: msg.created_at,
      });
    }

    return items.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [isSuperAdminMode, activityAuditLogs, chatMessages, profileById]);

  const interactionPairs = useMemo<InteractionPairSummary[]>(() => {
    if (!isSuperAdminMode) return [];
    const pairMap = new Map<string, InteractionPairSummary>();

    const ensurePair = (
      senderId: string,
      receiverId: string,
      initialIso: string
    ): InteractionPairSummary => {
      const pairKey = `${senderId}->${receiverId}`;
      const existing = pairMap.get(pairKey);
      if (existing) {
        if (
          new Date(initialIso).getTime() >
          new Date(existing.lastActiveAt).getTime()
        ) {
          existing.lastActiveAt = initialIso;
        }
        return existing;
      }
      const created: InteractionPairSummary = {
        pairKey,
        senderId,
        receiverId,
        textCount: 0,
        lastTextAt: null,
        voiceNoteCount: 0,
        lastVoiceNoteAt: null,
        mediaCount: 0,
        lastMediaAt: null,
        voiceCallCount: 0,
        lastVoiceCallStatus: null,
        lastVoiceCallDuration: null,
        lastVoiceCallAt: null,
        videoCallCount: 0,
        lastVideoCallStatus: null,
        lastVideoCallDuration: null,
        lastVideoCallAt: null,
        liveCall: null,
        liveChatKind: null,
        lastActiveAt: initialIso,
      };
      pairMap.set(pairKey, created);
      return created;
    };

    // Entries are sorted newest-first, so first call status encountered per pair is the latest
    for (const entry of activityTimelineEntries) {
      if (!entry.peerId || entry.category === 'deleted') continue;
      const summary = ensurePair(entry.actorId, entry.peerId, entry.createdAt);

      if (entry.category === 'text') {
        summary.textCount += 1;
        if (!summary.lastTextAt) summary.lastTextAt = entry.createdAt;
      } else if (entry.category === 'voice_note') {
        summary.voiceNoteCount += 1;
        if (!summary.lastVoiceNoteAt) summary.lastVoiceNoteAt = entry.createdAt;
      } else if (entry.category === 'media') {
        summary.mediaCount += 1;
        if (!summary.lastMediaAt) summary.lastMediaAt = entry.createdAt;
      } else if (entry.category === 'call') {
        if (entry.callType === 'video') {
          summary.videoCallCount += 1;
          if (!summary.lastVideoCallAt) {
            summary.lastVideoCallAt = entry.createdAt;
            summary.lastVideoCallStatus = entry.callStatus;
            summary.lastVideoCallDuration = entry.durationSeconds;
          }
        } else {
          summary.voiceCallCount += 1;
          if (!summary.lastVoiceCallAt) {
            summary.lastVoiceCallAt = entry.createdAt;
            summary.lastVoiceCallStatus = entry.callStatus;
            summary.lastVoiceCallDuration = entry.durationSeconds;
          }
        }
      }
    }

    // Overlay real-time active calls & typing/recording indicators
    for (const call of liveActiveCalls) {
      const summary = ensurePair(call.callerId, call.peerId, call.startedAt);
      summary.liveCall = call;
      if (call.callType === 'video') {
        summary.lastVideoCallStatus = 'Live';
        summary.lastVideoCallAt = call.startedAt;
      } else {
        summary.lastVoiceCallStatus = 'Live';
        summary.lastVoiceCallAt = call.startedAt;
      }
    }

    for (const liveAct of liveChatActivities) {
      const summary = ensurePair(
        liveAct.actorId,
        liveAct.peerId,
        liveAct.updatedAt
      );
      summary.liveChatKind = liveAct.kind;
    }

    return Array.from(pairMap.values()).sort((a, b) => {
      const aLive = a.liveCall || a.liveChatKind ? 1 : 0;
      const bLive = b.liveCall || b.liveChatKind ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return (
        new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime()
      );
    });
  }, [
    isSuperAdminMode,
    activityTimelineEntries,
    liveActiveCalls,
    liveChatActivities,
  ]);

  if (!isOpen || !authorized || !currentUser) return null;

  const getSqlText = (type: SqlSnippetType) =>
    type === 'archive_vault'
      ? SUPABASE_ARCHIVE_VAULT_SQL
      : type === 'safe_checkin'
        ? SUPABASE_SAFE_CHECKIN_SQL
        : type === 'security_vault'
        ? SUPABASE_SECURITY_VAULT_SQL
        : type === 'sos_system'
          ? SUPABASE_SOS_SYSTEM_SQL
          : type === 'activity_audit'
            ? SUPABASE_ACTIVITY_AUDIT_SQL
            : type === 'device_audit'
              ? SUPABASE_USER_DEVICES_SQL
              : type === 'helper_admin'
                ? SUPABASE_HELPER_ADMIN_SQL
                : type === 'presence_push'
                  ? SUPABASE_PRESENCE_PUSH_SQL
                  : type === 'app_settings'
                    ? SUPABASE_APP_SETTINGS_SQL
                    : type === 'receipts'
                      ? SUPABASE_READ_RECEIPTS_SQL
                      : type === 'image_moderation'
                        ? SUPABASE_IMAGE_MODERATION_SQL
                        : type === 'privacy'
                          ? SUPABASE_PRIVACY_CONSENT_SQL
                          : type === 'storage'
                            ? SUPABASE_STORAGE_OPTIMIZATION_SQL
                            : type === 'moderation'
                              ? SUPABASE_ADMIN_MODERATION_SQL
                              : type === 'custom_title'
                                ? SUPABASE_CUSTOM_TITLE_SQL
                                : type === 'rls'
                                  ? SUPABASE_RLS_FIX_SQL
                                  : SUPABASE_SCHEMA_SQL;

  const saveLocalAppealResolution = (
    appealId: string,
    entry: { status: 'replied' | 'approved' | 'rejected'; text: string; at: string }
  ) => {
    setLocalAppealResolutions((prev) => {
      const next = { ...prev, [appealId]: entry };
      try {
        window.localStorage.setItem(
          'fdc_admin_appeal_resolutions_v1',
          JSON.stringify(next)
        );
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleResolveAppeal = async (
    appealLog: ModerationLog,
    decision: 'reply' | 'approve' | 'reject'
  ) => {
    if (!currentUser || !isSuperAdminMode || busyAppealId) return;
    const rawDraft = (appealReplyDrafts[appealLog.id] || '').trim().slice(0, 500);
    if (decision === 'reply' && !rawDraft) return;

    setBusyAppealId(appealLog.id);
    setAppealActionNotice(null);
    const nowIso = new Date().toISOString();
    const targetProf = profiles.find((p) => p.id === appealLog.user_id) || null;
    const resolvedText =
      rawDraft ||
      (decision === 'approve'
        ? 'Appeal approved by Super Admin. Your account is unblocked and strikes reset to 0/5.'
        : 'Your appeal was reviewed and declined by Super Admin. Please follow Family Deen Chat rules.');

    const ruleName =
      decision === 'approve'
        ? 'Appeal Approved'
        : decision === 'reject'
          ? 'Appeal Rejected'
          : 'Appeal Reply';
    const prefix =
      decision === 'approve'
        ? '[APPEAL_APPROVED]'
        : decision === 'reject'
          ? '[APPEAL_REJECTED]'
          : '[APPEAL_REPLY]';
    const localStatus: 'replied' | 'approved' | 'rejected' =
      decision === 'approve'
        ? 'approved'
        : decision === 'reject'
          ? 'rejected'
          : 'replied';

    try {
      // 1. If approving, lift cooldown/ban & reset active strikes to 0/5 via existing handler
      if (decision === 'approve' && targetProf && !isProtectedSuperAdmin(targetProf)) {
        await onUnblockMember(appealLog.user_id);
      }

      // 2. Deliver live reply/decision straight to the user's own `profiles` row (readable even while blocked!)
      if (
        decision === 'reply' ||
        decision === 'reject' ||
        (decision === 'approve' && rawDraft)
      ) {
        await supabase
          .from('profiles')
          .update({
            admin_warning_message: `${prefix} ${resolvedText}`,
            admin_warning_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', appealLog.user_id)
          .then(() => undefined, () => undefined);
      }

      // 3. Persist cross-device resolution row in `moderation_logs` (always allowed by Super Admin INSERT RLS)
      await supabase
        .from('moderation_logs')
        .insert({
          user_id: appealLog.user_id,
          user_email: appealLog.user_email ?? targetProf?.email ?? null,
          user_name: appealLog.user_name ?? targetProf?.full_name ?? 'Member',
          user_role: appealLog.user_role || targetProf?.role || 'member',
          action_type: decision === 'approve' ? 'manual_unblock' : 'custom_warning',
          rule_triggered: ruleName,
          flagged_content: resolvedText,
          was_blocked: decision === 'reject',
          notes: `appeal_ref:${appealLog.id}`,
          created_by: currentUser.id,
        })
        .then(() => undefined, () => undefined);

      // 4. Best-effort stamp on the original appeal row if UPDATE RLS policy is present
      if (!appealLog.id.startsWith('local-')) {
        await supabase
          .from('moderation_logs')
          .update({
            reviewed_safe: decision === 'approve',
            admin_feedback: `${prefix} ${resolvedText}`,
            reviewed_at: nowIso,
          })
          .eq('id', appealLog.id)
          .then(() => undefined, () => undefined);
      }

      saveLocalAppealResolution(appealLog.id, {
        status: localStatus,
        text: resolvedText,
        at: nowIso,
      });
      setAppealReplyDrafts((prev) => ({ ...prev, [appealLog.id]: '' }));
      setAppealActionNotice(
        decision === 'approve'
          ? `${appealLog.user_name || 'Member'} unblocked & strikes reset to 0/5.`
          : decision === 'reject'
            ? `Appeal from ${appealLog.user_name || 'Member'} declined and member notified.`
            : `Reply sent to ${appealLog.user_name || 'Member'}.`
      );
      await onRetryConnection().catch(() => undefined);
    } finally {
      setBusyAppealId(null);
    }
  };

  const isMediaSenderSuperAdminImmune = (senderId: string): boolean => {
    const senderProf =
      profiles.find((p) => p.id === senderId) ||
      (currentUser?.id === senderId ? currentUser : null);
    if (!senderProf) return false;
    return (
      senderProf.role === 'super_admin' || isProtectedSuperAdmin(senderProf)
    );
  };

  // Permanently removes a chat media file from Supabase Storage (`chat-media`) and redacts/deletes
  // the `messages` row WITHOUT issuing any strike or moderation penalty.
  const cleanDeleteChatMediaMessage = async (
    mediaMsg: ChatMessage
  ): Promise<boolean> => {
    const storagePath = extractChatMediaStoragePath(
      mediaMsg.media_path,
      mediaMsg.media_url
    );
    if (storagePath) {
      const firstRemove = await supabase.storage
        .from('chat-media')
        .remove([storagePath]);
      if (firstRemove.error) {
        await supabase.storage
          .from('chat-media')
          .remove([storagePath])
          .catch(() => undefined);
      }
    }

    if (!mediaMsg.id || mediaMsg.id.startsWith('temp-')) {
      return true;
    }

    const { data: updatedRows, error: updErr } = await supabase
      .from('messages')
      .update({
        is_deleted: true,
        media_url: null,
        media_path: null,
        media_expires_at: null,
        content: DELETED_FOR_EVERYONE_SENTINEL,
        reactions: {},
      })
      .eq('id', mediaMsg.id)
      .select('id');

    if (!updErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
      return true;
    }

    if (
      updErr &&
      (updErr.code === '42703' ||
        updErr.code === 'PGRST204' ||
        updErr.message?.includes('is_deleted') ||
        updErr.message?.includes('reactions'))
    ) {
      const fallbackUpd = await supabase
        .from('messages')
        .update({
          media_url: null,
          media_path: null,
          media_expires_at: null,
          content: DELETED_FOR_EVERYONE_SENTINEL,
        })
        .eq('id', mediaMsg.id)
        .select('id');
      if (
        !fallbackUpd.error &&
        Array.isArray(fallbackUpd.data) &&
        fallbackUpd.data.length > 0
      ) {
        return true;
      }
    }

    const hardDel = await supabase
      .from('messages')
      .delete()
      .eq('id', mediaMsg.id);
    return !hardDel.error;
  };

  const handleBulkCleanDeleteMedia = async (selectedMsgs: ChatMessage[]) => {
    if (selectedMsgs.length === 0 || bulkPurgeMode) return;
    setBulkPurgeMode('clean');
    setBulkPurgeNotice(null);
    let cleanedCount = 0;
    let failedCount = 0;
    const cleanedIds: string[] = [];

    try {
      for (let i = 0; i < selectedMsgs.length; i += 1) {
        const mediaMsg = selectedMsgs[i];
        setBulkPurgeProgress(`Cleaning ${i + 1}/${selectedMsgs.length}...`);
        try {
          const ok = await cleanDeleteChatMediaMessage(mediaMsg);
          if (ok) {
            cleanedCount += 1;
            cleanedIds.push(mediaMsg.id);
            setLocallyCleanedMediaIds((prev) => ({
              ...prev,
              [mediaMsg.id]: true,
            }));
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }

      if (cleanedIds.length > 0) {
        const cleanedSet = new Set(cleanedIds);
        setSelectedActiveMediaIds((prev) =>
          prev.filter((id) => !cleanedSet.has(id))
        );
        await onRetryConnection().catch(() => undefined);
      }

      setBulkPurgeNotice(
        failedCount > 0
          ? `Cleaned ${cleanedCount} item(s) without strikes · ${failedCount} could not be removed.`
          : `Cleaned ${cleanedCount} media item(s) from chat & Supabase Storage (0 strikes issued).`
      );
    } finally {
      setBulkPurgeMode(null);
      setBulkPurgeProgress(null);
    }
  };

  const handleBulkDeleteAndStrikeMedia = async (
    selectedMsgs: ChatMessage[]
  ) => {
    if (selectedMsgs.length === 0 || bulkPurgeMode || !onInstantPurgeMedia) {
      return;
    }
    setBulkPurgeMode('strike');
    setBulkPurgeNotice(null);
    let removedCount = 0;
    let strikedCount = 0;
    let immuneCount = 0;
    let failedCount = 0;
    let cleanedAnyImmune = false;
    const processedIds: string[] = [];

    try {
      for (let i = 0; i < selectedMsgs.length; i += 1) {
        const mediaMsg = selectedMsgs[i];
        const isImmune = isMediaSenderSuperAdminImmune(mediaMsg.sender_id);
        setBulkPurgeProgress(
          isImmune
            ? `Cleaning immune ${i + 1}/${selectedMsgs.length}...`
            : `Purging + striking ${i + 1}/${selectedMsgs.length}...`
        );
        try {
          if (isImmune) {
            // Super Admin is permanently strike-immune: clean-delete without issuing any strike
            const ok = await cleanDeleteChatMediaMessage(mediaMsg);
            if (ok) {
              removedCount += 1;
              immuneCount += 1;
              cleanedAnyImmune = true;
              processedIds.push(mediaMsg.id);
              setLocallyCleanedMediaIds((prev) => ({
                ...prev,
                [mediaMsg.id]: true,
              }));
            } else {
              failedCount += 1;
            }
          } else {
            await onInstantPurgeMedia({
              messageId: mediaMsg.id,
              mediaPath: mediaMsg.media_path,
              mediaUrl: mediaMsg.media_url,
              senderId: mediaMsg.sender_id,
              reason: 'Super Admin Bulk Media Purge + Strike',
            });
            removedCount += 1;
            strikedCount += 1;
            processedIds.push(mediaMsg.id);
            setLocallyCleanedMediaIds((prev) => ({
              ...prev,
              [mediaMsg.id]: true,
            }));
          }
        } catch {
          failedCount += 1;
        }
      }

      if (processedIds.length > 0) {
        const doneSet = new Set(processedIds);
        setSelectedActiveMediaIds((prev) =>
          prev.filter((id) => !doneSet.has(id))
        );
      }
      if (cleanedAnyImmune) {
        await onRetryConnection().catch(() => undefined);
      }

      const parts: string[] = [`Deleted ${removedCount} item(s)`];
      if (strikedCount > 0) {
        parts.push(`${strikedCount} strike(s) issued`);
      }
      if (immuneCount > 0) {
        parts.push(`${immuneCount} Super Admin item(s) immune (0 strikes)`);
      }
      if (failedCount > 0) {
        parts.push(`${failedCount} failed`);
      }
      setBulkPurgeNotice(`${parts.join(' · ')}.`);
    } finally {
      setBulkPurgeMode(null);
      setBulkPurgeProgress(null);
    }
  };

  const handleToggleEvidence = async (log: ModerationLog) => {
    if (revealedEvidence[log.id] !== undefined) {
      setRevealedEvidence((prev) => {
        const next = { ...prev };
        delete next[log.id];
        return next;
      });
      return;
    }

    setLoadingEvidenceId(log.id);
    try {
      const linkedMsgId =
        readLocalModerationLogMeta(log.id)?.messageId ||
        extractMessageIdFromEvidencePath(log.evidence_path);
      const resolvedUrl =
        (await resolveAdminModerationEvidenceUrl({
          id: log.id,
          user_id: log.user_id,
          created_by: log.created_by,
          message_id: linkedMsgId,
          evidence_path: log.evidence_path,
          evidence_url: log.evidence_url,
          created_at: log.created_at,
        }).catch(() => null)) ??
        thumbnailUrls[log.id] ??
        readFlaggedEvidenceThumbnail(log.id, linkedMsgId)?.dataUrl ??
        null;
      setRevealedEvidence((prev) => ({
        ...prev,
        [log.id]: resolvedUrl,
      }));
      if (resolvedUrl) {
        setThumbnailUrls((prev) =>
          prev[log.id] ? prev : { ...prev, [log.id]: resolvedUrl }
        );
      }
    } finally {
      setLoadingEvidenceId(null);
    }
  };

  const activeSqlText = getSqlText(sqlType);

  const handleCopySql = async (type: SqlSnippetType) => {
    try {
      await navigator.clipboard.writeText(getSqlText(type));
      setCopiedSql(type);
      window.setTimeout(() => setCopiedSql(null), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Super Admin Dashboard"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-4xl bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0 ${
                isSuperAdminMode ? 'bg-[#15803D]' : 'bg-teal-700'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#0F2419] truncate">
                  {isSuperAdminMode
                    ? 'Super Admin Dashboard'
                    : 'Helper Admin Panel'}
                </h2>
                {isHelperAdminMode && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                    Helper Admin
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4A6355] truncate">
                {isSuperAdminMode ? (
                  <>
                    {currentUser.email} · Permanent Immunity · Helper Admins:{' '}
                    <span className="font-mono tabular-nums font-semibold text-teal-800">
                      {helperAdminCount}/{MAX_HELPER_ADMINS}
                    </span>{' '}
                    · Flags:{' '}
                    <span className="font-mono tabular-nums font-semibold text-[#15803D]">
                      {currentUser.moderation_flags_count}
                    </span>
                  </>
                ) : (
                  'Restricted Moderator · Approvals, Warnings, Cooldowns & Bans (Normal Members Only)'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSuperAdminMode && onOpenSecurityVault && (
              <button
                type="button"
                onClick={() => {
                  onOpenSecurityVault();
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  emergencyKillSwitchActive
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-[#0F2419] hover:bg-[#14532D] text-white'
                }`}
              >
                <ShieldAlert className="w-4 h-4 text-[#FDE68A] shrink-0" />
                <span className="hidden sm:inline">Security Vault</span>
                {(emergencyKillSwitchActive || intrusionLogsCount > 0) && (
                  <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-mono tabular-nums">
                    {emergencyKillSwitchActive ? 'KILL' : intrusionLogsCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={
                isSuperAdminMode
                  ? 'Close Super Admin Dashboard'
                  : 'Close Helper Admin Panel'
              }
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/50 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div
          className={`px-5 py-3 border-b border-[#E2EBE4] bg-white grid grid-cols-2 ${
            isSuperAdminMode ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
          } gap-2.5 sm:gap-3 shrink-0`}
        >
          <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2">
            <p className="text-[11px] text-[#4A6355]">
              {isSuperAdminMode ? 'Family Members' : 'Normal Members'}
            </p>
            <p className="text-lg font-semibold text-[#0F2419] font-mono tabular-nums">
              {visibleDirectoryMembers.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`rounded-xl border px-3 py-2 text-left transition-colors ${
              pendingApprovalMembers.length > 0
                ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
                : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3]'
            }`}
          >
            <p className="text-[11px] text-[#4A6355] flex items-center justify-between gap-1">
              <span>Pending Approvals</span>
              {pendingApprovalMembers.length > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              )}
            </p>
            <p
              className={`text-lg font-semibold font-mono tabular-nums ${
                pendingApprovalMembers.length > 0
                  ? 'text-amber-800'
                  : 'text-[#0F2419]'
              }`}
            >
              {pendingApprovalMembers.length}
            </p>
          </button>
          <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2">
            <p className="text-[11px] text-[#4A6355]">Pending Videos</p>
            <p className="text-lg font-semibold text-[#15803D] font-mono tabular-nums">
              {totalVideoQueueCount}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setMemberFilter('blocked');
              setActiveTab('members');
            }}
            className={`rounded-xl border px-3 py-2 text-left transition-colors ${
              blockedMembersCount > 0
                ? 'border-red-300 bg-red-50/70 hover:bg-red-50'
                : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3]'
            }`}
          >
            <p className="text-[11px] text-[#4A6355] flex items-center justify-between gap-1">
              <span>Blocked Members</span>
              {blockedMembersCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
              )}
            </p>
            <p className="text-lg font-semibold text-red-700 font-mono tabular-nums">
              {blockedMembersCount}
            </p>
          </button>
          {isSuperAdminMode && (
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 col-span-2 sm:col-span-1">
              <p className="text-[11px] text-[#4A6355]">Moderation Logs</p>
              <p className="text-lg font-semibold text-[#0F2419] font-mono tabular-nums">
                {moderationLogs.length}
              </p>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center gap-1.5 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('members')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums ${
              activeTab === 'members'
                ? 'bg-[#15803D] text-white'
                : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            Members ({visibleDirectoryMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums flex items-center gap-1.5 ${
              activeTab === 'pending'
                ? 'bg-[#15803D] text-white'
                : pendingApprovalMembers.length > 0
                  ? 'bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100/80'
                  : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <span>Pending Approvals</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums ${
                activeTab === 'pending'
                  ? pendingApprovalMembers.length > 0
                    ? 'bg-amber-400 text-[#0F2419] font-bold'
                    : 'bg-white/20 text-white'
                  : pendingApprovalMembers.length > 0
                    ? 'bg-[#15803D] text-white font-bold'
                    : 'bg-[#F2F6F3] text-[#4A6355]'
              }`}
            >
              {pendingApprovalMembers.length}
            </span>
          </button>
          {isSuperAdminMode && (
            <button
              type="button"
              onClick={() => setActiveTab('appeals')}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums flex items-center gap-1.5 ${
                activeTab === 'appeals'
                  ? 'bg-[#15803D] text-white'
                  : pendingAppealsCount > 0
                    ? 'bg-red-50 border border-red-300 text-red-900 hover:bg-red-100/80'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Appeals / Messages</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums ${
                  activeTab === 'appeals'
                    ? pendingAppealsCount > 0
                      ? 'bg-amber-400 text-[#0F2419] font-bold'
                      : 'bg-white/20 text-white'
                    : pendingAppealsCount > 0
                      ? 'bg-red-600 text-white font-bold'
                      : 'bg-[#F2F6F3] text-[#4A6355]'
                }`}
              >
                {pendingAppealsCount}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums ${
              activeTab === 'videos'
                ? 'bg-[#15803D] text-white'
                : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            5s Video Queue ({totalVideoQueueCount})
          </button>
          {isSuperAdminMode && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('broadcast')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                  activeTab === 'broadcast'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                <span>📢 Broadcast</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('activity')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 tabular-nums ${
                  activeTab === 'activity'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                <span>⚡ Activity</span>
                {(liveActiveCalls.length + liveChatActivities.length) > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                      activeTab === 'activity'
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {liveActiveCalls.length + liveChatActivities.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sos')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 tabular-nums ${
                  activeTab === 'sos'
                    ? 'bg-red-600 text-white'
                    : activeSosAlertsCount > 0
                      ? 'bg-red-50 border border-red-300 text-red-800 hover:bg-red-100'
                      : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                <span>🚨 SOS Alerts</span>
                {activeSosAlertsCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                      activeTab === 'sos'
                        ? 'bg-white text-red-700'
                        : 'bg-red-600 text-white'
                    }`}
                  >
                    {activeSosAlertsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('devices')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                  activeTab === 'devices'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Devices ({visibleDevices.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('heatmap')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'heatmap'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Heatmap
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('signal')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'signal'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Signal
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums flex items-center gap-1.5 ${
                  activeTab === 'logs'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                <span>Moderation Logs ({moderationLogs.length})</span>
                {hadithCorrectionLogsCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                      activeTab === 'logs'
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {hadithCorrectionLogsCount} Hadith
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('database')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'database'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                }`}
              >
                Database &amp; SQL
              </button>
            </>
          )}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {(() => {
            const renderMemberCard = (member: FamilyProfile) => {
              const isImmune = isProtectedSuperAdmin(member);
              const isHelper = isHelperAdminProfile(member, helperAdminIds);
              const peerBlockReq =
                peerBlockedRequestByMemberId.get(member.id) || null;
              const isBusy = busyMemberId === member.id;
              const isBlockingThis = blockingTargetId === member.id;
              const isWarningThis = warningTargetId === member.id;
              const isMenuOpen = openMenuMemberId === member.id;
              const isRestricted = isMemberRestrictedNow(member);
              const cooldownText = !member.is_permanently_blocked
                ? formatBanCooldownRemaining(member.ban_until, adminNowMs)
                : null;

              return (
                <div
                  key={member.id}
                  className={`rounded-2xl border p-4 space-y-3 overflow-visible ${
                    isImmune
                      ? 'border-[#15803D]/30 bg-[#F2F6F3]'
                      : isRestricted || peerBlockReq
                        ? 'border-red-200 bg-red-50/40'
                        : isHelper
                          ? 'border-teal-200 bg-teal-50/25'
                          : member.verification_status === 'pending'
                            ? 'border-amber-200 bg-amber-50/25'
                            : 'border-[#E2EBE4] bg-white'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={member.avatar_url}
                        name={member.full_name}
                        size="md"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-sm text-[#0F2419] truncate">
                            {member.full_name}
                          </p>
                          {isHelper && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 shrink-0">
                              Helper Admin
                            </span>
                          )}
                          {member.is_discoverable === false && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300 shrink-0">
                              <Lock className="w-2.5 h-2.5 shrink-0" />
                              Private
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#4A6355] truncate">
                          {formatMemberRelationAndTitle(member)}
                          {member.email ? ` · ${member.email}` : ''}
                          {member.phone ? ` · ${member.phone}` : ''}
                        </p>
                        <p className="text-xs tabular-nums">
                          <span
                            className={`font-medium ${
                              isImmune ||
                              member.verification_status === 'verified'
                                ? 'text-[#15803D]'
                                : member.verification_status === 'rejected'
                                  ? 'text-red-700'
                                  : 'text-[#B48327]'
                            }`}
                          >
                            {isImmune
                              ? 'Super Admin · Verified & Immune'
                              : member.verification_status === 'verified'
                                ? 'Verified'
                                : member.verification_status ===
                                    'video_submitted'
                                  ? '5s Video Submitted'
                                  : member.verification_status === 'rejected'
                                    ? 'Rejected'
                                    : 'Pending Approval'}
                          </span>
                          <span className="text-[#4A6355]"> · </span>
                          <span
                            className={
                              member.is_blocked || peerBlockReq
                                ? 'text-red-700 font-semibold'
                                : 'text-[#4A6355]'
                            }
                          >
                            {member.is_permanently_blocked
                              ? 'Permanently Blocked'
                              : cooldownText
                                ? `Banned (${cooldownText} left)`
                                : member.is_blocked
                                  ? `Blocked (${member.block_reason || 'Safety moderation'})`
                                  : peerBlockReq
                                    ? peerBlockReq.status === 'blocked'
                                      ? '1-to-1 Chat Blocked'
                                      : '1-to-1 Request Declined'
                                    : 'Active'}
                          </span>
                          <span className="text-[#4A6355]">
                            {' '}
                            · Strikes:{' '}
                            <span className="font-mono font-semibold text-[#0F2419]">
                              {member.moderation_flags_count}/5
                            </span>
                          </span>
                        </p>
                        {member.admin_warning_message && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-1">
                            Active Warning: {member.admin_warning_message}
                          </p>
                        )}
                      </div>
                    </div>

                    {isImmune ? (
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14532D] shrink-0">
                        <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                        <span>Protected Account</span>
                      </div>
                    ) : (
                      <div
                        data-member-action-menu
                        className="relative flex flex-wrap items-center justify-end gap-1.5 shrink-0"
                      >
                        {member.verification_status !== 'verified' &&
                          onRequestMemberVideoVerification && (() => {
                            const hasVideoRequested =
                              Boolean(requestedVideoMemberIds[member.id]) ||
                              Boolean(member.video_verification_requested_at) ||
                              Boolean(
                                member.admin_warning_message?.startsWith(
                                  '[5S_VIDEO_REQUEST]'
                                )
                              );
                            const hasSubmittedVideo = Boolean(
                              member.verification_video_url ||
                                latestUnexpiredVideoByUser.get(member.id)
                            );
                            const disableReqBtn =
                              isBusy || (hasVideoRequested && !hasSubmittedVideo);
                            return (
                              <button
                                type="button"
                                disabled={disableReqBtn}
                                onClick={async () => {
                                  setBusyMemberId(member.id);
                                  await onRequestMemberVideoVerification(member.id);
                                  setBusyMemberId(null);
                                }}
                                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-75 ${
                                  hasVideoRequested && !hasSubmittedVideo
                                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                                    : 'border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#E5EFE7] text-[#14532D]'
                                }`}
                              >
                                <Video className="w-3.5 h-3.5 shrink-0" />
                                {hasVideoRequested && !hasSubmittedVideo
                                  ? 'Video Requested ✓'
                                  : 'Request 5s Live Video'}
                              </button>
                            );
                          })()}

                        {member.verification_status !== 'verified' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyMemberId(member.id);
                              await onReviewProfile(member.id, true);
                              setBusyMemberId(null);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        )}

                        {member.verification_status !== 'rejected' &&
                          member.verification_status !== 'verified' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyMemberId(member.id);
                                await onReviewProfile(member.id, false);
                                setBusyMemberId(null);
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          )}

                        {isRestricted && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyMemberId(member.id);
                              await onUnblockMember(member.id);
                              setBusyMemberId(null);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Unlock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isBusy
                                ? 'Unblocking...'
                                : 'Unblock / Lift Cooldown & Reset Strikes'}
                            </span>
                          </button>
                        )}

                        {/* Clean Horizontal 3-Dot (•••) Action Button */}
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          aria-label={`Actions for ${member.full_name}`}
                          onClick={() =>
                            setOpenMenuMemberId(isMenuOpen ? null : member.id)
                          }
                          className={`min-h-[38px] min-w-[42px] px-2.5 py-1.5 rounded-xl border text-[#0F2419] flex items-center justify-center transition-colors disabled:opacity-50 ${
                            isMenuOpen
                              ? 'border-[#15803D] bg-[#F2F6F3]'
                              : 'border-[#E2EBE4] bg-white hover:bg-[#FAFBF9]'
                          }`}
                        >
                          <MoreHorizontal className="w-4 h-4 text-[#14532D]" />
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            aria-label={`Member actions for ${member.full_name}`}
                            className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl border border-[#E2EBE4] bg-white shadow-xl py-1.5 z-30"
                          >
                            {member.verification_status !== 'verified' && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isBusy}
                                onClick={async () => {
                                  setOpenMenuMemberId(null);
                                  setBusyMemberId(member.id);
                                  await onReviewProfile(member.id, true);
                                  setBusyMemberId(null);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-semibold text-[#15803D] hover:bg-[#F2F6F3] flex items-center gap-2 disabled:opacity-45"
                              >
                                <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                <span>Approve Member</span>
                              </button>
                            )}

                            {isSuperAdminMode && onToggleHelperAdminRole && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={
                                  isBusy ||
                                  (!isHelper &&
                                    helperAdminCount >= MAX_HELPER_ADMINS)
                                }
                                onClick={async () => {
                                  setOpenMenuMemberId(null);
                                  setBusyMemberId(member.id);
                                  await onToggleHelperAdminRole(
                                    member.id,
                                    !isHelper
                                  );
                                  setBusyMemberId(null);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 hover:bg-teal-50/70 text-teal-800 disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <span className="flex items-center gap-2">
                                  {isHelper ? (
                                    <>
                                      <UserMinus className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                      <span>Make Normal User</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                      <span>Make Helper Admin</span>
                                    </>
                                  )}
                                </span>
                                {!isHelper &&
                                  helperAdminCount >= MAX_HELPER_ADMINS && (
                                    <span className="text-[10px] font-mono text-[#4A6355]">
                                      2/2 max
                                    </span>
                                  )}
                              </button>
                            )}

                            <button
                              type="button"
                              role="menuitem"
                              disabled={isBusy}
                              onClick={() => {
                                setOpenMenuMemberId(null);
                                setWarningTargetId(
                                  isWarningThis ? null : member.id
                                );
                                setBlockingTargetId(null);
                              }}
                              className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-medium text-amber-900 hover:bg-amber-50 flex items-center gap-2"
                            >
                              <MessageSquareWarning className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>Warn</span>
                            </button>

                            {!isRestricted && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isBusy}
                                onClick={() => {
                                  setOpenMenuMemberId(null);
                                  setBlockingMode('cooldown');
                                  setBlockingTargetId(member.id);
                                  setWarningTargetId(null);
                                  setBlockReasonDraft(
                                    'Safety guideline violation'
                                  );
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-medium text-[#0F2419] hover:bg-[#FAFBF9] flex items-center gap-2"
                              >
                                <Clock className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                                <span>Cooldown</span>
                              </button>
                            )}

                            {peerBlockReq && onUnblockChatConnection && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isBusy}
                                onClick={async () => {
                                  setOpenMenuMemberId(null);
                                  setBusyMemberId(member.id);
                                  await onUnblockChatConnection(peerBlockReq);
                                  setBusyMemberId(null);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-medium text-[#14532D] hover:bg-[#F2F6F3] flex items-center gap-2"
                              >
                                <RotateCcw className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                <span>Unblock Contact / Restore Chat</span>
                              </button>
                            )}

                            {isRestricted ? (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isBusy}
                                onClick={async () => {
                                  setOpenMenuMemberId(null);
                                  setBusyMemberId(member.id);
                                  await onUnblockMember(member.id);
                                  setBusyMemberId(null);
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-semibold text-[#14532D] hover:bg-[#F2F6F3] flex items-center gap-2"
                              >
                                <Unlock className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                <span>Unblock / Lift Cooldown &amp; Reset Strikes</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isBusy}
                                onClick={() => {
                                  setOpenMenuMemberId(null);
                                  setBlockingMode('ban');
                                  setBlockingTargetId(member.id);
                                  setWarningTargetId(null);
                                  setBlockReasonDraft(
                                    'Safety guideline violation'
                                  );
                                }}
                                className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-medium text-red-700 hover:bg-red-50 flex items-center gap-2"
                              >
                                <Ban className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                <span>Ban</span>
                              </button>
                            )}

                            {isSuperAdminMode && (
                              <>
                                <div className="my-1 border-t border-[#E2EBE4]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setOpenMenuMemberId(null);
                                    setBlockingTargetId(null);
                                    setWarningTargetId(null);
                                    setDeleteConfirmNote('');
                                    setDeleteModalMember(member);
                                  }}
                                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-2"
                                >
                                  <UserX className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                  <span>Delete Account</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {isSuperAdminMode && onToggleMemberVideoUpload && (
                    <div className="pt-2.5 border-t border-[#E2EBE4]/80 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F2419] flex items-center gap-1.5">
                          <Video className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                          <span>Allow Video Upload</span>
                        </p>
                        <p className="text-[11px] text-[#4A6355]">
                          {member.can_upload_video
                            ? 'Enabled · Chat videos auto-delete after 24h'
                            : 'Disabled (default) · Saves family storage'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(member.can_upload_video)}
                        aria-label={`Allow Video Upload for ${member.full_name}`}
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyMemberId(member.id);
                          await onToggleMemberVideoUpload(
                            member.id,
                            !Boolean(member.can_upload_video)
                          );
                          setBusyMemberId(null);
                        }}
                        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus:outline-none disabled:opacity-50 ${
                          member.can_upload_video
                            ? 'bg-[#15803D] border-[#15803D]'
                            : 'bg-[#E2EBE4] border-[#CBD8CF]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                            member.can_upload_video
                              ? 'translate-x-6'
                              : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  )}

                  {isWarningThis && !isImmune && (
                    <div className="pt-3 border-t border-[#E2EBE4] space-y-2">
                      <input
                        type="text"
                        value={warningDraft}
                        onChange={(e) => setWarningDraft(e.target.value)}
                        placeholder="Custom warning banner message..."
                        className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 bg-amber-50/50 text-xs text-[#0F2419] focus:outline-none focus:border-amber-600"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || !warningDraft.trim()}
                          onClick={async () => {
                            setBusyMemberId(member.id);
                            await onSendCustomWarning(
                              member.id,
                              warningDraft.trim()
                            );
                            setWarningTargetId(null);
                            setBusyMemberId(null);
                          }}
                          className="min-h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          Send Custom Warning Banner
                        </button>
                        <button
                          type="button"
                          onClick={() => setWarningTargetId(null)}
                          className="min-h-[38px] px-3 rounded-xl border border-[#E2EBE4] bg-white text-xs font-medium text-[#4A6355]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {isBlockingThis && !isImmune && (
                    <div className="pt-3 border-t border-[#E2EBE4] space-y-2">
                      <input
                        type="text"
                        value={blockReasonDraft}
                        onChange={(e) => setBlockReasonDraft(e.target.value)}
                        placeholder={
                          blockingMode === 'cooldown'
                            ? 'Reason for cooldown...'
                            : 'Reason for permanent ban...'
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-red-500"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {blockingMode === 'cooldown' ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyMemberId(member.id);
                                await onApplyCooldownOrBan(
                                  member.id,
                                  '24h',
                                  blockReasonDraft.trim()
                                );
                                setBlockingTargetId(null);
                                setBusyMemberId(null);
                              }}
                              className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                            >
                              24h Cooldown
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyMemberId(member.id);
                                await onApplyCooldownOrBan(
                                  member.id,
                                  '7d',
                                  blockReasonDraft.trim()
                                );
                                setBlockingTargetId(null);
                                setBusyMemberId(null);
                              }}
                              className="min-h-[38px] px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                            >
                              7-Day Cooldown
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyMemberId(member.id);
                              await onApplyCooldownOrBan(
                                member.id,
                                'permanent',
                                blockReasonDraft.trim()
                              );
                              setBlockingTargetId(null);
                              setBusyMemberId(null);
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                          >
                            Confirm Permanent Ban
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setBlockingTargetId(null)}
                          className="min-h-[38px] px-3 rounded-xl border border-[#E2EBE4] bg-white text-xs font-medium text-[#4A6355]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            };

            return (
              <>
                {/* TAB 1: MEMBERS MANAGEMENT */}
                {activeTab === 'members' && (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          placeholder="Search members by name, email, phone, or relation..."
                          className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                        />
                      </div>

                      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2F6F3] border border-[#E2EBE4] shrink-0">
                        <button
                          type="button"
                          onClick={() => setMemberFilter('all')}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors tabular-nums ${
                            memberFilter === 'all'
                              ? 'bg-white text-[#0F2419] shadow-2xs'
                              : 'text-[#4A6355] hover:text-[#0F2419]'
                          }`}
                        >
                          All ({visibleDirectoryMembers.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setMemberFilter('blocked')}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors tabular-nums ${
                            memberFilter === 'blocked'
                              ? 'bg-red-600 text-white shadow-2xs'
                              : 'text-red-700 hover:bg-red-50'
                          }`}
                        >
                          Blocked ({blockedMembersCount})
                        </button>
                      </div>
                    </div>

                    {filteredMembers.length === 0 ? (
                      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-1.5">
                        <p className="font-serif text-base font-semibold text-[#0F2419]">
                          {memberFilter === 'blocked'
                            ? 'No Blocked or Declined Members'
                            : 'No Matching Members'}
                        </p>
                        <p className="text-xs text-[#4A6355]">
                          {memberFilter === 'blocked'
                            ? 'All family accounts and 1-to-1 chat connections are currently active.'
                            : 'Try adjusting your search query or switching back to All members.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {filteredMembers.map(renderMemberCard)}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 1C: APPEALS / MESSAGES INBOX (SUPER ADMIN ONLY) */}
                {isSuperAdminMode && activeTab === 'appeals' && (() => {
                  const visibleAppeals =
                    appealsFilter === 'pending'
                      ? appealEntries.filter((e) => e.status === 'pending')
                      : appealEntries;
                  return (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div>
                          <h3 className="font-serif text-base font-semibold text-[#0F2419]">
                            Member Appeals &amp; Maafinama Inbox
                          </h3>
                          <p className="text-xs text-[#4A6355]">
                            Review appeals from cooldown or banned members, send
                            a live reply, unblock &amp; reset strikes, or reject.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2F6F3] border border-[#E2EBE4]">
                            <button
                              type="button"
                              onClick={() => setAppealsFilter('pending')}
                              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold tabular-nums ${
                                appealsFilter === 'pending'
                                  ? 'bg-red-600 text-white shadow-2xs'
                                  : 'text-[#4A6355] hover:text-[#0F2419]'
                              }`}
                            >
                              Pending ({pendingAppealsCount})
                            </button>
                            <button
                              type="button"
                              onClick={() => setAppealsFilter('all')}
                              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold tabular-nums ${
                                appealsFilter === 'all'
                                  ? 'bg-white text-[#0F2419] shadow-2xs'
                                  : 'text-[#4A6355] hover:text-[#0F2419]'
                              }`}
                            >
                              All ({appealEntries.length})
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onRetryConnection()}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Refresh
                          </button>
                        </div>
                      </div>

                      {appealActionNotice && (
                        <div className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#14532D]">
                          <span>{appealActionNotice}</span>
                          <button
                            type="button"
                            onClick={() => setAppealActionNotice(null)}
                            aria-label="Dismiss notice"
                            className="text-[#4A6355] hover:text-[#0F2419]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {visibleAppeals.length === 0 ? (
                        <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-2">
                          <MessageSquare className="w-8 h-8 text-[#15803D] mx-auto" />
                          <p className="font-serif text-base font-semibold text-[#0F2419]">
                            {appealsFilter === 'pending'
                              ? 'No Pending Appeals'
                              : 'No Appeals Received Yet'}
                          </p>
                          <p className="text-xs text-[#4A6355]">
                            When a member on cooldown or permanent ban submits an
                            appeal / maafinama, it will appear here in real time.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {visibleAppeals.map((entry) => {
                            const { log, status, latestReplyText, latestReplyAt } =
                              entry;
                            const memberProf =
                              profiles.find((p) => p.id === log.user_id) || null;
                            const memberCooldown =
                              memberProf && !memberProf.is_permanently_blocked
                                ? formatBanCooldownRemaining(
                                    memberProf.ban_until,
                                    adminNowMs
                                  )
                                : null;
                            const memberStillRestricted = memberProf
                              ? isMemberRestrictedNow(memberProf)
                              : false;
                            const isBusyAppeal = busyAppealId === log.id;
                            const replyDraft = appealReplyDrafts[log.id] ?? '';

                            return (
                              <div
                                key={log.id}
                                className={`rounded-2xl border p-4 space-y-3 ${
                                  status === 'pending'
                                    ? 'border-red-200 bg-red-50/35'
                                    : status === 'approved'
                                      ? 'border-[#15803D]/30 bg-[#F2F6F3]/60'
                                      : status === 'rejected'
                                        ? 'border-amber-200 bg-amber-50/35'
                                        : 'border-[#E2EBE4] bg-white'
                                }`}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2.5">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <Avatar
                                      src={memberProf?.avatar_url}
                                      name={
                                        memberProf?.full_name ||
                                        log.user_name ||
                                        'Member'
                                      }
                                      size="md"
                                    />
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p className="text-sm font-semibold text-[#0F2419] truncate">
                                          {memberProf?.full_name ||
                                            log.user_name ||
                                            'Family Member'}
                                        </p>
                                        <span
                                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                            status === 'pending'
                                              ? 'bg-red-100 text-red-800 border-red-200'
                                              : status === 'approved'
                                                ? 'bg-[#DCFCE7] text-[#14532D] border-[#15803D]/30'
                                                : status === 'rejected'
                                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                                  : 'bg-sky-50 text-sky-900 border-sky-200'
                                          }`}
                                        >
                                          {status === 'pending'
                                            ? 'Pending Review'
                                            : status === 'approved'
                                              ? 'Approved & Unblocked'
                                              : status === 'rejected'
                                                ? 'Rejected'
                                                : 'Replied'}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-[#4A6355] truncate">
                                        {memberProf?.email || log.user_email || ''}
                                        {memberProf?.phone
                                          ? ` · ${memberProf.phone}`
                                          : ''}
                                      </p>
                                      <p className="text-[11px] tabular-nums">
                                        <span
                                          className={
                                            memberStillRestricted
                                              ? 'font-semibold text-red-700'
                                              : 'font-medium text-[#15803D]'
                                          }
                                        >
                                          {memberProf?.is_permanently_blocked
                                            ? 'Permanently Blocked'
                                            : memberCooldown
                                              ? `Cooldown (${memberCooldown} left)`
                                              : memberProf?.is_blocked
                                                ? 'Restricted / Blocked'
                                                : 'Active'}
                                        </span>
                                        <span className="text-[#4A6355]">
                                          {' '}
                                          · Strikes:{' '}
                                          <span className="font-mono font-semibold text-[#0F2419]">
                                            {memberProf?.moderation_flags_count ??
                                              log.strike_number ??
                                              0}
                                            /5
                                          </span>
                                        </span>
                                      </p>
                                    </div>
                                  </div>
                                  <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                                    {new Date(log.created_at).toLocaleString()}
                                  </span>
                                </div>

                                <div className="rounded-xl border border-[#E2EBE4] bg-white p-3 space-y-1">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#4A6355]">
                                    Member&apos;s Appeal / Maafinama
                                  </p>
                                  <p className="text-xs sm:text-sm text-[#0F2419] leading-relaxed break-words">
                                    &ldquo;{log.flagged_content || 'No text provided.'}&rdquo;
                                  </p>
                                </div>

                                {latestReplyText && (
                                  <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3 py-2 text-xs text-[#14532D] space-y-0.5">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide">
                                      Last Super Admin Response
                                      {latestReplyAt
                                        ? ` · ${new Date(latestReplyAt).toLocaleString()}`
                                        : ''}
                                    </p>
                                    <p className="break-words">{latestReplyText}</p>
                                  </div>
                                )}

                                <div className="space-y-2 pt-0.5">
                                  <input
                                    type="text"
                                    maxLength={500}
                                    value={replyDraft}
                                    disabled={isBusyAppeal}
                                    onChange={(e) =>
                                      setAppealReplyDrafts((prev) => ({
                                        ...prev,
                                        [log.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Reply ya decision note likhein (user ke lock card par live dikhega)..."
                                    aria-label={`Reply to appeal from ${log.user_name || 'member'}`}
                                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                                  />
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusyAppeal || !replyDraft.trim()}
                                      onClick={() =>
                                        void handleResolveAppeal(log, 'reply')
                                      }
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      {isBusyAppeal ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Send className="w-3.5 h-3.5" />
                                      )}
                                      Send Reply
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyAppeal}
                                      onClick={() =>
                                        void handleResolveAppeal(log, 'approve')
                                      }
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      <Unlock className="w-3.5 h-3.5" />
                                      Unblock &amp; Reset Strikes
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyAppeal}
                                      onClick={() =>
                                        void handleResolveAppeal(log, 'reject')
                                      }
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* TAB 1B: DEDICATED PENDING APPROVALS */}
                {activeTab === 'pending' && (
                  <div className="space-y-4">
                    {pendingApprovalMembers.length === 0 ? (
                      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-2">
                        <UserCheck className="w-8 h-8 text-[#15803D] mx-auto" />
                        <p className="font-serif text-base font-semibold text-[#0F2419]">
                          No Pending Approvals
                        </p>
                        <p className="text-xs text-[#4A6355]">
                          All new family member signups have been reviewed.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950">
                          <span className="font-medium">
                            New signups awaiting approval ({pendingApprovalMembers.length})
                          </span>
                          <span className="text-[11px] text-amber-800">
                            Logged under {isSuperAdminMode ? 'Super Admin' : 'Helper Admin'}
                          </span>
                        </div>
                        {pendingApprovalMembers.map(renderMemberCard)}
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}

          {/* TAB 2: 5-SECOND VIDEO VERIFICATION REVIEW QUEUE */}
          {activeTab === 'videos' && (
            <div className="space-y-4">
              {totalVideoQueueCount === 0 ? (
                <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-2">
                  <Video className="w-8 h-8 text-[#15803D] mx-auto" />
                  <p className="font-serif text-base font-semibold text-[#0F2419]">
                    No Pending Verification Videos
                  </p>
                  <p className="text-xs text-[#4A6355]">
                    All submitted 5-second live selfie videos have been reviewed.
                  </p>
                </div>
              ) : (
                <>
                  {pendingReviewMembers.map((member) => {
                    const fallbackRecord = latestUnexpiredVideoByUser.get(member.id);
                    const effectiveVideoUrl =
                      member.verification_video_url ||
                      fallbackRecord?.video_url ||
                      null;
                    const effectiveExpiresAt =
                      member.verification_expires_at ||
                      fallbackRecord?.expires_at ||
                      null;
                    const ttlText = formatRemaining24h(effectiveExpiresAt);
                    const isExpired =
                      effectiveExpiresAt &&
                      new Date(effectiveExpiresAt).getTime() <= Date.now();
                    return (
                      <div
                        key={member.id}
                        className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-3"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar
                            src={member.avatar_url}
                            name={member.full_name}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-sm text-[#0F2419] truncate">
                              {member.full_name}
                            </p>
                            <p className="text-xs text-[#4A6355] truncate">
                              {formatMemberRelationAndTitle(member)}
                              {member.email ? ` · ${member.email}` : ''}
                              {member.phone ? ` · ${member.phone}` : ''}
                            </p>
                          </div>
                        </div>

                        {effectiveVideoUrl && !isExpired ? (
                          <div className="space-y-1.5">
                            <VerificationVideoPlayer
                              src={effectiveVideoUrl}
                              className="w-full max-h-60 rounded-xl bg-black object-cover"
                            />
                            {ttlText && (
                              <p className="text-[11px] font-mono text-[#4A6355] tabular-nums flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                                {ttlText}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-[#4A6355] bg-[#FAFBF9] border border-[#E2EBE4] rounded-xl px-3.5 py-2.5">
                            No active 5-second live video uploaded yet (awaiting
                            user capture).
                          </p>
                        )}

                        <div className="flex flex-wrap sm:grid sm:grid-cols-3 gap-2">
                          {onRequestMemberVideoVerification && (() => {
                            const hasVideoRequested =
                              Boolean(requestedVideoMemberIds[member.id]) ||
                              Boolean(member.video_verification_requested_at) ||
                              Boolean(
                                member.admin_warning_message?.startsWith(
                                  '[5S_VIDEO_REQUEST]'
                                )
                              );
                            const hasActiveClip = Boolean(
                              effectiveVideoUrl && !isExpired
                            );
                            return (
                              <button
                                type="button"
                                disabled={
                                  busyMemberId === member.id ||
                                  (hasVideoRequested && !hasActiveClip)
                                }
                                onClick={async () => {
                                  setBusyMemberId(member.id);
                                  await onRequestMemberVideoVerification(member.id);
                                  setBusyMemberId(null);
                                }}
                                className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-75 ${
                                  hasVideoRequested && !hasActiveClip
                                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                                    : 'border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#E5EFE7] text-[#14532D]'
                                }`}
                              >
                                <Video className="w-4 h-4 shrink-0" />
                                <span className="truncate">
                                  {hasVideoRequested && !hasActiveClip
                                    ? 'Video Requested ✓'
                                    : hasActiveClip
                                      ? 'Request New 5s Video'
                                      : 'Request 5s Live Video'}
                                </span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            disabled={busyMemberId === member.id}
                            onClick={async () => {
                              setBusyMemberId(member.id);
                              await onReviewProfile(member.id, true);
                              setBusyMemberId(null);
                            }}
                            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            <Check className="w-4 h-4" />
                            Approve Member
                          </button>
                          <button
                            type="button"
                            disabled={busyMemberId === member.id}
                            onClick={async () => {
                              setBusyMemberId(member.id);
                              await onReviewProfile(member.id, false);
                              setBusyMemberId(null);
                            }}
                            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            <X className="w-4 h-4" />
                            Reject
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {untrustedNewDeviceClips.length > 0 && (
                    <div className="pt-2 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 px-1">
                        New / Untrusted Device 5s Security Checks (
                        {untrustedNewDeviceClips.length})
                      </p>
                      {untrustedNewDeviceClips.map((item) => {
                        const ttlText = formatRemaining24h(item.expiresAt);
                        const devInfo = resolveDeviceDisplayInfo(item.device);
                        return (
                          <div
                            key={`new-dev-clip-${item.device.id}`}
                            className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-3 min-w-0">
                                <Avatar
                                  src={item.owner?.avatar_url}
                                  name={item.owner?.full_name || 'Member'}
                                  size="md"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-sm text-[#0F2419] truncate">
                                    {item.owner?.full_name || 'Family Member'}
                                  </p>
                                  <p className="text-xs text-[#4A6355] truncate">
                                    {devInfo.listLabel} · {item.device.browser} ·{' '}
                                    {item.device.os}
                                    {item.device.ip_address
                                      ? ` · ${item.device.ip_address}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold uppercase shrink-0">
                                New Device
                              </span>
                            </div>

                            {item.videoUrl && item.videoUrl.trim() ? (
                              <div className="space-y-1.5">
                                <VerificationVideoPlayer
                                  src={item.videoUrl}
                                  className="w-full max-h-60 rounded-xl bg-black object-cover"
                                />
                                {ttlText && (
                                  <p className="text-[11px] font-mono text-[#4A6355] tabular-nums flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                                    {ttlText}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-amber-900 bg-white border border-amber-200 rounded-xl px-3.5 py-2.5">
                                Awaiting 5-second live verification video from this new device.
                              </p>
                            )}

                            {onUpdateDeviceSecurity && (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={busyDeviceAction !== null}
                                  onClick={async () => {
                                    setBusyDeviceAction('toggle_trust');
                                    try {
                                      await onUpdateDeviceSecurity(
                                        item.device.id,
                                        'toggle_trust'
                                      );
                                    } finally {
                                      setBusyDeviceAction(null);
                                    }
                                  }}
                                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  <Check className="w-4 h-4" />
                                  Trust New Device
                                </button>
                                <button
                                  type="button"
                                  disabled={busyDeviceAction !== null}
                                  onClick={async () => {
                                    setBusyDeviceAction('force_logout');
                                    try {
                                      await onUpdateDeviceSecurity(
                                        item.device.id,
                                        'force_logout'
                                      );
                                    } finally {
                                      setBusyDeviceAction(null);
                                    }
                                  }}
                                  className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  <LogOut className="w-4 h-4" />
                                  Logout This Device
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activeRequestVideoClips.length > 0 && (
                    <div className="pt-2 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#4A6355] px-1">
                        1-to-1 Chat Request 5s Verification Clips (
                        {activeRequestVideoClips.length})
                      </p>
                      {activeRequestVideoClips.map((clip) => {
                        const ttlText = formatRemaining24h(clip.expiresAt);
                        return (
                          <div
                            key={clip.id}
                            className="rounded-2xl border border-[#15803D]/25 bg-[#FAFBF9] p-4 space-y-3"
                          >
                            <div className="flex items-center gap-3">
                              <Avatar
                                src={clip.senderProfile?.avatar_url}
                                name={
                                  clip.senderProfile?.full_name || 'Family Member'
                                }
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold text-sm text-[#0F2419] truncate">
                                  {clip.senderProfile?.full_name ||
                                    'Family Member'}
                                  {clip.receiverName
                                    ? ` → ${clip.receiverName}`
                                    : ''}
                                </p>
                                <p className="text-[11px] text-[#4A6355]">
                                  Submitted{' '}
                                  {new Date(clip.createdAt).toLocaleString()}
                                </p>
                              </div>
                            </div>
                            <VerificationVideoPlayer
                              src={clip.videoUrl}
                              className="w-full max-h-60 rounded-xl bg-black object-cover"
                            />
                            {ttlText && (
                              <p className="text-[11px] font-mono text-[#4A6355] tabular-nums flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-[#15803D]" />
                                {ttlText}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: MODERATION & BYPASSED TEST LOGS (STRICTLY SUPER ADMIN ONLY) */}
          {isSuperAdminMode && activeTab === 'logs' && (
            <div className="space-y-4">
              {/* Super Admin Immunity Test Trigger */}
              <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                  <div className="text-xs text-[#14532D] space-y-1">
                    <p className="font-semibold">
                      Super Admin AI Moderation Test Bypass (Immunity Active)
                    </p>
                    <p className="text-[#2E523A] leading-relaxed">
                      When <span className="font-mono">{currentUser.email}</span>{' '}
                      triggers any safety or AI moderation rule, your account is
                      never blocked. The flag counter increments and logs here for
                      testing visibility.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={testModerationText}
                    onChange={(e) => setTestModerationText(e.target.value)}
                    placeholder="Enter text with [test-moderation]..."
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                  />
                  <button
                    type="button"
                    disabled={runningTest || !testModerationText.trim()}
                    onClick={async () => {
                      setRunningTest(true);
                      await onRunTestModeration(testModerationText);
                      setRunningTest(false);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {runningTest
                      ? 'Testing...'
                      : 'Simulate Safety Rule Trigger'}
                  </button>
                  {onScanExistingPhotos && (
                    <button
                      type="button"
                      disabled={scanningExistingPhotos}
                      onClick={async () => {
                        setScanningExistingPhotos(true);
                        setScanProgressLabel('Preparing scan...');
                        try {
                          await onScanExistingPhotos((scanned, total) => {
                            setScanProgressLabel(
                              `Scanning ${scanned}/${total} photos...`
                            );
                          });
                        } finally {
                          setScanningExistingPhotos(false);
                          setScanProgressLabel(null);
                        }
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                    >
                      <ScanSearch
                        className={`w-4 h-4 shrink-0 ${
                          scanningExistingPhotos ? 'animate-pulse' : ''
                        }`}
                      />
                      {scanningExistingPhotos
                        ? scanProgressLabel || 'Scanning photos...'
                        : 'Scan Existing Chat Photos Now'}
                    </button>
                  )}
                  {onInstantPurgeMedia && (() => {
                    const activeMediaCount = (chatMessages || []).filter(
                      (m) =>
                        Boolean(m.media_url) &&
                        !isDeletedMessage(m) &&
                        !m._isUploading &&
                        !locallyCleanedMediaIds[m.id]
                    ).length;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          setShowActiveMediaPurge((prev) => {
                            const next = !prev;
                            if (!next) {
                              setSelectedActiveMediaIds([]);
                            }
                            return next;
                          })
                        }
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5 border ${
                          showActiveMediaPurge
                            ? 'bg-red-700 text-white border-red-700'
                            : 'bg-red-50 hover:bg-red-100 text-red-800 border-red-200'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        Instant Purge ({activeMediaCount})
                      </button>
                    );
                  })()}
                </div>
                {onInstantPurgeMedia && showActiveMediaPurge && (() => {
                  const activeMediaMsgs = (chatMessages || [])
                    .filter(
                      (m) =>
                        Boolean(m.media_url) &&
                        !isDeletedMessage(m) &&
                        !m._isUploading &&
                        !locallyCleanedMediaIds[m.id]
                    )
                    .sort(
                      (a, b) =>
                        new Date(b.created_at).getTime() -
                        new Date(a.created_at).getTime()
                    )
                    .slice(0, 50);

                  const selectedIdSet = new Set(selectedActiveMediaIds);
                  const visibleSelectedMsgs = activeMediaMsgs.filter((m) =>
                    selectedIdSet.has(m.id)
                  );
                  const selectedCount = visibleSelectedMsgs.length;
                  const allVisibleSelected =
                    activeMediaMsgs.length > 0 &&
                    selectedCount === activeMediaMsgs.length;
                  const someVisibleSelected =
                    selectedCount > 0 && !allVisibleSelected;
                  const selectedImmuneCount = visibleSelectedMsgs.filter((m) =>
                    isMediaSenderSuperAdminImmune(m.sender_id)
                  ).length;
                  const selectedStrikeableCount =
                    selectedCount - selectedImmuneCount;
                  const isBulkBusy = bulkPurgeMode !== null;

                  const toggleSelectAllVisible = () => {
                    if (isBulkBusy) return;
                    if (allVisibleSelected) {
                      setSelectedActiveMediaIds([]);
                    } else {
                      setSelectedActiveMediaIds(
                        activeMediaMsgs.map((m) => m.id)
                      );
                    }
                  };

                  const toggleSelectMediaId = (id: string) => {
                    if (isBulkBusy) return;
                    setSelectedActiveMediaIds((prev) =>
                      prev.includes(id)
                        ? prev.filter((item) => item !== id)
                        : [...prev, id]
                    );
                  };

                  return (
                    <div className="mt-3 rounded-xl border border-red-200 bg-red-50/50 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-red-900 block">
                            Active Chat Media · 1-Tap Delete + Strike
                          </span>
                          <span className="text-[11px] text-red-700">
                            Deletes from chat &amp; Supabase Storage immediately
                          </span>
                        </div>
                        {activeMediaMsgs.length > 0 && (
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-[#0F2419] cursor-pointer select-none min-h-[34px]">
                              <input
                                type="checkbox"
                                checked={allVisibleSelected}
                                ref={(el) => {
                                  if (el) {
                                    el.indeterminate = someVisibleSelected;
                                  }
                                }}
                                disabled={isBulkBusy}
                                onChange={toggleSelectAllVisible}
                                aria-label="Select all active chat media"
                                className="w-4 h-4 rounded accent-red-700 cursor-pointer"
                              />
                              <span>Select All</span>
                              <span className="text-[10px] font-mono text-[#4A6355]">
                                ({selectedCount}/{activeMediaMsgs.length})
                              </span>
                            </label>
                            {selectedCount > 0 && !isBulkBusy && (
                              <button
                                type="button"
                                onClick={() => setSelectedActiveMediaIds([])}
                                className="text-[11px] font-medium text-red-800 hover:underline px-1"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {selectedCount > 0 && (
                        <div className="rounded-lg border border-red-200 bg-white p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBulkBusy}
                              onClick={() =>
                                handleBulkCleanDeleteMedia(visibleSelectedMsgs)
                              }
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                            >
                              {bulkPurgeMode === 'clean' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              )}
                              {bulkPurgeMode === 'clean'
                                ? bulkPurgeProgress || 'Cleaning...'
                                : `Delete Selected (Clean Only) · ${selectedCount}`}
                            </button>
                            <button
                              type="button"
                              disabled={isBulkBusy}
                              onClick={() =>
                                handleBulkDeleteAndStrikeMedia(
                                  visibleSelectedMsgs
                                )
                              }
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                            >
                              {bulkPurgeMode === 'strike' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              )}
                              {bulkPurgeMode === 'strike'
                                ? bulkPurgeProgress || 'Purging + Striking...'
                                : `Delete + Strike Selected · ${selectedCount}`}
                            </button>
                          </div>
                          {selectedImmuneCount > 0 && (
                            <p className="text-[11px] text-[#14532D] inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                              {selectedImmuneCount} Super Admin item(s) are
                              strike-immune (will clean-delete only);{' '}
                              {selectedStrikeableCount} member item(s) eligible
                              for strike.
                            </p>
                          )}
                        </div>
                      )}

                      {bulkPurgeNotice && (
                        <div className="rounded-lg border border-[#15803D]/30 bg-[#F2F6F3] px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] font-medium text-[#14532D]">
                          <span>{bulkPurgeNotice}</span>
                          <button
                            type="button"
                            onClick={() => setBulkPurgeNotice(null)}
                            aria-label="Dismiss bulk delete notice"
                            className="text-[#4A6355] hover:text-[#0F2419] p-0.5 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {activeMediaMsgs.length === 0 ? (
                        <p className="text-xs text-[#4A6355]">
                          No active unpurged media files found in loaded chats.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                          {activeMediaMsgs.map((mediaMsg) => {
                            const senderProf =
                              profiles.find(
                                (p) => p.id === mediaMsg.sender_id
                              ) ||
                              (currentUser?.id === mediaMsg.sender_id
                                ? currentUser
                                : undefined);
                            const isSuperAdminSender =
                              isMediaSenderSuperAdminImmune(mediaMsg.sender_id);
                            const isSelected = selectedIdSet.has(mediaMsg.id);
                            const isBusy = purgingMediaKey === mediaMsg.id;
                            const isImageLike =
                              !/\.(mp4|mov|webm|ogg|m4a|mp3|wav|pdf)(\?|$)/i.test(
                                mediaMsg.media_path || mediaMsg.media_url || ''
                              );
                            return (
                              <div
                                key={mediaMsg.id}
                                className={`flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 border transition-colors ${
                                  isSelected
                                    ? 'bg-red-50/70 border-red-300'
                                    : 'bg-white border-red-100'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    disabled={isBulkBusy || isBusy}
                                    onChange={() =>
                                      toggleSelectMediaId(mediaMsg.id)
                                    }
                                    aria-label={`Select media sent by ${senderProf?.full_name || 'Family Member'}`}
                                    className="w-4 h-4 rounded accent-red-700 cursor-pointer shrink-0"
                                  />
                                  {isImageLike && mediaMsg.media_url ? (
                                    <div className="w-10 h-10 rounded-md overflow-hidden bg-[#0F2419]/10 shrink-0 relative">
                                      <img
                                        src={mediaMsg.media_url}
                                        alt="Quarantined preview"
                                        className="w-full h-full object-cover blur-sm brightness-75"
                                      />
                                      <Lock className="w-3 h-3 text-white absolute inset-0 m-auto" />
                                    </div>
                                  ) : (
                                    <div className="w-10 h-10 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                                      <FileText className="w-4 h-4 text-slate-600" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-xs font-semibold text-[#0F2419] truncate">
                                        {senderProf?.full_name ||
                                          'Family Member'}
                                      </p>
                                      {isSuperAdminSender && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F2F6F3] border border-[#15803D]/30 text-[10px] font-semibold text-[#14532D] whitespace-nowrap">
                                          <ShieldCheck className="w-2.5 h-2.5 text-[#15803D] shrink-0" />
                                          Super Admin (Strike Immune)
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-[#4A6355] truncate">
                                      {new Date(
                                        mediaMsg.created_at
                                      ).toLocaleString()}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={isBusy || isBulkBusy}
                                  onClick={async () => {
                                    setPurgingMediaKey(mediaMsg.id);
                                    try {
                                      if (isSuperAdminSender) {
                                        const ok =
                                          await cleanDeleteChatMediaMessage(
                                            mediaMsg
                                          );
                                        if (ok) {
                                          setLocallyCleanedMediaIds((prev) => ({
                                            ...prev,
                                            [mediaMsg.id]: true,
                                          }));
                                          setSelectedActiveMediaIds((prev) =>
                                            prev.filter(
                                              (id) => id !== mediaMsg.id
                                            )
                                          );
                                          await onRetryConnection().catch(
                                            () => undefined
                                          );
                                          setBulkPurgeNotice(
                                            'Super Admin media deleted cleanly (0 strikes — Super Admin is immune).'
                                          );
                                        }
                                      } else {
                                        await onInstantPurgeMedia({
                                          messageId: mediaMsg.id,
                                          mediaPath: mediaMsg.media_path,
                                          mediaUrl: mediaMsg.media_url,
                                          senderId: mediaMsg.sender_id,
                                          reason:
                                            'Super Admin Instant Media Purge',
                                        });
                                        setSelectedActiveMediaIds((prev) =>
                                          prev.filter(
                                            (id) => id !== mediaMsg.id
                                          )
                                        );
                                      }
                                    } finally {
                                      setPurgingMediaKey(null);
                                    }
                                  }}
                                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-60 ${
                                    isSuperAdminSender
                                      ? 'bg-[#0F2419] hover:bg-[#14532D]'
                                      : 'bg-red-600 hover:bg-red-700'
                                  }`}
                                >
                                  <Trash2 className="w-3 h-3 shrink-0" />
                                  {isBusy
                                    ? 'Deleting...'
                                    : isSuperAdminSender
                                      ? 'Delete Only'
                                      : 'Delete + Strike'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Log Filter */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLogFilter('all')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    logFilter === 'all'
                      ? 'bg-[#0F2419] text-white'
                      : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                  }`}
                >
                  All Events ({moderationLogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('hadith_corrections')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                    logFilter === 'hadith_corrections'
                      ? 'bg-[#15803D] text-white'
                      : hadithCorrectionLogsCount > 0
                        ? 'bg-amber-50 border border-amber-300 text-amber-900'
                        : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                  }`}
                >
                  <BookMarked className="w-3.5 h-3.5 shrink-0" />
                  <span>Hadith Corrections ({hadithCorrectionLogsCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('ai_images')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    logFilter === 'ai_images'
                      ? 'bg-red-600 text-white'
                      : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                  }`}
                >
                  AI Vision Flagged Photos
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('bypassed')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    logFilter === 'bypassed'
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                  }`}
                >
                  Super Admin Bypassed Tests
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('blocks')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    logFilter === 'blocks'
                      ? 'bg-amber-600 text-white'
                      : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                  }`}
                >
                  Cooldowns, Bans &amp; Unbans
                </button>
              </div>

              {filteredLogs.length === 0 ? (
                <p className="text-xs text-[#4A6355] py-6 text-center rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9]">
                  No moderation events recorded yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredLogs.map((log) => {
                    if (isHadithCorrectionLog(log)) {
                      return (
                        <div
                          key={log.id}
                          className="rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3]/80 p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <BookMarked className="w-4 h-4 text-[#15803D] shrink-0" />
                              <span className="px-2 py-0.5 rounded-md bg-[#15803D] text-white text-[11px] font-semibold">
                                Hadith Translation Report
                              </span>
                              <span className="text-xs font-semibold text-[#0F2419] truncate">
                                {log.user_name || log.user_email || 'Member'}
                              </span>
                              {log.user_email && (
                                <span className="text-[11px] font-mono text-[#4A6355] truncate">
                                  ({log.user_email})
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>

                          {log.flagged_content && (
                            <p className="text-xs font-semibold text-[#14532D] bg-white border border-[#E2EBE4] rounded-lg px-3 py-1.5">
                              {log.flagged_content}
                            </p>
                          )}

                          {log.notes && (
                            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 space-y-0.5">
                              <p className="text-[11px] font-semibold text-amber-950">
                                Member Correction Note:
                              </p>
                              <p className="text-xs text-[#0F2419] whitespace-pre-wrap break-words">
                                &ldquo;{log.notes}&rdquo;
                              </p>
                            </div>
                          )}

                          {log.original_content && (
                            <p className="text-[11px] text-[#4A6355] bg-white/80 border border-[#E2EBE4] rounded-lg px-3 py-1.5 line-clamp-3">
                              <span className="font-semibold text-[#0F2419]">
                                Current Hindi Excerpt:{' '}
                              </span>
                              {log.original_content}
                            </p>
                          )}

                          {onOpenHadith && (
                            <div className="pt-0.5 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenHadith();
                                }}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <BookMarked className="w-3.5 h-3.5 shrink-0" />
                                <span>Review &amp; Edit in Al-Hadith</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    const isBypassed =
                      log.action_type === 'bypassed_super_admin_test';
                    const isUnblock = log.action_type === 'manual_unblock';
                    const isWarning = log.action_type === 'custom_warning';
                    const targetProfile = profiles.find(
                      (p) => p.id === log.user_id
                    );
                    const isTargetProtected = isProtectedSuperAdmin(
                      targetProfile || {
                        email: log.user_email,
                        role: log.user_role as FamilyProfile['role'],
                      }
                    );
                    const confidencePct =
                      typeof log.confidence_score === 'number'
                        ? Math.round(log.confidence_score * 100)
                        : null;
                    const logMetaForEvidence = readLocalModerationLogMeta(log.id);
                    const linkedEvidenceMsgId =
                      logMetaForEvidence?.messageId ||
                      extractMessageIdFromEvidencePath(log.evidence_path);
                    const localEvidenceThumb = readFlaggedEvidenceThumbnail(
                      log.id,
                      linkedEvidenceMsgId
                    );
                    const previewThumbUrl =
                      revealedEvidence[log.id] ??
                      thumbnailUrls[log.id] ??
                      localEvidenceThumb?.dataUrl ??
                      null;
                    const hasEvidence = Boolean(
                      log.evidence_path ||
                        log.evidence_url ||
                        previewThumbUrl ||
                        localEvidenceThumb?.evidencePath
                    );
                    const evidenceRevealedUrl = revealedEvidence[log.id];
                    const isEvidenceOpen = evidenceRevealedUrl !== undefined;
                    const isLogWarningOpen =
                      warningTargetId === `log-${log.id}`;
                    const actorProfile = log.created_by
                      ? profiles.find((p) => p.id === log.created_by)
                      : null;
                    const actorIsHelper =
                      actorProfile &&
                      isHelperAdminProfile(actorProfile, helperAdminIds);

                    return (
                      <div
                        key={log.id}
                        className={`rounded-2xl border p-4 space-y-2.5 ${
                          isBypassed
                            ? 'border-[#15803D]/25 bg-[#F2F6F3]/70'
                            : isUnblock
                              ? 'border-[#E2EBE4] bg-[#FAFBF9]'
                              : isWarning
                                ? 'border-amber-200 bg-amber-50/40'
                                : 'border-red-200 bg-red-50/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            {isBypassed ? (
                              <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                            ) : isUnblock ? (
                              <Unlock className="w-4 h-4 text-[#15803D] shrink-0" />
                            ) : isWarning ? (
                              <MessageSquareWarning className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-[#0F2419] truncate">
                              {log.user_name || log.user_email || 'Member'}
                            </span>
                            {log.user_email && (
                              <span className="text-[11px] font-mono text-[#4A6355] truncate">
                                ({log.user_email})
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                            {new Date(log.created_at).toLocaleString()}
                          </span>
                        </div>

                        {/* Metadata Strip: AI Confidence %, Strike Count, Ban Status */}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                          <span className="font-semibold text-[#0F2419]">
                            {isBypassed
                              ? 'Super Admin Bypassed Test'
                              : log.action_type === 'auto_deleted_strike'
                                ? 'Auto-Deleted Photo (Strike Warning)'
                                : log.action_type === 'auto_temp_ban_24h'
                                  ? 'Auto 24-Hour Ban'
                                  : log.action_type === 'auto_temp_ban_7d'
                                    ? 'Auto 7-Day Ban'
                                    : log.action_type === 'auto_permanent_block'
                                      ? 'Auto Permanent Block'
                                      : log.action_type === 'manual_temp_ban'
                                        ? 'Super Admin Cooldown'
                                        : log.action_type === 'manual_block'
                                          ? 'Blocked by Super Admin'
                                          : log.action_type === 'manual_unblock'
                                            ? 'Unbanned & Strikes Reset'
                                            : log.action_type ===
                                                'custom_warning'
                                              ? log.rule_triggered ===
                                                'Super Admin Broadcast'
                                                ? 'Super Admin Broadcast'
                                                : 'Custom Warning Sent'
                                              : log.rule_triggered
                                                  ?.toLowerCase()
                                                  .includes('scan error')
                                                ? 'AI Vision Scan Error'
                                                : 'Flagged'}
                          </span>
                          {confidencePct !== null && (
                            <span className="font-mono font-semibold text-red-700 bg-white border border-red-200 px-2 py-0.5 rounded-md">
                              AI Confidence: {confidencePct}%
                            </span>
                          )}
                          {typeof log.strike_number === 'number' && (
                            <span className="font-mono font-semibold text-[#0F2419] bg-white border border-[#E2EBE4] px-2 py-0.5 rounded-md">
                              Strike {log.strike_number}/5
                            </span>
                          )}
                          {log.ban_status_snapshot && (
                            <span className="text-[#4A6355] bg-white border border-[#E2EBE4] px-2 py-0.5 rounded-md">
                              {log.ban_status_snapshot}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[#4A6355]">
                          Rule:{' '}
                          <span className="font-medium text-[#0F2419]">
                            {log.rule_triggered}
                          </span>
                          {log.notes ? ` · ${log.notes}` : ''}
                          {actorProfile && actorProfile.id !== log.user_id && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-[#E2EBE4] text-[10px] font-semibold text-[#14532D]">
                              Action by{' '}
                              {isProtectedSuperAdmin(actorProfile)
                                ? 'Super Admin'
                                : actorIsHelper
                                  ? `Helper Admin (${actorProfile.full_name})`
                                  : actorProfile.full_name}
                            </span>
                          )}
                        </p>

                        {log.flagged_content && (
                          <p className="text-xs font-mono bg-white border border-[#E2EBE4] rounded-lg px-2.5 py-1.5 text-[#0F2419] break-words">
                            &ldquo;{log.flagged_content}&rdquo;
                          </p>
                        )}

                        {/* Restricted Moderation Evidence Viewer (Blurred by Default) */}
                        {hasEvidence && (
                          <div className="rounded-xl border border-red-200 bg-white p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#0F2419]">
                                Restricted Evidence Copy (Super Admin Only)
                              </span>
                              <button
                                type="button"
                                disabled={loadingEvidenceId === log.id}
                                onClick={() => handleToggleEvidence(log)}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {isEvidenceOpen ? (
                                  <>
                                    <EyeOff className="w-3.5 h-3.5" />
                                    Hide Flagged Photo
                                  </>
                                ) : (
                                  <>
                                    <Eye className="w-3.5 h-3.5" />
                                    {loadingEvidenceId === log.id
                                      ? 'Loading Secure Copy...'
                                      : 'Tap to Inspect'}
                                  </>
                                )}
                              </button>
                            </div>

                            {isEvidenceOpen ? (
                              evidenceRevealedUrl ? (
                                <img
                                  src={evidenceRevealedUrl}
                                  alt="Flagged moderation evidence"
                                  className="max-h-64 rounded-lg border border-[#E2EBE4] object-contain bg-black/5"
                                />
                              ) : (
                                <p className="text-xs text-red-700">
                                  Unable to load evidence image (run AI Image
                                  Moderation SQL to enable the private
                                  moderation-evidence bucket).
                                </p>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={loadingEvidenceId === log.id}
                                onClick={() => handleToggleEvidence(log)}
                                className="relative w-full h-24 rounded-lg bg-gray-900/10 border border-dashed border-red-200 flex items-center justify-center overflow-hidden text-left disabled:opacity-60"
                              >
                                {previewThumbUrl && (
                                  <img
                                    src={previewThumbUrl}
                                    alt="Blurred flagged photo preview"
                                    className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-75 pointer-events-none"
                                  />
                                )}
                                <span className="relative z-10 text-[11px] font-medium text-[#0F2419] backdrop-blur-md px-3 py-1 rounded-md bg-white/85 border border-[#E2EBE4] inline-flex items-center gap-1.5">
                                  <Eye className="w-3.5 h-3.5 text-[#14532D]" />
                                  Blurred by default · Tap to Inspect
                                </span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Super Admin False-Positive Review & AI Calibration Feedback */}
                        {onMarkLogSafe &&
                          !log.rule_triggered
                            ?.toLowerCase()
                            .includes('scan error') &&
                          (hasEvidence ||
                            typeof log.confidence_score === 'number' ||
                            log.action_type === 'auto_deleted_strike' ||
                            log.action_type === 'auto_temp_ban_24h' ||
                            log.action_type === 'auto_temp_ban_7d' ||
                            log.action_type === 'auto_permanent_block' ||
                            log.action_type === 'bypassed_super_admin_test' ||
                            log.rule_triggered
                              ?.toLowerCase()
                              .includes('ai vision')) &&
                          (() => {
                            const isReviewedSafe = Boolean(
                              log.reviewed_safe || reviewedSafeMap[log.id]
                            );
                            const rawAdminFeedback =
                              typeof log.admin_feedback === 'string'
                                ? log.admin_feedback.trim()
                                : '';
                            const dbViolationNote =
                              !isReviewedSafe &&
                              rawAdminFeedback.startsWith('[VIOLATION_RULE] ')
                                ? rawAdminFeedback
                                    .slice('[VIOLATION_RULE] '.length)
                                    .trim()
                                : null;
                            const confirmedViolationNote =
                              confirmedViolationMap[log.id] || dbViolationNote;
                            const savedNote =
                              reviewedSafeMap[log.id] ||
                              (rawAdminFeedback.startsWith('[VIOLATION_RULE] ')
                                ? ''
                                : rawAdminFeedback);
                            const thumbUrl = previewThumbUrl;
                            const isThumbInspected = Boolean(
                              inspectedThumbLogIds[log.id] || isEvidenceOpen
                            );
                            const noteDraft =
                              safeFeedbackDrafts[log.id] ??
                              DEFAULT_SAFE_FEEDBACK_NOTE;
                            const violationDraft =
                              violationFeedbackDrafts[log.id] ?? '';
                            const isBusySafe = markingSafeLogId === log.id;
                            const isBusyViolation =
                              confirmingViolationLogId === log.id;
                            const violationSavedNotice =
                              violationSavedNoticeByLogId[log.id];

                            return isReviewedSafe ? (
                              <div className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] p-3 flex items-center gap-3">
                                {thumbUrl && (
                                  <img
                                    src={thumbUrl}
                                    alt="Reviewed safe photo thumbnail"
                                    className="w-12 h-12 rounded-lg object-cover border border-[#15803D]/25 shrink-0 bg-white"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5">
                                    <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                    Marked Safe by Super Admin · Strike Removed
                                    &amp; Photo Restored
                                  </p>
                                  {savedNote && (
                                    <p className="text-[11px] text-[#2E523A] break-words">
                                      AI Feedback: &ldquo;{savedNote}&rdquo;
                                    </p>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                <div className="rounded-xl border border-[#15803D]/25 bg-white p-3 space-y-2.5">
                                  <div className="flex items-start gap-3">
                                    {thumbUrl ? (
                                      <div className="w-20 shrink-0 space-y-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setInspectedThumbLogIds((prev) => ({
                                              ...prev,
                                              [log.id]: !isThumbInspected,
                                            }))
                                          }
                                          aria-label={
                                            isThumbInspected
                                              ? 'Hide flagged photo thumbnail'
                                              : 'Tap to inspect blurred flagged photo thumbnail'
                                          }
                                          className="relative w-20 h-20 rounded-xl overflow-hidden border border-red-200 bg-black/5 block focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                                        >
                                          <img
                                            src={thumbUrl}
                                            alt="Archived flagged photo preview"
                                            className={`w-full h-full object-cover transition-all duration-200 ${
                                              isThumbInspected
                                                ? ''
                                                : 'blur-md scale-110 brightness-90'
                                            }`}
                                          />
                                          {!isThumbInspected && (
                                            <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-black/30 text-white text-[9px] font-semibold leading-tight px-1 text-center">
                                              <Eye className="w-3.5 h-3.5" />
                                              Tap to Inspect
                                            </span>
                                          )}
                                        </button>
                                        {isThumbInspected && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setInspectedThumbLogIds(
                                                (prev) => ({
                                                  ...prev,
                                                  [log.id]: false,
                                                })
                                              )
                                            }
                                            className="w-full py-0.5 rounded-md border border-[#E2EBE4] bg-[#FAFBF9] text-[10px] font-medium text-[#4A6355] hover:text-[#0F2419] inline-flex items-center justify-center gap-1"
                                          >
                                            <EyeOff className="w-3 h-3" />
                                            Hide
                                          </button>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="w-16 h-16 rounded-xl border border-dashed border-[#D4E2D7] bg-[#FAFBF9] flex items-center justify-center shrink-0 text-[10px] text-[#4A6355] text-center px-1">
                                        {hasEvidence ? 'Preview' : 'No copy'}
                                      </div>
                                    )}
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <p className="text-xs font-semibold text-[#0F2419]">
                                        False Positive? Mark Safe &amp; Train
                                        Family AI
                                      </p>
                                      <input
                                        type="text"
                                        value={noteDraft}
                                        onChange={(e) =>
                                          setSafeFeedbackDrafts((prev) => ({
                                            ...prev,
                                            [log.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={DEFAULT_SAFE_FEEDBACK_NOTE}
                                        aria-label="Super Admin feedback note for safe photo"
                                        className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                                      />
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] text-[#4A6355]">
                                      Decrements strike, lifts cooldown/ban &amp;
                                      restores photo to chat.
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isBusySafe}
                                      onClick={async () => {
                                        setMarkingSafeLogId(log.id);
                                        try {
                                          await onMarkLogSafe(log, noteDraft);
                                        } finally {
                                          setMarkingSafeLogId(null);
                                        }
                                      }}
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                      {isBusySafe
                                        ? 'Restoring & Removing Strike...'
                                        : 'Mark as Safe & Remove Strike'}
                                    </button>
                                  </div>
                                </div>

                                {/* Super Admin Custom Violation Training Note */}
                                <div className="rounded-xl border border-red-200 bg-red-50/40 p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-semibold text-red-900 inline-flex items-center gap-1.5">
                                      <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                      Confirm Violation &amp; Train AI Memory
                                    </p>
                                    {confirmedViolationNote && (
                                      <span className="text-[10px] font-semibold text-red-800 bg-white border border-red-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                        <Check className="w-3 h-3 text-red-600" />
                                        Trained Rule Active
                                      </span>
                                    )}
                                  </div>
                                  {confirmedViolationNote && (
                                    <p className="text-[11px] text-red-800 break-words">
                                      Saved Rule: &ldquo;
                                      {confirmedViolationNote}&rdquo;
                                    </p>
                                  )}
                                  <input
                                    type="text"
                                    value={violationDraft}
                                    onChange={(e) =>
                                      setViolationFeedbackDrafts((prev) => ({
                                        ...prev,
                                        [log.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="e.g., sexually explicit content / adult website"
                                    aria-label="Custom violation training note for AI moderation"
                                    className="w-full min-h-[38px] px-3 rounded-lg border border-red-200 bg-white text-xs text-[#0F2419] focus:outline-none focus:border-red-500"
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] text-red-800/80">
                                      {violationSavedNotice ||
                                        'Keeps strike active and adds this rule to future AI scans.'}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isBusyViolation}
                                      onClick={async () => {
                                        setConfirmingViolationLogId(log.id);
                                        try {
                                          const noteToSave =
                                            violationDraft.trim() ||
                                            DEFAULT_VIOLATION_TRAINING_NOTE;
                                          const res =
                                            await saveViolationTrainingNote({
                                              note: noteToSave,
                                              logId: log.id,
                                              messageId: linkedEvidenceMsgId,
                                              evidencePath:
                                                log.evidence_path ??
                                                localEvidenceThumb?.evidencePath ??
                                                null,
                                              targetUserId: log.user_id,
                                              actorUserId:
                                                currentUser?.id ?? null,
                                            });
                                          setConfirmedViolationTick(
                                            (t) => t + 1
                                          );
                                          setViolationFeedbackDrafts((prev) => ({
                                            ...prev,
                                            [log.id]: '',
                                          }));
                                          setViolationSavedNoticeByLogId(
                                            (prev) => ({
                                              ...prev,
                                              [log.id]: `Saved to AI prompt memory (${res.totalRules} active rule${res.totalRules === 1 ? '' : 's'}).`,
                                            })
                                          );
                                        } finally {
                                          setConfirmingViolationLogId(null);
                                        }
                                      }}
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                                    >
                                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                      {isBusyViolation
                                        ? 'Saving AI Rule...'
                                        : 'Confirm Violation & Train AI'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                        {/* 1-Tap Super Admin Moderation Controls on Every User/Log */}
                        {targetProfile && !isTargetProtected && (
                          <div className="pt-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onInstantPurgeMedia && (() => {
                                const logMeta = readLocalModerationLogMeta(log.id);
                                const linkedMsgId =
                                  logMeta?.messageId ||
                                  extractMessageIdFromEvidencePath(
                                    log.evidence_path
                                  ) ||
                                  null;
                                const linkedMsg = linkedMsgId
                                  ? (chatMessages || []).find(
                                      (m) => m.id === linkedMsgId && !m.is_deleted
                                    )
                                  : (chatMessages || []).find(
                                      (m) =>
                                        m.sender_id === targetProfile.id &&
                                        Boolean(m.media_url) &&
                                        !m.is_deleted &&
                                        Math.abs(
                                          new Date(m.created_at).getTime() -
                                            new Date(log.created_at).getTime()
                                        ) <=
                                          5 * 60 * 1000
                                    );
                                const shouldShowPurge =
                                  Boolean(linkedMsg) ||
                                  log.action_type === 'flagged';
                                if (!shouldShowPurge) return null;
                                const purgeKey = `log-${log.id}`;
                                const isPurging = purgingMediaKey === purgeKey;
                                return (
                                  <button
                                    type="button"
                                    disabled={
                                      isPurging ||
                                      busyMemberId === targetProfile.id
                                    }
                                    onClick={async () => {
                                      setPurgingMediaKey(purgeKey);
                                      try {
                                        await onInstantPurgeMedia({
                                          messageId:
                                            linkedMsg?.id || linkedMsgId,
                                          mediaPath:
                                            linkedMsg?.media_path || null,
                                          mediaUrl:
                                            linkedMsg?.media_url || null,
                                          senderId: targetProfile.id,
                                          reason:
                                            log.rule_triggered ||
                                            'Super Admin Instant Purge',
                                          logId: log.id,
                                        });
                                      } finally {
                                        setPurgingMediaKey(null);
                                      }
                                    }}
                                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                    {isPurging
                                      ? 'Purging...'
                                      : 'Purge Media & Strike'}
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                disabled={busyMemberId === targetProfile.id}
                                onClick={() => {
                                  setWarningTargetId(
                                    isLogWarningOpen ? null : `log-${log.id}`
                                  );
                                  setDeleteModalMember(null);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <MessageSquareWarning className="w-3.5 h-3.5" />
                                Send Custom Warning
                              </button>

                              <button
                                type="button"
                                disabled={busyMemberId === targetProfile.id}
                                onClick={async () => {
                                  setBusyMemberId(targetProfile.id);
                                  await onApplyCooldownOrBan(
                                    targetProfile.id,
                                    '24h',
                                    log.rule_triggered
                                  );
                                  setBusyMemberId(null);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                              >
                                24h Cooldown
                              </button>

                              <button
                                type="button"
                                disabled={busyMemberId === targetProfile.id}
                                onClick={async () => {
                                  setBusyMemberId(targetProfile.id);
                                  await onApplyCooldownOrBan(
                                    targetProfile.id,
                                    '7d',
                                    log.rule_triggered
                                  );
                                  setBusyMemberId(null);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                              >
                                7d Cooldown
                              </button>

                              {targetProfile.is_blocked ? (
                                <button
                                  type="button"
                                  disabled={busyMemberId === targetProfile.id}
                                  onClick={async () => {
                                    setBusyMemberId(targetProfile.id);
                                    await onUnblockMember(targetProfile.id);
                                    setBusyMemberId(null);
                                  }}
                                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                  Unban &amp; Reset Strikes
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyMemberId === targetProfile.id}
                                  onClick={async () => {
                                    setBusyMemberId(targetProfile.id);
                                    await onBlockMember(
                                      targetProfile.id,
                                      log.rule_triggered
                                    );
                                    setBusyMemberId(null);
                                  }}
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  Ban
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busyMemberId === targetProfile.id}
                                onClick={() => {
                                  setWarningTargetId(null);
                                  setDeleteConfirmNote('');
                                  setDeleteModalMember(targetProfile);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                Delete Account
                              </button>
                            </div>

                            {isLogWarningOpen && (
                              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                                <input
                                  type="text"
                                  value={warningDraft}
                                  onChange={(e) =>
                                    setWarningDraft(e.target.value)
                                  }
                                  placeholder="Custom warning shown to user..."
                                  className="flex-1 min-h-[38px] px-3 rounded-lg border border-amber-300 bg-white text-xs text-[#0F2419]"
                                />
                                <button
                                  type="button"
                                  disabled={!warningDraft.trim()}
                                  onClick={async () => {
                                    setBusyMemberId(targetProfile.id);
                                    await onSendCustomWarning(
                                      targetProfile.id,
                                      warningDraft.trim()
                                    );
                                    setWarningTargetId(null);
                                    setBusyMemberId(null);
                                  }}
                                  className="min-h-[38px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                                >
                                  Send Warning
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUPER ADMIN ONLY: TAB BROADCAST (WhatsApp-Style 1-to-1 Family Broadcast) */}
          {isSuperAdminMode && activeTab === 'broadcast' && (() => {
            const allSelected =
              eligibleBroadcastMembers.length > 0 &&
              broadcastSelectedIds.length === eligibleBroadcastMembers.length;
            const selectedSet = new Set(broadcastSelectedIds);
            const broadcastPresets = [
              {
                label: 'Jummah Mubarak',
                text: 'Assalamu Alaikum wa Rahmatullahi wa Barakatuh! Jummah Mubarak to our entire family. Please remember each other in your duas today and recite Surah Al-Kahf.',
              },
              {
                label: 'App Update Notice',
                text: 'Assalamu Alaikum! A new update for Family Deen Chat is now live. Please reopen or refresh the app to get the latest family chat improvements.',
              },
              {
                label: 'Family Announcement',
                text: 'Assalamu Alaikum dear family! Sharing an important family announcement with everyone:\n\n',
              },
            ];

            return (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
                    <Megaphone className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#0F2419]">
                      WhatsApp-Style Family Broadcast (Super Admin Only)
                    </p>
                    <p className="text-[#4A6355] leading-relaxed">
                      Every recipient receives your message directly inside their
                      private 1-to-1 chat with you. Any replies stay strictly
                      1-to-1 between that family member and the Super Admin.
                    </p>
                  </div>
                </div>

                {/* Recipient Selector */}
                <div className="rounded-2xl border border-[#E2EBE4] bg-white overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E2EBE4] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#0F2419]">
                        Select Recipients
                      </p>
                      <p className="text-[11px] text-[#4A6355]">
                        Only verified, active family members can receive
                        broadcasts.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={eligibleBroadcastMembers.length === 0 || sendingBroadcast}
                      onClick={() => {
                        setBroadcastCustomizedSelection(true);
                        if (allSelected) {
                          setBroadcastSelectedIds([]);
                        } else {
                          setBroadcastSelectedIds(
                            eligibleBroadcastMembers.map((m) => m.id)
                          );
                        }
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 ${
                        allSelected
                          ? 'border-[#15803D] bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419]'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border ${
                          allSelected
                            ? 'bg-[#15803D] border-[#15803D] text-white'
                            : 'border-[#94A3B8] bg-white'
                        }`}
                      >
                        {allSelected && <Check className="w-3 h-3" />}
                      </span>
                      <span>
                        Select All Verified Members ({broadcastSelectedIds.length}/
                        {eligibleBroadcastMembers.length})
                      </span>
                    </button>
                  </div>

                  {eligibleBroadcastMembers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#4A6355]">
                      No verified family members are available to receive
                      broadcasts yet.
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto divide-y divide-[#E2EBE4]/70">
                      {eligibleBroadcastMembers.map((member) => {
                        const checked = selectedSet.has(member.id);
                        const isHelper = isHelperAdminProfile(
                          member,
                          helperAdminIds
                        );
                        return (
                          <button
                            key={member.id}
                            type="button"
                            disabled={sendingBroadcast}
                            onClick={() => {
                              setBroadcastCustomizedSelection(true);
                              setBroadcastSelectedIds((prev) =>
                                prev.includes(member.id)
                                  ? prev.filter((id) => id !== member.id)
                                  : [...prev, member.id]
                              );
                            }}
                            aria-pressed={checked}
                            className={`w-full min-h-[52px] px-4 py-2.5 flex items-center gap-3 text-left transition-colors ${
                              checked
                                ? 'bg-[#F2F6F3]/65 hover:bg-[#F2F6F3]'
                                : 'bg-white hover:bg-[#FAFBF9]'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#15803D] border-[#15803D] text-white'
                                  : 'border-[#CBD5E1] bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3.5 h-3.5" />}
                            </span>
                            <Avatar
                              src={member.avatar_url}
                              name={member.full_name}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-semibold text-[#0F2419] truncate">
                                  {member.full_name}
                                </p>
                                {isHelper && (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-semibold shrink-0">
                                    Helper Admin
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#4A6355] truncate">
                                {formatMemberRelationAndTitle(member)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Quick Islamic & Family Presets */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#4A6355]">
                    Quick Family &amp; Islamic Presets
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {broadcastPresets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={sendingBroadcast}
                        onClick={() => {
                          setBroadcastText(preset.text);
                          setLastBroadcastSummary(null);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#E2EBE4]/50 text-xs font-semibold text-[#14532D] transition-colors disabled:opacity-50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Broadcast Message Composer */}
                <div className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="super-admin-broadcast-composer"
                      className="text-xs font-semibold text-[#0F2419]"
                    >
                      Broadcast Message &amp; Media
                    </label>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-[#15803D]">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>24h Auto-Delete · Single Storage Copy</span>
                    </span>
                  </div>

                  {/* Hidden file pickers for Broadcast Photo & 10s Video */}
                  <input
                    ref={broadcastPhotoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleBroadcastPhotoChange}
                    className="hidden"
                  />
                  <input
                    ref={broadcastVideoInputRef}
                    type="file"
                    accept="video/*"
                    onChange={handleBroadcastVideoChange}
                    className="hidden"
                  />

                  {/* Compact Media Attachment Bar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        sendingBroadcast ||
                        Boolean(broadcastProcessingMedia) ||
                        broadcastVideoRecording ||
                        broadcastVoiceRecording
                      }
                      onClick={() => void handleStartBroadcastVoice()}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                        broadcastPendingMedia?.kind === 'voice'
                          ? 'border-[#15803D] bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419]'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5 text-[#15803D]" />
                      <span>Voice Note (60s)</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        sendingBroadcast ||
                        Boolean(broadcastProcessingMedia) ||
                        broadcastVideoRecording ||
                        broadcastVoiceRecording
                      }
                      onClick={() => {
                        setBroadcastShowVideoMenu(false);
                        broadcastPhotoInputRef.current?.click();
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                        broadcastPendingMedia?.kind === 'photo'
                          ? 'border-[#15803D] bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419]'
                      }`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-[#15803D]" />
                      <span>Photo</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        sendingBroadcast ||
                        Boolean(broadcastProcessingMedia) ||
                        broadcastVideoRecording ||
                        broadcastVoiceRecording
                      }
                      onClick={() =>
                        setBroadcastShowVideoMenu((prev) => !prev)
                      }
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                        broadcastPendingMedia?.kind === 'video' ||
                        broadcastShowVideoMenu
                          ? 'border-[#15803D] bg-[#DCFCE7] text-[#14532D]'
                          : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419]'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5 text-[#15803D]" />
                      <span>10s Video</span>
                    </button>
                  </div>

                  {/* 10s Video Source Picker */}
                  {broadcastShowVideoMenu &&
                    !broadcastVideoRecording &&
                    !broadcastProcessingMedia && (
                      <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-2.5 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold text-[#4A6355] mr-1">
                          10s Video Clip:
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleStartBroadcastLiveVideo()}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Record 10s Live</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBroadcastShowVideoMenu(false);
                            broadcastVideoInputRef.current?.click();
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <span>Choose Video (Auto-Trim 10s)</span>
                        </button>
                      </div>
                    )}

                  {/* Active Voice Note Recorder */}
                  {broadcastVoiceRecording && (
                    <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-red-700">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
                        <span>Recording Voice Note</span>
                        <span className="font-mono tabular-nums text-red-800">
                          {formatTimerMmSs(broadcastVoiceSeconds)} / 1:00
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStopBroadcastVoice(false)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStopBroadcastVoice(true)}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop &amp; Preview</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active 10s Live Camera Video Recorder */}
                  {broadcastVideoRecording && (
                    <div className="rounded-xl border border-red-200 bg-[#0F2419] p-3 space-y-2.5">
                      <div className="relative rounded-lg overflow-hidden bg-black aspect-video max-h-56 mx-auto flex items-center justify-center">
                        <video
                          ref={broadcastLiveVideoRef}
                          muted
                          playsInline
                          autoPlay
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/70 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          <span className="font-mono tabular-nums">
                            {formatTimerMmSs(broadcastVideoSeconds)} / 0:10
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleStopBroadcastLiveVideo(false)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStopBroadcastLiveVideo(true)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop &amp; Preview</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Processing Indicator (Compression / 10s Trim) */}
                  {broadcastProcessingMedia && (
                    <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#14532D]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#15803D] shrink-0" />
                        <span>{broadcastProcessingMedia}</span>
                        {broadcastVideoTrimPct > 0 && (
                          <span className="ml-auto font-mono tabular-nums">
                            {broadcastVideoTrimPct}%
                          </span>
                        )}
                      </div>
                      {broadcastVideoTrimPct > 0 && (
                        <div className="w-full h-1.5 rounded-full bg-[#E2EBE4] overflow-hidden">
                          <div
                            className="h-full bg-[#15803D] transition-all duration-150"
                            style={{ width: `${broadcastVideoTrimPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Media Error Banner */}
                  {broadcastMediaError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 flex items-center justify-between gap-2">
                      <span>{broadcastMediaError}</span>
                      <button
                        type="button"
                        onClick={() => setBroadcastMediaError(null)}
                        className="p-1 rounded-md hover:bg-red-100 text-red-600"
                        aria-label="Dismiss media error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Staged Media Preview */}
                  {broadcastPendingMedia && (
                    <div className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#0F2419]">
                            {broadcastPendingMedia.detailLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#14532D] text-[10px] font-semibold">
                            24h Auto-Delete
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={sendingBroadcast}
                          onClick={clearBroadcastPendingMedia}
                          className="min-h-[30px] px-2 py-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-45"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      </div>

                      {broadcastPendingMedia.kind === 'voice' && (
                        <audio
                          controls
                          src={broadcastPendingMedia.previewUrl}
                          className="w-full h-10"
                        />
                      )}
                      {broadcastPendingMedia.kind === 'photo' && (
                        <img
                          src={broadcastPendingMedia.previewUrl}
                          alt="Broadcast photo preview"
                          className="max-h-56 w-auto rounded-lg border border-[#E2EBE4] object-contain bg-white"
                        />
                      )}
                      {broadcastPendingMedia.kind === 'video' && (
                        <video
                          controls
                          playsInline
                          src={broadcastPendingMedia.previewUrl}
                          className="max-h-56 w-full rounded-lg border border-[#E2EBE4] bg-black"
                        />
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-[#4A6355]">
                      {broadcastPendingMedia
                        ? 'Optional caption (or send media directly)'
                        : 'Message text'}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                      {broadcastText.length} / 2000
                    </span>
                  </div>
                  <textarea
                    id="super-admin-broadcast-composer"
                    rows={4}
                    maxLength={2000}
                    value={broadcastText}
                    onChange={(e) => {
                      setBroadcastText(e.target.value);
                      if (lastBroadcastSummary) setLastBroadcastSummary(null);
                    }}
                    placeholder={
                      broadcastPendingMedia
                        ? 'Add an optional caption for this broadcast (optional)...'
                        : 'Write an announcement, Jummah reminder, or family update...'
                    }
                    className="w-full rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5 text-sm text-[#0F2419] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#15803D] resize-y"
                  />

                  {lastBroadcastSummary && (
                    <div className="rounded-xl border border-[#15803D]/25 bg-[#DCFCE7]/50 px-3 py-2 text-xs font-medium text-[#14532D] flex items-center gap-2">
                      <Check className="w-4 h-4 text-[#15803D] shrink-0" />
                      <span>{lastBroadcastSummary}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-[#4A6355]">
                      Delivered with a subtle{' '}
                      <span className="font-semibold text-[#15803D]">
                        Broadcast
                      </span>{' '}
                      badge &amp; push alert.
                    </p>
                    <button
                      type="button"
                      disabled={
                        sendingBroadcast ||
                        !onSendBroadcast ||
                        broadcastVoiceRecording ||
                        broadcastVideoRecording ||
                        Boolean(broadcastProcessingMedia) ||
                        broadcastSelectedIds.length === 0 ||
                        (!broadcastText.trim() && !broadcastPendingMedia)
                      }
                      onClick={async () => {
                        if (
                          !onSendBroadcast ||
                          broadcastSelectedIds.length === 0 ||
                          (!broadcastText.trim() && !broadcastPendingMedia)
                        ) {
                          return;
                        }
                        setSendingBroadcast(true);
                        setLastBroadcastSummary(null);
                        setBroadcastMediaError(null);
                        try {
                          const mediaPayload: BroadcastMediaInput | null =
                            broadcastPendingMedia
                              ? {
                                  kind: broadcastPendingMedia.kind,
                                  blob: broadcastPendingMedia.blob,
                                  mimeType: broadcastPendingMedia.mimeType,
                                  durationSeconds:
                                    broadcastPendingMedia.durationSeconds,
                                }
                              : null;
                          const res = await onSendBroadcast(
                            broadcastSelectedIds,
                            broadcastText.trim(),
                            mediaPayload
                          );
                          if (res.sentCount > 0) {
                            setBroadcastText('');
                            clearBroadcastPendingMedia();
                            setLastBroadcastSummary(
                              `Broadcast delivered to ${res.sentCount} family member${
                                res.sentCount === 1 ? '' : 's'
                              }${
                                res.failedCount > 0
                                  ? ` (${res.failedCount} skipped)`
                                  : ''
                              }${
                                mediaPayload
                                  ? ' · Single media copy stored (auto-deletes in 24h)'
                                  : ''
                              }.`
                            );
                          }
                        } finally {
                          setSendingBroadcast(false);
                        }
                      }}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {sendingBroadcast ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending Broadcast...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          <span>
                            Send Broadcast ({broadcastSelectedIds.length}{' '}
                            {broadcastSelectedIds.length === 1
                              ? 'Member'
                              : 'Members'}
                            )
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* SUPER ADMIN ONLY: TAB ACTIVITY (Live Interactions, Pairwise Feed & Call/Deletion Audit) */}
          {isSuperAdminMode && activeTab === 'activity' && (() => {
            const chatItemsCount = activityTimelineEntries.filter(
              (i) =>
                i.category === 'text' ||
                i.category === 'voice_note' ||
                i.category === 'media'
            ).length;
            const callItemsCount = activityTimelineEntries.filter(
              (i) => i.category === 'call'
            ).length;
            const deletedItemsCount = activityTimelineEntries.filter(
              (i) => i.category === 'deleted'
            ).length;
            const liveCount =
              liveActiveCalls.length + liveChatActivities.length;
            const liveTypingCount = liveChatActivities.filter(
              (a) => a.kind === 'typing'
            ).length;
            const liveRecordingCount = liveChatActivities.filter(
              (a) => a.kind === 'recording_voice'
            ).length;

            const filteredPairs = interactionPairs.filter((pair) => {
              if (activityFilter === 'chat') {
                return (
                  pair.textCount > 0 ||
                  pair.voiceNoteCount > 0 ||
                  pair.mediaCount > 0 ||
                  pair.liveChatKind !== null
                );
              }
              if (activityFilter === 'calls') {
                return (
                  pair.voiceCallCount > 0 ||
                  pair.videoCallCount > 0 ||
                  pair.liveCall !== null
                );
              }
              if (activityFilter === 'deleted') return false;
              return true;
            });

            const filteredTimeline = activityTimelineEntries.filter((entry) => {
              if (activityFilter === 'chat') {
                return (
                  entry.category === 'text' ||
                  entry.category === 'voice_note' ||
                  entry.category === 'media'
                );
              }
              if (activityFilter === 'calls') return entry.category === 'call';
              if (activityFilter === 'deleted') {
                return entry.category === 'deleted';
              }
              return true;
            });

            return (
              <div className="space-y-4">
                {activityTableMissing && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-amber-950">
                        Activity &amp; Deletion Audit Table Not Initialized Yet
                      </p>
                      <p className="text-xs text-amber-900 leading-relaxed">
                        Run <strong>Activity &amp; Deletion Audit SQL</strong> in Supabase SQL Editor to persist all text/voice chat logs, call records, and deleted message audits across all family pairs.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSqlType('activity_audit');
                        setActiveTab('database');
                      }}
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0"
                    >
                      Open Activity Audit SQL
                    </button>
                  </div>
                )}

                {/* Filter Pills + Refresh */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        {
                          id: 'all',
                          label: `All (${activityTimelineEntries.length})`,
                        },
                        {
                          id: 'live',
                          label: `Live Now (${liveCount > 0 ? liveCount : onlineMembersList.length})`,
                        },
                        {
                          id: 'chat',
                          label: `Text/Voice Chat (${chatItemsCount})`,
                        },
                        {
                          id: 'calls',
                          label: `Calls (${callItemsCount})`,
                        },
                        {
                          id: 'deleted',
                          label: `Deleted (${deletedItemsCount})`,
                        },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setActivityFilter(pill.id)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors tabular-nums ${
                          activityFilter === pill.id
                            ? 'bg-[#0F2419] text-white'
                            : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  {onRefreshActivity && (
                    <button
                      type="button"
                      disabled={refreshingActivity}
                      onClick={async () => {
                        setRefreshingActivity(true);
                        try {
                          await onRefreshActivity();
                        } finally {
                          setRefreshingActivity(false);
                        }
                      }}
                      aria-label="Refresh activity audit"
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingActivity ? 'animate-spin' : ''}`}
                      />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {/* Live Now Section (Active Calls, Live Typing, Live Voice Recording & Online Members) */}
                {(activityFilter === 'all' || activityFilter === 'live') && (
                  <div className="rounded-2xl border border-[#E2EBE4] bg-white overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#E2EBE4] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                        <p className="text-xs font-semibold text-[#0F2419]">
                          Live Now
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                        {onlineMembersList.length} online · {liveActiveCalls.length}{' '}
                        call{liveActiveCalls.length === 1 ? '' : 's'} ·{' '}
                        {liveTypingCount} typing · {liveRecordingCount} recording
                      </span>
                    </div>

                    <div className="p-4 space-y-3">
                      {liveActiveCalls.length > 0 ||
                      liveChatActivities.length > 0 ? (
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
                            Live Calls, Typing &amp; Voice Recording
                          </p>

                          {/* Active 1-to-1 Voice & Video Calls */}
                          {liveActiveCalls.map((call) => {
                            const callerName =
                              profileById.get(call.callerId)?.full_name ||
                              'Family Member';
                            const peerName =
                              profileById.get(call.peerId)?.full_name ||
                              'Family Member';
                            const phaseLabel =
                              call.phase === 'connected'
                                ? call.callType === 'video'
                                  ? 'Active Video Call'
                                  : 'Active Voice Call'
                                : call.callType === 'video'
                                  ? 'Ringing Video Call'
                                  : 'Ringing Voice Call';
                            return (
                              <div
                                key={call.callId}
                                className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 h-8 rounded-full bg-[#15803D] text-white flex items-center justify-center shrink-0">
                                    {call.callType === 'video' ? (
                                      <Video className="w-4 h-4" />
                                    ) : (
                                      <Phone className="w-4 h-4" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#0F2419] truncate">
                                      {callerName} ➔ {peerName} • {phaseLabel}
                                    </p>
                                    <p className="text-[11px] text-[#4A6355] font-mono tabular-nums">
                                      Started{' '}
                                      {formatRelativeDeviceTime(call.startedAt)}
                                    </p>
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-semibold shrink-0">
                                  LIVE
                                </span>
                              </div>
                            );
                          })}

                          {/* Live Typing & Voice Note Recording */}
                          {liveChatActivities.map((act) => {
                            const actorName =
                              profileById.get(act.actorId)?.full_name ||
                              'Family Member';
                            const peerName =
                              profileById.get(act.peerId)?.full_name ||
                              'Family Member';
                            const isRecording = act.kind === 'recording_voice';
                            return (
                              <div
                                key={`${act.actorId}:${act.peerId}:${act.kind}`}
                                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                                  isRecording
                                    ? 'border-rose-200 bg-rose-50/75'
                                    : 'border-teal-200 bg-teal-50/75'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`w-8 h-8 rounded-full text-white flex items-center justify-center shrink-0 ${
                                      isRecording
                                        ? 'bg-rose-600'
                                        : 'bg-teal-600'
                                    }`}
                                  >
                                    {isRecording ? (
                                      <Mic className="w-4 h-4 animate-pulse" />
                                    ) : (
                                      <MessageSquare className="w-4 h-4" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#0F2419] truncate">
                                      {actorName} ➔ {peerName} •{' '}
                                      {isRecording
                                        ? 'Recording voice note...'
                                        : 'Typing message...'}
                                    </p>
                                    <p className="text-[11px] text-[#4A6355]">
                                      Live via Realtime Presence
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-white text-[10px] font-semibold shrink-0 ${
                                    isRecording
                                      ? 'bg-rose-600 animate-pulse'
                                      : 'bg-teal-600'
                                  }`}
                                >
                                  {isRecording ? 'RECORDING' : 'TYPING'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5 text-xs text-[#4A6355] flex items-center gap-2">
                          <Activity className="w-4 h-4 text-[#15803D] shrink-0" />
                          <span>
                            No active calls, typing, or voice note recordings right now.
                          </span>
                        </div>
                      )}

                      {/* Online Family Members */}
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6355]">
                          Online Members ({onlineMembersList.length})
                        </p>
                        {onlineMembersList.length === 0 ? (
                          <p className="text-xs text-[#4A6355]">
                            No other members are currently connected.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {onlineMembersList.map((member) => (
                              <div
                                key={member.id}
                                className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex items-center gap-2.5"
                              >
                                <div className="relative shrink-0">
                                  <Avatar
                                    src={member.avatar_url}
                                    name={member.full_name}
                                    size="sm"
                                  />
                                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-[#0F2419] truncate">
                                    {member.full_name}
                                  </p>
                                  <p className="text-[11px] text-[#4A6355] truncate">
                                    {formatMemberRelationAndTitle(member)}
                                  </p>
                                </div>
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                                  Online
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pairwise "Who Is Talking to Whom" Summary Cards */}
                {(activityFilter === 'all' ||
                  activityFilter === 'chat' ||
                  activityFilter === 'calls') && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#4A6355]">
                        Who Is Talking to Whom ({filteredPairs.length})
                      </p>
                      <span className="text-[11px] text-[#4A6355]">
                        Sender ➔ Receiver
                      </span>
                    </div>

                    {filteredPairs.length === 0 ? (
                      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-6 text-center space-y-1">
                        <p className="text-xs font-semibold text-[#0F2419]">
                          No sender-to-receiver interactions recorded yet
                        </p>
                        <p className="text-[11px] text-[#4A6355]">
                          Text messages, voice notes, and voice/video call pairs appear here in real time.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredPairs.map((pair) => {
                          const sender = profileById.get(pair.senderId);
                          const receiver = profileById.get(pair.receiverId);
                          const senderName =
                            sender?.full_name || 'Family Member';
                          const receiverName =
                            receiver?.full_name || 'Family Member';

                          return (
                            <div
                              key={pair.pairKey}
                              className={`rounded-2xl border bg-white p-3.5 space-y-2.5 ${
                                pair.liveCall || pair.liveChatKind
                                  ? 'border-emerald-300 bg-emerald-50/20'
                                  : 'border-[#E2EBE4]'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Avatar
                                    src={sender?.avatar_url}
                                    name={senderName}
                                    size="sm"
                                  />
                                  <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                                    {senderName}{' '}
                                    <span className="text-[#15803D] font-bold px-0.5">
                                      ➔
                                    </span>{' '}
                                    {receiverName}
                                  </p>
                                  <Avatar
                                    src={receiver?.avatar_url}
                                    name={receiverName}
                                    size="sm"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {pair.liveCall && (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-semibold">
                                      LIVE{' '}
                                      {pair.liveCall.callType === 'video'
                                        ? 'VIDEO'
                                        : 'VOICE'}
                                    </span>
                                  )}
                                  {pair.liveChatKind === 'recording_voice' && (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-semibold animate-pulse">
                                      RECORDING VOICE
                                    </span>
                                  )}
                                  {pair.liveChatKind === 'typing' && (
                                    <span className="px-2 py-0.5 rounded-full bg-teal-600 text-white text-[10px] font-semibold">
                                      TYPING
                                    </span>
                                  )}
                                  <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                                    {formatRelativeDeviceTime(pair.lastActiveAt)}
                                  </span>
                                </div>
                              </div>

                              {/* 4-Channel Breakdown Pills */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {activityFilter !== 'calls' &&
                                  (pair.textCount > 0 ||
                                    pair.liveChatKind === 'typing') && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] text-[#0F2419] font-medium">
                                      <MessageSquare className="w-3.5 h-3.5 text-[#15803D]" />
                                      <span>
                                        {pair.textCount} Text
                                        {pair.textCount === 1 ? '' : 's'}
                                        {pair.lastTextAt
                                          ? ` · ${formatRelativeDeviceTime(pair.lastTextAt)}`
                                          : ''}
                                      </span>
                                    </span>
                                  )}

                                {activityFilter !== 'calls' &&
                                  (pair.voiceNoteCount > 0 ||
                                    pair.liveChatKind === 'recording_voice') && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50/60 text-rose-900 font-medium">
                                      <Mic className="w-3.5 h-3.5 text-rose-600" />
                                      <span>
                                        {pair.voiceNoteCount} Voice Note
                                        {pair.voiceNoteCount === 1 ? '' : 's'}
                                        {pair.lastVoiceNoteAt
                                          ? ` · ${formatRelativeDeviceTime(pair.lastVoiceNoteAt)}`
                                          : ''}
                                      </span>
                                    </span>
                                  )}

                                {activityFilter !== 'calls' &&
                                  pair.mediaCount > 0 && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] text-[#4A6355] font-medium">
                                      <span>
                                        {pair.mediaCount} Photo/PDF
                                        {pair.lastMediaAt
                                          ? ` · ${formatRelativeDeviceTime(pair.lastMediaAt)}`
                                          : ''}
                                      </span>
                                    </span>
                                  )}

                                {activityFilter !== 'chat' &&
                                  (pair.voiceCallCount > 0 ||
                                    pair.lastVoiceCallStatus === 'Live') && (
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
                                        pair.lastVoiceCallStatus === 'Live'
                                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                          : pair.lastVoiceCallStatus === 'Missed'
                                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                                            : 'border-[#D4E2D7] bg-[#F2F6F3] text-[#14532D]'
                                      }`}
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                      <span>
                                        {pair.voiceCallCount} Voice Call
                                        {pair.voiceCallCount === 1 ? '' : 's'}
                                        {pair.lastVoiceCallStatus
                                          ? ` • ${pair.lastVoiceCallStatus}`
                                          : ''}
                                        {typeof pair.lastVoiceCallDuration ===
                                          'number' &&
                                        pair.lastVoiceCallDuration >= 0
                                          ? ` (${formatCallDurationTimer(pair.lastVoiceCallDuration)})`
                                          : ''}
                                      </span>
                                    </span>
                                  )}

                                {activityFilter !== 'chat' &&
                                  (pair.videoCallCount > 0 ||
                                    pair.lastVideoCallStatus === 'Live') && (
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
                                        pair.lastVideoCallStatus === 'Live'
                                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                          : pair.lastVideoCallStatus === 'Missed'
                                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                                            : 'border-[#D4E2D7] bg-[#F2F6F3] text-[#14532D]'
                                      }`}
                                    >
                                      <Video className="w-3.5 h-3.5" />
                                      <span>
                                        {pair.videoCallCount} Video Call
                                        {pair.videoCallCount === 1 ? '' : 's'}
                                        {pair.lastVideoCallStatus
                                          ? ` • ${pair.lastVideoCallStatus}`
                                          : ''}
                                        {typeof pair.lastVideoCallDuration ===
                                          'number' &&
                                        pair.lastVideoCallDuration >= 0
                                          ? ` (${formatCallDurationTimer(pair.lastVideoCallDuration)})`
                                          : ''}
                                      </span>
                                    </span>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Chronological Interaction & Audit Timeline */}
                {activityFilter !== 'live' && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#4A6355] px-1">
                      Recent Interaction Timeline ({filteredTimeline.length})
                    </p>
                    {filteredTimeline.length === 0 ? (
                      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-1">
                        <p className="text-sm font-semibold text-[#0F2419]">
                          No activity entries yet
                        </p>
                        <p className="text-xs text-[#4A6355]">
                          {activityFilter === 'calls'
                            ? 'Voice and video call history will appear here automatically.'
                            : activityFilter === 'chat'
                              ? 'Text messages and voice notes sent between family members will appear here.'
                              : activityFilter === 'deleted'
                                ? 'Deleted messages and cleared chat events will appear here.'
                                : 'Text messages, voice notes, calls, and deleted chat events appear here in real time.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {filteredTimeline.map((item) => {
                          const actor = profileById.get(item.actorId);
                          const peer = item.peerId
                            ? profileById.get(item.peerId)
                            : undefined;
                          const actorName = actor?.full_name || 'Family Member';
                          const peerName = peer?.full_name || 'Family Member';

                          if (item.category === 'call') {
                            const statusBadgeClass =
                              item.callStatus === 'Completed'
                                ? 'bg-[#DCFCE7] text-[#14532D] border-emerald-200'
                                : item.callStatus === 'Missed'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-red-50 text-red-700 border-red-200';
                            return (
                              <div
                                key={item.id}
                                className="rounded-2xl border border-[#E2EBE4] bg-white p-3.5 flex items-start gap-3"
                              >
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    item.callStatus === 'Completed'
                                      ? 'bg-[#F2F6F3] text-[#15803D]'
                                      : item.callStatus === 'Missed'
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-red-50 text-red-600'
                                  }`}
                                >
                                  {item.callStatus === 'Missed' ? (
                                    <PhoneMissed className="w-4 h-4" />
                                  ) : item.callStatus === 'Declined' ||
                                    item.callStatus === 'Cancelled' ? (
                                    <PhoneOff className="w-4 h-4" />
                                  ) : item.callType === 'video' ? (
                                    <Video className="w-4 h-4" />
                                  ) : (
                                    <Phone className="w-4 h-4" />
                                  )}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-semibold text-[#0F2419] truncate">
                                      {actorName} ➔ {peerName}
                                    </p>
                                    <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                                      {new Date(item.createdAt).toLocaleString()}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="px-2 py-0.5 rounded-md border border-[#E2EBE4] bg-[#FAFBF9] font-medium text-[#0F2419]">
                                      {item.eventLabel}
                                    </span>
                                    {item.callStatus && (
                                      <span
                                        className={`px-2 py-0.5 rounded-md border font-semibold ${statusBadgeClass}`}
                                      >
                                        {item.callStatus}
                                      </span>
                                    )}
                                    {typeof item.durationSeconds === 'number' &&
                                      item.durationSeconds >= 0 && (
                                        <span className="px-2 py-0.5 rounded-md border border-[#E2EBE4] bg-[#FAFBF9] font-mono tabular-nums text-[#4A6355]">
                                          {formatCallDurationTimer(
                                            item.durationSeconds
                                          )}
                                        </span>
                                      )}
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          if (
                            item.category === 'text' ||
                            item.category === 'voice_note' ||
                            item.category === 'media'
                          ) {
                            const isVoice = item.category === 'voice_note';
                            return (
                              <div
                                key={item.id}
                                className="rounded-2xl border border-[#E2EBE4] bg-white p-3.5 flex items-start gap-3"
                              >
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    isVoice
                                      ? 'bg-rose-50 text-rose-600'
                                      : 'bg-[#F2F6F3] text-[#15803D]'
                                  }`}
                                >
                                  {isVoice ? (
                                    <Mic className="w-4 h-4" />
                                  ) : (
                                    <MessageSquare className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-semibold text-[#0F2419] truncate">
                                      {actorName} ➔ {peerName}
                                    </p>
                                    <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                                      {new Date(item.createdAt).toLocaleString()}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span
                                      className={`px-2 py-0.5 rounded-md border font-semibold ${
                                        isVoice
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : 'bg-[#FAFBF9] text-[#14532D] border-[#D4E2D7]'
                                      }`}
                                    >
                                      {item.eventLabel}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={item.id}
                              className="rounded-2xl border border-[#E2EBE4] bg-white p-3.5 flex items-start gap-3"
                            >
                              <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                                <Trash2 className="w-4 h-4" />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-semibold text-[#0F2419]">
                                    {item.summary}
                                  </p>
                                  <span className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                                    {new Date(item.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="px-2 py-0.5 rounded-md border border-red-200 bg-red-50 font-semibold text-red-700">
                                    {item.eventLabel}
                                  </span>
                                  {peer && (
                                    <span className="text-[#4A6355]">
                                      Chat with {peerName}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* SUPER ADMIN ONLY: TAB DEVICES (Session & Device Security Audit) */}
          {isSuperAdminMode && activeTab === 'devices' && (
            <div className="space-y-4">
              {devicesTableMissing && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-amber-950">
                      Device Audit Table Not Initialized Yet
                    </p>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Run the ready <strong>Device &amp; Security Audit SQL</strong> snippet in Supabase SQL Editor to start capturing device, ISP, and location telemetry.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSqlType('device_audit');
                      setActiveTab('database');
                    }}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0"
                  >
                    Open Device Audit SQL
                  </button>
                </div>
              )}

              {/* Search + Refresh Bar */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={deviceSearch}
                    onChange={(e) => setDeviceSearch(e.target.value)}
                    placeholder="Search by name, brand, model, operator, Android ID, IMEI..."
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                  />
                </div>
                {onRefreshDevices && (
                  <button
                    type="button"
                    disabled={refreshingDevices}
                    onClick={async () => {
                      setRefreshingDevices(true);
                      try {
                        await onRefreshDevices();
                      } finally {
                        setRefreshingDevices(false);
                      }
                    }}
                    aria-label="Refresh device audit list"
                    title="Refresh devices"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#14532D] flex items-center justify-center shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${refreshingDevices ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
              </div>

              {/* 3 Device Audit KPI Cards */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5">
                  <p className="text-[11px] text-[#4A6355]">Total Devices</p>
                  <p className="text-lg font-semibold text-[#0F2419] font-mono tabular-nums">
                    {visibleDevices.length}
                  </p>
                </div>
                <div
                  className={`rounded-xl border px-3.5 py-2.5 ${
                    suspiciousDevicesCount > 0
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-[#E2EBE4] bg-[#FAFBF9]'
                  }`}
                >
                  <p className="text-[11px] text-[#4A6355]">Suspicious</p>
                  <p
                    className={`text-lg font-semibold font-mono tabular-nums ${
                      suspiciousDevicesCount > 0
                        ? 'text-amber-800'
                        : 'text-[#0F2419]'
                    }`}
                  >
                    {suspiciousDevicesCount}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5">
                  <p className="text-[11px] text-[#4A6355]">Blocked</p>
                  <p className="text-lg font-semibold text-red-700 font-mono tabular-nums">
                    {blockedDevicesCount}
                  </p>
                </div>
              </div>

              {/* Clean White Device Cards */}
              {filteredDevices.length === 0 ? (
                <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-8 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#0F2419]">
                    {visibleDevices.length === 0
                      ? 'No devices logged yet'
                      : 'No matching devices found'}
                  </p>
                  <p className="text-xs text-[#4A6355]">
                    {visibleDevices.length === 0
                      ? 'Device telemetry logs automatically whenever a family member signs in or opens the app.'
                      : 'Try searching by member name, browser, city, or telecom ISP.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredDevices.map((device) => {
                    const owner = profileById.get(device.user_id);
                    const ownerName = owner?.full_name || 'Family Member';
                    const isp = getIspBadgeVisual(device.network_isp);
                    const deviceInfo = resolveDeviceDisplayInfo(device);
                    const batteryInfo = formatDeviceBatteryDisplay(
                      device.battery_level,
                      device.is_charging
                    );
                    const isOnline = isDeviceLiveOnline({
                      device,
                      onlineUserIds,
                      onlineDeviceIds,
                      allDevices: visibleDevices,
                    });
                    const suspicious = isDeviceSuspicious(device, visibleDevices);
                    const locationLabel =
                      [device.city, device.country].filter(Boolean).join(', ') ||
                      'Location unavailable';
                    const userDeviceCount = visibleDevices.filter(
                      (d) => d.user_id === device.user_id
                    ).length;
                    const effectivelyTrustedSamePhone =
                      isSamePhoneAsTrustedDevice(device, visibleDevices);
                    const isUntrustedMultiDevice =
                      userDeviceCount > 1 &&
                      !device.is_trusted &&
                      !device.is_blocked &&
                      !effectivelyTrustedSamePhone;

                    return (
                      <div
                        key={device.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedDeviceId(device.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedDeviceId(device.id);
                          }
                        }}
                        className={`w-full text-left rounded-2xl border p-3.5 sm:p-4 bg-white transition-all hover:border-[#15803D]/45 hover:shadow-xs cursor-pointer flex items-center justify-between gap-3 ${
                          device.is_blocked
                            ? 'border-red-200 bg-red-50/25'
                            : isUntrustedMultiDevice || suspicious
                              ? 'border-amber-200'
                              : 'border-[#E2EBE4]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            src={owner?.avatar_url}
                            name={ownerName}
                            size="md"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-semibold text-sm text-[#0F2419] truncate">
                                {ownerName}
                              </p>
                              {isOnline ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                  Online
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                  Offline
                                </span>
                              )}
                              {device.is_blocked ? (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-red-100 text-red-700">
                                  Blocked
                                </span>
                              ) : device.is_trusted || effectivelyTrustedSamePhone ? (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#DCFCE7] text-[#14532D]">
                                  Trusted
                                </span>
                              ) : isUntrustedMultiDevice ? (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-900">
                                  New Device · 5s Video Required
                                </span>
                              ) : suspicious ? (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-900">
                                  Suspicious
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#4A6355]">
                              <span className="inline-flex items-center gap-1.5">
                                {deviceInfo.isDesktop ? (
                                  <Laptop className="w-3.5 h-3.5 text-[#4A6355] shrink-0" />
                                ) : (
                                  <Smartphone className="w-3.5 h-3.5 text-[#4A6355] shrink-0" />
                                )}
                                <span className="font-medium text-[#1F3A2B]">
                                  {deviceInfo.listLabel}
                                </span>
                                <span>•</span>
                                <span>{device.browser}</span>
                                <span>•</span>
                                <span>{device.os}</span>
                                <span>•</span>
                              </span>

                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${isp.pillClass}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${isp.dotClass}`}
                                />
                                {isp.label}
                              </span>

                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                                  batteryInfo.tone === 'charging'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : batteryInfo.tone === 'low'
                                      ? 'bg-red-50 border-red-200 text-red-800'
                                      : batteryInfo.tone === 'normal'
                                        ? 'bg-[#F2F6F3] border-[#D4E2D7] text-[#14532D]'
                                        : 'bg-slate-50 border-slate-200 text-slate-500'
                                }`}
                              >
                                {batteryInfo.isCharging ? (
                                  <BatteryCharging className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                ) : (
                                  <Battery className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>{batteryInfo.label}</span>
                              </span>

                              {device.network_operator &&
                                device.network_operator.trim().toLowerCase() !==
                                  isp.label.trim().toLowerCase() && (
                                  <span
                                    title="Mobile Network Operator"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-sky-800 text-[11px] font-semibold"
                                  >
                                    <span>SIM: {device.network_operator}</span>
                                  </span>
                                )}

                              {device.android_id && (
                                <span
                                  title="Android Unique Device ID"
                                  className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#E2EBE4] bg-[#FAFBF9] text-[#355042] font-mono text-[10px] tabular-nums"
                                >
                                  ID: {device.android_id.slice(0, 6)}…
                                  {device.android_id.slice(-4)}
                                </span>
                              )}

                              {(device.emergency_imei ||
                                device.emergency_imei_2) && (
                                <span
                                  title="Member saved optional emergency IMEI in vault"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800 text-[10.5px] font-semibold"
                                >
                                  <Lock className="w-3 h-3 shrink-0" />
                                  <span>
                                    {device.emergency_imei &&
                                    device.emergency_imei_2
                                      ? '2 IMEIs Saved'
                                      : 'IMEI Saved'}
                                  </span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right space-y-0.5 hidden sm:block">
                            <p className="text-xs font-medium text-[#0F2419] whitespace-nowrap">
                              {formatRelativeDeviceTime(device.last_active_at)}
                            </p>
                            <p className="text-[11px] text-[#4A6355] truncate max-w-[160px]">
                              {locationLabel}
                            </p>
                          </div>

                          {onUpdateDeviceSecurity && (
                            <button
                              type="button"
                              disabled={busyDeviceAction !== null}
                              title="Sign out ONLY this device (keeps member's other devices logged in)"
                              onClick={async (e) => {
                                e.stopPropagation();
                                setBusyDeviceAction('force_logout');
                                try {
                                  await onUpdateDeviceSecurity(
                                    device.id,
                                    'force_logout'
                                  );
                                } finally {
                                  setBusyDeviceAction(null);
                                }
                              }}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-[#0F2419] text-xs font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Logout</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUPER ADMIN ONLY: TAB HEATMAP */}
          {isSuperAdminMode && activeTab === 'heatmap' && (
            <AdminDeviceMaps
              mode="heatmap"
              devices={visibleDevices}
              profiles={profiles}
            />
          )}

          {/* SUPER ADMIN ONLY: TAB SIGNAL */}
          {isSuperAdminMode && activeTab === 'signal' && (
            <AdminDeviceMaps
              mode="signal"
              devices={visibleDevices}
              profiles={profiles}
            />
          )}

          {/* SUPER ADMIN ONLY: TAB SOS ALERTS */}
          {isSuperAdminMode && activeTab === 'sos' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                      Family SOS Emergency Alerts ({sosAlerts.length})
                    </p>
                    <p className="text-xs text-[#4A6355] leading-relaxed">
                      Every SOS alert automatically notifies the Super Admin alongside the member&rsquo;s selected trusted family contacts with exact GPS pin and emergency voice note evidence.
                    </p>
                  </div>
                </div>
                {sosTableMissing && (
                  <button
                    type="button"
                    onClick={() => {
                      setSqlType('sos_system');
                      setActiveTab('database');
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold shrink-0"
                  >
                    Open SOS SQL Setup
                  </button>
                )}
              </div>

              {sosTableMissing && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                  The <code className="font-mono font-semibold">public.sos_alerts</code> table is not initialized in Supabase yet. Run <strong className="font-semibold">SOS &amp; Settings SQL</strong> in the Database &amp; SQL tab.
                </div>
              )}

              <SosAlertsFeed
                alerts={sosAlerts}
                profiles={profiles}
                currentUserId={currentUser.id}
                acknowledgingId={acknowledgingSosId}
                onAcknowledgeAlert={
                  onAcknowledgeSosAlert
                    ? async (alertId, note) => {
                        setAcknowledgingSosId(alertId);
                        try {
                          await onAcknowledgeSosAlert(alertId, note);
                        } finally {
                          setAcknowledgingSosId(null);
                        }
                      }
                    : undefined
                }
                onResolveAlert={async (alertId) => {
                  if (!onResolveSosAlert) return false;
                  return onResolveSosAlert(alertId);
                }}
                emptyTitle="No Family SOS Alerts"
                emptySubtitle="Whenever any family member triggers the red SOS button, their live GPS pin, quick message, and emergency voice note will appear here immediately."
              />
            </div>
          )}

          {/* TAB 4: DATABASE CONNECTION, STORAGE CLEANUP & SQL MIGRATION VIEWER (STRICTLY SUPER ADMIN ONLY) */}
          {isSuperAdminMode && activeTab === 'database' && (
            <div className="space-y-4">
              <AdminStorageBatteryMeter
                stats={usageStats}
                loading={loadingUsageStats}
                error={usageStatsError}
                cleanupDelta={cleanupDelta}
                copiedSql={copiedSql === 'storage'}
                onRefresh={() => void refreshUsageStats()}
                onCopyUsageSql={() => void handleCopySql('storage')}
              />

              {/* Free-Tier Storage Optimization & Media Cleanup */}
              <div className="rounded-2xl border border-[#15803D]/25 bg-[#F2F6F3] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <HardDrive className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                        Free-Tier Media Storage Optimizer (500 MB DB · 1 GB Storage)
                      </p>
                      <p className="text-xs text-[#2E523A] leading-relaxed">
                        Avatars &amp; chat photos auto-compress to ≤1080px WebP/JPEG (~120–180 KB). Expired 24h clips auto-purge on open. Choose an age window below to preview exact file count &amp; MB, optionally back up to an Encrypted PDF first, and delete old media safely (text messages stay 100% intact).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cleaningMedia || cleanupDialogBusyMode !== null}
                    onClick={async () => {
                      await executeMediaCleanupWithStats(false, false);
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#15803D]/35 bg-white hover:bg-[#E8F2EB] text-[#14532D] text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-55"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${cleaningMedia ? 'animate-spin' : ''}`} />
                    {cleaningMedia ? 'Cleaning...' : 'Purge 24h Clips'}
                  </button>
                </div>

                {/* 7-Day, 15-Day & 30-Day Manual Media Cleanup Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
                  {([7, 15, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      disabled={cleaningMedia || cleanupDialogBusyMode !== null}
                      onClick={() => void openAgeCleanupDialog(days)}
                      className={`min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-55 ${
                        days === 30
                          ? 'bg-[#15803D] hover:bg-[#14532D] text-white shadow-xs'
                          : days === 15
                            ? 'bg-[#0F2419] hover:bg-[#14532D] text-white shadow-xs'
                            : 'bg-white hover:bg-amber-50 text-[#0F2419] border border-[#C9DBD0] hover:border-amber-300'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Clean Media (&gt; {days} Days)</span>
                    </button>
                  ))}
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[#14532D] cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={autoClean30dChatMedia}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoClean30dChatMedia(next);
                      setAutoCleanOldChatMediaEnabled(next);
                      if (!next) setAutoClean30dNotice(null);
                    }}
                    className="w-4 h-4 rounded accent-[#15803D] mt-0.5 shrink-0"
                  />
                  <span className="leading-relaxed">
                    Auto-clean chat media older than 30 days on Dashboard open —{' '}
                    <strong className="font-semibold">
                      backs up to Encrypted PDF Archive Vault first
                    </strong>{' '}
                    (keeps all text messages &amp; SOS evidence intact)
                  </span>
                </label>

                {autoClean30dChatMedia &&
                  !archivePasswordSavedLocally &&
                  !archiveUnlockedPassword &&
                  !autoClean30dNotice && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        Set or unlock your Archive Master Password once below so automatic 30-day cleanup can encrypt &amp; save PDFs before deleting media.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          document
                            .getElementById('super-admin-archive-vault-card')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold shrink-0"
                      >
                        Set / Unlock PDF Password
                      </button>
                    </div>
                  )}

                {autoClean30dNotice && (
                  <div className="rounded-xl border border-[#15803D]/30 bg-white px-3 py-2 flex items-start justify-between gap-2 text-[11px] text-[#0F2419]">
                    <span className="flex items-start gap-1.5 leading-relaxed">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                      <span>{autoClean30dNotice}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoClean30dNotice(null)}
                      className="text-[#4A6355] hover:text-[#0F2419] shrink-0"
                      aria-label="Dismiss notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {lastCleanupSummary && (
                  <div className="rounded-xl bg-white border border-[#E2EBE4] px-3.5 py-2.5 text-xs text-[#0F2419] space-y-1">
                    <p className="font-mono tabular-nums">
                      Last Cleanup ({new Date(lastCleanupSummary.ranAt).toLocaleTimeString()}):{' '}
                      <span className="font-semibold text-[#15803D]">
                        {lastCleanupSummary.verificationVideosRemoved} verification file(s) (&gt;24h)
                      </span>
                      ,{' '}
                      <span className="font-semibold text-[#15803D]">
                        {lastCleanupSummary.chatMediaFilesRemoved} chat media file(s) (&gt;{lastCleanupSummary.chatMediaRetentionDays ?? 30}d)
                      </span>
                      ,{' '}
                      <span className="font-semibold text-[#15803D]">
                        {lastCleanupSummary.safeCheckInSelfiesRemoved ?? 0} Safe Check-In selfie(s) (&gt;24h)
                      </span>{' '}
                      removed ·{' '}
                      {lastCleanupSummary.verificationDbCleared +
                        lastCleanupSummary.chatMediaDbCleared}{' '}
                      DB media link(s) cleared ·{' '}
                      <span className="font-semibold text-[#15803D]">
                        Freed {formatBytesCompactLabel(lastCleanupSummary.estimatedBytesFreed)}
                      </span>
                      .
                    </p>
                    {lastCleanupSummary.errors.length > 0 && (
                      <p className="text-[11px] text-amber-800">
                        Note: {lastCleanupSummary.errors.join(' · ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Monthly Tamper-Proof, Password-Encrypted Pre-Deletion PDF Archive Vault (STRICTLY SUPER ADMIN ONLY) */}
              <div
                id="super-admin-archive-vault-card"
                className="rounded-2xl border border-[#15803D]/30 bg-white p-4 space-y-4 shadow-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#0F2419] text-[#86EFAC] flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          Tamper-Proof Monthly Encrypted PDF Archive Vault
                        </p>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold ${
                            stagedTotalBytes === 0
                              ? 'bg-[#F2F6F3] text-[#15803D] border border-[#D4E2D7]'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {stagedTotalBytes === 0
                            ? 'Bucket: 0 KB (Clean)'
                            : `Staged: ${formatArchiveBytes(stagedTotalBytes)}`}
                        </span>
                      </div>
                      <p className="text-xs text-[#4A6355] leading-relaxed">
                        Compiles all 1-to-1 family threads, compressed photo thumbnails, voice note durations, and call logs into a flattened high-DPI PDF with clickable index links, UTC + SHA-256 tamper seal on every page, and Master Password encryption.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Layer 1: Unified Archive Master Password */}
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0F2419]">
                      <KeyRound className="w-4 h-4 text-[#15803D]" />
                      <span>
                        Layer 1 · Archive Master Password (Required to Generate &amp; Open PDFs)
                      </span>
                    </div>
                    {archiveUnlockedPassword && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setArchiveRotatingPassword((v) => !v);
                            setArchivePasswordError(null);
                            setArchivePasswordSuccess(null);
                          }}
                          className="text-[11px] font-semibold text-[#15803D] hover:underline"
                        >
                          {archiveRotatingPassword
                            ? 'Cancel Change'
                            : 'Change Password'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            manualVaultLockedRef.current = true;
                            setArchiveUnlockedPassword(null);
                            setArchiveUnlockInput('');
                            setArchiveRotatingPassword(false);
                          }}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white text-[11px] font-semibold text-[#4A6355] hover:bg-[#F2F6F3]"
                        >
                          Lock Vault
                        </button>
                      </div>
                    )}
                  </div>

                  {archiveLoadingStatus && !archivePasswordStatus ? (
                    <div className="flex items-center gap-2 text-xs text-[#4A6355]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Checking Archive Master Password configuration...
                    </div>
                  ) : !archivePasswordStatus?.configured ||
                    archiveRotatingPassword ? (
                    <div className="space-y-2.5">
                      <p className="text-[11px] text-[#4A6355]">
                        {archiveRotatingPassword
                          ? 'Set a new memorable Archive Master Password (used to encrypt future PDF exports).'
                          : 'Set one consistent Archive Master Password once. Every monthly PDF will be encrypted with this password (minimum 6 characters).'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="relative">
                          <input
                            type={archiveShowPassword ? 'text' : 'password'}
                            value={archiveSetupDraft}
                            onChange={(e) => setArchiveSetupDraft(e.target.value)}
                            placeholder={`New Archive Password (min ${VAULT_SECRET_MIN_LENGTH} chars)`}
                            className="w-full min-h-[40px] px-3 pr-9 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                          />
                          <button
                            type="button"
                            onClick={() => setArchiveShowPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A6355]"
                            aria-label="Toggle password visibility"
                          >
                            {archiveShowPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <input
                          type={archiveShowPassword ? 'text' : 'password'}
                          value={archiveSetupConfirm}
                          onChange={(e) => setArchiveSetupConfirm(e.target.value)}
                          placeholder="Confirm Archive Master Password"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={archivePasswordBusy}
                        onClick={async () => {
                          setArchivePasswordError(null);
                          setArchivePasswordSuccess(null);
                          if (archiveSetupDraft.trim().length < VAULT_SECRET_MIN_LENGTH) {
                            setArchivePasswordError(
                              `Password must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`
                            );
                            return;
                          }
                          if (archiveSetupDraft !== archiveSetupConfirm) {
                            setArchivePasswordError('Passwords do not match.');
                            return;
                          }
                          setArchivePasswordBusy(true);
                          try {
                            const res = await setArchiveMasterPassword(
                              archiveSetupDraft,
                              currentUser.id
                            );
                            if (!res.ok || !res.hash) {
                              setArchivePasswordError(
                                res.error ||
                                  'Saved locally only — run Archive Vault SQL below to persist in Supabase.'
                              );
                            }
                            manualVaultLockedRef.current = false;
                            setArchivePasswordStatus({
                              configured: true,
                              hash: res.hash,
                              tableMissing: res.tableMissing,
                            });
                            setArchiveUnlockedPassword(archiveSetupDraft);
                            const savedLocal = await saveAutoArchivePasswordLocally(
                              currentUser.id,
                              archiveSetupDraft
                            );
                            setArchivePasswordSavedLocally(savedLocal);
                            setAutoClean30dNotice(null);
                            setArchiveSetupDraft('');
                            setArchiveSetupConfirm('');
                            setArchiveRotatingPassword(false);
                            setArchivePasswordSuccess(
                              res.ok
                                ? 'Archive Master Password saved & vault unlocked (ready for 1-tap & 30d auto-backup).'
                                : 'Vault unlocked locally (run Archive Vault SQL below to sync to Supabase).'
                            );
                          } finally {
                            setArchivePasswordBusy(false);
                          }
                        }}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-55"
                      >
                        {archivePasswordBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        Save &amp; Unlock Archive Vault
                      </button>
                    </div>
                  ) : !archiveUnlockedPassword ? (
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <input
                            type={archiveShowPassword ? 'text' : 'password'}
                            value={archiveUnlockInput}
                            onChange={(e) => setArchiveUnlockInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void (async () => {
                                  setArchivePasswordError(null);
                                  setArchivePasswordBusy(true);
                                  try {
                                    const ok = await verifyArchiveMasterPassword(
                                      archiveUnlockInput,
                                      archivePasswordStatus?.hash ?? null
                                    );
                                    if (!ok) {
                                      setArchivePasswordError(
                                        'Incorrect Archive Master Password.'
                                      );
                                      return;
                                    }
                                    manualVaultLockedRef.current = false;
                                    setArchiveUnlockedPassword(archiveUnlockInput);
                                    const savedLocal =
                                      await saveAutoArchivePasswordLocally(
                                        currentUser.id,
                                        archiveUnlockInput
                                      );
                                    setArchivePasswordSavedLocally(savedLocal);
                                    setAutoClean30dNotice(null);
                                    setArchiveUnlockInput('');
                                    setArchivePasswordSuccess(
                                      'Archive Vault unlocked & saved encrypted on this device for auto-backup.'
                                    );
                                  } finally {
                                    setArchivePasswordBusy(false);
                                  }
                                })();
                              }
                            }}
                            placeholder="Enter Archive Master Password to unlock generator..."
                            className="w-full min-h-[40px] px-3 pr-9 rounded-xl border border-[#E2EBE4] bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                          />
                          <button
                            type="button"
                            onClick={() => setArchiveShowPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A6355]"
                            aria-label="Toggle password visibility"
                          >
                            {archiveShowPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={archivePasswordBusy || !archiveUnlockInput}
                          onClick={async () => {
                            setArchivePasswordError(null);
                            setArchivePasswordSuccess(null);
                            setArchivePasswordBusy(true);
                            try {
                              const ok = await verifyArchiveMasterPassword(
                                archiveUnlockInput,
                                archivePasswordStatus?.hash ?? null
                              );
                              if (!ok) {
                                setArchivePasswordError(
                                  'Incorrect Archive Master Password.'
                                );
                                return;
                              }
                              manualVaultLockedRef.current = false;
                              setArchiveUnlockedPassword(archiveUnlockInput);
                              const savedLocal =
                                await saveAutoArchivePasswordLocally(
                                  currentUser.id,
                                  archiveUnlockInput
                                );
                              setArchivePasswordSavedLocally(savedLocal);
                              setAutoClean30dNotice(null);
                              setArchiveUnlockInput('');
                              setArchivePasswordSuccess(
                                'Archive Vault unlocked & saved encrypted on this device for auto-backup.'
                              );
                            } finally {
                              setArchivePasswordBusy(false);
                            }
                          }}
                          className="min-h-[40px] px-4 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-55 shrink-0"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          Unlock Archive Vault
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#15803D] font-semibold">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>
                          Vault Unlocked · Generated PDFs require your Archive Master Password to open.
                        </span>
                      </div>
                      {archivePasswordSavedLocally && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E8F4EC] border border-[#C6E2CF] text-[10px] font-semibold text-[#14532D]">
                          <Lock className="w-2.5 h-2.5" />
                          Saved for Auto-Backup
                        </span>
                      )}
                    </div>
                  )}

                  {archivePasswordError && (
                    <p className="text-[11px] text-red-700 font-medium">
                      {archivePasswordError}
                    </p>
                  )}
                  {archivePasswordSuccess && (
                    <p className="text-[11px] text-[#15803D] font-medium">
                      {archivePasswordSuccess}
                    </p>
                  )}
                </div>

                {/* Layer 2: Period Selection & Tamper-Proof PDF Generator */}
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F2419] flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-[#15803D]" />
                      Layer 2 · Compile &amp; Encrypt Pre-Deletion PDF
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setArchivePeriodMode('rolling_30d')}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          archivePeriodMode === 'rolling_30d'
                            ? 'bg-[#15803D] text-white'
                            : 'bg-white border border-[#E2EBE4] text-[#4A6355]'
                        }`}
                      >
                        Past 30 Days (Pre-Deletion)
                      </button>
                      <button
                        type="button"
                        onClick={() => setArchivePeriodMode('month')}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          archivePeriodMode === 'month'
                            ? 'bg-[#15803D] text-white'
                            : 'bg-white border border-[#E2EBE4] text-[#4A6355]'
                        }`}
                      >
                        Specific Month
                      </button>
                      {archivePeriodMode === 'month' && (
                        <input
                          type="month"
                          value={archiveMonthKey}
                          onChange={(e) => setArchiveMonthKey(e.target.value)}
                          className="min-h-[32px] px-2 rounded-lg border border-[#E2EBE4] bg-white text-[11px] text-[#0F2419]"
                        />
                      )}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-[#2E523A] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={archiveStageInBucket}
                      onChange={(e) => setArchiveStageInBucket(e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-[#15803D]"
                    />
                    <span>
                      Also stage encrypted PDF in private <code className="font-mono">admin-archives</code> bucket (purge immediately after downloading to keep 0 KB storage)
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={archiveGenerating || !archiveUnlockedPassword}
                      onClick={async () => {
                        if (!archiveUnlockedPassword) return;
                        setArchiveGenerating(true);
                        setArchiveNotice(null);
                        setArchiveProgress({
                          phase: 'fetching',
                          label: 'Starting encrypted archive build...',
                          percent: 5,
                        });
                        try {
                          const result =
                            await generateEncryptedMonthlyArchivePdf({
                              archiveMasterPassword: archiveUnlockedPassword,
                              currentUser,
                              profiles,
                              fallbackMessages: chatMessages,
                              periodMode: archivePeriodMode,
                              monthKey: archiveMonthKey,
                              stageInBucket: archiveStageInBucket,
                              onProgress: (p) => setArchiveProgress(p),
                            });
                          setLastGeneratedArchive(result);
                          const dl = await triggerLocalPdfDownload(
                            result.blob,
                            result.fileName
                          );
                          const savedNative =
                            dl.ok &&
                            dl.mode === 'native_downloads' &&
                            Boolean(dl.canOpen && dl.cacheFileName);
                          if (savedNative && dl.cacheFileName) {
                            setLastSavedNativePdf({
                              cacheFileName: dl.cacheFileName,
                              displayName: dl.fileName,
                            });
                          }
                          if (result.stagedPath) {
                            await refreshArchiveVaultState(currentUser.id);
                          }
                          if (!dl.ok) {
                            setArchiveNotice(
                              `Encrypted ${result.fileName} (${formatArchiveBytes(result.blob.size)}) was compiled, but saving failed: ${dl.error || 'Unknown error'}. Tap Re-Download PDF below to retry.`
                            );
                          } else if (result.rpcMissing) {
                            const prefix =
                              dl.mode === 'native_downloads'
                                ? `${dl.savedToPublicDownloads ? 'Saved to Downloads' : 'Saved PDF'}: ${dl.fileName}. `
                                : '';
                            setArchiveNotice(
                              `${prefix}Archive RPC not found in Supabase yet — exported local cached threads only. Copy and run "Monthly Archive Vault SQL" below to export all family threads and enable private staging.`
                            );
                            setSqlType('archive_vault');
                          } else if (result.stagedError) {
                            const saveLabel =
                              dl.mode === 'native_downloads'
                                ? `${dl.savedToPublicDownloads ? 'Saved to Downloads' : 'Saved PDF'}: ${dl.fileName}`
                                : 'Encrypted PDF downloaded locally';
                            setArchiveNotice(
                              `${saveLabel} (${formatArchiveBytes(result.blob.size)}). Staging note: ${result.stagedError}`
                            );
                          } else if (dl.mode === 'native_downloads') {
                            setArchiveNotice(
                              `${dl.savedToPublicDownloads ? 'Saved to Downloads' : 'Saved PDF'}: ${dl.fileName} (${formatArchiveBytes(result.blob.size)}).`
                            );
                          } else {
                            setArchiveNotice(
                              `Encrypted ${result.fileName} (${formatArchiveBytes(result.blob.size)}) downloaded cleanly.`
                            );
                          }
                        } catch (err) {
                          setArchiveNotice(
                            err instanceof Error
                              ? err.message
                              : 'Unable to generate encrypted archive PDF.'
                          );
                        } finally {
                          setArchiveGenerating(false);
                        }
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {archiveGenerating ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      {archiveGenerating
                        ? 'Compiling & Encrypting PDF...'
                        : 'Generate & Download Encrypted PDF'}
                    </button>

                    {!archiveUnlockedPassword && (
                      <span className="text-[11px] text-[#4A6355]">
                        Unlock Layer 1 above to enable PDF export.
                      </span>
                    )}
                  </div>

                  {archiveGenerating && archiveProgress && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-[#14532D] font-medium">
                        <span>{archiveProgress.label}</span>
                        <span className="font-mono">{archiveProgress.percent}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E2EBE4] overflow-hidden">
                        <div
                          className="h-full bg-[#15803D] transition-all duration-300"
                          style={{ width: `${archiveProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {archiveNotice && (
                    <div className="text-[11px] text-[#0F2419] bg-white border border-[#D4E2D7] rounded-xl px-3 py-2 space-y-2 leading-relaxed">
                      <p>{archiveNotice}</p>
                      {lastSavedNativePdf && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const openRes = await openNativeArchivePdf(
                                lastSavedNativePdf.cacheFileName,
                                'view',
                                lastSavedNativePdf.displayName
                              );
                              if (!openRes.ok && openRes.error) {
                                setArchiveNotice(openRes.error);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Open PDF
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const shareRes = await openNativeArchivePdf(
                                lastSavedNativePdf.cacheFileName,
                                'share',
                                lastSavedNativePdf.displayName
                              );
                              if (!shareRes.ok && shareRes.error) {
                                setArchiveNotice(shareRes.error);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#F2F6F3] hover:bg-[#E2EBE4] text-[#14532D] border border-[#D4E2D7] text-[11px] font-semibold flex items-center gap-1"
                          >
                            <Share2 className="w-3 h-3" />
                            Share
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {lastGeneratedArchive && (
                    <div className="rounded-xl bg-white border border-[#15803D]/25 p-3 space-y-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F2419]">
                          Latest Export: {lastGeneratedArchive.fileName} (
                          {formatArchiveBytes(lastGeneratedArchive.blob.size)})
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={savingLocalPdf}
                            onClick={async () => {
                              setSavingLocalPdf(true);
                              try {
                                const dl = await triggerLocalPdfDownload(
                                  lastGeneratedArchive.blob,
                                  lastGeneratedArchive.fileName
                                );
                                if (!dl.ok) {
                                  setArchiveNotice(
                                    dl.error || 'Could not save PDF to Downloads.'
                                  );
                                } else if (dl.mode === 'native_downloads') {
                                  if (dl.canOpen && dl.cacheFileName) {
                                    setLastSavedNativePdf({
                                      cacheFileName: dl.cacheFileName,
                                      displayName: dl.fileName,
                                    });
                                  }
                                  setArchiveNotice(
                                    `${dl.savedToPublicDownloads ? 'Saved to Downloads' : 'Saved PDF'}: ${dl.fileName} (${formatArchiveBytes(lastGeneratedArchive.blob.size)}).`
                                  );
                                }
                              } finally {
                                setSavingLocalPdf(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#F2F6F3] hover:bg-[#E2EBE4] text-[#14532D] font-semibold flex items-center gap-1 disabled:opacity-55"
                          >
                            {savingLocalPdf ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            {savingLocalPdf ? 'Saving...' : 'Re-Download PDF'}
                          </button>
                          {lastSavedNativePdf && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const openRes = await openNativeArchivePdf(
                                    lastSavedNativePdf.cacheFileName,
                                    'view',
                                    lastSavedNativePdf.displayName
                                  );
                                  if (!openRes.ok && openRes.error) {
                                    setArchiveNotice(openRes.error);
                                  }
                                }}
                                className="px-2 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white font-semibold flex items-center gap-1"
                              >
                                <ExternalLink className="w-3 h-3" />
                                Open
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const shareRes = await openNativeArchivePdf(
                                    lastSavedNativePdf.cacheFileName,
                                    'share',
                                    lastSavedNativePdf.displayName
                                  );
                                  if (!shareRes.ok && shareRes.error) {
                                    setArchiveNotice(shareRes.error);
                                  }
                                }}
                                className="px-2 py-1 rounded-lg border border-[#D4E2D7] bg-white hover:bg-[#F2F6F3] text-[#14532D] font-semibold flex items-center gap-1"
                              >
                                <Share2 className="w-3 h-3" />
                                Share
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <p className="text-[#4A6355] font-mono">
                        {lastGeneratedArchive.threadCount} threads ·{' '}
                        {lastGeneratedArchive.messageCount} msgs ·{' '}
                        {lastGeneratedArchive.mediaCount} media ·{' '}
                        {lastGeneratedArchive.voiceCount} voice ·{' '}
                        {lastGeneratedArchive.pageCount} pages
                      </p>
                      <p className="font-mono text-[10px] text-[#14532D] break-all">
                        SHA-256 Seal: {lastGeneratedArchive.sha256Seal}
                      </p>
                    </div>
                  )}
                </div>

                {/* Layer 3: Encrypted PDF Archives Vault (admin-archives) — Download & Delete */}
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold text-[#0F2419] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                        Layer 3 · PDF Archives Vault (admin-archives)
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-[#D4E2D7] text-[10px] font-mono font-semibold text-[#14532D]">
                        {stagedArchives.length} PDF{stagedArchives.length === 1 ? '' : 's'} · {formatArchiveMb(stagedTotalBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={loadingStagedArchives}
                      onClick={() => {
                        void refreshArchiveVaultState(currentUser.id);
                        void refreshUsageStats();
                      }}
                      className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#14532D] flex items-center gap-1 disabled:opacity-55"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${
                          loadingStagedArchives ? 'animate-spin' : ''
                        }`}
                      />
                      Refresh
                    </button>
                  </div>

                  {stagedBucketMissing ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950">
                      <span>
                        Private <code className="font-mono">admin-archives</code> bucket not initialized yet. Run the Archive Vault SQL below once.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSqlType('archive_vault');
                          void handleCopySql('archive_vault');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#0F2419] text-white font-semibold flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        Copy Archive SQL
                      </button>
                    </div>
                  ) : stagedArchives.length === 0 ? (
                    <p className="text-[11px] text-[#4A6355]">
                      No saved encrypted PDFs in <code className="font-mono">PDF Archives</code> yet (0.00 MB Supabase archive storage used). Backups created during 7d / 15d / 30d cleanup or Layer 2 appear here.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {stagedArchives.map((item) => {
                        const dateIso = item.updatedAt || item.createdAt;
                        const formattedDate = dateIso
                          ? new Date(dateIso).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Saved PDF';
                        return (
                          <div
                            key={item.path}
                            className="rounded-xl bg-white border border-[#E2EBE4] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <FileText className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                                <p className="text-xs font-semibold text-[#0F2419] truncate">
                                  {item.name}
                                </p>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#E8F4EC] border border-[#C6E2CF] text-[10px] font-semibold text-[#14532D] shrink-0">
                                  <Lock className="w-2.5 h-2.5" />
                                  Password-Protected
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-[#4A6355] tabular-nums">
                                {formattedDate} ·{' '}
                                <span className="font-semibold text-[#0F2419]">
                                  {formatArchiveMb(item.sizeBytes)}
                                </span>
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busyStagedPath === item.path}
                                onClick={async () => {
                                  setBusyStagedPath(item.path);
                                  try {
                                    const res = await downloadStagedArchiveBlob(
                                      item.path
                                    );
                                    if (res.blob) {
                                      const dl = await triggerLocalPdfDownload(
                                        res.blob,
                                        item.name
                                      );
                                      if (!dl.ok) {
                                        setArchiveNotice(
                                          dl.error || 'Could not save PDF.'
                                        );
                                      } else if (dl.mode === 'native_downloads') {
                                        if (dl.canOpen && dl.cacheFileName) {
                                          setLastSavedNativePdf({
                                            cacheFileName: dl.cacheFileName,
                                            displayName: dl.fileName,
                                          });
                                        }
                                        setArchiveNotice(
                                          `${dl.savedToPublicDownloads ? 'Saved to Downloads' : 'Saved PDF'}: ${dl.fileName} (${formatArchiveMb(res.blob.size)}).`
                                        );
                                      } else {
                                        setArchiveNotice(
                                          `Downloaded ${dl.fileName} (${formatArchiveMb(res.blob.size)}).`
                                        );
                                      }
                                    } else {
                                      setArchiveNotice(
                                        res.error || 'Could not download PDF.'
                                      );
                                    }
                                  } finally {
                                    setBusyStagedPath(null);
                                  }
                                }}
                                className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-55"
                              >
                                {busyStagedPath === item.path ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                Download PDF
                              </button>

                              {confirmPurgePath === item.path ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyStagedPath === item.path}
                                    onClick={async () => {
                                      setBusyStagedPath(item.path);
                                      try {
                                        const res =
                                          await purgeStagedArchiveFromBucket(
                                            item.path
                                          );
                                        setConfirmPurgePath(null);
                                        if (res.ok) {
                                          await Promise.all([
                                            refreshArchiveVaultState(
                                              currentUser.id
                                            ),
                                            refreshUsageStats(),
                                          ]);
                                          setArchiveNotice(
                                            `Deleted ${item.name} (${formatArchiveMb(item.sizeBytes)}) from PDF Archives Vault & updated storage meter.`
                                          );
                                        } else {
                                          setArchiveNotice(
                                            res.error || 'Unable to delete PDF.'
                                          );
                                        }
                                      } finally {
                                        setBusyStagedPath(null);
                                      }
                                    }}
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold"
                                  >
                                    Confirm Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmPurgePath(null)}
                                    className="min-h-[34px] px-2 py-1 text-[11px] text-[#4A6355] hover:underline"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyStagedPath === item.path}
                                  onClick={() => setConfirmPurgePath(item.path)}
                                  className="min-h-[34px] px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-55"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete PDF
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Database className="w-5 h-5 text-[#15803D] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Supabase Project Connected (Super Admin Only)
                    </p>
                    <p className="text-[11px] font-mono text-[#4A6355] truncate">
                      {SUPABASE_URL}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] flex items-center justify-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Re-check Connection
                </button>
              </div>

              {/* PIN-Protected Signup Approval Toggle (Super Admin Only) */}
              {onToggleRequireAdminApproval && (
                <div className="rounded-2xl border border-[#15803D]/25 bg-white p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ShieldCheck className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                            Require Super Admin Approval for New Signups
                          </p>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F2F6F3] text-[#14532D] border border-[#15803D]/20">
                            <KeyRound className="w-3 h-3" />
                            PIN Protected
                          </span>
                        </div>
                        <p className="text-xs text-[#4A6355] leading-relaxed">
                          Default is <strong className="text-[#0F2419]">ON</strong>. When OFF, newly confirmed family signups auto-verify without waiting in the admin queue (1-to-1 chat requests &amp; 5-second video verification stay active). Switching ON or OFF requires your Super Admin Security PIN or Dual-Vault PIN.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={requireAdminApproval}
                      aria-label="Require Super Admin Approval for New Signups"
                      disabled={savingApprovalSetting}
                      onClick={() => {
                        if (savingApprovalSetting) return;
                        if (
                          approvalPinModalMode === 'verify_toggle' ||
                          approvalPinModalMode === 'setup_and_toggle'
                        ) {
                          closeInlineApprovalPinBox();
                          return;
                        }
                        const nextVal = !requireAdminApproval;
                        setPendingApprovalNextValue(nextVal);
                        setApprovalPinInput('');
                        setApprovalNewPinInput('');
                        setApprovalConfirmPinInput('');
                        setShowApprovalPin(false);
                        setApprovalPinError(null);
                        setApprovalSqlMissingError(false);
                        setApprovalSettingNotice(null);
                        setApprovalSuccessNotice(null);
                        setApprovalPinModalMode(
                          hasAnyConfiguredApprovalPin
                            ? 'verify_toggle'
                            : 'setup_and_toggle'
                        );
                      }}
                      className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer touch-manipulation items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] disabled:opacity-55 ${
                        requireAdminApproval ? 'bg-[#15803D]' : 'bg-[#CBD8CE]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform ${
                          requireAdminApproval
                            ? 'translate-x-6'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2EBE4]/70 text-[11px]">
                    <span
                      className={`font-semibold ${
                        requireAdminApproval
                          ? 'text-[#15803D]'
                          : 'text-amber-700'
                      }`}
                    >
                      Status:{' '}
                      {requireAdminApproval
                        ? 'ON · Manual Super Admin Approval Required'
                        : 'OFF · New Confirmed Signups Auto-Verify'}
                    </span>

                    <div className="flex flex-wrap items-center gap-3">
                      {hasAnyConfiguredApprovalPin && (
                        <button
                          type="button"
                          onClick={() => {
                            setPendingApprovalNextValue(null);
                            setApprovalPinInput('');
                            setApprovalNewPinInput('');
                            setApprovalConfirmPinInput('');
                            setShowApprovalPin(false);
                            setApprovalPinError(null);
                            setApprovalSqlMissingError(false);
                            setApprovalSuccessNotice(null);
                            setApprovalPinModalMode('change_pin');
                          }}
                          className="min-h-[32px] px-1 font-semibold text-[#14532D] hover:underline flex items-center gap-1 touch-manipulation"
                        >
                          <KeyRound className="w-3 h-3" />
                          {masterPinHash
                            ? 'Change Security PIN'
                            : 'Set Security PIN'}
                        </button>
                      )}
                      {(appSettingsTableMissing || approvalSqlMissingError) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSqlType('app_settings');
                            void handleCopySql('app_settings');
                          }}
                          className="min-h-[32px] px-1 font-semibold text-[#15803D] hover:underline flex items-center gap-1 touch-manipulation"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedSql === 'app_settings'
                            ? 'Copied App Settings SQL!'
                            : 'Copy App Settings SQL'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clean Inline Security PIN Confirmation Box (mobile-touch friendly) */}
                  {approvalPinModalMode !== null && (
                    <div className="rounded-xl border border-[#15803D]/30 bg-[#F4F9F5] p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-white border border-[#15803D]/20 text-[#15803D] flex items-center justify-center shrink-0">
                            <KeyRound className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs sm:text-sm font-bold text-[#0F2419]">
                              {approvalPinModalMode === 'verify_toggle'
                                ? `Verify PIN to Turn ${pendingApprovalNextValue ? 'ON' : 'OFF'}`
                                : approvalPinModalMode === 'change_pin'
                                  ? masterPinHash
                                    ? 'Change Super Admin Security PIN'
                                    : 'Set Dedicated Security PIN'
                                  : `Set Security PIN & Turn ${pendingApprovalNextValue ? 'ON' : 'OFF'}`}
                            </h4>
                            <p className="text-[11px] sm:text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                              {approvalPinModalMode === 'verify_toggle'
                                ? hasDualVaultPin && !masterPinHash
                                  ? 'Enter your Dual-Vault PIN (Secret 1 or 2) to confirm this change.'
                                  : hasDualVaultPin && masterPinHash
                                    ? 'Enter your Super Admin Security PIN or Dual-Vault PIN to confirm.'
                                    : 'Enter your Super Admin Security PIN to confirm this change.'
                                : approvalPinModalMode === 'change_pin'
                                  ? 'Verify with your current Security PIN or Dual-Vault PIN, then set a new PIN (min 4 digits/chars).'
                                  : `Create a Super Admin Security PIN (min ${SUPER_ADMIN_PIN_MIN_LENGTH} digits/chars) to protect New Signup Approval.`}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={savingApprovalSetting}
                          onClick={closeInlineApprovalPinBox}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#4A6355] hover:bg-white touch-manipulation"
                          aria-label="Close PIN confirmation"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {(approvalPinModalMode === 'verify_toggle' ||
                        approvalPinModalMode === 'change_pin') && (
                        <div className="space-y-1">
                          <label
                            htmlFor="sa-approval-current-pin"
                            className="block text-xs font-medium text-[#4A6355]"
                          >
                            {approvalPinModalMode === 'change_pin'
                              ? 'Current Security PIN or Dual-Vault PIN'
                              : hasDualVaultPin && !masterPinHash
                                ? 'Dual-Vault PIN (Secret 1 or 2)'
                                : 'Super Admin Security PIN / Dual-Vault PIN'}
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="sa-approval-current-pin"
                              type={showApprovalPin ? 'text' : 'password'}
                              autoComplete="off"
                              value={approvalPinInput}
                              onChange={(e) => {
                                setApprovalPinInput(e.target.value);
                                if (approvalPinError) setApprovalPinError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && approvalPinModalMode === 'verify_toggle') {
                                  e.preventDefault();
                                  void handleConfirmApprovalPinAction();
                                }
                              }}
                              placeholder="Enter PIN"
                              className="w-full min-h-[44px] pl-9 pr-11 rounded-xl border border-[#D4E2D7] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowApprovalPin((v) => !v)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#4A6355] hover:text-[#0F2419] touch-manipulation"
                              aria-label={showApprovalPin ? 'Hide PIN' : 'Show PIN'}
                            >
                              {showApprovalPin ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {(approvalPinModalMode === 'setup_and_toggle' ||
                        approvalPinModalMode === 'change_pin') && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label
                              htmlFor="sa-approval-new-pin"
                              className="block text-xs font-medium text-[#4A6355]"
                            >
                              New Security PIN (min {SUPER_ADMIN_PIN_MIN_LENGTH}{' '}
                              chars)
                            </label>
                            <div className="relative">
                              <Lock className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="sa-approval-new-pin"
                                type={showApprovalPin ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={approvalNewPinInput}
                                onChange={(e) => {
                                  setApprovalNewPinInput(e.target.value);
                                  if (approvalPinError) setApprovalPinError(null);
                                }}
                                placeholder="e.g. 482910"
                                className="w-full min-h-[44px] pl-9 pr-11 rounded-xl border border-[#D4E2D7] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowApprovalPin((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#4A6355] hover:text-[#0F2419] touch-manipulation"
                                aria-label={showApprovalPin ? 'Hide PIN' : 'Show PIN'}
                              >
                                {showApprovalPin ? (
                                  <EyeOff className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor="sa-approval-confirm-pin"
                              className="block text-xs font-medium text-[#4A6355]"
                            >
                              Confirm Security PIN
                            </label>
                            <div className="relative">
                              <Lock className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="sa-approval-confirm-pin"
                                type={showApprovalPin ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={approvalConfirmPinInput}
                                onChange={(e) => {
                                  setApprovalConfirmPinInput(e.target.value);
                                  if (approvalPinError) setApprovalPinError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleConfirmApprovalPinAction();
                                  }
                                }}
                                placeholder="Re-enter PIN"
                                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#D4E2D7] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {hasDualVaultPin &&
                        !masterPinHash &&
                        approvalPinModalMode === 'verify_toggle' && (
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalPinInput('');
                              setApprovalPinError(null);
                              setApprovalPinModalMode('setup_and_toggle');
                            }}
                            className="text-[11px] font-semibold text-[#15803D] hover:underline touch-manipulation"
                          >
                            Or set a dedicated 4+ digit Security PIN instead
                          </button>
                        )}

                      {hasDualVaultPin &&
                        approvalPinModalMode === 'setup_and_toggle' && (
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalNewPinInput('');
                              setApprovalConfirmPinInput('');
                              setApprovalPinError(null);
                              setApprovalPinModalMode('verify_toggle');
                            }}
                            className="text-[11px] font-semibold text-[#15803D] hover:underline touch-manipulation"
                          >
                            Or verify using your existing Dual-Vault PIN
                          </button>
                        )}

                      {approvalPinError && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 space-y-2">
                          <div className="flex items-start gap-2 text-xs text-red-700 leading-relaxed">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{approvalPinError}</span>
                          </div>
                          {(approvalSqlMissingError || appSettingsTableMissing) && (
                            <button
                              type="button"
                              onClick={() => {
                                setSqlType('app_settings');
                                void handleCopySql('app_settings');
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-[#15803D] hover:bg-[#FAFBF9] inline-flex items-center gap-1.5 touch-manipulation"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              {copiedSql === 'app_settings'
                                ? 'Copied App Settings SQL!'
                                : 'Copy App Settings SQL'}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={savingApprovalSetting}
                          onClick={closeInlineApprovalPinBox}
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4E2D7] bg-white hover:bg-[#FAFBF9] text-xs font-semibold text-[#4A6355] touch-manipulation"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingApprovalSetting}
                          onClick={() => {
                            void handleConfirmApprovalPinAction();
                          }}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] active:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 touch-manipulation cursor-pointer"
                        >
                          {savingApprovalSetting && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>
                            {savingApprovalSetting
                              ? 'Saving...'
                              : approvalPinModalMode === 'verify_toggle'
                                ? `Confirm & Turn ${pendingApprovalNextValue ? 'ON' : 'OFF'}`
                                : approvalPinModalMode === 'change_pin'
                                  ? 'Save Security PIN'
                                  : `Save PIN & Turn ${pendingApprovalNextValue ? 'ON' : 'OFF'}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {approvalSuccessNotice && (
                    <div className="flex items-start gap-2 text-xs font-medium text-[#14532D] bg-[#ECFDF5] border border-[#15803D]/30 rounded-xl px-3 py-2.5 leading-relaxed">
                      <Check className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                      <span>{approvalSuccessNotice}</span>
                    </div>
                  )}

                  {approvalSettingNotice && (
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
                      {approvalSettingNotice}
                    </p>
                  )}
                </div>
              )}

              {/* Diagnostics Visibility Setting for Family Members */}
              <div className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Wrench className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                        Allow Family Members to View Push &amp; SW Diagnostics
                      </p>
                      <p className="text-xs text-[#4A6355] leading-relaxed">
                        Default is <strong className="text-[#0F2419]">OFF</strong> (Super Admin only). Turn this ON temporarily when troubleshooting notifications or Service Worker status on a family member&rsquo;s phone.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={allowMemberPushDiagnostics}
                    aria-label="Allow Family Members to View Push and SW Diagnostics"
                    disabled={savingDiagnosticsSetting}
                    onClick={async () => {
                      setSavingDiagnosticsSetting(true);
                      setDiagnosticsSettingNotice(null);
                      try {
                        const next = !allowMemberPushDiagnostics;
                        const res =
                          await onToggleAllowMemberPushDiagnostics(next);
                        if (res.tableMissing) {
                          setDiagnosticsSettingNotice(
                            'Saved locally. Run the "App Settings Table SQL" snippet below once in Supabase SQL Editor so this toggle syncs to all family members’ phones.'
                          );
                          setSqlType('app_settings');
                        } else if (!res.ok && res.error) {
                          setDiagnosticsSettingNotice(
                            `Saved locally (Supabase note: ${res.error}).`
                          );
                        }
                      } finally {
                        setSavingDiagnosticsSetting(false);
                      }
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] disabled:opacity-55 ${
                      allowMemberPushDiagnostics
                        ? 'bg-[#15803D]'
                        : 'bg-[#CBD8CE]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform ${
                        allowMemberPushDiagnostics
                          ? 'translate-x-5'
                          : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E2EBE4]/70 text-[11px]">
                  <span
                    className={`font-semibold ${
                      allowMemberPushDiagnostics
                        ? 'text-[#15803D]'
                        : 'text-[#4A6355]'
                    }`}
                  >
                    Status:{' '}
                    {allowMemberPushDiagnostics
                      ? 'ON · Temporarily Visible to Family Members'
                      : 'OFF · Hidden from Family Members (Super Admin Only)'}
                  </span>

                  {appSettingsTableMissing && (
                    <button
                      type="button"
                      onClick={() => {
                        setSqlType('app_settings');
                        void handleCopySql('app_settings');
                      }}
                      className="font-semibold text-[#15803D] hover:underline flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedSql === 'app_settings'
                        ? 'Copied App Settings SQL!'
                        : 'Copy App Settings SQL'}
                    </button>
                  )}
                </div>

                {diagnosticsSettingNotice && (
                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
                    {diagnosticsSettingNotice}
                  </p>
                )}
              </div>

              <AudioCallDiagnosticsCard userId={currentUser?.id ?? null} />

              {(rlsError || schemaMissing) && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  {rlsError
                    ? `RLS notice: ${rlsError}`
                    : 'Some tables or columns are not yet initialized in Supabase. Copy and run the SQL below in Supabase SQL Editor.'}
                </div>
              )}

              {/* Firebase Cloud Messaging (Spark Free Plan) Setup Guide */}
              <div className="rounded-2xl border border-[#15803D]/25 bg-white p-4 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <BellRing className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                  <div className="space-y-1.5 text-xs text-[#0F2419] min-w-0">
                    <p className="font-semibold">
                      Lock-Screen Push Notifications (Firebase Spark 100% Free Plan)
                    </p>
                    <p className="text-[#4A6355] leading-relaxed">
                      In Firebase Console (Spark Free Plan — no Blaze billing needed): enable{' '}
                      <strong className="text-[#0F2419]">Cloud Messaging</strong>, generate a{' '}
                      <strong className="text-[#0F2419]">Web Push certificate (VAPID key)</strong>, and download a{' '}
                      <strong className="text-[#0F2419]">Service Account JSON</strong> key, then add these environment secrets:
                    </p>
                    <ul className="font-mono text-[11px] bg-[#FAFBF9] border border-[#E2EBE4] rounded-xl p-3 space-y-1 text-[#14532D] overflow-x-auto">
                      <li>VITE_FIREBASE_API_KEY</li>
                      <li>VITE_FIREBASE_AUTH_DOMAIN</li>
                      <li>VITE_FIREBASE_PROJECT_ID</li>
                      <li>VITE_FIREBASE_STORAGE_BUCKET</li>
                      <li>VITE_FIREBASE_MESSAGING_SENDER_ID</li>
                      <li>VITE_FIREBASE_APP_ID</li>
                      <li>VITE_FIREBASE_VAPID_KEY</li>
                      <li className="pt-1 border-t border-[#E2EBE4] font-semibold text-[#0F2419]">
                        FIREBASE_SERVICE_ACCOUNT_JSON (server-only JSON for /api/send-push)
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSqlType('archive_vault')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'archive_vault'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Monthly Archive Vault SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('safe_checkin')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'safe_checkin'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Safe Check-In SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('security_vault')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'security_vault'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Security Vault &amp; Kill Switch SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('sos_system')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'sos_system'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      SOS &amp; Settings SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('activity_audit')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'activity_audit'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Activity &amp; Deletion Audit SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('device_audit')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'device_audit'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Device &amp; Security Audit SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('helper_admin')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'helper_admin'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Helper Admin Role &amp; Guardrails SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('presence_push')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'presence_push'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Presence &amp; Push Notifications SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('app_settings')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'app_settings'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      App Settings Table SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('receipts')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'receipts'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Read Receipts &amp; Ticks SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('image_moderation')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'image_moderation'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      AI Image Moderation &amp; Ban Ladder SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('privacy')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'privacy'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Privacy &amp; Consent RLS SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('storage')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'storage'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Storage &amp; Auto-Cleanup SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('moderation')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'moderation'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Moderation &amp; Immunity Upgrade SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('custom_title')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'custom_title'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Custom Title Column SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('full')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'full'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Full Schema SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => setSqlType('rls')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        sqlType === 'rls'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#FAFBF9] border border-[#E2EBE4] text-[#4A6355]'
                      }`}
                    >
                      Quick RLS Fix SQL
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopySql(sqlType)}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    {copiedSql === sqlType ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied SQL
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy SQL Snippet
                      </>
                    )}
                  </button>
                </div>

                <pre className="text-[11px] font-mono bg-[#0F2419] text-[#E2EBE4] p-4 rounded-2xl overflow-x-auto max-h-72 leading-relaxed">
                  {activeSqlText}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Reason / Confirmation Modal Before Super Admin Account Deletion */}
      {isSuperAdminMode &&
        deleteModalMember &&
        !isProtectedSuperAdmin(deleteModalMember) && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-delete-member-title"
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                  <UserX className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3
                    id="admin-delete-member-title"
                    className="font-serif text-base font-semibold text-[#0F2419]"
                  >
                    Permanently delete {deleteModalMember.full_name}&rsquo;s
                    account?
                  </h3>
                  <p className="text-xs text-[#4A6355] leading-relaxed">
                    This will permanently remove their profile, messages, call
                    logs, push tokens, and sign-in account. This action cannot
                    be undone.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-delete-reason-input"
                  className="block text-xs font-semibold text-[#0F2419]"
                >
                  Reason / Confirmation Note (required)
                </label>
                <input
                  id="admin-delete-reason-input"
                  type="text"
                  autoFocus
                  value={deleteConfirmNote}
                  onChange={(e) => setDeleteConfirmNote(e.target.value)}
                  placeholder='Type a reason or confirmation (e.g., "OK", "Test over")...'
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-red-500 focus:bg-white"
                />
                <p className="text-[11px] text-[#4A6355]">
                  {deleteConfirmNote.trim().length < 2
                    ? 'Enter at least 2 characters to enable permanent deletion.'
                    : 'Confirmation note ready.'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingMember}
                  onClick={() => {
                    setDeleteModalMember(null);
                    setDeleteConfirmNote('');
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-xs font-semibold text-[#4A6355] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    deletingMember || deleteConfirmNote.trim().length < 2
                  }
                  onClick={async () => {
                    const reason = deleteConfirmNote.trim();
                    if (reason.length < 2) return;
                    setDeletingMember(true);
                    setBusyMemberId(deleteModalMember.id);
                    try {
                      await onDeleteMemberAccount(
                        deleteModalMember.id,
                        reason
                      );
                      setDeleteModalMember(null);
                      setDeleteConfirmNote('');
                    } finally {
                      setDeletingMember(false);
                      setBusyMemberId(null);
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {deletingMember ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    'Delete Permanently'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      {/* SUPER ADMIN ONLY: Device Detail Bottom Sheet */}
      {isSuperAdminMode && selectedDevice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="device-detail-sheet-title"
          onClick={() => {
            if (!busyDeviceAction) setSelectedDeviceId(null);
          }}
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          {(() => {
            const owner = profileById.get(selectedDevice.user_id);
            const ownerName = owner?.full_name || 'Family Member';
            const isp = getIspBadgeVisual(selectedDevice.network_isp);
            const selectedDeviceInfo = resolveDeviceDisplayInfo(selectedDevice);
            const selectedBatteryInfo = formatDeviceBatteryDisplay(
              selectedDevice.battery_level,
              selectedDevice.is_charging
            );
            const selectedIsOnline = isDeviceLiveOnline({
              device: selectedDevice,
              onlineUserIds,
              onlineDeviceIds,
              allDevices: visibleDevices,
            });
            const hasCoords =
              typeof selectedDevice.latitude === 'number' &&
              typeof selectedDevice.longitude === 'number' &&
              Number.isFinite(selectedDevice.latitude) &&
              Number.isFinite(selectedDevice.longitude);
            const coordsText = hasCoords
              ? `${selectedDevice.latitude!.toFixed(4)}, ${selectedDevice.longitude!.toFixed(4)}`
              : 'Unavailable';
            const locationFull =
              [selectedDevice.city, selectedDevice.state, selectedDevice.country]
                .filter(Boolean)
                .join(', ') || 'Unavailable';

            const detailRows: Array<{
              label: string;
              value: string;
              mono?: boolean;
              kind?: 'android_id' | 'imei' | 'imei2';
              subtext?: string;
            }> = [
              { label: 'Status', value: selectedIsOnline ? 'Online' : 'Offline' },
              { label: 'Device', value: selectedDeviceInfo.detailValue },
              ...(selectedDevice.device_brand
                ? [{ label: 'Brand', value: selectedDevice.device_brand }]
                : []),
              ...(selectedDevice.device_model
                ? [
                    {
                      label: 'Exact Model',
                      value: selectedDevice.device_model,
                      mono: true,
                    },
                  ]
                : []),
              { label: 'OS Version', value: selectedDevice.os || 'Unknown' },
              ...(selectedDevice.android_id ||
              selectedDevice.browser === 'Android APK'
                ? [
                    {
                      label: 'Android ID',
                      value:
                        selectedDevice.android_id ||
                        'Pending next Android APK open',
                      mono: Boolean(selectedDevice.android_id),
                      kind: selectedDevice.android_id
                        ? ('android_id' as const)
                        : undefined,
                    },
                  ]
                : []),
              {
                label: 'Emergency IMEI 1',
                value: selectedDevice.emergency_imei || 'Not entered by member',
                mono: Boolean(selectedDevice.emergency_imei),
                kind: 'imei',
                subtext: selectedDevice.emergency_imei_updated_at
                  ? `Updated ${new Date(
                      selectedDevice.emergency_imei_updated_at
                    ).toLocaleString()}`
                  : undefined,
              },
              {
                label: 'Emergency IMEI 2',
                value:
                  selectedDevice.emergency_imei_2 || 'Not entered (optional)',
                mono: Boolean(selectedDevice.emergency_imei_2),
                kind: 'imei2',
                subtext:
                  !selectedDevice.emergency_imei &&
                  selectedDevice.emergency_imei_2 &&
                  selectedDevice.emergency_imei_updated_at
                    ? `Updated ${new Date(
                        selectedDevice.emergency_imei_updated_at
                      ).toLocaleString()}`
                    : undefined,
              },
              { label: 'Battery', value: selectedBatteryInfo.label },
              { label: 'Browser', value: selectedDevice.browser || 'Unknown' },
              ...(selectedDevice.network_operator
                ? [
                    {
                      label: selectedDevice.network_operator.includes('•')
                        ? 'Dual-SIM Carriers'
                        : 'SIM / Operator',
                      value: selectedDevice.network_operator,
                    },
                  ]
                : []),
              { label: 'IP Network', value: isp.label },
              {
                label: 'Connection',
                value: selectedDevice.connection_type || 'Unknown',
              },
              {
                label: 'IP Address',
                value: selectedDevice.ip_address || 'Unavailable',
                mono: true,
              },
              { label: 'Location', value: locationFull },
              { label: 'Coordinates', value: coordsText, mono: true },
              {
                label: 'Location Source',
                value: selectedDevice.location_source || 'IP Geolocation',
              },
              {
                label: 'First Seen',
                value: new Date(selectedDevice.first_seen_at).toLocaleString(),
              },
              {
                label: 'Last Active',
                value: `${formatRelativeDeviceTime(selectedDevice.last_active_at)} · ${new Date(
                  selectedDevice.last_active_at
                ).toLocaleString()}`,
              },
              {
                label: 'Login Count',
                value: String(selectedDevice.login_count || 1),
                mono: true,
              },
              ...(selectedDevice.device_fingerprint
                ? [
                    {
                      label: 'Device Fingerprint',
                      value: `${selectedDevice.device_fingerprint.slice(0, 16)}…`,
                      mono: true,
                    },
                  ]
                : []),
            ];

            const latestSelectedDeviceVideo =
              !selectedDevice.is_trusted &&
              !isSamePhoneAsTrustedDevice(selectedDevice, visibleDevices)
                ? verificationVideos.find(
                    (v) =>
                      v.user_id === selectedDevice.user_id &&
                      !v.request_id &&
                      new Date(v.expires_at).getTime() > Date.now() &&
                      new Date(v.created_at).getTime() >=
                        new Date(selectedDevice.first_seen_at).getTime() - 120_000
                  ) ||
                  verificationVideos.find(
                    (v) =>
                      v.user_id === selectedDevice.user_id &&
                      !v.request_id &&
                      new Date(v.expires_at).getTime() > Date.now()
                  ) ||
                  null
                : null;

            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

                {/* Sheet Header */}
                <div className="px-5 py-4 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={owner?.avatar_url}
                      name={ownerName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3
                          id="device-detail-sheet-title"
                          className="font-serif text-base font-semibold text-[#0F2419] truncate"
                        >
                          {ownerName}
                        </h3>
                        {selectedIsOnline ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Online
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Offline
                          </span>
                        )}
                        {selectedDevice.is_blocked ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-red-100 text-red-700">
                            Blocked
                          </span>
                        ) : selectedDevice.is_trusted ||
                          isSamePhoneAsTrustedDevice(
                            selectedDevice,
                            visibleDevices
                          ) ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#DCFCE7] text-[#14532D]">
                            Trusted Device
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-[#4A6355] truncate">
                        {selectedDeviceInfo.listLabel} • {selectedDevice.browser} • {selectedDevice.os} • {isp.label}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyDeviceAction !== null}
                    onClick={() => setSelectedDeviceId(null)}
                    aria-label="Close device details"
                    className="min-h-[40px] min-w-[40px] rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/50 flex items-center justify-center shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Device Spec Rows */}
                <div className="px-5 py-3 overflow-y-auto divide-y divide-[#E2EBE4]/70">
                  {detailRows.map((row) => (
                    <div
                      key={row.label}
                      className="py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <span className="text-[#4A6355] font-medium shrink-0">
                        {row.label}
                      </span>
                      {row.label === 'Status' ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                            selectedIsOnline
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-100 border-slate-200 text-slate-600'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              selectedIsOnline
                                ? 'bg-emerald-500 animate-pulse'
                                : 'bg-slate-400'
                            }`}
                          />
                          {row.value}
                        </span>
                      ) : row.label === 'Battery' ? (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            selectedBatteryInfo.tone === 'charging'
                              ? 'text-emerald-700'
                              : selectedBatteryInfo.tone === 'low'
                                ? 'text-red-700'
                                : selectedBatteryInfo.tone === 'normal'
                                  ? 'text-[#0F2419]'
                                  : 'text-[#4A6355]'
                          }`}
                        >
                          {selectedBatteryInfo.isCharging ? (
                            <BatteryCharging className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Battery className="w-4 h-4 shrink-0" />
                          )}
                          <span>{row.value}</span>
                        </span>
                      ) : row.kind === 'android_id' &&
                        selectedDevice.android_id ? (
                        <div className="flex items-center justify-end gap-1.5 min-w-0">
                          <span className="text-right text-[#0F2419] font-semibold font-mono tabular-nums break-all">
                            {selectedDevice.android_id}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (!selectedDevice.android_id) return;
                              void navigator.clipboard
                                ?.writeText(selectedDevice.android_id)
                                .then(() => {
                                  setCopiedDeviceField('android_id');
                                  window.setTimeout(
                                    () => setCopiedDeviceField(null),
                                    1800
                                  );
                                })
                                .catch(() => undefined);
                            }}
                            aria-label="Copy Android ID"
                            title="Copy Android ID"
                            className="p-1.5 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#14532D] shrink-0"
                          >
                            {copiedDeviceField === 'android_id' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ) : row.kind === 'imei' || row.kind === 'imei2' ? (
                        (() => {
                          const isSlot2 = row.kind === 'imei2';
                          const imeiVal = isSlot2
                            ? selectedDevice.emergency_imei_2
                            : selectedDevice.emergency_imei;
                          const copyKey: 'imei' | 'imei2' = isSlot2
                            ? 'imei2'
                            : 'imei';
                          if (!imeiVal) {
                            return (
                              <span className="text-right text-[#6B8275] italic">
                                {row.value}
                              </span>
                            );
                          }
                          return (
                            <div className="flex flex-col items-end gap-0.5 min-w-0">
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="text-right text-emerald-950 font-semibold font-mono tabular-nums break-all">
                                  {revealedImeiDeviceId === selectedDevice.id
                                    ? imeiVal
                                    : formatMaskedImei(imeiVal)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedImeiDeviceId((prev) =>
                                      prev === selectedDevice.id
                                        ? null
                                        : selectedDevice.id
                                    )
                                  }
                                  aria-label={
                                    revealedImeiDeviceId === selectedDevice.id
                                      ? `Hide IMEI ${isSlot2 ? '2' : '1'}`
                                      : `Reveal IMEI ${isSlot2 ? '2' : '1'}`
                                  }
                                  title={
                                    revealedImeiDeviceId === selectedDevice.id
                                      ? `Hide IMEI ${isSlot2 ? '2' : '1'}`
                                      : `Reveal IMEI ${isSlot2 ? '2' : '1'}`
                                  }
                                  className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 shrink-0"
                                >
                                  {revealedImeiDeviceId === selectedDevice.id ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void copyTextReliable(imeiVal).then(
                                      (ok) => {
                                        if (!ok) return;
                                        setCopiedDeviceField(copyKey);
                                        window.setTimeout(
                                          () => setCopiedDeviceField(null),
                                          1800
                                        );
                                      }
                                    );
                                  }}
                                  aria-label={`Copy Emergency IMEI ${isSlot2 ? '2' : '1'}`}
                                  title={
                                    copiedDeviceField === copyKey
                                      ? 'Copied!'
                                      : `Copy Emergency IMEI ${isSlot2 ? '2' : '1'}`
                                  }
                                  className="p-1.5 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#14532D] shrink-0 cursor-pointer"
                                >
                                  {copiedDeviceField === copyKey ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                              <div className="flex items-center justify-end gap-1.5">
                                {liveSyncedImeiDeviceId ===
                                  selectedDevice.id && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-semibold">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                    Live synced
                                  </span>
                                )}
                                {copiedDeviceField === copyKey && (
                                  <span className="text-[10px] font-semibold text-emerald-700">
                                    Copied!
                                  </span>
                                )}
                                {row.subtext && (
                                  <span className="text-[10px] text-[#4A6355]">
                                    {row.subtext}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <span
                          className={`text-right text-[#0F2419] font-semibold break-all ${
                            row.mono ? 'font-mono tabular-nums' : ''
                          }`}
                        >
                          {row.value}
                        </span>
                      )}
                    </div>
                  ))}

                  {latestSelectedDeviceVideo && (
                    <div className="py-3 space-y-2">
                      <p className="text-xs font-semibold text-amber-900">
                        Latest 5s New-Device Verification Video
                      </p>
                      <VerificationVideoPlayer
                        src={latestSelectedDeviceVideo.video_url}
                        className="w-full max-h-52 rounded-xl bg-black object-cover"
                      />
                    </div>
                  )}
                </div>

                {/* View on Map + Bottom 3 Action Buttons */}
                <div className="px-5 py-4 border-t border-[#E2EBE4] bg-[#FAFBF9] space-y-2.5 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    disabled={!hasCoords}
                    onClick={() => {
                      if (!hasCoords) return;
                      const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(
                        `${selectedDevice.latitude},${selectedDevice.longitude}`
                      )}`;
                      openExternalUrlSafely(mapUrl);
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>View on Map</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-85" />
                  </button>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={busyDeviceAction !== null || !onUpdateDeviceSecurity}
                      onClick={async () => {
                        if (!onUpdateDeviceSecurity) return;
                        setBusyDeviceAction('toggle_trust');
                        try {
                          await onUpdateDeviceSecurity(
                            selectedDevice.id,
                            'toggle_trust'
                          );
                        } finally {
                          setBusyDeviceAction(null);
                        }
                      }}
                      className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                        selectedDevice.is_trusted
                          ? 'bg-[#DCFCE7] border border-[#15803D]/35 text-[#14532D] hover:bg-[#BBF7D0]'
                          : 'bg-[#15803D] hover:bg-[#14532D] text-white'
                      }`}
                    >
                      {busyDeviceAction === 'toggle_trust' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>{selectedDevice.is_trusted ? 'Trusted' : 'Trust'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyDeviceAction !== null || !onUpdateDeviceSecurity}
                      onClick={async () => {
                        if (!onUpdateDeviceSecurity) return;
                        setBusyDeviceAction('force_logout');
                        try {
                          await onUpdateDeviceSecurity(
                            selectedDevice.id,
                            'force_logout'
                          );
                        } finally {
                          setBusyDeviceAction(null);
                        }
                      }}
                      className="min-h-[42px] px-3 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      {busyDeviceAction === 'force_logout' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogOut className="w-3.5 h-3.5" />
                      )}
                      <span>Logout</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyDeviceAction !== null || !onUpdateDeviceSecurity}
                      onClick={async () => {
                        if (!onUpdateDeviceSecurity) return;
                        setBusyDeviceAction('toggle_block');
                        try {
                          await onUpdateDeviceSecurity(
                            selectedDevice.id,
                            'toggle_block'
                          );
                        } finally {
                          setBusyDeviceAction(null);
                        }
                      }}
                      className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                        selectedDevice.is_blocked
                          ? 'border-[#E2EBE4] bg-white hover:bg-[#FAFBF9] text-[#0F2419]'
                          : 'border-red-200 bg-red-50 hover:bg-red-100 text-red-700'
                      }`}
                    >
                      {busyDeviceAction === 'toggle_block' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Ban className="w-3.5 h-3.5" />
                      )}
                      <span>{selectedDevice.is_blocked ? 'Unblock' : 'Block'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busyDeviceAction !== null || !onUpdateDeviceSecurity}
                    onClick={async () => {
                      if (!onUpdateDeviceSecurity) return;
                      setBusyDeviceAction('reset_device_lock');
                      try {
                        await onUpdateDeviceSecurity(
                          selectedDevice.id,
                          'reset_device_lock'
                        );
                        setSelectedDeviceId(null);
                      } finally {
                        setBusyDeviceAction(null);
                      }
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {busyDeviceAction === 'reset_device_lock' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>Reset / Clear Device Lock</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* 7 / 15 / 30-Day Media Cleanup & Encrypted PDF Backup Confirmation Modal */}
          {cleanupConfirmDays !== null && isSuperAdminMode && currentUser && (
            <div
              className="fixed inset-0 z-[130] flex items-center justify-center bg-[#0A1811]/70 backdrop-blur-xs p-4"
              onClick={() => {
                if (!cleanupDialogBusyMode) setCleanupConfirmDays(null);
              }}
            >
              <div
                className="w-full max-w-md rounded-2xl bg-white border border-[#D4E2D7] shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3.5 bg-[#0F2419] text-white flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <HardDrive className="w-4 h-4 text-[#86EFAC] shrink-0" />
                    <h3 className="text-sm font-semibold truncate">
                      Clean Media (&gt; {cleanupConfirmDays} Days)
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={cleanupDialogBusyMode !== null}
                    onClick={() => setCleanupConfirmDays(null)}
                    className="p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10 disabled:opacity-40"
                    aria-label="Close cleanup dialog"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-4 space-y-3.5 text-xs text-[#0F2419]">
                  {cleanupPreviewLoading ? (
                    <div className="rounded-xl border border-[#E2EBE4] bg-[#F6F9F7] p-4 flex items-center justify-center gap-2.5 text-[#2E523A]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#15803D]" />
                      <span>
                        Scanning files older than {cleanupConfirmDays} days...
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-[#E2EBE4] bg-[#F6F9F7] p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#4A6355]">
                          Files (&gt; {cleanupConfirmDays}d)
                        </p>
                        <p className="text-lg font-mono font-bold text-[#0F2419] tabular-nums mt-0.5">
                          {cleanupPreview?.fileCount ?? 0}
                        </p>
                        <p className="text-[10px] text-[#4A6355]">
                          {cleanupPreview?.messageCount ?? 0} chat media link(s)
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E2EBE4] bg-[#F6F9F7] p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#4A6355]">
                          Total Size (MB)
                        </p>
                        <p className="text-lg font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
                          {formatArchiveMb(cleanupPreview?.totalBytes ?? 0)}
                        </p>
                        <p className="text-[10px] text-[#4A6355]">
                          Before{' '}
                          {cleanupPreview?.cutoffIso
                            ? new Date(
                                cleanupPreview.cutoffIso
                              ).toLocaleDateString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : `${cleanupConfirmDays}d ago`}
                        </p>
                      </div>
                    </div>
                  )}

                  {!cleanupPreviewLoading &&
                    cleanupPreview &&
                    cleanupPreview.fileCount === 0 &&
                    cleanupPreview.messageCount === 0 && (
                      <div className="rounded-xl border border-[#C6E2CF] bg-[#F2F8F4] px-3 py-2 text-[11px] text-[#14532D] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                        <span>
                          No chat media older than {cleanupConfirmDays} days found in storage. You&rsquo;re already clean!
                        </span>
                      </div>
                    )}

                  <p className="text-[11px] text-[#4A6355] leading-relaxed">
                    All text messages and SOS emergency evidence stay{' '}
                    <strong className="text-[#0F2419]">100% intact</strong>. Choosing{' '}
                    <strong className="text-[#0F2419]">
                      Backup to Encrypted PDF &amp; Delete
                    </strong>{' '}
                    saves chat threads &amp; compressed photo thumbnails into your{' '}
                    <code className="font-mono">PDF Archives</code> Vault first, and only deletes originals after the PDF upload succeeds.
                  </p>

                  {/* Saved PDF Password Status / Inline Unlock if not yet cached */}
                  {archiveUnlockedPassword ? (
                    <div className="rounded-xl border border-[#C6E2CF] bg-[#F2F8F4] px-3 py-2 text-[11px] text-[#14532D] flex items-center gap-2 font-medium">
                      <Lock className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                      <span>
                        PDF password ready (your saved Archive Master Password will encrypt this backup).
                      </span>
                    </div>
                  ) : archivePasswordStatus?.configured ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <p className="text-[11px] font-semibold text-amber-950 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        Enter your saved PDF Master Password to enable backup (remembered on this device)
                      </p>
                      <div className="relative">
                        <input
                          type={cleanupInlineShowPassword ? 'text' : 'password'}
                          value={cleanupInlinePassword}
                          disabled={cleanupDialogBusyMode !== null}
                          onChange={(e) => {
                            setCleanupInlinePassword(e.target.value);
                            setCleanupDialogError(null);
                          }}
                          placeholder="Enter Archive Master Password..."
                          className="w-full min-h-[38px] px-3 pr-9 rounded-lg border border-amber-300 bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCleanupInlineShowPassword((v) => !v)
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A6355]"
                          aria-label="Toggle password visibility"
                        >
                          {cleanupInlineShowPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <p className="text-[11px] font-semibold text-amber-950 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        Set your PDF Master Password once (min {VAULT_SECRET_MIN_LENGTH} chars) for encrypted backup
                      </p>
                      <div className="space-y-1.5">
                        <div className="relative">
                          <input
                            type={
                              cleanupInlineShowPassword ? 'text' : 'password'
                            }
                            value={cleanupInlinePassword}
                            disabled={cleanupDialogBusyMode !== null}
                            onChange={(e) => {
                              setCleanupInlinePassword(e.target.value);
                              setCleanupDialogError(null);
                            }}
                            placeholder={`New Archive Password (min ${VAULT_SECRET_MIN_LENGTH} chars)`}
                            className="w-full min-h-[36px] px-3 pr-9 rounded-lg border border-amber-300 bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCleanupInlineShowPassword((v) => !v)
                            }
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A6355]"
                            aria-label="Toggle password visibility"
                          >
                            {cleanupInlineShowPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <input
                          type={cleanupInlineShowPassword ? 'text' : 'password'}
                          value={cleanupInlinePasswordConfirm}
                          disabled={cleanupDialogBusyMode !== null}
                          onChange={(e) => {
                            setCleanupInlinePasswordConfirm(e.target.value);
                            setCleanupDialogError(null);
                          }}
                          placeholder="Confirm Archive Password"
                          className="w-full min-h-[36px] px-3 rounded-lg border border-amber-300 bg-white text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                      </div>
                    </div>
                  )}

                  {cleanupDialogProgress && (
                    <div className="rounded-xl border border-[#D4E2D7] bg-[#F2F6F3] p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#14532D]">
                        <span className="truncate">
                          {cleanupDialogProgress.label}
                        </span>
                        <span className="font-mono shrink-0">
                          {cleanupDialogProgress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#D4E2D7] overflow-hidden">
                        <div
                          className="h-full bg-[#15803D] transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.max(4, cleanupDialogProgress.percent))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {cleanupDialogError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                      <span>{cleanupDialogError}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      disabled={
                        cleanupPreviewLoading ||
                        cleanupDialogBusyMode !== null ||
                        ((cleanupPreview?.fileCount ?? 0) === 0 &&
                          (cleanupPreview?.messageCount ?? 0) === 0)
                      }
                      onClick={async () => {
                        if (!cleanupConfirmDays || !currentUser) return;
                        setCleanupDialogError(null);
                        let activePwd = archiveUnlockedPassword;

                        if (!activePwd) {
                          const candidate = cleanupInlinePassword;
                          if (archivePasswordStatus?.configured) {
                            if (!candidate) {
                              setCleanupDialogError(
                                'Please enter your saved Archive Master Password to encrypt the PDF backup.'
                              );
                              return;
                            }
                            const ok = await verifyArchiveMasterPassword(
                              candidate,
                              archivePasswordStatus.hash
                            );
                            if (!ok) {
                              setCleanupDialogError(
                                'Incorrect Archive Master Password.'
                              );
                              return;
                            }
                            activePwd = candidate;
                            manualVaultLockedRef.current = false;
                            setArchiveUnlockedPassword(candidate);
                            const savedLocal =
                              await saveAutoArchivePasswordLocally(
                                currentUser.id,
                                candidate
                              );
                            setArchivePasswordSavedLocally(savedLocal);
                          } else {
                            if (
                              candidate.trim().length < VAULT_SECRET_MIN_LENGTH
                            ) {
                              setCleanupDialogError(
                                `Archive Master Password must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`
                              );
                              return;
                            }
                            if (candidate !== cleanupInlinePasswordConfirm) {
                              setCleanupDialogError('Passwords do not match.');
                              return;
                            }
                            const setRes = await setArchiveMasterPassword(
                              candidate,
                              currentUser.id
                            );
                            setArchivePasswordStatus({
                              configured: true,
                              hash: setRes.hash,
                              tableMissing: setRes.tableMissing,
                            });
                            activePwd = candidate;
                            manualVaultLockedRef.current = false;
                            setArchiveUnlockedPassword(candidate);
                            const savedLocal =
                              await saveAutoArchivePasswordLocally(
                                currentUser.id,
                                candidate
                              );
                            setArchivePasswordSavedLocally(savedLocal);
                          }
                        }

                        setCleanupDialogBusyMode('backup_delete');
                        setCleanupDialogProgress({
                          phase: 'fetching',
                          label: `Starting encrypted PDF backup (> ${cleanupConfirmDays} days)...`,
                          percent: 6,
                        });
                        try {
                          const beforeStats =
                            usageStatsRef.current ||
                            (await fetchAdminUsageStats().catch(() => null));

                          const res = await backupAndCleanOldChatMedia({
                            retentionDays: cleanupConfirmDays,
                            archiveMasterPassword: activePwd,
                            currentUser,
                            profiles,
                            fallbackMessages: chatMessages,
                            kind: 'manual',
                            onProgress: (p) => setCleanupDialogProgress(p),
                          });

                          if (res.archiveResult) {
                            setLastGeneratedArchive(res.archiveResult);
                          }

                          if (!res.ok || !res.cleanupResult) {
                            setCleanupDialogError(
                              res.error ||
                                'Encrypted PDF backup failed. Original media was NOT deleted.'
                            );
                            if (res.archiveResult?.stagedPath) {
                              await refreshArchiveVaultState(currentUser.id);
                            }
                            return;
                          }

                          const c = res.cleanupResult;
                          const nowIso = new Date().toISOString();
                          setLastCleanupSummary({
                            verificationVideosRemoved: 0,
                            verificationDbCleared: 0,
                            verificationBytesFreed: 0,
                            expiredChatVideosRemoved: 0,
                            expiredChatVideoDbDeleted: 0,
                            expiredChatVideoBytesFreed: 0,
                            chatMediaFilesRemoved: c.deletedStorageFiles,
                            chatMediaDbCleared: c.clearedMessageRecords,
                            chatMediaBytesFreed: c.freedBytes,
                            chatMediaRetentionDays: cleanupConfirmDays,
                            safeCheckInSelfiesRemoved: 0,
                            safeCheckInBytesFreed: 0,
                            estimatedBytesFreed: c.freedBytes,
                            errors: c.error ? [c.error] : [],
                            ranAt: nowIso,
                          });

                          await Promise.all([
                            refreshArchiveVaultState(currentUser.id),
                            onRunMediaCleanup({
                              includeChatMedia: false,
                              silent: true,
                            }).catch(() => undefined),
                          ]);
                          const afterStats = await refreshUsageStats();
                          const measuredStorageFreed =
                            beforeStats && afterStats
                              ? Math.max(
                                  0,
                                  beforeStats.storageUsedBytes -
                                    afterStats.storageUsedBytes
                                )
                              : 0;
                          setCleanupDelta({
                            storageFreedBytes: Math.max(
                              measuredStorageFreed,
                              c.freedBytes
                            ),
                            dbFreedBytes:
                              beforeStats &&
                              afterStats &&
                              beforeStats.dbUsedBytes !== null &&
                              afterStats.dbUsedBytes !== null
                                ? Math.max(
                                    0,
                                    beforeStats.dbUsedBytes -
                                      afterStats.dbUsedBytes
                                  )
                                : 0,
                            ranAt: nowIso,
                          });

                          const pdfName =
                            res.archiveResult?.fileName || 'Encrypted PDF';
                          const pdfSizeLabel = res.archiveResult
                            ? formatArchiveMb(res.archiveResult.blob.size)
                            : '';
                          const msg = `Backed up ${pdfName}${pdfSizeLabel ? ` (${pdfSizeLabel})` : ''} to PDF Archives Vault & deleted ${c.deletedStorageFiles} file(s) (>${cleanupConfirmDays}d), freeing ${formatArchiveMb(c.freedBytes)}.`;
                          setArchiveNotice(msg);
                          setAutoClean30dNotice(msg);
                          setCleanupConfirmDays(null);
                        } finally {
                          setCleanupDialogBusyMode(null);
                        }
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {cleanupDialogBusyMode === 'backup_delete' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                      <span>
                        {cleanupDialogBusyMode === 'backup_delete'
                          ? 'Backing Up PDF & Deleting...'
                          : 'Backup to Encrypted PDF & Delete'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        cleanupPreviewLoading ||
                        cleanupDialogBusyMode !== null ||
                        ((cleanupPreview?.fileCount ?? 0) === 0 &&
                          (cleanupPreview?.messageCount ?? 0) === 0)
                      }
                      onClick={async () => {
                        if (!cleanupConfirmDays) return;
                        setCleanupDialogError(null);
                        setCleanupDialogBusyMode('delete_only');
                        setCleanupDialogProgress({
                          phase: 'deleting',
                          label: `Permanently deleting media older than ${cleanupConfirmDays} days...`,
                          percent: 55,
                        });
                        try {
                          const beforeStats =
                            usageStatsRef.current ||
                            (await fetchAdminUsageStats().catch(() => null));
                          const c = await cleanupOldChatMedia(
                            cleanupConfirmDays
                          );
                          if (c.error) {
                            setCleanupDialogError(c.error);
                            return;
                          }
                          const nowIso = new Date().toISOString();
                          setLastCleanupSummary({
                            verificationVideosRemoved: 0,
                            verificationDbCleared: 0,
                            verificationBytesFreed: 0,
                            expiredChatVideosRemoved: 0,
                            expiredChatVideoDbDeleted: 0,
                            expiredChatVideoBytesFreed: 0,
                            chatMediaFilesRemoved: c.deletedStorageFiles,
                            chatMediaDbCleared: c.clearedMessageRecords,
                            chatMediaBytesFreed: c.freedBytes,
                            chatMediaRetentionDays: cleanupConfirmDays,
                            safeCheckInSelfiesRemoved: 0,
                            safeCheckInBytesFreed: 0,
                            estimatedBytesFreed: c.freedBytes,
                            errors: [],
                            ranAt: nowIso,
                          });
                          await onRunMediaCleanup({
                            includeChatMedia: false,
                            silent: true,
                          }).catch(() => undefined);
                          const afterStats = await refreshUsageStats();
                          const measuredStorageFreed =
                            beforeStats && afterStats
                              ? Math.max(
                                  0,
                                  beforeStats.storageUsedBytes -
                                    afterStats.storageUsedBytes
                                )
                              : 0;
                          setCleanupDelta({
                            storageFreedBytes: Math.max(
                              measuredStorageFreed,
                              c.freedBytes
                            ),
                            dbFreedBytes:
                              beforeStats &&
                              afterStats &&
                              beforeStats.dbUsedBytes !== null &&
                              afterStats.dbUsedBytes !== null
                                ? Math.max(
                                    0,
                                    beforeStats.dbUsedBytes -
                                      afterStats.dbUsedBytes
                                  )
                                : 0,
                            ranAt: nowIso,
                          });
                          setAutoClean30dNotice(
                            `Deleted ${c.deletedStorageFiles} media file(s) (>${cleanupConfirmDays}d) without PDF backup, freeing ${formatArchiveMb(c.freedBytes)}. Text messages kept intact.`
                          );
                          setCleanupConfirmDays(null);
                        } finally {
                          setCleanupDialogBusyMode(null);
                          setCleanupDialogProgress(null);
                        }
                      }}
                      className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {cleanupDialogBusyMode === 'delete_only' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                      <span>
                        {cleanupDialogBusyMode === 'delete_only'
                          ? 'Deleting Permanently...'
                          : 'Delete Permanently Without PDF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={cleanupDialogBusyMode !== null}
                      onClick={() => setCleanupConfirmDays(null)}
                      className="w-full min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium text-[#4A6355] hover:bg-[#F2F6F3] disabled:opacity-40"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
};
