import React from 'react';
import {
  Battery,
  BatteryCharging,
  Check,
  Copy,
  Database,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { buildBackendApiUrl } from '../lib/capacitorBridge';
import { supabase } from '../lib/supabase';

export interface AdminBucketUsageItem {
  bucketId: string;
  usedBytes: number;
  fileCount: number;
}

export interface AdminUsageStats {
  ok: boolean;
  source: 'rpc' | 'storage_api' | 'unconfigured';
  dbAvailable: boolean;
  needsUsageSql: boolean;
  dbUsedBytes: number | null;
  dbLimitBytes: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
  storageFileCount: number;
  buckets: AdminBucketUsageItem[];
  measuredAt: string;
  reason?: string;
}

export interface CleanupUsageDelta {
  storageFreedBytes: number;
  dbFreedBytes: number;
  ranAt: string;
}

const DEFAULT_DB_LIMIT_BYTES = 524_288_000;
const DEFAULT_STORAGE_LIMIT_BYTES = 1_073_741_824;

const KNOWN_STORAGE_BUCKETS = [
  'safe-checkin-selfies',
  'chat-media',
  'avatars',
  'verification-videos',
  'moderation-evidence',
  'admin-archives',
] as const;

interface RawStorageStatsRpcPayload {
  db_used_bytes?: number | string | null;
  db_limit_bytes?: number | string | null;
  storage_used_bytes?: number | string | null;
  storage_limit_bytes?: number | string | null;
  storage_file_count?: number | string | null;
  buckets?: Array<{
    bucket_id?: string;
    used_bytes?: number | string | null;
    file_count?: number | string | null;
  }>;
  measured_at?: string;
}

function toSafeNonNegativeNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function isMissingStorageStatsRpcError(
  err: { code?: string; message?: string; details?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const text = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    text.includes('could not find the function') ||
    (text.includes('get_admin_storage_stats') && text.includes('does not exist'))
  );
}

function isPermissionDeniedRpcError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42501' ||
    msg.includes('only the verified super admin') ||
    msg.includes('permission denied')
  );
}

async function listKnownBucketsClientFallback(): Promise<{
  buckets: AdminBucketUsageItem[];
  storageUsedBytes: number;
  storageFileCount: number;
}> {
  const sumBucket = async (bucketId: string): Promise<AdminBucketUsageItem> => {
    let usedBytes = 0;
    let fileCount = 0;
    const queue: Array<{ prefix: string; depth: number }> = [
      { prefix: '', depth: 0 },
    ];
    let requests = 0;

    while (queue.length > 0 && requests < 18) {
      const current = queue.shift()!;
      requests += 1;
      const { data, error } = await supabase.storage
        .from(bucketId)
        .list(current.prefix, { limit: 100, offset: 0 });
      if (error || !Array.isArray(data) || data.length === 0) {
        continue;
      }
      for (const entry of data) {
        if (!entry?.name) continue;
        if (entry.id === null) {
          if (current.depth < 2) {
            queue.push({
              prefix: current.prefix
                ? `${current.prefix}/${entry.name}`
                : entry.name,
              depth: current.depth + 1,
            });
          }
        } else {
          const metaSize = (entry.metadata as { size?: number | string } | null)
            ?.size;
          usedBytes += toSafeNonNegativeNumber(metaSize, 0);
          fileCount += 1;
        }
      }
    }
    return { bucketId, usedBytes, fileCount };
  };

  const buckets = await Promise.all(
    KNOWN_STORAGE_BUCKETS.map((id) =>
      sumBucket(id).catch(() => ({ bucketId: id, usedBytes: 0, fileCount: 0 }))
    )
  );
  buckets.sort(
    (a, b) => b.usedBytes - a.usedBytes || a.bucketId.localeCompare(b.bucketId)
  );

  const storageUsedBytes = buckets.reduce((acc, b) => acc + b.usedBytes, 0);
  const storageFileCount = buckets.reduce((acc, b) => acc + b.fileCount, 0);
  return { buckets, storageUsedBytes, storageFileCount };
}

