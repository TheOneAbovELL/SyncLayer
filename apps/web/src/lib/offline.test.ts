import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.fn();
vi.mock('./api', () => ({
  api: (...a: unknown[]) => api(...a),
  ApiError: class ApiError extends Error {
    constructor(public status: number) {
      super('api');
    }
  },
}));
const online = (v: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v });

describe('offline queue', () => {
  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    vi.resetModules();
  });

  it('keeps working after a flush that had nothing to wait for (offline), then sends on reconnect', async () => {
    const q = await import('./offline');
    online(false);
    await q.createTask('w', 'p', { title: 'Train' });
    await q.flush(); // returns without awaiting anything: must not leave the queue stuck
    expect(q.pendingTaskChanges()).toBe(1);
    online(true);
    api.mockResolvedValue({});
    await q.flush();
    expect(api).toHaveBeenCalledWith('/workspaces/w/projects/p/tasks', expect.objectContaining({ method: 'POST' }));
    expect(q.pendingTaskChanges()).toBe(0);
  });

  it('keeps the change when the server is unreachable and drops it, with a note, when the server refuses it', async () => {
    const q = await import('./offline');
    const { ApiError } = await import('./api');
    online(false);
    await q.createTask('w', 'p', { title: 'Later' });
    online(true);
    api.mockRejectedValue(new TypeError('network'));
    await q.flush();
    expect(q.pendingTaskChanges()).toBe(1);
    api.mockRejectedValue(new (ApiError as unknown as new (s: number) => Error)(403));
    await q.flush();
    expect(q.pendingTaskChanges()).toBe(0);
    expect(q.useQueue.getState().problems).toHaveLength(1);
  });
});
