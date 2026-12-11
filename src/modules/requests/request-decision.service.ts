import { randomUUID } from 'node:crypto';
import { In, type DataSource, type EntityManager } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { requireActiveApprover } from '../../shared/middlewares/authz';
import { toScaledInteger } from '../../shared/utils/decimal';
import { ApprovalDecisionEntity } from '../approvers/approval-decision.entity';
import { writeAudit } from '../audit/audit.service';
import type { DatasulClient } from '../datasul/datasul.client';
import { NotificationEntity } from '../notifications/notification.entity';
import { getUserPermissionCodes } from '../permissions/permission.service';
import { getAvailableQuantity, lockOrder } from '../reservations/order-availability';
import { VirtualReservationEntity, type VirtualReservation } from '../reservations/reservation.entity';
import { UserEntity } from '../users/user.entity';
import { RequestValidationEntity } from '../validations/validation.entity';
import { getEligibleOrder } from './order-eligibility';
import {
  FinancialValidationError, lockFinancialCommitments, validateFinancialCredit, type FinancialOrder,
} from './request-financial.service';
import { LoadingRequestEntity, RequestEventEntity, RequestOrderEntity, type LoadingRequest, type RequestOrder } from './request.entity';

type Decision = { status: 'APPROVED'; reason: string | null } | { status: 'REJECTED'; reason: string };
type ActionContext = { actorId: string; correlationId: string };
type Validation = { code: string; result: 'PASS' | 'FAIL' | 'PENDING'; evidence?: Record<string, unknown> };

export function requestNotFound() {
  return new AppError(404, 'REQUEST_NOT_FOUND', 'Solicitacao nao encontrada');
}

async function authorizeDecision(manager: EntityManager, actorId: string, decision: Decision) {
  const user = await manager.findOne(UserEntity, { where: { id: actorId }, lock: { mode: 'pessimistic_read' } });
  if (!user?.isActive || user.deletedAt) throw new AppError(401, 'UNAUTHORIZED', 'Usuario inativo');
  const permission = decision.status === 'APPROVED' ? 'requests:approve' : 'requests:reject';
  if (!(await getUserPermissionCodes(manager, actorId)).includes(permission)) {
    throw new AppError(403, 'FORBIDDEN', 'Permissao para decidir solicitacoes necessaria');
  }
  await requireActiveApprover(manager, actorId);
}

async function getApprovalOrders(manager: EntityManager, requestId: string) {
  const orders = await manager.find(RequestOrderEntity, {
    where: { requestId }, order: { customerCnpj: 'ASC', orderNumber: 'ASC' },
  });
  // Todos os fluxos que alteram o comprometimento usam a mesma chave e ordem de bloqueio.
  for (const order of orders) await lockOrder(manager, order.customerCnpj, order.orderNumber);
  const reservations = orders.length ? await manager.getRepository(VirtualReservationEntity).createQueryBuilder('reservation')
    .where({ requestOrderId: In(orders.map((order) => order.id)) })
    .setLock('pessimistic_write').getMany() : [];
  return { orders, reservations };
}

function checkReservationIntegrity(request: LoadingRequest, orders: RequestOrder[], reservations: VirtualReservation[]) {
  const total = orders.reduce((sum, order) => sum + toScaledInteger(order.requestedQuantity), 0n);
  if (orders.length === 0 ||
    (request.kind === 'PARCIAL' && (orders.length !== 1 || orders[0].customerCnpj !== request.customerCnpj || !request.requestedQuantity)) ||
    (request.requestedQuantity !== null && total !== toScaledInteger(request.requestedQuantity))) {
    throw new AppError(422, 'RESERVATION_INCONSISTENT', 'Pedidos e volume da solicitacao inconsistentes');
  }
  const committed = reservations.filter(({ status }) => status === 'ACTIVE' || status === 'CONSUMED');
  const current = new Map(committed.map((reservation) => [reservation.requestOrderId, reservation]));
  if (committed.length !== orders.length || orders.some((order) => {
    const reservation = current.get(order.id);
    return reservation?.status !== 'ACTIVE' || reservation.releasedAt !== null ||
      toScaledInteger(reservation.quantity) !== toScaledInteger(order.requestedQuantity);
  })) {
    throw new AppError(422, 'RESERVATION_INCONSISTENT', 'Reserva virtual ausente ou inconsistente');
  }
}

