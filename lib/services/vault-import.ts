// Turning a spreadsheet of portal logins or digital signatures into rows to save. Pure: nothing here saves or encrypts.
import { dayFirstDate } from '@/lib/services/day-first-date';
import type { SheetCell } from '@/lib/services/spreadsheet-rows';

export const MAX_IMPORT_ROWS = 2000;

export interface ImportClient { id: string; business_name: string; pan: string | null }
export type RowStatus = 'ready' | 'duplicate' | 'error';

interface BaseRow {
  /** The row number in the spreadsheet. */
  row: number;
  client_id: string | null;
  /** The client as it is named in the portal, or as typed when it was not found. */
  client: string;
  status: RowStatus;
  problems: string[];
}
export interface CredentialRow extends BaseRow {
  portal_name: string; portal_url: string | null; username: string | null; password: string | null;
  security_question: string | null; security_answer: string | null;
  /** The login already in the vault that this row matches. */
  existing_id: string | null;
}
export interface DscRow extends BaseRow {
  holder_name: string; holder_contact_email: string | null; holder_phone: string | null;
  dsc_class: string; dsc_type: string; certificate_serial: string | null; certificate_issuer: string | null;
  issued_date: string | null; expiry_date: string | null; status_value: 'active' | 'revoked' | 'suspended' | 'expired';
  custodian_name: string | null; custodian_phone: string | null; physical_location: string | null;
  registered_portals: string[]; pin: string | null; password: string | null;
}
export type ParseResult<T> = { ok: true; rows: T[] } | { ok: false; error: string };

const key = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const text = (c: SheetCell | undefined) => (c ? String(c.value ?? '').trim() : '');
/** What the person sees in Excel, so a PIN keeps its leading zeros. */
const shown = (c: SheetCell | undefined) => (c ? (typeof c.value === 'string' ? c.value : c.shown).trim() : '');
const orNull = (v: string) => v || null;

/** A long number Excel has rounded or shows as 1.23E+15: the real digits are gone or hidden. */
const damagedNumber = (c: SheetCell | undefined): boolean =>
  !!c && ((typeof c.value === 'number' && !Number.isSafeInteger(c.value) && Math.abs(c.value) > 1e11) || (typeof c.value === 'string' && /^\d(\.\d+)?e\+\d+$/i.test(c.shown.trim())));
const wholeDigits = (c: SheetCell | undefined): string =>
  c && typeof c.value === 'number' && Number.isSafeInteger(c.value) && /e\+/i.test(c.shown) ? String(c.value) : shown(c);
/** A number typed without any format: if it began with a zero, Excel dropped it and nobody can tell. */
const maybeLostZero = (c: SheetCell | undefined): boolean => !!c && typeof c.value === 'number' && c.shown.trim() === String(c.value);
const zeroNote = (what: string) => `Check the ${what} after importing: Excel kept it as a number, so a zero at the start would be missing`;

// ---------- Finding the client ----------

export function clientFinder(clients: ImportClient[]) {
  const byPan = new Map<string, ImportClient[]>();
  const byName = new Map<string, ImportClient[]>();
  const add = (m: Map<string, ImportClient[]>, k: string, c: ImportClient) => { if (k) m.set(k, [...(m.get(k) ?? []), c]); };
  for (const c of clients) {
    add(byPan, (c.pan ?? '').replace(/\s+/g, '').toUpperCase(), c);
    add(byName, key(c.business_name), c);
  }
  /** By PAN first. A name is used only when there is no PAN, and only when it fits one client. */
  return (name: string, panTyped: string): { client: ImportClient } | { problem: string } => {
    const pan = panTyped.replace(/\s+/g, '').toUpperCase();
    if (pan) {
      const found = byPan.get(pan) ?? [];
      if (found.length === 1) return { client: found[0] };
      if (found.length === 0) return { problem: `No client has the PAN ${pan}` };
      const named = found.filter((c) => key(c.business_name) === key(name));
      return named.length === 1 ? { client: named[0] } : { problem: `More than one client has the PAN ${pan}` };
    }
    if (!name) return { problem: 'Client name or PAN is missing' };
    const found = byName.get(key(name)) ?? [];
    if (found.length === 1) return { client: found[0] };
    return { problem: found.length === 0 ? 'No client has this name. Add the PAN to be sure' : 'More than one client has this name. Add the PAN' };
  };
}

