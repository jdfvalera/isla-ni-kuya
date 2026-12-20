import type { Store, WithId } from './backend';
import { DIFFICULTY_ODDS, QUESTS, type Proof, type QuestKind, type QuestTemplate } from './quests';

export type GameStatus = 'lobby' | 'playing' | 'ended';

export interface Settings {
  handSize: number;
  targetScore: number; // 0 = no limit, the host ends the game
  skips: number;
}

export interface Game {
  hostUid: string;
  status: GameStatus;
  settings: Settings;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  winnerUid?: string | null;
}

export interface Player {
  name: string;
  score: number;
  skipsLeft: number;
  joinedAt: number;
}

export interface Quest {
  key: string; // unique per dealt card
  templateId: string;
  text: string;
  points: number;
  kind: QuestKind;
  proof?: Proof;
  secret?: boolean;
}

export interface Hand {
  quests: Quest[];
  used: string[]; // template ids already dealt to this player
}

/** A photo or video attached to a finished quest. fileId is set once it reaches Google Drive. */
export interface Media {
  id: string;
  kind: 'image' | 'video';
  fileId?: string;
  url?: string;
}

export interface DoneEvent {
  byUid: string;
  text: string;
  points: number;
  kind: QuestKind;
  secret?: boolean;
  caption?: string;
  media: Media[];
  at: number;
  undone?: boolean;
}

export const DEFAULT_SETTINGS: Settings = { handSize: 4, targetScore: 0, skips: 10 };

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const randomCode = () =>
  Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

const gamePath = (code: string) => `games/${code}`;
const playerPath = (code: string, uid: string) => `games/${code}/players/${uid}`;
const handPath = (code: string, uid: string) => `games/${code}/hands/${uid}`;
const eventPath = (code: string, id: string) => `games/${code}/events/${id}`;
export const paths = { gamePath, playerPath, handPath, eventPath };

export async function createGame(store: Store, name: string, settings: Settings): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = randomCode();
    let created = false;
    await store.transact(async (tx) => {
      if (await tx.get(gamePath(code))) return;
      const game: Game = { hostUid: store.uid, status: 'lobby', settings, createdAt: Date.now(), winnerUid: null };
      tx.set(gamePath(code), game);
      created = true;
    });
    if (created) {
      await joinGame(store, code, name);
      return code;
    }
  }
  throw new Error('Could not find a free game code, try again.');
}

export async function joinGame(store: Store, code: string, name: string): Promise<void> {
  const game = await store.get<Game>(gamePath(code));
  if (!game) throw new Error(`No game with code ${code}.`);
  const existing = await store.get<Player>(playerPath(code, store.uid));
  if (existing) {
    if (existing.name !== name) await store.update(playerPath(code, store.uid), { name });
    return;
  }
  if (game.status === 'ended') throw new Error('That game has already ended.');
  const player: Player = { name, score: 0, skipsLeft: game.settings.skips, joinedAt: Date.now() };
  await store.set(playerPath(code, store.uid), player);
}

export async function startGame(store: Store, code: string) {
  await store.update(gamePath(code), { status: 'playing', startedAt: Date.now() });
}

export async function endGame(store: Store, code: string) {
  await store.update(gamePath(code), { status: 'ended', endedAt: Date.now() });
}

export async function kickPlayer(store: Store, code: string, uid: string) {
  await store.transact(async (tx) => {
    tx.delete(playerPath(code, uid));
  });
}

function draw(hand: Hand, players: WithId<Player>[], me: string): Quest | null {
  const others = players.filter((p) => p.id !== me);
  const inHand = new Set(hand.quests.map((q) => q.templateId));
  const usable = (q: QuestTemplate) => !inHand.has(q.id) && (others.length > 0 || !q.text.includes('{target}'));

  // Unseen quests per difficulty; a difficulty whose deck is used up gets reshuffled.
  const levels = ([1, 2, 3] as const).map((points) => {
    const pool = QUESTS.filter((q) => q.points === points && usable(q));
    let fresh = pool.filter((q) => !hand.used.includes(q.id));
    if (fresh.length === 0 && pool.length > 0) {
      const ids = new Set(pool.map((q) => q.id));
      hand.used = hand.used.filter((id) => !ids.has(id));
      fresh = pool;
    }
    return { points, fresh };
  }).filter((l) => l.fresh.length > 0);
  if (levels.length === 0) return null;

  // Pick a difficulty by its odds, then a random quest within it.
  const total = levels.reduce((sum, l) => sum + DIFFICULTY_ODDS[l.points], 0);
  let r = Math.random() * total;
  const level = levels.find((l) => (r -= DIFFICULTY_ODDS[l.points]) < 0) ?? levels[levels.length - 1];
  const t = level.fresh[Math.floor(Math.random() * level.fresh.length)];

  hand.used.push(t.id);
  // Firestore rejects undefined fields, so optional ones are only set when present.
  const quest: Quest = {
    key: Math.random().toString(36).slice(2, 10),
    templateId: t.id,
    text: t.text,
    points: t.points,
    kind: t.kind,
    ...(t.proof && { proof: t.proof }),
    ...(t.secret && { secret: true }),
  };
  if (t.text.includes('{target}')) {
    const target = others[Math.floor(Math.random() * others.length)];
    quest.text = t.text.replace('{target}', target.name);
  }
  return quest;
}