async function recordDecisionHistory(
  manager: EntityManager, requestId: string, decision: Decision, context: ActionContext,
  validations: Validation[], date: Date, blocked?: AppError,
) {
  const validationResults = validations.map(({ code, result }) => ({ code, result }));
  for (const validation of validations) {
    await manager.save(RequestValidationEntity, {
      id: randomUUID(), requestId, validationCode: validation.code, result: validation.result, checkedAt: date,
      evidence: { ...validation.evidence, correlationId: context.correlationId },
    });
  }
  const eventType = blocked ? 'APPROVAL_BLOCKED' : decision.status === 'APPROVED' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED';
  const nextStatus = blocked ? 'PENDING_APPROVAL' : decision.status;
  const details = {
    correlationId: context.correlationId, reason: decision.reason,
    decision: decision.status, validations: validationResults,
    ...(blocked ? { blockedBy: blocked.code } : {}),
  };
  await manager.save(RequestEventEntity, {
    id: randomUUID(), requestId, actorId: context.actorId, eventType,
    previousStatus: 'PENDING_APPROVAL', nextStatus, details, createdAt: date,
  });
  await writeAudit(manager, {
    actorId: context.actorId, action: eventType, entityName: 'loading_requests', entityId: requestId,
    details: { ...details, previousStatus: 'PENDING_APPROVAL', nextStatus },
  });
}

export class RequestDecisionService {
  constructor(private readonly ds: DataSource, private readonly datasul: Pick<DatasulClient, 'getOrder'>) {}

  async decide(requestId: string, decision: Decision, context: ActionContext) {
    const outcome = await this.ds.transaction('READ COMMITTED', async (manager) => {
      await authorizeDecision(manager, context.actorId, decision);
      const request = await manager.findOne(LoadingRequestEntity, { where: { id: requestId }, lock: { mode: 'pessimistic_write' } });
      if (!request?.publicProtocol || request.status === 'DRAFT') throw requestNotFound();
      if (request.status !== 'PENDING_APPROVAL' || await manager.existsBy(ApprovalDecisionEntity, { requestId })) {
        throw new AppError(409, 'REQUEST_DECISION_CONFLICT', 'Solicitacao indisponivel para decisao');
      }

      const validations: Validation[] = [];
      let approvedCredit: Awaited<ReturnType<RequestDecisionService['validateApproval']>> | undefined;
      if (decision.status === 'APPROVED') {
        try {
          approvedCredit = await this.validateApproval(manager, request, validations);
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          // Retornar o erro permite confirmar o historico sem aplicar a transicao.
          await recordDecisionHistory(manager, requestId, decision, context, validations, new Date(), error);
          return error;
        }
      } else {
        await lockFinancialCommitments(manager);
        await this.releaseReservations(manager, requestId, validations);
      }

      if (approvedCredit) {
        for (const allocation of approvedCredit.allocations) {
          await manager.update(VirtualReservationEntity, { requestOrderId: allocation.orderId, status: 'ACTIVE' }, {
            financialAmount: allocation.amount,
          });
        }
      }
      const decidedAt = new Date();
      const id = randomUUID();
      await manager.insert(ApprovalDecisionEntity, {
        id, requestId, approverId: context.actorId, decision: decision.status, reason: decision.reason, createdAt: decidedAt,
      });
      await manager.update(LoadingRequestEntity, requestId, {
        status: decision.status,
        ...(approvedCredit ? { estimatedAmount: approvedCredit.total } : {}),
      });
      await recordDecisionHistory(manager, requestId, decision, context, validations, decidedAt);
      await manager.insert(NotificationEntity, {
        id: randomUUID(), requestId, destination: request.contactEmail, status: 'PENDING',
        templateCode: decision.status === 'APPROVED' ? 'SOLICITACAO_APROVADA' : 'SOLICITACAO_REPROVADA',
        payload: { protocol: request.publicProtocol, status: decision.status },
      });
      return { id, requestId, approverId: context.actorId, status: decision.status, reason: decision.reason, decidedAt, correlationId: context.correlationId };
    });
    if (outcome instanceof AppError) throw outcome;
    return outcome;
  }

