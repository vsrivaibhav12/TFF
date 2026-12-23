'use client';
import { PERIOD_TYPE_LABELS, SUB_SERVICE_PERIOD_TYPES, subServicePeriodType } from '@/lib/periods';
import { useState, useTransition } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { upsertSubServiceAction, deleteSubServiceAction } from '@/lib/actions/services-catalogue';
import { useConfirm } from '@/components/ui/use-confirm';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';

export default function SubServiceDialog({ serviceId, serviceName, initial, children }: { serviceId: string; serviceName: string; initial?: any; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [ConfirmDialog, confirm] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState({
    id: initial?.id,
    service_id: serviceId,
    name: initial?.name ?? '',
    code: initial?.code ?? '',
    description: initial?.description ?? '',
    frequency: initial?.frequency ?? 'monthly',
    period_type: subServicePeriodType({ period_type: initial?.period_type, frequency: initial?.frequency ?? 'monthly' }) as string,
    due_day_of_month: initial?.due_day_of_month ?? null,
    due_day_of_quarter: initial?.due_day_of_quarter ?? null,
    due_month: initial?.due_month ?? null,
    is_recurring: initial?.is_recurring ?? true,
    requires_client_input: initial?.requires_client_input ?? true,
    requires_verification: initial?.requires_verification ?? false,
    // A new sub-service that repeats is most likely a compliance item; the switch below overrides it.
    is_compliance: initial?.is_compliance ?? (subServicePeriodType({ frequency: 'monthly' }) !== 'none'),
    per_gst_registration: initial?.per_gst_registration ?? false,
    is_active: initial?.is_active ?? true,
  });
  const [complianceChosen, setComplianceChosen] = useState(!!initial);
  // Until the period is chosen by hand, it follows the schedule (an on-demand service has no period).
  const [periodChosen, setPeriodChosen] = useState(!!initial?.period_type);
  const [showAdvanced, setShowAdvanced] = useState(
    !!(initial?.is_recurring === false || initial?.requires_client_input === false || initial?.requires_verification)
  );
  function set<K extends keyof typeof f>(k: K, v: any) { setF((p) => ({ ...p, [k]: v })); }
  function save() {
    if (!f.name || !f.code) { toast.error('Name and code are required'); return; }
    startTransition(async () => {
      const r = await upsertSubServiceAction(f as any);
      if (r.success) { toast.success('Saved'); setOpen(false); }
      else toast.error(r.error);
    });
  }
  async function remove() {
    if (!f.id) return;
    const ok = await confirm({ title: 'Disable Sub Service', description: 'Disable this sub-service?' });
    if (!ok) return;
    startTransition(async () => {
      const r = await deleteSubServiceAction(f.id!);
      if (r.success) { toast.success('Disabled'); setOpen(false); }
      else toast.error(r.error);
    });
  }
  return (
    <>
      <ConfirmDialog />
      <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{initial ? `Edit sub-service — ${serviceName}` : `New sub-service in ${serviceName}`}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label>Name *</Label><Input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="GSTR-3B Filing" data-testid="sub-svc-name" /></div>
            <div className="space-y-2"><Label>Code *</Label><Input value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="GST_3B" /></div>
          </div>
          <div className="space-y-2"><Label>Description</Label><Textarea rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label>Frequency</Label>
              <Select value={f.frequency} onValueChange={(v) => { set('frequency', v); if (!periodChosen) set('period_type', subServicePeriodType({ frequency: v })); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{['monthly', 'quarterly', 'annually', 'on_demand'].map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Default due day of month</Label><Input type="number" min={1} max={31} value={f.due_day_of_month ?? ''} onChange={(e) => set('due_day_of_month', e.target.value ? Number(e.target.value) : null)} placeholder="e.g. 20" /></div>
          </div>
          <div className="space-y-2">
            <Label>Period</Label>
            <Select value={f.period_type} onValueChange={(v) => { setPeriodChosen(true); set('period_type', v); if (!complianceChosen) set('is_compliance', v !== 'none'); }}>
              <SelectTrigger data-testid="sub-svc-period-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SUB_SERVICE_PERIOD_TYPES.map((x) => <SelectItem key={x} value={x}>{PERIOD_TYPE_LABELS[x]}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-slate-500">The period each task covers: a month, a quarter, a half-year or a financial year. Services such as registrations have no period.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label>Due day of quarter</Label><Input type="number" min={1} max={31} value={f.due_day_of_quarter ?? ''} onChange={(e) => set('due_day_of_quarter', e.target.value ? Number(e.target.value) : null)} placeholder="e.g. 15" /></div>
            <div className="space-y-2"><Label>Due month (for annual)</Label><Input type="number" min={1} max={12} value={f.due_month ?? ''} onChange={(e) => set('due_month', e.target.value ? Number(e.target.value) : null)} placeholder="e.g. 7 for July" /></div>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            <div><Label>Compliance item</Label><p className="text-xs text-slate-500">Tracked on the compliance dashboard, such as GSTR-1 or TDS. Leave off for one-off work like registrations.</p></div>
            <Switch checked={f.is_compliance} onCheckedChange={(v) => { setComplianceChosen(true); set('is_compliance', !!v); }} data-testid="ss-is-compliance" />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div><Label>Filed for each GST registration</Label><p className="text-xs text-slate-500">A client with several GSTINs gets a separate task for each one. Leave off for work done once for the PAN, such as income tax.</p></div>
            <Switch checked={f.per_gst_registration} onCheckedChange={(v) => set('per_gst_registration', !!v)} data-testid="ss-per-gst-registration" />
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            <div><Label>Active</Label><p className="text-xs text-slate-500">Inactive sub-services don’t appear when assigning to clients.</p></div>
            <Switch checked={f.is_active} onCheckedChange={(v) => set('is_active', !!v)} />
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs text-teal-700 hover:underline w-full text-left py-1"
          >
            {showAdvanced ? 'Hide advanced options' : 'Show advanced options'}
          </button>
          {showAdvanced && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <div><Label>Recurring</Label><p className="text-xs text-slate-500">Auto-generates a task every period.</p></div>
                <Switch checked={f.is_recurring} onCheckedChange={(v) => set('is_recurring', !!v)} />
              </div>
              <div className="flex items-center justify-between">
                <div><Label>Needs client input</Label><p className="text-xs text-slate-500">Adds an awaiting-client step in the workflow.</p></div>
                <Switch checked={f.requires_client_input} onCheckedChange={(v) => set('requires_client_input', !!v)} />
              </div>
              <div className="flex items-center justify-between">
                <div><Label>Requires reviewer verification</Label><p className="text-xs text-slate-500">A finished task waits under To check until someone allowed to verify signs it off or sends it back.</p></div>
                <Switch checked={f.requires_verification} onCheckedChange={(v) => set('requires_verification', !!v)} data-testid="ss-requires-verification" />
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          {initial && <Button variant="outline" onClick={remove} disabled={pending}><Trash2 className="h-4 w-4" /> Disable</Button>}
          <Button onClick={save} disabled={pending} data-testid="sub-svc-save">{pending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
