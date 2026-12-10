import React, { useState } from 'react';
import { Check, Clock, ShieldCheck, Video, X } from 'lucide-react';
import {
  ChatRequest,
  isProtectedSuperAdmin,
  VerificationVideoRecord,
} from '../lib/supabase';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import { Avatar } from './Avatar';
import { formatRemaining24h } from './SafetyShieldModal';
import { VerificationVideoPlayer } from './VerificationVideoPlayer';

interface RequestCardProps {
  request: ChatRequest;
  currentUserId?: string | null;
  fallbackVideo?: VerificationVideoRecord | null;
  onAccept: (request: ChatRequest) => Promise<void>;
  onReject: (request: ChatRequest) => Promise<void>;
  onRequestVerifyVideo: (request: ChatRequest) => Promise<void>;
  onOpenSafetyShield: () => void;
}

function formatTimeAgo(isoDate: string): string {
  const diffSec = Math.max(
    1,
    Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000)
  );
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export const RequestCard: React.FC<RequestCardProps> = ({
  request,
  currentUserId,
  fallbackVideo = null,
  onAccept,
  onReject,
  onRequestVerifyVideo,
  onOpenSafetyShield,
}) => {
  const [busyAction, setBusyAction] = useState<
    'accept' | 'reject' | 'verify' | null
  >(null);

  const isAcceptedRecheck = request.status === 'accepted';
  const peer =
    currentUserId && request.sender_id === currentUserId
      ? request.receiver
      : request.sender;
  const peerName = peer?.full_name || 'Family Member';
  const isPeerSuperAdmin = isProtectedSuperAdmin(peer);

  const fallbackExpiresAt = fallbackVideo?.expires_at || null;
  const fallbackValid = Boolean(
    fallbackVideo?.video_url &&
      (!fallbackExpiresAt || new Date(fallbackExpiresAt).getTime() > Date.now())
  );
  const directVideoUrl =
    request.request_video_url || request.verification_video_url || null;
  const directExpiresAt = request.verification_expires_at || null;
  const directValid = Boolean(
    directVideoUrl &&
      (!directExpiresAt || new Date(directExpiresAt).getTime() > Date.now())
  );

  const videoUrl = directValid
    ? directVideoUrl
    : fallbackValid
      ? fallbackVideo?.video_url || null
      : directVideoUrl || fallbackVideo?.video_url || null;
  const expiresAt = directValid
    ? directExpiresAt
    : fallbackValid
      ? fallbackExpiresAt
      : directExpiresAt || fallbackExpiresAt;
  const ttlText = formatRemaining24h(expiresAt);
  const isExpired =
    expiresAt !== null && new Date(expiresAt).getTime() <= Date.now();
  const hasLiveRequestVideo = Boolean(videoUrl && !isExpired);
  const isVideoRequested =
    Boolean(request.video_requested) ||
    request.status === 'video_requested' ||
    request.status === 'verification_required';

  const statusText = isAcceptedRecheck
    ? hasLiveRequestVideo
      ? '5s Re-Check Ready'
      : 'Awaiting 5s Re-Check'
    : isVideoRequested
      ? 'Awaiting 5s Live Video'
      : hasLiveRequestVideo
        ? '5s Live Video Ready'
        : 'New Chat Request';

  return (
    <article className="rounded-2xl bg-white border border-[#E2EBE4] p-4 sm:p-5 space-y-4 shadow-xs">
      {/* Peer Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={peer?.avatar_url} name={peerName} size="md" />
          <div className="min-w-0">
            <h3 className="font-semibold text-base text-[#0F2419] truncate">
              {peerName}
            </h3>
            <p className="text-xs text-[#4A6355] truncate tabular-nums">
              {formatMemberRelationAndTitle(peer)}
              {peer?.phone ? ` · ${peer.phone}` : ''}
              {isPeerSuperAdmin ? ' · Super Admin' : ''} ·{' '}
              {formatTimeAgo(request.updated_at || request.created_at)} ·{' '}
              <span className="text-[#15803D] font-medium">{statusText}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSafetyShield}
          aria-label="Open Safety Shield options"
          title="Safety Shield Options"
          className="min-h-[44px] min-w-[44px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-xl text-[#15803D] hover:bg-[#F2F6F3] transition-colors shrink-0"
        >
          <ShieldCheck className="w-5 h-5" />
        </button>
      </div>

      {/* Intro Message */}
      {request.intro_message && !isAcceptedRecheck && (
        <p className="text-sm text-[#0F2419] bg-[#FAFBF9] border border-[#E2EBE4] rounded-xl px-3.5 py-2.5 leading-relaxed">
          &ldquo;{request.intro_message}&rdquo;
        </p>
      )}

      {/* Waiting Notice when Recipient Requested 5s Live Video */}
      {isVideoRequested && !hasLiveRequestVideo && (
        <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] px-3.5 py-2.5 text-xs text-[#14532D] flex items-center gap-2">
          <Video className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>
            {isAcceptedRecheck
              ? `You asked ${peerName} to record a fresh 5-second live camera selfie check.`
              : `You asked ${peerName} to record a live 5-second camera selfie before accepting.`}
          </span>
        </div>
      )}

      {/* On-Demand 5-Second Live Verification Video Player (24h Auto-Delete) */}
      {hasLiveRequestVideo && videoUrl && (
        <div className="rounded-xl border border-[#15803D]/25 bg-[#F2F6F3] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#14532D]">
            <span className="font-semibold flex items-center gap-1.5">
              <Video className="w-3.5 h-3.5 text-[#15803D]" />
              5-Second Live Camera Verification
            </span>
            {ttlText && (
              <span className="font-mono text-[11px] tabular-nums flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {ttlText}
              </span>
            )}
          </div>
          <VerificationVideoPlayer
            src={videoUrl}
            className="w-full max-h-60 rounded-lg bg-black object-cover"
          />
        </div>
      )}

      {/* 3-Button Action Logic: Accept (or Mark Verified) / Request 5s Live Video / Reject */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={async () => {
            setBusyAction('accept');
            try {
              await onAccept(request);
            } finally {
              setBusyAction(null);
            }
          }}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-xs active:scale-[0.99] transition-all disabled:opacity-50 whitespace-nowrap"
        >
          <Check className="w-4 h-4 shrink-0" />
          {busyAction === 'accept'
            ? isAcceptedRecheck
              ? 'Verifying...'
              : 'Accepting...'
            : isAcceptedRecheck
              ? 'Mark Verified'
              : 'Accept'}
        </button>

        <button
          type="button"
          disabled={busyAction !== null || (isVideoRequested && !hasLiveRequestVideo)}
          onClick={async () => {
            setBusyAction('verify');
            try {
              await onRequestVerifyVideo(request);
            } finally {
              setBusyAction(null);
            }
          }}
          className="min-h-[44px] px-3 py-2.5 rounded-xl border border-[#15803D]/35 bg-[#F2F6F3] hover:bg-[#E5EFE7] text-[#14532D] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all disabled:opacity-60"
        >
          <Video className="w-4 h-4 text-[#15803D] shrink-0" />
          <span className="truncate">
              {busyAction === 'verify'
                ? 'Requesting...'
                : isVideoRequested && !hasLiveRequestVideo
                  ? 'Video Requested ✓'
                  : hasLiveRequestVideo
                    ? 'Request New 5s Video'
                    : 'Request 5s Live Video'}
          </span>
        </button>

        <button
          type="button"
          disabled={busyAction !== null || isPeerSuperAdmin}
          title={
            isPeerSuperAdmin
              ? 'Super Admin account is permanently protected'
              : 'Decline request'
          }
          onClick={async () => {
            setBusyAction('reject');
            try {
              await onReject(request);
            } finally {
              setBusyAction(null);
            }
          }}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-xs active:scale-[0.99] transition-all disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <X className="w-4 h-4 shrink-0" />
          {isPeerSuperAdmin
            ? 'Protected'
            : busyAction === 'reject'
              ? 'Declining...'
              : 'Decline'}
        </button>
      </div>
    </article>
  );
};
