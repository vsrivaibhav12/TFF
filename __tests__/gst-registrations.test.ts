import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filingRows, nameWithRegistration, registrationChoices, registrationNameProblem, registrationProblem, rowKey, clientOfKey, registrationOfKey } from '@/lib/services/gst-registrations';
import { buildDeadlinePlan, type PlanClientInput } from '@/lib/services/deadline-plan';
import { createDeadlineTasks } from '@/lib/services/deadline-create';
import { markOlderTasks } from '@/lib/services/older-tasks';
import { planRecurring, type PastTask } from '@/lib/services/recurring-tasks';
import { buildFilings } from '@/lib/services/compliance-overview';
import { previousFor } from '@/lib/services/previous-assignee';
import { planClientImport, type KnownClient, type PlanRow } from '@/lib/services/client-import-plan';
import { displayTaskName } from '@/lib/utils';

// Made-up GSTINs: Tamil Nadu (33), Kerala (32) and Karnataka (29) of one PAN.
const [TN, KL, KA, TN2] = ['33ABCDE1234F1Z5', '32ABCDE1234F1Z7', '29ABCDE1234F1Z3', '33ABCDE1234F2Z4'];
const acme = { business_name: 'Acme', gstin: TN, main_gst_closed: false };
const kerala = { id: 'kl', gstin: KL, label: null };

describe('GST registrations', () => {
  it('a client with one GSTIN keeps its plain name and one row', () => {
    assert.deepEqual(filingRows(acme, []), [{ registration_id: null, gstin: null, name: 'Acme' }]);
    assert.deepEqual(filingRows(acme, [kerala]).map((r) => r.name), ['Acme (Tamil Nadu)', 'Acme (Kerala)']);
    assert.deepEqual(filingRows({ ...acme, main_gst_closed: true }, [kerala]).map((r) => r.name), ['Acme (Kerala)']);
    assert.equal(nameWithRegistration('Acme', KL, ' Export unit '), 'Acme (Export unit)');
  });
  it('row keys go both ways', () => {
    assert.equal(rowKey('c', null), 'c');
    assert.deepEqual([clientOfKey(rowKey('c', 'r')), registrationOfKey(rowKey('c', 'r')), registrationOfKey('c')], ['c', 'r', null]);
  });
  it('refuses a GSTIN of another PAN, a repeat, and a second one in a state without a name', () => {
    const c = { pan: 'ABCDE1234F', gstin: TN };
    assert.match(registrationProblem(c, [], '33ABCDE1234F1Z', null) ?? '', /valid/);
    assert.match(registrationProblem(c, [], '32PQRSX5678K1Z1', null) ?? '', /another PAN/);
    assert.match(registrationProblem(c, [], TN, null) ?? '', /already/);
    assert.match(registrationProblem(c, [], TN2, null) ?? '', /Tamil Nadu/);
    assert.equal(registrationProblem(c, [], TN2, 'Second unit'), null);
    assert.equal(registrationProblem(c, [], KL, null), null);
  });
  it('renaming or reopening may not leave two that read the same', () => {
    const second = { gstin: TN2, label: 'Export unit', is_active: true };
    assert.match(registrationNameProblem(acme, [second], TN2, null) ?? '', /Tamil Nadu/);
    assert.equal(registrationNameProblem(acme, [second], TN2, 'Export unit'), null);
    assert.match(registrationNameProblem(acme, [second, { ...kerala, is_active: false }], KL, 'export unit') ?? '', /export unit/);
  });
  it('offers a choice only when there is more than one, and keeps a closed one that is in use', () => {
    const closed = { id: 'ka', gstin: KA, label: null, is_active: false };
    assert.deepEqual(registrationChoices(acme, [closed]), []);
    assert.deepEqual(registrationChoices(acme, [closed], 'ka').map((c) => c.id), [null, 'ka']);
  });
  it('a task name says which registration it is for', () => {
    assert.equal(displayTaskName({ sub_services: { name: 'GSTR-1' }, client_gst_registrations: { gstin: KL, label: null } }), 'GSTR-1 (Kerala)');
    assert.equal(displayTaskName({ sub_services: { name: 'GSTR-1' }, client_gst_registrations: null }), 'GSTR-1');
  });
});

