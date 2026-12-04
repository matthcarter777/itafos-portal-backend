import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { asyncHandler } from '../../shared/http/async-handler';
import { validate } from '../../shared/http/validation';
import { listQuerySchema } from '../../shared/http/common-schemas';
import { requirePermission } from '../../shared/middlewares/authz';
import { AuditController } from './audit.controller';
export function auditRoutes(ds: DataSource): Router {
  const router = Router(); const controller = new AuditController(ds);
  router.get('/', requirePermission('audit:read'), validate({ query: listQuerySchema }), asyncHandler(controller.list));
  return router;
}
