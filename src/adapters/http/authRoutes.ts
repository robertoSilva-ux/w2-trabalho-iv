import { Router } from 'express';
import type { RequestLoginCode } from '../../application/commands/RequestLoginCode.js';
import type { VerifyLoginCode } from '../../application/commands/VerifyLoginCode.js';
import type { ListLoginAttempts } from '../../application/queries/ListLoginAttempts.js';
import { loginAttemptsQuerySchema, loginSchema, verifyChallengeSchema } from './schemas.js';

/**
 * HEXAGONAL: adaptador primário das rotas de autenticação.
 *
 * `POST /auth/login` é a primeira etapa; `POST /auth/2fa/verify` é a
 * segunda. O Zod valida o FORMATO (`email` parece e-mail, `code` tem 6
 * dígitos); quem decide se as credenciais e o código valem é o caso de
 * uso, e as respostas de falha não distinguem os motivos.
 */
export function createAuthRoutes(useCases: {
  login: RequestLoginCode;
  verifyLogin: VerifyLoginCode;
  listAttempts: ListLoginAttempts;
}): Router {
  const router = Router();

  router.post('/login', async (req, res) => {
    const input = loginSchema.parse(req.body);
    res.json(await useCases.login.execute(input));
  });

  router.post('/2fa/verify', async (req, res) => {
    const input = verifyChallengeSchema.parse(req.body);
    res.json(await useCases.verifyLogin.execute(input));
  });

  // CQRS: leitura do histórico por uma QUERY — não passa pelo domínio e
  // não altera nada.
  router.get('/attempts', async (req, res) => {
    const input = loginAttemptsQuerySchema.parse(req.query);
    res.json(await useCases.listAttempts.execute(input));
  });

  return router;
}
