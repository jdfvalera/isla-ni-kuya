import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store, WithId } from '../backend';
import AudioToggles from '../AudioToggles';
import { DIFFICULTY_ODDS, KUYA_DROP_HOURS, KUYA_HOURS, SORRY_LINES } from '../quests';
import { play } from '../sounds';
import {
  completeQuest, endGame, ensureHand, GAME, isLate, logOut, needsDeal, nextDrop, paths, ranked, removePlayer, resetGame,
  skipWithSorry, startGame, undoEvent, weakest,
  type DoneEvent, type Game, type GameStatus, type Hand, type Media, type Player, type Quest,
} from '../game';
import {
  driveThumb, enqueue, gameFolderUrl, localPreview, MAX_BYTES, retry, uploadsEnabled, useUploads, type UploadState,
} from '../uploads';

interface Props { store: Store; pid: string; onLogOut: () => void }

export default function GameView({ store, pid, onLogOut }: Props) {
  const [game, setGame] = useState<Game | null | undefined>(undefined);
  const [players, setPlayers] = useState<WithId<Player>[]>([]);
  const [playersLoaded, setPlayersLoaded] = useState(false);
  const [events, setEvents] = useState<WithId<DoneEvent>[]>([]);
  const [hand, setHand] = useState<Hand | null>(null);

  useEffect(() => {
    const u1 = store.watchDoc<Game>(paths.game, setGame);
    const u2 = store.watchCollection<Player>(paths.players, (p) => { setPlayers(p); setPlayersLoaded(true); });
    const u3 = store.watchCollection<DoneEvent>(paths.events, (e) => setEvents(e.sort((a, b) => b.at - a.at)));
    const u4 = store.watchDoc<Hand>(paths.hand(pid), setHand);
    return () => { u1(); u2(); u3(); u4(); };
  }, [store, pid]);

  const me = players.find((p) => p.id === pid);
  const isAdmin = game?.adminPid === pid;
  const names = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.name])), [players]);
  // Points or feed left over from a test run while the island is closed: offer the reset again.
  const leftovers = !!game && (events.length > 0 || players.some((p) => p.score !== 0 || (p.sorries ?? 0) !== 0));

  // Deal my hand once the game is running, and Kuya's tasks when a drop time comes.
  const now = useNow(30_000);
  const dealing = useRef(false);
  useEffect(() => {
    if (game?.status !== 'playing' || !me || dealing.current || !needsDeal(hand, game, now)) return;
    dealing.current = true;
    ensureHand(store, pid, players, game).finally(() => (dealing.current = false));
  }, [game, me, hand, players, store, pid, now]);

  useGameSounds(game?.status, events, hand, pid, now);

  const leave = async () => {
    if (!confirm('Log out on this phone? You can log back in with your name and PIN.')) return;
    await logOut(store).catch(() => {});
    onLogOut();
  };

  if (game === undefined || !playersLoaded) return <div className="center"><div className="spinner" /></div>;
  if (game === null || !me) {
    return (
      <div className="center page">
        <p>Your player isn't on the island anymore.</p>
        <button className="primary" onClick={() => logOut(store).finally(onLogOut)}>Back</button>
      </div>
    );
  }

  return (
    <main className="page">
      <header className="topbar">
        <b className="brand">🏝️ Isla ni Kuya</b>
        <div className="row">
          <span className="me">{me.name} · <b>{me.score}</b> pts</span>
          <AudioToggles />
        </div>
      </header>

      {game.status === 'lobby' && <Lobby {...{ store, game, players, pid, isAdmin }} />}
      {game.status === 'playing' && <Play {...{ store, pid, game, players, me, hand, events, names, isAdmin, now }} />}
      {game.status === 'ended' && <Ended {...{ store, players, events, names, pid }} />}
      {isAdmin && (game.status !== 'lobby' || leftovers) && <ResetLink store={store} players={players} events={events} />}

      <button className="link block" onClick={leave}>Log out</button>
    </main>
  );
}

