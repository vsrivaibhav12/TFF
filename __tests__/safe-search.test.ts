import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { wrapLike, mergeById } from '@/lib/supabase/safe-search';

describe('wrapLike()', () => {
  it('wraps the term in %', () => {
    assert.equal(wrapLike('Acme'), '%Acme%');
  });

  it('keeps punctuation so names like "ABC Pvt. Ltd." stay searchable', () => {
    assert.equal(wrapLike('ABC Pvt. Ltd.'), '%ABC Pvt. Ltd.%');
    assert.equal(wrapLike('M/s X (India)'), '%M/s X (India)%');
    assert.equal(wrapLike('a,b'), '%a,b%');
  });

  it('escapes LIKE wildcards so they match literally', () => {
    assert.equal(wrapLike('50%'), '%50\\%%');
    assert.equal(wrapLike('a_b'), '%a\\_b%');
  });
});

describe('mergeById()', () => {
  it('deduplicates by id preserving first appearance', () => {
    const result = mergeById([
      [{ id: '1', name: 'a' }, { id: '2', name: 'b' }],
      [{ id: '2', name: 'B' }, { id: '3', name: 'c' }],
    ]);
    assert.deepEqual(result, [
      { id: '1', name: 'a' },
      { id: '2', name: 'b' },
      { id: '3', name: 'c' },
    ]);
  });

  it('skips rows without id', () => {
    const result = mergeById([[{ id: '1', name: 'a' }, { name: 'no-id' }]]);
    assert.deepEqual(result, [{ id: '1', name: 'a' }]);
  });
});
