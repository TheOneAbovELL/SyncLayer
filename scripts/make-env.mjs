#!/usr/bin/env node
// Creates a local .env from .env.example with freshly generated random secrets. Never prints secrets.
// If .env already exists, existing values are left untouched; only keys that are missing (e.g. added in a newer version) are appended.
import { existsSync, readFileSync, writeFileSync, appendFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
const target = new URL('../.env', import.meta.url),
  example = new URL('../.env.example', import.meta.url);
const GENERATED = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'COOKIE_SECRET', 'MINIO_ROOT_PASSWORD'];
const secret = () => randomBytes(32).toString('hex');
const tpl = readFileSync(example, 'utf8');

if (!existsSync(target)) {
  let text = tpl;
  for (const k of GENERATED) text = text.replace(new RegExp(`^${k}=$`, 'm'), `${k}=${secret()}`);
  writeFileSync(target, text, { mode: 0o600 });
  try {
    chmodSync(target, 0o600);
  } catch {
    /* windows */
  }
  console.log('.env created with generated secrets (untracked).');
} else {
  const have = new Set(readFileSync(target, 'utf8').split(/\r?\n/).map((l) => l.split('=')[0].trim()));
  const added = [];
  for (const line of tpl.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m || have.has(m[1])) continue;
    added.push(`${m[1]}=${GENERATED.includes(m[1]) && !m[2] ? secret() : m[2]}`);
  }
  if (added.length) appendFileSync(target, `\n# added by make-env.mjs\n${added.join('\n')}\n`);
  console.log(added.length ? `.env existed: appended ${added.length} missing key(s): ${added.map((a) => a.split('=')[0]).join(', ')}` : '.env already complete: left untouched.');
}
