import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { verifyAccess } from '../core/security.js';
import { docAccess } from '../modules/doc-access.js';
import { loadState, appendUpdate, plainText, applySnapshotTo } from './persistence.js';
import { Doc } from '../models/index.js';
import { logger } from '../core/logger.js';
import { bus } from '../core/events.js';
import { presence } from './presence.js';
import { metrics } from '../core/metrics.js';

const MSG_SYNC = 0,
  MSG_AWARENESS = 1,
  MSG_FLUSH = 5,
  MSG_READONLY = 6; // MSG_FLUSH: client asks "are all my updates durable?"; server answers [5, ok]
const MAX_PAYLOAD = 2 * 1024 * 1024;
const RECHECK_MS = 30_000;
const MAX_MSGS_PER_SEC = 300;

interface Room {
  id: string;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, { userId: string; write: boolean; clientIds: Set<number> }>;
  dirty: boolean;
  closed: boolean;
  pending: Set<Promise<boolean>>;
  ready: Promise<void>;
}
const rooms = new Map<string, Room>();

function getRoom(id: string): Room {
  const r = rooms.get(id);
  if (r) return r;
  const ydoc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(ydoc);
  awareness.setLocalState(null); // server holds no presence of its own
  const room: Room = { id, ydoc, awareness, conns: new Map(), dirty: false, closed: false, pending: new Set(), ready: Promise.resolve() };
  room.ready = loadState(id).then((loaded) => {
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(loaded), 'load');
    loaded.destroy();
  });
  ydoc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === 'load') return;
    room.dirty = true;
    const who = origin instanceof Object && 'userId' in (origin as object) ? (origin as { userId: string }).userId : undefined;
    // Persist before fan-out is not required for CRDT convergence; failure is logged + counted and the update remains in memory/other clients.
    const p: Promise<boolean> = appendUpdate(id, update, who).then(
      () => true,
      (e) => {
        metrics.syncFailures++;
        logger.error({ err: e, doc: id }, 'persist update failed');
        return false;
      },
    );
    room.pending.add(p);
    void p.finally(() => room.pending.delete(p));
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    sync.writeUpdate(enc, update);
    const msg = encoding.toUint8Array(enc);
    for (const c of room.conns.keys()) send(c, msg);
  });
  awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    const changed = added.concat(updated, removed);
    if (origin instanceof WebSocket) {
      const c = room.conns.get(origin);
      if (c) {
        added.forEach((i) => c.clientIds.add(i));
        removed.forEach((i) => c.clientIds.delete(i));
      }
    }
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
    const msg = encoding.toUint8Array(enc);
    for (const c of room.conns.keys()) send(c, msg);
  });
  rooms.set(id, room);
  return room;
}
function send(ws: WebSocket, msg: Uint8Array) {
  if (ws.readyState === WebSocket.OPEN)
    ws.send(msg, (e) => {
      if (e) ws.close();
    });
}

/** Disconnects every editor of a document (it was moved to the trash). */
export function closeRoom(docId: string) {
  for (const ws of rooms.get(docId)?.conns.keys() ?? []) ws.close(4403, 'document removed');
}

/** Server-side restore: applied to the live room so connected editors converge. */
export async function restoreIntoRoom(docId: string, state: Uint8Array, userId: string) {
  let room = getRoom(docId);
  await room.ready;
  while (room.closed) {
    room = getRoom(docId);
    await room.ready;
  }
  applySnapshotTo(room.ydoc, state); // origin 'restore' -> persisted via update handler
  void userId;
}

async function flushPlainText(room: Room) {
  if (!room.dirty) return;
  room.dirty = false;
  await Doc.updateOne({ _id: room.id }, { plainText: plainText(room.ydoc) }).catch((e) => logger.error({ err: e }, 'plaintext flush failed'));
}

export function attachCollab(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const m = /^\/collab\/([a-f0-9]{24})$/.exec(url.pathname);
    const ev = url.pathname === '/events';
    if (!m && !ev) {
      socket.destroy();
      return;
    }
    const userId = verifyAccess(url.searchParams.get('token') ?? '');
    if (!userId) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    if (m) {
      docAccess(userId, m[1])
        .then(({ access }) => {
          if (!access.read) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
          wss.handleUpgrade(req, socket, head, (ws) => onCollab(ws, m[1], userId, access.write));
        })
        .catch(() => socket.destroy());
    } else wss.handleUpgrade(req, socket, head, (ws) => onEvents(ws, userId));
  });
  const timer = setInterval(() => rooms.forEach((r) => void flushPlainText(r)), 5000);
  timer.unref();
  return {
    close: async () => {
      clearInterval(timer);
      await Promise.all([...rooms.values()].map(flushPlainText));
      wss.clients.forEach((c) => c.close(1001));
      wss.close();
      rooms.clear();
    },
  };
}

