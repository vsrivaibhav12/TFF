'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { addManualWorkDoneAction } from '@/lib/actions/work-done';
import { elapsedSeconds, IDLE, minutesToLog, parseTimer, pauseTimer, startTimer, stopPlan, type TimerState } from './timer-state';

// One timer per person and computer. It lives in localStorage, so every tab, the installed app and the floating window
// show the same one, and it keeps going when they are closed.
const OLD_KEY = 'tff-global-timer';
let key: string | null = null;
let raw: string | null = null;
let state: TimerState = IDLE;
let saving = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function read(): void {
  if (!key) return;
  const next = localStorage.getItem(key);
  if (next === raw) return;
  raw = next;
  state = parseTimer(next);
}

function write(next: TimerState): void {
  if (!key) return;
  raw = JSON.stringify(next);
  state = next;
  localStorage.setItem(key, raw);
  changed();
}

/** Say whose timer this is. On a shared computer the next person must not log somebody else's time as their own. */
export function setTimerOwner(userId: string): void {
  const next = `${OLD_KEY}:${userId}`;
  if (key === next) return;
  key = next;
  // The timer used to be shared by everyone on the computer; whoever is signed in keeps it.
  const old = localStorage.getItem(OLD_KEY);
  if (old !== null) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, old);
    localStorage.removeItem(OLD_KEY);
  }
  raw = null;
  state = IDLE;
  read();
  changed();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === key) { read(); l(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
}

export const useTimerState = (): TimerState => useSyncExternalStore(subscribe, () => state, () => IDLE);
export const useTimerSaving = (): boolean => useSyncExternalStore(subscribe, () => saving, () => false);

/** Seconds on the clock, refreshed every second. `win` is the window it is shown in, whose own clock is not slowed down. */
export function useElapsed(t: TimerState, win?: Window | null): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    if (!t.isRunning) return;
    const w = win ?? window;
    const id = w.setInterval(() => setNow(Date.now()), 1000);
    return () => w.clearInterval(id);
  }, [t, win]);
  return elapsedSeconds(t, now);
}

export const start = (taskId: string | null): void => { read(); write(startTimer(state, Date.now(), taskId)); };
export const pause = (): void => { read(); write(pauseTimer(state, Date.now())); };
export const discard = (): void => write(IDLE);

/** Start on a task. False when the timer already holds time for another one; time with no task yet moves to this one. */
export function startOn(taskId: string): boolean {
  read();
  if (state.taskId && state.taskId !== taskId && elapsedSeconds(state, Date.now()) > 0) return false;
  write(startTimer({ ...state, taskId }, Date.now(), taskId));
  return true;
}

export interface StopResult { ok: boolean; needsTask?: boolean; message: string | null; /** The time is still on the timer and the person may throw it away. */ kept?: boolean }

/** Stop and log. The timer is emptied only once the time is saved. */
export async function stop(fallbackTaskId: string | null = null): Promise<StopResult> {
  if (saving) return { ok: false, message: null };
  pause();
  const seconds = state.seconds;
  const taskId = state.taskId ?? fallbackTaskId;
  switch (stopPlan(seconds, taskId)) {
    case 'clear':
      discard();
      return { ok: true, message: 'Under a minute, so nothing was logged' };
    case 'needs_task':
      return { ok: false, needsTask: true, kept: true, message: 'Choose the task this time belongs to, then log it' };
    case 'too_long':
      return { ok: false, kept: true, message: 'This timer ran for more than 10 hours. Add the time under Work done, then discard it' };
  }
  saving = true;
  changed();
  try {
    const minutes = minutesToLog(seconds);
    const end = state.pausedAt ?? Date.now();
    const r = await addManualWorkDoneAction({
      task_id: taskId, work_date: new Date(end).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), duration_minutes: minutes, note: 'Logged with timer',
      started_at: new Date(end - seconds * 1000).toISOString(), ended_at: new Date(end).toISOString(),
    });
    if (!r.success) return { ok: false, kept: true, message: r.error };
    discard();
    return { ok: true, message: `Logged ${minutes} min to work done` };
  } catch {
    return { ok: false, kept: true, message: 'Could not reach the server. Your time is kept, so try again' };
  } finally {
    saving = false;
    changed();
  }
}

/** Move to another task: time already on a task is logged there first, then the timer starts again on the new one. */
export async function switchTo(taskId: string): Promise<StopResult> {
  read();
  if (state.taskId === taskId) return { ok: true, message: null };
  // Time with no task yet, or too little to log, simply moves to the chosen task.
  if (!state.taskId || stopPlan(elapsedSeconds(state, Date.now()), state.taskId) === 'clear') {
    write({ ...state, taskId });
    return { ok: true, message: null };
  }
  const r = await stop();
  if (r.ok) start(taskId);
  return r;
}
