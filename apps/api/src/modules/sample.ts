// "Explore a sample workspace": gives a new account a realistic, fully editable workspace in one click.
// Only the caller is a member (no fake accounts are created), and each user gets at most one.
import * as Y from 'yjs';
import { Workspace, Membership, Project, Milestone, Task, Doc, Comment } from '../models/index.js';
import { appendUpdate, plainText, FRAGMENT } from '../collab/persistence.js';
import { recordActivity } from './services.js';

export const SAMPLE_NAME = 'Sample: Orbit mobile launch';
const day = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * day);

type Block = ['h1' | 'h2' | 'p' | 'li', string];
async function writeDoc(docId: string, userId: string, blocks: Block[]) {
  const ydoc = new Y.Doc();
  const root = ydoc.getXmlFragment(FRAGMENT);
  const element = (name: string, text: string, attrs: Record<string, unknown> = {}) => {
    const el = new Y.XmlElement(name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v as string);
    el.insert(0, [new Y.XmlText(text)]);
    return el;
  };
  const nodes: Y.XmlElement[] = [];
  let list: Y.XmlElement | null = null;
  for (const [type, text] of blocks) {
    if (type === 'li') {
      if (!list) nodes.push((list = new Y.XmlElement('bulletList')));
      const item = new Y.XmlElement('listItem');
      item.insert(0, [element('paragraph', text)]);
      list.push([item]);
      continue;
    }
    list = null;
    nodes.push(type === 'p' ? element('paragraph', text) : element('heading', text, { level: type === 'h1' ? 1 : 2 }));
  }
  root.insert(0, nodes);
  await appendUpdate(docId, Y.encodeStateAsUpdate(ydoc), userId);
  await Doc.updateOne({ _id: docId }, { plainText: plainText(ydoc) });
  ydoc.destroy();
}

export async function createSampleWorkspace(userId: string): Promise<{ workspaceId: string; created: boolean }> {
  const mine = await Membership.find({ user: userId, role: 'owner' }).distinct('workspace');
  const existing = await Workspace.findOne({ _id: { $in: mine }, name: SAMPLE_NAME }).select('_id');
  if (existing) return { workspaceId: String(existing._id), created: false };

  const ws = await Workspace.create({ name: SAMPLE_NAME, description: 'Explore SyncLayer with ready-made data. Delete it whenever you like.', owner: userId });
  const wid = String(ws._id);
  await Membership.create({ workspace: wid, user: userId, role: 'owner' });
  const project = await Project.create({
    workspace: wid,
    name: 'Mobile app launch',
    description: 'Ship the first public version of Orbit.',
    priority: 'high',
    status: 'active',
    visibility: 'workspace',
    createdBy: userId,
  });
  const web = await Project.create({
    workspace: wid,
    name: 'Marketing site',
    description: 'Landing page and docs.',
    priority: 'medium',
    status: 'planned',
    visibility: 'workspace',
    createdBy: userId,
  });
  const beta = await Milestone.create({ workspace: wid, project: project._id, name: 'Private beta', dueDate: at(9), createdBy: userId });
  const ga = await Milestone.create({ workspace: wid, project: project._id, name: 'Public launch', dueDate: at(30), createdBy: userId });

  const plan: [string, string, string, number, number, string[], unknown][] = [
    ['Define the beta success criteria', 'done', 'medium', -12, -8, ['product'], beta._id],
    ['Design the onboarding flow', 'done', 'high', -9, -3, ['design'], beta._id],
    ['Build offline-first sync engine', 'in_progress', 'urgent', -6, 4, ['engineering', 'core'], beta._id],
    ['Write privacy and data policy', 'review', 'medium', -2, -1, ['legal'], beta._id],
    ['Load-test the API', 'todo', 'high', 3, 8, ['engineering'], beta._id],
    ['Recruit twenty beta teams', 'in_progress', 'medium', -1, 7, ['growth'], beta._id],
    ['Prepare app store listing', 'todo', 'low', 10, 20, ['growth', 'design'], ga._id],
    ['Launch announcement', 'todo', 'medium', 22, 29, ['growth'], ga._id],
  ];
  const tasks = [];
  for (const [i, [title, status, priority, start, due, labels, milestone]] of plan.entries()) {
    tasks.push(
      await Task.create({
        workspace: wid,
        project: project._id,
        title,
        status,
        priority,
        labels,
        milestone,
        startDate: at(start),
        dueDate: at(due),
        assignee: i % 2 === 0 ? userId : null,
        creator: userId,
        position: (i + 1) * 1024,
        completedAt: status === 'done' ? at(due) : undefined,
      }),
    );
  }
  await Task.updateOne({ _id: tasks[4]._id }, { dependsOn: [tasks[2]._id] });
  await Task.updateOne({ _id: tasks[7]._id }, { dependsOn: [tasks[6]._id] });
  for (const [i, title] of ['Queue edits while offline', 'Merge changes on reconnect', 'Show honest sync status'].entries())
    await Task.create({ workspace: wid, project: project._id, title, parent: tasks[2]._id, status: i === 0 ? 'done' : 'todo', creator: userId, position: (20 + i) * 1024 });
  await Task.create({ workspace: wid, project: web._id, title: 'Draft the landing page copy', creator: userId, position: 1024, labels: ['growth'] });

  const doc = await Doc.create({ workspace: wid, project: project._id, title: 'Launch plan', owner: userId });
  await writeDoc(String(doc._id), userId, [
    ['h1', 'Orbit launch plan'],
    ['p', 'This document is live: open it in two windows and type in both. Go offline and keep writing; it syncs when you return.'],
    ['h2', 'Goals for the private beta'],
    ['li', 'Twenty teams using Orbit every week'],
    ['li', 'No lost edits, including on poor connections'],
    ['li', 'Time to first shared document under two minutes'],
    ['h2', 'Risks'],
    ['p', 'Sync behaviour on slow mobile networks is the biggest unknown. Select this sentence and turn it into a task.'],
  ]);
  const notes = await Doc.create({ workspace: wid, title: 'Meeting notes', owner: userId });
  await writeDoc(String(notes._id), userId, [
    ['h2', 'Weekly sync'],
    ['li', 'Beta invitations go out on Monday'],
    ['li', 'Design review moved to Thursday'],
  ]);
  await Task.updateOne({ _id: tasks[2]._id }, { docs: [doc._id] });
  await Comment.create({
    workspace: wid,
    targetType: 'task',
    targetId: tasks[2]._id,
    author: userId,
    body: 'Offline merge works in the prototype. Next: measure it on a slow network.',
  });
  await recordActivity({ workspace: wid, actor: userId, verb: 'workspace.created', summary: `Created ${SAMPLE_NAME}` });
  return { workspaceId: wid, created: true };
}
