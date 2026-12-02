import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_CODE, PASSWORD, TTL_SECONDS, setup, verifiedUser } from './helpers.js';
import { InvalidCredentialsError } from '../src/domain/errors.js';

async function falhaDe(promise: Promise<unknown>): Promise<InvalidCredentialsError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof InvalidCredentialsError, `esperava InvalidCredentialsError, veio ${error}`);
    return error;
  }
  assert.fail('o login deveria ter falhado');
}

test('T1 — login com credenciais corretas envia o código e devolve challengeId', async () => {
  const env = setup();
  await verifiedUser(env);

  const output = await env.login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });

  assert.deepEqual(output, { challengeId: 'id-1', expiresIn: TTL_SECONDS });
  assert.deepEqual(env.notifier.logins, [{ email: 'ana@ifrs.edu.br', name: 'Ana', code: FIXED_CODE }]);

  const desafio = env.db.challenges.get('id-1');
  assert.ok(desafio, 'o desafio deveria estar guardado');
  assert.equal(desafio.code, FIXED_CODE);
  // Relógio falso: 12:00:00 + 60 s, sem esperar um segundo sequer.
  assert.equal(desafio.expiresAt.toISOString(), '2026-12-01T12:01:00.000Z');
});

test('T2 — e-mail inexistente e senha errada devolvem o MESMO erro', async () => {
  const env = setup();
  await verifiedUser(env);

  const semConta = await falhaDe(env.login.execute({ email: 'ninguem@ifrs.edu.br', password: PASSWORD }));
  const senhaErrada = await falhaDe(env.login.execute({ email: 'ana@ifrs.edu.br', password: 'outra-senha' }));

  assert.equal(semConta.constructor, senhaErrada.constructor);
  assert.equal(semConta.message, senhaErrada.message);
  assert.deepEqual(env.notifier.logins, [], 'falha não envia código');
});

test('usuário não verificado não faz login — e cai no mesmo erro genérico', async () => {
  const env = setup();
  await env.register.execute({ name: 'Bia', email: 'bia@ifrs.edu.br', password: PASSWORD });

  const erro = await falhaDe(env.login.execute({ email: 'bia@ifrs.edu.br', password: PASSWORD }));
  assert.match(erro.message, /inválidos/);
  assert.deepEqual(env.notifier.logins, []);
});

test('e-mail é normalizado: login funciona com outra caixa', async () => {
  const env = setup();
  await verifiedUser(env);

  const output = await env.login.execute({ email: 'ANA@IFRS.EDU.BR', password: PASSWORD });
  assert.equal(output.challengeId, 'id-1');
  assert.deepEqual(env.notifier.logins.map((n) => n.email), ['ana@ifrs.edu.br']);
});

test('cada login gera um challengeId novo e um desafio separado', async () => {
  const env = setup();
  await verifiedUser(env);

  const primeiro = await env.login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });
  const segundo = await env.login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });

  assert.notEqual(primeiro.challengeId, segundo.challengeId);
  assert.equal(env.db.challenges.size, 2);
});
