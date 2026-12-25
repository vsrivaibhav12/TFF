'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DataList, type ListRow } from '@/components/list/DataList';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ui/use-confirm';
import { createClientGroup, updateClientGroup, deleteClientGroup } from '@/lib/actions/clients';
import { Pencil, Trash2, Plus, Check, X } from 'lucide-react';

interface Group {
  id: string;
  name: string;
  description: string | null;
}

type GroupRow = ListRow & { group: Group };
const START: ListStart = { sort: { columnId: 'name', dir: 'asc' }, density: 'comfortable' };
const COLUMNS: ListColumn[] = [
  { id: 'name', label: 'Name', kind: 'text', width: 260, fixed: true, grow: true, group: false },
  { id: 'description', label: 'Description', kind: 'text', width: 320, grow: true, group: false },
  { id: 'actions', label: 'Actions', kind: 'action', width: 90, fixed: true, plain: true },
];

export default function ClientGroupsClient({ groups }: { groups: Group[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [ConfirmDialog, confirm] = useConfirm();
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  function onCreate() {
    if (!newName.trim()) { toast.error('Group name is required'); return; }
    startTransition(async () => {
      const r = await createClientGroup({ name: newName.trim(), description: newDesc.trim() || undefined });
      if (r.success) {
        toast.success('Group created');
        setNewName('');
        setNewDesc('');
        setShowAdd(false);
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  function onUpdate(id: string) {
    if (!editName.trim()) { toast.error('Group name is required'); return; }
    startTransition(async () => {
      const r = await updateClientGroup(id, { name: editName.trim(), description: editDesc.trim() || undefined });
      if (r.success) {
        toast.success('Group updated');
        setEditingId(null);
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  async function onDelete(id: string) {
    const ok = await confirm({ title: 'Delete Group', description: 'Delete this group? Clients in this group will become ungrouped.' });
    if (!ok) return;
    startTransition(async () => {
      const r = await deleteClientGroup(id);
      if (r.success) {
        toast.success('Group deleted');
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  const rows = useMemo(() => groups.map((g): GroupRow => ({ id: g.id, group: g, values: { name: g.name, description: g.description } })), [groups]);

  return (
    <div className="space-y-6 max-w-4xl">
      <ConfirmDialog />
      <div className="flex justify-end">
        {!showAdd ? (
          <Button variant="outline" size="sm" onClick={() => setShowAdd(true)}>
            <Plus className="h-4 w-4 mr-1" /> Add group
          </Button>
        ) : (
          <div className="w-full tff-card tff-card-pad space-y-3">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Premium clients" />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional description" rows={2} />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={onCreate} disabled={pending} className="bg-teal-600 hover:bg-teal-700">
                <Check className="h-4 w-4 mr-1" /> Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { setShowAdd(false); setNewName(''); setNewDesc(''); }}>
                <X className="h-4 w-4 mr-1" /> Cancel
              </Button>
            </div>
          </div>
        )}
      </div>

      <DataList<GroupRow> id="client-groups" label="Client groups" noun={{ one: 'group', many: 'groups' }} columns={COLUMNS} rows={rows} start={START} search="Search groups" fileName="client-groups"
        cell={({ group: g }, col) => {
          const editing = editingId === g.id;
          if (col === 'name') return editing ? <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8" aria-label="Name" /> : <span className="block truncate font-medium text-slate-900">{g.name}</span>;
          if (col === 'description' && editing) return <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="h-8" aria-label="Description" />;
          if (col !== 'actions') return undefined;
          return editing ? (
            <span className="flex gap-1">
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onUpdate(g.id)} disabled={pending} aria-label="Save"><Check className="h-4 w-4 text-teal-600" /></Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditingId(null)} aria-label="Cancel"><X className="h-4 w-4 text-slate-500" /></Button>
            </span>
          ) : (
            <span className="flex gap-1">
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setEditingId(g.id); setEditName(g.name); setEditDesc(g.description || ''); }} aria-label={`Edit ${g.name}`}><Pencil className="h-4 w-4 text-slate-500" /></Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onDelete(g.id)} aria-label={`Delete ${g.name}`}><Trash2 className="h-4 w-4 text-red-500" /></Button>
            </span>
          );
        }} />
    </div>
  );
}
