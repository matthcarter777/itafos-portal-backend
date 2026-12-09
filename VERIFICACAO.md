# Relatorio de verificacao do backend

## API-016.3 — Preco unitario Datasul

Em **09/12/2026**, o GET real do pedido 6649 retornou um registro valido com `preco-unitario` e CNPJ correspondente. A rota publica de rascunho respondeu HTTP 201 usando o retorno real e persistiu `3000.000000` como preco unitario, sem criar reserva. A verificacao usou uma transacao no PostgreSQL local de teste, revertida ao final.

Build, TypeScript, lint e OpenAPI passaram. A suite executou **73 testes**, incluindo 32 de solicitacoes com PostgreSQL. Os testes verificam a aceitacao do retorno sem `valor-unitario`, a rejeicao do retorno sem `preco-unitario` sem criar reserva e o calculo do valor estimado como volume vezes preco unitario. A verificacao OpenAPI usou o script compilado porque o `tsx` falhou neste Windows.

## API-016.1 — Integracao real com o TOTVS Datasul

Em **04/12/2026**, o teste de homologacao usou o cliente do backend com Basic Auth e enviou um GET ao caminho confirmado `/api/esp/v1/pedidoCliente/pedidoVenda`. O Datasul retornou uma resposta valida para o par de homologacao. O teste registrou `DATASUL_OK_SEM_CNPJ_NO_RETORNO`. A consulta anterior ao caminho `/pedidoVenda/pedidoVenda` retornou HTTP 500.

O retorno real ainda omite o CNPJ. A inclusao de `data[0].cnpj` foi confirmada como uma alteracao futura no Datasul. O backend ja valida esse campo na criacao e na finalizacao do rascunho. A homologacao ponta a ponta com o ERP aguarda sua publicacao.

As tres rotas do fluxo PARCIAL usam o cliente existente. Os testes cobrem retorno invalido, erros HTTP 401, 403, 404 e 5xx, timeout, MLA, disponibilidade e ausencia de reserva em caso de falha. Build, TypeScript, lint, verificacao estatica e OpenAPI foram aprovados. A suite executou 70 testes com PostgreSQL isolado. A verificacao OpenAPI usou o script compilado devido a falha do `tsx` neste Windows.

## API-016 — Solicitacoes de carregamento

Data de verificacao **03/12/2026**.

O fluxo publico PARCIAL valida um pedido por solicitacao, cria um rascunho de 30 minutos, recebe o transporte e reconsulta o Datasul na finalizacao. A transacao serializa por CNPJ e pedido, grava a reserva e o historico, e retorna o protocolo em `PENDING_APPROVAL`. O reenvio com o mesmo token valido retorna o protocolo ja gravado. A API aplica limites de corpo e frequencia e devolve erros genericos de elegibilidade.

| Verificacao | Resultado |
| --- | --- |
| `npm run build`, `npm run check`, `npm run lint` e `npm run static:verify` | Aprovados. |
| Vitest e Supertest com PostgreSQL 16 dedicado | **58 testes aprovados** apos a correcao para HTTP Basic, incluindo 25 do fluxo PARCIAL. A suite verifica a leitura de `datasul.ini`, o cabecalho Basic e o fluxo de reserva. |
| Migration `PublicPartialRequests1764800000001` | Aplicada no PostgreSQL local de desenvolvimento pelo script compilado e executada no banco isolado pela suite de integracao. |
| `node dist/scripts/check-openapi.js` | Swagger montado com 25 operacoes. Os contratos publicos foram verificados via Supertest. |

O ambiente Windows forneceu Node.js 20.11.1, abaixo do minimo declarado no projeto. A inicializacao do `tsx` falhou com `uv_os_get_passwd`; a migration e a checagem OpenAPI foram executadas pelos scripts compilados.

### Pendencias de homologacao

