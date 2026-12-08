// Document side panel of linked tasks ("turn a sentence into a task") and the export dialog.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { CheckSquare, Download, Plus, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { errMsg, toast } from '../lib/store';
import { toMarkdown } from '../lib/markdown';
import { Badge, Button, Field, Modal } from './ui';

const STATUS: Record<string, string> = { todo: 'To do', in_progress: 'In progress', review: 'Review', done: 'Done' };

export function DocTasks({
  wid,
  docId,
  defaultProject,
  editor,
  canWrite,
}: {
  wid: string;
  docId: string;
  defaultProject?: string | null;
  editor: Editor | null;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const [list] = useAutoAnimate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [project, setProject] = useState(defaultProject ?? '');
  const [selection, setSelection] = useState('');
  const tasks = useQuery({
    queryKey: ['doc-tasks', docId],
    queryFn: async () => (await api(`/workspaces/${wid}/documents/${docId}/tasks`)).tasks as { _id: string; title: string; status: string; project: string }[],
  });
  const projects = useQuery({
    queryKey: ['projects', wid, false],
    queryFn: async () => (await api(`/workspaces/${wid}/projects?archived=false`)).projects as { _id: string; name: string }[],
  });

  // Remember the selected sentence while the user moves to the panel (clicking would otherwise clear it).
  useEffect(() => {
    if (!editor) return;
    const read = () => {
      const { from, to } = editor.state.selection;
      if (from !== to) setSelection(editor.state.doc.textBetween(from, to, ' ').trim().slice(0, 200));
    };
    read();
    editor.on('selectionUpdate', read);
    return () => {
      editor.off('selectionUpdate', read);
    };
  }, [editor]);

  const create = async () => {
    const pid = project || projects.data?.[0]?._id;
    if (!pid || !title.trim()) return;
    try {
      const { task } = await api(`/workspaces/${wid}/projects/${pid}/tasks`, { method: 'POST', body: { title: title.trim() } });
      await api(`/workspaces/${wid}/tasks/${task._id}/links`, { method: 'POST', body: { documentId: docId } });
      setOpen(false);
      setSelection('');
      qc.invalidateQueries({ queryKey: ['doc-tasks', docId] });
      qc.invalidateQueries({ queryKey: ['tasks', pid] });
      toast('Task created and linked');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };

  return (
    <div className="space-y-3">
      <h2 className="font-semibold">Linked tasks</h2>
      {canWrite && (
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            setTitle(selection);
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          {selection ? 'Task from selection' : 'New linked task'}
        </Button>
      )}
      {selection && <p className="text-xs text-muted line-clamp-2">Selected: “{selection}”</p>}
      <ul ref={list} className="space-y-2">
        {tasks.data?.map((t) => (
          <li key={t._id}>
            <Link to={`/w/${wid}/p/${t.project}?task=${t._id}`} className="card card-hover p-3 flex items-start gap-2">
              <CheckSquare className="h-4 w-4 mt-0.5 text-accent shrink-0" aria-hidden />
              <span className="flex-1 min-w-0 text-sm font-medium">{t.title}</span>
              <Badge tone={t.status === 'done' ? 'success' : 'muted'}>{STATUS[t.status]}</Badge>
            </Link>
          </li>
        ))}
      </ul>
      {tasks.data && !tasks.data.length && <p className="text-sm text-muted">No tasks yet. Select a sentence and turn it into one.</p>}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New linked task"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!title.trim() || !projects.data?.length} onClick={create}>
              Create task
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Project">
            <select className="input" value={project || projects.data?.[0]?._id || ''} onChange={(e) => setProject(e.target.value)}>
              {projects.data?.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          {projects.data && !projects.data.length && <p className="text-sm text-warn">Create a project first.</p>}
        </div>
      </Modal>
    </div>
  );
}

export function ExportDialog({ open, onClose, title, editor }: { open: boolean; onClose: () => void; title: string; editor: Editor | null }) {
  const download = () => {
    if (!editor) return;
    const url = URL.createObjectURL(new Blob([toMarkdown(title, editor.getJSON())], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Export document">
      <div className="space-y-2">
        <Button className="w-full" onClick={download}>
          <Download className="h-4 w-4" />
          Download Markdown
        </Button>
        <Button
          className="w-full"
          onClick={() => {
            onClose();
            window.setTimeout(() => window.print(), 250);
          }}
        >
          <Printer className="h-4 w-4" />
          Print or save as PDF
        </Button>
      </div>
    </Modal>
  );
}
