import { z } from 'zod';
import type { SmtpConfig } from './adapters/email/NodemailerEmailSender.js';

/**
 * HEXAGONAL: o `.env` também é uma entrada vinda de fora do hexágono —
 * tudo nele é string (ou ausente). Este arquivo faz parte da composition
 * root: valida o ambiente UMA vez, na inicialização, e entrega objetos já
 * tipados para os adaptadores.
 *
 * Se a configuração estiver errada, a aplicação nem sobe (fail fast), em
 * vez de quebrar só quando o primeiro usuário tentar fazer login.
 *
 * `loadConfig` NÃO chama `process.exit`: ela lança `ConfigError`, e quem
 * decide encerrar o processo é o `src/index.ts`. Assim o erro de
 * configuração também é testável.
 */
export class ConfigError extends Error {}

const isRedisUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'redis:' || url.protocol === 'rediss:';
  } catch {
    return false;
  }
};

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3009),
  EMAIL_STRATEGY: z.enum(['console', 'nodemailer']).default('console'),
  // Os três tempos e o limite vêm do ambiente porque são política de
  // operação: mudar de 60 s para 90 s, ou de 5 para 3 tentativas, não
  // deve exigir recompilar o domínio.
  REDIS_URL: z
    .string()
    .refine(isRedisUrl, 'REDIS_URL deve ser uma URL redis:// ou rediss:// (ex.: redis://localhost:6379)'),
  TWO_FACTOR_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
  MAX_CODE_ATTEMPTS: z.coerce.number().int().min(1).default(5),
});

// Só é exigido quando EMAIL_STRATEGY=nodemailer.
const smtpSchema = z
  .object({
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().min(1),
    SMTP_PASS: z.string().min(1),
    EMAIL_FROM: z.string().min(1).default('Cadastro <no-reply@example.com>'),
  })
  .transform((env): SmtpConfig => ({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.EMAIL_FROM,
  }));

export type AppConfig = {
  port: number;
  email: { strategy: 'console' } | { strategy: 'nodemailer'; smtp: SmtpConfig };
  redis: { url: string };
  twoFactor: { ttlSeconds: number };
  session: { ttlSeconds: number };
  maxCodeAttempts: number;
};

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const base = parseOrThrow(envSchema, env);
  const email: AppConfig['email'] =
    base.EMAIL_STRATEGY === 'nodemailer'
      ? { strategy: 'nodemailer', smtp: parseOrThrow(smtpSchema, env) }
      : { strategy: 'console' };

  return {
    port: base.PORT,
    email,
    redis: { url: base.REDIS_URL },
    twoFactor: { ttlSeconds: base.TWO_FACTOR_TTL_SECONDS },
    session: { ttlSeconds: base.SESSION_TTL_SECONDS },
    maxCodeAttempts: base.MAX_CODE_ATTEMPTS,
  };
}

function parseOrThrow<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv): z.output<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    // O `prettifyError` lista o caminho de cada campo — é ele que faz a
    // mensagem dizer QUAL variável está errada, e não só "env inválido".
    throw new ConfigError(`Configuração inválida no .env:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
