import { EntitySchema } from 'typeorm';
export type RequestKind = 'PARCIAL' | 'FINAL_SALDO';
export type RequestStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'LOADING' | 'FINALIZED' | 'CANCELLED';
export interface LoadingRequest {
  id: string; publicProtocol: string | null; customerCnpj: string; matrixName: string | null;
  draftTokenHash: string | null; draftExpiresAt: Date | null;
  estimatedAmount: string | null;
  contactEmail: string; kind: RequestKind; status: RequestStatus;
  requestedFor: string; requestedQuantity: string | null;
  createdAt: Date; updatedAt: Date;
}
export interface RequestOrder { id: string; requestId: string; orderNumber: number; customerCnpj: string; itemCode: string | null; establishmentCode: string | null; freightType: string | null; destinationKey: string | null; availableSnapshot: string | null; requestedQuantity: string; unitPriceSnapshot: string | null; createdAt: Date; }
export interface RequestTransport { id: string; requestId: string; transporterCnpj: string | null; driverName: string | null; vehiclePlate: string | null; createdAt: Date; updatedAt: Date; }
export interface RequestEvent { id: string; requestId: string; actorId: string | null; eventType: string; previousStatus: string | null; nextStatus: string | null; details: Record<string, unknown>; createdAt: Date; }
export const LoadingRequestEntity = new EntitySchema<LoadingRequest>({ name: 'LoadingRequest', tableName: 'loading_requests', columns: {
  id: { type: 'uuid', primary: true }, publicProtocol: { name: 'public_protocol', type: 'varchar', length: 40, unique: true, nullable: true },
  draftTokenHash: { name: 'draft_token_hash', type: 'char', length: 64, nullable: true, unique: true, select: false },
  draftExpiresAt: { name: 'draft_expires_at', type: 'timestamptz', nullable: true },
  estimatedAmount: { name: 'estimated_amount', type: 'numeric', precision: 36, scale: 10, nullable: true },
  customerCnpj: { name: 'customer_cnpj', type: 'char', length: 14 }, matrixName: { name: 'matrix_name', type: 'varchar', length: 160, nullable: true },
  contactEmail: { name: 'contact_email', type: 'varchar', length: 254 }, kind: { type: 'varchar', length: 20 },
  status: { type: 'varchar', length: 30, default: 'PENDING_APPROVAL' },
  requestedFor: { name: 'requested_for', type: 'date' }, requestedQuantity: { name: 'requested_quantity', type: 'numeric', precision: 18, scale: 4, nullable: true },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true }, updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
} });
export const RequestOrderEntity = new EntitySchema<RequestOrder>({ name: 'RequestOrder', tableName: 'request_orders', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid' }, orderNumber: { name: 'order_number', type: 'int' },
  customerCnpj: { name: 'customer_cnpj', type: 'char', length: 14 }, itemCode: { name: 'item_code', type: 'varchar', length: 60, nullable: true },
  establishmentCode: { name: 'establishment_code', type: 'varchar', length: 20, nullable: true },
  freightType: { name: 'freight_type', type: 'varchar', length: 30, nullable: true },
  destinationKey: { name: 'destination_key', type: 'varchar', length: 200, nullable: true },
  availableSnapshot: { name: 'available_snapshot', type: 'numeric', precision: 18, scale: 4, nullable: true },
  requestedQuantity: { name: 'requested_quantity', type: 'numeric', precision: 18, scale: 4 },
  unitPriceSnapshot: { name: 'unit_price_snapshot', type: 'numeric', precision: 18, scale: 6, nullable: true },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
} });
export const RequestTransportEntity = new EntitySchema<RequestTransport>({ name: 'RequestTransport', tableName: 'request_transports', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid', unique: true },
  transporterCnpj: { name: 'transporter_cnpj', type: 'char', length: 14, nullable: true },
  driverName: { name: 'driver_name', type: 'varchar', length: 160, nullable: true },
  vehiclePlate: { name: 'vehicle_plate', type: 'varchar', length: 12, nullable: true },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  updatedAt: { name: 'updated_at', type: 'timestamptz', updateDate: true },
} });
export const RequestEventEntity = new EntitySchema<RequestEvent>({ name: 'RequestEvent', tableName: 'request_events', columns: {
  id: { type: 'uuid', primary: true }, requestId: { name: 'request_id', type: 'uuid' },
  actorId: { name: 'actor_id', type: 'uuid', nullable: true }, eventType: { name: 'event_type', type: 'varchar', length: 100 },
  previousStatus: { name: 'previous_status', type: 'varchar', length: 30, nullable: true },
  nextStatus: { name: 'next_status', type: 'varchar', length: 30, nullable: true },
  details: { type: 'jsonb', default: {} }, createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
} });
