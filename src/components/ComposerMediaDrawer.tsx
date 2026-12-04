import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, HeartHandshake, Loader2, Search, Smile, X } from 'lucide-react';
import { buildBackendApiUrl } from '../lib/capacitorBridge';
import { supabase } from '../lib/supabase';
import {
  ISLAMIC_GREETING_CARDS,
  type IslamicGreetingCardId,
} from '../lib/islamicGreetings';
import { IslamicGreetingCard } from './IslamicGreetingCard';

export type ComposerDrawerTab = 'emojis' | 'cards' | 'gifs';

interface GifSearchItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
}

interface GifSearchResponse {
  configured?: boolean;
  provider?: string | null;
  results?: GifSearchItem[];
  nextPos?: string | null;
  blockedReason?: string;
  error?: string;
}

const CURATED_GIF_CHIPS = [
  { label: 'Salam', query: 'assalamualaikum salam wave' },
  { label: 'Mubarak', query: 'mubarak celebration crescent' },
  { label: 'Smile', query: 'warm happy smile cute' },
  { label: 'Thank You', query: 'thank you grateful heart' },
  { label: 'Dua', query: 'praying hands blessing peace' },
] as const;

interface ComposerMediaDrawerProps {
  emojiContent: React.ReactNode;
  onSelectIslamicCard: (cardId: IslamicGreetingCardId) => void;
  onSelectGif: (gifUrl: string) => void;
  onClose: () => void;
  disabled?: boolean;
}

