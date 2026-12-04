export function normalizeCnpj(value: string): string { return value.replace(/\D/g, ''); }
export function isValidCnpj(value: string): boolean {
  const s = normalizeCnpj(value);
  if (!/^\d{14}$/.test(s) || /^(\d)\1{13}$/.test(s)) return false;
  const digit = (length: number): number => {
    let sum = 0;
    let weight = length - 7;
    for (let i = 0; i < length; i += 1) {
      sum += Number(s[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return digit(12) === Number(s[12]) && digit(13) === Number(s[13]);
}
