import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RegisterUser } from '../src/application/commands/RegisterUser.js';
import { VerifyUser } from '../src/application/commands/VerifyUser.js';
import type { EmailSender } from '../src/application/ports/EmailSender.js';
import type { PasswordHasher } from '../src/application/ports/PasswordHasher.js';
import { ListUsers } from '../src/application/queries/ListUsers.js';
import { InMemoryDatabase } from '../src/adapters/memory/InMemoryDatabase.js';
import { InMemoryUserRepository } from '../src/adapters/memory/InMemoryUserRepository.js';
import { InMemoryUserQueries } from '../src/adapters/memory/InMemoryUserQueries.js';
import { EmailAlreadyRegisteredError, InvalidVerificationCodeError } from '../src/domain/errors.js';

// Dublês das portas: sem SMTP, sem bcrypt, sem aleatoriedade, sem HTTP.
const fixedCode = { generate: () => '123456' };

class SpyEmailSender implements EmailSender {
  sent: { email: string; code: string }[] = [];
  async sendVerificationCode(to: { email: string }, code: string): Promise<void> {
    this.sent.push({ email: to.email, code });
  }
  async sendLoginCode(): Promise<void> {
    throw new Error('este teste não cobre login');
  }
}

// Hash falso e reversível de propósito: o teste consegue afirmar que o
// repositório guarda o HASH e nunca a senha em claro.
class FakePasswordHasher implements PasswordHasher {
  hashed: string[] = [];
  async hash(plain: string): Promise<string> {
    const value = `hash(${plain})`;
    this.hashed.push(value);
    return value;
  }
  async compare(plain: string, hash: string): Promise<boolean> {
    return hash === `hash(${plain})`;
  }
}

const PASSWORD = 'senha-forte';

function setup() {
  const db = new InMemoryDatabase();
  const users = new InMemoryUserRepository(db);
  const email = new SpyEmailSender();
  const hasher = new FakePasswordHasher();
  return {
    db,
    email,
    hasher,
    register: new RegisterUser(users, email, fixedCode, hasher),
    verify: new VerifyUser(users),
    list: new ListUsers(new InMemoryUserQueries(db)),
  };
}

test('cadastro envia o código por e-mail e o usuário começa não verificado', async () => {
  const { register, email } = setup();
  const user = await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });

  assert.equal(user.verified, false);
  assert.deepEqual(email.sent, [{ email: 'ana@ifrs.edu.br', code: '123456' }]);
});

test('não permite cadastrar o mesmo e-mail duas vezes', async () => {
  const { register } = setup();
  await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });

  await assert.rejects(
    register.execute({ name: 'Ana 2', email: 'ANA@ifrs.edu.br', password: PASSWORD }),
    EmailAlreadyRegisteredError,
  );
});

test('verifica com o código correto e rejeita o incorreto', async () => {
  const { register, verify } = setup();
  await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });

  await assert.rejects(verify.execute({ email: 'ana@ifrs.edu.br', code: '000000' }), InvalidVerificationCodeError);
  const result = await verify.execute({ email: 'ana@ifrs.edu.br', code: '123456' });
  assert.equal(result.verified, true);
});

// --- senha: o hash é o que fica, a senha em claro não sobrevive ---

test('o repositório guarda o hash, nunca a senha em claro', async () => {
  const { register, db, hasher } = setup();
  await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });

  const saved = db.users.get('ana@ifrs.edu.br');
  assert.ok(saved);
  assert.equal(saved.passwordHash, `hash(${PASSWORD})`);
  assert.equal(saved.passwordHash.includes(PASSWORD), true); // hash falso: só para provar que foi ele que ficou
  assert.deepEqual(hasher.hashed, [`hash(${PASSWORD})`]);
});

test('a resposta do cadastro não devolve senha nem hash', async () => {
  const { register } = setup();
  const user = await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });

  assert.deepEqual(Object.keys(user).sort(), ['email', 'name', 'verified']);
  assert.equal(JSON.stringify(user).includes(PASSWORD), false);
});

// --- CQRS: o que os commands gravam, a query enxerga (mesmo armazenamento) ---

test('query lista em ordem alfabética, com filtro por verificação', async () => {
  const { register, verify, list } = setup();
  await register.execute({ name: 'Bruno', email: 'bruno@ifrs.edu.br', password: PASSWORD });
  await register.execute({ name: 'Ana', email: 'ana@ifrs.edu.br', password: PASSWORD });
  await verify.execute({ email: 'bruno@ifrs.edu.br', code: '123456' });

  const all = await list.execute({ page: 1, pageSize: 10 });
  assert.deepEqual(all.items.map((u) => u.name), ['Ana', 'Bruno']);
  assert.equal(all.total, 2);

  const verified = await list.execute({ verified: true, page: 1, pageSize: 10 });
  assert.deepEqual(verified.items, [{ name: 'Bruno', email: 'bruno@ifrs.edu.br', verified: true }]);
});

test('query pagina o resultado e informa o total', async () => {
  const { register, list } = setup();
  for (const name of ['Ana', 'Bia', 'Caio', 'Duda', 'Edu']) {
    await register.execute({ name, email: `${name.toLowerCase()}@ifrs.edu.br`, password: PASSWORD });
  }

  const page2 = await list.execute({ page: 2, pageSize: 2 });
  assert.deepEqual(page2.items.map((u) => u.name), ['Caio', 'Duda']);
  assert.equal(page2.total, 5);
});
