import { describe, it, expect } from 'vitest';
import { DEFAULT_ROLES } from '../../src/database/seeds/rbac';
import { getUserPermissionCodes } from '../../src/modules/permissions/permission.service';
describe('RBAC', () => {
  it('operador nao recebe permissao de aprovacao por padrao', () => {
    expect(DEFAULT_ROLES.OPERADOR_LOGISTICA.permissions).not.toContain('requests:approve');
    expect(DEFAULT_ROLES.APROVADOR_LOGISTICA.permissions).toContain('requests:approve');
  });
  it('servico retorna permissoes efetivas', async () => {
    const manager = { query: async () => [{ code: 'users:read' }, { code: 'users:write' }] };
    const result = await getUserPermissionCodes(manager as never, 'uid');
    expect(result).toEqual(['users:read', 'users:write']);
  });
});
