import Link from 'next/link';
import { Wallet, Clock, AlertTriangle, BellRing, BadgeCheck, ShieldAlert, ArrowUp, ArrowDown, ChevronsUpDown } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { bandLabels, type Bands } from '@/lib/services/firm-settings';
import { buildBillItems, summarizeByClient, summarizeByGroup, totalsFor, type BillItem } from '@/lib/services/billing-view';
import {
  parseListQuery, applyFilters, ageingTotals, listQueryToParams, sortClients, sortGroups, sortBills,
  STAGES, RISK_LABEL, type ListQuery, type RiskClass,
} from '@/lib/services/billing-list';
import { AGE_BUCKETS } from '@/lib/services/collections-math';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/sophistication/empty-state';
import { BillingDetail, STAGE_LABEL, STAGE_VARIANT, TAG_LABEL, NewTag } from '@/components/billing/BillingDetail';
import { BillingNav } from '@/components/billing/BillingNav';
import { BillingFilters } from '@/components/billing/BillingFilters';
import { BulkBills, BillTick, BillTickAll } from '@/components/billing/BulkBills';
import { QuickBillActions } from '@/components/billing/QuickBillActions';

export type BillingSearchParams = Record<string, string | undefined>;
interface Props { rolePrefix: string; searchParams: Promise<BillingSearchParams> }

type State = ListQuery & { tab: string; view: string; client: string; bill: string };
type Href = (over: Partial<State>) => string;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const TABS = [{ id: 'outstanding', label: 'Outstanding' }, { id: 'followups', label: 'Follow-ups' }, { id: 'payments', label: 'Payments received' }] as const;
const VIEWS = [{ id: 'client', label: 'By client' }, { id: 'group', label: 'By group' }, { id: 'bill', label: 'By bill' }] as const;
const RISK_VARIANT: Record<RiskClass, 'default' | 'warning' | 'danger' | 'success'> = { current: 'success', watch: 'default', overdue: 'warning', critical: 'danger' };
const BUCKET_TONE: Record<string, string> = { not_due: 'bg-slate-300', d1_30: 'bg-yellow-400', d31_60: 'bg-amber-500', d61_90: 'bg-orange-500', d90_plus: 'bg-red-600' };

