import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.js';
import { logger } from './logger.js';
import { background, serverless } from './runtime.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Mock driver: keeps the last 200 messages in memory (dev endpoint / tests). Never logs bodies (they contain tokens). */
export const outbox: Mail[] = [];

let transport: Transporter | undefined;
function smtp(): Transporter {
  transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE === 'true',
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
  });
  return transport;
}

/** Actual delivery. Called by the worker (never inline in a request) so SMTP outages cannot fail or slow API calls. */
export async function deliverMail(m: Mail): Promise<void> {
  if (!m || typeof m.to !== 'string' || !m.to.includes('@') || typeof m.subject !== 'string') throw new Error('invalid mail payload'); // poison messages must dead-letter, not crash the worker
  if (config.MAIL_DRIVER === 'smtp') {
    await smtp().sendMail({ from: config.MAIL_FROM, to: m.to, subject: m.subject, text: m.text });
  } else {
    outbox.push(m);
    if (outbox.length > 200) outbox.shift();
  }
  logger.info({ to: m.to, subject: m.subject, driver: config.MAIL_DRIVER }, 'mail delivered');
}

/** Durable enqueue (OutboxJob). Imported lazily to keep this module free of model/db import cycles. */
export async function sendMail(m: Mail, dedupeKey?: string): Promise<void> {
  const { OutboxJob } = await import('../models/index.js');
  try {
    await OutboxJob.create({ type: 'email', payload: m, dedupeKey });
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
  }
  if (config.NODE_ENV === 'test') (await import('./worker.js')).kick();
  // no worker process on Vercel: deliver right after this response
  else if (serverless) background((await import('./worker.js')).drain());
}
