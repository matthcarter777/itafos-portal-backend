import { describe, it, expect, vi } from 'vitest';
import { DatasulClient } from '../../src/modules/datasul/datasul.client';
const payload = { data: [{
  'nome-matriz': 'ALUNORTE', 'nr-pedido': 6666, 'cod-emitente': 123,
  'cod-item-ped': 'ITEM-A', 'vl-disponivel': '22.0000', 'valor-unitario': '325.50',
  'valor-limite-credito': '10000.00', 'data-validade-credito': '2027-01-01',
  efetivado: 'Completo', 'sit-pedido': 'Aberto', 'status-mla-500': 'Aprovado',
  'status-mla-21': 'Aprovado Automaticamente',
}] };
const credentials = { username: 'servico-teste', password: 'senha:teste' };
describe('Cliente Datasul isolado', () => {
  it('consulta um pedido e nao considera valor-limite-credito como livre', async () => {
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
    expect(response.creditValueIsNetAvailable).toBe(false);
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
});
