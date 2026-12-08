import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, CornerDownLeft, LayoutDashboard, FolderKanban, FileText, Users, Activity, Settings, Bell, Trash2, User, Moon, CheckSquare } from 'lucide-react';
import { api } from '../lib/api';
import { setTheme, useTheme } from '../lib/store';
import { cx, usePresence } from './ui';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  run: () => void;
}

/** Ctrl/Cmd+K: jump anywhere, run an action, or search the workspace, entirely from the keyboard. */
export default function CommandPalette({ open, onClose, wid }: { open: boolean; onClose: () => void; wid: string }) {
  const nav = useNavigate();
  const dark = useTheme((s) => s.dark);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const { mounted, closing } = usePresence(open, 150);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 180);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    setQ('');
    setActive(0);
    window.setTimeout(() => input.current?.focus(), 0);
    return () => previous?.focus();
  }, [open]);

  // Escape closes the palette wherever focus is (including the instant before the input receives it).
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, onClose]);

  const search = useQuery({
    queryKey: ['palette', wid, debounced],
    queryFn: () => api(`/workspaces/${wid}/search?q=${encodeURIComponent(debounced)}&limit=5`),
    enabled: open && debounced.length >= 2,
  });

  const items = useMemo(() => {
    const go = (to: string) => () => nav(to);
    const base = `/w/${wid}`;
    const pages: Item[] = [
      { id: 'dash', group: 'Go to', label: 'Dashboard', icon: LayoutDashboard, run: go(base) },
      { id: 'projects', group: 'Go to', label: 'Projects', icon: FolderKanban, run: go(`${base}/projects`) },
      { id: 'docs', group: 'Go to', label: 'Documents', icon: FileText, run: go(`${base}/docs`) },
      { id: 'members', group: 'Go to', label: 'Members', icon: Users, run: go(`${base}/members`) },
      { id: 'activity', group: 'Go to', label: 'Activity', icon: Activity, run: go(`${base}/activity`) },
      { id: 'trash', group: 'Go to', label: 'Trash', icon: Trash2, run: go(`${base}/trash`) },
      { id: 'settings', group: 'Go to', label: 'Workspace settings', icon: Settings, run: go(`${base}/settings`) },
      { id: 'notifications', group: 'Go to', label: 'Notifications', icon: Bell, run: go('/notifications') },
      { id: 'profile', group: 'Go to', label: 'Profile & security', icon: User, run: go('/profile') },
      { id: 'theme', group: 'Actions', label: dark ? 'Switch to light theme' : 'Switch to dark theme', icon: Moon, run: () => setTheme(dark ? 'light' : 'dark') },
    ];
    const needle = q.trim().toLowerCase();
    const matched = pages.filter((i) => !needle || i.label.toLowerCase().includes(needle));
    const r = debounced.length >= 2 ? search.data?.results : undefined;
    const found: Item[] = [
      ...(r?.projects ?? []).map((p: { _id: string; name: string }) => ({ id: p._id, group: 'Projects', label: p.name, icon: FolderKanban, run: go(`${base}/p/${p._id}`) })),
      ...(r?.tasks ?? []).map((t: { _id: string; title: string; project: string }) => ({
        id: t._id,
        group: 'Tasks',
        label: t.title,
        icon: CheckSquare,
        run: go(`${base}/p/${t.project}?task=${t._id}`),
      })),
      ...(r?.documents ?? []).map((d: { _id: string; title: string }) => ({ id: d._id, group: 'Documents', label: d.title, icon: FileText, run: go(`${base}/d/${d._id}`) })),
    ];
    return [...found, ...matched];
  }, [q, debounced, search.data, wid, nav, dark]);

  useEffect(() => setActive(0), [items.length]);
  useEffect(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }), [active]);
  if (!mounted) return null;

  const choose = (i: Item | undefined) => {
    if (!i) return;
    onClose();
    i.run();
  };
  return (
    <div
      aria-hidden={closing || undefined}
      className={cx(
        'fixed inset-0 z-[55] flex items-start justify-center px-3 pt-[12vh] bg-black/45 backdrop-blur-sm',
        closing ? 'animate-fade-out pointer-events-none' : 'animate-backdrop',
      )}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role={closing ? undefined : 'dialog'}
        aria-modal="true"
        aria-label="Command palette"
        className={cx('card w-full max-w-xl overflow-hidden shadow-pop rounded-xl', closing ? 'animate-pop-out' : 'animate-pop')}
      >
        <div className="flex items-center gap-3 px-4 border-b border-border">
          <Search className="h-4 w-4 text-muted" aria-hidden />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search or type a command…"
            aria-label="Command"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `cmd-${items[active].id}` : undefined}
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, items.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(items[active]);
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
              } else if (e.key === 'Tab') e.preventDefault();
            }}
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <ul ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-auto p-2">
          {items.map((it, i) => (
            <li key={it.id} role="presentation">
              {it.group !== items[i - 1]?.group && (
                <p aria-hidden className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {it.group}
                </p>
              )}
              <button
                id={`cmd-${it.id}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(it)}
                className={cx('w-full flex items-center gap-3 rounded px-3 h-10 text-left transition-colors', i === active && 'bg-accent/10 text-accent')}
              >
                <it.icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1 truncate">{it.label}</span>
                {i === active && <CornerDownLeft className="h-3.5 w-3.5" aria-hidden />}
              </button>
            </li>
          ))}
          {!items.length && (
            <li role="presentation" className="px-3 py-8 text-center text-muted">
              {search.isFetching ? 'Searching…' : 'Nothing found'}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
