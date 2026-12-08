// Trash: deletion moves a task or document into the `trashes` collection; restore moves it back; purge removes everything for good.
import { Router } from 'express';
import mongoose from 'mongoose';
import { TRASH_RETENTION_DAYS, can, type WorkspaceRole } from '@synclayer/shared';
import { Trash, Task, Doc, DocUpdate, DocSnapshot, Project, Milestone } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap, asObjectId } from '../core/http.js';
import { conflict, forbidden, notFound } from '../core/errors.js';
import { audit, recordActivity, purgeTargetData } from './services.js';
import { hiddenProjectIds, projectLevel, atLeast } from './project-access.js';
import { wouldCreateCycle } from './tasks.domain.js';

type Kind = 'task' | 'document';
const modelFor = (kind: Kind) => (kind === 'task' ? Task : Doc);

/** Atomically moves a record into the trash (transaction: it is never in both places, or in neither). */
export async function moveToTrash(kind: Kind, workspace: string, id: unknown, userId: string) {
  const model = modelFor(kind);
  const _id = new mongoose.Types.ObjectId(String(id));
  const dependents = kind === 'task' ? await Task.find({ workspace, dependsOn: _id }).distinct('_id') : [];
  const session = await mongoose.startSession();
  try {
    let item: InstanceType<typeof Trash> | undefined;
    await session.withTransaction(async () => {
      const raw = await model.collection.findOne({ _id, workspace: new mongoose.Types.ObjectId(workspace) }, { session });
      if (!raw) throw notFound();
      [item] = await Trash.create(
        [
          {
            workspace,
            kind,
            refId: _id,
            project: raw.project ?? undefined,
            title: raw.title,
            deletedBy: userId,
            data: raw,
            dependents,
            purgeAt: new Date(Date.now() + TRASH_RETENTION_DAYS * 86_400_000),
          },
        ],
        { session },
      );
      await model.collection.deleteOne({ _id }, { session });
      if (kind === 'task') await Task.updateMany({ workspace, dependsOn: _id }, { $pull: { dependsOn: _id } }, { session });
    });
    return item!;
  } finally {
    await session.endSession();
  }
}

async function restore(item: InstanceType<typeof Trash>, userId: string, role: WorkspaceRole) {
  const wid = String(item.workspace);
  const kind = item.kind as Kind;
  const data = (item.toObject().data ?? {}) as Record<string, any>;
  if (item.project) {
    const project = await Project.findOne({ _id: item.project, workspace: wid }).select('visibility members');
    if (!project) throw conflict('The project of this item no longer exists');
    if (!atLeast(projectLevel(project, userId, role), 'edit')) throw forbidden('Insufficient project permission');
  }
  if (kind === 'task') {
    // Drop references to things that disappeared while the task was in the trash.
    if (data.milestone && !(await Milestone.exists({ _id: data.milestone, workspace: wid }))) data.milestone = null;
    const alive = await Task.find({ workspace: wid, _id: { $in: data.dependsOn ?? [] } }).distinct('_id');
    data.dependsOn = alive;
    data.version = (data.version ?? 0) + 1;
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await modelFor(kind).collection.insertOne(data, { session });
      await Trash.deleteOne({ _id: item._id }, { session });
    });
  } finally {
    await session.endSession();
  }
  if (kind === 'task' && item.dependents.length) {
    // Re-link tasks that depended on it, skipping any link that would now form a cycle.
    const all = await Task.find({ workspace: wid, project: data.project }).select('dependsOn');
    const edges = new Map(all.map((t) => [String(t._id), t.dependsOn.map(String)]));
    for (const dep of item.dependents.map(String)) {
      if (!edges.has(dep) || wouldCreateCycle(edges, dep, String(item.refId))) continue;
      edges.get(dep)!.push(String(item.refId));
      await Task.updateOne({ _id: dep, workspace: wid }, { $addToSet: { dependsOn: item.refId } });
    }
  }
}

/** Irreversible: removes the trash record and everything that hung off the item. */
export async function purge(item: { _id: unknown; workspace?: unknown; kind: string; refId: unknown }) {
  const claimed = await Trash.findOneAndDelete({ _id: item._id }); // claim first, so two workers never purge twice
  if (!claimed) return false;
  if (item.kind === 'document') await Promise.all([DocUpdate.deleteMany({ doc: item.refId }), DocSnapshot.deleteMany({ doc: item.refId })]);
  else await Task.updateMany({ workspace: item.workspace as string, parent: item.refId as string }, { $set: { parent: null } });
  await purgeTargetData(String(item.workspace), item.kind as Kind, item.refId);
  return true;
}

export async function purgeExpiredTrash(now = new Date()): Promise<number> {
  const due = await Trash.find({ purgeAt: { $lte: now } })
    .select('workspace kind refId')
    .limit(200);
  let n = 0;
  for (const item of due) if (await purge(item)) n++;
  return n;
}

export const trashRouter = Router({ mergeParams: true });
trashRouter.use(requireAuth);

const isAdmin = (role: WorkspaceRole) => can(role, 'members.manage');

/** Owners and admins see all trash; others only what they deleted, and never items of projects hidden from them. */
async function visibleFilter(workspace: string, userId: string, role: WorkspaceRole) {
  const hidden = await hiddenProjectIds(workspace, userId, role);
  return { workspace, project: { $nin: hidden }, ...(isAdmin(role) ? {} : { deletedBy: userId }) };
}
async function loadItem(req: { userId: string; params: Record<string, string>; membership?: { role: WorkspaceRole; workspace: string } }) {
  const { workspace, role } = req.membership!;
  const item = await Trash.findOne({ ...(await visibleFilter(workspace, req.userId, role)), _id: asObjectId(req.params.itemId, 'itemId') });
  if (!item) throw notFound('Item not found in trash');
  return item;
}

trashRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const items = await Trash.find(await visibleFilter(req.membership!.workspace, req.userId, req.membership!.role))
      .select('-data -dependents')
      .sort({ createdAt: -1 })
      .limit(200)
      .populate('deletedBy', 'name');
    res.json({ items, retentionDays: TRASH_RETENTION_DAYS });
  }),
);
trashRouter.post(
  '/:itemId/restore',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const item = await loadItem(req as never);
    await restore(item, req.userId, req.membership!.role);
    await recordActivity({
      workspace: req.membership!.workspace,
      actor: req.userId,
      verb: `${item.kind}.restored`,
      entityType: item.kind,
      entityId: item.refId,
      project: item.project,
      summary: `Restored "${item.title}"`,
    });
    res.json({ kind: item.kind, id: String(item.refId) });
  }),
);
trashRouter.delete(
  '/:itemId',
  requireWorkspace('task.write'),
  wrap(async (req, res) => {
    const item = await loadItem(req as never);
    await purge(item);
    await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'trash.purge', target: String(item.refId), meta: { kind: item.kind } });
    res.status(204).end();
  }),
);
