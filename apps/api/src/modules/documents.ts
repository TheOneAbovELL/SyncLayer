import { Router } from 'express';
import * as Y from 'yjs';
import { documentCreateSchema, documentUpdateSchema } from '@synclayer/shared';
import { Doc, DocSnapshot, Membership, Project, Task } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap, parse, asObjectId } from '../core/http.js';
import { forbidden, notFound } from '../core/errors.js';
import { audit, notify, recordActivity } from './services.js';
import { moveToTrash } from './trash.js';
import { hiddenProjectIds } from './project-access.js';
import { docAccess } from './doc-access.js';
import { snapshot, loadState, bin } from '../collab/persistence.js';
import { restoreIntoRoom, closeRoom } from '../collab/server.js';

export const documentRouter = Router({ mergeParams: true });
documentRouter.use(requireAuth);

async function load(req: { userId: string; params: Record<string, string> }, wid: string, need: 'read' | 'write') {
  const { doc, access } = await docAccess(req.userId, asObjectId(req.params.docId, 'docId'), wid);
  if (!doc || !access.read) throw notFound('Document not found'); // 404 for unauthorized: no existence leak
  if (need === 'write' && !access.write) throw forbidden('Read-only access');
  return doc;
}

documentRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const role = req.membership!.role;
    const q: Record<string, unknown> = { workspace: wid, project: { $nin: await hiddenProjectIds(wid, req.userId, role) } };
    if (typeof req.query.project === 'string') q.project = asObjectId(req.query.project); // (a hidden project id simply yields nothing: the $nin above is replaced, so re-apply)
    if (q.project && (await hiddenProjectIds(wid, req.userId, role)).includes(String(q.project))) q.project = { $in: [] };
    const visible =
      role === 'owner' || role === 'admin'
        ? { $or: [{ visibility: 'workspace' }, { owner: req.userId }, { sharedWith: req.userId }] }
        : role === 'guest'
          ? { $or: [{ owner: req.userId }, { sharedWith: req.userId }] }
          : { $or: [{ visibility: 'workspace' }, { owner: req.userId }, { sharedWith: req.userId }] };
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const docs = await Doc.find({ $and: [q, visible] })
      .select('-plainText')
      .sort({ updatedAt: -1 })
      .limit(limit)
      .populate('owner', 'name');
    res.json({ documents: docs });
  }),
);

documentRouter.post(
  '/',
  requireWorkspace('doc.create'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const b = parse(documentCreateSchema, req.body);
    if (b.project) {
      asObjectId(b.project);
      if (!(await Project.exists({ _id: b.project, workspace: wid }))) throw notFound('Project not found');
    }
    const d = await Doc.create({ workspace: wid, title: b.title, project: b.project ?? null, owner: req.userId });
    await recordActivity({
      workspace: wid,
      actor: req.userId,
      verb: 'document.created',
      entityType: 'document',
      entityId: d._id,
      project: d.project,
      summary: `Created document ${d.title}`,
    });
    res.status(201).json({ document: d });
  }),
);

documentRouter.get(
  '/:docId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const { doc, access } = await docAccess(req.userId, asObjectId(req.params.docId), wid);
    if (!doc || !access.read) throw notFound('Document not found');
    res.json({ document: { ...doc.toObject(), plainText: undefined }, access });
  }),
);

// Tasks that link to this document (only from projects the caller can see).
documentRouter.get(
  '/:docId/tasks',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const d = await load(req, wid, 'read');
    const tasks = await Task.find({ workspace: wid, docs: d._id, project: { $nin: await hiddenProjectIds(wid, req.userId, req.membership!.role) } })
      .select('title status project priority')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ tasks });
  }),
);

documentRouter.patch(
  '/:docId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'write');
    const b = parse(documentUpdateSchema, req.body);
    if (b.visibility && String(d.owner) !== req.userId && !['owner', 'admin'].includes(req.membership!.role)) throw forbidden('Only the document owner can change visibility');
    Object.assign(d, b);
    await d.save();
    if (b.visibility)
      await audit({ workspace: req.membership!.workspace, actor: req.userId, action: 'document.visibility', target: String(d._id), meta: { visibility: b.visibility } });
    res.json({ document: d });
  }),
);

