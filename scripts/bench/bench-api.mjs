// Usage: node scripts/bench/bench-api.mjs [baseUrl] [durationSeconds] [connections] [tasks]
// Requires a running API started with API_RATE_LIMIT/AUTH_RATE_LIMIT raised (otherwise most requests are 429 and the run is reported INVALID).
// baseUrl may be the API itself (http://localhost:4100) or the nginx front door of the compose stack (http://localhost:18080).
// autocannon reports p50/p90/p97.5/p99 (no p95); those are what is printed.
import autocannon from 'autocannon';
const base = process.argv[2] ?? 'http://localhost:4100',
  duration = +(process.argv[3] ?? 10),
  connections = +(process.argv[4] ?? 20),
  nTasks = +(process.argv[5] ?? 500);
const J = { 'content-type': 'application/json' };
const post = async (p, h, b) => (await fetch(`${base}/api/v1${p}`, { method: 'POST', headers: { ...J, ...h }, body: JSON.stringify(b) })).json();
const email = `bench${Date.now()}@bench.test`;
const u = await post('/auth/register', {}, { email, name: 'Bench', password: 'correct-horse-battery' });
if (!u.accessToken) throw new Error(`register failed: ${JSON.stringify(u)}`);
const H = { authorization: `Bearer ${u.accessToken}` };
const ws = (await post('/workspaces', H, { name: 'Bench' })).workspace._id;
const proj = (await post(`/workspaces/${ws}/projects`, H, { name: 'P' })).project._id;
const words = ['deploy', 'invoice', 'onboarding', 'migration', 'review', 'release', 'billing', 'search', 'sync', 'offline'];
for (let i = 0; i < nTasks; i += 25)
  await Promise.all(
    Array.from({ length: Math.min(25, nTasks - i) }, (_, j) =>
      post(`/workspaces/${ws}/projects/${proj}/tasks`, H, { title: `Task ${i + j} ${words[(i + j) % words.length]} lorem ipsum`, status: ['todo', 'in_progress', 'review', 'done'][(i + j) % 4] }),
    ),
  );
for (let i = 0; i < 20; i++) await post(`/workspaces/${ws}/documents`, H, { title: `Spec ${i} ${words[i % words.length]}` });
console.error(`dataset: 1 workspace, 1 project, ${nTasks} tasks, 20 documents; ${connections} connections, ${duration}s per scenario`);
const scenarios = [
  ['GET /healthz (baseline, no DB)', { path: '/healthz' }],
  ['GET /auth/me (JWT + cached user lookup)', { path: '/api/v1/auth/me', headers: H }],
  ['GET task list (auth + tenant + project access + indexed query)', { path: `/api/v1/workspaces/${ws}/projects/${proj}/tasks`, headers: H }],
  ['GET dashboard (parallel aggregate queries)', { path: `/api/v1/workspaces/${ws}/dashboard`, headers: H }],
  ['GET search "migration" (text + regex, permission filtered)', { path: `/api/v1/workspaces/${ws}/search?q=migration`, headers: H }],
  ['GET document list', { path: `/api/v1/workspaces/${ws}/documents`, headers: H }],
  ['POST task (write + activity record)', { path: `/api/v1/workspaces/${ws}/projects/${proj}/tasks`, method: 'POST', headers: { ...H, ...J }, body: JSON.stringify({ title: 'bench task' }) }],
  // argon2id verification is deliberately expensive; fewer connections keep the run about latency rather than queueing.
  ['POST /auth/login (argon2id verify + session write), 4 conns', { path: '/api/v1/auth/login', method: 'POST', headers: J, body: JSON.stringify({ email, password: 'correct-horse-battery' }), connections: 4 }],
];
const out = [];
for (const [name, o] of scenarios) {
  const { path, ...rest } = o; // NB: autocannon ignores opts.path when url has a pathname, so pass the full URL
  const r = await autocannon({ url: base + path, connections, duration, ...rest });
  if (r.non2xx > 0) console.error(`WARNING: ${name} had ${r.non2xx} non-2xx responses: results are INVALID`);
  out.push({
    name,
    connections: rest.connections ?? connections,
    rps: r.requests.average,
    p50: r.latency.p50,
    p90: r.latency.p90,
    p97_5: r.latency.p97_5,
    p99: r.latency.p99,
    max: r.latency.max,
    requests: r.requests.total,
    non2xx: r.non2xx,
    errors: r.errors,
    timeouts: r.timeouts,
  });
}
console.log(JSON.stringify(out, null, 1));
