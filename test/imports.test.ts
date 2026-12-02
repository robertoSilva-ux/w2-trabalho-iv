import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * O critério "domínio isolado" não pode depender de revisão a olho: este
 * teste lê os arquivos e falha se alguém importar infraestrutura no
 * núcleo. É o mesmo raciocínio do `satisfies z.ZodType<...>` — deixar o
 * compilador (ou o teste) impedir o erro em vez de confiar na disciplina.
 */
const SRC = join(import.meta.dirname, '..', 'src');

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(dir, file));
}

function specifiersOf(file: string): string[] {
  const source = stripComments(readFileSync(file, 'utf8'));
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '');
}

/**
 * Comentários citam `process.env` e `from 'redis'` o tempo todo (para
 * explicar justamente o contrário). O teste olha só o código.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

const CORE = [join(SRC, 'domain'), join(SRC, 'application')];

test('domínio e casos de uso não importam express, zod, redis, bcryptjs nem nodemailer', () => {
  const forbidden = ['express', 'zod', 'redis', 'bcryptjs', 'nodemailer'];
  const offenders: string[] = [];

  for (const dir of CORE) {
    for (const file of tsFiles(dir)) {
      for (const specifier of specifiersOf(file)) {
        if (forbidden.includes(specifier) || forbidden.some((f) => specifier.startsWith(`${f}/`))) {
          offenders.push(`${file}: ${specifier}`);
        }
      }
    }
  }

  assert.deepEqual(offenders, []);
});

test('domínio e casos de uso não importam adaptadores (a dependência aponta para dentro)', () => {
  const offenders: string[] = [];

  for (const dir of CORE) {
    for (const file of tsFiles(dir)) {
      for (const specifier of specifiersOf(file)) {
        if (specifier.includes('adapters/')) offenders.push(`${file}: ${specifier}`);
      }
    }
  }

  assert.deepEqual(offenders, []);
});

test('só a composition root (config.ts/index.ts) lê process.env dentro de src/', () => {
  const allowed = new Set([join(SRC, 'config.ts'), join(SRC, 'index.ts')]);
  const readers = tsFiles(SRC).filter((file) => /process\.env/.test(stripComments(readFileSync(file, 'utf8'))));

  assert.deepEqual(readers.filter((file) => !allowed.has(file)), []);
});

test('o cliente do Redis é instanciado só em src/adapters/redis e na composition root', () => {
  const withCreateClient = tsFiles(SRC).filter((file) =>
    /createClient\(/.test(stripComments(readFileSync(file, 'utf8'))),
  );

  assert.deepEqual(withCreateClient, [join(SRC, 'adapters', 'redis', 'redisClient.ts')]);
});
