import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { FIXED_CODE, PASSWORD, setup, verifiedUser } from './helpers.js';

/**
 * Segurança básica, no nível da resposta HTTP:
 *   - erro interno vira 500 genérico (sem stack, sem mensagem do Redis);
 *   - código e senha não aparecem em resposta nem no histórico.
 */
let server: Server;
let base: string;
const env = setup();

before(async () => {
  await verifiedUser(env);
  const app = createApp({
    registerUser: env.register,
    verifyUser: env.verify,
    listUsers: env.list,
    login: env.login,
    verifyLogin: env.verifyLogin,
    getCurrentUser: env.getCurrentUser,
    listAttempts: env.listAttempts,
  });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(async (response) => ({ status: response.status, body: await response.json() }));

test('falha interna vira 500 genérico: nem stack, nem mensagem do Redis chegam ao cliente', async () => {
  const original = env.notifier.sendLoginCode.bind(env.notifier);
  env.notifier.sendLoginCode = async () => {
    throw new Error('ECONNREFUSED 127.0.0.1:6379 — boom interno');
  };

  try {
    const { status, body } = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: PASSWORD });
    assert.equal(status, 500);
    assert.deepEqual(body, { error: 'Erro interno' });
    assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED|redis|boom|stack|\.ts:/i);
  } finally {
    env.notifier.sendLoginCode = original;
  }
});

test('o código de 2FA não aparece na resposta da etapa 1 nem na etapa 2', async () => {
  const login = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: PASSWORD });
  assert.deepEqual(Object.keys(login.body).sort(), ['challengeId', 'expiresIn']);
  assert.doesNotMatch(JSON.stringify(login.body), new RegExp(FIXED_CODE));

  const verify = await post('/auth/2fa/verify', { challengeId: login.body.challengeId, code: FIXED_CODE });
  assert.deepEqual(Object.keys(verify.body).sort(), ['expiresIn', 'token']);
  assert.doesNotMatch(JSON.stringify(verify.body), new RegExp(FIXED_CODE));
});

test('o histórico não guarda código, senha nem hash', async () => {
  await post('/auth/login', { email: 'ana@ifrs.edu.br', password: 'senha-errada' });
  const historico = await fetch(`${base}/auth/attempts?email=ana%40ifrs.edu.br`).then(async (r) => ({
    status: r.status,
    body: await r.json(),
  }));

  assert.equal(historico.status, 200);
  const bruto = JSON.stringify(historico.body);
  assert.doesNotMatch(bruto, new RegExp(FIXED_CODE));
  assert.doesNotMatch(bruto, new RegExp(PASSWORD));
  assert.doesNotMatch(bruto, /hash\(|passwordHash/);
  assert.deepEqual(historico.body.items[0] ? Object.keys(historico.body.items[0]).sort() : [], [
    'email',
    'occurredAt',
    'status',
  ]);
});
