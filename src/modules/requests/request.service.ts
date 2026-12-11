import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import type { z } from 'zod';
import { AppError } from '../../shared/errors/app-error';
import { toScaledInteger } from '../../shared/utils/decimal';
import type { DatasulClient } from '../datasul/datasul.client';
import type { NormalizedDatasulOrder } from '../datasul/datasul.schemas';
import { getAvailableQuantity, lockOrder } from '../reservations/order-availability';
import { VirtualReservationEntity } from '../reservations/reservation.entity';
import { RequestValidationEntity } from '../validations/validation.entity';
import { getEligibleOrder, orderUnavailable } from './order-eligibility';
import { FinancialValidationError, lockFinancialCommitments, validateFinancialCredit } from './request-financial.service';
import {
  LoadingRequestEntity, RequestEventEntity, RequestOrderEntity, RequestTransportEntity,
  type RequestOrder, type RequestTransport,
} from './request.entity';
import type { draftTransportSchema, partialDraftSchema } from './request.schemas';

const draftTtlMs = 30 * 60_000;
const hashDraftToken = (token: string) => createHash('sha256').update(token).digest('hex');
const submitted = (protocol: string) => ({ protocol, status: 'PENDING_APPROVAL' as const });

async function lockDraft(manager: EntityManager, token: string) {
  const draft = await manager.findOne(LoadingRequestEntity, {
    where: { draftTokenHash: hashDraftToken(token) }, lock: { mode: 'pessimistic_write' },
  });
  if (!draft?.draftExpiresAt || draft.draftExpiresAt.getTime() <= Date.now()) {
    throw new AppError(404, 'DRAFT_UNAVAILABLE', 'Rascunho invalido ou expirado');
  }
  return { ...draft, draftExpiresAt: draft.draftExpiresAt };
}

async function recordValidation(
  manager: EntityManager, requestId: string, verification: 'DRAFT' | 'SUBMISSION', order: NormalizedDatasulOrder,
) {
  const evidence: Record<string, unknown> = {
    datasul: order.raw,
    reportedCreditValue: order.reportedCreditValue,
    creditValidity: order.creditValidity,
    creditValueIsNetAvailable: order.creditValueIsNetAvailable,
  };
  await manager.save(RequestValidationEntity, {
    id: randomUUID(), requestId, validationCode: `DATASUL_${verification}`, result: 'PASS', evidence,
  });
}

async function checkAvailability(
  manager: EntityManager, cnpj: string, order: NormalizedDatasulOrder, quantity: string,
) {
  const available = await getAvailableQuantity(manager, cnpj, order.orderNumber, order.availableQuantity);
  if (toScaledInteger(quantity) > available) throw orderUnavailable();
}

async function recordFinancialValidation(
  manager: EntityManager, requestId: string, validationCode: string, result: 'PASS' | 'FAIL',
  evidence: Record<string, unknown>,
) {
  await manager.save(RequestValidationEntity, { id: randomUUID(), requestId, validationCode, result, evidence });
}

async function rejectDuplicate(
  manager: EntityManager, order: RequestOrder, requestedFor: string, transport: RequestTransport,
) {
  const [existing]: { id: string }[] = await manager.query(`
    SELECT request.id
    FROM request_orders AS orders
    JOIN loading_requests AS request ON request.id = orders.request_id
    JOIN request_transports AS transport ON transport.request_id = request.id
    WHERE orders.customer_cnpj = $1 AND orders.order_number = $2 AND orders.requested_quantity = $3
      AND request.kind = 'PARCIAL' AND request.requested_for = $4
      AND transport.transporter_cnpj = $5 AND transport.vehicle_plate = $6
      AND request.status IN ('PENDING_APPROVAL', 'APPROVED', 'LOADING')
    LIMIT 1
  `, [order.customerCnpj, order.orderNumber, order.requestedQuantity, requestedFor, transport.transporterCnpj, transport.vehiclePlate]);
  if (existing) throw new AppError(409, 'SUBMISSION_CONFLICT', 'Nao foi possivel finalizar a solicitacao com os dados informados');
}

export class LoadingRequestService {
  constructor(private readonly ds: DataSource, private readonly datasul: Pick<DatasulClient, 'getOrder'>) {}

