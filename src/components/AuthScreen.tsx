import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Ban,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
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
import {
  isNativeAndroidApk,
  isNativeEmailHintAvailable,
  isNativePhoneHintAvailable,
  requestNativeEmailHint,
  requestNativePhoneNumberHint,
} from '../lib/capacitorBridge';
import {
  CountryDialOption,
  DEFAULT_COUNTRY_CODE,
  formatCombinedPhoneForSave,
  splitInternationalPhone,
} from '../lib/countryCodes';
import { CountryCodePickerModal } from './CountryCodePickerModal';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { SecurityAuditCompactPill } from './SecurityAuditCard';

interface AuthScreenProps {
  onAuthSuccess: () => Promise<void>;
  onOpenSafetyShield: () => void;
  sessionExpiredNotice?: string | null;
}

type AuthMode = 'login' | 'signup';
type SignupVerificationMethod = 'otp' | 'link';
const SIGNUP_OTP_RESEND_COOLDOWN_SEC = 45;

function isValidEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
}

function sanitizeSignupOtp(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthSuccess,
  onOpenSafetyShield,
  sessionExpiredNotice = null,
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const signupOtpInputRef = useRef<HTMLInputElement | null>(null);
  const simAutoPromptedRef = useRef(false);
  const emailAutoPromptedRef = useRef(false);

  const [isNativeApk] = useState<boolean>(() => isNativeAndroidApk());
  const [mode, setMode] = useState<AuthMode>('login');
  const [signupVerifyMethod, setSignupVerifyMethod] =
    useState<SignupVerificationMethod>(() =>
      isNativeAndroidApk() ? 'otp' : 'link'
    );
  const [signupOtpStep, setSignupOtpStep] = useState(false);
  const [signupOtpCode, setSignupOtpCode] = useState('');
  const [verifyingSignupOtp, setVerifyingSignupOtp] = useState(false);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  const [pendingSignupDeviceId, setPendingSignupDeviceId] = useState<
    string | null
  >(null);

  const [email, setEmail] = useState('');
  const [nativeEmailAvailable] = useState<boolean>(() =>
    isNativeEmailHintAvailable()
  );
  const [pickingEmailAccount, setPickingEmailAccount] = useState(false);
  const [emailHintStatus, setEmailHintStatus] = useState<string | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<CountryDialOption>(
    DEFAULT_COUNTRY_CODE
  );
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [nativeSimAvailable] = useState<boolean>(() =>
    isNativePhoneHintAvailable()
  );
  const [pickingSimNumber, setPickingSimNumber] = useState(false);
  const [simHintStatus, setSimHintStatus] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [relation, setRelation] = useState('Family Member');
  const [customTitle, setCustomTitle] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarBlob, setAvatarBlob] = useState<Blob | null>(null);
  const [avatarSizeHint, setAvatarSizeHint] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [resending, setResending] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(
    () => sessionExpiredNotice || null
  );
  useEffect(() => {
    if (sessionExpiredNotice) {
      setNoticeMsg(sessionExpiredNotice);
    }
  }, [sessionExpiredNotice]);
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

  useEffect(() => {
    if (otpResendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpResendCooldown]);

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
        `${formatBytesCompact(compressed.originalBytes)} → ${formatBytesCompact(compressed.compressedBytes)} ${compressed.extension.toUpperCase()} (${compressed.width}×${compressed.height})`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'Please choose a valid JPEG, PNG, or WebP profile photo (auto-compressed ≤80 KB).'
      );
    }
  };

  const handlePhoneInputChange = (rawValue: string) => {
    setSimHintStatus(null);
    const trimmedStart = rawValue.trimStart();
    if (
      (trimmedStart.startsWith('+') || trimmedStart.startsWith('00')) &&
      trimmedStart.replace(/\D/g, '').length >= 4
    ) {
      const split = splitInternationalPhone(trimmedStart, selectedCountry);
      if (split.matchedCode && split.localNumber.length > 0) {
        setSelectedCountry(split.country);
        setPhone(split.localNumber);
        return;
      }
    }
    const sanitized = rawValue.replace(/[^\d\s-]/g, '').slice(0, 20);
    setPhone(sanitized);
  };

  const handleRequestSimPhoneHint = async (isManualTap: boolean) => {
    if (!nativeSimAvailable || pickingSimNumber) return;
    setPickingSimNumber(true);
    setSimHintStatus(null);
    try {
      const result = await requestNativePhoneNumberHint();
      if (result.phoneNumber) {
        const split = splitInternationalPhone(
          result.phoneNumber,
          selectedCountry
        );
        setSelectedCountry(split.country);
        setPhone(split.localNumber);
        window.setTimeout(() => {
          phoneInputRef.current?.focus();
        }, 60);
      } else if (isManualTap && !result.cancelled && !result.available) {
        setSimHintStatus(
          'SIM autofill unavailable on this device — you can type your number manually.'
        );
      }
    } finally {
      setPickingSimNumber(false);
    }
  };

  const handleRequestEmailHint = async (isManualTap: boolean) => {
    if (!nativeEmailAvailable || pickingEmailAccount) return;
    setPickingEmailAccount(true);
    setEmailHintStatus(null);
    try {
      const result = await requestNativeEmailHint();
      if (result.email) {
        setEmail(result.email);
        window.setTimeout(() => {
          emailInputRef.current?.focus();
        }, 60);
      } else if (isManualTap && !result.cancelled && !result.available) {
        setEmailHintStatus(
          'Gmail picker unavailable on this device — you can type your email manually.'
        );
      }
    } finally {
      setPickingEmailAccount(false);
    }
  };

  const formattedCombinedPhone = formatCombinedPhoneForSave(
    selectedCountry,
    phone
  );

  const handleOpenForgotPassword = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setForgotPasswordOpen(true);
  };

  const handleResendConfirmation = async (
    targetMethod: SignupVerificationMethod = 'link'
  ) => {
    const targetEmail = (pendingConfirmEmail || email).trim();
    if (!isValidEmail(targetEmail)) return;
    if (targetMethod === 'otp' && otpResendCooldown > 0) return;
    setResending(true);
    setErrorMsg(null);
    try {
      const trimmedName = fullName.trim();
      const cleanPhone =
        formatCombinedPhoneForSave(selectedCountry, phone) || '';
      const cleanCustomTitle = customTitle.trim() || null;

      let error: { message: string } | null = null;
      if (targetMethod === 'otp') {
        const otpRes = await supabase.auth.signInWithOtp({
          email: targetEmail,
          options: {
            shouldCreateUser: true,
            ...(trimmedName
              ? {
                  data: {
                    full_name: trimmedName,
                    phone: cleanPhone || null,
                    family_relation: relation,
                    custom_title: cleanCustomTitle,
                  },
                }
              : {}),
          },
        });
        error = otpRes.error;
      } else {
        const resendRes = await supabase.auth.resend({
          type: 'signup',
          email: targetEmail,
          options: {
            emailRedirectTo: window.location.origin,
          },
        });
        error = resendRes.error;
      }
      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('rate limit') || lower.includes('too many')) {
          throw new Error(
            'Email rate limit reached. Wait 60 seconds and check your Inbox or Spam folder for the latest code/link.'
          );
        }
        throw error;
      }
      setOtpResendCooldown(SIGNUP_OTP_RESEND_COOLDOWN_SEC);
      if (targetMethod === 'otp') {
        setSignupOtpCode('');
        setNoticeMsg(
          `Fresh 6-digit verification code sent to ${targetEmail}. Check your Gmail Inbox (ya Spam folder) and enter the code below.`
        );
        window.setTimeout(() => {
          signupOtpInputRef.current?.focus();
        }, 80);
      } else {
        setSignupOtpStep(false);
        setMode('login');
        setNoticeMsg(
          `Confirmation link re-sent to ${targetEmail}. Please check your inbox and spam folder.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not resend verification email right now.'
      );
    } finally {
      setResending(false);
    }
  };

  const handleOpenSignupOtpEntry = (overrideEmail?: string) => {
    const targetEmail = (overrideEmail || pendingConfirmEmail || email).trim();
    setErrorMsg(null);
    if (!isValidEmail(targetEmail)) {
      setErrorMsg('Please enter your email address first so we can verify your 6-digit code.');
      emailInputRef.current?.focus();
      return;
    }
    setPendingConfirmEmail(targetEmail);
    setEmail(targetEmail);
    setMode('signup');
    setSignupVerifyMethod('otp');
    setSignupOtpCode('');
    setSignupOtpStep(true);
    setNoticeMsg(
      `Enter the 6-digit verification code sent to ${targetEmail} (Inbox ya Spam folder check karein).`
    );
    window.setTimeout(() => {
      signupOtpInputRef.current?.focus();
    }, 80);
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    if (ipBlockedReason) {
      setErrorMsg(ipBlockedReason);
      return;
    }

    const targetEmail = (pendingConfirmEmail || email).trim();
    const cleanOtp = sanitizeSignupOtp(signupOtpCode);
    if (!isValidEmail(targetEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (cleanOtp.length < 6) {
      setErrorMsg('Please enter the full 6-digit verification code from your email.');
      signupOtpInputRef.current?.focus();
      return;
    }

    const spamCheck = trackActionRateAndDetectSpam('signup_otp_verify', 8, 60_000);
    if (spamCheck.isSpam) {
      setErrorMsg('Too many verification attempts. Please wait a minute and try again.');
      return;
    }

    setVerifyingSignupOtp(true);
    try {
      let verifiedRes = await supabase.auth.verifyOtp({
        email: targetEmail,
        token: cleanOtp,
        type: 'email',
      });
      if (verifiedRes.error) {
        const fallbackRes = await supabase.auth.verifyOtp({
          email: targetEmail,
          token: cleanOtp,
          type: 'signup',
        });
        if (!fallbackRes.error) {
          verifiedRes = fallbackRes;
        }
      }

      if (verifiedRes.error) {
        const lower = verifiedRes.error.message.toLowerCase();
        if (lower.includes('expired')) {
          throw new Error(
            'This 6-digit code has expired. Tap "Resend 6-Digit OTP" below to get a fresh code.'
          );
        }
        throw new Error(
          'Invalid or expired 6-digit code. Please double-check the latest email in your Inbox/Spam folder.'
        );
      }

      const verifiedUser = verifiedRes.data.user;
      const verifiedSession = verifiedRes.data.session;
      const trimmedName = fullName.trim();
      const cleanPhone =
        formatCombinedPhoneForSave(selectedCountry, phone) || '';
      const cleanCustomTitle = customTitle.trim() || null;

      let activeDeviceId = pendingSignupDeviceId;
      if (!activeDeviceId) {
        const fp = await getPersistentDeviceFingerprints().catch(() => null);
        activeDeviceId = fp?.deviceId ?? null;
      }

      if (verifiedUser) {
        if (verifiedSession && (password.length >= 6 || trimmedName)) {
          await supabase.auth
            .updateUser({
              ...(password.length >= 6 ? { password } : {}),
              ...(trimmedName || cleanPhone || cleanCustomTitle
                ? {
                    data: {
                      ...(trimmedName ? { full_name: trimmedName } : {}),
                      ...(cleanPhone ? { phone: cleanPhone } : {}),
                      ...(trimmedName ? { family_relation: relation } : {}),
                      ...(cleanCustomTitle
                        ? { custom_title: cleanCustomTitle }
                        : {}),
                    },
                  }
                : {}),
            })
            .catch(() => undefined);
        }

        let uploadedAvatarUrl: string | null = null;
        if (avatarBlob && verifiedSession) {
          try {
            uploadedAvatarUrl = await uploadAvatarToSupabase(
              verifiedUser.id,
              avatarBlob
            );
            await supabase.auth
              .updateUser({
                data: {
                  avatar_url: uploadedAvatarUrl,
                  ...(cleanCustomTitle ? { custom_title: cleanCustomTitle } : {}),
                },
              })
              .catch(() => undefined);
          } catch {
            uploadedAvatarUrl = null;
          }
        }

        if (verifiedSession) {
          await ensureUserProfile(verifiedUser, {
            ...(trimmedName ? { full_name: trimmedName } : {}),
            email: targetEmail,
            ...(cleanPhone ? { phone: cleanPhone } : {}),
            ...(uploadedAvatarUrl ? { avatar_url: uploadedAvatarUrl } : {}),
            ...(trimmedName ? { family_relation: relation } : {}),
            ...(cleanCustomTitle ? { custom_title: cleanCustomTitle } : {}),
          });

          if (activeDeviceId) {
            await supabase
              .from('profiles')
              .update({
                device_fingerprint: activeDeviceId,
                hardware_fingerprint: null,
              })
              .eq('id', verifiedUser.id)
              .then(() => undefined, () => undefined);
          }
        }

        if (activeDeviceId) {
          recordDeviceOwnerLocally({
            deviceId: activeDeviceId,
            deviceFingerprint: activeDeviceId,
            email: targetEmail,
            phone: cleanPhone || null,
            userId: verifiedUser.id,
            isApproved:
              targetEmail.toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL,
          });
        }
      }

      setSignupOtpStep(false);
      setSignupOtpCode('');
      setPendingConfirmEmail(null);
      setPendingSignupDeviceId(null);
      setShowPassword(false);

      if (verifiedSession) {
        setNoticeMsg('Email verified! Opening your Family Deen Chat profile...');
        await onAuthSuccess();
        return;
      }

      if (password.length >= 6) {
        const signInRes = await supabase.auth.signInWithPassword({
          email: targetEmail,
          password,
        });
        if (!signInRes.error && signInRes.data.session) {
          if (signInRes.data.user) {
            await ensureUserProfile(signInRes.data.user);
          }
          await onAuthSuccess();
          return;
        }
      }

      setMode('login');
      setNoticeMsg(
        requireAdminApproval
          ? 'Email verified via 6-digit OTP! Sign in now to enter the Super Admin approval queue.'
          : 'Email verified via 6-digit OTP! Sign in now to open your family account.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not verify the 6-digit code. Please try again.'
      );
    } finally {
      setVerifyingSignupOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    const trimmedEmail = email.trim();
    const isSuperAdminRecoveryLogin =
      mode === 'login' &&
      trimmedEmail.toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL;

    if (ipBlockedReason && !isSuperAdminRecoveryLogin) {
      setErrorMsg(ipBlockedReason);
      return;
    }

    const currentLockout = getLoginLockoutState();
    if (currentLockout.isLocked && !isSuperAdminRecoveryLogin) {
      setLockoutSeconds(currentLockout.remainingSeconds);
      setErrorMsg(
        `Too many failed login attempts. Login is locked for ${formatCountdown(currentLockout.remainingSeconds)}.`
      );
      return;
    }

    const trimmedName = fullName.trim();
    const cleanPhone =
      formatCombinedPhoneForSave(selectedCountry, phone) || '';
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
      // Double-check remote IP/device block right before auth request (exempt verified Super Admin emergency login)
      if (!isSuperAdminRecoveryLogin) {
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
          await supabase.auth.signOut({ scope: 'local' });
          throw new Error(
            'Email confirmation is strictly required before entering Family Deen Chat. Please click the verification link in your inbox.'
          );
        }

        clearFailedLoginAttempts();
        setLockoutSeconds(0);

        const loginFp = await getPersistentDeviceFingerprints().catch(() => null);
        if (loginFp) {
          recordDeviceOwnerLocally({
            deviceId: loginFp.deviceId,
            deviceFingerprint: loginFp.deviceId,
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
        setShowPassword(false);
        await onAuthSuccess();
      } else {
        // Strict 1-Device = 1-Account Anti-Clone Lock check using unique per-install UUID only
        const cloneCheck = await checkDeviceAlreadyRegisteredForAnotherAccount({
          email: trimmedEmail,
          phone: cleanPhone || null,
        });
        if (cloneCheck.isRegistered) {
          void logSecurityIntrusionEvent({
            eventType: 'device_clone_blocked',
            severity: 'high',
            attemptedEmail: trimmedEmail,
            details: `Anti-clone lock blocked duplicate account registration on already-registered installation UUID (${cloneCheck.deviceId.slice(0, 10)}…, source: ${cloneCheck.source}).`,
          });
          setErrorMsg(
            'This device is already registered with another family account. App cloning or multiple accounts per device are not allowed.'
          );
          return;
        }

        if (signupVerifyMethod === 'otp') {
          const { error: otpErr } =
            await supabase.auth.signInWithOtp({
              email: trimmedEmail,
              options: {
                shouldCreateUser: true,
                data: {
                  full_name: trimmedName,
                  phone: cleanPhone || null,
                  family_relation: relation,
                  custom_title: cleanCustomTitle,
                },
              },
            });
          if (otpErr) {
            const lower = otpErr.message.toLowerCase();
            if (lower.includes('rate limit') || lower.includes('too many')) {
              throw new Error(
                'Email rate limit reached. Wait 60 seconds and check your Inbox or Spam folder for the latest 6-digit code.'
              );
            }
            throw otpErr;
          }

          recordDeviceOwnerLocally({
            deviceId: cloneCheck.deviceId,
            deviceFingerprint: cloneCheck.deviceId,
            email: trimmedEmail,
            phone: cleanPhone || null,
            userId: null,
            isApproved: false,
          });

          if (avatarPreview) {
            savePendingSignupAvatar(trimmedEmail, avatarPreview);
          }

          setPendingConfirmEmail(trimmedEmail);
          setPendingSignupDeviceId(cloneCheck.deviceId);
          setShowPassword(false);
          setSignupOtpCode('');
          setOtpResendCooldown(SIGNUP_OTP_RESEND_COOLDOWN_SEC);
          setSignupOtpStep(true);
          setNoticeMsg(
            `6-digit verification code sent to ${trimmedEmail}. Gmail Inbox (ya Spam folder) check karke neeche code daalein — app se bahar jaane ki zaroorat nahi.`
          );
          window.setTimeout(() => {
            signupOtpInputRef.current?.focus();
          }, 90);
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
        if (error) {
          const lower = error.message.toLowerCase();
          if (lower.includes('rate limit') || lower.includes('too many')) {
            throw new Error(
              'Email rate limit reached. Wait 60 seconds and check your Inbox or Spam folder for the latest code/link.'
            );
          }
          throw error;
        }

        if (
          !data.session &&
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          setErrorMsg(
            'This email is already registered. Please switch to Sign In (or use Forgot Password).'
          );
          return;
        }

        // Track as unapproved until Super Admin approves / profile is verified so abandoned signups don't lock the phone
        recordDeviceOwnerLocally({
          deviceId: cloneCheck.deviceId,
          deviceFingerprint: cloneCheck.deviceId,
          email: trimmedEmail,
          phone: cleanPhone || null,
          userId: data.user?.id ?? null,
          isApproved: false,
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
              device_fingerprint: cloneCheck.deviceId,
              hardware_fingerprint: null,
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
                device_fingerprint: cloneCheck.deviceId,
                hardware_fingerprint: null,
              })
              .eq('id', data.user.id)
              .then(() => undefined, () => undefined);
          }
          if (!uploadedAvatarUrl && avatarPreview) {
            savePendingSignupAvatar(trimmedEmail, avatarPreview);
          }
          await supabase.auth.signOut({ scope: 'local' });
        } else if (avatarPreview) {
          // Supabase email confirmation returned session: null — store compressed photo locally so it auto-uploads on first verified sign-in
          savePendingSignupAvatar(trimmedEmail, avatarPreview);
        }

        setPendingConfirmEmail(trimmedEmail);
        setPendingSignupDeviceId(cloneCheck.deviceId);
        setShowPassword(false);

        setSignupOtpStep(false);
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
                setSignupOtpStep(false);
                setShowPassword(false);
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
                setShowPassword(false);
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

          {mode === 'signup' && signupOtpStep ? (
            <form onSubmit={handleVerifySignupOtp} className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FAFBF9] border border-[#E2EBE4] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#6B8275] font-semibold">
                    Verifying Email Address
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                    {pendingConfirmEmail || email}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={verifyingSignupOtp}
                  onClick={() => {
                    setSignupOtpStep(false);
                    setErrorMsg(null);
                    setNoticeMsg(null);
                  }}
                  className="text-xs font-semibold text-[#15803D] hover:underline shrink-0 py-1 px-2 disabled:opacity-50"
                >
                  Change
                </button>
              </div>

              <div>
                <label
                  htmlFor="signup-otp-input"
                  className="block text-xs font-medium text-[#14532D] mb-1.5"
                >
                  6-Digit Email OTP Code
                </label>
                <input
                  ref={signupOtpInputRef}
                  id="signup-otp-input"
                  name="one-time-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  required
                  maxLength={8}
                  value={signupOtpCode}
                  onChange={(e) =>
                    setSignupOtpCode(sanitizeSignupOtp(e.target.value))
                  }
                  placeholder="000000"
                  className="w-full min-h-[48px] px-4 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-center font-mono text-lg font-bold tracking-[0.35em] tabular-nums text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
                <p className="mt-1 text-[11px] text-[#6B8275]">
                  Gmail inbox se 6-digit numeric code copy karke paste karein (Spam / Promotions folder bhi check karein).
                </p>
              </div>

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

              <button
                type="submit"
                disabled={verifyingSignupOtp || Boolean(ipBlockedReason)}
                className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm shadow-sm inline-flex items-center justify-center gap-2 active:scale-[0.99] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {verifyingSignupOtp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying 6-Digit Code...</span>
                  </>
                ) : (
                  <span>Verify 6-Digit OTP &amp; Complete Signup</span>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={resending || verifyingSignupOtp || otpResendCooldown > 0}
                  onClick={() => void handleResendConfirmation('otp')}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`}
                  />
                  {resending
                    ? 'Sending...'
                    : otpResendCooldown > 0
                      ? `Resend OTP in ${otpResendCooldown}s`
                      : 'Resend 6-Digit OTP'}
                </button>
                <button
                  type="button"
                  disabled={resending || verifyingSignupOtp}
                  onClick={() => void handleResendConfirmation('link')}
                  className="text-xs font-semibold text-[#4A6355] hover:text-[#14532D] hover:underline py-1.5 disabled:opacity-50"
                >
                  Use Confirmation Link instead
                </button>
              </div>
            </form>
          ) : (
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

                  <div className="rounded-xl bg-[#F2F6F3] border border-[#15803D]/20 px-2.5 py-1 text-center max-w-[172px]">
                    <p className="text-[10.5px] font-semibold text-[#14532D] leading-snug">
                      Photo Recommended
                    </p>
                    <p className="text-[10px] text-[#4A6355] leading-tight">
                      Helps family recognize you
                    </p>
                  </div>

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
                        name="name"
                        type="text"
                        autoComplete="name"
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

            {/* Required Verified Email Field with Android Google Account Picker */}
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-[#4A6355] mb-1"
              >
                Verified Email Address
              </label>
              <div className="flex items-stretch rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] focus-within:border-[#15803D] focus-within:bg-white overflow-hidden transition-colors">
                <div className="pl-3.5 flex items-center pointer-events-none shrink-0">
                  <Mail className="w-4 h-4 text-[#4A6355]" />
                </div>
                <input
                  ref={emailInputRef}
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={email}
                  onFocus={() => {
                    if (
                      nativeEmailAvailable &&
                      !emailAutoPromptedRef.current &&
                      !email.trim()
                    ) {
                      emailAutoPromptedRef.current = true;
                      void handleRequestEmailHint(false);
                    }
                  }}
                  onChange={(e) => {
                    setEmailHintStatus(null);
                    setEmail(e.target.value);
                  }}
                  placeholder="name@gmail.com"
                  className="flex-1 min-w-0 min-h-[44px] px-2.5 bg-transparent text-sm text-[#0F2419] focus:outline-none"
                />
                {nativeEmailAvailable && (
                  <button
                    type="button"
                    disabled={pickingEmailAccount}
                    onClick={() => {
                      emailAutoPromptedRef.current = true;
                      void handleRequestEmailHint(true);
                    }}
                    title="Pick Gmail ID saved on this phone"
                    aria-label="Pick Gmail account from phone"
                    className="my-1 mr-1 px-2.5 rounded-lg bg-[#E7F3EA] hover:bg-[#D7EBDC] active:scale-[0.98] text-[#14532D] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-all disabled:opacity-60"
                  >
                    {pickingEmailAccount ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                    ) : (
                      <Mail className="w-3.5 h-3.5 text-[#15803D]" />
                    )}
                    <span>Pick Gmail</span>
                  </button>
                )}
              </div>
              {emailHintStatus && (
                <p className="mt-1 text-[11px] text-[#4A6355]">
                  {emailHintStatus}
                </p>
              )}
            </div>

            {/* Phone Number on Signup with Searchable Country Code Picker + Android SIM Hint */}
            {mode === 'signup' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="optional-phone"
                    className="block text-xs font-medium text-[#4A6355]"
                  >
                    Phone Number (Recommended for family recognition)
                  </label>
                </div>
                <div className="flex items-stretch rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] focus-within:border-[#15803D] focus-within:bg-white overflow-hidden transition-colors">
                  <button
                    type="button"
                    onClick={() => setCountryPickerOpen(true)}
                    aria-label={`Select country code. Current: ${selectedCountry.name} ${selectedCountry.dialCode}`}
                    className="min-h-[44px] px-2.5 sm:px-3 bg-[#F2F6F3] hover:bg-[#E7F0E9] active:bg-[#DCE9DF] border-r border-[#E2EBE4] flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <span className="text-base leading-none select-none" aria-hidden="true">
                      {selectedCountry.flag}
                    </span>
                    <span className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-[#0F2419]">
                      {selectedCountry.dialCode}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#4A6355]" />
                  </button>

                  <input
                    ref={phoneInputRef}
                    id="optional-phone"
                    name="tel"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    value={phone}
                    onFocus={() => {
                      if (
                        nativeSimAvailable &&
                        !simAutoPromptedRef.current &&
                        !phone.trim()
                      ) {
                        simAutoPromptedRef.current = true;
                        void handleRequestSimPhoneHint(false);
                      }
                    }}
                    onChange={(e) => handlePhoneInputChange(e.target.value)}
                    placeholder={selectedCountry.placeholder}
                    className="flex-1 min-w-0 min-h-[44px] px-3 bg-transparent text-sm text-[#0F2419] placeholder:text-[#7A8F82] focus:outline-none"
                  />

                  {nativeSimAvailable && (
                    <button
                      type="button"
                      disabled={pickingSimNumber}
                      onClick={() => {
                        simAutoPromptedRef.current = true;
                        void handleRequestSimPhoneHint(true);
                      }}
                      title="Pick number from your phone SIM"
                      aria-label="Pick phone number from SIM"
                      className="my-1 mr-1 px-2.5 rounded-lg bg-[#E7F3EA] hover:bg-[#D7EBDC] active:scale-[0.98] text-[#14532D] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-all disabled:opacity-60"
                    >
                      {pickingSimNumber ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                      ) : (
                        <Smartphone className="w-3.5 h-3.5 text-[#15803D]" />
                      )}
                      <span>Pick SIM</span>
                    </button>
                  )}
                </div>

                {simHintStatus ? (
                  <p className="mt-1 text-[11px] text-[#4A6355]">
                    {simHintStatus}
                  </p>
                ) : formattedCombinedPhone ? (
                  <p className="mt-1 text-[11px] text-[#4A6355] flex items-center gap-1.5">
                    <span>Will save as:</span>
                    <span className="font-mono font-semibold tabular-nums text-[#14532D]">
                      {formattedCombinedPhone}
                    </span>
                    <span className="truncate text-[#6B8275]">
                      ({selectedCountry.name})
                    </span>
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#6B8275]">
                    Tap {selectedCountry.flag} {selectedCountry.dialCode} to choose India, UAE / Dubai, Kuwait, Saudi, or any country.
                  </p>
                )}
              </div>
            )}

            {/* Password with Show / Hide Eye Toggle */}
            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#4A6355] mb-1"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] pl-10 pr-12 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="w-10 h-10 rounded-lg text-[#4A6355] hover:text-[#0F2419] hover:bg-[#E2EBE4]/60 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {mode === 'login' && (
                <div className="flex justify-end mt-1.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleOpenForgotPassword}
                    className="text-xs font-semibold text-[#15803D] hover:underline disabled:opacity-50 py-1"
                  >
                    Forgot Password?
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

            {mode === 'signup' && (
              <div
                className="grid grid-cols-1 gap-2.5"
                role="radiogroup"
                aria-label="Choose email verification method"
              >
                <p className="text-xs font-medium text-[#4A6355]">
                  Email Verification Method
                </p>
                <button
                  type="button"
                  role="radio"
                  aria-checked={signupVerifyMethod === 'otp'}
                  onClick={() => setSignupVerifyMethod('otp')}
                  className={`text-left rounded-xl border p-3 flex items-start gap-2.5 transition-all ${
                    signupVerifyMethod === 'otp'
                      ? 'border-[#15803D] bg-[#F2F6F3] ring-1 ring-[#15803D]/25'
                      : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3]/60'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      signupVerifyMethod === 'otp'
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#E7F3EA] text-[#14532D]'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#14532D]">
                      Option A · 6-Digit Email OTP{' '}
                      {isNativeApk ? '(Recommended for Android App)' : '(In-App Code)'}
                    </p>
                    <p className="text-[11px] text-[#4A6355] mt-0.5 leading-relaxed">
                      Email par 6-digit code aayega — bina browser khole app ke andar hi verify karein.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={signupVerifyMethod === 'link'}
                  onClick={() => setSignupVerifyMethod('link')}
                  className={`text-left rounded-xl border p-3 flex items-start gap-2.5 transition-all ${
                    signupVerifyMethod === 'link'
                      ? 'border-[#15803D] bg-[#F2F6F3] ring-1 ring-[#15803D]/25'
                      : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3]/60'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      signupVerifyMethod === 'link'
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#E7F3EA] text-[#14532D]'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#0F2419]">
                      Option B · Email Confirmation Link{' '}
                      {!isNativeApk ? '(Recommended for Web)' : ''}
                    </p>
                    <p className="text-[11px] text-[#4A6355] mt-0.5 leading-relaxed">
                      Email mein aaye confirmation link par click karke apna account verify karein.
                    </p>
                  </div>
                </button>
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
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={resending}
                    onClick={() => handleOpenSignupOtpEntry(pendingConfirmEmail)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#15803D] bg-[#F2F6F3] hover:bg-[#E7F3EA] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" />
                    Enter 6-Digit OTP
                  </button>
                  <button
                    type="button"
                    disabled={resending}
                    onClick={() => void handleResendConfirmation('link')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`}
                    />
                    {resending ? 'Sending...' : 'Resend Confirmation Email'}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={
                loading ||
                ((Boolean(ipBlockedReason) || lockoutSeconds > 0) &&
                  !(
                    mode === 'login' &&
                    email.trim().toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL
                  ))
              }
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm shadow-sm active:scale-[0.99] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {ipBlockedReason &&
              !(
                mode === 'login' &&
                email.trim().toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL
              )
                ? 'Access Restricted'
                : lockoutSeconds > 0 &&
                    !(
                      mode === 'login' &&
                      email.trim().toLowerCase() === PROTECTED_SUPER_ADMIN_EMAIL
                    )
                  ? `Locked (${formatCountdown(lockoutSeconds)})`
                  : loading
                    ? 'Please wait...'
                    : mode === 'login'
                      ? 'Sign In to Family Deen Chat'
                      : signupVerifyMethod === 'otp'
                        ? 'Create Profile & Send 6-Digit OTP'
                        : 'Create Profile & Send Email Verification'}
            </button>

            {mode === 'signup' && (
              <div className="text-center">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleOpenSignupOtpEntry()}
                  className="text-xs font-semibold text-[#15803D] hover:underline py-1 disabled:opacity-50"
                >
                  Already have a 6-digit code? Enter OTP now
                </button>
              </div>
            )}
          </form>
          )}
        </section>
      </div>

      <SecurityAuditCompactPill isAuthenticated={false} />

      <CountryCodePickerModal
        open={countryPickerOpen}
        selected={selectedCountry}
        onSelect={(option) => {
          setSelectedCountry(option);
          setSimHintStatus(null);
          window.setTimeout(() => {
            phoneInputRef.current?.focus();
          }, 80);
        }}
        onClose={() => setCountryPickerOpen(false)}
      />

      <ForgotPasswordModal
        open={forgotPasswordOpen}
        initialEmail={email}
        onClose={() => setForgotPasswordOpen(false)}
        onResetCompleted={async (resetEmail, signedIn) => {
          setForgotPasswordOpen(false);
          setEmail(resetEmail);
          setPassword('');
          setErrorMsg(null);
          clearFailedLoginAttempts();
          setLockoutSeconds(0);
          if (signedIn) {
            setNoticeMsg('Password updated! Signing you in...');
            await onAuthSuccess();
          } else {
            setNoticeMsg(
              'Password updated! Sign in now with your new password.'
            );
          }
        }}
      />
    </div>
  );
};
