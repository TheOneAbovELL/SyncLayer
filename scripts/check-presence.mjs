// Opens a real /events WebSocket against a running stack and prints the workspace id, so the caller can check Redis for `presence:<id>`.
// Usage: node scripts/check-presence.mjs http://localhost:18080   (holds the socket open for 20 s)
import WebSocket from 'ws';
const base = process.argv[2] ?? 'http://localhost:18080';
const j = async (p, o = {}) => (await fetch(base + '/api/v1' + p, { ...o, headers: { 'Content-Type': 'application/json', ...(o.headers ?? {}) } })).json();
const email = `presence${Date.now()}@check.test`;
const reg = await j('/auth/register', { method: 'POST', body: JSON.stringify({ email, name: 'Presence Check', password: 'correct-horse-battery' }) });
const h = { Authorization: `Bearer ${reg.accessToken}` };
const ws = (await j('/workspaces', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Presence' }) })).workspace._id;
const sock = new WebSocket(base.replace('http', 'ws') + '/events?token=' + reg.accessToken);
sock.on('open', () => sock.send(JSON.stringify({ type: 'hello', workspaceId: ws })));
sock.on('message', (m) => console.log('server ->', String(m).slice(0, 120)));
console.log('WORKSPACE=' + ws);
setTimeout(() => process.exit(0), 20000);