/** Deal a starting hand, or top it up after the hand size changed. Safe to call repeatedly. */
export async function ensureHand(store: Store, code: string, players: WithId<Player>[], handSize: number) {
  await store.transact(async (tx) => {
    const hand = (await tx.get<Hand>(handPath(code, store.uid))) ?? { quests: [], used: [] };
    if (hand.quests.length >= handSize) return;
    while (hand.quests.length < handSize) {
      const q = draw(hand, players, store.uid);
      if (!q) break;
      hand.quests.push(q);
    }
    tx.set(handPath(code, store.uid), hand);
  });
}

export async function skipQuest(store: Store, code: string, key: string, players: WithId<Player>[]) {
  await store.transact(async (tx) => {
    const hand = await tx.get<Hand>(handPath(code, store.uid));
    const me = await tx.get<Player>(playerPath(code, store.uid));
    if (!hand || !me) throw new Error('You are not in this game.');
    if (me.skipsLeft <= 0) throw new Error('No skips left.');
    const i = hand.quests.findIndex((q) => q.key === key);
    if (i < 0) return;
    const next = draw(hand, players, store.uid);
    if (!next) throw new Error('No quests left to draw.');
    hand.quests[i] = next;
    tx.set(handPath(code, store.uid), hand);
    tx.update(playerPath(code, store.uid), { skipsLeft: me.skipsLeft - 1 });
  });
}

/**
 * Claim a finished quest: score it, post it to the feed and draw a replacement.
 * The media is listed now and its Drive ids are filled in as uploads finish.
 */
export async function completeQuest(
  store: Store,
  code: string,
  key: string,
  players: WithId<Player>[],
  media: Media[],
  caption: string,
): Promise<{ eventId: string; won: boolean }> {
  let won = false;
  const eventId = store.newId();
  await store.transact(async (tx) => {
    const game = await tx.get<Game>(gamePath(code));
    const hand = await tx.get<Hand>(handPath(code, store.uid));
    const me = await tx.get<Player>(playerPath(code, store.uid));
    if (!game || !hand || !me) throw new Error('You are not in this game.');
    if (game.status !== 'playing') throw new Error('The game is not running.');
    const i = hand.quests.findIndex((q) => q.key === key);
    if (i < 0) throw new Error('That quest is no longer in your hand.');
    const quest = hand.quests[i];

    hand.quests.splice(i, 1);
    const next = draw(hand, players, store.uid);
    if (next) hand.quests.splice(i, 0, next);
    const score = me.score + quest.points;

    const event: DoneEvent = {
      byUid: store.uid,
      text: quest.text,
      points: quest.points,
      kind: quest.kind,
      media,
      at: Date.now(),
      ...(quest.secret && { secret: true }),
      ...(caption && { caption }),
    };
    tx.set(handPath(code, store.uid), hand);
    tx.update(playerPath(code, store.uid), { score });
    tx.set(eventPath(code, eventId), event);
    if (game.settings.targetScore > 0 && score >= game.settings.targetScore) {
      tx.update(gamePath(code), { status: 'ended', winnerUid: store.uid, endedAt: Date.now() });
      won = true;
    }
  });
  return { eventId, won };
}

/** Record where an uploaded photo or video ended up in Google Drive. */
export async function setMediaUploaded(
  store: Store, code: string, eventId: string, mediaId: string, fileId: string, url: string,
) {
  await store.transact(async (tx) => {
    const ev = await tx.get<DoneEvent>(eventPath(code, eventId));
    if (!ev) return;
    const media = ev.media.map((m) => (m.id === mediaId ? { ...m, fileId, url } : m));
    tx.update(eventPath(code, eventId), { media });
  });
}

/** Host only: void a claimed quest (for disputes). */
export async function undoEvent(store: Store, code: string, eventId: string) {
  await store.transact(async (tx) => {
    const ev = await tx.get<DoneEvent>(eventPath(code, eventId));
    if (!ev || ev.undone) return;
    const p = await tx.get<Player>(playerPath(code, ev.byUid));
    tx.update(eventPath(code, eventId), { undone: true });
    if (p) tx.update(playerPath(code, ev.byUid), { score: p.score - ev.points });
  });
}

export function ranked(players: WithId<Player>[]) {
  return [...players].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
}
