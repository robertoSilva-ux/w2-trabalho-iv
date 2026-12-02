# Roteiro da gravação — Trabalho IV (até 10 minutos)

Objetivo: mostrar o fluxo completo, a expiração e o reuso do código, onde cada validação mora, as
portas de escrita e de leitura, e a corrida entre duas verificações. O que está entre aspas é o que
**mostrar na tela**, não texto para ler.

## Antes de apertar gravar (5 min, fora do vídeo)

docker compose up -d          # se ainda não estiver no ar

Três terminais, todos em `~/Documentos/ifrs/webII/trabalho-iv`:

| Terminal | Comando                                       | Para quê                                          |
| -------- | --------------------------------------------- | ------------------------------------------------- |
| 1        | `docker compose exec redis redis-cli monitor` | mostrar `SET`, `INCR`, `GETDEL`, `DEL` ao vivo    |
| 2        | `docker compose exec redis redis-cli`         | `KEYS *`, `TTL 2fa:challenge:<id>`, `GET 2fa:...` |
| 3        | `npm run dev`                                 | a API em `http://localhost:3009`                  |

- `FLUSHALL` no terminal 2 para começar limpo.
- Se preferir não esperar 60 s na demo de expiração, suba a API com `TWO_FACTOR_TTL_SECONDS=5 npm run dev`
  (o roteiro abaixo assume 5 s no bloco 2).
- Rode `npm test` uma vez antes: a suíte precisa estar verde antes de gravar.
- Deixe o `test.http` aberto (seção **Trabalho IV**) e o `README.md` na seção da discussão.

## Bloco 0 — abertura (30 s)

- "É o projeto da Aula 09 com login em duas etapas: senha hasheada, código de 6 dígitos no Redis por
  60 s e sessão também no Redis por 30 min. Domínio e casos de uso sem Express, Zod nem Redis."
- Mostre a árvore de `src/` no README (ou `ls src/domain src/application/ports`).

## Bloco 1 — fluxo completo (3 min 30 s)

Na API (via `test.http` ou `curl`), nesta ordem, com o **monitor** visível:

1. `POST /users` `{ "name": "Ana", "email": "ana@ifrs.edu.br", "password": "senha-forte" }` → **201**.
   No console da API aparece o código de verificação.
2. `POST /users/verify` com esse código → **200** `{ verified: true }`.
3. `POST /auth/login` com e-mail e senha → **200** `{ challengeId, expiresIn: 60 }`.
   - No monitor: `SET 2fa:challenge:<id> … EX 60` e `SET 2fa:owner:<id> … EX 60`.
   - No terminal 2: `TTL 2fa:challenge:<id>` → 60.
4. O código de 6 dígitos aparece no **console da API** (o `ConsoleEmailSender` é a notificação em
   desenvolvimento). Diga que, com `EMAIL_STRATEGY=nodemailer`, a mesma porta `EmailSender` manda por
   SMTP — nenhum caso de uso muda.
5. `POST /auth/2fa/verify` `{ "challengeId": "...", "code": "..." }` → **200** `{ token, expiresIn: 1800 }`.
   - No monitor: `INCR 2fa:attempts:<id>`, `EXPIRE`, `GETDEL`, `DEL …` e `SET session:<token> … EX 1800`.
6. `GET /me` com `Authorization: Bearer <token>` → **200** `{ name, email }`.
7. `GET /auth/attempts?email=ana@ifrs.edu.br` → o histórico `INVALID_CREDENTIALS`/`CODE_SENT`/`SUCCESS`.

## Bloco 2 — expiração e reuso (1 min 30 s)

- **Expiração:** com `TWO_FACTOR_TTL_SECONDS=5`, faça `POST /auth/login`, mostre `TTL 2fa:challenge:<id>`
  caindo (5 → 4 → …), espere o prazo e chame `POST /auth/2fa/verify` → **401**
  `{ "error": "Código inválido ou expirado" }`. Diga que quem decide é o domínio (`expiresAt` ×
  `Clock`), e o TTL do Redis é a segunda barreira.
- **Reuso:** novo login, verifique com o código **correto** → 200; repita a mesma chamada → **401**.
  No monitor, o segundo `GETDEL` devolve `nil` porque o desafio já foi consumido.
- Opcional (30 s): `POST /auth/2fa/verify` com código errado cinco vezes → 401; na sexta → **429** e
  `KEYS '2fa:*'` vazio.

## Bloco 3 — onde valida cada coisa (2 min)

Mostre `src/adapters/http/schemas.ts` e `src/domain/LoginChallenge.ts` lado a lado:

