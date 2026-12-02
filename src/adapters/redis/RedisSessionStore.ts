import type { SessionData, SessionStore } from '../../application/ports/SessionStore.js';
import type { RedisConnection } from './redisClient.js';

const sessionKey = (token: string) => `session:${token}`;

/**
 * HEXAGONAL: adaptador secundário da sessão no Redis.
 *
 *   SET session:<token> <json> EX 1800
 *
 * A expiração fica 100% com o Redis (não há `expiresAt` no payload): a
 * sessão some sozinha e o `GET /me` de um token vencido recebe `null`.
 */
export class RedisSessionStore implements SessionStore {
  constructor(private readonly redis: RedisConnection) {}

  async create(token: string, data: SessionData, ttlSeconds: number): Promise<void> {
    await this.redis.set(sessionKey(token), JSON.stringify(data), {
      expiration: { type: 'EX', value: Math.max(1, Math.ceil(ttlSeconds)) },
    });
  }
}
