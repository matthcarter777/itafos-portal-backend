import { z } from 'zod';
import { cnpjSchema, dateSchema, orderNumberSchema, quantitySchema } from '../../shared/http/common-schemas';
export const requestKindSchema = z.enum(['PARCIAL', 'FINAL_SALDO']);
export const requestStatusSchema = z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'LOADING', 'FINALIZED', 'CANCELLED']);
const formattedCnpjSchema = z.string().regex(/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/).pipe(cnpjSchema);
export const orderReferenceSchema = z.object({
  cnpj: formattedCnpjSchema,
  orderNumber: z.union([z.number().int().positive().max(999999999), z.string().regex(/^\d{1,9}$/)]).pipe(orderNumberSchema),
}).strict();
export const partialDraftSchema = z.object({
  kind: z.literal('PARCIAL'),
  customerEmail: z.email().max(254),
  requestedFor: dateSchema.refine((value) => !value.startsWith('0000-'), 'Ano invalido'),
  requestedQuantity: z.union([z.string(), z.number()]).pipe(quantitySchema)
    .meta({ description: 'Volume positivo em toneladas, com ate 12 digitos inteiros e 4 casas decimais.' }),
  orders: z.tuple([orderReferenceSchema]).meta({ minItems: 1, maxItems: 1 }),
}).strict();
export const draftRequestSchema = z.discriminatedUnion('kind', [
  partialDraftSchema,
  z.object({
    kind: z.literal('FINAL_SALDO'), customerEmail: z.email(), requestedFor: dateSchema,
    orders: z.array(orderReferenceSchema).min(1).max(20),
  }).strict(),
]);

const draftTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const finishDraftSchema = z.object({ draftToken: draftTokenSchema }).strict();
export const draftTransportSchema = finishDraftSchema.extend({
  transporterCnpj: formattedCnpjSchema,
  driverName: z.string().trim().min(2).max(160).regex(/^[^\p{Cc}]+$/u),
  vehiclePlate: z.string().trim().regex(/^[a-z]{3}-?\d[a-z\d]\d{2}$/i)
    .transform((value) => value.replace('-', '').toUpperCase()),
});
export const createdDraftSchema = z.object({
  draftToken: draftTokenSchema, expiresAt: z.iso.datetime(), status: z.literal('DRAFT'),
});
export const submittedRequestSchema = z.object({
  protocol: z.string(), status: z.literal('PENDING_APPROVAL'),
});
