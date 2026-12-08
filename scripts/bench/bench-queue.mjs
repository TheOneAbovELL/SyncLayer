// End-to-end background queue throughput: N invitation emails are enqueued through the API (outbox), delivered by the worker over SMTP,
// and counted in Mailpit. Measures enqueue time and time until the last message is visible in the SMTP sink.
// Usage: node scripts/bench/bench-queue.mjs [baseUrl=http://localhost:18080] [n=200] [mailpit=http://localhost:8025]
const base = process.argv[2] ?? 'http://localhost:18080',
  n = +(process.argv[3] ?? 200),
  mailpit = process.argv[4] ?? 'http://localhost:8025';
const J = { 'content-type': 'application/json' };
const post = async (p, h, b) => {
  const r = await fetch(`${base}/api/v1${p}`, { method: 'POST', headers: { ...J, ...h }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const tag = `q${Date.now().toString(36)}`;
const u = (await post('/auth/register', {}, { email: `${tag}-owner@bench.test`, name: 'Queue Bench', password: 'correct-horse-battery' })).body;
const H = { authorization: `Bearer ${u.accessToken}` };
const ws = (await post('/workspaces', H, { name: 'Queue bench' })).body.workspace._id;
const count = async () => (await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:@${tag}.test subject:Invitation`)}&limit=1`)).json()).messages_count ?? 0;

const t0 = performance.now();
let failed = 0;
for (let i = 0; i < n; i += 20)
  await Promise.all(
    Array.from({ length: Math.min(20, n - i) }, async (_, j) => {
      const r = await post(`/workspaces/${ws}/invitations`, H, { email: `invitee${i + j}@${tag}.test`, role: 'member' });
      if (r.status !== 201) failed++;
    }),
  );
const enqueued = performance.now();
let seen = 0;
while (performance.now() - enqueued < 300_000) {
  seen = await count();
  if (seen >= n - failed) break;
  await new Promise((r) => setTimeout(r, 250));
}
const done = performance.now();
console.log(
  JSON.stringify(
    {
      jobs: n,
      enqueue_failures: failed,
      delivered: seen,
      enqueue_ms: Math.round(enqueued - t0),
      enqueue_to_last_delivery_ms: Math.round(done - enqueued),
      total_ms: Math.round(done - t0),
      delivered_per_s: +((seen / (done - t0)) * 1000).toFixed(1),
      note: 'delivery visibility measured by polling Mailpit every 250 ms; worker polls the outbox every 2 s, so latency includes up to one poll interval',
    },
    null,
    1,
  ),
);
