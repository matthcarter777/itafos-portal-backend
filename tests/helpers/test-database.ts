import { makeDataSource } from '../../src/database/data-source';

function databaseName(connection: string | undefined, variable: string): string {
  try {
    const url = new URL(connection ?? '');
    const name = decodeURI(url.pathname.slice(1));
    if (['postgresql:', 'postgres:'].includes(url.protocol) && name) return name;
  } catch {
    // Nao incluir a URL na excecao porque pode conter credenciais.
  }
  throw new Error(`${variable} deve identificar explicitamente um banco PostgreSQL`);
}

export function assertIsolatedTestDatabase(testUrl: string, operationalUrl: string | undefined, connectedName?: string) {
  const testName = databaseName(testUrl, 'TEST_DATABASE_URL');
  const operationalName = databaseName(operationalUrl, 'DATABASE_URL');
  if (!testName.endsWith('_test')) throw new Error('TEST_DATABASE_URL deve usar um banco dedicado com sufixo _test');
  // A comparacao independe de usuario, host, porta, aliases de rede e parametros da URL.
  if (testName === operationalName) throw new Error('TEST_DATABASE_URL e DATABASE_URL devem ter nomes de banco distintos');
  if (connectedName !== undefined && connectedName !== testName) {
    throw new Error('O banco de teste conectado difere do nome em TEST_DATABASE_URL');
  }
}

export async function initializeTestDatabase(testUrl: string | undefined) {
  if (!testUrl) throw new Error('TEST_DATABASE_URL deve apontar para um banco de teste dedicado');
  const operationalUrl = process.env.DATABASE_URL;
  assertIsolatedTestDatabase(testUrl, operationalUrl);
  const ds = makeDataSource(testUrl).setOptions({ installExtensions: false });
  try {
    await ds.initialize();
    const [{ name }]: { name: string }[] = await ds.query('SELECT current_database() AS name');
    assertIsolatedTestDatabase(testUrl, operationalUrl, name);
    await ds.runMigrations();
    return ds;
  } catch (error) {
    if (ds.isInitialized) await ds.destroy();
    throw error;
  }
}
