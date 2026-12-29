/* Pekerja latar: menjalankan server Kode.gs yang sama langsung di HP.
   Layanan Google Apps Script ditiru dengan panggilan ke Google Sheets dan Google Drive memakai token pengguna. */
let SESI = {};
function minta_(cara, url, opsi, isi) {
  const q = [];
  Object.keys(opsi || {}).forEach(k => [].concat(opsi[k]).forEach(v => q.push(k + '=' + encodeURIComponent(v))));
  for (let ke = 0; ; ke++) {
    const x = new XMLHttpRequest();
    x.open(cara, url + (q.length ? '?' + q.join('&') : ''), false);
    x.setRequestHeader('Authorization', 'Bearer ' + SESI.token);
    if (isi) x.setRequestHeader('Content-Type', 'application/json');
    try { x.send(isi ? JSON.stringify(isi) : null); } catch (e) { throw new Error('SAMBUNGAN'); }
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
  Values: {
    batchGet: (id, o) => minta_('GET', SH + '/' + e_(id) + '/values:batchGet', o),
    batchUpdate: (d, id) => minta_('POST', SH + '/' + e_(id) + '/values:batchUpdate', {}, d),
    update: (d, id, r, o) => minta_('PUT', SH + '/' + e_(id) + '/values/' + e_(r), o, d),
    append: (d, id, r, o) => minta_('POST', SH + '/' + e_(id) + '/values/' + e_(r) + ':append', o, d)
  } } };
const Drive = {
  Files: { update: (d, id) => minta_('PATCH', DR + '/' + e_(id), {}, d) },
  Permissions: { create: (d, id, o) => minta_('POST', DR + '/' + e_(id) + '/permissions', o, d), remove: (id, p) => minta_('DELETE', DR + '/' + e_(id) + '/permissions/' + e_(p), {}) }
};
const Session = { getEffectiveUser: () => ({ getEmail: () => {
  if (!SESI.email) { SESI.email = minta_('GET', 'https://www.googleapis.com/drive/v3/about', { fields: 'user(emailAddress)' }).user.emailAddress; postMessage({ ingat: 'email', nilai: SESI.email });
    /* Akun berganti: spreadsheet milik akun sebelumnya tidak boleh dipakai. */
    if (SESI.lama && SESI.lama !== SESI.email) { SESI.buku = ''; postMessage({ ingat: 'buku', nilai: '' }); } }
  return SESI.email;
} }) };
const ScriptApp = { AuthMode: {}, AuthorizationStatus: { REQUIRED: 1 }, getAuthorizationInfo: () => ({ getAuthorizationStatus: () => 0 }), getOAuthToken: () => '' };
const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }), getUserLock: () => ({ waitLock() {}, releaseLock() {} }) };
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
importScripts('server.js?v=fc3b1918');
onmessage = e => {
  const { no, aksi, data, sesi } = e.data;
  SESI = sesi;
  const s = api(aksi, data);
  const habis = /"pesan":"[^"]*(SESI_HABIS|SAMBUNGAN)/.exec(s);
  postMessage(habis && s.startsWith('{"ok":false') ? { no, putus: habis[1] } : { no, jawab: s });
};
