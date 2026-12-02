import type { ListLoginAttemptsFilter, LoginAttemptQueries, LoginAttemptSummary } from '../ports/LoginAttemptQueries.js';
import type { Page } from '../ports/UserQueries.js';

/**
 * HEXAGONAL + CQRS: QUERY do histórico de tentativas.
 *
 * Fina como `ListUsers`, e pelo mesmo motivo: é o ponto onde caberia uma
 * regra de leitura ("só o dono do e-mail vê o próprio histórico") sem
 * tocar no adaptador HTTP nem no armazenamento.
 */
export type ListLoginAttemptsInput = ListLoginAttemptsFilter;

export class ListLoginAttempts {
  constructor(private readonly queries: LoginAttemptQueries) {}

  async execute(input: ListLoginAttemptsInput): Promise<Page<LoginAttemptSummary>> {
    return this.queries.list(input);
  }
}
