import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  ExternalLink,
  Gauge,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Route,
  Square,
  WifiOff,
} from 'lucide-react';
import { openExternalUrlSafely } from '../lib/capacitorBridge';
import {
  calculateParticipantsDistanceMeters,
  formatDualSeparationPill,
  formatLiveLocationDistance,
  formatLiveLocationRemaining,
  formatLiveLocationSpeed,
  isLiveLocationPayloadActive,
  LiveLocationPayload,
  LiveLocationPeerPin,
} from '../lib/liveLocation';

interface LiveLocationMapCardProps {
  payload: LiveLocationPayload;
  senderName: string;
  senderAvatarUrl?: string | null;
  peerName: string;
  peerAvatarUrl?: string | null;
  peerOverlay?: LiveLocationPeerPin | null;
  isMine: boolean;
  isJoinedByMe?: boolean;
  joiningLiveMap?: boolean;
  isDarkTheme?: boolean;
  onStopLiveLocation?: () => Promise<void> | void;
  onJoinLiveLocation?: () => Promise<void> | void;
  onStopJoinedPin?: () => Promise<void> | void;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

function sanitizeImgUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  return escapeHtml(trimmed);
}

function buildParticipantAvatarDivIcon(params: {
  name: string;
  avatarUrl?: string | null;
  variant: 'sender' | 'peer';
  isLive: boolean;
}): L.DivIcon {
  const cleanName = (params.name || 'Member').trim();
  const shortName =
    cleanName.length > 14 ? `${cleanName.slice(0, 12)}…` : cleanName;
  const initial = escapeHtml(cleanName.charAt(0).toUpperCase() || 'M');
  const escapedLabel = escapeHtml(shortName);
  const safeImg = sanitizeImgUrl(params.avatarUrl);

  const isSender = params.variant === 'sender';
  const primaryHex = params.isLive
    ? isSender
      ? '#15803D'
      : '#2563EB'
    : '#64748B';
  const ringBg = params.isLive
    ? isSender
      ? 'rgba(34,197,94,0.34)'
      : 'rgba(59,130,246,0.34)'
    : 'transparent';

  const pulseHtml = params.isLive
    ? `<span style="position:absolute;top:0;left:50%;transform:translateX(-50%);width:34px;height:34px;border-radius:9999px;background:${ringBg};animation:ping 1.7s cubic-bezier(0,0,0.2,1) infinite;"></span>`
    : '';

  const imgHtml = safeImg
    ? `<img src="${safeImg}" alt="" referrerpolicy="no-referrer" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:9999px;" onerror="this.style.display='none'" />`
    : '';

  return L.divIcon({
    className: '',
    iconSize: [96, 54],
    iconAnchor: [48, 18],
    html: `
      <div style="position:relative;width:96px;height:54px;display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        ${pulseHtml}
        <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:${primaryHex};color:#ffffff;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.42);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;">
          <span>${initial}</span>
          ${imgHtml}
        </div>
        <span style="margin-top:2px;max-width:94px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 6px;border-radius:9999px;background:${primaryHex};color:#ffffff;border:1.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.28);font-size:10px;font-weight:700;line-height:1.25;font-family:system-ui,-apple-system,sans-serif;">
          ${escapedLabel}
        </span>
      </div>
    `,
  });
}

