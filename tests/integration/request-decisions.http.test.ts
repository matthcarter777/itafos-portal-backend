import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { resetConfigForTests } from '../../src/config/env';
import { initializeTestDatabase } from '../helpers/test-database';
import { seedRbac } from '../../src/database/seeds/rbac';
import { hashPassword } from '../../src/shared/security/hash';

const testUrl = process.env.TEST_DATABASE_URL;
const adminBase = '/api/v1/admin';
const requestsPath = `${adminBase}/requests`;
const draftsPath = '/api/v1/public/requests/drafts';
const password = 'ApprovalTestPassword123!';
const cnpj = '11222333000181';
const erpOrder = {
  cnpj, 'nr-pedido': 6649, 'cod-emitente': 123, 'cod-item': 'PRODUTO-A',
  'nome-matriz': 'Matriz A', 'nome-abrev': 'Cliente A', 'nome-item': 'Produto A',
  'preco-unitario': '3000.00', 'vl-disponivel': '100.0000', 'valor-limite-credito': '6100000.00',
  'tipo-frete': 'FOB',
  'data-validade-credito': null, efetivado: 'Completo', 'sit-pedido': 'Aberto',
  'status-mla-21': 'Aprovado Automaticamente', 'status-mla-500': 'Aprovado',
};
const erpResponse = (fields: object = {}) => Response.json({ data: [{ ...erpOrder, ...fields }] });

