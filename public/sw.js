// Shows desktop notifications for the portal. It stores no pages and no data: everything still comes from the server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function show(n) {
  return self.registration.showNotification(n.title || 'The Fiscal Fulcrum', {
    body: n.message || 'You have a new notification.',
    icon: '/icons/portal-192.png',
    tag: n.id,
    actions: Array.isArray(n.actions) ? n.actions : [],
    data: { id: n.id },
  });
}

// Always a new window: moving an open one could lose a half-filled form.
function open(id, extra) {
  return self.clients.openWindow(id ? `/account/open?notification=${encodeURIComponent(id)}${extra || ''}` : '/account/notifications');
}

async function badge(count) {
  try {
    if (count === 0) await self.navigator.clearAppBadge?.();
    else await self.navigator.setAppBadge?.(count); // no number shows a dot, until the open portal puts the count there
  } catch { /* the icon is a nicety */ }
}

/** Do what a button says without opening the portal, then say how it went. */
async function act(id, action) {
  let r;
  try {
    const res = await fetch('/api/notifications/act', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action }),
    });
    r = await res.json();
  } catch {
    r = { ok: false, message: 'The portal could not be reached. Click to open it.' };
  }
  if (typeof r.unread === 'number') await badge(r.unread);
  if (r.message) await show({ id, title: r.ok ? 'Done' : 'That did not work', message: r.message, actions: r.actions });
}

self.addEventListener('push', (event) => {
  let n = {};
  try { n = event.data ? event.data.json() : {}; } catch { /* shown with the default wording */ }
  event.waitUntil(Promise.all([show(n), badge()]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.id;
  const action = event.action;
  if (!id || !action || action === 'open') event.waitUntil(open(id));
  else if (action === 'start-timer') event.waitUntil(open(id, '&timer=1'));
  else event.waitUntil(act(id, action));
});
