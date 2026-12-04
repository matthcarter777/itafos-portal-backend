import { EntitySchema } from 'typeorm';
export interface Role { id: string; code: string; description: string; isSystem: boolean; createdAt: Date; }
export interface UserRole { id: string; userId: string; roleId: string; createdAt: Date; }
export interface RolePermission { id: string; roleId: string; permissionId: string; }
export const RoleEntity = new EntitySchema<Role>({ name: 'Role', tableName: 'roles', columns: {
  id: { type: 'uuid', primary: true }, code: { type: 'varchar', length: 80, unique: true },
  description: { type: 'varchar', length: 255 },
  isSystem: { name: 'is_system', type: 'boolean', default: false },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
} });
export const UserRoleEntity = new EntitySchema<UserRole>({ name: 'UserRole', tableName: 'user_roles', columns: {
  id: { type: 'uuid', primary: true }, userId: { name: 'user_id', type: 'uuid' },
  roleId: { name: 'role_id', type: 'uuid' },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
} });
export const RolePermissionEntity = new EntitySchema<RolePermission>({ name: 'RolePermission', tableName: 'role_permissions', columns: {
  id: { type: 'uuid', primary: true }, roleId: { name: 'role_id', type: 'uuid' },
  permissionId: { name: 'permission_id', type: 'uuid' },
} });
