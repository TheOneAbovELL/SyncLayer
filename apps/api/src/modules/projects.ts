import { Router } from 'express';
import { projectSchema, projectMemberSchema, milestoneSchema, can } from '@synclayer/shared';
import { Project, Task, Milestone, Membership } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap, parse, asObjectId } from '../core/http.js';
import { notFound, badRequest } from '../core/errors.js';
import { recordActivity, notify } from './services.js';
import { loadProjectFor, hiddenProjectIds } from './project-access.js';

export const projectRouter = Router({ mergeParams: true });
projectRouter.use(requireAuth);

projectRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const archived = req.query.archived === 'true';
    const hidden = await hiddenProjectIds(wid, req.userId, req.membership!.role);
    res.json({
      projects: await Project.find({ workspace: wid, archived, _id: { $nin: hidden } })
        .sort({ updatedAt: -1 })
        .limit(200),
    });
  }),
);
projectRouter.post(
  '/',
  requireWorkspace('project.create'),
  wrap(async (req, res) => {
    const b = parse(projectSchema, req.body);
    const p = await Project.create({
      ...b,
      workspace: req.membership!.workspace,
      createdBy: req.userId,
      members: b.visibility === 'private' ? [{ user: req.userId, role: 'manager' }] : [],
    }); // a private project's creator must not lock themselves out
    await recordActivity({
      workspace: req.membership!.workspace,
      actor: req.userId,
      verb: 'project.created',
      entityType: 'project',
      entityId: p._id,
      project: p._id,
      summary: `Created project ${p.name}`,
    });
    res.status(201).json({ project: p });
  }),
);
projectRouter.get(
  '/:projectId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { project: p, level } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId);
    const counts = await Task.aggregate([{ $match: { workspace: p.workspace, project: p._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
    const overdue = await Task.countDocuments({ workspace: wid, project: p._id, status: { $ne: 'done' }, dueDate: { $lt: new Date() } });
    res.json({ project: p, level, stats: { byStatus: Object.fromEntries(counts.map((c) => [c._id, c.n])), overdue } });
  }),
);
projectRouter.patch(
  '/:projectId',
  requireWorkspace('project.manage'),
  wrap(async (req, res) => {
    const b = parse(projectSchema.partial(), req.body);
    const { project: cur } = await loadProjectFor(req.membership!.workspace, req.userId, req.membership!.role, req.params.projectId, 'manage');
    const p = await Project.findOneAndUpdate({ _id: cur._id, workspace: cur.workspace }, b, { new: true });
    if (!p) throw notFound();
    await recordActivity({
      workspace: req.membership!.workspace,
      actor: req.userId,
      verb: 'project.updated',
      entityType: 'project',
      entityId: p._id,
      project: p._id,
      summary: `Updated project ${p.name}`,
    });
    res.json({ project: p });
  }),
);
projectRouter.post(
  '/:projectId/archive',
  requireWorkspace('project.manage'),
  wrap(async (req, res) => {
    const archived = req.body?.archived !== false;
    const { project: cur } = await loadProjectFor(req.membership!.workspace, req.userId, req.membership!.role, req.params.projectId, 'manage');
    const p = await Project.findOneAndUpdate({ _id: cur._id, workspace: cur.workspace }, { archived, status: archived ? 'archived' : 'active' }, { new: true });
    if (!p) throw notFound();
    await recordActivity({
      workspace: req.membership!.workspace,
      actor: req.userId,
      verb: archived ? 'project.archived' : 'project.restored',
      entityType: 'project',
      entityId: p._id,
      project: p._id,
      summary: `${archived ? 'Archived' : 'Restored'} project ${p.name}`,
    });
    res.json({ project: p });
  }),
);

// ---- Project-level members / permissions ----
projectRouter.get(
  '/:projectId/members',
  requireWorkspace(),
  wrap(async (req, res) => {
    const { project } = await loadProjectFor(req.membership!.workspace, req.userId, req.membership!.role, req.params.projectId);
    await project.populate('members.user', 'name email');
    res.json({ visibility: project.visibility, members: project.members });
  }),
);
projectRouter.put(
  '/:projectId/members',
  requireWorkspace('project.manage'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(projectMemberSchema, req.body);
    const { project } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId, 'manage');
    asObjectId(b.user, 'user');
    if (!(await Membership.exists({ workspace: wid, user: b.user }))) throw badRequest('User is not a workspace member'); // never grant across tenants
    const cur = project.members.find((m) => String(m.user) === b.user);
    if (cur) cur.role = b.role;
    else project.members.push({ user: b.user as never, role: b.role });
    await project.save();
    if (b.user !== req.userId)
      await notify({
        user: b.user,
        workspace: wid,
        type: 'project',
        title: `You were added to "${project.name}" as ${b.role}`,
        link: `/w/${wid}/p/${project._id}`,
        dedupeKey: `pmember:${project._id}:${b.user}:${b.role}`,
      });
    await recordActivity({
      workspace: wid,
      actor: req.userId,
      verb: 'project.member_set',
      entityType: 'project',
      entityId: project._id,
      project: project._id,
      summary: `Set a project member to ${b.role}`,
    });
    res.status(204).end();
  }),
);
projectRouter.delete(
  '/:projectId/members/:userId',
  requireWorkspace('project.manage'),
  wrap(async (req, res) => {
    const { project } = await loadProjectFor(req.membership!.workspace, req.userId, req.membership!.role, req.params.projectId, 'manage');
    const uid = asObjectId(req.params.userId, 'userId');
    if (
      project.visibility === 'private' &&
      project.members.filter((m) => m.role === 'manager').length <= 1 &&
      project.members.some((m) => String(m.user) === uid && m.role === 'manager')
    )
      throw badRequest('A private project needs at least one project manager');
    project.members = project.members.filter((m) => String(m.user) !== uid) as typeof project.members;
    await project.save();
    res.status(204).end();
  }),
);

