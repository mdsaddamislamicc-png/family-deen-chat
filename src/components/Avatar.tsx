import React, { useEffect, useState } from 'react';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  isOnline?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-2.5 h-2.5 right-0 bottom-0',
  md: 'w-3 h-3 right-0 bottom-0',
  lg: 'w-3.5 h-3.5 right-0.5 bottom-0.5',
  xl: 'w-4 h-4 right-1 bottom-1',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  className = '',
  isOnline = false,
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const avatarEl =
    src && !imgError ? (
      <img
        src={src}
        alt={`${name} profile photo`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover border border-[#E2EBE4] bg-[#F2F6F3] shrink-0 ${className}`}
      />
    ) : (
      <div
        aria-label={name}
        className={`${SIZE_CLASSES[size]} rounded-full bg-gradient-to-br from-[#15803D] to-[#0D5B2B] text-white font-semibold flex items-center justify-center shrink-0 border border-[#15803D]/20 select-none ${className}`}
      >
        {getInitials(name)}
      </div>
    );

  if (!isOnline) {
    return avatarEl;
  }

  return (
    <span className="relative inline-flex shrink-0">
      {avatarEl}
      <span
        aria-label="Online"
        title="Online"
        className={`absolute ${DOT_CLASSES[size]} rounded-full bg-emerald-500 ring-2 ring-white`}
      />
    </span>
  );
};
