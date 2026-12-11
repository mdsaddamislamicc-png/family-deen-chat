import { Geolocation as CapacitorGeolocation } from '@capacitor/geolocation';
import { isNativeAndroidApk } from './capacitorBridge';
import { haversineDistanceMeters } from './safeCheckIn';

export type LiveLocationDurationMode = '15m' | '1h' | 'until_stopped';

export type LiveLocationStatus = 'live' | 'stopped' | 'expired';

export interface LiveLocationPeerPin {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  lat: number;
  lng: number;
  acc: number | null;
  speedMps: number | null;
  heading?: number | null;
  updatedAt: string;
  trail: [number, number][];
}

export interface LiveLocationPayload {
  v: 1;
  id: string;
  status: LiveLocationStatus;
  durationMode: LiveLocationDurationMode;
  senderName?: string;
  senderAvatarUrl?: string | null;
  startedAt: string;
  expiresAt: string;
  stoppedAt?: string | null;
  lat: number;
  lng: number;
  acc: number | null;
  speedMps: number | null;
  heading: number | null;
  updatedAt: string;
  distanceM: number;
  trail: [number, number][];
  peer?: LiveLocationPeerPin | null;
}

export interface ParsedLiveLocationMarker {
  isLiveLocation: boolean;
  payload: LiveLocationPayload | null;
  caption: string;
}

export const LIVE_LOCATION_UNTIL_STOPPED_CAP_MINUTES = 480; // 8-hour safety cap
const LIVE_LOC_MARKER_PREFIX = '[LIVE_LOC:';
const LIVE_LOC_MARKER_REGEX = /^\[LIVE_LOC:(\{[\s\S]*\})\](?:\r?\n+([\s\S]*))?$/;
const MAX_SENDER_TRAIL_POINTS = 45;
const MAX_PEER_TRAIL_POINTS = 40;
const MIN_TRAIL_STEP_METERS = 8;
const MIN_FLUSH_MOVE_METERS = 5;
const MIN_FLUSH_INTERVAL_MS = 4500;
const MAX_IDLE_FLUSH_INTERVAL_MS = 10_000;

function roundCoord(val: number): number {
  return Math.round(val * 1_000_000) / 1_000_000;
}

function isValidCoordPair(lat: unknown, lng: unknown): boolean {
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

function sanitizeOptionalAvatarUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.length > 350) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function sanitizeOptionalName(name: string | null | undefined): string | undefined {
  if (!name || typeof name !== 'string') return undefined;
  const trimmed = name.trim().slice(0, 60);
  return trimmed || undefined;
}

function sanitizeTrail(
  rawTrail: unknown,
  fallbackLat: number,
  fallbackLng: number,
  maxPoints: number
): [number, number][] {
  const list = Array.isArray(rawTrail)
    ? rawTrail
        .filter(
          (pt): pt is [number, number] =>
            Array.isArray(pt) &&
            pt.length >= 2 &&
            isValidCoordPair(pt[0], pt[1])
        )
        .slice(-maxPoints)
        .map(([a, b]): [number, number] => [roundCoord(a), roundCoord(b)])
    : [];
  if (list.length === 0) {
    list.push([roundCoord(fallbackLat), roundCoord(fallbackLng)]);
  }
  return list;
}

export function sanitizeLiveLocationPeerPin(
  raw: unknown
): LiveLocationPeerPin | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<LiveLocationPeerPin>;
  if (
    typeof obj.userId !== 'string' ||
    !obj.userId.trim() ||
    !isValidCoordPair(obj.lat, obj.lng)
  ) {
    return null;
  }
  const lat = roundCoord(Number(obj.lat));
  const lng = roundCoord(Number(obj.lng));
  return {
    userId: obj.userId.trim(),
    name: sanitizeOptionalName(obj.name) || 'Family Member',
    ...(sanitizeOptionalAvatarUrl(obj.avatarUrl)
      ? { avatarUrl: sanitizeOptionalAvatarUrl(obj.avatarUrl) }
      : {}),
    lat,
    lng,
    acc:
      typeof obj.acc === 'number' && Number.isFinite(obj.acc)
        ? Math.max(1, Math.round(obj.acc))
        : null,
    speedMps:
      typeof obj.speedMps === 'number' &&
      Number.isFinite(obj.speedMps) &&
      obj.speedMps >= 0
        ? Math.round(obj.speedMps * 10) / 10
        : null,
    ...(typeof obj.heading === 'number' &&
    Number.isFinite(obj.heading) &&
    obj.heading >= 0 &&
    obj.heading <= 360
      ? { heading: Math.round(obj.heading) }
      : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
    trail: sanitizeTrail(obj.trail, lat, lng, MAX_PEER_TRAIL_POINTS),
  };
}

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getLiveLocationDurationMinutes(
  mode: LiveLocationDurationMode
): number {
  if (mode === '15m') return 15;
  if (mode === '1h') return 60;
  return LIVE_LOCATION_UNTIL_STOPPED_CAP_MINUTES;
}

