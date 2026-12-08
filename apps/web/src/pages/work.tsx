import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Flag,
  Users as UsersIcon,
  Plus,
  Calendar as CalIcon,
  LayoutGrid,
  List as ListIcon,
  BarChart3,
  AlertTriangle,
  FolderKanban,
  X,
  Trash2,
  GripVertical,
  Archive,
  CalendarRange,
  ListChecks,
  WifiOff,
} from 'lucide-react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import Timeline from '../components/Timeline';
import { Labels, LabelChip, Subtasks, LinkedDocuments } from '../components/TaskExtras';
import { createTask, queueUpdate, mustQueue, isUnreachable } from '../lib/offline';
import { CountUp } from '../components/CountUp';
import { api } from '../lib/api';
import { errMsg, toast, useAuth } from '../lib/store';
import { useMembers, useWorkspace, fmtDate, ago } from '../lib/hooks';
import { Comments } from '../components/Comments';
import { Attachments } from '../components/Attachments';
import { Milestones, ProjectAccess } from '../components/ProjectPanels';
import { Avatar, Badge, Button, Confirm, Empty, ErrorState, Field, Modal, Skeleton, Spinner, cx, usePresence } from '../components/ui';
import { TASK_STATUSES, TASK_PRIORITIES, can, type WorkspaceRole } from '@synclayer/shared';

const STATUS_LABEL: Record<string, string> = { todo: 'To do', in_progress: 'In progress', review: 'Review', done: 'Done' };
const PRIO_TONE: Record<string, 'muted' | 'warn' | 'danger' | 'accent'> = { low: 'muted', medium: 'accent', high: 'warn', urgent: 'danger' };
export interface Task {
  _id: string;
  title: string;
  description?: string;
  status: string;
  priority: string;
  assignee?: string | null;
  dueDate?: string | null;
  startDate?: string | null;
  labels: string[];
  version: number;
  position: number;
  dependsOn: string[];
  project: string;
  recurrence?: string;
  estimateMinutes?: number;
  parent?: string | null;
  milestone?: string | null;
  pending?: boolean; // created offline, not yet on the server
}
type Member = { userId: string; name: string; hasAvatar?: boolean };
const isOverdue = (t: Task) => !!t.dueDate && t.status !== 'done' && new Date(t.dueDate) < new Date();
export const useRole = (wid: string) => (useWorkspace(wid).data?.role ?? 'guest') as WorkspaceRole;

function Sec({ title, children, to }: { title: string; children: ReactNode; to?: string }) {
  return (
    <section className="card card-hover p-5">
      <div className="flex justify-between mb-2">
        <h2 className="font-semibold">{title}</h2>
        {to && (
          <Link to={to} className="text-xs text-accent">
            View all
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function Dashboard() {
  const { workspaceId = '' } = useParams();
  const q = useQuery({ queryKey: ['dash', workspaceId], queryFn: () => api(`/workspaces/${workspaceId}/dashboard`) });
  const user = useAuth((s) => s.user)!;
  if (q.isLoading)
    return (
      <div className="p-6 grid md:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-40 !rounded-lg" />
        ))}
      </div>
    );
  if (q.error)
    return (
      <div className="p-6">
        <ErrorState error={q.error} retry={() => q.refetch()} />
      </div>
    );
  const d = q.data;
  const base = `/w/${workspaceId}`;
  const TaskRow = ({ t }: { t: any }) => (
    <Link to={`${base}/p/${t.project}?task=${t._id}`} className="flex justify-between gap-2 py-1.5 hover:text-accent">
      <span className="truncate">{t.title}</span>
      <span className="text-xs text-muted shrink-0">{fmtDate(t.dueDate)}</span>
    </Link>
  );
  const hour = new Date().getHours();
  const stats = [
    { label: 'Assigned to me', value: d.assigned.length, icon: ListIcon, tone: 'text-accent' },
    { label: 'Overdue', value: d.overdue.length, icon: AlertTriangle, tone: d.overdue.length ? 'text-danger' : 'text-muted' },
    { label: 'Due this week', value: d.upcoming.length, icon: CalIcon, tone: 'text-warn' },
    { label: 'Active projects', value: d.projects.length, icon: FolderKanban, tone: 'text-success' },
  ];
  return (
    <div className="page space-y-5">
      <div>
        <h1 className="text-xl font-semibold">
          Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, {user.name.split(' ')[0]}
        </h1>
        <p className="text-sm text-muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <div key={s.label} className="card p-4 flex items-center gap-3 animate-fade [animation-fill-mode:backwards]" style={{ animationDelay: `${i * 40}ms` }}>
            <span className={cx('h-9 w-9 grid place-items-center rounded-lg bg-subtle shrink-0', s.tone)}>
              <s.icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-2xl font-semibold leading-none tabular-nums">
                <CountUp value={s.value} />
              </p>
              <p className="text-xs text-muted mt-1 truncate">{s.label}</p>
            </div>
          </div>
        ))}
      </div>
      {!!d.invitations.length && (
        <div className="card p-3 border-accent/40 flex justify-between items-center">
          <span>{d.invitations.length} pending invitation(s)</span>
          <Link to="/invitations" className="btn-secondary">
            Review
          </Link>
        </div>
      )}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 stagger">
        <Sec title="Active projects" to={`${base}/projects`}>
          {d.projects.length ? (
            d.projects.map((p: any) => (
              <Link key={p._id} to={`${base}/p/${p._id}`} className="flex justify-between py-1.5 hover:text-accent">
                <span>{p.name}</span>
                <Badge tone={PRIO_TONE[p.priority]}>{p.priority}</Badge>
              </Link>
            ))
          ) : (
            <p className="text-muted text-sm">No active projects.</p>
          )}
        </Sec>
        <Sec title="Assigned to me">{d.assigned.length ? d.assigned.map((t: any) => <TaskRow key={t._id} t={t} />) : <p className="text-muted text-sm">Nothing assigned.</p>}</Sec>
        <Sec title="Overdue">{d.overdue.length ? d.overdue.map((t: any) => <TaskRow key={t._id} t={t} />) : <p className="text-muted text-sm">No overdue tasks.</p>}</Sec>
        <Sec title="Due this week">{d.upcoming.length ? d.upcoming.map((t: any) => <TaskRow key={t._id} t={t} />) : <p className="text-muted text-sm">Nothing due soon.</p>}</Sec>
        <Sec title="Recent documents" to={`${base}/docs`}>
          {d.docs.length ? (
            d.docs.map((x: any) => (
              <Link key={x._id} to={`${base}/d/${x._id}`} className="flex justify-between py-1.5 hover:text-accent">
                <span className="truncate">{x.title}</span>
                <span className="text-xs text-muted">{ago(x.updatedAt)}</span>
              </Link>
            ))
          ) : (
            <p className="text-muted text-sm">No documents yet.</p>
          )}
        </Sec>
        <Sec title="Team activity" to={`${base}/activity`}>
          {d.activity.length ? (
            d.activity.slice(0, 6).map((a: any) => (
              <p key={a._id} className="py-1 text-sm">
                <b>{a.actor?.name ?? 'Someone'}</b> <span className="text-muted">{a.summary}</span>
              </p>
            ))
          ) : (
            <p className="text-muted text-sm">No activity yet.</p>
          )}
        </Sec>
      </div>
    </div>
  );
}

