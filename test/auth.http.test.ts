import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { PASSWORD, setup, verifiedUser } from './helpers.js';

/**
 * Teste HTTP de verdade: o app sobe em `listen(0)` (porta efêmera) e o
 * teste fala por `fetch`. Sem Redis, sem SMTP, sem `process.env` — os
 * casos de uso vêm ligados aos adaptadores em memória.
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

const get = (path: string) =>
  fetch(`${base}${path}`).then(async (response) => ({ status: response.status, body: await response.json() }));

test('HTTP: login correto devolve 200 com challengeId e expiresIn', async () => {
  const { status, body } = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: PASSWORD });
  assert.equal(status, 200);
  assert.equal(typeof body.challengeId, 'string');
  assert.equal(body.expiresIn, 60);
});

test('HTTP: e-mail inexistente e senha errada têm status E corpo idênticos', async () => {
  const semConta = await post('/auth/login', { email: 'ninguem@ifrs.edu.br', password: PASSWORD });
  const senhaErrada = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: 'errada' });

  assert.equal(semConta.status, 401);
  assert.equal(senhaErrada.status, 401);
  assert.deepEqual(semConta.body, senhaErrada.body);
});

test('HTTP: formato inválido é barrado pelo Zod antes do caso de uso', async () => {
  const semSenha = await post('/auth/login', { email: 'ana@ifrs.edu.br' });
  assert.equal(semSenha.status, 400);
  assert.deepEqual(
    semSenha.body.details.map((d: { field: string }) => d.field),
    ['password'],
  );

  const emailInvalido = await post('/auth/login', { email: 'ana-sem-arroba', password: PASSWORD });
  assert.equal(emailInvalido.status, 400);
});

test('HTTP: a resposta de erro não expõe stack nem detalhe interno', async () => {
  const { status, body } = await post('/auth/login', { email: 'ninguem@ifrs.edu.br', password: PASSWORD });
  assert.equal(status, 401);
  assert.deepEqual(Object.keys(body), ['error']);
  const raw = JSON.stringify(body);
  assert.doesNotMatch(raw, /stack|bcrypt|redis|node_modules|\.ts:/i);
});

test('HTTP: /auth/2fa/verify — código com letras é 400 do Zod', async () => {
  const { status, body } = await post('/auth/2fa/verify', { challengeId: 'x', code: '12ab56' });
  assert.equal(status, 400);
  assert.deepEqual(
    body.details.map((d: { field: string }) => d.field),
    ['code'],
  );
});

test('HTTP: fluxo das duas etapas devolve token e a falha é 401 genérico', async () => {
  const login = await post('/auth/login', { email: 'ana@ifrs.edu.br', password: PASSWORD });
  assert.equal(login.status, 200);

  const errado = await post('/auth/2fa/verify', { challengeId: login.body.challengeId, code: '000000' });
  assert.equal(errado.status, 401);
  assert.deepEqual(errado.body, { error: 'Código inválido ou expirado' });

  const certo = await post('/auth/2fa/verify', { challengeId: login.body.challengeId, code: '123456' });
  assert.equal(certo.status, 200);
  assert.equal(typeof certo.body.token, 'string');
  assert.equal(certo.body.expiresIn, 1800);
});

test('T7 (parte) — GET /auth/attempts: página válida, pageSize e status fora do contrato dão 400', async () => {
  const pagina = await get('/auth/attempts?email=ana%40ifrs.edu.br&page=1&pageSize=5');
  assert.equal(pagina.status, 200);
  assert.deepEqual(Object.keys(pagina.body).sort(), ['items', 'page', 'pageSize', 'total']);
  assert.deepEqual(pagina.body.items[0] ? Object.keys(pagina.body.items[0]).sort() : [], ['email', 'occurredAt', 'status']);

  const pageSizeGrande = await get('/auth/attempts?pageSize=1000');
  assert.equal(pageSizeGrande.status, 400);
  assert.deepEqual(
    pageSizeGrande.body.details.map((d: { field: string }) => d.field),
    ['pageSize'],
  );

  const statusInvalido = await get('/auth/attempts?status=QUASE_ENTROU');
  assert.equal(statusInvalido.status, 400);
  assert.deepEqual(
    statusInvalido.body.details.map((d: { field: string }) => d.field),
    ['status'],
  );
});
