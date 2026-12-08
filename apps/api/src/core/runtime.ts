// Where the server runs. On Vercel there is no always-running process: an instance may be suspended as soon as it has
// no request or socket open, so work that continues after a response has to be announced with waitUntil.
import { waitUntil } from '@vercel/functions';
import { logger } from './logger.js';

export const serverless = !!process.env.VERCEL;

/** Runs work that nobody awaits (job delivery, event publishing) without letting the platform freeze it half way. */
export function background(work: Promise<unknown>): void {
  const p = work.catch((e) => logger.error({ err: e }, 'background work failed'));
  if (serverless) waitUntil(p);
}
