// Vercel build: one bundled server file for api/server.mjs, then the static web application.
// The shared workspace package is TypeScript source, which Node cannot load at run time, so it is bundled in;
// real dependencies stay external and Vercel traces them from node_modules.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'apps/api');
const { build } = createRequire(path.join(api, 'package.json'))('esbuild');
const deps = Object.keys(JSON.parse(readFileSync(path.join(api, 'package.json'), 'utf8')).dependencies);

await build({
  entryPoints: [path.join(api, 'src/vercel.ts')],
  outfile: path.join(api, 'dist/vercel/server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: deps.filter((d) => d !== '@synclayer/shared').flatMap((d) => [d, `${d}/*`]),
  plugins: [
    {
      // the in-memory development database is never used in production and must not be shipped
      name: 'no-dev-database',
      setup(b) {
        b.onResolve({ filter: /^mongodb-memory-server$/ }, () => ({ path: 'stub', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const MongoMemoryReplSet = undefined;' }));
      },
    },
  ],
  logLevel: 'info',
});

execSync('npm run build -w @synclayer/web', { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_MAX_UPLOAD_MB: '4' } });
