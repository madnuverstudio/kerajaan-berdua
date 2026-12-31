/* Pekerja latar: menyimpan berkas aplikasi supaya bisa dibuka tanpa internet, dan menampilkan pengingat malam dan tagihan. */
const VERSI = '40f465cf', BERKAS = ["gambar/aks_balon.webp", "gambar/aks_kacamata.webp", "gambar/aks_kalung.webp", "gambar/aks_kucing.webp", "gambar/aks_naga.webp", "gambar/aks_sayap.webp", "gambar/api.webp", "gambar/awan.webp", "gambar/baju.webp", "gambar/bintang.webp", "gambar/centang.webp", "gambar/dapur.webp", "gambar/dompet.webp", "gambar/gaji.webp", "gambar/gembok.webp", "gambar/gerigi.webp", "gambar/grafik.webp", "gambar/hadiah.webp", "gambar/hiburan.webp", "gambar/istri1.webp", "gambar/istri2.webp", "gambar/istri3.webp", "gambar/istri4.webp", "gambar/istri5.webp", "gambar/istri6.webp", "gambar/istri7.webp", "gambar/istri8.webp", "gambar/kalender.webp", "gambar/koin.webp", "gambar/koper.webp", "gambar/lain.webp", "gambar/langganan.webp", "gambar/langit.webp", "gambar/listrik.webp", "gambar/mahkota.webp", "gambar/makan.webp", "gambar/mandi.webp", "gambar/monster1.webp", "gambar/monster2.webp", "gambar/monster3.webp", "gambar/monster4.webp", "gambar/naik.webp", "gambar/pena.webp", "gambar/perisai.webp", "gambar/peti.webp", "gambar/putar.webp", "gambar/rumah.webp", "gambar/rumah1.webp", "gambar/rumah2.webp", "gambar/rumah3.webp", "gambar/rumah4.webp", "gambar/rumah5.webp", "gambar/rumah6.webp", "gambar/rumah7.webp", "gambar/rumah8.webp", "gambar/sedekah.webp", "gambar/sehat.webp", "gambar/sekolah.webp", "gambar/silang.webp", "gambar/suami1.webp", "gambar/suami2.webp", "gambar/suami3.webp", "gambar/suami4.webp", "gambar/suami5.webp", "gambar/suami6.webp", "gambar/suami7.webp", "gambar/suami8.webp", "gambar/transport.webp", "gambar/turun.webp", "gambar/usaha.webp", "suara/ketuk.mp3?v=40f465cf", "suara/koin.mp3?v=40f465cf", "suara/peti.mp3?v=40f465cf", "suara/naik.mp3?v=40f465cf", "suara/pukul.mp3?v=40f465cf", "suara/musik.mp3?v=40f465cf", "masuk.js?v=40f465cf", "kerja.js?v=40f465cf", "server.js?v=40f465cf", "aplikasi.webmanifest", "../ikon-180.png", "../ikon-192.png"], SIMPANAN = 'aplikasi-' + VERSI, BACA = 'baca-d4a869d3';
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
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(SIMPANAN);
    try {
      /* Halaman dan berkasnya harus dari versi yang sama. Kalau server masih memberi halaman lama, pemasangan diulang nanti. */
      const h = await fetch('./', { cache: 'reload' });
      if (!h.ok || !(await h.clone().text()).includes(VERSI)) throw new Error('versi');
      await c.put('./', h);
      await c.addAll(BERKAS.map(u => new Request(u, { cache: 'no-cache' })));
    } catch (x) { await caches.delete(SIMPANAN); throw x; }
  })());
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (/^(aplikasi|baca)-/.test(k) && k !== SIMPANAN && k !== BACA) await caches.delete(k);
  await clients.claim();
})()));
/* Halaman diambil dari internet dulu supaya selalu baru. Kalau tidak menjawab dalam 4 detik, pakai simpanan. */
async function halaman(q) {
  const lama = await caches.match('./', { cacheName: SIMPANAN }), baru = fetch(q);
  if (!lama) return baru;
  baru.catch(() => {});
  try { const r = await Promise.race([baru, new Promise((y, t) => setTimeout(t, 4000))]); return r.ok ? r : lama; } catch (x) { return lama; }
}
async function berkas(q) {
  const ada = await caches.match(q, { cacheName: SIMPANAN }); if (ada) return ada;
  try { return await fetch(q); } catch (x) { const r = await caches.match(q, { cacheName: SIMPANAN, ignoreSearch: true }); if (r) return r; throw x; }
}
/* Pembaca foto (sekitar 5 MB) dan huruf disimpan setelah pertama kali dipakai. */
async function sekaliPakai(q, nama, minta) {
  const c = await caches.open(nama), ada = await c.match(q.url); if (ada) return ada;
  const r = await fetch(minta || q); if (r.ok) await c.put(q.url, r.clone()).catch(() => {}); return r;
}
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url), akar = new URL(registration.scope);
  if (q.method !== 'GET') return;
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return e.respondWith(sekaliPakai(q, 'huruf', new Request(q.url, { mode: 'cors', credentials: 'omit' })));
  if (u.origin !== akar.origin) return;
  const j = u.pathname.startsWith(akar.pathname) ? u.pathname.slice(akar.pathname.length) : null;
  if (q.mode === 'navigate') { if (j === '' || j === 'index.html') e.respondWith(halaman(q)); return; }
  if (j && j.startsWith('baca/')) return e.respondWith(sekaliPakai(q, BACA));
  if (BERKAS.some(b => new URL(b, akar).pathname === u.pathname)) e.respondWith(berkas(q));
});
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
