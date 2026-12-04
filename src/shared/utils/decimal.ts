// Quantidades em toneladas: casas fixas sem erros de ponto flutuante.
// Nao substitui regra de negocio, reserva atomica nem validacao no Datasul.
export function toScaledInteger(input: string, scale = 4): bigint {
  if (!Number.isInteger(scale) || scale < 0 || scale > 12) throw new Error('Escala invalida');
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(input)) throw new Error('Decimal invalido');
  const negative = input.startsWith('-');
  const digits = negative ? input.slice(1) : input;
  const [integer, fraction = ''] = digits.split('.');
  if (fraction.length > scale) throw new Error('Precisao decimal excedida');
  const scaled = BigInt(integer + fraction.padEnd(scale, '0'));
  return negative ? -scaled : scaled;
}
export function fromScaledInteger(value: bigint, scale = 4): string {
  if (scale === 0) return value.toString();
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const raw = absolute.toString().padStart(scale + 1, '0');
  return `${negative ? '-' : ''}${raw.slice(0, -scale)}.${raw.slice(-scale)}`;
}
export function subtractQuantities(apiAvailable: string, reserved: string): string {
  return fromScaledInteger(toScaledInteger(apiAvailable) - toScaledInteger(reserved));
}
export function sumQuantities(values: string[]): string {
  return fromScaledInteger(values.reduce((sum, value) => sum + toScaledInteger(value), 0n));
}
