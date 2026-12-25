import { DataList } from '@/components/list/DataList';
import { BillList } from '@/components/billing/BillList';
import type { ListColumn } from '@/lib/services/list-layout';
import Link from 'next/link';
import { Wallet, Clock, AlertTriangle, BellRing, BadgeCheck, ShieldAlert } from 'lucide-react';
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
import { Beam, type BeamPart } from '@/components/ui/beam';
import { AGE_BUCKETS } from '@/lib/services/collections-math';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/sophistication/empty-state';
import { BillingDetail, STAGE_LABEL, STAGE_VARIANT, TAG_LABEL, NewTag } from '@/components/billing/BillingDetail';
import { BillingNav } from '@/components/billing/BillingNav';
import { BillingFilters } from '@/components/billing/BillingFilters';
import { BulkBills } from '@/components/billing/BulkBills';
import { QuickBillActions } from '@/components/billing/QuickBillActions';

export type BillingSearchParams = Record<string, string | undefined>;
interface Props { rolePrefix: string; searchParams: Promise<BillingSearchParams> }

type State = ListQuery & { tab: string; view: string; client: string; bill: string };
type Href = (over: Partial<State>) => string;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const TABS = [{ id: 'outstanding', label: 'Outstanding' }, { id: 'followups', label: 'Follow-ups' }, { id: 'payments', label: 'Payments received' }] as const;
const VIEWS = [{ id: 'client', label: 'By client' }, { id: 'group', label: 'By group' }, { id: 'bill', label: 'By bill' }] as const;
const RISKS = (Object.keys(RISK_LABEL) as RiskClass[]).map((value) => ({ value, label: RISK_LABEL[value] }));
const ages = (b: Record<string, number>) => Object.fromEntries(AGE_BUCKETS.map((k) => [k, b[k] || null]));
const RISK_VARIANT: Record<RiskClass, 'default' | 'warning' | 'danger' | 'success'> = { current: 'success', watch: 'default', overdue: 'warning', critical: 'danger' };
const BEAM_TONE: Record<string, string> = { not_due: '#0D9488', d1_30: '#FACC15', d31_60: '#F59E0B', d61_90: '#F97316', d90_plus: '#DC2626' };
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
  const ageing = ageingTotals(query.bucket ? applyFilters(all, { ...query, bucket: '' }, me.id) : items);
  const part = (a: (typeof ageing)[number]): BeamPart => ({
    key: a.bucket, label: bandLabel[a.bucket], value: a.amount, text: formatCurrencyINR(a.amount), note: `${a.bills} ${a.bills === 1 ? 'bill' : 'bills'}`,
    colour: BEAM_TONE[a.bucket], active: query.bucket === a.bucket,
    href: href({ bucket: query.bucket === a.bucket ? '' : a.bucket, tab: 'outstanding', client: '', bill: '' }),
  });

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
            <StatCard label="Open" value={formatCurrencyINR(totals.open)} icon={<Wallet className="h-4 w-4" />} hint={`${totals.billsOpen} bills, before advances`} />
            <StatCard label="Overdue" value={formatCurrencyINR(totals.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
            <StatCard label={bandLabel.d90_plus} value={formatCurrencyINR(totals.over90)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
            <StatCard label="Follow-ups due" value={totals.followUpsDue} icon={<BellRing className="h-4 w-4" />} tone="warning" href={href({ tab: 'followups', client: '', bill: '' })} />
            <StatCard label="To acknowledge" value={totals.paymentReceived} icon={<BadgeCheck className="h-4 w-4" />} href={href({ tab: 'payments', client: '', bill: '' })} />
            <StatCard label="Claims not in Tally" value={totals.claimsUnposted} icon={<ShieldAlert className="h-4 w-4" />} tone="warning" href={href({ tab: 'payments', client: '', bill: '' })} />
          </div>

          <Beam title="Open bills by age" hint="Days past the due date. Select a part to filter the list."
            late={[...ageing].reverse().filter((x) => x.bucket !== 'not_due').map(part)} ahead={ageing.filter((x) => x.bucket === 'not_due').map(part)} />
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
            <div className="tff-tabs" role="group" aria-label="Group the list">
              {VIEWS.map((v) => (
                <Link key={v.id} href={href({ view: v.id, sort: '', dir: 'desc', client: '', bill: '' })} aria-current={view === v.id ? 'true' : undefined}
                  className="tff-tab">{v.label}</Link>
              ))}
            </div>
          {view === 'client' && <ClientTable bands={bands} items={items} clientHref={clientHref} query={query} />}
          {view === 'group' && <GroupTable bands={bands} items={items} href={href} query={query} />}
          {view === 'bill' && <BillTable id="billing-bills" items={items.filter((i) => i.status === 'open')} billHref={billHref} quick={quick} query={query} />}
        </>
      )}

      {tab === 'followups' && <FollowUps items={items} billHref={billHref} quick={quick} />}
      {tab === 'payments' && <Payments items={items} billHref={billHref} quick={quick} />}

      {detail}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-slate-500">{text}</p>;
}