export async function fetchAdminUsageStats(): Promise<AdminUsageStats> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Missing Super Admin session token. Please sign in again.');
  }

  // 1. Primary Exact Source (works directly on Native Android APK & Web without /api/*):
  //    Authenticated client-side call to public.get_admin_storage_stats() SQL RPC
  //    (server-side SECURITY DEFINER strictly enforces verified Super Admin role).
  let rpcMissing = false;
  let rpcErrorMessage: string | null = null;

  try {
    const { data: rpcRaw, error: rpcError } = await supabase.rpc(
      'get_admin_storage_stats'
    );

    if (!rpcError && rpcRaw) {
      const stats = (
        Array.isArray(rpcRaw) ? rpcRaw[0] : rpcRaw
      ) as RawStorageStatsRpcPayload | null;
      const parsedDbBytes =
        stats && stats.db_used_bytes !== null && stats.db_used_bytes !== undefined
          ? Number(stats.db_used_bytes)
          : NaN;

      if (stats && Number.isFinite(parsedDbBytes)) {
        const buckets: AdminBucketUsageItem[] = Array.isArray(stats.buckets)
          ? stats.buckets.map((b) => ({
              bucketId: String(b?.bucket_id || 'unknown'),
              usedBytes: toSafeNonNegativeNumber(b?.used_bytes, 0),
              fileCount: toSafeNonNegativeNumber(b?.file_count, 0),
            }))
          : [];

        return {
          ok: true,
          source: 'rpc',
          dbAvailable: true,
          needsUsageSql: false,
          dbUsedBytes: Math.max(0, parsedDbBytes),
          dbLimitBytes: toSafeNonNegativeNumber(
            stats.db_limit_bytes,
            DEFAULT_DB_LIMIT_BYTES
          ),
          storageUsedBytes: toSafeNonNegativeNumber(stats.storage_used_bytes, 0),
          storageLimitBytes: toSafeNonNegativeNumber(
            stats.storage_limit_bytes,
            DEFAULT_STORAGE_LIMIT_BYTES
          ),
          storageFileCount: toSafeNonNegativeNumber(stats.storage_file_count, 0),
          buckets,
          measuredAt: stats.measured_at || new Date().toISOString(),
        };
      }
    } else if (rpcError) {
      if (isPermissionDeniedRpcError(rpcError)) {
        throw new Error(
          'Only the verified Super Admin can inspect database & storage usage.'
        );
      }
      rpcMissing = isMissingStorageStatsRpcError(rpcError);
      rpcErrorMessage = rpcError.message || null;
    }
  } catch (err) {
    if (
      err instanceof Error &&
      /verified super admin/i.test(err.message)
    ) {
      throw err;
    }
    rpcErrorMessage = err instanceof Error ? err.message : null;
  }

  // 2. Optional Hosted Web Backend Fallback (only when an /api backend is reachable)
  const statsUrl = buildBackendApiUrl('/api/admin/usage-stats');
  if (statsUrl) {
    try {
      const resp = await fetch(statsUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        const payload = (await resp.json().catch(() => ({}))) as Partial<AdminUsageStats>;
        return {
          ok: Boolean(payload.ok),
          source: payload.source || 'unconfigured',
          dbAvailable: Boolean(payload.dbAvailable),
          needsUsageSql: Boolean(payload.needsUsageSql),
          dbUsedBytes:
            typeof payload.dbUsedBytes === 'number' ? payload.dbUsedBytes : null,
          dbLimitBytes:
            typeof payload.dbLimitBytes === 'number'
              ? payload.dbLimitBytes
              : DEFAULT_DB_LIMIT_BYTES,
          storageUsedBytes:
            typeof payload.storageUsedBytes === 'number'
              ? payload.storageUsedBytes
              : 0,
          storageLimitBytes:
            typeof payload.storageLimitBytes === 'number'
              ? payload.storageLimitBytes
              : DEFAULT_STORAGE_LIMIT_BYTES,
          storageFileCount:
            typeof payload.storageFileCount === 'number'
              ? payload.storageFileCount
              : 0,
          buckets: Array.isArray(payload.buckets) ? payload.buckets : [],
          measuredAt: payload.measuredAt || new Date().toISOString(),
          reason: payload.reason,
        };
      }
    } catch {
      // Ignore unreachable /api endpoint on native APK and continue to client bucket scan
    }
  }

  // 3. Direct Supabase Storage API Fallback when SQL RPC hasn't been installed yet
  if (rpcMissing) {
    const listed = await listKnownBucketsClientFallback();
    return {
      ok: true,
      source: 'storage_api',
      dbAvailable: false,
      needsUsageSql: true,
      dbUsedBytes: null,
      dbLimitBytes: DEFAULT_DB_LIMIT_BYTES,
      storageUsedBytes: listed.storageUsedBytes,
      storageLimitBytes: DEFAULT_STORAGE_LIMIT_BYTES,
      storageFileCount: listed.storageFileCount,
      buckets: listed.buckets,
      measuredAt: new Date().toISOString(),
      reason:
        'Tap Copy Usage SQL and run it once in Supabase SQL Editor for exact PostgreSQL database & all-bucket size.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'No internet connection. Please check your network and tap Refresh Meter again.'
    );
  }

  throw new Error(
    rpcErrorMessage && !/failed to fetch|load failed|networkerror/i.test(rpcErrorMessage)
      ? rpcErrorMessage
      : 'Could not reach Supabase right now. Check your internet and tap Refresh Meter.'
  );
}

