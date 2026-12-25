import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ruleWrites, type RuleBill } from '@/lib/repositories/rules';
import { makeRuleRunner, type Rule, type RunnerDeps } from '@/lib/services/rule-runner';
import { ruleNotices } from '@/lib/services/rule-notices';
import { columnsFor } from '@/lib/services/rule-sources';
import { findMatches, MOST_ACTIONS, ruleProblem, ruleSchema, ruleSentence, valueToSet, wouldHave, type RuleColumn, type RuleDefinition, type RuleRecord } from '@/lib/services/rules';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const col = (id: string, label: string, kind: RuleColumn['kind'], over: Partial<RuleColumn> = {}): RuleColumn => ({ id, label, kind, width: 0, locked: false, ...over });
const COLS = [col('due', 'Due', 'date', { set: true }), col('amount', 'Amount', 'amount', { set: true }), col('state', 'State', 'choice', { set: true, options: ['Open', 'Received', 'Closed'].map((v) => ({ value: v, label: v })) }), col('who', 'Person', 'person', { set: true }), col('name', 'Name', 'text')];
const rec = (key: string, values: RuleRecord['values'], createdAt = '2026-01-01T00:00:00Z'): RuleRecord => ({ key, label: `Sample ${key}`, createdAt, values });
const tell: RuleDefinition['then'] = [{ kind: 'notify', who: 'admins', people: [], columnId: '', message: 'Look at this' }];
const byDate = (days: number, conds: RuleDefinition['if'] = []): RuleDefinition => ({ when: { kind: 'date', columnId: 'due', days }, if: conds, then: tell });
const byChange = (to = '', columnId = 'state', then = tell): RuleDefinition => ({ when: { kind: 'change', columnId, to }, if: [], then });
const ctx = { today: '2026-06-15', run: 'r1', since: '2026-06-01T04:00:00Z', sinceDay: '2026-06-01', seen: new Map<string, string>() };
const keys = (d: RuleDefinition, r: RuleRecord[], c = ctx) => findMatches(d, COLS, r, c).map((m) => m.record.key);

describe('when a rule acts', () => {
  it('on the day, and up to three days late when runs were missed', () => {
    const r = ['2026-06-08', '2026-06-05', '2026-06-04', '2026-06-09'].map((due) => rec(due, { due }));
    assert.deepEqual(keys(byDate(7), r), ['2026-06-08', '2026-06-05']);
    assert.deepEqual(keys(byDate(-3), [rec('a', { due: '2026-06-18' }), rec('b', { due: '2026-06-19' }), rec('c', { due: null })]), ['a']);
  });
  it('never on days before it was turned on', () => {
    assert.deepEqual(keys(byDate(0), [rec('a', { due: '2026-06-14' }), rec('b', { due: '2026-06-15' })], { ...ctx, since: '2026-06-15T04:00:00Z', sinceDay: '2026-06-15' }), ['b']);
  });
  it('on a change since the last run, but not on a record it is seeing for the first time', () => {
    const seen = new Map([['a', 'Open'], ['b', 'Received'], ['c', 'Open']]);
    const r = [rec('a', { state: 'Received' }), rec('b', { state: 'Received' }), rec('c', { state: 'Closed' }), rec('new', { state: 'Received' })];
    assert.deepEqual(keys(byChange('Received'), r, { ...ctx, seen }), ['a']);
    assert.deepEqual(keys(byChange(), r, { ...ctx, seen }), ['a', 'c']);
  });
  it('on a new record that already holds the awaited value', () => {
    const r = [rec('n', { state: 'Received' }, '2026-06-10T00:00:00Z')];
    assert.deepEqual(keys(byChange('Received'), r), ['n']);
    assert.deepEqual(keys(byChange(), r), []);
  });
  it('on records added after it was turned on', () => {
    assert.deepEqual(keys({ when: { kind: 'added' }, if: [], then: tell }, [rec('old', {}), rec('new', {}, '2026-06-01T05:00:00Z')]), ['new']);
  });
  it('only if every condition fits; a blank is never above or below', () => {
    const conds: RuleDefinition['if'] = [{ columnId: 'amount', op: 'above', value: '50,000' }, { columnId: 'state', op: 'not', value: 'Closed' }];
    const due = '2026-06-15';
    assert.deepEqual(keys(byDate(0, conds), [rec('a', { due, amount: 60000 }), rec('b', { due, amount: 50000 }), rec('c', { due, amount: null }), rec('d', { due, amount: 60000, state: 'Closed' })]), ['a']);
    assert.deepEqual(keys(byDate(0, [{ columnId: 'due', op: 'is', value: 'today' }]), [rec('a', { due })]), ['a']);
  });
});

