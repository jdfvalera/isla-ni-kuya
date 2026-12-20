import { firebaseConfigured } from './config';
import { createLocalStore } from './local';
export async function connect() {
    if (!firebaseConfigured)
        return createLocalStore();
    const { createFirebaseStore } = await import('./firebase');
    return createFirebaseStore();
}
