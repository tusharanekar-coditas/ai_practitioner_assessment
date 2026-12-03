import { describe, expect, it } from 'vitest';
import { dummyVerify, hashPassword, verifyPassword } from '../password';

describe('password hashing', () => {
  it('TC-1.4-01 hash is not the input and is an argon2id hash', async () => {
    const hash = await hashPassword('secret123');
    expect(hash).not.toBe('secret123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('TC-1.4-02 the same password hashes differently each time (salted)', async () => {
    const [a, b] = await Promise.all([hashPassword('secret123'), hashPassword('secret123')]);
    expect(a).not.toBe(b);
  });

  it('TC-1.4-03 verify is true for the right password and false for a wrong one', async () => {
    const hash = await hashPassword('secret123');
    expect(await verifyPassword('secret123', hash)).toBe(true);
    expect(await verifyPassword('secret124', hash)).toBe(false);
  });

  it('a malformed hash is a mismatch, not an error', async () => {
    expect(await verifyPassword('secret123', 'not-a-hash')).toBe(false);
  });

  it('TC-1.4-04 dummyVerify always resolves false', async () => {
    expect(await dummyVerify()).toBe(false);
    expect(await dummyVerify()).toBe(false);
  });
});
