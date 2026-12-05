import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ProcessingStage } from '@prisma/client';
import { prisma } from '../db';
import { config } from '../config';
import { HttpError } from '../errors';
import { getAudio, putAudio } from './storage';
import { transcribe } from './stt';
import { analyze } from './ai';
import { computeMetrics } from './metrics';
import { hasConsent } from './consent';
import { purgeExpiredAudio } from './purge';

export type ProcessMode = 'sync' | 'async';

export function sessionDetailQuery(practiceSessionId: string) {
  return prisma.practiceSession.findUnique({
    where: { practiceSessionId },
    include: {
      exercise: true,
      audios: { select: { audioId: true, durationSeconds: true, purgeAfter: true, purgedAt: true } },
      transcriptions: {
        where: { isCurrent: true },
        include: {
          analysisRuns: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: {
              scores: { include: { scoreDimension: true } },
              metrics: true,
              feedbackItems: true,
              recommendations: { include: { exercise: true } },
            },
          },
        },
      },
    },
  });
}

/** Tingkat kesulitan latihan berikutnya berdasarkan skor keseluruhan. */
function nextLevel(overall: number): number {
  if (overall < 40) return 1;
  if (overall < 60) return 2;
  if (overall < 75) return 3;
  if (overall < 90) return 4;
  return 5;
}

const setStage = (
  practiceSessionId: string,
  stage: ProcessingStage,
  extra: { error?: string | null; failedStage?: ProcessingStage | null } = {},
) =>
  prisma.practiceSession.update({
    where: { practiceSessionId },
    data: {
      processingStage: stage,
      processingError: extra.error ?? null,
      processingFailedStage: extra.failedStage ?? null,
      processingUpdatedAt: new Date(),
    },
  });

async function loadOwnedSession(userId: string, sessionId: string) {
  const session = await prisma.practiceSession.findUnique({
    where: { practiceSessionId: sessionId },
    include: { exercise: true, user: true },
  });
  if (!session || session.userId !== userId) throw new HttpError(404, 'Sesi tidak ditemukan');
  if (session.status === 'COMPLETED') throw new HttpError(409, 'Sesi sudah selesai');
  return session;
}

interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

/** Simpan audio lalu mulai pemrosesan (sync = tunggu hasil, async = langsung kembali). */
export async function uploadAndProcess(opts: {
  userId: string;
  sessionId: string;
  file: UploadedFile;
  durationSeconds: number;
  mode: ProcessMode;
}) {
  const { userId, sessionId, file, durationSeconds, mode } = opts;
  const session = await loadOwnedSession(userId, sessionId);
  if (!(await hasConsent(userId, 'AUDIO'))) {
    throw new HttpError(403, 'Persetujuan perekaman audio diperlukan (POST /api/consents)');
  }

  // Klaim atomik SEBELUM menyimpan apa pun: upload ganda bersamaan hanya satu yang lolos
  await claimForProcessing(sessionId);
  try {
    const ext = path.extname(file.originalname).toLowerCase() || '.m4a';
    const objectKey = `${session.user.organizationId}/${userId}/${sessionId}/${randomUUID()}${ext}`;
    await putAudio(objectKey, file.buffer, file.mimetype || 'application/octet-stream');
    // Selama proses belum selesai, audio disimpan dulu agar proses yang gagal bisa diulang tanpa rekam ulang.
    const purgeAfter = new Date(Date.now() + config.RETRY_WINDOW_HOURS * 3_600_000);
    await prisma.sessionAudio.create({ data: { practiceSessionId: sessionId, objectKey, durationSeconds, purgeAfter } });
  } catch (e) {
    await setStage(sessionId, 'IDLE').catch(() => undefined); // gagal menyimpan: lepaskan klaim
    throw e;
  }
  return dispatch(sessionId, mode);
}

