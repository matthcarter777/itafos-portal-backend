import type { EntityManager } from 'typeorm';
import { PermissionEntity } from './permission.entity';
export async function getUserPermissionCodes(manager: EntityManager, userId: string): Promise<string[]> {
  const rows: Array<{ code: string }> = await manager.query(`
    SELECT DISTINCT p.code FROM permissions p
    JOIN role_permissions rp ON rp.permission_id = p.id
    JOIN user_roles ur ON ur.role_id = rp.role_id
    WHERE ur.user_id = $1 ORDER BY p.code`, [userId]);
  return rows.map((row) => row.code);
}
export async function getUserRoleCodes(manager: EntityManager, userId: string): Promise<string[]> {
  const rows: Array<{ code: string }> = await manager.query(`
    SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id
    WHERE ur.user_id=$1 ORDER BY r.code`, [userId]);
  return rows.map((row) => row.code);
}
export async function allPermissions(manager: EntityManager) {
  return manager.getRepository(PermissionEntity).find({ order: { code: 'ASC' } });
}
