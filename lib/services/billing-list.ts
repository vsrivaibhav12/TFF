// Filters, ageing, risk class and sorting for the Billing lists. Pure: the page reads the URL, this decides what to show.
import { AGE_BUCKETS, type AgeBucket } from '@/lib/services/collections-math';
import type { BillItem, ClientRollup, GroupRollup } from '@/lib/services/billing-view';
import type { Stage } from '@/lib/services/billing-claims';

export type SortDir = 'asc' | 'desc';
export type RiskClass = 'current' | 'watch' | 'overdue' | 'critical';

export const BUCKET_LABEL: Record<AgeBucket, string> = {
  not_due: 'Not due', d1_30: '1 to 30 days', d31_60: '31 to 60 days', d61_90: '61 to 90 days', d90_plus: 'Over 90 days',
};
export const STAGES: Array<{ value: Stage; label: string }> = [
  { value: 'not_sent', label: 'Not sent' }, { value: 'sent', label: 'Sent' }, { value: 'following_up', label: 'Following up' },
  { value: 'promised', label: 'Promised' }, { value: 'claimed', label: 'Payment claimed' },
];
export const RISK_LABEL: Record<RiskClass, string> = { current: 'Current', watch: 'Watch', overdue: 'Overdue', critical: 'Critical' };

export interface ListQuery {
  q: string;
  group: string;
  bucket: AgeBucket | '';
  stage: Stage | '';
  /** '' for everyone, 'me', 'none' for unassigned, or a user id. */
  assignee: string;
  attention: boolean;
  /** Only bills marked New (`new=1`). */
  fresh: boolean;
  min: number;
  sort: string;
  dir: SortDir;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? '').trim();

export function parseListQuery(raw: Raw): ListQuery {
  const bucket = one(raw.bucket);
  const stage = one(raw.stage);
  const min = Number(one(raw.min));
  return {
    q: one(raw.q).toLowerCase(),
    group: one(raw.group),
    bucket: (AGE_BUCKETS as string[]).includes(bucket) ? (bucket as AgeBucket) : '',
    stage: STAGES.some((s) => s.value === stage) ? (stage as Stage) : '',
    assignee: one(raw.assignee).slice(0, 64),
    attention: one(raw.attention) === '1',
    fresh: one(raw.new) === '1',
    min: Number.isFinite(min) && min > 0 ? min : 0,
    sort: one(raw.sort).slice(0, 20),
    dir: one(raw.dir) === 'asc' ? 'asc' : 'desc',
  };
}

/** The non-default parts of a query as URL params. */
export function listQueryToParams(q: ListQuery): URLSearchParams {
  const p = new URLSearchParams();
  if (q.q) p.set('q', q.q);
  if (q.group) p.set('group', q.group);
  if (q.bucket) p.set('bucket', q.bucket);
  if (q.stage) p.set('stage', q.stage);
  if (q.assignee) p.set('assignee', q.assignee);
  if (q.attention) p.set('attention', '1');
  if (q.fresh) p.set('new', '1');
  if (q.min) p.set('min', String(q.min));
  if (q.sort) p.set('sort', q.sort);
  if (q.sort && q.dir === 'asc') p.set('dir', 'asc');
  return p;
}

export function applyFilters(items: BillItem[], q: ListQuery, meId: string): BillItem[] {
  return items.filter((i) => {
    if (q.q && !i.clientName.toLowerCase().includes(q.q) && !i.reference.toLowerCase().includes(q.q)) return false;
    if (q.group && (i.groupName ?? 'No group') !== q.group) return false;
    if (q.bucket && i.bucket !== q.bucket) return false;
    if (q.stage && i.stage !== q.stage) return false;
    if (q.assignee === 'me' && i.assignedTo !== meId) return false;
    if (q.assignee === 'none' && i.assignedTo) return false;
    if (q.assignee && q.assignee !== 'me' && q.assignee !== 'none' && i.assignedTo !== q.assignee) return false;
    if (q.attention && !(i.tag !== 'none' || i.promiseMissed || i.followUpState === 'overdue' || i.followUpState === 'today')) return false;
    if (q.fresh && !i.isNew) return false;
    if (q.min && i.openAmount < q.min) return false;
    return true;
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function ageingTotals(items: BillItem[]): Array<{ bucket: AgeBucket; amount: number; bills: number }> {
  return AGE_BUCKETS.map((bucket) => {
    const rows = items.filter((i) => i.status === 'open' && i.bucket === bucket);
    return { bucket, amount: round2(rows.reduce((s, i) => s + i.openAmount, 0)), bills: rows.length };
  });
}

const RISK_ORDER: RiskClass[] = ['current', 'watch', 'overdue', 'critical'];
export const riskRank = (r: RiskClass) => RISK_ORDER.indexOf(r);

/** How worried to be about a client: by the oldest overdue bill, one step worse when a promise was missed. */
export function riskClass(oldestOverdueDays: number, promiseMissed: boolean): RiskClass {
  let r = oldestOverdueDays <= 0 ? 0 : oldestOverdueDays <= 30 ? 1 : oldestOverdueDays <= 90 ? 2 : 3;
  if (promiseMissed) r = Math.min(3, r + 1);
  return RISK_ORDER[r];
}

function direct(n: number, dir: SortDir) { return dir === 'asc' ? n : -n; }

export function sortClients(rows: ClientRollup[], sort: string, dir: SortDir): ClientRollup[] {
  const key: Record<string, (r: ClientRollup) => number | string> = {
    name: (r) => r.clientName.toLowerCase(), group: (r) => (r.groupName ?? '~').toLowerCase(), open: (r) => r.open, overdue: (r) => r.overdue,
    bills: (r) => r.bills, oldest: (r) => r.oldestOverdueDays, risk: (r) => riskRank(r.risk), attention: (r) => r.attention,
  };
  const get = key[sort] ?? key.open;
  return [...rows].sort((a, b) => {
    const x = get(a); const y = get(b);
    const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
    return direct(c, dir) || a.clientName.localeCompare(b.clientName);
  });
}

export function sortGroups(rows: GroupRollup[], sort: string, dir: SortDir): GroupRollup[] {
  const key: Record<string, (r: GroupRollup) => number | string> = {
    name: (r) => r.group.toLowerCase(), clients: (r) => r.clients, bills: (r) => r.bills, open: (r) => r.open, overdue: (r) => r.overdue,
  };
  const get = key[sort] ?? key.open;
  return [...rows].sort((a, b) => {
    const x = get(a); const y = get(b);
    const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
    return direct(c, dir) || a.group.localeCompare(b.group);
  });
}

export function sortBills(rows: BillItem[], sort: string, dir: SortDir): BillItem[] {
  const text: Record<string, (r: BillItem) => string | null> = {
    due: (r) => r.dueDate, bill: (r) => r.reference.toLowerCase(), client: (r) => r.clientName.toLowerCase(),
    followup: (r) => r.nextFollowUpDate, assignee: (r) => r.assigneeName?.toLowerCase() ?? null, billed: (r) => r.billDate,
  };
  const num: Record<string, (r: BillItem) => number> = { amount: (r) => r.openAmount, original: (r) => r.originalAmount, days: (r) => r.daysOverdue };
  return [...rows].sort((a, b) => {
    if (text[sort]) {
      const x = text[sort](a); const y = text[sort](b);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // empty values stay at the bottom either way
      if (y === null) return -1;
      return direct(x.localeCompare(y), dir) || a.reference.localeCompare(b.reference);
    }
    const f = num[sort] ?? num.amount;
    return direct(f(a) - f(b), dir) || a.reference.localeCompare(b.reference);
  });
}
