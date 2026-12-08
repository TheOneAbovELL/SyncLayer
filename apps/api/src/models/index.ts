import mongoose, { Schema, Types } from 'mongoose';
import { TASK_PRIORITIES, TASK_STATUSES, PROJECT_STATUSES, WORKSPACE_ROLES } from '@synclayer/shared';

const oid = (ref: string, extra: object = {}) => ({ type: Schema.Types.ObjectId, ref, ...extra });
const opts = { timestamps: true } as const;

export const User = mongoose.model(
  'User',
  new Schema(
    {
      email: { type: String, required: true, unique: true, lowercase: true },
      name: { type: String, required: true },
      passwordHash: { type: String, required: true, select: false },
      emailVerified: { type: Boolean, default: false },
      verifyToken: { type: String, select: false }, // sha256 of the emailed token
      resetTokenHash: { type: String, select: false },
      resetExpires: Date,
      failedLogins: { type: Number, default: 0 },
      lockedUntil: Date,
      active: { type: Boolean, default: true },
      prefs: {
        notifyMentions: { type: Boolean, default: true },
        notifyAssignments: { type: Boolean, default: true },
        notifyInvites: { type: Boolean, default: true },
        notifyReminders: { type: Boolean, default: true },
        emailNotifications: { type: Boolean, default: false },
        theme: { type: String, default: 'system' },
      },
      bio: String,
      avatarKey: String,
      avatarMime: String,
      lastSeenAt: Date,
      totpEnabled: { type: Boolean, default: false },
      totpSecret: { type: String, select: false }, // AES-256-GCM encrypted (core/totp.ts)
      totpLastStep: { type: Number, select: false }, // a code cannot be used twice
      recoveryCodes: { type: [String], select: false, default: undefined }, // sha256, single use
    },
    opts,
  ),
);

// One row per refresh token family member. Rotation marks the old row `revoked`; reuse of a revoked token revokes the whole family.
export const Session = mongoose.model(
  'Session',
  new Schema(
    {
      user: oid('User', { required: true }),
      family: { type: String, required: true },
      tokenHash: { type: String, required: true, unique: true },
      userAgent: String,
      ip: String,
      revoked: { type: Boolean, default: false },
      rotatedAt: Date,
      expiresAt: { type: Date, required: true },
    },
    opts,
  )
    .index({ user: 1, revoked: 1 })
    .index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
);

export const Workspace = mongoose.model(
  'Workspace',
  new Schema(
    {
      name: { type: String, required: true },
      description: String,
      owner: oid('User', { required: true }),
      brandColor: { type: String, default: '#4f46e5' },
      storageUsed: { type: Number, default: 0 },
    },
    opts,
  ),
);

export const Membership = mongoose.model(
  'Membership',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      user: oid('User', { required: true }),
      role: { type: String, enum: WORKSPACE_ROLES, required: true },
    },
    opts,
  )
    .index({ workspace: 1, user: 1 }, { unique: true })
    .index({ user: 1 }),
);

export const Invitation = mongoose.model(
  'Invitation',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      email: { type: String, required: true, lowercase: true },
      role: { type: String, enum: WORKSPACE_ROLES, required: true },
      invitedBy: oid('User', { required: true }),
      tokenHash: { type: String, required: true, unique: true },
      expiresAt: { type: Date, required: true },
      status: { type: String, enum: ['pending', 'accepted', 'revoked'], default: 'pending' },
    },
    opts,
  )
    .index({ workspace: 1, status: 1 })
    .index({ email: 1, status: 1 }),
);

export const Project = mongoose.model(
  'Project',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      name: { type: String, required: true },
      description: String,
      status: { type: String, enum: PROJECT_STATUSES, default: 'active' },
      priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
      startDate: Date,
      endDate: Date,
      createdBy: oid('User'),
      archived: { type: Boolean, default: false },
      // 'private' projects are visible only to explicit members (and workspace owners/admins).
      visibility: { type: String, enum: ['workspace', 'private'], default: 'workspace' },
      members: {
        type: [new Schema({ user: oid('User', { required: true }), role: { type: String, enum: ['manager', 'editor', 'viewer'], required: true } }, { _id: false })],
        default: [],
      },
    },
    opts,
  ).index({ workspace: 1, archived: 1, updatedAt: -1 }),
);

