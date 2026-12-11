# Portal de Carregamentos Itafos — Backend (PROJ-001 R2)

Fundacao modular do backend, sem frontend. Stack: Node.js 26 LTS, TypeScript `strict`, Express 5, TypeORM 0.3, PostgreSQL, JWT HS256, Argon2id, Zod 4, OpenAPI 3.1 / Swagger UI, Vitest / Supertest, Docker Compose.

**Escopo implementado** — autenticacao administrativa, refresh rotativo e revogavel, usuarios (exclusao logica), perfis, permissoes, aprovadores, auditoria, migrations e seed RBAC. O fluxo PARCIAL integra consulta ao Datasul, validacao de pedidos e reservas virtuais em PostgreSQL.

**Nao implementado propositalmente:** solicitacao publica, aprovacao/reprovacao efetiva de carregamentos, regras de credito, final de saldo, reserva concorrente, agendamento, faturamento, conciliacao operacional, envio de e-mail. Nao ha rota que autorize indevidamente um carregamento.

## 1. Preparar ambiente

Requisitos: Node.js >= 22 (recomendado **Node 26 LTS**), npm, Docker Compose ou PostgreSQL >= 15. A API inicia **sem acesso ao Datasul**, mas precisa do PostgreSQL para iniciar. Nenhum segredo de producao deve ser colocado em repositório.

```bash
cp .env.example .env
# Edite .env: DATABASE_URL, POSTGRES_PASSWORD e JWT_ACCESS_SECRET
# Gerar segredo, exemplo: openssl rand -base64 48
npm install   # cria/atualiza package-lock.json
```

O lockfile gerado deve ser versionado com o projeto e utilizado por `npm ci` em CI/containers. O valor de exemplo `JWT_ACCESS_SECRET` **nao pode ser usado em producao**.

### Banco via Docker Compose

```bash
docker compose up -d db
npm run db:migrate
npm run db:seed
```

Para criar o primeiro administrador, **nao passe a senha na linha de comando**:

```bash
read -r -s -p 'Senha inicial (>=12 chars): ' ADMIN_PASSWORD; echo
printf '%s' "$ADMIN_PASSWORD" | npm run bootstrap:admin -- --email=ti@itafos.com --name='Administrador TI' --password-stdin
unset ADMIN_PASSWORD
```

O bootstrap e transacional e so aceita a criacao quando ainda nao existe usuario com `ADMIN_TI`. Em caso de perda do unico administrador, executar procedimento controlado de recuperacao, nao reabrir bootstrap por API.

No PowerShell, pode-se encaminhar a senha pelo stdin de processo temporario, sem coloca-la no argumento CLI. Evite registrar credenciais em historico de terminal.

```bash
npm run dev
# Swagger dev: http://localhost:3000/api/docs
# OpenAPI JSON: http://localhost:3000/api/docs/openapi.json
# Liveness: http://localhost:3000/health/live
# Readiness: http://localhost:3000/health/ready
```

### Deploy em container

Primeiro execute `npm install` em uma maquina com acesso ao registro npm e versione `package-lock.json`; so entao o `Dockerfile` com `npm ci` podera ser construido.

```bash
docker compose build api
# Migrations e seed aplicados uma unica vez, antes de iniciar replicas:
docker compose run --rm api node dist/src/database/migrate.js
docker compose run --rm api node dist/src/database/seeds/seed.js
docker compose up -d api
```

**Atencao:** `bootstrap:admin:prod` precisa receber um stdin seguro; nao automatize envio de senha fixa por deploy. O Compose expoe portas apenas em loopback por padrao; use HTTPS/reverse proxy para clientes externos, com `TRUST_PROXY` corretamente configurado.

## 2. Endpoints

