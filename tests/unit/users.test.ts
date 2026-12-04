import { describe, it, expect } from 'vitest';
import { publicUser } from '../../src/modules/users/user.service';
import type { User } from '../../src/modules/users/user.entity';
describe('Usuarios - serializacao segura', () => {
  it('nunca serializa passwordHash nem tokenVersion', () => {
    const date = new Date('2026-12-03T12:00:00.000Z');
    const user: User = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@itafos.com', fullName: 'Administrador', passwordHash: '$argon2id$segredo', isActive: true, tokenVersion: 5, createdAt: date, updatedAt: date, deletedAt: null };
    expect(publicUser(user)).toMatchObject({ email: user.email, isActive: true });
    expect(publicUser(user)).not.toHaveProperty('passwordHash');
    expect(publicUser(user)).not.toHaveProperty('tokenVersion');
  });
});
