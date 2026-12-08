import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { boot, signup, until, TestClient, type Ctx, type U } from './helpers.js';
import { Task, Doc, DocUpdate, Comment, Trash, User, OutboxJob } from '../src/models/index.js';
import { purgeExpiredTrash } from '../src/modules/trash.js';
import { base32Decode, base32Encode, hotp, stepAt, verifyTotp } from '../src/core/totp.js';

let c: Ctx;
let owner: U, member: U, outsider: U;
let wid: string, pid: string;
const api = (u: U) => ({
  get: (p: string) => request(c.app).get(`/api/v1${p}`).set(u.auth),
  post: (p: string, b?: object) => request(c.app).post(`/api/v1${p}`).set(u.auth).send(b),
  patch: (p: string, b?: object) => request(c.app).patch(`/api/v1${p}`).set(u.auth).send(b),
  put: (p: string, b?: object) => request(c.app).put(`/api/v1${p}`).set(u.auth).send(b),
  del: (p: string) => request(c.app).delete(`/api/v1${p}`).set(u.auth),
});
const task = async (title: string, extra: object = {}) => (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title, ...extra }).expect(201)).body.task;
const trashOf = async (u: U) => (await api(u).get(`/workspaces/${wid}/trash`).expect(200)).body.items as { _id: string; refId: string; title: string }[];

beforeAll(async () => {
  c = await boot();
  [owner, member, outsider] = [await signup(c.app, 'Owner'), await signup(c.app, 'Member'), await signup(c.app, 'Outsider')];
  wid = (await api(owner).post('/workspaces', { name: 'V11' })).body.workspace._id;
  const inv = await api(owner).post(`/workspaces/${wid}/invitations`, { email: member.email, role: 'member' });
  await api(member).post('/invitations/accept', { token: inv.body.devToken }).expect(200);
  pid = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Core' })).body.project._id;
});
afterAll(async () => {
  await c.stop();
});

describe('trash', () => {
  it('a deleted task disappears everywhere, can be restored with its comments and dependency links', async () => {
    const a = await task('Foundation zebra');
    const b = await task('Depends on foundation');
    await api(owner).post(`/workspaces/${wid}/tasks/${b._id}/dependencies`, { dependsOn: a._id }).expect(204);
    await api(owner).post(`/workspaces/${wid}/comments`, { targetType: 'task', targetId: a._id, body: 'zebra remark' }).expect(201);
    await api(owner).del(`/workspaces/${wid}/tasks/${a._id}`).expect(204);

    await api(owner).get(`/workspaces/${wid}/tasks/${a._id}`).expect(404);
    expect((await Task.findById(b._id))!.dependsOn).toHaveLength(0);
    const found = (await api(owner).get(`/workspaces/${wid}/search?q=zebra`)).body.results;
    expect(found.tasks).toEqual([]);
    expect(found.comments).toEqual([]); // comments of trashed tasks are not searchable

    const item = (await trashOf(owner)).find((i) => i.refId === a._id)!;
    await api(owner).post(`/workspaces/${wid}/trash/${item._id}/restore`).expect(200);
    expect((await api(owner).get(`/workspaces/${wid}/tasks/${a._id}`)).body.task.title).toBe('Foundation zebra');
    expect(await Comment.countDocuments({ targetId: a._id })).toBe(1);
    expect((await api(owner).get(`/workspaces/${wid}/search?q=zebra`)).body.results.comments).toHaveLength(1); // searchable again
    expect((await Task.findById(b._id))!.dependsOn.map(String)).toEqual([a._id]);
    expect(await Trash.countDocuments({ refId: a._id })).toBe(0);
  });

  it('a restored document keeps its content, and members only see what they deleted themselves', async () => {
    const d = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Keep me' })).body.document._id;
    const client = new TestClient(c.port, d, owner.token);
    await client.connect();
    client.doc.getText('t').insert(0, 'precious words');
    await until(async () => (await DocUpdate.countDocuments({ doc: d })) > 0);
    await api(owner).del(`/workspaces/${wid}/documents/${d}`).expect(204);
    await until(() => client.closeCode === 4403); // live editors are disconnected
    expect(await Doc.exists({ _id: d })).toBeNull();
    expect((await trashOf(member)).some((i) => i.refId === d)).toBe(false);
    const item = (await trashOf(owner)).find((i) => i.refId === d)!;
    await api(member).post(`/workspaces/${wid}/trash/${item._id}/restore`).expect(404);
    await api(outsider).get(`/workspaces/${wid}/trash`).expect(404);
    await api(owner).post(`/workspaces/${wid}/trash/${item._id}/restore`).expect(200);
    const again = new TestClient(c.port, d, owner.token);
    await again.connect();
    await until(() => again.text() === 'precious words');
    again.close();
  });

  it('the worker purges items after the retention period, including document history', async () => {
    const d = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Expiring' })).body.document._id;
    await DocUpdate.create({ doc: d, update: Buffer.from([0, 0]) });
    await api(owner).del(`/workspaces/${wid}/documents/${d}`).expect(204);
    expect(await purgeExpiredTrash(new Date())).toBe(0);
    expect(await purgeExpiredTrash(new Date(Date.now() + 31 * 86_400_000))).toBeGreaterThan(0);
    expect(await Trash.countDocuments({ refId: d })).toBe(0);
    expect(await DocUpdate.countDocuments({ doc: d })).toBe(0);
  });
});

