import { openApiDocument } from '../src/docs';
import { createApp } from '../src/app';
import { makeDataSource } from '../src/database/data-source';
const methods = new Set(['get', 'post', 'patch', 'put', 'delete']);
const operations = Object.entries(openApiDocument.paths).flatMap(([path, ops]) => Object.entries(ops).map(([method, op]) => ({ path, method, op })));
const errors: string[] = [];
for (const { path, method, op } of operations) {
  if (!methods.has(method)) errors.push(`Metodo invalido: ${method}`);
  if (!op.responses || !op.security || !op.summary) errors.push(`Contrato incompleto: ${method} ${path}`);
  if (path.startsWith('/api/v1/admin') && !path.includes('/auth/')) {
    if (!op['x-required-permission']) errors.push(`Permissao nao descrita: ${method} ${path}`);
  }
}
// Verifica que a arvore de rotas e montavel sem acesso a Datasul ou conexao ao banco.
createApp(makeDataSource());
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`OpenAPI ${openApiDocument.openapi}: ${operations.length} operacoes descritas; Swagger montado`);