export const Milestone = mongoose.model(
  'Milestone',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      project: oid('Project', { required: true }),
      name: { type: String, required: true },
      description: String,
      dueDate: Date,
      completed: { type: Boolean, default: false },
      completedAt: Date,
      createdBy: oid('User'),
    },
    opts,
  ).index({ workspace: 1, project: 1, dueDate: 1 }),
);

export const Task = mongoose.model(
  'Task',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      project: oid('Project', { required: true }),
      title: { type: String, required: true },
      description: String,
      status: { type: String, enum: TASK_STATUSES, default: 'todo' },
      priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
      assignee: oid('User', { default: null }),
      creator: oid('User'),
      dueDate: Date,
      startDate: Date,
      milestone: oid('Milestone', { default: null }),
      labels: [String],
      estimateMinutes: Number,
      parent: oid('Task', { default: null }),
      recurrence: { type: String, enum: ['none', 'daily', 'weekly', 'monthly'], default: 'none' },
      dependsOn: [oid('Task')], // bounded by API (max 25); cycle-checked on write
      position: { type: Number, default: 0 },
      completedAt: Date,
      version: { type: Number, default: 0 }, // optimistic concurrency
      docs: [oid('Doc')], // linked documents (bounded by API)
      clientId: String, // idempotency key for offline creates
    },
    opts,
  )
    .index({ workspace: 1, project: 1, status: 1, position: 1 })
    .index({ workspace: 1, project: 1, position: 1, _id: 1 }) // default list order (no in-memory sort)
    .index({ workspace: 1, assignee: 1, dueDate: 1 })
    .index({ title: 'text', description: 'text' }, { name: 'task_text' })
    .index({ workspace: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } })
    .index({ workspace: 1, docs: 1 }),
);

export const Doc = mongoose.model(
  'Doc',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      project: oid('Project', { default: null }),
      title: { type: String, required: true },
      owner: oid('User', { required: true }),
      visibility: { type: String, enum: ['workspace', 'private'], default: 'workspace' },
      sharedWith: [oid('User')], // explicit shares (guests, private docs); bounded by API
      plainText: { type: String, default: '' }, // derived, for search/preview only; Yjs state is the source of truth
      lastEditedBy: oid('User'),
      updateCount: { type: Number, default: 0 },
    },
    opts,
  )
    .index({ workspace: 1, updatedAt: -1 })
    .index({ title: 'text', plainText: 'text' }, { name: 'doc_text' }),
);

// Append-only Yjs update log; compacted into one row when it grows (see collab/persistence.ts).
export const DocUpdate = mongoose.model(
  'DocUpdate',
  new Schema(
    {
      doc: oid('Doc', { required: true }),
      update: { type: Buffer, required: true },
      seq: Number,
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  ).index({ doc: 1, createdAt: 1 }),
);

export const DocSnapshot = mongoose.model(
  'DocSnapshot',
  new Schema(
    {
      doc: oid('Doc', { required: true }),
      state: { type: Buffer, required: true },
      text: String,
      label: String,
      author: oid('User'),
      kind: { type: String, enum: ['auto', 'manual', 'pre-restore'], default: 'auto' },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  ).index({ doc: 1, createdAt: -1 }),
);

export const Comment = mongoose.model(
  'Comment',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      targetType: { type: String, enum: ['task', 'document'], required: true },
      targetId: oid('', { required: true }),
      parent: oid('Comment', { default: null }),
      author: oid('User', { required: true }),
      body: { type: String, required: true },
      mentions: [oid('User')],
      resolved: { type: Boolean, default: false },
      edited: Boolean,
      deleted: Boolean,
    },
    opts,
  )
    .index({ workspace: 1, targetType: 1, targetId: 1, createdAt: 1 })
    .index({ body: 'text' }, { name: 'comment_text' }),
);

