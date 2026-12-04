import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import {
  FamilyProfile,
  SuperAdminDualSecretHashes,
} from '../lib/supabase';
import {
  clearFailedSuperAdminGateAttempts,
  getSuperAdminGateLockoutState,
  recordFailedSuperAdminGateAttempt,
  verifyVaultSecretHash,
} from '../lib/securityVault';

interface StealthDualPasswordLockScreenProps {
  currentUser: FamilyProfile;
  secretHashes: SuperAdminDualSecretHashes;
  onUnlocked: () => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
}

function formatCountdownSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const StealthDualPasswordLockScreen: React.FC<
  StealthDualPasswordLockScreenProps
> = ({ currentUser, secretHashes, onUnlocked, onSignOut }) => {
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [lockState, setLockState] = useState(() =>
    getSuperAdminGateLockoutState()
  );

  useEffect(() => {
    setLockState(getSuperAdminGateLockoutState());
  }, [currentUser.id]);

  useEffect(() => {
    if (!lockState.isLocked) return;
    const timer = window.setInterval(() => {
      const next = getSuperAdminGateLockoutState();
      setLockState(next);
      if (!next.isLocked) {
        setErrorMsg(null);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockState.isLocked]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const currentLock = getSuperAdminGateLockoutState();
    setLockState(currentLock);
    if (currentLock.isLocked) {
      setErrorMsg(
        `Too many failed attempts. Please wait ${formatCountdownSeconds(currentLock.remainingSeconds)} before trying again.`
      );
      return;
    }

    const box1 = newPasswordInput.trim();
    const box2 = confirmPasswordInput.trim();
    if (!box1 || !box2) {
      setErrorMsg('Please fill in both password fields to continue.');
      return;
    }

    if (!secretHashes.secret1Hash || !secretHashes.secret2Hash) {
      setErrorMsg(
        'Security credentials are temporarily unavailable. Please refresh or sign in again.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const [match1, match2] = await Promise.all([
        verifyVaultSecretHash(box1, secretHashes.secret1Hash),
        verifyVaultSecretHash(box2, secretHashes.secret2Hash),
      ]);

      if (match1 && match2) {
        clearFailedSuperAdminGateAttempts();
        setLockState(getSuperAdminGateLockoutState());
        setNewPasswordInput('');
        setConfirmPasswordInput('');
        setShowNewPassword(false);
        setShowConfirmPassword(false);
        await onUnlocked();
        return;
      }

      const failRes = await recordFailedSuperAdminGateAttempt({
        email: currentUser.email,
        actorUserId: currentUser.id,
        enteredMatchingTrap: box1.length > 0 && box1 === box2,
      });
      setLockState(getSuperAdminGateLockoutState());
      setNewPasswordInput('');
      setConfirmPasswordInput('');

      if (failRes.isLockedNow) {
        setErrorMsg(
          'Maximum verification attempts exceeded. Account access is paused for 30 minutes.'
        );
      } else {
        setErrorMsg(
          `Password confirmation did not match account requirements. ${failRes.remainingAttempts} ${
            failRes.remainingAttempts === 1 ? 'attempt' : 'attempts'
          } remaining.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#FAFBF9] text-[#0F2419] flex flex-col items-center justify-center px-4 pb-4 pt-safe-header">
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#E2EBE4] shadow-xl overflow-hidden">
        {/* Stealth Disguised Header */}
        <div className="bg-[#14532D] px-6 py-5 text-white flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="font-serif text-lg sm:text-xl font-semibold leading-tight">
              Account Security Update
            </h1>
            <p className="text-xs text-[#D1FAE5] truncate">
              {currentUser.email || 'Confirm your account credentials to continue'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] px-4 py-3 text-xs text-[#4A6355] leading-relaxed">
            For your account protection on this session, please confirm your updated account password before loading your profile and messages.
          </div>

          {lockState.isLocked && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 space-y-1"
            >
              <div className="flex items-center gap-2 font-bold text-red-900">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Access Temporarily Paused (30-Minute Cooldown)</span>
              </div>
              <p className="font-mono tabular-nums font-semibold">
                Try again in: {formatCountdownSeconds(lockState.remainingSeconds)}
              </p>
            </div>
          )}

          {errorMsg && !lockState.isLocked && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Disguised Input 1: "New Password" */}
          <div>
            <label
              htmlFor="stealth-new-password"
              className="block text-xs font-semibold text-[#14532D] mb-1.5"
            >
              New Password
            </label>
            <div className="relative">
              <input
                id="stealth-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="off"
                required
                disabled={submitting || lockState.isLocked}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Enter new password"
                className="w-full min-h-[46px] px-3.5 pr-11 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:ring-2 focus:ring-[#15803D] disabled:opacity-50"
              />
              <button
                type="button"
                disabled={lockState.isLocked}
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={
                  showNewPassword ? 'Hide New Password' : 'Show New Password'
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#4A6355] hover:bg-[#F2F6F3] disabled:opacity-40"
              >
                {showNewPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Disguised Input 2: "Confirm Password" */}
          <div>
            <label
              htmlFor="stealth-confirm-password"
              className="block text-xs font-semibold text-[#14532D] mb-1.5"
            >
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="stealth-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="off"
                required
                disabled={submitting || lockState.isLocked}
                value={confirmPasswordInput}
                onChange={(e) => setConfirmPasswordInput(e.target.value)}
                placeholder="Confirm password"
                className="w-full min-h-[46px] px-3.5 pr-11 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:ring-2 focus:ring-[#15803D] disabled:opacity-50"
              />
              <button
                type="button"
                disabled={lockState.isLocked}
                onClick={() => setShowConfirmPassword((v) => !v)}
                aria-label={
                  showConfirmPassword
                    ? 'Hide Confirm Password'
                    : 'Show Confirm Password'
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#4A6355] hover:bg-[#F2F6F3] disabled:opacity-40"
              >
                {showConfirmPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              lockState.isLocked ||
              !newPasswordInput.trim() ||
              !confirmPasswordInput.trim()
            }
            className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>Save &amp; Unlock Account</span>
            )}
          </button>

          <div className="pt-2 border-t border-[#E2EBE4] flex items-center justify-center">
            <button
              type="button"
              disabled={signingOut || submitting}
              onClick={async () => {
                setSigningOut(true);
                try {
                  await onSignOut();
                } finally {
                  setSigningOut(false);
                }
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-[#4A6355] hover:text-[#0F2419] hover:bg-[#F2F6F3] flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {signingOut ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              <span>Sign Out</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
