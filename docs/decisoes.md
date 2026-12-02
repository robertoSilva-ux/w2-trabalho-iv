# Decisões de arquitetura — Trabalho IV (2FA)

Registro curto das decisões que sustentam o código. Cada uma tem o contexto, a escolha, o que ficou
de fora e o preço pago. As respostas da discussão obrigatória estão no `README.md`; aqui está o
"porquê" técnico, com os arquivos que implementam cada decisão.

---

## ADR-001 — O código de 2FA mora no Redis, com TTL, e não numa coluna do usuário

**Contexto.** O código vale 60 segundos, serve uma vez e não é dado de negócio: é um segredo efêmero. Guardá-lo no usuário criaria linhas com estado intermediário e uma rotina de limpeza.

**Decisão.** `2fa:challenge:<challengeId>` com `SET … EX 60`, mais `2fa:attempts:<id>` (contador) e `2fa:owner:<id>` (e-mail, para o histórico) com o mesmo TTL.

**Alternativas descartadas.** Coluna `verificationCode` + `expiresAt` na tabela (exige varredura ou job de limpeza, e o dado expirado fica visível até alguém apagar); tabela `challenges` no banco relacional (transação ACID para um dado que ninguém consulta depois).

**Consequências.** O TTL apaga sozinho; o dado não sobrevive a um restart do Redis (aceitável: o usuário pede outro código). Uma terceira chave foi necessária para o histórico saber o dono do desafio depois do `GETDEL` — ver `docs/DESIGN.md`.

Implementa: `src/adapters/redis/RedisLoginChallenges.ts`.

---

## ADR-002 — Consumo com `GETDEL`, com o contador incrementado **antes**

**Contexto.** Duas verificações simultâneas do mesmo código não podem criar duas sessões.

**Decisão.** `INCR` no contador (com `EXPIRE` na primeira tentativa) e, em seguida, `GETDEL` no desafio. Só quem recebe o valor do `GETDEL` avalia o código; o `INCR` conta **tentativas**, não falhas, para que a corrida não esconda tentativa de ninguém.

**Alternativas descartadas.** `GET` seguido de `DEL` (janela entre ler e apagar — o clássico que a Aula 10 mostrou no lock); script Lua de comparação-e-remoção (seria uma operação só, mas esconderia o `GETDEL` que o trabalho pede para discutir e levaria a comparação do código para dentro do Lua, onde o relógio falso não alcança).

**Consequências.** Código errado devolve o desafio com o TTL restante (o `GETDEL` já o apagou); a 6ª tentativa invalida o desafio e responde 429. Verificado em `npm run concorrencia`: 1 vencedor.

Implementa: `src/application/commands/VerifyLoginCode.ts`, `src/domain/LoginChallenge.ts`.

---

## ADR-003 — `challengeId` opaco na etapa 2 e resposta única na etapa 1

**Contexto.** A etapa 1 autentica; a etapa 2 só precisa provar posse do código.

**Decisão.** A etapa 1 devolve `{ challengeId, expiresIn }` — nunca o e-mail de volta, nunca se ele existe. E-mail inexistente, senha errada e usuário não verificado produzem o mesmo 401 e o mesmo corpo (`InvalidCredentialsError`), com comparação de hash contra um hash falso quando o usuário não existe, para o tempo de resposta não denunciar a diferença.

**Alternativas descartadas.** Receber `{ email, code }` na etapa 2 (o e-mail vira identificador de sessão em andamento, e duas requisições concorrentes disputariam o mesmo código); mensagens distintas por motivo (enumeração de usuários).

**Consequências.** O histórico interno também usa `INVALID_CREDENTIALS` para "não verificado", senão a porta de leitura viraria a porta dos fundos da enumeração.

Implementa: `src/application/commands/RequestLoginCode.ts`, `src/adapters/http/errorHandler.ts`.

---

## ADR-004 — Redis fora do ar: falha fechado

**Contexto.** Desafio e sessão só existem no Redis.

**Decisão.** Sem Redis, login e verificação falham (erro interno → 503/500 genérico); ninguém entra sem o segundo fator. Não há fallback em memória nem em banco.

**Alternativas descartadas.** "Ir direto ao banco" como no exercício 2 da Aula 10: lá o cache era acelerador de um dado que existia no banco; aqui o desafio **é** o dado, e um fallback em memória entre instâncias abriria a porta sem 2FA.

**Consequências.** O Redis é ponto único de falha do login — aceito no escopo do trabalho e registrado como limite; a saída real seria réplica/sentinel, fora do escopo.

Implementa: `src/adapters/redis/*`, `src/index.ts` (uma conexão, um composition root).

---

## ADR-005 — O armazenamento do desafio é uma **porta**, não um decorator

**Contexto.** Na Aula 10 o cache era decorator (transparente) e o lock era porta (decisão do caso de uso).

**Decisão.** `LoginChallenges` é porta: o caso de uso decide consumir uma vez, contar tentativas e invalidar no limite. O Redis fica atrás de `RedisLoginChallenges`; os testes usam `InMemoryLoginChallenges`.

**Consequências.** Os testes de caso de uso rodam sem Redis nem relógio real; trocar o armazenamento (por exemplo, para Valkey) é escrever outro adaptador e mudar uma linha do composition root.

Implementa: `src/application/ports/LoginChallenges.ts`.

---

## ADR-006 — Senha: hash atrás de porta, política dividida entre Zod e domínio

**Contexto.** A senha entra em claro no `POST /users` e nunca pode ser guardada nem devolvida.

**Decisão.** `PasswordHasher` (porta) com `BcryptPasswordHasher` (cost 10). O Zod valida o formato: texto, mínimo de 8 e teto de **72 bytes**, que é o limite do bcrypt — acima disso ele trunca em silêncio e duas senhas diferentes passariam a ser equivalentes. O domínio repete o mínimo de 8 como segunda barreira e exige hash, para que o caso de uso não consiga guardar senha em claro. A resposta é montada campo a campo (`name`, `email`, `verified`).

**Alternativas descartadas.** Política só no domínio (o enunciado pede o mínimo no Zod e o adaptador deixaria passar senha de 1 caractere até o núcleo); pepper/chave externa (fora do escopo).

**Consequências.** Custo 10 ≈ 60–100 ms por hash: atrapalha força bruta e não trava o login. Login compara contra hash falso quando o e-mail não existe (custo de tempo constante).

Implementa: `src/adapters/crypto/BcryptPasswordHasher.ts`, `src/domain/User.ts`,
`src/adapters/http/schemas.ts`.
