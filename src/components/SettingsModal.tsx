import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  Flower2,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Palette,
  PhoneCall,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AUTO_REPLY_PRESETS,
  AutoReplyConfig,
  DEFAULT_AUTO_REPLY_CONFIG,
  formatAutoReplyMessage,
} from '../lib/autoReply';
import { useBackHandler } from '../lib/backNavigation';
import { AutoDownloadNetworkMode } from '../lib/localMediaCache';
import {
  CALL_RINGBACK_OPTIONS,
  CALL_RING_VOLUME_OPTIONS,
  CALL_RINGTONE_PRESETS,
  CALL_VIBRATION_OPTIONS,
  CallRingbackStyle,
  CallRingtoneCategory,
  CallRingtoneId,
  CallRingVolumeLevel,
  CallVibrationPattern,
  getSavedCallRingbackStyle,
  getSavedCallRingtoneId,
  getSavedCallRingVolume,
  getSavedCallVibrationPattern,
  previewCallRingbackTone,
  previewCallRingtone,
  setSavedCallRingbackStyle,
  setSavedCallRingtoneId,
  setSavedCallRingVolume,
  setSavedCallVibrationPattern,
  stopCallRingtonePreview,
} from '../lib/callRingtoneService';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import {
  QueuedSosAlertJob,
  startSosSirenRingtone,
} from '../lib/sosEmergency';
import {
  FamilyProfile,
  isProtectedSuperAdmin,
  SosAlertRecord,
} from '../lib/supabase';
import { Avatar } from './Avatar';
import { SosAlertsFeed } from './SosEmergencyModal';

export type SettingsTab = 'general' | 'sos_alerts';

export interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: SettingsTab;
  focusSection?: 'ringtone' | null;
  onClose: () => void;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  trustedContactIds: string[];
  onSaveTrustedContacts: (contactIds: string[]) => Promise<{
    ok: boolean;
    savedLocallyOnly?: boolean;
    error?: string;
  }>;
  sosAlerts: SosAlertRecord[];
  sosTableMissing?: boolean;
  queuedSosJobs: QueuedSosAlertJob[];
  onAcknowledgeSosAlert?: (alertId: string, note?: string) => Promise<void>;
  onResolveSosAlert: (alertId: string) => Promise<boolean | void>;
  onRetryQueuedSosNow: () => Promise<void>;
  onOpenThemePicker?: () => void;
  onOpenSafetyShield?: () => void;
  onOpenQuran?: () => void;
  onOpenHadith?: () => void;
  onOpenQasas?: () => void;
  onOpenAppGuide?: () => void;
  onOpenKidsCanvas?: () => void;
  onOpenKidsDressUp?: () => void;
  autoReplyConfig?: AutoReplyConfig;
  onSaveAutoReplyConfig?: (nextConfig: AutoReplyConfig) => Promise<void> | void;
  autoCacheMediaEnabled?: boolean;
  onToggleAutoCacheMedia?: (enabled: boolean) => void;
  autoDownloadNetworkMode?: AutoDownloadNetworkMode;
  onChangeAutoDownloadNetworkMode?: (mode: AutoDownloadNetworkMode) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'general',
  focusSection = null,
  onClose,
  currentUser,
  profiles,
  trustedContactIds,
  onSaveTrustedContacts,
  sosAlerts,
  sosTableMissing = false,
  queuedSosJobs,
  onAcknowledgeSosAlert,
  onResolveSosAlert,
  onRetryQueuedSosNow,
  onOpenThemePicker,
  onOpenSafetyShield,
  onOpenQuran,
  onOpenHadith,
  onOpenQasas,
  onOpenAppGuide,
  onOpenKidsCanvas,
  onOpenKidsDressUp,
  autoReplyConfig = DEFAULT_AUTO_REPLY_CONFIG,
  onSaveAutoReplyConfig,
  autoCacheMediaEnabled = false,
  onToggleAutoCacheMedia,
  autoDownloadNetworkMode = 'wifi_and_mobile',
  onChangeAutoDownloadNetworkMode,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const initialOpenedTabRef = React.useRef<SettingsTab>(initialTab);
  const [selectedIds, setSelectedIds] = useState<string[]>(trustedContactIds);
  const [contactSearch, setContactSearch] = useState('');
  const [savingContacts, setSavingContacts] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [retryingQueue, setRetryingQueue] = useState(false);
  const [testingSiren, setTestingSiren] = useState(false);
  const stopTestSirenRef = React.useRef<(() => void) | null>(null);
  const [selectedRingtone, setSelectedRingtone] = useState<CallRingtoneId>(() =>
    getSavedCallRingtoneId()
  );
  const [ringtoneCategory, setRingtoneCategory] = useState<
    'all' | CallRingtoneCategory
  >('all');
  const [ringVolume, setRingVolume] = useState<CallRingVolumeLevel>(() =>
    getSavedCallRingVolume()
  );
  const [vibrationPattern, setVibrationPattern] =
    useState<CallVibrationPattern>(() => getSavedCallVibrationPattern());
  const [ringbackStyle, setRingbackStyle] = useState<CallRingbackStyle>(() =>
    getSavedCallRingbackStyle()
  );
  const [previewingRingtoneId, setPreviewingRingtoneId] =
    useState<CallRingtoneId | null>(null);
  const [previewingRingback, setPreviewingRingback] = useState(false);
  const [ringtoneHighlighted, setRingtoneHighlighted] = useState(false);
  const ringtoneSectionRef = React.useRef<HTMLElement | null>(null);
  const [autoReplyDraft, setAutoReplyDraft] =
    useState<AutoReplyConfig>(autoReplyConfig);
  const [autoReplySavedNotice, setAutoReplySavedNotice] = useState(false);

  useBackHandler(
    isOpen && activeTab !== initialOpenedTabRef.current,
    () => setActiveTab(initialOpenedTabRef.current),
    10
  );

  useEffect(() => {
    if (isOpen) {
      const resolvedTab = focusSection === 'ringtone' ? 'general' : initialTab;
      initialOpenedTabRef.current = resolvedTab;
      setActiveTab(resolvedTab);
      setSelectedIds(trustedContactIds);
      setContactSearch('');
      setSaveMessage(null);
      setSaveError(null);
      setAutoReplyDraft(autoReplyConfig);
      setAutoReplySavedNotice(false);
      setSelectedRingtone(getSavedCallRingtoneId());
      setRingVolume(getSavedCallRingVolume());
      setVibrationPattern(getSavedCallVibrationPattern());
      setRingbackStyle(getSavedCallRingbackStyle());
    } else {
      stopTestSirenRef.current?.();
      stopTestSirenRef.current = null;
      setTestingSiren(false);
      stopCallRingtonePreview();
      setPreviewingRingtoneId(null);
      setPreviewingRingback(false);
      setRingtoneHighlighted(false);
    }
  }, [isOpen, initialTab, focusSection, trustedContactIds, autoReplyConfig]);

  useEffect(() => {
    if (!isOpen || focusSection !== 'ringtone') return;
    const scrollTimer = window.setTimeout(() => {
      ringtoneSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      setRingtoneHighlighted(true);
    }, 120);
    const highlightTimer = window.setTimeout(() => {
      setRingtoneHighlighted(false);
    }, 2400);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(highlightTimer);
    };
  }, [isOpen, focusSection]);

  useEffect(() => {
    if (activeTab !== 'general') {
      stopCallRingtonePreview();
      setPreviewingRingtoneId(null);
      setPreviewingRingback(false);
    }
  }, [activeTab]);

  useEffect(() => {
    return () => {
      stopTestSirenRef.current?.();
      stopTestSirenRef.current = null;
      stopCallRingtonePreview();
    };
  }, []);

  const handleToggleTestSiren = () => {
    if (testingSiren) {
      stopTestSirenRef.current?.();
      stopTestSirenRef.current = null;
      setTestingSiren(false);
      return;
    }
    stopCallRingtonePreview();
    setPreviewingRingtoneId(null);
    setPreviewingRingback(false);
    setTestingSiren(true);
    stopTestSirenRef.current = startSosSirenRingtone({
      maxDurationMs: 5000,
      onAutoStop: () => {
        stopTestSirenRef.current = null;
        setTestingSiren(false);
      },
    });
  };

  const handleSelectRingtone = (id: CallRingtoneId) => {
    setSavedCallRingtoneId(id);
    setSelectedRingtone(id);
    if (previewingRingtoneId && previewingRingtoneId !== id) {
      stopCallRingtonePreview();
      setPreviewingRingtoneId(null);
    }
  };

  const handleTogglePreviewRingtone = (
    e: React.MouseEvent,
    id: CallRingtoneId
  ) => {
    e.stopPropagation();
    if (previewingRingtoneId === id) {
      stopCallRingtonePreview();
      setPreviewingRingtoneId(null);
      return;
    }
    if (testingSiren) {
      stopTestSirenRef.current?.();
      stopTestSirenRef.current = null;
      setTestingSiren(false);
    }
    setPreviewingRingback(false);
    setPreviewingRingtoneId(id);
    previewCallRingtone(id, {
      maxDurationMs: 5200,
      onAutoStop: () => {
        setPreviewingRingtoneId((curr) => (curr === id ? null : curr));
      },
    });
  };

  const handleSelectRingVolume = (level: CallRingVolumeLevel) => {
    setSavedCallRingVolume(level);
    setRingVolume(level);
  };

  const handleSelectVibrationPattern = (pattern: CallVibrationPattern) => {
    setSavedCallVibrationPattern(pattern);
    setVibrationPattern(pattern);
  };

  const handleSelectRingbackStyle = (style: CallRingbackStyle) => {
    setSavedCallRingbackStyle(style);
    setRingbackStyle(style);
    if (previewingRingback) {
      setPreviewingRingtoneId(null);
      previewCallRingbackTone(style, {
        maxDurationMs: 4500,
        onAutoStop: () => {
          setPreviewingRingback(false);
        },
      });
    }
  };

  const handleTogglePreviewRingback = () => {
    if (previewingRingback) {
      stopCallRingtonePreview();
      setPreviewingRingback(false);
      return;
    }
    if (testingSiren) {
      stopTestSirenRef.current?.();
      stopTestSirenRef.current = null;
      setTestingSiren(false);
    }
    setPreviewingRingtoneId(null);
    setPreviewingRingback(true);
    previewCallRingbackTone(ringbackStyle, {
      maxDurationMs: 4500,
      onAutoStop: () => {
        setPreviewingRingback(false);
      },
    });
  };

  const filteredRingtones = useMemo(() => {
    if (ringtoneCategory === 'all') return CALL_RINGTONE_PRESETS;
    return CALL_RINGTONE_PRESETS.filter(
      (preset) => preset.category === ringtoneCategory
    );
  }, [ringtoneCategory]);

  const superAdmins = useMemo(
    () =>
      profiles.filter(
        (p) => p.id !== currentUser.id && isProtectedSuperAdmin(p)
      ),
    [profiles, currentUser.id]
  );

  const selectableMembers = useMemo(
    () =>
      profiles.filter(
        (p) =>
          p.id !== currentUser.id &&
          !isProtectedSuperAdmin(p) &&
          p.verification_status === 'verified' &&
          !p.is_blocked
      ),
    [profiles, currentUser.id]
  );

  const filteredMembers = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return selectableMembers;
    return selectableMembers.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        (m.family_relation && m.family_relation.toLowerCase().includes(q)) ||
        (m.custom_title && m.custom_title.toLowerCase().includes(q))
    );
  }, [selectableMembers, contactSearch]);

  const activeAlertsCount = useMemo(
    () => sosAlerts.filter((a) => a.status === 'active').length,
    [sosAlerts]
  );

  const hasUnsavedChanges = useMemo(() => {
    const a = [...new Set(selectedIds)].sort();
    const b = [...new Set(trustedContactIds)].sort();
    if (a.length !== b.length) return true;
    return a.some((id, idx) => id !== b[idx]);
  }, [selectedIds, trustedContactIds]);

  const handleCommitAutoReply = async (nextConfig: AutoReplyConfig) => {
    setAutoReplyDraft(nextConfig);
    if (onSaveAutoReplyConfig) {
      await onSaveAutoReplyConfig(nextConfig);
      setAutoReplySavedNotice(true);
      window.setTimeout(() => {
        setAutoReplySavedNotice(false);
      }, 2200);
    }
  };

  const hasUnsavedAutoReplyEdits =
    autoReplyDraft.message.trim() !== autoReplyConfig.message.trim() ||
    autoReplyDraft.availableBackAt.trim() !==
      autoReplyConfig.availableBackAt.trim();

  if (!isOpen) return null;

  const toggleContact = (memberId: string) => {
    setSaveMessage(null);
    setSaveError(null);
    setSelectedIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  };

  const handleSaveContacts = async () => {
    setSavingContacts(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      const res = await onSaveTrustedContacts(selectedIds);
      if (res.ok) {
        setSaveMessage(
          res.savedLocallyOnly
            ? 'Emergency contacts saved on your account! (Run SOS & Settings SQL in Super Admin Dashboard for full database sync.)'
            : 'Emergency contacts saved! They will receive your SOS alerts alongside the Super Admin.'
        );
      } else {
        setSaveError(res.error || 'Unable to save emergency contacts.');
      }
    } finally {
      setSavingContacts(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings and SOS Guide"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-semibold text-[#0F2419] truncate">
                Settings
              </h2>
              <p className="text-xs text-[#4A6355] truncate">
                General preferences · Trusted SOS contacts · Kaise Use Karein
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/60 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs: General | SOS Alerts */}
        <div className="px-5 pt-3 pb-2 border-b border-[#E2EBE4] bg-white flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'general'
                ? 'bg-[#15803D] text-white'
                : 'bg-[#F2F6F3] text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            General
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sos_alerts')}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === 'sos_alerts'
                ? 'bg-red-600 text-white'
                : activeAlertsCount > 0
                  ? 'bg-red-50 border border-red-200 text-red-700 hover:bg-red-100'
                  : 'bg-[#F2F6F3] text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>SOS Alerts</span>
            {(activeAlertsCount > 0 || queuedSosJobs.length > 0) && (
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] tabular-nums ${
                  activeTab === 'sos_alerts'
                    ? 'bg-white/25 text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {activeAlertsCount + queuedSosJobs.length}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'general' ? (
            <>
              {/* Auto-Download Media (Wi-Fi / Mobile Data) */}
              {onToggleAutoCacheMedia && (
                <section
                  className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                    autoCacheMediaEnabled
                      ? 'border-[#15803D]/35 bg-[#F4F9F5]'
                      : 'border-[#E2EBE4] bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          autoCacheMediaEnabled
                            ? 'bg-[#15803D] text-white'
                            : 'bg-white border border-[#E2EBE4] text-[#4A6355]'
                        }`}
                      >
                        <Wifi className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-[#0F2419]">
                            Auto-Download Media (Wi-Fi / Mobile Data)
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                              autoCacheMediaEnabled
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#E2EBE4] text-[#4A6355]'
                            }`}
                          >
                            {autoCacheMediaEnabled ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <p className="text-xs text-[#4A6355] leading-relaxed">
                          Automatically saves incoming photos &amp; videos to device storage using resumable download so videos remain playable even after 24h cloud auto-delete.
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
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_and_mobile')
                        }
                        className={`min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_and_mobile'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-white text-[#4A6355] border-[#E2EBE4] hover:text-[#0F2419]'
                        }`}
                      >
                        Wi-Fi + Mobile Data
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeAutoDownloadNetworkMode('wifi_only')
                        }
                        className={`min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          autoDownloadNetworkMode === 'wifi_only'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-white text-[#4A6355] border-[#E2EBE4] hover:text-[#0F2419]'
                        }`}
                      >
                        Wi-Fi Only
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* Auto-Reply / Answering Machine */}
              {onSaveAutoReplyConfig && (
                <section
                  className={`rounded-2xl border p-4 space-y-3.5 transition-colors ${
                    autoReplyDraft.enabled
                      ? 'border-[#15803D]/35 bg-[#F4F9F5]'
                      : 'border-[#E2EBE4] bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          autoReplyDraft.enabled
                            ? 'bg-[#15803D] text-white'
                            : 'bg-white border border-[#E2EBE4] text-[#4A6355]'
                        }`}
                      >
                        <Bot className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-[#0F2419]">
                            Auto-Reply / Answering Machine
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                              autoReplyDraft.enabled
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#E2EBE4] text-[#4A6355]'
                            }`}
                          >
                            {autoReplyDraft.enabled ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <p className="text-xs text-[#4A6355] leading-relaxed">
                          Automatically reply when you miss a call or don&apos;t reply to a chat within 2 minutes.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoReplyDraft.enabled}
                      aria-label="Toggle Auto-Reply Answering Machine"
                      onClick={() => {
                        const nextConfig: AutoReplyConfig = {
                          ...autoReplyDraft,
                          enabled: !autoReplyDraft.enabled,
                          message:
                            autoReplyDraft.message.trim() ||
                            AUTO_REPLY_PRESETS[0],
                        };
                        void handleCommitAutoReply(nextConfig);
                      }}
                      className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer touch-manipulation items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] ${
                        autoReplyDraft.enabled ? 'bg-[#15803D]' : 'bg-[#CBD8CE]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform ${
                          autoReplyDraft.enabled
                            ? 'translate-x-6'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {autoReplyDraft.enabled && (
                    <div className="space-y-3 pt-1">
                      {/* Active Reminder Banner */}
                      <div className="rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 flex items-start gap-2 text-[11px] sm:text-xs text-amber-950">
                        <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          <strong>Answering Machine is Active:</strong> Remember to turn it <strong>OFF</strong> when you are free again.
                        </span>
                      </div>

                      {/* Quick Presets */}
                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#4A6355]">
                          Quick Presets
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {AUTO_REPLY_PRESETS.map((preset) => {
                            const selected =
                              autoReplyDraft.message.trim() === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  const nextConfig: AutoReplyConfig = {
                                    ...autoReplyDraft,
                                    message: preset,
                                  };
                                  void handleCommitAutoReply(nextConfig);
                                }}
                                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-left text-[11px] sm:text-xs font-medium transition-colors touch-manipulation ${
                                  selected
                                    ? 'border-[#15803D] bg-[#15803D] text-white'
                                    : 'border-[#D4E2D7] bg-white text-[#0F2419] hover:bg-[#F2F6F3]'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Custom Message */}
                      <div className="space-y-1">
                        <label
                          htmlFor="auto-reply-custom-msg"
                          className="block text-[11px] font-semibold uppercase tracking-wide text-[#4A6355]"
                        >
                          Custom Auto-Reply Message
                        </label>
                        <textarea
                          id="auto-reply-custom-msg"
                          rows={2}
                          maxLength={240}
                          value={autoReplyDraft.message}
                          onChange={(e) => {
                            setAutoReplySavedNotice(false);
                            setAutoReplyDraft((prev) => ({
                              ...prev,
                              message: e.target.value,
                            }));
                          }}
                          onBlur={() => {
                            if (hasUnsavedAutoReplyEdits) {
                              void handleCommitAutoReply(autoReplyDraft);
                            }
                          }}
                          placeholder="Type your custom auto-reply message..."
                          className="w-full px-3 py-2 rounded-xl border border-[#D4E2D7] bg-white text-xs sm:text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] resize-none"
                        />
                      </div>

                      {/* Optional Available Back At */}
                      <div className="space-y-1">
                        <label
                          htmlFor="auto-reply-back-at"
                          className="block text-[11px] font-semibold uppercase tracking-wide text-[#4A6355]"
                        >
                          Available Back At (Optional)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            id="auto-reply-back-at"
                            type="text"
                            maxLength={60}
                            value={autoReplyDraft.availableBackAt}
                            onChange={(e) => {
                              setAutoReplySavedNotice(false);
                              setAutoReplyDraft((prev) => ({
                                ...prev,
                                availableBackAt: e.target.value,
                              }));
                            }}
                            onBlur={() => {
                              if (hasUnsavedAutoReplyEdits) {
                                void handleCommitAutoReply(autoReplyDraft);
                              }
                            }}
                            placeholder='e.g. "8:00 AM" or "in 2 hours"'
                            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-[#D4E2D7] bg-white text-xs sm:text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleCommitAutoReply(autoReplyDraft)
                            }
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 touch-manipulation"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {autoReplySavedNotice
                                ? 'Saved!'
                                : 'Save Auto-Reply'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Live Preview */}
                      <div className="rounded-xl border border-[#D4E2D7] bg-white px-3 py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#4A6355] flex items-center gap-1">
                            <MessageSquare className="w-3 h-3 text-[#15803D]" />
                            Preview Sent in Chat
                          </span>
                          <span className="text-[10px] text-[#4A6355]">
                            Max 1 per person / 30 min
                          </span>
                        </div>
                        <p className="text-xs text-[#0F2419] font-medium leading-relaxed">
                          {formatAutoReplyMessage(autoReplyDraft)}
                        </p>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Al-Quran (Arabic + Hindi Audio) Quick Access */}
              {onOpenQuran && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenQuran();
                  }}
                  className="w-full min-h-[60px] rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#E7F0EA] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F2419] truncate">
                        Al-Quran (Arabic + Hindi Audio)
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        Read &amp; listen Ayah-by-Ayah · Search 114 Surahs · Offline Cache
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#14532D] shrink-0" />
                </button>
              )}

              {/* Al-Hadith (Sihah Sittah · Arabic + Hindi Audio) Quick Access */}
              {onOpenHadith && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenHadith();
                  }}
                  className="w-full min-h-[60px] rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#E7F0EA] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
                      <BookMarked className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F2419] truncate">
                        Al-Hadith (Sihah Sittah · Arabic + Hindi Audio)
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        Bukhari, Muslim, Abu Dawud, Tirmidhi, Nasa&apos;i, Ibn Majah · Offline Cache
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#14532D] shrink-0" />
                </button>
              )}

              {/* Qasas-ul-Ambiya (Stories of Prophets · Hindi & Hinglish Audio) Quick Access */}
              {onOpenQasas && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenQasas();
                  }}
                  className="w-full min-h-[60px] rounded-2xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#E7F0EA] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
                      <ScrollText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F2419] truncate">
                        Qasas-ul-Ambiya (Stories of Prophets)
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        16 Prophets&apos; stories in Hindi &amp; Hinglish · Offline Hindi Audio
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#14532D] shrink-0" />
                </button>
              )}

              {/* How to Use & App Guide Quick Access */}
              {onOpenAppGuide && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAppGuide();
                  }}
                  className="w-full min-h-[60px] rounded-2xl border border-[#B48327]/35 bg-[#FAFBF9] hover:bg-[#F2F6F3] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#14532D] text-[#FDE68A] flex items-center justify-center shrink-0">
                      <HelpCircle className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F2419] truncate">
                        How to Use &amp; App Guide
                      </p>
                      <p className="text-xs text-[#4A6355] truncate">
                        Hinglish / हिंदी &amp; English walkthrough · Quran, SOS, Calls &amp; Backup
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#92400E] text-[10px] font-semibold whitespace-nowrap">
                      Premium Soon
                    </span>
                    <ChevronRight className="w-5 h-5 text-[#14532D]" />
                  </div>
                </button>
              )}

              {/* Fun & Relax Zone (0 KB Server Storage) */}
              {(onOpenKidsCanvas || onOpenKidsDressUp) && (
                <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#4A6355]">
                      Fun &amp; Relax Zone
                    </h3>
                    <span className="text-[11px] text-[#4A6355]">
                      0 KB Server Storage
                    </span>
                  </div>
                  {onOpenKidsCanvas && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenKidsCanvas();
                      }}
                      className="w-full min-h-[60px] rounded-2xl border border-[#15803D]/25 bg-white hover:bg-[#F2F6F3] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#15803D]/12 text-[#15803D] flex items-center justify-center shrink-0">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2419] truncate">
                            Kids Touch &amp; Relax Canvas
                          </p>
                          <p className="text-xs text-[#4A6355] truncate">
                            Tap &amp; Relax · Shapes, Harmonic Sounds &amp; Optional Kids Lock
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[#14532D] shrink-0" />
                    </button>
                  )}
                  {onOpenKidsDressUp && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenKidsDressUp();
                      }}
                      className="w-full min-h-[60px] rounded-2xl border border-[#15803D]/25 bg-white hover:bg-[#F2F6F3] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#15803D]/12 text-[#15803D] flex items-center justify-center shrink-0">
                          <Flower2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2419] truncate">
                            Kids Dress-Up &amp; Mehndi
                          </p>
                          <p className="text-xs text-[#4A6355] truncate">
                            Gudiya &amp; Gudda Outfits, Props &amp; Finger Mehndi Pad
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[#14532D] shrink-0" />
                    </button>
                  )}
                </section>
              )}

              {/* 1. Emergency Contact Selector (profiles.sos_trusted_contacts) */}
              <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-[#0F2419] flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#15803D] shrink-0" />
                      <span>Trusted Emergency SOS Contacts</span>
                    </h3>
                    <p className="text-xs text-[#4A6355] leading-relaxed">
                      Choose 1 or more trusted family members who will immediately receive your live GPS, voice note, and emergency alerts alongside the Super Admin.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums font-semibold text-[#15803D]">
                    {selectedIds.length} selected + Super Admin
                  </span>
                </div>

                {/* Super Admin Auto-Included Card */}
                <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#15803D] text-white flex items-center justify-center shrink-0">
                      <Crown className="w-4 h-4 text-[#FDE68A]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F2419] truncate">
                        {superAdmins[0]?.full_name || 'Saddam Family Super Admin'}
                      </p>
                      <p className="text-[11px] text-[#14532D] truncate">
                        Super Admin · Always included automatically
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14532D] shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                    Auto
                  </span>
                </div>

                {selectableMembers.length > 5 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Search verified family members..."
                      className="w-full min-h-[42px] pl-9 pr-3.5 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                    />
                  </div>
                )}

                {/* Member Checklist */}
                {selectableMembers.length === 0 ? (
                  <p className="text-xs text-[#4A6355] rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-3">
                    No other verified family members are available yet. As more family members join and verify, they will appear here. Super Admin is already protected as your automatic SOS contact.
                  </p>
                ) : filteredMembers.length === 0 ? (
                  <p className="text-xs text-[#4A6355] py-2">
                    No family members match &ldquo;{contactSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {filteredMembers.map((member) => {
                      const checked = selectedIds.includes(member.id);
                      return (
                        <label
                          key={member.id}
                          className={`min-h-[52px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#15803D]/45 bg-white shadow-2xs'
                              : 'border-[#E2EBE4] bg-white/75 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar
                              src={member.avatar_url}
                              name={member.full_name}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                                {member.full_name}
                              </p>
                              <p className="text-[11px] text-[#4A6355] truncate">
                                {formatMemberRelationAndTitle(member)}
                                {member.phone ? ` · ${member.phone}` : ''}
                              </p>
                            </div>
                          </div>

                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleContact(member.id)}
                            className="w-5 h-5 accent-[#15803D] rounded cursor-pointer shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}

                {saveMessage && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{saveMessage}</span>
                  </div>
                )}

                {saveError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{saveError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={savingContacts || (!hasUnsavedChanges && Boolean(saveMessage))}
                  onClick={() => void handleSaveContacts()}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-55 transition-colors"
                >
                  {savingContacts ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Emergency Contacts...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>
                        {hasUnsavedChanges
                          ? 'Save Emergency Contacts'
                          : 'Emergency Contacts Saved'}
                      </span>
                    </>
                  )}
                </button>
              </section>

              {/* 1B. Distinct Emergency Siren Sound Preview ("Test SOS Ringtone") */}
              <section className="rounded-2xl border border-red-200 bg-red-50/45 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-semibold text-[#0F2419] flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-red-600 shrink-0" />
                      <span>Distinct SOS Emergency Siren Ringtone</span>
                    </h3>
                    <p className="text-xs text-[#4A6355] leading-relaxed">
                      Preview the loud two-tone Emergency Siren &amp; vibration beforehand so everyone recognizes an incoming family SOS alert immediately.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleTestSiren}
                    className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 transition-colors ${
                      testingSiren
                        ? 'bg-[#0F2419] hover:bg-[#14532D] text-white animate-pulse'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }`}
                  >
                    {testingSiren ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Stop Siren Test</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" />
                        <span>Test SOS Ringtone</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="rounded-xl border border-red-200/80 bg-white/85 px-3 py-2 text-[11px] sm:text-xs text-[#0F2419] leading-relaxed">
                  <strong className="text-red-800">Android Lock-Screen Custom Ringtone Tip:</strong>{' '}
                  Lock screen par alag ringtone ke liye: Notification aane par usko 2 second dabaye rakhein (Press &amp; Hold) &rarr; Settings/Bell icon &rarr; Sound par tap karke koi tez Siren/Alarm tone chun lein.{' '}
                  <span className="text-[#4A6355]">
                    (Press &amp; hold any notification on Android for 2s &rarr; Settings/Bell icon &rarr; Sound &rarr; pick a loud Siren/Alarm tone.)
                  </span>
                </p>
              </section>

              {/* 2. Built-in Simple User Guide ("Kaise Use Karein / How It Works") */}
              <section className="rounded-2xl border border-[#E2EBE4] bg-white p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] text-[#15803D] flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#0F2419]">
                      कैसे इस्तेमाल करें / How It Works
                    </h3>
                    <p className="text-xs text-[#4A6355]">
                      Simple Hindi &amp; English guide for every family member
                    </p>
                  </div>
                </div>

                <ul className="space-y-3 text-xs sm:text-sm text-[#0F2419]">
                  <li className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 flex items-start gap-3">
                    <Users className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        1. भरोसेमंद Emergency Contacts चुनें (Select Trusted Contacts)
                      </p>
                      <p className="text-xs text-[#4A6355] leading-relaxed">
                        ऊपर दी गई लिस्ट में 1 या उससे ज़्यादा भरोसेमंद परिवार के सदस्यों को चुनकर <strong>Save</strong> करें। Super Admin हमेशा अपने आप शामिल रहते हैं।
                      </p>
                      <p className="text-[11px] text-[#4A6355]">
                        Select 1 or more trusted family members above — the Super Admin is always included automatically.
                      </p>
                    </div>
                  </li>

                  <li className="rounded-xl border border-red-200 bg-red-50/40 p-3.5 flex items-start gap-3">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-red-950">
                        2. लाल SOS Emergency बटन और सायरन अलर्ट (Tap, Siren &amp; Receive)
                      </p>
                      <p className="text-xs text-[#4A6355] leading-relaxed">
                        इमरजेंसी में ऊपर दाईं तरफ़ <strong>Profile Menu</strong> खोलें, <strong>SOS Emergency</strong> पर tap करें और <strong>YES, SEND SOS NOW</strong> दबाएँ। परिवार के फ़ोन पर तेज़ सायरन बजेगा। मदद के लिए कोई भी सदस्य{' '}
                        <strong>Receive / I&rsquo;m On It</strong> दबा सकता है जिससे सभी फ़ोन का सायरन तुरंत बंद हो जाएगा, जबकि live GPS हर <strong>5 मिनट</strong> में अपडेट होता रहेगा जब तक <strong>Mark Resolved</strong> न दबाया जाए।
                      </p>
                      <p className="text-[11px] text-[#4A6355]">
                        Recipients hear a distinct SOS siren (re-rings at 15 &amp; 30 min only if nobody taps &ldquo;Receive / I&rsquo;m On It&rdquo; yet). Live GPS auto-updates every 5 minutes until Marked Resolved.
                      </p>
                    </div>
                  </li>

                  <li className="rounded-xl border border-amber-200 bg-amber-50/45 p-3.5 flex items-start gap-3">
                    <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-950">
                        3. कमज़ोर नेटवर्क? अपने आप हर 2 मिनट में Retry
                      </p>
                      <p className="text-xs text-[#4A6355] leading-relaxed">
                        अगर उस समय इंटरनेट धीमा हो या सिग्नल न हो, तो ऐप आपका SOS संदेश, GPS और वॉइस नोट फ़ोन में सुरक्षित रखकर हर <strong>2 मिनट</strong> में अपने आप दोबारा भेजने की कोशिश करेगा।
                      </p>
                      <p className="text-[11px] text-[#4A6355]">
                        If offline or on weak mobile data, queued alerts auto-retry every 2 minutes until delivered.
                      </p>
                    </div>
                  </li>

                  <li className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] p-3.5 flex items-start gap-3">
                    <Trash2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-[#14532D]">
                        4. प्राइवेसी और 30-Day Auto-Cleanup (Privacy &amp; Safety)
                      </p>
                      <p className="text-xs text-[#2E523A] leading-relaxed">
                        आपकी SOS लोकेशन और वॉइस लॉग सिर्फ़ सबूत के लिए <strong>Super Admin और आपके चुने हुए परिवार के लोगों</strong> को ही दिखते हैं। आम चैट के पुराने फोटो व मीडिया <strong>30 दिन बाद अपने आप साफ़</strong> हो जाते हैं ताकि सबका फ़ोन तेज़ रहे।
                      </p>
                      <p className="text-[11px] text-[#2E523A]">
                        SOS coordinates &amp; voice evidence are visible only to Super Admin and your selected trusted contacts; regular chat media auto-clears after 30 days.
                      </p>
                    </div>
                  </li>
                </ul>
              </section>

              {/* Quick App Preferences Shortcuts */}
              {(onOpenThemePicker || onOpenSafetyShield) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {onOpenThemePicker && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenThemePicker();
                      }}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] flex items-center justify-center gap-2"
                    >
                      <Palette className="w-4 h-4 text-[#15803D]" />
                      <span>Chat Wallpaper / Theme</span>
                    </button>
                  )}
                  {onOpenSafetyShield && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSafetyShield();
                      }}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs font-semibold text-[#0F2419] flex items-center justify-center gap-2"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                      <span>Safety Shield &amp; App Info</span>
                    </button>
                  )}
                </div>
              )}

              {/* Call Ringtone Customization (0 KB Storage — Directly Below Chat Theme) */}
              <section
                ref={ringtoneSectionRef}
                className={`rounded-2xl border p-4 space-y-3.5 transition-all ${
                  ringtoneHighlighted
                    ? 'border-[#15803D] bg-[#ECFDF3] ring-2 ring-[#15803D]/25'
                    : 'border-[#E2EBE4] bg-[#FAFBF9]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F2419] flex items-center gap-2">
                      <PhoneCall className="w-4 h-4 text-[#15803D] shrink-0" />
                      Call Ringtone (Incoming &amp; Outgoing Calls)
                    </h3>
                    <p className="text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                      Choose from 20 high-clarity ringtones and customize ring volume, vibration style, and outgoing call ringback tone.
                    </p>
                  </div>
                </div>

                {/* Volume, Vibration & Outgoing Ringback Controls */}
                <div className="rounded-xl border border-[#DCE6DF] bg-white p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-[#4A6355] flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-[#15803D]" />
                        Ring Volume
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {CALL_RING_VOLUME_OPTIONS.map((opt) => {
                          const active = ringVolume === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSelectRingVolume(opt.id)}
                              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'bg-[#15803D] text-white'
                                  : 'bg-[#F2F6F3] text-[#0F2419] hover:bg-[#E2EBE4]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-[#4A6355] block">
                        Vibration Style
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {CALL_VIBRATION_OPTIONS.map((opt) => {
                          const active = vibrationPattern === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                handleSelectVibrationPattern(opt.id)
                              }
                              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'bg-[#15803D] text-white'
                                  : 'bg-[#F2F6F3] text-[#0F2419] hover:bg-[#E2EBE4]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#EDF2EE] space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-[#4A6355]">
                        Outgoing Call Ringback (Waiting Tone)
                      </span>
                      <button
                        type="button"
                        onClick={handleTogglePreviewRingback}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                          previewingRingback
                            ? 'bg-[#B91C1C] text-white hover:bg-[#991B1B]'
                            : 'bg-[#ECFDF3] text-[#14532D] hover:bg-[#DCFCE7] border border-[#15803D]/25'
                        }`}
                      >
                        {previewingRingback ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop Ringback</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span>Test Ringback</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {CALL_RINGBACK_OPTIONS.map((opt) => {
                        const active = ringbackStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectRingbackStyle(opt.id)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                              active
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#F2F6F3] text-[#0F2419] hover:bg-[#E2EBE4]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${CALL_RINGTONE_PRESETS.length})` },
                      { id: 'classic', label: 'Classic & Loud' },
                      { id: 'peaceful', label: 'Peaceful & Deen' },
                      { id: 'modern', label: 'Modern & Marimba' },
                    ] as const
                  ).map((cat) => {
                    const active = ringtoneCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setRingtoneCategory(cat.id)}
                        className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#14532D] text-white'
                            : 'bg-white border border-[#DCE6DF] text-[#2E523A] hover:bg-[#F2F6F3]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[320px] overflow-y-auto pr-0.5">
                  {filteredRingtones.map((preset) => {
                    const isSelected = selectedRingtone === preset.id;
                    const isPreviewing = previewingRingtoneId === preset.id;
                    return (
                      <div
                        key={preset.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectRingtone(preset.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectRingtone(preset.id);
                          }
                        }}
                        className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#15803D] bg-[#ECFDF3]'
                            : 'border-[#E2EBE4] bg-white hover:bg-[#F2F6F3]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-[#0F2419] truncate">
                              {preset.name}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-[#4A6355] line-clamp-1 mt-0.5">
                            {preset.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) =>
                            handleTogglePreviewRingtone(e, preset.id)
                          }
                          aria-label={
                            isPreviewing
                              ? `Stop previewing ${preset.name}`
                              : `Preview ${preset.name}`
                          }
                          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors ${
                            isPreviewing
                              ? 'bg-[#B91C1C] text-white hover:bg-[#991B1B]'
                              : 'bg-[#F2F6F3] text-[#14532D] hover:bg-[#E2EBE4] border border-[#DCE6DF]'
                          }`}
                        >
                          {isPreviewing ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3 fill-current" />
                              <span>Test</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            <div className="space-y-4">
              {sosTableMissing && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-1">
                  <p className="font-semibold">
                    SOS Database Table Pending Setup
                  </p>
                  <p>
                    Ask the Super Admin to copy and run the{' '}
                    <strong>SOS &amp; Settings SQL</strong> snippet from{' '}
                    <strong>Super Admin Dashboard → Database &amp; SQL</strong>.
                  </p>
                </div>
              )}

              {/* Outgoing Queued Retry Jobs */}
              {queuedSosJobs.length > 0 && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                      <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>
                        Queued SOS Alerts ({queuedSosJobs.length}) — Auto-retrying every 2 min
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={retryingQueue}
                      onClick={async () => {
                        setRetryingQueue(true);
                        try {
                          await onRetryQueuedSosNow();
                        } finally {
                          setRetryingQueue(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${retryingQueue ? 'animate-spin' : ''}`}
                      />
                      <span>Retry Now</span>
                    </button>
                  </div>
                  {queuedSosJobs.map((job) => (
                    <p key={job.alertId} className="text-[11px] text-amber-900">
                      • {job.emergencyText || 'SOS Emergency'} (Attempts:{' '}
                      {job.attempts})
                    </p>
                  ))}
                </div>
              )}

              <SosAlertsFeed
                alerts={sosAlerts}
                profiles={profiles}
                currentUserId={currentUser.id}
                acknowledgingId={acknowledgingId}
                onAcknowledgeAlert={
                  onAcknowledgeSosAlert
                    ? async (alertId, note) => {
                        setAcknowledgingId(alertId);
                        try {
                          await onAcknowledgeSosAlert(alertId, note);
                        } finally {
                          setAcknowledgingId(null);
                        }
                      }
                    : undefined
                }
                onResolveAlert={onResolveSosAlert}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