// ---------- Headings ----------

const CLIENT_HEADINGS: Record<string, string> = {
  client: 'client', 'client name': 'client', name: 'client', 'business name': 'client', 'name of the client': 'client', company: 'client', 'company name': 'client',
  pan: 'pan', 'client pan': 'pan', 'pan no': 'pan', 'pan number': 'pan',
};

/** The heading row: the first of the top ten rows with at least two known headings, so a title above the table is fine. */
function findHeadings(sheet: SheetCell[][], known: (h: string) => boolean): number {
  return sheet.slice(0, 10).findIndex((r) => r.filter((c) => known(key(text(c)))).length >= 2);
}
const NO_HEADINGS = 'Could not find the column headings. Download the sample file to see them';

function dataRows(sheet: SheetCell[][], from: number): Array<{ row: number; cells: SheetCell[] }> {
  return sheet.slice(from + 1).map((cells, i) => ({ row: from + i + 2, cells })).filter((r) => r.cells.some((c) => text(c) !== ''));
}

// ---------- Credentials ----------

const CREDENTIAL_HEADINGS: Record<string, string> = {
  ...CLIENT_HEADINGS,
  portal: 'portal', 'portal name': 'portal', website: 'portal', site: 'portal',
  url: 'url', 'portal url': 'url', link: 'url', 'website url': 'url',
  username: 'username', 'user name': 'username', 'user id': 'username', userid: 'username', login: 'username', 'login id': 'username',
  password: 'password', pwd: 'password', pass: 'password',
  'security question': 'question', 'security answer': 'answer', answer: 'answer',
};
const USER_WORDS = /^(.+?) (?:user ?name|user ?id|user|login ?id|login)$/;
const PASSWORD_WORDS = /^(.+?) (?:password|pwd|pass ?word|pass)$/;

/** "GST user id" and "GST password" side by side belong to the portal "GST". */
function portalOf(heading: string): { portal: string; part: 'username' | 'password' } | null {
  if (CREDENTIAL_HEADINGS[heading]) return null;
  const p = PASSWORD_WORDS.exec(heading);
  if (p) return { portal: p[1], part: 'password' };
  const u = USER_WORDS.exec(heading);
  return u ? { portal: u[1], part: 'username' } : null;
}

export interface ExistingCredential { id: string; client_id: string; portal_name: string; username: string | null }
const loginKey = (client: string, portal: string, user: string | null) => `${client}|${key(portal)}|${(user ?? '').trim().toLowerCase()}`;

