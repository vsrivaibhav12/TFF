// What an import row does when its PAN or GSTIN is already known. Pure, and used by the preview and again on save.
import { registrationName } from '@/lib/services/gst-registrations';

export interface KnownClient { id: string; name: string; pan: string | null; gstin: string | null; others: Array<{ gstin: string; label: string | null; closed?: boolean }> }
export interface PlanRow { row_index: number; business_name: string; pan?: string; gstin?: string; errors: string[] }
/** `separate`: a new client that shares the PAN. A client id: add the GSTIN to that client. */
export type RowChoice = 'skip' | 'separate' | (string & {});
export type RowPlan =
  | { kind: 'error' }
  | { kind: 'create'; sharesPan: boolean }
  | { kind: 'add_gstin'; clientId: string; clientName: string }
  | { kind: 'skip'; reason: string }
  | { kind: 'ask'; reason: string; options: Array<{ id: string; name: string }> };

const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
/** A client made by an earlier row of the same file. */
export const rowClientId = (rowIndex: number) => `row:${rowIndex}`;

export function planClientImport(rows: PlanRow[], known: KnownClient[], choices: Record<number, RowChoice>): Map<number, RowPlan> {
  const clients = known.map((c) => ({ ...c, others: [...c.others] }));
  const out = new Map<number, RowPlan>();
  for (const r of rows) {
    if (r.errors.length > 0) { out.set(r.row_index, { kind: 'error' }); continue; }
    const pan = r.pan || r.gstin?.slice(2, 12) || null;
    const holder = r.gstin ? clients.find((c) => c.gstin === r.gstin || c.others.some((o) => o.gstin === r.gstin)) : undefined;
    // A surrendered GSTIN in an old list must not come back by itself.
    if (holder?.others.some((o) => o.gstin === r.gstin && o.closed)) { out.set(r.row_index, { kind: 'skip', reason: `This GSTIN is closed for ${holder.name}. Reopen it on the client's page` }); continue; }
    if (holder) { out.set(r.row_index, { kind: 'skip', reason: `${holder.name} already has this GSTIN` }); continue; }
    const same = pan ? clients.filter((c) => (c.pan ?? c.gstin?.slice(2, 12)) === pan) : [];
    const named = same.find((c) => plain(c.name) === plain(r.business_name));
    const addTo = (c: KnownClient): RowPlan => {
      const gstin = r.gstin as string;
      if (c.gstin) c.others.push({ gstin, label: freeLabel(c, gstin) }); else c.gstin = gstin;
      return { kind: 'add_gstin', clientId: c.id, clientName: c.name };
    };
    const create = (): RowPlan => {
      clients.push({ id: rowClientId(r.row_index), name: r.business_name, pan, gstin: r.gstin ?? null, others: [] });
      return { kind: 'create', sharesPan: same.length > 0 };
    };
    if (named) { out.set(r.row_index, r.gstin ? addTo(named) : { kind: 'skip', reason: `${named.name} already exists with this PAN` }); continue; }
    if (same.length === 0) { out.set(r.row_index, create()); continue; }
    const choice = choices[r.row_index];
    const chosen = same.find((c) => c.id === choice);
    if (choice === 'separate') out.set(r.row_index, create());
    else if (chosen && r.gstin) out.set(r.row_index, addTo(chosen));
    else if (choice === 'skip') out.set(r.row_index, { kind: 'skip', reason: 'Skipped' });
    else out.set(r.row_index, { kind: 'ask', reason: `Same PAN as ${same.map((c) => c.name).join(', ')}`, options: r.gstin ? same.map((c) => ({ id: c.id, name: c.name })) : [] });
  }
  return out;
}

/** A name for a further GSTIN whose state the client already has one in: "Kerala 2". Null when the state is enough. */
export function freeLabel(client: Pick<KnownClient, 'gstin' | 'others'>, gstin: string): string | null {
  const taken = new Set([...(client.gstin ? [registrationName(client.gstin)] : []), ...client.others.filter((o) => !o.closed).map((o) => registrationName(o.gstin, o.label))].map((n) => n.toLowerCase()));
  const state = registrationName(gstin);
  if (!taken.has(state.toLowerCase())) return null;
  let n = 2;
  while (taken.has(`${state} ${n}`.toLowerCase())) n += 1;
  return `${state} ${n}`;
}
