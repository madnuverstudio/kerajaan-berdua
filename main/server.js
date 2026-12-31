/**
 * Kerajaan Berdua, versi untuk banyak keluarga.
 *
 * Aplikasi berjalan sebagai akun Google yang membukanya. Tiap keluarga punya
 * satu spreadsheet di Google Drive milik pembuatnya. Izin yang dipakai hanya
 * drive.file, jadi aplikasi tidak bisa membuka berkas lain milik pengguna.
 *
 * Properti skrip (diisi di Setelan project):
 *   TAUTAN        alamat /exec aplikasi, untuk membuat tautan undangan
 *   KUNCI_PICKER  API key Google Picker
 *   NOMOR_PROYEK  nomor project Google Cloud
 */
const KOLOM = ['Tanggal', 'Siapa', 'Jenis', 'Kategori', 'Jumlah', 'Keterangan', 'Dicatat pada', 'ID'];
const JENIS = { masuk: 'Pemasukan', keluar: 'Pengeluaran', tabung: 'Menabung', ambil: 'Ambil tabungan', beri: 'Kasih uang' };
const TARGET_AWAL = [0, 500000, 2000000, 5000000, 15000000, 50000000, 150000000, 500000000];
const NAMA_LEVEL = ['Tenda Tambal', 'Gubuk Bambu', 'Pondok Kayu', 'Rumah Bata', 'Rumah Modern', 'Vila Tepi Kolam', 'Kastil Biru', 'Istana Emas'];
const KOLOM_HUTANG = ['Tanggal', 'Siapa', 'Kepada', 'Jumlah', 'Jatuh tempo', 'Keterangan', 'Sisa', 'ID'];
const ID_TAB = { Catatan: 101, Level: 102, Ringkasan: 103, _app: 104, Hutang: 105, Rencana: 106, Bukti: 107 };
/* Foto bukti pembayaran ada di Google Drive orang yang mengunggah. Tab ini mencatat fotonya milik catatan mana,
   dengan gambar kecil supaya pasangan bisa langsung melihatnya di aplikasi. */
