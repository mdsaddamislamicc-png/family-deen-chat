import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  ExternalLink,
  Gauge,
  Loader2,
  Maximize2,
  Minimize2,
  Navigation,
  Route,
  Square,
  WifiOff,
} from 'lucide-react';
import { openExternalUrlSafely } from '../lib/capacitorBridge';
import {
  formatLiveLocationDistance,
  formatLiveLocationRemaining,
  formatLiveLocationSpeed,
  isLiveLocationPayloadActive,
  LiveLocationPayload,
} from '../lib/liveLocation';

interface LiveLocationMapCardProps {
  payload: LiveLocationPayload;
  senderName: string;
  isMine: boolean;
  isDarkTheme?: boolean;
  onStopLiveLocation?: () => Promise<void> | void;
}

function escapeHtmlInitial(name: string): string {
  const ch = (name || 'F').trim().charAt(0).toUpperCase() || 'F';
  return ch.replace(/[<>&"']/g, '');
}

function buildLivePinDivIcon(
  senderName: string,
  isLive: boolean
): L.DivIcon {
  const initial = escapeHtmlInitial(senderName);
  const pulseHtml = isLive
    ? '<span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(34,197,94,0.35);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>'
    : '';
  const coreBg = isLive ? '#15803D' : '#64748B';
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `
      <div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;">
        ${pulseHtml}
        <div style="position:relative;width:28px;height:28px;border-radius:9999px;background:${coreBg};color:#ffffff;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(15,36,25,0.38);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;font-family:system-ui,-apple-system,sans-serif;">
          ${initial}
        </div>
      </div>
    `,
  });
}

