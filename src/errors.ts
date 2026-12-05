import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Input tidak valid',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: `Upload gagal: ${err.message}` });
  }
  // Kesalahan dari pembaca body JSON (Express)
  const type = (err as { type?: string } | null)?.type;
  if (type === 'entity.parse.failed') return res.status(400).json({ error: 'Format JSON tidak valid' });
  if (type === 'entity.too.large') return res.status(413).json({ error: 'Data yang dikirim terlalu besar' });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server' });
}