export function formatMegabytesExact(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  if (mb > 0 && mb < 0.01) return '<0.01';
  return mb.toFixed(2);
}

export function formatBytesCompactLabel(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe === 0) return '0 KB';
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

const BUCKET_DISPLAY_LABELS: Record<string, string> = {
  'safe-checkin-selfies': 'Safe Check-In Selfies',
  'chat-media': 'Chat Media',
  avatars: 'Family Avatars',
  'verification-videos': '5s Verification Clips',
  'moderation-evidence': 'Safety Evidence',
  'admin-archives': 'PDF Archives',
};

function getHealthBarStyle(usedPercent: number): {
  barClass: string;
  textClass: string;
  label: string;
} {
  if (usedPercent >= 90) {
    return {
      barClass: 'bg-[#DC2626]',
      textClass: 'text-[#B91C1C]',
      label: 'Critical',
    };
  }
  if (usedPercent >= 70) {
    return {
      barClass: 'bg-[#D97706]',
      textClass: 'text-[#B45309]',
      label: 'Warming',
    };
  }
  return {
    barClass: 'bg-[#16A34A]',
    textClass: 'text-[#15803D]',
    label: 'Healthy',
  };
}

interface AdminStorageBatteryMeterProps {
  stats: AdminUsageStats | null;
  loading: boolean;
  error: string | null;
  cleanupDelta: CleanupUsageDelta | null;
  copiedSql: boolean;
  onRefresh: () => void;
  onCopyUsageSql: () => void;
}

export const AdminStorageBatteryMeter: React.FC<
  AdminStorageBatteryMeterProps
