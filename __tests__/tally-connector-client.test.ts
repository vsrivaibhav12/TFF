import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fetchSnapshotFromConnector, CONNECTOR_URL, ConnectorError } from '../lib/services/tally-connector-client';

type Handler = (path: string, init?: RequestInit) => { status?: number; body: unknown } | Error;

function fakeFetch(handler: Handler) {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const impl = (async (url: string, init?: RequestInit) => {
    const path = url.replace(CONNECTOR_URL, '');
    calls.push({ path, init });
    const r = handler(path, init);
    if (r instanceof Error) throw r;
    return {
      ok: (r.status ?? 200) < 400, status: r.status ?? 200,
      json: async () => (typeof r.body === 'string' ? JSON.parse(r.body) : r.body),
      text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)),
    } as Response;
  }) as typeof fetch;
  return { impl, calls };
}

const company = { name: 'SVMD & Associates', tallyGuid: 'c1' };
const groupsBody = { data: [{ name: 'Office Clients', tallyGuid: 'g1', parent: 'Sundry Debtors' }], report: { recordsReturned: 1, countMatch: null } };
const ledgersBody = { data: [{ name: 'A', tallyGuid: 'l1', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [], closingBalance: { amount: '5900', side: 'debit' } }], report: { recordsReturned: 1, countMatch: null } };
const billsBody = { data: [{ ledgerName: 'A', reference: 'PRJ001', billDate: '2026-05-15', dueDate: '2026-06-14', isAdvance: false, closingBalance: { amount: '5900', side: 'debit' } }], report: { recordsReturned: 1, countMatch: null } };

const voucherTypesBody = { data: [{ name: 'GST', parent: 'Sales' }, { name: 'Sales', parent: '' }, { name: 'Receipt', parent: 'Receipt' }], report: { recordsReturned: 3, countMatch: null } };
const rec = (v: Record<string, unknown>) => JSON.stringify({ type: 'record', data: v });
const voucherLines = (complete = true) => [
  JSON.stringify({ type: 'meta', data: {} }),
  rec({ tallyGuid: 'v1', date: '2026-05-20', voucherType: 'GST', voucherNumber: 'GST001', partyName: 'A', amount: '1180', isCancelled: false, isOptional: false }),
  rec({ tallyGuid: 'v2', date: '2026-05-21', voucherType: 'Receipt', voucherNumber: 'R1', partyName: 'A', amount: '1180', isCancelled: false, isOptional: false }),
  rec({ tallyGuid: 'v3', date: '2026-05-22', voucherType: 'GST', voucherNumber: 'GST002', partyName: 'A', amount: '500', isCancelled: true, isOptional: false }),
  rec({ tallyGuid: 'v4', date: '2026-05-23', voucherType: 'Sales', voucherNumber: 'S1', partyName: 'A', amount: '700', isCancelled: false, isOptional: true }),
  JSON.stringify({ type: 'report', data: { recordsReturned: 4, countMatch: true } }),
  ...(complete ? [JSON.stringify({ type: 'complete' })] : []),
].join('\n');

const ok: Handler = (path, init) => {
  if (path === '/api/v1/companies') return { body: { data: [company] } };
  const resource = JSON.parse(String(init?.body ?? '{}')).resource;
  if (resource === 'voucherTypes') return { body: voucherTypesBody };
  if (resource === 'vouchers') return { body: voucherLines() };
  return { body: resource === 'groups' ? groupsBody : resource === 'pendingBills' ? billsBody : ledgersBody };
};

describe('invoices', () => {
  test('an NDJSON stream that never says complete makes the whole snapshot incomplete', async () => {
    const { impl } = fakeFetch((p, i) => (JSON.parse(String(i?.body ?? '{}')).resource === 'vouchers' ? { body: voucherLines(false) } : ok(p, i)));
    const s = await fetchSnapshotFromConnector({ fetchImpl: impl, today: '2026-11-28' });
    assert.equal(s.complete, false);
  });
  test('includeInvoices false skips the voucher fetches and leaves invoices out', async () => {
    const { impl, calls } = fakeFetch(ok);
    const s = await fetchSnapshotFromConnector({ fetchImpl: impl, today: '2026-11-28', includeInvoices: false });
    assert.equal(s.invoices, undefined);
    assert.equal(calls.length, 4);
  });
  test('invoices are asked for from the start of the financial year', async () => {
    const { impl, calls } = fakeFetch(ok);
    await fetchSnapshotFromConnector({ fetchImpl: impl, today: '2027-02-10' });
    const v = calls.map((c) => JSON.parse(String(c.init?.body ?? '{}'))).find((b) => b.resource === 'vouchers');
    assert.equal(v.from, '2026-04-01');
    assert.equal(v.to, '2027-02-10');
  });
});