describe('acting once', () => {
  it('starts afresh when what the rule waits for is changed', () => {
    const other = [...COLS, col('sent', 'Sent', 'date')];
    const mark = (when: RuleDefinition['when'], r: RuleRecord, seen = new Map<string, string>()) => findMatches({ when, if: [], then: tell }, other, [r], { ...ctx, seen })[0].mark;
    const r = rec('a', { due: '2026-06-14', sent: '2026-06-14', state: 'Closed', name: 'Closed' });
    const marks = [mark({ kind: 'date', columnId: 'due', days: 0 }, r), mark({ kind: 'date', columnId: 'due', days: 1 }, r), mark({ kind: 'date', columnId: 'sent', days: 0 }, r),
      mark({ kind: 'change', columnId: 'state', to: '' }, r, new Map([['a', 'Open']])), mark({ kind: 'change', columnId: 'name', to: '' }, r, new Map([['a', 'Open']]))];
    assert.equal(new Set(marks).size, marks.length);
  });
});

describe('what a rule may say', () => {
  const bad = (d: RuleDefinition, source = 'tasks', staff: Set<string> | null = null) => ruleProblem(d, COLS, source, staff);
  it('accepts a sound rule and says it in a sentence', () => {
    const d: RuleDefinition = { ...byDate(7, [{ columnId: 'amount', op: 'above', value: '50000' }]), then: [{ kind: 'assign', userId: U1 }, { kind: 'set', columnId: 'due', value: '', from: 'today', days: 3 }] };
    assert.equal(ruleSchema.safeParse(d).success, true);
    assert.equal(bad(d), null);
    assert.equal(ruleSentence(d, COLS, new Map([[U1, 'Asha Sample']]), 'task'), '7 days after Due, if Amount is above 50,000, assign it to Asha Sample and set Due to 3 days after that day.');
  });
  it('refuses columns it may not fill in, columns that are gone and values that do not fit', () => {
    const set = (columnId: string, value: string): RuleDefinition => ({ ...byChange(), then: [{ kind: 'set', columnId, value, from: '', days: 0 }] });
    assert.match(bad(set('name', 'x'))!, /cannot fill in Name/);
    assert.match(bad(set('gone', 'x'))!, /no longer there/);
    assert.match(bad(set('state', 'Nonsense'))!, /does not fit/);
    assert.match(bad(set('who', U2), 'tasks', new Set([U1]))!, /does not fit/);
    assert.match(bad(byChange('Nonsense'))!, /cannot become/);
    assert.match(bad({ ...byChange(), then: [{ kind: 'assign', userId: U1 }] }, `register:${U1}`)!, /no assignee/);
  });
  it('has no way to say anything beyond notify, assign and set', () => {
    for (const kind of ['complete', 'delete', 'payment', 'email', 'sign']) assert.equal(ruleSchema.safeParse({ ...byChange(), then: [{ kind, columnId: 'state', value: 'x' }] }).success, false);
    assert.equal(ruleSchema.safeParse({ ...byDate(0), if: Array(6).fill({ columnId: 'due', op: 'filled', value: '' }) }).success, false);
  });
  it('may fill in only own columns, a task’s due date and a bill’s next call', () => {
    const own = (id: string, scope: string, formula: string | null = null) => ({ id, name: `Own ${scope}${formula ? ' sum' : ''}`, kind: 'text', scope, options: [], task_field: null, formula, is_archived: false }) as any;
    const lib = { tracker: [own(U1, 'job'), own(U2, 'client')], bill: [own('b1', 'bill'), own('b2', 'bill', '[Open]*2')], register: [] };
    const may = (s: string) => columnsFor(s, lib, [], '2026-06-15', null).filter((c) => c.set).map((c) => c.id);
    assert.deepEqual(may('tasks'), ['due', `own:${U1}`]);
    assert.deepEqual(may('clients'), [`own:${U2}`]);
    assert.deepEqual(may('bills'), ['next_call', 'b1']);
    assert.ok(!columnsFor('bills', lib, [], '2026-06-15', null).some((c) => c.id === 'b2'));
  });
  it('counts a date from another column, and gives nothing when that is blank', () => {
    const a = { kind: 'set' as const, columnId: 'due', value: '', from: 'due', days: -2 };
    assert.equal(valueToSet(a, COLS[0], rec('a', { due: '2026-03-01' }), ctx.today), '2026-02-27');
    assert.equal(valueToSet(a, COLS[0], rec('a', {}), ctx.today), null);
  });
});

