import type { Store, Tx, WithId } from './backend';
import {
  BARANG, DIFFICULTY_ODDS, KENNETH, KUYA_DROP_HOURS, KUYA_HOURS, QUESTS, RITUALS,
  type Proof, type QuestKind, type QuestTemplate,
} from './quests';

// One game for the whole group. Players sign up with a name and a 4-digit PIN. Each phone's
// anonymous sign-in is linked to a player by a login doc, which security rules only accept with
// the right PIN, so the same player can log in on any phone.

export const GAME = 'ISLA';

export type GameStatus = 'lobby' | 'playing' | 'ended';

export interface Settings {
  handSize: number;
}

export interface Game {
  /** Whoever signed up first: can open and end the island, void claims and remove players. */
  adminPid: string;
  status: GameStatus;
  settings: Settings;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
}

export interface Player {
  name: string;
  score: number;
  /** Quests skipped. Each skip costs a selfie video saying sorry to Kuya. */
  sorries?: number;
  joinedAt: number;
}

export interface Login {
  pid: string;
  pin: string;
}

export interface Quest {
  key: string; // unique per dealt card
  templateId: string;
  text: string;
  points: number;
  /** 1 easy, 2 medium, 3 hard. Missing on cards dealt before secret tasks were worth double. */
  level?: 1 | 2 | 3;
  kind: QuestKind;
  proof?: Proof;
  secret?: boolean;
  /** Kuya's tasks only: the drop time Kuya dealt it at. Cards without it are the regular hand. */
  drop?: number;
  /** Kuya's tasks only: when time runs out. After that the card can only be cleared with a sorry. */
  dueAt?: number;
}

/** A Kuya's task whose time ran out. */
export const isLate = (q: Quest, now = Date.now()) => !!q.dueAt && now > q.dueAt;

