import { Router } from 'express';
import { workspaceSchema, inviteSchema, roleChangeSchema, can, type WorkspaceRole } from '@synclayer/shared';
import { Workspace, Membership, Invitation, User, Activity, Doc, DocUpdate, DocSnapshot, FileRec, Trash } from '../models/index.js';
import { storage } from './storage.js';
import { requireAuth, requireWorkspace, wrap, parse, asObjectId } from '../core/http.js';
import { HttpError, badRequest, forbidden, notFound } from '../core/errors.js';
import { randomToken, sha256 } from '../core/security.js';
import { sendMail } from '../core/mailer.js';
import { config } from '../core/config.js';
import { createSampleWorkspace } from './sample.js';
import { audit, notify, recordActivity } from './services.js';
import { hiddenProjectIds } from './project-access.js';
import mongoose from 'mongoose';
import { invalidateWorkspace } from '../core/authcache.js';

export const workspaceRouter = Router();
workspaceRouter.use(requireAuth);

workspaceRouter.post(
  '/sample',
  wrap(async (req, res) => {
    const r = await createSampleWorkspace(req.userId);
    res.status(r.created ? 201 : 200).json(r);
  }),
);

workspaceRouter.post(
  '/',
  wrap(async (req, res) => {
    const b = parse(workspaceSchema, req.body);
    // Workspace + owner membership must succeed together.
    const session = await mongoose.startSession();
    let ws;
    try {
      await session.withTransaction(async () => {
        [ws] = await Workspace.create([{ ...b, owner: req.userId }], { session });
        await Membership.create([{ workspace: ws!._id, user: req.userId, role: 'owner' }], { session });
      });
    } finally {
      await session.endSession();
    }
    await recordActivity({
      workspace: String(ws!._id),
      actor: req.userId,
      verb: 'workspace.created',
      entityType: 'workspace',
      entityId: ws!._id,
      summary: `Created workspace ${b.name}`,
    });
    await audit({ workspace: String(ws!._id), actor: req.userId, action: 'workspace.create' });
    res.status(201).json({ workspace: ws, role: 'owner' });
  }),
);

workspaceRouter.get(
  '/',
  wrap(async (req, res) => {
    const ms = await Membership.find({ user: req.userId }).populate('workspace').limit(100);
    res.json({ workspaces: ms.filter((m) => m.workspace).map((m) => ({ ...(m.workspace as unknown as { toObject(): object }).toObject(), role: m.role })) });
  }),
);

const ws = Router({ mergeParams: true });
workspaceRouter.use('/:workspaceId', ws);

ws.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const w = await Workspace.findById(req.membership!.workspace);
    if (!w) throw notFound();
    res.json({ workspace: w, role: req.membership!.role });
  }),
);
ws.patch(
  '/',
  requireWorkspace('workspace.manage'),
  wrap(async (req, res) => {
    const b = parse(workspaceSchema.partial().extend({ brandColor: workspaceSchema.shape.name.regex(/^#[0-9a-fA-F]{6}$/).optional() }), req.body);
    const w = await Workspace.findByIdAndUpdate(req.membership!.workspace, b, { new: true });
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'workspace.update' });
    res.json({ workspace: w });
  }),
);
ws.delete(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    if (req.membership!.role !== 'owner') throw forbidden('Only the owner can delete a workspace');
    const id = req.membership!.workspace;
    await audit({ workspace: id, actor: req.userId, action: 'workspace.delete' });
    // Collections without a `workspace` field (Yjs update log, snapshots) and blob storage are not covered by the generic cascade below.
    const docIds = [...(await Doc.find({ workspace: id }).distinct('_id')), ...(await Trash.find({ workspace: id, kind: 'document' }).distinct('refId'))];
    const blobs = await FileRec.find({ workspace: id }).select('storageKey').lean();
    await Promise.all([DocUpdate.deleteMany({ doc: { $in: docIds } }), DocSnapshot.deleteMany({ doc: { $in: docIds } })]);
    await Promise.all(blobs.map((f) => storage.del(f.storageKey).catch((err) => req.log?.error({ err }, 'blob delete failed during workspace deletion'))));
    await Promise.all(
      Object.values(mongoose.models)
        .filter((m) => m.schema.path('workspace') && m.modelName !== 'Audit')
        .map((m) => m.deleteMany({ workspace: id })),
    );
    await Workspace.deleteOne({ _id: id });
    invalidateWorkspace(id);
    res.status(204).end();
  }),
);

