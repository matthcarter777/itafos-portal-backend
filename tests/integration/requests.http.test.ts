import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { resetConfigForTests } from '../../src/config/env';
import { initializeTestDatabase } from '../helpers/test-database';
import { getAvailableQuantity } from '../../src/modules/reservations/order-availability';

const testUrl = process.env.TEST_DATABASE_URL;
const base = '/api/v1/public/requests/drafts';
const customerCnpj = '11222333000181';
const draftInput = {
  kind: 'PARCIAL', customerEmail: 'cliente@example.com', requestedFor: '2027-02-01',
  requestedQuantity: '12.5000', orders: [{ cnpj: customerCnpj, orderNumber: 6666 }],
};
const datasulOrder = {
  cnpj: '11.222.333/0001-81', 'nome-matriz': ' ALUNORTE ', 'nome-abrev': 'ALUNORTE', 'nr-pedido': 6666, 'cod-emitente': 4962,
  'cod-item-ped': '2100001', 'vl-disponivel': '22.00', 'preco-unitario': '2986.13',
  'tipo-frete': 'FOB',
  'valor-limite-credito': '6100000.0', 'data-validade-credito': '2027-01-01',
  efetivado: 'Completo', 'sit-pedido': 'Atendido Parcial', 'status-mla-500': 'Aprovado',
  'status-mla-21': 'Aprovado Automaticamente', 'campo-adicional': 'valor original',
};
const datasulResponse = (data: object[]) => Response.json({ data });

