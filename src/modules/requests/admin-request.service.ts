import { In, type DataSource, type EntityManager } from 'typeorm';
import type { z } from 'zod';
import { sumQuantities } from '../../shared/utils/decimal';
import { ApprovalDecisionEntity } from '../approvers/approval-decision.entity';
import { VirtualReservationEntity } from '../reservations/reservation.entity';
import { RequestValidationEntity } from '../validations/validation.entity';
import { decisionValidationResultsSchema, type adminRequestQuerySchema } from './admin-request.schemas';
import { requestNotFound } from './request-decision.service';
import {
  LoadingRequestEntity, RequestEventEntity, RequestOrderEntity, RequestTransportEntity, type LoadingRequest, type RequestOrder,
} from './request.entity';

type OrderPresentation = { customerName: string | null; itemDescription: string | null };

async function loadOrders(manager: EntityManager, requestIds: string[]) {
  const orders = await manager.find(RequestOrderEntity, {
    where: { requestId: In(requestIds) }, order: { orderNumber: 'ASC', id: 'ASC' },
  });
  const snapshots: Array<OrderPresentation & { requestId: string; orderNumber: string }> = await manager.query(`
    SELECT DISTINCT ON (request_id, evidence->'datasul'->>'nr-pedido') request_id AS "requestId",
      evidence->'datasul'->>'nr-pedido' AS "orderNumber",
      CASE WHEN jsonb_typeof(evidence->'datasul'->'nome-abrev') = 'string' THEN evidence->'datasul'->>'nome-abrev' END AS "customerName",
      CASE WHEN jsonb_typeof(evidence->'datasul'->'nome-item') = 'string' THEN evidence->'datasul'->>'nome-item' END AS "itemDescription"
    FROM request_validations
    WHERE request_id = ANY($1::uuid[]) AND result = 'PASS' AND validation_code IN ('DATASUL_DRAFT', 'DATASUL_SUBMISSION')
    ORDER BY request_id, evidence->'datasul'->>'nr-pedido', checked_at DESC, id DESC
  `, [requestIds]);
  const presentation = new Map(snapshots.map((row) => [`${row.requestId}:${Number(row.orderNumber)}`, row]));
  const byRequest = new Map<string, Array<RequestOrder & OrderPresentation>>();
  for (const order of orders) {
    const metadata = presentation.get(`${order.requestId}:${order.orderNumber}`);
    const entries = byRequest.get(order.requestId) ?? [];
    entries.push({ ...order, customerName: metadata?.customerName ?? null, itemDescription: metadata?.itemDescription ?? null });
    byRequest.set(order.requestId, entries);
  }
  return byRequest;
}

function summary(request: LoadingRequest, orders: Array<RequestOrder & OrderPresentation>, permissions: string[]) {
  return {
    id: request.id, protocol: request.publicProtocol, customerCnpj: request.customerCnpj, matrixName: request.matrixName,
    customerName: orders.find((order) => order.customerCnpj === request.customerCnpj)?.customerName ?? null,
    kind: request.kind, totalQuantity: orders.length ? sumQuantities(orders.map((order) => order.requestedQuantity)) : request.requestedQuantity ?? '0.0000',
    requestedFor: request.requestedFor, status: request.status, createdAt: request.createdAt,
    ...(permissions.includes('requests:contact') ? { contactEmail: request.contactEmail } : {}),
  };
}

const asString = (value: unknown) => typeof value === 'string' ? value : null;

export class AdminRequestService {
  constructor(private readonly ds: DataSource) {}

  async list({ page, limit, q, status, from, to, sort }: z.output<typeof adminRequestQuerySchema>, permissions: string[]) {
    const query = this.ds.getRepository(LoadingRequestEntity).createQueryBuilder('request')
      .where("request.status <> 'DRAFT'").skip((page - 1) * limit).take(limit);
    if (status) query.andWhere('request.status = :status', { status });
    else query.orderBy("CASE WHEN request.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END", 'ASC');
    if (q) query.andWhere('strpos(lower(request.publicProtocol), lower(:q)) > 0', { q });
    if (from) query.andWhere("request.createdAt >= (:from::date::timestamp AT TIME ZONE 'UTC')", { from });
    if (to) query.andWhere("request.createdAt < ((:to::date + 1)::timestamp AT TIME ZONE 'UTC')", { to });
    query.addOrderBy('request.createdAt', sort === 'asc' ? 'ASC' : 'DESC').addOrderBy('request.id', 'ASC');

    const [requests, total] = await query.getManyAndCount();
    if (requests.length === 0) return { items: [], total, page, limit };
    const orders = await loadOrders(this.ds.manager, requests.map(({ id }) => id));
    return { items: requests.map((request) => summary(request, orders.get(request.id) ?? [], permissions)), total, page, limit };
  }

  async detail(id: string, permissions: string[]) {
    return this.ds.transaction('REPEATABLE READ', async (manager) => {
      const request = await manager.findOneBy(LoadingRequestEntity, { id });
      if (!request || request.status === 'DRAFT') throw requestNotFound();
      const orders = (await loadOrders(manager, [id])).get(id) ?? [];
      const transport = await manager.findOneBy(RequestTransportEntity, { requestId: id });
      const reservations = orders.length ? await manager.find(VirtualReservationEntity, {
        where: { requestOrderId: In(orders.map((order) => order.id)) }, order: { createdAt: 'ASC', id: 'ASC' },
      }) : [];
      const showHistory = permissions.includes('requests:history');
      const showValidations = permissions.includes('validations:read');
      const validations = showValidations ? await manager.find(RequestValidationEntity, {
        where: { requestId: id }, order: { checkedAt: 'DESC', id: 'ASC' },
        select: { validationCode: true, result: true, checkedAt: true },
      }) : undefined;
      const events = showHistory ? await manager.find(RequestEventEntity, {
        where: { requestId: id }, order: { createdAt: 'ASC', id: 'ASC' },
      }) : undefined;
      const decision = showHistory ? await manager.findOne(ApprovalDecisionEntity, {
        where: { requestId: id }, order: { createdAt: 'DESC', id: 'ASC' },
      }) : null;
      return {
        ...summary(request, orders, permissions), updatedAt: request.updatedAt,
        orders: orders.map(({ id, orderNumber, customerCnpj, customerName, itemCode, itemDescription, requestedQuantity }) =>
          ({ id, orderNumber, customerCnpj, customerName, itemCode, itemDescription, requestedQuantity })),
        transport: transport ? {
          transporterCnpj: transport.transporterCnpj, driverName: transport.driverName, vehiclePlate: transport.vehiclePlate,
        } : null,
        reservations: reservations.map(({ id, requestOrderId, quantity, status, createdAt, releasedAt }) =>
          ({ id, requestOrderId, quantity, status, createdAt, releasedAt })),
        validations: validations?.map(({ validationCode, result, checkedAt }) => ({ code: validationCode, result, checkedAt })),
        history: events?.map(({ actorId, eventType, previousStatus, nextStatus, createdAt, details }) => ({
          actorId, eventType, previousStatus, nextStatus, createdAt, correlationId: asString(details.correlationId),
          reason: asString(details.reason), blockedBy: asString(details.blockedBy),
          validations: showValidations ? decisionValidationResultsSchema.safeParse(details.validations).data ?? [] : [],
        })),
        ...(showHistory ? { decision: decision ? {
          id: decision.id, requestId: id, approverId: decision.approverId, status: decision.decision, reason: decision.reason, decidedAt: decision.createdAt,
        } : null } : {}),
      };
    });
  }
}
