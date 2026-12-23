'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import { Pause, Play, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { listTimerTasksAction } from '@/lib/actions/timer';
import { formatClock } from '@/lib/timer/timer-state';
import { discard, pause, setTimerOwner, start, startOn, stop, switchTo, useElapsed, useTimerSaving, useTimerState, type StopResult } from '@/lib/timer/timer-store';
import { useFloatingWindow } from '@/lib/timer/floating-window';

const TASK_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Rendered once per page: starts the timer when something asks for it, and fills the floating window while it is open. */
export function TimerHost({ userId }: { userId: string }) {
  const win = useFloatingWindow();

  useEffect(() => {
    setTimerOwner(userId);
    function begin(taskId: string) {
      if (startOn(taskId)) toast.success('Timer started for this task');
      else toast.error('A timer is already running. Stop it first, at the top of the screen');
    }
    const onStart = (e: Event) => {
      const id = (e as CustomEvent).detail?.taskId as string | undefined;
      if (id) begin(id);
    };
    window.addEventListener('tff:start-timer', onStart);
    // "Start timer" on a desktop notification opens the task with this in the address.
    const url = new URL(window.location.href);
    const wanted = url.searchParams.get('timer');
    if (wanted) {
      url.searchParams.delete('timer');
      window.history.replaceState(window.history.state, '', url);
      if (TASK_ID.test(wanted)) begin(wanted);
    }
    return () => window.removeEventListener('tff:start-timer', onStart);
  }, [userId]);

  return win ? createPortal(<FloatingTimer win={win} />, win.document.body) : null;
}

export function FloatingTimer({ win }: { win: Window }) {
  const timer = useTimerState();
  const saving = useTimerSaving();
  const seconds = useElapsed(timer, win);
  const [note, setNote] = useState<StopResult | null>(null);
  const { data } = useSWR(['timer/tasks', timer.taskId], async () => {
    const r = await listTimerTasksAction(timer.taskId);
    if (!r.success) throw new Error(r.error);
    return r.data;
  }, { refreshInterval: 300_000, keepPreviousData: true });
  const tasks = data ?? [];

  async function choose(id: string) {
    if (!id) return;
    setNote(await switchTo(id));
  }

  // Toasts appear in the portal window, which may be hidden, so messages are shown here instead.
  return (
    <div className="flex h-screen flex-col gap-2 bg-white p-3 text-slate-900">
      <div className="flex items-center gap-2">
        <div className={`flex-1 font-mono text-2xl font-semibold tabular-nums ${timer.isRunning ? 'text-teal-700' : 'text-slate-500'}`} role="timer">
          {formatClock(seconds)}
        </div>
        {timer.isRunning
          ? <Button size="sm" variant="outline" onClick={pause} disabled={saving}><Pause className="mr-1 h-3.5 w-3.5" />Pause</Button>
          : <Button size="sm" onClick={() => { setNote(null); start(null); }} disabled={saving}><Play className="mr-1 h-3.5 w-3.5" />{seconds > 0 ? 'Resume' : 'Start'}</Button>}
        {seconds > 0 && <Button size="sm" variant="outline" onClick={async () => setNote(await stop())} disabled={saving}><Square className="mr-1 h-3 w-3" />Log</Button>}
      </div>
      {/* A plain select: the styled one would open its list in the portal window. */}
      <select
        aria-label="Task"
        className="h-9 w-full rounded-[10px] border border-slate-200 bg-white px-2 text-[13px]"
        value={timer.taskId ?? ''}
        onChange={(e) => void choose(e.target.value)}
        disabled={saving}
      >
        <option value="" disabled>Choose a task</option>
        {timer.taskId && !tasks.some((t) => t.id === timer.taskId) && <option value={timer.taskId}>Current task</option>}
        {tasks.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <div className="flex min-h-[20px] items-start gap-2 text-xs" aria-live="polite">
        <span className={`flex-1 ${note && !note.ok ? 'text-red-600' : 'text-slate-500'}`}>
          {saving ? 'Saving' : note?.message ?? 'Changing the task logs the time so far.'}
        </span>
        {note?.kept && seconds > 0 && !saving && (
          <button className="shrink-0 text-red-600 hover:underline" onClick={() => { discard(); setNote(null); }}>Discard time</button>
        )}
      </div>
    </div>
  );
}
