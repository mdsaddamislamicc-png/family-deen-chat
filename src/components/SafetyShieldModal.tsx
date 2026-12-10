import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Ban,
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  CalendarHeart,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileUp,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Pencil,
  Phone,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  User,
  Users,
  Video,
  Volume2,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import {
  ChatRequest,
  FamilyProfile,
  isProtectedSuperAdmin,
  isSuperAdminMenuAuthorized,
  supabase,
  SUPABASE_ANON_KEY,
  SUPABASE_RLS_FIX_SQL,
  SUPABASE_SCHEMA_SQL,
  SUPABASE_URL,
} from '../lib/supabase';
import { PushPermissionState } from '../lib/pushNotifications';
import {
  getSavedCallRingtoneId,
  previewCallRingtone,
  stopCallRingtonePreview,
  unlockCallRingtoneAudio,
} from '../lib/callRingtoneService';
import {
  compressAvatarFile,
  FAMILY_RELATIONS,
  formatMemberRelationAndTitle,
} from '../lib/profileUtils';
import { formatBytesCompact } from '../lib/mediaOptimization';
import {
  AutoDownloadNetworkMode,
  clearMediaCacheOnly,
  getMediaCacheStats,
  MAX_MEDIA_CACHE_BYTES,
  MEDIA_CACHE_UPDATED_EVENT,
  MediaCacheStats,
} from '../lib/localMediaCache';
import {
  ExportChatBackupResult,
  RestoreChatBackupResult,
} from '../lib/chatBackup';
import { ChatWallpaperId, getChatTheme } from '../lib/chatThemes';
import { useBackHandler } from '../lib/backNavigation';
import { saveAndNotifyDownload } from '../lib/unifiedDownload';
import {
  isNativeAndroidApk,
  isNativeAppUpdaterAvailable,
  isNativeTtsAvailable,
  openNativeAppDetailsSettings,
  showNativeAndroidTestNotification,
  speakNativeTts,
  stopNativeTts,
} from '../lib/capacitorBridge';
import {
  CurrentDeviceVaultSnapshot,
  formatMaskedImei,
  loadCurrentDeviceEmergencyImei,
  saveCurrentDeviceEmergencyImei,
} from '../lib/deviceTelemetry';
import {
  extractImeisFromText,
  launchStarHash06Dialer,
  notifyDeviceImeiVaultUpdated,
  scanImeiScreenshot,
} from '../lib/imeiScanner';
import { Avatar } from './Avatar';
import { getCycleSummaryBadgeForLocalStorage } from './PrivateCycleTrackerModal';
import { VerificationVideoPlayer } from './VerificationVideoPlayer';

type MediaPermState = 'granted' | 'denied' | 'prompt';

