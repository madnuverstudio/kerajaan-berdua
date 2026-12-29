/* Pekerja notifikasi. Tidak menyimpan berkas apa pun, hanya menampilkan pengingat malam dan pengingat tagihan. */
const wib = (tambah = 0) => new Date(Date.now() + 7 * 36e5 + tambah * 864e5);
const sebut = L => {
  const n = [...new Set(L.map(x => x.nama).filter(Boolean))], lain = L.filter(x => !x.nama).length, t = n.slice(0, 4), sisa = n.length - t.length + lain;
  if (sisa) t.push(t.length ? sisa + ' lainnya' : sisa + ' tagihan');
  return t.length > 1 ? t.slice(0, -1).join(', ') + ' dan ' + t[t.length - 1] : t[0];
};
/* Pengirim hanya tahu kode acak dan tanggalnya. Namanya diambil dari simpanan di HP ini. */
async function tagihan() {
  let d = { daftar: [] }; try { d = await (await (await caches.open('pengingat')).match('data')).json(); } catch (x) { /* belum ada simpanan */ }
  const kini = wib().toISOString().slice(0, 10), nanti = wib(3).toISOString().slice(0, 10);
  let L = d.daftar.filter(x => !x.siapa || x.siapa === d.peran);
  try { const r = await (await fetch(d.alamat + '/hari', { method: 'POST', body: JSON.stringify({ kode: d.kode }), signal: AbortSignal.timeout(6000) })).json(); if (Array.isArray(r.daftar)) L = r.daftar.map(x => ({ ...x, nama: (d.daftar.find(y => y.id === x.id) || {}).nama })); } catch (x) { /* pakai simpanan di HP */ }
  const A = L.filter(x => x.tgl === kini), B = L.filter(x => x.tgl === nanti);
  return A.length && B.length ? ['Ada yang harus dibayar', `Hari ini: ${sebut(A)}. 3 hari lagi: ${sebut(B)}.`]
    : A.length ? ['Jatuh tempo hari ini', sebut(A) + ' harus dibayar hari ini.']
    : B.length ? ['Jatuh tempo 3 hari lagi', sebut(B) + '. Siapkan uangnya, ya.']
    : ['Cek tagihan kamu', 'Buka aplikasi untuk melihat yang jatuh temponya dekat.'];
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('push', e => e.waitUntil((async () => {
  /* Notifikasi pertama setelah tombol dinyalakan hanya contoh. */
  let contoh = false; try { contoh = await (await caches.open('pengingat')).delete('contoh'); } catch (x) { /* anggap pengingat biasa */ }
  /* Pengirim mengirim tagihan jam 8 pagi dan pengingat mencatat jam 9 malam, keduanya WIB. */
  const jam = wib().getUTCHours();
  if (!contoh && jam >= 5 && jam < 20) { const [judul, body] = await tagihan(); return registration.showNotification(judul, { body, icon: '../ikon-192.png', tag: 'tagihan', lang: 'id' }); }
  await registration.showNotification(contoh ? 'Pengingat sudah nyala' : 'Kamu belum mencatat hari ini', {
    body: contoh ? 'Notifikasi seperti ini muncul jam 9 malam kalau hari itu kamu belum mencatat, dan jam 8 pagi kalau ada yang harus dibayar.' : 'Yuk catat sebentar sebelum tidur, supaya hari beruntunnya tidak putus.', icon: '../ikon-192.png', tag: 'pengingat', lang: 'id' });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => { const w = L.find(c => c.url.startsWith(registration.scope)); return w ? w.focus() : clients.openWindow(registration.scope); }));
});
