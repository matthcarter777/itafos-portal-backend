import type { EntityManager } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { fromScaledInteger, toScaledInteger } from '../../shared/utils/decimal';
import { datasulCreditAmountSchema, datasulFreightUnitPriceSchema, type NormalizedDatasulOrder } from '../datasul/datasul.schemas';

const moneyScale = 10;
const unitPriceScale = 6;
const money = (value: bigint) => fromScaledInteger(value, moneyScale);

export class FinancialValidationError extends AppError {
  constructor(code: string, message: string, public readonly evidence: Record<string, unknown> = {}) {
    super(422, code, message);
  }
}

export function calculateFinancialAmount(
  order: Pick<NormalizedDatasulOrder, 'unitPrice' | 'freightType' | 'freightUnitPrice'>, quantity: string,
) {
  const { freightType } = order;
  if (freightType !== 'CIF' && freightType !== 'FOB') {
    throw new FinancialValidationError('INVALID_FREIGHT_TYPE', 'Modalidade de frete ausente ou invalida');
  }
  const unitPrice = datasulFreightUnitPriceSchema.safeParse(order.unitPrice);
  const freight = freightType === 'CIF' ? datasulFreightUnitPriceSchema.safeParse(order.freightUnitPrice) : undefined;
  if (!unitPrice.success || toScaledInteger(unitPrice.data, unitPriceScale) < 0n ||
    (freight && (!freight.success || toScaledInteger(freight.data, unitPriceScale) < 0n))) {
    throw new FinancialValidationError('INVALID_FINANCIAL_PRICE', 'Preco unitario ou frete CIF ausente ou invalido');
  }
  const unitFreight = freight?.success ? toScaledInteger(freight.data, unitPriceScale) : 0n;
  const financialUnitPrice = toScaledInteger(unitPrice.data, unitPriceScale) + unitFreight;
  return {
    freightType,
    unitPrice: fromScaledInteger(toScaledInteger(unitPrice.data, unitPriceScale), unitPriceScale),
    unitFreight: fromScaledInteger(unitFreight, unitPriceScale),
    financialUnitPrice: fromScaledInteger(financialUnitPrice, unitPriceScale),
    amount: money(toScaledInteger(quantity) * financialUnitPrice),
  };
}

// O ERP ainda nao oferece uma chave estavel para separar limites compartilhados.
// Escritas financeiras adquirem este lock antes de bloquear pedidos individuais.
export async function lockFinancialCommitments(manager: EntityManager): Promise<void> {
  await manager.query("SELECT pg_advisory_xact_lock(hashtextextended('itafos:financial-commitments', 0))");
}

async function getCommitments(manager: EntityManager, customerCnpj: string, requestId: string) {
  const [totals]: { committed: string; unknownAmount: boolean; otherCustomer: boolean }[] = await manager.query(`
    WITH commitments AS (
      SELECT orders.id AS order_id, COALESCE(orders.customer_cnpj, request.customer_cnpj) AS customer_cnpj,
        request.status, execution.started, reservation.amount
      FROM loading_requests AS request
      LEFT JOIN request_orders AS orders ON orders.request_id = request.id
      CROSS JOIN LATERAL (
        SELECT EXISTS (
          SELECT 1 FROM loading_operations AS operation WHERE operation.request_id = request.id
            AND (operation.started_at IS NOT NULL OR operation.finished_at IS NOT NULL
              OR operation.status IN ('IN_PROGRESS', 'FINISHED'))
        ) OR EXISTS (
          SELECT 1 FROM virtual_reservations WHERE request_order_id = orders.id AND status = 'CONSUMED'
        ) AS started
      ) AS execution
      CROSS JOIN LATERAL (
        SELECT COUNT(*) AS reservation_count, CASE WHEN COUNT(*) > 0 AND NOT BOOL_OR(financial_amount IS NULL)
          THEN SUM(financial_amount) END AS amount
        FROM virtual_reservations
        WHERE request_order_id = orders.id AND (
          status IN ('ACTIVE', 'CONSUMED') OR (
            status = 'RELEASED' AND (released_at IS NULL OR request.status = 'FINALIZED' OR execution.started)
          )
        )
      ) AS reservation
      WHERE request.id <> $1 AND (
        request.status IN ('PENDING_APPROVAL', 'APPROVED', 'LOADING', 'FINALIZED')
        OR (request.status IN ('CANCELLED', 'REJECTED') AND (execution.started OR reservation.reservation_count > 0))
      )
    ), outstanding AS (
      SELECT customer_cnpj, amount - COALESCE((
        SELECT MAX(erp_credit_reflected_amount)
        FROM reconciliations
        WHERE request_order_id = commitments.order_id
          AND (commitments.status = 'FINALIZED' OR commitments.started)
          AND state = 'MATCHED' AND erp_credit_reflected_amount <= commitments.amount
      ), 0) AS amount
      FROM commitments
    )
    SELECT COALESCE(SUM(amount) FILTER (WHERE customer_cnpj = $2), 0)::text AS committed,
      COALESCE(BOOL_OR(amount IS NULL), false) AS "unknownAmount",
      COALESCE(BOOL_OR(customer_cnpj <> $2 AND (amount IS NULL OR amount > 0)), false) AS "otherCustomer"
    FROM outstanding
  `, [requestId, customerCnpj]);
  return totals;
}

