# Decisoes de arquitetura — PROJ-001 R2

1. **API sem frontend:** somente servicos administrativos ativos; sem APIs operacionais ate aprovacoes e credito serem comprovados.
2. **TypeORM sem sincronizacao:** todas as estruturas geradas por migrations executaveis. Entities sao `EntitySchema` tipadas, dispensando decorators.
3. **JWT + refresh opaco:** access JWT curto, refresh aleatorio armazenado apenas como SHA-256; rotacao em transacao, reuso revoga familia. Sessao checada a cada requisicao administrativa.
4. **RBAC dinamico:** permissoes no PostgreSQL, associacoes mutaveis para usuarios, perfis padrao imutaveis por API, perfis adicionais editaveis por TI.
5. **Aprovador duplo controle:** requer permissao individual herdada de perfil + configuracao ativa em `approvers`; sem acao de aprovacao antes das regras de negocio.
6. **Auditoria:** trilhas append-only, exclusao logica de usuario, segredos nunca serializados nas respostas.
7. **Datasul consultivo:** valida resposta, preserva campos originais, nao interpreta `valor-limite-credito` como credito livre. API interna preparada para um pedido por consulta.
8. **NUMERIC:** valores de banco como strings; funcoes auxiliares usam BigInt em escala fixa para quantidades, sem floating point.
9. **OpenAPI 3.1 + Zod:** os mesmos objetos Zod das rotas sao reutilizados na documentacao. Contratos de resposta sao declarados; evolucoes devem adicionar testes de conformidade.
10. **Banco isolado em testes:** suite de Supertest integra PostgreSQL com migrations reais; teste nao deve executar se a URL nao for dedicada a teste.
11. **Seguranca documental:** Swagger fora de producao; se habilitado em producao, restringido por lista de IP e preferencialmente por camada adicional de rede.
