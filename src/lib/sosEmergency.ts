import {
  buildBackendApiUrl,
  getCapacitorCurrentPosition,
  getCapacitorPrecisePosition,
  isNativeCapacitorPlatform,
  startNativeEmergencySiren,
  stopNativeEmergencySiren,
} from './capacitorBridge';
import {
  CompressedImageResult,
  compressImageForUpload,
} from './mediaOptimization';
import { triggerServerPushNotification } from './pushNotifications';
import {
  isNetworkError,
  isSchemaMissingError,
  SosAlertRecord,
  supabase,
} from './supabase';

export const SOS_RETRY_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes automatic background retry
export const SOS_GPS_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes live GPS auto-refresh while active
export const SOS_RERING_DELAYS_MS = [15 * 60 * 1000, 30 * 60 * 1000] as const; // Re-ring at 15m & 30m if unacknowledged
export const MIN_SOS_RESOLUTION_NOTE_LENGTH = 4;
export const SOS_RESOLUTION_QUICK_REASONS = [
  'Baat ho gayi, ab sab safe hain',
  'Madad pahunch gayi / Safe',
  'Sirf test alert tha',
] as const;
const SOS_RETRY_QUEUE_KEY = 'fdc_sos_retry_queue_v1';
const SOS_VIBRATION_PATTERN = [600, 200, 600, 200, 1000];

export interface SosEmergencyPreset {
  id: string;
  label: string;
  sublabel: string;
  text: string;
}

export const SOS_EMERGENCY_PRESETS: SosEmergencyPreset[] = [
  {
    id: 'health',
    label: 'Meri tabiyat kharab hai',
    sublabel: 'Medical emergency / Need urgent care',
    text: 'SOS Emergency: Meri tabiyat kharab hai. Please check my location and call immediately.',
  },
  {
    id: 'following',
    label: 'Mere peeche kuch log hain',
    sublabel: 'Feeling unsafe / Being followed',
    text: 'SOS Emergency: Mere peeche kuch log hain. Please track my live pin and call me right away.',
  },
  {
    id: 'accident',
    label: 'Accident / Urgent Help Needed',
    sublabel: 'Road or sudden physical emergency',
    text: 'SOS Emergency: Urgent help needed immediately at my current GPS location.',
  },
  {
    id: 'home',
    label: 'Ghar par emergency hai',
    sublabel: 'Family or home emergency',
    text: 'SOS Emergency: Ghar par emergency hai. Please reach out immediately.',
  },
];

export interface CapturedGpsLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  capturedAt: string;
}

export interface NearbyEmergencyPlace {
  id: string;
  name: string;
  category: 'hospital' | 'police';
  latitude: number;
  longitude: number;
  distanceKm: number;
  address: string | null;
  phone: string | null;
  mapsUrl: string;
}

export interface QueuedSosAlertJob {
  alertId: string;
  senderId: string;
  senderName: string;
  recipientIds: string[];
  emergencyText: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  voiceNoteDataUrl: string | null;
  voiceNoteMime: string | null;
  uploadedVoiceUrl: string | null;
  uploadedVoicePath: string | null;
  photoDataUrl?: string | null;
  photoMime?: string | null;
  uploadedPhotoUrl?: string | null;
  uploadedPhotoPath?: string | null;
  createdAt: string;
  attempts: number;
  lastAttemptAt: number;
  nextRetryAt: number;
  lastError: string | null;
}

export function createSosAlertId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function buildGoogleMapsPinUrl(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): string | null {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps?q=${encodeURIComponent(
    `${latitude.toFixed(6)},${longitude.toFixed(6)}`
  )}`;
}

export function buildGoogleMapsDirectionsUrl(
  destLat: number | null | undefined,
  destLng: number | null | undefined
): string | null {
  if (
    typeof destLat !== 'number' ||
    typeof destLng !== 'number' ||
    !Number.isFinite(destLat) ||
    !Number.isFinite(destLng) ||
    destLat < -90 ||
    destLat > 90 ||
    destLng < -180 ||
    destLng > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${destLat.toFixed(6)},${destLng.toFixed(6)}`
  )}`;
}

export function buildGoogleMapsNearbySearchUrl(
  category: 'hospital' | 'police station' | 'hospitals' | 'police stations',
  latitude?: number | null,
  longitude?: number | null
): string {
  const isPolice = category === 'police station' || category === 'police stations';
  const searchSlug = isPolice ? 'police+station' : 'hospital';
  const hasValidCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  if (hasValidCoords) {
    return `https://www.google.com/maps/search/${searchSlug}/@${latitude.toFixed(
      6
    )},${longitude.toFixed(6)},15z`;
  }

  return `https://www.google.com/maps/search/?api=1&query=${searchSlug}+near+me`;
}

export function sanitizeTelHref(rawPhone: string | null | undefined): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const firstEntry = rawPhone.split(/[;,/]/)[0]?.trim() || '';
  const cleaned = firstEntry.replace(/[^+\d\s\-()]/g, '').trim();
  const digitsCount = cleaned.replace(/\D/g, '').length;
  if (digitsCount < 3 || digitsCount > 18) return null;
  return `tel:${cleaned.replace(/\s+/g, '')}`;
}

export function formatPlaceDistance(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '';
  if (distanceKm < 1) {
    return `${Math.max(10, Math.round(distanceKm * 1000))} m away`;
  }
  return `${distanceKm.toFixed(1)} km away`;
}

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPositionAsync(
  options: PositionOptions
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

export async function captureCurrentGpsLocation(): Promise<{
  location: CapturedGpsLocation | null;
  error: string | null;
}> {
  if (isNativeCapacitorPlatform()) {
    const nativePos = await getCapacitorCurrentPosition({
      enableHighAccuracy: true,
      timeout: 9000,
      maximumAge: 15000,
    });
    if (nativePos) {
      return {
        location: {
          latitude: nativePos.latitude,
          longitude: nativePos.longitude,
          accuracyMeters: Number.isFinite(nativePos.accuracy)
            ? Math.round(nativePos.accuracy)
            : null,
          capturedAt: new Date().toISOString(),
        },
        error: null,
      };
    }
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      location: null,
      error: 'GPS geolocation is not supported on this browser.',
    };
  }

  try {
    const pos = await getPositionAsync({
      enableHighAccuracy: true,
      timeout: 9000,
      maximumAge: 15000,
    });
    return {
      location: {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracyMeters: Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null,
        capturedAt: new Date().toISOString(),
      },
      error: null,
    };
  } catch (err) {
    const geoErr = err as GeolocationPositionError | null;
    if (geoErr && geoErr.code === 1) {
      return {
        location: null,
        error:
          'Location permission was denied. Enable GPS permission in browser settings so family can see your exact pin.',
      };
    }

    // Retry once with standard network/cell accuracy if high-accuracy GPS timed out indoors
    try {
      const fallbackPos = await getPositionAsync({
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 60000,
      });
      return {
        location: {
          latitude: fallbackPos.coords.latitude,
          longitude: fallbackPos.coords.longitude,
          accuracyMeters: Number.isFinite(fallbackPos.coords.accuracy)
            ? Math.round(fallbackPos.coords.accuracy)
            : null,
          capturedAt: new Date().toISOString(),
        },
        error: null,
      };
    } catch {
      return {
        location: null,
        error:
          'Could not acquire GPS signal yet. You can still send your SOS text & voice note and tap Retry GPS.',
      };
    }
  }
}

