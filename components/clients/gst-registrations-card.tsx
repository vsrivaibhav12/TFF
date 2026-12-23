'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { DockLink } from '@/components/shell/dock-link';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Pill } from '@/components/ui/pill';
import { saveAskingAboutPan } from './shared-pan';
import { useConfirm } from '@/components/ui/use-confirm';
import { addGstRegistrationAction, closeGstRegistrationAction, renameGstRegistrationAction } from '@/lib/actions/gst-registrations';
import type { ActionResult } from '@/lib/actions/result';
import { setNotNeededAction } from '@/lib/actions/trackers';
import { registrationName, rowKey, type GstRegistration } from '@/lib/services/gst-registrations';

type LinkedService = { sub_service_id: string; is_active?: boolean | null; sub_services?: { name?: string; is_compliance?: boolean; per_gst_registration?: boolean } | null };
type Row = { id: string | null; gstin: string; label: string | null; open: boolean };

/** A client's GSTINs. Each open one gets its own tasks for services filed for each GST registration. */
export function GstRegistrationsCard({ client, registrations, services, notNeeded, canEdit, isAdmin }: {
  client: { id: string; gstin: string | null; main_gst_closed?: boolean }; registrations: GstRegistration[]; services: LinkedService[]; notNeeded: string[]; canEdit: boolean; isAdmin: boolean;
}) {
  const router = useRouter();
  const [ConfirmDialog, confirm] = useConfirm();
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [typed, setTyped] = useState({ gstin: '', label: '' });
  const [naming, setNaming] = useState<{ id: string; label: string } | null>(null);
  if (!canEdit && !client.gstin) return null;

  const run = (fn: () => Promise<ActionResult<unknown> | null>, done: string, then?: () => void) => start(async () => {
    const r = await fn().catch(() => ({ success: false as const, error: 'Could not save. Try again' }));
    if (!r) return; // the person went back
    if (!r.success) { toast.error(r.error); return; }
    toast.success(done);
    then?.();
    router.refresh();
  });
  const rows: Row[] = [
    ...(client.gstin ? [{ id: null, gstin: client.gstin, label: null, open: !client.main_gst_closed }] : []),
    ...registrations.map((r) => ({ id: r.id, gstin: r.gstin, label: r.label, open: r.is_active })),
  ];
  const several = rows.filter((r) => r.open).length > 1;
  const filed = services.filter((s) => s.is_active !== false && s.sub_services?.per_gst_registration);
  const skipped = new Set(notNeeded);

  async function close(r: Row) {
    const name = registrationName(r.gstin, r.label);
    if (await confirm({ title: `Close ${name}?`, description: 'No new tasks are created for this GST registration. Its open tasks stay, so finish or cancel them. You can reopen it later.', confirmText: 'Close registration' })) {
      run(() => closeGstRegistrationAction({ client_id: client.id, id: r.id, closed: true }), `${name} closed`);
    }
  }

  return (
    <section className="tff-card p-4" data-testid="gst-registrations">
      <ConfirmDialog />
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="tff-section-title">GST registrations</h2>
        {canEdit && !adding && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add GSTIN</Button>}
      </div>
      {rows.length === 0 && !adding && <p className="text-sm text-slate-500">No GSTIN on record.</p>}
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const name = registrationName(r.gstin, r.label);
          return (
            <li key={r.id ?? 'main'} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-slate-900">{name}{r.id === null && rows.length > 1 && <Pill icon={false}>Main</Pill>}{!r.open && <Pill icon={false}>Closed</Pill>}</span>
                  <span className="block text-xs tabular-nums text-slate-500">{r.gstin}</span>
                </span>
                {canEdit && (r.id || several || !r.open) && naming?.id !== r.id && (
                  <span className="flex gap-1">
                    {r.id && r.open && <Button size="sm" variant="ghost" onClick={() => setNaming({ id: r.id as string, label: r.label ?? '' })}>Rename</Button>}
                    {r.open
                      ? several && <Button size="sm" variant="ghost" disabled={pending} onClick={() => close(r)}>Close</Button>
                      : <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => closeGstRegistrationAction({ client_id: client.id, id: r.id, closed: false }), `${name} reopened`)}>Reopen</Button>}
                  </span>
                )}
              </div>
              {naming && naming.id === r.id && (
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => renameGstRegistrationAction({ client_id: client.id, id: naming.id, label: naming.label || null }), 'Name saved', () => setNaming(null)); }}>
                  <Input value={naming.label} onChange={(e) => setNaming({ ...naming, label: e.target.value })} placeholder={registrationName(r.gstin)} aria-label="Name of this registration" maxLength={60} className="h-9" />
                  <Button size="sm" type="submit" disabled={pending}>Save</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setNaming(null)}>Cancel</Button>
                </form>
              )}
              {several && r.open && filed.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5" role="group" aria-label={`Filed for ${name}`}>
                  {filed.map((s) => {
                    const on = !skipped.has(`${s.sub_service_id}|${rowKey(client.id, r.id)}`);
                    const service = s.sub_services?.name ?? 'Service';
                    return (
                      <label key={s.sub_service_id} className="flex items-center gap-1.5 text-xs text-slate-700">
                        <Checkbox checked={on} disabled={!isAdmin || pending} onCheckedChange={() => run(() => setNotNeededAction({ sub_service_id: s.sub_service_id, client_id: client.id, registration_id: r.id, reason: on ? 'Not filed for this registration' : null }), on ? `${service} is not filed for ${name}` : `${service} is filed for ${name}`)} />
                        {service}
                      </label>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {adding && (
        <form className="mt-3 space-y-2 border-t border-slate-100 pt-3" onSubmit={(e) => { e.preventDefault(); run(() => saveAskingAboutPan((separate_business) => addGstRegistrationAction({ client_id: client.id, gstin: typed.gstin, label: typed.label || null, separate_business }), confirm), 'GSTIN added', () => { setAdding(false); setTyped({ gstin: '', label: '' }); }); }}>
          <Input value={typed.gstin} onChange={(e) => setTyped({ ...typed, gstin: e.target.value.toUpperCase() })} placeholder="GSTIN" aria-label="GSTIN" maxLength={15} />
          {client.gstin && <Input value={typed.label} onChange={(e) => setTyped({ ...typed, label: e.target.value })} placeholder="Name (optional, the state is used)" aria-label="Name of this registration" maxLength={60} />}
          {client.gstin && <p className="text-xs text-slate-500">Services filed for each GST registration, such as GSTR-1, get a separate task for this one whenever tasks are created.</p>}
          <div className="flex gap-2"><Button size="sm" type="submit" disabled={pending || !typed.gstin.trim()}>Add</Button><Button size="sm" type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
        </form>
      )}
    </section>
  );
}

/** The other businesses under the same PAN, with a caution about work that is done once for the PAN. */
export function SamePanCard({ others, services, base }: { others: Array<{ id: string; business_name: string; services: string[] }>; services: LinkedService[]; base: string }) {
  if (others.length === 0) return null;
  const onOther = new Set(others.flatMap((o) => o.services));
  const both = services.filter((s) => s.is_active !== false && s.sub_services?.is_compliance && !s.sub_services.per_gst_registration && onOther.has(s.sub_service_id)).map((s) => s.sub_services?.name).filter(Boolean);
  return (
    <section className="tff-card p-4" data-testid="same-pan">
      <h2 className="tff-section-title mb-2">Same PAN</h2>
      <ul className="space-y-1">
        {others.map((o) => <li key={o.id}><DockLink item={{ type: 'client', id: o.id }} href={`${base}/${o.id}`} className="text-[13px] font-medium text-slate-900 hover:text-teal-700">{o.business_name}</DockLink></li>)}
      </ul>
      {both.length > 0 && <p className="mt-2 text-xs text-amber-700">{both.join(', ')} {both.length === 1 ? 'is' : 'are'} linked to more than one of these clients. Work filed once for a PAN, such as income tax, should stay on one.</p>}
    </section>
  );
}
