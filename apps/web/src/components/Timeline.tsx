// Read-only timeline (Gantt style) from start and due dates, with a "today" marker and dependency hints.
import { CalendarRange, Link2 } from 'lucide-react';
import { Empty, cx } from './ui';
import { fmtDate } from '../lib/hooks';

interface T {
  _id: string;
  title: string;
  status: string;
  startDate?: string | null;
  dueDate?: string | null;
  dependsOn: string[];
}
const DAY = 86_400_000;

export default function Timeline({ tasks, all, open }: { tasks: T[]; all: T[]; open: (id: string) => void }) {
  const rows = tasks
    .filter((t) => t.dueDate || t.startDate)
    .map((t) => {
      const end = new Date((t.dueDate ?? t.startDate)!).getTime();
      const start = t.startDate ? Math.min(new Date(t.startDate).getTime(), end) : end - 2 * DAY;
      return { t, start, end: end + DAY };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!rows.length) return <Empty icon={<CalendarRange />} title="Nothing to plot yet" hint="Give tasks a due date (and optionally a start date) to see them on the timeline." />;

  const min = Math.min(...rows.map((r) => r.start), Date.now()) - 2 * DAY;
  const max = Math.max(...rows.map((r) => r.end), Date.now()) + 3 * DAY;
  const pct = (ms: number) => ((ms - min) / (max - min)) * 100;
  const step = Math.max(1, Math.ceil((max - min) / DAY / 8));
  const ticks = Array.from({ length: Math.ceil((max - min) / DAY / step) }, (_, i) => min + i * step * DAY);

  return (
    <div className="card overflow-x-auto">
      <div className="min-w-[720px]">
        <div className="grid grid-cols-[220px_1fr] border-b border-border text-xs text-muted">
          <div className="px-3 py-2 font-medium">Task</div>
          <div className="relative h-8">
            {ticks.map((t) => (
              <span key={t} className="absolute top-2 whitespace-nowrap" style={{ left: `${pct(t)}%` }}>
                {fmtDate(new Date(t))}
              </span>
            ))}
          </div>
        </div>
        <ul className="stagger">
          {rows.map(({ t, start, end }) => {
            const late = t.status !== 'done' && end < Date.now();
            const after = t.dependsOn.map((d) => all.find((x) => x._id === d)?.title).filter(Boolean);
            return (
              <li key={t._id} className="grid grid-cols-[220px_1fr] border-b border-border last:border-0 hover:bg-subtle/60">
                <div className="px-3 py-2 min-w-0">
                  <p className="truncate font-medium text-sm">{t.title}</p>
                  {after.length > 0 && (
                    <p className="truncate text-[11px] text-muted">
                      <Link2 className="inline h-3 w-3 mr-1" aria-hidden />
                      after {after.join(', ')}
                    </p>
                  )}
                </div>
                <div className="relative">
                  <span aria-hidden className="absolute inset-y-0 w-px bg-accent/60" style={{ left: `${pct(Date.now())}%` }} />
                  <button
                    onClick={() => open(t._id)}
                    aria-label={`${t.title}: ${fmtDate(new Date(start))} to ${fmtDate(new Date(end - DAY))}${late ? ', overdue' : ''}`}
                    className={cx(
                      'absolute top-1/2 -translate-y-1/2 h-5 rounded-full transition-[filter,height] duration-200 hover:h-6 hover:brightness-110',
                      t.status === 'done' ? 'bg-success' : late ? 'bg-danger' : 'bg-accent',
                    )}
                    style={{ left: `${pct(start)}%`, width: `${Math.max(pct(end) - pct(start), 1.2)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
