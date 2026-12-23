import { ServiceError } from '@/lib/actions/result';
import type * as Repo from '@/lib/repositories/tally-sync';
import type { AuditEntry } from '@/lib/services/audit-service';
import { buildReview, extractPan, type ReviewRow, type ReviewTab, type LedgerRow } from '@/lib/services/tally-match';
import { cashAccountsFrom } from '@/lib/services/cash-flow';
import { tallySnapshotSchema, debtorLedgers, debtorGroups, canMarkMissing, type TallySnapshot } from '@/lib/services/tally-snapshot';

export interface TallySyncDeps {
  repo: typeof Repo;
  audit: (entry: Pick<AuditEntry, 'action' | 'entity_type' | 'entity_id' | 'performed_by' | 'details'>) => Promise<void>;
  /** Runs after a complete snapshot with bills was stored; returns how many follow-up cases it closed. */
  afterBillsSynced?: (actor: Actor) => Promise<number>;
}

export interface Actor { id: string; is_prime_admin?: boolean | null }

const ROOT_GROUP = 'Sundry Debtors';

export const NOT_BILLED_REASONS = ['new_client', 'not_billed_yet', 'dormant', 'other'] as const;
export type NotBilledReason = (typeof NOT_BILLED_REASONS)[number];

export interface NameChange { clientId: string; ledgerGuid: string; oldName: string; newName: string }

function assertSuperAdmin(actor: Actor) {
  if (actor.is_prime_admin !== true) throw new ServiceError('Only a super admin can do this', 'FORBIDDEN');
}

/**
 * Removing stored rows is the step that can hide real data, so a sync may not remove more than 20 rows or
 * 10 percent of what is stored in one go. A bigger change is far more likely to be a bad read than a real one.
 */
const tooManyToRemove = (stale: number, kept: number) => stale > Math.max(20, Math.ceil((stale + kept) * 0.1));

