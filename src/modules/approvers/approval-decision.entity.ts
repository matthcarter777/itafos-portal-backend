import { EntitySchema } from 'typeorm';
export interface ApprovalDecision { id: string; requestId: string; approverId: string; decision: string; reason: string | null; createdAt: Date; }
export const ApprovalDecisionEntity = new EntitySchema<ApprovalDecision>({ name: 'ApprovalDecision', tableName: 'approval_decisions', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid' },
  approverId: { name: 'approver_id', type: 'uuid' }, decision: { type: 'varchar', length: 20 },
  reason: { type: 'text', nullable: true }, createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
} });
