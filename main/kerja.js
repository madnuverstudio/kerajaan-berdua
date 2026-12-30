/* Pekerja latar: menjalankan server Kode.gs yang sama langsung di HP.
   Layanan Google Apps Script ditiru dengan panggilan ke Google Sheets dan Google Drive memakai token pengguna. */
let SESI = {};
/* Giliran menulis: dalam = berapa lapis kunci, id = lembar kunci yang sedang dipegang, bekas = lembar yang gagal dihapus. */
const GILIRAN = { dalam: 0, id: 0, sejak: 0, lepas: false, bekas: new Set() };
function minta_(cara, url, opsi, isi, jenis) {
  const q = [];
  Object.keys(opsi || {}).forEach(k => [].concat(opsi[k]).forEach(v => q.push(k + '=' + encodeURIComponent(v))));
  /* Giliran yang terlalu lama bisa sudah diambil HP lain, jadi jangan menulis lagi. */
  if (GILIRAN.id && cara !== 'GET' && Date.now() - GILIRAN.sejak > 12000 && !GILIRAN.lepas) throw new Error('lock habis');
  for (let ke = 0; ; ke++) {
    const x = new XMLHttpRequest();
    x.open(cara, url + (q.length ? '?' + q.join('&') : ''), false);
    x.setRequestHeader('Authorization', 'Bearer ' + SESI.token);
    if (GILIRAN.id) x.timeout = 8000;
    if (isi) x.setRequestHeader('Content-Type', jenis || 'application/json');
    try { x.send(!isi ? null : jenis ? isi : JSON.stringify(isi)); } catch (e) { throw new Error('SAMBUNGAN'); }
    if (x.status >= 200 && x.status < 300) return x.responseText ? JSON.parse(x.responseText) : {};
    if (x.status === 401) throw new Error('SESI_HABIS');
    /* Hanya membaca yang aman diulang saat Google sibuk. */
    if (ke < 2 && cara === 'GET' && (x.status === 429 || x.status >= 500)) { const t = Date.now() + 700 * (ke + 1); while (Date.now() < t); continue; }
    let p = ''; try { p = JSON.parse(x.responseText).error.message; } catch (e) { /* bukan JSON */ }
    if (x.status === 404) p = 'Requested entity was not found.';
    if (x.status === 403 && /caller does not have permission|insufficient/i.test(p)) p = 'does not have permission';
    throw new Error(p || 'Google menjawab ' + x.status);
  }
}
const SH = 'https://sheets.googleapis.com/v4/spreadsheets', DR = 'https://www.googleapis.com/drive/v3/files';
const e_ = encodeURIComponent;
const Sheets = { Spreadsheets: {
  create: (d, o) => minta_('POST', SH, o, d),
  batchUpdate: (d, id) => minta_('POST', SH + '/' + e_(id) + ':batchUpdate', {}, d),
  lembar: id => minta_('GET', SH + '/' + e_(id), { fields: 'sheets.properties(sheetId,title)' }).sheets || [],
  Values: {
    batchGet: (id, o) => minta_('GET', SH + '/' + e_(id) + '/values:batchGet', o),
    batchUpdate: (d, id) => minta_('POST', SH + '/' + e_(id) + '/values:batchUpdate', {}, d),
    update: (d, id, r, o) => minta_('PUT', SH + '/' + e_(id) + '/values/' + e_(r), o, d),
    append: (d, id, r, o) => minta_('POST', SH + '/' + e_(id) + '/values/' + e_(r) + ':append', o, d)
  } } };