export function parseCredentials(sheet: SheetCell[][], clients: ImportClient[], existing: ExistingCredential[]): ParseResult<CredentialRow> {
  const at = findHeadings(sheet, (h) => !!CREDENTIAL_HEADINGS[h] || !!portalOf(h));
  if (at < 0) return { ok: false, error: NO_HEADINGS };

  const col: Record<string, number> = {};
  const portals = new Map<string, { name: string; username?: number; password?: number }>();
  sheet[at].forEach((c, i) => {
    const h = key(text(c));
    const field = CREDENTIAL_HEADINGS[h];
    if (field) { col[field] ??= i; return; }
    const p = portalOf(h);
    if (!p) return;
    // The heading as typed, so GST stays in capitals.
    const typed = text(c).replace(/[^A-Za-z0-9&]+/g, ' ').trim().split(' ').slice(0, p.portal.split(' ').length).join(' ');
    const entry = portals.get(p.portal) ?? { name: typed };
    entry[p.part] ??= i;
    portals.set(p.portal, entry);
  });
  if (col.client === undefined && col.pan === undefined) return { ok: false, error: 'The file needs a Client name or PAN column' };
  if (col.portal === undefined && portals.size === 0) return { ok: false, error: 'The file needs a Portal column, or pairs such as "GST user id" and "GST password"' };

  const find = clientFinder(clients);
  const inVault = new Map(existing.map((e) => [loginKey(e.client_id, e.portal_name, e.username), e.id]));
  const seen = new Map<string, number>();
  const rows: CredentialRow[] = [];

  for (const { row, cells } of dataRows(sheet, at)) {
    const get = (f: string) => (col[f] === undefined ? undefined : cells[col[f]]);
    const typed = text(get('client'));
    const found = find(typed, text(get('pan')));
    const logins = col.portal !== undefined
      ? [{ portal: text(get('portal')), user: get('username'), pass: get('password') }]
      // One row for each client, several portals across: a portal with nothing filled in is skipped.
      : [...portals.values()].map((p) => ({
          portal: p.name,
          user: p.username === undefined ? undefined : cells[p.username],
          pass: p.password === undefined ? undefined : cells[p.password],
        })).filter((l) => shown(l.user) || shown(l.pass));
    for (const l of logins) {
      const out: CredentialRow = {
        row, client_id: 'client' in found ? found.client.id : null, client: 'client' in found ? found.client.business_name : typed || text(get('pan')),
        portal_name: l.portal, portal_url: orNull(text(get('url'))), username: orNull(wholeDigits(l.user)), password: orNull(wholeDigits(l.pass)),
        security_question: orNull(text(get('question'))), security_answer: orNull(shown(get('answer'))),
        existing_id: null, status: 'ready', problems: [],
      };
      if ('problem' in found) out.problems.push(found.problem);
      if (!out.portal_name) out.problems.push('Portal is missing');
      if (!out.username && !out.password) out.problems.push('User name and password are both missing');
      if (out.portal_url && !/^https?:\/\//i.test(out.portal_url)) {
        if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(out.portal_url)) out.portal_url = `https://${out.portal_url}`;
        else out.problems.push('The web address is not valid');
      }
      if (damagedNumber(l.user)) out.problems.push('Excel has shortened the user name. Format the column as text and type it again');
      if (damagedNumber(l.pass)) out.problems.push('Excel has shortened the password. Format the column as text and type it again');
      if (out.problems.length > 0) out.status = 'error';
      else {
        const k = loginKey(out.client_id as string, out.portal_name, out.username);
        out.existing_id = inVault.get(k) ?? null;
        if (seen.has(k)) { out.status = 'error'; out.problems.push(`Same login as row ${seen.get(k)}`); }
        else if (out.existing_id) { out.status = 'duplicate'; out.problems.push('Already in the vault'); }
        if (!seen.has(k)) seen.set(k, row);
        if (out.status !== 'error' && maybeLostZero(l.pass)) out.problems.push(zeroNote('password'));
      }
      rows.push(out);
    }
  }
  return finish(rows);
}

// ---------- Digital signatures ----------

const DSC_HEADINGS: Record<string, string> = {
  ...CLIENT_HEADINGS,
  holder: 'holder', 'holder name': 'holder', 'dsc holder': 'holder', 'dsc holder name': 'holder', 'name of holder': 'holder', signatory: 'holder', director: 'holder', 'name of the holder': 'holder',
  'holder email': 'email', email: 'email', 'holder phone': 'phone', phone: 'phone', mobile: 'phone', 'mobile no': 'phone',
  class: 'class', 'dsc class': 'class', type: 'type', 'dsc type': 'type',
  serial: 'serial', 'serial no': 'serial', 'serial number': 'serial', 'certificate serial': 'serial', 'certificate serial number': 'serial',
  issuer: 'issuer', 'certificate issuer': 'issuer', 'issued by': 'issuer', 'certifying authority': 'issuer',
  issued: 'issued', 'issued date': 'issued', 'issue date': 'issued', 'valid from': 'issued', 'start date': 'issued',
  expiry: 'expiry', 'expiry date': 'expiry', 'valid till': 'expiry', 'valid to': 'expiry', 'valid upto': 'expiry', 'expires on': 'expiry', 'dsc expiry': 'expiry', 'expiry on': 'expiry',
  status: 'status', custodian: 'custodian', 'custodian name': 'custodian', 'with whom': 'custodian', 'custodian phone': 'custodianPhone',
  location: 'location', 'physical location': 'location', 'kept at': 'location', portals: 'portals', 'registered portals': 'portals', 'registered on': 'portals',
  pin: 'pin', 'token pin': 'pin', 'dsc pin': 'pin', password: 'password', 'token password': 'password', 'dsc password': 'password',
};