describe('offline-safe task writes, subtasks and links', () => {
  it('replaying a create with the same clientId returns the original task, even concurrently', async () => {
    const body = { title: 'Created offline', clientId: 'client-abc-123456' };
    const rs = await Promise.all([1, 2, 3].map(() => api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, body)));
    expect(rs.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(rs.map((r) => r.body.task._id)).size).toBe(1);
    expect(await Task.countDocuments({ workspace: wid, clientId: body.clientId })).toBe(1);
  });

  it('a stale update returns 409 with the current task so the client can merge', async () => {
    const t = await task('Mergeable');
    await api(member).patch(`/workspaces/${wid}/tasks/${t._id}`, { priority: 'high', version: t.version }).expect(200);
    const r = await api(owner).patch(`/workspaces/${wid}/tasks/${t._id}`, { title: 'Renamed offline', version: t.version }).expect(409);
    expect(r.body.error.details.current.priority).toBe('high');
  });

  it('enforces one level of subtasks inside the same project', async () => {
    const parent = await task('Parent');
    const child = await task('Child', { parent: parent._id });
    await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'Grandchild', parent: child._id }).expect(400);
    await api(owner).patch(`/workspaces/${wid}/tasks/${parent._id}`, { parent: child._id, version: parent.version }).expect(400);
    const other = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Elsewhere' })).body.project._id;
    await api(owner).post(`/workspaces/${wid}/projects/${other}/tasks`, { title: 'Cross', parent: parent._id }).expect(400);
    expect((await api(owner).get(`/workspaces/${wid}/tasks/${parent._id}`)).body.subtasks.map((s: { title: string }) => s.title)).toEqual(['Child']);
  });

  it('links documents to tasks both ways without revealing private documents', async () => {
    const t = await task('Spec work');
    const open = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Open spec' })).body.document._id;
    const secret = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Secret spec' })).body.document._id;
    await api(owner).patch(`/workspaces/${wid}/documents/${secret}`, { visibility: 'private' }).expect(200);
    for (const documentId of [open, secret]) await api(owner).post(`/workspaces/${wid}/tasks/${t._id}/links`, { documentId }).expect(204);
    expect((await api(owner).get(`/workspaces/${wid}/tasks/${t._id}`)).body.documents).toHaveLength(2);
    expect((await api(member).get(`/workspaces/${wid}/tasks/${t._id}`)).body.documents.map((d: { title: string }) => d.title)).toEqual(['Open spec']);
    await api(member).post(`/workspaces/${wid}/tasks/${t._id}/links`, { documentId: secret }).expect(404);
    expect((await api(member).get(`/workspaces/${wid}/documents/${open}/tasks`)).body.tasks.map((x: { title: string }) => x.title)).toEqual(['Spec work']);
    await api(owner).del(`/workspaces/${wid}/tasks/${t._id}/links/${open}`).expect(204);
    expect((await api(owner).get(`/workspaces/${wid}/documents/${open}/tasks`)).body.tasks).toEqual([]);
  });
});

