import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { makeDataSource } from '../../src/database/data-source';
import { seedRbac } from '../../src/database/seeds/rbac';
import { createApp } from '../../src/app';
import { getConfig } from '../../src/config/env';
import { hashPassword } from '../../src/shared/security/hash';
import { UserEntity } from '../../src/modules/users/user.entity';
import { RoleEntity, UserRoleEntity } from '../../src/modules/roles/role.entity';

const testUrl = process.env.TEST_DATABASE_URL;
const isolated = Boolean(testUrl && new URL(testUrl).pathname.endsWith('_test'));
const suite = isolated ? describe : describe.skip;
const base = '/api/v1/admin';
const password = 'TestPassword123!';

suite('HTTP API - PostgreSQL isolado (migrations + Supertest)', () => {
  let ds: DataSource;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;
  let operatorToken: string;
  let approverId: string;
  let operatorId: string;

  async function createSeedUser(email: string, roleCode: string) {
    const id = randomUUID();
    const role = await ds.getRepository(RoleEntity).findOneByOrFail({ code: roleCode });
    await ds.getRepository(UserEntity).insert({ id, email, fullName: `Teste ${roleCode}`,
      passwordHash: await hashPassword(password), tokenVersion: 0, isActive: true,
      createdAt: new Date(), updatedAt: new Date(), deletedAt: null });
    await ds.getRepository(UserRoleEntity).insert({ id: randomUUID(), userId: id, roleId: role.id, createdAt: new Date() });
    return id;
  }
  async function login(email: string): Promise<{ accessToken: string; refreshToken: string }> {
    const res = await request(app).post(`${base}/auth/login`).send({ email, password }).expect(200);
    return res.body;
  }
  beforeAll(async () => {
    if (!isolated || !testUrl) throw new Error('TEST_DATABASE_URL deve apontar para banco exclusivo com sufixo _test');
    ds = makeDataSource(testUrl);
    await ds.initialize();
    await ds.runMigrations();
    await ds.query('TRUNCATE TABLE users, roles, permissions CASCADE');
    await seedRbac(ds);
    await createSeedUser('admin@itafos.test', 'ADMIN_TI');
    approverId = await createSeedUser('aprovador@itafos.test', 'APROVADOR_LOGISTICA');
    operatorId = await createSeedUser('operador@itafos.test', 'OPERADOR_LOGISTICA');
    app = createApp(ds);
    adminToken = (await login('admin@itafos.test')).accessToken;
    operatorToken = (await login('operador@itafos.test')).accessToken;
  });
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); });

  it('Swagger retorna contrato OpenAPI com Bearer e permissoes', async () => {
    const response = await request(app).get('/api/docs/openapi.json').expect(200);
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
    expect(response.body.paths['/api/v1/admin/users'].post['x-required-permission']).toBe('users:write');
    expect(response.body.paths['/api/v1/admin/auth/login'].post.security).toEqual([]);
  });
  it('health check e contrato de resposta', async () => {
    expect((await request(app).get('/health/live').expect(200)).body).toEqual({ status: 'ok' });
    expect((await request(app).get('/health/ready').expect(200)).body).toEqual({ status: 'ready' });
  });
  it('login valido, invalido e autenticacao ausente', async () => {
    const response = await login('admin@itafos.test');
    expect(response.accessToken).toEqual(expect.any(String));
    expect(response.refreshToken).toEqual(expect.any(String));
    await request(app).post(`${base}/auth/login`).send({ email: 'admin@itafos.test', password: 'incorreta' }).expect(401);
    await request(app).get(`${base}/users`).expect(401);
    const me = await request(app).get(`${base}/auth/me`).set('Authorization', `Bearer ${response.accessToken}`).expect(200);
    expect(me.body.user.roles).toContain('ADMIN_TI');
    expect(me.body.user.permissions).toContain('users:write');
  });
  it('JWT expirado nao e aceito', async () => {
    const cfg = getConfig();
    const expired = jwt.sign({ sid: randomUUID(), ver: 0 }, cfg.JWT_ACCESS_SECRET, {
      algorithm: 'HS256', issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE,
      subject: randomUUID(), expiresIn: -1,
    });
    await request(app).get(`${base}/auth/me`).set('Authorization', `Bearer ${expired}`).expect(401);
  });
  it('refresh rotaciona token e revoga familia diante de reuso', async () => {
    const initial = await login('admin@itafos.test');
    const refreshed = await request(app).post(`${base}/auth/refresh`).send({ refreshToken: initial.refreshToken }).expect(200);
    expect(refreshed.body.refreshToken).not.toBe(initial.refreshToken);
    await request(app).post(`${base}/auth/refresh`).send({ refreshToken: initial.refreshToken }).expect(401);
    await request(app).post(`${base}/auth/refresh`).send({ refreshToken: refreshed.body.refreshToken }).expect(401);
  });
  it('logout revoga refresh e bloqueia sessao', async () => {
    const tokens = await login('admin@itafos.test');
    await request(app).post(`${base}/auth/logout`).send({ refreshToken: tokens.refreshToken }).expect(204);
    await request(app).post(`${base}/auth/refresh`).send({ refreshToken: tokens.refreshToken }).expect(401);
    await request(app).get(`${base}/auth/me`).set('Authorization', `Bearer ${tokens.accessToken}`).expect(401);
  });
  it('RBAC impede operador de administrar e aprovar', async () => {
    await request(app).get(`${base}/users`).set('Authorization', `Bearer ${operatorToken}`).expect(403);
    await request(app).put(`${base}/approvers/${operatorId}`).set('Authorization', `Bearer ${operatorToken}`).send({ isActive: true }).expect(403);
    await request(app).put(`${base}/approvers/${operatorId}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: true }).expect(422);
    const configured = await request(app).put(`${base}/approvers/${approverId}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: true, scope: {} }).expect(200);
    expect(configured.body.isActive).toBe(true);
  });
  it('CRUD de usuarios preserva historico e usa exclusao logica', async () => {
    const create = await request(app).post(`${base}/users`).set('Authorization', `Bearer ${adminToken}`).send({
      email: 'novousuario@itafos.test', fullName: 'Novo Usuario', password,
      roleCodes: ['OPERADOR_LOGISTICA'],
    }).expect(201);
    const id = create.body.id;
    expect(create.body.passwordHash).toBeUndefined();
    expect((await request(app).get(`${base}/users/${id}`).set('Authorization', `Bearer ${adminToken}`).expect(200)).body.roles).toContain('OPERADOR_LOGISTICA');
    expect((await request(app).get(`${base}/users?page=1&limit=3&q=novo`).set('Authorization', `Bearer ${adminToken}`).expect(200)).body.total).toBe(1);
    await request(app).patch(`${base}/users/${id}`).set('Authorization', `Bearer ${adminToken}`).send({ fullName: 'Novo Usuario Editado' }).expect(200);
    await request(app).put(`${base}/users/${id}/roles`).set('Authorization', `Bearer ${adminToken}`).send({ roleCodes: ['APROVADOR_LOGISTICA'] }).expect(200);
    const perms = await request(app).get(`${base}/users/${id}/permissions`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(perms.body.permissions).toContain('requests:approve');
    await request(app).put(`${base}/users/${id}/password`).set('Authorization', `Bearer ${adminToken}`).send({ password: 'NovaSenha12345!' }).expect(204);
    await request(app).delete(`${base}/users/${id}`).set('Authorization', `Bearer ${adminToken}`).expect(204);
    expect(await ds.getRepository(UserEntity).findOneBy({ id })).toMatchObject({ isActive: false });
    await request(app).get(`${base}/users/${id}`).set('Authorization', `Bearer ${adminToken}`).expect(404);
  });
  it('validacao Zod rejeita body/params incorretos', async () => {
    const response = await request(app).post(`${base}/users`).set('Authorization', `Bearer ${adminToken}`).send({
      email: 'invalid', fullName: 'X', password: '123', roleCodes: [], unexpected: true,
    }).expect(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    await request(app).get(`${base}/users/nao-uuid`).set('Authorization', `Bearer ${adminToken}`).expect(422);
    await request(app).get(`${base}/users?page=0`).set('Authorization', `Bearer ${adminToken}`).expect(422);
  });
  it('perfis personalizados, permissoes e auditoria', async () => {
    const created = await request(app).post(`${base}/roles`).set('Authorization', `Bearer ${adminToken}`).send({ code: 'CONSULTOR_TESTE', description: 'Perfil customizado' }).expect(201);
    const updated = await request(app).put(`${base}/roles/${created.body.id}/permissions`).set('Authorization', `Bearer ${adminToken}`).send({ permissions: ['users:read'] }).expect(200);
    expect(updated.body.permissions).toEqual(['users:read']);
    const audit = await request(app).get(`${base}/audit`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(audit.body.total).toBeGreaterThan(0);
  });
  it('desativar usuario invalida sessao anterior', async () => {
    const token = await login('operador@itafos.test');
    await request(app).patch(`${base}/users/${operatorId}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false }).expect(200);
    await request(app).get(`${base}/auth/me`).set('Authorization', `Bearer ${token.accessToken}`).expect(401);
    await request(app).post(`${base}/auth/refresh`).send({ refreshToken: token.refreshToken }).expect(401);
  });
  it('nao permite excluir ultimo administrador ativo', async () => {
    const admin = await request(app).get(`${base}/auth/me`).set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(app).delete(`${base}/users/${admin.body.user.id}`).set('Authorization', `Bearer ${adminToken}`).expect(409);
  });
  it('respostas de erro e rota nao implementada', async () => {
    expect((await request(app).get('/api/v1/public/requests').expect(404)).body.error.code).toBe('NOT_FOUND');
    expect((await request(app).get('/health/live').set('Origin', 'https://origem-nao-autorizada.invalid').expect(403)).body.error.code).toBe('CORS_DENIED');
  });
});
