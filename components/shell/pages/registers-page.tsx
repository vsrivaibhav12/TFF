import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { listTeamUsers } from '@/lib/repositories/clients';
import { listRegisters } from '@/lib/repositories/registers';
import EmptyState from '@/components/sophistication/empty-state';
import { RegisterDialog, RegisterPicture } from '@/components/registers/RegisterDialog';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';

const WHO = { admins: 'Admins only', people: 'Chosen people', everyone: 'Everyone' };

/** The registers this person may open. */
export default async function RegistersPage({ base }: { base: string }) {
  const me = base === '/admin' ? await requireRole('admin') : await requireRole(['admin', 'team']);
  const isAdmin = me.role === 'admin';
  const [registers, team] = await Promise.all([listRegisters(), isAdmin ? listTeamUsers() : []]);
  const staff = team.map((u) => ({ value: u.id as string, label: (u.full_name || u.email) as string }));
  const create = isAdmin && registers && <RegisterDialog staff={staff}><Button size="sm" variant="teal"><Plus className="mr-1 h-4 w-4" />New register</Button></RegisterDialog>;
  const open = (registers ?? []).filter((r) => !r.is_archived);
  const closed = (registers ?? []).filter((r) => r.is_archived);
  const card = (r: (typeof open)[number]) => (
    <Link key={r.id} href={`${base}/registers/${r.id}`} className="tff-card flex items-start gap-3 p-4 transition-colors hover:border-slate-300">
      <span className="rounded-xl bg-slate-100 p-2.5 text-teal-600"><RegisterPicture icon={r.icon} className="h-5 w-5" /></span>
      <span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{r.name}</span>{r.note && <span className="line-clamp-2 text-sm text-slate-500">{r.note}</span>}<span className="block text-xs text-slate-500">{r.belongs_to === 'none' ? '' : `About ${r.belongs_to}s. `}{isAdmin ? WHO[r.access] : ''}</span></span>
    </Link>
  );
  return (
    <div className="space-y-5">
      <PageHeader title="Registers" subtitle="Lists of your own, worked on like a spreadsheet." actions={create || undefined} />
      {!registers ? <p className="tff-note border border-amber-200 bg-amber-50 text-slate-900">Registers need a database update first. A super admin can apply 2027-01-02-registers.sql.</p>
        : open.length === 0 ? <EmptyState variant="chart" title="No registers yet" body={isAdmin ? 'Make one for anything you still keep in Excel: notices received, agreements, office assets.' : 'An admin has not shared a register with you yet.'} />
          : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{open.map(card)}</div>}
      {isAdmin && closed.length > 0 && <section className="space-y-2" aria-label="Closed registers"><h2 className="text-sm font-medium text-slate-500">Closed</h2><div className="grid gap-3 opacity-70 sm:grid-cols-2 lg:grid-cols-3">{closed.map(card)}</div></section>}
    </div>
  );
}
