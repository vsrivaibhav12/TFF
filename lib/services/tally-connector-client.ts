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

export async function fetchSnapshotFromConnector(opts: { fetchImpl?: typeof fetch; today?: string } = {}): Promise<TallySnapshot> {
  const doFetch = opts.fetchImpl ?? fetch;
  // Balances and pending bills are as of today in India.
  const asOf = opts.today ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  async function call(path: string, init?: RequestInit): Promise<any> {
    let response: Response;
    try {
      response = await doFetch(`${CONNECTOR_URL}${path}`, init);
    } catch {
      throw new ConnectorError('UNREACHABLE', 'Could not reach the Tally connector on this computer. Start the connector, open Tally, and check that your browser allows this site to connect to local apps.');
    }
    let body: any = null;
    try { body = await response.json(); } catch { /* no body */ }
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

  const fetchResource = (resource: 'groups' | 'ledgers' | 'pendingBills'): Promise<FetchResult> => call('/api/v1/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resource, company, asOf, filters: {} }),
  });
  const groups = await fetchResource('groups');
  const ledgers = await fetchResource('ledgers');
  const bills = await fetchResource('pendingBills');

  const clean = (r: FetchResult) => Array.isArray(r.data) && r.report?.recordsReturned === r.data.length && r.report?.countMatch !== false;

  const converted = snapshotFromConnectorFile({ company, complete: clean(groups) && clean(ledgers) && clean(bills), asOf, groups: groups.data, ledgers: ledgers.data, bills: bills.data });
  if (!converted.ok) throw new ConnectorError('BAD_DATA', `The connector sent data TFF could not read: ${converted.error}`);
  return converted.snapshot;
}
