import mongoose from 'mongoose';
import { Migration, Project, Task, User, Milestone, Trash } from '../models/index.js';
import { logger } from './logger.js';

/**
 * Versioned, idempotent migrations. Each runs once (recorded in `migrations`), in name order, before the API accepts traffic.
 * Never edit an applied migration; add a new one. Every `up` must be safe to re-run (a crash between `up` and the record).
 */
export interface Mig {
  name: string;
  up(): Promise<void>;
}
export const migrations: Mig[] = [
  {
    name: '0001-baseline-indexes',
    up: async () => {
      await mongoose.syncIndexes();
    },
  },
  {
    name: '0002-project-visibility-default',
    up: async () => {
      await Project.updateMany({ visibility: { $exists: false } }, { $set: { visibility: 'workspace', members: [] } });
    },
  },
  {
    name: '0003-user-pref-defaults',
    up: async () => {
      await User.updateMany({ 'prefs.notifyReminders': { $exists: false } }, { $set: { 'prefs.notifyReminders': true, 'prefs.emailNotifications': false } });
    },
  },
  {
    name: '0004-task-milestone-index',
    up: async () => {
      await Task.collection.createIndex({ workspace: 1, milestone: 1 }, { sparse: true });
      await Milestone.init();
    },
  },
  {
    name: '0005-v1.1-trash-links-idempotency',
    up: async () => {
      await Task.createIndexes();
      await Trash.createIndexes();
    },
  },
];

export async function runMigrations(list: Mig[] = migrations): Promise<string[]> {
  const applied: string[] = [];
  for (const m of [...list].sort((a, b) => a.name.localeCompare(b.name))) {
    if (await Migration.exists({ name: m.name })) continue;
    logger.info({ migration: m.name }, 'applying migration');
    await m.up();
    await Migration.updateOne({ name: m.name }, { $setOnInsert: { name: m.name } }, { upsert: true });
    applied.push(m.name);
  }
  return applied;
}
