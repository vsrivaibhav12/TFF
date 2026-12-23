// Shows desktop notifications for the portal. It stores no pages and no data: everything still comes from the server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let n = {};
  try { n = event.data ? event.data.json() : {}; } catch { /* shown with the default wording below */ }
  const work = [
    self.registration.showNotification(n.title || 'The Fiscal Fulcrum', {
      body: n.message || 'You have a new notification.',
      icon: '/icons/portal-192.png',
      tag: n.id,
      data: { id: n.id },
    }),
  ];
  // A dot on the taskbar icon. The open portal replaces it with the unread count.
  if (self.navigator.setAppBadge) work.push(self.navigator.setAppBadge().catch(() => {}));
  event.waitUntil(Promise.all(work));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.id;
  // Always a new window: moving an open one could lose a half-filled form.
  event.waitUntil(self.clients.openWindow(id ? `/account/open?notification=${encodeURIComponent(id)}` : '/account/notifications'));
});
