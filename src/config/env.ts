import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { z } from 'zod';

const optionalUrl = z.union([z.url(), z.literal('')]).default('');
const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: z.string().startsWith('postgresql://'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ISSUER: z.string().min(3).default('itafos-carregamentos'),
    JWT_AUDIENCE: z.string().min(3).default('itafos-admin'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    CORS_ORIGINS: z.string().default(''),
    TRUST_PROXY: z.coerce.number().int().min(0).max(4).default(0),
    DOCS_ENABLED: z.enum(['true', 'false']).default('false'),
    DOCS_IP_ALLOWLIST: z.string().default(''),
    DATASUL_BASE_URL: optionalUrl,
    DATASUL_USERNAME: z.string().regex(/^[^:\p{Cc}]*$/u, 'Usuario Datasul invalido').default(''),
    DATASUL_PASSWORD: z.string().regex(/^[^\p{Cc}]*$/u, 'Senha Datasul invalida').default(''),
    DATASUL_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(8000),
    TEST_DATABASE_URL: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      if (value.JWT_ACCESS_SECRET.includes('SUBSTITUA') || value.JWT_ACCESS_SECRET.includes('CHANGEME')) {
        ctx.addIssue({ code: 'custom', message: 'JWT_ACCESS_SECRET inseguro', path: ['JWT_ACCESS_SECRET'] });
      }
      if (value.DATASUL_BASE_URL && !value.DATASUL_BASE_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', message: 'Datasul deve usar HTTPS em producao', path: ['DATASUL_BASE_URL'] });
      }
      if (value.DOCS_ENABLED === 'true' && !value.DOCS_IP_ALLOWLIST.trim()) {
        ctx.addIssue({ code: 'custom', message: 'Swagger em producao exige DOCS_IP_ALLOWLIST', path: ['DOCS_IP_ALLOWLIST'] });
      }
    }
  });

export type AppConfig = z.infer<typeof environmentSchema>;
let cached: AppConfig | undefined;

function readDatasulIni() {
  try {
    return parse(readFileSync('datasul.ini', 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Nao foi possivel ler datasul.ini');
  }
}

export function getConfig(): AppConfig {
  if (!cached) {
    const ini = readDatasulIni();
    const parsed = environmentSchema.safeParse({
      ...process.env,
      DATASUL_USERNAME: process.env.DATASUL_USERNAME ?? ini.DATASUL_USERNAME,
      DATASUL_PASSWORD: process.env.DATASUL_PASSWORD ?? ini.DATASUL_PASSWORD,
    });
    if (!parsed.success) {
      // Nao imprimir valores das variaveis de ambiente (segredos).
      throw new Error(`Configuracao invalida: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    cached = parsed.data;
  }
  return cached;
}
export function resetConfigForTests(): void { cached = undefined; }
export { environmentSchema };
