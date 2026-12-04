// Static verification does not replace installing packages, compiling or running integration tests.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const base = path.resolve(__dirname, '..');
const files = [];
function visit(dir) {
  for (const item of fs.readdirSync(path.join(base, dir), { withFileTypes: true })) {
    const name = path.join(dir, item.name);
    if (item.isDirectory()) visit(name);
    else if (name.endsWith('.ts')) files.push(name);
  }
}
for (const dir of ['src', 'tests', 'scripts']) visit(dir);
const errors = [];
for (const relative of files) {
  const full = path.join(base, relative);
  const source = fs.readFileSync(full, 'utf8');
  const node = ts.createSourceFile(full, source, ts.ScriptTarget.Latest, true);
  for (const issue of node.parseDiagnostics) errors.push(`${relative}: ${ts.flattenDiagnosticMessageText(issue.messageText, ' ')}`);
  for (const statement of node.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const name = statement.moduleSpecifier.text;
    if (!name.startsWith('.')) continue;
    const target = path.resolve(path.dirname(full), name);
    if (![`${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')].some((candidate) => fs.existsSync(candidate))) errors.push(`${relative}: import relativo ausente ${name}`);
  }
}
const migration = fs.readFileSync(path.join(base, 'src/database/migrations/1764800000000-initial-schema.ts'), 'utf8');
const tables = new Set([...migration.matchAll(/CREATE TABLE (\w+)\s*\(/g)].map((m) => m[1]));
for (const relative of files.filter((x) => x.endsWith('.entity.ts'))) {
  const src = fs.readFileSync(path.join(base, relative), 'utf8');
  for (const match of src.matchAll(/tableName: '(\w+)'/g)) if (!tables.has(match[1])) errors.push(`Entidade ${relative} sem migration de tabela ${match[1]}`);
}
const documented = [...fs.readFileSync(path.join(base, 'src/docs.ts'), 'utf8').matchAll(/operation\((?:'[^']+'|`[^`]+`), '(get|post|patch|put|delete)'/g)];
console.log(`Arquivos TypeScript inspecionados: ${files.length}`);
console.log(`Tabelas na migration: ${tables.size}`);
console.log(`Operacoes OpenAPI declaradas: ${documented.length}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('PASS: parsing TypeScript, imports relativos, correspondencia entidade/migration');
