/* Pengirim pengingat Kerajaan Berdua. Tiap jam 21.00 WIB, orang yang hari itu belum mencatat mendapat notifikasi di HP-nya.
   Tiap jam 08.00 WIB, orang yang punya tagihan, hutang, atau cicilan jatuh tempo hari itu atau tiga hari lagi juga mendapat notifikasi.
   Yang disimpan hanya kode acak tiap orang, keluarga, dan tagihan, tanggal terakhir mencatat, tanggal jatuh tempo, dan alamat notifikasi HP.
   Tidak ada nama, email, nama tagihan, jumlah uang, atau isi catatan. */
import { DurableObject } from 'cloudflare:workers';

const APLIKASI = 'https://madnuverstudio.github.io';
/* Hanya layanan notifikasi resmi Apple, Google, Mozilla, dan Microsoft. */
const LAYANAN = /^https:\/\/([\w-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const b64 = x => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hariIni = (tambah = 0) => new Date(Date.now() + 7 * 36e5 + tambah * 864e5).toISOString().slice(0, 10);

export class Pengingat extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS orang (kode TEXT PRIMARY KEY, tgl TEXT)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS hp (alamat TEXT PRIMARY KEY, kode TEXT)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS anggota (kode TEXT PRIMARY KEY, keluarga TEXT, peran TEXT)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS tempo (keluarga TEXT, id TEXT, tgl TEXT, siapa TEXT, PRIMARY KEY (keluarga, id))');
  }
  /* Kunci rahasia dibuat sekali di sini dan tidak pernah dikirim keluar. */
  pasangan() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let k = await this.ctx.storage.get('kunci');
      if (!k) {
        const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        k = { rahasia: await crypto.subtle.exportKey('jwk', p.privateKey), publik: b64(await crypto.subtle.exportKey('raw', p.publicKey)) };
        await this.ctx.storage.put('kunci', k);
      }
      return k;
    });
  }
  async publik() { return (await this.pasangan()).publik; }
  catat(kode, tgl) { this.ctx.storage.sql.exec('INSERT INTO orang VALUES (?1, ?2) ON CONFLICT(kode) DO UPDATE SET tgl = max(tgl, ?2)', kode, tgl); }
  async langganan(kode, alamat, nyala) {
    if (!nyala) { this.hapusHp(alamat); return 0; }
    this.ctx.storage.sql.exec('INSERT INTO hp VALUES (?1, ?2) ON CONFLICT(alamat) DO UPDATE SET kode = ?2', alamat, kode);
    return this.kirim(alamat);
  }
  hapusHp(alamat) {
    const q = this.ctx.storage.sql;
    q.exec('DELETE FROM hp WHERE alamat = ?', alamat);
    q.exec('DELETE FROM anggota WHERE kode NOT IN (SELECT kode FROM hp)');
    q.exec('DELETE FROM tempo WHERE keluarga NOT IN (SELECT keluarga FROM anggota)');
  }
  /* Daftar terbaru menggantikan yang lama. Kalau tidak ada yang menyalakan pengingat di keluarga itu, tidak ada yang disimpan. */
  jadwal(kode, keluarga, peran, nyala, daftar) {
    const q = this.ctx.storage.sql;
    if (nyala && q.exec('SELECT 1 FROM hp WHERE kode = ? LIMIT 1', kode).toArray().length) q.exec('INSERT INTO anggota VALUES (?1, ?2, ?3) ON CONFLICT(kode) DO UPDATE SET keluarga = ?2, peran = ?3', kode, keluarga, peran);
    if (!q.exec('SELECT 1 FROM anggota WHERE keluarga = ? LIMIT 1', keluarga).toArray().length) return;
    q.exec('DELETE FROM tempo WHERE keluarga = ?', keluarga);
    for (const t of daftar) q.exec('INSERT OR REPLACE INTO tempo VALUES (?, ?, ?, ?)', keluarga, t.id, t.tgl, t.siapa);
  }
  hari(kode) {
    return this.ctx.storage.sql.exec("SELECT id, tgl FROM anggota JOIN tempo USING (keluarga) WHERE kode = ? AND tgl IN (?, ?) AND siapa IN ('', peran) ORDER BY tgl, id", kode, hariIni(), hariIni(3)).toArray();
  }
  async tagih() {
    const L = this.ctx.storage.sql.exec("SELECT DISTINCT alamat FROM hp JOIN anggota USING (kode) JOIN tempo USING (keluarga) WHERE tgl IN (?, ?) AND siapa IN ('', peran)", hariIni(), hariIni(3)).toArray();
    let n = 0; for (const { alamat } of L) if (await this.kirim(alamat, 39600) < 300) n++;
    console.log(`tagihan terkirim ${n} dari ${L.length}`);
  }
  async kirim(alamat, umur = 10800) {
    const k = await this.pasangan(), asal = new URL(alamat).origin;
    const kunci = await crypto.subtle.importKey('jwk', k.rahasia, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const isi = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud: asal, exp: Math.floor(Date.now() / 1000) + 43200, sub: APLIKASI + '/kerajaan-berdua/' }));
    const t = isi + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kunci, new TextEncoder().encode(isi)));
    let j;
    try { j = await fetch(alamat, { method: 'POST', headers: { TTL: String(umur), Urgency: 'high', Authorization: `vapid t=${t}, k=${k.publik}` }, signal: AbortSignal.timeout(8000) }); } catch (e) { return 599; }
    /* Aplikasi sudah dihapus dari HP itu atau izinnya dicabut. */
    if (j.status === 404 || j.status === 410) this.hapusHp(alamat);
    if (!j.ok) console.log('gagal', j.status, (await j.text()).slice(0, 200));
    return j.status;
  }
  async ingatkan() {
    const L = this.ctx.storage.sql.exec("SELECT alamat FROM hp LEFT JOIN orang USING (kode) WHERE coalesce(tgl, '') < ?", hariIni()).toArray();
    let n = 0; for (const { alamat } of L) if (await this.kirim(alamat) < 300) n++;
    console.log(`terkirim ${n} dari ${L.length}`);
  }
}

