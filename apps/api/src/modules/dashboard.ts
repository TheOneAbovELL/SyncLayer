import { Router } from 'express';
import { Project, Task, Doc, Activity, Invitation, Notification, User } from '../models/index.js';
import { hiddenProjectIds } from './project-access.js';
import { requireAuth, requireWorkspace, wrap } from '../core/http.js';

export const dashboardRouter = Router({ mergeParams: true });
dashboardRouter.use(requireAuth);
dashboardRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const now = new Date();
    const week = new Date(Date.now() + 7 * 86400_000);
    const hidden = await hiddenProjectIds(wid, req.userId, req.membership!.role);
    const mine = { workspace: wid, assignee: req.userId, status: { $ne: 'done' }, project: { $nin: hidden } };
    const u = await User.findById(req.userId).select('email');
    const [projects, assigned, upcoming, overdue, docs, activity, invitations, notifications] = await Promise.all([
      Project.find({ workspace: wid, archived: false, status: 'active', _id: { $nin: hidden } })
        .sort({ updatedAt: -1 })
        .limit(6)
        .select('name status priority endDate')
        .lean(),
      Task.find(mine).sort({ dueDate: 1 }).limit(8).select('title status priority dueDate project').lean(),
      Task.find({ ...mine, dueDate: { $gte: now, $lte: week } })
        .sort({ dueDate: 1 })
        .limit(8)
        .select('title dueDate project')
        .lean(),
      Task.find({ ...mine, dueDate: { $lt: now } })
        .sort({ dueDate: 1 })
        .limit(8)
        .select('title dueDate project')
        .lean(),
      Doc.find({ workspace: wid, project: { $nin: hidden }, $or: [{ visibility: 'workspace' }, { owner: req.userId }, { sharedWith: req.userId }] })
        .sort({ updatedAt: -1 })
        .limit(6)
        .select('title updatedAt')
        .lean(),
      Activity.find({ workspace: wid, project: { $nin: hidden } })
        .sort({ _id: -1 })
        .limit(10)
        .populate('actor', 'name')
        .lean(),
      Invitation.find({ email: u!.email, status: 'pending', expiresAt: { $gt: now } })
        .limit(5)
        .populate('workspace', 'name')
        .lean(),
      Notification.find({ user: req.userId }).sort({ _id: -1 }).limit(5).lean(),
    ]);
    res.json({ projects, assigned, upcoming, overdue, docs, activity, invitations, notifications });
  }),
);
