import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, getToken, refresh } from './api';

export const useWorkspace = (id: string) => useQuery({ queryKey: ['ws', id], queryFn: () => api(`/workspaces/${id}`), enabled: !!id });
export const useMembers = (id: string) =>
  useQuery({
    queryKey: ['members', id],
    queryFn: async () => (await api(`/workspaces/${id}/members`)).members as { userId: string; name: string; email: string; role: string; hasAvatar?: boolean }[],
  });

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const u = () => setOn(true),
      d = () => setOn(false);
    addEventListener('online', u);
    addEventListener('offline', d);
    // The events are not always delivered (seen after an offline reload in Firefox), so also read the real state.
    const poll = window.setInterval(() => setOn(navigator.onLine), 3000);
    return () => {
      window.clearInterval(poll);
      removeEventListener('online', u);
      removeEventListener('offline', d);
    };
  }, []);
  return on;
}

/** Workspace presence + durable-event channel. Presence is pushed by the server from heartbeats (never stored in MongoDB). */
export function useEvents(workspaceId: string | undefined, onNotification: () => void) {
  const [online, setOnline] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!workspaceId) return;
    let ws: WebSocket | null = null,
      stop = false,
      t: ReturnType<typeof setTimeout>,
      hb: ReturnType<typeof setInterval>,
      tries = 0,
      reconnecting = false;
    const connect = () => {
      const tok = getToken();
      if (!tok || stop) {
        t = setTimeout(connect, 2000);
        return;
      }
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/events?token=${tok}`);
      let opened = false;
      ws.onopen = () => {
        opened = true;
        tries = 0;
        if (reconnecting) onNotification(); // anything announced while disconnected
        reconnecting = true;
        ws!.send(JSON.stringify({ type: 'hello', workspaceId }));
        hb = setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 'ping' })), 20000);
      };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'presence') setOnline(m.payload);
        if (m.type === 'notification') onNotification();
      };
      ws.onclose = () => {
        clearInterval(hb);
        setOnline([]);
        // rejected before opening usually means the access token expired while idle (hosts that cycle sockets hit this)
        if (!stop && !opened && navigator.onLine) void refresh();
        if (!stop) t = setTimeout(connect, Math.min(1000 * 2 ** tries++, 15000));
      }; // exponential backoff
    };
    connect();
    return () => {
      stop = true;
      clearTimeout(t);
      clearInterval(hb);
      ws?.close();
    };
  }, [workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps
  return online;
}
export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—');
export const ago = (d: string) => {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
