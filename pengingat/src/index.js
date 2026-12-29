/* Pengirim pengingat Kerajaan Berdua. Tiap jam 21.00 WIB, orang yang hari itu belum mencatat mendapat notifikasi di HP-nya.
   Yang disimpan hanya kode acak tiap orang, tanggal terakhir mencatat, dan alamat notifikasi HP. Tidak ada nama, email, atau isi catatan. */
import { DurableObject } from 'cloudflare:workers';

const APLIKASI = 'https://madnuverstudio.github.io';
/* Hanya layanan notifikasi resmi Apple, Google, Mozilla, dan Microsoft. */
const LAYANAN = /^https:\/\/([\w-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const b64 = x => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hariIni = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);

export class Pengingat extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS orang (kode TEXT PRIMARY KEY, tgl TEXT)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS hp (alamat TEXT PRIMARY KEY, kode TEXT)');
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
    if (!nyala) { this.ctx.storage.sql.exec('DELETE FROM hp WHERE alamat = ?', alamat); return 0; }
    this.ctx.storage.sql.exec('INSERT INTO hp VALUES (?1, ?2) ON CONFLICT(alamat) DO UPDATE SET kode = ?2', alamat, kode);
    return this.kirim(alamat);
  }
  async kirim(alamat) {
    const k = await this.pasangan(), asal = new URL(alamat).origin;
    const kunci = await crypto.subtle.importKey('jwk', k.rahasia, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const isi = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud: asal, exp: Math.floor(Date.now() / 1000) + 43200, sub: APLIKASI + '/kerajaan-berdua/' }));
    const t = isi + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kunci, new TextEncoder().encode(isi)));
    let j;
    try { j = await fetch(alamat, { method: 'POST', headers: { TTL: '10800', Urgency: 'high', Authorization: `vapid t=${t}, k=${k.publik}` } }); } catch (e) { return 599; }
    /* Aplikasi sudah dihapus dari HP itu atau izinnya dicabut. */
    if (j.status === 404 || j.status === 410) this.ctx.storage.sql.exec('DELETE FROM hp WHERE alamat = ?', alamat);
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
    if (q.method === 'GET' && u.pathname === '/') return new Response(`<!DOCTYPE html><html lang="id"><meta name="viewport" content="width=device-width"><title>Pengingat Kerajaan Berdua</title><body style="font:18px/1.5 system-ui;max-width:420px;margin:60px auto;padding:0 20px"><h1>Pengingat terpasang</h1><p>Salin alamat halaman ini, lalu kirim ke Claude:</p><p><b>${u.origin}</b></p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (q.method !== 'POST') return jawab({ salah: 'tidak ada' }, 404);
    let d; try { d = JSON.parse((await q.text()).slice(0, 3000)); } catch (e) { return jawab({ salah: 'isi' }, 400); }
    if (!/^[0-9a-f]{64}$/.test(d.kode || '')) return jawab({ salah: 'kode' }, 400);
    if (u.pathname === '/catat') { await buku(env).catat(d.kode, hariIni()); return jawab({ ok: true }); }
    if (u.pathname === '/langganan') {
      const a = String(d.alamat || '');
      if (a.length > 1500 || !(LAYANAN.test(a) || env.UJI && a.startsWith(env.UJI))) return jawab({ salah: 'alamat' }, 400);
      const s = await buku(env).langganan(d.kode, a, d.nyala === true);
      return jawab({ ok: s < 300, status: s });
    }
    return jawab({ salah: 'tidak ada' }, 404);
  },
  async scheduled(e, env) { await buku(env).ingatkan(); }
};
