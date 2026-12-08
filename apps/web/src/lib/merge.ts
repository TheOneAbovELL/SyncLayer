// Field-level three-way merge for task changes made offline. Pure functions, unit tested in merge.test.ts.
//   base   = the values I saw when I made the change
//   mine   = what I changed them to
//   theirs = what the server holds now
export type Fields = Record<string, unknown>;
export interface Conflict {
  field: string;
  mine: unknown;
  theirs: unknown;
}

const DATE_FIELDS = new Set(['dueDate', 'startDate']);
const normalise = (field: string, v: unknown) => {
  if (v === undefined || v === null || v === '') return null;
  if (DATE_FIELDS.has(field)) return String(v).slice(0, 10);
  return v;
};
export const sameValue = (field: string, a: unknown, b: unknown) => JSON.stringify(normalise(field, a)) === JSON.stringify(normalise(field, b));

/**
 * A field is applied when nobody else changed it. A field somebody else changed is reported and left as theirs.
 * A field that already holds my value is skipped, which makes replaying a change whose response was lost harmless.
 * `position` (card order) is cosmetic, so the latest write wins.
 */
export function mergeChange(base: Fields, mine: Fields, theirs: Fields): { apply: Fields; conflicts: Conflict[] } {
  const apply: Fields = {};
  const conflicts: Conflict[] = [];
  for (const [field, value] of Object.entries(mine)) {
    if (sameValue(field, theirs[field], value)) continue;
    if (field === 'position' || sameValue(field, theirs[field], base[field])) apply[field] = value;
    else conflicts.push({ field, mine: value, theirs: theirs[field] });
  }
  return { apply, conflicts };
}
