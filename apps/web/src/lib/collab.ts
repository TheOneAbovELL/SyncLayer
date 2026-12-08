import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import { api, getToken, refresh } from './api';
import type { SyncState } from '@synclayer/shared';

/**
 * Offline-first collaboration session for one document.
 *
 * Three distinct layers (never conflated in the UI):
 *   1. Local persistence  – IndexedDB (y-indexeddb) holds every update; survives refresh/offline.
 *   2. Transport          – y-websocket sends/receives Yjs updates when connected.
 *   3. Server durability  – the server acks (message type 5) only after updates are written to MongoDB.
 * "synced" is shown only after (3). A flag in localStorage records "unacknowledged local changes" so a
 * refresh while offline still shows "pending".
 */
export interface CollabSession {
  doc: Y.Doc;
  provider: WebsocketProvider | null;
  state: SyncState;
  localReady: boolean;
  storageError: boolean;
  peers: { name: string; color: string; clientId: number }[];
  detail: string;
}

const MSG_FLUSH = 5,
  MSG_READONLY = 6;
const wsBase = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`;
const pendingKey = (id: string) => `sl-pending-${id}`;
const hasPending = (id: string) => {
  try {
    return localStorage.getItem(pendingKey(id)) === '1';
  } catch {
    return false;
  }
};
const setPending = (id: string, v: boolean) => {
  try {
    v ? localStorage.setItem(pendingKey(id), '1') : localStorage.removeItem(pendingKey(id));
  } catch {
    /* storage unavailable */
  }
};

export function useCollab(docId: string, user: { name: string; color: string }, enabled = true) {
  const [s, setS] = useState<CollabSession>({ doc: null as never, provider: null, state: 'offline', localReady: false, storageError: false, peers: [], detail: '' });
  const ref = useRef<{ doc: Y.Doc; provider: WebsocketProvider } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const doc = new Y.Doc();
    let readOnlyRejected = false,
      pending = hasPending(docId),
      connected = false,
      serverSynced = false,
      authFailed = false,
      errCount = 0,
      storageError = false,
      localReady = false,
      flushTimer: ReturnType<typeof setTimeout> | undefined,
      destroyed = false;
    let idb: IndexeddbPersistence | null = null;
    try {
      idb = new IndexeddbPersistence(`synclayer-doc-${docId}`, doc);
    } catch {
      storageError = true;
    }
    const provider = new WebsocketProvider(wsBase(), docId, doc, { params: { token: getToken() ?? '' }, connect: false, resyncInterval: 20000 });
    provider.messageHandlers[MSG_FLUSH] = () => {
      /* handled via raw listener below */
    };
    provider.messageHandlers[MSG_READONLY] = () => {};
    if (import.meta.env.DEV || localStorage.getItem('sl-e2e') === '1') (window as any).__slProvider = provider; // opt-in hook so E2E can sever the socket (Chromium offline mode does not close open WebSockets)

    const compute = (): SyncState => {
      if (!connected) return pending ? 'pending' : localReady ? 'saved-local' : 'offline';
      if (!serverSynced || pending) return pending && serverSynced ? 'syncing' : 'syncing';
      return 'synced';
    };
    const peersFrom = () =>
      [...provider.awareness.getStates().entries()]
        .filter(([id, st]) => id !== doc.clientID && (st as any).user)
        .map(([id, st]) => ({ clientId: id, ...((st as any).user as { name: string; color: string }) }));
    const push = () => {
      let detail = '';
      if (readOnlyRejected) detail = 'You only have view access: your changes were not saved on the server.';
      else if (authFailed) detail = 'Session expired. Your edits are saved on this device; sign in again to sync.';
      else if (storageError) detail = 'Local storage unavailable: edits are only kept in memory until synced.';
      else if (!connected && pending) detail = 'Offline: changes are saved on this device and will sync when you reconnect.';
      setS({ doc, provider, state: authFailed || readOnlyRejected ? 'failed' : compute(), localReady, storageError, peers: peersFrom(), detail });
    };
    const requestAck = () => {
      clearTimeout(flushTimer);
      flushTimer = setTimeout(() => {
        const ws = provider.ws;
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(new Uint8Array([MSG_FLUSH]));
      }, 150);
    };

    const onLocal = (_u: Uint8Array, origin: unknown) => {
      if (origin === provider || origin === idb) return;
      pending = true;
      setPending(docId, true);
      if (connected && serverSynced) requestAck();
      push();
    };
    doc.on('update', onLocal);
    provider.awareness.setLocalStateField('user', user);
    provider.awareness.on('change', push);
    idb?.whenSynced.then(
      () => {
        localReady = true;
        push();
      },
      () => {
        storageError = true;
        push();
      },
    );

    provider.on('status', ({ status }: { status: string }) => {
      connected = status === 'connected';
      if (connected) {
        errCount = 0;
        authFailed = false;
        provider.ws?.addEventListener('message', (e: MessageEvent) => {
          const b = new Uint8Array(e.data as ArrayBuffer);
          if (b[0] === MSG_FLUSH && b[1] === 1) {
            pending = false;
            setPending(docId, false);
            push();
          }
          if (b[0] === MSG_READONLY) {
            readOnlyRejected = true;
            push();
          }
        });
      } else serverSynced = false;
      push();
    });
    provider.on('sync', (isSynced: boolean) => {
      serverSynced = isSynced;
      if (isSynced) requestAck();
      push();
    }); // after state exchange: confirm everything local is durable
    provider.on('connection-error', async () => {
      errCount++;
      if (!navigator.onLine) return;
      if (errCount >= 2) {
        if (!(await refresh())) {
          authFailed = true;
          provider.disconnect();
          push();
        }
      }
      provider.params.token = getToken() ?? '';
    });
    provider.on('connection-close', () => {
      if (navigator.onLine)
        refresh().then((ok) => {
          if (ok && !destroyed) provider.params.token = getToken() ?? '';
        });
    });
    const goOnline = () => {
      if (!authFailed) provider.connect();
    };
    const goOffline = () => {
      push();
    };
    addEventListener('online', goOnline);
    addEventListener('offline', goOffline);
    // Ensure a fresh token before the first connection.
    (async () => {
      if (!getToken()) await refresh();
      provider.params.token = getToken() ?? '';
      if (navigator.onLine) provider.connect();
    })();
    ref.current = { doc, provider };
    push();
    return () => {
      destroyed = true;
      clearTimeout(flushTimer);
      removeEventListener('online', goOnline);
      removeEventListener('offline', goOffline);
      provider.awareness.setLocalState(null);
      provider.destroy();
      idb?.destroy();
      doc.destroy();
    };
  }, [docId, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}

export const STATE_LABEL: Record<SyncState, string> = {
  'saved-local': 'Saved on this device',
  pending: 'Pending sync',
  syncing: 'Syncing…',
  synced: 'Synced with server',
  failed: 'Sync failed',
  offline: 'Offline',
};
export async function fetchDoc(wid: string, id: string) {
  return api(`/workspaces/${wid}/documents/${id}`);
}
