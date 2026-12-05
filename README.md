# AI Communication Coach — Backend

REST API (Node.js + TypeScript + Express + Prisma + PostgreSQL) untuk aplikasi latihan komunikasi berbasis AI.

Alur utama: **rekam audio → upload → STT → analisis AI (skor + feedback) → simpan → rekomendasi latihan → progres/dashboard.**

## 1. Menjalankan di komputer sendiri

Prasyarat: Docker Desktop (harus dalam keadaan **berjalan**), Node.js 22, Git.

```powershell
npm install
copy .env.example .env      # lalu ganti JWT_SECRET dengan teks acak panjang
docker compose up -d db     # menyalakan PostgreSQL (port 5433)
npx prisma migrate deploy   # membuat 17 tabel
npm run db:seed             # data awal: organisasi, dimensi skor, latihan, akun demo
npm run dev                 # API di http://localhost:3000
```

Cek: buka http://localhost:3000/health → `{"status":"ok"}`.
Tes otomatis (API harus sedang jalan): `npm run smoke`; untuk mode satu-perangkat jalankan API dengan `SINGLE_DEVICE_LOGIN=true` lalu `npm run smoke:device`.
Lihat isi database: `npm run db:studio`.

**Akun demo** (hasil seed, hanya untuk dev): `admin@demo.id`, `manager@demo.id`, `karyawan@demo.id`, password `Demo12345!`.

## 2. Mode AI

| `AI_MODE` | Perilaku |
|---|---|
| `mock` (default) | Tanpa API key. Transkrip & skor palsu, cocok untuk demo UI/alur. |
| `openai` | Whisper untuk STT + GPT untuk skor. Isi `OPENAI_API_KEY`. Model diatur lewat `STT_MODEL`, `ANALYSIS_MODEL`. |

Filler words, jumlah kata, dan WPM selalu dihitung langsung dari teks (objektif), bukan oleh AI.
Prompt AI ada di `src/services/ai.ts` (`PROMPT_VERSION`); ubah rubrik di sana bersama Data Analyst.

## 3. Daftar endpoint

Semua selain `/health` dan `/api/auth/*` butuh header `Authorization: Bearer <token>`.

| Method & path | Peran | Fungsi |
|---|---|---|
| `POST /api/auth/register` | publik | Daftar (masuk organisasi pertama, peran EMPLOYEE) |
| `POST /api/auth/login` `{email, password, deviceId?}` | publik | Login → `{ token, user }`. Mode satu-perangkat: `409 ACCOUNT_ACTIVE_ELSEWHERE` bila akun aktif di perangkat lain |
| `POST /api/auth/logout` | semua | Keluar (mencabut sesi login ini) |
| `GET /api/auth/me` | semua | Profil, peran, tim |
| `PUT /api/auth/me` `{fullName}` | semua | Edit profil (email dikelola HR) |
| `POST /api/auth/change-password` `{currentPassword, newPassword}` | semua | Ubah kata sandi |
| `POST /api/users` `{email, fullName, roles?, password?}` | ADMIN (HR) | Buat akun. Tanpa `password` → respons berisi `temporaryPassword` (tampil sekali) |
| `POST /api/users/:id/reset-password` | ADMIN (HR) | Reset sandi → `temporaryPassword` baru |
| `PUT /api/users/:id/active` `{isActive}` | ADMIN (HR) | Aktif/nonaktifkan akun (langsung berlaku) |
| `POST /api/users/:id/revoke-sessions` | ADMIN (HR) | Paksa keluar dari semua perangkat |
| `GET /api/exercises`, `GET /api/exercises/:id` | semua | Daftar latihan |
| `POST /api/exercises`, `PUT /api/exercises/:id` | ADMIN | Kelola latihan |
| `POST /api/consents` `{consentType: AUDIO\|ANALYTICS, granted}` | semua | Persetujuan privasi |
| `GET /api/consents` | semua | Status persetujuan |
| `POST /api/sessions` `{exerciseId}` | semua | Mulai sesi (draft) |
| `POST /api/sessions/:id/audio` (multipart: `audio`, `durationSeconds`) | pemilik | Upload → STT → skor. Butuh consent AUDIO. Tanpa parameter: menunggu hasil (`201`). Dengan `?mode=async`: langsung `202` |
| `GET /api/sessions/:id/status` | pemilik | Status pemrosesan + 3 langkah untuk layar Proses |
| `POST /api/sessions/:id/retry` | pemilik | Ulangi proses yang gagal tanpa rekam ulang (`?mode=async` opsional) |
| `DELETE /api/sessions/:id/audio` | pemilik | Hapus rekaman sekarang (transkrip & skor tetap) |
| `GET/PUT /api/settings/privacy` `{audioRetentionDays}` | semua | Lama rekaman disimpan: 0 = hapus segera, `null` = default sistem |
| `GET /api/sessions`, `GET /api/sessions/:id` | pemilik | Riwayat & detail (transkrip, skor, metrik, feedback, rekomendasi) |
| `GET /api/progress/me` | semua | Riwayat skor dari waktu ke waktu |
| `GET /api/recommendations?status=` | semua | Rekomendasi latihan |
| `GET /api/dashboard/team?teamId=` | MANAGER, ADMIN | Agregat tim (hanya karyawan yang consent ANALYTICS) |
| `POST/GET /api/manager-evaluations` | MANAGER/ADMIN (tulis) | Skor evaluasi manajer (bukti ROI/ROA) |
| `GET /api/users`, `PUT /api/users/:id/roles` | ADMIN | Kelola pengguna |
| `GET /api/teams`, `POST /api/teams`, `POST /api/teams/:id/members` | lihat kode | Kelola tim |

