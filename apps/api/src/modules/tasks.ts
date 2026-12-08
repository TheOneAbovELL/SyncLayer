import { Router } from 'express';
import { taskCreateSchema, taskUpdateSchema, dependencySchema, taskLinkSchema } from '@synclayer/shared';
import { docAccess } from './doc-access.js';
import { Task, Membership, Milestone } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap, parse, asObjectId } from '../core/http.js';
import { badRequest, conflict, notFound, forbidden } from '../core/errors.js';
import { recordActivity, notify } from './services.js';
import { moveToTrash } from './trash.js';
import { loadProjectFor, hiddenProjectIds, nonEditableProjectIds, projectLevel, atLeast } from './project-access.js';
import { Project } from '../models/index.js';
import { wouldCreateCycle, nextDueDate } from './tasks.domain.js';

export const taskRouter = Router({ mergeParams: true });
taskRouter.use(requireAuth);
const MAX_DEPS = 25;

async function assertAssignee(workspace: string, assignee?: string | null) {
  if (!assignee) return;
  if (!(await Membership.exists({ workspace, user: asObjectId(assignee, 'assignee') }))) throw badRequest('Assignee is not a workspace member');
}
/** Subtasks are one level deep and stay inside their project. */
async function assertParent(workspace: string, project: unknown, parent?: string | null, self?: string) {
  if (!parent) return;
  if (parent === self) throw badRequest('A task cannot be its own subtask');
  const p = await Task.findOne({ _id: asObjectId(parent, 'parent'), workspace, project }).select('parent');
  if (!p) throw badRequest('Parent task does not belong to this project');
  if (p.parent) throw badRequest('Subtasks can only be one level deep');
  if (self && (await Task.exists({ workspace, parent: self }))) throw badRequest('A task with subtasks cannot become a subtask');
}
async function assertMilestone(workspace: string, project: unknown, milestone?: string | null) {
  if (!milestone) return;
  if (!(await Milestone.exists({ _id: asObjectId(milestone, 'milestone'), workspace, project }))) throw badRequest('Milestone does not belong to this project');
}
/** Loads a task and enforces project-level access (hidden private projects → 404; writes need 'edit'). */
async function loadTaskFor(req: { userId: string; membership?: { role: never; workspace: string } }, id: unknown, min: 'view' | 'edit' = 'view') {
  const wid = req.membership!.workspace;
  const t = await Task.findOne({ _id: asObjectId(id), workspace: wid });
  if (!t) throw notFound();
  const p = await Project.findOne({ _id: t.project, workspace: wid }).select('visibility members');
  if (!p) throw notFound();
  const lvl = projectLevel(p, req.userId, req.membership!.role);
  if (lvl === 'none') throw notFound();
  if (!atLeast(lvl, min)) throw forbidden('Insufficient project permission');
  return t;
}

taskRouter.get(
  '/projects/:projectId/tasks',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const projectCheck = loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId); // runs in parallel with the list query below
    const q: Record<string, unknown> = { workspace: wid, project: asObjectId(req.params.projectId) };
    const { status, assignee, priority, search, overdue } = req.query as Record<string, string | undefined>;
    if (status) q.status = String(status);
    if (priority) q.priority = String(priority);
    if (assignee) q.assignee = assignee === 'me' ? req.userId : asObjectId(assignee);
    if (overdue === 'true') {
      q.dueDate = { $lt: new Date() };
      q.status = { $ne: 'done' };
    }
    if (search) q.$text = { $search: String(search).slice(0, 100) };
    const limit = Math.min(Number(req.query.limit) || 200, 500),
      page = Math.max(Number(req.query.page) || 1, 1);
    const sortKey = ['dueDate', 'priority', 'createdAt', 'position', 'title'].includes(String(req.query.sort)) ? String(req.query.sort) : 'position';
    const dir = req.query.dir === 'desc' ? -1 : 1;
    const [, items, total] = await Promise.all([
      projectCheck,
      Task.find(q)
        .sort({ [sortKey]: dir, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Task.countDocuments(q),
    ]);
    res.json({ tasks: items, total, page });
  }),
);