export default async function BillingHubPage({ rolePrefix, searchParams: searchParamsPromise }: Props) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage']);
  const canManage = await hasCapability(me, 'collections.manage');
  // Firm-wide totals are for admins. Team members see only the clients, groups and bills they have access to.
  const showTotals = me.role === 'admin';

  const today = todayIST();
  const [data, { bands }] = await Promise.all([loadBillingData(), getFirmSettings()]);
  const bandLabel = bandLabels(bands);
  const asOf = data.asOf ?? today;
  const all = buildBillItems({ asOf: today, clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names, bands });

  const tab = TABS.some((t) => t.id === first(searchParams.tab)) ? first(searchParams.tab) : 'outstanding';
  const view = VIEWS.some((v) => v.id === first(searchParams.view)) ? first(searchParams.view) : 'client';
  const parsed = parseListQuery(searchParams);
  const query: ListQuery = first(searchParams.mine) === '1' && !parsed.assignee ? { ...parsed, assignee: 'me' } : parsed;
  const state: State = { ...query, tab, view, client: '', bill: '' };

  const items = applyFilters(all, query, me.id);
  const groups = [...new Set(all.map((i) => i.groupName ?? 'No group'))].sort();
  const people = [...new Map(all.filter((i) => i.assignedTo && i.assigneeName).map((i) => [i.assignedTo as string, i.assigneeName as string])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const totals = totalsFor(items);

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
  const quick = canManage;

  let detail: React.ReactNode = null;
  const billParam = first(searchParams.bill);
  const clientParam = first(searchParams.client);
  if (billParam.includes('~')) {
    const [ledgerGuid, ...rest] = billParam.split('~');
    detail = await BillingDetail({ items: all, mode: { ledgerGuid, reference: rest.join('~') }, openPayment: first(searchParams.act) === 'payment', today, canManage, names: data.names, meId: me.id, closeHref, billHref, clientHref });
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

  const newCount = all.filter((i) => i.isNew).length;
  const ageing = ageingTotals(items);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <PageHeader title="Billing" subtitle={`Tally balances as of ${formatDateIST(asOf)}.`}
          actions={newCount > 0 ? <Link href={href({ ...parseListQuery({}), fresh: true, tab: 'outstanding', view: 'bill' })} className="tff-pill tff-pill-accent">{newCount} new {newCount === 1 ? 'bill' : 'bills'} from Tally</Link> : undefined} />
        <BillingNav rolePrefix={rolePrefix} current="overview" superAdmin={!!me.is_prime_admin} />
      </div>

      {showTotals && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Open" value={formatCurrencyINR(totals.open)} icon={<Wallet className="h-4 w-4" />} hint={`${totals.billsOpen} bills`} />
            <StatCard label="Overdue" value={formatCurrencyINR(totals.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
            <StatCard label={bandLabel.d90_plus} value={formatCurrencyINR(totals.over90)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
            <StatCard label="Follow-ups due" value={totals.followUpsDue} icon={<BellRing className="h-4 w-4" />} tone="warning" href={href({ tab: 'followups', client: '', bill: '' })} />
            <StatCard label="To acknowledge" value={totals.paymentReceived} icon={<BadgeCheck className="h-4 w-4" />} href={href({ tab: 'payments', client: '', bill: '' })} />
            <StatCard label="Claims not in Tally" value={totals.claimsUnposted} icon={<ShieldAlert className="h-4 w-4" />} tone="warning" href={href({ tab: 'payments', client: '', bill: '' })} />
          </div>

          <section aria-label="Ageing" className="tff-card p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium text-slate-900">Ageing of open bills</h2>
              <p className="text-xs text-slate-500">Days past the due date. Select a band to filter the list.</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {ageing.map((a) => {
                const active = query.bucket === a.bucket;
                return (
                  <Link key={a.bucket} href={href({ bucket: active ? '' : a.bucket, tab: 'outstanding', client: '', bill: '' })} aria-current={active ? 'true' : undefined}
                    className={`block rounded-xl border px-3.5 py-2.5 transition-colors ${active ? 'border-teal-600 bg-[#EEF9F7]' : 'border-[#E8EAEE] hover:border-slate-300'}`}>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500"><span className={`h-2 w-2 rounded-full ${BUCKET_TONE[a.bucket]}`} aria-hidden="true" />{bandLabel[a.bucket]}</p>
                    <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-base font-semibold tabular-nums text-slate-900">{formatCurrencyINR(a.amount)}</span><span className="text-xs text-slate-500">{a.bills} {a.bills === 1 ? 'bill' : 'bills'}</span></p>
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}

      <nav className="tff-tabs" aria-label="Billing lists">
        {TABS.map((t) => (
          <Link key={t.id} href={href({ tab: t.id, client: '', bill: '' })} aria-current={tab === t.id ? 'page' : undefined}
            className="tff-tab">{t.label}</Link>
        ))}
      </nav>

      <BillingFilters
        keep={{ ...(tab !== 'outstanding' ? { tab } : {}), ...(view !== 'client' ? { view } : {}), ...(query.sort ? { sort: query.sort } : {}), ...(query.sort && query.dir === 'asc' ? { dir: 'asc' } : {}) }}
        values={{ q: query.q, group: query.group, bucket: query.bucket, stage: query.stage, assignee: query.assignee, min: query.min ? String(query.min) : '', attention: query.attention, fresh: query.fresh }}
        groups={groups}
        buckets={AGE_BUCKETS.map((b) => ({ value: b, label: bandLabel[b] }))}
        stages={STAGES}
        people={[{ value: 'me', label: 'Me' }, { value: 'none', label: 'Unassigned' }, ...people.filter(([id]) => id !== me.id).map(([value, label]) => ({ value, label }))]}
      />

      {tab === 'outstanding' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="tff-tabs" role="group" aria-label="Group the list">
              {VIEWS.map((v) => (
                <Link key={v.id} href={href({ view: v.id, sort: '', dir: 'desc', client: '', bill: '' })} aria-current={view === v.id ? 'true' : undefined}
                  className="tff-tab">{v.label}</Link>
              ))}
            </div>
            <p className="text-xs text-slate-500" aria-live="polite">{countLine(view, items)}</p>
          </div>
          {view === 'client' && <ClientTable bands={bands} items={items} clientHref={clientHref} href={href} query={query} />}
          {view === 'group' && <GroupTable bands={bands} items={items} href={href} query={query} />}
          {view === 'bill' && <BillTable items={items.filter((i) => i.status === 'open')} billHref={billHref} quick={quick} href={href} query={query} sortable />}
        </>
      )}

      {tab === 'followups' && <FollowUps items={items} billHref={billHref} quick={quick} />}
      {tab === 'payments' && <Payments items={items} billHref={billHref} quick={quick} />}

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

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-slate-500">{text}</p>;
}

/** A column heading that sorts the list: first click sorts one way, the next reverses it. */
function SortHead({ id, label, defaultDir = 'desc', align, href, query }: { id: string; label: string; defaultDir?: 'asc' | 'desc'; align?: 'right'; href: Href; query: ListQuery }) {
  const active = query.sort === id;
  const nextDir = active ? (query.dir === 'asc' ? 'desc' : 'asc') : defaultDir;
  const Icon = !active ? ChevronsUpDown : query.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead className={align === 'right' ? 'text-right' : undefined} aria-sort={active ? (query.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <Link href={href({ sort: id, dir: nextDir, client: '', bill: '' })} className={`inline-flex items-center gap-1 hover:text-slate-900 ${active ? 'text-slate-900' : ''}`}>
        {label}<Icon className={`h-3 w-3 ${active ? '' : 'text-slate-300'}`} aria-hidden="true" />
      </Link>
    </TableHead>
  );
}

function ClientTable({ bands, items, clientHref, href, query }: { bands: Bands; items: BillItem[]; clientHref: (id: string) => string; href: Href; query: ListQuery }) {
  const rows = sortClients(summarizeByClient(items, bands), query.sort, query.dir);
  if (rows.length === 0) return <Empty text="No clients match." />;
  const h = { href, query };
  return (
    <div className="overflow-x-auto tff-card">
      <Table className="max-md:block">
        <TableHeader className="max-md:hidden">
          <TableRow>
            <SortHead id="name" label="Client" defaultDir="asc" {...h} />
            <SortHead id="group" label="Group" defaultDir="asc" {...h} />
            <SortHead id="risk" label="Class" {...h} />
            <SortHead id="open" label="Open" align="right" {...h} />
            {AGE_BUCKETS.map((b) => <TableHead key={b} className="text-right text-xs">{bandLabels(bands)[b].replace(' days', '')}</TableHead>)}
            <SortHead id="bills" label="Bills" align="right" {...h} />
            <SortHead id="oldest" label="Oldest overdue" align="right" {...h} />
            <SortHead id="attention" label="Needs attention" {...h} />
          </TableRow>
        </TableHeader>
        <TableBody className="max-md:block">
          {rows.map((r) => (
            <TableRow key={r.clientId} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:p-3 max-md:[&>td]:p-0">
              <TableCell className="font-medium text-slate-900 max-md:min-w-0 max-md:flex-1 max-md:basis-3/5"><Link href={clientHref(r.clientId)} scroll={false} className="hover:text-teal-700">{r.clientName}</Link>{r.newBills > 0 && <NewTag count={r.newBills} />}</TableCell>
              <TableCell className="text-slate-500 max-md:hidden">{r.groupName ?? 'None'}</TableCell>
              <TableCell className="max-md:order-1"><Badge variant={RISK_VARIANT[r.risk]}>{RISK_LABEL[r.risk]}</Badge></TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              {AGE_BUCKETS.map((b) => <TableCell key={b} className="max-md:hidden text-right text-xs tabular-nums text-slate-500">{r.buckets[b] ? formatCurrencyINR(r.buckets[b]) : ''}</TableCell>)}
              <TableCell className="text-right tabular-nums max-md:order-1 max-md:text-xs max-md:text-slate-500">{r.bills}<span className="md:hidden"> {r.bills === 1 ? 'bill' : 'bills'}</span></TableCell>
              <TableCell className="text-right tabular-nums text-slate-500 max-md:order-1 max-md:text-xs">{r.oldestOverdueDays ? `${r.oldestOverdueDays} days` : ''}{r.oldestOverdueDays ? <span className="md:hidden"> overdue</span> : null}</TableCell>
              <TableCell className="max-md:order-1">{r.attention ? <Badge variant="warning">{r.attention} to act on</Badge> : null}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function GroupTable({ bands, items, href, query }: { bands: Bands; items: BillItem[]; href: Href; query: ListQuery }) {
  const rows = sortGroups(summarizeByGroup(items), query.sort, query.dir);
  if (rows.length === 0) return <Empty text="No groups match." />;
  const h = { href, query };
  return (
    <div className="overflow-x-auto tff-card">
      <Table>
        <TableHeader>
          <TableRow>
            <SortHead id="name" label="Group" defaultDir="asc" {...h} />
            <SortHead id="clients" label="Clients" align="right" {...h} />
            <SortHead id="bills" label="Bills" align="right" {...h} />
            <SortHead id="open" label="Open" align="right" {...h} />
            {AGE_BUCKETS.map((b) => <TableHead key={b} className="text-right text-xs">{bandLabels(bands)[b].replace(' days', '')}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.group}>
              <TableCell className="font-medium text-slate-900"><Link href={href({ view: 'client', group: r.group, sort: '', dir: 'desc', client: '', bill: '' })} className="hover:text-teal-700">{r.group}</Link></TableCell>
              <TableCell className="text-right tabular-nums">{r.clients}</TableCell>
              <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              {AGE_BUCKETS.map((b) => <TableCell key={b} className="text-right text-xs tabular-nums text-slate-500">{r.buckets[b] ? formatCurrencyINR(r.buckets[b]) : ''}</TableCell>)}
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
      <Badge variant={b.promiseMissed ? 'default' : STAGE_VARIANT[b.stage]}>{STAGE_LABEL[b.stage]}</Badge>
      {b.partlyPaid && <Badge variant="teal">Part paid</Badge>}
      {b.tag !== 'none' && <Badge variant={b.tag === 'payment_received' ? 'teal' : 'warning'}>{TAG_LABEL[b.tag]}</Badge>}
      {b.promiseMissed && <Badge variant="danger">Promise missed</Badge>}
    </span>
  );
}

const billKeys = (items: BillItem[]) => items.filter((b) => b.status === 'open').map(({ ledgerGuid, reference }) => ({ ledgerGuid, reference }));

function BillTable({ items, billHref, quick, href, query, sortable }: { items: BillItem[]; billHref: (l: string, r: string) => string; quick: boolean; href?: Href; query?: ListQuery; sortable?: boolean }) {
  if (items.length === 0) return <Empty text="No bills match." />;
  const rows = sortable && query ? sortBills(items, query.sort || 'due', query.sort ? query.dir : 'asc') : items;
  const head = (id: string, label: string, opts?: { defaultDir?: 'asc' | 'desc'; align?: 'right' }) =>
    sortable && href && query ? <SortHead id={id} label={label} href={href} query={query} {...opts} /> : <TableHead className={opts?.align === 'right' ? 'text-right' : undefined}>{label}</TableHead>;
  const shown = rows.slice(0, 500);
  const tickable = billKeys(shown);
  const table = (
    <div className="overflow-x-auto tff-card">
      {quick && <div className="border-b border-[#E8EAEE] px-3 py-2 md:hidden"><BillTickAll label="Select all" bills={tickable} /></div>}
      {/* On a phone each row becomes a card: same cells, wrapped, so nothing scrolls sideways. */}
      <Table className="max-md:block">
        <TableHeader className="max-md:hidden">
          <TableRow>
            {quick && <TableHead className="w-9 pr-0"><BillTickAll bills={tickable} /></TableHead>}
            {head('bill', 'Bill', { defaultDir: 'asc' })}{head('client', 'Client', { defaultDir: 'asc' })}{head('due', 'Due', { defaultDir: 'asc' })}
            {head('amount', 'Open', { align: 'right' })}
            <TableHead>Status</TableHead>{head('followup', 'Next follow-up', { defaultDir: 'asc' })}{head('assignee', 'Assigned to', { defaultDir: 'asc' })}{quick && <TableHead>Quick actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody className="max-md:block">
          {shown.map((b) => (
            <TableRow key={`${b.ledgerGuid}-${b.reference}`} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:p-3 max-md:[&>td]:p-0">
              {quick && <TableCell className="w-9 pr-0 max-md:w-auto">{b.status === 'open' && <BillTick bill={{ ledgerGuid: b.ledgerGuid, reference: b.reference }} />}</TableCell>}
              <TableCell className="whitespace-nowrap font-medium text-slate-900"><Link href={billHref(b.ledgerGuid, b.reference)} scroll={false} className="hover:text-teal-700">{b.reference}</Link>{b.isNew && <NewTag />}</TableCell>
              <TableCell className="text-slate-700 max-md:order-first max-md:w-full max-md:font-medium max-md:text-slate-900">{b.clientName}</TableCell>
              <TableCell className="whitespace-nowrap text-slate-600">
                {formatDateIST(b.dueDate)}
                {b.daysOverdue > 0 && <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${BUCKET_TONE[b.bucket]}`} aria-hidden="true" />{b.daysOverdue} {b.daysOverdue === 1 ? 'day' : 'days'} overdue</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right font-medium tabular-nums max-md:ml-auto text-slate-900">
                {formatCurrencyINR(b.openAmount)}
                {b.partlyPaid && <span className="block text-xs font-normal text-slate-500">of {formatCurrencyINR(b.originalAmount)}</span>}
              </TableCell>
              <TableCell className="max-md:w-full"><StageBadges b={b} /></TableCell>
              <TableCell className={`whitespace-nowrap ${b.followUpState === 'overdue' ? 'text-red-600' : b.followUpState === 'today' ? 'text-amber-700' : 'text-slate-600'}`}>{b.nextFollowUpDate ? <><span className="text-xs md:hidden">Follow up </span>{formatDateIST(b.nextFollowUpDate)}</> : ''}</TableCell>
              <TableCell className="text-slate-600">{b.assigneeName ?? ''}</TableCell>
              {quick && <TableCell className="max-md:w-full">{b.status === 'open' && <QuickBillActions ledgerGuid={b.ledgerGuid} reference={b.reference} sent={b.stage !== 'not_sent'} paymentHref={`${billHref(b.ledgerGuid, b.reference)}&act=payment`} />}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > 500 && <p className="p-3 text-xs text-slate-500">Showing the first 500 of {rows.length} bills. Narrow the list with the filters above.</p>}
    </div>
  );
  return quick ? <BulkBills bills={tickable}>{table}</BulkBills> : table;
}

function FollowUps({ items, billHref, quick }: { items: BillItem[]; billHref: (l: string, r: string) => string; quick: boolean }) {
  const open = items.filter((i) => i.status === 'open');
  const rank = (i: BillItem) => (i.promiseMissed ? 0 : i.followUpState === 'overdue' ? 1 : i.followUpState === 'today' ? 2 : 3);
  const due = open.filter((i) => i.promiseMissed || i.followUpState === 'overdue' || i.followUpState === 'today').sort((a, b) => rank(a) - rank(b) || (a.nextFollowUpDate ?? '').localeCompare(b.nextFollowUpDate ?? ''));
  const unplanned = open.filter((i) => i.daysOverdue >= 15 && !i.nextFollowUpDate && !i.promiseMissed).sort((a, b) => b.daysOverdue - a.daysOverdue).slice(0, 100);
  return (
    <BulkBills bills={billKeys([...due, ...unplanned])}>
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Due now</h2>
        {due.length === 0 ? <Empty text="No follow-ups are due." /> : <BillTable items={due} billHref={billHref} quick={quick} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Overdue with no follow-up planned</h2>
        {unplanned.length === 0 ? <Empty text="Every overdue bill has a follow-up planned." /> : <BillTable items={unplanned} billHref={billHref} quick={quick} />}
      </section>
    </div>
    </BulkBills>
  );
}

function Payments({ items, billHref, quick }: { items: BillItem[]; billHref: (l: string, r: string) => string; quick: boolean }) {
  const received = items.filter((i) => i.tag === 'payment_received');
  const waiting = items.filter((i) => i.tag === 'claim_unposted' || i.tag === 'claim_mismatch');
  return (
    <BulkBills bills={billKeys([...received, ...waiting])}>
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Seen in Tally, waiting for you to acknowledge</h2>
        {received.length === 0 ? <Empty text="Nothing to acknowledge." /> : <BillTable items={received} billHref={billHref} quick={quick} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Recorded here, not in Tally</h2>
        {waiting.length === 0 ? <Empty text="Every recorded payment has reached Tally." /> : <BillTable items={waiting} billHref={billHref} quick={quick} />}
      </section>
    </div>
    </BulkBills>
  );
}
