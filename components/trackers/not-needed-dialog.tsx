'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { setNotNeededAction } from '@/lib/actions/trackers';

const REASONS = ['Files it themselves', 'Their accountant files it', 'Does not apply to them', 'No longer our client for this'];

export function NotNeededDialog({ client, subServiceId, taskId, onClose }: { client: { id: string; registrationId: string | null; name: string }; subServiceId: string; taskId?: string; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await setNotNeededAction({ sub_service_id: subServiceId, client_id: client.id, registration_id: client.registrationId, reason, task_id: taskId }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not save. Try again'); return; }
    toast.success(`${client.name} marked as not needed`);
    onClose();
    router.refresh();
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{client.name} does not need this</DialogTitle>
          <DialogDescription>No tasks are suggested or created for them for this service, in any period, until you undo it.{taskId ? ' Their open task here is cancelled.' : ''}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">{REASONS.map((r) => <Button key={r} type="button" size="sm" variant={reason === r ? 'default' : 'outline'} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</Button>)}</div>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Reason" maxLength={200} />
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={pending || !reason.trim()}>{pending ? 'Saving…' : 'Mark as not needed'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
