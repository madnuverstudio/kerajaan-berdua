/* Login Google langsung dari halaman ini, lalu meneruskan permintaan layar ke pekerja latar. */
(() => {
  const KLIEN = '922413098035-nfd7ddh9cpnohr75ho3oq49ofl79912g.apps.googleusercontent.com', IZIN = 'https://www.googleapis.com/auth/drive.file';
  const SINI = location.origin + location.pathname;
  const baca = k => { try { return localStorage.getItem('kbw_' + k) || ''; } catch (e) { return ''; } };
  const tulis = (k, v) => { try { v ? localStorage.setItem('kbw_' + k, v) : localStorage.removeItem('kbw_' + k); } catch (e) { /* mode privat */ } };
  const q = new URLSearchParams(location.search), h = q.get('state') ? q : new URLSearchParams(location.hash.slice(1));
  /* Layar pilih berkas Google menurut dokumennya bisa menaruh token di parameter "code". */
  if (!h.get('access_token') && /^ya29\./.test(h.get('code') || '')) h.set('access_token', h.get('code'));
  let salah = '', baruKembali = false;
  if (h.get('state')) {
    baruKembali = true;
    const cocok = h.get('state') === baca('state'); tulis('state', '');
    if (cocok && h.get('access_token') && !(h.get('scope') || '').includes('drive.file')) salah = 'izin';
    else if (cocok && h.get('access_token')) {
      /* Akun yang dipilih bisa berbeda dari sebelumnya, jadi emailnya ditanyakan ulang ke Google. */
      tulis('email', '');
      tulis('token', h.get('access_token')); tulis('habis', String(Date.now() + (+h.get('expires_in') || 3600) * 1000 - 60000));
    } else salah = h.get('error') || 'state';
  }
  /* Undangan harus tetap diingat selama pengguna pergi ke layar login Google. */
  if (/^[\w-]{20,100}$/.test(q.get('gabung') || '')) tulis('gabung', q.get('gabung'));
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);
  window.__gabung = baca('gabung');

  const punya = () => baca('token') && Date.now() < +baca('habis');
  const pergi = tambahan => {
    const s = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    tulis('state', s);
    const p = { client_id: KLIEN, redirect_uri: SINI, response_type: 'token', scope: IZIN, state: s, ...tambahan };
    if (baca('lama') && !tambahan.prompt?.includes('select')) p.login_hint = baca('lama');
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(p));
  };
  const buang = () => { tulis('token', ''); tulis('habis', ''); };
  /* Tanda "tersambung" dari HP tidak selalu benar (misalnya Wi-Fi tanpa internet), jadi dicoba dulu ke server aplikasi. */
  const luring = () => Object.assign(new Error('Tidak ada koneksi internet.'), { luring: true });
  const tersambung = async () => {
    if (!navigator.onLine) return false;
    const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
    try { return (await fetch('versi.txt?' + Date.now(), { cache: 'no-store', signal: c.signal })).ok; } catch (e) { return false; } finally { clearTimeout(t); }
  };
  /* Perpanjangan kunci berpindah halaman sebentar, jadi hanya saat tidak ada formulir terbuka dan tidak ada yang sedang disimpan. */
  let perpanjang = null;
  const diam = () => perpanjang = perpanjang || (async () => {
    if (!await tersambung()) throw luring();
    if (MASUK.tampil && MASUK.tampil()) await new Promise(r => setTimeout(r, 1500));
    if (MASUK.sibuk && MASUK.sibuk()) throw luring();
    pertama = false; pergi({ prompt: 'none' });
    return new Promise(() => {});
  })().finally(() => { perpanjang = null; });
  window.MASUK = {
    akun: () => baca('lama'),
    /* Tanpa akun sebelumnya di HP ini (pertama kali atau sesudah logout), pengguna memilih akunnya sendiri. */
    mulai: () => pergi(baca('lama') ? {} : { prompt: 'select_account' }),
    /* Pekerja dihentikan dulu supaya tidak menulis akun lama lagi. Izin Google dan isi spreadsheet tidak disentuh. */
    keluar: () => { if (w) w.terminate(); for (const k of ['token', 'habis', 'email', 'lama', 'buku', 'state']) tulis(k, ''); location.replace(SINI); },
    akunLain: () => { buang(); tulis('email', ''); tulis('lama', ''); tulis('buku', ''); pergi({ prompt: 'select_account' }); },
    pilih: id => pergi({ prompt: 'consent', trigger_onepick: 'true', file_ids: id }),
    selesaiGabung: () => tulis('gabung', ''),
    habis: null
  };
  let w, no = 0; const tunggu = new Map();
  const pekerja = () => {
    if (w) return w;
    w = new Worker('kerja.js?v=0c7fe57f');
    w.onmessage = e => {
      const d = e.data;
      if (d.ingat) { if (d.ingat === 'email') tulis('lama', d.nilai); return tulis(d.ingat, d.nilai); }
      const t = tunggu.get(d.no); tunggu.delete(d.no); if (!t) return;
      if (d.jawab) return t.ya(d.jawab);
      if (d.putus === 'SESI_HABIS') { buang(); if (MASUK.habis) MASUK.habis(); return t.tidak(new Error('Sesi Google habis. Masuk lagi untuk menyimpan.')); }
      t.tidak(luring());
    };
    w.onerror = () => { for (const t of tunggu.values()) t.tidak(new Error('Aplikasi gagal dimuat. Tutup lalu buka lagi.')); tunggu.clear(); w = null; };
    return w;
  };
  let pertama = true;
  const api = (aksi, data) => new Promise((ya, tidak) => {
    if (!punya()) {
      if (pertama || !MASUK.habis) {
        /* Kunci Google berlaku sekitar satu jam. Saat dibuka lagi, perbarui tanpa bertanya kalau bisa. */
        if (baca('lama') && !baruKembali) return diam().catch(tidak);
        return ya(JSON.stringify({ ok: true, isi: { status: 'masuk', salah: salah && !/interaction_required|login_required|consent_required/.test(salah) ? salah : '' } }));
      }
      if (!navigator.onLine) return tidak(luring());
      MASUK.habis(); return tidak(new Error('Sesi Google habis. Masuk lagi untuk menyimpan.'));
    }
    pertama = false; no++; tunggu.set(no, { ya, tidak });
    pekerja().postMessage({ no, aksi, data, sesi: { token: baca('token'), email: baca('email'), lama: baca('lama'), buku: baca('buku'), tautan: SINI } });
  });
  const mk = (o = {}) => ({ withSuccessHandler: f => mk({ ...o, f }), withFailureHandler: g => mk({ ...o, g }), api: (a, d) => { api(a, d).then(o.f, o.g); } });
  window.google = { script: { run: mk() } };

  /* HP menyimpan halaman ini beberapa menit, dan aplikasi dari ikon bisa terus hidup di latar. Kalau versi di server
     sudah berganti, ambil halaman baru lalu muat ulang, tapi jangan saat formulir terbuka atau catatan sedang dikirim. */
  let cek = false;
  const perbarui = async () => {
    if (cek || document.hidden || !window.VERSI) return;
    cek = true;
    try {
      const v = (await (await fetch('versi.txt?' + Date.now(), { cache: 'no-store' })).text()).trim();
      const sibuk = () => document.querySelector('dialog[open], #app form') || tunggu.size || MASUK.sibuk && MASUK.sibuk();
      if (/^[0-9a-f]{8}$/.test(v) && v !== window.VERSI && sessionStorage.getItem('kbw_versi') !== v) {
        const baru = await (await fetch(location.pathname, { cache: 'reload' })).text();
        for (let i = 0; i < 40 && sibuk(); i++) await new Promise(r => setTimeout(r, 500));
        if (baru.includes(v) && !sibuk()) { sessionStorage.setItem('kbw_versi', v); location.reload(); }
      }
    } catch (e) { /* tanpa internet, coba lagi nanti */ }
    cek = false;
  };
  addEventListener('load', () => setTimeout(perbarui, 1500));
  /* Berkas aplikasi disimpan di HP supaya bisa dibuka tanpa internet. */
  if ('serviceWorker' in navigator) addEventListener('load', () => {
    navigator.serviceWorker.register('notif.js', { updateViaCache: 'none' }).catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  });
  document.addEventListener('visibilitychange', perbarui);
})();
