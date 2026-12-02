import type { SessionData, SessionStore } from '../../application/ports/SessionStore.js';
import type { Clock } from '../../application/ports/Clock.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL: adaptador em memória da sessão.
 *
 * No Redis a expiração é do TTL; aqui ela precisa ser explícita, e é por
 * isso que o adaptador recebe o `Clock` — o teste de sessão expirada usa
 * o mesmo relógio falso dos casos de uso.
 */
export class InMemorySessionStore implements SessionStore {
  constructor(
    private readonly db: InMemoryDatabase,
    private readonly clock: Clock,
  ) {}

  async create(token: string, data: SessionData, ttlSeconds: number): Promise<void> {
    const expiresAt = new Date(this.clock.now().getTime() + ttlSeconds * 1000);
    this.db.sessions.set(token, { ...data, expiresAt });
  }
}
