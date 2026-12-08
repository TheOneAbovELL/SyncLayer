import { z } from 'zod';
import crypto from 'node:crypto';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1), // reverse proxies in front; decides whose address rate limits apply to
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  COOKIE_SECRET: z.string().optional(),
  STORAGE_DRIVER: z.enum(['local', 's3', 'mongo']).default('local'), // mongo = file bytes in the database (small files, no extra service)
  UPLOAD_DIR: z.string().default('uploads'),
  // S3-compatible storage (AWS S3, MinIO, R2). Credentials come from the standard AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY variables.
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ENDPOINT: z.string().optional(), // omit for AWS; set for MinIO/R2
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true'),
  S3_ACCESS_KEY_ID: z.string().optional(), // for hosts that reserve the AWS_* names; otherwise the AWS variables are used
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(), // enables GET /api/cron/jobs for hosts without an always-running worker
  MAX_UPLOAD_BYTES: z.coerce.number().default(10 * 1024 * 1024),
  WORKSPACE_QUOTA_BYTES: z.coerce.number().default(500 * 1024 * 1024),
  MAIL_DRIVER: z.enum(['mock', 'smtp']).default('mock'),
  MAIL_FROM: z.string().default('SyncLayer <no-reply@synclayer.local>'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'), // true = implicit TLS (port 465)
  APP_URL: z.string().default('http://localhost:5173'), // used in email links
  WORKER_ENABLED: z.enum(['true', 'false']).default('true'), // run the job loop inside the API process
  REMINDER_WINDOW_HOURS: z.coerce.number().default(24),
  REMINDER_INTERVAL_MS: z.coerce.number().default(5 * 60_000),
  LOG_LEVEL: z.string().default('info'),
  // Grace window for concurrent refreshes with the same (just-rotated) token, e.g. two tabs. After it, reuse = theft signal.
  AUTH_CACHE_TTL_MS: z.coerce.number().default(5000), // 0 disables the in-process auth/membership cache
  API_RATE_LIMIT: z.coerce.number().default(600), // requests per IP per minute across /api
  AUTH_RATE_LIMIT: z.coerce.number().default(30), // credential attempts per IP per 15 min
  REFRESH_REUSE_LEEWAY_MS: z.coerce.number().default(10_000),
});

export type Config = z.infer<typeof schema> & { jwtAccess: string; jwtRefresh: string };

const MB = 1024 * 1024;
/** Vercel rejects request bodies over 4.5 MB, keeps no files on disk, and tells the app its own public address. */
function vercelDefaults(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  const url = host ? `https://${host}` : undefined;
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  return {
    STORAGE_DRIVER: 'mongo',
    MAIL_DRIVER: env.SMTP_HOST ? 'smtp' : 'mock',
    APP_URL: url,
    CORS_ORIGIN: url,
    MAX_UPLOAD_BYTES: String(4 * MB),
    WORKSPACE_QUOTA_BYTES: String(50 * MB),
    ...set,
    NODE_ENV: 'production',
  };
}

export function loadConfig(input: NodeJS.ProcessEnv = process.env): Config {
  const env = input.VERCEL ? vercelDefaults(input) : input;
  const c = schema.parse(env);
  if (env.VERCEL) {
    if (!/^rediss?:\/\//.test(c.REDIS_URL ?? '')) throw new Error('On Vercel REDIS_URL is required and must start with redis:// or rediss:// (not the https REST address)');
    if (c.STORAGE_DRIVER === 'local') throw new Error('On Vercel files cannot be kept on disk: use STORAGE_DRIVER=mongo or s3');
    if (c.MAX_UPLOAD_BYTES > 4 * MB) throw new Error('On Vercel MAX_UPLOAD_BYTES cannot exceed 4194304');
  }
  const prod = c.NODE_ENV === 'production';
  if (c.STORAGE_DRIVER === 's3' && !c.S3_BUCKET) throw new Error('STORAGE_DRIVER=s3 requires S3_BUCKET');
  if (prod) {
    const missing = ['MONGODB_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'].filter((k) => !env[k]);
    if (c.MAIL_DRIVER === 'smtp' && !env.SMTP_HOST) missing.push('SMTP_HOST');
    if (missing.length) throw new Error(`Missing required production config: ${missing.join(', ')}`);
  }
  // Outside production, ephemeral secrets are generated per process (sessions reset on restart).
  const eph = () => crypto.randomBytes(32).toString('hex');
  return { ...c, jwtAccess: c.JWT_ACCESS_SECRET || eph(), jwtRefresh: c.JWT_REFRESH_SECRET || eph() };
}
export const config = loadConfig();