export const Notification = mongoose.model(
  'Notification',
  new Schema(
    {
      user: oid('User', { required: true }),
      workspace: oid('Workspace'),
      type: { type: String, required: true },
      title: String,
      link: String,
      read: { type: Boolean, default: false },
      dedupeKey: { type: String }, // makes processing idempotent
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  )
    .index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 }) // retention: notifications expire after 90 days
    .index({ user: 1, read: 1, createdAt: -1 })
    .index({ dedupeKey: 1 }, { unique: true, sparse: true }),
);

export const Activity = mongoose.model(
  'Activity',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      actor: oid('User'),
      verb: { type: String, required: true },
      entityType: String,
      entityId: Schema.Types.ObjectId,
      project: oid('Project'),
      summary: String,
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  )
    .index({ workspace: 1, createdAt: -1 })
    .index({ createdAt: 1 }, { expireAfterSeconds: 365 * 86400 }) // retention: activity feed entries expire after a year (audit log is kept)
    .index({ workspace: 1, project: 1, createdAt: -1 }),
);

// Security audit log: append-only. No update/delete is exposed by any route; schema hooks reject mutation.
const auditSchema = new Schema(
  {
    workspace: oid('Workspace'),
    actor: oid('User'),
    action: { type: String, required: true },
    target: String,
    meta: Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
).index({ workspace: 1, createdAt: -1 });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const)
  auditSchema.pre(op as 'updateOne', function () {
    throw new Error('Audit events are immutable');
  });
export const Audit = mongoose.model('Audit', auditSchema);

export const FileRec = mongoose.model(
  'File',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      uploader: oid('User', { required: true }),
      targetType: String,
      targetId: Schema.Types.ObjectId,
      name: { type: String, required: true },
      mime: String,
      size: Number,
      storageKey: { type: String, required: true },
    },
    opts,
  ).index({ workspace: 1, targetType: 1, targetId: 1 }),
);

/** Transactional-outbox style durable job queue (email delivery, reminders). Claimed with an atomic findOneAndUpdate; retried with backoff; 'dead' = dead-letter. */
export const OutboxJob = mongoose.model(
  'OutboxJob',
  new Schema(
    {
      type: { type: String, enum: ['email'], required: true },
      payload: { type: Schema.Types.Mixed, required: true },
      status: { type: String, enum: ['pending', 'processing', 'done', 'dead'], default: 'pending' },
      attempts: { type: Number, default: 0 },
      maxAttempts: { type: Number, default: 5 },
      runAt: { type: Date, default: Date.now },
      lockedUntil: Date,
      lastError: String,
      doneAt: Date,
      dedupeKey: { type: String },
    },
    opts,
  )
    .index({ status: 1, runAt: 1 })
    .index({ dedupeKey: 1 }, { unique: true, sparse: true })
    .index({ doneAt: 1 }, { expireAfterSeconds: 7 * 86400 }),
); // successful jobs are purged after 7 days (dead ones have no doneAt and stay)

/**
 * Deleted tasks and documents are MOVED here (not flagged), so no existing query can ever return deleted data.
 * Their comments, files and document history stay keyed by the same id until restore or purge.
 */
export const Trash = mongoose.model(
  'Trash',
  new Schema(
    {
      workspace: oid('Workspace', { required: true }),
      kind: { type: String, enum: ['task', 'document'], required: true },
      refId: { type: Schema.Types.ObjectId, required: true, unique: true },
      project: oid('Project'),
      title: String,
      deletedBy: oid('User', { required: true }),
      data: { type: Schema.Types.Mixed, required: true }, // the raw record, byte-for-byte restorable
      dependents: [Schema.Types.ObjectId], // tasks that depended on a deleted task
      purgeAt: { type: Date, required: true },
    },
    { timestamps: { createdAt: true, updatedAt: false }, minimize: false },
  )
    .index({ workspace: 1, createdAt: -1 })
    .index({ purgeAt: 1 }),
);

export const Migration = mongoose.model('Migration', new Schema({ name: { type: String, unique: true, required: true }, appliedAt: { type: Date, default: Date.now } }));

export { Types };
