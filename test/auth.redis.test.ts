import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ChallengeNotFoundError } from '../src/domain/errors.js';
import { RequestLoginCode } from '../src/application/commands/RequestLoginCode.js';
import { VerifyLoginCode } from '../src/application/commands/VerifyLoginCode.js';
import { RegisterUser } from '../src/application/commands/RegisterUser.js';
import { VerifyUser } from '../src/application/commands/VerifyUser.js';
import { InMemoryDatabase } from '../src/adapters/memory/InMemoryDatabase.js';
import { InMemoryUserRepository } from '../src/adapters/memory/InMemoryUserRepository.js';
import { InMemoryLoginAttemptRepository } from '../src/adapters/memory/InMemoryLoginAttemptRepository.js';
import { RedisLoginChallenges } from '../src/adapters/redis/RedisLoginChallenges.js';
import { RedisSessionStore } from '../src/adapters/redis/RedisSessionStore.js';
import { RedisSessionQueries } from '../src/adapters/redis/RedisSessionQueries.js';
import { createRedisClient, type RedisConnection } from '../src/adapters/redis/redisClient.js';
import { FakeClock, FakeHasher, FixedIds, SpyNotifier, FIXED_CODE, PASSWORD, TTL_SECONDS } from './helpers.js';

/**
 * Integração com Redis DE VERDADE — por isso é opt-in: sem `REDIS_TEST_URL`
 * o arquivo inteiro é pulado, e `npm test` continua rodando sem
 * infraestrutura. Use uma database separada (ex.: ...:6379/15): o teste
 * limpa o banco em que se conecta.
 *
 *   REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis
 */
const url = process.env.REDIS_TEST_URL;
const skip = url ? false : 'defina REDIS_TEST_URL=redis://localhost:6379/15';

let redis: RedisConnection;
let db: InMemoryDatabase;
let login: RequestLoginCode;
let verifyLogin: VerifyLoginCode;
let sessions: RedisSessionQueries;

async function wire(): Promise<void> {
  db = new InMemoryDatabase();
  const users = new InMemoryUserRepository(db);
  const challenges = new RedisLoginChallenges(redis);
  const sessionStore = new RedisSessionStore(redis);
  sessions = new RedisSessionQueries(redis);
  const notifier = new SpyNotifier();
  const hasher = new FakeHasher();
  const clock = new FakeClock();
  const ids = new FixedIds(['challenge-1', 'token-1', 'token-2']);
  const codeGenerator = { generate: () => FIXED_CODE };
  const attempts = new InMemoryLoginAttemptRepository(db);

  login = new RequestLoginCode(users, hasher, challenges, notifier, codeGenerator, ids, clock, TTL_SECONDS, attempts);
  verifyLogin = new VerifyLoginCode(
    challenges,
    sessionStore,
    ids,
    clock,
    { challengeTtlSeconds: TTL_SECONDS, maxAttempts: 5, sessionTtlSeconds: 1800 },
    attempts,
  );

  // Uma usuária verificada, para o login ter em quem autenticar.
  const register = new RegisterUser(users, notifier, codeGenerator, hasher);
  const verifyUser = new VerifyUser(users);
  await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });
  await verifyUser.execute({ email: 'ana@ifrs.edu.br', code: FIXED_CODE });
}

before(async () => {
  if (!url) return;
  redis = createRedisClient(url);
  await redis.connect();
});

after(async () => {
  if (redis?.isOpen) await redis.quit();
});

beforeEach(async () => {
  if (!url) return;
  await redis.flushDb();
  await wire();
});

test('duas verificações simultâneas do mesmo código: só uma cria sessão', { skip }, async () => {
  const { challengeId } = await login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });

  const resultados = await Promise.allSettled([
    verifyLogin.execute({ challengeId, code: FIXED_CODE }),
    verifyLogin.execute({ challengeId, code: FIXED_CODE }),
  ]);

  const vencedoras = resultados.filter((r) => r.status === 'fulfilled');
  const perdedoras = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

  assert.equal(vencedoras.length, 1, 'exatamente uma verificação recebe o token');
  assert.equal(perdedoras.length, 1, 'a outra recebe erro');
  assert.ok(perdedoras[0]?.reason instanceof ChallengeNotFoundError);

  const token = (vencedoras[0] as PromiseFulfilledResult<{ token: string }>).value.token;
  assert.deepEqual(await sessions.find(token), { name: 'Ana', email: 'ana@ifrs.edu.br' });
  assert.equal(await redis.exists(`2fa:challenge:${challengeId}`), 0, 'desafio consumido');
  assert.equal(await redis.exists(`2fa:attempts:${challengeId}`), 0, 'contador apagado');
});

test('o desafio expira pelo TTL do Redis sem ninguém apagar', { skip }, async () => {
  const challenges = new RedisLoginChallenges(redis);
  await challenges.save(
    { id: 'expira', name: 'Ana', email: 'ana@ifrs.edu.br', code: FIXED_CODE, expiresAt: new Date(Date.now() + 1_500) },
    1,
  );
  assert.equal(await redis.ttl('2fa:challenge:expira'), 1);

  await new Promise((resolve) => setTimeout(resolve, 1_400));
  assert.equal(await challenges.consume('expira'), undefined);
});

test('a sessão também expira pelo TTL do Redis', { skip }, async () => {
  const store = new RedisSessionStore(redis);
  await store.create('token-curto', { name: 'Ana', email: 'ana@ifrs.edu.br' }, 1);

  assert.deepEqual(await sessions.find('token-curto'), { name: 'Ana', email: 'ana@ifrs.edu.br' });
  await new Promise((resolve) => setTimeout(resolve, 1_400));
  assert.equal(await sessions.find('token-curto'), undefined);
});

test('o contador de tentativas nasce com o mesmo TTL do desafio', { skip }, async () => {
  const challenges = new RedisLoginChallenges(redis);
  const { challengeId } = await login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });

  assert.equal(await challenges.registerAttempt(challengeId, TTL_SECONDS), 1);
  const ttl = await redis.ttl(`2fa:attempts:${challengeId}`);
  assert.ok(ttl > 0 && ttl <= TTL_SECONDS, `TTL do contador deveria ser ~60, veio ${ttl}`);
});
