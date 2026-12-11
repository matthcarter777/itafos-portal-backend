import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, vi } from 'vitest';
import { DatasulClient } from '../../src/modules/datasul/datasul.client';
import { datasulResponseSchema } from '../../src/modules/datasul/datasul.schemas';
const payload = { data: [{
  'nome-matriz': 'ALUNORTE', 'nome-abrev': 'ALUNORTE', 'nr-pedido': 6666, 'cod-emitente': 123,
  'cod-item-ped': 'ITEM-A', 'vl-disponivel': '22.0000', 'preco-unitario': '325.50',
  'valor-limite-credito': '10000.00', 'data-validade-credito': '2027-01-01',
  efetivado: 'Completo', 'sit-pedido': 'Aberto', 'status-mla-500': 'Aprovado',
  'status-mla-21': 'Aprovado Automaticamente',
}] };
const credentials = { username: 'servico-teste', password: 'senha:teste' };
describe('Cliente Datasul isolado', () => {
  it('valida o novo contrato sem valor-unitario e preserva campos adicionais', () => {
    const order = {
      ...payload.data[0], 'nome-abrev': 'SUZANO', 'nr-pedido': 6649, cnpj: '16404287022205',
      'preco-unitario': 3000, 'valor-frete': 1000, 'vl-disponivel': 247.88,
    };
    expect(datasulResponseSchema.parse({ data: [order] })).toEqual({ data: [order] });
    expect(datasulResponseSchema.safeParse({
      data: [{ ...order, 'preco-unitario': undefined, 'valor-unitario': 3000 }],
    }).success).toBe(false);
  });

  it('consulta um servidor HTTP local com o fetch nativo e preserva os campos decimais', async () => {
    const server = createServer((req, res) => {
      const expectedPath = '/api/esp/v1/pedidoCliente/pedidoVenda?cnpj_cli=11222333000181&nr-pedido=6666';
      if (req.method !== 'GET' || req.url !== expectedPath) {
        res.writeHead(404).end();
      } else if (req.headers.authorization !== 'Basic c2Vydmljby10ZXN0ZTpzZW5oYTp0ZXN0ZQ==') {
        res.writeHead(401).end();
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ ...payload.data[0], 'vl-disponivel': 247.88, 'preco-unitario': 3000, 'valor-frete': 1000 }] }));
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const { port } = server.address() as AddressInfo;
      const client = new DatasulClient({ baseUrl: `http://127.0.0.1:${port}`, ...credentials });
      await expect(client.getOrder('11222333000181', 6666)).resolves.toMatchObject({
        availableQuantity: '247.88', unitPrice: '3000',
        raw: { 'vl-disponivel': 247.88, 'preco-unitario': 3000, 'valor-frete': 1000 },
      });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
  it('consulta um pedido e reconhece o credito liquido informado pelo Datasul', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url, options) => {
      expect(String(url)).toContain('nr-pedido=6666');
      expect(String(url)).toContain('cnpj_cli=11222333000181');
      expect(options?.redirect).toBe('error');
      expect(new Headers(options?.headers).get('authorization')).toBe('Basic c2Vydmljby10ZXN0ZTpzZW5oYTp0ZXN0ZQ==');
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    const client = new DatasulClient({ baseUrl: 'https://datasul.example', ...credentials, fetchImpl });
    const response = await client.getOrder('11.222.333/0001-81', 6666);
    expect(response.matrixName).toBe('ALUNORTE');
    expect(response.unitPrice).toBe('325.5');
    expect(response.creditValueIsNetAvailable).toBe(true);
    expect(response.reportedCreditValue).toBe('10000.00');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('rejeita contrato invalido ou retorno de varios pedidos', async () => {
    const badClient = new DatasulClient({
      baseUrl: 'https://datasul.example', ...credentials,
      fetchImpl: vi.fn<typeof fetch>(async () => Response.json({ data: [payload.data[0], payload.data[0]] })),
    });
    await expect(badClient.getOrder('11222333000181', 6666)).rejects.toMatchObject({ code: 'DATASUL_SCHEMA_MISMATCH' });
  });
  it('nao exige conexao no construtor e reporta configuracao ausente', async () => {
    const client = new DatasulClient({ baseUrl: '' });
    await expect(client.getOrder('11222333000181', 6666)).rejects.toMatchObject({ code: 'DATASUL_NOT_CONFIGURED' });
  });
  it('nao consulta o Datasul com credenciais incompletas', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new DatasulClient({ baseUrl: 'https://datasul.example', username: credentials.username, fetchImpl });
    await expect(client.getOrder('11222333000181', 6666)).rejects.toMatchObject({ code: 'DATASUL_NOT_CONFIGURED' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it.each([
    [401, 502, 'DATASUL_AUTH_FAILED'],
    [403, 502, 'DATASUL_ACCESS_DENIED'],
    [404, 404, 'DATASUL_ORDER_NOT_FOUND'],
    [500, 502, 'DATASUL_HTTP_ERROR'],
    [503, 502, 'DATASUL_HTTP_ERROR'],
  ])('classifica HTTP %i do Datasul', async (upstream, status, code) => {
    const client = new DatasulClient({
      baseUrl: 'https://datasul.example', ...credentials,
      fetchImpl: vi.fn<typeof fetch>(async () => new Response('detalhes internos', { status: upstream })),
    });
    await expect(client.getOrder('11222333000181', 6666)).rejects.toMatchObject({ status, code });
  });

  it('classifica JSON invalido e timeout durante a leitura do corpo', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('HTML'))
      .mockImplementationOnce(async (_url, options) => new Response(new ReadableStream({
        start(controller) {
          const signal = options?.signal;
          signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      })));
    const client = new DatasulClient({ baseUrl: 'https://datasul.example', ...credentials, timeoutMs: 100, fetchImpl });
    await expect(client.getOrder('11222333000181', 6666)).rejects.toMatchObject({ status: 502, code: 'DATASUL_BAD_JSON' });
    await expect(client.getOrder('11222333000181', 6666)).rejects.toMatchObject({ status: 502, code: 'DATASUL_TIMEOUT' });
  });
});
