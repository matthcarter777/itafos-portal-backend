import { EntitySchema } from 'typeorm';
export interface User {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  isActive: boolean;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}
export const UserEntity = new EntitySchema<User>({
  name: 'User', tableName: 'users',
  columns: {
    id: { type: 'uuid', primary: true },
    email: { type: 'varchar', length: 254, unique: true },
    fullName: { name: 'full_name', type: 'varchar', length: 160 },
    passwordHash: { name: 'password_hash', type: 'text', select: false },
    isActive: { name: 'is_active', type: 'boolean', default: true },
    tokenVersion: { name: 'token_version', type: 'int', default: 0 },
    createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
    updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
    deletedAt: { name: 'deleted_at', type: 'timestamptz', nullable: true },
  },
});
