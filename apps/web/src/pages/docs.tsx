import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Link2 from '@tiptap/extension-link';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { DocImage } from '../components/ImageNode';
import { Comments } from '../components/Comments';
import { uploadFile } from '../components/Attachments';
import {
  Image as ImageIcon,
  MessageSquare,
  Bold,
  Italic,
  Code,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Link as LinkIcon,
  Table as TableIcon,
  FileText,
  Plus,
  History,
  Share2,
  Cloud,
  CloudOff,
  CloudUpload,
  RefreshCw,
  TriangleAlert,
  Square,
  CheckSquare,
  Download,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth, toast, errMsg } from '../lib/store';
import { useCollab, STATE_LABEL } from '../lib/collab';
import { useMembers, useOnline, ago } from '../lib/hooks';
import { useRole } from './work';
import { Avatar, Badge, Button, Confirm, Empty, ErrorState, Field, Modal, Skeleton, Spinner, cx } from '../components/ui';
import { DocTasks, ExportDialog } from '../components/DocTools';
import { can } from '@synclayer/shared';

const COLORS = ['#e11d48', '#d97706', '#059669', '#0891b2', '#7c3aed', '#db2777', '#4f46e5'];
const colorFor = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

export function DocList() {
  const { workspaceId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const role = useRole(workspaceId);
  const [title, setTitle] = useState('');
  const [show, setShow] = useState(false);
  const q = useQuery({ queryKey: ['docs', workspaceId], queryFn: async () => (await api(`/workspaces/${workspaceId}/documents`)).documents as any[] });
  const create = useMutation({
    mutationFn: () => api(`/workspaces/${workspaceId}/documents`, { method: 'POST', body: { title } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['docs'] });
      nav(`/w/${workspaceId}/d/${r.document._id}`);
    },
    onError: (e) => toast(errMsg(e), 'err'),
  });
  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="page-title">Documents</h1>
        {can(role, 'doc.create') && (
          <Button variant="primary" onClick={() => setShow(true)}>
            <Plus className="h-4 w-4" />
            New document
          </Button>
        )}
      </div>
      {q.isLoading ? (
        <div className="card divide-y divide-border" aria-busy="true" aria-label="Loading documents">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 p-3">
              <Skeleton className="h-4 w-4" />
              <Skeleton className="h-4 flex-1 max-w-[16rem]" />
              <Skeleton className="h-3 w-16 ml-auto" />
            </div>
          ))}
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : q.data?.length ? (
        <div className="card divide-y divide-border animate-fade">
          {q.data.map((d) => (
            <Link key={d._id} to={`/w/${workspaceId}/d/${d._id}`} className="flex items-center gap-3 p-3 hover:bg-subtle transition-colors">
              <FileText className="h-4 w-4 text-muted" />
              <span className="flex-1 font-medium truncate">{d.title}</span>
              {d.visibility === 'private' && <Badge>private</Badge>}
              <span className="text-xs text-muted hidden sm:block">{d.owner?.name}</span>
              <span className="text-xs text-muted w-20 text-right">{ago(d.updatedAt)}</span>
            </Link>
          ))}
        </div>
      ) : (
        <Empty icon={<FileText />} title="No documents yet" hint="Documents are collaborative and keep working offline." />
      )}
      <Modal
        open={show}
        onClose={() => setShow(false)}
        title="New document"
        footer={
          <>
            <Button onClick={() => setShow(false)}>Cancel</Button>
            <Button variant="primary" disabled={!title.trim()} loading={create.isPending} onClick={() => create.mutate()}>
              Create
            </Button>
          </>
        }
      >
        <Field label="Title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}

const SyncBadge = ({ state, detail }: { state: keyof typeof STATE_LABEL; detail: string }) => {
  const Icon = { synced: Cloud, syncing: RefreshCw, pending: CloudUpload, offline: CloudOff, 'saved-local': Cloud, failed: TriangleAlert }[state];
  return (
    <span
      data-testid="sync-status"
      data-state={state}
      title={detail || STATE_LABEL[state]}
      role="status"
      className={cx(
        'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium transition-colors duration-300',
        state === 'synced' && 'bg-success/10 text-success',
        (state === 'pending' || state === 'offline') && 'bg-warn/10 text-warn',
        state === 'failed' && 'bg-danger/10 text-danger',
        (state === 'syncing' || state === 'saved-local') && 'bg-subtle text-muted',
      )}
    >
      <Icon className={cx('h-3.5 w-3.5', state === 'syncing' && 'animate-spin', state === 'pending' && 'animate-pulse-dot')} />
      {STATE_LABEL[state]}
    </span>
  );
};

