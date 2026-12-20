import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store, WithId } from '../backend';
import { DIFFICULTY_ODDS } from '../quests';
import {
  completeQuest, endGame, ensureHand, kickPlayer, paths, ranked, skipQuest, startGame, undoEvent,
  type DoneEvent, type Game, type Hand, type Media, type Player, type Quest,
} from '../game';
import {
  driveThumb, enqueue, gameFolderUrl, localPreview, MAX_BYTES, retry, uploadsEnabled, useUploads, type UploadState,
} from '../uploads';
import type { Session } from '../session';

interface Props { store: Store; session: Session; onLeave: () => void }

export default function GameView({ store, session, onLeave }: Props) {
  const { code } = session;
  const [game, setGame] = useState<Game | null | undefined>(undefined);
  const [players, setPlayers] = useState<WithId<Player>[]>([]);
  const [playersLoaded, setPlayersLoaded] = useState(false);
  const [events, setEvents] = useState<WithId<DoneEvent>[]>([]);
  const [hand, setHand] = useState<Hand | null>(null);

  useEffect(() => {
    const u1 = store.watchDoc<Game>(paths.gamePath(code), setGame);
    const u2 = store.watchCollection<Player>(`games/${code}/players`, (p) => { setPlayers(p); setPlayersLoaded(true); });
    const u3 = store.watchCollection<DoneEvent>(`games/${code}/events`, (e) => setEvents(e.sort((a, b) => b.at - a.at)));
    const u4 = store.watchDoc<Hand>(paths.handPath(code, store.uid), setHand);
    return () => { u1(); u2(); u3(); u4(); };
  }, [store, code]);

  const me = players.find((p) => p.id === store.uid);
  const isHost = game?.hostUid === store.uid;
  const names = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.name])), [players]);

  // Deal my hand once the game is running.
  const dealing = useRef(false);
  useEffect(() => {
    if (game?.status !== 'playing' || !me || dealing.current) return;
    if (hand && hand.quests.length >= game.settings.handSize) return;
    dealing.current = true;
    ensureHand(store, code, players, game.settings.handSize).finally(() => (dealing.current = false));
  }, [game?.status, game?.settings.handSize, me, hand, players, store, code]);

  if (game === undefined || !playersLoaded) return <div className="center"><div className="spinner" /></div>;
  if (game === null || !me) {
    return (
      <div className="center page">
        <p>{game === null ? `Game ${code} doesn't exist anymore.` : `You're not in game ${code}.`}</p>
        <button className="primary" onClick={onLeave}>Back</button>
      </div>
    );
  }

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <span className="muted">Game</span> <b className="code">{code}</b>
        </div>
        <div className="me">{me.name} · <b>{me.score}</b> pts</div>
      </header>

      {game.status === 'lobby' && <Lobby {...{ store, code, game, players, isHost, onLeave }} />}
      {game.status === 'playing' && <Play {...{ store, code, game, players, me, hand, events, names, isHost }} />}
      {game.status === 'ended' && <Ended {...{ store, code, game, players, events, names, onLeave }} />}
    </main>
  );
}

