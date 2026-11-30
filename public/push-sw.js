// Wird vom generierten Service Worker per importScripts geladen (siehe vite.config.ts).
// Zeigt die Benachrichtigung am Pausenende an, die der Push-Server (worker/) schickt.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* leere oder kaputte Nachricht → Standardtext */
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Pause vorbei!', {
      body: data.body || 'Nächster Satz 💪',
      tag: 'rest-timer',
      icon: 'icon-192.png',
    }),
  );
});

// Tippen auf die Benachrichtigung öffnet die App
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) if ('focus' in client) return client.focus();
      return self.clients.openWindow(self.registration.scope);
    }),
  );
});