/** Open amount by age, one column for each band. The words come from the firm's own bands. */
const ageColumns = (bands: Bands): ListColumn[] => AGE_BUCKETS.map((b) => ({ id: b, label: bandLabels(bands)[b].replace(' days', ''), kind: 'amount', width: 92, money: true, total: true, wide: true }));

function ClientTable({ bands, items, clientHref, query }: { bands: Bands; items: BillItem[]; clientHref: (id: string) => string; query: ListQuery }) {
  const rows = sortClients(summarizeByClient(items, bands), query.sort, query.dir);
  return (
    <DataList id="billing-clients" label="Clients who owe" noun={{ one: 'client', many: 'clients' }} empty="No clients match." fileName="billing-by-client"
      columns={[
        { id: 'client', label: 'Client', kind: 'text', width: 210, fixed: true, grow: true },
        { id: 'group', label: 'Group', kind: 'text', width: 130 },
        { id: 'risk', label: 'Class', kind: 'choice', width: 95, options: RISKS },
        { id: 'open', label: 'Open', kind: 'amount', width: 110, money: true, total: true },
        ...ageColumns(bands),
        { id: 'bills', label: 'Bills', kind: 'amount', width: 70, total: true },
        { id: 'oldest', label: 'Oldest overdue', kind: 'amount', width: 125, hint: 'days' },
        { id: 'attention', label: 'Needs attention', kind: 'amount', width: 135, hint: 'bills' },
      ]}
      rows={rows.map((r) => ({
        id: r.clientId, href: clientHref(r.clientId),
        values: { client: r.clientName, group: r.groupName ?? null, risk: r.risk, open: r.open, ...ages(r.buckets), bills: r.bills, oldest: r.oldestOverdueDays || null, attention: r.attention || null },
        cells: {
          client: <span className="flex items-center"><Link href={clientHref(r.clientId)} scroll={false} className="truncate font-medium text-slate-900 hover:text-teal-700">{r.clientName}</Link>{r.newBills > 0 && <NewTag count={r.newBills} />}</span>,
          risk: <Badge variant={RISK_VARIANT[r.risk]}>{RISK_LABEL[r.risk]}</Badge>,
          open: <span className="font-medium text-slate-900">{formatCurrencyINR(r.open)}</span>,
          ...(r.oldestOverdueDays ? { oldest: <span>{r.oldestOverdueDays} days</span> } : {}),
          ...(r.attention ? { attention: <Badge variant="warning">{r.attention} to act on</Badge> } : {}),
        },
      }))} />
  );
}

