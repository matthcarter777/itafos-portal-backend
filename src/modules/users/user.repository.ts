import type { EntityManager } from 'typeorm';
import { UserEntity } from './user.entity';
// Encapsulamento das consultas comuns. Mutacoes transacionais ficam nos services.
export class UserRepository {
  constructor(private readonly manager: EntityManager) {}
  findById(id: string) { return this.manager.getRepository(UserEntity).findOneBy({ id }); }
  findByEmailWithSecret(email: string) {
    return this.manager.getRepository(UserEntity).findOne({ where: { email: email.toLowerCase() },
      select: ['id', 'email', 'fullName', 'passwordHash', 'isActive', 'deletedAt', 'tokenVersion'] });
  }
  async list(page: number, limit: number, q?: string, active?: boolean) {
    const qb = this.manager.getRepository(UserEntity).createQueryBuilder('u').where('u.deleted_at IS NULL');
    if (q) qb.andWhere('(u.email ILIKE :q OR u.full_name ILIKE :q)', { q: `%${q}%` });
    if (active !== undefined) qb.andWhere('u.is_active = :active', { active });
    return qb.orderBy('u.created_at', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
  }
}
