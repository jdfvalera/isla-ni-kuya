import { useState } from 'react';
import type { Store } from '../backend';
import { logIn, signUp } from '../game';
import AudioToggles from '../AudioToggles';
import { InstallHint } from '../install';
import { lastName, rememberName } from '../session';

export default function Home({ store, onEnter }: { store: Store; onEnter: (pid: string) => void }) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState(lastName());
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanName = name.trim().replace(/\s+/g, ' ').slice(0, 20);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!cleanName) return setError('Enter your name.');
    if (!/^\d{4}$/.test(pin)) return setError('Your PIN is 4 digits.');
    setBusy(true);
    setError(null);
    try {
      rememberName(cleanName);
      onEnter(mode === 'signup' ? await signUp(store, cleanName, pin) : await logIn(store, cleanName, pin));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const switchTo = (m: 'signup' | 'login') => { setMode(m); setError(null); };

  return (
    <main className="page home">
      <div className="corner"><AudioToggles /></div>
      <header className="hero">
        <div className="logo">🏝️</div>
        <h1>Isla ni Kuya</h1>
        <p className="tagline">Kuya has quests for every island boy and island girl. Proof or it didn't happen.</p>
      </header>

      <InstallHint />

      <div className="tabs">
        <button className={mode === 'signup' ? 'active' : ''} onClick={() => switchTo('signup')}>Sign up</button>
        <button className={mode === 'login' ? 'active' : ''} onClick={() => switchTo('login')}>Log in</button>
      </div>

      <form className="card form" onSubmit={submit}>
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" maxLength={20} autoComplete="nickname" />
        </label>
        <label>
          {mode === 'signup' ? 'Pick a 4-digit PIN' : 'Your PIN'}
          <input
            className="pin-input"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
            inputMode="numeric"
            autoComplete="off"
          />
        </label>
        {mode === 'signup' && (
          <p className="muted small">Remember it: your name and PIN log you back in on any phone.</p>
        )}

        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? '…' : mode === 'signup' ? 'Join the island' : 'Log in'}
        </button>
      </form>

      <section className="how">
        <h2>How to play</h2>
        <ol>
          <li>Every island boy and island girl signs up once with a name and PIN.</li>
          <li>When the trip starts, Kuya deals you a hand of island side quests 🗺️ and secret tasks 🤫. Secret tasks are harder and worth double, but if anyone catches on before you're done, it doesn't count.</li>
          <li>Pull one off, tap <b>Quest done</b>, add a photo or video, and claim the points.</li>
          <li>Easy quests are 1 point, medium 2, hard 3. Hard ones come up less often.</li>
          <li>Kuya deals everyone a task at 10 AM, 3 PM and 8 PM. You get 2 hours for easy ones, 4 for medium, 8 for hard. Run out of time and you owe Kuya a sorry. ⏳</li>
          <li>Watch out for the voodoo doll 🪆. Whoever has it can put a <b>barang</b> 🪲 on you: break it with a ritual on camera, or say sorry to Kuya. Then the doll is yours.</li>
          <li>Not feeling one? <b>Skip</b> it, as often as you like. But every skip means a selfie video saying sorry to Kuya, and the whole island sees it. 🙇</li>
          <li>Every photo and video lands in one shared Google Drive folder for the group.</li>
        </ol>
      </section>
    </main>
  );
}
