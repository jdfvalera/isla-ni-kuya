// Sound effects, synthesized with the Web Audio API so there are no sound files, plus optional
// background music. Phones only allow audio after a tap, so everything starts on the first touch.
// The page uses the "ambient" audio session where supported: the iPhone silent switch mutes it,
// and it doesn't stop music from other apps.
import { useEffect, useState } from 'react';

export type SoundName = 'done' | 'feed' | 'kuya' | 'sorry' | 'late' | 'fanfare' | 'barang';

// Background music: the track at src/assets/bgm-*.mp3. It's an original made by scripts/make-bgm.py.
// To swap it, only use a track whose license allows hosting it on a public website (this site and
// repo are public). Without a track, there's no music and no music toggle.
const tracks = import.meta.glob('./assets/bgm-*.mp3', { eager: true, query: '?url', import: 'default' });
const BGM_URL = (Object.values(tracks)[0] as string | undefined) ?? null;
export const hasMusic = !!BGM_URL;
const MUSIC_VOLUME = 0.3;
const DUCKED = 0.1;

const load = (key: string) => { try { return localStorage.getItem(key) !== 'off'; } catch { return true; } };
const save = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* ignore */ } };

let ctx: AudioContext | null = null;
let enabled = load('sq:sound');
let musicOn = hasMusic && load('sq:music');
let bgm: HTMLAudioElement | null = null;
let bgmGain: GainNode | null = null;
let bgmLoading = false;
const listeners = new Set<() => void>();

/** Call once at startup: starts (and restarts) the audio on a tap, as phones require. */
export function initSounds() {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'ambient';
  if (musicOn) loadMusic();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) bgm?.pause();
    else startMusic();
  });
  const unlock = () => {
    if (!ctx) {
      const AC = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      // Older iPhones only unlock audio once something plays during a tap.
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    startMusic();
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) {
    document.addEventListener(ev, unlock, { passive: true, capture: true });
  }
}

export function play(name: SoundName) {
  if (!enabled || !ctx) return;
  // After the app was in the background the audio may be suspended until the next tap. Skip the
  // sound rather than have it play late.
  if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
  const t = ctx.currentTime + 0.02;
  SOUNDS[name](ctx, out, t);
  // Turn the music down while the effect plays.
  if (bgmGain) {
    bgmGain.gain.setTargetAtTime(DUCKED, t, 0.05);
    bgmGain.gain.setTargetAtTime(MUSIC_VOLUME, t + LENGTH[name], 0.4);
  }
}

/**
 * Fetch the whole track and play it from memory. The service worker caches the download, so it
 * plays offline too, and Safari won't play media a service worker serves without range requests.
 */
function loadMusic() {
  if (!BGM_URL || bgm || bgmLoading) return;
  bgmLoading = true;
  fetch(BGM_URL)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((blob) => {
      bgm = new Audio(URL.createObjectURL(blob));
      bgm.loop = true;
      bgm.setAttribute('playsinline', '');
      startMusic(); // works if the page already had a tap; otherwise the next tap starts it
    })
    .catch(() => {})
    .finally(() => { bgmLoading = false; });
}

function startMusic() {
  if (!musicOn || !ctx || !bgm || document.hidden) return;
  if (!bgmGain) {
    // Through Web Audio so the volume can be set (iPhones ignore an audio element's volume).
    bgmGain = ctx.createGain();
    bgmGain.gain.value = MUSIC_VOLUME;
    ctx.createMediaElementSource(bgm).connect(bgmGain);
    bgmGain.connect(ctx.destination);
  }
  if (bgm.paused) bgm.play().catch(() => {});
}

export function setSoundOn(on: boolean) {
  enabled = on;
  save('sq:sound', on);
  listeners.forEach((l) => l());
  if (on) play('feed');
}

export function setMusicOn(on: boolean) {
  musicOn = on && hasMusic;
  save('sq:music', on);
  listeners.forEach((l) => l());
  if (musicOn) { loadMusic(); startMusic(); } else bgm?.pause();
}

/** Sound effects and music on/off, kept in sync across components. */
export function useAudioSettings() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return { soundOn: enabled, musicOn, setSoundOn, setMusicOn };
}

interface Tone {
  f: number; // Hz
  at: number; // seconds after the sound starts
  d: number; // duration in seconds
  type?: OscillatorType;
  v?: number; // peak volume
  to?: number; // slide to this pitch
  vib?: [rate: number, depth: number];
}

