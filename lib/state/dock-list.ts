'use client';
// The task list the person is working through, so the panel can sit beside it and step up and down.
import { useEffect, useSyncExternalStore } from 'react';

let ids: readonly string[] = [];
const listeners = new Set<() => void>();
const NONE: readonly string[] = [];

export const getDockList = () => ids;
function set(next: readonly string[]) {
  ids = next;
  listeners.forEach((l) => l());
}

/** The task before or after this one; null at either end. With nothing open, stepping starts at the first task. */
export function neighbour(list: readonly string[], current: string | null, direction: 1 | -1): string | null {
  if (list.length === 0) return null;
  const at = current === null ? -1 : list.indexOf(current);
  if (at === -1) return list[0];
  return list[at + direction] ?? null;
}

/** Lists call this with their rows in the order shown. Leaving the page clears it. */
export function useRegisterDockList(next: readonly string[]) {
  const key = next.join(',');
  // The joined key is the real dependency: the array is rebuilt on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { set(next); }, [key]);
  useEffect(() => () => set(NONE), []);
}

export function useDockList(): readonly string[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getDockList, () => NONE);
}