async function onCollab(ws: WebSocket, docId: string, userId: string, write: boolean) {
  // Messages can arrive while a cold room is still loading from MongoDB; queue them instead of dropping.
  const early: ArrayBuffer[] = [];
  let handler: ((d: ArrayBuffer) => void) | null = null;
  ws.on('message', (d: ArrayBuffer) => {
    if (handler) handler(d);
    else early.push(d);
  });
  let room = getRoom(docId);
  await room.ready;
  // A room may have been evicted while we awaited; re-resolve so we never attach to a destroyed doc.
  while (room.closed) {
    room = getRoom(docId);
    await room.ready;
  }
  const conn = { userId, write, clientIds: new Set<number>() };
  room.conns.set(ws, conn);
  metrics.collabConnections++;
  ws.binaryType = 'arraybuffer';
  let alive = true,
    count = 0;
  const tick = setInterval(() => {
    count = 0;
  }, 1000);
  ws.on('pong', () => {
    alive = true;
  });
  const hb = setInterval(async () => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 30_000);
  const recheck = setInterval(async () => {
    // permissions are re-evaluated for long-lived sockets
    const { access } = await docAccess(userId, docId).catch(() => ({ access: { read: false, write: false } }));
    if (!access.read) ws.close(4403, 'access revoked');
    else conn.write = access.write;
  }, RECHECK_MS);

  handler = (data: ArrayBuffer) => {
    if (++count > MAX_MSGS_PER_SEC) return ws.close(4429, 'rate limit');
    try {
      const dec = decoding.createDecoder(new Uint8Array(data));
      const type = decoding.readVarUint(dec);
      if (type === MSG_SYNC) {
        const syncType = decoding.peekVarUint(dec);
        if (syncType !== 0 && !conn.write) {
          send(ws, new Uint8Array([MSG_READONLY]));
          return;
        } // viewers may request state but not push updates
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_SYNC);
        sync.readSyncMessage(dec, enc, room.ydoc, { userId });
        if (encoding.length(enc) > 1) send(ws, encoding.toUint8Array(enc));
      } else if (type === MSG_FLUSH) {
        // Ordered delivery means every update this client sent earlier is already in room.pending.
        void Promise.all([...room.pending]).then((r) => {
          const e = encoding.createEncoder();
          encoding.writeVarUint(e, MSG_FLUSH);
          encoding.writeVarUint(e, r.every(Boolean) ? 1 : 0);
          send(ws, encoding.toUint8Array(e));
        });
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(room.awareness, decoding.readVarUint8Array(dec), ws);
      }
    } catch (e) {
      metrics.syncFailures++;
      logger.warn({ err: e, doc: docId }, 'bad collab message');
    }
  };
  ws.on('close', () => {
    clearInterval(hb);
    clearInterval(tick);
    clearInterval(recheck);
    metrics.collabConnections--;
    room.conns.delete(ws);
    awarenessProtocol.removeAwarenessStates(room.awareness, [...conn.clientIds], null);
    if (!room.conns.size)
      void flushPlainText(room).then(() => {
        if (!room.conns.size) {
          room.closed = true;
          rooms.delete(docId);
          room.ydoc.destroy();
        }
      });
  });
  // Initial sync: step1 (server state vector) + current awareness
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MSG_SYNC);
  sync.writeSyncStep1(enc, room.ydoc);
  send(ws, encoding.toUint8Array(enc));
  const states = room.awareness.getStates();
  if (states.size) {
    const e2 = encoding.createEncoder();
    encoding.writeVarUint(e2, MSG_AWARENESS);
    encoding.writeVarUint8Array(e2, awarenessProtocol.encodeAwarenessUpdate(room.awareness, [...states.keys()]));
    send(ws, encoding.toUint8Array(e2));
  }
  for (const m of early.splice(0)) handler(m);
}

// ---- Durable-event + workspace presence channel (JSON). Presence is ephemeral (TTL), notifications are durable in MongoDB. ----
function onEvents(ws: WebSocket, userId: string) {
  let workspace: string | null = null;
  metrics.eventConnections++;
  const onUser = (event: string, payload: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: event, payload }));
  bus.on(`user:${userId}`, onUser);
  const beat = async () => {
    if (!workspace) return;
    await presence.touch(workspace, userId);
    ws.send(JSON.stringify({ type: 'presence', payload: await presence.list(workspace) }));
  };
  const iv = setInterval(() => void beat(), 15_000);
  ws.on('message', async (raw) => {
    if ((raw as Buffer).length > 1024) return ws.close(1009);
    try {
      const m = JSON.parse(String(raw));
      if (m.type === 'hello' && typeof m.workspaceId === 'string') {
        const { Membership } = await import('../models/index.js');
        if (await Membership.exists({ workspace: m.workspaceId, user: userId })) {
          workspace = m.workspaceId;
          await beat();
        } else ws.send(JSON.stringify({ type: 'error', payload: 'forbidden' }));
      } else if (m.type === 'ping') await beat();
    } catch {
      /* ignore malformed */
    }
  });
  ws.on('close', () => {
    clearInterval(iv);
    bus.off(`user:${userId}`, onUser);
    metrics.eventConnections--;
    if (workspace) void presence.leave(workspace, userId);
  });
}
