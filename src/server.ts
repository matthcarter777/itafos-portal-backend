import { makeDataSource } from './database/data-source';
import { createApp } from './app';
import { logger } from './config/logger';
import { getConfig } from './config/env';
async function main(): Promise<void> {
  const cfg = getConfig();
  const ds = makeDataSource();
  await ds.initialize();
  const app = createApp(ds);
  const server = app.listen(cfg.PORT, () => logger.info({ port: cfg.PORT }, 'Portal Itafos inicializado'));
  async function stop(): Promise<void> {
    server.close(async () => { await ds.destroy(); process.exit(0); });
  }
  process.once('SIGINT', () => { void stop(); });
  process.once('SIGTERM', () => { void stop(); });
}
main().catch((error: unknown) => { logger.fatal({ errorType: error instanceof Error ? error.name : typeof error }, 'Falha ao inicializar'); process.exitCode = 1; });
