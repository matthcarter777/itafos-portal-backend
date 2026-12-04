import { describe, it, expect } from 'vitest';
import { draftRequestSchema } from '../../src/modules/requests/request.schemas';
const order = { cnpj: '11222333000181', orderNumber: 6666 };
describe('Contrato preliminar - sem rota operacional', () => {
  it('PARCIAL exige exatamente um pedido e quantidade manual', () => {
    const base = { kind: 'PARCIAL', customerEmail: 'cliente@example.com', requestedFor: '2027-02-01', requestedQuantity: '12.0000', orders: [order] };
    expect(draftRequestSchema.safeParse(base).success).toBe(true);
    expect(draftRequestSchema.safeParse({ ...base, orders: [order, order] }).success).toBe(false);
  });
  it('FINAL_SALDO permite varios pedidos sem quantidade manual', () => {
    expect(draftRequestSchema.safeParse({ kind: 'FINAL_SALDO', customerEmail: 'cliente@example.com', requestedFor: '2027-02-01', orders: [order, { ...order, orderNumber: 6667 }] }).success).toBe(true);
  });
});