const buku = env => env.PENGINGAT.get(env.PENGINGAT.idFromName('utama'));
export default {
  async fetch(q, env) {
    const u = new URL(q.url), izin = { 'access-control-allow-origin': env.UJI ? '*' : APLIKASI, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
    const jawab = (o, status = 200) => Response.json(o, { status, headers: izin });
    if (q.method === 'OPTIONS') return new Response(null, { headers: izin });
    if (q.method === 'GET' && u.pathname === '/kunci') return jawab({ kunci: await buku(env).publik() });
    if (q.method === 'GET' && u.pathname === '/') return new Response(`<!DOCTYPE html><html lang="id"><meta name="viewport" content="width=device-width"><title>Pengingat Kerajaan Berdua</title><body style="font:18px/1.5 system-ui;max-width:420px;margin:60px auto;padding:0 20px"><h1>Pengingat terpasang</h1><p>Jam 08.00 WIB: tagihan yang jatuh tempo.<br>Jam 21.00 WIB: belum mencatat hari ini.</p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (q.method !== 'POST') return jawab({ salah: 'tidak ada' }, 404);
    let d; try { d = JSON.parse((await q.text()).slice(0, 30000)); } catch (e) { return jawab({ salah: 'isi' }, 400); }
    if (!/^[0-9a-f]{64}$/.test(d.kode || '')) return jawab({ salah: 'kode' }, 400);
    if (u.pathname === '/catat') { await buku(env).catat(d.kode, hariIni()); return jawab({ ok: true }); }
    if (u.pathname === '/hari') return jawab({ daftar: await buku(env).hari(d.kode) });
    if (u.pathname === '/tagihan') {
      const L = d.daftar, orang = ['suami', 'istri'];
      if (!/^[0-9a-f]{64}$/.test(d.keluarga || '') || !orang.includes(d.peran) || !Array.isArray(L) || L.length > 200
        || !L.every(t => t && /^[0-9a-f]{16}$/.test(t.id) && /^\d{4}-\d\d-\d\d$/.test(t.tgl) && ['', ...orang].includes(t.siapa))) return jawab({ salah: 'isi' }, 400);
      await buku(env).jadwal(d.kode, d.keluarga, d.peran, d.nyala === true, L.map(({ id, tgl, siapa }) => ({ id, tgl, siapa })));
      return jawab({ ok: true });
    }
    if (u.pathname === '/langganan') {
      const a = String(d.alamat || '');
      if (a.length > 1500 || !(LAYANAN.test(a) || env.UJI && a.startsWith(env.UJI))) return jawab({ salah: 'alamat' }, 400);
      const s = await buku(env).langganan(d.kode, a, d.nyala === true);
      return jawab({ ok: s < 300, status: s });
    }
    return jawab({ salah: 'tidak ada' }, 404);
  },
  async scheduled(e, env) { await (e.cron === '0 1 * * *' ? buku(env).tagih() : buku(env).ingatkan()); }
};