const KOLOM_BUKTI = ['Diunggah pada', 'Siapa', 'Untuk', 'Keterangan', 'Jumlah', 'Foto', 'Berkas', 'ID', 'Gambar kecil'];
/* Batas belanja, tagihan rutin, target impian, dan aksesoris yang dipakai. Satu baris satu rencana. */
const KOLOM_RENCANA = ['Jenis', 'Nama', 'Untuk', 'Jumlah', 'Mulai atau target', 'Tanggal tiap bulan', 'Catatan', 'ID'];
const RENCANA = { batas: 'Batas belanja', tagihan: 'Tagihan rutin', target: 'Target impian', aksesoris: 'Aksesoris' };
const BATAS_AWAL = 2500000;
const JUMLAH_ASET = 4;
const HARI = 86400000;
const AWAL_SERIAL = 25569; // nomor hari 1 Januari 1970 di spreadsheet
const WIB = 7 * 3600000;

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('Index');
  const g = e && e.parameter && e.parameter.gabung;
  t.gabung = idSah_(g) ? g : '';
  return t.evaluate()
    .setTitle('Kerajaan Berdua')
    .setFaviconUrl('https://madnuverstudio.github.io/kerajaan-berdua/ikon-192.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

/** Gambar buatan Gemini ada di berkas Aset1 sampai Aset4. Suara dan gambar monster ada di berkas Suara. */
function awal_(gabung) {
  let s = '<script>const A={},GABUNG=' + JSON.stringify(gabung) + ';</' + 'script>';
  for (let i = 1; i <= JUMLAH_ASET; i++) s += HtmlService.createHtmlOutputFromFile('Aset' + i).getContent();
  return s + HtmlService.createHtmlOutputFromFile('Suara').getContent();
}

function idSah_(id) { return /^[\w-]{20,100}$/.test(String(id || '')); }

/** Satu pintu untuk semua permintaan dari layar. Selalu mengembalikan teks JSON. */
function api(aksi, data) {
  try {
    data = data || {};
    const izin = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
    /* Pengguna bisa melewatkan kotak centang di layar izin Google. */
    if (izin.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) return ok_({ status: 'izin', url: izin.getAuthorizationUrl() });
    const email = emailSaya_();
    if (aksi === 'gabung') return ok_(gabung_(email, data));
    if (aksi === 'kunci') return ok_(kunciPicker_());
    const id = bukuSaya_();
    if (!id) return ok_(aksi === 'siapkan' ? siapkan_(email, data) : { status: 'perluSetup', email: email });
    let isi;
    try { isi = baca_(id); } catch (x) {
      if (!takAda_(x)) throw x;
      return ok_(aksi === 'siapkan' ? siapkan_(email, data) : { status: 'hilang', email: email });
    }
    const peran = peranDari_(isi.app, email);
    if (!peran) return ok_({ status: 'ditolak', email: email });
    const k = { id: id, isi: isi, peran: peran, email: email };
    if (aksi === 'muat' || aksi === 'siapkan') return ok_(muat_(k));
    const kerja = (/^htg-/.test(data.id || '') ? { tambah: tambahHutang_, ubah: ubahHutang_, hapus: hapusHutang_ }
      : /^rcn-/.test(data.id || '') ? { tambah: tambahRencana_, ubah: ubahRencana_, hapus: hapusRencana_ }
      : { tambah: tambah_, ubah: ubah_, hapus: hapus_, atur: atur_, bukti: bukti_, lihatBukti: lihatBukti_, hapusBukti: hapusBukti_ })[aksi];
    if (!kerja) throw new Error('Permintaan tidak dikenal.');
    return ok_(kerja(k, data));
  } catch (e) {
    return JSON.stringify({ ok: false, pesan: pesan_(e) });
  }
}

function ok_(isi) { return JSON.stringify({ ok: true, isi: isi }); }

function takAda_(e) {
  return /not found|does not have permission|PERMISSION_DENIED|has not granted/i.test(String(e && e.message || e));
}

function pesan_(e) {
  const s = String(e && e.message || e);
  if (/storage quota|storageQuota/i.test(s)) return 'Google Drive kamu penuh, jadi foto bukti belum bisa disimpan.';
  if (/Unable to parse range/i.test(s)) return 'Nama tab di spreadsheet berubah. Kembalikan nama tab Catatan, Hutang, Rencana, Bukti, Level, dan Ringkasan.';
  if (/quota|rate limit/i.test(s)) return 'Google sedang ramai. Coba lagi sebentar.';
  if (/lock/i.test(s)) return 'Pasangan kamu sedang menyimpan. Coba lagi sebentar.';
  return s;
}

/* ---------- Akun ---------- */

function emailSaya_() {
  const e = Session.getEffectiveUser().getEmail();
  if (!e) throw new Error('Akun Google tidak terbaca. Masuk ke akun Google lalu buka lagi.');
  return e.toLowerCase();
}

function properti_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function bukuSaya_() { return PropertiesService.getUserProperties().getProperty('buku'); }
function ingatBuku_(id) { PropertiesService.getUserProperties().setProperty('buku', id); }

/** Paling banyak dua akun: suami dan istri. */
function peranDari_(p, email) {
  if (p.suami.email === email) return 'suami';
  if (p.istri.email === email) return 'istri';
  return '';
}

function lawan_(peran) { return peran === 'suami' ? 'istri' : 'suami'; }
function sebutan_(peran) { return peran === 'suami' ? 'Suami' : 'Istri'; }
function nama_(n, cadangan) { return String(n || '').trim().slice(0, 24) || cadangan; }

function cekEmail_(e, saya) {
  e = String(e || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Alamat email pasangan belum benar.');
  if (e === saya) throw new Error('Email pasangan harus berbeda dari email kamu.');
  return e;
}

function kunci_(kunci, f) {
  kunci.waitLock(20000);
  try { return f(); } finally { kunci.releaseLock(); }
}

function siapkan_(email, d) {
  const saya = d.peran === 'istri' ? 'istri' : 'suami', dia = lawan_(saya);
  const pasangan = d.emailPasangan ? cekEmail_(d.emailPasangan, email) : '';
  return kunci_(LockService.getUserLock(), function () {
    /* Ketukan kedua tidak boleh membuat spreadsheet kedua. */
    const ada = bukuSaya_();
    if (ada) {
      try { const isi = baca_(ada); return muat_({ id: ada, isi: isi, peran: peranDari_(isi.app, email) || saya, email: email }); }
      catch (e) { if (!takAda_(e)) throw e; }
    }
    const p = { utama: saya, pemilik: email };
    p[saya] = { email: email, nama: nama_(d.namaSaya, sebutan_(saya)) };
    p[dia] = { email: '', nama: nama_(d.namaPasangan, sebutan_(dia)) };
    const id = buatBuku_(p);
    ingatBuku_(id);
    let peringatan = '';
    if (pasangan) {
      try { undang_(id, p, dia, pasangan); simpanApp_(id, p); }
      catch (e) { peringatan = pesan_(e); }
    }
    const h = muat_({ id: id, isi: baca_(id), peran: saya, email: email });
    if (peringatan) h.peringatan = peringatan;
    return h;
  });
}

/** Memberi akses ke spreadsheet keluarga ini saja, hanya untuk satu email. */
function undang_(id, p, dia, email) {
  let izin;
  try {
    izin = Drive.Permissions.create({ type: 'user', role: 'writer', emailAddress: email }, id, { sendNotificationEmail: false, fields: 'id' });
  } catch (e) {
    throw new Error('Pasangan belum bisa diundang. Pastikan emailnya akun Google yang aktif.');
  }
  const lama = p[dia].izin;
  if (lama && lama !== izin.id) try { Drive.Permissions.remove(id, lama); } catch (e) { if (!takAda_(e)) throw e; }
  p[dia].email = email;
  p[dia].izin = izin.id;
  p[dia].masuk = false;
}

function gabung_(email, d) {
  if (!idSah_(d.id)) throw new Error('Tautan undangan tidak lengkap. Minta pasangan mengirim ulang.');
  let isi;
  try { isi = baca_(d.id); } catch (e) {
    if (!takAda_(e)) throw e;
    /* Google baru memberi akses setelah pengguna memilih berkasnya sendiri. */
    return { status: 'perluPilih', email: email };
  }
  const peran = peranDari_(isi.app, email);
  if (!peran) return { status: 'ditolak', email: email };
  const lama = bukuSaya_();
  if (lama && lama !== d.id && !d.ganti) return { status: 'sudahPunya', email: email };
  ingatBuku_(d.id);
  if (!isi.app[peran].masuk && isi.app.pemilik !== email) {
    kunci_(LockService.getScriptLock(), function () {
      isi = baca_(d.id);
      isi.app[peran].masuk = true;
      simpanApp_(d.id, isi.app);
    });
  }
  return muat_({ id: d.id, isi: isi, peran: peran, email: email });
}

function kunciPicker_() {
  const k = properti_('KUNCI_PICKER'), n = properti_('NOMOR_PROYEK');
  if (!k || !n) throw new Error('Undangan pasangan belum diaktifkan oleh pembuat aplikasi.');
  return { token: ScriptApp.getOAuthToken(), kunci: k, proyek: n };
}

function atur_(k, d) {
  const h = kunci_(LockService.getScriptLock(), function () {
    const p = baca_(k.id).app, dia = lawan_(k.peran);
    ['suami', 'istri'].forEach(function (r) { if (d[r]) p[r].nama = nama_(d[r], p[r].nama); });
    if (d.emailPasangan) {
      if (p.pemilik !== k.email) throw new Error('Hanya pemilik spreadsheet yang bisa mengganti akun pasangan.');
      const baru = cekEmail_(d.emailPasangan, k.email);
      if (baru !== p[dia].email) undang_(k.id, p, dia, baru);
    }
    simpanApp_(k.id, p);
    k.isi.app = p;
    return muat_({ id: k.id, isi: baca_(k.id), peran: k.peran, email: k.email });
  });
  /* Folder foto mengikuti pasangan yang baru. Kalau gagal, dicoba lagi saat foto berikutnya diunggah. */
  if (d.emailPasangan) try { folderBukti_(k, false); } catch (e) { /* pengaturan sudah tersimpan */ }
  return h;
}

/* ---------- Spreadsheet ---------- */

function baca_(id) {
  /* Spreadsheet dari versi lama belum punya tab Hutang, Rencana, atau Bukti. */
  for (let sisa = 3; ; sisa--) {
    try { return bacaTab_(id); } catch (e) {
      const m = /Unable to parse range: '?(Hutang|Rencana|Bukti)/i.exec(String(e && e.message || e));
      if (!m || !sisa) throw e;
      try { ({ hutang: siapkanHutang_, rencana: siapkanRencana_, bukti: siapkanBukti_ })[m[1].toLowerCase()](id); } catch (x) { /* Mungkin pasangan baru saja membuatnya. Kalau tidak, pembacaan berikutnya gagal lagi. */ if (/SESI_HABIS|SAMBUNGAN/.test(String(x && x.message || x))) throw x; }
    }
  }
}

function bacaTab_(id) {
  const v = Sheets.Spreadsheets.Values.batchGet(id, {
    ranges: ['Catatan!A2:H', 'Level!C2:C9', '_app!A1', 'Hutang!A2:H', 'Rencana!A2:H', 'Bukti!A2:H'],
    valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
  }).valueRanges.map(function (r) { return r.values || []; });
  let app;
  try { app = JSON.parse(v[2][0][0]); } catch (e) { /* diperiksa di bawah */ }
  if (!app || !app.suami || !app.istri) throw new Error('Spreadsheet ini bukan buatan Kerajaan Berdua, atau tab _app terhapus.');
  return { baris: v[0], target: v[1], app: app, hutang: v[3], rencana: v[4], bukti: v[5] };
}

function tulis_(id, rentang, nilai) {
  Sheets.Spreadsheets.Values.update({ values: nilai }, id, rentang, { valueInputOption: 'RAW' });
}

function simpanApp_(id, p) { tulis_(id, '_app!A1', [[JSON.stringify(p)]]); }

function buatBuku_(p) {
  const b = Sheets.Spreadsheets.create({
    properties: { title: 'Kerajaan Berdua: catatan keuangan', locale: 'in_ID', timeZone: 'Asia/Jakarta' },
    sheets: [
      { properties: { sheetId: ID_TAB.Catatan, title: 'Catatan', gridProperties: { rowCount: 1000, columnCount: 8, frozenRowCount: 1 } } },
      { properties: { sheetId: ID_TAB.Level, title: 'Level', gridProperties: { rowCount: 9, columnCount: 3, frozenRowCount: 1 } } },
      { properties: { sheetId: ID_TAB.Ringkasan, title: 'Ringkasan', gridProperties: { rowCount: 18, columnCount: 5 } } },
      { properties: { sheetId: ID_TAB._app, title: '_app', hidden: true, gridProperties: { rowCount: 1, columnCount: 1 } } }
    ]
  }, { fields: 'spreadsheetId' });
  const id = b.spreadsheetId;
  try {
    Sheets.Spreadsheets.Values.batchUpdate({
      valueInputOption: 'RAW',
      data: [
        { range: 'Catatan!A1:H1', values: [KOLOM] },
        { range: 'Level!A1:C9', values: [['Level', 'Nama', 'Tabungan minimal']].concat(TARGET_AWAL.map(function (t, i) { return [i + 1, NAMA_LEVEL[i], t]; })) },
        { range: '_app!A1', values: [[JSON.stringify(p)]] }
      ]
    }, id);
    Sheets.Spreadsheets.Values.update({ values: isiRingkasan_() }, id, 'Ringkasan!A1:E18', { valueInputOption: 'USER_ENTERED' });
    Sheets.Spreadsheets.batchUpdate({ requests: rupa_() }, id);
    siapkanHutang_(id);
    siapkanRencana_(id);
    siapkanBukti_(id);
  } catch (e) {
    try { Drive.Files.update({ trashed: true }, id); } catch (x) { /* biarkan, kesalahan asli lebih penting */ }
    throw e;
  }
  return id;
}

/** Membuat tab Hutang dan menambah baris "Sisa hutang" di Ringkasan kalau tempatnya masih kosong. */
function siapkanHutang_(id) {
  Sheets.Spreadsheets.batchUpdate({ requests: [
    { addSheet: { properties: { sheetId: ID_TAB.Hutang, title: 'Hutang', index: 1, gridProperties: { rowCount: 1000, columnCount: 8, frozenRowCount: 1 } } } }
  ].concat(rupa_(true)) }, id);
  tulis_(id, 'Hutang!A1:H1', [KOLOM_HUTANG]);
  try {
    if (!Sheets.Spreadsheets.Values.batchGet(id, { ranges: ['Ringkasan!A5:B5'] }).valueRanges[0].values) {
      rumus_(id, 'Ringkasan!A5:B5', [['Sisa hutang', '=SUM(Hutang!G2:G)']]);
    }
  } catch (e) { /* tab Ringkasan boleh diubah atau dihapus pemiliknya */ }
}

/** Membuat tab Rencana dengan satu batas belanja awal yang bisa diubah dari aplikasi. */
function siapkanRencana_(id) {
  Sheets.Spreadsheets.batchUpdate({ requests: [
    { addSheet: { properties: { sheetId: ID_TAB.Rencana, title: 'Rencana', index: 2, gridProperties: { rowCount: 500, columnCount: 8, frozenRowCount: 1 } } } }
  ].concat(rupa_('Rencana')) }, id);
  tulis_(id, 'Rencana!A1:H2', [KOLOM_RENCANA, [RENCANA.batas, 'Makan dan Dapur', 'Makan, Dapur', BATAS_AWAL, '', '', '', 'rcn-batas-awal']]);
}

function siapkanBukti_(id) {
  Sheets.Spreadsheets.batchUpdate({ requests: [
    { addSheet: { properties: { sheetId: ID_TAB.Bukti, title: 'Bukti', index: 3, gridProperties: { rowCount: 1000, columnCount: 9, frozenRowCount: 1 } } } }
  ].concat(rupa_('Bukti')) }, id);
  tulis_(id, 'Bukti!A1:I1', [KOLOM_BUKTI]);
}

function rumus_(id, rentang, nilai) {
  Sheets.Spreadsheets.Values.update({ values: nilai }, id, rentang, { valueInputOption: 'USER_ENTERED' });
}

/** Sisa hutang dihitung dari pembayaran di tab Catatan, yang ID-nya memuat kode hutang ini. */
function rumusSisa_(y) {
  return '=MAX(0;D' + y + '-SUMIF(Catatan!H:H;"byr-"&MID(H' + y + ';5;40)&"-*";Catatan!E:E))';
}

/** Pemisah ";" dipakai karena spreadsheet berlokal Indonesia menolak ",". */
function isiRingkasan_() {
  function jumlah(j) { return 'SUMIF(Catatan!C:C;"' + j + '";Catatan!E:E)'; }
  const kosong = ['', '', '', '', ''];
  const isi = [
    ['Ringkasan keuangan', '', '', '', ''], kosong,
    ['Total tabungan', '=' + jumlah('Menabung') + '-' + jumlah('Ambil tabungan'), '', '', ''],
    ['Saldo dompet', '=' + jumlah('Pemasukan') + '-' + jumlah('Pengeluaran') + '-B3', '', '', ''],
    kosong, ['Bulan', 'Pemasukan', 'Pengeluaran', 'Menabung', 'Ambil tabungan']
  ];
  for (let i = 0; i < 12; i++) {
    const y = 7 + i;
    isi.push(['=EDATE(DATE(YEAR(TODAY());MONTH(TODAY());1);-' + i + ')'].concat(['B', 'C', 'D', 'E'].map(function (k) {
      return '=SUMIFS(Catatan!$E:$E;Catatan!$C:$C;' + k + '$6;Catatan!$A:$A;">="&$A' + y + ';Catatan!$A:$A;"<"&EDATE($A' + y + ';1))';
    })));
  }
  return isi;
}

function rupa_(tab) {
  function kotak(tab, y1, y2, x1, x2) {
    const r = { sheetId: ID_TAB[tab], startRowIndex: y1, startColumnIndex: x1, endColumnIndex: x2 };
    if (y2) r.endRowIndex = y2;
    return r;
  }
  function kepala(tab, y, x2) {
    return { repeatCell: { range: kotak(tab, y, y + 1, 0, x2), fields: 'userEnteredFormat(backgroundColor,textFormat)', cell: { userEnteredFormat: {
      backgroundColor: { red: 0.353, green: 0.208, blue: 0.098 }, textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } } } } } };
  }
  function angka(rentang, jenis, pola) {
    return { repeatCell: { range: rentang, fields: 'userEnteredFormat.numberFormat', cell: { userEnteredFormat: { numberFormat: { type: jenis, pattern: pola } } } } };
  }
  function lebar(tab, x, px, sembunyi) {
    return { updateDimensionProperties: { range: { sheetId: ID_TAB[tab], dimension: 'COLUMNS', startIndex: x, endIndex: x + 1 },
      properties: sembunyi ? { hiddenByUser: true } : { pixelSize: px }, fields: sembunyi ? 'hiddenByUser' : 'pixelSize' } };
  }
  if (tab === 'Rencana') return [
    kepala('Rencana', 0, 8),
    angka(kotak('Rencana', 1, 0, 3, 4), 'NUMBER', '#,##0'), angka(kotak('Rencana', 1, 0, 4, 5), 'DATE', 'dd/mm/yyyy'),
    lebar('Rencana', 0, 130), lebar('Rencana', 1, 200), lebar('Rencana', 2, 180), lebar('Rencana', 4, 140), lebar('Rencana', 5, 150), lebar('Rencana', 7, 0, true)
  ];
  if (tab === 'Bukti') return [
    kepala('Bukti', 0, 9),
    angka(kotak('Bukti', 1, 0, 0, 1), 'DATE_TIME', 'dd/mm/yyyy hh:mm'), angka(kotak('Bukti', 1, 0, 4, 5), 'NUMBER', '#,##0'),
    lebar('Bukti', 0, 140), lebar('Bukti', 2, 130), lebar('Bukti', 3, 200), lebar('Bukti', 5, 320), lebar('Bukti', 6, 0, true), lebar('Bukti', 7, 0, true), lebar('Bukti', 8, 0, true)
  ];
  if (tab) return [
    kepala('Hutang', 0, 8),
    angka(kotak('Hutang', 1, 0, 0, 1), 'DATE', 'dd/mm/yyyy'), angka(kotak('Hutang', 1, 0, 4, 5), 'DATE', 'dd/mm/yyyy'),
    angka(kotak('Hutang', 1, 0, 3, 4), 'NUMBER', '#,##0'), angka(kotak('Hutang', 1, 0, 6, 7), 'NUMBER', '#,##0'),
    lebar('Hutang', 2, 180), lebar('Hutang', 5, 240), lebar('Hutang', 7, 0, true)
  ];
  return [
    kepala('Catatan', 0, 8), kepala('Level', 0, 3), kepala('Ringkasan', 5, 5),
    angka(kotak('Catatan', 1, 0, 0, 1), 'DATE', 'dd/mm/yyyy'),
    angka(kotak('Catatan', 1, 0, 4, 5), 'NUMBER', '#,##0'),
    angka(kotak('Catatan', 1, 0, 6, 7), 'DATE_TIME', 'dd/mm/yyyy hh:mm'),
    angka(kotak('Level', 1, 9, 2, 3), 'NUMBER', '#,##0'),
    angka(kotak('Ringkasan', 6, 18, 0, 1), 'DATE', 'mmm yyyy'),
    angka(kotak('Ringkasan', 2, 18, 1, 5), 'NUMBER', '#,##0'),
    { repeatCell: { range: kotak('Ringkasan', 0, 1, 0, 1), fields: 'userEnteredFormat.textFormat', cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 16 } } } } },
    lebar('Catatan', 5, 240), lebar('Ringkasan', 0, 170), lebar('Level', 1, 150), lebar('Level', 2, 140), lebar('Catatan', 7, 0, true)
  ];
}

