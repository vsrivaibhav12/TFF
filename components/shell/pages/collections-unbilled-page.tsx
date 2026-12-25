import { DataList } from '@/components/list/DataList';
import { requireRole } from '@/lib/auth/require-role';
import { notFound } from 'next/navigation';
import { loadUnbilledInputs } from '@/lib/repositories/unbilled';
import { findUnbilled, DEFAULT_GAP_DAYS, DEFAULT_MIN_TASKS } from '@/lib/services/unbilled';
import { formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { BillingNav } from '@/components/billing/BillingNav';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { FileWarning, Briefcase } from 'lucide-react';

/** The financial year starts on 1 April. */
function fyStart(today: string): string {
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  return `${year}-04-01`;
}

const intParam = (v: string | undefined, fallback: number, max: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

export default async function CollectionsUnbilledPage({ rolePrefix, searchParams: searchParamsPromise }: { rolePrefix: string; searchParams: Promise<{ gap?: string; min?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  // Firm-wide money: super admin only, and a plain 404 for anyone else.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const inputs = await loadUnbilledInputs(fyStart(today));
  const gapDays = intParam(searchParams.gap, DEFAULT_GAP_DAYS, 365);
  const minTasksSince = intParam(searchParams.min, DEFAULT_MIN_TASKS, 50);
  const rows = findUnbilled({ ...inputs, today, gapDays, minTasksSince });
  const never = rows.filter((r) => r.flag === 'never_invoiced').length;

  return (
    <div className="space-y-6">
      <BillingNav rolePrefix={rolePrefix} current="unbilled" superAdmin />
      <PageHeader
        title="Unbilled work"
        subtitle="Clients with work completed this financial year but no recent invoice in Tally."
      />

      {inputs.linkedClientIds.size === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">Sync Tally and link clients to their ledgers first.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard label="Clients to check" value={rows.length} icon={<FileWarning className="h-4 w-4" />} tone="amber" />
            <StatCard label="Never invoiced this year" value={never} icon={<Briefcase className="h-4 w-4" />} tone="red" hint="Work completed, no invoice" />
            <StatCard label="Work after the last invoice" value={rows.length - never} icon={<Briefcase className="h-4 w-4" />} tone="amber" hint={`Last invoice ${gapDays} or more days ago, ${Math.max(1, minTasksSince)} or more tasks since`} />
          </div>

          <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
            <div className="space-y-1"><label htmlFor="gap" className="text-xs text-slate-500">Days since the last invoice</label><input id="gap" name="gap" type="number" min="0" max="365" defaultValue={gapDays} className="h-9 w-28 rounded-lg border border-slate-200 px-2" /></div>
            <div className="space-y-1"><label htmlFor="min" className="text-xs text-slate-500">Tasks since the last invoice</label><input id="min" name="min" type="number" min="1" max="50" defaultValue={Math.max(1, minTasksSince)} className="h-9 w-28 rounded-lg border border-slate-200 px-2" /></div>
            <button type="submit" className="h-9 rounded-lg border border-slate-200 px-3 hover:border-slate-300">Apply</button>
          </form>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">Nothing to check. Every client with completed work has a recent invoice.</p>
          ) : (
            <DataList id="unbilled" label="Unbilled work" noun={{ one: 'client', many: 'clients' }} fileName="unbilled-work"
              columns={[
                { id: 'client', label: 'Client', kind: 'text', width: 180, fixed: true, grow: true },
                { id: 'group', label: 'Group', kind: 'text', width: 125 },
                { id: 'why', label: 'Why', kind: 'text', width: 170 },
                { id: 'done', label: 'Tasks done', kind: 'amount', width: 85 },
                { id: 'last', label: 'Last completed', kind: 'date', width: 115 },
                { id: 'invoices', label: 'Invoices', kind: 'amount', width: 80, off: true },
                { id: 'invoiced', label: 'Invoiced', kind: 'amount', width: 85, money: true, total: true },
                { id: 'invoice', label: 'Last invoice', kind: 'date', width: 180 },
                { id: 'since', label: 'Tasks since', kind: 'amount', width: 88 },
              ]}
              rows={rows.map((r) => ({
                id: r.clientId, href: `${rolePrefix}/clients/${r.clientId}`,
                values: { client: r.name, group: r.groupName ?? null, why: r.flag === 'never_invoiced' ? 'No invoice this year' : 'Work after last invoice', done: r.tasksCompleted, last: r.lastCompleted, invoices: r.invoicesCount, invoiced: r.invoicedTotal || null, invoice: r.lastInvoice, since: r.tasksSinceLastInvoice },
                cells: {
                  why: <Badge variant={r.flag === 'never_invoiced' ? 'danger' : 'warning'}>{r.flag === 'never_invoiced' ? 'No invoice this year' : 'Work after last invoice'}</Badge>,
                  invoice: r.lastInvoice ? <span>{formatDateIST(r.lastInvoice)} ({r.daysSinceLastInvoice} days ago)</span> : undefined,
                },
              }))} />
          )}
          <p className="text-xs text-slate-500">
            This compares completed tasks with Tally sales invoices for each client. It is a prompt to check, not a verdict: a client may be
            billed yearly or on retainer. Clients not linked to a Tally ledger are not judged.
          </p>
        </>
      )}
    </div>
  );
}
