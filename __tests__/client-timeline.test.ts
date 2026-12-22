import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClientTimeline, hoursText } from '../lib/services/client-timeline';

const empty = { tasks: [], bills: [], billEvents: [], work: [], dsc: [], changes: [] };

test('everything about a client lands in one list, newest first', () => {
  const out = buildClientTimeline({
    ...empty,
    tasks: [{ id: '1', taskId: 'x', taskName: 'GSTR-1', action: 'status_changed', field_name: 'status', old_value: 'in_progress', new_value: 'completed', at: '2026-12-10T06:00:00Z', who: 'Asha' }],
    bills: [{ reference: '101', status: 'open', billDate: '2026-12-12', dueDate: null, originalAmount: 12500, openAmount: 12500 }],
    work: [{ id: '2', date: '2026-12-09', createdAt: '2026-12-11T06:00:00Z', minutes: 90, note: null, who: 'Asha', taskName: 'GSTR-1' }],
    changes: [{ id: '3', action: 'tally.link', performed_at: '2026-12-01T06:00:00Z', performed_by: [{ full_name: 'Ravi' }] }],
  }, '2026-12-22');
  assert.deepEqual(out.map((i) => i.title), ['Bill 101 raised', 'GSTR-1', '1h 30m of work on GSTR-1', 'Linked to a Tally ledger']);
  assert.equal(out[0].detail, '₹12,500');
  assert.equal(out[2].at, '2026-12-09');
  assert.equal(out[3].who, 'Ravi');
});

test('a DSC shows as expired only once it has', () => {
  const dsc = [{ id: 'd', holder_name: 'Ravi', issued_date: '2025-01-01', expiry_date: '2027-01-01' }];
  assert.deepEqual(buildClientTimeline({ ...empty, dsc }, '2026-12-22').map((i) => i.title), ['DSC issued']);
  assert.deepEqual(buildClientTimeline({ ...empty, dsc }, '2027-01-01').map((i) => i.title), ['DSC expired', 'DSC issued']);
});

test('hours read plainly', () => assert.deepEqual([45, 60, 95].map(hoursText), ['45m', '1h', '1h 35m']));
