import { prisma } from '../db';
import { config } from '../config';
import { HttpError } from '../errors';
import { signToken } from '../middleware/auth';

/**
 * Membuat sesi login baru dan mengembalikan token.
 * Jika SINGLE_DEVICE_LOGIN=true: login ditolak bila akun masih aktif di perangkat LAIN.
 * Perangkat yang sama (deviceId sama) boleh login ulang; sesi lamanya dicabut.
 */
export async function startAuthSession(userId: string, deviceId?: string): Promise<string> {
  if (config.SINGLE_DEVICE_LOGIN === 'true') {
    const since = new Date(Date.now() - config.SESSION_IDLE_HOURS * 3_600_000);
    const active = await prisma.authSession.findMany({
      where: { userId, revokedAt: null, lastSeenAt: { gte: since } },
    });
    if (active.some((s) => !deviceId || s.deviceId !== deviceId)) {
      throw new HttpError(
        409,
        'Akun sedang aktif di perangkat lain. Keluar dari perangkat tersebut atau hubungi HR.',
        'ACCOUNT_ACTIVE_ELSEWHERE',
      );
    }
    await revokeSessions(userId);
  }
  const session = await prisma.authSession.create({ data: { userId, deviceId: deviceId ?? null } });
  return signToken(userId, session.sessionId);
}

/** Cabut semua sesi login aktif milik user (opsional: kecuali satu sesi). */
export async function revokeSessions(userId: string, exceptSessionId?: string) {
  const r = await prisma.authSession.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { sessionId: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
  return r.count;
}
