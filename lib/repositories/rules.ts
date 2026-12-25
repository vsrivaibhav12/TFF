import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import { isNotApplied } from '@/lib/repositories/trackers';
import { CLIENT_FIELDS } from '@/lib/services/client-sheet';
import type { Register, RegisterRow } from '@/lib/services/registers';
import type { Library } from '@/lib/services/rule-sources';
import type { Outcome, Rule, RunCount } from '@/lib/services/rule-runner';
import type { Match, PastChange, RuleDefinition } from '@/lib/services/rules';

// Rules and what they read and write. The scheduled job passes its service client; screens and Run now pass the admin's own.
// Kept apart from the billing loader: the Tally sync uses that one and must never depend on anything here.

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
/** Some older tables keep times without a zone. They are in UTC. */
const utc = (t: string) => (/(Z|[+-]\d\d(:?\d\d)?)$/.test(t) ? t : `${t.replace(' ', 'T')}Z`);
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };

// The rules themselves --------------------------------------------------------------------------------

export interface SavedRule { id: string; name: string; source: string; definition: RuleDefinition; is_on: boolean; on_since: string | null; last_run_at: string | null; last_problem: string | null; is_archived: boolean }
const RULE = 'id, name, source, definition, is_on, on_since, last_run_at, last_problem, is_archived';
/** Null while the database update waits. */
export async function listRules(): Promise<SavedRule[] | null> {
  const { data, error } = await createClient().from('rules').select(RULE).eq('is_archived', false).order('name').order('id').limit(200);
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data ?? []) as SavedRule[];
}
export async function getRule(id: string): Promise<SavedRule | null> {
  const { data, error } = await createClient().from('rules').select(RULE).eq('id', id).maybeSingle();
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data as SavedRule | null) ?? null;
}
export async function insertRule(fields: Record<string, unknown>): Promise<string> {
  return must(await createClient().from('rules').insert(fields).select('id').single())!.id as string;
}
/** False when there is no such rule. */
export async function updateRule(id: string, fields: Record<string, unknown>): Promise<boolean> {
  return (must(await createClient().from('rules').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select('id')) ?? []).length > 0;
}
export interface RuleHit { id: string; record_label: string; outcome: string; details: string; acted_at: string }
export interface RuleRun { id: string; ran_at: string; looked: number; done: number; skipped: number; failed: number; note: string }
export async function ruleHistory(id: string): Promise<{ hits: RuleHit[]; runs: RuleRun[] }> {
  const sb = createClient();
  const [hits, runs] = await Promise.all([
    sb.from('rule_hits').select('id, record_label, outcome, details, acted_at').eq('rule_id', id).order('acted_at', { ascending: false }).order('id').limit(200),
    sb.from('rule_runs').select('id, ran_at, looked, done, skipped, failed, note').eq('rule_id', id).order('ran_at', { ascending: false }).order('id').limit(30),
  ]);
  return { hits: (must(hits) ?? []) as RuleHit[], runs: (must(runs) ?? []) as RuleRun[] };
}

// What a run writes down -------------------------------------------------------------------

