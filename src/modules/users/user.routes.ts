import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { asyncHandler } from '../../shared/http/async-handler';
import { validate } from '../../shared/http/validation';
import { listQuerySchema, uuidParam } from '../../shared/http/common-schemas';
import { requirePermission } from '../../shared/middlewares/authz';
import { createUserSchema, updateUserSchema, assignRolesSchema, resetPasswordSchema } from './user.schemas';
import { UserController } from './user.controller';
export function userRoutes(ds: DataSource): Router {
  const router = Router();
  const controller = new UserController(ds);
  router.get('/', requirePermission('users:read'), validate({ query: listQuerySchema }), asyncHandler(controller.list));
  router.post('/', requirePermission('users:write'), validate({ body: createUserSchema }), asyncHandler(controller.create));
  router.get('/:id/permissions', requirePermission('users:read'), validate({ params: uuidParam }), asyncHandler(controller.getPermissions));
  router.get('/:id', requirePermission('users:read'), validate({ params: uuidParam }), asyncHandler(controller.get));
  router.patch('/:id', requirePermission('users:write'), validate({ params: uuidParam, body: updateUserSchema }), asyncHandler(controller.update));
  router.put('/:id/roles', requirePermission('users:write'), validate({ params: uuidParam, body: assignRolesSchema }), asyncHandler(controller.setRoles));
  router.put('/:id/password', requirePermission('users:write'), validate({ params: uuidParam, body: resetPasswordSchema }), asyncHandler(controller.resetPassword));
  router.delete('/:id', requirePermission('users:write'), validate({ params: uuidParam }), asyncHandler(controller.remove));
  return router;
}
