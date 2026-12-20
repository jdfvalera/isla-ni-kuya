import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  runTransaction,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import type { Store, Tx, WithId } from './store';
import { firebaseConfig } from './config';

export async function createFirebaseStore(appName?: string): Promise<Store> {
  const app = initializeApp(firebaseConfig, appName);
  const auth = getAuth(app);
  const db = getFirestore(app);

  // Anonymous auth: no account, but a stable id per browser so players can reconnect.
  const uid = await new Promise<string>((resolve, reject) => {
    const stop = onAuthStateChanged(auth, (user) => {
      if (user) {
        stop();
        resolve(user.uid);
      }
    });
    if (!auth.currentUser) signInAnonymously(auth).catch(reject);
  });

  return firestoreStore(db, uid, async () => (await auth.currentUser?.getIdToken()) ?? null);
}

/** The Store on top of a Firestore instance (separate so tests can point it at the emulator). */
export function firestoreStore(db: Firestore, uid: string, idToken: () => Promise<string | null>): Store {
  return {
    kind: 'firebase',
    uid,
    newId: () => doc(collection(db, '_')).id,
    idToken,
    async get<T>(path: string) {
      const snap = await getDoc(doc(db, path));
      return snap.exists() ? (snap.data() as T) : null;
    },
    async set(path, data) {
      await setDoc(doc(db, path), data);
    },
    async update(path, data) {
      await updateDoc(doc(db, path), data as Record<string, unknown>);
    },
    async transact(fn) {
      await runTransaction(db, async (t) => {
        const tx: Tx = {
          async get<T>(path: string) {
            const snap = await t.get(doc(db, path));
            return snap.exists() ? (snap.data() as T) : null;
          },
          set: (path, data) => void t.set(doc(db, path), data),
          update: (path, data) => void t.update(doc(db, path), data as Record<string, unknown>),
          delete: (path) => void t.delete(doc(db, path)),
        };
        await fn(tx);
      });
    },
    watchDoc<T>(path: string, cb: (doc: T | null) => void) {
      return onSnapshot(doc(db, path), (snap) => cb(snap.exists() ? (snap.data() as T) : null));
    },
    watchCollection<T>(path: string, cb: (docs: WithId<T>[]) => void) {
      return onSnapshot(collection(db, path), (snap) =>
        cb(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }))),
      );
    },
  };
}