describe('sample workspace and email links', () => {
  it('creates one populated sample workspace per user, private to them', async () => {
    const first = (await api(outsider).post('/workspaces/sample').expect(201)).body.workspaceId;
    const second = (await api(outsider).post('/workspaces/sample').expect(200)).body.workspaceId;
    expect(second).toBe(first);
    const projects = (await api(outsider).get(`/workspaces/${first}/projects`)).body.projects;
    expect(projects.length).toBe(2);
    expect((await api(outsider).get(`/workspaces/${first}/search?q=offline`)).body.results.documents.length).toBeGreaterThan(0);
    await api(owner).get(`/workspaces/${first}`).expect(404);
  });

  it('puts one-click links in emails with the token in the URL fragment', async () => {
    await api(owner).post(`/workspaces/${wid}/invitations`, { email: 'new.person@example.test', role: 'member' }).expect(201);
    const job = await OutboxJob.findOne({ 'payload.to': 'new.person@example.test' });
    const text = (job!.payload as { text: string }).text;
    const linked = /\/invitations#token=(\S+)/.exec(text)![1];
    expect(/Invitation token: (\S+)/.exec(text)![1]).toBe(linked);
    expect(text).not.toContain('?token=');
  });
});

describe('two-factor sign-in', () => {
  it('matches the RFC 6238 test vectors and rejects replayed or drifted codes', () => {
    const secret = Buffer.from('12345678901234567890');
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(base32Decode(base32Encode(secret)).equals(secret)).toBe(true);
    const b32 = base32Encode(secret);
    const now = 2_000_000_000_000;
    const code = hotp(secret, stepAt(now));
    expect(verifyTotp(b32, code, -1, now)).toBe(stepAt(now));
    expect(verifyTotp(b32, code, stepAt(now), now)).toBeNull(); // already used
    expect(verifyTotp(b32, code, -1, now + 120_000)).toBeNull();
  });

  it('requires the second factor at login, never accepts a code twice, and recovery codes are single use', async () => {
    const u = await signup(c.app, 'Twofa');
    const login = (code?: string) => request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'correct-horse-battery', code });
    await api(u).post('/auth/2fa/setup', { password: 'wrong-password' }).expect(400);
    const { secret, otpauthUri } = (await api(u).post('/auth/2fa/setup', { password: 'correct-horse-battery' }).expect(200)).body;
    expect(otpauthUri).toContain('otpauth://totp/');
    expect((await User.findById(u.id).select('+totpSecret'))!.totpSecret).not.toContain(secret); // encrypted at rest
    await login().expect(200); // not enabled until a code is confirmed
    await api(u).post('/auth/2fa/enable', { code: '000000' }).expect(400);
    const code = hotp(base32Decode(secret), stepAt());
    const { recoveryCodes } = (await api(u).post('/auth/2fa/enable', { code }).expect(200)).body;
    expect(recoveryCodes).toHaveLength(8);
    expect((await login().expect(401)).body.error.code).toBe('totp_required');
    expect((await login(code).expect(401)).body.error.code).toBe('totp_invalid'); // the code used to enable cannot be replayed
    await login(hotp(base32Decode(secret), stepAt() + 1)).expect(200);
    await login(recoveryCodes[0]).expect(200);
    await login(recoveryCodes[0]).expect(401);
    await api(u).post('/auth/2fa/disable', { password: 'correct-horse-battery', code: recoveryCodes[1] }).expect(204);
    await login().expect(200);
  });
});

// Runs only with a real Redis: proves an event published by one process reaches sockets held by another.
describe.runIf(!!process.env.REDIS_URL)('cross-process events', () => {
  it('delivers a published user event through the Redis bridge', async () => {
    const { bus, emitToUser, startEventBridge, stopEventBridge } = await import('../src/core/events.js');
    await startEventBridge(process.env.REDIS_URL);
    const got: unknown[] = [];
    bus.on('user:bridge-test', (event, payload) => got.push([event, payload]));
    await until(() => (emitToUser('bridge-test', 'notification', { n: 1 }, process.env.REDIS_URL), got.length > 0));
    expect(got[0]).toEqual(['notification', { n: 1 }]);
    await stopEventBridge();
  });
});