const STUCK_MS = 5 * 60_000;
export const ruleBook = (sb: SupabaseClient) => ({
  async listOn(): Promise<Rule[]> {
    return (must(await sb.from('rules').select('id, name, source, definition, on_since, has_baseline, owner_id').eq('is_on', true).eq('is_archived', false).not('on_since', 'is', null).order('created_at').order('id').limit(200)) ?? []) as Rule[];
  },
  async claim(id: string): Promise<boolean> {
    const now = Date.now();
    const free = `running_since.is.null,running_since.lt.${new Date(now - STUCK_MS).toISOString()}`;
    return (must(await sb.from('rules').update({ running_since: new Date(now).toISOString() }).eq('id', id).eq('is_on', true).or(free).select('id')) ?? []).length > 0;
  },
  async release(id: string, problem: string | null) {
    must(await sb.from('rules').update({ running_since: null, last_run_at: new Date().toISOString(), last_problem: problem?.slice(0, 500) ?? null }).eq('id', id));
  },
  async listSeen(id: string): Promise<Map<string, string>> {
    const rows = await fetchAll<{ record_key: string; value: string }>(() => sb.from('rule_seen').select('record_key, value').eq('rule_id', id).order('record_key'), 50000, 1000, null);
    return new Map(rows.map((r) => [r.record_key, r.value]));
  },
  /** `onSince` guards against a rule that was changed while it ran: its new start must not be marked as done. */
  async saveSeen(id: string, changed: Map<string, string>, fresh: boolean, onSince: string) {
    if (fresh) must(await sb.from('rule_seen').delete().eq('rule_id', id));
    await readInChunks([...changed], 500, async (part) => { must(await sb.from('rule_seen').upsert(part.map(([record_key, value]) => ({ rule_id: id, record_key, value })), { onConflict: 'rule_id,record_key' })); return []; });
    if (fresh) must(await sb.from('rules').update({ has_baseline: true }).eq('id', id).eq('on_since', onSince));
  },
  async listHits(id: string, sinceDay: string): Promise<Set<string>> {
    const rows = await fetchAll<{ record_key: string; mark: string }>(() => sb.from('rule_hits').select('record_key, mark').eq('rule_id', id).gte('acted_at', `${sinceDay}T00:00:00+05:30`));
    return new Set(rows.map((r) => `${r.record_key}|${r.mark}`));
  },
  async startHit(id: string, m: Match): Promise<string | null> {
    const { data, error } = await sb.from('rule_hits').insert({ rule_id: id, record_key: m.record.key, record_label: m.record.label.slice(0, 300), mark: m.mark }).select('id').single();
    if (error?.code === '23505') return null;
    if (error) throw error;
    return data.id as string;
  },
  async endHit(hitId: string, outcome: Outcome, details: string) { must(await sb.from('rule_hits').update({ outcome, details: details.slice(0, 1000) }).eq('id', hitId)); },
  async addRun(id: string, c: RunCount) { must(await sb.from('rule_runs').insert({ rule_id: id, ...c })); },
  async turnOff(id: string) { must(await sb.from('rules').update({ is_on: false }).eq('id', id)); },
  /** Of these people, those the ordinary access rules let see the record (or, for 'bill_change', work on the bill). */
  async whoSees(kind: 'tasks' | 'clients' | 'register' | 'bills' | 'bill_change', id: string, users: string[]): Promise<string[]> {
    const data = must(await sb.rpc('people_who_see', { p_kind: kind, p_id: id, p_users: users })) as unknown[] | null;
    return (data ?? []).map(String);
  },
});

// What rules look at ------------------------------------------------------------------------------------

export async function loadLibrary(sb: SupabaseClient, registerId: string | null): Promise<Library> {
  const base = () => sb.from('tracker_columns').select('id, name, kind, scope, options, task_field, formula, is_archived');
  const [shared, own] = await Promise.all([
    base().in('scope', ['job', 'client', 'client_year', 'bill']).order('created_at').order('id').limit(1000),
    registerId ? base().eq('scope', 'register').eq('register_id', registerId).order('created_at').order('id').limit(200) : { data: [], error: null },
  ]);
  const rows = (must(shared) ?? []) as any[];
  return { tracker: rows.filter((c) => c.scope !== 'bill'), bill: rows.filter((c) => c.scope === 'bill'), register: (must(own) ?? []) as any[] };
}
export async function loadStaff(sb: SupabaseClient): Promise<Array<{ id: string; name: string; isAdmin: boolean }>> {
  const rows = must(await sb.from('users_profile').select('id, full_name, email, role').in('role', ['admin', 'team']).eq('is_active', true).eq('is_deleted', false).order('full_name').limit(1000)) ?? [];
  return (rows as any[]).map((u) => ({ id: u.id, name: u.full_name || u.email, isAdmin: u.role === 'admin' }));
}
export async function loadRegister(sb: SupabaseClient, id: string): Promise<Register | null> {
  return must(await sb.from('registers').select('id, name, note, icon, row_label, belongs_to, access, everyone_edits, is_archived').eq('id', id).eq('is_archived', false).maybeSingle()) as Register | null;
}

const TASK = 'id, title, status, priority, due_date, completed_date, period_key, period_year, period_month, period_quarter, assigned_to, sub_service_id, task_number, is_blocked_on_client, arn_reference, bill_reference, bill_amount, created_at, people:task_assignees(user_id, role), clients!tasks_client_id_fkey(business_name), sub_services!tasks_sub_service_id_fkey(name), client_gst_registrations(gstin, label), tracker_task_values(column_id, value)';
/** Open tasks, and those that changed lately, so that a rule can see one being completed. */
export async function loadTasks(sb: SupabaseClient, sinceDay: string): Promise<any[]> {
  const rows = await fetchAll<any>(() => sb.from('tasks').select(TASK).eq('is_deleted', false).or(`status.in.(pending,in_progress),updated_at.gte.${sinceDay}`));
  return rows.map((t) => ({ ...t, created_at: utc(t.created_at) }));
}
export async function loadClients(sb: SupabaseClient): Promise<any[]> {
  const rows = await fetchAll<any>(() => sb.from('clients').select([...CLIENT_FIELDS, 'created_at', 'tracker_client_values(client_id, column_id, fy, value)'].join(', ')).eq('is_deleted', false));
  return rows.map((c) => ({ ...c, created_at: utc(c.created_at) }));
}
export async function loadRegisterRows(sb: SupabaseClient, id: string): Promise<RegisterRow[]> {
  const rows = await fetchAll<any>(() => sb.from('register_rows').select('id, title, created_at, clients(business_name), tasks(title, due_date, clients(business_name)), register_values(column_id, value)').eq('register_id', id).eq('is_deleted', false));
  return rows.map((r) => {
    const task = one<any>(r.tasks);
    return { id: r.id, title: r.title, created_at: r.created_at, client: one<any>(r.clients)?.business_name ?? null, values: r.register_values ?? [], task: task ? { title: task.title, due: task.due_date, client: one<any>(task.clients)?.business_name ?? null } : null };
  });
}