export interface Hand {
  quests: Quest[];
  used: string[]; // template ids already dealt to this player
  /** The latest Kuya's drop dealt to this player. */
  lastDrop?: number;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MANILA = 8 * HOUR; // UTC+8 all year, no daylight saving
/** Missed drops dealt at once, at most (only matters if a phone stays away for days). */
const MAX_MISSED = 9;

/** Kuya's drop times after `after`, up to and including `upTo`. */
export function dropsBetween(after: number, upTo: number): number[] {
  const out: number[] = [];
  const midnight = Math.floor((after + MANILA) / DAY) * DAY - MANILA; // Manila midnight on or before `after`
  for (let day = midnight; day <= upTo; day += DAY) {
    for (const h of KUYA_DROP_HOURS) {
      const t = day + h * HOUR;
      if (t > after && t <= upTo) out.push(t);
    }
  }
  return out;
}

/** When Kuya deals next. */
export const nextDrop = (now: number) => dropsBetween(now, now + 2 * DAY)[0];

const regularCount = (hand: Hand) => hand.quests.filter((q) => q.drop === undefined).length;

/** Whether this player's hand needs topping up or has a Kuya's drop waiting. */
export function needsDeal(hand: Hand | null, game: Game, now = Date.now()) {
  if (!hand || regularCount(hand) < game.settings.handSize) return true;
  return dropsBetween(hand.lastDrop ?? game.startedAt ?? now, now).length > 0;
}

/** A photo or video attached to a finished quest. fileId is set once it reaches Google Drive. */
export interface Media {
  id: string;
  kind: 'image' | 'video';
  fileId?: string;
  url?: string;
}

export interface DoneEvent {
  byPid: string;
  text: string;
  points: number;
  kind: QuestKind;
  secret?: boolean;
  caption?: string;
  media: Media[];
  at: number;
  undone?: boolean;
  /** A skipped quest: the media is the sorry video, and it scores nothing. */
  skipped?: boolean;
  /** Skipped because a Kuya's task ran out of time. */
  late?: boolean;
  /** About a barang: breaking one, or saying sorry instead (with skipped). */
  barang?: boolean;
}

/** The voodoo doll. There's one on the island, passed along by each barang. */
export interface Doll {
  holder: string;
  since: number;
  /** When it backfires on the holder if they haven't used it. */
  dueAt: number;
  /** Who put a barang on the holder ('' if Kuya handed it over). The holder can't curse them back. */
  from: string;
  /** Counts hand-offs; curse n is the one that sent the doll to its nth holder. */
  round: number;
}

export interface Curse {
  /** Who cast it, or '' when the doll backfired on someone who held it too long. */
  by: string;
  target: string;
  ritual: string;
  at: number;
  /** Break it by then, or say sorry to Kuya. */
  dueAt: number;
  status: 'active' | 'broken' | 'sorry';
  backfire?: boolean;
  /** The feed post for breaking it or saying sorry. */
  eventId?: string;
}

export const DEFAULT_SETTINGS: Settings = { handSize: 4 };

const gamePath = `games/${GAME}`;
export const paths = {
  game: gamePath,
  players: `${gamePath}/players`,
  events: `${gamePath}/events`,
  player: (pid: string) => `${gamePath}/players/${pid}`,
  pin: (pid: string) => `${gamePath}/pins/${pid}`,
  login: (uid: string) => `${gamePath}/logins/${uid}`,
  hand: (pid: string) => `${gamePath}/hands/${pid}`,
  event: (id: string) => `${gamePath}/events/${id}`,
  doll: `${gamePath}/barang/doll`,
  curses: `${gamePath}/curses`,
  curse: (id: string) => `${gamePath}/curses/${id}`,
};

/** A player's id comes from their name, so names are unique ("Ana" and "ana" are the same person). */
export const playerId = (name: string) =>
  name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

export const validPin = (pin: string) => /^\d{4}$/.test(pin);

const WRONG_PIN = 'Wrong name or PIN.';
const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

/** The player this phone is logged in as, if any. */
export async function currentPlayer(store: Store): Promise<string | null> {
  return (await store.get<Login>(paths.login(store.uid)))?.pid ?? null;
}

export async function signUp(store: Store, name: string, pin: string): Promise<string> {
  const pid = playerId(name);
  if (!pid) throw new Error('Use at least one letter or number in your name.');
  if (!validPin(pin)) throw new Error('Your PIN must be 4 digits.');
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath);
    if (await tx.get(paths.player(pid))) {
      throw new Error(`${name} is already on the island. If that's you, log in with your PIN.`);
    }
    if (game?.status === 'ended') throw new Error('The game is over.');
    const settings = game?.settings ?? DEFAULT_SETTINGS;
    if (!game) {
      const created: Game = { adminPid: pid, status: 'lobby', settings, createdAt: Date.now() };
      tx.set(gamePath, created);
    }
    tx.set(paths.pin(pid), { pin });
    const player: Player = { name, score: 0, sorries: 0, joinedAt: Date.now() };
    tx.set(paths.player(pid), player);
    const login: Login = { pid, pin };
    tx.set(paths.login(store.uid), login);
  });
  return pid;
}

export async function logIn(store: Store, name: string, pin: string): Promise<string> {
  const pid = playerId(name);
  if (!pid || !validPin(pin)) throw new Error(WRONG_PIN);
  if (!(await store.get<Player>(paths.player(pid)))) {
    throw new Error(`No one called ${name.trim()} has signed up yet.`);
  }
  // Local mode has no security rules, so check the PIN here. Online, the rules check it.
  if (store.kind === 'local' && (await store.get<{ pin: string }>(paths.pin(pid)))?.pin !== pin) {
    throw new Error(WRONG_PIN);
  }
  try {
    const login: Login = { pid, pin };
    await store.set(paths.login(store.uid), login);
  } catch (e) {
    throw isDenied(e) ? new Error(WRONG_PIN) : e;
  }
  return pid;
}

export async function logOut(store: Store) {
  await store.transact(async (tx) => tx.delete(paths.login(store.uid)));
}

