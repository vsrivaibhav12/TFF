'use client';
import { useEffect, useState, useTransition, useRef } from 'react';
import { useAutoSaveState } from '@/lib/hooks/use-auto-save';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { MultiSelect } from '@/components/ui/multi-select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ClientSearchCombobox } from '@/components/clients/client-search-combobox';
import { createTaskAction } from '@/lib/actions/tasks';
import { toast } from 'sonner';
import { Plus, ChevronDown } from 'lucide-react';
import { todayIST, buildTaskTitle } from '@/lib/utils';
import { PeriodPicker } from '@/components/ui/period-picker';
import { usePreviousAssignees } from '@/lib/hooks/use-previous-assignees';
import { RegistrationSelect } from '@/components/tasks/registration-select';
import { nameWithRegistration, rowKey, type RegistrationChoice } from '@/lib/services/gst-registrations';
import { previousFor, suggestAssignee } from '@/lib/services/previous-assignee';
import { defaultPeriodKey, parsePeriodKey, resolveTaskPeriodType, subServicePeriodType } from '@/lib/periods';

interface Props {
  /** Pre-loaded clients for synchronous title generation fallback. When omitted, async search is used. */
  clients?: { id: string; business_name: string; pan?: string | null }[];
  team: { id: string; full_name: string }[];
  allSubServices?: { id: string; name: string; code?: string | null; period_type?: string | null; frequency?: string | null }[];
  defaultClientId?: string;
  triggerLabel?: string;
  triggerVariant?: 'default' | 'outline';
  currentUserId?: string;
  /** May put several people on a task. */
  canAssign?: boolean;
}