function Lobby({ store, game, players, pid, isAdmin }: {
  store: Store; game: Game; players: WithId<Player>[]; pid: string; isAdmin: boolean;
}) {
  const link = `${location.origin}${location.pathname}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (navigator.share) { navigator.share({ title: 'Isla ni Kuya', text: 'Sign up for Isla ni Kuya 🏝️', url: link }).catch(() => {}); return; }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <section>
      <div className="card center-text">
        <div className="logo">🏝️</div>
        <h2 className="lobby-title">Kuya opens the island when the trip starts.</h2>
        <p className="muted small">
          You'll get {game.settings.handSize} side quests at a time. Kuya also deals each of you a task at {dropTimes}
          every day, and you have {kuyaHours} to finish it. Skip anything you don't want, but every skip, or every
          Kuya's task you run out of time on, means a selfie video saying sorry to Kuya, and everyone sees it.
        </p>
        <button onClick={share}>{copied ? 'Link copied!' : 'Invite the others'}</button>
      </div>
      <h2>Island boys &amp; girls ({players.length})</h2>
      <Roster {...{ store, players, pid, isAdmin, adminPid: game.adminPid }} />
      {isAdmin && (
        <>
          <button className="primary" onClick={() => confirm('Open the island? Everyone gets their quests now.') && startGame(store)}>
            Open the island 🏝️
          </button>
          <p className="muted small center-text">You're the admin because you signed up first.</p>
        </>
      )}
    </section>
  );
}

/** Admin only: wipe a test run and go back to the lobby. */
function ResetLink({ store, players, events }: { store: Store; players: WithId<Player>[]; events: WithId<DoneEvent>[] }) {
  const [busy, setBusy] = useState(false);
  const reset = async () => {
    if (!confirm(
      'Reset the game? Everyone goes back to 0 points and 0 sorries, the feed is wiped, and the island closes '
      + 'until you open it again. Sign-ups and PINs stay. Photos already in Google Drive stay there.',
    )) return;
    setBusy(true);
    try {
      await resetGame(store, players, events.map((e) => e.id));
    } catch (e) {
      alert((e as { code?: string }).code === 'permission-denied'
        ? "Reset was blocked by Firebase. The rules there are out of date: paste firestore.rules into Firebase console → Firestore → Rules and tap Publish, then try again."
        : `Reset didn't finish: ${(e as Error).message}. Try again.`);
    }
    setBusy(false);
  };
  return <button className="link block danger-link" disabled={busy} onClick={reset}>{busy ? 'Resetting…' : 'Reset the game (after a test run)'}</button>;
}

function Roster({ store, players, pid, isAdmin, adminPid, scores = false }: {
  store: Store; players: WithId<Player>[]; pid: string; isAdmin: boolean; adminPid: string; scores?: boolean;
}) {
  const list = scores ? ranked(players) : [...players].sort((a, b) => a.joinedAt - b.joinedAt);
  const remove = (p: WithId<Player>) =>
    confirm(`Remove ${p.name}? They lose their points, and the name becomes free to sign up again.`) && removePlayer(store, p.id);
  return (
    <ol className={`list ${scores ? 'scores' : ''}`}>
      {list.map((p, i) => (
        <li key={p.id} className={scores && p.id === pid ? 'mine' : ''}>
          <span>
            {scores && <span className="rank">{i + 1}</span>}
            {p.name}
            {p.id === pid && <span className="tag">you</span>}
            {isAdmin && p.id === adminPid && <span className="tag">admin</span>}
          </span>
          <span className="row">
            {isAdmin && p.id !== pid && <button className="link" onClick={() => remove(p)}>remove</button>}
            {scores && !!p.sorries && <span className="sorries" title="Times they said sorry to Kuya">🙇 {p.sorries}</span>}
            {scores && <b>{p.score}</b>}
          </span>
        </li>
      ))}
    </ol>
  );
}

const seenKey = `sq:seen:${GAME}`;
const loadSeen = () => { try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; } };

