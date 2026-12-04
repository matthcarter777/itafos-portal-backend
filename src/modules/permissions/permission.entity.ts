import { EntitySchema } from 'typeorm';
export interface Permission { id: string; code: string; description: string; }
export const PermissionEntity = new EntitySchema<Permission>({ name: 'Permission', tableName: 'permissions', columns: {
  id: { type: 'uuid', primary: true }, code: { type: 'varchar', length: 100, unique: true },
  description: { type: 'varchar', length: 255 },
} });
