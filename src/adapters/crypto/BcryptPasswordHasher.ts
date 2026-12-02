import { compare, hash } from 'bcryptjs';
import type { PasswordHasher } from '../../application/ports/PasswordHasher.js';

/**
 * HEXAGONAL: adaptador secundário do hash de senha.
 *
 * É o único arquivo do projeto que importa `bcryptjs`. O custo (rounds)
 * entra pelo construtor — como o resto da configuração, quem escolhe é a
 * composition root.
 *
 * Custo 10 ≈ 60–100 ms por hash nesta máquina: lento o bastante para
 * atrapalhar força bruta, rápido o bastante para não travar o login.
 */
export class BcryptPasswordHasher implements PasswordHasher {
  constructor(private readonly rounds = 10) {}

  hash(plain: string): Promise<string> {
    return hash(plain, this.rounds);
  }

  compare(plain: string, hashed: string): Promise<boolean> {
    return compare(plain, hashed);
  }
}
