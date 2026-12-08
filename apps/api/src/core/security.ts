import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

// Argon2id (algorithm 2) with OWASP-recommended-ish parameters.
const ARGON = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (p: string) => hash(p, ARGON as never);
export const verifyPassword = (h: string, p: string) => verify(h, p).catch(() => false);

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export const ACCESS_TTL_S = 15 * 60;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
export const signAccess = (userId: string) => jwt.sign({ sub: userId }, config.jwtAccess, { expiresIn: ACCESS_TTL_S, algorithm: 'HS256' });
export function verifyAccess(token: string): string | null {
  try {
    return (jwt.verify(token, config.jwtAccess, { algorithms: ['HS256'] }) as { sub: string }).sub;
  } catch {
    return null;
  }
}
