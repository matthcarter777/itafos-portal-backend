import { z } from 'zod';
import { loginSchema, refreshSchema } from './modules/auth/auth.schemas';
import { createUserSchema, updateUserSchema, assignRolesSchema, resetPasswordSchema } from './modules/users/user.schemas';
import { createRoleSchema, rolePermissionsSchema } from './modules/roles/role.schemas';
import { configureApproverSchema } from './modules/approvers/approver.schemas';
import { adminRequestsPath } from './modules/requests/admin-request.routes';
import {
  adminRequestDetailSchema, adminRequestQuerySchema, adminRequestSummarySchema,
  approveRequestSchema, rejectRequestSchema, requestDecisionResultSchema,
} from './modules/requests/admin-request.schemas';
import { publicRequestsPath } from './modules/requests/request.routes';
import { createdDraftSchema, draftTransportSchema, finishDraftSchema, partialDraftSchema, submittedRequestSchema } from './modules/requests/request.schemas';
import { listQuerySchema, uuidParam } from './shared/http/common-schemas';

// A mesma instancia de schemas Zod e usada nos validadores HTTP e no contrato OpenAPI 3.1.
const js = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
const user = z.object({
  id: z.uuid(), email: z.email(), fullName: z.string(), isActive: z.boolean(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), deletedAt: z.iso.datetime().nullable(),
});
const userWithRoles = user.extend({ roles: z.array(z.string()) });
const role = z.object({ id: z.uuid(), code: z.string(), description: z.string(), isSystem: z.boolean(), createdAt: z.iso.datetime() });
const permission = z.object({ id: z.uuid(), code: z.string(), description: z.string() });
const approver = z.object({ id: z.uuid(), userId: z.uuid(), isActive: z.boolean(), scope: z.record(z.string(), z.unknown()), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() });
const tokenResponse = z.object({ tokenType: z.literal('Bearer'), accessToken: z.string(), refreshToken: z.string(), expiresIn: z.number() });
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }) });
const pageSchema = (entry: z.ZodType) => z.object({ items: z.array(entry), total: z.number(), page: z.number(), limit: z.number() });
const actorSchema = z.object({ id: z.uuid(), email: z.email(), fullName: z.string(), sessionId: z.uuid(), roles: z.array(z.string()), permissions: z.array(z.string()) });
const auditSchema = z.object({ id: z.uuid(), actorId: z.uuid().nullable(), action: z.string(), entityName: z.string(), entityId: z.uuid().nullable(), details: z.record(z.string(), z.unknown()), createdAt: z.iso.datetime(), ipAddress: z.string().nullable() });

