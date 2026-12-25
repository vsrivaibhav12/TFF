import { DataList } from '@/components/list/DataList';
import { requireRole } from '@/lib/auth/require-role';
import Link from 'next/link';
import { DockLink } from '@/components/shell/dock-link';
import { listTeamUsers } from '@/lib/repositories/clients';
import { PageHeader } from '@/components/ui/page-header';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ShieldCheck } from 'lucide-react';
import NewTeamMemberDialog from './new-member-dialog';
import RemoveMemberButton from './remove-member-button';
import EmptyState from '@/components/sophistication/empty-state';

export const dynamic = 'force-dynamic';

export default async function AdminTeamPage() {
  await requireRole('admin');
  const team = await listTeamUsers();
  const managerMap = new Map(team.map((u: any) => [u.id, u.full_name]));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Team"
        subtitle="Internal users with admin or team role. Create an account with admin-assigned credentials."
        actions={
          <>
            <Button variant="outline" asChild data-testid="manage-roles-btn">
              <Link href="/admin/team/roles">
                <ShieldCheck className="h-4 w-4 mr-1" /> Role templates
              </Link>
            </Button>
            <NewTeamMemberDialog team={team.map((u: any) => ({ id: u.id, full_name: u.full_name, email: u.email }))} />
          </>
        }
      />
      {team.length === 0 ? (
        <EmptyState title="No team members" body="Create the first team member to get started." variant="clients" />
      ) : (
        <DataList id="team" label="Team" noun={{ one: 'person', many: 'people' }} fileName="team-export" actionsWidth={60} start={{ density: 'comfortable' }}
          columns={[
            { id: 'name', label: 'Name', kind: 'text', width: 220, fixed: true, grow: true, group: false },
            { id: 'email', label: 'Email', kind: 'reference', width: 240 },
            { id: 'role', label: 'Role', kind: 'text', width: 100 },
            { id: 'manager', label: 'Manager', kind: 'text', width: 170 },
            { id: 'status', label: 'Status', kind: 'text', width: 100 },
          ]}
          rows={team.map((u: any) => ({
            id: u.id as string,
            values: { name: u.full_name, email: u.email, role: u.role === 'admin' ? 'Admin' : 'Team', manager: managerMap.get(u.reports_to) ?? null, status: u.is_active ? 'Active' : 'Inactive' },
            cells: {
              name: <DockLink item={{ type: 'team', id: u.id }} href={`/admin/team/${u.id}`} className="inline-flex items-center gap-2.5 font-medium text-slate-900 hover:text-teal-700" data-testid={`team-row-${u.id}`}><InitialsAvatar name={u.full_name} />{u.full_name}</DockLink>,
              role: <Badge variant={u.role === 'admin' ? 'teal' : 'outline'} className="capitalize">{u.role}</Badge>,
              status: u.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="warning">Inactive</Badge>,
            },
            actions: <RemoveMemberButton userId={u.id} isPrimeAdmin={u.is_prime_admin} />,
          }))} />
      )}
    </div>
  );
}
