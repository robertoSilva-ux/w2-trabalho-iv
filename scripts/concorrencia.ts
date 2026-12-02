/**
 * Demonstração da condição de corrida, contra o Redis de verdade.
 *
 *   npm run redis:up                      # docker compose up -d
 *   npm run concorrencia                  # este script
 *   npm run redis:monitor                 # noutro terminal: veja INCR/GETDEL ao vivo
 *
 * Usa a database 9 por padrão (`.../9`) e limpa SÓ ela — não mexe no
 * desenvolvimento. A saída é a da gravação: um token, um erro.
 */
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
import { createRedisClient } from '../src/adapters/redis/redisClient.js';
import { FakeClock, FakeHasher, FixedIds, SpyNotifier } from '../test/helpers.js';

const URL = process.env.REDIS_URL ?? 'redis://localhost:6379/9';
const CODE = '123456';
const EMAIL = 'ana@ifrs.edu.br';

const redis = createRedisClient(URL);
await redis.connect();
await redis.flushDb();

const db = new InMemoryDatabase();
const users = new InMemoryUserRepository(db);
const challenges = new RedisLoginChallenges(redis);
const sessions = new RedisSessionStore(redis);
const sessionQueries = new RedisSessionQueries(redis);
const notifier = new SpyNotifier();
const hasher = new FakeHasher();
const clock = new FakeClock();
const ids = new FixedIds(['challenge-1', 'token-1', 'token-2']);
const codeGenerator = { generate: () => CODE };
const attempts = new InMemoryLoginAttemptRepository(db);

const register = new RegisterUser(users, notifier, codeGenerator, hasher);
const verifyUser = new VerifyUser(users);
const login = new RequestLoginCode(users, hasher, challenges, notifier, codeGenerator, ids, clock, 60, attempts);
const verifyLogin = new VerifyLoginCode(
  challenges,
  sessions,
  ids,
  clock,
  { challengeTtlSeconds: 60, maxAttempts: 5, sessionTtlSeconds: 1800 },
  attempts,
);

await register.execute({ name: 'Ana', email: EMAIL, password: 'senha-forte' });
await verifyUser.execute({ email: EMAIL, code: CODE });

const { challengeId } = await login.execute({ email: EMAIL, password: 'senha-forte' });
console.log(`Desafio criado: ${challengeId}`);
console.log('Disparando DUAS verificações simultâneas com o mesmo código…\n');

const resultados = await Promise.allSettled([
  verifyLogin.execute({ challengeId, code: CODE }),
  verifyLogin.execute({ challengeId, code: CODE }),
]);

resultados.forEach((resultado, indice) => {
  if (resultado.status === 'fulfilled') {
    console.log(`  [${indice + 1}] SUCESSO  token=${resultado.value.token} expiresIn=${resultado.value.expiresIn}`);
  } else {
    const motivo = resultado.reason instanceof ChallengeNotFoundError ? 'código/desafio já consumido (401)' : String(resultado.reason);
    console.log(`  [${indice + 1}] RECUSADO ${motivo}`);
  }
});

const vencedoras = resultados.filter((r) => r.status === 'fulfilled').length;
const vencedor = resultados.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ token: string }>;
console.log(`\nResultado: ${vencedoras} de 2 verificações receberam token.`);
if (vencedor) console.log('Sessão no Redis:', JSON.stringify(await sessionQueries.find(vencedor.value.token)));
const restantes = await redis.keys('*');
console.log('Chaves restantes:', restantes.length > 0 ? restantes.join(', ') : '(nenhuma)');

await redis.quit();
process.exit(vencedoras === 1 ? 0 : 1);
