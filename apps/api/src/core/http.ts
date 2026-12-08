import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { Types } from 'mongoose';
import { HttpError, badRequest, forbidden, notFound, unauthorized } from './errors.js';
import { verifyAccess } from './security.js';
import { cached, userKey, memberKey } from './authcache.js';
import { Membership, User } from '../models/index.js';
import { can, type Action, type WorkspaceRole } from '@synclayer/shared';

export interface AuthedRequest extends Request {
  userId: string;
  membership?: { role: WorkspaceRole; workspace: string };
}

export const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req as AuthedRequest, res).catch(next);
  };

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw badRequest('Validation failed', r.error.flatten());
  return r.data;
}

export const asObjectId = (v: unknown, name = 'id'): string => {
  if (typeof v !== 'string' || !Types.ObjectId.isValid(v) || String(new Types.ObjectId(v)) !== v) throw badRequest(`Invalid ${name}`);
  return v;
};

/** Reads the bearer token (header) – cookies are only used for the refresh token, so API calls are not CSRF-able. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  (async () => {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    const uid = token ? verifyAccess(token) : null;
    if (!uid) throw unauthorized();
    const u = await cached(userKey(uid), () => User.findById(uid).select('active').lean());
    if (!u || !u.active) throw unauthorized();
    (req as AuthedRequest).userId = uid;
  })().then(() => next(), next);
};

/** Tenant gate: user must be a member of :workspaceId and hold the permission. Every query below is also workspace-scoped. */
export const requireWorkspace =
  (action: Action = 'content.read'): RequestHandler =>
  (req, _res, next) => {
    (async () => {
      const r = req as AuthedRequest;
      const wid = asObjectId(req.params.workspaceId, 'workspaceId');
      const m = await cached(memberKey(wid, r.userId), () => Membership.findOne({ workspace: wid, user: r.userId }).select('role').lean());
      if (!m) throw notFound('Workspace not found'); // do not reveal existence
      if (!can(m.role, action)) throw forbidden('Insufficient role');
      r.membership = { role: m.role, workspace: wid };
    })().then(() => next(), next);
  };

export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
  if (err instanceof ZodError) return res.status(400).json({ error: { code: 'bad_request', message: 'Validation failed', details: err.flatten(), requestId: req.id } });
  const e = err as { type?: string; status?: number };
  if ((err as { name?: string }).name === 'BlobMissingError') {
    req.log?.warn({ err }, 'file metadata points at a missing blob');
    return res.status(404).json({ error: { code: 'not_found', message: 'File content is no longer available', requestId: req.id } });
  }
  if ((err as { name?: string }).name === 'MulterError') {
    const code = (err as { code?: string }).code;
    const big = code === 'LIMIT_FILE_SIZE';
    return res.status(big ? 413 : 400).json({ error: { code: big ? 'too_large' : 'bad_request', message: big ? 'File too large' : 'Invalid upload' } });
  }
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'Payload too large' } });
  req.log?.error({ err }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal', message: 'Internal server error', requestId: req.id } });
};
