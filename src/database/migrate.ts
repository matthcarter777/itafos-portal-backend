import { makeDataSource } from './data-source';
async function run(): Promise<void> {
  const dataSource = makeDataSource();
  try {
    await dataSource.initialize();
    const result = await dataSource.runMigrations();
    console.log(`Migrations aplicadas: ${result.map((m) => m.name).join(', ') || '(nenhuma pendente)'}`);
  } finally { if (dataSource.isInitialized) await dataSource.destroy(); }
}
run().catch((error: unknown) => { console.error('Falha na migration:', error); process.exitCode = 1; });
