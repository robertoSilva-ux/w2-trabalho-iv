import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, loadConfig } from '../src/config.js';

/**
 * O `.env` é entrada externa: tem o mesmo tratamento de borda que o
 * `req.body`. Aqui testamos só a função de leitura — sem subir o servidor.
 */
const minima = { REDIS_URL: 'redis://localhost:6379' };

function erroDeConfig(env: Record<string, string>): ConfigError {
  try {
    loadConfig(env);
  } catch (error) {
    assert.ok(error instanceof ConfigError, `esperava ConfigError, veio ${error}`);
    return error;
  }
  assert.fail('loadConfig deveria ter falhado');
}

test('config: aplica os padrões de tempo e de tentativas', () => {
  const config = loadConfig(minima);
  assert.equal(config.port, 3009);
  assert.equal(config.redis.url, 'redis://localhost:6379');
  assert.equal(config.twoFactor.ttlSeconds, 60);
  assert.equal(config.session.ttlSeconds, 1800);
  assert.equal(config.maxCodeAttempts, 5);
});

test('config: lê os valores do ambiente e converte texto em número', () => {
  const config = loadConfig({
    ...minima,
    PORT: '3011',
    TWO_FACTOR_TTL_SECONDS: '90',
    SESSION_TTL_SECONDS: '600',
    MAX_CODE_ATTEMPTS: '3',
  });
  assert.deepEqual(
    {
      port: config.port,
      twoFactor: config.twoFactor.ttlSeconds,
      session: config.session.ttlSeconds,
      max: config.maxCodeAttempts,
    },
    { port: 3011, twoFactor: 90, session: 600, max: 3 },
  );
});

test('config: variável errada impede subir e a mensagem diz QUAL variável', () => {
  assert.match(erroDeConfig({ REDIS_URL: 'abc' }).message, /REDIS_URL/);
  assert.match(erroDeConfig({ ...minima, TWO_FACTOR_TTL_SECONDS: 'sessenta' }).message, /TWO_FACTOR_TTL_SECONDS/);
  assert.match(erroDeConfig({ ...minima, MAX_CODE_ATTEMPTS: '0' }).message, /MAX_CODE_ATTEMPTS/);
});

test('config: REDIS_URL é obrigatória (não tem padrão)', () => {
  assert.match(erroDeConfig({}).message, /REDIS_URL/);
});

test('config: e-mail por SMTP só exige as variáveis quando a estratégia é nodemailer', () => {
  assert.equal(loadConfig({ ...minima, EMAIL_STRATEGY: 'console' }).email.strategy, 'console');
  assert.match(erroDeConfig({ ...minima, EMAIL_STRATEGY: 'nodemailer' }).message, /SMTP_HOST/);
  const smtp = loadConfig({ ...minima, EMAIL_STRATEGY: 'nodemailer', SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u', SMTP_PASS: 'p' });
  assert.equal(smtp.email.strategy, 'nodemailer');
});
