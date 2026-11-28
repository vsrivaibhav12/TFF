import Link from 'next/link';
import { Wallet, Clock, AlertTriangle, Users, ShieldAlert } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { buildOutstanding } from '@/lib/services/collections-view';
import { AGE_BUCKETS, type AgeBucket } from '@/lib/services/collections-math';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { StatCard } from '@/components/ui/stat-card';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/sophistication/empty-state';

export const dynamic = 'force-dynamic';

export const BUCKET_LABEL: Record<AgeBucket, string> = {
  not_due: 'Not due', d1_30: '1 to 30 days', d31_60: '31 to 60 days', d61_90: '61 to 90 days', d90_plus: 'Over 90 days',
};
const BUCKET_COLOR: Record<AgeBucket, string> = {
  not_due: 'bg-zinc-300', d1_30: 'bg-yellow-400', d31_60: 'bg-amber-500', d61_90: 'bg-orange-600', d90_plus: 'bg-red-600',
};

interface Props {
  rolePrefix: string;
  searchParams: { q?: string; group?: string; check?: string };
}

export default async function CollectionsPage({ rolePrefix, searchParams }: Props) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'collections.view');

  const [inputs, canSeeReports] = await Promise.all([loadOutstandingInputs(), hasCapability(me, 'collections.reports')]);
  const asOf = inputs.asOf ?? todayIST();
  const all = buildOutstanding({ asOf, clients: inputs.clients, ledgers: inputs.ledgers, bills: inputs.bills });

  const q = (searchParams.q ?? '').trim().toLowerCase();
  const group = searchParams.group ?? '';
  const onlyCheck = searchParams.check === '1';
  const groups = [...new Set(all.clients.map((c) => c.groupName).filter((g): g is string => !!g))].sort();
  const rows = all.clients.filter((c) =>
    (!q || c.name.toLowerCase().includes(q)) &&
    (!group || c.groupName === group) &&
    (!onlyCheck || c.summary.reconciles === false));

  const t = all.totals;
  const overdue = t.buckets.d1_30 + t.buckets.d31_60 + t.buckets.d61_90 + t.buckets.d90_plus;

  if (inputs.ledgers.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Collections" subtitle="What clients owe, from Tally." />
        <EmptyState
          title="No Tally data yet"
          body="A super admin needs to sync Tally and link clients to their ledgers before balances appear here."
          variant="clients"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        subtitle={`What clients owe, from Tally. Balances as of ${formatDateIST(asOf)}.`}
        actions={
          <div className="flex gap-2">
            <Link href={`${rolePrefix}/collections/follow-ups`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Follow-ups</Link>
            {canSeeReports && <Link href={`${rolePrefix}/collections/analytics`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Analytics</Link>}
            {canSeeReports && <Link href={`${rolePrefix}/collections/unbilled`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Unbilled work</Link>}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total owed" value={formatCurrencyINR(t.owed)} icon={<Wallet className="h-4 w-4" />} hint={`${t.clientsOwing} clients`} />
        <StatCard label="Overdue" value={formatCurrencyINR(overdue)} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <StatCard label="Over 90 days" value={formatCurrencyINR(t.buckets.d90_plus)} icon={<AlertTriangle className="h-4 w-4" />} tone="red" />
        <StatCard label="Bills to check" value={t.notReconciling} icon={<ShieldAlert className="h-4 w-4" />} tone="warning" hint="Bills do not match the ledger" />
      </div>

      {t.owed > 0 && (
        <div className="rounded-xl border border-zinc-200 p-4">
          <div className="mb-2 text-sm font-medium text-zinc-900">Ageing</div>
          <div className="flex h-3 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label="Ageing of amounts owed">
            {AGE_BUCKETS.map((b) => t.buckets[b] > 0 && (
              <div key={b} className={BUCKET_COLOR[b]} style={{ width: `${(t.buckets[b] / t.owed) * 100}%` }} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-500">
            {AGE_BUCKETS.map((b) => (
              <span key={b} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${BUCKET_COLOR[b]}`} />
                {BUCKET_LABEL[b]} {formatCurrencyINR(t.buckets[b])}
              </span>
            ))}
          </div>
        </div>
      )}

      <form method="get" className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={searchParams.q ?? ''} placeholder="Search client" className="h-9 w-64 rounded-lg border border-zinc-200 px-3 text-sm" />
        <select name="group" defaultValue={group} className="h-9 rounded-lg border border-zinc-200 px-2 text-sm">
          <option value="">All groups</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-zinc-600">
          <input type="checkbox" name="check" value="1" defaultChecked={onlyCheck} /> Only bills to check
        </label>
        <button type="submit" className="h-9 rounded-lg border border-zinc-200 px-3 text-sm hover:border-zinc-300">Apply</button>
      </form>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">No clients match.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Group</TableHead>
                <TableHead className="text-right">Owed</TableHead>
                {AGE_BUCKETS.map((b) => <TableHead key={b} className="text-right hidden lg:table-cell">{BUCKET_LABEL[b]}</TableHead>)}
                <TableHead className="text-right">Oldest overdue</TableHead>
                <TableHead>Check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.clientId}>
                  <TableCell className="font-medium text-zinc-900">
                    <Link href={`${rolePrefix}/collections/${c.clientId}`} className="hover:text-teal-700">{c.name}</Link>
                  </TableCell>
                  <TableCell className="text-zinc-500">{c.groupName ?? 'None'}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCurrencyINR(c.summary.owed)}</TableCell>
                  {AGE_BUCKETS.map((b) => (
                    <TableCell key={b} className="text-right tabular-nums text-zinc-500 hidden lg:table-cell">{c.summary.buckets[b] ? formatCurrencyINR(c.summary.buckets[b]) : ''}</TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums text-zinc-500">{c.summary.oldestOverdueDays > 0 ? `${c.summary.oldestOverdueDays} days` : ''}</TableCell>
                  <TableCell>{c.summary.reconciles === false ? <Badge variant="warning">Check bills</Badge> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-zinc-500"><Users className="mr-1 inline h-3 w-3" />{rows.length} of {all.clients.length} clients shown.</p>
    </div>
  );
}
