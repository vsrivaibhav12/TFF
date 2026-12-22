'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ListFilter, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

type Option = { value: string; label: string };
export interface FilterValues { q: string; group: string; bucket: string; stage: string; assignee: string; min: string; attention: boolean; fresh: boolean }

interface Props {
  /** Parts of the address that are not filters (tab, view, sort). */
  keep: Record<string, string>;
  values: FilterValues;
  groups: string[];
  buckets: Option[];
  stages: Option[];
  people: Option[];
}

const CONTROL = 'h-9 rounded-[10px] border border-[#DCDFE5] bg-white px-2 text-sm text-slate-700';

/** Filters for the bill lists. A choice applies at once; typed values apply after a pause or on Enter. */
export function BillingFilters({ keep, values, groups, buckets, stages, people }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const form = React.useRef<HTMLFormElement>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pending, start] = React.useTransition();
  const moreCount = [values.group, values.bucket, values.min].filter(Boolean).length;
  const [more, setMore] = React.useState(moreCount > 0);
  const on = moreCount > 0 || !!(values.q || values.stage || values.assignee || values.attention || values.fresh);

  // The address can change from outside (an ageing band, Clear, the back button): show what is really applied.
  const { q, group, bucket, stage, assignee, min, attention, fresh } = values;
  React.useEffect(() => {
    const f = form.current;
    if (!f) return;
    for (const [name, value] of Object.entries({ q, group, bucket, stage, assignee, min })) {
      const el = f.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (el && el !== document.activeElement) el.value = value;
    }
    (f.elements.namedItem('attention') as HTMLInputElement).checked = attention;
    (f.elements.namedItem('new') as HTMLInputElement).checked = fresh;
  }, [q, group, bucket, stage, assignee, min, attention, fresh]);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const go = (extra: Array<[string, string]>) => {
    clearTimeout(timer.current);
    const p = new URLSearchParams(keep);
    for (const [k, v] of extra) if (v.trim()) p.set(k, v.trim());
    const s = p.toString();
    start(() => router.push(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  };
  const apply = () => { if (form.current) go([...new FormData(form.current).entries()].map(([k, v]) => [k, String(v)])); };

  return (
    <form ref={form} role="search" aria-label="Filter bills" aria-busy={pending} className="tff-card space-y-2 p-2.5"
      onSubmit={(e) => { e.preventDefault(); apply(); }}
      onChange={(e) => {
        const el = e.target as unknown as HTMLInputElement;
        clearTimeout(timer.current);
        if (el.name === 'q' || el.name === 'min') timer.current = setTimeout(apply, 500); else apply();
      }}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input name="q" type="search" defaultValue={q} placeholder="Client or bill" aria-label="Search client or bill" className={cn(CONTROL, 'w-52 pl-8')} />
        </div>
        <select name="stage" defaultValue={stage} aria-label="Stage" className={CONTROL}>
          <option value="">Any stage</option>
          {stages.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select name="assignee" defaultValue={assignee} aria-label="Assigned to" className={CONTROL}>
          <option value="">Everyone</option>
          {people.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <label className="flex h-9 items-center gap-1.5 px-1 text-sm text-slate-600"><input type="checkbox" name="attention" value="1" defaultChecked={attention} className="accent-teal-600" /> Needs attention</label>
        <label className="flex h-9 items-center gap-1.5 px-1 text-sm text-slate-600"><input type="checkbox" name="new" value="1" defaultChecked={fresh} className="accent-teal-600" /> New</label>
        <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more}
          className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px]', more || moreCount ? 'border-transparent bg-[#E6F6F3] font-medium text-[#0B6B62]' : 'border-dashed border-[#DCDFE5] text-slate-600 hover:border-slate-400')}>
          <ListFilter className="h-3.5 w-3.5" aria-hidden="true" /> More filters{moreCount > 0 && <span className="rounded-full bg-white/80 px-1.5 text-xs tabular-nums">{moreCount}</span>}
        </button>
        {on && <button type="button" onClick={() => go([])} className="h-9 px-1 text-sm text-slate-500 hover:text-slate-900">Clear filters</button>}
      </div>
      {/* Kept in the form while hidden, so a filter that is on is never dropped. */}
      <div className={cn('flex-wrap items-center gap-2 border-t border-[#E8EAEE] pt-2', more ? 'flex' : 'hidden')}>
        <select name="group" defaultValue={group} aria-label="Group" className={cn(CONTROL, 'max-w-60')}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select name="bucket" defaultValue={bucket} aria-label="Ageing" className={CONTROL}>
          <option value="">Any age</option>
          {buckets.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
        </select>
        <input name="min" type="number" min={0} step="any" defaultValue={min} placeholder="Open at least" aria-label="Open amount at least" className={cn(CONTROL, 'w-36 px-3')} />
      </div>
    </form>
  );
}
