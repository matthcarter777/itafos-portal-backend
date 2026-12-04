import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { AuditLogEntity, type AuditLog } from './audit.entity';
export interface AuditInput {
  actorId: string | null; action: string; entityName: string; entityId?: string | null;
  details?: Record<string, unknown>; ipAddress?: string | null;
}
export async function writeAudit(manager: EntityManager, input: AuditInput): Promise<void> {
  const entry: AuditLog = {
    id: randomUUID(), actorId: input.actorId, action: input.action, entityName: input.entityName,
    entityId: input.entityId ?? null, details: input.details ?? {}, ipAddress: input.ipAddress ?? null,
    createdAt: new Date(),
  };
  await manager.getRepository(AuditLogEntity).save(entry);
}
export async function listAudit(ds: DataSource, page: number, limit: number) {
  const [items, total] = await ds.getRepository(AuditLogEntity).findAndCount({
    order: { createdAt: 'DESC' }, skip: (page - 1) * limit, take: limit,
  });
  return { items, page, limit, total };
}
