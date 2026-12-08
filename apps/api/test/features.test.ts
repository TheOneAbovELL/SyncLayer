import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { boot, signup, until, type Ctx, type U } from './helpers.js';
import { OutboxJob, Task, Notification, Migration, User } from '../src/models/index.js';
import { processOne, runReminders, drain } from '../src/core/worker.js';
import { runMigrations } from '../src/core/migrate.js';
import { outbox } from '../src/core/mailer.js';
import * as mailer from '../src/core/mailer.js';

let c: Ctx; let owner: U, member: U, guest: U, outsider: U; let wid: string, pid: string;
const api = (u: U) => ({
  get: (p: string) => request(c.app).get(`/api/v1${p}`).set(u.auth),
  post: (p: string, b?: object) => request(c.app).post(`/api/v1${p}`).set(u.auth).send(b),
  put: (p: string, b?: object) => request(c.app).put(`/api/v1${p}`).set(u.auth).send(b),
  patch: (p: string, b?: object) => request(c.app).patch(`/api/v1${p}`).set(u.auth).send(b),
  del: (p: string) => request(c.app).delete(`/api/v1${p}`).set(u.auth),
});
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
async function join(u: U, role: string) { const inv = await api(owner).post(`/workspaces/${wid}/invitations`, { email: u.email, role }); await api(u).post('/invitations/accept', { token: inv.body.devToken }).expect(200); }

beforeAll(async () => {
  c = await boot(); [owner, member, guest, outsider] = [await signup(c.app, 'Owner'), await signup(c.app, 'Member'), await signup(c.app, 'Guest'), await signup(c.app, 'Outsider')];
  wid = (await api(owner).post('/workspaces', { name: 'Acme' })).body.workspace._id;
  await join(member, 'member'); await join(guest, 'guest');
  pid = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Public' })).body.project._id;
});
afterAll(async () => { await c.stop(); });