function baris_(d, siapa, dicatat) {
  if (!JENIS[d.jenis]) throw new Error('Jenis catatan tidak dikenal.');
  const jumlah = Math.round(Number(d.jumlah));
  if (!(jumlah > 0 && jumlah <= 1e12)) throw new Error('Jumlah harus lebih dari nol.');
  const hari = serial_(d.tanggal);
  if (!/^[\w-]{6,40}$/.test(d.id || '')) throw new Error('ID catatan tidak sah.');
  /* Nilai ditulis RAW, jadi teks yang diawali "=" tidak dijalankan sebagai rumus. */
  return [hari, siapa, JENIS[d.jenis],
    teks_(d.kategori, 30), jumlah, teks_(d.ket, 120), dicatat || (Date.now() + WIB) / HARI + AWAL_SERIAL, d.id];
}

/** Tanggal "2026-12-28" menjadi nomor tanggal spreadsheet. */
function serial_(s) {
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!t) throw new Error('Tanggal belum benar.');
  return Date.UTC(+t[1], +t[2] - 1, +t[3]) / HARI + AWAL_SERIAL;
}

function tanggal_(n) { return new Date((Math.floor(n) - AWAL_SERIAL) * HARI).toISOString().slice(0, 10); }

function teks_(s, n) { return String(s == null ? '' : s).trim().slice(0, n); }

