// A client can hold several GSTINs. The one on the client record is the main one; the others are listed separately.
// Work that names no registration belongs to the main one, so everything recorded before this feature stays right. Pure.

export interface GstRegistration { id: string; client_id: string; gstin: string; label: string | null; is_active: boolean }

/** One filing row: a client, or one further registration of a client. */
export const rowKey = (clientId: string, registrationId?: string | null): string => (registrationId ? `${clientId}:${registrationId}` : clientId);
export const clientOfKey = (key: string): string => key.split(':')[0];
export const registrationOfKey = (key: string): string | null => key.split(':')[1] ?? null;

const STATES: Record<string, string> = { '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '28': 'Andhra Pradesh', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other territory' };

/** What people call a registration: the firm's own label, else its state. */
export const registrationName = (gstin: string, label?: string | null): string => label?.trim() || STATES[gstin.slice(0, 2)] || gstin;

/** "Acme Traders (Kerala)". A client with one GSTIN keeps the plain name. */
export const nameWithRegistration = (client: string, gstin?: string | null, label?: string | null): string => (gstin ? `${client} (${registrationName(gstin, label)})` : client);

export interface FilingRow { registration_id: string | null; gstin: string | null; name: string }
/** The rows of a client for a service filed for each registration: one for each open one. The database does the same. */
export function filingRows(client: { business_name: string; gstin: string | null; main_gst_closed?: boolean | null }, open: Array<Pick<GstRegistration, 'id' | 'gstin' | 'label'>>): FilingRow[] {
  if (open.length === 0) return [{ registration_id: null, gstin: null, name: client.business_name }];
  return [
    ...(client.main_gst_closed ? [] : [{ registration_id: null, gstin: client.gstin, name: nameWithRegistration(client.business_name, client.gstin) }]),
    ...open.map((r) => ({ registration_id: r.id, gstin: r.gstin, name: nameWithRegistration(client.business_name, r.gstin, r.label) })),
  ];
}

interface Splittable { per_registration?: boolean }
/** Which row a task belongs to. A service that is not filed for each registration has one row for each client. */
export const taskKeyer = (rows: Splittable[]) => {
  const each = rows.some((r) => r.per_registration);
  return (t: { client_id: string; gst_registration_id?: string | null }) => rowKey(t.client_id, each ? t.gst_registration_id : null);
};

export interface RegistrationChoice { id: string | null; name: string; gstin: string }
/** The registrations a task can be for, the main one first. Empty when there is nothing to choose between. */
export function registrationChoices(client: { gstin?: string | null; main_gst_closed?: boolean | null } | null, others: Array<Omit<GstRegistration, 'client_id'>>, keep?: string | null): RegistrationChoice[] {
  const open = others.filter((r) => r.is_active || r.id === keep);
  if (!client?.gstin || open.length === 0) return [];
  return [
    { id: null, name: `${registrationName(client.gstin)}${client.main_gst_closed ? ' (closed)' : ''}`, gstin: client.gstin },
    ...open.map((r) => ({ id: r.id, name: `${registrationName(r.gstin, r.label)}${r.is_active ? '' : ' (closed)'}`, gstin: r.gstin })),
  ];
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const cleanGstin = (v: string): string => v.replace(/\s+/g, '').toUpperCase();

/** Why a further GSTIN cannot be added, or null. The database checks the PAN and duplicates again. */
export function registrationProblem(client: { pan?: string | null; gstin?: string | null }, others: Array<Pick<GstRegistration, 'gstin' | 'label' | 'is_active'>>, gstin: string, label: string | null): string | null {
  if (!GSTIN_PATTERN.test(gstin)) return 'This is not a valid GSTIN';
  const pan = client.pan ?? client.gstin?.slice(2, 12);
  if (pan && gstin.slice(2, 12) !== pan) return `This GSTIN belongs to another PAN (${gstin.slice(2, 12)})`;
  if (gstin === client.gstin || others.some((r) => r.is_active && r.gstin === gstin)) return 'This client already has this GSTIN';
  return registrationNameProblem(client, others, gstin, label);
}

/** Two open registrations of a client may not read the same, or their tasks could not be told apart. Checked on adding, renaming and reopening. */
export function registrationNameProblem(client: { gstin?: string | null }, others: Array<Pick<GstRegistration, 'gstin' | 'label' | 'is_active'>>, gstin: string, label: string | null): string | null {
  const taken = [client.gstin ? registrationName(client.gstin) : null, ...others.filter((r) => r.is_active && r.gstin !== gstin).map((r) => registrationName(r.gstin, r.label))].map((n) => n?.toLowerCase());
  const name = registrationName(gstin, label);
  return taken.includes(name.toLowerCase()) ? `There is already a registration called ${name}. Give this one a name of its own` : null;
}
