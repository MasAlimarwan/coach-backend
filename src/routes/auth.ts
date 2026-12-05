import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { requireAuth, signToken } from '../middleware/auth';

const router = Router();

const registerSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Password minimal 8 karakter'),
  fullName: z.string().min(2),
});

// Pendaftaran mandiri masuk ke organisasi default (pertama) dengan peran EMPLOYEE.
router.post('/register', async (req, res) => {
  const body = registerSchema.parse(req.body);
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!org) throw new HttpError(500, 'Organisasi belum disiapkan (jalankan npm run db:seed)');

  const exists = await prisma.appUser.findUnique({
    where: { organizationId_email: { organizationId: org.organizationId, email: body.email } },
  });
  if (exists) throw new HttpError(409, 'Email sudah terdaftar');

  const user = await prisma.appUser.create({
    data: {
      organizationId: org.organizationId,
      email: body.email,
      fullName: body.fullName,
      passwordHash: await bcrypt.hash(body.password, 10),
      roles: { create: { role: 'EMPLOYEE' } },
    },
  });
  const token = signToken({ userId: user.userId, organizationId: user.organizationId, roles: ['EMPLOYEE'] });
  res.status(201).json({
    token,
    user: { userId: user.userId, email: user.email, fullName: user.fullName, roles: ['EMPLOYEE'] },
  });
});

const loginSchema = z.object({ email: z.email().transform((e) => e.toLowerCase()), password: z.string().min(1) });

router.post('/login', async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await prisma.appUser.findFirst({ where: { email: body.email }, include: { roles: true } });
  const ok = user && user.isActive && (await bcrypt.compare(body.password, user.passwordHash));
  if (!user || !ok) throw new HttpError(401, 'Email atau password salah');
  const roles = user.roles.map((r) => r.role);
  res.json({
    token: signToken({ userId: user.userId, organizationId: user.organizationId, roles }),
    user: { userId: user.userId, email: user.email, fullName: user.fullName, roles },
  });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.appUser.findUnique({
    where: { userId: req.user!.userId },
    select: {
      userId: true,
      email: true,
      fullName: true,
      organization: { select: { organizationId: true, name: true, timezone: true } },
      roles: { select: { role: true } },
      memberships: { select: { membershipRole: true, team: { select: { teamId: true, name: true } } } },
    },
  });
  if (!user) throw new HttpError(404, 'User tidak ditemukan');
  res.json({ ...user, roles: user.roles.map((r) => r.role) });
});

export default router;
