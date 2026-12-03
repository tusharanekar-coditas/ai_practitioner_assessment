import { z } from 'zod';
import { paginationQuerySchema } from '../pagination.js';
import { AppRole } from './enums.js';

/** Trimmed, lower-case, valid email, at most 254 characters (spec section 4.1). */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(254, 'Email must be at most 254 characters');

/** Display name: 1-100 characters after trimming. */
export const nameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(100, 'Name must be at most 100 characters');

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Password policy A1: length 8-128, no character-class rules. Shared by API and web forms. */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`);

const appRoleSchema = z.nativeEnum(AppRole);

/** Login only needs a non-empty password, so a later policy change never locks out existing users. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current one',
  });

export const createUserSchema = z.object({
  email: emailSchema,
  name: nameSchema,
  appRole: appRoleSchema,
  temporaryPassword: passwordSchema,
});

export const updateUserSchema = z
  .object({
    name: nameSchema.optional(),
    appRole: appRoleSchema.optional(),
  })
  .refine((v) => v.name !== undefined || v.appRole !== undefined, {
    message: 'Provide name or appRole',
  });

export const resetPasswordSchema = z.object({
  temporaryPassword: passwordSchema,
});

export const userIdParamSchema = z.object({ id: z.string().uuid() });

/** `GET /users` query. `isActive` and `appRole` filters are used for Admins only (Members' are ignored). */
export const userListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  appRole: appRoleSchema.optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UserListQuery = z.infer<typeof userListQuerySchema>;
