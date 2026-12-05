// Manajemen pengguna & tim (ADMIN), daftar tim (MANAGER/ADMIN).
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/users', requireRole('ADMIN'), async (req, res) => {
  const users = await prisma.appUser.findMany({
    where: { organizationId: req.user!.organizationId },
    orderBy: { fullName: 'asc' },
    select: { userId: true, email: true, fullName: true, isActive: true, roles: { select: { role: true } } },
  });
  res.json(users.map((u) => ({ ...u, roles: u.roles.map((r) => r.role) })));
});

router.put('/users/:id/roles', requireRole('ADMIN'), async (req, res) => {
  const userId = z.uuid().parse(req.params.id);
  const { roles } = z.object({ roles: z.array(z.enum(['EMPLOYEE', 'MANAGER', 'ADMIN'])).min(1) }).parse(req.body);
  const user = await prisma.appUser.findFirst({ where: { userId, organizationId: req.user!.organizationId } });
  if (!user) throw new HttpError(404, 'User tidak ditemukan');
  await prisma.$transaction([
    prisma.appUserRole.deleteMany({ where: { userId } }),
    prisma.appUserRole.createMany({ data: [...new Set(roles)].map((role) => ({ userId, role })) }),
  ]);
  res.json({ userId, roles });
});

router.get('/teams', requireRole('MANAGER', 'ADMIN'), async (req, res) => {
  res.json(
    await prisma.team.findMany({
      where: { organizationId: req.user!.organizationId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { memberships: true } } },
    }),
  );
});

router.post('/teams', requireRole('ADMIN'), async (req, res) => {
  const { name } = z.object({ name: z.string().min(2) }).parse(req.body);
  res.status(201).json(await prisma.team.create({ data: { name, organizationId: req.user!.organizationId } }));
});

router.post('/teams/:id/members', requireRole('ADMIN'), async (req, res) => {
  const teamId = z.uuid().parse(req.params.id);
  const body = z.object({ userId: z.uuid(), membershipRole: z.string().default('member') }).parse(req.body);
  const orgId = req.user!.organizationId;
  const [team, user] = await Promise.all([
    prisma.team.findFirst({ where: { teamId, organizationId: orgId } }),
    prisma.appUser.findFirst({ where: { userId: body.userId, organizationId: orgId } }),
  ]);
  if (!team || !user) throw new HttpError(404, 'Tim atau user tidak ditemukan');
  res.status(201).json(
    await prisma.teamMembership.upsert({
      where: { teamId_userId: { teamId, userId: body.userId } },
      update: { membershipRole: body.membershipRole },
      create: { teamId, userId: body.userId, membershipRole: body.membershipRole },
    }),
  );
});

export default router;
