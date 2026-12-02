import type { LoginAttempt } from '../../domain/LoginAttempt.js';
import type { LoginAttemptRepository } from '../../application/ports/LoginAttemptRepository.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/** HEXAGONAL: adaptador de ESCRITA do histórico — só acumula registros. */
export class InMemoryLoginAttemptRepository implements LoginAttemptRepository {
  constructor(private readonly db: InMemoryDatabase) {}

  async record(attempt: LoginAttempt): Promise<void> {
    this.db.attempts.push({ ...attempt });
  }
}
