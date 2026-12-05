import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { config } from './config';
import { errorHandler, notFound } from './errors';
import authRoutes from './routes/auth';
import exerciseRoutes from './routes/exercises';
import sessionRoutes from './routes/sessions';
import insightRoutes from './routes/insights';
import dashboardRoutes from './routes/dashboard';
import adminRoutes from './routes/admin';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // di belakang reverse proxy / PaaS
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',') }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', aiMode: config.AI_MODE }));

  // Anti brute-force: hanya login GAGAL yang dihitung (maks. 10 per 15 menit untuk kombinasi IP + email),
  // jadi karyawan satu kantor (satu IP) tidak saling mengunci dan pemakaian normal tidak terhambat.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.email ?? '').toLowerCase()}`,
    message: { error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.', code: 'TOO_MANY_ATTEMPTS' },
  });
  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Terlalu banyak pendaftaran dari alamat ini. Coba lagi nanti.', code: 'TOO_MANY_ATTEMPTS' },
  });
  app.post('/api/auth/login', loginLimiter);
  app.post('/api/auth/register', registerLimiter);
  app.use('/api/auth', authRoutes);

  app.use('/api/exercises', exerciseRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api', insightRoutes); // progress, recommendations, consents, manager-evaluations
  app.use('/api', adminRoutes); // users, teams

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
