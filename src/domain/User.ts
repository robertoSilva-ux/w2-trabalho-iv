import {
  InvalidUserDataError,
  InvalidVerificationCodeError,
  UserAlreadyVerifiedError,
} from './errors.js';

/**
 * HEXAGONAL: domínio (núcleo). A entidade `User` conhece as próprias
 * regras — o que é um cadastro válido e quando um código de verificação
 * pode ser aceito — sem importar Express, Nodemailer nem nenhum banco.
 *
 * Repare que o domínio NÃO gera o código nem envia o e-mail: ele só
 * recebe o código pronto e sabe conferi-lo. Gerar e enviar são
 * necessidades do caso de uso, atendidas por portas de saída.
 *
 * A senha segue a mesma ideia: o caso de uso calcula o hash pela porta
 * `PasswordHasher` e entrega o resultado; o domínio confere a POLÍTICA
 * (tamanho mínimo) e guarda apenas o hash — a senha em claro nunca é
 * armazenada em lugar nenhum.
 */
export const MIN_PASSWORD_LENGTH = 8;

export interface CreateUserParams {
  name: string;
  email: string;
  /** Senha em claro. Só existe durante o cadastro: o domínio valida e descarta. */
  password: string;
  /** Resultado de `PasswordHasher.hash`, calculado antes de criar a entidade. */
  passwordHash: string;
  verificationCode: string;
}

export class User {
  private constructor(
    readonly name: string,
    readonly email: string,
    private readonly _passwordHash: string,
    private verificationCode: string | null,
    private _verified: boolean,
  ) {}

  static create({ name, email, password, passwordHash, verificationCode }: CreateUserParams): User {
    if (name.trim().length < 2) {
      throw new InvalidUserDataError('O nome deve ter pelo menos 2 caracteres');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new InvalidUserDataError('E-mail inválido');
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new InvalidUserDataError(`A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres`);
    }
    if (passwordHash.length === 0) {
      throw new InvalidUserDataError('Senha sem hash: o caso de uso deve calcular o hash antes de criar o usuário');
    }
    return new User(name.trim(), email.toLowerCase(), passwordHash, verificationCode, false);
  }

  get verified(): boolean {
    return this._verified;
  }

  /**
   * O hash é a única forma de senha que sobrevive ao cadastro. O caso de
   * login o recebe para comparar pela porta `PasswordHasher`; nenhuma
   * resposta HTTP o devolve.
   */
  get passwordHash(): string {
    return this._passwordHash;
  }

  verify(code: string): void {
    if (this._verified) {
      throw new UserAlreadyVerifiedError();
    }
    if (code !== this.verificationCode) {
      throw new InvalidVerificationCodeError();
    }
    this._verified = true;
    this.verificationCode = null; // código de uso único
  }
}
