import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { RoleEntity, RolePermissionEntity } from './role.entity';
import { RoleRepository } from './role.repository';
import { PermissionEntity } from '../permissions/permission.entity';
import { writeAudit } from '../audit/audit.service';
export class RolesService {
  constructor(private readonly ds: DataSource) {}
  async list() { return new RoleRepository(this.ds.manager).list(); }
  async create(code: string, description: string, actorId: string) {
    const id = randomUUID();
    await this.ds.transaction(async (manager) => {
      await manager.getRepository(RoleEntity).insert({ id, code, description, isSystem: false, createdAt: new Date() });
      await writeAudit(manager, { actorId, action: 'ROLE_CREATED', entityName: 'roles', entityId: id, details: { code } });
    });
    return this.ds.getRepository(RoleEntity).findOneByOrFail({ id });
  }
  async permissions(id: string) {
    const role = await new RoleRepository(this.ds.manager).byId(id);
    if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Perfil nao encontrado');
    const rows: Array<{ code: string }> = await this.ds.query(`SELECT p.code FROM permissions p
      JOIN role_permissions rp ON rp.permission_id=p.id WHERE rp.role_id=$1 ORDER BY p.code`, [id]);
    return { ...role, permissions: rows.map((r) => r.code) };
  }
  async setPermissions(id: string, codes: string[], actorId: string) {
    if (new Set(codes).size !== codes.length) throw new AppError(422, 'DUPLICATE_PERMISSION', 'Permissao repetida');
    await this.ds.transaction(async (manager) => {
      const role = await manager.getRepository(RoleEntity).findOneBy({ id });
      if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Perfil nao encontrado');
      if (role.isSystem) throw new AppError(403, 'SYSTEM_ROLE_IMMUTABLE', 'Perfis padrao devem ser mantidos por seed versionada');
      const perms = codes.length ? await manager.getRepository(PermissionEntity).find({ where: codes.map((code) => ({ code })) }) : [];
      if (perms.length !== codes.length) throw new AppError(422, 'INVALID_PERMISSION', 'Permissao inexistente');
      await manager.getRepository(RolePermissionEntity).delete({ roleId: id });
      for (const p of perms) await manager.getRepository(RolePermissionEntity).insert({ id: randomUUID(), roleId: id, permissionId: p.id });
      await writeAudit(manager, { actorId, action: 'ROLE_PERMISSIONS_CHANGED', entityName: 'roles', entityId: id, details: { permissions: codes } });
    });
    return this.permissions(id);
  }
}