function Lobby({ store, code, game, players, isHost, onLeave }: {
  store: Store; code: string; game: Game; players: WithId<Player>[]; isHost: boolean; onLeave: () => void;
}) {
  const link = `${location.origin}${location.pathname}?g=${code}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (navigator.share) { navigator.share({ title: 'Join us on Isla ni Kuya', url: link }).catch(() => {}); return; }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const s = game.settings;
  return (
    <section>
      <div className="card center-text">
        <p className="muted">Tell everyone to join with code</p>
        <div className="big-code">{code}</div>
        <button onClick={share}>{copied ? 'Link copied!' : 'Share invite link'}</button>
        <p className="muted small">
          {s.handSize} quests each · {s.targetScore ? `first to ${s.targetScore} points` : 'no point limit'} · {s.skips} skips
        </p>
      </div>
      {isHost && !uploadsEnabled && (
        <p className="note small">Photo and video uploads aren't set up yet, so quests can be claimed without proof.</p>
      )}
      <h2>Island boys &amp; girls ({players.length})</h2>
      <ul className="list">
        {[...players].sort((a, b) => a.joinedAt - b.joinedAt).map((p) => (
          <li key={p.id}>
            <span>{p.name}{p.id === game.hostUid && <span className="tag">host</span>}{p.id === store.uid && <span className="tag">you</span>}</span>
            {isHost && p.id !== store.uid && <button className="link" onClick={() => kickPlayer(store, code, p.id)}>remove</button>}
          </li>
        ))}
      </ul>
      {isHost ? (
        <button className="primary" disabled={players.length < 2} onClick={() => startGame(store, code)}>
          {players.length < 2 ? 'Waiting for more islanders…' : 'Start the game'}
        </button>
      ) : (
        <p className="center-text muted">Waiting for the host to start…</p>
      )}
      <button className="link block" onClick={onLeave}>Leave</button>
    </section>
  );
}

const seenKey = (code: string) => `sq:seen:${code}`;
const loadSeen = (code: string) => { try { return Number(localStorage.getItem(seenKey(code))) || 0; } catch { return 0; } };

function Play({ store, code, game, players, me, hand, events, names, isHost }: {
  store: Store; code: string; game: Game; players: WithId<Player>[]; me: WithId<Player>; hand: Hand | null;
  events: WithId<DoneEvent>[]; names: Record<string, string>; isHost: boolean;
}) {
  const [tab, setTab] = useState<'quests' | 'scores' | 'feed'>('quests');
  const [finishing, setFinishing] = useState<Quest | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(() => loadSeen(code));

  // Unread feed items: quests others finished since I last opened the feed.
  const unread = events.filter((e) => !e.undone && e.byUid !== me.id && e.at > seen).length;
  useEffect(() => {
    if (tab !== 'feed' || events.length === 0) return;
    const latest = events[0].at;
    if (latest <= seen) return;
    setSeen(latest);
    try { localStorage.setItem(seenKey(code), String(latest)); } catch { /* ignore */ }
  }, [tab, events, seen, code]);

  const skip = async (q: Quest) => {
    if (!confirm(`Skip this quest? You have ${me.skipsLeft} skip${me.skipsLeft === 1 ? '' : 's'} left.`)) return;
    try { await skipQuest(store, code, q.key, players); } catch (e) { setError((e as Error).message); }
  };

  const toggleReveal = (key: string) => {
    const next = new Set(revealed);
    if (next.has(key)) next.delete(key); else next.add(key);
    setRevealed(next);
  };

  return (
    <section>
      <div className="tabs">
        <button className={tab === 'quests' ? 'active' : ''} onClick={() => setTab('quests')}>Quests</button>
        <button className={tab === 'scores' ? 'active' : ''} onClick={() => setTab('scores')}>Scores</button>
        <button className={tab === 'feed' ? 'active' : ''} onClick={() => setTab('feed')}>Feed {unread > 0 && <span className="badge">{unread}</span>}</button>
      </div>
      {error && <p className="error" onClick={() => setError(null)}>{error}</p>}
      <UploadBar />

      {tab === 'quests' && (
        <>
          <p className="muted small">
            {me.skipsLeft} skip{me.skipsLeft === 1 ? '' : 's'} left{game.settings.targetScore ? ` · first to ${game.settings.targetScore} wins` : ''}
            <br />Odds: {pct(1)} easy · {pct(2)} medium · {pct(3)} hard
          </p>
          {!hand && <div className="spinner" />}
          {hand?.quests.map((q) => {
            const hidden = q.secret && !revealed.has(q.key);
            return (
              <article key={q.key} className={`quest p${q.points} ${q.kind}${q.secret ? ' secret' : ''}`}>
                <div className="quest-head">
                  <span className="kind">{kindLabel(q)}</span>
                  <span className="pts">{q.points} pt{q.points > 1 ? 's' : ''}</span>
                </div>
                <p className={hidden ? 'blur' : ''} onClick={() => q.secret && toggleReveal(q.key)}>{q.text}</p>
                {q.secret && (
                  <button className="link reveal" onClick={() => toggleReveal(q.key)}>
                    {hidden ? 'Tap to reveal (keep it secret!)' : 'Hide'}
                  </button>
                )}
                {q.proof && <div className="proof muted small">{q.proof === 'video' ? '🎥 Video proof' : '📷 Photo proof'}</div>}
                <div className="row">
                  <button className="primary" onClick={() => setFinishing(q)}>Quest done</button>
                  <button disabled={me.skipsLeft <= 0} onClick={() => skip(q)}>Skip</button>
                </div>
              </article>
            );
          })}
        </>
      )}

      {tab === 'scores' && <Scores players={players} me={me.id} />}
      {tab === 'feed' && (
        <>
          <FolderLink store={store} code={code} />
          <Feed {...{ events, names, canUndo: isHost, onUndo: (id) => undoEvent(store, code, id) }} />
        </>
      )}

      {isHost && (
        <button className="link block" onClick={() => confirm('End the game for everyone?') && endGame(store, code)}>
          End game
        </button>
      )}

      {finishing && (
        <DoneDialog
          quest={finishing}
          onCancel={() => setFinishing(null)}
          onClaim={async (files, caption) => {
            const media: Media[] = files.map((f) => ({ id: store.newId(), kind: isVideo(f) ? 'video' : 'image' }));
            const { eventId } = await completeQuest(store, code, finishing.key, players, media, caption);
            await enqueue(files.map((file, i) => ({
              id: media[i].id, code, eventId, uid: store.uid, player: me.name, quest: finishing.text,
              points: finishing.points, file, name: file.name, type: file.type, size: file.size,
              createdAt: Date.now(), offset: 0,
            })));
            setFinishing(null);
          }}
        />
      )}
    </section>
  );
}

const pct = (p: 1 | 2 | 3) => `${Math.round(DIFFICULTY_ODDS[p] * 100)}%`;
const kindLabel = (q: { kind: string; secret?: boolean }) =>
  q.secret ? '🤫 Secret task' : q.kind === 'kuya' ? "📺 Kuya's task" : '🗺️ Side quest';
const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name);
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

function DoneDialog({ quest, onCancel, onClaim }: {
  quest: Quest; onCancel: () => void; onClaim: (files: File[], caption: string) => Promise<void>;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])];
    const tooBig = picked.filter((f) => f.size > MAX_BYTES);
    if (tooBig.length) setError(`${tooBig.map((f) => f.name).join(', ')} is over ${mb(MAX_BYTES)}. Trim it and try again.`);
    setFiles([...files, ...picked.filter((f) => f.size <= MAX_BYTES)].slice(0, 10));
  };

  const needsProof = uploadsEnabled && files.length === 0;
  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      await onClaim(files, caption.trim().slice(0, 140));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={busy ? undefined : onCancel}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Quest done? 🎉</h3>
        <p className="muted">{quest.text}</p>

        {uploadsEnabled ? (
          <>
            <div className="thumbs">
              {files.map((f, i) => (
                <div key={urls[i]} className="thumb">
                  {isVideo(f) ? <video src={`${urls[i]}#t=0.1`} muted playsInline preload="metadata" /> : <img src={urls[i]} alt="" />}
                  <button className="remove" aria-label="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
              <label className="thumb add">
                <input type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
                <span>＋<br />{quest.proof === 'video' ? 'Video' : 'Photo / video'}</span>
              </label>
            </div>
            <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional)" maxLength={140} />
            {files.length > 0 && (
              <p className="muted small">It uploads to the shared Drive folder after you claim. Keep the app open until it's done.</p>
            )}
          </>
        ) : (
          <p className="note small">Uploads aren't set up yet, so this is on the honor system.</p>
        )}

        {error && <p className="error">{error}</p>}
        <div className="row">
          <button onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="primary" disabled={needsProof || busy} onClick={claim}>
            {busy ? 'Claiming…' : needsProof ? 'Add proof first' : `Claim ${quest.points} pt${quest.points > 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Progress for this phone's uploads, with a retry when one stalls. */
function UploadBar() {
  const uploads = useUploads();
  const active = Object.entries(uploads).filter(([, u]) => u.status !== 'done');
  if (active.length === 0) return null;
  const sent = active.reduce((s, [, u]) => s + u.sent, 0);
  const size = active.reduce((s, [, u]) => s + u.size, 0);
  const paused = active.filter(([, u]) => u.status === 'paused');
  return (
    <div className="upload-bar">
      <div className="row between">
        <span>
          {paused.length === active.length ? '⏸ Upload paused' : `⬆️ Uploading ${active.length} file${active.length > 1 ? 's' : ''}`}
          <span className="muted"> · {mb(sent)} of {mb(size)}</span>
        </span>
        {paused.length > 0 && <button className="link" onClick={() => paused.forEach(([id]) => retry(id))}>Retry</button>}
      </div>
      <div className="progress"><div style={{ width: `${size ? (sent / size) * 100 : 0}%` }} /></div>
      {paused[0] && <p className="small error">{paused[0][1].error}</p>}
      {paused.length < active.length && <p className="small muted">Keep the app open until this finishes.</p>}
    </div>
  );
}

function FolderLink({ store, code }: { store: Store; code: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!uploadsEnabled) return;
    let live = true;
    gameFolderUrl(store, code).then((u) => live && setUrl(u)).catch(() => {});
    return () => { live = false; };
  }, [store, code]);
  if (!url) return null;
  return <a className="folder-link" href={url} target="_blank" rel="noreferrer">📁 Open the shared Drive folder</a>;
}

function Scores({ players, me }: { players: WithId<Player>[]; me: string }) {
  return (
    <ol className="list scores">
      {ranked(players).map((p, i) => (
        <li key={p.id} className={p.id === me ? 'mine' : ''}>
          <span><span className="rank">{i + 1}</span>{p.name}</span>
          <b>{p.score}</b>
        </li>
      ))}
    </ol>
  );
}

function Feed({ events, names, canUndo, onUndo }: {
  events: WithId<DoneEvent>[]; names: Record<string, string>; canUndo: boolean; onUndo: (id: string) => void;
}) {
  const uploads = useUploads();
  if (events.length === 0) return <p className="muted center-text">No quests done yet. Go explore!</p>;
  return (
    <ul className="feed">
      {events.map((e) => (
        <li key={e.id} className={`card ${e.undone ? 'undone' : ''}`}>
          <div className="row between">
            <span><b>{names[e.byUid] ?? '?'}</b> <span className="muted small">{kindLabel(e)}{e.secret ? ' revealed' : ''}</span></span>
            <span className="pts-inline">+{e.points}</span>
          </div>
          <p className="feed-text">{e.text}</p>
          {e.caption && <p className="caption">“{e.caption}”</p>}
          {e.media.length > 0 && (
            <div className="thumbs">
              {e.media.map((m) => <MediaTile key={m.id} media={m} upload={uploads[m.id]} />)}
            </div>
          )}
          <div className="row between">
            <span className="muted small">{timeAgo(e.at)}</span>
            {canUndo && !e.undone && (
              <button className="link" onClick={() => confirm('Void this quest and take the points back?') && onUndo(e.id)}>void</button>
            )}
            {e.undone && <span className="tag">voided</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function MediaTile({ media, upload }: { media: Media; upload?: UploadState }) {
  const [broken, setBroken] = useState(false);
  const video = media.kind === 'video';
  if (media.fileId && media.url) {
    return (
      <a className="thumb" href={media.url} target="_blank" rel="noreferrer">
        {broken ? <span className="thumb-fallback">{video ? '🎥' : '📷'}<br />Open</span>
          : <img src={driveThumb(media.fileId)} alt="" loading="lazy" onError={() => setBroken(true)} />}
        {video && !broken && <span className="play">▶</span>}
      </a>
    );
  }
  // Not in Drive yet: show this phone's local copy, or a placeholder for other people's.
  const local = localPreview(media.id);
  const pctDone = upload && upload.size ? Math.round((upload.sent / upload.size) * 100) : 0;
  return (
    <div className="thumb pending">
      {local && (video ? <video src={`${local}#t=0.1`} muted playsInline preload="metadata" /> : <img src={local} alt="" />)}
      <span className="thumb-status">
        {upload?.status === 'paused' ? '⏸' : local ? `${pctDone}%` : video ? '🎥 uploading…' : '📷 uploading…'}
      </span>
    </div>
  );
}

function timeAgo(at: number) {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

function Ended({ store, code, game, players, events, names, onLeave }: {
  store: Store; code: string; game: Game; players: WithId<Player>[]; events: WithId<DoneEvent>[];
  names: Record<string, string>; onLeave: () => void;
}) {
  const top = ranked(players)[0];
  const winner = game.winnerUid ? names[game.winnerUid] : top?.name;
  const done = events.filter((e) => !e.undone).length;
  return (
    <section>
      <div className="card center-text">
        <div className="logo">🏆</div>
        <h2 className="winner">{winner ? `${winner} wins!` : 'Game over'}</h2>
        <p className="muted small">{done} quest{done === 1 ? '' : 's'} done</p>
      </div>
      <UploadBar />
      <FolderLink store={store} code={code} />
      <h2>Final scores</h2>
      <Scores players={players} me="" />
      <h2>Every quest</h2>
      <Feed events={events} names={names} canUndo={false} onUndo={() => {}} />
      <button className="primary" onClick={onLeave}>New game</button>
    </section>
  );
}
