import { z } from 'zod';
import { cnpjSchema, orderNumberSchema } from '../../shared/http/common-schemas';
// Campos oficialmente alinhados. Outros campos podem vir no retorno, sem serem promovidos a regras.
function decimal(integerDigits: number, scale: number) {
  const format = new RegExp(`^-?\\d{1,${integerDigits}}(?:\\.\\d{1,${scale}}0*)?$`);
  return z.union([z.number().finite(), z.string().max(40)])
    .refine((value) => format.test(String(value)), 'Decimal fora da precisao esperada');
}
function normalizeDecimal(value: string | number): string {
  return String(value).replace(/^(-?)0+(?=\d)/, '$1').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}
function monetaryDecimal(integerDigits: number, scale: number) {
  return decimal(integerDigits, scale).refine((value) => typeof value !== 'number' ||
    (Math.abs(value) <= Number.MAX_SAFE_INTEGER && String(value).replace(/\D/g, '').replace(/^0+|0+$/g, '').length <= 15),
  'Use string decimal para valores monetarios de alta precisao');
}
const unitPriceSchema = monetaryDecimal(12, 6);
export const datasulFreightUnitPriceSchema = unitPriceSchema.transform(normalizeDecimal);
export const datasulCreditAmountSchema = monetaryDecimal(26, 10).transform(normalizeDecimal);
const optionalString = z.string().nullish();
const itemCodeSchema = z.union([z.number().int().nonnegative(), z.string().max(60).refine((value) => Boolean(value.trim()))]);
export const datasulOrderSchema = z.object({
  'nome-matriz': z.string().max(160).refine((value) => Boolean(value.trim())),
  'nr-pedido': z.union([z.number(), z.string().regex(/^\d{1,9}$/)]).refine((value) => orderNumberSchema.safeParse(value).success),
  'cod-emitente': z.union([z.number().int(), z.string().min(1)]),
  'cod-item': itemCodeSchema.nullish(),
  'cod-item-ped': itemCodeSchema.nullish(),
  'vl-disponivel': decimal(14, 4),
  'preco-unitario': unitPriceSchema.refine((value) => Number(value) >= 0),
  'valor-limite-credito': z.unknown().optional(),
  'valor-frete': z.unknown().optional(),
  'data-validade-credito': z.iso.date().nullish(),
  efetivado: z.string().min(1),
  'sit-pedido': z.string().min(1),
  'status-mla-500': z.string().min(1),
  'status-mla-21': z.string().min(1),
  cnpj: optionalString,
  'nome-abrev': optionalString,
  'nome-item': optionalString,
  'modalidade-frete': optionalString,
  'tipo-frete': optionalString,
  estabelecimento: optionalString,
  'local-entrega': optionalString,
  cidade: optionalString, estado: optionalString, cep: optionalString,
}).passthrough().refine((order) => (order['cod-item'] ?? order['cod-item-ped']) != null, { path: ['cod-item'] });
export const datasulResponseSchema = z.object({ data: z.union([z.tuple([]), z.tuple([datasulOrderSchema])]) }).passthrough();
export const datasulOrderParamsSchema = z.object({ cnpj: cnpjSchema, orderNumber: orderNumberSchema });
export type DatasulOrder = z.infer<typeof datasulOrderSchema>;
export function normalizeDatasulOrder(order: DatasulOrder) {
  return {
    matrixName: order['nome-matriz'].trim(),
    orderNumber: Number(order['nr-pedido']),
    customerCode: String(order['cod-emitente']),
    itemCode: String(order['cod-item'] ?? order['cod-item-ped']).trim(),
    availableQuantity: normalizeDecimal(order['vl-disponivel']),
    unitPrice: normalizeDecimal(order['preco-unitario']),
    freightType: order['tipo-frete']?.trim().toUpperCase(),
    freightUnitPrice: order['valor-frete'],
    reportedCreditValue: typeof order['valor-limite-credito'] === 'number' ||
      typeof order['valor-limite-credito'] === 'string' ? String(order['valor-limite-credito']) : null,
    creditValueIsNetAvailable: true as const,
    creditValidity: order['data-validade-credito'] ?? null,
    effectiveStatus: order.efetivado,
    orderStatus: order['sit-pedido'],
    mla500: order['status-mla-500'], mla21: order['status-mla-21'],
    customerCnpj: order.cnpj,
    raw: order,
  };
}
export type NormalizedDatasulOrder = ReturnType<typeof normalizeDatasulOrder>;

export function matchesDatasulOwner(owner: string, cnpj: string) {
  const parsed = /^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(owner) && cnpjSchema.safeParse(owner);
  return parsed && parsed.success && parsed.data === cnpj;
}
