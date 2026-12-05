import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db';
import { config } from '../config';
import { HttpError } from '../errors';
import { requireAuth } from '../middleware/auth';
import {
  getProcessingStatus,
  retryProcessing,
  sessionDetailQuery,
  uploadAndProcess,
  type ProcessMode,
} from '../services/pipeline';
import { deleteAudio } from '../services/storage';

const router = Router();
router.use(requireAuth);

const ALLOWED_EXT = new Set(['.mp3', '.m4a', '.wav', '.webm', '.ogg', '.mp4', '.aac', '.flac', '.mpeg', '.mpga']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_AUDIO_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_EXT.has(path.extname(file.originalname).toLowerCase())) return cb(null, true);
    cb(new HttpError(415, `Format audio tidak didukung. Gunakan: ${[...ALLOWED_EXT].join(', ')}`));
  },
});

// ?mode=async -> langsung 202, hasil dipantau lewat GET /:id/status. Tanpa itu: menunggu hasil (sync).
const modeOf = (q: unknown): ProcessMode => (q === 'async' ? 'async' : 'sync');

// Mulai sesi latihan baru (status draft)
router.post('/', async (req, res) => {
  const body = z
    .object({ exerciseId: z.uuid(), languageCode: z.string().default('id-ID') })
    .parse(req.body);
  const exercise = await prisma.exercise.findUnique({ where: { exerciseId: body.exerciseId } });
  if (!exercise) throw new HttpError(404, 'Latihan tidak ditemukan');
  const session = await prisma.practiceSession.create({
    data: { userId: req.user!.userId, exerciseId: body.exerciseId, languageCode: body.languageCode },
  });
  res.status(201).json(session);
});

// Riwayat sesi milik sendiri
router.get('/', async (req, res) => {
  const sessions = await prisma.practiceSession.findMany({
    where: { userId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
    include: {
      exercise: { select: { title: true, difficultyLevel: true } },
      transcriptions: {
        where: { isCurrent: true },
        select: { analysisRuns: { orderBy: { createdAt: 'desc' }, take: 1, select: { overallScore: true } } },
      },
    },
  });
  res.json(
    sessions.map((s) => ({
      practiceSessionId: s.practiceSessionId,
      status: s.status,
      processingStage: s.status === 'COMPLETED' ? 'DONE' : s.processingStage,
      exercise: s.exercise,
      createdAt: s.createdAt,
      completedAt: s.completedAt,
      overallScore: s.transcriptions[0]?.analysisRuns[0]?.overallScore ?? null,
    })),
  );
});

// Status pemrosesan (untuk layar "Proses": Audio terkirim -> Transkripsi -> Analisis)
router.get('/:id/status', async (req, res) => {
  res.json(await getProcessingStatus(req.user!.userId, z.uuid().parse(req.params.id)));
});

// Detail sesi: transkrip, skor, metrik, feedback, rekomendasi
router.get('/:id', async (req, res) => {
  const s = await sessionDetailQuery(z.uuid().parse(req.params.id));
  if (!s || s.userId !== req.user!.userId) throw new HttpError(404, 'Sesi tidak ditemukan');
  res.json(s);
});

// Upload audio -> STT -> analisis AI
//   sync  (default): 201 + hasil lengkap setelah selesai (beberapa detik; set timeout klien >= 90 detik)
//   async (?mode=async): 202 segera; pantau lewat GET /:id/status
router.post('/:id/audio', upload.single('audio'), async (req, res) => {
  const sessionId = z.uuid().parse(req.params.id);
  if (!req.file) throw new HttpError(400, 'File audio wajib dikirim pada field "audio"');
  const rawDuration = req.body?.durationSeconds;
  if (rawDuration === undefined || rawDuration === '') {
    throw new HttpError(400, 'durationSeconds (durasi rekaman dalam detik) wajib dikirim');
  }
  const durationSeconds = z.coerce.number().positive().max(3600).parse(rawDuration);
  if (durationSeconds < config.MIN_AUDIO_SECONDS) {
    throw new HttpError(422, `Rekaman terlalu singkat. Minimal ${config.MIN_AUDIO_SECONDS} detik.`, 'AUDIO_TOO_SHORT');
  }
  const mode = modeOf(req.query.mode);
  const result = await uploadAndProcess({ userId: req.user!.userId, sessionId, file: req.file, durationSeconds, mode });
  if (mode === 'async') {
    return res.status(202).json({ practiceSessionId: sessionId, stage: 'TRANSCRIBING', statusUrl: `/api/sessions/${sessionId}/status` });
  }
  res.status(201).json(result);
});

// Ulangi proses yang gagal memakai audio yang sudah tersimpan (tanpa rekam ulang)
router.post('/:id/retry', async (req, res) => {
  const sessionId = z.uuid().parse(req.params.id);
  const mode = modeOf(req.query.mode);
  const result = await retryProcessing({ userId: req.user!.userId, sessionId, mode });
  if (mode === 'async') {
    return res.status(202).json({ practiceSessionId: sessionId, stage: 'TRANSCRIBING', statusUrl: `/api/sessions/${sessionId}/status` });
  }
  res.status(201).json(result);
});

// Hapus rekaman suara milik sesi ini sekarang juga (transkrip & skor tetap tersimpan)
router.delete('/:id/audio', async (req, res) => {
  const sessionId = z.uuid().parse(req.params.id);
  const session = await prisma.practiceSession.findUnique({ where: { practiceSessionId: sessionId } });
  if (!session || session.userId !== req.user!.userId) throw new HttpError(404, 'Sesi tidak ditemukan');
  if (session.processingStage === 'TRANSCRIBING' || session.processingStage === 'ANALYZING') {
    throw new HttpError(409, 'Sesi sedang diproses', 'ALREADY_PROCESSING');
  }
  const audios = await prisma.sessionAudio.findMany({ where: { practiceSessionId: sessionId, purgedAt: null } });
  for (const a of audios) {
    await deleteAudio(a.objectKey);
    await prisma.sessionAudio.update({ where: { audioId: a.audioId }, data: { purgedAt: new Date() } });
  }
  res.json({ practiceSessionId: sessionId, deleted: audios.length });
});

export default router;
