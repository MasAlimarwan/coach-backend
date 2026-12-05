# Serah Terima Backend — AI Communication Coach

Ringkasan satu halaman untuk tim. Rincian teknis ada di `Arsitektur-Backend.md` dan `README.md`.

## Info utama
| | |
|---|---|
| **Alamat API** | `https://coach-backend-production-cd90ff9a.up.railway.app` |
| **Cek server hidup** | buka `<alamat API>/health` → `{"status":"ok","aiMode":"mock"}` |
| **Kode sumber** | https://github.com/MasAlimarwan/coach-backend (privat, akses lewat undangan) |
| **Masa aktif server** | Akun percobaan Railway: sampai ____/____/2026 (isi dari dashboard Railway) atau kredit habis |
| **Akun uji** | `karyawan@demo.id`, `manager@demo.id` — password `Demo12345!` |

## Status fitur
| Fitur | Status |
|---|---|
| Login, logout, ubah sandi, edit profil | Selesai, teruji |
| Akun dikelola HR (buat, reset sandi, nonaktifkan, paksa keluar) | Selesai, teruji |
| Izin privasi, pengaturan lama simpan rekaman, hapus rekaman | Selesai, teruji |
| Latihan, sesi, upload audio, validasi minimal 5 detik | Selesai, teruji |
| Layar Proses (asinkron + status 3 langkah) dan ulangi proses tanpa rekam ulang | Selesai, teruji |
| Hasil skor, feedback, rekomendasi, progres, riwayat sesi | Selesai, teruji |
| Dashboard tim untuk manajer, evaluasi manajer | Selesai, teruji |
| Satu akun satu perangkat | Selesai, **nonaktif secara bawaan** (aktifkan bila aplikasi mengirim `deviceId`) |
| **Analisis AI sungguhan (STT + skor)** | **Belum aktif**: berjalan mode contoh (hasil tiruan). Alur dan format hasil sudah sama |

## Untuk Frontend
Kirim: alamat API, berkas `AI-Communication-Coach.postman_collection.json` (40 request), akun uji.

Alur layar:
1. Login → simpan `token`; kirim `deviceId` tetap per instalasi. Semua request lain memakai `Authorization: Bearer <token>`.
2. Izin privasi → `POST /api/consents` (`AUDIO`). Tanpa ini upload ditolak 403.
3. Latihan → `POST /api/sessions` → `POST /api/sessions/:id/audio?mode=async` (sertakan `durationSeconds`, minimal 5).
4. Layar Proses → `GET /api/sessions/:id/status` tiap 2 detik sampai `DONE` atau `FAILED`. Bila `FAILED` dan `canRetry` true → `POST /api/sessions/:id/retry`.
5. Hasil → `GET /api/sessions/:id`. Progres → `GET /api/progress/me`. Rekomendasi → `GET /api/recommendations`.

Error selalu `{ "error": "pesan", "code": "KODE_OPSIONAL" }`. Kode penting: `AUDIO_TOO_SHORT` (422), `ACCOUNT_ACTIVE_ELSEWHERE` (409), `SESSION_REVOKED` (401, arahkan ke login), `WRONG_CURRENT_PASSWORD` (400), `PROCESSING_FAILED` (502).

## Untuk QA
Alamat API, koleksi Postman, akun uji. Batasan yang sudah diketahui (bukan bug): AI masih tiruan; file audio hilang saat server di-deploy ulang (transkrip dan skor aman); server berhenti saat masa percobaan habis.

## Untuk Data Analyst
- Rubrik skor dan prompt AI: `src/services/ai.ts` (empat dimensi: Kejelasan, Struktur, Tempo, Kepercayaan Diri).
- Daftar filler words dan rumus WPM: `src/services/metrics.ts`.
- Perubahan ERD (18 tabel): tabel baru `auth_session`; kolom baru `practice_session.processing_*`, `app_user.audio_retention_days`, `app_user.password_hash`, `user_consent.granted`, `manager_evaluation.notes`.
- Desain Figma memakai nama dimensi "Kejelasan artikulasi", "Struktur penyampaian", "Kata pengisi": perlu disepakati dengan backend.

## Untuk PM dan Dosen
Link GitHub, `Arsitektur-Backend.md`, serta bukti: tangkapan layar `/health`, hasil `npm run smoke` ("Semua tes lulus", 46 pemeriksaan), dan status Online di Railway.

## Jangan dibagikan
`.env`, `JWT_SECRET`, `ADMIN_PASSWORD`, `DATABASE_URL`, dan akses ke akun Railway atau GitHub pribadi.

## Langkah setelah demo
Matikan akun demo (`SEED_DEMO=false`), ganti password admin lewat `POST /api/auth/change-password`, aktifkan AI sungguhan (`AI_MODE=openai` + `OPENAI_API_KEY`), dan pertimbangkan penyimpanan audio permanen (S3).
