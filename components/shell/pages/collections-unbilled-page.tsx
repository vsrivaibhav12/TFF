import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { loadUnbilledInputs } from '@/lib/repositories/unbilled';
import { findUnbilled, DEFAULT_GAP_DAYS, DEFAULT_MIN_TASKS } from '@/lib/services/unbilled';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FileWarning, Briefcase } from 'lucide-react';

export const dynamic = 'force-dynamic';

/** The financial year starts on 1 April. */
function fyStart(today: string): string {
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  return `${year}-04-01`;
}

const intParam = (v: string | undefined, fallback: number, max: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

export default async function CollectionsUnbilledPage({ rolePrefix, searchParams }: { rolePrefix: string; searchParams: { gap?: string; min?: string } }) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'collections.reports');
  // The report reads every client's tasks, so anyone who is not an admin also needs to see all tasks and all clients.
  if (me.role !== 'admin') {
    await requireCapabilityOrRedirect(me, 'tasks.view');
    await requireCapabilityOrRedirect(me, 'clients.read.all');
  }

  const today = todayIST();
  const inputs = await loadUnbilledInputs(fyStart(today));
  const gapDays = intParam(searchParams.gap, DEFAULT_GAP_DAYS, 365);
  const minTasksSince = intParam(searchParams.min, DEFAULT_MIN_TASKS, 50);
  const rows = findUnbilled({ ...inputs, today, gapDays, minTasksSince });
  const never = rows.filter((r) => r.flag === 'never_invoiced').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Unbilled work"
        subtitle="Clients with work completed this financial year but no recent invoice in Tally."
        actions={<Link href={`${rolePrefix}/collections/analytics`} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-zinc-300">Analytics</Link>}
      />

      {inputs.linkedClientIds.size === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">Sync Tally and link clients to their ledgers first.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard label="Clients to check" value={rows.length} icon={<FileWarning className="h-4 w-4" />} tone="amber" />
            <StatCard label="Never invoiced this year" value={never} icon={<Briefcase className="h-4 w-4" />} tone="red" hint="Work completed, no invoice" />
            <StatCard label="Work after the last invoice" value={rows.length - never} icon={<Briefcase className="h-4 w-4" />} tone="amber" hint={`Last invoice ${gapDays} or more days ago, ${Math.max(1, minTasksSince)} or more tasks since`} />
          </div>

          <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
            <div className="space-y-1"><label htmlFor="gap" className="text-xs text-zinc-500">Days since the last invoice</label><input id="gap" name="gap" type="number" min="0" max="365" defaultValue={gapDays} className="h-9 w-28 rounded-lg border border-zinc-200 px-2" /></div>
            <div className="space-y-1"><label htmlFor="min" className="text-xs text-zinc-500">Tasks since the last invoice</label><input id="min" name="min" type="number" min="1" max="50" defaultValue={Math.max(1, minTasksSince)} className="h-9 w-28 rounded-lg border border-zinc-200 px-2" /></div>
            <button type="submit" className="h-9 rounded-lg border border-zinc-200 px-3 hover:border-zinc-300">Apply</button>
          </form>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-zinc-500">Nothing to check. Every client with completed work has a recent invoice.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead><TableHead>Group</TableHead><TableHead>Why</TableHead>
                    <TableHead className="text-right">Tasks completed</TableHead><TableHead>Last completed</TableHead>
                    <TableHead className="text-right">Invoices</TableHead><TableHead>Last invoice</TableHead><TableHead className="text-right">Tasks since</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.clientId}>
                      <TableCell className="font-medium text-zinc-900">{r.name}</TableCell>
                      <TableCell className="text-zinc-500">{r.groupName ?? 'None'}</TableCell>
                      <TableCell><Badge variant={r.flag === 'never_invoiced' ? 'danger' : 'warning'}>{r.flag === 'never_invoiced' ? 'No invoice this year' : 'Work after last invoice'}</Badge></TableCell>
                      <TableCell className="text-right tabular-nums">{r.tasksCompleted}</TableCell>
                      <TableCell className="text-zinc-500">{formatDateIST(r.lastCompleted)}</TableCell>
                      <TableCell className="text-right tabular-nums text-zinc-500">{r.invoicesCount ? `${r.invoicesCount}, ${formatCurrencyINR(r.invoicedTotal)}` : 'None'}</TableCell>
                      <TableCell className="text-zinc-500">{r.lastInvoice ? `${formatDateIST(r.lastInvoice)} (${r.daysSinceLastInvoice} days ago)` : 'None'}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.tasksSinceLastInvoice}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="text-xs text-zinc-500">
            This compares completed tasks with Tally sales invoices for each client. It is a prompt to check, not a verdict: a client may be
            billed yearly or on retainer. Clients not linked to a Tally ledger are not judged.
          </p>
        </>
      )}
    </div>
  );
}
