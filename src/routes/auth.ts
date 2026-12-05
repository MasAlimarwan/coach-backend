import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db';
import { config } from '../config';
import { HttpError } from '../errors';
import { requireAuth } from '../middleware/auth';
import { revokeSessions, startAuthSession } from '../services/authSession';

const router = Router();

const deviceId = z.string().trim().min(1).max(100).optional();

const registerSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Password minimal 8 karakter'),
  fullName: z.string().min(2),
  deviceId,
});

// Pendaftaran mandiri masuk ke organisasi default (pertama) dengan peran EMPLOYEE.
router.post('/register', async (req, res) => {
  if (config.ALLOW_SELF_REGISTRATION !== 'true') {
    throw new HttpError(403, 'Pendaftaran mandiri dinonaktifkan. Akun dibuat oleh tim HR.');
  }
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
  const token = await startAuthSession(user.userId, body.deviceId);
  res.status(201).json({
    token,
    user: { userId: user.userId, email: user.email, fullName: user.fullName, roles: ['EMPLOYEE'] },
  });
});

const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
  deviceId, // ID unik per instalasi aplikasi; wajib dikirim agar login ulang di perangkat yang sama tidak dianggap perangkat lain
});

router.post('/login', async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await prisma.appUser.findFirst({ where: { email: body.email }, include: { roles: true } });
  const ok = user && user.isActive && (await bcrypt.compare(body.password, user.passwordHash));
  if (!user || !ok) throw new HttpError(401, 'Email atau password salah');
  const roles = user.roles.map((r) => r.role);
  res.json({
    token: await startAuthSession(user.userId, body.deviceId),
    user: { userId: user.userId, email: user.email, fullName: user.fullName, roles },
  });
});

// Keluar: sesi login ini dicabut, sehingga akun bebas dipakai di perangkat lain.
router.post('/logout', requireAuth, async (req, res) => {
  await prisma.authSession.update({ where: { sessionId: req.user!.sessionId }, data: { revokedAt: new Date() } });
  res.json({ message: 'Berhasil keluar' });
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

// Edit profil (layar E2). Email adalah identitas login yang dikelola HR, jadi hanya nama yang bisa diubah.
router.put('/me', requireAuth, async (req, res) => {
  const { fullName } = z.object({ fullName: z.string().trim().min(2).max(100) }).parse(req.body);
  const user = await prisma.appUser.update({
    where: { userId: req.user!.userId },
    data: { fullName },
    select: { userId: true, email: true, fullName: true },
  });
  res.json(user);
});

// Ubah kata sandi (layar E3). Perangkat lain otomatis keluar.
router.post('/change-password', requireAuth, async (req, res) => {
  const body = z
    .object({ currentPassword: z.string().min(1), newPassword: z.string().min(8, 'Kata sandi baru minimal 8 karakter') })
    .parse(req.body);
  const user = await prisma.appUser.findUnique({ where: { userId: req.user!.userId } });
  // 400 (bukan 401) agar aplikasi tidak mengira sesi login berakhir
  if (!user || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
    throw new HttpError(400, 'Kata sandi lama salah', 'WRONG_CURRENT_PASSWORD');
  }
  if (body.currentPassword === body.newPassword) {
    throw new HttpError(400, 'Kata sandi baru harus berbeda dari yang lama', 'SAME_PASSWORD');
  }
  await prisma.appUser.update({
    where: { userId: user.userId },
    data: { passwordHash: await bcrypt.hash(body.newPassword, 10) },
  });
  await revokeSessions(user.userId, req.user!.sessionId);
  res.json({ message: 'Kata sandi berhasil diubah' });
});

export default router;
