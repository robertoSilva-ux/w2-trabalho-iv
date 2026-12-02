import type { User } from '../../domain/User.js';
import type { LoginAttempt } from '../../domain/LoginAttempt.js';
import type { StoredChallenge } from '../../application/ports/LoginChallenges.js';

/**
 * HEXAGONAL + CQRS: o "banco" em memória, compartilhado pelos dois
 * adaptadores — `InMemoryUserRepository` (escrita) e `InMemoryUserQueries`
 * (leitura). É o equivalente, aqui, a um `PrismaClient` que os dois
 * adaptadores Prisma receberiam pelo construtor.
 *
 * CQRS separa os CAMINHOS de escrita e leitura no código; neste projeto
 * os dois continuam lendo e gravando o MESMO armazenamento.
 */
export class InMemoryDatabase {
  readonly users = new Map<string, User>();
  /** Desafios de 2FA (equivale a `2fa:challenge:<id>` no Redis). */
  readonly challenges = new Map<string, StoredChallenge>();
  /** E-mail dono do desafio (equivale a `2fa:owner:<id>` no Redis). */
  readonly challengeOwners = new Map<string, string>();
  /** Contador de tentativas por desafio (equivale a `2fa:attempts:<id>`). */
  readonly challengeAttempts = new Map<string, number>();
  /** Sessões (equivale a `session:<token>` no Redis), com expiração explícita. */
  readonly sessions = new Map<string, { name: string; email: string; expiresAt: Date }>();
  /** Histórico de tentativas de login — é o "banco" deste trabalho. */
  readonly attempts: LoginAttempt[] = [];
}
