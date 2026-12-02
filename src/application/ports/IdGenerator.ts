/**
 * HEXAGONAL: porta de saída para ALEATORIEDADE.
 *
 * Serve para o `challengeId` do desafio de 2FA e para o token de sessão.
 * O caso de uso não escolhe como o identificador é gerado — só precisa de
 * um valor imprevisível. No teste, um gerador fixo torna as asserções
 * possíveis; em produção, `crypto.randomUUID()`.
 */
export interface IdGenerator {
  next(): string;
}
