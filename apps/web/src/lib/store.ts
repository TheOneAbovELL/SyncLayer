import { create } from 'zustand';
import { api, setToken, refresh, lastRefreshWasNetworkError } from './api';

const CACHE_KEY = 'sl-user'; // id/name/email only (no secrets) so cached documents can open offline
const cacheUser = (u: unknown) => {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(u));
  } catch {
    /* ignore */
  }
};
const cachedUser = () => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
};

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  bio?: string;
  hasAvatar?: boolean;
  twoFactor?: boolean;
  prefs?: { notifyMentions: boolean; notifyAssignments: boolean; notifyInvites: boolean; notifyReminders?: boolean; emailNotifications?: boolean; theme: string };
}
interface AuthState {
  user: User | null;
  ready: boolean;
  boot(): Promise<void>;
  login(email: string, password: string, code?: string): Promise<void>;
  register(email: string, name: string, password: string): Promise<void>;
  logout(): Promise<void>;
  setUser(u: User): void;
}

// The refresh cookie is HttpOnly, so a sign-out that cannot reach the server must be remembered and completed later.
const SIGNOUT_PENDING = 'synclayer-signout-pending';
const revoke = () =>
  api('/auth/logout', { method: 'POST' }).then(
    () => localStorage.removeItem(SIGNOUT_PENDING),
    () => localStorage.setItem(SIGNOUT_PENDING, '1'),
  );

// Finish an offline sign-out as soon as the server is reachable, without waiting for a page reload. The 'online' event can
// fire before requests actually succeed, so keep retrying while a sign-out is still pending.
const finishSignOut = () => {
  if (navigator.onLine && localStorage.getItem(SIGNOUT_PENDING)) void revoke();
};
addEventListener('online', finishSignOut);
setInterval(finishSignOut, 5000);

export const useAuth = create<AuthState>((set) => ({
  user: null,
  ready: false,
  async boot() {
    if (localStorage.getItem(SIGNOUT_PENDING)) {
      await revoke(); // never restore a session the user signed out of
      set({ ready: true });
      return;
    }
    if (await refresh()) {
      try {
        const u = (await api('/auth/me')).user;
        cacheUser(u);
        set({ user: u });
      } catch {
        /* ignore */
      }
    } else if (lastRefreshWasNetworkError && cachedUser()) set({ user: cachedUser() }); // offline start: identity from cache, server calls will fail until reconnect
    set({ ready: true });
  },
  async login(email, password, code) {
    const r = await api('/auth/login', { method: 'POST', body: { email, password, code: code || undefined } });
    localStorage.removeItem(SIGNOUT_PENDING);
    setToken(r.accessToken);
    cacheUser(r.user);
    set({ user: r.user });
  },
  async register(email, name, password) {
    const r = await api('/auth/register', { method: 'POST', body: { email, name, password } });
    localStorage.removeItem(SIGNOUT_PENDING);
    setToken(r.accessToken);
    cacheUser(r.user);
    set({ user: r.user });
  },
  async logout() {
    await revoke();
    setToken(null);
    await clearLocalData();
    set({ user: null });
  },
  setUser: (user) => set({ user }),
}));

export const useTheme = create<{ dark: boolean }>(() => ({ dark: document.documentElement.classList.contains('dark') }));
/** Local keys that mark documents with edits the server has not acknowledged yet. */
export const pendingDocKeys = () => {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith('sl-pending-') && localStorage.getItem(k) === '1');
  } catch {
    return [];
  }
};
/** Signing out must not leave a user's documents readable on a shared computer: wipe offline copies (IndexedDB) and cached identity/access. */
export async function clearLocalData() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('sl-') && k !== 'sl-theme' && k !== 'sl-e2e') localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  try {
    const dbs = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      dbs
        .filter((d) => d.name?.startsWith('synclayer-doc-'))
        .map(
          (d) =>
            new Promise<void>((res) => {
              const r = indexedDB.deleteDatabase(d.name!);
              r.onsuccess = r.onerror = r.onblocked = () => res();
            }),
        ),
    );
  } catch {
    /* ignore */
  }
}

export function setTheme(t: 'light' | 'dark' | 'system', origin?: { x: number; y: number }) {
  localStorage.setItem('sl-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  const apply = () => {
    root.classList.toggle('dark', dark);
    useTheme.setState({ dark });
  };
  if (root.classList.contains('dark') === dark || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  if (origin && doc.startViewTransition) {
    // The new theme grows as a circle from the button that was pressed.
    const radius = Math.hypot(Math.max(origin.x, innerWidth - origin.x), Math.max(origin.y, innerHeight - origin.y));
    void doc
      .startViewTransition(apply)
      .ready.then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
          { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)', pseudoElement: '::view-transition-new(root)' },
        ),
      )
      .catch(() => undefined);
    return;
  }
  root.classList.add('theme-anim');
  window.setTimeout(() => root.classList.remove('theme-anim'), 320);
  apply();
}

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err';
  action?: { label: string; run: () => void };
}
export const useToasts = create<{ items: Toast[]; push(text: string, kind?: Toast['kind'], action?: Toast['action']): void; dismiss(id: number): void }>((set) => ({
  items: [],
  push(text, kind = 'ok', action) {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items, { id, text, kind, action }] }));
    set((s) => ({ items: s.items.slice(-3) })); // never stack more than four toasts
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), kind === 'err' || action ? 7000 : 4000);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
export const toast = (text: string, kind: Toast['kind'] = 'ok', action?: Toast['action']) => useToasts.getState().push(text, kind, action);
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
