const MAX_SEEN_MESSAGE_IDS = 500;
const seenMessageIds = new Set<string>();

/**
 * Claims an exact message ID for notification display using a bounded LRU Set.
 * Returns true the FIRST time this exact `messageId` is seen, and false for
 * duplicate deliveries of the EXACT same message (e.g., Realtime + FCM firing
 * together). Never suppresses consecutive distinct messages from the same sender.
 */
export function claimMessageNotificationId(
  messageId: string | null | undefined
): boolean {
  const normalized = typeof messageId === 'string' ? messageId.trim() : '';
  if (!normalized) {
    return true;
  }
  if (seenMessageIds.has(normalized)) {
    return false;
  }
  seenMessageIds.add(normalized);
  while (seenMessageIds.size > MAX_SEEN_MESSAGE_IDS) {
    const oldest = seenMessageIds.values().next().value;
    if (typeof oldest === 'string') {
      seenMessageIds.delete(oldest);
    } else {
      break;
    }
  }
  return true;
}

export function hasClaimedMessageNotificationId(
  messageId: string | null | undefined
): boolean {
  const normalized = typeof messageId === 'string' ? messageId.trim() : '';
  if (!normalized) return false;
  return seenMessageIds.has(normalized);
}

export function getClaimedMessageNotificationCount(): number {
  return seenMessageIds.size;
}

export function buildMessageNotificationTag(
  messageId: string | null | undefined,
  senderId?: string | null
): string {
  const cleanId = typeof messageId === 'string' ? messageId.trim() : '';
  if (cleanId) {
    return `fdc-msg-${cleanId}`;
  }
  const cleanSender = typeof senderId === 'string' ? senderId.trim() : 'chat';
  return `fdc-msg-${cleanSender}-${Date.now()}`;
}

export function buildMessageNotificationPreview(input: {
  messageType?: string | null;
  content?: string | null;
  mediaMime?: string | null;
  mediaName?: string | null;
}): string {
  const rawType = (input.messageType || '').toLowerCase().trim();
  const rawMime = (input.mediaMime || '').toLowerCase().trim();
  const rawName = (input.mediaName || '').trim();
  const rawContent = (input.content || '').trim();

  if (rawType === 'image' || rawMime.startsWith('image/')) {
    if (rawContent && !rawContent.startsWith('[image') && !rawContent.startsWith('http')) {
      return `Photo: ${rawContent.slice(0, 80)}`;
    }
    return 'Sent a photo';
  }
  if (rawType === 'audio' || rawType === 'voice' || rawMime.startsWith('audio/')) {
    return 'Sent a voice note';
  }
  if (rawType === 'video' || rawMime.startsWith('video/')) {
    return 'Sent a video';
  }
  if (
    rawType === 'document' ||
    rawType === 'file' ||
    rawType === 'pdf' ||
    rawMime === 'application/pdf' ||
    rawName.toLowerCase().endsWith('.pdf')
  ) {
    return rawName ? `Document: ${rawName.slice(0, 60)}` : 'Sent a PDF / document';
  }
  if (rawContent.startsWith('[[FDC_GREETING_CARD]]')) {
    return 'Sent an Islamic greeting card';
  }
  if (rawContent.startsWith('[[FDC_GIF]]') || rawType === 'gif') {
    return 'Sent a GIF';
  }
  if (rawContent.startsWith('[[FDC_LOCATION]]') || rawType === 'location') {
    return 'Shared a live location';
  }
  if (rawContent.startsWith('[[FDC_CONTACT]]')) {
    return 'Shared a contact';
  }
  if (rawContent) {
    const cleaned = rawContent.replace(/\s+/g, ' ').trim();
    return cleaned.length > 120 ? `${cleaned.slice(0, 117)}...` : cleaned;
  }
  return 'Sent you a private message.';
}

export function __resetNotificationDedupForTests(): void {
  seenMessageIds.clear();
}