export function createInitialLiveLocationPayload(params: {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  durationMode: LiveLocationDurationMode;
  senderName?: string | null;
  senderAvatarUrl?: string | null;
  speedMps?: number | null;
  heading?: number | null;
  peer?: LiveLocationPeerPin | null;
}): LiveLocationPayload {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationMinutes = getLiveLocationDurationMinutes(params.durationMode);
  const expiresAtIso = new Date(nowMs + durationMinutes * 60_000).toISOString();
  const lat = roundCoord(params.lat);
  const lng = roundCoord(params.lng);
  const cleanName = sanitizeOptionalName(params.senderName);
  const cleanAvatar = sanitizeOptionalAvatarUrl(params.senderAvatarUrl);
  const cleanPeer = sanitizeLiveLocationPeerPin(params.peer);

  return {
    v: 1,
    id: generateSessionId(),
    status: 'live',
    durationMode: params.durationMode,
    ...(cleanName ? { senderName: cleanName } : {}),
    ...(cleanAvatar ? { senderAvatarUrl: cleanAvatar } : {}),
    startedAt: nowIso,
    expiresAt: expiresAtIso,
    stoppedAt: null,
    lat,
    lng,
    acc:
      typeof params.accuracyMeters === 'number' &&
      Number.isFinite(params.accuracyMeters)
        ? Math.max(1, Math.round(params.accuracyMeters))
        : null,
    speedMps:
      typeof params.speedMps === 'number' &&
      Number.isFinite(params.speedMps) &&
      params.speedMps >= 0
        ? Math.round(params.speedMps * 10) / 10
        : 0,
    heading:
      typeof params.heading === 'number' &&
      Number.isFinite(params.heading) &&
      params.heading >= 0 &&
      params.heading <= 360
        ? Math.round(params.heading)
        : null,
    updatedAt: nowIso,
    distanceM: 0,
    trail: [[lat, lng]],
    ...(cleanPeer ? { peer: cleanPeer } : {}),
  };
}

export function buildLiveLocationMarker(payload: LiveLocationPayload): string {
  const cleanName = sanitizeOptionalName(payload.senderName);
  const cleanAvatar = sanitizeOptionalAvatarUrl(payload.senderAvatarUrl);
  const cleanPeer = sanitizeLiveLocationPeerPin(payload.peer);

  const compact: LiveLocationPayload = {
    v: 1,
    id: payload.id,
    status: payload.status,
    durationMode: payload.durationMode || '15m',
    ...(cleanName ? { senderName: cleanName } : {}),
    ...(cleanAvatar ? { senderAvatarUrl: cleanAvatar } : {}),
    startedAt: payload.startedAt,
    expiresAt: payload.expiresAt,
    ...(payload.stoppedAt ? { stoppedAt: payload.stoppedAt } : {}),
    lat: roundCoord(payload.lat),
    lng: roundCoord(payload.lng),
    acc:
      typeof payload.acc === 'number' && Number.isFinite(payload.acc)
        ? Math.max(1, Math.round(payload.acc))
        : null,
    speedMps:
      typeof payload.speedMps === 'number' &&
      Number.isFinite(payload.speedMps) &&
      payload.speedMps >= 0
        ? Math.round(payload.speedMps * 10) / 10
        : null,
    heading:
      typeof payload.heading === 'number' &&
      Number.isFinite(payload.heading) &&
      payload.heading >= 0 &&
      payload.heading <= 360
        ? Math.round(payload.heading)
        : null,
    updatedAt: payload.updatedAt,
    distanceM: Math.max(0, Math.round(payload.distanceM || 0)),
    trail: sanitizeTrail(
      payload.trail,
      payload.lat,
      payload.lng,
      MAX_SENDER_TRAIL_POINTS
    ),
    ...(cleanPeer ? { peer: cleanPeer } : {}),
  };

  return `${LIVE_LOC_MARKER_PREFIX}${JSON.stringify(compact)}]`;
}

