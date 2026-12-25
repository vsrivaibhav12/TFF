import Link from 'next/link';
import { Plus } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { listTeamUsers } from '@/lib/repositories/clients';
import { listRegisters } from '@/lib/repositories/registers';
import { DataList } from '@/components/list/DataList';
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
  const list = (id: string, label: string, rows: typeof open) => (
    <DataList id={id} label={label} noun={{ one: 'register', many: 'registers' }} heights={{ compact: 48, comfortable: 60 }} start={{ density: 'comfortable' }} search="Search registers"
      columns={[
        { id: 'name', label: 'Register', kind: 'text', width: 260, fixed: true, grow: true, group: false },
        { id: 'note', label: 'What it is for', kind: 'text', width: 320, grow: true, group: false },
        { id: 'about', label: 'About', kind: 'text', width: 120 },
        ...(isAdmin ? [{ id: 'who', label: 'Who can open it', kind: 'text' as const, width: 150 }] : []),
      ]}
      rows={rows.map((r) => ({
        id: r.id, href: `${base}/registers/${r.id}`,
        values: { name: r.name, note: r.note || null, about: r.belongs_to === 'none' ? null : r.belongs_to === 'client' ? 'Clients' : 'Tasks', who: WHO[r.access] },
        cells: { name: <Link href={`${base}/registers/${r.id}`} className="flex min-w-0 items-center gap-3 font-medium text-slate-900 hover:text-teal-700"><span className="rounded-lg bg-slate-100 p-2 text-teal-600"><RegisterPicture icon={r.icon} className="h-4 w-4" /></span><span className="truncate">{r.name}</span></Link> },
      }))} />
  );
  return (
    <div className="space-y-5">
      <PageHeader title="Registers" subtitle="Lists of your own, worked on like a spreadsheet." actions={create || undefined} />
      {!registers ? <p className="tff-note border border-amber-200 bg-amber-50 text-slate-900">Registers need a database update first. A super admin can apply 2027-01-02-registers.sql.</p>
        : open.length === 0 ? <EmptyState variant="chart" title="No registers yet" body={isAdmin ? 'Make one for anything you still keep in Excel: notices received, agreements, office assets.' : 'An admin has not shared a register with you yet.'} />
          : list('registers', 'Registers', open)}
      {isAdmin && closed.length > 0 && <section className="space-y-2" aria-label="Closed registers"><h2 className="text-sm font-medium text-slate-500">Closed</h2>{list('registers-closed', 'Closed registers', closed)}</section>}
    </div>
  );
}
