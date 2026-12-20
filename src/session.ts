import type { Store } from './backend';

export interface Session {
  code: string;
  name: string;
}

// In local mode each tab is its own player, so the session is per tab.
const storageFor = (store: Store) => (store.kind === 'local' ? sessionStorage : localStorage);

export function loadSession(store: Store): Session | null {
  try {
    const raw = storageFor(store).getItem('sq:session');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(store: Store, s: Session | null) {
  try {
    if (s) storageFor(store).setItem('sq:session', JSON.stringify(s));
    else storageFor(store).removeItem('sq:session');
  } catch {
    /* private mode: session just won't survive a reload */
  }
}

export function lastName(): string {
  try {
    return localStorage.getItem('sq:name') ?? '';
  } catch {
    return '';
  }
}
export function rememberName(name: string) {
  try {
    localStorage.setItem('sq:name', name);
  } catch {
    /* ignore */
  }
}