export function parseLiveLocationMarker(
  body: string | null | undefined
): ParsedLiveLocationMarker {
  if (!body || typeof body !== 'string') {
    return { isLiveLocation: false, payload: null, caption: body || '' };
  }
  const trimmed = body.trim();
  if (!trimmed.startsWith(LIVE_LOC_MARKER_PREFIX)) {
    return { isLiveLocation: false, payload: null, caption: body };
  }
  const match = LIVE_LOC_MARKER_REGEX.exec(trimmed);
  if (!match) {
    return { isLiveLocation: false, payload: null, caption: body };
  }

  try {
    const parsed = JSON.parse(match[1]) as Partial<LiveLocationPayload>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.id !== 'string' ||
      !isValidCoordPair(parsed.lat, parsed.lng)
    ) {
      return { isLiveLocation: false, payload: null, caption: body };
    }

    const lat = Number(parsed.lat);
    const lng = Number(parsed.lng);
    const status: LiveLocationStatus =
      parsed.status === 'stopped' || parsed.status === 'expired'
        ? parsed.status
        : 'live';
    const durationMode: LiveLocationDurationMode =
      parsed.durationMode === '1h' || parsed.durationMode === 'until_stopped'
        ? parsed.durationMode
        : '15m';

    const cleanName = sanitizeOptionalName(parsed.senderName);
    const cleanAvatar = sanitizeOptionalAvatarUrl(parsed.senderAvatarUrl);
    const cleanPeer = sanitizeLiveLocationPeerPin(parsed.peer);

    const payload: LiveLocationPayload = {
      v: 1,
      id: parsed.id,
      status,
      durationMode,
      ...(cleanName ? { senderName: cleanName } : {}),
      ...(cleanAvatar ? { senderAvatarUrl: cleanAvatar } : {}),
      startedAt:
        typeof parsed.startedAt === 'string' && parsed.startedAt
          ? parsed.startedAt
          : new Date().toISOString(),
      expiresAt:
        typeof parsed.expiresAt === 'string' && parsed.expiresAt
          ? parsed.expiresAt
          : new Date(Date.now() + 15 * 60_000).toISOString(),
      stoppedAt: typeof parsed.stoppedAt === 'string' ? parsed.stoppedAt : null,
      lat,
      lng,
      acc:
        typeof parsed.acc === 'number' && Number.isFinite(parsed.acc)
          ? Math.max(1, Math.round(parsed.acc))
          : null,
      speedMps:
        typeof parsed.speedMps === 'number' &&
        Number.isFinite(parsed.speedMps) &&
        parsed.speedMps >= 0
          ? parsed.speedMps
          : null,
      heading:
        typeof parsed.heading === 'number' &&
        Number.isFinite(parsed.heading) &&
        parsed.heading >= 0 &&
        parsed.heading <= 360
          ? parsed.heading
          : null,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
      distanceM:
        typeof parsed.distanceM === 'number' &&
        Number.isFinite(parsed.distanceM) &&
        parsed.distanceM >= 0
          ? Math.round(parsed.distanceM)
          : 0,
      trail: sanitizeTrail(parsed.trail, lat, lng, MAX_SENDER_TRAIL_POINTS),
      peer: cleanPeer,
    };

    return {
      isLiveLocation: true,
      payload,
      caption: (match[2] || '').trim(),
    };
  } catch {
    return { isLiveLocation: false, payload: null, caption: body };
  }
}

export function isLiveLocationPayloadActive(
  payload: LiveLocationPayload | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!payload || payload.status !== 'live') return false;
  const expiresMs = new Date(payload.expiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs > nowMs;
}