function Play({ store, pid, game, players, me, hand, events, names, isAdmin, now }: {
  store: Store; pid: string; game: Game; players: WithId<Player>[]; me: WithId<Player>; hand: Hand | null;
  events: WithId<DoneEvent>[]; names: Record<string, string>; isAdmin: boolean; now: number;
}) {
  const [tab, setTab] = useState<'quests' | 'scores' | 'feed'>('quests');
  const [finishing, setFinishing] = useState<Quest | null>(null);
  const [skipping, setSkipping] = useState<Quest | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(loadSeen);
  // Kuya's tasks first, soonest deadline first; then the regular hand in dealt order.
  const cards = useMemo(() => [...(hand?.quests ?? [])].sort((a, b) =>
    (a.drop === undefined ? 1 : 0) - (b.drop === undefined ? 1 : 0) || (a.dueAt ?? 0) - (b.dueAt ?? 0)), [hand]);

  // Unread feed items: quests others finished since I last opened the feed.
  const unread = events.filter((e) => !e.undone && e.byPid !== pid && e.at > seen).length;
  useEffect(() => {
    if (tab !== 'feed' || events.length === 0) return;
    const latest = events[0].at;
    if (latest <= seen) return;
    setSeen(latest);
    try { localStorage.setItem(seenKey, String(latest)); } catch { /* ignore */ }
  }, [tab, events, seen]);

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
          <p className="next-drop">📺 Kuya's next task: <b>{dropLabel(nextDrop(now), now)}</b></p>
          <p className="muted small">
            Odds: {pct(1)} easy · {pct(2)} medium · {pct(3)} hard · Kuya's tasks: {kuyaHours} · Skipping costs a sorry video 🙇
          </p>
          {!hand && <div className="spinner" />}
          {cards.map((q) => {
            const hidden = q.secret && !revealed.has(q.key);
            const late = isLate(q, now);
            if (late) {
              return (
                <article key={q.key} className={`quest p${q.level ?? q.points} ${q.kind} late`}>
                  <div className="quest-head">
                    <span className="kind">⏰ Time's up</span>
                    <span className="pts">{q.points} pt{q.points > 1 ? 's' : ''}</span>
                  </div>
                  <p>{q.text}</p>
                  <div className="proof muted small">You ran out of time on this Kuya's task. Say sorry to Kuya on camera to clear it.</div>
                  <button className="primary" onClick={() => setSkipping(q)}>Say sorry to Kuya 🙇</button>
                </article>
              );
            }
            const left = q.dueAt ? q.dueAt - now : 0;
            return (
              <article key={q.key} className={`quest p${q.level ?? q.points} ${q.kind}${q.secret ? ' secret' : ''}`}>
                <div className="quest-head">
                  <span className="kind">{kindLabel(q)}</span>
                  <span className="pts">{q.points} pt{q.points > 1 ? 's' : ''}</span>
                </div>
                {q.dueAt && <div className={`due${left < 30 * 60_000 ? ' soon' : ''}`}>⏳ {timeLeft(left)} left</div>}
                <p className={hidden ? 'blur' : ''} onClick={() => q.secret && toggleReveal(q.key)}>{q.text}</p>
                {q.secret && (
                  <button className="link reveal" onClick={() => toggleReveal(q.key)}>
                    {hidden ? 'Tap to reveal (keep it secret!)' : 'Hide'}
                  </button>
                )}
                {q.secret && !hidden && (
                  <div className="proof muted small">🤫 Worth double. If anyone catches on before you're done, it doesn't count.</div>
                )}
                {q.proof && <div className="proof muted small">{q.proof === 'video' ? '🎥 Video proof' : '📷 Photo proof'}</div>}
                <div className="row">
                  <button className="primary" onClick={() => setFinishing(q)}>Quest done</button>
                  <button onClick={() => setSkipping(q)}>Skip</button>
                </div>
              </article>
            );
          })}
        </>
      )}

      {tab === 'scores' && <Roster scores {...{ store, players, pid, isAdmin, adminPid: game.adminPid }} />}
      {tab === 'feed' && (
        <>
          <FolderLink store={store} />
          <Feed {...{ events, names, canUndo: isAdmin, onUndo: (id) => undoEvent(store, id) }} />
        </>
      )}

      {isAdmin && (
        <button className="link block" onClick={() => confirm('End the game for everyone? This is for the last day of the trip.') && endGame(store)}>
          End the game
        </button>
      )}

      {finishing && (
        <DoneDialog
          quest={finishing}
          onCancel={() => setFinishing(null)}
          onClaim={async (files, caption) => {
            const media: Media[] = files.map((f) => ({ id: store.newId(), kind: isVideo(f) ? 'video' : 'image' }));
            const eventId = await completeQuest(store, pid, finishing.key, players, media, caption);
            play('done');
            await enqueue(files.map((file, i) => ({
              id: media[i].id, code: GAME, eventId, uid: store.uid, player: me.name, quest: finishing.text,
              points: finishing.points, file, name: file.name, type: file.type, size: file.size,
              createdAt: Date.now(), offset: 0,
            })));
            setFinishing(null);
          }}
        />
      )}

      {skipping && (
        <SorryDialog
          quest={skipping}
          late={isLate(skipping, now)}
          onCancel={() => setSkipping(null)}
          onSkip={async (video) => {
            const media: Media[] = video ? [{ id: store.newId(), kind: 'video' }] : [];
            const late = isLate(skipping);
            const eventId = await skipWithSorry(store, pid, skipping.key, players, media);
            play('sorry');
            if (video) {
              await enqueue([{
                id: media[0].id, code: GAME, eventId, uid: store.uid, player: me.name,
                quest: `Sorry Kuya – ${late ? 'ran out of time on' : 'skipped'} ${skipping.secret ? 'a secret task' : skipping.text}`,
                points: 0,
                file: video, name: video.name, type: video.type, size: video.size, createdAt: Date.now(), offset: 0,
              }]);
            }
            setSkipping(null);
          }}
        />
      )}
    </section>
  );
}

