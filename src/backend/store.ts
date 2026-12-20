// A tiny document-store interface. The game logic is written once against it;
// Firebase (online) and localStorage (single-browser demo) implement it.

export type Unsub = () => void;
export type WithId<T> = T & { id: string };

export interface Tx {
  get<T>(path: string): Promise<T | null>;
  set(path: string, data: object): void;
  update(path: string, data: object): void;
  delete(path: string): void;
}

export interface Store {
  kind: 'firebase' | 'local';
  uid: string;
  newId(): string;
  /** A Firebase ID token proving who this player is, or null in local mode. */
  idToken(): Promise<string | null>;
  get<T>(path: string): Promise<T | null>;
  set(path: string, data: object): Promise<void>;
  update(path: string, data: object): Promise<void>;
  /** All reads must happen before any writes (Firestore rule). */
  transact(fn: (tx: Tx) => Promise<void>): Promise<void>;
  watchDoc<T>(path: string, cb: (doc: T | null) => void): Unsub;
  watchCollection<T>(path: string, cb: (docs: WithId<T>[]) => void): Unsub;
}