async function queryMediaPermissionSafe(
  name: 'microphone' | 'camera'
): Promise<MediaPermState> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return 'prompt';
    }
    const status = await navigator.permissions.query({
      name: name as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'denied') {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

const PERMANENT_APP_URL = 'https://saddam-deen-connect.ai.studio';
const FAMILY_INVITE_MESSAGE =
  'Assalamualaikum! Join our private, verified family space on Family Deen Chat:';
const APP_UPDATE_COUNTDOWN_SECONDS = 15;

export interface ProfileEditFormData {
  full_name: string;
  phone: string | null;
  family_relation: string;
  custom_title: string | null;
  avatarBlob?: Blob | null;
}

interface SafetyShieldModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FamilyProfile | null;
  pendingProfiles: FamilyProfile[];
  schemaMissing: boolean;
  rlsError?: string | null;
  initialEditProfile?: boolean;
  wallpaperId?: ChatWallpaperId;
  onStartOwnVerification?: () => void;
  onReviewProfile?: (profileId: string, approve: boolean) => Promise<void>;
  onUpdateProfile?: (updates: ProfileEditFormData) => Promise<void>;
  onSignOut?: () => Promise<void>;
  onDeleteOwnAccount?: (confirmationKeyword?: string) => Promise<void>;
  onRetryConnection?: () => Promise<void>;
  pushStatus?: PushPermissionState;
  enablingPush?: boolean;
  onEnablePushNotifications?: () => Promise<void> | void;
  onOpenPushDiagnostics?: () => void;
  allowMemberPushDiagnostics?: boolean;
  isHelperAdmin?: boolean;
  helperAdminPendingCount?: number;
  onOpenHelperAdminPanel?: () => void;
  canInstallApp?: boolean;
  isAppInstalled?: boolean;
  onInstallApp?: () => Promise<boolean>;
  onNotifyToast?: (message: string) => void;
  autoCacheMediaEnabled?: boolean;
  onToggleAutoCacheMedia?: (enabled: boolean) => void;
  autoDownloadNetworkMode?: AutoDownloadNetworkMode;
  onChangeAutoDownloadNetworkMode?: (mode: AutoDownloadNetworkMode) => void;
  chatFreezeEnabled?: boolean;
  onEnableChatFreeze?: (
    pin: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDisableChatFreeze?: (
    pin: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onExportEncryptedBackup?: (options: {
    passphrase: string;
    includeMedia: boolean;
    onProgress?: (label: string) => void;
  }) => Promise<ExportChatBackupResult>;
  onRestoreEncryptedBackup?: (options: {
    file: File;
    passphrase: string;
    onProgress?: (label: string) => void;
  }) => Promise<RestoreChatBackupResult>;
  declinedOrBlockedRequests?: ChatRequest[];
  onReconnectOrUnblock?: (req: ChatRequest) => Promise<boolean>;
  onToggleDiscoverability?: (visible: boolean) => Promise<void> | void;
  updatingDiscoverability?: boolean;
  discoverabilityColumnMissing?: boolean;
  onOpenCycleTracker?: () => void;
}

export function formatRemaining24h(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Expired (auto-deleted)';
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${mins}m until auto-delete`;
}

export const SafetyShieldModal: React.FC<SafetyShieldModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  pendingProfiles,
  schemaMissing,
  rlsError = null,
  initialEditProfile = false,
  wallpaperId = 'masjid_emerald',
  onStartOwnVerification,
  onReviewProfile,
  onUpdateProfile,
  onSignOut,
  onDeleteOwnAccount,
  onRetryConnection,
  pushStatus = 'default',
  enablingPush = false,
  onEnablePushNotifications,
  onOpenPushDiagnostics,
  allowMemberPushDiagnostics = false,
  isHelperAdmin = false,
  helperAdminPendingCount = 0,
  onOpenHelperAdminPanel,
  canInstallApp = false,
  isAppInstalled = false,
  onInstallApp,
  onNotifyToast,
  autoCacheMediaEnabled = false,
  onToggleAutoCacheMedia,
  autoDownloadNetworkMode = 'wifi_and_mobile',
  onChangeAutoDownloadNetworkMode,
  chatFreezeEnabled = false,
  onEnableChatFreeze,
  onDisableChatFreeze,
  onExportEncryptedBackup,
  onRestoreEncryptedBackup,
  declinedOrBlockedRequests = [],
  onReconnectOrUnblock,
  onToggleDiscoverability,
  updatingDiscoverability = false,
  discoverabilityColumnMissing = false,
  onOpenCycleTracker,
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [copiedSql, setCopiedSql] = useState<'full' | 'rls' | null>(null);
  const [showSql, setShowSql] = useState(schemaMissing || Boolean(rlsError));
  const [freezePinFlow, setFreezePinFlow] = useState<
    'idle' | 'setup' | 'unlock'
  >('idle');
  const [freezePinInput, setFreezePinInput] = useState('');
  const [freezeShowPin, setFreezeShowPin] = useState(false);
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);
  const [freezeSuccess, setFreezeSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setFreezePinFlow('idle');
      setFreezePinInput('');
      setFreezeShowPin(false);
      setFreezeBusy(false);
      setFreezeError(null);
      setFreezeSuccess(null);
    }
  }, [isOpen]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Edit Profile states
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRelation, setEditRelation] = useState('Family Member');
  const [editCustomTitle, setEditCustomTitle] = useState('');
  const [editAvatarPreview, setEditAvatarPreview] = useState<string | null>(null);
  const [editAvatarBlob, setEditAvatarBlob] = useState<Blob | null>(null);
  const [editAvatarMeta, setEditAvatarMeta] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [downloadingAvatar, setDownloadingAvatar] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [updatingAccountPassword, setUpdatingAccountPassword] = useState(false);
  const [changePasswordError, setChangePasswordError] = useState<string | null>(
    null
  );
  const [changePasswordSuccess, setChangePasswordSuccess] = useState<
    string | null
  >(null);
  // Device Info & Optional Emergency IMEI Vault (member's own device only)
  const [deviceVaultOpen, setDeviceVaultOpen] = useState(false);
  const [deviceVaultLoading, setDeviceVaultLoading] = useState(false);
  const [deviceVaultInfo, setDeviceVaultInfo] =
    useState<CurrentDeviceVaultSnapshot | null>(null);
  const [imeiDraft, setImeiDraft] = useState('');
  const [imei2Draft, setImei2Draft] = useState('');
  const [showSavedImei, setShowSavedImei] = useState(false);
  const [copiedImeiSlot, setCopiedImeiSlot] = useState<
    'imei1' | 'imei2' | null
  >(null);
  const [savingImei, setSavingImei] = useState(false);
  const [imeiError, setImeiError] = useState<string | null>(null);
  const [imeiFeedback, setImeiFeedback] = useState<string | null>(null);
  const [dialerHelperVisible, setDialerHelperVisible] = useState(false);
  const [scanningImeiScreenshot, setScanningImeiScreenshot] = useState(false);
  const [imeiScanProgress, setImeiScanProgress] = useState<{
    pct: number;
    label: string;
  } | null>(null);
  const imeiScreenshotInputRef = useRef<HTMLInputElement | null>(null);
  const awaitingDialerReturnRef = useRef(false);
  const lastAutoClipboardTextRef = useRef<string>('');
  const imeiDraftRef = useRef(imeiDraft);
  imeiDraftRef.current = imeiDraft;
  const imei2DraftRef = useRef(imei2Draft);
  imei2DraftRef.current = imei2Draft;
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] =
    useState(false);
  const [deleteConsentChecked, setDeleteConsentChecked] = useState(false);
  const [deleteKeywordInput, setDeleteKeywordInput] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(
    null
  );
  const [shareCopiedFeedback, setShareCopiedFeedback] = useState(false);
  const [installingApp, setInstallingApp] = useState(false);
  const [showUpdateAppModal, setShowUpdateAppModal] = useState(false);
  const [updateSecondsLeft, setUpdateSecondsLeft] = useState(
    APP_UPDATE_COUNTDOWN_SECONDS
  );
  const [cacheClearedCount, setCacheClearedCount] = useState<number | null>(
    null
  );
  const [micPermission, setMicPermission] = useState<MediaPermState>('prompt');
  const [cameraPermission, setCameraPermission] =
    useState<MediaPermState>('prompt');
  const [requestingMediaPerm, setRequestingMediaPerm] = useState<
    'microphone' | 'camera' | null
  >(null);
  const [testingCallReadiness, setTestingCallReadiness] = useState(false);
  const [callReadinessNote, setCallReadinessNote] = useState<string | null>(
    null
  );
  const [expandedAndroidGuide, setExpandedAndroidGuide] = useState<
    'battery' | 'pop' | null
  >(null);
  const [speakingHindiGuide, setSpeakingHindiGuide] = useState(false);

  // Offline Media Cache & Encrypted Backup states
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [cacheStats, setCacheStats] = useState<MediaCacheStats>({
    count: 0,
    totalBytes: 0,
    restoredMessageCount: 0,
    videoCount: 0,
    photoCount: 0,
  });
  const [clearingMediaCache, setClearingMediaCache] = useState(false);
  const [backupTab, setBackupTab] = useState<'export' | 'restore'>('export');
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportPassphraseConfirm, setExportPassphraseConfirm] = useState('');
  const [showExportPassphrase, setShowExportPassphrase] = useState(false);
  const [exportIncludeMedia, setExportIncludeMedia] = useState(true);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupProgressLabel, setBackupProgressLabel] = useState<string | null>(
    null
  );
  const [backupError, setBackupError] = useState<string | null>(null);
  const [lastExportResult, setLastExportResult] =
    useState<ExportChatBackupResult | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [showRestorePassphrase, setShowRestorePassphrase] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreSuccessText, setRestoreSuccessText] = useState<string | null>(
    null
  );

  const wasOpenRef = useRef(false);

  useBackHandler(
    isOpen && showDeleteAccountConfirm && !deletingAccount,
    () => setShowDeleteAccountConfirm(false),
    30
  );
  useBackHandler(
    isOpen && showUpdateAppModal && updateSecondsLeft > 1,
    () => setShowUpdateAppModal(false),
    25
  );
  useBackHandler(
    isOpen && deviceVaultOpen && !savingImei,
    () => setDeviceVaultOpen(false),
    20
  );
  useBackHandler(
    isOpen && changePasswordOpen && !updatingAccountPassword,
    () => setChangePasswordOpen(false),
    18
  );
  useBackHandler(
    isOpen && isEditingProfile && !savingProfile,
    () => setIsEditingProfile(false),
    15
  );
  useBackHandler(
    isOpen && expandedAndroidGuide !== null,
    () => setExpandedAndroidGuide(null),
    14
  );

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (justOpened && currentUser) {
      setEditName(currentUser.full_name || '');
      setEditPhone(currentUser.phone || '');
      setEditRelation(currentUser.family_relation || 'Family Member');
      setEditCustomTitle(currentUser.custom_title || '');
      setEditAvatarPreview(currentUser.avatar_url || null);
      setEditAvatarBlob(null);
      setEditAvatarMeta(null);
      setProfileError(null);
      setProfileSuccess(null);
      setChangePasswordOpen(false);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setUpdatingAccountPassword(false);
      setChangePasswordError(null);
      setChangePasswordSuccess(null);
      setShowDeleteAccountConfirm(false);
      setDeleteConsentChecked(false);
      setDeleteKeywordInput('');
      setDeletingAccount(false);
      setDeleteAccountError(null);
      setShareCopiedFeedback(false);
      setBackupError(null);
      setBackupProgressLabel(null);
      setRestoreSuccessText(null);
      setIsEditingProfile(Boolean(initialEditProfile && onUpdateProfile));
    } else if (!isOpen) {
      setIsEditingProfile(false);
      setEditAvatarMeta(null);
      setProfileError(null);
      setProfileSuccess(null);
      setChangePasswordOpen(false);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setUpdatingAccountPassword(false);
      setChangePasswordError(null);
      setChangePasswordSuccess(null);
      setShowDeleteAccountConfirm(false);
      setDeleteConsentChecked(false);
      setDeleteKeywordInput('');
      setDeletingAccount(false);
      setDeleteAccountError(null);
      setShareCopiedFeedback(false);
      setShowUpdateAppModal(false);
      setUpdateSecondsLeft(APP_UPDATE_COUNTDOWN_SECONDS);
      setExportPassphrase('');
      setExportPassphraseConfirm('');
      setRestorePassphrase('');
      setRestoreFile(null);
      setBackupError(null);
      setBackupProgressLabel(null);
    }
  }, [isOpen, currentUser, initialEditProfile, onUpdateProfile]);

  useEffect(() => {
    if (!isOpen || !currentUser?.id) return;
    let cancelled = false;
    setDeviceVaultLoading(true);
    void loadCurrentDeviceEmergencyImei(currentUser.id)
      .then((snapshot) => {
        if (cancelled) return;
        setDeviceVaultInfo(snapshot);
        setImeiDraft('');
      })
      .finally(() => {
        if (!cancelled) setDeviceVaultLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUser?.id]);

  useEffect(() => {
    if (!isOpen) {
      setShowSavedImei(false);
      setImeiDraft('');
      setImei2Draft('');
      setImeiError(null);
      setImeiFeedback(null);
      setDialerHelperVisible(false);
      setImeiScanProgress(null);
      awaitingDialerReturnRef.current = false;
    }
  }, [isOpen]);

  const applyDetectedImeis = useCallback(
    (
      detected1: string | null,
      detected2: string | null,
      sourceLabel: 'clipboard' | 'screenshot' | 'paste'
    ): boolean => {
      if (!detected1 && !detected2) return false;
      const cur1 = imeiDraftRef.current.replace(/\D/g, '');
      const cur2 = imei2DraftRef.current.replace(/\D/g, '');
      let next1 = imeiDraftRef.current;
      let next2 = imei2DraftRef.current;
      let filledCount = 0;

      if (detected1 && detected2) {
        next1 = detected1;
        next2 = detected2;
        filledCount = 2;
      } else {
        const single = detected1 || detected2 || '';
        if (!single) return false;
        if (cur1.length === 15 && cur1 !== single && cur2.length < 15) {
          next2 = single;
          filledCount = 1;
        } else if (cur1 !== single) {
          next1 = single;
          filledCount = 1;
        } else {
          return false;
        }
      }

      setImeiDraft(next1);
      setImei2Draft(next2);
      setImeiError(null);

      const viaText =
        sourceLabel === 'screenshot'
          ? 'screenshot se'
          : sourceLabel === 'paste'
            ? 'paste se'
            : 'clipboard se';

      if (filledCount === 2) {
        setImeiFeedback(
          `IMEI 1 aur IMEI 2 dono ${viaText} auto-fill ho gaye! Ab "Save to Vault" dabayein.`
        );
      } else if (next2 && next2 !== imei2DraftRef.current) {
        setImeiFeedback(
          `IMEI 2 ${viaText} auto-fill ho gaya! Ab "Save to Vault" dabayein.`
        );
      } else {
        setImeiFeedback(
          `IMEI 1 ${viaText} auto-fill ho gaya! Dual-SIM ke liye IMEI 2 copy karein ya "Save to Vault" dabayein.`
        );
      }
      return true;
    },
    []
  );

  const handleOpenStarHash06Dialer = useCallback(() => {
    setImeiError(null);
    setImeiFeedback(null);
    setDialerHelperVisible(true);
    awaitingDialerReturnRef.current = true;
    launchStarHash06Dialer();
  }, []);

  const checkClipboardForImeis = useCallback(
    async (manualTrigger = false) => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.readText !== 'function'
      ) {
        if (manualTrigger) {
          setImeiError(
            'Clipboard auto-read is browser mein supported nahi hai — direct box mein paste karein ya Screenshot scan karein.'
          );
        }
        return;
      }
      try {
        const text = await navigator.clipboard.readText();
        const trimmed = (text || '').trim();
        if (!trimmed) {
          if (manualTrigger) {
            setImeiError(
              'Clipboard mein koi 15-digit IMEI number nahi mila. Pehle *#06# se number copy karein ya screenshot scan karein.'
            );
          }
          return;
        }
        if (!manualTrigger && trimmed === lastAutoClipboardTextRef.current) {
          return;
        }
        const extracted = extractImeisFromText(trimmed);
        if (!extracted.imei1 && !extracted.imei2) {
          if (manualTrigger) {
            setImeiError(
              'Clipboard mein valid 15-digit IMEI nahi mila. *#06# ka Screenshot le kar "Scan *#06# Screenshot" use karein.'
            );
          }
          return;
        }
        lastAutoClipboardTextRef.current = trimmed;
        awaitingDialerReturnRef.current = false;
        const applied = applyDetectedImeis(
          extracted.imei1,
          extracted.imei2,
          'clipboard'
        );
        if (!applied && manualTrigger) {
          setImeiFeedback('Yeh IMEI number pehle se box mein bhara hua hai.');
        }
      } catch {
        if (manualTrigger) {
          setImeiError(
            'Clipboard permission deny hui — direct IMEI box mein long-press karke Paste karein ya Screenshot scan karein.'
          );
        }
      }
    },
    [applyDetectedImeis]
  );

  const handleScanImeiScreenshotFile = useCallback(
    async (file: File) => {
      if (scanningImeiScreenshot) return;
      if (!file.type.startsWith('image/')) {
        setImeiError('Please select a valid *#06# screenshot image (PNG/JPG).');
        return;
      }
      setImeiError(null);
      setImeiFeedback(null);
      setScanningImeiScreenshot(true);
      setImeiScanProgress({ pct: 10, label: 'Loading screenshot...' });

      try {
        const result = await scanImeiScreenshot(file, (pct, label) => {
          setImeiScanProgress({ pct, label });
        });
        if (!result.imei1 && !result.imei2) {
          setImeiError(
            'Screenshot mein 15-digit IMEI saaf nahi padha ja saka. Clear *#06# screenshot select karein ya number copy karke wapas aayein.'
          );
          return;
        }
        awaitingDialerReturnRef.current = false;
        const filled = applyDetectedImeis(
          result.imei1,
          result.imei2,
          'screenshot'
        );
        if (!filled) {
          setImeiFeedback('Detected IMEI pehle se box mein bhara hua hai.');
        }
      } catch (err) {
        setImeiError(
          err instanceof Error
            ? `Screenshot scan error: ${err.message}`
            : 'Screenshot scan nahi ho saka. Dobara try karein ya number copy karein.'
        );
      } finally {
        setScanningImeiScreenshot(false);
        setImeiScanProgress(null);
        if (imeiScreenshotInputRef.current) {
          imeiScreenshotInputRef.current.value = '';
        }
      }
    },
    [applyDetectedImeis, scanningImeiScreenshot]
  );

  // Auto-Clipboard Detector when returning from *#06# native dialer (window focus / tab visible / Capacitor app resume)
  useEffect(() => {
    if (!isOpen || !deviceVaultOpen) return;

    const triggerCheck = () => {
      if (savingImei || scanningImeiScreenshot) return;
      const cur1 = imeiDraftRef.current.replace(/\D/g, '');
      const cur2 = imei2DraftRef.current.replace(/\D/g, '');
      const needsAutoFill =
        awaitingDialerReturnRef.current ||
        cur1.length < 15 ||
        cur2.length < 15;
      if (!needsAutoFill) return;
      window.setTimeout(() => {
        void checkClipboardForImeis(false);
      }, 280);
    };

    const onWindowFocus = () => triggerCheck();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    };

    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    let removeCapListener: (() => void) | null = null;
    let active = true;
    void import('@capacitor/app')
      .then(async ({ App }) => {
        if (!active || !App?.addListener) return;
        const handle = await App.addListener('appStateChange', (state) => {
          if (state.isActive) {
            triggerCheck();
          }
        });
        if (!active) {
          void handle.remove();
        } else {
          removeCapListener = () => {
            void handle.remove();
          };
        }
      })
      .catch(() => {
        // Web browser environment without Capacitor native bridge
      });

    return () => {
      active = false;
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (removeCapListener) {
        removeCapListener();
      }
    };
  }, [
    checkClipboardForImeis,
    deviceVaultOpen,
    isOpen,
    savingImei,
    scanningImeiScreenshot,
  ]);

  useEffect(() => {
    if (!isOpen || !currentUser?.id) return;
    let cancelled = false;
    const refreshStats = () => {
      void getMediaCacheStats(currentUser.id).then((stats) => {
        if (!cancelled) setCacheStats(stats);
      });
    };
    refreshStats();
    const onCacheEvent = () => refreshStats();
    window.addEventListener(MEDIA_CACHE_UPDATED_EVENT, onCacheEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(MEDIA_CACHE_UPDATED_EVENT, onCacheEvent);
    };
  }, [isOpen, currentUser?.id]);

  useEffect(() => {
    if (!isOpen || !currentUser?.id) {
      stopCallRingtonePreview();
      setTestingCallReadiness(false);
      if (isNativeTtsAvailable()) {
        void stopNativeTts();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setSpeakingHindiGuide(false);
      setExpandedAndroidGuide(null);
      return;
    }
    let cancelled = false;
    const syncMediaPerms = async () => {
      const [mic, cam] = await Promise.all([
        queryMediaPermissionSafe('microphone'),
        queryMediaPermissionSafe('camera'),
      ]);
      if (!cancelled) {
        setMicPermission(mic);
        setCameraPermission(cam);
      }
    };
    void syncMediaPerms();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncMediaPerms();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      if (isNativeTtsAvailable()) {
        void stopNativeTts();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isOpen, currentUser?.id]);

  useEffect(() => {
    if (schemaMissing || rlsError) {
      setShowSql(true);
    }
  }, [schemaMissing, rlsError]);

  useEffect(() => {
    if (!showUpdateAppModal) return;

    let cancelled = false;
    setUpdateSecondsLeft(APP_UPDATE_COUNTDOWN_SECONDS);
    setCacheClearedCount(null);

    // Clear stale Cache Storage entries & check service worker updates while keeping Supabase auth intact
    void (async () => {
      let cleared = 0;
      try {
        if (typeof window !== 'undefined' && 'caches' in window) {
          const cacheKeys = await window.caches.keys();
          await Promise.all(
            cacheKeys.map(async (key) => {
              const ok = await window.caches.delete(key);
              if (ok) cleared += 1;
            })
          );
        }
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.allSettled(regs.map((reg) => reg.update()));
        }
      } catch {
        // Non-fatal: reload will still fetch fresh bundle
      }
      if (!cancelled) {
        setCacheClearedCount(cleared);
      }
    })();

    const intervalId = window.setInterval(() => {
      setUpdateSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(intervalId);
          window.setTimeout(() => {
            if (!cancelled) {
              window.location.reload();
            }
          }, 120);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [showUpdateAppModal]);

  if (!isOpen) return null;

  const copyShareInviteFallback = async () => {
    const shareText = `${FAMILY_INVITE_MESSAGE} ${PERMANENT_APP_URL}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareText);
      } else {
        throw new Error('Clipboard unavailable');
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignore fallback copy failure
      }
    }
    setShareCopiedFeedback(true);
    onNotifyToast?.('App link copied');
    window.setTimeout(() => setShareCopiedFeedback(false), 3000);
  };

  const handleShareApp = async () => {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function'
    ) {
      try {
        await navigator.share({
          title: 'Family Deen Chat',
          text: FAMILY_INVITE_MESSAGE,
          url: PERMANENT_APP_URL,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Non-abort share error -> fall back cleanly to clipboard copy
      }
    }
    await copyShareInviteFallback();
  };

  const handleInstallAppClick = async () => {
    if (!canInstallApp || !onInstallApp || installingApp) return;
    setInstallingApp(true);
    try {
      await onInstallApp();
    } finally {
      setInstallingApp(false);
    }
  };

  const handleCopySql = async (type: 'full' | 'rls') => {
    try {
      await navigator.clipboard.writeText(
        type === 'rls' ? SUPABASE_RLS_FIX_SQL : SUPABASE_SCHEMA_SQL
      );
      setCopiedSql(type);
      window.setTimeout(() => setCopiedSql(null), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleStartEditProfile = () => {
    if (!currentUser) return;
    setEditName(currentUser.full_name || '');
    setEditPhone(currentUser.phone || '');
    setEditRelation(currentUser.family_relation || 'Family Member');
    setEditCustomTitle(currentUser.custom_title || '');
    setEditAvatarPreview(currentUser.avatar_url || null);
    setEditAvatarBlob(null);
    setEditAvatarMeta(null);
    setProfileError(null);
    setProfileSuccess(null);
    setIsEditingProfile(true);
  };

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileError(null);
    try {
      const compressed = await compressAvatarFile(file);
      setEditAvatarPreview(compressed.dataUrl);
      setEditAvatarBlob(compressed.blob);
      setEditAvatarMeta(
        `Optimized ${formatBytesCompact(compressed.originalBytes)} → ${formatBytesCompact(compressed.compressedBytes)} (${compressed.extension.toUpperCase()})`
      );
    } catch {
      setProfileError('Please choose a valid JPEG, PNG, or WebP image.');
    }
  };

  const handleDownloadProfilePhoto = async (
    photoUrl: string | null | undefined
  ) => {
    if (!photoUrl || downloadingAvatar) return;
    setDownloadingAvatar(true);
    setProfileError(null);
    try {
      const response = await fetch(photoUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const mime = (blob.type || '').toLowerCase();
      const ext = mime.includes('webp')
        ? 'webp'
        : mime.includes('png')
          ? 'png'
          : 'jpg';
      const res = await saveAndNotifyDownload({
        blob,
        fileName: `family-deen-profile-photo.${ext}`,
        mimeType: blob.type || 'image/jpeg',
        category: 'photo',
        titleOverride: isNativeAndroidApk()
          ? 'Photo saved to Gallery'
          : 'Profile photo saved',
      });
      if (!res.ok) {
        onNotifyToast?.(res.error || 'Could not save profile photo.');
      }
    } catch {
      const a = document.createElement('a');
      a.href = photoUrl;
      a.download = 'family-deen-profile-photo.jpg';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setDownloadingAvatar(false);
    }
  };

  const handleRequestMediaPermission = async (
    kind: 'microphone' | 'camera'
  ) => {
    setRequestingMediaPerm(kind);
    setCallReadinessNote(null);
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCallReadinessNote(
          `${kind === 'microphone' ? 'Microphone' : 'Camera'} access is unavailable in this browser.`
        );
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === 'microphone' ? { audio: true } : { video: true }
      );
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      if (kind === 'microphone') {
        setMicPermission('granted');
        setCallReadinessNote('Microphone allowed for incoming & outgoing calls.');
      } else {
        setCameraPermission('granted');
        setCallReadinessNote('Camera allowed for video calls.');
      }
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        if (kind === 'microphone') setMicPermission('denied');
        else setCameraPermission('denied');
        setCallReadinessNote(
          isNativeAndroidApk()
            ? `${kind === 'microphone' ? 'Microphone' : 'Camera'} permission was denied. Allow ${kind} access in Android Settings -> Apps -> Family Deen Chat -> Permissions.`
            : `${kind === 'microphone' ? 'Microphone' : 'Camera'} was blocked. Open browser Site Settings -> Permissions to allow it.`
        );
      } else {
        setCallReadinessNote(
          err instanceof Error
            ? err.message
            : `Unable to request ${kind} permission.`
        );
      }
    } finally {
      setRequestingMediaPerm(null);
      const queried = await queryMediaPermissionSafe(kind);
      if (queried === 'granted' || queried === 'denied') {
        if (kind === 'microphone') setMicPermission(queried);
        else setCameraPermission(queried);
      }
    }
  };

  const handleTestIncomingCallAlert = async () => {
    if (testingCallReadiness) {
      stopCallRingtonePreview();
      setTestingCallReadiness(false);
      return;
    }

    unlockCallRingtoneAudio();
    setTestingCallReadiness(true);
    setCallReadinessNote(null);

    previewCallRingtone(getSavedCallRingtoneId(), {
      maxDurationMs: 4200,
      onAutoStop: () => {
        setTestingCallReadiness(false);
      },
    });

    const title = '📹 Test Incoming Call — Family Deen Chat';
    const body =
      'Incoming call ring & banner verified! Calls can ring on this device.';
    let bannerShown = false;

    if (isNativeAndroidApk()) {
      const nativeTest = await showNativeAndroidTestNotification({
        title,
        body,
      });
      bannerShown = nativeTest.triggered;
    } else if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      const notifOptions: NotificationOptions & {
        vibrate?: number[];
        renotify?: boolean;
      } = {
        body,
        icon: new URL('/pwa-192x192.png', window.location.origin).href,
        badge: new URL('/notification-badge.png', window.location.origin).href,
        tag: 'fdc-call-readiness-test',
        renotify: true,
        requireInteraction: true,
        vibrate: [500, 300, 500, 800, 500, 300, 500],
      };

      try {
        if ('serviceWorker' in navigator) {
          const reg =
            (await navigator.serviceWorker.getRegistration(
              '/firebase-messaging-sw.js'
            )) || (await navigator.serviceWorker.getRegistration('/'));
          if (reg?.showNotification) {
            await reg.showNotification(title, notifOptions);
            bannerShown = true;
          }
        }
      } catch {
        // Fallback to window Notification below
      }

      if (!bannerShown) {
        try {
          new Notification(title, {
            body: notifOptions.body,
            icon: notifOptions.icon,
            badge: notifOptions.badge,
            tag: notifOptions.tag,
          });
          bannerShown = true;
        } catch {
          // Non-fatal on browsers disallowing direct Notification constructor
        }
      }
    }

    setCallReadinessNote(
      bannerShown
        ? 'Playing your incoming ringtone and showing a test call banner.'
        : pushStatus === 'granted'
          ? 'Playing your incoming ringtone. Check phone notification shade if banners are muted.'
          : 'Playing your incoming ringtone. Allow Notifications above to test the lock-screen banner too.'
    );
  };

  const handleSpeakHindiReadiness = () => {
    const guideText =
      'Phone band hone par bhi call aane ke liye do aasan settings chalu karein. Pehla, Background Battery mein Allow ya Unrestricted chunein. Doosra, Pop on Screen aur Lock Screen chalu rakhein.';

    if (isNativeTtsAvailable()) {
      if (speakingHindiGuide) {
        void stopNativeTts();
        setSpeakingHindiGuide(false);
        return;
      }
      setSpeakingHindiGuide(true);
      void speakNativeTts({
        text: guideText,
        lang: 'hi-IN',
        rate: 0.94,
        keepAlive: true,
        title: 'Call Readiness Guide',
        subtitle: 'Hindi Voice Guide',
      }).finally(() => {
        setSpeakingHindiGuide(false);
      });
      return;
    }

    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setCallReadinessNote(
        'Voice guide is unavailable on this browser — tap Open Setting on either row below.'
      );
      return;
    }

    if (speakingHindiGuide) {
      window.speechSynthesis.cancel();
      setSpeakingHindiGuide(false);
      return;
    }

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(guideText);
    utter.lang = 'hi-IN';
    utter.rate = 0.94;
    utter.onend = () => setSpeakingHindiGuide(false);
    utter.onerror = () => setSpeakingHindiGuide(false);
    setSpeakingHindiGuide(true);
    window.speechSynthesis.speak(utter);
  };

  const handleOpenAndroidSetting = (kind: 'battery' | 'pop') => {
    setExpandedAndroidGuide((prev) => (prev === kind ? null : kind));

    if (typeof document === 'undefined') return;
    const isAndroidDevice =
      typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
    if (!isAndroidDevice) return;

    const launchIntentUri = (uri: string) => {
      const link = document.createElement('a');
      link.href = uri;
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };

    const appDetailsIntent =
      'intent://settings/applications/com.familydeen.chat#Intent;scheme=package;action=android.settings.APPLICATION_DETAILS_SETTINGS;end';

    if (kind === 'battery') {
      launchIntentUri(
        'intent:#Intent;action=android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS;end'
      );
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          if (isNativeAppUpdaterAvailable()) {
            void openNativeAppDetailsSettings();
          } else {
            launchIntentUri(appDetailsIntent);
          }
        }
      }, 650);
    } else if (isNativeAppUpdaterAvailable()) {
      void openNativeAppDetailsSettings();
    } else {
      launchIntentUri(appDetailsIntent);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateProfile || !currentUser) return;

    const trimmedName = editName.trim();
    if (!trimmedName) {
      setProfileError('Full Name cannot be empty.');
      return;
    }
    const cleanCustomTitle = editCustomTitle.trim() || null;
    if (editRelation === 'Custom Title / Relation' && !cleanCustomTitle) {
      setProfileError(
        'Please enter your Title / Designation (e.g. Mufti, Alim, Doctor, Engineer, Teacher).'
      );
      return;
    }

    setSavingProfile(true);
    setProfileError(null);
    setProfileSuccess(null);
    try {
      await onUpdateProfile({
        full_name: trimmedName,
        phone: editPhone.trim() || null,
        family_relation: editRelation || 'Family Member',
        custom_title: cleanCustomTitle,
        avatarBlob: editAvatarBlob,
      });
      setIsEditingProfile(false);
      setEditAvatarBlob(null);
      setProfileSuccess('Profile updated cleanly.');
      window.setTimeout(() => setProfileSuccess(null), 4000);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Failed to update profile.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || updatingAccountPassword) return;

    setChangePasswordError(null);
    setChangePasswordSuccess(null);

    if (!currentPasswordInput) {
      setChangePasswordError('Please enter your current password.');
      return;
    }
    if (newPasswordInput.length < 6) {
      setChangePasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPasswordInput === currentPasswordInput) {
      setChangePasswordError(
        'New password must be different from your current password.'
      );
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      setChangePasswordError('New password and confirmation do not match.');
      return;
    }

    setUpdatingAccountPassword(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const authEmail = userData.user?.email || currentUser.email || null;
      if (!authEmail) {
        setChangePasswordError(
          'Unable to verify your account email in the active session.'
        );
        return;
      }

      // Verify Current Password via ephemeral non-persisting client so active session / gatekeeper never resets
      const verifyClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
        email: authEmail,
        password: currentPasswordInput,
      });
      if (verifyErr) {
        setChangePasswordError(
          'Current password is incorrect. Please try again.'
        );
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPasswordInput,
      });
      if (updateErr) {
        setChangePasswordError(updateErr.message);
        return;
      }

      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setChangePasswordOpen(false);
      const successMsg =
        'Alhamdulillah, your password has been updated securely.';
      setChangePasswordSuccess(successMsg);
      onNotifyToast?.(successMsg);
    } catch (err) {
      setChangePasswordError(
        err instanceof Error
          ? err.message
          : 'Unable to update password right now. Please try again.'
      );
    } finally {
      setUpdatingAccountPassword(false);
    }
  };

  const activeTheme = getChatTheme(wallpaperId);

  const isSuperAdmin =
    currentUser?.role === 'super_admin' &&
    currentUser?.is_admin === true &&
    currentUser?.verification_status === 'verified';

  const isHelperAdminActive = Boolean(
    currentUser &&
      !isSuperAdmin &&
      !isProtectedSuperAdmin(currentUser) &&
      !isSuperAdminMenuAuthorized(currentUser) &&
      (isHelperAdmin || currentUser.role === 'helper_admin') &&
      currentUser.verification_status === 'verified' &&
      !currentUser.is_blocked
  );

  const canSelfDeleteAccount = Boolean(
    currentUser &&
      onDeleteOwnAccount &&
      !isSuperAdmin &&
      !isProtectedSuperAdmin(currentUser) &&
      !isSuperAdminMenuAuthorized(currentUser)
  );

  const relationOptions = FAMILY_RELATIONS.includes(editRelation)
    ? FAMILY_RELATIONS
    : [editRelation, ...FAMILY_RELATIONS];

  const reviewQueue = pendingProfiles.filter(
    (p) =>
      p.id !== currentUser?.id &&
      p.role !== 'super_admin' &&
      !p.is_admin &&
      (p.verification_status === 'video_submitted' ||
        p.verification_status === 'pending')
  );

  const superAdminProfiles = pendingProfiles.filter(
    (p) => p.role === 'super_admin' || p.is_admin
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Safety Shield and Family Privacy Center"
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div
        className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border ${activeTheme.modalSurfaceClass} shadow-xl max-h-[90vh] flex flex-col overflow-hidden`}
      >
        {/* Mobile bottom-sheet drag indicator */}
        <div
          className={`sm:hidden w-10 h-1.5 rounded-full mx-auto mt-3 shrink-0 ${
            activeTheme.isDark ? 'bg-white/25' : 'bg-black/15'
          }`}
        />

        {/* Header */}
        <div
          className={`px-5 py-4 border-b ${activeTheme.sidebarSectionBorderClass} flex items-center justify-between gap-3 shrink-0`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center`}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2
                className={`font-serif text-lg font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
              >
                Saddam Family Safety Shield
              </h2>
              <p className={`text-xs ${activeTheme.sidebarMutedTextClass}`}>
                Identity protection · Profile settings · 24h auto-delete
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Safety Shield"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl ${activeTheme.topHeaderBtnHoverClass}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className={`flex-1 overflow-y-auto p-5 space-y-5 ${activeTheme.modalBodyBgClass}`}>
          {/* Current Account Profile & Edit Profile */}
          {currentUser && (
            <section
              className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-3.5`}
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-full overflow-hidden shrink-0">
                    <Avatar
                      src={currentUser.avatar_url}
                      name={currentUser.full_name}
                      size="lg"
                      className="!w-full !h-full"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <p
                        className={`font-semibold text-sm sm:text-base ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        {currentUser.full_name}
                      </p>
                      {isHelperAdminActive && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 shrink-0">
                          Helper Admin
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs ${activeTheme.sidebarMutedTextClass} truncate`}
                    >
                      {formatMemberRelationAndTitle(currentUser)}
                      {currentUser.phone ? ` · ${currentUser.phone}` : ''}
                    </p>
                    <p
                      className={`text-xs font-medium ${activeTheme.headerAccentTextClass} truncate`}
                    >
                      {isSuperAdmin
                        ? 'Super Admin · Verified & Protected'
                        : isHelperAdminActive
                          ? 'Helper Admin · Verified Family Member'
                          : currentUser.verification_status === 'verified'
                            ? 'Verified Family Member'
                            : currentUser.verification_status === 'video_submitted'
                              ? '5s Video Awaiting Super Admin'
                              : currentUser.verification_status === 'rejected'
                                ? 'Verification Declined'
                                : 'Pending Super Admin Approval'}
                    </p>
                  </div>
                </div>

                {!isEditingProfile && (currentUser.avatar_url || onUpdateProfile) && (
                  <div
                    className={`grid gap-2.5 w-full ${
                      currentUser.avatar_url && onUpdateProfile
                        ? 'grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {currentUser.avatar_url && (
                      <button
                        type="button"
                        disabled={downloadingAvatar}
                        onClick={() =>
                          void handleDownloadProfilePhoto(currentUser.avatar_url)
                        }
                        aria-label="Download current profile photo"
                        className={`min-h-[44px] w-full px-3 py-2 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass} flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60`}
                      >
                        {downloadingAvatar ? (
                          <Loader2
                            className={`w-3.5 h-3.5 animate-spin shrink-0 ${activeTheme.headerAccentTextClass}`}
                          />
                        ) : (
                          <Download
                            className={`w-3.5 h-3.5 shrink-0 ${activeTheme.headerAccentTextClass}`}
                          />
                        )}
                        <span className="truncate">
                          {downloadingAvatar ? 'Saving...' : 'Download Photo'}
                        </span>
                      </button>
                    )}
                    {onUpdateProfile && (
                      <button
                        type="button"
                        onClick={handleStartEditProfile}
                        className={`min-h-[44px] w-full px-3.5 py-2 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass} flex items-center justify-center gap-1.5 transition-colors`}
                      >
                        <Pencil
                          className={`w-3.5 h-3.5 shrink-0 ${activeTheme.headerAccentTextClass}`}
                        />
                        <span className="truncate">Edit Profile</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {profileSuccess && !isEditingProfile && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${activeTheme.accentPillClass}`}
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              {/* Profile Media Preference: Auto-Download Media (Wi-Fi / Mobile Data) */}
              {onToggleAutoCacheMedia && (
                <div
                  className={`rounded-xl border p-3 space-y-2.5 ${activeTheme.floatingBorderClass} ${
                    autoCacheMediaEnabled ? 'bg-[#15803D]/[0.06]' : activeTheme.floatingSurfaceClass
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Wifi
                        className={`w-4 h-4 shrink-0 mt-0.5 ${activeTheme.headerAccentTextClass}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p
                            className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                          >
                            Auto-Download Media (Wi-Fi / Mobile Data)
                          </p>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                              autoCacheMediaEnabled
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#E2EBE4] text-[#4A6355]'
                            }`}
                          >
                            {autoCacheMediaEnabled ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] leading-snug mt-0.5 ${activeTheme.sidebarMutedTextClass}`}
                        >
                          Saves incoming photos &amp; videos to phone storage via resumable download so videos remain playable even after 24h cloud auto-delete.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoCacheMediaEnabled}
                      aria-label="Toggle Auto-Download Media (Wi-Fi / Mobile Data)"
                      onClick={() =>
                        onToggleAutoCacheMedia(!autoCacheMediaEnabled)
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        autoCacheMediaEnabled ? 'bg-[#15803D]' : 'bg-[#C8D8CC]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          autoCacheMediaEnabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {autoCacheMediaEnabled && onChangeAutoDownloadNetworkMode && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_and_mobile')
                        }
                        className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_and_mobile'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : `${activeTheme.floatingSurfaceClass} ${activeTheme.sidebarPrimaryTextClass} ${activeTheme.floatingBorderClass}`
                        }`}
                      >
                        Wi-Fi + Mobile Data
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_only')
                        }
                        className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_only'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : `${activeTheme.floatingSurfaceClass} ${activeTheme.sidebarPrimaryTextClass} ${activeTheme.floatingBorderClass}`
                        }`}
                      >
                        Wi-Fi Only
                      </button>
                    </div>
                  )}

                  {cacheStats.count > 0 && (
                    <p
                      className={`text-[10px] font-mono tabular-nums ${activeTheme.sidebarMutedTextClass}`}
                    >
                      Saved offline: {cacheStats.count} item
                      {cacheStats.count === 1 ? '' : 's'}
                      {cacheStats.videoCount > 0
                        ? ` (${cacheStats.videoCount} video${cacheStats.videoCount === 1 ? '' : 's'})`
                        : ''}{' '}
                      · {formatBytesCompact(cacheStats.totalBytes)} /{' '}
                      {formatBytesCompact(MAX_MEDIA_CACHE_BYTES)}
                    </p>
                  )}
                </div>
              )}

              {/* Family Chat List Lock (Transparent Bubble Guard · 6-Digit PIN Inside Safety Shield Only) */}
              {onEnableChatFreeze && onDisableChatFreeze && (
                <div
                  className={`rounded-xl border p-3 space-y-2.5 ${activeTheme.floatingBorderClass} ${
                    chatFreezeEnabled
                      ? 'bg-[#15803D]/[0.07]'
                      : activeTheme.floatingSurfaceClass
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Lock
                        className={`w-4 h-4 shrink-0 mt-0.5 ${activeTheme.headerAccentTextClass}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p
                            className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                          >
                            🔒 Family Chat List Lock (Transparent Bubble Guard)
                          </p>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                              chatFreezeEnabled
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#E2EBE4] text-[#4A6355]'
                            }`}
                          >
                            {chatFreezeEnabled ? 'LOCKED' : 'OFF'}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] leading-snug mt-0.5 ${activeTheme.sidebarMutedTextClass}`}
                        >
                          Sirf user list par 100% transparent colorful bubble
                          touch-guard lagata hai (chat list par koi PIN popup
                          nahi). Quran Reader aur Safety Shield bilkul normal
                          khule rehte hain.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={chatFreezeEnabled}
                      aria-label="Toggle Family Chat List Lock (Transparent Bubble Guard)"
                      disabled={freezeBusy}
                      onClick={() => {
                        setFreezeError(null);
                        setFreezeSuccess(null);
                        setFreezePinInput('');
                        setFreezeShowPin(false);
                        if (chatFreezeEnabled) {
                          setFreezePinFlow((prev) =>
                            prev === 'unlock' ? 'idle' : 'unlock'
                          );
                        } else {
                          setFreezePinFlow((prev) =>
                            prev === 'setup' ? 'idle' : 'setup'
                          );
                        }
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        chatFreezeEnabled ? 'bg-[#15803D]' : 'bg-[#C8D8CC]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          chatFreezeEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {freezePinFlow !== 'idle' && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (freezeBusy) return;
                        const cleanPin = freezePinInput.replace(/\D/g, '');
                        if (cleanPin.length !== 6) {
                          setFreezeError(
                            'Exact 6-digit PIN daalein (sirf numbers 0–9).'
                          );
                          return;
                        }
                        setFreezeBusy(true);
                        setFreezeError(null);
                        setFreezeSuccess(null);
                        try {
                          const result =
                            freezePinFlow === 'setup'
                              ? await onEnableChatFreeze(cleanPin)
                              : await onDisableChatFreeze(cleanPin);
                          if (!result.ok) {
                            setFreezeError(
                              result.error ||
                                (freezePinFlow === 'setup'
                                  ? 'Lock activate nahi ho saka. Dobara try karein.'
                                  : 'Galat 6-digit PIN. Dobara try karein.')
                            );
                            return;
                          }
                          setFreezePinInput('');
                          setFreezeShowPin(false);
                          setFreezePinFlow('idle');
                          setFreezeSuccess(
                            freezePinFlow === 'setup'
                              ? '🔒 Chat List Lock ON — user list par transparent bubble guard active hai.'
                              : '🔓 Chat List Lock OFF — sabhi family chats ab open ho sakti hain.'
                          );
                        } finally {
                          setFreezeBusy(false);
                        }
                      }}
                      className="pt-2 border-t border-black/5 space-y-2"
                    >
                      <label
                        htmlFor="safety-chat-freeze-pin-input"
                        className={`block text-[11px] font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                      >
                        {freezePinFlow === 'setup'
                          ? 'Naya 6-Digit PIN Banayein (lock ON karne ke liye):'
                          : '6-Digit PIN Daalein (lock OFF karne ke liye):'}
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="safety-chat-freeze-pin-input"
                          type={freezeShowPin ? 'text' : 'password'}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                          disabled={freezeBusy}
                          value={freezePinInput}
                          onChange={(e) => {
                            const digits = e.target.value
                              .replace(/\D/g, '')
                              .slice(0, 6);
                            setFreezePinInput(digits);
                            setFreezeError(null);
                          }}
                          placeholder="••••••"
                          className={`w-full min-h-[40px] pl-3.5 pr-11 rounded-xl border font-mono text-base tracking-[0.35em] text-center tabular-nums focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => setFreezeShowPin((prev) => !prev)}
                          aria-label={
                            freezeShowPin ? 'Hide 6-digit PIN' : 'Show 6-digit PIN'
                          }
                          title={freezeShowPin ? 'Hide PIN' : 'Show PIN'}
                          className="absolute right-1.5 w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-[#4A6355] cursor-pointer"
                        >
                          {freezeShowPin ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {freezeError && (
                        <p
                          role="alert"
                          className="text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5"
                        >
                          {freezeError}
                        </p>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="submit"
                          disabled={freezeBusy || freezePinInput.length !== 6}
                          className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-lg ${activeTheme.accentSolidBtnClass} text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer`}
                        >
                          {freezeBusy ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>
                                {freezePinFlow === 'setup'
                                  ? 'Locking...'
                                  : 'Checking...'}
                              </span>
                            </>
                          ) : freezePinFlow === 'setup' ? (
                            'Lock Chat List'
                          ) : (
                            'Unlock Chat List'
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={freezeBusy}
                          onClick={() => {
                            setFreezePinFlow('idle');
                            setFreezePinInput('');
                            setFreezeError(null);
                            setFreezeShowPin(false);
                          }}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} text-xs font-semibold ${activeTheme.sidebarMutedTextClass} cursor-pointer`}
                        >
                          Cancel
                        </button>
                      </div>
                      <p
                        className={`text-[10px] leading-snug ${activeTheme.sidebarMutedTextClass}`}
                      >
                        PIN salted SHA-256 hash ke roop mein locally save hota hai
                        (raw PIN kabhi store nahi hota).
                      </p>
                    </form>
                  )}

                  {freezeSuccess && freezePinFlow === 'idle' && (
                    <p
                      role="status"
                      className={`text-[11px] font-medium rounded-lg border px-2.5 py-1.5 ${activeTheme.accentPillClass}`}
                    >
                      {freezeSuccess}
                    </p>
                  )}
                </div>
              )}

              {/* Private Period & Cycle Calculator (100% Phone-Only localStorage · 0 KB Supabase) */}
              {onOpenCycleTracker && (() => {
                const cycleSummary = getCycleSummaryBadgeForLocalStorage(
                  currentUser.id
                );
                return (
                  <div
                    className={`rounded-xl border border-rose-500/25 bg-rose-500/[0.05] p-3 flex items-center justify-between gap-3`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CalendarHeart className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p
                            className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                          >
                            Private Period &amp; Cycle Calculator
                          </p>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-emerald-500/15 text-emerald-800 dark:text-emerald-200">
                            {cycleSummary.privacyBlur
                              ? 'Hidden · Local Only'
                              : cycleSummary.countdownLabel || '0 KB Server'}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] leading-snug mt-0.5 ${activeTheme.sidebarMutedTextClass}`}
                        >
                          100% private phone-only tracker with ovulation window,
                          visual calendar &amp; 3-month forecast.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenCycleTracker}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                );
              })()}

              {/* Inline Edit Profile Form */}
              {isEditingProfile && onUpdateProfile && (
                <form
                  onSubmit={handleSaveProfile}
                  className={`pt-3.5 border-t ${activeTheme.sidebarSectionBorderClass} space-y-4`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      className={`text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                    >
                      Edit Your Family Profile
                    </h3>
                    {isSuperAdmin && (
                      <span
                        className={`text-[11px] font-medium ${activeTheme.headerAccentTextClass}`}
                      >
                        Super Admin Protected
                      </span>
                    )}
                  </div>

                  {/* Avatar Photo Upload */}
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      {editAvatarPreview ? (
                        <img
                          src={editAvatarPreview}
                          alt="Updated profile preview"
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-full object-cover border border-[#E2EBE4] bg-white"
                        />
                      ) : (
                        <Avatar
                          src={null}
                          name={editName || currentUser.full_name}
                          size="lg"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Camera className="w-4 h-4 text-[#15803D]" />
                          Camera
                        </button>
                        <button
                          type="button"
                          onClick={() => galleryInputRef.current?.click()}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 transition-colors"
                        >
                          <ImageIcon className="w-4 h-4 text-[#15803D]" />
                          Gallery
                        </button>
                        {(currentUser.avatar_url || editAvatarPreview) && (
                          <button
                            type="button"
                            disabled={downloadingAvatar}
                            onClick={() =>
                              void handleDownloadProfilePhoto(
                                currentUser.avatar_url || editAvatarPreview
                              )
                            }
                            aria-label="Save current profile photo"
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                          >
                            {downloadingAvatar ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-[#15803D]" />
                            )}
                            <span>
                              {downloadingAvatar ? 'Saving...' : 'Save Current'}
                            </span>
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#4A6355]">
                        {editAvatarMeta
                          ? editAvatarMeta
                          : editAvatarBlob
                            ? 'New compressed photo ready to save.'
                            : 'Auto-compressed to crisp WebP/JPEG (max 256×256px, ≤80 KB).'}
                      </p>
                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={handleAvatarSelected}
                        className="hidden"
                      />
                      <input
                        ref={galleryInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarSelected}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Full Name */}
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="edit-profile-name"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        Full Name
                      </label>
                      <div className="relative">
                        <User className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                        <input
                          id="edit-profile-name"
                          type="text"
                          required
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Your full name"
                          className={`w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                      </div>
                    </div>

                    {/* Phone Number */}
                    <div>
                      <label
                        htmlFor="edit-profile-phone"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        Phone Number
                      </label>
                      <div className="relative">
                        <Phone className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                        <input
                          id="edit-profile-phone"
                          type="tel"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          placeholder="+1 555 019 2834"
                          className={`w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                      </div>
                    </div>

                    {/* Family Relation */}
                    <div>
                      <label
                        htmlFor="edit-profile-relation"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        Family Relation
                      </label>
                      <div className="relative">
                        <Users className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                        <select
                          id="edit-profile-relation"
                          value={editRelation}
                          onChange={(e) => setEditRelation(e.target.value)}
                          className={`w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        >
                          {relationOptions.map((rel) => (
                            <option key={rel} value={rel}>
                              {rel}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Custom Title / Designation */}
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="edit-profile-custom-title"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        {editRelation === 'Custom Title / Relation'
                          ? 'Custom Title / Relation (Required)'
                          : 'Title / Designation (Optional)'}
                      </label>
                      <div className="relative">
                        <Award className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`} />
                        <input
                          id="edit-profile-custom-title"
                          type="text"
                          maxLength={48}
                          required={editRelation === 'Custom Title / Relation'}
                          value={editCustomTitle}
                          onChange={(e) => setEditCustomTitle(e.target.value)}
                          placeholder="e.g. Mufti, Alim, Doctor, Engineer, Teacher"
                          className={`w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                      </div>
                    </div>
                  </div>

                  {isSuperAdmin && (
                    <p className={`text-[11px] ${activeTheme.sidebarMutedTextClass}`}>
                      Role (
                      <span className={`font-medium ${activeTheme.headerAccentTextClass}`}>
                        Super Admin
                      </span>
                      ) and verified status remain permanently protected while updating your profile.
                    </p>
                  )}

                  {profileError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                      <span>{profileError}</span>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl ${activeTheme.accentSolidBtnClass} text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors`}
                    >
                      <Check className="w-4 h-4" />
                      {savingProfile ? 'Saving Changes...' : 'Save Changes'}
                    </button>
                    <button
                      type="button"
                      disabled={savingProfile}
                      onClick={() => {
                        setIsEditingProfile(false);
                        setProfileError(null);
                      }}
                      className={`min-h-[44px] px-4 py-2.5 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} ${activeTheme.sidebarMutedTextClass} text-xs sm:text-sm font-medium transition-colors`}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Collapsible Change Account Password Card (0 KB extra server storage) */}
              <div
                className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} p-3.5 space-y-3`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}
                    >
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3
                        className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        Change Account Password
                      </h3>
                      <p
                        className={`text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}
                      >
                        Update your login password securely
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={changePasswordOpen}
                    onClick={() => {
                      setChangePasswordOpen((prev) => !prev);
                      setChangePasswordError(null);
                      if (!changePasswordOpen) {
                        setChangePasswordSuccess(null);
                      }
                    }}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} text-xs font-semibold ${activeTheme.headerAccentTextClass} shrink-0 transition-colors`}
                  >
                    {changePasswordOpen ? 'Close' : 'Change Password'}
                  </button>
                </div>

                {changePasswordSuccess && !changePasswordOpen && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3 py-2 text-xs font-medium flex items-center gap-2 ${activeTheme.accentPillClass}`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{changePasswordSuccess}</span>
                  </div>
                )}

                {changePasswordOpen && (
                  <form
                    onSubmit={handleChangeAccountPassword}
                    className={`pt-3 border-t ${activeTheme.sidebarSectionBorderClass} space-y-3`}
                  >
                    {changePasswordError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                        <span>{changePasswordError}</span>
                      </div>
                    )}

                    {/* Current Password */}
                    <div>
                      <label
                        htmlFor="edit-profile-current-password"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        Current Password
                      </label>
                      <div className="relative">
                        <Lock
                          className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`}
                        />
                        <input
                          id="edit-profile-current-password"
                          type={showCurrentPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          disabled={updatingAccountPassword}
                          value={currentPasswordInput}
                          onChange={(e) => {
                            setCurrentPasswordInput(e.target.value);
                            setChangePasswordError(null);
                          }}
                          placeholder="Enter current password"
                          className={`w-full min-h-[44px] pl-10 pr-11 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPassword((v) => !v)}
                          aria-label={
                            showCurrentPassword
                              ? 'Hide current password'
                              : 'Show current password'
                          }
                          className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center ${activeTheme.composerIconBtnClass}`}
                        >
                          {showCurrentPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* New Password */}
                    <div>
                      <label
                        htmlFor="edit-profile-new-password"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        New Password (min 6 characters)
                      </label>
                      <div className="relative">
                        <KeyRound
                          className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`}
                        />
                        <input
                          id="edit-profile-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          disabled={updatingAccountPassword}
                          value={newPasswordInput}
                          onChange={(e) => {
                            setNewPasswordInput(e.target.value);
                            setChangePasswordError(null);
                          }}
                          placeholder="At least 6 characters"
                          className={`w-full min-h-[44px] pl-10 pr-11 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={
                            showNewPassword
                              ? 'Hide new password'
                              : 'Show new password'
                          }
                          className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center ${activeTheme.composerIconBtnClass}`}
                        >
                          {showNewPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Confirm New Password */}
                    <div>
                      <label
                        htmlFor="edit-profile-confirm-new-password"
                        className={`block text-xs font-medium ${activeTheme.sidebarMutedTextClass} mb-1`}
                      >
                        Confirm New Password
                      </label>
                      <div className="relative">
                        <KeyRound
                          className={`w-4 h-4 ${activeTheme.sidebarMutedTextClass} absolute left-3.5 top-1/2 -translate-y-1/2`}
                        />
                        <input
                          id="edit-profile-confirm-new-password"
                          type={showConfirmNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          disabled={updatingAccountPassword}
                          value={confirmNewPasswordInput}
                          onChange={(e) => {
                            setConfirmNewPasswordInput(e.target.value);
                            setChangePasswordError(null);
                          }}
                          placeholder="Re-enter new password"
                          className={`w-full min-h-[44px] pl-10 pr-11 rounded-xl border text-sm focus:outline-none ${activeTheme.sidebarSearchClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmNewPassword((v) => !v)}
                          aria-label={
                            showConfirmNewPassword
                              ? 'Hide confirm new password'
                              : 'Show confirm new password'
                          }
                          className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center ${activeTheme.composerIconBtnClass}`}
                        >
                          {showConfirmNewPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
                      <button
                        type="submit"
                        disabled={updatingAccountPassword}
                        className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl ${activeTheme.accentSolidBtnClass} text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors`}
                      >
                        {updatingAccountPassword ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Updating Password...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            <span>Update Password</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Collapsible Device Info & Optional Emergency IMEI Vault */}
              <div
                className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} p-3.5 space-y-3`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}
                    >
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3
                          className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                        >
                          Device Info &amp; IMEI Vault
                        </h3>
                        {(deviceVaultInfo?.emergencyImei ||
                          deviceVaultInfo?.emergencyImei2) && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                            {deviceVaultInfo?.emergencyImei &&
                            deviceVaultInfo?.emergencyImei2
                              ? '2 Saved'
                              : 'Saved'}
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}
                      >
                        {deviceVaultInfo
                          ? `${deviceVaultInfo.displayLabel} · ${deviceVaultInfo.os}`
                          : 'Optional emergency IMEI backup'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={deviceVaultOpen}
                    onClick={() => {
                      setDeviceVaultOpen((prev) => !prev);
                      setImeiError(null);
                      if (!deviceVaultOpen) {
                        setImeiFeedback(null);
                        setShowSavedImei(false);
                      }
                    }}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} text-xs font-semibold ${activeTheme.headerAccentTextClass} shrink-0 transition-colors`}
                  >
                    {deviceVaultOpen ? 'Close' : 'Device Info'}
                  </button>
                </div>

                {imeiFeedback && !deviceVaultOpen && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3 py-2 text-xs font-medium flex items-center gap-2 ${activeTheme.accentPillClass}`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{imeiFeedback}</span>
                  </div>
                )}

                {deviceVaultOpen && (
                  <div className="space-y-3 pt-1 border-t border-black/5">
                    {/* Auto-detected hardware summary */}
                    <div
                      className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-3 space-y-1.5 text-[11px]`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={activeTheme.sidebarMutedTextClass}>
                          Device
                        </span>
                        <span
                          className={`font-semibold text-right truncate ${activeTheme.sidebarPrimaryTextClass}`}
                        >
                          {deviceVaultLoading
                            ? 'Detecting...'
                            : deviceVaultInfo?.displayLabel || 'Unknown'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className={activeTheme.sidebarMutedTextClass}>
                          OS Version
                        </span>
                        <span
                          className={`font-medium text-right ${activeTheme.sidebarPrimaryTextClass}`}
                        >
                          {deviceVaultInfo?.os || 'Unknown'}
                        </span>
                      </div>
                      {deviceVaultInfo?.networkOperator && (
                        <div className="flex items-center justify-between gap-2">
                          <span className={activeTheme.sidebarMutedTextClass}>
                            {deviceVaultInfo.networkOperator.includes('•')
                              ? 'Dual-SIM Carriers'
                              : 'SIM / Operator'}
                          </span>
                          <span
                            className={`font-medium text-right ${activeTheme.sidebarPrimaryTextClass}`}
                          >
                            {deviceVaultInfo.networkOperator}
                          </span>
                        </div>
                      )}
                      {deviceVaultInfo?.androidId && (
                        <div className="flex items-center justify-between gap-2">
                          <span className={activeTheme.sidebarMutedTextClass}>
                            Android ID
                          </span>
                          <span
                            className={`font-mono text-[10.5px] tabular-nums text-right ${activeTheme.sidebarPrimaryTextClass}`}
                          >
                            {deviceVaultInfo.androidId.slice(0, 6)}••••
                            {deviceVaultInfo.androidId.slice(-4)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Saved IMEI 1 & IMEI 2 Vault Preview (masked by default with View & Copy) */}
                    {(deviceVaultInfo?.emergencyImei ||
                      deviceVaultInfo?.emergencyImei2) && (
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <p className="text-[10.5px] font-semibold text-emerald-900">
                            Saved Emergency IMEI Vault
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowSavedImei((v) => !v)}
                            aria-label={
                              showSavedImei
                                ? 'Hide saved IMEIs'
                                : 'Show saved IMEIs'
                            }
                            className="px-2 py-1 rounded-lg bg-white/85 hover:bg-white border border-emerald-200 text-[10.5px] font-semibold text-emerald-800 inline-flex items-center gap-1 shrink-0"
                          >
                            {showSavedImei ? (
                              <>
                                <EyeOff className="w-3 h-3" />
                                <span>Hide</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3" />
                                <span>View</span>
                              </>
                            )}
                          </button>
                        </div>

                        {deviceVaultInfo?.emergencyImei && (
                          <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 border border-emerald-200/70 px-2.5 py-1.5">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold text-emerald-800">
                                IMEI 1 (SIM 1)
                              </p>
                              <p className="font-mono text-xs font-semibold tabular-nums text-emerald-950 truncate">
                                {showSavedImei
                                  ? deviceVaultInfo.emergencyImei
                                  : formatMaskedImei(
                                      deviceVaultInfo.emergencyImei
                                    )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const val = deviceVaultInfo.emergencyImei;
                                if (!val) return;
                                const markCopied = () => {
                                  setCopiedImeiSlot('imei1');
                                  window.setTimeout(
                                    () =>
                                      setCopiedImeiSlot((prev) =>
                                        prev === 'imei1' ? null : prev
                                      ),
                                    1800
                                  );
                                };
                                if (navigator.clipboard?.writeText) {
                                  void navigator.clipboard
                                    .writeText(val)
                                    .then(markCopied)
                                    .catch(() => undefined);
                                }
                              }}
                              aria-label="Copy saved IMEI 1"
                              title="Copy IMEI 1"
                              className="min-h-[32px] min-w-[32px] rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0"
                            >
                              {copiedImeiSlot === 'imei1' ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}

                        {deviceVaultInfo?.emergencyImei2 && (
                          <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 border border-emerald-200/70 px-2.5 py-1.5">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold text-emerald-800">
                                IMEI 2 (SIM 2)
                              </p>
                              <p className="font-mono text-xs font-semibold tabular-nums text-emerald-950 truncate">
                                {showSavedImei
                                  ? deviceVaultInfo.emergencyImei2
                                  : formatMaskedImei(
                                      deviceVaultInfo.emergencyImei2
                                    )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const val = deviceVaultInfo.emergencyImei2;
                                if (!val) return;
                                const markCopied = () => {
                                  setCopiedImeiSlot('imei2');
                                  window.setTimeout(
                                    () =>
                                      setCopiedImeiSlot((prev) =>
                                        prev === 'imei2' ? null : prev
                                      ),
                                    1800
                                  );
                                };
                                if (navigator.clipboard?.writeText) {
                                  void navigator.clipboard
                                    .writeText(val)
                                    .then(markCopied)
                                    .catch(() => undefined);
                                }
                              }}
                              aria-label="Copy saved IMEI 2"
                              title="Copy IMEI 2"
                              className="min-h-[32px] min-w-[32px] rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0"
                            >
                              {copiedImeiSlot === 'imei2' ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Optional Emergency IMEI 1 & IMEI 2 Form */}
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!currentUser?.id || savingImei) return;
                        setImeiError(null);
                        setImeiFeedback(null);
                        setSavingImei(true);
                        try {
                          const nextImei1 = imeiDraft.trim()
                            ? imeiDraft.trim()
                            : deviceVaultInfo?.emergencyImei || '';
                          const nextImei2 = imei2Draft.trim()
                            ? imei2Draft.trim()
                            : deviceVaultInfo?.emergencyImei2 || '';
                          const res = await saveCurrentDeviceEmergencyImei(
                            currentUser.id,
                            nextImei1,
                            nextImei2
                          );
                          if (!res.ok) {
                            if (res.savedImei !== null) {
                              setDeviceVaultInfo((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      emergencyImei: res.savedImei,
                                      emergencyImeiUpdatedAt: res.updatedAt,
                                    }
                                  : prev
                              );
                              setImeiDraft('');
                            }
                            setImeiError(
                              res.error || 'Could not save IMEI. Try again.'
                            );
                            return;
                          }
                          setDeviceVaultInfo((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  emergencyImei: res.savedImei,
                                  emergencyImei2: res.savedImei2,
                                  emergencyImeiUpdatedAt: res.updatedAt,
                                  needsSqlMigration: false,
                                  imei2ColumnMissing: false,
                                }
                              : prev
                          );
                          setImeiDraft('');
                          setImei2Draft('');
                          setShowSavedImei(false);
                          setDialerHelperVisible(false);
                          awaitingDialerReturnRef.current = false;
                          notifyDeviceImeiVaultUpdated({
                            userId: currentUser.id,
                            deviceId: deviceVaultInfo?.deviceRowId || null,
                            emergencyImei: res.savedImei,
                            emergencyImei2: res.savedImei2,
                            updatedAt: res.updatedAt,
                          });
                          setImeiFeedback(
                            res.savedImei || res.savedImei2
                              ? res.luhnHint ||
                                  (res.savedImei && res.savedImei2
                                    ? 'IMEI 1 & IMEI 2 saved safely in vault & synced live.'
                                    : 'Emergency IMEI saved safely in vault & synced live.')
                              : 'Emergency IMEI removed.'
                          );
                        } finally {
                          setSavingImei(false);
                        }
                      }}
                      className="space-y-2.5"
                    >
                      {/* Zero-Typing Quick Actions: *#06# Screenshot OCR + One-Tap Dialer */}
                      <div className="space-y-2">
                        <input
                          ref={imeiScreenshotInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          aria-label="Select *#06# screenshot to scan IMEI numbers"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              void handleScanImeiScreenshotFile(file);
                            }
                          }}
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={savingImei || scanningImeiScreenshot}
                            onClick={() =>
                              imeiScreenshotInputRef.current?.click()
                            }
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingHoverClass} text-xs font-semibold ${activeTheme.headerAccentTextClass} flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors cursor-pointer`}
                          >
                            {scanningImeiScreenshot ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span className="truncate">
                                  {imeiScanProgress
                                    ? `Scanning ${imeiScanProgress.pct}%`
                                    : 'Scanning...'}
                                </span>
                              </>
                            ) : (
                              <>
                                <span
                                  className="text-sm leading-none"
                                  aria-hidden="true"
                                >
                                  📷
                                </span>
                                <span className="truncate">
                                  Scan *#06# Screenshot
                                </span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={savingImei || scanningImeiScreenshot}
                            onClick={handleOpenStarHash06Dialer}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors cursor-pointer"
                          >
                            <span
                              className="text-sm leading-none shrink-0"
                              aria-hidden="true"
                            >
                              📞
                            </span>
                            <span className="leading-tight text-center">
                              Open Phone Keypad (Type *#06#)
                            </span>
                          </button>
                        </div>

                        {/* Live Client-Side OCR Progress Bar */}
                        {scanningImeiScreenshot && imeiScanProgress && (
                          <div
                            role="status"
                            className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-emerald-900">
                              <span className="truncate">
                                {imeiScanProgress.label}
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                {imeiScanProgress.pct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-emerald-200/70 overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 rounded-full transition-all duration-200"
                                style={{
                                  width: `${Math.max(8, Math.min(100, imeiScanProgress.pct))}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {/* *#06# Return Helper Banner */}
                        {dialerHelperVisible && (
                          <div
                            role="status"
                            className="rounded-xl border border-emerald-300/70 bg-emerald-50 px-3 py-2.5 space-y-2 text-[11px] text-emerald-950"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="leading-relaxed font-medium">
                                📞 Keypad khulte hi <strong>*#06#</strong> type
                                karein (Call mat dabayein — <strong>#</strong>{' '}
                                dabate hi IMEI dikhega), phir{' '}
                                <strong>Screenshot</strong> le kar{' '}
                                <strong>Select Screenshot</strong> dabayein.
                              </p>
                              <button
                                type="button"
                                onClick={() => setDialerHelperVisible(false)}
                                aria-label="Dismiss dialer helper"
                                className="p-0.5 rounded-md text-emerald-700 hover:bg-emerald-200/60 shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={scanningImeiScreenshot}
                                onClick={() =>
                                  void checkClipboardForImeis(true)
                                }
                                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Check Clipboard</span>
                              </button>
                              <button
                                type="button"
                                disabled={scanningImeiScreenshot}
                                onClick={() =>
                                  imeiScreenshotInputRef.current?.click()
                                }
                                className="min-h-[30px] px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Camera className="w-3 h-3" />
                                <span>Select Screenshot</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label
                              htmlFor="member-emergency-imei-input"
                              className={`block text-xs font-medium ${activeTheme.sidebarPrimaryTextClass}`}
                            >
                              IMEI 1 — SIM 1 (Type *#06# for dialer)
                            </label>
                          </div>
                          <input
                            id="member-emergency-imei-input"
                            type="text"
                            inputMode="tel"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={22}
                            disabled={savingImei || scanningImeiScreenshot}
                            value={imeiDraft}
                            onPaste={(e) => {
                              const pasted =
                                e.clipboardData?.getData('text') || '';
                              const compactPasted = pasted.replace(/\s+/g, '');
                              if (compactPasted.includes('*#06#')) {
                                e.preventDefault();
                                setImeiDraft('');
                                handleOpenStarHash06Dialer();
                                return;
                              }
                              const extracted = extractImeisFromText(pasted);
                              if (extracted.imei1 && extracted.imei2) {
                                e.preventDefault();
                                applyDetectedImeis(
                                  extracted.imei1,
                                  extracted.imei2,
                                  'paste'
                                );
                              } else if (
                                extracted.imei1 &&
                                pasted.trim().length > 18
                              ) {
                                e.preventDefault();
                                applyDetectedImeis(
                                  extracted.imei1,
                                  null,
                                  'paste'
                                );
                              }
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw.replace(/\s+/g, '').includes('*#06#')) {
                                setImeiDraft('');
                                handleOpenStarHash06Dialer();
                                return;
                              }
                              const filtered = raw.replace(
                                /[^\d\s\-/*#]/g,
                                ''
                              );
                              setImeiDraft(filtered);
                              setImeiError(null);
                              setImeiFeedback(null);
                            }}
                            placeholder={
                              deviceVaultInfo?.emergencyImei
                                ? 'Leave blank to keep saved IMEI 1'
                                : '356938035643809 ya *#06# type karein'
                            }
                            className={`w-full min-h-[42px] px-3.5 rounded-xl border font-mono text-sm tabular-nums focus:outline-none ${activeTheme.sidebarSearchClass}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="member-emergency-imei2-input"
                            className={`block text-xs font-medium ${activeTheme.sidebarPrimaryTextClass} mb-1`}
                          >
                            IMEI 2 — SIM 2 (Optional · Dual-SIM)
                          </label>
                          <input
                            id="member-emergency-imei2-input"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={22}
                            disabled={savingImei || scanningImeiScreenshot}
                            value={imei2Draft}
                            onPaste={(e) => {
                              const pasted =
                                e.clipboardData?.getData('text') || '';
                              const extracted = extractImeisFromText(pasted);
                              if (extracted.imei1 && extracted.imei2) {
                                e.preventDefault();
                                applyDetectedImeis(
                                  extracted.imei1,
                                  extracted.imei2,
                                  'paste'
                                );
                              } else if (
                                extracted.imei1 &&
                                pasted.trim().length > 18
                              ) {
                                e.preventDefault();
                                setImei2Draft(extracted.imei1);
                                setImeiError(null);
                                setImeiFeedback(
                                  'IMEI 2 paste se clean auto-fill ho gaya!'
                                );
                              }
                            }}
                            onChange={(e) => {
                              const filtered = e.target.value.replace(
                                /[^\d\s\-/]/g,
                                ''
                              );
                              setImei2Draft(filtered);
                              setImeiError(null);
                              setImeiFeedback(null);
                            }}
                            placeholder={
                              deviceVaultInfo?.emergencyImei2
                                ? 'Leave blank to keep saved IMEI 2'
                                : 'Second slot 15-digit IMEI (optional)'
                            }
                            className={`w-full min-h-[42px] px-3.5 rounded-xl border font-mono text-sm tabular-nums focus:outline-none ${activeTheme.sidebarSearchClass}`}
                          />
                        </div>

                        <p
                          className={`text-[11px] pt-0.5 leading-relaxed ${activeTheme.sidebarMutedTextClass} flex items-start gap-1.5`}
                        >
                          <Lock className="w-3 h-3 shrink-0 mt-0.5 opacity-80" />
                          <span>
                            Android 10+ security policy ke kaaran apps IMEI
                            automatically read nahi kar saktin. Phone mein{' '}
                            <strong className="font-mono">*#06#</strong> dial
                            karke apna IMEI 1 aur IMEI 2 emergency backup ke
                            liye yahan safe rakh sakte hain — sirf aapko aur
                            Super Admin ko dikhega.
                          </span>
                        </p>
                      </div>

                      {imeiError && (
                        <div
                          role="alert"
                          className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-start gap-2"
                        >
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{imeiError}</span>
                        </div>
                      )}

                      {imeiFeedback && (
                        <div
                          role="status"
                          className={`rounded-xl border px-3 py-2 text-xs font-medium flex items-center gap-2 ${activeTheme.accentPillClass}`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{imeiFeedback}</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="submit"
                          disabled={
                            savingImei ||
                            (!imeiDraft.trim() && !imei2Draft.trim())
                          }
                          className={`flex-1 min-h-[42px] px-4 py-2 rounded-xl ${activeTheme.accentSolidBtnClass} text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-55 transition-colors`}
                        >
                          {savingImei ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Saving...</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-4 h-4" />
                              <span>
                                {deviceVaultInfo?.emergencyImei ||
                                deviceVaultInfo?.emergencyImei2
                                  ? 'Update IMEI Vault'
                                  : 'Save to Vault'}
                              </span>
                            </>
                          )}
                        </button>

                        {(deviceVaultInfo?.emergencyImei ||
                          deviceVaultInfo?.emergencyImei2) && (
                          <button
                            type="button"
                            disabled={savingImei}
                            onClick={async () => {
                              if (!currentUser?.id || savingImei) return;
                              setImeiError(null);
                              setImeiFeedback(null);
                              setSavingImei(true);
                              try {
                                const res =
                                  await saveCurrentDeviceEmergencyImei(
                                    currentUser.id,
                                    '',
                                    ''
                                  );
                                if (!res.ok) {
                                  setImeiError(
                                    res.error || 'Could not remove IMEI.'
                                  );
                                  return;
                                }
                                setDeviceVaultInfo((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        emergencyImei: null,
                                        emergencyImei2: null,
                                        emergencyImeiUpdatedAt: null,
                                      }
                                    : prev
                                );
                                setImeiDraft('');
                                setImei2Draft('');
                                setShowSavedImei(false);
                                notifyDeviceImeiVaultUpdated({
                                  userId: currentUser.id,
                                  deviceId: deviceVaultInfo?.deviceRowId || null,
                                  emergencyImei: null,
                                  emergencyImei2: null,
                                  updatedAt: null,
                                });
                                setImeiFeedback('Saved IMEI vault cleared.');
                              } finally {
                                setSavingImei(false);
                              }
                            }}
                            aria-label="Remove saved IMEIs"
                            className="min-h-[42px] px-3 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                )}
              </div>

              {!isEditingProfile && onStartOwnVerification && (
                <button
                  type="button"
                  onClick={() => {
                    onStartOwnVerification();
                  }}
                  className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl ${activeTheme.accentSolidBtnClass} text-sm font-medium flex items-center justify-center gap-2 transition-colors`}
                >
                  <Video className="w-4 h-4" />
                  {currentUser.verification_status === 'verified'
                    ? 'Record Fresh 5s Live Verification'
                    : 'Record 5s Live Verification Video'}
                </button>
              )}

              {!isEditingProfile &&
                isHelperAdminActive &&
                onOpenHelperAdminPanel && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-teal-950 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                          Helper Admin Access Active
                        </p>
                        <p className="text-[11px] text-teal-800 leading-relaxed">
                          Review pending member signups &amp; 5s videos, and warn, cooldown, or ban normal family members.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenHelperAdminPanel();
                      }}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span>Open Helper Admin Panel</span>
                      {helperAdminPendingCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md bg-white/20">
                          {helperAdminPendingCount}
                        </span>
                      )}
                    </button>
                  </div>
                )}
            </section>
          )}

          {/* In-Profile Incoming Call & Background Readiness Card */}
          {currentUser && (
            <section
              aria-label="Incoming Call and Background Readiness"
              className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-3.5`}
            >
              <div className="flex items-start gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}
                >
                  <PhoneCall className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3
                    className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    Incoming Call &amp; Background Readiness
                  </h3>
                  <p
                    className={`text-[11px] sm:text-xs ${activeTheme.sidebarMutedTextClass} mt-0.5 leading-relaxed`}
                  >
                    Keep these permissions enabled so family voice &amp; video calls ring reliably even when the app is closed.
                  </p>
                </div>
              </div>

              {/* 3 Live Permission Rows */}
              <div className="space-y-2">
                {/* 1. Notifications (FCM Push) */}
                <div
                  className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} px-3 py-2.5 flex items-center justify-between gap-2.5`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BellRing
                      className={`w-4 h-4 shrink-0 ${
                        pushStatus === 'granted'
                          ? 'text-[#15803D]'
                          : pushStatus === 'denied'
                            ? 'text-red-600'
                            : activeTheme.headerAccentTextClass
                      }`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        Notifications (Incoming Ring Alerts)
                      </p>
                      <p
                        className={`text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}
                      >
                        {pushStatus === 'granted'
                          ? 'Lock-screen & background push ready'
                          : pushStatus === 'denied'
                            ? 'Blocked in browser Site Settings'
                            : 'Needed to wake phone when app is closed'}
                      </p>
                    </div>
                  </div>

                  {pushStatus === 'granted' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold shrink-0">
                      <Check className="w-3 h-3" />
                      Allowed
                    </span>
                  ) : pushStatus === 'denied' ? (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold shrink-0">
                      Blocked
                    </span>
                  ) : onEnablePushNotifications ? (
                    <button
                      type="button"
                      disabled={enablingPush}
                      onClick={() => void onEnablePushNotifications()}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold shrink-0 disabled:opacity-60 transition-colors"
                    >
                      {enablingPush ? 'Allowing...' : 'Tap to Allow'}
                    </button>
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold shrink-0">
                      Setup Needed
                    </span>
                  )}
                </div>

                {/* 2. Microphone */}
                <div
                  className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} px-3 py-2.5 flex items-center justify-between gap-2.5`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Mic
                      className={`w-4 h-4 shrink-0 ${
                        micPermission === 'granted'
                          ? 'text-[#15803D]'
                          : micPermission === 'denied'
                            ? 'text-red-600'
                            : activeTheme.headerAccentTextClass
                      }`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        Microphone
                      </p>
                      <p
                        className={`text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}
                      >
                        {micPermission === 'granted'
                          ? 'Voice & call audio ready'
                          : micPermission === 'denied'
                            ? 'Blocked in browser Site Settings'
                            : 'Required for voice & video calls'}
                      </p>
                    </div>
                  </div>

                  {micPermission === 'granted' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold shrink-0">
                      <Check className="w-3 h-3" />
                      Allowed
                    </span>
                  ) : micPermission === 'denied' ? (
                    <button
                      type="button"
                      disabled={requestingMediaPerm !== null}
                      onClick={() =>
                        void handleRequestMediaPermission('microphone')
                      }
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-semibold shrink-0 transition-colors"
                    >
                      Blocked · Retry
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={requestingMediaPerm !== null}
                      onClick={() =>
                        void handleRequestMediaPermission('microphone')
                      }
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold shrink-0 disabled:opacity-60 transition-colors"
                    >
                      {requestingMediaPerm === 'microphone'
                        ? 'Checking...'
                        : 'Tap to Allow'}
                    </button>
                  )}
                </div>

                {/* 3. Camera */}
                <div
                  className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} px-3 py-2.5 flex items-center justify-between gap-2.5`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Video
                      className={`w-4 h-4 shrink-0 ${
                        cameraPermission === 'granted'
                          ? 'text-[#15803D]'
                          : cameraPermission === 'denied'
                            ? 'text-red-600'
                            : activeTheme.headerAccentTextClass
                      }`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        Camera
                      </p>
                      <p
                        className={`text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}
                      >
                        {cameraPermission === 'granted'
                          ? 'HD family video ready'
                          : cameraPermission === 'denied'
                            ? 'Blocked in browser Site Settings'
                            : 'Required for video calls'}
                      </p>
                    </div>
                  </div>

                  {cameraPermission === 'granted' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold shrink-0">
                      <Check className="w-3 h-3" />
                      Allowed
                    </span>
                  ) : cameraPermission === 'denied' ? (
                    <button
                      type="button"
                      disabled={requestingMediaPerm !== null}
                      onClick={() => void handleRequestMediaPermission('camera')}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-semibold shrink-0 transition-colors"
                    >
                      Blocked · Retry
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={requestingMediaPerm !== null}
                      onClick={() => void handleRequestMediaPermission('camera')}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold shrink-0 disabled:opacity-60 transition-colors"
                    >
                      {requestingMediaPerm === 'camera'
                        ? 'Checking...'
                        : 'Tap to Allow'}
                    </button>
                  )}
                </div>
              </div>

              {/* One-Tap Test Incoming Call Ring & Banner */}
              <button
                type="button"
                onClick={() => void handleTestIncomingCallAlert()}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} ${activeTheme.floatingHoverClass} ${activeTheme.sidebarPrimaryTextClass} text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors`}
              >
                <PhoneCall
                  className={`w-4 h-4 shrink-0 ${
                    testingCallReadiness
                      ? 'text-[#15803D] animate-bounce'
                      : activeTheme.headerAccentTextClass
                  }`}
                />
                <span>
                  {testingCallReadiness
                    ? 'Stop Test Ringtone'
                    : 'Test Incoming Call Ring & Banner'}
                </span>
              </button>

              {callReadinessNote && (
                <p
                  role="status"
                  className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${activeTheme.accentPillClass}`}
                >
                  {callReadinessNote}
                </p>
              )}

              {/* Compact 2-Row Android Background Setup + Hindi Voice Helper */}
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2E523A]">
                    Android Setup (Optional)
                  </span>
                  <button
                    type="button"
                    onClick={handleSpeakHindiReadiness}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      speakingHindiGuide
                        ? 'border-[#15803D] bg-[#15803D] text-white'
                        : `${activeTheme.accentPillClass} hover:opacity-90`
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{speakingHindiGuide ? 'Stop' : '🔊 Sunein'}</span>
                  </button>
                </div>

                {/* Row 1: Background Battery */}
                <div className="rounded-xl border border-[#15803D]/15 bg-[#F8FAF9] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BatteryCharging className="w-4 h-4 text-[#15803D] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F2419]">
                          Background Battery
                        </p>
                        <p className="text-[11px] text-[#527A62] truncate">
                          Allow / Unrestricted
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenAndroidSetting('battery')}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${activeTheme.accentPillClass} hover:opacity-90`}
                    >
                      Open Setting
                    </button>
                  </div>
                  {expandedAndroidGuide === 'battery' && (
                    <div className="mt-2 pt-2 border-t border-[#15803D]/10 flex items-center justify-between gap-2 text-[11px] text-[#14532D]">
                      <span className="font-medium">
                        Battery → <strong className="text-[#0F2419]">[●] Unrestricted / Allow</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#15803D]/10 px-2 py-0.5 text-[10px] font-semibold text-[#15803D] shrink-0">
                        <span className="w-2 h-2 rounded-full bg-[#15803D]" />
                        Selected
                      </span>
                    </div>
                  )}
                </div>

                {/* Row 2: Pop on Screen */}
                <div className="rounded-xl border border-[#15803D]/15 bg-[#F8FAF9] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BellRing className="w-4 h-4 text-[#15803D] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F2419]">
                          Pop on Screen
                        </p>
                        <p className="text-[11px] text-[#527A62] truncate">
                          Lock-screen call banner
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenAndroidSetting('pop')}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${activeTheme.accentPillClass} hover:opacity-90`}
                    >
                      Open Setting
                    </button>
                  </div>
                  {expandedAndroidGuide === 'pop' && (
                    <div className="mt-2 pt-2 border-t border-[#15803D]/10 flex items-center justify-between gap-2 text-[11px] text-[#14532D]">
                      <span className="font-medium">
                        Notifications → <strong className="text-[#0F2419]">Pop on screen</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#15803D] px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                        ON
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* 24-Hour Auto-Delete Guarantee */}
          <section className="rounded-2xl border border-[#15803D]/20 bg-[#F2F6F3] p-4 flex items-start gap-3">
            <Clock className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#14532D] leading-relaxed">
              <p className="font-semibold">24-Hour Self-Destruct Privacy Policy</p>
              <p className="mt-1 text-[#2E523A]">
                All 5-second live verification videos are strictly camera-only
                (no gallery uploads) and expire automatically 24 hours after
                submission to protect family modesty and storage.
              </p>
            </div>
          </section>

          {/* Lock-Screen Push Notifications & Install Mobile App */}
          {currentUser && (
            <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
              <div className="flex items-start gap-3">
                {pushStatus === 'granted' ? (
                  <BellRing className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                ) : pushStatus === 'denied' ? (
                  <BellOff className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <Bell className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                )}
                <div className="text-xs sm:text-sm text-[#0F2419] space-y-1 flex-1 min-w-0">
                  <p className="font-semibold">
                    Lock-Screen Notifications &amp; Mobile App
                  </p>
                  <p className="text-xs text-[#4A6355] leading-relaxed">
                    {pushStatus === 'granted'
                      ? 'Lock-screen push notifications are active on this device. Incoming family messages and chat requests wake your screen even when closed.'
                      : pushStatus === 'denied'
                        ? 'Notifications are blocked in your browser settings. Allow notifications in site settings to receive lock-screen alerts.'
                        : pushStatus === 'unconfigured'
                          ? 'Install Family Deen Chat to your Home Screen for quick access. Push alerts activate automatically once Firebase Spark Web Push keys are added.'
                          : pushStatus === 'unsupported'
                            ? 'Add this app to your Home Screen (Safari Share -> Add to Home Screen on iOS 16.4+) to enable lock-screen notifications.'
                            : 'Enable lock-screen push notifications so new family messages and chat requests reach you even when the app is closed.'}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {onEnablePushNotifications &&
                  pushStatus !== 'unsupported' &&
                  pushStatus !== 'granted' && (
                    <button
                      type="button"
                      disabled={enablingPush}
                      onClick={() => void onEnablePushNotifications()}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
                    >
                      <BellRing className="w-4 h-4" />
                      {enablingPush
                        ? 'Enabling Notifications...'
                        : 'Enable Lock-Screen Notifications'}
                    </button>
                  )}

                {pushStatus === 'granted' && (
                  <div className="rounded-xl border border-[#15803D]/25 bg-white px-3.5 py-2.5 text-xs font-medium text-[#14532D] flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-[#15803D]" />
                      Lock-Screen Notifications Active
                    </span>
                    {onEnablePushNotifications && (
                      <button
                        type="button"
                        disabled={enablingPush}
                        onClick={() => void onEnablePushNotifications()}
                        className="text-[11px] font-semibold text-[#15803D] hover:underline"
                      >
                        Refresh Token
                      </button>
                    )}
                  </div>
                )}

                {onOpenPushDiagnostics &&
                  (isSuperAdmin || allowMemberPushDiagnostics) && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPushDiagnostics();
                      }}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#14532D] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Wrench className="w-4 h-4 text-[#15803D]" />
                      Push &amp; SW Diagnostics
                    </button>
                  )}
              </div>
            </section>
          )}

          {/* Profile Visibility & Chat Privacy Toggle */}
          {currentUser &&
            currentUser.verification_status === 'verified' &&
            onToggleDiscoverability && (() => {
              const isVisibleToNewUsers = currentUser.is_discoverable !== false;
              return (
                <section
                  aria-label="Profile Visibility and Chat Request Privacy"
                  className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isVisibleToNewUsers
                            ? 'bg-[#F2F6F3] text-[#15803D] border border-[#15803D]/25'
                            : 'bg-amber-50 text-amber-800 border border-amber-300'
                        }`}
                      >
                        {isVisibleToNewUsers ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <EyeOff className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          Visible to New Users (Allow Chat Requests)
                        </h3>
                        <p className="text-[11px] sm:text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                          {isVisibleToNewUsers
                            ? 'Public to Verified Family · New members can find you in Connect & send new chat requests.'
                            : 'Private Mode Active · Hidden from Connect directory & new chat requests blocked. Your existing approved 1-to-1 chats stay 100% active.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isVisibleToNewUsers}
                      aria-label="Visible to New Users (Allow Chat Requests)"
                      disabled={updatingDiscoverability}
                      onClick={() =>
                        void onToggleDiscoverability(!isVisibleToNewUsers)
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus:outline-none disabled:opacity-55 ${
                        isVisibleToNewUsers
                          ? 'bg-[#15803D] border-[#15803D]'
                          : 'bg-slate-400 border-slate-500'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                          isVisibleToNewUsers
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {!isVisibleToNewUsers && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-950 flex items-start gap-2">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Existing contacts in <strong>My Chats</strong> can still
                        message, voice/video call, and share Safe Check-Ins with
                        you normally.
                      </span>
                    </div>
                  )}

                  {isSuperAdmin && discoverabilityColumnMissing && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      Saved on this device. Ask Super Admin to run the updated
                      Supabase Schema or RLS Fix SQL once so all family devices
                      sync this privacy toggle.
                    </p>
                  )}
                </section>
              );
            })()}

          {/* Share This App, Install App & Update This App Utility Actions */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                  Share, Install &amp; App Updates
                </p>
                <p className="text-[11px] text-[#4A6355]">
                  Invite verified family members or refresh to the latest build
                </p>
              </div>
              <Smartphone className="w-4 h-4 text-[#15803D] shrink-0" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleShareApp()}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#F2F6F3] border border-[#E2EBE4] text-[#0F2419] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
              >
                {shareCopiedFeedback ? (
                  <>
                    <Check className="w-4 h-4 text-[#15803D] shrink-0" />
                    <span className="text-[#15803D]">App link copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    <span>Share This App</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowUpdateAppModal(true)}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#F2F6F3] border border-[#E2EBE4] text-[#0F2419] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
              >
                <RefreshCw className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>Update This App</span>
              </button>
            </div>

            {isAppInstalled ? (
              <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span className="text-xs font-medium text-[#14532D] truncate">
                    Family Deen Chat is running from your Home Screen
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-[#15803D] text-white text-[11px] font-semibold shrink-0">
                  App Installed
                </span>
              </div>
            ) : canInstallApp && onInstallApp ? (
              <button
                type="button"
                disabled={installingApp}
                onClick={() => void handleInstallAppClick()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{installingApp ? 'Opening Install...' : 'Install App'}</span>
              </button>
            ) : (
              <div className="rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0F2419] flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                    <span>Install App</span>
                  </p>
                  <p className="text-[11px] text-[#4A6355] mt-0.5 leading-snug">
                    Tap Chrome menu (⋮) → Install app / Add to Home screen
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Offline Media & Encrypted Backup (100% Client-Side, Locked to Registered Email) */}
          {currentUser && (
            <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <HardDrive className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                      Offline Media &amp; Encrypted Backup
                    </h3>
                    <p className="text-[11px] text-[#4A6355] leading-snug mt-0.5">
                      Save watermarked photos, chat videos (≤ 25 MB, kept offline
                      after 24h cloud auto-delete), voice notes &amp; PDFs (≤ 5 MB)
                      locally or export an encrypted backup directly to your device.
                    </p>
                  </div>
                </div>
              </div>

              {/* Strict Read-Only Locked Account Email Badge */}
              <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3 py-2.5 space-y-1">
                <p className="text-[11px] font-semibold text-[#14532D] flex items-center gap-1.5 break-all">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-[#15803D]" />
                  <span>
                    Locked to your registered account email:{' '}
                    <span className="font-mono">
                      {currentUser.email || 'Signed-in account'}
                    </span>
                  </span>
                </p>
                <p className="text-[11px] text-[#2E523A] leading-snug">
                  No other email can export or restore this backup. Save your{' '}
                  <code className="font-mono">.fdcbackup</code> file only to
                  Google Drive or storage belonging to this exact email ID.
                </p>
              </div>

              {/* Auto-Download Media Toggle & Local Cache Size */}
              {onToggleAutoCacheMedia && (
                <div className="rounded-xl border border-[#E2EBE4] bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F2419]">
                        Auto-Download Media (Wi-Fi / Mobile Data)
                      </p>
                      <p className="text-[11px] text-[#4A6355] leading-snug">
                        Resumable local caching for incoming photos, videos (≤ 25 MB),
                        voice notes &amp; PDFs so videos stay watchable even after 24h
                        cloud auto-delete.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoCacheMediaEnabled}
                      aria-label="Toggle auto-cache chat media offline"
                      onClick={() =>
                        onToggleAutoCacheMedia(!autoCacheMediaEnabled)
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        autoCacheMediaEnabled ? 'bg-[#15803D]' : 'bg-[#C8D8CC]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          autoCacheMediaEnabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {autoCacheMediaEnabled && onChangeAutoDownloadNetworkMode && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_and_mobile')
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_and_mobile'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-[#F2F6F3] text-[#4A6355] border-[#E2EBE4]'
                        }`}
                      >
                        Wi-Fi + Mobile Data
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_only')
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_only'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-[#F2F6F3] text-[#4A6355] border-[#E2EBE4]'
                        }`}
                      >
                        Wi-Fi Only
                      </button>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#E2EBE4]/80 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono tabular-nums text-[#4A6355]">
                      Cache: {cacheStats.count} item
                      {cacheStats.count === 1 ? '' : 's'}
                      {cacheStats.videoCount > 0
                        ? ` (${cacheStats.videoCount} vid)`
                        : ''}{' '}
                      · {formatBytesCompact(cacheStats.totalBytes)} /{' '}
                      {formatBytesCompact(MAX_MEDIA_CACHE_BYTES)}
                      {cacheStats.restoredMessageCount > 0
                        ? ` · ${cacheStats.restoredMessageCount} local msg`
                        : ''}
                    </span>
                    <button
                      type="button"
                      disabled={clearingMediaCache || cacheStats.count === 0}
                      onClick={async () => {
                        setClearingMediaCache(true);
                        try {
                          await clearMediaCacheOnly(currentUser.id);
                          const nextStats = await getMediaCacheStats(
                            currentUser.id
                          );
                          setCacheStats(nextStats);
                          onNotifyToast?.('Offline media cache cleared.');
                        } finally {
                          setClearingMediaCache(false);
                        }
                      }}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-[#4A6355] font-semibold disabled:opacity-45 transition-colors shrink-0"
                    >
                      {clearingMediaCache ? 'Clearing...' : 'Clear Cache'}
                    </button>
                  </div>
                </div>
              )}

              {/* Export / Restore Tabs */}
              {(onExportEncryptedBackup || onRestoreEncryptedBackup) && (
                <div className="rounded-xl border border-[#E2EBE4] bg-white p-3 space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F2F6F3]">
                    <button
                      type="button"
                      onClick={() => {
                        setBackupTab('export');
                        setBackupError(null);
                      }}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        backupTab === 'export'
                          ? 'bg-white text-[#14532D] shadow-2xs'
                          : 'text-[#4A6355] hover:text-[#0F2419]'
                      }`}
                    >
                      Export Backup
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBackupTab('restore');
                        setBackupError(null);
                      }}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                        backupTab === 'restore'
                          ? 'bg-white text-[#14532D] shadow-2xs'
                          : 'text-[#4A6355] hover:text-[#0F2419]'
                      }`}
                    >
                      Restore Backup
                    </button>
                  </div>

                  {backupTab === 'export' ? (
                    <div className="space-y-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={exportIncludeMedia}
                          disabled={exportingBackup}
                          onChange={(e) =>
                            setExportIncludeMedia(e.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 rounded border-[#C8D8CC] text-[#15803D] focus:ring-[#15803D]"
                        />
                        <span className="text-xs text-[#0F2419] leading-snug">
                          Include watermarked photos, voice notes &amp; PDFs
                          (≤ 5 MB each)
                        </span>
                      </label>

                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showExportPassphrase ? 'text' : 'password'}
                          value={exportPassphrase}
                          disabled={exportingBackup}
                          onChange={(e) => {
                            setExportPassphrase(e.target.value);
                            setBackupError(null);
                          }}
                          placeholder="Backup passphrase (min 6 chars)"
                          autoComplete="new-password"
                          className="w-full min-h-[42px] pl-9 pr-10 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowExportPassphrase((prev) => !prev)
                          }
                          aria-label={
                            showExportPassphrase
                              ? 'Hide passphrase'
                              : 'Show passphrase'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#4A6355]"
                        >
                          {showExportPassphrase ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      <input
                        type={showExportPassphrase ? 'text' : 'password'}
                        value={exportPassphraseConfirm}
                        disabled={exportingBackup}
                        onChange={(e) => {
                          setExportPassphraseConfirm(e.target.value);
                          setBackupError(null);
                        }}
                        placeholder="Confirm passphrase"
                        autoComplete="new-password"
                        className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                      />

                      <button
                        type="button"
                        disabled={
                          exportingBackup ||
                          !onExportEncryptedBackup ||
                          exportPassphrase.trim().length < 6
                        }
                        onClick={async () => {
                          if (!onExportEncryptedBackup) return;
                          if (
                            exportPassphrase.trim() !==
                            exportPassphraseConfirm.trim()
                          ) {
                            setBackupError('Backup passphrases do not match.');
                            return;
                          }
                          setExportingBackup(true);
                          setBackupError(null);
                          setLastExportResult(null);
                          try {
                            const res = await onExportEncryptedBackup({
                              passphrase: exportPassphrase.trim(),
                              includeMedia: exportIncludeMedia,
                              onProgress: (label) =>
                                setBackupProgressLabel(label),
                            });
                            setLastExportResult(res);
                            setExportPassphrase('');
                            setExportPassphraseConfirm('');
                            onNotifyToast?.(
                              `Encrypted backup exported (${res.stats.messageCount} messages, ${res.stats.mediaCount} media files).`
                            );
                          } catch (err) {
                            setBackupError(
                              err instanceof Error
                                ? err.message
                                : 'Could not export encrypted backup.'
                            );
                          } finally {
                            setExportingBackup(false);
                            setBackupProgressLabel(null);
                          }
                        }}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                      >
                        {exportingBackup ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {backupProgressLabel || 'Encrypting backup...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            <span>Export Encrypted Backup (.fdcbackup)</span>
                          </>
                        )}
                      </button>

                      {lastExportResult && (
                        <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] p-2.5 space-y-2 text-[11px] text-[#14532D]">
                          <p className="font-semibold">
                            Ready: {lastExportResult.fileName} (
                            {lastExportResult.stats.messageCount} msgs,{' '}
                            {lastExportResult.stats.mediaCount} media)
                          </p>
                          {lastExportResult.canShareFile && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.share({
                                    files: [lastExportResult.file],
                                    title: 'Family Deen Chat Encrypted Backup',
                                  });
                                } catch {
                                  // user cancelled share sheet
                                }
                              }}
                              className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-[#15803D]/30 text-[#14532D] font-semibold flex items-center justify-center gap-1.5 hover:bg-[#FAFBF9]"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Save / Share to Google Drive</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        ref={backupFileInputRef}
                        type="file"
                        accept=".fdcbackup,.json,application/json"
                        onChange={(e) => {
                          const picked = e.target.files?.[0] || null;
                          setRestoreFile(picked);
                          setBackupError(null);
                          setRestoreSuccessText(null);
                        }}
                        className="hidden"
                      />

                      <button
                        type="button"
                        disabled={restoringBackup}
                        onClick={() => backupFileInputRef.current?.click()}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-[#C8D8CC] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs font-medium text-[#0F2419] flex items-center justify-center gap-2 transition-colors"
                      >
                        <FileUp className="w-4 h-4 text-[#15803D] shrink-0" />
                        <span className="truncate">
                          {restoreFile
                            ? restoreFile.name
                            : 'Select .fdcbackup file from device / Drive'}
                        </span>
                      </button>

                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showRestorePassphrase ? 'text' : 'password'}
                          value={restorePassphrase}
                          disabled={restoringBackup}
                          onChange={(e) => {
                            setRestorePassphrase(e.target.value);
                            setBackupError(null);
                          }}
                          placeholder="Enter backup passphrase"
                          autoComplete="current-password"
                          className="w-full min-h-[42px] pl-9 pr-10 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowRestorePassphrase((prev) => !prev)
                          }
                          aria-label={
                            showRestorePassphrase
                              ? 'Hide passphrase'
                              : 'Show passphrase'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#4A6355]"
                        >
                          {showRestorePassphrase ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={
                          restoringBackup ||
                          !onRestoreEncryptedBackup ||
                          !restoreFile ||
                          !restorePassphrase.trim()
                        }
                        onClick={async () => {
                          if (!onRestoreEncryptedBackup || !restoreFile) return;
                          setRestoringBackup(true);
                          setBackupError(null);
                          setRestoreSuccessText(null);
                          try {
                            const res = await onRestoreEncryptedBackup({
                              file: restoreFile,
                              passphrase: restorePassphrase.trim(),
                              onProgress: (label) =>
                                setBackupProgressLabel(label),
                            });
                            setRestoreSuccessText(
                              `Restored ${res.restoredMessageCount} messages & ${res.restoredMediaCount} cached media files locally (zero Supabase upload).`
                            );
                            setRestorePassphrase('');
                            setRestoreFile(null);
                            if (backupFileInputRef.current) {
                              backupFileInputRef.current.value = '';
                            }
                            const nextStats = await getMediaCacheStats(
                              currentUser.id
                            );
                            setCacheStats(nextStats);
                          } catch (err) {
                            setBackupError(
                              err instanceof Error
                                ? err.message
                                : 'Could not restore encrypted backup.'
                            );
                          } finally {
                            setRestoringBackup(false);
                            setBackupProgressLabel(null);
                          }
                        }}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                      >
                        {restoringBackup ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {backupProgressLabel || 'Restoring locally...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <FileUp className="w-4 h-4" />
                            <span>Restore Backup Locally</span>
                          </>
                        )}
                      </button>

                      {restoreSuccessText && (
                        <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3 py-2 text-[11px] font-medium text-[#14532D] flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                          <span>{restoreSuccessText}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {backupError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{backupError}</span>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Blocked & Declined Contacts (1-to-1 Peer Connections) */}
          {currentUser &&
            currentUser.verification_status === 'verified' &&
            onReconnectOrUnblock && (
              <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Ban className="w-4 h-4 text-red-600 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#0F2419]">
                        Blocked &amp; Declined Contacts (
                        {declinedOrBlockedRequests.length})
                      </h3>
                      <p className="text-xs text-[#4A6355]">
                        Restore any family member you declined or removed &amp;
                        blocked back to My Chats.
                      </p>
                    </div>
                  </div>
                </div>

                {declinedOrBlockedRequests.length === 0 ? (
                  <p className="text-xs text-[#4A6355] rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5">
                    No blocked or declined family contacts right now.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {declinedOrBlockedRequests.map((req) => {
                      const peerId =
                        req.sender_id === currentUser.id
                          ? req.receiver_id
                          : req.sender_id;
                      const peer =
                        (req.sender_id === currentUser.id
                          ? req.receiver
                          : req.sender) ||
                        pendingProfiles.find((p) => p.id === peerId);
                      const peerName = peer?.full_name || 'Family Member';
                      const isBlocked = req.status === 'blocked';
                      const isBusy = busyId === `unblock-${req.id}`;

                      return (
                        <div
                          key={req.id}
                          className="rounded-xl border border-red-200/80 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar
                              src={peer?.avatar_url}
                              name={peerName}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                                {peerName}
                              </p>
                              <p className="text-[11px] text-[#4A6355] truncate">
                                {formatMemberRelationAndTitle(peer)} ·{' '}
                                <span className="text-red-700 font-semibold">
                                  {isBlocked ? 'Blocked Contact' : 'Declined'}
                                </span>
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(`unblock-${req.id}`);
                              try {
                                await onReconnectOrUnblock(req);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-55 transition-colors whitespace-nowrap"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isBusy
                                ? 'Restoring...'
                                : 'Unblock / Restore Chat'}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

          {/* Super Admin Member Approval Queue (Strictly Super Admin Only) */}
          {isSuperAdmin && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F2419]">
                  Super Admin Approval Queue ({reviewQueue.length})
                </h3>
                <span className="text-[11px] font-medium text-[#15803D]">
                  Super Admin Protected
                </span>
              </div>
              {reviewQueue.length === 0 ? (
                <p className="text-xs text-[#4A6355] py-3 px-4 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9]">
                  No pending member accounts awaiting Super Admin approval.
                </p>
              ) : (
                <div className="space-y-3">
                  {reviewQueue.map((member) => {
                    const ttlText = formatRemaining24h(
                      member.verification_expires_at
                    );
                    const isExpired =
                      member.verification_expires_at &&
                      new Date(member.verification_expires_at).getTime() <=
                        Date.now();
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
                              {formatMemberRelationAndTitle(member, 'Family')} ·{' '}
                              {member.phone || member.email || 'Member'} ·{' '}
                              {member.verification_status === 'video_submitted'
                                ? '5s Video Ready'
                                : 'Pending'}
                            </p>
                          </div>
                        </div>

                        {member.verification_video_url && !isExpired && (
                          <div className="space-y-1.5">
                            <VerificationVideoPlayer
                              src={member.verification_video_url}
                              className="w-full max-h-52 rounded-xl bg-black object-cover"
                            />
                            {ttlText && (
                              <p className="text-[11px] font-mono text-[#4A6355] tabular-nums flex items-center gap-1">
                                <Clock className="w-3 h-3 text-[#15803D]" />
                                {ttlText}
                              </p>
                            )}
                          </div>
                        )}

                        {onReviewProfile && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={busyId === member.id}
                              onClick={async () => {
                                setBusyId(member.id);
                                await onReviewProfile(member.id, true);
                                setBusyId(null);
                              }}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <Check className="w-4 h-4" />
                              Approve Member
                            </button>
                            <button
                              type="button"
                              disabled={busyId === member.id}
                              onClick={async () => {
                                setBusyId(member.id);
                                await onReviewProfile(member.id, false);
                                setBusyId(null);
                              }}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <X className="w-4 h-4" />
                              Decline
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {superAdminProfiles.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-medium text-[#4A6355]">
                    Protected Super Admin Account
                  </p>
                  {superAdminProfiles.map((admin) => (
                    <div
                      key={admin.id}
                      className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={admin.avatar_url}
                          name={admin.full_name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#0F2419] truncate">
                            {admin.full_name}
                          </p>
                          <p className="text-[11px] text-[#14532D] truncate">
                            {formatMemberRelationAndTitle(admin)}
                            {admin.phone ? ` · ${admin.phone}` : ''} · Super Admin Protected
                          </p>
                        </div>
                      </div>
                      <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Supabase Backend Integration Status & SQL Setup (Strictly Verified Super Admin Only) */}
          {isSuperAdmin && (
            <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Database className="w-4 h-4 text-[#15803D] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Supabase Database Connection
                    </p>
                    <p className="text-[11px] font-mono text-[#4A6355] truncate">
                      {SUPABASE_URL}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSql((v) => !v)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E2EBE4] bg-white text-xs font-medium text-[#14532D] hover:bg-[#F2F6F3] shrink-0"
                >
                  {showSql ? 'Hide SQL' : 'View Setup SQL'}
                </button>
              </div>

              {rlsError && (
                <div className="text-xs text-red-900 bg-red-50 border border-red-200 rounded-xl p-3 space-y-2.5">
                  <p className="font-semibold">
                    Profiles Row-Level Security (RLS) Fix Needed
                  </p>
                  <p>
                    Supabase blocked creating or updating your profile row (
                    <code className="font-mono">{rlsError}</code>). Copy the
                    quick RLS Fix SQL below, run it once in your Supabase SQL
                    Editor, and tap Re-check &amp; Unlock.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopySql('rls')}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0F2419] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#14532D]"
                    >
                      {copiedSql === 'rls' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied RLS Fix SQL
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy RLS Fix SQL
                        </>
                      )}
                    </button>
                    {onRetryConnection && (
                      <button
                        type="button"
                        onClick={onRetryConnection}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#15803D] text-white text-xs font-semibold hover:bg-[#14532D]"
                      >
                        Re-check &amp; Unlock
                      </button>
                    )}
                  </div>
                </div>
              )}

              {schemaMissing && (
                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
                  <p className="font-semibold">
                    Database Tables Needed in Supabase
                  </p>
                  <p>
                    Your Supabase project is connected, but the tables
                    (<code className="font-mono">profiles</code>,{' '}
                    <code className="font-mono">chat_requests</code>,{' '}
                    <code className="font-mono">messages</code>,{' '}
                    <code className="font-mono">verification_videos</code>) have
                    not been created yet. Copy and run the SQL below in your
                    Supabase SQL Editor, then tap Re-check Connection.
                  </p>
                  {onRetryConnection && (
                    <button
                      type="button"
                      onClick={onRetryConnection}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#15803D] text-white text-xs font-semibold hover:bg-[#14532D]"
                    >
                      Re-check Supabase Connection
                    </button>
                  )}
                </div>
              )}

              {showSql && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#4A6355]">
                      {rlsError
                        ? 'Supabase RLS Fix SQL (or Full Schema below)'
                        : 'Supabase SQL Editor Script'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopySql('full')}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-[#15803D] text-white text-xs font-medium flex items-center gap-1.5 hover:bg-[#14532D]"
                    >
                      {copiedSql === 'full' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied Full SQL
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Full SQL
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono bg-[#0F2419] text-[#E2EBE4] p-3 rounded-xl overflow-x-auto max-h-48">
                    {rlsError ? SUPABASE_RLS_FIX_SQL : SUPABASE_SCHEMA_SQL}
                  </pre>
                </div>
              )}
            </section>
          )}

          {/* Subtle, low-emphasis Account Removal option tucked at the very bottom inside Safety Shield & Privacy Policy (Non-Super Admin Only) */}
          {canSelfDeleteAccount && (
            <section className="pt-3 mt-1 border-t border-[#E2EBE4]/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#4A6355]">
                  Account Data &amp; Removal
                </p>
                <p className="text-[11px] text-[#4A6355]/80">
                  Leave Family Deen Chat permanently
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeleteAccountError(null);
                  setDeleteConsentChecked(false);
                  setDeleteKeywordInput('');
                  setShowDeleteAccountConfirm(true);
                }}
                className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium text-[#4A6355] hover:text-red-700 hover:bg-red-50/70 underline underline-offset-4 decoration-[#4A6355]/40 hover:decoration-red-400 shrink-0 transition-colors"
              >
                Delete My Account
              </button>
            </section>
          )}
        </div>

        {/* Footer — Only Sign Out stays in the drawer footer */}
        {currentUser && onSignOut && (
          <div
            className={`px-5 py-3.5 border-t ${activeTheme.sidebarSectionBorderClass} ${activeTheme.floatingSurfaceClass} shrink-0`}
          >
            <button
              type="button"
              onClick={onSignOut}
              className={`w-full min-h-[44px] px-4 py-2 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                activeTheme.isDark
                  ? `${activeTheme.floatingBorderClass} ${activeTheme.dropdownHeaderBgClass} hover:bg-red-500/15 hover:border-red-500/40 hover:text-red-300 ${activeTheme.sidebarMutedTextClass}`
                  : 'border-[#E2EBE4] bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-[#4A6355]'
              }`}
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        )}
      </div>

      {/* 3-Step Child-Safe & Accidental-Tap-Proof Account Deletion Modal */}
      {showDeleteAccountConfirm && canSelfDeleteAccount && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-own-account-title"
          className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#F2F6F3] border border-[#E2EBE4] text-[#4A6355] flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="delete-own-account-title"
                    className="font-serif text-base sm:text-lg font-semibold text-[#0F2419]"
                  >
                    Delete Your Account?
                  </h3>
                  <p className="text-[11px] text-[#4A6355] mt-0.5">
                    3-step confirmation required to prevent accidental deletion
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => {
                  setShowDeleteAccountConfirm(false);
                  setDeleteConsentChecked(false);
                  setDeleteKeywordInput('');
                  setDeleteAccountError(null);
                }}
                aria-label="Cancel account deletion"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Step 1 — Clear Explanation */}
            <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
                Step 1 · What Happens
              </p>
              <p className="text-xs sm:text-sm text-[#0F2419] leading-relaxed">
                Deleting your account permanently removes your profile, family
                chats, voice notes, and connection with all family members. If
                you ever wish to return, you will need to sign up again and
                wait for Super Admin approval.
              </p>
            </div>

            {/* Step 2 — Explicit Consent Checkbox */}
            <div className="rounded-2xl border border-[#E2EBE4] bg-white p-3.5 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6355]">
                Step 2 · Explicit Consent
              </p>
              <label className="flex items-start gap-3 cursor-pointer select-none min-h-[44px] py-1">
                <input
                  type="checkbox"
                  checked={deleteConsentChecked}
                  disabled={deletingAccount}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDeleteConsentChecked(checked);
                    if (!checked) {
                      setDeleteKeywordInput('');
                    }
                    setDeleteAccountError(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-[#C8D8CC] text-[#15803D] focus:ring-[#15803D] shrink-0"
                />
                <span className="text-xs sm:text-sm font-medium text-[#0F2419] leading-snug">
                  I understand and agree to permanently delete my account.
                </span>
              </label>
            </div>

            {/* Step 3 — Exact Lowercase Keyword Verification ('delete') — Revealed only after consent */}
            {deleteConsentChecked && (
              <div className="rounded-2xl border border-red-200/80 bg-red-50/40 p-3.5 space-y-2">
                <label
                  htmlFor="delete-account-keyword-input"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-red-800"
                >
                  Step 3 · Type <span className="font-mono lowercase">delete</span> to Confirm
                </label>
                <p className="text-xs text-[#4A6355]">
                  Type the exact lowercase word{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white border border-red-200 font-mono text-red-700 font-semibold">
                    delete
                  </code>{' '}
                  (no spaces) below to unlock deletion:
                </p>
                <input
                  id="delete-account-keyword-input"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={deletingAccount}
                  value={deleteKeywordInput}
                  onChange={(e) => {
                    setDeleteKeywordInput(e.target.value);
                    setDeleteAccountError(null);
                  }}
                  placeholder="Type delete"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-red-200 bg-white text-sm font-mono text-[#0F2419] focus:outline-none focus:border-red-500"
                />
                {deleteKeywordInput.length > 0 &&
                  deleteKeywordInput !== 'delete' && (
                    <p className="text-[11px] text-red-700">
                      Must match exact lowercase &ldquo;delete&rdquo; with no spaces.
                    </p>
                  )}
              </div>
            )}

            {deleteAccountError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{deleteAccountError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => {
                  setShowDeleteAccountConfirm(false);
                  setDeleteConsentChecked(false);
                  setDeleteKeywordInput('');
                  setDeleteAccountError(null);
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#E2EBE4] text-xs sm:text-sm font-semibold text-[#14532D] disabled:opacity-50 transition-colors"
              >
                Cancel / Keep My Account
              </button>
              <button
                type="button"
                disabled={
                  !deleteConsentChecked ||
                  deleteKeywordInput !== 'delete' ||
                  deletingAccount
                }
                onClick={async () => {
                  if (
                    !onDeleteOwnAccount ||
                    !deleteConsentChecked ||
                    deleteKeywordInput !== 'delete'
                  ) {
                    return;
                  }
                  setDeletingAccount(true);
                  setDeleteAccountError(null);
                  try {
                    await onDeleteOwnAccount(deleteKeywordInput);
                  } catch (err) {
                    setDeleteAccountError(
                      err instanceof Error
                        ? err.message
                        : 'Could not delete account right now. Please try again.'
                    );
                    setDeletingAccount(false);
                  }
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {deletingAccount ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  'Delete My Account Permanently'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 15-Second App Update & Cache Clear Modal */}
      {showUpdateAppModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-app-modal-title"
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#F2F6F3] border border-[#15803D]/25 text-[#15803D] flex items-center justify-center shrink-0">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                </div>
                <div>
                  <h3
                    id="update-app-modal-title"
                    className="font-serif text-base sm:text-lg font-semibold text-[#0F2419]"
                  >
                    Update This App
                  </h3>
                  <p className="text-[11px] text-[#4A6355]">
                    Preserves your signed-in session
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#DCFCE7] border border-[#15803D]/25 font-mono text-sm font-bold tabular-nums text-[#14532D] shrink-0">
                {updateSecondsLeft}s
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#0F2419] leading-relaxed">
              Clearing old cache &amp; fetching latest Family Deen Chat
              update...
            </p>

            {/* Animated Progress Bar */}
            <div className="space-y-1.5">
              <div className="h-2.5 w-full rounded-full bg-[#E2EBE4] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#15803D] transition-all duration-700 ease-out"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        6,
                        Math.round(
                          ((APP_UPDATE_COUNTDOWN_SECONDS - updateSecondsLeft) /
                            APP_UPDATE_COUNTDOWN_SECONDS) *
                            100
                        )
                      )
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#4A6355]">
                <span>
                  {cacheClearedCount === null
                    ? 'Clearing cached assets...'
                    : cacheClearedCount > 0
                      ? `Cleared ${cacheClearedCount} cached store${cacheClearedCount === 1 ? '' : 's'}`
                      : 'Cache verified clean'}
                </span>
                <span>
                  Reloading in {updateSecondsLeft}s
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={updateSecondsLeft <= 1}
                onClick={() => setShowUpdateAppModal(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355] disabled:opacity-45 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[40px] px-4 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors"
              >
                Reload Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