describe('the past 30 days', () => {
  it('shows dates in the window, and says when no history is kept', () => {
    const r = [rec('a', { due: '2026-05-16' }), rec('b', { due: '2026-05-15' }), rec('c', { due: '2026-06-16' })];
    assert.deepEqual(wouldHave(byDate(0), COLS, r, ctx.today, null).matches.map((m) => m.record.key), ['a']);
    assert.equal(wouldHave(byChange('Closed'), COLS, r, ctx.today, null).unknown, true);
    const past = [{ key: 'a', from: 'Open', to: 'Closed', at: '2026-06-02T00:00:00Z' }, { key: 'b', from: 'Closed', to: 'Open', at: '2026-06-02T00:00:00Z' }];
    assert.deepEqual(wouldHave(byChange('Closed'), COLS, r, ctx.today, past).matches.map((m) => m.record.key), ['a']);
  });
});

function setup(definitions: RuleDefinition[], records: RuleRecord[], over: Partial<RunnerDeps> = {}) {
  const log = { set: [] as string[], told: [] as string[], off: [] as string[], admins: [] as string[], seen: new Map<string, Map<string, string>>(), hits: new Set<string>(), ends: [] as string[], released: [] as Array<string | null>, runs: [] as string[] };
  const rules: Rule[] = definitions.map((definition, i) => ({ id: `r${i}`, name: `Rule ${i}`, source: 'tasks', definition, on_since: ctx.since, has_baseline: true, owner_id: U1 }));
  const deps: RunnerDeps = {
    today: () => ctx.today, late: () => false, listOn: async () => rules, claim: async () => true, release: async (_id, p) => { log.released.push(p); },
    load: async () => ({ columns: COLS, records: records.map((r) => ({ ...r, values: { ...r.values } })) }), people: async () => ({ staff: new Set([U1, U2]), admins: [U1] }),
    listSeen: async (id) => new Map(log.seen.get(id) ?? []), saveSeen: async (id, changed) => { log.seen.set(id, new Map([...(log.seen.get(id) ?? []), ...changed])); },
    listHits: async (id) => new Set([...log.hits].filter((h) => h.startsWith(`${id}|`)).map((h) => h.slice(id.length + 1))),
    startHit: async (id, m) => { const k = `${id}|${m.record.key}|${m.mark}`; if (log.hits.has(k)) return null; log.hits.add(k); return k; }, endHit: async (_h, o, d) => { log.ends.push(`${o}: ${d}`); },
    addRun: async (_id, c) => { log.runs.push(`${c.done}/${c.skipped}/${c.failed}`); }, turnOff: async (id) => { log.off.push(id); }, tellAdmins: async (t) => { log.admins.push(t); },
    notify: async (_r, record, to) => { log.told.push(record.key); return to.length; }, send: async () => {}, assign: async () => null,
    set: async (_r, record, c, v) => { log.set.push(`${record.key}.${c.id}=${v}`); records.find((x) => x.key === record.key)!.values[c.id] = v; return null; }, ...over,
  };
  return { log, rules, run: makeRuleRunner(deps) };
}