taskRouter.post(
  '/projects/:projectId/tasks',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { project: p } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId, 'edit');
    const b = parse(taskCreateSchema, req.body);
    await assertAssignee(wid, b.assignee);
    await assertMilestone(wid, p._id, b.milestone);
    await assertParent(wid, p._id, b.parent);
    // Replaying a create made offline (the response may have been lost) returns the task already created.
    if (b.clientId) {
      const existing = await Task.findOne({ workspace: wid, clientId: b.clientId });
      if (existing) return void res.status(200).json({ task: existing });
    }
    const last = await Task.findOne({ workspace: wid, project: p._id, status: b.status ?? 'todo' }).sort({ position: -1 });
    let t;
    try {
      t = await Task.create({ ...b, workspace: wid, project: p._id, creator: req.userId, position: (last?.position ?? 0) + 1024 });
    } catch (e) {
      // two replays raced: the unique index lets exactly one win
      const existing = b.clientId && (e as { code?: number }).code === 11000 ? await Task.findOne({ workspace: wid, clientId: b.clientId }) : null;
      if (existing) return void res.status(200).json({ task: existing });
      throw e;
    }
    await recordActivity({ workspace: wid, actor: req.userId, verb: 'task.created', entityType: 'task', entityId: t._id, project: p._id, summary: `Created task ${t.title}` });
    if (b.assignee && b.assignee !== req.userId)
      await notify({
        user: b.assignee,
        workspace: wid,
        type: 'assignment',
        title: `Assigned: ${t.title}`,
        link: `/w/${wid}/p/${p._id}`,
        dedupeKey: `assign:${t._id}:${b.assignee}`,
        pref: 'notifyAssignments',
      });
    res.status(201).json({ task: t });
  }),
);

taskRouter.get(
  '/tasks/:taskId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const t = await loadTaskFor(req as never, req.params.taskId);
    const subtasks = await Task.find({ workspace: t.workspace, parent: t._id }).sort({ position: 1 }).limit(100);
    // Only documents the caller may read are revealed.
    const documents = [];
    for (const id of t.docs ?? []) {
      const { doc, access } = await docAccess(req.userId, String(id), String(t.workspace));
      if (doc && access.read) documents.push({ _id: String(doc._id), title: doc.title });
    }
    res.json({ task: t, subtasks, documents });
  }),
);

// Optimistic concurrency: caller sends the version it read; a stale version yields 409 with the current state.
taskRouter.patch(
  '/tasks/:taskId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(taskUpdateSchema, req.body);
    const { version, ...set } = b;
    await assertAssignee(wid, set.assignee);
    const upd: Record<string, unknown> = { ...set };
    if (set.status === 'done') upd.completedAt = new Date();
    else if (set.status) upd.completedAt = null;
    const before = await loadTaskFor(req as never, req.params.taskId, 'edit');
    await assertMilestone(wid, before.project, set.milestone);
    await assertParent(wid, before.project, set.parent, String(before._id));
    const t = await Task.findOneAndUpdate({ _id: before._id, workspace: wid, version }, { $set: upd, $inc: { version: 1 } }, { new: true });
    if (!t) throw conflict('Task was modified by someone else', { current: before });
    const verb = set.status && set.status !== before.status ? 'task.status_changed' : 'task.updated';
    await recordActivity({
      workspace: wid,
      actor: req.userId,
      verb,
      entityType: 'task',
      entityId: t._id,
      project: t.project,
      summary: verb === 'task.status_changed' ? `Moved "${t.title}" to ${t.status}` : `Updated "${t.title}"`,
    });
    if (set.assignee && String(set.assignee) !== req.userId && String(before.assignee) !== set.assignee)
      await notify({
        user: set.assignee,
        workspace: wid,
        type: 'assignment',
        title: `Assigned: ${t.title}`,
        link: `/w/${wid}/p/${t.project}`,
        dedupeKey: `assign:${t._id}:${set.assignee}`,
        pref: 'notifyAssignments',
      });
    // Recurring task: completing creates the next occurrence (once, guarded by completedAt transition).
    if (set.status === 'done' && before.status !== 'done' && t.recurrence !== 'none' && t.dueDate) {
      await Task.create({
        workspace: wid,
        project: t.project,
        title: t.title,
        description: t.description,
        priority: t.priority,
        assignee: t.assignee,
        creator: t.creator,
        labels: t.labels,
        recurrence: t.recurrence,
        dueDate: nextDueDate(t.dueDate, t.recurrence as 'daily'),
        position: t.position,
      });
    }
    res.json({ task: t });
  }),
);

// Drag-and-drop move: status + position in one concurrency-checked write.
taskRouter.post(
  '/tasks/:taskId/move',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const status = String(req.body?.status),
      position = Number(req.body?.position),
      version = Number(req.body?.version);
    if (!['todo', 'in_progress', 'review', 'done'].includes(status) || !Number.isFinite(position)) throw badRequest('Invalid move');
    const before = await loadTaskFor(req as never, req.params.taskId, 'edit');
    const t = await Task.findOneAndUpdate(
      { _id: before._id, workspace: wid, version },
      { $set: { status, position, completedAt: status === 'done' ? new Date() : null }, $inc: { version: 1 } },
      { new: true },
    );
    if (!t) throw conflict('Task was modified by someone else', { current: before });
    if (status !== before.status)
      await recordActivity({
        workspace: wid,
        actor: req.userId,
        verb: 'task.status_changed',
        entityType: 'task',
        entityId: t._id,
        project: t.project,
        summary: `Moved "${t.title}" to ${status}`,
      });
    res.json({ task: t });
  }),
);

