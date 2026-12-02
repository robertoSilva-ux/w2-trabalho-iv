/**
 * HEXAGONAL: os status de uma tentativa de login são vocabulário do
 * NEGÓCIO, não do banco. Por isso moram no domínio e o adaptador HTTP
 * (Zod) se adapta a eles, nunca o contrário.
 *
 * `INVALID_CREDENTIALS` cobre de propósito e-mail inexistente, senha
 * errada E usuário não verificado: o histórico é interno, mas se ele
 * distinguisse os três, bastaria consultá-lo para descobrir quem tem
 * conta. A resposta HTTP já é a mesma nos três casos.
 */
export const LOGIN_ATTEMPT_STATUSES = [
  'INVALID_CREDENTIALS',
  'CODE_SENT',
  'INVALID_CODE',
  'EXPIRED',
  'BLOCKED',
  'SUCCESS',
] as const;

export type LoginAttemptStatus = (typeof LOGIN_ATTEMPT_STATUSES)[number];

export interface LoginAttempt {
  email: string;
  status: LoginAttemptStatus;
  occurredAt: Date;
}