function tones(c: AudioContext, out: AudioNode, t0: number, list: Tone[], lowpass?: number) {
  let dest = out;
  if (lowpass) {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lowpass;
    lp.connect(out);
    dest = lp;
  }
  for (const { f, at, d, type = 'sine', v = 0.2, to, vib } of list) {
    const t = t0 + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    if (vib) {
      const lfo = c.createOscillator();
      const depth = c.createGain();
      lfo.frequency.value = vib[0];
      depth.gain.value = vib[1];
      lfo.connect(depth);
      depth.connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + d + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.015);
    g.gain.setValueAtTime(v, t + Math.max(0.015, d * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + d + 0.05);
  }
}

/** Roughly how long each effect lasts, in seconds, for turning the music down. */
const LENGTH: Record<SoundName, number> = { done: 0.7, feed: 0.3, kuya: 1.2, sorry: 2.4, late: 1, fanfare: 1.5, barang: 1.8 };

const SOUNDS: Record<SoundName, (c: AudioContext, out: AudioNode, t: number) => void> = {
  // Quest claimed: a bright rising arpeggio.
  done: (c, out, t) => tones(c, out, t, [
    { f: 1046.5, at: 0, d: 0.18, type: 'triangle', v: 0.18 },
    { f: 1318.5, at: 0.07, d: 0.18, type: 'triangle', v: 0.18 },
    { f: 1568, at: 0.14, d: 0.2, type: 'triangle', v: 0.18 },
    { f: 2093, at: 0.21, d: 0.45, type: 'sine', v: 0.14 },
  ]),
  // Someone else posted to the feed: a soft two-note blip.
  feed: (c, out, t) => tones(c, out, t, [
    { f: 880, at: 0, d: 0.12, v: 0.12 },
    { f: 1318.5, at: 0.09, d: 0.2, v: 0.12 },
  ]),
  // Kuya dealt you a task: three low brassy stabs.
  kuya: (c, out, t) => tones(c, out, t, [
    { f: 196, at: 0, d: 0.14, type: 'sawtooth', v: 0.22 },
    { f: 98, at: 0, d: 0.14, v: 0.18 },
    { f: 196, at: 0.18, d: 0.14, type: 'sawtooth', v: 0.22 },
    { f: 98, at: 0.18, d: 0.14, v: 0.18 },
    { f: 261.6, at: 0.36, d: 0.8, type: 'sawtooth', v: 0.24, vib: [5, 3] },
    { f: 130.8, at: 0.36, d: 0.8, v: 0.18 },
  ], 1600),
  // Someone said sorry to Kuya: a sad descending wah-wah.
  sorry: (c, out, t) => tones(c, out, t, [
    { f: 293.7, at: 0, d: 0.38, type: 'sawtooth', v: 0.2, to: 285 },
    { f: 277.2, at: 0.42, d: 0.38, type: 'sawtooth', v: 0.2, to: 269 },
    { f: 261.6, at: 0.84, d: 0.38, type: 'sawtooth', v: 0.2, to: 254 },
    { f: 246.9, at: 1.26, d: 1.1, type: 'sawtooth', v: 0.2, vib: [6, 6] },
  ], 1000),
  // A Kuya's task ran out of time: a double buzzer.
  late: (c, out, t) => tones(c, out, t, [
    { f: 120, at: 0, d: 0.35, type: 'square', v: 0.14 },
    { f: 127, at: 0, d: 0.35, type: 'square', v: 0.14 },
    { f: 120, at: 0.45, d: 0.5, type: 'square', v: 0.14 },
    { f: 127, at: 0.45, d: 0.5, type: 'square', v: 0.14 },
  ], 900),
  // Someone put a barang on someone: a wobbly, sinking tritone over a low drone.
  barang: (c, out, t) => tones(c, out, t, [
    { f: 61.7, at: 0, d: 1.7, v: 0.22 },
    { f: 246.9, at: 0, d: 0.5, type: 'triangle', v: 0.18, vib: [7, 8] },
    { f: 174.6, at: 0.45, d: 1.25, type: 'triangle', v: 0.18, vib: [5, 10], to: 155 },
  ], 1200),
  // The island opened or the game ended: a short fanfare.
  fanfare: (c, out, t) => tones(c, out, t, [
    { f: 523.3, at: 0, d: 0.16, type: 'sawtooth', v: 0.16 },
    { f: 659.3, at: 0.13, d: 0.16, type: 'sawtooth', v: 0.16 },
    { f: 784, at: 0.26, d: 0.16, type: 'sawtooth', v: 0.16 },
    { f: 523.3, at: 0.42, d: 1, type: 'sawtooth', v: 0.1 },
    { f: 659.3, at: 0.42, d: 1, type: 'sawtooth', v: 0.1 },
    { f: 784, at: 0.42, d: 1, type: 'sawtooth', v: 0.1 },
    { f: 1046.5, at: 0.42, d: 1, type: 'triangle', v: 0.12 },
  ], 2600),
};
