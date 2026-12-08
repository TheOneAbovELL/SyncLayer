import { Router, type Response, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { limiterStore } from '../core/ratelimit.js';
import multer from 'multer';
import { profileSchema, registerSchema, loginSchema, changePasswordSchema, forgotSchema, resetSchema, totpSetupSchema, totpCodeSchema, totpDisableSchema } from '@synclayer/shared';
import crypto from 'node:crypto';
import { verifyTotp, newSecret, otpauthUri, encryptSecret, decryptSecret } from '../core/totp.js';
import { Session, User, Invitation, Membership } from '../models/index.js';
import { hashPassword, verifyPassword, sha256, randomToken, signAccess, REFRESH_TTL_MS, ACCESS_TTL_S } from '../core/security.js';
import { requireAuth, wrap, parse, asObjectId } from '../core/http.js';
import { HttpError, badRequest, unauthorized, notFound } from '../core/errors.js';
import { sendMail } from '../core/mailer.js';
import { audit } from './services.js';
import { storage, newKey } from './storage.js';
import { ALLOWED, IMAGE_MIMES } from './files.js';
import { config } from '../core/config.js';
import { invalidate, userKey } from '../core/authcache.js';

const REFRESH_COOKIE = 'sl_refresh';
const MAX_FAILS = 5,
  LOCK_MS = 15 * 60 * 1000;
const cookieOpts = { httpOnly: true, sameSite: 'strict' as const, secure: config.NODE_ENV === 'production', path: '/api/v1/auth', maxAge: REFRESH_TTL_MS };

// Per-IP limiter on credential endpoints; skipped in tests so suites stay deterministic.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.AUTH_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.NODE_ENV === 'test',
  handler: (_q, _r, next) => next(new HttpError(429, 'rate_limited', 'Too many attempts, try later')),
  ...limiterStore('auth'),
});

