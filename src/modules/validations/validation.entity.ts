import { EntitySchema } from 'typeorm';
export interface RequestValidation { id: string; requestId: string; validationCode: string; result: string; evidence: Record<string, unknown>; checkedAt: Date; }
export const RequestValidationEntity = new EntitySchema<RequestValidation>({ name: 'RequestValidation', tableName: 'request_validations', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid' },
  validationCode: { name: 'validation_code', type: 'varchar', length: 80 },
  result: { type: 'varchar', length: 20 }, evidence: { type: 'jsonb', default: {} },
  checkedAt: { name: 'checked_at', type: 'timestamptz', createDate: true },
} });