documentRouter.delete(
  '/:docId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'read');
    if (String(d.owner) !== req.userId && !['owner', 'admin'].includes(req.membership!.role)) throw forbidden();
    closeRoom(String(d._id)); // disconnect live editors before the record moves
    await moveToTrash('document', req.membership!.workspace, d._id, req.userId);
    await recordActivity({ workspace: req.membership!.workspace, actor: req.userId, verb: 'document.deleted', project: d.project, summary: `Moved document ${d.title} to trash` });
    res.status(204).end();
  }),
);

documentRouter.post(
  '/:docId/share',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const d = await load(req, wid, 'write');
    if (String(d.owner) !== req.userId && !['owner', 'admin'].includes(req.membership!.role)) throw forbidden('Only the owner can share');
    const uid = asObjectId(req.body?.userId, 'userId');
    if (!(await Membership.exists({ workspace: wid, user: uid }))) throw notFound('User is not a workspace member');
    if (d.sharedWith.length >= 100) throw forbidden('Share limit reached');
    await Doc.updateOne({ _id: d._id }, { $addToSet: { sharedWith: uid } });
    await notify({
      user: uid,
      workspace: wid,
      type: 'share',
      title: `A document was shared with you: ${d.title}`,
      link: `/w/${wid}/d/${d._id}`,
      dedupeKey: `share:${d._id}:${uid}`,
    });
    await audit({ workspace: wid, actor: req.userId, action: 'document.share', target: String(d._id), meta: { with: uid } });
    res.status(204).end();
  }),
);
documentRouter.delete(
  '/:docId/share/:userId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'write');
    if (String(d.owner) !== req.userId && !['owner', 'admin'].includes(req.membership!.role)) throw forbidden();
    await Doc.updateOne({ _id: d._id }, { $pull: { sharedWith: asObjectId(req.params.userId) } });
    res.status(204).end();
  }),
);

// ---- Version history ----
documentRouter.get(
  '/:docId/versions',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'read');
    const v = await DocSnapshot.find({ doc: d._id }).select('-state -text').sort({ createdAt: -1 }).limit(100).populate('author', 'name');
    res.json({ versions: v });
  }),
);
documentRouter.post(
  '/:docId/versions',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'write');
    const s = await snapshot(String(d._id), 'manual', req.userId, String(req.body?.label ?? '').slice(0, 100) || undefined);
    res.status(201).json({ version: { id: String(s._id), kind: s.kind, label: s.label } });
  }),
);
documentRouter.get(
  '/:docId/versions/:versionId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const d = await load(req, req.membership!.workspace, 'read');
    const s = await DocSnapshot.findOne({ _id: asObjectId(req.params.versionId), doc: d._id });
    if (!s) throw notFound();
    res.json({ version: { id: String(s._id), kind: s.kind, label: s.label, text: s.text }, current: await currentText(String(d._id)) });
  }),
);
async function currentText(docId: string) {
  const y = await loadState(docId);
  const t = (await import('../collab/persistence.js')).plainText(y);
  y.destroy();
  return t;
}

// Restore = take a safety snapshot, then apply the old content as a NEW CRDT change on the live document.
documentRouter.post(
  '/:docId/versions/:versionId/restore',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const d = await load(req, wid, 'write');
    const s = await DocSnapshot.findOne({ _id: asObjectId(req.params.versionId), doc: d._id });
    if (!s) throw notFound();
    await snapshot(String(d._id), 'pre-restore', req.userId, 'Before restore');
    await restoreIntoRoom(String(d._id), bin(s.state), req.userId);
    await audit({ workspace: wid, actor: req.userId, action: 'document.restore', target: String(d._id), meta: { version: String(s._id) } });
    await recordActivity({ workspace: wid, actor: req.userId, verb: 'document.restored', entityType: 'document', entityId: d._id, summary: `Restored version of ${d.title}` });
    res.json({ ok: true });
  }),
);
export { Y };
