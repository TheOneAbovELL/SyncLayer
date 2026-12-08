import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, CheckSquare, RotateCcw, Trash2 } from 'lucide-react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { api } from '../lib/api';
import { errMsg, toast } from '../lib/store';
import { ago } from '../lib/hooks';
import { Button, Confirm, Empty, ErrorState, Skeleton } from '../components/ui';

interface Item {
  _id: string;
  kind: 'task' | 'document';
  title: string;
  createdAt: string;
  purgeAt: string;
  deletedBy?: { name: string };
}

export function TrashPage() {
  const { workspaceId = '' } = useParams();
  const qc = useQueryClient();
  const [purging, setPurging] = useState<Item | null>(null);
  const [list] = useAutoAnimate();
  const q = useQuery({ queryKey: ['trash', workspaceId], queryFn: () => api(`/workspaces/${workspaceId}/trash`), staleTime: 0 });
  const refresh = () => {
    for (const key of ['trash', 'tasks', 'docs', 'project', 'dash']) void qc.invalidateQueries({ queryKey: [key] });
  };
  const restore = async (i: Item) => {
    try {
      await api(`/workspaces/${workspaceId}/trash/${i._id}/restore`, { method: 'POST' });
      toast(`Restored “${i.title}”`);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  const daysLeft = (d: string) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000));
  return (
    <div className="page max-w-4xl">
      <h1 className="page-title">Trash</h1>
      <p className="text-muted mt-1 mb-5">Deleted tasks and documents stay here for {q.data?.retentionDays ?? 30} days, with their comments, files and history.</p>
      {q.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 !rounded-lg" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <ul ref={list} className="space-y-2">
            {(q.data.items as Item[]).map((i) => (
              <li key={i._id} className="card p-3 flex flex-wrap items-center gap-3">
                <span className="h-9 w-9 grid place-items-center rounded-lg bg-subtle text-muted">
                  {i.kind === 'task' ? <CheckSquare className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                </span>
                <div className="flex-1 min-w-[10rem]">
                  <p className="font-medium truncate">{i.title}</p>
                  <p className="text-xs text-muted">
                    {i.kind === 'task' ? 'Task' : 'Document'} · deleted {ago(i.createdAt)} by {i.deletedBy?.name ?? 'someone'} · {daysLeft(i.purgeAt)} days left
                  </p>
                </div>
                <Button onClick={() => restore(i)}>
                  <RotateCcw className="h-4 w-4" />
                  Restore
                </Button>
                <Button variant="ghost" className="!text-danger" onClick={() => setPurging(i)}>
                  <Trash2 className="h-4 w-4" />
                  Delete forever
                </Button>
              </li>
            ))}
          </ul>
          {!q.data.items.length && <Empty icon={<Trash2 />} title="Trash is empty" hint="Anything you delete can be brought back from here." />}
        </>
      )}
      <Confirm
        open={!!purging}
        danger
        title="Delete forever?"
        message={`“${purging?.title}” and everything attached to it will be removed permanently. This cannot be undone.`}
        confirmLabel="Delete forever"
        onClose={() => setPurging(null)}
        onConfirm={async () => {
          await api(`/workspaces/${workspaceId}/trash/${purging!._id}`, { method: 'DELETE' });
          refresh();
        }}
      />
    </div>
  );
}