> = ({
  stats,
  loading,
  error,
  cleanupDelta,
  copiedSql,
  onRefresh,
  onCopyUsageSql,
}) => {
  const dbLimit = stats?.dbLimitBytes || 524_288_000;
  const dbUsed = stats?.dbUsedBytes ?? 0;
  const dbUsedPct = stats?.dbAvailable
    ? Math.min(100, Math.max(0, (dbUsed / dbLimit) * 100))
    : 0;
  const dbFreePct = Math.max(0, 100 - dbUsedPct);
  const dbHealth = getHealthBarStyle(dbUsedPct);

  const storageLimit = stats?.storageLimitBytes || 1_073_741_824;
  const storageUsed = stats?.storageUsedBytes ?? 0;
  const storageUsedPct = Math.min(100, Math.max(0, (storageUsed / storageLimit) * 100));
  const storageFreePct = Math.max(0, 100 - storageUsedPct);
  const storageHealth = getHealthBarStyle(storageUsedPct);

  return (
    <section className="rounded-2xl border border-[#E2EBE4] bg-white p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] border border-[#D4E2D7] text-[#15803D] flex items-center justify-center shrink-0">
            {cleanupDelta && cleanupDelta.storageFreedBytes + cleanupDelta.dbFreedBytes > 0 ? (
              <BatteryCharging className="w-4 h-4" />
            ) : (
              <Battery className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
              Live Database &amp; Storage Battery
            </h3>
            <p className="text-[11px] text-[#4A6355] font-mono tabular-nums mt-0.5">
              {stats?.measuredAt
                ? `Updated ${new Date(stats.measuredAt).toLocaleTimeString()}`
                : 'Supabase Free Tier · 500 MB DB · 1,024 MB Storage'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(!stats || stats.needsUsageSql) && (
            <button
              type="button"
              onClick={onCopyUsageSql}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] hover:bg-[#DCFCE7] text-[#14532D] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {copiedSql ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied SQL</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Usage SQL</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] hover:bg-[#F2F6F3] text-[#0F2419] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-55 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh Meter'}</span>
          </button>
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      {cleanupDelta &&
        (cleanupDelta.storageFreedBytes > 0 || cleanupDelta.dbFreedBytes > 0) && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2 text-xs text-[#14532D] flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
            <span className="font-semibold">
              Cleanup Freed {formatBytesCompactLabel(cleanupDelta.storageFreedBytes)} Storage
              {cleanupDelta.dbFreedBytes > 0
                ? ` · ${formatBytesCompactLabel(cleanupDelta.dbFreedBytes)} DB`
                : ''}
            </span>
            <span className="text-[11px] text-[#2E523A]">
              {new Date(cleanupDelta.ranAt).toLocaleTimeString()}
            </span>
          </div>
        )}

      {/* Dual Visual Battery Meters */}
      {loading && !stats ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="h-24 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] animate-pulse" />
          <div className="h-24 rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Database Battery (500 MB) */}
          <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2419]">
                <Database className="w-3.5 h-3.5 text-[#15803D]" />
                <span>PostgreSQL Database</span>
              </div>
              <span
                className={`text-[11px] font-mono font-semibold tabular-nums ${
                  stats?.dbAvailable ? dbHealth.textClass : 'text-[#4A6355]'
                }`}
              >
                {stats?.dbAvailable
                  ? `${dbFreePct.toFixed(1)}% Free · ${dbHealth.label}`
                  : 'SQL Setup Needed'}
              </span>
            </div>

            {/* Battery Shell */}
            <div className="flex items-center gap-1" aria-label="Database usage meter">
              <div className="flex-1 h-5 rounded-lg border border-[#CBD8CF] bg-white p-0.5 overflow-hidden">
                <div
                  className={`h-full rounded-md transition-all duration-300 ${
                    stats?.dbAvailable ? dbHealth.barClass : 'bg-[#CBD8CF]'
                  }`}
                  style={{
                    width: stats?.dbAvailable
                      ? `${Math.max(dbUsed > 0 ? 3 : 0, dbUsedPct)}%`
                      : '0%',
                  }}
                />
              </div>
              <div className="w-1 h-2.5 rounded-r-sm bg-[#CBD8CF]" />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#4A6355]">
              {stats?.dbAvailable ? (
                <>
                  <span className="font-semibold text-[#0F2419]">
                    {formatMegabytesExact(dbUsed)} / 500 MB
                  </span>
                  <span>
                    {formatMegabytesExact(Math.max(0, dbLimit - dbUsed))} MB free
                  </span>
                </>
              ) : (
                <span>Run Copy Usage SQL in Supabase to read exact 500 MB DB size</span>
              )}
            </div>
          </div>

          {/* File Storage Battery (1,024 MB) */}
          <div className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2419]">
                <HardDrive className="w-3.5 h-3.5 text-[#15803D]" />
                <span>File Storage Buckets</span>
              </div>
              <span
                className={`text-[11px] font-mono font-semibold tabular-nums ${storageHealth.textClass}`}
              >
                {storageFreePct.toFixed(1)}% Free · {storageHealth.label}
              </span>
            </div>

            {/* Battery Shell */}
            <div className="flex items-center gap-1" aria-label="File storage usage meter">
              <div className="flex-1 h-5 rounded-lg border border-[#CBD8CF] bg-white p-0.5 overflow-hidden">
                <div
                  className={`h-full rounded-md transition-all duration-300 ${storageHealth.barClass}`}
                  style={{
                    width: `${Math.max(storageUsed > 0 ? 3 : 0, storageUsedPct)}%`,
                  }}
                />
              </div>
              <div className="w-1 h-2.5 rounded-r-sm bg-[#CBD8CF]" />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#4A6355]">
              <span className="font-semibold text-[#0F2419]">
                {formatMegabytesExact(storageUsed)} / 1,024 MB
              </span>
              <span>
                {formatMegabytesExact(Math.max(0, storageLimit - storageUsed))} MB free ·{' '}
                {stats?.storageFileCount ?? 0} file{(stats?.storageFileCount ?? 0) === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 6-Bucket Breakdown Grid */}
      {stats && stats.buckets.length > 0 && (
        <div className="pt-1 border-t border-[#E2EBE4] space-y-2">
          <p className="text-[11px] font-semibold text-[#4A6355]">
            Storage Bucket Breakdown
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {stats.buckets.slice(0, 6).map((bucket) => (
              <div
                key={bucket.bucketId}
                className="rounded-xl border border-[#E2EBE4] bg-[#FAFBF9] px-3 py-2 flex flex-col gap-0.5"
              >
                <span className="text-[11px] font-medium text-[#0F2419] truncate">
                  {BUCKET_DISPLAY_LABELS[bucket.bucketId] || bucket.bucketId}
                </span>
                <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                  <span className="font-semibold text-[#15803D]">
                    {formatBytesCompactLabel(bucket.usedBytes)}
                  </span>
                  <span className="text-[#4A6355]">
                    {bucket.fileCount} file{bucket.fileCount === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
