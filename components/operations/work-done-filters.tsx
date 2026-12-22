'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface Props {
  clients: Array<{ id: string; business_name: string }>;
  tasks: Array<{ id: string; title?: string | null; sub_services?: { name?: string } | null }>;
  showStaffFilter?: boolean;
  staff?: Array<{ id: string; full_name: string }>;
}

const ALL = '__all__';
/** While a year is being typed the field passes through dates such as 0002-12-01; wait for a real one. */
const realDate = (v: string) => v === '' || v >= '2000-01-01';

/** Filters for the work done list. A choice applies at once; the search applies after a pause or on Enter. */
export default function WorkDoneFilters({ clients, tasks, showStaffFilter, staff }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchBox = useRef<HTMLInputElement>(null);

  const q = params.get('q') ?? '';
  const urlFrom = params.get('from') ?? '';
  const urlTo = params.get('to') ?? '';
  const [from, setFrom] = useState(urlFrom);
  const [to, setTo] = useState(urlTo);
  // The address can change from outside (a range tab, Clear, the back button): show what is applied.
  useEffect(() => setFrom(urlFrom), [urlFrom]);
  useEffect(() => setTo(urlTo), [urlTo]);
  useEffect(() => { const el = searchBox.current; if (el && el !== document.activeElement) el.value = q; }, [q]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function set(key: string, value: string) {
    clearTimeout(timer.current);
    const next = new URLSearchParams(params.toString());
    // Text still waiting to be applied goes along with any other change.
    const typed = searchBox.current?.value.trim() ?? '';
    if (typed) next.set('q', typed); else next.delete('q');
    if (value && value !== ALL) next.set(key, value); else next.delete(key);
    if (next.toString() !== params.toString()) start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  }
  const applySearch = () => set('q', searchBox.current?.value.trim() ?? '');

  const options = (all: string, rows: Array<{ value: string; label: string }>) =>
    [{ value: ALL, label: all }, ...rows].map((o) => ({ ...o, searchString: o.label.toLowerCase() }));
  const on = !!(q || params.get('client') || params.get('task') || params.get('user'));

  return (
    <div role="search" aria-label="Filter work done" aria-busy={pending} className="tff-card flex flex-wrap items-center gap-2 p-2.5">
      <Input type="date" aria-label="From" value={from} onChange={(e) => { setFrom(e.target.value); if (realDate(e.target.value)) set('from', e.target.value); }} className="h-9 w-36" />
      <span className="text-xs text-slate-500">to</span>
      <Input type="date" aria-label="To" value={to} onChange={(e) => { setTo(e.target.value); if (realDate(e.target.value)) set('to', e.target.value); }} className="h-9 w-36" />
      {showStaffFilter && (
        <div className="w-40">
          <SearchableSelect options={options('All staff', (staff ?? []).map((u) => ({ value: u.id, label: u.full_name })))} value={params.get('user') ?? ALL} onChange={(v) => set('user', v)} placeholder="All staff" searchPlaceholder="Search staff" />
        </div>
      )}
      <div className="w-48">
        <SearchableSelect options={options('All clients', clients.map((c) => ({ value: c.id, label: c.business_name })))} value={params.get('client') ?? ALL} onChange={(v) => set('client', v)} placeholder="All clients" searchPlaceholder="Search clients" />
      </div>
      <div className="w-44">
        <SearchableSelect options={options('All tasks', tasks.map((t) => ({ value: t.id, label: t.sub_services?.name ?? t.title?.split(' — ')[0] ?? 'Untitled task' })))} value={params.get('task') ?? ALL} onChange={(v) => set('task', v)} placeholder="All tasks" searchPlaceholder="Search tasks" />
      </div>
      <div className="relative min-w-[160px] flex-1">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <Input ref={searchBox} defaultValue={q} placeholder="Search notes" aria-label="Search notes" className="h-9 pl-8"
          onChange={() => { clearTimeout(timer.current); timer.current = setTimeout(applySearch, 500); }}
          onKeyDown={(e) => { if (e.key === 'Enter') applySearch(); }} />
      </div>
      {on && (
        <button type="button" className="h-9 px-1 text-sm text-slate-500 hover:text-slate-900"
          onClick={() => { if (searchBox.current) searchBox.current.value = ''; const next = new URLSearchParams(); if (urlFrom) next.set('from', urlFrom); if (urlTo) next.set('to', urlTo); start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false })); }}>
          Clear filters
        </button>
      )}
    </div>
  );
}
