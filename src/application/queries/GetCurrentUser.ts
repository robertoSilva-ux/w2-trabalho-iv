import type { SessionQueries } from '../ports/SessionQueries.js';
import type { SessionData } from '../ports/SessionStore.js';

export interface GetCurrentUserInput {
  token: string;
}

/**
 * HEXAGONAL + CQRS: QUERY. Não altera estado, não monta entidade e não
 * passa pelo domínio — devolve o DTO que a porta de leitura entregou.
 *
 * Ela existe (mesmo sendo fina) pelo mesmo motivo de `ListUsers`: é o
 * lugar onde caberia uma regra de autorização ("esta sessão pode ver este
 * recurso?") sem contaminar o adaptador HTTP.
 */
export class GetCurrentUser {
  constructor(private readonly sessions: SessionQueries) {}

  execute(input: GetCurrentUserInput): Promise<SessionData | undefined> {
    return this.sessions.find(input.token);
  }
}
