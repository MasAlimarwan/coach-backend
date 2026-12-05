// Progres pribadi, rekomendasi, persetujuan (consent), dan evaluasi manajer.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { config } from '../config';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// ───── Progres pribadi dari waktu ke waktu ─────
router.get('/progress/me', async (req, res) => {
  const runs = await prisma.analysisRun.findMany({
    where: { transcription: { session: { userId: req.user!.userId } } },
    orderBy: { createdAt: 'asc' },
    select: {
      analysisRunId: true,
      overallScore: true,
      createdAt: true,
      scores: { select: { score: true, scoreDimension: { select: { code: true } } } },
      metrics: { select: { metricCode: true, numericValue: true } },
      transcription: { select: { practiceSessionId: true } },
    },
  });
  const history = runs.map((r) => ({
    practiceSessionId: r.transcription.practiceSessionId,
    date: r.createdAt,
    overallScore: r.overallScore,
    scores: Object.fromEntries(r.scores.map((s) => [s.scoreDimension.code, s.score])),
    metrics: Object.fromEntries(r.metrics.map((m) => [m.metricCode, m.numericValue])),
  }));
  const first = history[0]?.overallScore;
  const last = history[history.length - 1]?.overallScore;
  res.json({
    sessionCount: history.length,
    averageScore: history.length ? Math.round(history.reduce((s, h) => s + h.overallScore, 0) / history.length) : null,
    improvement: first !== undefined && last !== undefined ? last - first : null,
    history,
  });
});

// ───── Rekomendasi latihan ─────
router.get('/recommendations', async (req, res) => {
  const status = z.enum(['SUGGESTED', 'COMPLETED']).optional().parse(req.query.status);
  res.json(
    await prisma.recommendation.findMany({
      where: { userId: req.user!.userId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      include: { exercise: true },
    }),
  );
});

// ───── Persetujuan privasi (audio / analytics) ─────
router.get('/consents', async (req, res) => {
  const rows = await prisma.userConsent.findMany({
    where: { userId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
  });
  const latest: Record<string, (typeof rows)[number]> = {};
  for (const r of rows) latest[r.consentType] ??= r;
  res.json({ current: latest, history: rows });
});

router.post('/consents', async (req, res) => {
  const body = z
    .object({
      consentType: z.enum(['AUDIO', 'ANALYTICS']),
      granted: z.boolean(),
      policyVersion: z.string().default('v1'),
    })
    .parse(req.body);
  res.status(201).json(await prisma.userConsent.create({ data: { userId: req.user!.userId, ...body } }));
});

// ───── Pengaturan privasi: berapa lama rekaman disimpan (layar "Privasi & data") ─────
router.get('/settings/privacy', async (req, res) => {
  const u = await prisma.appUser.findUniqueOrThrow({ where: { userId: req.user!.userId }, select: { audioRetentionDays: true } });
  res.json({ audioRetentionDays: u.audioRetentionDays, defaultRetentionDays: config.AUDIO_RETENTION_DAYS });
});

// 0 = hapus rekaman segera setelah dianalisis; null = ikuti default sistem
router.put('/settings/privacy', async (req, res) => {
  const { audioRetentionDays } = z
    .object({ audioRetentionDays: z.number().int().min(0).max(365).nullable() })
    .parse(req.body);
  await prisma.appUser.update({ where: { userId: req.user!.userId }, data: { audioRetentionDays } });
  res.json({ audioRetentionDays, defaultRetentionDays: config.AUDIO_RETENTION_DAYS });
});

// ───── Evaluasi manajer (bukti ROI/ROA) ─────
router.post('/manager-evaluations', requireRole('MANAGER', 'ADMIN'), async (req, res) => {
  const body = z
    .object({ employeeId: z.uuid(), score: z.number().int().min(0).max(100), notes: z.string().optional() })
    .parse(req.body);
  const employee = await prisma.appUser.findFirst({
    where: { userId: body.employeeId, organizationId: req.user!.organizationId },
  });
  if (!employee) throw new HttpError(404, 'Karyawan tidak ditemukan');
  res.status(201).json(
    await prisma.managerEvaluation.create({ data: { ...body, evaluatorId: req.user!.userId } }),
  );
});

router.get('/manager-evaluations', async (req, res) => {
  const isManager = req.user!.roles.some((r) => r === 'MANAGER' || r === 'ADMIN');
  const employeeId = z.uuid().optional().parse(req.query.employeeId);
  const rows = await prisma.managerEvaluation.findMany({
    where: isManager
      ? { employee: { organizationId: req.user!.organizationId }, ...(employeeId ? { employeeId } : {}) }
      : { employeeId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
    include: { employee: { select: { fullName: true } }, evaluator: { select: { fullName: true } } },
  });
  res.json(rows);
});

export default router;
