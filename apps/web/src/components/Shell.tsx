import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useNavigate, useParams, Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  FolderKanban,
  FileText,
  Users,
  Bell,
  Activity,
  Settings,
  Search,
  Menu as MenuIcon,
  X,
  Moon,
  Sun,
  LogOut,
  ChevronsUpDown,
  Mail,
  User as UserIcon,
  Trash2,
  Command,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth, setTheme, useTheme, pendingDocKeys } from '../lib/store';
import { useEvents } from '../lib/hooks';
import { pendingTaskChanges } from '../lib/offline';
import { Avatar, Confirm, Menu, MenuItem, cx } from './ui';
import CommandPalette from './CommandPalette';
import SyncStatus from './SyncStatus';

export default function Shell() {
  const { workspaceId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user)!;
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [q, setQ] = useState('');
  const loc = useLocation();
  // Ctrl/Cmd+K opens the command palette; '/' focuses search; Escape closes the mobile drawer.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName) || target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        if (window.matchMedia('(max-width: 767px)').matches) setOpen(true);
        window.setTimeout(() => document.querySelectorAll<HTMLInputElement>('input[aria-label="Search workspace"]').forEach((i) => i.offsetParent && i.focus()), 30);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  const wss = useQuery({ queryKey: ['workspaces'], queryFn: async () => (await api('/workspaces')).workspaces as { _id: string; name: string; role: string }[] });
  const current = wss.data?.find((w) => w._id === workspaceId);
  const unread = useQuery({ queryKey: ['unread'], queryFn: async () => (await api('/notifications?limit=1')).unread as number, refetchInterval: false });
  const present = useEvents(workspaceId, () => {
    qc.invalidateQueries({ queryKey: ['unread'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
  });
  const base = `/w/${workspaceId}`;
  const groups = [
    {
      title: 'Work',
      links: [
        { to: base, end: true, icon: LayoutDashboard, label: 'Dashboard' },
        { to: `${base}/projects`, icon: FolderKanban, label: 'Projects' },
        { to: `${base}/docs`, icon: FileText, label: 'Documents' },
      ],
    },
    {
      title: 'Workspace',
      links: [
        { to: `${base}/members`, icon: Users, label: 'Members' },
        { to: `${base}/activity`, icon: Activity, label: 'Activity' },
        { to: `${base}/trash`, icon: Trash2, label: 'Trash' },
        { to: `${base}/settings`, icon: Settings, label: 'Settings' },
      ],
    },
  ];
  const search = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length >= 2) {
      nav(`${base}/search?q=${encodeURIComponent(q.trim())}`);
      setOpen(false);
    }
  };
  const dark = useTheme((s) => s.dark);
  const [confirmOut, setConfirmOut] = useState(false);
  const signOut = async () => {
    await useAuth.getState().logout();
    qc.clear();
    nav('/login');
  };
  const side = (
    <nav aria-label="Primary" className="flex flex-col h-full p-3 gap-1">
      <Menu
        trigger={
          <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-subtle cursor-pointer transition-colors">
            <span className="brand-mark h-8 w-8 text-sm">{current?.name?.[0] ?? 'S'}</span>
            <span className="font-semibold truncate flex-1">{current?.name ?? 'Workspace'}</span>
            <ChevronsUpDown className="h-4 w-4 text-muted" />
          </div>
        }
      >
        {wss.data?.map((w) => (
          <MenuItem
            key={w._id}
            onClick={() => {
              nav(`/w/${w._id}`);
              setOpen(false);
            }}
          >
            {w.name} <span className="chip ml-1">{w.role}</span>
          </MenuItem>
        ))}
        <MenuItem onClick={() => nav('/workspaces')}>All workspaces…</MenuItem>
      </Menu>
      <form onSubmit={search} role="search" className="relative my-2">
        <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted" />
        <input aria-label="Search workspace" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="input pl-8 pr-8 !bg-subtle !border-transparent" />
        <kbd className="kbd absolute right-2 top-2 hidden md:inline-grid" aria-hidden>
          /
        </kbd>
      </form>
      {groups.map((g) => (
        <div key={g.title} className="mt-2">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{g.title}</p>
          {g.links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cx(
                  'group relative flex items-center gap-2.5 px-2.5 h-9 rounded text-sm transition-all duration-200 ease-out',
                  isActive ? 'bg-accent/10 text-accent font-semibold' : 'text-muted hover:bg-subtle hover:text-fg hover:translate-x-0.5',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    aria-hidden
                    className={cx('absolute left-0 w-[3px] rounded-full bg-accent transition-all duration-300 ease-out', isActive ? 'h-5 opacity-100' : 'h-0 opacity-0')}
                  />
                  <l.icon className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                  {l.label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      ))}
      <div className="mt-auto pt-3 border-t border-border">
        <p className="label px-2 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse-dot" aria-hidden />
          Online now
        </p>
        <div className="flex -space-x-1.5 px-2 pb-1 min-h-[28px]" aria-live="polite">
          {present.length ? present.slice(0, 6).map((p) => <Avatar key={p.id} name={p.name} size={26} />) : <span className="text-xs text-muted">Just you</span>}
        </div>
      </div>
    </nav>
  );
  const seg = loc.pathname.slice(base.length).split('/')[1] ?? '';
  const section = (
    {
      '': 'Dashboard',
      projects: 'Projects',
      p: 'Projects',
      docs: 'Documents',
      d: 'Documents',
      members: 'Members',
      activity: 'Activity',
      search: 'Search',
      settings: 'Settings',
      trash: 'Trash',
    } as Record<string, string>
  )[seg];
  return (
    <div className="h-full flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[80] btn-primary">
        Skip to content
      </a>
      <aside className="hidden md:block w-64 shrink-0 border-r border-border bg-surface">{side}</aside>
      {open && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-sm animate-backdrop" onClick={() => setOpen(false)}>
          <aside aria-label="Navigation" className="w-72 max-w-[85vw] h-full bg-surface shadow-pop animate-drawer" onClick={(e) => e.stopPropagation()}>
            {side}
          </aside>
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="relative z-30 h-14 shrink-0 border-b border-border bg-surface/80 backdrop-blur-md flex items-center gap-1.5 px-3 md:px-5">
          <button className="btn-ghost md:hidden px-2" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <X className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
          </button>
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1 text-sm">
            <ol className="flex items-center gap-1.5 min-w-0">
              <li className="truncate text-muted hidden sm:block">{current?.name ?? 'Workspace'}</li>
              {section && (
                <>
                  <li aria-hidden className="text-border hidden sm:block">
                    /
                  </li>
                  <li key={section} className="font-semibold truncate animate-fade">
                    {section}
                  </li>
                </>
              )}
            </ol>
          </nav>
          <SyncStatus />
          <button className="btn-secondary !h-8 !px-2.5 text-muted hidden sm:inline-flex" onClick={() => setPalette(true)} aria-label="Open command palette">
            <Command className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Quick actions</span>
            <kbd className="kbd">Ctrl K</kbd>
          </button>
          <button
            className="btn-ghost px-2"
            aria-label="Toggle theme"
            onClick={(e) => {
              const next = dark ? 'light' : 'dark';
              const r = e.currentTarget.getBoundingClientRect();
              setTheme(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
              api('/auth/me', { method: 'PATCH', body: { prefs: { theme: next } } })
                .then((res) => useAuth.getState().setUser(res.user))
                .catch(() => undefined);
            }}
          >
            {dark ? <Sun key="sun" className="h-4 w-4 animate-pop" /> : <Moon key="moon" className="h-4 w-4 animate-pop" />}
          </button>
          <Link to="/notifications" className="btn-ghost px-2 relative" aria-label={`Notifications${unread.data ? `, ${unread.data} unread` : ''}`}>
            <Bell className="h-4 w-4" />
            {!!unread.data && (
              <span
                key={unread.data}
                className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-accent text-accent-fg text-[10px] font-semibold grid place-items-center animate-pop"
              >
                {unread.data}
              </span>
            )}
          </Link>
          <Menu trigger={<Avatar name={user.name} userId={user.id} hasAvatar={user.hasAvatar} size={30} />}>
            <div className="px-3 py-2 text-xs text-muted truncate">{user.email}</div>
            <MenuItem onClick={() => nav('/invitations')}>
              <Mail className="inline h-4 w-4 mr-2" />
              Invitations
            </MenuItem>
            <MenuItem onClick={() => nav('/profile')}>
              <UserIcon className="inline h-4 w-4 mr-2" />
              Profile & security
            </MenuItem>
            <MenuItem onClick={() => (pendingDocKeys().length || pendingTaskChanges() ? setConfirmOut(true) : signOut())}>
              <LogOut className="inline h-4 w-4 mr-2" />
              Sign out
            </MenuItem>
          </Menu>
        </header>
        <CommandPalette open={palette} onClose={() => setPalette(false)} wid={workspaceId} />
        <Confirm
          open={confirmOut}
          danger
          onClose={() => setConfirmOut(false)}
          title="Sign out with unsynced edits?"
          message="Some changes made offline have not reached the server yet. Signing out removes them from this device, so they would be lost. Reconnect and wait until everything is synced, or sign out anyway."
          confirmLabel="Sign out anyway"
          onConfirm={signOut}
        />
        <main className="flex-1 overflow-auto" id="main" tabIndex={-1}>
          {/* keyed by route so every navigation gets the same short enter transition */}
          <div key={loc.pathname} className="animate-fade h-full">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
