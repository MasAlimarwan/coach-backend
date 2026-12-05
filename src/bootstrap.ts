// Data awal yang dibutuhkan sistem. Idempotent: aman dijalankan setiap server menyala.
//  - Selalu: organisasi, dimensi skor, latihan contoh.
//  - Jika ADMIN_EMAIL + ADMIN_PASSWORD diisi: akun admin pertama.
//  - Jika demo=true (SEED_DEMO=true atau npm run db:seed): akun demo + tim + consent.
import bcrypt from 'bcryptjs';
import type { Role } from '@prisma/client';
import { prisma } from './db';
import { config } from './config';

export const DEMO_PASSWORD = 'Demo12345!';

const dimensions = [
  { code: 'clarity', name: 'Kejelasan' },
  { code: 'structure', name: 'Struktur' },
  { code: 'pace', name: 'Tempo' },
  { code: 'confidence', name: 'Kepercayaan Diri' },
];

const exercises = [
  { title: 'Perkenalan Diri 1 Menit', difficultyLevel: 1, instructions: 'Perkenalkan diri Anda secara singkat: nama, peran, dan satu pencapaian terbaru. Targetkan 1 menit.' },
  { title: 'Ceritakan Hari Kerja Anda', difficultyLevel: 1, instructions: 'Ceritakan apa yang Anda kerjakan kemarin dengan urutan yang jelas: awal, tengah, akhir.' },
  { title: 'Menjelaskan Konsep Sulit', difficultyLevel: 2, instructions: 'Jelaskan satu konsep teknis di bidang Anda kepada orang awam, tanpa istilah rumit. Targetkan 2 menit.' },
  { title: 'Update Progres ke Atasan', difficultyLevel: 2, instructions: 'Sampaikan update progres proyek: yang selesai, kendala, dan langkah berikutnya.' },
  { title: 'Pitch Ide 2 Menit', difficultyLevel: 3, instructions: 'Yakinkan pendengar mengapa ide Anda layak didanai. Gunakan struktur masalah, solusi, dampak.' },
  { title: 'Menyampaikan Kabar Buruk', difficultyLevel: 3, instructions: 'Sampaikan keterlambatan proyek kepada klien dengan jujur, empatik, dan menawarkan solusi.' },
  { title: 'Negosiasi Tenggat', difficultyLevel: 4, instructions: 'Negosiasikan perpanjangan tenggat dengan tetap menjaga hubungan baik dan kredibilitas.' },
  { title: 'Presentasi Eksekutif 3 Menit', difficultyLevel: 5, instructions: 'Presentasikan rekomendasi strategis kepada jajaran direksi: ringkas, berbasis data, dan tegas.' },
];

async function ensureUser(organizationId: string, email: string, fullName: string, password: string, roles: Role[]) {
  const existing = await prisma.appUser.findUnique({ where: { organizationId_email: { organizationId, email } } });
  const user =
    existing ??
    (await prisma.appUser.create({
      data: { organizationId, email, fullName, passwordHash: await bcrypt.hash(password, 10) },
    }));
  for (const role of roles) {
    await prisma.appUserRole.upsert({
      where: { userId_role: { userId: user.userId, role } },
      update: {},
      create: { userId: user.userId, role },
    });
  }
  return user;
}

export async function bootstrap({ demo }: { demo: boolean }) {
  const org =
    (await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } })) ??
    (await prisma.organization.create({ data: { name: config.ORGANIZATION_NAME } }));

  for (const d of dimensions) {
    await prisma.scoreDimension.upsert({ where: { code: d.code }, update: { name: d.name }, create: d });
  }
  for (const e of exercises) {
    if (!(await prisma.exercise.findFirst({ where: { title: e.title } }))) await prisma.exercise.create({ data: e });
  }

  if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) {
    await ensureUser(org.organizationId, config.ADMIN_EMAIL.toLowerCase(), 'Administrator', config.ADMIN_PASSWORD, ['ADMIN']);
  }

  if (demo) {
    await ensureUser(org.organizationId, 'admin@demo.id', 'Admin Demo', DEMO_PASSWORD, ['ADMIN']);
    const manager = await ensureUser(org.organizationId, 'manager@demo.id', 'Manajer Demo', DEMO_PASSWORD, ['MANAGER']);
    const employee = await ensureUser(org.organizationId, 'karyawan@demo.id', 'Karyawan Demo', DEMO_PASSWORD, ['EMPLOYEE']);

    const team =
      (await prisma.team.findFirst({ where: { organizationId: org.organizationId, name: 'Tim Penjualan' } })) ??
      (await prisma.team.create({ data: { organizationId: org.organizationId, name: 'Tim Penjualan' } }));
    for (const [u, membershipRole] of [[manager, 'lead'], [employee, 'member']] as const) {
      await prisma.teamMembership.upsert({
        where: { teamId_userId: { teamId: team.teamId, userId: u.userId } },
        update: {},
        create: { teamId: team.teamId, userId: u.userId, membershipRole },
      });
    }
    for (const consentType of ['AUDIO', 'ANALYTICS'] as const) {
      if (!(await prisma.userConsent.findFirst({ where: { userId: employee.userId, consentType } }))) {
        await prisma.userConsent.create({ data: { userId: employee.userId, consentType, granted: true, policyVersion: 'v1' } });
      }
    }
  }
  return org;
}
