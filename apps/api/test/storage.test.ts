import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Ctx, U } from './helpers.js';

// Runs only against a real S3-compatible endpoint (RustFS from `docker-compose.s3.yml`, published on 127.0.0.1:9000):
//   S3_TEST_ENDPOINT=http://127.0.0.1:9000 S3_TEST_BUCKET=synclayer AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... npx vitest run test/storage.test.ts
const ENDPOINT = process.env.S3_TEST_ENDPOINT;
const BUCKET = process.env.S3_TEST_BUCKET ?? 'synclayer';
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(256, 7)]);

// Local-disk driver (default). Skipped when this file is pointed at S3, because the driver is fixed per process.
describe.runIf(!ENDPOINT)('local storage driver', () => {
  let c: Ctx, owner: U, wid: string;
  beforeAll(async () => {
    const h = await import('./helpers.js');
    c = await h.boot();
    owner = await h.signup(c.app, 'Owner');
    wid = (await request(c.app).post('/api/v1/workspaces').set(owner.auth).send({ name: 'Disk Co' })).body.workspace._id;
  });
  afterAll(async () => {
    await c?.stop();
  });
  it('a metadata record whose blob was lost yields 404, not a server error', async () => {
    const up = await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(owner.auth).attach('file', PNG, 'lost.png');
    expect(up.status).toBe(201);
    const { FileRec } = await import('../src/models/index.js');
    const { config } = await import('../src/core/config.js');
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    await fs.rm(path.resolve(config.UPLOAD_DIR, (await FileRec.findById(up.body.file.id))!.storageKey));
    const r = await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(owner.auth);
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('not_found');
  });
});

describe.runIf(!!ENDPOINT)('S3 storage driver against a real S3-compatible service', () => {
  let c: Ctx, owner: U, outsider: U, wid: string, task: string;
  let s3: import('@aws-sdk/client-s3').S3Client, S3: typeof import('@aws-sdk/client-s3');
  beforeAll(async () => {
    // The driver is selected when the config module loads, so set the environment before importing the app.
    Object.assign(process.env, { STORAGE_DRIVER: 's3', S3_ENDPOINT: ENDPOINT, S3_BUCKET: BUCKET, S3_REGION: 'us-east-1' });
    const h = await import('./helpers.js');
    S3 = await import('@aws-sdk/client-s3');
    s3 = new S3.S3Client({ region: 'us-east-1', endpoint: ENDPOINT, forcePathStyle: true });
    c = await h.boot();
    [owner, outsider] = [await h.signup(c.app, 'Owner'), await h.signup(c.app, 'Outsider')];
    wid = (await request(c.app).post('/api/v1/workspaces').set(owner.auth).send({ name: 'S3 Co' })).body.workspace._id;
    const pid = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects`).set(owner.auth).send({ name: 'P' })).body.project._id;
    task = (await request(c.app).post(`/api/v1/workspaces/${wid}/projects/${pid}/tasks`).set(owner.auth).send({ title: 'T' })).body.task._id;
  });
  afterAll(async () => {
    await c?.stop();
  });

  it('stores uploads as private objects, serves them only to authorized users, and deletes the object and quota on delete', async () => {
    const up = await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(owner.auth).field('targetType', 'task').field('targetId', task).attach('file', PNG, 'pic.png');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const { FileRec, Workspace } = await import('../src/models/index.js');
    const rec = await FileRec.findById(up.body.file.id);
    // The object really is in the bucket, with the declared content type (independent client, not the app's adapter)
    const head = await s3.send(new S3.HeadObjectCommand({ Bucket: BUCKET, Key: rec!.storageKey }));
    expect(head.ContentType).toBe('image/png');
    expect(head.ContentLength).toBe(PNG.length);
    expect((await Workspace.findById(wid))!.storageUsed).toBe(PNG.length);

    const dl = await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(owner.auth).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(outsider.auth)).status).toBe(404);

    expect((await request(c.app).delete(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(owner.auth)).status).toBe(204);
    await expect(s3.send(new S3.HeadObjectCommand({ Bucket: BUCKET, Key: rec!.storageKey }))).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
    expect((await Workspace.findById(wid))!.storageUsed).toBe(0);
  });

  it('a metadata record whose object is missing yields 404, not a server error', async () => {
    const up = await request(c.app).post(`/api/v1/workspaces/${wid}/files`).set(owner.auth).field('targetType', 'task').field('targetId', task).attach('file', PNG, 'gone.png');
    const { FileRec } = await import('../src/models/index.js');
    const rec = await FileRec.findById(up.body.file.id);
    await s3.send(new S3.DeleteObjectCommand({ Bucket: BUCKET, Key: rec!.storageKey })); // simulate out-of-band loss
    expect((await request(c.app).get(`/api/v1/workspaces/${wid}/files/${up.body.file.id}`).set(owner.auth)).status).toBe(404);
  });
});
