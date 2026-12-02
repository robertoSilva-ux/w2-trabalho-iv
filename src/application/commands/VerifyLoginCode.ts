import { LoginChallenge } from '../../domain/LoginChallenge.js';
import type { LoginAttemptStatus } from '../../domain/LoginAttempt.js';
import { ChallengeNotFoundError, ExpiredChallengeError, InvalidCodeError, TooManyAttemptsError } from '../../domain/errors.js';
import type { Clock } from '../ports/Clock.js';
import type { IdGenerator } from '../ports/IdGenerator.js';
import type { LoginAttemptRepository } from '../ports/LoginAttemptRepository.js';
import type { LoginChallenges } from '../ports/LoginChallenges.js';
import type { SessionStore } from '../ports/SessionStore.js';

export interface VerifyLoginCodeInput {
  challengeId: string;
  code: string;
}

export interface VerifyLoginCodeOutput {
  token: string;
  expiresIn: number;
}

export interface VerifyLoginCodeOptions {
  /** TTL do desafio no Redis — o contador de tentativas usa o mesmo. */
  challengeTtlSeconds: number;
  maxAttempts: number;
  sessionTtlSeconds: number;
}

/**
 * HEXAGONAL + CQRS: COMMAND da segunda etapa do login.
 *
 * A ordem importa:
 *   1. conta a tentativa ANTES de consumir (o contador é a autoridade do
 *      bloqueio e precisa valer mesmo com requisições simultâneas);
 *   2. consome o desafio com `GETDEL` — atômico, uso único;
 *   3. o DOMÍNIO decide se o código vale (prazo + tentativas + igualdade);
 *   4. se o código estava errado e ainda há tentativas, o desafio volta
 *      com o TTL restante; se acertou, cria a sessão.
 *
 * Duas verificações simultâneas do mesmo código: só uma recebe o registro
 * no passo 2 — a outra cai em `ChallengeNotFoundError` e não cria sessão.
 * A concorrência real está em `scripts/concorrencia.ts`.
 */
export class VerifyLoginCode {
  constructor(
    private readonly challenges: LoginChallenges,
    private readonly sessions: SessionStore,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly options: VerifyLoginCodeOptions,
    private readonly attempts: LoginAttemptRepository,
  ) {}

  async execute(input: VerifyLoginCodeInput): Promise<VerifyLoginCodeOutput> {
    const { challengeTtlSeconds, maxAttempts, sessionTtlSeconds } = this.options;

    // Quem é o dono do desafio, para o histórico. Lido ANTES do consumo,
    // porque o GETDEL apaga o desafio e o Redis pode já tê-lo expirado.
    const owner = await this.challenges.findOwner(input.challengeId);

    const attempt = await this.challenges.registerAttempt(input.challengeId, challengeTtlSeconds);
    if (attempt > maxAttempts) {
      // 6ª tentativa: o desafio é invalidado e a resposta é 429. O limite
      // vem do `.env` validado; o domínio confere de novo em `verify`.
      await this.challenges.discard(input.challengeId);
      await this.record(owner, 'BLOCKED');
      throw new TooManyAttemptsError();
    }

    const stored = await this.challenges.consume(input.challengeId);
    if (!stored) {
      await this.record(owner, 'EXPIRED');
      throw new ChallengeNotFoundError();
    }

    const challenge = LoginChallenge.restore(stored);
    const now = this.clock.now();

    try {
      challenge.verify(input.code, now, attempt, maxAttempts);
    } catch (error) {
      if (error instanceof InvalidCodeError && attempt < maxAttempts) {
        // Código errado, mas ainda há tentativas: o desafio volta com o
        // TTL que sobrou (o GETDEL já o tinha apagado).
        await this.challenges.save({ ...stored, expiresAt: challenge.expiresAt }, challenge.remainingSeconds(now));
      }
      await this.record(stored.email, error instanceof ExpiredChallengeError ? 'EXPIRED' : 'INVALID_CODE');
      throw error;
    }

    const token = this.ids.next();
    // Sucesso: o desafio já foi consumido pelo GETDEL; apagar o contador
    // agora evita deixar uma chave órfã pelos 60 s restantes.
    await this.challenges.discard(input.challengeId);
    await this.sessions.create(token, { name: challenge.name, email: challenge.email }, sessionTtlSeconds);
    await this.record(stored.email, 'SUCCESS');

    return { token, expiresIn: sessionTtlSeconds };
  }

  /**
   * Grava no histórico. Só registros com e-mail identificado entram: um
   * `challengeId` inventado não tem dono, e encher o histórico com linhas
   * sem e-mail só atrapalharia a leitura.
   */
  private async record(email: string | undefined, status: LoginAttemptStatus): Promise<void> {
    if (!email) return;
    await this.attempts.record({ email, status, occurredAt: this.clock.now() });
  }
}
