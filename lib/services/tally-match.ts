// Pure matching between Tally debtor ledgers and TFF clients. No database, no HTTP.
// Every review bucket is derived on read from the staging tables plus the clients table.

export interface LedgerRow {
  guid: string;
  name: string;
  groupName: string | null;
  pan: string | null;
  clientId: string | null;
  isPresent: boolean;
  ignored: boolean;
}

export interface ClientRow {
  id: string;
  name: string;
  pan: string | null;
  groupId: string | null;
  groupName: string | null;
  notBilledReason: string | null;
  taskCount: number;
  isDeleted: boolean;
  /** Confirmed as a separate business from another client with the same PAN. */
  sharesPan?: boolean;
}

export interface GroupRow {
  guid: string;
  name: string;
  parentName: string | null;
  isPresent: boolean;
}

export interface ClientGroupRow {
  id: string;
  name: string;
  tallyGroupGuid: string | null;
}

export type ReviewTab =
  | 'name_differs'
  | 'group_differs'
  | 'ready_to_link'
  | 'needs_decision'
  | 'tally_only'
  | 'no_pan'
  | 'not_in_tally'
  | 'ledger_missing'
  | 'in_sync';

export const REVIEW_TABS: ReviewTab[] = [
  'name_differs', 'group_differs', 'ready_to_link', 'needs_decision', 'tally_only',
  'no_pan', 'not_in_tally', 'ledger_missing', 'in_sync',
];

export interface ReviewRow {
  tab: ReviewTab;
  key: string;
  ledgers: LedgerRow[];
  clients: ClientRow[];
  detail?: 'no_tasks' | 'has_tasks' | 'ledger_no_pan' | 'client_no_pan';
}

export interface ReviewInput {
  ledgers: LedgerRow[];
  clients: ClientRow[];
  clientGroups: ClientGroupRow[];
}

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function normalizePan(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.replace(/\s+/g, '').toUpperCase();
  return PAN_RE.test(v) ? v : null;
}

export function extractPan(incomeTaxNumber: string | null | undefined, aliases: string[]): string | null {
  const fromField = normalizePan(incomeTaxNumber);
  if (fromField) return fromField;
  for (const a of aliases) {
    const p = normalizePan(a);
    if (p) return p;
  }
  return null;
}

const squash = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');

export function namesMatch(a: string, b: string): boolean {
  return squash(a) === squash(b);
}

function groupsMatch(a: string | null, b: string | null): boolean {
  return squash(a) === squash(b);
}

interface Linked {
  client: ClientRow;
  healthy: LedgerRow[];
  broken: LedgerRow[];
}

/** Group the active linked ledgers by client; a ledger is broken when absent or its client is gone. */
function linkLedgers(ledgers: LedgerRow[], clientById: Map<string, ClientRow>) {
  const linked = new Map<string, Linked>();
  const orphans: LedgerRow[] = [];
  for (const l of [...ledgers].sort((a, b) => a.guid.localeCompare(b.guid))) {
    if (l.ignored || !l.clientId) continue;
    const client = clientById.get(l.clientId);
    if (!client) { orphans.push(l); continue; }
    let entry = linked.get(client.id);
    if (!entry) { entry = { client, healthy: [], broken: [] }; linked.set(client.id, entry); }
    if (!l.isPresent || client.isDeleted) entry.broken.push(l);
    else entry.healthy.push(l);
  }
  return { linked, orphans };
}

