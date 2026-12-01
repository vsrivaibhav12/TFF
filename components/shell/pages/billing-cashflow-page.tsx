import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import { loadCashFlowInputs } from '@/lib/repositories/cash-flow';
import { buildForecast, expectedReceiptDate, typicalDelays, weeklyOutflowFrom } from '@/lib/services/cash-flow';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Landmark, TrendingDown, CalendarClock } from 'lucide-react';

export const dynamic = 'force-dynamic';

const DOUBTFUL_DAYS = 180;

export default async function BillingCashFlowPage({ rolePrefix, searchParams }: { rolePrefix: string; searchParams: { min?: string } }) {
  const me = await requireRole(['admin', 'team']);
  // Firm-wide money: super admin only, and a plain 404 for anyone else.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const input = await loadCashFlowInputs();
  const minCash = Math.max(0, Number.parseInt(searchParams.min ?? '', 10) || 0);

  const openingCash = input.accounts.reduce((s, a) => s + a.balance, 0);
  const asOf = input.accounts.map((a) => a.asOf).filter((d): d is string => !!d).sort().pop() ?? null;
  const delays = typicalDelays(input.cleared);
  const promise = new Map(input.tracking.map((t) => [`${t.ledgerGuid}|${t.reference}`, t.promiseDate]));
  const weeklyOutflow = weeklyOutflowFrom(input.months, today);

  // Bills more than six months overdue are not counted: they are unlikely to arrive in the next quarter.
  const counted = input.openBills.filter((b) => (new Date(`${today}T00:00:00Z`).getTime() - new Date(`${b.dueDate}T00:00:00Z`).getTime()) / 86_400_000 <= DOUBTFUL_DAYS);
  const doubtful = input.openBills.filter((b) => !counted.includes(b));
  const receipts = counted.map((b) => ({
    date: expectedReceiptDate({ today, dueDate: b.dueDate, delay: delays.byLedger.get(b.ledgerGuid) ?? delays.firmMedian, promiseDate: promise.get(`${b.ledgerGuid}|${b.reference}`) ?? null }),
    amount: b.openAmount,
  }));
  const forecast = buildForecast({ today, openingCash, minCash, weeks: 13, weeklyOutflow: weeklyOutflow ?? 0, receipts });
  const doubtfulTotal = doubtful.reduce((s, b) => s + b.openAmount, 0);

  const max = Math.max(1, ...forecast.weeks.map((w) => Math.abs(w.closing)), openingCash);
  const width = 640, height = 160, step = width / forecast.weeks.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash flow"
        subtitle="Where the bank balance is likely to go over the next 13 weeks. A forecast from how clients have paid before, not a promise."
        actions={<Link href={`${rolePrefix}/billing`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Billing</Link>}
      />

      {input.accounts.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">No bank or cash balances yet. Run a Tally sync from the Tally sync page, then come back.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Bank and cash today" value={formatCurrencyINR(openingCash)} icon={<Landmark className="h-4 w-4" />} hint={asOf ? `Tally balance as of ${formatDateIST(asOf)}` : undefined} />
            <StatCard label="Lowest point" value={formatCurrencyINR(forecast.lowest.closing)} icon={<TrendingDown className="h-4 w-4" />} tone={forecast.lowest.closing < minCash ? 'red' : undefined} hint={`Week of ${formatDateIST(forecast.lowest.start)}`} />
            <StatCard label="Weekly money out" value={weeklyOutflow === null ? 'Not known yet' : formatCurrencyINR(weeklyOutflow)} icon={<CalendarClock className="h-4 w-4" />} hint="Average of the last finished months" />
            <StatCard label="Expected from bills" value={formatCurrencyINR(forecast.weeks.reduce((s, w) => s + w.inflow, 0))} icon={<Landmark className="h-4 w-4" />} hint={forecast.laterInflow > 0 ? `${formatCurrencyINR(forecast.laterInflow)} more after 13 weeks` : undefined} />
          </div>

          {forecast.firstBelowMin && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              Cash is expected to drop below {formatCurrencyINR(minCash)} in the week of {formatDateIST(forecast.firstBelowMin.start)}, reaching {formatCurrencyINR(forecast.firstBelowMin.closing)}.
            </p>
          )}
          {weeklyOutflow === null && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              No full month of payments is in Tally for this financial year yet, so money going out is shown as zero and the balance below is too high. It fills in after the first month is complete and synced.
            </p>
          )}

          <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
            <div className="space-y-1">
              <label htmlFor="min" className="text-xs text-zinc-500">Warn me if cash drops below</label>
              <input id="min" name="min" type="number" min="0" step="1000" defaultValue={minCash} className="h-9 w-40 rounded-lg border border-zinc-200 px-2" />
            </div>
            <button type="submit" className="h-9 rounded-lg border border-zinc-200 px-3 hover:border-zinc-300">Apply</button>
          </form>

          <figure className="rounded-xl border border-zinc-200 p-4">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={`Expected closing cash by week, from ${formatCurrencyINR(forecast.weeks[0].closing)} to ${formatCurrencyINR(forecast.weeks[forecast.weeks.length - 1].closing)}`}>
              <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="#e4e4e7" />
              {forecast.weeks.map((w, i) => {
                const h = (Math.abs(w.closing) / max) * (height / 2 - 6);
                const y = w.closing >= 0 ? height / 2 - h : height / 2;
                return <rect key={w.start} x={i * step + 4} y={y} width={step - 8} height={Math.max(1, h)} rx="2" fill={w.closing < minCash ? '#dc2626' : '#0d9488'} />;
              })}
            </svg>
            <figcaption className="mt-2 text-xs text-zinc-500">Closing cash each week. Red bars are below your warning level.</figcaption>
          </figure>

          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Week</TableHead><TableHead className="text-right">Money in</TableHead><TableHead className="text-right">Money out</TableHead><TableHead className="text-right">Closing cash</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {forecast.weeks.map((w) => (
                  <TableRow key={w.start}>
                    <TableCell>{formatDateIST(w.start)} to {formatDateIST(w.end)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrencyINR(w.inflow)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrencyINR(w.outflow)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${w.closing < minCash ? 'text-red-600' : ''}`}>{formatCurrencyINR(w.closing)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <section className="space-y-2 text-sm text-zinc-500" aria-label="How this is worked out">
            <h2 className="text-sm font-medium text-zinc-900">How this is worked out</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Starting cash is the total of the bank and cash ledgers in Tally: {input.accounts.map((a) => `${a.name} ${formatCurrencyINR(a.balance)}`).join(', ')}. Overdraft accounts are not included.</li>
              <li>Each open bill is expected on its due date plus the days that client usually takes to pay (the firm median where the client has no history). A promised date wins. A bill already past that date is placed two weeks out.</li>
              <li>{doubtful.length > 0 ? `${doubtful.length} bills over ${DOUBTFUL_DAYS} days overdue, worth ${formatCurrencyINR(doubtfulTotal)}, are not counted. ` : ''}Work not yet billed is not counted either.</li>
              <li>Money out is the average of the last three finished months of Tally payment vouchers, spread evenly by week. It includes everything paid out of the books, such as taxes and drawings, and one-off large payments are not predicted.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
