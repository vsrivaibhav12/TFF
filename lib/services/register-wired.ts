import 'server-only';
import { listTeamUsers } from '@/lib/repositories/clients';
import * as repo from '@/lib/repositories/registers';
import { makeRegisterService } from '@/lib/services/register-service';

export const registers = makeRegisterService({
  getRegister: repo.getRegister, listPeople: repo.listRegisterPeople, listColumns: repo.listRegisterColumns, getRow: repo.getRegisterRow,
  insertRows: repo.insertRegisterRows, updateRow: repo.updateRegisterRow, saveValue: repo.saveRegisterValue,
  listStaffIds: async () => (await listTeamUsers()).map((u) => u.id as string),
});
