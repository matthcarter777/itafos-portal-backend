import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { makeDataSource } from '../src/database/data-source';
import { seedRbac } from '../src/database/seeds/rbac';
import { hashPassword } from '../src/shared/security/hash';
import { UserEntity } from '../src/modules/users/user.entity';
import { RoleEntity, UserRoleEntity } from '../src/modules/roles/role.entity';
import { writeAudit } from '../src/modules/audit/audit.service';

function argument(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}
async function main(): Promise<void> {
  if (!process.argv.includes('--password-stdin')) throw new Error('Use --password-stdin (nunca informe senha via argumento CLI)');
  const email = z.email().max(254).parse(argument('--email'))?.toLowerCase();
  const fullName = z.string().min(2).max(160).parse(argument('--name'));
  const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  z.string().min(12).max(200).parse(password);
  const passwordHash = await hashPassword(password);
  const ds = makeDataSource();
  try {
    await ds.initialize();
    await seedRbac(ds);
    await ds.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(918273645)');
      const countRows: Array<{ count: string }> = await manager.query(`
        SELECT COUNT(*)::text AS count FROM users u
        JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
        WHERE r.code='ADMIN_TI'`);
      if (Number(countRows[0]?.count ?? 0) !== 0) throw new Error('Bootstrap bloqueado: ja existe administrador');
      const role = await manager.getRepository(RoleEntity).findOneByOrFail({ code: 'ADMIN_TI' });
      const id = randomUUID();
      await manager.getRepository(UserEntity).insert({ id, email, fullName, passwordHash,
        isActive: true, tokenVersion: 0, createdAt: new Date(), updatedAt: new Date(), deletedAt: null });
      await manager.getRepository(UserRoleEntity).insert({ id: randomUUID(), userId: id, roleId: role.id, createdAt: new Date() });
      await writeAudit(manager, { actorId: id, action: 'ADMIN_BOOTSTRAPPED', entityName: 'users', entityId: id });
    });
    console.log(`Administrador inicial criado: ${email}`);
  } finally { if (ds.isInitialized) await ds.destroy(); }
}
main().catch((error: unknown) => { console.error('Bootstrap nao realizado:', error instanceof Error ? error.message : error); process.exitCode = 1; });
