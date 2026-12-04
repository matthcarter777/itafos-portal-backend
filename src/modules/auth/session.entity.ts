import { EntitySchema } from 'typeorm';
export interface AuthSession {
  id: string; userId: string; refreshTokenHash: string; familyId: string;
  expiresAt: Date; revokedAt: Date | null; replacedById: string | null;
  createdAt: Date; lastUsedAt: Date | null; ipAddress: string | null; userAgent: string | null;
}
export const AuthSessionEntity = new EntitySchema<AuthSession>({ name: 'AuthSession', tableName: 'auth_sessions', columns: {
  id: { type: 'uuid', primary: true },
  userId: { name: 'user_id', type: 'uuid' },
  refreshTokenHash: { name: 'refresh_token_hash', type: 'char', length: 64, unique: true, select: false },
  familyId: { name: 'family_id', type: 'uuid' },
  expiresAt: { name: 'expires_at', type: 'timestamptz' },
  revokedAt: { name: 'revoked_at', type: 'timestamptz', nullable: true },
  replacedById: { name: 'replaced_by_id', type: 'uuid', nullable: true },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  lastUsedAt: { name: 'last_used_at', type: 'timestamptz', nullable: true },
  ipAddress: { name: 'ip_address', type: 'varchar', length: 64, nullable: true },
  userAgent: { name: 'user_agent', type: 'varchar', length: 512, nullable: true },
} });