export interface PreciseLocationPinResult {
  location: CapturedGpsLocation | null;
  accuracyMeters: number | null;
  isApproximate: boolean;
  approximateOnly: boolean;
  permissionDenied: boolean;
  error: string | null;
}

export async function capturePreciseLocationPin(options?: {
  targetAccuracyMeters?: number;
  maxWaitMs?: number;
  coarseRejectMeters?: number;
  onProgress?: (progress: { accuracyMeters: number }) => void;
}): Promise<PreciseLocationPinResult> {
  const targetAccuracy = options?.targetAccuracyMeters ?? 30;
  const maxWaitMs = options?.maxWaitMs ?? 9500;
  const coarseRejectMeters = options?.coarseRejectMeters ?? 150;

  if (isNativeCapacitorPlatform()) {
    const nativeRes = await getCapacitorPrecisePosition({
      targetAccuracyMeters: targetAccuracy,
      maxWaitMs,
      coarseRejectMeters,
      onProgress: (fix) => options?.onProgress?.({ accuracyMeters: fix.accuracy }),
    });
    const hasCoords =
      typeof nativeRes.latitude === 'number' &&
      typeof nativeRes.longitude === 'number' &&
      Number.isFinite(nativeRes.latitude) &&
      Number.isFinite(nativeRes.longitude);
    const acc = nativeRes.accuracy;
    return {
      location: hasCoords
        ? {
            latitude: nativeRes.latitude!,
            longitude: nativeRes.longitude!,
            accuracyMeters: acc,
            capturedAt: new Date().toISOString(),
          }
        : null,
      accuracyMeters: acc,
      isApproximate:
        nativeRes.approximateOnly || (acc !== null && acc > 80),
      approximateOnly: nativeRes.approximateOnly,
      permissionDenied: nativeRes.permissionDenied,
      error: nativeRes.error,
    };
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      location: null,
      accuracyMeters: null,
      isApproximate: false,
      approximateOnly: false,
      permissionDenied: false,
      error: 'GPS geolocation is not supported on this browser.',
    };
  }

  return await new Promise<PreciseLocationPinResult>((resolve) => {
    let settled = false;
    let watchId: number | null = null;
    let bestFix: {
      latitude: number;
      longitude: number;
      accuracy: number;
    } | null = null;
    let bestNonCoarseFix: {
      latitude: number;
      longitude: number;
      accuracy: number;
    } | null = null;
    let lastErrorCode: number | null = null;

    const finish = (result: PreciseLocationPinResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // ignore
        }
        watchId = null;
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      const chosen = bestNonCoarseFix || bestFix;
      if (chosen) {
        finish({
          location: {
            latitude: chosen.latitude,
            longitude: chosen.longitude,
            accuracyMeters: chosen.accuracy,
            capturedAt: new Date().toISOString(),
          },
          accuracyMeters: chosen.accuracy,
          isApproximate: chosen.accuracy > 80,
          approximateOnly: false,
          permissionDenied: false,
          error: null,
        });
      } else {
        finish({
          location: null,
          accuracyMeters: null,
          isApproximate: false,
          approximateOnly: false,
          permissionDenied: lastErrorCode === 1,
          error:
            lastErrorCode === 1
              ? 'Location permission was denied. Enable Precise Location in browser settings.'
              : 'Could not lock exact GPS pinpoint yet. Check browser/device location settings and retry.',
        });
      }
    }, maxWaitMs);

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (settled) return;
          if (
            Number.isFinite(pos.coords.latitude) &&
            Number.isFinite(pos.coords.longitude)
          ) {
            const acc = Number.isFinite(pos.coords.accuracy)
              ? Math.max(1, Math.round(pos.coords.accuracy))
              : 999;
            const fix = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: acc,
            };
            if (!bestFix || acc < bestFix.accuracy) {
              bestFix = fix;
            }
            if (
              acc <= coarseRejectMeters &&
              (!bestNonCoarseFix || acc < bestNonCoarseFix.accuracy)
            ) {
              bestNonCoarseFix = fix;
            }
            options?.onProgress?.({ accuracyMeters: acc });
            if (acc <= targetAccuracy) {
              finish({
                location: {
                  latitude: fix.latitude,
                  longitude: fix.longitude,
                  accuracyMeters: fix.accuracy,
                  capturedAt: new Date().toISOString(),
                },
                accuracyMeters: fix.accuracy,
                isApproximate: false,
                approximateOnly: false,
                permissionDenied: false,
                error: null,
              });
            }
          }
        },
        (err) => {
          if (settled) return;
          lastErrorCode = err.code;
          if (err.code === 1) {
            finish({
              location: null,
              accuracyMeters: null,
              isApproximate: false,
              approximateOnly: false,
              permissionDenied: true,
              error:
                'Location permission was denied. Enable Precise Location in browser settings.',
            });
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        }
      );
    } catch {
      finish({
        location: null,
        accuracyMeters: null,
        isApproximate: false,
        approximateOnly: false,
        permissionDenied: false,
        error: 'Unable to start GPS tracking on this browser.',
      });
    }
  });
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OVERPASS_FETCH_TIMEOUT_MS = 15_000;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string | undefined>;
}

async function queryOverpassMirror(
  endpoint: string,
  overpassQuery: string,
  timeoutMs: number
): Promise<OverpassElement[]> {
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Map server returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as { elements?: OverpassElement[] };
    if (!Array.isArray(json.elements)) {
      throw new Error('Invalid map response format.');
    }
    return json.elements;
  } finally {
    if (typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    } else {
      clearTimeout(timeoutId);
    }
  }
}

interface NearbyPlacesResult {
  hospitals: NearbyEmergencyPlace[];
  policeStations: NearbyEmergencyPlace[];
  error: string | null;
}

const NEARBY_PLACES_CACHE_TTL_MS = 5 * 60 * 1000;
const nearbyPlacesCache = new Map<
  string,
  { fetchedAt: number; data: NearbyPlacesResult }
>();
const nearbyPlacesInFlight = new Map<string, Promise<NearbyPlacesResult>>();

