import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Database,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  Smartphone,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import {
  formatPushDiagnosticsText,
  getSendPushEdgeFunctionUrl,
  PushDiagnosticsReport,
  runPushDiagnostics,
  testTokenAndSendSamplePush,
  TestPushResult,
} from '../lib/pushNotifications';

interface PushDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string | null;
  senderName?: string;
  canAccess?: boolean;
  onEnablePushNotifications?: () => Promise<void> | void;
}

const StatusBadge: React.FC<{
  ok: boolean;
  label: string;
  warn?: boolean;
}> = ({ ok, label, warn = false }) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
      ok
        ? 'bg-[#F2F6F3] text-[#15803D] border border-[#15803D]/25'
        : warn
          ? 'bg-amber-50 text-amber-800 border border-amber-200'
          : 'bg-red-50 text-red-700 border border-red-200'
    }`}
  >
    {ok ? (
      <CheckCircle2 className="w-3 h-3 shrink-0" />
    ) : warn ? (
      <AlertCircle className="w-3 h-3 shrink-0" />
    ) : (
      <XCircle className="w-3 h-3 shrink-0" />
    )}
    <span>{label}</span>
  </span>
);

export const PushDiagnosticsModal: React.FC<PushDiagnosticsModalProps> = ({
  isOpen,
  onClose,
  userId = null,
  senderName = 'Family Member',
  canAccess = false,
  onEnablePushNotifications,
}) => {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<PushDiagnosticsReport | null>(null);
  const [testingPush, setTestingPush] = useState(false);
  const [testResult, setTestResult] = useState<TestPushResult | null>(null);
  const [enablingPerm, setEnablingPerm] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const next = await runPushDiagnostics(userId);
      setReport(next);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useBackHandler(isOpen && canAccess, onClose, 38);

  useEffect(() => {
    if (!isOpen || !canAccess) return;
    void loadDiagnostics();
  }, [isOpen, canAccess, loadDiagnostics]);

  if (!isOpen || !canAccess) return null;

  const handleRequestPermission = async () => {
    if (!onEnablePushNotifications) return;
    setEnablingPerm(true);
    try {
      await onEnablePushNotifications();
      await loadDiagnostics();
    } finally {
      setEnablingPerm(false);
    }
  };

  const handleTestPushNow = async () => {
    if (!userId) return;
    setTestingPush(true);
    try {
      const res = await testTokenAndSendSamplePush({
        userId,
        senderName,
      });
      setTestResult(res);
      await loadDiagnostics();
    } finally {
      setTestingPush(false);
    }
  };

  const handleCopyFullReport = async () => {
    if (!report) return;
    const text = formatPushDiagnosticsText(report, testResult);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        // Ignore clipboard failure
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Push Notifications and Service Worker Diagnostics"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2EBE4] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Mobile bottom-sheet handle */}
        <div className="sm:hidden w-10 h-1.5 bg-[#D4E2D7] rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EBE4] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F2F6F3] border border-[#15803D]/25 text-[#15803D] flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-base sm:text-lg font-semibold text-[#0F2419] truncate">
                Push &amp; SW Diagnostics
              </h2>
              <p className="text-[11px] sm:text-xs text-[#4A6355] truncate">
                {report?.isNativeApp
                  ? 'Live Native Android FCM, permissions & Supabase token sync'
                  : 'Live Android/iOS FCM, Service Worker & server check'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDiagnostics()}
              aria-label="Refresh diagnostics"
              title="Refresh diagnostics"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#15803D] hover:bg-[#F2F6F3] disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Push Diagnostics"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4A6355] hover:bg-[#F2F6F3]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Diagnostics Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading && !report ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 text-[#15803D] animate-spin" />
              <p className="text-xs sm:text-sm text-[#4A6355]">
                Inspecting Service Worker, Firebase config, and FCM token...
              </p>
            </div>
          ) : (
            report && (
              <>
                {/* 1. Notification Permission & Mode */}
                <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bell className="w-4 h-4 text-[#15803D] shrink-0" />
                      <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                        {report.isNativeApp
                          ? '1. Native Android Push & Permission'
                          : '1. Permission & PWA Mode'}
                      </h3>
                    </div>
                    <StatusBadge
                      ok={
                        report.isNativeApp
                          ? report.notificationPermission === 'granted' &&
                            report.nativeFirebaseConfigured
                          : report.notificationPermission === 'granted'
                      }
                      warn={report.notificationPermission === 'default'}
                      label={
                        report.isNativeApp &&
                        report.notificationPermission === 'granted' &&
                        report.nativeFirebaseConfigured
                          ? 'Native FCM Active'
                          : report.notificationPermission
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-white border border-[#E2EBE4] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#4A6355]">
                        {report.isNativeApp
                          ? 'Native Push Permission'
                          : 'Notification API'}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          report.notificationPermission === 'granted'
                            ? 'text-[#15803D]'
                            : 'text-[#0F2419]'
                        }`}
                      >
                        {report.notificationPermission}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white border border-[#E2EBE4] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#4A6355] flex items-center gap-1">
                        <Smartphone className="w-3.5 h-3.5 text-[#15803D]" />
                        {report.isNativeApp ? 'App Runtime' : 'PWA Standalone'}
                      </span>
                      <span
                        className={`font-semibold ${
                          report.isStandalone
                            ? 'text-[#15803D]'
                            : 'text-amber-700'
                        }`}
                      >
                        {report.isNativeApp
                          ? 'Native Android APK'
                          : report.isStandalone
                            ? 'Yes (App Mode)'
                            : 'No (Browser Tab)'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white border border-[#E2EBE4] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#4A6355]">
                        {report.isNativeApp
                          ? 'Native FCM Engine'
                          : 'FCM Browser Support'}
                      </span>
                      <span
                        className={`font-semibold ${
                          report.fcmSupported ? 'text-[#15803D]' : 'text-red-700'
                        }`}
                      >
                        {report.isNativeApp
                          ? report.fcmSupported
                            ? 'Native FCM Active'
                            : 'Unavailable'
                          : report.fcmSupported
                            ? 'Supported'
                            : 'Unsupported'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white border border-[#E2EBE4] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#4A6355]">Device Platform</span>
                      <span className="font-mono text-[#0F2419]">
                        {report.platform}
                      </span>
                    </div>
                  </div>

                  {report.notificationPermission !== 'granted' &&
                    onEnablePushNotifications && (
                      <button
                        type="button"
                        disabled={enablingPerm}
                        onClick={() => void handleRequestPermission()}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {enablingPerm ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Bell className="w-4 h-4" />
                        )}
                        {enablingPerm
                          ? 'Requesting Permission...'
                          : 'Enable Lock-Screen Alerts'}
                      </button>
                    )}
                </section>

                {/* 2. Background Transport (Native FCM on APK vs Service Worker on Web/PWA) */}
                {report.isNativeApp ? (
                  <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Activity className="w-4 h-4 text-[#15803D] shrink-0" />
                        <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          2. Native Background Delivery (Android FCM)
                        </h3>
                      </div>
                      <StatusBadge
                        ok={report.nativeFirebaseConfigured}
                        label={
                          report.nativeFirebaseConfigured
                            ? 'Native FCM Active'
                            : 'google-services.json Missing'
                        }
                      />
                    </div>

                    <div className="rounded-xl bg-white border border-[#E2EBE4] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#4A6355]">Transport</span>
                        <span className="font-semibold text-[#15803D] text-right">
                          @capacitor/push-notifications (FCM)
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#4A6355]">Service Worker</span>
                        <span className="text-[#4A6355] text-right">
                          Not required in Android APK
                        </span>
                      </div>
                      <div className="pt-1 border-t border-[#E2EBE4]/70 text-[11px] text-[#4A6355]">
                        Background &amp; lock-screen push messages are handled directly by Android FirebaseMessagingService.
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Activity className="w-4 h-4 text-[#15803D] shrink-0" />
                        <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          2. Service Worker (/firebase-messaging-sw.js)
                        </h3>
                      </div>
                      <StatusBadge
                        ok={report.swRegistered && report.swActiveState === 'activated'}
                        warn={report.swRegistered && report.swActiveState !== 'activated'}
                        label={
                          report.swRegistered
                            ? report.swActiveState || 'registered'
                            : 'not registered'
                        }
                      />
                    </div>

                    <div className="rounded-xl bg-white border border-[#E2EBE4] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#4A6355]">Registered</span>
                        <span className="font-semibold text-[#0F2419]">
                          {report.swRegistered ? 'Yes' : 'No'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#4A6355]">Active / Installing / Waiting</span>
                        <span className="font-mono text-[11px] text-[#0F2419] text-right">
                          {report.swActiveState || 'none'} /{' '}
                          {report.swInstallingState || 'none'} /{' '}
                          {report.swWaitingState || 'none'}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-[#E2EBE4]/70">
                        <span className="text-[#4A6355] block mb-0.5">Scope</span>
                        <code className="block font-mono text-[11px] text-[#0F2419] break-all">
                          {report.swScope || 'Not registered yet'}
                        </code>
                      </div>
                      {report.swScriptUrl && (
                        <div>
                          <span className="text-[#4A6355] block mb-0.5">
                            Script URL
                          </span>
                          <code className="block font-mono text-[11px] text-[#0F2419] break-all">
                            {report.swScriptUrl}
                          </code>
                        </div>
                      )}
                      {report.swError && (
                        <div className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-2 text-[11px] text-red-800 break-words">
                          <strong>SW Error:</strong> {report.swError}
                        </div>
                      )}
                      {report.allSwRegistrations.length > 0 && (
                        <div className="pt-1 border-t border-[#E2EBE4]/70">
                          <span className="text-[#4A6355] block mb-1">
                            All Registered SW Scopes ({report.allSwRegistrations.length})
                          </span>
                          <div className="space-y-1">
                            {report.allSwRegistrations.map((reg, idx) => (
                              <div
                                key={`${reg.scope}-${idx}`}
                                className="font-mono text-[10px] text-[#4A6355] bg-[#FAFBF9] px-2 py-1 rounded-lg break-all"
                              >
                                {reg.scope} · active={reg.activeState || 'none'}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {/* 3. Firebase Config & Supabase Edge Function Push Relay */}
                {report.isNativeApp ? (
                  <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <KeyRound className="w-4 h-4 text-[#15803D] shrink-0" />
                        <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          3. Native Firebase &amp; Edge Push Relay
                        </h3>
                      </div>
                      <StatusBadge
                        ok={
                          report.nativeFirebaseConfigured &&
                          report.runtimeFetchOk &&
                          report.serverAdminConfigured === true
                        }
                        warn={
                          report.nativeFirebaseConfigured &&
                          (!report.runtimeFetchOk ||
                            report.serverAdminConfigured !== true)
                        }
                        label={
                          !report.nativeFirebaseConfigured
                            ? 'Missing google-services.json'
                            : report.runtimeFetchOk &&
                                report.serverAdminConfigured === true
                              ? 'Edge Relay Ready'
                              : report.runtimeFetchOk
                                ? 'Secret Needed'
                                : 'Relay Offline'
                        }
                      />
                    </div>

                    <div className="rounded-xl bg-white border border-[#E2EBE4] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E2EBE4]/70">
                        <span className="text-[#4A6355]">google-services.json</span>
                        <span
                          className={`font-semibold ${
                            report.nativeFirebaseConfigured
                              ? 'text-[#15803D]'
                              : 'text-red-700'
                          }`}
                        >
                          {report.nativeFirebaseConfigured
                            ? 'Initialized (FirebaseApp Active)'
                            : 'Not Configured'}
                        </span>
                      </div>
                      <div className="pb-1 border-b border-[#E2EBE4]/70 space-y-0.5">
                        <span className="text-[#4A6355] block">
                          Push Relay (Supabase Edge Function)
                        </span>
                        <code className="block font-mono text-[11px] text-[#0F2419] break-all">
                          {report.backendBaseUrl || getSendPushEdgeFunctionUrl()}
                        </code>
                      </div>
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E2EBE4]/70">
                        <span className="text-[#4A6355]">Edge Function Status</span>
                        <span
                          className={`font-semibold ${
                            report.runtimeFetchOk
                              ? 'text-[#15803D]'
                              : 'text-red-700'
                          }`}
                        >
                          {report.runtimeFetchOk
                            ? 'Reachable (Permanent URL)'
                            : 'Unreachable'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#4A6355]">
                          FIREBASE_SERVICE_ACCOUNT_JSON
                        </span>
                        <span
                          className={`font-semibold ${
                            report.serverAdminConfigured === true
                              ? 'text-[#15803D]'
                              : report.serverAdminConfigured === false
                                ? 'text-red-700'
                                : 'text-[#4A6355]'
                          }`}
                        >
                          {report.serverAdminConfigured === true
                            ? 'Configured & Ready'
                            : report.serverAdminConfigured === false
                              ? 'Missing in Secrets'
                              : 'Unknown'}
                        </span>
                      </div>
                      {report.runtimeFetchError && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900 break-words">
                          {report.runtimeFetchError}
                        </div>
                      )}
                    </div>
                  </section>
                ) : (
                  <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <KeyRound className="w-4 h-4 text-[#15803D] shrink-0" />
                        <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                          3. Runtime Firebase &amp; Edge Push Relay
                        </h3>
                      </div>
                      <StatusBadge
                        ok={
                          report.windowFirebaseConfigPresent &&
                          report.missingConfigKeys.length === 0
                        }
                        label={
                          report.missingConfigKeys.length === 0
                            ? '5/5 Loaded'
                            : `${report.missingConfigKeys.length} Missing`
                        }
                      />
                    </div>

                    <div className="rounded-xl bg-white border border-[#E2EBE4] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E2EBE4]/70">
                        <span className="text-[#4A6355]">window.__FIREBASE_CONFIG__</span>
                        <span className="font-semibold text-[#0F2419]">
                          {report.windowFirebaseConfigPresent ? 'Present' : 'Missing'} ·{' '}
                          {report.runtimeFetchOk ? 'Relay OK' : 'Relay Err'}
                        </span>
                      </div>
                      <div className="pb-1 border-b border-[#E2EBE4]/70 space-y-0.5">
                        <span className="text-[#4A6355] block">
                          Push Relay (Supabase Edge Function)
                        </span>
                        <code className="block font-mono text-[11px] text-[#0F2419] break-all">
                          {report.backendBaseUrl || getSendPushEdgeFunctionUrl()}
                        </code>
                      </div>
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E2EBE4]/70">
                        <span className="text-[#4A6355]">
                          FIREBASE_SERVICE_ACCOUNT_JSON
                        </span>
                        <span
                          className={`font-semibold ${
                            report.serverAdminConfigured
                              ? 'text-[#15803D]'
                              : report.serverAdminConfigured === false
                                ? 'text-red-700'
                                : 'text-[#4A6355]'
                          }`}
                        >
                          {report.serverAdminConfigured === null
                            ? 'Unknown'
                            : report.serverAdminConfigured
                              ? 'Parsed & Ready'
                              : 'Missing or Invalid JSON'}
                        </span>
                      </div>
                      {report.runtimeFetchError && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900 break-words">
                          {report.runtimeFetchError}
                        </div>
                      )}
                      {report.configFields.map((field) => (
                        <div
                          key={field.key}
                          className="flex items-center justify-between gap-2 py-0.5"
                        >
                          <code className="font-mono text-[11px] text-[#4A6355]">
                            {field.key}
                          </code>
                          <span
                            className={`font-mono text-[11px] truncate max-w-[60%] ${
                              field.present
                                ? 'text-[#15803D] font-medium'
                                : 'text-red-700 font-semibold'
                            }`}
                          >
                            {field.present ? field.preview : 'MISSING'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 4. Live FCM Token Status & Test Token / Sample Push */}
                <section className="rounded-2xl border border-[#E2EBE4] bg-[#FAFBF9] p-3.5 sm:p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Database className="w-4 h-4 text-[#15803D] shrink-0" />
                      <h3 className="text-xs sm:text-sm font-semibold text-[#0F2419]">
                        {report.isNativeApp
                          ? '4. Native FCM Token & Supabase Sync'
                          : '4. Live FCM Token & Supabase Sync'}
                      </h3>
                    </div>
                    <StatusBadge
                      ok={
                        Boolean(report.fcmTokenMasked) &&
                        report.dbCurrentTokenMatch === true
                      }
                      warn={Boolean(report.fcmTokenMasked) && !report.dbCurrentTokenMatch}
                      label={
                        report.fcmTokenMasked
                          ? report.dbCurrentTokenMatch
                            ? report.isNativeApp
                              ? 'Native FCM Active'
                              : 'Synced'
                            : 'Token Ready'
                          : 'No Token'
                      }
                    />
                  </div>

                  <div className="rounded-xl bg-white border border-[#E2EBE4] p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#4A6355]">
                        {report.isNativeApp ? 'Live Native FCM Token' : 'Live FCM Token'}
                      </span>
                      <code className="font-mono text-[11px] text-[#0F2419]">
                        {report.fcmTokenMasked || 'Unavailable'}
                      </code>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#4A6355]">
                        Saved in user_push_tokens
                      </span>
                      <span
                        className={`font-semibold ${
                          report.dbCurrentTokenMatch
                            ? 'text-[#15803D]'
                            : report.dbTokenSaved
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {report.dbCurrentTokenMatch
                          ? `Yes (Match · ${report.dbTokenCountForUser ?? 1} device)`
                          : report.dbTokenSaved
                            ? `Saved (${report.dbTokenCountForUser ?? 0} total, mismatch)`
                            : 'No'}
                      </span>
                    </div>

                    {report.fcmTokenError && (
                      <div className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-2 text-[11px] text-red-800 break-words">
                        <strong>
                          {report.isNativeApp ? 'Native FCM Error:' : 'getToken() Error:'}
                        </strong>{' '}
                        {report.fcmTokenError}
                      </div>
                    )}

                    {report.dbError && (
                      <div className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-2 text-[11px] text-red-800 break-words">
                        <strong>Supabase DB Error:</strong> {report.dbError}
                      </div>
                    )}
                  </div>

                  {/* Test Token & Send Sample Push Button */}
                  <button
                    type="button"
                    disabled={testingPush || !userId}
                    onClick={() => void handleTestPushNow()}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#15803D] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-55 transition-colors"
                  >
                    {testingPush ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    {testingPush
                      ? 'Testing Token & Sending Sample Push...'
                      : 'Test Push Now (Token & Sample Alert)'}
                  </button>

                  {testResult && (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-2 ${
                        testResult.ok
                          ? 'bg-[#F2F6F3] border-[#15803D]/30 text-[#0F2419]'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>
                          {testResult.ok
                            ? testResult.localFallbackUsed
                              ? 'Native Test Alert Fired (Local Fallback)'
                              : 'Sample Push Dispatched by Server'
                            : 'Sample Push Failed / Not Delivered'}
                        </span>
                        {testResult.httpStatus !== null ? (
                          <span className="font-mono text-[11px]">
                            HTTP {testResult.httpStatus}
                          </span>
                        ) : testResult.localFallbackUsed && testResult.upsertOk ? (
                          <span className="font-mono text-[11px] text-[#15803D]">
                            DB Token Saved
                          </span>
                        ) : null}
                      </div>

                      {testResult.localFallbackUsed && testResult.ok && (
                        <p className="text-[11px] text-[#14532D] break-words">
                          {testResult.upsertOk
                            ? `Native FCM token (${testResult.fcmTokenMasked || 'active'}) is saved in Supabase user_push_tokens. Since send-push Edge Function was unreachable (${testResult.backendError || 'offline'}), a native Android lock-screen test notification was fired directly on this device.`
                            : `Local Android lock-screen test notification was fired (${testResult.backendError || 'relay unreachable'}).`}
                        </p>
                      )}

                      {testResult.getTokenError && (
                        <p className="text-[11px] break-words">
                          <strong>Token Error:</strong>{' '}
                          {testResult.getTokenError}
                        </p>
                      )}
                      {testResult.upsertError && (
                        <p className="text-[11px] break-words">
                          <strong>DB Upsert Error:</strong>{' '}
                          {testResult.upsertError}
                        </p>
                      )}
                      {testResult.error && (
                        <p className="text-[11px] break-words">
                          <strong>Server / Push Reason:</strong> {testResult.error}
                        </p>
                      )}

                      <div>
                        <p className="text-[11px] font-medium opacity-80 mb-1">
                          {testResult.localFallbackUsed
                            ? 'Diagnostics Details:'
                            : 'Exact send-push Edge Function Response:'}
                        </p>
                        <pre className="text-[11px] font-mono bg-[#0F2419] text-[#E2EBE4] p-2.5 rounded-lg overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
                          {typeof testResult.serverResponse === 'string'
                            ? testResult.serverResponse
                            : JSON.stringify(
                                testResult.serverResponse ?? {
                                  error: testResult.error,
                                },
                                null,
                                2
                              )}
                        </pre>
                      </div>
                    </div>
                  )}
                </section>
              </>
            )
          )}
        </div>

        {/* Footer with One-Tap Copy Full Report */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#E2EBE4] bg-[#FAFBF9] flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!report}
            onClick={() => void handleCopyFullReport()}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F2419] hover:bg-[#14532D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#A7F3D0]" />
                Copied Full Report!
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                Copy Full Report
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E2EBE4] bg-white hover:bg-[#F2F6F3] text-[#4A6355] text-xs sm:text-sm font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
