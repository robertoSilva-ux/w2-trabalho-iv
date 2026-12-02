import { randomUUID } from 'node:crypto';
import type { IdGenerator } from '../../application/ports/IdGenerator.js';

/**
 * HEXAGONAL: adaptador secundário da aleatoriedade.
 * `randomUUID` (v4) usa a fonte criptográfica do sistema — `Math.random`
 * não serve para identificador que dá acesso a uma sessão.
 */
export class CryptoIdGenerator implements IdGenerator {
  next(): string {
    return randomUUID();
  }
}
