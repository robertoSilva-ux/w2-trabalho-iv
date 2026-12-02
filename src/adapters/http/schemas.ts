import { z } from 'zod';
import type { RegisterUserInput } from '../../application/commands/RegisterUser.js';
import type { VerifyUserInput } from '../../application/commands/VerifyUser.js';
import type { RequestLoginCodeInput } from '../../application/commands/RequestLoginCode.js';
import type { VerifyLoginCodeInput } from '../../application/commands/VerifyLoginCode.js';
import type { ListLoginAttemptsInput } from '../../application/queries/ListLoginAttempts.js';
import { LOGIN_ATTEMPT_STATUSES } from '../../domain/LoginAttempt.js';
import type { ListUsersInput } from '../../application/queries/ListUsers.js';

/**
 * HEXAGONAL: schemas de REQUISIÇÃO do adaptador primário HTTP.
 *
 * O Zod mora aqui, na borda do hexágono, porque o problema que ele
 * resolve é de borda: o `req.body` chega como `unknown` (qualquer JSON
 * que o cliente quiser mandar) e precisa virar um objeto com o formato
 * que o caso de uso espera.
 *
 * O que fica aqui é FORMATO (tipo, campo obrigatório, tamanho máximo,
 * cara de e-mail, 6 dígitos). Regras de NEGÓCIO (nome com pelo menos 2
 * letras, código correto, e-mail não repetido) continuam no domínio e
 * nos casos de uso.
 *
 * O `satisfies z.ZodType<...>` faz o compilador conferir que o schema
 * produz exatamente o contrato definido pelo caso de uso. Se alguém
 * adicionar um campo ao `RegisterUserInput`, este arquivo deixa de
 * compilar — o adaptador se adapta ao núcleo, nunca o contrário.
 */
export const registerUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  // A borda cuida do FORMATO da senha: campo texto, mínimo de 8 e o teto
  // de 72 BYTES que o bcrypt suporta (acima disso ele trunca em silêncio,
  // e duas senhas diferentes passariam a ser equivalentes). A política de
  // senha também vive no domínio (`User.create`) — o adaptador é a
  // primeira barreira, não a única.
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres')
    .refine(
      (password) => Buffer.byteLength(password, 'utf8') <= 72,
      'A senha não pode passar de 72 bytes (limite do bcrypt)',
    ),
}) satisfies z.ZodType<RegisterUserInput>;

export const verifyUserSchema = z.object({
  email: z.email(),
  code: z.string().regex(/^\d{6}$/, 'O código deve ter 6 dígitos'),
}) satisfies z.ZodType<VerifyUserInput>;

/**
 * Login — etapa 1. Diferença importante em relação ao cadastro: aqui a
 * senha NÃO tem regra de formato além de "texto não vazio". Quem decide
 * se ela está certa é o caso de uso, comparando o hash. Se o adaptador
 * exigisse 8 caracteres, uma senha antiga de 6 (cadastrada antes da
 * política) nunca conseguiria entrar — e o cliente receberia a dica de que
 * a senha tem menos de 8 caracteres.
 */
export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1, 'Informe a senha'),
}) satisfies z.ZodType<RequestLoginCodeInput>;

/**
 * Login — etapa 2. `code` é formato puro: exatamente 6 dígitos. Se fosse
 * `z.coerce` ou aceitasse número, `123456` viraria o mesmo código que
 * `"123456"` — e um cliente poderia mandar `1.23456e5`. Formato na borda,
 * regra (prazo, tentativas, igualdade) no domínio.
 */
export const verifyChallengeSchema = z.object({
  challengeId: z.string().min(1, 'Informe o challengeId devolvido no login'),
  code: z.string().regex(/^\d{6}$/, 'O código deve ter 6 dígitos'),
}) satisfies z.ZodType<VerifyLoginCodeInput>;

/**
 * Histórico — `GET /auth/attempts?email=&status=&page=&pageSize=`.
 *
 * `status` é um enum: o Zod aceita só os valores que o DOMÍNIO define
 * (`LOGIN_ATTEMPT_STATUSES`), então o adaptador não pode inventar status
 * que o núcleo não conhece. `page`/`pageSize` vêm como texto na query
 * string e precisam de coerção; o teto de 50 protege o servidor.
 */
export const loginAttemptsQuerySchema = z.object({
  email: z.email().optional(),
  status: z.enum(LOGIN_ATTEMPT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}) satisfies z.ZodType<ListLoginAttemptsInput>;

/**
 * CQRS: schema da QUERY STRING de `GET /users`. Tudo em `req.query` chega
 * como texto, por isso `z.coerce.number()` e `z.stringbool()`:
 *   GET /users?verified=true&page=2&pageSize=5
 * O limite de `pageSize` protege o servidor de um `pageSize=1000000`.
 */
export const listUsersQuerySchema = z.object({
  verified: z.stringbool().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
}) satisfies z.ZodType<ListUsersInput>;
