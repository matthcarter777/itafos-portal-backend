import { randomUUID } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '../../shared/errors/app-error';
import { createRefreshToken, hashPassword, hashRefreshToken, verifyPassword } from '../../shared/security/hash';
import { getConfig } from '../../config/env';
import { UserEntity, type User } from '../users/user.entity';
import { AuthSessionEntity, type AuthSession } from './session.entity';
import { SessionRepository } from './session.repository';
import { UserRepository } from '../users/user.repository';
import { getUserPermissionCodes, getUserRoleCodes } from '../permissions/permission.service';
import { writeAudit } from '../audit/audit.service';

export interface Actor { id: string; email: string; fullName: string; sessionId: string; permissions: string[]; roles: string[]; }
export interface VerifiedAccessToken extends JwtPayload { sub: string; sid: string; ver: number; }
function isVerifiedAccessToken(payload: string | JwtPayload): payload is VerifiedAccessToken {
  return typeof payload !== 'string' &&
    typeof payload.sub === 'string' && payload.sub.length > 0 &&
    typeof payload.sid === 'string' && payload.sid.length > 0 &&
    typeof payload.ver === 'number' && Number.isInteger(payload.ver);
}
export interface RequestMeta { ipAddress?: string | null; userAgent?: string | null; }
let dummyPasswordHash: Promise<string> | undefined;
const invalidCredentials = () => new AppError(401, 'INVALID_CREDENTIALS', 'Credenciais invalidas');
const invalidToken = () => new AppError(401, 'UNAUTHORIZED', 'Token ausente, invalido ou expirado');

function makeAccessToken(user: User, sessionId: string): string {
  const cfg = getConfig();
  return jwt.sign({ sid: sessionId, ver: user.tokenVersion }, cfg.JWT_ACCESS_SECRET, {
    algorithm: 'HS256', expiresIn: cfg.JWT_ACCESS_TTL_SECONDS,
    issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE, subject: user.id, jwtid: randomUUID(),
  });
}
export function verifyAccessSignature(token: string): VerifiedAccessToken {
  const cfg = getConfig();
  try {
    const payload = jwt.verify(token, cfg.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'], issuer: cfg.JWT_ISSUER, audience: cfg.JWT_AUDIENCE,
      clockTolerance: 0,
    });
    if (!isVerifiedAccessToken(payload)) throw invalidToken();
    return payload;
  } catch { throw invalidToken(); }
}
export async function resolveActor(ds: DataSource, accessToken: string): Promise<Actor> {
  const payload = verifyAccessSignature(accessToken);
  const user = await new UserRepository(ds.manager).findById(payload.sub);
  if (!user || !user.isActive || user.deletedAt || user.tokenVersion !== payload.ver) throw invalidToken();
  const session = await new SessionRepository(ds.manager).findById(payload.sid, user.id);
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) throw invalidToken();
  return {
    id: user.id, email: user.email, fullName: user.fullName, sessionId: session.id,
    permissions: await getUserPermissionCodes(ds.manager, user.id),
    roles: await getUserRoleCodes(ds.manager, user.id),
  };
}
function sessionExpiry(): Date {
  return new Date(Date.now() + getConfig().JWT_REFRESH_TTL_DAYS * 86400_000);
}
function newSession(userId: string, familyId: string, tokenHash: string, meta: RequestMeta): AuthSession {
  return {
    id: randomUUID(), userId, familyId, refreshTokenHash: tokenHash, expiresAt: sessionExpiry(),
    revokedAt: null, replacedById: null, createdAt: new Date(), lastUsedAt: null,
    ipAddress: (meta.ipAddress ?? '').slice(0, 64) || null,
    userAgent: (meta.userAgent ?? '').slice(0, 512) || null,
  };
}
async function invalidateFamily(manager: EntityManager, familyId: string): Promise<void> {
  await manager.createQueryBuilder().update(AuthSessionEntity).set({ revokedAt: new Date() })
    .where('family_id = :familyId AND revoked_at IS NULL', { familyId }).execute();
}
export class AuthService {
  constructor(private readonly ds: DataSource) {}
  async login(email: string, password: string, meta: RequestMeta = {}) {
    const user = await new UserRepository(this.ds.manager).findByEmailWithSecret(email);
    // Reduz diferencas de tempo entre email inexistente e senha invalida.
    if (!user) {
      dummyPasswordHash ??= hashPassword('ITAFOS_DUMMY_PASSWORD_NOT_USED_FOR_LOGIN');
      await verifyPassword(await dummyPasswordHash, password);
      throw invalidCredentials();
    }
    if (!await verifyPassword(user.passwordHash, password) || !user.isActive || user.deletedAt) {
      throw invalidCredentials();
    }
    const refreshToken = createRefreshToken();
    const session = newSession(user.id, randomUUID(), hashRefreshToken(refreshToken), meta);
    await this.ds.transaction(async (manager) => {
      await manager.getRepository(AuthSessionEntity).insert(session);
      await writeAudit(manager, { actorId: user.id, action: 'AUTH_LOGIN', entityName: 'auth_sessions', entityId: session.id });
    });
    return {
      tokenType: 'Bearer', accessToken: makeAccessToken(user, session.id), refreshToken,
      expiresIn: getConfig().JWT_ACCESS_TTL_SECONDS,
    };
  }
  async refresh(refreshToken: string, meta: RequestMeta = {}) {
    const tokenHash = hashRefreshToken(refreshToken);
    const result = await this.ds.transaction(async (manager) => {
      const old = await new SessionRepository(manager).lockByTokenHash(tokenHash);
      if (!old) return { kind: 'invalid' as const };
      if (old.revokedAt) {
        await invalidateFamily(manager, old.familyId);
        return { kind: 'invalid' as const };
      }
      if (old.expiresAt.getTime() <= Date.now()) {
        await invalidateFamily(manager, old.familyId);
        return { kind: 'invalid' as const };
      }
      const user = await manager.getRepository(UserEntity).findOne({ where: { id: old.userId } });
      if (!user || !user.isActive || user.deletedAt) {
        await invalidateFamily(manager, old.familyId);
        return { kind: 'invalid' as const };
      }
      const nextToken = createRefreshToken();
      const nextSession = newSession(user.id, old.familyId, hashRefreshToken(nextToken), meta);
      await manager.getRepository(AuthSessionEntity).insert(nextSession);
      await manager.getRepository(AuthSessionEntity).update({ id: old.id }, {
        revokedAt: new Date(), replacedById: nextSession.id, lastUsedAt: new Date(),
      });
      return { kind: 'success' as const, user, sessionId: nextSession.id, refreshToken: nextToken };
    });
    if (result.kind !== 'success') throw invalidToken();
    return { tokenType: 'Bearer', accessToken: makeAccessToken(result.user, result.sessionId),
      refreshToken: result.refreshToken, expiresIn: getConfig().JWT_ACCESS_TTL_SECONDS };
  }
  async logout(refreshToken: string): Promise<void> {
    const hash = hashRefreshToken(refreshToken);
    await this.ds.createQueryBuilder()
      .update(AuthSessionEntity).set({ revokedAt: new Date() })
      .where('refresh_token_hash = :hash AND revoked_at IS NULL', { hash }).execute();
  }
  async revokeUserSessions(manager: EntityManager, userId: string): Promise<void> {
    await manager.createQueryBuilder()
      .update(AuthSessionEntity).set({ revokedAt: new Date() })
      .where('user_id = :userId AND revoked_at IS NULL', { userId }).execute();
  }
}