| Metodo | Rota | Exigencia |
|---|---|---|
| GET | `/health/live`, `/health/ready` | Publicas |
| POST | `/api/v1/admin/auth/login` | Publica, rate limit |
| POST | `/api/v1/admin/auth/refresh` | Refresh opaco, rate limit |
| POST | `/api/v1/admin/auth/logout` | Refresh opaco |
| GET | `/api/v1/admin/auth/me` | JWT |
| GET, POST | `/api/v1/admin/users` | `users:read` / `users:write` |
| GET, PATCH, DELETE | `/api/v1/admin/users/:id` | `users:read` / `users:write` |
| PUT | `/api/v1/admin/users/:id/roles` | `users:write` |
| PUT | `/api/v1/admin/users/:id/password` | `users:write` |
| GET | `/api/v1/admin/users/:id/permissions` | `users:read` |
| GET, POST | `/api/v1/admin/roles` | `roles:read` / `roles:write` |
| GET, PUT | `/api/v1/admin/roles/:id/permissions` | `roles:read` / `roles:write` |
| GET | `/api/v1/admin/permissions` | `permissions:read` |
| GET | `/api/v1/admin/approvers` | `approvers:read` |
| PUT | `/api/v1/admin/approvers/:id` | `approvers:write`; id do usuario |
| GET | `/api/v1/admin/audit` | `audit:read` |
| GET | `/api/v1/admin/requests`, `/api/v1/admin/requests/:id` | `requests:read` |
| POST | `/api/v1/admin/requests/:id/approve` | `requests:approve` e designacao ativa |
| POST | `/api/v1/admin/requests/:id/reject` | `requests:reject` e designacao ativa |

`DELETE /users/:id` **nao apaga fisicamente**; desativa e marca `deleted_at`, revogando sessoes. Atualizar perfil, redefinir senha ou desativar usuario revoga sessoes. Nao e permitido remover o ultimo administrador ativo. Os perfis padrao sao imutaveis por API; o administrador pode criar perfis adicionais e definir permissoes nos novos perfis. Para ajustar os perfis padrao, alterar a seed de forma versionada.

As decisoes exigem conta ativa, permissao para a operacao e designacao ativa em `approvers`. As regras, os filtros e as permissoes de leitura estao no [guia API-019](API-019-APROVACAO-LOGISTICA.md).

### Fluxo de autenticacao

```bash
curl -X POST http://localhost:3000/api/v1/admin/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ti@itafos.com","password":"SUA_SENHA_SEGURA"}'
```

Resposta: `{ "tokenType": "Bearer", "accessToken": "...", "refreshToken": "...", "expiresIn": 900 }`. Enviar o access token no header `Authorization: Bearer ...`. Ao renovar, **substitua** o refresh token anterior pelo novo. Logout revoga o refresh e a sessao administrativa.

O frontend administrativo futuro deve manter refresh tokens fora de `localStorage`; considerar cookie Secure/HttpOnly/SameSite com protecao CSRF na fase de frontend.

## 3. Datasul

A fonte oficial e o Datasul. Configure `DATASUL_BASE_URL` no `.env` e preencha `DATASUL_USERNAME` e `DATASUL_PASSWORD` no `datasul.ini`, na raiz do projeto. Use `datasul.ini.example` como modelo e mantenha as aspas se a senha contiver `#`. O backend envia as credenciais do usuario de servico por HTTP Basic. Use uma URL HTTPS para proteger as credenciais em transito.

As variaveis de ambiente `DATASUL_USERNAME` e `DATASUL_PASSWORD` tem precedencia sobre o arquivo. No Docker Compose, injete essas variaveis pelo `.env` carregado pelo servico `api`. O `datasul.ini` fica fora do Git e da imagem Docker.

`GET /api/esp/v1/pedidoCliente/pedidoVenda?cnpj_cli={CNPJ}&nr-pedido={NUMERO}`.

O cliente `DatasulClient.getOrder(cnpj, orderNumber)` aceita um registro em `data` e trata HTTP 404 ou `data: []` como pedido inexistente. Um numero de pedido diferente do consultado invalida a resposta. HTTP 401, 403, 5xx, timeout e resposta invalida bloqueiam a solicitacao. O frontend recebe apenas o codigo de erro generico.

