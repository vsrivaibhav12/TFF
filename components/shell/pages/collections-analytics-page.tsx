import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { notFound } from 'next/navigation';
import { listAttemptFacts, listCaseFacts, listHistory } from '@/lib/repositories/collections-analytics';
import { listTeamUsers } from '@/lib/repositories/clients';
import { promiseStats, staffPerformance } from '@/lib/services/collections-analytics';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TrendChart } from '@/components/collections/TrendChart';
import { Wallet, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function CollectionsAnalyticsPage({ rolePrefix }: { rolePrefix: string }) {
  const me = await requireRole(['admin', 'team']);
  // Firm-wide money: super admin only, and a plain 404 for anyone else.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const [history, cases, attempts, staff] = await Promise.all([listHistory(), listCaseFacts(), listAttemptFacts(), listTeamUsers()]);
  const names = new Map<string, string>(staff.map((s: any) => [s.id as string, s.full_name as string]));

  const latest = history[history.length - 1] ?? null;
  const previous = history.length > 1 ? history[history.length - 2] : null;
  const delta = latest && previous ? latest.owed - previous.owed : null;
  const promises = promiseStats(cases, attempts, today);
  const perStaff = staffPerformance(cases, attempts, names);
  const keptRate = promises.made - promises.pending > 0 ? Math.round((promises.kept / (promises.made - promises.pending)) * 100) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections analytics"
        subtitle={latest ? `Latest sync: balances as of ${formatDateIST(latest.asOf)}.` : 'No syncs recorded yet.'}
        actions={<Link href={`${rolePrefix}/collections`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Outstanding</Link>}
      />

      {!latest ? (
        <p className="py-10 text-center text-sm text-zinc-500">History starts with the next complete Tally sync that includes bills.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Owed" value={formatCurrencyINR(latest.owed)} icon={<Wallet className="h-4 w-4" />} hint={delta === null ? undefined : `${delta >= 0 ? 'Up' : 'Down'} ${formatCurrencyINR(Math.abs(delta))} since the last sync`} />
            <StatCard label="Overdue" value={formatCurrencyINR(latest.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
            <StatCard label="Over 90 days" value={formatCurrencyINR(latest.d90Plus)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
            <StatCard label="Promises kept" value={keptRate === null ? 'None yet' : `${keptRate}%`} icon={<CheckCircle2 className="h-4 w-4" />} hint={`${promises.kept} kept, ${promises.missed} missed, ${promises.pending} pending`} />
          </div>

          <section className="space-y-2 rounded-xl border border-zinc-200 p-4">
            <h2 className="text-sm font-medium text-zinc-900">Trend</h2>
            <TrendChart points={history.map((h) => ({ asOf: h.asOf, owed: h.owed, overdue: h.overdue, d90Plus: h.d90Plus }))} />
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-zinc-900">By Tally group</h2>
            <div className="overflow-x-auto rounded-xl border border-zinc-200">
              <Table>
                <TableHeader><TableRow><TableHead>Group</TableHead><TableHead className="text-right">Clients owing</TableHead><TableHead className="text-right">Owed</TableHead><TableHead className="text-right">Overdue</TableHead><TableHead className="text-right">Over 90 days</TableHead></TableRow></TableHeader>
                <TableBody>
                  {latest.byGroup.map((g) => (
                    <TableRow key={g.group}>
                      <TableCell className="font-medium text-zinc-900">{g.group}</TableCell>
                      <TableCell className="text-right tabular-nums">{g.clients}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrencyINR(g.owed)}</TableCell>
                      <TableCell className="text-right tabular-nums text-zinc-500">{formatCurrencyINR(g.overdue)}</TableCell>
                      <TableCell className="text-right tabular-nums text-zinc-500">{g.d90Plus ? formatCurrencyINR(g.d90Plus) : ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-zinc-900">Follow-up performance</h2>
            {perStaff.length === 0 ? (
              <p className="text-sm text-zinc-500">No follow-up cases yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-200">
                <Table>
                  <TableHeader><TableRow><TableHead>Person</TableHead><TableHead className="text-right">Open cases</TableHead><TableHead className="text-right">Follow-ups logged</TableHead><TableHead className="text-right">Closed as paid</TableHead><TableHead className="text-right">Amount recovered</TableHead><TableHead className="text-right">Average days to close</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {perStaff.map((s) => (
                      <TableRow key={s.userId ?? 'none'}>
                        <TableCell className="font-medium text-zinc-900">{s.name}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.casesOpen}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.attempts}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.casesClosedPaid}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrencyINR(s.recoveredAmount)}</TableCell>
                        <TableCell className="text-right tabular-nums text-zinc-500">{s.avgDaysToClose ?? ''}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="text-xs text-zinc-500">A promise counts as kept when the case closes as paid within two days of the promised date. Amount recovered is what was owed when the case opened.</p>
          </section>
        </>
      )}
    </div>
  );
}
