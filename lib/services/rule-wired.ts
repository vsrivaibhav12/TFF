import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as repo from '@/lib/repositories/rules';
import { ownValue, readOwnId } from '@/lib/services/sheet/library';
import { buildClientRows } from '@/lib/services/client-sheet';
import { registrationName } from '@/lib/services/gst-registrations';
import { notify } from '@/lib/services/notification-service';
import { buildRegisterRows } from '@/lib/services/registers';
import { makeRuleRunner, type Loaded } from '@/lib/services/rule-runner';
import { ruleNotices } from '@/lib/services/rule-notices';
import { columnsFor } from '@/lib/services/rule-sources';
import type { RuleRecord } from '@/lib/services/rules';
import type { CellValue } from '@/lib/services/sheet/cells';
import { buildTaskRows, taskLocks } from '@/lib/services/task-sheet';
import { chunkArray } from '@/lib/supabase/fetch-all';
import { formatDateIST, todayIST } from '@/lib/utils';

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const named = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' · ') || 'Untitled';
export interface SourceData extends Loaded { bills: repo.RuleBill[]; tasks: Map<string, any> }

/** Every record of a source with its columns, as the client given may read them. */
export async function loadSource(sb: SupabaseClient, source: string, sinceDay: string, withRecords = true): Promise<SourceData> {
  const registerId = source.startsWith('register:') ? source.slice(9) : null;
  const [library, staff, register, raw] = await Promise.all([
    repo.loadLibrary(sb, registerId), repo.loadStaff(sb), registerId ? repo.loadRegister(sb, registerId) : null,
    !withRecords ? [] : source === 'tasks' ? repo.loadTasks(sb, sinceDay) : source === 'clients' ? repo.loadClients(sb) : source === 'bills' ? repo.loadBills(sb, sinceDay) : repo.loadRegisterRows(sb, registerId!),
  ]);
  const people = staff.map((s) => ({ value: s.id, label: s.name }));
  const columns = columnsFor(source, library, people, todayIST(), register);
  const out: SourceData = { columns, records: [], bills: [], tasks: new Map() };
  if (source === 'tasks') {
    const tasks = (raw as any[]).map((t) => {
      const gst = one<any>(t.client_gst_registrations);
      return { ...t, client: one<any>(t.clients)?.business_name ?? '', service: one<any>(t.sub_services)?.name ?? '', gst: gst ? registrationName(gst.gstin, gst.label) : '', also: (t.people ?? []).filter((p: any) => p.role === 'assignee' && p.user_id !== t.assigned_to).map((p: any) => p.user_id) };
    });
    const values = tasks.flatMap((t) => (t.tracker_task_values ?? []).map((v: any) => ({ ...v, task_id: t.id })));
    const rows = buildTaskRows(tasks, values, library.tracker, new Map(staff.map((s) => [s.id, s.name])), false);
    out.tasks = new Map(tasks.map((t) => [t.id, t]));
    out.records = rows.map((r) => ({ key: r.id, label: named(r.values.title as string, r.values.client as string), createdAt: out.tasks.get(r.id).created_at, values: r.values }));
  } else if (source === 'clients') {
    const clients = raw as any[];
    const made = new Map(clients.map((c) => [c.id, c.created_at]));
    out.records = buildClientRows(clients, clients.flatMap((c) => c.tracker_client_values ?? []), library.tracker).map((r) => ({ key: r.id, label: named(r.values.client as string), createdAt: made.get(r.id), values: r.values }));
  } else if (source === 'bills') {
    out.bills = raw as repo.RuleBill[];
    const kinds = new Map(library.bill.filter((c) => !c.formula).map((c) => [c.id, c.kind]));
    out.records = out.bills.map((b) => ({
      key: b.id, label: named(b.client, `Bill ${b.reference}`), createdAt: b.firstSeen,
      values: {
        status: b.status, client: b.client, group: b.group, bill: b.reference, bill_date: b.billDate, due_date: b.dueDate, original: b.original, open: b.open, person: b.tracking?.assigned_to ?? null, sent_on: b.tracking?.sent_on ?? null,
        next_call: b.tracking?.next_follow_up_date ?? null, promise_date: b.tracking?.promise_date ?? null, promise_amount: b.tracking?.promise_amount == null ? null : Number(b.tracking.promise_amount),
        ...Object.fromEntries(b.values.filter((v) => kinds.has(v.column_id)).map((v) => [v.column_id, ownValue(kinds.get(v.column_id)!, v.value)])),
      },
    }));
  } else {
    const rows = raw as Awaited<ReturnType<typeof repo.loadRegisterRows>>;
    const made = new Map(rows.map((r) => [r.id, r.created_at]));
    out.records = buildRegisterRows(rows, library.register).map((r) => ({ key: r.id, label: named(r.values.title as string, r.values.client as string), createdAt: made.get(r.id)!, values: r.values }));
  }
  return out;
}

const NEWER = 'Not changed: somebody changed it just before';
const text = (v: CellValue | undefined): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const kindOf = (source: string) => (source.startsWith('register:') ? 'register' : source) as 'tasks' | 'clients' | 'bills' | 'register';

