import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { UserEntity } from '../users/user.entity';
import { getUserPermissionCodes } from '../permissions/permission.service';
import { ApproverEntity, type Approver } from './approver.entity';
import { writeAudit } from '../audit/audit.service';
export class ApproverService {
  constructor(private readonly ds: DataSource) {}
  async list() { return this.ds.getRepository(ApproverEntity).find({ order: { createdAt: 'ASC' } }); }
  async configure(userId: string, isActive: boolean, scope: Record<string, unknown>, actorId: string) {
    await this.ds.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOneBy({ id: userId });
      if (!user || !user.isActive || user.deletedAt) throw new AppError(422, 'INVALID_APPROVER', 'Usuario inexistente ou inativo');
      const permissions = isActive ? await getUserPermissionCodes(manager, userId) : [];
      if (isActive && !permissions.includes('requests:approve') && !permissions.includes('requests:reject')) {
        throw new AppError(422, 'MISSING_APPROVER_PERMISSION', 'Usuario nao tem permissao para decidir solicitacoes');
      }
      const repo = manager.getRepository(ApproverEntity);
      const existing = await repo.findOneBy({ userId });
      if (existing) {
        existing.isActive = isActive;
        existing.scope = scope;
        existing.updatedAt = new Date();
        await repo.save(existing);
      } else {
        const approver: Approver = {
          id: randomUUID(), userId, isActive, scope, createdAt: new Date(), updatedAt: new Date(),
        };
        await repo.save(approver);
      }
      await writeAudit(manager, { actorId, action: 'APPROVER_CONFIGURED', entityName: 'approvers',
        details: { userId, isActive } });
    });
    return this.ds.getRepository(ApproverEntity).findOneByOrFail({ userId });
  }
}