function Toolbar({ ed, wid, docId }: { ed: Editor; wid: string; docId: string }) {
  const [busy, setBusy] = useState(false);
  const pick = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/png,image/jpeg,image/gif,image/webp';
    i.onchange = async () => {
      const f = i.files?.[0];
      if (!f) return;
      setBusy(true);
      try {
        const up = await uploadFile(wid, f, { type: 'document', id: docId });
        ed.chain()
          .focus()
          .insertContent({ type: 'image', attrs: { fileId: up.id, alt: f.name } })
          .run();
      } catch (e) {
        toast(errMsg(e), 'err');
      } finally {
        setBusy(false);
      }
    };
    i.click();
  };
  const B = ({ on, active, label, children }: { on: () => void; active?: boolean; label: string; children: React.ReactNode }) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={!!active}
      title={label}
      onClick={on}
      className={cx('h-8 w-8 grid place-items-center rounded transition-colors shrink-0', active ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-subtle hover:text-fg')}
    >
      {children}
    </button>
  );
  const c = () => ed.chain().focus();
  return (
    <div role="toolbar" aria-label="Formatting" className="flex gap-0.5 overflow-x-auto border-b border-border bg-surface px-2 py-1 sticky top-0 z-10">
      <B label="Bold" active={ed.isActive('bold')} on={() => c().toggleBold().run()}>
        <Bold className="h-4 w-4" />
      </B>
      <B label="Italic" active={ed.isActive('italic')} on={() => c().toggleItalic().run()}>
        <Italic className="h-4 w-4" />
      </B>
      <B label="Inline code" active={ed.isActive('code')} on={() => c().toggleCode().run()}>
        <Code className="h-4 w-4" />
      </B>
      <span className="w-px bg-border mx-1" />
      <B label="Heading 1" active={ed.isActive('heading', { level: 1 })} on={() => c().toggleHeading({ level: 1 }).run()}>
        <Heading1 className="h-4 w-4" />
      </B>
      <B label="Heading 2" active={ed.isActive('heading', { level: 2 })} on={() => c().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="h-4 w-4" />
      </B>
      <span className="w-px bg-border mx-1" />
      <B label="Bullet list" active={ed.isActive('bulletList')} on={() => c().toggleBulletList().run()}>
        <List className="h-4 w-4" />
      </B>
      <B label="Numbered list" active={ed.isActive('orderedList')} on={() => c().toggleOrderedList().run()}>
        <ListOrdered className="h-4 w-4" />
      </B>
      <B label="Checklist" active={ed.isActive('taskList')} on={() => c().toggleTaskList().run()}>
        <ListChecks className="h-4 w-4" />
      </B>
      <B label="Quote" active={ed.isActive('blockquote')} on={() => c().toggleBlockquote().run()}>
        <Quote className="h-4 w-4" />
      </B>
      <B label="Code block" active={ed.isActive('codeBlock')} on={() => c().toggleCodeBlock().run()}>
        <Square className="h-4 w-4" />
      </B>
      <B
        label="Link"
        active={ed.isActive('link')}
        on={() => {
          const prev = ed.getAttributes('link').href as string | undefined;
          const url = window.prompt('Link URL (https://…)', prev ?? '');
          if (url === null) return;
          if (url === '') c().unsetLink().run();
          else if (/^https?:\/\//i.test(url)) c().setLink({ href: url }).run();
          else toast('Only http(s) links are allowed', 'err');
        }}
      >
        <LinkIcon className="h-4 w-4" />
      </B>
      <B label={busy ? 'Uploading image…' : 'Insert image'} on={() => !busy && pick()}>
        <ImageIcon className="h-4 w-4" />
      </B>
      <B label="Insert table" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <TableIcon className="h-4 w-4" />
      </B>
    </div>
  );
}

export function DocEditor() {
  const { workspaceId = '', docId = '' } = useParams();
  const user = useAuth((s) => s.user)!;
  const qc = useQueryClient();
  const online = useOnline();
  const [share, setShare] = useState(false);
  const [panel, setPanel] = useState<'comments' | 'tasks' | null>(null);
  const [exporting, setExporting] = useState(false);
  const showComments = panel === 'comments';
  const role = useRole(workspaceId);
  const members = useMembers(workspaceId);
  const meta = useQuery({
    queryKey: ['doc', docId],
    queryFn: () => api(`/workspaces/${workspaceId}/documents/${docId}`),
    retry: false,
    staleTime: 60_000,
    networkMode: 'offlineFirst',
  });
  const me = useMemo(() => ({ name: user.name, color: colorFor(user.id) }), [user.id, user.name]);
  // Remember write access for offline use. Not during render, and never once sign-out has wiped this device.
  const writeAccess = meta.data?.access?.write;
  useEffect(() => {
    try {
      if (writeAccess !== undefined && localStorage.getItem('sl-user')) localStorage.setItem(`sl-access-${docId}`, writeAccess ? 'w' : 'r');
    } catch {
      /* ignore */
    }
  }, [docId, writeAccess]);
  const cachedWrite = (() => {
    try {
      return localStorage.getItem(`sl-access-${docId}`) === 'w';
    } catch {
      return false;
    }
  })();
  const canWrite = meta.data ? !!meta.data.access?.write : cachedWrite;
  // Metadata fetch may fail offline; collaboration (IndexedDB) still opens the cached doc. Only a definite 403/404 blocks it.
  const denied = (meta.error as any)?.status === 404 || (meta.error as any)?.status === 403;
  const c = useCollab(docId, me, !denied);
  const editor = useEditor(
    {
      editable: canWrite,
      extensions: c.doc
        ? [
            StarterKit.configure({ history: false }),
            Collaboration.configure({ document: c.doc }),
            ...(c.provider ? [CollaborationCursor.configure({ provider: c.provider, user: me })] : []),
            Link2.configure({ openOnClick: false, protocols: ['http', 'https'] }),
            Table.configure({ resizable: false }),
            TableRow,
            TableHeader,
            TableCell,
            TaskList,
            TaskItem.configure({ nested: true }),
            DocImage.configure({ wid: workspaceId }),
          ]
        : [StarterKit],
      editorProps: { attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document body', class: 'prose-editor' } },
    },
    [c.doc, c.provider, canWrite],
  );
  useEffect(() => {
    editor?.setEditable(canWrite);
  }, [canWrite, editor]);
  const rename = useMutation({
    mutationFn: (title: string) => api(`/workspaces/${workspaceId}/documents/${docId}`, { method: 'PATCH', body: { title } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['doc', docId] }),
    onError: (e) => toast(errMsg(e), 'err'),
  });
  if (denied)
    return (
      <div className="p-6">
        <Empty
          icon={<FileText />}
          title="Document not found"
          hint="It may have been deleted or you may not have access."
          action={
            <Link className="btn-secondary" to={`/w/${workspaceId}/docs`}>
              Back to documents
            </Link>
          }
        />
      </div>
    );
  const d = meta.data?.document;
  return (
    <div className="h-full flex flex-col">
      <header className="border-b border-border bg-surface px-4 md:px-6 py-2 flex flex-wrap items-center gap-2">
        <nav aria-label="Breadcrumb" className="text-xs text-muted hidden sm:block">
          <Link to={`/w/${workspaceId}/docs`} className="hover:text-fg">
            Documents
          </Link>{' '}
          /
        </nav>
        <input
          key={d?.title}
          aria-label="Document title"
          className="font-semibold text-base bg-transparent border-b border-transparent hover:border-border focus:border-accent min-w-0 flex-1 basis-full sm:basis-0"
          defaultValue={d?.title ?? 'Document'}
          disabled={!canWrite}
          onBlur={(e) => e.target.value.trim() && e.target.value !== d?.title && rename.mutate(e.target.value)}
        />
        <div className="flex -space-x-1.5" role="group" aria-label="People editing now">
          {c.peers.slice(0, 5).map((p) => (
            <span key={p.clientId} className="rounded-full ring-2 ring-surface">
              <Avatar name={p.name} size={26} color={p.color} />
            </span>
          ))}
        </div>
        <SyncBadge state={c.state} detail={c.detail} />
        <Button variant={showComments ? 'secondary' : 'ghost'} aria-pressed={showComments} aria-label="Comments" onClick={() => setPanel(showComments ? null : 'comments')}>
          <MessageSquare className="h-4 w-4" />
          <span className="hidden sm:inline">Comments</span>
        </Button>
        <Button
          variant={panel === 'tasks' ? 'secondary' : 'ghost'}
          aria-pressed={panel === 'tasks'}
          aria-label="Linked tasks"
          onClick={() => setPanel(panel === 'tasks' ? null : 'tasks')}
        >
          <CheckSquare className="h-4 w-4" />
          <span className="hidden lg:inline">Tasks</span>
        </Button>
        <Button variant="ghost" aria-label="Export" onClick={() => setExporting(true)}>
          <Download className="h-4 w-4" />
          <span className="hidden lg:inline">Export</span>
        </Button>
        <Link to={`/w/${workspaceId}/d/${docId}/history`} className="btn-ghost" aria-label="Version history">
          <History className="h-4 w-4" />
          <span className="hidden sm:inline">History</span>
        </Link>
        {d && (String(d.owner) === user.id || canWrite) && (
          <Button variant="ghost" aria-label="Share" onClick={() => setShare(true)}>
            <Share2 className="h-4 w-4" />
            <span className="hidden sm:inline">Share</span>
          </Button>
        )}
      </header>
      {(!online || c.detail) && (
        <div role="alert" className={cx('px-4 py-1.5 text-xs', c.state === 'failed' ? 'bg-danger/10 text-danger' : 'bg-warn/10 text-warn')}>
          {c.detail || 'You are offline. Edits are saved on this device and will sync automatically when you reconnect.'}
          {c.state === 'failed' && (
            <Link to="/login" className="underline ml-2">
              Sign in
            </Link>
          )}
        </div>
      )}
      {meta.data && !canWrite && <div className="px-4 py-1.5 text-xs bg-subtle text-muted">View only: you can read this document but not edit it.</div>}
      {editor && canWrite && <Toolbar ed={editor} wid={workspaceId} docId={docId} />}
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 overflow-auto">
          <div className="max-w-3xl mx-auto px-4 md:px-8 py-6">
            {!c.doc || (!c.localReady && !c.storageError) ? <Spinner /> : <EditorContent editor={editor} data-testid="editor" />}
          </div>
        </div>
        {panel === 'tasks' && (
          <aside aria-label="Linked tasks" className="no-print w-80 max-w-[85vw] shrink-0 border-l border-border bg-surface overflow-auto p-4 animate-slide-in">
            <DocTasks wid={workspaceId} docId={docId} defaultProject={d?.project} editor={editor} canWrite={canWrite && can(role, 'task.write')} />
          </aside>
        )}
        {showComments && (
          <aside aria-label="Document comments" className="no-print w-80 max-w-[85vw] shrink-0 border-l border-border bg-surface overflow-auto p-4 animate-slide-in">
            <Comments wid={workspaceId} targetType="document" targetId={docId} members={members.data ?? []} role={role} />
          </aside>
        )}
      </div>
      <ExportDialog open={exporting} onClose={() => setExporting(false)} title={d?.title ?? 'Document'} editor={editor} />
      <Share open={share} onClose={() => setShare(false)} wid={workspaceId} id={docId} doc={d} members={members.data ?? []} />
    </div>
  );
}

function Share({ open, onClose, wid, id, doc, members }: { open: boolean; onClose: () => void; wid: string; id: string; doc: any; members: { userId: string; name: string }[] }) {
  const qc = useQueryClient();
  const [uid, setUid] = useState('');
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['doc', id] });
      toast(msg);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Share document" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <Field label="Visibility">
          <select
            className="input"
            value={doc?.visibility ?? 'workspace'}
            onChange={(e) => act(() => api(`/workspaces/${wid}/documents/${id}`, { method: 'PATCH', body: { visibility: e.target.value } }), 'Visibility updated')}
          >
            <option value="workspace">Everyone in the workspace (guests need an explicit share)</option>
            <option value="private">Only me and people I share with</option>
          </select>
        </Field>
        <div>
          <p className="label">Shared with</p>
          {doc?.sharedWith?.length ? (
            doc.sharedWith.map((u: string) => (
              <div key={u} className="flex justify-between py-1 text-sm">
                <span>{members.find((m) => m.userId === u)?.name ?? u}</span>
                <button className="text-xs text-danger" onClick={() => act(() => api(`/workspaces/${wid}/documents/${id}/share/${u}`, { method: 'DELETE' }), 'Access removed')}>
                  Remove
                </button>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted">Nobody else yet.</p>
          )}
        </div>
        <div className="flex gap-2">
          <select className="input" aria-label="Person" value={uid} onChange={(e) => setUid(e.target.value)}>
            <option value="">Add person…</option>
            {members
              .filter((m) => !doc?.sharedWith?.includes(m.userId))
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
          </select>
          <Button
            disabled={!uid}
            onClick={() =>
              act(async () => {
                await api(`/workspaces/${wid}/documents/${id}/share`, { method: 'POST', body: { userId: uid } });
                setUid('');
              }, 'Shared')
            }
          >
            Share
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function DocHistory() {
  const { workspaceId = '', docId = '' } = useParams();
  const qc = useQueryClient();
  const [sel, setSel] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [label, setLabel] = useState('');
  const list = useQuery({ queryKey: ['versions', docId], queryFn: async () => (await api(`/workspaces/${workspaceId}/documents/${docId}/versions`)).versions as any[] });
  const prev = useQuery({ queryKey: ['version', sel], enabled: !!sel, queryFn: () => api(`/workspaces/${workspaceId}/documents/${docId}/versions/${sel}`) });
  const save = async () => {
    try {
      await api(`/workspaces/${workspaceId}/documents/${docId}/versions`, { method: 'POST', body: { label } });
      setLabel('');
      qc.invalidateQueries({ queryKey: ['versions', docId] });
      toast('Version saved');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <nav className="text-xs text-muted mb-1">
        <Link to={`/w/${workspaceId}/d/${docId}`} className="hover:text-fg">
          ← Back to document
        </Link>
      </nav>
      <h1 className="text-xl font-semibold mb-4">Version history</h1>
      <div className="grid md:grid-cols-[300px_1fr] gap-4">
        <div className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input className="input" aria-label="Version label" placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <Button variant="primary" type="submit">
              Save
            </Button>
          </form>
          {list.isLoading ? (
            <Spinner />
          ) : list.error ? (
            <ErrorState error={list.error} />
          ) : list.data?.length ? (
            <ul className="card divide-y divide-border max-h-[60vh] overflow-auto">
              {list.data.map((v) => (
                <li key={v._id}>
                  <button
                    onClick={() => setSel(v._id)}
                    aria-current={sel === v._id}
                    className={cx('w-full text-left p-3 hover:bg-subtle transition-colors', sel === v._id && 'bg-subtle')}
                  >
                    <p className="text-sm font-medium">{v.label || { auto: 'Automatic snapshot', manual: 'Saved version', 'pre-restore': 'Before restore' }[v.kind as string]}</p>
                    <p className="text-xs text-muted">
                      {new Date(v.createdAt).toLocaleString()} · {v.author?.name ?? 'system'}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No versions yet" hint="Save a version, or automatic snapshots appear as the document is edited." />
          )}
        </div>
        <div className="card p-4 min-h-[200px]">
          {!sel ? (
            <p className="text-muted">Select a version to preview it.</p>
          ) : prev.isLoading ? (
            <Spinner />
          ) : prev.data ? (
            <>
              <div className="flex justify-between items-center mb-3">
                <Badge>{prev.data.version.kind}</Badge>
                <Button variant="primary" onClick={() => setConfirm(true)}>
                  Restore this version
                </Button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <p className="label">Selected version</p>
                  <pre className="whitespace-pre-wrap text-sm bg-subtle rounded p-3 max-h-[50vh] overflow-auto">{prev.data.version.text || '(empty)'}</pre>
                </div>
                <div>
                  <p className="label">Current</p>
                  <pre className="whitespace-pre-wrap text-sm bg-subtle rounded p-3 max-h-[50vh] overflow-auto">{prev.data.current || '(empty)'}</pre>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Restore this version?"
        message="The current content is saved as a 'Before restore' version first, then this version is applied as a new change. Everyone editing sees it live."
        confirmLabel="Restore"
        onConfirm={async () => {
          try {
            await api(`/workspaces/${workspaceId}/documents/${docId}/versions/${sel}/restore`, { method: 'POST' });
            qc.invalidateQueries({ queryKey: ['versions', docId] });
            toast('Version restored');
          } catch (e) {
            toast(errMsg(e), 'err');
          }
        }}
      />
    </div>
  );
}
