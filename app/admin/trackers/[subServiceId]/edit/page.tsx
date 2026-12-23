import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { listTeamUsers } from '@/lib/repositories/clients';
import { countOpenTasks, getTrackerService, listTemplateStages, listTrackerColumns, listTrackers } from '@/lib/repositories/trackers';
import { TrackerBuilder } from '@/components/trackers/tracker-builder';

export const dynamic = 'force-dynamic';

export default async function EditTrackerPage({ params }: { params: Promise<{ subServiceId: string }> }) {
  await requireRole('admin');
  const { subServiceId } = await params;
  if (!z.guid().safeParse(subServiceId).success) notFound();
  const [service, columns, trackers, template, openTasks, team] = await Promise.all([
    getTrackerService(subServiceId), listTrackerColumns(), listTrackers(), listTemplateStages(subServiceId), countOpenTasks(subServiceId), listTeamUsers(),
  ]);
  if (!service) notFound();
  return (
    <TrackerBuilder
      service={service} library={columns ?? []} ready={columns !== null} openTasks={openTasks}
      published={trackers?.find((t) => t.sub_service_id === subServiceId)?.items ?? null}
      template={template} others={(trackers ?? []).filter((t) => t.sub_service_id !== subServiceId)}
      people={team.map((u) => ({ id: u.id as string, name: (u.full_name ?? u.email) as string }))}
    />
  );
}
