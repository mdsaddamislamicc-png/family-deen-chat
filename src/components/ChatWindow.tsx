import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Forward,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  MessageSquare,
  Mic,
  Navigation,
  Paperclip,
  Pause,
  Phone,
  PhoneMissed,
  Play,
  Plus,
  Radio,
  Reply,
  Search,
  Send,
  ShieldCheck,
  ShieldOff,
  Smile,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  DELETED_FOR_EVERYONE_SENTINEL,
  DELETED_FOR_EVERYONE_YOU,
  FamilyProfile,
  isDeletedMessage,
  isProtectedSuperAdmin,
  resolveMessageStatus,
  supabase,
} from '../lib/supabase';
import {
  recoverAndSyncAuthSession,
  RecoverAndSyncAuthResult,
} from '../lib/authPersistence';
import {
  CHAT_MEDIA_TTL_DAYS,
  compressChatPhotoFile,
  formatMemberRelationAndTitle,
  MAX_CHAT_PDF_BYTES,
  MAX_CHAT_VIDEO_BYTES,
  uploadChatPdfToSupabase,
  uploadChatVoiceNoteToSupabase,
} from '../lib/profileUtils';
import {
  buildBackendApiUrl,
  isNativeAndroidApk,
  openExternalUrlSafely,
  openNativeAppLocationSettings,
} from '../lib/capacitorBridge';
import {
  CachedVoiceTranscript,
  getCachedVoiceTranscript,
  transcribeVoiceNote,
} from '../lib/voiceTranscription';
import {
  CompressedImageResult,
  formatBytesCompact,
  renderWatermarkedImageBlob,
} from '../lib/mediaOptimization';
import {
  buildVideoPreviewSrc,
  CachedMediaKind,
  captureVideoFirstFramePoster,
  deleteMessageDeviceMedia,
  fetchMediaBlobResumable,
  formatCompactVideoDuration,
  formatWhatsAppFileSize,
  getCachedMedia,
  getCachedRemoteMediaSize,
  getCachedVideoDuration,
  getCachedVideoPoster,
  hasDownloadedDeviceMedia,
  isExpired24hVideoMessage,
  listCachedMediaByPeer,
  MAX_CACHEABLE_ITEM_BYTES,
  MAX_CACHEABLE_VIDEO_BYTES,
  MEDIA_CACHE_UPDATED_EVENT,
  probeRemoteMediaSizeBytes,
  putCachedMedia,
  recordDownloadedDeviceMedia,
  saveMediaBlobToDeviceDownloads,
  setCachedVideoDuration,
  setCachedVideoPoster,
  stripVideoPreviewFragment,
} from '../lib/localMediaCache';
import {
  isModerationRemovedContent,
  MODERATION_REMOVED_MESSAGE,
  REDACTED_MODERATION_MESSAGE,
} from '../lib/imageModeration';
import {
  formatChatDateDivider,
  formatLastSeenLabel,
  getLocalDateKey,
} from '../lib/presenceUtils';
import { CallKind, parseCallHistoryContent } from '../lib/webrtcCall';
import { ChatWallpaperId, getChatTheme } from '../lib/chatThemes';
import { useBackHandler } from '../lib/backNavigation';
import {
  buildGifMessageMarker,
  extractChatExternalUrls,
  inspectChatLinkSafety,
  inspectSingleChatUrl,
  LINK_FIREWALL_REMOVED_MESSAGE,
  LINK_QUARANTINE_HOLD_MS,
  LINK_WARNING_POLICY_TEXT,
  parseGifMessageMarker,
  stripVerifiedGifMarkersForLinkScan,
} from '../lib/securityAudit';
import {
  buildIslamicCardMarker,
  IslamicGreetingCard,
  type IslamicGreetingCardId,
  parseIslamicCardMarker,
} from '../lib/islamicGreetings';
import { Avatar } from './Avatar';
import { ComposerMediaDrawer } from './ComposerMediaDrawer';
import { DeenMediaEditorModal, type EditedMediaSendItem } from './DeenMediaEditorModal';
import { LiveLocationMapCard } from './LiveLocationMapCard';
import { MessageStatusTicks } from './MessageStatusTicks';
import {
  buildLiveLocationMarker,
  createInitialLiveLocationPayload,
  isLiveLocationPayloadActive,
  type LiveLocationDurationMode,
  type LiveLocationPayload,
  type LiveLocationPeerPin,
  parseLiveLocationMarker,
} from '../lib/liveLocation';
import { extractCoordinatesFromText } from '../lib/safeCheckIn';
import {
  capturePreciseLocationPin,
  reverseGeocodeSosAddress,
} from '../lib/sosEmergency';
import { triggerServerPushNotification } from '../lib/pushNotifications';
import { detectSuspiciousInjection } from '../lib/securityVault';
import {
  DEFAULT_QUICK_RECENT_EMOJIS,
  EMOJI_CATALOG_BY_CATEGORY,
  EMOJI_CATEGORY_META,
  type EmojiCategoryId,
  readRecentEmojis,
  recordRecentEmoji,
  searchEmojiCatalog,
  TOTAL_EMOJI_COUNT,
} from '../lib/emojiCatalog';

export interface ChatMediaPayload {
  mediaUrl?: string;
  mediaPath?: string;
  mediaExpiresAt?: string;
  photoBlob?: Blob;
  photoDataUrl?: string;
  photoMimeType?: string;
  videoBlob?: Blob;
  videoDataUrl?: string;
  videoMimeType?: string;
  moderationThumbnailDataUrl?: string;
  originalFileName?: string;
  rawPhotoFile?: Blob;
}

interface ChatWindowProps {
  currentUser: FamilyProfile;
  peer: FamilyProfile;
  messages: ChatMessage[];
  wallpaperId?: ChatWallpaperId;
  wallpaperClass?: string;
  isPeerOnline?: boolean;
  isPeerTyping?: boolean;
  peerLastSeen?: string | null;
  onTypingActivity?: (isTyping: boolean) => void;
  onVoiceRecordingActivity?: (isRecording: boolean) => void;
  onSendMessage: (
    content: string,
    media?: ChatMediaPayload
  ) => Promise<ChatMessage | void>;
  onToggleReaction?: (messageId: string, emoji: string) => Promise<void> | void;
  onDeleteMessage?: (
    msg: ChatMessage,
    mode: 'everyone' | 'me',
    options?: { deleteLocalMedia?: boolean }
  ) => Promise<void> | void;
  onAutoPurgeUnsafeLink?: (msg: ChatMessage) => Promise<void> | void;
  onClearChat?: (peerId: string) => Promise<void> | void;
  onNotifyToast?: (message: string) => void;
  onOpenSafetyShield: () => void;
  onOpenSafeCheckInWithPeer?: (peerId: string) => void;
  onSetSafeCheckOutDestination?: (dest: {
    lat: number;
    lng: number;
    label: string;
    senderId?: string;
    senderName?: string;
  }) => void;
  onRequestPeerVerification: (peerId: string) => Promise<boolean>;
  onBlockPeer: (peerId: string) => Promise<void>;
  onStartCall?: (callType: CallKind) => void;
  emergencyKillSwitchActive?: boolean;
  onAdminInstantPurgeMedia?: (msg: ChatMessage) => Promise<void> | void;
  onSubmitModerationAppeal?: (
    appealText: string
  ) => Promise<{ ok: boolean; error?: string; sentAt?: string }>;
  onCooldownExpired?: () => Promise<void> | void;
  activeLiveLocationMessageId?: string | null;
  onStartLiveLocationWatch?: (
    msg: ChatMessage,
    payload: LiveLocationPayload
  ) => void;
  onStopLiveLocation?: (messageId?: string) => Promise<void> | void;
  activeJoinedLiveLocationMessageId?: string | null;
  joiningLiveLocationMessageId?: string | null;
  liveLocationPeerOverlays?: Record<string, LiveLocationPeerPin | null>;
  onJoinLiveLocation?: (
    msg: ChatMessage,
    payload: LiveLocationPayload
  ) => Promise<void> | void;
  onStopJoinedLiveLocation?: (messageId?: string) => Promise<void> | void;
  focusMessageId?: string | null;
  onClearFocusMessageId?: () => void;
}

const MAX_VOICE_NOTE_SECONDS = 120;
const MAX_CHAT_VIDEO_SECONDS = 30;
const LONG_PRESS_MS = 450;
const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;
const APPEAL_RULE_LABEL = 'User Appeal / Maafinama';

async function warmOrRefreshSupabaseSession(
  forceRefresh = false
): Promise<RecoverAndSyncAuthResult> {
  return recoverAndSyncAuthSession(supabase.auth, { force: forceRefresh });
}

function isUploadAuthStaleError(err: unknown): boolean {
  if (!err) return false;
  const msg = (
    err instanceof Error ? err.message : String(err)
  ).toLowerCase();
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 0;
  return (
    status === 401 ||
    status === 403 ||
    msg.includes('jwt') ||
    msg.includes('unauthorized') ||
    msg.includes('token') ||
    msg.includes('401')
  );
}

