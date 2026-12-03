import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'menu' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    if (variant === 'menu') {
      return (
        <button
          type="button"
          role="menuitem"
          onClick={() => void install()}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#F2F6F3] text-left text-xs sm:text-sm font-medium text-[#0F2419] flex items-center gap-2.5 transition-colors"
        >
          <Download className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>Install App (Add to Home Screen)</span>
        </button>
      );
    }

    if (variant === 'card') {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          Install Family Deen Chat App
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install Family Deen Chat App"
        className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'menu' ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => setShowIOSGuide(true)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#F2F6F3] text-left text-xs sm:text-sm font-medium text-[#0F2419] flex items-center gap-2.5 transition-colors"
          >
            <Share className="w-4 h-4 text-[#15803D] shrink-0" />
            <span>Add to iPhone Home Screen</span>
          </button>
        ) : variant === 'card' ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#15803D]/30 bg-white hover:bg-[#F2F6F3] text-[#14532D] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Share className="w-4 h-4 text-[#15803D]" />
            Add to iPhone / iPad Home Screen
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#E2EBE4] text-[#14532D] text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <Share className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Add App</span>
          </button>
        )}

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install on iPhone or iPad"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E2EBE4] p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-semibold text-[#0F2419]">
                  Add to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close instructions"
                  className="min-h-[36px] min-w-[36px] rounded-xl text-[#4A6355] hover:bg-[#F2F6F3] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs sm:text-sm text-[#4A6355] space-y-2 leading-relaxed list-decimal pl-4">
                <li>
                  Tap the <strong className="text-[#0F2419]">Share</strong>{' '}
                  button in Safari&rsquo;s toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="text-[#0F2419]">
                    Add to Home Screen
                  </strong>
                  .
                </li>
                <li>
                  Open <strong className="text-[#0F2419]">Deen Chat</strong>{' '}
                  from your Home Screen to enable lock-screen push
                  notifications.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-sm font-semibold"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
