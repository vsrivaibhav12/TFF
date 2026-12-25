import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reportYear } from '../lib/services/report-year';

describe('the year a report opens on', () => {
  it('is the financial year today falls in, so January to March stay in the one that started last April', () => {
    assert.equal(reportYear(undefined, '2026-12-31'), 2026);
    assert.equal(reportYear(undefined, '2027-01-01'), 2026);
    assert.equal(reportYear(undefined, '2027-03-31'), 2026);
    assert.equal(reportYear(undefined, '2027-04-01'), 2027);
  });
  it('is the year asked for when that is a year', () => {
    assert.equal(reportYear('2025', '2027-01-01'), 2025);
    for (const bad of ['', 'abc', '20', '20255']) assert.equal(reportYear(bad, '2027-01-01'), 2026);
  });
});
