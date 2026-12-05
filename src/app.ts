import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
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

  // Batasi percobaan login/register (anti brute-force)
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });
  app.use('/api/auth', authLimiter, authRoutes);

  app.use('/api/exercises', exerciseRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api', insightRoutes); // progress, recommendations, consents, manager-evaluations
  app.use('/api', adminRoutes); // users, teams

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
