import type { EntityManager } from 'typeorm';
import { AuthSessionEntity } from './session.entity';
export class SessionRepository {
  constructor(private readonly manager: EntityManager) {}
  findById(id: string, userId: string) { return this.manager.getRepository(AuthSessionEntity).findOneBy({ id, userId }); }
  async lockByTokenHash(hash: string) {
    return this.manager.getRepository(AuthSessionEntity).createQueryBuilder('s')
      .addSelect('s.refreshTokenHash').where('s.refreshTokenHash = :hash', { hash })
      .setLock('pessimistic_write').getOne();
  }
}
