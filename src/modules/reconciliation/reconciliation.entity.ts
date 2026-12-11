import { EntitySchema } from 'typeorm';
export interface Reconciliation { id: string; requestOrderId: string; invoiceNumber: string | null; invoicedQuantity: string | null; state: string; evidence: Record<string, unknown>; checkedAt: Date; erpCreditReflectedAmount: string | null; erpCreditReference: string | null; }
export const ReconciliationEntity = new EntitySchema<Reconciliation>({ name: 'Reconciliation', tableName: 'reconciliations', columns: {
  id: { type: 'uuid', primary: true }, requestOrderId: { name: 'request_order_id', type: 'uuid' },
  invoiceNumber: { name: 'invoice_number', type: 'varchar', length: 60, nullable: true },
  invoicedQuantity: { name: 'invoiced_quantity', type: 'numeric', precision: 18, scale: 4, nullable: true },
  state: { type: 'varchar', length: 20 }, evidence: { type: 'jsonb', default: {} },
  erpCreditReflectedAmount: { name: 'erp_credit_reflected_amount', type: 'numeric', precision: 36, scale: 10, nullable: true },
  erpCreditReference: { name: 'erp_credit_reference', type: 'text', nullable: true },
  checkedAt: { name: 'checked_at', type: 'timestamptz', createDate: true },
} });
