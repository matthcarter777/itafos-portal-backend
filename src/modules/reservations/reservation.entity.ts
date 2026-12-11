import { EntitySchema } from 'typeorm';
export interface VirtualReservation { id: string; requestOrderId: string; quantity: string; financialAmount: string | null; status: string; createdAt: Date; releasedAt: Date | null; }
export const VirtualReservationEntity = new EntitySchema<VirtualReservation>({ name: 'VirtualReservation', tableName: 'virtual_reservations', columns: {
  id: { type: 'uuid', primary: true }, requestOrderId: { name: 'request_order_id', type: 'uuid' },
  quantity: { type: 'numeric', precision: 18, scale: 4 }, status: { type: 'varchar', length: 20 },
  financialAmount: { name: 'financial_amount', type: 'numeric', precision: 36, scale: 10, nullable: true },
  createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  releasedAt: { name: 'released_at', type: 'timestamptz', nullable: true },
} });