- O cliente HTTP foi exercitado com respostas simuladas e PostgreSQL real. A conectividade e a autenticacao Basic com o servico real ainda precisam ser verificadas com a URL e as credenciais do usuario de servico.
- A resposta de exemplo da API-016 omite o campo `cnpj` previsto no schema existente. O fluxo exige que o Datasul devolva o CNPJ do proprietario para validar titularidade.
- O valor reportado e a validade do credito ficam registrados nos snapshots. O calculo de volume vezes valor unitario esta implementado, e a regra de saldo de credito liquido e validade na data de carregamento depende de homologacao. A finalizacao fica bloqueada em producao.
- `FINAL_SALDO`, aprovacao gerencial, agenda, operacao de carregamento, conciliacao automatica e envio de notificacoes permanecem pendentes.

---

## Registro historico do PROJ-001 Revisao 2

Data: **03/12/2026**.

## Comprovado neste ambiente

| Verificacao | Resultado | Evidencia |
|---|---|---|
| Arquivos gerados | PASSOU | Codigo do backend e configuracoes presentes no projeto |
| Parsing de todos os arquivos TypeScript | PASSOU | `node scripts/static-verify.cjs`: 72 arquivos e zero erros sintaticos |
| Imports relativos internos | PASSOU | `static-verify.cjs`: sem imports relativos ausentes |
| Entidades e tabelas da migration | PASSOU ESTATICAMENTE | 18 tabelas SQL, 18 entidades com mapeamentos e presenca na migration |
| Rotas administrativas x contrato OpenAPI | PASSOU ESTATICAMENTE | 20 operacoes administrativas implementadas = 20 documentadas |
| Contratos futuros | DISPONIVEIS | Schemas iniciais e entidades; nenhum endpoint operacional habilitado |
| Fonte de dados Datasul | ISOLADA POR CODIGO | Inicializacao do app nao chama Datasul; integracao REST disponivel quando configurada |

## Nao foi possivel executar

| Verificacao | Estado | Motivo |
|---|---|---|
| `npm install` / lockfile | BLOQUEADO | DNS do registro npm indisponivel (`EAI_AGAIN`); nenhum cache npm local |
| `npm run build` | NAO PASSOU | Dependencias nao instaladas: tipos `node`, `vitest/globals` ausentes |
| `npm run lint` | NAO EXECUTADO | Comando `eslint` indisponivel sem instalar dependencias |
| `npm run test` | NAO EXECUTADO | Comando `vitest` indisponivel sem instalar dependencias |
| `npm run docs:check` | NAO EXECUTADO | Comando `tsx` indisponivel sem instalar dependencias |
| `npm run db:migrate` | NAO EXECUTADO | Comando `tsx` indisponivel e PostgreSQL ausente |
| PostgreSQL + testes HTTP | NAO EXECUTADO | Sem Docker e PostgreSQL no ambiente |
| Servidor e Swagger UI em execucao | NAO EXECUTADO | Sem dependencias instaladas e banco |
| Cobertura real | NAO DISPONIVEL | Testes Vitest nao puderam ser executados |

**Importante:** nao foi possivel gerar um `package-lock.json` validado. O projeto inclui `package.json` com versoes fixadas, mas `npm ci` no Dockerfile/CI so funcionara apos executar **`npm install`** em ambiente com acesso ao registry, versionar o lockfile gerado e realizar os testes acima. Nao substituir por lockfile fabricado.

## Comandos de homologacao em maquina com rede e Docker

```bash
cp .env.example .env
# Configurar JWT_ACCESS_SECRET aleatorio e senhas PostgreSQL em .env
npm install
npm run static:verify
npm run check
npm run lint
npm run docs:check
npm run build
docker compose up -d db
npm run db:migrate
npm run db:seed
docker compose --profile test up -d db-test
# Atualize TEST_DATABASE_URL com a senha de teste antes de executar.
npm run test
npm run test:coverage
npm run dev
# Testar GET http://localhost:3000/api/docs/openapi.json
# Testar GET http://localhost:3000/health/ready
```

Recomenda-se concluir este roteiro em homologacao e corrigir eventuais incompatibilidades de instalacao/tipos/DDL antes de considerar PROJ-001 pronto para deploy. Nenhuma validacao de credito ou autorizacao de carregamento esta habilitada nesta revisao.
