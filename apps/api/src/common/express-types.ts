// Request augmentation shared by all modules.
import type { AppRole } from '@im/shared';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express's documented way to extend Request
  namespace Express {
    /** The logged-in user, set by `requireAuth` (auth spec section 9.1). */
    interface AuthUser {
      id: string;
      name: string;
      email: string;
      appRole: AppRole;
    }
    interface Request {
      /** Set by `requireAuth`. */
      user?: AuthUser;
      /** Parsed values from `validate()`. */
      validated?: { body?: unknown; params?: unknown; query?: unknown };
    }
  }
}

export type AuthUser = Express.AuthUser;
