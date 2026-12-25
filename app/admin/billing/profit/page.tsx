import { DataList } from '@/components/list/DataList';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clock, IndianRupee, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { loadClientProfit } from '@/lib/services/client-profit-service';
import { sortProfit, type ProfitRow } from '@/lib/services/client-profit';
import { hoursText } from '@/lib/services/client-timeline';
import { BillingNav } from '@/components/billing/BillingNav';
import EmptyState from '@/components/sophistication/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Pill } from '@/components/ui/pill';
import { StatCard } from '@/components/ui/stat-card';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

function ProfitCell({ r }: { r: ProfitRow }) {
  if (r.profit === null) return <span className="text-slate-500">{r.linked ? 'Not known yet' : 'Not linked to Tally'}</span>;
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      {r.profit < 0 && <Pill tone="bad" icon={TrendingDown}>Loss</Pill>}
      <span className={r.profit < 0 ? 'font-semibold text-red-600' : 'font-semibold text-slate-900'}>{r.unpricedMinutes > 0 ? 'up to ' : ''}{formatCurrencyINR(r.profit)}</span>
    </span>
  );
}

export default async function ClientProfitPage() {
  const me = await requireRole('admin');
  // Fees and pay together: super admin only, and a plain 404 for anyone else.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const fy = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  const report = await loadClientProfit(me, `${fy}-04-01`, today);
  const rows = sortProfit(report.rows, 'low');
  const noFees = !report.feesRead;

  return (
    <div className="space-y-5">
      <BillingNav rolePrefix="/admin" current="profit" superAdmin />
      <PageHeader title="Profit by client" subtitle={`Fees billed in Tally less the pay cost of hours logged, from ${formatDateIST(report.from)} to today.`} />

      {report.feesMissing && (
        <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> <span>{report.feesRead ? 'Some invoices could not be split into fees and GST, so their clients show no profit. The next Tally sync tries again.' : 'Tally invoices include GST. Fees without GST fill in at the first Tally sync after the database update, and profit shows from then.'}</span></p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Fees billed" value={noFees ? 'Not known' : formatCurrencyINR(report.total.fee)} icon={<IndianRupee className="h-4 w-4" />} hint="Without GST" />
        <StatCard label="Cost of hours" value={formatCurrencyINR(noFees ? report.rows.reduce((s, r) => s + r.cost, 0) : report.total.cost)} icon={<Clock className="h-4 w-4" />} hint={`${hoursText(report.internalMinutes)} on no client left out`} />
        <StatCard label="Profit" value={noFees ? 'Not known' : formatCurrencyINR(report.total.profit)} icon={<TrendingUp className="h-4 w-4" />} hint="Before rent and other overheads" />
        <StatCard label="Clients at a loss" value={noFees ? 'Not known' : report.losses} icon={<TrendingDown className="h-4 w-4" />} tone={noFees ? 'zinc' : 'red'} hint={noFees ? undefined : `of ${report.total.clients.toLocaleString('en-IN')} clients`} />
      </div>

      {rows.length === 0 ? (
        <EmptyState variant="chart" title="Nothing to compare yet" body="Clients appear once hours are logged or an invoice is synced from Tally." />
      ) : (
        <DataList id="profit" label="Profit by client" noun={{ one: 'client', many: 'clients' }} search="Search client or group" fileName="profit-by-client"
          start={{ sort: { columnId: 'profit', dir: 'asc' }, density: 'comfortable' }}
          columns={[
            { id: 'client', label: 'Client', kind: 'text', width: 180, fixed: true, grow: true },
            { id: 'group', label: 'Group', kind: 'text', width: 110 },
            { id: 'billed', label: 'Billed with GST', kind: 'amount', width: 112, money: true, total: true },
            { id: 'fee', label: 'Fees', kind: 'amount', width: 92, money: true, total: true },
            { id: 'hours', label: 'Hours', kind: 'amount', width: 74, time: true, hint: 'minutes', total: true },
            { id: 'cost', label: 'Cost of hours', kind: 'amount', width: 100, money: true, total: true },
            { id: 'unpriced', label: 'Without pay set', kind: 'amount', width: 105, time: true, hint: 'minutes', off: report.unpricedPeople === 0 },
            { id: 'profit', label: 'Profit', kind: 'amount', width: 135, money: true },
            { id: 'margin', label: 'Margin', kind: 'amount', width: 72, hint: '%' },
          ]}
          rows={rows.map((r) => ({
            id: r.clientId, href: `/admin/clients/${r.clientId}`,
            values: { client: r.name, group: r.groupName ?? null, billed: r.billed, fee: r.fee, hours: r.minutes || null, cost: r.cost, unpriced: r.unpricedMinutes || null, profit: r.profit, margin: r.margin },
            cells: {
              client: <Link href={`/admin/clients/${r.clientId}`} className="block truncate font-medium text-slate-900 hover:underline">{r.name}</Link>,
              fee: r.fee === null ? <span className="text-slate-500">Not known</span> : undefined,
              profit: <ProfitCell r={r} />, margin: r.margin === null ? undefined : <span>{r.margin}%</span>,
            },
          }))} />
      )}
      <p className="text-xs text-slate-500">
        Hours cost each person{'’'}s current monthly pay over the month{'’'}s paid days and their hours a day. Credit notes are not taken off. A client billed once a year can look low until the invoice is raised.
        {report.unpricedPeople > 0 && ` ${report.unpricedPeople === 1 ? 'One person who logs hours has' : `${report.unpricedPeople} people who log hours have`} no pay set in Payroll, so their hours are not costed.`}
      </p>
    </div>
  );
}
