import type { AppRole } from './enums.js';

/** What any logged-in user sees of an active user (spec section 4.4). */
export interface UserSummary {
  id: string;
  name: string;
  email: string;
}

/** What Admins see, and what a user sees of themself via `/auth/me`. Never includes the password hash. */
export interface UserDetail extends UserSummary {
  appRole: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
  /** ISO 8601 UTC, or null if the user never logged in. */
  lastLoginAt: string | null;
  deactivatedAt: string | null;
  createdAt: string;
}