describe.skipIf(!testUrl)('API-019 em PostgreSQL isolado', () => {
  let ds: DataSource;
  let app: ReturnType<typeof createApp>;
  const fetchOrder = vi.fn<typeof fetch>();
  const users: Record<string, { id: string; token: string }> = {};

  const auth = (name: string) => `Bearer ${users[name].token}`;
  const approve = (id: string, name = 'approver') =>
    request(app).post(`${requestsPath}/${id}/approve`).set('Authorization', auth(name));
  const reject = (id: string, name = 'approver', reason = 'Divergencia no transporte') =>
    request(app).post(`${requestsPath}/${id}/reject`).set('Authorization', auth(name)).send({ reason });
  const details = (id: string, name = 'approver') =>
    request(app).get(`${requestsPath}/${id}`).set('Authorization', auth(name));

  async function submit(plate = 'ABC1D23') {
    const draft = await request(app).post(draftsPath).send({
      kind: 'PARCIAL', customerEmail: 'cliente@example.com', requestedFor: '2027-02-01',
      requestedQuantity: '12.5000', orders: [{ cnpj, orderNumber: 6649 }],
    }).expect(201);
    await request(app).put(`${draftsPath}/transport`).send({
      draftToken: draft.body.draftToken, transporterCnpj: cnpj, driverName: 'Maria Silva', vehiclePlate: plate,
    }).expect(204);
    const { body } = await request(app).post(`${draftsPath}/finalize`).send({ draftToken: draft.body.draftToken }).expect(200);
    const [row] = await ds.query('SELECT id, public_protocol AS protocol FROM loading_requests WHERE public_protocol = $1', [body.protocol]);
    return row as { id: string; protocol: string };
  }

  async function committed(id: string) {
    const [row] = await ds.query(`
      SELECT request.status, reservation.id AS "reservationId", reservation.status AS "reservationStatus",
        reservation.released_at AS "releasedAt"
      FROM loading_requests request JOIN request_orders orders ON orders.request_id = request.id
      JOIN virtual_reservations reservation ON reservation.request_order_id = orders.id
      WHERE request.id = $1
    `, [id]);
    return row;
  }

  beforeAll(async () => {
    ds = await initializeTestDatabase(testUrl);
    await seedRbac(ds);
    app = createApp(ds);
    const hash = await hashPassword(password);
    const batch = randomUUID();
    for (const [name, role] of Object.entries({
      admin: 'ADMIN_TI', operator: 'OPERADOR_LOGISTICA', approver: 'APROVADOR_LOGISTICA',
      second: 'APROVADOR_LOGISTICA', undesignated: 'APROVADOR_LOGISTICA', inactive: 'APROVADOR_LOGISTICA',
    })) {
      const id = randomUUID();
      const email = `${name}.${batch}@example.test`;
      await ds.query('INSERT INTO users (id, email, full_name, password_hash) VALUES ($1,$2,$3,$4)', [id, email, name, hash]);
      await ds.query('INSERT INTO user_roles (id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE code = $3', [randomUUID(), id, role]);
      const { body } = await request(app).post(`${adminBase}/auth/login`).send({ email, password }).expect(200);
      users[name] = { id, token: body.accessToken };
    }
    for (const name of ['approver', 'second', 'inactive', 'undesignated']) {
      await request(app).put(`${adminBase}/approvers/${users[name].id}`).set('Authorization', auth('admin'))
        .send({ isActive: name !== 'undesignated' }).expect(200);
    }
    await ds.query('UPDATE users SET is_active = false WHERE id = $1', [users.inactive.id]);
  });
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); });

  beforeEach(async () => {
    await ds.query('TRUNCATE TABLE loading_requests CASCADE');
    vi.stubEnv('DATASUL_BASE_URL', 'https://datasul.example');
    vi.stubEnv('DATASUL_USERNAME', 'user-test');
    vi.stubEnv('DATASUL_PASSWORD', 'password-test');
    vi.stubEnv('DATASUL_TIMEOUT_MS', '1000');
    resetConfigForTests();
    fetchOrder.mockReset().mockImplementation(async () => erpResponse());
    vi.stubGlobal('fetch', fetchOrder);
    app = createApp(ds);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetConfigForTests();
  });

  it('lista e prioriza pendentes, com paginacao, protocolo, status e periodo UTC', async () => {
    const pending = await submit();
    const rejected = await submit('XYZ1A23');
    await reject(rejected.id).expect(200);
    await ds.query("UPDATE loading_requests SET created_at = '2027-01-04T23:59:00Z' WHERE id = $1", [pending.id]);
    await ds.query("UPDATE loading_requests SET created_at = '2027-01-05T00:00:00Z' WHERE id = $1", [rejected.id]);
    const list = await request(app).get(requestsPath).query({ limit: 1 }).set('Authorization', auth('approver')).expect(200);
    expect(list.body).toMatchObject({
      total: 2, limit: 1, page: 1, items: [{ id: pending.id, status: 'PENDING_APPROVAL', contactEmail: 'cliente@example.com',
        customerName: 'Cliente A', matrixName: 'Matriz A', totalQuantity: '12.5000' }],
    });
    const filtered = await request(app).get(requestsPath).set('Authorization', auth('approver')).query({
      status: 'PENDING_APPROVAL', q: pending.protocol.toLowerCase(), from: '2027-01-04', to: '2027-01-04', sort: 'asc',
    }).expect(200);
    expect(filtered.body.items.map(({ id }: { id: string }) => id)).toEqual([pending.id]);
    const empty = await request(app).get(requestsPath).set('Authorization', auth('approver')).query({ page: 3, limit: 1 }).expect(200);
    expect(empty.body).toMatchObject({ total: 2, items: [] });
  });

  it('detalha pedido, transporte, reserva e validacoes sem expor evidencias financeiras', async () => {
    const { id } = await submit();
    const response = await details(id).expect(200);
    expect(response.body).toMatchObject({
      customerCnpj: cnpj, customerName: 'Cliente A', status: 'PENDING_APPROVAL', decision: null,
      orders: [{ orderNumber: 6649, itemCode: 'PRODUTO-A', itemDescription: 'Produto A', requestedQuantity: '12.5000' }],
      transport: { driverName: 'Maria Silva', vehiclePlate: 'ABC1D23', transporterCnpj: cnpj },
      reservations: [{ status: 'ACTIVE', quantity: '12.5000' }],
      validations: expect.arrayContaining([expect.objectContaining({ code: 'DATASUL_SUBMISSION', result: 'PASS' })]),
      history: [expect.objectContaining({ eventType: 'REQUEST_SUBMITTED' })],
    });
    expect(JSON.stringify(response.body)).not.toMatch(/6100000|preco-unitario|valor-limite-credito|unitPriceSnapshot|evidence/);
    const operator = await details(id, 'operator').expect(200);
    for (const field of ['contactEmail', 'history', 'decision', 'validations']) expect(operator.body).not.toHaveProperty(field);
    await details(randomUUID()).expect(404);
    await request(app).get(`${adminBase}/users`).set('Authorization', auth('approver')).expect(403);
  });

  it('publica as quatro operacoes administrativas com JWT, permissoes e erros documentados', async () => {
    const { body } = await request(app).get('/api/docs/openapi.json').expect(200);
    for (const [route, method, permission] of [
      [requestsPath, 'get', 'requests:read'],
      [`${requestsPath}/{id}`, 'get', 'requests:read'],
      [`${requestsPath}/{id}/approve`, 'post', 'requests:approve'],
      [`${requestsPath}/{id}/reject`, 'post', 'requests:reject'],
    ]) {
      const operation = body.paths[route][method];
      expect(operation).toMatchObject({ security: [{ bearerAuth: [] }], 'x-required-permission': permission });
      expect(operation.responses).toHaveProperty('403');
    }
    expect(body.paths[`${requestsPath}/{id}/approve`].post.responses).toHaveProperty('502');
  });

  it('aprova, preserva a reserva e grava historico, evidencias, auditoria e uma notificacao', async () => {
    const { id, protocol } = await submit();
    const before = await committed(id);
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'vl-disponivel': '12.5000' }));
    const response = await approve(id).send({ observation: '  Conferido  ' }).expect(200);
    expect(response.body).toMatchObject({ status: 'APPROVED', approverId: users.approver.id, reason: 'Conferido',
      correlationId: response.headers['x-request-id'] });
    expect(await committed(id)).toMatchObject({ status: 'APPROVED', reservationId: before.reservationId, reservationStatus: 'ACTIVE', releasedAt: null });
    expect(await ds.query('SELECT id FROM virtual_reservations')).toHaveLength(1);
    expect(await ds.query('SELECT validation_code, result FROM request_validations WHERE request_id = $1', [id])).toEqual(expect.arrayContaining([
      { validation_code: 'APPROVAL_FINANCIAL', result: 'PASS' },
      { validation_code: 'APPROVAL_AVAILABILITY', result: 'PASS' },
    ]));
    expect(await ds.query("SELECT details FROM audit_logs WHERE entity_id = $1 AND action = 'REQUEST_APPROVED'", [id]))
      .toEqual([expect.objectContaining({ details: expect.objectContaining({ correlationId: response.body.correlationId }) })]);
    const detail = await details(id).expect(200);
    expect(detail.body.decision).toMatchObject({ status: 'APPROVED', reason: 'Conferido' });
    expect(detail.body.history).toContainEqual(expect.objectContaining({
      actorId: users.approver.id, nextStatus: 'APPROVED', previousStatus: 'PENDING_APPROVAL', correlationId: response.body.correlationId, reason: 'Conferido',
    }));
    await approve(id).expect(409);
    await reject(id).expect(409);
    expect(await ds.query('SELECT template_code, status, payload, sent_at FROM notifications WHERE request_id = $1', [id])).toEqual([
      { template_code: 'SOLICITACAO_APROVADA', status: 'PENDING', payload: { protocol, status: 'APPROVED' }, sent_at: null },
    ]);
  });

  it('reprova com justificativa, libera a reserva e impede novo envio da decisao', async () => {
    const { id } = await submit();
    const before = await committed(id);
    const queriesBeforeDecision = fetchOrder.mock.calls.length;
    const response = await reject(id).expect(200);
    expect(response.body).toMatchObject({ status: 'REJECTED', reason: 'Divergencia no transporte', approverId: users.approver.id });
    expect(await committed(id)).toMatchObject({
      status: 'REJECTED', reservationId: before.reservationId, reservationStatus: 'RELEASED', releasedAt: expect.any(Date),
    });
    await approve(id).expect(409);
    await reject(id).expect(409);
    expect(fetchOrder).toHaveBeenCalledTimes(queriesBeforeDecision);
    expect(await ds.query('SELECT template_code FROM notifications WHERE request_id = $1', [id])).toEqual([{ template_code: 'SOLICITACAO_REPROVADA' }]);
    const detail = await details(id).expect(200);
    expect(detail.body.history).toContainEqual(expect.objectContaining({ eventType: 'REQUEST_REJECTED', nextStatus: 'REJECTED' }));
    await expect(ds.query('DELETE FROM request_events WHERE request_id = $1', [id])).rejects.toThrow(/append-only/);
  });

  it('recusa justificativa ausente ou vazia e operacao fisica iniciada', async () => {
    const { id } = await submit();
    await request(app).post(`${requestsPath}/${id}/reject`).set('Authorization', auth('approver')).send({}).expect(422);
    await reject(id, 'approver', '  ').expect(422);
    await ds.query("INSERT INTO loading_operations (id, request_id, started_at, status) VALUES ($1, $2, now(), 'IN_PROGRESS')", [randomUUID(), id]);
    const result = await reject(id).expect(422);
    expect(result.body.error.code).toBe('LOADING_ALREADY_STARTED');
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
  });

  it('exige JWT e conta ativa', async () => {
    const { id } = await submit();
    await request(app).get(requestsPath).expect(401);
    await request(app).post(`${requestsPath}/${id}/approve`).expect(401);
    await approve(id, 'inactive').expect(401);
  });

  it.each(['admin', 'operator', 'undesignated'])('bloqueia aprovacao e reprovacao de %s', async (name) => {
    const { id } = await submit();
    const code = name === 'undesignated' ? 'APPROVER_NOT_CONFIGURED' : 'FORBIDDEN';
    for (const response of [await approve(id, name).expect(403), await reject(id, name).expect(403)]) {
      expect(response.body.error.code).toBe(code);
    }
  });

  it.each(['APPROVED', 'REJECTED'])('serializa aprovacao concorrente com %s', async (competingDecision) => {
    const { id } = await submit();
    const competing = competingDecision === 'APPROVED' ? approve(id, 'second') : reject(id, 'second');
    const outcomes = await Promise.all([approve(id), competing]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = outcomes.find(({ status }) => status === 200)?.body.status;
    expect(await committed(id)).toMatchObject({ status: winner, reservationStatus: winner === 'APPROVED' ? 'ACTIVE' : 'RELEASED' });
    expect(await ds.query('SELECT decision FROM approval_decisions WHERE request_id = $1', [id])).toEqual([{ decision: winner }]);
    expect(await ds.query('SELECT id FROM notifications WHERE request_id = $1', [id])).toHaveLength(1);
    expect(await ds.query("SELECT id FROM request_events WHERE request_id = $1 AND event_type IN ('REQUEST_APPROVED','REQUEST_REJECTED')", [id])).toHaveLength(1);
  });

  it.each([['status-mla-500', 'MLA_500'], ['status-mla-21', 'MLA_21']])('revalida %s e registra motivo internamente', async (field, reason) => {
    const { id } = await submit();
    fetchOrder.mockResolvedValueOnce(erpResponse({ [field]: 'Bloqueado' }));
    const response = await approve(id).expect(422);
    expect(response.body.error.code).toBe('ORDER_UNAVAILABLE');
    expect(response.body.error).not.toHaveProperty('details');
    const [validation] = await ds.query("SELECT result,evidence FROM request_validations WHERE request_id = $1 AND validation_code = 'APPROVAL_DATASUL'", [id]);
    expect(validation).toMatchObject({ result: 'FAIL', evidence: { failedCheck: reason } });
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
    expect(await ds.query('SELECT id FROM notifications WHERE request_id = $1', [id])).toEqual([]);
  });

  it('considera outras reservas ativas e nao conta a propria duas vezes', async () => {
    const { id } = await submit();
    await submit('XYZ1A23');
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'vl-disponivel': '24.9999' }));
    const failure = await approve(id).expect(422);
    expect(failure.body.error.code).toBe('RESERVATION_VOLUME_UNAVAILABLE');
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'vl-disponivel': '25.0000' }));
    await approve(id).expect(200);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toHaveLength(2);
  });

  it('preserva o valor anterior quando o credito cai e atualiza a mesma reserva com preco e frete novos', async () => {
    const { id } = await submit();
    const { reservationId } = await committed(id);
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'valor-limite-credito': '37499.9999999999' }));
    const denied = await approve(id).expect(422);
    expect(denied.body.error.code).toBe('INSUFFICIENT_CREDIT');
    expect(denied.body.error).not.toHaveProperty('details');
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
    expect(await ds.query('SELECT id, financial_amount FROM virtual_reservations')).toEqual([{ id: reservationId, financial_amount: '37500.0000000000' }]);
    expect(await ds.query("SELECT evidence->>'failedCheck' AS reason FROM request_validations WHERE validation_code = 'APPROVAL_FINANCIAL'"))
      .toEqual([{ reason: 'INSUFFICIENT_CREDIT' }]);

    fetchOrder.mockResolvedValueOnce(erpResponse({
      'tipo-frete': 'CIF', 'preco-unitario': 3100, 'valor-frete': 100, 'valor-limite-credito': 40000,
    }));
    await approve(id).expect(200);
    expect(await ds.query('SELECT id, financial_amount FROM virtual_reservations')).toEqual([{ id: reservationId, financial_amount: '40000.0000000000' }]);
    expect(await ds.query('SELECT estimated_amount FROM loading_requests WHERE id = $1', [id])).toEqual([{ estimated_amount: '40000.0000000000' }]);
  });

  it('desconta o compromisso de outra solicitacao ate a reprovacao sem execucao', async () => {
    const first = await submit();
    const second = await submit('XYZ1A23');
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'valor-limite-credito': 37500 }));
    await approve(second.id).expect(422);
    await reject(first.id).expect(200);
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'valor-limite-credito': 37500 }));
    await approve(second.id).expect(200);
    expect(await committed(first.id)).toMatchObject({ status: 'REJECTED', reservationStatus: 'RELEASED' });
  });

  it('revalida todos os pedidos vinculados e preserva as reservas de FINAL_SALDO', async () => {
    const { id } = await submit();
    const additionalOrderId = randomUUID();
    await ds.query("UPDATE loading_requests SET kind = 'FINAL_SALDO', requested_quantity = NULL WHERE id = $1", [id]);
    await ds.query(`
      INSERT INTO request_orders (id, request_id, order_number, customer_cnpj, item_code, requested_quantity)
      VALUES ($1, $2, 6650, $3, 'PRODUTO-A', 2)
    `, [additionalOrderId, id, cnpj]);
    await ds.query(`
      INSERT INTO virtual_reservations (id, request_order_id, quantity, status) VALUES ($1, $2, 2, 'ACTIVE')
    `, [randomUUID(), additionalOrderId]);
    const detail = await details(id).expect(200);
    expect(detail.body).toMatchObject({ kind: 'FINAL_SALDO', totalQuantity: '14.5000' });
    fetchOrder.mockResolvedValueOnce(erpResponse()).mockResolvedValueOnce(erpResponse({ 'nr-pedido': 6650, 'vl-disponivel': 1 }));
    await approve(id).expect(422);
    expect(await ds.query("SELECT id FROM virtual_reservations WHERE status = 'ACTIVE'")).toHaveLength(2);
    fetchOrder.mockResolvedValueOnce(erpResponse()).mockResolvedValueOnce(erpResponse({ 'nr-pedido': 6650, 'vl-disponivel': 2 }));
    await approve(id).expect(200);
    expect(await ds.query("SELECT id FROM virtual_reservations WHERE status = 'ACTIVE'")).toHaveLength(2);
  });

  it('bloqueia aprovacao com reserva de quantidade inconsistente', async () => {
    const { id } = await submit();
    await ds.query('UPDATE virtual_reservations SET quantity = 1 WHERE id = $1', [(await committed(id)).reservationId]);
    const response = await approve(id).expect(422);
    expect(response.body.error.code).toBe('RESERVATION_INCONSISTENT');
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
  });

  it('preserva estado e reserva em falha ou timeout Datasul', async () => {
    const { id } = await submit();
    fetchOrder.mockRejectedValueOnce(new Error('falha'));
    await approve(id).expect(502);
    fetchOrder.mockImplementationOnce(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    await approve(id).expect(502);
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
    expect(await ds.query('SELECT id FROM approval_decisions WHERE request_id = $1', [id])).toEqual([]);
    expect(await ds.query("SELECT id FROM request_events WHERE request_id = $1 AND event_type = 'APPROVAL_BLOCKED'", [id])).toHaveLength(2);
  });

  it('em producao bloqueia credito ausente e aprova com saldo liquido suficiente', async () => {
    const { id } = await submit();
    vi.stubEnv('NODE_ENV', 'production');
    resetConfigForTests();
    app = createApp(ds);
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'valor-limite-credito': undefined }));
    const rejected = await approve(id).expect(422);
    expect(rejected.body.error.code).toBe('INVALID_CREDIT_AMOUNT');
    expect(await committed(id)).toMatchObject({ status: 'PENDING_APPROVAL', reservationStatus: 'ACTIVE' });
    expect(await ds.query('SELECT id FROM notifications WHERE request_id = $1', [id])).toEqual([]);
    fetchOrder.mockResolvedValueOnce(erpResponse({ 'valor-limite-credito': 37500 }));
    await approve(id).expect(200);
    expect(await committed(id)).toMatchObject({ status: 'APPROVED', reservationStatus: 'ACTIVE' });
    expect(await ds.query('SELECT template_code FROM notifications WHERE request_id = $1', [id])).toEqual([
      { template_code: 'SOLICITACAO_APROVADA' },
    ]);
  });
});
