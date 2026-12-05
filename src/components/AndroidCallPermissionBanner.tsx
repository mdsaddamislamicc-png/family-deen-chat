import React, { useCallback, useEffect, useState } from 'react';
import {
  BatteryCharging,
  BellRing,
  CheckCircle2,
  Maximize2,
  PhoneIncoming,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import {
  getNativeCallWakePermissions,
  isNativeAndroidApk,
  type NativeCallWakePermissions,
  openNativeAppNotificationSettings,
  openNativeFullScreenIntentSettings,
  registerCapacitorAppStateChange,
  requestNativeIgnoreBatteryOptimizations,
} from '../lib/capacitorBridge';

const DISMISSED_KEY = 'fdc_android_call_wake_prompt_v1';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 4200;

function wasDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function saveDismissedNow(): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

interface AndroidCallPermissionBannerProps {
  /** Only prompt once the family member is logged in & verified */
  enabled: boolean;
  /** Temporarily hides modal during an active call without dismissing */
  paused?: boolean;
}

export const AndroidCallPermissionBanner: React.FC<
  AndroidCallPermissionBannerProps
> = ({ enabled, paused = false }) => {
  const [perms, setPerms] = useState<NativeCallWakePermissions | null>(null);
  const [open, setOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const checkPermissions = useCallback(async (allowAutoOpen: boolean) => {
    if (!isNativeAndroidApk()) return;
    const status = await getNativeCallWakePermissions();
    if (!status) return;
    setPerms(status);

    const needsBattery = !status.ignoringBatteryOptimizations;
    const needsFullScreen = status.sdkInt >= 34 && !status.canUseFullScreenIntent;
    const needsNotif = !status.notificationsEnabled;
    const needsAnything = needsBattery || needsFullScreen || needsNotif;

    if (!needsAnything) {
      setOpen(false);
      return;
    }

    if (allowAutoOpen && !wasDismissedRecently()) {
      setOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled || !isNativeAndroidApk()) return;
    let disposed = false;
    let removeStateListener: (() => void) | null = null;

    const timer = window.setTimeout(() => {
      if (!disposed) {
        void checkPermissions(true);
      }
    }, STARTUP_DELAY_MS);

    void registerCapacitorAppStateChange((isActive) => {
      if (!disposed && isActive) {
        // Re-check immediately when user returns from Android Settings
        void checkPermissions(false);
      }
    }).then((cleanup) => {
      if (disposed) {
        cleanup();
      } else {
        removeStateListener = cleanup;
      }
    });

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      removeStateListener?.();
    };
  }, [enabled, checkPermissions]);

  const handleDismiss = useCallback(() => {
    saveDismissedNow();
    setOpen(false);
  }, []);

  const handleAllowBattery = useCallback(async () => {
    setBusyKey('battery');
    try {
      const res = await requestNativeIgnoreBatteryOptimizations();
      if (res.alreadyGranted) {
        await checkPermissions(false);
      }
    } finally {
      setBusyKey(null);
    }
  }, [checkPermissions]);

  const handleAllowFullScreen = useCallback(async () => {
    setBusyKey('fullscreen');
    try {
      await openNativeFullScreenIntentSettings();
    } finally {
      setBusyKey(null);
    }
  }, []);

  const handleAllowNotifications = useCallback(async () => {
    setBusyKey('notif');
    try {
      await openNativeAppNotificationSettings();
    } finally {
      setBusyKey(null);
    }
  }, []);

  const isVisible = Boolean(enabled && open && perms && !paused);
  useBackHandler(isVisible, handleDismiss, 44);

  if (!isVisible || !perms) return null;

  const needsBattery = !perms.ignoringBatteryOptimizations;
  const needsFullScreen = perms.sdkInt >= 34 && !perms.canUseFullScreenIntent;
  const needsNotif = !perms.notificationsEnabled;

  if (!needsBattery && !needsFullScreen && !needsNotif) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fdc-call-perm-title"
      className="fixed inset-0 z-[91] bg-[#0F2419]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl overflow-hidden">
        <div className="bg-[#15803D] px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <PhoneIncoming className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2
                id="fdc-call-perm-title"
                className="font-serif text-base sm:text-lg font-bold leading-snug"
              >
                Background Call Setup
              </h2>
              <p className="text-[11px] text-emerald-100 leading-tight">
                One-time permission · WhatsApp-style call alerts
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close background call setup"
            className="min-h-[36px] min-w-[36px] -mr-1 -mt-0.5 rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 bg-[#FAFBF9]">
          <p className="text-xs sm:text-sm leading-relaxed text-[#0F2419]">
            App band (swipe/kill) ya screen lock hone par bhi seedha full-screen
            ring aur <span className="font-semibold">Accept / Decline</span>{' '}
            call screen dikhane ke liye ye allow karein:
          </p>

          <div className="space-y-2.5">
            {needsNotif && (
              <div className="rounded-2xl bg-white border border-[#E2EBE4] p-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <BellRing className="w-4 h-4 text-[#15803D] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Call Notifications
                    </p>
                    <p className="text-[11px] text-[#4A6355] leading-snug">
                      Incoming call banner aur ring ke liye zaroori
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyKey === 'notif'}
                  onClick={() => void handleAllowNotifications()}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                >
                  Allow
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-white border border-[#E2EBE4] p-3 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {needsBattery ? (
                  <BatteryCharging className="w-4 h-4 text-[#15803D] mt-0.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0F2419]">
                    Unrestricted Battery
                  </p>
                  <p className="text-[11px] text-[#4A6355] leading-snug">
                    App swipe/band hone par bhi background listener chalu rahe
                  </p>
                </div>
              </div>
              {needsBattery ? (
                <button
                  type="button"
                  disabled={busyKey === 'battery'}
                  onClick={() => void handleAllowBattery()}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                >
                  Allow
                </button>
              ) : (
                <span className="text-[11px] font-semibold text-[#16A34A] shrink-0">
                  Done
                </span>
              )}
            </div>

            {perms.sdkInt >= 34 && (
              <div className="rounded-2xl bg-white border border-[#E2EBE4] p-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {needsFullScreen ? (
                    <Maximize2 className="w-4 h-4 text-[#15803D] mt-0.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Full-Screen Call Alerts
                    </p>
                    <p className="text-[11px] text-[#4A6355] leading-snug">
                      Lock screen par poori WhatsApp-style call screen khole
                    </p>
                  </div>
                </div>
                {needsFullScreen ? (
                  <button
                    type="button"
                    disabled={busyKey === 'fullscreen'}
                    onClick={() => void handleAllowFullScreen()}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                  >
                    Allow
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-[#16A34A] shrink-0">
                    Done
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleDismiss}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355] transition-colors"
            >
              Baad Mein
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