- **Zod (formato, na borda):** `code` com 6 dígitos, `email` válido, `status` do histórico no enum,
  `page`/`pageSize` com coerção e teto, senha com mínimo de 8 e teto de 72 bytes.
- **Domínio (regra de negócio):** prazo do código, igualdade do código, limite de tentativas, política
  de senha (`User.create`), usuário precisa estar verificado para entrar.
- Prove com HTTP: `code: "12ab"` → **400** (Zod, lista o campo); `?pageSize=1000` → **400** (Zod);
  `name: "A"` no cadastro → passa no Zod e derruba no **domínio** (400 com outra mensagem).
- Rode `npx tsx --test test/imports.test.ts` e mostre que o núcleo não importa nada de fora.

## Bloco 4 — escrita × leitura (1 min)

Aponte as duas pastas e o `docs/DESIGN.md`. São **três** coisas diferentes, e confundi-las é o erro clássico:

|                                                             | Escrita                                                                                                                                                                                                                                                               | Leitura                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Casos de uso** (`src/application/commands/` e `queries/`) | `RegisterUser`, `VerifyUser`, `RequestLoginCode`, `VerifyLoginCode`                                                                                                                                                                                                   | `ListUsers`, `GetCurrentUser`, `ListLoginAttempts`                          |
| **Portas** (`src/application/ports/`)                       | `UserRepository`, `LoginChallenges`, `SessionStore`, `LoginAttemptRepository`, `PasswordHasher`, `CodeGenerator`, `IdGenerator`, `Clock`                                                                                                                              | `UserQueries`, `SessionQueries`, `LoginAttemptQueries`                      |
| **Adaptadores** (`src/adapters/`)                           | `InMemoryUserRepository`, `RedisLoginChallenges`, `InMemoryLoginChallenges`, `RedisSessionStore`, `InMemoryLoginAttemptRepository`, `BcryptPasswordHasher`, `CryptoIdGenerator`, `SystemClock`, `RandomCodeGenerator`, `ConsoleEmailSender` / `NodemailerEmailSender` | `InMemoryUserQueries`, `RedisSessionQueries`, `InMemoryLoginAttemptQueries` |

- Os **commands** passam pelo domínio (ou pelo menos pelas portas) e não devolvem lista; as **queries** devolvem DTO e nenhuma delas importa `domain`
- `GET /me` é query: usa `SessionQueries` via `GetCurrentUser`.
- Nenhuma query altera estado; o histórico só é gravado pelos commands (`LoginAttemptRepository`).
- Diga por que `LoginChallenges` é **porta de escrita** e não decorator: o caso de uso decide consumir uma vez, contar tentativas e invalidar — como o `Lock` da Aula 10, não como o cache.

## Bloco 5 — concorrência (1 min)

```bash
npm run concorrencia
```

- Saída esperada: `[1] RECUSADO …` e `[2] SUCESSO token=…`, com **1 de 2** verificações recebendo token.
- No monitor: os dois `INCR` (contador 1 e 2) e **um** `GETDEL` devolvendo o JSON — o outro devolve `nil`.
- Explique: o `INCR` vem antes de propósito (conta tentativas, não falhas); o `GETDEL` é atômico, então
  só uma requisição recebe o desafio; a outra cai em `ChallengeNotFoundError` e não cria sessão.

## Bloco 6 — fechamento (30 s)

```bash
npm test                                            # 60 verdes + 4 pulados (Redis, opt-in)
REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis   # 4/4
```

- Se sobrar tempo: `npm run redis:down` (ou `docker compose stop redis`), tente `POST /auth/login` e
  mostre **500 genérico** — falha fechado, sem 2FA ninguém entra — e suba de novo.

## Checklist de aceite da gravação

| Exigido no enunciado                        | Onde aparece |
| ------------------------------------------- | ------------ |
| Fluxo completo com `redis-cli monitor`      | Bloco 1      |
| Código expirando e código reutilizado       | Bloco 2      |
| Cada validação (Zod × domínio) e por quê    | Bloco 3      |
| Portas criadas, separando escrita e leitura | Bloco 4      |
| Teste de concorrência e por que só um vence | Bloco 5      |

## Erros que estragam a gravação

- Deixar o `.env` com `SMTP_PASS` à mostra na tela.
- Rodar `FLUSHALL` sem avisar que é ambiente local (some o desafio no meio da demo).
- Subir a API **sem** o Redis: o login falha fechado e parece bug.
- Esquecer que a suíte `npm test` **pula** os testes de Redis (é proposital: sem infraestrutura).
