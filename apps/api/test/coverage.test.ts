import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { boot, signup, type Ctx, type U } from './helpers.js';
import { Audit, Doc, DocSnapshot, DocUpdate, FileRec, Membership, Task } from '../src/models/index.js';

// Behaviour that the traceability matrix previously listed as "Implemented" without an automated test.
let c: Ctx;
let owner: U, member: U, outsider: U;
let wid: string, pid: string;
const api = (u: U) => ({
  get: (p: string) => request(c.app).get(`/api/v1${p}`).set(u.auth),
  post: (p: string, b?: object) => request(c.app).post(`/api/v1${p}`).set(u.auth).send(b),
  patch: (p: string, b?: object) => request(c.app).patch(`/api/v1${p}`).set(u.auth).send(b),
  del: (p: string) => request(c.app).delete(`/api/v1${p}`).set(u.auth),
});
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
const day = 86_400_000;

beforeAll(async () => {
  c = await boot();
  [owner, member, outsider] = [await signup(c.app, 'Owner'), await signup(c.app, 'Member'), await signup(c.app, 'Outsider')];
  wid = (await api(owner).post('/workspaces', { name: 'Cover Co' })).body.workspace._id;
  const inv = await api(owner).post(`/workspaces/${wid}/invitations`, { email: member.email, role: 'member' });
  await api(member).post('/invitations/accept', { token: inv.body.devToken }).expect(200);
  pid = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Roadmap' })).body.project._id;
});
afterAll(async () => {
  await c.stop();
});

describe('tasks: recurrence, bulk update, overdue, dashboard', () => {
  it('completing a recurring task creates exactly one next occurrence with the next due date', async () => {
    const due = new Date('2030-03-10T09:00:00Z');
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'Weekly report', recurrence: 'weekly', dueDate: due.toISOString() })).body.task;
    const done = await api(owner).patch(`/workspaces/${wid}/tasks/${t._id}`, { status: 'done', version: t.version }).expect(200);
    // re-saving the already-done task must not spawn another copy
    await api(owner).patch(`/workspaces/${wid}/tasks/${t._id}`, { title: 'Weekly report (sent)', version: done.body.task.version }).expect(200);
    const copies = await Task.find({ workspace: wid, title: 'Weekly report', status: { $ne: 'done' } });
    expect(copies).toHaveLength(1);
    expect(copies[0].dueDate!.toISOString()).toBe(new Date(due.getTime() + 7 * day).toISOString());
    expect(copies[0].recurrence).toBe('weekly');
  });

  it('bulk update changes only tasks in this workspace and requires a non-empty patch', async () => {
    const ids = [];
    for (const title of ['B1', 'B2']) ids.push((await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title })).body.task._id);
    const otherWs = (await api(outsider).post('/workspaces', { name: 'Elsewhere' })).body.workspace._id;
    const otherP = (await api(outsider).post(`/workspaces/${otherWs}/projects`, { name: 'X' })).body.project._id;
    const foreign = (await api(outsider).post(`/workspaces/${otherWs}/projects/${otherP}/tasks`, { title: 'Not yours' })).body.task._id;
    await api(member).post(`/workspaces/${wid}/tasks/bulk`, { ids, patch: {} }).expect(400);
    const r = await api(member).post(`/workspaces/${wid}/tasks/bulk`, { ids: [...ids, foreign], patch: { priority: 'urgent', status: 'review' } }).expect(200);
    expect(r.body.modified).toBe(2);
    expect((await Task.findById(foreign))!.priority).not.toBe('urgent');
    expect((await Task.find({ _id: { $in: ids } })).every((t) => t.priority === 'urgent' && t.status === 'review')).toBe(true);
  });

  it('dashboard reports assigned, overdue (not done) and due-this-week tasks', async () => {
    const mk = (title: string, dueDate: Date, status = 'todo') =>
      api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title, dueDate: dueDate.toISOString(), assignee: member.id, status });
    await mk('Late one', new Date(Date.now() - 2 * day));
    await mk('Late but done', new Date(Date.now() - 2 * day), 'done');
    await mk('Soon one', new Date(Date.now() + 2 * day));
    const d = (await api(member).get(`/workspaces/${wid}/dashboard`).expect(200)).body;
    const titles = (xs: { title: string }[]) => xs.map((x) => x.title);
    expect(titles(d.overdue)).toContain('Late one');
    expect(titles(d.overdue)).not.toContain('Late but done');
    expect(titles(d.upcoming)).toContain('Soon one');
    expect(titles(d.assigned)).toEqual(expect.arrayContaining(['Late one', 'Soon one']));
  });
});

describe('search', () => {
  it('finds projects, tasks (title and text index), documents and members; respects document privacy; rejects short queries', async () => {
    await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'Quarterly zephyr migration' });
    await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Zephyr design notes' });
    const memo = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Zephyr private memo' })).body.document._id;
    await api(owner).patch(`/workspaces/${wid}/documents/${memo}`, { visibility: 'private' }).expect(200); // visibility is set after creation (as the UI does)
    await api(member).get(`/workspaces/${wid}/search?q=z`).expect(400);
    const r = (await api(member).get(`/workspaces/${wid}/search?q=zephyr`).expect(200)).body.results;
    expect(r.tasks.map((t: { title: string }) => t.title)).toContain('Quarterly zephyr migration');
    const docs = r.documents.map((d: { title: string }) => d.title);
    expect(docs).toContain('Zephyr design notes');
    expect(docs).not.toContain('Zephyr private memo'); // private to the owner
    expect((await api(owner).get(`/workspaces/${wid}/search?q=zephyr`)).body.results.documents.map((d: { title: string }) => d.title)).toContain('Zephyr private memo');
    expect((await api(member).get(`/workspaces/${wid}/search?q=Roadmap`)).body.results.projects.map((p: { name: string }) => p.name)).toEqual(['Roadmap']);
    expect((await api(member).get(`/workspaces/${wid}/search?q=Owner`)).body.results.members.length).toBeGreaterThan(0);
    expect((await api(outsider).get(`/workspaces/${wid}/search?q=zephyr`)).status).toBe(404);
  });
});

