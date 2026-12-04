import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cross,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Phone,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  blobToDataUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsNearbySearchUrl,
  buildGoogleMapsPinUrl,
  buildSosDispatchShareText,
  buildWhatsAppShareUrl,
  captureCurrentGpsLocation,
  CapturedGpsLocation,
  compressSosPhotoEvidence,
  createSosAlertId,
  fetchNearbyEmergencyPlaces,
  formatPlaceDistance,
  MIN_SOS_RESOLUTION_NOTE_LENGTH,
  NearbyEmergencyPlace,
  QueuedSosAlertJob,
  requestSosAiTriage,
  resolveSosPhotoFallbackUrl,
  reverseGeocodeSosAddress,
  sanitizeTelHref,
  SOS_EMERGENCY_PRESETS,
  SOS_RESOLUTION_QUICK_REASONS,
  SosAiTriageResult,
  SosReverseGeocodedAddress,
} from '../lib/sosEmergency';
import { formatBytesCompact } from '../lib/mediaOptimization';
import { formatMemberRelationAndTitle } from '../lib/profileUtils';
import {
  FamilyProfile,
  isProtectedSuperAdmin,
  SosAlertRecord,
} from '../lib/supabase';
import { useBackHandler } from '../lib/backNavigation';
import { Avatar } from './Avatar';

interface SosDispatchAssistantCardProps {
  alertId: string;
  personName: string;
  emergencyText: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters?: number | null;
  photoDataUrl?: string | null;
  photoUrl?: string | null;
  photoMime?: string | null;
  autoLoad: boolean;
  variant?: 'responder' | 'sender';
  preloadedHospitals?: NearbyEmergencyPlace[];
  preloadedPoliceStations?: NearbyEmergencyPlace[];
  preloadedPlacesLoading?: boolean;
  preloadedPlacesError?: string | null;
  onRefreshPlaces?: () => void;
}

