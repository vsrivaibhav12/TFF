'use client';
import { Pause, PictureInPicture2, Play, Square } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { useDockState } from '@/lib/state/dock-state';
import { formatClock } from '@/lib/timer/timer-state';
import { discard, pause, start, stop, useElapsed, useTimerSaving, useTimerState } from '@/lib/timer/timer-store';
import { closeFloatingWindow, openFloatingWindow, useCanFloat, useFloatingWindow } from '@/lib/timer/floating-window';

/** The timer in the top bar. It is on screen twice (desktop and mobile bars), so it holds no state of its own. */
export function GlobalTimer() {
  const timer = useTimerState();
  const saving = useTimerSaving();
  const seconds = useElapsed(timer);
  const canFloat = useCanFloat();
  const floating = useFloatingWindow();
  const pathname = usePathname();
  const dock = useDockState();

  // The task the user is looking at right now: the top dock panel, else a /tasks/<id> page.
  const topDock = dock[dock.length - 1];
  const contextTaskId =
    topDock?.type === 'task'
      ? topDock.id
      : pathname.match(/\/tasks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22})/i)?.[1] ?? null;

  async function handleStop() {
    const r = await stop(contextTaskId);
    if (!r.message) return;
    if (r.ok) toast.success(r.message);
    else toast.error(r.needsTask ? 'Open the task this time belongs to, then stop the timer again' : r.message, r.kept ? { action: { label: 'Discard time', onClick: discard } } : undefined);
  }

  const float = canFloat && (
    <button
      onClick={() => { if (floating) closeFloatingWindow(); else openFloatingWindow().catch(() => toast.error('The browser did not open the floating timer')); }}
      className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-teal-700 md:inline-flex"
      title={floating ? 'Close the floating timer' : 'Float the timer above other windows'}
      aria-label={floating ? 'Close the floating timer' : 'Float the timer above other windows'}
      data-testid="float-timer"
    >
      <PictureInPicture2 className="h-4 w-4" />
    </button>
  );

  // Idle and empty: a single play button. The full readout appears once there is time to show.
  if (!timer.isRunning && seconds === 0) {
    return (
      <div className="flex items-center">
        <button
          onClick={() => start(contextTaskId)}
          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-teal-700 hover:bg-slate-100 transition-colors"
          title="Start timer"
          aria-label="Start timer"
        >
          <Play className="h-4 w-4" />
        </button>
        {float}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-full px-2 py-1 transition-colors hover:bg-white">
        <div className={`text-xs font-mono font-medium px-2 tabular-nums ${timer.isRunning ? 'text-teal-700' : 'text-slate-500'}`}>
          {formatClock(seconds)}
        </div>
        <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
          {!timer.isRunning ? (
            <button onClick={() => start(contextTaskId)} disabled={saving} className="p-1 rounded-full text-slate-500 hover:text-teal-600 hover:bg-teal-50 transition-colors" title="Start timer" aria-label="Start timer">
              <Play className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button onClick={pause} className="p-1 rounded-full text-amber-500 hover:text-amber-600 hover:bg-amber-50 transition-colors" title="Pause timer" aria-label="Pause timer">
              <Pause className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={handleStop}
            className="p-1 rounded-full text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
            title="Stop and log time"
            aria-label="Stop and log time"
            disabled={saving}
          >
            <Square className="h-3 w-3" />
          </button>
        </div>
      </div>
      {float}
    </div>
  );
}
