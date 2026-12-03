import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

// OWASP argon2id baseline: 19 MiB memory, 2 iterations, 1 lane.
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

/** Hashes a password with argon2id (AU-R2). The result embeds its own salt and parameters. */
export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, OPTIONS);
}

/** True if `plain` matches `hash`. A malformed hash counts as a mismatch. */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Does the same work as a real verify and always resolves `false`. Used when the email is unknown, so response
 * time does not reveal which accounts exist (spec section 10).
 */
export async function dummyVerify(): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(randomBytes(16).toString('hex'), await dummyHash);
  return false;
}

/** The password operations the auth services depend on. Tests inject a spy to check `dummyVerify` is used. */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(plain: string, hash: string): Promise<boolean>;
  dummyVerify(): Promise<false>;
}

export const defaultPasswordHasher: PasswordHasher = {
  hash: hashPassword,
  verify: verifyPassword,
  dummyVerify,
};
