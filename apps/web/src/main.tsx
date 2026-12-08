import { StrictMode, Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/inter';
import './styles.css';
import { useAuth } from './lib/store';
import { subscribeAuthLost } from './lib/api';
import Shell from './components/Shell';
import { Spinner, Toaster, TopProgress } from './components/ui';
import { Login, Register, Forgot, Reset, VerifyEmail } from './pages/auth';
import { TrashPage } from './pages/trash';
import { startOffline } from './lib/offline';
import { Onboarding, Workspaces, Invitations } from './pages/onboarding';
import { Dashboard, Projects, ProjectPage } from './pages/work';
const DocList = lazy(() => import('./pages/docs').then((m) => ({ default: m.DocList })));
const DocEditor = lazy(() => import('./pages/docs').then((m) => ({ default: m.DocEditor })));
const DocHistory = lazy(() => import('./pages/docs').then((m) => ({ default: m.DocHistory })));
import { Landing, NotFound, ErrorBoundary, Members, ActivityFeed, Notifications, SearchPage, WorkspaceSettings, Profile } from './pages/misc';

const qc = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, gcTime: 24 * 3600_000, retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500) },
    // Mutations run even when the browser is offline, so task writes can be queued instead of silently pausing.
    mutations: { networkMode: 'always' },
  },
});

function Protected({ children }: { children: JSX.Element }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Spinner />;
  return user ? children : <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search + loc.hash)}`} replace />;
}
function Guest({ children }: { children: JSX.Element }) {
  const { user, ready } = useAuth();
  return !ready ? <Spinner /> : user ? <Navigate to="/workspaces" replace /> : children;
}
function App() {
  const nav = useNavigate();
  // Restore the session exactly once per page load. (`nav` changes identity on every route change, so it must not drive this.)
  useEffect(() => {
    void useAuth.getState().boot();
  }, []);
  useEffect(() => {
    const off = subscribeAuthLost(() => {
      useAuth.setState({ user: null });
      nav('/login');
    });
    return () => {
      off();
    };
  }, [nav]);
  const userId = useAuth((s) => s.user?.id);
  useEffect(() => (userId ? startOffline(qc, userId) : undefined), [userId]);
  const P = (el: JSX.Element) => <Protected>{el}</Protected>;
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Guest>
            <Landing />
          </Guest>
        }
      />
      <Route
        path="/login"
        element={
          <Guest>
            <Login />
          </Guest>
        }
      />
      <Route
        path="/register"
        element={
          <Guest>
            <Register />
          </Guest>
        }
      />
      <Route path="/forgot" element={<Forgot />} />
      <Route path="/reset" element={<Reset />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/onboarding" element={P(<Onboarding />)} />
      <Route path="/workspaces" element={P(<Workspaces />)} />
      <Route path="/invitations" element={P(<Invitations />)} />
      <Route path="/notifications" element={P(<Notifications />)} />
      <Route path="/profile" element={P(<Profile />)} />
      <Route path="/w/:workspaceId" element={P(<Shell />)}>
        <Route index element={<Dashboard />} />
        <Route path="projects" element={<Projects />} />
        <Route path="p/:projectId" element={<ProjectPage />} />
        <Route
          path="docs"
          element={
            <Suspense fallback={<Spinner />}>
              <DocList />
            </Suspense>
          }
        />
        <Route
          path="d/:docId"
          element={
            <Suspense fallback={<Spinner />}>
              <DocEditor />
            </Suspense>
          }
        />
        <Route
          path="d/:docId/history"
          element={
            <Suspense fallback={<Spinner />}>
              <DocHistory />
            </Suspense>
          }
        />
        <Route path="members" element={<Members />} />
        <Route path="activity" element={<ActivityFeed />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="settings" element={<WorkspaceSettings />} />
        <Route path="trash" element={<TrashPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('/sw.js'));
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={qc}>
        <BrowserRouter>
          <TopProgress />
          <App />
          <Toaster />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