/** Isi kolom Siapa. Dalam mode sendiri dipakai "Saya". */
function labelSiapa_(p, peran) { return p.suami.email && p.istri.email ? sebutan_(peran) : 'Saya'; }

/** Pemilik hutang boleh dipilih, termasuk milik berdua. Tanpa pilihan yang sah dipakai label bawaan. */
function labelHutang_(p, siapa, bawaan) {
  const pilihan = { suami: 'Suami', istri: 'Istri', berdua: 'Berdua' };
  return p.suami.email && p.istri.email && Object.prototype.hasOwnProperty.call(pilihan, siapa || '') ? pilihan[siapa] : bawaan;
}

function peranBaris_(teks, p) {
  const t = String(teks).trim().toLowerCase();
  return t === 'istri' || t === 'suami' ? t : p.utama;
}

/** Nomor baris di spreadsheet, atau 0. */
function cariBaris_(baris, id) {
  for (let i = baris.length - 1; i >= 0; i--) if (baris[i][7] === id) return i + 2;
  return 0;
}

function tambah_(k, d) {
  const b = baris_(d, labelSiapa_(k.isi.app, k.peran));
  /* Pembayaran tagihan memakai ID yang sama di kedua HP, jadi harus bergantian. Catatan lain selalu punya ID sendiri. */
  const bersama = /^(tgb|byr)-/.test(d.id);
  return kunci_(bersama ? LockService.getScriptLock() : LockService.getUserLock(), function () {
    if (!cariBaris_(baca_(k.id).baris, d.id)) {
      Sheets.Spreadsheets.Values.append({ values: [b] }, k.id, 'Catatan!A1:H1', { valueInputOption: 'RAW', insertDataOption: 'OVERWRITE' });
    }
    return { id: d.id };
  });
}