const Drive = {
  Files: { list: o => minta_('GET', DR, o),
    /* Berkas berisi gambar dikirim sekaligus dengan namanya dalam satu permintaan. */
    create: (d, foto) => {
      if (!foto) return minta_('POST', DR, { fields: 'id,appProperties' }, d);
      const b = 'kb' + Utilities.getUuid().replace(/-/g, ''), t = new TextEncoder();
      const isi = [t.encode(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(d)}\r\n--${b}\r\nContent-Type: ${d.mimeType}\r\n\r\n`), Uint8Array.from(atob(foto), c => c.charCodeAt(0)), t.encode(`\r\n--${b}--`)];
      return minta_('POST', 'https://www.googleapis.com/upload/drive/v3/files', { uploadType: 'multipart', fields: 'id' }, new Blob(isi), 'multipart/related; boundary=' + b);
    },
    update: (d, id) => minta_('PATCH', DR + '/' + e_(id), {}, d) },
  Permissions: { create: (d, id, o) => minta_('POST', DR + '/' + e_(id) + '/permissions', o, d), remove: (id, p) => minta_('DELETE', DR + '/' + e_(id) + '/permissions/' + e_(p), {}) }
};
const Session = { getEffectiveUser: () => ({ getEmail: () => {
  if (!SESI.email) { SESI.email = minta_('GET', 'https://www.googleapis.com/drive/v3/about', { fields: 'user(emailAddress)' }).user.emailAddress; postMessage({ ingat: 'email', nilai: SESI.email });
    /* Akun berganti: spreadsheet milik akun sebelumnya tidak boleh dipakai. */
    if (SESI.lama && SESI.lama !== SESI.email) { SESI.buku = ''; postMessage({ ingat: 'buku', nilai: '' }); } }
  return SESI.email;
} }) };
const ScriptApp = { AuthMode: {}, AuthorizationStatus: { REQUIRED: 1 }, getAuthorizationInfo: () => ({ getAuthorizationStatus: () => 0 }), getOAuthToken: () => '' };
/* Mengubah dan menghapus memakai nomor baris, jadi suami dan istri harus bergantian walau memakai HP berbeda.
   Kuncinya lembar tersembunyi "_kunci" di spreadsheet: Google menolak dua lembar bernama sama, jadi hanya satu HP yang berhasil membuatnya.
   Kalau HP pemegangnya mati di tengah jalan, lembar yang sama terlihat terus dan dihapus setelah 20 detik. */
function hapusKunci_(id) { Sheets.Spreadsheets.batchUpdate({ requests: [{ deleteSheet: { sheetId: id } }] }, SESI.buku); }
function ambilGiliran_(batas) {
  const mulai = Date.now(); let lama = 0, sejak = 0, aneh = 0;
  for (;;) {
    const id = 1e9 + Math.floor(Math.random() * 1e9), kirim = Date.now();
    GILIRAN.bekas.add(id);
    let galat; try {
      Sheets.Spreadsheets.batchUpdate({ requests: [{ addSheet: { properties: { sheetId: id, title: '_kunci', hidden: true, gridProperties: { rowCount: 1, columnCount: 1 } } } }] }, SESI.buku);
      GILIRAN.id = id; GILIRAN.sejak = kirim; return;
    } catch (e) { if (/SESI_HABIS|SAMBUNGAN/.test(e.message)) throw e; galat = e; GILIRAN.bekas.delete(id); }
    const k = Sheets.Spreadsheets.lembar(SESI.buku).map(s => s.properties).find(p => p.title === '_kunci');
    if (k) {
      if (k.sheetId !== lama) { lama = k.sheetId; sejak = Date.now(); }
      if (GILIRAN.bekas.has(lama) || Date.now() - sejak > 20000) { try { hapusKunci_(lama); } catch (e) { if (/SESI_HABIS|SAMBUNGAN/.test(e.message)) throw e; } GILIRAN.bekas.delete(lama); continue; }
    }
    /* Pesan Google bisa berbahasa lain, jadi yang dipercaya adalah ada tidaknya lembar kunci, bukan bunyi pesannya. */
    else if (!/already exists/i.test(galat.message) && ++aneh > 3) throw galat;
    if (Date.now() - mulai > batas) throw new Error('lock timeout');
    const t = Date.now() + 250 + Math.random() * 500; while (Date.now() < t);
  }
}
const kunciBuku = {
  waitLock() { if (!GILIRAN.dalam) ambilGiliran_(30000); GILIRAN.dalam++; },
  releaseLock() {
    if (--GILIRAN.dalam) return;
    /* Kalau gagal dihapus, lembarnya diingat dan dibersihkan pada giliran berikutnya. */
    GILIRAN.lepas = true;
    try { hapusKunci_(GILIRAN.id); GILIRAN.bekas.delete(GILIRAN.id); } catch (e) { /* dibersihkan nanti */ }
    GILIRAN.id = 0; GILIRAN.lepas = false;
  }
};
const LockService = { getScriptLock: () => kunciBuku, getUserLock: () => ({ waitLock() {}, releaseLock() {} }) };
const Utilities = { getUuid: () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('') };
/* HP baru belum tahu spreadsheet mana yang dipakai. Drive hanya menampilkan berkas yang dibuat atau dipilih lewat aplikasi ini. */
function cariBuku_() {
  const email = Session.getEffectiveUser().getEmail().toLowerCase();
  const f = minta_('GET', DR, { q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false", orderBy: 'modifiedTime desc', pageSize: 20, fields: 'files(id)' }).files || [];
  let cadangan = '';
  for (const b of f) {
    let p; try { p = JSON.parse(Sheets.Spreadsheets.Values.batchGet(b.id, { ranges: ['_app!A1'] }).valueRanges[0].values[0][0]); } catch (e) { if (/SESI_HABIS|SAMBUNGAN/.test(e.message)) throw e; continue; }
    const r = p && ['suami', 'istri'].find(k => p[k] && p[k].email === email);
    if (!r) continue;
    /* Kerajaan berdua didahulukan daripada catatan sendiri yang lebih lama. */
    if (p.suami.email && p.istri.email) return b.id;
    cadangan = cadangan || b.id;
  }
  return cadangan;
}
const PropertiesService = {
  getScriptProperties: () => ({ getProperty: k => k === 'TAUTAN' ? SESI.tautan : null }),
  getUserProperties: () => ({
    getProperty: () => { if (!SESI.buku) { SESI.buku = cariBuku_(); if (SESI.buku) postMessage({ ingat: 'buku', nilai: SESI.buku }); } return SESI.buku || null; },
    setProperty: (k, v) => { SESI.buku = v; postMessage({ ingat: 'buku', nilai: v }); }
  })
};
importScripts('server.js?v=e703a879');
onmessage = e => {
  const { no, aksi, data, sesi } = e.data;
  SESI = sesi;
  const s = api(aksi, data);
  const habis = /"pesan":"[^"]*(SESI_HABIS|SAMBUNGAN)/.exec(s);
  postMessage(habis && s.startsWith('{"ok":false') ? { no, putus: habis[1] } : { no, jawab: s });
};