  async createDraft(input: z.output<typeof partialDraftSchema>) {
    const [{ cnpj, orderNumber }] = input.orders;
    const order = await getEligibleOrder(this.datasul, cnpj, orderNumber);
    await checkAvailability(this.ds.manager, cnpj, order, input.requestedQuantity);
    const id = randomUUID();
    const orderId = randomUUID();
    const draftToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + draftTtlMs);
    await this.ds.transaction(async (manager) => {
      await manager.insert(LoadingRequestEntity, {
        id, kind: 'PARCIAL', status: 'DRAFT', customerCnpj: cnpj, matrixName: order.matrixName,
        contactEmail: input.customerEmail, requestedFor: input.requestedFor, requestedQuantity: input.requestedQuantity,
        draftTokenHash: hashDraftToken(draftToken), draftExpiresAt: expiresAt,
      });
      await manager.insert(RequestOrderEntity, {
        id: orderId, requestId: id, orderNumber, customerCnpj: cnpj, itemCode: order.itemCode,
        availableSnapshot: order.availableQuantity, requestedQuantity: input.requestedQuantity, unitPriceSnapshot: order.unitPrice,
      });
      await recordValidation(manager, id, 'DRAFT', order);
      try {
        const credit = await validateFinancialCredit(manager, id, [{ orderId, customerCnpj: cnpj, quantity: input.requestedQuantity, order }]);
        await recordFinancialValidation(manager, id, 'DRAFT_FINANCIAL', 'PASS', credit.evidence);
      } catch (error) {
        if (!(error instanceof FinancialValidationError)) throw error;
        await recordFinancialValidation(manager, id, 'DRAFT_FINANCIAL', 'FAIL', { ...error.evidence, failedCheck: error.code });
      }
    });
    return { draftToken, expiresAt: expiresAt.toISOString(), status: 'DRAFT' as const };
  }

  async setTransport({ draftToken, ...transport }: z.output<typeof draftTransportSchema>) {
    await this.ds.transaction(async (manager) => {
      const draft = await lockDraft(manager, draftToken);
      if (draft.status !== 'DRAFT') throw new AppError(409, 'DRAFT_CLOSED', 'Rascunho ja encerrado');
      const current = await manager.findOneBy(RequestTransportEntity, { requestId: draft.id });
      if (current) await manager.update(RequestTransportEntity, current.id, transport);
      else await manager.insert(RequestTransportEntity, { id: randomUUID(), requestId: draft.id, ...transport });
    });
  }

  async finalize(draftToken: string) {
    const outcome = await this.ds.transaction('READ COMMITTED', async (manager) => {
      const draft = await lockDraft(manager, draftToken);
      if (draft.status === 'PENDING_APPROVAL' && draft.publicProtocol) return submitted(draft.publicProtocol);
      if (draft.status !== 'DRAFT') throw new AppError(409, 'DRAFT_CLOSED', 'Rascunho ja encerrado');
      const orders = await manager.findBy(RequestOrderEntity, { requestId: draft.id });
      const [requestedOrder] = orders;
      if (draft.kind !== 'PARCIAL' || orders.length !== 1 || !requestedOrder
        || requestedOrder.customerCnpj !== draft.customerCnpj || requestedOrder.requestedQuantity !== draft.requestedQuantity
      ) throw orderUnavailable();
      const transport = await manager.findOneBy(RequestTransportEntity, { requestId: draft.id });
      if (!transport?.transporterCnpj || !transport.driverName || !transport.vehiclePlate) {
        throw new AppError(409, 'TRANSPORT_REQUIRED', 'Preencha os dados de transporte');
      }
      await lockFinancialCommitments(manager);
      await lockOrder(manager, requestedOrder.customerCnpj, requestedOrder.orderNumber);
      await rejectDuplicate(manager, requestedOrder, draft.requestedFor, transport);
      const order = await getEligibleOrder(this.datasul, requestedOrder.customerCnpj, requestedOrder.orderNumber);
      await checkAvailability(manager, requestedOrder.customerCnpj, order, requestedOrder.requestedQuantity);
      if (draft.draftExpiresAt.getTime() <= Date.now()) {
        throw new AppError(404, 'DRAFT_UNAVAILABLE', 'Rascunho invalido ou expirado');
      }
      let credit: Awaited<ReturnType<typeof validateFinancialCredit>>;
      try {
        credit = await validateFinancialCredit(manager, draft.id, [{
          orderId: requestedOrder.id, customerCnpj: requestedOrder.customerCnpj, quantity: requestedOrder.requestedQuantity, order,
        }]);
      } catch (error) {
        if (!(error instanceof FinancialValidationError)) throw error;
        await recordFinancialValidation(manager, draft.id, 'CREDIT_REVIEW', 'FAIL', { ...error.evidence, failedCheck: error.code });
        return orderUnavailable();
      }
      const protocol = `ITF-${randomUUID()}`;
      await manager.update(LoadingRequestEntity, draft.id, {
        status: 'PENDING_APPROVAL', publicProtocol: protocol, matrixName: order.matrixName, estimatedAmount: credit.total,
      });
      await manager.update(RequestOrderEntity, requestedOrder.id, {
        itemCode: order.itemCode, availableSnapshot: order.availableQuantity, unitPriceSnapshot: order.unitPrice,
      });
      await manager.insert(VirtualReservationEntity, {
        id: randomUUID(), requestOrderId: requestedOrder.id, quantity: requestedOrder.requestedQuantity, status: 'ACTIVE',
        financialAmount: credit.allocations[0].amount,
      });
      await recordValidation(manager, draft.id, 'SUBMISSION', order);
      await recordFinancialValidation(manager, draft.id, 'CREDIT_REVIEW', 'PASS', credit.evidence);
      await manager.insert(RequestEventEntity, {
        id: randomUUID(), requestId: draft.id, eventType: 'REQUEST_SUBMITTED',
        previousStatus: 'DRAFT', nextStatus: 'PENDING_APPROVAL',
      });
      return submitted(protocol);
    });
    if (outcome instanceof AppError) throw outcome;
    return outcome;
  }
}