/* Ubah dan hapus memakai nomor baris, jadi suami dan istri tidak boleh berjalan bersamaan. */
function ubah_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    const baris = baca_(k.id).baris, y = cariBaris_(baris, d.id);
    if (!y) throw new Error('Catatan ini sudah dihapus.');
    const lama = baris[y - 2];
    tulis_(k.id, 'Catatan!A' + y + ':H' + y, [baris_(d, lama[1], lama[6])]);
    return { id: d.id };
  });
}

function hapus_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    const isi = baca_(k.id);
    hapusBaris_(k.id, 'Catatan', cariBaris_(isi.baris, d.id));
    lepasBukti_(k.id, isi.bukti, d.id);
    return { id: d.id };
  });
}

/* ---------- Foto bukti pembayaran ---------- */

/** Folder foto di Drive pengunggah, dibagikan hanya untuk dilihat ke pasangan yang terdaftar sekarang. */
function folderBukti_(k, buat) {
  const cari = "mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='kerajaan' and value='" + k.id + "' }";
  let f = (Drive.Files.list({ q: cari, fields: 'files(id,appProperties)', orderBy: 'createdTime' }).files || [])[0];
  if (!f) {
    if (!buat) return '';
    f = Drive.Files.create({ name: 'Kerajaan Berdua: bukti pembayaran', mimeType: 'application/vnd.google-apps.folder', appProperties: { kerajaan: k.id } });
  }
  const ap = f.appProperties || {}, dia = k.isi.app[lawan_(k.peran)].email || '';
  if ((ap.untuk || '') !== dia) {
    try {
      const izin = dia ? Drive.Permissions.create({ type: 'user', role: 'reader', emailAddress: dia }, f.id, { sendNotificationEmail: false, fields: 'id' }).id : '';
      if (ap.izin && ap.izin !== izin) try { Drive.Permissions.remove(f.id, ap.izin); } catch (e) { if (!takAda_(e)) throw e; }
      Drive.Files.update({ appProperties: { untuk: dia, izin: izin } }, f.id);
    } catch (e) { if (/SESI_HABIS|SAMBUNGAN/.test(String(e && e.message || e))) throw e; /* fotonya tetap tersimpan */ }
  }
  return f.id;
}

