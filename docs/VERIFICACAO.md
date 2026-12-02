# Verificação de fechamento — Trabalho IV

Conferência item a item contra `docs/BACKLOG.md` (R1–R27), com a prova de cada um. Executado em
01/12/2026, com Docker + Redis locais e a API rodando.

## Comandos executados e resultado

| Comando                                                       | Resultado                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| `npm test`                                                    | **64 testes: 60 verdes, 4 pulados** (os de Redis, opt-in)     |
| `REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis` | **4/4**                                                       |
| `npx tsc -p tsconfig.json --noEmit`                           | sem erros                                                     |
| `npx tsc --noEmit … scripts/*.ts`                             | sem erros (scripts fora do `tsconfig` de build)               |
| `npm run concorrencia`                                        | `1 de 2 verificações receberam token`                         |
| `npx tsx scripts/fumaca.ts` (API no ar)                       | **18/18 rotas** com o status esperado                         |
| Fluxo HTTP completo com Redis real                            | 201 → 200 → 200 → 200 → 200 e histórico `CODE_SENT → SUCCESS` |

## Requisitos

### Cadastro e senha

| id                                                               | Prova                                                                                            | Status |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ |
| R1 · `POST /users` com `password` no Zod (mín. 8, máx. 72 bytes) | `test/schemas.test.ts` ("senha: formato…"), fumaça `sem senha (Zod)` e `senha curta (Zod)` → 400 | ✅      |
| R2 · hash bcrypt atrás de `PasswordHasher`                       | `test/senha.test.ts` (bcrypt) e `grep bcryptjs` só no adaptador; `test/imports.test.ts`          | ✅      |
| R3 · senha nunca em resposta/log/query                           | `test/cadastro.test.ts` ("resposta do cadastro não devolve senha"), `test/security.test.ts`      | ✅      |

### Etapa 1 — `POST /auth/login`

| id                                                                                           | Prova                                                                                   | Status |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------ |
| R4 · corpo `{email, password}` no Zod                                                        | `test/auth.http.test.ts` ("formato inválido"), fumaça `corpo vazio` → 400               | ✅      |
| R5 · só usuário verificado entra                                                             | `test/login.test.ts` ("não verificado cai no mesmo erro")                               | ✅      |
| R6 · código 6 dígitos + challengeId + Redis TTL 60 + notificação; `{challengeId, expiresIn}` | `test/login.test.ts` (T1), Redis real: `SET … EX 60`, `TTL` 60                          | ✅      |
| R7 · mesma resposta para e-mail inexistente e senha errada                                   | `test/login.test.ts` (T2) e `test/auth.http.test.ts` (corpos idênticos)                 | ✅      |
| R8 · porta de notificação (`sendLoginCode`) com console e Nodemailer                         | `src/application/ports/EmailSender.ts`, adaptadores; fumaça com `EMAIL_STRATEGY` padrão | ✅      |

### Etapa 2 — `POST /auth/2fa/verify`

| id                                                         | Prova                                                             | Status |
| ---------------------------------------------------------- | ----------------------------------------------------------------- | ------ |
| R9 · `{challengeId, code}` com 6 dígitos no Zod            | `test/schemas.test.ts`, `test/auth.http.test.ts` (`12ab56` → 400) | ✅      |
| R10 · uso único, consumo atômico (`GETDEL`)                | `test/2fa.test.ts` (T5), `test/auth.redis.test.ts` (corrida)      | ✅      |
| R11 · 5 tentativas; 6ª → 429 e desafio invalidado (`INCR`) | `test/2fa.test.ts` (T6), Redis real: 5×401 e 6ª 429               | ✅      |
| R12 · inexistente/expirado/já usado → 401 (mesmo corpo)    | `test/2fa.test.ts` ("challengeId desconhecido…"), fumaça          | ✅      |
| R13 · sessão `session:<token>` TTL 1800                    | `test/2fa.test.ts` (T3), Redis real: `TTL` 1800                   | ✅      |

### Leitura

| id                                                                    | Prova                                                                  | Status |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------ |
| R14 · `GET /me` com Bearer; 401/200; query sem domínio                | `test/me.test.ts` (4 testes HTTP), fumaça `sem token`/`token inválido` | ✅      |
| R15 · `GET /auth/attempts` com Zod, `Page<T>`, histórico nos commands | `test/historico.test.ts` (6), `test/auth.http.test.ts` (T7 parte)      | ✅      |

### Configuração e arquitetura

| id                                                                     | Prova                                                                                                                         | Status |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------ |
| R16 · config Zod com as 4 variáveis, fail fast citando a variável      | `test/config.test.ts` (5 testes) + `REDIS_URL=abc` → exit 1 (E0)                                                              | ✅      |
| R17 · suíte da Aula 09 continua verde                                  | `npm test` inclui `cadastro.test.ts` e `schemas.test.ts` originais (fixtures com `password`, asserções mantidas)              | ✅      |
| R18 · casos de uso testáveis sem infraestrutura                        | `test/helpers.ts` (memória + `FakeClock` + código fixo)                                                                       | ✅      |
| R19 · os 7 testes obrigatórios                                         | T1–T2 em `login.test.ts`, T3–T6 em `2fa.test.ts`/`me.test.ts`, T7 em `schemas`/`auth.http`                                    | ✅      |
| R20 · concorrência demonstrada com Redis real                          | `scripts/concorrencia.ts` + `test/auth.redis.test.ts`                                                                         | ✅      |
| R21 · domínio e casos de uso isolados                                  | `test/imports.test.ts` (4 testes)                                                                                             | ✅      |
| R22 · CQRS respeitado                                                  | portas separadas (`SessionStore` × `SessionQueries`, `LoginAttemptRepository` × `LoginAttemptQueries`); queries sem `domain/` | ✅      |
| R23 · código e senha fora de resposta/histórico; erro interno genérico | `test/security.test.ts` (3 testes)                                                                                            | ✅      |
| R24 · composition root único                                           | `test/imports.test.ts` (`process.env` só em `config.ts`/`index.ts`; `createClient` só no adaptador)                           | ✅      |

### Entrega

| id                                                                           | Prova                                                | Status                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------- |
| R25 · discussão (6 respostas) + diagrama Mermaid no README                   | `README.md` §Discussão obrigatória + §Fluxo completo | ✅                                       |
| R26 · repositório com implementação, `docker-compose.yml`, testes e decisões | árvore local; `git status` abaixo                    | ✅ (commit pendente, decisão do Roberto) |

## 

## Limites conhecidos

- O histórico de tentativas mora no `InMemoryDatabase`: reiniciar a API zera o histórico (o enunciado pede exatamente isso — não há Prisma neste trabalho).
- Um `challengeId` inventado não gera registro no histórico (não há e-mail dono); decisão registrada em `docs/DESIGN.md`.
- Falha fechado significa que uma queda do Redis derruba o login — de propósito (ADR-004).
- O código fica em claro no Redis por 60 s; hashear o código é o passo de produção anotado em `docs/DESIGN.md`.
