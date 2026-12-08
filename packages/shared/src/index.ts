import { z } from 'zod';

// ---------- Roles & permissions (single source of truth for API and UI hints) ----------
export const WORKSPACE_ROLES = ['owner', 'admin', 'manager', 'member', 'guest'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

const ROLE_RANK: Record<WorkspaceRole, number> = { guest: 0, member: 1, manager: 2, admin: 3, owner: 4 };

export const roleAtLeast = (role: WorkspaceRole, min: WorkspaceRole): boolean => ROLE_RANK[role] >= ROLE_RANK[min];

export type Action =
  'workspace.manage' | 'members.manage' | 'project.create' | 'project.manage' | 'task.write' | 'doc.create' | 'doc.write' | 'comment.write' | 'file.upload' | 'content.read';

const ACTION_MIN_ROLE: Record<Action, WorkspaceRole> = {
  'workspace.manage': 'admin',
  'members.manage': 'admin',
  'project.create': 'manager',
  'project.manage': 'manager',
  'task.write': 'member',
  'doc.create': 'member',
  'doc.write': 'member',
  'comment.write': 'member',
  'file.upload': 'member',
  'content.read': 'guest',
};
export const can = (role: WorkspaceRole, action: Action): boolean => roleAtLeast(role, ACTION_MIN_ROLE[action]);

// ---------- Domain enums ----------
export const TASK_STATUSES = ['todo', 'in_progress', 'review', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const PROJECT_STATUSES = ['planned', 'active', 'on_hold', 'completed', 'archived'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// ---------- Validation schemas ----------
const password = z.string().min(10, 'At least 10 characters').max(128);
export const registerSchema = z.object({
  email: z
    .string()
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  name: z.string().trim().min(1).max(80),
  password,
});
export const loginSchema = z.object({
  email: z
    .string()
    .email()
    .transform((s) => s.toLowerCase()),
  password: z.string().min(1).max(128),
  code: z.string().trim().max(20).optional(), // TOTP or recovery code when two-factor sign-in is on
});
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });
export const forgotSchema = z.object({
  email: z
    .string()
    .email()
    .transform((s) => s.toLowerCase()),
});
export const resetSchema = z.object({ token: z.string().min(10), newPassword: password });

export const workspaceSchema = z.object({ name: z.string().trim().min(1).max(80), description: z.string().max(500).optional() });
export const inviteSchema = z.object({
  email: z
    .string()
    .email()
    .transform((s) => s.toLowerCase()),
  role: z.enum(['admin', 'manager', 'member', 'guest']),
});
export const roleChangeSchema = z.object({ role: z.enum(['admin', 'manager', 'member', 'guest']) });

export const projectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(2000).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  visibility: z.enum(['workspace', 'private']).optional(),
});
export const PROJECT_ROLES = ['manager', 'editor', 'viewer'] as const;
export const projectMemberSchema = z.object({ user: z.string(), role: z.enum(PROJECT_ROLES) });
export const milestoneSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(1000).optional(),
  dueDate: z.coerce.date().nullable().optional(),
  completed: z.boolean().optional(),
});
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  bio: z.string().max(280).optional(),
  prefs: z
    .object({
      notifyMentions: z.boolean().optional(),
      notifyAssignments: z.boolean().optional(),
      notifyInvites: z.boolean().optional(),
      notifyReminders: z.boolean().optional(),
      emailNotifications: z.boolean().optional(),
      theme: z.enum(['system', 'light', 'dark']).optional(),
    })
    .optional(),
});

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assignee: z.string().nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  startDate: z.coerce.date().nullable().optional(),
  labels: z.array(z.string().max(30)).max(20).optional(),
  estimateMinutes: z.number().int().min(0).max(100000).optional(),
  parent: z.string().nullable().optional(),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional(),
  milestone: z.string().nullable().optional(),
  clientId: z.string().min(8).max(64).optional(), // idempotency key: replaying an offline create returns the same task
});
export const taskUpdateSchema = taskCreateSchema
  .omit({ clientId: true })
  .partial()
  .extend({ version: z.number().int().min(0) });
export const dependencySchema = z.object({ dependsOn: z.string() });
export const taskLinkSchema = z.object({ documentId: z.string() });
export const totpSetupSchema = z.object({ password: z.string().min(1).max(128) });
export const totpCodeSchema = z.object({ code: z.string().trim().min(6).max(20) });
export const totpDisableSchema = totpSetupSchema.merge(totpCodeSchema);
export const TRASH_RETENTION_DAYS = 30;

export const documentCreateSchema = z.object({ title: z.string().trim().min(1).max(200), project: z.string().nullable().optional() });
export const documentUpdateSchema = z.object({ title: z.string().trim().min(1).max(200).optional(), visibility: z.enum(['workspace', 'private']).optional() });
export const commentSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  targetType: z.enum(['task', 'document']),
  targetId: z.string(),
  parent: z.string().nullable().optional(),
  mentions: z.array(z.string()).max(20).optional(),
});

export const SYNC_STATES = ['saved-local', 'pending', 'syncing', 'synced', 'failed', 'offline'] as const;
export type SyncState = (typeof SYNC_STATES)[number];