export const LiveLocationMapCard: React.FC<LiveLocationMapCardProps> = ({
  payload,
  senderName,
  senderAvatarUrl = null,
  peerName,
  peerAvatarUrl = null,
  peerOverlay = null,
  isMine,
  isJoinedByMe = false,
  joiningLiveMap = false,
  isDarkTheme = false,
  onStopLiveLocation,
  onJoinLiveLocation,
  onStopJoinedPin,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  // Sender layers
  const senderMarkerRef = useRef<L.Marker | null>(null);
  const senderCircleRef = useRef<L.Circle | null>(null);
  const senderPolylineRef = useRef<L.Polyline | null>(null);
  const senderStartDotRef = useRef<L.CircleMarker | null>(null);
  const lastSenderIconKeyRef = useRef<string>('');

  // Peer layers
  const peerMarkerRef = useRef<L.Marker | null>(null);
  const peerCircleRef = useRef<L.Circle | null>(null);
  const peerPolylineRef = useRef<L.Polyline | null>(null);
  const connectorLineRef = useRef<L.Polyline | null>(null);
  const lastPeerIconKeyRef = useRef<string>('');

  const isProgrammaticMoveRef = useRef(false);

  const [expanded, setExpanded] = useState(false);
  const [userPanned, setUserPanned] = useState(false);
  const [tilesOffline, setTilesOffline] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stoppingPeer, setStoppingPeer] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isLive = isLiveLocationPayloadActive(payload, nowMs);

  const resolvedSenderName =
    payload.senderName?.trim() || senderName.trim() || 'Member';
  const resolvedSenderAvatar = payload.senderAvatarUrl || senderAvatarUrl || null;

  // Prefer fresher peer pin between embedded payload.peer and real-time overlay
  const resolvedPeer = useMemo<LiveLocationPeerPin | null>(() => {
    const embedded = payload.peer || null;
    if (!embedded && !peerOverlay) return null;
    if (peerOverlay && !embedded) return peerOverlay;
    if (embedded && !peerOverlay) return embedded;
    if (embedded && peerOverlay) {
      const embMs = new Date(embedded.updatedAt).getTime() || 0;
      const ovMs = new Date(peerOverlay.updatedAt).getTime() || 0;
      return ovMs >= embMs ? peerOverlay : embedded;
    }
    return null;
  }, [payload.peer, peerOverlay]);

  const resolvedPeerName =
    resolvedPeer?.name?.trim() || peerName.trim() || 'Family Member';
  const resolvedPeerAvatar =
    resolvedPeer?.avatarUrl ||
    (!isMine ? senderAvatarUrl : peerAvatarUrl) ||
    peerAvatarUrl ||
    null;

  const hasDualPins = Boolean(resolvedPeer && isLive);

  const separationInfo = useMemo(() => {
    if (!resolvedPeer) return null;
    const distM = calculateParticipantsDistanceMeters(
      payload.lat,
      payload.lng,
      resolvedPeer.lat,
      resolvedPeer.lng
    );
    return {
      distanceM: distM,
      ...formatDualSeparationPill(
        resolvedSenderName,
        resolvedPeerName,
        distM
      ),
    };
  }, [
    payload.lat,
    payload.lng,
    resolvedPeer,
    resolvedSenderName,
    resolvedPeerName,
  ]);

  // Tick countdown once per second only while session is active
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

  const fitMapToParticipants = (
    map: L.Map,
    sLat: number,
    sLng: number,
    peerPin: LiveLocationPeerPin | null,
    animate: boolean
  ) => {
    isProgrammaticMoveRef.current = true;
    if (peerPin) {
      const bounds = L.latLngBounds(
        [sLat, sLng],
        [peerPin.lat, peerPin.lng]
      );
      map.fitBounds(bounds, {
        padding: [48, 48],
        maxZoom: 16,
        animate,
      });
    } else {
      map.panTo([sLat, sLng], { animate, duration: 0.45 });
    }
    window.setTimeout(() => {
      isProgrammaticMoveRef.current = false;
    }, 520);
  };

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
    senderPolylineRef.current = polyline;

    const startPt = trailPoints[0];
    const startDot = L.circleMarker(startPt, {
      radius: 4,
      color: '#FFFFFF',
      weight: 2,
      fillColor: '#15803D',
      fillOpacity: 1,
    }).addTo(map);
    senderStartDotRef.current = startDot;

    const accuracyCircle = L.circle([payload.lat, payload.lng], {
      radius: Math.max(8, Math.min(250, payload.acc || 18)),
      color: isLive ? '#16A34A' : '#64748B',
      weight: 1.5,
      fillColor: isLive ? '#22C55E' : '#94A3B8',
      fillOpacity: 0.16,
    }).addTo(map);
    senderCircleRef.current = accuracyCircle;

    const senderIconKey = `${resolvedSenderName}|${resolvedSenderAvatar || ''}|${isLive}`;
    lastSenderIconKeyRef.current = senderIconKey;
    const marker = L.marker([payload.lat, payload.lng], {
      icon: buildParticipantAvatarDivIcon({
        name: resolvedSenderName,
        avatarUrl: resolvedSenderAvatar,
        variant: 'sender',
        isLive,
      }),
      keyboard: false,
      zIndexOffset: 100,
    }).addTo(map);
    senderMarkerRef.current = marker;

    if (resolvedPeer) {
      fitMapToParticipants(map, payload.lat, payload.lng, resolvedPeer, false);
    }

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
      senderMarkerRef.current = null;
      senderCircleRef.current = null;
      senderPolylineRef.current = null;
      senderStartDotRef.current = null;
      peerMarkerRef.current = null;
      peerCircleRef.current = null;
      peerPolylineRef.current = null;
      connectorLineRef.current = null;
      lastSenderIconKeyRef.current = '';
      lastPeerIconKeyRef.current = '';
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
        fitMapToParticipants(
          map,
          payload.lat,
          payload.lng,
          resolvedPeer,
          true
        );
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [expanded, payload.lat, payload.lng, resolvedPeer, userPanned]);

  // Smoothly update BOTH sender and peer markers, trails, connector line & camera
  useEffect(() => {
    const map = mapInstanceRef.current;
    const senderMarker = senderMarkerRef.current;
    const senderCircle = senderCircleRef.current;
    const senderPolyline = senderPolylineRef.current;
    if (!map || !senderMarker || !senderCircle || !senderPolyline) return;

    const senderLatLng: L.LatLngExpression = [payload.lat, payload.lng];
    senderMarker.setLatLng(senderLatLng);

    const nextSenderIconKey = `${resolvedSenderName}|${resolvedSenderAvatar || ''}|${isLive}`;
    if (lastSenderIconKeyRef.current !== nextSenderIconKey) {
      lastSenderIconKeyRef.current = nextSenderIconKey;
      senderMarker.setIcon(
        buildParticipantAvatarDivIcon({
          name: resolvedSenderName,
          avatarUrl: resolvedSenderAvatar,
          variant: 'sender',
          isLive,
        })
      );
    }

    senderCircle.setLatLng(senderLatLng);
    senderCircle.setRadius(Math.max(8, Math.min(250, payload.acc || 18)));
    senderCircle.setStyle({
      color: isLive ? '#16A34A' : '#64748B',
      fillColor: isLive ? '#22C55E' : '#94A3B8',
    });

    const senderTrailPts: L.LatLngExpression[] =
      Array.isArray(payload.trail) && payload.trail.length > 0
        ? payload.trail
        : [senderLatLng];
    senderPolyline.setLatLngs(senderTrailPts);
    if (senderStartDotRef.current && senderTrailPts.length > 0) {
      senderStartDotRef.current.setLatLng(senderTrailPts[0]);
    }

    // Peer participant pin, trail, accuracy ring & dashed connecting line
    if (resolvedPeer) {
      const peerLatLng: L.LatLngExpression = [
        resolvedPeer.lat,
        resolvedPeer.lng,
      ];
      const peerTrailPts: L.LatLngExpression[] =
        Array.isArray(resolvedPeer.trail) && resolvedPeer.trail.length > 0
          ? resolvedPeer.trail
          : [peerLatLng];

      if (!peerPolylineRef.current) {
        peerPolylineRef.current = L.polyline(peerTrailPts, {
          color: '#2563EB',
          weight: 4,
          opacity: 0.85,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(map);
      } else {
        peerPolylineRef.current.setLatLngs(peerTrailPts);
      }

      if (!peerCircleRef.current) {
        peerCircleRef.current = L.circle(peerLatLng, {
          radius: Math.max(8, Math.min(250, resolvedPeer.acc || 18)),
          color: isLive ? '#2563EB' : '#64748B',
          weight: 1.5,
          fillColor: isLive ? '#3B82F6' : '#94A3B8',
          fillOpacity: 0.16,
        }).addTo(map);
      } else {
        peerCircleRef.current.setLatLng(peerLatLng);
        peerCircleRef.current.setRadius(
          Math.max(8, Math.min(250, resolvedPeer.acc || 18))
        );
        peerCircleRef.current.setStyle({
          color: isLive ? '#2563EB' : '#64748B',
          fillColor: isLive ? '#3B82F6' : '#94A3B8',
        });
      }

      if (!connectorLineRef.current) {
        connectorLineRef.current = L.polyline([senderLatLng, peerLatLng], {
          color: '#0F172A',
          weight: 2.5,
          opacity: 0.72,
          dashArray: '6, 8',
        }).addTo(map);
      } else {
        connectorLineRef.current.setLatLngs([senderLatLng, peerLatLng]);
      }

      const nextPeerIconKey = `${resolvedPeerName}|${resolvedPeerAvatar || ''}|${isLive}`;
      if (!peerMarkerRef.current) {
        lastPeerIconKeyRef.current = nextPeerIconKey;
        peerMarkerRef.current = L.marker(peerLatLng, {
          icon: buildParticipantAvatarDivIcon({
            name: resolvedPeerName,
            avatarUrl: resolvedPeerAvatar,
            variant: 'peer',
            isLive,
          }),
          keyboard: false,
          zIndexOffset: 110,
        }).addTo(map);
      } else {
        peerMarkerRef.current.setLatLng(peerLatLng);
        if (lastPeerIconKeyRef.current !== nextPeerIconKey) {
          lastPeerIconKeyRef.current = nextPeerIconKey;
          peerMarkerRef.current.setIcon(
            buildParticipantAvatarDivIcon({
              name: resolvedPeerName,
              avatarUrl: resolvedPeerAvatar,
              variant: 'peer',
              isLive,
            })
          );
        }
      }
    } else {
      if (peerMarkerRef.current) {
        peerMarkerRef.current.remove();
        peerMarkerRef.current = null;
        lastPeerIconKeyRef.current = '';
      }
      if (peerCircleRef.current) {
        peerCircleRef.current.remove();
        peerCircleRef.current = null;
      }
      if (peerPolylineRef.current) {
        peerPolylineRef.current.remove();
        peerPolylineRef.current = null;
      }
      if (connectorLineRef.current) {
        connectorLineRef.current.remove();
        connectorLineRef.current = null;
      }
    }

    if (!userPanned) {
      fitMapToParticipants(
        map,
        payload.lat,
        payload.lng,
        resolvedPeer,
        true
      );
    }
  }, [
    payload.lat,
    payload.lng,
    payload.acc,
    payload.trail,
    resolvedPeer,
    resolvedSenderName,
    resolvedSenderAvatar,
    resolvedPeerName,
    resolvedPeerAvatar,
    isLive,
    userPanned,
  ]);

  const handleRecenter = (e: React.MouseEvent) => {
    e.stopPropagation();
    const map = mapInstanceRef.current;
    setUserPanned(false);
    if (!map) return;
    isProgrammaticMoveRef.current = true;
    if (resolvedPeer) {
      const bounds = L.latLngBounds(
        [payload.lat, payload.lng],
        [resolvedPeer.lat, resolvedPeer.lng]
      );
      map.fitBounds(bounds, {
        padding: [48, 48],
        maxZoom: 16,
        animate: true,
      });
    } else {
      map.setView([payload.lat, payload.lng], Math.max(map.getZoom(), 16), {
        animate: true,
      });
    }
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
      className={`w-[274px] sm:w-[324px] max-w-full rounded-xl border overflow-hidden ${cardSurfaceClass}`}
    >
      {/* Prominent Dual-Participant Live Separation Pill Header */}
      {separationInfo && (
        <div
          className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold border-b ${
            separationInfo.nearby
              ? 'bg-emerald-600 text-white border-emerald-400/40'
              : 'bg-[#0F2419] text-white border-white/15'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isLive
                  ? separationInfo.nearby
                    ? 'bg-white animate-ping'
                    : 'bg-[#22C55E] animate-pulse'
                  : 'bg-slate-400'
              }`}
            />
            <span className="truncate">{separationInfo.text}</span>
          </span>
          <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/15 shrink-0">
            Dual Live
          </span>
        </div>
      )}

      {/* Interactive OpenStreetMap Road Map Viewport */}
      <div
        className={`relative z-0 isolate w-full transition-[height] duration-200 bg-[#E5EDE7] ${
          expanded ? 'h-80' : 'h-52'
        }`}
      >
        <div
          ref={mapContainerRef}
          className="w-full h-full z-0"
          aria-label={`Live location map for ${resolvedSenderName}`}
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

        {/* 1-Tap Recenter / Recenter Both Button */}
        {userPanned && (
          <button
            type="button"
            onClick={handleRecenter}
            aria-label={hasDualPins ? 'Recenter both pins' : 'Recenter on live pin'}
            className="absolute bottom-2 right-2 z-10 px-2.5 py-1 rounded-full bg-[#15803D] hover:bg-[#14532D] text-white text-[11px] font-bold shadow-md inline-flex items-center gap-1 active:scale-95 transition-all"
          >
            <Crosshair className="w-3 h-3" />
            <span>{hasDualPins ? 'Recenter Both' : 'Recenter'}</span>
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
                {resolvedPeer
                  ? isLive
                    ? `${resolvedSenderName} & ${resolvedPeerName} Live`
                    : `${resolvedSenderName} & ${resolvedPeerName} Ended`
                  : isMine
                    ? isLive
                      ? 'Sharing Live Location'
                      : 'Your Live Location Ended'
                    : isLive
                      ? `${resolvedSenderName}'s Live Location`
                      : `${resolvedSenderName}'s Live Location Ended`}
              </span>
            </p>
            <p className={`text-[10px] font-mono tabular-nums mt-0.5 ${mutedTextClass}`}>
              {payload.lat.toFixed(5)}, {payload.lng.toFixed(5)}
              {typeof payload.acc === 'number' ? ` · ±${payload.acc}m GPS` : ''}
            </p>
          </div>
        </div>

        {/* Participant Legend & Telemetry Chips */}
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
          {resolvedPeer && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600/15 border border-blue-500/35 text-blue-600 dark:text-blue-200">
              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
              <span className="truncate max-w-[110px]">
                {resolvedPeerName}: {formatLiveLocationSpeed(resolvedPeer.speedMps)}
              </span>
            </span>
          )}
        </div>

        {/* Actions: Recipient Join / Stop My Pin + Google Maps + Sender Stop */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {!isMine && isLive && !isJoinedByMe && onJoinLiveLocation && (
            <button
              type="button"
              disabled={joiningLiveMap}
              onClick={async (e) => {
                e.stopPropagation();
                if (joiningLiveMap) return;
                await onJoinLiveLocation();
              }}
              className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
            >
              {joiningLiveMap ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <MapPin className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {joiningLiveMap
                  ? 'Locking Your GPS Pin...'
                  : '📍 Join Map (Show My Pin Too)'}
              </span>
            </button>
          )}

          {!isMine && isLive && isJoinedByMe && onStopJoinedPin && (
            <button
              type="button"
              disabled={stoppingPeer}
              onClick={async (e) => {
                e.stopPropagation();
                if (stoppingPeer) return;
                setStoppingPeer(true);
                try {
                  await onStopJoinedPin();
                } finally {
                  setStoppingPeer(false);
                }
              }}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              {stoppingPeer ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Square className="w-3 h-3 fill-current" />
              )}
              <span>Stop My Pin</span>
            </button>
          )}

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
