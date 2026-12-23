// The compliance period grid: one filing, its clients down the side, the periods of a financial year across. Pure.
import { currentPeriodKey, defaultPeriodKey, formatPeriod, fyLabel, makeHalfYearly, makeMonthly, makeQuarterly, makeYearly, parsePeriodKey, periodEndIso, type Period, type PeriodType } from '@/lib/periods';

export type GridStatus = 'done' | 'overdue' | 'stuck' | 'waiting' | 'in_progress' | 'not_started' | 'missing' | 'later' | 'none';
/** `clientId` here and on a row is the filing row: the client, or the client and a further GST registration (see rowKey). */
export interface GridTask { id: string; clientId: string; periodKey: string; status: string; isStuck: boolean; dueDate: string | null; owner: string | null }
export interface GridColumn { key: string; label: string; current: boolean; ended: boolean }
export interface GridCell { status: GridStatus; taskId: string | null; due: string | null; owner: string | null }
export interface GridRow { clientId: string; name: string; group: string | null; cells: GridCell[] }

export const GRID_LABEL: Record<GridStatus, string> = {
  done: 'Done', overdue: 'Overdue', stuck: 'Stuck', waiting: 'Waiting on client', in_progress: 'In progress', not_started: 'Not started',
  missing: 'No task yet', later: 'Not due yet', none: 'Not needed',
};

/** The periods of one financial year. Yearly filings show five years, ending with the one chosen. */
export function gridColumns(type: PeriodType, fyStart: number, todayIso: string): GridColumn[] {
  const [y, m] = todayIso.split('-').map(Number);
  const periods: Period[] =
    type === 'monthly' ? Array.from({ length: 12 }, (_, i) => (i < 9 ? makeMonthly(fyStart, i + 4) : makeMonthly(fyStart + 1, i - 8)))
    : type === 'quarterly' ? [1, 2, 3, 4].map((q) => makeQuarterly(fyStart, q))
    : type === 'half_yearly' ? [1, 2].map((h) => makeHalfYearly(fyStart, h))
    : type === 'yearly' ? [4, 3, 2, 1, 0].map((back) => makeYearly(fyStart - back))
    : [];
  const now = currentPeriodKey(type, { year: y, month: m });
  return periods.map((p) => ({
    key: p.key as string,
    label: type === 'monthly' ? formatPeriod(p).split(' ')[0] : type === 'quarterly' ? `Q${p.quarter}` : type === 'half_yearly' ? `H${p.half}` : fyLabel(p.year as number).replace(/^FY ?/, ''),
    current: p.key === now,
    ended: (periodEndIso(p) as string) < todayIso,
  }));
}

/**
 * The period a task is for. Older tasks have none, or one of the wrong kind; a filing falls due after its period ends,
 * so those are placed in the last period that ended before their due month.
 */
export function taskPeriodKey(type: Exclude<PeriodType, 'none'>, periodKey: string | null, dueIso: string | null): { key: string; guessed: boolean } | null {
  if (periodKey && parsePeriodKey(periodKey)?.type === type) return { key: periodKey, guessed: false };
  if (!dueIso) return null;
  const [year, month] = dueIso.split('-').map(Number);
  const key = defaultPeriodKey(type, { year, month });
  return key ? { key, guessed: true } : null;
}

export function gridStatus(t: Pick<GridTask, 'status' | 'isStuck' | 'dueDate'>, todayIso: string): GridStatus {
  if (t.status === 'completed') return 'done';
  if (t.isStuck) return 'stuck';
  if (t.dueDate && t.dueDate < todayIso) return 'overdue';
  if (t.status === 'blocked') return 'waiting';
  return t.status === 'in_progress' ? 'in_progress' : 'not_started';
}

// When a client has two tasks for one period, the cell shows the one that needs attention most.
const WORST: GridStatus[] = ['overdue', 'stuck', 'waiting', 'not_started', 'in_progress', 'done'];

/**
 * `needs(clientId, key)` says whether the client files this for that period. A gap is "no task yet" only from the first
 * period the firm has any task for, so years before the tool was used do not look like missed work.
 */
export function buildGrid(input: {
  columns: GridColumn[]; clients: Array<{ id: string; name: string; group: string | null }>; tasks: GridTask[];
  needs: (clientId: string, key: string) => boolean; firstKey: string | null; todayIso: string;
}): GridRow[] {
  const by = new Map<string, GridTask[]>();
  for (const t of input.tasks) by.set(`${t.clientId}|${t.periodKey}`, [...(by.get(`${t.clientId}|${t.periodKey}`) ?? []), t]);
  return input.clients.map((c) => ({
    clientId: c.id, name: c.name, group: c.group,
    cells: input.columns.map((col): GridCell => {
      const tasks = by.get(`${c.id}|${col.key}`);
      if (tasks) {
        const [t] = [...tasks].sort((a, b) => WORST.indexOf(gridStatus(a, input.todayIso)) - WORST.indexOf(gridStatus(b, input.todayIso)));
        return { status: gridStatus(t, input.todayIso), taskId: t.id, due: t.dueDate, owner: t.owner };
      }
      const blank = { taskId: null, due: null, owner: null };
      if (!input.needs(c.id, col.key)) return { status: 'none', ...blank };
      if (!col.ended) return { status: 'later', ...blank };
      // Keys of one kind sort in time order.
      return { status: input.firstKey !== null && col.key >= input.firstKey ? 'missing' : 'none', ...blank };
    }),
  }));
}

/**
 * The first period the firm really tracked this filing in: the earliest with at least a quarter of the busiest period's
 * tasks. A stray task for an old period must not make every client look late for it.
 */
export function trackingStart(tasks: Array<{ periodKey: string }>): string | null {
  const n = new Map<string, number>();
  for (const t of tasks) n.set(t.periodKey, (n.get(t.periodKey) ?? 0) + 1);
  const peak = Math.max(0, ...n.values());
  return [...n.keys()].sort().find((k) => (n.get(k) as number) >= peak / 4) ?? null;
}

/** Done out of everything that has a task or should have one, per column. Null when there is nothing to count. */
export function columnProgress(rows: GridRow[], index: number): { done: number; of: number } | null {
  const cells = rows.map((r) => r.cells[index]).filter((c) => c.status !== 'none' && c.status !== 'later');
  return cells.length === 0 ? null : { done: cells.filter((c) => c.status === 'done').length, of: cells.length };
}

export const needsAction = (r: GridRow) => r.cells.some((c) => c.status === 'overdue' || c.status === 'missing' || c.status === 'stuck');
