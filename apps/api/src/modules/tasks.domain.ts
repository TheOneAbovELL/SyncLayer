/** Pure dependency-graph logic (unit-tested without a database). */
export function wouldCreateCycle(edges: Map<string, string[]>, taskId: string, dependsOn: string): boolean {
  if (taskId === dependsOn) return true;
  // Adding taskId -> dependsOn creates a cycle iff taskId is reachable from dependsOn.
  const seen = new Set<string>();
  const stack = [dependsOn];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const n of edges.get(cur) ?? []) stack.push(n);
  }
  return false;
}
export function nextDueDate(due: Date, rule: 'daily' | 'weekly' | 'monthly'): Date {
  const d = new Date(due);
  if (rule === 'daily') d.setUTCDate(d.getUTCDate() + 1);
  else if (rule === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}
