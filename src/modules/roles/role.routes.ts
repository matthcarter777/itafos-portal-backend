import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { asyncHandler } from '../../shared/http/async-handler';
import { validate } from '../../shared/http/validation';
import { uuidParam } from '../../shared/http/common-schemas';
import { requirePermission } from '../../shared/middlewares/authz';
import { createRoleSchema, rolePermissionsSchema } from './role.schemas';
import { RoleController } from './role.controller';
export function roleRoutes(ds: DataSource): Router {
  const router = Router(); const controller = new RoleController(ds);
  router.get('/', requirePermission('roles:read'), asyncHandler(controller.list));
  router.post('/', requirePermission('roles:write'), validate({ body: createRoleSchema }), asyncHandler(controller.create));
  router.get('/:id/permissions', requirePermission('roles:read'), validate({ params: uuidParam }), asyncHandler(controller.permissions));
  router.put('/:id/permissions', requirePermission('roles:write'), validate({ params: uuidParam, body: rolePermissionsSchema }), asyncHandler(controller.setPermissions));
  return router;
}
