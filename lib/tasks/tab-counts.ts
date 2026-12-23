// The counts on the task list's tabs, from open tasks already read. The same rules as the task_tab_counts database function. Pure.

export type TaskTabCounts = { open: number; overdue: number; today: number; week: number; waiting: number; unassigned: number };
export type TabTask = { due_date: string | null; assigned_to: string | null; is_blocked_on_client: boolean | null };

export function tabCountsOf(openTasks: TabTask[], assignedTo: string | undefined, { todayIso, weekEndIso }: { todayIso: string; weekEndIso: string }): TaskTabCounts {
  const mine = openTasks.filter((t) => !assignedTo || (assignedTo === 'unassigned' ? t.assigned_to === null : t.assigned_to === assignedTo));
  const due = (test: (d: string) => boolean) => mine.filter((t) => t.due_date !== null && test(t.due_date)).length;
  return {
    open: mine.length,
    overdue: due((d) => d < todayIso),
    today: due((d) => d === todayIso),
    week: due((d) => d >= todayIso && d <= weekEndIso),
    waiting: mine.filter((t) => t.is_blocked_on_client).length,
    unassigned: openTasks.filter((t) => t.assigned_to === null).length,
  };
}
