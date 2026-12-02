import type { Clock } from '../src/application/ports/Clock.js';
import type { EmailSender } from '../src/application/ports/EmailSender.js';
import type { IdGenerator } from '../src/application/ports/IdGenerator.js';
import type { PasswordHasher } from '../src/application/ports/PasswordHasher.js';
import { RegisterUser } from '../src/application/commands/RegisterUser.js';
import { VerifyUser } from '../src/application/commands/VerifyUser.js';
import { RequestLoginCode } from '../src/application/commands/RequestLoginCode.js';
import { VerifyLoginCode } from '../src/application/commands/VerifyLoginCode.js';
import { ListUsers } from '../src/application/queries/ListUsers.js';
import { GetCurrentUser } from '../src/application/queries/GetCurrentUser.js';
import { ListLoginAttempts } from '../src/application/queries/ListLoginAttempts.js';
import { InMemoryDatabase } from '../src/adapters/memory/InMemoryDatabase.js';
import { InMemoryUserRepository } from '../src/adapters/memory/InMemoryUserRepository.js';
import { InMemoryUserQueries } from '../src/adapters/memory/InMemoryUserQueries.js';
import { InMemoryLoginChallenges } from '../src/adapters/memory/InMemoryLoginChallenges.js';
import { InMemoryLoginAttemptRepository } from '../src/adapters/memory/InMemoryLoginAttemptRepository.js';
import { InMemoryLoginAttemptQueries } from '../src/adapters/memory/InMemoryLoginAttemptQueries.js';
import { InMemorySessionStore } from '../src/adapters/memory/InMemorySessionStore.js';
import { InMemorySessionQueries } from '../src/adapters/memory/InMemorySessionQueries.js';

/**
 * Dublês compartilhados pelos testes. Nenhum deles toca rede, Redis,
 * bcrypt de verdade ou o relógio real — é isso que mantém a suíte rápida
 * e determinística (o código "expira" sem esperar 60 segundos).
 */
export class FakeClock implements Clock {
  private current: Date;

  constructor(start = '2026-12-01T12:00:00.000Z') {
    this.current = new Date(start);
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export class FixedIds implements IdGenerator {
  private index = 0;
  private readonly ids: string[];

  constructor(ids?: string[]) {
    this.ids = ids ?? Array.from({ length: 20 }, (_, i) => `id-${i + 1}`);
  }

  next(): string {
    const id = this.ids[this.index];
    if (!id) throw new Error('FixedIds esgotado: crie mais ids no teste');
    this.index += 1;
    return id;
  }
}

/** Hash falso e reversível: permite afirmar que o repositório guarda o hash. */
export class FakeHasher implements PasswordHasher {
  async hash(plain: string): Promise<string> {
    return `hash(${plain})`;
  }

  async compare(plain: string, hash: string): Promise<boolean> {
    return hash === `hash(${plain})`;
  }
}

export class SpyNotifier implements EmailSender {
  verifications: { email: string; code: string }[] = [];
  logins: { email: string; name: string; code: string }[] = [];

  async sendVerificationCode(to: { name: string; email: string }, code: string): Promise<void> {
    this.verifications.push({ email: to.email, code });
  }

  async sendLoginCode(to: { name: string; email: string }, code: string): Promise<void> {
    this.logins.push({ email: to.email, name: to.name, code });
  }
}

export const FIXED_CODE = '123456';
export const PASSWORD = 'senha-forte';
export const TTL_SECONDS = 60;
export const MAX_ATTEMPTS = 5;
export const SESSION_TTL_SECONDS = 1800;

export function setup() {
  const db = new InMemoryDatabase();
  const users = new InMemoryUserRepository(db);
  const clock = new FakeClock();
  const challenges = new InMemoryLoginChallenges(db);
  const sessions = new InMemorySessionStore(db, clock);
  const sessionQueries = new InMemorySessionQueries(db, clock);
  const attempts = new InMemoryLoginAttemptRepository(db);
  const attemptQueries = new InMemoryLoginAttemptQueries(db);
  const notifier = new SpyNotifier();
  const hasher = new FakeHasher();
  const ids = new FixedIds();
  const codeGenerator = { generate: () => FIXED_CODE };

  return {
    db,
    notifier,
    hasher,
    clock,
    ids,
    challenges,
    sessions,
    sessionQueries,
    register: new RegisterUser(users, notifier, codeGenerator, hasher),
    verify: new VerifyUser(users),
    login: new RequestLoginCode(users, hasher, challenges, notifier, codeGenerator, ids, clock, TTL_SECONDS, attempts),
    verifyLogin: new VerifyLoginCode(challenges, sessions, ids, clock, {
      challengeTtlSeconds: TTL_SECONDS,
      maxAttempts: MAX_ATTEMPTS,
      sessionTtlSeconds: SESSION_TTL_SECONDS,
    }, attempts),
    list: new ListUsers(new InMemoryUserQueries(db)),
    listAttempts: new ListLoginAttempts(attemptQueries),
    getCurrentUser: new GetCurrentUser(sessionQueries),
  };
}

export type Setup = ReturnType<typeof setup>;

/** Cadastra e verifica um usuário: a partir daqui ele pode fazer login. */
export async function verifiedUser(env: Setup, email = 'ana@ifrs.edu.br'): Promise<void> {
  await env.register.execute({ name: 'Ana', email, password: PASSWORD });
  await env.verify.execute({ email, code: FIXED_CODE });
}
