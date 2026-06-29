import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config/env.js';
import type { Database } from './db/pool.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { requestId } from './middleware/request-id.js';
import { authRoutes } from './routes/auth.js';
import { orderRoutes } from './routes/orders.js';
import { podRoutes } from './routes/pod.js';
import { userRoutes } from './routes/users.js';
import { AuditService } from './services/audit.js';
import { PiiCrypto } from './services/pii.js';
import type { PodStorage } from './services/pod-storage.js';
import { TokenService } from './services/tokens.js';

export interface AppDependencies {
  config: AppConfig;
  db: Database;
  storage: PodStorage;
}

export function createApp({ config, db, storage }: AppDependencies): Express {
  const app = express();
  const audit = new AuditService(db);
  const tokens = new TokenService(config);
  const pii = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_INDEX_KEY);

  app.disable('x-powered-by');
  app.use(requestId);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(express.json({ limit: '64kb', strict: true }));

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/v1/auth', authRoutes(db, tokens, audit));
  app.use('/v1', authenticate(db, tokens));
  app.use('/v1/users', userRoutes(db, audit));
  app.use('/v1/orders', orderRoutes(db, pii, audit));
  app.use('/v1/delivery-tasks/:taskId/pod', podRoutes(db, storage, config, audit));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
