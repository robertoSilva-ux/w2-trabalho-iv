/**
 * Fumaça de fechamento: percorre TODAS as rotas e casos de erro contra a
 * API de verdade, com o Redis do docker compose. Não substitui os testes —
 * serve para conferir a entrega inteira numa execução só, antes do commit.
 *
 *   npm run redis:up && npx tsx scripts/fumaca.ts
 */
export {};

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3009';

const linhas: string[] = [];
function registrar(nome: string, esperado: string | number, obtido: string | number) {
  const ok = String(esperado) === String(obtido);
  linhas.push(`${ok ? 'ok  ' : 'FALHA'} ${nome.padEnd(52)} esperado=${esperado} obtido=${obtido}`);
  return ok;
}

const req = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

const email = `fumaca-${Date.now()}@ifrs.edu.br`;
const senha = 'senha-forte';
let ok = true;

// cadastro e verificação
const cadastro = await req('POST', '/users', { name: 'Ana Fumaça', email, password: senha });
ok = registrar('POST /users', 201, cadastro.status) && ok;
ok = registrar('POST /users sem senha (Zod)', 400, (await req('POST', '/users', { name: 'X', email })).status) && ok;
ok = registrar('POST /users senha curta (Zod)', 400, (await req('POST', '/users', { name: 'X', email, password: '1234567' })).status) && ok;
ok = registrar('POST /users nome 1 letra (domínio)', 400, (await req('POST', '/users', { name: 'A', email: `a-${Date.now()}@ifrs.edu.br`, password: senha })).status) && ok;
ok = registrar('POST /users e-mail repetido', 409, (await req('POST', '/users', { name: 'Ana', email, password: senha })).status) && ok;

// o código de verificação só existe no console da API; para a fumaça, o teste
// usa a rota de verificação com o código errado e confere o 400/404.
ok = registrar('POST /users/verify código errado', 400, (await req('POST', '/users/verify', { email, code: '000000' })).status) && ok;
ok = registrar('POST /users/verify formato inválido (Zod)', 400, (await req('POST', '/users/verify', { email, code: '12ab' })).status) && ok;

// rotas de 2FA (sem usuário verificado, o login já falha — o fluxo feliz é
// coberto por npm test e por docs/GRAVACAO.md, que lê o código no console)
ok = registrar('POST /auth/login senha errada', 401, (await req('POST', '/auth/login', { email, password: 'errada' })).status) && ok;
ok = registrar('POST /auth/login e-mail inexistente', 401, (await req('POST', '/auth/login', { email: 'ninguem@ifrs.edu.br', password: senha })).status) && ok;
ok = registrar('POST /auth/login corpo vazio (Zod)', 400, (await req('POST', '/auth/login', {})).status) && ok;
ok = registrar('POST /auth/2fa/verify código com letras (Zod)', 400, (await req('POST', '/auth/2fa/verify', { challengeId: 'x', code: '12ab' })).status) && ok;
ok = registrar('POST /auth/2fa/verify challengeId inventado', 401, (await req('POST', '/auth/2fa/verify', { challengeId: 'nao-existe', code: '123456' })).status) && ok;

// leitura
ok = registrar('GET /me sem token', 401, (await req('GET', '/me')).status) && ok;
ok = registrar('GET /me token inválido', 401, (await req('GET', '/me', undefined, 'nao-existe')).status) && ok;
ok = registrar('GET /auth/attempts', 200, (await req('GET', '/auth/attempts')).status) && ok;
ok = registrar('GET /auth/attempts pageSize=1000 (Zod)', 400, (await req('GET', '/auth/attempts?pageSize=1000')).status) && ok;
ok = registrar('GET /auth/attempts status inválido (Zod)', 400, (await req('GET', '/auth/attempts?status=FOO')).status) && ok;
ok = registrar('GET /users', 200, (await req('GET', '/users')).status) && ok;

console.log(linhas.join('\n'));
console.log(`\n${ok ? 'TUDO OK' : 'HÁ FALHAS'} — ${linhas.length} verificações`);
process.exit(ok ? 0 : 1);
