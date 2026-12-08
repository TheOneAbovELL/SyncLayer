// Offline support for tasks:
//   1. selected server data is cached on the device, so boards open without a connection;
//   2. changes that cannot reach the server wait in a FIFO queue and are replayed with a three-way merge.
// All keys start with `sl-`, so signing out removes them (see store.clearLocalData).
import { create } from 'zustand';
import type { QueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api';
import { mergeChange, type Conflict, type Fields } from './merge';

const QUEUE_KEY = 'sl-queue';
const CACHE_KEY = 'sl-cache';
const MAX_CACHE_CHARS = 1_500_000;
const PERSIST = new Set(['workspaces', 'ws', 'members', 'projects', 'project', 'tasks', 'task', 'milestones', 'docs', 'dash']);

export type Op =
  | { kind: 'create'; id: string; wid: string; pid: string; body: Fields & { clientId: string; title: string }; label: string }
  | { kind: 'update'; id: string; wid: string; pid: string; taskId: string; patch: Fields; base: Fields; label: string };
export interface Problem {
  id: string;
  label: string;
  wid: string;
  taskId?: string;
  conflicts?: Conflict[];
  error?: string;
}

const load = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T;
  } catch {
    return fallback;
  }
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

export const useQueue = create<{ ops: Op[]; problems: Problem[]; flushing: boolean; dismiss(id: string): void }>((set) => ({
  ops: load<Op[]>(QUEUE_KEY, []),
  problems: [],
  flushing: false,
  dismiss: (id) => set((s) => ({ problems: s.problems.filter((p) => p.id !== id) })),
}));
const save = (ops: Op[]) => {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(ops));
  useQueue.setState({ ops });
};
export const pendingTaskChanges = () => load<Op[]>(QUEUE_KEY, []).length;

/** True for failures where the server never made a decision (offline, restarting), so the change should be kept. */
export const isUnreachable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 429;

let client: QueryClient | undefined;
const patchCache = (pid: string, taskId: string, patch: Fields) => {
  client?.setQueryData<Fields[]>(['tasks', pid], (old) => old?.map((t) => (t._id === taskId ? { ...t, ...patch } : t)));
  client?.setQueryData<{ task: Fields }>(['task', taskId], (old) => (old ? { ...old, task: { ...old.task, ...patch } } : old));
};

function enqueue(op: Op) {
  const ops = [...load<Op[]>(QUEUE_KEY, [])];
  if (op.kind === 'update') {
    // Editing a task that has not been created on the server yet just changes what will be created.
    const create = ops.find((o) => o.kind === 'create' && `local-${o.body.clientId}` === op.taskId);
    if (create && create.kind === 'create') {
      Object.assign(create.body, op.patch);
      patchCache(op.pid, op.taskId, op.patch);
      return save(ops);
    }
    // Consecutive changes to one task collapse into one, keeping the oldest base value of each field.
    const prev = ops.find((o) => o.kind === 'update' && o.taskId === op.taskId);
    if (prev && prev.kind === 'update') {
      prev.base = { ...op.base, ...prev.base };
      prev.patch = { ...prev.patch, ...op.patch };
      patchCache(op.pid, op.taskId, op.patch);
      return save(ops);
    }
    patchCache(op.pid, op.taskId, op.patch);
  }
  save([...ops, op]);
}

/** Create a task now, or queue it. The clientId makes a replay return the same task instead of a duplicate. */
export async function createTask(wid: string, pid: string, body: Fields & { title: string }): Promise<'saved' | 'queued'> {
  const clientId = uid();
  const full = { ...body, clientId };
  if (navigator.onLine) {
    try {
      await api(`/workspaces/${wid}/projects/${pid}/tasks`, { method: 'POST', body: full });
      return 'saved';
    } catch (e) {
      if (!isUnreachable(e)) throw e;
    }
  }
  enqueue({ kind: 'create', id: uid(), wid, pid, body: full, label: body.title });
  client?.setQueryData<Fields[]>(['tasks', pid], (old) => [
    ...(old ?? []),
    { _id: `local-${clientId}`, project: pid, status: 'todo', priority: 'medium', dependsOn: [], labels: [], version: 0, position: Date.now(), pending: true, ...body },
  ]);
  return 'queued';
}

