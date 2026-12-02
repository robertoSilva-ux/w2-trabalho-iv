import { createClient } from 'redis';

/**
 * HEXAGONAL: fábrica do cliente Redis.
 *
 * Ela é chamada UMA vez, pela composition root. Nenhum caso de uso nem
 * domínio importa `redis` — só os adaptadores recebem a conexão pronta.
 *
 * O listener de `error` é obrigatório: sem ele, uma queda do Redis vira
 * `unhandled 'error' event` e derruba o processo em vez de virar um 503.
 */
export function createRedisClient(url: string) {
  const client = createClient({ url });
  client.on('error', (error: Error) => console.error('[redis]', error.message));
  return client;
}

/** Tipo da conexão que os adaptadores Redis recebem por construtor. */
export type RedisConnection = ReturnType<typeof createRedisClient>;
