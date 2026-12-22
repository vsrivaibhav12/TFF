import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestAssignee } from '../lib/services/previous-assignee';

const active = new Set(['a', 'b']);
const prev = { userId: 'a', periodKey: '2026-10' };

test('last period wins over the default, and says which period', () => {
  assert.deepEqual(suggestAssignee({ previous: prev, defaultId: 'b', activeIds: active }), { userId: 'a', reason: 'Did this for Oct 2026' });
});
test('a person who has left is skipped, for the default too', () => {
  assert.deepEqual(suggestAssignee({ previous: { ...prev, userId: 'gone' }, defaultId: 'b', activeIds: active }), { userId: 'b', reason: 'Default for this client' });
  assert.equal(suggestAssignee({ previous: null, defaultId: 'gone', activeIds: active }), null);
});
