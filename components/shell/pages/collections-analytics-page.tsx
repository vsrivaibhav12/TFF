import { requireRole } from '@/lib/auth/require-role';
import { notFound } from 'next/navigation';
import { listAttemptFacts, listCaseFacts, listHistory } from '@/lib/repositories/collections-analytics';
import { listTeamUsers } from '@/lib/repositories/clients';
import { promiseStats, staffPerformance } from '@/lib/services/collections-analytics';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { DataList } from '@/components/list/DataList';
import { BillingNav } from '@/components/billing/BillingNav';
import { StatCard } from '@/components/ui/stat-card';
import { TrendChart } from '@/components/collections/TrendChart';
import { Wallet, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';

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
      <BillingNav rolePrefix={rolePrefix} current="analytics" superAdmin />
      <PageHeader
        title="Collections analytics"
        subtitle={latest ? `Latest sync: balances as of ${formatDateIST(latest.asOf)}.` : 'No syncs recorded yet.'}
      />

      {!latest ? (
        <p className="py-10 text-center text-sm text-slate-500">History starts with the next complete Tally sync that includes bills.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Owed" value={formatCurrencyINR(latest.owed)} icon={<Wallet className="h-4 w-4" />} hint={delta === null ? undefined : `${delta >= 0 ? 'Up' : 'Down'} ${formatCurrencyINR(Math.abs(delta))} since the last sync`} />
            <StatCard label="Overdue" value={formatCurrencyINR(latest.overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
            <StatCard label="Over 90 days" value={formatCurrencyINR(latest.d90Plus)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
            <StatCard label="Promises kept" value={keptRate === null ? 'None yet' : `${keptRate}%`} icon={<CheckCircle2 className="h-4 w-4" />} hint={`${promises.kept} kept, ${promises.missed} missed, ${promises.pending} pending`} />
          </div>

          <p className="text-xs text-slate-500">Advances and payments not yet matched to a bill are taken off here, oldest bills first. The Billing page shows every open bill in full, so its totals can be higher.</p>

          <section className="space-y-2 tff-card p-4">
            <h2 className="text-sm font-medium text-slate-900">Trend</h2>
            <TrendChart points={history.map((h) => ({ asOf: h.asOf, owed: h.owed, overdue: h.overdue, d90Plus: h.d90Plus }))} />
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-slate-900">By Tally group</h2>
            <DataList id="collections-by-group" label="By Tally group" noun={{ one: 'group', many: 'groups' }} fileName="owed-by-group"
              columns={[
                { id: 'group', label: 'Group', kind: 'text', width: 240, fixed: true, grow: true, group: false },
                { id: 'clients', label: 'Clients owing', kind: 'amount', width: 120, total: true },
                { id: 'owed', label: 'Owed', kind: 'amount', width: 150, money: true, total: true },
                { id: 'overdue', label: 'Overdue', kind: 'amount', width: 150, money: true, total: true },
                { id: 'd90', label: 'Over 90 days', kind: 'amount', width: 150, money: true, total: true },
              ]}
              rows={latest.byGroup.map((g) => ({ id: g.group, values: { group: g.group, clients: g.clients, owed: g.owed, overdue: g.overdue, d90: g.d90Plus || null } }))} />
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-slate-900">Follow-up performance</h2>
            {perStaff.length === 0 ? (
              <p className="text-sm text-slate-500">No follow-up cases yet.</p>
            ) : (
              <DataList id="collections-by-person" label="Follow-up performance" noun={{ one: 'person', many: 'people' }} fileName="follow-up-performance"
                columns={[
                  { id: 'person', label: 'Person', kind: 'text', width: 200, fixed: true, grow: true, group: false },
                  { id: 'open', label: 'Open cases', kind: 'amount', width: 110, total: true },
                  { id: 'logged', label: 'Follow-ups logged', kind: 'amount', width: 150, total: true },
                  { id: 'paid', label: 'Closed as paid', kind: 'amount', width: 130, total: true },
                  { id: 'recovered', label: 'Amount recovered', kind: 'amount', width: 160, money: true, total: true },
                  { id: 'days', label: 'Average days to close', kind: 'amount', width: 170 },
                ]}
                rows={perStaff.map((s) => ({ id: s.userId ?? 'none', values: { person: s.name, open: s.casesOpen, logged: s.attempts, paid: s.casesClosedPaid, recovered: s.recoveredAmount, days: s.avgDaysToClose ?? null } }))} />
            )}
            <p className="text-xs text-slate-500">A promise counts as kept when the case closes as paid within two days of the promised date. Amount recovered is what was owed when the case opened.</p>
          </section>
        </>
      )}
    </div>
  );
}
