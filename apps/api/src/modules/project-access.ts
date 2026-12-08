import { Project } from '../models/index.js';
import { notFound, forbidden } from '../core/errors.js';
import { asObjectId } from '../core/http.js';
import type { WorkspaceRole } from '@synclayer/shared';

export type ProjectLevel = 'none' | 'view' | 'edit' | 'manage';
const RANK = { none: 0, view: 1, edit: 2, manage: 3 } as const;
type P = { visibility?: string; members?: { user?: unknown; role: string }[] };

/**
 * Effective project level. Owners/admins always manage. An explicit project role applies first
 * (manager→manage, editor→edit, viewer→view). Otherwise 'workspace' projects follow the workspace role
 * (manager→manage, member→edit, guest→view) and 'private' projects are invisible. Writes additionally need the workspace-level action.
 */
export function projectLevel(p: P, userId: string, role: WorkspaceRole): ProjectLevel {
  if (role === 'owner' || role === 'admin') return 'manage';
  const m = p.members?.find((x) => String(x.user) === userId);
  if (m) return m.role === 'manager' ? 'manage' : m.role === 'editor' ? 'edit' : 'view';
  if (p.visibility === 'private') return 'none';
  return role === 'manager' ? 'manage' : role === 'member' ? 'edit' : 'view';
}
export const atLeast = (l: ProjectLevel, min: ProjectLevel) => RANK[l] >= RANK[min];

/** Loads a project inside the tenant and enforces the minimum level. Hidden projects are 404 (existence not revealed). */
export async function loadProjectFor(workspace: string, userId: string, role: WorkspaceRole, id: unknown, min: ProjectLevel = 'view') {
  const project = await Project.findOne({ _id: asObjectId(id, 'projectId'), workspace });
  if (!project) throw notFound('Project not found');
  const level = projectLevel(project, userId, role);
  if (level === 'none') throw notFound('Project not found');
  if (!atLeast(level, min)) throw forbidden('Insufficient project permission');
  return { project, level };
}

/** Project ids the caller must NOT see (private, not a member, not admin). Used to filter lists, search, dashboards. */
export async function hiddenProjectIds(workspace: string, userId: string, role: WorkspaceRole): Promise<string[]> {
  if (role === 'owner' || role === 'admin') return [];
  const rows = await Project.find({ workspace, visibility: 'private', 'members.user': { $ne: userId } })
    .select('_id')
    .lean();
  return rows.map((r) => String(r._id));
}

/** Projects where the caller may not write (hidden ones included). Used to scope bulk mutations. */
export async function nonEditableProjectIds(workspace: string, userId: string, role: WorkspaceRole): Promise<string[]> {
  if (role === 'owner' || role === 'admin') return [];
  const all = await Project.find({ workspace }).select('visibility members').limit(2000).lean();
  return all.filter((p) => !atLeast(projectLevel(p, userId, role), 'edit')).map((p) => String(p._id));
}
