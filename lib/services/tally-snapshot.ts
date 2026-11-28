import { z } from 'zod';

const groupSchema = z.object({
  guid: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  parent: z.string().max(200).nullable(),
});

const ledgerSchema = z.object({
  guid: z.string().min(1).max(100),
  name: z.string().min(1).max(300),
  parent: z.string().max(200).nullable(),
  incomeTaxNumber: z.string().max(50).nullable(),
  aliases: z.array(z.string().max(300)).max(50),
});

export const tallySnapshotSchema = z.object({
  company: z.string().min(1).max(200),
  complete: z.boolean(),
  groups: z.array(groupSchema).max(5000),
  ledgers: z.array(ledgerSchema).max(20000),
});

export type TallySnapshot = z.infer<typeof tallySnapshotSchema>;

const ROOT = 'Sundry Debtors';
const MAX_HOPS = 12;

function makeReachesRoot(snapshot: TallySnapshot) {
  const parentOf = new Map(snapshot.groups.map((g) => [g.name, g.parent]));
  return (start: string | null): boolean => {
    const seen = new Set<string>();
    let cur = start;
    for (let hops = 0; cur && hops < MAX_HOPS; hops += 1) {
      if (cur === ROOT) return true;
      if (seen.has(cur)) return false;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return false;
  };
}

/** Ledgers whose parent chain, walked through the snapshot's groups, reaches Sundry Debtors. */
export function debtorLedgers(snapshot: TallySnapshot): TallySnapshot['ledgers'] {
  const reachesRoot = makeReachesRoot(snapshot);
  return snapshot.ledgers.filter((l) => reachesRoot(l.parent));
}

/** Groups that sit under Sundry Debtors (not Sundry Debtors itself). */
export function debtorGroups(snapshot: TallySnapshot): TallySnapshot['groups'] {
  const reachesRoot = makeReachesRoot(snapshot);
  return snapshot.groups.filter((g) => g.name !== ROOT && reachesRoot(g.parent));
}

/** A snapshot may flag ledgers as missing only when it is complete, for the expected company, and not empty. */
export function canMarkMissing(snapshot: TallySnapshot, expectedCompany: string | null): { ok: boolean; reason?: string } {
  if (!expectedCompany) return { ok: false, reason: 'No expected Tally company is set yet' };
  if (snapshot.company !== expectedCompany) return { ok: false, reason: `Snapshot is for ${snapshot.company}, not ${expectedCompany}` };
  if (!snapshot.complete) return { ok: false, reason: 'Snapshot is not marked complete' };
  if (debtorLedgers(snapshot).length === 0) return { ok: false, reason: 'Snapshot has no debtor ledgers' };
  return { ok: true };
}

const connectorFileSchema = z.object({
  company: z.string().min(1).max(200),
  complete: z.boolean().optional(),
  groups: z.array(z.object({ name: z.string().min(1), tallyGuid: z.string().min(1), parent: z.string().nullable().optional() })),
  ledgers: z.array(z.object({
    name: z.string().min(1), tallyGuid: z.string().min(1), parent: z.string().nullable().optional(),
    incomeTaxNumber: z.string().nullable().optional(), aliases: z.array(z.string()).optional(),
  })),
});

/** Convert a file made from the connector's group and ledger records into a TallySnapshot. */
export function snapshotFromConnectorFile(raw: unknown): { ok: true; snapshot: TallySnapshot } | { ok: false; error: string } {
  const parsed = connectorFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.errors[0]?.message ?? 'Not a valid snapshot file' };
  const f = parsed.data;
  return {
    ok: true,
    snapshot: {
      company: f.company,
      complete: f.complete === true,
      groups: f.groups.map((g) => ({ guid: g.tallyGuid, name: g.name, parent: g.parent ?? null })),
      ledgers: f.ledgers.map((l) => ({ guid: l.tallyGuid, name: l.name, parent: l.parent ?? null, incomeTaxNumber: l.incomeTaxNumber ?? null, aliases: l.aliases ?? [] })),
    },
  };
}
