// A task has one main person (`tasks.assigned_to`) and may have others (`task_assignees`). A person's own tasks are both.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Add to the select of a query that goes through `forPerson`. */
export const MINE = 'mine:task_assignees(user_id)';
export const isPerson = (id: string | undefined | null): id is string => !!id && UUID.test(id);

/** Only the tasks this person is on, as the main person or as one of the others. The id is checked, so it is safe inside or(). */
export function forPerson(query: any, userId: string): any {
  if (!isPerson(userId)) return query.eq('assigned_to', userId);
  return query.eq('mine.user_id', userId).eq('mine.role', 'assignee').or(`assigned_to.eq.${userId},mine.not.is.null`);
}

/** The same for several people: tasks that any of them is on. */
export function forAnyOf(query: any, userIds: string[]): any {
  const ids = userIds.filter(isPerson);
  return query.in('mine.user_id', ids).eq('mine.role', 'assignee').or(`assigned_to.in.(${ids.join(',')}),mine.not.is.null`);
}

/** The people on a task, the main one first, each once. Older tasks name only the main one. */
export function peopleOf<T extends { id: string }>(main: T | null | undefined, others: T[]): T[] {
  const all = main ? [main, ...others] : others;
  return all.filter((p, i) => all.findIndex((x) => x.id === p.id) === i);
}