export async function fetchNearbyEmergencyPlaces(
  latitude: number,
  longitude: number,
  options?: { force?: boolean }
): Promise<NearbyPlacesResult> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return {
      hospitals: [],
      policeStations: [],
      error: 'Valid GPS coordinates are required to look up nearby emergency services.',
    };
  }

  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
  if (!options?.force) {
    const cached = nearbyPlacesCache.get(cacheKey);
    if (
      cached &&
      Date.now() - cached.fetchedAt < NEARBY_PLACES_CACHE_TTL_MS &&
      !cached.data.error
    ) {
      return cached.data;
    }
    const existingFlight = nearbyPlacesInFlight.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runFetch = async (): Promise<NearbyPlacesResult> => {
    const latFixed = latitude.toFixed(6);
    const lngFixed = longitude.toFixed(6);
    // Tight 5 km node+way query for rapid response across mobile data
    const overpassQuery = `[out:json][timeout:14];
(
  node["amenity"~"^(hospital|clinic|police)$"](around:5000,${latFixed},${lngFixed});
  way["amenity"~"^(hospital|clinic|police)$"](around:5000,${latFixed},${lngFixed});
);
out center 30;`;

    let elements: OverpassElement[] | null = null;

    try {
      // Race all 3 Overpass mirrors in parallel so the fastest responsive mirror wins immediately
      elements = await Promise.any(
        OVERPASS_ENDPOINTS.map((endpoint) =>
          queryOverpassMirror(endpoint, overpassQuery, OVERPASS_FETCH_TIMEOUT_MS)
        )
      );
    } catch {
      elements = null;
    }

    if (!elements) {
      return {
        hospitals: [],
        policeStations: [],
        error:
          'Live map lookup timed out on slow mobile network. Tap "Nearest Hospital (Google Maps)" or "Nearest Police Station (Google Maps)" above for instant directions & numbers.',
      };
    }

    const hospitals: NearbyEmergencyPlace[] = [];
    const policeStations: NearbyEmergencyPlace[] = [];
    const seenNames = new Set<string>();

    for (const el of elements) {
      const tags = el.tags || {};
      const amenity = (tags.amenity || '').toLowerCase();
      const category: 'hospital' | 'police' | null =
        amenity === 'police'
          ? 'police'
          : amenity === 'hospital' || amenity === 'clinic'
            ? 'hospital'
            : null;
      if (!category) continue;

      const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
      const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
      if (
        typeof elLat !== 'number' ||
        typeof elLng !== 'number' ||
        !Number.isFinite(elLat) ||
        !Number.isFinite(elLng)
      ) {
        continue;
      }

      const name =
        tags.name?.trim() ||
        tags['name:en']?.trim() ||
        (category === 'police' ? 'Police Station' : 'Hospital / Medical Center');

      const dedupeKey = `${category}:${name.toLowerCase()}:${elLat.toFixed(3)}:${elLng.toFixed(3)}`;
      if (seenNames.has(dedupeKey)) continue;
      seenNames.add(dedupeKey);

      const addressParts = [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:suburb'] || tags['addr:neighbourhood'],
        tags['addr:city'],
      ]
        .map((s) => s?.trim())
        .filter(Boolean);

      const rawPhone =
        tags['contact:phone'] ||
        tags.phone ||
        tags['contact:mobile'] ||
        tags['emergency:phone'] ||
        null;
      const validTel = sanitizeTelHref(rawPhone);
      const displayPhone = validTel ? validTel.replace(/^tel:/, '') : null;

      const mapsUrl =
        buildGoogleMapsDirectionsUrl(elLat, elLng) ||
        buildGoogleMapsPinUrl(elLat, elLng) ||
        `https://www.google.com/maps?q=${elLat},${elLng}`;

      const entry: NearbyEmergencyPlace = {
        id: `osm-${el.type}-${el.id}`,
        name,
        category,
        latitude: elLat,
        longitude: elLng,
        distanceKm: haversineDistanceKm(latitude, longitude, elLat, elLng),
        address: addressParts.length > 0 ? addressParts.join(', ') : null,
        phone: displayPhone,
        mapsUrl,
      };

      if (category === 'police') {
        policeStations.push(entry);
      } else {
        hospitals.push(entry);
      }
    }

    hospitals.sort((a, b) => a.distanceKm - b.distanceKm);
    policeStations.sort((a, b) => a.distanceKm - b.distanceKm);

    const result: NearbyPlacesResult = {
      hospitals: hospitals.slice(0, 8),
      policeStations: policeStations.slice(0, 8),
      error: null,
    };
    nearbyPlacesCache.set(cacheKey, { fetchedAt: Date.now(), data: result });
    return result;
  };

  const promise = runFetch().finally(() => {
    nearbyPlacesInFlight.delete(cacheKey);
  });
  nearbyPlacesInFlight.set(cacheKey, promise);
  return promise;
}

export interface SosReverseGeocodedAddress {
  formattedAddress: string;
  street: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postcode: string | null;
  source: 'nominatim' | 'bigdatacloud';
}

const sosAddressMemoryCache = new Map<string, SosReverseGeocodedAddress>();
const sosAddressInFlight = new Map<
  string,
  Promise<SosReverseGeocodedAddress | null>
>();

export async function reverseGeocodeSosAddress(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): Promise<SosReverseGeocodedAddress | null> {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = sosAddressMemoryCache.get(cacheKey);
  if (cached) return cached;

  const existing = sosAddressInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<SosReverseGeocodedAddress | null> => {
    // Primary: OpenStreetMap Nominatim free street/locality reverse-geocoding
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude.toFixed(6)
      )}&lon=${encodeURIComponent(
        longitude.toFixed(6)
      )}&zoom=18&addressdetails=1`;
      const resp = await fetch(nomUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const addr = json.address || {};
        const road =
          addr.road ||
          addr.pedestrian ||
          addr.residential ||
          addr.footway ||
          addr.path ||
          null;
        const street =
          [addr.house_number, road].filter(Boolean).join(' ').trim() || null;
        const locality =
          (
            addr.neighbourhood ||
            addr.suburb ||
            addr.quarter ||
            addr.hamlet ||
            addr.village ||
            ''
          ).trim() || null;
        const city =
          (
            addr.city ||
            addr.town ||
            addr.state_district ||
            addr.county ||
            ''
          ).trim() || null;
        const state = (addr.state || '').trim() || null;
        const postcode = (addr.postcode || '').trim() || null;

        const parts = Array.from(
          new Set(
            [street, locality, city, state, postcode].filter(
              (v): v is string => Boolean(v && v.trim())
            )
          )
        );
        const formatted =
          parts.length > 0
            ? parts.join(', ')
            : (json.display_name || '')
                .split(',')
                .slice(0, 4)
                .map((s) => s.trim())
                .filter(Boolean)
                .join(', ');

        if (formatted) {
          const result: SosReverseGeocodedAddress = {
            formattedAddress: formatted,
            street,
            locality,
            city,
            state,
            postcode,
            source: 'nominatim',
          };
          sosAddressMemoryCache.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Fall back to BigDataCloud below
    }

    // Fallback: BigDataCloud free reverse-geocoding
    try {
      const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        String(latitude)
      )}&longitude=${encodeURIComponent(String(longitude))}&localityLanguage=en`;
      const resp = await fetch(bdcUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const geo = (await resp.json()) as {
          locality?: string;
          city?: string;
          principalSubdivision?: string;
          postcode?: string;
        };
        const locality = (geo.locality || '').trim() || null;
        const city = (geo.city || '').trim() || null;
        const state = (geo.principalSubdivision || '').trim() || null;
        const postcode = (geo.postcode || '').trim() || null;
        const parts = Array.from(
          new Set(
            [locality, city, state, postcode].filter((v): v is string =>
              Boolean(v && v.trim())
            )
          )
        );
        if (parts.length > 0) {
          const result: SosReverseGeocodedAddress = {
            formattedAddress: parts.join(', '),
            street: null,
            locality,
            city,
            state,
            postcode,
            source: 'bigdatacloud',
          };
          sosAddressMemoryCache.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // ignore
    }

    return null;
  })().finally(() => {
    sosAddressInFlight.delete(cacheKey);
  });

  sosAddressInFlight.set(cacheKey, task);
  return task;
}

export type SosTriageUrgency = 'Critical' | 'High' | 'Medium';
export type SosTriageIncidentType =
  | 'Medical'
  | 'Road Accident'
  | 'Fire'
  | 'Personal Threat'
  | 'General';

