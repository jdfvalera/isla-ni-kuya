import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { logIn, signUp } from '../game';
import { InstallHint } from '../install';
import { lastName, rememberName } from '../session';
export default function Home({ store, onEnter }) {
    const [mode, setMode] = useState('signup');
    const [name, setName] = useState(lastName());
    const [pin, setPin] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const cleanName = name.trim().replace(/\s+/g, ' ').slice(0, 20);
    async function submit(e) {
        e.preventDefault();
        if (!cleanName)
            return setError('Enter your name.');
        if (!/^\d{4}$/.test(pin))
            return setError('Your PIN is 4 digits.');
        setBusy(true);
        setError(null);
        try {
            rememberName(cleanName);
            onEnter(mode === 'signup' ? await signUp(store, cleanName, pin) : await logIn(store, cleanName, pin));
        }
        catch (err) {
            setError(err.message);
            setBusy(false);
        }
    }
    const switchTo = (m) => { setMode(m); setError(null); };
    return (_jsxs("main", { className: "page home", children: [_jsxs("header", { className: "hero", children: [_jsx("div", { className: "logo", children: "\uD83C\uDFDD\uFE0F" }), _jsx("h1", { children: "Isla ni Kuya" }), _jsx("p", { className: "tagline", children: "Kuya has quests for every island boy and island girl. Proof or it didn't happen." })] }), _jsx(InstallHint, {}), _jsxs("div", { className: "tabs", children: [_jsx("button", { className: mode === 'signup' ? 'active' : '', onClick: () => switchTo('signup'), children: "Sign up" }), _jsx("button", { className: mode === 'login' ? 'active' : '', onClick: () => switchTo('login'), children: "Log in" })] }), _jsxs("form", { className: "card form", onSubmit: submit, children: [_jsxs("label", { children: ["Your name", _jsx("input", { value: name, onChange: (e) => setName(e.target.value), placeholder: "e.g. Sam", maxLength: 20, autoComplete: "nickname" })] }), _jsxs("label", { children: [mode === 'signup' ? 'Pick a 4-digit PIN' : 'Your PIN', _jsx("input", { className: "pin-input", value: pin, onChange: (e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4)), placeholder: "\u2022\u2022\u2022\u2022", inputMode: "numeric", autoComplete: "off" })] }), mode === 'signup' && (_jsx("p", { className: "muted small", children: "Remember it: your name and PIN log you back in on any phone." })), error && _jsx("p", { className: "error", children: error }), _jsx("button", { className: "primary", disabled: busy, children: busy ? '…' : mode === 'signup' ? 'Join the island' : 'Log in' })] }), _jsxs("section", { className: "how", children: [_jsx("h2", { children: "How to play" }), _jsxs("ol", { children: [_jsx("li", { children: "Every island boy and island girl signs up once with a name and PIN." }), _jsx("li", { children: "When the trip starts, Kuya deals you a hand of quests: island side quests \uD83D\uDDFA\uFE0F, Kuya's tasks \uD83D\uDCFA and secret tasks \uD83E\uDD2B." }), _jsxs("li", { children: ["Pull one off, tap ", _jsx("b", { children: "Quest done" }), ", add a photo or video, and claim the points."] }), _jsx("li", { children: "Easy quests are 1 point, medium 2, hard 3. Hard ones come up less often." }), _jsxs("li", { children: ["Not feeling one? ", _jsx("b", { children: "Skip" }), " it, as often as you like. But every skip means a selfie video saying sorry to Kuya, and the whole island sees it. \uD83D\uDE47"] }), _jsx("li", { children: "Every photo and video lands in one shared Google Drive folder for the group." })] })] })] }));
}