/** Queue a change to an existing task. `current` supplies the base values used to detect conflicts later. */
export function queueUpdate(wid: string, pid: string, current: Fields & { _id: string; title: string }, patch: Fields) {
  const base = Object.fromEntries(Object.keys(patch).map((k) => [k, current[k] ?? null]));
  enqueue({ kind: 'update', id: uid(), wid, pid, taskId: current._id, patch, base, label: current.title });
}
export const mustQueue = (taskId: string) => !navigator.onLine || taskId.startsWith('local-') || load<Op[]>(QUEUE_KEY, []).some((o) => o.kind === 'update' && o.taskId === taskId);

async function replay(op: Op): Promise<Problem | null> {
  if (op.kind === 'create') {
    await api(`/workspaces/${op.wid}/projects/${op.pid}/tasks`, { method: 'POST', body: op.body });
    return null;
  }
  const url = `/workspaces/${op.wid}/tasks/${op.taskId}`;
  for (let attempt = 0; ; attempt++) {
    const { task } = await api(url);
    const { apply, conflicts } = mergeChange(op.base, op.patch, task);
    try {
      const { status, position, ...rest } = apply;
      let version = task.version as number;
      if (Object.keys(rest).length || (status !== undefined && position === undefined)) {
        const r = await api(url, { method: 'PATCH', body: { ...rest, ...(position === undefined && status !== undefined ? { status } : {}), version } });
        version = r.task.version;
      }
      if (position !== undefined) await api(`${url}/move`, { method: 'POST', body: { status: status ?? task.status, position, version } });
      return conflicts.length ? { id: op.id, label: op.label, wid: op.wid, taskId: op.taskId, conflicts } : null;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409) || attempt >= 2) throw e; // someone wrote in between: merge again
    }
  }
}

let running: Promise<void> | null = null;
/** Replays the queue in order. Stops (keeping the rest) as soon as the server is unreachable. */
export function flush(): Promise<void> {
  running ??= (async () => {
    useQueue.setState({ flushing: true });
    let sent = 0;
    try {
      while (navigator.onLine) {
        const [op] = load<Op[]>(QUEUE_KEY, []);
        if (!op) break;
        let problem: Problem | null = null;
        try {
          problem = await replay(op);
          sent++;
        } catch (e) {
          if (isUnreachable(e) || (e as ApiError).status === 401) break;
          problem = { id: op.id, label: op.label, wid: op.wid, error: (e as Error).message }; // e.g. deleted or no longer permitted
        }
        save(load<Op[]>(QUEUE_KEY, []).filter((o) => o.id !== op.id));
        if (problem) useQueue.setState((s) => ({ problems: [...s.problems, problem!] }));
      }
    } finally {
      useQueue.setState({ flushing: false });
      if (sent) for (const key of ['tasks', 'task', 'project', 'dash', 'milestones']) void client?.invalidateQueries({ queryKey: [key] });
    }
  })().finally(() => {
    // Cleared here, not inside the function: when there is nothing to await the body finishes before `running` is assigned.
    running = null;
  });
  return running;
}

/** Restores cached data at start-up and keeps the cache and the queue up to date. */
export function startOffline(qc: QueryClient, userId: string) {
  client = qc;
  const cached = load<{ userId: string; entries: [unknown[], unknown, number][] } | null>(CACHE_KEY, null);
  if (cached?.userId === userId) {
    for (const [key, data, at] of cached.entries) if (qc.getQueryData(key) === undefined) qc.setQueryData(key, data, { updatedAt: at });
  } else {
    // another account used this browser: never show or send its data
    localStorage.removeItem(CACHE_KEY);
    if (cached) save([]);
  }
  let timer: number | undefined;
  const persist = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (!localStorage.getItem('sl-user')) return; // signed out: never write data back
    const entries = qc
      .getQueryCache()
      .getAll()
      .filter((q) => q.state.data !== undefined && PERSIST.has(String(q.queryKey[0])))
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .map((q) => [q.queryKey, q.state.data, q.state.dataUpdatedAt]);
    while (entries.length && JSON.stringify(entries).length > MAX_CACHE_CHARS) entries.pop();
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ userId, entries }));
    } catch {
      /* storage full: offline reading is best effort */
    }
  };
  // Throttled, not debounced: constant cache activity must not postpone saving. Leaving the page saves immediately.
  const unsubscribe = qc.getQueryCache().subscribe(() => {
    timer ??= window.setTimeout(persist, 400);
  });
  addEventListener('pagehide', persist);
  const retry = () => void (pendingTaskChanges() && flush());
  addEventListener('online', retry);
  const interval = window.setInterval(retry, 5000);
  retry();
  return () => {
    unsubscribe();
    window.clearTimeout(timer);
    window.clearInterval(interval);
    removeEventListener('online', retry);
    removeEventListener('pagehide', persist);
  };
}
