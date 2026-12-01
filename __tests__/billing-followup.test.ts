import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { suggestNextFollowUp, followUpGapDays, followUpsDueByAssignee } from '@/lib/services/billing-followup';

describe('suggestNextFollowUp', () => {
  it('widens the gap with each chase', () => {
    assert.deepEqual([0, 1, 2, 5].map(followUpGapDays), [3, 7, 14, 14]);
  });
  it('first chase is the due date plus the typical delay', () => {
    assert.equal(suggestNextFollowUp({ today: '2026-11-01', dueDate: '2026-11-10', followUpsSoFar: 0, typicalDelayDays: 4 }), '2026-11-14');
  });
  it('never suggests a date in the past', () => {
    assert.equal(suggestNextFollowUp({ today: '2026-11-20', dueDate: '2026-11-10', followUpsSoFar: 0, typicalDelayDays: 2 }), '2026-11-20');
  });
  it('skips Sundays', () => {
    // 2026-11-22 is a Sunday
    assert.equal(suggestNextFollowUp({ today: '2026-11-19', dueDate: '2026-11-01', followUpsSoFar: 0, typicalDelayDays: null }), '2026-11-19');
    assert.equal(suggestNextFollowUp({ today: '2026-11-19', dueDate: '2026-11-01', followUpsSoFar: 1, typicalDelayDays: null }), '2026-11-26');
    assert.equal(suggestNextFollowUp({ today: '2026-11-19', dueDate: '2026-11-22', followUpsSoFar: 0, typicalDelayDays: 0 }), '2026-11-23');
  });
});

describe('followUpsDueByAssignee', () => {
  it('counts open bills due today or earlier per assignee, and unassigned ones apart', () => {
    const r = followUpsDueByAssignee([
      { assignedTo: 'u1', nextFollowUpDate: '2026-11-30', status: 'open' },
      { assignedTo: 'u1', nextFollowUpDate: '2026-12-01', status: 'open' },
      { assignedTo: 'u1', nextFollowUpDate: '2026-12-02', status: 'open' },
      { assignedTo: 'u2', nextFollowUpDate: '2026-11-01', status: 'cleared' },
      { assignedTo: null, nextFollowUpDate: '2026-11-01', status: 'open' },
      { assignedTo: 'u2', nextFollowUpDate: null, status: 'open' },
    ], '2026-12-01');
    assert.deepEqual([...r.byAssignee], [['u1', 2]]);
    assert.equal(r.unassigned, 1);
  });
});
