import { ExpiredChallengeError, InvalidCodeError, TooManyAttemptsError } from './errors.js';

/**
 * O que o armazenamento guarda de um desafio de 2FA. O caso de uso lê
 * isto do Redis (ou da memória) e reidrata o objeto de domínio.
 */
export interface ChallengeRecord {
  id: string;
  name: string;
  email: string;
  code: string;
  expiresAt: Date;
}

/**
 * HEXAGONAL: regra de negócio do desafio de 2FA.
 *
 * Três regras que o cliente não pode ver separadas:
 *   - o código vale por 60 s (comparação com o relógio injetado);
 *   - o código só vale uma vez (garantido pelo consumo atômico na porta);
 *   - no máximo N tentativas por desafio.
 *
 * O domínio não sabe o que é Redis, TTL nem HTTP: recebe o número da
 * tentativa e o instante atual e decide. É por isso que o teste consegue
 * "esperar 60 segundos" adiantando um relógio falso.
 */
export class LoginChallenge {
  private constructor(private readonly record: ChallengeRecord) {}

  static restore(record: ChallengeRecord): LoginChallenge {
    return new LoginChallenge({ ...record, expiresAt: new Date(record.expiresAt) });
  }

  get id(): string {
    return this.record.id;
  }

  get name(): string {
    return this.record.name;
  }

  get email(): string {
    return this.record.email;
  }

  get expiresAt(): Date {
    return this.record.expiresAt;
  }

  /**
   * @param attempt número desta tentativa (1 = primeira), vindo do contador.
   * @param maxAttempts limite lido do `.env` validado.
   */
  verify(code: string, now: Date, attempt: number, maxAttempts: number): void {
    if (attempt > maxAttempts) {
      throw new TooManyAttemptsError();
    }
    if (now.getTime() >= this.record.expiresAt.getTime()) {
      throw new ExpiredChallengeError();
    }
    if (code !== this.record.code) {
      throw new InvalidCodeError();
    }
  }

  /** Segundos que ainda restam — usado para devolver o desafio com o TTL certo. */
  remainingSeconds(now: Date): number {
    return Math.max(1, Math.ceil((this.record.expiresAt.getTime() - now.getTime()) / 1000));
  }
}
