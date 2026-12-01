import Link from 'next/link';
import { Wallet, Clock, AlertTriangle, BellRing, BadgeCheck, ShieldAlert, ArrowUp, ArrowDown, ChevronsUpDown } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { buildBillItems, summarizeByClient, summarizeByGroup, totalsFor, type BillItem } from '@/lib/services/billing-view';
import {
  parseListQuery, applyFilters, ageingTotals, listQueryToParams, sortClients, sortGroups, sortBills,
  BUCKET_LABEL, STAGES, RISK_LABEL, type ListQuery, type RiskClass,
} from '@/lib/services/billing-list';
import { AGE_BUCKETS } from '@/lib/services/collections-math';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/sophistication/empty-state';
import { BillingDetail, STAGE_LABEL, TAG_LABEL } from '@/components/billing/BillingDetail';
import { BillingNav } from '@/components/billing/BillingNav';

export const dynamic = 'force-dynamic';

export type BillingSearchParams = Record<string, string | undefined>;
interface Props { rolePrefix: string; searchParams: BillingSearchParams }

type State = ListQuery & { tab: string; view: string; client: string; bill: string };
type Href = (over: Partial<State>) => string;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const TABS = [{ id: 'outstanding', label: 'Outstanding' }, { id: 'followups', label: 'Follow-ups' }, { id: 'payments', label: 'Payments received' }] as const;
const VIEWS = [{ id: 'client', label: 'By client' }, { id: 'group', label: 'By group' }, { id: 'bill', label: 'By bill' }] as const;
const RISK_VARIANT: Record<RiskClass, 'default' | 'warning' | 'danger' | 'success'> = { current: 'success', watch: 'default', overdue: 'warning', critical: 'danger' };
const BUCKET_TONE: Record<string, string> = { not_due: 'bg-zinc-300', d1_30: 'bg-yellow-400', d31_60: 'bg-amber-500', d61_90: 'bg-orange-500', d90_plus: 'bg-red-600' };

