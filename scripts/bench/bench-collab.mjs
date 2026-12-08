// Measures end-to-end CRDT propagation latency: a Yjs update typed by client A until it is visible in client B's Y.Doc.
// Usage: node scripts/bench/bench-collab.mjs [baseUrl] [pairs] [editsPerPair]
import WebSocket from 'ws'; import * as Y from 'yjs'; import * as sync from 'y-protocols/sync'; import * as encoding from 'lib0/encoding'; import * as decoding from 'lib0/decoding';
const base = process.argv[2] ?? 'http://localhost:4100', pairs = +(process.argv[3] ?? 10), edits = +(process.argv[4] ?? 50);
const J = { 'content-type': 'application/json' };
const post = async (p, h, b) => (await fetch(`${base}/api/v1${p}`, { method: 'POST', headers: { ...J, ...h }, body: JSON.stringify(b) })).json();
const u = await post('/auth/register', {}, { email: `cb${Date.now()}@bench.test`, name: 'C', password: 'correct-horse-battery' });
const H = { authorization: `Bearer ${u.accessToken}` };
const ws = (await post('/workspaces', H, { name: 'B' })).workspace._id;
function client(docId) {
  const doc = new Y.Doc(); const sock = new WebSocket(base.replace('http', 'ws') + `/collab/${docId}?token=${u.accessToken}`); sock.binaryType = 'arraybuffer';
  const ready = new Promise((res) => {
    sock.on('open', () => { const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeSyncStep1(e, doc); sock.send(encoding.toUint8Array(e)); });
    sock.on('message', (d) => { const dec = decoding.createDecoder(new Uint8Array(d)); if (decoding.readVarUint(dec) !== 0) return; const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); const t = sync.readSyncMessage(dec, e, doc, 'remote'); if (encoding.length(e) > 1) sock.send(encoding.toUint8Array(e)); if (t === 1) res(); });
  });
  doc.on('update', (up, origin) => { if (origin === 'remote') return; const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeUpdate(e, up); sock.send(encoding.toUint8Array(e)); });
  return { doc, sock, ready };
}
const lat = []; let lost = 0;
await Promise.all(Array.from({ length: pairs }, async () => {
  const id = (await post(`/workspaces/${ws}/documents`, H, { title: 'bench' })).document._id; const a = client(id), b = client(id); await Promise.all([a.ready, b.ready]);
  const t = b.doc.getText('t');
  for (let i = 0; i < edits; i++) {
    const marker = `[${i}]`; const t0 = performance.now();
    const seen = new Promise((res) => { const h = () => { if (t.toString().includes(marker)) { b.doc.off('update', h); res(performance.now() - t0); } }; b.doc.on('update', h); });
    a.doc.getText('t').insert(a.doc.getText('t').length, marker);
    const r = await Promise.race([seen, new Promise((res) => setTimeout(() => res(-1), 5000))]); r < 0 ? lost++ : lat.push(r);
  }
  a.sock.close(); b.sock.close();
}));
lat.sort((x, y) => x - y); const q = (p) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
console.log(JSON.stringify({ pairs, editsPerPair: edits, samples: lat.length, lost, p50_ms: +q(0.5).toFixed(2), p95_ms: +q(0.95).toFixed(2), p99_ms: +q(0.99).toFixed(2), max_ms: +lat[lat.length - 1].toFixed(2) }, null, 1));
