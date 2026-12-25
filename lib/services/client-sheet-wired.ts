import 'server-only';
import { getClientById, listTeamUsers } from '@/lib/repositories/clients';
import { listClientValues, listTrackerColumns, saveClientValue } from '@/lib/repositories/trackers';
import { writeAudit } from '@/lib/services/audit-service';
import { updateClientRecord } from '@/lib/services/client-service';
import { makeClientSheetService } from '@/lib/services/client-sheet-service';

export const clientSheet = makeClientSheetService({
  getClient: getClientById,
  listColumns: async () => (await listTrackerColumns()) ?? [],
  listValues: (id) => listClientValues([id]),
  listPeopleIds: async () => (await listTeamUsers()).map((u) => u.id as string),
  update: updateClientRecord,
  saveValue: saveClientValue,
  audit: (id, by, details) => writeAudit({ action: 'client.update', entity_type: 'client', entity_id: id, performed_by: by, details }),
});
