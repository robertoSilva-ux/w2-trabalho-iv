/**
 * HEXAGONAL: erros de domínio. São classes comuns de JavaScript — nada de
 * status HTTP aqui. Quem decide que `EmailAlreadyRegisteredError` vira
 * 409 é o adaptador HTTP (`adapters/http/errorHandler.ts`).
 */
export class InvalidUserDataError extends Error {}

export class EmailAlreadyRegisteredError extends Error {
  constructor(email: string) {
    super(`O e-mail "${email}" já está cadastrado`);
  }
}

export class UserNotFoundError extends Error {
  constructor(email: string) {
    super(`Usuário "${email}" não encontrado`);
  }
}

export class InvalidVerificationCodeError extends Error {
  constructor() {
    super('Código de verificação inválido');
  }
}

export class UserAlreadyVerifiedError extends Error {
  constructor() {
    super('Usuário já verificado');
  }
}

/**
 * Erro único para TODAS as falhas da primeira etapa do login: e-mail
 * inexistente, senha errada e usuário ainda não verificado.
 *
 * Uma mensagem só (e um tempo de resposta parecido) evita *user
 * enumeration*: quem tenta descobrir quem tem conta não distingue os
 * casos. O detalhe fica no histórico interno (`LoginAttempt`), não na
 * resposta.
 */
export class InvalidCredentialsError extends Error {
  constructor() {
    super('E-mail ou senha inválidos');
  }
}

/**
 * Base das três falhas da segunda etapa que o cliente NÃO deve distinguir:
 * desafio inexistente, expirado ou código errado. Mesma mensagem, mesmo
 * 401 — quem precisa do detalhe é o histórico interno.
 */
export class InvalidChallengeError extends Error {
  constructor(message = 'Código inválido ou expirado') {
    super(message);
  }
}

export class ChallengeNotFoundError extends InvalidChallengeError {}

export class ExpiredChallengeError extends InvalidChallengeError {}

export class InvalidCodeError extends InvalidChallengeError {}

/** 6ª tentativa num desafio: o desafio é invalidado e a resposta é 429. */
export class TooManyAttemptsError extends Error {
  constructor() {
    super('Muitas tentativas. Solicite um novo código de acesso');
  }
}