describe('a run', () => {
  it('acts once on the same thing, however often it runs', async () => {
    const { log, run } = setup([byDate(0)], [rec('a', { due: ctx.today })]);
    await run(); await run();
    assert.deepEqual(log.told, ['a']);
  });
  it('a rule’s own change never sets off another rule, now or on the next run', async () => {
    const closes = byDate(0); closes.then = [{ kind: 'set', columnId: 'state', value: 'Closed', from: '', days: 0 }];
    const { log, run } = setup([closes, byChange('Closed')], [rec('a', { due: ctx.today, state: 'Open' })]);
    log.seen.set('r1', new Map([['a', 'Open']]));
    await run(); await run();
    assert.deepEqual(log.set, ['a.state=Closed']);
    assert.deepEqual(log.told, []);
  });
  it('stops at the limit, turns itself off and tells the admins', async () => {
    const { log, run } = setup([byDate(0)], Array.from({ length: MOST_ACTIONS + 5 }, (_, i) => rec(`k${i}`, { due: ctx.today })));
    await run();
    assert.equal(log.told.length, MOST_ACTIONS);
    assert.deepEqual(log.off, ['r0']);
    assert.equal(log.admins.length, 1);
  });
  it('one failing rule or action does not stop the rest, and says so', async () => {
    const gone = byChange('', 'gone');
    const { log, run } = setup([gone, byDate(0)], [rec('a', { due: ctx.today }), rec('b', { due: ctx.today })], { notify: async (_r, record) => { if (record.key === 'a') throw new Error('down'); return 1; } });
    const total = await run();
    assert.deepEqual(log.ends, ['failed: Could not do this', 'done: Told 1 person']);
    assert.match(log.released[0]!, /no longer there/);
    assert.equal(log.released[1], null);
    assert.equal(total.failed, 1);
  });
  it('keeps what it had no time for until the next run', async () => {
    let late = true;
    const { log, run } = setup([byChange('Closed')], [rec('a', { state: 'Closed' })], { late: () => late });
    log.seen.set('r0', new Map([['a', 'Open']]));
    await run();
    assert.deepEqual(log.told, []);
    late = false;
    await run();
    assert.deepEqual(log.told, ['a']);
  });
  it('by hand runs only the rule asked for, and its changes still set off no other', async () => {
    const closes: RuleDefinition = { when: { kind: 'manual' }, if: [{ columnId: 'state', op: 'is', value: 'Open' }], then: [{ kind: 'set', columnId: 'state', value: 'Closed', from: '', days: 0 }] };
    const { log, run } = setup([closes, byChange('Closed')], [rec('a', { state: 'Open' }), rec('b', { state: 'Received' })]);
    log.seen.set('r1', new Map([['a', 'Open'], ['b', 'Received']]));
    await run();
    assert.deepEqual(log.set, []); // the morning run leaves it alone
    const r = await run('r0');
    assert.deepEqual(log.set, ['a.state=Closed']);
    assert.equal(r.done, 1);
    await run();
    assert.deepEqual(log.told, []);
  });
  it('leaves a rule alone while another run has it, and never tells people who left', async () => {
    const d = byDate(0); d.then = [{ kind: 'notify', who: 'people', people: ['33333333-3333-4333-8333-333333333333', U2], columnId: '', message: 'x' }];
    const told: string[][] = [];
    const a = setup([d], [rec('a', { due: ctx.today })], { notify: async (_r, _x, to) => { told.push(to); return to.length; } });
    await a.run();
    assert.deepEqual(told, [[U2]]);
    const b = setup([byDate(0)], [rec('a', { due: ctx.today })], { claim: async () => false });
    await b.run();
    assert.deepEqual(b.log.told, []);
  });
});

describe('what people are told', () => {
  it('each record for up to three, one summary for more', () => {
    const q = (userId: string, n: number) => Array.from({ length: n }, (_, i) => ({ userId, record: rec(`k${i}`, {}), message: 'Call today' }));
    const got = ruleNotices({ name: 'Calls', source: 'bills' }, [...q(U1, 3), ...q(U2, 5)]);
    assert.deepEqual(got.filter((n) => n.user_id === U1).map((n) => [n.title, n.related_entity_type, n.related_entity_id]), [['Sample k0', 'bill', 'k0'], ['Sample k1', 'bill', 'k1'], ['Sample k2', 'bill', 'k2']]);
    const [summary, ...more] = got.filter((n) => n.user_id === U2);
    assert.equal(more.length, 0);
    assert.equal(summary.title, 'Calls: 5 bills');
    assert.equal(summary.message, 'Call today: Sample k0; Sample k1; Sample k2 and 2 more');
    assert.equal(summary.related_entity_type, 'billing');
  });
});

/** A small stand-in for the database: tables as lists of rows, with one unique key each. */
function fakeDb(unique: Record<string, string[]>) {
  const tables: Record<string, Array<Record<string, any>>> = {};
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: Array<(r: Record<string, any>) => boolean> = [];
    let patch: Record<string, any> | null = null;
    const q: any = {
      insert: async (row: Record<string, any>) => {
        if (unique[name] && rows.some((r) => unique[name].every((k) => r[k] === row[k]))) return { data: null, error: { code: '23505' } };
        rows.push({ ...row });
        return { data: null, error: null };
      },
      update: (p: Record<string, any>) => { patch = p; return q; },
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; }, is: (k: string) => { tests.push((r) => r[k] === null || r[k] === undefined); return q; },
      match: (m: Record<string, unknown>) => { tests.push((r) => Object.entries(m).every(([k, v]) => r[k] === v)); return q; },
      select: async () => { const hit = rows.filter((r) => tests.every((t) => t(r))); for (const r of hit) Object.assign(r, patch); return { data: hit.map((r) => ({ ...r })), error: null }; },
    };
    return q;
  };
  return { tables, sb: { from } as any };
}

