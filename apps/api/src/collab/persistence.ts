import * as Y from 'yjs';
import mongoose from 'mongoose';
import { Doc, DocUpdate, DocSnapshot } from '../models/index.js';
import { logger } from '../core/logger.js';

export const FRAGMENT = 'default'; // TipTap Collaboration's default Y.XmlFragment name
const COMPACT_AFTER = 200; // update rows before compaction
const AUTO_SNAPSHOT_EVERY = 500; // updates between automatic snapshots
const MAX_AUTO_SNAPSHOTS = 30; // retention for kind=auto

export async function loadState(docId: string): Promise<Y.Doc> {
  const ydoc = new Y.Doc();
  const rows = await DocUpdate.find({ doc: docId }).sort({ createdAt: 1, _id: 1 }).select('update').lean();
  ydoc.transact(() => {
    for (const r of rows) Y.applyUpdate(ydoc, bin(r.update));
  }, 'load');
  return ydoc;
}

export function plainText(ydoc: Y.Doc): string {
  return ydoc
    .getXmlFragment(FRAGMENT)
    .toString()
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100_000);
}

/** Append one update. Yjs updates are commutative + idempotent, so ordering and duplicate inserts are harmless. */
export async function appendUpdate(docId: string, update: Uint8Array, userId?: string): Promise<void> {
  await DocUpdate.create({ doc: docId, update: Buffer.from(update) });
  const d = await Doc.findByIdAndUpdate(docId, { $inc: { updateCount: 1 }, ...(userId ? { lastEditedBy: userId } : {}) }, { new: true }).select('updateCount');
  if (!d) return;
  if (d.updateCount % AUTO_SNAPSHOT_EVERY === 0) await snapshot(docId, 'auto', userId).catch((e) => logger.error({ err: e }, 'auto snapshot failed'));
  if (d.updateCount % COMPACT_AFTER === 0) await compact(docId).catch((e) => logger.error({ err: e }, 'compaction failed'));
}

/** Merge all current rows into one. Only rows read here are deleted, so concurrent appends are never lost. */
export async function compact(docId: string): Promise<number> {
  const rows = await DocUpdate.find({ doc: docId }).sort({ createdAt: 1, _id: 1 }).select('update').lean();
  if (rows.length < 2) return 0;
  const merged = Y.mergeUpdates(rows.map((r) => bin(r.update)));
  const ids = rows.map((r) => r._id);
  const s = await mongoose.startSession();
  try {
    await s.withTransaction(async () => {
      await DocUpdate.create([{ doc: docId, update: Buffer.from(merged) }], { session: s });
      await DocUpdate.deleteMany({ _id: { $in: ids } }, { session: s });
    });
  } finally {
    await s.endSession();
  }
  return rows.length;
}

export async function snapshot(docId: string, kind: 'auto' | 'manual' | 'pre-restore', author?: string, label?: string) {
  const ydoc = await loadState(docId);
  const snap = await DocSnapshot.create({ doc: docId, state: Buffer.from(Y.encodeStateAsUpdate(ydoc)), text: plainText(ydoc), kind, author, label });
  if (kind === 'auto') {
    // bounded retention
    const old = await DocSnapshot.find({ doc: docId, kind: 'auto' }).sort({ createdAt: -1 }).skip(MAX_AUTO_SNAPSHOTS).select('_id');
    if (old.length) await DocSnapshot.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  ydoc.destroy();
  return snap;
}

/** Copy the snapshot's content into `live` as ordinary CRDT operations (a *new* state, not a rewind), so
 *  connected editors converge on it instead of diverging. Returns after the live doc has been changed. */
export function applySnapshotTo(live: Y.Doc, state: Uint8Array): void {
  const old = new Y.Doc();
  Y.applyUpdate(old, state);
  const src = old.getXmlFragment(FRAGMENT);
  live.transact(() => {
    const dst = live.getXmlFragment(FRAGMENT);
    if (dst.length) dst.delete(0, dst.length);
    dst.insert(
      0,
      src.toArray().map((n) => (n as Y.XmlElement).clone()),
    );
  }, 'restore');
  old.destroy();
}

/** Mongo returns Buffer fields as bson Binary (lean) or Buffer; normalise to Uint8Array. */
export function bin(b: unknown): Uint8Array {
  if (b instanceof Uint8Array) return new Uint8Array(b);
  return new Uint8Array((b as { buffer: Uint8Array }).buffer);
}