const pct = (p: 1 | 2 | 3) => `${Math.round(DIFFICULTY_ODDS[p] * 100)}%`;
const kuyaHours = `${KUYA_HOURS[1]}h easy, ${KUYA_HOURS[2]}h medium, ${KUYA_HOURS[3]}h hard`;
const hourLabel = (h: number) => (h === 12 ? '12 NN' : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`);
const dropTimes = KUYA_DROP_HOURS.map(hourLabel).join(', ').replace(/, ([^,]*)$/, ' and $1');

/** "3:00 PM" today, or "tomorrow 10:00 AM", in Manila time. */
function dropLabel(t: number, now: number) {
  const opts = { timeZone: 'Asia/Manila' } as const;
  const time = new Date(t).toLocaleTimeString('en-US', { ...opts, hour: 'numeric', minute: '2-digit' });
  const day = (x: number) => new Date(x).toLocaleDateString('en-US', opts);
  return day(t) === day(now) ? time : `tomorrow ${time}`;
}

/**
 * Sounds for things that happen while the app is open: the island opening or closing, Kuya
 * dealing a task, a Kuya's task running out of time, and other people's posts.
 */
function useGameSounds(status: GameStatus | undefined, events: WithId<DoneEvent>[], hand: Hand | null, pid: string, now: number) {
  const since = useRef(Date.now());
  const last = useRef<{ status?: GameStatus; events: Set<string>; cards?: Set<string>; late: Set<string> }>(
    { events: new Set(), late: new Set() });

  useEffect(() => {
    const p = last.current;
    if (p.status && status && status !== p.status && status !== 'lobby') play('fanfare');
    p.status = status;
  }, [status]);

  useEffect(() => {
    const p = last.current;
    const fresh = events.filter((e) => !p.events.has(e.id) && e.byPid !== pid && e.at > since.current);
    events.forEach((e) => p.events.add(e.id));
    if (fresh.some((e) => e.skipped)) play('sorry');
    else if (fresh.length > 0) play('feed');
  }, [events, pid]);

  useEffect(() => {
    if (!hand) return;
    const p = last.current;
    const late = hand.quests.filter((q) => isLate(q, now)).map((q) => q.key);
    if (p.cards) {
      const dealt = hand.quests.filter((q) => q.drop !== undefined && !p.cards!.has(q.key));
      const runOut = late.filter((k) => p.cards!.has(k) && !p.late.has(k));
      if (dealt.some((q) => !isLate(q, now))) play('kuya');
      else if (runOut.length > 0 || dealt.length > 0) play('late');
    }
    p.cards = new Set(hand.quests.map((q) => q.key));
    p.late = new Set(late);
  }, [hand, now]);
}

/** The current time, refreshed every `ms`, for countdowns. */
function useNow(ms: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, ms);
    // Phones freeze timers in the background, so catch up as soon as the app is back.
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [ms]);
  return now;
}

function timeLeft(ms: number) {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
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

const randomLine = (not?: string) => {
  const lines = SORRY_LINES.filter((l) => l !== not);
  return lines[Math.floor(Math.random() * lines.length)];
};

/** Skipping costs a selfie video saying sorry to Kuya. It goes on the feed and into Drive. */
function SorryDialog({ quest, late, onCancel, onSkip }: {
  quest: Quest; late: boolean; onCancel: () => void; onSkip: (video: File | null) => Promise<void>;
}) {
  const [line, setLine] = useState(() => randomLine());
  const [video, setVideo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = useMemo(() => (video ? URL.createObjectURL(video) : null), [video]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const pick = (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (f.size > MAX_BYTES) { setError(`That video is over ${mb(MAX_BYTES)}. Keep it short.`); return; }
    setError(null);
    setVideo(f);
  };

  const needsVideo = uploadsEnabled && !video;
  const skip = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSkip(video);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={busy ? undefined : onCancel}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{late ? "Time's up ⏰" : 'Say sorry to Kuya 🙇'}</h3>
        <p className="muted small">
          {late ? 'Ran out of time on' : 'Skipping'}: {quest.secret ? 'your secret task' : quest.text}
        </p>
        <p>
          {uploadsEnabled
            ? 'Record a selfie video saying sorry to Kuya, with feeling. It goes on the feed for everyone to see.'
            : 'Say sorry to Kuya out loud, in front of the group, with feeling.'}
        </p>
        <blockquote className="sorry-line">“{line}”</blockquote>
        <button className="link" onClick={() => setLine(randomLine(line))}>Another line</button>

        {uploadsEnabled && (
          <div className="thumbs">
            {video && url ? (
              <div className="thumb">
                <video src={`${url}#t=0.1`} muted playsInline preload="metadata" />
                <button className="remove" aria-label="Remove" onClick={() => setVideo(null)}>×</button>
              </div>
            ) : (
              <label className="thumb add">
                <input type="file" accept="video/*" capture="user" hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
                <span>🎥<br />Record</span>
              </label>
            )}
          </div>
        )}

        {error && <p className="error">{error}</p>}
        <div className="row">
          <button onClick={onCancel} disabled={busy}>{late ? 'Later' : "I'll do it"}</button>
          <button className="primary" disabled={needsVideo || busy} onClick={skip}>
            {busy ? 'Sending…' : needsVideo ? 'Record first' : late ? 'Clear it' : 'Skip it'}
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

