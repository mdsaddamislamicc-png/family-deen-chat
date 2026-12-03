import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, Radio, Signal, Wifi, WifiOff } from 'lucide-react';
import { FamilyProfile, UserDeviceRecord } from '../lib/supabase';
import { formatRelativeDeviceTime, getIspBadgeVisual } from '../lib/deviceTelemetry';

type HeatmapTimeFilter = 'all' | '24h' | '7d';

interface AdminDeviceMapsProps {
  mode: 'heatmap' | 'signal';
  devices: UserDeviceRecord[];
  profiles: FamilyProfile[];
}

function getHeatmapColor(loginCount: number): {
  fill: string;
  stroke: string;
  label: string;
} {
  if (loginCount >= 10) {
    return { fill: '#DC2626', stroke: '#991B1B', label: '10+ logins' };
  }
  if (loginCount >= 5) {
    return { fill: '#F97316', stroke: '#C2410C', label: '5–9 logins' };
  }
  if (loginCount >= 2) {
    return { fill: '#EAB308', stroke: '#A16207', label: '2–4 logins' };
  }
  return { fill: '#16A34A', stroke: '#166534', label: '1 login' };
}

function getSignalCategory(device: UserDeviceRecord): {
  kind: 'great' | 'decent' | 'poor';
  fill: string;
  stroke: string;
  label: string;
} {
  const quality = (device.signal_quality || '').toLowerCase();
  const conn = (device.connection_type || '').toLowerCase();

  if (quality === 'poor') {
    return {
      kind: 'poor',
      fill: '#DC2626',
      stroke: '#991B1B',
      label: 'Poor signal',
    };
  }
  if (quality === 'great' || conn.includes('wi-fi') || conn.includes('wifi') || conn.includes('ethernet')) {
    return {
      kind: 'great',
      fill: '#15803D',
      stroke: '#14532D',
      label: 'Great for calls (WiFi)',
    };
  }
  return {
    kind: 'decent',
    fill: '#0284C7',
    stroke: '#0369A1',
    label: 'Decent (Mobile)',
  };
}

function buildSafePopupElement(lines: Array<{ label: string; bold?: boolean }>): HTMLElement {
  const container = document.createElement('div');
  container.className = 'text-xs space-y-0.5 min-w-[160px] text-[#0F2419]';
  lines.forEach((line) => {
    const p = document.createElement('p');
    p.className = line.bold ? 'font-semibold text-[#0F2419] m-0' : 'text-[#4A6355] m-0';
    p.textContent = line.label;
    container.appendChild(p);
  });
  return container;
}

