import { makeDataSource } from '../data-source';
import { seedRbac } from './rbac';
async function run(): Promise<void> {
  const ds = makeDataSource();
  try { await ds.initialize(); await seedRbac(ds); console.log('Perfis e permissoes preparados'); }
  finally { if (ds.isInitialized) await ds.destroy(); }
}
run().catch((error: unknown) => { console.error('Falha ao executar seeds:', error); process.exitCode = 1; });
