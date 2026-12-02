import type { LoginChallenges, StoredChallenge } from '../../application/ports/LoginChallenges.js';
import type { RedisConnection } from './redisClient.js';

const challengeKey = (id: string) => `2fa:challenge:${id}`;
const attemptsKey = (id: string) => `2fa:attempts:${id}`;
const ownerKey = (id: string) => `2fa:owner:${id}`;

interface ChallengePayload {
  name: string;
  email: string;
  code: string;
  /** ISO 8601: o domínio compara com o `Clock`, o Redis só apaga no TTL. */
  expiresAt: string;
}

const ttl = (seconds: number) => Math.max(1, Math.ceil(seconds));

/**
 * HEXAGONAL: adaptador secundário do desafio de 2FA no Redis.
 *
 *   SET 2fa:challenge:<id> <json> EX 60     (save)
 *   GETDEL 2fa:challenge:<id>               (consume — atômico)
 *   INCR 2fa:attempts:<id> + EXPIRE <ttl>   (registerAttempt)
 *   DEL 2fa:challenge:<id> 2fa:attempts:<id> (discard)
 *
 * O `GETDEL` é o ponto do trabalho: entre duas verificações simultâneas
 * do mesmo código, o Redis executa uma de cada vez e só a primeira
 * recebe o valor — a outra recebe `null` e não cria sessão.
 */
export class RedisLoginChallenges implements LoginChallenges {
  constructor(private readonly redis: RedisConnection) {}

  async save(challenge: StoredChallenge, ttlSeconds: number): Promise<void> {
    const payload: ChallengePayload = {
      name: challenge.name,
      email: challenge.email,
      code: challenge.code,
      expiresAt: challenge.expiresAt.toISOString(),
    };
    await this.redis.set(challengeKey(challenge.id), JSON.stringify(payload), {
      expiration: { type: 'EX', value: ttl(ttlSeconds) },
    });
    // Dono do desafio à parte, com o mesmo TTL: quando o desafio expirar
    // (ou o GETDEL levar), o histórico ainda consegue dizer de quem era.
    await this.redis.set(ownerKey(challenge.id), challenge.email, {
      expiration: { type: 'EX', value: ttl(ttlSeconds) },
    });
  }

  async consume(id: string): Promise<StoredChallenge | undefined> {
    const raw = await this.redis.getDel(challengeKey(id));
    if (raw === null) return undefined;
    const payload = JSON.parse(raw) as ChallengePayload;
    return { id, ...payload, expiresAt: new Date(payload.expiresAt) };
  }

  async registerAttempt(id: string, ttlSeconds: number): Promise<number> {
    const key = attemptsKey(id);
    const total = await this.redis.incr(key);
    // `INCR` numa chave nova não tem TTL: sem este EXPIRE o contador
    // ficaria para sempre no Redis (o `TTL` responde -1).
    if (total === 1) await this.redis.expire(key, ttl(ttlSeconds));
    return total;
  }

  async discard(id: string): Promise<void> {
    await this.redis.del([challengeKey(id), attemptsKey(id), ownerKey(id)]);
  }

  async findOwner(id: string): Promise<string | undefined> {
    const email = await this.redis.get(ownerKey(id));
    return email ?? undefined;
  }
}
