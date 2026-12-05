# Dokumentasi Arsitektur Backend — AI Communication Coach

Dokumen ini untuk laporan capstone (bagian Backend). Semua yang tertulis sesuai kode di repository ini.

## 1. Ringkasan
Backend adalah REST API yang melayani aplikasi mobile latihan komunikasi profesional.
Pengguna merekam latihan bicara, sistem mentranskripsi audio, menilai dengan AI, menyimpan riwayat,
merekomendasikan latihan berikutnya, dan menyediakan dashboard agregat untuk HR/Manajer.

| Aspek | Pilihan |
|---|---|
| Bahasa & framework | Node.js 22, TypeScript, Express 5 |
| Database | PostgreSQL 16 (17 tabel, diakses lewat Prisma ORM) |
| Autentikasi | JWT (masa berlaku 7 hari), password di-hash bcrypt |
| Penyimpanan audio | Disk lokal (dev/demo) atau AWS S3 (produksi) |
| Speech-to-Text | OpenAI Whisper (`whisper-1`) |
| Analisis & skor | OpenAI GPT (`gpt-4o-mini`), keluaran JSON terstruktur |
| Hosting | Railway (container Docker + PostgreSQL terkelola, HTTPS otomatis) |

## 2. Diagram arsitektur

```mermaid
flowchart LR
  A[Aplikasi Mobile Flutter] -->|HTTPS + JWT| B[API Express]
  B --> C[(PostgreSQL)]
  B --> D[Penyimpanan Audio<br/>lokal / S3]
  B -->|audio| E[Speech-to-Text<br/>Whisper]
  B -->|transkrip + metrik| F[AI Scoring<br/>GPT]
  G[HR / Manajer] -->|dashboard| B
```

## 3. Alur data (sesuai To-Be di Rencana Proyek)

```mermaid
sequenceDiagram
  participant App as Aplikasi
  participant API as API
  participant S as Storage
  participant STT as STT
  participant AI as AI Scoring
  participant DB as Database
  App->>API: POST /api/sessions (pilih latihan)
  App->>API: POST /api/sessions/:id/audio
  API->>API: cek consent AUDIO
  API->>S: simpan audio
  API->>STT: transkripsi
  API->>API: hitung metrik (filler, WPM, jumlah kata)
  API->>AI: nilai transkrip + metrik
  API->>DB: simpan transkrip, skor, metrik, feedback, rekomendasi (1 transaksi)
  API-->>App: hasil lengkap
```

| Langkah To-Be (Rencana Proyek) | Implementasi |
|---|---|
| 1. Karyawan login | `POST /api/auth/login` |
| 2. Rekam audio privat | `POST /api/sessions/:id/audio` (butuh consent audio) |
| 3. Audio → transkripsi otomatis | `src/services/stt.ts` |
| 4. Analisis NLP → skor + feedback | `src/services/ai.ts`, `src/services/metrics.ts` |
| 5. Hasil tersimpan, riwayat progres | tabel `analysis_*`, `GET /api/progress/me` |
| 6. Rekomendasi latihan berikutnya | `src/services/pipeline.ts` (tingkat kesulitan mengikuti skor) |
| 7. Dashboard agregat manajer (fase 2) | `GET /api/dashboard/team` |

## 4. Penilaian
- **Metrik objektif** dihitung dari teks oleh kode (bukan AI): jumlah kata, jumlah filler, kata per menit (WPM).
- **Skor 0–100** untuk empat dimensi (`score_dimension`): Kejelasan, Struktur, Tempo, Kepercayaan Diri.
  Tiap skor disertai kutipan bukti dari transkrip. Skor keseluruhan = rata-rata dimensi.
- **Feedback** berupa butir kekuatan (`STRENGTH`) dan perbaikan (`IMPROVEMENT`).
- **Reproducibility:** setiap hasil menyimpan penyedia, versi model, versi prompt (`prompt_version`), dan respons mentah.
- **Rekomendasi:** skor <40 → level 1, <60 → 2, <75 → 3, <90 → 4, selain itu 5; dipilih latihan di level itu yang belum dikerjakan.

## 5. Model data (ringkas)
Mengikuti ERD, dikelompokkan: **Identitas & tim** (`organization`, `app_user`, `app_user_role`, `team`, `team_membership`),
**Praktik** (`exercise`, `practice_session`, `session_audio`, `transcription`), **AI** (`analysis_run`, `score_dimension`,
`analysis_score`, `analysis_metric`, `feedback_item`), **Insight** (`recommendation`, `user_consent`, `manager_evaluation`).
Tambahan terhadap ERD: tabel `auth_session` (sesi login/perangkat), kolom `practice_session.processing_*` (tahap pemrosesan), `app_user.audio_retention_days`, `app_user.password_hash`, `user_consent.granted`, `manager_evaluation.notes`, kolom `created_at`,
dan kunci utama `analysis_score.analysis_score_id`. Total 18 tabel.

## 6. Keamanan & privasi
| Risiko (Rencana Proyek) | Mitigasi di kode |
|---|---|
| Karyawan enggan memakai app (privasi) | Wajib consent audio; audio dihapus otomatis setelah `AUDIO_RETENTION_DAYS` (bisa 0 = langsung); transkrip tetap |
| Data pribadi terlihat atasan | Dashboard hanya menghitung karyawan yang consent ANALYTICS |
| Akses tidak sah | JWT, kontrol peran (EMPLOYEE/MANAGER/ADMIN), data sesi hanya bisa dibuka pemiliknya |
| Brute-force login | Pembatasan laju pada `/api/auth` |
| Penyadapan | HTTPS (Railway), header keamanan (helmet) |
| Kegagalan AI | Error 502 yang jelas; sesi tetap draft sehingga bisa diulang |

## 7. Pengujian
`npm run smoke` menjalankan 46 pemeriksaan end-to-end (register, login, penolakan tanpa consent, durasi minimal, upload → skor, ubah sandi, akun HR,
progres, rekomendasi, pembatasan peran, dashboard). Ditambah `npm run smoke:device` (11 pemeriksaan pembatasan satu perangkat). Dijalankan lokal dan terhadap server Railway; semuanya lulus.
Saat pengujian tersebut AI berjalan pada mode `mock` (hasil tiruan).

## 8. Batasan & pengembangan lanjutan (jujur untuk laporan)
- Akurasi STT untuk aksen lokal dan kualitas skor GPT **belum divalidasi** dengan rekaman asli dan rubrik Data Analyst.
- Pemrosesan asinkron berjalan di dalam proses server yang sama (tanpa antrean job terpisah); proses yang terputus karena restart ditandai gagal dan bisa diulang. Untuk skala besar sebaiknya memakai antrean (mis. Redis/BullMQ).
- Pembatasan satu perangkat bersifat opsional (`SINGLE_DEVICE_LOGIN`) dan mengandalkan `deviceId` yang dikirim aplikasi.
- Penyimpanan audio di Railway sementara (hilang saat redeploy) kecuali memakai S3.
- Belum ada pengujian unit otomatis terpisah (baru smoke test), pemantauan, dan dokumentasi OpenAPI/Swagger.
- Penghitungan ROI/ROA: data pendukung sudah dikumpulkan (skor per sesi, progres, `manager_evaluation`), tetapi laporan korelasinya belum dibuat.
