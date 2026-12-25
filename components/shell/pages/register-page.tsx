import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Settings2 } from 'lucide-react';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { listAccessibleClients, listTeamUsers } from '@/lib/repositories/clients';
import { getRegister, listRegisterColumns, listRegisterPeople, listRegisterRows } from '@/lib/repositories/registers';
import { listSheetViews, readClock } from '@/lib/repositories/sheet-views';
import { listTasks } from '@/lib/repositories/tasks';
import { buildRegisterRows, mayEdit, REGISTER_LAYOUT } from '@/lib/services/registers';
import { normalizeLayout } from '@/lib/services/sheet/layout';
import { todayIST } from '@/lib/utils';
import BackButton from '@/components/sophistication/back-button';
import { RegisterBin } from '@/components/registers/RegisterBin';
import { RegisterDialog } from '@/components/registers/RegisterDialog';
import { RegisterSheetLoader } from '@/components/registers/RegisterSheetLoader';
import { OnComputer } from '@/components/sheet/OnComputer';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';

export interface RegisterPageProps { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

/** One register as a sheet. Row level security decides which rows come back. */
export default async function RegisterPage({ params, searchParams, base }: RegisterPageProps & { base: string }) {
  const me = base === '/admin' ? await requireRole('admin') : await requireRole(['admin', 'team']);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!z.guid().safeParse(id).success) notFound();
  const inBin = query.bin === '1';
  const readAt = readClock();
  const register = await getRegister(id);
  if (!register) notFound();
  const [custom, chosen, rows, views, team, subjects] = await Promise.all([
    listRegisterColumns(id), listRegisterPeople(id), listRegisterRows(id, inBin), listSheetViews(`register:${id}`), listTeamUsers(),
    inBin || register.belongs_to === 'none' ? [] : register.belongs_to === 'client'
      ? listAccessibleClients({ fields: ['id', 'business_name'] }).then((l) => l.map((c) => ({ value: c.id as string, label: c.business_name as string })))
      : listTasks({ status: ['pending', 'in_progress'], limit: 1000 }).then((l) => l.map((t: any) => ({ value: t.id as string, label: [t.title, t.clients?.business_name].filter(Boolean).join(', ') }))),
  ]);
  const canEdit = mayEdit(me, register, chosen);
  const isAdmin = me.role === 'admin';
  const names = new Map(team.map((u) => [u.id as string, (u.full_name || u.email) as string]));
  const people = [...names].map(([value, label]) => ({ value, label }));
  const here = `${base}/registers/${id}`;
  const records = buildRegisterRows(rows, custom);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <PageHeader title={inBin ? `${register.name}: bin` : register.name} subtitle={register.is_archived ? 'This register is closed. It can be looked at but not changed.' : register.note || undefined} actions={(
          <>
            {canEdit && !inBin && <Button size="sm" variant="ghost" asChild><Link href={`${here}?bin=1`}>Bin</Link></Button>}
            {isAdmin && <RegisterDialog register={register} people={chosen} staff={people}><Button size="sm" variant="outline"><Settings2 className="mr-1 h-4 w-4" />Set up</Button></RegisterDialog>}
          </>
        )} />
        <BackButton href={inBin ? here : `${base}/registers`} label={inBin ? `Back to ${register.name}` : 'Registers'} />
      </div>
      {inBin ? (canEdit ? <RegisterBin registerId={id} rows={records.map((r) => ({ id: r.id, name: String(r.values.title ?? r.values.task ?? r.values.client ?? 'Row'), about: String(r.values.client ?? '') }))} /> : <p className="text-sm text-slate-500">Only people who can change this register can open its bin.</p>) : (
        <OnComputer href={`${base}/registers`} label="Back to registers">
          <RegisterSheetLoader key={id} register={register} rows={records} readAt={readAt} custom={custom} people={people} subjects={subjects} canEdit={canEdit} meId={me.id} isAdmin={isAdmin} today={todayIST()}
            views={views.map((v) => ({ ...v, owner_name: names.get(v.owner_id) ?? null, layout: normalizeLayout(v.layout, REGISTER_LAYOUT) }))} />
        </OnComputer>
      )}
    </div>
  );
}
