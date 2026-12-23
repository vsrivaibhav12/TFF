'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NotNeededDialog } from '@/components/trackers/not-needed-dialog';
import { rowKey } from '@/lib/services/gst-registrations';
import { setNotNeededAction } from '@/lib/actions/trackers';

type Client = { id: string; registrationId: string | null; name: string };

/** Clients that are not rows: those with no task yet, and those marked as not needing the service. */
export function ClientLists({ missing, notNeeded, isAdmin, subServiceId, createHref }: {
  missing: Client[]; notNeeded: Array<{ client_id: string; registration_id: string | null; client: string; reason: string }>; isAdmin: boolean; subServiceId: string; createHref: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState<Client | null>(null);
  const [pending, start] = useTransition();
  if (missing.length + notNeeded.length === 0) return null;

  const again = (clientId: string, registrationId: string | null) => start(async () => {
    const r = await setNotNeededAction({ sub_service_id: subServiceId, client_id: clientId, registration_id: registrationId, reason: null }).catch(() => null);
    if (r?.success) router.refresh(); else toast.error(r?.error ?? 'Could not save. Try again');
  });
  const box = 'tff-card px-5 py-3.5 text-sm';
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {missing.length > 0 && (
        <details className={box}>
          <summary className="cursor-pointer font-medium text-slate-900">{missing.length} {missing.length === 1 ? 'client has' : 'clients have'} no task yet</summary>
          <p className="my-2 text-slate-600"><Link href={createHref} className="font-medium text-teal-700 hover:underline">Create their tasks</Link> from the deadline screen{isAdmin ? ', or mark the ones who do not need this.' : '.'}</p>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {missing.map((c) => <li key={rowKey(c.id, c.registrationId)} className="flex items-center justify-between gap-2 py-1.5">{c.name}{isAdmin && <Button size="sm" variant="ghost" onClick={() => setAsking(c)}>Not needed</Button>}</li>)}
          </ul>
        </details>
      )}
      {notNeeded.length > 0 && (
        <details className={box}>
          <summary className="cursor-pointer font-medium text-slate-900">{notNeeded.length} marked as not needed</summary>
          <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {notNeeded.map((c) => <li key={rowKey(c.client_id, c.registration_id)} className="flex items-center justify-between gap-2 py-1.5"><span>{c.client}<span className="block text-xs text-slate-500">{c.reason}</span></span>{isAdmin && <Button size="sm" variant="ghost" disabled={pending} onClick={() => again(c.client_id, c.registration_id)}>Needed again</Button>}</li>)}
          </ul>
        </details>
      )}
      {asking && <NotNeededDialog client={asking} subServiceId={subServiceId} onClose={() => setAsking(null)} />}
    </div>
  );
}
