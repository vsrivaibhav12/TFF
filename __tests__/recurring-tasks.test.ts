import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDeadlinePlan } from '../lib/services/deadline-plan';
import { markOlderTasks } from '../lib/services/older-tasks';
import { assigneeCounts, planRecurring, type PastTask } from '../lib/services/recurring-tasks';

const client = (id: string, dflt: string | null = null) => ({ client_id: id, business_name: `Client ${id}`, group_name: null, default_assignee_id: dflt, gst_filing_frequency: null, profile: null, existing_task_id: null });
const past = (client_id: string, period_key: string | null, assigned_to: string | null, over: Partial<PastTask> = {}): PastTask => ({ client_id, period_key, assigned_to, due_date: null, is_deleted: false, created_at: '2026-11-01', ...over });
const sub = { id: 's', code: 'G1', name: 'GSTR-1', frequency: 'monthly', period_type: 'monthly', due_day_of_month: 11, due_day_of_quarter: null, due_month: null };

function run(clients: ReturnType<typeof client>[], pastTasks: PastTask[], today = '2027-01-01') {
  const planned = buildDeadlinePlan({ subService: sub as never, periodKey: '2026-12', clients });
  assert.ok(planned.ok);
  return planRecurring({ plan: planned.plan, subServiceName: 'GSTR-1', past: pastTasks, activeIds: new Set(['asha', 'ravi']), todayIso: today });
}

describe('recurring tasks', () => {
  it('gives each client to whoever did it last, else the default person', () => {
    const r = run([client('a'), client('b', 'ravi'), client('c', 'ravi'), client('d')], [
      past('a', '2026-10', 'ravi'), past('a', '2026-11', 'asha'), past('b', '2026-11', 'left'),
    ]);
    assert.deepEqual(r.create.map((c) => [c.client_id, c.assigned_to]), [['a', 'asha'], ['b', 'ravi'], ['c', 'ravi']]);
    assert.deepEqual(r.noPerson, ['Client d']);
    assert.equal(r.opensOn, '2027-01-01');
    assert.equal(r.dueDate, '2027-01-11');
    assert.equal(r.blocked, null);
  });

  it('never creates a second task, or brings back one that was deleted', () => {
    const r = run([client('a', 'asha'), client('b', 'asha'), client('c', 'asha')], [
      past('a', '2026-12', 'asha'), past('b', '2026-12', 'asha', { is_deleted: true }), past('c', null, 'asha', { due_date: '2027-01-11' }),
    ]);
    assert.deepEqual(r.create, []);
  });

  it('does nothing once the due date has passed', () => assert.equal(run([client('a', 'asha')], [], '2027-01-12').blocked, 'due_passed'));

  it('counts the notices per person', () => assert.deepEqual([...assigneeCounts([{ assigned_to: 'x' }, { assigned_to: 'x' }, { assigned_to: 'y' }])], [['x', 2], ['y', 1]]));

  it('the job is authorised and scheduled, and only the server may create the tasks', () => {
    const route = readFileSync('app/api/cron/recurring-tasks/route.ts', 'utf8');
    for (const part of ['isAuthorizedCron(request)', 'createServiceClient()', 'maxDuration = 60']) assert.ok(route.includes(part), part);
    assert.ok(readFileSync('vercel.json', 'utf8').includes('/api/cron/recurring-tasks'));
    const sql = readFileSync('db/migrations/2026-12-23-recurring-tasks.sql', 'utf8');
    assert.match(sql, /revoke all on function public\.auto_create_deadline_tasks\([^)]*\) from public, anon, authenticated/);
    assert.match(readFileSync('lib/actions/recurring-tasks.ts', 'utf8'), /requireRole\('admin'\)/);
  });
});

it('the deadline screen counts an older task with no period as already there', () => {
  const t = (id: string, client_id: string, period_key: string | null, due_date: string) => ({ id, client_id, period_key, due_date });
  const r = markOlderTasks([client('a'), client('b'), client('c')], [t('t1', 'a', null, '2027-01-11'), t('t2', 'b', '2026-11', '2027-01-11'), t('t3', 'c', null, '2026-12-11')], '2026-12');
  assert.deepEqual(r.map((c) => c.existing_task_id), ['t1', null, null]);
});
