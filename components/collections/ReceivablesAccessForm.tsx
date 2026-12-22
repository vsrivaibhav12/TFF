'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ClientSearchCombobox } from '@/components/clients/client-search-combobox';
import { setCollectionsAccessAction } from '@/lib/actions/collections-access';
import { searchClients } from '@/lib/actions/clients';
import type { GrantInput } from '@/lib/services/collections-access';

interface Props {
  userId: string;
  userName: string;
  initial: GrantInput;
  groups: Array<{ id: string; name: string }>;
  /** Names of the clients that already hold a grant, so they can be shown without searching. */
  clientNames: Record<string, string>;
  canEdit: boolean;
}

const MODES: Array<{ value: GrantInput['mode']; label: string; hint: string }> = [
  { value: 'none', label: 'No access', hint: 'Cannot see any receivables.' },
  { value: 'all', label: 'All receivables', hint: 'Every client, including clients added later.' },
  { value: 'selected', label: 'Chosen groups and clients', hint: 'Only the groups and clients picked below.' },
];

/** Who this person can reach in Billing: all receivables, chosen groups, or chosen clients. */
export function ReceivablesAccessForm({ userId, userName, initial, groups, clientNames, canEdit }: Props) {
  const router = useRouter();
  const [mode, setMode] = React.useState<GrantInput['mode']>(initial.mode);
  const [groupIds, setGroupIds] = React.useState<string[]>(initial.groupIds);
  const [clientIds, setClientIds] = React.useState<string[]>(initial.clientIds);
  const [names, setNames] = React.useState<Record<string, string>>(clientNames);
  const [filter, setFilter] = React.useState('');
  const [picker, setPicker] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const shownGroups = groups.filter((g) => g.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const dirty = mode !== initial.mode
    || JSON.stringify([...groupIds].sort()) !== JSON.stringify([...initial.groupIds].sort())
    || JSON.stringify([...clientIds].sort()) !== JSON.stringify([...initial.clientIds].sort());

  async function save() {
    setSaving(true);
    try {
      const r = await setCollectionsAccessAction({ userId, mode, groupIds: mode === 'selected' ? groupIds : [], clientIds: mode === 'selected' ? clientIds : [] });
      if (r.success) { toast.success('Receivables access saved'); router.refresh(); } else toast.error(r.error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 p-4" aria-labelledby="receivables-access-title">
      <div>
        <h2 id="receivables-access-title" className="text-sm font-medium text-slate-900">Receivables access</h2>
        <p className="text-sm text-slate-500">
          Which clients {userName} can see and work on in Billing. What they can do there comes from the View outstanding and Manage follow-ups capabilities above.
          {!canEdit && ' Only a super admin can change this.'}
        </p>
      </div>

      <fieldset className="space-y-2" disabled={!canEdit}>
        <legend className="sr-only">Access level</legend>
        {MODES.map((m) => (
          <div key={m.value} className="flex items-start gap-2">
            <input id={`access-${m.value}`} type="radio" name="access-mode" className="mt-1" checked={mode === m.value} onChange={() => setMode(m.value)} />
            <label htmlFor={`access-${m.value}`} className="text-sm text-slate-900">
              {m.label}
              <span className="block text-xs text-slate-500">{m.hint}</span>
            </label>
          </div>
        ))}
      </fieldset>

      {mode === 'selected' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="access-group-filter" className="text-xs font-medium text-slate-700">Groups ({groupIds.length} chosen)</label>
            <Input id="access-group-filter" placeholder="Search groups" value={filter} onChange={(e) => setFilter(e.target.value)} disabled={!canEdit} />
            <ul className="max-h-56 space-y-1 overflow-auto rounded-lg border border-slate-200 p-2">
              {shownGroups.map((g) => (
                <li key={g.id} className="flex items-center gap-2 text-sm">
                  <input
                    id={`grp-${g.id}`}
                    type="checkbox"
                    disabled={!canEdit}
                    checked={groupIds.includes(g.id)}
                    onChange={(e) => setGroupIds((prev) => (e.target.checked ? [...prev, g.id] : prev.filter((x) => x !== g.id)))}
                  />
                  <label htmlFor={`grp-${g.id}`} className="text-slate-900">{g.name}</label>
                </li>
              ))}
              {shownGroups.length === 0 && <li className="text-sm text-slate-500">No groups match.</li>}
            </ul>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-700">Individual clients ({clientIds.length} chosen)</div>
            {canEdit && (
              <ClientSearchCombobox
                async
                value={picker}
                onChange={(id) => {
                  if (id && !clientIds.includes(id)) {
                    setClientIds((prev) => [...prev, id]);
                    // Fetch the name so the chosen client can be shown by name.
                    void searchClients({ q: '', limit: 1, id }).then((r) => {
                      if (r.success && r.data[0]) setNames((prev) => ({ ...prev, [id]: r.data[0].business_name }));
                    });
                  }
                  setPicker('');
                }}
                placeholder="Add a client"
              />
            )}
            <ul className="max-h-48 space-y-1 overflow-auto">
              {clientIds.map((id) => (
                <li key={id} className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-sm">
                  <span className="text-slate-900">{names[id] ?? 'Client'}</span>
                  {canEdit && (
                    <button type="button" className="text-slate-500 hover:text-slate-900" aria-label={`Remove ${names[id] ?? 'client'}`} onClick={() => setClientIds((prev) => prev.filter((x) => x !== id))}>
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
              {clientIds.length === 0 && <li className="text-sm text-slate-500">No individual clients chosen.</li>}
            </ul>
          </div>
        </div>
      )}

      {canEdit && (
        <Button onClick={save} disabled={saving || !dirty}>{saving ? 'Saving' : 'Save access'}</Button>
      )}
    </section>
  );
}