function FolderLink({ store }: { store: Store }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!uploadsEnabled) return;
    let live = true;
    gameFolderUrl(store, GAME).then((u) => live && setUrl(u)).catch(() => {});
    return () => { live = false; };
  }, [store]);
  if (!url) return null;
  return <a className="folder-link" href={url} target="_blank" rel="noreferrer">📁 Open the shared Drive folder</a>;
}

function Feed({ events, names, canUndo, onUndo }: {
  events: WithId<DoneEvent>[]; names: Record<string, string>; canUndo: boolean; onUndo: (id: string) => void;
}) {
  const uploads = useUploads();
  if (events.length === 0) return <p className="muted center-text">No quests done yet. Go explore!</p>;
  return (
    <ul className="feed">
      {events.map((e) => (
        <li key={e.id} className={`card ${e.undone ? 'undone' : ''}${e.skipped ? ' sorry' : ''}`}>
          {e.skipped ? (
            <>
              <div className="row between">
                <span><b>{names[e.byPid] ?? '?'}</b> <span className="muted small">🙇 said sorry to Kuya</span></span>
              </div>
              <p className="feed-text">{e.late ? '⏰ Ran out of time on' : 'Skipped'} {e.text}</p>
            </>
          ) : (
            <>
              <div className="row between">
                <span><b>{names[e.byPid] ?? '?'}</b> <span className="muted small">{kindLabel(e)}{e.secret ? ' revealed' : ''}</span></span>
                <span className="pts-inline">+{e.points}</span>
              </div>
              <p className="feed-text">{e.text}</p>
            </>
          )}
          {e.caption && <p className="caption">“{e.caption}”</p>}
          {e.media.length > 0 && (
            <div className="thumbs">
              {e.media.map((m) => <MediaTile key={m.id} media={m} upload={uploads[m.id]} />)}
            </div>
          )}
          <div className="row between">
            <span className="muted small">{timeAgo(e.at)}</span>
            {canUndo && !e.undone && !e.skipped && (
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

function Ended({ store, players, events, names, pid }: {
  store: Store; players: WithId<Player>[]; events: WithId<DoneEvent>[]; names: Record<string, string>; pid: string;
}) {
  const top = ranked(players)[0];
  const weak = weakest(players);
  const done = events.filter((e) => !e.undone && !e.skipped).length;
  return (
    <section>
      <div className="card center-text">
        <div className="logo">🏆</div>
        <h2 className="winner">{top ? `${top.name} wins Isla ni Kuya!` : 'Game over'}</h2>
        <p className="muted small">{done} quest{done === 1 ? '' : 's'} done on the island</p>
        {weak && (
          <p className="award">
            🙇 Pinakamahinang nilalang: <b>{weak.name}</b> ({weak.sorries} sorr{weak.sorries === 1 ? 'y' : 'ies'} to Kuya)
          </p>
        )}
      </div>
      <UploadBar />
      <FolderLink store={store} />
      <h2>Final scores</h2>
      <Roster scores {...{ store, players, pid, isAdmin: false, adminPid: '' }} />
      <h2>Every quest</h2>
      <Feed events={events} names={names} canUndo={false} onUndo={() => {}} />
    </section>
  );
}
