'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { View } from '@/lib/services/tracker-view';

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
  base: string; service: string; period: string; view: View; filters: { person: string; stage: string };
  services: Option[]; periods: Array<{ key: string; label: string }>; people: Option[]; stages: Option[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function go(change: Record<string, string>) {
    const next = { service, period, view, ...filters, ...change };
    const params = new URLSearchParams(Object.entries(next).filter(([, v]) => v && v !== ANY));
    start(() => router.push(`${base}/trackers?${params}`));
  }

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
      <Pick label="Service" width="w-56" value={service} onChange={(v) => router.push(`${base}/trackers?service=${v}`)} options={services} />
      {periods.length > 0 && <Pick label="Period" width="w-44" value={period} onChange={(v) => go({ period: v })} options={[{ id: 'all', name: 'All open work' }, ...periods.map((p) => ({ id: p.key, name: p.label }))]} />}
      <Pick label="Person" width="w-40" value={filters.person || ANY} onChange={(v) => go({ person: v })} options={[{ id: ANY, name: 'Everyone' }, ...people, { id: 'none', name: 'Nobody' }]} />
      <Pick label="Ready for" width="w-44" value={filters.stage || ANY} onChange={(v) => go({ stage: v })} options={[{ id: ANY, name: 'Any stage' }, ...stages.map((s) => ({ id: s.id, name: `Ready for ${s.name}` }))]} />
    </div>
  );
}
