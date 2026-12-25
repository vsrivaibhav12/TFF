// What a run of a rule tells each person: one message a record for a few, one summary for more. Pure.
import { nounOf } from '@/lib/services/rule-sources';
import type { RuleRecord } from '@/lib/services/rules';

const EACH = 3;
export interface RuleNotice { user_id: string; title: string; message: string; related_entity_type: string; related_entity_id?: string }

export function ruleNotices(rule: { name: string; source: string }, queued: Array<{ userId: string; record: RuleRecord; message: string }>): RuleNotice[] {
  const register = rule.source.startsWith('register:') ? rule.source.slice(9) : null;
  const one = (r: RuleRecord) => (register ? { related_entity_type: 'register', related_entity_id: register } : { related_entity_type: { tasks: 'task', clients: 'client', bills: 'bill' }[rule.source]!, related_entity_id: r.key });
  const all = register ? { related_entity_type: 'register', related_entity_id: register } : { related_entity_type: { tasks: 'task_list', clients: 'client', bills: 'billing' }[rule.source]! };
  const people = new Map<string, typeof queued>();
  for (const q of queued) { const l = people.get(q.userId); if (l) l.push(q); else people.set(q.userId, [q]); }
  return [...people].flatMap(([user_id, mine]): RuleNotice[] => {
    if (mine.length <= EACH) return mine.map((q) => ({ user_id, title: q.record.label.slice(0, 200), message: q.message, ...one(q.record) }));
    const names = [...new Set(mine.map((q) => q.record.label))];
    const messages = [...new Set(mine.map((q) => q.message))];
    const rest = names.length - EACH;
    return [{ user_id, title: `${rule.name}: ${mine.length} ${nounOf(rule.source).many}`, message: `${messages.join(' ').replace(/[.:]$/, '')}: ${names.slice(0, EACH).join('; ')}${rest > 0 ? ` and ${rest} more` : ''}`.slice(0, 1000), ...all }];
  });
}
