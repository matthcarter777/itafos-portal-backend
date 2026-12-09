import { getConfig } from '../src/config/env';
import { makeDatasulClient } from '../src/modules/datasul/datasul.client';
import { datasulOrderParamsSchema, matchesDatasulOwner } from '../src/modules/datasul/datasul.schemas';
import { AppError } from '../src/shared/errors/app-error';
import { cnpjSchema } from '../src/shared/http/common-schemas';

async function run() {
  const config = getConfig();
  if (config.NODE_ENV !== 'development') {
    throw new AppError(403, 'SMOKE_DEVELOPMENT_ONLY', 'Use NODE_ENV=development');
  }
  if (!config.DATASUL_BASE_URL.startsWith('https://')) {
    throw new AppError(503, 'SMOKE_HTTPS_REQUIRED', 'Configure uma URL HTTPS para o Datasul');
  }

  const args = process.argv.slice(2);
  const [cnpjInput, orderInput, otherCnpjInput] = args;
  const { cnpj, orderNumber } = datasulOrderParamsSchema.parse({ cnpj: cnpjInput, orderNumber: orderInput });
  const otherCnpj = otherCnpjInput === undefined ? undefined : cnpjSchema.parse(otherCnpjInput);
  if (args.length > 3 || otherCnpj === cnpj) {
    throw new AppError(400, 'SMOKE_INVALID_ARGUMENTS', 'Informe CNPJs distintos para o teste de titularidade');
  }

  const client = makeDatasulClient();
  const order = await client.getOrder(cnpj, orderNumber);
  if (order.customerCnpj != null && !matchesDatasulOwner(order.customerCnpj, cnpj)) {
    throw new AppError(422, 'SMOKE_OWNER_MISMATCH', 'CNPJ do retorno diverge do CNPJ consultado');
  }
  console.log(order.customerCnpj == null ? 'DATASUL_OK_SEM_CNPJ_NO_RETORNO' : 'DATASUL_OK_CNPJ_CONFIRMADO');
  if (!otherCnpj) return;

  try {
    await client.getOrder(otherCnpj, orderNumber);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'DATASUL_ORDER_NOT_FOUND') throw error;
    console.log('DATASUL_FILTRO_OK_PARA_O_PAR_TESTADO');
    return;
  }
  throw new AppError(422, 'SMOKE_FILTER_FAILED', 'Datasul retornou um pedido para o CNPJ nao titular');
}

run().catch((error: unknown) => {
  const status = error instanceof AppError ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus : undefined;
  const code = error instanceof AppError ? error.code : 'DATASUL_SMOKE_INPUT_OR_CONFIG_ERROR';
  console.error(status === undefined ? code : `${code} HTTP_${status}`);
  process.exitCode = 1;
});
