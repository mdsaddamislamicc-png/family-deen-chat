import React from 'react';
import {
  getIslamicGreetingCardById,
  type IslamicGreetingCardDef,
  type IslamicGreetingCardId,
} from '../lib/islamicGreetings';

interface IslamicGreetingCardProps {
  card: IslamicGreetingCardDef | IslamicGreetingCardId;
  compact?: boolean;
  isMine?: boolean;
}

export const IslamicGreetingCard: React.FC<IslamicGreetingCardProps> = ({
  card,
  compact = false,
}) => {
  const def = typeof card === 'string' ? getIslamicGreetingCardById(card) : card;
  if (!def) return null;

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#E6C675]/45 bg-gradient-to-br ${def.gradientClass} text-white select-none shadow-sm ${
        compact ? 'p-3 min-h-[104px]' : 'p-4 min-w-[230px] max-w-[300px]'
      }`}
    >
      {/* Subtle geometric crescent & lantern SVG motif — zero external requests */}
      <svg
        viewBox="0 0 240 130"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
      >
        <defs>
          <radialGradient id={`fdcCardGlow-${def.id}`} cx="80%" cy="22%" r="60%">
            <stop offset="0%" stopColor="#E6C675" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#081E15" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="240" height="130" fill={`url(#fdcCardGlow-${def.id})`} />

        {/* Subtle Islamic pointed arch framing */}
        <path
          d="M14 128 V42 Q120 4 226 42 V128"
          stroke="#E6C675"
          strokeOpacity="0.18"
          strokeWidth="1"
        />

        {/* Hanging golden lantern */}
        <g className="fdc-lantern-sway">
          <line
            x1="202"
            y1="0"
            x2="202"
            y2="20"
            stroke="#E6C675"
            strokeOpacity="0.65"
            strokeWidth="1"
          />
          <path
            d="M197 20 H207 L211 27 V40 L205 46 H199 L193 40 V27 Z"
            fill="#0A291C"
            stroke="#E6C675"
            strokeOpacity="0.72"
            strokeWidth="1.1"
          />
          <circle cx="202" cy="33" r="3.2" fill="#FDE68A" fillOpacity="0.88" />
        </g>

        {/* Crescent moon & twinkling stars */}
        {def.motif === 'dome_minaret' ? (
          <g opacity="0.28">
            <path
              d="M144 128 V106 C144 92 162 84 176 84 C190 84 208 92 208 106 V128 Z"
              fill="#E6C675"
            />
            <rect x="214" y="76" width="8" height="52" fill="#E6C675" />
            <path d="M214 76 L218 65 L222 76 Z" fill="#E6C675" />
          </g>
        ) : (
          <path
            d="M180 62 C168 64 159 74 159 86 C159 99 170 110 183 110 C190 110 197 107 201 102 C195 104 189 103 184 100 C174 95 170 83 175 72 C177 68 178 65 180 62 Z"
            fill="#E6C675"
            fillOpacity="0.24"
          />
        )}

        <path
          d="M164 26 L166.5 32.5 L173 35 L166.5 37.5 L164 44 L161.5 37.5 L155 35 L161.5 32.5 Z"
          fill="#FDE68A"
          className="fdc-star-shimmer"
        />
        <path
          d="M136 17 L137.8 21.5 L142.3 23.3 L137.8 25.1 L136 29.6 L134.2 25.1 L129.7 23.3 L134.2 21.5 Z"
          fill="#E6C675"
          className="fdc-star-shimmer-delayed"
        />
      </svg>

      <div className="relative z-10 flex flex-col justify-between gap-1.5 pr-7">
        <p
          dir="rtl"
          lang="ar"
          className={`font-quran-arabic text-[#F6DF9B] leading-snug ${
            compact ? 'text-base' : 'text-xl'
          }`}
        >
          {def.arabicLine}
        </p>

        <div>
          <p
            className={`font-serif font-semibold tracking-tight text-white ${
              compact ? 'text-xs' : 'text-base'
            }`}
          >
            {def.title}
          </p>
          <p
            className={`text-emerald-100/85 leading-snug ${
              compact ? 'text-[10px] line-clamp-1 mt-0.5' : 'text-xs mt-1'
            }`}
          >
            {def.subtitle}
          </p>
        </div>

        {!compact && (
          <p className="pt-1 text-[10px] font-medium text-[#E6C675]/85 tracking-wide">
            {def.footerText}
          </p>
        )}
      </div>
    </div>
  );
};
