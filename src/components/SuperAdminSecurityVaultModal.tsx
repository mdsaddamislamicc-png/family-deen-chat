import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  FamilyProfile,
  isSuperAdminMenuAuthorized,
  SecurityBlockedTargetRecord,
  SecurityIntrusionEventType,
  SecurityIntrusionLogRecord,
  SecurityIntrusionSeverity,
  SuperAdminDualSecretHashes,
  supabase,
  SUPABASE_SECURITY_VAULT_SQL,
} from '../lib/supabase';
import {
  hashVaultSecretWithSalt,
  isValidVaultSecret,
  logSecurityIntrusionEvent,
  VAULT_SECRET_MIN_LENGTH,
  verifyVaultSecretHash,
} from '../lib/securityVault';
import { useBackHandler } from '../lib/backNavigation';

interface SuperAdminSecurityVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FamilyProfile | null;
  logs: SecurityIntrusionLogRecord[];
  blockedTargets: SecurityBlockedTargetRecord[];
  tableMissing: boolean;
  emergencyKillSwitchActive: boolean;
  secretHashes: SuperAdminDualSecretHashes;
  isCurrentDeviceUntrusted?: boolean;
  gateUnlockExpiresAt?: number | null;
  onSaveDualSecretHashes: (hashes: {
    secret1Hash: string;
    secret2Hash: string;
  }) => Promise<{
    ok: boolean;
    tableMissing: boolean;
    error?: string;
  }>;
  onLockAppAndVaultNow?: () => void;
  onTrustCurrentDevice?: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onToggleBlockTarget: (params: {
    ipAddress: string | null;
    deviceId: string | null;
    block: boolean;
    reason?: string;
  }) => Promise<void>;
  onForceLogoutDevice?: (
    deviceId: string,
    userId?: string | null
  ) => Promise<void>;
  onToggleKillSwitch: (nextEnabled: boolean) => Promise<void>;
  onClearLogs: () => Promise<void>;
}

type VaultFilter =
  | 'all'
  | 'devices_clones'
  | 'logins'
  | 'tamper'
  | 'injection_spam'
  | 'blocked';

