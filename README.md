# Trabalho IV — Login em duas etapas (2FA) sobre a Aula 09

Base: `Aula09/cadastro` — cadastro com **Zod** e **CQRS simples** em arquitetura hexagonal. A
funcionalidade nova é o **login em duas etapas**: e-mail e senha liberam um código de 6 dígitos
(guardado no Redis por 60 s) e o código devolve um token de sessão.

É o mesmo fluxo de cadastro da Aula 08: o usuário se cadastra, recebe um **código de 6 dígitos por e-mail** e confirma a conta enviando esse código de volta.

A novidade é que **tudo o que entra na aplicação vindo de fora passa a ser validado com [Zod](https://zod.dev)**: o corpo das requisições HTTP e as variáveis do `.env`. O objetivo é mostrar **em que lugar do hexágono essa validação mora** e por que ela não substitui as regras do domínio.

Na segunda parte, a listagem ganha filtro e paginação, e os casos de uso se dividem em **commands** (escrita) e **queries** (leitura), num **CQRS simples**.

Material da disciplina (no repositório da disciplina): `aula09.md` (Zod), `cqrs.md` (CQRS) e
`aula10.md` (Redis).

---

## Como rodar

```bash
git clone https://github.com/robertoSilva-ux/w2-trabalho-iv.git
cd w2-trabalho-iv
cp .env.example .env
npm install
npm run redis:up   # Redis em localhost:6379 (docker compose)
npm run dev        # http://localhost:3009
npm test           # commands, queries, schemas e 2FA, sem HTTP, sem SMTP e sem Redis
```

Redis: `npm run redis:monitor` acompanha cada comando que a API manda; `npm run redis:cli` abre o
console (`KEYS *`, `TTL 2fa:...`); `npm run redis:down` derruba.

Testes de integração com Redis (opcionais, usam a database 15 e limpam só ela):

```bash
REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis
npm run concorrencia   # duas verificações simultâneas: só uma recebe token
```

As requisições de exemplo estão em [`test.http`](test.http) (extensão REST Client do VS Code). No final do arquivo há uma seção **Aula 09** com os erros de formato barrados pelo Zod e as consultas com filtro e paginação.

## A API

| Método | Rota            | Corpo / query     | Respostas                                                          |
| ------ | --------------- | ----------------- | ------------------------------------------------------------------ |
| POST   | `/users`        | `{ name, email }` | 201 · 400 requisição inválida (Zod) ou dados inválidos (domínio) · 409 e-mail já usado |
| POST   | `/users/verify` | `{ email, code }` | 200 · 400 requisição inválida (Zod) ou código errado · 404 · 409 já verificado |
| GET    | `/users`        | `?verified=true\|false&page=1&pageSize=10` (todos opcionais; `pageSize` ≤ 50) | 200 `{ items, total, page, pageSize }` · 400 query inválida (Zod) |

> Na Aula 08, `GET /users` devolvia um array. Agora devolve uma página: `{ "items": [...], "total": 3, "page": 1, "pageSize": 10 }`.

Um erro do Zod devolve **todos** os campos com problema de uma vez:

```json
{
  "error": "Requisição inválida",
  "details": [
    { "field": "name",  "message": "Entrada inválida: esperava um texto, recebeu um número" },
    { "field": "email", "message": "Formato do endereço de e-mail inválido" }
  ]
}
```

## Login em duas etapas (2FA) — rotas novas

| Método | Rota | Corpo / query | Respostas |
| ------ | ---- | ------------- | --------- |
| POST | `/users` | `{ name, email, password }` | 201 · 400 (Zod ou domínio) · 409 e-mail já usado |
| POST | `/auth/login` | `{ email, password }` | 200 `{ challengeId, expiresIn: 60 }` · 401 (mesma mensagem para e-mail inexistente, senha errada e usuário não verificado) |
| POST | `/auth/2fa/verify` | `{ challengeId, code }` (6 dígitos) | 200 `{ token, expiresIn: 1800 }` · 401 (inexistente, expirado, já usado ou código errado) · 429 (6ª tentativa) |
| GET | `/me` | `Authorization: Bearer <token>` | 200 `{ name, email }` · 401 |
| GET | `/auth/attempts` | `?email=&status=&page=&pageSize=` (`pageSize` ≤ 50) | 200 `Page<{ email, status, occurredAt }>` · 400 query inválida (Zod) |

Senha: mínimo de 8 (Zod **e** domínio) e teto de 72 bytes (limite do bcrypt). Os status do
histórico — `INVALID_CREDENTIALS`, `CODE_SENT`, `INVALID_CODE`, `EXPIRED`, `BLOCKED`, `SUCCESS` —
são definidos no domínio (`src/domain/LoginAttempt.ts`), e o Zod se adapta a eles.

### Fluxo completo (cadastro → 2FA → sessão)

```mermaid
sequenceDiagram
  autonumber
  actor C as Cliente
  participant H as Adaptador HTTP
  participant U as Caso de uso
  participant D as Domínio
  participant R as Redis
  participant N as Notificador

  C->>H: POST /users {name, email, password}
  H->>U: RegisterUserInput (Zod já validou o formato)
  U->>D: User.create (política de senha, hash via porta)
  U->>N: sendVerificationCode(user, code)
  H-->>C: 201 {name, email, verified: false}

  C->>H: POST /users/verify {email, code}
  U->>D: user.verify(code)
  H-->>C: 200 {email, verified: true}

  C->>H: POST /auth/login {email, password}
  H->>U: RequestLoginCode (Zod: e-mail e senha)
  U->>D: compara hash (ou hash falso, se não há usuário)
  U->>R: SET 2fa:challenge:<id> EX 60
  U->>R: SET 2fa:owner:<id> EX 60
  U->>N: sendLoginCode(user, code)
  H-->>C: 200 {challengeId, expiresIn: 60}

  C->>H: POST /auth/2fa/verify {challengeId, code}
  H->>U: VerifyLoginCode (Zod: 6 dígitos)
  U->>R: INCR 2fa:attempts:<id> (+ EXPIRE)
  U->>R: GETDEL 2fa:challenge:<id>
  alt código correto e dentro do prazo
    U->>D: LoginChallenge.verify(code, agora, tentativa)
    U->>R: DEL 2fa:challenge:<id> 2fa:attempts:<id> 2fa:owner:<id>
    U->>R: SET session:<token> EX 1800
    H-->>C: 200 {token, expiresIn: 1800}
  else código errado, com tentativas sobrando
    U->>R: SET 2fa:challenge:<id> EX <ttl restante>
    H-->>C: 401
  else inexistente, expirado ou já usado
    H-->>C: 401
  else 6ª tentativa
    U->>R: DEL 2fa:challenge:<id>
    H-->>C: 429
  end

  C->>H: GET /me (Authorization: Bearer <token>)
  H->>U: GetCurrentUser (query, sem passar pelo domínio)
  U->>R: GET session:<token>
  H-->>C: 200 {name, email} ou 401
```

Decisões técnicas e alternativas descartadas: [`docs/decisoes.md`](docs/decisoes.md). Desenho das
portas e das chaves: [`docs/DESIGN.md`](docs/DESIGN.md). As respostas da discussão obrigatória estão
na seção [Discussão obrigatória — Trabalho IV](#discussão-obrigatória--trabalho-iv-2fa), no fim
deste README.

## O que mudou em relação à Aula 08

| Arquivo | Mudança |
| ------- | ------- |
| [`src/adapters/http/schemas.ts`](src/adapters/http/schemas.ts) | **Novo.** Schemas Zod dos corpos de `POST /users` e `POST /users/verify` e da query string de `GET /users`. |
| [`src/adapters/http/userRoutes.ts`](src/adapters/http/userRoutes.ts) | O `requireStrings()` feito à mão deu lugar a `schema.parse(req.body)`. |
| [`src/adapters/http/errorHandler.ts`](src/adapters/http/errorHandler.ts) | Traduz `ZodError` → 400 com a lista de campos; JSON malformado → 400 (antes era 500). |
| `src/application/useCases/` → [`commands/`](src/application/commands/) + [`queries/`](src/application/queries/) | **CQRS.** `RegisterUser` e `VerifyUser` viraram commands e exportam o tipo da entrada (`RegisterUserInput`, `VerifyUserInput`). `ListUsers` virou query, com filtro e paginação. **Nenhum importa o Zod.** |
| [`src/application/ports/UserRepository.ts`](src/application/ports/UserRepository.ts) | **CQRS.** Perdeu o `findAll()`: agora só serve à escrita. |
| [`src/application/ports/UserQueries.ts`](src/application/ports/UserQueries.ts) | **Novo (CQRS).** Porta de leitura: devolve `Page<UserSummary>` (DTOs), não entidades. |
| [`src/adapters/memory/`](src/adapters/memory/) | **CQRS.** `InMemoryDatabase` (novo) é compartilhado por `InMemoryUserRepository` e `InMemoryUserQueries` (novo). |
| [`src/config.ts`](src/config.ts) | **Novo.** Valida o `.env` com Zod na inicialização. |
| [`src/index.ts`](src/index.ts) | Usa `loadConfig()`, liga as mensagens do Zod em português e conecta os lados de escrita e de leitura ao mesmo banco. |
| [`test/schemas.test.ts`](test/schemas.test.ts) | **Novo.** Testa os schemas sem subir o servidor. |
| [`test/cadastro.test.ts`](test/cadastro.test.ts) | Ganhou testes da query (filtro, ordem e paginação). |
| `src/domain/` | **Nada.** O domínio não sabe que o Zod existe. |

---

## O mapa do projeto

```
src/
├── domain/                      ← NÚCLEO: não importa nada de fora (Zod, Redis, Express)
│   ├── User.ts                    entidade + regras de NEGÓCIO (inclui política de senha)
│   ├── LoginChallenge.ts          prazo, uso único e limite de tentativas do desafio
│   ├── LoginAttempt.ts            status do histórico (vocabulário do domínio)
│   └── errors.ts
├── application/
│   ├── ports/
│   │   ├── UserRepository.ts      ESCRITA (entidades)
│   │   ├── UserQueries.ts         LEITURA (DTOs, filtro, paginação)
│   │   ├── LoginChallenges.ts     ESCRITA: desafio de 2FA (salvar, consumir, tentar)
│   │   ├── SessionStore.ts        ESCRITA: cria a sessão
│   │   ├── SessionQueries.ts      LEITURA: sessão → DTO (GET /me)
│   │   ├── LoginAttemptRepository.ts  ESCRITA: grava a tentativa
│   │   ├── LoginAttemptQueries.ts     LEITURA: histórico com filtro e paginação
│   │   ├── PasswordHasher.ts      hash de senha (bcrypt fica no adaptador)
│   │   ├── Clock.ts               tempo injetável (prazo testável sem sleep)
│   │   ├── IdGenerator.ts         challengeId e token de sessão
│   │   ├── EmailSender.ts         porta de notificação (verificação + login)
│   │   └── CodeGenerator.ts
│   ├── commands/                ← ESCRITA: RegisterUser, VerifyUser, RequestLoginCode, VerifyLoginCode
│   └── queries/                 ← LEITURA: ListUsers, GetCurrentUser, ListLoginAttempts
├── adapters/
│   ├── http/                      primário (driving): Express
│   │   ├── schemas.ts             ← Zod: valida o FORMATO (body e query string)
│   │   ├── userRoutes.ts  authRoutes.ts  meRoutes.ts
│   │   └── errorHandler.ts        ← ZodError → 400, erros de domínio → 401/404/409/429
│   ├── redis/                     secundário: RedisLoginChallenges, RedisSessionStore,
│   │                                RedisSessionQueries, createRedisClient
│   ├── memory/                    secundário: InMemoryDatabase + adaptadores dos dois lados
│   ├── crypto/                    BcryptPasswordHasher
│   ├── id/  time/                 CryptoIdGenerator, SystemClock
│   ├── email/  code/              ConsoleEmailSender, NodemailerEmailSender, RandomCodeGenerator
├── app.ts                       ← createApp(deps): Express sem tocar no ambiente
├── config.ts                    ← Zod: valida o .env (fail fast)
└── index.ts                     ← COMPOSITION ROOT: única conexão Redis, únicos adaptadores
```

```mermaid
flowchart LR
  Client([Cliente HTTP]) -- "JSON qualquer (unknown)" --> R

  subgraph Adaptador HTTP
    R[userRoutes] --> S{{schemas.ts<br/>Zod}}
    S -- ZodError --> EH[errorHandler<br/>400]
  end

  S -- "RegisterUserInput<br/>(tipado)" --> UC

  subgraph Hexágono
    UC[Casos de uso] --> D[Domínio<br/>User.create / verify]
  end

  D -- InvalidUserDataError --> EH
```

---

## Roteiro de leitura (para a aula)

O diagrama da separação entre escrita e leitura está em `cqrs.md` (seção 3), no repositório da disciplina.

### 1. O contrato — [`src/application/commands/RegisterUser.ts`](src/application/commands/RegisterUser.ts)

- `RegisterUserInput` é uma `interface` TypeScript comum. **É o núcleo que define o formato da entrada**, não o Zod.
- Observe os imports: nenhum `zod`.

### 2. O schema — [`src/adapters/http/schemas.ts`](src/adapters/http/schemas.ts)

- `z.object({...})` descreve o corpo esperado. `trim()`, `max()`, `z.email()` e `regex()` cuidam de **formato**.
- `satisfies z.ZodType<RegisterUserInput>`: se o schema e o contrato divergirem, **o projeto não compila**. Experimente renomear `name` para `nome` e rodar `npx tsc --noEmit`.
- Pergunta para a turma: *por que o schema não exige nome com pelo menos 2 letras, se o domínio exige?*

### 3. A rota — [`src/adapters/http/userRoutes.ts`](src/adapters/http/userRoutes.ts)

- `registerUserSchema.parse(req.body)` devolve um objeto **já tipado** — passe o mouse sobre `input` no VS Code. Não há nenhum `as`.
- Se o corpo for inválido, `parse` lança `ZodError`, e o Express 5 o encaminha ao `errorHandler`.

### 4. O tratamento de erro — [`src/adapters/http/errorHandler.ts`](src/adapters/http/errorHandler.ts)

- Duas origens de 400 com respostas diferentes: `ZodError` (o cliente mandou algo mal formado) e `InvalidUserDataError` (o dado está bem formado, mas viola uma regra de negócio).

### 5. A configuração — [`src/config.ts`](src/config.ts)

- O `.env` é só texto. `z.coerce.number()` e `z.stringbool()` convertem; `z.enum()` restringe `EMAIL_STRATEGY`.
- Se faltar `SMTP_USER` com `EMAIL_STRATEGY=nodemailer`, a API **não sobe** e diz o que está errado.

### 6. CQRS: as duas portas — [`UserRepository`](src/application/ports/UserRepository.ts) × [`UserQueries`](src/application/ports/UserQueries.ts)

- Compare as duas: a de escrita trabalha com a entidade `User`; a de leitura devolve `UserSummary` e sabe paginar.
- Abra [`queries/ListUsers.ts`](src/application/queries/ListUsers.ts): ele **não importa nada de `domain/`**.
- [`InMemoryUserQueries`](src/adapters/memory/InMemoryUserQueries.ts) traz, em comentário, como seria a mesma consulta com Prisma.
- Em [`schemas.ts`](src/adapters/http/schemas.ts), `listUsersQuerySchema` mostra `z.coerce.number()` e `z.stringbool()` convertendo a query string, que sempre chega como texto.

### 7. Os testes — [`test/`](test/)

- Schemas são valores comuns: dá para testá-los com `safeParse` sem Express.
- Um dos testes documenta a divisão de responsabilidades: nome com 1 letra **passa** no Zod.
- Os testes de query mostram que o que os commands gravam a query enxerga, porque é o mesmo armazenamento.

---

## Demonstração sugerida

1. Rode `npm run dev` e dispare, no `test.http`, o `POST /users` com `{}`: a resposta lista **os dois** campos de uma vez (o `requireStrings` da Aula 08 parava no primeiro).
2. Mande `{ "name": "A", "email": "a@ifrs.edu.br" }`: o Zod deixa passar, quem barra é o **domínio**. Compare as duas respostas de 400.
3. Mande `"verified": true` no cadastro: o campo é descartado e o usuário continua não verificado.
4. Pare a API e rode `EMAIL_STRATEGY=sms npm run dev`: a aplicação se recusa a subir.
5. Cadastre três usuários, verifique um e chame `GET /users?verified=false&pageSize=1&page=2`. Depois mande `?page=0&pageSize=999`: o Zod devolve os dois erros.
6. `git diff --no-index ../../Aula08/cadastro/src/domain src/domain`: **nenhuma diferença**, nem com Zod nem com CQRS.

## Exercícios

1. **Middleware genérico:** escreva `validateBody(schema)` (um middleware Express que faz o `parse` e substitui `req.body`) e use-o nas rotas. O que se ganha e o que se perde em relação ao `parse` dentro do handler? (Dica: o tipo de `req.body`.)
2. **Ordenação:** aceite `?sort=name` ou `?sort=-name` com `z.enum([...])`. Em que camada o texto `-name` vira algo como `{ field: 'name', direction: 'desc' }`?
3. **Modo estrito:** troque `z.object` por `z.strictObject` em `registerUserSchema`. O que acontece com o request que manda `verified: true`? Qual comportamento você prefere numa API pública?
4. **Resposta:** crie um schema para a **saída** de `ListUsers` e use-o num teste para garantir que `verificationCode` nunca aparece na resposta.
5. **Mais CQRS:** veja os exercícios no fim de `cqrs.md`, no repositório da disciplina.
6. **Senha (continuação da Aula 08):** adicione `password` ao cadastro. Que regras vão no schema (ex.: tamanho máximo) e quais vão no domínio (ex.: força mínima da senha)? Justifique.

---

## Discussão obrigatória — Trabalho IV (2FA)

Respostas do grupo, registradas antes da implementação (as seis perguntas do enunciado).

**1. Por que guardar o código de verificação no Redis, e não numa coluna da tabela de usuários? O que o TTL faz que o banco não faria sozinho?**

Utilizar o Redis para guardar o código 2FA evita utilizar o banco relacional, projetado para persistência de dados (ACID), com dados que têm tempo de vida curto. O TTL, no caso, automatiza a expiração e a limpeza do dado temporário e impede que dados expirados vazem pelo sistema.

**2. Por que consumir o código com `GETDEL` e não com um `GET` seguido de um `DEL`?**

Usar o `GETDEL` garante a atomicidade, eliminando a possibilidade de *race condition*: nenhuma outra operação ocorre entre a leitura e a exclusão. De outra forma, utilizando-se o `GET` e em seguida o `DEL`, abre-se uma janela de milissegundos para que a *race condition* aconteça.

**3. Por que a segunda etapa recebe um `challengeId` e não o e-mail do usuário? E por que a primeira etapa deve responder da mesma forma para "e-mail não existe" e "senha errada"?**

Utilizar o `challengeId` em vez do e-mail evita que duas *requests* simultâneas tenham o mesmo identificador e código 2FA diferente. Do mesmo modo, protege que o e-mail (dado pessoal) fique gravado em logs e relatórios. Responder algo como "e-mail ou senha inválidos" evita que um possível atacante utilize força bruta para mapear os e-mails válidos para determinado app.

**4. Se o Redis cair, o login deve falhar fechado (ninguém entra) ou falhar aberto (entra sem o segundo fator)?**

Neste app, se o Redis cair, ninguém entra sem 2FA: o login falha fechado. A diferença em relação ao exercício da Aula 10 está no papel que o Redis cumpre. Lá ele era acelerador — um cache do mesmo dado que também estava no banco —, então falhar aberto custava velocidade, não correção. Aqui o Redis não guarda uma cópia de nada: ele guarda o próprio desafio e a própria sessão. Sem ele não existe segundo fator para verificar nem sessão para emitir, e falhar aberto significaria aceitar o login só com a senha, que é exatamente o que o 2FA existe para impedir.

**5. "O código tem 6 dígitos numéricos" é formato (Zod) ou regra de negócio (domínio)? E "o código expira em 60 segundos"? E "no máximo 5 tentativas"?**

O código de 6 dígitos é formato Zod; já o TTL do Redis e o máximo de tentativas são regra de negócio.

**6. O armazenamento do desafio de 2FA deve ser uma porta? Por quê?**

Sim, deve ser uma porta. No caso do 2FA, não se trata de cache de aceleração e sim de regra de acesso, na qual a ausência ou a falha não devem permitir o acesso, e não há forma de acesso sem que passe pela porta (*bypass*).
