// Dashboard agregat tim untuk HR/Manajer (fase 2).
// Privasi: hanya karyawan yang MENYETUJUI consent ANALYTICS yang datanya ikut dihitung.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { latestConsent } from '../services/consent';

const router = Router();
router.use(requireAuth, requireRole('MANAGER', 'ADMIN'));

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

function averageByDimension(runs: { scores: { score: number; scoreDimension: { code: string } }[] }[]) {
  const acc: Record<string, number[]> = {};
  for (const r of runs) for (const s of r.scores) (acc[s.scoreDimension.code] ??= []).push(s.score);
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, avg(v)]));
}

router.get('/team', async (req, res) => {
  const teamId = z.uuid().parse(req.query.teamId);
  const team = await prisma.team.findFirst({
    where: { teamId, organizationId: req.user!.organizationId },
    include: { memberships: { include: { user: { select: { userId: true, fullName: true, email: true } } } } },
  });
  if (!team) throw new HttpError(404, 'Tim tidak ditemukan');

  const members = team.memberships.map((m) => m.user);
  const consent = await latestConsent(members.map((m) => m.userId), 'ANALYTICS');
  const visibleIds = members.filter((m) => consent.get(m.userId) === true).map((m) => m.userId);

  const runs = await prisma.analysisRun.findMany({
    where: { transcription: { session: { userId: { in: visibleIds } } } },
    select: {
      overallScore: true,
      createdAt: true,
      scores: { select: { score: true, scoreDimension: { select: { code: true } } } },
      transcription: { select: { session: { select: { userId: true } } } },
    },
  });
  const byUser = new Map<string, typeof runs>();
  for (const r of runs) {
    const uid = r.transcription.session.userId;
    byUser.set(uid, [...(byUser.get(uid) ?? []), r]);
  }

  res.json({
    team: { teamId: team.teamId, name: team.name },
    memberCount: members.length,
    consentedCount: visibleIds.length,
    teamAverage: { overallScore: avg(runs.map((r) => r.overallScore)), dimensions: averageByDimension(runs) },
    members: members.map((m) => {
      if (consent.get(m.userId) !== true) return { ...m, consented: false };
      const rs = byUser.get(m.userId) ?? [];
      return {
        ...m,
        consented: true,
        sessionCount: rs.length,
        averageOverall: avg(rs.map((r) => r.overallScore)),
        averageByDimension: averageByDimension(rs),
        lastPracticeAt: rs.length ? rs.map((r) => r.createdAt).sort().at(-1) : null,
      };
    }),
  });
});

export default router;
