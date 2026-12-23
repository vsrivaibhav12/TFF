// The work timer's state and arithmetic. Pure. Time is always worked out from the clock, never by counting ticks:
// browsers slow ticks down in windows that are out of sight, which is exactly where this timer is used.

export interface TimerState {
  isRunning: boolean;
  /** Seconds collected before the current run. */
  seconds: number;
  /** When the current run started (epoch ms). */
  startedAt: number | null;
  /** When it was last paused (epoch ms), so time logged later is still dated when it was worked. */
  pausedAt: number | null;
  taskId: string | null;
}

export const IDLE: TimerState = { isRunning: false, seconds: 0, startedAt: null, pausedAt: null, taskId: null };

/** Shorter than this is not worth an entry. */
export const MIN_SECONDS = 60;
/** Longer than this was almost certainly left running by mistake, for example overnight. */
export const MAX_SECONDS = 10 * 3600;

export function parseTimer(raw: string | null): TimerState {
  if (!raw) return IDLE;
  try {
    const p = JSON.parse(raw) as Partial<TimerState> | null;
    if (!p || typeof p !== 'object') return IDLE;
    const seconds = typeof p.seconds === 'number' && p.seconds > 0 ? Math.floor(p.seconds) : 0;
    const isRunning = p.isRunning === true && typeof p.startedAt === 'number';
    return { isRunning, seconds, startedAt: isRunning ? p.startedAt! : null, pausedAt: !isRunning && typeof p.pausedAt === 'number' ? p.pausedAt : null, taskId: typeof p.taskId === 'string' ? p.taskId : null };
  } catch {
    return IDLE;
  }
}

export const elapsedSeconds = (t: TimerState, now: number): number =>
  t.seconds + (t.isRunning && t.startedAt !== null ? Math.max(0, Math.floor((now - t.startedAt) / 1000)) : 0);

export const startTimer = (t: TimerState, now: number, taskId: string | null): TimerState =>
  t.isRunning ? t : { ...t, isRunning: true, startedAt: now, pausedAt: null, taskId: t.taskId ?? taskId };

export const pauseTimer = (t: TimerState, now: number): TimerState =>
  t.isRunning ? { ...t, isRunning: false, seconds: elapsedSeconds(t, now), startedAt: null, pausedAt: now } : t;

export type StopPlan = 'clear' | 'needs_task' | 'too_long' | 'log';

/** What stopping should do. Time is never thrown away without being asked, except under a minute. */
export function stopPlan(seconds: number, taskId: string | null): StopPlan {
  if (seconds < MIN_SECONDS) return 'clear';
  if (seconds > MAX_SECONDS) return 'too_long';
  return taskId ? 'log' : 'needs_task';
}

export const minutesToLog = (seconds: number): number => Math.max(1, Math.ceil(seconds / 60));

export function formatClock(total: number): string {
  const two = (n: number) => n.toString().padStart(2, '0');
  const h = Math.floor(total / 3600);
  const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}
