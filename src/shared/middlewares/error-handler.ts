import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { QueryFailedError } from 'typeorm';
import { AppError } from '../errors/app-error';
import { logger } from '../../config/logger';

export const notFound: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `Rota nao encontrada: ${req.method} ${req.path}`));
};
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof SyntaxError && 'type' in error && (error as SyntaxError & { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON invalido' } });
    return;
  }
  if (error instanceof Error && 'type' in error && error.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Corpo da requisicao excede o limite' } });
    return;
  }
  if (error instanceof ZodError) {
    res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Entrada invalida', details: error.issues.map(({ path, code, message }) => ({ path: path.join('.'), code, message })) } });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } });
    return;
  }
  if (error instanceof QueryFailedError) {
    const driverError = error.driverError as { code?: string };
    if (driverError.code === '23505') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'Registro duplicado' } });
      return;
    }
    if (driverError.code === '23503') {
      res.status(409).json({ error: { code: 'FK_CONFLICT', message: 'Registro referenciado ou referencia invalida' } });
      return;
    }
  }
  logger.error({ errorType: error instanceof Error ? error.name : typeof error }, 'Falha nao tratada (detalhes internos omitidos)');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor' } });
};
