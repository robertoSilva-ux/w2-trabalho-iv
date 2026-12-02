import type { LoginAttempt } from '../../domain/LoginAttempt.js';

/**
 * HEXAGONAL + CQRS: porta de saída do lado da ESCRITA do histórico.
 *
 * Quem grava são os commands (`RequestLoginCode` e `VerifyLoginCode`).
 * Nenhuma query escreve aqui — e esta porta não tem método de leitura:
 * ler o histórico é papel de `LoginAttemptQueries`.
 */
export interface LoginAttemptRepository {
  record(attempt: LoginAttempt): Promise<void>;
}
