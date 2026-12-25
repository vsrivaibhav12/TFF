import { redirect } from 'next/navigation';
import { canOpenClients } from '@/lib/auth/client-access';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { listAccessibleClients, listTeamUsers } from '@/lib/repositories/clients';
import { listSheetViews, readClock } from '@/lib/repositories/sheet-views';
import { listClientValues, listTrackerColumns } from '@/lib/repositories/trackers';
import { buildClientRows, CLIENT_FIELDS, CLIENT_LAYOUT, sheetYears } from '@/lib/services/client-sheet';
import { normalizeLayout } from '@/lib/services/sheet/layout';
import { todayIST } from '@/lib/utils';
import BackButton from '@/components/sophistication/back-button';
import { PageHeader } from '@/components/ui/page-header';
import { OnComputer } from '@/components/sheet/OnComputer';
import { ClientSheetLoader } from '@/components/clients/sheet/ClientSheetLoader';

/** The clients sheet: contact details and the firm's own columns for every client the person may see. */
export default async function ClientSheetPage({ rolePrefix }: { rolePrefix: string; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = rolePrefix === '/admin' ? await requireRole('admin') : await requireRole(['admin', 'team']);
  if (!(await canOpenClients(me))) redirect(`${rolePrefix}?access=clients.read.all`);
  const today = todayIST();
  const readAt = readClock();
  const [clients, columns, canEdit, team, views] = await Promise.all([listAccessibleClients({ fields: CLIENT_FIELDS }), listTrackerColumns(), hasCapability(me, 'clients.edit'), listTeamUsers(), listSheetViews('client_sheet')]);
  const custom = (columns ?? []).filter((c) => c.scope !== 'job');
  const values = custom.length > 0 ? await listClientValues(clients.map((c) => c.id as string)) : [];
  const names = new Map(team.map((u) => [u.id as string, (u.full_name || u.email) as string]));
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <PageHeader title="Clients sheet" subtitle="Contact details and your own columns, for every client you can see." />
        <BackButton href={`${rolePrefix}/clients`} label="Back to clients" />
      </div>
      <OnComputer href={`${rolePrefix}/clients`} label="Open the clients list instead">
        <ClientSheetLoader rows={buildClientRows(clients, values, custom)} readAt={readAt} custom={custom} people={[...names].map(([value, label]) => ({ value, label }))}
          views={views.map((v) => ({ ...v, owner_name: names.get(v.owner_id) ?? null, layout: normalizeLayout(v.layout, CLIENT_LAYOUT) }))} canEdit={canEdit} years={sheetYears(today)} meId={me.id} isAdmin={me.role === 'admin'} today={today} />
      </OnComputer>
    </div>
  );
}
