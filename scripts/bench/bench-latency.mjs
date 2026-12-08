// Closed-loop latency sampler with p95 (autocannon does not report p95). Usage: node bench-latency.mjs [base] [users] [seconds]
const base = process.argv[2] ?? 'http://localhost:18080', users = +(process.argv[3] ?? 20), secs = +(process.argv[4] ?? 10);
const J = { 'content-type': 'application/json' };
const post = async (p, h, b) => (await fetch(`${base}/api/v1${p}`, { method: 'POST', headers: { ...J, ...h }, body: JSON.stringify(b) })).json();
const u = await post('/auth/register', {}, { email: `lat${Date.now()}@bench.test`, name: 'Lat', password: 'correct-horse-battery' });
const H = { authorization: `Bearer ${u.accessToken}` };
const ws = (await post('/workspaces', H, { name: 'Latency' })).workspace._id;
const proj = (await post(`/workspaces/${ws}/projects`, H, { name: 'P' })).project._id;
for (let i = 0; i < 200; i += 20) await Promise.all(Array.from({ length: 20 }, (_, j) => post(`/workspaces/${ws}/projects/${proj}/tasks`, H, { title: `Task ${i + j} migration` })));
const scenarios = { 'GET /auth/me': '/auth/me', 'GET task list (200)': `/workspaces/${ws}/projects/${proj}/tasks`, 'GET dashboard': `/workspaces/${ws}/dashboard`, 'GET search': `/workspaces/${ws}/search?q=migration` };
const out = [];
for (const [name, path] of Object.entries(scenarios)) {
  const ms = [];
  let errors = 0;
  const end = Date.now() + secs * 1000;
  await Promise.all(Array.from({ length: users }, async () => {
    while (Date.now() < end) {
      const t = performance.now();
      const r = await fetch(`${base}/api/v1${path}`, { headers: H }).catch(() => null);
      if (r) await r.arrayBuffer();
      if (!r?.ok) errors++;
      ms.push(performance.now() - t);
    }
  }));
  ms.sort((a, b) => a - b);
  const q = (p) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(1);
  out.push({ name, users, requests: ms.length, rps: +(ms.length / secs).toFixed(1), p50: q(0.5), p95: q(0.95), p99: q(0.99), errors });
}
console.log(JSON.stringify(out));
