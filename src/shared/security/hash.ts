import argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}
export function createRefreshToken(): string { return randomBytes(48).toString('base64url'); }
export function hashRefreshToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