export interface ExistingDsc { client_id: string; holder_name: string; expiry_date: string; certificate_serial: string | null }
const dscKey = (client: string, holder: string, expiry: string) => `${client}|${key(holder)}|${expiry}`;
const serialKey = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export function parseDsc(sheet: SheetCell[][], clients: ImportClient[], existing: ExistingDsc[], todayIso: string): ParseResult<DscRow> {
  const at = findHeadings(sheet, (h) => !!DSC_HEADINGS[h]);
  if (at < 0) return { ok: false, error: NO_HEADINGS };
  const col: Record<string, number> = {};
  sheet[at].forEach((c, i) => { const f = DSC_HEADINGS[key(text(c))]; if (f) col[f] ??= i; });
  if (col.client === undefined && col.pan === undefined) return { ok: false, error: 'The file needs a Client name or PAN column' };
  if (col.holder === undefined) return { ok: false, error: 'The file needs a Holder name column' };
  if (col.expiry === undefined) return { ok: false, error: 'The file needs an Expiry date column' };

  const find = clientFinder(clients);
  const serials = new Set(existing.flatMap((e) => (e.certificate_serial ? [serialKey(e.certificate_serial)] : [])));
  const known = new Set(existing.map((e) => dscKey(e.client_id, e.holder_name, e.expiry_date)));
  const seen = new Map<string, number>();

  const rows = dataRows(sheet, at).map(({ row, cells }): DscRow => {
    const get = (f: string) => (col[f] === undefined ? undefined : cells[col[f]]);
    const problems: string[] = [];
    const typed = text(get('client'));
    const found = find(typed, text(get('pan')));
    if ('problem' in found) problems.push(found.problem);
    const holder = text(get('holder'));
    if (!holder) problems.push('Holder name is missing');

    const date = (f: string, label: string): string | null => {
      const v = text(get(f));
      const iso = v ? dayFirstDate(v) : null;
      if (v && !iso) problems.push(`${label} "${v}" is not a date such as 25-12-2026`);
      return iso;
    };
    const expiry = date('expiry', 'Expiry date');
    if (!text(get('expiry'))) problems.push('Expiry date is missing');
    const issued = date('issued', 'Issued date');
    if (issued && expiry && issued >= expiry) problems.push('The issued date must be before the expiry date');

    const classTyped = key(text(get('class')));
    const cls = !classTyped || /(^|\D)3(\D|$)|\biii\b/.test(classTyped) ? 'Class 3' : /(^|\D)2(\D|$)|\bii\b/.test(classTyped) ? 'Class 2' : null;
    if (!cls) problems.push('Class must be Class 2 or Class 3');
    const typeTyped = key(text(get('type'))).replace(/ /g, '');
    const type = !typeTyped || /token|usb|dongle/.test(typeTyped) ? 'eToken' : /esign|cloud|file/.test(typeTyped) ? 'eSign' : null;
    if (!type) problems.push('Type must be eToken or eSign');
    const statusTyped = key(text(get('status')));
    const status = !statusTyped ? 'active' : (['active', 'revoked', 'suspended', 'expired'] as const).find((s) => s === statusTyped);
    if (!status) problems.push('Status must be active, revoked, suspended or expired');
    const email = text(get('email')).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('The email address is not valid');
    if (damagedNumber(get('serial'))) problems.push('Excel has shortened the serial number. Format the column as text and type it again');

    const serial = orNull(wholeDigits(get('serial')));
    let result: RowStatus = problems.length > 0 ? 'error' : 'ready';
    if (result === 'ready' && 'client' in found) {
      const k = dscKey(found.client.id, holder, expiry as string);
      const keys = serial ? [k, `serial|${serialKey(serial)}`] : [k];
      const twin = keys.map((x) => seen.get(x)).find((x) => x !== undefined);
      if (twin !== undefined) { result = 'error'; problems.push(`Same certificate as row ${twin}`); }
      else if (known.has(k) || (serial && serials.has(serialKey(serial)))) { result = 'duplicate'; problems.push('Already in the vault'); }
      for (const x of keys) if (!seen.has(x)) seen.set(x, row);
      if (result === 'ready' && maybeLostZero(get('pin'))) problems.push(zeroNote('PIN'));
    }
    return {
      row, client_id: 'client' in found ? found.client.id : null, client: 'client' in found ? found.client.business_name : typed || text(get('pan')),
      status: result, problems, holder_name: holder, holder_contact_email: orNull(email), holder_phone: orNull(wholeDigits(get('phone'))),
      dsc_class: cls ?? 'Class 3', dsc_type: type ?? 'eToken', certificate_serial: serial, certificate_issuer: orNull(text(get('issuer'))),
      issued_date: issued, expiry_date: expiry, status_value: (status ?? 'active') === 'active' && expiry && expiry < todayIso ? 'expired' : status ?? 'active',
      custodian_name: orNull(text(get('custodian'))), custodian_phone: orNull(wholeDigits(get('custodianPhone'))), physical_location: orNull(text(get('location'))),
      registered_portals: text(get('portals')).split(/[,;/\n]+/).map((p) => p.trim()).filter(Boolean),
      pin: orNull(shown(get('pin'))), password: orNull(wholeDigits(get('password'))),
    };
  });
  return finish(rows);
}

