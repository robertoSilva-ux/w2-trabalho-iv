import type { LoginChallenges, StoredChallenge } from '../../application/ports/LoginChallenges.js';
import type { InMemoryDatabase } from './InMemoryDatabase.js';

/**
 * HEXAGONAL: adaptador em memória do armazenamento de desafios.
 *
 * Ele imita o Redis no que importa para os casos de uso:
 *   - `consume` é atômico (num processo só, remover do Map já é);
 *   - o contador é por desafio e independente do desafio.
 *
 * O que ele NÃO imita é o TTL: aqui a chave não some sozinha. Isso é
 * proposital — quem decide que o código expirou é o DOMÍNIO, olhando o
 * `expiresAt` no relógio injetado. No Redis o TTL é só a segunda barreira.
 */
export class InMemoryLoginChallenges implements LoginChallenges {
  constructor(private readonly db: InMemoryDatabase) {}

  async save(challenge: StoredChallenge, _ttlSeconds: number): Promise<void> {
    this.db.challenges.set(challenge.id, { ...challenge });
    this.db.challengeOwners.set(challenge.id, challenge.email);
  }

  async consume(id: string): Promise<StoredChallenge | undefined> {
    const found = this.db.challenges.get(id);
    this.db.challenges.delete(id);
    return found;
  }

  async registerAttempt(id: string, _ttlSeconds: number): Promise<number> {
    const total = (this.db.challengeAttempts.get(id) ?? 0) + 1;
    this.db.challengeAttempts.set(id, total);
    return total;
  }

  async discard(id: string): Promise<void> {
    this.db.challenges.delete(id);
    this.db.challengeAttempts.delete(id);
    this.db.challengeOwners.delete(id);
  }

  async findOwner(id: string): Promise<string | undefined> {
    return this.db.challengeOwners.get(id);
  }
}
