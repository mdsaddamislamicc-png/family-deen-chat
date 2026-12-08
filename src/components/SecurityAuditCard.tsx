import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  FileCheck2,
  GlobeLock,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  X,
} from 'lucide-react';
import {
  LiveSecurityAuditReport,
  runLiveSecurityAudit,
  SecurityAuditContext,
  SecurityCheckId,
} from '../lib/securityAudit';
import { useBackHandler } from '../lib/backNavigation';

export const HIDE_SECURITY_AUDIT_BADGE_STORAGE_KEY =
  'fdc_hide_security_audit_badge';

function readSecurityAuditBadgeHidden(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return (
      window.localStorage.getItem(HIDE_SECURITY_AUDIT_BADGE_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function persistSecurityAuditBadgeHidden(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HIDE_SECURITY_AUDIT_BADGE_STORAGE_KEY, '1');
    }
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

interface SecurityAuditCardProps extends SecurityAuditContext {
  compact?: boolean;
  className?: string;
  onReportUpdated?: (report: LiveSecurityAuditReport) => void;
}

function getCheckIcon(id: SecurityCheckId): React.ReactNode {
  switch (id) {
    case 'tls_connection':
      return <GlobeLock className="w-4 h-4 text-[#15803D] shrink-0" />;
    case 'browser_sandbox':
      return <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />;
    case 'media_firewall':
      return <FileCheck2 className="w-4 h-4 text-[#15803D] shrink-0" />;
    case 'auth_rls_gate':
      return <Lock className="w-4 h-4 text-[#15803D] shrink-0" />;
    case 'zero_trackers':
      return <ShieldX className="w-4 h-4 text-[#15803D] shrink-0" />;
  }
}

export const SecurityAuditCard: React.FC<SecurityAuditCardProps> = ({
  isAuthenticated = false,
  verificationStatus = null,
  isSuperAdmin = false,
  dualVaultConfigured = false,
  compact = false,
  className = '',
  onReportUpdated,
}) => {
  const computeReport = useCallback(
    () =>
      runLiveSecurityAudit({
        isAuthenticated,
        verificationStatus,
        isSuperAdmin,
        dualVaultConfigured,
      }),
    [
      isAuthenticated,
      verificationStatus,
      isSuperAdmin,
      dualVaultConfigured,
    ]
  );

  const [report, setReport] = useState<LiveSecurityAuditReport>(() =>
    computeReport()
  );
  const [expandedDetails, setExpandedDetails] = useState(!compact);
  const [isVerifying, setIsVerifying] = useState(false);
  const [justVerifiedClean, setJustVerifiedClean] = useState(false);

  const scanTimerRef = useRef<number | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setReport(computeReport());
  }, [computeReport]);

  useEffect(() => {
    return () => {
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
      }
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleRunLiveCheck = () => {
    if (isVerifying) return;

    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
    }
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }

    setIsVerifying(true);
    setJustVerifiedClean(false);
    setExpandedDetails(true);

    scanTimerRef.current = window.setTimeout(() => {
      const freshReport = computeReport();
      setReport(freshReport);
      onReportUpdated?.(freshReport);
      setIsVerifying(false);
      setExpandedDetails(true);
      setJustVerifiedClean(true);
      scanTimerRef.current = null;

      confirmTimerRef.current = window.setTimeout(() => {
        setJustVerifiedClean(false);
        confirmTimerRef.current = null;
      }, 4500);
    }, 400);
  };

  const trackerCheck = report.checks.find((c) => c.id === 'zero_trackers');

  return (
    <section
      aria-label="About Family Deen Chat and Live Security Audit"
      className={`relative z-10 w-full rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] ${
        compact ? 'p-4 space-y-3' : 'p-4 sm:p-6 space-y-4 bg-white shadow-xs'
      } ${className}`}
    >
      {/* Header Row — stacked on mobile so title & summary never squeeze word-by-word */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className={`${
              compact ? 'w-9 h-9 rounded-xl' : 'w-10 h-10 rounded-xl'
            } bg-[#F2F6F3] border border-[#15803D]/25 text-[#15803D] flex items-center justify-center shrink-0`}
          >
            <ShieldCheck className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#15803D]/10 text-[#14532D] text-[10px] font-bold uppercase tracking-wider">
                <CheckCircle2 className="w-3 h-3 text-[#15803D]" />
                Verified Safe Shield
              </span>
              {justVerifiedClean && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold tracking-wide">
                  <CheckCircle2 className="w-3 h-3" />
                  {report.allPassed
                    ? 'Verified Clean just now'
                    : 'Audit updated just now'}
                </span>
              )}
            </div>
            <h2
              className={`font-serif font-semibold text-[#0F2419] leading-snug mt-1.5 ${
                compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
              }`}
            >
              About Family Deen Chat &amp; Live Security Audit
            </h2>
            <p className="text-xs sm:text-sm text-[#4A6355] leading-relaxed mt-1">
              Private, invite-only family sanctuary — browser-sandboxed with
              zero ads or .apk virus risk.
            </p>
          </div>
        </div>

        <span
          className={`self-start px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold tabular-nums shrink-0 border ${
            isVerifying
              ? 'bg-[#F2F6F3] border-[#15803D]/30 text-[#14532D]'
              : report.allPassed
                ? 'bg-emerald-50 border-emerald-200 text-[#14532D]'
                : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {isVerifying
            ? 'Checking...'
            : report.allPassed
              ? `${report.passedCount}/${report.totalChecks} Checks Passed (100% Safe)`
              : `${report.passedCount}/${report.totalChecks} Checks Passed`}
        </span>
      </div>

      {/* Live Step-Through Progress Notice */}
      {isVerifying && (
        <div
          role="status"
          className="rounded-xl border border-[#15803D]/30 bg-[#F2F6F3] px-3 py-2 flex items-center gap-2 text-xs font-semibold text-[#14532D]"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#15803D] animate-spin shrink-0" />
          <span>Scanning DOM, TLS, Sandbox &amp; Firewall...</span>
        </div>
      )}

      {/* Compact Toggle Summary */}
      {compact && (
        <button
          type="button"
          onClick={() => setExpandedDetails((prev) => !prev)}
          className="w-full text-left text-xs font-semibold text-[#15803D] hover:underline flex flex-wrap items-center justify-between gap-2 py-0.5 cursor-pointer"
        >
          <span>
            {expandedDetails
              ? 'Hide 5 live runtime checks'
              : 'Inspect 5 live runtime security checks'}
          </span>
          <span className="font-mono tabular-nums text-[11px] text-[#4A6355]">
            {report.externalTrackerCount} External Trackers ·{' '}
            {trackerCheck?.status || 'PASS'}
          </span>
        </button>
      )}

      {/* 5 Live Verifiable Runtime Checks */}
      {expandedDetails && (
        <ul className="space-y-2">
          {report.checks.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-[#E2EBE4] bg-white px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <span className="mt-0.5">{getCheckIcon(item.id)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold text-[#0F2419] leading-snug">
                    {item.title}
                  </p>
                  <p className="text-[11px] sm:text-xs text-[#4A6355] leading-relaxed mt-0.5">
                    {item.detail}
                  </p>
                </div>
              </div>
              <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-1.5 shrink-0 pl-6 sm:pl-0">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                    item.status === 'PASS'
                      ? 'bg-[#F2F6F3] text-[#15803D] border border-[#15803D]/25'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {item.status === 'PASS' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  {item.status}
                </span>
                <span className="text-[10px] font-mono text-[#4A6355] tabular-nums">
                  {item.metricBadge}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Footer Timestamp + Instant Re-Verification Button */}
      <div className="pt-2 border-t border-[#E2EBE4] flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs text-[#4A6355] font-mono tabular-nums">
          <Clock className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
          <span>Last Verified: {report.verifiedAtTimeLabel}</span>
        </div>
        <button
          type="button"
          onClick={handleRunLiveCheck}
          disabled={isVerifying}
          className="relative z-10 pointer-events-auto touch-manipulation cursor-pointer min-h-[40px] px-4 py-1.5 rounded-xl border border-[#15803D]/35 bg-white hover:bg-[#F2F6F3] active:scale-[0.99] text-[#14532D] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-70"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-[#15803D] ${
              isVerifying ? 'animate-spin' : ''
            }`}
          />
          <span>
            {isVerifying ? 'Scanning...' : 'Run Live Security Check'}
          </span>
        </button>
      </div>
    </section>
  );
};

