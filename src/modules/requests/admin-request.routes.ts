import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { uuidParam } from '../../shared/http/common-schemas';
import { validate } from '../../shared/http/validation';
import { getActor, requirePermission } from '../../shared/middlewares/authz';
import { makeDatasulClient } from '../datasul/datasul.client';
import { adminRequestQuerySchema, approveRequestSchema, rejectRequestSchema } from './admin-request.schemas';
import { AdminRequestService } from './admin-request.service';
import { RequestDecisionService } from './request-decision.service';

export const adminRequestsPath = '/api/v1/admin/requests';

export function adminRequestRoutes(ds: DataSource) {
  const router = Router();
  const reader = new AdminRequestService(ds);
  const decisions = new RequestDecisionService(ds, makeDatasulClient());
  router.use((_req, res, next) => {
    const id = randomUUID();
    res.locals.correlationId = id;
    res.set({ 'X-Request-Id': id, 'Cache-Control': 'no-store' });
    next();
  });
  router.get('/', requirePermission('requests:read'), async (req, res) => {
    res.json(await reader.list(adminRequestQuerySchema.parse(req.query), getActor(res.locals).permissions));
  });
  router.get('/:id', requirePermission('requests:read'), validate({ params: uuidParam }), async (req, res) => {
    res.json(await reader.detail(String(req.params.id), getActor(res.locals).permissions));
  });
  router.post('/:id/approve', requirePermission('requests:approve'), validate({ params: uuidParam, body: approveRequestSchema }), async (req, res) => {
    res.json(await decisions.decide(String(req.params.id), { status: 'APPROVED', reason: req.body.observation ?? null }, {
      actorId: getActor(res.locals).id, correlationId: res.locals.correlationId,
    }));
  });
  router.post('/:id/reject', requirePermission('requests:reject'), validate({ params: uuidParam, body: rejectRequestSchema }), async (req, res) => {
    res.json(await decisions.decide(String(req.params.id), { status: 'REJECTED', reason: req.body.reason }, {
      actorId: getActor(res.locals).id, correlationId: res.locals.correlationId,
    }));
  });
  return router;
}
