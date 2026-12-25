import { Plus } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { RuleCard } from '@/components/rules/RuleCard';
import { RuleDialog } from '@/components/rules/RuleDialog';
import EmptyState from '@/components/sophistication/empty-state';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { listTeamUsers } from '@/lib/repositories/clients';
import { listRegisters } from '@/lib/repositories/registers';
import { listRules } from '@/lib/repositories/rules';
import { nounOf } from '@/lib/services/rule-sources';
import { ruleColumns } from '@/lib/services/rule-service';
import { ruleSchema, ruleSentence } from '@/lib/services/rules';

export const dynamic = 'force-dynamic';
/** Run now works from this page and may take a while. */
export const maxDuration = 60;

export default async function RulesPage() {
  await requireRole('admin');
  const [rules, registers, team] = await Promise.all([listRules(), listRegisters(), listTeamUsers()]);
  const staff = team.map((u) => ({ value: u.id as string, label: (u.full_name || u.email) as string }));
  const sources = [{ value: 'bills', label: 'Bills' }, { value: 'tasks', label: 'Tasks' }, { value: 'clients', label: 'Clients' }, ...(registers ?? []).filter((r) => !r.is_archived).map((r) => ({ value: `register:${r.id}`, label: `Register: ${r.name}` }))];
  const used = [...new Set((rules ?? []).map((r) => r.source))];
  const columns = new Map(await Promise.all(used.map(async (s) => [s, await ruleColumns(s)] as const)));
  const people = new Map(staff.map((s) => [s.value, s.label]));
  const sentence = (r: NonNullable<typeof rules>[number]) => { const d = ruleSchema.safeParse(r.definition); return d.success ? ruleSentence(d.data, columns.get(r.source) ?? [], people, nounOf(r.source).one) : 'This rule cannot be read. Make it again.'; };
  return (
    <div className="space-y-6">
      <PageHeader title="Rules" subtitle="When something happens, tell someone, assign it or fill in a column." actions={rules ? <RuleDialog sources={sources} staff={staff}><Button size="sm" variant="teal"><Plus className="mr-1 h-4 w-4" />New rule</Button></RuleDialog> : undefined} />
      {!rules ? <p className="tff-note border border-amber-200 bg-amber-50 text-slate-900">Rules need a database update first. A super admin can apply 2027-01-03-rules.sql.</p>
        : rules.length === 0 ? <EmptyState variant="chart" title="No rules yet" body="For example: 7 days after a bill is due, if more than 50,000 is open, tell the admins." />
          : <ul className="space-y-3">{rules.map((r) => <RuleCard key={r.id} rule={r} sentence={sentence(r)} about={sources.find((s) => s.value === r.source)?.label ?? 'A register that is closed'} sources={sources} staff={staff} />)}</ul>}
    </div>
  );
}