Format audio: mp3, m4a, wav, webm, ogg, mp4, aac, flac (maks. `MAX_AUDIO_MB`, default 25 MB).
Upload wajib menyertakan `durationSeconds`; kurang dari `MIN_AUDIO_SECONDS` (default 5) → `422` dengan `code: "AUDIO_TOO_SHORT"`.
Variabel opsional: `SINGLE_DEVICE_LOGIN=true` (satu akun satu perangkat; aplikasi harus mengirim `deviceId` stabil saat login), `SESSION_IDLE_HOURS` (default 12), `RETRY_WINDOW_HOURS` (default 24: audio disimpan sementara agar proses gagal bisa diulang).
Set `ALLOW_SELF_REGISTRATION=false` agar akun hanya bisa dibuat HR (sesuai desain: "akun disediakan oleh tim HR").
Error selalu berbentuk `{ "error": "pesan" }` (kode 400/401/403/404/409/413/415/502).

**Untuk tim Frontend:** impor `docs/AI-Communication-Coach.postman_collection.json` ke Postman atau Bruno
(40 request siap pakai; jalankan "Login" dulu, token tersimpan otomatis).
**Untuk laporan:** lihat `docs/Arsitektur-Backend.md`.

## 4. Privasi & keamanan (sesuai mitigasi risiko di Rencana Proyek)

- Audio hanya diproses jika pengguna memberi consent AUDIO; dashboard manajer hanya memuat yang consent ANALYTICS.
- Audio otomatis dihapus `AUDIO_RETENTION_DAYS` hari setelah upload (0 = langsung hapus); transkrip & skor tetap tersimpan.
- Password di-hash (bcrypt), JWT, rate-limit pada login/register, header keamanan (helmet).
- Wajib HTTPS di produksi (lihat bagian deploy). Enkripsi at-rest audio: aktifkan di bucket S3 / disk server.

## 5. Deploy

Pilihan paling sederhana: **satu VPS/VM Linux (mis. AWS EC2/Lightsail, GCP VM)** dengan Docker.

1. Install Docker di server, `git clone` / salin folder ini.
2. Buat `.env` produksi: `NODE_ENV=production`, `JWT_SECRET` acak baru, `AI_MODE=openai` + `OPENAI_API_KEY`, `CORS_ORIGIN` = domain aplikasi, dan ganti password database di `docker-compose.yml` (serta `DATABASE_URL`).
3. Jalankan: `docker compose --profile app up -d --build` (migrasi otomatis berjalan saat start).
4. Sekali saja: `docker compose exec api npx prisma db seed` — lalu **ganti/hapus akun demo**.
5. Pasang HTTPS di depan port 3000 (mis. Caddy atau Nginx + Let's Encrypt, atau load balancer cloud).
6. Penyimpanan audio produksi: set `STORAGE_DRIVER=s3` + `S3_*` agar audio tidak hilang saat server diganti (atau biarkan `local` — volume Docker `audiodata`).

Alternatif PaaS (Railway/Render): deploy dari `Dockerfile`, tambahkan PostgreSQL managed, isi env var yang sama.

## 6. Struktur kode

```
prisma/schema.prisma   skema = ERD (17 tabel), seed.ts = data awal
src/routes/            auth, exercises, sessions, insights (progres/rekomendasi/consent/evaluasi), dashboard, admin
src/services/          pipeline (alur utama), stt, ai (prompt), metrics, storage, consent, purge
src/middleware/auth.ts JWT + cek peran
scripts/smoke.mjs      tes end-to-end
```

Catatan desain: tabel `app_user` ditambah `password_hash`; beberapa tabel mendapat `created_at` dan PK sendiri
(`analysis_score`), `user_consent.granted` dan `manager_evaluation.notes` ditambahkan. Selain itu mengikuti ERD.
