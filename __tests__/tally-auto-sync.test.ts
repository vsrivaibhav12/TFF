import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hashSyncKey, keyFromHeader, newSyncKey, syncHealth } from '../lib/services/tally-key';
import { makeFeeReader } from '../lib/services/tally-snapshot';

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : []; });

describe('automatic Tally sync', () => {
  it('accepts only a whole key in the header', () => {
    const key = newSyncKey();
    assert.equal(keyFromHeader(`Bearer ${key}`), key);
    assert.notEqual(newSyncKey(), key);
    assert.match(hashSyncKey(key), /^[0-9a-f]{64}$/);
    for (const bad of [null, '', key, `Bearer ${key}x`, 'Bearer tffsync_short', `Basic ${key}`]) assert.equal(keyFromHeader(bad), null);
  });

  it('says plainly whether it is working', () => {
    const now = Date.parse('2026-12-22T06:00:00Z');
    const s = { createdAt: '2026-12-01T00:00:00Z', lastAttemptAt: '2026-12-22T05:00:00Z', lastOkAt: '2026-12-22T05:00:00Z', lastError: null };
    assert.equal(syncHealth(s, now).text, 'Working');
    assert.equal(syncHealth({ ...s, lastError: 'Tally was closed' }, now).detail, 'Tally was closed');
    assert.equal(syncHealth({ ...s, lastOkAt: '2026-12-18T05:00:00Z' }, now).tone, 'warn');
    assert.equal(syncHealth({ ...s, lastAttemptAt: null, lastOkAt: null }, now).text, 'Waiting for the first sync');
  });

  it('only the Tally entry point may act without a signed-in person, and only after checking the key', () => {
    const users = ['app', 'lib', 'components'].flatMap(files).filter((f) => readFileSync(f, 'utf8').includes('runWithServiceClient')).map((f) => f.replace(/\\/g, '/')).sort();
    assert.deepEqual(users, ['app/api/webhooks/tally-sync/route.ts', 'lib/supabase/service-scope.ts']);
    const route = readFileSync('app/api/webhooks/tally-sync/route.ts', 'utf8');
    assert.ok(route.indexOf('if (!owner)') > 0 && route.indexOf('if (!owner)') < route.indexOf('arrayBuffer()'));
    assert.ok(!route.includes('confirmedCompany'));
  });
});

describe('the fee in an invoice', () => {
  const fee = makeFeeReader(
    [{ name: 'Sales Accounts', parent: 'Primary' }, { name: 'Professional fees', parent: 'Sales Accounts' }, { name: 'Duties & Taxes', parent: 'Current Liabilities' }],
    [{ name: 'A', parent: 'Sundry Debtors' }, { name: 'Audit fees', parent: 'Professional fees' }, { name: 'CGST', parent: 'Duties & Taxes' }, { name: 'Challan paid', parent: 'Loans' }],
  );
  it('leaves out GST and recovered expenses, and takes off a discount', () => {
    assert.equal(fee([{ ledgerName: 'A', debit: '1380' }, { ledgerName: 'Audit fees', credit: '1000' }, { ledgerName: 'CGST', credit: '180' }, { ledgerName: 'Challan paid', credit: '200' }]), 1000);
    assert.equal(fee([{ ledgerName: 'Audit fees', credit: '1000' }, { ledgerName: 'Audit fees', debit: '100' }]), 900);
  });
  it('is unknown when a line cannot be read, or none of them is income', () => {
    assert.equal(fee([{ ledgerName: 'A', debit: '200' }, { ledgerName: 'Challan paid', credit: '200' }]), null);
    assert.equal(fee([]), null);
    assert.equal(fee(undefined), null);
    assert.equal(fee([{ ledgerName: 'Not in the list', credit: '5' }]), null);
  });
});
