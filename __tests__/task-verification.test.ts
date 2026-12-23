import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canCheckTask } from '../lib/services/task-modify-guard';

const waiting = { status: 'completed', verification_status: 'pending', assigned_to: 'doer', assignees: [{ id: 'doer' }, { id: 'helper' }] };
const member = (id: string, canVerify = true) => ({ id, isAdmin: false, canVerify });

describe('who may check a finished task', () => {
  it('a team member with the access, but never anyone who did the task', () => {
    assert.equal(canCheckTask(waiting, member('senior')).ok, true);
    assert.equal(canCheckTask(waiting, member('doer')).ok, false);
    assert.equal(canCheckTask(waiting, member('helper')).ok, false);
    assert.equal(canCheckTask(waiting, member('senior', false)).ok, false);
  });
  it('an admin always, even for their own task', () => {
    assert.equal(canCheckTask({ ...waiting, assigned_to: 'boss' }, { id: 'boss', isAdmin: true, canVerify: true }).ok, true);
  });
  it('only a finished task that waits', () => {
    for (const t of [{ ...waiting, status: 'in_progress' }, { ...waiting, verification_status: 'verified' }, { ...waiting, verification_status: 'not_required' }]) {
      assert.equal(canCheckTask(t, member('senior')).ok, false);
    }
  });
});

describe('finishing and checking', () => {
  const service = readFileSync('lib/services/task-service.ts', 'utf8');
  it('a finished task waits only when its service asks for a check', () => {
    assert.match(service, /subServiceNeedsCheck\(task\.sub_service_id\)\)\) updates\.verification_status = 'pending'/);
    assert.equal(service.match(/verification_status = 'pending'/g)?.length, 1);
  });
  it('both actions need the access', () => {
    const src = readFileSync('lib/actions/task-flags.ts', 'utf8');
    assert.equal(src.match(/requireCapability\(me, 'verify_tasks'\)/g)?.length, 2);
  });
});
