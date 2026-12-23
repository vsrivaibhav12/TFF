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

/** Push services refuse messages above about 4 KB, so long text is cut. */
export function pushPayload(n: { id: string; title: string; message: string }): string {
  return JSON.stringify({ id: n.id, title: clip(n.title, 120), message: clip(n.message, 300) });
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
    case 'billing': return `/${role}/billing`;
    case 'attendance': return `/${role}/attendance`;
    case 'leave_request': return `/${role}/leave`;
    case 'dsc_record': return `/${role}/dsc`;
    default: return '/account/notifications';
  }
}