O endpoint Datasul passara a incluir `cnpj` em `data[0]), com o CNPJ do proprietario do pedido. O backend aceita o CNPJ como texto, com ou sem mascara, e compara o valor com o CNPJ consultado na criacao e na finalizacao do rascunho. Enquanto o campo estiver ausente no retorno ou houver divergencia, o fluxo recusa o pedido com `ORDER_UNAVAILABLE`.

### Consulta de homologacao

Execute o comando abaixo em `NODE_ENV=development` com a URL HTTPS configurada e substitua os argumentos por dados autorizados. O segundo CNPJ e opcional e deve ser de um cliente que nao seja titular do pedido.

```text
npm run build
npm run datasul:check -- CNPJ_TITULAR NUMERO_PEDIDO CNPJ_NAO_TITULAR
```

O comando usa o cliente real e faz somente consultas GET ao ERP. Ele exibe o resultado da validacao e o status HTTP de falhas inesperadas. Quando o segundo CNPJ e informado, espera que o Datasul devolva 404 ou uma lista vazia para aquela combinacao. O teste negativo confirma apenas o par consultado.

O valor estimado multiplica o volume pelo `preco-unitario` mais o frete unitario em pedidos CIF. Em FOB usa apenas o `preco-unitario`. A composicao e o tratamento do credito estao no [guia API-019.2](API-019.2-VALIDACAO-FINANCEIRA.md).

## 4. Banco e historico

A migration `1764800000000` cria:

- `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `approvers`, `auth_sessions`;
- `loading_requests`, `request_orders`, `request_transports`, `request_validations`, `approval_decisions`, `virtual_reservations`, `loading_operations`, `reconciliations`;
- `request_events`, `notifications`, `audit_logs`.

Eventos, validacoes, decisoes e auditoria sao append-only por trigger PostgreSQL. Constraints/FKs e indexes nas chaves de acesso. UUID interno gerado na aplicacao; eventos usam TIMESTAMPTZ; volumes/credito usam NUMERIC (string na aplicacao para preservar casas decimais); `synchronize: false`. A quantidade parcial exige informacao manual e a estrutura permite multiplos pedidos em `FINAL_SALDO`. Os invariantes operacionais complexos serao implementados na proxima revisao, nao estao assegurados apenas pelo esquema do banco.

**Mudancas de schema:** nunca usar `synchronize`. Criar migration versionada e executar em janela de deploy. O comando `npm run db:revert` e apenas para desenvolvimento (pode excluir as tabelas dessa migration); nao usar em producao sem plano de recuperacao.

## 5. Testes e qualidade

```bash
npm run check
npm run build
npm run lint
npm run test
npm run test:coverage
npm run docs:check
```

Arquivos `tests/unit/*.test.ts` nao exigem banco. Testes `tests/integration/*.test.ts` usam apenas `TEST_DATABASE_URL`, em PostgreSQL dedicado com nome terminado em `_test` e diferente de `DATABASE_URL`. A suite valida o nome conectado antes de migrations e truncamentos. Sem `TEST_DATABASE_URL`, os testes de integracao sao pulados.

```bash
docker compose --profile test up -d db-test
# Defina TEST_DATABASE_URL para o banco de teste, porta 5433, senha independente.
TEST_DATABASE_URL=postgresql://itafos_test:SENHA@localhost:5433/itafos_portal_test npm run test
```

Os testes HTTP executam migrations e seeds, validam OpenAPI, health, login, JWT expirado, refresh revogado/rotacionado, logout, usuario desativado, RBAC, CRUD logico, aprovadores, validacao Zod, auditoria e respostas de erro. Unitarios cobrem Argon2id, JWT, CNPJ, Datasul e aritmetica decimal.

Relatorio: `coverage/index.html`, `coverage/coverage-summary.json`. A cobertura precisa ser avaliada antes de definir um minimo exigido em CI.

## 6. Seguranca e producao

- JWT HS256: assinatura, algoritmo, issuer, audience, validade, versao do usuario e sessao revogada verificados.
- Refresh opaco de 48 bytes aleatorios com hash SHA-256 no banco, rotacao e revogacao por familia diante de reuso.
- Senhas Argon2id; nenhum usuario/segredo padrao no codigo.
- Zod em bodies, parametros, query, ambiente e dados Datasul.
- Helmet, CORS de lista explicita, rate limit login e refresh, limite de body, logging com redacao de dados sensiveis.
- Em desenvolvimento `/api/docs` ativo. Em producao desativado por padrao; para liberar, configurar `DOCS_ENABLED=true` **e** `DOCS_IP_ALLOWLIST` (IP exato do cliente via proxy confiavel). Idealmente tambem proteger no reverse proxy/VPN.
- Usar HTTPS, secrets manager, backup/monitoramento PostgreSQL, e hardening/observabilidade do ambiente de deploy antes de go-live.

## 7. Solicitacoes de carregamento

### Fluxo publico PARCIAL

