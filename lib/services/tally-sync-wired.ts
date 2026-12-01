import 'server-only';
import * as repo from '@/lib/repositories/tally-sync';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { writeAudit } from '@/lib/services/audit-service';
import { makeTallySyncService } from '@/lib/services/tally-sync-service';
import { collections } from '@/lib/services/collections-wired';
import { clientsFullyPaid, buildOutstanding } from '@/lib/services/collections-view';
import { historyRow } from '@/lib/services/collections-analytics';
import { upsertHistory } from '@/lib/repositories/collections-analytics';
import { listOpenCases } from '@/lib/repositories/collection-cases';
import { todayIST } from '@/lib/utils';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { setClaimStatus, insertEvent } from '@/lib/repositories/billing';
import { planClaimUpdates } from '@/lib/services/billing-reconcile';

/** The Tally sync service wired to the real repository and audit log. */
export const tallySync = makeTallySyncService({
  repo,
  audit: writeAudit,
  // When a complete sync shows a client owing nothing, their open follow-up case closes as paid.
  afterBillsSynced: async (actor) => {
    const inputs = await loadOutstandingInputs();
    const asOf = inputs.asOf ?? todayIST();
    const paid = clientsFullyPaid({ asOf, ledgers: inputs.ledgers, bills: inputs.bills });
    const closed = await collections.closePaidCases(actor, paid);
    // Check every payment people reported against what Tally now shows, and record each change in the bill's history.
    const billing = await loadBillingData();
    for (const u of planClaimUpdates({ asOf, bills: billing.bills, claims: billing.claims, tracking: billing.tracking })) {
      await setClaimStatus(u.claimId, u.to);
      await insertEvent({
        ledgerGuid: u.ledgerGuid, reference: u.reference, clientId: u.clientId, eventType: 'system', occurredOn: todayIST(), performedBy: actor.id,
        channel: null, outcome: null, note: null, promiseDate: null, promiseAmount: null, claimId: u.claimId,
        data: { kind: 'claim_check', from: u.from, to: u.to, amount: u.amount },
      });
    }
    // Keep a summary of this sync so trends survive the next sync overwriting the staging data.
    const view = buildOutstanding({ asOf, clients: inputs.clients, ledgers: inputs.ledgers, bills: inputs.bills });
    await upsertHistory(historyRow(view, (await listOpenCases()).length, asOf));
    return closed;
  },
});
