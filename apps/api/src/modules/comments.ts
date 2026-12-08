import { Router } from 'express';
import { commentSchema, can } from '@synclayer/shared';
import { Comment, Task, Membership, Project } from '../models/index.js';
import { projectLevel, atLeast } from './project-access.js';
import { requireAuth, requireWorkspace, wrap, parse, asObjectId } from '../core/http.js';
import { forbidden, notFound } from '../core/errors.js';
import { notify, recordActivity } from './services.js';
import { docAccess } from './doc-access.js';

export const commentRouter = Router({ mergeParams: true });
commentRouter.use(requireAuth);

async function assertTarget(userId: string, wid: string, type: string, id: string, write: boolean, role: Parameters<typeof projectLevel>[2]) {
  if (type === 'task') {
    const t = await Task.findOne({ _id: id, workspace: wid }).select('project');
    if (!t) throw notFound('Target not found');
    const p = await Project.findOne({ _id: t.project, workspace: wid }).select('visibility members');
    if (!p) throw notFound('Target not found');
    const lvl = projectLevel(p, userId, role);
    if (lvl === 'none') throw notFound('Target not found');
    if (write && !atLeast(lvl, 'view')) throw forbidden(); // commenting needs only view access to the project + comment.write in the workspace
    return;
  }
  if (type !== 'document') throw notFound('Target not found');
  const { doc, access } = await docAccess(userId, id, wid);
  if (!doc || !access.read) throw notFound('Target not found');
  if (write && !access.write) throw forbidden();
}

commentRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const type = String(req.query.targetType),
      id = asObjectId(req.query.targetId, 'targetId');
    await assertTarget(req.userId, wid, type, id, false, req.membership!.role);
    const items = await Comment.find({ workspace: wid, targetType: type, targetId: id }).sort({ createdAt: 1 }).limit(500).populate('author', 'name');
    res.json({ comments: items.map((c) => (c.deleted ? { ...c.toObject(), body: '[deleted]' } : c)) });
  }),
);

commentRouter.post(
  '/',
  requireWorkspace('comment.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(commentSchema, req.body);
    asObjectId(b.targetId, 'targetId');
    await assertTarget(req.userId, wid, b.targetType, b.targetId, true, req.membership!.role);
    if (b.parent && !(await Comment.exists({ _id: asObjectId(b.parent), workspace: wid, targetId: b.targetId }))) throw notFound('Parent comment not found');
    // Only genuine workspace members can be mentioned.
    const mentioned = (await Membership.find({ workspace: wid, user: { $in: (b.mentions ?? []).filter((m) => /^[a-f0-9]{24}$/.test(m)) } }).select('user')).map((m) =>
      String(m.user),
    );
    const c = await Comment.create({
      workspace: wid,
      targetType: b.targetType,
      targetId: b.targetId,
      parent: b.parent ?? null,
      author: req.userId,
      body: b.body,
      mentions: mentioned,
    });
    for (const u of mentioned)
      if (u !== req.userId)
        await notify({
          user: u,
          workspace: wid,
          type: 'mention',
          title: 'You were mentioned in a comment',
          link: `/w/${wid}/${b.targetType === 'task' ? 't' : 'd'}/${b.targetId}`,
          dedupeKey: `mention:${c._id}:${u}`,
          pref: 'notifyMentions',
        });
    await recordActivity({ workspace: wid, actor: req.userId, verb: 'comment.created', entityType: b.targetType, entityId: b.targetId as never, summary: 'Added a comment' });
    res.status(201).json({ comment: c });
  }),
);

commentRouter.patch(
  '/:commentId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const c = await Comment.findOne({ _id: asObjectId(req.params.commentId), workspace: req.membership!.workspace });
    if (!c || c.deleted) throw notFound();
    await assertTarget(req.userId, req.membership!.workspace, c.targetType, String(c.targetId), false, req.membership!.role);
    if (typeof req.body?.resolved === 'boolean' && can(req.membership!.role, 'comment.write')) c.resolved = req.body.resolved;
    if (typeof req.body?.body === 'string') {
      if (String(c.author) !== req.userId) throw forbidden('Only the author can edit');
      c.body = req.body.body.trim().slice(0, 5000);
      c.edited = true;
    }
    await c.save();
    res.json({ comment: c });
  }),
);
commentRouter.delete(
  '/:commentId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const c = await Comment.findOne({ _id: asObjectId(req.params.commentId), workspace: req.membership!.workspace });
    if (!c) throw notFound();
    await assertTarget(req.userId, req.membership!.workspace, c.targetType, String(c.targetId), false, req.membership!.role);
    if (String(c.author) !== req.userId && !can(req.membership!.role, 'members.manage')) throw forbidden();
    // updateOne bypasses the `required` validator: save() on an emptied body would throw a ValidationError (500).
    await Comment.updateOne({ _id: c._id, workspace: c.workspace }, { $set: { deleted: true, body: '' } });
    res.status(204).end();
  }),
);
