import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  BookMarked,
  BookOpen,
  Check,
  ChevronRight,
  Crown,
  EyeOff,
  FileCheck2,
  Flower2,
  HeartHandshake,
  HelpCircle,
  LogOut,
  Palette,
  Pencil,
  PhoneCall,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Video,
  Wrench,
} from 'lucide-react';
import {
  FamilyProfile,
  isSuperAdminMenuAuthorized,
} from '../lib/supabase';
import { PushPermissionState } from '../lib/pushNotifications';
import { ChatWallpaperId, getChatTheme } from '../lib/chatThemes';
import {
  CALL_RINGTONE_CHANGED_EVENT,
  CALL_RINGTONE_STORAGE_KEY,
  CallRingtoneId,
  getCallRingtonePreset,
  getSavedCallRingtoneId,
} from '../lib/callRingtoneService';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import { useBackHandler } from '../lib/backNavigation';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AppHeaderProps {
  showBack?: boolean;
  onBack?: () => void;
  onOpenSafetyShield: () => void;
  onOpenProfileEdit?: () => void;
  onOpenSuperAdminDashboard?: () => void;
  onStartVideoVerification?: () => void;
  onSignOut?: () => void;
  wallpaperId?: ChatWallpaperId;
  onOpenThemePicker?: () => void;
  onOpenRingtoneSettings?: () => void;
  verificationBadgeCount?: number;
  currentUser?: FamilyProfile | null;
  pushStatus?: PushPermissionState;
  onEnablePushNotifications?: () => Promise<void> | void;
  onOpenPushDiagnostics?: () => void;
  allowMemberPushDiagnostics?: boolean;
  onOpenSettings?: (tab?: 'general' | 'sos_alerts') => void;
  onTriggerSos?: () => void;
  hasOwnActiveSos?: boolean;
  activeSosCount?: number;
  onOpenSafeCheckIn?: () => void;
  activeSafeCheckInCount?: number;
  onOpenSecurityAudit?: () => void;
  onOpenSecurityVault?: () => void;
  onOpenQuran?: () => void;
  onOpenHadith?: () => void;
  onOpenQasas?: () => void;
  onOpenAppGuide?: () => void;
  onOpenKidsCanvas?: () => void;
  onOpenKidsDressUp?: () => void;
  onToggleDiscoverability?: (visible: boolean) => Promise<void> | void;
  updatingDiscoverability?: boolean;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  showBack = false,
  onBack,
  onOpenSafetyShield,
  onOpenProfileEdit,
  onOpenSuperAdminDashboard,
  onStartVideoVerification,
  onSignOut,
  wallpaperId = 'masjid_emerald',
  onOpenThemePicker,
  onOpenRingtoneSettings,
  verificationBadgeCount = 0,
  currentUser = null,
  pushStatus = 'default',
  onEnablePushNotifications,
  onOpenPushDiagnostics,
  allowMemberPushDiagnostics = false,
  onOpenSettings,
  onTriggerSos,
  hasOwnActiveSos = false,
  activeSosCount = 0,
  onOpenSafeCheckIn,
  activeSafeCheckInCount = 0,
  onOpenSecurityAudit,
  onOpenSecurityVault,
  onOpenQuran,
  onOpenHadith,
  onOpenQasas,
  onOpenAppGuide,
  onOpenKidsCanvas,
  onOpenKidsDressUp,
  onToggleDiscoverability,
  updatingDiscoverability = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [savedRingtoneId, setSavedRingtoneId] = useState<CallRingtoneId>(() =>
    getSavedCallRingtoneId()
  );
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = getChatTheme(wallpaperId);
  const activeRingtone = getCallRingtonePreset(savedRingtoneId);
  const isVisibleToNewUsers = currentUser?.is_discoverable !== false;

  useEffect(() => {
    if (menuOpen) {
      setSavedRingtoneId(getSavedCallRingtoneId());
    }
  }, [menuOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncRingtone = () => setSavedRingtoneId(getSavedCallRingtoneId());
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === CALL_RINGTONE_STORAGE_KEY) {
        syncRingtone();
      }
    };
    window.addEventListener(CALL_RINGTONE_CHANGED_EVENT, syncRingtone);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CALL_RINGTONE_CHANGED_EVENT, syncRingtone);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useBackHandler(menuOpen, () => setMenuOpen(false), 15);

  const isMenuSuperAdmin = isSuperAdminMenuAuthorized(currentUser);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <header
      className={`sticky top-0 z-40 min-h-14 pt-safe-header pb-2 ${activeTheme.topHeaderBgClass} border-b ${activeTheme.topHeaderBorderClass} px-2.5 sm:px-5 flex items-center justify-between gap-2 shrink-0 transition-colors`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {showBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className={`min-h-[44px] min-w-[40px] sm:min-w-[44px] -ml-1 flex items-center justify-center rounded-xl ${activeTheme.topHeaderBtnHoverClass} active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D]`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}

        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {isMenuSuperAdmin && onOpenSecurityVault ? (
            <button
              type="button"
              onClick={onOpenSecurityVault}
              aria-label="Family Deen Chat"
              className={`${
                showBack ? 'hidden sm:flex' : 'flex'
              } w-7 h-7 sm:w-8 sm:h-8 rounded-lg ${activeTheme.topHeaderBrandBadgeClass} items-center justify-center shrink-0 shadow-xs cursor-pointer active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D]`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="w-4 h-4"
                aria-hidden="true"
              >
                <path
                  d="M14.5 4.2A7.8 7.8 0 0 0 11 19.5a7.8 7.8 0 0 0 7.2-4.8 6.4 6.4 0 0 1-3.7 1.1A6.5 6.5 0 0 1 8 9.3a6.4 6.4 0 0 1 6.5-5.1Z"
                  fill="currentColor"
                />
                <path
                  d="M17.5 6.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z"
                  fill="#FDE68A"
                />
              </svg>
            </button>
          ) : (
            <div
              className={`${
                showBack ? 'hidden sm:flex' : 'flex'
              } w-7 h-7 sm:w-8 sm:h-8 rounded-lg ${activeTheme.topHeaderBrandBadgeClass} items-center justify-center shrink-0 shadow-xs`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="w-4 h-4"
                aria-hidden="true"
              >
                <path
                  d="M14.5 4.2A7.8 7.8 0 0 0 11 19.5a7.8 7.8 0 0 0 7.2-4.8 6.4 6.4 0 0 1-3.7 1.1A6.5 6.5 0 0 1 8 9.3a6.4 6.4 0 0 1 6.5-5.1Z"
                  fill="currentColor"
                />
                <path
                  d="M17.5 6.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z"
                  fill="#FDE68A"
                />
              </svg>
            </div>
          )}
          <span
            className={`font-serif text-[15px] sm:text-lg font-semibold tracking-tight ${activeTheme.topHeaderTitleClass} truncate whitespace-nowrap`}
          >
            Family Deen Chat
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <PWAInstallButton variant="compact" />
        {currentUser && (
          <div ref={menuContainerRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label={`Open Profile Menu for ${currentUser.full_name}`}
              title={`${currentUser.full_name} · Profile & Account Menu`}
              className={`min-h-[44px] min-w-[44px] px-1 sm:px-2 flex items-center justify-center gap-2 rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] ${
                menuOpen
                  ? activeTheme.sidebarRowActiveClass
                  : `${activeTheme.dropdownItemHoverClass} active:scale-95`
              }`}
            >
              <div className="relative">
                <Avatar
                  src={currentUser.avatar_url}
                  name={currentUser.full_name}
                  size="sm"
                  className="!w-7 !h-7 sm:!w-8 sm:!h-8"
                />
                {activeSosCount > 0 && (
                  <span
                    aria-label={`${activeSosCount} active SOS alert`}
                    className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center ring-2 ring-white tabular-nums"
                  >
                    {activeSosCount}
                  </span>
                )}
              </div>
              <div className="hidden md:flex flex-col items-start text-left max-w-[136px] leading-tight">
                <span
                  className={`text-xs font-semibold ${activeTheme.topHeaderTitleClass} truncate w-full`}
                >
                  {currentUser.full_name}
                </span>
                <span
                  className={`text-[10px] ${activeTheme.topHeaderSubtextClass} truncate w-full`}
                >
                  {isMenuSuperAdmin
                    ? currentUser.custom_title
                      ? `${currentUser.custom_title} · Super Admin`
                      : 'Super Admin'
                    : formatMemberRelationAndTitle(currentUser)}
                </span>
              </div>
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Profile and Account Menu"
                className={`fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-[calc(max(env(safe-area-inset-top,0px),28px)+4.5rem)] sm:top-[calc(100%+0.35rem)] z-50 sm:w-80 ${activeTheme.dropdownBgClass} rounded-2xl border ${activeTheme.dropdownBorderClass} shadow-xl overflow-hidden`}
              >
                {/* User Summary */}
                <div
                  className={`p-4 border-b ${activeTheme.dropdownBorderClass} ${activeTheme.dropdownHeaderBgClass} flex items-center gap-3`}
                >
                  <Avatar
                    src={currentUser.avatar_url}
                    name={currentUser.full_name}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-semibold text-sm ${activeTheme.dropdownItemTextClass} truncate`}
                    >
                      {currentUser.full_name}
                    </p>
                    <p
                      className={`text-xs ${activeTheme.topHeaderSubtextClass} truncate`}
                    >
                      {formatMemberRelationAndTitle(currentUser)}
                      {currentUser.phone ? ` · ${currentUser.phone}` : ''}
                    </p>
                    <p
                      className={`text-[11px] font-medium ${activeTheme.headerAccentTextClass} truncate mt-0.5`}
                    >
                      {isMenuSuperAdmin
                        ? 'Super Admin · Immune & Verified'
                        : currentUser.verification_status === 'verified'
                          ? 'Verified Family Member'
                          : 'Pending Verification'}
                    </p>
                  </div>
                </div>

                {/* Menu Actions */}
                <div className="p-2 space-y-1 max-h-[70vh] overflow-y-auto">
                  {/* Super Admin Dashboard — Strictly shown ONLY for mdsaddamislamicc@gmail.com + role === 'super_admin' */}
                  {isMenuSuperAdmin && onOpenSuperAdminDashboard && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSuperAdminDashboard();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl ${activeTheme.accentSolidBtnClass} text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors mb-1.5`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Crown className="w-4 h-4 shrink-0 text-[#FDE68A]" />
                        <span>Super Admin Dashboard</span>
                      </span>
                      {verificationBadgeCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md bg-white/20">
                          {verificationBadgeCount}
                        </span>
                      )}
                    </button>
                  )}

                  {onOpenProfileEdit && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenProfileEdit();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center gap-2.5 transition-colors`}
                    >
                      <Pencil className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                      <span>Edit Profile</span>
                    </button>
                  )}

                  {onStartVideoVerification && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onStartVideoVerification();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center gap-2.5 transition-colors`}
                    >
                      <Video className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                      <span>5s Live Verification</span>
                    </button>
                  )}

                  {onOpenQuran && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenQuran();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BookOpen className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">Al-Quran (Arabic + Hindi)</span>
                      </span>
                      <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                    </button>
                  )}

                  {onOpenHadith && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenHadith();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BookMarked className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">Al-Hadith (Sihah Sittah)</span>
                      </span>
                      <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                    </button>
                  )}

                  {onOpenQasas && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenQasas();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ScrollText className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">Qasas-ul-Ambiya (Stories of Prophets)</span>
                      </span>
                      <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                    </button>
                  )}

                  {onOpenAppGuide && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAppGuide();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <HelpCircle className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">How to Use &amp; App Guide</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#92400E] text-[10px] font-semibold whitespace-nowrap">
                          Premium Soon
                        </span>
                        <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass}`} />
                      </span>
                    </button>
                  )}

                  {(onOpenKidsCanvas || onOpenKidsDressUp) && (
                    <div className={`pt-1.5 mt-1.5 border-t ${activeTheme.dropdownBorderClass}`}>
                      <p className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide ${activeTheme.topHeaderSubtextClass}`}>
                        Fun &amp; Relax Zone
                      </p>
                      {onOpenKidsCanvas && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenKidsCanvas();
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Sparkles className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                            <span className="truncate">
                              Kids Touch &amp; Relax Canvas
                            </span>
                          </span>
                          <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                        </button>
                      )}
                      {onOpenKidsDressUp && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenKidsDressUp();
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Flower2 className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                            <span className="truncate">
                              Kids Dress-Up &amp; Mehndi
                            </span>
                          </span>
                          <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                        </button>
                      )}
                    </div>
                  )}

                  {onOpenThemePicker && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenThemePicker();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Palette className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">App &amp; Chat Theme</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-[11px] font-medium ${activeTheme.topHeaderSubtextClass} truncate max-w-[104px]`}>
                          {activeTheme.label}
                        </span>
                        <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass}`} />
                      </span>
                    </button>
                  )}

                  {onOpenRingtoneSettings && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenRingtoneSettings();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <PhoneCall className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">Call Ringtone</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-[11px] font-medium ${activeTheme.topHeaderSubtextClass} truncate max-w-[96px]`}>
                          {activeRingtone.shortName}
                        </span>
                        <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass}`} />
                      </span>
                    </button>
                  )}

                  <PWAInstallButton variant="menu" />

                  {onEnablePushNotifications && pushStatus !== 'unsupported' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void onEnablePushNotifications();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        {pushStatus === 'granted' ? (
                          <BellRing className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        ) : (
                          <Bell className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        )}
                        <span className="truncate">
                          {pushStatus === 'granted'
                            ? 'Lock-Screen Alerts Active'
                            : pushStatus === 'denied'
                              ? 'Alerts Blocked in Browser'
                              : 'Enable Lock-Screen Alerts'}
                        </span>
                      </span>
                      {pushStatus === 'granted' && (
                        <Check className={`w-3.5 h-3.5 ${activeTheme.headerAccentTextClass} shrink-0`} />
                      )}
                    </button>
                  )}

                  {onOpenPushDiagnostics &&
                    (isMenuSuperAdmin || allowMemberPushDiagnostics) && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenPushDiagnostics();
                        }}
                        className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center gap-2.5 transition-colors`}
                      >
                        <Wrench className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span>Push &amp; SW Diagnostics</span>
                      </button>
                    )}

                  {onOpenSafeCheckIn && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSafeCheckIn();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <HeartHandshake className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">Safe Check-In / Live Journey</span>
                      </span>
                      {activeSafeCheckInCount > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold tabular-nums shrink-0">
                          {activeSafeCheckInCount} Live
                        </span>
                      ) : (
                        <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass} shrink-0`} />
                      )}
                    </button>
                  )}

                  {onToggleDiscoverability && currentUser && (
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={isVisibleToNewUsers}
                      disabled={updatingDiscoverability}
                      onClick={() =>
                        void onToggleDiscoverability(!isVisibleToNewUsers)
                      }
                      className={`w-full min-h-[46px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2.5 transition-colors disabled:opacity-60`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <EyeOff
                          className={`w-4 h-4 ${
                            isVisibleToNewUsers
                              ? activeTheme.headerAccentTextClass
                              : 'text-amber-500'
                          } shrink-0`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate">
                            Visible to New Users
                          </span>
                          <span
                            className={`block text-[10px] font-normal ${activeTheme.topHeaderSubtextClass} truncate`}
                          >
                            {isVisibleToNewUsers
                              ? 'Allow new chat requests'
                              : 'Private · Existing chats active'}
                          </span>
                        </span>
                      </span>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          isVisibleToNewUsers ? 'bg-[#15803D]' : 'bg-slate-400'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                            isVisibleToNewUsers
                              ? 'translate-x-5'
                              : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSafetyShield();
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center gap-2.5 transition-colors`}
                  >
                    <ShieldCheck className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                    <span>Safety Shield &amp; Privacy Policy</span>
                  </button>

                  {onOpenSecurityAudit && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSecurityAudit();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-medium ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <FileCheck2 className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                        <span className="truncate">About &amp; Security Audit</span>
                      </span>
                      <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-bold tabular-nums shrink-0 ${activeTheme.accentPillClass}`}>
                        5/5 Safe
                      </span>
                    </button>
                  )}

                  {(onOpenSettings || onTriggerSos || onSignOut) && (
                    <div className={`pt-1 mt-1 border-t ${activeTheme.dropdownBorderClass} space-y-1.5`}>
                      {onOpenSettings && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenSettings('general');
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl ${activeTheme.dropdownItemHoverClass} text-left text-xs sm:text-sm font-semibold ${activeTheme.dropdownItemTextClass} flex items-center justify-between gap-2 transition-colors`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Settings className={`w-4 h-4 ${activeTheme.headerAccentTextClass} shrink-0`} />
                            <span className="truncate">Settings</span>
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {activeSosCount > 0 ? (
                              <span className="px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-mono font-bold tabular-nums">
                                {activeSosCount} SOS
                              </span>
                            ) : (
                              <span className={`text-[11px] font-normal ${activeTheme.topHeaderSubtextClass}`}>
                                General &amp; SOS
                              </span>
                            )}
                            <ChevronRight className={`w-4 h-4 ${activeTheme.topHeaderSubtextClass}`} />
                          </span>
                        </button>
                      )}

                      {onTriggerSos && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onTriggerSos();
                          }}
                          aria-label={
                            hasOwnActiveSos
                              ? 'Open your active SOS Emergency screen'
                              : 'SOS Emergency (opens confirmation dialog)'
                          }
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white text-left text-xs sm:text-sm font-bold flex items-center justify-between gap-2 shadow-xs transition-all"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span className="truncate">SOS Emergency</span>
                          </span>
                          <span className="text-[10px] font-semibold bg-white/20 px-2 py-0.5 rounded-md shrink-0">
                            {hasOwnActiveSos ? 'Active · Open' : 'Tap to Open'}
                          </span>
                        </button>
                      )}

                      {onSignOut && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onSignOut();
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-medium flex items-center gap-2.5 transition-colors ${
                            activeTheme.isDark
                              ? 'hover:bg-red-500/15 text-red-400'
                              : 'hover:bg-red-50 text-red-700'
                          }`}
                        >
                          <LogOut className="w-4 h-4 shrink-0" />
                          <span>Sign Out</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenSafetyShield}
          aria-label="Open Safety Shield and Verification Center"
          title="Safety Shield"
          className={`relative min-h-[44px] min-w-[40px] sm:min-w-[44px] flex items-center justify-center rounded-xl ${activeTheme.topHeaderBtnHoverClass} active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D]`}
        >
          <ShieldCheck className="w-5 h-5" />
          {verificationBadgeCount > 0 && (
            <span className="absolute top-1.5 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#B48327] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
              {verificationBadgeCount}
            </span>
          )}
        </button>

        <div
          className={`hidden sm:inline-flex px-2.5 py-1 rounded-md border text-[11px] font-semibold tracking-wider whitespace-nowrap shrink-0 select-none ${activeTheme.accentPillClass}`}
        >
          SADDAM FAMILY
        </div>
      </div>
    </header>
  );
};