describe('fetchSnapshotFromConnector', () => {
  test('builds a complete snapshot from companies, groups and ledgers, asking only for read-only data', async () => {
    const { impl, calls } = fakeFetch(ok);
    const s = await fetchSnapshotFromConnector({ fetchImpl: impl, today: '2026-11-28' });
    assert.equal(s.company, 'SVMD & Associates');
    assert.equal(s.complete, true);
    assert.equal(s.groups[0].guid, 'g1');
    assert.equal(s.ledgers[0].guid, 'l1');
    assert.equal(s.ledgers[0].closingBalance, 5900);
    assert.equal(s.bills?.[0].amount, 5900);
    assert.equal(s.asOf, '2026-11-28');
    // Only live sales invoices: cancelled and optional vouchers and non-sales types are left out.
    assert.deepEqual(s.invoices, [{ guid: 'v1', number: 'GST001', date: '2026-05-20', voucherType: 'GST', partyName: 'A', amount: 1180 }]);
    assert.deepEqual(calls.map((c) => c.path), ['/api/v1/companies', '/api/v1/fetch', '/api/v1/fetch', '/api/v1/fetch', '/api/v1/fetch', '/api/v1/fetch']);
    assert.equal(calls.every((c) => !c.init || c.init.method === 'POST' || c.init.method === undefined), true);
  });
  test('complete is false when a fetch reports a count mismatch or fewer records than it returned', async () => {
    const { impl } = fakeFetch((p, i) => {
      const r = ok(p, i) as { body: any };
      if (JSON.parse(String(i?.body ?? '{}')).resource === 'ledgers') return { body: { ...ledgersBody, report: { recordsReturned: 1, countMatch: false } } };
      return r;
    });
    assert.equal((await fetchSnapshotFromConnector({ fetchImpl: impl })).complete, false);
  });
  test('a connector that is not running gives a readable UNREACHABLE error', async () => {
    const { impl } = fakeFetch(() => new TypeError('Failed to fetch'));
    await assert.rejects(fetchSnapshotFromConnector({ fetchImpl: impl }), (e: any) => e instanceof ConnectorError && e.code === 'UNREACHABLE' && /connector/i.test(e.message));
  });
  test('a portal address the connector does not allow gives ORIGIN_NOT_ALLOWED', async () => {
    const { impl } = fakeFetch(() => ({ status: 403, body: { code: 'ORIGIN_NOT_ALLOWED' } }));
    await assert.rejects(fetchSnapshotFromConnector({ fetchImpl: impl }), (e: any) => e.code === 'ORIGIN_NOT_ALLOWED' && /allowedOrigins/.test(e.message));
  });
  test('no open company, or more than one, is refused with a clear message', async () => {
    const none = fakeFetch(() => ({ body: { data: [] } }));
    await assert.rejects(fetchSnapshotFromConnector({ fetchImpl: none.impl }), (e: any) => e.code === 'COMPANY_COUNT');
    const two = fakeFetch(() => ({ body: { data: [company, { name: 'Other', tallyGuid: 'c2' }] } }));
    await assert.rejects(fetchSnapshotFromConnector({ fetchImpl: two.impl }), (e: any) => e.code === 'COMPANY_COUNT');
  });
  test('an HTTP error from the connector is reported with its status', async () => {
    const { impl } = fakeFetch(() => ({ status: 500, body: { error: 'Tally is not responding' } }));
    await assert.rejects(fetchSnapshotFromConnector({ fetchImpl: impl }), (e: any) => e.code === 'HTTP' && /Tally is not responding/.test(e.message));
  });
});
