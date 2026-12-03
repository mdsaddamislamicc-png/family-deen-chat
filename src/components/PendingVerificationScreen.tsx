import React, { useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Copy,
  LogOut,
  Pencil,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Video,
} from 'lucide-react';
import { FamilyProfile, SUPABASE_RLS_FIX_SQL } from '../lib/supabase';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import { Avatar } from './Avatar';
import { formatRemaining24h } from './SafetyShieldModal';
import { SecurityAuditCard } from './SecurityAuditCard';

interface PendingVerificationScreenProps {
  profile: FamilyProfile;
  rlsError?: string | null;
  onStartVideoVerification: () => void;
  onRefreshStatus: () => Promise<void>;
  onOpenSafetyShield: () => void;
  onEditProfile?: () => void;
  onSignOut: () => Promise<void>;
}

export const PendingVerificationScreen: React.FC<
  PendingVerificationScreenProps
> = ({
  profile,
  rlsError = null,
  onStartVideoVerification,
  onRefreshStatus,
  onOpenSafetyShield,
  onEditProfile,
  onSignOut,
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const [copiedRls, setCopiedRls] = useState(false);

  const ttlNotice = formatRemaining24h(profile.verification_expires_at);
  const hasAdminVideoRequest =
    Boolean(profile.video_verification_requested_at) ||
    Boolean(profile.admin_warning_message?.startsWith('[5S_VIDEO_REQUEST]'));
  const adminVideoRequestMessage = profile.admin_warning_message?.startsWith(
    '[5S_VIDEO_REQUEST]'
  )
    ? profile.admin_warning_message
        .replace(/^\[5S_VIDEO_REQUEST\]\s*/, '')
        .trim()
    : 'Super Admin requested a live 5-second front-camera video to verify your identity before approving your account.';

  return (
    <div className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 sm:py-10 space-y-6">
      {/* Main Verification Status Card */}
      <section className="rounded-3xl bg-white border border-[#E2EBE4] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2EBE4]">
          <div className="flex items-center gap-4">
            <Avatar
              src={profile.avatar_url}
              name={profile.full_name}
              size="lg"
            />
            <div>
              <p className="text-xs font-medium text-[#15803D]">
                Step 2 · Pending Super Admin Approval
              </p>
              <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F2419] mt-0.5">
                Assalamu Alaikum, {profile.full_name}
              </h1>
              <p className="text-xs text-[#4A6355] mt-0.5">
                {formatMemberRelationAndTitle(profile)}
                {profile.email ? ` · ${profile.email}` : ''}
                {profile.phone ? ` · ${profile.phone}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onEditProfile && (
              <button
                type="button"
                onClick={onEditProfile}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] flex items-center justify-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5 text-[#15803D]" />
                Edit Profile
              </button>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefreshStatus();
                } finally {
                  setRefreshing(false);
                }
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
              />
              {refreshing ? 'Checking...' : 'Check Status'}
            </button>
          </div>
        </div>

        {/* Actionable RLS Policy Warning if profiles insert/update was blocked */}
        {rlsError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 space-y-2.5 text-xs sm:text-sm text-red-900">
            <p className="font-semibold">
              Profile Sync Blocked by Supabase RLS Policy
            </p>
            <p className="leading-relaxed">
              Your account signed in, but Supabase blocked saving your profile
              row (<code className="font-mono text-xs">{rlsError}</code>). Run
              the RLS Fix SQL in your Supabase SQL Editor, then tap{' '}
              <span className="font-semibold">Check Status</span> above.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(SUPABASE_RLS_FIX_SQL);
                    setCopiedRls(true);
                    window.setTimeout(() => setCopiedRls(false), 2500);
                  } catch {
                    onOpenSafetyShield();
                  }
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F2419] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#14532D]"
              >
                {copiedRls ? (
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
              <button
                type="button"
                onClick={onOpenSafetyShield}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-red-300 bg-white text-red-900 text-xs font-semibold hover:bg-red-100"
              >
                Open SQL Viewer
              </button>
            </div>
          </div>
        )}

        {/* One-tap Add Profile Photo Callout if signup photo wasn't carried over (e.g., isolated email WebView) */}
        {!profile.avatar_url && onEditProfile && (
          <div className="rounded-2xl border border-[#15803D]/25 bg-[#FAFBF9] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] border border-[#15803D]/20 text-[#15803D] flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                  Add Your Profile Photo
                </p>
                <p className="text-xs text-[#4A6355] leading-relaxed">
                  Help family members recognize you in the chat list by adding a clear profile photo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onEditProfile}
              className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              Add Profile Photo
            </button>
          </div>
        )}

        {/* Urgent Super Admin 5-Second Live Video Verification Request */}
        {hasAdminVideoRequest && (
          <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 space-y-3 shadow-xs">
            <div className="flex items-start gap-3">
              <Video className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="text-sm font-bold text-amber-950">
                  Super Admin Requested a 5-Second Live Camera Verification
                </p>
                <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                  {adminVideoRequestMessage}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onStartVideoVerification}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs"
            >
              <Video className="w-4 h-4" />
              Record 5s Video Now
            </button>
          </div>
        )}

        {/* Strict Privacy & Approval Gate Notice */}
        <div className="rounded-2xl border border-[#15803D]/20 bg-[#F2F6F3] p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          <div className="text-sm text-[#14532D] space-y-1">
            <p className="font-semibold">
              {profile.verification_status === 'video_submitted'
                ? 'Your 5-Second Live Video Is in the Super Admin Queue'
                : profile.verification_status === 'rejected'
                  ? 'Verification Declined — Submit a Fresh 5-Second Camera Check'
                  : 'Waiting for Super Admin Approval'}
            </p>
            <p className="text-xs sm:text-sm text-[#2E523A] leading-relaxed">
              Your email is confirmed and your account is safely queued for
              review by the Saddam Family Super Admin. For family privacy, the
              member directory and chat requests remain locked until you are
              approved.
            </p>
          </div>
        </div>

        {/* Submitted Video Preview + 24h Auto-Delete Countdown */}
        {profile.verification_video_url && (
          <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F2419]">
                Submitted 5s Live Verification Clip
              </span>
              {ttlNotice && (
                <span className="text-[11px] font-mono text-[#15803D] tabular-nums flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {ttlNotice}
                </span>
              )}
            </div>
            <video
              src={profile.verification_video_url}
              controls
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onContextMenu={(e) => e.preventDefault()}
              playsInline
              className="w-full max-h-60 rounded-xl bg-black object-cover select-none"
            />
          </div>
        )}

        {/* Primary Action: Record 5s Live Video */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onStartVideoVerification}
            className="flex-1 min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <Video className="w-5 h-5" />
            {profile.verification_video_url
              ? 'Record Fresh 5-Second Live Video'
              : 'Record 5s Live Camera Verification'}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="sm:w-auto min-h-[48px] px-5 py-3 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] font-medium text-sm flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </section>

      <section className="rounded-3xl bg-white border border-[#E2EBE4] p-6">
        <div className="flex items-start gap-3">
          <UserCheck className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-serif text-base font-semibold text-[#0F2419]">
              What Happens Next?
            </h2>
            <p className="text-xs sm:text-sm text-[#4A6355] leading-relaxed">
              Once the Super Admin approves your account in the Super Admin
              Dashboard, tap <strong>Check Status</strong> above (or refresh) to
              unlock the verified family directory and start 1-to-1 consent-based
              chat requests.
            </p>
          </div>
        </div>
      </section>

      <SecurityAuditCard
        isAuthenticated
        verificationStatus={profile.verification_status}
      />
    </div>
  );
};
