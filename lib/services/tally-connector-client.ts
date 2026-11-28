// Reads groups and ledgers from the Tally connector running on this computer.
// Runs in the browser: the connector listens only on 127.0.0.1 and is read-only, so the portal's
// server can never reach it. The result is handed to a server action under the signed-in user's session.

import { snapshotFromConnectorFile, type TallySnapshot } from '@/lib/services/tally-snapshot';

export const CONNECTOR_URL = 'http://127.0.0.1:4318';

export class ConnectorError extends Error {
  code: 'UNREACHABLE' | 'ORIGIN_NOT_ALLOWED' | 'COMPANY_COUNT' | 'HTTP' | 'BAD_DATA';
  constructor(code: ConnectorError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

interface FetchResult { data?: unknown; report?: { recordsReturned?: number; countMatch?: boolean | null } }

/** The financial year starts on 1 April. */
function fyStart(date: string): string {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${year}-04-01`;
}

export async function fetchSnapshotFromConnector(opts: { fetchImpl?: typeof fetch; today?: string; includeInvoices?: boolean } = {}): Promise<TallySnapshot> {
  const doFetch = opts.fetchImpl ?? fetch;
  // Balances and pending bills are as of today in India.
  const asOf = opts.today ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  async function call(path: string, init?: RequestInit, as: 'json' | 'text' = 'json'): Promise<any> {
    let response: Response;
    try {
      response = await doFetch(`${CONNECTOR_URL}${path}`, init);
    } catch {
      throw new ConnectorError('UNREACHABLE', 'Could not reach the Tally connector on this computer. Start the connector, open Tally, and check that your browser allows this site to connect to local apps.');
    }
    let body: any = null;
    if (as === 'text' && response.ok) body = await response.text();
    else { try { body = await response.json(); } catch { /* no body */ } }
    if (!response.ok) {
      if (response.status === 403 && body?.code === 'ORIGIN_NOT_ALLOWED') {
        throw new ConnectorError('ORIGIN_NOT_ALLOWED', 'The connector does not allow this portal address. Add it to allowedOrigins in the connector settings.json and restart the connector.');
      }
      throw new ConnectorError('HTTP', `The connector returned an error (${response.status}): ${body?.error ?? 'unknown error'}`);
    }
    return body;
  }

  const companies = await call('/api/v1/companies');
  const list: Array<{ name: string }> = Array.isArray(companies?.data) ? companies.data : [];
  if (list.length !== 1) {
    throw new ConnectorError('COMPANY_COUNT', list.length === 0
      ? 'No company is open in Tally. Open the firm’s company and try again.'
      : 'More than one company is open in Tally. Close the others so only the firm’s company is open.');
  }
  const company = list[0].name;

  const fetchResource = (resource: 'groups' | 'ledgers' | 'pendingBills' | 'voucherTypes'): Promise<FetchResult> => call('/api/v1/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resource, company, asOf, filters: {} }),
  });
  const groups = await fetchResource('groups');
  const ledgers = await fetchResource('ledgers');
  const bills = await fetchResource('pendingBills');

  // Live sales invoices for the financial year, from Tally's own voucher list.
  let invoices: Array<{ guid: string; number: string; date: string; voucherType: string; partyName: string; amount: number }> | undefined;
  let invoicesClean = true;
  if (opts.includeInvoices !== false) {
    const types = await fetchResource('voucherTypes');
    const sales = new Set<string>();
    for (const t of (Array.isArray(types.data) ? types.data : []) as Array<{ name: string; parent: string | null }>) {
      if (t.name === 'Sales' || t.parent === 'Sales') sales.add(t.name);
    }
    const text: string = await call('/api/v1/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'vouchers', company, from: fyStart(asOf), to: asOf, filters: {} }),
    }, 'text');
    invoices = [];
    let sawComplete = false;
    let countMatch: boolean | null | undefined;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let item: any;
      try { item = JSON.parse(line); } catch { throw new ConnectorError('BAD_DATA', 'The connector sent a voucher list TFF could not read.'); }
      if (item.type === 'complete') sawComplete = true;
      else if (item.type === 'report') countMatch = item.data?.countMatch;
      else if (item.type === 'error') throw new ConnectorError('HTTP', `The connector stopped while reading vouchers: ${item.data?.error ?? 'unknown error'}`);
      else if (item.type === 'record') {
        const v = item.data;
        if (!v || v.isCancelled || v.isOptional || !sales.has(v.voucherType) || !v.partyName || !v.date) continue;
        invoices.push({ guid: String(v.tallyGuid), number: String(v.voucherNumber ?? ''), date: v.date, voucherType: v.voucherType, partyName: v.partyName, amount: Math.abs(Number(v.amount)) || 0 });
      }
    }
    invoicesClean = sawComplete && countMatch !== false;
  }

  const clean = (r: FetchResult) => Array.isArray(r.data) && r.report?.recordsReturned === r.data.length && r.report?.countMatch !== false;

  const converted = snapshotFromConnectorFile({ company, complete: clean(groups) && clean(ledgers) && clean(bills) && invoicesClean, asOf, groups: groups.data, ledgers: ledgers.data, bills: bills.data, invoices });
  if (!converted.ok) throw new ConnectorError('BAD_DATA', `The connector sent data TFF could not read: ${converted.error}`);
  return converted.snapshot;
}
