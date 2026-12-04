import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { asyncHandler } from '../../shared/http/async-handler';
import { validate } from '../../shared/http/validation';
import { uuidParam } from '../../shared/http/common-schemas';
import { requirePermission } from '../../shared/middlewares/authz';
import { configureApproverSchema } from './approver.schemas';
import { ApproverController } from './approver.controller';
export function approverRoutes(ds: DataSource): Router {
  const router = Router(); const controller = new ApproverController(ds);
  router.get('/', requirePermission('approvers:read'), asyncHandler(controller.list));
  router.put('/:id', requirePermission('approvers:write'), validate({ params: uuidParam, body: configureApproverSchema }), asyncHandler(controller.configure));
  return router;
}
