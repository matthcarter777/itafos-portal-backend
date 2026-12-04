import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { hashPassword, verifyPassword, createRefreshToken, hashRefreshToken } from '../../src/shared/security/hash';
import { verifyAccessSignature } from '../../src/modules/auth/auth.service';
import { getConfig } from '../../src/config/env';
describe('Autenticacao e criptografia', () => {
  it('utiliza argon2id e verifica senha', async () => {
    const hash = await hashPassword('Senha123456789!');
    expect(hash).toContain('$argon2id$');
    expect(await verifyPassword(hash, 'Senha123456789!')).toBe(true);
    expect(await verifyPassword(hash, 'outra')).toBe(false);
  });
  it('gera refresh opaco e preserva apenas hash SHA256', () => {
    const a = createRefreshToken(); const b = createRefreshToken();
    expect(a).not.toBe(b);
    expect(hashRefreshToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(a)).not.toContain(a);
  });
  it('rejeita expiracao, audiencia e algoritmo incorretos', () => {
    const cfg = getConfig();
    const payload = { sid: 'sessao', ver: 0 };
    const valid = jwt.sign(payload, cfg.JWT_ACCESS_SECRET, { algorithm: 'HS256', issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE, subject: 'usuario', expiresIn: '5m' });
    expect(verifyAccessSignature(valid).sub).toBe('usuario');
    const expired = jwt.sign(payload, cfg.JWT_ACCESS_SECRET, { algorithm: 'HS256', issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE, subject: 'usuario', expiresIn: -1 });
    expect(() => verifyAccessSignature(expired)).toThrow();
    const wrongAudience = jwt.sign(payload, cfg.JWT_ACCESS_SECRET, { algorithm: 'HS256', issuer: cfg.JWT_ISSUER, audience: 'outra', subject: 'usuario', expiresIn: '5m' });
    expect(() => verifyAccessSignature(wrongAudience)).toThrow();
    const wrongAlgorithm = jwt.sign(payload, cfg.JWT_ACCESS_SECRET, { algorithm: 'HS384', issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE, subject: 'usuario', expiresIn: '5m' });
    expect(() => verifyAccessSignature(wrongAlgorithm)).toThrow();
  });
});
