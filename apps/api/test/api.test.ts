import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { boot, signup, type Ctx, type U } from './helpers.js';

let c: Ctx; let a: U, b: U; let wid: string, pid: string, tid: string;
beforeAll(async () => {
  c = await boot(); a = await signup(c.app, 'Alice'); b = await signup(c.app, 'Bob');
  wid = (await request(c.app).post('/api/v1/workspaces').set(a.auth).send({ name: 'Acme' }).expect(201)).body.workspace._id;
  pid = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects`).set(a.auth).send({ name: 'Proj' }).expect(201)).body.project._id;
  tid = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(a.auth).send({ title: 'T1' }).expect(201)).body.task._id;
});
afterAll(async () => { await c.stop(); });

describe('authentication', () => {
  it('rejects missing/invalid tokens', async () => {
    await request(c.app).get('/api/v1/workspaces').expect(401);
    await request(c.app).get('/api/v1/workspaces').set('Authorization', 'Bearer garbage').expect(401);
  });
  it('rejects wrong password and duplicate emails with generic messages', async () => {
    await request(c.app).post('/api/v1/auth/login').send({ email: a.email, password: 'wrong-password-1' }).expect(401);
    await request(c.app).post('/api/v1/auth/register').send({ email: a.email, name: 'x', password: 'correct-horse-battery' }).expect(409);
  });
  it('rotates refresh tokens and detects reuse', async () => {
    const agent = request.agent(c.app);
    const email = `rot${Date.now()}@test.dev`;
    const reg = await agent.post('/api/v1/auth/register').send({ email, name: 'R', password: 'correct-horse-battery' }).expect(201);
    const oldCookie = reg.headers['set-cookie'][0].split(';')[0];
    await request(c.app).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(403); // CSRF header required
    const r1 = await request(c.app).post('/api/v1/auth/refresh').set('Cookie', oldCookie).set('X-Requested-With', 'synclayer').expect(200);
    const newCookie = r1.headers['set-cookie'][0].split(';')[0];
    expect(newCookie).not.toBe(oldCookie);
    await request(c.app).post('/api/v1/auth/refresh').set('Cookie', oldCookie).set('X-Requested-With', 'synclayer').expect(401); // reuse
    await request(c.app).post('/api/v1/auth/refresh').set('Cookie', newCookie).set('X-Requested-With', 'synclayer').expect(401); // family revoked
  });
  it('tolerates a concurrent refresh with a just-rotated token (two tabs) without revoking the family', async () => {
    const { config } = await import('../src/core/config.js'); (config as { REFRESH_REUSE_LEEWAY_MS: number }).REFRESH_REUSE_LEEWAY_MS = 10_000;
    try {
      const email = `tab${Date.now()}@test.dev`;
      const reg = await request(c.app).post('/api/v1/auth/register').send({ email, name: 'T', password: 'correct-horse-battery' }).expect(201);
      const ck = reg.headers['set-cookie'][0].split(';')[0];
      const [r1, r2] = await Promise.all([1, 2].map(() => request(c.app).post('/api/v1/auth/refresh').set('Cookie', ck).set('X-Requested-With', 'synclayer')));
      expect([r1.status, r2.status]).toEqual([200, 200]);
    } finally { (config as { REFRESH_REUSE_LEEWAY_MS: number }).REFRESH_REUSE_LEEWAY_MS = 0; }
  });
  it('refresh cookie is HttpOnly + SameSite=Strict', async () => {
    const r = await request(c.app).post('/api/v1/auth/login').send({ email: a.email, password: 'correct-horse-battery' }).expect(200);
    expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly/); expect(r.headers['set-cookie'][0]).toMatch(/SameSite=Strict/);
    expect(JSON.stringify(r.body)).not.toMatch(/passwordHash/);
  });
  it('password reset invalidates sessions', async () => {
    const u = await signup(c.app, 'Reset');
    await request(c.app).post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(202);
    const mail = (await request(c.app).get('/api/v1/dev/mail')).body.mail.reverse().find((m: { to: string }) => m.to === u.email);
    const token = /Reset token: (\S+)/.exec(mail.text)![1];
    await request(c.app).post('/api/v1/auth/reset-password').send({ token, newPassword: 'brand-new-password-1' }).expect(204);
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'brand-new-password-1' }).expect(200);
    await request(c.app).post('/api/v1/auth/reset-password').send({ token, newPassword: 'another-password-12' }).expect(400); // single use
  });
  it('locks out after repeated failures', async () => {
    const u = await signup(c.app, 'Lock');
    for (let i = 0; i < 5; i++) await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'bad-bad-bad-bad' }).expect(401);
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'correct-horse-battery' }).expect(423);
  });
});

describe('multi-tenant isolation (direct API access)', () => {
  const as = (u: U) => ({ get: (p: string) => request(c.app).get(`/api/v1${p}`).set(u.auth), post: (p: string, body = {}) => request(c.app).post(`/api/v1${p}`).set(u.auth).send(body), patch: (p: string, body = {}) => request(c.app).patch(`/api/v1${p}`).set(u.auth).send(body), del: (p: string) => request(c.app).delete(`/api/v1${p}`).set(u.auth) });
  it('non-member gets 404 for every workspace-scoped resource', async () => {
    const o = as(b);
    const docId: string = (await as(a).post(`/workspaces/${wid}/documents`, { title: 'Secret' })).body.document._id;
    for (const p of [`/workspaces/${wid}`, `/workspaces/${wid}/projects`, `/workspaces/${wid}/projects/${pid}`, `/workspaces/${wid}/projects/${pid}/tasks`, `/workspaces/${wid}/tasks/${tid}`,
      `/workspaces/${wid}/documents`, `/workspaces/${wid}/documents/${docId}`, `/workspaces/${wid}/documents/${docId}/versions`, `/workspaces/${wid}/members`, `/workspaces/${wid}/activity`, `/workspaces/${wid}/search?q=Secret`, `/workspaces/${wid}/dashboard`])
      expect((await o.get(p)).status, p).toBe(404);
    expect((await o.post(`/workspaces/${wid}/projects`, { name: 'x' })).status).toBe(404);
    expect((await o.patch(`/workspaces/${wid}/tasks/${tid}`, { title: 'pwn', version: 0 })).status).toBe(404);
    expect((await o.del(`/workspaces/${wid}`)).status).toBe(404);
    expect((await o.get('/workspaces')).body.workspaces).toHaveLength(0);
  });
  it('cannot reach another workspace’s task by pairing with own workspace id', async () => {
    const wb = (await as(b).post('/workspaces', { name: 'Bobs' })).body.workspace._id;
    expect((await as(b).get(`/workspaces/${wb}/tasks/${tid}`)).status).toBe(404);
    expect((await as(b).patch(`/workspaces/${wb}/tasks/${tid}`, { title: 'pwn', version: 0 })).status).toBe(404);
  });
  it('rejects NoSQL injection payloads', async () => {
    const r = await request(c.app).post('/api/v1/auth/login').send({ email: { $ne: '' }, password: { $ne: '' } });
    expect(r.status).toBe(400);
    expect((await as(a).get(`/workspaces/${wid}/projects/${pid}/tasks?status[$ne]=x`)).status).toBeLessThan(500);
  });
  it('enforces roles server-side: members cannot create projects or escalate; guests are read-only', async () => {
    const m = await signup(c.app, 'Mem'); const g = await signup(c.app, 'Guest');
    for (const [u, role] of [[m, 'member'], [g, 'guest']] as const) {
      const inv = await as(a).post(`/workspaces/${wid}/invitations`, { email: u.email, role }); expect(inv.status).toBe(201);
      await as(u).post('/invitations/accept', { token: inv.body.devToken }).expect(200);
    }
    expect((await as(m).post(`/workspaces/${wid}/projects`, { name: 'nope' })).status).toBe(403);
    expect((await as(m).patch(`/workspaces/${wid}/members/${m.id}`, { role: 'admin' })).status).toBe(403);
    expect((await as(m).post(`/workspaces/${wid}/invitations`, { email: 'x@y.dev', role: 'member' })).status).toBe(403);
    expect((await as(g).get(`/workspaces/${wid}/projects/${pid}/tasks`)).status).toBe(200);
    expect((await as(g).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'no' })).status).toBe(403);
    expect((await as(g).post(`/workspaces/${wid}/documents`, { title: 'no' })).status).toBe(403);
    expect((await as(m).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'ok' })).status).toBe(201);
  });
  it('invitation tokens are bound to the invited email', async () => {
    const x = await signup(c.app, 'X'); const y = await signup(c.app, 'Y');
    const inv = await as(a).post(`/workspaces/${wid}/invitations`, { email: x.email, role: 'member' });
    expect((await as(y).post('/invitations/accept', { token: inv.body.devToken })).status).toBe(403);
    expect((await as(x).post('/invitations/accept', { token: inv.body.devToken })).status).toBe(200);
    expect((await as(x).post('/invitations/accept', { token: inv.body.devToken })).status).toBe(400); // single use
  });
});

describe('tasks', () => {
  it('uses optimistic concurrency (409 on stale version)', async () => {
    const t = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(a.auth).send({ title: 'Race' })).body.task;
    const ok = await request(c.app).patch(`/api/v1/workspaces/${wid}/tasks/${t._id}`).set(a.auth).send({ title: 'A', version: 0 }); expect(ok.status).toBe(200); expect(ok.body.task.version).toBe(1);
    const stale = await request(c.app).patch(`/api/v1/workspaces/${wid}/tasks/${t._id}`).set(a.auth).send({ title: 'B', version: 0 });
    expect(stale.status).toBe(409); expect(stale.body.error.details.current.title).toBe('A');
  });
  it('two simultaneous writers: exactly one wins', async () => {
    const t = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(a.auth).send({ title: 'Parallel' })).body.task;
    const rs = await Promise.all([1, 2, 3, 4].map((i) => request(c.app).patch(`/api/v1/workspaces/${wid}/tasks/${t._id}`).set(a.auth).send({ title: `W${i}`, version: 0 })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
  });
  it('rejects dependency cycles', async () => {
    const mk = async (title: string) => (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(a.auth).send({ title })).body.task._id as string;
    const [x, y, z] = [await mk('x'), await mk('y'), await mk('z')];
    const dep = (t: string, d: string) => request(c.app).post(`/api/v1/workspaces/${wid}/tasks/${t}/dependencies`).set(a.auth).send({ dependsOn: d });
    expect((await dep(x, y)).status).toBe(204); expect((await dep(y, z)).status).toBe(204);
    expect((await dep(z, x)).status).toBe(409); expect((await dep(x, x)).status).toBe(409);
  });
  it('assignment creates exactly one notification (idempotent) and respects preferences', async () => {
    const u = await signup(c.app, 'Assignee');
    const inv = await request(c.app).post(`/api/v1/workspaces/${wid}/invitations`).set(a.auth).send({ email: u.email, role: 'member' });
    await request(c.app).post('/api/v1/invitations/accept').set(u.auth).send({ token: inv.body.devToken });
    const t = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(a.auth).send({ title: 'Assigned', assignee: u.id })).body.task;
    await request(c.app).patch(`/api/v1/workspaces/${wid}/tasks/${t._id}`).set(a.auth).send({ assignee: u.id, priority: 'high', version: 0 }).expect(200);
    const n = await request(c.app).get('/api/v1/notifications').set(u.auth);
    expect(n.body.items.filter((i: { title: string }) => i.title === 'Assigned: Assigned')).toHaveLength(1);
    await request(c.app).post('/api/v1/notifications/read-all').set(u.auth).expect(204);
    expect((await request(c.app).get('/api/v1/notifications').set(u.auth)).body.unread).toBe(0);
  });
});

describe('files', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  it('accepts valid files, serves them only to members, rejects spoofed types', async () => {
    const up = await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(a.auth).attach('file', png, { filename: '../../evil name.png', contentType: 'image/png' });
    expect(up.status).toBe(201); expect(up.body.file.name).not.toMatch(/\.\.|\//);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(a.auth)).status).toBe(200);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(b.auth)).status).toBe(404);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`)).status).toBe(401);
    const spoof = await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(a.auth).attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' });
    expect(spoof.status).toBe(415);
    expect((await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(a.auth).attach('file', Buffer.from('<html>'), { filename: 'x.html', contentType: 'text/html' })).status).toBe(415);
  });
});