const sub = { id: 's', code: 'G1', name: 'GSTR-1', frequency: 'monthly', period_type: 'monthly', due_day_of_month: 11, due_day_of_quarter: null, due_month: null };
const row = (registration_id: string | null, over: Partial<PlanClientInput> = {}): PlanClientInput => ({
  client_id: 'c', registration_id, per_registration: true, business_name: registration_id ? 'Acme (Kerala)' : 'Acme (Tamil Nadu)', group_name: null, default_assignee_id: null, gst_filing_frequency: null, profile: null, existing_task_id: null, ...over,
});
const past = (gst_registration_id: string | null, period_key: string, assigned_to: string): PastTask => ({ client_id: 'c', gst_registration_id, period_key, assigned_to, due_date: null, is_deleted: false, created_at: '2026-11-01' });
const recurring = (clients: PlanClientInput[], tasks: PastTask[]) => {
  const p = buildDeadlinePlan({ subService: sub as never, periodKey: '2026-12', clients });
  assert.ok(p.ok);
  return planRecurring({ plan: p.plan, subServiceName: 'GSTR-1', past: tasks, activeIds: new Set(['asha', 'ravi']), todayIso: '2027-01-01' });
};

describe('separate rows for each registration', () => {
  it('creates one task for each, with its own person and title', async () => {
    let sent: any[] = [];
    const r = await createDeadlineTasks({
      subService: sub as never, rules: [], override: null, todayIso: '2026-10-05', listClients: async () => [row(null), row('kl')],
      createRows: async (a) => { sent = a.rows; return { created: a.rows.map((x) => ({ client_id: x.client_id, registration_id: x.registration_id, task_id: 't', task_number: 'n' })), failed: [] }; },
    }, { sub_service_id: 's', period_key: '2026-10', due_date: null, priority: 'medium', rows: [{ client_id: 'c', assigned_to: 'asha' }, { client_id: 'c', registration_id: 'kl', assigned_to: 'ravi' }] });
    assert.ok(r.ok);
    assert.deepEqual(sent.map((x) => [x.registration_id, x.assigned_to, x.title]), [[null, 'asha', 'GSTR-1 — Acme (Tamil Nadu) — Oct 2026'], ['kl', 'ravi', 'GSTR-1 — Acme (Kerala) — Oct 2026']]);
    if (r.ok) assert.deepEqual(r.result.created.map((x) => [x.key, x.client_name]), [['c', 'Acme (Tamil Nadu)'], ['c:kl', 'Acme (Kerala)']]);
  });
  it('an older task counts for its own registration only', () => {
    const t = { id: 't', client_id: 'c', gst_registration_id: 'kl', period_key: '2026-10', due_date: '2026-11-11' };
    assert.deepEqual(markOlderTasks([row(null), row('kl')], [t], '2026-10').map((c) => c.existing_task_id), [null, 't']);
  });
  it('recurring tasks fill the missing one, with its own last person, else the client\'s', () => {
    assert.deepEqual(recurring([row(null), row('kl')], [past(null, '2026-12', 'asha'), past('kl', '2026-11', 'ravi')]).create.map((c) => [c.registration_id, c.assigned_to]), [['kl', 'ravi']]);
    assert.deepEqual(recurring([row(null), row('kl')], [past(null, '2026-11', 'asha')]).create.map((c) => [c.registration_id, c.assigned_to]), [[null, 'asha'], ['kl', 'asha']]);
  });
  it('a service filed once for the client ignores the registration on old tasks', () => {
    assert.deepEqual(recurring([row(null, { per_registration: false })], [past('kl', '2026-12', 'asha')]).create, []);
  });
  it('the compliance page says which registration has no task', () => {
    const link = (registration_id: string | null, client_name: string) => ({ sub_service_id: 's', sub_service_name: 'GSTR-1', period_type: 'monthly', client_id: 'c', registration_id, per_registration: true, client_name });
    const task = { id: 't', client_id: 'c', client_name: 'Acme', assignee_id: null, assignee_name: null, sub_service_id: 's', sub_service_name: 'GSTR-1', period_type: 'monthly', due_date: '2026-12-11', status: 'completed', is_stuck: false, completed_date: '2026-12-10', gst_registration_id: null };
    const [f] = buildFilings([task], [link(null, 'Acme (Tamil Nadu)'), link('kl', 'Acme (Kerala)')], 'month', '2026-12-23');
    assert.deepEqual(f.missingClients.map((c) => c.name), ['Acme (Kerala)']);
    assert.equal(f.expected, 2);
  });
  it('last period\'s person falls back to the client\'s main row', () => {
    const all = { c: { userId: 'asha', periodKey: '2026-11' } };
    assert.equal(previousFor(all, 'c:kl')?.userId, 'asha');
    assert.equal(previousFor({ ...all, 'c:kl': { userId: 'ravi', periodKey: '2026-11' } }, 'c:kl')?.userId, 'ravi');
  });
});

