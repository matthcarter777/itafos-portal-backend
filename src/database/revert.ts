import { makeDataSource } from './data-source';
async function run(): Promise<void> {
  const dataSource = makeDataSource();
  try { await dataSource.initialize(); await dataSource.undoLastMigration(); }
  finally { if (dataSource.isInitialized) await dataSource.destroy(); }
}
run().catch((error: unknown) => { console.error('Falha ao reverter migration:', error); process.exitCode = 1; });
