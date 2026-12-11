# Desenho técnico — 2FA com Redis sobre a Aula 09

As portas (e de que lado cada uma está), as chaves que o Redis guarda e o que ficou de fora. As
respostas da discussão obrigatória e o diagrama de sequência estão no [`README.md`](../README.md).

## Portas (escrita × leitura)

| Porta | Lado | Existe hoje? | Por que é porta |
|---|---|---|---|
| `UserRepository` | escrita | sim | repositório do domínio |
| `CodeGenerator` | escrita | sim | aleatoriedade do código |
| `EmailSender` → `Notifier` com `sendLoginCode(user, code)` | escrita | sim (ganha o método) | rede/SMTP fora do núcleo; console e Nodemailer seguem escolhidos pelo `.env` |
| `PasswordHasher` | escrita | nova | `bcryptjs` fora do núcleo |
| `Clock` | escrita | nova | 60 s e 30 min testáveis sem esperar |
| `IdGenerator` (`challengeId`, token de sessão) | escrita | nova | aleatoriedade previsível no teste |
| `LoginChallenges` (salvar, consumir, registrar tentativa) | escrita | nova | armazenamento externo **decidido pelo caso de uso** — mesmo critério do `Lock` da Aula 10 (o cache era decorator porque era transparente; aqui o caso de uso sabe que o desafio é único e expira) |
| `SessionStore` (criar) | escrita | nova | idem |
| `LoginAttemptRepository` (gravar tentativa) | escrita | nova | histórico é efeito de command |
| `UserQueries` | leitura | sim | — |
| `SessionQueries` (token → DTO) | leitura | nova | `GET /me` é query e não passa pelo domínio |
| `LoginAttemptQueries` (filtro + paginação) | leitura | nova | espelho de `UserQueries`; nenhuma query lê entidade |
## Chaves no Redis

| Chave | Conteúdo | TTL | Operações |
|---|---|---|---|
| `2fa:challenge:<challengeId>` | JSON `{ email, code, expiresAt }` | 60 s (`SET … EX`) | `GETDEL` (consumo atômico), `SET … EX` (devolução quando o código erra) |
| `2fa:attempts:<challengeId>` | contador | mesmo TTL do desafio (`EXPIRE` no primeiro `INCR`) | `INCR`, `GET`, `DEL` |
| `2fa:owner:<challengeId>` | e-mail dono do desafio | mesmo TTL do desafio | `SET … EX`, `GET` (só o histórico lê) |
| `session:<token>` | JSON `{ name, email }` | 1800 s | `SET … EX`, `GET` |

`2fa:owner` existe por um motivo específico: o `GETDEL` apaga o desafio, e o TTL apaga tudo
sozinho em 60 s — sem uma cópia do e-mail, uma tentativa contra desafio expirado não teria como
entrar no histórico com dono identificado. `challengeId` inventado não tem dono, e aí não há
registro: histórico sem e-mail não serve para nada.

O código fica em claro no Redis (vida de 60 s, uso único). Hash do código seria melhor em produção e
está anotado como trade-off; em claro o `monitor` da demo fica legível, que é o objetivo da aula.

## O ponto delicado: `GETDEL` × 5 tentativas

Consumo cego com `GETDEL` a cada verificação daria **uma** tentativa, não cinco. Sequência adotada:

1. `INCR 2fa:attempts:<id>` (+ `EXPIRE` na primeira) → o contador conta **tentativas**, não falhas.
   Contar tentativas é o que torna a corrida correta: duas requisições simultâneas incrementam as
   duas, em vez de a perdedora sair sem contar.
2. `tentativa > MAX_CODE_ATTEMPTS` → invalida o desafio e responde **429**.
3. `GETDEL 2fa:challenge:<id>` → `null` (inexistente, expirado ou já usado) → **401**.
4. Domínio `LoginChallenge.verify(code, now, tentativa)`: expirado pelo `Clock` → erro; código
   diferente → erro.
5. Código errado: devolve o desafio com `SET … EX <restante>` calculado por `expiresAt − now`;
   responde **401**. (5 erros ⇒ 401 cada; a 6ª tentativa cai no passo 2 ⇒ 429.)
6. Acerto: apaga o contador, cria a sessão e responde 200.

Consequências, para constar no README:

- Duas verificações simultâneas do **mesmo** código: só uma recebe o registro do `GETDEL` — **só uma
  cria sessão**. Verificado no Redis real (`[valor, null]`).
- Se o processo morrer entre o `GETDEL` e a devolução, o desafio se perde e o usuário pede outro
  login. Aceitável: o desafio custa 60 s, não um dado.
- A corrida **não** subconta tentativas porque o `INCR` vem antes do consumo.

Alternativa descartada: script Lua de comparação-e-remoção (o padrão do `RELEASE_SCRIPT` da Aula 10).
Seria uma operação só, mas esconderia o `GETDEL` que o enunciado pede para discutir e obrigaria a
comparar o código dentro do Lua, onde ele não é testável com relógio falso.

## Onde termina o formato e começa a regra

| Verificação | Lugar | Por quê |
|---|---|---|
| `code` com exatamente 6 dígitos (`/^\d{6}$/`) | Zod, adaptador HTTP | é forma do payload; o domínio não deve conhecer string de request |
| `email` válido, `page`/`pageSize` inteiros e dentro do limite, `status` no enum | Zod, adaptador HTTP | contrato de entrada |
| senha: `min(1)`, máx. **72 bytes** | Zod | limite técnico do bcrypt (truncamento), não regra de negócio |
| senha: **mín. 8 caracteres** | domínio (`User`) | política de negócio — pode mudar sem tocar no adaptador |
| código expira em 60 s | domínio (`LoginChallenge` + `Clock`) | regra de negócio; o TTL do Redis é rede de segurança, não a regra |
| máximo de tentativas | domínio/use case com o contador como insumo | idem; o `MAX_CODE_ATTEMPTS` vem do `.env` validado |

## Falha fechado

Redis fora do ar: `POST /auth/login` responde 503 (o código não pôde ser guardado), `verify` e
`GET /me` respondem 503/401 — ninguém entra sem o segundo fator. Diferente do exercício 2 da Aula 10,
onde o cache podia ir direto ao banco: lá o dado existia no banco e o cache era acelerador; aqui o
desafio e a sessão **só existem** no Redis, e um fallback em memória entre instâncias abriria a porta
sem o segundo fator. O erro interno não chega ao cliente (mensagem genérica, `console.error` no
servidor).

## Composição

- `src/app.ts`: `createApp(deps)` monta o Express sem ler ambiente — permite teste HTTP com
  `app.listen(0)` e `fetch`.
- `src/index.ts`: composition root — lê `config`, cria o cliente Redis, instancia adaptadores e sobe.
- `src/adapters/redis/*`: `RedisLoginChallenges`, `RedisSessionStore`, `RedisSessionQueries`.
- `src/adapters/memory/*`: `InMemoryLoginChallenges`, `InMemorySessionStore`, `InMemorySessionQueries`,
  `InMemoryLoginAttemptRepository`, `InMemoryLoginAttemptQueries` (todos no `InMemoryDatabase`).
- Testes: `FakeClock`, `FixedCodeGenerator` (`'123456'`), `FixedIdGenerator`, `SpyNotifier`,
  `FakePasswordHasher` — nada de rede, Redis ou `sleep`.
