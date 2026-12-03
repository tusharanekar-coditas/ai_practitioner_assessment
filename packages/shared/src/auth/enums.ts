/** App-level role (CONTEXT.md section 6.2). `ADMIN` never grants an incident role implicitly. */
export const AppRole = {
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
} as const;
export type AppRole = (typeof AppRole)[keyof typeof AppRole];

/** Error codes added by the auth module (modules/auth/spec.md section 7.1, plus the `userService` ones in section 9.1). */
export const AuthErrorCode = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  LAST_ADMIN: 'LAST_ADMIN',
  SELF_ACTION_NOT_ALLOWED: 'SELF_ACTION_NOT_ALLOWED',
  USER_IS_COMMANDER: 'USER_IS_COMMANDER',
  /** `userService.lockActiveUser` on a deactivated user. */
  USER_INACTIVE: 'USER_INACTIVE',
  /** Admin-count checks that keep conflicting after the one allowed retry. */
  CONCURRENT_MODIFICATION: 'CONCURRENT_MODIFICATION',
} as const;
export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];
