// Access token lives only in memory (not localStorage → not stealable via XSS). The refresh token is an HttpOnly cookie.
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
/** true when the last refresh failed because the network was unreachable (not because the session is invalid). */
export let lastRefreshWasNetworkError = false;
export const getToken = () => accessToken;
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: any,
  ) {
    super(message);
  }
}
type Listener = () => void;
const onAuthLost = new Set<Listener>();
export const subscribeAuthLost = (l: Listener) => {
  onAuthLost.add(l);
  return () => onAuthLost.delete(l);
};

export async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const before = accessToken;
    try {
      const r = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'synclayer' } });
      lastRefreshWasNetworkError = false;
      if (!r.ok) {
        // A sign-in that completed while this refresh was in flight must not be wiped by its late failure.
        if (accessToken === before) accessToken = null;
        return false;
      }
      accessToken = (await r.json()).accessToken;
      return true;
    } catch {
      lastRefreshWasNetworkError = true;
      return false; /* network error ≠ auth failure: keep working offline */
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}
export const setToken = (t: string | null) => {
  accessToken = t;
};

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? 'GET',
    headers,
    credentials: 'include',
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    if (await refresh()) return api<T>(path, opts, false);
    onAuthLost.forEach((l) => l());
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? res.statusText, data?.error?.details);
  return data as T;
}

/** Authenticated binary fetch (images/files need the Bearer header, which <img src> cannot send). */
export async function apiBlob(path: string, retry = true): Promise<Blob> {
  const res = await fetch(`/api/v1${path}`, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}, credentials: 'include' });
  if (res.status === 401 && retry && (await refresh())) return apiBlob(path, false);
  if (!res.ok) throw new ApiError(res.status, 'error', res.statusText);
  return res.blob();
}