// ---- Milestones ----
projectRouter.get(
  '/:projectId/milestones',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { project } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId);
    const [ms, counts] = await Promise.all([
      Milestone.find({ workspace: wid, project: project._id }).sort({ dueDate: 1, _id: 1 }).limit(100).lean(),
      Task.aggregate([
        { $match: { workspace: project.workspace, project: project._id, milestone: { $ne: null } } },
        { $group: { _id: '$milestone', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
      ]),
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c]));
    res.json({ milestones: ms.map((m) => ({ ...m, total: byId.get(String(m._id))?.total ?? 0, done: byId.get(String(m._id))?.done ?? 0 })) });
  }),
);
projectRouter.post(
  '/:projectId/milestones',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(milestoneSchema, req.body);
    const { project } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId, 'edit');
    const m = await Milestone.create({ workspace: wid, project: project._id, name: b.name, description: b.description, dueDate: b.dueDate ?? undefined, createdBy: req.userId });
    await recordActivity({
      workspace: wid,
      actor: req.userId,
      verb: 'milestone.created',
      entityType: 'milestone',
      entityId: m._id,
      project: project._id,
      summary: `Created milestone ${m.name}`,
    });
    res.status(201).json({ milestone: m });
  }),
);
projectRouter.patch(
  '/:projectId/milestones/:milestoneId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(milestoneSchema.partial(), req.body);
    const { project } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId, 'edit');
    const m = await Milestone.findOne({ _id: asObjectId(req.params.milestoneId), workspace: wid, project: project._id });
    if (!m) throw notFound();
    if (b.name !== undefined) m.name = b.name;
    if (b.description !== undefined) m.description = b.description;
    if (b.dueDate !== undefined) m.dueDate = b.dueDate ?? undefined;
    if (b.completed !== undefined) {
      m.completed = b.completed;
      m.completedAt = b.completed ? new Date() : undefined;
    }
    await m.save();
    await recordActivity({
      workspace: wid,
      actor: req.userId,
      verb: b.completed ? 'milestone.completed' : 'milestone.updated',
      entityType: 'milestone',
      entityId: m._id,
      project: project._id,
      summary: `${b.completed ? 'Completed' : 'Updated'} milestone ${m.name}`,
    });
    res.json({ milestone: m });
  }),
);
projectRouter.delete(
  '/:projectId/milestones/:milestoneId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { project } = await loadProjectFor(wid, req.userId, req.membership!.role, req.params.projectId, 'manage');
    const m = await Milestone.findOneAndDelete({ _id: asObjectId(req.params.milestoneId), workspace: wid, project: project._id });
    if (!m) throw notFound();
    await Task.updateMany({ workspace: wid, milestone: m._id }, { $set: { milestone: null }, $inc: { version: 1 } });
    res.status(204).end();
  }),
);
void can;
