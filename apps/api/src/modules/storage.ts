import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { S3Client } from '@aws-sdk/client-s3';
import { config } from '../core/config.js';

/** Blob storage. Keys are server-generated random hex; metadata and authorization live in MongoDB (FileRec), never in the store. */
export interface Storage {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  /** Throws BlobMissingError when the object does not exist. */
  get(key: string): Promise<Buffer>;
  del(key: string): Promise<void>;
}
export class BlobMissingError extends Error {
  constructor(key: string) {
    super(`blob ${key.slice(0, 8)}... is missing from storage`);
    this.name = 'BlobMissingError';
  }
}

class LocalStorage implements Storage {
  private root = path.resolve(config.UPLOAD_DIR);
  // Keys are server-generated hex; still verify resolved path stays inside root (defence against traversal).
  private p(key: string) {
    const f = path.resolve(this.root, key);
    if (!f.startsWith(this.root + path.sep)) throw new Error('bad key');
    return f;
  }
  async put(key: string, data: Buffer) {
    await fs.mkdir(this.root, { recursive: true });
    await fs.writeFile(this.p(key), data, { mode: 0o600 });
  }
  async get(key: string) {
    try {
      return await fs.readFile(this.p(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new BlobMissingError(key);
      throw e;
    }
  }
  async del(key: string) {
    await fs.rm(this.p(key), { force: true });
  }
}

/** File bytes in MongoDB, for hosts without a disk. Each file is one record, so it suits the small limit used there. */
class MongoStorage implements Storage {
  private col() {
    return mongoose.connection.db!.collection<{ _id: string; data: { buffer: Uint8Array }; mime: string }>('blobs');
  }
  async put(key: string, data: Buffer, mime: string) {
    await this.col().replaceOne({ _id: key }, { data: new mongoose.mongo.Binary(data), mime }, { upsert: true });
  }
  async get(key: string) {
    const found = await this.col().findOne({ _id: key });
    if (!found) throw new BlobMissingError(key);
    return Buffer.from(found.data.buffer);
  }
  async del(key: string) {
    await this.col().deleteOne({ _id: key });
  }
}

/** S3-compatible adapter (AWS S3, MinIO, R2). Verified against a local S3-compatible server (RustFS) by test/storage.test.ts (see docs/15-OPERATIONS). */
class S3Storage implements Storage {
  private client?: S3Client;
  private bucket = config.S3_BUCKET ?? '';
  private sdk = import('@aws-sdk/client-s3');
  private async c() {
    if (!this.client) {
      const { S3Client } = await this.sdk;
      const credentials = config.S3_ACCESS_KEY_ID ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY ?? '' } : undefined;
      this.client = new S3Client({ region: config.S3_REGION, endpoint: config.S3_ENDPOINT, forcePathStyle: config.S3_FORCE_PATH_STYLE === 'true', credentials });
    }
    return this.client;
  }
  async put(key: string, data: Buffer, mime: string) {
    const { PutObjectCommand } = await this.sdk;
    await (await this.c()).send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: mime }));
  }
  async get(key: string) {
    const { GetObjectCommand } = await this.sdk;
    try {
      const r = await (await this.c()).send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) throw new BlobMissingError(key);
      throw e;
    }
  }
  async del(key: string) {
    const { DeleteObjectCommand } = await this.sdk;
    await (await this.c()).send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
export const createStorage = (driver: typeof config.STORAGE_DRIVER): Storage => (driver === 's3' ? new S3Storage() : driver === 'mongo' ? new MongoStorage() : new LocalStorage());
export const storage: Storage = createStorage(config.STORAGE_DRIVER);
export const newKey = () => crypto.randomBytes(24).toString('hex');
