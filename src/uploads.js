// Uploads quest photos and videos to Google Drive through the Apps Script web app in drive-upload/.
//
// Files are queued in IndexedDB first, so an upload survives a reload, a crash or the phone
// sleeping, and picks up where it left off. Each file goes up in chunks into a Drive resumable
// upload session that the script holds, which copes with patchy island signal.
import { setMediaUploaded } from './game';
import { useSyncExternalStore } from 'react';
const UPLOAD_URL = import.meta.env.VITE_UPLOAD_URL;
export const uploadsEnabled = Boolean(UPLOAD_URL);
const CHUNK = 4 * 1024 * 1024; // Drive wants chunks in multiples of 256 KiB
export const MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB per file
// ── IndexedDB ─────────────────────────────────────────────────────────
// The file itself is stored once in "blobs"; "jobs" holds the progress, which is saved after every
// chunk. Keeping them apart avoids rewriting a whole video on each save.
const DB = 'sq-uploads';
let dbPromise = null;
function openDb() {
    dbPromise ??= new Promise((resolve) => {
        try {
            const req = indexedDB.open(DB, 1);
            req.onupgradeneeded = () => {
                req.result.createObjectStore('jobs', { keyPath: 'id' });
                req.result.createObjectStore('blobs');
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null); // private mode etc.: uploads still work, just not across reloads
        }
        catch {
            resolve(null);
        }
    });
    return dbPromise;
}
async function idb(name, mode, fn) {
    const db = await openDb();
    if (!db)
        return undefined;
    return new Promise((resolve, reject) => {
        const req = fn(db.transaction(name, mode).objectStore(name));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
const quiet = (p) => p.catch(() => undefined);
function saveJob(job) {
    const { file: _file, ...meta } = job;
    return quiet(idb('jobs', 'readwrite', (s) => s.put(meta)));
}
const saveBlob = (id, file) => quiet(idb('blobs', 'readwrite', (s) => s.put(file, id)));
const dropJob = (id) => Promise.all([quiet(idb('jobs', 'readwrite', (s) => s.delete(id))), quiet(idb('blobs', 'readwrite', (s) => s.delete(id)))]);
async function loadJobs() {
    const saved = (await quiet(idb('jobs', 'readonly', (s) => s.getAll()))) ?? [];
    const out = [];
    for (const meta of saved) {
        const file = await quiet(idb('blobs', 'readonly', (s) => s.get(meta.id)));
        if (file)
            out.push({ ...meta, file });
        else
            await dropJob(meta.id); // the file is gone (storage cleared), nothing to resume
    }
    return out;
}
// ── Queue state ───────────────────────────────────────────────────────
let store = null;
const jobs = new Map();
const previews = new Map();
let states = {};
const listeners = new Set();
let running = false;
function setState(id, patch) {
    const job = jobs.get(id);
    const prev = states[id] ?? { status: 'queued', sent: job?.offset ?? 0, size: job?.size ?? 0 };
    states = { ...states, [id]: { ...prev, ...patch } };
    listeners.forEach((l) => l());
}
/** Upload progress per media id, for this device's uploads. */
export function useUploads() {
    return useSyncExternalStore((cb) => { listeners.add(cb); return () => void listeners.delete(cb); }, () => states);
}
/** A local preview of a photo or video this device is uploading. */
export function localPreview(id) {
    const job = jobs.get(id);
    if (!job)
        return previews.get(id);
    if (!previews.has(id))
        previews.set(id, URL.createObjectURL(job.file));
    return previews.get(id);
}
/** Start the queue for this player and resume anything left over from before a reload. */
let initialized = false;
export async function initUploads(s) {
    store = s;
    if (!uploadsEnabled || initialized)
        return;
    initialized = true;
    for (const job of await loadJobs()) {
        if (job.uid !== s.uid || jobs.has(job.id))
            continue;
        jobs.set(job.id, job);
        setState(job.id, { status: 'queued', sent: job.offset, size: job.size });
    }
    window.addEventListener('online', retryAll);
    void run();
}
export async function enqueue(newJobs) {
    for (const job of newJobs) {
        jobs.set(job.id, job);
        setState(job.id, { status: 'queued', sent: 0, size: job.size });
        await saveBlob(job.id, job.file);
        await saveJob(job);
    }
    void run();
}
export function retry(id) {
    if (states[id]?.status !== 'paused')
        return;
    setState(id, { status: 'queued', error: undefined });
    void run();
}
function retryAll() {
    for (const [id, st] of Object.entries(states))
        if (st.status === 'paused')
            setState(id, { status: 'queued', error: undefined });
    void run();
}
// ── Worker ────────────────────────────────────────────────────────────
class UploadError extends Error {
    retryable;
    code;
    constructor(message, retryable, code) {
        super(message);
        this.retryable = retryable;
        this.code = code;
    }
}
async function run() {
    if (running || !store)
        return;
    running = true;
    const lock = await wakeLock();
    try {
        for (;;) {
            const next = [...jobs.values()].find((j) => states[j.id]?.status === 'queued');
            if (!next)
                break;
            setState(next.id, { status: 'uploading', error: undefined });
            try {
                await upload(store, next);
                jobs.delete(next.id);
                await dropJob(next.id);
                setState(next.id, { status: 'done', sent: next.size });
            }
            catch (e) {
                setState(next.id, { status: 'paused', error: e.message });
            }
        }
    }
    finally {
        running = false;
        void lock?.release().catch(() => { });
    }
}
async function upload(s, job) {
    // If the script lost the Drive session (it only keeps them 6 hours), start the file again.
    for (let restarts = 0; !job.fileId; restarts++) {
        try {
            await sendFile(s, job);
        }
        catch (e) {
            if (!(e instanceof UploadError && e.code === 'expired') || restarts >= 2)
                throw e;
            Object.assign(job, { uploadId: undefined, offset: 0 });
            await saveJob(job);
            setState(job.id, { sent: 0 });
        }
    }
    await withRetry(() => setMediaUploaded(s, job.eventId, job.id, job.fileId, job.url));
}
async function sendFile(s, job) {
    if (job.uploadId) {
        // Resuming: ask Drive how much it already has.
        const st = await withRetry(() => call({ action: 'status', uploadId: job.uploadId }));
        if (st.done)
            return void Object.assign(job, { fileId: st.fileId, url: st.url, offset: job.size });
        job.offset = st.received;
        setState(job.id, { sent: job.offset });
    }
    else {
        const token = await s.idToken();
        const r = await withRetry(() => call({
            action: 'start', token, game: job.code, player: job.player, quest: job.quest, points: job.points,
            name: job.name, type: job.type || 'application/octet-stream', size: job.size, at: job.createdAt,
        }));
        Object.assign(job, { uploadId: r.uploadId, offset: 0 });
        await saveJob(job);
    }
    let failures = 0;
    while (!job.fileId) {
        const end = Math.min(job.offset + CHUNK, job.size);
        const data = await toBase64(job.file.slice(job.offset, end));
        let r;
        try {
            r = await call({ action: 'chunk', uploadId: job.uploadId, offset: job.offset, data });
            failures = 0;
        }
        catch (e) {
            if ((e instanceof UploadError && !e.retryable) || ++failures > WAITS.length)
                throw e;
            await sleep(WAITS[failures - 1]);
            // The chunk may have arrived even though the reply didn't, so ask Drive where we are.
            r = await withRetry(() => call({ action: 'status', uploadId: job.uploadId }));
        }
        if (r.done)
            Object.assign(job, { fileId: r.fileId, url: r.url, offset: job.size });
        else
            job.offset = r.received;
        await saveJob(job);
        setState(job.id, { sent: job.offset });
    }
}
async function call(body) {
    let res;
    try {
        // A plain-text body keeps this a "simple" request, which Apps Script accepts cross-origin.
        res = await fetch(UPLOAD_URL, { method: 'POST', body: JSON.stringify(body) });
    }
    catch {
        throw new UploadError(navigator.onLine === false ? 'No signal. Will retry when you are back online.' : 'Network error.', true);
    }
    if (!res.ok)
        throw new UploadError(`Upload server error (${res.status}).`, res.status >= 500 || res.status === 429);
    let data;
    try {
        data = await res.json();
    }
    catch {
        throw new UploadError('The upload server sent back something unexpected. Check VITE_UPLOAD_URL.', true);
    }
    if (!data.ok)
        throw new UploadError(data.error ?? 'Upload failed.', data.code === 'busy', data.code);
    return data;
}
const WAITS = [2000, 5000, 15000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRetry(fn) {
    for (let attempt = 0;; attempt++) {
        try {
            return await fn();
        }
        catch (e) {
            const retryable = !(e instanceof UploadError) || e.retryable;
            if (!retryable || attempt >= WAITS.length)
                throw e;
            await sleep(WAITS[attempt]);
        }
    }
}
function toBase64(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',', 2)[1] ?? '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}
/** Keep the screen on while uploading: phones pause the page when it locks. */
async function wakeLock() {
    try {
        return (await navigator
            .wakeLock?.request('screen')) ?? null;
    }
    catch {
        return null;
    }
}
export const driveThumb = (fileId, width = 480) => `https://drive.google.com/thumbnail?id=${fileId}&sz=w${width}`;
const folderUrls = new Map();
/** Ask the script for the shared Drive folder (once per session). */
export function gameFolderUrl(s, code) {
    let url = folderUrls.get(code);
    if (!url) {
        url = s.idToken()
            .then((token) => call({ action: 'folder', token, game: code }))
            .then((r) => r.url);
        url.catch(() => folderUrls.delete(code));
        folderUrls.set(code, url);
    }
    return url;
}
