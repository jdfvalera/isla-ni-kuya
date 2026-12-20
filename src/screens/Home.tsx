import { useState } from 'react';
import type { Store } from '../backend';
import { createGame, DEFAULT_SETTINGS, joinGame, normalizeCode, type Settings } from '../game';
import { InstallHint } from '../install';
import { lastName, rememberName, type Session } from '../session';

export default function Home({ store, onEnter }: { store: Store; onEnter: (s: Session) => void }) {
  const initialCode = normalizeCode(new URLSearchParams(location.search).get('g') ?? '');
  const [mode, setMode] = useState<'join' | 'host'>('join');
  const [name, setName] = useState(lastName());
  const [code, setCode] = useState(initialCode);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanName = name.trim().slice(0, 20);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!cleanName) return setError('Enter your name.');
    setBusy(true);
    setError(null);
    try {
      rememberName(cleanName);
      if (mode === 'host') {
        const c = await createGame(store, cleanName, settings);
        onEnter({ code: c, name: cleanName });
      } else {
        if (code.length !== 4) throw new Error('Game codes are 4 letters.');
        await joinGame(store, code, cleanName);
        onEnter({ code, name: cleanName });
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLSelectElement>) =>
    setSettings({ ...settings, [k]: Number(e.target.value) });

  return (
    <main className="page home">
      <header className="hero">
        <div className="logo">🏝️</div>
        <h1>Isla ni Kuya</h1>
        <p className="tagline">Kuya has quests for every island boy and island girl. Proof or it didn't happen.</p>
      </header>

      <InstallHint />

      <div className="tabs">
        <button className={mode === 'join' ? 'active' : ''} onClick={() => setMode('join')}>Join a game</button>
        <button className={mode === 'host' ? 'active' : ''} onClick={() => setMode('host')}>Host a game</button>
      </div>

      <form className="card form" onSubmit={submit}>
        {mode === 'join' && (
          <label>
            Game code
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(normalizeCode(e.target.value))}
              placeholder="ABCD"
              autoCapitalize="characters"
              autoComplete="off"
              inputMode="text"
            />
          </label>
        )}
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" maxLength={20} autoComplete="nickname" />
        </label>

        {mode === 'host' && (
          <div className="settings">
            <label>
              Quests in hand
              <select value={settings.handSize} onChange={num('handSize')}>
                {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>
              Points to win
              <select value={settings.targetScore} onChange={num('targetScore')}>
                <option value={0}>No limit (host ends it)</option>
                {[15, 20, 30, 40, 50, 75, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>
              Skips per player
              <select value={settings.skips} onChange={num('skips')}>
                {[0, 3, 5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
        )}

        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? '…' : mode === 'host' ? 'Create game' : 'Join'}
        </button>
      </form>

      <section className="how">
        <h2>How to play</h2>
        <ol>
          <li>Every island boy and island girl joins with the game code on their own phone.</li>
          <li>Kuya deals you a hand of quests: island side quests 🗺️, Kuya's tasks 📺 and secret tasks 🤫.</li>
          <li>Pull one off, tap <b>Quest done</b>, add a photo or video, and claim the points.</li>
          <li>Easy quests are 1 point, medium 2, hard 3. Hard ones come up less often.</li>
          <li>Not feeling one? <b>Skip</b> it. You get a limited number of skips.</li>
          <li>Every photo and video lands in one shared Google Drive folder for the group.</li>
          <li>The host can void a claim that doesn't count.</li>
        </ol>
      </section>
    </main>
  );
}
