// The clients sheet: contact details and the firm's own columns. Names, groups, PANs and GSTINs follow Tally or need the
// checks of the client page, so here they are only shown. Pure.
import { z } from 'zod';
import { fyLabel, fyStartYear } from '@/lib/periods';
import type { CellKind, CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { ImportRules } from '@/lib/services/sheet/import';
import type { LayoutRules } from '@/lib/services/sheet/layout';
import { OWN, ownColumn, ownId, ownValue, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

export const CLIENT_LAYOUT: LayoutRules = { hidden: ['industry', 'state', 'pincode', 'reg_no', 'gstin'], groupBy: null, askFirst: OWN };
export const CLIENT_IMPORT: ImportRules = {
  key: 'pan', also: 'client', keyName: 'PAN', rowName: 'client', none: 'No client you can see has this PAN', noneForAlso: 'No client you can see has this PAN and name',
  many: 'More than one client shares this PAN. Include the client name column',
  aliases: { 'client name': 'client', name: 'client', 'business name': 'client', 'pan number': 'pan', 'pan no': 'pan', mobile: 'phone', 'phone number': 'phone', 'e-mail': 'email', 'email id': 'email', 'pin code': 'pincode' },
};
export const CATEGORIES: Option[] = [
  ['sole_proprietor', 'Sole proprietor'], ['partnership', 'Partnership'], ['llp', 'LLP'], ['pvt_ltd', 'Private limited'], ['public_ltd', 'Public limited'], ['huf', 'HUF'], ['aop', 'AOP'], ['ngo', 'NGO'], ['other', 'Other'],
].map(([value, label]) => ({ value, label }));

/** Columns that hold a field of the client, and the field. */
export const CLIENT_FIELD: Record<string, string> = {
  contact: 'primary_contact_person', phone: 'primary_contact_phone', email: 'primary_contact_email', city: 'city', state: 'state', pincode: 'pincode',
  category: 'category', industry: 'industry', owner: 'primary_owner_id', reg_no: 'business_registration_number', notes: 'notes',
};
export const CLIENT_FIELDS = ['id', 'business_name', 'pan', 'gstin', ...Object.values(CLIENT_FIELD), 'client_groups!clients_group_id_fkey(name)'];

/** This financial year and the one before: the years people fill in yearly facts for. */
export function sheetYears(todayIso: string): string[] {
  const [y, m] = todayIso.split('-').map(Number);
  const start = fyStartYear(y, m);
  return [fyLabel(start), fyLabel(start - 1)].map((l) => (l.startsWith('FY') ? l : `FY${l}`)).map((l) => l.replace(/\s/g, ''));
}

export function clientColumns(custom: TrackerColumn[], people: Option[], canEdit: boolean, years: string[]): SheetColumn[] {
  const no = canEdit ? undefined : 'You do not have permission to change clients';
  const tally = 'This follows Tally. If it has to change here, open the client';
  const read = (id: string, label: string, kind: CellKind, width: number): SheetColumn => ({ id, label, kind, width, locked: true, why: tally });
  const edit = (id: string, label: string, kind: CellKind, width: number, over: Partial<SheetColumn> = {}): SheetColumn => ({ id, label, kind, width, locked: !canEdit, why: no, ...over });
  const list = [
    read('client', 'Client', 'text', 240), read('group', 'Group', 'text', 160), read('pan', 'PAN', 'reference', 115), read('gstin', 'GSTIN', 'reference', 160),
    edit('contact', 'Contact person', 'text', 160), edit('phone', 'Phone', 'reference', 130), edit('email', 'Email', 'text', 210), edit('city', 'City', 'text', 120), edit('state', 'State', 'text', 120), edit('pincode', 'Pincode', 'reference', 90),
    edit('category', 'Category', 'choice', 140, { options: CATEGORIES }), edit('industry', 'Industry', 'text', 140), edit('owner', 'Looked after by', 'person', 150, { options: people }), edit('reg_no', 'Registration number', 'reference', 160), edit('notes', 'Notes', 'text', 240),
  ];
  const taken = new Set(list.map((c) => c.label.toLowerCase()));
  const own = custom.filter((c) => !c.is_archived && c.scope !== 'job' && c.kind !== 'file');
  return [...list, ...own.flatMap((c) => (c.scope === 'client_year' ? years : ['']).map((year) => ownColumn(c, { people, locked: no, year, taken })))];
}

export function clientCells(c: Record<string, any>): Record<string, CellValue> {
  return Object.fromEntries(Object.entries(CLIENT_FIELD).map(([id, field]) => [id, c[field] === undefined || c[field] === '' ? null : c[field]]));
}

export function buildClientRows(clients: Array<Record<string, any>>, values: Array<{ client_id: string; column_id: string; fy: string; value: string }>, custom: TrackerColumn[]): SheetRecord[] {
  const kinds = new Map(custom.map((c) => [c.id, c.kind]));
  const own = new Map<string, Record<string, CellValue>>();
  for (const v of values) {
    const kind = kinds.get(v.column_id);
    if (kind) own.set(v.client_id, { ...own.get(v.client_id), [ownId({ id: v.column_id }, v.fy)]: ownValue(kind, v.value) });
  }
  return clients.map((c) => {
    const group = Array.isArray(c.client_groups) ? c.client_groups[0] : c.client_groups;
    return { id: c.id, values: { client: c.business_name, group: group?.name ?? null, pan: c.pan || null, gstin: c.gstin || null, ...clientCells(c), ...own.get(c.id) } };
  });
}

/** Why a value does not fit one of the client's own fields, or null. */
export function clientFieldProblem(columnId: string, value: CellValue): string | null {
  if (!CLIENT_FIELD[columnId]) return 'This cell cannot be changed here';
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > (columnId === 'notes' ? 2000 : 500)) return 'This is too long';
  if (columnId === 'email') return z.email().safeParse(value).success ? null : 'This is not an email address';
  if (columnId === 'category') return CATEGORIES.some((c) => c.value === value) ? null : 'Choose a category';
  if (columnId === 'reg_no') return value.length <= 80 ? null : 'Keep it to 80 characters';
  return null;
}
