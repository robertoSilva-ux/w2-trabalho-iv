/**
 * HEXAGONAL: porta de saída para o hash de senha.
 *
 * O caso de uso precisa guardar a senha de forma irreversível e depois
 * compará-la no login — mas não precisa saber que existe bcrypt. Quem
 * importa `bcryptjs` é o adaptador (`adapters/crypto/BcryptPasswordHasher.ts`).
 *
 * Os métodos são assíncronos de propósito: bcrypt é caro (dezenas de ms)
 * e um adaptador futuro (argon2 nativo, serviço de KMS) também seria.
 */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}
