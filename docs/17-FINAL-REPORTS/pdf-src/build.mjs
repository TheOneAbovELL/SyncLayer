// Builds the master PDF: node docs/17-FINAL-REPORTS/pdf-src/build.mjs   (run from the repository root)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as C from './content.mjs';
import * as V from './content-v11.mjs';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '../../..');
const { chromium } = createRequire(path.join(ROOT, 'apps/web/package.json'))('@playwright/test');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { p, h2, table, esc } = C;

// ---- API reference extracted from router sources ----
const app = read('apps/api/src/app.ts');
const mounts = Object.fromEntries([...app.matchAll(/v1\.use\('([^']+)',\s*(\w+)\)/g)].map((m) => [m[2], m[1]]));
let apiHtml = '', endpoints = 0;
for (const mod of ['trash', 'auth', 'workspaces', 'projects', 'tasks', 'documents', 'comments', 'notifications', 'files', 'search', 'dashboard']) {
  const src = read(`apps/api/src/modules/${mod}.ts`);
  const marks = [...src.matchAll(/^(\w+)\.(get|post|put|patch|delete)\(\s*'([^']*)'/gm)].filter((m) => /Router$|^ws$/.test(m[1]));
  const rows = marks.map((m, i) => {
    const body = src.slice(m.index, marks[i + 1]?.index ?? src.length);
    const [, router, method, route] = m;
    const base = router === 'ws' ? mounts.workspaceRouter + '/:workspaceId' : (mounts[router] ?? '');
    const url = (base + (route === '/' ? '' : route)).replace(/\/\//g, '/');
    const perm = /requireWorkspace\('([^']+)'\)/.exec(body)?.[1] ?? (body.includes('requireWorkspace()') ? 'member (content.read)' : null);
    const authed = perm || new RegExp(`^${router}\\.use\\(requireAuth\\)`, 'm').test(src) || body.slice(0, 300).includes('requireAuth');
    const schema = [...new Set([...body.matchAll(/parse\(\s*(\w+Schema)/g)].map((x) => x[1]))].join(', ');
    const fields = [...new Set([...body.matchAll(/req\.(body|query)\??\.(\w+)/g)].map((x) => (x[1] === 'query' ? '?' : '') + x[2]))].join(', ');
    let ok = /res\.status\((\d+)\)\.end\(\)/.exec(body)?.[0] ? '204 (no body)' : '';
    const j = /res(?:\.status\((\d+)\))?\s*\.json\(\s*([\s\S]*?)\);/.exec(body);
    if (j) ok = `${j[1] ?? 200} ${j[2].replace(/\s+/g, ' ').slice(0, 95)}${j[2].length > 95 ? '…' : ''}`;
    if (!ok && body.includes('res.send(')) ok = '200 file bytes';
    const errs = [...new Set([...body.matchAll(/\b(notFound|forbidden|badRequest|conflict|unauthorized)\(|HttpError\((\d{3})/g)].map((x) => x[2] ?? { notFound: 404, forbidden: 403, badRequest: 400, conflict: 409, unauthorized: 401 }[x[1]]).map(String))].sort().join(', ');
    endpoints++;
    return [`<b>${method.toUpperCase()}</b> <code>${esc(url)}</code>`, perm ?? (authed ? 'signed in' : 'public'), esc([schema, fields].filter(Boolean).join('; ') || '-'), `<code>${esc(ok || '-')}</code>`, errs || '-'];
  });
  apiHtml += h2(`${mod} (modules/${mod}.ts)`) + `<table class="api"><thead><tr><th>Endpoint</th><th>Requires</th><th>Body schema; params</th><th>Success</th><th>Errors raised</th></tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const purpose = p('Each endpoint\'s purpose follows from its method and path (for example `POST …/tasks/:taskId/move` moves a card). Middleware errors (401, 403, 404, 429) apply in addition to those raised inside the handler.');

// ---- data model extracted from the Mongoose schemas ----
fs.writeFileSync(path.join(ROOT, 'apps/api/_dump.ts'), `import mongoose from 'mongoose'; import './src/models/index.js';
console.log(JSON.stringify(Object.values(mongoose.models).map((m: any) => ({ name: m.modelName, coll: m.collection.name,
 fields: Object.entries(m.schema.paths).filter(([k]) => !['_id','__v'].includes(k)).map(([k, v]: any) => k + ': ' + v.instance + (v.options.ref ? '→' + v.options.ref : '') + (v.options.required ? ' *' : '') + (v.options.unique ? ' unique' : '')),
 idx: m.schema.indexes().map(([f, o]: any) => Object.keys(f).join('+') + (o.unique ? ' (unique)' : '') + (o.expireAfterSeconds !== undefined ? ' (TTL ' + o.expireAfterSeconds + 's)' : '')) }))));`);
let models;
try {
  models = JSON.parse(execFileSync('node', [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), '_dump.ts'], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8' }).trim().split('\n').pop());
} finally {
  fs.rmSync(path.join(ROOT, 'apps/api/_dump.ts'));
}
const dataHtml = C.dataIntro + h2('Models (* = required)') + table(['Model (collection)', 'Fields', 'Indexes'], models.map((m) => [`**${m.name}** (${m.coll})`, esc(m.fields.join(', ')), esc(m.idx.join('; ') || 'unique fields only')]), 'data') + C.dataOutro;

// ---- evidence from the final verification run ----
const E = (f) => { try { return fs.readFileSync(path.join(DIR, 'evidence-v1.1', f), 'utf8'); } catch { return ''; } };
const tally = (f) => (E(f).match(/^\s+\d+ (passed|failed|skipped|did not run|flaky).*$/gm) ?? []).map((s) => s.trim()).join(', ') || 'not run';
const jsonIn = (f) => { const s = E(f); const i = s.search(/^[\[{]/m); try { return JSON.parse(s.slice(i)); } catch { return null; } };
export const results = [
  ['Typecheck, lint, format, build, audit', E('static.txt').replace(/s+/g, ' ').trim() || 'not run'],
  ['API tests on real MongoDB + Redis', /Testss+(.+)/.exec(E('api.txt'))?.[1] ?? 'not run'],
  ['Web unit tests', /Testss+(.+)/.exec(E('web.txt'))?.[1] ?? 'not run'],
  ['Browser functional tests, Chromium, dev servers', tally('e2e-functional.txt')],
  ['Accessibility and responsive sweeps (6 widths, light and dark, public pages)', tally('e2e-visual.txt')],
  ['Browser functional tests, Chromium, Docker stack', tally('e2e-docker.txt')],
  ['Firefox (Linux container), critical flows', tally('e2e-firefox.txt')],
  ['Docker smoke', /== (.+) ==/.exec(E('smoke.txt'))?.[1] ?? 'not run'],
  ['HTTPS production profile rehearsal', E('https.txt').replace(/s+/g, ' ').trim() || 'not run'],
  ['Backup + non-destructive restore', E('backup.txt').includes('PASS') ? `${(E('backup.txt').match(/PASS/g) ?? []).length} checks passed, ${(E('backup.txt').match(/FAIL/g) ?? []).length} failed` : 'not run'],
];
let perf = '';
const lat = jsonIn('bench-latency.json');
if (lat) perf += table(['Scenario', 'Users', 'Requests', 'req/s', 'p50 ms', 'p95 ms', 'p99 ms', 'Errors'], lat.map((r) => [r.name, r.users, r.requests, r.rps, r.p50, r.p95, r.p99, r.errors]));
for (const [f, label] of [['bench-collab.json', 'Document synchronization over WebSocket'], ['bench-queue.json', 'Background email queue'], ['bench-ab.txt', 'Side by side with version 1.0'], ['docker-stats.txt', 'Container resources sampled during HTTP load']]) if (E(f).trim()) perf += `<h3>${label}</h3>${C.code(E(f).trim().slice(0, 1600))}`;
const evidence = h2('Final-code verification') + table(['Check', 'Result'], results.map(([a, b]) => [a, esc(b)])) + h2('Performance baseline') + p('Ryzen 5 7530U, 16 GB, Windows 11; Docker in WSL2; load generator on the same machine; 200 tasks in one project; 10 s per HTTP scenario through nginx with rate limits raised. A baseline, not a capacity claim.') + (perf || p('No benchmark output was captured.'));

// ---- small markdown renderer for documents that already exist in the repository ----
const inlineMd = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
function md(text) {
  let out = '', list = '', rows = [], fence = null;
  const closeList = () => { if (list) out += `</${list}>`; list = ''; };
  const closeTable = () => {
    if (rows.length) out += `<table class="data2"><thead><tr>${rows[0].map((c) => `<th>${inlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    rows = [];
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (fence !== null) { if (line.startsWith('```')) { out += C.code(fence.join('\n')); fence = null; } else fence.push(line); continue; }
    if (line.startsWith('```')) { closeList(); closeTable(); fence = []; continue; }
    if (line.startsWith('|')) { closeList(); const cells = line.replace(/\\\|/g, '\u0001').split('|').slice(1, -1).map((c) => c.replace(/\u0001/g, '|').trim()); if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells); continue; }
    closeTable();
    const h = /^(#{1,4}) (.*)/.exec(line), li = /^\s*(?:([*-])|(\d+)\.) (.*)/.exec(line);
    if (h) { closeList(); if (h[1].length > 1) out += `<h${Math.min(h[1].length, 3)}>${inlineMd(h[2])}</h${Math.min(h[1].length, 3)}>`; }
    else if (li) { const kind = li[1] ? 'ul' : 'ol'; if (list !== kind) { closeList(); out += `<${kind}>`; list = kind; } out += `<li>${inlineMd(li[3])}</li>`; }
    else if (line.startsWith('> ')) { closeList(); out += `<div class="note">${inlineMd(line.slice(2))}</div>`; }
    else if (line.trim() && line.trim() !== '---') { closeList(); out += `<p>${inlineMd(line)}</p>`; }
  }
  closeList(); closeTable();
  return out;
}

// ---- codebase tour generated from the source tree: every file, its size and what its header comment says ----
function walk(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}
const purposeOf = (src) => {
  const lines = src.split('\n');
  const i = lines.findIndex((l) => /^\s*(\/\/|\/\*\*?|#(?!!))/.test(l));
  if (i >= 0 && i < 25) {
    const block = [];
    for (let k = i; k < lines.length && block.length < 3; k++) {
      const t = lines[k].trim();
      if (!/^(\/\/|\/\*|\*|#)/.test(t)) break;
      block.push(t.replace(/^(\/\/+|\/\*+|\*\/|\*|#)\s?/, '').replace(/\*\/$/, ''));
    }
    const s = block.join(' ').trim();
    if (s) return s.slice(0, 230);
  }
  const ex = [...src.matchAll(/export (?:default )?(?:async )?(?:function|const|class) (\w+)/g)].map((m) => m[1]);
  return ex.length ? 'Exports ' + ex.slice(0, 8).join(', ') : '';
};
let tour = p('Generated from the repository: every source file with its line count and its own header comment (or its exports).');
for (const [title, dir, pat] of [['Backend', 'apps/api/src', /\.ts$/], ['Frontend', 'apps/web/src', /\.tsx?$/], ['Shared', 'packages/shared/src', /\.ts$/], ['API tests', 'apps/api/test', /\.ts$/], ['Browser tests', 'apps/web/e2e', /\.ts$/], ['Scripts', 'scripts', /\.(sh|ps1|mjs)$/], ['Infrastructure', 'infrastructure/docker', /./]]) {
  const rows = walk(dir).filter((f) => pat.test(f)).sort().map((f) => { const src = read(f); return [`<code>${esc(f.replace(dir + '/', ''))}</code>`, String(src.split('\n').length), esc(purposeOf(src))]; });
  tour += h2(`${title} (${dir})`) + `<table class="data2"><thead><tr><th>File</th><th>Lines</th><th>Purpose</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table>`;
}

const shotDir = path.join(DIR, 'shots');
const caps = { landing: 'Landing page', login: 'Sign-in', dashboard: 'Dashboard', board: 'Kanban board with labels and subtask progress', list: 'List view with bulk editing', timeline: 'Timeline with dependencies', task: 'Task panel: labels, subtasks, linked document', milestones: 'Milestones', access: 'Project access', members: 'Members', palette: 'Command palette', 'editor-two-users': 'Two people editing', 'doc-tasks': 'Tasks linked to a document', 'offline-board': 'A task created while offline', history: 'Version history', trash: 'Trash', notifications: 'Notifications', 'two-factor': 'Setting up two-factor sign-in', 'board-dark': 'Dark theme', 'mobile-dashboard': 'Mobile width' };
const shots = Object.entries(caps).filter(([k]) => fs.existsSync(path.join(shotDir, `${k}.png`)));
const gallery = shots.map(([k, c], i) => `<figure class="shot"><img class="${k.startsWith('mobile') ? 'mob' : ''}" src="data:image/png;base64,${fs.readFileSync(path.join(shotDir, k + '.png')).toString('base64')}"><figcaption>Screenshot ${i + 1}. ${c}</figcaption></figure>`).join('');

const chapters = C.chapters.map((c) => ({ ...c }));
chapters.splice(6, 0, { title: 'Database and data modelling', html: dataHtml });
chapters.splice(8, 0, { title: 'API and communication reference', html: C.apiIntro + purpose + apiHtml + C.wsRef });
for (const c of chapters) if (c.html === '__TESTING__') c.html = C.testingBase(evidence);
const after = (title, ...items) => chapters.splice(chapters.findIndex((c) => c.title === title) + 1, 0, ...items);
chapters.unshift(V.orientation);
chapters.find((c) => c.title === 'Live demonstration guide').html += V.demoExtra;
after('Project introduction and vision', V.product);
after('Frontend deep dive', { title: 'Codebase tour', html: tour });
after('Core engineering logic and decision rationale', V.deepDive);
after('Project summary', V.story, V.cases, { title: 'Interview preparation and portfolio', html: md(read('docs/16-LEARNING-GUIDES/00-INTERVIEW-PREPARATION.md')) + V.interviewExtra });
chapters.push({ title: 'Appendix: complete defect log', html: p('Every defect recorded during the project.') + md(read('docs/14-IMPLEMENTATION-LOG/BUG-FIX-LOG.md')) });
chapters.push({ title: 'Appendix: architecture decision records', html: fs.readdirSync(path.join(ROOT, 'docs/13-ENGINEERING-DECISIONS')).sort().map((f) => { const t = read('docs/13-ENGINEERING-DECISIONS/' + f); return h2(inlineMd(t.split('\n')[0].replace(/^#+ /, ''))) + md(t.split('\n').slice(1).join('\n').replace(/^## /gm, '#### ')); }).join('') });
if (gallery) chapters.splice(chapters.findIndex((c) => c.title === 'Glossary'), 0, { title: 'Screenshots of the running application', html: p('Captured from the running v1.1.0 stack with disposable demo accounts.') + gallery });

const css = `@page{size:A4;margin:18mm 15mm 18mm}body{font:10.4pt/1.5 'Segoe UI',Arial,sans-serif;color:#111827;margin:0}
h1{font-size:20pt;color:#312e81;border-bottom:3px solid #4f46e5;padding-bottom:6px;margin:0 0 12px}h2{font-size:13.5pt;color:#312e81;margin:16px 0 6px;break-after:avoid}h3{font-size:11.5pt;margin:12px 0 4px;break-after:avoid}
.ch{break-before:page}p{margin:0 0 7px}ul,ol{margin:0 0 8px;padding-left:20px}code{font:9pt Consolas,monospace;background:#f3f4f6;padding:0 3px;border-radius:3px;word-break:break-word}
pre{font:8.6pt/1.4 Consolas,monospace;background:#111827;color:#f9fafb;padding:9px 11px;border-radius:6px;white-space:pre-wrap;word-break:break-word;break-inside:avoid}
table{border-collapse:collapse;width:100%;margin:5px 0 10px;font-size:9.2pt}th{background:#eef2ff;text-align:left}th,td{border:1px solid #d1d5db;padding:4px 6px;vertical-align:top}tr{break-inside:avoid}
table.data2{font-size:8.6pt}table.kv td:first-child{width:24%;font-weight:600;background:#f9fafb}table.nohead thead{display:none}table.api,table.data,table.demo{font-size:8.4pt}table.api td:first-child{width:30%}table.data td:first-child{width:17%}table.demo td:first-child{width:7%}
figure{margin:10px 0;break-inside:avoid;text-align:center}figcaption{font-size:9pt;color:#4b5563;margin-top:3px}.shot img{width:100%;border:1px solid #d1d5db;border-radius:6px}.shot img.mob{width:42%}
.note,.interp{border-left:4px solid #4f46e5;background:#eef2ff;padding:7px 10px;margin:8px 0;break-inside:avoid}.interp{border-color:#d97706;background:#fff7ed}
.cover{height:250mm;display:flex;flex-direction:column;justify-content:center}.cover h1{font-size:38pt;border:0}.cover p{font-size:13pt;color:#374151}
.toc td{border:0;border-bottom:1px dotted #9ca3af;font-size:11.5pt;padding:5px 2px}.toc td:last-child{text-align:right;width:40px}`;
const page = (nums) => `<!doctype html><html><head><meta charset="utf-8"><title>SyncLayer v1.1.0 Master Guide</title><style>${css}</style></head><body>
<div class="cover"><h1>SyncLayer</h1><p><b>Version 1.1.0</b></p><p>Master guide: product, engineering, operations, demonstration and interview preparation</p><p>Offline-first, real-time collaborative workspace</p><p>${new Date().toISOString().slice(0, 10)}</p></div>
<div class="ch"><h1>Contents</h1><table class="toc">${chapters.map((c, i) => `<tr><td>${i + 1}. ${c.title}</td><td>${nums[i] ?? ''}</td></tr>`).join('')}</table>
<div class="note"><b>How to read this guide.</b> Statements describe the v1.1.0 source. Orange boxes are engineering interpretation. Proposals appear only under future work.</div></div>
${chapters.map((c, i) => `<div class="ch"><h1>${i + 1}. ${c.title}</h1>${c.html}</div>`).join('')}</body></html>`;

const out = path.join(ROOT, 'docs/17-FINAL-REPORTS/SyncLayer_v1.1.0_Master_Guide.pdf');
const browser = await chromium.launch();
const pg = await browser.newPage();
const render = async (nums) => {
  await pg.setContent(page(nums), { waitUntil: 'load' });
  await pg.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
    headerTemplate: '<div style="font-size:8px;width:100%;padding:0 15mm;color:#6b7280">SyncLayer v1.1.0 · Master guide</div>',
    footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#6b7280">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>' });
};
await render([]);
// second pass: find the physical page on which every chapter heading starts
const py = `import sys,json,re,pypdf
r=pypdf.PdfReader(sys.argv[1]); titles=json.loads(sys.argv[2]); pages=[re.sub(r'\\s+','',p.extract_text()) for p in r.pages]
res=[]; start=2
for i,t in enumerate(titles):
    key=re.sub(r'\\s+','',f'{i+1}.{t}')
    n=next((k for k in range(start,len(pages)) if key in pages[k]),None)
    res.append(None if n is None else n+1)
    start=start if n is None else n+1
blank=[k+1 for k,p in enumerate(pages) if len(p)<90]
print(json.dumps({'nums':res,'pages':len(pages),'thin':blank}))`;
const find = () => JSON.parse(execFileSync('python', ['-c', py, out, JSON.stringify(chapters.map((c) => c.title))], { encoding: 'utf8' }));
const first = find();
await render(first.nums);
const second = find();
if (process.env.PDF_HTML) fs.writeFileSync(process.env.PDF_HTML, page(second.nums)); // for layout review
await browser.close();
console.log(JSON.stringify({ endpoints, models: models.length, screenshots: shots.length, chapters: chapters.length, pages: second.pages, toc: second.nums, stable: JSON.stringify(first.nums) === JSON.stringify(second.nums), thinPages: second.thin, bytes: fs.statSync(out).size }));
