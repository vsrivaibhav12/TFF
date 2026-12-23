'use client';
import { useState, useCallback, useEffect } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ClientSearchCombobox } from '@/components/clients/client-search-combobox';
import { searchClients } from '@/lib/actions/clients';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { X, Calendar as SlidersHorizontal } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { TaskStatusFilter } from '@/components/tasks/status-filter';
import { effectiveStatuses, statusParamFor, TASK_STATUS_OPTIONS } from '@/lib/tasks/filter-params';

interface AdvancedTaskFiltersProps {
  /** Optional pre-loaded clients. When omitted, the client picker uses server-side async search. */
  clients?: { id: string; business_name: string; pan?: string | null }[];
  team: { id: string; full_name: string }[];
  subServices: { id: string; name: string }[];
}

export default function AdvancedTaskFilters({ clients: initialClients = [], team, subServices }: AdvancedTaskFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const isAsyncClients = initialClients.length === 0;

  // Initialize state from URL params
  const [f, setF] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    params.forEach((val, key) => { v[key] = val; });
    return v;
  });

  const [isOpen, setIsOpen] = useState(false);
  const [activeClientName, setActiveClientName] = useState<string | null>(null);

  // For async client filters, resolve the selected client's name for the active-filter badge.
  useEffect(() => {
    if (!isAsyncClients || !f.client) {
      setActiveClientName(null);
      return;
    }
    const client = initialClients.find((c) => c.id === f.client);
    if (client) {
      setActiveClientName(client.business_name);
      return;
    }
    let active = true;
    searchClients({ id: f.client, q: '', limit: 1 })
      .then((r) => {
        if (!active) return;
        setActiveClientName(r.success && r.data[0] ? r.data[0].business_name : null);
      })
      .catch(() => {
        if (active) setActiveClientName(null);
      });
    return () => { active = false; };
  }, [isAsyncClients, f.client, initialClients]);

  const apply = useCallback((next: Record<string, string>) => {
    const sp = new URLSearchParams();
    for (const [k, val] of Object.entries(next)) {
      if (val !== undefined && val !== '' && val !== 'all' && val !== 'false') {
        sp.set(k, val);
      }
    }
    // Changing filters should reset to page 1
    sp.delete('page');
    router.push(`${pathname}?${sp.toString()}`);
  }, [router, pathname]);

  function update(key: string, val: string) {
    const next = { ...f, [key]: val === 'all' ? '' : val };
    setF(next);
    apply(next);
  }

  function clearAll() {
    setF({});
    router.push(pathname);
    setIsOpen(false);
  }

  const activeCount = Object.values(f).filter(v => v !== '' && v !== 'all' && v !== 'false').length;

  return (
    <div className="space-y-2">
      {/* Primary quick filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <TaskStatusFilter
          value={effectiveStatuses(f.status)}
          onChange={(next) => update('status', statusParamFor(next))}
        />

        <Select value={f.priority || 'all'} onValueChange={(v) => update('priority', v)}>
          <SelectTrigger className="w-32 h-8 text-xs bg-white">
            <SelectValue>{f.priority && f.priority !== 'all' ? f.priority.charAt(0).toUpperCase() + f.priority.slice(1) : 'Any priority'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any priority</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="urgent">Urgent</SelectItem>
          </SelectContent>
        </Select>

        <Select value={f.assigned || 'all'} onValueChange={(v) => update('assigned', v)}>
          <SelectTrigger className="w-40 h-8 text-xs bg-white">
            <SelectValue>{f.assigned === 'unassigned' ? 'Unassigned' : f.assigned && f.assigned !== 'all' ? (team.find((t) => t.id === f.assigned)?.full_name ?? 'Assignee') : 'Any assignee'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any assignee</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
            {team.map((t) => <SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>)}
          </SelectContent>
        </Select>

        {isAsyncClients ? (
          <ClientSearchCombobox
            async
            value={f.client || ''}
            onChange={(v) => update('client', v)}
            placeholder="Client"
            searchPlaceholder="Search by name or PAN..."
            className="w-48 h-8 text-xs bg-white"
          />
        ) : (
          <SearchableSelect
            options={[
              { value: 'all', label: 'Any client', searchString: 'any client' },
              ...initialClients.map((c) => ({
                value: c.id,
                label: c.pan ? `${c.business_name} (${c.pan})` : c.business_name,
                searchString: `${c.business_name} ${c.pan ?? ''}`.toLowerCase(),
              })),
            ]}
            value={f.client || 'all'}
            onChange={(v) => update('client', v)}
            placeholder="Client"
            searchPlaceholder="Search by name or PAN..."
            className="w-48 h-8 text-xs bg-white"
          />
        )}

        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 text-xs bg-white ml-auto">
              <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" />
              More filters
              {activeCount > 4 && (
                <Badge variant="outline" className="ml-1.5 h-4 px-1 text-xs rounded-sm">{activeCount - 4}</Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[420px] p-0" sideOffset={8}>
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50 rounded-t-xl">
              <h4 className="font-semibold text-sm">Advanced filters</h4>
              {activeCount > 0 && (
                <Button variant="ghost" size="sm" className="h-6 text-xs text-slate-500 hover:text-red-600 px-2" onClick={clearAll}>
                  Clear all
                </Button>
              )}
            </div>
            <div className="p-4 grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Sub-service</Label>
                <Select value={f.sub_service || 'all'} onValueChange={(v) => update('sub_service', v)}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Any" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any</SelectItem>
                    {subServices.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Period year</Label>
                <Input type="number" placeholder="e.g. 2026" className="h-8 text-xs" value={f.period_year || ''} onChange={(e) => update('period_year', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Period month</Label>
                <Select value={f.period_month || 'all'} onValueChange={(v) => update('period_month', v)}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Any" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any</SelectItem>
                    {Array.from({ length: 12 }, (_, i) => (
                      <SelectItem key={i + 1} value={String(i + 1)}>{new Date(2000, i, 1).toLocaleString('en-IN', { month: 'short' })}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Due from</Label>
                <Input type="date" className="h-8 text-xs" value={f.due_from || ''} onChange={(e) => update('due_from', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-500">Due to</Label>
                <Input type="date" className="h-8 text-xs" value={f.due_to || ''} onChange={(e) => update('due_to', e.target.value)} />
              </div>
              <div className="space-y-1.5 col-span-2 border-t border-slate-100 pt-3">
                <Label className="text-xs text-slate-500 mb-2 block">Attributes</Label>
                <div className="flex items-center gap-4 flex-wrap">
                  <label htmlFor="filter-billable" className="flex items-center gap-2 cursor-pointer">
                    <Checkbox id="filter-billable" checked={f.is_billable === 'true'} onCheckedChange={(c) => update('is_billable', c ? 'true' : 'false')} />
                    <span className="text-xs">Billable tasks</span>
                  </label>
                  <label htmlFor="filter-stuck" className="flex items-center gap-2 cursor-pointer">
                    <Checkbox id="filter-stuck" checked={f.is_stuck === 'true'} onCheckedChange={(c) => update('is_stuck', c ? 'true' : 'false')} />
                    <span className="text-xs">Marked as stuck</span>
                  </label>
                  <label htmlFor="filter-verified" className="flex items-center gap-2 cursor-pointer">
                    <Checkbox id="filter-verified" checked={f.is_verified === 'true'} onCheckedChange={(c) => update('is_verified', c ? 'true' : 'false')} />
                    <span className="text-xs">Verified</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 rounded-b-xl flex justify-end">
              <Button size="sm" onClick={() => setIsOpen(false)}>Done</Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Active filters display bar */}
      {activeCount > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-slate-500 mr-1">Active:</span>
          {Object.entries(f).map(([k, v]) => {
            if (!v || v === 'all' || v === 'false') return null;
            let label = `${k}: ${v}`;
            if (k === 'status') {
              // The default (pending and in progress) is the built-in view, not a chip.
              if (statusParamFor(effectiveStatuses(v)) === '') return null;
              label = `Status: ${effectiveStatuses(v).map((s) => TASK_STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s).join(', ')}`;
            }
            if (k === 'priority') label = `Priority: ${v}`;
            if (k === 'assigned') label = `Assignee: ${v === 'unassigned' ? 'Unassigned' : team.find(t => t.id === v)?.full_name || v}`;
            if (k === 'client') label = `Client: ${activeClientName || initialClients.find(c => c.id === v)?.business_name || v}`;
            if (k === 'is_billable') label = `Billable only`;
            if (k === 'is_stuck') label = `Stuck only`;
            if (k === 'is_verified') label = `Verified only`;
            if (k === 'verification') label = v === 'pending' ? 'To check' : `Verification: ${v}`;
            if (k === 'period_year') label = `Year: ${v}`;
            if (k === 'period_month') label = `Month: ${new Date(2000, parseInt(v) - 1, 1).toLocaleString('en-IN', { month: 'short' })}`;

            return (
              <Badge key={k} variant="outline" className="bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs pr-1 border border-teal-100">
                {label}
                <button onClick={() => update(k, '')} className="ml-1 text-teal-600 hover:text-teal-900 focus:outline-none">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            );
          })}
          <Button variant="ghost" size="sm" onClick={clearAll} className="h-5 px-2 ml-1 text-xs text-slate-500 hover:text-slate-900">
            Clear
          </Button>
        </div>
      )}
    </div>
  );
}
