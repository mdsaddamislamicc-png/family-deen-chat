import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function setupSplashDismissal() {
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

  minTimer = window.setTimeout(() => {
    minDelayElapsed = true;
    maybeDismiss();
  }, 1350);

  // Safety ceiling so the splash never blocks the UI even on slow/offline networks
  maxTimer = window.setTimeout(() => {
    dismissSplash(false);
  }, 4500);
}

setupSplashDismissal();

createRoot(document.getElementById('root')!).render(<App />);