/**
 * The runner. The scheduled job passes the service client and no person; Run now passes the admin's own client and the
 * admin, whose name then stands in the histories.
 */
export function ruleRunnerFor(sb: SupabaseClient, by: string | null) {
  const queued: Array<{ userId: string; record: RuleRecord; message: string }> = [];
  const book = repo.ruleBook(sb);
  const write = repo.ruleWrites(sb);
  const loaded = new Map<string, SourceData>();
  const startedAt = Date.now();
  const billOf = (r: RuleRecord) => loaded.get('bills')!.bills.find((b) => b.id === r.key)!;
  return makeRuleRunner({
    ...book,
    today: todayIST,
    /** The job is cut off after 60 seconds. What is left waits for the next run. */
    late: () => Date.now() - startedAt > 40_000,
    async load(source, sinceDay) { const d = await loadSource(sb, source, sinceDay); loaded.set(source, d); return d; },
    async people() { const all = await repo.loadStaff(sb); return { staff: new Set(all.map((s) => s.id)), admins: all.filter((s) => s.isAdmin).map((s) => s.id) }; },
    async tellAdmins(title, message) {
      const admins = (await repo.loadStaff(sb)).filter((s) => s.isAdmin);
      await Promise.all(admins.map((a) => notify({ user_id: a.id, type: 'system_alert', title, message, related_entity_type: 'rules' }, sb)));
    },
    async notify(rule, record, to, message) {
      const kind = kindOf(rule.source);
      const may = await book.whoSees(kind, record.key, to);
      for (const userId of may) queued.push({ userId, record, message });
      return may.length;
    },
    async send(rule) {
      const notices = ruleNotices(rule, queued.splice(0));
      for (const part of chunkArray(notices, 10)) await Promise.all(part.map((n) => notify({ ...n, type: 'team_alert' }, sb)));
    },
    async assign(rule, record, userId) {
      if (rule.source === 'clients') return (await write.clientOwner(record.key, text(record.values.owner), userId, rule, by)) ? null : NEWER;
      if (rule.source === 'tasks') {
        const locks = taskLocks(loaded.get('tasks')!.tasks.get(record.key), false);
        const why = locks['*'] ?? locks.person;
        if (why) return why;
        if (!(await write.taskField(record.key, 'assigned_to', text(record.values.person), userId, 'assignment_changed', by))) return NEWER;
        await notify({ user_id: userId, type: 'task_assigned', title: 'Task assigned to you', message: `${record.label}. Assigned by the rule "${rule.name}".`, related_entity_type: 'task', related_entity_id: record.key }, sb);
        return null;
      }
      const bill = billOf(record);
      if (bill.status !== 'open') return 'This bill is already cleared in Tally';
      const performer = by ?? rule.owner_id;
      if (!performer) return 'The person who made this rule is gone. Save the rule again';
      if ((await book.whoSees('bill_change', bill.id, [userId])).length === 0) return 'That person may not manage billing for this client';
      const from = bill.tracking?.assigned_to ?? null;
      const done = await write.billField(bill, 'assigned_to', from, userId, { event_type: 'assign', performed_by: performer, occurred_on: todayIST(), data: { from, to: userId, rule: rule.name } });
      return done ? null : NEWER;
    },
    async set(rule, record, column, value) {
      const was = text(record.values[column.id]);
      const to = String(value);
      if (rule.source === 'tasks') {
        const task = loaded.get('tasks')!.tasks.get(record.key);
        const why = taskLocks(task, false)['*'];
        if (why) return why;
        if (column.id === 'due') return (await write.taskField(record.key, 'due_date', was, to, 'rule_updated', by)) ? null : NEWER;
        const { columnId } = readOwnId(column.id)!;
        if (await write.onTracker(task.sub_service_id, columnId)) return `${column.label} is part of this service's tracker, which people fill in`;
        return (await write.own('tracker_task_values', { task_id: record.key, column_id: columnId }, was, to)) ? null : NEWER;
      }
      if (rule.source === 'clients') {
        const { columnId, year } = readOwnId(column.id)!;
        return (await write.own('tracker_client_values', { client_id: record.key, column_id: columnId, fy: year }, was, to)) ? null : NEWER;
      }
      if (rule.source === 'bills') {
        const bill = billOf(record);
        if (bill.status !== 'open') return 'This bill is already cleared in Tally';
        if (column.id !== 'next_call') return (await write.own('bill_values', { ledger_guid: bill.ledgerGuid, reference: bill.reference, column_id: column.id }, was, to)) ? null : NEWER;
        if (to < todayIST()) return `The next call cannot be in the past (${formatDateIST(to)})`;
        const performer = by ?? rule.owner_id;
        if (!performer) return 'The person who made this rule is gone. Save the rule again';
        return (await write.billField(bill, 'next_follow_up_date', was, to, { event_type: 'note', performed_by: performer, occurred_on: todayIST(), data: { field: 'next_call', from: was, to, rule: rule.name } })) ? null : NEWER;
      }
      return (await write.own('register_values', { row_id: record.key, column_id: column.id }, was, to)) ? null : NEWER;
    },
  });
}
