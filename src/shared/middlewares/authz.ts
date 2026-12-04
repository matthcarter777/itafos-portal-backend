import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '../errors/app-error';
import { resolveActor, type Actor } from '../../modules/auth/auth.service';
import { ApproverEntity } from '../../modules/approvers/approver.entity';

export function getActor(locals: Record<string, unknown>): Actor {
  const actor = locals.actor as Actor | undefined;
  if (!actor) throw new AppError(401, 'UNAUTHORIZED', 'Autenticacao necessaria');
  return actor;
}
export function authenticate(ds: DataSource): RequestHandler {
  return async (req, res, next) => {
    try {
      const match = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '');
      if (!match) throw new AppError(401, 'UNAUTHORIZED', 'Autenticacao Bearer necessaria');
      res.locals.actor = await resolveActor(ds, match[1]);
      next();
    } catch (error) { next(error); }
  };
}
export function requirePermission(permission: string): RequestHandler {
  return (_req, res, next) => {
    try {
      const actor = getActor(res.locals);
      if (!actor.permissions.includes(permission)) throw new AppError(403, 'FORBIDDEN', `Permissao necessaria: ${permission}`);
      next();
    } catch (error) { next(error); }
  };
}
// Contrato pronto para rotas futuras; decisao efetiva ainda depende das regras operacionais.
export function requireActiveApprover(ds: DataSource): RequestHandler {
  return async (_req, res, next) => {
    try {
      const actor = getActor(res.locals);
      if (!actor.permissions.includes('requests:approve')) throw new AppError(403, 'FORBIDDEN', 'Permissao de aprovacao necessaria');
      const configured = await ds.getRepository(ApproverEntity).findOne({ where: { userId: actor.id, isActive: true } });
      if (!configured) throw new AppError(403, 'APPROVER_NOT_CONFIGURED', 'Usuario nao configurado como aprovador ativo');
      next();
    } catch (error) { next(error); }
  };
}
