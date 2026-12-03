export function getChatRoomId(userIdA: string, userIdB: string): string {
  return [userIdA, userIdB].sort().join('--');
}

export function formatLastSeenLabel(
  lastSeenIso: string | null | undefined
): string | null {
  if (!lastSeenIso) return null;
  const date = new Date(lastSeenIso);
  if (Number.isNaN(date.getTime())) return null;

  const now = new Date();
  const timeStr = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return `Last seen today at ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Last seen yesterday at ${timeStr}`;
  }

  const dateStr = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
  return `Last seen ${dateStr} at ${timeStr}`;
}

export function getLocalDateKey(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getLocalCalendarDayDiff(date: Date, now: Date): number {
  const msgDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round(
    (today.getTime() - msgDay.getTime()) / (1000 * 60 * 60 * 24)
  );
}

export function formatChatDateDivider(
  iso: string | null | undefined
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffDays = getLocalCalendarDayDiff(date, new Date());
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays >= 2 && diffDays < 7) {
    return date.toLocaleDateString('en-US', { weekday: 'long' });
  }

  const day = date.getDate();
  const month = date.toLocaleDateString('en-GB', { month: 'short' });
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatChatListTimestamp(
  iso: string | null | undefined
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffDays = getLocalCalendarDayDiff(date, new Date());
  if (diffDays === 0) {
    const timeStr = date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    return `Today, ${timeStr}`;
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays >= 2 && diffDays < 7) {
    return date.toLocaleDateString('en-US', { weekday: 'long' });
  }

  const day = date.getDate();
  const month = date.toLocaleDateString('en-GB', { month: 'short' });
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