async function readVideoDurationSecondsSafe(file: File): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  try {
    return await new Promise<number | null>((resolve) => {
      let settled = false;
      const done = (val: number | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        resolve(val);
      };
      const timer = window.setTimeout(() => done(null), 2500);
      video.onloadedmetadata = () => {
        const d = video.duration;
        done(Number.isFinite(d) && d > 0 ? d : null);
      };
      video.onerror = () => done(null);
      video.src = url;
    });
  } finally {
    try {
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
}

function formatCooldownClockLabel(
  banUntil: string | null | undefined,
  nowMs: number
): { label: string; hms: string; remainingMs: number } | null {
  if (!banUntil) return null;
  const targetMs = new Date(banUntil).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const remainingMs = targetMs - nowMs;
  if (remainingMs <= 0) return null;
  const totalSec = Math.ceil(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const label =
    days > 0
      ? `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`
      : `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  const totalHours = Math.floor(totalSec / 3600);
  const hms = `${pad(totalHours)}:${pad(mins)}:${pad(secs)}`;
  return { label, hms, remainingMs };
}

function parseAppealReplyFromWarning(
  rawMessage: string | null | undefined
): { status: 'reply' | 'rejected' | 'approved'; text: string } | null {
  const msg = (rawMessage || '').trim();
  if (!msg) return null;
  if (msg.startsWith('[APPEAL_REPLY]')) {
    return {
      status: 'reply',
      text: msg.replace(/^\[APPEAL_REPLY\]\s*/, '').trim(),
    };
  }
  if (msg.startsWith('[APPEAL_REJECTED]')) {
    return {
      status: 'rejected',
      text: msg.replace(/^\[APPEAL_REJECTED\]\s*/, '').trim(),
    };
  }
  if (msg.startsWith('[APPEAL_APPROVED]')) {
    return {
      status: 'approved',
      text: msg.replace(/^\[APPEAL_APPROVED\]\s*/, '').trim(),
    };
  }
  return null;
}

function readCachedLastAppeal(
  userId: string
): { text: string; sentAt: string } | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.localStorage.getItem(
      `fdc_last_moderation_appeal_${userId}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { text?: unknown; sentAt?: unknown };
    if (typeof parsed?.text === 'string' && typeof parsed?.sentAt === 'string') {
      return { text: parsed.text, sentAt: parsed.sentAt };
    }
    return null;
  } catch {
    return null;
  }
}

interface EmojiPickerPanelProps {
  onSelectEmoji: (emoji: string) => void;
  onClose: () => void;
  activeReactionEmoji?: string;
  headerHint?: string;
  className?: string;
  hideHeader?: boolean;
}

const EmojiPickerPanel: React.FC<EmojiPickerPanelProps> = ({
  onSelectEmoji,
  onClose,
  activeReactionEmoji,
  headerHint,
  className = '',
  hideHeader = false,
}) => {
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() =>
    readRecentEmojis()
  );
  const [activeCatId, setActiveCatId] = useState<EmojiCategoryId>(() =>
    readRecentEmojis().length > 0 ? 'recent' : 'smileys'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const gridRef = useRef<HTMLDivElement | null>(null);

  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const currentCategory = useMemo(
    () =>
      EMOJI_CATEGORY_META.find((c) => c.id === activeCatId) ||
      EMOJI_CATEGORY_META[1],
    [activeCatId]
  );

  const searchResults = useMemo(
    () => (isSearching ? searchEmojiCatalog(trimmedQuery, 240) : []),
    [isSearching, trimmedQuery]
  );

  const displayedEmojis = useMemo(() => {
    if (isSearching) {
      return searchResults.map((entry) => entry.emoji);
    }
    if (activeCatId === 'recent') {
      return recentEmojis.length > 0
        ? recentEmojis
        : Array.from(DEFAULT_QUICK_RECENT_EMOJIS);
    }
    return EMOJI_CATALOG_BY_CATEGORY[activeCatId].map((entry) => entry.emoji);
  }, [activeCatId, isSearching, recentEmojis, searchResults]);

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.scrollTop = 0;
    }
  }, [activeCatId, trimmedQuery]);

  const handlePickEmoji = useCallback(
    (emoji: string) => {
      setRecentEmojis(recordRecentEmoji(emoji));
      onSelectEmoji(emoji);
    },
    [onSelectEmoji]
  );

  const handleSelectCategory = useCallback((catId: EmojiCategoryId) => {
    setSearchQuery('');
    setActiveCatId(catId);
  }, []);

  const isRecentEmptyFallback =
    !isSearching && activeCatId === 'recent' && recentEmojis.length === 0;

  return (
    <div className={`bg-white flex flex-col select-none ${className}`}>
      {!hideHeader && (
        <div className="px-3 py-2 border-b border-[#E2EBE4] flex items-center justify-between gap-2 bg-[#FAFBF9]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm leading-none" aria-hidden="true">
              {isSearching ? '🔍' : currentCategory.icon}
            </span>
            <span className="text-xs font-semibold text-[#0F2419] truncate">
              {isSearching ? 'Search results' : currentCategory.label}
            </span>
            {headerHint && (
              <span className="text-[11px] text-[#4A6355] truncate">
                · {headerHint}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emoji picker"
            className="w-7 h-7 rounded-full hover:bg-[#E2EBE4]/60 text-[#4A6355] hover:text-[#0F2419] flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Instant English / Hinglish Search Bar */}
      <div className="px-2.5 pt-2 pb-1.5 border-b border-[#E2EBE4]/80 bg-[#FAFBF9]">
        <div className="relative flex items-center">
          <Search
            className="w-3.5 h-3.5 text-[#5A7263] absolute left-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                e.preventDefault();
                e.stopPropagation();
                setSearchQuery('');
              }
            }}
            placeholder="Search emojis... (dua, heart, tea, rose)"
            aria-label="Search emojis"
            autoComplete="off"
            spellCheck={false}
            className="w-full h-8 pl-8 pr-16 rounded-lg bg-white border border-[#D4E2D7] focus:border-[#15803D] focus:outline-none focus:ring-2 focus:ring-[#15803D]/15 text-xs text-[#0F2419] placeholder:text-[#6B8274]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear emoji search"
              className="absolute right-1.5 w-6 h-6 rounded-full hover:bg-[#E2EBE4]/70 text-[#4A6355] hover:text-[#0F2419] flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="absolute right-2.5 text-[10px] font-medium text-[#6B8274] pointer-events-none tabular-nums">
              {TOTAL_EMOJI_COUNT.toLocaleString()}+
            </span>
          )}
        </div>
      </div>

      {/* Category Label Strip */}
      <div className="px-3 py-1 bg-white flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#5A7263]">
        <span className="truncate">
          {isSearching
            ? `Matches for "${trimmedQuery}"`
            : isRecentEmptyFallback
              ? 'Recent · Quick picks'
              : currentCategory.label}
        </span>
        <span className="shrink-0 tabular-nums text-[#6B8274]">
          {displayedEmojis.length}
        </span>
      </div>

      {/* Scrollable Emoji Grid */}
      <div
        ref={gridRef}
        className="px-2 pb-2 h-[212px] overflow-y-auto overscroll-contain"
      >
        {isSearching && displayedEmojis.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-4">
            <span className="text-2xl leading-none" aria-hidden="true">
              🔍
            </span>
            <p className="text-xs text-[#4A6355]">
              No emojis found for &ldquo;{trimmedQuery}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3 py-1 rounded-md text-[11px] font-semibold text-[#15803D] bg-[#DCFCE7]/80 hover:bg-[#DCFCE7] transition-colors"
            >
              Clear search
            </button>
          </div>
        ) : (
          <>
            {isRecentEmptyFallback && (
              <p className="px-1 pb-1.5 text-[11px] text-[#5A7263]">
                Recently used emojis appear here automatically.
              </p>
            )}
            <div className="grid grid-cols-8 sm:grid-cols-9 gap-0.5 content-start">
              {displayedEmojis.map((emoji, idx) => {
                const isActive = activeReactionEmoji === emoji;
                return (
                  <button
                    key={`${isSearching ? 's' : activeCatId}-${emoji}-${idx}`}
                    type="button"
                    onClick={() => handlePickEmoji(emoji)}
                    aria-label={`Select emoji ${emoji}`}
                    className={`h-9 rounded-lg text-[21px] leading-none flex items-center justify-center transition-transform active:scale-90 ${
                      isActive
                        ? 'bg-[#DCFCE7] ring-1 ring-[#15803D]/50'
                        : 'hover:bg-[#F2F6F3]'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 8-Category Tab Bar */}
      <div
        role="tablist"
        aria-label="Emoji categories"
        className="px-1.5 py-1 border-t border-[#E2EBE4] bg-[#FAFBF9] grid grid-cols-8 gap-0.5"
      >
        {EMOJI_CATEGORY_META.map((cat) => {
          const isSelected = !isSearching && cat.id === currentCategory.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-label={cat.label}
              title={cat.label}
              onClick={() => handleSelectCategory(cat.id)}
              className={`relative h-9 rounded-lg text-[17px] leading-none flex items-center justify-center transition-colors ${
                isSelected
                  ? 'bg-[#DCFCE7]/85 text-[#14532D]'
                  : 'hover:bg-[#E2EBE4]/55 opacity-70 hover:opacity-100'
              }`}
            >
              <span aria-hidden="true">{cat.icon}</span>
              {isSelected && (
                <span className="absolute bottom-0.5 inset-x-2 h-0.5 rounded-full bg-[#15803D]" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const QUOTE_LINE_PREFIX = '↩️ ';
const TRANSLATION_CACHE_KEY = 'fdc_hi_translations_v1';
const READ_MORE_CHAR_LIMIT = 380;
const READ_MORE_LINE_LIMIT = 8;

function truncateWhatsAppText(text: string): {
  isTruncated: boolean;
  previewText: string;
} {
  if (!text) return { isTruncated: false, previewText: '' };
  const lines = text.split('\n');
  const exceedsLines = lines.length > READ_MORE_LINE_LIMIT;
  const exceedsChars = text.length > READ_MORE_CHAR_LIMIT;
  if (!exceedsLines && !exceedsChars) {
    return { isTruncated: false, previewText: text };
  }

  let candidate = exceedsLines
    ? lines.slice(0, READ_MORE_LINE_LIMIT).join('\n')
    : text;

  if (candidate.length > READ_MORE_CHAR_LIMIT) {
    const sliced = candidate.slice(0, READ_MORE_CHAR_LIMIT);
    const lastSpace = sliced.lastIndexOf(' ');
    candidate =
      lastSpace > READ_MORE_CHAR_LIMIT - 45
        ? sliced.slice(0, lastSpace)
        : sliced;
  }

  return {
    isTruncated: true,
    previewText: candidate.trimEnd(),
  };
}

const CHAT_URL_PATTERN = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

function splitTrailingUrlPunctuation(rawToken: string): {
  urlToken: string;
  trailing: string;
} {
  let urlToken = rawToken;
  let trailing = '';

  while (urlToken.length > 0) {
    const lastChar = urlToken[urlToken.length - 1];
    if ('.,!?;:\'"’”>`'.includes(lastChar)) {
      trailing = lastChar + trailing;
      urlToken = urlToken.slice(0, -1);
      continue;
    }
    if (lastChar === ')' || lastChar === ']') {
      const openChar = lastChar === ')' ? '(' : '[';
      const openCount = urlToken.split(openChar).length - 1;
      const closeCount = urlToken.split(lastChar).length - 1;
      if (closeCount > openCount) {
        trailing = lastChar + trailing;
        urlToken = urlToken.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { urlToken, trailing };
}

function normalizeSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function getSafeHostname(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, '');
  } catch {
    return urlStr;
  }
}

interface CachedHindiTranslation {
  src: string;
  hi: string;
}

function readHindiTranslationCache(): Record<string, CachedHindiTranslation> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedHindiTranslation>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeHindiTranslationCache(
  cache: Record<string, CachedHindiTranslation>
): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(cache);
    const trimmed =
      entries.length > 400 ? Object.fromEntries(entries.slice(-400)) : cache;
    window.localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const secs = Math.floor(totalSeconds);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function isVideoMedia(msg: ChatMessage): boolean {
  const path = (msg.media_path || '').toLowerCase();
  const url = (msg.media_url || '').toLowerCase();
  if (
    path.includes('/voice-') ||
    path.startsWith('voice-') ||
    path.includes('/doc-') ||
    path.startsWith('doc-')
  ) {
    return false;
  }
  if (path.includes('/video-') || path.startsWith('video-')) return true;
  if (url.includes('/video-')) return true;
  return /\.(mp4|mov|m4v|3gp)(\?|$)/i.test(path || url);
}

export function isVoiceNoteMedia(msg: ChatMessage): boolean {
  if (isVideoMedia(msg)) return false;
  const path = (msg.media_path || '').toLowerCase();
  const url = (msg.media_url || '').toLowerCase();
  if (path.includes('/voice-') || path.startsWith('voice-')) return true;
  if (url.includes('/voice-')) return true;
  return /\.(webm|ogg|m4a|mp3|wav)(\?|$)/i.test(path || url);
}

export function isPdfDocumentMedia(msg: ChatMessage): boolean {
  const path = (msg.media_path || '').toLowerCase();
  const url = (msg.media_url || '').toLowerCase();
  if (path.includes('/doc-') || path.startsWith('doc-') || path.endsWith('.pdf')) {
    return true;
  }
  if (url.includes('/doc-')) return true;
  return /\.pdf(\?|$)/i.test(path || url);
}

const PDF_DOC_PREFIX = '📄 ';

function sanitizePdfDisplayName(rawName: string): string {
  const cleaned = (rawName || '')
    .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Document.pdf';
}

interface ParsedPdfDocumentMeta {
  fileName: string;
  formattedSize: string;
  caption: string;
}

function parsePdfDocumentMeta(bodyText: string): ParsedPdfDocumentMeta {
  const trimmed = (bodyText || '').trim();
  const match = trimmed.match(
    /^📄\s+(.+?)\s+·\s+([0-9.]+\s*(?:B|KB|MB|GB))(?:\n{1,2}([\s\S]*))?$/i
  );
  if (match) {
    return {
      fileName: sanitizePdfDisplayName(match[1]),
      formattedSize: match[2].trim(),
      caption: (match[3] || '').trim(),
    };
  }
  return {
    fileName: 'Document.pdf',
    formattedSize: 'PDF Document',
    caption: trimmed,
  };
}

function parseBroadcastBody(body: string): {
  isBroadcast: boolean;
  cleanBody: string;
} {
  if (!body) return { isBroadcast: false, cleanBody: body };
  const trimmedStart = body.trimStart();
  const match = trimmedStart.match(
    /^📢\s*Broadcast(?:\s*[:—-]\s*|\r?\n+|\s+)/i
  );
  if (match) {
    return {
      isBroadcast: true,
      cleanBody: trimmedStart.slice(match[0].length).trimStart(),
    };
  }
  if (/^📢\s*Broadcast$/i.test(trimmedStart.trim())) {
    return { isBroadcast: true, cleanBody: '' };
  }
  return { isBroadcast: false, cleanBody: body };
}

interface ParsedQuotedMessage {
  quoteAuthor: string | null;
  quoteSnippet: string | null;
  body: string;
}

function parseQuotedContent(raw: string): ParsedQuotedMessage {
  if (!raw || !raw.startsWith(QUOTE_LINE_PREFIX)) {
    return { quoteAuthor: null, quoteSnippet: null, body: raw };
  }
  const splitIdx = raw.indexOf('\n\n');
  const headerLine = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
  const body = splitIdx >= 0 ? raw.slice(splitIdx + 2) : '';
  const withoutPrefix = headerLine.slice(QUOTE_LINE_PREFIX.length);
  const colonIdx = withoutPrefix.indexOf(': ');
  if (colonIdx <= 0) {
    return { quoteAuthor: null, quoteSnippet: null, body: raw };
  }
  return {
    quoteAuthor: withoutPrefix.slice(0, colonIdx).trim(),
    quoteSnippet: withoutPrefix.slice(colonIdx + 2).trim(),
    body,
  };
}

function buildReplyPreviewSnippet(
  msg: ChatMessage,
  isMediaExpiredOrBroken: boolean
): string {
  const parsed = parseQuotedContent(msg.content || '');
  const broadcastParsed = parseBroadcastBody(parsed.body);
  const cleanRaw = broadcastParsed.isBroadcast
    ? broadcastParsed.cleanBody
    : parsed.body;
  const gifParsed = parseGifMessageMarker(cleanRaw);
  const cardParsed = !gifParsed.isGif
    ? parseIslamicCardMarker(cleanRaw)
    : { isCard: false, card: null, caption: cleanRaw };
  const liveLocParsed =
    !gifParsed.isGif && !cardParsed.isCard
      ? parseLiveLocationMarker(cleanRaw)
      : { isLiveLocation: false, payload: null, caption: cleanRaw };
  const cleanBody = cleanRaw.replace(/\s+/g, ' ').trim();
  if (msg.media_url && !isMediaExpiredOrBroken) {
    if (isPdfDocumentMedia(msg)) {
      const pdfMeta = parsePdfDocumentMeta(parsed.body);
      const combined = pdfMeta.caption
        ? `📄 ${pdfMeta.fileName} · ${pdfMeta.caption}`
        : `📄 ${pdfMeta.fileName}`;
      return combined.length > 80 ? `${combined.slice(0, 77)}...` : combined;
    }
    const mediaTag = isVoiceNoteMedia(msg)
      ? '🎤 Voice note'
      : isVideoMedia(msg)
        ? '🎥 Video'
        : '📷 Photo';
    const combined = cleanBody ? `${mediaTag} · ${cleanBody}` : mediaTag;
    return combined.length > 80 ? `${combined.slice(0, 77)}...` : combined;
  }
  if (cardParsed.isCard && cardParsed.card) {
    const label = cardParsed.caption
      ? `🕌 ${cardParsed.card.title} · ${cardParsed.caption}`
      : `🕌 ${cardParsed.card.title}`;
    return label.length > 80 ? `${label.slice(0, 77)}...` : label;
  }
  if (liveLocParsed.isLiveLocation && liveLocParsed.payload) {
    return isLiveLocationPayloadActive(liveLocParsed.payload)
      ? '📍 Live Location'
      : '📍 Live Location Ended';
  }
  if (gifParsed.isGif) {
    const label = gifParsed.caption ? `🎞️ GIF · ${gifParsed.caption}` : '🎞️ GIF';
    return label.length > 80 ? `${label.slice(0, 77)}...` : label;
  }
  const text = broadcastParsed.isBroadcast
    ? `📢 ${cleanBody || 'Broadcast message'}`
    : cleanBody || 'Message';
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

const VOICE_WAVEFORM_BAR_COUNT = 30;

function buildVoiceWaveformBars(seedKey: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < VOICE_WAVEFORM_BAR_COUNT; i++) {
    hash ^= (i + 1) * 0x9e3779b1;
    hash = Math.imul(hash, 16777619);
    const rand = ((hash >>> 0) % 1000) / 1000;
    const edgeTaper =
      0.72 +
      0.28 * Math.sin(((i + 0.5) / VOICE_WAVEFORM_BAR_COUNT) * Math.PI);
    const contour = 0.65 + 0.35 * Math.abs(Math.sin(i * 0.58 + rand * 1.4));
    const height = Math.max(
      0.22,
      Math.min(1, (0.28 + rand * 0.72) * edgeTaper * contour)
    );
    bars.push(Number(height.toFixed(3)));
  }
  return bars;
}

interface VoiceNotePlayerProps {
  messageId: string;
  src: string;
  isMine: boolean;
  isDark?: boolean;
  onExpiredOrError: () => void;
}

const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({
  messageId,
  src,
  isMine,
  isDark = false,
  onExpiredOrError,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const scrubbingPointerIdRef = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [animTimeSec, setAnimTimeSec] = useState(0);
  const [transcriptEntry, setTranscriptEntry] =
    useState<CachedVoiceTranscript | null>(() =>
      getCachedVoiceTranscript(messageId)
    );
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [transcriptExpanded, setTranscriptExpanded] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  useEffect(() => {
    const cached = getCachedVoiceTranscript(messageId);
    setTranscriptEntry(cached);
    setTranscriptError(null);
    setTranscriptExpanded(false);
    setCopiedTranscript(false);
  }, [messageId]);

  const handleTranscribeClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (transcribing) return;

    if (transcriptEntry) {
      setTranscriptExpanded((prev) => !prev);
      return;
    }

    setTranscribing(true);
    setTranscriptError(null);
    try {
      const result = await transcribeVoiceNote({ messageId, src });
      setTranscriptEntry(result);
      setTranscriptExpanded(true);
    } catch (err) {
      setTranscriptError(
        err instanceof Error
          ? err.message
          : 'Unable to transcribe this voice note.'
      );
    } finally {
      setTranscribing(false);
    }
  };

  const handleCopyTranscript = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!transcriptEntry?.transcript) return;
    try {
      await navigator.clipboard.writeText(transcriptEntry.transcript);
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const baseBars = useMemo(() => buildVoiceWaveformBars(src), [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const handleEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const handlePause = () => setPlaying(false);
    const handlePlay = () => setPlaying(true);

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('durationchange', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('play', handlePlay);

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('durationchange', handleLoadedMetadata);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('play', handlePlay);
    };
  }, [src]);

  // Smooth 60fps waveform animation & playback head sync while playing
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;

    const tick = (now: number) => {
      const audio = audioRef.current;
      if (audio) {
        setCurrentTime(audio.currentTime || 0);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
      }
      setAnimTimeSec(now / 1000);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playing]);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      try {
        await audio.play();
      } catch {
        onExpiredOrError();
      }
    }
  };

  const seekFromClientX = (clientX: number) => {
    const audio = audioRef.current;
    const trackEl = waveformRef.current;
    const effectiveDuration =
      Number.isFinite(audio?.duration) && (audio?.duration || 0) > 0
        ? audio!.duration
        : duration;
    if (!audio || !trackEl || !effectiveDuration) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / rect.width)
    );
    const targetTime = ratio * effectiveDuration;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
    if (effectiveDuration !== duration) {
      setDuration(effectiveDuration);
    }
  };

  const progressRatio =
    duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  return (
    <div className="min-w-[224px] sm:min-w-[258px] py-0.5 select-none space-y-1.5">
      <div className="flex items-center gap-2.5">
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onError={onExpiredOrError}
        />

        <button
          type="button"
          onClick={togglePlay}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          aria-label={playing ? 'Pause voice note' : 'Play voice note'}
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-2xs transition-transform active:scale-95 ${
            isMine
              ? 'bg-white text-[#15803D] hover:bg-white/95'
              : 'bg-[#15803D] text-white hover:bg-[#14532D]'
          }`}
        >
          {playing ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div
            ref={waveformRef}
            role="slider"
            aria-label="Voice note playback progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration || 0)}
            aria-valuenow={Math.round(currentTime)}
            tabIndex={0}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              scrubbingPointerIdRef.current = e.pointerId;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore capture error
              }
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (scrubbingPointerIdRef.current !== e.pointerId) return;
              e.stopPropagation();
              seekFromClientX(e.clientX);
            }}
            onPointerUp={(e) => {
              if (scrubbingPointerIdRef.current === e.pointerId) {
                scrubbingPointerIdRef.current = null;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }
            }}
            onPointerCancel={(e) => {
              if (scrubbingPointerIdRef.current === e.pointerId) {
                scrubbingPointerIdRef.current = null;
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              seekFromClientX(e.clientX);
            }}
            onKeyDown={(e) => {
              const audio = audioRef.current;
              if (!audio || !duration) return;
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                audio.currentTime = Math.min(duration, audio.currentTime + 2);
                setCurrentTime(audio.currentTime);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                audio.currentTime = Math.max(0, audio.currentTime - 2);
                setCurrentTime(audio.currentTime);
              }
            }}
            className="h-7 flex items-center justify-between gap-[2px] cursor-pointer touch-pan-y"
          >
            {baseBars.map((baseHeight, idx) => {
              const barCenterRatio = (idx + 0.5) / baseBars.length;
              const isPlayed =
                progressRatio > 0 && barCenterRatio <= progressRatio;
              const distFromHead = Math.abs(barCenterRatio - progressRatio);
              const isPlayhead = playing && distFromHead < 0.045;

              let heightRatio = baseHeight;
              if (playing) {
                const wave =
                  Math.sin(animTimeSec * 8.4 + idx * 0.65) * 0.22 +
                  Math.cos(animTimeSec * 5.2 - idx * 0.38) * 0.14;
                const playheadBoost =
                  Math.max(0, 1 - distFromHead / 0.18) * 0.22;
                heightRatio = Math.max(
                  0.2,
                  Math.min(1, baseHeight + wave * (0.45 + playheadBoost))
                );
              }

              const barHeightPx = Math.round(5 + heightRatio * 21);

              const colorClass = isMine
                ? isPlayed
                  ? isPlayhead
                    ? 'bg-[#D1FAE5]'
                    : 'bg-white'
                  : 'bg-white/35'
                : isPlayed
                  ? isPlayhead
                    ? 'bg-[#128C7E]'
                    : 'bg-[#25D366]'
                  : 'bg-[#94A3B8]/45';

              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  style={{ height: `${barHeightPx}px` }}
                  className={`w-[2.5px] sm:w-[3px] rounded-full shrink-0 ${
                    !playing ? 'transition-all duration-150' : 'transition-colors duration-75'
                  } ${colorClass}`}
                />
              );
            })}
          </div>

          <div
            className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${
              isMine
                ? 'text-white/80'
                : isDark
                  ? 'text-[#9EB5AC]'
                  : 'text-[#4A6355]'
            }`}
          >
            <span>
              {playing || currentTime > 0
                ? formatDurationSeconds(currentTime)
                : formatDurationSeconds(duration)}
            </span>
            <span className="flex items-center gap-1">
              <Mic className="w-2.5 h-2.5" />
              Voice Note
            </span>
          </div>
        </div>
      </div>

      {/* On-demand Dialect-Aware Transcribe Action Row */}
      <div
        className="flex items-center justify-between gap-2 pt-0.5"
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleTranscribeClick}
          disabled={transcribing}
          aria-expanded={transcriptEntry ? transcriptExpanded : undefined}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors active:scale-95 disabled:opacity-70 ${
            isMine
              ? 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              : isDark
                ? 'bg-[#1F342C] hover:bg-[#284238] text-[#D1FAE5] border border-[#2F4E42]'
                : 'bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#14532D] border border-[#BBF7D0]'
          }`}
        >
          {transcribing ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              <span>Transcribing...</span>
            </>
          ) : transcriptEntry ? (
            <>
              <FileText className="w-3 h-3 shrink-0" />
              <span>{transcriptExpanded ? 'Hide Transcript' : 'Show Transcript'}</span>
              {transcriptExpanded ? (
                <ChevronUp className="w-3 h-3 shrink-0 opacity-80" />
              ) : (
                <ChevronDown className="w-3 h-3 shrink-0 opacity-80" />
              )}
            </>
          ) : (
            <>
              <FileText className="w-3 h-3 shrink-0" />
              <span>Transcribe</span>
            </>
          )}
        </button>

        {transcriptEntry && !transcriptExpanded && (
          <span
            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm ${
              isMine
                ? 'bg-white/12 text-white/85'
                : isDark
                  ? 'bg-[#1A2D26] text-[#9EB5AC]'
                  : 'bg-[#F0FDF4] text-[#4A6355]'
            }`}
          >
            {transcriptEntry.language}
          </span>
        )}
      </div>

      {transcriptError && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={`text-[11px] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 ${
            isMine
              ? 'bg-black/20 text-red-100 border border-red-200/30'
              : isDark
                ? 'bg-red-950/50 text-red-200 border border-red-800/50'
                : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <span className="line-clamp-2">{transcriptError}</span>
          <button
            type="button"
            onClick={handleTranscribeClick}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      {transcriptEntry && transcriptExpanded && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={`rounded-lg px-2.5 py-2 space-y-1.5 select-text ${
            isMine
              ? 'bg-black/18 text-white border border-white/15'
              : isDark
                ? 'bg-[#12221D] text-[#E6F4EE] border border-[#284238]'
                : 'bg-[#F7FCF9] text-[#112A1B] border border-[#D1FAE5]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-sm ${
                isMine
                  ? 'bg-white/15 text-white/90'
                  : isDark
                    ? 'bg-[#1F342C] text-[#A7F3D0]'
                    : 'bg-[#DCFCE7] text-[#14532D]'
              }`}
            >
              {transcriptEntry.language}
            </span>
            <button
              type="button"
              onClick={handleCopyTranscript}
              aria-label="Copy voice note transcript"
              className={`inline-flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-sm transition-colors ${
                isMine
                  ? 'hover:bg-white/15 text-white/90'
                  : isDark
                    ? 'hover:bg-[#1F342C] text-[#A7F3D0]'
                    : 'hover:bg-[#DCFCE7] text-[#15803D]'
              }`}
            >
              {copiedTranscript ? (
                <>
                  <Check className="w-3 h-3" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap break-words">
            {transcriptEntry.transcript}
          </p>
        </div>
      )}
    </div>
  );
};

export const ChatWindow: React.FC<ChatWindowProps> = ({
  currentUser,
  peer,
  messages,
  wallpaperId,
  wallpaperClass = 'chat-theme-masjid-emerald',
  isPeerOnline = false,
  isPeerTyping = false,
  peerLastSeen = null,
  onTypingActivity,
  onVoiceRecordingActivity,
  onSendMessage,
  onToggleReaction,
  onDeleteMessage,
  onAutoPurgeUnsafeLink,
  onClearChat,
  onNotifyToast,
  onOpenSafetyShield,
  onOpenSafeCheckInWithPeer,
  onSetSafeCheckOutDestination,
  onRequestPeerVerification,
  onBlockPeer,
  onStartCall,
  emergencyKillSwitchActive = false,
  onAdminInstantPurgeMedia,
  onSubmitModerationAppeal,
  onCooldownExpired,
  activeLiveLocationMessageId = null,
  onStartLiveLocationWatch,
  onStopLiveLocation,
  activeJoinedLiveLocationMessageId = null,
  joiningLiveLocationMessageId = null,
  liveLocationPeerOverlays = {},
  onJoinLiveLocation,
  onStopJoinedLiveLocation,
  focusMessageId = null,
  onClearFocusMessageId,
}) => {
  const activeTheme = getChatTheme(wallpaperId);
  const effectiveWallpaperClass = wallpaperId
    ? activeTheme.wallpaperClass
    : wallpaperClass;
  const canUploadVideo = Boolean(currentUser.can_upload_video);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [pendingPhoto, setPendingPhoto] =
    useState<CompressedImageResult | null>(null);
  const [editorMediaFiles, setEditorMediaFiles] = useState<File[]>([]);
  const [pendingPdf, setPendingPdf] = useState<{
    file: File;
    name: string;
    sizeLabel: string;
  } | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [locationLockAccuracyMeters, setLocationLockAccuracyMeters] = useState<
    number | null
  >(null);
  const [liveLocationPickerOpen, setLiveLocationPickerOpen] = useState(false);
  const [startingLiveLocation, setStartingLiveLocation] = useState(false);
  const [liveLocationAccuracyMeters, setLiveLocationAccuracyMeters] = useState<
    number | null
  >(null);
  const [pendingApproximateLocation, setPendingApproximateLocation] = useState<{
    latitude: number | null;
    longitude: number | null;
    accuracyMeters: number | null;
    approximateOnly: boolean;
    streetLabel: string | null;
  } | null>(null);
  const [sendingApproximatePin, setSendingApproximatePin] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [brokenMediaIds, setBrokenMediaIds] = useState<Record<string, boolean>>(
    {}
  );
  const [showSafetyMenu, setShowSafetyMenu] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [restrictionNowMs, setRestrictionNowMs] = useState<number>(() =>
    Date.now()
  );
  const expiredCooldownKeyRef = useRef<string | null>(null);
  const [appealDraft, setAppealDraft] = useState('');
  const [sendingAppeal, setSendingAppeal] = useState(false);
  const [appealStatusMsg, setAppealStatusMsg] = useState<string | null>(null);
  const [appealErrorMsg, setAppealErrorMsg] = useState<string | null>(null);
  const [lastSentAppeal, setLastSentAppeal] = useState<{
    text: string;
    sentAt: string;
  } | null>(() => readCachedLastAppeal(currentUser.id));

  useEffect(() => {
    setLastSentAppeal(readCachedLastAppeal(currentUser.id));
  }, [currentUser.id]);

  // 1-second live countdown ticker for non-Super-Admin temporary cooldowns (auto-unlocks at 00:00:00)
  useEffect(() => {
    if (
      isProtectedSuperAdmin(currentUser) ||
      currentUser.is_permanently_blocked ||
      !currentUser.ban_until
    ) {
      expiredCooldownKeyRef.current = null;
      return;
    }
    const targetMs = new Date(currentUser.ban_until).getTime();
    if (!Number.isFinite(targetMs)) return;

    const tick = () => {
      const now = Date.now();
      setRestrictionNowMs(now);
      if (now >= targetMs && expiredCooldownKeyRef.current !== currentUser.ban_until) {
        expiredCooldownKeyRef.current = currentUser.ban_until ?? null;
        void onCooldownExpired?.();
      }
    };

    tick();
    if (Date.now() >= targetMs) return;
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [
    currentUser.id,
    currentUser.role,
    currentUser.email,
    currentUser.ban_until,
    currentUser.is_permanently_blocked,
    onCooldownExpired,
  ]);

  // WhatsApp-style Long-Press Multi-Selection, Reaction Bar, Reply Quote & Lightbox states
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([]);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(
    null
  );
  const [showInputEmojiPicker, setShowInputEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [reactionPlacement, setReactionPlacement] = useState<'above' | 'below'>(
    'above'
  );
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [lightboxMessage, setLightboxMessage] = useState<ChatMessage | null>(
    null
  );
  const [deleteDialogMessages, setDeleteDialogMessages] = useState<
    ChatMessage[]
  >([]);
  const [deletingAction, setDeletingAction] = useState<
    'everyone' | 'me' | null
  >(null);
  const [deleteDownloadedMediaFromDevice, setDeleteDownloadedMediaFromDevice] =
    useState(true);
  const [showClearChatDialog, setShowClearChatDialog] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [activeLinkUrl, setActiveLinkUrl] = useState<string | null>(null);
  const [downloadingMedia, setDownloadingMedia] = useState(false);

  // WhatsApp-style Quick Forward ("Forward to...") multi-select sheet state
  type ForwardRecipientProfile = Pick<
    FamilyProfile,
    | 'id'
    | 'full_name'
    | 'avatar_url'
    | 'family_relation'
    | 'custom_title'
    | 'role'
    | 'verification_status'
    | 'is_blocked'
    | 'is_permanently_blocked'
  >;
  const [forwardMessages, setForwardMessages] = useState<ChatMessage[]>([]);
  const [forwardRecipients, setForwardRecipients] = useState<
    ForwardRecipientProfile[]
  >([]);
  const [forwardLoadingRecipients, setForwardLoadingRecipients] =
    useState(false);
  const [forwardLoadError, setForwardLoadError] = useState<string | null>(null);
  const [forwardUnacceptedCount, setForwardUnacceptedCount] = useState(0);
  const [forwardSearchQuery, setForwardSearchQuery] = useState('');
  const [forwardSelectedRecipientIds, setForwardSelectedRecipientIds] =
    useState<string[]>([]);
  const [forwardCaption, setForwardCaption] = useState('');
  const [forwardingBusy, setForwardingBusy] = useState(false);

  // Load approved verified family members with accepted chats when "Forward to..." modal opens
  useEffect(() => {
    if (forwardMessages.length === 0) return;
    let cancelled = false;
    setForwardLoadingRecipients(true);
    setForwardLoadError(null);

    const loadRecipients = async () => {
      try {
        const [profilesRes, requestsRes] = await Promise.all([
          supabase
            .from('profiles')
            .select(
              'id, full_name, avatar_url, family_relation, custom_title, role, verification_status, is_blocked, is_permanently_blocked'
            )
            .neq('id', currentUser.id)
            .eq('verification_status', 'verified')
            .order('full_name', { ascending: true }),
          supabase
            .from('chat_requests')
            .select('sender_id, receiver_id, status')
            .or(
              `sender_id.eq.${currentUser.id},receiver_id.eq.${currentUser.id}`
            )
            .eq('status', 'accepted'),
        ]);

        if (cancelled) return;

        if (profilesRes.error) {
          throw profilesRes.error;
        }

        const acceptedIds = new Set<string>();
        if (Array.isArray(requestsRes.data)) {
          for (const req of requestsRes.data as Array<{
            sender_id: string;
            receiver_id: string;
            status: string;
          }>) {
            if (req.status !== 'accepted') continue;
            const otherId =
              req.sender_id === currentUser.id
                ? req.receiver_id
                : req.sender_id;
            if (otherId) acceptedIds.add(otherId);
          }
        }
        // Current active chat peer is always an eligible fallback when verified
        if (peer?.id && peer.id !== currentUser.id) {
          acceptedIds.add(peer.id);
        }

        const rawProfiles = (profilesRes.data ||
          []) as ForwardRecipientProfile[];
        const activeVerified = rawProfiles.filter(
          (p) => !p.is_blocked && !p.is_permanently_blocked
        );
        const eligible = activeVerified
          .filter((p) => acceptedIds.has(p.id))
          .sort((a, b) => {
            // Put other family members before the current chat peer for quick cross-chat forwarding
            if (a.id === peer.id && b.id !== peer.id) return 1;
            if (b.id === peer.id && a.id !== peer.id) return -1;
            return (a.full_name || '').localeCompare(b.full_name || '');
          });

        setForwardRecipients(eligible);
        setForwardUnacceptedCount(
          Math.max(0, activeVerified.length - eligible.length)
        );
      } catch {
        if (cancelled) return;
        setForwardLoadError(
          'Could not load family members. Check your internet connection and try again.'
        );
        // Keep current peer selectable if fallback is safe
        if (
          peer?.id &&
          peer.id !== currentUser.id &&
          !peer.is_blocked &&
          !peer.is_permanently_blocked
        ) {
          setForwardRecipients([
            {
              id: peer.id,
              full_name: peer.full_name,
              avatar_url: peer.avatar_url,
              family_relation: peer.family_relation,
              custom_title: peer.custom_title,
              role: peer.role,
              verification_status: peer.verification_status,
              is_blocked: peer.is_blocked,
              is_permanently_blocked: peer.is_permanently_blocked,
            },
          ]);
        } else {
          setForwardRecipients([]);
        }
      } finally {
        if (!cancelled) {
          setForwardLoadingRecipients(false);
        }
      }
    };

    void loadRecipients();
    return () => {
      cancelled = true;
    };
  }, [forwardMessages.length, currentUser.id, peer]);
  const [cachedMediaByMsgId, setCachedMediaByMsgId] = useState<
    Record<
      string,
      {
        objectUrl: string;
        blob: Blob;
        kind: CachedMediaKind;
        isWatermarked: boolean;
        fileName?: string;
      }
    >
  >({});
  const cachedObjectUrlsRef = useRef<string[]>([]);
  const [videoPosterByMsgId, setVideoPosterByMsgId] = useState<
    Record<string, string>
  >({});
  const [videoDurationByMsgId, setVideoDurationByMsgId] = useState<
    Record<string, number>
  >({});
  const [remoteMediaSizeByMsgId, setRemoteMediaSizeByMsgId] = useState<
    Record<string, number>
  >({});
  const [sessionRevealedMediaIds, setSessionRevealedMediaIds] = useState<
    Record<string, boolean>
  >({});
  const [inlineMediaDownloadByMsgId, setInlineMediaDownloadByMsgId] = useState<
    Record<string, { percent: number; indeterminate: boolean }>
  >({});
  const inlineDownloadAbortRef = useRef<Record<string, AbortController>>({});
  const attemptedVideoPosterRef = useRef<Set<string>>(new Set());
  const attemptedMediaSizeRef = useRef<Set<string>>(new Set());

  // Fullscreen Video Lightbox Player controls state
  const lightboxVideoRef = useRef<HTMLVideoElement | null>(null);
  const [lightboxVideoPlaying, setLightboxVideoPlaying] = useState(false);
  const [lightboxVideoCurrentTime, setLightboxVideoCurrentTime] = useState(0);
  const [lightboxVideoDuration, setLightboxVideoDuration] = useState(0);
  const [lightboxVideoHudVisible, setLightboxVideoHudVisible] = useState(true);

  // Reset fullscreen video player state when switching or closing lightbox
  useEffect(() => {
    setLightboxVideoPlaying(false);
    setLightboxVideoCurrentTime(0);
    setLightboxVideoDuration(
      lightboxMessage ? videoDurationByMsgId[lightboxMessage.id] || 0 : 0
    );
    setLightboxVideoHudVisible(true);
  }, [lightboxMessage?.id]);

  // Abort any in-flight inline media downloads when unmounting or switching chat peer
  useEffect(() => {
    const controllers = inlineDownloadAbortRef.current;
    return () => {
      Object.values(controllers).forEach((ctrl) => {
        try {
          ctrl.abort();
        } catch {
          // ignore
        }
      });
    };
  }, [peer.id]);

  // Best-effort first-frame JPEG poster & duration extraction for video bubbles so Android
  // WebView displays the actual opening frame + `0:10` badge instead of a black box.
  useEffect(() => {
    let cancelled = false;
    const candidates: Array<{ id: string; url: string }> = [];

    for (const msg of messages) {
      if (
        !msg?.id ||
        msg._isUploading ||
        isDeletedMessage(msg) ||
        isModerationRemovedContent(msg.content)
      ) {
        continue;
      }
      const cached = cachedMediaByMsgId[msg.id];
      const isVid = cached ? cached.kind === 'video' : isVideoMedia(msg);
      if (!isVid || isExpired24hVideoMessage(msg)) continue;

      const existingDur = getCachedVideoDuration(msg.id);
      if (existingDur && !videoDurationByMsgId[msg.id]) {
        setVideoDurationByMsgId((prev) =>
          prev[msg.id] === existingDur ? prev : { ...prev, [msg.id]: existingDur }
        );
      }

      const existingMem = getCachedVideoPoster(msg.id);
      if (existingMem) {
        if (!videoPosterByMsgId[msg.id]) {
          setVideoPosterByMsgId((prev) =>
            prev[msg.id] === existingMem ? prev : { ...prev, [msg.id]: existingMem }
          );
        }
        continue;
      }

      const sourceUrl = cached?.objectUrl || msg.media_url;
      if (!sourceUrl) continue;
      const attemptKey = `${msg.id}::${cached?.objectUrl ? 'blob' : 'remote'}`;
      if (attemptedVideoPosterRef.current.has(attemptKey)) continue;
      attemptedVideoPosterRef.current.add(attemptKey);
      candidates.push({ id: msg.id, url: sourceUrl });
    }

    if (candidates.length === 0) return;

    void (async () => {
      for (const item of candidates) {
        if (cancelled) return;
        const poster = await captureVideoFirstFramePoster(item.id, item.url);
        if (cancelled) return;
        const dur = getCachedVideoDuration(item.id);
        if (dur) {
          setVideoDurationByMsgId((prev) =>
            prev[item.id] === dur ? prev : { ...prev, [item.id]: dur }
          );
        }
        if (poster) {
          setVideoPosterByMsgId((prev) =>
            prev[item.id] === poster ? prev : { ...prev, [item.id]: poster }
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [messages, cachedMediaByMsgId, videoPosterByMsgId, videoDurationByMsgId]);

  // Lightweight HEAD / 1-byte Range probe for uncached incoming photo/video sizes
  // so blurred WhatsApp bubbles display actual file size pills (`↓ 76 kB`, `↓ 1.2 MB`).
  useEffect(() => {
    let cancelled = false;
    const toProbe: Array<{ id: string; url: string }> = [];

    for (const msg of messages) {
      if (
        !msg?.id ||
        msg._isUploading ||
        msg.sender_id === currentUser.id ||
        !msg.media_url ||
        isDeletedMessage(msg) ||
        isModerationRemovedContent(msg.content)
      ) {
        continue;
      }
      if (cachedMediaByMsgId[msg.id]?.objectUrl) continue;
      if (isVoiceNoteMedia(msg) || isPdfDocumentMedia(msg)) continue;

      const existingSize = getCachedRemoteMediaSize(msg.id);
      if (existingSize) {
        if (!remoteMediaSizeByMsgId[msg.id]) {
          setRemoteMediaSizeByMsgId((prev) =>
            prev[msg.id] === existingSize ? prev : { ...prev, [msg.id]: existingSize }
          );
        }
        continue;
      }
      if (attemptedMediaSizeRef.current.has(msg.id)) continue;
      attemptedMediaSizeRef.current.add(msg.id);
      toProbe.push({ id: msg.id, url: msg.media_url });
    }

    if (toProbe.length === 0) return;

    void (async () => {
      for (const item of toProbe) {
        if (cancelled) return;
        const size = await probeRemoteMediaSizeBytes(item.id, item.url);
        if (cancelled || !size) continue;
        setRemoteMediaSizeByMsgId((prev) =>
          prev[item.id] === size ? prev : { ...prev, [item.id]: size }
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [messages, cachedMediaByMsgId, currentUser.id, remoteMediaSizeByMsgId]);

  const handleCancelInlineMediaDownload = (msgId: string) => {
    const ctrl = inlineDownloadAbortRef.current[msgId];
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // ignore
      }
      delete inlineDownloadAbortRef.current[msgId];
    }
    setInlineMediaDownloadByMsgId((prev) => {
      if (!prev[msgId]) return prev;
      const next = { ...prev };
      delete next[msgId];
      return next;
    });
  };

  // Downloads an uncached incoming photo/video into local IndexedDB MediaCache with
  // real progress %, removing the WhatsApp blur once cached.
  const handleCacheIncomingMedia = async (
    msg: ChatMessage,
    kind: 'photo' | 'video'
  ) => {
    if (!msg?.id || !msg.media_url) return;
    if (inlineMediaDownloadByMsgId[msg.id]) return;

    const existingIdb = await getCachedMedia(currentUser.id, msg.id).catch(
      () => null
    );
    if (existingIdb?.blob && existingIdb.blob.size > 0) {
      setSessionRevealedMediaIds((prev) => ({ ...prev, [msg.id]: true }));
      return;
    }

    const controller = new AbortController();
    inlineDownloadAbortRef.current[msg.id] = controller;
    setInlineMediaDownloadByMsgId((prev) => ({
      ...prev,
      [msg.id]: { percent: 0, indeterminate: true },
    }));

    try {
      const cleanUrl = stripVideoPreviewFragment(msg.media_url);
      const maxBytes =
        kind === 'video' ? MAX_CACHEABLE_VIDEO_BYTES : MAX_CACHEABLE_ITEM_BYTES;

      let downloadedBlob: Blob | null = null;
      const resumable = await fetchMediaBlobResumable(cleanUrl, {
        ownerUid: currentUser.id,
        messageId: msg.id,
        maxBytes,
        signal: controller.signal,
        onProgress: (percent) => {
          setInlineMediaDownloadByMsgId((prev) => {
            if (!prev[msg.id]) return prev;
            return {
              ...prev,
              [msg.id]: {
                percent: Math.max(4, Math.min(99, percent)),
                indeterminate: false,
              },
            };
          });
        },
      });

      if (resumable.aborted || controller.signal.aborted) {
        return;
      }

      if (resumable.blob && resumable.blob.size > 0) {
        downloadedBlob = resumable.blob;
      } else if (!resumable.permanentFailure) {
        // Fallback plain fetch if Range requests failed transiently
        try {
          const resp = await fetch(cleanUrl, { signal: controller.signal });
          if (resp.ok) {
            const b = await resp.blob();
            if (b && b.size > 0) downloadedBlob = b;
          }
        } catch {
          // handled below
        }
      }

      if (controller.signal.aborted) return;

      if (!downloadedBlob) {
        if (resumable.permanentFailure) {
          setBrokenMediaIds((prev) => ({ ...prev, [msg.id]: true }));
          notifyUser(
            kind === 'video'
              ? 'Video is no longer available on server.'
              : 'Photo is no longer available on server.'
          );
        } else {
          notifyUser('Download paused — check internet connection and tap again.');
        }
        return;
      }

      setInlineMediaDownloadByMsgId((prev) => ({
        ...prev,
        [msg.id]: { percent: 98, indeterminate: false },
      }));

      let blobToStore: Blob = downloadedBlob;
      let isWatermarked = false;
      if (kind === 'photo') {
        let tempUrl: string | null = null;
        try {
          tempUrl = URL.createObjectURL(downloadedBlob);
          blobToStore = await renderWatermarkedImageBlob(tempUrl);
          isWatermarked = true;
        } catch {
          isWatermarked = false;
        } finally {
          if (tempUrl) {
            try {
              URL.revokeObjectURL(tempUrl);
            } catch {
              // ignore
            }
          }
        }
      }

      const shortId = msg.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
      const cleanMime =
        (blobToStore.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg'))
          .split(';')[0]
          .trim()
          .toLowerCase();

      if (kind === 'video' || isWatermarked) {
        await putCachedMedia(currentUser.id, {
          messageId: msg.id,
          peerId: peer.id,
          kind,
          blob: blobToStore,
          mimeType: cleanMime,
          isWatermarked: kind === 'photo' ? true : false,
          fileName:
            kind === 'video'
              ? `FamilyDeenChat_video_${shortId}.mp4`
              : `FamilyDeenChat_photo_${shortId}.jpg`,
        });
      }

      // Optimistically capture crisp local poster + duration if video
      if (kind === 'video') {
        let localPosterUrl: string | null = null;
        try {
          localPosterUrl = URL.createObjectURL(blobToStore);
          const poster = await captureVideoFirstFramePoster(
            msg.id,
            localPosterUrl
          );
          const dur = getCachedVideoDuration(msg.id);
          if (dur) {
            setVideoDurationByMsgId((prev) => ({ ...prev, [msg.id]: dur }));
          }
          if (poster) {
            setVideoPosterByMsgId((prev) => ({ ...prev, [msg.id]: poster }));
          }
        } finally {
          if (localPosterUrl) {
            try {
              URL.revokeObjectURL(localPosterUrl);
            } catch {
              // ignore
            }
          }
        }
      }

      setSessionRevealedMediaIds((prev) => ({ ...prev, [msg.id]: true }));
    } finally {
      delete inlineDownloadAbortRef.current[msg.id];
      setInlineMediaDownloadByMsgId((prev) => {
        if (!prev[msg.id]) return prev;
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadPeerMediaCache = async () => {
      const records = await listCachedMediaByPeer(currentUser.id, peer.id);
      if (cancelled) return;

      const nextMap: Record<
        string,
        {
          objectUrl: string;
          blob: Blob;
          kind: CachedMediaKind;
          isWatermarked: boolean;
          fileName?: string;
        }
      > = {};
      const nextUrls: string[] = [];

      for (const rec of records) {
        if (rec.kind === 'photo' && !rec.isWatermarked) continue;
        try {
          const objectUrl = URL.createObjectURL(rec.blob);
          nextUrls.push(objectUrl);
          nextMap[rec.messageId] = {
            objectUrl,
            blob: rec.blob,
            kind: rec.kind,
            isWatermarked: rec.isWatermarked,
            fileName: rec.fileName,
          };
        } catch {
          // ignore blob URL errors
        }
      }

      const prevUrls = cachedObjectUrlsRef.current;
      cachedObjectUrlsRef.current = nextUrls;
      setCachedMediaByMsgId(nextMap);
      window.setTimeout(() => {
        for (const u of prevUrls) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            // ignore
          }
        }
      }, 400);
    };

    void loadPeerMediaCache();

    const handleCacheUpdate = (ev: Event) => {
      const custom = ev as CustomEvent<{ ownerUid?: string; peerId?: string | null }>;
      if (custom.detail?.ownerUid && custom.detail.ownerUid !== currentUser.id) {
        return;
      }
      if (custom.detail?.peerId && custom.detail.peerId !== peer.id) {
        return;
      }
      void loadPeerMediaCache();
    };

    window.addEventListener(MEDIA_CACHE_UPDATED_EVENT, handleCacheUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(MEDIA_CACHE_UPDATED_EVENT, handleCacheUpdate);
      for (const u of cachedObjectUrlsRef.current) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
      cachedObjectUrlsRef.current = [];
    };
  }, [currentUser.id, peer.id]);

  // Free Hindi Translation State + Persistent localStorage Cache
  const [translationCache, setTranslationCache] = useState<
    Record<string, CachedHindiTranslation>
  >(() => readHindiTranslationCache());
  const [expandedTranslations, setExpandedTranslations] = useState<
    Record<string, boolean>
  >({});
  const [translatingMsgIds, setTranslatingMsgIds] = useState<
    Record<string, boolean>
  >({});
  const [translationErrors, setTranslationErrors] = useState<
    Record<string, string>
  >({});
  const [expandedLongMsgIds, setExpandedLongMsgIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedLongTransIds, setExpandedLongTransIds] = useState<
    Record<string, boolean>
  >({});

  // Voice Note Recording State
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadingVoice, setUploadingVoice] = useState(false);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);

  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceActionRef = useRef<'cancel' | 'send' | null>(null);
  const voiceMountGenRef = useRef<number>(0);
  const typingClearTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const isLocallyTypingRef = useRef<boolean>(false);
  const onVoiceRecordingRef = useRef(onVoiceRecordingActivity);
  onVoiceRecordingRef.current = onVoiceRecordingActivity;
  const autoPurgedLinkMsgIdsRef = useRef<Set<string>>(new Set());
  const isSuperAdminActor = isProtectedSuperAdmin(currentUser);

  const [linkNowMs, setLinkNowMs] = useState<number>(() => Date.now());
  const [linkInspectionByUrl, setLinkInspectionByUrl] = useState<
    Record<
      string,
      {
        safe: boolean;
        verdict: 'safe' | 'unsafe';
        normalizedUrl: string | null;
        hostname: string | null;
        categoryLabel: string;
        siteType: string;
        reasonLabel: string | null;
        warningMessage: string | null;
      }
    >
  >({});
  const requestedLinkInspectionsRef = useRef<Set<string>>(new Set());

  const latestQuarantineExpiryMs = useMemo(() => {
    let maxExpiry = 0;
    for (const m of messages) {
      if (
        isDeletedMessage(m) ||
        isModerationRemovedContent(m.content) ||
        !m.content ||
        parseLiveLocationMarker(m.content).isLiveLocation
      ) {
        continue;
      }
      const linkInspectTarget = stripVerifiedGifMarkersForLinkScan(m.content);
      if (!linkInspectTarget) continue;
      const externalUrls = extractChatExternalUrls(linkInspectTarget);
      const inspection =
        externalUrls.length === 0
          ? inspectChatLinkSafety(linkInspectTarget)
          : null;
      if (externalUrls.length === 0 && (!inspection?.hasLinks || inspection.hasUnsafeLinks)) {
        continue;
      }
      const createdMs = new Date(m.created_at).getTime();
      if (Number.isFinite(createdMs)) {
        const expiry = createdMs + LINK_QUARANTINE_HOLD_MS;
        if (expiry > maxExpiry) maxExpiry = expiry;
      }
    }
    return maxExpiry;
  }, [messages]);

  const hasActiveQuarantinedLinks =
    latestQuarantineExpiryMs > 0 && linkNowMs < latestQuarantineExpiryMs;

  const hasActiveExpiringMedia = useMemo(
    () =>
      messages.some((m) => {
        if (!m.media_expires_at || isDeletedMessage(m)) return false;
        const expiryMs = new Date(m.media_expires_at).getTime();
        return Number.isFinite(expiryMs) && expiryMs > linkNowMs;
      }),
    [messages, linkNowMs]
  );

  useEffect(() => {
    setLinkNowMs(Date.now());
  }, [messages.length, latestQuarantineExpiryMs]);

  useEffect(() => {
    if (!hasActiveQuarantinedLinks) return;
    const intervalId = window.setInterval(() => {
      setLinkNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [hasActiveQuarantinedLinks]);

  useEffect(() => {
    if (!hasActiveExpiringMedia) return;
    const intervalId = window.setInterval(() => {
      setLinkNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(intervalId);
  }, [hasActiveExpiringMedia]);

  useEffect(() => {
    const urlsToInspect: string[] = [];
    for (const m of messages) {
      if (
        isDeletedMessage(m) ||
        isModerationRemovedContent(m.content) ||
        !m.content ||
        parseLiveLocationMarker(m.content).isLiveLocation
      ) {
        continue;
      }
      const extracted = extractChatExternalUrls(
        stripVerifiedGifMarkersForLinkScan(m.content)
      );
      for (const rawUrl of extracted) {
        const lowerUrl = rawUrl.toLowerCase();
        if (
          lowerUrl.includes('.supabase.co/storage/') ||
          lowerUrl.includes('.supabase.in/storage/') ||
          lowerUrl.includes('/chat-media/') ||
          lowerUrl.includes('/verification-videos/')
        ) {
          continue;
        }
        if (requestedLinkInspectionsRef.current.has(rawUrl)) continue;
        requestedLinkInspectionsRef.current.add(rawUrl);
        urlsToInspect.push(rawUrl);
      }
    }

    if (urlsToInspect.length === 0) return;

    let cancelled = false;
    const inspectEndpoint = buildBackendApiUrl('/api/inspect-link');

    void (async () => {
      let accessToken: string | null = null;
      if (inspectEndpoint) {
        try {
          const { data: sessData } = await supabase.auth.getSession();
          accessToken = sessData?.session?.access_token ?? null;
        } catch {
          accessToken = null;
        }
      }

      for (const rawUrl of urlsToInspect) {
        if (cancelled) return;
        const localVerdict = inspectSingleChatUrl(rawUrl);
        let resolvedEntry = {
          safe: localVerdict.safe,
          verdict: localVerdict.verdict,
          normalizedUrl: localVerdict.normalizedUrl,
          hostname: localVerdict.hostname,
          categoryLabel: localVerdict.categoryLabel,
          siteType: localVerdict.siteType,
          reasonLabel: localVerdict.reasonLabel,
          warningMessage: localVerdict.safe ? null : LINK_WARNING_POLICY_TEXT,
        };

        if (inspectEndpoint && accessToken) {
          try {
            const resp = await fetch(inspectEndpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({ url: rawUrl }),
            });
            if (resp.ok) {
              const json = (await resp.json()) as Partial<typeof resolvedEntry> & {
                skipped?: boolean;
              };
              if (!json.skipped && typeof json.safe === 'boolean') {
                resolvedEntry = {
                  safe: json.safe && localVerdict.safe,
                  verdict:
                    json.safe && localVerdict.safe ? 'safe' : 'unsafe',
                  normalizedUrl:
                    json.safe && localVerdict.safe
                      ? json.normalizedUrl || localVerdict.normalizedUrl
                      : null,
                  hostname: json.hostname || localVerdict.hostname,
                  categoryLabel:
                    !json.safe && json.categoryLabel
                      ? json.categoryLabel
                      : !localVerdict.safe
                        ? localVerdict.categoryLabel
                        : json.categoryLabel || localVerdict.categoryLabel,
                  siteType:
                    !json.safe && json.siteType
                      ? json.siteType
                      : !localVerdict.safe
                        ? localVerdict.siteType
                        : json.siteType || localVerdict.siteType,
                  reasonLabel:
                    !json.safe && json.reasonLabel
                      ? json.reasonLabel
                      : localVerdict.reasonLabel,
                  warningMessage:
                    json.safe && localVerdict.safe
                      ? null
                      : json.warningMessage || LINK_WARNING_POLICY_TEXT,
                };
              }
            }
          } catch {
            // Offline or unreachable server — deterministic local verdict stays authoritative
          }
        }

        if (!cancelled) {
          setLinkInspectionByUrl((prev) => ({
            ...prev,
            [rawUrl]: resolvedEntry,
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [messages]);

  useEffect(() => {
    if (!onAutoPurgeUnsafeLink) return;
    for (const m of messages) {
      if (
        isDeletedMessage(m) ||
        isModerationRemovedContent(m.content) ||
        !m.content ||
        m.id.startsWith('temp-')
      ) {
        continue;
      }
      if (
        extractChatExternalUrls(stripVerifiedGifMarkersForLinkScan(m.content))
          .length > 0
      ) {
        continue;
      }
      const canPurgeInDb = m.sender_id === currentUser.id || isSuperAdminActor;
      if (!canPurgeInDb || autoPurgedLinkMsgIdsRef.current.has(m.id)) {
        continue;
      }
      const safety = inspectChatLinkSafety(m.content);
      if (safety.hasUnsafeLinks) {
        autoPurgedLinkMsgIdsRef.current.add(m.id);
        void onAutoPurgeUnsafeLink(m);
      }
    }
  }, [messages, currentUser.id, isSuperAdminActor, onAutoPurgeUnsafeLink]);

  const notifyUser = (msg: string) => {
    if (onNotifyToast) {
      onNotifyToast(msg);
    } else {
      setFeedback(msg);
      window.setTimeout(() => setFeedback(null), 3000);
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const stopTypingEmission = () => {
    if (typingClearTimerRef.current) {
      window.clearTimeout(typingClearTimerRef.current);
      typingClearTimerRef.current = null;
    }
    if (isLocallyTypingRef.current) {
      isLocallyTypingRef.current = false;
      lastTypingSentAtRef.current = 0;
      onTypingActivity?.(false);
    }
  };

  const stopVoiceResources = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, peer.id]);

  useEffect(() => {
    voiceMountGenRef.current += 1;
    clearLongPressTimer();
    setSelectedMessageIds([]);
    setReactionPickerMsgId(null);
    setShowInputEmojiPicker(false);
    setShowAttachMenu(false);
    setReplyingTo(null);
    setLightboxMessage(null);
    setDeleteDialogMessages([]);
    setDeletingAction(null);
    setShowClearChatDialog(false);
    setClearingChat(false);
    setActiveLinkUrl(null);
    setPendingPhoto(null);
    setEditorMediaFiles([]);
    setPendingPdf(null);
    setUploadingPdf(false);
    setMediaError(null);
    // Cancel any active voice recording if switching peers
    if (
      audioRecorderRef.current &&
      audioRecorderRef.current.state === 'recording'
    ) {
      voiceActionRef.current = 'cancel';
      try {
        audioRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopVoiceResources();
    stopTypingEmission();
    setIsRecordingVoice(false);
    setRecordingSeconds(0);
  }, [peer.id]);

  useEffect(() => {
    onVoiceRecordingRef.current?.(isRecordingVoice);
  }, [isRecordingVoice]);

  useEffect(() => {
    return () => {
      voiceMountGenRef.current += 1;
      clearLongPressTimer();
      voiceActionRef.current = 'cancel';
      if (
        audioRecorderRef.current &&
        audioRecorderRef.current.state === 'recording'
      ) {
        try {
          audioRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopVoiceResources();
      stopTypingEmission();
      onVoiceRecordingRef.current?.(false);
    };
  }, []);

  // Register in-chat overlays/drawers with priority back-stack (highest priority closes first)
  useBackHandler(
    forwardMessages.length > 0 && !forwardingBusy,
    () => setForwardMessages([]),
    38
  );
  useEffect(() => {
    if (!focusMessageId) return;
    const timer = window.setTimeout(() => {
      const targetEl = document.getElementById(`chat-msg-${focusMessageId}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onClearFocusMessageId?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusMessageId, messages.length, peer.id, onClearFocusMessageId]);

  useBackHandler(
    liveLocationPickerOpen && !startingLiveLocation,
    () => setLiveLocationPickerOpen(false),
    36
  );
  useBackHandler(Boolean(activeLinkUrl), () => setActiveLinkUrl(null), 35);
  useBackHandler(
    showClearChatDialog && !clearingChat,
    () => setShowClearChatDialog(false),
    32
  );
  const hasSelection = selectedMessageIds.length > 0;

  useBackHandler(
    deleteDialogMessages.length > 0 && !deletingAction,
    () => setDeleteDialogMessages([]),
    30
  );
  useBackHandler(
    Boolean(pendingPdf) && !uploadingPdf,
    () => setPendingPdf(null),
    26
  );
  useBackHandler(Boolean(lightboxMessage), () => setLightboxMessage(null), 25);
  useBackHandler(
    Boolean(reactionPickerMsgId || hasSelection),
    () => {
      setReactionPickerMsgId(null);
      setSelectedMessageIds([]);
    },
    18
  );
  useBackHandler(showSafetyMenu, () => setShowSafetyMenu(false), 15);
  useBackHandler(showAttachMenu, () => setShowAttachMenu(false), 14);
  useBackHandler(showInputEmojiPicker, () => setShowInputEmojiPicker(false), 12);

  // Dismiss selection, emoji pickers, attachment popover, or modals cleanly on outside tap or Escape
  useEffect(() => {
    if (
      !hasSelection &&
      !reactionPickerMsgId &&
      !showInputEmojiPicker &&
      !showAttachMenu &&
      !lightboxMessage &&
      deleteDialogMessages.length === 0 &&
      !showClearChatDialog &&
      !activeLinkUrl &&
      forwardMessages.length === 0
    ) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (forwardMessages.length > 0 && !forwardingBusy) {
          setForwardMessages([]);
        } else if (activeLinkUrl) {
          setActiveLinkUrl(null);
        } else if (showClearChatDialog && !clearingChat) {
          setShowClearChatDialog(false);
        } else if (deleteDialogMessages.length > 0 && !deletingAction) {
          setDeleteDialogMessages([]);
        } else if (lightboxMessage) {
          setLightboxMessage(null);
        } else if (reactionPickerMsgId) {
          setReactionPickerMsgId(null);
        } else if (hasSelection) {
          setSelectedMessageIds([]);
        } else if (showAttachMenu) {
          setShowAttachMenu(false);
        } else if (showInputEmojiPicker) {
          setShowInputEmojiPicker(false);
        }
      }
    };

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        (hasSelection || reactionPickerMsgId) &&
        !target?.closest('[data-whatsapp-selection-ui="true"]')
      ) {
        setReactionPickerMsgId(null);
        setSelectedMessageIds([]);
      }
      if (
        showInputEmojiPicker &&
        !target?.closest('[data-emoji-picker-ui="true"]')
      ) {
        setShowInputEmojiPicker(false);
      }
      if (showAttachMenu && !target?.closest('[data-attach-menu-ui="true"]')) {
        setShowAttachMenu(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside, {
      passive: true,
    });
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
    };
  }, [
    hasSelection,
    reactionPickerMsgId,
    showInputEmojiPicker,
    showAttachMenu,
    lightboxMessage,
    deleteDialogMessages.length,
    deletingAction,
    showClearChatDialog,
    clearingChat,
    activeLinkUrl,
    forwardMessages.length,
    forwardingBusy,
  ]);

  // Selected messages resolved in chronological order
  const selectedMessages = useMemo(() => {
    if (selectedMessageIds.length === 0) return [];
    const idSet = new Set(selectedMessageIds);
    return messages
      .filter((m) => idSet.has(m.id))
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
  }, [messages, selectedMessageIds]);

  const singleSelectedMessage =
    selectedMessages.length === 1 ? selectedMessages[0] : null;

  // Prune IDs removed from feed & close expanded reaction picker whenever selection count !== 1
  useEffect(() => {
    if (selectedMessageIds.length === 0) return;
    const existingIds = new Set(messages.map((m) => m.id));
    const filtered = selectedMessageIds.filter((id) => existingIds.has(id));
    if (filtered.length !== selectedMessageIds.length) {
      setSelectedMessageIds(filtered);
    }
    if (filtered.length !== 1) {
      setReactionPickerMsgId(null);
    }
  }, [messages, selectedMessageIds]);

  // Auto-resize WhatsApp-style text input up to 96px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draft]);

  const clearSelection = () => {
    setSelectedMessageIds([]);
    setReactionPickerMsgId(null);
  };

  const toggleMessageSelection = (msgId: string) => {
    setShowSafetyMenu(false);
    setSelectedMessageIds((prev) => {
      const exists = prev.includes(msgId);
      const next = exists ? prev.filter((id) => id !== msgId) : [...prev, msgId];
      if (next.length !== 1) {
        setReactionPickerMsgId(null);
      }
      return next;
    });
  };

  const openSelectionForMsg = (msgId: string, bubbleEl: HTMLElement | null) => {
    if (bubbleEl && feedContainerRef.current) {
      const bubbleRect = bubbleEl.getBoundingClientRect();
      const feedRect = feedContainerRef.current.getBoundingClientRect();
      const spaceAbove = bubbleRect.top - feedRect.top;
      setReactionPlacement(spaceAbove < 88 ? 'below' : 'above');
    } else {
      setReactionPlacement('above');
    }
    setShowSafetyMenu(false);
    setSelectedMessageIds((prev) => {
      if (prev.length === 0) return [msgId];
      if (prev.includes(msgId)) return prev;
      setReactionPickerMsgId(null);
      return [...prev, msgId];
    });
  };

  const handleBubbleTouchStart = (
    msgId: string,
    e: React.TouchEvent<HTMLDivElement>
  ) => {
    if (e.touches.length !== 1) {
      clearLongPressTimer();
      return;
    }
    const touch = e.touches[0];
    const targetEl = e.currentTarget;
    touchStartPointRef.current = { x: touch.clientX, y: touch.clientY };
    longPressTriggeredRef.current = false;
    clearLongPressTimer();

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(30);
      } catch {
        // ignore vibration unsupported errors
      }
      openSelectionForMsg(msgId, targetEl);
      window.setTimeout(() => {
        longPressTriggeredRef.current = false;
      }, 450);
    }, LONG_PRESS_MS);
  };

  const handleBubbleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartPointRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dist = Math.hypot(
      touch.clientX - touchStartPointRef.current.x,
      touch.clientY - touchStartPointRef.current.y
    );
    if (dist > 10) {
      clearLongPressTimer();
      touchStartPointRef.current = null;
    }
  };

  const handleBubbleTouchEndOrCancel = () => {
    clearLongPressTimer();
    touchStartPointRef.current = null;
  };

  const handleDownloadMediaCleanly = async (msg: ChatMessage) => {
    if (downloadingMedia) return;
    const memCached = cachedMediaByMsgId[msg.id];
    const idbCached =
      memCached?.blob && memCached.blob.size > 0
        ? null
        : await getCachedMedia(currentUser.id, msg.id).catch(() => null);
    const localBlob =
      memCached?.blob && memCached.blob.size > 0
        ? memCached.blob
        : idbCached?.blob && idbCached.blob.size > 0
          ? idbCached.blob
          : null;
    const localKind = memCached?.kind || idbCached?.kind;
    const localIsWatermarked = Boolean(
      memCached?.isWatermarked || idbCached?.isWatermarked
    );
    const localFileName = memCached?.fileName || idbCached?.fileName;
    const effectiveMediaUrl = memCached?.objectUrl || msg.media_url;

    if (!localBlob && !effectiveMediaUrl) return;
    setDownloadingMedia(true);
    try {
      const fetchBlobSafely = async (url: string): Promise<Blob> => {
        const cleanUrl = stripVideoPreviewFragment(url);
        let resp: Response;
        try {
          resp = await fetch(cleanUrl, { mode: 'cors' });
        } catch {
          resp = await fetch(cleanUrl);
        }
        if (!resp.ok) {
          throw new Error(`Unable to fetch media (HTTP ${resp.status})`);
        }
        const fetched = await resp.blob();
        if (!(fetched instanceof Blob) || fetched.size <= 0) {
          throw new Error('Downloaded media file is empty.');
        }
        return fetched;
      };

      const isAudio = localKind ? localKind === 'voice' : isVoiceNoteMedia(msg);
      const isPdf = localKind ? localKind === 'pdf' : isPdfDocumentMedia(msg);
      const isVideo = localKind
        ? localKind === 'video'
        : !isAudio && !isPdf && isVideoMedia(msg);
      const shortId = (msg.id || String(Date.now()))
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 8);

      if (!isAudio && !isPdf && !isVideo) {
        const photoFileName = `FamilyDeenChat_photo_${shortId}.jpg`;
        let photoBlob: Blob;

        if (localBlob && localIsWatermarked) {
          photoBlob = localBlob;
        } else {
          const rawBlob = localBlob
            ? localBlob
            : await fetchBlobSafely(effectiveMediaUrl!);
          let tempUrl: string | null = null;
          try {
            tempUrl = URL.createObjectURL(rawBlob);
            photoBlob = await renderWatermarkedImageBlob(tempUrl);
          } catch {
            try {
              photoBlob = effectiveMediaUrl
                ? await renderWatermarkedImageBlob(effectiveMediaUrl)
                : rawBlob;
            } catch {
              photoBlob = rawBlob;
            }
          } finally {
            if (tempUrl) {
              try {
                URL.revokeObjectURL(tempUrl);
              } catch {
                // ignore
              }
            }
          }
        }

        const photoMime =
          (photoBlob.type || 'image/jpeg').split(';')[0].trim().toLowerCase() ||
          'image/jpeg';
        const finalPhotoExt =
          photoMime === 'image/png'
            ? 'png'
            : photoMime === 'image/webp'
              ? 'webp'
              : 'jpg';
        const resolvedPhotoName = photoFileName.replace(
          /\.jpg$/i,
          `.${finalPhotoExt}`
        );

        const res = await saveMediaBlobToDeviceDownloads({
          blob: photoBlob,
          fileName: resolvedPhotoName,
          mimeType: photoMime,
          category: 'photo',
        });
        if (res.ok) {
          const savedName = res.fileName || resolvedPhotoName;
          recordDownloadedDeviceMedia(currentUser.id, {
            messageId: msg.id,
            fileName: savedName,
            cacheFileName: res.cacheFileName,
            nativePath: res.nativePath,
            category: 'photo',
            savedToPublic: res.savedToPublic,
          });
          notifyUser(`Saved to Phone Downloads (${savedName})`);
        } else if (!res.cancelled) {
          notifyUser(res.error || 'Could not save photo cleanly.');
        }
        return;
      }

      const blob = localBlob
        ? localBlob
        : await fetchBlobSafely(effectiveMediaUrl!);

      const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
      const ext = isPdf
        ? 'pdf'
        : isVideo
          ? mime.includes('webm')
            ? 'webm'
            : mime.includes('quicktime')
              ? 'mov'
              : 'mp4'
          : mime.includes('ogg')
            ? 'ogg'
            : mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')
              ? 'm4a'
              : mime.includes('mpeg')
                ? 'mp3'
                : 'webm';
      const parsedBody = parseQuotedContent(msg.content || '').body;
      const pdfFileName = isPdf
        ? localFileName || parsePdfDocumentMeta(parsedBody).fileName
        : null;
      const safePdfDownloadName = pdfFileName
        ? pdfFileName.toLowerCase().endsWith('.pdf')
          ? pdfFileName
          : `${pdfFileName}.pdf`
        : `FamilyDeenChat_doc_${shortId}.pdf`;
      const fileName = isPdf
        ? safePdfDownloadName
        : isVideo
          ? `FamilyDeenChat_video_${shortId}.${ext}`
          : `FamilyDeenChat_voice_${shortId}.${ext}`;

      const resolvedMime =
        mime ||
        (isPdf
          ? 'application/pdf'
          : isVideo
            ? ext === 'mov'
              ? 'video/quicktime'
              : `video/${ext}`
            : ext === 'm4a'
              ? 'audio/mp4'
              : `audio/${ext}`);

      const res = await saveMediaBlobToDeviceDownloads({
        blob,
        fileName,
        mimeType: resolvedMime,
        category: isPdf ? 'pdf' : isVideo ? 'video' : 'audio',
      });
      if (res.ok) {
        const savedName = res.fileName || fileName;
        recordDownloadedDeviceMedia(currentUser.id, {
          messageId: msg.id,
          fileName: savedName,
          cacheFileName: res.cacheFileName,
          nativePath: res.nativePath,
          category: isPdf ? 'pdf' : isVideo ? 'video' : 'audio',
          savedToPublic: res.savedToPublic,
        });
        notifyUser(`Saved to Phone Downloads (${savedName})`);
        // Also retain manually downloaded video in local IndexedDB cache for up to 24 hours
        // while its 24-hour window is still active.
        if (
          isVideo &&
          !localBlob &&
          !isExpired24hVideoMessage(msg) &&
          blob.size > 0 &&
          blob.size <= MAX_CACHEABLE_VIDEO_BYTES
        ) {
          await putCachedMedia(currentUser.id, {
            messageId: msg.id,
            peerId: peer.id,
            kind: 'video',
            blob,
            mimeType: resolvedMime,
            isWatermarked: false,
            fileName: savedName,
          });
        }
      } else if (!res.cancelled) {
        notifyUser(
          res.error || 'Could not save media cleanly. Try again when online.'
        );
      }
    } catch (err) {
      notifyUser(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save media cleanly. Try again when online.'
      );
    } finally {
      setDownloadingMedia(false);
    }
  };

  const extractCopyableMessageText = (msg: ChatMessage): string => {
    if (isDeletedMessage(msg) || isModerationRemovedContent(msg.content)) {
      return '';
    }
    const callHistory = parseCallHistoryContent(msg.content);
    if (callHistory) {
      return callHistory.label.trim();
    }
    const parsed = parseQuotedContent(msg.content || '');
    const rawBody = parsed.body || msg.content || '';
    const broadcastParsed = parseBroadcastBody(rawBody);
    const bodyForMarkers = broadcastParsed.isBroadcast
      ? broadcastParsed.cleanBody
      : rawBody;
    const gifParsed = parseGifMessageMarker(bodyForMarkers);
    const cardParsed = !gifParsed.isGif
      ? parseIslamicCardMarker(bodyForMarkers)
      : { isCard: false, card: null, caption: bodyForMarkers };
    const liveLocParsed =
      !gifParsed.isGif && !cardParsed.isCard
        ? parseLiveLocationMarker(bodyForMarkers)
        : { isLiveLocation: false, payload: null, caption: bodyForMarkers };
    return (
      isPdfDocumentMedia(msg)
        ? parsePdfDocumentMeta(rawBody).caption
        : gifParsed.isGif
          ? gifParsed.caption
          : cardParsed.isCard
            ? cardParsed.caption || cardParsed.card?.title || ''
            : liveLocParsed.isLiveLocation && liveLocParsed.payload
              ? `https://www.google.com/maps?q=${liveLocParsed.payload.lat.toFixed(6)},${liveLocParsed.payload.lng.toFixed(6)}`
              : bodyForMarkers
    ).trim();
  };

  const handleCopyMessagesText = async (msgs: ChatMessage[]) => {
    const orderedMsgs = [...msgs].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    const textToCopy = orderedMsgs
      .map((msg) => extractCopyableMessageText(msg))
      .filter(Boolean)
      .join('\n');
    if (!textToCopy) return;
    const toastMessage =
      orderedMsgs.length > 1
        ? `${orderedMsgs.length} messages copied.`
        : 'Message copied.';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      notifyUser(toastMessage);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        notifyUser(toastMessage);
      } catch {
        notifyUser('Unable to copy text.');
      }
    }
  };

  const handleCopyLinkUrl = async (urlToCopy: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(urlToCopy);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      notifyUser('Link copied');
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = urlToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        notifyUser('Link copied');
      } catch {
        notifyUser('Unable to copy link.');
      }
    } finally {
      setActiveLinkUrl(null);
    }
  };

  const handleOpenExternalLink = (rawUrl: string) => {
    const safeUrl = normalizeSafeHttpUrl(rawUrl);
    const verdict = safeUrl ? inspectSingleChatUrl(safeUrl) : null;
    if (!safeUrl || !verdict?.safe || !verdict.normalizedUrl) {
      notifyUser('Unsafe or unverified link blocked by Family Safety AI.');
      setActiveLinkUrl(null);
      return;
    }
    setActiveLinkUrl(null);
    openExternalUrlSafely(verdict.normalizedUrl);
  };

  const renderTextWithClickableLinks = (
    text: string,
    isMine: boolean,
    msgCreatedAtIso?: string,
    msgId?: string
  ): React.ReactNode => {
    if (!text) return null;

    const createdMs = msgCreatedAtIso
      ? new Date(msgCreatedAtIso).getTime()
      : 0;
    const elapsedMs =
      msgCreatedAtIso && Number.isFinite(createdMs)
        ? Math.max(0, linkNowMs - createdMs)
        : LINK_QUARANTINE_HOLD_MS;
    const remainingMs = Math.max(0, LINK_QUARANTINE_HOLD_MS - elapsedMs);
    const isInQuarantineHold = remainingMs > 0;
    const remainingTotalSec = Math.ceil(remainingMs / 1000);
    const remainingMm = String(Math.floor(remainingTotalSec / 60)).padStart(
      2,
      '0'
    );
    const remainingSs = String(remainingTotalSec % 60).padStart(2, '0');

    const regex = new RegExp(CHAT_URL_PATTERN.source, 'gi');
    const nodes: React.ReactNode[] = [];
    const unsafeWarnings: Array<{
      token: string;
      hostname: string;
      categoryLabel: string;
      warningMessage: string;
    }> = [];
    const seenUnsafeTokens = new Set<string>();
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let tokenIdx = 0;
    let renderedQuarantineHoldNotice = false;

    while ((match = regex.exec(text)) !== null) {
      const startIndex = match.index;
      if (startIndex > lastIndex) {
        nodes.push(text.slice(lastIndex, startIndex));
      }

      const rawMatched = match[0];
      const { urlToken, trailing } = splitTrailingUrlPunctuation(rawMatched);
      const localVerdict = inspectSingleChatUrl(urlToken);
      const serverVerdict = linkInspectionByUrl[urlToken];
      const isUnsafe = Boolean(
        !localVerdict.safe || (serverVerdict && !serverVerdict.safe)
      );
      const safeUrl =
        !isUnsafe && (serverVerdict?.normalizedUrl || localVerdict.normalizedUrl)
          ? serverVerdict?.normalizedUrl || localVerdict.normalizedUrl
          : null;

      if (isInQuarantineHold) {
        renderedQuarantineHoldNotice = true;
        nodes.push(
          <span
            key={`quarantine-link-${startIndex}-${tokenIdx++}`}
            aria-disabled="true"
            className={`inline-block rounded-lg px-2 py-0.5 text-xs font-mono break-all pointer-events-none select-none cursor-not-allowed border ${
              isMine
                ? 'bg-white/10 border-white/20 text-white/65'
                : activeTheme.isDark
                  ? 'bg-slate-800/75 border-slate-600/60 text-slate-400'
                  : 'bg-slate-200/80 border-slate-300 text-slate-500'
            }`}
          >
            {urlToken}
          </span>
        );
        if (trailing) {
          nodes.push(trailing);
        }
      } else if (isUnsafe) {
        const displayHost =
          serverVerdict?.hostname || localVerdict.hostname || urlToken;
        const categoryLabel =
          (serverVerdict && !serverVerdict.safe && serverVerdict.categoryLabel) ||
          localVerdict.categoryLabel ||
          'Prohibited / Unsafe Website';
        const warningMessage =
          (serverVerdict && !serverVerdict.safe && serverVerdict.warningMessage) ||
          LINK_WARNING_POLICY_TEXT;

        nodes.push(
          <span
            key={`blocked-link-${startIndex}-${tokenIdx++}`}
            aria-disabled="true"
            className={`inline-block rounded-md px-1.5 py-0.5 text-xs font-mono break-all line-through pointer-events-none select-none cursor-not-allowed border ${
              isMine
                ? 'bg-red-950/45 border-red-300/40 text-red-100/90'
                : activeTheme.isDark
                  ? 'bg-red-950/60 border-red-500/40 text-red-300'
                  : 'bg-red-100 border-red-300 text-red-800'
            }`}
          >
            {urlToken}
          </span>
        );
        if (trailing) {
          nodes.push(trailing);
        }
        if (!seenUnsafeTokens.has(urlToken)) {
          seenUnsafeTokens.add(urlToken);
          unsafeWarnings.push({
            token: urlToken,
            hostname: displayHost,
            categoryLabel,
            warningMessage,
          });
        }
      } else if (safeUrl) {
        nodes.push(
          <button
            key={`link-${startIndex}-${tokenIdx++}`}
            type="button"
            onClick={(e) => {
              if (longPressTriggeredRef.current) {
                e.preventDefault();
                return;
              }
              e.stopPropagation();
              if (hasSelection) {
                if (msgId) toggleMessageSelection(msgId);
                return;
              }
              setShowSafetyMenu(false);
              setActiveLinkUrl(safeUrl);
            }}
            className={`inline text-left underline underline-offset-2 break-all cursor-pointer font-semibold transition-opacity active:opacity-75 ${
              isMine
                ? activeTheme.outgoingLinkClass
                : activeTheme.isDark
                  ? activeTheme.incomingLinkClass
                  : 'text-[#0F2419] decoration-[#15803D] hover:text-[#15803D]'
            }`}
          >
            {urlToken}
          </button>
        );
        if (trailing) {
          nodes.push(trailing);
        }
      } else {
        nodes.push(rawMatched);
      }

      lastIndex = startIndex + rawMatched.length;
    }

    if (lastIndex < text.length) {
      nodes.push(text.slice(lastIndex));
    }

    if (renderedQuarantineHoldNotice) {
      nodes.push(
        <span
          key="quarantine-hold-banner"
          className={`mt-1.5 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10px] font-mono tabular-nums pointer-events-none select-none border ${
            isMine
              ? 'bg-white/10 border-white/20 text-white/85'
              : activeTheme.isDark
                ? 'bg-white/10 border-white/15 text-[#CBD5E1]'
                : 'bg-slate-100 border-slate-300 text-slate-600'
          }`}
        >
          <Clock className="w-3 h-3 shrink-0" />
          <span>
            Security Scan Hold {remainingMm}:{remainingSs} — inspecting link safety...
          </span>
        </span>
      );
    }

    if (unsafeWarnings.length > 0) {
      unsafeWarnings.forEach((warn, warnIdx) => {
        nodes.push(
          <span
            key={`red-warning-card-${warnIdx}-${warn.hostname}`}
            role="alert"
            className="mt-2 block rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-left text-red-950 shadow-xs pointer-events-none select-none"
          >
            <span className="flex items-start gap-2">
              <span className="w-7 h-7 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <ShieldOff className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1 space-y-1 block">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-600 text-white">
                    {warn.categoryLabel}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-red-800 truncate">
                    {warn.hostname}
                  </span>
                </span>
                <span className="block text-xs font-semibold leading-snug text-red-900">
                  {warn.warningMessage}
                </span>
              </span>
            </span>
          </span>
        );
      });
    }

    return nodes.length > 0 ? nodes : text;
  };

  const handleToggleTranslate = async (msgId: string, sourceText: string) => {
    const cleanSource = sourceText.trim();
    if (!cleanSource) return;

    if (expandedTranslations[msgId]) {
      setExpandedTranslations((prev) => ({ ...prev, [msgId]: false }));
      return;
    }

    const cached = translationCache[msgId];
    if (cached && cached.src === cleanSource && cached.hi) {
      setTranslationErrors((prev) => {
        if (!prev[msgId]) return prev;
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      setExpandedTranslations((prev) => ({ ...prev, [msgId]: true }));
      return;
    }

    if (translatingMsgIds[msgId]) return;

    setTranslatingMsgIds((prev) => ({ ...prev, [msgId]: true }));
    setTranslationErrors((prev) => {
      if (!prev[msgId]) return prev;
      const next = { ...prev };
      delete next[msgId];
      return next;
    });

    try {
      const translateUrl = buildBackendApiUrl(
        `/api/translate?text=${encodeURIComponent(cleanSource)}&tl=hi`
      );
      if (!translateUrl) {
        throw new Error('Translation server unavailable on offline APK.');
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const resp = await fetch(translateUrl, {
        headers: accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : undefined,
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Translation server unavailable');
      }
      const data = (await resp.json()) as {
        translatedText?: string;
        error?: string;
      };
      const hindi =
        typeof data?.translatedText === 'string'
          ? data.translatedText.trim()
          : '';
      if (!hindi) {
        throw new Error(data?.error || 'Empty translation');
      }

      setTranslationCache((prev) => {
        const next = {
          ...prev,
          [msgId]: { src: cleanSource, hi: hindi },
        };
        writeHindiTranslationCache(next);
        return next;
      });
      setExpandedTranslations((prev) => ({ ...prev, [msgId]: true }));
    } catch {
      setTranslationErrors((prev) => ({
        ...prev,
        [msgId]: 'Translation failed',
      }));
    } finally {
      setTranslatingMsgIds((prev) => ({ ...prev, [msgId]: false }));
    }
  };

  const isVideoAttachmentFile = (file: File): boolean => {
    const lowerType = (file.type || '').toLowerCase();
    const lowerName = (file.name || '').toLowerCase();
    return (
      lowerType.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|avi|mkv|3gp)$/i.test(lowerName)
    );
  };

  const isPdfAttachmentFile = (file: File): boolean => {
    const lowerType = (file.type || '').toLowerCase();
    const lowerName = (file.name || '').toLowerCase();
    return lowerType === 'application/pdf' || lowerName.endsWith('.pdf');
  };

  const processSelectedPdfFile = async (file: File) => {
    setMediaError(null);
    if (file.size <= 0) {
      const msg = 'Selected PDF file is empty.';
      setMediaError(msg);
      notifyUser(msg);
      return;
    }
    if (file.size > MAX_CHAT_PDF_BYTES) {
      const msg = 'PDF must be under 5 MB to protect family storage.';
      setMediaError(msg);
      notifyUser(msg);
      return;
    }

    if (!isPdfAttachmentFile(file)) {
      const msg = 'Only PDF documents (.pdf) are supported.';
      setMediaError(msg);
      notifyUser(msg);
      return;
    }

    try {
      const headerText = await file.slice(0, 5).text();
      if (headerText !== '%PDF-') {
        const msg = 'Please select a valid PDF document.';
        setMediaError(msg);
        notifyUser(msg);
        return;
      }
    } catch {
      const msg = 'Could not read the selected PDF file.';
      setMediaError(msg);
      notifyUser(msg);
      return;
    }

    setPendingPhoto(null);
    setPendingPdf({
      file,
      name: sanitizePdfDisplayName(file.name),
      sizeLabel: formatBytesCompact(file.size),
    });
  };

  const handleIncomingGalleryOrDropFiles = async (rawFiles: File[]) => {
    if (rawFiles.length === 0) return;

    if (rawFiles.some(isVideoAttachmentFile) && !canUploadVideo) {
      notifyUser('Video upload is disabled by Super Admin to save storage');
      return;
    }

    const pdfCandidate = rawFiles.find(isPdfAttachmentFile);
    const mediaCandidates = rawFiles.filter(
      (f) =>
        (f.type || '').toLowerCase().startsWith('image/') ||
        (canUploadVideo && isVideoAttachmentFile(f))
    );

    if (mediaCandidates.length === 0 && pdfCandidate) {
      await processSelectedPdfFile(pdfCandidate);
      return;
    }

    if (mediaCandidates.length === 0) {
      setMediaError(
        canUploadVideo
          ? 'Please choose a valid JPEG, PNG, WebP photo, MP4/MOV video, or PDF.'
          : 'Please choose a valid JPEG, PNG, WebP photo or PDF.'
      );
      return;
    }

    setMediaError(null);
    setPendingPdf(null);
    setPendingPhoto(null);
    setEditorMediaFiles(mediaCandidates);
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    await handleIncomingGalleryOrDropFiles(rawFiles);
  };

  const handleSendFromMediaEditor = async (editedItems: EditedMediaSendItem[]) => {
    if (editedItems.length === 0 || sending) return;

    setSending(true);
    setMediaError(null);
    const prevReply = replyingTo;
    let usedReplyQuote = false;
    let blockedVideoAttempted = false;

    try {
      for (const item of editedItems) {
        const captionText = item.isViewOnce
          ? item.caption
            ? `👁️ View-Once · ${item.caption}`
            : '👁️ View-Once'
          : item.caption;

        let finalContent = captionText;
        if (prevReply && !usedReplyQuote) {
          const replyBrokenOrExpired =
            Boolean(brokenMediaIds[prevReply.id]) ||
            Boolean(
              prevReply.media_expires_at &&
                new Date(prevReply.media_expires_at).getTime() <= Date.now()
            );
          const quoteAuthor =
            prevReply.sender_id === currentUser.id ? 'You' : peer.full_name;
          const quoteSnippet = buildReplyPreviewSnippet(
            prevReply,
            replyBrokenOrExpired
          );
          finalContent = captionText
            ? `${QUOTE_LINE_PREFIX}${quoteAuthor}: ${quoteSnippet}\n\n${captionText}`
            : `${QUOTE_LINE_PREFIX}${quoteAuthor}: ${quoteSnippet}`;
          usedReplyQuote = true;
        }

        if (item.mediaKind === 'video') {
          if (!canUploadVideo) {
            blockedVideoAttempted = true;
            continue;
          }
          const measuredDuration = await readVideoDurationSecondsSafe(item.file);
          if (
            measuredDuration !== null &&
            measuredDuration > MAX_CHAT_VIDEO_SECONDS + 0.75
          ) {
            throw new Error(
              `Video must be ${MAX_CHAT_VIDEO_SECONDS} seconds or shorter. Please trim the clip between 8s and 30s before sending.`
            );
          }
          if (item.file.size > MAX_CHAT_VIDEO_BYTES) {
            throw new Error(
              'Video must be under 25 MB to protect family storage.'
            );
          }
          const previewUrl = URL.createObjectURL(item.file);
          await warmOrRefreshSupabaseSession(false);
          await onSendMessage(finalContent, {
            videoBlob: item.file,
            videoDataUrl: previewUrl,
            videoMimeType: item.file.type || 'video/mp4',
          });
          continue;
        }

        const compressed = await compressChatPhotoFile(item.file);

        await warmOrRefreshSupabaseSession(false);
        await onSendMessage(finalContent, {
          photoBlob: compressed.blob,
          photoDataUrl: compressed.dataUrl,
          photoMimeType: compressed.mimeType,
          moderationThumbnailDataUrl: compressed.moderationThumbnailDataUrl,
          originalFileName: item.file.name,
          rawPhotoFile: item.file,
        });
      }

      stopTypingEmission();
      setDraft('');
      setReplyingTo(null);
      setShowInputEmojiPicker(false);
      setShowAttachMenu(false);
      setEditorMediaFiles([]);

      if (blockedVideoAttempted) {
        notifyUser('Video upload is disabled by Super Admin to save storage');
      }
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Unable to send edited media.'
      );
      throw err;
    } finally {
      setSending(false);
    }
  };

  const handlePickPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedPdfFile(file);
  };

  const sendFormattedLocationPin = async (params: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    streetLabel: string | null;
    isApproximate?: boolean;
  }) => {
    const mapsUrl = `https://www.google.com/maps?q=${params.latitude.toFixed(6)},${params.longitude.toFixed(6)}`;
    const accTag =
      params.accuracyMeters !== null
        ? `±${params.accuracyMeters}m${params.isApproximate ? ' Approx' : ' GPS'}`
        : null;
    const cleanStreet = params.streetLabel?.trim() || null;
    const headerLine = cleanStreet
      ? accTag
        ? `📍 ${cleanStreet} (${accTag})`
        : `📍 ${cleanStreet}`
      : accTag
        ? `📍 Shared Location Pin (${accTag})`
        : '📍 Shared Location Pin';
    await warmOrRefreshSupabaseSession(false);
    await onSendMessage(`${headerLine}\n${mapsUrl}`);
  };

  const handleShareCurrentLocation = async () => {
    if (sharingLocation || sending || sendingApproximatePin) return;
    setShowAttachMenu(false);
    setShowInputEmojiPicker(false);
    setMediaError(null);
    setPendingApproximateLocation(null);
    setLocationLockAccuracyMeters(null);
    setSharingLocation(true);
    try {
      const gps = await capturePreciseLocationPin({
        targetAccuracyMeters: 30,
        maxWaitMs: 9500,
        coarseRejectMeters: 150,
        onProgress: ({ accuracyMeters }) => {
          setLocationLockAccuracyMeters(accuracyMeters);
        },
      });
      const isPoorAccuracy =
        gps.approximateOnly ||
        (gps.location !== null &&
          gps.accuracyMeters !== null &&
          gps.accuracyMeters > 100);

      if (isPoorAccuracy) {
        const rev = gps.location
          ? await reverseGeocodeSosAddress(
              gps.location.latitude,
              gps.location.longitude
            ).catch(() => null)
          : null;
        setPendingApproximateLocation({
          latitude: gps.location?.latitude ?? null,
          longitude: gps.location?.longitude ?? null,
          accuracyMeters: gps.accuracyMeters,
          approximateOnly: gps.approximateOnly,
          streetLabel: rev?.formattedAddress ?? null,
        });
        return;
      }

      if (!gps.location) {
        if (gps.permissionDenied && isNativeAndroidApk()) {
          setPendingApproximateLocation({
            latitude: null,
            longitude: null,
            accuracyMeters: null,
            approximateOnly: true,
            streetLabel: null,
          });
          return;
        }
        setMediaError(
          gps.error ||
            'Could not lock GPS coordinates. Please allow Precise Location access.'
        );
        return;
      }

      const rev = await reverseGeocodeSosAddress(
        gps.location.latitude,
        gps.location.longitude
      ).catch(() => null);
      await sendFormattedLocationPin({
        latitude: gps.location.latitude,
        longitude: gps.location.longitude,
        accuracyMeters: gps.accuracyMeters,
        streetLabel: rev?.formattedAddress ?? null,
        isApproximate: false,
      });
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Unable to share current location.'
      );
    } finally {
      setSharingLocation(false);
      setLocationLockAccuracyMeters(null);
    }
  };

  const handleConfirmSendApproximateLocation = async () => {
    if (
      !pendingApproximateLocation ||
      pendingApproximateLocation.latitude === null ||
      pendingApproximateLocation.longitude === null ||
      sendingApproximatePin ||
      sending
    ) {
      return;
    }
    setSendingApproximatePin(true);
    try {
      await sendFormattedLocationPin({
        latitude: pendingApproximateLocation.latitude,
        longitude: pendingApproximateLocation.longitude,
        accuracyMeters: pendingApproximateLocation.accuracyMeters,
        streetLabel: pendingApproximateLocation.streetLabel,
        isApproximate: true,
      });
      setPendingApproximateLocation(null);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Unable to share current location.'
      );
    } finally {
      setSendingApproximatePin(false);
    }
  };

  const handleStartLiveLocationShare = async (
    durationMode: LiveLocationDurationMode
  ) => {
    if (startingLiveLocation || sharingLocation || sending) return;
    setLiveLocationPickerOpen(false);
    setShowAttachMenu(false);
    setShowInputEmojiPicker(false);
    setMediaError(null);
    setLiveLocationAccuracyMeters(null);
    setStartingLiveLocation(true);
    try {
      const gps = await capturePreciseLocationPin({
        targetAccuracyMeters: 35,
        maxWaitMs: 9500,
        coarseRejectMeters: 200,
        onProgress: ({ accuracyMeters }) => {
          setLiveLocationAccuracyMeters(accuracyMeters);
        },
      });
      if (!gps.location) {
        if (gps.permissionDenied && isNativeAndroidApk()) {
          setPendingApproximateLocation({
            latitude: null,
            longitude: null,
            accuracyMeters: null,
            approximateOnly: true,
            streetLabel: null,
          });
          return;
        }
        setMediaError(
          gps.error ||
            'Could not lock GPS signal for Live Location. Ensure Location is ON.'
        );
        return;
      }

      const payload = createInitialLiveLocationPayload({
        lat: gps.location.latitude,
        lng: gps.location.longitude,
        accuracyMeters: gps.accuracyMeters,
        durationMode,
        senderName: currentUser.full_name,
        senderAvatarUrl: currentUser.avatar_url,
      });
      const markerText = buildLiveLocationMarker(payload);
      await warmOrRefreshSupabaseSession(false);
      const savedMsg = await onSendMessage(markerText);
      if (savedMsg) {
        onStartLiveLocationWatch?.(savedMsg, payload);
        notifyUser(
          durationMode === '15m'
            ? 'Live Location active for 15 minutes.'
            : durationMode === '1h'
              ? 'Live Location active for 1 hour.'
              : 'Live Location active until stopped.'
        );
      }
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Unable to start Live Location.'
      );
    } finally {
      setStartingLiveLocation(false);
      setLiveLocationAccuracyMeters(null);
    }
  };

  const handleInsertEmojiAtCursor = (emoji: string) => {
    const el = textareaRef.current;
    if (el) {
      const start =
        typeof el.selectionStart === 'number' ? el.selectionStart : draft.length;
      const end =
        typeof el.selectionEnd === 'number' ? el.selectionEnd : draft.length;
      const nextDraft = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
      setDraft(nextDraft);
      const nextCaret = start + emoji.length;
      window.requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        }
      });
    } else {
      setDraft((prev) => `${prev}${emoji}`);
    }

    const now = Date.now();
    if (!isLocallyTypingRef.current || now - lastTypingSentAtRef.current > 1500) {
      isLocallyTypingRef.current = true;
      lastTypingSentAtRef.current = now;
      onTypingActivity?.(true);
    }
    if (typingClearTimerRef.current) {
      window.clearTimeout(typingClearTimerRef.current);
    }
    typingClearTimerRef.current = window.setTimeout(() => {
      isLocallyTypingRef.current = false;
      lastTypingSentAtRef.current = 0;
      onTypingActivity?.(false);
    }, 2500);
  };

  const handleStartVoiceRecording = async () => {
    if (isRecordingVoice || uploadingVoice || sending || isCurrentUserRestricted) {
      return;
    }
    setShowInputEmojiPicker(false);
    setMediaError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError('Microphone recording is not supported in this browser.');
      return;
    }

    const startGen = voiceMountGenRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (startGen !== voiceMountGenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      audioStreamRef.current = stream;
      audioChunksRef.current = [];
      voiceActionRef.current = null;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const supportedMime =
        typeof MediaRecorder !== 'undefined'
          ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const options: MediaRecorderOptions = {
        audioBitsPerSecond: 36_000, // Compact 32-48 kbps band for free-tier storage
        ...(supportedMime ? { mimeType: supportedMime } : {}),
      };

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const action = voiceActionRef.current;
        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        stopVoiceResources();
        setIsRecordingVoice(false);

        if (action !== 'send' || chunks.length === 0) {
          setRecordingSeconds(0);
          return;
        }

        const audioBlob = new Blob(chunks, { type: mimeType });
        if (audioBlob.size < 256) {
          setRecordingSeconds(0);
          setMediaError('Voice note was too short. Please try again.');
          return;
        }

        setUploadingVoice(true);
        try {
          const warmRes = await warmOrRefreshSupabaseSession(false);
          if (warmRes.sessionDead) {
            throw new Error('Session expired, please sign in again');
          }
          let uploaded;
          try {
            uploaded = await uploadChatVoiceNoteToSupabase(
              currentUser.id,
              audioBlob
            );
          } catch (uploadErr) {
            if (!isUploadAuthStaleError(uploadErr)) {
              throw uploadErr;
            }
            const recovered = await warmOrRefreshSupabaseSession(true);
            if (!recovered.ok) {
              throw recovered.sessionDead
                ? new Error('Session expired, please sign in again')
                : uploadErr;
            }
            uploaded = await uploadChatVoiceNoteToSupabase(
              currentUser.id,
              audioBlob
            );
          }
          await onSendMessage('', {
            mediaUrl: uploaded.publicUrl,
            mediaPath: uploaded.storagePath,
            mediaExpiresAt: uploaded.expiresAt,
          });
        } catch (err) {
          setMediaError(
            err instanceof Error ? err.message : 'Unable to send voice note.'
          );
        } finally {
          setUploadingVoice(false);
          setRecordingSeconds(0);
        }
      };

      audioRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingSeconds(0);
      setIsRecordingVoice(true);

      const startedAt = Date.now();
      voiceTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= MAX_VOICE_NOTE_SECONDS) {
          handleFinishVoiceRecording('send');
        }
      }, 250);
    } catch (err) {
      stopVoiceResources();
      setIsRecordingVoice(false);
      setMediaError(
        err instanceof Error
          ? `Microphone permission denied (${err.message}).`
          : 'Please allow microphone access to send a voice note.'
      );
    }
  };

  const handleFinishVoiceRecording = (action: 'cancel' | 'send') => {
    voiceActionRef.current = action;
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    const recorder = audioRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        stopVoiceResources();
        setIsRecordingVoice(false);
        setRecordingSeconds(0);
      }
    } else {
      stopVoiceResources();
      setIsRecordingVoice(false);
      setRecordingSeconds(0);
    }
  };

  const sendCurrentDraft = async () => {
    if (isCurrentUserRestricted) return;
    const text = draft.trim();
    if (
      (!text && !pendingPhoto && !pendingPdf) ||
      sending ||
      compressingPhoto ||
      uploadingPdf
    ) {
      return;
    }

    setSending(true);
    setMediaError(null);
    const prevDraft = draft;
    const photoToSend = pendingPhoto;
    const pdfToSend = pendingPdf;
    const prevReply = replyingTo;

    let bodyContent = text;
    if (pdfToSend) {
      const docHeader = `${PDF_DOC_PREFIX}${pdfToSend.name} · ${pdfToSend.sizeLabel}`;
      bodyContent = text ? `${docHeader}\n\n${text}` : docHeader;
    }

    let finalContent = bodyContent;
    if (prevReply) {
      const replyBrokenOrExpired =
        Boolean(brokenMediaIds[prevReply.id]) ||
        Boolean(
          prevReply.media_expires_at &&
            new Date(prevReply.media_expires_at).getTime() <= Date.now()
        );
      const quoteAuthor =
        prevReply.sender_id === currentUser.id ? 'You' : peer.full_name;
      const quoteSnippet = buildReplyPreviewSnippet(
        prevReply,
        replyBrokenOrExpired
      );
      finalContent = bodyContent
        ? `${QUOTE_LINE_PREFIX}${quoteAuthor}: ${quoteSnippet}\n\n${bodyContent}`
        : `${QUOTE_LINE_PREFIX}${quoteAuthor}: ${quoteSnippet}`;
    }

    stopTypingEmission();
    setDraft('');
    setPendingPhoto(null);
    setPendingPdf(null);
    setReplyingTo(null);
    setShowInputEmojiPicker(false);
    setShowAttachMenu(false);

    try {
      const warmRes = await warmOrRefreshSupabaseSession(false);
      if (warmRes.sessionDead) {
        throw new Error('Session expired, please sign in again');
      }
      let mediaPayload: ChatMediaPayload | undefined;
      if (pdfToSend) {
        setUploadingPdf(true);
        let uploadedPdf;
        try {
          uploadedPdf = await uploadChatPdfToSupabase(
            currentUser.id,
            pdfToSend.file
          );
        } catch (uploadErr) {
          if (!isUploadAuthStaleError(uploadErr)) {
            throw uploadErr;
          }
          const recovered = await warmOrRefreshSupabaseSession(true);
          if (!recovered.ok) {
            throw recovered.sessionDead
              ? new Error('Session expired, please sign in again')
              : uploadErr;
          }
          uploadedPdf = await uploadChatPdfToSupabase(
            currentUser.id,
            pdfToSend.file
          );
        }
        mediaPayload = {
          mediaUrl: uploadedPdf.publicUrl,
          mediaPath: uploadedPdf.storagePath,
          mediaExpiresAt: uploadedPdf.expiresAt,
        };
      } else if (photoToSend) {
        mediaPayload = {
          photoBlob: photoToSend.blob,
          photoDataUrl: photoToSend.dataUrl,
          photoMimeType: photoToSend.mimeType,
          moderationThumbnailDataUrl: photoToSend.moderationThumbnailDataUrl,
        };
      }

      await onSendMessage(finalContent, mediaPayload);
    } catch (err) {
      setDraft((curr) => (curr ? curr : prevDraft));
      if (photoToSend) {
        setPendingPhoto((curr) => (curr ? curr : photoToSend));
      }
      if (pdfToSend) {
        setPendingPdf((curr) => (curr ? curr : pdfToSend));
      }
      if (prevReply) {
        setReplyingTo((curr) => (curr ? curr : prevReply));
      }
      setMediaError(
        err instanceof Error ? err.message : 'Unable to send message.'
      );
    } finally {
      setUploadingPdf(false);
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendCurrentDraft();
  };

  const handleSendQuickMarker = async (markerText: string) => {
    if (!markerText || sending || compressingPhoto || uploadingPdf || uploadingVoice) {
      return;
    }
    setSending(true);
    setMediaError(null);
    const prevReply = replyingTo;

    let finalContent = markerText;
    if (prevReply) {
      const replyBrokenOrExpired =
        Boolean(brokenMediaIds[prevReply.id]) ||
        Boolean(
          prevReply.media_expires_at &&
            new Date(prevReply.media_expires_at).getTime() <= Date.now()
        );
      const quoteAuthor =
        prevReply.sender_id === currentUser.id ? 'You' : peer.full_name;
      const quoteSnippet = buildReplyPreviewSnippet(
        prevReply,
        replyBrokenOrExpired
      );
      finalContent = `${QUOTE_LINE_PREFIX}${quoteAuthor}: ${quoteSnippet}\n\n${markerText}`;
    }

    stopTypingEmission();
    setReplyingTo(null);
    setShowInputEmojiPicker(false);
    setShowAttachMenu(false);

    try {
      await warmOrRefreshSupabaseSession(false);
      await onSendMessage(finalContent);
    } catch (err) {
      if (prevReply) {
        setReplyingTo((curr) => (curr ? curr : prevReply));
      }
      setMediaError(
        err instanceof Error ? err.message : 'Unable to send greeting.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendIslamicCard = (cardId: IslamicGreetingCardId) => {
    void handleSendQuickMarker(buildIslamicCardMarker(cardId));
  };

  const handleSendGif = (gifUrl: string) => {
    const marker = buildGifMessageMarker(gifUrl);
    if (!marker) {
      notifyUser('Only verified Tenor/GIPHY GIF links are allowed.');
      return;
    }
    void handleSendQuickMarker(marker);
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      let isTouch = false;
      try {
        isTouch = Boolean(
          typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)')?.matches
        );
      } catch {
        isTouch = false;
      }
      if (!isTouch) {
        e.preventDefault();
        void sendCurrentDraft();
      }
    }
  };

  const isPeerSuperAdmin = isProtectedSuperAdmin(peer);
  const isPeerBlockedOrBanned = Boolean(
    peer.is_blocked ||
      peer.is_permanently_blocked ||
      (peer.ban_until && new Date(peer.ban_until).getTime() > Date.now())
  );
  const isCurrentUserImmune = isProtectedSuperAdmin(currentUser);
  const isCurrentUserPermanentlyBanned = Boolean(
    !isCurrentUserImmune && currentUser.is_permanently_blocked
  );
  const liveCooldownInfo =
    !isCurrentUserImmune && !isCurrentUserPermanentlyBanned
      ? formatCooldownClockLabel(currentUser.ban_until, restrictionNowMs)
      : null;
  const didTimedCooldownJustExpire = Boolean(
    !isCurrentUserImmune &&
      !isCurrentUserPermanentlyBanned &&
      currentUser.ban_until &&
      !liveCooldownInfo
  );
  const isCurrentUserRestricted = Boolean(
    !isCurrentUserImmune &&
      (isCurrentUserPermanentlyBanned ||
        Boolean(liveCooldownInfo) ||
        (currentUser.is_blocked && !didTimedCooldownJustExpire))
  );
  const adminAppealReply = parseAppealReplyFromWarning(
    currentUser.admin_warning_message
  );

  const handleSendInChatAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = appealDraft
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
      .trim()
      .slice(0, 500);
    if (!cleaned || sendingAppeal) return;
    setSendingAppeal(true);
    setAppealErrorMsg(null);
    setAppealStatusMsg(null);
    try {
      if (onSubmitModerationAppeal) {
        const res = await onSubmitModerationAppeal(cleaned);
        if (res.ok) {
          const sentAt = res.sentAt || new Date().toISOString();
          setLastSentAppeal({ text: cleaned, sentAt });
          setAppealDraft('');
          setAppealStatusMsg(
            'Aapki appeal / maafinama Super Admin ko bhej di gayi hai.'
          );
        } else {
          setAppealErrorMsg(res.error || 'Appeal send nahi ho saki. Dobara try karein.');
        }
        return;
      }

      const nowIso = new Date().toISOString();
      const baseRow = {
        user_id: currentUser.id,
        user_email: currentUser.email,
        user_name: currentUser.full_name,
        user_role: currentUser.role,
        action_type: 'flagged' as const,
        rule_triggered: APPEAL_RULE_LABEL,
        flagged_content: cleaned,
        was_blocked: true,
        notes: isCurrentUserPermanentlyBanned
          ? 'Permanent ban appeal submitted from chat lock card'
          : 'Cooldown appeal submitted from chat lock card',
        created_by: currentUser.id,
      };
      const { error } = await supabase.from('moderation_logs').insert({
        ...baseRow,
        strike_number: currentUser.moderation_flags_count || 0,
        ban_status_snapshot: isCurrentUserPermanentlyBanned
          ? 'Permanent Ban Appeal'
          : liveCooldownInfo
            ? `Cooldown Appeal (${liveCooldownInfo.label} left)`
            : 'Restricted Account Appeal',
      });
      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        const retry = await supabase.from('moderation_logs').insert(baseRow);
        if (retry.error) {
          setAppealErrorMsg(retry.error.message || 'Appeal save nahi ho saki.');
          return;
        }
      } else if (error) {
        setAppealErrorMsg(error.message || 'Appeal save nahi ho saki.');
        return;
      }
      try {
        window.localStorage.setItem(
          `fdc_last_moderation_appeal_${currentUser.id}`,
          JSON.stringify({ text: cleaned, sentAt: nowIso })
        );
      } catch {
        // ignore storage quota errors
      }
      setLastSentAppeal({ text: cleaned, sentAt: nowIso });
      setAppealDraft('');
      setAppealStatusMsg(
        'Aapki appeal / maafinama Super Admin ko bhej di gayi hai.'
      );
      onNotifyToast?.('Appeal sent to Super Admin.');
    } finally {
      setSendingAppeal(false);
    }
  };
  const isCallingDisabled =
    isPeerBlockedOrBanned ||
    isCurrentUserRestricted ||
    emergencyKillSwitchActive;
  const showSendButton = Boolean(
    draft.trim() || pendingPhoto || pendingPdf || sending || uploadingPdf
  );
  const lastSeenText = formatLastSeenLabel(peerLastSeen || peer.last_seen_at);

  // Selected message capabilities for Top Selection Action Bar
  const isSingleSelectedDeleted =
    Boolean(singleSelectedMessage) &&
    (isDeletedMessage(singleSelectedMessage) ||
      isModerationRemovedContent(singleSelectedMessage?.content));
  const copyableSelectedText = useMemo(() => {
    if (selectedMessages.length === 0) return '';
    return selectedMessages
      .map((msg) => extractCopyableMessageText(msg))
      .filter(Boolean)
      .join('\n');
  }, [selectedMessages]);
  const canCopySelected = Boolean(copyableSelectedText);
  const selectedCachedMedia = singleSelectedMessage
    ? cachedMediaByMsgId[singleSelectedMessage.id]
    : undefined;
  const selectedMediaExpired = Boolean(
    singleSelectedMessage?.media_expires_at &&
      new Date(singleSelectedMessage.media_expires_at).getTime() <= linkNowMs
  );
  const canDownloadSelected = Boolean(
    singleSelectedMessage &&
      !isSingleSelectedDeleted &&
      !singleSelectedMessage._isUploading &&
      (Boolean(selectedCachedMedia?.objectUrl) ||
        (singleSelectedMessage.media_url &&
          !brokenMediaIds[singleSelectedMessage.id] &&
          !selectedMediaExpired))
  );

  const isMessageEligibleForForward = (m: ChatMessage): boolean => {
    if (
      !m ||
      m._isUploading ||
      isDeletedMessage(m) ||
      isModerationRemovedContent(m.content) ||
      m.content === REDACTED_MODERATION_MESSAGE ||
      m.content === LINK_FIREWALL_REMOVED_MESSAGE ||
      Boolean(parseCallHistoryContent(m.content))
    ) {
      return false;
    }
    const hasCloudMedia = Boolean(m.media_url);
    const isMediaExpired = Boolean(
      m.media_expires_at &&
        new Date(m.media_expires_at).getTime() <= linkNowMs
    );
    if (hasCloudMedia) {
      return !isMediaExpired && !brokenMediaIds[m.id];
    }
    const cleanText = parseQuotedContent(m.content || '').body.trim();
    return cleanText.length > 0;
  };

  const forwardableSelectedMessages = useMemo(
    () => selectedMessages.filter((m) => isMessageEligibleForForward(m)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedMessages, linkNowMs, brokenMediaIds]
  );

  const canForwardSelected = forwardableSelectedMessages.length > 0;

  const filteredForwardRecipients = useMemo(() => {
    const q = forwardSearchQuery.trim().toLowerCase();
    if (!q) return forwardRecipients;
    return forwardRecipients.filter((member) => {
      const name = (member.full_name || '').toLowerCase();
      const relation = (member.family_relation || '').toLowerCase();
      const title = (member.custom_title || '').toLowerCase();
      return name.includes(q) || relation.includes(q) || title.includes(q);
    });
  }, [forwardRecipients, forwardSearchQuery]);

  const openForwardModal = (targets: ChatMessage[]) => {
    if (emergencyKillSwitchActive) {
      notifyUser(
        'Emergency Kill Switch is active. Messaging & forwarding are paused.'
      );
      return;
    }
    if (isCurrentUserRestricted) {
      notifyUser(
        isCurrentUserPermanentlyBanned
          ? 'Your account is permanently restricted from sending messages.'
          : 'Your account is in cooldown. Forwarding is locked until the timer ends.'
      );
      return;
    }
    const valid = targets.filter((m) => isMessageEligibleForForward(m));
    if (valid.length === 0) {
      const hadExpiredMedia = targets.some(
        (m) =>
          Boolean(m.media_url) &&
          Boolean(
            m.media_expires_at &&
              new Date(m.media_expires_at).getTime() <= linkNowMs
          )
      );
      notifyUser(
        hadExpiredMedia
          ? 'This media link has expired from cloud storage and cannot be forwarded.'
          : 'Selected message cannot be forwarded.'
      );
      return;
    }
    clearSelection();
    setForwardSearchQuery('');
    setForwardSelectedRecipientIds([]);
    setForwardCaption('');
    setForwardLoadError(null);
    setForwardMessages(valid);
  };

  const toggleForwardRecipient = (recipientId: string) => {
    if (forwardingBusy) return;
    setForwardSelectedRecipientIds((prev) =>
      prev.includes(recipientId)
        ? prev.filter((id) => id !== recipientId)
        : [...prev, recipientId]
    );
  };

  const handleConfirmForward = async () => {
    if (
      forwardingBusy ||
      forwardMessages.length === 0 ||
      forwardSelectedRecipientIds.length === 0
    ) {
      return;
    }
    if (emergencyKillSwitchActive) {
      notifyUser(
        'Emergency Kill Switch is active. Messaging & forwarding are paused.'
      );
      return;
    }
    if (isCurrentUserRestricted) {
      notifyUser('Your account is currently restricted from sending messages.');
      return;
    }

    const trimmedCaption = forwardCaption.trim().slice(0, 500);
    if (trimmedCaption) {
      const inj = detectSuspiciousInjection(trimmedCaption);
      if (inj.detected) {
        notifyUser('Unsafe script/code pattern blocked in caption.');
        return;
      }
      const hasForwardExternalUrls =
        extractChatExternalUrls(trimmedCaption).length > 0;
      const linkSafety = inspectChatLinkSafety(trimmedCaption);
      if (linkSafety.hasUnsafeLinks && !hasForwardExternalUrls) {
        notifyUser('Unsafe or unverified link blocked by Family Safety AI.');
        return;
      }
    }

    setForwardingBusy(true);
    let succeededChats = 0;
    let failedChats = 0;

    try {
      for (const recipientId of forwardSelectedRecipientIds) {
        let recipientSentAny = false;
        let recipientHadError = false;

        for (let idx = 0; idx < forwardMessages.length; idx += 1) {
          const sourceMsg = forwardMessages[idx];
          const isLastItem = idx === forwardMessages.length - 1;
          const isSourceMedia = Boolean(sourceMsg.media_url);
          const isSourcePdf = isPdfDocumentMedia(sourceMsg);
          const isSourceVoice = isVoiceNoteMedia(sourceMsg);
          const isSourceVideo = isVideoMedia(sourceMsg);

          let msgContent = '';
          if (isSourceMedia) {
            if (isSourcePdf) {
              const baseBody = parseQuotedContent(
                sourceMsg.content || ''
              ).body.trim();
              const pdfInfo = parsePdfDocumentMeta(baseBody);
              if (pdfInfo && isLastItem && trimmedCaption) {
                const headerLine = baseBody.split('\n')[0] || '';
                msgContent = `${headerLine}\n${trimmedCaption}`.trim();
              } else {
                msgContent = baseBody;
              }
            } else {
              msgContent = isLastItem ? trimmedCaption : '';
            }
          } else {
            const cleanBody = parseQuotedContent(
              sourceMsg.content || ''
            ).body.trim();
            msgContent =
              isLastItem && trimmedCaption
                ? `${cleanBody}\n\n${trimmedCaption}`.trim()
                : cleanBody;
          }

          // Reuse existing Supabase Storage media URL/path without duplicating storage
          const insertPayload: Record<string, unknown> = {
            sender_id: currentUser.id,
            receiver_id: recipientId,
            content: msgContent,
            status: 'sent',
          };
          if (sourceMsg.media_url) {
            insertPayload.media_url = sourceMsg.media_url;
            insertPayload.media_path = sourceMsg.media_path ?? null;
            insertPayload.media_expires_at = sourceMsg.media_expires_at ?? null;
          }

          const performForwardInsert = async () => {
            const res = await supabase
              .from('messages')
              .insert(insertPayload)
              .select('*')
              .single();
            // Backward-compatible fallback if status receipt column is missing
            if (
              res.error &&
              (res.error.code === '42703' ||
                res.error.code === 'PGRST204' ||
                res.error.message?.toLowerCase().includes('status'))
            ) {
              const legacyPayload = { ...insertPayload };
              delete legacyPayload.status;
              return supabase
                .from('messages')
                .insert(legacyPayload)
                .select('*')
                .single();
            }
            return res;
          };

          await warmOrRefreshSupabaseSession(false);
          let data: unknown = null;
          let error: { code?: string; message?: string } | null = null;
          const retryDelays = [0, 800, 1500];

          for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
            if (attempt > 0) {
              await warmOrRefreshSupabaseSession(true);
              await new Promise((resolve) =>
                window.setTimeout(resolve, retryDelays[attempt])
              );
            }
            try {
              const res = await performForwardInsert();
              data = res.data;
              error = res.error;
            } catch (thrown) {
              data = null;
              error =
                typeof thrown === 'object' && thrown !== null
                  ? (thrown as { code?: string; message?: string })
                  : { message: String(thrown) };
            }
            if (!error && data) {
              break;
            }
          }

          if (error || !data) {
            recipientHadError = true;
            continue;
          }

          recipientSentAny = true;
          const saved = data as ChatMessage;

          // Seed in-memory video poster/duration cache for instant crisp rendering
          if (isSourceVideo) {
            const srcPoster = videoPosterByMsgId[sourceMsg.id];
            if (srcPoster) {
              setCachedVideoPoster(saved.id, srcPoster);
              setVideoPosterByMsgId((prev) =>
                prev[saved.id] ? prev : { ...prev, [saved.id]: srcPoster }
              );
            }
            const srcDur =
              videoDurationByMsgId[sourceMsg.id] ||
              getCachedVideoDuration(sourceMsg.id);
            if (srcDur && srcDur > 0) {
              setCachedVideoDuration(saved.id, srcDur);
              setVideoDurationByMsgId((prev) =>
                prev[saved.id] ? prev : { ...prev, [saved.id]: srcDur }
              );
            }
          }

          const pushPreview = isSourceMedia
            ? isSourcePdf
              ? 'Forwarded a PDF document'
              : isSourceVoice
                ? 'Forwarded a voice note'
                : isSourceVideo
                  ? 'Forwarded a video'
                  : 'Forwarded a photo'
            : msgContent.slice(0, 120) || 'Forwarded a message';

          void triggerServerPushNotification({
            receiverId: recipientId,
            senderId: currentUser.id,
            senderName: currentUser.full_name,
            senderAvatar: currentUser.avatar_url,
            title: currentUser.full_name,
            body: pushPreview,
            eventType: 'message',
            messageId: saved.id,
          });
        }

        if (recipientSentAny) {
          succeededChats += 1;
        }
        if (recipientHadError && !recipientSentAny) {
          failedChats += 1;
        }
      }

      if (succeededChats > 0) {
        setForwardMessages([]);
        setForwardSelectedRecipientIds([]);
        setForwardCaption('');
        setForwardSearchQuery('');
        notifyUser(
          failedChats > 0
            ? `Forwarded to ${succeededChats} chat(s) • ${failedChats} failed`
            : `Forwarded to ${succeededChats} chat(s)`
        );
      } else {
        notifyUser(
          isProtectedSuperAdmin(currentUser)
            ? 'Connection was waking up. Please tap Forward again in a moment.'
            : 'Could not forward message right now. Please try again in a moment.'
        );
      }
    } finally {
      setForwardingBusy(false);
    }
  };

  const deleteDialogMediaInfo = useMemo(() => {
    let mediaCount = 0;
    let downloadedCount = 0;
    for (const m of deleteDialogMessages) {
      if (isDeletedMessage(m) || isModerationRemovedContent(m.content)) {
        continue;
      }
      const hasCached = Boolean(cachedMediaByMsgId[m.id]?.objectUrl);
      const hasSavedFile = hasDownloadedDeviceMedia(currentUser.id, m.id);
      const hasMedia = Boolean(
        m.media_url || m.media_path || hasCached || hasSavedFile
      );
      if (hasMedia) mediaCount += 1;
      if (hasCached || hasSavedFile) downloadedCount += 1;
    }
    return {
      hasMedia: mediaCount > 0,
      mediaCount,
      downloadedCount,
    };
  }, [deleteDialogMessages, cachedMediaByMsgId, currentUser.id]);

  const handleConfirmDeleteChoice = async (mode: 'everyone' | 'me') => {
    if (
      deleteDialogMessages.length === 0 ||
      !onDeleteMessage ||
      deletingAction
    ) {
      return;
    }
    const targets = [...deleteDialogMessages];
    const shouldDeleteLocalMedia = deleteDialogMediaInfo.hasMedia
      ? deleteDownloadedMediaFromDevice
      : false;
    setDeletingAction(mode);
    try {
      for (const target of targets) {
        if (shouldDeleteLocalMedia) {
          await deleteMessageDeviceMedia(
            currentUser.id,
            target.id,
            target.media_url
          );
        }
        await onDeleteMessage(target, mode, {
          deleteLocalMedia: shouldDeleteLocalMedia,
        });
        if (replyingTo?.id === target.id) {
          setReplyingTo(null);
        }
      }
      setDeleteDialogMessages([]);
    } finally {
      setDeletingAction(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        void handleIncomingGalleryOrDropFiles(Array.from(e.dataTransfer.files));
      }}
      className={`flex flex-col h-full min-h-0 ${activeTheme.containerBorderClass} lg:rounded-3xl lg:border overflow-hidden`}
    >
      {/* Top Sub-Header: Transforms into WhatsApp Selection Action Bar when 1+ messages are selected */}
      {selectedMessages.length > 0 ? (
        <div
          data-whatsapp-selection-ui="true"
          className={`px-2.5 sm:px-4 py-2.5 border-b border-black/15 ${activeTheme.accentBgClass} text-white flex items-center justify-between gap-2 shrink-0 min-h-[68px]`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Clear message selection"
              className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/15 flex items-center justify-center active:scale-95 transition-all"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span className="font-mono font-semibold text-base tabular-nums">
              {selectedMessages.length}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {selectedMessages.length === 1 &&
              singleSelectedMessage &&
              !isSingleSelectedDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(singleSelectedMessage);
                    clearSelection();
                    window.setTimeout(() => textareaRef.current?.focus(), 60);
                  }}
                  aria-label="Reply to selected message"
                  title="Reply"
                  className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/15 flex items-center justify-center active:scale-95 transition-all"
                >
                  <Reply className="w-5 h-5" />
                </button>
              )}

            {canCopySelected && (
              <button
                type="button"
                onClick={() => {
                  const targets = [...selectedMessages];
                  clearSelection();
                  void handleCopyMessagesText(targets);
                }}
                aria-label="Copy selected message text"
                title="Copy"
                className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/15 flex items-center justify-center active:scale-95 transition-all"
              >
                <Copy className="w-5 h-5" />
              </button>
            )}

            {canDownloadSelected && singleSelectedMessage && (
              <button
                type="button"
                disabled={downloadingMedia}
                onClick={() => {
                  const target = singleSelectedMessage;
                  clearSelection();
                  void handleDownloadMediaCleanly(target);
                }}
                aria-label="Save media"
                title="Save / Download"
                className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/15 flex items-center justify-center active:scale-95 transition-all disabled:opacity-50"
              >
                <Download className="w-5 h-5" />
              </button>
            )}

            {canForwardSelected && (
              <button
                type="button"
                onClick={() => openForwardModal(forwardableSelectedMessages)}
                aria-label={
                  forwardableSelectedMessages.length > 1
                    ? 'Forward selected messages'
                    : 'Forward message'
                }
                title="Forward"
                className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-white/15 flex items-center justify-center active:scale-95 transition-all"
              >
                <Forward className="w-5 h-5" />
              </button>
            )}

            {onAdminInstantPurgeMedia &&
              singleSelectedMessage &&
              !isSingleSelectedDeleted &&
              !singleSelectedMessage._isUploading &&
              Boolean(singleSelectedMessage.media_url) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = singleSelectedMessage;
                    clearSelection();
                    void onAdminInstantPurgeMedia(target);
                  }}
                  aria-label="Purge media and issue strike"
                  title="Purge Media + Issue Strike"
                  className="min-h-[44px] px-2.5 rounded-xl bg-red-600/90 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1 active:scale-95 transition-all"
                >
                  <ShieldOff className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Purge + Strike</span>
                </button>
              )}

            {onDeleteMessage && (
              <button
                type="button"
                onClick={() => {
                  const targets = [...selectedMessages];
                  clearSelection();
                  setDeleteDownloadedMediaFromDevice(true);
                  setDeleteDialogMessages(targets);
                }}
                aria-label={
                  selectedMessages.length > 1
                    ? 'Delete selected messages'
                    : 'Delete message'
                }
                title="Delete"
                className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-red-500/30 text-white flex items-center justify-center active:scale-95 transition-all"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Standard Peer Chat Sub-Header with Live Presence, Typing & Safety Shield Options */
        <div
          className={`px-4 py-3 border-b ${activeTheme.headerBorderClass} ${activeTheme.headerBgClass} flex items-center justify-between gap-3 shrink-0 relative min-h-[68px]`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              src={peer.avatar_url}
              name={peer.full_name}
              size="md"
              isOnline={isPeerOnline}
            />
            <div className="min-w-0">
              <h2
                className={`font-semibold text-base ${activeTheme.headerTitleClass} truncate`}
              >
                {peer.full_name}
              </h2>
              {isPeerTyping ? (
                <p
                  className={`text-xs font-semibold ${activeTheme.headerAccentTextClass} animate-pulse truncate`}
                >
                  typing...
                </p>
              ) : isPeerOnline ? (
                <p
                  className={`text-xs ${activeTheme.headerSubtextClass} truncate flex items-center gap-1.5`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span
                    className={`font-medium ${activeTheme.headerAccentTextClass}`}
                  >
                    Online
                  </span>
                  <span className={activeTheme.headerSubtextClass}>
                    · {formatMemberRelationAndTitle(peer)}
                  </span>
                </p>
              ) : lastSeenText ? (
                <p
                  className={`text-xs ${activeTheme.headerSubtextClass} truncate`}
                >
                  {lastSeenText}
                  {` · ${formatMemberRelationAndTitle(peer)}`}
                </p>
              ) : (
                <p
                  className={`text-xs ${activeTheme.headerSubtextClass} truncate`}
                >
                  {formatMemberRelationAndTitle(peer)}
                  {peer.phone ? ` · ${peer.phone}` : ''} ·{' '}
                  <span
                    className={`${activeTheme.headerAccentTextClass} font-medium`}
                  >
                    {isPeerSuperAdmin
                      ? 'Super Admin · Protected'
                      : peer.verification_status === 'verified'
                        ? 'Verified Family'
                        : 'Connected'}
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onStartCall && (
              <>
                <button
                  type="button"
                  disabled={isCallingDisabled}
                  onClick={() => onStartCall('video')}
                  aria-label="Start video call"
                  title={
                    emergencyKillSwitchActive
                      ? 'Emergency Kill Switch active — calls temporarily disabled'
                      : isCallingDisabled
                        ? 'Calling unavailable while member is restricted'
                        : 'Video call'
                  }
                  className={`min-h-[44px] min-w-[44px] rounded-xl ${activeTheme.headerIconHoverClass} flex items-center justify-center transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <Video className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={isCallingDisabled}
                  onClick={() => onStartCall('voice')}
                  aria-label="Start voice call"
                  title={
                    emergencyKillSwitchActive
                      ? 'Emergency Kill Switch active — calls temporarily disabled'
                      : isCallingDisabled
                        ? 'Calling unavailable while member is restricted'
                        : 'Voice call'
                  }
                  className={`min-h-[44px] min-w-[44px] rounded-xl ${activeTheme.headerIconHoverClass} flex items-center justify-center transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <Phone className="w-[18px] h-[18px]" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowSafetyMenu((v) => !v)}
              aria-label="Chat Safety Shield options"
              className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl border ${activeTheme.headerShieldBtnClass} text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="hidden md:inline">Safety Shield</span>
            </button>
          </div>

          {showSafetyMenu && (
            <div className="absolute right-4 top-16 z-30 w-64 rounded-2xl bg-white border border-[#E2EBE4] shadow-lg p-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setShowSafetyMenu(false);
                  onOpenSafetyShield();
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#F2F6F3] text-left text-xs font-medium text-[#0F2419] flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                Open Family Safety Center
              </button>
              {onOpenSafeCheckInWithPeer && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSafetyMenu(false);
                    onOpenSafeCheckInWithPeer(peer.id);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-emerald-50 text-left text-xs font-medium text-[#0F2419] flex items-center gap-2"
                >
                  <MapPin className="w-4 h-4 text-[#15803D]" />
                  Safe Check-In / Live Journey
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setShowSafetyMenu(false);
                  const ok = await onRequestPeerVerification(peer.id);
                  if (ok) {
                    setFeedback(
                      `Sent a fresh 5-second live verification check request to ${peer.full_name}.`
                    );
                    window.setTimeout(() => setFeedback(null), 4000);
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#F2F6F3] text-left text-xs font-medium text-[#0F2419] flex items-center gap-2"
              >
                <Video className="w-4 h-4 text-[#15803D]" />
                Request 5s Identity Re-Check
              </button>
              {onClearChat && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSafetyMenu(false);
                    setShowClearChatDialog(true);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#F2F6F3] text-left text-xs font-medium text-[#0F2419] flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4 text-[#4A6355]" />
                  Clear Chat
                </button>
              )}
              {!isPeerSuperAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    setShowSafetyMenu(false);
                    await onBlockPeer(peer.id);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-red-50 text-left text-xs font-medium text-red-700 flex items-center gap-2"
                >
                  <Ban className="w-4 h-4" />
                  Remove &amp; Block Contact
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div className="px-4 py-2 bg-[#F2F6F3] border-b border-[#E2EBE4] text-xs text-[#14532D] font-medium shrink-0">
          {feedback}
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={feedContainerRef}
        onContextMenu={(e) => e.preventDefault()}
        className={`flex-1 min-h-0 overflow-y-auto ${effectiveWallpaperClass} px-3.5 sm:px-4 py-4 space-y-2.5 select-none no-native-callout`}
      >
        <div className="text-center py-1.5">
          <span
            className={`text-[11px] font-medium px-3 py-1 rounded-md border ${activeTheme.bismillahPillClass}`}
          >
            Private 1-to-1 Saddam Family Chat · Bismillah
          </span>
        </div>

        {messages.length === 0 ? (
          <div className="py-12 text-center max-w-xs mx-auto space-y-2">
            <p
              className={`font-serif text-base font-medium ${activeTheme.emptyTitleClass}`}
            >
              Assalamu Alaikum!
            </p>
            <p
              className={`text-xs ${activeTheme.emptyBodyClass} leading-relaxed`}
            >
              Send a message, compressed photo, or voice note to{' '}
              {peer.full_name} below.
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const currentDateKey = getLocalDateKey(msg.created_at);
            const prevDateKey =
              idx > 0 ? getLocalDateKey(messages[idx - 1].created_at) : '';
            const showDateDivider =
              Boolean(currentDateKey) &&
              (idx === 0 || currentDateKey !== prevDateKey);
            const dateDividerLabel = showDateDivider
              ? formatChatDateDivider(msg.created_at)
              : '';

            const isMine = msg.sender_id === currentUser.id;
            const isStructuredLiveLocMsg = Boolean(
              msg.content &&
                !isDeletedMessage(msg) &&
                parseLiveLocationMarker(msg.content).isLiveLocation
            );
            const hasExternalUrlsInBubble = Boolean(
              msg.content &&
                !isStructuredLiveLocMsg &&
                extractChatExternalUrls(
                  stripVerifiedGifMarkersForLinkScan(msg.content)
                ).length > 0
            );
            const hasUnsafeLinkBlocked = Boolean(
              msg.content &&
                !isStructuredLiveLocMsg &&
                !isDeletedMessage(msg) &&
                !isModerationRemovedContent(msg.content) &&
                !hasExternalUrlsInBubble &&
                inspectChatLinkSafety(msg.content).hasUnsafeLinks
            );
            const isMsgModerationRemoved =
              isModerationRemovedContent(msg.content) || hasUnsafeLinkBlocked;
            const isMsgDeleted =
              isDeletedMessage(msg) || isMsgModerationRemoved;
            const cachedEntry = !isMsgDeleted
              ? cachedMediaByMsgId[msg.id]
              : undefined;
            const resolvedMediaUrl =
              cachedEntry?.objectUrl || msg.media_url || null;
            const mediaBroken = brokenMediaIds[msg.id];
            const isAudio = cachedEntry
              ? cachedEntry.kind === 'voice'
              : isVoiceNoteMedia(msg);
            const isPdf = cachedEntry
              ? cachedEntry.kind === 'pdf'
              : isPdfDocumentMedia(msg);
            const isVideo = cachedEntry
              ? cachedEntry.kind === 'video'
              : !isAudio && !isPdf && isVideoMedia(msg);
            const mediaExpired = Boolean(
              (msg.media_expires_at &&
                new Date(msg.media_expires_at).getTime() <= linkNowMs) ||
                (isVideo && isExpired24hVideoMessage(msg, linkNowMs))
            );
            const hasLocalCachedMedia = Boolean(
              cachedEntry?.objectUrl && !(isVideo && mediaExpired)
            );
            const showMedia = Boolean(
              !isMsgDeleted &&
                resolvedMediaUrl &&
                !(isVideo && mediaExpired) &&
                (hasLocalCachedMedia || (!mediaExpired && !mediaBroken))
            );
            const isSelected = selectedMessageIds.includes(msg.id);
            const callHistory = !isMsgDeleted
              ? parseCallHistoryContent(msg.content)
              : null;
            const parsedContent =
              !isMsgDeleted && !callHistory && msg.content
                ? parseQuotedContent(msg.content)
                : null;
            const pdfMeta =
              isPdf && parsedContent
                ? parsePdfDocumentMeta(parsedContent.body)
                : null;
            const broadcastParsed =
              !isPdf && parsedContent
                ? parseBroadcastBody(parsedContent.body)
                : { isBroadcast: false, cleanBody: '' };
            const isBroadcastMsg = Boolean(
              !isMsgDeleted && !callHistory && broadcastParsed.isBroadcast
            );
            const displayBodyText = pdfMeta
              ? pdfMeta.caption
              : isBroadcastMsg
                ? broadcastParsed.cleanBody
                : parsedContent?.body || '';
            const gifParsed =
              !isMsgDeleted && !callHistory && !isPdf
                ? parseGifMessageMarker(displayBodyText)
                : { isGif: false, gifUrl: null, caption: displayBodyText };
            const cardParsed =
              !isMsgDeleted && !callHistory && !isPdf && !gifParsed.isGif
                ? parseIslamicCardMarker(displayBodyText)
                : { isCard: false, card: null, caption: displayBodyText };
            const liveLocParsed =
              !isMsgDeleted &&
              !callHistory &&
              !isPdf &&
              !gifParsed.isGif &&
              !cardParsed.isCard
                ? parseLiveLocationMarker(displayBodyText)
                : { isLiveLocation: false, payload: null, caption: displayBodyText };
            const renderedTextBody = gifParsed.isGif
              ? gifParsed.caption
              : cardParsed.isCard
                ? cardParsed.caption
                : liveLocParsed.isLiveLocation
                  ? liveLocParsed.caption
                  : displayBodyText;
            const sharedLocationPin =
              !isMsgDeleted &&
              !callHistory &&
              !isPdf &&
              !gifParsed.isGif &&
              !cardParsed.isCard &&
              !liveLocParsed.isLiveLocation &&
              renderedTextBody
                ? extractCoordinatesFromText(renderedTextBody)
                : null;

            const isVisualMediaBubble = Boolean(
              showMedia && resolvedMediaUrl && !isAudio && !isPdf
            );
            const hasExtraBubbleBody = Boolean(
              isBroadcastMsg ||
                parsedContent?.quoteAuthor ||
                cardParsed.isCard ||
                gifParsed.isGif ||
                liveLocParsed.isLiveLocation ||
                sharedLocationPin ||
                (renderedTextBody && renderedTextBody.trim().length > 0)
            );
            const overlayTimestampInsideMedia = Boolean(
              isVisualMediaBubble && !hasExtraBubbleBody
            );
            const needsIncomingMediaDownload = Boolean(
              isVisualMediaBubble &&
                !isMine &&
                !msg._isUploading &&
                !hasLocalCachedMedia &&
                !sessionRevealedMediaIds[msg.id]
            );
            const activeInlineDownload = inlineMediaDownloadByMsgId[msg.id];
            const mediaFileSizeLabel = formatWhatsAppFileSize(
              cachedEntry?.blob?.size || remoteMediaSizeByMsgId[msg.id] || null
            );
            const videoDurationLabel = formatCompactVideoDuration(
              videoDurationByMsgId[msg.id] || getCachedVideoDuration(msg.id)
            );
            const canQuickForwardMedia = Boolean(
              isVisualMediaBubble &&
                !msg._isUploading &&
                !isMsgDeleted &&
                !hasSelection &&
                msg.media_url &&
                !mediaExpired &&
                !mediaBroken
            );

            const reactionsEntries = isMsgDeleted
              ? []
              : Object.entries(msg.reactions || {}).filter(
                  ([, users]) => Array.isArray(users) && users.length > 0
                );
            const myActiveEmoji = reactionsEntries.find(([, users]) =>
              users.includes(currentUser.id)
            )?.[0];

            const translatableText =
              !isMsgDeleted &&
              !callHistory &&
              renderedTextBody &&
              !isModerationRemovedContent(msg.content) &&
              msg.content !== REDACTED_MODERATION_MESSAGE
                ? renderedTextBody.trim()
                : '';
            const cachedTranslation =
              translatableText &&
              translationCache[msg.id]?.src === translatableText
                ? translationCache[msg.id].hi
                : null;
            const isTranslationOpen = Boolean(
              cachedTranslation && expandedTranslations[msg.id]
            );
            const isTranslating = Boolean(translatingMsgIds[msg.id]);
            const translateError = translationErrors[msg.id];
            const bodyTruncation = renderedTextBody
              ? truncateWhatsAppText(renderedTextBody)
              : { isTruncated: false, previewText: '' };
            const isBodyExpanded = Boolean(expandedLongMsgIds[msg.id]);
            const transTruncation = cachedTranslation
              ? truncateWhatsAppText(cachedTranslation)
              : { isTruncated: false, previewText: '' };
            const isTransExpanded = Boolean(expandedLongTransIds[msg.id]);

            return (
              <React.Fragment key={msg.id}>
                {showDateDivider && dateDividerLabel && (
                  <div className="flex justify-center py-1.5">
                    <span
                      className={`px-3 py-1 rounded-full border shadow-2xs text-[11px] font-medium tracking-tight ${activeTheme.datePillClass}`}
                    >
                      {dateDividerLabel}
                    </span>
                  </div>
                )}
                <div
                  id={`chat-msg-${msg.id}`}
                  className={`relative flex flex-col ${
                    isMine ? 'items-end' : 'items-start'
                  } ${
                  isSelected
                    ? `${activeTheme.selectionHighlightClass} -mx-3.5 sm:-mx-4 px-3.5 sm:px-4 py-1 rounded-xl transition-colors`
                    : ''
                }`}
              >
                <div
                  className={`w-full flex items-center gap-2 ${
                    isMine ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {isMine && canQuickForwardMedia && (
                    <button
                      type="button"
                      onTouchStart={(e) => e.stopPropagation()}
                      onTouchEnd={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openForwardModal([msg]);
                      }}
                      aria-label={isVideo ? 'Forward video' : 'Forward photo'}
                      title="Forward"
                      className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white border border-white/15 shadow-sm backdrop-blur-xs flex items-center justify-center shrink-0 active:scale-90 transition-all"
                    >
                      <Forward className="w-4 h-4" />
                    </button>
                  )}

                <div
                  data-whatsapp-selection-ui={hasSelection ? 'true' : undefined}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      e.preventDefault();
                      e.stopPropagation();
                      return;
                    }
                    if (hasSelection) {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleMessageSelection(msg.id);
                    }
                  }}
                  onTouchStart={(e) => handleBubbleTouchStart(msg.id, e)}
                  onTouchMove={handleBubbleTouchMove}
                  onTouchEnd={handleBubbleTouchEndOrCancel}
                  onTouchCancel={handleBubbleTouchEndOrCancel}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openSelectionForMsg(msg.id, e.currentTarget);
                  }}
                  className={`relative ${
                    canQuickForwardMedia
                      ? 'max-w-[calc(88%-40px)] sm:max-w-[70%] min-w-0'
                      : 'max-w-[84%] sm:max-w-[70%]'
                  } rounded-2xl shadow-2xs select-none no-native-callout transition-transform ${
                    overlayTimestampInsideMedia
                      ? 'p-1'
                      : 'px-3.5 py-2.5 space-y-2'
                  } ${
                    hasSelection ? 'cursor-pointer' : ''
                  } ${
                    isMine
                      ? activeTheme.outgoingBubbleClass
                      : activeTheme.incomingBubbleClass
                  } ${
                    isSelected
                      ? 'ring-2 ring-[#15803D] ring-offset-1 scale-[1.01]'
                      : ''
                  }`}
                >
                  {/* Floating WhatsApp-Style Emoji Reaction Bar (shown only when exactly 1 message is selected) */}
                  {isSelected && selectedMessages.length === 1 && !isMsgDeleted && (
                    <div
                      data-whatsapp-selection-ui="true"
                      onClick={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className={`absolute z-30 ${
                        reactionPlacement === 'below'
                          ? 'top-full mt-2'
                          : 'bottom-full mb-2'
                      } ${
                        isMine ? 'right-0' : 'left-0'
                      } flex items-center gap-1 ${activeTheme.floatingSurfaceClass} border ${activeTheme.floatingBorderClass} rounded-full px-2 py-1 shadow-xl`}
                    >
                      {REACTION_EMOJIS.map((emoji) => {
                        const active = myActiveEmoji === emoji;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              clearSelection();
                              void onToggleReaction?.(msg.id, emoji);
                            }}
                            aria-label={`React with ${emoji}`}
                            className={`w-9 h-9 rounded-full text-xl flex items-center justify-center transition-transform active:scale-90 ${
                              active
                                ? 'bg-[#15803D]/20 ring-1 ring-[#15803D]/50 scale-110'
                                : activeTheme.floatingHoverClass
                            }`}
                          >
                            {emoji}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() =>
                          setReactionPickerMsgId((curr) =>
                            curr === msg.id ? null : msg.id
                          )
                        }
                        aria-label="More reaction emojis"
                        title="More emojis"
                        className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                          reactionPickerMsgId === msg.id
                            ? 'bg-[#15803D] text-white'
                            : 'bg-[#F2F6F3] hover:bg-[#E2EBE4] text-[#4A6355]'
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {isMsgDeleted ? (
                    <p
                      className={`text-sm italic leading-relaxed ${
                        isMsgModerationRemoved
                          ? isMine
                            ? 'text-amber-100'
                            : activeTheme.isDark
                              ? 'text-red-300'
                              : 'text-red-700'
                          : isMine
                            ? activeTheme.outgoingTimestampClass
                            : activeTheme.incomingTimestampClass
                      }`}
                    >
                      {isMsgModerationRemoved
                        ? hasUnsafeLinkBlocked
                          ? LINK_FIREWALL_REMOVED_MESSAGE
                          : msg.content?.startsWith(MODERATION_REMOVED_MESSAGE)
                            ? msg.content
                            : MODERATION_REMOVED_MESSAGE
                        : isMine
                          ? DELETED_FOR_EVERYONE_YOU
                          : DELETED_FOR_EVERYONE_SENTINEL}
                    </p>
                  ) : callHistory ? (
                    <div className="flex items-center gap-2.5 py-0.5">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          callHistory.outcome === 'completed'
                            ? isMine
                              ? 'bg-white/15 text-white'
                              : activeTheme.isDark
                                ? 'bg-white/10 text-[#6EE7B7]'
                                : 'bg-[#F2F6F3] text-[#15803D]'
                            : isMine
                              ? 'bg-white/15 text-amber-200'
                              : activeTheme.isDark
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-red-50 text-red-600'
                        }`}
                      >
                        {callHistory.outcome === 'completed' ? (
                          callHistory.callType === 'video' ? (
                            <Video className="w-4 h-4" />
                          ) : (
                            <Phone className="w-4 h-4" />
                          )
                        ) : (
                          <PhoneMissed className="w-4 h-4" />
                        )}
                      </div>
                      <span
                        className={`text-sm font-medium ${
                          callHistory.outcome !== 'completed'
                            ? isMine
                              ? 'text-amber-100'
                              : activeTheme.isDark
                                ? 'text-red-300'
                                : 'text-red-700'
                            : ''
                        }`}
                      >
                        {callHistory.label}
                      </span>
                    </div>
                  ) : (
                    <>
                      {showMedia && resolvedMediaUrl && isAudio && (
                        <VoiceNotePlayer
                          messageId={msg.id}
                          src={resolvedMediaUrl}
                          isMine={isMine}
                          isDark={activeTheme.isDark}
                          onExpiredOrError={() => {
                            if (!hasLocalCachedMedia) {
                              setBrokenMediaIds((prev) => ({
                                ...prev,
                                [msg.id]: true,
                              }));
                            }
                          }}
                        />
                      )}

                      {showMedia && resolvedMediaUrl && isPdf && (
                        <button
                          type="button"
                          onClick={(e) => {
                            if (longPressTriggeredRef.current) {
                              e.preventDefault();
                              return;
                            }
                            if (hasSelection) {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleMessageSelection(msg.id);
                              return;
                            }
                            e.stopPropagation();
                            if (hasLocalCachedMedia && (!msg.media_url || mediaExpired)) {
                              void handleDownloadMediaCleanly(msg);
                              return;
                            }
                            const safePdfUrl = normalizeSafeHttpUrl(
                              msg.media_url || ''
                            );
                            if (!safePdfUrl) {
                              if (hasLocalCachedMedia) {
                                void handleDownloadMediaCleanly(msg);
                                return;
                              }
                              notifyUser('Unable to open this PDF link safely.');
                              return;
                            }
                            openExternalUrlSafely(safePdfUrl);
                          }}
                          onTouchStart={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          aria-label={`Open PDF document ${pdfMeta?.fileName || 'Document.pdf'}`}
                          title={hasLocalCachedMedia ? 'Tap to open or save cached PDF' : 'Tap to open PDF'}
                          className={`w-full min-w-[220px] max-w-[290px] rounded-xl px-2.5 py-2.5 flex items-center gap-2.5 text-left transition-colors active:scale-[0.99] ${
                            isMine
                              ? activeTheme.outgoingPdfCardClass
                              : activeTheme.incomingPdfCardClass
                          }`}
                        >
                          <div className="w-10 h-11 rounded-lg bg-red-600 text-white flex flex-col items-center justify-center shrink-0 shadow-2xs">
                            <FileText className="w-4 h-4 leading-none" />
                            <span className="text-[9px] font-bold tracking-wider leading-none mt-0.5">
                              PDF
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate">
                              {pdfMeta?.fileName || 'Document.pdf'}
                            </p>
                            <p
                              className={`text-[11px] font-mono tabular-nums mt-0.5 truncate ${
                                isMine
                                  ? activeTheme.outgoingTimestampClass
                                  : activeTheme.incomingPdfSubtextClass
                              }`}
                            >
                              {pdfMeta?.formattedSize || 'PDF Document'}
                            </p>
                          </div>
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                              isMine
                                ? activeTheme.outgoingPdfBadgeBtnClass
                                : activeTheme.incomingPdfBadgeBtnClass
                            }`}
                          >
                            <ExternalLink className="w-4 h-4" />
                          </div>
                        </button>
                      )}

                      {showMedia && resolvedMediaUrl && isVideo && (() => {
                        const posterUrl = videoPosterByMsgId[msg.id] || null;
                        const isBusyDownload = Boolean(activeInlineDownload);
                        const isUploadingVid = Boolean(msg._isUploading);
                        const isBlurredVid =
                          needsIncomingMediaDownload && !isUploadingVid;
                        const ringRadius = 20;
                        const ringCircumference = 2 * Math.PI * ringRadius;
                        const dlPct = activeInlineDownload?.percent ?? 0;
                        const ringOffset =
                          ringCircumference *
                          (1 - Math.max(0.06, Math.min(1, dlPct / 100)));

                        return (
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={
                              isUploadingVid
                                ? 'Uploading video'
                                : isBusyDownload
                                  ? 'Downloading video'
                                  : isBlurredVid
                                    ? `Download video${mediaFileSizeLabel ? ` (${mediaFileSizeLabel})` : ''}`
                                    : 'Play video fullscreen'
                            }
                            onClick={(e) => {
                              if (longPressTriggeredRef.current) {
                                e.preventDefault();
                                return;
                              }
                              if (hasSelection) {
                                e.preventDefault();
                                e.stopPropagation();
                                toggleMessageSelection(msg.id);
                                return;
                              }
                              if (isUploadingVid) return;
                              e.stopPropagation();
                              if (isBusyDownload) {
                                handleCancelInlineMediaDownload(msg.id);
                                return;
                              }
                              if (isBlurredVid) {
                                void handleCacheIncomingMedia(msg, 'video');
                                return;
                              }
                              setLightboxMessage(msg);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (isUploadingVid) return;
                                if (isBusyDownload) {
                                  handleCancelInlineMediaDownload(msg.id);
                                } else if (isBlurredVid) {
                                  void handleCacheIncomingMedia(msg, 'video');
                                } else {
                                  setLightboxMessage(msg);
                                }
                              }
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openSelectionForMsg(msg.id, e.currentTarget);
                            }}
                            className="relative w-[248px] sm:w-[272px] max-w-full rounded-[13px] overflow-hidden bg-gradient-to-br from-[#102129] via-[#0B141A] to-[#132A23] select-none no-native-callout cursor-pointer group"
                          >
                            {/* Clean First-Frame Thumbnail (NO browser <video controls> sliders) */}
                            {posterUrl ? (
                              <img
                                src={posterUrl}
                                alt="Video thumbnail"
                                draggable={false}
                                className={`block w-full min-h-[168px] max-h-[300px] object-cover transition-all duration-300 pointer-events-none ${
                                  isBlurredVid
                                    ? 'blur-[18px] scale-110 brightness-75'
                                    : isUploadingVid
                                      ? 'brightness-75'
                                      : 'group-active:scale-[0.99]'
                                }`}
                              />
                            ) : (
                              <video
                                key={resolvedMediaUrl}
                                src={buildVideoPreviewSrc(resolvedMediaUrl)}
                                muted
                                playsInline
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                  const dur = e.currentTarget.duration;
                                  if (Number.isFinite(dur) && dur > 0) {
                                    setCachedVideoDuration(msg.id, dur);
                                    setVideoDurationByMsgId((prev) =>
                                      prev[msg.id] === dur
                                        ? prev
                                        : { ...prev, [msg.id]: dur }
                                    );
                                  }
                                }}
                                onLoadedData={(e) => {
                                  const v = e.currentTarget;
                                  if (
                                    Number.isFinite(v.duration) &&
                                    v.duration > 0 &&
                                    !videoDurationByMsgId[msg.id]
                                  ) {
                                    setCachedVideoDuration(msg.id, v.duration);
                                    setVideoDurationByMsgId((prev) => ({
                                      ...prev,
                                      [msg.id]: v.duration,
                                    }));
                                  }
                                  if (
                                    videoPosterByMsgId[msg.id] ||
                                    !resolvedMediaUrl.startsWith('blob:') ||
                                    !v.videoWidth ||
                                    !v.videoHeight
                                  ) {
                                    return;
                                  }
                                  try {
                                    const scale =
                                      v.videoWidth > 480
                                        ? 480 / v.videoWidth
                                        : 1;
                                    const canvas =
                                      document.createElement('canvas');
                                    canvas.width = Math.max(
                                      1,
                                      Math.round(v.videoWidth * scale)
                                    );
                                    canvas.height = Math.max(
                                      1,
                                      Math.round(v.videoHeight * scale)
                                    );
                                    const ctx = canvas.getContext('2d');
                                    if (!ctx) return;
                                    ctx.drawImage(
                                      v,
                                      0,
                                      0,
                                      canvas.width,
                                      canvas.height
                                    );
                                    const dataUrl = canvas.toDataURL(
                                      'image/jpeg',
                                      0.76
                                    );
                                    if (
                                      dataUrl.startsWith(
                                        'data:image/jpeg;base64,'
                                      ) &&
                                      dataUrl.length > 200
                                    ) {
                                      setCachedVideoPoster(msg.id, dataUrl);
                                      setVideoPosterByMsgId((prev) =>
                                        prev[msg.id]
                                          ? prev
                                          : { ...prev, [msg.id]: dataUrl }
                                      );
                                    }
                                  } catch {
                                    // ignore tainted/decoder frames
                                  }
                                }}
                                onError={(e) => {
                                  const videoEl = e.currentTarget;
                                  const currentAttr =
                                    videoEl.getAttribute('src') || '';
                                  if (
                                    currentAttr.includes('#t=') &&
                                    videoEl.dataset.fragmentStripped !== '1'
                                  ) {
                                    videoEl.dataset.fragmentStripped = '1';
                                    videoEl.src =
                                      stripVideoPreviewFragment(currentAttr);
                                    return;
                                  }
                                  if (
                                    hasLocalCachedMedia &&
                                    !mediaExpired &&
                                    msg.media_url &&
                                    videoEl.dataset.fallbackApplied !== '1'
                                  ) {
                                    videoEl.dataset.fallbackApplied = '1';
                                    videoEl.src = buildVideoPreviewSrc(
                                      msg.media_url
                                    );
                                    return;
                                  }
                                  if (!isUploadingVid) {
                                    setBrokenMediaIds((prev) => ({
                                      ...prev,
                                      [msg.id]: true,
                                    }));
                                  }
                                }}
                                className={`block w-full min-h-[168px] max-h-[300px] object-cover pointer-events-none transition-all duration-300 ${
                                  isBlurredVid
                                    ? 'blur-[18px] scale-110 brightness-75'
                                    : isUploadingVid
                                      ? 'brightness-75'
                                      : ''
                                }`}
                              />
                            )}

                            {/* Subtle Bottom Gradient Scrim for Crisp Badge & Timestamp Readability */}
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />

                            {/* Center Overlay: Circular Upload Ring / Download Spinner / Size Pill / White Play Circle */}
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                              {isUploadingVid || isBusyDownload ? (
                                <div
                                  className="relative w-13 h-13 rounded-full bg-black/55 backdrop-blur-md border border-white/20 shadow-xl flex items-center justify-center pointer-events-auto"
                                  title={
                                    isBusyDownload
                                      ? 'Tap to cancel download'
                                      : 'Uploading video...'
                                  }
                                >
                                  <svg
                                    viewBox="0 0 48 48"
                                    className={`w-12 h-12 ${
                                      isUploadingVid ||
                                      activeInlineDownload?.indeterminate
                                        ? 'animate-spin'
                                        : '-rotate-90'
                                    }`}
                                  >
                                    <circle
                                      cx="24"
                                      cy="24"
                                      r={ringRadius}
                                      fill="none"
                                      stroke="rgba(255,255,255,0.22)"
                                      strokeWidth="2.8"
                                    />
                                    <circle
                                      cx="24"
                                      cy="24"
                                      r={ringRadius}
                                      fill="none"
                                      stroke="#ffffff"
                                      strokeWidth="2.8"
                                      strokeLinecap="round"
                                      strokeDasharray={
                                        isUploadingVid ||
                                        activeInlineDownload?.indeterminate
                                          ? '36 92'
                                          : `${ringCircumference}`
                                      }
                                      strokeDashoffset={
                                        isUploadingVid ||
                                        activeInlineDownload?.indeterminate
                                          ? 0
                                          : ringOffset
                                      }
                                      className="transition-[stroke-dashoffset] duration-200 ease-out"
                                    />
                                  </svg>
                                  <X className="w-4.5 h-4.5 text-white absolute" />
                                </div>
                              ) : isBlurredVid ? (
                                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/62 hover:bg-black/72 backdrop-blur-md border border-white/15 text-white text-xs font-semibold shadow-xl tabular-nums active:scale-95 transition-transform">
                                  <Download className="w-4 h-4 shrink-0" />
                                  <span>{mediaFileSizeLabel || 'Video'}</span>
                                </div>
                              ) : (
                                <div className="w-14 h-14 rounded-full bg-white/85 group-hover:bg-white text-[#0B141A] shadow-xl backdrop-blur-xs flex items-center justify-center transition-transform duration-150 group-active:scale-90">
                                  <Play className="w-6 h-6 fill-current ml-0.5" />
                                </div>
                              )}
                            </div>

                            {/* Bottom-Left Overlay: 🎥 Duration Badge (or Live Progress) */}
                            <div className="pointer-events-none absolute left-2.5 bottom-1.5 flex items-center gap-1 text-[11px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] tabular-nums">
                              <Video className="w-3.5 h-3.5 fill-white/90 text-white shrink-0" />
                              <span>
                                {isUploadingVid
                                  ? videoDurationLabel || 'Sending...'
                                  : isBusyDownload &&
                                      !activeInlineDownload?.indeterminate
                                    ? `${activeInlineDownload.percent}%`
                                    : videoDurationLabel ||
                                      (isBlurredVid ? 'Video' : '0:00')}
                              </span>
                            </div>

                            {/* Bottom-Right Overlay: Timestamp + Read Ticks (for media-only bubbles) */}
                            {overlayTimestampInsideMedia && (
                              <div className="pointer-events-none absolute right-2 bottom-1.5 flex items-center gap-1 text-[10px] font-mono tabular-nums text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                                <span>{formatMessageTime(msg.created_at)}</span>
                                {isMine && !isMsgDeleted && (
                                  <MessageStatusTicks
                                    status={resolveMessageStatus(msg)}
                                    variant="bubble"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {showMedia && resolvedMediaUrl && !isAudio && !isPdf && !isVideo && (() => {
                        const isUploadingImg = Boolean(msg._isUploading);
                        const isBusyDownload = Boolean(activeInlineDownload);
                        const isBlurredImg =
                          needsIncomingMediaDownload && !isUploadingImg;
                        const photoSrc =
                          cachedMediaByMsgId[msg.id]?.objectUrl ||
                          msg.media_url ||
                          '';
                        const ringRadius = 20;
                        const ringCircumference = 2 * Math.PI * ringRadius;
                        const dlPct = activeInlineDownload?.percent ?? 0;
                        const ringOffset =
                          ringCircumference *
                          (1 - Math.max(0.06, Math.min(1, dlPct / 100)));

                        return (
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={
                              isUploadingImg
                                ? 'Sending photo'
                                : isBusyDownload
                                  ? 'Downloading photo'
                                  : isBlurredImg
                                    ? `Download photo${mediaFileSizeLabel ? ` (${mediaFileSizeLabel})` : ''}`
                                    : 'View photo fullscreen'
                            }
                            onClick={(e) => {
                              if (longPressTriggeredRef.current) {
                                e.preventDefault();
                                return;
                              }
                              if (hasSelection) {
                                e.preventDefault();
                                e.stopPropagation();
                                toggleMessageSelection(msg.id);
                                return;
                              }
                              if (isUploadingImg) return;
                              e.stopPropagation();
                              if (isBusyDownload) {
                                handleCancelInlineMediaDownload(msg.id);
                                return;
                              }
                              if (isBlurredImg) {
                                void handleCacheIncomingMedia(msg, 'photo');
                                return;
                              }
                              setLightboxMessage(msg);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (isUploadingImg) return;
                                if (isBusyDownload) {
                                  handleCancelInlineMediaDownload(msg.id);
                                } else if (isBlurredImg) {
                                  void handleCacheIncomingMedia(msg, 'photo');
                                } else {
                                  setLightboxMessage(msg);
                                }
                              }
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openSelectionForMsg(msg.id, e.currentTarget);
                            }}
                            className={`relative block rounded-[13px] overflow-hidden bg-black/10 select-none no-native-callout ${
                              isBlurredImg ? 'cursor-pointer' : 'cursor-zoom-in'
                            }`}
                          >
                            <img
                              key={photoSrc || msg.id}
                              src={photoSrc}
                              alt={
                                isUploadingImg
                                  ? 'Sending family photo'
                                  : 'Shared family photo'
                              }
                              loading="eager"
                              decoding="sync"
                              draggable={false}
                              onError={(e) => {
                                const imgEl = e.currentTarget;
                                if (
                                  hasLocalCachedMedia &&
                                  msg.media_url &&
                                  imgEl.dataset.fallbackApplied !== '1'
                                ) {
                                  imgEl.dataset.fallbackApplied = '1';
                                  imgEl.src = msg.media_url;
                                  return;
                                }
                                if (!hasLocalCachedMedia && !isUploadingImg) {
                                  setBrokenMediaIds((prev) => ({
                                    ...prev,
                                    [msg.id]: true,
                                  }));
                                }
                              }}
                              className={`block max-h-72 min-w-[180px] w-full object-cover select-none pointer-events-none transition-all duration-300 ${
                                isBlurredImg
                                  ? 'blur-[18px] scale-110 brightness-90'
                                  : isUploadingImg
                                    ? 'brightness-75'
                                    : ''
                              }`}
                            />

                            {/* Bottom gradient scrim when timestamp overlays inside photo */}
                            {overlayTimestampInsideMedia && (
                              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />
                            )}

                            {/* Upload Ring / Download Spinner / WhatsApp Blur Size Pill */}
                            {(isUploadingImg ||
                              isBusyDownload ||
                              isBlurredImg) && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/15">
                                {isUploadingImg || isBusyDownload ? (
                                  <div
                                    className="relative w-13 h-13 rounded-full bg-black/55 backdrop-blur-md border border-white/20 shadow-xl flex items-center justify-center"
                                    title={
                                      isBusyDownload
                                        ? 'Tap to cancel download'
                                        : 'Sending photo...'
                                    }
                                  >
                                    <svg
                                      viewBox="0 0 48 48"
                                      className={`w-12 h-12 ${
                                        isUploadingImg ||
                                        activeInlineDownload?.indeterminate
                                          ? 'animate-spin'
                                          : '-rotate-90'
                                      }`}
                                    >
                                      <circle
                                        cx="24"
                                        cy="24"
                                        r={ringRadius}
                                        fill="none"
                                        stroke="rgba(255,255,255,0.22)"
                                        strokeWidth="2.8"
                                      />
                                      <circle
                                        cx="24"
                                        cy="24"
                                        r={ringRadius}
                                        fill="none"
                                        stroke="#ffffff"
                                        strokeWidth="2.8"
                                        strokeLinecap="round"
                                        strokeDasharray={
                                          isUploadingImg ||
                                          activeInlineDownload?.indeterminate
                                            ? '36 92'
                                            : `${ringCircumference}`
                                        }
                                        strokeDashoffset={
                                          isUploadingImg ||
                                          activeInlineDownload?.indeterminate
                                            ? 0
                                            : ringOffset
                                        }
                                        className="transition-[stroke-dashoffset] duration-200 ease-out"
                                      />
                                    </svg>
                                    <X className="w-4.5 h-4.5 text-white absolute" />
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/62 hover:bg-black/72 backdrop-blur-md border border-white/15 text-white text-xs font-semibold shadow-xl tabular-nums active:scale-95 transition-transform">
                                    <Download className="w-4 h-4 shrink-0" />
                                    <span>{mediaFileSizeLabel || 'Photo'}</span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Bottom-Right Overlay: Timestamp + Read Ticks (media-only photo) */}
                            {overlayTimestampInsideMedia && (
                              <div className="pointer-events-none absolute right-2 bottom-1.5 flex items-center gap-1 text-[10px] font-mono tabular-nums text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                                <span>{formatMessageTime(msg.created_at)}</span>
                                {isMine && !isMsgDeleted && (
                                  <MessageStatusTicks
                                    status={resolveMessageStatus(msg)}
                                    variant="bubble"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {!hasLocalCachedMedia &&
                        (msg.media_url || Boolean(isVideo && mediaExpired)) &&
                        (mediaBroken || mediaExpired) && (() => {
                          const is24hExpiry =
                            isVideo ||
                            Boolean(
                              msg.media_path &&
                                /(?:^|\/)(?:broadcast-photo|voice-broadcast|video-broadcast)-/i.test(
                                  msg.media_path
                                )
                            ) ||
                            Boolean(
                              msg.media_url &&
                                /(?:broadcast-photo|voice-broadcast|video-broadcast)-/i.test(
                                  msg.media_url
                                )
                            ) ||
                            Boolean(
                              msg.media_expires_at &&
                                msg.created_at &&
                                new Date(msg.media_expires_at).getTime() -
                                  new Date(msg.created_at).getTime() <=
                                  36 * 60 * 60 * 1000
                            );
                          return (
                            <p
                              className={`text-[11px] italic flex items-center gap-1.5 ${
                                isMine
                                  ? activeTheme.outgoingTimestampClass
                                  : activeTheme.incomingTimestampClass
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              {isVideo && is24hExpiry
                                ? 'Video removed after 24-hour auto-delete'
                                : `${
                                    isPdf
                                      ? 'PDF document'
                                      : isAudio
                                        ? 'Voice note'
                                        : isVideo
                                          ? 'Video'
                                          : 'Photo'
                                  } removed after ${
                                    is24hExpiry
                                      ? '24-hour'
                                      : `${CHAT_MEDIA_TTL_DAYS}-day`
                                  } storage cleanup`}
                            </p>
                          );
                        })()}

                      {isBroadcastMsg && (
                        <div
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide uppercase ${
                            isMine
                              ? 'bg-white/15 text-white/95 border border-white/20'
                              : activeTheme.isDark
                                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/25'
                                : 'bg-emerald-50 text-[#15803D] border border-emerald-200/80'
                          }`}
                        >
                          <Megaphone className="w-3 h-3 shrink-0" />
                          <span>Broadcast</span>
                        </div>
                      )}

                      {parsedContent && parsedContent.quoteAuthor && (
                        <div
                          className={`rounded-xl px-2.5 py-1.5 border-l-4 text-xs ${
                            isMine
                              ? activeTheme.outgoingQuoteClass
                              : activeTheme.incomingQuoteClass
                          }`}
                        >
                          <p
                            className={`font-semibold text-[11px] ${
                              isMine
                                ? activeTheme.outgoingQuoteAuthorClass
                                : activeTheme.incomingQuoteAuthorClass
                            }`}
                          >
                            {parsedContent.quoteAuthor}
                          </p>
                          <p className="text-[11px] opacity-90 line-clamp-2 break-words">
                            {parsedContent.quoteSnippet}
                          </p>
                        </div>
                      )}

                      {cardParsed.isCard && cardParsed.card && (
                        <IslamicGreetingCard
                          card={cardParsed.card}
                          isMine={isMine}
                        />
                      )}

                      {liveLocParsed.isLiveLocation && liveLocParsed.payload && (() => {
                        const livePayload = liveLocParsed.payload!;
                        const cardIsActive =
                          isLiveLocationPayloadActive(livePayload);
                        // Auto-link if the other participant in this chat also has an active live location message
                        const counterpartActiveMsg = cardIsActive
                          ? [...messages]
                              .reverse()
                              .find((other) => {
                                if (
                                  other.id === msg.id ||
                                  other.sender_id === msg.sender_id ||
                                  isDeletedMessage(other)
                                ) {
                                  return false;
                                }
                                const otherParsed = parseLiveLocationMarker(
                                  other.content
                                );
                                return Boolean(
                                  otherParsed.isLiveLocation &&
                                    otherParsed.payload &&
                                    isLiveLocationPayloadActive(
                                      otherParsed.payload
                                    )
                                );
                              })
                          : undefined;
                        const counterpartPayload = counterpartActiveMsg
                          ? parseLiveLocationMarker(counterpartActiveMsg.content)
                              .payload
                          : null;
                        const counterpartPeerPin: LiveLocationPeerPin | null =
                          counterpartPayload
                            ? {
                                userId: isMine ? peer.id : currentUser.id,
                                name: isMine
                                  ? peer.full_name
                                  : currentUser.full_name,
                                avatarUrl: isMine
                                  ? peer.avatar_url
                                  : currentUser.avatar_url,
                                lat: counterpartPayload.lat,
                                lng: counterpartPayload.lng,
                                acc: counterpartPayload.acc,
                                speedMps: counterpartPayload.speedMps,
                                heading: counterpartPayload.heading,
                                updatedAt: counterpartPayload.updatedAt,
                                trail: counterpartPayload.trail,
                              }
                            : null;
                        const overlayPin =
                          liveLocationPeerOverlays[msg.id] ??
                          counterpartPeerPin ??
                          null;
                        const isJoinedOnThisCard =
                          !isMine &&
                          cardIsActive &&
                          (activeJoinedLiveLocationMessageId === msg.id ||
                            Boolean(
                              activeLiveLocationMessageId &&
                                counterpartActiveMsg?.id ===
                                  activeLiveLocationMessageId
                            ));
                        return (
                          <LiveLocationMapCard
                            payload={livePayload}
                            senderName={
                              isMine ? currentUser.full_name : peer.full_name
                            }
                            senderAvatarUrl={
                              isMine ? currentUser.avatar_url : peer.avatar_url
                            }
                            peerName={
                              isMine ? peer.full_name : currentUser.full_name
                            }
                            peerAvatarUrl={
                              isMine ? peer.avatar_url : currentUser.avatar_url
                            }
                            peerOverlay={overlayPin}
                            isMine={isMine}
                            isJoinedByMe={isJoinedOnThisCard}
                            joiningLiveMap={
                              !isMine && joiningLiveLocationMessageId === msg.id
                            }
                            isDarkTheme={activeTheme.isDark}
                            onStopLiveLocation={
                              isMine && cardIsActive && onStopLiveLocation
                                ? () => onStopLiveLocation(msg.id)
                                : undefined
                            }
                            onJoinLiveLocation={
                              !isMine && cardIsActive && onJoinLiveLocation
                                ? () => onJoinLiveLocation(msg, livePayload)
                                : undefined
                            }
                            onStopJoinedPin={
                              !isMine &&
                              cardIsActive &&
                              isJoinedOnThisCard &&
                              onStopJoinedLiveLocation
                                ? () => {
                                    if (
                                      activeJoinedLiveLocationMessageId ===
                                      msg.id
                                    ) {
                                      return onStopJoinedLiveLocation(msg.id);
                                    }
                                    if (
                                      activeLiveLocationMessageId &&
                                      counterpartActiveMsg?.id ===
                                        activeLiveLocationMessageId &&
                                      onStopLiveLocation
                                    ) {
                                      return onStopLiveLocation(
                                        activeLiveLocationMessageId
                                      );
                                    }
                                    return undefined;
                                  }
                                : undefined
                            }
                          />
                        );
                      })()}

                      {gifParsed.isGif && gifParsed.gifUrl && (
                        brokenMediaIds[msg.id] ? (
                          <div
                            className={`rounded-xl px-3 py-4 text-xs flex items-center justify-center border ${
                              isMine
                                ? 'bg-white/10 border-white/20 text-white/85'
                                : activeTheme.isDark
                                  ? 'bg-white/10 border-white/15 text-[#CBD5E1]'
                                  : 'bg-[#F2F6F3] border-[#D4E2D7] text-[#4A6355]'
                            }`}
                          >
                            Animated GIF unavailable offline
                          </div>
                        ) : (
                          <div className="relative overflow-hidden rounded-xl bg-black/10 select-none no-native-callout">
                            <img
                              src={gifParsed.gifUrl}
                              alt="Family-safe animated GIF"
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              draggable={false}
                              onError={() =>
                                setBrokenMediaIds((prev) => ({
                                  ...prev,
                                  [msg.id]: true,
                                }))
                              }
                              className="max-h-60 w-auto max-w-full object-cover rounded-xl select-none pointer-events-none"
                            />
                            <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white uppercase">
                              GIF
                            </span>
                          </div>
                        )
                      )}

                      {renderedTextBody && (
                        <p
                          className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            msg.content === REDACTED_MODERATION_MESSAGE
                              ? isMine
                                ? 'italic text-amber-100'
                                : activeTheme.isDark
                                  ? 'italic text-red-300'
                                  : 'italic text-red-700'
                              : ''
                          }`}
                        >
                          {(() => {
                            const visibleBody =
                              bodyTruncation.isTruncated && !isBodyExpanded
                                ? bodyTruncation.previewText
                                : renderedTextBody;
                            if (msg.content === REDACTED_MODERATION_MESSAGE) {
                              return visibleBody;
                            }
                            return renderTextWithClickableLinks(
                              visibleBody,
                              isMine,
                              msg.created_at,
                              msg.id
                            );
                          })()}
                          {bodyTruncation.isTruncated && (
                            <>
                              {' '}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (hasSelection) {
                                    toggleMessageSelection(msg.id);
                                    return;
                                  }
                                  setExpandedLongMsgIds((prev) => ({
                                    ...prev,
                                    [msg.id]: !isBodyExpanded,
                                  }));
                                }}
                                onTouchStart={(e) => e.stopPropagation()}
                                onTouchEnd={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`inline font-medium hover:underline underline-offset-2 ${
                                  isMine
                                    ? activeTheme.outgoingReadMoreClass
                                    : activeTheme.incomingReadMoreClass
                                }`}
                              >
                                {isBodyExpanded ? 'Show less' : '... Read more'}
                              </button>
                            </>
                          )}
                        </p>
                      )}

                      {sharedLocationPin && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onTouchStart={(e) => e.stopPropagation()}
                          onTouchEnd={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          className={`rounded-xl border p-2.5 space-y-2 ${
                            isMine
                              ? 'bg-white/12 border-white/25 text-white'
                              : activeTheme.isDark
                                ? 'bg-white/10 border-white/15 text-[#F1F5F3]'
                                : 'bg-[#F2F6F3] border-[#D4E2D7] text-[#0F2419]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  isMine
                                    ? 'bg-white/20 text-white'
                                    : 'bg-[#15803D] text-white'
                                }`}
                              >
                                <MapPin className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                {(() => {
                                  const accMatch = (
                                    renderedTextBody || ''
                                  ).match(
                                    /\((±\d+m(?:\s*(?:GPS|Approx))?)\)/i
                                  );
                                  const accLabel = accMatch ? accMatch[1] : null;
                                  const isApproxBadge = Boolean(
                                    accLabel && /approx/i.test(accLabel)
                                  );
                                  const cleanTitle = (
                                    sharedLocationPin.labelHint || ''
                                  )
                                    .replace(
                                      /\s*\(±\d+m(?:\s*(?:GPS|Approx))?\)\s*/i,
                                      ''
                                    )
                                    .trim();
                                  return (
                                    <>
                                      <p className="text-xs font-bold truncate">
                                        {cleanTitle ||
                                          (isMine
                                            ? 'Shared Location Pin'
                                            : `${peer.full_name}'s Location Pin`)}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                        <p
                                          className={`text-[10px] font-mono tabular-nums truncate ${
                                            isMine
                                              ? 'text-white/80'
                                              : activeTheme.isDark
                                                ? 'text-[#B7DEC5]'
                                                : 'text-[#4A6355]'
                                          }`}
                                        >
                                          {sharedLocationPin.lat.toFixed(5)},{' '}
                                          {sharedLocationPin.lng.toFixed(5)}
                                        </p>
                                        {accLabel && (
                                          <span
                                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold leading-none ${
                                              isApproxBadge
                                                ? isMine
                                                  ? 'bg-amber-400/25 text-amber-100 border border-amber-200/40'
                                                  : 'bg-amber-100 text-amber-900 border border-amber-300'
                                                : isMine
                                                  ? 'bg-white/20 text-white border border-white/25'
                                                  : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                                            }`}
                                          >
                                            {accLabel}
                                          </span>
                                        )}
                                      </div>
                                    </>
                                  );
                                })()}
                              </div>
                            </div>
                            {(() => {
                              const msgCreatedMs = new Date(
                                msg.created_at
                              ).getTime();
                              const holdExpired =
                                !Number.isFinite(msgCreatedMs) ||
                                linkNowMs - msgCreatedMs >=
                                  LINK_QUARANTINE_HOLD_MS;
                              const mapsTargetUrl = `https://www.google.com/maps?q=${sharedLocationPin.lat.toFixed(6)},${sharedLocationPin.lng.toFixed(6)}`;
                              return (
                                <button
                                  type="button"
                                  disabled={!holdExpired}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!holdExpired) return;
                                    setShowSafetyMenu(false);
                                    setActiveLinkUrl(mapsTargetUrl);
                                  }}
                                  title={
                                    holdExpired
                                      ? 'Open in Google Maps'
                                      : 'Map link unlocks after safety hold'
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-55 ${
                                    isMine
                                      ? 'bg-white/15 hover:bg-white/25 text-white'
                                      : 'bg-white border border-[#D4E2D7] text-[#14532D] hover:bg-emerald-50'
                                  }`}
                                >
                                  <span>Map</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              );
                            })()}
                          </div>

                          {onSetSafeCheckOutDestination && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowSafetyMenu(false);
                                onSetSafeCheckOutDestination({
                                  lat: sharedLocationPin.lat,
                                  lng: sharedLocationPin.lng,
                                  label:
                                    sharedLocationPin.labelHint &&
                                    sharedLocationPin.labelHint !==
                                      'Shared Location Pin'
                                      ? sharedLocationPin.labelHint
                                      : isMine
                                        ? 'Shared Location Pin'
                                        : `${peer.full_name}'s Location`,
                                  senderId: isMine ? undefined : peer.id,
                                  senderName: isMine
                                    ? currentUser.full_name
                                    : peer.full_name,
                                });
                              }}
                              className={`w-full min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99] ${
                                isMine
                                  ? 'bg-white text-[#14532D] hover:bg-emerald-50'
                                  : 'bg-[#15803D] text-white hover:bg-[#14532D]'
                              }`}
                            >
                              <Navigation className="w-3.5 h-3.5 shrink-0" />
                              <span>Set as Check-Out Destination</span>
                            </button>
                          )}
                        </div>
                      )}

                      {isTranslationOpen && cachedTranslation && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onTouchStart={(e) => e.stopPropagation()}
                          onTouchEnd={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          className={`pt-2 mt-1.5 border-t space-y-1.5 ${
                            isMine
                              ? activeTheme.outgoingDividerBorderClass
                              : activeTheme.incomingDividerBorderClass
                          }`}
                        >
                          <p
                            className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                              isMine
                                ? 'text-white/95'
                                : activeTheme.isDark
                                  ? 'text-[#F1F5F3]'
                                  : 'text-[#0F2419]'
                            }`}
                          >
                            {transTruncation.isTruncated && !isTransExpanded
                              ? transTruncation.previewText
                              : cachedTranslation}
                            {transTruncation.isTruncated && (
                              <>
                                {' '}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedLongTransIds((prev) => ({
                                      ...prev,
                                      [msg.id]: !isTransExpanded,
                                    }));
                                  }}
                                  onTouchStart={(e) => e.stopPropagation()}
                                  onTouchEnd={(e) => e.stopPropagation()}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  className={`inline font-medium hover:underline underline-offset-2 ${
                                    isMine
                                      ? activeTheme.outgoingReadMoreClass
                                      : activeTheme.incomingReadMoreClass
                                  }`}
                                >
                                  {isTransExpanded
                                    ? 'Show less'
                                    : '... Read more'}
                                </button>
                              </>
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedTranslations((prev) => ({
                                ...prev,
                                [msg.id]: false,
                              }));
                            }}
                            onTouchStart={(e) => e.stopPropagation()}
                            onTouchEnd={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`text-[11px] font-medium underline-offset-2 hover:underline ${
                              isMine
                                ? activeTheme.outgoingTranslateBtnClass
                                : activeTheme.incomingTranslateBtnClass
                            }`}
                          >
                            Translated to Hindi · Hide
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {!overlayTimestampInsideMedia && (
                    <div
                      className={`flex items-center gap-2 text-[10px] font-mono tabular-nums ${
                        translatableText && !isTranslationOpen
                          ? 'justify-between'
                          : 'justify-end'
                      } ${
                        isMine
                          ? activeTheme.outgoingTimestampClass
                          : activeTheme.incomingTimestampClass
                      }`}
                    >
                      {translatableText && !isTranslationOpen && (
                        <button
                          type="button"
                          disabled={isTranslating}
                          onTouchStart={(e) => e.stopPropagation()}
                          onTouchEnd={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (hasSelection) {
                              toggleMessageSelection(msg.id);
                              return;
                            }
                            void handleToggleTranslate(msg.id, translatableText);
                          }}
                          aria-label="Translate message to Hindi"
                          title="हिन्दी में देखें"
                          className={`inline-flex items-center gap-1 font-sans text-[11px] font-medium transition-opacity active:opacity-70 disabled:opacity-65 ${
                            isMine
                              ? activeTheme.outgoingTranslateBtnClass
                              : activeTheme.incomingTranslateBtnClass
                          }`}
                        >
                          {isTranslating ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Translating...</span>
                            </>
                          ) : translateError ? (
                            <span
                              className={
                                isMine ? 'text-amber-200' : 'text-red-500'
                              }
                            >
                              Retry Translate
                            </span>
                          ) : (
                            <span>🌐 Translate</span>
                          )}
                        </button>
                      )}

                      <div className="flex items-center gap-1 ml-auto shrink-0">
                        <span>{formatMessageTime(msg.created_at)}</span>
                        {isMine && !isMsgDeleted && (
                          <MessageStatusTicks
                            status={resolveMessageStatus(msg)}
                            variant="bubble"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                  {!isMine && canQuickForwardMedia && (
                    <button
                      type="button"
                      onTouchStart={(e) => e.stopPropagation()}
                      onTouchEnd={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openForwardModal([msg]);
                      }}
                      aria-label={isVideo ? 'Forward video' : 'Forward photo'}
                      title="Forward"
                      className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white border border-white/15 shadow-sm backdrop-blur-xs flex items-center justify-center shrink-0 active:scale-90 transition-all"
                    >
                      <Forward className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Reaction Badges Below Bubble */}
                {reactionsEntries.length > 0 && (
                  <div
                    className={`flex flex-wrap items-center gap-1 -mt-1.5 px-1.5 z-10 ${
                      isMine ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {reactionsEntries.map(([emoji, users]) => {
                      const iReacted = users.includes(currentUser.id);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onToggleReaction?.(msg.id, emoji);
                          }}
                          aria-label={`${emoji} (${users.length})`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs shadow-xs border transition-transform active:scale-95 ${
                            iReacted
                              ? 'bg-[#DCFCE7] border-[#15803D]/50 text-[#14532D] font-semibold'
                              : activeTheme.reactionBadgeInactiveClass
                          }`}
                        >
                          <span>{emoji}</span>
                          {users.length > 1 && (
                            <span className="text-[10px] font-mono tabular-nums">
                              {users.length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Expanded WhatsApp-Style Full Reaction Emoji Picker (+ button, single selection only) */}
      {reactionPickerMsgId && singleSelectedMessage && (
        <div
          data-whatsapp-selection-ui="true"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="px-2.5 sm:px-4 pb-2 bg-transparent shrink-0 z-30"
        >
          <div className="max-w-md mx-auto rounded-2xl overflow-hidden border border-[#E2EBE4] shadow-xl">
            <EmojiPickerPanel
              headerHint="React to message"
              activeReactionEmoji={
                Object.entries(singleSelectedMessage.reactions || {}).find(
                  ([, users]) =>
                    Array.isArray(users) && users.includes(currentUser.id)
                )?.[0]
              }
              onClose={() => setReactionPickerMsgId(null)}
              onSelectEmoji={(emoji) => {
                const targetId = singleSelectedMessage.id;
                clearSelection();
                void onToggleReaction?.(targetId, emoji);
              }}
            />
          </div>
        </div>
      )}

      {/* Reply Quote Bar / Photo Preview / PDF Preview / Compression Status / Media Error Strip */}
      {(replyingTo ||
        pendingPhoto ||
        pendingPdf ||
        compressingPhoto ||
        uploadingPdf ||
        uploadingVoice ||
        sharingLocation ||
        pendingApproximateLocation ||
        mediaError) && (
        <div
          className={`px-3 py-2 ${activeTheme.composerBarClass} border-t shrink-0 space-y-1.5`}
        >
          {replyingTo && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border border-l-4 px-3 py-2 ${activeTheme.replyQuoteCardClass}`}
            >
              <div className="min-w-0 flex-1">
                <p
                  className={`text-[11px] font-semibold ${activeTheme.headerAccentTextClass} truncate`}
                >
                  Replying to{' '}
                  {replyingTo.sender_id === currentUser.id
                    ? 'You'
                    : peer.full_name}
                </p>
                <p
                  className={`text-xs ${activeTheme.headerSubtextClass} truncate`}
                >
                  {buildReplyPreviewSnippet(
                    replyingTo,
                    Boolean(brokenMediaIds[replyingTo.id]) ||
                      Boolean(
                        replyingTo.media_expires_at &&
                          new Date(replyingTo.media_expires_at).getTime() <=
                            Date.now()
                      )
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="Cancel reply"
                className={`min-h-[32px] min-w-[32px] rounded-lg ${activeTheme.composerIconBtnClass} flex items-center justify-center shrink-0`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {compressingPhoto && (
            <p className="text-xs text-[#14532D] font-medium">
              Compressing photo to ≤1080px WebP/JPEG...
            </p>
          )}
          {uploadingPdf && (
            <p className="text-xs text-[#14532D] font-medium flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              Uploading PDF document...
            </p>
          )}
          {uploadingVoice && (
            <p className="text-xs text-[#14532D] font-medium flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              Sending compact voice note...
            </p>
          )}
          {sharingLocation && (
            <p className="text-xs text-[#14532D] font-medium flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                Locking exact GPS pinpoint...
                {locationLockAccuracyMeters !== null ? (
                  <span className="ml-1 font-mono tabular-nums font-bold">
                    ±{locationLockAccuracyMeters}m
                  </span>
                ) : null}
              </span>
            </p>
          )}
          {startingLiveLocation && (
            <p className="text-xs text-[#14532D] font-medium flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                Starting Live Location road map...
                {liveLocationAccuracyMeters !== null ? (
                  <span className="ml-1 font-mono tabular-nums font-bold">
                    ±{liveLocationAccuracyMeters}m
                  </span>
                ) : null}
              </span>
            </p>
          )}
          {pendingApproximateLocation && !sharingLocation && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium text-amber-950 leading-snug">
                    {pendingApproximateLocation.accuracyMeters !== null
                      ? `Only approximate location (±${pendingApproximateLocation.accuracyMeters}m) is available — enable Precise Location for exact pin, or tap Send Anyway.`
                      : 'Only approximate location is allowed — enable Precise Location in App Settings for an exact GPS pinpoint.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingApproximateLocation(null)}
                  aria-label="Dismiss location warning"
                  className="p-1 text-amber-700 hover:text-amber-900 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isNativeAndroidApk() && (
                  <button
                    type="button"
                    onClick={() => void openNativeAppLocationSettings()}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-bold transition-colors"
                  >
                    Enable Precise Location
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleShareCurrentLocation()}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[11px] font-semibold transition-colors"
                >
                  Retry GPS
                </button>
                {pendingApproximateLocation.latitude !== null &&
                  pendingApproximateLocation.longitude !== null && (
                    <button
                      type="button"
                      disabled={sendingApproximatePin}
                      onClick={() => void handleConfirmSendApproximateLocation()}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[11px] font-semibold transition-colors"
                    >
                      {sendingApproximatePin ? 'Sending...' : 'Send Anyway'}
                    </button>
                  )}
              </div>
            </div>
          )}
          {mediaError && (
            <div className="flex items-center justify-between gap-2 text-xs text-red-700 font-medium">
              <span className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{mediaError}</span>
              </span>
              <button
                type="button"
                onClick={() => setMediaError(null)}
                aria-label="Dismiss error"
                className="p-1 text-red-600 hover:text-red-800 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {pendingPhoto && !compressingPhoto && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={pendingPhoto.dataUrl}
                  alt="Compressed attachment preview"
                  draggable={false}
                  className="w-12 h-12 rounded-xl object-cover border border-[#E2EBE4] shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0F2419] truncate">
                    Ready ({pendingPhoto.width}×{pendingPhoto.height}{' '}
                    {pendingPhoto.extension.toUpperCase()})
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#15803D] truncate">
                    {formatBytesCompact(pendingPhoto.originalBytes)} →{' '}
                    {formatBytesCompact(pendingPhoto.compressedBytes)} ·
                    Auto-cleans in {CHAT_MEDIA_TTL_DAYS}d
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                aria-label="Remove photo attachment"
                className="min-h-[36px] min-w-[36px] rounded-lg border border-[#E2EBE4] bg-white text-[#4A6355] hover:text-red-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {pendingPdf && !uploadingPdf && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-11 h-12 rounded-xl bg-red-600 text-white flex flex-col items-center justify-center shrink-0 shadow-2xs">
                  <FileText className="w-4 h-4 leading-none" />
                  <span className="text-[9px] font-bold tracking-wider leading-none mt-0.5">
                    PDF
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0F2419] truncate">
                    {pendingPdf.name}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#15803D] truncate">
                    {pendingPdf.sizeLabel} · Auto-cleans in {CHAT_MEDIA_TTL_DAYS}d
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingPdf(null)}
                aria-label="Remove PDF attachment"
                className="min-h-[36px] min-w-[36px] rounded-lg border border-[#E2EBE4] bg-white text-[#4A6355] hover:text-red-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* WhatsApp-Style Chat Input Emojis | Islamic Cards | GIFs Drawer */}
      {showInputEmojiPicker && !isRecordingVoice && (
        <div
          data-emoji-picker-ui="true"
          className={`border-t ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} shrink-0 z-20`}
        >
          <ComposerMediaDrawer
            disabled={sending || compressingPhoto || uploadingPdf || uploadingVoice}
            onClose={() => setShowInputEmojiPicker(false)}
            onSelectIslamicCard={handleSendIslamicCard}
            onSelectGif={handleSendGif}
            emojiContent={
              <EmojiPickerPanel
                hideHeader
                onClose={() => setShowInputEmojiPicker(false)}
                onSelectEmoji={handleInsertEmojiAtCursor}
              />
            }
          />
        </div>
      )}

      {/* WhatsApp-Style Mobile-Safe Bottom Composer Bar */}
      <div className="relative w-full max-w-full shrink-0">
        {showAttachMenu && !isRecordingVoice && (
          <div
            data-attach-menu-ui="true"
            role="menu"
            aria-label="Attachment options"
            className={`absolute bottom-full left-2.5 sm:left-3 mb-2 z-30 w-60 max-w-[calc(100vw-1.25rem)] rounded-2xl ${activeTheme.floatingSurfaceClass} border ${activeTheme.floatingBorderClass} shadow-xl py-1.5`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowAttachMenu(false);
                cameraInputRef.current?.click();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${activeTheme.floatingHoverClass} transition-colors`}
            >
              <span className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}>
                <Camera className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}>
                  Camera
                </span>
                <span className={`block text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}>
                  Take a live photo
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowAttachMenu(false);
                photoInputRef.current?.click();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${activeTheme.floatingHoverClass} transition-colors`}
            >
              <span className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}>
                <ImagePlus className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}>
                  {canUploadVideo ? 'Gallery / Photo & Video' : 'Gallery / Photo'}
                </span>
                <span className={`block text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}>
                  {canUploadVideo
                    ? 'Edit photos or send 24h video'
                    : 'Edit, crop, blur & send'}
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowAttachMenu(false);
                pdfInputRef.current?.click();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${activeTheme.floatingHoverClass} transition-colors`}
            >
              <span className="w-9 h-9 rounded-xl bg-red-500/15 text-red-500 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}>
                  PDF Document (Max 5 MB)
                </span>
                <span className={`block text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}>
                  Opens in PDF viewer
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => void handleShareCurrentLocation()}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${activeTheme.floatingHoverClass} transition-colors`}
            >
              <span className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}>
                <MapPin className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}>
                  Share Location Pin
                </span>
                <span className={`block text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}>
                  Send GPS pin for Check-Out
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowAttachMenu(false);
                setShowInputEmojiPicker(false);
                setLiveLocationPickerOpen(true);
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left ${activeTheme.floatingHoverClass} transition-colors`}
            >
              <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[#15803D] border border-[#15803D]/25 flex items-center justify-center shrink-0">
                <Radio className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}>
                  Share Live Location
                </span>
                <span className={`block text-[11px] ${activeTheme.sidebarMutedTextClass} truncate`}>
                  WhatsApp-style live map · 15m, 1h or until stopped
                </span>
              </span>
            </button>
          </div>
        )}

        <div
          data-emoji-picker-ui="true"
          className={`w-full max-w-full overflow-hidden px-2.5 sm:px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${activeTheme.composerBarClass} border-t shrink-0`}
        >
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePickPhoto}
            className="hidden"
          />
          <input
            ref={photoInputRef}
            type="file"
            accept={canUploadVideo ? 'image/*,video/*' : 'image/*'}
            multiple
            onChange={handlePickPhoto}
            className="hidden"
          />
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf"
            onChange={handlePickPdf}
            className="hidden"
          />

          {emergencyKillSwitchActive ? (
            <div
              role="status"
              className="w-full rounded-2xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-center gap-2.5 text-center"
            >
              <ShieldOff className="w-4 h-4 text-red-700 shrink-0" />
              <div className="min-w-0 text-left sm:text-center">
                <p className="text-xs sm:text-sm font-bold text-red-900 flex items-center gap-1.5 sm:justify-center">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Emergency Kill Switch Active</span>
                </p>
                <p className="text-[11px] text-red-700">
                  All messaging, voice notes, photo/PDF sharing &amp; calls are paused by Super Admin.
                </p>
              </div>
            </div>
          ) : isCurrentUserRestricted ? (
            /* Cooldown Live Countdown / Permanent Ban Lock Card + Appeal Box */
            <div
              role="status"
              aria-live="polite"
              className="w-full rounded-2xl border border-red-200 bg-white shadow-xs p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isCurrentUserPermanentlyBanned
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {isCurrentUserPermanentlyBanned ? (
                      <Ban className="w-4 h-4" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-[#0F2419] truncate">
                      {isCurrentUserPermanentlyBanned
                        ? 'Permanent Ban Active (5/5 Strikes)'
                        : liveCooldownInfo
                          ? 'Chat Cooldown Active'
                          : 'Account Temporarily Restricted'}
                    </p>
                    <p className="text-[11px] text-[#4A6355] truncate">
                      {currentUser.block_reason ||
                        (isCurrentUserPermanentlyBanned
                          ? 'Only Super Admin can review and unblock your account.'
                          : 'Aap abhi message ya media nahi bhej sakte.')}
                    </p>
                  </div>
                </div>
                {liveCooldownInfo ? (
                  <div className="px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-right shrink-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-red-700 leading-none">
                      Unlocks in
                    </p>
                    <p className="font-mono tabular-nums text-sm sm:text-base font-bold text-red-900 leading-tight mt-0.5">
                      {liveCooldownInfo.label}
                    </p>
                  </div>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 font-mono tabular-nums text-[11px] font-bold text-red-800 shrink-0">
                    Strikes: {currentUser.moderation_flags_count || 0}/5
                  </span>
                )}
              </div>

              {liveCooldownInfo && (
                <p className="text-[11px] text-[#4A6355]">
                  Timer <span className="font-mono font-semibold">00:00:00</span>{' '}
                  hote hi chat box apne aap unlock ho jayega · Strikes:{' '}
                  <span className="font-mono font-semibold text-[#0F2419]">
                    {currentUser.moderation_flags_count || 0}/5
                  </span>
                </p>
              )}

              {adminAppealReply && adminAppealReply.text && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs space-y-0.5 ${
                    adminAppealReply.status === 'rejected'
                      ? 'border-red-200 bg-red-50/70 text-red-900'
                      : 'border-[#15803D]/30 bg-[#F2F6F3] text-[#14532D]'
                  }`}
                >
                  <p className="font-semibold inline-flex items-center gap-1.5 text-[11px]">
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    {adminAppealReply.status === 'rejected'
                      ? 'Super Admin Decision (Appeal Declined)'
                      : 'Super Admin Reply'}
                  </p>
                  <p className="leading-snug break-words">
                    {adminAppealReply.text}
                  </p>
                  {currentUser.admin_warning_at && (
                    <p className="text-[10px] opacity-75 font-mono">
                      {new Date(currentUser.admin_warning_at).toLocaleString()}
                    </p>
                  )}
                </div>
              )}

              {lastSentAppeal && (
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-1.5 text-[11px] text-[#4A6355] flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#14532D] inline-flex items-center gap-1">
                      <Check className="w-3 h-3 text-[#15803D]" />
                      Last Appeal Sent:
                    </span>{' '}
                    <span className="break-words">&ldquo;{lastSentAppeal.text}&rdquo;</span>
                  </div>
                  <span className="text-[10px] font-mono shrink-0">
                    {new Date(lastSentAppeal.sentAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              )}

              <form
                onSubmit={handleSendInChatAppeal}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={500}
                  value={appealDraft}
                  disabled={sendingAppeal}
                  onChange={(e) => setAppealDraft(e.target.value)}
                  placeholder="Apni safai ya maafi Super Admin ko likhein..."
                  aria-label="Write your appeal or apology to Super Admin"
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs text-[#0F2419] focus:outline-none focus:border-[#15803D] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={sendingAppeal || !appealDraft.trim()}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-55"
                >
                  {sendingAppeal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Send className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {sendingAppeal ? 'Sending...' : 'Send Appeal'}
                </button>
              </form>

              {appealStatusMsg && (
                <p className="text-[11px] font-medium text-[#15803D]">
                  {appealStatusMsg}
                </p>
              )}
              {appealErrorMsg && (
                <p className="text-[11px] font-medium text-red-700">
                  {appealErrorMsg}
                </p>
              )}
            </div>
          ) : isRecordingVoice ? (
            /* Active Voice Note Recording Bar */
            <div className="flex items-center gap-2 w-full max-w-full min-w-0">
              <button
                type="button"
                onClick={() => handleFinishVoiceRecording('cancel')}
                aria-label="Discard voice note"
                title="Discard voice note"
                className="w-11 h-11 rounded-full bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 flex items-center justify-center shrink-0 active:scale-95 transition-all"
              >
                <Trash2 className="w-5 h-5" />
              </button>

              <div
                className={`min-w-0 flex-1 min-h-[44px] px-4 rounded-full border ${activeTheme.composerInputPillClass} flex items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />
                  <span
                    className={`font-mono tabular-nums text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    {formatDurationSeconds(recordingSeconds)}
                  </span>
                  <span
                    className={`text-xs ${activeTheme.sidebarMutedTextClass} truncate`}
                  >
                    Recording voice note...
                  </span>
                </div>
                <span
                  className={`hidden sm:inline text-[10px] font-mono ${activeTheme.headerAccentTextClass} shrink-0`}
                >
                  36 kbps · 30d auto-clean
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleFinishVoiceRecording('send')}
                aria-label="Send voice note"
                title="Send voice note"
                className={`w-11 h-11 rounded-full ${activeTheme.composerSendBtnClass} flex items-center justify-center shrink-0 shadow-xs active:scale-95 transition-all`}
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          ) : (
            /* Standard Rounded Input + Left Emoji & Paperclip Popover + Smart Mic/Send Toggle */
            <form
              onSubmit={handleSubmit}
              className="flex items-end gap-2 w-full max-w-full min-w-0"
            >
              <div
                className={`min-w-0 flex-1 min-h-[46px] rounded-[24px] border ${activeTheme.composerInputPillClass} px-1.5 py-0.5 flex items-end gap-0.5 shadow-2xs transition-colors`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu(false);
                    setShowInputEmojiPicker((prev) => !prev);
                  }}
                  disabled={sending || uploadingVoice}
                  aria-label={
                    showInputEmojiPicker
                      ? 'Close emojis, cards and GIFs'
                      : 'Open emojis, cards and GIFs'
                  }
                  aria-expanded={showInputEmojiPicker}
                  title="Emojis, Islamic Cards & GIFs"
                  className={`min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors ${
                    showInputEmojiPicker
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : activeTheme.composerIconBtnClass
                  }`}
                >
                  <Smile className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  data-attach-menu-ui="true"
                  onClick={() => {
                    setShowInputEmojiPicker(false);
                    setShowAttachMenu((prev) => !prev);
                  }}
                  disabled={
                    sending || compressingPhoto || uploadingPdf || uploadingVoice
                  }
                  aria-label="Attach photo or PDF"
                  aria-expanded={showAttachMenu}
                  title="Attach Photo or PDF"
                  className={`min-h-[42px] min-w-[38px] rounded-full flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors ${
                    showAttachMenu
                      ? 'bg-[#DCFCE7] text-[#15803D]'
                      : activeTheme.composerIconBtnClass
                  }`}
                >
                  <Paperclip className="w-5 h-5" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft(val);
                    if (!val.trim()) {
                      stopTypingEmission();
                      return;
                    }
                    const now = Date.now();
                    if (
                      !isLocallyTypingRef.current ||
                      now - lastTypingSentAtRef.current > 1500
                    ) {
                      isLocallyTypingRef.current = true;
                      lastTypingSentAtRef.current = now;
                      onTypingActivity?.(true);
                    }
                    if (typingClearTimerRef.current) {
                      window.clearTimeout(typingClearTimerRef.current);
                    }
                    typingClearTimerRef.current = window.setTimeout(() => {
                      isLocallyTypingRef.current = false;
                      lastTypingSentAtRef.current = 0;
                      onTypingActivity?.(false);
                    }, 2500);
                  }}
                  onKeyDown={handleTextareaKeyDown}
                  onFocus={() => {
                    window.setTimeout(() => {
                      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }, 220);
                  }}
                  placeholder={
                    pendingPhoto || pendingPdf
                      ? 'Add a caption...'
                      : replyingTo
                        ? `Reply to ${replyingTo.sender_id === currentUser.id ? 'yourself' : peer.full_name}`
                        : `Message ${peer.full_name}`
                  }
                  className={`flex-1 min-w-0 w-full min-h-[42px] max-h-24 py-2.5 pr-2.5 bg-transparent text-sm ${activeTheme.composerTextareaClass} focus:outline-none resize-none leading-snug`}
                />
              </div>

              {showSendButton ? (
                <button
                  type="submit"
                  disabled={
                    sending || compressingPhoto || uploadingPdf || uploadingVoice
                  }
                  aria-label={sending ? 'Sending message' : 'Send message'}
                  title={sending ? 'Sending...' : 'Send'}
                  className={`w-11 h-11 rounded-full ${activeTheme.composerSendBtnClass} flex items-center justify-center shrink-0 shadow-xs disabled:opacity-75 active:scale-95 transition-all`}
                >
                  {sending ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartVoiceRecording}
                  disabled={
                    compressingPhoto || uploadingPdf || uploadingVoice || sending
                  }
                  aria-label="Record voice note"
                  title="Tap to record voice note"
                  className={`w-11 h-11 rounded-full ${activeTheme.composerSendBtnClass} flex items-center justify-center shrink-0 shadow-xs disabled:opacity-50 active:scale-95 transition-all`}
                >
                  <Mic className="w-5 h-5" />
                </button>
              )}
            </form>
          )}
        </div>
      </div>

      {/* Full-Screen Photo & Video Lightbox Player */}
      {lightboxMessage &&
        (cachedMediaByMsgId[lightboxMessage.id]?.objectUrl ||
          lightboxMessage.media_url) &&
        !(
          (cachedMediaByMsgId[lightboxMessage.id]?.kind === 'video' ||
            isVideoMedia(lightboxMessage)) &&
          isExpired24hVideoMessage(lightboxMessage, linkNowMs)
        ) && (() => {
          const lbCached = cachedMediaByMsgId[lightboxMessage.id];
          const lbSrc = stripVideoPreviewFragment(
            lbCached?.objectUrl || lightboxMessage.media_url || ''
          );
          const isLbVideo = lbCached
            ? lbCached.kind === 'video'
            : isVideoMedia(lightboxMessage);
          const lbPoster = videoPosterByMsgId[lightboxMessage.id] || undefined;
          const lbCaption = lightboxMessage.content
            ? parseQuotedContent(lightboxMessage.content).body ||
              lightboxMessage.content
            : '';
          const safeDuration =
            Number.isFinite(lightboxVideoDuration) && lightboxVideoDuration > 0
              ? lightboxVideoDuration
              : 0;
          const safeCurrent = Math.max(
            0,
            Math.min(
              safeDuration || lightboxVideoCurrentTime || 0,
              lightboxVideoCurrentTime || 0
            )
          );
          const toggleLightboxVideoPlayback = () => {
            const v = lightboxVideoRef.current;
            if (!v) return;
            if (v.paused || v.ended) {
              if (v.ended) v.currentTime = 0;
              void v.play().catch(() => undefined);
            } else {
              v.pause();
            }
          };

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={
                isLbVideo
                  ? 'Full screen video player'
                  : 'Full screen photo viewer'
              }
              onClick={() => {
                if (!isLbVideo) setLightboxMessage(null);
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="fixed inset-0 z-50 bg-black flex flex-col select-none no-native-callout"
            >
              {/* Lightbox Header */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`px-3 sm:px-4 pb-3 pt-safe-header flex items-center justify-between gap-3 text-white bg-gradient-to-b from-black/80 via-black/45 to-transparent shrink-0 z-10 transition-opacity duration-200 ${
                  isLbVideo && !lightboxVideoHudVisible && lightboxVideoPlaying
                    ? 'opacity-0 pointer-events-none'
                    : 'opacity-100'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setLightboxMessage(null)}
                    aria-label="Back to chat"
                    className="min-h-[42px] min-w-[42px] rounded-full hover:bg-white/15 text-white flex items-center justify-center shrink-0 active:scale-95 transition-all"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {lightboxMessage.sender_id === currentUser.id
                        ? 'You'
                        : peer.full_name}
                    </p>
                    <p className="text-[11px] font-mono text-white/75 tabular-nums">
                      {formatMessageTime(lightboxMessage.created_at)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isMessageEligibleForForward(lightboxMessage) && (
                    <button
                      type="button"
                      onClick={() => openForwardModal([lightboxMessage])}
                      aria-label={isLbVideo ? 'Forward video' : 'Forward photo'}
                      title="Forward"
                      className="min-h-[42px] min-w-[42px] rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center active:scale-95 transition-all"
                    >
                      <Forward className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={downloadingMedia}
                    onClick={() =>
                      void handleDownloadMediaCleanly(lightboxMessage)
                    }
                    aria-label={isLbVideo ? 'Save video' : 'Save photo'}
                    title="Save to Phone Downloads"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center disabled:opacity-50 active:scale-95 transition-all"
                  >
                    {downloadingMedia ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Download className="w-5 h-5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxMessage(null)}
                    aria-label={
                      isLbVideo ? 'Close video player' : 'Close photo viewer'
                    }
                    className="min-h-[42px] min-w-[42px] rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center active:scale-95 transition-all"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Center Stage: Video Player OR Photo */}
              {isLbVideo ? (
                <div
                  className="relative flex-1 min-h-0 flex items-center justify-center px-1 sm:px-6 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!lightboxVideoHudVisible) {
                      setLightboxVideoHudVisible(true);
                    } else {
                      toggleLightboxVideoPlayback();
                    }
                  }}
                >
                  <video
                    ref={lightboxVideoRef}
                    key={lbSrc}
                    src={lbSrc}
                    poster={lbPoster}
                    autoPlay
                    playsInline
                    preload="auto"
                    controlsList="nodownload"
                    onPlay={() => setLightboxVideoPlaying(true)}
                    onPause={() => {
                      setLightboxVideoPlaying(false);
                      setLightboxVideoHudVisible(true);
                    }}
                    onEnded={() => {
                      setLightboxVideoPlaying(false);
                      setLightboxVideoHudVisible(true);
                    }}
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) {
                        setLightboxVideoDuration(dur);
                        setCachedVideoDuration(lightboxMessage.id, dur);
                        setVideoDurationByMsgId((prev) =>
                          prev[lightboxMessage.id] === dur
                            ? prev
                            : { ...prev, [lightboxMessage.id]: dur }
                        );
                      }
                    }}
                    onTimeUpdate={(e) => {
                      setLightboxVideoCurrentTime(e.currentTarget.currentTime);
                    }}
                    onError={(e) => {
                      const v = e.currentTarget;
                      if (
                        lbCached?.objectUrl &&
                        lightboxMessage.media_url &&
                        v.dataset.fallbackApplied !== '1'
                      ) {
                        v.dataset.fallbackApplied = '1';
                        v.src = stripVideoPreviewFragment(
                          lightboxMessage.media_url
                        );
                      }
                    }}
                    className="max-h-full max-w-full object-contain rounded-lg"
                  />

                  {/* Big translucent Play button when paused */}
                  {!lightboxVideoPlaying && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLightboxVideoPlayback();
                      }}
                      aria-label="Play video"
                      className="absolute w-16 h-16 rounded-full bg-white/85 hover:bg-white text-[#0B141A] shadow-2xl backdrop-blur-xs flex items-center justify-center active:scale-90 transition-transform"
                    >
                      <Play className="w-7 h-7 fill-current ml-0.5" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6">
                  <img
                    src={lbSrc}
                    alt="Full screen family photo"
                    draggable={false}
                    onClick={(e) => e.stopPropagation()}
                    className="max-h-full max-w-full object-contain rounded-xl select-none pointer-events-none"
                  />
                </div>
              )}

              {/* Bottom Controls Bar (Video seek bar + play/pause) & Optional Caption */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`shrink-0 z-10 bg-gradient-to-t from-black/85 via-black/60 to-transparent transition-opacity duration-200 ${
                  isLbVideo && !lightboxVideoHudVisible && lightboxVideoPlaying
                    ? 'opacity-0 pointer-events-none'
                    : 'opacity-100'
                }`}
              >
                {lbCaption && (
                  <div className="px-5 pt-2 pb-1.5 text-white text-sm text-center max-h-24 overflow-y-auto">
                    {lbCaption}
                  </div>
                )}

                {isLbVideo && (
                  <div className="px-4 pt-2 pb-5 flex items-center gap-3 text-white">
                    <button
                      type="button"
                      onClick={toggleLightboxVideoPlayback}
                      aria-label={
                        lightboxVideoPlaying ? 'Pause video' : 'Play video'
                      }
                      className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                    >
                      {lightboxVideoPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>

                    <span className="text-[11px] font-mono tabular-nums text-white/90 w-9 text-right shrink-0">
                      {formatCompactVideoDuration(
                        safeCurrent > 0 ? Math.floor(safeCurrent) || 1 : 0
                      ) || '0:00'}
                    </span>

                    <input
                      type="range"
                      min={0}
                      max={safeDuration > 0 ? safeDuration : 1}
                      step={0.05}
                      value={safeDuration > 0 ? safeCurrent : 0}
                      aria-label="Seek video"
                      onChange={(e) => {
                        const nextTime = Number(e.target.value);
                        setLightboxVideoCurrentTime(nextTime);
                        if (lightboxVideoRef.current) {
                          lightboxVideoRef.current.currentTime = nextTime;
                        }
                      }}
                      className="flex-1 h-1.5 rounded-full appearance-none bg-white/30 accent-[#22C55E] cursor-pointer"
                    />

                    <span className="text-[11px] font-mono tabular-nums text-white/80 w-9 shrink-0">
                      {formatCompactVideoDuration(safeDuration) || '0:00'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {/* WhatsApp-Style "Delete message?" Confirmation Dialog */}
      {deleteDialogMessages.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-message-dialog-title"
          onClick={() => {
            if (!deletingAction) setDeleteDialogMessages([]);
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[340px] rounded-2xl bg-white border border-[#E2EBE4] shadow-2xl p-5 space-y-4"
          >
            <h3
              id="delete-message-dialog-title"
              className="text-base font-semibold text-[#0F2419]"
            >
              {deleteDialogMessages.length === 1
                ? 'Delete message?'
                : `Delete ${deleteDialogMessages.length} messages?`}
            </h3>

            {deleteDialogMediaInfo.hasMedia && (
              <label
                htmlFor="delete-downloaded-media-checkbox"
                className="flex items-start gap-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5 cursor-pointer select-none hover:bg-[#F2F6F3] transition-colors"
              >
                <input
                  id="delete-downloaded-media-checkbox"
                  type="checkbox"
                  checked={deleteDownloadedMediaFromDevice}
                  disabled={deletingAction !== null}
                  onChange={(e) =>
                    setDeleteDownloadedMediaFromDevice(e.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#B7C9BC] text-[#15803D] accent-[#15803D] focus:ring-[#15803D] shrink-0"
                />
                <span className="min-w-0 space-y-0.5">
                  <span className="block text-xs font-semibold text-[#0F2419] leading-snug">
                    Also delete downloaded media from phone storage
                  </span>
                  <span className="block text-[11px] text-[#4A6355] leading-snug">
                    {deleteDownloadedMediaFromDevice
                      ? deleteDialogMediaInfo.downloadedCount > 0
                        ? `Removes ${deleteDialogMediaInfo.downloadedCount} saved/cached media file${
                            deleteDialogMediaInfo.downloadedCount === 1
                              ? ''
                              : 's'
                          } from this device.`
                        : 'Removes any cached or downloaded copy from this device.'
                      : 'Keeps downloaded media copies safely on this device.'}
                  </span>
                </span>
              </label>
            )}

            <div className="flex flex-col items-end gap-1">
              {deleteDialogMessages.every(
                (m) =>
                  m.sender_id === currentUser.id &&
                  !isDeletedMessage(m) &&
                  !isModerationRemovedContent(m.content)
              ) && (
                <button
                  type="button"
                  disabled={deletingAction !== null}
                  onClick={() => void handleConfirmDeleteChoice('everyone')}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50 active:scale-[0.98] transition-all disabled:opacity-60 flex items-center gap-2"
                >
                  {deletingAction === 'everyone' && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                  Delete for everyone
                </button>
              )}

              <button
                type="button"
                disabled={deletingAction !== null}
                onClick={() => void handleConfirmDeleteChoice('me')}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-[#15803D] hover:bg-[#F2F6F3] active:scale-[0.98] transition-all disabled:opacity-60 flex items-center gap-2"
              >
                {deletingAction === 'me' && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                Delete for me
              </button>

              <button
                type="button"
                disabled={deletingAction !== null}
                onClick={() => setDeleteDialogMessages([])}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-[#4A6355] hover:bg-[#F2F6F3] active:scale-[0.98] transition-all disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Style "Clear this chat?" Confirmation Dialog */}
      {showClearChatDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-chat-dialog-title"
          onClick={() => {
            if (!clearingChat) setShowClearChatDialog(false);
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[340px] rounded-2xl bg-white border border-[#E2EBE4] shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3
                id="clear-chat-dialog-title"
                className="text-base font-semibold text-[#0F2419]"
              >
                Clear this chat?
              </h3>
              <p className="text-xs text-[#4A6355] leading-relaxed">
                Messages and call history in this chat will be cleared for you.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={clearingChat}
                onClick={() => setShowClearChatDialog(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-[#4A6355] hover:bg-[#F2F6F3] active:scale-[0.98] transition-all disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingChat}
                onClick={async () => {
                  if (!onClearChat || clearingChat) return;
                  setClearingChat(true);
                  try {
                    await onClearChat(peer.id);
                    setReplyingTo(null);
                    clearSelection();
                    setShowClearChatDialog(false);
                  } finally {
                    setClearingChat(false);
                  }
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50 active:scale-[0.98] transition-all disabled:opacity-60 flex items-center gap-2"
              >
                {clearingChat && <Loader2 className="w-4 h-4 animate-spin" />}
                Clear Chat
              </button>
            </div>
          </div>
        </div>
      )}
      {/* WhatsApp-Style Live Location Duration Picker Sheet */}
      {liveLocationPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="live-location-duration-title"
          onClick={() => {
            if (!startingLiveLocation) setLiveLocationPickerOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl overflow-hidden"
          >
            <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3" />
            <div className="px-5 pt-4 pb-3 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-[#15803D]/25 text-[#15803D] flex items-center justify-center shrink-0">
                  <Radio className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="live-location-duration-title"
                    className="text-sm font-semibold text-[#0F2419] truncate"
                  >
                    Share Live Location
                  </h3>
                  <p className="text-[11px] text-[#4A6355] truncate">
                    Live moving road pin with {peer.full_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLiveLocationPickerOpen(false)}
                aria-label="Close duration picker"
                className="min-h-[36px] min-w-[36px] rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/60 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeLiveLocationMessageId && (
              <div className="mx-4 mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                Starting a new live share will automatically stop your previous active live map.
              </div>
            )}

            <div className="p-3.5 space-y-2">
              <button
                type="button"
                onClick={() => void handleStartLiveLocationShare('15m')}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-[#E2EBE4] hover:bg-[#F2F6F3] active:scale-[0.99] text-left flex items-center justify-between gap-3 transition-all"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0F2419]">15 Minutes</p>
                  <p className="text-[11px] text-[#4A6355]">Quick trip or nearby errand</p>
                </div>
                <Clock className="w-4 h-4 text-[#15803D] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => void handleStartLiveLocationShare('1h')}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-[#E2EBE4] hover:bg-[#F2F6F3] active:scale-[0.99] text-left flex items-center justify-between gap-3 transition-all"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0F2419]">1 Hour</p>
                  <p className="text-[11px] text-[#4A6355]">Standard family journey</p>
                </div>
                <Clock className="w-4 h-4 text-[#15803D] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => void handleStartLiveLocationShare('until_stopped')}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-[#15803D]/30 bg-emerald-50/50 hover:bg-emerald-50 active:scale-[0.99] text-left flex items-center justify-between gap-3 transition-all"
              >
                <div>
                  <p className="text-sm font-semibold text-[#14532D]">Until Stopped</p>
                  <p className="text-[11px] text-[#4A6355]">Live until you tap Stop (8h safety cap)</p>
                </div>
                <Navigation className="w-4 h-4 text-[#15803D] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setLiveLocationPickerOpen(false)}
                className="w-full min-h-[42px] px-4 py-2 rounded-2xl hover:bg-[#FAFBF9] text-center text-xs font-semibold text-[#4A6355] transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Link Preview & Browser Shield Modal (After 2-Minute Quarantine Passes) */}
      {activeLinkUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="link-action-sheet-title"
          onClick={() => setActiveLinkUrl(null)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl overflow-hidden"
          >
            {/* Mobile bottom-sheet drag indicator */}
            <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3" />

            {/* URL Preview Header for Safe Domain Verification */}
            <div className="px-5 pt-4 pb-3.5 border-b border-[#E2EBE4] bg-[#FAFBF9] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] border border-[#15803D]/25 text-[#15803D] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="link-action-sheet-title"
                      className="text-sm font-semibold text-[#0F2419] truncate"
                    >
                      Link Safety Preview &amp; Browser Shield
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span className="text-xs font-mono font-semibold text-[#14532D] truncate">
                        {getSafeHostname(activeLinkUrl)}
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#15803D] text-[10px] font-bold">
                        <Lock className="w-2.5 h-2.5" />
                        HTTPS Verified
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveLinkUrl(null)}
                  aria-label="Close link preview"
                  className="min-h-[36px] min-w-[36px] rounded-xl text-[#4A6355] hover:bg-[#E2EBE4]/60 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl border border-[#E2EBE4] bg-white px-3 py-2 max-h-24 overflow-y-auto">
                <p className="text-xs font-mono text-[#0F2419] break-all leading-relaxed select-text">
                  {activeLinkUrl}
                </p>
              </div>

              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p className="font-medium leading-relaxed">
                  <strong>Savdhaan:</strong> Kisi bhi external link par apna
                  OTP, Bank PIN, ya Password kabhi na daalein.
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="p-3 space-y-1.5">
              <button
                type="button"
                onClick={() => void handleCopyLinkUrl(activeLinkUrl)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl hover:bg-[#F2F6F3] active:scale-[0.99] text-left text-sm font-semibold text-[#0F2419] flex items-center gap-3 transition-all"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] text-[#15803D] flex items-center justify-center shrink-0">
                  <Copy className="w-4 h-4" />
                </div>
                <span>Copy verified link</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenExternalLink(activeLinkUrl)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#15803D] hover:bg-[#14532D] active:scale-[0.99] text-left text-sm font-semibold text-white flex items-center gap-3 transition-all"
              >
                <div className="w-9 h-9 rounded-xl bg-white/15 text-white flex items-center justify-center shrink-0">
                  <ExternalLink className="w-4 h-4" />
                </div>
                <span>Open safely in Browser Shield</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveLinkUrl(null)}
                className="w-full min-h-[44px] px-4 py-2 rounded-2xl hover:bg-[#FAFBF9] text-center text-xs font-semibold text-[#4A6355] transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Style "Forward to..." Multi-Select Modal / Sheet */}
      {forwardMessages.length > 0 && (() => {
        const primaryForwardMsg = forwardMessages[0];
        const primaryCached = cachedMediaByMsgId[primaryForwardMsg.id];
        const primaryIsVideo = primaryCached
          ? primaryCached.kind === 'video'
          : isVideoMedia(primaryForwardMsg);
        const primaryIsAudio = primaryCached
          ? primaryCached.kind === 'voice'
          : isVoiceNoteMedia(primaryForwardMsg);
        const primaryIsPdf = primaryCached
          ? primaryCached.kind === 'pdf'
          : isPdfDocumentMedia(primaryForwardMsg);
        const primaryIsPhoto = Boolean(
          (primaryCached?.objectUrl || primaryForwardMsg.media_url) &&
            !primaryIsVideo &&
            !primaryIsAudio &&
            !primaryIsPdf
        );
        const primaryPreviewSrc =
          primaryCached?.objectUrl || primaryForwardMsg.media_url || '';
        const primaryPoster =
          videoPosterByMsgId[primaryForwardMsg.id] || undefined;

        const selectedMemberNames = forwardSelectedRecipientIds
          .map(
            (id) =>
              forwardRecipients.find((r) => r.id === id)?.full_name || ''
          )
          .filter(Boolean);
        const selectedNamesSummary =
          selectedMemberNames.length <= 2
            ? selectedMemberNames.join(', ')
            : `${selectedMemberNames.slice(0, 2).join(', ')} +${
                selectedMemberNames.length - 2
              } more`;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="forward-to-modal-title"
            data-whatsapp-selection-ui="true"
            onClick={() => {
              if (!forwardingBusy) setForwardMessages([]);
            }}
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-[440px] max-h-[88dvh] sm:max-h-[82dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Drag indicator bar on mobile */}
              <div className="flex justify-center pt-2 pb-0.5 sm:hidden shrink-0">
                <span className="w-10 h-1 rounded-full bg-[#CBD9CE]" />
              </div>

              {/* Header */}
              <div className="px-3.5 py-3 border-b border-[#E2EBE4] flex items-center justify-between gap-2 shrink-0 bg-[#FAFBF9]">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    disabled={forwardingBusy}
                    onClick={() => setForwardMessages([])}
                    aria-label="Close forward sheet"
                    className="min-h-[40px] min-w-[40px] rounded-full hover:bg-[#E8F1EB] text-[#0F2419] flex items-center justify-center active:scale-95 transition-all disabled:opacity-50"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <h3
                      id="forward-to-modal-title"
                      className="text-base font-bold text-[#0F2419] leading-tight truncate"
                    >
                      Forward to...
                    </h3>
                    <p className="text-[11px] text-[#4A6355] truncate">
                      {forwardSelectedRecipientIds.length > 0
                        ? `${forwardSelectedRecipientIds.length} member${
                            forwardSelectedRecipientIds.length === 1 ? '' : 's'
                          } selected`
                        : forwardMessages.length > 1
                          ? `${forwardMessages.length} messages selected`
                          : 'Select one or more family members'}
                    </p>
                  </div>
                </div>

                {forwardSelectedRecipientIds.length > 0 ? (
                  <button
                    type="button"
                    disabled={forwardingBusy}
                    onClick={() => setForwardSelectedRecipientIds([])}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#15803D] hover:bg-[#DCFCE7]/70 transition-colors disabled:opacity-50 shrink-0"
                  >
                    Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={forwardingBusy}
                    onClick={() => setForwardMessages([])}
                    aria-label="Dismiss"
                    className="min-h-[38px] min-w-[38px] rounded-full hover:bg-[#E8F1EB] text-[#4A6355] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Search Bar */}
              <div className="px-3.5 py-2.5 border-b border-[#E2EBE4] bg-white shrink-0">
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-[#5F7A6B] absolute left-3.5 pointer-events-none" />
                  <input
                    type="text"
                    value={forwardSearchQuery}
                    onChange={(e) => setForwardSearchQuery(e.target.value)}
                    disabled={forwardingBusy}
                    placeholder="Search family members..."
                    aria-label="Search family members"
                    className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-full bg-[#F2F6F3] border border-[#DCE7DF] text-sm text-[#0F2419] placeholder:text-[#6B8576] focus:outline-none focus:ring-2 focus:ring-[#15803D]/40 focus:border-[#15803D] transition-all"
                  />
                  {forwardSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setForwardSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 w-6 h-6 rounded-full bg-[#DCE7DF] hover:bg-[#CBD9CE] text-[#0F2419] flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Approved Family Members List */}
              <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-0.5 bg-white">
                {forwardLoadingRecipients ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-[#4A6355]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#15803D]" />
                    <span className="text-xs font-medium">
                      Loading approved family members...
                    </span>
                  </div>
                ) : filteredForwardRecipients.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-1.5">
                    <p className="text-sm font-semibold text-[#0F2419]">
                      {forwardSearchQuery.trim()
                        ? 'No matching family members'
                        : 'No accepted family chats yet'}
                    </p>
                    <p className="text-xs text-[#5F7A6B] leading-relaxed">
                      {forwardLoadError ||
                        (forwardSearchQuery.trim()
                          ? 'Try a different name or relation.'
                          : 'Accept a chat request with a verified family member to forward media.')}
                    </p>
                  </div>
                ) : (
                  <>
                    {forwardLoadError && (
                      <div className="mx-1.5 mb-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                        {forwardLoadError}
                      </div>
                    )}
                    {filteredForwardRecipients.map((member) => {
                      const isTicked = forwardSelectedRecipientIds.includes(
                        member.id
                      );
                      const relationLabel =
                        formatMemberRelationAndTitle(member);
                      const isCurrentPeer = member.id === peer.id;

                      return (
                        <button
                          key={member.id}
                          type="button"
                          disabled={forwardingBusy}
                          onClick={() => toggleForwardRecipient(member.id)}
                          aria-pressed={isTicked}
                          className={`w-full min-h-[60px] px-2.5 py-2 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99] disabled:opacity-60 ${
                            isTicked
                              ? 'bg-[#DCFCE7]/55 hover:bg-[#DCFCE7]/75'
                              : 'hover:bg-[#F2F6F3]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={member.avatar_url}
                              name={member.full_name}
                              size="md"
                              className="shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-[#0F2419] truncate">
                                  {member.full_name}
                                </span>
                                {isCurrentPeer && (
                                  <span className="text-[10px] font-medium text-[#15803D] bg-[#DCFCE7] px-1.5 py-0.5 rounded-md shrink-0">
                                    Current
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#5F7A6B] truncate">
                                {relationLabel || 'Approved family member'}
                              </p>
                            </div>
                          </div>

                          <span
                            aria-hidden="true"
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                              isTicked
                                ? 'bg-[#15803D] border-[#15803D] text-white scale-105 shadow-xs'
                                : 'border-[#B7C9BC] bg-white'
                            }`}
                          >
                            {isTicked && (
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            )}
                          </span>
                        </button>
                      );
                    })}

                    {forwardUnacceptedCount > 0 &&
                      !forwardSearchQuery.trim() && (
                        <p className="px-3 pt-2 pb-1 text-[11px] text-[#6B8576] text-center">
                          {forwardUnacceptedCount} other verified member
                          {forwardUnacceptedCount === 1 ? '' : 's'} hidden until
                          chat request is accepted.
                        </p>
                      )}
                  </>
                )}
              </div>

              {/* Sticky Bottom Bar: Media Thumbnail Preview + Optional Caption + Green Send (➤) */}
              <div className="border-t border-[#E2EBE4] bg-[#FAFBF9] px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2 shrink-0">
                {selectedMemberNames.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <p className="text-[11px] font-semibold text-[#15803D] truncate">
                      To: {selectedNamesSummary}
                    </p>
                    <span className="text-[10px] font-mono text-[#5F7A6B] shrink-0">
                      Zero duplicate storage
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {/* Compact Thumbnail Preview */}
                  <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-[#0F2419] border border-[#D4E2D8] shrink-0 flex items-center justify-center">
                    {primaryIsPhoto && primaryPreviewSrc ? (
                      <img
                        src={primaryPreviewSrc}
                        alt="Photo preview"
                        className="w-full h-full object-cover"
                      />
                    ) : primaryIsVideo ? (
                      <>
                        {primaryPoster ? (
                          <img
                            src={primaryPoster}
                            alt="Video preview"
                            className="w-full h-full object-cover"
                          />
                        ) : primaryPreviewSrc ? (
                          <video
                            src={buildVideoPreviewSrc(primaryPreviewSrc)}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover pointer-events-none"
                          />
                        ) : null}
                        <span className="absolute inset-0 bg-black/25 flex items-center justify-center text-white">
                          <Video className="w-4 h-4 drop-shadow" />
                        </span>
                      </>
                    ) : primaryIsPdf ? (
                      <FileText className="w-5 h-5 text-emerald-300" />
                    ) : primaryIsAudio ? (
                      <Mic className="w-5 h-5 text-emerald-300" />
                    ) : (
                      <MessageSquare className="w-5 h-5 text-emerald-300" />
                    )}

                    {forwardMessages.length > 1 && (
                      <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9px] font-mono font-bold text-white leading-tight">
                        ×{forwardMessages.length}
                      </span>
                    )}
                  </div>

                  {/* Optional Caption Input */}
                  <input
                    type="text"
                    value={forwardCaption}
                    maxLength={500}
                    disabled={forwardingBusy}
                    onChange={(e) => setForwardCaption(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        forwardSelectedRecipientIds.length > 0 &&
                        !forwardingBusy
                      ) {
                        e.preventDefault();
                        void handleConfirmForward();
                      }
                    }}
                    placeholder="Add a message..."
                    aria-label="Add an optional message"
                    className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-[#D4E2D8] text-sm text-[#0F2419] placeholder:text-[#6B8576] focus:outline-none focus:ring-2 focus:ring-[#15803D]/40 focus:border-[#15803D] transition-all"
                  />

                  {/* Green Send (➤) Button */}
                  <button
                    type="button"
                    disabled={
                      forwardingBusy ||
                      forwardSelectedRecipientIds.length === 0
                    }
                    onClick={() => void handleConfirmForward()}
                    aria-label={
                      forwardSelectedRecipientIds.length > 0
                        ? `Forward to ${forwardSelectedRecipientIds.length} chat(s)`
                        : 'Select at least one member to forward'
                    }
                    title="Send forward"
                    className="w-11 h-11 rounded-full bg-[#15803D] hover:bg-[#166534] text-white shadow-md flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-45 disabled:pointer-events-none"
                  >
                    {forwardingBusy ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5 ml-0.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* WhatsApp+ Masjid Emerald Pre-Send Media Preview & Photo Editor */}
      <DeenMediaEditorModal
        isOpen={editorMediaFiles.length > 0}
        initialFiles={editorMediaFiles}
        initialCaption={draft}
        allowVideo={canUploadVideo}
        senderName={currentUser.full_name || currentUser.email || 'Family Member'}
        onBlockedVideo={() =>
          notifyUser('Video upload is disabled by Super Admin to save storage')
        }
        onClose={() => setEditorMediaFiles([])}
        onSend={handleSendFromMediaEditor}
      />
    </div>
  );
};

