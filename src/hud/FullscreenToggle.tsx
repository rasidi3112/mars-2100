import { useEffect, useState } from 'react';
import { useT } from '../i18n';

// Full screen on every kind of device.
// - Desktop browsers, Android and iPad: the Fullscreen API (with the older webkit names for Safari).
// - iPhone: Safari does not let a page go full screen, so the button explains how to add the game
//   to the home screen, where it opens full screen from the web app manifest.
// - Already opened from the home screen: the button is not needed and is hidden.

type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => Promise<void> | void };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void };

const doc = () => document as WebkitDocument;

export function fullscreenSupported() {
  return typeof document !== 'undefined' && Boolean(document.fullscreenEnabled || doc().webkitFullscreenEnabled);
}

function isFullscreen() {
  return Boolean(document.fullscreenElement || doc().webkitFullscreenElement);
}

function isInstalledApp() {
  if (typeof window === 'undefined') return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  // A page put into full screen by this button also matches display-mode: fullscreen; that is
  // not an installed app, and the button must stay to let the player leave full screen.
  if (standalone || window.matchMedia('(display-mode: standalone)').matches) return true;
  return window.matchMedia('(display-mode: fullscreen)').matches && !isFullscreen();
}

export async function toggleFullscreen() {
  try {
    if (isFullscreen()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else await doc().webkitExitFullscreen?.();
      return;
    }
    const root = document.documentElement as WebkitElement;
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else await root.webkitRequestFullscreen?.();
  } catch {
    // The browser refused (for example, no user gesture). Nothing else to do.
  }
}

function useFullscreen() {
  const [active, setActive] = useState(() => typeof document !== 'undefined' && isFullscreen());
  useEffect(() => {
    const update = () => setActive(isFullscreen());
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);
  return active;
}

const EnterIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square">
    <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
  </svg>
);
const ExitIcon = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square">
    <path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" />
  </svg>
);

export function FullscreenToggle() {
  const tr = useT();
  const active = useFullscreen();
  const [tip, setTip] = useState(false);
  const [installed] = useState(isInstalledApp);
  useEffect(() => {
    if (!tip) return;
    const timer = window.setTimeout(() => setTip(false), 7000);
    return () => window.clearTimeout(timer);
  }, [tip]);
  if (installed) return null;
  const label = active ? tr.t('screen.exit') : tr.t('screen.enter');
  return (
    <span className="fullscreen-wrap">
      <button
        className="icon-button fullscreen-toggle"
        type="button"
        aria-pressed={active}
        aria-label={label}
        title={label + ' (F)'}
        onClick={() => { if (fullscreenSupported()) void toggleFullscreen(); else setTip((open) => !open); }}
      >
        {active ? <ExitIcon /> : <EnterIcon />}
      </button>
      {tip && <span className="fullscreen-tip" role="status" onClick={() => setTip(false)}>{tr.t('screen.iosTip')}</span>}
    </span>
  );
}