export default async function BillingHubPage({ rolePrefix, searchParams }: Props) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage']);
  const canManage = await hasCapability(me, 'collections.manage');
  // Firm-wide totals are for admins. Team members see only the clients, groups and bills they have access to.
  const showTotals = me.role === 'admin';

  const today = todayIST();
  const data = await loadBillingData();
  const asOf = data.asOf ?? today;
  const all = buildBillItems({ asOf: today, clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names });

  const tab = TABS.some((t) => t.id === first(searchParams.tab)) ? first(searchParams.tab) : 'outstanding';
  const view = VIEWS.some((v) => v.id === first(searchParams.view)) ? first(searchParams.view) : 'client';
  const parsed = parseListQuery(searchParams);
  const query: ListQuery = first(searchParams.mine) === '1' && !parsed.assignee ? { ...parsed, assignee: 'me' } : parsed;
  const state: State = { ...query, tab, view, client: '', bill: '' };

  const items = applyFilters(all, query, me.id);
  const groups = [...new Set(all.map((i) => i.groupName ?? 'No group'))].sort();
  const people = [...new Map(all.filter((i) => i.assignedTo && i.assigneeName).map((i) => [i.assignedTo as string, i.assigneeName as string])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const totals = totalsFor(items);
  const filtersOn = !!(query.q || query.group || query.bucket || query.stage || query.assignee || query.attention || query.min);

  const base = `${rolePrefix}/billing`;
  const href: Href = (over) => {
    const s: State = { ...state, ...over };
    const p = listQueryToParams(s);
    if (s.tab !== 'outstanding') p.set('tab', s.tab);
    if (s.view !== 'client') p.set('view', s.view);
    if (s.client) p.set('client', s.client);
    if (s.bill) p.set('bill', s.bill);
    const str = p.toString();
    return str ? `${base}?${str}` : base;
  };
  const closeHref = href({});
  const clientHref = (id: string) => href({ client: id, bill: '' });
  const billHref = (ledgerGuid: string, reference: string) => href({ bill: `${ledgerGuid}~${reference}`, client: '' });
  const clearHref = href({ q: '', group: '', bucket: '', stage: '', assignee: '', attention: false, min: 0 });

  let detail: React.ReactNode = null;
  const billParam = first(searchParams.bill);
  const clientParam = first(searchParams.client);
  if (billParam.includes('~')) {
    const [ledgerGuid, ...rest] = billParam.split('~');
    detail = await BillingDetail({ items: all, mode: { ledgerGuid, reference: rest.join('~') }, today, canManage, names: data.names, meId: me.id, closeHref, billHref, clientHref });
  } else if (clientParam) {
    detail = await BillingDetail({ items: all, mode: { clientId: clientParam }, today, canManage, names: data.names, meId: me.id, closeHref, billHref, clientHref });
  }

  if (data.bills.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Billing" subtitle="What clients owe, and what is being done about it." />
        <EmptyState title="Nothing to show yet" body="Either no Tally data has been synced, or you have not been given access to any clients. Ask a super admin." variant="clients" />
      </div>
    );
  }

  const ageing = ageingTotals(items);
  const ageingMax = Math.max(1, ...ageing.map((a) => a.amount));

  return (
    <div className="space-y-6">
      <BillingNav rolePrefix={rolePrefix} current="overview" superAdmin={!!me.is_prime_admin} />
      <PageHeader title="Billing" subtitle={`What clients owe, and what is being done about it. Tally balances as of ${formatDateIST(asOf)}.`} />

      {showTotals && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Open" value={formatCurrencyINR(totals.open)} icon={<Wallet className="h-4 w-4" />} hint={`${totals.billsOpen} bills`} />
            <StatCard label="Overdue" value={formatCurrencyINR(totals.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
            <StatCard label="Over 90 days" value={formatCurrencyINR(totals.over90)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
            <StatCard label="Follow-ups due" value={totals.followUpsDue} icon={<BellRing className="h-4 w-4" />} tone="warning" href={href({ tab: 'followups', client: '', bill: '' })} />
            <StatCard label="Payments to acknowledge" value={totals.paymentReceived} icon={<BadgeCheck className="h-4 w-4" />} href={href({ tab: 'payments', client: '', bill: '' })} />
            <StatCard label="Claims not in Tally" value={totals.claimsUnposted} icon={<ShieldAlert className="h-4 w-4" />} tone="warning" href={href({ tab: 'payments', client: '', bill: '' })} />
          </div>

          <section aria-label="Ageing" className="rounded-xl border border-zinc-200 p-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium text-zinc-900">Ageing of open bills</h2>
              <p className="text-xs text-zinc-500">Days past the due date. Select a band to filter the list.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-5">
              {ageing.map((a) => {
                const active = query.bucket === a.bucket;
                return (
                  <Link key={a.bucket} href={href({ bucket: active ? '' : a.bucket, tab: 'outstanding', client: '', bill: '' })} aria-current={active ? 'true' : undefined}
                    className={`block rounded-lg border p-3 transition-colors ${active ? 'border-teal-600 bg-teal-50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                    <p className="text-xs text-zinc-500">{BUCKET_LABEL[a.bucket]}</p>
                    <p className="mt-1 text-base font-semibold tabular-nums text-zinc-900">{formatCurrencyINR(a.amount)}</p>
                    <p className="text-xs text-zinc-500">{a.bills} {a.bills === 1 ? 'bill' : 'bills'}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className={`h-full rounded-full ${BUCKET_TONE[a.bucket]}`} style={{ width: `${Math.round((a.amount / ageingMax) * 100)}%` }} /></div>
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}

      <nav className="flex flex-wrap items-center gap-1 border-b border-zinc-200" aria-label="Billing lists">
        {TABS.map((t) => (
          <Link key={t.id} href={href({ tab: t.id, client: '', bill: '' })} aria-current={tab === t.id ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-zinc-500 hover:text-zinc-900'}`}>{t.label}</Link>
        ))}
      </nav>

      <form method="get" className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="view" value={view} />
        {query.sort && <input type="hidden" name="sort" value={query.sort} />}
        {query.sort && query.dir === 'asc' && <input type="hidden" name="dir" value="asc" />}
        <Field label="Search" id="billing-q"><input id="billing-q" name="q" defaultValue={query.q} placeholder="Client or bill" className="h-9 w-52 rounded-lg border border-zinc-200 bg-white px-3 text-sm" /></Field>
        <Field label="Group" id="billing-group">
          <select id="billing-group" name="group" defaultValue={query.group} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
            <option value="">All groups</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Ageing" id="billing-bucket">
          <select id="billing-bucket" name="bucket" defaultValue={query.bucket} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
            <option value="">Any age</option>
            {AGE_BUCKETS.map((b) => <option key={b} value={b}>{BUCKET_LABEL[b]}</option>)}
          </select>
        </Field>
        <Field label="Stage" id="billing-stage">
          <select id="billing-stage" name="stage" defaultValue={query.stage} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
            <option value="">Any stage</option>
            {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Assigned to" id="billing-assignee">
          <select id="billing-assignee" name="assignee" defaultValue={query.assignee} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
            <option value="">Everyone</option>
            <option value="me">Me</option>
            <option value="none">Unassigned</option>
            {people.filter(([id]) => id !== me.id).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field label="Open at least" id="billing-min"><input id="billing-min" name="min" type="number" min={0} step={1000} defaultValue={query.min || ''} placeholder="Amount" className="h-9 w-28 rounded-lg border border-zinc-200 bg-white px-3 text-sm" /></Field>
        <label className="flex h-9 items-center gap-1.5 text-sm text-zinc-600"><input type="checkbox" name="attention" value="1" defaultChecked={query.attention} /> Needs attention</label>
        <button type="submit" className="h-9 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700">Apply</button>
        {filtersOn && <Link href={clearHref} className="flex h-9 items-center text-sm text-zinc-500 hover:text-zinc-900">Clear filters</Link>}
      </form>

      {tab === 'outstanding' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 text-sm" role="group" aria-label="Group the list">
              {VIEWS.map((v) => (
                <Link key={v.id} href={href({ view: v.id, sort: '', dir: 'desc', client: '', bill: '' })} aria-current={view === v.id ? 'true' : undefined}
                  className={`rounded-lg border px-3 py-1.5 ${view === v.id ? 'border-teal-600 text-teal-700' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300'}`}>{v.label}</Link>
              ))}
            </div>
            <p className="text-xs text-zinc-500" aria-live="polite">{countLine(view, items)}</p>
          </div>
          {view === 'client' && <ClientTable items={items} clientHref={clientHref} href={href} query={query} />}
          {view === 'group' && <GroupTable items={items} href={href} query={query} />}
          {view === 'bill' && <BillTable items={items.filter((i) => i.status === 'open')} billHref={billHref} href={href} query={query} sortable />}
        </>
      )}

      {tab === 'followups' && <FollowUps items={items} billHref={billHref} />}
      {tab === 'payments' && <Payments items={items} billHref={billHref} />}

      {detail}
    </div>
  );
}

function countLine(view: string, items: BillItem[]): string {
  const open = items.filter((i) => i.status === 'open');
  if (view === 'bill') return `${open.length} ${open.length === 1 ? 'bill' : 'bills'}`;
  if (view === 'group') { const n = new Set(open.map((i) => i.groupName ?? 'No group')).size; return `${n} ${n === 1 ? 'group' : 'groups'}`; }
  const n = new Set(open.map((i) => i.clientId)).size;
  return `${n} ${n === 1 ? 'client' : 'clients'}`;
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-1"><label htmlFor={id} className="text-xs text-zinc-500">{label}</label>{children}</div>;
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-zinc-500">{text}</p>;
}

/** A column heading that sorts the list: first click sorts one way, the next reverses it. */
function SortHead({ id, label, defaultDir = 'desc', align, href, query }: { id: string; label: string; defaultDir?: 'asc' | 'desc'; align?: 'right'; href: Href; query: ListQuery }) {
  const active = query.sort === id;
  const nextDir = active ? (query.dir === 'asc' ? 'desc' : 'asc') : defaultDir;
  const Icon = !active ? ChevronsUpDown : query.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead className={align === 'right' ? 'text-right' : undefined} aria-sort={active ? (query.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <Link href={href({ sort: id, dir: nextDir, client: '', bill: '' })} className={`inline-flex items-center gap-1 hover:text-zinc-900 ${active ? 'text-zinc-900' : ''}`}>
        {label}<Icon className={`h-3 w-3 ${active ? '' : 'text-zinc-300'}`} aria-hidden="true" />
      </Link>
    </TableHead>
  );
}

function ClientTable({ items, clientHref, href, query }: { items: BillItem[]; clientHref: (id: string) => string; href: Href; query: ListQuery }) {
  const rows = sortClients(summarizeByClient(items), query.sort, query.dir);
  if (rows.length === 0) return <Empty text="No clients match." />;
  const h = { href, query };
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader>
          <TableRow>
            <SortHead id="name" label="Client" defaultDir="asc" {...h} />
            <SortHead id="group" label="Group" defaultDir="asc" {...h} />
            <SortHead id="risk" label="Class" {...h} />
            <SortHead id="open" label="Open" align="right" {...h} />
            {AGE_BUCKETS.map((b) => <TableHead key={b} className="text-right text-xs">{BUCKET_LABEL[b].replace(' days', '')}</TableHead>)}
            <SortHead id="bills" label="Bills" align="right" {...h} />
            <SortHead id="oldest" label="Oldest overdue" align="right" {...h} />
            <SortHead id="attention" label="Needs attention" {...h} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.clientId}>
              <TableCell className="font-medium text-zinc-900"><Link href={clientHref(r.clientId)} scroll={false} className="hover:text-teal-700">{r.clientName}</Link></TableCell>
              <TableCell className="text-zinc-500">{r.groupName ?? 'None'}</TableCell>
              <TableCell><Badge variant={RISK_VARIANT[r.risk]}>{RISK_LABEL[r.risk]}</Badge></TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              {AGE_BUCKETS.map((b) => <TableCell key={b} className="text-right text-xs tabular-nums text-zinc-500">{r.buckets[b] ? formatCurrencyINR(r.buckets[b]) : ''}</TableCell>)}
              <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{r.oldestOverdueDays ? `${r.oldestOverdueDays} days` : ''}</TableCell>
              <TableCell>{r.attention ? <Badge variant="warning">{r.attention} to act on</Badge> : null}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function GroupTable({ items, href, query }: { items: BillItem[]; href: Href; query: ListQuery }) {
  const rows = sortGroups(summarizeByGroup(items), query.sort, query.dir);
  if (rows.length === 0) return <Empty text="No groups match." />;
  const h = { href, query };
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader>
          <TableRow>
            <SortHead id="name" label="Group" defaultDir="asc" {...h} />
            <SortHead id="clients" label="Clients" align="right" {...h} />
            <SortHead id="bills" label="Bills" align="right" {...h} />
            <SortHead id="open" label="Open" align="right" {...h} />
            {AGE_BUCKETS.map((b) => <TableHead key={b} className="text-right text-xs">{BUCKET_LABEL[b].replace(' days', '')}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.group}>
              <TableCell className="font-medium text-zinc-900"><Link href={href({ view: 'client', group: r.group, sort: '', dir: 'desc', client: '', bill: '' })} className="hover:text-teal-700">{r.group}</Link></TableCell>
              <TableCell className="text-right tabular-nums">{r.clients}</TableCell>
              <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              {AGE_BUCKETS.map((b) => <TableCell key={b} className="text-right text-xs tabular-nums text-zinc-500">{r.buckets[b] ? formatCurrencyINR(r.buckets[b]) : ''}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function StageBadges({ b }: { b: BillItem }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant="default">{STAGE_LABEL[b.stage]}</Badge>
      {b.partlyPaid && <Badge variant="teal">Part paid</Badge>}
      {b.tag !== 'none' && <Badge variant={b.tag === 'payment_received' ? 'teal' : 'warning'}>{TAG_LABEL[b.tag]}</Badge>}
      {b.promiseMissed && <Badge variant="danger">Promise missed</Badge>}
    </span>
  );
}

function BillTable({ items, billHref, href, query, sortable }: { items: BillItem[]; billHref: (l: string, r: string) => string; href?: Href; query?: ListQuery; sortable?: boolean }) {
  if (items.length === 0) return <Empty text="No bills match." />;
  const rows = sortable && query ? sortBills(items, query.sort || 'due', query.sort ? query.dir : 'asc') : items;
  const head = (id: string, label: string, opts?: { defaultDir?: 'asc' | 'desc'; align?: 'right' }) =>
    sortable && href && query ? <SortHead id={id} label={label} href={href} query={query} {...opts} /> : <TableHead className={opts?.align === 'right' ? 'text-right' : undefined}>{label}</TableHead>;
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader>
          <TableRow>
            {head('bill', 'Bill', { defaultDir: 'asc' })}{head('client', 'Client', { defaultDir: 'asc' })}{head('due', 'Due', { defaultDir: 'asc' })}
            {head('original', 'Billed', { align: 'right' })}{head('amount', 'Open', { align: 'right' })}{head('days', 'Days overdue', { align: 'right' })}
            <TableHead>Status</TableHead>{head('followup', 'Next follow-up', { defaultDir: 'asc' })}{head('assignee', 'Assigned to', { defaultDir: 'asc' })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, 500).map((b) => (
            <TableRow key={`${b.ledgerGuid}-${b.reference}`}>
              <TableCell className="font-medium text-zinc-900"><Link href={billHref(b.ledgerGuid, b.reference)} scroll={false} className="hover:text-teal-700">{b.reference}</Link></TableCell>
              <TableCell className="text-zinc-700">{b.clientName}</TableCell>
              <TableCell className="text-zinc-500">{formatDateIST(b.dueDate)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{formatCurrencyINR(b.originalAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCurrencyINR(b.openAmount)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{b.daysOverdue > 0 ? <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${BUCKET_TONE[b.bucket]}`} aria-hidden="true" />{b.daysOverdue}</span> : ''}</TableCell>
              <TableCell><StageBadges b={b} /></TableCell>
              <TableCell className={b.followUpState === 'overdue' ? 'text-red-600' : b.followUpState === 'today' ? 'text-amber-600' : 'text-zinc-500'}>{b.nextFollowUpDate ? formatDateIST(b.nextFollowUpDate) : ''}</TableCell>
              <TableCell className="text-zinc-500">{b.assigneeName ?? ''}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > 500 && <p className="p-3 text-xs text-zinc-500">Showing the first 500 of {rows.length} bills. Narrow the list with the filters above.</p>}
    </div>
  );
}

function FollowUps({ items, billHref }: { items: BillItem[]; billHref: (l: string, r: string) => string }) {
  const open = items.filter((i) => i.status === 'open');
  const rank = (i: BillItem) => (i.promiseMissed ? 0 : i.followUpState === 'overdue' ? 1 : i.followUpState === 'today' ? 2 : 3);
  const due = open.filter((i) => i.promiseMissed || i.followUpState === 'overdue' || i.followUpState === 'today').sort((a, b) => rank(a) - rank(b) || (a.nextFollowUpDate ?? '').localeCompare(b.nextFollowUpDate ?? ''));
  const unplanned = open.filter((i) => i.daysOverdue >= 15 && !i.nextFollowUpDate && !i.promiseMissed).sort((a, b) => b.daysOverdue - a.daysOverdue).slice(0, 100);
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-zinc-900">Due now</h2>
        {due.length === 0 ? <Empty text="No follow-ups are due." /> : <BillTable items={due} billHref={billHref} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-zinc-900">Overdue with no follow-up planned</h2>
        {unplanned.length === 0 ? <Empty text="Every overdue bill has a follow-up planned." /> : <BillTable items={unplanned} billHref={billHref} />}
      </section>
    </div>
  );
}

function Payments({ items, billHref }: { items: BillItem[]; billHref: (l: string, r: string) => string }) {
  const received = items.filter((i) => i.tag === 'payment_received');
  const waiting = items.filter((i) => i.tag === 'claim_unposted' || i.tag === 'claim_mismatch');
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-zinc-900">Seen in Tally, waiting for you to acknowledge</h2>
        {received.length === 0 ? <Empty text="Nothing to acknowledge." /> : <BillTable items={received} billHref={billHref} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-zinc-900">Recorded here, not in Tally</h2>
        {waiting.length === 0 ? <Empty text="Every recorded payment has reached Tally." /> : <BillTable items={waiting} billHref={billHref} />}
      </section>
    </div>
  );
}
