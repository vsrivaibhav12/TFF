import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbour } from '../lib/state/dock-list';

test('stepping through a list stops at the ends and starts at the top', () => {
  const l = ['a', 'b', 'c'];
  assert.equal(neighbour(l, 'a', 1), 'b');
  assert.equal(neighbour(l, 'c', 1), null);
  assert.equal(neighbour(l, 'a', -1), null);
  assert.equal(neighbour(l, null, 1), 'a');
  assert.equal(neighbour(l, 'gone', -1), 'a');
  assert.equal(neighbour([], null, 1), null);
});
