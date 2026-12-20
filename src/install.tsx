import { useEffect, useState } from 'react';

// "Install the app" help. iPhone has no install prompt, so we explain Share → Add to Home Screen.
// Android/desktop Chrome fires beforeinstallprompt, which we turn into a button.

interface InstallPromptEvent extends Event { prompt(): Promise<void> }

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const ua = navigator.userAgent;
const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Links opened from Messenger, Instagram etc. load in that app's own browser, which can't add to the Home Screen.
const inAppBrowser = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Bytedance|GSA\//i.test(ua);
const iosChrome = /CriOS/.test(ua);
// iOS 26+ Safari keeps Share behind the ••• button. (iOS froze its own version in the user agent; Safari's isn't.)
const safariVersion = Number(ua.match(/Version\/(\d+)/)?.[1] ?? 0);

const ShareIcon = () => (
  <svg className="share-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3v12M8 7l4-4 4 4M7 11H5v10h14V11h-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

let deferred: InstallPromptEvent | null = null;
const waiting = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallPromptEvent;
  waiting.forEach((f) => f());
});

export function InstallHint() {
  const [, rerender] = useState(0);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem('sq:install-dismissed') === '1'; } catch { return false; }
  });
  useEffect(() => {
    const f = () => rerender((n) => n + 1);
    waiting.add(f);
    return () => void waiting.delete(f);
  }, []);

  if (isStandalone() || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem('sq:install-dismissed', '1'); } catch { /* ignore */ }
  };

  if (deferred) {
    return (
      <div className="install card">
        <b>📲 Install the app</b>
        <p className="muted small">It opens full screen, like an app, and works with weak signal.</p>
        <div className="row">
          <button className="primary" onClick={() => deferred?.prompt().finally(() => { deferred = null; dismiss(); })}>Install</button>
          <button onClick={dismiss}>Not now</button>
        </div>
      </div>
    );
  }
  if (inAppBrowser) {
    return (
      <div className="install card">
        <b>📲 Open this in {isIos ? 'Safari' : 'your browser'} first</b>
        <p className="muted small">
          You're in another app's browser (like Messenger), which can't add this to your Home Screen. Tap <b>•••</b> at
          the top and choose <b>Open in {isIos ? 'Safari' : 'browser'}</b>.
        </p>
      </div>
    );
  }
  if (!isIos) return null;
  return (
    <div className="install card">
      <b>📲 Add this to your Home Screen</b>
      <p className="muted small">
        {iosChrome ? (
          <>Tap <ShareIcon /> <b>Share</b> in the address bar, then <b>Add to Home Screen</b>.</>
        ) : safariVersion >= 26 ? (
          <>Tap <b>•••</b> next to the address bar, then <ShareIcon /> <b>Share</b>, scroll down, and tap <b>Add to Home Screen</b>.</>
        ) : (
          <>Tap <ShareIcon /> <b>Share</b> at the bottom of Safari, scroll down, and tap <b>Add to Home Screen</b>.</>
        )}
        {' '}Then play from the icon. If you already signed up here, log in there with your name and PIN.
      </p>
      <button className="link" onClick={dismiss}>Got it</button>
    </div>
  );
}
