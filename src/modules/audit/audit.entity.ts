import { EntitySchema } from 'typeorm';
export interface AuditLog { id: string; actorId: string | null; action: string; entityName: string; entityId: string | null; details: Record<string, unknown>; createdAt: Date; ipAddress: string | null; }
export const AuditLogEntity = new EntitySchema<AuditLog>({ name: 'AuditLog', tableName: 'audit_logs', columns: {
  id: { type: 'uuid', primary: true }, actorId: { name: 'actor_id', type: 'uuid', nullable: true },
  action: { type: 'varchar', length: 100 }, entityName: { name: 'entity_name', type: 'varchar', length: 100 },
  entityId: { name: 'entity_id', type: 'uuid', nullable: true },
  details: { type: 'jsonb', default: {} }, createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  ipAddress: { name: 'ip_address', type: 'varchar', length: 64, nullable: true },
} });
