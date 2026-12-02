import type { SessionQueries } from '../../application/ports/SessionQueries.js';
import type { SessionData } from '../../application/ports/SessionStore.js';
import type { RedisConnection } from './redisClient.js';

const sessionKey = (token: string) => `session:${token}`;

/**
 * HEXAGONAL: adaptador de LEITURA da sessão no Redis.
 *
 *   GET session:<token>  ->  JSON ou null
 *
 * `null` cobre token inexistente, sessão expirada (TTL) e sessão
 * encerrada — o cliente recebe o mesmo 401 nos três casos.
 */
export class RedisSessionQueries implements SessionQueries {
  constructor(private readonly redis: RedisConnection) {}

  async find(token: string): Promise<SessionData | undefined> {
    const raw = await this.redis.get(sessionKey(token));
    if (raw === null) return undefined;
    return JSON.parse(raw) as SessionData;
  }
}