function finish<T>(rows: T[]): ParseResult<T> {
  if (rows.length === 0) return { ok: false, error: 'No rows found under the headings' };
  if (rows.length > MAX_IMPORT_ROWS) return { ok: false, error: `The file has ${rows.length} entries. Import at most ${MAX_IMPORT_ROWS} at a time` };
  return { ok: true, rows };
}

// ---------- What the browser may see ----------

/** One line of the preview. It never carries a password, PIN or security answer, only whether there is one. */
export interface PreviewRow { row: number; client: string; status: RowStatus; problems: string[]; cells: string[] }
export interface VaultPreview { fileName: string; columns: string[]; rows: PreviewRow[]; ready: number; duplicates: number; errors: number }

function toPreview<T extends BaseRow>(fileName: string, columns: string[], rows: T[], cells: (r: T) => string[]): VaultPreview {
  const n = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  return { fileName, columns, rows: rows.map((r) => ({ row: r.row, client: r.client, status: r.status, problems: r.problems, cells: cells(r) })), ready: n('ready'), duplicates: n('duplicate'), errors: n('error') };
}
const given = (v: string | null) => (v ? 'Given' : '');

export const previewCredentials = (fileName: string, rows: CredentialRow[]): VaultPreview =>
  toPreview(fileName, ['Portal', 'User name', 'Password'], rows, (r) => [r.portal_name, r.username ?? '', given(r.password)]);
export const previewDsc = (fileName: string, rows: DscRow[]): VaultPreview =>
  toPreview(fileName, ['Holder', 'Class and type', 'Expiry', 'PIN'], rows, (r) => [r.holder_name, `${r.dsc_class}, ${r.dsc_type}`, r.expiry_date ?? '', given(r.pin)]);

export const SAMPLES = {
  credentials: [
    ['Client name', 'PAN', 'Portal', 'Portal URL', 'User name', 'Password', 'Security question', 'Security answer'],
    ['Sample Traders', 'ABCDE1234F', 'GST', 'https://www.gst.gov.in', 'sampletraders', 'ChangeMe#1', '', ''],
  ],
  dsc: [
    ['Client name', 'PAN', 'Holder name', 'Holder email', 'Holder phone', 'Class', 'Type', 'Serial number', 'Issuer', 'Issued date', 'Expiry date', 'Custodian', 'Location', 'Registered portals', 'PIN'],
    ['Sample Traders', 'ABCDE1234F', 'Sample Holder', '', '', 'Class 3', 'eToken', '', '', '01-04-2026', '31-03-2028', 'Front office', 'Locker 1', 'GST, MCA', '012345'],
  ],
} as const;
