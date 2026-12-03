import React from 'react';
import { MessageDeliveryStatus } from '../lib/supabase';

interface MessageStatusTicksProps {
  status: MessageDeliveryStatus;
  variant?: 'bubble' | 'list';
  className?: string;
}

export const MessageStatusTicks: React.FC<MessageStatusTicksProps> = ({
  status,
  variant = 'bubble',
  className = '',
}) => {
  const isRead = status === 'read';
  const isDelivered = status === 'delivered';

  const colorClass = isRead
    ? 'text-[#34B7F1]'
    : variant === 'bubble'
      ? 'text-white/75'
      : 'text-[#6B7F73]';

  const label = isRead ? 'Read' : isDelivered ? 'Delivered' : 'Sent';

  if (status === 'sent') {
    // Single grey/muted checkmark (✓)
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`inline-flex items-center shrink-0 ${colorClass} ${className}`}
      >
        <svg
          viewBox="0 0 16 15"
          className="w-[15px] h-[14px]"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.2 8.1L6.2 11.1L12.8 4.2"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  // Double checkmark (✓✓) — Grey for Delivered, Bright WhatsApp Blue (#34B7F1) for Read
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center shrink-0 ${colorClass} ${className}`}
    >
      <svg
        viewBox="0 0 20 15"
        className="w-[18px] h-[14px]"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M1.8 8.2L4.8 11.2L11.4 4.2"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6.8 8.2L9.8 11.2L17.4 3.4"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};
