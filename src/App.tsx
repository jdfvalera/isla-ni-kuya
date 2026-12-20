import { useEffect, useState } from 'react';
import { connect, type Store } from './backend';
import { loadSession, saveSession, type Session } from './session';
import { initUploads } from './uploads';
import Home from './screens/Home';
import GameView from './screens/GameView';

export default function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    connect()
      .then((s) => {
        setStore(s);
        setSession(loadSession(s));
        void initUploads(s);
      })
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);

  const update = (s: Session | null) => {
    if (store) saveSession(store, s);
    setSession(s);
    // Drop ?g= from the URL once we're in (or out of) a game.
    if (location.search) history.replaceState(null, '', location.pathname);
  };

  if (error) return <div className="center"><p className="error">Couldn't connect: {error}</p></div>;
  if (!store) return <div className="center"><div className="spinner" /></div>;

  return (
    <>
      {store.kind === 'local' && (
        <div className="banner">
          Local mode: each browser tab is a player on this device only. Add the Firebase settings to play across phones.
        </div>
      )}
      {session ? (
        <GameView store={store} session={session} onLeave={() => update(null)} />
      ) : (
        <Home store={store} onEnter={update} />
      )}
    </>
  );
}
