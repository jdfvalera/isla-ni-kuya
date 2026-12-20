import { useEffect, useState } from 'react';
import { connect, type Store } from './backend';
import { currentPlayer } from './game';
import { initUploads } from './uploads';
import { useUpdateAvailable } from './version';
import Home from './screens/Home';
import GameView from './screens/GameView';

export default function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  // undefined while checking, null when this phone isn't logged in as anyone.
  const [pid, setPid] = useState<string | null | undefined>(undefined);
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

  if (error) return <div className="center"><p className="error">Couldn't connect: {error}</p></div>;
  if (!store || pid === undefined) return <div className="center"><div className="spinner" /></div>;

  return (
    <>
      {updateAvailable && (
        <button className="update-banner" onClick={() => location.reload()}>
          🏝️ Kuya updated the app. <u>Tap to refresh.</u>
        </button>
      )}
      {store.kind === 'local' && (
        <div className="banner">
          Local mode: each browser tab is a separate phone, and data stays in this browser. Add the Firebase settings to play for real.
        </div>
      )}
      {pid ? <GameView store={store} pid={pid} onLogOut={() => setPid(null)} /> : <Home store={store} onEnter={setPid} />}
    </>
  );
}
