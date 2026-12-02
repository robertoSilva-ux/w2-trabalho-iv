import 'dotenv/config';
import { z } from 'zod';
import { ConfigError, loadConfig } from './config.js';
import { createApp } from './app.js';
import type { EmailSender } from './application/ports/EmailSender.js';
import { RegisterUser } from './application/commands/RegisterUser.js';
import { VerifyUser } from './application/commands/VerifyUser.js';
import { RequestLoginCode } from './application/commands/RequestLoginCode.js';
import { VerifyLoginCode } from './application/commands/VerifyLoginCode.js';
import { ListUsers } from './application/queries/ListUsers.js';
import { GetCurrentUser } from './application/queries/GetCurrentUser.js';
import { ListLoginAttempts } from './application/queries/ListLoginAttempts.js';
import { InMemoryDatabase } from './adapters/memory/InMemoryDatabase.js';
import { InMemoryUserRepository } from './adapters/memory/InMemoryUserRepository.js';
import { InMemoryUserQueries } from './adapters/memory/InMemoryUserQueries.js';
import { InMemoryLoginAttemptRepository } from './adapters/memory/InMemoryLoginAttemptRepository.js';
import { InMemoryLoginAttemptQueries } from './adapters/memory/InMemoryLoginAttemptQueries.js';
import { RandomCodeGenerator } from './adapters/code/RandomCodeGenerator.js';
import { CryptoIdGenerator } from './adapters/id/CryptoIdGenerator.js';
import { SystemClock } from './adapters/time/SystemClock.js';
import { BcryptPasswordHasher } from './adapters/crypto/BcryptPasswordHasher.js';
import { ConsoleEmailSender } from './adapters/email/ConsoleEmailSender.js';
import { NodemailerEmailSender } from './adapters/email/NodemailerEmailSender.js';
import { createRedisClient } from './adapters/redis/redisClient.js';
import { RedisLoginChallenges } from './adapters/redis/RedisLoginChallenges.js';
import { RedisSessionStore } from './adapters/redis/RedisSessionStore.js';
import { RedisSessionQueries } from './adapters/redis/RedisSessionQueries.js';

/**
 * HEXAGONAL: COMPOSITION ROOT. É o único arquivo que:
 *   1. lê `process.env` (validado pelo Zod em `config.ts`);
 *   2. conhece os adaptadores concretos;
 *   3. instancia o cliente do Redis;
 *   4. conecta adaptadores -> portas -> casos de uso -> HTTP.
 *
 * Trocar `EMAIL_STRATEGY` no `.env` muda o comportamento da aplicação sem
 * alterar uma linha do domínio nem dos casos de uso. Trocar o Redis por
 * outro armazenamento seria: escrever outro adaptador de
 * `LoginChallenges`/`SessionStore` e mudar linhas deste arquivo.
 */

// Mensagens de validação do Zod em português (vale para toda a aplicação).
z.config(z.locales.pt());

function loadOrExit() {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

function createEmailSender(email: ReturnType<typeof loadConfig>['email']): EmailSender {
  if (email.strategy === 'nodemailer') {
    return new NodemailerEmailSender(email.smtp);
  }
  return new ConsoleEmailSender();
}

async function main(): Promise<void> {
  const config = loadOrExit();

  // Uma única conexão com o Redis, criada aqui e passada aos adaptadores.
  const redis = createRedisClient(config.redis.url);
  await redis.connect();

  // --- adaptadores secundários ---
  // CQRS: escrita e leitura têm portas e adaptadores próprios, mas
  // compartilham o mesmo armazenamento (aqui, o in-memory para usuários
  // e o Redis para desafio e sessão).
  const db = new InMemoryDatabase();
  const userRepository = new InMemoryUserRepository(db);
  const userQueries = new InMemoryUserQueries(db);
  const attemptRepository = new InMemoryLoginAttemptRepository(db);
  const attemptQueries = new InMemoryLoginAttemptQueries(db);
  const emailSender = createEmailSender(config.email);
  const codeGenerator = new RandomCodeGenerator();
  const passwordHasher = new BcryptPasswordHasher();
  const challenges = new RedisLoginChallenges(redis);
  const sessions = new RedisSessionStore(redis);
  const sessionQueries = new RedisSessionQueries(redis);
  const ids = new CryptoIdGenerator();
  const clock = new SystemClock();

  // --- commands (escrita) e queries (leitura): recebem só interfaces ---
  const registerUser = new RegisterUser(userRepository, emailSender, codeGenerator, passwordHasher);
  const verifyUser = new VerifyUser(userRepository);
  const login = new RequestLoginCode(
    userRepository,
    passwordHasher,
    challenges,
    emailSender,
    codeGenerator,
    ids,
    clock,
    config.twoFactor.ttlSeconds,
    attemptRepository,
  );
  const listUsers = new ListUsers(userQueries);
  const listAttempts = new ListLoginAttempts(attemptQueries);
  const getCurrentUser = new GetCurrentUser(sessionQueries);
  const verifyLogin = new VerifyLoginCode(challenges, sessions, ids, clock, {
    challengeTtlSeconds: config.twoFactor.ttlSeconds,
    maxAttempts: config.maxCodeAttempts,
    sessionTtlSeconds: config.session.ttlSeconds,
  }, attemptRepository);

  const app = createApp({ registerUser, verifyUser, listUsers, login, verifyLogin, getCurrentUser, listAttempts });

  const server = app.listen(config.port, () => {
    console.log(
      `Cadastro rodando em http://localhost:${config.port} ` +
        `(notificação: ${emailSender.constructor.name}, 2FA: ${config.twoFactor.ttlSeconds}s)`,
    );
  });

  const shutdown = (): void => {
    server.close();
    void redis.quit();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