describe.skipIf(!testUrl)('Fluxo publico PARCIAL com PostgreSQL', () => {
  let ds: DataSource;
  let app: ReturnType<typeof createApp>;
  const fetchOrder = vi.fn<typeof fetch>();

  const createDraft = (input = draftInput) => request(app).post(base).send(input);
  const saveTransport = (draftToken: string, vehiclePlate = 'ABC-1D23') => request(app).put(`${base}/transport`).send({
    draftToken, transporterCnpj: '11.222.333/0001-81', driverName: ' Maria Silva ', vehiclePlate,
  });
  const finalize = (draftToken: string) => request(app).post(`${base}/finalize`).send({ draftToken });
  async function prepareDraft(vehiclePlate?: string, input = draftInput): Promise<string> {
    const { body } = await createDraft(input).expect(201);
    await saveTransport(body.draftToken, vehiclePlate).expect(204);
    return body.draftToken;
  }

  beforeAll(async () => {
    ds = await initializeTestDatabase(testUrl);
  });
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); });
  beforeEach(async () => {
    await ds.query('TRUNCATE TABLE loading_requests CASCADE');
    vi.stubEnv('DATASUL_BASE_URL', 'https://datasul.example');
    vi.stubEnv('DATASUL_USERNAME', 'servico-teste');
    vi.stubEnv('DATASUL_PASSWORD', 'senha:teste');
    vi.stubEnv('DATASUL_TIMEOUT_MS', '1000');
    resetConfigForTests();
    fetchOrder.mockReset().mockImplementation(async () => datasulResponse([datasulOrder]));
    vi.stubGlobal('fetch', fetchOrder);
    app = createApp(ds);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetConfigForTests();
  });

  it('valida um pedido, persiste token com hash e cria rascunho sem reservar', async () => {
    const response = await createDraft().expect(201).expect('Cache-Control', 'no-store');
    expect(response.body).toEqual({
      draftToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), expiresAt: expect.any(String), status: 'DRAFT',
    });
    const [[url, options]] = fetchOrder.mock.calls;
    expect(String(url)).toBe('https://datasul.example/api/esp/v1/pedidoCliente/pedidoVenda?cnpj_cli=11222333000181&nr-pedido=6666');
    expect(options?.headers).toMatchObject({ Authorization: 'Basic c2Vydmljby10ZXN0ZTpzZW5oYTp0ZXN0ZQ==' });
    const [draft] = await ds.query('SELECT status, public_protocol, draft_token_hash FROM loading_requests');
    expect(draft).toEqual({
      status: 'DRAFT', public_protocol: null,
      draft_token_hash: createHash('sha256').update(response.body.draftToken).digest('hex'),
    });
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
  });

  it.each([
    ['inexistente', []],
    ['nao efetivado', [{ ...datasulOrder, efetivado: 'Incompleto' }]],
    ['encerrado', [{ ...datasulOrder, 'sit-pedido': 'Encerrado' }]],
    ['com MLA 500 nao aprovado', [{ ...datasulOrder, 'status-mla-500': 'Bloqueado' }]],
    ['com MLA 21 nao aprovado', [{ ...datasulOrder, 'status-mla-21': 'Pendente' }]],
    ['de outro CNPJ', [{ ...datasulOrder, cnpj: '19131243000197' }]],
    ['sem CNPJ no retorno', [{ ...datasulOrder, cnpj: undefined }]],
    ['sem saldo', [{ ...datasulOrder, 'vl-disponivel': 0 }]],
  ])('recusa pedido %s com o mesmo erro publico', async (_label, data) => {
    fetchOrder.mockResolvedValueOnce(datasulResponse(data));
    const response = await createDraft().expect(422);
    expect(response.body.error).toEqual({
      code: 'ORDER_UNAVAILABLE', message: 'Nao foi possivel aceitar o pedido com os dados informados',
    });
    expect(await ds.query('SELECT id FROM loading_requests')).toEqual([]);
  });

  it('recusa resposta com mais de um item', async () => {
    fetchOrder.mockResolvedValueOnce(datasulResponse([datasulOrder, datasulOrder]));
    await createDraft().expect(502);
  });

  it('cria rascunho com preco-unitario e grava o valor sem acrescentar frete', async () => {
    const cnpj = '16404287022205';
    const orderNumber = 6649;
    fetchOrder.mockResolvedValueOnce(datasulResponse([{
      ...datasulOrder, cnpj, 'nr-pedido': orderNumber, 'nome-abrev': 'SUZANO', 'sit-pedido': 'Aberto',
      'preco-unitario': 3000, 'valor-frete': 1000, 'vl-disponivel': 247.88,
    }]));
    await createDraft({ ...draftInput, orders: [{ cnpj, orderNumber }] }).expect(201);
    expect(await ds.query('SELECT unit_price_snapshot FROM request_orders')).toEqual([{ unit_price_snapshot: '3000.000000' }]);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
  });

  it('recusa a falta de preco-unitario no rascunho e na finalizacao sem criar reserva', async () => {
    const legacyOrder = { ...datasulOrder, 'preco-unitario': undefined, 'valor-unitario': 2986.13 };
    fetchOrder.mockResolvedValueOnce(datasulResponse([legacyOrder]));
    await createDraft().expect(502);
    expect(await ds.query('SELECT id FROM loading_requests')).toEqual([]);

    const token = await prepareDraft();
    fetchOrder.mockResolvedValueOnce(datasulResponse([legacyOrder]));
    await finalize(token).expect(502);
    expect(await ds.query('SELECT status FROM loading_requests')).toEqual([{ status: 'DRAFT' }]);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
  });

  it('exige o CNPJ do proprietario na revalidacao antes de reservar', async () => {
    const token = await prepareDraft();
    fetchOrder.mockResolvedValueOnce(datasulResponse([{ ...datasulOrder, cnpj: undefined }]));
    await finalize(token).expect(422);
    fetchOrder.mockResolvedValueOnce(datasulResponse([{ ...datasulOrder, cnpj: '19131243000197' }]));
    await finalize(token).expect(422);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
  });

  it.each([401, 403, 404, 500])('trata HTTP %i do Datasul na finalizacao sem expor dados ou reservar', async (status) => {
    const token = await prepareDraft();
    fetchOrder.mockResolvedValueOnce(new Response('credenciais e detalhes privados', { status }));
    const response = await finalize(token).expect(status === 404 ? 422 : 502);
    expect(response.body.error.code).toBe(status === 404 ? 'ORDER_UNAVAILABLE' : 'ORDER_LOOKUP_UNAVAILABLE');
    expect(response.body.error).not.toHaveProperty('details');
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
    expect(await ds.query('SELECT status FROM loading_requests')).toEqual([{ status: 'DRAFT' }]);
  });

  it('recusa volume acima da disponibilidade', async () => {
    await createDraft({ ...draftInput, requestedQuantity: '22.0001' }).expect(422);
  });

  it('mantem rascunho sem protocolo quando falta credito e aceita o valor CIF exato', async () => {
    const cif = { ...datasulOrder, 'tipo-frete': ' cif ', 'preco-unitario': '10.000001', 'valor-frete': '2.999999',
      'valor-total-frete': 100, 'valor-limite-credito': '162.4999999999' };
    fetchOrder.mockImplementation(async () => datasulResponse([cif]));
    const token = await prepareDraft();
    const denied = await finalize(token).expect(422);
    expect(denied.body.error).toMatchObject({ code: 'ORDER_UNAVAILABLE' });
    expect(denied.body.error).not.toHaveProperty('details');
    expect(await ds.query('SELECT status, public_protocol FROM loading_requests')).toEqual([{ status: 'DRAFT', public_protocol: null }]);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
    expect(await ds.query("SELECT evidence->>'failedCheck' AS reason FROM request_validations WHERE validation_code = 'CREDIT_REVIEW'"))
      .toEqual([{ reason: 'INSUFFICIENT_CREDIT' }]);

    fetchOrder.mockResolvedValueOnce(datasulResponse([{ ...cif, 'valor-limite-credito': '162.5000000000' }]));
    await finalize(token).expect(200);
    expect(await ds.query('SELECT financial_amount FROM virtual_reservations')).toEqual([{ financial_amount: '162.5000000000' }]);
  });

  it('permite rascunho e impede finalizacao com modalidade ausente ou saldo invalido', async () => {
    fetchOrder.mockImplementation(async () => datasulResponse([{ ...datasulOrder, 'tipo-frete': undefined }]));
    const token = await prepareDraft();
    await finalize(token).expect(422);
    fetchOrder.mockResolvedValueOnce(datasulResponse([{ ...datasulOrder, 'valor-limite-credito': -1 }]));
    await finalize(token).expect(422);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
    expect(await ds.query("SELECT evidence->>'failedCheck' AS reason FROM request_validations WHERE validation_code = 'CREDIT_REVIEW'"))
      .toEqual(expect.arrayContaining([{ reason: 'INVALID_FREIGHT_TYPE' }, { reason: 'INVALID_CREDIT_AMOUNT' }]));
  });

  it.each([
    ['mesmo CNPJ', customerCnpj, 'INSUFFICIENT_CREDIT'],
    ['outro CNPJ da matriz', '16404287022205', 'SHARED_CREDIT_UNVERIFIED'],
  ])('serializa compromissos concorrentes de pedidos distintos para %s', async (_label, secondCnpj, failedCheck) => {
    fetchOrder.mockImplementation(async (resource) => {
      const url = new URL(String(resource));
      return datasulResponse([{
        ...datasulOrder, cnpj: url.searchParams.get('cnpj_cli'), 'nr-pedido': Number(url.searchParams.get('nr-pedido')),
        'preco-unitario': 10, 'valor-limite-credito': secondCnpj === customerCnpj ? 125 : 1000,
      }]);
    });
    const first = await prepareDraft();
    const second = await prepareDraft('DEF1234', { ...draftInput, orders: [{ cnpj: secondCnpj, orderNumber: 6667 }] });
    const outcomes = await Promise.all([finalize(first), finalize(second)]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect(await ds.query('SELECT financial_amount FROM virtual_reservations')).toEqual([{ financial_amount: '125.0000000000' }]);
    expect(await ds.query("SELECT evidence->>'failedCheck' AS reason FROM request_validations WHERE validation_code = 'CREDIT_REVIEW' AND result = 'FAIL'"))
      .toEqual([{ reason: failedCheck }]);
  });

  it('mantem compromisso finalizado ate haver evidencia financeira e abate apenas a parcela refletida', async () => {
    let credit = '125';
    fetchOrder.mockImplementation(async (resource) => {
      const orderNumber = Number(new URL(String(resource)).searchParams.get('nr-pedido'));
      return datasulResponse([{ ...datasulOrder, 'nr-pedido': orderNumber, 'preco-unitario': 10, 'valor-limite-credito': credit }]);
    });
    await finalize(await prepareDraft()).expect(200);
    await ds.query("UPDATE loading_requests SET status = 'FINALIZED'");
    await ds.query("UPDATE virtual_reservations SET status = 'CONSUMED'");
    const second = await prepareDraft('DEF1234', { ...draftInput, orders: [{ cnpj: customerCnpj, orderNumber: 6667 }] });
    await finalize(second).expect(422);
    const [firstOrder] = await ds.query('SELECT id FROM request_orders WHERE order_number = 6666');
    await ds.query("INSERT INTO reconciliations (id,request_order_id,state) VALUES ($1,$2,'MATCHED')", [randomUUID(), firstOrder.id]);
    await finalize(second).expect(422);
    for (const reference of ['ERP-1', 'ERP-1-RETRY']) {
      await ds.query(`
        INSERT INTO reconciliations (id, request_order_id, state, erp_credit_reflected_amount, erp_credit_reference)
        VALUES ($1, $2, 'MATCHED', 100, $3)
      `, [randomUUID(), firstOrder.id, reference]);
    }
    credit = '149.9999999999';
    await finalize(second).expect(422);
    credit = '150';
    await finalize(second).expect(200);
  });

  it('bloqueia novo consumo quando compromisso anterior tem valor desconhecido', async () => {
    const initial = await prepareDraft('ABC1D23', { ...draftInput, requestedQuantity: '2.0000' });
    await finalize(initial).expect(200);
    await ds.query('UPDATE virtual_reservations SET financial_amount = NULL');
    const another = await prepareDraft('DEF1234');
    await finalize(another).expect(422);
    expect(await ds.query("SELECT evidence->>'failedCheck' AS reason FROM request_validations WHERE validation_code = 'CREDIT_REVIEW' AND result = 'FAIL'"))
      .toEqual([{ reason: 'FINANCIAL_COMMITMENT_UNKNOWN' }]);
  });

  it('libera cancelamento sem execucao, mas conserva cancelamento com execucao mesmo apos baixa fisica', async () => {
    const initial = await prepareDraft('ABC1D23', { ...draftInput, requestedQuantity: '2.0000' });
    await finalize(initial).expect(200);
    const [cancelled] = await ds.query("SELECT id FROM loading_requests WHERE status = 'PENDING_APPROVAL'");
    await ds.query("UPDATE loading_requests SET status = 'CANCELLED' WHERE id = $1", [cancelled.id]);
    fetchOrder.mockImplementation(async () => datasulResponse([{ ...datasulOrder, 'valor-limite-credito': '37326.625' }]));
    const another = await prepareDraft('DEF1234');
    await finalize(another).expect(422);
    await ds.query("UPDATE virtual_reservations SET status = 'RELEASED', released_at = now()");
    await ds.query(`
      INSERT INTO loading_operations (id, request_id, status, started_at)
      VALUES ($1, $2, 'CANCELLED', now())
    `, [randomUUID(), cancelled.id]);
    await finalize(another).expect(422);
    await ds.query('UPDATE loading_operations SET started_at = NULL WHERE request_id = $1', [cancelled.id]);
    await finalize(another).expect(200);
  });

  it('registra avaliacao preliminar liquida e finaliza na configuracao normal', async () => {
    const token = await prepareDraft();
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
    expect(await ds.query("SELECT result, evidence FROM request_validations WHERE validation_code = 'DRAFT_FINANCIAL'"))
      .toEqual([{ result: 'PASS', evidence: expect.objectContaining({ creditSource: 'DATASUL_NET_AVAILABLE' }) }]);
    await finalize(token).expect(200);
  });

  it('recusa segundo pedido antes de consultar o Datasul', async () => {
    await createDraft({ ...draftInput, orders: [...draftInput.orders, { cnpj: customerCnpj, orderNumber: 6667 }] })
      .expect(422);
    expect(fetchOrder).not.toHaveBeenCalled();
  });

  it('desconta a reserva anterior e aceita exatamente o saldo restante', async () => {
    await finalize(await prepareDraft()).expect(200);
    await createDraft().expect(422);
    await createDraft({ ...draftInput, requestedQuantity: '9.5000' }).expect(201);
  });

  it('considera volume finalizado ainda sem baixa e libera apos conciliacao confirmada', async () => {
    await finalize(await prepareDraft()).expect(200);
    await ds.query("UPDATE loading_requests SET status = 'FINALIZED'");
    await ds.query("UPDATE virtual_reservations SET status = 'CONSUMED'");
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '22')).toBe(95000n);
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '0.5')).toBe(0n);
    await ds.query(`INSERT INTO reconciliations (id, request_order_id, state)
      SELECT $1, id, 'MATCHED' FROM request_orders`, [randomUUID()]);
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '22')).toBe(220000n);
  });

  it('considera carregamento cancelado com execucao e ignora rejeicao ou cancelamento sem execucao', async () => {
    await finalize(await prepareDraft()).expect(200);
    await ds.query("UPDATE loading_requests SET status = 'REJECTED'");
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '22')).toBe(220000n);
    await ds.query("UPDATE loading_requests SET status = 'CANCELLED'");
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '22')).toBe(220000n);
    await ds.query(`INSERT INTO loading_operations (id, request_id, started_at, status)
      SELECT $1, id, now(), 'CANCELLED' FROM loading_requests`, [randomUUID()]);
    expect(await getAvailableQuantity(ds.manager, customerCnpj, 6666, '22')).toBe(95000n);
  });

  it('serializa finalizacoes de rascunhos concorrentes para o mesmo pedido', async () => {
    const first = await prepareDraft();
    const second = await prepareDraft('DEF1234');
    const responses = await Promise.all([finalize(first), finalize(second)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 422]);
    expect(await ds.query('SELECT quantity FROM virtual_reservations')).toEqual([{ quantity: '12.5000' }]);
  });

  it('recusa rascunho expirado no transporte e na finalizacao', async () => {
    const token = await prepareDraft();
    await ds.query("UPDATE loading_requests SET draft_expires_at = now() - interval '1 minute'");
    await saveTransport(token).expect(404);
    await finalize(token).expect(404);
    expect(fetchOrder).toHaveBeenCalledTimes(1);
  });

  it('reenvios concorrentes do mesmo token retornam o protocolo original uma unica vez no banco', async () => {
    const token = await prepareDraft();
    const [first, retry] = await Promise.all([finalize(token).expect(200), finalize(token).expect(200)]);
    expect(first.body).toEqual(retry.body);
    expect(fetchOrder).toHaveBeenCalledTimes(2);
    expect(await ds.query('SELECT id FROM virtual_reservations')).toHaveLength(1);
    expect(await ds.query('SELECT id FROM request_events')).toHaveLength(1);
  });

  it('impede envio duplicado por outro rascunho com os mesmos dados da carga', async () => {
    const first = await prepareDraft();
    const second = await prepareDraft();
    await finalize(first).expect(200);
    const response = await finalize(second).expect(409);
    expect(response.body.error.code).toBe('SUBMISSION_CONFLICT');
    expect(await ds.query('SELECT id FROM virtual_reservations')).toHaveLength(1);
  });

  it('trata falha e timeout do Datasul com erro generico e permite reenvio', async () => {
    fetchOrder.mockRejectedValueOnce(new Error('erro interno do upstream'));
    const failedLookup = await createDraft().expect(502);
    const token = await prepareDraft();
    fetchOrder.mockImplementationOnce(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    }));
    const timeout = await finalize(token).expect(502);
    expect(failedLookup.body).toEqual(timeout.body);
    expect(timeout.body.error.code).toBe('ORDER_LOOKUP_UNAVAILABLE');
    expect(await ds.query('SELECT id FROM virtual_reservations')).toEqual([]);
    await finalize(token).expect(200);
  });

  it('finaliza com protocolo e persiste transporte, reserva, historico e snapshots financeiros exatos', async () => {
    const token = await prepareDraft();
    const finalOrder = { ...datasulOrder, 'preco-unitario': '2986.321001', 'valor-frete': 1000, 'valor-total-frete': 12500 };
    fetchOrder.mockResolvedValueOnce(datasulResponse([finalOrder]));
    const { body } = await finalize(token).expect(200);
    expect(body).toEqual({ protocol: expect.stringMatching(/^ITF-[a-f\d-]{36}$/), status: 'PENDING_APPROVAL' });
    expect(await ds.query('SELECT public_protocol, estimated_amount, status, matrix_name FROM loading_requests')).toEqual([{
      public_protocol: body.protocol, estimated_amount: '37329.0125125000', status: 'PENDING_APPROVAL', matrix_name: 'ALUNORTE',
    }]);
    expect(await ds.query('SELECT driver_name, vehicle_plate FROM request_transports')).toEqual([{ driver_name: 'Maria Silva', vehicle_plate: 'ABC1D23' }]);
    expect(await ds.query('SELECT order_number, requested_quantity, unit_price_snapshot FROM request_orders')).toEqual([{
      order_number: 6666, requested_quantity: '12.5000', unit_price_snapshot: '2986.321001',
    }]);
    expect(await ds.query('SELECT quantity, status FROM virtual_reservations')).toEqual([{ quantity: '12.5000', status: 'ACTIVE' }]);
    expect(await ds.query('SELECT previous_status, next_status FROM request_events')).toEqual([{ previous_status: 'DRAFT', next_status: 'PENDING_APPROVAL' }]);
    expect(await ds.query('SELECT validation_code, result, evidence FROM request_validations')).toEqual(expect.arrayContaining([
      { validation_code: 'DATASUL_DRAFT', result: 'PASS', evidence: expect.objectContaining({ datasul: datasulOrder }) },
      { validation_code: 'DATASUL_SUBMISSION', result: 'PASS', evidence: {
        datasul: finalOrder,
        reportedCreditValue: '6100000.0', creditValidity: '2027-01-01', creditValueIsNetAvailable: true,
      } },
      { validation_code: 'CREDIT_REVIEW', result: 'PASS', evidence: expect.objectContaining({ requestedAmount: '37329.0125125000' }) },
    ]));
    await saveTransport(token).expect(409);
  });

  it('reconsulta a disponibilidade e exige transporte antes de finalizar', async () => {
    const { body } = await createDraft().expect(201);
    await finalize(body.draftToken).expect(409);
    await saveTransport(body.draftToken).expect(204);
    fetchOrder.mockResolvedValueOnce(datasulResponse([{ ...datasulOrder, 'vl-disponivel': 12 }]));
    await finalize(body.draftToken).expect(422);
    expect(await ds.query('SELECT status FROM loading_requests')).toEqual([{ status: 'DRAFT' }]);
  });

  it('valida credito e finaliza em producao com Datasul simulado', async () => {
    const token = await prepareDraft();
    vi.stubEnv('NODE_ENV', 'production');
    resetConfigForTests();
    app = createApp(ds);
    await finalize(token).expect(200);
    expect(await ds.query('SELECT status FROM virtual_reservations')).toEqual([{ status: 'ACTIVE' }]);
    expect(fetchOrder).toHaveBeenCalledTimes(2);
  });

  it('limita tamanho e frequencia antes de consultar o Datasul', async () => {
    await createDraft({ ...draftInput, customerEmail: 'x'.repeat(8200) }).expect(413);
    for (let attempt = 0; attempt < 9; attempt += 1) {
      await createDraft({ ...draftInput, requestedQuantity: '0' }).expect(422);
    }
    await createDraft().expect(429);
    expect(fetchOrder).not.toHaveBeenCalled();
  });

  it('documenta as tres operacoes publicas sem JWT e a cardinalidade de pedidos', async () => {
    const { body: docs } = await request(app).get('/api/docs/openapi.json').expect(200);
    const draft = docs.paths[base].post;
    expect(draft.security).toEqual([]);
    expect(draft.requestBody.content['application/json'].schema.properties.orders).toMatchObject({ minItems: 1, maxItems: 1 });
    expect(docs.paths[`${base}/transport`].put.security).toEqual([]);
    expect(docs.paths[`${base}/finalize`].post.security).toEqual([]);
  });
});
