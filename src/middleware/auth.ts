import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config';
import { prisma } from '../db';
import { HttpError } from '../errors';

export interface AuthUser {
  userId: string;
  organizationId: string;
  roles: Role[];
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(userId: string, sessionId: string): string {
  return jwt.sign({ userId, sid: sessionId }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

// Setiap request dicek ke database: sesi login belum dicabut, akun aktif, dan peran terbaru.
// Jadi logout, pencabutan oleh HR, penonaktifan akun, dan perubahan peran langsung berlaku.
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Token tidak ditemukan');

  let payload: { userId?: string; sid?: string };
  try {
    payload = jwt.verify(header.slice(7), config.JWT_SECRET) as { userId?: string; sid?: string };
  } catch {
    throw new HttpError(401, 'Token tidak valid atau kedaluwarsa');
  }
  if (!payload.userId || !payload.sid) throw new HttpError(401, 'Sesi login lama. Silakan login ulang.', 'SESSION_REVOKED');

  const session = await prisma.authSession.findUnique({
    where: { sessionId: payload.sid },
    include: {
      user: { select: { userId: true, organizationId: true, isActive: true, roles: { select: { role: true } } } },
    },
  });
  if (!session || session.userId !== payload.userId || session.revokedAt) {
    throw new HttpError(401, 'Sesi berakhir. Silakan login ulang.', 'SESSION_REVOKED');
  }
  if (!session.user.isActive) throw new HttpError(401, 'Akun tidak aktif. Hubungi HR.');

  // Catat aktivitas terakhir (maks. sekali per menit agar tidak membebani database)
  if (Date.now() - session.lastSeenAt.getTime() > 60_000) {
    prisma.authSession
      .update({ where: { sessionId: session.sessionId }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }

  req.user = {
    userId: session.user.userId,
    organizationId: session.user.organizationId,
    roles: session.user.roles.map((r) => r.role),
    sessionId: session.sessionId,
  };
  next();
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user?.roles.some((r) => roles.includes(r))) throw new HttpError(403, 'Akses ditolak');
    next();
  };
