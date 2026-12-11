// 通知だけを受け持つ service worker。ページや画像はためない（古い版が残らないように、fetch には手を出さない）。
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

// Firebase（FCM）から届く中身は { notification: { title, body }, data: { … } } の形。
// iPhone では届いたら必ず通知を出す決まりなので、中身が読めなくても出す。
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const n = payload.notification || payload.data || {};
  const title = typeof n.title === 'string' && n.title ? n.title : '買い物リスト';
  const body = typeof n.body === 'string' ? n.body : '';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: typeof n.tag === 'string' && n.tag ? n.tag : 'kaimono',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
  }));
});

// 通知を押したら、開いているアプリを前に出す。なければ開く。
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = self.registration.scope;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (c.url.startsWith(url) && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
