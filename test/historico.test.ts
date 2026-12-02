import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_CODE, MAX_ATTEMPTS, PASSWORD, TTL_SECONDS, setup, verifiedUser } from './helpers.js';

/**
 * CQRS, lado da leitura: os commands gravam, a query lê por uma porta
 * própria. Nenhum destes testes passa pelo HTTP.
 */
async function loginOk(env: ReturnType<typeof setup>, email = 'ana@ifrs.edu.br') {
  return env.login.execute({ email, password: PASSWORD });
}

test('etapa 1 grava INVALID_CREDENTIALS e CODE_SENT', async () => {
  const env = setup();
  await verifiedUser(env);

  await assert.rejects(env.login.execute({ email: 'ana@ifrs.edu.br', password: 'errada' }));
  await loginOk(env);

  assert.deepEqual(
    env.db.attempts.map((a) => [a.email, a.status]),
    [
      ['ana@ifrs.edu.br', 'INVALID_CREDENTIALS'],
      ['ana@ifrs.edu.br', 'CODE_SENT'],
    ],
  );
});

test('usuário não verificado entra como INVALID_CREDENTIALS (não revela existência)', async () => {
  const env = setup();
  await env.register.execute({ name: 'Bia', email: 'bia@ifrs.edu.br', password: PASSWORD });

  await assert.rejects(env.login.execute({ email: 'bia@ifrs.edu.br', password: PASSWORD }));

  assert.deepEqual(env.db.attempts.map((a) => a.status), ['INVALID_CREDENTIALS']);
});

test('etapa 2 grava SUCCESS, INVALID_CODE, BLOCKED e EXPIRED', async () => {
  const sucesso = setup();
  await verifiedUser(sucesso);
  const s1 = await loginOk(sucesso);
  await sucesso.verifyLogin.execute({ challengeId: s1.challengeId, code: FIXED_CODE });
  assert.deepEqual(sucesso.db.attempts.map((a) => a.status), ['CODE_SENT', 'SUCCESS']);

  const errado = setup();
  await verifiedUser(errado);
  const e1 = await loginOk(errado);
  await assert.rejects(errado.verifyLogin.execute({ challengeId: e1.challengeId, code: '000000' }));
  assert.equal(errado.db.attempts.at(-1)?.status, 'INVALID_CODE');

  const bloqueado = setup();
  await verifiedUser(bloqueado);
  const b1 = await loginOk(bloqueado);
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await assert.rejects(bloqueado.verifyLogin.execute({ challengeId: b1.challengeId, code: '000000' }));
  }
  await assert.rejects(bloqueado.verifyLogin.execute({ challengeId: b1.challengeId, code: '000000' }));
  assert.equal(bloqueado.db.attempts.at(-1)?.status, 'BLOCKED');

  const expirado = setup();
  await verifiedUser(expirado);
  const x1 = await loginOk(expirado);
  expirado.clock.advance(TTL_SECONDS);
  await assert.rejects(expirado.verifyLogin.execute({ challengeId: x1.challengeId, code: FIXED_CODE }));
  assert.equal(expirado.db.attempts.at(-1)?.status, 'EXPIRED');
});

test('challengeId inventado não polui o histórico (não há e-mail dono)', async () => {
  const env = setup();
  await verifiedUser(env);
  const antes = env.db.attempts.length;

  await assert.rejects(env.verifyLogin.execute({ challengeId: 'inventado', code: FIXED_CODE }));

  assert.equal(env.db.attempts.length, antes);
});

test('a porta de leitura filtra por e-mail e por status (e não devolve entidade)', async () => {
  const env = setup();
  await verifiedUser(env, 'ana@ifrs.edu.br');
  await verifiedUser(env, 'bruno@ifrs.edu.br');

  await loginOk(env, 'ana@ifrs.edu.br');
  await assert.rejects(env.login.execute({ email: 'bruno@ifrs.edu.br', password: 'errada' }));

  const daAna = await env.listAttempts.execute({ email: 'ana@ifrs.edu.br', page: 1, pageSize: 10 });
  assert.deepEqual(daAna.items.map((a) => a.status), ['CODE_SENT']);
  assert.equal(daAna.total, 1);

  const falhas = await env.listAttempts.execute({ status: 'INVALID_CREDENTIALS', page: 1, pageSize: 10 });
  assert.deepEqual(
    falhas.items.map((a) => [a.email, a.status]),
    [['bruno@ifrs.edu.br', 'INVALID_CREDENTIALS']],
  );
  // DTO: `occurredAt` é texto ISO, não `Date`.
  assert.equal(typeof falhas.items[0]?.occurredAt, 'string');
  assert.match(falhas.items[0]?.occurredAt ?? '', /^2026-12-01T12:00:00\.000Z$/);
});

test('a leitura pagina e informa o total, em ordem cronológica', async () => {
  const env = setup();
  await verifiedUser(env);

  for (let i = 0; i < 5; i++) {
    env.clock.advance(1);
    await loginOk(env);
  }

  const pagina2 = await env.listAttempts.execute({ page: 2, pageSize: 2 });
  assert.equal(pagina2.total, 5);
  assert.deepEqual(pagina2.items.map((a) => a.occurredAt), [
    '2026-12-01T12:00:03.000Z',
    '2026-12-01T12:00:04.000Z',
  ]);
});

test('o histórico não guarda código, senha nem hash', async () => {
  const env = setup();
  await verifiedUser(env);
  const { challengeId } = await loginOk(env);
  await env.verifyLogin.execute({ challengeId, code: FIXED_CODE });

  const bruto = JSON.stringify(env.db.attempts);
  assert.doesNotMatch(bruto, new RegExp(FIXED_CODE));
  assert.doesNotMatch(bruto, new RegExp(PASSWORD));
  assert.doesNotMatch(bruto, /hash\(/);
});
