import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIXED_CODE,
  MAX_ATTEMPTS,
  PASSWORD,
  SESSION_TTL_SECONDS,
  TTL_SECONDS,
  setup,
  verifiedUser,
} from './helpers.js';
import {
  ChallengeNotFoundError,
  ExpiredChallengeError,
  InvalidCodeError,
  TooManyAttemptsError,
} from '../src/domain/errors.js';

/** Faz o login da etapa 1 e devolve o challengeId. */
async function startLogin(env: ReturnType<typeof setup>): Promise<string> {
  const { challengeId } = await env.login.execute({ email: 'ana@ifrs.edu.br', password: PASSWORD });
  return challengeId;
}

async function erroDe(promise: Promise<unknown>, esperado: Function): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof esperado, `esperava ${esperado.name}, veio ${error}`);
    return error;
  }
  assert.fail('a verificação deveria ter falhado');
}

test('T3 — código correto dentro do prazo cria a sessão e devolve o token', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  const output = await env.verifyLogin.execute({ challengeId, code: FIXED_CODE });

  assert.deepEqual(output, { token: 'id-2', expiresIn: SESSION_TTL_SECONDS });
  const sessao = env.db.sessions.get('id-2');
  assert.ok(sessao);
  assert.deepEqual({ name: sessao.name, email: sessao.email }, { name: 'Ana', email: 'ana@ifrs.edu.br' });
  assert.equal(sessao.expiresAt.toISOString(), '2026-12-01T12:30:00.000Z');
  assert.equal(env.db.challengeAttempts.size, 0, 'contador apagado no sucesso');
});

test('T4 — 60 segundos depois o código é rejeitado (relógio falso, sem esperar)', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  env.clock.advance(TTL_SECONDS); // 12:00:00 -> 12:01:00
  const erro = await erroDe(env.verifyLogin.execute({ challengeId, code: FIXED_CODE }), ExpiredChallengeError);

  assert.match(erro.message, /inválido ou expirado/);
  assert.equal(env.db.sessions.size, 0, 'não cria sessão com código expirado');
});

test('T5 — o mesmo código não funciona duas vezes', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  await env.verifyLogin.execute({ challengeId, code: FIXED_CODE });
  await erroDe(env.verifyLogin.execute({ challengeId, code: FIXED_CODE }), ChallengeNotFoundError);
  assert.equal(env.db.sessions.size, 1, 'só a primeira verificação criou sessão');
});

test('T6 — a 6ª tentativa errada é bloqueada com 429 e invalida o desafio', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  for (let tentativa = 1; tentativa <= MAX_ATTEMPTS; tentativa++) {
    await erroDe(env.verifyLogin.execute({ challengeId, code: '000000' }), InvalidCodeError);
  }

  const bloqueio = await erroDe(env.verifyLogin.execute({ challengeId, code: FIXED_CODE }), TooManyAttemptsError);
  assert.match(bloqueio.message, /Muitas tentativas/);
  assert.equal(env.db.challenges.has(challengeId), false, 'desafio invalidado');
  assert.equal(env.db.sessions.size, 0);

  // Depois do bloqueio, o desafio não existe mais: volta a ser 401.
  await erroDe(env.verifyLogin.execute({ challengeId, code: FIXED_CODE }), ChallengeNotFoundError);
});

test('código errado com tentativas sobrando devolve o desafio e mantém o prazo', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  env.clock.advance(10);
  await erroDe(env.verifyLogin.execute({ challengeId, code: '999999' }), InvalidCodeError);
  assert.equal(env.db.challenges.has(challengeId), true, 'o desafio volta para a próxima tentativa');

  env.clock.advance(10);
  const output = await env.verifyLogin.execute({ challengeId, code: FIXED_CODE });
  assert.equal(output.token, 'id-2');
});

test('o prazo não reinicia quando o código erra: o TTL restante é preservado', async () => {
  const env = setup();
  await verifiedUser(env);
  const challengeId = await startLogin(env);

  await erroDe(env.verifyLogin.execute({ challengeId, code: '999999' }), InvalidCodeError);
  // O desafio voltou com os 60 s originais, não com 60 novos.
  const prazo = env.db.challenges.get(challengeId)?.expiresAt.toISOString();
  assert.equal(prazo, '2026-12-01T12:01:00.000Z');

  env.clock.advance(TTL_SECONDS);
  await erroDe(env.verifyLogin.execute({ challengeId, code: FIXED_CODE }), ExpiredChallengeError);
});

test('challengeId desconhecido devolve o mesmo erro genérico', async () => {
  const env = setup();
  await verifiedUser(env);

  const erro = await erroDe(env.verifyLogin.execute({ challengeId: 'nao-existe', code: FIXED_CODE }), ChallengeNotFoundError);
  assert.equal(erro.message, new ExpiredChallengeError().message);
});