function buangBerkas_(id) {
  /* Foto milik pasangan ada di Drive-nya sendiri, jadi hanya dia yang bisa membuangnya. */
  if (id) try { Drive.Files.update({ trashed: true }, id); } catch (e) { if (/SESI_HABIS|SAMBUNGAN/.test(String(e && e.message || e))) throw e; }
}

function lepasBukti_(id, bukti, tx) {
  const y = cariBaris_(bukti, tx);
  if (!y) return;
  hapusBaris_(id, 'Bukti', y);
  buangBerkas_(bukti[y - 2][6]);
}

function bukti_(k, d) {
  const gambar = /^\/9j\/[A-Za-z0-9+\/]+=*$/, nama = 'bukti-' + d.kode + '.jpg';
  if (!/^[a-z0-9]{8,40}$/.test(d.kode || '') || !gambar.test(d.foto || '') || !gambar.test(d.kecil || '') || d.kecil.length > 45000 || d.foto.length > 8e6) throw new Error('Foto bukti tidak terbaca. Pilih fotonya lagi.');
  if (!cariBaris_(k.isi.baris, d.id)) throw new Error('Catatan ini sudah dihapus.');
  /* Kalau pengiriman sebelumnya terputus di tengah, fotonya mungkin sudah ada di Drive. */
  let berkas = (Drive.Files.list({ q: "name='" + nama + "' and trashed=false", fields: 'files(id)' }).files || [])[0];
  if (!berkas) berkas = Drive.Files.create({ name: nama, mimeType: 'image/jpeg', parents: [folderBukti_(k, true)] }, d.foto);
  return kunci_(LockService.getScriptLock(), function () {
    const isi = baca_(k.id);
    if (!cariBaris_(isi.baris, d.id)) { buangBerkas_(berkas.id); throw new Error('Catatan ini sudah dihapus.'); }
    const ada = cariBaris_(isi.bukti, d.id), y = ada || isi.bukti.length + 2;
    function dari(kolom) { return '=IFERROR(INDEX(Catatan!' + kolom + ':' + kolom + ';MATCH(H' + y + ';Catatan!H:H;0));"")'; }
    tulis_(k.id, 'Bukti!G' + y + ':I' + y, [[berkas.id, d.id, d.kecil]]);
    rumus_(k.id, 'Bukti!A' + y + ':F' + y, [[(Date.now() + WIB) / HARI + AWAL_SERIAL, labelSiapa_(isi.app, k.peran), dari('D'), dari('F'), dari('E'), 'https://drive.google.com/file/d/' + berkas.id + '/view']]);
    if (ada && isi.bukti[ada - 2][6] !== berkas.id) buangBerkas_(isi.bukti[ada - 2][6]);
    return { id: d.id, berkas: berkas.id };
  });
}

