import { describe, expect, it } from 'vitest';
import { cnpjSchema, quantitySchema, orderNumberSchema, dateSchema } from '../../src/shared/http/common-schemas';
import { createUserSchema } from '../../src/modules/users/user.schemas';
import { environmentSchema } from '../../src/config/env';
import { isValidCnpj } from '../../src/shared/security/cnpj';
describe('Validacoes Zod', () => {
  it('confere digitos verificadores de CNPJ', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(cnpjSchema.parse('11.222.333/0001-81')).toBe('11222333000181');
    expect(cnpjSchema.safeParse('11.222.333/0001-82').success).toBe(false);
    expect(cnpjSchema.safeParse('00.000.000/0000-00').success).toBe(false);
  });
  it('rejeita quantidade invalida, numero de pedido e data', () => {
    expect(quantitySchema.safeParse('0').success).toBe(false);
    expect(quantitySchema.parse('10.5000')).toBe('10.5000');
    expect(quantitySchema.safeParse('1.23456').success).toBe(false);
    expect(orderNumberSchema.safeParse('-1').success).toBe(false);
    expect(dateSchema.safeParse('2026-02-30').success).toBe(false);
  });
  it('normaliza email e exige senha forte', () => {
    expect(createUserSchema.parse({ email: 'EXEMPLO@ITAFOS.COM', fullName: 'Pessoa Teste', password: 'senha-segura-123', roleCodes: ['ADMIN_TI'] }).email).toBe('exemplo@itafos.com');
    expect(createUserSchema.safeParse({ email: 'invalido', fullName: 'X', password: '123', roleCodes: [] }).success).toBe(false);
  });
  it('rejeita segredo JWT curto na inicializacao', () => {
    expect(environmentSchema.safeParse({ DATABASE_URL: 'postgresql://localhost/db', JWT_ACCESS_SECRET: 'fraco' }).success).toBe(false);
  });
});
