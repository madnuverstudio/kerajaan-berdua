/* Pekerja notifikasi. Tidak menyimpan berkas apa pun, hanya menampilkan pengingat malam. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('push', e => e.waitUntil(registration.showNotification('Kamu belum mencatat hari ini', {
  body: 'Yuk catat sebentar sebelum tidur, supaya hari beruntunnya tidak putus.', icon: '../ikon-192.png', tag: 'pengingat', lang: 'id' })));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => { const w = L.find(c => c.url.startsWith(registration.scope)); return w ? w.focus() : clients.openWindow(registration.scope); }));
});