describe('what a rule writes', () => {
  const bill = (tracking: RuleBill['tracking']): RuleBill => ({ id: 'b', ledgerGuid: 'L', reference: 'R', clientId: 'c', client: 'Sample', group: null, status: 'open', billDate: '2026-01-01', dueDate: '2026-01-01', original: 1, open: 1, firstSeen: '', clearedOn: null, tracking, values: [] });
  const event = { event_type: 'note' as const, performed_by: U1, occurred_on: '2026-06-15', data: {} };
  it('both steps on a bill nobody has followed up yet', async () => {
    const db = fakeDb({ bill_tracking: ['ledger_guid', 'reference'] });
    const w = ruleWrites(db.sb);
    assert.equal(await w.billField(bill(null), 'assigned_to', null, U1, event), true);
    assert.equal(await w.billField(bill(null), 'next_follow_up_date', null, '2026-06-20', event), true);
    assert.equal(db.tables.bill_tracking.length, 1);
    assert.equal(db.tables.bill_tracking[0].assigned_to, U1);
    assert.equal(db.tables.bill_tracking[0].next_follow_up_date, '2026-06-20');
    assert.equal(db.tables.bill_events.length, 2);
  });
  it('nothing over what a person has changed meanwhile, and no history for it', async () => {
    const db = fakeDb({ bill_tracking: ['ledger_guid', 'reference'] });
    db.tables.bill_tracking = [{ ledger_guid: 'L', reference: 'R', assigned_to: U2 }];
    const w = ruleWrites(db.sb);
    assert.equal(await w.billField(bill(null), 'assigned_to', null, U1, event), false);
    assert.equal(await w.billField(bill({ assigned_to: U1, sent_on: null, next_follow_up_date: null, promise_date: null, promise_amount: null }), 'assigned_to', U1, U1, event), false);
    assert.equal(db.tables.bill_tracking[0].assigned_to, U2);
    assert.equal(db.tables.bill_events, undefined);
  });
  it('own columns: a new value, a changed one, and neither over a newer one', async () => {
    const db = fakeDb({ register_values: ['row_id', 'column_id'] });
    const w = ruleWrites(db.sb);
    const at = { row_id: 'r', column_id: 'c' };
    assert.equal(await w.own('register_values', at, null, 'one'), true);
    assert.equal(await w.own('register_values', at, 'one', 'two'), true);
    assert.equal(await w.own('register_values', at, 'one', 'three'), false);
    assert.equal(await w.own('register_values', at, null, 'three'), false);
    assert.equal(db.tables.register_values[0].value, 'two');
    assert.equal(db.tables.register_values[0].updated_by, null);
  });
  it('who looks after a client, with a note in the audit', async () => {
    const db = fakeDb({});
    db.tables.clients = [{ id: 'c', is_deleted: false, primary_owner_id: null }];
    assert.equal(await ruleWrites(db.sb).clientOwner('c', null, U1, { id: 'r', name: 'Sample rule' }, null), true);
    assert.equal(db.tables.clients[0].primary_owner_id, U1);
    assert.equal(db.tables.global_audit_log[0].details.rule, 'Sample rule');
  });
});

describe('where rules run', () => {
  const read = (f: string) => readFileSync(f, 'utf8');
  it('once a day away from the Tally sync, and by hand without the service key', () => {
    assert.match(read('app/api/cron/rules/route.ts'), /isAuthorizedCron\(request\)/);
    const cron = JSON.parse(read('vercel.json')).crons.find((c: { path: string }) => c.path === '/api/cron/rules');
    assert.equal(cron.schedule, '20 2 * * *'); // 07:50 in India; the first sync is at 10:30
    for (const f of ['lib/actions/rules.ts', 'lib/services/rule-service.ts', 'lib/services/rule-wired.ts', 'lib/repositories/rules.ts', 'app/admin/rules/page.tsx']) assert.doesNotMatch(read(f), /createServiceClient\(/, f);
  });
  it('write only to the tables listed here, none of them Tally’s', () => {
    const written = [...read('lib/repositories/rules.ts').matchAll(/from\('(\w+)'\)\.(insert|update|upsert|delete)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(written)].sort(), ['bill_events', 'bill_tracking', 'clients', 'global_audit_log', 'rule_hits', 'rule_runs', 'rule_seen', 'rules', 'task_activity', 'task_assignees', 'tasks']);
    assert.match(read('lib/repositories/rules.ts'), /own\(table: 'bill_values' \| 'register_values' \| 'tracker_task_values' \| 'tracker_client_values',/);
  });
});
