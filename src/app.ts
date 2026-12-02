import express, { type Express } from 'express';
import type { RegisterUser } from './application/commands/RegisterUser.js';
import type { VerifyUser } from './application/commands/VerifyUser.js';
import type { RequestLoginCode } from './application/commands/RequestLoginCode.js';
import type { VerifyLoginCode } from './application/commands/VerifyLoginCode.js';
import type { ListUsers } from './application/queries/ListUsers.js';
import type { GetCurrentUser } from './application/queries/GetCurrentUser.js';
import type { ListLoginAttempts } from './application/queries/ListLoginAttempts.js';
import { createUserRoutes } from './adapters/http/userRoutes.js';
import { createAuthRoutes } from './adapters/http/authRoutes.js';
import { createMeRoutes } from './adapters/http/meRoutes.js';
import { errorHandler } from './adapters/http/errorHandler.js';

/**
 * HEXAGONAL: fábrica do adaptador primário HTTP.
 *
 * Ela recebe os casos de uso PRONTOS (já ligados aos adaptadores pela
 * composition root) e devolve o app do Express. Não lê `process.env`, não
 * escolhe adaptador, não abre porta — por isso um teste consegue subir o
 * app em `listen(0)` e falar HTTP de verdade, sem Redis e sem ambiente.
 */
export interface AppDependencies {
  registerUser: RegisterUser;
  verifyUser: VerifyUser;
  listUsers: ListUsers;
  login: RequestLoginCode;
  verifyLogin: VerifyLoginCode;
  getCurrentUser: GetCurrentUser;
  listAttempts: ListLoginAttempts;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.use(express.json());

  app.use('/users', createUserRoutes(deps));
  app.use('/auth', createAuthRoutes(deps));
  app.use('/me', createMeRoutes(deps));

  // Sempre por último: traduz erro -> status HTTP.
  app.use(errorHandler);
  return app;
}
