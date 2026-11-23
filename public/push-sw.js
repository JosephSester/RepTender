/* RepTender push notifications. The generated service worker loads this file with importScripts (vite.config.ts). */
(() => {
  const APP_ROUTE = /^#\/[A-Za-z0-9/_-]*$/;
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

  // Every push shows a notification: iOS stops delivering to web apps whose pushes show nothing.
  self.addEventListener('push', (event) => {
    let data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = {};
    }
    if (typeof data !== 'object' || data === null) data = {};
    const scope = self.registration.scope;
    const tag = text(data.tag, 120);
    event.waitUntil(
      self.registration.showNotification(text(data.title, 120) || 'RepTender', {
        body: text(data.body, 240),
        icon: `${scope}icons/icon-192.png`,
        badge: `${scope}icons/badge-96.png`,
        ...(tag ? { tag } : {}),
        data: { url: APP_ROUTE.test(data.url) ? data.url : '#/' },
      }),
    );
  });

  // A tap focuses the open app and asks it to show the reminder's screen (NotificationOpen), or opens the app there.
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const scope = self.registration.scope;
    const wanted = event.notification.data && event.notification.data.url;
    const url = APP_ROUTE.test(wanted) ? wanted : '#/';
    event.waitUntil(
      (async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = windows.find((client) => client.url.startsWith(scope));
        if (open) {
          let client = open;
          try {
            client = (await open.focus()) || open;
          } catch {
            // focus() is not always allowed; the message still moves the app to the right screen.
          }
          client.postMessage({ type: 'reptender-open', url });
          return;
        }
        await self.clients.openWindow(`${scope}${url}`);
      })(),
    );
  });
})();
