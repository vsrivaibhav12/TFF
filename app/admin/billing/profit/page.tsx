import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Clock, IndianRupee, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { loadClientProfit } from '@/lib/services/client-profit-service';
import { sortProfit, type ProfitRow, type ProfitSort } from '@/lib/services/client-profit';
import { hoursText } from '@/lib/services/client-timeline';
import { BillingNav } from '@/components/billing/BillingNav';
import EmptyState from '@/components/sophistication/empty-state';
import FilterBar from '@/components/sophistication/filter-bar';
import { PageHeader } from '@/components/ui/page-header';
import { Pill } from '@/components/ui/pill';
import { StatCard } from '@/components/ui/stat-card';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const SORTS: Array<{ value: ProfitSort; label: string }> = [
  { value: 'low', label: 'Lowest profit first' }, { value: 'high', label: 'Highest profit first' }, { value: 'hours', label: 'Most hours first' },
];
const LIMIT = 200;

function ProfitCell({ r }: { r: ProfitRow }) {
  if (r.profit === null) return <span className="text-slate-500">{r.linked ? 'Not known yet' : 'Not linked to Tally'}</span>;
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      {r.profit < 0 && <Pill tone="bad" icon={TrendingDown}>Loss</Pill>}
      <span className={r.profit < 0 ? 'font-semibold text-red-600' : 'font-semibold text-slate-900'}>{r.unpricedMinutes > 0 ? 'up to ' : ''}{formatCurrencyINR(r.profit)}</span>
    </span>
  );
}

export default async function ClientProfitPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ q?: string; sort?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  // Fees and pay together: super admin only, and a plain 404 for anyone else.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const fy = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  const report = await loadClientProfit(me, `${fy}-04-01`, today);
  const sort = SORTS.find((s) => s.value === searchParams.sort)?.value ?? 'low';
  const q = (searchParams.q ?? '').trim().toLowerCase();
  const rows = sortProfit(report.rows, sort).filter((r) => !q || r.name.toLowerCase().includes(q) || r.groupName?.toLowerCase().includes(q));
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

      <FilterBar inputs={[{ key: 'q', placeholder: 'Search client or group' }]} selects={[{ key: 'sort', placeholder: 'Lowest profit first', options: SORTS }]} />

      {rows.length === 0 ? (
        <EmptyState variant="chart" title={q ? 'No client matches' : 'Nothing to compare yet'} body={q ? 'Try another name or group.' : 'Clients appear once hours are logged or an invoice is synced from Tally.'} />
      ) : (
        <div className="tff-card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr>
              <th className="px-4 py-3 text-left text-xs font-medium">Client</th>
              <th className="px-3 py-3 text-right text-xs font-medium">Billed with GST</th>
              <th className="px-3 py-3 text-right text-xs font-medium">Fees</th>
              <th className="px-3 py-3 text-right text-xs font-medium">Hours</th>
              <th className="px-3 py-3 text-right text-xs font-medium">Cost of hours</th>
              <th className="px-3 py-3 text-right text-xs font-medium">Profit</th>
              <th className="px-4 py-3 text-right text-xs font-medium">Margin</th>
            </tr></thead>
            <tbody>
              {rows.slice(0, LIMIT).map((r) => (
                <tr key={r.clientId} className="tff-row tabular-nums">
                  <td className="px-4 py-3">
                    <Link href={`/admin/clients/${r.clientId}`} className="text-[13px] font-medium text-slate-900 hover:underline">{r.name}</Link>
                    {r.groupName && <span className="block text-xs text-slate-500">{r.groupName}</span>}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-500">{formatCurrencyINR(r.billed)}</td>
                  <td className="px-3 py-3 text-right text-slate-700">{r.fee === null ? 'Not known' : formatCurrencyINR(r.fee)}</td>
                  <td className="px-3 py-3 text-right text-slate-700">{r.minutes > 0 ? hoursText(r.minutes) : 'None'}</td>
                  <td className="px-3 py-3 text-right text-slate-700">
                    {formatCurrencyINR(r.cost)}
                    {r.unpricedMinutes > 0 && <span className="mt-1 block"><Pill tone="warn" icon={false}>{hoursText(r.unpricedMinutes)} without pay set</Pill></span>}
                  </td>
                  <td className="px-3 py-3 text-right"><ProfitCell r={r} /></td>
                  <td className="px-4 py-3 text-right text-slate-700">{r.margin === null ? '' : `${r.margin}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">
        {rows.length > LIMIT && `Showing ${LIMIT} of ${rows.length.toLocaleString('en-IN')} clients. Search to find the rest. `}
        Hours cost each person{'’'}s current monthly pay over the month{'’'}s paid days and their hours a day. Credit notes are not taken off. A client billed once a year can look low until the invoice is raised.
        {report.unpricedPeople > 0 && ` ${report.unpricedPeople === 1 ? 'One person who logs hours has' : `${report.unpricedPeople} people who log hours have`} no pay set in Payroll, so their hours are not costed.`}
      </p>
    </div>
  );
}
