import 'server-only';
import * as repo from '@/lib/repositories/collection-cases';
import { writeAudit } from '@/lib/services/audit-service';
import { makeCollectionsService } from '@/lib/services/collections-service';

/** The collections service wired to the real repository and audit log. */
export const collections = makeCollectionsService({ repo, audit: writeAudit });
