import { writeFileSync } from 'node:fs';
import { OutboxJob, Task, Membership, User } from '../models/index.js';
import { deliverMail, type Mail } from './mailer.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { background } from './runtime.js';
import { notify } from '../modules/services.js';
import { purgeExpiredTrash } from '../modules/trash.js';

const LOCK_MS = 60_000;
const backoffMs = (attempt: number) => Math.min(2 ** attempt * 5_000, 15 * 60_000); // 10s, 20s, 40s ... capped at 15 min

/** Claims one due job atomically (safe with several worker processes), runs it, and records the outcome. Returns false when idle. */
export async function processOne(now = new Date()): Promise<boolean> {
  const job = await OutboxJob.findOneAndUpdate(
    {
      $or: [
        { status: 'pending', runAt: { $lte: now } },
        { status: 'processing', lockedUntil: { $lt: now } },
      ],
    }, // second clause recovers jobs from crashed workers
    { $set: { status: 'processing', lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, new: true },
  );
  if (!job) return false;
  try {
    if (job.type === 'email') await deliverMail(job.payload as Mail);
    job.status = 'done';
    job.doneAt = new Date();
    job.lastError = undefined;
  } catch (e) {
    job.lastError = String((e as Error).message ?? e).slice(0, 500);
    if (job.attempts >= job.maxAttempts) {
      job.status = 'dead';
      logger.error({ job: String(job._id), err: job.lastError }, 'job moved to dead-letter');
    } else {
      job.status = 'pending';
      job.runAt = new Date(Date.now() + backoffMs(job.attempts));
    }
  }
  job.lockedUntil = undefined;
  await job.save();
  return true;
}
export async function drain(max = 100) {
  let n = 0;
  while (n < max && (await processOne())) n++;
  return n;
}

/**
 * Due-date reminders: every open task assigned to someone and due within the window gets ONE notification (+ email if opted in).
 * Idempotent: dedupeKey includes the due date, so re-running (or two workers) never double-notifies; changing the due date re-arms it.
 */
export async function runReminders(now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + config.REMINDER_WINDOW_HOURS * 3600_000);
  const tasks = await Task.find({ status: { $ne: 'done' }, assignee: { $ne: null }, dueDate: { $lte: horizon } })
    .select('title assignee dueDate workspace project')
    .limit(500)
    .lean();
  let sent = 0;
  for (const t of tasks) {
    const overdue = t.dueDate! < now;
    const stamp = t.dueDate!.toISOString();
    if (!(await Membership.exists({ workspace: t.workspace, user: t.assignee! }))) continue;
    const n = await notify({
      user: String(t.assignee),
      workspace: String(t.workspace),
      type: 'reminder',
      title: `${overdue ? 'Overdue' : 'Due soon'}: ${t.title}`,
      link: `/w/${t.workspace}/p/${t.project}`,
      dedupeKey: `reminder:${t._id}:${stamp}:${overdue ? 'o' : 'd'}`,
      pref: 'notifyReminders',
    });
    if (!n) continue;
    sent++;
    const u = await User.findById(t.assignee).select('email prefs').lean();
    if (u?.prefs?.emailNotifications) {
      const { sendMail } = await import('./mailer.js');
      await sendMail(
        {
          to: u.email,
          subject: `${overdue ? 'Overdue' : 'Due soon'}: ${t.title}`,
          text: `${t.title} is ${overdue ? 'overdue' : 'due ' + t.dueDate!.toUTCString()}.\n${config.APP_URL}/w/${t.workspace}/p/${t.project}`,
        },
        `mail:${n._id}`,
      );
    }
  }
  return sent;
}

/** Everything the worker does, once. For hosts without a worker process (called by a scheduled request). */
export async function runJobsOnce() {
  const delivered = await drain();
  const reminders = await runReminders();
  await purgeExpiredTrash();
  return { delivered, reminders };
}

let lastDrain = 0;
let lastPeriodic = 0;
/**
 * Piggybacks the jobs on ordinary traffic where nothing runs between requests: retries every 30 s, reminders and trash
 * purge at the reminder interval. Jobs are claimed atomically, so several instances doing this is harmless.
 */
export function runDueJobs(now = Date.now()) {
  if (now - lastDrain >= 30_000) {
    lastDrain = now;
    background(drain());
  }
  if (now - lastPeriodic >= config.REMINDER_INTERVAL_MS) {
    lastPeriodic = now;
    background(runReminders());
    background(purgeExpiredTrash());
  }
}

let timers: NodeJS.Timeout[] = [];
let busy = false;
/** Liveness signal for the container health check: touched after every successful queue poll (so a hung loop or lost DB turns the worker unhealthy). */
function beat() {
  const f = process.env.WORKER_HEARTBEAT_FILE;
  if (f) writeFileSync(f, String(Date.now()));
}
export function kick() {
  if (busy) return;
  busy = true;
  drain()
    .then(beat)
    .catch((e) => logger.error({ err: e }, 'drain failed'))
    .finally(() => {
      busy = false;
    });
}
export function startWorker() {
  if (timers.length) return;
  const periodic = () => {
    runReminders().catch((e) => logger.error({ err: e }, 'reminders failed'));
    purgeExpiredTrash().catch((e) => logger.error({ err: e }, 'trash purge failed'));
  };
  timers = [setInterval(kick, 2_000), setInterval(periodic, config.REMINDER_INTERVAL_MS)];
  periodic();
  logger.info('background worker started (outbox + reminders)');
}
export function stopWorker() {
  timers.forEach(clearInterval);
  timers = [];
}
