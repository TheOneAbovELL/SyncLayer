// The Vercel deployment shape: two separate server processes sharing MongoDB and Redis, with people split between them.
// Needs real services:  MONGODB_URI=mongodb://127.0.0.1:27018/?directConnection=true REDIS_URL=redis://127.0.0.1:6380
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { Redis } from 'ioredis';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { TestClient, until } from './helpers.js';
import { loadConfig } from '../src/core/config.js';
import { FRAGMENT } from '../src/collab/persistence.js';

const MONGO = process.env.MONGODB_URI;
const REDIS = process.env.REDIS_URL;
const [PORT_A, PORT_B] = [4311, 4312];
const SECRET = 'cron-secret-for-tests';

describe('Vercel configuration', () => {
  const base = { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'app.example.test', MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b', REDIS_URL: 'rediss://x:1' };
  it('fills in what the platform dictates', () => {
    const c = loadConfig({ ...base, SMTP_HOST: '', STORAGE_DRIVER: '' });
    expect([c.NODE_ENV, c.STORAGE_DRIVER, c.APP_URL, c.CORS_ORIGIN, c.MAX_UPLOAD_BYTES, c.MAIL_DRIVER]).toEqual(['production', 'mongo', 'https://app.example.test', 'https://app.example.test', 4194304, 'mock']);
    expect(loadConfig({ ...base, SMTP_HOST: 'smtp.example.test' }).MAIL_DRIVER).toBe('smtp');
  });
  it('refuses settings that cannot work there', () => {
    expect(() => loadConfig({ ...base, REDIS_URL: 'https://rest.example.test' })).toThrow(/REDIS_URL/);
    expect(() => loadConfig({ ...base, REDIS_URL: undefined })).toThrow(/REDIS_URL/);
    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 'local' })).toThrow(/disk/);
    expect(() => loadConfig({ ...base, MAX_UPLOAD_BYTES: '10485760' })).toThrow(/MAX_UPLOAD_BYTES/);
  });
});

