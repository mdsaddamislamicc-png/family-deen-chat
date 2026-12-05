import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  getPasswordResetRedirectUrl,
  isNativeAndroidApk,
  PASSWORD_RESET_DEEP_LINK,
} from '../lib/capacitorBridge';
import {
  isValidRecoveryOtp,
  sanitizeRecoveryOtp,
  setInlineOtpResetInProgress,
} from '../lib/passwordRecovery';
import { trackActionRateAndDetectSpam } from '../lib/securityVault';
import { useBackHandler } from '../lib/backNavigation';

interface ForgotPasswordModalProps {
  open: boolean;
  initialEmail: string;
  onClose: () => void;
  onResetCompleted: (email: string, signedIn: boolean) => Promise<void> | void;
}

type ResetStep = 'request' | 'verify';

const RESEND_COOLDOWN_SECONDS = 45;

function isValidEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
}

export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  open,
  initialEmail,
  onClose,
  onResetCompleted,
}) => {
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const newPasswordInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<ResetStep>('request');
  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const isNativeApk = isNativeAndroidApk();

  const clearSensitiveFields = () => {
    setOtpCode('');
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setOtpVerified(false);
  };

  const handleSafeClose = () => {
    if (sending || verifying) return;
    // If user verified an OTP recovery session but cancelled before saving a new password,
    // clear the temporary recovery session so an unfinished reset never leaves them logged in.
    if (otpVerified) {
      void supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
    setInlineOtpResetInProgress(false);
    clearSensitiveFields();
    setErrorMsg(null);
    setInfoMsg(null);
    onClose();
  };

  useBackHandler(open, handleSafeClose);

  useEffect(() => {
    if (!open) return;
    setEmail(initialEmail.trim());
    setStep('request');
    clearSensitiveFields();
    setErrorMsg(null);
    setInfoMsg(null);
    setCooldown(0);
    const timer = window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [open, initialEmail]);

  useEffect(() => {
    if (!open || cooldown <= 0) return;
    const interval = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [open, cooldown]);

  useEffect(() => {
    return () => {
      setInlineOtpResetInProgress(false);
    };
  }, []);

  if (!open) return null;

  const sendResetEmail = async (moveToVerify: boolean) => {
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!isValidEmail(trimmedEmail)) {
      setErrorMsg('Please enter your verified Family Deen Chat email address.');
      emailInputRef.current?.focus();
      return;
    }

    const rateCheck = trackActionRateAndDetectSpam(
      'password_reset_send',
      4,
      60_000
    );
    if (rateCheck.isSpam) {
      setErrorMsg(
        'Too many reset requests right now. Please wait a minute before trying again.'
      );
      return;
    }

    setSending(true);
    try {
      const redirectTo = getPasswordResetRedirectUrl();
      const { error } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        { redirectTo }
      );
      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('rate limit') || lower.includes('too many')) {
          throw new Error(
            'Email rate limit reached. Wait 60 seconds and check your Inbox or Spam folder for the latest code.'
          );
        }
        throw error;
      }

      setEmail(trimmedEmail);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setOtpCode('');
      setOtpVerified(false);
      setInfoMsg(
        isNativeApk
          ? `Reset email sent to ${trimmedEmail}. Enter the 6-digit code below (stays in-app), or tap the direct link in your email to reopen this app.`
          : `Reset email sent to ${trimmedEmail}. Enter the 6-digit code below or click the link in your email.`
      );
      if (moveToVerify) {
        setStep('verify');
        window.setTimeout(() => {
          otpInputRef.current?.focus();
        }, 90);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not send password reset email right now.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendResetEmail(true);
  };

  const handleJumpToOtp = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!isValidEmail(trimmedEmail)) {
      setErrorMsg('Enter your email address first so we can verify your code.');
      emailInputRef.current?.focus();
      return;
    }
    setEmail(trimmedEmail);
    setStep('verify');
    window.setTimeout(() => {
      otpInputRef.current?.focus();
    }, 90);
  };

  const handleVerifyAndResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim().toLowerCase();
    const cleanOtp = sanitizeRecoveryOtp(otpCode);

    if (!isValidEmail(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address.');
      setStep('request');
      return;
    }
    if (!otpVerified && !isValidRecoveryOtp(cleanOtp)) {
      setErrorMsg('Please enter the 6-digit OTP code from your email.');
      otpInputRef.current?.focus();
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      newPasswordInputRef.current?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirm password do not match.');
      return;
    }

    const rateCheck = trackActionRateAndDetectSpam(
      'password_reset_verify',
      6,
      60_000
    );
    if (rateCheck.isSpam) {
      setErrorMsg(
        'Too many verification attempts. Please wait a minute before trying again.'
      );
      return;
    }

    setVerifying(true);
    setInlineOtpResetInProgress(true);
    let sessionVerifiedNow = otpVerified;

    try {
      if (!sessionVerifiedNow) {
        const { error: verifyErr } = await supabase.auth.verifyOtp({
          email: trimmedEmail,
          token: cleanOtp,
          type: 'recovery',
        });
        if (verifyErr) {
          setInlineOtpResetInProgress(false);
          setErrorMsg(
            'Invalid or expired code. Double-check the 6-digit OTP from your latest email (check Spam too) or tap Resend.'
          );
          return;
        }
        sessionVerifiedNow = true;
        setOtpVerified(true);
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateErr) {
        // Keep otpVerified=true & inline guard active so user can fix their password
        // (e.g. if Supabase rejects reusing the previous password) without losing the one-time OTP.
        setErrorMsg(updateErr.message || 'Could not update password. Try another password.');
        newPasswordInputRef.current?.focus();
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const hasActiveSession = Boolean(sessionData?.session?.user);

      clearSensitiveFields();
      setInlineOtpResetInProgress(false);
      await onResetCompleted(trimmedEmail, hasActiveSession);
    } catch (err) {
      if (!sessionVerifiedNow) {
        setInlineOtpResetInProgress(false);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not complete password reset. Please try again.'
      );
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-[#0F2419]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forgot-password-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleSafeClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="bg-[#14532D] px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="forgot-password-modal-title"
                className="font-serif text-lg font-semibold leading-tight"
              >
                Reset Password
              </h2>
              <p className="text-[11px] text-[#D1FAE5] truncate">
                {step === 'request'
                  ? 'Free 6-digit email OTP or direct app link'
                  : 'Enter your 6-digit code & choose a new password'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={sending || verifying}
            aria-label="Close password reset dialog"
            className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="rounded-xl bg-[#F2F6F3] border border-[#15803D]/25 px-3.5 py-2.5 text-xs text-[#14532D] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803D]" />
              <span>{infoMsg}</span>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequestSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="forgot-email-input"
                  className="block text-xs font-medium text-[#4A6355] mb-1.5"
                >
                  Verified Account Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={emailInputRef}
                    id="forgot-email-input"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                  />
                </div>
              </div>

              {/* Dual zero-cost option explanation */}
              <div className="grid grid-cols-1 gap-2.5">
                <div className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] p-3 flex items-start gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#14532D]">
                      Option A · In-App 6-Digit Email OTP (Recommended)
                    </p>
                    <p className="text-[11px] text-[#4A6355] mt-0.5 leading-relaxed">
                      Type the 6-digit code from your email right inside this app to set a new password — no Chrome browser needed.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3 flex items-start gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-[#E7F3EA] text-[#14532D] flex items-center justify-center shrink-0 mt-0.5">
                    <Link2 className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Option B · Direct Native App Link
                    </p>
                    <p className="text-[11px] text-[#4A6355] mt-0.5 leading-relaxed">
                      {isNativeApk
                        ? 'Tap the reset link in your email to reopen Family Deen Chat directly on this phone.'
                        : 'You can also click the reset link inside the same email to set your new password.'}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={sending}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm shadow-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {sending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending Reset Email...</span>
                  </>
                ) : (
                  <span>Send Reset Code &amp; Link</span>
                )}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleJumpToOtp}
                  className="text-xs font-semibold text-[#15803D] hover:underline py-1 disabled:opacity-50"
                >
                  Already have a 6-digit code? Enter OTP now
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleVerifyAndResetSubmit} className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FAFBF9] border border-[#E2EBE4] px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#6B8275] font-semibold">
                    Account Email
                  </p>
                  <p className="text-xs font-semibold text-[#0F2419] truncate">
                    {email}
                  </p>
                </div>
                {!otpVerified && (
                  <button
                    type="button"
                    disabled={verifying || sending}
                    onClick={() => {
                      setStep('request');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1 shrink-0 py-1 px-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Change</span>
                  </button>
                )}
              </div>

              {/* 6-Digit Email OTP Input */}
              {otpVerified ? (
                <div className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] px-3.5 py-2.5 text-xs text-[#14532D] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span className="font-medium">
                    Email OTP verified — choose your new password below.
                  </span>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="forgot-otp-input"
                    className="block text-xs font-medium text-[#14532D] mb-1.5"
                  >
                    6-Digit Email OTP Code
                  </label>
                  <input
                    ref={otpInputRef}
                    id="forgot-otp-input"
                    name="one-time-code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    required
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => setOtpCode(sanitizeRecoveryOtp(e.target.value))}
                    placeholder="000000"
                    className="w-full min-h-[48px] px-4 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-center font-mono text-lg font-bold tracking-[0.35em] tabular-nums text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                  />
                  <p className="mt-1 text-[11px] text-[#6B8275]">
                    Copy the numeric code from your inbox (also check Spam / Promotions).
                  </p>
                </div>
              )}

              {/* New Password */}
              <div>
                <label
                  htmlFor="forgot-new-password"
                  className="block text-xs font-medium text-[#4A6355] mb-1"
                >
                  New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={newPasswordInputRef}
                    id="forgot-new-password"
                    name="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[44px] pl-10 pr-12 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={
                      showNewPassword ? 'Hide new password' : 'Show new password'
                    }
                    className="w-10 h-10 rounded-lg text-[#4A6355] hover:text-[#0F2419] hover:bg-[#E2EBE4]/60 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center"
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
                  htmlFor="forgot-confirm-password"
                  className="block text-xs font-medium text-[#4A6355] mb-1"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="forgot-confirm-password"
                    name="confirm-new-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full min-h-[44px] pl-10 pr-12 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    className="w-10 h-10 rounded-lg text-[#4A6355] hover:text-[#0F2419] hover:bg-[#E2EBE4]/60 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center"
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
                disabled={verifying || sending}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm shadow-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {verifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Updating Password...</span>
                  </>
                ) : otpVerified ? (
                  <span>Save New Password</span>
                ) : (
                  <span>Verify OTP &amp; Update Password</span>
                )}
              </button>

              {!otpVerified && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-[#6B8275]">Didn&apos;t get the email?</span>
                  <button
                    type="button"
                    disabled={sending || verifying || cooldown > 0}
                    onClick={() => void sendResetEmail(false)}
                    className="font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1 disabled:opacity-50 py-1"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {sending
                        ? 'Sending...'
                        : cooldown > 0
                          ? `Resend in ${cooldown}s`
                          : 'Resend Code & Link'}
                    </span>
                  </button>
                </div>
              )}

              <p className="text-[11px] text-[#6B8275] border-t border-[#E2EBE4] pt-3 leading-relaxed">
                <strong className="text-[#4A6355]">Direct link tip:</strong>{' '}
                {isNativeApk
                  ? `Tapping the reset link in your email also opens this app directly via ${PASSWORD_RESET_DEEP_LINK}.`
                  : 'You can also click the reset link inside the email if you prefer not to type the code.'}
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
