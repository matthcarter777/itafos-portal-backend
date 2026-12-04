import { AppError } from '../../shared/errors/app-error';
import { normalizeCnpj } from '../../shared/security/cnpj';
import { toScaledInteger } from '../../shared/utils/decimal';
import type { DatasulClient } from '../datasul/datasul.client';

export function orderUnavailable() {
  return new AppError(422, 'ORDER_UNAVAILABLE', 'Nao foi possivel aceitar o pedido com os dados informados');
}

export async function getEligibleOrder(datasul: Pick<DatasulClient, 'getOrder'>, cnpj: string, orderNumber: number) {
  const order = await datasul.getOrder(cnpj, orderNumber).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'DATASUL_ORDER_NOT_FOUND') throw orderUnavailable();
    if (error instanceof AppError) throw new AppError(error.status, 'ORDER_LOOKUP_UNAVAILABLE', 'Consulta de pedido temporariamente indisponivel');
    throw error;
  });
  const owner = order.customerCnpj;
  if (
    !owner || !/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(owner) || normalizeCnpj(owner) !== cnpj
    || order.effectiveStatus.trim() !== 'Completo'
    || !['Aberto', 'Atendido Parcial'].includes(order.orderStatus.trim())
    || order.mla500.trim() !== 'Aprovado'
    || !['Aprovado', 'Aprovado Automaticamente'].includes(order.mla21.trim())
    || toScaledInteger(order.availableQuantity) <= 0n
  ) throw orderUnavailable();
  return order;
}
