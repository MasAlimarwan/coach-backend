import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { prisma } from '../db';
import { config } from '../config';
import { HttpError } from '../errors';
import { putAudio } from './storage';
import { transcribe } from './stt';
import { analyze } from './ai';
import { computeMetrics } from './metrics';
import { hasConsent } from './consent';
import { purgeExpiredAudio } from './purge';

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

interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

/**
 * Alur utama: audio -> simpan -> STT -> analisis AI -> simpan hasil -> rekomendasi.
 */
export async function processSessionAudio(opts: {
  userId: string;
  sessionId: string;
  file: UploadedFile;
  durationSeconds?: number;
}) {
  const { userId, sessionId, file, durationSeconds } = opts;

  const session = await prisma.practiceSession.findUnique({
    where: { practiceSessionId: sessionId },
    include: { exercise: true, user: true },
  });
  if (!session || session.userId !== userId) throw new HttpError(404, 'Sesi tidak ditemukan');
  if (session.status === 'COMPLETED') throw new HttpError(409, 'Sesi sudah selesai');
  if (!(await hasConsent(userId, 'AUDIO'))) {
    throw new HttpError(403, 'Persetujuan perekaman audio diperlukan (POST /api/consents)');
  }

  // 1. Simpan audio ke object storage
  const ext = path.extname(file.originalname).toLowerCase() || '.m4a';
  const objectKey = `${session.user.organizationId}/${userId}/${sessionId}/${randomUUID()}${ext}`;
  await putAudio(objectKey, file.buffer, file.mimetype || 'application/octet-stream');
  const purgeAfter = new Date(Date.now() + config.AUDIO_RETENTION_DAYS * 86_400_000);
  await prisma.sessionAudio.create({
    data: { practiceSessionId: sessionId, objectKey, durationSeconds, purgeAfter },
  });

  // 2. STT + analisis AI (di luar transaksi DB karena memanggil layanan eksternal)
  let stt, analysis, metrics;
  try {
    stt = await transcribe(file.buffer, file.originalname, session.languageCode);
    if (!stt.text) throw new Error('Transkrip kosong (audio tidak berisi ucapan?)');
    metrics = computeMetrics(stt.text, durationSeconds);
    const dimensions = await prisma.scoreDimension.findMany({ orderBy: { code: 'asc' } });
    analysis = await analyze({ transcript: stt.text, metrics, exercise: session.exercise, dimensions });
  } catch (e) {
    console.error('Pipeline gagal:', e);
    throw new HttpError(502, 'Gagal memproses audio. Silakan coba lagi.');
  }

  // 3. Simpan semua hasil secara atomik
  const dimMap = new Map((await prisma.scoreDimension.findMany()).map((d) => [d.code, d.scoreDimensionId]));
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
            metrics: {
              create: Object.entries(metrics).map(([metricCode, numericValue]) => ({ metricCode, numericValue })),
            },
            feedbackItems: { create: analysis.feedback },
          },
        },
      },
      include: { analysisRuns: true },
    });
    const run = tr.analysisRuns[0];

    await tx.practiceSession.update({
      where: { practiceSessionId: sessionId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await tx.recommendation.updateMany({
      where: { userId, exerciseId: session.exerciseId, status: 'SUGGESTED' },
      data: { status: 'COMPLETED' },
    });

    // 4. Rekomendasi latihan berikutnya
    const level = nextLevel(analysis.overallScore);
    const doneIds = (
      await tx.practiceSession.findMany({ where: { userId, status: 'COMPLETED' }, select: { exerciseId: true } })
    ).map((s) => s.exerciseId);
    const next =
      (await tx.exercise.findFirst({
        where: { difficultyLevel: level, exerciseId: { notIn: doneIds } },
        orderBy: { title: 'asc' },
      })) ??
      (await tx.exercise.findFirst({
        where: { difficultyLevel: level, exerciseId: { not: session.exerciseId } },
        orderBy: { title: 'asc' },
      })) ??
      (await tx.exercise.findFirst({ where: { exerciseId: { not: session.exerciseId } } }));
    if (next) {
      await tx.recommendation.create({
        data: { userId, analysisRunId: run.analysisRunId, exerciseId: next.exerciseId },
      });
    }
  });

  // 5. Privasi: bila retensi 0 hari, audio langsung dihapus
  if (config.AUDIO_RETENTION_DAYS === 0) await purgeExpiredAudio();

  return sessionDetailQuery(sessionId);
}
