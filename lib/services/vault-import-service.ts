import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { listImportClients } from '@/lib/repositories/clients';
import { insertCredentials, listExistingLogins, updateImportedCredential } from '@/lib/repositories/credentials';
import { insertDscRecords, listExistingDsc } from '@/lib/repositories/dsc';
import { writeAudit } from '@/lib/services/audit-service';
import { encryptString } from '@/lib/services/encryption';
import { readSheetCells, type SheetCell } from '@/lib/services/spreadsheet-rows';
import { parseCredentials, parseDsc, type CredentialRow, type DscRow } from '@/lib/services/vault-import';
import { validateImportFile } from '@/lib/validation/file-import';
import { todayIST } from '@/lib/utils';

export interface VaultImportResult { added: number; updated: number; skipped: number; failed: number }

async function readCells(file: unknown): Promise<{ name: string; cells: SheetCell[][] }> {
  if (!(file instanceof File)) throw new ServiceError('No file provided', 'VALIDATION');
  const bytes = await file.arrayBuffer();
  const valid = validateImportFile(file, bytes);
  if (!valid.ok) throw new ServiceError(valid.error, 'VALIDATION');
  return { name: file.name, cells: readSheetCells(Buffer.from(bytes), file.name) };
}

export async function readCredentialsFile(file: unknown): Promise<{ name: string; rows: CredentialRow[] }> {
  const { name, cells } = await readCells(file);
  const [clients, existing] = await Promise.all([listImportClients(), listExistingLogins()]);
  const parsed = parseCredentials(cells, clients, existing);
  if (!parsed.ok) throw new ServiceError(parsed.error, 'VALIDATION');
  return { name, rows: parsed.rows };
}

export async function readDscFile(file: unknown): Promise<{ name: string; rows: DscRow[] }> {
  const { name, cells } = await readCells(file);
  const [clients, existing] = await Promise.all([listImportClients(), listExistingDsc()]);
  const parsed = parseDsc(cells, clients, existing, todayIST());
  if (!parsed.ok) throw new ServiceError(parsed.error, 'VALIDATION');
  return { name, rows: parsed.rows };
}

const secret = (v: string | null) => (v ? encryptString(v) : null);

/** Saves the rows that are ready. `replace` also writes the new password over logins already in the vault. */
export async function importCredentials(rows: CredentialRow[], by: string, replace: boolean): Promise<VaultImportResult> {
  const ready = rows.filter((r) => r.status === 'ready');
  const repeats = rows.filter((r) => r.status === 'duplicate');
  const saved = await insertCredentials(ready.map((r) => ({
    client_id: r.client_id as string, portal_name: r.portal_name, portal_url: r.portal_url, username: r.username, encrypted_password: secret(r.password),
    security_question: r.security_question, encrypted_security_answer: secret(r.security_answer),
  })));

  let failed = saved.failed;
  const updated: string[] = [];
  const changes = replace ? repeats.filter((r) => r.password || r.security_answer || r.portal_url) : [];
  for (const r of changes) {
    // A blank cell never wipes what the vault holds.
    const done = await updateImportedCredential(r.existing_id as string, {
      ...(r.password && { encrypted_password: secret(r.password) }),
      ...(r.portal_url && { portal_url: r.portal_url }),
      ...(r.security_answer && { encrypted_security_answer: secret(r.security_answer), security_question: r.security_question }),
    });
    if (done) updated.push(r.existing_id as string); else failed += 1;
  }
  await record('credential.import', 'credential', by, saved.ids, updated);
  if (saved.error && saved.ids.length === 0 && updated.length === 0) throw new ServiceError('The logins could not be saved. Nothing was imported', 'DB');
  return { added: saved.ids.length, updated: updated.length, skipped: repeats.length - changes.length, failed };
}

export async function importDsc(rows: DscRow[], by: string): Promise<VaultImportResult> {
  const saved = await insertDscRecords(rows.filter((r) => r.status === 'ready').map((r) => ({
    client_id: r.client_id, holder_name: r.holder_name, holder_contact_email: r.holder_contact_email, holder_phone: r.holder_phone,
    dsc_class: r.dsc_class, dsc_type: r.dsc_type, certificate_serial: r.certificate_serial, certificate_issuer: r.certificate_issuer,
    issued_date: r.issued_date, expiry_date: r.expiry_date, status: r.status_value, custodian_name: r.custodian_name, custodian_phone: r.custodian_phone,
    physical_location: r.physical_location, registered_portals: r.registered_portals, encrypted_pin: secret(r.pin), encrypted_password: secret(r.password),
    created_by: by, updated_by: by,
  })));
  await record('dsc.import', 'dsc', by, saved.ids, []);
  if (saved.error && saved.ids.length === 0) throw new ServiceError('The certificates could not be saved. Nothing was imported', 'DB');
  return { added: saved.ids.length, updated: 0, skipped: rows.filter((r) => r.status === 'duplicate').length, failed: saved.failed };
}

/** One audit entry for the import, naming every record it touched and never what was in them. */
async function record(action: string, entity_type: string, performed_by: string, added: string[], updated: string[]) {
  if (added.length + updated.length === 0) return;
  await writeAudit({ action, entity_type, performed_by, details: { added: added.length, updated: updated.length, added_ids: added, updated_ids: updated } });
}
