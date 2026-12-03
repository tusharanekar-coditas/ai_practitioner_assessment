import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema,
  createUserSchema,
  emailSchema,
  loginSchema,
  nameSchema,
  passwordSchema,
  updateUserSchema,
  userListQuerySchema,
} from '../schemas.js';

describe('auth schemas', () => {
  it('TC-1.2-01 passwordSchema accepts 8 and 128 chars, rejects 7 and 129', () => {
    expect(passwordSchema.safeParse('a'.repeat(7)).success).toBe(false);
    expect(passwordSchema.safeParse('a'.repeat(8)).success).toBe(true);
    expect(passwordSchema.safeParse('a'.repeat(128)).success).toBe(true);
    expect(passwordSchema.safeParse('a'.repeat(129)).success).toBe(false);
  });

  it('TC-1.2-02 passwordSchema has no character-class rules', () => {
    expect(passwordSchema.safeParse('abcdefgh').success).toBe(true);
  });

  it('TC-1.2-03 emailSchema trims and lower-cases', () => {
    expect(emailSchema.parse('  Alice@Example.COM ')).toBe('alice@example.com');
  });

  it('TC-1.2-04 emailSchema rejects a non-email and a 255-char address', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
    const long = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.com`;
    expect(long.length).toBe(255);
    expect(emailSchema.safeParse(long).success).toBe(false);
  });

  it('TC-1.2-05 nameSchema trims, rejects empty / blank / 101 chars', () => {
    expect(nameSchema.parse('  Bob  ')).toBe('Bob');
    expect(nameSchema.safeParse('').success).toBe(false);
    expect(nameSchema.safeParse('   ').success).toBe(false);
    expect(nameSchema.safeParse('x'.repeat(101)).success).toBe(false);
    expect(nameSchema.safeParse('x'.repeat(100)).success).toBe(true);
  });

  it('TC-1.2-06 createUserSchema rejects an unknown appRole', () => {
    const base = { email: 'a@b.test', name: 'A', temporaryPassword: 'password1' };
    expect(createUserSchema.safeParse({ ...base, appRole: 'OWNER' }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...base, appRole: 'MEMBER' }).success).toBe(true);
    expect(createUserSchema.safeParse({ ...base, appRole: 'ADMIN' }).success).toBe(true);
  });

  it('TC-1.2-07 updateUserSchema needs name or appRole', () => {
    expect(updateUserSchema.safeParse({}).success).toBe(false);
    expect(updateUserSchema.safeParse({ name: 'New' }).success).toBe(true);
    expect(updateUserSchema.safeParse({ appRole: 'ADMIN' }).success).toBe(true);
  });

  it('TC-1.2-08 loginSchema accepts a 3-char password (policy is not applied at login)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.test', password: 'abc' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.test', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.test' }).success).toBe(false);
  });

  it('changePasswordSchema rejects a new password equal to the current one, and a short one', () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'password1', newPassword: 'password1' }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'password1', newPassword: 'short' }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'password1', newPassword: 'password2' }).success,
    ).toBe(true);
  });

  it('userListQuerySchema parses filters and pagination', () => {
    expect(userListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(userListQuerySchema.parse({ q: ' ali ', isActive: 'false', appRole: 'ADMIN', page: '2' })).toEqual(
      {
        q: 'ali',
        isActive: false,
        appRole: 'ADMIN',
        page: 2,
        pageSize: 20,
      },
    );
    expect(userListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ isActive: 'maybe' }).success).toBe(false);
  });
});
