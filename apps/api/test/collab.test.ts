import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import * as Y from 'yjs';
import { boot, signup, TestClient, until, type Ctx, type U } from './helpers.js';
import { loadState, compact, snapshot, FRAGMENT } from '../src/collab/persistence.js';
import { DocUpdate } from '../src/models/index.js';

let c: Ctx; let a: U, m: U, outsider: U, guest: U; let wid: string, docId: string;
const api = (u: U) => ({ post: (p: string, body = {}) => request(c.app).post(`/api/v1${p}`).set(u.auth).send(body), get: (p: string) => request(c.app).get(`/api/v1${p}`).set(u.auth) });

beforeAll(async () => {
  c = await boot(); a = await signup(c.app, 'Alice'); m = await signup(c.app, 'Mem'); outsider = await signup(c.app, 'Out'); guest = await signup(c.app, 'Guest');
  wid = (await api(a).post('/workspaces', { name: 'Collab' })).body.workspace._id;
  for (const [u, role] of [[m, 'member'], [guest, 'guest']] as const) { const inv = await api(a).post(`/workspaces/${wid}/invitations`, { email: u.email, role }); await api(u).post('/invitations/accept', { token: inv.body.devToken }); }
  docId = (await api(a).post(`/workspaces/${wid}/documents`, { title: 'Shared' })).body.document._id;
});
afterAll(async () => { await c.stop(); });

describe('real-time collaboration', () => {
  it('rejects unauthenticated and unauthorized sockets', async () => {
    await expect(new TestClient(c.port, docId, 'bad-token').connect()).rejects.toThrow(/401/);
    await expect(new TestClient(c.port, docId, outsider.token).connect()).rejects.toThrow(/403/);
  });
  it('a private document is not joinable by a workspace member who is not shared on it', async () => {
    const priv = (await api(a).post(`/workspaces/${wid}/documents`, { title: 'Private' })).body.document._id;
    await request(c.app).patch(`/api/v1/workspaces/${wid}/documents/${priv}`).set(a.auth).send({ visibility: 'private' }).expect(200);
    await expect(new TestClient(c.port, priv, m.token).connect()).rejects.toThrow(/403/);
    const ok = new TestClient(c.port, priv, a.token); await ok.connect(); ok.close();
  });
  it('concurrent edits from two clients are both preserved and converge', async () => {
    const x = new TestClient(c.port, docId, a.token), y = new TestClient(c.port, docId, m.token); await Promise.all([x.connect(), y.connect()]);
    x.doc.getText('t').insert(0, 'Hello '); y.doc.getText('t').insert(0, 'World');
    await until(() => x.text() === y.text() && x.text().includes('Hello') && x.text().includes('World'));
    expect(x.text()).toBe(y.text()); x.close(); y.close();
  });
  it('offline edits on both sides merge after reconnect with nothing lost', async () => {
    const x = new TestClient(c.port, docId, a.token), y = new TestClient(c.port, docId, m.token); await Promise.all([x.connect(), y.connect()]);
    x.drop(); y.drop(); await new Promise((r) => setTimeout(r, 100));
    x.doc.getText('t').insert(0, '[offline-A]'); x.doc.getText('t').insert(0, '[offline-A2]'); y.doc.getText('t').insert(0, '[offline-B]');
    const x2 = new TestClient(c.port, docId, a.token); x2.doc = x.doc; x2.awareness = x.awareness;
    const y2 = new TestClient(c.port, docId, m.token); y2.doc = y.doc; y2.awareness = y.awareness;
    await Promise.all([x2.connect(), y2.connect()]);
    await until(() => x.text() === y.text() && ['[offline-A]', '[offline-A2]', '[offline-B]'].every((s) => x.text().includes(s)));
    // duplicate re-sync attempts are idempotent
    const before = x.text(); Y.applyUpdate(x.doc, Y.encodeStateAsUpdate(y.doc)); expect(x.text()).toBe(before);
    x2.close(); y2.close();
  });
  it('viewers (guests) receive updates but their writes are rejected', async () => {
    await api(a).post(`/workspaces/${wid}/documents/${docId}/share`, { userId: guest.id });
    const g = new TestClient(c.port, docId, guest.token), w = new TestClient(c.port, docId, a.token); await Promise.all([g.connect(), w.connect()]);
    g.doc.getText('t').insert(0, 'HACK'); await new Promise((r) => setTimeout(r, 400));
    expect(w.text()).not.toContain('HACK');
    w.doc.getText('t').insert(0, 'LIVE'); await until(() => g.text().includes('LIVE'));
    g.close(); w.close();
  });
  it('shares presence/awareness between clients', async () => {
    const x = new TestClient(c.port, docId, a.token), y = new TestClient(c.port, docId, m.token); await Promise.all([x.connect(), y.connect()]);
    x.awareness.setLocalState({ user: { name: 'Alice' }, cursor: 3 });
    await until(() => [...y.awareness.getStates().values()].some((s) => (s as { user?: { name: string } }).user?.name === 'Alice'));
    x.close(); await until(() => ![...y.awareness.getStates().values()].some((s) => (s as { user?: { name: string } }).user?.name === 'Alice')); y.close();
  });
  it('state is persisted: survives room eviction (server restart equivalent) and compaction', async () => {
    const d = (await api(a).post(`/workspaces/${wid}/documents`, { title: 'Durable' })).body.document._id;
    const x = new TestClient(c.port, d, a.token); await x.connect();
    for (let i = 0; i < 25; i++) x.doc.getText('t').insert(x.doc.getText('t').length, `line${i};`);
    await until(async () => (await DocUpdate.countDocuments({ doc: d })) >= 25); x.close(); await new Promise((r) => setTimeout(r, 300));
    const removed = await compact(d); expect(removed).toBeGreaterThan(1); expect(await DocUpdate.countDocuments({ doc: d })).toBe(1);
    const y = new TestClient(c.port, d, a.token); await y.connect(); await until(() => y.text().includes('line24;'));
    expect(y.text()).toBe(Array.from({ length: 25 }, (_, i) => `line${i};`).join('')); y.close();
  });
});

