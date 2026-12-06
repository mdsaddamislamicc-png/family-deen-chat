import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { UnifiedDownloadActionBar } from './components/UnifiedDownloadActionBar';
import {
  hideNativeSplashScreen,
  isNativeCapacitorPlatform,
  unregisterWebViewServiceWorkers,
} from './lib/capacitorBridge';
import './index.css';

declare global {
  interface Window {
    __FDC_SPLASH_HANDLED__?: boolean;
    __FDC_APP_MOUNTED__?: boolean;
    __FDC_UI_PAINTED__?: boolean;
    __FDC_SHOW_BOOT_ERROR__?: (
      title: string,
      message: string,
      stackText?: string,
      isTimeout?: boolean
    ) => void;
    __FDC_CLEAR_BOOT_ERROR__?: (timeoutOnly?: boolean) => void;
  }
}

interface RootErrorBoundaryState {
  hasError: boolean;
  errorName: string;
  errorMessage: string;
  errorStack: string;
  componentStack: string;
  copied: boolean;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  RootErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorName: 'Error',
      errorMessage: '',
      errorStack: '',
      componentStack: '',
      copied: false,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<RootErrorBoundaryState> {
    const errObj = error instanceof Error ? error : null;
    return {
      hasError: true,
      errorName: errObj?.name || 'RuntimeError',
      errorMessage:
        errObj?.message ||
        (typeof error === 'string' ? error : 'Unexpected runtime error.'),
      errorStack: errObj?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    try {
      this.setState({
        errorName: error?.name || 'RuntimeError',
        errorMessage: error?.message || 'Unexpected runtime error.',
        errorStack: error?.stack || '',
        componentStack: info?.componentStack || '',
      });
    } catch {
      // ignore
    }
    try {
      window.dispatchEvent(new Event('fdc:dismiss-splash'));
    } catch {
      // ignore
    }
    void hideNativeSplashScreen();
  }

  render() {
    if (this.state.hasError) {
      const fullTrace = [
        `${this.state.errorName}: ${this.state.errorMessage}`,
        this.state.errorStack ? `\nStack:\n${this.state.errorStack}` : '',
        this.state.componentStack
          ? `\nComponent Stack:${this.state.componentStack}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      return (
        <div
          role="alert"
          style={{
            minHeight: '100vh',
            backgroundColor: '#FEF2F2',
            color: '#7F1D1D',
            padding: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '580px',
              backgroundColor: '#FFFFFF',
              border: '2px solid #DC2626',
              borderRadius: '16px',
              overflow: 'hidden',
              boxShadow: '0 14px 36px rgba(185, 28, 28, 0.2)',
            }}
          >
            <div
              style={{
                backgroundColor: '#DC2626',
                color: '#FFFFFF',
                padding: '14px 18px',
                fontWeight: 700,
                fontSize: '15px',
              }}
            >
              Runtime Error — Family Deen Chat
            </div>

            <div style={{ padding: '16px 18px' }}>
              <div
                style={{
                  backgroundColor: '#FEE2E2',
                  border: '1px solid #FCA5A5',
                  borderRadius: '10px',
                  padding: '12px',
                  color: '#991B1B',
                  fontWeight: 600,
                  fontSize: '13px',
                  lineHeight: 1.5,
                  wordBreak: 'break-word',
                  marginBottom: '12px',
                }}
              >
                {this.state.errorName}: {this.state.errorMessage}
              </div>

              <pre
                style={{
                  backgroundColor: '#111827',
                  color: '#FCA5A5',
                  borderRadius: '10px',
                  padding: '12px',
                  fontSize: '11px',
                  lineHeight: 1.45,
                  maxHeight: '260px',
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  margin: '0 0 14px 0',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                }}
              >
                {fullTrace}
              </pre>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard
                          .writeText(fullTrace)
                          .then(() => this.setState({ copied: true }))
                          .catch(() => undefined);
                      }
                    } catch {
                      // ignore clipboard unavailability
                    }
                  }}
                  style={{
                    minHeight: '44px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    border: '1px solid #FCA5A5',
                    backgroundColor: '#FFFFFF',
                    color: '#991B1B',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {this.state.copied ? 'Copied!' : 'Copy Error'}
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  style={{
                    flex: 1,
                    minHeight: '44px',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Reload App
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function registerSafeWebPwaServiceWorker() {
  try {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !navigator.serviceWorker
    ) {
      return;
    }

    if (isNativeCapacitorPlatform()) {
      void unregisterWebViewServiceWorkers();
      return;
    }

    window.addEventListener('load', () => {
      try {
        navigator.serviceWorker
          ?.register('./sw.js', { scope: './' })
          .catch(() => undefined);
      } catch {
        // ignore SW registration failures on restricted webviews
      }
    });
  } catch {
    // ignore SW errors
  }
}

function setupSplashDismissal() {
  try {
    window.__FDC_SPLASH_HANDLED__ = true;
    void hideNativeSplashScreen();

    const splashEl = document.getElementById('app-loading');
    if (!splashEl) return;

    let dismissed = false;
    let minDelayElapsed = false;
    let appReady = false;
    let minTimer: number | null = null;
    let maxTimer: number | null = null;

    const cleanupTimers = () => {
      if (minTimer !== null) {
        window.clearTimeout(minTimer);
        minTimer = null;
      }
      if (maxTimer !== null) {
        window.clearTimeout(maxTimer);
        maxTimer = null;
      }
      window.removeEventListener('fdc:dismiss-splash', handleImmediateDismiss);
      window.removeEventListener('fdc:app-ready', handleAppReady);
    };

    const dismissSplash = (instant = false) => {
      if (dismissed) return;
      dismissed = true;
      cleanupTimers();
      void hideNativeSplashScreen();

      if (instant) {
        splashEl.classList.add('fdc-splash-hidden');
        splashEl.style.display = 'none';
        splashEl.remove();
        return;
      }

      const raf =
        typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame.bind(window)
          : (cb: FrameRequestCallback) => window.setTimeout(cb, 16);

      raf(() => {
        splashEl.classList.add('fdc-splash-hidden');
        window.setTimeout(() => {
          splashEl.remove();
        }, 480);
      });
    };

    const maybeDismiss = () => {
      if (minDelayElapsed && appReady) {
        dismissSplash(false);
      }
    };

    const handleImmediateDismiss = () => {
      dismissSplash(false);
    };

    const handleAppReady = () => {
      appReady = true;
      maybeDismiss();
    };

    const search = window.location.search || '';
    if (
      search.includes('callAction=') ||
      search.includes('incomingCallId=') ||
      search.includes('call=')
    ) {
      dismissSplash(true);
      return;
    }

    window.addEventListener('fdc:dismiss-splash', handleImmediateDismiss);
    window.addEventListener('fdc:app-ready', handleAppReady);

    const minDelayMs = isNativeCapacitorPlatform() ? 650 : 1350;
    minTimer = window.setTimeout(() => {
      minDelayElapsed = true;
      maybeDismiss();
    }, minDelayMs);

    // Safety ceiling so the splash never blocks the UI even on slow/offline networks
    maxTimer = window.setTimeout(() => {
      dismissSplash(false);
    }, 4000);
  } catch {
    // Fallback hide if anything failed during splash setup
    const el = document.getElementById('app-loading');
    if (el) el.remove();
    void hideNativeSplashScreen();
  }
}

registerSafeWebPwaServiceWorker();
setupSplashDismissal();

try {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Root mount element #root not found in document.');
  }
  window.__FDC_APP_MOUNTED__ = true;
  try {
    if (typeof window.__FDC_CLEAR_BOOT_ERROR__ === 'function') {
      window.__FDC_CLEAR_BOOT_ERROR__(true);
    } else {
      const staleTimeoutBox = document.getElementById('fdc-boot-error-box');
      if (staleTimeoutBox?.getAttribute('data-fdc-timeout') === '1') {
        staleTimeoutBox.remove();
      }
    }
  } catch {
    // ignore boot error banner cleanup errors
  }
  createRoot(rootEl).render(
    <RootErrorBoundary>
      <App />
      <UnifiedDownloadActionBar />
    </RootErrorBoundary>
  );
} catch (mountErr) {
  const err = mountErr instanceof Error ? mountErr : null;
  const message =
    err?.message ||
    (typeof mountErr === 'string' ? mountErr : 'Failed to mount React root.');
  const stack = err?.stack || '';
  if (typeof window.__FDC_SHOW_BOOT_ERROR__ === 'function') {
    window.__FDC_SHOW_BOOT_ERROR__('React Mount Error', message, stack);
  }
}
