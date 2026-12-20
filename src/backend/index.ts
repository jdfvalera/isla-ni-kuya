import { firebaseConfigured } from './config';
import { createLocalStore } from './local';
import type { Store } from './store';

export type { Store, Tx, WithId, Unsub } from './store';

export async function connect(): Promise<Store> {
  if (!firebaseConfigured) return createLocalStore();
  const { createFirebaseStore } = await import('./firebase');
  return createFirebaseStore();
}
