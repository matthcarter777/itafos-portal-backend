import { z } from 'zod';
import { isValidCnpj, normalizeCnpj } from '../security/cnpj';
export const uuidParam = z.object({ id: z.uuid() });
export const cnpjSchema = z.string().transform(normalizeCnpj).refine(isValidCnpj, 'CNPJ invalido');
export const orderNumberSchema = z.coerce.number<string | number>().int().positive().max(999999999);
export const quantitySchema = z.coerce.string<string | number>().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/, 'Quantidade decimal invalida').refine((s) => Number(s) > 0, 'Quantidade deve ser positiva');
export const dateSchema = z.iso.date();
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  active: z.enum(['true', 'false']).optional(),
});
