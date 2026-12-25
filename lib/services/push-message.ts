// What a desktop notification says and where its address may point. Pure: no database, no HTTP.

/** The push services of the browsers we support. The server posts to these addresses, so nothing else is accepted. */
const PUSH_HOSTS = ['fcm.googleapis.com', '.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com'];

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  return PUSH_HOSTS.some((h) => (h.startsWith('.') ? url.hostname.endsWith(h) : url.hostname === h));
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export type NotificationAction = 'open' | 'start-timer' | 'read' | 'check-out' | 'followed-up' | 'undo-followed-up';
export interface NotificationButton { action: NotificationAction; title: string }

const READ: NotificationButton = { action: 'read', title: 'Mark as read' };

/** The buttons on a notification. Windows shows at most two. */
export function notificationButtons(entityType: string | null | undefined): NotificationButton[] {
  switch (entityType) {
    case 'task': return [{ action: 'start-timer', title: 'Start timer' }, READ];
    case 'leave_approval':
    case 'permission_approval': return [{ action: 'open', title: 'Review request' }, READ];
    case 'attendance': return [{ action: 'check-out', title: 'Check out now' }, { action: 'read', title: 'Still working' }];
    case 'bill': return [{ action: 'followed-up', title: 'Mark followed up' }, { action: 'open', title: 'Open bill' }];
    case 'billing': return [{ action: 'open', title: 'Open follow-ups' }, READ];
    default: return [READ];
  }
}

export const UNDO_FOLLOW_UP: NotificationButton = { action: 'undo-followed-up', title: 'Undo' };

/** Whether the server may do this for a notification of this kind. The browser's word is not enough. */
export const canAct = (entityType: string | null, action: string): boolean =>
  (action === UNDO_FOLLOW_UP.action && entityType === 'bill') || (action !== 'open' && action !== 'start-timer' && notificationButtons(entityType).some((b) => b.action === action));

/** Push services refuse messages above about 4 KB, so long text is cut. */
export function pushPayload(n: { id: string; title: string; message: string; related_entity_type?: string | null }): string {
  return JSON.stringify({ id: n.id, title: clip(n.title, 120), message: clip(n.message, 300), actions: notificationButtons(n.related_entity_type) });
}

const PAGES = ['tasks', 'work-done', 'attendance', 'clients'];

/** The page behind a taskbar shortcut, in the person's own section. Anything unknown opens their home page. */
export function shortcutPath(role: 'admin' | 'team', to: string | null): string {
  return to && PAGES.includes(to) ? `/${role}/${to}` : `/${role}`;
}

/** The page a notification is about. */
export function notificationPath(role: 'admin' | 'team', n: { related_entity_type: string | null; related_entity_id: string | null } | null): string {
  if (!n) return '/account/notifications';
  switch (n.related_entity_type) {
    case 'task': return n.related_entity_id ? `/${role}/tasks/${encodeURIComponent(n.related_entity_id)}` : `/${role}/tasks`;
    case 'task_list': return `/${role}/tasks`;
    case 'billing':
    case 'bill': return `/${role}/billing?tab=followups`; // a single bill is found by the caller, which can read it
    case 'attendance': return `/${role}/attendance`;
    case 'leave_request': return `/${role}/leave`;
    case 'leave_approval':
    case 'permission_approval': return `/${role}/approvals`;
    case 'dsc_record': return `/${role}/dsc`;
    case 'client': return n.related_entity_id ? `/${role}/clients/${encodeURIComponent(n.related_entity_id)}` : `/${role}/clients`;
    case 'register': return n.related_entity_id ? `/${role}/registers/${encodeURIComponent(n.related_entity_id)}` : `/${role}/registers`;
    case 'rules': return role === 'admin' ? '/admin/rules' : '/team';
    default: return '/account/notifications';
  }
}
