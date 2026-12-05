import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config';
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

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Token tidak ditemukan');
  try {
    const p = jwt.verify(header.slice(7), config.JWT_SECRET) as unknown as AuthUser;
    req.user = { userId: p.userId, organizationId: p.organizationId, roles: p.roles };
    next();
  } catch {
    throw new HttpError(401, 'Token tidak valid atau kedaluwarsa');
  }
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user?.roles.some((r) => roles.includes(r))) throw new HttpError(403, 'Akses ditolak');
    next();
  };
