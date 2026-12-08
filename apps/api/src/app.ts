import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import rateLimit from 'express-rate-limit';
import { config } from './core/config.js';
import { logger } from './core/logger.js';
import { errorHandler } from './core/http.js';
import { HttpError } from './core/errors.js';
import { metrics, renderMetrics } from './core/metrics.js';
import { outbox } from './core/mailer.js';
import { drain, runJobsOnce } from './core/worker.js';
import { limiterStore } from './core/ratelimit.js';
import { authRouter, userRouter } from './modules/auth.js';
import { workspaceRouter, invitationRouter } from './modules/workspaces.js';
import { projectRouter } from './modules/projects.js';
import { taskRouter } from './modules/tasks.js';
import { documentRouter } from './modules/documents.js';
import { commentRouter } from './modules/comments.js';
import { notificationRouter } from './modules/notifications.js';
import { fileRouter } from './modules/files.js';
import { searchRouter } from './modules/search.js';
import { dashboardRouter } from './modules/dashboard.js';
import { trashRouter } from './modules/trash.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use((req, res, next) => {
    const rid = (req.headers['x-request-id'] as string) || crypto.randomUUID();
    req.id = rid;
    res.setHeader('x-request-id', rid);
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => String((req as { id?: unknown }).id ?? ''),
      autoLogging: config.NODE_ENV !== 'test',
      serializers: { req: (r) => ({ id: r.id, method: r.method, url: String(r.url).split('?')[0] }) },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN.split(','), credentials: true }));
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    const t = process.hrtime.bigint();
    metrics.requests++;
    res.on('finish', () => {
      metrics.latencyMsSum += Number(process.hrtime.bigint() - t) / 1e6;
      if (res.statusCode >= 500) metrics.errors5xx++;
    });
    next();
  });

  app.get('/healthz', (_q, r) => {
    r.json({ status: 'ok' });
  });
  app.get('/readyz', (_q, r) => {
    const ok = mongoose.connection.readyState === 1;
    r.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'not-ready', db: ok });
  });
  app.get('/metrics', (_q, r) => {
    r.type('text/plain').send(renderMetrics());
  });

  // Global API limiter (per IP); stricter limits live on credential endpoints.
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: config.NODE_ENV === 'test' ? 100000 : config.API_RATE_LIMIT,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_q, _r, next) => next(new HttpError(429, 'rate_limited', 'Too many requests')),
      ...limiterStore('api'),
    }),
  );

  // Scheduled jobs for hosts without a worker process. Vercel Cron sends the secret as a bearer token.
  app.get('/api/cron/jobs', async (req, res, next) => {
    const expected = Buffer.from(`Bearer ${config.CRON_SECRET}`);
    const given = Buffer.from(req.headers.authorization ?? '');
    if (!config.CRON_SECRET || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return next(new HttpError(404, 'not_found', 'Route not found'));
    try {
      res.json(await runJobsOnce());
    } catch (e) {
      next(e);
    }
  });

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/users', userRouter);
  v1.use('/invitations', invitationRouter);
  v1.use('/notifications', notificationRouter);
  v1.use('/workspaces', workspaceRouter);
  v1.use('/workspaces/:workspaceId/projects', projectRouter);
  v1.use('/workspaces/:workspaceId/documents', documentRouter);
  v1.use('/workspaces/:workspaceId/comments', commentRouter);
  v1.use('/workspaces/:workspaceId/files', fileRouter);
  v1.use('/workspaces/:workspaceId/search', searchRouter);
  v1.use('/workspaces/:workspaceId/dashboard', dashboardRouter);
  v1.use('/workspaces/:workspaceId/trash', trashRouter);
  v1.use('/workspaces/:workspaceId', taskRouter);
  if (config.NODE_ENV !== 'production')
    v1.get('/dev/mail', async (_q, r) => {
      await drain();
      r.json({ mail: outbox.slice(-20) });
    });
  app.use('/api/v1', v1);

  app.use((_q, _r, next) => next(new HttpError(404, 'not_found', 'Route not found')));
  app.use(errorHandler);
  return app;
}