describe('importing clients whose PAN is known', () => {
  const known = (): KnownClient[] => [{ id: 'k', name: 'Acme', pan: 'ABCDE1234F', gstin: TN, others: [] }];
  const r = (row_index: number, business_name: string, gstin?: string): PlanRow => ({ row_index, business_name, pan: 'ABCDE1234F', gstin, errors: [] });
  const kinds = (rows: PlanRow[], choices = {}, clients = known()) => [...planClientImport(rows, clients, choices).values()].map((p) => p.kind);
  it('the same name adds the GSTIN, a known GSTIN is skipped, another name asks', () => {
    assert.deepEqual(kinds([r(2, 'acme ', KL), r(3, 'Acme', TN), r(4, 'Beta', KA), r(5, 'Acme')]), ['add_gstin', 'skip', 'ask', 'skip']);
  });
  it('a closed GSTIN is not opened again by an old list', () => {
    const [p] = [...planClientImport([r(2, 'Acme', KL)], [{ ...known()[0], others: [{ gstin: KL, label: null, closed: true }] }], {}).values()];
    assert.equal(p.kind, 'skip');
    assert.match(p.kind === 'skip' ? p.reason : '', /closed/);
  });
  it('follows the choice', () => {
    assert.deepEqual([...planClientImport([r(2, 'Beta', KL)], known(), { 2: 'separate' }).values()], [{ kind: 'create', sharesPan: true }]);
    assert.deepEqual([...planClientImport([r(2, 'Beta', KL)], known(), { 2: 'k' }).values()], [{ kind: 'add_gstin', clientId: 'k', clientName: 'Acme' }]);
    assert.deepEqual(kinds([r(2, 'Beta', KL)], { 2: 'skip' }), ['skip']);
  });
  it('rows of one new client in the same file become one client', () => {
    const plan = [...planClientImport([r(2, 'New Co', TN), r(3, 'New Co', KL)], [], {}).values()];
    assert.deepEqual(plan, [{ kind: 'create', sharesPan: false }, { kind: 'add_gstin', clientId: 'row:2', clientName: 'New Co' }]);
  });
  it('does not change the list it was given, so it can run again', () => {
    const list = known();
    planClientImport([r(2, 'Acme', KL)], list, {});
    assert.deepEqual(list, known());
  });
});

describe('who may change registrations', () => {
  const src = readFileSync('lib/actions/gst-registrations.ts', 'utf8');
  it('every change needs clients.edit and is audited', () => {
    for (const name of ['addGstRegistrationAction', 'renameGstRegistrationAction', 'closeGstRegistrationAction']) {
      const body = src.slice(src.indexOf(`function ${name}`)).split('\nexport ')[0];
      assert.match(body, /requireCapability\(me, 'clients\.edit'\)/, name);
      assert.match(body, /writeAudit\(/, name);
    }
  });
  it('a PAN is shared only after the person confirms', () => {
    const s = readFileSync('lib/services/client-service.ts', 'utf8');
    assert.match(s, /if \(!separateBusiness\)[\s\S]*?'PAN_SHARED'/);
  });
});