function getEventBadgeInfo(eventType: SecurityIntrusionEventType): {
  label: string;
  className: string;
} {
  switch (eventType) {
    case 'super_admin_login_trap_triggered':
      return {
        label: 'Stealth Trap Triggered (3 Failed Attempts)',
        className: 'bg-red-100 text-red-900 border-red-300',
      };
    case 'super_admin_new_device':
      return {
        label: 'Super Admin New Device Alert',
        className: 'bg-red-100 text-red-900 border-red-300',
      };
    case 'device_clone_blocked':
      return {
        label: 'Anti-Clone Signup Blocked',
        className: 'bg-red-100 text-red-900 border-red-300',
      };
    case 'multi_device_login':
      return {
        label: 'Multi-Device / New Device Login',
        className: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    case 'brute_force_lockout':
      return {
        label: '30m Brute-Force Lockout',
        className: 'bg-red-100 text-red-800 border-red-200',
      };
    case 'wrong_password':
      return {
        label: 'Wrong Password Attempt',
        className: 'bg-amber-100 text-amber-800 border-amber-200',
      };
    case 'unauthorized_admin_access':
      return {
        label: 'Unauthorized Admin Access',
        className: 'bg-red-100 text-red-800 border-red-200',
      };
    case 'blocked_user_tamper':
      return {
        label: 'Blocked User Tamper',
        className: 'bg-orange-100 text-orange-800 border-orange-200',
      };
    case 'xss_injection_attempt':
      return {
        label: 'XSS / Injection Payload',
        className: 'bg-red-100 text-red-900 border-red-300',
      };
    case 'rapid_spam_request':
      return {
        label: 'Rapid Spam / Flood',
        className: 'bg-amber-100 text-amber-800 border-amber-200',
      };
    case 'blocked_ip_device_rejected':
      return {
        label: 'Blocked IP/Device Rejected',
        className: 'bg-slate-100 text-slate-800 border-slate-300',
      };
    case 'video_call_capture_attempt':
      return {
        label: 'Video Call Screenshot / Record Attempt',
        className: 'bg-red-100 text-red-900 border-red-300',
      };
    default:
      return {
        label: 'Security Alert',
        className: 'bg-slate-100 text-slate-800 border-slate-200',
      };
  }
}

function getSeverityBadgeClass(severity: SecurityIntrusionSeverity): string {
  switch (severity) {
    case 'critical':
      return 'bg-red-600 text-white';
    case 'high':
      return 'bg-orange-600 text-white';
    case 'medium':
      return 'bg-amber-500 text-white';
    default:
      return 'bg-slate-600 text-white';
  }
}

export const SuperAdminSecurityVaultModal: React.FC<
  SuperAdminSecurityVaultModalProps
> = ({
  isOpen,
  onClose,
  currentUser,
  logs,
  blockedTargets,
  tableMissing,
  emergencyKillSwitchActive,
  secretHashes,
  isCurrentDeviceUntrusted = false,
  gateUnlockExpiresAt = null,
  onSaveDualSecretHashes,
  onLockAppAndVaultNow,
  onTrustCurrentDevice,
  onRefresh,
  onToggleBlockTarget,
  onForceLogoutDevice,
  onToggleKillSwitch,
  onClearLogs,
}) => {
  const [filter, setFilter] = useState<VaultFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  // Dual-Secret Stealth Gatekeeper setup / rotation UI state
  const [secretFormOpen, setSecretFormOpen] = useState(false);
  const [currentSecret1Input, setCurrentSecret1Input] = useState('');
  const [currentSecret2Input, setCurrentSecret2Input] = useState('');
  const [newSecret1Input, setNewSecret1Input] = useState('');
  const [newSecret2Input, setNewSecret2Input] = useState('');
  const [showCurrentSecret1, setShowCurrentSecret1] = useState(false);
  const [showCurrentSecret2, setShowCurrentSecret2] = useState(false);
  const [showNewSecret1, setShowNewSecret1] = useState(false);
  const [showNewSecret2, setShowNewSecret2] = useState(false);
  const [secretError, setSecretError] = useState<string | null>(null);
  const [secretSuccessMsg, setSecretSuccessMsg] = useState<string | null>(null);
  const [savingSecrets, setSavingSecrets] = useState(false);
  const [trustingDevice, setTrustingDevice] = useState(false);

  // Kill Switch 2-step Password + CONFIRM UI state
  const [killSwitchVerifyOpen, setKillSwitchVerifyOpen] = useState(false);
  const [killConfirmInput, setKillConfirmInput] = useState('');
  const [killPasswordInput, setKillPasswordInput] = useState('');
  const [showKillPassword, setShowKillPassword] = useState(false);
  const [killVerifyError, setKillVerifyError] = useState<string | null>(null);
  const [togglingKillSwitch, setTogglingKillSwitch] = useState(false);

  // Clear logs inline confirmation
  const [confirmingClearLogs, setConfirmingClearLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  useBackHandler(
    isOpen && killSwitchVerifyOpen && !togglingKillSwitch,
    () => {
      setKillSwitchVerifyOpen(false);
      setKillVerifyError(null);
    },
    30
  );
  useBackHandler(
    isOpen && secretFormOpen && !savingSecrets,
    () => {
      setSecretFormOpen(false);
      setSecretError(null);
    },
    20
  );
  useBackHandler(
    isOpen && confirmingClearLogs && !clearingLogs,
    () => setConfirmingClearLogs(false),
    15
  );

  const isTargetBlocked = useMemo(() => {
    const blockedIpSet = new Set(
      blockedTargets
        .filter((t) => t.target_type === 'ip')
        .map((t) => t.target_value)
    );
    const blockedDeviceSet = new Set(
      blockedTargets
        .filter((t) => t.target_type === 'device')
        .map((t) => t.target_value)
    );
    return (ip: string | null, deviceId: string | null) =>
      Boolean(
        (ip && blockedIpSet.has(ip)) ||
          (deviceId && blockedDeviceSet.has(deviceId))
      );
  }, [blockedTargets]);

  const filteredLogs = useMemo(() => {
    if (filter === 'blocked') return [];
    return logs.filter((item) => {
      if (filter === 'devices_clones') {
        return (
          item.event_type === 'super_admin_login_trap_triggered' ||
          item.event_type === 'super_admin_new_device' ||
          item.event_type === 'device_clone_blocked' ||
          item.event_type === 'multi_device_login'
        );
      }
      if (filter === 'logins') {
        return (
          item.event_type === 'wrong_password' ||
          item.event_type === 'brute_force_lockout'
        );
      }
      if (filter === 'tamper') {
        return (
          item.event_type === 'unauthorized_admin_access' ||
          item.event_type === 'blocked_user_tamper' ||
          item.event_type === 'blocked_ip_device_rejected' ||
          item.event_type === 'video_call_capture_attempt'
        );
      }
      if (filter === 'injection_spam') {
        return (
          item.event_type === 'xss_injection_attempt' ||
          item.event_type === 'rapid_spam_request'
        );
      }
      return true;
    });
  }, [logs, filter]);

  const criticalOrHighCount = useMemo(
    () =>
      logs.filter((l) => l.severity === 'critical' || l.severity === 'high')
        .length,
    [logs]
  );

  // Strictly inaccessible unless authenticated Super Admin
  if (!isOpen || !isSuperAdminMenuAuthorized(currentUser) || !currentUser) {
    return null;
  }

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SECURITY_VAULT_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleConfirmKillSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    setKillVerifyError(null);

    if (killConfirmInput.trim() !== 'CONFIRM') {
      setKillVerifyError('Please type exact uppercase CONFIRM to proceed.');
      return;
    }
    if (!killPasswordInput) {
      setKillVerifyError('Please enter your Super Admin login password.');
      return;
    }
    if (!currentUser.email) {
      setKillVerifyError('Super Admin email missing from active session.');
      return;
    }

    setTogglingKillSwitch(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: currentUser.email,
        password: killPasswordInput,
      });

      if (authErr) {
        void logSecurityIntrusionEvent({
          eventType: 'wrong_password',
          severity: 'high',
          attemptedEmail: currentUser.email,
          actorUserId: currentUser.id,
          details:
            'Failed Super Admin password verification while attempting to toggle Emergency Kill Switch.',
        });
        setKillVerifyError(
          'Incorrect Super Admin password. Verification denied and event logged.'
        );
        return;
      }

      await onToggleKillSwitch(!emergencyKillSwitchActive);
      setKillSwitchVerifyOpen(false);
      setKillConfirmInput('');
      setKillPasswordInput('');
      setKillVerifyError(null);
    } catch (err) {
      setKillVerifyError(
        err instanceof Error
          ? err.message
          : 'Unable to update Emergency Kill Switch right now.'
      );
    } finally {
      setTogglingKillSwitch(false);
    }
  };

  const hasDualSecrets = Boolean(
    secretHashes.secret1Hash && secretHashes.secret2Hash
  );

  const handleSaveDualSecrets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecretError(null);
    setSecretSuccessMsg(null);

    if (hasDualSecrets) {
      if (!currentSecret1Input.trim() || !currentSecret2Input.trim()) {
        setSecretError(
          'Please enter both your current Vault Secret 1 and Vault Secret 2.'
        );
        return;
      }
      const [match1, match2] = await Promise.all([
        verifyVaultSecretHash(currentSecret1Input, secretHashes.secret1Hash),
        verifyVaultSecretHash(currentSecret2Input, secretHashes.secret2Hash),
      ]);
      if (!match1 || !match2) {
        void logSecurityIntrusionEvent({
          eventType: 'unauthorized_admin_access',
          severity: 'high',
          attemptedEmail: currentUser.email,
          actorUserId: currentUser.id,
          details:
            'Incorrect current Vault Secret 1 or Vault Secret 2 entered while attempting to rotate Dual-Password Gatekeeper inside Security Vault.',
        });
        setSecretError(
          'Current Vault Secret 1 or Vault Secret 2 is incorrect.'
        );
        return;
      }
    }

    if (!isValidVaultSecret(newSecret1Input)) {
      setSecretError(
        `Vault Secret 1 must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`
      );
      return;
    }
    if (!isValidVaultSecret(newSecret2Input)) {
      setSecretError(
        `Vault Secret 2 must be at least ${VAULT_SECRET_MIN_LENGTH} characters.`
      );
      return;
    }
    if (newSecret1Input.trim() === newSecret2Input.trim()) {
      setSecretError(
        'Vault Secret 1 and Vault Secret 2 MUST be two different passwords so the stealth trap cannot be bypassed.'
      );
      return;
    }

    setSavingSecrets(true);
    try {
      const [secret1Hash, secret2Hash] = await Promise.all([
        hashVaultSecretWithSalt(newSecret1Input),
        hashVaultSecretWithSalt(newSecret2Input),
      ]);
      const saveRes = await onSaveDualSecretHashes({
        secret1Hash,
        secret2Hash,
      });
      setCurrentSecret1Input('');
      setCurrentSecret2Input('');
      setNewSecret1Input('');
      setNewSecret2Input('');
      setShowCurrentSecret1(false);
      setShowCurrentSecret2(false);
      setShowNewSecret1(false);
      setShowNewSecret2(false);
      setSecretFormOpen(false);
      if (!saveRes.ok && saveRes.tableMissing) {
        setSecretSuccessMsg(
          'Dual Vault Secrets active on this device. Run Security Vault SQL in Supabase to sync across all devices.'
        );
      } else if (!saveRes.ok && saveRes.error) {
        setSecretError(saveRes.error);
      } else {
        setSecretSuccessMsg(
          'Stealth Dual-Password Gatekeeper saved securely (salted SHA-256 hashes, 72-hour trusted session).'
        );
      }
    } catch (err) {
      setSecretError(
        err instanceof Error
          ? err.message
          : 'Unable to save Dual Vault Passwords.'
      );
    } finally {
      setSavingSecrets(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-vault-title"
      className="fixed inset-0 z-[90] bg-[#0F2419]/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-4xl bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E2EBE4] bg-[#0F2419] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0 shadow-xs">
              <ShieldAlert className="w-5 h-5 text-[#FDE68A]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="security-vault-title"
                  className="font-serif text-lg sm:text-xl font-semibold truncate"
                >
                  Super Admin Security &amp; Anti-Hacking Vault
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white/15 text-[#FDE68A] text-[10px] font-semibold tracking-wide">
                  SECRET CRESCENT VAULT
                </span>
              </div>
              <p className="text-xs text-emerald-100/80 truncate">
                {currentUser.email} · Live Intruder IP/Device Tracking &amp; Emergency Kill Switch
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setRefreshing(false);
                }
              }}
              aria-label="Refresh security logs"
              title="Refresh logs & blocked targets"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Security Vault"
              className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/15 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#FAFBF9]">
          {/* SQL Migration Notice if tables missing */}
          {tableMissing && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-amber-950">
                      Run Security Vault SQL in Supabase to enable cloud persistence
                    </p>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      Events detected on this device are currently buffered locally. Run the Security Vault SQL snippet in your Supabase SQL Editor to store intrusion IP logs, blocked targets, and the global Emergency Kill Switch in the database.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied Security Vault SQL
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Security Vault SQL
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl border border-[#E2EBE4] bg-white p-3">
              <p className="text-[11px] text-[#4A6355]">Intrusion Logs</p>
              <p className="text-lg font-bold text-[#0F2419] font-mono tabular-nums">
                {logs.length}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E2EBE4] bg-white p-3">
              <p className="text-[11px] text-[#4A6355]">High / Critical</p>
              <p
                className={`text-lg font-bold font-mono tabular-nums ${
                  criticalOrHighCount > 0 ? 'text-red-700' : 'text-[#0F2419]'
                }`}
              >
                {criticalOrHighCount}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E2EBE4] bg-white p-3">
              <p className="text-[11px] text-[#4A6355]">Blocked IPs &amp; Devices</p>
              <p className="text-lg font-bold text-[#0F2419] font-mono tabular-nums">
                {blockedTargets.length}
              </p>
            </div>
            <div
              className={`rounded-2xl border p-3 ${
                emergencyKillSwitchActive
                  ? 'border-red-300 bg-red-50'
                  : 'border-[#E2EBE4] bg-white'
              }`}
            >
              <p className="text-[11px] text-[#4A6355]">Emergency Kill Switch</p>
              <p
                className={`text-sm font-bold mt-1 ${
                  emergencyKillSwitchActive ? 'text-red-700' : 'text-[#15803D]'
                }`}
              >
                {emergencyKillSwitchActive ? 'LOCKDOWN ACTIVE' : 'Operational'}
              </p>
            </div>
          </div>

          {/* Super Admin Self-Protection: Full-App Stealth Dual-Password Gatekeeper */}
          <section
            aria-label="Stealth Dual-Password Gatekeeper"
            className={`rounded-2xl border p-4 space-y-3 ${
              !hasDualSecrets
                ? 'border-amber-300 bg-amber-50/80'
                : 'border-[#E2EBE4] bg-white'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    hasDualSecrets
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-[#0F2419]">
                      Stealth Dual-Password Gatekeeper
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                        hasDualSecrets
                          ? 'bg-[#DCFCE7] text-[#14532D]'
                          : 'bg-amber-200 text-amber-950'
                      }`}
                    >
                      {hasDualSecrets ? 'GATE ACTIVE (SHA-256)' : 'NOT SET YET'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                        isCurrentDeviceUntrusted
                          ? 'bg-red-100 text-red-800'
                          : 'bg-[#F2F6F3] text-[#14532D]'
                      }`}
                    >
                      {isCurrentDeviceUntrusted
                        ? 'Current Device: Untrusted'
                        : 'Current Device: Trusted'}
                    </span>
                    {hasDualSecrets && gateUnlockExpiresAt && gateUnlockExpiresAt > Date.now() && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#14532D] text-[10px] font-semibold">
                        Trusted until{' '}
                        {new Date(gateUnlockExpiresAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#4A6355] leading-relaxed">
                    Set TWO separate secret passwords (<span className="font-mono font-semibold">vault_secret_1</span> &amp; <span className="font-mono font-semibold">vault_secret_2</span>). On any new device or after 72 hours, the entire app (chats, SOS, Admin &amp; Vault) is hidden behind a disguised &ldquo;New Password / Confirm Password&rdquo; screen — 3 wrong attempts trigger a critical trap alert and 30-minute lock.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isCurrentDeviceUntrusted && onTrustCurrentDevice && (
                  <button
                    type="button"
                    disabled={trustingDevice}
                    onClick={async () => {
                      setTrustingDevice(true);
                      try {
                        await onTrustCurrentDevice();
                      } finally {
                        setTrustingDevice(false);
                      }
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#DCFCE7] text-[#14532D] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {trustingDevice ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    <span>Trust This Device</span>
                  </button>
                )}

                {hasDualSecrets && onLockAppAndVaultNow && (
                  <button
                    type="button"
                    onClick={onLockAppAndVaultNow}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock App &amp; Vault Now</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSecretFormOpen((v) => !v);
                    setSecretError(null);
                    setSecretSuccessMsg(null);
                    setCurrentSecret1Input('');
                    setCurrentSecret2Input('');
                    setNewSecret1Input('');
                    setNewSecret2Input('');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {hasDualSecrets
                      ? 'Update Dual Passwords'
                      : 'Set Dual Vault Passwords'}
                  </span>
                </button>
              </div>
            </div>

            {secretSuccessMsg && (
              <div className="rounded-xl border border-[#15803D]/30 bg-[#DCFCE7]/60 px-3 py-2 text-xs text-[#14532D] font-medium flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{secretSuccessMsg}</span>
              </div>
            )}

            {secretFormOpen && (
              <form
                onSubmit={handleSaveDualSecrets}
                className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-3"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#0F2419]">
                    {hasDualSecrets
                      ? 'Rotate Vault Secret 1 & Vault Secret 2'
                      : 'Configure Secret Passwords (Must Be Different)'}
                  </p>
                  <p className="text-[11px] text-[#4A6355]">
                    At unlock time: <span className="font-semibold">Vault Secret 1</span> goes into the disguised &ldquo;New Password&rdquo; box, and <span className="font-semibold">Vault Secret 2</span> goes into the &ldquo;Confirm Password&rdquo; box.
                  </p>
                </div>

                {hasDualSecrets && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="sa-current-secret-1"
                        className="block text-[11px] font-medium text-[#4A6355] mb-1"
                      >
                        Current Vault Secret 1
                      </label>
                      <div className="relative">
                        <input
                          id="sa-current-secret-1"
                          type={showCurrentSecret1 ? 'text' : 'password'}
                          autoComplete="off"
                          value={currentSecret1Input}
                          onChange={(e) => setCurrentSecret1Input(e.target.value)}
                          placeholder="Current Secret 1"
                          className="w-full min-h-[42px] px-3 pr-10 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentSecret1((v) => !v)}
                          aria-label={
                            showCurrentSecret1
                              ? 'Hide Current Vault Secret 1'
                              : 'Show Current Vault Secret 1'
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#4A6355] hover:text-[#0F2419] p-1"
                        >
                          {showCurrentSecret1 ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="sa-current-secret-2"
                        className="block text-[11px] font-medium text-[#4A6355] mb-1"
                      >
                        Current Vault Secret 2
                      </label>
                      <div className="relative">
                        <input
                          id="sa-current-secret-2"
                          type={showCurrentSecret2 ? 'text' : 'password'}
                          autoComplete="off"
                          value={currentSecret2Input}
                          onChange={(e) => setCurrentSecret2Input(e.target.value)}
                          placeholder="Current Secret 2"
                          className="w-full min-h-[42px] px-3 pr-10 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentSecret2((v) => !v)}
                          aria-label={
                            showCurrentSecret2
                              ? 'Hide Current Vault Secret 2'
                              : 'Show Current Vault Secret 2'
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#4A6355] hover:text-[#0F2419] p-1"
                        >
                          {showCurrentSecret2 ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="sa-new-secret-1"
                      className="block text-[11px] font-medium text-[#4A6355] mb-1"
                    >
                      New Vault Secret 1 (Box 1: &ldquo;New Password&rdquo;)
                    </label>
                    <div className="relative">
                      <input
                        id="sa-new-secret-1"
                        type={showNewSecret1 ? 'text' : 'password'}
                        autoComplete="off"
                        minLength={VAULT_SECRET_MIN_LENGTH}
                        value={newSecret1Input}
                        onChange={(e) => setNewSecret1Input(e.target.value)}
                        placeholder={`At least ${VAULT_SECRET_MIN_LENGTH} chars`}
                        className="w-full min-h-[42px] px-3 pr-10 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewSecret1((v) => !v)}
                        aria-label={
                          showNewSecret1
                            ? 'Hide New Vault Secret 1'
                            : 'Show New Vault Secret 1'
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#4A6355] hover:text-[#0F2419] p-1"
                      >
                        {showNewSecret1 ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="sa-new-secret-2"
                      className="block text-[11px] font-medium text-[#4A6355] mb-1"
                    >
                      New Vault Secret 2 (Box 2: &ldquo;Confirm Password&rdquo;)
                    </label>
                    <div className="relative">
                      <input
                        id="sa-new-secret-2"
                        type={showNewSecret2 ? 'text' : 'password'}
                        autoComplete="off"
                        minLength={VAULT_SECRET_MIN_LENGTH}
                        value={newSecret2Input}
                        onChange={(e) => setNewSecret2Input(e.target.value)}
                        placeholder={`Different from Secret 1 (${VAULT_SECRET_MIN_LENGTH}+ chars)`}
                        className="w-full min-h-[42px] px-3 pr-10 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewSecret2((v) => !v)}
                        aria-label={
                          showNewSecret2
                            ? 'Hide New Vault Secret 2'
                            : 'Show New Vault Secret 2'
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#4A6355] hover:text-[#0F2419] p-1"
                      >
                        {showNewSecret2 ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {secretError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{secretError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingSecrets}
                    onClick={() => {
                      setSecretFormOpen(false);
                      setSecretError(null);
                    }}
                    className="min-h-[38px] px-4 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      savingSecrets ||
                      !isValidVaultSecret(newSecret1Input) ||
                      !isValidVaultSecret(newSecret2Input) ||
                      (hasDualSecrets &&
                        (!currentSecret1Input.trim() ||
                          !currentSecret2Input.trim()))
                    }
                    className="min-h-[38px] px-4 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {savingSecrets ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Hashing &amp; Saving...
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Save Dual Passwords
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Password-Protected Emergency Kill Switch Panel */}
          <section
            aria-label="Emergency Kill Switch"
            className={`rounded-2xl border p-4 space-y-3 ${
              emergencyKillSwitchActive
                ? 'border-red-300 bg-red-50/90'
                : 'border-[#E2EBE4] bg-white'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    emergencyKillSwitchActive
                      ? 'bg-red-600 text-white'
                      : 'bg-[#F2F6F3] text-[#15803D]'
                  }`}
                >
                  <Power className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-[#0F2419]">
                      Emergency Kill Switch
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                        emergencyKillSwitchActive
                          ? 'bg-red-600 text-white'
                          : 'bg-[#DCFCE7] text-[#14532D]'
                      }`}
                    >
                      {emergencyKillSwitchActive
                        ? 'ACTIVE — ALL CHATS & CALLS FROZEN'
                        : 'APP OPERATIONAL'}
                    </span>
                  </div>
                  <p className="text-xs text-[#4A6355] leading-relaxed">
                    Immediately locks all messaging, voice notes, photo/PDF sharing, chat requests, and voice/video calls across every member device while keeping SOS safety &amp; Super Admin controls online. Protected by your Super Admin password and <span className="font-mono font-semibold">CONFIRM</span> verification.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setKillSwitchVerifyOpen((v) => !v);
                  setKillVerifyError(null);
                  setKillConfirmInput('');
                  setKillPasswordInput('');
                }}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shrink-0 transition-colors ${
                  emergencyKillSwitchActive
                    ? 'bg-[#15803D] hover:bg-[#14532D] text-white'
                    : 'bg-red-600 hover:bg-red-700 text-white'
                }`}
              >
                {emergencyKillSwitchActive ? (
                  <>
                    <Unlock className="w-4 h-4" />
                    <span>Restore App Access</span>
                  </>
                ) : (
                  <>
                    <ShieldOff className="w-4 h-4" />
                    <span>Activate Kill Switch</span>
                  </>
                )}
              </button>
            </div>

            {killSwitchVerifyOpen && (
              <form
                onSubmit={handleConfirmKillSwitch}
                className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-3"
              >
                <p className="text-xs font-semibold text-[#0F2419] flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#15803D]" />
                  <span>
                    {emergencyKillSwitchActive
                      ? 'Verify Super Admin password to RESTORE messaging & calls:'
                      : 'Verify Super Admin password to FREEZE all messaging, calls & uploads:'}
                  </span>
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="kill-switch-confirm-text"
                      className="block text-[11px] font-medium text-[#4A6355] mb-1"
                    >
                      Type <span className="font-mono font-bold">CONFIRM</span>
                    </label>
                    <input
                      id="kill-switch-confirm-text"
                      type="text"
                      autoComplete="off"
                      value={killConfirmInput}
                      onChange={(e) => setKillConfirmInput(e.target.value)}
                      placeholder="CONFIRM"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#E2EBE4] bg-white font-mono text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="kill-switch-password"
                      className="block text-[11px] font-medium text-[#4A6355] mb-1"
                    >
                      Super Admin Login Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="kill-switch-password"
                        type={showKillPassword ? 'text' : 'password'}
                        value={killPasswordInput}
                        onChange={(e) => setKillPasswordInput(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full min-h-[42px] pl-9 pr-10 rounded-xl border border-[#E2EBE4] bg-white text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKillPassword((v) => !v)}
                        aria-label={
                          showKillPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4A6355] hover:text-[#0F2419] p-1"
                      >
                        {showKillPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {killVerifyError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{killVerifyError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={togglingKillSwitch}
                    onClick={() => {
                      setKillSwitchVerifyOpen(false);
                      setKillConfirmInput('');
                      setKillPasswordInput('');
                      setKillVerifyError(null);
                    }}
                    className="min-h-[40px] px-4 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#4A6355]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      togglingKillSwitch ||
                      killConfirmInput.trim() !== 'CONFIRM' ||
                      !killPasswordInput
                    }
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed ${
                      emergencyKillSwitchActive
                        ? 'bg-[#15803D] hover:bg-[#14532D]'
                        : 'bg-red-600 hover:bg-red-700'
                    }`}
                  >
                    {togglingKillSwitch ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Verifying...
                      </>
                    ) : emergencyKillSwitchActive ? (
                      'Verify & Restore App'
                    ) : (
                      'Verify & Activate Kill Switch'
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Filter Bar & Clear Logs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All Attempts (${logs.length})` },
                  { id: 'devices_clones', label: 'Devices, Traps & Clones' },
                  { id: 'logins', label: 'Logins & Lockouts' },
                  { id: 'tamper', label: 'Admin / Blocked Tamper' },
                  { id: 'injection_spam', label: 'XSS & Spam' },
                  {
                    id: 'blocked',
                    label: `Blocked IPs/Devices (${blockedTargets.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-[#0F2419] text-white'
                      : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:bg-[#F2F6F3]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {logs.length > 0 && filter !== 'blocked' && (
              <div className="flex items-center gap-2">
                {confirmingClearLogs ? (
                  <>
                    <button
                      type="button"
                      disabled={clearingLogs}
                      onClick={async () => {
                        setClearingLogs(true);
                        try {
                          await onClearLogs();
                          setConfirmingClearLogs(false);
                        } finally {
                          setClearingLogs(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {clearingLogs ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Confirm Clear All
                    </button>
                    <button
                      type="button"
                      disabled={clearingLogs}
                      onClick={() => setConfirmingClearLogs(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white text-xs font-semibold text-[#4A6355]"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingClearLogs(true)}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-red-50 hover:text-red-700 text-xs font-semibold text-[#4A6355] flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Logs</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Blocked IPs & Devices View */}
          {filter === 'blocked' ? (
            <div className="space-y-2.5">
              {blockedTargets.length === 0 ? (
                <div className="rounded-2xl border border-[#E2EBE4] bg-white p-8 text-center space-y-2">
                  <ShieldCheck className="w-8 h-8 text-[#15803D] mx-auto" />
                  <p className="text-sm font-semibold text-[#0F2419]">
                    No IPs or Devices Currently Blocked
                  </p>
                  <p className="text-xs text-[#4A6355]">
                    Use the one-click Block IP / Device button on any intrusion attempt to lock out an attacker immediately.
                  </p>
                </div>
              ) : (
                blockedTargets.map((target) => {
                  const rowKey = `target-${target.id}`;
                  const isBusy = busyRowKey === rowKey;
                  return (
                    <div
                      key={target.id}
                      className="rounded-2xl border border-red-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 text-[11px] font-bold uppercase">
                            {target.target_type === 'ip'
                              ? 'Blocked IP'
                              : 'Blocked Device'}
                          </span>
                          <span className="font-mono text-sm font-bold text-[#0F2419] break-all">
                            {target.target_value}
                          </span>
                        </div>
                        {target.reason && (
                          <p className="text-xs text-[#4A6355]">
                            {target.reason}
                          </p>
                        )}
                        <p className="text-[11px] text-[#4A6355]">
                          Blocked on{' '}
                          {new Date(target.created_at).toLocaleString()}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyRowKey(rowKey);
                          try {
                            await onToggleBlockTarget({
                              ipAddress:
                                target.target_type === 'ip'
                                  ? target.target_value
                                  : null,
                              deviceId:
                                target.target_type === 'device'
                                  ? target.target_value
                                  : null,
                              block: false,
                            });
                          } finally {
                            setBusyRowKey(null);
                          }
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#DCFCE7] text-[#14532D] text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                        <span>Unblock</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="rounded-2xl border border-[#E2EBE4] bg-white p-8 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-[#15803D] mx-auto" />
              <p className="text-sm font-semibold text-[#0F2419]">
                No Intrusion or Hacking Attempts Recorded
              </p>
              <p className="text-xs text-[#4A6355]">
                Wrong passwords (3+ failures &amp; 30m auto-lockouts), unauthorized Super Admin route probes, XSS/SQL injection attempts, and rapid spam floods will appear here with IP, city/ISP, and device model.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => {
                const badge = getEventBadgeInfo(log.event_type);
                const currentlyBlocked =
                  log.is_ip_blocked ||
                  isTargetBlocked(log.ip_address, log.device_id);
                const canToggleBlock = Boolean(
                  log.ip_address || log.device_id
                );
                const isBusy = busyRowKey === log.id;
                const locationText =
                  [log.city, log.region, log.country]
                    .filter(Boolean)
                    .join(', ') || 'Location unavailable';

                return (
                  <div
                    key={log.id}
                    className={`rounded-2xl border p-4 bg-white space-y-2.5 ${
                      currentlyBlocked
                        ? 'border-red-300 bg-red-50/30'
                        : 'border-[#E2EBE4]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${getSeverityBadgeClass(
                              log.severity
                            )}`}
                          >
                            {log.severity}
                          </span>
                          {currentlyBlocked && (
                            <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-bold uppercase">
                              IP / Device Blocked
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm font-medium text-[#0F2419] leading-snug">
                          {log.details}
                        </p>
                        {log.attempted_email && (
                          <p className="text-xs text-[#4A6355]">
                            Target Email:{' '}
                            <span className="font-mono font-semibold text-[#0F2419]">
                              {log.attempted_email}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {log.event_type === 'multi_device_login' &&
                          log.device_id &&
                          onForceLogoutDevice && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyRowKey(`logout-${log.id}`);
                                try {
                                  await onForceLogoutDevice(
                                    log.device_id!,
                                    log.actor_user_id
                                  );
                                } finally {
                                  setBusyRowKey(null);
                                }
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                              {busyRowKey === `logout-${log.id}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <LogOut className="w-3.5 h-3.5" />
                              )}
                              <span>Logout This Device</span>
                            </button>
                          )}

                        {canToggleBlock && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyRowKey(log.id);
                              try {
                                await onToggleBlockTarget({
                                  ipAddress: log.ip_address,
                                  deviceId: log.device_id,
                                  block: !currentlyBlocked,
                                  reason: currentlyBlocked
                                    ? undefined
                                    : `${badge.label}: ${log.details.slice(0, 120)}`,
                                });
                              } finally {
                                setBusyRowKey(null);
                              }
                            }}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                              currentlyBlocked
                                ? 'border border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#DCFCE7] text-[#14532D]'
                                : 'bg-red-600 hover:bg-red-700 text-white'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : currentlyBlocked ? (
                              <Unlock className="w-3.5 h-3.5" />
                            ) : (
                              <Ban className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {currentlyBlocked
                                ? 'Unblock IP / Device'
                                : 'Block IP / Device'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Metadata grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#E2EBE4]/70 text-[11px] text-[#4A6355]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Globe className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                        <span className="truncate">
                          IP:{' '}
                          <span className="font-mono font-semibold text-[#0F2419]">
                            {log.ip_address || 'Unknown'}
                          </span>
                          {log.isp ? ` · ${log.isp}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Laptop className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                        <span className="truncate">
                          {log.device_info || 'Unknown Device'}
                          {log.device_id
                            ? ` (${log.device_id.slice(0, 8)})`
                            : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2 min-w-0">
                        <span className="truncate">{locationText}</span>
                        <span className="font-mono tabular-nums text-[#0F2419] shrink-0">
                          {new Date(log.created_at).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
