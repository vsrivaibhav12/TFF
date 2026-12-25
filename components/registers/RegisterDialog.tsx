'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Building2, Calendar, File, KeyRound, List, Mail, Scale, Users, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { saveRegisterAction } from '@/lib/actions/registers';
import { ICONS, type Register, type RegisterIcon, type RegisterPerson } from '@/lib/services/registers';
import type { Option } from '@/lib/services/sheet/library';

const PICTURE: Record<RegisterIcon, React.ComponentType<{ className?: string }>> = { list: List, file: File, mail: Mail, key: KeyRound, box: Box, building: Building2, calendar: Calendar, wallet: Wallet, users: Users, scale: Scale };
export function RegisterPicture({ icon, className }: { icon: string; className?: string }) {
  const Icon = PICTURE[icon as RegisterIcon] ?? List;
  return <Icon className={className} aria-hidden="true" />;
}
const SELECT = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm';
const BLANK: Omit<Register, 'id'> = { name: '', note: '', icon: 'list', row_label: 'Title', belongs_to: 'none', access: 'admins', everyone_edits: false, is_archived: false };

/** Make a register, or change one: what it is called, what its rows are about, and who may open and change it. */
export function RegisterDialog({ register, people = [], staff, children }: { register?: Register; people?: RegisterPerson[]; staff: Option[]; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      {open && <Form register={register} people={people} staff={staff} done={(id) => { setOpen(false); if (register) router.refresh(); else router.push(`/admin/registers/${id}`); }} cancel={() => setOpen(false)} />}
    </Dialog>
  );
}

function Form({ register, people, staff, done, cancel }: { register?: Register; people: RegisterPerson[]; staff: Option[]; done: (id: string) => void; cancel: () => void }) {
  const [v, setV] = React.useState<Omit<Register, 'id'>>(() => (register ? { ...BLANK, ...register } : BLANK));
  const [chosen, setChosen] = React.useState(() => new Map(people.map((p) => [p.user_id, p.can_edit])));
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError(null); };
  const person = (id: string, how: string) => setChosen((m) => { const n = new Map(m); if (how === 'no') n.delete(id); else n.set(id, how === 'edit'); return n; });
  const save = (is_archived: boolean) => start(async () => {
    const { name, note, icon, row_label, belongs_to, access, everyone_edits } = v;
    const r = await saveRegisterAction({ id: register?.id ?? null, name, note, icon, row_label, belongs_to, access, everyone_edits: access === 'everyone' && everyone_edits, is_archived, people: access === 'people' ? [...chosen].map(([user_id, can_edit]) => ({ user_id, can_edit })) : [] }).catch(() => null);
    if (!r?.success) { setError(r?.error ?? 'Could not save. Try again'); return; }
    toast.success(is_archived ? `${name} is closed. What is in it is kept` : 'Register saved');
    done(r.data.id);
  });

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{register ? `Set up ${register.name}` : 'New register'}</DialogTitle>
        <DialogDescription>{register ? 'Columns are added and changed in the register itself.' : 'A list of your own, worked on like a spreadsheet. You add its columns next. Passwords and PINs belong in the credentials vault, not here.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="reg-name">Name</Label><Input id="reg-name" value={v.name} maxLength={60} placeholder="Notices received" onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="space-y-1.5"><Label htmlFor="reg-note">What it is for (optional)</Label><Input id="reg-note" value={v.note} maxLength={300} onChange={(e) => set({ note: e.target.value })} /></div>
        <fieldset><legend className="mb-1.5 text-sm font-medium">Icon</legend>
          <div className="flex flex-wrap gap-1">{ICONS.map((i) => <button key={i} type="button" aria-label={i} aria-pressed={v.icon === i} onClick={() => set({ icon: i })} className={`rounded-lg border p-2 ${v.icon === i ? 'border-teal-600 bg-teal-50 text-teal-700' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}><RegisterPicture icon={i} className="h-4 w-4" /></button>)}</div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="reg-about">Each row is about</Label>
            <select id="reg-about" className={SELECT} value={v.belongs_to} disabled={!!register} onChange={(e) => set({ belongs_to: e.target.value as Register['belongs_to'] })}><option value="none">Nothing in particular</option><option value="client">A client</option><option value="task">A task</option></select>
            <p className="text-xs text-slate-500">{v.belongs_to === 'none' ? 'Cannot be changed later.' : `People see only the rows of ${v.belongs_to}s they may see. Cannot be changed later.`}</p>
          </div>
          <div className="space-y-1.5"><Label htmlFor="reg-label">First column is called</Label><Input id="reg-label" value={v.row_label} maxLength={40} placeholder="Notice number" onChange={(e) => set({ row_label: e.target.value })} /></div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="reg-access">Who can open it</Label>
          <select id="reg-access" className={SELECT} value={v.access} onChange={(e) => set({ access: e.target.value as Register['access'] })}><option value="admins">Admins only</option><option value="people">Admins and people I choose</option><option value="everyone">Everyone</option></select>
          {v.access === 'everyone' && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="accent-teal-600" checked={v.everyone_edits} onChange={(e) => set({ everyone_edits: e.target.checked })} />Everyone can change it too</label>}
        </div>
        {v.access === 'people' && (
          <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 px-3">
            {staff.map((s) => (
              <li key={s.value} className="flex items-center justify-between gap-3 py-1.5 text-sm"><span className="min-w-0 truncate">{s.label}</span>
                <select aria-label={`What ${s.label} can do`} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm" value={!chosen.has(s.value) ? 'no' : chosen.get(s.value) ? 'edit' : 'view'} onChange={(e) => person(s.value, e.target.value)}><option value="no">Cannot open</option><option value="view">Can look</option><option value="edit">Can change</option></select>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
      <DialogFooter>
        {register && !register.is_archived && <Button variant="ghost" className="text-red-600 sm:mr-auto" disabled={pending} onClick={() => save(true)}>Close this register</Button>}
        <Button variant="ghost" onClick={cancel}>Cancel</Button>
        <Button disabled={pending || !v.name.trim() || !v.row_label.trim()} onClick={() => save(false)}>{pending ? 'Saving…' : register?.is_archived ? 'Open again' : 'Save register'}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
