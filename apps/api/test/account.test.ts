import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { boot, type Ctx } from './helpers.js';
import { outbox } from '../src/core/mailer.js';
import { drain } from '../src/core/worker.js';

// Account lifecycle paths that previously had no automated test (traceability AUTH-4/AUTH-5).
let c: Ctx;
beforeAll(async () => {
  c = await boot();
});
afterAll(async () => {
  await c.stop();
});

const PW = 'correct-horse-battery';
const cookieOf = (r: request.Response) => (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
const refresh = (cookie: string) => request(c.app).post('/api/v1/auth/refresh').set('Cookie', cookie).set('X-Requested-With', 'synclayer');
async function register(tag: string) {
  const email = `${tag}${Date.now()}@acct.test`;
  const r = await request(c.app).post('/api/v1/auth/register').send({ email, name: tag, password: PW }).expect(201);
  return { email, auth: { Authorization: `Bearer ${r.body.accessToken}` }, cookie: cookieOf(r), user: r.body.user };
}
// In tests sendMail() also kicks a background drain, which may already hold the job when our drain() runs; poll until delivered.
async function tokenFromMail(to: string, label: string) {
  for (let i = 0; i < 50; i++) {
    await drain(); // the worker delivers queued mail (mock driver records it in `outbox`)
    const m = [...outbox].reverse().find((x) => x.to === to && x.text.includes(label));
    const t = m && new RegExp(`${label}: (\\S+)`).exec(m.text)?.[1];
    if (t) return t;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no "${label}" mail for ${to}`);
}

describe('email verification', () => {
  it('starts unverified, verifies with the emailed single-use token, rejects bad or reused tokens', async () => {
    const u = await register('verify');
    expect(u.user.emailVerified).toBe(false);
    const token = await tokenFromMail(u.email, 'Verification token');
    await request(c.app).post('/api/v1/auth/verify-email').send({ token: 'not-a-real-token' }).expect(400);
    await request(c.app).post('/api/v1/auth/verify-email').send({ token }).expect(204);
    expect((await request(c.app).get('/api/v1/auth/me').set(u.auth)).body.user.emailVerified).toBe(true);
    await request(c.app).post('/api/v1/auth/verify-email').send({ token }).expect(400); // single use
  });
});

describe('password change and reset', () => {
  it('change-password requires the current password and revokes every refresh session', async () => {
    const u = await register('chg');
    await request(c.app).post('/api/v1/auth/change-password').set(u.auth).send({ currentPassword: 'wrong-password-1', newPassword: 'another-long-password' }).expect(400);
    await request(c.app).post('/api/v1/auth/change-password').set(u.auth).send({ currentPassword: PW, newPassword: 'another-long-password' }).expect(204);
    await refresh(u.cookie).expect(401); // the old session can no longer mint access tokens
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: PW }).expect(401);
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'another-long-password' }).expect(200);
  });

  it('forgot-password answers identically for unknown emails and the reset token works once', async () => {
    const u = await register('reset');
    const unknown = await request(c.app).post('/api/v1/auth/forgot-password').send({ email: `nobody${Date.now()}@acct.test` });
    const known = await request(c.app).post('/api/v1/auth/forgot-password').send({ email: u.email });
    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]); // no account enumeration
    const token = await tokenFromMail(u.email, 'Reset token');
    await request(c.app).post('/api/v1/auth/reset-password').send({ token, newPassword: 'brand-new-password-1' }).expect(204);
    await request(c.app).post('/api/v1/auth/reset-password').send({ token, newPassword: 'brand-new-password-2' }).expect(400);
    await refresh(u.cookie).expect(401);
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: 'brand-new-password-1' }).expect(200);
  });
});

describe('sessions and deactivation', () => {
  it('lists active sessions, revokes one (only your own), and that session can no longer refresh', async () => {
    const u = await register('sess');
    const second = await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: PW }).expect(200);
    const list = (await request(c.app).get('/api/v1/auth/sessions').set(u.auth).expect(200)).body.sessions as { id: string }[];
    expect(list.length).toBe(2);
    const other = await register('other');
    const otherSessions = (await request(c.app).get('/api/v1/auth/sessions').set(other.auth)).body.sessions as { id: string }[];
    await request(c.app).delete(`/api/v1/auth/sessions/${otherSessions[0].id}`).set(u.auth).expect(404); // cannot revoke someone else's
    // newest first: list[0] is the login session
    await request(c.app).delete(`/api/v1/auth/sessions/${list[0].id}`).set(u.auth).expect(204);
    await refresh(cookieOf(second)).expect(401);
    await refresh(u.cookie).expect(200); // the other session is unaffected
  });

  it('deactivation blocks login, refresh and further API use', async () => {
    const u = await register('deact');
    await request(c.app).post('/api/v1/auth/deactivate').set(u.auth).expect(204);
    await request(c.app).post('/api/v1/auth/login').send({ email: u.email, password: PW }).expect(401);
    await refresh(u.cookie).expect(401);
    await request(c.app).get('/api/v1/workspaces').set(u.auth).expect(401);
  });
});
