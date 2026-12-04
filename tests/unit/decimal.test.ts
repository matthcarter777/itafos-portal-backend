import { describe, it, expect } from 'vitest';
import { sumQuantities, subtractQuantities, toScaledInteger } from '../../src/shared/utils/decimal';
describe('Calculos auxiliares sem arredondamento binario', () => {
  it('soma volumes com decimais exatos', () => {
    expect(sumQuantities(['0.1000', '0.2000', '2.0000'])).toBe('2.3000');
    expect(subtractQuantities('100.0000', '12.3456')).toBe('87.6544');
  });
  it('rejeita precisao excedida ou entrada nao decimal', () => {
    expect(() => toScaledInteger('3.12345')).toThrow();
    expect(() => toScaledInteger('3e5')).toThrow();
  });
});
