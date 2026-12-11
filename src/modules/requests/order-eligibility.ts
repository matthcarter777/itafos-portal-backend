import { AppError } from '../../shared/errors/app-error';
import { toScaledInteger } from '../../shared/utils/decimal';
import type { DatasulClient } from '../datasul/datasul.client';
import { matchesDatasulOwner, type NormalizedDatasulOrder } from '../datasul/datasul.schemas';

export function orderUnavailable() {
  return new AppError(422, 'ORDER_UNAVAILABLE', 'Nao foi possivel aceitar o pedido com os dados informados');
}

export async function getEligibleOrder(
  datasul: Pick<DatasulClient, 'getOrder'>, cnpj: string, orderNumber: number,
  onFailure?: (check: string, order?: NormalizedDatasulOrder) => void,
) {
  const order = await datasul.getOrder(cnpj, orderNumber).catch((error: unknown) => {
    if (error instanceof AppError) {
      onFailure?.(error.code);
      if (error.code === 'DATASUL_ORDER_NOT_FOUND') throw orderUnavailable();
      throw new AppError(error.status, 'ORDER_LOOKUP_UNAVAILABLE', 'Consulta de pedido temporariamente indisponivel');
    }
    throw error;
  });
  const owner = order.customerCnpj;
  const failed = [
    ['OWNER', owner != null && matchesDatasulOwner(owner, cnpj)],
    ['EFFECTIVE_STATUS', order.effectiveStatus.trim() === 'Completo'],
    ['ORDER_STATUS', ['Aberto', 'Atendido Parcial'].includes(order.orderStatus.trim())],
    ['MLA_500', order.mla500.trim() === 'Aprovado'],
    ['MLA_21', ['Aprovado', 'Aprovado Automaticamente'].includes(order.mla21.trim())],
    ['AVAILABLE_QUANTITY', toScaledInteger(order.availableQuantity) > 0n],
  ] as const;
  const firstFailure = failed.find(([, passed]) => !passed);
  if (firstFailure) {
    onFailure?.(firstFailure[0], order);
    throw orderUnavailable();
  }
  return order;
}
