import { describe, expect, it } from 'vitest';
import { calculateFinancialAmount } from '../../src/modules/requests/request-financial.service';

describe('Calculo financeiro do pedido', () => {
  it.each([
    ['CIF', '0.000001', '0.100002', '0.0300006000'],
    ['FOB', '9.000001', '0.100001', '0.0300003000'],
    ['CIF', 0, '0.100001', '0.0300003000'],
  ])('calcula %s com frete %s por unidade e aritmetica decimal', (freightType, freightUnitPrice, financialUnitPrice, amount) => {
    expect(calculateFinancialAmount({ freightType, freightUnitPrice, unitPrice: '0.100001' }, '0.3000'))
      .toMatchObject({ financialUnitPrice, amount });
  });

  it.each([undefined, 'OUTRO'])('recusa modalidade nao confirmada %s', (freightType) => {
    expect(() => calculateFinancialAmount({ freightType, unitPrice: '3000', freightUnitPrice: 0 }, '1'))
      .toThrow('Modalidade de frete');
  });

  it.each([undefined, -1, 'invalido'])('recusa frete CIF invalido %s', (freightUnitPrice) => {
    expect(() => calculateFinancialAmount({ freightType: 'CIF', unitPrice: '3000', freightUnitPrice }, '1'))
      .toThrow('Preco unitario ou frete CIF');
  });

  it('exige string decimal para frete que ultrapassa a precisao segura de um numero JSON', () => {
    const order = { freightType: 'CIF', unitPrice: '0', freightUnitPrice: Number('123456789012.12345') };
    expect(() => calculateFinancialAmount(order, '1')).toThrow('Preco unitario ou frete CIF');
    expect(calculateFinancialAmount({ ...order, freightUnitPrice: '123456789012.123450' }, '1').amount)
      .toBe('123456789012.1234500000');
  });
});