/** Ulangi pemrosesan dari audio yang sudah tersimpan (tanpa rekam ulang). */
export async function retryProcessing(opts: { userId: string; sessionId: string; mode: ProcessMode }) {
  const session = await loadOwnedSession(opts.userId, opts.sessionId);
  if (session.processingStage !== 'FAILED' && session.processingStage !== 'UPLOADED') {
    throw new HttpError(409, 'Tidak ada proses yang perlu diulang', 'NOTHING_TO_RETRY');
  }
  const audio = await prisma.sessionAudio.findFirst({
    where: { practiceSessionId: opts.sessionId, purgedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!audio) throw new HttpError(410, 'Rekaman sudah dihapus. Silakan rekam ulang.', 'AUDIO_PURGED');
  await claimForProcessing(opts.sessionId);
  return dispatch(opts.sessionId, opts.mode);
}

/** Klaim atomik: hanya satu permintaan yang bisa memulai pemrosesan untuk sesi yang sama. */
async function claimForProcessing(sessionId: string) {
  const claimed = await prisma.practiceSession.updateMany({
    where: { practiceSessionId: sessionId, status: 'DRAFT', processingStage: { in: ['IDLE', 'UPLOADED', 'FAILED'] } },
    data: { processingStage: 'TRANSCRIBING', processingError: null, processingFailedStage: null, processingUpdatedAt: new Date() },
  });
  if (claimed.count === 0) throw new HttpError(409, 'Sesi sedang diproses atau sudah selesai', 'ALREADY_PROCESSING');
}

async function dispatch(sessionId: string, mode: ProcessMode) {
  if (mode === 'async') {
    void runPipeline(sessionId).catch(() => undefined); // kegagalan sudah dicatat di database
    return null;
  }
  try {
    await runPipeline(sessionId);
  } catch {
    throw new HttpError(502, 'Gagal memproses audio. Silakan coba lagi.', 'PROCESSING_FAILED');
  }
  return sessionDetailQuery(sessionId);
}

/** STT -> metrik -> analisis AI -> simpan hasil + rekomendasi. Tahap tercatat untuk layar "Proses". */
async function runPipeline(sessionId: string) {
  let stage: ProcessingStage = 'TRANSCRIBING';
  try {
    const session = await prisma.practiceSession.findUniqueOrThrow({
      where: { practiceSessionId: sessionId },
      include: { exercise: true, user: true },
    });
    const audio = await prisma.sessionAudio.findFirst({
      where: { practiceSessionId: sessionId, purgedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!audio) throw new Error('Audio tidak ditemukan');
    const userId = session.userId;

    const buffer = await getAudio(audio.objectKey);
    const stt = await transcribe(buffer, path.basename(audio.objectKey), session.languageCode);
    if (!stt.text) throw new Error('Transkrip kosong (audio tidak berisi ucapan?)');
    const metrics = computeMetrics(stt.text, audio.durationSeconds);

    stage = 'ANALYZING';
    await setStage(sessionId, 'ANALYZING');
    const dimensions = await prisma.scoreDimension.findMany({ orderBy: { code: 'asc' } });
    const analysis = await analyze({ transcript: stt.text, metrics, exercise: session.exercise, dimensions });
    const dimMap = new Map(dimensions.map((d) => [d.code, d.scoreDimensionId]));

    await prisma.$transaction(async (tx) => {
      await tx.transcription.updateMany({ where: { practiceSessionId: sessionId }, data: { isCurrent: false } });
      const tr = await tx.transcription.create({
        data: {
          practiceSessionId: sessionId,
          provider: stt.provider,
          modelVersion: stt.modelVersion,
          transcriptText: stt.text,
          confidenceScore: stt.confidence,
          isCurrent: true,
          analysisRuns: {
            create: {
              provider: analysis.provider,
              modelVersion: analysis.modelVersion,
              promptVersion: analysis.promptVersion,
              overallScore: analysis.overallScore,
              rawResponse: analysis.raw as object,
              scores: {
                create: analysis.scores.map((s) => ({
                  scoreDimensionId: dimMap.get(s.code)!,
                  score: s.score,
                  evidence: s.evidence,
                })),
              },
              metrics: { create: Object.entries(metrics).map(([metricCode, numericValue]) => ({ metricCode, numericValue })) },
              feedbackItems: { create: analysis.feedback },
            },
          },
        },
        include: { analysisRuns: true },
      });
      const run = tr.analysisRuns[0];

      await tx.practiceSession.update({
        where: { practiceSessionId: sessionId },
        data: { status: 'COMPLETED', completedAt: new Date(), processingStage: 'DONE', processingError: null, processingFailedStage: null, processingUpdatedAt: new Date() },
      });
      await tx.recommendation.updateMany({
        where: { userId, exerciseId: session.exerciseId, status: 'SUGGESTED' },
        data: { status: 'COMPLETED' },
      });

      // Rekomendasi latihan berikutnya
      const level = nextLevel(analysis.overallScore);
      const doneIds = (
        await tx.practiceSession.findMany({ where: { userId, status: 'COMPLETED' }, select: { exerciseId: true } })
      ).map((s) => s.exerciseId);
      const next =
        (await tx.exercise.findFirst({ where: { difficultyLevel: level, exerciseId: { notIn: doneIds } }, orderBy: { title: 'asc' } })) ??
        (await tx.exercise.findFirst({ where: { difficultyLevel: level, exerciseId: { not: session.exerciseId } }, orderBy: { title: 'asc' } })) ??
        (await tx.exercise.findFirst({ where: { exerciseId: { not: session.exerciseId } } }));
      if (next) await tx.recommendation.create({ data: { userId, analysisRunId: run.analysisRunId, exerciseId: next.exerciseId } });
    });

    // Privasi: retensi sesuai pilihan pengguna (null = default sistem; 0 = hapus segera)
    const days = session.user.audioRetentionDays ?? config.AUDIO_RETENTION_DAYS;
    await prisma.sessionAudio.updateMany({
      where: { practiceSessionId: sessionId, purgedAt: null },
      data: { purgeAfter: new Date(Date.now() + days * 86_400_000) },
    });
    if (days === 0) await purgeExpiredAudio();
  } catch (e) {
    console.error('Pipeline gagal:', e);
    await setStage(sessionId, 'FAILED', {
      error: 'Gagal memproses rekaman. Rekaman Anda aman; coba lagi tanpa merekam ulang.',
      failedStage: stage,
    }).catch(() => undefined);
    throw e;
  }
}

/** Dipanggil saat server menyala: proses yang terputus karena restart ditandai gagal agar bisa diulang. */
export async function recoverStuckSessions(): Promise<number> {
  const r = await prisma.practiceSession.updateMany({
    where: { processingStage: { in: ['TRANSCRIBING', 'ANALYZING'] } },
    data: {
      processingStage: 'FAILED',
      processingError: 'Proses terputus karena server dimulai ulang. Silakan coba lagi.',
      processingUpdatedAt: new Date(),
    },
  });
  return r.count;
}

const STEPS: { key: ProcessingStage; label: string }[] = [
  { key: 'UPLOADED', label: 'Audio terkirim' },
  { key: 'TRANSCRIBING', label: 'Transkripsi suara' },
  { key: 'ANALYZING', label: 'Analisis & skor' },
];

/** Status untuk layar "Proses" (langkah 1-3 + keadaan gagal / selesai). */
export async function getProcessingStatus(userId: string, sessionId: string) {
  const s = await prisma.practiceSession.findUnique({ where: { practiceSessionId: sessionId } });
  if (!s || s.userId !== userId) throw new HttpError(404, 'Sesi tidak ditemukan');
  const stage: ProcessingStage = s.status === 'COMPLETED' ? 'DONE' : s.processingStage;
  const order: ProcessingStage[] = ['IDLE', 'UPLOADED', 'TRANSCRIBING', 'ANALYZING', 'DONE'];
  const failedAt = stage === 'FAILED' ? s.processingFailedStage : null;

  const steps = STEPS.map((st) => {
    const idx = order.indexOf(st.key);
    let state: 'done' | 'active' | 'pending' | 'failed';
    if (stage === 'DONE') state = 'done';
    else if (stage === 'FAILED') {
      const failIdx = failedAt ? order.indexOf(failedAt) : order.indexOf('TRANSCRIBING');
      state = idx < failIdx ? 'done' : idx === failIdx ? 'failed' : 'pending';
    } else {
      const cur = order.indexOf(stage);
      state = stage === 'IDLE' ? 'pending' : idx < cur ? 'done' : idx === cur ? (st.key === 'UPLOADED' ? 'done' : 'active') : 'pending';
    }
    return { key: st.key, label: st.label, state };
  });

  const audio = stage === 'FAILED'
    ? await prisma.sessionAudio.findFirst({ where: { practiceSessionId: sessionId, purgedAt: null } })
    : null;

  return {
    practiceSessionId: sessionId,
    status: s.status,
    stage,
    steps,
    error: stage === 'FAILED' ? s.processingError : null,
    canRetry: stage === 'FAILED' && !!audio,
    updatedAt: s.processingUpdatedAt,
  };
}
