# Verificação — Trabalho IV (2FA sobre a Aula 09)

Confronto da entrega com os critérios de avaliação do enunciado, um por um, com a prova de cada um.
Executado em **07/12/2026**, com Docker + Redis locais (container `trab4-redis`, estado `healthy`) e a
API subindo por `npm run dev` quando o roteiro pede HTTP de verdade.

## Comandos executados e resultado

| Comando | Resultado |
| --- | --- |
| `npm test` | **64 testes: 60 verdes, 4 pulados, 0 falhas** — os 4 pulados são os de Redis, opt-in |
| `REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis` | **4/4 verdes** |
| `npm run concorrencia` | `Resultado: 1 de 2 verificações receberam token.` |
| `npx tsc -p tsconfig.json --noEmit` | sem erros |
| `npm run build` | `dist/` gerado, sem erros |

Os 4 testes pulados não são testes quebrados: eles batem num Redis real, e o `npm test` roda sem
infraestrutura de propósito. Com o Redis no ar (`npm run redis:up`), são 64 verdes.

## Critérios de avaliação

| Critério do enunciado | Como se prova | Status |
| --- | --- | --- |
| **Testes passam**, incluindo a suíte da Aula 09 | `npm test`; `test/cadastro.test.ts` e `test/schemas.test.ts` seguem no mesmo comando | ✅ |
| **Testável sem infraestrutura** | `test/helpers.ts` monta os adaptadores em memória, o `FakeClock` e um código fixo; 60 testes rodam sem Redis, sem rede e sem esperar 60 s | ✅ |
| **Testes obrigatórios (7)** | tabela abaixo, T1–T7 | ✅ |
| **Concorrência demonstrada** | `scripts/concorrencia.ts` contra o Redis real + `test/auth.redis.test.ts` | ✅ |
| **Domínio isolado** | `test/imports.test.ts`: nada de `express`, `zod`, `redis`, `bcryptjs` ou `nodemailer` em `domain/` e `application/` | ✅ |
| **CQRS respeitado** | portas separadas por lado — `SessionStore` × `SessionQueries`, `LoginAttemptRepository` × `LoginAttemptQueries`, `UserRepository` × `UserQueries`; commands não devolvem lista, queries não passam pelo domínio | ✅ |
| **Segurança básica** | `test/security.test.ts` (3 testes): 500 genérico sem stack nem mensagem do Redis, código fora das respostas, histórico sem código/senha/hash | ✅ |
| **Composition root único** | `src/index.ts` é o único que instancia o cliente do Redis e liga os adaptadores; `process.env` é lido em `src/config.ts` (validado com Zod) e consumido por `index.ts`; os adaptadores recebem a configuração pronta no construtor | ✅ |
| **Registro de decisões** | `README.md` §"Discussão obrigatória" (as 6 respostas) e §"Fluxo completo" (`sequenceDiagram` em Mermaid); `docs/decisoes.md` com os 6 ADRs; `docs/DESIGN.md` com portas e chaves | ✅ |

## Os 7 testes obrigatórios

| Item do enunciado | Teste | Arquivo |
| --- | --- | --- |
| login correto envia o código e devolve `challengeId` | T1 | `test/login.test.ts` |
| credenciais erradas e e-mail inexistente: **mesma** resposta | T2, e o mesmo por HTTP | `test/login.test.ts`, `test/auth.http.test.ts` |
| código correto no prazo devolve token, e `GET /me` funciona com ele | T3 (duas partes) | `test/2fa.test.ts`, `test/me.test.ts` |
| código usado depois de 60 s é rejeitado, com relógio falso | T4 | `test/2fa.test.ts` |
| o mesmo código não funciona duas vezes | T5 | `test/2fa.test.ts` |
| a 6ª tentativa errada é bloqueada | T6 | `test/2fa.test.ts` |
| formato inválido volta `400` pelo Zod, sem chegar ao caso de uso | T7 (parte) | `test/schemas.test.ts`, `test/auth.http.test.ts` |

Complementos que não estavam na lista mínima: usuário não verificado cai no mesmo erro genérico
(`login.test.ts`), e-mail normalizado por caixa, desafio novo a cada login, TTL restante preservado
quando o código erra, e `GET /me` que não altera estado.

## Atividades obrigatórias, 1 a 6

| # | Atividade | Onde está |
| --- | --- | --- |
| 1 | Senha no cadastro, hash atrás de porta | `adapters/http/schemas.ts` (mín. 8, teto de 72 bytes), `application/ports/PasswordHasher.ts`, `adapters/crypto/BcryptPasswordHasher.ts`, `domain/User.ts` |
| 2 | `POST /auth/login` | `adapters/http/authRoutes.ts`, `application/commands/RequestLoginCode.ts`, `domain/LoginChallenge.ts` |
| 3 | `POST /auth/2fa/verify`, uso único e 5 tentativas | `application/commands/VerifyLoginCode.ts`, `adapters/redis/RedisLoginChallenges.ts` (`GETDEL`, `INCR`), `adapters/memory/InMemoryLoginChallenges.ts` |
| 4 | `GET /me` como query | `adapters/http/meRoutes.ts`, `application/queries/GetCurrentUser.ts`, `application/ports/SessionQueries.ts` |
| 5 | `GET /auth/attempts` com filtro e paginação | `application/queries/ListLoginAttempts.ts`, `application/ports/LoginAttemptQueries.ts`, `adapters/memory/InMemoryLoginAttemptQueries.ts` |
| 6 | Configuração validada | `src/config.ts` (Zod; `REDIS_URL`, `TWO_FACTOR_TTL_SECONDS`, `SESSION_TTL_SECONDS`, `MAX_CODE_ATTEMPTS`) |

## Entrega

| Item do enunciado | Estado |
| --- | --- |
| Implementação das atividades 1–6 | ✅ 49 arquivos em `src/`, ~1.900 linhas |
| `docker-compose.yml` do Redis | ✅ `docker-compose.yml` na raiz, com os mesmos atalhos da Aula 10 (`npm run redis:up`) |
| Suíte de testes atualizada | ✅ 13 arquivos, 64 testes (60 + 4 opt-in de Redis) |
| Registro das decisões solicitadas | ✅ 6 respostas e o diagrama de sequência no `README.md`; ADRs em `docs/decisoes.md` |

## Limites conhecidos

- O histórico de tentativas mora no `InMemoryDatabase`: reiniciar a API zera o histórico. O enunciado
  pede exatamente isso — não há Prisma neste trabalho.
- Um `challengeId` inventado não gera registro no histórico, porque não há e-mail dono da tentativa.
  Decisão registrada em `docs/DESIGN.md`.
- Falhar fechado significa que uma queda do Redis derruba o login. É de propósito (ADR-004).
- O código fica em claro no Redis por 60 segundos. Hashear o código é o passo de produção anotado em
  `docs/DESIGN.md`.
