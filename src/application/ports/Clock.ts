/**
 * HEXAGONAL: porta de saída para o TEMPO.
 *
 * Sem ela, "o código expira em 60 segundos" só seria testável esperando
 * 60 segundos de verdade. Com ela, o teste avança um relógio falso em um
 * milissegundo e o caso de uso não percebe a diferença.
 *
 * O TTL do Redis é uma segunda barreira (a chave some sozinha), mas a
 * REGRA é do domínio — e é ela que roda no teste.
 */
export interface Clock {
  now(): Date;
}
