// Manajemen pengguna & tim (ADMIN), daftar tim (MANAGER/ADMIN).
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';
import { revokeSessions } from '../services/authSession';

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

const tempPassword = () => randomBytes(9).toString('base64url'); // 12 karakter acak
const roleEnum = z.enum(['EMPLOYEE', 'MANAGER', 'ADMIN']);

// HR membuat akun karyawan. Jika password tidak diisi, dibuat sandi sementara (ditampilkan SEKALI).
router.post('/users', requireRole('ADMIN'), async (req, res) => {
  const body = z
    .object({
      email: z.email().transform((e) => e.toLowerCase()),
      fullName: z.string().trim().min(2).max(100),
      password: z.string().min(8).optional(),
      roles: z.array(roleEnum).min(1).default(['EMPLOYEE']),
    })
    .parse(req.body);
  const organizationId = req.user!.organizationId;
  const exists = await prisma.appUser.findUnique({ where: { organizationId_email: { organizationId, email: body.email } } });
  if (exists) throw new HttpError(409, 'Email sudah terdaftar');

  const password = body.password ?? tempPassword();
  const roles = [...new Set(body.roles)];
  const user = await prisma.appUser.create({
    data: {
      organizationId,
      email: body.email,
      fullName: body.fullName,
      passwordHash: await bcrypt.hash(password, 10),
      roles: { create: roles.map((role) => ({ role })) },
    },
  });
  res.status(201).json({
    userId: user.userId,
    email: user.email,
    fullName: user.fullName,
    roles,
    ...(body.password ? {} : { temporaryPassword: password }),
  });
});

// Reset sandi oleh HR ("Silakan hubungi HR untuk mereset"). Sandi sementara ditampilkan SEKALI.
router.post('/users/:id/reset-password', requireRole('ADMIN'), async (req, res) => {
  const userId = z.uuid().parse(req.params.id);
  const user = await prisma.appUser.findFirst({ where: { userId, organizationId: req.user!.organizationId } });
  if (!user) throw new HttpError(404, 'User tidak ditemukan');
  const password = tempPassword();
  await prisma.appUser.update({ where: { userId }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  await revokeSessions(userId);
  res.json({ userId, email: user.email, temporaryPassword: password });
});

// Paksa keluar dari semua perangkat (mis. akun "aktif di perangkat lain" karena HP hilang)
router.post('/users/:id/revoke-sessions', requireRole('ADMIN'), async (req, res) => {
  const userId = z.uuid().parse(req.params.id);
  const user = await prisma.appUser.findFirst({ where: { userId, organizationId: req.user!.organizationId } });
  if (!user) throw new HttpError(404, 'User tidak ditemukan');
  res.json({ userId, revoked: await revokeSessions(userId) });
});

// Aktif/nonaktifkan akun (akun nonaktif langsung ditolak walau tokennya belum kedaluwarsa)
router.put('/users/:id/active', requireRole('ADMIN'), async (req, res) => {
  const userId = z.uuid().parse(req.params.id);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  if (userId === req.user!.userId) throw new HttpError(400, 'Tidak bisa menonaktifkan akun sendiri');
  const user = await prisma.appUser.findFirst({ where: { userId, organizationId: req.user!.organizationId } });
  if (!user) throw new HttpError(404, 'User tidak ditemukan');
  await prisma.appUser.update({ where: { userId }, data: { isActive } });
  res.json({ userId, isActive });
});

router.put('/users/:id/roles',requireRole('ADMIN'), async (req, res) => {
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