export interface SosAiTriageResult {
  urgency: SosTriageUrgency;
  incidentType: SosTriageIncidentType;
  summary: string;
  summaryLines: [string, string];
  aiFallback: boolean;
  fallbackReason?: string | null;
  modelUsed?: string | null;
  cachedAt?: string;
}

const SOS_TRIAGE_CACHE_KEY = 'fdc_sos_triage_cache_v1';
const SOS_TRIAGE_CACHE_MAX_ITEMS = 30;
const SOS_TRIAGE_FALLBACK_RETRY_MS = 2 * 60 * 1000;
const sosTriageMemoryCache = new Map<string, SosAiTriageResult>();
const sosTriageInFlight = new Map<string, Promise<SosAiTriageResult>>();

function computeSosTriageSignature(params: {
  alertId: string;
  emergencyText?: string | null;
  photoDataUrl?: string | null;
  photoUrl?: string | null;
  addressLabel?: string | null;
}): string {
  const cleanText = (params.emergencyText || '').trim().slice(0, 180);
  const cleanAddr = (params.addressLabel || '').trim().slice(0, 80);
  const photoSig = params.photoDataUrl
    ? `b64:${params.photoDataUrl.length}:${params.photoDataUrl.slice(-24)}`
    : params.photoUrl
      ? `url:${params.photoUrl.split('?')[0].slice(-64)}`
      : 'nophoto';
  return `${params.alertId}|${cleanText}|${photoSig}|${cleanAddr}`;
}

function readSosTriageLocalCache(): Record<string, SosAiTriageResult> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SOS_TRIAGE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, SosAiTriageResult>)
      : {};
  } catch {
    return {};
  }
}

function writeSosTriageLocalCache(
  key: string,
  value: SosAiTriageResult
): void {
  sosTriageMemoryCache.set(key, value);
  if (typeof window === 'undefined') return;
  try {
    const current = readSosTriageLocalCache();
    const entries = Object.entries({ ...current, [key]: value })
      .sort((a, b) => {
        const ta = new Date(a[1]?.cachedAt || 0).getTime();
        const tb = new Date(b[1]?.cachedAt || 0).getTime();
        return tb - ta;
      })
      .slice(0, SOS_TRIAGE_CACHE_MAX_ITEMS);
    window.localStorage.setItem(
      SOS_TRIAGE_CACHE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // ignore storage errors
  }
}

function buildClientFallbackTriage(params: {
  emergencyText?: string | null;
  addressLabel?: string | null;
  hasPhoto: boolean;
  reason: string;
}): SosAiTriageResult {
  const textLower = (params.emergencyText || '').toLowerCase();
  const locSuffix = params.addressLabel ? ` near ${params.addressLabel}` : '';
  let urgency: SosTriageUrgency = 'High';
  let incidentType: SosTriageIncidentType = 'General';
  let line1 = `Active SOS emergency triggered${locSuffix}${params.hasPhoto ? ' with photo evidence' : ''}.`;
  let line2 =
    'Call the member immediately, open GPS directions, and dial 112 if needed.';

  if (/\b(fire|aag|smoke|burn|cylinder|gas)\b/i.test(textLower)) {
    urgency = 'Critical';
    incidentType = 'Fire';
    line1 = `Fire or smoke emergency reported${locSuffix}.`;
    line2 = 'Call 112 & 108 Ambulance immediately and confirm safe evacuation.';
  } else if (/\b(accident|crash|takkar|road|bleed|injur)\b/i.test(textLower)) {
    urgency = 'Critical';
    incidentType = 'Road Accident';
    line1 = `Road accident or injury reported${locSuffix}.`;
    line2 = 'Dial 108 Ambulance & 112 and navigate to the live GPS pin.';
  } else if (
    /\b(tabiyat|medical|hospital|heart|chest|breath|unconscious|behosh|pain|dard)\b/i.test(
      textLower
    )
  ) {
    urgency = 'Critical';
    incidentType = 'Medical';
    line1 = `Medical emergency reported${locSuffix}.`;
    line2 = 'Call 108 Ambulance immediately and call the member directly.';
  } else if (
    /\b(peeche|follow|threat|attack|unsafe|danger|ghar par|bachao)\b/i.test(
      textLower
    )
  ) {
    urgency = 'Critical';
    incidentType = 'Personal Threat';
    line1 = `Personal safety threat reported${locSuffix}.`;
    line2 = 'Dial 112 / 100 Police immediately and stay on call with the member.';
  }

  return {
    urgency,
    incidentType,
    summary: `${line1}\n${line2}`,
    summaryLines: [line1, line2],
    aiFallback: true,
    fallbackReason: params.reason,
    modelUsed: null,
    cachedAt: new Date().toISOString(),
  };
}

export async function requestSosAiTriage(params: {
  alertId: string;
  emergencyText?: string | null;
  photoDataUrl?: string | null;
  photoUrl?: string | null;
  mimeType?: string | null;
  addressLabel?: string | null;
  forceRefresh?: boolean;
}): Promise<SosAiTriageResult> {
  const sig = computeSosTriageSignature(params);

  const isReusableCached = (item: SosAiTriageResult | undefined): boolean => {
    if (!item || params.forceRefresh) return false;
    if (!item.aiFallback) return true;
    const ageMs = Date.now() - new Date(item.cachedAt || 0).getTime();
    return Number.isFinite(ageMs) && ageMs < SOS_TRIAGE_FALLBACK_RETRY_MS;
  };

  const memCached = sosTriageMemoryCache.get(sig);
  if (isReusableCached(memCached)) {
    return memCached!;
  }

  const localMap = readSosTriageLocalCache();
  const localCached = localMap[sig];
  if (isReusableCached(localCached)) {
    sosTriageMemoryCache.set(sig, localCached);
    return localCached;
  }

  if (!params.forceRefresh) {
    const existingFlight = sosTriageInFlight.get(sig);
    if (existingFlight) return existingFlight;
  }

  const run = (async (): Promise<SosAiTriageResult> => {
    const hasPhoto = Boolean(params.photoDataUrl || params.photoUrl);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      if (!accessToken) {
        return buildClientFallbackTriage({
          emergencyText: params.emergencyText,
          addressLabel: params.addressLabel,
          hasPhoto,
          reason: 'no_session',
        });
      }

      const triageUrl = buildBackendApiUrl('/api/sos-triage');
      if (!triageUrl) {
        return buildClientFallbackTriage({
          emergencyText: params.emergencyText,
          addressLabel: params.addressLabel,
          hasPhoto,
          reason: 'native_offline_triage',
        });
      }

      const resp = await fetch(triageUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          emergencyText: params.emergencyText || null,
          photoBase64: params.photoDataUrl || null,
          photoUrl: !params.photoDataUrl ? params.photoUrl || null : null,
          mimeType: params.mimeType || null,
          addressLabel: params.addressLabel || null,
        }),
        signal: AbortSignal.timeout(16_000),
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        return buildClientFallbackTriage({
          emergencyText: params.emergencyText,
          addressLabel: params.addressLabel,
          hasPhoto,
          reason: resp.ok ? 'non_json_response' : `http_${resp.status}`,
        });
      }

      const json = (await resp.json()) as Partial<SosAiTriageResult>;
      const line1 =
        json.summaryLines?.[0] ||
        json.summary?.split('\n')[0] ||
        'Active SOS emergency alert.';
      const line2 =
        json.summaryLines?.[1] ||
        json.summary?.split('\n')[1] ||
        'Call member and open live GPS directions immediately.';

      const normalized: SosAiTriageResult = {
        urgency:
          json.urgency === 'Critical' ||
          json.urgency === 'High' ||
          json.urgency === 'Medium'
            ? json.urgency
            : 'High',
        incidentType:
          json.incidentType === 'Medical' ||
          json.incidentType === 'Road Accident' ||
          json.incidentType === 'Fire' ||
          json.incidentType === 'Personal Threat' ||
          json.incidentType === 'General'
            ? json.incidentType
            : 'General',
        summary: `${line1}\n${line2}`,
        summaryLines: [line1, line2],
        aiFallback: Boolean(json.aiFallback),
        fallbackReason: json.fallbackReason ?? null,
        modelUsed: json.modelUsed ?? null,
        cachedAt: new Date().toISOString(),
      };

      writeSosTriageLocalCache(sig, normalized);
      return normalized;
    } catch {
      return buildClientFallbackTriage({
        emergencyText: params.emergencyText,
        addressLabel: params.addressLabel,
        hasPhoto,
        reason: 'network_error',
      });
    }
  })().finally(() => {
    sosTriageInFlight.delete(sig);
  });

  sosTriageInFlight.set(sig, taskOrRun(run));
  return run;
}

