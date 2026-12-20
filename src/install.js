import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const ua = navigator.userAgent;
const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Links opened from Messenger, Instagram etc. load in that app's own browser, which can't add to the Home Screen.
const inAppBrowser = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Bytedance|GSA\//i.test(ua);
const iosChrome = /CriOS/.test(ua);
// iOS 26+ Safari keeps Share behind the ••• button. (iOS froze its own version in the user agent; Safari's isn't.)
const safariVersion = Number(ua.match(/Version\/(\d+)/)?.[1] ?? 0);
const ShareIcon = () => (_jsx("svg", { className: "share-icon", viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { d: "M12 3v12M8 7l4-4 4 4M7 11H5v10h14V11h-2", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }) }));
let deferred = null;
const waiting = new Set();
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    waiting.forEach((f) => f());
});
export function InstallHint() {
    const [, rerender] = useState(0);
    const [dismissed, setDismissed] = useState(() => {
        try {
            return localStorage.getItem('sq:install-dismissed') === '1';
        }
        catch {
            return false;
        }
    });
    useEffect(() => {
        const f = () => rerender((n) => n + 1);
        waiting.add(f);
        return () => void waiting.delete(f);
    }, []);
    if (isStandalone() || dismissed)
        return null;
    const dismiss = () => {
        setDismissed(true);
        try {
            localStorage.setItem('sq:install-dismissed', '1');
        }
        catch { /* ignore */ }
    };
    if (deferred) {
        return (_jsxs("div", { className: "install card", children: [_jsx("b", { children: "\uD83D\uDCF2 Install the app" }), _jsx("p", { className: "muted small", children: "It opens full screen, like an app, and works with weak signal." }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "primary", onClick: () => deferred?.prompt().finally(() => { deferred = null; dismiss(); }), children: "Install" }), _jsx("button", { onClick: dismiss, children: "Not now" })] })] }));
    }
    if (inAppBrowser) {
        return (_jsxs("div", { className: "install card", children: [_jsxs("b", { children: ["\uD83D\uDCF2 Open this in ", isIos ? 'Safari' : 'your browser', " first"] }), _jsxs("p", { className: "muted small", children: ["You're in another app's browser (like Messenger), which can't add this to your Home Screen. Tap ", _jsx("b", { children: "\u2022\u2022\u2022" }), " at the top and choose ", _jsxs("b", { children: ["Open in ", isIos ? 'Safari' : 'browser'] }), "."] })] }));
    }
    if (!isIos)
        return null;
    return (_jsxs("div", { className: "install card", children: [_jsx("b", { children: "\uD83D\uDCF2 Add this to your Home Screen" }), _jsxs("p", { className: "muted small", children: [iosChrome ? (_jsxs(_Fragment, { children: ["Tap ", _jsx(ShareIcon, {}), " ", _jsx("b", { children: "Share" }), " in the address bar, then ", _jsx("b", { children: "Add to Home Screen" }), "."] })) : safariVersion >= 26 ? (_jsxs(_Fragment, { children: ["Tap ", _jsx("b", { children: "\u2022\u2022\u2022" }), " next to the address bar, then ", _jsx(ShareIcon, {}), " ", _jsx("b", { children: "Share" }), ", scroll down, and tap ", _jsx("b", { children: "Add to Home Screen" }), "."] })) : (_jsxs(_Fragment, { children: ["Tap ", _jsx(ShareIcon, {}), " ", _jsx("b", { children: "Share" }), " at the bottom of Safari, scroll down, and tap ", _jsx("b", { children: "Add to Home Screen" }), "."] })), ' ', "Then play from the icon. If you already signed up here, log in there with your name and PIN."] }), _jsx("button", { className: "link", onClick: dismiss, children: "Got it" })] }));
}
