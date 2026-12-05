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
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ ...user }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

// Peran & status aktif selalu dibaca dari database, jadi akun yang dinonaktifkan HR
// atau peran yang diubah berlaku langsung (tidak menunggu token kedaluwarsa).
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Token tidak ditemukan');
  let userId: string;
  try {
    userId = (jwt.verify(header.slice(7), config.JWT_SECRET) as unknown as AuthUser).userId;
  } catch {
    throw new HttpError(401, 'Token tidak valid atau kedaluwarsa');
  }
  const user = await prisma.appUser.findUnique({
    where: { userId },
    select: { userId: true, organizationId: true, isActive: true, roles: { select: { role: true } } },
  });
  if (!user || !user.isActive) throw new HttpError(401, 'Akun tidak aktif. Hubungi HR.');
  req.user = { userId: user.userId, organizationId: user.organizationId, roles: user.roles.map((r) => r.role) };
  next();
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user?.roles.some((r) => roles.includes(r))) throw new HttpError(403, 'Akses ditolak');
    next();
  };
