import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { connect } from './backend';
import { currentPlayer } from './game';
import { initUploads } from './uploads';
import { useUpdateAvailable } from './version';
import Home from './screens/Home';
import GameView from './screens/GameView';
export default function App() {
    const [store, setStore] = useState(null);
    const [error, setError] = useState(null);
    // undefined while checking, null when this phone isn't logged in as anyone.
    const [pid, setPid] = useState(undefined);
    const updateAvailable = useUpdateAvailable();
    useEffect(() => {
        connect()
            .then(async (s) => {
            setStore(s);
            setPid(await currentPlayer(s));
            void initUploads(s);
        })
            .catch((e) => setError(String(e?.message ?? e)));
    }, []);
    if (error)
        return _jsx("div", { className: "center", children: _jsxs("p", { className: "error", children: ["Couldn't connect: ", error] }) });
    if (!store || pid === undefined)
        return _jsx("div", { className: "center", children: _jsx("div", { className: "spinner" }) });
    return (_jsxs(_Fragment, { children: [updateAvailable && (_jsxs("button", { className: "update-banner", onClick: () => location.reload(), children: ["\uD83C\uDFDD\uFE0F Kuya updated the app. ", _jsx("u", { children: "Tap to refresh." })] })), store.kind === 'local' && (_jsx("div", { className: "banner", children: "Local mode: each browser tab is a separate phone, and data stays in this browser. Add the Firebase settings to play for real." })), pid ? _jsx(GameView, { store: store, pid: pid, onLogOut: () => setPid(null) }) : _jsx(Home, { store: store, onEnter: setPid })] }));
}
