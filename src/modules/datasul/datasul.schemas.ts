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
const optionalString = z.string().nullish();
export const datasulOrderSchema = z.object({
  'nome-matriz': z.string().max(160).refine((value) => Boolean(value.trim())),
  'nr-pedido': z.union([z.number(), z.string().regex(/^\d{1,9}$/)]).refine((value) => orderNumberSchema.safeParse(value).success),
  'cod-emitente': z.union([z.number().int(), z.string().min(1)]),
  'cod-item-ped': z.union([z.number().int().nonnegative(), z.string().max(60).refine((value) => Boolean(value.trim()))]),
  'vl-disponivel': decimal(14, 4),
  'preco-unitario': decimal(12, 6).refine((value) => Number(value) >= 0),
  'valor-limite-credito': z.union([z.number().finite(), z.string().max(80).regex(/^-?\d+(?:\.\d+)?$/)]),
  'data-validade-credito': z.iso.date().nullable(),
  efetivado: z.string().min(1),
  'sit-pedido': z.string().min(1),
  'status-mla-500': z.string().min(1),
  'status-mla-21': z.string().min(1),
  cnpj: optionalString,
  'nome-abrev': z.string().nullable(),
  'nome-item': optionalString,
  'modalidade-frete': optionalString,
  'tipo-frete': optionalString,
  estabelecimento: optionalString,
  'local-entrega': optionalString,
  cidade: optionalString, estado: optionalString, cep: optionalString,
}).passthrough();
export const datasulResponseSchema = z.object({ data: z.union([z.tuple([]), z.tuple([datasulOrderSchema])]) }).passthrough();
export const datasulOrderParamsSchema = z.object({ cnpj: cnpjSchema, orderNumber: orderNumberSchema });
export type DatasulOrder = z.infer<typeof datasulOrderSchema>;
export function normalizeDatasulOrder(order: DatasulOrder) {
  return {
    matrixName: order['nome-matriz'].trim(),
    orderNumber: Number(order['nr-pedido']),
    customerCode: String(order['cod-emitente']),
    itemCode: String(order['cod-item-ped']).trim(),
    availableQuantity: normalizeDecimal(order['vl-disponivel']),
    unitPrice: normalizeDecimal(order['preco-unitario']),
    // Valor bruta/o saldo ainda depende de alteracao futura da API.
    reportedCreditValue: String(order['valor-limite-credito']),
    creditValueIsNetAvailable: false as const,
    creditValidity: order['data-validade-credito'],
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
