import cors from 'cors';
import express from 'express';
import { config } from './config';
import { errorHandler } from './middleware/error';
import authRoutes from './routes/auth';
import eventRoutes from './routes/events';
import jobRoutes from './routes/jobs';

export function createApp() {
  const app = express();
  app.use(
    cors({
      origin: config.corsOrigin,
      exposedHeaders: ['Retry-After', 'Location', 'Idempotent-Replay', 'X-RateLimit-Remaining'],
    }),
  );
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/jobs', jobRoutes);
  app.use('/api/events', eventRoutes);

  app.use(errorHandler);
  return app;
}
