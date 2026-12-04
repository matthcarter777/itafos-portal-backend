import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { DataSource } from 'typeorm';
import { validate } from '../../shared/http/validation';
import { asyncHandler } from '../../shared/http/async-handler';
import { authenticate } from '../../shared/middlewares/authz';
import { AuthController } from './auth.controller';
import { loginSchema, refreshSchema } from './auth.schemas';
export function authRoutes(ds: DataSource): Router {
  const router = Router();
  const controller = new AuthController(ds);
  const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => { res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Muitas tentativas. Tente novamente mais tarde.' } }); } });
  router.post('/login', limiter, validate({ body: loginSchema }), asyncHandler(controller.login));
  router.post('/refresh', limiter, validate({ body: refreshSchema }), asyncHandler(controller.refresh));
  // Token opaco permite logout mesmo com access token expirado.
  router.post('/logout', validate({ body: refreshSchema }), asyncHandler(controller.logout));
  router.get('/me', authenticate(ds), asyncHandler(controller.me));
  return router;
}
