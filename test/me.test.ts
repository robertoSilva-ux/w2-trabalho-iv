import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { PASSWORD, SESSION_TTL_SECONDS, setup, verifiedUser } from './helpers.js';

/**
 * `GET /me` é uma query lendo a sessão por porta própria. O teste é HTTP
 * de verdade, mas sem Redis: o adaptador de leitura é o de memória, que
 * consulta o mesmo relógio falso dos casos de uso.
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

const me = (authorization?: string) =>
  fetch(`${base}/me`, { headers: authorization ? { authorization } : {} }).then(async (response) => ({
    status: response.status,
    body: await response.json(),
  }));

/** Faz o fluxo completo e devolve o token de sessão. */
async function loginCompleto(): Promise<string> {
  const login = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: PASSWORD });
  const verify = await post('/auth/2fa/verify', { challengeId: login.body.challengeId, code: '123456' });
  assert.equal(verify.status, 200);
  return verify.body.token;
}

test('T3 (parte 2) — GET /me devolve o DTO com o token da sessão', async () => {
  const token = await loginCompleto();

  const resposta = await me(`Bearer ${token}`);

  assert.equal(resposta.status, 200);
  assert.deepEqual(resposta.body, { name: 'Ana', email: 'ana@ifrs.edu.br' });
  assert.deepEqual(Object.keys(resposta.body).sort(), ['email', 'name']);
});

test('GET /me sem token, com token inventado ou header malformado: 401', async () => {
  const semToken = await me();
  const inventado = await me('Bearer nao-existe');
  const malformado = await me('Basic abc123');

  assert.equal(semToken.status, 401);
  assert.equal(inventado.status, 401);
  assert.equal(malformado.status, 401);
  assert.deepEqual(semToken.body, inventado.body);
  assert.deepEqual(semToken.body, malformado.body);
});

test('GET /me com sessão expirada: 401 (relógio falso, +30 min)', async () => {
  const token = await loginCompleto();
  assert.equal((await me(`Bearer ${token}`)).status, 200);

  env.clock.advance(SESSION_TTL_SECONDS);

  const expirada = await me(`Bearer ${token}`);
  assert.equal(expirada.status, 401);
  assert.deepEqual(expirada.body, { error: 'Não autenticado' });
});

test('a query não altera estado: duas leituras seguidas devolvem o mesmo DTO', async () => {
  const token = await loginCompleto();
  const primeira = await me(`Bearer ${token}`);
  const segunda = await me(`Bearer ${token}`);

  assert.deepEqual(primeira, segunda);
  assert.equal(primeira.status, 200);
});