async function issueSession(req: Request, res: Response, userId: string, family = randomToken(12)) {
  const raw = randomToken(48);
  await Session.create({
    user: userId,
    family,
    tokenHash: sha256(raw),
    userAgent: req.headers['user-agent']?.slice(0, 200),
    ip: req.ip,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  res.cookie(REFRESH_COOKIE, raw, cookieOpts);
  return { accessToken: signAccess(userId), expiresIn: ACCESS_TTL_S };
}
const publicUser = (u: {
  _id: unknown;
  email: string;
  name: string;
  emailVerified?: boolean;
  prefs?: unknown;
  bio?: string | null;
  avatarKey?: string | null;
  totpEnabled?: boolean | null;
}) => ({
  id: String(u._id),
  email: u.email,
  name: u.name,
  emailVerified: !!u.emailVerified,
  prefs: u.prefs,
  bio: u.bio ?? '',
  hasAvatar: !!u.avatarKey,
  twoFactor: !!u.totpEnabled,
});

export const authRouter = Router();

authRouter.post(
  '/register',
  authLimiter,
  wrap(async (req, res) => {
    const b = parse(registerSchema, req.body);
    if (await User.exists({ email: b.email })) throw new HttpError(409, 'conflict', 'Email already registered');
    const verify = randomToken(24);
    const user = await User.create({ email: b.email, name: b.name, passwordHash: await hashPassword(b.password), verifyToken: sha256(verify) });
    await sendMail({
      to: b.email,
      subject: 'Verify your SyncLayer email',
      text: `Confirm your email: ${config.APP_URL}/verify-email#token=${verify}\n\nOr paste this Verification token: ${verify}`,
    });
    await audit({ actor: String(user._id), action: 'auth.register', ip: req.ip });
    res.status(201).json({ user: publicUser(user), ...(await issueSession(req, res, String(user._id))) });
  }),
);

authRouter.post(
  '/login',
  authLimiter,
  wrap(async (req, res) => {
    const b = parse(loginSchema, req.body);
    const user = await User.findOne({ email: b.email }).select('+passwordHash +totpSecret +totpLastStep +recoveryCodes');
    const bad = () => unauthorized('Invalid email or password'); // identical message: no user enumeration
    if (!user || !user.active) {
      await hashPassword(b.password);
      throw bad();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new HttpError(423, 'locked', 'Account temporarily locked');
    const fail = async () => {
      user.failedLogins += 1;
      if (user.failedLogins >= MAX_FAILS) {
        user.lockedUntil = new Date(Date.now() + LOCK_MS);
        user.failedLogins = 0;
        await audit({ actor: String(user._id), action: 'auth.lockout', ip: req.ip });
      }
      await user.save();
    };
    if (!(await verifyPassword(user.passwordHash, b.password))) {
      await fail();
      throw bad();
    }
    // Second factor is asked for only after the password is proven, so it reveals nothing to someone guessing.
    if (user.totpEnabled) {
      if (!b.code) throw new HttpError(401, 'totp_required', 'Enter the code from your authenticator app');
      if (!(await useSecondFactor(user, b.code))) {
        await fail(); // wrong codes count toward the lockout
        throw new HttpError(401, 'totp_invalid', 'That code is not valid');
      }
    }
    user.failedLogins = 0;
    user.lockedUntil = undefined;
    await user.save();
    await audit({ actor: String(user._id), action: 'auth.login', ip: req.ip });
    res.json({ user: publicUser(user), ...(await issueSession(req, res, String(user._id))) });
  }),
);

type FactorUser = { _id: unknown; totpSecret?: string | null; totpLastStep?: number | null; recoveryCodes?: string[] | null };
/** Consumes a TOTP code (never twice) or a single-use recovery code. Updates are conditional, so concurrent reuse fails. */
async function useSecondFactor(user: FactorUser, code: string): Promise<boolean> {
  const secret = user.totpSecret ? decryptSecret(user.totpSecret) : null;
  const step = secret ? verifyTotp(secret, code, user.totpLastStep ?? -1) : null;
  if (step !== null) {
    const r = await User.updateOne({ _id: user._id, $or: [{ totpLastStep: { $lt: step } }, { totpLastStep: null }] }, { totpLastStep: step });
    return r.modifiedCount === 1;
  }
  const hash = sha256(code.replace(/[\s-]/g, '').toLowerCase());
  const r = await User.updateOne({ _id: user._id, recoveryCodes: hash }, { $pull: { recoveryCodes: hash } });
  return r.modifiedCount === 1;
}

// ---- Two-factor sign-in (TOTP) ----
authRouter.post(
  '/2fa/setup',
  requireAuth,
  authLimiter,
  wrap(async (req, res) => {
    const { password } = parse(totpSetupSchema, req.body);
    const u = await User.findById(req.userId).select('+passwordHash');
    if (!u || !(await verifyPassword(u.passwordHash, password))) throw badRequest('Password is incorrect');
    if (u.totpEnabled) throw new HttpError(409, 'conflict', 'Two-factor sign-in is already on');
    const secret = newSecret();
    await User.updateOne({ _id: u._id }, { totpSecret: encryptSecret(secret) });
    res.json({ secret, otpauthUri: otpauthUri(u.email, secret) });
  }),
);
authRouter.post(
  '/2fa/enable',
  requireAuth,
  authLimiter,
  wrap(async (req, res) => {
    const { code } = parse(totpCodeSchema, req.body);
    const u = await User.findById(req.userId).select('+totpSecret');
    const secret = u?.totpSecret ? decryptSecret(u.totpSecret) : null;
    if (!u || !secret) throw badRequest('Start setup first');
    const step = verifyTotp(secret, code);
    if (step === null) throw badRequest('That code is not valid');
    const recoveryCodes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
    await User.updateOne({ _id: u._id }, { totpEnabled: true, totpLastStep: step, recoveryCodes: recoveryCodes.map(sha256) });
    await audit({ actor: req.userId, action: 'auth.2fa_enabled', ip: req.ip });
    res.json({ recoveryCodes }); // shown once
  }),
);
authRouter.post(
  '/2fa/disable',
  requireAuth,
  authLimiter,
  wrap(async (req, res) => {
    const b = parse(totpDisableSchema, req.body);
    const u = await User.findById(req.userId).select('+passwordHash +totpSecret +totpLastStep +recoveryCodes');
    if (!u || !(await verifyPassword(u.passwordHash, b.password))) throw badRequest('Password is incorrect');
    if (!(await useSecondFactor(u, b.code))) throw badRequest('That code is not valid');
    await User.updateOne({ _id: u._id }, { totpEnabled: false, $unset: { totpSecret: 1, totpLastStep: 1, recoveryCodes: 1 } });
    await audit({ actor: req.userId, action: 'auth.2fa_disabled', ip: req.ip });
    res.status(204).end();
  }),
);

// Refresh-token rotation. Reuse of an already-rotated token = theft signal → revoke whole family.
authRouter.post(
  '/refresh',
  wrap(async (req, res) => {
    // CSRF defence in depth: cookie is SameSite=Strict, and we additionally require a custom header a cross-site form cannot send.
    if (req.headers['x-requested-with'] !== 'synclayer') throw new HttpError(403, 'csrf', 'Missing CSRF header');
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!raw) throw unauthorized();
    const s = await Session.findOne({ tokenHash: sha256(raw) });
    if (!s || s.expiresAt < new Date()) throw unauthorized('Session expired');
    const concurrent = s.revoked && s.rotatedAt && Date.now() - s.rotatedAt.getTime() < config.REFRESH_REUSE_LEEWAY_MS; // benign race (two tabs / StrictMode)
    if (s.revoked && !concurrent) {
      await Session.updateMany({ family: s.family }, { revoked: true });
      res.clearCookie(REFRESH_COOKIE, { path: cookieOpts.path });
      await audit({ actor: String(s.user), action: 'auth.refresh_reuse_detected', ip: req.ip });
      throw unauthorized('Refresh token reuse detected');
    }
    const user = await User.findById(s.user);
    if (!user?.active) throw unauthorized();
    if (!s.revoked) {
      s.revoked = true;
      s.rotatedAt = new Date();
      await s.save();
    }
    res.json({ user: publicUser(user), ...(await issueSession(req, res, String(s.user), s.family)) });
  }),
);

authRouter.post(
  '/logout',
  wrap(async (req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (raw) await Session.updateMany({ family: (await Session.findOne({ tokenHash: sha256(raw) }))?.family ?? '-' }, { revoked: true });
    res.clearCookie(REFRESH_COOKIE, { path: cookieOpts.path });
    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  wrap(async (req, res) => {
    const u = await User.findById(req.userId);
    if (!u) throw notFound();
    res.json({ user: publicUser(u) });
  }),
);

authRouter.patch(
  '/me',
  requireAuth,
  wrap(async (req, res) => {
    const b = parse(profileSchema, req.body);
    const set: Record<string, unknown> = {};
    if (b.name !== undefined) set.name = b.name;
    if (b.bio !== undefined) set.bio = b.bio;
    for (const [k, v] of Object.entries(b.prefs ?? {})) if (v !== undefined) set[`prefs.${k}`] = v;
    const u = await User.findByIdAndUpdate(req.userId, { $set: set }, { new: true });
    res.json({ user: publicUser(u!) });
  }),
);

// ---- Profile picture ----
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
authRouter.post(
  '/me/avatar',
  requireAuth,
  avatarUpload.single('file'),
  wrap(async (req, res) => {
    const f = (req as unknown as { file?: Express.Multer.File }).file;
    if (!f) throw badRequest('No file');
    const ok = IMAGE_MIMES.has(f.mimetype) && ALLOWED[f.mimetype]!(f.buffer);
    if (!ok) throw new HttpError(415, 'unsupported_type', 'Avatar must be a PNG, JPEG, GIF or WebP image');
    const key = `avatar-${newKey()}`;
    await storage.put(key, f.buffer, f.mimetype);
    const old = await User.findByIdAndUpdate(req.userId, { avatarKey: key, avatarMime: f.mimetype }, { new: false }).select('avatarKey');
    if (old?.avatarKey) await storage.del(old.avatarKey).catch(() => undefined);
    res.json({ user: publicUser((await User.findById(req.userId))!) });
  }),
);
authRouter.delete(
  '/me/avatar',
  requireAuth,
  wrap(async (req, res) => {
    const old = await User.findByIdAndUpdate(req.userId, { $unset: { avatarKey: 1, avatarMime: 1 } }, { new: false }).select('avatarKey');
    if (old?.avatarKey) await storage.del(old.avatarKey).catch(() => undefined);
    res.status(204).end();
  }),
);
/** Avatars are visible to yourself and to people who share at least one workspace with you (never to arbitrary users). */
export const userRouter = Router();
userRouter.get(
  '/:userId/avatar',
  requireAuth,
  wrap(async (req, res) => {
    const id = asObjectId(req.params.userId, 'userId');
    const u = await User.findById(id).select('avatarKey avatarMime active');
    if (!u?.avatarKey || !u.active) throw notFound();
    if (id !== req.userId) {
      const mine = (await Membership.find({ user: req.userId }).select('workspace').lean()).map((m) => m.workspace);
      if (!(await Membership.exists({ user: id, workspace: { $in: mine } }))) throw notFound();
    }
    res.set({
      'Content-Type': u.avatarMime ?? 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=300',
    });
    res.send(await storage.get(u.avatarKey));
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  wrap(async (req, res) => {
    const b = parse(changePasswordSchema, req.body);
    const u = await User.findById(req.userId).select('+passwordHash');
    if (!u) throw notFound();
    if (!(await verifyPassword(u.passwordHash, b.currentPassword))) throw badRequest('Current password is incorrect');
    u.passwordHash = await hashPassword(b.newPassword);
    await u.save();
    await Session.updateMany({ user: u._id }, { revoked: true }); // sign out everywhere
    await audit({ actor: req.userId, action: 'auth.password_change', ip: req.ip });
    res.status(204).end();
  }),
);

authRouter.post(
  '/forgot-password',
  authLimiter,
  wrap(async (req, res) => {
    const { email } = parse(forgotSchema, req.body);
    const u = await User.findOne({ email });
    if (u) {
      const t = randomToken(24);
      u.resetTokenHash = sha256(t);
      u.resetExpires = new Date(Date.now() + 3600_000);
      await u.save();
      await sendMail({ to: email, subject: 'Reset your SyncLayer password', text: `Choose a new password: ${config.APP_URL}/reset#token=${t}\n\nOr paste this Reset token: ${t}` });
    }
    res.status(202).json({ ok: true }); // same response either way
  }),
);

authRouter.post(
  '/reset-password',
  authLimiter,
  wrap(async (req, res) => {
    const b = parse(resetSchema, req.body);
    const u = await User.findOne({ resetTokenHash: sha256(b.token), resetExpires: { $gt: new Date() } }).select('+resetTokenHash');
    if (!u) throw badRequest('Invalid or expired token');
    u.passwordHash = await hashPassword(b.newPassword);
    u.resetTokenHash = undefined;
    u.resetExpires = undefined;
    await u.save();
    await Session.updateMany({ user: u._id }, { revoked: true });
    await audit({ actor: String(u._id), action: 'auth.password_reset', ip: req.ip });
    res.status(204).end();
  }),
);

authRouter.post(
  '/verify-email',
  wrap(async (req, res) => {
    const token = String(req.body?.token ?? '');
    const u = await User.findOneAndUpdate({ verifyToken: sha256(token) }, { emailVerified: true, $unset: { verifyToken: 1 } });
    if (!u) throw badRequest('Invalid token');
    res.status(204).end();
  }),
);

authRouter.get(
  '/sessions',
  requireAuth,
  wrap(async (req, res) => {
    const list = await Session.find({ user: req.userId, revoked: false, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ sessions: list.map((s) => ({ id: String(s._id), userAgent: s.userAgent, ip: s.ip, createdAt: (s as unknown as { createdAt: Date }).createdAt })) });
  }),
);
authRouter.delete(
  '/sessions/:id',
  requireAuth,
  wrap(async (req, res) => {
    const r = await Session.updateOne({ _id: asObjectId(req.params.id), user: req.userId }, { revoked: true });
    if (!r.matchedCount) throw notFound();
    res.status(204).end();
  }),
);
authRouter.post(
  '/deactivate',
  requireAuth,
  wrap(async (req, res) => {
    await User.updateOne({ _id: req.userId }, { active: false });
    invalidate(userKey(req.userId));
    await Session.updateMany({ user: req.userId }, { revoked: true });
    res.status(204).end();
  }),
);

export { Invitation };
