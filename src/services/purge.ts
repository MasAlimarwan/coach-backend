import { prisma } from '../db';
import { deleteAudio } from './storage';

/** Bersihkan catatan sesi login yang sudah dicabut / tidak aktif > 30 hari (agar tabel tidak membengkak). */
export async function cleanupAuthSessions(): Promise<number> {
  const cutoff = new Date(Date.now() - 30 * 86_400_000);
  const r = await prisma.authSession.deleteMany({
    where: { OR: [{ revokedAt: { lt: cutoff } }, { lastSeenAt: { lt: cutoff } }] },
  });
  return r.count;
}

/** Hapus file audio yang sudah melewati masa retensi (privasi karyawan). */
export async function purgeExpiredAudio(): Promise<number> {
  const due = await prisma.sessionAudio.findMany({
    where: { purgedAt: null, purgeAfter: { lte: new Date() } },
  });
  let n = 0;
  for (const a of due) {
    try {
      await deleteAudio(a.objectKey);
      await prisma.sessionAudio.update({ where: { audioId: a.audioId }, data: { purgedAt: new Date() } });
      n++;
    } catch (e) {
      console.error('Gagal menghapus audio', a.audioId, (e as Error).message);
    }
  }
  return n;
}
