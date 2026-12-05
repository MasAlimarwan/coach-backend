import { prisma } from '../db';
import { deleteAudio } from './storage';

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