const SosDispatchAssistantCard: React.FC<SosDispatchAssistantCardProps> = ({
  alertId,
  personName,
  emergencyText,
  latitude,
  longitude,
  accuracyMeters = null,
  photoDataUrl = null,
  photoUrl = null,
  photoMime = null,
  autoLoad,
  variant = 'responder',
  preloadedHospitals,
  preloadedPoliceStations,
  preloadedPlacesLoading,
  preloadedPlacesError,
  onRefreshPlaces,
}) => {
  const [activated, setActivated] = useState<boolean>(autoLoad);
  const [address, setAddress] = useState<SosReverseGeocodedAddress | null>(null);
  const [addressLoading, setAddressLoading] = useState<boolean>(false);

  const [triage, setTriage] = useState<SosAiTriageResult | null>(null);
  const [triageLoading, setTriageLoading] = useState<boolean>(false);

  const [internalHospitals, setInternalHospitals] = useState<
    NearbyEmergencyPlace[]
  >([]);
  const [internalPolice, setInternalPolice] = useState<NearbyEmergencyPlace[]>(
    []
  );
  const [internalPlacesLoading, setInternalPlacesLoading] =
    useState<boolean>(false);
  const [internalPlacesError, setInternalPlacesError] = useState<string | null>(
    null
  );
  const [copiedDispatch, setCopiedDispatch] = useState<boolean>(false);

  const usesPreloadedPlaces = preloadedHospitals !== undefined;
  const hospitals = usesPreloadedPlaces
    ? preloadedHospitals || []
    : internalHospitals;
  const policeStations = usesPreloadedPlaces
    ? preloadedPoliceStations || []
    : internalPolice;
  const placesLoading = usesPreloadedPlaces
    ? Boolean(preloadedPlacesLoading)
    : internalPlacesLoading;
  const placesError = usesPreloadedPlaces
    ? preloadedPlacesError || null
    : internalPlacesError;

  const hasCoords =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);

  useEffect(() => {
    if (autoLoad) {
      setActivated(true);
    }
  }, [autoLoad]);

  // 1. Reverse-geocode street & locality via OpenStreetMap Nominatim (free)
  useEffect(() => {
    if (!activated || !hasCoords || latitude === null || longitude === null) {
      return;
    }
    let cancelled = false;
    setAddressLoading(true);
    void reverseGeocodeSosAddress(latitude, longitude).then((res) => {
      if (cancelled) return;
      setAddress(res);
      setAddressLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activated, hasCoords, latitude, longitude]);

  // 2. Fetch nearest Hospitals & Police within 5 km via Overpass (when not already passed from SosEmergencyModal)
  const loadInternalPlaces = useCallback(
    async (force = false) => {
      if (
        usesPreloadedPlaces ||
        !hasCoords ||
        latitude === null ||
        longitude === null
      ) {
        return;
      }
      setInternalPlacesLoading(true);
      setInternalPlacesError(null);
      const res = await fetchNearbyEmergencyPlaces(latitude, longitude, {
        force,
      });
      setInternalHospitals(res.hospitals);
      setInternalPolice(res.policeStations);
      setInternalPlacesError(res.error);
      setInternalPlacesLoading(false);
    },
    [hasCoords, latitude, longitude, usesPreloadedPlaces]
  );

  useEffect(() => {
    if (!activated || usesPreloadedPlaces || !hasCoords) return;
    void loadInternalPlaces(false);
  }, [activated, hasCoords, loadInternalPlaces, usesPreloadedPlaces]);

  // 3. AI Incident Triage (debounced slightly so typing notes never spams API)
  const runTriage = useCallback(
    async (forceRefresh = false) => {
      if (!activated) return;
      setTriageLoading(true);
      const result = await requestSosAiTriage({
        alertId,
        emergencyText,
        photoDataUrl,
        photoUrl,
        mimeType: photoMime,
        addressLabel: address?.formattedAddress || null,
        forceRefresh,
      });
      setTriage(result);
      setTriageLoading(false);
    },
    [
      activated,
      address?.formattedAddress,
      alertId,
      emergencyText,
      photoDataUrl,
      photoMime,
      photoUrl,
    ]
  );

  useEffect(() => {
    if (!activated) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setTriageLoading(true);
      void requestSosAiTriage({
        alertId,
        emergencyText,
        photoDataUrl,
        photoUrl,
        mimeType: photoMime,
        addressLabel: address?.formattedAddress || null,
      }).then((result) => {
        if (cancelled) return;
        setTriage(result);
        setTriageLoading(false);
      });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activated,
    address?.formattedAddress,
    alertId,
    emergencyText,
    photoDataUrl,
    photoMime,
    photoUrl,
  ]);

  const nearestHospital = hospitals[0] ?? null;
  const nearestPolice = policeStations[0] ?? null;

  const shareText = useMemo(
    () =>
      buildSosDispatchShareText({
        personName,
        emergencyText,
        triage,
        address,
        latitude,
        longitude,
        nearestHospital,
        nearestPolice,
      }),
    [
      address,
      emergencyText,
      latitude,
      longitude,
      nearestHospital,
      nearestPolice,
      personName,
      triage,
    ]
  );

  const whatsappUrl = useMemo(
    () => buildWhatsAppShareUrl(shareText),
    [shareText]
  );
  const directionsToSosUrl = useMemo(
    () => buildGoogleMapsDirectionsUrl(latitude, longitude),
    [latitude, longitude]
  );

  const handleNativeShareOrCopy = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `SOS Dispatch — ${personName}`,
          text: shareText,
        });
        return;
      } catch {
        // Fall through to clipboard copy if user dismissed or share blocked in iframe
      }
    }
    try {
      await navigator.clipboard?.writeText(shareText);
      setCopiedDispatch(true);
      window.setTimeout(() => setCopiedDispatch(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!activated) {
    return (
      <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#4A6355]">
          <Sparkles className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
          <span>AI Dispatch &amp; Nearby Hospitals/Police available on demand</span>
        </div>
        <button
          type="button"
          onClick={() => setActivated(true)}
          className="min-h-[34px] px-3 py-1 rounded-lg border border-[#15803D]/35 bg-white hover:bg-[#F2F6F3] text-[#14532D] text-xs font-semibold flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#15803D]" />
          <span>Run AI Triage &amp; Nearby Dispatch</span>
        </button>
      </div>
    );
  }

  const urgencyBadgeClass =
    triage?.urgency === 'Critical'
      ? 'bg-red-600 text-white'
      : triage?.urgency === 'Medium'
        ? 'bg-sky-600 text-white'
        : 'bg-amber-600 text-white';

  const displayedNearbyPlaces = [
    ...hospitals.slice(0, 2),
    ...policeStations.slice(0, 2),
  ].sort((a, b) => a.distanceKm - b.distanceKm);

  return (
    <div className="rounded-2xl border border-[#E2EBE4] bg-white p-3.5 space-y-3 shadow-2xs">
      {/* Header & Urgency / Incident Type Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F2419]">
            <Sparkles className="w-3.5 h-3.5 text-[#15803D]" />
            <span>AI SOS Dispatch</span>
          </span>
          {triage && (
            <>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${urgencyBadgeClass}`}
              >
                {triage.urgency}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#F2F6F3] border border-[#E2EBE4] text-[11px] font-semibold text-[#14532D]">
                {triage.incidentType}
              </span>
              {triage.aiFallback && (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                  Instant Triage
                </span>
              )}
            </>
          )}
        </div>

        <button
          type="button"
          disabled={triageLoading}
          onClick={() => void runTriage(true)}
          aria-label="Refresh AI Triage"
          className="min-h-[30px] px-2 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#4A6355] inline-flex items-center gap-1 disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3 h-3 ${triageLoading ? 'animate-spin text-[#15803D]' : ''}`}
          />
          <span>{triageLoading ? 'Analyzing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* 2-Line Actionable Summary */}
      {triageLoading && !triage ? (
        <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5 text-xs text-[#4A6355] flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D] shrink-0" />
          <span>Running AI incident triage on SOS note &amp; evidence...</span>
        </div>
      ) : triage ? (
        <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5 space-y-1 text-xs">
          <p className="font-semibold text-[#0F2419] leading-snug">
            {triage.summaryLines[0]}
          </p>
          <p className="text-[#14532D] font-medium leading-snug">
            {triage.summaryLines[1]}
          </p>
        </div>
      ) : null}

      {/* Exact Street / Locality Address + Coordinates + Directions */}
      {hasCoords && (
        <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                {addressLoading && !address ? (
                  <p className="text-xs text-[#4A6355]">
                    Resolving exact street &amp; locality address...
                  </p>
                ) : address?.formattedAddress ? (
                  <p className="text-xs font-semibold text-[#0F2419] leading-snug">
                    {address.formattedAddress}
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[#4A6355]">
                    Street address lookup unavailable
                  </p>
                )}
                <p className="text-[11px] font-mono tabular-nums text-[#4A6355]">
                  {latitude!.toFixed(5)}, {longitude!.toFixed(5)}
                  {typeof accuracyMeters === 'number'
                    ? ` (±${accuracyMeters}m)`
                    : ''}
                </p>
              </div>
            </div>

            {directionsToSosUrl && (
              <a
                href={directionsToSosUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <Navigation className="w-3 h-3" />
                <span>Directions</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Responder One-Tap India Helplines + Nearest Hospital & Police Cards */}
      {variant === 'responder' && (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            <a
              href="tel:112"
              className="min-h-[38px] px-2 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold flex items-center justify-center gap-1 text-center"
            >
              <Phone className="w-3 h-3 shrink-0" />
              <span>112 SOS</span>
            </a>
            <a
              href="tel:108"
              className="min-h-[38px] px-2 py-1.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-[11px] font-bold flex items-center justify-center gap-1 text-center"
            >
              <Cross className="w-3 h-3 text-red-400 shrink-0" />
              <span>108 Amb</span>
            </a>
            <a
              href="tel:100"
              className="min-h-[38px] px-2 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-bold flex items-center justify-center gap-1 text-center"
            >
              <ShieldAlert className="w-3 h-3 shrink-0" />
              <span>100 Police</span>
            </a>
          </div>

          {hasCoords && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#4A6355]">
                  Nearest Hospitals &amp; Police (within 5 km)
                </p>
                <button
                  type="button"
                  disabled={placesLoading}
                  onClick={() =>
                    usesPreloadedPlaces
                      ? onRefreshPlaces?.()
                      : void loadInternalPlaces(true)
                  }
                  className="text-[11px] font-semibold text-[#15803D] hover:underline disabled:opacity-50"
                >
                  {placesLoading ? 'Searching...' : 'Refresh Map'}
                </button>
              </div>

              {placesLoading && displayedNearbyPlaces.length === 0 ? (
                <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 text-xs text-[#4A6355] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" />
                  <span>Finding nearest hospitals &amp; police stations...</span>
                </div>
              ) : placesError && displayedNearbyPlaces.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <a
                    href={buildGoogleMapsNearbySearchUrl(
                      'hospital',
                      latitude,
                      longitude
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] text-[#0C4A6E] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span>Nearest Hospital (Maps)</span>
                  </a>
                  <a
                    href={buildGoogleMapsNearbySearchUrl(
                      'police station',
                      latitude,
                      longitude
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] text-[#0C4A6E] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                    <span>Nearest Police (Maps)</span>
                  </a>
                </div>
              ) : displayedNearbyPlaces.length > 0 ? (
                <div className="space-y-1.5">
                  {displayedNearbyPlaces.map((place) => {
                    const directTel = sanitizeTelHref(place.phone);
                    const fallbackTel =
                      place.category === 'police' ? 'tel:100' : 'tel:108';
                    const placeDirUrl =
                      buildGoogleMapsDirectionsUrl(
                        place.latitude,
                        place.longitude
                      ) || place.mapsUrl;

                    return (
                      <div
                        key={place.id}
                        className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                place.category === 'police'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {place.category === 'police'
                                ? 'Police'
                                : 'Hospital'}
                            </span>
                            <p className="text-xs font-semibold text-[#0F2419] truncate">
                              {place.name}
                            </p>
                          </div>
                          <p className="text-[11px] text-[#4A6355] font-mono tabular-nums truncate">
                            {formatPlaceDistance(place.distanceKm)}
                            {place.address ? ` · ${place.address}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={directTel || fallbackTel}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Phone className="w-3 h-3" />
                            <span>
                              {directTel
                                ? 'Call'
                                : place.category === 'police'
                                  ? '100'
                                  : '108'}
                            </span>
                          </a>
                          <a
                            href={placeDirUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Navigation className="w-3 h-3 text-[#0284C7]" />
                            <span>Directions</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-[#4A6355]">
                  No mapped hospitals or police stations within 5 km on OpenStreetMap.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {/* Sender quick summary of top Hospital & Police */}
      {variant === 'sender' && (nearestHospital || nearestPolice) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {nearestHospital && (
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-red-700">
                  Nearest Hospital · {formatPlaceDistance(nearestHospital.distanceKm)}
                </p>
                <p className="text-xs font-semibold text-[#0F2419] truncate">
                  {nearestHospital.name}
                </p>
              </div>
              <a
                href={
                  buildGoogleMapsDirectionsUrl(
                    nearestHospital.latitude,
                    nearestHospital.longitude
                  ) || nearestHospital.mapsUrl
                }
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0284C7] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <Navigation className="w-3 h-3" />
                <span>Go</span>
              </a>
            </div>
          )}
          {nearestPolice && (
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-sky-800">
                  Nearest Police · {formatPlaceDistance(nearestPolice.distanceKm)}
                </p>
                <p className="text-xs font-semibold text-[#0F2419] truncate">
                  {nearestPolice.name}
                </p>
              </div>
              <a
                href={
                  buildGoogleMapsDirectionsUrl(
                    nearestPolice.latitude,
                    nearestPolice.longitude
                  ) || nearestPolice.mapsUrl
                }
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0284C7] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <Navigation className="w-3 h-3" />
                <span>Go</span>
              </a>
            </div>
          )}
        </div>
      )}

      {/* One-Tap WhatsApp & Share Dispatch Summary */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-[160px] min-h-[38px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" />
          <span>Share via WhatsApp</span>
          <ExternalLink className="w-3 h-3 opacity-85 shrink-0" />
        </a>

        <button
          type="button"
          onClick={() => void handleNativeShareOrCopy()}
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          {copiedDispatch ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#15803D]" />
              <span className="text-[#15803D]">Copied Dispatch</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#4A6355]" />
              <span>Copy / Share Dispatch</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};

interface SosAlertsFeedProps {
  alerts: SosAlertRecord[];
  profiles: FamilyProfile[];
  currentUserId: string;
  onAcknowledgeAlert?: (alertId: string, note?: string) => Promise<void>;
  acknowledgingId?: string | null;
  onResolveAlert: (alertId: string) => Promise<boolean | void>;
  resolvingId?: string | null;
  emptyTitle?: string;
  emptySubtitle?: string;
}

export const SosAlertsFeed: React.FC<SosAlertsFeedProps> = ({
  alerts,
  profiles,
  currentUserId,
  onAcknowledgeAlert,
  acknowledgingId = null,
  onResolveAlert,
  resolvingId = null,
  emptyTitle = 'No SOS Alerts',
  emptySubtitle = 'Emergency SOS alerts sent to you or triggered by you will appear here with GPS pin and voice note.',
}) => {
  const [ackNotes, setAckNotes] = useState<Record<string, string>>({});
  const [lightboxAlert, setLightboxAlert] = useState<SosAlertRecord | null>(null);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(
    null
  );
  const [fallbackPhotoUrls, setFallbackPhotoUrls] = useState<
    Record<string, string>
  >({});

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  useEffect(() => {
    if (!lightboxAlert) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxAlert(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxAlert]);

  useBackHandler(Boolean(lightboxAlert), () => setLightboxAlert(null), 40);

  const handlePhotoLoadError = useCallback(
    async (alert: SosAlertRecord) => {
      if (!alert.photo_path || fallbackPhotoUrls[alert.id]) return;
      const signed = await resolveSosPhotoFallbackUrl(alert.photo_path);
      if (signed) {
        setFallbackPhotoUrls((prev) => ({
          ...prev,
          [alert.id]: signed,
        }));
      }
    },
    [fallbackPhotoUrls]
  );

  const handleDownloadSosPhoto = useCallback(
    async (alert: SosAlertRecord) => {
      const targetUrl = fallbackPhotoUrls[alert.id] || alert.photo_url;
      if (!targetUrl) return;
      setDownloadingPhotoId(alert.id);
      try {
        const response = await fetch(targetUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const mime = blob.type.toLowerCase();
        const ext = mime.includes('webp')
          ? 'webp'
          : mime.includes('png')
            ? 'png'
            : 'jpg';
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `sos-evidence-${alert.id.slice(0, 8)}.${ext}`;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      } catch {
        const a = document.createElement('a');
        a.href = targetUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } finally {
        setDownloadingPhotoId((curr) => (curr === alert.id ? null : curr));
      }
    },
    [fallbackPhotoUrls]
  );

  if (alerts.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-6 text-center space-y-1.5">
        <div className="w-10 h-10 rounded-xl bg-white border border-[#E2EBE4] text-[#15803D] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-[#0F2419]">{emptyTitle}</p>
        <p className="text-xs text-[#4A6355] max-w-sm mx-auto leading-relaxed">
          {emptySubtitle}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {alerts.map((alert) => {
        const sender = profileById.get(alert.sender_id);
        const acknowledger = alert.acknowledged_by
          ? profileById.get(alert.acknowledged_by)
          : null;
        const resolver = alert.resolved_by
          ? profileById.get(alert.resolved_by)
          : null;
        const senderName =
          sender?.id === currentUserId
            ? `${sender.full_name} (You)`
            : sender?.full_name || 'Family Member';
        const acknowledgerName =
          acknowledger?.id === currentUserId
            ? 'You'
            : acknowledger?.full_name || 'Family Member';
        const ackTimeLabel = alert.acknowledged_at
          ? new Date(alert.acknowledged_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : null;
        const mapsUrl = buildGoogleMapsPinUrl(alert.latitude, alert.longitude);
        const isActive = alert.status === 'active';
        const isAcknowledged = Boolean(alert.acknowledged_by);
        const isBusy = resolvingId === alert.id;
        const isAckBusy = acknowledgingId === alert.id;
        const senderTel = sanitizeTelHref(sender?.phone);
        const canAcknowledge =
          isActive &&
          !isAcknowledged &&
          alert.sender_id !== currentUserId &&
          Boolean(onAcknowledgeAlert);

        return (
          <div
            key={alert.id}
            className={`rounded-2xl border p-4 space-y-3 transition-colors ${
              isActive
                ? isAcknowledged
                  ? 'border-sky-300 bg-sky-50/40 shadow-xs'
                  : 'border-red-300 bg-red-50/45 shadow-xs'
                : 'border-[#E2EBE4] bg-white'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={sender?.avatar_url}
                  name={sender?.full_name || 'Family Member'}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#0F2419] truncate">
                      {senderName}
                    </p>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                        isActive
                          ? 'bg-red-600 text-white'
                          : 'bg-[#DCFCE7] text-[#14532D]'
                      }`}
                    >
                      {isActive ? 'Active SOS' : 'Resolved'}
                    </span>
                    {isAcknowledged && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-100 text-sky-900 border border-sky-200">
                        Received by {acknowledgerName}
                        {ackTimeLabel ? ` at ${ackTimeLabel}` : ''}
                      </span>
                    )}
                    {isActive && !isAcknowledged && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                        Needs Receive
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#4A6355] truncate">
                    {sender
                      ? formatMemberRelationAndTitle(sender)
                      : 'Verified Member'}{' '}
                    ·{' '}
                    <span className="font-mono tabular-nums">
                      {new Date(alert.created_at).toLocaleString()}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {/* Emergency Text / Preset */}
            <div className="rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5 text-xs sm:text-sm text-[#0F2419] leading-relaxed">
              {alert.emergency_text?.trim()
                ? alert.emergency_text
                : 'Emergency SOS triggered without extra text.'}
            </div>

            {/* Recipient Receive / Acknowledgement Status Note */}
            {isAcknowledged && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950 space-y-0.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                  <span>
                    Received by {acknowledgerName}
                    {ackTimeLabel ? ` at ${ackTimeLabel}` : ''}
                    {isActive ? ' · Siren silenced on all phones' : ''}
                  </span>
                </p>
                {alert.acknowledgement_note && (
                  <p className="text-xs text-sky-900 pl-5">
                    “{alert.acknowledgement_note}”
                  </p>
                )}
              </div>
            )}

            {/* Playable SOS Voice Note */}
            {alert.voice_note_url && (
              <div className="rounded-xl border border-[#E2EBE4] bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F2419]">
                  <span className="flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-red-600 shrink-0" />
                    Emergency Voice Note
                  </span>
                  <a
                    href={alert.voice_note_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-[#15803D] hover:underline font-medium"
                  >
                    Open Audio
                  </a>
                </div>
                <audio
                  controls
                  preload="metadata"
                  src={alert.voice_note_url}
                  className="w-full h-10"
                />
              </div>
            )}

            {/* Emergency Photo Evidence Thumbnail + Lightbox + Download */}
            {(alert.photo_url || fallbackPhotoUrls[alert.id]) && (
              <div className="rounded-xl border border-[#E2EBE4] bg-white p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2419]">
                    <ImageIcon className="w-4 h-4 text-red-600 shrink-0" />
                    Emergency Photo Evidence
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLightboxAlert(alert)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[11px] font-semibold text-[#0F2419] flex items-center gap-1 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Full Screen</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingPhotoId === alert.id}
                      onClick={() => void handleDownloadSosPhoto(alert)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#0F2419] hover:bg-[#14532D] text-white text-[11px] font-semibold flex items-center gap-1 disabled:opacity-60 transition-colors"
                    >
                      {downloadingPhotoId === alert.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>Download</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxAlert(alert)}
                  className="group relative block w-full overflow-hidden rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] focus:outline-none focus:ring-2 focus:ring-[#15803D]"
                >
                  <img
                    src={fallbackPhotoUrls[alert.id] || alert.photo_url || ''}
                    alt={`Emergency SOS photo evidence from ${senderName}`}
                    loading="lazy"
                    onError={() => void handlePhotoLoadError(alert)}
                    className="w-full max-h-56 object-cover transition-transform duration-200 group-hover:scale-[1.01]"
                  />
                  <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-black/70 text-white text-[11px] font-medium backdrop-blur-xs">
                    Tap to view full screen
                  </span>
                </button>
              </div>
            )}

            {/* AI SOS Dispatch Card (Triage + Street Address + Nearest Hospital/Police + Helplines + WhatsApp Share) */}
            <SosDispatchAssistantCard
              alertId={alert.id}
              personName={sender?.full_name || 'Family Member'}
              emergencyText={alert.emergency_text}
              latitude={alert.latitude}
              longitude={alert.longitude}
              accuracyMeters={alert.accuracy_meters}
              photoUrl={fallbackPhotoUrls[alert.id] || alert.photo_url}
              autoLoad={isActive}
              variant="responder"
            />

            {/* Coordinates & Resolution Summary Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-[#4A6355] font-mono tabular-nums">
                <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0" />
                {typeof alert.latitude === 'number' &&
                typeof alert.longitude === 'number' ? (
                  <span>
                    {alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)}
                    {typeof alert.accuracy_meters === 'number'
                      ? ` (±${alert.accuracy_meters}m)`
                      : ''}
                    {isActive && alert.updated_at
                      ? ` · Updated ${new Date(alert.updated_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </span>
                ) : (
                  <span>GPS location unavailable</span>
                )}
              </div>

              {!isActive && alert.resolved_at && (
                <span className="text-[11px] text-[#15803D] font-medium">
                  Resolved by {resolver?.full_name || 'Family Member'} at{' '}
                  {new Date(alert.resolved_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {alert.resolution_note?.trim()
                    ? ` • Note: “${alert.resolution_note.trim()}”`
                    : ''}
                </span>
              )}
            </div>

            {!isActive && alert.resolution_note?.trim() && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 space-y-0.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                  <span>
                    Resolved by {resolver?.full_name || 'Family Member'}
                    {alert.resolved_at
                      ? ` at ${new Date(alert.resolved_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </span>
                </p>
                <p className="text-xs text-emerald-900 pl-5">
                  Note: “{alert.resolution_note.trim()}”
                </p>
              </div>
            )}

            {/* Call-Style Receive / Acknowledge Input & CTA (stops siren on all devices without prematurely resolving) */}
            {canAcknowledge && onAcknowledgeAlert && (
              <div className="rounded-xl border border-sky-200 bg-white p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#0F2419]">
                  Tap below to pick up &amp; silence the SOS siren on all phones while emergency stays active:
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={240}
                    value={ackNotes[alert.id] || ''}
                    onChange={(e) =>
                      setAckNotes((prev) => ({
                        ...prev,
                        [alert.id]: e.target.value,
                      }))
                    }
                    placeholder="Optional note (e.g. Main call/pahunch raha hoon)..."
                    className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-xs sm:text-sm text-[#0F2419] focus:outline-none focus:border-[#0284C7] focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={isAckBusy}
                    onClick={() =>
                      void onAcknowledgeAlert(alert.id, ackNotes[alert.id])
                    }
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60 transition-colors shadow-xs"
                  >
                    {isAckBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>Receive / I&rsquo;m On It (Acknowledge)</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[160px] min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>View on Google Maps</span>
                  <ExternalLink className="w-3 h-3 opacity-85 shrink-0" />
                </a>
              )}

              {senderTel && sender?.id !== currentUserId && (
                <a
                  href={senderTel}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                  <span>Call</span>
                </a>
              )}

              {isActive && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onResolveAlert(alert.id)}
                  className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors ${
                    canAcknowledge
                      ? 'border border-[#15803D] bg-white hover:bg-[#F2F6F3] text-[#14532D]'
                      : 'bg-[#15803D] hover:bg-[#14532D] text-white'
                  }`}
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Mark Resolved</span>
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* Full-Screen SOS Photo Evidence Lightbox */}
      {lightboxAlert &&
        (fallbackPhotoUrls[lightboxAlert.id] || lightboxAlert.photo_url) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Emergency SOS Photo Evidence Preview"
          onClick={() => setLightboxAlert(null)}
          className="fixed inset-0 z-[95] bg-black/95 backdrop-blur-xs flex flex-col"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 px-4 pb-3 pt-safe-header bg-black/75 border-b border-white/10 text-white shrink-0"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">
                {profileById.get(lightboxAlert.sender_id)?.full_name ||
                  'Family Member'}{' '}
                · SOS Photo Evidence
              </p>
              <p className="text-[11px] text-white/70 font-mono tabular-nums">
                {new Date(lightboxAlert.created_at).toLocaleString()}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={downloadingPhotoId === lightboxAlert.id}
                onClick={() => void handleDownloadSosPhoto(lightboxAlert)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
              >
                {downloadingPhotoId === lightboxAlert.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxAlert(null)}
                aria-label="Close full-screen photo"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
            <img
              src={
                fallbackPhotoUrls[lightboxAlert.id] ||
                lightboxAlert.photo_url ||
                ''
              }
              alt="Full-screen SOS emergency photo evidence"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[84dvh] object-contain rounded-xl shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface SosEmergencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: FamilyProfile;
  profiles: FamilyProfile[];
  trustedContactIds: string[];
  queuedJobs: QueuedSosAlertJob[];
  activeAlert?: SosAlertRecord | null;
  onDispatchSos: (payload: {
    alertId: string;
    emergencyText: string | null;
    latitude: number | null;
    longitude: number | null;
    accuracyMeters: number | null;
    voiceNoteDataUrl: string | null;
    voiceNoteMime: string | null;
    photoDataUrl?: string | null;
    photoMime?: string | null;
    createdAt: string;
  }) => Promise<{
    delivered: boolean;
    queuedForRetry: boolean;
    tableMissing: boolean;
    error: string | null;
    alert: SosAlertRecord | null;
  }>;
  onRetryQueuedNow: () => Promise<void>;
  onResolveAlert: (alertId: string) => Promise<boolean | void>;
}

export const SosEmergencyModal: React.FC<SosEmergencyModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  profiles,
  trustedContactIds,
  queuedJobs,
  activeAlert = null,
  onDispatchSos,
  onRetryQueuedNow,
  onResolveAlert,
}) => {
  const [alertId, setAlertId] = useState<string>(() => createSosAlertId());
  const [createdAtIso, setCreatedAtIso] = useState<string>(() =>
    new Date().toISOString()
  );

  const [gpsLocation, setGpsLocation] = useState<CapturedGpsLocation | null>(
    null
  );
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [customMessage, setCustomMessage] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<
    'sending' | 'sent' | 'queued' | 'error'
  >('sending');
  const [deliveryFeedback, setDeliveryFeedback] = useState<string | null>(null);
  const [retryingNow, setRetryingNow] = useState(false);
  const [resolvingSelf, setResolvingSelf] = useState(false);

  // Voice Note recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceAudioUrl, setVoiceAudioUrl] = useState<string | null>(null);
  const [voiceDataUrl, setVoiceDataUrl] = useState<string | null>(null);
  const [voiceMime, setVoiceMime] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Emergency Photo Evidence states
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string | null>(null);
  const [photoSizeBytes, setPhotoSizeBytes] = useState<number | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadStatus, setPhotoUploadStatus] = useState<
    'idle' | 'attached' | 'queued' | 'error'
  >('idle');
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Overpass Nearby Hospitals & Police Stations
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [hospitals, setHospitals] = useState<NearbyEmergencyPlace[]>([]);
  const [policeStations, setPoliceStations] = useState<NearbyEmergencyPlace[]>(
    []
  );
  const [placeTab, setPlaceTab] = useState<'all' | 'hospital' | 'police'>('all');

  const [retryCountdownSec, setRetryCountdownSec] = useState<number>(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const backCameraInputRef = useRef<HTMLInputElement | null>(null);
  const frontCameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const lastFetchedPlacesCoordRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  const latestPayloadRef = useRef({
    alertId,
    createdAtIso,
    emergencyText: '' as string,
    gpsLocation: null as CapturedGpsLocation | null,
    voiceDataUrl: null as string | null,
    voiceMime: null as string | null,
    photoDataUrl: null as string | null,
    photoMime: null as string | null,
  });

  useEffect(() => {
    latestPayloadRef.current = {
      alertId,
      createdAtIso,
      emergencyText: customMessage,
      gpsLocation,
      voiceDataUrl,
      voiceMime,
      photoDataUrl,
      photoMime,
    };
  }, [
    alertId,
    createdAtIso,
    customMessage,
    gpsLocation,
    voiceDataUrl,
    voiceMime,
    photoDataUrl,
    photoMime,
  ]);

  const recipientSummary = useMemo(() => {
    const admins = profiles.filter(
      (p) => p.id !== currentUser.id && isProtectedSuperAdmin(p)
    );
    const trusted = profiles.filter(
      (p) =>
        p.id !== currentUser.id &&
        !isProtectedSuperAdmin(p) &&
        trustedContactIds.includes(p.id) &&
        p.verification_status === 'verified'
    );
    return {
      admins,
      trusted,
      total: admins.length + trusted.length,
    };
  }, [profiles, currentUser.id, trustedContactIds]);

  const stopRecordingCleanup = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  }, []);

  const submitAlertPayload = useCallback(
    async (overrides?: {
      emergencyText?: string | null;
      location?: CapturedGpsLocation | null;
      voiceDataUrl?: string | null;
      voiceMime?: string | null;
      photoDataUrl?: string | null;
      photoMime?: string | null;
      alertId?: string;
      createdAtIso?: string;
    }) => {
      const curr = latestPayloadRef.current;
      const targetId = overrides?.alertId ?? curr.alertId;
      const targetCreated = overrides?.createdAtIso ?? curr.createdAtIso;
      const loc =
        overrides?.location !== undefined
          ? overrides.location
          : curr.gpsLocation;
      const text =
        overrides?.emergencyText !== undefined
          ? overrides.emergencyText
          : curr.emergencyText.trim() || null;
      const vData =
        overrides?.voiceDataUrl !== undefined
          ? overrides.voiceDataUrl
          : curr.voiceDataUrl;
      const vMime =
        overrides?.voiceMime !== undefined ? overrides.voiceMime : curr.voiceMime;
      const pData =
        overrides?.photoDataUrl !== undefined
          ? overrides.photoDataUrl
          : curr.photoDataUrl;
      const pMime =
        overrides?.photoMime !== undefined ? overrides.photoMime : curr.photoMime;

      setDeliveryStatus('sending');
      const res = await onDispatchSos({
        alertId: targetId,
        emergencyText: text,
        latitude: loc?.latitude ?? null,
        longitude: loc?.longitude ?? null,
        accuracyMeters: loc?.accuracyMeters ?? null,
        voiceNoteDataUrl: vData,
        voiceNoteMime: vMime,
        photoDataUrl: pData,
        photoMime: pMime,
        createdAt: targetCreated,
      });

      if (res.delivered) {
        setDeliveryStatus('sent');
        setDeliveryFeedback(
          `SOS sent to Super Admin${
            recipientSummary.trusted.length > 0
              ? ` & ${recipientSummary.trusted.length} trusted contact${
                  recipientSummary.trusted.length === 1 ? '' : 's'
                }`
              : ''
          }.`
        );
      } else if (res.queuedForRetry) {
        setDeliveryStatus('queued');
        setDeliveryFeedback(
          res.error ||
            'Weak or offline signal — SOS saved safely and auto-retrying every 2 minutes.'
        );
      } else {
        setDeliveryStatus('error');
        setDeliveryFeedback(
          res.error || 'Could not deliver SOS alert. Please check connection.'
        );
      }
      return res;
    },
    [onDispatchSos, recipientSummary.trusted.length]
  );

  const loadNearbyPlacesForCoords = useCallback(
    async (lat: number, lng: number, force = false) => {
      const coordKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (!force && lastFetchedPlacesCoordRef.current === coordKey) return;
      lastFetchedPlacesCoordRef.current = coordKey;
      setPlacesLoading(true);
      setPlacesError(null);
      const res = await fetchNearbyEmergencyPlaces(lat, lng, { force });
      setHospitals(res.hospitals);
      setPoliceStations(res.policeStations);
      setPlacesError(res.error);
      setPlacesLoading(false);
    },
    []
  );

  const runGpsCaptureAndInitialSend = useCallback(
    async (freshAlertId: string, freshCreatedAt: string) => {
      setGpsLoading(true);
      setGpsError(null);
      const gpsRes = await captureCurrentGpsLocation();
      setGpsLoading(false);

      if (gpsRes.location) {
        setGpsLocation(gpsRes.location);
        void loadNearbyPlacesForCoords(
          gpsRes.location.latitude,
          gpsRes.location.longitude
        );
      } else if (gpsRes.error) {
        setGpsError(gpsRes.error);
      }

      // Immediately dispatch initial SOS alert so family & Super Admin know right away
      await submitAlertPayload({
        alertId: freshAlertId,
        createdAtIso: freshCreatedAt,
        location: gpsRes.location,
        emergencyText:
          latestPayloadRef.current.emergencyText.trim() ||
          'SOS Emergency triggered! Please check my live location and call me immediately.',
      });
    },
    [loadNearbyPlacesForCoords, submitAlertPayload]
  );

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (justOpened) {
      setGpsError(null);
      setVoiceError(null);
      setPhotoError(null);
      setPlacesError(null);
      lastFetchedPlacesCoordRef.current = null;

      if (activeAlert && activeAlert.status === 'active') {
        // Re-open existing active SOS alert so user can update message, add voice/photo evidence, view nearby help, or mark safe
        setAlertId(activeAlert.id);
        setCreatedAtIso(activeAlert.created_at);
        const existingText = activeAlert.emergency_text || '';
        setCustomMessage(existingText);
        const matchedPreset = SOS_EMERGENCY_PRESETS.find(
          (p) => p.text === existingText
        );
        setSelectedPresetId(matchedPreset ? matchedPreset.id : null);
        setVoiceAudioUrl(activeAlert.voice_note_url || null);
        setVoiceDataUrl(null);
        setVoiceMime(null);
        setPhotoPreviewUrl(activeAlert.photo_url || null);
        setPhotoDataUrl(null);
        setPhotoMime(null);
        setPhotoSizeBytes(null);
        setUploadingPhoto(false);
        setPhotoUploadStatus(activeAlert.photo_url ? 'attached' : 'idle');
        setHospitals([]);
        setPoliceStations([]);
        setDeliveryStatus('sent');
        setDeliveryFeedback(
          'Your active SOS alert is live — update your message, attach photo/voice evidence, view nearby help, or mark yourself safe.'
        );

        if (
          typeof activeAlert.latitude === 'number' &&
          typeof activeAlert.longitude === 'number' &&
          Number.isFinite(activeAlert.latitude) &&
          Number.isFinite(activeAlert.longitude)
        ) {
          setGpsLocation({
            latitude: activeAlert.latitude,
            longitude: activeAlert.longitude,
            accuracyMeters: activeAlert.accuracy_meters ?? null,
            capturedAt: activeAlert.updated_at || activeAlert.created_at,
          });
          void loadNearbyPlacesForCoords(
            activeAlert.latitude,
            activeAlert.longitude,
            true
          );
        } else {
          setGpsLocation(null);
          setGpsLoading(true);
          void captureCurrentGpsLocation().then((gpsRes) => {
            setGpsLoading(false);
            if (gpsRes.location) {
              setGpsLocation(gpsRes.location);
              void loadNearbyPlacesForCoords(
                gpsRes.location.latitude,
                gpsRes.location.longitude,
                true
              );
            } else if (gpsRes.error) {
              setGpsError(gpsRes.error);
            }
          });
        }
      } else if (queuedJobs.length > 0) {
        // Re-open pending queued offline SOS alert
        const job = queuedJobs[0];
        setAlertId(job.alertId);
        setCreatedAtIso(job.createdAt);
        const existingText = job.emergencyText || '';
        setCustomMessage(existingText);
        const matchedPreset = SOS_EMERGENCY_PRESETS.find(
          (p) => p.text === existingText
        );
        setSelectedPresetId(matchedPreset ? matchedPreset.id : null);
        setVoiceAudioUrl(job.voiceNoteDataUrl || job.uploadedVoiceUrl || null);
        setVoiceDataUrl(job.voiceNoteDataUrl || null);
        setVoiceMime(job.voiceNoteMime || null);
        setPhotoPreviewUrl(job.photoDataUrl || job.uploadedPhotoUrl || null);
        setPhotoDataUrl(job.photoDataUrl || null);
        setPhotoMime(job.photoMime || null);
        setPhotoSizeBytes(null);
        setUploadingPhoto(false);
        setPhotoUploadStatus(
          job.uploadedPhotoUrl
            ? 'attached'
            : job.photoDataUrl
              ? 'queued'
              : 'idle'
        );
        setHospitals([]);
        setPoliceStations([]);
        setDeliveryStatus('queued');
        setDeliveryFeedback(
          job.lastError ||
            'Queued SOS is retrying automatically every 2 minutes.'
        );
        if (
          typeof job.latitude === 'number' &&
          typeof job.longitude === 'number'
        ) {
          setGpsLocation({
            latitude: job.latitude,
            longitude: job.longitude,
            accuracyMeters: job.accuracyMeters ?? null,
            capturedAt: job.createdAt,
          });
          void loadNearbyPlacesForCoords(job.latitude, job.longitude, true);
        } else {
          setGpsLocation(null);
        }
      } else {
        const nextId = createSosAlertId();
        const nextCreated = new Date().toISOString();
        setAlertId(nextId);
        setCreatedAtIso(nextCreated);
        setGpsLocation(null);
        setSelectedPresetId(null);
        setCustomMessage('');
        setVoiceAudioUrl(null);
        setVoiceDataUrl(null);
        setVoiceMime(null);
        setPhotoPreviewUrl(null);
        setPhotoDataUrl(null);
        setPhotoMime(null);
        setPhotoSizeBytes(null);
        setUploadingPhoto(false);
        setPhotoUploadStatus('idle');
        setHospitals([]);
        setPoliceStations([]);
        setDeliveryStatus('sending');
        setDeliveryFeedback('Capturing GPS and sending immediate SOS alert...');

        void runGpsCaptureAndInitialSend(nextId, nextCreated);
      }
    } else if (!isOpen) {
      stopRecordingCleanup();
      if (voiceAudioUrl && voiceAudioUrl.startsWith('blob:')) {
        URL.revokeObjectURL(voiceAudioUrl);
      }
    }
  }, [
    isOpen,
    activeAlert,
    queuedJobs,
    loadNearbyPlacesForCoords,
    runGpsCaptureAndInitialSend,
    stopRecordingCleanup,
    voiceAudioUrl,
  ]);

  // Keep uploaded photo URL synced if activeAlert updates while modal stays open
  useEffect(() => {
    if (!isOpen || !activeAlert || activeAlert.id !== alertId) return;
    if (activeAlert.photo_url && !photoDataUrl) {
      setPhotoPreviewUrl(activeAlert.photo_url);
      setPhotoUploadStatus('attached');
    }
  }, [isOpen, alertId, activeAlert?.id, activeAlert?.photo_url, photoDataUrl]);

  // Keep GPS coordinates synced if 5-minute background tracker updates activeAlert while modal stays open
  useEffect(() => {
    if (!isOpen || !activeAlert || activeAlert.id !== alertId) return;
    if (
      typeof activeAlert.latitude === 'number' &&
      typeof activeAlert.longitude === 'number' &&
      Number.isFinite(activeAlert.latitude) &&
      Number.isFinite(activeAlert.longitude)
    ) {
      const incomingCapturedAt = activeAlert.updated_at || activeAlert.created_at;
      setGpsLocation((prev) => {
        if (
          prev &&
          prev.latitude === activeAlert.latitude &&
          prev.longitude === activeAlert.longitude &&
          prev.capturedAt === incomingCapturedAt
        ) {
          return prev;
        }
        return {
          latitude: activeAlert.latitude as number,
          longitude: activeAlert.longitude as number,
          accuracyMeters: activeAlert.accuracy_meters ?? null,
          capturedAt: incomingCapturedAt,
        };
      });
    }
  }, [
    isOpen,
    alertId,
    activeAlert?.id,
    activeAlert?.latitude,
    activeAlert?.longitude,
    activeAlert?.accuracy_meters,
    activeAlert?.updated_at,
    activeAlert?.created_at,
  ]);

  // Countdown display for 2-minute auto-retry queue
  const currentQueuedJob = useMemo(
    () => queuedJobs.find((j) => j.alertId === alertId) || queuedJobs[0] || null,
    [queuedJobs, alertId]
  );

  useEffect(() => {
    if (!isOpen || !currentQueuedJob) {
      setRetryCountdownSec(0);
      return;
    }
    const updateCountdown = () => {
      const leftMs = Math.max(0, currentQueuedJob.nextRetryAt - Date.now());
      setRetryCountdownSec(Math.ceil(leftMs / 1000));
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, currentQueuedJob]);

  const handleRefreshGps = async () => {
    setGpsLoading(true);
    setGpsError(null);
    const gpsRes = await captureCurrentGpsLocation();
    setGpsLoading(false);
    if (gpsRes.location) {
      setGpsLocation(gpsRes.location);
      void loadNearbyPlacesForCoords(
        gpsRes.location.latitude,
        gpsRes.location.longitude,
        true
      );
      await submitAlertPayload({ location: gpsRes.location });
    } else if (gpsRes.error) {
      setGpsError(gpsRes.error);
    }
  };

  const handleSelectPreset = async (presetId: string) => {
    const preset = SOS_EMERGENCY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setCustomMessage(preset.text);
    await submitAlertPayload({ emergencyText: preset.text });
  };

  const handleSendCustomText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customMessage.trim();
    if (!trimmed) return;
    await submitAlertPayload({ emergencyText: trimmed });
  };

  const handleStartVoiceRecord = async () => {
    setVoiceError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('Voice recording is not supported on this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);

        const chunks = audioChunksRef.current;
        if (chunks.length === 0) return;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        const previewUrl = URL.createObjectURL(blob);
        setVoiceAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return previewUrl;
        });

        void blobToDataUrl(blob).then((dataUrl) => {
          setVoiceDataUrl(dataUrl);
          setVoiceMime(mimeType);
          void submitAlertPayload({
            voiceDataUrl: dataUrl,
            voiceMime: mimeType,
          });
        });
      };

      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start(250);

      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev + 1 >= 30) {
            try {
              recorder.stop();
            } catch {
              // ignore
            }
            return 30;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setVoiceError(
        'Microphone permission denied. Allow microphone access or use a quick emergency preset.'
      );
    }
  };

  const handleStopVoiceRecord = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handlePhotoFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const looksLikeImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name);
    if (!looksLikeImage) {
      setPhotoError('Please capture or choose a valid image file.');
      return;
    }

    setPhotoError(null);
    setCompressingPhoto(true);
    try {
      const compressed = await compressSosPhotoEvidence(file);
      setPhotoPreviewUrl(compressed.dataUrl);
      setPhotoDataUrl(compressed.dataUrl);
      setPhotoMime(compressed.mimeType);
      setPhotoSizeBytes(compressed.compressedBytes);
      setPhotoUploadStatus('attached');
      setCompressingPhoto(false);
      setUploadingPhoto(true);

      const res = await submitAlertPayload({
        photoDataUrl: compressed.dataUrl,
        photoMime: compressed.mimeType,
      });

      setUploadingPhoto(false);
      if (res.delivered) {
        setPhotoDataUrl(null);
        setPhotoMime(null);
        if (res.alert?.photo_url) {
          setPhotoPreviewUrl(res.alert.photo_url);
        }
        setPhotoUploadStatus('attached');
      } else if (res.queuedForRetry) {
        setPhotoUploadStatus('queued');
      } else {
        setPhotoUploadStatus('error');
        setPhotoError(
          res.error ||
            'Could not upload emergency photo to server. Please check connection and retry.'
        );
      }
    } catch (err) {
      setCompressingPhoto(false);
      setUploadingPhoto(false);
      setPhotoUploadStatus('error');
      setPhotoError(
        err instanceof Error
          ? err.message
          : 'Could not process photo. Please try another camera or gallery photo.'
      );
    }
  };

  if (!isOpen) return null;

  const myMapsPinUrl = buildGoogleMapsPinUrl(
    gpsLocation?.latitude,
    gpsLocation?.longitude
  );

  const visiblePlaces: NearbyEmergencyPlace[] =
    placeTab === 'hospital'
      ? hospitals
      : placeTab === 'police'
        ? policeStations
        : [...hospitals.slice(0, 4), ...policeStations.slice(0, 4)].sort(
            (a, b) => a.distanceKm - b.distanceKm
          );

  const retryMins = Math.floor(retryCountdownSec / 60);
  const retrySecs = retryCountdownSec % 60;
  const retryClock = `${retryMins}:${String(retrySecs).padStart(2, '0')}`;

  const acknowledgerProfile = activeAlert?.acknowledged_by
    ? profiles.find((p) => p.id === activeAlert.acknowledged_by)
    : null;
  const ackTimeDisplay = activeAlert?.acknowledged_at
    ? new Date(activeAlert.acknowledged_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SOS Emergency Screen"
      className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl border border-red-200 shadow-2xl max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Urgent Red Emergency Header */}
        <div className="bg-red-600 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg sm:text-xl font-bold leading-tight">
                SOS Emergency Active
              </h2>
              <p className="text-xs text-red-100 truncate">
                Notifying Super Admin
                {recipientSummary.trusted.length > 0
                  ? ` + ${recipientSummary.trusted.length} Trusted Family Contact${
                      recipientSummary.trusted.length === 1 ? '' : 's'
                    }`
                  : ' (select more contacts in Settings → General)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize SOS screen"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Live Delivery / Auto-Retry Queue Status */}
          <div
            className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              deliveryStatus === 'sent' && !currentQueuedJob
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : deliveryStatus === 'queued' || currentQueuedJob
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : deliveryStatus === 'error'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-red-200 bg-red-50/60 text-[#0F2419]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              {deliveryStatus === 'sending' ? (
                <Loader2 className="w-4 h-4 text-red-600 animate-spin shrink-0 mt-0.5" />
              ) : currentQueuedJob ? (
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              ) : deliveryStatus === 'sent' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <div className="text-xs space-y-0.5 min-w-0">
                <p className="font-semibold">
                  {currentQueuedJob
                    ? `Offline / Weak Signal Auto-Retry (${
                        retryCountdownSec > 0
                          ? `Next retry in ${retryClock}`
                          : 'Retrying soon'
                      })`
                    : deliveryStatus === 'sent'
                      ? 'SOS Alert Delivered'
                      : deliveryStatus === 'error'
                        ? 'SOS Delivery Issue'
                        : 'Sending SOS Alert...'}
                </p>
                {deliveryFeedback && (
                  <p className="text-[11px] opacity-90 leading-relaxed">
                    {deliveryFeedback}
                  </p>
                )}
              </div>
            </div>

            {currentQueuedJob && (
              <button
                type="button"
                disabled={retryingNow}
                onClick={async () => {
                  setRetryingNow(true);
                  try {
                    await onRetryQueuedNow();
                  } finally {
                    setRetryingNow(false);
                  }
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${retryingNow ? 'animate-spin' : ''}`}
                />
                <span>Retry Now</span>
              </button>
            )}
          </div>

          {/* Live "Received by [Member]" Confirmation Banner for SOS Sender */}
          {activeAlert?.acknowledged_by && (
            <div className="rounded-2xl border border-sky-300 bg-sky-50 p-3.5 text-xs text-sky-950 space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-[#0284C7] shrink-0" />
                <span>
                  Received by {acknowledgerProfile?.full_name || 'Family Member'}
                  {ackTimeDisplay ? ` at ${ackTimeDisplay}` : ''}
                </span>
              </div>
              {activeAlert.acknowledgement_note && (
                <p className="text-xs text-sky-900 pl-6 font-medium">
                  Note: “{activeAlert.acknowledgement_note}”
                </p>
              )}
              <p className="text-[11px] text-sky-800 pl-6">
                Your live GPS pin keeps refreshing every 5 minutes until you or Super Admin tap &ldquo;I Am Safe Now (Mark Resolved)&rdquo;.
              </p>
            </div>
          )}

          {/* Live GPS Capture Card */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Navigation className="w-4 h-4 text-red-600 shrink-0" />
                <h3 className="text-sm font-semibold text-[#0F2419]">
                  Live GPS Location
                </h3>
              </div>
              <button
                type="button"
                disabled={gpsLoading}
                onClick={() => void handleRefreshGps()}
                className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-xs font-semibold text-[#14532D] flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin' : ''}`}
                />
                <span>{gpsLoading ? 'Locating...' : 'Refresh GPS'}</span>
              </button>
            </div>

            {gpsLocation ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-xs text-[#0F2419] font-mono tabular-nums">
                  <span>
                    {gpsLocation.latitude.toFixed(6)},{' '}
                    {gpsLocation.longitude.toFixed(6)}
                  </span>
                  {typeof gpsLocation.accuracyMeters === 'number' && (
                    <span className="text-[#4A6355]">
                      {' '}
                      · Accuracy ±{gpsLocation.accuracyMeters}m
                    </span>
                  )}
                </div>
                {myMapsPinUrl && (
                  <a
                    href={myMapsPinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>View My Pin on Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ) : gpsLoading ? (
              <p className="text-xs text-[#4A6355] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
                Acquiring high-accuracy GPS coordinates...
              </p>
            ) : (
              <p className="text-xs text-red-700 leading-relaxed">
                {gpsError ||
                  'Location unavailable yet. Tap Refresh GPS or enable location access in browser settings.'}
              </p>
            )}
            <p className="text-[11px] text-[#4A6355] flex items-center gap-1.5">
              <Clock className="w-3 h-3 text-[#15803D] shrink-0" />
              <span>
                Auto-refreshing live GPS coordinates every 5 minutes until Marked Resolved
                {gpsLocation?.capturedAt
                  ? ` · Last updated ${new Date(gpsLocation.capturedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ''}
              </span>
            </p>
          </section>

          {/* AI SOS Dispatch Card (Incident Triage + Street Address + Nearest Hospital/Police + WhatsApp Share) */}
          <SosDispatchAssistantCard
            alertId={alertId}
            personName={currentUser.full_name}
            emergencyText={customMessage.trim() || null}
            latitude={gpsLocation?.latitude ?? null}
            longitude={gpsLocation?.longitude ?? null}
            accuracyMeters={gpsLocation?.accuracyMeters ?? null}
            photoDataUrl={photoDataUrl}
            photoUrl={!photoDataUrl ? photoPreviewUrl : null}
            photoMime={photoMime}
            autoLoad={true}
            variant="sender"
            preloadedHospitals={hospitals}
            preloadedPoliceStations={policeStations}
            preloadedPlacesLoading={placesLoading}
            preloadedPlacesError={placesError}
            onRefreshPlaces={() => {
              if (gpsLocation) {
                void loadNearbyPlacesForCoords(
                  gpsLocation.latitude,
                  gpsLocation.longitude,
                  true
                );
              }
            }}
          />

          {/* Quick Emergency Presets & Custom Note */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F2419]">
                Quick Emergency Situation (Tap to Send Immediately)
              </h3>
              <p className="text-xs text-[#4A6355]">
                Tap any preset or type a quick note so family knows what help you need.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SOS_EMERGENCY_PRESETS.map((preset) => {
                const isSelected = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void handleSelectPreset(preset.id)}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-red-500 bg-red-50 text-red-950'
                        : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-red-50/50 text-[#0F2419]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold truncate">
                        {preset.label}
                      </p>
                      <p className="text-[11px] text-[#4A6355] truncate">
                        {preset.sublabel}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSendCustomText} className="flex gap-2">
              <input
                type="text"
                maxLength={280}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Or type custom emergency note (e.g. Gate number, landmark)..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] focus:outline-none focus:border-red-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={!customMessage.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </form>
          </section>

          {/* Quick Emergency Voice Message */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2419]">
                  Quick SOS Voice Message (Max 30s)
                </h3>
                <p className="text-xs text-[#4A6355]">
                  Record audio if typing is hard — attaches &amp; sends automatically when stopped.
                </p>
              </div>
              {isRecording && (
                <span className="font-mono tabular-nums text-xs font-bold text-red-600">
                  0:{String(recordingSeconds).padStart(2, '0')} / 0:30
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {!isRecording ? (
                <button
                  type="button"
                  onClick={() => void handleStartVoiceRecord()}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4 text-red-400" />
                  <span>
                    {voiceAudioUrl
                      ? 'Re-Record SOS Voice Note'
                      : 'Record Quick Voice Note'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopVoiceRecord}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 animate-pulse"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>Stop &amp; Send Voice Note</span>
                </button>
              )}

              {voiceAudioUrl && !isRecording && (
                <button
                  type="button"
                  onClick={() => {
                    if (voiceAudioUrl) URL.revokeObjectURL(voiceAudioUrl);
                    setVoiceAudioUrl(null);
                    setVoiceDataUrl(null);
                    setVoiceMime(null);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-red-50 text-xs font-semibold text-red-700 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {voiceError && (
              <p className="text-xs text-red-700">{voiceError}</p>
            )}

            {voiceAudioUrl && !isRecording && (
              <div className="rounded-xl border border-[#E2EBE4] bg-white p-2.5">
                <audio
                  controls
                  preload="metadata"
                  src={voiceAudioUrl}
                  className="w-full h-10"
                />
              </div>
            )}
          </section>

          {/* Attach Emergency Photo Evidence (Back Camera, Front Camera, Gallery) */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2419] flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-red-600 shrink-0" />
                  <span>Attach Emergency Photo Evidence</span>
                </h3>
                <p className="text-xs text-[#4A6355]">
                  Auto-compresses (~120–180 KB) for weak signal &amp; stays preserved beyond 30-day cleanup.
                </p>
              </div>
              {photoSizeBytes !== null && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[11px] font-mono font-semibold tabular-nums">
                  {formatBytesCompact(photoSizeBytes)}
                </span>
              )}
            </div>

            {/* Hidden inputs for Back Camera, Front Camera, and Gallery */}
            <input
              ref={backCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handlePhotoFileSelected(e)}
            />
            <input
              ref={frontCameraInputRef}
              type="file"
              accept="image/*"
              capture="user"
              className="hidden"
              onChange={(e) => void handlePhotoFileSelected(e)}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handlePhotoFileSelected(e)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={compressingPhoto || uploadingPhoto}
                onClick={() => backCameraInputRef.current?.click()}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                <Camera className="w-4 h-4 text-red-400 shrink-0" />
                <span>Back Camera</span>
              </button>

              <button
                type="button"
                disabled={compressingPhoto || uploadingPhoto}
                onClick={() => frontCameraInputRef.current?.click()}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                <Camera className="w-4 h-4 text-[#0284C7] shrink-0" />
                <span>Front Camera</span>
              </button>

              <button
                type="button"
                disabled={compressingPhoto || uploadingPhoto}
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                <ImageIcon className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>Gallery</span>
              </button>
            </div>

            {compressingPhoto && (
              <div className="rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5 text-xs text-[#4A6355] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-red-600 shrink-0" />
                <span>Compressing emergency photo (~120–180 KB)...</span>
              </div>
            )}

            {photoError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-center justify-between gap-2">
                <span>{photoError}</span>
                {photoDataUrl && !uploadingPhoto && (
                  <button
                    type="button"
                    onClick={async () => {
                      setPhotoError(null);
                      setUploadingPhoto(true);
                      const retryRes = await submitAlertPayload({
                        photoDataUrl,
                        photoMime,
                      });
                      setUploadingPhoto(false);
                      if (retryRes.delivered) {
                        setPhotoDataUrl(null);
                        setPhotoMime(null);
                        if (retryRes.alert?.photo_url) {
                          setPhotoPreviewUrl(retryRes.alert.photo_url);
                        }
                        setPhotoUploadStatus('attached');
                      } else if (retryRes.queuedForRetry) {
                        setPhotoUploadStatus('queued');
                      } else {
                        setPhotoUploadStatus('error');
                        setPhotoError(
                          retryRes.error || 'Upload failed again. Please retry.'
                        );
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold shrink-0"
                  >
                    Retry Upload
                  </button>
                )}
              </div>
            )}

            {photoPreviewUrl && !compressingPhoto && (
              <div className="rounded-xl border border-emerald-200 bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#15803D] flex items-center gap-1.5">
                    {uploadingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      Photo Attached ✓
                      {uploadingPhoto
                        ? ' · Saving to active SOS alert...'
                        : photoUploadStatus === 'queued'
                          ? ' · Queued for auto-retry'
                          : activeAlert?.photo_url
                            ? ' · Saved on active SOS alert'
                            : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => {
                      setPhotoPreviewUrl(
                        photoDataUrl ? activeAlert?.photo_url || null : null
                      );
                      setPhotoDataUrl(null);
                      setPhotoMime(null);
                      setPhotoSizeBytes(null);
                      setPhotoError(null);
                      setPhotoUploadStatus(
                        activeAlert?.photo_url && photoDataUrl ? 'attached' : 'idle'
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-red-50 text-[11px] font-semibold text-red-700 flex items-center gap-1 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{activeAlert?.photo_url && !photoDataUrl ? 'Hide' : 'Clear'}</span>
                  </button>
                </div>
                <img
                  src={photoPreviewUrl}
                  alt="Attached SOS emergency photo preview"
                  className="w-full max-h-52 object-cover rounded-lg border border-[#E2EBE4]"
                />
              </div>
            )}
          </section>

          {/* Local Emergency Help & Nearby Services (112/100/108 + Nearest Hospital & Police Finder) */}
          <section className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F2419]">
                  Local Emergency Help &amp; Nearby Services
                </h3>
                <p className="text-xs text-[#4A6355]">
                  One-tap helpline calls &amp; nearest Hospital / Police Station around your live GPS pin
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#F2F6F3] rounded-xl">
                {(
                  [
                    {
                      id: 'all',
                      label: `All (${hospitals.length + policeStations.length})`,
                    },
                    { id: 'hospital', label: `Hospitals (${hospitals.length})` },
                    { id: 'police', label: `Police (${policeStations.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPlaceTab(tab.id)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      placeTab === tab.id
                        ? 'bg-white text-[#0F2419] shadow-xs'
                        : 'text-[#4A6355] hover:text-[#0F2419]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Direct One-Tap Emergency Helpline Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <a
                href="tel:112"
                className="min-h-[46px] px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
              >
                <Phone className="w-3.5 h-3.5 shrink-0" />
                <span>National Emergency (112)</span>
              </a>
              <a
                href="tel:100"
                className="min-h-[46px] px-3 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Police (100)</span>
              </a>
              <a
                href="tel:108"
                className="min-h-[46px] px-3 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
              >
                <Cross className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Ambulance (108)</span>
              </a>
            </div>

            {/* One-Tap Live GPS Links for Nearest Hospital & Police Station */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={buildGoogleMapsNearbySearchUrl(
                  'hospital',
                  gpsLocation?.latitude,
                  gpsLocation?.longitude
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F0F9FF] hover:bg-[#E0F2FE] border border-[#BAE6FD] text-[#0C4A6E] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>Nearest Hospital (Google Maps)</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
              </a>
              <a
                href={buildGoogleMapsNearbySearchUrl(
                  'police station',
                  gpsLocation?.latitude,
                  gpsLocation?.longitude
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F0F9FF] hover:bg-[#E0F2FE] border border-[#BAE6FD] text-[#0C4A6E] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <span>Nearest Police Station (Google Maps)</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
              </a>
            </div>

            {!gpsLocation ? (
              <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 text-xs text-[#4A6355] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#4A6355] shrink-0" />
                <span>
                  Waiting for GPS coordinates to load nearest hospitals and police stations...
                </span>
              </div>
            ) : placesLoading ? (
              <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-4 text-xs text-[#4A6355] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#15803D] shrink-0" />
                <span>Searching OpenStreetMap within 5 km of your location...</span>
              </div>
            ) : placesError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-center justify-between gap-2">
                <span>{placesError}</span>
                <button
                  type="button"
                  onClick={() =>
                    void loadNearbyPlacesForCoords(
                      gpsLocation.latitude,
                      gpsLocation.longitude,
                      true
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-amber-800 text-white font-semibold shrink-0"
                >
                  Retry
                </button>
              </div>
            ) : visiblePlaces.length === 0 ? (
              <p className="text-xs text-[#4A6355] py-2">
                No mapped hospitals or police stations found within 5 km. Use the Google Maps search or helpline buttons above.
              </p>
            ) : (
              <div className="space-y-2.5">
                {visiblePlaces.map((place) => {
                  const directTel = sanitizeTelHref(place.phone);
                  const fallbackTel =
                    place.category === 'police' ? 'tel:100' : 'tel:108';
                  const fallbackLabel =
                    place.category === 'police' ? 'Call 100' : 'Call 108';

                  return (
                    <div
                      key={place.id}
                      className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                              place.category === 'police'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {place.category === 'police' ? 'Police' : 'Hospital'}
                          </span>
                          <p className="text-xs sm:text-sm font-semibold text-[#0F2419] truncate">
                            {place.name}
                          </p>
                        </div>
                        <p className="text-[11px] text-[#4A6355] font-mono tabular-nums">
                          {formatPlaceDistance(place.distanceKm)}
                          {place.address ? ` · ${place.address}` : ''}
                          {place.phone ? ` · ${place.phone}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={directTel || fallbackTel}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>{directTel ? 'Call' : fallbackLabel}</span>
                        </a>
                        <a
                          href={
                            buildGoogleMapsDirectionsUrl(
                              place.latitude,
                              place.longitude
                            ) || place.mapsUrl
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                          <span>Directions</span>
                          <ExternalLink className="w-3 h-3 text-[#4A6355]" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[#E2EBE4] bg-[#FAFBF9] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={resolvingSelf}
            onClick={async () => {
              setResolvingSelf(true);
              try {
                const didResolve = await onResolveAlert(alertId);
                if (didResolve !== false) {
                  onClose();
                }
              } finally {
                setResolvingSelf(false);
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {resolvingSelf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>I Am Safe Now (Mark Resolved)</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#0F2419] text-xs sm:text-sm font-semibold"
          >
            Keep Active &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};

interface ConfirmSosResolutionModalProps {
  isOpen: boolean;
  alert: SosAlertRecord | null;
  senderProfile?: FamilyProfile | null;
  onCancel: () => void;
  onConfirmResolve: (alertId: string, resolutionNote: string) => Promise<void>;
}

export const ConfirmSosResolutionModal: React.FC<
  ConfirmSosResolutionModalProps
> = ({ isOpen, alert, senderProfile, onCancel, onConfirmResolve }) => {
  const [resolutionNote, setResolutionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setResolutionNote('');
      setSubmitting(false);
      setErrorText(null);
    }
  }, [isOpen, alert?.id]);

  if (!isOpen || !alert) return null;

  const trimmedNote = resolutionNote.trim();
  const isNoteValid = trimmedNote.length >= MIN_SOS_RESOLUTION_NOTE_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isNoteValid || submitting) return;
    setSubmitting(true);
    setErrorText(null);
    try {
      await onConfirmResolve(alert.id, trimmedNote);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Could not resolve SOS alert. Please try again.'
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-sos-resolution-title"
      className="fixed inset-0 z-[96] bg-[#0F2419]/65 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl bg-white border border-[#E2EBE4] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-[#15803D] px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2
                id="confirm-sos-resolution-title"
                className="font-serif text-lg font-bold leading-tight"
              >
                Confirm SOS Resolution
              </h2>
              <p className="text-xs text-emerald-100 truncate">
                {senderProfile?.full_name
                  ? `Closing SOS for ${senderProfile.full_name}`
                  : 'Required safety confirmation'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Cancel SOS resolution"
            className="min-h-[40px] min-w-[40px] rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-2xl border border-amber-200 bg-amber-50/75 p-3.5 text-xs text-amber-950 leading-relaxed">
            <p className="font-semibold">
              Before closing this SOS alert, please explain why the emergency is resolved.
            </p>
            <p className="text-[11px] text-amber-900 mt-0.5">
              This prevents accidental taps and records a clear safety note for the family &amp; Super Admin.
            </p>
          </div>

          {/* 3 Quick One-Tap Reason Chips */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6355]">
              Quick One-Tap Reasons
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SOS_RESOLUTION_QUICK_REASONS.map((reason) => {
                const selected = trimmedNote === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setResolutionNote(reason);
                      setErrorText(null);
                    }}
                    className={`min-h-[34px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors text-left ${
                      selected
                        ? 'border-[#15803D] bg-[#F2F6F3] text-[#14532D] font-semibold'
                        : 'border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419]'
                    }`}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Required Resolution Comment Box */}
          <div className="space-y-1.5">
            <label
              htmlFor="sos-resolution-note-input"
              className="block text-xs font-semibold text-[#0F2419]"
            >
              Resolution Comment <span className="text-red-600">*</span>
            </label>
            <textarea
              id="sos-resolution-note-input"
              rows={3}
              maxLength={400}
              required
              disabled={submitting}
              value={resolutionNote}
              onChange={(e) => {
                setResolutionNote(e.target.value);
                setErrorText(null);
              }}
              placeholder="Write why this SOS is resolved, e.g., Baat ho gayi, ab sab surakshit hain..."
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] text-sm text-[#0F2419] placeholder:text-[#4A6355]/75 focus:outline-none focus:border-[#15803D] focus:bg-white resize-none"
            />
            <div className="flex items-center justify-between text-[11px] text-[#4A6355]">
              <span>
                {isNoteValid
                  ? 'Ready to confirm resolution'
                  : `Minimum ${MIN_SOS_RESOLUTION_NOTE_LENGTH} characters required (${trimmedNote.length}/${MIN_SOS_RESOLUTION_NOTE_LENGTH})`}
              </span>
              <span className="font-mono tabular-nums">
                {resolutionNote.length}/400
              </span>
            </div>
          </div>

          {errorText && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {errorText}
            </div>
          )}

          <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={!isNoteValid || submitting}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {submitting ? 'Resolving SOS...' : 'Confirm & Mark Resolved'}
              </span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-xs sm:text-sm font-semibold text-[#4A6355] disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
