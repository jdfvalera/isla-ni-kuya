import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { DIFFICULTY_ODDS, SORRY_LINES } from '../quests';
import { completeQuest, endGame, ensureHand, GAME, logOut, paths, ranked, removePlayer, resetGame, skipWithSorry, startGame, undoEvent, weakest, } from '../game';
import { driveThumb, enqueue, gameFolderUrl, localPreview, MAX_BYTES, retry, uploadsEnabled, useUploads, } from '../uploads';
export default function GameView({ store, pid, onLogOut }) {
    const [game, setGame] = useState(undefined);
    const [players, setPlayers] = useState([]);
    const [playersLoaded, setPlayersLoaded] = useState(false);
    const [events, setEvents] = useState([]);
    const [hand, setHand] = useState(null);
    useEffect(() => {
        const u1 = store.watchDoc(paths.game, setGame);
        const u2 = store.watchCollection(paths.players, (p) => { setPlayers(p); setPlayersLoaded(true); });
        const u3 = store.watchCollection(paths.events, (e) => setEvents(e.sort((a, b) => b.at - a.at)));
        const u4 = store.watchDoc(paths.hand(pid), setHand);
        return () => { u1(); u2(); u3(); u4(); };
    }, [store, pid]);
    const me = players.find((p) => p.id === pid);
    const isAdmin = game?.adminPid === pid;
    const names = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.name])), [players]);
    // Points or feed left over from a test run while the island is closed: offer the reset again.
    const leftovers = !!game && (events.length > 0 || players.some((p) => p.score !== 0 || (p.sorries ?? 0) !== 0));
    // Deal my hand once the game is running.
    const dealing = useRef(false);
    useEffect(() => {
        if (game?.status !== 'playing' || !me || dealing.current)
            return;
        if (hand && hand.quests.length >= game.settings.handSize)
            return;
        dealing.current = true;
        ensureHand(store, pid, players, game.settings.handSize).finally(() => (dealing.current = false));
    }, [game?.status, game?.settings.handSize, me, hand, players, store, pid]);
    const leave = async () => {
        if (!confirm('Log out on this phone? You can log back in with your name and PIN.'))
            return;
        await logOut(store).catch(() => { });
        onLogOut();
    };
    if (game === undefined || !playersLoaded)
        return _jsx("div", { className: "center", children: _jsx("div", { className: "spinner" }) });
    if (game === null || !me) {
        return (_jsxs("div", { className: "center page", children: [_jsx("p", { children: "Your player isn't on the island anymore." }), _jsx("button", { className: "primary", onClick: () => logOut(store).finally(onLogOut), children: "Back" })] }));
    }
    return (_jsxs("main", { className: "page", children: [_jsxs("header", { className: "topbar", children: [_jsx("b", { className: "brand", children: "\uD83C\uDFDD\uFE0F Isla ni Kuya" }), _jsxs("div", { className: "me", children: [me.name, " \u00B7 ", _jsx("b", { children: me.score }), " pts"] })] }), game.status === 'lobby' && _jsx(Lobby, { store, game, players, pid, isAdmin }), game.status === 'playing' && _jsx(Play, { store, pid, game, players, me, hand, events, names, isAdmin }), game.status === 'ended' && _jsx(Ended, { store, players, events, names, pid }), isAdmin && (game.status !== 'lobby' || leftovers) && _jsx(ResetLink, { store: store, players: players, events: events }), _jsx("button", { className: "link block", onClick: leave, children: "Log out" })] }));
}
function Lobby({ store, game, players, pid, isAdmin }) {
    const link = `${location.origin}${location.pathname}`;
    const [copied, setCopied] = useState(false);
    const share = async () => {
        if (navigator.share) {
            navigator.share({ title: 'Isla ni Kuya', text: 'Sign up for Isla ni Kuya 🏝️', url: link }).catch(() => { });
            return;
        }
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    return (_jsxs("section", { children: [_jsxs("div", { className: "card center-text", children: [_jsx("div", { className: "logo", children: "\uD83C\uDFDD\uFE0F" }), _jsx("h2", { className: "lobby-title", children: "Kuya opens the island when the trip starts." }), _jsxs("p", { className: "muted small", children: ["You'll get ", game.settings.handSize, " quests at a time. Skip any you don't want, but every skip means a selfie video saying sorry to Kuya, and everyone sees it."] }), _jsx("button", { onClick: share, children: copied ? 'Link copied!' : 'Invite the others' })] }), _jsxs("h2", { children: ["Island boys & girls (", players.length, ")"] }), _jsx(Roster, { store, players, pid, isAdmin, adminPid: game.adminPid }), isAdmin && (_jsxs(_Fragment, { children: [_jsx("button", { className: "primary", onClick: () => confirm('Open the island? Everyone gets their quests now.') && startGame(store), children: "Open the island \uD83C\uDFDD\uFE0F" }), _jsx("p", { className: "muted small center-text", children: "You're the admin because you signed up first." })] }))] }));
}
/** Admin only: wipe a test run and go back to the lobby. */
function ResetLink({ store, players, events }) {
    const [busy, setBusy] = useState(false);
    const reset = async () => {
        if (!confirm('Reset the game? Everyone goes back to 0 points and 0 sorries, the feed is wiped, and the island closes '
            + 'until you open it again. Sign-ups and PINs stay. Photos already in Google Drive stay there.'))
            return;
        setBusy(true);
        try {
            await resetGame(store, players, events.map((e) => e.id));
        }
        catch (e) {
            alert(e.code === 'permission-denied'
                ? "Reset was blocked by Firebase. The rules there are out of date: paste firestore.rules into Firebase console → Firestore → Rules and tap Publish, then try again."
                : `Reset didn't finish: ${e.message}. Try again.`);
        }
        setBusy(false);
    };
    return _jsx("button", { className: "link block danger-link", disabled: busy, onClick: reset, children: busy ? 'Resetting…' : 'Reset the game (after a test run)' });
}
function Roster({ store, players, pid, isAdmin, adminPid, scores = false }) {
    const list = scores ? ranked(players) : [...players].sort((a, b) => a.joinedAt - b.joinedAt);
    const remove = (p) => confirm(`Remove ${p.name}? They lose their points, and the name becomes free to sign up again.`) && removePlayer(store, p.id);
    return (_jsx("ol", { className: `list ${scores ? 'scores' : ''}`, children: list.map((p, i) => (_jsxs("li", { className: scores && p.id === pid ? 'mine' : '', children: [_jsxs("span", { children: [scores && _jsx("span", { className: "rank", children: i + 1 }), p.name, p.id === pid && _jsx("span", { className: "tag", children: "you" }), isAdmin && p.id === adminPid && _jsx("span", { className: "tag", children: "admin" })] }), _jsxs("span", { className: "row", children: [isAdmin && p.id !== pid && _jsx("button", { className: "link", onClick: () => remove(p), children: "remove" }), scores && !!p.sorries && _jsxs("span", { className: "sorries", title: "Times they said sorry to Kuya", children: ["\uD83D\uDE47 ", p.sorries] }), scores && _jsx("b", { children: p.score })] })] }, p.id))) }));
}
const seenKey = `sq:seen:${GAME}`;
const loadSeen = () => { try {
    return Number(localStorage.getItem(seenKey)) || 0;
}
catch {
    return 0;
} };
function Play({ store, pid, game, players, me, hand, events, names, isAdmin }) {
    const [tab, setTab] = useState('quests');
    const [finishing, setFinishing] = useState(null);
    const [skipping, setSkipping] = useState(null);
    const [revealed, setRevealed] = useState(new Set());
    const [error, setError] = useState(null);
    const [seen, setSeen] = useState(loadSeen);
    // Unread feed items: quests others finished since I last opened the feed.
    const unread = events.filter((e) => !e.undone && e.byPid !== pid && e.at > seen).length;
    useEffect(() => {
        if (tab !== 'feed' || events.length === 0)
            return;
        const latest = events[0].at;
        if (latest <= seen)
            return;
        setSeen(latest);
        try {
            localStorage.setItem(seenKey, String(latest));
        }
        catch { /* ignore */ }
    }, [tab, events, seen]);
    const toggleReveal = (key) => {
        const next = new Set(revealed);
        if (next.has(key))
            next.delete(key);
        else
            next.add(key);
        setRevealed(next);
    };
    return (_jsxs("section", { children: [_jsxs("div", { className: "tabs", children: [_jsx("button", { className: tab === 'quests' ? 'active' : '', onClick: () => setTab('quests'), children: "Quests" }), _jsx("button", { className: tab === 'scores' ? 'active' : '', onClick: () => setTab('scores'), children: "Scores" }), _jsxs("button", { className: tab === 'feed' ? 'active' : '', onClick: () => setTab('feed'), children: ["Feed ", unread > 0 && _jsx("span", { className: "badge", children: unread })] })] }), error && _jsx("p", { className: "error", onClick: () => setError(null), children: error }), _jsx(UploadBar, {}), tab === 'quests' && (_jsxs(_Fragment, { children: [_jsxs("p", { className: "muted small", children: ["Odds: ", pct(1), " easy \u00B7 ", pct(2), " medium \u00B7 ", pct(3), " hard \u00B7 Skipping costs a sorry video \uD83D\uDE47"] }), !hand && _jsx("div", { className: "spinner" }), hand?.quests.map((q) => {
                        const hidden = q.secret && !revealed.has(q.key);
                        return (_jsxs("article", { className: `quest p${q.points} ${q.kind}${q.secret ? ' secret' : ''}`, children: [_jsxs("div", { className: "quest-head", children: [_jsx("span", { className: "kind", children: kindLabel(q) }), _jsxs("span", { className: "pts", children: [q.points, " pt", q.points > 1 ? 's' : ''] })] }), _jsx("p", { className: hidden ? 'blur' : '', onClick: () => q.secret && toggleReveal(q.key), children: q.text }), q.secret && (_jsx("button", { className: "link reveal", onClick: () => toggleReveal(q.key), children: hidden ? 'Tap to reveal (keep it secret!)' : 'Hide' })), q.proof && _jsx("div", { className: "proof muted small", children: q.proof === 'video' ? '🎥 Video proof' : '📷 Photo proof' }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "primary", onClick: () => setFinishing(q), children: "Quest done" }), _jsx("button", { onClick: () => setSkipping(q), children: "Skip" })] })] }, q.key));
                    })] })), tab === 'scores' && _jsx(Roster, { scores: true, store, players, pid, isAdmin, adminPid: game.adminPid }), tab === 'feed' && (_jsxs(_Fragment, { children: [_jsx(FolderLink, { store: store }), _jsx(Feed, { events, names, canUndo: isAdmin, onUndo: (id) => undoEvent(store, id) })] })), isAdmin && (_jsx("button", { className: "link block", onClick: () => confirm('End the game for everyone? This is for the last day of the trip.') && endGame(store), children: "End the game" })), finishing && (_jsx(DoneDialog, { quest: finishing, onCancel: () => setFinishing(null), onClaim: async (files, caption) => {
                    const media = files.map((f) => ({ id: store.newId(), kind: isVideo(f) ? 'video' : 'image' }));
                    const eventId = await completeQuest(store, pid, finishing.key, players, media, caption);
                    await enqueue(files.map((file, i) => ({
                        id: media[i].id, code: GAME, eventId, uid: store.uid, player: me.name, quest: finishing.text,
                        points: finishing.points, file, name: file.name, type: file.type, size: file.size,
                        createdAt: Date.now(), offset: 0,
                    })));
                    setFinishing(null);
                } })), skipping && (_jsx(SorryDialog, { quest: skipping, onCancel: () => setSkipping(null), onSkip: async (video) => {
                    const media = video ? [{ id: store.newId(), kind: 'video' }] : [];
                    const eventId = await skipWithSorry(store, pid, skipping.key, players, media);
                    if (video) {
                        await enqueue([{
                                id: media[0].id, code: GAME, eventId, uid: store.uid, player: me.name,
                                quest: `Sorry Kuya – skipped ${skipping.secret ? 'a secret task' : skipping.text}`, points: 0,
                                file: video, name: video.name, type: video.type, size: video.size, createdAt: Date.now(), offset: 0,
                            }]);
                    }
                    setSkipping(null);
                } }))] }));
}
const pct = (p) => `${Math.round(DIFFICULTY_ODDS[p] * 100)}%`;
const kindLabel = (q) => q.secret ? '🤫 Secret task' : q.kind === 'kuya' ? "📺 Kuya's task" : '🗺️ Side quest';
const isVideo = (f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name);
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
function DoneDialog({ quest, onCancel, onClaim }) {
    const [files, setFiles] = useState([]);
    const [caption, setCaption] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
    useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
    const add = (list) => {
        const picked = [...(list ?? [])];
        const tooBig = picked.filter((f) => f.size > MAX_BYTES);
        if (tooBig.length)
            setError(`${tooBig.map((f) => f.name).join(', ')} is over ${mb(MAX_BYTES)}. Trim it and try again.`);
        setFiles([...files, ...picked.filter((f) => f.size <= MAX_BYTES)].slice(0, 10));
    };
    const needsProof = uploadsEnabled && files.length === 0;
    const claim = async () => {
        setBusy(true);
        setError(null);
        try {
            await onClaim(files, caption.trim().slice(0, 140));
        }
        catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };
    return (_jsx("div", { className: "overlay", onClick: busy ? undefined : onCancel, children: _jsxs("div", { className: "dialog", onClick: (e) => e.stopPropagation(), children: [_jsx("h3", { children: "Quest done? \uD83C\uDF89" }), _jsx("p", { className: "muted", children: quest.text }), uploadsEnabled ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "thumbs", children: [files.map((f, i) => (_jsxs("div", { className: "thumb", children: [isVideo(f) ? _jsx("video", { src: `${urls[i]}#t=0.1`, muted: true, playsInline: true, preload: "metadata" }) : _jsx("img", { src: urls[i], alt: "" }), _jsx("button", { className: "remove", "aria-label": "Remove", onClick: () => setFiles(files.filter((_, j) => j !== i)), children: "\u00D7" })] }, urls[i]))), _jsxs("label", { className: "thumb add", children: [_jsx("input", { type: "file", accept: "image/*,video/*", multiple: true, hidden: true, onChange: (e) => { add(e.target.files); e.target.value = ''; } }), _jsxs("span", { children: ["\uFF0B", _jsx("br", {}), quest.proof === 'video' ? 'Video' : 'Photo / video'] })] })] }), _jsx("input", { value: caption, onChange: (e) => setCaption(e.target.value), placeholder: "Caption (optional)", maxLength: 140 }), files.length > 0 && (_jsx("p", { className: "muted small", children: "It uploads to the shared Drive folder after you claim. Keep the app open until it's done." }))] })) : (_jsx("p", { className: "note small", children: "Uploads aren't set up yet, so this is on the honor system." })), error && _jsx("p", { className: "error", children: error }), _jsxs("div", { className: "row", children: [_jsx("button", { onClick: onCancel, disabled: busy, children: "Cancel" }), _jsx("button", { className: "primary", disabled: needsProof || busy, onClick: claim, children: busy ? 'Claiming…' : needsProof ? 'Add proof first' : `Claim ${quest.points} pt${quest.points > 1 ? 's' : ''}` })] })] }) }));
}
const randomLine = (not) => {
    const lines = SORRY_LINES.filter((l) => l !== not);
    return lines[Math.floor(Math.random() * lines.length)];
};
/** Skipping costs a selfie video saying sorry to Kuya. It goes on the feed and into Drive. */
function SorryDialog({ quest, onCancel, onSkip }) {
    const [line, setLine] = useState(() => randomLine());
    const [video, setVideo] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const url = useMemo(() => (video ? URL.createObjectURL(video) : null), [video]);
    useEffect(() => () => { if (url)
        URL.revokeObjectURL(url); }, [url]);
    const pick = (list) => {
        const f = list?.[0];
        if (!f)
            return;
        if (f.size > MAX_BYTES) {
            setError(`That video is over ${mb(MAX_BYTES)}. Keep it short.`);
            return;
        }
        setError(null);
        setVideo(f);
    };
    const needsVideo = uploadsEnabled && !video;
    const skip = async () => {
        setBusy(true);
        setError(null);
        try {
            await onSkip(video);
        }
        catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };
    return (_jsx("div", { className: "overlay", onClick: busy ? undefined : onCancel, children: _jsxs("div", { className: "dialog", onClick: (e) => e.stopPropagation(), children: [_jsx("h3", { children: "Say sorry to Kuya \uD83D\uDE47" }), _jsxs("p", { className: "muted small", children: ["Skipping: ", quest.secret ? 'your secret task' : quest.text] }), _jsx("p", { children: uploadsEnabled
                        ? 'Record a selfie video saying sorry to Kuya, with feeling. It goes on the feed for everyone to see.'
                        : 'Say sorry to Kuya out loud, in front of the group, with feeling.' }), _jsxs("blockquote", { className: "sorry-line", children: ["\u201C", line, "\u201D"] }), _jsx("button", { className: "link", onClick: () => setLine(randomLine(line)), children: "Another line" }), uploadsEnabled && (_jsx("div", { className: "thumbs", children: video && url ? (_jsxs("div", { className: "thumb", children: [_jsx("video", { src: `${url}#t=0.1`, muted: true, playsInline: true, preload: "metadata" }), _jsx("button", { className: "remove", "aria-label": "Remove", onClick: () => setVideo(null), children: "\u00D7" })] })) : (_jsxs("label", { className: "thumb add", children: [_jsx("input", { type: "file", accept: "video/*", capture: "user", hidden: true, onChange: (e) => { pick(e.target.files); e.target.value = ''; } }), _jsxs("span", { children: ["\uD83C\uDFA5", _jsx("br", {}), "Record"] })] })) })), error && _jsx("p", { className: "error", children: error }), _jsxs("div", { className: "row", children: [_jsx("button", { onClick: onCancel, disabled: busy, children: "I'll do it" }), _jsx("button", { className: "primary", disabled: needsVideo || busy, onClick: skip, children: busy ? 'Skipping…' : needsVideo ? 'Record first' : 'Skip it' })] })] }) }));
}
/** Progress for this phone's uploads, with a retry when one stalls. */
function UploadBar() {
    const uploads = useUploads();
    const active = Object.entries(uploads).filter(([, u]) => u.status !== 'done');
    if (active.length === 0)
        return null;
    const sent = active.reduce((s, [, u]) => s + u.sent, 0);
    const size = active.reduce((s, [, u]) => s + u.size, 0);
    const paused = active.filter(([, u]) => u.status === 'paused');
    return (_jsxs("div", { className: "upload-bar", children: [_jsxs("div", { className: "row between", children: [_jsxs("span", { children: [paused.length === active.length ? '⏸ Upload paused' : `⬆️ Uploading ${active.length} file${active.length > 1 ? 's' : ''}`, _jsxs("span", { className: "muted", children: [" \u00B7 ", mb(sent), " of ", mb(size)] })] }), paused.length > 0 && _jsx("button", { className: "link", onClick: () => paused.forEach(([id]) => retry(id)), children: "Retry" })] }), _jsx("div", { className: "progress", children: _jsx("div", { style: { width: `${size ? (sent / size) * 100 : 0}%` } }) }), paused[0] && _jsx("p", { className: "small error", children: paused[0][1].error }), paused.length < active.length && _jsx("p", { className: "small muted", children: "Keep the app open until this finishes." })] }));
}
function FolderLink({ store }) {
    const [url, setUrl] = useState(null);
    useEffect(() => {
        if (!uploadsEnabled)
            return;
        let live = true;
        gameFolderUrl(store, GAME).then((u) => live && setUrl(u)).catch(() => { });
        return () => { live = false; };
    }, [store]);
    if (!url)
        return null;
    return _jsx("a", { className: "folder-link", href: url, target: "_blank", rel: "noreferrer", children: "\uD83D\uDCC1 Open the shared Drive folder" });
}
function Feed({ events, names, canUndo, onUndo }) {
    const uploads = useUploads();
    if (events.length === 0)
        return _jsx("p", { className: "muted center-text", children: "No quests done yet. Go explore!" });
    return (_jsx("ul", { className: "feed", children: events.map((e) => (_jsxs("li", { className: `card ${e.undone ? 'undone' : ''}${e.skipped ? ' sorry' : ''}`, children: [e.skipped ? (_jsxs(_Fragment, { children: [_jsx("div", { className: "row between", children: _jsxs("span", { children: [_jsx("b", { children: names[e.byPid] ?? '?' }), " ", _jsx("span", { className: "muted small", children: "\uD83D\uDE47 said sorry to Kuya" })] }) }), _jsxs("p", { className: "feed-text", children: ["Skipped ", e.text] })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row between", children: [_jsxs("span", { children: [_jsx("b", { children: names[e.byPid] ?? '?' }), " ", _jsxs("span", { className: "muted small", children: [kindLabel(e), e.secret ? ' revealed' : ''] })] }), _jsxs("span", { className: "pts-inline", children: ["+", e.points] })] }), _jsx("p", { className: "feed-text", children: e.text })] })), e.caption && _jsxs("p", { className: "caption", children: ["\u201C", e.caption, "\u201D"] }), e.media.length > 0 && (_jsx("div", { className: "thumbs", children: e.media.map((m) => _jsx(MediaTile, { media: m, upload: uploads[m.id] }, m.id)) })), _jsxs("div", { className: "row between", children: [_jsx("span", { className: "muted small", children: timeAgo(e.at) }), canUndo && !e.undone && !e.skipped && (_jsx("button", { className: "link", onClick: () => confirm('Void this quest and take the points back?') && onUndo(e.id), children: "void" })), e.undone && _jsx("span", { className: "tag", children: "voided" })] })] }, e.id))) }));
}
function MediaTile({ media, upload }) {
    const [broken, setBroken] = useState(false);
    const video = media.kind === 'video';
    if (media.fileId && media.url) {
        return (_jsxs("a", { className: "thumb", href: media.url, target: "_blank", rel: "noreferrer", children: [broken ? _jsxs("span", { className: "thumb-fallback", children: [video ? '🎥' : '📷', _jsx("br", {}), "Open"] })
                    : _jsx("img", { src: driveThumb(media.fileId), alt: "", loading: "lazy", onError: () => setBroken(true) }), video && !broken && _jsx("span", { className: "play", children: "\u25B6" })] }));
    }
    // Not in Drive yet: show this phone's local copy, or a placeholder for other people's.
    const local = localPreview(media.id);
    const pctDone = upload && upload.size ? Math.round((upload.sent / upload.size) * 100) : 0;
    return (_jsxs("div", { className: "thumb pending", children: [local && (video ? _jsx("video", { src: `${local}#t=0.1`, muted: true, playsInline: true, preload: "metadata" }) : _jsx("img", { src: local, alt: "" })), _jsx("span", { className: "thumb-status", children: upload?.status === 'paused' ? '⏸' : local ? `${pctDone}%` : video ? '🎥 uploading…' : '📷 uploading…' })] }));
}
function timeAgo(at) {
    const s = Math.round((Date.now() - at) / 1000);
    if (s < 60)
        return 'just now';
    if (s < 3600)
        return `${Math.floor(s / 60)}m ago`;
    if (s < 86400)
        return `${Math.floor(s / 3600)}h ago`;
    return new Date(at).toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}
function Ended({ store, players, events, names, pid }) {
    const top = ranked(players)[0];
    const weak = weakest(players);
    const done = events.filter((e) => !e.undone && !e.skipped).length;
    return (_jsxs("section", { children: [_jsxs("div", { className: "card center-text", children: [_jsx("div", { className: "logo", children: "\uD83C\uDFC6" }), _jsx("h2", { className: "winner", children: top ? `${top.name} wins Isla ni Kuya!` : 'Game over' }), _jsxs("p", { className: "muted small", children: [done, " quest", done === 1 ? '' : 's', " done on the island"] }), weak && (_jsxs("p", { className: "award", children: ["\uD83D\uDE47 Pinakamahinang nilalang: ", _jsx("b", { children: weak.name }), " (", weak.sorries, " sorr", weak.sorries === 1 ? 'y' : 'ies', " to Kuya)"] }))] }), _jsx(UploadBar, {}), _jsx(FolderLink, { store: store }), _jsx("h2", { children: "Final scores" }), _jsx(Roster, { scores: true, store, players, pid, isAdmin: false, adminPid: '' }), _jsx("h2", { children: "Every quest" }), _jsx(Feed, { events: events, names: names, canUndo: false, onUndo: () => { } })] }));
}