export async function startGame(store: Store) {
  await store.update(gamePath, { status: 'playing', startedAt: Date.now() });
}

export async function endGame(store: Store) {
  await store.update(gamePath, { status: 'ended', endedAt: Date.now() });
}

/** Admin only: remove a player (a duplicate or someone who shouldn't be here). Frees up the name. */
export async function removePlayer(store: Store, pid: string) {
  await store.transact(async (tx) => {
    tx.delete(paths.player(pid));
    tx.delete(paths.pin(pid));
    tx.delete(paths.hand(pid));
  });
}

/** Draw a card for the regular hand, or a Kuya's task for the drop at `drop`. */
function draw(hand: Hand, players: WithId<Player>[], me: string, drop?: number): Quest | null {
  const others = players.filter((p) => p.id !== me);
  const inHand = new Set(hand.quests.map((q) => q.templateId));
  const kuyaOnly = drop !== undefined;
  // Not Kenneth quests need Kenneth on the island, and he doesn't get them himself.
  const kennethQuests = !KENNETH.test(me) && players.some((p) => KENNETH.test(p.id));
  const usable = (q: QuestTemplate) => kuyaOnly === (q.kind === 'kuya' && !q.secret)
    && !inHand.has(q.id) && (others.length > 0 || !q.text.includes('{target}'))
    && (!q.aboutKenneth || kennethQuests);

  // Unseen quests per difficulty; a difficulty whose deck is used up gets reshuffled.
  const levels = ([1, 2, 3] as const).map((level) => {
    const pool = QUESTS.filter((q) => q.level === level && usable(q));
    let fresh = pool.filter((q) => !hand.used.includes(q.id));
    if (fresh.length === 0 && pool.length > 0) {
      const ids = new Set(pool.map((q) => q.id));
      hand.used = hand.used.filter((id) => !ids.has(id));
      fresh = pool;
    }
    return { level, fresh };
  }).filter((l) => l.fresh.length > 0);
  if (levels.length === 0) return null;

  // Pick a difficulty by its odds, then a random quest within it.
  const total = levels.reduce((sum, l) => sum + DIFFICULTY_ODDS[l.level], 0);
  let r = Math.random() * total;
  const level = levels.find((l) => (r -= DIFFICULTY_ODDS[l.level]) < 0) ?? levels[levels.length - 1];
  const t = level.fresh[Math.floor(Math.random() * level.fresh.length)];

  hand.used.push(t.id);
  // Firestore rejects undefined fields, so optional ones are only set when present.
  const quest: Quest = {
    key: Math.random().toString(36).slice(2, 10),
    templateId: t.id,
    text: t.text,
    points: t.points,
    level: t.level,
    kind: t.kind,
    ...(t.proof && { proof: t.proof }),
    ...(t.secret && { secret: true }),
    ...(drop !== undefined && { drop, dueAt: drop + KUYA_HOURS[t.level] * HOUR }),
  };
  if (t.text.includes('{target}')) {
    const target = others[Math.floor(Math.random() * others.length)];
    quest.text = t.text.replace('{target}', target.name);
  }
  return quest;
}

/**
 * Deal a starting hand or top it up, and deal any Kuya's tasks dropped since the last one this
 * player got. Their deadlines count from the drop time, so a late opener has less time left.
 * Safe to call repeatedly.
 */
