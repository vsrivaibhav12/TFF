'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { setRegisterRowDeletedAction } from '@/lib/actions/registers';

/** Rows that were moved to the bin. Nothing is ever deleted for good. */
export function RegisterBin({ registerId, rows }: { registerId: string; rows: Array<{ id: string; name: string; about: string }> }) {
  const router = useRouter();
  const [busy, start] = React.useTransition();
  const restore = (id: string) => start(async () => {
    const r = await setRegisterRowDeletedAction({ registerId, rowId: id, deleted: false }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not bring it back. Try again'); return; }
    toast.success('Brought back');
    router.refresh();
  });
  if (rows.length === 0) return <p className="py-10 text-center text-sm text-slate-500">The bin is empty.</p>;
  return (
    <ul className="tff-card divide-y divide-slate-100">
      {rows.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"><span className="min-w-0"><span className="block truncate text-slate-900">{r.name}</span><span className="block truncate text-xs text-slate-500">{r.about}</span></span><Button size="sm" variant="outline" disabled={busy} onClick={() => restore(r.id)}>Bring back</Button></li>)}
    </ul>
  );
}
