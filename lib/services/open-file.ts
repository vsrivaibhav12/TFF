// Which files the portal can open and what they can become. Pure.

export type ImportTarget = 'clients' | 'tasks' | 'credentials' | 'dsc';
export const TARGET_LABELS: Record<ImportTarget, { title: string; body: string }> = {
  clients: { title: 'New clients', body: 'One row for each client, with name, PAN and GSTIN.' },
  tasks: { title: 'New tasks', body: 'One row for each task, with client, service and period.' },
  credentials: { title: 'Portal logins', body: 'Client, portal, user name and password. Saved encrypted.' },
  dsc: { title: 'Digital signatures', body: 'One row for each DSC, with client, holder and expiry date.' },
};

/** The same limit the import itself applies. */
export const MAX_OPEN_BYTES = 5 * 1024 * 1024;

/** Why this file cannot be opened, or null when it can. */
export function cannotOpen(f: { name: string; size: number }): string | null {
  if (!/\.(csv|xlsx|xls)$/i.test(f.name)) return 'The portal opens Excel and CSV files only';
  if (f.size === 0) return 'This file is empty';
  if (f.size > MAX_OPEN_BYTES) return 'This file is over the 5 MB limit';
  return null;
}

export const importPath = (role: 'admin' | 'team', target: ImportTarget): string => `/${role}/${target}/import`;

/** Clients can be imported from the admin section only; the import screens check the same permissions again. */
export function importTargets(role: 'admin' | 'team', can: { tasks: boolean; credentials: boolean; dsc: boolean }): ImportTarget[] {
  if (role === 'admin') return ['clients', 'tasks', 'credentials', 'dsc'];
  return (['tasks', 'credentials', 'dsc'] as const).filter((t) => can[t]);
}
