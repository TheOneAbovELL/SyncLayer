import { describe, it, expect } from 'vitest';
import { can, roleAtLeast } from '@synclayer/shared';
import { wouldCreateCycle, nextDueDate } from '../src/modules/tasks.domain.js';
import { loadConfig } from '../src/core/config.js';
import { hashPassword, verifyPassword } from '../src/core/security.js';

describe('permissions', () => {
  it('orders roles', () => { expect(roleAtLeast('admin', 'manager')).toBe(true); expect(roleAtLeast('guest', 'member')).toBe(false); });
  it('guests are read-only', () => { expect(can('guest', 'content.read')).toBe(true); expect(can('guest', 'task.write')).toBe(false); expect(can('guest', 'doc.write')).toBe(false); });
  it('only managers+ create projects', () => { expect(can('member', 'project.create')).toBe(false); expect(can('manager', 'project.create')).toBe(true); });
});
describe('dependency cycles', () => {
  const g = new Map([['a', ['b']], ['b', ['c']], ['c', []]]);
  it('detects direct, self and transitive cycles', () => {
    expect(wouldCreateCycle(g, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(g, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(g, 'b', 'a')).toBe(true);
  });
  it('allows acyclic edges', () => { expect(wouldCreateCycle(g, 'a', 'c')).toBe(false); expect(wouldCreateCycle(new Map(), 'x', 'y')).toBe(false); });
});
describe('recurrence', () => { it('advances', () => { expect(nextDueDate(new Date('2025-01-31T00:00:00Z'), 'daily').toISOString()).toBe('2025-02-01T00:00:00.000Z'); expect(nextDueDate(new Date('2025-01-01T00:00:00Z'), 'weekly').getUTCDate()).toBe(8); }); });
describe('config', () => { it('fails clearly when production config is missing', () => { expect(() => loadConfig({ NODE_ENV: 'production' } as never)).toThrow(/MONGODB_URI/); }); });
describe('password hashing', () => { it('uses argon2id and verifies', async () => { const h = await hashPassword('s3cret-pass-phrase'); expect(h.startsWith('$argon2id$')).toBe(true); expect(await verifyPassword(h, 's3cret-pass-phrase')).toBe(true); expect(await verifyPassword(h, 'nope')).toBe(false); }); });
