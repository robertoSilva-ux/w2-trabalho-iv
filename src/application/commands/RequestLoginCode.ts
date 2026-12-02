import { InvalidCredentialsError } from '../../domain/errors.js';
import type { Clock } from '../ports/Clock.js';
import type { CodeGenerator } from '../ports/CodeGenerator.js';
import type { EmailSender } from '../ports/EmailSender.js';
import type { IdGenerator } from '../ports/IdGenerator.js';
import type { LoginAttemptRepository } from '../ports/LoginAttemptRepository.js';
import type { LoginChallenges } from '../ports/LoginChallenges.js';
import type { PasswordHasher } from '../ports/PasswordHasher.js';
import type { UserRepository } from '../ports/UserRepository.js';

/**
 * Hash de uma senha aleatória, só para gastar o mesmo tempo de bcrypt
 * quando o e-mail não existe. Sem isso, "e-mail inexistente" responderia
 * em ~1 ms e "senha errada" em ~80 ms — e o tempo denunciaria quais
 * e-mails têm conta.
 */
const DUMMY_PASSWORD_HASH = '$2b$10$SwFVTEYCeQheW5OAMeEJ.eYGF4igLZhL6L.D52H8/VCQmrbSmZnBu';

export interface RequestLoginCodeInput {
  email: string;
  password: string;
}

export interface RequestLoginCodeOutput {
  challengeId: string;
  expiresIn: number;
}

/**
 * HEXAGONAL + CQRS: COMMAND da primeira etapa do login.
 *
 * Ele NÃO devolve se o usuário existe: qualquer falha vira
 * `InvalidCredentialsError`. O desafio vai para o Redis com TTL e o
 * código sai pela porta de notificação — o caso de uso não sabe se isso
 * imprime no console ou manda e-mail.
 */
export class RequestLoginCode {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly challenges: LoginChallenges,
    private readonly notifier: EmailSender,
    private readonly codeGenerator: CodeGenerator,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly ttlSeconds: number,
    private readonly attempts: LoginAttemptRepository,
  ) {}

  async execute(input: RequestLoginCodeInput): Promise<RequestLoginCodeOutput> {
    const email = input.email.toLowerCase();
    const user = await this.users.findByEmail(email);

    // Compara SEMPRE — com o hash do usuário ou com o hash falso.
    const passwordOk = await this.hasher.compare(input.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk || !user.verified) {
      // CQRS: o detalhe que o cliente não recebe fica no histórico interno.
      // Não verificado também entra como INVALID_CREDENTIALS — o histórico
      // não pode ser a porta dos fundos da enumeração de usuários.
      await this.attempts.record({ email, status: 'INVALID_CREDENTIALS', occurredAt: this.clock.now() });
      throw new InvalidCredentialsError();
    }

    const code = this.codeGenerator.generate();
    const challengeId = this.ids.next();
    const expiresAt = new Date(this.clock.now().getTime() + this.ttlSeconds * 1000);

    await this.challenges.save(
      { id: challengeId, name: user.name, email: user.email, code, expiresAt },
      this.ttlSeconds,
    );
    await this.notifier.sendLoginCode({ name: user.name, email: user.email }, code);
    await this.attempts.record({ email: user.email, status: 'CODE_SENT', occurredAt: this.clock.now() });

    return { challengeId, expiresIn: this.ttlSeconds };
  }
}
