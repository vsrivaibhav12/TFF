import Link from 'next/link';
import { Wallet, Clock, AlertTriangle, BellRing, BadgeCheck, ShieldAlert } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { buildBillItems, summarizeByClient, summarizeByGroup, totalsFor, type BillItem } from '@/lib/services/billing-view';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/sophistication/empty-state';
import { BillingDetail, STAGE_LABEL, TAG_LABEL } from '@/components/billing/BillingDetail';

export const dynamic = 'force-dynamic';

type Params = { tab?: string; view?: string; q?: string; group?: string; mine?: string; client?: string; bill?: string };
interface Props { rolePrefix: string; searchParams: Params }

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const TABS = [{ id: 'outstanding', label: 'Outstanding' }, { id: 'followups', label: 'Follow-ups' }, { id: 'payments', label: 'Payments received' }] as const;
const VIEWS = [{ id: 'client', label: 'By client' }, { id: 'group', label: 'By group' }, { id: 'bill', label: 'By bill' }] as const;

export default async function BillingHubPage({ rolePrefix, searchParams }: Props) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage']);
  const canManage = await hasCapability(me, 'collections.manage');

  const today = todayIST();
  const data = await loadBillingData();
  const asOf = data.asOf ?? today;
  const all = buildBillItems({ asOf: today, clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names });

  const tab = TABS.some((t) => t.id === first(searchParams.tab)) ? first(searchParams.tab) : 'outstanding';
  const view = VIEWS.some((v) => v.id === first(searchParams.view)) ? first(searchParams.view) : 'client';
  const q = first(searchParams.q).trim().toLowerCase();
  const group = first(searchParams.group);
  const mine = first(searchParams.mine) === '1';

  const items = all.filter((i) =>
    (!q || i.clientName.toLowerCase().includes(q) || i.reference.toLowerCase().includes(q)) &&
    (!group || (i.groupName ?? 'No group') === group));
  const groups = [...new Set(all.map((i) => i.groupName ?? 'No group'))].sort();
  const totals = totalsFor(items);

  const base = `${rolePrefix}/billing`;
  const href = (over: Partial<Params>) => {
    const p = new URLSearchParams();
    const merged: Params = { tab, view, q: first(searchParams.q), group, mine: mine ? '1' : '', ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, String(v));
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const closeHref = href({ client: '', bill: '' });
  const clientHref = (id: string) => href({ client: id, bill: '' });
  const billHref = (ledgerGuid: string, reference: string) => href({ bill: `${ledgerGuid}~${reference}`, client: '' });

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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing"
        subtitle={`What clients owe, and what is being done about it. Tally balances as of ${formatDateIST(asOf)}.`}
        actions={me.is_prime_admin ? (
          <div className="flex gap-2 text-sm">
            <Link href={`${base}/analytics`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-zinc-700 hover:border-zinc-300">Analytics</Link>
            <Link href={`${base}/cashflow`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-zinc-700 hover:border-zinc-300">Cash flow</Link>
            <Link href={`${base}/unbilled`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-zinc-700 hover:border-zinc-300">Unbilled work</Link>
          </div>
        ) : undefined}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Open" value={formatCurrencyINR(totals.open)} icon={<Wallet className="h-4 w-4" />} hint={`${totals.billsOpen} bills`} />
        <StatCard label="Overdue" value={formatCurrencyINR(totals.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <StatCard label="Over 90 days" value={formatCurrencyINR(totals.over90)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
        <StatCard label="Follow-ups due" value={totals.followUpsDue} icon={<BellRing className="h-4 w-4" />} tone="warning" href={href({ tab: 'followups', client: '', bill: '' })} />
        <StatCard label="Payments to acknowledge" value={totals.paymentReceived} icon={<BadgeCheck className="h-4 w-4" />} href={href({ tab: 'payments', client: '', bill: '' })} />
        <StatCard label="Claims not in Tally" value={totals.claimsUnposted} icon={<ShieldAlert className="h-4 w-4" />} tone="warning" href={href({ tab: 'payments', client: '', bill: '' })} />
      </div>

      <nav className="flex flex-wrap items-center gap-1 border-b border-zinc-200" aria-label="Billing sections">
        {TABS.map((t) => (
          <Link key={t.id} href={href({ tab: t.id, client: '', bill: '' })} aria-current={tab === t.id ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-zinc-500 hover:text-zinc-900'}`}>{t.label}</Link>
        ))}
      </nav>

      <form method="get" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="view" value={view} />
        <label htmlFor="billing-q" className="sr-only">Search clients or bills</label>
        <input id="billing-q" name="q" defaultValue={first(searchParams.q)} placeholder="Search client or bill" className="h-9 w-64 rounded-lg border border-zinc-200 px-3 text-sm" />
        <label htmlFor="billing-group" className="sr-only">Group</label>
        <select id="billing-group" name="group" defaultValue={group} className="h-9 rounded-lg border border-zinc-200 px-2 text-sm">
          <option value="">All groups</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        {tab === 'followups' && (
          <label className="flex items-center gap-1.5 text-sm text-zinc-600"><input type="checkbox" name="mine" value="1" defaultChecked={mine} /> Only mine</label>
        )}
        <button type="submit" className="h-9 rounded-lg border border-zinc-200 px-3 text-sm hover:border-zinc-300">Apply</button>
      </form>

      {tab === 'outstanding' && (
        <>
          <div className="flex gap-1 text-sm" role="group" aria-label="Group the list">
            {VIEWS.map((v) => (
              <Link key={v.id} href={href({ view: v.id, client: '', bill: '' })} aria-current={view === v.id ? 'true' : undefined}
                className={`rounded-lg border px-3 py-1.5 ${view === v.id ? 'border-teal-600 text-teal-700' : 'border-zinc-200 text-zinc-600 hover:border-zinc-300'}`}>{v.label}</Link>
            ))}
          </div>
          {view === 'client' && <ClientTable items={items} clientHref={clientHref} />}
          {view === 'group' && <GroupTable items={items} href={href} />}
          {view === 'bill' && <BillTable items={items.filter((i) => i.status === 'open')} billHref={billHref} />}
        </>
      )}

      {tab === 'followups' && <FollowUps items={items} me={me.id} mine={mine} billHref={billHref} today={today} />}
      {tab === 'payments' && <Payments items={items} billHref={billHref} />}

      {detail}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-10 text-center text-sm text-zinc-500">{text}</p>;
}

function ClientTable({ items, clientHref }: { items: BillItem[]; clientHref: (id: string) => string }) {
  const rows = summarizeByClient(items);
  if (rows.length === 0) return <Empty text="No clients match." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader><TableRow><TableHead>Client</TableHead><TableHead>Group</TableHead><TableHead className="text-right">Open</TableHead><TableHead className="text-right">Overdue</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Oldest overdue</TableHead><TableHead>Needs attention</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.clientId}>
              <TableCell className="font-medium text-zinc-900"><Link href={clientHref(r.clientId)} scroll={false} className="hover:text-teal-700">{r.clientName}</Link></TableCell>
              <TableCell className="text-zinc-500">{r.groupName ?? 'None'}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{r.overdue ? formatCurrencyINR(r.overdue) : ''}</TableCell>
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

function GroupTable({ items, href }: { items: BillItem[]; href: (o: Partial<Params>) => string }) {
  const rows = summarizeByGroup(items);
  if (rows.length === 0) return <Empty text="No groups match." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader><TableRow><TableHead>Group</TableHead><TableHead className="text-right">Clients</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Open</TableHead><TableHead className="text-right">Overdue</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.group}>
              <TableCell className="font-medium text-zinc-900"><Link href={href({ view: 'client', group: r.group, client: '', bill: '' })} className="hover:text-teal-700">{r.group}</Link></TableCell>
              <TableCell className="text-right tabular-nums">{r.clients}</TableCell>
              <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCurrencyINR(r.open)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{r.overdue ? formatCurrencyINR(r.overdue) : ''}</TableCell>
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

function BillTable({ items, billHref }: { items: BillItem[]; billHref: (l: string, r: string) => string }) {
  if (items.length === 0) return <Empty text="No bills match." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200">
      <Table>
        <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead>Client</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Billed</TableHead><TableHead className="text-right">Open</TableHead><TableHead className="text-right">Days overdue</TableHead><TableHead>Status</TableHead><TableHead>Next follow-up</TableHead><TableHead>Assigned to</TableHead></TableRow></TableHeader>
        <TableBody>
          {items.slice(0, 500).map((b) => (
            <TableRow key={`${b.ledgerGuid}-${b.reference}`}>
              <TableCell className="font-medium text-zinc-900"><Link href={billHref(b.ledgerGuid, b.reference)} scroll={false} className="hover:text-teal-700">{b.reference}</Link></TableCell>
              <TableCell className="text-zinc-700">{b.clientName}</TableCell>
              <TableCell className="text-zinc-500">{formatDateIST(b.dueDate)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{formatCurrencyINR(b.originalAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCurrencyINR(b.openAmount)}</TableCell>
              <TableCell className="text-right tabular-nums text-zinc-500">{b.daysOverdue > 0 ? b.daysOverdue : ''}</TableCell>
              <TableCell><StageBadges b={b} /></TableCell>
              <TableCell className={b.followUpState === 'overdue' ? 'text-red-600' : b.followUpState === 'today' ? 'text-amber-600' : 'text-zinc-500'}>{b.nextFollowUpDate ? formatDateIST(b.nextFollowUpDate) : ''}</TableCell>
              <TableCell className="text-zinc-500">{b.assigneeName ?? ''}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {items.length > 500 && <p className="p-3 text-xs text-zinc-500">Showing the first 500 of {items.length} bills. Narrow the list with the search or group filter.</p>}
    </div>
  );
}

function FollowUps({ items, me, mine, billHref, today }: { items: BillItem[]; me: string; mine: boolean; billHref: (l: string, r: string) => string; today: string }) {
  void today;
  const open = items.filter((i) => i.status === 'open' && (!mine || i.assignedTo === me));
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
