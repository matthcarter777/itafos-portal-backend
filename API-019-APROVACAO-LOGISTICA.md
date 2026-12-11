# API-019 — Aprovação logística

As rotas administrativas usam Bearer JWT e o identificador UUID da solicitação. O Swagger em `/api/docs` contém schemas e exemplos. O módulo usa os estados persistidos `PENDING_APPROVAL`, `APPROVED` (aguardando carregamento) e `REJECTED`.

| Método e rota | Permissão | Resultado |
| --- | --- | --- |
| `GET /api/v1/admin/requests` | `requests:read` | Lista paginada com pendentes primeiro quando não há filtro por status. |
| `GET /api/v1/admin/requests/:id` | `requests:read` | Solicitação, pedidos, identificação do transporte e reservas. |
| `POST /api/v1/admin/requests/:id/approve` | `requests:approve` e designação ativa | Aprova e mantém a reserva original. |
| `POST /api/v1/admin/requests/:id/reject` | `requests:reject` e designação ativa | Reprova e libera reservas ativas sem operação física iniciada. |

## Leitura e autorização

A listagem aceita `page`, `limit`, `status`, `q` (trecho do protocolo), `from` e `to` (datas de criação inclusivas em UTC), e `sort=asc|desc`. O padrão é página 1, limite 20 e criação mais recente dentro de cada prioridade. Rascunhos ficam fora da fila administrativa.

O e-mail de contato exige `requests:contact`, concedida pelo seed ao perfil `APROVADOR_LOGISTICA`. Execute o seed RBAC existente nos ambientes atualizados para registrar essa permissão. `validations:read` libera os resultados das validações. `requests:history` libera o histórico e a decisão. O detalhe usa os nomes do cliente e do produto registrados no snapshot quando disponíveis. O cadastro atual de transporte identifica a transportadora por CNPJ.

`ADMIN_TI` administra a designação em `PUT /api/v1/admin/approvers/:id`. O seed padrão reserva as permissões de decisão a `APROVADOR_LOGISTICA`; o operador pode consultar solicitações. Cada decisão exige também uma conta ativa e uma designação ativa atribuída pela TI. Os contratos de leitura exibem campos operacionais e resultados resumidos; os dados e as evidências financeiras permanecem no PostgreSQL.

## Decisões e erros

O corpo da aprovação é opcional e aceita `{"observation":"Conferido"}`. A reprovação exige `{"reason":"Dados de transporte divergentes"}`. Ambos os campos aceitam até 2.000 caracteres. A resposta HTTP 200 contém `id`, `requestId`, `approverId`, `status`, `reason`, `decidedAt` e `correlationId`. A correlação gerada pelo servidor também está em `X-Request-Id`.

| HTTP | Condição |
| --- | --- |
| 401 | JWT inválido ou conta inativa. |
| 403 | Permissão ausente ou aprovador sem designação ativa. |
| 404 | Solicitação inexistente ou inacessível. |
| 409 | Estado incompatível ou decisão já registrada, inclusive em reenvios. |
| 422 | Dados inválidos, pedido inelegível, reserva incompatível ou reprovação após início físico. |
| 502 | Falha ou resposta inválida do Datasul. |
| 503 | Integração Datasul indisponível por configuração. |

A transação bloqueia a solicitação e adquire os bloqueios por CNPJ e número do pedido em ordem fixa. Na aprovação, cada pedido precisa de uma reserva ativa com o volume correspondente. A disponibilidade é calculada com o saldo atual do Datasul menos as outras reservas comprometidas. A reprovação faz a baixa da reserva no mesmo commit da decisão. Operações futuras que alterem o estado do carregamento devem bloquear a solicitação antes de escrever.

Falhas de validação na aprovação preservam a solicitação pendente e a reserva. O histórico e a auditoria registram a tentativa, a correlação e o motivo; as evidências detalhadas ficam nas validações persistidas. As tabelas de histórico, decisões, validações e auditoria já possuem proteção append-only.

## Validação financeira e notificações

A aprovação exige crédito líquido suficiente e atualiza o valor da reserva original. O [guia financeiro](API-019.2-VALIDACAO-FINANCEIRA.md) descreve o cálculo e os bloqueios por inconsistência de crédito.

A decisão registra `SOLICITACAO_APROVADA` ou `SOLICITACAO_REPROVADA` na tabela `notifications` com status `PENDING`. A carga útil contém protocolo e status. A integração de envio depende de um consumidor e serviço de e-mail; a decisão e a outbox são confirmadas antes do envio.

## Verificação local

Use um `TEST_DATABASE_URL` dedicado e execute as migrations existentes, `npm run check`, `npm run build`, `npm run lint`, `npm run test`, `npm run test:coverage` e `npm run docs:check`. Caso o `tsx` falhe com `uv_os_get_passwd` no Windows, execute `npm run db:migrate:prod` após compilar e com `DATABASE_URL` apontando para o banco de teste. A checagem OpenAPI compilada é `node dist/scripts/check-openapi.js`.

Em **10/12/2026**, build, TypeScript e lint passaram. As duas execuções do Vitest passaram com 92 testes, incluindo 19 casos da API-019 em PostgreSQL isolado. A cobertura global foi de 92,51% das linhas e 81,03% das ramificações. Os testes de aprovação simularam o Datasul e exercitaram as transações e reservas em PostgreSQL, com o crédito mantido como pendente.

O `tsx` falhou com `uv_os_get_passwd` no Windows. O procedimento compilado confirmou que o banco de testes estava com as migrations em dia e montou o OpenAPI com 29 operações.

### Arquivos da entrega

- Rotas, schemas e serviços em `src/modules/requests/admin-request.routes.ts`, `admin-request.schemas.ts`, `admin-request.service.ts` e `request-decision.service.ts`.
- Integração em `src/app.ts`, `src/docs.ts`, `src/modules/datasul/datasul.schemas.ts`, `src/modules/requests/order-eligibility.ts` e `src/modules/reservations/order-availability.ts`.
- Autorização e configuração em `src/shared/middlewares/authz.ts`, `src/modules/approvers/approver.service.ts`, `src/database/seeds/rbac.ts`, `src/config/env.ts` e `.env.example`.
- Testes e documentação em `tests/integration/request-decisions.http.test.ts`, `README.md`, `src/modules/requests/README.md` e neste guia.
