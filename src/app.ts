import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import type { DataSource } from 'typeorm';
import { getConfig } from './config/env';
import { logger } from './config/logger';
import { openApiDocument } from './docs';
import { AppError } from './shared/errors/app-error';
import { notFound, errorHandler } from './shared/middlewares/error-handler';
import { authenticate } from './shared/middlewares/authz';
import { authRoutes } from './modules/auth/auth.routes';
import { userRoutes } from './modules/users/user.routes';
import { roleRoutes } from './modules/roles/role.routes';
import { permissionRoutes } from './modules/permissions/permission.routes';
import { approverRoutes } from './modules/approvers/approver.routes';
import { auditRoutes } from './modules/audit/audit.routes';
import { publicRequestRoutes, publicRequestsPath } from './modules/requests/request.routes';
import { adminRequestRoutes, adminRequestsPath } from './modules/requests/admin-request.routes';

export function createApp(ds: DataSource): Express {
  const cfg = getConfig();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.TRUST_PROXY);
  app.use(pinoHttp({ logger }));
  // Swagger protegido antes do stack principal; outros endpoints recebem CSP estrita do Helmet.
  const docsEnabled = cfg.NODE_ENV !== 'production' || cfg.DOCS_ENABLED === 'true';
  if (docsEnabled) {
    const docs = express.Router();
    docs.use((req, _res, next) => {
      if (cfg.NODE_ENV === 'production') {
        const allowed = cfg.DOCS_IP_ALLOWLIST.split(',').map((ip) => ip.trim());
        if (!allowed.includes(req.ip ?? '')) return next(new AppError(403, 'DOCS_FORBIDDEN', 'Documentacao nao autorizada'));
      }
      next();
    });
    docs.get('/openapi.json', (_req, res) => { res.json(openApiDocument); });
    docs.use('/', swaggerUi.serve, swaggerUi.setup(openApiDocument, { explorer: false }));
    app.use('/api/docs', docs);
  }
  app.use(helmet());
  const allowedOrigins = cfg.CORS_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean);
  app.use(cors({ origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new AppError(403, 'CORS_DENIED', 'Origem nao permitida'));
  } }));
  app.use(publicRequestsPath, publicRequestRoutes(ds));
  app.use(express.json({ limit: '128kb' }));
  app.get('/health/live', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/health/ready', async (_req, res) => {
    try { await ds.query('SELECT 1'); res.json({ status: 'ready' }); }
    catch { res.status(503).json({ error: { code: 'DB_UNAVAILABLE', message: 'Banco indisponivel' } }); }
  });
  app.use('/api/v1/admin/auth', authRoutes(ds));
  app.use('/api/v1/admin/users', authenticate(ds), userRoutes(ds));
  app.use('/api/v1/admin/roles', authenticate(ds), roleRoutes(ds));
  app.use('/api/v1/admin/permissions', authenticate(ds), permissionRoutes(ds));
  app.use('/api/v1/admin/approvers', authenticate(ds), approverRoutes(ds));
  app.use('/api/v1/admin/audit', authenticate(ds), auditRoutes(ds));
  app.use(adminRequestsPath, authenticate(ds), adminRequestRoutes(ds));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
