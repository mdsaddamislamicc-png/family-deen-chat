import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Ban,
  Camera,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import {
  ensureUserProfile,
  fetchRequireAdminApprovalSetting,
  PROTECTED_SUPER_ADMIN_EMAIL,
  readCachedRequireAdminApproval,
  supabase,
} from '../lib/supabase';
import {
  compressAvatarFile,
  FAMILY_RELATIONS,
  savePendingSignupAvatar,
  uploadAvatarToSupabase,
} from '../lib/profileUtils';
import { formatBytesCompact } from '../lib/mediaOptimization';
import {
  checkVisitorBlockedAndKillSwitch,
  clearFailedLoginAttempts,
  detectSuspiciousInjection,
  getLoginLockoutState,
  LOGIN_LOCKOUT_THRESHOLD,
  logSecurityIntrusionEvent,
  recordFailedLoginAttempt,
  trackActionRateAndDetectSpam,
} from '../lib/securityVault';
import {
  checkDeviceAlreadyRegisteredForAnotherAccount,
  getPersistentDeviceFingerprints,
  recordDeviceOwnerLocally,
} from '../lib/deviceTelemetry';
import { SecurityAuditCard } from './SecurityAuditCard';

interface AuthScreenProps {
  onAuthSuccess: () => Promise<void>;
  onOpenSafetyShield: () => void;
}

type AuthMode = 'login' | 'signup';

function isValidEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthSuccess,
  onOpenSafetyShield,
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<AuthMode>('login');

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [relation, setRelation] = useState('Family Member');
  const [customTitle, setCustomTitle] = useState('');
  const [password, setPassword] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarBlob, setAvatarBlob] = useState<Blob | null>(null);
  const [avatarSizeHint, setAvatarSizeHint] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resending, setResending] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [ipBlockedReason, setIpBlockedReason] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(
    () => getLoginLockoutState().remainingSeconds
  );
  const [requireAdminApproval, setRequireAdminApproval] = useState<boolean>(
    () => readCachedRequireAdminApproval()
  );
  const blockedLogFiredRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void fetchRequireAdminApprovalSetting().then((res) => {
      if (!cancelled) {
        setRequireAdminApproval(res.enabled);
      }
    });
    void checkVisitorBlockedAndKillSwitch().then((status) => {
      if (cancelled) return;
      if (status.blocked) {
        setIpBlockedReason(
          status.blockReason ||
            'Access from this IP address or device has been blocked by the Super Admin.'
        );
        if (!blockedLogFiredRef.current) {
          blockedLogFiredRef.current = true;
          void logSecurityIntrusionEvent({
            eventType: 'blocked_ip_device_rejected',
            severity: 'high',
            details:
              'Blocked IP/Device attempted to open Family Deen Chat sign-in screen.',
          });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const nextState = getLoginLockoutState();
      setLockoutSeconds(nextState.remainingSeconds);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const formatCountdown = (sec: number): string => {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarPreview(compressed.dataUrl);
      setAvatarBlob(compressed.blob);
      setAvatarSizeHint(
        `${formatBytesCompact(compressed.originalBytes)} → ${formatBytesCompact(compressed.compressedBytes)} ${compressed.extension.toUpperCase()}`
      );
    } catch {
      setErrorMsg('Please choose a valid JPEG, PNG, or WebP profile photo.');
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setErrorMsg(
        'Enter your verified email address above first, then tap Forgot Password? to receive a reset link.'
      );
      emailInputRef.current?.focus();
      return;
    }

    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        {
          redirectTo: window.location.origin,
        }
      );
      if (error) throw error;
      setNoticeMsg(
        `Password reset link sent to ${trimmedEmail}. Open the link in your inbox (or spam folder) to set a new password.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not send password reset email right now.'
      );
    } finally {
      setSendingReset(false);
    }
  };

  const handleResendConfirmation = async () => {
    const targetEmail = (pendingConfirmEmail || email).trim();
    if (!isValidEmail(targetEmail)) return;
    setResending(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: targetEmail,
        options: {
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) throw error;
      setNoticeMsg(
        `Confirmation link re-sent to ${targetEmail}. Please check your inbox and spam folder.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not resend confirmation email right now.'
      );
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    if (ipBlockedReason) {
      setErrorMsg(ipBlockedReason);
      return;
    }

    const currentLockout = getLoginLockoutState();
    if (currentLockout.isLocked) {
      setLockoutSeconds(currentLockout.remainingSeconds);
      setErrorMsg(
        `Too many failed login attempts. Login is locked for ${formatCountdown(currentLockout.remainingSeconds)}.`
      );
      return;
    }

    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanCustomTitle = customTitle.trim() || null;

    // Detect suspicious script/SQL injection payloads
    const badEmailInj = detectSuspiciousInjection(trimmedEmail);
    const badNameInj = detectSuspiciousInjection(trimmedName);
    const badTitleInj = detectSuspiciousInjection(cleanCustomTitle);
    const matchedInj = badEmailInj.detected
      ? badEmailInj.matchedRule
      : badNameInj.detected
        ? badNameInj.matchedRule
        : badTitleInj.detected
          ? badTitleInj.matchedRule
          : null;
    if (matchedInj) {
      void logSecurityIntrusionEvent({
        eventType: 'xss_injection_attempt',
        severity: 'critical',
        attemptedEmail: trimmedEmail || null,
        details: `Suspicious ${matchedInj} detected on auth ${mode} form.`,
      });
      setErrorMsg(
        'Invalid or unsafe characters detected. This attempt has been logged.'
      );
      return;
    }

    // Rapid spam flood protection
    const spamCheck = trackActionRateAndDetectSpam('auth_submit', 6, 15_000);
    if (spamCheck.isSpam) {
      if (spamCheck.shouldLog) {
        void logSecurityIntrusionEvent({
          eventType: 'rapid_spam_request',
          severity: 'high',
          attemptedEmail: trimmedEmail || null,
          details: `Rapid authentication flood (${spamCheck.recentCount} attempts in 15s).`,
        });
      }
      setErrorMsg('Too many rapid requests. Please wait a moment before trying again.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setErrorMsg('Please enter a valid, real email address.');
      return;
    }
    if (mode === 'signup' && !trimmedName) {
      setErrorMsg(
        'Please enter your full name so family members recognize you.'
      );
      return;
    }
    if (
      mode === 'signup' &&
      relation === 'Custom Title / Relation' &&
      !cleanCustomTitle
    ) {
      setErrorMsg(
        'Please type your Title / Designation (for example: Mufti, Alim, Doctor, Engineer, or Teacher).'
      );
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      // Double-check remote IP/device block right before auth request
      const latestVisitorCheck = await checkVisitorBlockedAndKillSwitch();
      if (latestVisitorCheck.blocked) {
        const reason =
          latestVisitorCheck.blockReason ||
          'Access from this IP address or device has been blocked by the Super Admin.';
        setIpBlockedReason(reason);
        void logSecurityIntrusionEvent({
          eventType: 'blocked_ip_device_rejected',
          severity: 'high',
          attemptedEmail: trimmedEmail,
          details: `Blocked IP/Device attempted ${mode} for ${trimmedEmail}.`,
        });
        setErrorMsg(reason);
        return;
      }

      if (mode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setPendingConfirmEmail(trimmedEmail);
            throw new Error(
              'Please confirm your email address before signing in. Check your inbox or click Resend Confirmation Email below.'
            );
          }

          const failResult = await recordFailedLoginAttempt(
            trimmedEmail,
            error.message
          );
          if (failResult.isLockedNow) {
            setLockoutSeconds(failResult.remainingSeconds);
            throw new Error(
              `Too many failed attempts (${failResult.failedCount}/${LOGIN_LOCKOUT_THRESHOLD}). Sign-in locked for 30 minutes for security.`
            );
          }
          if (failResult.failedCount >= 3) {
            const left = Math.max(
              1,
              LOGIN_LOCKOUT_THRESHOLD - failResult.failedCount
            );
            throw new Error(
              `${error.message} (Attempt ${failResult.failedCount}/${LOGIN_LOCKOUT_THRESHOLD} — ${left} remaining before 30-minute lockout)`
            );
          }
          throw error;
        }

        const isOwner =
          data.user?.email?.toLowerCase().trim() === PROTECTED_SUPER_ADMIN_EMAIL;
        const emailConfirmed =
          isOwner ||
          Boolean(data.user?.email_confirmed_at || data.user?.confirmed_at);

        if (data.user && !emailConfirmed) {
          setPendingConfirmEmail(trimmedEmail);
          await supabase.auth.signOut();
          throw new Error(
            'Email confirmation is strictly required before entering Family Deen Chat. Please click the verification link in your inbox.'
          );
        }

        clearFailedLoginAttempts();
        setLockoutSeconds(0);

        const loginFp = await getPersistentDeviceFingerprints().catch(() => null);
        if (loginFp) {
          recordDeviceOwnerLocally({
            deviceFingerprint: loginFp.deviceFingerprint,
            hardwareFingerprint: loginFp.hardwareFingerprint,
            email: trimmedEmail,
            userId: data.user?.id ?? null,
          });
        }

        if (data.user) {
          const { schemaMissing, errorMessage } = await ensureUserProfile(
            data.user
          );
          if (errorMessage && !schemaMissing) {
            throw new Error(
              `Signed in, but could not initialize profile: ${errorMessage}`
            );
          }
        }
        setPendingConfirmEmail(null);
        await onAuthSuccess();
      } else {
        // Strict 1-Device = 1-Account Anti-Clone Lock check BEFORE allowing signup
        const cloneCheck = await checkDeviceAlreadyRegisteredForAnotherAccount({
          email: trimmedEmail,
        });
        if (cloneCheck.isRegistered) {
          void logSecurityIntrusionEvent({
            eventType: 'device_clone_blocked',
            severity: 'high',
            attemptedEmail: trimmedEmail,
            details: `Anti-clone lock blocked duplicate account registration on already-registered device (FP: ${cloneCheck.deviceFingerprint.slice(0, 10)}…, HW: ${cloneCheck.hardwareFingerprint.slice(0, 10)}…, source: ${cloneCheck.source}).`,
          });
          setErrorMsg(
            'This device is already registered with another family account. App cloning or multiple accounts per device are not allowed.'
          );
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              full_name: trimmedName,
              phone: cleanPhone || null,
              family_relation: relation,
              custom_title: cleanCustomTitle,
            },
          },
        });
        if (error) throw error;

        recordDeviceOwnerLocally({
          deviceFingerprint: cloneCheck.deviceFingerprint,
          hardwareFingerprint: cloneCheck.hardwareFingerprint,
          email: trimmedEmail,
          userId: data.user?.id ?? null,
        });

        const isOwner =
          trimmedEmail.toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL;
        const emailConfirmed =
          isOwner ||
          Boolean(data.user?.email_confirmed_at || data.user?.confirmed_at);

        const uploadAndSyncAvatar = async (userId: string): Promise<string | null> => {
          if (!avatarBlob) return null;
          try {
            const uploadedUrl = await uploadAvatarToSupabase(userId, avatarBlob);
            await supabase.auth
              .updateUser({
                data: {
                  avatar_url: uploadedUrl,
                  custom_title: cleanCustomTitle,
                },
              })
              .catch(() => undefined);
            return uploadedUrl;
          } catch {
            return null;
          }
        };

        // If user was given a session immediately AND email is already confirmed (or Super Admin)
        if (data.user && data.session && emailConfirmed) {
          const uploadedAvatarUrl = await uploadAndSyncAvatar(data.user.id);

          await ensureUserProfile(data.user, {
            full_name: trimmedName,
            email: trimmedEmail,
            phone: cleanPhone || null,
            avatar_url: uploadedAvatarUrl,
            family_relation: relation,
            custom_title: cleanCustomTitle,
          });

          await supabase
            .from('profiles')
            .update({
              device_fingerprint: cloneCheck.deviceFingerprint,
              hardware_fingerprint: cloneCheck.hardwareFingerprint,
            })
            .eq('id', data.user.id)
            .then(() => undefined, () => undefined);

          await onAuthSuccess();
          return;
        }

        // Strict Mandatory Email Confirmation Gate
        if (data.session && !emailConfirmed) {
          // Persist profile fields & avatar cleanly while confirmed email is awaited, then sign out unconfirmed session
          let uploadedAvatarUrl: string | null = null;
          if (data.user) {
            uploadedAvatarUrl = await uploadAndSyncAvatar(data.user.id);
            await ensureUserProfile(data.user, {
              full_name: trimmedName,
              email: trimmedEmail,
              phone: cleanPhone || null,
              avatar_url: uploadedAvatarUrl,
              family_relation: relation,
              custom_title: cleanCustomTitle,
            });
            await supabase
              .from('profiles')
              .update({
                device_fingerprint: cloneCheck.deviceFingerprint,
                hardware_fingerprint: cloneCheck.hardwareFingerprint,
              })
              .eq('id', data.user.id)
              .then(() => undefined, () => undefined);
          }
          if (!uploadedAvatarUrl && avatarPreview) {
            savePendingSignupAvatar(trimmedEmail, avatarPreview);
          }
          await supabase.auth.signOut();
        } else if (avatarPreview) {
          // Supabase email confirmation returned session: null — store compressed photo locally so it auto-uploads on first verified sign-in
          savePendingSignupAvatar(trimmedEmail, avatarPreview);
        }

        setPendingConfirmEmail(trimmedEmail);
        setNoticeMsg(
          requireAdminApproval
            ? avatarPreview
              ? `Confirmation link sent to ${trimmedEmail}. Confirm your email, then sign back in on this same browser/app so your selected profile photo uploads automatically before Super Admin approval.`
              : `Confirmation link sent to ${trimmedEmail}. Confirm your email first, then sign in to enter the Super Admin approval queue.`
            : avatarPreview
              ? `Confirmation link sent to ${trimmedEmail}. Confirm your email, then sign back in on this same browser/app so your selected profile photo uploads automatically and opens your account.`
              : `Confirmation link sent to ${trimmedEmail}. Confirm your email first, then sign in directly to your family account.`
        );
        setMode('login');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Authentication failed. Please check your details.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 sm:py-10 flex flex-col justify-center gap-6">
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left Serene Islamic Welcome Panel */}
        <section className="lg:col-span-5 rounded-3xl islamic-lattice-bg border border-[#E2EBE4] p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-[#15803D]">
              Assalamu Alaikum Warahmatullahi Wabarakatuh
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#0F2419] leading-snug">
              A peaceful, private sanctuary for the Saddam Family.
            </h1>
            <p className="text-sm text-[#4A6355] leading-relaxed">
              Protected by mandatory email verification, Super Admin approval,
              strict 1-to-1 consent, and on-demand 5-second live camera checks.
            </p>
          </div>

          <div className="space-y-4 pt-2 border-t border-[#E2EBE4]">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white border border-[#E2EBE4] text-[#15803D] flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0F2419]">
                  1. Mandatory Email Confirmation
                </p>
                <p className="text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                  Fake emails cannot enter. Every member must confirm a real
                  email address before reaching the approval queue.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white border border-[#E2EBE4] text-[#15803D] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0F2419]">
                  2. Super Admin Gate &amp; 1-to-1 Consent
                </p>
                <p className="text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                  Unapproved accounts cannot view the family directory or send
                  requests until verified by the Super Admin.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white border border-[#E2EBE4] text-[#15803D] flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0F2419]">
                  3. On-Demand 5s Live Camera Check
                </p>
                <p className="text-xs text-[#4A6355] mt-0.5 leading-relaxed">
                  Recipients can request a live 5-second front-camera video
                  before accepting any chat request (auto-deletes in 24h).
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenSafetyShield}
              className="text-xs font-medium text-[#15803D] hover:underline flex items-center gap-1.5 pt-1"
            >
              <ShieldCheck className="w-4 h-4" />
              View Safety Shield &amp; Privacy Policy
            </button>
          </div>
        </section>

        {/* Right Auth Card */}
        <section className="lg:col-span-7 rounded-3xl bg-white border border-[#E2EBE4] p-5 sm:p-8 shadow-xs flex flex-col justify-center">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F2F6F3] rounded-xl mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#0F2419] shadow-xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                mode === 'signup'
                  ? 'bg-white text-[#0F2419] shadow-xs'
                  : 'text-[#4A6355] hover:text-[#0F2419]'
              }`}
            >
              Create Family Profile
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Profile Photo + Full Name + Relation + Custom Title on Sign Up */}
            {mode === 'signup' && (
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 pb-3 border-b border-[#E2EBE4]">
                <div className="flex flex-col items-center shrink-0 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    aria-label="Choose profile photo"
                    className="w-20 h-20 rounded-full border-2 border-dashed border-[#15803D]/40 bg-[#F2F6F3] hover:bg-[#E7F0E9] flex flex-col items-center justify-center overflow-hidden transition-colors"
                  >
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="Profile preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <Camera className="w-5 h-5 text-[#15803D]" />
                        <span className="text-[10px] font-medium text-[#14532D] mt-1">
                          Add Photo
                        </span>
                      </>
                    )}
                  </button>

                  <span className="text-[11px] font-medium text-[#4A6355]">
                    Photo (Recommended)
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#14532D] inline-flex items-center gap-1 transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#15803D]" />
                      Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#14532D] inline-flex items-center gap-1 transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[#15803D]" />
                      Gallery
                    </button>
                  </div>

                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={handlePhotoChange}
                    className="hidden"
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoChange}
                    className="hidden"
                  />
                  {avatarSizeHint && (
                    <p className="text-[10px] font-mono tabular-nums text-[#15803D] text-center">
                      {avatarSizeHint}
                    </p>
                  )}
                </div>

                <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="full-name"
                      className="block text-xs font-medium text-[#4A6355] mb-1"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="full-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Tariq Saddam"
                        className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="family-relation"
                      className="block text-xs font-medium text-[#4A6355] mb-1"
                    >
                      Family Relation
                    </label>
                    <div className="relative">
                      <Users className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2" />
                      <select
                        id="family-relation"
                        value={relation}
                        onChange={(e) => setRelation(e.target.value)}
                        className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                      >
                        {FAMILY_RELATIONS.map((rel) => (
                          <option key={rel} value={rel}>
                            {rel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="signup-custom-title"
                      className="block text-xs font-medium text-[#4A6355] mb-1"
                    >
                      {relation === 'Custom Title / Relation'
                        ? 'Custom Title / Relation (Required)'
                        : 'Title / Designation (Optional)'}
                    </label>
                    <div className="relative">
                      <Award className="w-4 h-4 text-[#4A6355] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="signup-custom-title"
                        type="text"
                        maxLength={48}
                        required={relation === 'Custom Title / Relation'}
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        placeholder="e.g. Mufti, Alim, Doctor, Engineer, Teacher"
                        className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Required Verified Email Field */}
            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#4A6355] mb-1"
              >
                Verified Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
              </div>
            </div>

            {/* Phone Number on Signup */}
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="optional-phone"
                  className="block text-xs font-medium text-[#4A6355] mb-1"
                >
                  Phone Number (Recommended for family recognition)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="optional-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 019 2834"
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                  />
                </div>
              </div>
            )}

            {/* Password */}
            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#4A6355] mb-1"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
              </div>
              {mode === 'login' && (
                <div className="flex justify-end mt-1.5">
                  <button
                    type="button"
                    disabled={sendingReset || loading}
                    onClick={() => void handleForgotPassword()}
                    className="text-xs font-semibold text-[#15803D] hover:underline disabled:opacity-50 py-1"
                  >
                    {sendingReset ? 'Sending reset link...' : 'Forgot Password?'}
                  </button>
                </div>
              )}
            </div>

            {ipBlockedReason && (
              <div className="rounded-xl bg-red-600 text-white px-3.5 py-3 text-xs sm:text-sm flex items-start gap-2.5 shadow-sm">
                <Ban className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Access Blocked</p>
                  <p className="text-red-100 text-xs mt-0.5">{ipBlockedReason}</p>
                </div>
              </div>
            )}

            {lockoutSeconds > 0 && !ipBlockedReason && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-3 text-xs sm:text-sm text-amber-950 flex items-start gap-2.5">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="font-bold">
                    Security Lockout Active ({formatCountdown(lockoutSeconds)})
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Too many failed login attempts. Sign-in is temporarily locked for 30 minutes to protect family accounts.
                  </p>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs sm:text-sm text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {noticeMsg && (
              <div className="rounded-xl bg-[#F2F6F3] border border-[#15803D]/25 px-3.5 py-2.5 text-xs sm:text-sm text-[#14532D] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803D]" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {pendingConfirmEmail && (
              <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#4A6355]">
                  Waiting for email confirmation on{' '}
                  <strong className="text-[#0F2419]">
                    {pendingConfirmEmail}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={resending}
                  onClick={handleResendConfirmation}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`}
                  />
                  {resending ? 'Sending...' : 'Resend Confirmation Email'}
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || Boolean(ipBlockedReason) || lockoutSeconds > 0}
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm shadow-sm active:scale-[0.99] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {ipBlockedReason
                ? 'Access Restricted'
                : lockoutSeconds > 0
                  ? `Locked (${formatCountdown(lockoutSeconds)})`
                  : loading
                    ? 'Please wait...'
                    : mode === 'login'
                      ? 'Sign In to Family Deen Chat'
                      : 'Create Profile & Send Email Verification'}
            </button>
          </form>
        </section>
      </div>

      <SecurityAuditCard isAuthenticated={false} />
    </div>
  );
};