export async function ensureHand(
  store: Store,
  pid: string,
  players: WithId<Player>[],
  game: Pick<Game, 'settings' | 'startedAt'>,
  now = Date.now(),
) {
  await store.transact(async (tx) => {
    const hand = (await tx.get<Hand>(paths.hand(pid))) ?? { quests: [], used: [] };
    let changed = false;
    while (regularCount(hand) < game.settings.handSize) {
      const q = draw(hand, players, pid);
      if (!q) break;
      hand.quests.push(q);
      changed = true;
    }
    // Someone who signed up after the island opened only gets drops from when they joined.
    if (hand.lastDrop === undefined) {
      const joined = players.find((p) => p.id === pid)?.joinedAt ?? 0;
      hand.lastDrop = Math.max(game.startedAt ?? now, joined);
      changed = true;
    }
    const drops = dropsBetween(hand.lastDrop, now);
    for (const drop of drops.slice(-MAX_MISSED)) {
      const q = draw(hand, players, pid, drop);
      if (q) hand.quests.push(q);
    }
    if (drops.length > 0) {
      hand.lastDrop = drops[drops.length - 1];
      changed = true;
    }
    if (changed) tx.set(paths.hand(pid), hand);
  });
}

/**
 * Skip a quest, or clear a Kuya's task that ran out of time. There's no limit, but every skip goes
 * on the feed with a selfie video of the player saying sorry to Kuya, and counts toward their
 * sorries. Returns the feed event's id.
 */
export async function skipWithSorry(
  store: Store,
  pid: string,
  key: string,
  players: WithId<Player>[],
  media: Media[],
): Promise<string> {
  const eventId = store.newId();
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath);
    const hand = await tx.get<Hand>(paths.hand(pid));
    const me = await tx.get<Player>(paths.player(pid));
    if (!game || !hand || !me) throw new Error('You are not on the island.');
    if (game.status !== 'playing') throw new Error('The game is not running.');
    const i = hand.quests.findIndex((q) => q.key === key);
    if (i < 0) throw new Error('That quest is no longer in your hand.');
    const quest = hand.quests[i];

    hand.quests.splice(i, 1);
    const next = quest.drop === undefined ? draw(hand, players, pid) : null;
    if (next) hand.quests.splice(i, 0, next);

    const event: DoneEvent = {
      byPid: pid,
      // A skipped secret task stays secret: someone else may still get it.
      text: quest.secret ? 'a secret task' : quest.text,
      points: 0,
      kind: quest.kind,
      media,
      at: Date.now(),
      skipped: true,
      ...(isLate(quest) && { late: true }),
      ...(quest.secret && { secret: true }),
    };
    tx.set(paths.hand(pid), hand);
    tx.update(paths.player(pid), { sorries: (me.sorries ?? 0) + 1 });
    tx.set(paths.event(eventId), event);
  });
  return eventId;
}

/**
 * Claim a finished quest: score it, post it to the feed and draw a replacement.
 * The media is listed now and its Drive ids are filled in as uploads finish.
 */
export async function completeQuest(
  store: Store,
  pid: string,
  key: string,
  players: WithId<Player>[],
  media: Media[],
  caption: string,
): Promise<string> {
  const eventId = store.newId();
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath);
    const hand = await tx.get<Hand>(paths.hand(pid));
    const me = await tx.get<Player>(paths.player(pid));
    if (!game || !hand || !me) throw new Error('You are not on the island.');
    if (game.status !== 'playing') throw new Error('The game is not running.');
    const i = hand.quests.findIndex((q) => q.key === key);
    if (i < 0) throw new Error('That quest is no longer in your hand.');
    const quest = hand.quests[i];
    if (isLate(quest)) throw new Error("Time's up on that one. Say sorry to Kuya to clear it.");

    hand.quests.splice(i, 1);
    // Regular cards are replaced right away; Kuya's tasks only come at drop times.
    const next = quest.drop === undefined ? draw(hand, players, pid) : null;
    if (next) hand.quests.splice(i, 0, next);

    const event: DoneEvent = {
      byPid: pid,
      text: quest.text,
      points: quest.points,
      kind: quest.kind,
      media,
      at: Date.now(),
      ...(quest.secret && { secret: true }),
      ...(caption && { caption }),
    };
    tx.set(paths.hand(pid), hand);
    tx.update(paths.player(pid), { score: me.score + quest.points });
    tx.set(paths.event(eventId), event);
  });
  return eventId;
}