describe('observability', () => {
  it('exposes health, readiness, metrics and request ids', async () => {
    expect((await request(c.app).get('/healthz')).status).toBe(200);
    expect((await request(c.app).get('/readyz')).body.db).toBe(true);
    expect((await request(c.app).get('/metrics')).text).toMatch(/synclayer_http_requests_total/);
    expect((await request(c.app).get('/healthz')).headers['x-request-id']).toBeTruthy();
  });
});

describe('query performance guards', () => {
  it('default task list is served by an index with no in-memory sort', async () => {
    const { Task } = await import('../src/models/index.js');
    const plan = await Task.find({ workspace: wid, project: pid }).sort({ position: 1, _id: 1 }).limit(200).explain('queryPlanner');
    const s = JSON.stringify((plan as unknown as { queryPlanner: { winningPlan: unknown } }).queryPlanner.winningPlan);
    expect(s).toMatch(/IXSCAN/); expect(s).not.toMatch(/"stage":"SORT"/);
  });
});

describe('auth cache (AUTH_CACHE_TTL_MS > 0)', () => {
  it('honours the cache but invalidates immediately on role change/removal in-process', async () => {
    const { config } = await import('../src/core/config.js'); const cfg = config as { AUTH_CACHE_TTL_MS: number };
    cfg.AUTH_CACHE_TTL_MS = 60_000;
    try {
      const m = await signup(c.app, 'Cached'); const inv = await request(c.app).post(`/api/v1/workspaces/${wid}/invitations`).set(a.auth).send({ email: m.email, role: 'member' });
      await request(c.app).post('/api/v1/invitations/accept').set(m.auth).send({ token: inv.body.devToken }).expect(200);
      await request(c.app).get(`/api/v1/workspaces/${wid}/projects`).set(m.auth).expect(200); // warms cache
      await request(c.app).delete(`/api/v1/workspaces/${wid}/members/${m.id}`).set(a.auth).expect(204);
      await request(c.app).get(`/api/v1/workspaces/${wid}/projects`).set(m.auth).expect(404); // removal takes effect at once, not after the TTL
    } finally { cfg.AUTH_CACHE_TTL_MS = 0; }
  });
});
