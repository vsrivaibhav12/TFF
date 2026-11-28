import 'server-only';
import * as repo from '@/lib/repositories/tally-sync';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { writeAudit } from '@/lib/services/audit-service';
import { makeTallySyncService } from '@/lib/services/tally-sync-service';
import { collections } from '@/lib/services/collections-wired';
import { clientsFullyPaid } from '@/lib/services/collections-view';
import { todayIST } from '@/lib/utils';

/** The Tally sync service wired to the real repository and audit log. */
export const tallySync = makeTallySyncService({
  repo,
  audit: writeAudit,
  // When a complete sync shows a client owing nothing, their open follow-up case closes as paid.
  afterBillsSynced: async (actor) => {
    const inputs = await loadOutstandingInputs();
    const paid = clientsFullyPaid({ asOf: inputs.asOf ?? todayIST(), ledgers: inputs.ledgers, bills: inputs.bills });
    return collections.closePaidCases(actor, paid);
  },
});
