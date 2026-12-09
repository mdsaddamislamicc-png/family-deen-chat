import {
  isNativeAndroidApk,
  showNativeAndroidTestNotification,
  startNativeEmergencySiren,
  stopNativeEmergencySiren,
} from './capacitorBridge';
import { readDeviceBatterySnapshot } from './deviceTelemetry';
import { triggerServerPushNotification } from './pushNotifications';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPinUrl,
  captureCurrentGpsLocation,
} from './sosEmergency';
import {
  ChatMessage,
  FamilyProfile,
  isDeletedMessage,
  isSchemaMissingError,
  SafeCheckInBreadcrumb,
  SafeCheckInRecord,
  supabase,
} from './supabase';

export const SAFE_CHECKIN_PING_INTERVAL_MS = 120_000; // 2 minutes
export const SAFE_CHECKIN_RADII_M = [150, 300] as const;
export const SAFE_CHECKIN_MIN_HOURS = 1;
export const SAFE_CHECKIN_MAX_HOURS = 72;
export const SAFE_CHECKIN_MAX_UNLIMITED_MINUTES = SAFE_CHECKIN_MAX_HOURS * 60;
export const SAFE_CHECKIN_SELFIE_BUCKET = 'safe-checkin-selfies';
export const SAFE_CHECKIN_SELFIE_MAX_BYTES = 140 * 1024;
export const SAFE_CHECKIN_SELFIE_MAX_DIM = 960;

export const SAFE_CHECKIN_DURATIONS: Array<{
  valueMinutes: number | null;
  label: string;
  shortLabel: string;
}> = [
  { valueMinutes: 60, label: '1 hr', shortLabel: '1h' },
  { valueMinutes: 240, label: '4 hrs', shortLabel: '4h' },
  { valueMinutes: 480, label: '8 hrs', shortLabel: '8h' },
  { valueMinutes: 1440, label: '24 hrs', shortLabel: '24h' },
  { valueMinutes: 2880, label: '48 hrs', shortLabel: '48h' },
  {
    valueMinutes: null,
    label: 'Until Stopped (Max 72h)',
    shortLabel: '72h Max',
  },
];

export const SAFE_CHECKIN_QUICK_TAGS = [
  'School',
  'College',
  'Madrasa',
  'Masjid',
  'Office',
  'Market',
  'Relative Home',
] as const;

export const SAFE_CHECKOUT_QUICK_DESTINATIONS = [
  'School',
  'College',
  'Madrasa',
  'Office',
  'Market',
  'Relative Home',
] as const;

export const SAFE_CHECKOUT_ETA_PRESETS: Array<{
  valueMinutes: number;
  label: string;
  shortLabel: string;
}> = [
  { valueMinutes: 15, label: '15 min', shortLabel: '15m' },
  { valueMinutes: 30, label: '30 min', shortLabel: '30m' },
  { valueMinutes: 60, label: '1 hr', shortLabel: '1h' },
  { valueMinutes: 120, label: '2 hrs', shortLabel: '2h' },
  { valueMinutes: 240, label: '4 hrs', shortLabel: '4h' },
];

export const SAFE_CHECKOUT_LABEL_PREFIX = '[Journey]';
export const SAFE_CHECKOUT_OVERDUE_GRACE_BUFFER_MINUTES = 12 * 60;
export const DESTINATION_VERIFIED_RADIUS_M = 200;

export const APP_NOTIFICATION_ICON_PATH = '/pwa-192x192.png';
export const APP_NOTIFICATION_BADGE_PATH = '/notification-badge.png';

export function getAppNotificationIconUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      return new URL(APP_NOTIFICATION_ICON_PATH, window.location.origin).href;
    } catch {
      return APP_NOTIFICATION_ICON_PATH;
    }
  }
  return APP_NOTIFICATION_ICON_PATH;
}

export function getAppNotificationBadgeUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      return new URL(APP_NOTIFICATION_BADGE_PATH, window.location.origin).href;
    } catch {
      return APP_NOTIFICATION_BADGE_PATH;
    }
  }
  return APP_NOTIFICATION_BADGE_PATH;
}

export interface SafeCheckOutDestinationCoords {
  lat: number;
  lng: number;
  label?: string | null;
}

export interface NominatimSearchPlace {
  placeId: string;
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  typeLabel: string;
}

export interface FamilySharedLocationOption {
  id: string;
  source: 'safe_checkin' | 'chat_message';
  memberId: string;
  memberName: string;
  memberRelation: string | null;
  label: string;
  lat: number;
  lng: number;
  capturedAt: string;
  isActiveSpot?: boolean;
}

