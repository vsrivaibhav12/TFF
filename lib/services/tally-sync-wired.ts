import 'server-only';
import * as repo from '@/lib/repositories/tally-sync';
import { writeAudit } from '@/lib/services/audit-service';
import { makeTallySyncService } from '@/lib/services/tally-sync-service';

/** The Tally sync service wired to the real repository and audit log. */
export const tallySync = makeTallySyncService({ repo, audit: writeAudit });
