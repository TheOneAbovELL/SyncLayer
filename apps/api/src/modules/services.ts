// Cross-cutting application services: activity feed, audit log, notifications (idempotent).
import { Activity, Audit, Notification, Membership, User, Comment, FileRec, Workspace } from '../models/index.js';
import { storage } from './storage.js';
import { logger } from '../core/logger.js';
import { emitToUser } from '../core/events.js';

export const recordActivity = (a: { workspace: string; actor?: string; verb: string; entityType?: string; entityId?: unknown; project?: unknown; summary?: string }) =>
  Activity.create(a).catch((e) => logger.error({ err: e }, 'activity write failed'));

export const audit = (a: { workspace?: string; actor?: string; action: string; target?: string; meta?: unknown; ip?: string }) =>
  Audit.create(a).catch((e) => logger.error({ err: e }, 'audit write failed'));

type Pref = 'notifyMentions' | 'notifyAssignments' | 'notifyInvites' | 'notifyReminders';
/** Idempotent via dedupeKey: re-processing the same logical event never creates a second notification. */
export async function notify(n: { user: string; workspace?: string; type: string; title: string; link?: string; dedupeKey: string; pref?: Pref }) {
  if (n.pref) {
    const u = await User.findById(n.user).select('prefs');
    if (u && u.prefs?.[n.pref] === false) return null;
  }
  try {
    const doc = await Notification.create(n);
    emitToUser(n.user, 'notification', { id: String(doc._id), type: n.type, title: n.title });
    return doc;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return null; // duplicate: already delivered
    throw e;
  }
}
export const memberIds = async (workspace: string) => (await Membership.find({ workspace }).select('user')).map((m) => String(m.user));

/** Removes comments and attachments owned by a deleted task/document, releases their storage quota, and deletes the blobs. */
export async function purgeTargetData(workspace: string, targetType: 'task' | 'document', targetId: unknown) {
  await Comment.deleteMany({ workspace, targetType, targetId });
  const files = await FileRec.find({ workspace, targetType, targetId }).select('storageKey size').lean();
  if (!files.length) return;
  await FileRec.deleteMany({ _id: { $in: files.map((f) => f._id) } });
  await Workspace.updateOne({ _id: workspace }, { $inc: { storageUsed: -files.reduce((n, f) => n + (f.size ?? 0), 0) } });
  await Promise.all(files.map((f) => storage.del(f.storageKey).catch((e) => logger.error({ err: e }, 'blob delete failed'))));
}
