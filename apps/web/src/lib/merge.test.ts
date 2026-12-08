import { describe, it, expect } from 'vitest';
import { mergeChange, sameValue } from './merge';

const base = { title: 'A', status: 'todo', priority: 'low', dueDate: '2030-01-05T00:00:00.000Z', labels: ['x'], position: 1 };

describe('offline task merge', () => {
  it('applies my change when nobody else touched that field', () => {
    const r = mergeChange(base, { title: 'Mine' }, { ...base, priority: 'high' });
    expect(r).toEqual({ apply: { title: 'Mine' }, conflicts: [] });
  });
  it('keeps their value and reports a conflict when both changed the same field', () => {
    const r = mergeChange(base, { status: 'done' }, { ...base, status: 'review' });
    expect(r.apply).toEqual({});
    expect(r.conflicts).toEqual([{ field: 'status', mine: 'done', theirs: 'review' }]);
  });
  it('is idempotent: replaying an already applied change does nothing', () => {
    expect(mergeChange(base, { title: 'Mine' }, { ...base, title: 'Mine' })).toEqual({ apply: {}, conflicts: [] });
  });
  it('merges independent fields of one change separately', () => {
    const r = mergeChange(base, { title: 'T2', priority: 'urgent' }, { ...base, priority: 'medium' });
    expect(r.apply).toEqual({ title: 'T2' });
    expect(r.conflicts.map((c) => c.field)).toEqual(['priority']);
  });
  it('compares dates by day, empty values as null, arrays by content, and lets card order be last-write-wins', () => {
    expect(sameValue('dueDate', '2030-01-05', '2030-01-05T00:00:00.000Z')).toBe(true);
    expect(sameValue('assignee', null, undefined)).toBe(true);
    expect(sameValue('labels', ['x'], ['x'])).toBe(true);
    expect(mergeChange(base, { position: 9 }, { ...base, position: 4 }).apply).toEqual({ position: 9 });
  });
});
