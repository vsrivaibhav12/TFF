'use client';

import { useState, useTransition } from 'react';
import { Bookmark, Star, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { deleteSheetViewAction, saveSheetViewAction, setStartingViewAction } from '@/lib/actions/sheets';
import type { SheetLayout, SheetView } from '@/lib/services/sheet/layout';
import { cn } from '@/lib/utils';

/** Layouts of a sheet by name: a person's own, and those shared with everyone. */
export function ViewsMenu({ scope, hint, note, views, layout, meId, isAdmin, onChange, onApply }: {
  scope: string; hint: string; note: string; views: SheetView[]; layout: SheetLayout; meId: string; isAdmin: boolean; onChange: (views: SheetView[]) => void; onApply: (layout: SheetLayout) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [share, setShare] = useState(false);
  const [pending, start] = useTransition();
  const active = views.find((v) => JSON.stringify(v.layout) === JSON.stringify(layout));

  const save = () => start(async () => {
    const title = name.trim();
    if (!title) return;
    const r = await saveSheetViewAction({ scope, name: title, layout, is_shared: share }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not save. Try again'); return; }
    const old = views.find((v) => v.id === r.data.id);
    onChange([...views.filter((v) => v.id !== r.data.id), { id: r.data.id, owner_id: meId, owner_name: null, name: title, layout, is_shared: share, is_default: share && !!old?.is_default }].sort((a, b) => a.name.localeCompare(b.name)));
    setName('');
    setShare(false);
    toast.success(`Saved "${title}"`);
  });
  const remove = (v: SheetView) => start(async () => {
    const r = await deleteSheetViewAction(v.id).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not delete. Try again'); return; }
    onChange(views.filter((x) => x.id !== v.id));
    toast.success(`Deleted "${v.name}"`);
  });
  const starting = (v: SheetView) => start(async () => {
    const id = v.is_default ? null : v.id;
    const r = await setStartingViewAction({ scope, id }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not save. Try again'); return; }
    onChange(views.map((x) => ({ ...x, is_default: x.id === id })));
    toast.success(id ? `Everyone new to the sheet starts with "${v.name}"` : 'The sheet starts with its usual columns');
  });

  const row = (v: SheetView) => (
    <div key={v.id} className={cn('flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-slate-50', active?.id === v.id && 'bg-[#E6F6F3]')}>
      <button type="button" onClick={() => { onApply(v.layout); setOpen(false); }} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] text-slate-800">{v.name}</span>
        {v.owner_id !== meId && v.owner_name && <span className="block truncate text-xs text-slate-500">by {v.owner_name}</span>}
      </button>
      {v.is_shared && <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Shared with everyone" />}
      {isAdmin && v.is_shared ? (
        <button type="button" disabled={pending} aria-pressed={v.is_default} onClick={() => starting(v)} className="shrink-0 rounded p-1 text-slate-400 hover:text-teal-700" title={v.is_default ? 'The starting view. Select to go back to none' : 'Make this the starting view'} aria-label={`Starting view: ${v.name}`}><Star className={cn('h-3.5 w-3.5', v.is_default && 'fill-teal-600 text-teal-600')} /></button>
      ) : v.is_default ? <Star className="h-3.5 w-3.5 shrink-0 fill-teal-600 text-teal-600" aria-label="The starting view" /> : null}
      {(v.owner_id === meId || isAdmin) && <button type="button" disabled={pending} onClick={() => remove(v)} className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${v.name}`}><Trash2 className="h-3.5 w-3.5" /></button>}
    </div>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" className="max-w-[14rem]"><Bookmark className="mr-1.5 h-4 w-4 shrink-0" /><span className="truncate">{active?.name ?? 'Views'}</span></Button></PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <div className="max-h-72 overflow-y-auto p-1.5">{views.length === 0 ? <p className="px-2 py-3 text-sm text-slate-500">No saved views yet. Set the sheet up the way you like, then save it below.</p> : views.map(row)}</div>
        <div className="space-y-2 border-t border-[#E8EAEE] p-2.5">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Name, for example ${hint}`} maxLength={60} className="h-8 text-sm" onKeyDown={(e) => { if (e.key === 'Enter') save(); }} aria-label="View name" />
          <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="h-3.5 w-3.5 accent-teal-600" />Share with everyone</label>
          <Button size="sm" className="w-full" onClick={save} disabled={pending || !name.trim()}>Save view</Button>
          <p className="text-xs text-slate-500">Saves the columns, filters, sorting and grouping. {note}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
