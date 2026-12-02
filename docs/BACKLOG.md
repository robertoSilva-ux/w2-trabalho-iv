# Trabalho IV — Web II: login em duas etapas (2FA) sobre a Aula 09

Espelho do board `webii-trabalho-iv`. Este documento é a **especificação**; o board é o fluxo.
Quando a ordem mudar, mude os dois.

- Enunciado: `~/Documentos/ifrs/webII/tads-webii-2026-2/TRABALHOS/TRABALHO IV.md` (entrega 02/12/2026)
- Projeto: `~/Documentos/ifrs/webII/trabalho-iv` (cópia de `Aula09/cadastro`, que fica intocada)
- Desenho técnico e alternativas descartadas: `docs/DESIGN.md`

## Estado de partida (verificado, não presumido)

| Verificação | Resultado |
|---|---|
| `npm test` na cópia limpa da Aula 09 | 11/11 verdes (5 em `cadastro.test.ts`, 6 em `schemas.test.ts`) |
| Docker + Compose | instalados em 01/12 (Docker 29.9.3, Compose 5.8.0); o Redis sobe pelo `docker-compose.yml` |
| `GETDEL` concorrente no Redis 7.4 | duas chamadas simultâneas devolvem `[valor, null]` — exatamente uma vence |
| `INCR` sem `EXPIRE` | `TTL` fica `-1` → o adaptador precisa de `EXPIRE` no primeiro incremento |
| Clientes | `redis@6.4.0` (`getDel`, `expire`, `eval`), `bcryptjs@3.0.3` (JS puro, sem script de build) |

O Redis sobe pelo `docker-compose.yml` que vai na entrega (`docker compose up -d`, ou
`npm run redis:up`). Verificado em 01/12: container `trab4-redis` **healthy** em `localhost:6379`,
`PING` → `PONG`, com o daemon ativo e o usuário no grupo `docker`.

## Requisitos numerados (a coluna "prova" é o que fecha cada um)

### Cadastro e senha

| id | Requisito | Como se prova |
|---|---|---|
| R1 | `POST /users` recebe `password`, validado no Zod (mínimo à escolha do grupo, justificado) | teste de schema: senha ausente/curta/tipo errado → 400 |
| R2 | Senha guardada como hash bcrypt, atrás de uma porta (`PasswordHasher`) | teste: `UserRepository` guarda hash ≠ senha; núcleo sem `bcryptjs` (R21) |
| R3 | Senha nunca aparece em resposta, log ou query | teste: DTO de usuário e histórico sem `password`/`passwordHash` |

### Etapa 1 — `POST /auth/login`

| id | Requisito | Como se prova |
|---|---|---|
| R4 | Corpo `{ email, password }` validado por Zod | teste de schema + rota com corpo inválido → 400 |
| R5 | Só usuário verificado faz login | teste: usuário não verificado → 401 (indistinguível de senha errada) |
| R6 | Credenciais corretas: código de 6 dígitos (`CodeGenerator`), `challengeId` aleatório, desafio no Redis com TTL 60 s, envio pela porta de notificação; `200 { challengeId, expiresIn: 60 }` | teste com `CodeGenerator` fixo + `SpyNotifier`; `monitor` mostra `SET 2fa:challenge:… EX 60` |
| R7 | Credenciais erradas: 401 com **a mesma** mensagem para e-mail inexistente e senha errada | teste comparando corpo das duas respostas |
| R8 | Porta de notificação fala a língua do negócio (`sendLoginCode(user, code)`); console e Nodemailer continuam funcionando, escolhidos pelo `.env` | teste de composição: `NOTIFIER=console` instancia o adaptador de console |

### Etapa 2 — `POST /auth/2fa/verify`

| id | Requisito | Como se prova |
|---|---|---|
| R9 | Corpo `{ challengeId, code }`, `code` = 6 dígitos no Zod | teste de schema (letras → 400) |
| R10 | Código de uso único, consumido atomicamente (`GETDEL` no adaptador Redis) | teste: segundo uso do mesmo código → 401 |
| R11 | Máx. 5 tentativas erradas por desafio (`INCR` com o mesmo TTL); 6ª → 429 e desafio invalidado | teste: 5×401 e a 6ª → 429; depois 401 |
| R12 | Desafio inexistente, expirado ou já usado → 401 (o cliente não distingue) | teste dos três casos com o mesmo corpo |
| R13 | Acerto: sessão no Redis (`session:<token>`, TTL 30 min) e `200 { token, expiresIn }` | teste: token devolvido e sessão consultável |

### Leitura

| id | Requisito | Como se prova |
|---|---|---|
| R14 | `GET /me` lê `Authorization: Bearer <token>`; 401 sem token/inválido/expirado; 200 `{ name, email }`; é query, devolve DTO, não passa pelo domínio | teste HTTP com `createApp` + relógio falso para expiração |
| R15 | `GET /auth/attempts?email=&status=&page=&pageSize=`: cada tentativa das etapas 1 e 3 gera `(email, status, occurredAt)`; gravação nos commands; leitura por porta própria; query string no Zod (enum, coerção, limites); resposta `Page<T>`; histórico no `InMemoryDatabase` | teste: após login com erro, a query reflete `INVALID_CREDENTIALS`; `pageSize=1000` → 400 |

