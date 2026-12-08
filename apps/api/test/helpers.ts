import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/core/db.js';
import { attachCollab } from '../src/collab/server.js';

export interface Ctx { app: ReturnType<typeof createApp>; server: http.Server; port: number; stop: () => Promise<void> }
export async function boot(): Promise<Ctx> {
  await connectDb();
  const app = createApp(); const server = http.createServer(app); const collab = attachCollab(server);
  await new Promise<void>((r) => server.listen(0, r));
  return { app, server, port: (server.address() as AddressInfo).port, stop: async () => { await collab.close(); server.close(); await disconnectDb(); } };
}
let n = 0;
export async function signup(app: Ctx['app'], name = 'User') {
  const email = `u${Date.now()}${n++}@test.dev`;
  const r = await request(app).post('/api/v1/auth/register').send({ email, name, password: 'correct-horse-battery' }).expect(201);
  return { email, token: r.body.accessToken as string, id: r.body.user.id as string, auth: { Authorization: `Bearer ${r.body.accessToken}` } };
}
export type U = Awaited<ReturnType<typeof signup>>;

/** Minimal y-websocket-compatible client used to test the gateway end to end. */
export class TestClient {
  doc = new Y.Doc(); awareness = new awarenessProtocol.Awareness(this.doc); ws!: WebSocket; synced = false; closeCode?: number;
  constructor(private port: number, private docId: string, private token: string) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/collab/${this.docId}?token=${this.token}`); this.ws.binaryType = 'arraybuffer';
      this.ws.on('unexpected-response', (_q, res) => reject(new Error(`HTTP ${res.statusCode}`)));
      this.ws.on('error', reject);
      this.ws.on('close', (c) => { this.closeCode = c; });
      this.ws.on('open', () => {
        const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeSyncStep1(e, this.doc); this.ws.send(encoding.toUint8Array(e));
      });
      this.ws.on('message', (d: ArrayBuffer) => {
        const dec = decoding.createDecoder(new Uint8Array(d)); const t = decoding.readVarUint(dec);
        if (t === 0) { const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); const st = sync.readSyncMessage(dec, e, this.doc, this); if (encoding.length(e) > 1) this.ws.send(encoding.toUint8Array(e)); if (st === 1) { this.synced = true; resolve(); } }
        else if (t === 1) awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
      });
      this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === this || this.ws.readyState !== WebSocket.OPEN) return;
        const e = encoding.createEncoder(); encoding.writeVarUint(e, 1); encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(this.awareness, added.concat(updated, removed))); this.ws.send(encoding.toUint8Array(e));
      });
      this.doc.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === this || this.ws.readyState !== WebSocket.OPEN) return;
        const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeUpdate(e, u); this.ws.send(encoding.toUint8Array(e));
      });
    });
  }
  /** Simulate a network drop (offline). Local edits continue on this.doc. */
  drop() { this.ws.terminate(); }
  close() { this.ws.close(); }
  text() { return this.doc.getText('t').toString(); }
}
export const until = async (fn: () => boolean | Promise<boolean>, ms = 8000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout waiting for condition'); };
