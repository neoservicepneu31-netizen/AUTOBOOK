self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch {}
  event.waitUntil(self.registration.showNotification('AutoBook', {
    body: String(payload.body || 'Un contrôle est à prévoir.').slice(0,200),
    tag: String(payload.tag || 'autobook-maintenance'),
    data: {url: self.registration.scope}
  }).then(async () => {
    if (payload.tag !== 'test-serveur') return;
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    for (const client of windows) client.postMessage({type:'AUTOBOOK_PUSH_RECEIVED'});
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Au clic, on ouvre l'application ou on la met au premier plan
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (clientList.length > 0) {
        let client = clientList[0];
        for (let i = 0; i < clientList.length; i++) {
          if (clientList[i].focused) {
            client = clientList[i];
          }
        }
        client.postMessage({type:'AUTOBOOK_OPEN_REMINDERS'});
        return client.focus();
      }
      return clients.openWindow('./#rappels');
    })
  );
});

