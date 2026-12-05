// Tes end-to-end sederhana. Jalankan API dulu (npm run dev), lalu: npm run smoke
const BASE = process.env.API_URL || 'http://localhost:3000';
let failed = 0;

async function call(method, path, { token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: json ? JSON.stringify(json) : form });
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, body };
}

function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'GAGAL'} ${name} ${extra}`);
  if (!cond) failed++;
}

const email = `tes${Date.now()}@demo.id`;

let r = await call('GET', '/health');
check('health', r.status === 200);

r = await call('POST', '/api/auth/register', { json: { email, password: 'Rahasia123!', fullName: 'Tester Smoke' } });
check('register', r.status === 201 && !!r.body?.token);
const token = r.body?.token;

r = await call('POST', '/api/auth/login', { json: { email, password: 'salah' } });
check('login password salah ditolak', r.status === 401);

r = await call('GET', '/api/exercises', { token });
check('daftar latihan', r.status === 200 && r.body.length > 0, `(${r.body?.length} latihan)`);
const exerciseId = r.body[0].exerciseId;

r = await call('POST', '/api/sessions', { token, json: { exerciseId } });
check('buat sesi', r.status === 201);
const sessionId = r.body?.practiceSessionId;

const makeForm = () => {
  const f = new FormData();
  f.append('audio', new Blob([new Uint8Array(2048)], { type: 'audio/mp4' }), 'rekaman.m4a');
  f.append('durationSeconds', '45');
  return f;
};

r = await call('POST', `/api/sessions/${sessionId}/audio`, { token, form: makeForm() });
check('upload tanpa consent ditolak (403)', r.status === 403);

r = await call('POST', '/api/consents', { token, json: { consentType: 'AUDIO', granted: true } });
check('beri consent audio', r.status === 201);

r = await call('POST', `/api/sessions/${sessionId}/audio`, { token, form: makeForm() });
const run = r.body?.transcriptions?.[0]?.analysisRuns?.[0];
check('upload audio -> skor', r.status === 201 && !!run, `(skor ${run?.overallScore}, rekomendasi: ${run?.recommendations?.[0]?.exercise?.title})`);

r = await call('GET', '/api/progress/me', { token });
check('progres', r.status === 200 && r.body.sessionCount === 1);

r = await call('GET', '/api/recommendations', { token });
check('rekomendasi', r.status === 200 && r.body.length === 1);

r = await call('GET', '/api/dashboard/team?teamId=00000000-0000-4000-8000-000000000000', { token });
check('dashboard ditolak untuk karyawan (403)', r.status === 403);

r = await call('POST', '/api/auth/login', { json: { email: 'manager@demo.id', password: 'Demo12345!' } });
check('login manajer (seed)', r.status === 200);
const mt = r.body?.token;
r = await call('GET', '/api/teams', { token: mt });
check('manajer lihat tim', r.status === 200 && r.body.length > 0);
r = await call('GET', `/api/dashboard/team?teamId=${r.body[0].teamId}`, { token: mt });
check('dashboard tim', r.status === 200, `(consented ${r.body?.consentedCount}/${r.body?.memberCount})`);

// ───── Fitur dari desain Figma ─────
// 1. Durasi minimal rekaman
r = await call('POST', '/api/sessions', { token, json: { exerciseId } });
const shortSession = r.body?.practiceSessionId;
const shortForm = new FormData();
shortForm.append('audio', new Blob([new Uint8Array(512)], { type: 'audio/mp4' }), 'pendek.m4a');
shortForm.append('durationSeconds', '3');
r = await call('POST', `/api/sessions/${shortSession}/audio`, { token, form: shortForm });
check('rekaman < 5 detik ditolak (422 AUDIO_TOO_SHORT)', r.status === 422 && r.body?.code === 'AUDIO_TOO_SHORT');
const noDur = new FormData();
noDur.append('audio', new Blob([new Uint8Array(512)], { type: 'audio/mp4' }), 'x.m4a');
r = await call('POST', `/api/sessions/${shortSession}/audio`, { token, form: noDur });
check('durationSeconds wajib (400)', r.status === 400);

// 3. Edit profil
r = await call('PUT', '/api/auth/me', { token, json: { fullName: 'Nama Baru Smoke' } });
check('edit profil', r.status === 200 && r.body?.fullName === 'Nama Baru Smoke');

// 2. Ubah kata sandi
r = await call('POST', '/api/auth/change-password', { token, json: { currentPassword: 'SALAH-SALAH', newPassword: 'SandiBaru456!' } });
check('ubah sandi: sandi lama salah (400)', r.status === 400 && r.body?.code === 'WRONG_CURRENT_PASSWORD');
r = await call('POST', '/api/auth/change-password', { token, json: { currentPassword: 'Rahasia123!', newPassword: 'SandiBaru456!' } });
check('ubah sandi berhasil', r.status === 200);
r = await call('POST', '/api/auth/login', { json: { email, password: 'Rahasia123!' } });
check('sandi lama tidak berlaku lagi (401)', r.status === 401);
r = await call('POST', '/api/auth/login', { json: { email, password: 'SandiBaru456!' } });
check('login dengan sandi baru', r.status === 200);

// 4. HR membuat & mengelola akun
r = await call('POST', '/api/users', { token, json: { email: `x${Date.now()}@demo.id`, fullName: 'Tidak Boleh' } });
check('karyawan tidak boleh membuat akun (403)', r.status === 403);

r = await call('POST', '/api/auth/login', { json: { email: 'admin@demo.id', password: 'Demo12345!' } });
check('login admin (seed)', r.status === 200);
const at = r.body?.token;
const hrEmail = `karyawan${Date.now()}@demo.id`;
r = await call('POST', '/api/users', { token: at, json: { email: hrEmail, fullName: 'Karyawan Dibuat HR' } });
check('HR membuat akun (dapat sandi sementara)', r.status === 201 && !!r.body?.temporaryPassword);
const newUserId = r.body?.userId;
const temp1 = r.body?.temporaryPassword;
r = await call('POST', '/api/auth/login', { json: { email: hrEmail, password: temp1 } });
check('login dengan sandi sementara', r.status === 200);
const newUserToken = r.body?.token;

r = await call('POST', `/api/users/${newUserId}/reset-password`, { token: at });
check('HR reset sandi', r.status === 200 && !!r.body?.temporaryPassword);
r = await call('POST', '/api/auth/login', { json: { email: hrEmail, password: temp1 } });
check('sandi sementara lama tidak berlaku (401)', r.status === 401);

r = await call('PUT', `/api/users/${newUserId}/active`, { token: at, json: { isActive: false } });
check('HR menonaktifkan akun', r.status === 200);
r = await call('GET', '/api/auth/me', { token: newUserToken });
check('token akun nonaktif langsung ditolak (401)', r.status === 401);

console.log(failed ? `\n${failed} tes GAGAL` : '\nSemua tes lulus');
process.exit(failed ? 1 : 0);
