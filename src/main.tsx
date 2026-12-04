import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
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
  }
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected startup error.',
    };
  }

  componentDidCatch() {
    window.dispatchEvent(new Event('fdc:dismiss-splash'));
    void hideNativeSplashScreen();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center bg-[#FAFBF9] p-6 text-center text-[#0F2419]">
          <div className="max-w-sm w-full rounded-2xl bg-white border border-[#E2EBE4] p-6 shadow-xs space-y-4">
            <h1 className="font-serif text-lg font-semibold">
              Family Deen Chat
            </h1>
            <p className="text-xs text-[#4A6355]">
              Startup hit an unexpected error ({this.state.errorMessage}). Tap
              below to reload cleanly.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-xl bg-[#15803D] text-white text-sm font-semibold"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function registerSafeWebPwaServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (isNativeCapacitorPlatform()) {
    void unregisterWebViewServiceWorkers();
    return;
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .catch(() => undefined);
  });
}

function setupSplashDismissal() {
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

    window.requestAnimationFrame(() => {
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
}

registerSafeWebPwaServiceWorker();
setupSplashDismissal();

window.__FDC_APP_MOUNTED__ = true;
createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