// ---- Members ----
ws.get(
  '/members',
  requireWorkspace(),
  wrap(async (req, res) => {
    const ms = await Membership.find({ workspace: req.membership!.workspace }).populate('user', 'name email avatarKey').limit(500);
    res.json({
      members: ms.map((m) => {
        const u = m.user as unknown as { _id: unknown; name: string; email: string; avatarKey?: string };
        return { userId: String(u._id), name: u.name, email: u.email, role: m.role, hasAvatar: !!u.avatarKey };
      }),
    });
  }),
);
ws.patch(
  '/members/:userId',
  requireWorkspace('members.manage'),
  wrap(async (req, res) => {
    const { role } = parse(roleChangeSchema, req.body);
    const target = await Membership.findOne({ workspace: req.membership!.workspace, user: asObjectId(req.params.userId) });
    if (!target) throw notFound();
    if (target.role === 'owner') throw forbidden('Owner role can only change via ownership transfer');
    if (role === 'admin' && req.membership!.role !== 'owner') throw forbidden('Only the owner can grant admin'); // no escalation
    if (target.role === 'admin' && req.membership!.role !== 'owner') throw forbidden('Only the owner can change an admin');
    target.role = role as WorkspaceRole;
    await target.save();
    invalidateWorkspace(req.membership!.workspace);
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'member.role_change', target: req.params.userId, meta: { role } });
    await recordActivity({ workspace: req.membership!.workspace, actor: req.userId, verb: 'member.role_changed', summary: `Role set to ${role}` });
    res.json({ ok: true });
  }),
);
ws.delete(
  '/members/:userId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const uid = asObjectId(req.params.userId);
    const self = uid === req.userId;
    if (!self && !can(req.membership!.role, 'members.manage')) throw forbidden();
    const target = await Membership.findOne({ workspace: req.membership!.workspace, user: uid });
    if (!target) throw notFound();
    if (target.role === 'owner') throw badRequest('Transfer ownership before removing the owner');
    if (target.role === 'admin' && !self && req.membership!.role !== 'owner') throw forbidden();
    await target.deleteOne();
    invalidateWorkspace(req.membership!.workspace);
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'member.remove', target: uid });
    res.status(204).end();
  }),
);
ws.post(
  '/transfer-ownership',
  requireWorkspace(),
  wrap(async (req, res) => {
    if (req.membership!.role !== 'owner') throw forbidden('Only the owner can transfer ownership');
    const to = asObjectId(req.body?.userId, 'userId');
    const target = await Membership.findOne({ workspace: req.membership!.workspace, user: to });
    if (!target) throw notFound('Target is not a member');
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await Membership.updateOne({ workspace: req.membership!.workspace, user: req.userId }, { role: 'admin' }, { session });
        await Membership.updateOne({ workspace: req.membership!.workspace, user: to }, { role: 'owner' }, { session });
        await Workspace.updateOne({ _id: req.membership!.workspace }, { owner: to }, { session });
      });
    } finally {
      await session.endSession();
    }
    invalidateWorkspace(req.membership!.workspace);
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'workspace.transfer_ownership', target: to });
    res.json({ ok: true });
  }),
);

