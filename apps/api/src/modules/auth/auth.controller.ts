import type { ChangePasswordInput, LoginInput } from '@im/shared';
import type { CookieOptions, Request, RequestHandler } from 'express';
import { unauthenticated } from '../../common/errors';
import type { Config } from '../../config';
import type { AuthService } from './auth.service';
import { SESSION_COOKIE_NAME } from './session.store';

const regenerate = (req: Request) =>
  new Promise<void>((resolve, reject) =>
    req.session.regenerate((err) => (err ? reject(err as Error) : resolve())),
  );

const save = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err as Error) : resolve())));

const destroy = (req: Request) =>
  new Promise<void>((resolve, reject) =>
    req.session.destroy((err) => (err ? reject(err as Error) : resolve())),
  );

export interface AuthController {
  login: RequestHandler;
  logout: RequestHandler;
  me: RequestHandler;
  changePassword: RequestHandler;
}

/** Parses input, calls one service, shapes the HTTP response (CONTEXT.md section 3.1). */
export function createAuthController(authService: AuthService, config: Config): AuthController {
  /** Must match the options the cookie was set with, or browsers keep it. */
  const clearOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    path: '/',
  };

  return {
    async login(req, res) {
      const { email, password } = req.validated?.body as LoginInput;
      const user = await authService.authenticate({ email, password });

      // AU-R5: a new session ID on every login (prevents session fixation).
      await regenerate(req);
      req.session.userId = user.id;
      await save(req);

      res.json(user);
    },

    async logout(req, res) {
      // Fine without a session too (UC-2).
      if (req.session) await destroy(req);
      res.clearCookie(SESSION_COOKIE_NAME, clearOptions);
      res.status(204).end();
    },

    async me(req, res) {
      if (!req.user) throw unauthenticated();
      res.json(await authService.getMe(req.user.id));
    },

    async changePassword(req, res) {
      if (!req.user) throw unauthenticated();
      const { currentPassword, newPassword } = req.validated?.body as ChangePasswordInput;
      await authService.changePassword({
        userId: req.user.id,
        currentPassword,
        newPassword,
        keepSid: req.sessionID,
      });

      // Other sessions are gone; replace the current one too, so its ID changes (AU-R8).
      await regenerate(req);
      req.session.userId = req.user.id;
      await save(req);
      res.status(204).end();
    },
  };
}
