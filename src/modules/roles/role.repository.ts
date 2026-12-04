import type { EntityManager } from 'typeorm';
import { RoleEntity } from './role.entity';
export class RoleRepository {
  constructor(private readonly manager: EntityManager) {}
  list() { return this.manager.getRepository(RoleEntity).find({ order: { code: 'ASC' } }); }
  byId(id: string) { return this.manager.getRepository(RoleEntity).findOneBy({ id }); }
  byCode(code: string) { return this.manager.getRepository(RoleEntity).findOneBy({ code }); }
}
