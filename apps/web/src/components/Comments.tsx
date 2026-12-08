import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Trash2, RotateCcw } from 'lucide-react';
import { can, type WorkspaceRole } from '@synclayer/shared';
import { api } from '../lib/api';
import { errMsg, toast, useAuth } from '../lib/store';
import { ago } from '../lib/hooks';
import { Avatar, Button, Confirm, cx } from './ui';

interface Comment {
  _id: string;
  body: string;
  author?: { _id: string; name: string };
  createdAt: string;
  resolved?: boolean;
  edited?: boolean;
  deleted?: boolean;
  parent?: string | null;
}
type Member = { userId: string; name: string; hasAvatar?: boolean };

/** Comment thread for a task or a document: mentions, edit (author), resolve, delete (author/admin), and replies. */
export function Comments({ wid, targetType, targetId, members, role }: { wid: string; targetType: 'task' | 'document'; targetId: string; members: Member[]; role: WorkspaceRole }) {
  const me = useAuth((s) => s.user)!;
  const qc = useQueryClient();
  const canWrite = can(role, 'comment.write');
  const key = ['comments', targetType, targetId];
  const q = useQuery({ queryKey: key, queryFn: async () => (await api(`/workspaces/${wid}/comments?targetType=${targetType}&targetId=${targetId}`)).comments as Comment[] });
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: key });
  const mention = body.match(/@([\w.-]*)$/);
  const sugg = mention ? members.filter((m) => m.name.toLowerCase().replace(/\s/g, '').startsWith(mention[1].toLowerCase())).slice(0, 5) : [];
  const post = useMutation({
    mutationFn: () =>
      api(`/workspaces/${wid}/comments`, {
        method: 'POST',
        body: { body, targetType, targetId, parent: replyTo, mentions: members.filter((m) => body.includes(`@${m.name.replace(/\s/g, '')}`)).map((m) => m.userId) },
      }),
    onSuccess: () => {
      setBody('');
      setReplyTo(null);
      done();
    },
    onError: (e) => toast(errMsg(e), 'err'),
  });
  const patch = async (id: string, b: object) => {
    try {
      await api(`/workspaces/${wid}/comments/${id}`, { method: 'PATCH', body: b });
      setEditing(null);
      done();
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  const all = q.data ?? [];
  const roots = all.filter((c) => !c.parent);
  const replies = (id: string) => all.filter((c) => c.parent === id);
  const item = (c: Comment, nested?: boolean): JSX.Element => {
    const mine = c.author?._id === me.id;
    const canDel = !c.deleted && (mine || can(role, 'members.manage'));
    return (
      <li key={c._id} className={cx('text-sm', nested && 'ml-8 mt-2', c.resolved && 'opacity-60')}>
        <div className="flex gap-2">
          <Avatar name={c.author?.name ?? '?'} size={24} userId={c.author?._id} hasAvatar={members.find((m) => m.userId === c.author?._id)?.hasAvatar} />
          <div className="min-w-0 flex-1">
            <p>
              <b>{c.author?.name ?? 'Unknown'}</b>{' '}
              <span className="text-xs text-muted">
                {ago(c.createdAt)}
                {c.edited && !c.deleted ? ' · edited' : ''}
                {c.resolved ? ' · resolved' : ''}
              </span>
            </p>
            {editing?.id === c._id ? (
              <div className="mt-1 space-y-1">
                <textarea aria-label="Edit comment" className="input h-16 py-2" value={editing.body} onChange={(e) => setEditing({ id: c._id, body: e.target.value })} />
                <div className="flex gap-2">
                  <Button variant="primary" disabled={!editing.body.trim()} onClick={() => patch(c._id, { body: editing.body })}>
                    Save
                  </Button>
                  <Button onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : c.deleted ? (
              <p className="italic text-muted">This comment was deleted.</p>
            ) : (
              <p className="whitespace-pre-wrap break-words">{c.body}</p>
            )}
            {!c.deleted && editing?.id !== c._id && (
              <div className="flex gap-3 text-xs text-muted mt-1">
                {canWrite && !nested && (
                  <button className="hover:text-fg" onClick={() => setReplyTo(c._id)}>
                    Reply
                  </button>
                )}
                {canWrite && !nested && (
                  <button className="hover:text-fg inline-flex items-center gap-1" onClick={() => patch(c._id, { resolved: !c.resolved })}>
                    {c.resolved ? (
                      <>
                        <RotateCcw className="h-3 w-3" />
                        Reopen
                      </>
                    ) : (
                      <>
                        <Check className="h-3 w-3" />
                        Resolve
                      </>
                    )}
                  </button>
                )}
                {mine && (
                  <button className="hover:text-fg inline-flex items-center gap-1" aria-label="Edit comment" onClick={() => setEditing({ id: c._id, body: c.body })}>
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                )}
                {canDel && (
                  <button className="hover:text-danger inline-flex items-center gap-1" aria-label="Delete comment" onClick={() => setDel(c._id)}>
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {!nested && <ul className="space-y-1">{replies(c._id).map((r) => item(r, true))}</ul>}
      </li>
    );
  };
  return (
    <section aria-label="Comments">
      <h3 className="label">Comments{all.length ? ` (${all.filter((c) => !c.deleted).length})` : ''}</h3>
      {q.isLoading ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : q.error ? (
        <p role="alert" className="text-sm text-danger">
          {errMsg(q.error)}
        </p>
      ) : roots.length ? (
        <ul className="space-y-3">{roots.map((c) => item(c))}</ul>
      ) : (
        <p className="text-sm text-muted">No comments yet.</p>
      )}
      {canWrite ? (
        <div className="mt-3 relative">
          {replyTo && (
            <p className="text-xs text-muted mb-1">
              Replying ·{' '}
              <button className="underline" onClick={() => setReplyTo(null)}>
                cancel
              </button>
            </p>
          )}
          <textarea
            className="input h-16 py-2"
            aria-label="Add a comment"
            placeholder="Write a comment… use @name to mention"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          {!!sugg.length && (
            <div className="absolute bottom-full mb-1 card shadow-pop p-1 w-48 z-10" role="listbox">
              {sugg.map((m) => (
                <button
                  key={m.userId}
                  role="option"
                  aria-selected={false}
                  className="block w-full text-left px-2 py-1 rounded hover:bg-subtle"
                  onClick={() => setBody(body.replace(/@[\w.-]*$/, `@${m.name.replace(/\s/g, '')} `))}
                >
                  {m.name}
                </button>
              ))}
            </div>
          )}
          <Button variant="primary" className="mt-2" loading={post.isPending} disabled={!body.trim()} onClick={() => post.mutate()}>
            {replyTo ? 'Reply' : 'Comment'}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted mt-2">Your role can read but not write comments.</p>
      )}
      <Confirm
        open={!!del}
        danger
        onClose={() => setDel(null)}
        title="Delete comment"
        message="The comment text is removed for everyone."
        confirmLabel="Delete"
        onConfirm={async () => {
          await api(`/workspaces/${wid}/comments/${del}`, { method: 'DELETE' });
          done();
        }}
      />
    </section>
  );
}
