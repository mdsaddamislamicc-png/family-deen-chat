import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Share2,
  Video,
  X,
} from 'lucide-react';
import {
  dismissUnifiedDownloadBanner,
  openUnifiedSavedItem,
  subscribeUnifiedDownloadBanner,
  UnifiedDownloadBannerItem,
  UnifiedFileCategory,
} from '../lib/unifiedDownload';

function renderCategoryIcon(category: UnifiedFileCategory) {
  switch (category) {
    case 'photo':
      return <ImageIcon className="w-4 h-4 text-emerald-300" />;
    case 'audio':
      return <Mic className="w-4 h-4 text-emerald-300" />;
    case 'video':
      return <Video className="w-4 h-4 text-emerald-300" />;
    case 'pdf':
    case 'document':
    default:
      return <FileText className="w-4 h-4 text-emerald-300" />;
  }
}

export const UnifiedDownloadActionBar: React.FC = () => {
  const [item, setItem] = useState<UnifiedDownloadBannerItem | null>(null);
  const [busyMode, setBusyMode] = useState<'view' | 'share' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeUnifiedDownloadBanner((next) => {
      setItem(next);
      setBusyMode(null);
      setActionError(null);
    });
  }, []);

  if (!item) return null;

  const handleNativeAction = async (mode: 'view' | 'share') => {
    if (busyMode) return;
    setBusyMode(mode);
    setActionError(null);
    try {
      const res = await openUnifiedSavedItem(item, mode);
      if (!res.ok && res.error) {
        setActionError(res.error);
      }
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-[9999] px-3 pb-[max(env(safe-area-inset-bottom,0px),14px)] sm:pb-5 flex justify-center pointer-events-none"
    >
      <div
        key={item.id}
        className="pointer-events-auto relative w-full max-w-md overflow-hidden rounded-2xl bg-[#0F2419] text-white border border-emerald-400/30 shadow-[0_14px_38px_rgba(6,24,15,0.48)] fdc-download-bar-enter"
      >
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <div className="relative shrink-0 w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center">
            {renderCategoryIcon(item.category)}
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-[#071A10] flex items-center justify-center shadow-sm">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-[12.5px] font-semibold leading-tight text-white truncate">
              {item.title}
            </p>
            {actionError ? (
              <p className="text-[10.5px] leading-snug text-amber-300 truncate mt-0.5">
                {actionError}
              </p>
            ) : (
              <p className="text-[10.5px] leading-snug text-emerald-100/75 truncate mt-0.5">
                {item.fileName} · {item.folderLabel}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item.canOpen &&
              (item.mode === 'native' ? (
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void handleNativeAction('view')}
                  className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-[#071A10] text-[11.5px] font-bold flex items-center gap-1 transition-all disabled:opacity-60"
                >
                  {busyMode === 'view' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  Open
                </button>
              ) : item.blobUrl ? (
                <a
                  href={item.blobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-[#071A10] text-[11.5px] font-bold flex items-center gap-1 transition-all"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open
                </a>
              ) : null)}

            {item.canShare && (
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleNativeAction('share')}
                className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-[0.97] text-white border border-white/15 text-[11.5px] font-semibold flex items-center gap-1 transition-all disabled:opacity-60"
              >
                {busyMode === 'share' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                Share
              </button>
            )}

            <button
              type="button"
              onClick={() => dismissUnifiedDownloadBanner(item.id)}
              aria-label="Dismiss saved file bar"
              className="w-7 h-7 rounded-lg text-emerald-100/65 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="h-[2.5px] w-full bg-white/10 overflow-hidden">
          <div className="h-full bg-emerald-400 fdc-download-bar-timer" />
        </div>
      </div>
    </div>
  );
};
