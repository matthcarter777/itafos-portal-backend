import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getConfig, resetConfigForTests } from '../../src/config/env';

vi.mock('node:fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:fs')>(),
  readFileSync: vi.fn(),
}));

describe('Configuracao Basic do Datasul', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetConfigForTests();
  });

  it('le as credenciais do arquivo local e aceita sobrescrita por ambiente', () => {
    vi.stubEnv('DATASUL_USERNAME', undefined);
    vi.stubEnv('DATASUL_PASSWORD', undefined);
    vi.mocked(readFileSync).mockReturnValue('DATASUL_USERNAME="servico-local"\nDATASUL_PASSWORD="senha:#local"\n');
    expect(getConfig()).toMatchObject({ DATASUL_USERNAME: 'servico-local', DATASUL_PASSWORD: 'senha:#local' });
    expect(readFileSync).toHaveBeenCalledWith('datasul.ini', 'utf8');

    vi.stubEnv('DATASUL_USERNAME', 'servico-ambiente');
    vi.stubEnv('DATASUL_PASSWORD', 'senha-ambiente');
    resetConfigForTests();
    expect(getConfig()).toMatchObject({ DATASUL_USERNAME: 'servico-ambiente', DATASUL_PASSWORD: 'senha-ambiente' });
  });

  it('permite iniciar sem o arquivo', () => {
    vi.stubEnv('DATASUL_USERNAME', undefined);
    vi.stubEnv('DATASUL_PASSWORD', undefined);
    vi.mocked(readFileSync).mockImplementation(() => { throw Object.assign(new Error(), { code: 'ENOENT' }); });
    expect(getConfig()).toMatchObject({ DATASUL_USERNAME: '', DATASUL_PASSWORD: '' });
  });
});
