// Tes pembatasan satu perangkat. Jalankan API dengan SINGLE_DEVICE_LOGIN=true, lalu: npm run smoke:device
// (khusus lokal: skrip ini membersihkan sesi admin demo lewat database agar hasil tes konsisten)
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const BASE = process.env.API_URL || 'http://localhost:3000';
const prisma = new PrismaClient();
let failed = 0;
const check = (n, c) => { console.log(`${c ? 'OK  ' : 'GAGAL'} ${n}`); if (!c) failed++; };
async function call(method, path, { token, json } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: json ? JSON.stringify(json) : undefined });
  let body = null; try { body = await res.json(); } catch {}
  return { status: res.status, body };
}
const email = `perangkat${Date.now()}@demo.id`;
const pw = 'Rahasia123!';

let r = await call('POST', '/api/auth/register', { json: { email, password: pw, fullName: 'Uji Perangkat', deviceId: 'HP-A' } });
check('register di HP-A', r.status === 201);
const tokA = r.body?.token;
const userId = r.body?.user?.userId;

r = await call('POST', '/api/auth/login', { json: { email, password: pw, deviceId: 'HP-B' } });
check('login di HP-B ditolak (409 ACCOUNT_ACTIVE_ELSEWHERE)', r.status === 409 && r.body?.code === 'ACCOUNT_ACTIVE_ELSEWHERE');
r = await call('POST', '/api/auth/login', { json: { email, password: pw } });
check('login tanpa deviceId juga ditolak (409)', r.status === 409);

r = await call('POST', '/api/auth/login', { json: { email, password: pw, deviceId: 'HP-A' } });
check('login ulang di HP-A (perangkat sama) diizinkan', r.status === 200);
const tokA2 = r.body?.token;
r = await call('GET', '/api/auth/me', { token: tokA });
check('token HP-A yang lama dicabut (401)', r.status === 401);

r = await call('POST', '/api/auth/logout', { token: tokA2 });
check('logout di HP-A', r.status === 200);
r = await call('POST', '/api/auth/login', { json: { email, password: pw, deviceId: 'HP-B' } });
check('setelah logout, login di HP-B berhasil', r.status === 200);
const tokB = r.body?.token;

// HR membebaskan akun (mis. HP-B hilang)
await prisma.authSession.deleteMany({ where: { user: { email: 'admin@demo.id' } } });
r = await call('POST', '/api/auth/login', { json: { email: 'admin@demo.id', password: 'Demo12345!', deviceId: 'ADM-1' } });
check('login admin', r.status === 200);
const adm = r.body?.token;
r = await call('POST', `/api/users/${userId}/revoke-sessions`, { token: adm });
check('HR mencabut semua sesi karyawan', r.status === 200 && r.body.revoked >= 1);
r = await call('GET', '/api/auth/me', { token: tokB });
check('HP-B langsung keluar (401)', r.status === 401);
r = await call('POST', '/api/auth/login', { json: { email, password: pw, deviceId: 'HP-C' } });
check('karyawan bisa login di HP baru setelah dicabut HR', r.status === 200);

await prisma.$disconnect();
console.log(failed ? `\n${failed} tes GAGAL` : '\nSemua tes lulus');
process.exit(failed ? 1 : 0);
