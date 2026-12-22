'use client';
import { useMemo, type MouseEvent } from 'react';
import { useDockActions, useDockState } from '@/lib/state/dock-state';
import { useRegisterDockList } from '@/lib/state/dock-list';

/** Ties a task list to the side panel: which row is open, and opening a row by clicking anywhere on it. */
export function useTaskPanel(tasks: ReadonlyArray<{ id: string }>) {
  const { push } = useDockActions();
  const top = useDockState().at(-1);
  useRegisterDockList(useMemo(() => tasks.map((t) => t.id), [tasks]));
  return {
    openId: top?.type === 'task' ? top.id : null,
    openRow(e: MouseEvent, id: string) {
      // Links, tick boxes and editors inside the row keep their own click; so does selecting text.
      if ((e.target as HTMLElement).closest('a, button, input, select, textarea, label, [role="checkbox"], [role="combobox"]')) return;
      if (window.getSelection()?.toString()) return;
      push({ type: 'task', id });
    },
  };
}
