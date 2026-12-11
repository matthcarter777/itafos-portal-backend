import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';

export const PERMISSIONS = {
  'users:read': 'Consultar usuarios',
  'users:write': 'Cadastrar e alterar usuarios',
  'roles:read': 'Consultar perfis',
  'roles:write': 'Gerenciar perfis e vincular permissoes',
  'permissions:read': 'Consultar permissoes',
  'approvers:read': 'Consultar aprovadores',
  'approvers:write': 'Configurar aprovadores',
  'audit:read': 'Consultar auditoria administrativa',
  'requests:read': 'Consultar solicitacoes',
  'requests:contact': 'Consultar e-mail de contato de solicitacoes',
  'requests:approve': 'Aprovar solicitacoes',
  'requests:reject': 'Reprovar solicitacoes',
  'validations:read': 'Consultar validacoes',
  'requests:history': 'Consultar historico de solicitacoes',
  'logistics:read': 'Consultar agenda aprovada',
  'logistics:schedule': 'Programar e reprogramar carregamentos',
  'logistics:operate': 'Iniciar e finalizar carregamentos',
  'logistics:cancel': 'Cancelar carregamentos',
} as const;
export type PermissionCode = keyof typeof PERMISSIONS;
export const DEFAULT_ROLES: Record<string, { description: string; permissions: PermissionCode[] }> = {
  ADMIN_TI: {
    description: 'Administracao tecnica do portal',
    permissions: ['users:read', 'users:write', 'roles:read', 'roles:write', 'permissions:read', 'approvers:read', 'approvers:write', 'audit:read'],
  },
  APROVADOR_LOGISTICA: {
    description: 'Aprovacao operacional de solicitacoes',
    permissions: ['requests:read', 'requests:contact', 'requests:approve', 'requests:reject', 'validations:read', 'requests:history'],
  },
  OPERADOR_LOGISTICA: {
    description: 'Agendamento e operacao logistica sem aprovacao',
    permissions: ['requests:read', 'logistics:read', 'logistics:schedule', 'logistics:operate', 'logistics:cancel'],
  },
};
export async function seedRbac(ds: DataSource): Promise<void> {
  await ds.transaction(async (manager) => {
    for (const [code, description] of Object.entries(PERMISSIONS)) {
      await manager.query(`INSERT INTO permissions (id,code,description) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING`, [randomUUID(), code, description]);
    }
    for (const [code, role] of Object.entries(DEFAULT_ROLES)) {
      await manager.query(`INSERT INTO roles (id,code,description,is_system) VALUES ($1,$2,$3,TRUE) ON CONFLICT (code) DO NOTHING`, [randomUUID(), code, role.description]);
      for (const permission of role.permissions) {
        await manager.query(`INSERT INTO role_permissions (id,role_id,permission_id)
          SELECT $1, r.id, p.id FROM roles r JOIN permissions p ON p.code=$2 WHERE r.code=$3
          ON CONFLICT (role_id,permission_id) DO NOTHING`, [randomUUID(), permission, code]);
      }
    }
  });
}
