'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Pencil, Play, CheckCircle2, RotateCcw, Undo2, XCircle, Ban, AlertTriangle, ShieldAlert, Trash2, ExternalLink, Link2, MoreHorizontal, Timer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useRolePrefix } from '@/lib/hooks/use-role-prefix';
import { useDockActions } from '@/lib/state/dock-state';
import { softDeleteTaskAction } from '@/lib/actions/tasks';
import type { TaskDetailCtx } from './use-task-detail';

type Tone = 'primary' | 'success' | 'danger' | 'default';

type Action = { key: string; label: string; icon: ReactNode; onClick?: () => void; href?: string; tone?: Tone; disabled?: boolean; testId?: string };

const MAIN = new Set(['start', 'complete', 'reopen', 'timer', 'edit']);

function ActionButton({ a }: { a: Action }) {
  return (
    <Button type="button" size="sm" variant={a.tone === 'primary' || a.tone === 'success' ? 'default' : 'outline'} onClick={a.onClick} disabled={a.disabled} data-testid={a.testId}>
      {a.icon}{a.label}
    </Button>
  );
}

/** Every task action in one place: the next steps as buttons, the rest under More. */
export function TaskActionRail({ ctx }: { ctx: TaskDetailCtx }) {
  const prefix = useRolePrefix();
  const { clear } = useDockActions();
  const [moreOpen, setMoreOpen] = useState(false);

  const { task, editMode, editing, setEditing, canEditSteps, canDelete, isClosed, isPending, transitioning, handleTransition, handleBlockedToggle, handleUnstuck, setShowStuckPicker, confirm, router, onRefresh } = ctx;
  const busy = isPending || transitioning !== null;
  const status = task.status;
  const taskUrl = `${prefix}/tasks/${task.id}`;

  async function remove() {
    const ok = await confirm({ title: 'Delete this task?', description: 'It moves to the bin and no longer shows in lists. An admin can restore it.', confirmText: 'Delete task', isDestructive: true });
    if (!ok) return;
    const r = await softDeleteTaskAction(task.id);
    if (!r.success) {
      toast.error(r.error);
      return;
    }
    toast.success('Task deleted');
    clear();
    router.refresh();
    onRefresh?.();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${taskUrl}`);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  }

  const actions: Action[] = [];
  if (canEditSteps) {
    if (status === 'pending') actions.push({ key: 'start', label: 'Start task', icon: <Play className="h-4 w-4" />, tone: 'primary', onClick: () => void handleTransition('in_progress'), disabled: busy, testId: 'stepper-start' });
    if (status === 'in_progress') actions.push({ key: 'complete', label: 'Mark complete', icon: <CheckCircle2 className="h-4 w-4" />, tone: 'success', onClick: () => window.dispatchEvent(new CustomEvent('tff:task-complete', { detail: { taskId: task.id } })), disabled: busy, testId: 'stepper-complete' });
    if (status === 'completed' || status === 'cancelled') actions.push({ key: 'reopen', label: 'Reopen task', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void handleTransition(status === 'completed' ? 'in_progress' : 'pending'), disabled: busy, testId: 'stepper-reopen' });
  }
  if (!isClosed) actions.push({ key: 'timer', label: 'Start timer', icon: <Timer className="h-4 w-4" />, onClick: () => window.dispatchEvent(new CustomEvent('tff:start-timer', { detail: { taskId: task.id } })) });
  if (editMode !== 'none' && !editing) actions.push({ key: 'edit', label: 'Edit details', icon: <Pencil className="h-4 w-4" />, onClick: () => setEditing(true), testId: 'task-edit-button' });
  if (canEditSteps && status === 'in_progress') actions.push({ key: 'back', label: 'Back to pending', icon: <Undo2 className="h-4 w-4" />, onClick: () => void handleTransition('pending'), disabled: busy });
  if (!isClosed) {
    actions.push({ key: 'blocked', label: task.is_blocked_on_client ? 'Unblock' : 'Waiting on client', icon: <Ban className="h-4 w-4" />, tone: task.is_blocked_on_client ? 'primary' : 'default', onClick: handleBlockedToggle, disabled: busy });
    actions.push(
      task.is_stuck
        ? { key: 'unstuck', label: 'Mark unstuck', icon: <ShieldAlert className="h-4 w-4" />, tone: 'primary', onClick: handleUnstuck, disabled: busy }
        : { key: 'stuck', label: 'Mark stuck', icon: <AlertTriangle className="h-4 w-4" />, onClick: () => setShowStuckPicker(true), disabled: busy },
    );
  }
  if (canEditSteps && (status === 'pending' || status === 'in_progress')) actions.push({ key: 'cancel', label: 'Cancel task', icon: <XCircle className="h-4 w-4" />, onClick: () => void handleTransition('cancelled'), disabled: busy });
  if (canDelete) actions.push({ key: 'delete', label: 'Delete task', icon: <Trash2 className="h-4 w-4" />, tone: 'danger', onClick: () => void remove(), disabled: busy });
  actions.push({ key: 'open', label: 'Open full page', icon: <ExternalLink className="h-4 w-4" />, href: taskUrl });
  actions.push({ key: 'copy', label: 'Copy link', icon: <Link2 className="h-4 w-4" />, onClick: () => void copyLink() });

  // The next steps are buttons; everything used now and then sits under More.
  const main = actions.filter((a) => MAIN.has(a.key));
  const rest = actions.filter((a) => !MAIN.has(a.key));
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Task actions">
      {main.map((a) => <ActionButton key={a.key} a={a} />)}
      <Popover open={moreOpen} onOpenChange={setMoreOpen}>
        <PopoverTrigger asChild>
          <Button type="button" size="sm" variant="ghost" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /> More</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-52 p-1.5">
          {rest.map((a) => {
            const cls = cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors disabled:opacity-50', a.tone === 'danger' ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-[#EEF9F7] hover:text-slate-900');
            return a.href
              ? <Link key={a.key} href={a.href} className={cls}>{a.icon}{a.label}</Link>
              : <button key={a.key} type="button" disabled={a.disabled} className={cls} data-testid={a.testId} onClick={() => { setMoreOpen(false); a.onClick?.(); }}>{a.icon}{a.label}</button>;
          })}
        </PopoverContent>
      </Popover>
    </div>
  );
}
