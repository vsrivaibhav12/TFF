import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect, hasCapability } from '@/lib/auth/require-capability';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { listOpenCasesWithNames } from '@/lib/repositories/collection-cases';
import { buildOutstanding } from '@/lib/services/collections-view';
import { followUpState, promiseBroken, suggestCases, type CaseStatus } from '@/lib/services/collections-cases';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export const dynamic = 'force-dynamic';

interface Props {
  rolePrefix: string;
  searchParams: { mine?: string };
}

const STATUS_LABEL: Record<CaseStatus, string> = { open: 'Open', promised: 'Promised', escalated: 'Escalated', closed: 'Closed' };

export default async function CollectionsFollowUpsPage({ rolePrefix, searchParams }: Props) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'collections.view');

  const today = todayIST();
  const mine = searchParams.mine === '1';
  const [cases, inputs, canManage] = await Promise.all([listOpenCasesWithNames(), loadOutstandingInputs(), hasCapability(me, 'collections.manage')]);
  const view = buildOutstanding({ asOf: inputs.asOf ?? today, clients: inputs.clients, ledgers: inputs.ledgers, bills: inputs.bills });
  const owedByClient = new Map(view.clients.map((c) => [c.clientId, c.summary.owed]));

  const shown = cases.filter((c) => !mine || c.assignedTo === me.id);
  const rank = (c: (typeof cases)[number]) => (promiseBroken(c, today) ? 0 : followUpState(c.nextFollowUpDate, today) === 'overdue' ? 1 : followUpState(c.nextFollowUpDate, today) === 'today' ? 2 : 3);
  const sorted = [...shown].sort((a, b) => rank(a) - rank(b) || (a.nextFollowUpDate ?? '9999').localeCompare(b.nextFollowUpDate ?? '9999') || a.clientName.localeCompare(b.clientName));

  const openClients = new Set(cases.map((c) => c.clientId));
  const suggestions = canManage ? suggestCases(view.clients, (id) => openClients.has(id)).slice(0, 25) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        subtitle="Open cases on overdue clients, most urgent first."
        actions={
          <div className="flex gap-2 text-sm">
            <Link href={`${rolePrefix}/collections/follow-ups`} className={`rounded-lg border px-3 py-1.5 ${mine ? 'border-zinc-200 text-zinc-600' : 'border-teal-600 text-teal-700'}`}>All cases</Link>
            <Link href={`${rolePrefix}/collections/follow-ups?mine=1`} className={`rounded-lg border px-3 py-1.5 ${mine ? 'border-teal-600 text-teal-700' : 'border-zinc-200 text-zinc-600'}`}>My cases</Link>
          </div>
        }
      />

      {sorted.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">No open follow-up cases{mine ? ' assigned to you' : ''}.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead><TableHead>Status</TableHead><TableHead>Assigned to</TableHead>
                <TableHead>Next follow-up</TableHead><TableHead>Promise</TableHead><TableHead className="text-right">Owed now</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((c) => {
                const due = followUpState(c.nextFollowUpDate, today);
                const broken = promiseBroken(c, today);
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium text-zinc-900"><Link href={`${rolePrefix}/collections/${c.clientId}`} className="hover:text-teal-700">{c.clientName}</Link></TableCell>
                    <TableCell>
                      <Badge variant={c.status === 'escalated' ? 'danger' : c.status === 'promised' ? 'teal' : 'default'}>{STATUS_LABEL[c.status]}</Badge>
                      {broken && <Badge variant="danger" className="ml-1">Promise missed</Badge>}
                    </TableCell>
                    <TableCell className="text-zinc-500">{c.assigneeName ?? 'Unassigned'}</TableCell>
                    <TableCell className={due === 'overdue' ? 'text-red-600' : due === 'today' ? 'text-amber-600' : 'text-zinc-500'}>
                      {c.nextFollowUpDate ? formatDateIST(c.nextFollowUpDate) : 'Not set'}{due === 'overdue' ? ' (overdue)' : due === 'today' ? ' (today)' : ''}
                    </TableCell>
                    <TableCell className="text-zinc-500">{c.promiseDate ? `${formatDateIST(c.promiseDate)}${c.promiseAmount ? `, ${formatCurrencyINR(c.promiseAmount)}` : ''}` : ''}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrencyINR(owedByClient.get(c.clientId) ?? 0)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {canManage && suggestions.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-zinc-900">Suggested: overdue clients with no case</h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Client</TableHead><TableHead>Priority</TableHead><TableHead className="text-right">Owed</TableHead><TableHead className="text-right">Oldest overdue</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {suggestions.map((s) => (
                  <TableRow key={s.clientId}>
                    <TableCell className="font-medium text-zinc-900"><Link href={`${rolePrefix}/collections/${s.clientId}`} className="hover:text-teal-700">{s.name}</Link></TableCell>
                    <TableCell><Badge variant={s.priority === 'high' ? 'danger' : s.priority === 'medium' ? 'warning' : 'default'}>{s.priority === 'high' ? 'High' : s.priority === 'medium' ? 'Medium' : 'Low'}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrencyINR(s.owed)}</TableCell>
                    <TableCell className="text-right tabular-nums text-zinc-500">{s.oldestOverdueDays} days</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </div>
  );
}
