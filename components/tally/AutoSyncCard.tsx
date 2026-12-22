'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Copy, KeyRound, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Pill } from '@/components/ui/pill';
import { createSyncKeyAction, revokeSyncKeyAction } from '@/lib/actions/tally-sync';
import type { SyncHealth } from '@/lib/services/tally-key';

/** The automatic sync: whether it is working, and the key the Tally computer uses. */
export function AutoSyncCard({ state, health, lastOk }: { state: 'unavailable' | 'none' | 'active'; health: SyncHealth | null; lastOk: string | null }) {
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'replace' | 'off' | null>(null);
  const [pending, start] = useTransition();

  const create = () => start(async () => {
    const r = await createSyncKeyAction();
    if (!r.success) { toast.error(r.error); return; }
    setKey(r.data);
    router.refresh();
  });
  const off = () => start(async () => {
    const r = await revokeSyncKeyAction();
    if (!r.success) { toast.error(r.error); return; }
    setKey(null);
    toast.success('Automatic sync switched off');
    router.refresh();
  });

  return (
    <section className="tff-card p-4" aria-label="Automatic sync">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="tff-icon"><RefreshCw className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Automatic sync</h2>
            {health ? <Pill tone={health.tone}>{health.text}</Pill> : <Pill tone="mute" icon={false}>Off</Pill>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {state === 'unavailable' ? 'Available once the automatic Tally sync database update is applied.'
              : state === 'none' ? 'A small helper on the Tally computer can sync Monday to Saturday at 10:30, 13:30 and 16:30. Create a key, then follow the README in tools/tally-auto-sync.'
              : [lastOk ? `Last worked ${lastOk}.` : null, health?.detail].filter(Boolean).join(' ') || 'Runs Monday to Saturday at 10:30, 13:30 and 16:30.'}
          </p>
        </div>
        {state === 'active' ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm('replace')}>Replace key</Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm('off')}>Switch off</Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" disabled={pending || state === 'unavailable'} onClick={create}><KeyRound className="h-4 w-4" /> Create key</Button>
        )}
      </div>
      {key && (
        <div className="tff-note tff-pill-warn mt-3 flex-wrap">
          <span className="basis-full text-xs">Copy this key now. It is not shown again.</span>
          <code className="min-w-0 flex-1 select-all break-all text-xs">{key}</code>
          <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(key).then(() => toast.success('Key copied'), () => toast.error('Select the key and copy it'))}><Copy className="h-4 w-4" /> Copy</Button>
        </div>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => { if (!o) setConfirm(null); }}
        title={confirm === 'off' ? 'Switch off the automatic sync' : 'Replace the sync key'}
        description="The key on the Tally computer stops working at once. Sync now keeps working as before."
        confirmText={confirm === 'off' ? 'Switch off' : 'Replace key'}
        isDestructive={confirm === 'off'}
        onConfirm={() => { const c = confirm; setConfirm(null); if (c === 'off') off(); else create(); }}
      />
    </section>
  );
}
