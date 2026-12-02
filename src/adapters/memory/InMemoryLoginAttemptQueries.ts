import type {
  ListLoginAttemptsFilter,
  LoginAttemptQueries,
  LoginAttemptSummary,
} from '../../application/ports/LoginAttemptQueries.js';
import type { Page } from '../../application/ports/UserQueries.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL + CQRS: adaptador de LEITURA do histórico.
 *
 * Devolve DTOs (com `occurredAt` em ISO 8601), filtra por e-mail e status
 * e pagina — sem montar entidade e sem tocar em regra de negócio. Ordem
 * cronológica crescente, que é a ordem em que a tentativa aconteceu.
 */
export class InMemoryLoginAttemptQueries implements LoginAttemptQueries {
  constructor(private readonly db: InMemoryDatabase) {}

  async list(filter: ListLoginAttemptsFilter): Promise<Page<LoginAttemptSummary>> {
    const matching = this.db.attempts
      .map((attempt, index) => ({ attempt, index }))
      .filter(({ attempt }) => {
        if (filter.email && attempt.email !== filter.email.toLowerCase()) return false;
        if (filter.status && attempt.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => a.attempt.occurredAt.getTime() - b.attempt.occurredAt.getTime() || a.index - b.index);

    const start = (filter.page - 1) * filter.pageSize;
    const items = matching.slice(start, start + filter.pageSize).map(({ attempt }) => ({
      email: attempt.email,
      status: attempt.status,
      occurredAt: attempt.occurredAt.toISOString(),
    }));

    return { items, total: matching.length, page: filter.page, pageSize: filter.pageSize };
  }
}