function lihatBukti_(k, d) {
  const y = cariBaris_(k.isi.bukti, d.id);
  if (!y) return { kecil: '' };
  const r = Sheets.Spreadsheets.Values.batchGet(k.id, { ranges: ['Bukti!G' + y + ':I' + y] }).valueRanges[0].values || [[]];
  /* Baris bisa bergeser kalau pasangan baru saja menghapus foto lain. */
  return { kecil: r[0][1] === d.id && /^[A-Za-z0-9+\/=]+$/.test(r[0][2] || '') ? r[0][2] : '' };
}

function hapusBukti_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    lepasBukti_(k.id, baca_(k.id).bukti, d.id);
    return { id: d.id };
  });
}

/* ---------- Hutang ---------- */

function barisHutang_(d, siapa) {
  const jumlah = Math.round(Number(d.jumlah)), kepada = teks_(d.kategori, 30);
  if (!(jumlah > 0 && jumlah <= 1e12)) throw new Error('Jumlah harus lebih dari nol.');
  if (!kepada) throw new Error('Isi hutangnya ke siapa atau untuk apa.');
  if (!/^htg-[\w-]{6,24}$/.test(d.id || '')) throw new Error('ID hutang tidak sah.');
  return [serial_(d.tanggal), siapa, kepada, jumlah, d.tempo ? serial_(d.tempo) : '', teks_(d.ket, 120)];
}

function tambahHutang_(k, d) {
  const b = barisHutang_(d, labelHutang_(k.isi.app, d.siapa, labelSiapa_(k.isi.app, k.peran)));
  return kunci_(LockService.getScriptLock(), function () {
    const h = baca_(k.id).hutang;
    if (!cariBaris_(h, d.id)) {
      const y = h.length + 2;
      tulis_(k.id, 'Hutang!A' + y + ':H' + y, [b.concat(['', d.id])]);
      rumus_(k.id, 'Hutang!G' + y, [[rumusSisa_(y)]]);
    }
    return { id: d.id };
  });
}

function ubahHutang_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    const h = baca_(k.id).hutang, y = cariBaris_(h, d.id);
    if (!y) throw new Error('Hutang ini sudah dihapus.');
    tulis_(k.id, 'Hutang!A' + y + ':F' + y, [barisHutang_(d, labelHutang_(k.isi.app, d.siapa, h[y - 2][1]))]);
    return { id: d.id };
  });
}

function hapusHutang_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    hapusBaris_(k.id, 'Hutang', cariBaris_(baca_(k.id).hutang, d.id));
    return { id: d.id };
  });
}

/* ---------- Rencana ---------- */

function barisRencana_(d) {
  if (!Object.prototype.hasOwnProperty.call(RENCANA, d.jenis || '')) throw new Error('Jenis rencana tidak dikenal.');
  const nama = teks_(d.nama, 60), jumlah = Math.round(Number(d.jumlah) || 0), hari = Math.round(Number(d.hari) || 0);
  if (!nama) throw new Error('Isi namanya dulu.');
  if (d.jenis !== 'aksesoris' && !(jumlah > 0 && jumlah <= 1e12)) throw new Error('Jumlah harus lebih dari nol.');
  if (d.jenis === 'tagihan' && !(hari >= 1 && hari <= 31 && d.tanggal)) throw new Error('Tanggal tagihan belum benar.');
  if (!/^rcn-[\w-]{4,36}$/.test(d.id || '')) throw new Error('ID rencana tidak sah.');
  return [RENCANA[d.jenis], nama, teks_(d.kategori, 200), jumlah || '', d.tanggal ? serial_(d.tanggal) : '', d.jenis === 'tagihan' ? hari : '', teks_(d.ket, 120), d.id];
}

function tambahRencana_(k, d) {
  const b = barisRencana_(d);
  return kunci_(LockService.getScriptLock(), function () {
    const h = baca_(k.id).rencana;
    if (!cariBaris_(h, d.id)) tulis_(k.id, 'Rencana!A' + (h.length + 2) + ':H' + (h.length + 2), [b]);
    return { id: d.id };
  });
}

function ubahRencana_(k, d) {
  const b = barisRencana_(d);
  return kunci_(LockService.getScriptLock(), function () {
    const y = cariBaris_(baca_(k.id).rencana, d.id);
    if (!y) throw new Error('Rencana ini sudah dihapus.');
    tulis_(k.id, 'Rencana!A' + y + ':H' + y, [b]);
    return { id: d.id };
  });
}

