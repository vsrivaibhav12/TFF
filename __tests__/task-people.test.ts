import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forPerson, peopleOf } from '@/lib/repositories/task-people';
import { createTaskSchema } from '@/lib/validation/schemas';

const ID = '11111111-1111-4111-8111-111111111111';
const spy = () => { const calls: string[] = []; const q: any = new Proxy({}, { get: (_t, k) => (k === 'calls' ? calls : (...a: unknown[]) => { calls.push(`${String(k)}(${a.join(',')})`); return q; }) }); return q; };

describe('several people on one task', () => {
  it('a person\'s tasks are those they lead and those they are also on', () => {
    assert.deepEqual(forPerson(spy(), ID).calls, [`eq(mine.user_id,${ID})`, 'eq(mine.role,assignee)', `or(assigned_to.eq.${ID},mine.not.is.null)`]);
  });
  it('text from the address bar never reaches the or() filter', () => {
    assert.deepEqual(forPerson(spy(), 'x,id.not.is.null').calls, ['eq(assigned_to,x,id.not.is.null)']);
  });
  it('the main person comes first and once', () => {
    assert.deepEqual(peopleOf({ id: 'b' }, [{ id: 'a' }, { id: 'b' }]).map((p) => p.id), ['b', 'a']);
    assert.deepEqual(peopleOf({ id: 'b' }, []).map((p) => p.id), ['b']);
    assert.deepEqual(peopleOf(null, []), []);
  });
  it('a new task accepts a list of people', () => {
    const base = { client_id: ID, title: 'Sample task', due_date: '2026-12-31' };
    assert.equal(createTaskSchema.safeParse({ ...base, assignee_ids: [ID] }).success, true);
    assert.equal(createTaskSchema.safeParse({ ...base, assignee_ids: ['nobody'] }).success, false);
  });
  it('putting several people on a new task needs the right to assign', () => {
    const src = readFileSync('lib/actions/tasks.ts', 'utf8');
    const body = src.slice(src.indexOf('export async function createTaskAction')).split('\nexport ')[0];
    assert.match(body, /people\.length > 1\) await requireCapability\(me, 'tasks\.assign'\)/);
  });
});