As tres operacoes ficam em `/api/v1/public/requests` e dispensam JWT. O Swagger em `/api/docs` contem os contratos JSON e exemplos de erros. As operacoes administrativas continuam em `/api/v1/admin`.

| Operacao | Efeito |
| --- | --- |
| `POST /drafts` | Valida um pedido e o volume, cria um rascunho sem reserva e retorna o token valido por 30 minutos. |
| `PUT /drafts/transport` | Recebe o token no corpo e grava CNPJ da transportadora, nome do motorista e placa. |
| `POST /drafts/finalize` | Recebe o token no corpo, revalida o pedido, reserva o volume e registra o status `PENDING_APPROVAL` com protocolo. |

O banco guarda o hash SHA-256 do token. Um reenvio com token valido para uma solicitacao pendente retorna o protocolo original. Outro rascunho com o mesmo pedido, volume, data, transportadora e placa recebe conflito se ja houver uma solicitacao pendente, aprovada ou em carregamento. As rotas limitam o tamanho do corpo a 8 KiB e aplicam limites por IP em cada instancia.

A disponibilidade e o saldo atualizado no Datasul menos a soma das reservas comprometidas, com minimo zero. A finalizacao serializa por CNPJ e numero do pedido no PostgreSQL. Contam reservas `ACTIVE` e `CONSUMED` de pedidos pendentes, aprovados ou em carregamento. Finalizados e cancelados com registro de execucao contam ate reconciliacao `MATCHED`. Escritas de etapas futuras que alterem o comprometimento devem usar o mesmo lock de pedido.

O calculo financeiro usa aritmetica decimal e persistencia em `NUMERIC`. O Datasul informa `valor-limite-credito` como credito liquido. A finalizacao e a aprovacao exigem que o saldo cubra a solicitacao apos descontar os compromissos do Portal ainda nao contabilizados no ERP. A aplicacao opera no banco indicado em `DATABASE_URL`, com as mesmas regras de negocio em todos os ambientes.

### Etapas futuras

`FINAL_SALDO` depende da validacao conjunta de matriz, produto, estabelecimento, modalidade de frete, destino, status, MLA e credito.

`logistics`: programacao/reprogramacao, inicio/finalizacao e cancelamento com transicoes validas.

`reconciliation`: confrontar reserva/solicitacao/faturamento (remover reserva quando encerrado e conciliado conforme regras finalizadas).

`notifications`: outbox de e-mails para solicitante sem vazar dados financeiros; entrega idempotente a definir.

`validations`: evidencias de aprovacao comercial e credito por pedido, nunca presumidas pelo frontend.

`audit`: trilha de eventos de solicitacao e operacao preservada.

## 8. Estrutura

```text
src/
  app.ts, server.ts, docs.ts
  config/             # env Zod, logger
  database/           # TypeORM, migrations, seed RBAC
  shared/             # erros, validacao, seguranca, authz, decimal
  modules/
    auth/             # JWT, refresh sessions, rotas
    users/            # CRUD logico, roles, revogacao
    roles/            # perfis customizados
    permissions/      # efetivas via RBAC
    approvers/        # designacao de aprovadores e registro de decisoes
    datasul/          # cliente REST e contrato
    requests/         # entities de solicitacoes e pedidos
    reservations/     # reserva virtual
    validations/      # rastreio de validacoes
    logistics/        # agenda e operacoes
    reconciliation/   # conciliação
    notifications/    # registro de e-mails
    audit/            # logs e consulta
scripts/              # bootstrap inicial e check OpenAPI
tests/unit/           # sem banco
tests/integration/    # PostgreSQL exclusivo + Supertest
docs/                # decisoes de arquitetura
```

## 9. Limitacoes desta revisao

Operacoes com credito compartilhado entre CNPJs ainda dependem de um identificador confiavel no ERP. Agenda, operacao de carregamento, conciliacao automatica e envio de notificacoes ficam para etapas futuras.

## 10. Pipeline CI

Incluido `.github/workflows/ci.yml`: PostgreSQL 17 de teste, Node 26, `npm ci`, verificacao TypeScript, lint, checagem OpenAPI, build e cobertura. O pipeline so sera executavel apos gerar e versionar um `package-lock.json` valido em ambiente com acesso ao npm. Segredos mostrados no CI sao **somente fixtures de teste**, nunca reutilizar em outros ambientes.
