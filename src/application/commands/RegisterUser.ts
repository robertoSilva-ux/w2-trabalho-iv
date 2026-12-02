import { User } from '../../domain/User.js';
import { EmailAlreadyRegisteredError } from '../../domain/errors.js';
import type { CodeGenerator } from '../ports/CodeGenerator.js';
import type { EmailSender } from '../ports/EmailSender.js';
import type { PasswordHasher } from '../ports/PasswordHasher.js';
import type { UserRepository } from '../ports/UserRepository.js';

/**
 * HEXAGONAL: o contrato de entrada do caso de uso. Ele é definido AQUI,
 * dentro do hexágono, em TypeScript puro — sem Zod. Quem tem que se
 * adaptar a ele é o adaptador HTTP (`adapters/http/schemas.ts`).
 *
 * A senha entra em claro porque é isso que o cliente envia; ela é
 * hasheada aqui e não é guardada nem devolvida.
 */
export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
}

/**
 * HEXAGONAL + CQRS: COMMAND (caso de uso de escrita). Orquestra o cadastro:
 * gera o código, calcula o hash da senha, cria a entidade, envia o e-mail
 * e salva — tudo por meio de interfaces.
 */
export class RegisterUser {
  constructor(
    private readonly users: UserRepository,
    private readonly emailSender: EmailSender,
    private readonly codeGenerator: CodeGenerator,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async execute(input: RegisterUserInput): Promise<{ name: string; email: string; verified: boolean }> {
    const code = this.codeGenerator.generate();

    // Hash ANTES de qualquer validação de negócio? Não: o domínio ainda
    // pode recusar o cadastro (senha curta, nome, e-mail). O hash é
    // calculado aqui só porque é assíncrono e não pertence ao domínio.
    const passwordHash = await this.passwordHasher.hash(input.password);

    // dominio - regra de negocio (inclui a politica de senha)
    const user = User.create({
      name: input.name,
      email: input.email,
      password: input.password,
      passwordHash,
      verificationCode: code,
    });

    // operacao do use case
    if (await this.users.findByEmail(user.email)) {
      throw new EmailAlreadyRegisteredError(user.email);
    }

    // Envia ANTES de salvar: se o envio falhar, nada é persistido e o
    // usuário pode simplesmente tentar se cadastrar de novo.
    await this.emailSender.sendVerificationCode(user, code);
    await this.users.save(user);

    // A resposta é montada campo a campo: nem `password` nem o hash do
    // usuário têm como vazar por aqui.
    return { name: user.name, email: user.email, verified: user.verified };
  }
}