function hapusRencana_(k, d) {
  return kunci_(LockService.getScriptLock(), function () {
    hapusBaris_(k.id, 'Rencana', cariBaris_(baca_(k.id).rencana, d.id));
    return { id: d.id };
  });
}

function hapusBaris_(id, tab, y) {
  if (y) {
    Sheets.Spreadsheets.batchUpdate({ requests: [{ deleteDimension: {
      range: { sheetId: ID_TAB[tab], dimension: 'ROWS', startIndex: y - 1, endIndex: y } } }] }, id);
  }
}

function muat_(k) {
  const p = k.isi.app, balik = {}, tx = [], idBaru = [], rumusBaru = [], foto = {};
  k.isi.bukti.forEach(function (r) { if (r[7] && /^[\w-]{8,100}$/.test(r[6] || '')) foto[r[7]] = r[6]; });
  Object.keys(JENIS).forEach(function (j) { balik[JENIS[j].toLowerCase()] = j; });
  k.isi.baris.forEach(function (r, i) {
    const jenis = balik[String(r[2] || '').trim().toLowerCase()], jumlah = Number(r[4]);
    if (!jenis || !(jumlah > 0) || typeof r[0] !== 'number') return;
    /* Baris yang diketik langsung di spreadsheet belum punya ID. */
    if (!r[7]) { r[7] = Utilities.getUuid(); idBaru.push({ range: 'Catatan!H' + (i + 2), values: [[r[7]]] }); }
    tx.push({
      id: String(r[7]), tanggal: tanggal_(r[0]),
      siapa: peranBaris_(r[1], p), jenis: jenis, kategori: String(r[3] || ''), jumlah: jumlah, ket: String(r[5] || ''),
      pada: typeof r[6] === 'number' ? Math.round((r[6] - AWAL_SERIAL) * HARI - WIB) : 0
    });
    if (foto[r[7]]) tx[tx.length - 1].bukti = foto[r[7]];
  });
  k.isi.hutang.forEach(function (r, i) {
    const jumlah = Number(r[3]), y = i + 2;
    if (!String(r[2] || '').trim() || !(jumlah > 0) || typeof r[0] !== 'number') return;
    if (!/^htg-/.test(r[7] || '')) {
      r[7] = 'htg-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
      idBaru.push({ range: 'Hutang!H' + y, values: [[r[7]]] });
      rumusBaru.push(y);
    }
    tx.push({
      id: r[7], tanggal: tanggal_(r[0]),
      siapa: String(r[1]).trim().toLowerCase() === 'berdua' ? 'berdua' : peranBaris_(r[1], p), jenis: 'hutang', kategori: String(r[2]),
      jumlah: jumlah, tempo: typeof r[4] === 'number' ? tanggal_(r[4]) : '', ket: String(r[5] || ''), pada: 0
    });
  });
  const balikR = {}, rencana = [];
  Object.keys(RENCANA).forEach(function (j) { balikR[RENCANA[j].toLowerCase()] = j; });
  k.isi.rencana.forEach(function (r, i) {
    const jenis = balikR[String(r[0] || '').trim().toLowerCase()], jumlah = Number(r[3]) || 0, hari = Math.round(Number(r[5]) || 0);
    if (!jenis || !String(r[1] || '').trim() || jenis !== 'aksesoris' && !(jumlah > 0) || jenis === 'tagihan' && !(hari >= 1 && hari <= 31)) return;
    if (!/^rcn-/.test(r[7] || '')) { r[7] = 'rcn-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16); idBaru.push({ range: 'Rencana!H' + (i + 2), values: [[r[7]]] }); }
    rencana.push({ id: r[7], jenis: jenis, nama: String(r[1]), kategori: String(r[2] || ''), jumlah: jumlah,
      tanggal: typeof r[4] === 'number' ? tanggal_(r[4]) : '', hari: hari, ket: String(r[6] || '') });
  });
  if (idBaru.length) {
    /* ID ditulis menurut nomor baris, jadi dibaca ulang dulu setelah mendapat giliran. */
    if (!k.giliran) return kunci_(LockService.getScriptLock(), function () { return muat_({ id: k.id, isi: baca_(k.id), peran: k.peran, email: k.email, giliran: true }); });
    Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: idBaru }, k.id);
    rumusBaru.forEach(function (y) { rumus_(k.id, 'Hutang!G' + y, [[rumusSisa_(y)]]); });
  }
  const t = k.isi.target.map(function (r) { return Number(r[0]); });
  const target = t.length === 8 && t[0] === 0 && t.every(function (x, i) { return !i || x > t[i - 1]; }) ? t : TARGET_AWAL;
  const pemilik = p.pemilik === k.email, dia = lawan_(k.peran), tautan = properti_('TAUTAN');
  function orang(r) { return { email: p[r].email, nama: p[r].nama }; }
  return {
    status: 'siap', email: k.email, peran: k.peran, target: target, tx: tx, rencana: rencana, pemilik: pemilik,
    url: 'https://docs.google.com/spreadsheets/d/' + k.id + '/edit',
    pemain: { suami: orang('suami'), istri: orang('istri') },
    undangan: pemilik && p[dia].email && !p[dia].masuk && tautan ? tautan + '?gabung=' + k.id : ''
  };
}
