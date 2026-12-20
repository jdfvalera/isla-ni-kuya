import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store, WithId } from '../backend';
import AudioToggles from '../AudioToggles';
import { DIFFICULTY_ODDS, KUYA_DROP_HOURS, KUYA_HOURS, SORRY_LINES } from '../quests';
import { play } from '../sounds';
import {
  backfire, breakCurse, castBarang, completeQuest, endGame, ensureHand, GAME, giveDoll, isLate, logOut, needsDeal,
  nextDrop, paths, ranked, removePlayer, resetGame, skipWithSorry, sorryForCurse, startGame, undoEvent, weakest,
  type Curse, type Doll, type DoneEvent, type Game, type GameStatus, type Hand, type Media, type Player, type Quest,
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
  const [doll, setDoll] = useState<Doll | null | undefined>(undefined);
  const [curses, setCurses] = useState<WithId<Curse>[]>([]);

  useEffect(() => {
    const u1 = store.watchDoc<Game>(paths.game, setGame);
    const u2 = store.watchCollection<Player>(paths.players, (p) => { setPlayers(p); setPlayersLoaded(true); });
    const u3 = store.watchCollection<DoneEvent>(paths.events, (e) => setEvents(e.sort((a, b) => b.at - a.at)));
    const u4 = store.watchDoc<Hand>(paths.hand(pid), setHand);
    const u5 = store.watchDoc<Doll>(paths.doll, setDoll);
    const u6 = store.watchCollection<Curse>(paths.curses, (c) => setCurses(c.sort((a, b) => b.at - a.at)));
    return () => { u1(); u2(); u3(); u4(); u5(); u6(); };
  }, [store, pid]);

  const me = players.find((p) => p.id === pid);
  const isAdmin = game?.adminPid === pid;
  const names = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p.name])), [players]);
  // Points or feed left over from a test run while the island is closed: offer the reset again.
  const leftovers = !!game && (events.length > 0 || curses.length > 0 || !!doll
    || players.some((p) => p.score !== 0 || (p.sorries ?? 0) !== 0));

  // Deal my hand once the game is running, and Kuya's tasks when a drop time comes.
  const now = useNow(30_000);
  const dealing = useRef(false);
  useEffect(() => {
    if (game?.status !== 'playing' || !me || dealing.current || !needsDeal(hand, game, now)) return;
    dealing.current = true;
    ensureHand(store, pid, players, game).finally(() => (dealing.current = false));
  }, [game, me, hand, players, store, pid, now]);

  // Barang: the admin's app hands out the voodoo doll when the island opens, and any app passes it on
  // when the holder has kept it too long.
  const barangBusy = useRef(false);
  useEffect(() => {
    if (game?.status !== 'playing' || doll === undefined || barangBusy.current) return;
    const job = doll === null ? (isAdmin ? giveDoll(store, players) : null)
      : now >= doll.dueAt ? backfire(store, players) : null;
    if (!job) return;
    barangBusy.current = true;
    job.catch(() => {}).finally(() => (barangBusy.current = false));
  }, [game?.status, doll, isAdmin, players, store, now]);

  useGameSounds(game?.status, events, hand, curses, pid, now);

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
      {game.status === 'playing' && (
        <Play {...{ store, pid, game, players, me, hand, events, names, isAdmin, now, doll: doll ?? null, curses }} />
      )}
      {game.status === 'ended' && <Ended {...{ store, players, events, curses, names, pid }} />}
      {isAdmin && (game.status !== 'lobby' || leftovers) && <ResetLink {...{ store, players, events, curses }} />}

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
          Kuya's task you run out of time on, means a selfie video saying sorry to Kuya, and everyone sees it. And
          watch out for the voodoo doll 🪆: whoever has it can put a barang on you.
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
function ResetLink({ store, players, events, curses }: {
  store: Store; players: WithId<Player>[]; events: WithId<DoneEvent>[]; curses: WithId<Curse>[];
}) {
  const [busy, setBusy] = useState(false);
  const reset = async () => {
    if (!confirm(
      'Reset the game? Everyone goes back to 0 points and 0 sorries, the feed, voodoo doll and curses are wiped, and the island closes '
      + 'until you open it again. Sign-ups and PINs stay. Photos already in Google Drive stay there.',
    )) return;
    setBusy(true);
    try {
      await resetGame(store, players, events.map((e) => e.id), curses.map((c) => c.id));
    } catch (e) {
      alert((e as { code?: string }).code === 'permission-denied'
        ? "Reset was blocked by Firebase. The rules there are out of date: paste firestore.rules into Firebase console → Firestore → Rules and tap Publish, then try again."
        : `Reset didn't finish: ${(e as Error).message}. Try again.`);
    }
    setBusy(false);
  };
  return <button className="link block danger-link" disabled={busy} onClick={reset}>{busy ? 'Resetting…' : 'Reset the game (after a test run)'}</button>;
}