describe('project-level permissions', () => {
  let priv: string, task: string;
  beforeAll(async () => {
    priv = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Secret', visibility: 'private' })).body.project._id;
    task = (await api(owner).post(`/workspaces/${wid}/projects/${priv}/tasks`, { title: 'Hidden task' })).body.task._id;
  });
  it('hides private projects (and everything inside) from non-members, as 404, everywhere', async () => {
    const list = (await api(member).get(`/workspaces/${wid}/projects`)).body.projects.map((p: { name: string }) => p.name);
    expect(list).toEqual(['Public']);
    for (const path of [`/projects/${priv}`, `/projects/${priv}/tasks`, `/tasks/${task}`, `/projects/${priv}/milestones`, `/projects/${priv}/members`]) {
      const url = path.startsWith('/projects/') && !path.includes('/tasks') && !path.includes('/milestones') && !path.includes('/members') ? `/workspaces/${wid}${path}` : path.startsWith('/projects/') && path.includes('/tasks') ? `/workspaces/${wid}${path}` : path.startsWith('/tasks') ? `/workspaces/${wid}${path}` : `/workspaces/${wid}${path}`;
      expect((await api(member).get(url)).status, url).toBe(404);
    }
    expect((await api(member).post(`/workspaces/${wid}/projects/${priv}/tasks`, { title: 'x' })).status).toBe(404);
    expect((await api(member).patch(`/workspaces/${wid}/tasks/${task}`, { title: 'x', version: 0 })).status).toBe(404);
    // search, dashboard, my-tasks never leak the private project
    const sr = await api(member).get(`/workspaces/${wid}/search?q=Hidden`); expect(sr.status, JSON.stringify(sr.body)).toBe(200); expect(sr.body.results.tasks).toEqual([]);
    expect((await api(member).get(`/workspaces/${wid}/search?q=Secret&types=projects`)).body.results.projects).toEqual([]);
    expect(JSON.stringify((await api(member).get(`/workspaces/${wid}/dashboard`)).body)).not.toContain('Secret');
    expect(JSON.stringify((await api(member).get(`/workspaces/${wid}/activity`)).body)).not.toContain('Hidden task');
    // comments + files on a hidden task are also 404
    expect((await api(member).get(`/workspaces/${wid}/comments?targetType=task&targetId=${task}`)).status).toBe(404);
    expect((await api(member).get(`/workspaces/${wid}/files?targetType=task&targetId=${task}`)).status).toBe(404);
    await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(member.auth).field('targetType', 'task').field('targetId', task).attach('file', PNG, { filename: 'a.png', contentType: 'image/png' }).expect(404);
  });
  it('admins always see it; explicit roles grant view/edit; viewer cannot write; cross-tenant users cannot be added', async () => {
    expect((await api(owner).get(`/workspaces/${wid}/tasks/${task}`)).status).toBe(200);
    await api(owner).put(`/workspaces/${wid}/projects/${priv}/members`, { user: member.id, role: 'viewer' }).expect(204);
    expect((await api(member).get(`/workspaces/${wid}/tasks/${task}`)).status).toBe(200);
    expect((await api(member).patch(`/workspaces/${wid}/tasks/${task}`, { title: 'x', version: 0 })).status).toBe(403);
    expect((await api(member).post(`/workspaces/${wid}/projects/${priv}/tasks`, { title: 'x' })).status).toBe(403);
    await api(owner).put(`/workspaces/${wid}/projects/${priv}/members`, { user: member.id, role: 'editor' }).expect(204);
    expect((await api(member).patch(`/workspaces/${wid}/tasks/${task}`, { title: 'Renamed', version: 0 })).status).toBe(200);
    expect((await api(member).put(`/workspaces/${wid}/projects/${priv}/members`, { user: guest.id, role: 'viewer' })).status).toBe(403); // editors cannot manage membership
    expect((await api(owner).put(`/workspaces/${wid}/projects/${priv}/members`, { user: outsider.id, role: 'viewer' })).status).toBe(400);
    await api(owner).del(`/workspaces/${wid}/projects/${priv}/members/${member.id}`).expect(204);
    expect((await api(member).get(`/workspaces/${wid}/tasks/${task}`)).status).toBe(404);
  });
  it('a guest in a public project is view-only; an explicit project viewer in a public project stays read-only', async () => {
    expect((await api(guest).get(`/workspaces/${wid}/projects/${pid}/tasks`)).status).toBe(200);
    expect((await api(guest).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'x' })).status).toBe(403);
    await api(owner).put(`/workspaces/${wid}/projects/${pid}/members`, { user: member.id, role: 'viewer' }).expect(204);
    expect((await api(member).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'x' })).status).toBe(403);
    await api(owner).del(`/workspaces/${wid}/projects/${pid}/members/${member.id}`).expect(204);
  });
  it('documents inside a hidden project are hidden too', async () => {
    const d = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'Secret doc', project: priv })).body.document._id;
    expect((await api(member).get(`/workspaces/${wid}/documents/${d}`)).status).toBe(404);
    expect((await api(member).get(`/workspaces/${wid}/documents`)).body.documents.map((x: { title: string }) => x.title)).not.toContain('Secret doc');
    expect((await api(owner).get(`/workspaces/${wid}/documents/${d}`)).status).toBe(200);
  });
});

