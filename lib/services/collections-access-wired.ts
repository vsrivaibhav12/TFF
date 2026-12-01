import 'server-only';
import * as repo from '@/lib/repositories/collections-access';
import { writeAudit } from '@/lib/services/audit-service';
import { makeCollectionsAccessService } from '@/lib/services/collections-access-service';

/** The receivables access service wired to the real repository and audit log. */
export const collectionsAccess = makeCollectionsAccessService({ repo, audit: writeAudit });
