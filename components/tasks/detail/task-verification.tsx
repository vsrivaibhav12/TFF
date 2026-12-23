'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ShieldCheck, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { sendBackTaskAction, verifyTaskAction } from '@/lib/actions/task-flags';

/** Shown on a finished task that waits for a check: sign it off, or send it back with a reason. */
export function TaskVerification({ taskId, canVerify, isOwn, onRefresh }: { taskId: string; canVerify: boolean; isOwn: boolean; onRefresh?: () => void }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [reason, setReason] = useState('');

  async function save(run: () => ReturnType<typeof verifyTaskAction>, done: string) {
    setSaving(true);
    const r = await run().catch(() => null);
    setSaving(false);
    if (!r?.success) { toast.error(r?.error ?? 'Could not save. Try again'); return; }
    toast.success(done);
    router.refresh();
    onRefresh?.();
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-[#E8EAEE] bg-slate-50/60 p-3" data-testid="task-verification">
      <p className="text-sm text-slate-700">
        <span className="font-medium text-slate-900">Waiting for a check.</span>{' '}
        {canVerify ? 'Verify it, or send it back with what needs fixing.' : isOwn ? 'Someone else needs to check it.' : 'A reviewer will sign it off or send it back.'}
      </p>
      {canVerify && !sendingBack && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={saving} onClick={() => void save(() => verifyTaskAction({ task_id: taskId }), 'Task verified')} data-testid="task-verify"><ShieldCheck className="h-4 w-4" />Verify</Button>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setSendingBack(true)} data-testid="task-send-back"><Undo2 className="h-4 w-4" />Send back</Button>
        </div>
      )}
      {canVerify && sendingBack && (
        <div className="space-y-2">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} aria-label="What needs fixing" placeholder="What needs fixing" />
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={saving || reason.trim().length < 3} onClick={() => void save(() => sendBackTaskAction({ task_id: taskId, reason: reason.trim() }), 'Task sent back')}>Send back</Button>
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setSendingBack(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
