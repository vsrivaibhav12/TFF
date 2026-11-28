import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { parseParams, IdParamSchema } from '@/lib/validation/params';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { getOpenCaseForClient, listAttempts } from '@/lib/repositories/collection-cases';
import { listTeamUsers } from '@/lib/repositories/clients';
import { CasePanel } from '@/components/collections/CasePanel';
import { buildOutstanding } from '@/lib/services/collections-view';
import { AGE_BUCKETS, type AgeBucket } from '@/lib/services/collections-math';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export const dynamic = 'force-dynamic';

const BUCKET_LABEL: Record<AgeBucket, string> = {
  not_due: 'Not due', d1_30: '1 to 30 days', d31_60: '31 to 60 days', d61_90: '61 to 90 days', d90_plus: 'Over 90 days',
};

interface Props {
  params: { id: string };
  rolePrefix: string;
}

export default async function CollectionsClientPage({ params, rolePrefix }: Props) {
  const { id } = parseParams(params, IdParamSchema);
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'collections.view');

  const inputs = await loadOutstandingInputs({ clientId: id });
  const asOf = inputs.asOf ?? todayIST();
  const view = buildOutstanding({ asOf, clients: inputs.clients, ledgers: inputs.ledgers, bills: inputs.bills });
  const client = inputs.clients[0];
  if (!client) notFound();
  const out = view.clients[0];

  const [canManage, activeCase, staffRows] = await Promise.all([
    hasCapability(me, 'collections.manage'),
    getOpenCaseForClient(id),
    listTeamUsers(),
  ]);
  const attempts = activeCase ? await listAttempts(activeCase.id) : [];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center gap-2">
        <Link href={`${rolePrefix}/collections`} className="text-sm text-zinc-500 hover:text-zinc-900" aria-label="Back to collections">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="tff-page-title">{client.name}</h1>
          <p className="tff-page-subtitle">{client.groupName ?? 'No group'}. Balances as of {formatDateIST(asOf)}.</p>
        </div>
      </div>

      <CasePanel
        clientId={id}
        owed={out?.summary.owed ?? 0}
        today={todayIST()}
        currentUserId={me.id}
        canManage={canManage}
        staff={staffRows.map((s: any) => ({ id: s.id, name: s.full_name }))}
        activeCase={activeCase}
        attempts={attempts}
      />

      {!out ? (
        <p className="py-10 text-center text-sm text-zinc-500">Nothing is owed by this client.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 p-4"><div className="text-xs text-zinc-500">Owed</div><div className="mt-1 text-xl font-semibold tabular-nums">{formatCurrencyINR(out.summary.owed)}</div></div>
            <div className="rounded-xl border border-zinc-200 p-4"><div className="text-xs text-zinc-500">Unapplied credit</div><div className="mt-1 text-xl font-semibold tabular-nums">{formatCurrencyINR(out.summary.credit)}</div></div>
            <div className="rounded-xl border border-zinc-200 p-4"><div className="text-xs text-zinc-500">Oldest overdue</div><div className="mt-1 text-xl font-semibold tabular-nums">{out.summary.oldestOverdueDays > 0 ? `${out.summary.oldestOverdueDays} days` : 'None'}</div></div>
            <div className="rounded-xl border border-zinc-200 p-4"><div className="text-xs text-zinc-500">Open bills</div><div className="mt-1 text-xl font-semibold tabular-nums">{out.summary.billCount}</div></div>
          </div>

          {out.ledgers.map((l) => (
            <section key={l.guid} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-zinc-900">{l.name}</h2>
                {l.summary.reconciles === false && (
                  <Badge variant="warning">
                    Bills {formatCurrencyINR(l.summary.net)} do not match the ledger {formatCurrencyINR(l.summary.ledgerBalance ?? 0)}
                  </Badge>
                )}
              </div>
              {l.summary.bills.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-zinc-200">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Bill</TableHead><TableHead>Bill date</TableHead><TableHead>Due date</TableHead>
                        <TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Days overdue</TableHead><TableHead>Age</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {l.summary.bills.map((b) => (
                        <TableRow key={b.reference}>
                          <TableCell className="font-medium text-zinc-900">{b.reference}{b.isAdvance ? <span className="ml-2 text-xs text-zinc-500">Advance</span> : null}</TableCell>
                          <TableCell className="text-zinc-500">{formatDateIST(b.billDate)}</TableCell>
                          <TableCell className="text-zinc-500">{formatDateIST(b.dueDate)}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.amount < 0 ? `${formatCurrencyINR(-b.amount)} credit` : formatCurrencyINR(b.amount)}</TableCell>
                          <TableCell className="text-right tabular-nums text-zinc-500">{b.amount > 0 && b.daysOverdue > 0 ? b.daysOverdue : ''}</TableCell>
                          <TableCell className="text-zinc-500">{b.amount > 0 ? BUCKET_LABEL[b.bucket] : ''}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          ))}
          <p className="text-xs text-zinc-500">Ageing uses each bill&apos;s due date from Tally. Buckets: {AGE_BUCKETS.map((b) => BUCKET_LABEL[b]).join(', ')}.</p>
        </>
      )}
    </div>
  );
}
