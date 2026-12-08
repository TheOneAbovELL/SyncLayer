import { Router } from 'express';
import { Project, Task, Doc, Comment, Membership, User } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap } from '../core/http.js';
import { hiddenProjectIds } from './project-access.js';
import { badRequest } from '../core/errors.js';

export const searchRouter = Router({ mergeParams: true });
searchRouter.use(requireAuth);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

searchRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const q = String(req.query.q ?? '')
      .trim()
      .slice(0, 100);
    if (q.length < 2) throw badRequest('Query too short');
    const types = String(req.query.types ?? 'projects,tasks,documents,members,comments').split(',');
    const limit = Math.min(Number(req.query.limit) || 8, 25);
    const rx = new RegExp(esc(q), 'i');
    const role = req.membership!.role;
    const hidden = await hiddenProjectIds(wid, req.userId, role);
    const out: Record<string, unknown[]> = {};
    const jobs: Promise<void>[] = [];
    if (types.includes('projects'))
      jobs.push(
        Project.find({ workspace: wid, _id: { $nin: hidden }, name: rx })
          .select('name status')
          .limit(limit)
          .then((r) => {
            out.projects = r;
          }),
      );
    // $text cannot be OR-ed with an un-indexed regex clause (MongoDB rejects it), so run both and merge by id.
    if (types.includes('tasks'))
      jobs.push(
        (async () => {
          const base = { workspace: wid, project: { $nin: hidden } };
          const [byText, byTitle] = await Promise.all([
            Task.find({ ...base, $text: { $search: q } })
              .select('title status project')
              .limit(limit)
              .lean(),
            Task.find({ ...base, title: rx })
              .select('title status project')
              .limit(limit)
              .lean(),
          ]);
          const seen = new Set<string>();
          out.tasks = [...byTitle, ...byText].filter((t) => !seen.has(String(t._id)) && seen.add(String(t._id))).slice(0, limit);
        })(),
      );
    if (types.includes('documents')) {
      // Same visibility rules as the document list: never return titles/snippets of docs the user cannot read.
      const vis =
        role === 'guest' ? { $or: [{ owner: req.userId }, { sharedWith: req.userId }] } : { $or: [{ visibility: 'workspace' }, { owner: req.userId }, { sharedWith: req.userId }] };
      jobs.push(
        Doc.find({ $and: [{ workspace: wid, project: { $nin: hidden } }, vis, { $or: [{ title: rx }, { plainText: rx }] }] })
          .select('title updatedAt')
          .limit(limit)
          .then((r) => {
            out.documents = r;
          }),
      );
    }
    if (types.includes('members'))
      jobs.push(
        (async () => {
          const ids = (await Membership.find({ workspace: wid }).select('user')).map((m) => m.user);
          out.members = await User.find({ _id: { $in: ids }, $or: [{ name: rx }, { email: rx }] })
            .select('name email')
            .limit(limit);
        })(),
      );
    if (types.includes('comments') && role !== 'guest')
      jobs.push(
        (async () => {
          const hiddenTasks = hidden.length
            ? (
                await Task.find({ workspace: wid, project: { $in: hidden } })
                  .select('_id')
                  .lean()
              ).map((t) => t._id)
            : [];
          const found = await Comment.find({ workspace: wid, deleted: { $ne: true }, targetType: 'task', targetId: { $nin: hiddenTasks }, body: rx })
            .select('body targetId targetType')
            .limit(limit * 2);
          // Comments of deleted tasks stay stored but must not appear: check only the tasks that actually matched.
          const live = found.length ? new Set((await Task.find({ workspace: wid, _id: { $in: found.map((c) => c.targetId) } }).distinct('_id')).map(String)) : new Set<string>();
          out.comments = found.filter((c) => live.has(String(c.targetId))).slice(0, limit);
        })(),
      );
    await Promise.all(jobs);
    res.json({ query: q, results: out });
  }),
);
