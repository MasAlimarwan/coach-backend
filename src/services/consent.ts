import type { ConsentType } from '@prisma/client';
import { prisma } from '../db';

/** Status persetujuan TERBARU tiap user (true = sedang menyetujui). */
export async function latestConsent(userIds: string[], type: ConsentType): Promise<Map<string, boolean>> {
  const rows = await prisma.userConsent.findMany({
    where: { userId: { in: userIds }, consentType: type },
    orderBy: { createdAt: 'desc' },
  });
  const map = new Map<string, boolean>();
  for (const r of rows) if (!map.has(r.userId)) map.set(r.userId, r.granted);
  return map;
}

export async function hasConsent(userId: string, type: ConsentType): Promise<boolean> {
  return (await latestConsent([userId], type)).get(userId) === true;
}
