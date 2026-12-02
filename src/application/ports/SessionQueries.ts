import type { SessionData } from './SessionStore.js';

/**
 * HEXAGONAL + CQRS: porta de saída do lado da LEITURA para a sessão.
 *
 * Separada de `SessionStore` (escrita) de propósito: `GET /me` é uma
 * query — não cria sessão, não aplica regra, não carrega entidade. Se um
 * dia a sessão passar a vir de outra fonte (token assinado, banco), só
 * este adaptador muda.
 *
 * `undefined` significa "não há sessão válida" (token inexistente ou
 * expirado). Quem traduz isso em 401 é o adaptador HTTP.
 */
export interface SessionQueries {
  find(token: string): Promise<SessionData | undefined>;
}
