/**
 * HEXAGONAL + CQRS: dados da sessão que ficam no Redis sob `session:<token>`.
 * É um DTO: `GET /me` devolve exatamente isto.
 */
export interface SessionData {
  name: string;
  email: string;
}

/**
 * Porta de saída do lado da ESCRITA para a sessão. Quem cria é o command
 * da segunda etapa (`VerifyLoginCode`); quem lê é uma porta de leitura
 * separada (`SessionQueries`), usada por `GET /me`.
 *
 * O token é gerado pelo caso de uso (porta `IdGenerator`), não pelo
 * armazenamento: assim ele é previsível no teste e o adaptador continua
 * sendo só "guarde este valor por N segundos".
 */
export interface SessionStore {
  create(token: string, data: SessionData, ttlSeconds: number): Promise<void>;
}