type Operation = Record<string, unknown>;
const paths: Record<string, Record<string, Operation>> = {};
const responses = (code: number, schema?: z.ZodType, description = 'Sucesso',
  errorStatuses = [400, 401, 403, 404, 409, 422, 429, 500, 503],
) => {
  const output: Record<string, unknown> = { [String(code)]: schema ? { description, content: { 'application/json': { schema: js(schema) } } } : { description } };
  for (const status of errorStatuses) {
    if (status === code) continue;
    output[String(status)] = { description: ({ 400: 'JSON invalido', 401: 'Nao autenticado', 403: 'Sem permissao', 404: 'Nao encontrado', 409: 'Conflito', 422: 'Validacao invalida', 429: 'Limite de requisicoes', 500: 'Erro interno', 503: 'Servico indisponivel' } as Record<number, string>)[status], content: { 'application/json': { schema: js(errorSchema) } } };
  }
  return output;
};
function parameters(schema: z.ZodType | undefined, location: 'path' | 'query') {
  if (!schema) return [];
  const generated = js(schema);
  const properties = (generated.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = generated.required as string[] | undefined;
  return Object.entries(properties).map(([name, property]) => ({
    name, in: location, required: location === 'path' || Boolean(required?.includes(name)),
    schema: property, description: name === 'id' ? 'UUID interno' : undefined,
  }));
}
function operation(path: string, method: string, options: {
  tags: string[]; summary: string; permission?: string; public?: boolean;
  body?: z.ZodType; bodyOptional?: boolean; params?: z.ZodType; query?: z.ZodType;
  status?: number; response?: z.ZodType; example?: object; invalidExample?: object;
  description?: string; responseExample?: object;
  errors?: Record<number, { description: string; examples: Record<string, string> }>;
}) {
  if (!paths[path]) paths[path] = {};
  const body = options.body ? {
    required: !options.bodyOptional,
    content: { 'application/json': {
      schema: js(options.body),
      ...(options.example ? { examples: { valid: { summary: 'Valido', value: options.example },
        ...(options.invalidExample ? { invalid: { summary: 'Invalido - HTTP 422', description: 'Exemplo rejeitado pelo validador', value: options.invalidExample } } : {}) } } : {}),
    } },
  } : undefined;
  const status = options.status ?? 200;
  const documentedResponses = responses(
    status, options.response, status === 201 ? 'Criado' : 'Sucesso', options.errors ? [400, 403, 500] : undefined,
  );
  if (options.responseExample && options.response) {
    documentedResponses[status] = {
      description: status === 201 ? 'Criado' : 'Sucesso',
      content: { 'application/json': { schema: js(options.response), example: options.responseExample } },
    };
  }
  if (options.errors) {
    for (const [statusCode, { description, examples }] of Object.entries(options.errors)) {
      documentedResponses[statusCode] = {
        description,
        content: { 'application/json': {
          schema: js(errorSchema),
          examples: Object.fromEntries(Object.entries(examples).map(([code, message]) => [code, { value: { error: { code, message } } }])),
        } },
      };
    }
  }
  paths[path][method] = {
    tags: options.tags, summary: options.summary,
    description: options.description ?? (options.permission ? `Permissao obrigatoria: \`${options.permission}\`.` : 'Endpoint publico sem Bearer JWT.'),
    security: options.public ? [] : [{ bearerAuth: [] }],
    ...(options.permission ? { 'x-required-permission': options.permission } : {}),
    parameters: [...parameters(options.params, 'path'), ...parameters(options.query, 'query')],
    ...(body ? { requestBody: body } : {}),
    responses: documentedResponses,
  };
}
type OpOptions = Parameters<typeof operation>[2];
const admin = (tags: string[], summary: string, permission: string, options: Omit<OpOptions, 'tags' | 'summary' | 'permission'> = {}): OpOptions =>
  ({ tags, summary, permission, ...options });
operation('/health/live', 'get', { tags: ['Health'], summary: 'Liveness (publica)', public: true, response: z.object({ status: z.literal('ok') }) });
operation('/health/ready', 'get', { tags: ['Health'], summary: 'Readiness (publica; 503 se sem banco)', public: true, response: z.object({ status: z.literal('ready') }) });
operation('/api/v1/admin/auth/login', 'post', { tags: ['Auth'], summary: 'Autenticar com e-mail e senha (publica)', public: true,
  body: loginSchema, response: tokenResponse, example: { email: 'usuario@empresa.com', password: 'SenhaForteExemplo123!' },
  invalidExample: { email: 'nao-e-email', password: '' } });
operation('/api/v1/admin/auth/refresh', 'post', { tags: ['Auth'], summary: 'Rotacionar refresh token (publica)', public: true, body: refreshSchema, response: tokenResponse,
  example: { refreshToken: 'TOKEN_OPACO_RECEBIDO_NO_LOGIN' }, invalidExample: { refreshToken: 'curto' } });
operation('/api/v1/admin/auth/logout', 'post', { tags: ['Auth'], summary: 'Revogar refresh token (publica; idempotente)', public: true, body: refreshSchema, status: 204 });
operation('/api/v1/admin/auth/me', 'get', { tags: ['Auth'], summary: 'Consultar sessao e permissoes atuais', response: z.object({ user: actorSchema }) });
operation('/api/v1/admin/users', 'get', admin(['Users'], 'Listar usuarios com filtros', 'users:read', { query: listQuerySchema, response: pageSchema(user) }));
operation('/api/v1/admin/users', 'post', admin(['Users'], 'Cadastrar usuario', 'users:write', { status: 201, body: createUserSchema, response: userWithRoles,
  example: { email: 'operador@itafos.com', fullName: 'Operador Exemplo', password: 'SenhaForteExemplo123!', roleCodes: ['OPERADOR_LOGISTICA'] },
  invalidExample: { email: 'ruim', fullName: 'X', password: '123', roleCodes: [] } }));
operation('/api/v1/admin/users/{id}', 'get', admin(['Users'], 'Consultar usuario', 'users:read', { params: uuidParam, response: userWithRoles }));
operation('/api/v1/admin/users/{id}', 'patch', admin(['Users'], 'Atualizar usuario ou ativacao', 'users:write', { params: uuidParam, body: updateUserSchema, response: userWithRoles,
  example: { isActive: false }, invalidExample: { fullName: 12 } }));
operation('/api/v1/admin/users/{id}', 'delete', admin(['Users'], 'Exclusao logica (mantem historico)', 'users:write', { params: uuidParam, status: 204 }));
operation('/api/v1/admin/users/{id}/roles', 'put', admin(['Users'], 'Atribuir perfis e revogar sessoes', 'users:write', { params: uuidParam, body: assignRolesSchema, response: userWithRoles }));
operation('/api/v1/admin/users/{id}/password', 'put', admin(['Users'], 'Redefinir senha e revogar sessoes', 'users:write', { params: uuidParam, body: resetPasswordSchema, status: 204 }));
operation('/api/v1/admin/users/{id}/permissions', 'get', admin(['Users'], 'Consultar permissoes efetivas', 'users:read', { params: uuidParam, response: z.object({ userId: z.uuid(), permissions: z.array(z.string()) }) }));
operation('/api/v1/admin/roles', 'get', admin(['Roles'], 'Listar perfis', 'roles:read', { response: z.array(role) }));
operation('/api/v1/admin/roles', 'post', admin(['Roles'], 'Criar perfil customizado', 'roles:write', { body: createRoleSchema, status: 201, response: role }));
operation('/api/v1/admin/roles/{id}/permissions', 'get', admin(['Roles'], 'Consultar permissoes do perfil', 'roles:read', { params: uuidParam, response: role.extend({ permissions: z.array(z.string()) }) }));
operation('/api/v1/admin/roles/{id}/permissions', 'put', admin(['Roles'], 'Definir permissoes de perfil customizado', 'roles:write', { params: uuidParam, body: rolePermissionsSchema, response: role.extend({ permissions: z.array(z.string()) }) }));
operation('/api/v1/admin/permissions', 'get', admin(['Permissions'], 'Listar permissoes registradas', 'permissions:read', { response: z.array(permission) }));
operation('/api/v1/admin/approvers', 'get', admin(['Approvers'], 'Consultar configuracoes de aprovadores', 'approvers:read', { response: z.array(approver) }));
operation('/api/v1/admin/approvers/{id}', 'put', admin(['Approvers'], 'Ativar/desativar configuracao do aprovador (id = usuario)', 'approvers:write', { params: uuidParam, body: configureApproverSchema, response: approver }));
operation('/api/v1/admin/audit', 'get', admin(['Audit'], 'Consultar trilha de auditoria', 'audit:read', { query: listQuerySchema, response: pageSchema(auditSchema) }));

const draftExample = { draftToken: '8OsoUgoxCTKsgK-W9EZPwUPeGGEKewUPouZgwYh5ImA' };
const publicRequestTag = ['Solicitacoes publicas'];
const validationExample = { VALIDATION_ERROR: 'Entrada invalida' };
const orderUnavailable = {
  description: 'Entrada invalida, pedido inexistente ou inelegivel, ou volume indisponivel apos reservas do Portal',
  examples: { ...validationExample, ORDER_UNAVAILABLE: 'Nao foi possivel aceitar o pedido com os dados informados' },
};
const lookupUnavailable = {
  description: 'Falha de acesso, timeout ou resposta inesperada do Datasul. O erro nao inclui a resposta original.',
  examples: { ORDER_LOOKUP_UNAVAILABLE: 'Consulta de pedido temporariamente indisponivel' },
};
const lookupNotConfigured = {
  description: 'Integracao Datasul indisponivel por configuracao',
  examples: lookupUnavailable.examples,
};
const adminRequestTag = ['Solicitacoes administrativas'];
const adminRequestExample = {
  id: '123e4567-e89b-42d3-a456-426614174000', protocol: 'ITF-123e4567-e89b-42d3-a456-426614174000',
  customerCnpj: '11222333000181', customerName: 'Cliente Exemplo', matrixName: 'Matriz Exemplo',
  kind: 'PARCIAL', totalQuantity: '12.5000', requestedFor: '2027-02-01', status: 'PENDING_APPROVAL',
  createdAt: '2027-01-04T15:00:00.000Z', contactEmail: 'cliente@example.com',
};
const decisionExample = {
  id: '123e4567-e89b-42d3-a456-426614174001', requestId: adminRequestExample.id,
  approverId: '123e4567-e89b-42d3-a456-426614174002', correlationId: '123e4567-e89b-42d3-a456-426614174003',
  decidedAt: '2027-01-04T15:10:00.000Z',
};
const adminRequestErrors = {
  401: { description: 'JWT ausente, invalido ou conta inativa', examples: { UNAUTHORIZED: 'Token ausente, invalido ou expirado' } },
  403: { description: 'Permissao ou designacao ativa ausente', examples: {
    FORBIDDEN: 'Permissao necessaria', APPROVER_NOT_CONFIGURED: 'Usuario nao configurado como aprovador ativo',
  } },
  404: { description: 'Solicitacao inexistente ou inacessivel', examples: { REQUEST_NOT_FOUND: 'Solicitacao nao encontrada' } },
  409: { description: 'Estado incompativel ou decisao ja registrada', examples: { REQUEST_DECISION_CONFLICT: 'Solicitacao indisponivel para decisao' } },
};
operation(adminRequestsPath, 'get', admin(adminRequestTag, 'Listar solicitacoes', 'requests:read', {
  description: 'Requer requests:read. Sem filtro de status, PENDING_APPROVAL vem primeiro. q busca trecho do protocolo. from e to filtram a data de criacao inclusiva em UTC. sort ordena por criacao dentro da prioridade. O e-mail exige requests:contact.',
  query: adminRequestQuerySchema, response: pageSchema(adminRequestSummarySchema),
  responseExample: { items: [adminRequestExample], total: 1, page: 1, limit: 20 },
  errors: { 401: adminRequestErrors[401], 403: adminRequestErrors[403], 422: { description: 'Filtros invalidos', examples: validationExample } },
}));
operation(`${adminRequestsPath}/{id}`, 'get', admin(adminRequestTag, 'Detalhar solicitacao', 'requests:read', {
  description: 'Requer requests:read. E-mail exige requests:contact, validacoes exigem validations:read, e historico e decisao exigem requests:history.',
  params: uuidParam, response: adminRequestDetailSchema,
  responseExample: { ...adminRequestExample, updatedAt: adminRequestExample.createdAt, orders: [{
    id: '123e4567-e89b-42d3-a456-426614174004', orderNumber: 6666, customerCnpj: adminRequestExample.customerCnpj,
    customerName: 'Cliente Exemplo', itemCode: '2100001', itemDescription: 'Produto Exemplo', requestedQuantity: '12.5000',
  }], transport: null, reservations: [], validations: [], history: [], decision: null },
  errors: { 401: adminRequestErrors[401], 403: adminRequestErrors[403], 404: adminRequestErrors[404],
    422: { description: 'Identificador invalido', examples: validationExample } },
}));
operation(`${adminRequestsPath}/{id}/approve`, 'post', admin(adminRequestTag, 'Aprovar solicitacao pendente', 'requests:approve', {
  description: 'Requer requests:approve e designacao ativa. Revalida Datasul, reservas, frete e credito liquido. Desconta somente outros compromissos do Portal ainda nao registrados no ERP e atualiza a reserva original. A resposta inclui a correlacao X-Request-Id.',
  params: uuidParam, body: approveRequestSchema, bodyOptional: true, response: requestDecisionResultSchema,
  example: { observation: 'Conferencia logistica concluida' },
  responseExample: { ...decisionExample, status: 'APPROVED', reason: 'Conferencia logistica concluida' },
  errors: { ...adminRequestErrors, 502: lookupUnavailable, 503: lookupNotConfigured, 422: {
    description: 'Dados invalidos, pedido inelegivel, reserva incompativel ou validacao financeira recusada',
    examples: { ...orderUnavailable.examples, RESERVATION_INCONSISTENT: 'Reserva virtual ausente ou inconsistente',
      RESERVATION_VOLUME_UNAVAILABLE: 'Saldo atual do pedido incompativel com a reserva', REQUEST_ITEM_CHANGED: 'Produto do pedido diverge do registrado',
      INVALID_FREIGHT_TYPE: 'Modalidade de frete ausente ou invalida', INVALID_FINANCIAL_PRICE: 'Preco unitario ou frete CIF ausente ou invalido',
      INVALID_CREDIT_AMOUNT: 'Valor de credito ausente ou invalido', INSUFFICIENT_CREDIT: 'Credito insuficiente para a solicitacao',
      SHARED_CREDIT_UNVERIFIED: 'Credito compartilhado entre CNPJs sem contrato homologado',
      FINANCIAL_COMMITMENT_UNKNOWN: 'Compromisso financeiro anterior precisa ser conciliado' },
  } },
}));
operation(`${adminRequestsPath}/{id}/reject`, 'post', admin(adminRequestTag, 'Reprovar solicitacao pendente', 'requests:reject', {
  description: 'Requer requests:reject, designacao ativa e justificativa. Libera as reservas de pedidos sem operacao fisica iniciada. A resposta inclui a correlacao X-Request-Id.',
  params: uuidParam, body: rejectRequestSchema, response: requestDecisionResultSchema,
  example: { reason: 'Dados de transporte divergentes' },
  responseExample: { ...decisionExample, status: 'REJECTED', reason: 'Dados de transporte divergentes' },
  errors: { ...adminRequestErrors, 422: { description: 'Justificativa invalida ou carregamento iniciado',
    examples: { ...validationExample, LOADING_ALREADY_STARTED: 'Carregamento ja iniciado' } } },
}));
const draftUnavailable = {
  description: 'Token desconhecido ou expirado', examples: { DRAFT_UNAVAILABLE: 'Rascunho invalido ou expirado' },
};
const publicRequestErrors = {
  413: { description: 'Corpo maior que 8 KiB', examples: { PAYLOAD_TOO_LARGE: 'Corpo da requisicao excede o limite' } },
  429: { description: 'Limite de requisicoes por IP', examples: { RATE_LIMITED: 'Limite de requisicoes atingido' } },
};
operation(`${publicRequestsPath}/drafts`, 'post', {
  tags: publicRequestTag, summary: 'Validar pedido e criar rascunho PARCIAL', public: true,
  description: 'Rota publica sem JWT. Aceita um pedido e volume positivo em toneladas, com ate quatro casas decimais. Confere titularidade, elegibilidade e saldo fisico. Registra uma verificacao preliminar de credito liquido. O rascunho expira em 30 minutos e nao cria compromissos. Limite de 10 requisicoes por minuto por IP.',
  status: 201, body: partialDraftSchema, response: createdDraftSchema,
  example: { kind: 'PARCIAL', customerEmail: 'cliente@example.com', requestedFor: '2027-02-01', requestedQuantity: '12.5000', orders: [{ cnpj: '11222333000181', orderNumber: 6666 }] },
  responseExample: { ...draftExample, expiresAt: '2027-01-04T15:30:00.000Z', status: 'DRAFT' },
  errors: { ...publicRequestErrors, 422: orderUnavailable, 502: lookupUnavailable, 503: lookupNotConfigured },
});
operation(`${publicRequestsPath}/drafts/transport`, 'put', {
  tags: publicRequestTag, summary: 'Informar transporte do rascunho', public: true,
  description: 'Rota publica sem JWT. Envie o token no corpo. A operacao substitui os dados de transporte enquanto o rascunho estiver aberto. Limite de 30 requisicoes por minuto por IP.',
  status: 204, body: draftTransportSchema,
  example: { ...draftExample, transporterCnpj: '11222333000181', driverName: 'Maria Silva', vehiclePlate: 'ABC1D23' },
  errors: {
    ...publicRequestErrors, 404: draftUnavailable,
    409: { description: 'Rascunho encerrado', examples: { DRAFT_CLOSED: 'Rascunho ja encerrado' } },
    422: { description: 'Dados de transporte invalidos', examples: validationExample },
  },
});
operation(`${publicRequestsPath}/drafts/finalize`, 'post', {
  tags: publicRequestTag, summary: 'Enviar solicitacao e gerar protocolo', public: true,
  description: 'Rota publica sem JWT. Exige transporte e revalida elegibilidade, saldo fisico e credito liquido antes de gravar protocolo e compromisso. Repetir o envio com o mesmo token ainda valido devolve o protocolo original enquanto pendente. Limite de 10 requisicoes por minuto por IP.',
  body: finishDraftSchema, response: submittedRequestSchema, example: draftExample,
  responseExample: { protocol: 'ITF-123e4567-e89b-42d3-a456-426614174000', status: 'PENDING_APPROVAL' },
  errors: {
    ...publicRequestErrors, 404: draftUnavailable,
    409: { description: 'Transporte ausente, rascunho encerrado ou envio duplicado', examples: {
      TRANSPORT_REQUIRED: 'Preencha os dados de transporte', DRAFT_CLOSED: 'Rascunho ja encerrado',
      SUBMISSION_CONFLICT: 'Nao foi possivel finalizar a solicitacao com os dados informados',
    } },
    422: { ...orderUnavailable, description: 'Entrada invalida, pedido indisponivel ou validacao financeira recusada' }, 502: lookupUnavailable,
    503: lookupNotConfigured,
  },
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: { title: 'Portal de Carregamentos Itafos', version: '0.1.0', description: 'Operacoes administrativas em /api/v1/admin com Bearer JWT onde indicado. Fluxo publico PARCIAL em /api/v1/public/requests.' },
  servers: [{ url: '/', description: 'Servidor atual' }],
  tags: ['Health', 'Auth', 'Users', 'Roles', 'Permissions', 'Approvers', 'Audit', ...publicRequestTag, ...adminRequestTag].map((name) => ({ name })),
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token administrativo HS256, iss/aud verificados' } },
    schemas: { Error: js(errorSchema) } },
  paths,
};