### Configuração e arquitetura

| id | Requisito | Como se prova |
|---|---|---|
| R16 | `REDIS_URL`, `TWO_FACTOR_TTL_SECONDS`, `SESSION_TTL_SECONDS`, `MAX_CODE_ATTEMPTS` validados com Zod em `config.ts`; `.env` inválido não sobe e diz qual variável | `REDIS_URL=abc npm run dev` aborta citando `REDIS_URL` |
| R21 | Domínio e casos de uso não importam `express`, `zod`, `redis` nem `bcryptjs` | teste que varre `src/domain` e `src/application` |
| R24 | Composition root único: só ele lê `process.env` e instancia o cliente Redis | teste que varre `src/**` por `process.env` |

### Critérios de avaliação

| id | Requisito | Como se prova |
|---|---|---|
| R17 | `npm test` verde, incluindo a suíte da Aula 09 | `npm test` |
| R18 | Casos de uso testados sem Redis, sem rede e sem esperar 60 s | testes com adaptadores em memória + `FakeClock` |
| R19 | Os 7 testes obrigatórios do enunciado | T1–T7 (abaixo) |
| R20 | Concorrência demonstrada contra Redis real: duas verificações simultâneas, só uma recebe token | `scripts/concorrencia.ts` (e teste opt-in por `REDIS_TEST_URL`) |
| R22 | CQRS: histórico por porta de leitura; nenhum command devolve lista; nenhuma query altera estado | revisão + teste do adapter em memória |
| R23 | Código e senha nunca em resposta HTTP nem no histórico; nenhum erro interno chega ao cliente | teste de corpo de erro (sem stack, sem mensagem do Redis) |

### Entrega

| id | Requisito | Como se prova |
|---|---|---|
| R25 | Respostas da discussão obrigatória (6 itens) + diagrama de sequência Mermaid no README | revisão do README (texto é do Roberto; as seis respostas estão registradas) |
| R26 | Repositório/cópia com implementação, `docker-compose.yml`, suíte atualizada e decisões | `git status` limpo + `npm test` |
| R27 | Gravação ≤ 10 min cobrindo os 5 pontos pedidos | `docs/GRAVACAO.md` (roteiro) |

## Incrementos (ordem real de dependência)

| Cartão | Incremento | Requisitos | Depende de |
|---|---|---|---|
| `DECISOES` | 3 perguntas abertas (fixtures, `/auth/attempts`, execução) | — | — |
| `E0` | Fundação: cópia do projeto, deps, compose, `config.ts` com Zod, `createApp` | R16, R24 (base) | DECISOES |
| `E1` | Senha no cadastro: `PasswordHasher` + bcryptjs, política no domínio | R1–R3 | E0 |
| `E2` | Etapa 1: `RequestLoginCode`, `Clock`, `IdGenerator`, `LoginChallenges`, `sendLoginCode` | R4–R8 | E1 |
| `E3` | Etapa 2: `LoginChallenge` no domínio, `GETDEL`, `INCR`, bloqueio, sessão | R9–R13 | E2 |
| `E4` | `GET /me` por query + `SessionQueries` | R14 | E3 |
| `E5` | Histórico: escrita + porta de leitura + rota com Zod | R15, R22 | E4 |
| `E6` | Testes transversais: concorrência real, domínio isolado, segurança, composition root | R18–R21, R23, R24 | E5 |
| `E7` | Documentação: README (discussão + Mermaid), `docs/decisoes.md` | R25 | E6 |
| `E8` | Roteiro e checklist da gravação | R27 | E7 |
| `FECHAMENTO` | Verificação item a item contra este documento + entrega | R26 | E7, E8 |

**Correção de rota registrada:** o enunciado põe a configuração Zod como item 6 (último), mas o
composition root já precisa de `REDIS_URL` no E2. A validação das 4 variáveis entra completa no E0 —
fazer o item 6 duas vezes sairia pior.

## Testes obrigatórios → onde nascem

| # | Teste do enunciado | Incremento |
|---|---|---|
| T1 | login correto envia o código e devolve `challengeId` | E2 |
| T2 | credenciais erradas e e-mail inexistente devolvem a mesma resposta | E2 |
| T3 | código correto dentro do prazo devolve token e `GET /me` funciona | E3 + E4 |
| T4 | código usado depois de 60 s é rejeitado (relógio falso) | E3 |
| T5 | o mesmo código não funciona duas vezes | E3 |
| T6 | a 6ª tentativa errada é bloqueada | E3 |
| T7 | formato inválido (código com letras, e-mail inválido, `pageSize` fora do limite) → 400 sem chegar ao caso de uso | E3/E5 |

## Decisões que travam o board

1. **Fixtures da Aula 09** — `POST /users` passa a exigir `password`, então 5+2 chamadas de teste
   precisam do campo. Opções: (a) ajustar só os fixtures, mantendo todas as asserções
   (*recomendada*); (b) manter os arquivos intocados e aceitar `password` opcional (enfraquece R1).