export const ComposerMediaDrawer: React.FC<ComposerMediaDrawerProps> = ({
  emojiContent,
  onSelectIslamicCard,
  onSelectGif,
  onClose,
  disabled = false,
}) => {
  const [activeTab, setActiveTab] = useState<ComposerDrawerTab>('emojis');
  const [gifQuery, setGifQuery] = useState('');
  const [activeChipLabel, setActiveChipLabel] = useState<string>('Salam');
  const [gifResults, setGifResults] = useState<GifSearchItem[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifConfigured, setGifConfigured] = useState<boolean | null>(null);
  const [gifMessage, setGifMessage] = useState<string | null>(null);
  const [brokenGifUrls, setBrokenGifUrls] = useState<Record<string, boolean>>({});
  const cacheRef = useRef<Record<string, GifSearchResponse>>({});
  const abortRef = useRef<AbortController | null>(null);

  const fetchGifs = useCallback(async (rawSearch: string) => {
    const cleanSearch = rawSearch.trim();
    const cacheKey = cleanSearch.toLowerCase() || '__default__';
    const cached = cacheRef.current[cacheKey];
    if (cached) {
      setGifConfigured(cached.configured ?? true);
      setGifResults(Array.isArray(cached.results) ? cached.results : []);
      setGifMessage(cached.blockedReason || cached.error || null);
      setGifLoading(false);
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setGifLoading(true);
    setGifMessage(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        setGifConfigured(false);
        setGifResults([]);
        setGifMessage('Sign in again to load family-safe GIF search.');
        return;
      }

      const params = new URLSearchParams();
      if (cleanSearch) params.set('q', cleanSearch);
      const gifsUrl = buildBackendApiUrl(`/api/gifs?${params.toString()}`);
      if (!gifsUrl) {
        cacheRef.current[cacheKey] = { configured: false };
        setGifConfigured(false);
        setGifResults([]);
        setGifMessage(null);
        return;
      }

      const resp = await fetch(gifsUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: controller.signal,
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        cacheRef.current[cacheKey] = { configured: false };
        setGifConfigured(false);
        setGifResults([]);
        setGifMessage(null);
        return;
      }
      const json = (await resp.json().catch(() => ({}))) as GifSearchResponse;
      if (controller.signal.aborted) return;

      if (resp.ok && json.configured === false) {
        cacheRef.current[cacheKey] = json;
        setGifConfigured(false);
        setGifResults([]);
        setGifMessage(null);
        return;
      }

      setGifConfigured(true);
      if (json.blockedReason) {
        setGifResults([]);
        setGifMessage(json.blockedReason);
        return;
      }

      if (!resp.ok || json.error) {
        setGifResults([]);
        setGifMessage(json.error || 'Unable to load GIFs right now.');
        return;
      }

      const nextList = Array.isArray(json.results) ? json.results : [];
      cacheRef.current[cacheKey] = { configured: true, results: nextList };
      setGifResults(nextList);
      setGifMessage(
        nextList.length === 0 ? 'No family-safe GIFs found for that search.' : null
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setGifMessage('Network busy — please try again or send an Islamic Card.');
    } finally {
      if (!controller.signal.aborted) {
        setGifLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'gifs') return;
    const targetQuery = gifQuery.trim()
      ? gifQuery.trim()
      : CURATED_GIF_CHIPS.find((c) => c.label === activeChipLabel)?.query ||
        CURATED_GIF_CHIPS[0].query;
    const timer = window.setTimeout(() => {
      void fetchGifs(targetQuery);
    }, gifQuery.trim() ? 320 : 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, gifQuery, activeChipLabel, fetchGifs]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return (
    <div className="bg-white flex flex-col select-none">
      {/* Top Single-Line Switcher Tabs: Emojis | Islamic Cards | GIFs */}
      <div className="px-2.5 py-1.5 border-b border-[#E2EBE4] bg-[#FAFBF9] flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Message expression type"
          className="flex items-center gap-1 p-0.5 rounded-xl bg-[#EAF1EC] min-w-0 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'emojis'}
            onClick={() => setActiveTab('emojis')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'emojis'
                ? 'bg-white text-[#14532D] shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <Smile className="w-3.5 h-3.5 shrink-0" />
            <span>Emojis</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cards'}
            onClick={() => setActiveTab('cards')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'cards'
                ? 'bg-white text-[#14532D] shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <HeartHandshake className="w-3.5 h-3.5 shrink-0" />
            <span>Islamic Cards</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'gifs'}
            onClick={() => setActiveTab('gifs')}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'gifs'
                ? 'bg-white text-[#14532D] shadow-2xs'
                : 'text-[#4A6355] hover:text-[#0F2419]'
            }`}
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span>GIFs</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close expression drawer"
          className="min-w-[36px] min-h-[36px] rounded-full hover:bg-[#E2EBE4]/60 text-[#4A6355] hover:text-[#0F2419] flex items-center justify-center shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {activeTab === 'emojis' ? (
        emojiContent
      ) : activeTab === 'cards' ? (
        <div className="flex flex-col">
          <div className="px-3 py-1.5 border-b border-[#E2EBE4]/70 flex items-center justify-between text-[11px] text-[#4A6355]">
            <span>Tap any card to send instantly</span>
            <span>Animated · 0 KB Storage</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-2.5 h-[228px] overflow-y-auto overscroll-contain content-start">
            {ISLAMIC_GREETING_CARDS.map((card) => (
              <button
                key={card.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectIslamicCard(card.id)}
                aria-label={`Send ${card.title} greeting card`}
                className="text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                <IslamicGreetingCard card={card} compact />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Search Bar & Family-Safe Curated Chips */}
          <div className="px-2.5 pt-2 pb-1.5 border-b border-[#E2EBE4]/70 space-y-2">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[#4A6355] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={gifQuery}
                onChange={(e) => {
                  setGifQuery(e.target.value);
                  if (e.target.value.trim()) {
                    setActiveChipLabel('');
                  }
                }}
                placeholder="Search family-safe GIFs (Salam, Eid, Smile...)"
                aria-label="Search family-safe GIFs"
                className="w-full min-h-[38px] pl-9 pr-8 rounded-xl border border-[#D4E2D7] bg-[#FAFBF9] text-xs text-[#0F2419] placeholder:text-[#4A6355]/75 focus:outline-none focus:border-[#15803D]"
              />
              {gifQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setGifQuery('');
                    setActiveChipLabel('Salam');
                  }}
                  aria-label="Clear GIF search"
                  className="absolute right-2 w-6 h-6 rounded-full hover:bg-[#E2EBE4] text-[#4A6355] flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {CURATED_GIF_CHIPS.map((chip) => {
                const isSelected = !gifQuery.trim() && activeChipLabel === chip.label;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setGifQuery('');
                      setActiveChipLabel(chip.label);
                    }}
                    className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#15803D] text-white'
                        : 'bg-[#F2F6F3] text-[#0F2419] hover:bg-[#E2EBE4]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* GIF Results Grid */}
          <div className="h-[186px] overflow-y-auto overscroll-contain p-2.5">
            {gifLoading ? (
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-24 rounded-xl bg-[#E2EBE4]/60 animate-pulse flex items-center justify-center"
                  >
                    {idx === 1 && (
                      <Loader2 className="w-4 h-4 text-[#4A6355] animate-spin" />
                    )}
                  </div>
                ))}
              </div>
            ) : gifConfigured === false ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2">
                <p className="text-xs font-semibold text-[#0F2419]">
                  Family-Safe GIF Search Needs a Server Key
                </p>
                <p className="text-[11px] text-[#4A6355] max-w-sm leading-relaxed">
                  Add a free <code className="font-mono">TENOR_API_KEY</code> or{' '}
                  <code className="font-mono">GIPHY_API_KEY</code> in server
                  Secrets to search live G-rated GIFs. Our built-in Islamic
                  Cards work immediately with zero API key!
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('cards')}
                  className="mt-1 px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold transition-colors"
                >
                  Open Islamic Cards
                </button>
              </div>
            ) : gifMessage ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2">
                <p className="text-xs text-[#4A6355]">{gifMessage}</p>
                <button
                  type="button"
                  onClick={() => {
                    cacheRef.current = {};
                    const q = gifQuery.trim()
                      ? gifQuery.trim()
                      : CURATED_GIF_CHIPS.find((c) => c.label === activeChipLabel)
                          ?.query || CURATED_GIF_CHIPS[0].query;
                    void fetchGifs(q);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#F2F6F3] hover:bg-[#E2EBE4] text-xs font-medium text-[#14532D]"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {gifResults.map((item) => {
                  const isBroken = Boolean(brokenGifUrls[item.previewUrl]);
                  if (isBroken) return null;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onSelectGif(item.url)}
                      aria-label={`Send GIF: ${item.title}`}
                      className="relative group rounded-xl overflow-hidden bg-[#0F2419]/10 h-24 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] active:scale-[0.97] transition-transform disabled:opacity-50"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onError={() =>
                          setBrokenGifUrls((prev) => ({
                            ...prev,
                            [item.previewUrl]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
