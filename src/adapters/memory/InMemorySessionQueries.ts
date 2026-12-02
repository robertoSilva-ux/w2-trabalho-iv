import type { SessionQueries } from '../../application/ports/SessionQueries.js';
import type { SessionData } from '../../application/ports/SessionStore.js';
import type { Clock } from '../../application/ports/Clock.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL: adaptador de LEITURA da sessão em memória.
 *
 * A expiração é conferida contra o `Clock` injetado (no Redis ela é do
 * TTL) e a entrada vencida é removida na leitura — o equivalente ao que
 * o Redis já faz sozinho.
 */
export class InMemorySessionQueries implements SessionQueries {
  constructor(
    private readonly db: InMemoryDatabase,
    private readonly clock: Clock,
  ) {}

  async find(token: string): Promise<SessionData | undefined> {
    const entry = this.db.sessions.get(token);
    if (!entry) return undefined;
    if (entry.expiresAt.getTime() <= this.clock.now().getTime()) {
      this.db.sessions.delete(token);
      return undefined;
    }
    return { name: entry.name, email: entry.email };
  }
}
