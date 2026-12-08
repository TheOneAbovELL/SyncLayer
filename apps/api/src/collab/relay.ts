// Keeps the copies of one open document on different server instances identical. Each instance publishes the changes its
// own sockets send; the others apply them. Yjs updates commute and repeat safely, so ordering and duplicates do not matter.
// MongoDB stays the durable record: the instance that received an update is the one that stores it.
import { randomBytes } from 'node:crypto';
import { Redis } from 'ioredis';
import { logger } from '../core/logger.js';

export const RELAY = { update: 0, awareness: 1, who: 2, close: 3 } as const;
export type RelayKind = (typeof RELAY)[keyof typeof RELAY];

const ID_BYTES = 8;
const PREFIX = 'synclayer:doc:';
const WAIT_MS = 2_000;

export interface Relay {
  /** Resolves once messages for the document are arriving (or after a short wait if Redis is unreachable). */
  join(docId: string): Promise<void>;
  leave(docId: string): void;
  publish(docId: string, kind: RelayKind, payload?: Uint8Array): Promise<void>;
  stop(): void;
}

export interface RelayHandlers {
  message(docId: string, kind: RelayKind, payload: Uint8Array): void;
  /** The subscription was interrupted: messages may have been missed. */
  resumed(): void;
}

const none: Relay = { join: async () => {}, leave: () => {}, publish: async () => {}, stop: () => {} };

/** Without Redis there is a single instance and nothing to relay. */
export function createRelay(redisUrl: string | undefined, on: RelayHandlers): Relay {
  if (!redisUrl) return none;
  const me = randomBytes(ID_BYTES);
  let pub: Redis | undefined;
  let sub: Redis | undefined;
  const connect = () => {
    if (pub) return;
    pub = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    sub = new Redis(redisUrl, { maxRetriesPerRequest: null });
    pub.on('error', () => undefined);
    sub.on('error', () => undefined);
    let ready = 0;
    sub.on('ready', () => {
      if (ready++) on.resumed(); // ioredis restores the subscriptions itself
    });
    sub.on('messageBuffer', (channel: Buffer, raw: Buffer) => {
      if (raw.length <= ID_BYTES || raw.subarray(0, ID_BYTES).equals(me)) return; // our own publication
      try {
        on.message(channel.toString().slice(PREFIX.length), raw[ID_BYTES] as RelayKind, new Uint8Array(raw.subarray(ID_BYTES + 1)));
      } catch (e) {
        logger.warn({ err: e }, 'bad relay message');
      }
    });
  };
  const failed = (what: string) => (e: unknown) => logger.warn({ err: (e as Error).message }, `document relay: ${what} failed`);
  return {
    async join(docId) {
      connect();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        sub!.subscribe(PREFIX + docId).then(() => undefined, failed('subscribe')),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
    },
    leave(docId) {
      sub?.unsubscribe(PREFIX + docId).catch(failed('unsubscribe'));
    },
    async publish(docId, kind, payload = new Uint8Array()) {
      connect();
      await pub!.publish(PREFIX + docId, Buffer.concat([me, Buffer.from([kind]), payload])).then(() => undefined, failed('publish'));
    },
    stop() {
      pub?.disconnect();
      sub?.disconnect();
      pub = sub = undefined;
    },
  };
}
