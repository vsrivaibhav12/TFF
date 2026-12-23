// Editing a tracker before it is published. Pure.
import { itemKey, newStage, type StageItem, type TrackerItem } from '@/lib/services/tracker-rules';

/** Where a service with no tracker starts: its checklist, one stage for each step. Two templates may share a step name. */
export function startFromChecklist(steps: Array<{ id: string; title: string }>, newId: () => string): TrackerItem[] {
  const seen = new Set<string>();
  return steps.filter((s) => { const k = s.title.trim().toLowerCase(); return !!k && !seen.has(k) && !!seen.add(k); }).map((s) => newStage(newId(), s.title.trim().slice(0, 60), s.id));
}

/** Another service's design with stages of its own. Columns are shared, so they stay the same ones. */
export function copyItems(items: TrackerItem[], newId: () => string): TrackerItem[] {
  const shown = items.filter((i) => !i.hidden);
  const ids = new Map(shown.filter((i): i is StageItem => i.type === 'stage').map((s) => [s.id, newId()]));
  const to = (id: string | null) => (id ? ids.get(id) ?? null : null);
  return shown.map((i) => (i.type === 'column' ? { ...i } : { ...i, id: ids.get(i.id)!, templateStepId: null, after: to(i.after), notSameAs: to(i.notSameAs) }));
}

/** Take an item out. Anything that tasks may already carry is hidden, so what was recorded is kept. */
export function removeItem(items: TrackerItem[], key: string, published: ReadonlySet<string>): TrackerItem[] {
  const item = items.find((i) => itemKey(i) === key);
  const keep = published.has(key) || (item?.type === 'stage' && !!item.templateStepId);
  return keep ? items.map((i) => (itemKey(i) === key ? { ...i, hidden: true } : i)) : items.filter((i) => itemKey(i) !== key);
}

export function moveItem(items: TrackerItem[], from: string, to: string): TrackerItem[] {
  const a = items.findIndex((i) => itemKey(i) === from);
  const b = items.findIndex((i) => itemKey(i) === to);
  if (a < 0 || b < 0 || a === b) return items;
  const out = [...items];
  out.splice(b, 0, ...out.splice(a, 1));
  return out;
}

/** An item's rules in a few words, for the closed row. */
export function describe(item: TrackerItem, items: TrackerItem[], columnName: (id: string) => string, person: (id: string) => string): string[] {
  const stage = (id: string) => items.find((i): i is StageItem => i.type === 'stage' && i.id === id)?.name ?? 'a removed stage';
  const names = (ids: string[]) => ids.map(person).join(', ');
  const out: string[] = [];
  if (item.people.length > 0) out.push(`Only ${names(item.people)}`);
  if (item.onlyIf) out.push(`Only if ${columnName(item.onlyIf.columnId)} ${item.onlyIf.op === 'filled' ? 'is filled in' : `${item.onlyIf.op === 'is' ? 'is' : `is ${item.onlyIf.op}`} ${item.onlyIf.value}`}`);
  if (item.type === 'column') {
    if (item.waitingWhen) out.push(`"${item.waitingWhen}" marks the task as waiting on the client`);
    return out;
  }
  if (item.after) out.push(`After ${stage(item.after)}`);
  if (item.notSameAs) out.push(`Not by who did ${stage(item.notSameAs)}`);
  if (item.requires.length > 0) out.push(`Needs ${item.requires.map(columnName).join(', ')}`);
  if (item.then.notify.length > 0 || item.then.notifyAssignee) out.push(`Tells ${[...item.then.notify.map(person), ...(item.then.notifyAssignee ? ['the person on the task'] : [])].join(', ')}`);
  if (item.then.askFee) out.push('Asks for the bill');
  if (item.then.complete) out.push('Completes the task');
  return out;
}
