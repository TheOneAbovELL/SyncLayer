import { Membership, Doc, Project } from '../models/index.js';
import { projectLevel } from './project-access.js';
import { can, type WorkspaceRole } from '@synclayer/shared';

export interface DocAccess {
  read: boolean;
  write: boolean;
  role?: WorkspaceRole;
}

/** Single authorization decision used by REST *and* the WebSocket gateway. Always re-reads membership (no cached grants). */
export async function docAccess(userId: string, docId: string, workspaceId?: string): Promise<{ doc: InstanceType<typeof Doc> | null; access: DocAccess }> {
  const none = { doc: null, access: { read: false, write: false } };
  const doc = await Doc.findOne(workspaceId ? { _id: docId, workspace: workspaceId } : { _id: docId });
  if (!doc) return none;
  const m = await Membership.findOne({ workspace: doc.workspace, user: userId });
  if (!m) return none;
  if (doc.project) {
    // documents inherit the visibility of their project: hidden private project => hidden document
    const p = await Project.findOne({ _id: doc.project, workspace: doc.workspace }).select('visibility members');
    if (p && projectLevel(p, userId, m.role) === 'none') return none;
  }
  const shared = doc.sharedWith.some((u) => String(u) === userId) || String(doc.owner) === userId;
  const isAdmin = m.role === 'owner' || m.role === 'admin';
  const baseRead = doc.visibility === 'private' ? shared : m.role === 'guest' ? shared : can(m.role, 'content.read');
  const read = baseRead || (isAdmin && doc.visibility === 'workspace');
  const write = read && can(m.role, 'doc.write');
  return { doc, access: { read, write, role: m.role } };
}