export function isValidLatitudeLongitude(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function extractGoogleMapsPlaceNameHint(text: string): string | null {
  const placeMatch = text.match(/google\.[^/]+\/maps\/place\/([^/@?#]+)/i);
  if (!placeMatch || !placeMatch[1]) return null;
  try {
    const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!decoded || /^[-+]?\d/.test(decoded)) return null;
    return decoded.slice(0, 60);
  } catch {
    return null;
  }
}

export function extractCoordinatesFromText(
  text: string | null | undefined
): { lat: number; lng: number; labelHint: string | null } | null {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Ordered by precision: exact Google Maps pin (!3d...!4d...) first, then query params, @lat,lng viewport, OSM/geo, then raw pairs
  const patterns: RegExp[] = [
    /!3d([-+]?\d{1,2}\.\d{2,})(?:![^!\s]*)*?!4d([-+]?\d{1,3}\.\d{2,})/i,
    /[?&](?:q|ll|sll|center|query|destination)=([-+]?\d{1,2}\.\d{2,})(?:%2C|,)\s*([-+]?\d{1,3}\.\d{2,})/i,
    /@([-+]?\d{1,2}\.\d{2,})(?:%2C|,)\s*([-+]?\d{1,3}\.\d{2,})/,
    /mlat=([-+]?\d{1,2}\.\d{2,})&mlon=([-+]?\d{1,3}\.\d{2,})/i,
    /#map=\d+\/([-+]?\d{1,2}\.\d{2,})\/([-+]?\d{1,3}\.\d{2,})/i,
    /geo:([-+]?\d{1,2}\.\d{2,})(?:%2C|,)\s*([-+]?\d{1,3}\.\d{2,})/i,
    /\b([-+]?\d{1,2}\.\d{3,})\s*,\s*([-+]?\d{1,3}\.\d{3,})\b/,
    /^\s*([-+]?\d{1,2}\.\d{2,})\s*[,/\s]\s*([-+]?\d{1,3}\.\d{2,})\s*$/,
  ];

  for (const rx of patterns) {
    const match = trimmed.match(rx);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (!isValidLatitudeLongitude(lat, lng)) continue;
    const cleanedLabel = trimmed
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/geo:[^\s]+/gi, '')
      .replace(/[-+]?\d{1,2}\.\d{2,}\s*[,/\s]\s*[-+]?\d{1,3}\.\d{2,}/g, '')
      .replace(/[📍🗺️📌]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const placeUrlLabel = !cleanedLabel
      ? extractGoogleMapsPlaceNameHint(trimmed)
      : null;
    return {
      lat,
      lng,
      labelHint: cleanedLabel || placeUrlLabel || null,
    };
  }

  return null;
}

export function collectFamilySharedLocationOptions(params: {
  safeCheckIns: SafeCheckInRecord[];
  messages: ChatMessage[];
  profiles: FamilyProfile[];
  currentUserId: string;
}): FamilySharedLocationOption[] {
  const results: FamilySharedLocationOption[] = [];
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));
  const nowMs = Date.now();

  const sortedCheckIns = [...params.safeCheckIns].sort(
    (a, b) =>
      new Date(b.last_ping_at || b.created_at).getTime() -
      new Date(a.last_ping_at || a.created_at).getTime()
  );

  for (const item of sortedCheckIns) {
    const member = profileMap.get(item.sender_id);
    const isSelf = item.sender_id === params.currentUserId;
    const canView =
      isSelf ||
      item.guardian_ids.includes(params.currentUserId) ||
      Boolean(member);
    if (!canView) continue;

    const meta = parseSafeCheckInSessionMeta(item, nowMs);
    const active = isSafeCheckInSessionActive(item, nowMs);
    const lat = active ? item.current_lat : item.anchor_lat;
    const lng = active ? item.current_lng : item.anchor_lng;
    if (!isValidLatitudeLongitude(lat, lng)) continue;

    const cleanPlace =
      meta.displayLabel ||
      (member?.family_relation ? `${member.family_relation}'s Spot` : 'Safe Spot');
    const isDup = results.some(
      (existing) =>
        existing.memberId === item.sender_id &&
        haversineDistanceMeters(existing.lat, existing.lng, lat, lng) < 80
    );
    if (isDup) continue;

    results.push({
      id: `checkin-${item.id}`,
      source: 'safe_checkin',
      memberId: item.sender_id,
      memberName: isSelf ? 'My Saved Spot' : member?.full_name || 'Family Member',
      memberRelation: member?.family_relation || null,
      label: cleanPlace,
      lat,
      lng,
      capturedAt: item.last_ping_at || item.anchor_captured_at || item.created_at,
      isActiveSpot: active,
    });
  }

  const sortedMessages = [...params.messages]
    .filter((m) => !isDeletedMessage(m) && typeof m.content === 'string')
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

  for (const msg of sortedMessages) {
    const coords = extractCoordinatesFromText(msg.content);
    if (!coords) continue;
    const sender = profileMap.get(msg.sender_id);
    const isSelf = msg.sender_id === params.currentUserId;
    const isDup = results.some(
      (existing) =>
        haversineDistanceMeters(
          existing.lat,
          existing.lng,
          coords.lat,
          coords.lng
        ) < 60
    );
    if (isDup) continue;

    results.push({
      id: `chat-${msg.id}`,
      source: 'chat_message',
      memberId: msg.sender_id,
      memberName: isSelf ? 'You' : sender?.full_name || 'Family Member',
      memberRelation: sender?.family_relation || null,
      label: coords.labelHint || 'Shared Chat Location Pin',
      lat: coords.lat,
      lng: coords.lng,
      capturedAt: msg.created_at,
    });
    if (results.length >= 16) break;
  }

  return results.slice(0, 16);
}

export async function searchNominatimPlaces(
  query: string,
  signal?: AbortSignal
): Promise<NominatimSearchPlace[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  const endpoint = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(
    clean
  )}`;

  const resp = await fetch(endpoint, {
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  if (!resp.ok) {
    throw new Error(`Place search failed (HTTP ${resp.status}).`);
  }

  const rawList = (await resp.json()) as Array<{
    place_id?: string | number;
    display_name?: string;
    name?: string;
    lat?: string;
    lon?: string;
    type?: string;
    class?: string;
  }>;

  if (!Array.isArray(rawList)) return [];

  const parsed: NominatimSearchPlace[] = [];
  for (const item of rawList) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!isValidLatitudeLongitude(lat, lng)) continue;
    const displayName = (item.display_name || '').trim();
    if (!displayName) continue;
    const shortName =
      (item.name && item.name.trim()) ||
      displayName.split(',')[0]?.trim() ||
      'Selected Location';
    parsed.push({
      placeId: String(item.place_id ?? `${lat}-${lng}`),
      displayName,
      shortName,
      lat,
      lng,
      typeLabel: (item.type || item.class || 'place').replace(/_/g, ' '),
    });
  }

  return parsed;
}

export interface SafeCheckInJourneyInfo {
  isJourney: boolean;
  displayLabel: string | null;
  etaAtIso: string | null;
  etaMs: number | null;
  remainingMs: number;
  isOverdue: boolean;
  overdueAtIso: string | null;
  completedAtIso: string | null;
  destLat: number | null;
  destLng: number | null;
  destLabel: string | null;
  destDistM: number | null;
  destVerified: boolean | null;
  hasDestinationPin: boolean;
  liveDistToDestM: number | null;
}

export function formatShortDurationLabel(minutes: number): string {
  const safeMins = Math.max(1, Math.round(minutes));
  if (safeMins < 60) return `${safeMins}m`;
  const hrs = Math.floor(safeMins / 60);
  const rem = safeMins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function parseSafeCheckInSessionMeta(
  record: SafeCheckInRecord | null | undefined,
  nowMs = Date.now()
): SafeCheckInJourneyInfo {
  if (!record) {
    return {
      isJourney: false,
      displayLabel: null,
      etaAtIso: null,
      etaMs: null,
      remainingMs: 0,
      isOverdue: false,
      overdueAtIso: null,
      completedAtIso: null,
      destLat: null,
      destLng: null,
      destLabel: null,
      destDistM: null,
      destVerified: null,
      hasDestinationPin: false,
      liveDistToDestM: null,
    };
  }

  const crumbs = Array.isArray(record.breadcrumbs) ? record.breadcrumbs : [];
  let isJourneyFromCrumbs = false;
  let etaAtIso: string | null = null;
  let overdueAtIso: string | null = null;
  let completedAtIso: string | null = null;
  let destLat: number | null = null;
  let destLng: number | null = null;
  let destLabel: string | null = null;
  let destDistM: number | null = null;
  let destVerified: boolean | null = null;

  for (let i = crumbs.length - 1; i >= 0; i -= 1) {
    const c = crumbs[i];
    if (!c) continue;
    if (c.mode === 'journey') isJourneyFromCrumbs = true;
    if (!etaAtIso && c.eta_at) etaAtIso = c.eta_at;
    if (!overdueAtIso && c.overdue_at) overdueAtIso = c.overdue_at;
    if (!completedAtIso && c.completed_at) completedAtIso = c.completed_at;
    if (
      destLat === null &&
      destLng === null &&
      isValidLatitudeLongitude(c.dest_lat, c.dest_lng)
    ) {
      destLat = c.dest_lat!;
      destLng = c.dest_lng!;
    }
    if (!destLabel && typeof c.dest_label === 'string' && c.dest_label.trim()) {
      destLabel = c.dest_label.trim();
    }
    if (
      destDistM === null &&
      typeof c.dest_dist_m === 'number' &&
      Number.isFinite(c.dest_dist_m)
    ) {
      destDistM = c.dest_dist_m;
    }
    if (destVerified === null && typeof c.dest_verified === 'boolean') {
      destVerified = c.dest_verified;
    }
  }

  const rawLabel = (record.label || '').trim();
  const hasJourneyPrefix = rawLabel.startsWith(SAFE_CHECKOUT_LABEL_PREFIX);
  const isJourney = isJourneyFromCrumbs || hasJourneyPrefix;
  const displayLabel = hasJourneyPrefix
    ? rawLabel.slice(SAFE_CHECKOUT_LABEL_PREFIX.length).trim() || null
    : rawLabel || null;

  if (isJourney && !etaAtIso) {
    const anchorMs = new Date(
      record.anchor_captured_at || record.created_at
    ).getTime();
    const etaMins =
      typeof record.duration_minutes === 'number' &&
      record.duration_minutes > 0
        ? record.duration_minutes
        : 60;
    if (Number.isFinite(anchorMs)) {
      etaAtIso = new Date(anchorMs + etaMins * 60_000).toISOString();
    }
  }

  const parsedEtaMs = etaAtIso ? new Date(etaAtIso).getTime() : NaN;
  const etaMs = Number.isFinite(parsedEtaMs) ? parsedEtaMs : null;
  const remainingMs = etaMs !== null ? etaMs - nowMs : 0;
  const active = isSafeCheckInSessionActive(record, nowMs);
  const isOverdue =
    isJourney &&
    active &&
    (Boolean(overdueAtIso) || (etaMs !== null && nowMs >= etaMs));

  const hasDestinationPin = isValidLatitudeLongitude(destLat, destLng);
  const liveDistToDestM =
    hasDestinationPin &&
    isValidLatitudeLongitude(record.current_lat, record.current_lng)
      ? haversineDistanceMeters(
          record.current_lat,
          record.current_lng,
          destLat!,
          destLng!
        )
      : null;

  return {
    isJourney,
    displayLabel,
    etaAtIso,
    etaMs,
    remainingMs,
    isOverdue,
    overdueAtIso,
    completedAtIso,
    destLat,
    destLng,
    destLabel: destLabel || displayLabel,
    destDistM,
    destVerified,
    hasDestinationPin,
    liveDistToDestM,
  };
}

export function isSafeCheckInSchemaMissingError(error: unknown): boolean {
  if (!error) return false;
  if (isSchemaMissingError(error as { code?: string; message?: string })) {
    return true;
  }
  const err = error as { code?: string; message?: string; details?: string };
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('safe_checkins') ||
    msg.includes('cleanup_expired_safe_checkins')
  );
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.max(0, Math.round(6371000 * c));
}

export function formatDistanceMeters(meters: number | null | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) {
    return '0 m';
  }
  const rounded = Math.round(meters);
  if (rounded < 1000) {
    return `${rounded} m`;
  }
  return `${(rounded / 1000).toFixed(rounded >= 10000 ? 1 : 2)} km`;
}

export function isSafeCheckInSessionActive(
  record: SafeCheckInRecord | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!record) return false;
  if (record.status !== 'active' && record.status !== 'moved_alert') {
    return false;
  }
  const expiresMs = new Date(record.expires_at).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs > nowMs;
}

export function buildSafeCheckInMapsLinks(
  record: Pick<
    SafeCheckInRecord,
    'anchor_lat' | 'anchor_lng' | 'current_lat' | 'current_lng'
  > & { breadcrumbs?: SafeCheckInBreadcrumb[] }
): {
  anchorUrl: string | null;
  liveUrl: string | null;
  directionsUrl: string | null;
  destinationUrl: string | null;
} {
  let destUrl: string | null = null;
  if (Array.isArray(record.breadcrumbs)) {
    for (let i = record.breadcrumbs.length - 1; i >= 0; i -= 1) {
      const c = record.breadcrumbs[i];
      if (c && isValidLatitudeLongitude(c.dest_lat, c.dest_lng)) {
        destUrl = buildGoogleMapsPinUrl(c.dest_lat!, c.dest_lng!);
        break;
      }
    }
  }
  return {
    anchorUrl: buildGoogleMapsPinUrl(record.anchor_lat, record.anchor_lng),
    liveUrl: buildGoogleMapsPinUrl(record.current_lat, record.current_lng),
    directionsUrl: buildGoogleMapsDirectionsUrl(
      record.current_lat,
      record.current_lng
    ),
    destinationUrl: destUrl,
  };
}

export { captureCurrentGpsLocation };

let sharedSafeCheckAudioCtx: AudioContext | null = null;
let activeAlarmRunId = 0;
let activeAlarmRepeatTimer: number | null = null;
let activeAlarmNodes: Array<{ osc: OscillatorNode; gain: GainNode }> = [];

function getSafeCheckAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedSafeCheckAudioCtx || sharedSafeCheckAudioCtx.state === 'closed') {
    sharedSafeCheckAudioCtx = new Ctor();
  }
  if (sharedSafeCheckAudioCtx.state === 'suspended') {
    void sharedSafeCheckAudioCtx.resume().catch(() => undefined);
  }
  return sharedSafeCheckAudioCtx;
}

/**
 * Unlocks Web Audio synchronously inside a user tap using resume() + a 0.01s silent buffer
 * so Android Chrome allows delayed timer/radius emergency alarms to play at full volume.
 */
export function unlockSafeCheckAudioContext(): void {
  const ctx = getSafeCheckAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const sampleRate = ctx.sampleRate || 22050;
    const silentSamples = Math.max(256, Math.ceil(sampleRate * 0.01));
    const buffer = ctx.createBuffer(1, silentSamples, sampleRate);
    const source = ctx.createBufferSource();
    const silentGain = ctx.createGain();
    silentGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    source.buffer = buffer;
    source.connect(silentGain);
    silentGain.connect(ctx.destination);
    source.start(0);
  } catch {
    // ignore Web Audio unlock failures
  }
}

/**
 * Stops any currently playing or repeating Safe Check-In / Journey alarm immediately.
 */
export function stopSafeCheckAlarm(): void {
  activeAlarmRunId += 1;
  if (activeAlarmRepeatTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeAlarmRepeatTimer);
    activeAlarmRepeatTimer = null;
  }

  for (const node of activeAlarmNodes) {
    try {
      const now = node.gain.context.currentTime;
      node.gain.gain.cancelScheduledValues(now);
      node.gain.gain.setValueAtTime(0, now);
      node.osc.stop();
      node.osc.disconnect();
      node.gain.disconnect();
    } catch {
      // ignore already-stopped nodes
    }
  }
  activeAlarmNodes = [];

  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(0);
    }
  } catch {
    // ignore vibration stop errors
  }

  void stopNativeEmergencySiren();
}

/**
 * Triggers a device notification with sound (silent: false), persistent visibility (requireInteraction: true),
 * and deep-link metadata so tapping it opens Fi Amanillah Safe Check-In (Family Check-Ins tab).
 */
export async function showSafeCheckDeviceNotification(
  title: string,
  body: string,
  tag = 'safe-checkin-alert',
  targetUrl = '/?openModal=safe-checkin&tab=family'
): Promise<boolean> {
  if (isNativeAndroidApk()) {
    const nativeRes = await showNativeAndroidTestNotification({ title, body });
    return nativeRes.triggered;
  }

  try {
    if (
      typeof window === 'undefined' ||
      typeof Notification === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return false;
    }
  } catch {
    return false;
  }
  const notificationData = {
    url: targetUrl,
    type: 'safe_checkin',
  };
  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body,
    icon: getAppNotificationIconUrl(),
    badge: getAppNotificationBadgeUrl(),
    tag,
    renotify: true,
    silent: false,
    requireInteraction: true,
    vibrate: [300, 120, 300, 120, 350],
    data: notificationData,
  };

  try {
    if ('serviceWorker' in navigator) {
      let fcmReg = await navigator.serviceWorker
        .getRegistration('/firebase-cloud-messaging-push-scope')
        .catch(() => undefined);
      if (!fcmReg) {
        const allRegs = await navigator.serviceWorker
          .getRegistrations()
          .catch(() => []);
        fcmReg = allRegs.find((r) => {
          const url =
            r.active?.scriptURL ||
            r.waiting?.scriptURL ||
            r.installing?.scriptURL ||
            '';
          return url.includes('firebase-messaging-sw.js');
        });
      }
      if (fcmReg && fcmReg.active && typeof fcmReg.showNotification === 'function') {
        await fcmReg.showNotification(title, options);
        return true;
      }
    }
    const notif = new Notification(title, options);
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      try {
        notif.close();
      } catch {
        // ignore close errors
      }
      window.dispatchEvent(
        new CustomEvent('fdc:open-safe-checkin', {
          detail: notificationData,
        })
      );
    };
    return true;
  } catch {
    return false;
  }
}

/**
 * Local-only device notification preview for [TEST] demo alerts (never contacts server or family).
 */
export async function showLocalSafeCheckTestNotification(
  title: string,
  body: string
): Promise<boolean> {
  return showSafeCheckDeviceNotification(
    title,
    body,
    'safe-checkin-demo-test',
    '/?openModal=safe-checkin&tab=family'
  );
}

function scheduleSafeCheckChimeNotes(
  ctx: AudioContext,
  notes: number[],
  options: {
    oscType: OscillatorType;
    masterVolume: number;
    notePeakGain: number;
    stepSec: number;
    noteDurationSec: number;
    trackForStop: boolean;
    runId: number;
  }
): void {
  if (options.trackForStop && options.runId !== activeAlarmRunId) {
    return;
  }
  try {
    const now = ctx.currentTime + 0.015;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(options.masterVolume, now);
    masterGain.connect(ctx.destination);

    notes.forEach((freq, idx) => {
      const start = now + idx * options.stepSec;
      const stopAt = start + options.noteDurationSec;
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = options.oscType;
      osc.frequency.setValueAtTime(freq, start);

      noteGain.gain.setValueAtTime(0.0001, start);
      noteGain.gain.exponentialRampToValueAtTime(
        options.notePeakGain,
        start + 0.015
      );
      noteGain.gain.setValueAtTime(
        options.notePeakGain,
        Math.max(start + 0.02, stopAt - 0.06)
      );
      noteGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      const entry = { osc, gain: noteGain };
      if (options.trackForStop) {
        activeAlarmNodes.push(entry);
        osc.onended = () => {
          activeAlarmNodes = activeAlarmNodes.filter((n) => n !== entry);
        };
      }

      osc.start(start);
      osc.stop(stopAt + 0.02);
    });
  } catch {
    // ignore Web Audio playback errors
  }
}

/**
 * Plays Safe Check-In / Journey tones.
 * For 'moved' and 'overdue' alerts, plays a loud repeating 3-chime full-volume emergency alarm
 * until stopSafeCheckAlarm() is called (or max cycles complete).
 */
export function playSafeCheckChime(
  kind: 'moved' | 'prompt' | 'safe' | 'overdue' | 'checkin' = 'moved'
): void {
  if (kind === 'safe') {
    stopSafeCheckAlarm();
  }

  const isEmergencyAlarm = kind === 'moved' || kind === 'overdue';

  if (isEmergencyAlarm) {
    stopSafeCheckAlarm();
    void startNativeEmergencySiren({
      title:
        kind === 'overdue'
          ? 'Journey Overdue Alert'
          : 'Safe Check-In Location Alert',
      body:
        kind === 'overdue'
          ? 'Family member has not arrived before ETA! Tap immediately to check live GPS.'
          : 'Family member moved outside their Safe Check-In zone! Tap to check live GPS.',
      kind,
      maxDurationMs: 60_000,
    });
    const runId = activeAlarmRunId;
    const maxCycles = 12;
    let cycle = 0;

    const triggerAlarmCycle = () => {
      if (runId !== activeAlarmRunId || cycle >= maxCycles) {
        return;
      }
      cycle += 1;

      try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate(
            kind === 'overdue'
              ? [300, 120, 300, 120, 350]
              : [220, 100, 220, 100, 280]
          );
        }
      } catch {
        // ignore vibration errors
      }

      const ctx = getSafeCheckAudioContext();
      if (ctx) {
        const notes =
          kind === 'overdue'
            ? [987.77, 1318.51, 987.77] // Loud crisp 3-chime B5-E6-B5 overdue alarm
            : [783.99, 1046.5, 783.99]; // Loud crisp 3-chime G5-C6-G5 radius breach alarm

        const playNow = () =>
          scheduleSafeCheckChimeNotes(ctx, notes, {
            oscType: 'triangle',
            masterVolume: 1.0,
            notePeakGain: 1.0,
            stepSec: 0.34,
            noteDurationSec: 0.28,
            trackForStop: true,
            runId,
          });

        if (ctx.state === 'suspended') {
          void ctx.resume().then(playNow).catch(() => undefined);
        } else {
          playNow();
        }
      }

      if (cycle < maxCycles && typeof window !== 'undefined') {
        activeAlarmRepeatTimer = window.setTimeout(triggerAlarmCycle, 2200);
      }
    };

    triggerAlarmCycle();
    return;
  }

  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(
        kind === 'checkin'
          ? [180, 90, 220]
          : kind === 'prompt'
            ? [160, 80, 160]
            : [110, 60, 110]
      );
    }
  } catch {
    // ignore vibration errors
  }

  const ctx = getSafeCheckAudioContext();
  if (!ctx) return;

  const notes =
    kind === 'checkin'
      ? [659.25, 880.0, 1046.5] // E5-A5-C6 clear Safe Check-In / Check-Out alert chime
      : kind === 'prompt'
        ? [587.33, 739.99, 880.0] // D5-F#5-A5 calm question chime
        : [523.25, 659.25, 1046.5]; // C5-E5-C6 Alhamdulillah relief chime

  const playGentle = () =>
    scheduleSafeCheckChimeNotes(ctx, notes, {
      oscType: 'sine',
      masterVolume: kind === 'checkin' ? 0.78 : 0.72,
      notePeakGain: kind === 'checkin' ? 0.65 : 0.58,
      stepSec: kind === 'checkin' ? 0.16 : 0.17,
      noteDurationSec: 0.34,
      trackForStop: false,
      runId: activeAlarmRunId,
    });

  if (ctx.state === 'suspended') {
    void ctx.resume().then(playGentle).catch(() => undefined);
  } else {
    playGentle();
  }
}

export interface FetchSafeCheckInsResult {
  records: SafeCheckInRecord[];
  tableMissing: boolean;
  error: string | null;
}

export async function fetchActiveSafeCheckIns(): Promise<FetchSafeCheckInsResult> {
  const { data, error } = await supabase
    .from('safe_checkins')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    if (isSafeCheckInSchemaMissingError(error)) {
      return { records: [], tableMissing: true, error: null };
    }
    return {
      records: [],
      tableMissing: false,
      error: error.message || 'Could not load Safe Check-Ins.',
    };
  }

  return {
    records: (data as SafeCheckInRecord[]) || [],
    tableMissing: false,
    error: null,
  };
}

export interface CapturedLiveSelfieResult {
  blob: Blob;
  previewDataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  extension: 'webp' | 'jpg';
  width: number;
  height: number;
  bytes: number;
}

function formatSelfieWatermarkTimestamp(date: Date): string {
  const hh = date.getHours().toString().padStart(2, '0');
  const mm = date.getMinutes().toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const mon = monthNames[date.getMonth()] || 'Jan';
  const year = date.getFullYear();
  return `${hh}:${mm} ${day} ${mon} ${year}`;
}

function supportsSafeCheckInWebp(): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

function encodeCanvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToPreviewDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read live selfie preview.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Captures a single live frame directly from an active <video> camera stream,
 * burns a bottom-right "Fi Amanillah • Live GPS • HH:MM DD MMM YYYY" pill watermark
 * onto the canvas, and compresses to <= 140 KB (max 960px longest edge).
 */
export async function captureWatermarkedLiveSelfieFromVideo(
  videoEl: HTMLVideoElement,
  options?: {
    mirrorHorizontal?: boolean;
    accuracyMeters?: number | null;
  }
): Promise<CapturedLiveSelfieResult> {
  const srcW = videoEl.videoWidth || 0;
  const srcH = videoEl.videoHeight || 0;
  if (srcW < 16 || srcH < 16) {
    throw new Error('Camera feed is still starting. Please wait a second and try again.');
  }

  const longest = Math.max(srcW, srcH);
  const accSuffix =
    typeof options?.accuracyMeters === 'number' &&
    Number.isFinite(options.accuracyMeters)
      ? ` (±${Math.round(options.accuracyMeters)}m)`
      : '';
  const watermarkText = `Fi Amanillah • Live GPS${accSuffix} • ${formatSelfieWatermarkTimestamp(new Date())}`;

  const renderWatermarkedCanvas = (maxDim: number): HTMLCanvasElement => {
    const scale = longest > maxDim ? maxDim / longest : 1;
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Draw mirrored only for front camera preview consistency, BEFORE drawing watermark text
    ctx.save();
    if (options?.mirrorHorizontal) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, width, height);
    ctx.restore();

    // Subtle dark translucent bottom-right pill watermark
    const margin = Math.max(10, Math.round(width * 0.02));
    const maxPillWidth = Math.max(120, width - margin * 2);
    let fontSize = Math.max(10, Math.min(16, Math.round(width * 0.024)));
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    let textWidth = ctx.measureText(watermarkText).width;
    let padX = Math.round(fontSize * 0.78);
    while (textWidth + padX * 2 > maxPillWidth && fontSize > 8) {
      fontSize -= 1;
      ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      textWidth = ctx.measureText(watermarkText).width;
      padX = Math.round(fontSize * 0.72);
    }
    const padY = Math.max(5, Math.round(fontSize * 0.45));
    const pillW = Math.min(maxPillWidth, Math.round(textWidth + padX * 2));
    const pillH = Math.round(fontSize + padY * 2);
    const pillX = Math.max(margin, width - margin - pillW);
    const pillY = Math.max(margin, height - margin - pillH);
    const radius = Math.round(pillH / 2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pillX + radius, pillY);
    ctx.arcTo(pillX + pillW, pillY, pillX + pillW, pillY + pillH, radius);
    ctx.arcTo(pillX + pillW, pillY + pillH, pillX, pillY + pillH, radius);
    ctx.arcTo(pillX, pillY + pillH, pillX, pillY, radius);
    ctx.arcTo(pillX, pillY, pillX + pillW, pillY, radius);
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 36, 25, 0.72)';
    ctx.fill();

    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(watermarkText, pillX + padX, pillY + pillH / 2 + 0.5, pillW - padX * 2);
    ctx.restore();

    return canvas;
  };

  const preferWebp = supportsSafeCheckInWebp();
  const mimeType: 'image/webp' | 'image/jpeg' = preferWebp
    ? 'image/webp'
    : 'image/jpeg';
  const extension: 'webp' | 'jpg' = preferWebp ? 'webp' : 'jpg';

  const dimSteps = [SAFE_CHECKIN_SELFIE_MAX_DIM, 720];
  const qualitySteps = [0.82, 0.72, 0.62, 0.5];

  let bestBlob: Blob | null = null;
  let bestCanvas = renderWatermarkedCanvas(SAFE_CHECKIN_SELFIE_MAX_DIM);

  for (const dim of dimSteps) {
    const canvas =
      dim === SAFE_CHECKIN_SELFIE_MAX_DIM
        ? bestCanvas
        : renderWatermarkedCanvas(dim);
    for (const q of qualitySteps) {
      const candidate = await encodeCanvasToBlob(canvas, mimeType, q);
      if (!candidate) continue;
      bestBlob = candidate;
      bestCanvas = canvas;
      if (candidate.size <= SAFE_CHECKIN_SELFIE_MAX_BYTES) {
        const previewDataUrl = await blobToPreviewDataUrl(candidate);
        return {
          blob: candidate,
          previewDataUrl,
          mimeType,
          extension,
          width: canvas.width,
          height: canvas.height,
          bytes: candidate.size,
        };
      }
    }
  }

  const fallbackBlob =
    bestBlob ||
    (await encodeCanvasToBlob(bestCanvas, 'image/jpeg', 0.65));
  if (!fallbackBlob || fallbackBlob.size === 0) {
    throw new Error('Could not encode live camera snapshot.');
  }
  const finalMime: 'image/webp' | 'image/jpeg' =
    fallbackBlob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const finalExt: 'webp' | 'jpg' = finalMime === 'image/webp' ? 'webp' : 'jpg';
  const previewDataUrl = await blobToPreviewDataUrl(fallbackBlob);

  return {
    blob: fallbackBlob,
    previewDataUrl,
    mimeType: finalMime,
    extension: finalExt,
    width: bestCanvas.width,
    height: bestCanvas.height,
    bytes: fallbackBlob.size,
  };
}

export async function uploadSafeCheckInSelfie(
  userId: string,
  blob: Blob
): Promise<{ storagePath: string; signedUrl: string | null }> {
  const isWebp = (blob.type || '').toLowerCase().includes('webp');
  const ext = isWebp ? 'webp' : 'jpg';
  const contentType = isWebp ? 'image/webp' : 'image/jpeg';
  const rand = Math.random().toString(36).slice(2, 7);
  const storagePath = `${userId}/${Date.now()}-${rand}.${ext}`;

  const { error } = await supabase.storage
    .from(SAFE_CHECKIN_SELFIE_BUCKET)
    .upload(storagePath, blob, {
      contentType,
      cacheControl: '3600',
    });

  if (error) {
    throw new Error(
      `Live selfie upload failed (${error.message}). Please make sure the updated Safe Check-In SQL is applied.`
    );
  }

  const signedUrl = await resolveSafeCheckInSelfieSignedUrl(storagePath);
  return { storagePath, signedUrl };
}

export async function resolveSafeCheckInSelfieSignedUrl(
  selfiePath: string | null | undefined
): Promise<string | null> {
  if (!selfiePath || typeof selfiePath !== 'string') return null;
  const cleanPath = selfiePath.trim();
  if (!cleanPath) return null;
  try {
    const { data, error } = await supabase.storage
      .from(SAFE_CHECKIN_SELFIE_BUCKET)
      .createSignedUrl(cleanPath, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

export async function startHardwareSafeCheckIn(params: {
  sender: FamilyProfile;
  guardianIds: string[];
  durationMinutes: number | null;
  safeRadiusM: number;
  label?: string;
  selfieBlob?: Blob | null;
  mode?: 'checkin' | 'journey';
  destinationCoords?: SafeCheckOutDestinationCoords | null;
}): Promise<{
  ok: boolean;
  checkIn?: SafeCheckInRecord;
  error?: string;
  tableMissing?: boolean;
}> {
  const isJourney = params.mode === 'journey';
  const uniqueGuardians = Array.from(
    new Set(
      params.guardianIds.filter(
        (id) => Boolean(id) && id !== params.sender.id
      )
    )
  );

  if (uniqueGuardians.length === 0) {
    return {
      ok: false,
      error: 'Please select at least 1 Parent or Trusted Guardian first.',
    };
  }

  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation(),
    readDeviceBatterySnapshot(),
  ]);

  if (!gpsRes.location) {
    return {
      ok: false,
      error:
        gpsRes.error ||
        'Hardware GPS is required to lock your Safe Check-In. Please enable Location permission on your device and try again.',
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const minMinutes = isJourney ? 1 : SAFE_CHECKIN_MIN_HOURS * 60;
  const normalizedRequestedMinutes =
    typeof params.durationMinutes === 'number' &&
    Number.isFinite(params.durationMinutes) &&
    params.durationMinutes > 0
      ? Math.max(
          minMinutes,
          Math.min(
            SAFE_CHECKIN_MAX_UNLIMITED_MINUTES,
            Math.round(params.durationMinutes)
          )
        )
      : isJourney
        ? 30
        : null;

  const etaAtIso = isJourney
    ? new Date(
        nowMs + (normalizedRequestedMinutes ?? 30) * 60_000
      ).toISOString()
    : null;

  const effectiveExpiryMinutes = isJourney
    ? Math.min(
        SAFE_CHECKIN_MAX_UNLIMITED_MINUTES,
        (normalizedRequestedMinutes ?? 30) +
          SAFE_CHECKOUT_OVERDUE_GRACE_BUFFER_MINUTES
      )
    : (normalizedRequestedMinutes ?? SAFE_CHECKIN_MAX_UNLIMITED_MINUTES);

  const expiresAtIso = new Date(
    nowMs + effectiveExpiryMinutes * 60_000
  ).toISOString();
  const safeRadius = isJourney ? 1000 : params.safeRadiusM >= 250 ? 300 : 150;
  const hasValidDestPin =
    isJourney &&
    Boolean(params.destinationCoords) &&
    isValidLatitudeLongitude(
      params.destinationCoords?.lat,
      params.destinationCoords?.lng
    );
  const cleanDestPinLabel = hasValidDestPin
    ? params.destinationCoords?.label?.trim().slice(0, 90) || null
    : null;
  const rawCleanLabel =
    params.label?.trim().slice(0, 108) || cleanDestPinLabel || null;
  const storedLabel = isJourney
    ? rawCleanLabel
      ? `${SAFE_CHECKOUT_LABEL_PREFIX} ${rawCleanLabel}`.slice(0, 120)
      : SAFE_CHECKOUT_LABEL_PREFIX
    : params.label?.trim().slice(0, 120) || null;

  const initialBreadcrumb: SafeCheckInBreadcrumb = {
    lat: gpsRes.location.latitude,
    lng: gpsRes.location.longitude,
    acc: gpsRes.location.accuracyMeters,
    bat: battery.batteryLevel,
    dist_m: 0,
    ts: nowIso,
    ...(isJourney ? { mode: 'journey' as const, eta_at: etaAtIso } : {}),
    ...(hasValidDestPin
      ? {
          dest_lat: params.destinationCoords!.lat,
          dest_lng: params.destinationCoords!.lng,
          dest_label: cleanDestPinLabel || rawCleanLabel,
        }
      : {}),
  };

  // Upload optional live camera-only selfie AFTER hardware GPS locks
  let uploadedSelfiePath: string | null = null;
  let selfieCapturedAt: string | null = null;
  if (params.selfieBlob) {
    try {
      const uploaded = await uploadSafeCheckInSelfie(
        params.sender.id,
        params.selfieBlob
      );
      uploadedSelfiePath = uploaded.storagePath;
      selfieCapturedAt = nowIso;
    } catch (uploadErr) {
      return {
        ok: false,
        error:
          uploadErr instanceof Error
            ? uploadErr.message
            : 'Could not upload live selfie proof.',
      };
    }
  }

  // Mark any earlier active check-in by this sender as stopped so only one live anchor is active
  await supabase
    .from('safe_checkins')
    .update({
      status: 'stopped',
      stopped_at: nowIso,
    })
    .eq('sender_id', params.sender.id)
    .in('status', ['active', 'moved_alert']);

  const { data, error } = await supabase
    .from('safe_checkins')
    .insert({
      sender_id: params.sender.id,
      guardian_ids: uniqueGuardians,
      status: 'active',
      label: storedLabel,
      duration_minutes: normalizedRequestedMinutes,
      expires_at: expiresAtIso,
      safe_radius_m: safeRadius,
      anchor_lat: gpsRes.location.latitude,
      anchor_lng: gpsRes.location.longitude,
      anchor_accuracy_m: gpsRes.location.accuracyMeters,
      anchor_battery_level: battery.batteryLevel,
      anchor_captured_at: nowIso,
      current_lat: gpsRes.location.latitude,
      current_lng: gpsRes.location.longitude,
      current_accuracy_m: gpsRes.location.accuracyMeters,
      current_battery_level: battery.batteryLevel,
      distance_from_anchor_m: 0,
      last_ping_at: nowIso,
      movement_alert_triggered: false,
      breadcrumbs: [initialBreadcrumb],
      selfie_url: null,
      selfie_path: uploadedSelfiePath,
      selfie_captured_at: selfieCapturedAt,
    })
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      tableMissing: isSafeCheckInSchemaMissingError(error),
      error: error.message || 'Could not start Safe Check-In.',
    };
  }

  const created = data as SafeCheckInRecord;
  const batSuffix =
    typeof battery.batteryLevel === 'number'
      ? ` · Battery ${battery.batteryLevel}%`
      : '';
  const selfieSuffix = uploadedSelfiePath ? ' · Live Selfie Proof attached' : '';

  const appLogoAvatar = getAppNotificationIconUrl();
  if (isJourney) {
    const destLabel = rawCleanLabel || 'destination';
    const etaLabel = formatShortDurationLabel(normalizedRequestedMinutes ?? 30);
    const pinSuffix = hasValidDestPin ? ' · Target GPS pin locked' : '';
    await Promise.all(
      uniqueGuardians.map((guardianId) =>
        triggerServerPushNotification({
          receiverId: guardianId,
          senderId: params.sender.id,
          senderName: params.sender.full_name,
          senderAvatar: appLogoAvatar,
          title: `Fi Amanillah • ${params.sender.full_name} Started Journey`,
          body: `Left for ${destLabel} (ETA ${etaLabel})${pinSuffix}${batSuffix}${selfieSuffix}. Live 2-min GPS tracking active.`,
          eventType: 'safe_checkin',
          url: '/?openModal=safe-checkin&tab=family',
          alertId: created.id,
        })
      )
    );
  } else {
    const placeSuffix = rawCleanLabel ? ` at ${rawCleanLabel}` : '';
    await Promise.all(
      uniqueGuardians.map((guardianId) =>
        triggerServerPushNotification({
          receiverId: guardianId,
          senderId: params.sender.id,
          senderName: params.sender.full_name,
          senderAvatar: appLogoAvatar,
          title: `Fi Amanillah • ${params.sender.full_name} Reached Safe Spot`,
          body: `Alhamdulillah, hardware GPS locked${placeSuffix}${batSuffix}${selfieSuffix}. Live 2-min check active.`,
          eventType: 'safe_checkin',
          url: '/?openModal=safe-checkin&tab=family',
          alertId: created.id,
        })
      )
    );
  }

  return { ok: true, checkIn: created };
}

export async function sendSafeCheckInLivePing(
  session: SafeCheckInRecord,
  senderName: string
): Promise<{
  ok: boolean;
  checkIn?: SafeCheckInRecord;
  newlyMovedOutOfZone?: boolean;
  error?: string;
}> {
  if (!isSafeCheckInSessionActive(session)) {
    return { ok: false, error: 'Safe Check-In session is no longer active.' };
  }

  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation(),
    readDeviceBatterySnapshot(),
  ]);

  if (!gpsRes.location) {
    return {
      ok: false,
      error: gpsRes.error || 'Unable to acquire fresh hardware GPS ping.',
    };
  }

  const nowIso = new Date().toISOString();
  const distFromAnchor = haversineDistanceMeters(
    session.anchor_lat,
    session.anchor_lng,
    gpsRes.location.latitude,
    gpsRes.location.longitude
  );

  const meta = parseSafeCheckInSessionMeta(session);
  const existingCrumbs = Array.isArray(session.breadcrumbs)
    ? session.breadcrumbs
    : [];
  const liveDestDist = meta.hasDestinationPin
    ? haversineDistanceMeters(
        gpsRes.location.latitude,
        gpsRes.location.longitude,
        meta.destLat!,
        meta.destLng!
      )
    : null;
  const nextBreadcrumb: SafeCheckInBreadcrumb = {
    lat: gpsRes.location.latitude,
    lng: gpsRes.location.longitude,
    acc: gpsRes.location.accuracyMeters,
    bat: battery.batteryLevel,
    dist_m: distFromAnchor,
    ts: nowIso,
    ...(meta.isJourney
      ? {
          mode: 'journey' as const,
          eta_at: meta.etaAtIso,
          ...(meta.overdueAtIso ? { overdue_at: meta.overdueAtIso } : {}),
        }
      : {}),
    ...(meta.hasDestinationPin
      ? {
          dest_lat: meta.destLat,
          dest_lng: meta.destLng,
          dest_label: meta.destLabel,
          dest_dist_m: liveDestDist,
        }
      : {}),
  };
  const nextBreadcrumbs = [...existingCrumbs, nextBreadcrumb].slice(-60);

  const crossedSafeRadius = distFromAnchor > session.safe_radius_m;
  const newlyMoved = !session.movement_alert_triggered && crossedSafeRadius;

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      current_lat: gpsRes.location.latitude,
      current_lng: gpsRes.location.longitude,
      current_accuracy_m: gpsRes.location.accuracyMeters,
      current_battery_level: battery.batteryLevel,
      last_ping_at: nowIso,
      breadcrumbs: nextBreadcrumbs,
    })
    .eq('id', session.id)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not update 2-minute live location ping.',
    };
  }

  const updated = data as SafeCheckInRecord;
  if (
    !meta.isJourney &&
    (newlyMoved ||
      (!session.movement_alert_triggered && updated.movement_alert_triggered))
  ) {
    const labelHint = meta.displayLabel ? ` (${meta.displayLabel})` : '';
    const appLogoAvatar = getAppNotificationIconUrl();
    await Promise.all(
      updated.guardian_ids.map((guardianId) =>
        triggerServerPushNotification({
          receiverId: guardianId,
          senderId: session.sender_id,
          senderName,
          senderAvatar: appLogoAvatar,
          title: `Safe Check-In: ${senderName} Moved Location`,
          body: `${senderName} moved ${formatDistanceMeters(
            updated.distance_from_anchor_m
          )} from their Safe Spot${labelHint}. Check live location.`,
          eventType: 'safe_checkin',
          url: '/?openModal=safe-checkin&tab=family',
          alertId: updated.id,
          urgentAlarm: true,
        })
      )
    );
  }

  return {
    ok: true,
    checkIn: updated,
    newlyMovedOutOfZone:
      !meta.isJourney &&
      (newlyMoved ||
        (!session.movement_alert_triggered && updated.movement_alert_triggered)),
  };
}

export async function sendGuardianSafetyPrompt(params: {
  checkInId: string;
  guardianId: string;
  guardianName: string;
  senderId: string;
  message?: string;
}): Promise<{ ok: boolean; checkIn?: SafeCheckInRecord; error?: string }> {
  const nowIso = new Date().toISOString();
  const promptText =
    params.message?.trim().slice(0, 200) ||
    'Assalamualaikum — Are you safe? Please tap "Alhamdulillah, I\'m Safe".';

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      safety_prompt_by: params.guardianId,
      safety_prompt_at: nowIso,
      safety_prompt_message: promptText,
    })
    .eq('id', params.checkInId)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not send safety check-in question.',
    };
  }

  await triggerServerPushNotification({
    receiverId: params.senderId,
    senderId: params.guardianId,
    senderName: params.guardianName,
    title: 'Assalamualaikum — Are You Safe?',
    body: `${params.guardianName} asked: "${promptText}"`,
    eventType: 'safe_checkin',
    url: '/?openModal=safe-checkin&tab=mine',
    alertId: params.checkInId,
  });

  return { ok: true, checkIn: data as SafeCheckInRecord };
}

export async function respondIAmSafeWithFreshGps(params: {
  checkIn: SafeCheckInRecord;
  senderName: string;
}): Promise<{ ok: boolean; checkIn?: SafeCheckInRecord; error?: string }> {
  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation(),
    readDeviceBatterySnapshot(),
  ]);

  const nowIso = new Date().toISOString();
  const lat = gpsRes.location?.latitude ?? params.checkIn.current_lat;
  const lng = gpsRes.location?.longitude ?? params.checkIn.current_lng;
  const acc = gpsRes.location?.accuracyMeters ?? params.checkIn.current_accuracy_m;
  const bat = battery.batteryLevel ?? params.checkIn.current_battery_level;
  const distFromAnchor = haversineDistanceMeters(
    params.checkIn.anchor_lat,
    params.checkIn.anchor_lng,
    lat,
    lng
  );

  const meta = parseSafeCheckInSessionMeta(params.checkIn);
  const existingCrumbs = Array.isArray(params.checkIn.breadcrumbs)
    ? params.checkIn.breadcrumbs
    : [];
  const freshCrumb: SafeCheckInBreadcrumb = {
    lat,
    lng,
    acc,
    bat,
    dist_m: distFromAnchor,
    ts: nowIso,
    ...(meta.isJourney
      ? {
          mode: 'journey' as const,
          eta_at: meta.etaAtIso,
          ...(meta.overdueAtIso ? { overdue_at: meta.overdueAtIso } : {}),
        }
      : {}),
    ...(meta.hasDestinationPin
      ? {
          dest_lat: meta.destLat,
          dest_lng: meta.destLng,
          dest_label: meta.destLabel,
          dest_dist_m: haversineDistanceMeters(
            lat,
            lng,
            meta.destLat!,
            meta.destLng!
          ),
        }
      : {}),
  };

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      current_lat: lat,
      current_lng: lng,
      current_accuracy_m: acc,
      current_battery_level: bat,
      last_ping_at: nowIso,
      safety_confirmed_at: nowIso,
      breadcrumbs: [...existingCrumbs, freshCrumb].slice(-60),
    })
    .eq('id', params.checkIn.id)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not confirm your safety status.',
    };
  }

  const updated = data as SafeCheckInRecord;
  const appLogoAvatar = getAppNotificationIconUrl();
  await Promise.all(
    updated.guardian_ids.map((guardianId) =>
      triggerServerPushNotification({
        receiverId: guardianId,
        senderId: updated.sender_id,
        senderName: params.senderName,
        senderAvatar: appLogoAvatar,
        title: `Alhamdulillah • ${params.senderName} Is Safe`,
        body: `${params.senderName} tapped "I'm Safe" with a fresh hardware GPS check.`,
        eventType: 'safe_checkin',
        url: '/?openModal=safe-checkin&tab=family',
        alertId: updated.id,
      })
    )
  );

  return { ok: true, checkIn: updated };
}

export async function attachSafeCheckInLiveSelfieWithGps(params: {
  checkIn: SafeCheckInRecord;
  senderName: string;
  selfieBlob: Blob;
}): Promise<{ ok: boolean; checkIn?: SafeCheckInRecord; error?: string }> {
  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation(),
    readDeviceBatterySnapshot(),
  ]);

  let uploadedPath: string;
  try {
    const uploaded = await uploadSafeCheckInSelfie(
      params.checkIn.sender_id,
      params.selfieBlob
    );
    uploadedPath = uploaded.storagePath;
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Could not upload live selfie proof.',
    };
  }

  const nowIso = new Date().toISOString();
  const lat = gpsRes.location?.latitude ?? params.checkIn.current_lat;
  const lng = gpsRes.location?.longitude ?? params.checkIn.current_lng;
  const acc = gpsRes.location?.accuracyMeters ?? params.checkIn.current_accuracy_m;
  const bat = battery.batteryLevel ?? params.checkIn.current_battery_level;
  const distFromAnchor = haversineDistanceMeters(
    params.checkIn.anchor_lat,
    params.checkIn.anchor_lng,
    lat,
    lng
  );

  const meta = parseSafeCheckInSessionMeta(params.checkIn);
  const existingCrumbs = Array.isArray(params.checkIn.breadcrumbs)
    ? params.checkIn.breadcrumbs
    : [];
  const freshCrumb: SafeCheckInBreadcrumb = {
    lat,
    lng,
    acc,
    bat,
    dist_m: distFromAnchor,
    ts: nowIso,
    ...(meta.isJourney
      ? {
          mode: 'journey' as const,
          eta_at: meta.etaAtIso,
          ...(meta.overdueAtIso ? { overdue_at: meta.overdueAtIso } : {}),
        }
      : {}),
    ...(meta.hasDestinationPin
      ? {
          dest_lat: meta.destLat,
          dest_lng: meta.destLng,
          dest_label: meta.destLabel,
          dest_dist_m: haversineDistanceMeters(
            lat,
            lng,
            meta.destLat!,
            meta.destLng!
          ),
        }
      : {}),
  };

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      current_lat: lat,
      current_lng: lng,
      current_accuracy_m: acc,
      current_battery_level: bat,
      last_ping_at: nowIso,
      safety_confirmed_at: nowIso,
      selfie_url: null,
      selfie_path: uploadedPath,
      selfie_captured_at: nowIso,
      breadcrumbs: [...existingCrumbs, freshCrumb].slice(-60),
    })
    .eq('id', params.checkIn.id)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not save live selfie proof.',
    };
  }

  const updated = data as SafeCheckInRecord;
  const appLogoAvatar = getAppNotificationIconUrl();
  await Promise.all(
    updated.guardian_ids.map((guardianId) =>
      triggerServerPushNotification({
        receiverId: guardianId,
        senderId: updated.sender_id,
        senderName: params.senderName,
        senderAvatar: appLogoAvatar,
        title: `Fi Amanillah • ${params.senderName} Sent Live Selfie + GPS`,
        body: `${params.senderName} shared a watermarked live camera selfie & fresh hardware GPS proof.`,
        eventType: 'safe_checkin',
        url: '/?openModal=safe-checkin&tab=family',
        alertId: updated.id,
      })
    )
  );

  return { ok: true, checkIn: updated };
}

export async function triggerJourneyOverdueAlert(
  session: SafeCheckInRecord,
  senderName: string
): Promise<{
  ok: boolean;
  checkIn?: SafeCheckInRecord;
  wrongPlaceAlert?: boolean;
  destDistM?: number | null;
  error?: string;
}> {
  const meta = parseSafeCheckInSessionMeta(session);
  if (!meta.isJourney || !isSafeCheckInSessionActive(session)) {
    return { ok: false, error: 'Journey session is not active.' };
  }

  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation().catch(() => ({ location: null, error: null })),
    readDeviceBatterySnapshot().catch(() => ({ batteryLevel: null })),
  ]);

  const nowIso = new Date().toISOString();
  const lat = gpsRes.location?.latitude ?? session.current_lat;
  const lng = gpsRes.location?.longitude ?? session.current_lng;
  const acc = gpsRes.location?.accuracyMeters ?? session.current_accuracy_m;
  const bat = battery.batteryLevel ?? session.current_battery_level;
  const distFromAnchor = haversineDistanceMeters(
    session.anchor_lat,
    session.anchor_lng,
    lat,
    lng
  );
  const destDistM = meta.hasDestinationPin
    ? haversineDistanceMeters(lat, lng, meta.destLat!, meta.destLng!)
    : null;
  const withinDestRadius =
    destDistM !== null ? destDistM <= DESTINATION_VERIFIED_RADIUS_M : null;
  const wrongPlaceAlert = Boolean(
    meta.hasDestinationPin &&
      destDistM !== null &&
      destDistM > DESTINATION_VERIFIED_RADIUS_M
  );

  const existingCrumbs = Array.isArray(session.breadcrumbs)
    ? session.breadcrumbs
    : [];
  const overdueCrumb: SafeCheckInBreadcrumb = {
    lat,
    lng,
    acc,
    bat,
    dist_m: distFromAnchor,
    ts: nowIso,
    mode: 'journey',
    eta_at: meta.etaAtIso,
    overdue_at: meta.overdueAtIso || nowIso,
    ...(meta.hasDestinationPin
      ? {
          dest_lat: meta.destLat,
          dest_lng: meta.destLng,
          dest_label: meta.destLabel,
          dest_dist_m: destDistM,
          dest_verified: withinDestRadius,
        }
      : {}),
  };

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      current_lat: lat,
      current_lng: lng,
      current_accuracy_m: acc,
      current_battery_level: bat,
      last_ping_at: nowIso,
      movement_alert_triggered: true,
      movement_alert_at: session.movement_alert_at || nowIso,
      breadcrumbs: [...existingCrumbs, overdueCrumb].slice(-60),
    })
    .eq('id', session.id)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not trigger Journey Overdue Alert.',
    };
  }

  const updated = data as SafeCheckInRecord;
  const destLabelText =
    meta.destLabel || meta.displayLabel || 'Selected Destination';
  const destSuffix = meta.displayLabel ? ` to ${meta.displayLabel}` : '';
  const batSuffix = typeof bat === 'number' ? ` · Battery ${bat}%` : '';
  const livePinUrl = buildGoogleMapsPinUrl(lat, lng);
  const appLogoAvatar = getAppNotificationIconUrl();

  const alertTitle = wrongPlaceAlert
    ? `🚨 Did Not Reach Destination: ${senderName}`
    : `🚨 Journey Overdue: ${senderName}`;
  const alertBody = wrongPlaceAlert
    ? `Did Not Reach Selected Destination (${destLabelText}) — Current Live GPS Attached (${formatDistanceMeters(
        destDistM
      )} away${batSuffix}). Pin: ${livePinUrl || 'Open app'}`
    : `${senderName} did NOT confirm arrival${destSuffix} before ETA! Check latest hardware GPS immediately${batSuffix}${
        livePinUrl ? ` · Pin: ${livePinUrl}` : ''
      }.`;

  await Promise.all(
    updated.guardian_ids.map((guardianId) =>
      triggerServerPushNotification({
        receiverId: guardianId,
        senderId: updated.sender_id,
        senderName,
        senderAvatar: appLogoAvatar,
        title: alertTitle,
        body: alertBody,
        eventType: 'safe_checkin',
        url: '/?openModal=safe-checkin&tab=family',
        alertId: updated.id,
        urgentAlarm: true,
      })
    )
  );

  return { ok: true, checkIn: updated, wrongPlaceAlert, destDistM };
}

export async function completeSafeCheckOutJourney(
  session: SafeCheckInRecord,
  senderName: string
): Promise<{
  ok: boolean;
  checkIn?: SafeCheckInRecord;
  destVerified?: boolean | null;
  destDistM?: number | null;
  error?: string;
}> {
  const meta = parseSafeCheckInSessionMeta(session);
  const [gpsRes, battery] = await Promise.all([
    captureCurrentGpsLocation().catch(() => ({ location: null, error: null })),
    readDeviceBatterySnapshot().catch(() => ({ batteryLevel: null })),
  ]);

  const nowIso = new Date().toISOString();
  const lat = gpsRes.location?.latitude ?? session.current_lat;
  const lng = gpsRes.location?.longitude ?? session.current_lng;
  const acc = gpsRes.location?.accuracyMeters ?? session.current_accuracy_m;
  const bat = battery.batteryLevel ?? session.current_battery_level;
  const distFromAnchor = haversineDistanceMeters(
    session.anchor_lat,
    session.anchor_lng,
    lat,
    lng
  );
  const destDistM = meta.hasDestinationPin
    ? haversineDistanceMeters(lat, lng, meta.destLat!, meta.destLng!)
    : null;
  const destVerified =
    destDistM !== null ? destDistM <= DESTINATION_VERIFIED_RADIUS_M : null;

  const existingCrumbs = Array.isArray(session.breadcrumbs)
    ? session.breadcrumbs
    : [];
  const arrivalCrumb: SafeCheckInBreadcrumb = {
    lat,
    lng,
    acc,
    bat,
    dist_m: distFromAnchor,
    ts: nowIso,
    mode: 'journey',
    eta_at: meta.etaAtIso,
    ...(meta.overdueAtIso ? { overdue_at: meta.overdueAtIso } : {}),
    completed_at: nowIso,
    ...(meta.hasDestinationPin
      ? {
          dest_lat: meta.destLat,
          dest_lng: meta.destLng,
          dest_label: meta.destLabel,
          dest_dist_m: destDistM,
          dest_verified: destVerified,
        }
      : {}),
  };

  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      status: 'stopped',
      stopped_at: nowIso,
      current_lat: lat,
      current_lng: lng,
      current_accuracy_m: acc,
      current_battery_level: bat,
      last_ping_at: nowIso,
      safety_confirmed_at: nowIso,
      breadcrumbs: [...existingCrumbs, arrivalCrumb].slice(-60),
    })
    .eq('id', session.id)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not complete Check-Out journey.',
    };
  }

  const updated = data as SafeCheckInRecord;
  const destLabelText =
    meta.destLabel || meta.displayLabel || 'selected destination';
  const destSuffix = meta.displayLabel ? ` at ${meta.displayLabel}` : '';
  const livePinUrl = buildGoogleMapsPinUrl(lat, lng);
  const appLogoAvatar = getAppNotificationIconUrl();

  const notifTitle =
    destVerified === true
      ? `✅ Verified Arrival at Destination: ${senderName}`
      : destVerified === false
        ? `⚠️ Arrival Outside Destination Pin: ${senderName}`
        : `Alhamdulillah • ${senderName} Reached Destination`;

  const notifBody =
    destVerified === true
      ? `Alhamdulillah, ${senderName} confirmed Verified Arrival at Destination (${destLabelText}, ${formatDistanceMeters(
          destDistM
        )} from GPS pin).`
      : destVerified === false
        ? `${senderName} ended Check-Out ${formatDistanceMeters(
            destDistM
          )} away from ${destLabelText}. Live GPS attached${
            livePinUrl ? `: ${livePinUrl}` : '.'
          }`
        : `${senderName} safely reached destination${destSuffix} and completed Check-Out.`;

  await Promise.all(
    updated.guardian_ids.map((guardianId) =>
      triggerServerPushNotification({
        receiverId: guardianId,
        senderId: updated.sender_id,
        senderName,
        senderAvatar: appLogoAvatar,
        title: notifTitle,
        body: notifBody,
        eventType: 'safe_checkin',
        url: '/?openModal=safe-checkin&tab=family',
        alertId: updated.id,
      })
    )
  );

  return { ok: true, checkIn: updated, destVerified, destDistM };
}

export async function stopSafeCheckInSession(
  checkInId: string
): Promise<{ ok: boolean; checkIn?: SafeCheckInRecord; error?: string }> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('safe_checkins')
    .update({
      status: 'stopped',
      stopped_at: nowIso,
    })
    .eq('id', checkInId)
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Could not stop Safe Check-In.',
    };
  }

  return { ok: true, checkIn: data as SafeCheckInRecord };
}

export async function cleanupExpiredSafeCheckIns(): Promise<{
  deletedCount: number;
  error: string | null;
}> {
  try {
    const { data, error } = await supabase.rpc(
      'cleanup_expired_safe_checkins'
    );
    if (error) {
      if (isSafeCheckInSchemaMissingError(error)) {
        return { deletedCount: 0, error: null };
      }
      return { deletedCount: 0, error: error.message || null };
    }
    return {
      deletedCount: typeof data === 'number' ? data : 0,
      error: null,
    };
  } catch {
    return { deletedCount: 0, error: null };
  }
}