export function buildReview(input: ReviewInput): { rows: ReviewRow[]; counts: Record<ReviewTab, number> } {
  const rows: ReviewRow[] = [];
  const clientById = new Map(input.clients.map((c) => [c.id, c]));
  const { linked, orphans } = linkLedgers(input.ledgers, clientById);

  for (const l of orphans) rows.push({ tab: 'ledger_missing', key: `ledger_missing:${l.guid}`, ledgers: [l], clients: [] });

  for (const { client, healthy, broken } of linked.values()) {
    for (const l of broken) rows.push({ tab: 'ledger_missing', key: `ledger_missing:${l.guid}`, ledgers: [l], clients: [client] });
    if (healthy.length === 0) continue;
    const primary = healthy[0];
    const nameDiffers = !namesMatch(client.name, primary.name);
    const groupDiffers = !groupsMatch(client.groupName, primary.groupName);
    if (nameDiffers) rows.push({ tab: 'name_differs', key: `name_differs:${client.id}`, ledgers: healthy, clients: [client] });
    if (groupDiffers) rows.push({ tab: 'group_differs', key: `group_differs:${client.id}`, ledgers: healthy, clients: [client] });
    if (!nameDiffers && !groupDiffers) rows.push({ tab: 'in_sync', key: `in_sync:${client.id}`, ledgers: healthy, clients: [client] });
  }

  // Unlinked, present, non-ignored ledgers: group by PAN.
  const unlinkedByPan = new Map<string, LedgerRow[]>();
  for (const l of input.ledgers) {
    if (l.ignored || l.clientId || !l.isPresent) continue;
    const pan = normalizePan(l.pan);
    if (!pan) {
      rows.push({ tab: 'no_pan', key: `no_pan:${l.guid}`, ledgers: [l], clients: [], detail: 'ledger_no_pan' });
      continue;
    }
    const list = unlinkedByPan.get(pan) ?? [];
    list.push(l);
    unlinkedByPan.set(pan, list);
  }

  const clientsByPan = new Map<string, ClientRow[]>();
  for (const c of input.clients) {
    if (c.isDeleted) continue;
    const pan = normalizePan(c.pan);
    if (!pan) continue;
    const list = clientsByPan.get(pan) ?? [];
    list.push(c);
    clientsByPan.set(pan, list);
  }

  const handledClients = new Set<string>();
  for (const [pan, us] of unlinkedByPan) {
    const cs = clientsByPan.get(pan) ?? [];
    cs.forEach((c) => handledClients.add(c.id));
    const key = (tab: ReviewTab) => `${tab}:${pan}`;
    if (cs.length === 0 && us.length === 1) {
      rows.push({ tab: 'tally_only', key: key('tally_only'), ledgers: us, clients: [] });
    } else if (us.length === 1 && cs.length === 1 && !linked.has(cs[0].id)) {
      rows.push({ tab: 'ready_to_link', key: key('ready_to_link'), ledgers: us, clients: cs });
    } else {
      rows.push({ tab: 'needs_decision', key: key('needs_decision'), ledgers: us, clients: cs });
    }
  }

  // PANs on any present ledger, so a client whose PAN sits on a ledger linked elsewhere is not called "not in Tally".
  const ledgersByPan = new Map<string, LedgerRow[]>();
  for (const l of input.ledgers) {
    const pan = normalizePan(l.pan);
    if (l.ignored || !l.isPresent || !pan) continue;
    ledgersByPan.set(pan, [...(ledgersByPan.get(pan) ?? []), l]);
  }

  // Clients with no ledger of any kind.
  for (const c of input.clients) {
    if (c.isDeleted || linked.has(c.id) || handledClients.has(c.id)) continue;
    const sharedPan = normalizePan(c.pan);
    // Two clients confirmed as separate businesses: a ledger linked to the other one says nothing about this one.
    const elsewhere = sharedPan ? ledgersByPan.get(sharedPan)?.filter((l) => {
      const owner = l.clientId ? clientById.get(l.clientId) : undefined;
      return !(owner && !owner.isDeleted && normalizePan(owner.pan) === sharedPan && (owner.sharesPan || c.sharesPan));
    }) : undefined;
    if (elsewhere && elsewhere.length > 0) {
      rows.push({ tab: 'needs_decision', key: `needs_decision:client:${c.id}`, ledgers: elsewhere, clients: [c] });
      continue;
    }
    if (!normalizePan(c.pan)) {
      rows.push({ tab: 'no_pan', key: `no_pan:client:${c.id}`, ledgers: [], clients: [c], detail: 'client_no_pan' });
      continue;
    }
    const detail = c.taskCount === 0 && c.notBilledReason === null ? 'no_tasks' : 'has_tasks';
    rows.push({ tab: 'not_in_tally', key: `not_in_tally:${c.id}`, ledgers: [], clients: [c], detail });
  }

  const counts = Object.fromEntries(REVIEW_TABS.map((t) => [t, 0])) as Record<ReviewTab, number>;
  for (const r of rows) counts[r.tab] += 1;
  return { rows, counts };
}

/** Clients with at least one healthy linked ledger whose name matches the primary (first by guid) ledger. */
export function syncedClientIds(input: ReviewInput): Set<string> {
  const clientById = new Map(input.clients.map((c) => [c.id, c]));
  const { linked } = linkLedgers(input.ledgers, clientById);
  const out = new Set<string>();
  for (const { client, healthy } of linked.values()) {
    if (healthy.length > 0 && namesMatch(client.name, healthy[0].name)) out.add(client.id);
  }
  return out;
}

export function formatSyncSummary(synced: number, total: number): string {
  const noun = total === 1 ? 'client' : 'clients';
  const n = total.toLocaleString('en-IN');
  return synced >= total && total > 0 ? `All ${n} ${noun} synced with Tally` : `${synced.toLocaleString('en-IN')} of ${n} ${noun} synced with Tally`;
}
