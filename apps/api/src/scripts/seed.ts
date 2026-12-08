// Development/demo data. Refuses to run in production.
import { connectDb, disconnectDb } from '../core/db.js';
import { config } from '../core/config.js';
import { User, Workspace, Membership, Project, Task, Doc } from '../models/index.js';
import { hashPassword } from '../core/security.js';

if (config.NODE_ENV === 'production') throw new Error('Refusing to seed production');
await connectDb();
const pw = await hashPassword('demo-password-123');
const [ada, grace] = await Promise.all(
  ['Ada Lovelace:ada@demo.test', 'Grace Hopper:grace@demo.test'].map(async (s) => {
    const [name, email] = s.split(':');
    return (await User.findOne({ email })) ?? User.create({ name, email, passwordHash: pw, emailVerified: true });
  }),
);
const ws = await Workspace.create({ name: 'Demo Studio', owner: ada._id });
await Membership.create([
  { workspace: ws._id, user: ada._id, role: 'owner' },
  { workspace: ws._id, user: grace._id, role: 'member' },
]);
const p = await Project.create({
  workspace: ws._id,
  name: 'Website relaunch',
  description: 'Ship the new marketing site',
  createdBy: ada._id,
  endDate: new Date(Date.now() + 14 * 86400_000),
});
const day = 86400_000;
await Task.create([
  {
    workspace: ws._id,
    project: p._id,
    title: 'Draft launch brief',
    status: 'in_progress',
    assignee: grace._id,
    creator: ada._id,
    dueDate: new Date(Date.now() + 2 * day),
    position: 1024,
  },
  {
    workspace: ws._id,
    project: p._id,
    title: 'Design homepage',
    status: 'todo',
    assignee: ada._id,
    creator: ada._id,
    dueDate: new Date(Date.now() - day),
    position: 1024,
    priority: 'high',
  },
  { workspace: ws._id, project: p._id, title: 'Set up analytics', status: 'done', creator: ada._id, position: 1024 },
]);
await Doc.create({ workspace: ws._id, project: p._id, title: 'Launch brief', owner: ada._id });
// eslint-disable-next-line no-console -- CLI script output
console.log('Seeded. Log in as ada@demo.test / grace@demo.test with password: demo-password-123 (demo only)');
await disconnectDb();