function taskOrRun<T>(p: Promise<T>): Promise<T> {
  return p;
}

export function buildSosDispatchShareText(params: {
  personName: string;
  emergencyText?: string | null;
  triage?: SosAiTriageResult | null;
  address?: SosReverseGeocodedAddress | null;
  latitude?: number | null;
  longitude?: number | null;
  nearestHospital?: NearbyEmergencyPlace | null;
  nearestPolice?: NearbyEmergencyPlace | null;
}): string {
  const lines: string[] = [
    `🚨 SOS EMERGENCY DISPATCH — ${params.personName}`,
  ];

  if (params.triage) {
    lines.push(
      `• Priority: ${params.triage.urgency.toUpperCase()} (${params.triage.incidentType})`,
      `• Triage: ${params.triage.summaryLines.join(' ')}`
    );
  }

  if (params.emergencyText?.trim()) {
    lines.push(`• Note: "${params.emergencyText.trim()}"`);
  }

  if (params.address?.formattedAddress) {
    lines.push(`• Address: ${params.address.formattedAddress}`);
  }

  const pinUrl = buildGoogleMapsPinUrl(params.latitude, params.longitude);
  const dirUrl = buildGoogleMapsDirectionsUrl(
    params.latitude,
    params.longitude
  );
  if (
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number'
  ) {
    lines.push(
      `• Coordinates: ${params.latitude.toFixed(5)}, ${params.longitude.toFixed(5)}`
    );
  }
  if (dirUrl) {
    lines.push(`• Directions: ${dirUrl}`);
  } else if (pinUrl) {
    lines.push(`• GPS Pin: ${pinUrl}`);
  }

  if (params.nearestHospital) {
    const hDir =
      buildGoogleMapsDirectionsUrl(
        params.nearestHospital.latitude,
        params.nearestHospital.longitude
      ) || params.nearestHospital.mapsUrl;
    lines.push(
      `• Nearest Hospital: ${params.nearestHospital.name} (${formatPlaceDistance(
        params.nearestHospital.distanceKm
      )})${params.nearestHospital.phone ? ` · Tel: ${params.nearestHospital.phone}` : ''} — ${hDir}`
    );
  }

  if (params.nearestPolice) {
    const pDir =
      buildGoogleMapsDirectionsUrl(
        params.nearestPolice.latitude,
        params.nearestPolice.longitude
      ) || params.nearestPolice.mapsUrl;
    lines.push(
      `• Nearest Police: ${params.nearestPolice.name} (${formatPlaceDistance(
        params.nearestPolice.distanceKm
      )})${params.nearestPolice.phone ? ` · Tel: ${params.nearestPolice.phone}` : ''} — ${pDir}`
    );
  }

  lines.push(
    '• Helplines (India): 112 (Emergency) | 108 (Ambulance) | 100 (Police)'
  );
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode audio blob.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed reading audio recording.'));
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  if (dataUrl.startsWith('data:')) {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx !== -1) {
      const header = dataUrl.slice(5, commaIdx);
      const body = dataUrl.slice(commaIdx + 1);
      const mimeType = header.split(';')[0] || 'application/octet-stream';
      const isBase64 = header.toLowerCase().includes(';base64');
      if (isBase64) {
        const binary = atob(body);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new Blob([bytes], { type: mimeType });
      }
      const decoded = decodeURIComponent(body);
      return new Blob([decoded], { type: mimeType });
    }
  }
  const resp = await fetch(dataUrl);
  return resp.blob();
}

