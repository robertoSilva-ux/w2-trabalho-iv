import type { ChallengeRecord } from '../../domain/LoginChallenge.js';

/**
 * HEXAGONAL + CQRS: porta de saída do lado da ESCRITA para o desafio de
 * 2FA. O caso de uso sabe que o desafio é único, expira e tem contador de
 * tentativas; o Redis (ou a memória, no teste) fica atrás desta interface.
 *
 * Por que porta e não decorator (como o cache da Aula 10)? Porque o caso
 * de uso TOMA DECISÕES com base neste armazenamento: consumir só uma vez,
 * contar tentativas, invalidar no limite. É a mesma justificativa do
 * `Lock` da Aula 10 — não é transparência, é regra.
 */
export type StoredChallenge = ChallengeRecord;

export interface LoginChallenges {
  /** Grava o desafio com TTL. Também é usado para devolvê-lo após um código errado. */
  save(challenge: StoredChallenge, ttlSeconds: number): Promise<void>;
  /**
   * Consumo ATÔMICO: pega e apaga na mesma operação (`GETDEL`).
   * Devolve `undefined` se o desafio não existe, expirou ou já foi usado.
   */
  consume(id: string): Promise<StoredChallenge | undefined>;
  /**
   * Conta uma tentativa e devolve o total. O contador conta TENTATIVAS
   * (não só falhas) de propósito: assim duas requisições simultâneas
   * contam as duas, e a corrida não esconde tentativa de ninguém.
   * O TTL do contador acompanha o do desafio.
   */
  registerAttempt(id: string, ttlSeconds: number): Promise<number>;
  /** Invalida desafio e contador (bloqueio por excesso de tentativas). */
  discard(id: string): Promise<void>;
  /**
   * E-mail dono do desafio, guardado à parte com o mesmo TTL.
   *
   * Serve ao histórico: quando o desafio já expirou (ou o `GETDEL` levou),
   * o registro da tentativa ainda precisa saber de quem era. Para um
   * `challengeId` inventado não existe dono — e aí não há o que registrar.
   */
  findOwner(id: string): Promise<string | undefined>;
}