  private async validateApproval(manager: EntityManager, request: LoadingRequest, validations: Validation[]) {
    const financial: Validation = { code: 'APPROVAL_FINANCIAL', result: 'PENDING' };
    validations.push(financial);
    await lockFinancialCommitments(manager);

    const { orders, reservations } = await getApprovalOrders(manager, request.id);
    const integrity: Validation = { code: 'APPROVAL_RESERVATION_INTEGRITY', result: 'FAIL' };
    validations.push(integrity);
    checkReservationIntegrity(request, orders, reservations);
    integrity.result = 'PASS';
    const financialOrders: FinancialOrder[] = [];
    for (const order of orders) {
      const eligibility: Validation = { code: 'APPROVAL_DATASUL', result: 'FAIL', evidence: { orderId: order.id } };
      validations.push(eligibility);
      const currentOrder = await getEligibleOrder(this.datasul, order.customerCnpj, order.orderNumber, (check, rejectedOrder) => {
        eligibility.evidence = { orderId: order.id, failedCheck: check, ...(rejectedOrder ? { datasul: rejectedOrder.raw } : {}) };
      });
      eligibility.evidence = { orderId: order.id, datasul: currentOrder.raw, creditValueIsNetAvailable: currentOrder.creditValueIsNetAvailable };
      if (order.itemCode !== null && order.itemCode !== currentOrder.itemCode) {
        throw new AppError(422, 'REQUEST_ITEM_CHANGED', 'Produto do pedido diverge do registrado');
      }
      eligibility.result = 'PASS';
      const availability: Validation = { code: 'APPROVAL_AVAILABILITY', result: 'FAIL', evidence: { orderId: order.id } };
      validations.push(availability);
      const available = await getAvailableQuantity(manager, order.customerCnpj, order.orderNumber, currentOrder.availableQuantity, request.id);
      availability.evidence = { orderId: order.id, availableAfterOtherReservationsScaled: available.toString(), requestedQuantity: order.requestedQuantity };
      if (available < toScaledInteger(order.requestedQuantity)) {
        throw new AppError(422, 'RESERVATION_VOLUME_UNAVAILABLE', 'Saldo atual do pedido incompativel com a reserva');
      }
      availability.result = 'PASS';
      financialOrders.push({ orderId: order.id, customerCnpj: order.customerCnpj, quantity: order.requestedQuantity, order: currentOrder });
    }
    financial.result = 'FAIL';
    try {
      const credit = await validateFinancialCredit(manager, request.id, financialOrders);
      financial.result = 'PASS';
      financial.evidence = credit.evidence;
      return credit;
    } catch (error) {
      if (error instanceof FinancialValidationError) financial.evidence = { ...error.evidence, failedCheck: error.code };
      throw error;
    }
  }

  private async releaseReservations(manager: EntityManager, requestId: string, validations: Validation[]) {
    const { reservations } = await getApprovalOrders(manager, requestId);
    const [started] = await manager.query(`
      SELECT 1 FROM loading_operations WHERE request_id = $1 AND
        (started_at IS NOT NULL OR finished_at IS NOT NULL OR status IN ('IN_PROGRESS', 'FINISHED'))
      LIMIT 1
    `, [requestId]);
    if (started || reservations.some(({ status }) => status === 'CONSUMED')) {
      throw new AppError(422, 'LOADING_ALREADY_STARTED', 'Carregamento ja iniciado');
    }
    const activeIds = reservations.filter(({ status }) => status === 'ACTIVE').map(({ id }) => id);
    if (activeIds.length) {
      await manager.update(VirtualReservationEntity, activeIds, { status: 'RELEASED', releasedAt: new Date() });
    }
    validations.push({ code: 'REJECTION_NO_PHYSICAL_OPERATION', result: 'PASS' });
  }
}