/** Record where an uploaded photo or video ended up in Google Drive. */
export async function setMediaUploaded(store: Store, eventId: string, mediaId: string, fileId: string, url: string) {
  await store.transact(async (tx) => {
    const ev = await tx.get<DoneEvent>(paths.event(eventId));
    if (!ev) return;
    const media = ev.media.map((m) => (m.id === mediaId ? { ...m, fileId, url } : m));
    tx.update(paths.event(eventId), { media });
  });
}

/**
 * Admin only: wipe a test run and go back to the lobby. Points, sorries, hands, the feed, the voodoo
 * doll and curses reset;
 * sign-ups and PINs stay. Photos and videos already in Google Drive stay there too.
 */
export async function resetGame(store: Store, players: WithId<Player>[], eventIds: string[], curseIds: string[] = []) {
  const game = await store.get<Game>(gamePath);
  if (!game) return;
  const writes: ((tx: Tx) => void)[] = [
    (tx: Tx) => tx.delete(paths.doll),
    ...curseIds.map((id) => (tx: Tx) => tx.delete(paths.curse(id))),
    ...eventIds.map((id) => (tx: Tx) => tx.delete(paths.event(id))),
    ...players.map((p) => (tx: Tx) => tx.delete(paths.hand(p.id))),
    ...players.map((p) => (tx: Tx) => tx.update(paths.player(p.id), { score: 0, sorries: 0 })),
  ];
  // Firestore allows 500 writes per transaction; stay well under it.
  for (let i = 0; i < writes.length; i += 100) {
    await store.transact(async (tx) => writes.slice(i, i + 100).forEach((w) => w(tx)));
  }
  // Close the island last: if a step above fails, the game stays as it was and reset can be retried.
  if (game.status !== 'lobby') await store.update(gamePath, { status: 'lobby' });
}

// ── Barang ───────────────────────────────────────────────────────────────

/** `hours` from `start`, not counting the doll's sleep from midnight to BARANG.WAKES_AT (Manila). */
export function awakeDeadline(start: number, hours: number): number {
  let t = start;
  let left = hours * HOUR;
  for (;;) {
    const midnight = Math.floor((t + MANILA) / DAY) * DAY - MANILA;
    t = Math.max(t, midnight + BARANG.WAKES_AT * HOUR);
    const chunk = Math.min(left, midnight + DAY - t);
    t += chunk;
    left -= chunk;
    if (left <= 0) return t;
    t = midnight + DAY;
  }
}

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Admin's app, when the island opens: Kuya hands the voodoo doll to a random islander. */
export async function giveDoll(store: Store, players: WithId<Player>[], now = Date.now()) {
  if (players.length < 2) return;
  await store.transact(async (tx) => {
    if (await tx.get(paths.doll)) return;
    const doll: Doll = {
      holder: pick(players).id, since: now, dueAt: awakeDeadline(now, BARANG.HOLD_HOURS), from: '', round: 0,
    };
    tx.set(paths.doll, doll);
  });
}

function newCurse(by: string, target: string, now: number, backfire: boolean): Curse {
  return {
    by, target, ritual: pick(RITUALS), at: now, dueAt: awakeDeadline(now, BARANG.BREAK_HOURS), status: 'active',
    ...(backfire && { backfire: true }),
  };
}

/** The doll's holder puts a barang on another islander, who gets the doll next. */
export async function castBarang(store: Store, pid: string, target: string, now = Date.now()) {
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath);
    const doll = await tx.get<Doll>(paths.doll);
    const victim = await tx.get<Player>(paths.player(target));
    if (game?.status !== 'playing') throw new Error('The game is not running.');
    if (doll?.holder !== pid) throw new Error("You don't have the voodoo doll anymore.");
    if (target === pid) throw new Error("You can't put a barang on yourself.");
    if (target === doll.from) throw new Error("You can't curse back whoever cursed you.");
    if (!victim) throw new Error("That islander isn't here anymore.");
    const round = doll.round + 1;
    tx.set(paths.curse(String(round)), newCurse(pid, target, now, false));
    const next: Doll = { holder: target, since: now, dueAt: awakeDeadline(now, BARANG.HOLD_HOURS), from: pid, round };
    tx.set(paths.doll, next);
  });
}

