import { Router } from 'express';
import multer from 'multer';
import { FileRec, Workspace, Task, Project } from '../models/index.js';
import { requireAuth, requireWorkspace, wrap, asObjectId } from '../core/http.js';
import { badRequest, forbidden, notFound, HttpError } from '../core/errors.js';
import { config } from '../core/config.js';
import { storage, newKey } from './storage.js';
import { recordActivity } from './services.js';
import { docAccess } from './doc-access.js';
import { projectLevel, atLeast } from './project-access.js';
import { can, type WorkspaceRole } from '@synclayer/shared';

// Allow-list by declared MIME *and* magic bytes (declared type alone is attacker-controlled). SVG/HTML are deliberately absent (script-capable).
export const ALLOWED: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 4).toString('hex') === '89504e47',
  'image/jpeg': (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff',
  'image/gif': (b) => b.subarray(0, 3).toString() === 'GIF',
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 4).toString() === '%PDF',
  'text/plain': (b) => !b.subarray(0, 512).includes(0),
};
export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const INLINE_OK = new Set([...IMAGE_MIMES, 'application/pdf']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.MAX_UPLOAD_BYTES, files: 1 } });

export const fileRouter = Router({ mergeParams: true });
fileRouter.use(requireAuth);

/** Authorizes access to a file's target. Files with no target are workspace-wide (any member). */
async function assertTargetAccess(userId: string, wid: string, role: WorkspaceRole, type: string | undefined | null, id: string | undefined | null, write: boolean) {
  if (!type) return;
  if (!id) throw badRequest('targetId required');
  asObjectId(id, 'targetId');
  if (type === 'task') {
    const t = await Task.findOne({ _id: id, workspace: wid }).select('project');
    if (!t) throw notFound('Target not found');
    const p = await Project.findOne({ _id: t.project, workspace: wid }).select('visibility members');
    if (!p) throw notFound('Target not found');
    const lvl = projectLevel(p, userId, role);
    if (lvl === 'none') throw notFound('Target not found');
    if (write && !atLeast(lvl, 'edit')) throw forbidden('Insufficient project permission');
  } else if (type === 'document') {
    const { doc, access } = await docAccess(userId, id, wid);
    if (!doc || !access.read) throw notFound('Target not found');
    if (write && !access.write) throw forbidden('Read-only access');
  } else throw badRequest('Unsupported targetType');
}

fileRouter.post(
  '/',
  requireWorkspace('file.upload'),
  upload.single('file'),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const f = (req as unknown as { file?: Express.Multer.File }).file;
    if (!f) throw badRequest('No file');
    const check = ALLOWED[f.mimetype];
    if (!check || !check(f.buffer)) throw new HttpError(415, 'unsupported_type', 'File type not allowed');
    const targetType = typeof req.body?.targetType === 'string' ? req.body.targetType : undefined;
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId : undefined;
    if (targetType === 'document' && !IMAGE_MIMES.has(f.mimetype)) throw new HttpError(415, 'unsupported_type', 'Only images can be embedded in documents');
    await assertTargetAccess(req.userId, wid, req.membership!.role, targetType, targetId, true);
    // Reserve quota atomically (a read-then-write check would let parallel uploads overshoot).
    const reserved = await Workspace.updateOne({ _id: wid, storageUsed: { $lte: config.WORKSPACE_QUOTA_BYTES - f.size } }, { $inc: { storageUsed: f.size } });
    if (!reserved.modifiedCount) throw new HttpError(413, 'quota_exceeded', 'Workspace storage quota exceeded');
    const key = newKey();
    try {
      await storage.put(key, f.buffer, f.mimetype);
      const name = f.originalname.replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'file';
      const rec = await FileRec.create({ workspace: wid, uploader: req.userId, targetType, targetId, name, mime: f.mimetype, size: f.size, storageKey: key });
      await recordActivity({ workspace: wid, actor: req.userId, verb: 'file.uploaded', entityType: 'file', entityId: rec._id, summary: `Uploaded ${name}` });
      res.status(201).json({ file: { id: String(rec._id), name, mime: rec.mime, size: rec.size } });
    } catch (e) {
      await Workspace.updateOne({ _id: wid }, { $inc: { storageUsed: -f.size } });
      await storage.del(key).catch(() => undefined);
      throw e;
    }
  }),
);

fileRouter.get(
  '/',
  requireWorkspace(),
  wrap(async (req, res) => {
    const wid = req.membership!.workspace;
    const q: Record<string, unknown> = { workspace: wid };
    if (typeof req.query.targetId === 'string') {
      q.targetId = asObjectId(req.query.targetId);
      const tt = typeof req.query.targetType === 'string' ? req.query.targetType : 'task';
      await assertTargetAccess(req.userId, wid, req.membership!.role, tt, String(q.targetId), false);
      q.targetType = tt;
    } else if (req.membership!.role === 'guest') throw forbidden('Guests can list files only for a specific target');
    else q.targetType = { $in: [null] }; // workspace-wide files only; target-bound files are listed through their target
    res.json({ files: await FileRec.find(q).select('name mime size createdAt uploader').populate('uploader', 'name').sort({ createdAt: -1 }).limit(100) });
  }),
);

// Authorized download: files are never served from a public static path.
fileRouter.get(
  '/:fileId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const f = await FileRec.findOne({ _id: asObjectId(req.params.fileId), workspace: req.membership!.workspace });
    if (!f) throw notFound();
    await assertTargetAccess(req.userId, f.workspace as unknown as string, req.membership!.role, f.targetType, f.targetId ? String(f.targetId) : undefined, false);
    const data = await storage.get(f.storageKey);
    const inline = INLINE_OK.has(f.mime ?? '') && req.query.download !== 'true';
    res.set({
      'Content-Type': f.mime ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(f.name)}"`,
    });
    res.send(data);
  }),
);
fileRouter.delete(
  '/:fileId',
  requireWorkspace(),
  wrap(async (req, res) => {
    const f = await FileRec.findOne({ _id: asObjectId(req.params.fileId), workspace: req.membership!.workspace });
    if (!f) throw notFound();
    await assertTargetAccess(req.userId, req.membership!.workspace, req.membership!.role, f.targetType, f.targetId ? String(f.targetId) : undefined, false);
    if (String(f.uploader) !== req.userId && !can(req.membership!.role, 'members.manage')) throw forbidden();
    await storage.del(f.storageKey);
    await f.deleteOne();
    await Workspace.updateOne({ _id: f.workspace }, { $inc: { storageUsed: -(f.size ?? 0) } });
    res.status(204).end();
  }),
);