// ---- Invitations ----
ws.post(
  '/invitations',
  requireWorkspace('members.manage'),
  wrap(async (req, res) => {
    const b = parse(inviteSchema, req.body);
    if (b.role === 'admin' && req.membership!.role !== 'owner') throw forbidden('Only the owner can invite admins');
    const existing = await User.findOne({ email: b.email });
    if (existing && (await Membership.exists({ workspace: req.membership!.workspace, user: existing._id }))) throw new HttpError(409, 'conflict', 'Already a member');
    const token = randomToken(24);
    const inv = await Invitation.create({
      workspace: req.membership!.workspace,
      email: b.email,
      role: b.role,
      invitedBy: req.userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 7 * 86400_000),
    });
    const w = await Workspace.findById(req.membership!.workspace);
    // The token travels in the URL fragment, which browsers never send to servers (so it cannot appear in access logs).
    await sendMail({
      to: b.email,
      subject: `Invitation to ${w?.name}`,
      text: `You have been invited to ${w?.name} on SyncLayer.\n\nJoin: ${config.APP_URL}/invitations#token=${token}\n\nOr paste this Invitation token: ${token}`,
    });
    if (existing)
      await notify({
        user: String(existing._id),
        workspace: req.membership!.workspace,
        type: 'invitation',
        title: `You were invited to ${w?.name}`,
        link: '/invitations',
        dedupeKey: `invite:${inv._id}`,
        pref: 'notifyInvites',
      });
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'invitation.create', target: b.email, meta: { role: b.role } });
    await recordActivity({ workspace: req.membership!.workspace, actor: req.userId, verb: 'member.invited', summary: `Invited ${b.email} as ${b.role}` });
    res.status(201).json({
      invitation: { id: String(inv._id), email: inv.email, role: inv.role, expiresAt: inv.expiresAt },
      devToken: process.env.NODE_ENV === 'production' ? undefined : token,
    });
  }),
);
ws.get(
  '/invitations',
  requireWorkspace('members.manage'),
  wrap(async (req, res) => {
    res.json({ invitations: await Invitation.find({ workspace: req.membership!.workspace, status: 'pending' }).select('email role expiresAt').limit(200) });
  }),
);
ws.delete(
  '/invitations/:id',
  requireWorkspace('members.manage'),
  wrap(async (req, res) => {
    await Invitation.updateOne({ _id: asObjectId(req.params.id), workspace: req.membership!.workspace }, { status: 'revoked' });
    res.status(204).end();
  }),
);

ws.get(
  '/activity',
  requireWorkspace(),
  wrap(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 30, 100);
    const q: Record<string, unknown> = {
      workspace: req.membership!.workspace,
      project: { $nin: await hiddenProjectIds(req.membership!.workspace, req.userId, req.membership!.role) },
    };
    if (typeof req.query.project === 'string') {
      const pid = asObjectId(req.query.project);
      q.project = (q.project as { $nin: string[] }).$nin.includes(pid) ? { $in: [] } : pid;
    }
    if (typeof req.query.verb === 'string') q.verb = { $regex: `^${req.query.verb.replace(/[^\w.]/g, '')}` };
    if (typeof req.query.before === 'string') q._id = { $lt: asObjectId(req.query.before) }; // keyset pagination
    const items = await Activity.find(q).sort({ _id: -1 }).limit(limit).populate('actor', 'name');
    res.json({ items, nextCursor: items.length === limit ? String(items[items.length - 1]._id) : null });
  }),
);
ws.get(
  '/audit',
  requireWorkspace('workspace.manage'),
  wrap(async (req, res) => {
    const { Audit } = await import('../models/index.js');
    res.json({ items: await Audit.find({ workspace: req.membership!.workspace }).sort({ _id: -1 }).limit(100) });
  }),
);

// ---- Invitation acceptance (user-scoped, not workspace-scoped) ----
export const invitationRouter = Router();
invitationRouter.use(requireAuth);
invitationRouter.get(
  '/mine',
  wrap(async (req, res) => {
    const u = await User.findById(req.userId);
    const list = await Invitation.find({ email: u!.email, status: 'pending', expiresAt: { $gt: new Date() } }).populate('workspace', 'name');
    res.json({ invitations: list });
  }),
);
invitationRouter.post(
  '/accept',
  wrap(async (req, res) => {
    const token = String(req.body?.token ?? '');
    const u = await User.findById(req.userId);
    // Atomic claim: only one concurrent accept can flip pending -> accepted.
    const inv = await Invitation.findOneAndUpdate({ tokenHash: sha256(token), status: 'pending', expiresAt: { $gt: new Date() } }, { status: 'accepted' });
    if (!inv) throw badRequest('Invalid or expired invitation');
    if (inv.email !== u!.email) {
      await Invitation.updateOne({ _id: inv._id }, { status: 'pending' });
      throw forbidden('Invitation was issued to a different email');
    }
    await Membership.updateOne({ workspace: inv.workspace, user: req.userId }, { $setOnInsert: { role: inv.role } }, { upsert: true });
    await recordActivity({ workspace: String(inv.workspace), actor: req.userId, verb: 'member.joined', summary: `${u!.name} joined` });
    await audit({ workspace: String(inv.workspace), actor: req.userId, action: 'invitation.accept' });
    res.json({ workspaceId: String(inv.workspace) });
  }),
);
export { Activity };