/**
 * Anyone's app, once the holder has kept the doll too long: the barang backfires on them, and Kuya
 * hands the doll to someone else. Safe to call from several phones at once.
 */
export async function backfire(store: Store, players: WithId<Player>[], now = Date.now()) {
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath);
    const doll = await tx.get<Doll>(paths.doll);
    if (game?.status !== 'playing' || !doll || now < doll.dueAt) return;
    const others = players.filter((p) => p.id !== doll.holder);
    if (others.length === 0) return;
    const round = doll.round + 1;
    tx.set(paths.curse(String(round)), newCurse('', doll.holder, now, true));
    const next: Doll = {
      holder: pick(others).id, since: now, dueAt: awakeDeadline(now, BARANG.HOLD_HOURS), from: '', round,
    };
    tx.set(paths.doll, next);
  });
}

/** Break a barang with proof of the ritual. Posts to the feed; returns the post's id for uploads. */
export async function breakCurse(store: Store, pid: string, curseId: string, media: Media[], caption: string): Promise<string> {
  const eventId = store.newId();
  await store.transact(async (tx) => {
    const curse = await tx.get<Curse>(paths.curse(curseId));
    if (!curse || curse.target !== pid || curse.status !== 'active') throw new Error('That barang is already gone.');
    if (Date.now() > curse.dueAt) throw new Error("Time's up on that barang. Say sorry to Kuya instead.");
    const event: DoneEvent = {
      byPid: pid, text: curse.ritual, points: 0, kind: 'kuya', media, at: Date.now(), barang: true,
      ...(caption && { caption }),
    };
    tx.update(paths.curse(curseId), { status: 'broken', eventId });
    tx.set(paths.event(eventId), event);
  });
  return eventId;
}

/** Skip the ritual (or run out of time) and say sorry to Kuya instead. Counts as a sorry. */
export async function sorryForCurse(store: Store, pid: string, curseId: string, media: Media[]): Promise<string> {
  const eventId = store.newId();
  await store.transact(async (tx) => {
    const curse = await tx.get<Curse>(paths.curse(curseId));
    const me = await tx.get<Player>(paths.player(pid));
    if (!curse || curse.target !== pid || curse.status !== 'active' || !me) throw new Error('That barang is already gone.');
    const event: DoneEvent = {
      byPid: pid, text: curse.ritual, points: 0, kind: 'kuya', media, at: Date.now(), barang: true, skipped: true,
      ...(Date.now() > curse.dueAt && { late: true }),
    };
    tx.update(paths.curse(curseId), { status: 'sorry', eventId });
    tx.update(paths.player(pid), { sorries: (me.sorries ?? 0) + 1 });
    tx.set(paths.event(eventId), event);
  });
  return eventId;
}

/** Admin only: void a claimed quest (for disputes). */
export async function undoEvent(store: Store, eventId: string) {
  await store.transact(async (tx) => {
    const ev = await tx.get<DoneEvent>(paths.event(eventId));
    if (!ev || ev.undone) return;
    const p = await tx.get<Player>(paths.player(ev.byPid));
    tx.update(paths.event(eventId), { undone: true });
    if (p) tx.update(paths.player(ev.byPid), { score: p.score - ev.points });
  });
}

export function ranked(players: WithId<Player>[]) {
  return [...players].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
}

/** Whoever said sorry to Kuya the most, for the end-of-trip award. Null if nobody skipped. */
export function weakest(players: WithId<Player>[]) {
  const top = [...players].sort((a, b) => (b.sorries ?? 0) - (a.sorries ?? 0) || a.joinedAt - b.joinedAt)[0];
  return top && (top.sorries ?? 0) > 0 ? top : null;
}