export function formatLiveLocationRemaining(
  payload: LiveLocationPayload,
  nowMs = Date.now()
): string {
  if (payload.status !== 'live') {
    return 'Live Location Ended';
  }
  const expiresMs = new Date(payload.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return 'Live Location Ended';
  }
  if (payload.durationMode === 'until_stopped') {
    const remainingMin = Math.max(1, Math.ceil((expiresMs - nowMs) / 60_000));
    if (remainingMin > 60) {
      return 'Until Stopped';
    }
  }
  const totalSec = Math.max(0, Math.floor((expiresMs - nowMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m left`;
  }
  if (mins >= 1) {
    return `${mins}m ${secs.toString().padStart(2, '0')}s left`;
  }
  return `${secs}s left`;
}

export function formatLiveLocationSpeed(speedMps: number | null | undefined): string {
  if (
    typeof speedMps !== 'number' ||
    !Number.isFinite(speedMps) ||
    speedMps < 0.7
  ) {
    return 'Stationary';
  }
  const kmh = Math.round(speedMps * 3.6);
  if (kmh < 2) return 'Stationary';
  return `${kmh} km/h`;
}

export function formatLiveLocationDistance(distanceM: number | null | undefined): string {
  if (typeof distanceM !== 'number' || !Number.isFinite(distanceM) || distanceM <= 0) {
    return '0 m';
  }
  const rounded = Math.round(distanceM);
  if (rounded < 1000) {
    return `${rounded} m`;
  }
  return `${(rounded / 1000).toFixed(rounded >= 10_000 ? 1 : 2)} km`;
}

export function calculateParticipantsDistanceMeters(
  senderLat: number,
  senderLng: number,
  peerLat: number,
  peerLng: number
): number {
  return haversineDistanceMeters(senderLat, senderLng, peerLat, peerLng);
}

export function formatDualSeparationPill(
  senderName: string,
  peerName: string,
  distanceMeters: number
): { text: string; nearby: boolean } {
  const sName = senderName.trim() || 'Sender';
  const pName = peerName.trim() || 'Member';
  if (distanceMeters < 30) {
    return {
      text: `${sName} ↔ ${pName} · Arriving nearby`,
      nearby: true,
    };
  }
  return {
    text: `${sName} ↔ ${pName} · ${formatLiveLocationDistance(distanceMeters)} apart`,
    nearby: false,
  };
}

export interface LiveLocationWatchController {
  stop: (reason?: 'stopped' | 'expired') => Promise<LiveLocationPayload>;
  setPeerPin: (
    peer: LiveLocationPeerPin | null,
    flushImmediately?: boolean
  ) => void;
  getLatestPayload: () => LiveLocationPayload;
}

export function startLiveLocationWatch(params: {
  initialPayload: LiveLocationPayload;
  onFlush: (
    nextPayload: LiveLocationPayload,
    markerContent: string
  ) => Promise<void> | void;
  onLocalUpdate?: (
    nextPayload: LiveLocationPayload,
    markerContent: string
  ) => void;
  onEnded?: (
    finalPayload: LiveLocationPayload,
    reason: 'stopped' | 'expired'
  ) => void;
}): LiveLocationWatchController {
  let latest: LiveLocationPayload = {
    ...params.initialPayload,
    trail: [...params.initialPayload.trail],
    peer: params.initialPayload.peer
      ? {
          ...params.initialPayload.peer,
          trail: [...params.initialPayload.peer.trail],
        }
      : null,
  };
  let stopped = false;
  let lastFlushMs = Date.now();
  let lastFlushedLat = latest.lat;
  let lastFlushedLng = latest.lng;
  let lastFixMs = Date.now();
  let lastFixLat = latest.lat;
  let lastFixLng = latest.lng;
  let nativeWatchId: string | null = null;
  let webWatchId: number | null = null;
  let expiryTimerId: number | null = null;
  let flushInFlight = false;

  const clearWatches = () => {
    if (expiryTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(expiryTimerId);
      expiryTimerId = null;
    }
    if (nativeWatchId !== null) {
      const idToClear = nativeWatchId;
      nativeWatchId = null;
      void CapacitorGeolocation.clearWatch({ id: idToClear }).catch(
        () => undefined
      );
    }
    if (
      webWatchId !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(webWatchId);
      webWatchId = null;
    }
  };

  const flushPayload = async (
    payloadToFlush: LiveLocationPayload,
    force = false
  ) => {
    if (flushInFlight && !force) return;
    flushInFlight = true;
    const marker = buildLiveLocationMarker(payloadToFlush);
    try {
      params.onLocalUpdate?.(payloadToFlush, marker);
      await params.onFlush(payloadToFlush, marker);
      lastFlushMs = Date.now();
      lastFlushedLat = payloadToFlush.lat;
      lastFlushedLng = payloadToFlush.lng;
    } catch {
      // Non-fatal transient network failure; next fix will retry
    } finally {
      flushInFlight = false;
    }
  };

  const handleGpsFix = (coords: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    speed?: number | null;
    heading?: number | null;
  }) => {
    if (stopped) return;
    const nowMs = Date.now();
    const expiresMs = new Date(latest.expiresAt).getTime();
    if (Number.isFinite(expiresMs) && nowMs >= expiresMs) {
      void stop('expired');
      return;
    }

    if (!isValidCoordPair(coords.latitude, coords.longitude)) return;

    const nextLat = roundCoord(coords.latitude);
    const nextLng = roundCoord(coords.longitude);
    const acc =
      typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
        ? Math.max(1, Math.round(coords.accuracy))
        : latest.acc;

    if (acc !== null && acc > 250 && latest.acc !== null && latest.acc <= 80) {
      return;
    }

    const stepMeters = haversineDistanceMeters(
      lastFixLat,
      lastFixLng,
      nextLat,
      nextLng
    );
    const elapsedSec = Math.max(0.5, (nowMs - lastFixMs) / 1000);

    const addedDistance = stepMeters >= 3 && stepMeters <= 2500 ? stepMeters : 0;
    const nextDistanceM = latest.distanceM + addedDistance;

    let nextSpeedMps: number | null =
      typeof coords.speed === 'number' &&
      Number.isFinite(coords.speed) &&
      coords.speed >= 0
        ? Math.round(coords.speed * 10) / 10
        : null;
    if (nextSpeedMps === null) {
      if (stepMeters >= 4 && elapsedSec >= 1) {
        const computed = stepMeters / elapsedSec;
        nextSpeedMps =
          computed <= 65 ? Math.round(computed * 10) / 10 : latest.speedMps;
      } else {
        nextSpeedMps = 0;
      }
    }

    const nextHeading =
      typeof coords.heading === 'number' &&
      Number.isFinite(coords.heading) &&
      coords.heading >= 0 &&
      coords.heading <= 360
        ? Math.round(coords.heading)
        : latest.heading;

    const nextTrail: [number, number][] = [...latest.trail];
    const lastTrailPt = nextTrail[nextTrail.length - 1];
    const distFromLastTrail = lastTrailPt
      ? haversineDistanceMeters(lastTrailPt[0], lastTrailPt[1], nextLat, nextLng)
      : MIN_TRAIL_STEP_METERS;
    if (distFromLastTrail >= MIN_TRAIL_STEP_METERS) {
      nextTrail.push([nextLat, nextLng]);
      if (nextTrail.length > MAX_SENDER_TRAIL_POINTS) {
        nextTrail.splice(0, nextTrail.length - MAX_SENDER_TRAIL_POINTS);
      }
    }

    lastFixMs = nowMs;
    lastFixLat = nextLat;
    lastFixLng = nextLng;

    const nowIso = new Date(nowMs).toISOString();
    latest = {
      ...latest,
      lat: nextLat,
      lng: nextLng,
      acc,
      speedMps: nextSpeedMps,
      heading: nextHeading,
      updatedAt: nowIso,
      distanceM: nextDistanceM,
      trail: nextTrail,
    };

    const movedSinceFlush = haversineDistanceMeters(
      lastFlushedLat,
      lastFlushedLng,
      nextLat,
      nextLng
    );
    const msSinceFlush = nowMs - lastFlushMs;
    const shouldFlush =
      (msSinceFlush >= MIN_FLUSH_INTERVAL_MS &&
        movedSinceFlush >= MIN_FLUSH_MOVE_METERS) ||
      msSinceFlush >= MAX_IDLE_FLUSH_INTERVAL_MS;

    if (shouldFlush) {
      void flushPayload(latest, false);
    } else {
      params.onLocalUpdate?.(latest, buildLiveLocationMarker(latest));
    }
  };

  const setPeerPin = (
    peer: LiveLocationPeerPin | null,
    flushImmediately = false
  ) => {
    if (stopped) return;
    const sanitized = sanitizeLiveLocationPeerPin(peer);
    const hadPeer = Boolean(latest.peer);
    latest = {
      ...latest,
      peer: sanitized,
    };
    const marker = buildLiveLocationMarker(latest);
    params.onLocalUpdate?.(latest, marker);
    if (
      flushImmediately ||
      hadPeer !== Boolean(sanitized) ||
      Date.now() - lastFlushMs >= MIN_FLUSH_INTERVAL_MS
    ) {
      void flushPayload(latest, flushImmediately || hadPeer !== Boolean(sanitized));
    }
  };

  const stop = async (
    reason: 'stopped' | 'expired' = 'stopped'
  ): Promise<LiveLocationPayload> => {
    if (stopped) return latest;
    stopped = true;
    clearWatches();
    const nowIso = new Date().toISOString();
    latest = {
      ...latest,
      status: reason,
      speedMps: 0,
      stoppedAt: nowIso,
      updatedAt: nowIso,
    };
    await flushPayload(latest, true);
    params.onEnded?.(latest, reason);
    return latest;
  };

  if (typeof window !== 'undefined') {
    const expiresMs = new Date(latest.expiresAt).getTime();
    const delayMs = Number.isFinite(expiresMs)
      ? Math.max(1000, expiresMs - Date.now())
      : 15 * 60_000;
    expiryTimerId = window.setTimeout(() => {
      void stop('expired');
    }, Math.min(delayMs, 24 * 60 * 60_000));
  }

  if (isNativeAndroidApk()) {
    void CapacitorGeolocation.watchPosition(
      {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: 0,
        minimumUpdateInterval: 2000,
        interval: 4000,
        enableLocationFallback: true,
      },
      (pos, err) => {
        if (stopped || (err && !pos) || !pos?.coords) return;
        handleGpsFix({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
        });
      }
    )
      .then((id) => {
        if (stopped) {
          void CapacitorGeolocation.clearWatch({ id }).catch(() => undefined);
        } else {
          nativeWatchId = id;
        }
      })
      .catch(() => {
        if (
          !stopped &&
          typeof navigator !== 'undefined' &&
          navigator.geolocation
        ) {
          webWatchId = navigator.geolocation.watchPosition(
            (pos) => handleGpsFix(pos.coords),
            () => undefined,
            { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 }
          );
        }
      });
  } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
    webWatchId = navigator.geolocation.watchPosition(
      (pos) => handleGpsFix(pos.coords),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 }
    );
  }

  return {
    stop,
    setPeerPin,
    getLatestPayload: () => latest,
  };
}

export interface PeerJoinLocationWatchController {
  stop: () => Promise<void>;
  getLatestPin: () => LiveLocationPeerPin;
}

export function startPeerJoinLocationWatch(params: {
  initialPin: LiveLocationPeerPin;
  expiresAtIso: string;
  onUpdate: (nextPin: LiveLocationPeerPin, shouldBroadcast: boolean) => void;
  onStop: () => Promise<void> | void;
}): PeerJoinLocationWatchController {
  let latest: LiveLocationPeerPin = {
    ...params.initialPin,
    trail: [...params.initialPin.trail],
  };
  let stopped = false;
  let lastBroadcastMs = Date.now();
  let lastBroadcastLat = latest.lat;
  let lastBroadcastLng = latest.lng;
  let lastFixMs = Date.now();
  let lastFixLat = latest.lat;
  let lastFixLng = latest.lng;
  let nativeWatchId: string | null = null;
  let webWatchId: number | null = null;
  let expiryTimerId: number | null = null;

  const clearWatches = () => {
    if (expiryTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(expiryTimerId);
      expiryTimerId = null;
    }
    if (nativeWatchId !== null) {
      const idToClear = nativeWatchId;
      nativeWatchId = null;
      void CapacitorGeolocation.clearWatch({ id: idToClear }).catch(
        () => undefined
      );
    }
    if (
      webWatchId !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(webWatchId);
      webWatchId = null;
    }
  };

  const handleFix = (coords: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    speed?: number | null;
    heading?: number | null;
  }) => {
    if (stopped) return;
    const nowMs = Date.now();
    const expiresMs = new Date(params.expiresAtIso).getTime();
    if (Number.isFinite(expiresMs) && nowMs >= expiresMs) {
      void stop();
      return;
    }
    if (!isValidCoordPair(coords.latitude, coords.longitude)) return;

    const nextLat = roundCoord(coords.latitude);
    const nextLng = roundCoord(coords.longitude);
    const acc =
      typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
        ? Math.max(1, Math.round(coords.accuracy))
        : latest.acc;

    if (acc !== null && acc > 250 && latest.acc !== null && latest.acc <= 80) {
      return;
    }

    const stepMeters = haversineDistanceMeters(
      lastFixLat,
      lastFixLng,
      nextLat,
      nextLng
    );
    const elapsedSec = Math.max(0.5, (nowMs - lastFixMs) / 1000);

    let nextSpeedMps: number | null =
      typeof coords.speed === 'number' &&
      Number.isFinite(coords.speed) &&
      coords.speed >= 0
        ? Math.round(coords.speed * 10) / 10
        : null;
    if (nextSpeedMps === null) {
      if (stepMeters >= 4 && elapsedSec >= 1) {
        const computed = stepMeters / elapsedSec;
        nextSpeedMps =
          computed <= 65 ? Math.round(computed * 10) / 10 : latest.speedMps ?? 0;
      } else {
        nextSpeedMps = 0;
      }
    }

    const nextHeading =
      typeof coords.heading === 'number' &&
      Number.isFinite(coords.heading) &&
      coords.heading >= 0 &&
      coords.heading <= 360
        ? Math.round(coords.heading)
        : latest.heading ?? null;

    const nextTrail: [number, number][] = [...latest.trail];
    const lastTrailPt = nextTrail[nextTrail.length - 1];
    const distFromLastTrail = lastTrailPt
      ? haversineDistanceMeters(lastTrailPt[0], lastTrailPt[1], nextLat, nextLng)
      : MIN_TRAIL_STEP_METERS;
    if (distFromLastTrail >= MIN_TRAIL_STEP_METERS) {
      nextTrail.push([nextLat, nextLng]);
      if (nextTrail.length > MAX_PEER_TRAIL_POINTS) {
        nextTrail.splice(0, nextTrail.length - MAX_PEER_TRAIL_POINTS);
      }
    }

    lastFixMs = nowMs;
    lastFixLat = nextLat;
    lastFixLng = nextLng;

    latest = {
      ...latest,
      lat: nextLat,
      lng: nextLng,
      acc,
      speedMps: nextSpeedMps,
      heading: nextHeading,
      updatedAt: new Date(nowMs).toISOString(),
      trail: nextTrail,
    };

    const movedSinceBroadcast = haversineDistanceMeters(
      lastBroadcastLat,
      lastBroadcastLng,
      nextLat,
      nextLng
    );
    const msSinceBroadcast = nowMs - lastBroadcastMs;
    const shouldBroadcast =
      (msSinceBroadcast >= 3200 && movedSinceBroadcast >= 4) ||
      msSinceBroadcast >= 8000;

    if (shouldBroadcast) {
      lastBroadcastMs = nowMs;
      lastBroadcastLat = nextLat;
      lastBroadcastLng = nextLng;
    }

    params.onUpdate(latest, shouldBroadcast);
  };

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    clearWatches();
    await params.onStop();
  };

  if (typeof window !== 'undefined') {
    const expiresMs = new Date(params.expiresAtIso).getTime();
    const delayMs = Number.isFinite(expiresMs)
      ? Math.max(1000, expiresMs - Date.now())
      : 15 * 60_000;
    expiryTimerId = window.setTimeout(() => {
      void stop();
    }, Math.min(delayMs, 24 * 60 * 60_000));
  }

  if (isNativeAndroidApk()) {
    void CapacitorGeolocation.watchPosition(
      {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: 0,
        minimumUpdateInterval: 2000,
        interval: 4000,
        enableLocationFallback: true,
      },
      (pos, err) => {
        if (stopped || (err && !pos) || !pos?.coords) return;
        handleFix(pos.coords);
      }
    )
      .then((id) => {
        if (stopped) {
          void CapacitorGeolocation.clearWatch({ id }).catch(() => undefined);
        } else {
          nativeWatchId = id;
        }
      })
      .catch(() => {
        if (
          !stopped &&
          typeof navigator !== 'undefined' &&
          navigator.geolocation
        ) {
          webWatchId = navigator.geolocation.watchPosition(
            (pos) => handleFix(pos.coords),
            () => undefined,
            { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 }
          );
        }
      });
  } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
    webWatchId = navigator.geolocation.watchPosition(
      (pos) => handleFix(pos.coords),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 }
    );
  }

  return {
    stop,
    getLatestPin: () => latest,
  };
}