export const LiveLocationMapCard: React.FC<LiveLocationMapCardProps> = ({
  payload,
  senderName,
  isMine,
  isDarkTheme = false,
  onStopLiveLocation,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const startDotRef = useRef<L.CircleMarker | null>(null);
  const isProgrammaticMoveRef = useRef(false);

  const [expanded, setExpanded] = useState(false);
  const [userPanned, setUserPanned] = useState(false);
  const [tilesOffline, setTilesOffline] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isLive = isLiveLocationPayloadActive(payload, nowMs);

  // Tick countdown once per second only while session is actively live
  useEffect(() => {
    setNowMs(Date.now());
    if (payload.status !== 'live') return;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [payload.status, payload.expiresAt]);

  // Initialize Leaflet OSM road map once per card mount
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [payload.lat, payload.lng],
      zoom: 16,
      zoomControl: false,
      attributionControl: false,
    });
    mapInstanceRef.current = map;

    const tileLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 19,
        crossOrigin: true,
      }
    );
    let tileErrCount = 0;
    tileLayer.on('tileload', () => {
      tileErrCount = 0;
      setTilesOffline(false);
    });
    tileLayer.on('tileerror', () => {
      tileErrCount += 1;
      if (tileErrCount >= 3) {
        setTilesOffline(true);
      }
    });
    tileLayer.addTo(map);

    const trailPoints: L.LatLngExpression[] =
      Array.isArray(payload.trail) && payload.trail.length > 0
        ? payload.trail
        : [[payload.lat, payload.lng]];

    const polyline = L.polyline(trailPoints, {
      color: '#15803D',
      weight: 4,
      opacity: 0.85,
      lineJoin: 'round',
      lineCap: 'round',
    }).addTo(map);
    polylineRef.current = polyline;

    const startPt = trailPoints[0];
    const startDot = L.circleMarker(startPt, {
      radius: 4,
      color: '#FFFFFF',
      weight: 2,
      fillColor: '#15803D',
      fillOpacity: 1,
    }).addTo(map);
    startDotRef.current = startDot;

    const accuracyCircle = L.circle([payload.lat, payload.lng], {
      radius: Math.max(8, Math.min(250, payload.acc || 18)),
      color: isLive ? '#16A34A' : '#64748B',
      weight: 1.5,
      fillColor: isLive ? '#22C55E' : '#94A3B8',
      fillOpacity: 0.16,
    }).addTo(map);
    accuracyCircleRef.current = accuracyCircle;

    const marker = L.marker([payload.lat, payload.lng], {
      icon: buildLivePinDivIcon(senderName, isLive),
      keyboard: false,
    }).addTo(map);
    markerRef.current = marker;

    const markUserPanned = () => {
      if (!isProgrammaticMoveRef.current) {
        setUserPanned(true);
      }
    };
    map.on('dragstart', markUserPanned);
    map.on('zoomstart', markUserPanned);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(container);
    }

    return () => {
      resizeObserver?.disconnect();
      map.off('dragstart', markUserPanned);
      map.off('zoomstart', markUserPanned);
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      accuracyCircleRef.current = null;
      polylineRef.current = null;
      startDotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-measure Leaflet map when expanded/collapsed height changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: true });
      if (!userPanned) {
        isProgrammaticMoveRef.current = true;
        map.panTo([payload.lat, payload.lng], { animate: true });
        window.setTimeout(() => {
          isProgrammaticMoveRef.current = false;
        }, 350);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [expanded, payload.lat, payload.lng, userPanned]);

  // Smoothly update moving marker, accuracy ring, breadcrumb trail & camera
  useEffect(() => {
    const map = mapInstanceRef.current;
    const marker = markerRef.current;
    const circle = accuracyCircleRef.current;
    const polyline = polylineRef.current;
    if (!map || !marker || !circle || !polyline) return;

    const nextLatLng: L.LatLngExpression = [payload.lat, payload.lng];
    marker.setLatLng(nextLatLng);
    marker.setIcon(buildLivePinDivIcon(senderName, isLive));

    circle.setLatLng(nextLatLng);
    circle.setRadius(Math.max(8, Math.min(250, payload.acc || 18)));
    circle.setStyle({
      color: isLive ? '#16A34A' : '#64748B',
      fillColor: isLive ? '#22C55E' : '#94A3B8',
    });

    const trailPoints: L.LatLngExpression[] =
      Array.isArray(payload.trail) && payload.trail.length > 0
        ? payload.trail
        : [nextLatLng];
    polyline.setLatLngs(trailPoints);
    if (startDotRef.current && trailPoints.length > 0) {
      startDotRef.current.setLatLng(trailPoints[0]);
    }

    if (!userPanned) {
      isProgrammaticMoveRef.current = true;
      map.panTo(nextLatLng, { animate: true, duration: 0.45 });
      window.setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 500);
    }
  }, [payload.lat, payload.lng, payload.acc, payload.trail, isLive, senderName, userPanned]);

  const handleRecenter = (e: React.MouseEvent) => {
    e.stopPropagation();
    const map = mapInstanceRef.current;
    setUserPanned(false);
    if (!map) return;
    isProgrammaticMoveRef.current = true;
    map.setView([payload.lat, payload.lng], Math.max(map.getZoom(), 16), {
      animate: true,
    });
    window.setTimeout(() => {
      isProgrammaticMoveRef.current = false;
    }, 450);
  };

  const remainingLabel = useMemo(
    () => formatLiveLocationRemaining(payload, nowMs),
    [payload, nowMs]
  );

  const googleMapsUrl = `https://www.google.com/maps?q=${payload.lat.toFixed(6)},${payload.lng.toFixed(6)}`;
  const speedLabel = formatLiveLocationSpeed(payload.speedMps);
  const distanceLabel = formatLiveLocationDistance(payload.distanceM);

  const cardSurfaceClass = isMine
    ? 'bg-white/12 border-white/25 text-white'
    : isDarkTheme
      ? 'bg-[#0F1F18] border-white/15 text-[#F1F5F3]'
      : 'bg-[#F2F6F3] border-[#D4E2D7] text-[#0F2419]';

  const mutedTextClass = isMine
    ? 'text-white/80'
    : isDarkTheme
      ? 'text-[#B7DEC5]'
      : 'text-[#4A6355]';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`w-[268px] sm:w-[310px] max-w-full rounded-xl border overflow-hidden ${cardSurfaceClass}`}
    >
      {/* Interactive OpenStreetMap Road Map Viewport */}
      <div
        className={`relative z-0 isolate w-full transition-[height] duration-200 bg-[#E5EDE7] ${
          expanded ? 'h-80' : 'h-52'
        }`}
      >
        <div
          ref={mapContainerRef}
          className="w-full h-full z-0"
          aria-label={`Live location map for ${senderName}`}
        />

        {/* Top-Left Live Status Pill */}
        <div className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1.5 rounded-full bg-[#0F2419]/85 text-white px-2.5 py-1 text-[10px] font-bold shadow-md backdrop-blur-xs">
          <span
            className={`w-2 h-2 rounded-full ${
              isLive ? 'bg-[#22C55E] animate-pulse' : 'bg-slate-400'
            }`}
          />
          <span>{isLive ? 'LIVE' : 'ENDED'}</span>
          <span className="text-white/75 font-medium">· {remainingLabel}</span>
        </div>

        {/* Top-Right Expand Map Toggle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          aria-label={expanded ? 'Collapse live map' : 'Expand live map'}
          title={expanded ? 'Compact map' : 'Expand map'}
          className="absolute top-2 right-2 z-10 w-8 h-8 rounded-lg bg-white/92 hover:bg-white text-[#0F2419] border border-black/10 shadow-md flex items-center justify-center active:scale-95 transition-all"
        >
          {expanded ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>

        {/* 1-Tap Recenter Button (appears after manual map drag/zoom) */}
        {userPanned && (
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Recenter on live pin"
            className="absolute bottom-2 right-2 z-10 px-2.5 py-1 rounded-full bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-bold shadow-md inline-flex items-center gap-1 active:scale-95 transition-all"
          >
            <Crosshair className="w-3 h-3" />
            <span>Recenter</span>
          </button>
        )}

        {/* Offline Tile Notice */}
        {tilesOffline && (
          <div className="pointer-events-none absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 rounded-lg bg-amber-950/85 text-amber-100 px-2 py-1 text-[10px] font-medium">
            <WifiOff className="w-3 h-3 shrink-0" />
            <span>Map tiles offline — GPS coordinates live</span>
          </div>
        )}
      </div>

      {/* Telemetry Strip + Action Buttons */}
      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold truncate flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isMine
                  ? isLive
                    ? 'Sharing Live Location'
                    : 'Your Live Location Ended'
                  : isLive
                    ? `${senderName}'s Live Location`
                    : `${senderName}'s Live Location Ended`}
              </span>
            </p>
            <p className={`text-[10px] font-mono tabular-nums mt-0.5 ${mutedTextClass}`}>
              {payload.lat.toFixed(5)}, {payload.lng.toFixed(5)}
              {typeof payload.acc === 'number' ? ` · ±${payload.acc}m GPS` : ''}
            </p>
          </div>
        </div>

        {/* Distance & Speed Chips */}
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
              isMine
                ? 'bg-white/12 border-white/20 text-white'
                : isDarkTheme
                  ? 'bg-white/8 border-white/15 text-[#E2EFE6]'
                  : 'bg-white border-[#D4E2D7] text-[#14532D]'
            }`}
          >
            <Route className="w-3 h-3 shrink-0" />
            <span>{distanceLabel}</span>
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
              isMine
                ? 'bg-white/12 border-white/20 text-white'
                : isDarkTheme
                  ? 'bg-white/8 border-white/15 text-[#E2EFE6]'
                  : 'bg-white border-[#D4E2D7] text-[#14532D]'
            }`}
          >
            <Gauge className="w-3 h-3 shrink-0" />
            <span>{isLive ? speedLabel : 'Ended'}</span>
          </span>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openExternalUrlSafely(googleMapsUrl);
            }}
            className={`flex-1 min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              isMine
                ? 'bg-white/18 hover:bg-white/28 text-white'
                : 'bg-[#15803D] hover:bg-[#14532D] text-white'
            }`}
          >
            <span>Open in Google Maps</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </button>

          {isMine && isLive && onStopLiveLocation && (
            <button
              type="button"
              disabled={stopping}
              onClick={async (e) => {
                e.stopPropagation();
                if (stopping) return;
                setStopping(true);
                try {
                  await onStopLiveLocation();
                } finally {
                  setStopping(false);
                }
              }}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              {stopping ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Square className="w-3 h-3 fill-current" />
              )}
              <span>Stop Live Location</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