taskRouter.delete(
  '/tasks/:taskId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const cur = await loadTaskFor(req as never, req.params.taskId, 'edit');
    const id = String(cur._id);
    await moveToTrash('task', wid, id, req.userId);
    await recordActivity({ workspace: wid, actor: req.userId, verb: 'task.deleted', entityType: 'task', project: cur.project, summary: `Moved "${cur.title}" to trash` });
    res.status(204).end();
  }),
);

taskRouter.post(
  '/tasks/:taskId/dependencies',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { dependsOn } = parse(dependencySchema, req.body);
    const id = asObjectId(req.params.taskId);
    asObjectId(dependsOn, 'dependsOn');
    const t = await loadTaskFor(req as never, id, 'edit');
    const dep = await Task.findOne({ _id: dependsOn, workspace: wid, project: t.project });
    if (!dep) throw notFound();
    if (t.dependsOn.length >= MAX_DEPS) throw badRequest('Too many dependencies');
    const all = await Task.find({ workspace: wid, project: t.project }).select('dependsOn');
    const edges = new Map(all.map((x) => [String(x._id), x.dependsOn.map(String)]));
    if (wouldCreateCycle(edges, id, dependsOn)) throw conflict('Dependency would create a cycle');
    await Task.updateOne({ _id: id }, { $addToSet: { dependsOn }, $inc: { version: 1 } });
    res.status(204).end();
  }),
);
taskRouter.delete(
  '/tasks/:taskId/dependencies/:depId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const cur = await loadTaskFor(req as never, req.params.taskId, 'edit');
    await Task.updateOne({ _id: cur._id, workspace: req.membership!.workspace }, { $pull: { dependsOn: asObjectId(req.params.depId) }, $inc: { version: 1 } });
    res.status(204).end();
  }),
);

const MAX_LINKS = 20;
taskRouter.post(
  '/tasks/:taskId/links',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { documentId } = parse(taskLinkSchema, req.body);
    const t = await loadTaskFor(req as never, req.params.taskId, 'edit');
    const { doc, access } = await docAccess(req.userId, asObjectId(documentId, 'documentId'), wid);
    if (!doc || !access.read) throw notFound('Document not found');
    if ((t.docs?.length ?? 0) >= MAX_LINKS) throw badRequest('Too many linked documents');
    await Task.updateOne({ _id: t._id }, { $addToSet: { docs: doc._id } });
    res.status(204).end();
  }),
);
taskRouter.delete(
  '/tasks/:taskId/links/:docId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const t = await loadTaskFor(req as never, req.params.taskId, 'edit');
    await Task.updateOne({ _id: t._id }, { $pull: { docs: asObjectId(req.params.docId, 'docId') } });
    res.status(204).end();
  }),
);

taskRouter.post(
  '/tasks/bulk',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).slice(0, 100).map((i: string) => asObjectId(i));
    const patch = parse(taskCreateSchema.pick({ status: true, priority: true, assignee: true }), req.body?.patch ?? {});
    if (!ids.length || !Object.keys(patch).length) throw badRequest('ids and patch required');
    await assertAssignee(req.membership!.workspace, patch.assignee);
    const blocked = await nonEditableProjectIds(req.membership!.workspace, req.userId, req.membership!.role); // viewers/hidden projects are untouchable in bulk too
    const r = await Task.updateMany({ _id: { $in: ids }, workspace: req.membership!.workspace, project: { $nin: blocked } }, { $set: patch, $inc: { version: 1 } });
    res.json({ modified: r.modifiedCount });
  }),
);

// Cross-project "my tasks" for the dashboard.
taskRouter.get(
  '/my-tasks',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const hidden = await hiddenProjectIds(wid, req.userId, req.membership!.role);
    const open = { workspace: wid, assignee: req.userId, status: { $ne: 'done' }, project: { $nin: hidden } };
    const [assigned, overdue] = await Promise.all([Task.find(open).sort({ dueDate: 1 }).limit(20).lean(), Task.countDocuments({ ...open, dueDate: { $lt: new Date() } })]);
    res.json({ tasks: assigned, overdue });
  }),
);
