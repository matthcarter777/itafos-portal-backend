import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { asyncHandler } from '../../shared/http/async-handler';
import { requirePermission } from '../../shared/middlewares/authz';
import { PermissionController } from './permission.controller';
export function permissionRoutes(ds: DataSource): Router {
  const router = Router(); const controller = new PermissionController(ds);
  router.get('/', requirePermission('permissions:read'), asyncHandler(controller.list));
  return router;
}
