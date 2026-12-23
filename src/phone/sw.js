'use strict';
// Shows Ada's notifications on the phone. Nothing is stored and no page is cached.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown without a text */ }
  e.waitUntil(self.registration.showNotification(m.title || 'Ada', { body: m.body || '', tag: m.tag || 'ada', renotify: true, icon: '/icon.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('/'))));
});