function Roster({ store, players, pid, isAdmin, adminPid, scores = false, doll = null, curses = [] }: {
  store: Store; players: WithId<Player>[]; pid: string; isAdmin: boolean; adminPid: string; scores?: boolean;
  doll?: Doll | null; curses?: WithId<Curse>[];
}) {
  const cursed = new Set(curses.filter((c) => c.status === 'active').map((c) => c.target));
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
            {doll?.holder === p.id && <span title="Has the voodoo doll"> 🪆</span>}
            {cursed.has(p.id) && <span title="Under a barang"> 🪲</span>}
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

function Play({ store, pid, game, players, me, hand, events, names, isAdmin, now, doll, curses }: {
  store: Store; pid: string; game: Game; players: WithId<Player>[]; me: WithId<Player>; hand: Hand | null;
  events: WithId<DoneEvent>[]; names: Record<string, string>; isAdmin: boolean; now: number;
  doll: Doll | null; curses: WithId<Curse>[];
}) {
  const [breaking, setBreaking] = useState<WithId<Curse> | null>(null);
  const [owing, setOwing] = useState<WithId<Curse> | null>(null);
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
  const unread = events.filter((e) => !e.undone && e.byPid !== pid && e.at > seen).length
    + curses.filter((c) => c.by !== pid && c.at > seen).length;
  useEffect(() => {
    const latest = Math.max(events[0]?.at ?? 0, curses[0]?.at ?? 0);
    if (tab !== 'feed' || latest === 0) return;
    if (latest <= seen) return;
    setSeen(latest);
    try { localStorage.setItem(seenKey, String(latest)); } catch { /* ignore */ }
  }, [tab, events, curses, seen]);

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
          <BarangPanel {...{ store, pid, doll, curses, players, names, now }} onBreak={setBreaking} onSorry={setOwing} />
          <p className="next-drop">📺 Kuya's next task: <b>{clockLabel(nextDrop(now), now)}</b></p>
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

      {tab === 'scores' && <Roster scores {...{ store, players, pid, isAdmin, adminPid: game.adminPid, doll, curses }} />}
      {tab === 'feed' && (
        <>
          <FolderLink store={store} />
          <Feed {...{ events, curses, names, canUndo: isAdmin, onUndo: (id) => undoEvent(store, id) }} />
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

      {breaking && (
        <DoneDialog
          barang
          quest={{ key: breaking.id, templateId: '', text: breaking.ritual, points: 0, kind: 'kuya', proof: 'video' }}
          onCancel={() => setBreaking(null)}
          onClaim={async (files, caption) => {
            const media: Media[] = files.map((f) => ({ id: store.newId(), kind: isVideo(f) ? 'video' : 'image' }));
            const eventId = await breakCurse(store, pid, breaking.id, media, caption);
            play('done');
            await enqueue(files.map((file, i) => ({
              id: media[i].id, code: GAME, eventId, uid: store.uid, player: me.name,
              quest: `Broke the barang – ${breaking.ritual}`, points: 0, file, name: file.name, type: file.type,
              size: file.size, createdAt: Date.now(), offset: 0,
            })));
            setBreaking(null);
          }}
        />
      )}

      {owing && (
        <SorryDialog
          barang
          quest={{ key: owing.id, templateId: '', text: owing.ritual, points: 0, kind: 'kuya' }}
          late={now > owing.dueAt}
          onCancel={() => setOwing(null)}
          onSkip={async (video) => {
            const media: Media[] = video ? [{ id: store.newId(), kind: 'video' }] : [];
            const eventId = await sorryForCurse(store, pid, owing.id, media);
            play('sorry');
            if (video) {
              await enqueue([{
                id: media[0].id, code: GAME, eventId, uid: store.uid, player: me.name,
                quest: "Sorry Kuya – didn't break the barang", points: 0,
                file: video, name: video.name, type: video.type, size: video.size, createdAt: Date.now(), offset: 0,
              }]);
            }
            setOwing(null);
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
function clockLabel(t: number, now: number) {
  const opts = { timeZone: 'Asia/Manila' } as const;
  const time = new Date(t).toLocaleTimeString('en-US', { ...opts, hour: 'numeric', minute: '2-digit' });
  const day = (x: number) => new Date(x).toLocaleDateString('en-US', opts);
  return day(t) === day(now) ? time : `tomorrow ${time}`;
}

/**
 * Sounds for things that happen while the app is open: the island opening or closing, Kuya
 * dealing a task, a Kuya's task running out of time, and other people's posts.
 */
function useGameSounds(
  status: GameStatus | undefined, events: WithId<DoneEvent>[], hand: Hand | null, curses: WithId<Curse>[],
  pid: string, now: number,
) {
  const since = useRef(Date.now());
  const last = useRef<{ status?: GameStatus; events: Set<string>; curses: Set<string>; cards?: Set<string>; late: Set<string> }>(
    { events: new Set(), curses: new Set(), late: new Set() });

  useEffect(() => {
    const p = last.current;
    const fresh = curses.filter((c) => !p.curses.has(c.id) && c.at > since.current);
    curses.forEach((c) => p.curses.add(c.id));
    if (fresh.length > 0) play('barang');
  }, [curses]);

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

function DoneDialog({ quest, barang = false, onCancel, onClaim }: {
  quest: Quest; barang?: boolean; onCancel: () => void; onClaim: (files: File[], caption: string) => Promise<void>;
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
        <h3>{barang ? 'Break the barang 🪲' : 'Quest done? 🎉'}</h3>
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
            {busy ? 'Sending…' : needsProof ? 'Add proof first' : barang ? 'Break it'
              : `Claim ${quest.points} pt${quest.points > 1 ? 's' : ''}`}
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
function SorryDialog({ quest, late, barang = false, onCancel, onSkip }: {
  quest: Quest; late: boolean; barang?: boolean; onCancel: () => void; onSkip: (video: File | null) => Promise<void>;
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
          {barang ? (late ? 'Ran out of time to break the barang' : 'Not doing the ritual')
            : late ? 'Ran out of time on' : 'Skipping'}: {quest.secret ? 'your secret task' : quest.text}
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

type FeedItem = { at: number } & ({ event: WithId<DoneEvent> } | { curse: WithId<Curse> });

function Feed({ events, curses = [], names, canUndo, onUndo }: {
  events: WithId<DoneEvent>[]; curses?: WithId<Curse>[]; names: Record<string, string>; canUndo: boolean;
  onUndo: (id: string) => void;
}) {
  const uploads = useUploads();
  const items: FeedItem[] = [
    ...events.map((e) => ({ at: e.at, event: e })),
    ...curses.map((c) => ({ at: c.at, curse: c })),
  ].sort((a, b) => b.at - a.at);
  if (items.length === 0) return <p className="muted center-text">No quests done yet. Go explore!</p>;
  return (
    <ul className="feed">
      {items.map((item) => ('curse' in item ? <CursePost key={`c${item.curse.id}`} curse={item.curse} names={names} /> : (() => {
        const e = item.event;
        return (
        <li key={e.id} className={`card ${e.undone ? 'undone' : ''}${e.skipped ? ' sorry' : ''}${e.barang ? ' barang-post' : ''}`}>
          {e.skipped ? (
            <>
              <div className="row between">
                <span><b>{names[e.byPid] ?? '?'}</b> <span className="muted small">🙇 said sorry to Kuya</span></span>
              </div>
              <p className="feed-text">
                {e.barang ? (e.late ? "⏰ Ran out of time to break the barang" : "Didn't break the barang") : e.late ? '⏰ Ran out of time on' : 'Skipped'}
                {e.barang ? '' : ` ${e.text}`}
              </p>
            </>
          ) : e.barang ? (
            <>
              <div className="row between">
                <span><b>{names[e.byPid] ?? '?'}</b> <span className="muted small">✨ broke the barang</span></span>
              </div>
              <p className="feed-text">{e.text}</p>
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
            {canUndo && !e.undone && !e.skipped && !e.barang && (
              <button className="link" onClick={() => confirm('Void this quest and take the points back?') && onUndo(e.id)}>void</button>
            )}
            {e.undone && <span className="tag">voided</span>}
          </div>
        </li>
        );
      })()))}
    </ul>
  );
}

function CursePost({ curse: c, names }: { curse: WithId<Curse>; names: Record<string, string> }) {
  const left = c.dueAt - Date.now();
  return (
    <li className="card barang-post">
      <p className="feed-text">
        🪲 {c.backfire
          ? <><b>{names[c.target] ?? '?'}</b> held the voodoo doll too long. The barang backfired!</>
          : <><b>{names[c.by] ?? '?'}</b> put a barang on <b>{names[c.target] ?? '?'}</b></>}
      </p>
      <div className="row between">
        <span className="muted small">{timeAgo(c.at)}</span>
        <span className="muted small">
          {c.status === 'broken' ? '✨ Broken' : c.status === 'sorry' ? '🙇 Said sorry instead'
            : left > 0 ? `⏳ ${timeLeft(left)} to break it` : "⏰ Time's up"}
        </span>
      </div>
    </li>
  );
}

/** The voodoo doll and any barang on me, at the top of the quests tab. */
function BarangPanel({ store, pid, doll, curses, players, names, now, onBreak, onSorry }: {
  store: Store; pid: string; doll: Doll | null; curses: WithId<Curse>[]; players: WithId<Player>[];
  names: Record<string, string>; now: number; onBreak: (c: WithId<Curse>) => void; onSorry: (c: WithId<Curse>) => void;
}) {
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = curses.filter((c) => c.target === pid && c.status === 'active');
  const holding = doll?.holder === pid;
  const choices = players.filter((p) => p.id !== pid && p.id !== doll?.from);

  const cast = async () => {
    const victim = players.find((p) => p.id === target);
    if (!victim || !confirm(`Put a barang on ${victim.name}? They get the voodoo doll next.`)) return;
    setBusy(true);
    setError(null);
    try {
      await castBarang(store, pid, target);
      setTarget('');
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      {mine.map((c) => {
        const late = now > c.dueAt;
        return (
          <article key={c.id} className={`quest barang${late ? ' late' : ''}`}>
            <div className="quest-head">
              <span className="kind">{late ? "⏰ Time's up" : '🪲 Barang!'}</span>
            </div>
            <p>{c.backfire ? 'You held the voodoo doll too long. The barang backfired on you!'
              : `${names[c.by] ?? 'Someone'} put a barang on you!`}</p>
            <div className="proof">Break it on camera: <b>{c.ritual}</b></div>
            {!late && <div className={`due${c.dueAt - now < 30 * 60_000 ? ' soon' : ''}`}>⏳ {timeLeft(c.dueAt - now)} left</div>}
            <div className="row">
              {!late && <button className="primary" onClick={() => onBreak(c)}>Break it</button>}
              <button className={late ? 'primary' : ''} onClick={() => onSorry(c)}>
                {late ? 'Say sorry to Kuya 🙇' : 'Say sorry instead'}
              </button>
            </div>
          </article>
        );
      })}
      {holding && doll && (
        <article className="quest doll">
          <div className="quest-head">
            <span className="kind">🪆 Voodoo doll</span>
            <span className="pts">⏳ {timeLeft(doll.dueAt - now)}</span>
          </div>
          <p>You have the voodoo doll. Put a barang on someone by {clockLabel(doll.dueAt, now)}, or it backfires on you.</p>
          {doll.from && <div className="proof muted small">You can't curse back {names[doll.from] ?? 'whoever cursed you'}.</div>}
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Pick an islander…</option>
            {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={!target || busy} onClick={cast}>
            {busy ? 'Cursing…' : 'Put a barang on them 🪲'}
          </button>
        </article>
      )}
      {!holding && doll && (
        <p className="doll-line">🪆 {names[doll.holder] ?? 'Someone'} has the voodoo doll. Be nice to them.</p>
      )}
    </>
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

function Ended({ store, players, events, curses, names, pid }: {
  store: Store; players: WithId<Player>[]; events: WithId<DoneEvent>[]; curses: WithId<Curse>[];
  names: Record<string, string>; pid: string;
}) {
  const top = ranked(players)[0];
  const weak = weakest(players);
  const done = events.filter((e) => !e.undone && !e.skipped && !e.barang).length;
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
      <Feed events={events} curses={curses} names={names} canUndo={false} onUndo={() => {}} />
    </section>
  );
}
