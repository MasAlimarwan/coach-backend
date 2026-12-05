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

console.log(failed ? `\n${failed} tes GAGAL` : '\nSemua tes lulus');
process.exit(failed ? 1 : 0);