describe('milestones', () => {
  it('creates, assigns tasks, reports progress, completes, and deletes without orphaning tasks', async () => {
    const m = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/milestones`, { name: 'v1', dueDate: '2030-01-01' })).body.milestone;
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'in v1', milestone: m._id })).body.task;
    expect(t.milestone).toBe(m._id);
    await api(owner).patch(`/workspaces/${wid}/tasks/${t._id}`, { status: 'done', version: t.version }).expect(200);
    const got = (await api(member).get(`/workspaces/${wid}/projects/${pid}/milestones`)).body.milestones[0];
    expect([got.total, got.done]).toEqual([1, 1]);
    expect((await api(member).patch(`/workspaces/${wid}/projects/${pid}/milestones/${m._id}`, { completed: true })).body.milestone.completed).toBe(true);
    expect((await api(guest).post(`/workspaces/${wid}/projects/${pid}/milestones`, { name: 'no' })).status).toBe(403);
    await api(owner).del(`/workspaces/${wid}/projects/${pid}/milestones/${m._id}`).expect(204);
    expect((await api(owner).get(`/workspaces/${wid}/tasks/${t._id}`)).body.task.milestone).toBeNull();
  });
  it('rejects a milestone from another project', async () => {
    const other = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Other' })).body.project._id;
    const m = (await api(owner).post(`/workspaces/${wid}/projects/${other}/milestones`, { name: 'foreign' })).body.milestone;
    expect((await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'x', milestone: m._id })).status).toBe(400);
  });
});

describe('durable outbox + worker', () => {
  it('retries failed deliveries with backoff, then dead-letters; success marks done', async () => {
    await OutboxJob.deleteMany({});
    const orig = mailer.deliverMail; void orig;
    await mailer.sendMail({ to: 'a@b.dev', subject: 'ok', text: 'hi' }, 'k-ok'); await mailer.sendMail({ to: 'a@b.dev', subject: 'ok', text: 'hi' }, 'k-ok'); // idempotent enqueue
    expect(await OutboxJob.countDocuments({ dedupeKey: 'k-ok' })).toBe(1);
    // sendMail() also kicks a background drain in tests, which may hold the job while this drain() returns: wait for the end state.
    await until(async () => (await drain(), (await OutboxJob.findOne({ dedupeKey: 'k-ok' }))!.status === 'done'));
    expect(outbox.some((m) => m.subject === 'ok')).toBe(true);
    await until(async () => (await OutboxJob.countDocuments({ status: 'processing' })) === 0); // let the background drain settle before forcing processOne()
    // a job whose payload makes delivery throw: force through a poisoned payload (null recipient list element)
    const bad = await OutboxJob.create({ type: 'email', payload: { subject: 'no recipient' }, maxAttempts: 2 });
    await processOne(); let j = (await OutboxJob.findById(bad._id))!;
    expect([j.status, j.attempts]).toEqual(['pending', 1]); expect(j.runAt.getTime()).toBeGreaterThan(Date.now()); expect(j.lastError).toBeTruthy();
    await processOne(new Date(Date.now() + 3600_000)); j = (await OutboxJob.findById(bad._id))!;
    expect([j.status, j.attempts]).toEqual(['dead', 2]);
    expect(await processOne(new Date(Date.now() + 7200_000))).toBe(false); // dead jobs are never retried
  });
  it('recovers a job whose worker crashed mid-processing (expired lock)', async () => {
    await OutboxJob.deleteMany({});
    await OutboxJob.create({ type: 'email', payload: { to: 'r@b.dev', subject: 'recovered', text: 'x' }, status: 'processing', lockedUntil: new Date(Date.now() - 1000), attempts: 1 });
    await drain(); expect(outbox.some((m) => m.subject === 'recovered')).toBe(true);
  });
  it('two concurrent workers never deliver the same job twice', async () => {
    await OutboxJob.deleteMany({}); const before = outbox.length;
    await OutboxJob.create({ type: 'email', payload: { to: 'c@b.dev', subject: 'once', text: 'x' } });
    await Promise.all([processOne(), processOne(), processOne()]);
    expect(outbox.length - before).toBe(1);
  });
});

describe('due-date reminders', () => {
  it('notifies once per due date, re-arms when the date changes, honours opt-out, and is tenant-safe', async () => {
    const soon = new Date(Date.now() + 3600_000);
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'Remind me', assignee: member.id, dueDate: soon })).body.task;
    const n1 = await runReminders(); const n2 = await runReminders();
    expect(n1).toBeGreaterThanOrEqual(1); expect(n2).toBe(0);
    expect(await Notification.countDocuments({ user: member.id, type: 'reminder', title: /Remind me/ })).toBe(1);
    await api(owner).patch(`/workspaces/${wid}/tasks/${t._id}`, { dueDate: new Date(Date.now() + 7200_000), version: t.version }).expect(200);
    await runReminders(); expect(await Notification.countDocuments({ user: member.id, type: 'reminder', title: /Remind me/ })).toBe(2);
    await api(member).patch('/auth/me', { prefs: { notifyReminders: false } }).expect(200);
    await Task.create({ workspace: wid, project: pid, title: 'Silent', assignee: member.id, dueDate: soon });
    await runReminders(); expect(await Notification.countDocuments({ user: member.id, title: /Silent/ })).toBe(0);
    expect(await Notification.countDocuments({ user: outsider.id })).toBe(0);
  });
  it('emails only users who opted in', async () => {
    await api(owner).patch('/auth/me', { prefs: { emailNotifications: true } }).expect(200);
    await Task.create({ workspace: wid, project: pid, title: 'Mail me', assignee: owner.id, dueDate: new Date(Date.now() + 1800_000) });
    await runReminders(); await drain();
    await until(() => outbox.some((m) => m.to === owner.email && /Mail me/.test(m.subject))); // the in-process kick() may hold the claim
    expect(outbox.some((m) => m.to === owner.email && /Mail me/.test(m.subject))).toBe(true);
    expect(outbox.some((m) => m.to === guest.email && /Mail me/.test(m.subject))).toBe(false);
  });
});

describe('migrations', () => {
  it('apply once, in order, and are idempotent (also on a database that already ran earlier suites)', async () => {
    const tag = Date.now(); const ran: string[] = [];
    const list = [{ name: `${tag}-b`, up: async () => { ran.push('b'); } }, { name: `${tag}-a`, up: async () => { ran.push('a'); } }];
    expect(await runMigrations(list)).toEqual([`${tag}-a`, `${tag}-b`]); expect(ran).toEqual(['a', 'b']);
    expect(await runMigrations(list)).toEqual([]); expect(ran).toEqual(['a', 'b']);
    expect(await Migration.exists({ name: `${tag}-a` })).toBeTruthy();
    await runMigrations(); expect(await runMigrations()).toEqual([]); // built-in set: applied once, then a no-op
  });
  it('a failing migration is not recorded and is retried next boot', async () => {
    const name = `${Date.now()}-fail`; let attempts = 0;
    const m = { name, up: async () => { attempts++; if (attempts === 1) throw new Error('boom'); } };
    await expect(runMigrations([m])).rejects.toThrow('boom'); expect(await Migration.exists({ name })).toBeNull();
    expect(await runMigrations([m])).toEqual([name]); expect(attempts).toBe(2);
  });
});

describe('profile + avatar', () => {
  it('uploads a valid image, serves it to coworkers only, rejects spoofed/oversized files, and can remove it', async () => {
    const up = request(c.app).post('/api/v1/auth/me/avatar').set(member.auth);
    expect((await up.attach('file', PNG, { filename: 'me.png', contentType: 'image/png' })).body.user.hasAvatar).toBe(true);
    const ok = await api(owner).get(`/users/${member.id}/avatar`); expect(ok.status).toBe(200); expect(ok.headers['content-type']).toBe('image/png'); expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect((await api(outsider).get(`/users/${member.id}/avatar`)).status).toBe(404); // no shared workspace
    expect((await request(c.app).get(`/api/v1/users/${member.id}/avatar`)).status).toBe(401);
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect((await request(c.app).post('/api/v1/auth/me/avatar').set(member.auth).attach('file', html, { filename: 'x.png', contentType: 'image/png' })).status).toBe(415);
    expect((await request(c.app).post('/api/v1/auth/me/avatar').set(member.auth).attach('file', Buffer.from('<svg onload=alert(1)/>'), { filename: 'x.svg', contentType: 'image/svg+xml' })).status).toBe(415);
    expect((await request(c.app).post('/api/v1/auth/me/avatar').set(member.auth).attach('file', Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]), { filename: 'big.png', contentType: 'image/png' })).status).toBe(413);
    await request(c.app).delete('/api/v1/auth/me/avatar').set(member.auth).expect(204);
    expect((await api(owner).get(`/users/${member.id}/avatar`)).status).toBe(404);
  });
  it('validates profile input and persists preferences', async () => {
    const r = await api(member).patch('/auth/me', { name: 'Renamed', bio: 'hello', prefs: { theme: 'dark' } }); expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ name: 'Renamed', bio: 'hello' }); expect(r.body.user.prefs.theme).toBe('dark');
    expect((await api(member).patch('/auth/me', { prefs: { theme: 'neon' } })).status).toBe(400);
    expect((await api(member).patch('/auth/me', { name: '' })).status).toBe(400);
    expect((await User.findById(member.id).select('+passwordHash'))!.passwordHash).not.toBe('hello');
  });
});

describe('file uploads (security)', () => {
  let tid: string, doc: string;
  beforeAll(async () => {
    tid = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'with files' })).body.task._id;
    doc = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'doc w/ images' })).body.document._id;
  });
  const up = (u: U, buf: Buffer, name: string, type: string, extra: Record<string, string> = {}) => { let r = request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(u.auth); for (const [k, v] of Object.entries(extra)) r = r.field(k, v); return r.attach('file', buf, { filename: name, contentType: type }); };
  it('accepts valid files, rejects spoofed content types, and sanitizes names', async () => {
    const ok = await up(member, PNG, '../../evil name.png', 'image/png', { targetType: 'task', targetId: tid }); expect(ok.status).toBe(201); expect(ok.body.file.name).not.toMatch(/[\\/]/);
    expect((await up(member, Buffer.from('<script>alert(1)</script>'), 'a.png', 'image/png')).status).toBe(415);
    expect((await up(member, Buffer.from('MZ\x90\x00'), 'a.exe', 'application/x-msdownload')).status).toBe(415);
    expect((await up(member, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'a.svg', 'image/svg+xml')).status).toBe(415);
    expect((await up(member, Buffer.from('%PDF-1.4 x'), 'doc.pdf', 'application/pdf', { targetType: 'task', targetId: tid })).status).toBe(201);
    expect((await up(member, Buffer.from('%PDF-1.4 x'), 'doc.pdf', 'application/pdf', { targetType: 'document', targetId: doc })).status).toBe(415); // docs embed images only
  });
  it('serves files with hardening headers; guests cannot upload; strangers and other tenants get 404', async () => {
    const f = (await up(owner, PNG, 'p.png', 'image/png', { targetType: 'task', targetId: tid })).body.file;
    const g = await api(guest).get(`/workspaces/${wid}/files/${f.id}`); expect(g.status).toBe(200);
    expect(g.headers['x-content-type-options']).toBe('nosniff'); expect(g.headers['content-security-policy']).toContain("default-src 'none'");
    expect((await up(guest, PNG, 'g.png', 'image/png')).status).toBe(403);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${f.id}`).set(outsider.auth)).status).toBe(404);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${f.id}`)).status).toBe(401);
    const ws2 = (await api(outsider).post('/workspaces', { name: 'Other' })).body.workspace._id;
    expect((await request(c.app).get(`/api/v1/workspaces/${ws2}/files/${f.id}`).set(outsider.auth)).status).toBe(404); // file id from another tenant
    expect((await request(c.app).post(`/api/v1/workspaces/${ws2}/files`).set(outsider.auth).field('targetType', 'task').field('targetId', tid).attach('file', PNG, { filename: 'x.png', contentType: 'image/png' })).status).toBe(404);
  });
  it('lists task files, enforces uploader-or-admin deletes, and releases quota', async () => {
    const list = (await api(member).get(`/workspaces/${wid}/files?targetType=task&targetId=${tid}`)).body.files; expect(list.length).toBeGreaterThanOrEqual(2);
    const mine = (await up(member, PNG, 'm.png', 'image/png', { targetType: 'task', targetId: tid })).body.file;
    const other = (await up(owner, PNG, 'o.png', 'image/png', { targetType: 'task', targetId: tid })).body.file;
    expect((await api(member).del(`/workspaces/${wid}/files/${other.id}`)).status).toBe(403);
    await api(member).del(`/workspaces/${wid}/files/${mine.id}`).expect(204); await api(owner).del(`/workspaces/${wid}/files/${other.id}`).expect(204);
  });
  it('enforces the workspace quota atomically', async () => {
    const { Workspace } = await import('../src/models/index.js');
    const { config } = await import('../src/core/config.js');
    await Workspace.updateOne({ _id: wid }, { storageUsed: config.WORKSPACE_QUOTA_BYTES - 10 });
    expect((await up(member, PNG, 'q.png', 'image/png')).status).toBe(413);
    await Workspace.updateOne({ _id: wid }, { storageUsed: 0 });
  });
});

describe('comments (threads, edit, resolve, delete)', () => {
  it('supports replies, author-only edits, resolve, soft delete by author or admin, and hides everything from other tenants', async () => {
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'discuss' })).body.task._id;
    const root = (await api(member).post(`/workspaces/${wid}/comments`, { body: 'root', targetType: 'task', targetId: t })).body.comment;
    const reply = (await api(owner).post(`/workspaces/${wid}/comments`, { body: 'reply', targetType: 'task', targetId: t, parent: root._id })).body.comment;
    expect(reply.parent).toBe(root._id);
    expect((await api(owner).patch(`/workspaces/${wid}/comments/${root._id}`, { body: 'hijack' })).status).toBe(403); // not the author
    expect((await api(member).patch(`/workspaces/${wid}/comments/${root._id}`, { body: 'root v2' })).body.comment.edited).toBe(true);
    expect((await api(owner).patch(`/workspaces/${wid}/comments/${root._id}`, { resolved: true })).body.comment.resolved).toBe(true);
    expect((await api(guest).post(`/workspaces/${wid}/comments`, { body: 'x', targetType: 'task', targetId: t })).status).toBe(403);
    expect((await api(guest).get(`/workspaces/${wid}/comments?targetType=task&targetId=${t}`)).status).toBe(200);
    expect((await api(outsider).get(`/workspaces/${wid}/comments?targetType=task&targetId=${t}`)).status).toBe(404);
    expect((await api(guest).del(`/workspaces/${wid}/comments/${root._id}`)).status).toBe(403);
    await api(owner).del(`/workspaces/${wid}/comments/${reply._id}`).expect(204); // admin may delete others' comments
    await api(member).del(`/workspaces/${wid}/comments/${root._id}`).expect(204); // author
    const list = (await api(owner).get(`/workspaces/${wid}/comments?targetType=task&targetId=${t}`)).body.comments;
    expect(list.map((x: { body: string; deleted: boolean }) => [x.deleted, x.body])).toEqual([[true, '[deleted]'], [true, '[deleted]']]);
  });
  it('works on documents and respects document visibility', async () => {
    const d = (await api(owner).post(`/workspaces/${wid}/documents`, { title: 'private notes' })).body.document._id;
    await api(owner).patch(`/workspaces/${wid}/documents/${d}`, { visibility: 'private' }).expect(200);
    expect((await api(member).get(`/workspaces/${wid}/comments?targetType=document&targetId=${d}`)).status).toBe(404);
    expect((await api(owner).post(`/workspaces/${wid}/comments`, { body: 'on doc', targetType: 'document', targetId: d })).status).toBe(201);
  });
});

describe('cleanup, bulk scope and retention', () => {
  it('permanently deleting a task removes its comments and attachments and releases storage quota', async () => {
    const { Workspace, FileRec, Comment } = await import('../src/models/index.js');
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${pid}/tasks`, { title: 'to purge' })).body.task._id;
    await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(owner.auth).field('targetType', 'task').field('targetId', t).attach('file', PNG, { filename: 'p.png', contentType: 'image/png' }).expect(201);
    await api(owner).post(`/workspaces/${wid}/comments`, { body: 'bye', targetType: 'task', targetId: t });
    const used = (await Workspace.findById(wid))!.storageUsed; expect(used).toBeGreaterThan(0);
    await api(owner).del(`/workspaces/${wid}/tasks/${t}`).expect(204);
    // since v1.1 deletion moves to the trash: nothing is destroyed yet
    expect(await FileRec.countDocuments({ targetId: t })).toBe(1); expect((await Workspace.findById(wid))!.storageUsed).toBe(used);
    const item = (await api(owner).get(`/workspaces/${wid}/trash`)).body.items.find((i: { refId: string }) => i.refId === t);
    await api(owner).del(`/workspaces/${wid}/trash/${item._id}`).expect(204);
    expect(await FileRec.countDocuments({ targetId: t })).toBe(0); expect(await Comment.countDocuments({ targetId: t })).toBe(0);
    expect((await Workspace.findById(wid))!.storageUsed).toBe(used - PNG.length);
  });
  it('bulk updates cannot touch tasks in projects where the caller is only a viewer or has no access', async () => {
    const proj = (await api(owner).post(`/workspaces/${wid}/projects`, { name: 'Bulk scope' })).body.project._id;
    const t = (await api(owner).post(`/workspaces/${wid}/projects/${proj}/tasks`, { title: 'bulk me' })).body.task;
    await api(owner).put(`/workspaces/${wid}/projects/${proj}/members`, { user: member.id, role: 'viewer' }).expect(204);
    const r = await api(member).post(`/workspaces/${wid}/tasks/bulk`, { ids: [t._id], patch: { status: 'done' } });
    expect(r.body.modified).toBe(0); expect((await api(owner).get(`/workspaces/${wid}/tasks/${t._id}`)).body.task.status).toBe('todo');
    await api(owner).put(`/workspaces/${wid}/projects/${proj}/members`, { user: member.id, role: 'editor' }).expect(204);
    expect((await api(member).post(`/workspaces/${wid}/tasks/bulk`, { ids: [t._id], patch: { status: 'done' } })).body.modified).toBe(1);
  });
});
