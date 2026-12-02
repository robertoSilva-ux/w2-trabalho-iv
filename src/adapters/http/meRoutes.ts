import { Router } from 'express';
import type { GetCurrentUser } from '../../application/queries/GetCurrentUser.js';

/**
 * HEXAGONAL: adaptador primário de `GET /me`.
 *
 * Três detalhes que ficam AQUI, na borda, e não no núcleo:
 *   - ler o header `Authorization: Bearer <token>` (é formato de HTTP);
 *   - traduzir "sem sessão válida" em 401;
 *   - devolver o DTO direto, sem passar pelo domínio (é uma query).
 */
function bearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return undefined;
  return token;
}

export function createMeRoutes(useCases: { getCurrentUser: GetCurrentUser }): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const token = bearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Não autenticado' });
      return;
    }

    const user = await useCases.getCurrentUser.execute({ token });
    if (!user) {
      // Token inválido, sessão expirada e sessão encerrada são a mesma coisa
      // para quem chama.
      res.status(401).json({ error: 'Não autenticado' });
      return;
    }

    res.json({ name: user.name, email: user.email });
  });

  return router;
}
