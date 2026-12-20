// Single-browser mode: every tab is a player, data lives in localStorage and
// tabs sync through the storage event. Good for trying the game out and for dev.
const KEY = 'sq:localdb';
const read = () => {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    }
    catch {
        return {};
    }
};
const listeners = new Set();
const write = (db) => {
    localStorage.setItem(KEY, JSON.stringify(db));
    listeners.forEach((l) => l());
};
window.addEventListener('storage', (e) => {
    if (e.key === KEY)
        listeners.forEach((l) => l());
});
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function tabUid() {
    // Per tab, so several tabs act as several players.
    let uid = sessionStorage.getItem('sq:localuid');
    if (!uid) {
        uid = 'local-' + newId();
        sessionStorage.setItem('sq:localuid', uid);
    }
    return uid;
}
function subscribe(compute, cb) {
    let last = '';
    const run = () => {
        const v = compute();
        const s = JSON.stringify(v);
        if (s !== last) {
            last = s;
            cb(v);
        }
    };
    listeners.add(run);
    queueMicrotask(run);
    return () => void listeners.delete(run);
}
export function createLocalStore() {
    return {
        kind: 'local',
        uid: tabUid(),
        newId,
        idToken: async () => null,
        async get(path) {
            return read()[path] ?? null;
        },
        async set(path, data) {
            const db = read();
            db[path] = structuredClone(data);
            write(db);
        },
        async update(path, data) {
            const db = read();
            if (!db[path])
                throw new Error(`No document at ${path}`);
            db[path] = { ...db[path], ...structuredClone(data) };
            write(db);
        },
        async transact(fn) {
            const db = read();
            const tx = {
                async get(path) {
                    return (db[path] ? structuredClone(db[path]) : null);
                },
                set(path, data) {
                    db[path] = structuredClone(data);
                },
                update(path, data) {
                    if (!db[path])
                        throw new Error(`No document at ${path}`);
                    db[path] = { ...db[path], ...structuredClone(data) };
                },
                delete(path) {
                    delete db[path];
                },
            };
            await fn(tx);
            write(db);
        },
        watchDoc(path, cb) {
            return subscribe(() => read()[path] ?? null, cb);
        },
        watchCollection(path, cb) {
            const prefix = path + '/';
            return subscribe(() => {
                const db = read();
                return Object.keys(db)
                    .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
                    .map((k) => ({ ...db[k], id: k.slice(prefix.length) }));
            }, cb);
        },
    };
}
