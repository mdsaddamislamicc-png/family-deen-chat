import React from 'react';
import { BookOpen, Check, Moon, Palette, Sparkles, Sun, X } from 'lucide-react';
import {
  APP_UI_THEMES,
  ChatThemeConfig,
  ChatWallpaperId,
  getChatTheme,
} from '../lib/chatThemes';

interface ChatThemePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeThemeId: ChatWallpaperId;
  onSelectTheme: (id: ChatWallpaperId) => void;
}

const ThemeLivePreviewCard: React.FC<{
  theme: ChatThemeConfig;
  activeTheme: ChatThemeConfig;
  isSelected: boolean;
  onSelect: () => void;
}> = ({ theme, activeTheme, isSelected, onSelect }) => {
  const ModeIcon =
    theme.modeBadgeLabel === 'Night'
      ? Moon
      : theme.modeBadgeLabel === 'Luxury Dark'
        ? Sparkles
        : theme.modeBadgeLabel === 'Paper'
          ? BookOpen
          : Sun;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`group w-full text-left rounded-2xl overflow-hidden border transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] ${
        isSelected
          ? activeTheme.isDark
            ? 'border-[#34D399] ring-2 ring-[#34D399]/35 shadow-md'
            : 'border-[#0F5149] ring-2 ring-[#0F5149]/25 shadow-md'
          : `${activeTheme.floatingBorderClass} hover:opacity-95 shadow-xs`
      }`}
    >
      {/* Live Mini Chat Preview Canvas */}
      <div className={`${theme.wallpaperClass} p-2.5 space-y-2`}>
        {/* Mini Header Strip */}
        <div
          className={`${theme.previewHeaderBgClass} rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${theme.previewHeaderAccentDotClass}`}
            />
            <span
              className={`text-[11px] font-semibold truncate ${theme.headerTitleClass}`}
            >
              Family Chat
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold shrink-0 ${theme.previewModePillClass}`}
          >
            <ModeIcon className="w-2.5 h-2.5" />
            {theme.modeBadgeLabel}
          </span>
        </div>

        {/* Mini Date Pill */}
        <div className="flex justify-center">
          <span
            className={`px-2 py-0.5 rounded-full text-[9px] font-medium ${theme.previewDatePillClass}`}
          >
            Today
          </span>
        </div>

        {/* Mini Incoming + Outgoing Bubble Contrast Preview */}
        <div className="space-y-1.5 px-0.5 pb-0.5">
          <div className="flex justify-start">
            <div
              className={`max-w-[80%] rounded-xl px-2.5 py-1.5 text-[11px] leading-snug shadow-2xs ${theme.incomingBubbleClass}`}
            >
              Assalamu Alaikum!
            </div>
          </div>
          <div className="flex justify-end">
            <div
              className={`max-w-[80%] rounded-xl px-2.5 py-1.5 text-[11px] leading-snug shadow-2xs ${theme.outgoingBubbleClass}`}
            >
              Wa Alaikumus Salam
            </div>
          </div>
        </div>
      </div>

      {/* Card Label & Selection Footer */}
      <div
        className={`px-3.5 py-2.5 border-t ${activeTheme.floatingSurfaceClass} ${activeTheme.floatingBorderClass} flex items-center justify-between gap-2.5`}
      >
        <div className="min-w-0">
          <p className={`text-sm font-semibold truncate ${activeTheme.sidebarPrimaryTextClass}`}>
            {theme.label}
          </p>
          <p className={`text-[11px] truncate ${activeTheme.sidebarMutedTextClass}`}>
            {theme.subtitle}
          </p>
        </div>

        <span
          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            isSelected
              ? activeTheme.accentSolidBtnClass
              : `border ${activeTheme.floatingBorderClass} text-transparent`
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </span>
      </div>
    </button>
  );
};

export const ChatThemePickerModal: React.FC<ChatThemePickerModalProps> = ({
  isOpen,
  onClose,
  activeThemeId,
  onSelectTheme,
}) => {
  if (!isOpen) return null;

  const activeTheme = getChatTheme(activeThemeId);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-theme-picker-title"
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-xl max-h-[88dvh] rounded-t-3xl sm:rounded-3xl border ${activeTheme.modalSurfaceClass} shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Mobile sheet drag bar */}
        <div
          className={`sm:hidden w-10 h-1.5 rounded-full mx-auto mt-3 shrink-0 ${
            activeTheme.isDark ? 'bg-white/25' : 'bg-black/15'
          }`}
        />

        {/* Header */}
        <div
          className={`px-5 py-4 border-b ${activeTheme.sidebarSectionBorderClass} flex items-center justify-between gap-3 shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border ${activeTheme.accentPillClass} flex items-center justify-center shrink-0`}
            >
              <Palette className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="chat-theme-picker-title"
                className={`font-serif text-lg font-semibold leading-tight truncate ${activeTheme.sidebarPrimaryTextClass}`}
              >
                App &amp; Chat Theme (6 Styles)
              </h2>
              <p className={`text-xs truncate ${activeTheme.sidebarMutedTextClass}`}>
                Switches full app, header, chat list, bubbles &amp; wallpaper instantly
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close app theme picker"
            className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${activeTheme.topHeaderBtnHoverClass}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 6 Full-App Theme Preview Cards */}
        <div
          className={`p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 ${activeTheme.modalBodyBgClass}`}
        >
          {APP_UI_THEMES.map((theme) => (
            <ThemeLivePreviewCard
              key={theme.id}
              theme={theme}
              activeTheme={activeTheme}
              isSelected={activeTheme.id === theme.id}
              onSelect={() => onSelectTheme(theme.id)}
            />
          ))}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t ${activeTheme.sidebarSectionBorderClass} ${activeTheme.floatingSurfaceClass} flex items-center justify-between gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]`}
        >
          <span className={`text-xs ${activeTheme.sidebarMutedTextClass}`}>
            Saved locally on this device (0 KB server storage)
          </span>
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[40px] px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${activeTheme.accentSolidBtnClass}`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