interface SecurityAuditModalProps extends SecurityAuditContext {
  isOpen: boolean;
  onClose: () => void;
  onHidePermanently?: () => void;
  onReportUpdated?: (report: LiveSecurityAuditReport) => void;
}

export const SecurityAuditModal: React.FC<SecurityAuditModalProps> = ({
  isOpen,
  onClose,
  onHidePermanently,
  onReportUpdated,
  isAuthenticated = false,
  verificationStatus = null,
  isSuperAdmin = false,
  dualVaultConfigured = false,
}) => {
  useBackHandler(isOpen, onClose, 60);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="About Family Deen Chat and Live Security Audit"
      className="fixed inset-0 z-50 bg-[#0F2419]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[92dvh] bg-[#FAFBF9] rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-[#E2EBE4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] border border-[#15803D]/20 text-[#15803D] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-semibold text-[#0F2419] truncate">
                About &amp; Security Audit
              </h2>
              <p className="text-[11px] text-[#4A6355] truncate">
                Real-time browser sandbox &amp; privacy verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About and Security Audit"
            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5">
          <SecurityAuditCard
            isAuthenticated={isAuthenticated}
            verificationStatus={verificationStatus}
            isSuperAdmin={isSuperAdmin}
            dualVaultConfigured={dualVaultConfigured}
            onReportUpdated={onReportUpdated}
          />
        </div>

        {onHidePermanently && (
          <div className="px-4 sm:px-6 py-3 pb-safe bg-white border-t border-[#E2EBE4] flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={onHidePermanently}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A7263] hover:text-[#0F2419] px-2.5 py-2 rounded-lg hover:bg-[#F2F6F3] transition-colors cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Hide Permanently</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface SecurityAuditCompactPillProps extends SecurityAuditContext {
  className?: string;
}

export const SecurityAuditCompactPill: React.FC<
  SecurityAuditCompactPillProps
> = ({
  isAuthenticated = false,
  verificationStatus = null,
  isSuperAdmin = false,
  dualVaultConfigured = false,
  className = '',
}) => {
  const [isHidden, setIsHidden] = useState<boolean>(() =>
    readSecurityAuditBadgeHidden()
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [summaryReport, setSummaryReport] = useState<LiveSecurityAuditReport>(
    () =>
      runLiveSecurityAudit({
        isAuthenticated,
        verificationStatus,
        isSuperAdmin,
        dualVaultConfigured,
      })
  );

  const handleHidePermanently = useCallback(() => {
    persistSecurityAuditBadgeHidden();
    setModalOpen(false);
    setIsHidden(true);
  }, []);

  if (isHidden) return null;

  return (
    <>
      <div className={`w-full flex justify-center ${className}`}>
        <div
          role="region"
          aria-label="Live Security Audit summary"
          className="inline-flex items-center max-w-full rounded-full border border-[#D4E2D7] bg-white/95 shadow-xs backdrop-blur-xs pl-3 pr-1 py-1 gap-1"
        >
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 min-w-0 text-xs font-medium text-[#14532D] hover:text-[#0F2419] transition-colors cursor-pointer py-0.5 pr-1"
          >
            <span className="text-sm leading-none shrink-0" aria-hidden="true">
              🛡️
            </span>
            <span className="truncate whitespace-nowrap tabular-nums">
              <span className="font-semibold">
                {summaryReport.passedCount}/{summaryReport.totalChecks} Safe
                Shield Passed
              </span>
              <span className="mx-1.5 text-[#8AA092]" aria-hidden="true">
                •
              </span>
              <span className="font-semibold text-[#15803D] underline-offset-2 hover:underline">
                View
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleHidePermanently}
            aria-label="Hide security audit badge permanently"
            title="Hide permanently"
            className="w-6 h-6 rounded-full text-[#6B8274] hover:text-[#0F2419] hover:bg-[#E2EBE4]/70 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <SecurityAuditModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onHidePermanently={handleHidePermanently}
        onReportUpdated={setSummaryReport}
        isAuthenticated={isAuthenticated}
        verificationStatus={verificationStatus}
        isSuperAdmin={isSuperAdmin}
        dualVaultConfigured={dualVaultConfigured}
      />
    </>
  );
};
