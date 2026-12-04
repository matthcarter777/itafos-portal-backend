process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'TEST_ONLY_RANDOM_SECRET_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789';
process.env.JWT_ISSUER = 'itafos-carregamentos-test';
process.env.JWT_AUDIENCE = 'itafos-admin-test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://itafos_test:local@localhost:5433/itafos_portal_test';
process.env.DOCS_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