describe('notifications', () => {
  it('mentions notify members only, honour preferences, and read/unread state works', async () => {
    const task = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'Discuss' })).body.task._id;
    await api(owner).post(`/workspaces/${wid}/comments`, { targetType: 'task', targetId: task, body: 'ping @member', mentions: [member.id, outsider.id] }).expect(201);
    const n = (await api(member).get('/notifications').expect(200)).body;
    expect(n.items.some((x: { type: string }) => x.type === 'mention')).toBe(true);
    expect((await api(outsider).get('/notifications')).body.items.some((x: { type: string }) => x.type === 'mention')).toBe(false);
    // opt out, then a new mention is not delivered
    await api(member).patch('/auth/me', { prefs: { notifyMentions: false } }).expect(200);
    const before = (await api(member).get('/notifications')).body.items.length;
    await api(owner).post(`/workspaces/${wid}/comments`, { targetType: 'task', targetId: task, body: 'again', mentions: [member.id] }).expect(201);
    expect((await api(member).get('/notifications')).body.items.length).toBe(before);
    await api(member).post('/notifications/read-all').expect(204);
    expect((await api(member).get('/notifications')).body.unread).toBe(0);
  });

  it('inviting an existing user notifies them in-app', async () => {
    await api(owner).post(`/workspaces/${wid}/invitations`, { email: outsider.email, role: 'guest' }).expect(201);
    const items = (await api(outsider).get('/notifications')).body.items as { type: string }[];
    expect(items.some((x) => x.type === 'invitation')).toBe(true);
  });
});

describe('activity feed and audit log', () => {
  it('pages with a keyset cursor without duplicates and filters by verb', async () => {
    for (let i = 0; i < 5; i++) await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: `Paged ${i}` });
    const p1 = (await api(member).get(`/workspaces/${wid}/activity?limit=3`).expect(200)).body;
    expect(p1.items).toHaveLength(3);
    const p2 = (await api(member).get(`/workspaces/${wid}/activity?limit=3&before=${p1.nextCursor}`).expect(200)).body;
    const ids = [...p1.items, ...p2.items].map((x: { _id: string }) => x._id);
    expect(new Set(ids).size).toBe(ids.length);
    const created = (await api(member).get(`/workspaces/${wid}/activity?verb=task.created&limit=50`)).body.items as { verb: string }[];
    expect(created.length).toBeGreaterThan(0);
    expect(created.every((x) => x.verb === 'task.created')).toBe(true);
  });

  it('audit log is readable only by managers of the workspace and cannot be modified through the model', async () => {
    await api(owner).patch(`/workspaces/${wid}`, { brandColor: '#123abc' }).expect(200);
    await api(member).get(`/workspaces/${wid}/audit`).expect(403);
    const items = (await api(owner).get(`/workspaces/${wid}/audit`).expect(200)).body.items as { action: string }[];
    expect(items.some((x) => x.action === 'workspace.update')).toBe(true);
    const one = await Audit.findOne({ workspace: wid });
    await expect(Audit.updateOne({ _id: one!._id }, { action: 'tampered' })).rejects.toThrow();
    await expect(Audit.deleteOne({ _id: one!._id })).rejects.toThrow();
  });
});

describe('workspace settings and deletion', () => {
  it('validates settings, lets only the owner delete, and the delete leaves no orphaned data (documents, history, files)', async () => {
    const w = (await api(owner).post('/workspaces', { name: 'Temp' })).body.workspace._id;
    await api(owner).patch(`/workspaces/${w}`, { brandColor: 'red' }).expect(400);
    await api(owner).patch(`/workspaces/${w}`, { name: 'Temp renamed', brandColor: '#00aa11' }).expect(200);
    const inv = await api(owner).post(`/workspaces/${w}/invitations`, { email: member.email, role: 'admin' });
    await api(member).post('/invitations/accept', { token: inv.body.devToken }).expect(200);
    const doc = (await api(owner).post(`/workspaces/${w}/documents`, { title: 'Doomed' })).body.document._id;
    await DocUpdate.create({ doc, update: Buffer.from([0, 0]) });
    await DocSnapshot.create({ doc, state: Buffer.from([0, 0]), kind: 'manual' });
    const up = await request(c.app).post(`/api/v1/workspaces/${w}/files`).set(owner.auth).attach('file', PNG, 'x.png').expect(201);
    const key = (await FileRec.findById(up.body.file.id))!.storageKey;

    await api(member).del(`/workspaces/${w}`).expect(403); // admin is not enough
    await api(owner).del(`/workspaces/${w}`).expect(204);
    expect(await Membership.countDocuments({ workspace: w })).toBe(0);
    expect(await Doc.countDocuments({ workspace: w })).toBe(0);
    expect(await DocUpdate.countDocuments({ doc })).toBe(0);
    expect(await DocSnapshot.countDocuments({ doc })).toBe(0);
    expect(await FileRec.countDocuments({ workspace: w })).toBe(0);
    const { storage } = await import('../src/modules/storage.js');
    await expect(storage.get(key)).rejects.toMatchObject({ name: 'BlobMissingError' });
    await api(owner).get(`/workspaces/${w}`).expect(404);
  });
});