function GroupTable({ bands, items, href, query }: { bands: Bands; items: BillItem[]; href: Href; query: ListQuery }) {
  const rows = sortGroups(summarizeByGroup(items), query.sort, query.dir);
  return (
    <DataList id="billing-groups" label="Groups that owe" noun={{ one: 'group', many: 'groups' }} empty="No groups match." fileName="billing-by-group"
      columns={[
        { id: 'group', label: 'Group', kind: 'text', width: 230, fixed: true, grow: true, group: false },
        { id: 'clients', label: 'Clients', kind: 'amount', width: 90, total: true },
        { id: 'bills', label: 'Bills', kind: 'amount', width: 80, total: true },
        { id: 'open', label: 'Open', kind: 'amount', width: 120, money: true, total: true },
        ...ageColumns(bands),
      ]}
      rows={rows.map((r) => {
        const to = href({ view: 'client', group: r.group, sort: '', dir: 'desc', client: '', bill: '' });
        return { id: r.group, href: to, values: { group: r.group, clients: r.clients, bills: r.bills, open: r.open, ...ages(r.buckets) }, cells: { group: <Link href={to} className="block truncate font-medium text-slate-900 hover:text-teal-700">{r.group}</Link> } };
      })} />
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

function BillTable({ id, items, billHref, quick, query }: { id: string; items: BillItem[]; billHref: (l: string, r: string) => string; quick: boolean; query?: ListQuery }) {
  const rows = query ? sortBills(items, query.sort || 'due', query.sort ? query.dir : 'asc') : items;
  const list = (
    <BillList id={id} empty="No bills match." actionsWidth={quick ? 195 : undefined}
      columns={[
        { id: 'bill', label: 'Bill', kind: 'reference', width: 115, fixed: true },
        { id: 'client', label: 'Client', kind: 'text', width: 160, fixed: true, grow: true },
        { id: 'group', label: 'Group', kind: 'text', width: 130, off: true },
        { id: 'due', label: 'Due', kind: 'date', width: 130 },
        { id: 'days', label: 'Days overdue', kind: 'amount', width: 115, off: true, hint: 'days' },
        { id: 'open', label: 'Open', kind: 'amount', width: 110, money: true, total: true },
        { id: 'stage', label: 'Status', kind: 'choice', width: 130, options: STAGES },
        { id: 'followup', label: 'Next follow-up', kind: 'date', width: 110 },
        { id: 'assignee', label: 'Assigned to', kind: 'text', width: 100 },
      ]}
      rows={rows.map((b) => ({
        id: `${b.ledgerGuid}~${b.reference}`, href: billHref(b.ledgerGuid, b.reference), noTick: b.status !== 'open',
        values: { bill: b.reference, client: b.clientName, group: b.groupName ?? null, due: b.dueDate, days: b.daysOverdue > 0 ? b.daysOverdue : null, open: b.openAmount, stage: b.stage, followup: b.nextFollowUpDate ?? null, assignee: b.assigneeName ?? null },
        cells: {
          bill: <span className="flex items-center"><Link href={billHref(b.ledgerGuid, b.reference)} scroll={false} className="truncate font-medium text-slate-900 hover:text-teal-700">{b.reference}</Link>{b.isNew && <NewTag />}</span>,
          due: <span className="whitespace-nowrap">{formatDateIST(b.dueDate)}{b.daysOverdue > 0 && <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${BUCKET_TONE[b.bucket]}`} aria-hidden="true" />{b.daysOverdue} {b.daysOverdue === 1 ? 'day' : 'days'} overdue</span>}</span>,
          open: <span className="whitespace-nowrap font-medium text-slate-900">{formatCurrencyINR(b.openAmount)}{b.partlyPaid && <span className="block text-xs font-normal text-slate-500">of {formatCurrencyINR(b.originalAmount)}</span>}</span>,
          stage: <StageBadges b={b} />,
          ...(b.nextFollowUpDate ? { followup: <span className={b.followUpState === 'overdue' ? 'text-red-600' : b.followUpState === 'today' ? 'text-amber-700' : ''}>{formatDateIST(b.nextFollowUpDate)}</span> } : {}),
        },
        actions: quick && b.status === 'open' ? <QuickBillActions ledgerGuid={b.ledgerGuid} reference={b.reference} sent={b.stage !== 'not_sent'} paymentHref={`${billHref(b.ledgerGuid, b.reference)}&act=payment`} /> : undefined,
      }))} />
  );
  return quick ? <BulkBills bills={billKeys(rows)}>{list}</BulkBills> : list;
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
        {due.length === 0 ? <Empty text="No follow-ups are due." /> : <BillTable id="billing-due" items={due} billHref={billHref} quick={quick} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Overdue with no follow-up planned</h2>
        {unplanned.length === 0 ? <Empty text="Every overdue bill has a follow-up planned." /> : <BillTable id="billing-unplanned" items={unplanned} billHref={billHref} quick={quick} />}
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
        {received.length === 0 ? <Empty text="Nothing to acknowledge." /> : <BillTable id="billing-received" items={received} billHref={billHref} quick={quick} />}
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-900">Recorded here, not in Tally</h2>
        {waiting.length === 0 ? <Empty text="Every recorded payment has reached Tally." /> : <BillTable id="billing-waiting" items={waiting} billHref={billHref} quick={quick} />}
      </section>
    </div>
    </BulkBills>
  );
}
