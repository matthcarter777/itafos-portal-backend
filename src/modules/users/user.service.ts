import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { hashPassword } from '../../shared/security/hash';
import { UserEntity, type User } from './user.entity';
import { UserRepository } from './user.repository';
import { RoleEntity, UserRoleEntity } from '../roles/role.entity';
import { getUserRoleCodes, getUserPermissionCodes } from '../permissions/permission.service';
import { writeAudit } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import type { CreateUserInput } from './user.schemas';

export function publicUser(user: User) {
  return { id: user.id, email: user.email, fullName: user.fullName,
    isActive: user.isActive, createdAt: user.createdAt, updatedAt: user.updatedAt, deletedAt: user.deletedAt };
}
async function lookupRoleIds(manager: EntityManager, roleCodes: string[]): Promise<string[]> {
  const roles = await manager.getRepository(RoleEntity).find({ where: roleCodes.map((code) => ({ code })) });
  if (roles.length !== new Set(roleCodes).size) throw new AppError(422, 'INVALID_ROLE', 'Um ou mais perfis nao existem');
  if (roleCodes.length !== new Set(roleCodes).size) throw new AppError(422, 'DUPLICATE_ROLE', 'Perfil repetido');
  return roles.map((r) => r.id);
}
async function ensureAnotherAdmin(manager: EntityManager, userId: string): Promise<void> {
  // A trava serializa alteracoes que poderiam remover o ultimo administrador.
  await manager.query('SELECT pg_advisory_xact_lock(918273645)');
  const rows: Array<{ count: string }> = await manager.query(`
    SELECT COUNT(DISTINCT u.id)::text AS count
    FROM users u JOIN user_roles ur ON ur.user_id=u.id
    JOIN roles r ON r.id=ur.role_id
    WHERE u.is_active=TRUE AND u.deleted_at IS NULL AND r.code='ADMIN_TI' AND u.id<>$1`, [userId]);
  if (Number(rows[0]?.count ?? 0) < 1) throw new AppError(409, 'LAST_ADMIN', 'Nao e permitido remover o ultimo administrador ativo');
}
export class UsersService {
  private readonly auth: AuthService;
  constructor(private readonly ds: DataSource) { this.auth = new AuthService(ds); }

  async list(page: number, limit: number, q?: string, active?: boolean) {
    const [items, total] = await new UserRepository(this.ds.manager).list(page, limit, q, active);
    return { items: items.map(publicUser), page, limit, total };
  }
  async get(id: string) {
    const user = await new UserRepository(this.ds.manager).findById(id);
    if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'Usuario nao encontrado');
    const roles = await getUserRoleCodes(this.ds.manager, id);
    return { ...publicUser(user), roles };
  }
  async getPermissions(id: string) {
    await this.get(id);
    return { userId: id, permissions: await getUserPermissionCodes(this.ds.manager, id) };
  }
  async create(input: CreateUserInput, actorId: string) {
    const passwordHash = await hashPassword(input.password);
    const id = randomUUID();
    await this.ds.transaction(async (manager) => {
      const roleIds = await lookupRoleIds(manager, input.roleCodes);
      await manager.getRepository(UserEntity).insert({
        id, email: input.email.toLowerCase(), fullName: input.fullName,
        passwordHash, isActive: true, tokenVersion: 0,
        createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
      });
      for (const roleId of roleIds) {
        await manager.getRepository(UserRoleEntity).insert({ id: randomUUID(), userId: id, roleId, createdAt: new Date() });
      }
      await writeAudit(manager, { actorId, action: 'USER_CREATED', entityName: 'users', entityId: id, details: { roleCodes: input.roleCodes } });
    });
    return this.get(id);
  }
  async update(id: string, patch: { fullName?: string; isActive?: boolean }, actorId: string) {
    await this.ds.transaction(async (manager) => {
      const repo = manager.getRepository(UserEntity);
      const user = await repo.findOne({ where: { id } });
      if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'Usuario nao encontrado');
      if (patch.isActive === false && user.isActive && (await getUserRoleCodes(manager, id)).includes('ADMIN_TI')) {
        await ensureAnotherAdmin(manager, id);
      }
      await repo.update({ id }, {
        ...(patch.fullName ? { fullName: patch.fullName } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        tokenVersion: user.tokenVersion + (patch.isActive === false ? 1 : 0), updatedAt: new Date(),
      });
      if (patch.isActive === false) await this.auth.revokeUserSessions(manager, id);
      await writeAudit(manager, { actorId, action: 'USER_UPDATED', entityName: 'users', entityId: id,
        details: { fields: Object.keys(patch) } });
    });
    return this.get(id);
  }
  async setRoles(id: string, roleCodes: string[], actorId: string) {
    await this.ds.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({ where: { id } });
      if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'Usuario nao encontrado');
      const newRoleIds = await lookupRoleIds(manager, roleCodes);
      const existing = await getUserRoleCodes(manager, id);
      if (existing.includes('ADMIN_TI') && !roleCodes.includes('ADMIN_TI') && user.isActive) {
        await ensureAnotherAdmin(manager, id);
      }
      await manager.getRepository(UserRoleEntity).delete({ userId: id });
      for (const roleId of newRoleIds) await manager.getRepository(UserRoleEntity).insert({ id: randomUUID(), userId: id, roleId, createdAt: new Date() });
      await manager.getRepository(UserEntity).update({ id }, { tokenVersion: user.tokenVersion + 1, updatedAt: new Date() });
      await this.auth.revokeUserSessions(manager, id);
      await writeAudit(manager, { actorId, action: 'USER_ROLES_CHANGED', entityName: 'users', entityId: id,
        details: { roleCodes } });
    });
    return this.get(id);
  }
  async resetPassword(id: string, password: string, actorId: string) {
    const passwordHash = await hashPassword(password);
    await this.ds.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({ where: { id } });
      if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'Usuario nao encontrado');
      await manager.getRepository(UserEntity).update({ id }, { passwordHash, tokenVersion: user.tokenVersion + 1, updatedAt: new Date() });
      await this.auth.revokeUserSessions(manager, id);
      await writeAudit(manager, { actorId, action: 'USER_PASSWORD_RESET', entityName: 'users', entityId: id });
    });
  }
  async remove(id: string, actorId: string) {
    await this.ds.transaction(async (manager) => {
      const repo = manager.getRepository(UserEntity);
      const user = await repo.findOne({ where: { id } });
      if (!user || user.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'Usuario nao encontrado');
      if ((await getUserRoleCodes(manager, id)).includes('ADMIN_TI') && user.isActive) await ensureAnotherAdmin(manager, id);
      await repo.update({ id }, { isActive: false, deletedAt: new Date(), tokenVersion: user.tokenVersion + 1, updatedAt: new Date() });
      await this.auth.revokeUserSessions(manager, id);
      await writeAudit(manager, { actorId, action: 'USER_SOFT_DELETED', entityName: 'users', entityId: id });
    });
  }
}
