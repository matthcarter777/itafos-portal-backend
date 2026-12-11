import { describe, expect, it } from 'vitest';
import { assertIsolatedTestDatabase } from '../helpers/test-database';

describe('Isolamento do banco da suite destrutiva', () => {
  it('aceita banco de teste dedicado com o nome confirmado pelo servidor', () => {
    expect(() => assertIsolatedTestDatabase('postgresql://localhost/portal_test', 'postgresql://localhost/portal', 'portal_test'))
      .not.toThrow();
  });

  it('recusa o mesmo nome de banco com credenciais, alias e parametros diferentes', () => {
    expect(() => assertIsolatedTestDatabase(
      'postgresql://tester@127.0.0.1:5433/portal%5Ftest?sslmode=disable',
      'postgresql://operator@localhost:5432/portal_test',
    )).toThrow('devem ter nomes de banco distintos');
  });

  it('recusa banco conectado diferente do nome verificado na URL de teste', () => {
    expect(() => assertIsolatedTestDatabase('postgresql://localhost/portal_test', 'postgresql://localhost/portal', 'portal'))
      .toThrow('banco de teste conectado difere');
  });

  it('recusa URL de teste apontando para banco sem sufixo de teste', () => {
    expect(() => assertIsolatedTestDatabase('postgresql://localhost/portal_producao', 'postgresql://localhost/portal'))
      .toThrow('sufixo _test');
  });
});
