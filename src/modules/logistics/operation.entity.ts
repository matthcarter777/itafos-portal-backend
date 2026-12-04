import { EntitySchema } from 'typeorm';
export interface LoadingOperation { id: string; requestId: string; scheduledFor: Date | null; startedAt: Date | null; finishedAt: Date | null; operatorId: string | null; status: string; createdAt: Date; updatedAt: Date; }
export const LoadingOperationEntity = new EntitySchema<LoadingOperation>({ name: 'LoadingOperation', tableName: 'loading_operations', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid' },
  scheduledFor: { name: 'scheduled_for', type: 'timestamptz', nullable: true },
  startedAt: { name: 'started_at', type: 'timestamptz', nullable: true },
  finishedAt: { name: 'finished_at', type: 'timestamptz', nullable: true },
  operatorId: { name: 'operator_id', type: 'uuid', nullable: true },
  status: { type: 'varchar', length: 30 }, createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
} });
