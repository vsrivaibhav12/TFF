'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import ExportButton from '@/components/sophistication/export-button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { exportTrackerAction } from '@/lib/actions/trackers';
import type { View } from '@/lib/services/tracker-view';
import { toast } from 'sonner';

type Option = { id: string; name: string };
const ANY = 'any';

function Pick({ label, value, onChange, options, width }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; width: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`h-9 bg-white text-sm ${width}`} aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function TrackerFilters({ base, service, period, view, filters, services, periods, people, stages }: {
  base: string; service: string; period: string; view: View; filters: { q: string; person: string; stage: string };
  services: Option[]; periods: Array<{ key: string; label: string }>; people: Option[]; stages: Option[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  const [pending, start] = useTransition();

  function go(change: Record<string, string>) {
    const next = { service, period, view, ...filters, q, ...change };
    const params = new URLSearchParams(Object.entries(next).filter(([, v]) => v && v !== ANY));
    start(() => router.push(`${base}/trackers?${params}`));
  }
  const active = { service, period, view, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
      <Pick label="Service" width="w-56" value={service} onChange={(v) => router.push(`${base}/trackers?service=${v}`)} options={services} />
      {periods.length > 0 && <Pick label="Period" width="w-44" value={period} onChange={(v) => go({ period: v })} options={[{ id: 'all', name: 'All open work' }, ...periods.map((p) => ({ id: p.key, name: p.label }))]} />}
      <Pick label="Person" width="w-40" value={filters.person || ANY} onChange={(v) => go({ person: v })} options={[{ id: ANY, name: 'Everyone' }, ...people, { id: 'none', name: 'Nobody' }]} />
      <Pick label="Ready for" width="w-44" value={filters.stage || ANY} onChange={(v) => go({ stage: v })} options={[{ id: ANY, name: 'Any stage' }, ...stages.map((s) => ({ id: s.id, name: `Ready for ${s.name}` }))]} />
      <form className="relative" onSubmit={(e) => { e.preventDefault(); go({}); }}>
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (q !== filters.q) go({}); }} placeholder="Client or PAN" aria-label="Search by client or PAN" className="h-9 w-48 bg-white pl-8" />
      </form>
      <span className="ml-auto">
        <ExportButton filename="tracker" sheetName="Tracker" onExport={async () => {
          const r = await exportTrackerAction(active as Parameters<typeof exportTrackerAction>[0]);
          if (!r.success) { toast.error(r.error); return []; }
          if (r.data.length === 0) toast.info('Nothing to export in this view');
          return r.data;
        }} />
      </span>
    </div>
  );
}