export type FinancialOrder = { orderId: string; customerCnpj: string; quantity: string; order: NormalizedDatasulOrder };

export async function validateFinancialCredit(manager: EntityManager, requestId: string, orders: FinancialOrder[]) {
  const evidence: Record<string, unknown> = { creditSource: 'DATASUL_NET_AVAILABLE' };
  const lines: Array<ReturnType<typeof calculateFinancialAmount> & {
    orderId: string; orderNumber: number; matrixName: string; quantity: string; reportedCreditValue: string | null; creditValidity: string | null;
  }> = [];
  evidence.orders = lines;
  const first = orders[0];
  if (!first) throw new FinancialValidationError('INVALID_FINANCIAL_PRICE', 'Pedidos ausentes na avaliacao financeira', evidence);
  const customerCnpj = first.customerCnpj;
  if (orders.some((entry) => entry.customerCnpj !== customerCnpj)) {
    throw new FinancialValidationError('SHARED_CREDIT_UNVERIFIED', 'Credito compartilhado entre CNPJs sem contrato homologado', evidence);
  }
  let total = 0n;
  let lowestCredit: bigint | undefined;
  for (const { orderId, order, quantity } of orders) {
    let allocation: ReturnType<typeof calculateFinancialAmount>;
    try {
      allocation = calculateFinancialAmount(order, quantity);
    } catch (error) {
      if (!(error instanceof FinancialValidationError)) throw error;
      throw new FinancialValidationError(error.code, error.message, {
        ...evidence, invalidOrder: { orderId, freightType: order.freightType, unitPrice: order.unitPrice, freightUnitPrice: order.freightUnitPrice },
      });
    }
    lines.push({
      ...allocation, orderId, quantity, orderNumber: order.orderNumber, matrixName: order.matrixName,
      reportedCreditValue: order.reportedCreditValue, creditValidity: order.creditValidity,
    });
    const parsedCredit = datasulCreditAmountSchema.safeParse(order.raw['valor-limite-credito']);
    if (!parsedCredit.success || toScaledInteger(parsedCredit.data, moneyScale) < 0n) {
      throw new FinancialValidationError('INVALID_CREDIT_AMOUNT', 'Valor de credito ausente ou invalido', evidence);
    }
    const credit = toScaledInteger(parsedCredit.data, moneyScale);
    lowestCredit = lowestCredit === undefined || credit < lowestCredit ? credit : lowestCredit;
    total += toScaledInteger(allocation.amount, moneyScale);
  }
  const commitments = await getCommitments(manager, customerCnpj, requestId);
  const committed = toScaledInteger(commitments.committed, moneyScale);
  const credit = lowestCredit ?? 0n;
  const effectiveCredit = credit - committed;
  Object.assign(evidence, {
    requestedAmount: money(total), reportedCredit: money(credit), portalOutstanding: money(committed),
    effectiveCredit: money(effectiveCredit),
    otherCustomer: commitments.otherCustomer, unknownAmount: commitments.unknownAmount,
  });
  if (commitments.otherCustomer) {
    throw new FinancialValidationError('SHARED_CREDIT_UNVERIFIED', 'Credito compartilhado entre CNPJs sem contrato homologado', evidence);
  }
  if (commitments.unknownAmount) {
    throw new FinancialValidationError('FINANCIAL_COMMITMENT_UNKNOWN', 'Compromisso financeiro anterior precisa ser conciliado', evidence);
  }
  if (total > effectiveCredit) {
    throw new FinancialValidationError('INSUFFICIENT_CREDIT', 'Credito insuficiente para a solicitacao', evidence);
  }
  return { total: money(total), allocations: lines, evidence };
}
