import Link from 'next/link';
import { ChevronRight, Info } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { listServicesForTracker, listTrackers } from '@/lib/repositories/trackers';
import BackButton from '@/components/sophistication/back-button';
import { PageHeader } from '@/components/ui/page-header';
import { Pill } from '@/components/ui/pill';
import { ServiceTile } from '@/components/ui/service-tile';

export const dynamic = 'force-dynamic';

export default async function NewTrackerPage() {
  await requireRole('admin');
  const [services, trackers] = await Promise.all([listServicesForTracker(), listTrackers()]);
  const have = new Set((trackers ?? []).map((t) => t.sub_service_id));
  return (
    <div className="max-w-3xl space-y-5">
      <BackButton href="/admin/trackers" label="Trackers" />
      <PageHeader title="Set up a tracker" subtitle="Choose the service. Those with the most open work come first." showBreadcrumbs={false} />
      {!trackers && <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> You can try a design now. Publishing works once the tracker database update is applied.</p>}
      <ul className="tff-card">
        {services.map((s) => (
          <li key={s.id} className="tff-row">
            <Link href={`/admin/trackers/${s.id}/edit`} className="flex items-center gap-3 px-4 py-3 text-sm hover:text-teal-700">
              <ServiceTile name={s.name} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block text-xs text-slate-500">{s.open} open {s.open === 1 ? 'task' : 'tasks'}</span></span>
              {have.has(s.id) && <Pill tone="good" icon={false}>Has a tracker</Pill>}
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