describe.runIf(!!MONGO && !!REDIS)('two serverless instances', () => {
  const uri = MONGO ? Object.assign(new URL(MONGO), { pathname: `/synclayer_vercel_${Date.now()}` }).toString() : '';
  const procs: ChildProcess[] = [];
  const logs: string[] = [];
  let db: mongoose.Connection;
  let owner: { token: string; id: string }, mate: { token: string; id: string };
  let wid: string, docId: string;

  const call = async (port: number, path: string, opts: { token?: string; method?: string; body?: unknown; form?: FormData; headers?: Record<string, string> } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers: { ...(opts.token && { Authorization: `Bearer ${opts.token}` }), ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    let json: any = {};
    try {
      json = JSON.parse(bytes.toString());
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, bytes };
  };
  const boot = (port: number) =>
    new Promise<void>((resolve, reject) => {
      const tsx = createRequire(import.meta.url).resolve('tsx/cli');
      const p = spawn(process.execPath, [tsx, fileURLToPath(new URL('./vercel-instance.ts', import.meta.url))], {
        env: { ...process.env, VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'app.example.test', PORT: String(port), MONGODB_URI: uri, REDIS_URL: REDIS, JWT_ACCESS_SECRET: 'test-access-secret', JWT_REFRESH_SECRET: 'test-refresh-secret', AUTH_RATE_LIMIT: '12', CRON_SECRET: SECRET, LOG_LEVEL: 'warn', SMTP_HOST: '' },
      });
      procs.push(p);
      p.stdout.on('data', (d) => (String(d).includes('instance-ready') ? resolve() : logs.push(String(d))));
      p.stderr.on('data', (d) => logs.push(String(d)));
      p.on('exit', (code) => reject(new Error(`instance exited ${code}: ${logs.join('').slice(-1500)}`)));
    });
  const clearLimits = async () => {
    const r = new Redis(REDIS!);
    const keys = await r.keys('synclayer:rate:*');
    if (keys.length) await r.del(...keys);
    r.disconnect();
  };

  beforeAll(async () => {
    await clearLimits();
    await boot(PORT_A);
    await boot(PORT_B);
    db = await mongoose.createConnection(uri).asPromise();
    const register = async (name: string) => {
      const r = await call(PORT_A, '/api/v1/auth/register', { body: { email: `${name}${Date.now()}@test.dev`, name, password: 'correct-horse-battery' } });
      return { token: r.json.accessToken as string, id: r.json.user.id as string, email: r.json.user.email as string };
    };
    owner = await register('owner');
    const second = await register('mate');
    mate = second;
    wid = (await call(PORT_A, '/api/v1/workspaces', { token: owner.token, body: { name: 'Split' } })).json.workspace._id;
    await call(PORT_A, `/api/v1/workspaces/${wid}/invitations`, { token: owner.token, body: { email: second.email, role: 'member' } });
    let text = '';
    await until(async () => {
      const job = await db.db!.collection('outboxjobs').findOne({ 'payload.to': second.email, 'payload.text': /invit/i });
      text = job?.payload.text ?? '';
      return job?.status === 'done'; // delivered with no worker process
    });
    await call(PORT_B, '/api/v1/invitations/accept', { token: mate.token, body: { token: /#token=([\w-]+)/.exec(text)![1] } });
    docId = (await call(PORT_A, `/api/v1/workspaces/${wid}/documents`, { token: owner.token, body: { title: 'Across' } })).json.document._id;
  }, 120_000);
  afterAll(async () => {
    procs.forEach((p) => p.removeAllListeners('exit').kill());
    await db?.dropDatabase();
    await db?.close();
    await clearLimits();
  });

  it('edits and presence cross instances, and are stored', async () => {
    const x = new TestClient(PORT_A, docId, owner.token);
    await x.connect();
    x.awareness.setLocalStateField('user', { name: 'Owner' });
    x.doc.getText('t').insert(0, 'from A. ');
    const y = new TestClient(PORT_B, docId, mate.token);
    await y.connect();
    await until(() => y.text().includes('from A.'));
    await until(() => [...y.awareness.getStates().values()].some((s) => (s as any).user?.name === 'Owner')); // was there before B opened the document
    y.awareness.setLocalStateField('user', { name: 'Mate' });
    await until(() => [...x.awareness.getStates().values()].some((s) => (s as any).user?.name === 'Mate'));
    y.doc.getText('t').insert(y.text().length, 'from B.');
    x.doc.getText('t').insert(0, 'again A. ');
    await until(() => x.text() === y.text() && x.text().includes('from B.') && x.text().includes('again A.'));
    y.close();
    await until(() => ![...x.awareness.getStates().values()].some((s) => (s as any).user?.name === 'Mate'));
    x.close();
    const fresh = new TestClient(PORT_B, docId, mate.token); // reads what was stored
    await fresh.connect();
    await until(() => fresh.text().includes('from B.') && fresh.text().includes('again A.'));
    fresh.close();
  });

  it('a restore on one instance reaches editors on the other', async () => {
    const y = new TestClient(PORT_B, docId, mate.token);
    await y.connect();
    const body = () => y.doc.getXmlFragment(FRAGMENT).toString(); // where the editor keeps its content
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText('worth keeping')]);
    y.doc.getXmlFragment(FRAGMENT).insert(0, [paragraph]);
    const versions = `/api/v1/workspaces/${wid}/documents/${docId}/versions`;
    await new Promise((r) => setTimeout(r, 500));
    await call(PORT_B, versions, { token: mate.token, body: { label: 'good' } });
    const version = (await call(PORT_A, versions, { token: owner.token })).json.versions.find((v: any) => v.label === 'good');
    y.doc.getXmlFragment(FRAGMENT).delete(0, y.doc.getXmlFragment(FRAGMENT).length);
    await new Promise((r) => setTimeout(r, 500));
    expect(body()).not.toContain('worth keeping');
    const restored = await call(PORT_A, `${versions}/${version._id}/restore`, { token: owner.token, method: 'POST' });
    expect(restored.status).toBeLessThan(300);
    await until(() => body().includes('worth keeping'));
    y.close();
  });

  it('a mention made on one instance is announced to a socket on the other', async () => {
    const seen: string[] = [];
    const events = new WebSocket(`ws://127.0.0.1:${PORT_B}/events?token=${mate.token}`);
    events.on('message', (d) => seen.push(JSON.parse(String(d)).type));
    await new Promise((r) => events.once('open', r));
    await call(PORT_A, `/api/v1/workspaces/${wid}/comments`, { token: owner.token, body: { targetType: 'document', targetId: docId, body: 'please look', mentions: [mate.id] } });
    await until(() => seen.includes('notification'));
    events.close();
  });

  it('a file uploaded to one instance downloads from the other', async () => {
    const form = new FormData();
    form.set('file', new Blob(['kept in the database'], { type: 'text/plain' }), 'note.txt');
    const up = await call(PORT_A, `/api/v1/workspaces/${wid}/files`, { token: owner.token, form });
    expect(up.status).toBe(201);
    const down = await call(PORT_B, `/api/v1/workspaces/${wid}/files/${up.json.file.id}`, { token: mate.token });
    expect(down.bytes.toString()).toBe('kept in the database');
  });

  it('trashing a document disconnects editors on the other instance', async () => {
    const id = (await call(PORT_A, `/api/v1/workspaces/${wid}/documents`, { token: owner.token, body: { title: 'Short lived' } })).json.document._id;
    const y = new TestClient(PORT_B, id, mate.token);
    await y.connect();
    await call(PORT_A, `/api/v1/workspaces/${wid}/documents/${id}`, { token: owner.token, method: 'DELETE' });
    await until(() => y.closeCode === 4403);
  });

  it('the scheduled job endpoint needs its secret', async () => {
    expect((await call(PORT_A, '/api/cron/jobs')).status).toBe(404);
    expect((await call(PORT_A, '/api/cron/jobs', { headers: { Authorization: 'Bearer wrong' } })).status).toBe(404);
    const ok = await call(PORT_A, '/api/cron/jobs', { headers: { Authorization: `Bearer ${SECRET}` } });
    expect(ok.status).toBe(200);
    expect(ok.json).toHaveProperty('delivered');
  });

  it('sign-in attempts are counted across instances, not per instance', async () => {
    await clearLimits();
    let accepted = 0;
    for (let i = 0; i < 30; i++) {
      const r = await call(i % 2 ? PORT_A : PORT_B, '/api/v1/auth/login', { body: { email: 'nobody@test.dev', password: 'wrong-password-123' } });
      if (r.status === 429) break;
      accepted++;
    }
    expect(accepted).toBe(12);
  });
});
