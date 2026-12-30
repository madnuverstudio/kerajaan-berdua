/* Mengambil jumlah, tanggal, nama toko, dan tebakan kategori dari tulisan hasil baca foto QRIS, transfer, atau nota.
   Yang tidak yakin dibiarkan kosong supaya diisi sendiri. */
(function (g) {
  const BULAN = ['jan', 'feb', 'mar', 'apr', 'mei|may', 'jun', 'jul', 'agu|agt|aug', 'sep', 'okt|oct', 'nov', 'des|dec'];
  const LEWATI = /tunai|cash\b|kembali|change|saldo|sisa|biaya|admin|\btip\b|ppn|pajak|\btax|diskon|disc|hemat|cashback|poin|point|voucher|promo|npwp|rrn|\bref|refer|telp|\bhp\b|\bpan\b|rekening|\bid\b|\bno\b|item|qty|\bdpp\b|limit/i;
  const TOTAL = /(grand|total)\s*(bayar|pembayaran|belanja|tagihan|transaksi|transfer|harga|payment|amount|rp)?|jumlah\s*(yang\s*)?(di)?(bayar|pembayaran|transfer|total)/i;
  const NILAI = /nominal|jumlah|amount|harga jual|tagihan|nilai/i;
  /* Huruf yang sering tertukar dengan angka, hanya di dalam potongan yang memang berisi angka. */
  const rapi = s => s.replace(/[0-9OolISB][0-9OolISB.,]*[0-9OolISB]/g, x => (x.match(/\d/g) || []).length * 3 >= x.replace(/[.,]/g, '').length ? x.replace(/[Oo]/g, '0').replace(/[lI]/g, '1').replace(/S/g, '5').replace(/B/g, '8') : x);
  function uang(baris, bebas) {
    const L = [], pola = /(rp|idr)?\s*[.:]?\s*(\d{1,3}(?:[.,]\s?\d{3})+(?:[.,]\d{2})?|\d{3,9}(?:[.,]00)?)(?![\d/:-]|[.,]\d)/gi; let m;
    const s = rapi(baris).replace(/(rp|idr)(?=\d)/gi, '$1 ');
    while ((m = pola.exec(s))) {
      if (m.index && /[\d/:.,-]/.test(s[m.index - 1]) && !m[1] && /\d/.test(s[m.index])) { if (!(s[m.index - 1] === '-' && !/\d/.test(s[m.index - 2] || ''))) continue; }
      const kelompok = /[.,]\s?\d{3}/.test(m[2]);
      const n = +m[2].replace(/\s/g, '').replace(/[.,]\d{2}$/, '').replace(/[.,]/g, '');
      if (n >= 100 && n <= 1e9 && (m[1] || kelompok || bebas)) L.push({ n, rp: !!m[1], kelompok });
    }
    return L;
  }
  function jumlah(B) {
    const cari = (pola, tolak) => {
      const L = [];
      B.forEach((b, i) => {
        const m = pola.exec(b); if (!m) return;
        if (/sub\s*-?\s*total/i.test(b) || tolak && LEWATI.test(b) || /total\s*(item|qty|disc|diskon|hemat|poin|ppn|pajak|barang|saldo|biaya)/i.test(b)) return;
        let u = uang(b.slice(m.index), true);
        /* Di aplikasi bank, angkanya sering di baris bawah tulisannya. */
        if (!u.length && B[i + 1] && !/[a-z]{4}/i.test(B[i + 1])) u = uang(B[i + 1], true);
        if (u.length) L.push(u[u.length - 1].n);
      });
      return L.length ? Math.max(...L) : 0;
    };
    const t = cari(TOTAL, false) || cari(NILAI, true);
    if (t) return t;
    const semua = B.filter(b => !LEWATI.test(b)).flatMap(b => uang(b)), rp = semua.filter(x => x.rp);
    /* Tanpa tulisan "total": angka ber-Rp yang pertama biasanya yang ditulis besar. Selain itu dipilih yang terbesar. */
    return rp.length ? rp[0].n : semua.length ? Math.max(...semua.map(x => x.n)) : 0;
  }
  function tanggal(teks, kini) {
    const [ty, tm, td] = kini.split('-').map(Number), hari = Date.UTC(ty, tm - 1, td), L = [];
    const tambah = (y, b, d, i) => {
      if (y < 100) y += 2000; const t = Date.UTC(y, b - 1, d), x = new Date(t);
      if (x.getUTCMonth() === b - 1 && x.getUTCDate() === d && t <= hari && hari - t < 400 * 864e5) L.push([i, x.toISOString().slice(0, 10)]);
    };
    let m, p;
    p = /(?<![\d.,])(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d{2}|\d{2})(?![\d])/g; while ((m = p.exec(teks))) tambah(+m[3], +m[2], +m[1], m.index);
    p = /(?<!\d)(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/g; while ((m = p.exec(teks))) tambah(+m[1], +m[2], +m[3], m.index);
    BULAN.forEach((b, i) => {
      p = new RegExp('(?<!\\d)(\\d{1,2})[\\s.-]*(?:' + b + ')[a-z]*[\\s.,-]*(20\\d{2}|\\d{2}(?![\\d:.]))?', 'gi');
      while ((m = p.exec(teks))) { if (m[2]) tambah(+m[2], i + 1, +m[1], m.index); else tambah(Date.UTC(ty, i, +m[1]) > hari ? ty - 1 : ty, i + 1, +m[1], m.index); }
      p = new RegExp('\\b(?:' + b + ')[a-z]*\\s+(\\d{1,2}),?\\s+(20\\d{2})', 'gi'); while ((m = p.exec(teks))) tambah(+m[2], i + 1, +m[1], m.index);
    });
    return L.length ? L.sort((a, b) => a[0] - b[0])[0][1] : '';
  }
  const LABEL = /^\W*(?:di)?(?:bayar(?:an)?|pembayaran|transfer|kirim)?\s*(?:ke|kepada|penerima|nama (?:merchant|penerima|toko|tujuan)|merchant|toko tujuan|tujuan|paid to|to)\b(?!\s*(?:pan|id|city|rek|bank))\s*[:.]?\s*(.*)$/i;
  const BUKAN = /berhasil|sukses|success|pembayaran|payment|transaksi|transaction|transfer|detail|bukti|struk|\bnota\b|kwitansi|invoice|qris|[gqo]ris\b|\brp\b|tanggal|\btgl|waktu|gopay|\bdana\b|\bovo\b|shopee\s?pay|linkaja|livin|brimo|seabank|\bbca\b|\bbri\b|\bbni\b|mandiri|^\W*jl\b|jalan|telp|npwp|selamat|terima ?kasih|selesai|status|total|kasir|customer|pelanggan|bagikan|kembali|unduh|download|nominal|rupiah|kota|metode|sumber|cabang/i;
  function bersih(s) {
    s = s.replace(/[|_~*=<>{}\[\]\\]+/g, ' ').replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).]+$/g, '').trim();
    if (s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s.(&-])([a-z])/g, (x, a, b) => a + b.toUpperCase());
    return s.slice(0, 40).trim();
  }
  const bernama = s => (s.match(/[a-z]/gi) || []).length >= 4 && /[a-z]{3}/i.test(s) && (s.match(/\d/g) || []).length <= s.length * .6;
  function nama(B) {
    for (let i = 0; i < B.length; i++) {
      const m = LABEL.exec(B[i]); if (!m) continue;
      const s = bersih(m[1]) || bersih(B[i + 1] || '');
      if (bernama(s) && !/^(rp|bank|tanggal)\b/i.test(s)) return s;
    }
    for (const b of B.slice(0, 8)) if (!BUKAN.test(b) && !uang(b).length && /[a-z]{4}/i.test(b) && bernama(bersih(b)) && !/\d{1,2}[:.]\d{2}\b/.test(b)) return bersih(b);
    return '';
  }
  const KATEGORI = [
    ['Dapur', /indomaret|alfamart|alfamidi|indomarco|sumber alfaria|supermarket|super ?indo|hypermart|swalayan|minimarket|\w*mart\b|grosir|sayur|\bpasar\b|sembako|beras|daging|\bbuah\b|frozen/i],
    ['Mandi & Cuci', /laundry|londri|guardian|watsons|sabun/i],
    ['Transport', /spbu|pertamina|\bshell\b|bensin|pertalite|parkir|parking|\btol\b|jasa marga|\bgrab(?!food)|gojek|\bkai\b|kereta|damri|blue ?bird|bengkel|\bojek\b|maxim/i],
    ['Makan', /bakso|warung|\bwr\b|resto|rumah makan|\brm\b|kopi|coffee|caf[eé]|kafe|ayam|nasi|\bmie\b|soto|sate\b|martabak|pizza|\bkfc\b|mcd|bakery|roti|boba|\bes\b|geprek|seafood|kedai|dapur|kantin|catering|bubur|pecel|lele|burger|food|donat|dimsum|seblak|gorengan/i],
    ['Tagihan', /\bpln\b|token listrik|pdam|bpjs|indihome|telkom indonesia/i],
    ['Langganan', /netflix|spotify|youtube|pulsa|paket data|telkomsel|\bxl\b|\bwifi\b|smartfren|indosat/i],
    ['Kesehatan', /apot[ei]k|klinik|dokter|\bdr\b|rumah sakit|\brs(ud|ia)?\b|farma|optik|puskesmas/i],
    ['Tempat Tinggal', /\bkos(t|an)?\b|kontrakan|sewa rumah|bangunan|furnitur|mebel/i],
    ['Sedekah', /masjid|mushol|zakat|infa[qk]|yayasan|baznas|sedekah|shodaqoh|donasi/i],
    ['Hiburan', /bioskop|cinema|\bxxi\b|\bcgv\b|\bgames?\b|steam|karaoke|wisata/i],
    ['Pakaian', /fashion|\bbaju\b|sepatu|uniqlo|distro|butik|busana|hijab|batik/i]
  ];
  g.bacaNota = function (teks, kini) {
    const B = String(teks || '').split('\n').map(x => x.trim()).filter(x => /[a-z0-9]/i.test(x)), j = jumlah(B), n = j ? nama(B) : '';
    const k = KATEGORI.find(x => x[1].test(n)) || KATEGORI.find(x => x[0] === 'Tagihan' && x[1].test(teks));
    return { jumlah: j, tanggal: tanggal(B.join('\n'), kini), nama: n, kategori: k ? k[0] : '' };
  };
})(typeof window === 'undefined' ? globalThis : window);
