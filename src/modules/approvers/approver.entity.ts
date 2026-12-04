import { EntitySchema } from 'typeorm';
export interface Approver { id: string; userId: string; isActive: boolean; scope: Record<string, unknown>; createdAt: Date; updatedAt: Date; }
export const ApproverEntity = new EntitySchema<Approver>({ name: 'Approver', tableName: 'approvers', columns: {
  id: { type: 'uuid', primary: true }, userId: { name: 'user_id', type: 'uuid', unique: true },
  isActive: { name: 'is_active', type: 'boolean', default: true },
  scope: { type: 'jsonb', default: {} },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
} });
