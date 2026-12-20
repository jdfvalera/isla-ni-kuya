import { useEffect, useState } from 'react';

// "Install the app" help. iPhone has no install prompt, so we explain Share → Add to Home Screen.
// Android/desktop Chrome fires beforeinstallprompt, which we turn into a button.

interface InstallPromptEvent extends Event { prompt(): Promise<void> }

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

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
  if (!isIos()) return null;
  return (
    <div className="install card">
      <b>📲 Add this to your Home Screen</b>
      <p className="muted small">
        In Safari, tap <b>Share</b> <span aria-hidden>⎋</span> then <b>Add to Home Screen</b>, and play from the icon.
        If you already signed up here, log in again there with your name and PIN.
      </p>
      <button className="link" onClick={dismiss}>Got it</button>
    </div>
  );
}
