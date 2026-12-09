import { getConfig } from '../../config/env';
import { AppError } from '../../shared/errors/app-error';
import { datasulOrderParamsSchema, datasulResponseSchema, normalizeDatasulOrder } from './datasul.schemas';

export interface DatasulClientOptions {
  baseUrl: string;
  username?: string;
  password?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}
export class DatasulClient {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly options: DatasulClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }
  async getOrder(cnpj: string, orderNumber: number) {
    const validated = datasulOrderParamsSchema.parse({ cnpj, orderNumber });
    const { baseUrl, username, password } = this.options;
    if (!baseUrl || !username || !password) {
      throw new AppError(503, 'DATASUL_NOT_CONFIGURED', 'Integracao Datasul indisponivel');
    }
    const base = new URL(baseUrl);
    if (!['https:', 'http:'].includes(base.protocol)) throw new AppError(503, 'DATASUL_CONFIG_ERROR', 'URL Datasul invalida');
    const url = new URL('/api/esp/v1/pedidoCliente/pedidoVenda', base);
    url.searchParams.set('cnpj_cli', validated.cnpj);
    url.searchParams.set('nr-pedido', String(validated.orderNumber));
    const credentials = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    const signal = AbortSignal.timeout(this.options.timeoutMs ?? 8000);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET', redirect: 'error',
        headers: { Accept: 'application/json', Authorization: `Basic ${credentials}` },
        signal,
      });
    } catch {
      if (signal.aborted) throw new AppError(502, 'DATASUL_TIMEOUT', 'Tempo de consulta Datasul esgotado');
      throw new AppError(502, 'DATASUL_UNAVAILABLE', 'Nao foi possivel consultar o Datasul');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) throw orderNotFound();
      if (response.status === 401) throw new AppError(502, 'DATASUL_AUTH_FAILED', 'Autenticacao Datasul recusada');
      if (response.status === 403) throw new AppError(502, 'DATASUL_ACCESS_DENIED', 'Acesso Datasul recusado');
      throw new AppError(502, 'DATASUL_HTTP_ERROR', 'Resposta HTTP inesperada do Datasul', { upstreamStatus: response.status });
    }
    let json: unknown;
    try { json = await response.json(); }
    catch {
      if (signal.aborted) throw new AppError(502, 'DATASUL_TIMEOUT', 'Tempo de consulta Datasul esgotado');
      throw new AppError(502, 'DATASUL_BAD_JSON', 'Resposta invalida do Datasul');
    }
    const parsed = datasulResponseSchema.safeParse(json);
    if (!parsed.success) throw new AppError(502, 'DATASUL_SCHEMA_MISMATCH', 'Contrato de resposta do Datasul inesperado');
    const [order] = parsed.data.data;
    if (!order) throw orderNotFound();
    if (Number(order['nr-pedido']) !== validated.orderNumber) {
      throw new AppError(502, 'DATASUL_ORDER_MISMATCH', 'Pedido retornado difere do consultado');
    }
    return normalizeDatasulOrder(order);
  }
}

function orderNotFound() {
  return new AppError(404, 'DATASUL_ORDER_NOT_FOUND', 'Pedido nao encontrado');
}

export function makeDatasulClient() {
  const cfg = getConfig();
  return new DatasulClient({
    baseUrl: cfg.DATASUL_BASE_URL, username: cfg.DATASUL_USERNAME, password: cfg.DATASUL_PASSWORD,
    timeoutMs: cfg.DATASUL_TIMEOUT_MS,
  });
}