export interface RuleBill {
  id: string; ledgerGuid: string; reference: string; clientId: string; client: string; group: string | null; status: 'open' | 'cleared'; billDate: string; dueDate: string; original: number; open: number; firstSeen: string; clearedOn: string | null;
  tracking: { assigned_to: string | null; sent_on: string | null; next_follow_up_date: string | null; promise_date: string | null; promise_amount: number | null } | null;
  values: Array<{ column_id: string; value: string }>;
}
/** Open bills of the firm's clients, and those Tally cleared lately. Reads Tally's tables and never writes to them. */
export async function loadBills(sb: SupabaseClient, sinceDay: string): Promise<RuleBill[]> {
  const [ledgers, bills, tracking, values] = await Promise.all([
    fetchAll<any>(() => sb.from('tally_ledgers').select('guid, client_id, clients(business_name, is_deleted, client_groups!clients_group_id_fkey(name))').not('client_id', 'is', null).eq('is_present', true).eq('ignored', false), 50000, 1000, 'guid'),
    fetchAll<any>(() => sb.from('tally_bills').select('id, ledger_guid, reference, status, bill_date, due_date, original_amount, amount, first_seen_at, cleared_on').or(`status.eq.open,cleared_on.gte.${sinceDay}`)),
    fetchAll<any>(() => sb.from('bill_tracking').select('id, ledger_guid, reference, assigned_to, sent_on, next_follow_up_date, promise_date, promise_amount')),
    fetchAll<any>(() => sb.from('bill_values').select('ledger_guid, reference, column_id, value').order('ledger_guid').order('reference').order('column_id'), 50000, 1000, null),
  ]);
  const owner = new Map(ledgers.flatMap((l) => { const c = one<any>(l.clients); return c && !c.is_deleted ? [[l.guid as string, { id: l.client_id as string, name: c.business_name as string, group: (one<any>(c.client_groups)?.name ?? null) as string | null }] as const] : []; }));
  const key = (r: any) => `${r.ledger_guid}~${r.reference}`;
  const tracked = new Map(tracking.map((t) => [key(t), t]));
  const own = new Map<string, any[]>();
  for (const v of values) { const k = key(v); const l = own.get(k); if (l) l.push(v); else own.set(k, [v]); }
  return bills.flatMap((b): RuleBill[] => {
    const c = owner.get(b.ledger_guid);
    if (!c) return [];
    return [{
      id: b.id, ledgerGuid: b.ledger_guid, reference: b.reference, clientId: c.id, client: c.name, group: c.group, status: b.status, billDate: b.bill_date, dueDate: b.due_date, original: Number(b.original_amount), open: b.status === 'open' ? Number(b.amount) : 0,
      firstSeen: b.first_seen_at, clearedOn: b.cleared_on, tracking: tracked.get(key(b)) ?? null, values: own.get(key(b)) ?? [],
    }];
  });
}

/** Past changes of one column, from the histories the portal keeps. Null where none is kept. */
export async function loadPast(sb: SupabaseClient, source: string, columnId: string, sinceDay: string, bills: RuleBill[]): Promise<PastChange[] | null> {
  const since = `${sinceDay}T00:00:00+05:30`;
  const change = (key: string, from: string | null, to: string | null, at: string): PastChange => ({ key, from: from ?? '', to: to ?? '', at: utc(at) });
  if (source === 'tasks' && columnId === 'status') {
    const rows = await fetchAll<any>(() => sb.from('task_activity').select('id, task_id, old_value, new_value, created_at').eq('action', 'status_changed').gte('created_at', sinceDay));
    return rows.map((r) => change(r.task_id, r.old_value, r.new_value, r.created_at));
  }
  if (source === 'bills' && columnId === 'status') return bills.flatMap((b) => (b.clearedOn ? [{ key: b.id, from: 'open', to: 'cleared', at: b.clearedOn }] : []));
  if (source === 'bills' && /^[0-9a-f-]{36}$/.test(columnId)) {
    const ids = new Map(bills.map((b) => [`${b.ledgerGuid}~${b.reference}`, b.id]));
    const rows = await fetchAll<any>(() => sb.from('bill_value_history').select('id, ledger_guid, reference, old_value, new_value, changed_at').eq('column_id', columnId).gte('changed_at', since));
    return rows.flatMap((r) => { const id = ids.get(`${r.ledger_guid}~${r.reference}`); return id ? [change(id, r.old_value, r.new_value, r.changed_at)] : []; });
  }
  if (source.startsWith('register:') && (columnId === 'title' || /^[0-9a-f-]{36}$/.test(columnId))) {
    const rows = await fetchAll<any>(() => {
      const q = sb.from('register_history').select('id, row_id, old_value, new_value, changed_at, register_rows!inner(register_id)').eq('register_rows.register_id', source.slice(9)).gte('changed_at', since);
      return columnId === 'title' ? q.eq('what', 'title') : q.eq('what', 'value').eq('column_id', columnId);
    });
    return rows.map((r) => change(r.row_id, r.old_value, r.new_value, r.changed_at));
  }
  return null;
}

