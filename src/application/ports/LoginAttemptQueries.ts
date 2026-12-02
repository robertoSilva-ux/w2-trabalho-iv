import type { LoginAttemptStatus } from '../../domain/LoginAttempt.js';
import type { Page } from './UserQueries.js';

/**
 * DTO de uma tentativa. `occurredAt` sai como ISO 8601 (texto), não como
 * `Date`: é uma resposta pronta para exibir, e o adaptador de leitura não
 * devolve entidade nenhuma.
 */
export interface LoginAttemptSummary {
  email: string;
  status: LoginAttemptStatus;
  occurredAt: string;
}

export interface ListLoginAttemptsFilter {
  email?: string;
  status?: LoginAttemptStatus;
  page: number;
  pageSize: number;
}

/**
 * HEXAGONAL + CQRS: porta de saída do lado da LEITURA do histórico.
 *
 * Espelho de `UserQueries`: fala a língua do negócio ("tentativas do
 * e-mail X que deram BLOCKED"), não a do banco. Com Prisma seria um
 * `findMany({ where, skip, take })` + `count`, sem montar entidade.
 */
export interface LoginAttemptQueries {
  list(filter: ListLoginAttemptsFilter): Promise<Page<LoginAttemptSummary>>;
}