export async function uploadSosVoiceNoteToSupabase(
  userId: string,
  audioBlob: Blob
): Promise<{ publicUrl: string; storagePath: string }> {
  const mime = (audioBlob.type || 'audio/webm').toLowerCase();
  let ext = 'webm';
  let contentType = 'audio/webm';

  if (mime.includes('ogg')) {
    ext = 'ogg';
    contentType = 'audio/ogg';
  } else if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) {
    ext = 'm4a';
    contentType = 'audio/mp4';
  } else if (mime.includes('mpeg') || mime.includes('mp3')) {
    ext = 'mp3';
    contentType = 'audio/mpeg';
  }

  const rand = Math.random().toString(36).slice(2, 7);
  // Placed inside `${userId}/sos/` subfolder so 30-day normal chat media scanner leaves SOS evidence intact
  const storagePath = `${userId}/sos/sos-voice-${Date.now()}-${rand}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(storagePath, audioBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (uploadErr) {
    throw new Error(uploadErr.message);
  }

  const { data: pub } = supabase.storage
    .from('chat-media')
    .getPublicUrl(storagePath);

  return {
    publicUrl: pub.publicUrl,
    storagePath,
  };
}

export async function compressSosPhotoEvidence(
  file: File
): Promise<CompressedImageResult> {
  return compressImageForUpload(file, {
    maxDimension: 1080,
    targetMaxBytes: 165 * 1024,
    minQuality: 0.48,
    squareCrop: false,
  });
}

async function resolveStorageObjectPublicOrSignedUrl(
  bucket: string,
  storagePath: string
): Promise<string | null> {
  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  const publicUrl = pub?.publicUrl?.trim() || '';
  if (publicUrl && /^https?:\/\//i.test(publicUrl)) {
    return publicUrl;
  }

  const { data: signed } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, 60 * 60 * 24 * 365);
  if (signed?.signedUrl && /^https?:\/\//i.test(signed.signedUrl)) {
    return signed.signedUrl;
  }

  return null;
}

export async function resolveSosPhotoFallbackUrl(
  photoPath: string | null | undefined
): Promise<string | null> {
  if (!photoPath || typeof photoPath !== 'string') return null;
  const cleanPath = photoPath.trim();
  if (!cleanPath) return null;

  const candidateBuckets = cleanPath.includes('/sos-evidence/')
    ? ['avatars', 'chat-media']
    : ['chat-media', 'avatars'];

  for (const bucket of candidateBuckets) {
    try {
      const { data: signed } = await supabase.storage
        .from(bucket)
        .createSignedUrl(cleanPath, 60 * 60 * 24);
      if (signed?.signedUrl && /^https?:\/\//i.test(signed.signedUrl)) {
        return signed.signedUrl;
      }
    } catch {
      // try next candidate bucket
    }
  }
  return null;
}

export async function uploadSosPhotoToSupabase(
  userId: string,
  fileOrBlob: File | Blob
): Promise<{ publicUrl: string; storagePath: string }> {
  const mime = (fileOrBlob.type || '').toLowerCase();
  const isWebp = mime.includes('webp');
  const isPng = mime.includes('png');
  const ext = isWebp ? 'webp' : isPng ? 'png' : 'jpg';
  const contentType = isWebp
    ? 'image/webp'
    : isPng
      ? 'image/png'
      : 'image/jpeg';
  const rand = Math.random().toString(36).slice(2, 7);
  const stamp = Date.now();

  // Primary bucket: chat-media inside `${userId}/sos/` so 30-day regular chat cleanup preserves it
  const primaryPath = `${userId}/sos/sos-photo-${stamp}-${rand}.${ext}`;
  const { error: primaryErr } = await supabase.storage
    .from('chat-media')
    .upload(primaryPath, fileOrBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (!primaryErr) {
    const resolvedUrl = await resolveStorageObjectPublicOrSignedUrl(
      'chat-media',
      primaryPath
    );
    if (resolvedUrl) {
      return {
        publicUrl: resolvedUrl,
        storagePath: primaryPath,
      };
    }
  }

  // Fallback bucket: avatars (already provisioned on every setup) in isolated sos-evidence subfolder
  const fallbackPath = `${userId}/sos-evidence/sos-photo-${stamp}-${rand}.${ext}`;
  const { error: fallbackErr } = await supabase.storage
    .from('avatars')
    .upload(fallbackPath, fileOrBlob, {
      contentType,
      cacheControl: '86400',
    });

  if (!fallbackErr) {
    const resolvedFallbackUrl = await resolveStorageObjectPublicOrSignedUrl(
      'avatars',
      fallbackPath
    );
    if (resolvedFallbackUrl) {
      return {
        publicUrl: resolvedFallbackUrl,
        storagePath: fallbackPath,
      };
    }
  }

  const primaryMsg = primaryErr?.message || 'Unable to generate public photo URL';
  const fallbackMsg = fallbackErr?.message ? ` | Fallback: ${fallbackErr.message}` : '';
  throw new Error(
    `SOS photo upload failed (${primaryMsg}${fallbackMsg}). Ensure the "chat-media" Storage bucket & SOS SQL are applied.`
  );
}

export function readSosRetryQueue(uid?: string | null): QueuedSosAlertJob[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SOS_RETRY_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items = parsed.filter(
      (item): item is QueuedSosAlertJob =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as QueuedSosAlertJob).alertId === 'string' &&
            typeof (item as QueuedSosAlertJob).senderId === 'string'
        )
    );
    return uid ? items.filter((item) => item.senderId === uid) : items;
  } catch {
    return [];
  }
}

function writeSosRetryQueueAll(items: QueuedSosAlertJob[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(SOS_RETRY_QUEUE_KEY);
    } else {
      window.localStorage.setItem(SOS_RETRY_QUEUE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertSosRetryQueueItem(job: QueuedSosAlertJob): QueuedSosAlertJob[] {
  const all = readSosRetryQueue();
  const idx = all.findIndex((item) => item.alertId === job.alertId);
  const next =
    idx === -1
      ? [...all, job]
      : all.map((item, i) => (i === idx ? job : item));
  writeSosRetryQueueAll(next);
  return next.filter((item) => item.senderId === job.senderId);
}

export function removeSosRetryQueueItem(
  alertId: string,
  uid?: string | null
): QueuedSosAlertJob[] {
  const all = readSosRetryQueue();
  const next = all.filter((item) => item.alertId !== alertId);
  writeSosRetryQueueAll(next);
  return uid ? next.filter((item) => item.senderId === uid) : next;
}

export interface DispatchSosResult {
  delivered: boolean;
  queuedForRetry: boolean;
  tableMissing: boolean;
  alert: SosAlertRecord | null;
  queuedJob: QueuedSosAlertJob | null;
  error: string | null;
}

export async function dispatchOrQueueSosAlert(
  job: QueuedSosAlertJob
): Promise<DispatchSosResult> {
  // Always persist in queue first so refresh/crash during weak signal never loses the SOS
  upsertSosRetryQueueItem(job);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const deferred: QueuedSosAlertJob = {
      ...job,
      attempts: job.attempts + 1,
      lastAttemptAt: Date.now(),
      nextRetryAt: Date.now() + SOS_RETRY_INTERVAL_MS,
      lastError: 'Device is offline. Retrying automatically every 2 minutes.',
    };
    upsertSosRetryQueueItem(deferred);
    return {
      delivered: false,
      queuedForRetry: true,
      tableMissing: false,
      alert: null,
      queuedJob: deferred,
      error: deferred.lastError,
    };
  }

  let voiceUrl = job.uploadedVoiceUrl;
  let voicePath = job.uploadedVoicePath;
  let photoUrl = job.uploadedPhotoUrl ?? null;
  let photoPath = job.uploadedPhotoPath ?? null;

  try {
    if (job.voiceNoteDataUrl && !voiceUrl) {
      const audioBlob = await dataUrlToBlob(job.voiceNoteDataUrl);
      const uploaded = await uploadSosVoiceNoteToSupabase(job.senderId, audioBlob);
      voiceUrl = uploaded.publicUrl;
      voicePath = uploaded.storagePath;
    }

    if (job.photoDataUrl && !photoUrl) {
      const photoBlob = await dataUrlToBlob(job.photoDataUrl);
      const uploadedPhoto = await uploadSosPhotoToSupabase(
        job.senderId,
        photoBlob
      );
      photoUrl = uploadedPhoto.publicUrl;
      photoPath = uploadedPhoto.storagePath;
    }

    const nowIso = new Date().toISOString();
    let { data, error } = await supabase
      .from('sos_alerts')
      .upsert(
        {
          id: job.alertId,
          sender_id: job.senderId,
          recipient_ids: job.recipientIds,
          status: 'active',
          emergency_text: job.emergencyText,
          voice_note_url: voiceUrl,
          voice_note_path: voicePath,
          photo_url: photoUrl,
          photo_path: photoPath,
          latitude: job.latitude,
          longitude: job.longitude,
          accuracy_meters: job.accuracyMeters,
          created_at: job.createdAt,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        Boolean(error.message?.includes('photo_url')) ||
        Boolean(error.message?.includes('photo_path')))
    ) {
      // Fallback if DB has not run updated SQL with photo_url/photo_path columns yet
      const fallbackUpsert = await supabase
        .from('sos_alerts')
        .upsert(
          {
            id: job.alertId,
            sender_id: job.senderId,
            recipient_ids: job.recipientIds,
            status: 'active',
            emergency_text: job.emergencyText,
            voice_note_url: voiceUrl,
            voice_note_path: voicePath,
            latitude: job.latitude,
            longitude: job.longitude,
            accuracy_meters: job.accuracyMeters,
            created_at: job.createdAt,
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();
      data = fallbackUpsert.data;
      error = fallbackUpsert.error;
    }

    if (error) {
      const missingTable =
        isSchemaMissingError(error) ||
        error.code === '42P01' ||
        Boolean(error.message && error.message.includes('sos_alerts'));

      const deferred: QueuedSosAlertJob = {
        ...job,
        uploadedVoiceUrl: voiceUrl,
        uploadedVoicePath: voicePath,
        uploadedPhotoUrl: photoUrl,
        uploadedPhotoPath: photoPath,
        attempts: job.attempts + 1,
        lastAttemptAt: Date.now(),
        nextRetryAt: Date.now() + SOS_RETRY_INTERVAL_MS,
        lastError: missingTable
          ? 'SOS database table not created yet (run SOS & Settings SQL in Super Admin Dashboard).'
          : isNetworkError(error)
            ? 'Weak network signal. Retrying automatically every 2 minutes.'
            : error.message,
      };
      upsertSosRetryQueueItem(deferred);

      return {
        delivered: false,
        queuedForRetry: !missingTable,
        tableMissing: missingTable,
        alert: null,
        queuedJob: deferred,
        error: deferred.lastError,
      };
    }

    let savedAlert = data as SosAlertRecord;

    // Guarantee photo_url/photo_path are written on the active row if an older trigger/upsert left them out
    if (photoUrl && savedAlert.photo_url !== photoUrl) {
      const { data: patchedData } = await supabase
        .from('sos_alerts')
        .update({
          photo_url: photoUrl,
          photo_path: photoPath,
          updated_at: new Date().toISOString(),
        })
        .eq('id', savedAlert.id)
        .select('*')
        .maybeSingle();
      if (patchedData) {
        savedAlert = patchedData as SosAlertRecord;
      }
    }

    removeSosRetryQueueItem(job.alertId, job.senderId);

    // Notify all recipients (Super Admin + selected trusted family contacts) via push notifications
    const recipientList = Array.from(
      new Set([...(savedAlert.recipient_ids || []), ...job.recipientIds])
    ).filter((id) => id && id !== job.senderId);

    const previewBody =
      savedAlert.emergency_text?.trim() ||
      (savedAlert.photo_url
        ? 'Attached emergency SOS photo evidence & GPS location!'
        : savedAlert.voice_note_url
          ? 'Sent an emergency SOS voice note & GPS location!'
          : 'Triggered an emergency SOS alert with live GPS location!');

    void Promise.allSettled(
      recipientList.map((recipientId) =>
        triggerServerPushNotification({
          receiverId: recipientId,
          senderId: job.senderId,
          senderName: job.senderName,
          title: `🚨 SOS Emergency: ${job.senderName}`,
          body: previewBody,
          eventType: 'sos_emergency',
          alertId: savedAlert.id,
          urgentAlarm: true,
        })
      )
    );

    return {
      delivered: true,
      queuedForRetry: false,
      tableMissing: false,
      alert: savedAlert,
      queuedJob: null,
      error: null,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'Weak network signal. Retrying automatically every 2 minutes.';
    const deferred: QueuedSosAlertJob = {
      ...job,
      uploadedVoiceUrl: voiceUrl,
      uploadedVoicePath: voicePath,
      uploadedPhotoUrl: photoUrl,
      uploadedPhotoPath: photoPath,
      attempts: job.attempts + 1,
      lastAttemptAt: Date.now(),
      nextRetryAt: Date.now() + SOS_RETRY_INTERVAL_MS,
      lastError: errMsg,
    };
    upsertSosRetryQueueItem(deferred);

    return {
      delivered: false,
      queuedForRetry: true,
      tableMissing: false,
      alert: null,
      queuedJob: deferred,
      error: errMsg,
    };
  }
}

export async function processSosRetryQueue(
  uid: string,
  options?: { forceAll?: boolean }
): Promise<{
  deliveredAlerts: SosAlertRecord[];
  remainingJobs: QueuedSosAlertJob[];
  tableMissing: boolean;
}> {
  const jobs = readSosRetryQueue(uid);
  const now = Date.now();
  const deliveredAlerts: SosAlertRecord[] = [];
  let tableMissing = false;

  for (const job of jobs) {
    if (!options?.forceAll && job.nextRetryAt > now) {
      continue;
    }
    const res = await dispatchOrQueueSosAlert(job);
    if (res.delivered && res.alert) {
      deliveredAlerts.push(res.alert);
    } else if (res.tableMissing) {
      tableMissing = true;
    }
  }

  return {
    deliveredAlerts,
    remainingJobs: readSosRetryQueue(uid),
    tableMissing,
  };
}

/**
 * Synthesizes a loud, unmistakable two-tone + sweeping Emergency Siren ringtone
 * using Web Audio API (zero external MP3 files required) paired with repeating
 * mobile vibration [600, 200, 600, 200, 1000].
 */
export function startSosSirenRingtone(options?: {
  maxDurationMs?: number;
  onAutoStop?: () => void;
  title?: string;
  body?: string;
  kind?: 'sos' | 'overdue' | 'moved';
}): () => void {
  let stopped = false;
  let cycleIntervalId: number | null = null;
  let maxTimerId: number | null = null;
  let audioCtx: AudioContext | null = null;
  let unlockAttached = false;

  void startNativeEmergencySiren({
    title: options?.title || 'SOS Emergency Alert',
    body:
      options?.body ||
      'Family member needs urgent help! Tap to open app & view live GPS.',
    kind: options?.kind || 'sos',
    maxDurationMs: options?.maxDurationMs || 120_000,
  });

  const tryUnlockAudio = () => {
    if (stopped || !audioCtx) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => undefined);
    }
  };

  const detachUnlockListeners = () => {
    if (!unlockAttached || typeof window === 'undefined') return;
    unlockAttached = false;
    window.removeEventListener('pointerdown', tryUnlockAudio, true);
    window.removeEventListener('keydown', tryUnlockAudio, true);
    window.removeEventListener('touchstart', tryUnlockAudio, true);
  };

  const ensureUnlockListeners = () => {
    if (unlockAttached || typeof window === 'undefined') return;
    unlockAttached = true;
    window.addEventListener('pointerdown', tryUnlockAudio, true);
    window.addEventListener('keydown', tryUnlockAudio, true);
    window.addEventListener('touchstart', tryUnlockAudio, true);
  };

  const playSirenCycle = () => {
    if (stopped || typeof window === 'undefined') return;

    if (typeof navigator !== 'undefined') {
      try {
        navigator.vibrate?.(SOS_VIBRATION_PATTERN);
      } catch {
        // Ignore vibration unsupported errors
      }
    }

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;

      if (!audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        ensureUnlockListeners();
        void audioCtx.resume().catch(() => undefined);
      } else {
        detachUnlockListeners();
      }

      const ctx = audioCtx;
      const now = ctx.currentTime + 0.02;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, now);
      compressor.knee.setValueAtTime(18, now);
      compressor.ratio.setValueAtTime(6, now);
      compressor.attack.setValueAtTime(0.005, now);
      compressor.release.setValueAtTime(0.15, now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, now);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(0.85, now + 0.04);
      masterGain.gain.setValueAtTime(0.85, now + 2.15);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.35);

      filter.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Primary sweeping + two-tone emergency siren oscillator
      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      // 0.00 -> 0.55s: Urgent upward sweep (660 Hz -> 1180 Hz)
      oscMain.frequency.setValueAtTime(660, now);
      oscMain.frequency.exponentialRampToValueAtTime(1180, now + 0.55);
      // 0.55 -> 1.10s: Urgent downward sweep (1180 Hz -> 680 Hz)
      oscMain.frequency.exponentialRampToValueAtTime(680, now + 1.1);
      // 1.10 -> 2.30s: Sharp two-tone emergency alternating siren (980 Hz / 740 Hz)
      oscMain.frequency.setValueAtTime(980, now + 1.18);
      oscMain.frequency.setValueAtTime(740, now + 1.46);
      oscMain.frequency.setValueAtTime(980, now + 1.74);
      oscMain.frequency.setValueAtTime(740, now + 2.02);

      // Sub-harmonic triangle body oscillator for phone speaker clarity
      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.setValueAtTime(330, now);
      oscSub.frequency.exponentialRampToValueAtTime(590, now + 0.55);
      oscSub.frequency.exponentialRampToValueAtTime(340, now + 1.1);
      oscSub.frequency.setValueAtTime(490, now + 1.18);
      oscSub.frequency.setValueAtTime(370, now + 1.46);
      oscSub.frequency.setValueAtTime(490, now + 1.74);
      oscSub.frequency.setValueAtTime(370, now + 2.02);

      const mainGain = ctx.createGain();
      mainGain.gain.setValueAtTime(0.65, now);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.45, now);

      oscMain.connect(mainGain);
      oscSub.connect(subGain);
      mainGain.connect(filter);
      subGain.connect(filter);

      oscMain.start(now);
      oscSub.start(now);
      oscMain.stop(now + 2.38);
      oscSub.stop(now + 2.38);
    } catch {
      // Autoplay policies may block audio until first user gesture; vibration still fires
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    detachUnlockListeners();

    if (cycleIntervalId !== null && typeof window !== 'undefined') {
      window.clearInterval(cycleIntervalId);
      cycleIntervalId = null;
    }
    if (maxTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(maxTimerId);
      maxTimerId = null;
    }
    if (typeof navigator !== 'undefined') {
      try {
        navigator.vibrate?.(0);
      } catch {
        // ignore
      }
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => undefined);
      audioCtx = null;
    }
    void stopNativeEmergencySiren();
  };

  playSirenCycle();
  if (typeof window !== 'undefined') {
    cycleIntervalId = window.setInterval(playSirenCycle, 2500);
    if (options?.maxDurationMs && options.maxDurationMs > 0) {
      maxTimerId = window.setTimeout(() => {
        stop();
        options.onAutoStop?.();
      }, options.maxDurationMs);
    }
  }

  return stop;
}

export async function refreshActiveSosGpsLocation(
  alertId: string,
  location: CapturedGpsLocation
): Promise<{
  ok: boolean;
  alert: SosAlertRecord | null;
  error: string | null;
}> {
  if (!alertId) {
    return { ok: false, alert: null, error: 'Missing SOS alert ID.' };
  }

  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from('sos_alerts')
      .update({
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy_meters: location.accuracyMeters,
        updated_at: nowIso,
      })
      .eq('id', alertId)
      .eq('status', 'active')
      .select('*')
      .maybeSingle();

    if (error) {
      return { ok: false, alert: null, error: error.message };
    }
    return {
      ok: Boolean(data),
      alert: (data as SosAlertRecord | null) ?? null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      alert: null,
      error: err instanceof Error ? err.message : 'Unable to refresh GPS pin.',
    };
  }
}

export async function acknowledgeSosAlertInDb(
  alertId: string,
  actorId: string,
  note?: string | null
): Promise<{
  ok: boolean;
  alert: SosAlertRecord | null;
  missingAckColumns: boolean;
  error: string | null;
}> {
  const nowIso = new Date().toISOString();
  const cleanNote =
    typeof note === 'string' && note.trim().length > 0
      ? note.trim().slice(0, 240)
      : null;

  try {
    const { data, error } = await supabase
      .from('sos_alerts')
      .update({
        acknowledged_by: actorId,
        acknowledged_at: nowIso,
        acknowledgement_note: cleanNote,
        updated_at: nowIso,
      })
      .eq('id', alertId)
      .select('*')
      .maybeSingle();

    if (error) {
      const missingAckColumns =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        Boolean(error.message?.includes('acknowledged_by')) ||
        Boolean(error.message?.includes('acknowledgement_note'));

      return {
        ok: false,
        alert: null,
        missingAckColumns,
        error: error.message,
      };
    }

    return {
      ok: true,
      alert: (data as SosAlertRecord | null) ?? null,
      missingAckColumns: false,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      alert: null,
      missingAckColumns: false,
      error:
        err instanceof Error ? err.message : 'Could not acknowledge SOS alert.',
    };
  }
}

export async function resolveSosAlertInDb(
  alertId: string,
  actorId: string,
  resolutionNote: string
): Promise<{
  ok: boolean;
  alert: SosAlertRecord | null;
  tableMissing: boolean;
  missingResolutionNoteColumn: boolean;
  error: string | null;
}> {
  const cleanNote = resolutionNote.trim().slice(0, 400);
  if (cleanNote.length < MIN_SOS_RESOLUTION_NOTE_LENGTH) {
    return {
      ok: false,
      alert: null,
      tableMissing: false,
      missingResolutionNoteColumn: false,
      error: `Please enter a resolution comment (at least ${MIN_SOS_RESOLUTION_NOTE_LENGTH} characters).`,
    };
  }

  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from('sos_alerts')
      .update({
        status: 'resolved',
        resolved_by: actorId,
        resolved_at: nowIso,
        resolution_note: cleanNote,
        updated_at: nowIso,
      })
      .eq('id', alertId)
      .select('*')
      .maybeSingle();

    if (!error) {
      return {
        ok: true,
        alert: (data as SosAlertRecord | null) ?? null,
        tableMissing: false,
        missingResolutionNoteColumn: false,
        error: null,
      };
    }

    const missingResolutionNoteColumn =
      error.code === '42703' ||
      error.code === 'PGRST204' ||
      Boolean(error.message?.includes('resolution_note'));

    if (missingResolutionNoteColumn) {
      // Fallback update without resolution_note if Super Admin hasn't run updated SQL yet
      const fallbackRes = await supabase
        .from('sos_alerts')
        .update({
          status: 'resolved',
          resolved_by: actorId,
          resolved_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', alertId)
        .select('*')
        .maybeSingle();

      if (!fallbackRes.error) {
        return {
          ok: true,
          alert: (fallbackRes.data as SosAlertRecord | null) ?? null,
          tableMissing: false,
          missingResolutionNoteColumn: true,
          error: null,
        };
      }
      return {
        ok: false,
        alert: null,
        tableMissing: false,
        missingResolutionNoteColumn: true,
        error: fallbackRes.error.message,
      };
    }

    const tableMissing =
      isSchemaMissingError(error) ||
      error.code === '42P01' ||
      Boolean(error.message?.includes('sos_alerts'));

    return {
      ok: false,
      alert: null,
      tableMissing,
      missingResolutionNoteColumn: false,
      error: error.message,
    };
  } catch (err) {
    return {
      ok: false,
      alert: null,
      tableMissing: false,
      missingResolutionNoteColumn: false,
      error:
        err instanceof Error ? err.message : 'Could not mark SOS as resolved.',
    };
  }
}