// What rules may write: these and nothing else ------------------------------------------------------------
// Every write says what the rule saw, and changes nothing when a person has changed it since.

const same = (q: any, field: string, was: string | null) => (was === null ? q.is(field, null) : q.eq(field, was));
export const ruleWrites = (sb: SupabaseClient) => ({
  /** Whether this column is part of the tracker of the task's service. */
  async onTracker(subServiceId: string | null, columnId: string): Promise<boolean> {
    if (!subServiceId) return false;
    const row = must(await sb.from('service_trackers').select('items').eq('sub_service_id', subServiceId).maybeSingle()) as { items: Array<{ type: string; columnId?: string }> } | null;
    return (row?.items ?? []).some((i) => i.type === 'column' && i.columnId === columnId);
  },
  async taskField(id: string, field: 'due_date' | 'assigned_to', was: string | null, value: string, fromAction: string, by: string | null): Promise<boolean> {
    const done = must(await same(sb.from('tasks').update({ [field]: value, updated_at: new Date().toISOString() }).eq('id', id).in('status', ['pending', 'in_progress']).eq('is_deleted', false), field, was).select('id')) as unknown[] | null;
    if (!done?.length) return false;
    if (field === 'assigned_to') {
      must(await sb.from('task_assignees').delete().eq('task_id', id).eq('role', 'assignee'));
      must(await sb.from('task_assignees').insert({ task_id: id, user_id: value, role: 'assignee', assigned_by: by }));
    }
    must(await sb.from('task_activity').insert({ task_id: id, action: fromAction, field_name: field, old_value: was, new_value: value, changed_by: by }));
    return true;
  },
  async clientOwner(id: string, was: string | null, value: string, rule: { id: string; name: string }, by: string | null): Promise<boolean> {
    const done = ((must(await same(sb.from('clients').update({ primary_owner_id: value, updated_at: new Date().toISOString() }).eq('id', id).eq('is_deleted', false), 'primary_owner_id', was).select('id')) ?? []) as unknown[]).length > 0;
    if (done) must(await sb.from('global_audit_log').insert({ action: 'client.update', entity_type: 'client', entity_id: id, performed_by: by, details: { primary_owner_id: value, before: was, rule: rule.name, rule_id: rule.id } }));
    return done;
  },
  async billField(b: RuleBill, field: 'assigned_to' | 'next_follow_up_date', was: string | null, value: string, event: { event_type: 'assign' | 'note'; performed_by: string; occurred_on: string; data: Record<string, unknown> }): Promise<boolean> {
    const at = { ledger_guid: b.ledgerGuid, reference: b.reference };
    let started = false;
    if (!b.tracking) {
      const { error } = await sb.from('bill_tracking').insert({ ...at, client_id: b.clientId, [field]: value });
      if (error && error.code !== '23505') throw error;
      started = !error; // else its follow-up was begun since it was read, perhaps by this rule's step before
    }
    if (!started) {
      const done = must(await same(sb.from('bill_tracking').update({ [field]: value, updated_at: new Date().toISOString() }).match(at), field, was).select('id')) as unknown[] | null;
      if (!done?.length) return false;
    }
    must(await sb.from('bill_events').insert({ ...at, client_id: b.clientId, ...event }));
    return true;
  },
  /** One of the firm's own columns. */
  async own(table: 'bill_values' | 'register_values' | 'tracker_task_values' | 'tracker_client_values', at: Record<string, string>, was: string | null, value: string): Promise<boolean> {
    if (was !== null) return ((must(await sb.from(table).update({ value, updated_at: new Date().toISOString(), updated_by: null }).match(at).eq('value', was).select('value')) ?? []) as unknown[]).length > 0;
    const { error } = await sb.from(table).insert({ ...at, value });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  },
});
