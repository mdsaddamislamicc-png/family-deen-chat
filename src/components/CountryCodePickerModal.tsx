import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Globe, Search, X } from 'lucide-react';
import {
  CountryDialOption,
  filterCountryDialOptions,
  NON_PINNED_COUNTRY_CODES,
  PINNED_COUNTRY_CODES,
} from '../lib/countryCodes';
import { useBackHandler } from '../lib/backNavigation';

interface CountryCodePickerModalProps {
  open: boolean;
  selected: CountryDialOption;
  onSelect: (option: CountryDialOption) => void;
  onClose: () => void;
}

export const CountryCodePickerModal: React.FC<CountryCodePickerModalProps> = ({
  open,
  selected,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const trimmedQuery = query.trim();
  const filteredResults = useMemo(
    () => (trimmedQuery ? filterCountryDialOptions(trimmedQuery) : []),
    [trimmedQuery]
  );

  if (!open) return null;

  const renderRow = (option: CountryDialOption) => {
    const isActive =
      option.iso2 === selected.iso2 && option.dialCode === selected.dialCode;
    return (
      <button
        key={`${option.iso2}-${option.dialCode}`}
        type="button"
        onClick={() => {
          onSelect(option);
          onClose();
        }}
        className={`w-full min-h-[50px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors ${
          isActive
            ? 'bg-[#E7F3EA] border border-[#15803D]/35 text-[#0F2419]'
            : 'hover:bg-[#F2F6F3] active:bg-[#E7F0E9] border border-transparent text-[#0F2419]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="text-xl leading-none shrink-0 select-none"
            aria-hidden="true"
          >
            {option.flag}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0F2419] truncate">
              {option.name}
            </p>
            {option.subtitle && (
              <p className="text-[11px] text-[#4A6355] truncate">
                {option.subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono font-semibold tabular-nums text-[#14532D] bg-[#F2F6F3] px-2 py-1 rounded-lg border border-[#E2EBE4]">
            {option.dialCode}
          </span>
          {isActive && (
            <span className="w-5 h-5 rounded-full bg-[#15803D] text-white flex items-center justify-center">
              <Check className="w-3 h-3 stroke-[3]" />
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Select country dial code"
      className="fixed inset-0 z-[1200] bg-[#0F2419]/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-md max-h-[84vh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom,0px)]">
        {/* Top sheet drag indicator on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="w-10 h-1 rounded-full bg-[#D4E2D7]" />
        </div>

        {/* Header */}
        <div className="px-4 pt-2 sm:pt-4 pb-3 border-b border-[#E2EBE4] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#F2F6F3] border border-[#E2EBE4] text-[#15803D] flex items-center justify-center">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#0F2419] leading-tight">
                  Select Country Code
                </h2>
                <p className="text-[11px] text-[#4A6355]">
                  India, Gulf (UAE, Kuwait, Saudi) &amp; worldwide
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close country picker"
              className="w-9 h-9 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#4A6355] hover:text-[#0F2419] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#4A6355] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Dubai, Kuwait, 971, 965..."
              aria-label="Search country name or dial code"
              className="w-full min-h-[44px] pl-10 pr-9 rounded-xl border border-[#D4E2D7] bg-[#FAFBF9] text-sm text-[#0F2419] placeholder:text-[#6B8275] focus:outline-none focus:border-[#15803D] focus:bg-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear country search"
                className="w-7 h-7 rounded-lg text-[#4A6355] hover:text-[#0F2419] hover:bg-[#E2EBE4] absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Country list */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {trimmedQuery ? (
            filteredResults.length > 0 ? (
              <div className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[#4A6355]">
                  Matching Countries ({filteredResults.length})
                </p>
                {filteredResults.map(renderRow)}
              </div>
            ) : (
              <div className="py-12 px-4 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[#0F2419]">
                  No country matched &ldquo;{trimmedQuery}&rdquo;
                </p>
                <p className="text-xs text-[#4A6355]">
                  Try searching by country name, city (like Dubai), or dial code (like +971).
                </p>
              </div>
            )
          ) : (
            <>
              <div className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
                  India &amp; Gulf Countries
                </p>
                {PINNED_COUNTRY_CODES.map(renderRow)}
              </div>

              <div className="space-y-1 pt-2 border-t border-[#E2EBE4]">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[#4A6355]">
                  All Countries
                </p>
                {NON_PINNED_COUNTRY_CODES.map(renderRow)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
