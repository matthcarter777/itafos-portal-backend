import { z } from 'zod';
import { dateSchema, listQuerySchema } from '../../shared/http/common-schemas';
import { requestKindSchema, requestStatusSchema } from './request.schemas';

const periodDate = dateSchema.refine((value) => !value.startsWith('0000-'), 'Ano invalido');
export const adminRequestQuerySchema = listQuerySchema.pick({ page: true, limit: true, q: true }).extend({
  page: listQuerySchema.shape.page.unwrap().max(1_000_000).default(1),
  status: requestStatusSchema.exclude(['DRAFT']).optional(),
  from: periodDate.optional(),
  to: periodDate.optional(),
  sort: z.enum(['asc', 'desc']).default('desc'),
}).strict().refine(({ from, to }) => !from || !to || from <= to, { path: ['to'], message: 'Periodo invalido' });

const reason = z.string().trim().min(1).max(2000);
export const approveRequestSchema = z.object({ observation: reason.optional() }).strict().default({});
export const rejectRequestSchema = z.object({ reason }).strict();

const decisionStatus = z.enum(['APPROVED', 'REJECTED']);
const validationResult = z.enum(['PASS', 'FAIL', 'PENDING']);
export const decisionValidationResultsSchema = z.array(z.object({ code: z.string(), result: validationResult }));
export const requestDecisionSchema = z.object({
  id: z.uuid(), requestId: z.uuid(), approverId: z.uuid(), status: decisionStatus,
  reason: z.string().nullable(), decidedAt: z.iso.datetime(),
});
export const requestDecisionResultSchema = requestDecisionSchema.extend({ correlationId: z.uuid() });

export const adminRequestSummarySchema = z.object({
  id: z.uuid(), protocol: z.string(), customerCnpj: z.string(), customerName: z.string().nullable(),
  matrixName: z.string().nullable(), kind: requestKindSchema, totalQuantity: z.string(),
  requestedFor: dateSchema, status: requestStatusSchema, createdAt: z.iso.datetime(),
  contactEmail: z.email().optional(),
});
export const adminRequestDetailSchema = adminRequestSummarySchema.extend({
  updatedAt: z.iso.datetime(),
  orders: z.array(z.object({
    id: z.uuid(), orderNumber: z.number().int(), customerCnpj: z.string(), customerName: z.string().nullable(),
    itemCode: z.string().nullable(), itemDescription: z.string().nullable(), requestedQuantity: z.string(),
  })),
  transport: z.object({
    transporterCnpj: z.string().nullable(), driverName: z.string().nullable(), vehiclePlate: z.string().nullable(),
  }).nullable(),
  reservations: z.array(z.object({
    id: z.uuid(), requestOrderId: z.uuid(), quantity: z.string(), status: z.string(),
    createdAt: z.iso.datetime(), releasedAt: z.iso.datetime().nullable(),
  })),
  validations: z.array(z.object({
    code: z.string(), result: validationResult, checkedAt: z.iso.datetime(),
  })).optional(),
  history: z.array(z.object({
    actorId: z.uuid().nullable(), eventType: z.string(), previousStatus: z.string().nullable(), nextStatus: z.string().nullable(),
    createdAt: z.iso.datetime(), correlationId: z.uuid().nullable(), reason: z.string().nullable(), blockedBy: z.string().nullable(),
    validations: decisionValidationResultsSchema,
  })).optional(),
  decision: requestDecisionSchema.nullable().optional(),
});