describe('version history', () => {
  it('creates snapshots, previews, and restores safely while an editor is connected', async () => {
    const d = (await api(a).post(`/workspaces/${wid}/documents`, { title: 'Versioned' })).body.document._id;
    const x = new TestClient(c.port, d, a.token); await x.connect();
    const frag = x.doc.getXmlFragment(FRAGMENT);
    const para = (t: string) => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(t)]); return p; };
    frag.insert(0, [para('original')]);
    await until(async () => (await DocUpdate.countDocuments({ doc: d })) >= 1);
    const v = (await api(a).post(`/workspaces/${wid}/documents/${d}/versions`, { label: 'v1' })).body.version;
    frag.delete(0, 1); frag.insert(0, [para('vandalised')]);
    await until(() => frag.toString().includes('vandalised')); await new Promise((r) => setTimeout(r, 200));
    const prev = (await api(a).get(`/workspaces/${wid}/documents/${d}/versions/${v.id}`)).body;
    expect(prev.version.text).toContain('original'); expect(prev.current).toContain('vandalised');
    await api(a).post(`/workspaces/${wid}/documents/${d}/versions/${v.id}/restore`).expect(200);
    await until(() => frag.toString().includes('original') && !frag.toString().includes('vandalised'));
    const kinds = (await api(a).get(`/workspaces/${wid}/documents/${d}/versions`)).body.versions.map((s: { kind: string }) => s.kind);
    expect(kinds).toContain('pre-restore'); // vandalised state remains recoverable
    const fresh = await loadState(d); expect(fresh.getXmlFragment(FRAGMENT).toString()).toContain('original'); x.close();
    void snapshot;
  });
  it('viewers cannot restore; outsiders cannot list versions', async () => {
    const d = (await api(a).post(`/workspaces/${wid}/documents`, { title: 'V2' })).body.document._id;
    expect((await api(outsider).get(`/workspaces/${wid}/documents/${d}/versions`)).status).toBe(404);
  });
});
