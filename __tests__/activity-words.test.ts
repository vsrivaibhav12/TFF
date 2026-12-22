import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeClientChange, describeTaskActivity } from '../lib/services/activity-words';

test('task history reads as plain words', () => {
  assert.deepEqual(describeTaskActivity({ action: 'status_changed', field_name: 'status', old_value: 'pending', new_value: 'in_progress' }), { text: 'Started', tone: 'accent' });
  assert.deepEqual(describeTaskActivity({ action: 'status_changed', old_value: 'completed', new_value: 'in_progress (reason: wrong period)' }), { text: 'Reopened', tone: 'warn' });
  assert.equal(describeTaskActivity({ action: 'bulk_updated', field_name: 'assigned_to, due_date', new_value: 'updated via bulk action' }).text, 'Changed the owner, due date');
  assert.equal(describeTaskActivity({ action: 'something_new' }).text, 'Something new');
});

test('client history never shows a raw action name', () => {
  assert.equal(describeClientChange('tally.regroup_client').text, 'Group updated to match Tally');
  for (const a of ['client.bulk_delete', 'tally.other_thing', 'client.create']) assert.doesNotMatch(describeClientChange(a).text, /[._]/, a);
});
