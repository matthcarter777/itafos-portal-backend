import { json, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { DataSource } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { validate } from '../../shared/http/validation';
import { makeDatasulClient } from '../datasul/datasul.client';
import { draftTransportSchema, finishDraftSchema, partialDraftSchema } from './request.schemas';
import { LoadingRequestService } from './request.service';

export const publicRequestsPath = '/api/v1/public/requests';

export function publicRequestRoutes(ds: DataSource, datasul = makeDatasulClient()) {
  const router = Router();
  const service = new LoadingRequestService(ds, datasul);
  const limit = (max: number) => rateLimit({
    windowMs: 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Limite de requisicoes atingido')),
  });
  const parseBody = json({ limit: '8kb' });
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/drafts', limit(10), parseBody, validate({ body: partialDraftSchema }), async (req, res) => {
    res.status(201).json(await service.createDraft(req.body));
  });
  router.put('/drafts/transport', limit(30), parseBody, validate({ body: draftTransportSchema }), async (req, res) => {
    await service.setTransport(req.body);
    res.status(204).end();
  });
  router.post('/drafts/finalize', limit(10), parseBody, validate({ body: finishDraftSchema }), async (req, res) => {
    res.json(await service.finalize(req.body.draftToken));
  });
  return router;
}
