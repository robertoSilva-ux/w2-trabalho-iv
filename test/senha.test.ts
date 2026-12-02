import { test } from 'node:test';
import assert from 'node:assert/strict';
import { User } from '../src/domain/User.js';
import { InvalidUserDataError } from '../src/domain/errors.js';
import { BcryptPasswordHasher } from '../src/adapters/crypto/BcryptPasswordHasher.js';

/**
 * A política de senha tem duas barreiras: o Zod no adaptador (formato) e o
 * domínio (regra de negócio). Estes testes cobrem a segunda — sem HTTP.
 */
const base = { name: 'Ana', email: 'ana@ifrs.edu.br', verificationCode: '123456' };

test('domínio: recusa senha com menos de 8 caracteres', () => {
  assert.throws(
    () => User.create({ ...base, password: '1234567', passwordHash: 'hash' }),
    (error: unknown) => error instanceof InvalidUserDataError && /8 caracteres/.test(error.message),
  );
});

test('domínio: aceita exatamente 8 caracteres', () => {
  const user = User.create({ ...base, password: '12345678', passwordHash: 'hash' });
  assert.equal(user.passwordHash, 'hash');
});

test('domínio: exige hash — o caso de uso não pode guardar senha em claro', () => {
  assert.throws(
    () => User.create({ ...base, password: '12345678', passwordHash: '' }),
    InvalidUserDataError,
  );
});

test('bcrypt: o hash não é a senha, muda a cada chamada e compara certo', async () => {
  const hasher = new BcryptPasswordHasher(4); // custo baixo só para o teste ser rápido
  const a = await hasher.hash('senha-forte');
  const b = await hasher.hash('senha-forte');

  assert.notEqual(a, 'senha-forte');
  assert.notEqual(a, b); // salt aleatório
  assert.equal(await hasher.compare('senha-forte', a), true);
  assert.equal(await hasher.compare('senha-errada', a), false);
});