2. **`GET /auth/attempts` sem autenticação** — como o enunciado pede (200 aberto, risco documentado)
   ou exigindo token de sessão (fora do literal, mais seguro).
3. **Modo de execução** — sessão, um cartão por vez com revisão; worker do board; ou só o backlog.

Decisões já tomadas por padrão (corrigíveis na revisão): política de senha mín. 8 no domínio e máx.
72 **bytes** no Zod (limite técnico do bcrypt); Redis fora do ar ⇒ falha fechado (503), inclusive
para a sessão.

## Board `webii-trabalho-iv` (estado em 01/12/2026, 22:40)

Todos os cartões estão com `workspace dir:/home/roberto/Documentos/ifrs/webII/trabalho-iv`.
Board ativo do Hermes continua sendo `legaliz`.

| Cartão | id | status |
|---|---|---|
| D0 · Decisões abertas | `t_a050e90f` | **done** — fixtures ajustados, `/auth/attempts` aberto, execução em sessão |
| E0 · Fundação | `t_46fa7961` | **done** |
| E1 · Senha | `t_7c40d95f` | **done** |
| E2 · Login etapa 1 | `t_a93d49ff` | **done** |
| E3 · Login etapa 2 | `t_4620fd51` | **done** |
| E4 · `GET /me` | `t_16267de7` | **done** |
| E5 · Histórico | `t_0991d8e5` | **done** |
| E6 · Testes transversais | `t_e84a000c` | **done** |
| E7 · Documentação | `t_55332a70` | **done** |
| E8 · Roteiro da gravação | `t_4eea7ed1` | **done** |
| F · Fechamento | `t_593bfb88` | **done** |

### O que já está implementado e medido

- **45 testes verdes** (`npm test`), `tsc --noEmit` limpo; a suíte original da Aula 09 continua
  inteira, com os fixtures ajustados para o campo `password`.
- `src/domain` e `src/application` não importam `express`, `zod`, `redis` nem `bcryptjs`
  (conferido por `grep`, e o E6 transforma isso em teste).
- Redis real (`docker compose`, serviço `redis`): `SET 2fa:challenge:<id> … EX 60`, `TTL` 60; `GETDEL` consumindo; `INCR`
  criando o contador com `EXPIRE`; sessão `EX 1800`; reuso do código → 401; 5×401 e 6ª → 429 com
  o contador apagado; `GET /me` com `SESSION_TTL_SECONDS=3` → 200 antes, 401 depois.
- Fluxo completo pelo container (01/12, `docker compose`, monitor aberto): `SET … EX 60` →
  `INCR`/`EXPIRE` → `GETDEL` → `DEL` → `SET session:… EX 1800` → `GET session:…`; `GET /me` 200.
- Histórico (01/12, Redis real): login errado → `INVALID_CREDENTIALS`, login ok → `CODE_SENT`,
  código errado → `INVALID_CODE`, código certo → `SUCCESS`, nessa ordem em
  `GET /auth/attempts?email=…`; `?status=INVALID_CREDENTIALS` filtra; `pageSize=1000` → 400;
  `2fa:owner:<id>` criado com TTL junto do desafio.
- Testes transversais (E6): `npm test` → **64 testes, 60 verdes, 4 pulados** (os de Redis, opt-in);
  `REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis` → 4/4; `npm run concorrencia` →
  "1 de 2 verificações receberam token", sobra só `session:<token>` no Redis.
- O teste de imports pegou duas ocorrências reais de `process.env` — em **comentários** de `app.ts`
  e do adaptador Nodemailer. A varredura passou a ignorar comentários; o código nunca lia ambiente
  fora da composition root.
- Documentação (E7): README com as seis respostas do Roberto, tabela das rotas novas e diagrama
  Mermaid do fluxo completo (cadastro → 2FA → sessão), árvore de `src/` atualizada, cabeçalho e
  links herdados da Aula 09 corrigidos; `docs/decisoes.md` com 6 ADRs (ADR-001 a ADR-006).
- Gravação (E8): `docs/GRAVACAO.md` com 7 blocos somando 10 min, comandos prontos e checklist dos 5
  itens exigidos; `test.http` reescrito (os exemplos da Aula 09 não mandavam `password` e passariam a
  devolver 400) e com a seção do Trabalho IV na ordem da demo.
- Fechamento (F): `docs/VERIFICACAO.md` com R1–R27 e a prova de cada um; `scripts/fumaca.ts` (18/18
  rotas com o status esperado contra a API no ar); fluxo HTTP completo com Redis real
  (201 → 200 → 200 → 200 → 200, histórico `CODE_SENT → SUCCESS`); `git status` com a árvore ainda
  não commitada (commit é decisão do Roberto).

**Correção de rota registrada:** a política mínima de senha ficou no **Zod** (min. 8) porque o
enunciado pede "validado no schema Zod (tamanho mínimo à escolha do grupo)" — o domínio mantém a
mesma regra como segunda barreira. O plano inicial previa mínimo só no domínio.