function getTomorrowIST(): string {
  const today = todayIST();
  const [y, m, d] = today.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d)); // UTC, or India's offset turns tomorrow back into today
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export default function NewTaskDialog({ clients = [], team, allSubServices = [], defaultClientId, triggerLabel = 'New task', triggerVariant = 'default', currentUserId, canAssign = false }: Props) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [showMore, setShowMore] = useState(false);
  const [clientSubServices, setClientSubServices] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<{ id: string; business_name: string; pan?: string | null } | null>(null);
  const [taskTemplates, setTaskTemplates] = useState<any[]>([]);
  const [f, setF] = useState({
    client_id: defaultClientId ?? '',
    sub_service_id: '',
    task_template_id: '',
    title: '',
    description: '',
    priority: 'medium' as const,
    assigned_to: currentUserId ?? '',
    also: [] as string[],
    due_date: getTomorrowIST(),
    period_key: '',
  });
  const [gstFrequency, setGstFrequency] = useState<string | null>(null);
  const [gst, setGst] = useState<{ choices: RegistrationChoice[]; services: string[] }>({ choices: [], services: [] });
  const [registration, setRegistration] = useState<string | null>(null);
  const asksRegistration = gst.choices.length > 0 && gst.services.includes(f.sub_service_id);
  const chosenRegistration = asksRegistration ? gst.choices.find((c) => c.id === registration) ?? gst.choices[0] : null;
  // Keep auto-generated title in a ref so we can pass it to createTaskAction
  // without showing an input field
  const [autoTitle, setAutoTitle] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { clearAutoSave } = useAutoSaveState('new-task', f, setF);

  // Listen for command palette /task shortcut
  useEffect(() => {
    function handle() { setOpen(true); }
    window.addEventListener('cmdk:new-task', handle);
    return () => window.removeEventListener('cmdk:new-task', handle);
  }, []);

  function set<K extends keyof typeof f>(k: K, v: any) { setF((p) => ({ ...p, [k]: v })); }

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        save();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, f]);

  // Auto-generate title when client + sub-service or period changes
  useEffect(() => {
    if (!f.client_id || !f.sub_service_id) return;
    const clientName = selectedClient?.business_name ?? clients.find((c) => c.id === f.client_id)?.business_name ?? '';
    // Unlinked sub-services (linked on save) are not in clientSubServices, so fall back to the full list.
    const subName = clientSubServices.find((cs: any) => cs.sub_service_id === f.sub_service_id)?.sub_services?.name
      ?? allSubServices.find((s) => s.id === f.sub_service_id)?.name
      ?? '';
    if (clientName && subName) {
      const newTitle = buildTaskTitle({
        subServiceName: subName,
        clientName: nameWithRegistration(clientName, chosenRegistration?.gstin, chosenRegistration?.name),
        periodKey: f.period_key || null,
      });
      setAutoTitle(newTitle);
    }
  }, [f.client_id, f.sub_service_id, f.period_key, clientSubServices, clients, selectedClient, allSubServices, chosenRegistration]);

  // What kind of period this task takes: set by the sub-service, and for GST by the client's filing frequency.
  const chosenSub = allSubServices.find((s) => s.id === f.sub_service_id);
  const periodType = chosenSub ? resolveTaskPeriodType(subServicePeriodType(chosenSub), gstFrequency) : 'none';

  // Offer the period that has just ended, and replace a period of the wrong kind when the service or client changes.
  useEffect(() => {
    if (!f.sub_service_id) return;
    const [y, m] = todayIST().split('-').map(Number);
    const parsed = f.period_key ? parsePeriodKey(f.period_key) : null;
    if (parsed && parsed.type === periodType) return;
    setF((p) => ({ ...p, period_key: defaultPeriodKey(periodType, { year: y, month: m }) ?? '' }));
  }, [f.sub_service_id, periodType]);

  // Suggest whoever had this client's task last period. A person chosen by hand is never replaced.
  const [assigneeTouched, setAssigneeTouched] = useState(false);
  const autoAssignee = useRef(currentUserId ?? '');
  const previous = previousFor(usePreviousAssignees(open ? f.sub_service_id : '', f.period_key, f.client_id ? [f.client_id] : []), rowKey(f.client_id, chosenRegistration?.id));
  const defaultAssignee = clientSubServices.find((cs: any) => cs.sub_service_id === f.sub_service_id)?.default_assignee_id ?? null;
  const suggestion = f.sub_service_id ? suggestAssignee({ previous, defaultId: defaultAssignee, activeIds: new Set(team.map((t) => t.id)) }) : null;
  const suggestedId = suggestion?.userId ?? null;
  useEffect(() => {
    if (!open || assigneeTouched) return;
    const next = suggestedId ?? currentUserId ?? '';
    const last = autoAssignee.current;
    autoAssignee.current = next;
    // Anyone other than the last automatic pick came from a restored draft, so it was chosen before.
    setF((p) => (p.assigned_to === '' || p.assigned_to === last ? { ...p, assigned_to: next } : p));
  }, [open, assigneeTouched, suggestedId, currentUserId]);

  // Load this client's sub-services and basic info when client changes
  useEffect(() => {
    if (!f.client_id) { setClientSubServices([]); setSelectedClient(null); return; }
    fetch(`/api/clients/${f.client_id}/sub-services`)
      .then((r) => r.json())
      .then((j) => {
        setClientSubServices(j.items ?? []);
        setGstFrequency(j.gstFrequency ?? null);
        setGst({ choices: j.registrations ?? [], services: j.perRegistration ?? [] });
        setRegistration(null);
        if (j.client) setSelectedClient(j.client);
      })
      .catch(() => {
        setClientSubServices([]);
        setSelectedClient(null);
        setGst({ choices: [], services: [] });
      });
  }, [f.client_id]);

  const linkedSubServiceIds = new Set(clientSubServices.map((cs: any) => cs.sub_service_id));
  const subServiceOptions = allSubServices.map((ss) => {
    const isLinked = linkedSubServiceIds.has(ss.id);
    const linkedName = clientSubServices.find((cs: any) => cs.sub_service_id === ss.id)?.sub_services?.name ?? ss.name;
    return {
      value: ss.id,
      label: isLinked ? linkedName : `${ss.name} (Link & select)`,
      searchString: `${ss.name} ${ss.code ?? ''}`.toLowerCase(),
    };
  }).sort((a, b) => {
    const aLinked = linkedSubServiceIds.has(a.value);
    const bLinked = linkedSubServiceIds.has(b.value);
    return (bLinked ? 1 : 0) - (aLinked ? 1 : 0);
  });

  // Unlinked sub-services are linked to the client by the server when the task is
  // saved, so selecting one needs no separate permission or extra request here.
  function handleSubServiceChange(subServiceId: string) {
    set('sub_service_id', subServiceId || '');
  }

  // Load task templates when sub-service changes
  useEffect(() => {
    if (!f.sub_service_id) { setTaskTemplates([]); setF((p) => ({ ...p, task_template_id: '' })); return; }
    fetch(`/api/task-templates?sub_service_id=${f.sub_service_id}`).then((r) => r.json()).then((j) => setTaskTemplates(j.items ?? [])).catch(() => setTaskTemplates([]));
  }, [f.sub_service_id]);

  // The main person first, then the others in the order they were chosen.
  const people = [f.assigned_to, ...f.also].filter(Boolean);

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!f.client_id) next.client_id = 'Pick a client';
    if (!autoTitle.trim()) next.title = 'Title could not be generated. Please select client and sub-service.';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function save() {
    if (!validate()) return;
    startTransition(async () => {
      const payload: any = {
        client_id: f.client_id,
        title: autoTitle.trim(),
        description: f.description || undefined,
        priority: f.priority,
        assigned_to: f.assigned_to || undefined,
        assignee_ids: f.also.length > 0 ? people : undefined,
        due_date: f.due_date || undefined,
        sub_service_id: f.sub_service_id || undefined,
        gst_registration_id: chosenRegistration?.id ?? undefined,
        task_template_id: f.task_template_id || undefined,
        period_key: f.period_key || undefined,
        is_billable: false,
      };
      const r = await createTaskAction(payload);
      if (r.success) {
        if (r.data.warning) toast.warning(r.data.warning); else toast.success('Task created');
        setOpen(false);
        setF({ client_id: defaultClientId ?? '', sub_service_id: '', task_template_id: '', title: '', description: '', priority: 'medium', assigned_to: currentUserId ?? '', also: [], due_date: getTomorrowIST(), period_key: '' });
        setAutoTitle('');
        setAssigneeTouched(false);
        autoAssignee.current = currentUserId ?? '';
        clearAutoSave();
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} data-testid="new-task-button"><Plus className="h-4 w-4" /> {triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>New task</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
          {!defaultClientId && (
            <div className="space-y-2">
              <Label>Client *</Label>
              <ClientSearchCombobox
                async
                value={f.client_id}
                onChange={(v) => { setF((p) => ({ ...p, client_id: v, sub_service_id: '', task_template_id: '' })); setErrors((e) => { const copy = { ...e }; delete copy.client_id; return copy; }); }}
                placeholder="Choose a client..."
                searchPlaceholder="Search by name or PAN..."
                className={errors.client_id ? 'border-red-500' : ''}
              />
              {errors.client_id && <p className="text-xs text-red-600">{errors.client_id}</p>}
            </div>
          )}

          {/* Sub-service picker — all services, auto-link if needed */}
          {f.client_id && allSubServices.length > 0 && (
            <div className="space-y-2">
              <Label>Sub-service</Label>
              <SearchableSelect
                options={subServiceOptions}
                value={f.sub_service_id}
                onChange={handleSubServiceChange}
                placeholder="Choose a sub-service…"
                searchPlaceholder="Search sub-services…"
              />
              {clientSubServices.length === 0 && (
                <p className="text-xs text-slate-500">This client has no linked sub-services yet. Pick one above and it will be linked when you create the task.</p>
              )}
            </div>
          )}

          {chosenRegistration && (
            <div className="space-y-2">
              <Label>GST registration</Label>
              <RegistrationSelect choices={gst.choices} value={chosenRegistration.id} onChange={setRegistration} />
            </div>
          )}

          {/* Template picker — shown when sub-service selected */}
          {f.sub_service_id && (
            <div className="space-y-2">
              <Label>Task template</Label>
              {taskTemplates.length > 0 ? (
                <Select value={f.task_template_id} onValueChange={(v) => set('task_template_id', v)}>
                  <SelectTrigger><SelectValue placeholder="Select template (optional)…" /></SelectTrigger>
                  <SelectContent>
                    {taskTemplates.map((t: any) => (
                      <SelectItem key={t.id} value={t.id}>{t.title} ({t.frequency})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
                  No templates for this sub-service.
                </div>
              )}
            </div>
          )}

          {autoTitle && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">Task name</p>
              <p className="text-sm font-medium text-slate-900">{autoTitle}</p>
            </div>
          )}
          {errors.title && <p className="text-xs text-red-600">{errors.title}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Due date</Label>
              <Input type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>{canAssign ? 'Assignees' : 'Assignee'}</Label>
              {canAssign ? (
                <MultiSelect
                  options={team.map((t) => ({ value: t.id, label: t.full_name }))}
                  value={people}
                  onChange={(v) => { setAssigneeTouched(true); setF((p) => ({ ...p, assigned_to: v[0] ?? '', also: v.slice(1) })); }}
                  placeholder="Unassigned"
                  searchPlaceholder="Search team..."
                />
              ) : (
                <Select value={f.assigned_to} onValueChange={(v) => { setAssigneeTouched(true); set('assigned_to', v); }}>
                  <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
                  <SelectContent>{team.map((t) => <SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>)}</SelectContent>
                </Select>
              )}
              {f.also.length > 0 && <p className="text-xs text-slate-500">{team.find((t) => t.id === f.assigned_to)?.full_name} is the main person. Everyone chosen sees the task in their list.</p>}
              {suggestion && f.assigned_to === suggestion.userId && <p className="text-xs text-slate-500">{suggestion.reason}</p>}
            </div>
          </div>

          {f.sub_service_id && (
            <div className="space-y-2">
              <Label>Period</Label>
              <PeriodPicker type={periodType} value={f.period_key} onChange={(k) => set('period_key', k)} />
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-teal-700"
            onClick={() => setShowMore((p) => !p)}
          >
            {showMore ? 'Fewer options ▲' : 'More options ▼'}
            <ChevronDown className={`ml-1 h-4 w-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
          </Button>

          {showMore && (
            <div className="animate-in fade-in slide-in-from-top-2 duration-200 space-y-3">
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Priority</Label>
                  <Select value={f.priority} onValueChange={(v) => set('priority', v as any)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="low">low</SelectItem>
                      <SelectItem value="medium">medium</SelectItem>
                      <SelectItem value="high">high</SelectItem>
                      <SelectItem value="urgent">urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
        </form>
        <DialogFooter><Button onClick={save} disabled={pending} data-testid="task-save">{pending ? 'Creating...' : 'Create task'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