export function makeTallySyncService({ repo, audit, afterBillsSynced }: TallySyncDeps) {
  async function ledgerOrThrow(guid: string) {
    const ledger = await repo.getLedger(guid);
    if (!ledger) throw new ServiceError('Ledger not found', 'NOT_FOUND');
    return ledger;
  }

  async function review() {
    const [ledgers, clients, clientGroups] = await Promise.all([repo.listLedgers(), repo.listClientsForReview(), repo.listClientGroups()]);
    return buildReview({ ledgers, clients, clientGroups });
  }

  interface GroupContext { tally: Awaited<ReturnType<typeof repo.listGroups>>; client: Awaited<ReturnType<typeof repo.listClientGroups>> }
  async function loadGroupContext(): Promise<GroupContext> {
    const [tally, client] = await Promise.all([repo.listGroups(), repo.listClientGroups()]);
    return { tally, client };
  }

  /** Find or create the TFF group that follows this ledger's Tally group, and return its id. Pass a context to reuse the lists across a batch. */
  async function ensureClientGroup(ledger: LedgerRow, ctx?: GroupContext): Promise<string | null> {
    if (!ledger.groupName) return null;
    const { tally, client } = ctx ?? (await loadGroupContext());
    const tg = tally.find((g) => g.name === ledger.groupName);
    if (!tg) throw new ServiceError(`Tally group "${ledger.groupName}" is not in the last snapshot`, 'GROUP_UNKNOWN');
    const existing = client.find((g) => g.tallyGroupGuid === tg.guid) ?? client.find((g) => !g.tallyGroupGuid && g.name === tg.name);
    const id = await repo.upsertClientGroup({ id: existing?.id, name: tg.name, tallyGroupGuid: tg.guid });
    if (ctx) {
      if (existing) { existing.tallyGroupGuid = tg.guid; existing.name = tg.name; }
      else client.push({ id, name: tg.name, tallyGroupGuid: tg.guid });
    }
    return id;
  }

  async function ingestSnapshot(actor: Actor, input: TallySnapshot, source: 'upload' | 'live' | 'scheduled', opts: { confirmedCompany?: string } = {}) {
    assertSuperAdmin(actor);
    const parsed = tallySnapshotSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? 'Invalid snapshot', 'VALIDATION');
    const snapshot = parsed.data;

    // A snapshot for another company is rejected before anything is stored.
    let expected = await repo.getExpectedCompany();
    if (expected && snapshot.company !== expected) {
      throw new ServiceError(`This snapshot is for ${snapshot.company}, not ${expected}`, 'WRONG_COMPANY');
    }
    if (!expected) {
      if (opts.confirmedCompany !== snapshot.company) {
        throw new ServiceError(`Confirm that ${snapshot.company} is the Tally company for this portal`, 'COMPANY_NOT_CONFIRMED');
      }
      await repo.setExpectedCompany(snapshot.company);
      expected = snapshot.company;
    }

    const groups = debtorGroups(snapshot);
    const ledgers = debtorLedgers(snapshot);

    // Marking ledgers missing is the one step that can hide real clients, so it has its own guards.
    let gate = canMarkMissing(snapshot, expected);
    if (gate.ok) {
      const present = (await repo.listLedgers()).filter((l) => l.isPresent);
      const seen = new Set(ledgers.map((l) => l.guid));
      const wouldMark = present.filter((l) => !seen.has(l.guid)).length;
      if (wouldMark > Math.max(20, Math.ceil(present.length * 0.1))) {
        gate = { ok: false, reason: `This would mark ${wouldMark} of ${present.length} ledgers as missing. Upload a full snapshot instead` };
      }
    }

    const now = new Date().toISOString();
    await repo.upsertGroups(groups.map((g) => ({ guid: g.guid, name: g.name, parent_name: g.parent, last_seen_at: now })));
    await repo.upsertLedgers(ledgers.map((l) => ({
      guid: l.guid, name: l.name, group_name: l.parent === ROOT_GROUP ? null : l.parent, pan: extractPan(l.incomeTaxNumber, l.aliases),
      aliases: l.aliases, last_seen_at: now,
      closing_balance: l.closingBalance ?? null, balance_as_of: snapshot.asOf ?? null,
    })));

    // Ledger names are unique in Tally, so bills, invoices and receipts find their ledger by name.
    const guidByName = new Map(ledgers.map((l) => [l.name, l.guid]));

    // Receipts for the financial year, with what each one paid against which bill (part payments show as part amounts).
    let receiptsStored = 0, receiptsSkipped = 0;
    let receiptsDeleteSkippedReason: string | undefined;
    const paidOn = new Map<string, string>(); // ledger|reference -> the latest receipt date that paid it
    if (snapshot.receipts) {
      const rows: Array<{ guid: string; ledger_guid: string; receipt_date: string; amount: number; allocations: Array<{ reference: string; amount: number }>; last_seen_at: string }> = [];
      for (const rc of snapshot.receipts) {
        const guid = guidByName.get(rc.partyName);
        if (!guid) { receiptsSkipped += 1; continue; }
        rows.push({ guid: rc.guid, ledger_guid: guid, receipt_date: rc.date, amount: rc.amount, allocations: rc.allocations, last_seen_at: now });
        for (const a of rc.allocations) {
          const k = `${guid}|${a.reference}`;
          if (!paidOn.has(k) || rc.date > (paidOn.get(k) as string)) paidOn.set(k, rc.date);
        }
      }
      await repo.upsertReceipts(rows);
      receiptsStored = rows.length;
      if (snapshot.complete) {
        const stale = await repo.countStaleReceipts(now);
        if (tooManyToRemove(stale, rows.length)) receiptsDeleteSkippedReason = `This would remove ${stale} stored receipts. Stored receipts were kept; upload a fresh full snapshot if that is right`;
        else await repo.deleteUnseenReceipts(now);
      }
    }

    // Pending bills.
    let billsStored = 0, billsSkipped = 0, billsCleared = 0;
    let billsDeleteSkippedReason: string | undefined;
    if (snapshot.bills) {
      const rows: Array<{ ledger_guid: string; reference: string; bill_date: string; due_date: string; is_advance: boolean; amount: number; first_seen_at: string; last_seen_at: string }> = [];
      for (const b of snapshot.bills) {
        const guid = guidByName.get(b.ledgerName);
        if (!guid) { billsSkipped += 1; continue; }
        rows.push({ ledger_guid: guid, reference: b.reference, bill_date: b.billDate, due_date: b.dueDate, is_advance: b.isAdvance, amount: b.amount, first_seen_at: now, last_seen_at: now });
      }
      await repo.upsertBills(rows);
      billsStored = rows.length;
      // Bills that are no longer pending were paid or adjusted. They are kept as cleared, with the date of the
      // receipt that paid them (or the sync date). Only a complete snapshot may say so.
      if (snapshot.complete) {
        const stale = await repo.countStaleBills(now);
        const emptyButOwed = rows.length === 0 && ledgers.some((l) => (l.closingBalance ?? 0) !== 0);
        if (emptyButOwed) billsDeleteSkippedReason = 'The snapshot has no bills although ledgers still carry balances. Check that bill-wise details are on in Tally; stored bills were kept';
        else if (tooManyToRemove(stale, rows.length)) billsDeleteSkippedReason = `This would remove ${stale} stored bills. Stored bills were kept; upload a fresh full snapshot if that is right`;
        else {
          const stalePairs = await repo.listStaleBills(now);
          if (stalePairs.length > 0) {
            const fallback = snapshot.asOf ?? now.slice(0, 10);
            await repo.markBillsCleared(stalePairs.map((b) => ({ ...b, cleared_on: paidOn.get(`${b.ledger_guid}|${b.reference}`) ?? fallback })));
            billsCleared = stalePairs.length;
          }
        }
      }
    }

    // Sales invoices for the financial year. Same rule as bills: only a complete snapshot may remove any.
    let invoicesStored = 0, invoicesSkipped = 0;
    let invoicesDeleteSkippedReason: string | undefined;
    if (snapshot.invoices) {
      const rows: Array<{ guid: string; ledger_guid: string; number: string; invoice_date: string; voucher_type: string; amount: number; fee: number | null; last_seen_at: string }> = [];
      for (const i of snapshot.invoices) {
        const guid = guidByName.get(i.partyName);
        if (!guid) { invoicesSkipped += 1; continue; }
        rows.push({ guid: i.guid, ledger_guid: guid, number: i.number, invoice_date: i.date, voucher_type: i.voucherType, amount: i.amount, fee: i.fee ?? null, last_seen_at: now });
      }
      await repo.upsertInvoices(rows);
      invoicesStored = rows.length;
      if (snapshot.complete) {
        const stale = await repo.countStaleInvoices(now);
        if (tooManyToRemove(stale, rows.length)) invoicesDeleteSkippedReason = `This would remove ${stale} stored invoices. Stored invoices were kept; upload a fresh full snapshot if that is right`;
        else await repo.deleteUnseenInvoices(now);
      }
    }

    // Bank and cash balances and the monthly money out, for the cash flow forecast. Balances are replaced only by a complete snapshot.
    if (snapshot.complete) await repo.replaceCashAccounts(cashAccountsFrom(snapshot).map((a) => ({ guid: a.guid, name: a.name, kind: a.kind, balance: a.balance, as_of: snapshot.asOf ?? null, last_seen_at: now })), now);
    if (snapshot.monthlyOutflows) await repo.upsertMonthlyOutflows(snapshot.monthlyOutflows);

    // Cases for clients whose money has now arrived close themselves. Only after a complete picture.
    let casesClosed = 0;
    if (snapshot.bills && snapshot.complete && !billsDeleteSkippedReason && afterBillsSynced) casesClosed = await afterBillsSynced(actor);

    let markedMissing = 0;
    if (gate.ok) markedMissing = await repo.markMissing(ledgers.map((l) => l.guid), groups.map((g) => g.guid));
    await repo.recordRun({
      performedBy: actor.id, source, company: snapshot.company, ledgerCount: ledgers.length, groupCount: groups.length,
      complete: snapshot.complete, asOf: snapshot.asOf ?? null, billCount: snapshot.bills ? billsStored : null,
    });
    return { ledgers: ledgers.length, groups: groups.length, markedMissing, missingSkippedReason: gate.ok ? undefined : gate.reason, billsStored, billsSkipped, billsCleared, billsDeleteSkippedReason, casesClosed, invoicesStored, invoicesSkipped, invoicesDeleteSkippedReason, receiptsStored, receiptsSkipped, receiptsDeleteSkippedReason };
  }

  async function loadReview(actor: Actor): Promise<{ rows: ReviewRow[]; counts: Record<ReviewTab, number>; lastRun: { performedAt: string; company: string } | null }> {
    assertSuperAdmin(actor);
    const [r, lastRun] = await Promise.all([review(), repo.getLastRun()]);
    return { ...r, lastRun };
  }

  async function acceptName(actor: Actor, input: { clientId: string; ledgerGuid: string; expectedTallyName: string }) {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    if (ledger.clientId !== input.clientId) throw new ServiceError('Ledger is not linked to this client', 'NOT_LINKED');
    if (ledger.name !== input.expectedTallyName) throw new ServiceError('Tally name changed since this page loaded', 'STALE');
    const client = await repo.getClient(input.clientId);
    if (!client) throw new ServiceError('Client not found', 'NOT_FOUND');
    await repo.renameClient(client.id, ledger.name);
    await audit({ action: 'tally.rename_client', entity_type: 'client', entity_id: client.id, performed_by: actor.id, details: { old: client.name, new: ledger.name, ledger: ledger.guid } });
  }

  async function acceptGroup(actor: Actor, input: { clientId: string; ledgerGuid: string; expectedGroupName: string }, ctx?: GroupContext) {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    if (ledger.clientId !== input.clientId) throw new ServiceError('Ledger is not linked to this client', 'NOT_LINKED');
    if ((ledger.groupName ?? '') !== input.expectedGroupName) throw new ServiceError('Tally group changed since this page loaded', 'STALE');
    const client = await repo.getClient(input.clientId);
    if (!client) throw new ServiceError('Client not found', 'NOT_FOUND');
    const groupId = await ensureClientGroup(ledger, ctx);
    await repo.setClientGroup(client.id, groupId);
    await audit({ action: 'tally.regroup_client', entity_type: 'client', entity_id: client.id, performed_by: actor.id, details: { old_group_id: client.groupId, new_group_id: groupId, group: ledger.groupName } });
  }

  async function linkLedger(actor: Actor, input: { clientId: string; ledgerGuid: string }) {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    const client = await repo.getClient(input.clientId);
    if (!client) throw new ServiceError('Client not found', 'NOT_FOUND');
    if (client.isDeleted) throw new ServiceError('Client is archived', 'ARCHIVED');
    await repo.setLedgerClient(ledger.guid, client.id);
    await audit({ action: 'tally.link', entity_type: 'client', entity_id: client.id, performed_by: actor.id, details: { ledger: ledger.guid, ledger_name: ledger.name, previous_client: ledger.clientId } });
  }

  async function unlinkLedger(actor: Actor, input: { ledgerGuid: string }) {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    await repo.setLedgerClient(ledger.guid, null);
    await audit({ action: 'tally.unlink', entity_type: 'client', entity_id: ledger.clientId, performed_by: actor.id, details: { ledger: ledger.guid, ledger_name: ledger.name } });
  }

  async function createClientFromLedger(actor: Actor, input: { ledgerGuid: string; separateBusiness?: boolean }): Promise<string> {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    if (ledger.clientId) throw new ServiceError('Ledger is already linked to a client', 'ALREADY_LINKED');
    const sharesPan = !!ledger.pan && !!(await repo.findActiveClientIdByPan(ledger.pan));
    if (sharesPan && !input.separateBusiness) {
      throw new ServiceError('A client with this PAN already exists. Link the ledger to that client, or confirm it is a separate business', 'PAN_EXISTS');
    }
    const groupId = await ensureClientGroup(ledger);
    const clientId = await repo.createClientFromLedger({ name: ledger.name, pan: ledger.pan, groupId, sharesPan }).catch((e: { code?: string }) => {
      throw e?.code === '23505' ? new ServiceError('A client with this PAN and name already exists. Link the ledger to it instead', 'PAN_EXISTS') : e;
    });
    await repo.setLedgerClient(ledger.guid, clientId);
    await audit({ action: 'tally.create_client', entity_type: 'client', entity_id: clientId, performed_by: actor.id, details: { ledger: ledger.guid, name: ledger.name, ...(sharesPan && { shares_pan: true }) } });
    return clientId;
  }

  async function archiveClients(actor: Actor, input: { clientIds: string[] }) {
    assertSuperAdmin(actor);
    const { rows } = await review();
    const archivable = new Set(rows.filter((r) => r.tab === 'not_in_tally' && r.detail === 'no_tasks').map((r) => r.clients[0].id));
    const bad = input.clientIds.filter((id) => !archivable.has(id));
    if (bad.length > 0) throw new ServiceError(`${bad.length} client(s) have tasks, a Tally link or a reason and cannot be archived here`, 'NOT_ARCHIVABLE');
    await repo.archiveClients(input.clientIds, actor.id);
    for (const id of input.clientIds) {
      await audit({ action: 'tally.archive_client', entity_type: 'client', entity_id: id, performed_by: actor.id, details: {} });
    }
  }

  async function setNotBilledReason(actor: Actor, input: { clientId: string; reason: NotBilledReason | null }) {
    assertSuperAdmin(actor);
    if (input.reason !== null && !NOT_BILLED_REASONS.includes(input.reason)) throw new ServiceError('Unknown reason', 'VALIDATION');
    await repo.setNotBilledReason(input.clientId, input.reason);
    await audit({ action: 'tally.set_not_billed_reason', entity_type: 'client', entity_id: input.clientId, performed_by: actor.id, details: { reason: input.reason } });
  }

  async function ignoreLedger(actor: Actor, input: { ledgerGuid: string; reason: string | null }) {
    assertSuperAdmin(actor);
    const ledger = await ledgerOrThrow(input.ledgerGuid);
    await repo.setLedgerIgnored(ledger.guid, true, input.reason);
    await audit({ action: 'tally.ignore_ledger', entity_type: 'tally_ledger', entity_id: null, performed_by: actor.id, details: { ledger: ledger.guid, ledger_name: ledger.name, reason: input.reason } });
  }

  async function previewAcceptAllNames(actor: Actor): Promise<NameChange[]> {
    assertSuperAdmin(actor);
    const { rows } = await review();
    return rows.filter((r) => r.tab === 'name_differs').map((r) => ({
      clientId: r.clients[0].id, ledgerGuid: r.ledgers[0].guid, oldName: r.clients[0].name, newName: r.ledgers[0].name,
    }));
  }

  async function acceptAllNames(actor: Actor, items: { clientId: string; ledgerGuid: string; expectedTallyName: string }[]) {
    assertSuperAdmin(actor);
    let done = 0;
    const failed: { clientId: string; message: string }[] = [];
    for (const item of items) {
      try { await acceptName(actor, item); done += 1; }
      catch (e: any) { failed.push({ clientId: item.clientId, message: e?.message ?? 'Failed' }); }
    }
    return { done, failed };
  }

  async function previewLinkAllReady(actor: Actor): Promise<{ clientId: string; ledgerGuid: string; clientName: string; ledgerName: string }[]> {
    assertSuperAdmin(actor);
    const { rows } = await review();
    return rows.filter((r) => r.tab === 'ready_to_link').map((r) => ({
      clientId: r.clients[0].id, ledgerGuid: r.ledgers[0].guid, clientName: r.clients[0].name, ledgerName: r.ledgers[0].name,
    }));
  }

  async function linkAllReady(actor: Actor, items: { clientId: string; ledgerGuid: string }[]) {
    assertSuperAdmin(actor);
    let done = 0;
    const failed: { clientId: string; message: string }[] = [];
    for (const item of items) {
      try {
        const ledger = await ledgerOrThrow(item.ledgerGuid);
        if (ledger.clientId) throw new ServiceError('Ledger was linked since this preview', 'STALE');
        await linkLedger(actor, item);
        done += 1;
      } catch (e: any) { failed.push({ clientId: item.clientId, message: e?.message ?? 'Failed' }); }
    }
    return { done, failed };
  }

  async function previewAcceptAllGroups(actor: Actor): Promise<{ clientId: string; ledgerGuid: string; clientName: string; oldGroup: string; newGroup: string }[]> {
    assertSuperAdmin(actor);
    const { rows } = await review();
    return rows.filter((r) => r.tab === 'group_differs').map((r) => ({
      clientId: r.clients[0].id, ledgerGuid: r.ledgers[0].guid, clientName: r.clients[0].name,
      oldGroup: r.clients[0].groupName ?? 'No group', newGroup: r.ledgers[0].groupName ?? 'No group',
    }));
  }

  async function acceptAllGroups(actor: Actor, items: { clientId: string; ledgerGuid: string; expectedGroupName: string }[]) {
    assertSuperAdmin(actor);
    const ctx = await loadGroupContext();
    let done = 0;
    const failed: { clientId: string; message: string }[] = [];
    for (const item of items) {
      try { await acceptGroup(actor, item, ctx); done += 1; }
      catch (e: any) { failed.push({ clientId: item.clientId, message: e?.message ?? 'Failed' }); }
    }
    return { done, failed };
  }

  return {
    previewLinkAllReady, linkAllReady, previewAcceptAllGroups, acceptAllGroups,
    ingestSnapshot, loadReview, acceptName, acceptGroup, linkLedger, unlinkLedger, createClientFromLedger,
    archiveClients, setNotBilledReason, ignoreLedger, previewAcceptAllNames, acceptAllNames,
  };
}