export const AdminDeviceMaps: React.FC<AdminDeviceMapsProps> = ({
  mode,
  devices,
  profiles,
}) => {
  const [timeFilter, setTimeFilter] = useState<HeatmapTimeFilter>('all');
  const [tilesOffline, setTilesOffline] = useState(false);

  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const profileById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const filteredDevices = useMemo(() => {
    if (mode !== 'heatmap' || timeFilter === 'all') return devices;
    const cutoffMs =
      timeFilter === '24h'
        ? Date.now() - 24 * 60 * 60 * 1000
        : Date.now() - 7 * 24 * 60 * 60 * 1000;
    return devices.filter((d) => {
      const t = new Date(d.last_active_at || d.updated_at).getTime();
      return Number.isFinite(t) && t >= cutoffMs;
    });
  }, [devices, mode, timeFilter]);

  const mappableDevices = useMemo(
    () =>
      filteredDevices.filter(
        (d) =>
          typeof d.latitude === 'number' &&
          typeof d.longitude === 'number' &&
          Number.isFinite(d.latitude) &&
          Number.isFinite(d.longitude)
      ),
    [filteredDevices]
  );

  const uniqueLocationsCount = useMemo(() => {
    const keys = new Set(
      filteredDevices
        .map((d) =>
          [d.city, d.state, d.country]
            .filter(Boolean)
            .map((v) => v!.trim().toLowerCase())
            .join('|')
        )
        .filter(Boolean)
    );
    return keys.size;
  }, [filteredDevices]);

  const signalStats = useMemo(() => {
    let greatSpots = 0;
    let wifiSessions = 0;
    let mobileSessions = 0;
    for (const d of devices) {
      const cat = getSignalCategory(d);
      const connLower = (d.connection_type || '').toLowerCase();
      if (cat.kind === 'great') greatSpots++;
      if (connLower.includes('wi-fi') || connLower.includes('wifi') || connLower.includes('ethernet')) {
        wifiSessions++;
      } else {
        mobileSessions++;
      }
    }
    return { greatSpots, wifiSessions, mobileSessions };
  }, [devices]);

  // Initialize Leaflet map instance once per component mount
  useEffect(() => {
    const container = mapWrapperRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [22.9734, 78.6569],
      zoom: 4,
      zoomControl: true,
      attributionControl: true,
    });

    let tileErrors = 0;
    const tileLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap contributors',
      }
    );

    tileLayer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 3) {
        setTilesOffline(true);
      }
    });
    tileLayer.on('tileload', () => {
      setTilesOffline(false);
    });

    tileLayer.addTo(map);
    const layerGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    layerGroupRef.current = layerGroup;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(container);

    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize();
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-plot markers whenever mode, filter, or devices change
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    mappableDevices.forEach((device) => {
      const lat = device.latitude as number;
      const lng = device.longitude as number;
      bounds.push([lat, lng]);

      const ownerName =
        profileById.get(device.user_id)?.full_name || 'Family Member';
      const locationLabel =
        [device.city, device.state, device.country].filter(Boolean).join(', ') ||
        'Location unavailable';
      const ispLabel = getIspBadgeVisual(device.network_isp).label;

      if (mode === 'heatmap') {
        const logins = Math.max(1, Number(device.login_count || 1));
        const style = getHeatmapColor(logins);
        const radius = Math.min(18, 7 + Math.round(Math.log2(logins + 1) * 3));

        const marker = L.circleMarker([lat, lng], {
          radius,
          color: style.stroke,
          weight: 2,
          fillColor: style.fill,
          fillOpacity: 0.78,
        });

        marker.bindPopup(
          buildSafePopupElement([
            { label: ownerName, bold: true },
            { label: locationLabel },
            {
              label: `${logins} login${logins === 1 ? '' : 's'} · ${device.browser} • ${device.os}`,
            },
            {
              label: `${ispLabel} · ${formatRelativeDeviceTime(device.last_active_at)}`,
            },
          ])
        );
        marker.addTo(layerGroup);
      } else {
        const sig = getSignalCategory(device);
        const marker = L.circleMarker([lat, lng], {
          radius: 9,
          color: sig.stroke,
          weight: 2,
          fillColor: sig.fill,
          fillOpacity: 0.85,
        });

        marker.bindPopup(
          buildSafePopupElement([
            { label: ownerName, bold: true },
            { label: sig.label },
            {
              label: `${device.connection_type || 'Unknown'} · ${ispLabel}`,
            },
            { label: locationLabel },
          ])
        );
        marker.addTo(layerGroup);
      }
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 10);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 12 });
    }
    map.invalidateSize();
  }, [mappableDevices, mode, profileById]);

  return (
    <div className="space-y-4">
      {mode === 'heatmap' ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Time' },
                  { id: '24h', label: 'Last 24h' },
                  { id: '7d', label: 'Last 7 Days' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTimeFilter(pill.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                    timeFilter === pill.id
                      ? 'bg-[#15803D] text-white'
                      : 'bg-white border border-[#E2EBE4] text-[#4A6355] hover:text-[#0F2419]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#4A6355]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" />
                1 login
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EAB308]" />
                2–4 logins
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F97316]" />
                5–9 logins
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                10+ logins
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5">
              <p className="text-[11px] text-[#4A6355]">Total Devices</p>
              <p className="text-lg font-semibold text-[#0F2419] font-mono tabular-nums">
                {filteredDevices.length}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3.5 py-2.5">
              <p className="text-[11px] text-[#4A6355]">Unique Locations</p>
              <p className="text-lg font-semibold text-[#15803D] font-mono tabular-nums">
                {uniqueLocationsCount}
              </p>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#0F2419] flex items-center gap-1.5">
                <Signal className="w-4 h-4 text-[#15803D]" />
                Family Connection Map
              </h3>
              <p className="text-xs text-[#4A6355]">
                Call readiness across family members’ active Wi-Fi and mobile networks
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#4A6355]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#15803D]" />
                Great for calls (WiFi)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" />
                Decent (Mobile)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                Poor signal
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5">
              <p className="text-[11px] text-[#4A6355] truncate">
                Great Call Spots
              </p>
              <p className="text-lg font-semibold text-[#15803D] font-mono tabular-nums">
                {signalStats.greatSpots}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5">
              <p className="text-[11px] text-[#4A6355] truncate flex items-center gap-1">
                <Wifi className="w-3 h-3 text-teal-700 shrink-0" />
                WiFi Sessions
              </p>
              <p className="text-lg font-semibold text-[#0F2419] font-mono tabular-nums">
                {signalStats.wifiSessions}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2.5">
              <p className="text-[11px] text-[#4A6355] truncate flex items-center gap-1">
                <Radio className="w-3 h-3 text-[#0284C7] shrink-0" />
                Mobile Sessions
              </p>
              <p className="text-lg font-semibold text-[#0284C7] font-mono tabular-nums">
                {signalStats.mobileSessions}
              </p>
            </div>
          </div>
        </>
      )}

      {/* Map Canvas Container */}
      <div className="relative rounded-2xl overflow-hidden border border-[#E2EBE4] bg-[#EEF4F0]">
        {tilesOffline && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 flex items-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-700" />
            <span>
              OpenStreetMap tiles are unavailable offline — interactive device coordinates remain plotted below.
            </span>
          </div>
        )}

        <div
          ref={mapWrapperRef}
          className="w-full h-[300px] sm:h-[340px] z-0"
        />

        {mappableDevices.length === 0 && (
          <div className="absolute inset-0 z-10 bg-white/80 backdrop-blur-[1px] flex flex-col items-center justify-center p-6 text-center pointer-events-none">
            <MapPin className="w-7 h-7 text-[#15803D] mb-2" />
            <p className="text-sm font-semibold text-[#0F2419]">
              No coordinates recorded yet
            </p>
            <p className="text-xs text-[#4A6355] max-w-xs mt-1">
              Locations appear automatically as family members sign in or open the app with the Device Audit table active.
            </p>
          </div>
        )}
      </div>

      {/* Accessible Coordinate Summary List for Quick Inspection */}
      {mappableDevices.length > 0 && (
        <div className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] divide-y divide-[#E2EBE4] max-h-44 overflow-y-auto">
          {mappableDevices.slice(0, 20).map((device) => {
            const ownerName =
              profileById.get(device.user_id)?.full_name || 'Family Member';
            const isp = getIspBadgeVisual(device.network_isp);
            const badgeColor =
              mode === 'heatmap'
                ? getHeatmapColor(Math.max(1, Number(device.login_count || 1)))
                : getSignalCategory(device);
            return (
              <div
                key={`map-row-${device.id}`}
                className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F2419] truncate">
                    {ownerName}{' '}
                    <span className="font-normal text-[#4A6355]">
                      · {[device.city, device.country].filter(Boolean).join(', ') || 'Unknown'}
                    </span>
                  </p>
                  <p className="text-[11px] text-[#4A6355] truncate">
                    {isp.label} · {device.connection_type || 'Unknown'} ·{' '}
                    {mode === 'heatmap'
                      ? `${device.login_count || 1} login(s)`
                      : badgeColor.label}
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[#4A6355] shrink-0">
                  {Number(device.latitude).toFixed(2)},{' '}
                  {Number(device.longitude).toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