export function Projects() {
  const { workspaceId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const role = useRole(workspaceId);
  const [show, setShow] = useState(false);
  const [archived, setArchived] = useState(false);
  const [f, setF] = useState({ name: '', description: '', priority: 'medium', visibility: 'workspace' });
  const q = useQuery({
    queryKey: ['projects', workspaceId, archived],
    queryFn: async () => (await api(`/workspaces/${workspaceId}/projects?archived=${archived}`)).projects as any[],
  });
  const create = useMutation({
    mutationFn: () => api(`/workspaces/${workspaceId}/projects`, { method: 'POST', body: f }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      setShow(false);
      nav(`/w/${workspaceId}/p/${r.project._id}`);
    },
    onError: (e) => toast(errMsg(e), 'err'),
  });
  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h1 className="page-title">Projects</h1>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setArchived(!archived)}>
            {archived ? 'Show active' : 'Show archived'}
          </Button>
          {can(role, 'project.create') && (
            <Button variant="primary" onClick={() => setShow(true)}>
              <Plus className="h-4 w-4" />
              New project
            </Button>
          )}
        </div>
      </div>
      {q.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-busy="true" aria-label="Loading projects">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 !rounded-lg" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : q.data?.length ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 stagger">
          {q.data.map((p) => (
            <Link
              key={p._id}
              to={`/w/${workspaceId}/p/${p._id}`}
              className="card card-hover p-5 relative overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-accent before:to-accent-2"
            >
              <p className="font-medium">{p.name}</p>
              <p className="text-muted text-sm line-clamp-2 min-h-[2.5rem]">{p.description || 'No description'}</p>
              <div className="flex gap-2 mt-2">
                <Badge>{p.status}</Badge>
                {p.visibility === 'private' && <Badge tone="warn">Private</Badge>}
                <Badge tone={PRIO_TONE[p.priority]}>{p.priority}</Badge>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Empty
          icon={<FolderKanban />}
          title={archived ? 'No archived projects' : 'No projects yet'}
          hint={can(role, 'project.create') ? 'Create a project to start tracking tasks.' : 'Ask a manager or admin to create one.'}
        />
      )}
      <Modal
        open={show}
        onClose={() => setShow(false)}
        title="New project"
        footer={
          <>
            <Button onClick={() => setShow(false)}>Cancel</Button>
            <Button variant="primary" loading={create.isPending} disabled={!f.name.trim()} onClick={() => create.mutate()}>
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name">
            <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <textarea className="input h-20 py-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <Field label="Priority">
            <select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
              {TASK_PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Visibility">
            <select className="input" value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}>
              <option value="workspace">Everyone in the workspace</option>
              <option value="private">Private (invited people only)</option>
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}

type View = 'board' | 'list' | 'timeline' | 'calendar' | 'overview' | 'milestones' | 'access';
export function ProjectPage() {
  const { workspaceId = '', projectId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const qc = useQueryClient();
  const role = useRole(workspaceId);
  const members = useMembers(workspaceId);
  const view = (sp.get('view') as View) || 'board';
  const taskId = sp.get('task');
  const drawer = usePresence(!!taskId, 190);
  const lastTask = useRef(taskId);
  if (taskId) lastTask.current = taskId;
  const [filter, setFilter] = useState({ q: '', assignee: '', priority: '', label: '' });
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const proj = useQuery({ queryKey: ['project', projectId], queryFn: () => api(`/workspaces/${workspaceId}/projects/${projectId}`) });
  const tasks = useQuery({ queryKey: ['tasks', projectId], queryFn: async () => (await api(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)).tasks as Task[] });
  const level: string = proj.data?.level ?? 'view';
  const canWrite = can(role, 'task.write') && (level === 'edit' || level === 'manage');
  const mem: Member[] = members.data ?? [];
  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const labels = useMemo(() => [...new Set(all.flatMap((t) => t.labels ?? []))].sort(), [all]);
  const shown = useMemo(
    () =>
      all.filter(
        (t) =>
          // subtasks are shown inside their parent
          (!t.parent || !all.some((p) => p._id === t.parent)) &&
          (!filter.q || t.title.toLowerCase().includes(filter.q.toLowerCase())) &&
          (!filter.assignee || t.assignee === filter.assignee) &&
          (!filter.priority || t.priority === filter.priority) &&
          (!filter.label || t.labels?.includes(filter.label)),
      ),
    [all, filter],
  );
  const set = (k: string, v?: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };
  const tabs: [View, string, typeof LayoutGrid][] = [
    ['board', 'Board', LayoutGrid],
    ['list', 'List', ListIcon],
    ['timeline', 'Timeline', CalendarRange],
    ['calendar', 'Calendar', CalIcon],
    ['overview', 'Overview', BarChart3],
    ['milestones', 'Milestones', Flag],
    ['access', 'Access', UsersIcon],
  ];
  if (!proj.data) {
    if (proj.error)
      return (
        <div className="p-6">
          <ErrorState error={proj.error} retry={() => proj.refetch()} />
        </div>
      );
    return navigator.onLine ? (
      <Spinner />
    ) : (
      <Empty icon={<WifiOff />} title="Not available offline" hint="Open this project once while connected and it will be available without a network." />
    );
  }
  const p = proj.data.project;
  const openTask = (id: string) => set('task', id);
  return (
    <div className="h-full flex flex-col">
      <div className="px-4 md:px-8 pt-5 border-b border-border bg-surface">
        <nav aria-label="Breadcrumb" className="text-xs text-muted mb-1">
          <Link to={`/w/${workspaceId}/projects`} className="hover:text-fg">
            Projects
          </Link>{' '}
          / <span>{p.name}</span>
        </nav>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <h1 className="text-xl font-semibold mr-2">{p.name}</h1>
          <Badge>{p.status}</Badge>
          {p.visibility === 'private' && <Badge tone="warn">Private</Badge>}
          {level === 'view' && <Badge>View only</Badge>}
          <div className="flex-1" />
          {can(role, 'project.manage') && level === 'manage' && (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              <Archive className="h-4 w-4" />
              {p.archived ? 'Restore' : 'Archive'}
            </Button>
          )}
          {canWrite && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              Task
            </Button>
          )}
        </div>
        <div className="flex gap-1 overflow-x-auto -mb-px" role="tablist">
          {tabs.map(([v, l, Icon]) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => set('view', v)}
              className={cx(
                'relative flex items-center gap-1.5 px-3 h-10 text-sm rounded-t transition-colors duration-200',
                view === v ? 'font-semibold text-accent' : 'text-muted hover:text-fg hover:bg-subtle/70',
              )}
            >
              <Icon className="h-4 w-4" />
              {l}
              <span
                aria-hidden
                className={cx('absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent transition-transform duration-300 ease-out', view === v ? 'scale-x-100' : 'scale-x-0')}
              />
            </button>
          ))}
        </div>
      </div>
      {view !== 'overview' && view !== 'milestones' && view !== 'access' && (
        <div className="px-4 md:px-8 py-3 flex flex-wrap gap-2">
          <input aria-label="Filter tasks" className="input !w-48" placeholder="Filter tasks…" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          <select aria-label="Assignee" className="input !w-40" value={filter.assignee} onChange={(e) => setFilter({ ...filter, assignee: e.target.value })}>
            <option value="">All assignees</option>
            {mem.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <select aria-label="Priority" className="input !w-36" value={filter.priority} onChange={(e) => setFilter({ ...filter, priority: e.target.value })}>
            <option value="">Any priority</option>
            {TASK_PRIORITIES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          {labels.length > 0 && (
            <select aria-label="Label filter" className="input !w-36" value={filter.label} onChange={(e) => setFilter({ ...filter, label: e.target.value })}>
              <option value="">Any label</option>
              {labels.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
        </div>
      )}
      <div key={view} className="flex-1 overflow-auto px-4 md:px-8 pb-8 animate-fade">
        {!tasks.data && tasks.isLoading ? (
          <Spinner />
        ) : !tasks.data && tasks.error ? (
          <ErrorState error={tasks.error} retry={() => tasks.refetch()} />
        ) : view === 'board' ? (
          <Board tasks={shown} all={all} wid={workspaceId} canWrite={canWrite} members={mem} open={openTask} />
        ) : view === 'list' ? (
          <TaskList tasks={shown} wid={workspaceId} canWrite={canWrite} members={mem} open={openTask} />
        ) : view === 'timeline' ? (
          <Timeline tasks={shown} all={all} open={openTask} />
        ) : view === 'calendar' ? (
          <Calendar tasks={shown} open={openTask} />
        ) : view === 'milestones' ? (
          <div className="pt-4">
            <Milestones wid={workspaceId} pid={projectId} role={role} level={level} />
          </div>
        ) : view === 'access' ? (
          <div className="pt-4">
            <ProjectAccess wid={workspaceId} pid={projectId} role={role} level={level} workspaceMembers={mem} visibility={p.visibility ?? 'workspace'} />
          </div>
        ) : (
          <div className="pt-4">
            <Overview stats={proj.data.stats} project={p} total={all.length} />
          </div>
        )}
      </div>
      <NewTask open={adding} onClose={() => setAdding(false)} wid={workspaceId} pid={projectId} members={mem} />
      {drawer.mounted && lastTask.current && (
        <TaskDrawer
          key={lastTask.current}
          closing={drawer.closing}
          wid={workspaceId}
          id={lastTask.current}
          pid={projectId}
          role={role}
          close={() => set('task')}
          canWrite={canWrite}
          members={mem}
          all={all}
        />
      )}
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title={p.archived ? 'Restore project' : 'Archive project'}
        message={p.archived ? 'This project will become active again.' : 'Archived projects are hidden from the main list but keep all their data.'}
        confirmLabel={p.archived ? 'Restore' : 'Archive'}
        onConfirm={async () => {
          await api(`/workspaces/${workspaceId}/projects/${projectId}/archive`, { method: 'POST', body: { archived: !p.archived } });
          qc.invalidateQueries({ queryKey: ['project'] });
          qc.invalidateQueries({ queryKey: ['projects'] });
          toast('Project updated');
        }}
      />
    </div>
  );
}

const STATUS_DOT: Record<string, string> = { todo: 'bg-muted', in_progress: 'bg-accent', review: 'bg-warn', done: 'bg-success' };

function Board({ tasks, all, wid, canWrite, members, open }: { tasks: Task[]; all: Task[]; wid: string; canWrite: boolean; members: Member[]; open: (id: string) => void }) {
  const qc = useQueryClient();
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: async ({ t, status, position }: { t: Task; status: string; position: number }) => {
      if (!mustQueue(t._id)) {
        try {
          return await api(`/workspaces/${wid}/tasks/${t._id}/move`, { method: 'POST', body: { status, position, version: t.version } });
        } catch (e) {
          if (!isUnreachable(e)) throw e;
        }
      }
      queueUpdate(wid, t.project, t as never, { status, position });
      return null;
    },
    onMutate: async ({ t, status, position }) => {
      // optimistic update with rollback on failure
      await qc.cancelQueries({ queryKey: ['tasks', t.project] });
      const prev = qc.getQueryData<Task[]>(['tasks', t.project]);
      qc.setQueryData<Task[]>(['tasks', t.project], (old) => old?.map((x) => (x._id === t._id ? { ...x, status, position } : x)));
      return { prev, project: t.project };
    },
    onError: (e, _v, ctx) => {
      if (ctx) qc.setQueryData(['tasks', ctx.project], ctx.prev);
      toast(errMsg(e), 'err');
    },
    onSuccess: (result, v) => {
      if (!result) return;
      qc.invalidateQueries({ queryKey: ['tasks', v.t.project] });
      qc.invalidateQueries({ queryKey: ['project', v.t.project] });
    },
  });
  const drop = (e: DragEvent, status: string) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/plain');
    const t = tasks.find((x) => x._id === id);
    if (!t) return;
    const col = tasks.filter((x) => x.status === status && x._id !== id).sort((a, b) => a.position - b.position);
    const target = (e.target as HTMLElement).closest('[data-task]')?.getAttribute('data-task');
    const idx = target ? col.findIndex((x) => x._id === target) : col.length;
    const before = col[idx - 1]?.position ?? 0,
      after = col[idx]?.position ?? before + 2048;
    move.mutate({ t, status, position: (before + after) / 2 });
  };
  const keyMove = (t: Task, dir: 1 | -1) => {
    const i = TASK_STATUSES.indexOf(t.status as never) + dir;
    if (i >= 0 && i < TASK_STATUSES.length) move.mutate({ t, status: TASK_STATUSES[i], position: Date.now() });
  };
  return (
    <div className="flex md:grid md:grid-cols-4 gap-3 overflow-x-auto snap-x pb-2 h-full min-h-[300px] stagger">
      {TASK_STATUSES.map((s) => (
        <Column
          key={s}
          status={s}
          count={tasks.filter((t) => t.status === s).length}
          over={over === s}
          onDragOver={(e) => {
            if (canWrite) {
              e.preventDefault();
              setOver(s);
            }
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => canWrite && drop(e, s)}
        >
          {tasks
            .filter((t) => t.status === s)
            .sort((a, b) => a.position - b.position)
            .map((t) => {
              const subs = all.filter((x) => x.parent === t._id);
              return (
                <article
                  key={t._id}
                  data-task={t._id}
                  draggable={canWrite}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', t._id);
                    setDragging(t._id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(t._id);
                    if (canWrite && e.altKey && e.key === 'ArrowRight') keyMove(t, 1);
                    if (canWrite && e.altKey && e.key === 'ArrowLeft') keyMove(t, -1);
                  }}
                  onClick={() => open(t._id)}
                  className={cx(
                    'card card-hover p-3 cursor-pointer active:scale-[.99]',
                    dragging === t._id && 'opacity-50 rotate-2 scale-95',
                    t.pending && 'border-dashed border-warn/60',
                  )}
                  aria-label={`${t.title}. Press Alt+arrow keys to move between columns`}
                >
                  <div className="flex items-start gap-1">
                    {canWrite && <GripVertical className="h-4 w-4 text-muted/50 mt-0.5 shrink-0 hidden md:block" />}
                    <p className="font-medium leading-snug flex-1">{t.title}</p>
                  </div>
                  {!!t.labels?.length && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {t.labels.slice(0, 3).map((l) => (
                        <LabelChip key={l} name={l} />
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <Badge tone={PRIO_TONE[t.priority]}>{t.priority}</Badge>
                    {t.dueDate && (
                      <span className={cx('text-xs', isOverdue(t) ? 'text-danger font-medium' : 'text-muted')}>
                        {isOverdue(t) && <AlertTriangle className="inline h-3 w-3 mr-0.5" />}
                        {fmtDate(t.dueDate)}
                      </span>
                    )}
                    {subs.length > 0 && (
                      <span className="text-xs text-muted">
                        <ListChecks className="inline h-3 w-3 mr-0.5" />
                        {subs.filter((x) => x.status === 'done').length}/{subs.length}
                      </span>
                    )}
                    {t.pending && <span className="text-xs text-warn">not sent</span>}
                    <span className="flex-1" />
                    {t.assignee && (
                      <Avatar
                        name={members.find((m) => m.userId === t.assignee)?.name ?? '?'}
                        size={22}
                        userId={t.assignee}
                        hasAvatar={members.find((m) => m.userId === t.assignee)?.hasAvatar}
                      />
                    )}
                  </div>
                </article>
              );
            })}
        </Column>
      ))}
    </div>
  );
}

function Column({
  status,
  count,
  over,
  children,
  ...drag
}: {
  status: string;
  count: number;
  over: boolean;
  children: ReactNode;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent) => void;
}) {
  const [list] = useAutoAnimate({ duration: 220 }); // cards glide when they move, appear or leave
  return (
    <section
      aria-label={STATUS_LABEL[status]}
      data-column={status}
      {...drag}
      className={cx(
        'min-w-[78vw] sm:min-w-[260px] md:min-w-0 snap-start rounded-xl bg-subtle/70 p-2 transition-all duration-200',
        over && 'ring-2 ring-accent/60 bg-accent/10 scale-[1.01]',
      )}
    >
      <h2 className="px-2 py-1.5 text-xs font-semibold text-muted flex items-center gap-2">
        <span aria-hidden className={cx('h-2 w-2 rounded-full', STATUS_DOT[status])} />
        <span className="flex-1">{STATUS_LABEL[status]}</span>
        <span className="chip !bg-surface">{count}</span>
      </h2>
      <div ref={list} className="space-y-2 min-h-[40px]">
        {children}
      </div>
    </section>
  );
}

function TaskList({ tasks, wid, canWrite, members, open }: { tasks: Task[]; wid: string; canWrite: boolean; members: Member[]; open: (id: string) => void }) {
  const qc = useQueryClient();
  const [sort, setSort] = useState<{ k: keyof Task; d: 1 | -1 }>({ k: 'dueDate', d: 1 });
  const [selected, setSelected] = useState<string[]>([]);
  const [body] = useAutoAnimate();
  const rows = [...tasks].sort((a, b) => ((a[sort.k] ?? '') > (b[sort.k] ?? '') ? 1 : -1) * sort.d);
  const picked = selected.filter((id) => rows.some((r) => r._id === id));
  const bulk = async (patch: Record<string, unknown>) => {
    try {
      const r = await api(`/workspaces/${wid}/tasks/bulk`, { method: 'POST', body: { ids: picked, patch } });
      toast(`Updated ${r.modified} task(s)`);
      setSelected([]);
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['project'] });
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  const th = (k: keyof Task, l: string) => (
    <th scope="col" aria-sort={sort.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : undefined} className="text-left font-medium text-muted px-3 py-2.5">
      <button onClick={() => setSort({ k, d: sort.k === k ? (-sort.d as 1 | -1) : 1 })}>
        {l}
        {sort.k === k ? (sort.d === 1 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );
  if (!rows.length) return <Empty title="No tasks match" hint="Adjust filters or add a task." />;
  return (
    <>
      {picked.length > 0 && (
        <div role="region" aria-label="Bulk actions" className="card p-2 mb-2 flex flex-wrap items-center gap-2 border-accent/40 animate-pop">
          <span className="text-sm font-semibold px-2">{picked.length} selected</span>
          <select aria-label="Set status" className="input !w-40" value="" onChange={(e) => e.target.value && void bulk({ status: e.target.value })}>
            <option value="">Set status…</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <select aria-label="Set priority" className="input !w-36" value="" onChange={(e) => e.target.value && void bulk({ priority: e.target.value })}>
            <option value="">Set priority…</option>
            {TASK_PRIORITIES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select aria-label="Assign to" className="input !w-40" value="" onChange={(e) => e.target.value && void bulk({ assignee: e.target.value })}>
            <option value="">Assign to…</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Clear
          </Button>
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border">
            <tr>
              {canWrite && (
                <th className="w-10 px-3">
                  <input
                    type="checkbox"
                    aria-label="Select all tasks"
                    checked={picked.length === rows.length}
                    onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r._id) : [])}
                  />
                </th>
              )}
              {th('title', 'Title')}
              {th('status', 'Status')}
              {th('priority', 'Priority')}
              <th className="text-left font-medium text-muted px-3">Assignee</th>
              {th('dueDate', 'Due')}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((t) => (
              <tr
                key={t._id}
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && open(t._id)}
                onClick={() => open(t._id)}
                className={cx('border-b border-border last:border-0 cursor-pointer transition-colors', picked.includes(t._id) ? 'bg-accent/10' : 'hover:bg-subtle')}
              >
                {canWrite && (
                  <td className="px-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${t.title}`}
                      checked={picked.includes(t._id)}
                      onKeyDown={(e) => e.stopPropagation()}
                      onChange={(e) => setSelected(e.target.checked ? [...picked, t._id] : picked.filter((x) => x !== t._id))}
                    />
                  </td>
                )}
                <td className="px-3 py-2.5 font-medium">
                  {t.title}{' '}
                  {t.labels?.slice(0, 2).map((l) => (
                    <LabelChip key={l} name={l} />
                  ))}
                </td>
                <td className="px-3">
                  <Badge>{STATUS_LABEL[t.status]}</Badge>
                </td>
                <td className="px-3">
                  <Badge tone={PRIO_TONE[t.priority]}>{t.priority}</Badge>
                </td>
                <td className="px-3">{members.find((m) => m.userId === t.assignee)?.name ?? '—'}</td>
                <td className={cx('px-3', isOverdue(t) && 'text-danger font-medium')}>{fmtDate(t.dueDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Calendar({ tasks, open }: { tasks: Task[]; open: (id: string) => void }) {
  const [m, setM] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const first = new Date(m);
  first.setDate(1 - ((m.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i);
    return d;
  });
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const by = new Map<string, Task[]>();
  tasks.forEach((t) => {
    if (t.dueDate) {
      const k = key(new Date(t.dueDate));
      by.set(k, [...(by.get(k) ?? []), t]);
    }
  });
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Button onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Previous month">
          ‹
        </Button>
        <h2 className="font-semibold w-40 text-center">{m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <Button onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Next month">
          ›
        </Button>
      </div>
      <div className="grid grid-cols-7 text-xs text-muted mb-1">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="px-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden border border-border">
        {days.map((d) => (
          <div key={key(d)} className={cx('min-h-[64px] sm:min-h-[92px] p-1', d.getMonth() !== m.getMonth() ? 'bg-subtle' : 'bg-surface')}>
            <div className={cx('text-xs', key(d) === key(new Date()) && 'text-accent font-bold')}>{d.getDate()}</div>
            {(by.get(key(d)) ?? []).slice(0, 3).map((t) => (
              <button
                key={t._id}
                onClick={() => open(t._id)}
                className={cx(
                  'block w-full text-left truncate text-[11px] rounded px-1 mt-0.5',
                  isOverdue(t) ? 'bg-danger/10 text-danger' : t.status === 'done' ? 'bg-success/10 text-success line-through' : 'bg-accent/10 text-accent',
                )}
              >
                {t.title}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
function Overview({ stats, project, total }: { stats: { byStatus: Record<string, number>; overdue: number }; project: any; total: number }) {
  const done = stats.byStatus.done ?? 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-muted">{project.description || 'No description.'}</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {TASK_STATUSES.map((s) => (
          <div key={s} className="card p-4">
            <p className="text-2xl font-semibold">{stats.byStatus[s] ?? 0}</p>
            <p className="text-xs text-muted">{STATUS_LABEL[s]}</p>
          </div>
        ))}
      </div>
      <div className="card p-4">
        <div className="flex justify-between text-sm mb-2">
          <span>Completion</span>
          <span>{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-subtle overflow-hidden" role="progressbar" aria-label="Project completion" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-accent transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className={cx('card p-4 flex items-center gap-3', !!stats.overdue && 'border-danger/40')}>
        <AlertTriangle className={cx('h-5 w-5', stats.overdue ? 'text-danger' : 'text-muted')} />
        <span>{stats.overdue} overdue task(s)</span>
      </div>
      <p className="text-sm text-muted">
        Dates: {fmtDate(project.startDate)} → {fmtDate(project.endDate)}
      </p>
    </div>
  );
}
function NewTask({ open, onClose, wid, pid, members }: { open: boolean; onClose: () => void; wid: string; pid: string; members: Member[] }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: '', priority: 'medium', assignee: '', dueDate: '', recurrence: 'none' });
  const m = useMutation({
    mutationFn: () => createTask(wid, pid, { title: f.title.trim(), priority: f.priority, assignee: f.assignee || null, dueDate: f.dueDate || null, recurrence: f.recurrence }),
    onSuccess: (result) => {
      if (result === 'saved') {
        qc.invalidateQueries({ queryKey: ['tasks', pid] });
        qc.invalidateQueries({ queryKey: ['project', pid] });
      }
      setF({ ...f, title: '' });
      onClose();
      toast(result === 'saved' ? 'Task created' : 'Saved on this device. It will be sent when you reconnect.');
    },
    onError: (e) => toast(errMsg(e), 'err'),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New task"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={m.isPending} disabled={!f.title.trim()} onClick={() => m.mutate()}>
            Create
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (f.title.trim()) m.mutate();
        }}
        className="space-y-3"
      >
        <Field label="Title">
          <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Priority">
            <select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
              {TASK_PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Due date">
            <input className="input" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <Field label="Assignee">
            <select className="input" value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}>
              <option value="">Unassigned</option>
              {members.map((u) => (
                <option key={u.userId} value={u.userId}>
                  {u.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Repeats">
            <select className="input" value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value })}>
              {['none', 'daily', 'weekly', 'monthly'].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}

export function TaskDrawer({
  wid,
  id,
  pid,
  role,
  close,
  canWrite,
  members,
  all,
  closing,
}: {
  wid: string;
  id: string;
  pid: string;
  role: WorkspaceRole;
  close: () => void;
  canWrite: boolean;
  members: Member[];
  all: Task[];
  closing?: boolean;
}) {
  const qc = useQueryClient();
  const [del, setDel] = useState(false);
  const [dep, setDep] = useState('');
  const local = id.startsWith('local-'); // created offline, not on the server yet
  const milestones = useQuery({
    queryKey: ['milestones', pid],
    queryFn: async () => (await api(`/workspaces/${wid}/projects/${pid}/milestones`)).milestones as { _id: string; name: string; completed: boolean }[],
  });
  const q = useQuery({ queryKey: ['task', id], queryFn: () => api(`/workspaces/${wid}/tasks/${id}`), enabled: !local });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['task', id] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['project'] });
    qc.invalidateQueries({ queryKey: ['milestones'] });
  };
  // Fall back to the board's copy so a task can be opened and edited offline.
  const t: Task | undefined = q.data?.task ?? all.find((x) => x._id === id);
  const latest = () => (qc.getQueryData<{ task: Task }>(['task', id])?.task ?? t)!;
  // Edits are applied one at a time, each against the newest known version, so quick successive changes never conflict with ourselves.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const save = (patch: Record<string, unknown>) => {
    queue.current = queue.current.then(async () => {
      const current = latest();
      if (!mustQueue(id)) {
        try {
          const r = await api(`/workspaces/${wid}/tasks/${id}`, { method: 'PATCH', body: { ...patch, version: current.version } });
          qc.setQueryData(['task', id], (old: any) => (old ? { ...old, task: r.task } : old));
          refresh();
          return;
        } catch (e: any) {
          if (e.status === 409) {
            toast('Someone else just changed this task. Reloaded the latest version; please re-apply your change.', 'err');
            refresh();
            return;
          }
          if (!isUnreachable(e)) {
            toast(errMsg(e), 'err');
            return;
          }
        }
      }
      queueUpdate(wid, pid, current as never, patch);
    });
    return queue.current;
  };
  const toggleSubtask = async (s: { _id: string; title: string; version: number; status: string }, done: boolean) => {
    const status = done ? 'done' : 'todo';
    qc.setQueryData(['task', id], (old: any) => (old ? { ...old, subtasks: old.subtasks.map((x: Task) => (x._id === s._id ? { ...x, status } : x)) } : old));
    try {
      if (mustQueue(s._id)) queueUpdate(wid, pid, s as never, { status });
      else await api(`/workspaces/${wid}/tasks/${s._id}`, { method: 'PATCH', body: { status, version: s.version } });
    } catch (e) {
      if (isUnreachable(e)) queueUpdate(wid, pid, s as never, { status });
      else toast(errMsg(e), 'err');
    }
    if (navigator.onLine) refresh();
  };
  const subtasks = q.data?.subtasks ?? all.filter((x) => x.parent === id);
  const remove = async () => {
    await api(`/workspaces/${wid}/tasks/${id}`, { method: 'DELETE' });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['project'] });
    close();
    toast('Task moved to trash', 'ok', {
      label: 'Undo',
      run: async () => {
        try {
          const { items } = await api(`/workspaces/${wid}/trash`);
          const item = items.find((i: { refId: string }) => i.refId === id);
          if (item) await api(`/workspaces/${wid}/trash/${item._id}/restore`, { method: 'POST' });
          qc.invalidateQueries({ queryKey: ['tasks'] });
          qc.invalidateQueries({ queryKey: ['project'] });
        } catch (e) {
          toast(errMsg(e), 'err');
        }
      },
    });
  };
  return (
    <div
      className={cx('fixed inset-0 z-40 flex justify-end bg-black/35 backdrop-blur-[2px]', closing ? 'animate-fade-out pointer-events-none' : 'animate-backdrop')}
      aria-hidden={closing || undefined}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <aside
        role={closing ? undefined : 'dialog'}
        aria-label="Task details"
        className={cx('w-full sm:w-[480px] h-full bg-surface border-l border-border overflow-auto shadow-pop', closing ? 'animate-slide-out' : 'animate-slide-in')}
      >
        <div className="sticky top-0 bg-surface/90 backdrop-blur border-b border-border px-4 h-12 flex items-center justify-between z-10">
          <span className="text-xs text-muted">{local || !navigator.onLine ? 'Task · saved on this device' : 'Task'}</span>
          <button className="btn-ghost px-2" onClick={close} aria-label="Close task">
            <X className="h-4 w-4" />
          </button>
        </div>
        {!t && q.isLoading ? (
          <Spinner />
        ) : !t && q.error ? (
          <div className="p-4">
            <ErrorState error={q.error} />
          </div>
        ) : (
          t && (
            <div className="p-4 space-y-4 stagger">
              <input
                key={`${t.version}-${t.title}`}
                className="w-full text-lg font-semibold bg-transparent border-b border-transparent hover:border-border focus:border-accent"
                defaultValue={t.title}
                disabled={!canWrite}
                aria-label="Title"
                onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && save({ title: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Status">
                  <select className="input" disabled={!canWrite} value={t.status} onChange={(e) => save({ status: e.target.value })}>
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Priority">
                  <select className="input" disabled={!canWrite} value={t.priority} onChange={(e) => save({ priority: e.target.value })}>
                    {TASK_PRIORITIES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Assignee">
                  <select className="input" disabled={!canWrite} value={t.assignee ?? ''} onChange={(e) => save({ assignee: e.target.value || null })}>
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Milestone">
                  <select className="input" disabled={!canWrite} value={t.milestone ?? ''} onChange={(e) => save({ milestone: e.target.value || null })}>
                    <option value="">None</option>
                    {milestones.data?.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name}
                        {m.completed ? ' ✓' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Start date">
                  <input className="input" type="date" disabled={!canWrite} value={t.startDate?.slice(0, 10) ?? ''} onChange={(e) => save({ startDate: e.target.value || null })} />
                </Field>
                <Field label="Due date">
                  <input className="input" type="date" disabled={!canWrite} value={t.dueDate?.slice(0, 10) ?? ''} onChange={(e) => save({ dueDate: e.target.value || null })} />
                </Field>
              </div>
              <Field label="Description">
                <textarea
                  key={t.version}
                  className="input h-24 py-2"
                  disabled={!canWrite}
                  defaultValue={t.description}
                  onBlur={(e) => e.target.value !== (t.description ?? '') && save({ description: e.target.value })}
                />
              </Field>
              <Labels value={t.labels ?? []} canWrite={canWrite} onChange={(labels) => void save({ labels })} />
              {isOverdue(t) && (
                <p className="text-danger text-sm">
                  <AlertTriangle className="inline h-4 w-4" /> Overdue
                </p>
              )}
              {!t.parent && !local && <Subtasks wid={wid} pid={pid} parentId={id} items={subtasks} canWrite={canWrite} toggle={toggleSubtask} onAdded={refresh} />}
              {!local && (
                <>
                  <LinkedDocuments wid={wid} taskId={id} documents={q.data?.documents ?? []} canWrite={canWrite && navigator.onLine} onChange={refresh} />
                  <section>
                    <h3 className="label">Depends on</h3>
                    {t.dependsOn.map((d) => (
                      <div key={d} className="flex justify-between text-sm py-1">
                        <span>{all.find((x) => x._id === d)?.title ?? d}</span>
                        {canWrite && (
                          <button
                            className="text-muted hover:text-danger"
                            aria-label="Remove dependency"
                            onClick={async () => {
                              await api(`/workspaces/${wid}/tasks/${id}/dependencies/${d}`, { method: 'DELETE' });
                              refresh();
                            }}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    {canWrite && (
                      <div className="flex gap-2 mt-1">
                        <select className="input" aria-label="Add dependency" value={dep} onChange={(e) => setDep(e.target.value)}>
                          <option value="">Add dependency…</option>
                          {all
                            .filter((x) => x._id !== id && !t.dependsOn.includes(x._id))
                            .map((x) => (
                              <option key={x._id} value={x._id}>
                                {x.title}
                              </option>
                            ))}
                        </select>
                        <Button
                          disabled={!dep}
                          onClick={async () => {
                            try {
                              await api(`/workspaces/${wid}/tasks/${id}/dependencies`, { method: 'POST', body: { dependsOn: dep } });
                              setDep('');
                              refresh();
                            } catch (e) {
                              toast(errMsg(e), 'err');
                            }
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    )}
                  </section>
                  <Attachments wid={wid} taskId={id} role={role} />
                  <Comments wid={wid} targetType="task" targetId={id} members={members} role={role} />
                  {canWrite && (
                    <Button variant="ghost" className="text-danger" onClick={() => setDel(true)}>
                      <Trash2 className="h-4 w-4" />
                      Delete task
                    </Button>
                  )}
                </>
              )}
            </div>
          )
        )}
        <Confirm
          open={del}
          danger
          onClose={() => setDel(false)}
          title="Delete task"
          message="The task moves to the trash. You can restore it for 30 days."
          confirmLabel="Delete"
          onConfirm={remove}
        />
      </aside>
    </div>
  );
}
