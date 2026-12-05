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

// ───── Proses asinkron, status, ulangi proses, privasi, logout ─────
const mkForm = (bytes, dur = '45') => {
  const f = new FormData();
  f.append('audio', new Blob([bytes], { type: 'audio/mp4' }), 'a.m4a');
  f.append('durationSeconds', dur);
  return f;
};
const newSession = async (t) => (await call('POST', '/api/sessions', { token: t, json: { exerciseId } })).body.practiceSessionId;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 6. Mode asinkron + status per langkah
const sAsync = await newSession(token);
r = await call('POST', `/api/sessions/${sAsync}/audio?mode=async`, { token, form: mkForm(new Uint8Array(2048)) });
check('upload async langsung 202', r.status === 202 && !!r.body?.statusUrl);
let st;
for (let i = 0; i < 40; i++) { st = (await call('GET', `/api/sessions/${sAsync}/status`, { token })).body; if (st?.stage === 'DONE' || st?.stage === 'FAILED') break; await sleep(300); }
check('status akhir DONE, 3 langkah selesai', st?.stage === 'DONE' && st.steps.length === 3 && st.steps.every((x) => x.state === 'done'));
r = await call('GET', `/api/sessions/${sAsync}`, { token });
check('hasil sesi async tersimpan', !!r.body?.transcriptions?.[0]?.analysisRuns?.[0]);

// 7. Gagal -> ulangi tanpa rekam ulang
const sFail = await newSession(token);
const failBytes = new Uint8Array(2048); failBytes.set(new TextEncoder().encode('FAIL_ONCE' + Date.now()));
r = await call('POST', `/api/sessions/${sFail}/audio`, { token, form: mkForm(failBytes) });
check('proses gagal -> 502 PROCESSING_FAILED', r.status === 502 && r.body?.code === 'PROCESSING_FAILED');
r = await call('GET', `/api/sessions/${sFail}/status`, { token });
check('status FAILED, bisa diulang', r.body?.stage === 'FAILED' && r.body.canRetry === true && r.body.steps[1].state === 'failed');
r = await call('POST', `/api/sessions/${sFail}/retry`, { token });
check('ulangi proses tanpa rekam ulang', r.status === 201 && !!r.body?.transcriptions?.[0]?.analysisRuns?.[0]);
r = await call('POST', `/api/sessions/${sFail}/retry`, { token });
check('ulangi pada sesi selesai ditolak (409)', r.status === 409);

// 7. Privasi: retensi per pengguna & hapus rekaman
r = await call('PUT', '/api/settings/privacy', { token, json: { audioRetentionDays: 0 } });
check('atur retensi 0 hari', r.status === 200 && r.body.audioRetentionDays === 0);
const sPurge = await newSession(token);
r = await call('POST', `/api/sessions/${sPurge}/audio`, { token, form: mkForm(new Uint8Array(2048)) });
check('retensi 0 -> audio langsung dihapus', r.status === 201 && r.body.audios.every((a) => a.purgedAt !== null));
r = await call('PUT', '/api/settings/privacy', { token, json: { audioRetentionDays: 30 } });
const sDel = await newSession(token);
r = await call('POST', `/api/sessions/${sDel}/audio`, { token, form: mkForm(new Uint8Array(2048)) });
check('retensi 30 hari -> audio masih ada', r.status === 201 && r.body.audios.every((a) => a.purgedAt === null));
r = await call('DELETE', `/api/sessions/${sDel}/audio`, { token });
check('hapus rekaman sekarang', r.status === 200 && r.body.deleted === 1);
r = await call('GET', '/api/settings/privacy', { token });
check('baca pengaturan privasi', r.status === 200 && r.body.audioRetentionDays === 30);

// 5. Beberapa sesi login; ubah sandi mengeluarkan perangkat lain; logout
const lg = async () => (await call('POST', '/api/auth/login', { json: { email, password: 'SandiBaru456!' } })).body.token;
const tokX = await lg(); const tokY = await lg();
r = await call('POST', '/api/auth/change-password', { token: tokX, json: { currentPassword: 'SandiBaru456!', newPassword: 'SandiTiga789!' } });
check('ubah sandi dari perangkat X', r.status === 200);
r = await call('GET', '/api/auth/me', { token: tokY });
check('perangkat Y otomatis keluar (401 SESSION_REVOKED)', r.status === 401 && r.body?.code === 'SESSION_REVOKED');
r = await call('GET', '/api/auth/me', { token: tokX });
check('perangkat X tetap masuk', r.status === 200);
r = await call('POST', '/api/auth/logout', { token: tokX });
check('logout', r.status === 200);
r = await call('GET', '/api/auth/me', { token: tokX });
check('token setelah logout ditolak (401)', r.status === 401);

console.log(failed ? `\n${failed} tes GAGAL` : '\nSemua tes lulus');
process.exit(failed ? 1 : 0);
